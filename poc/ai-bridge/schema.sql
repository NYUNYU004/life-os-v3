create schema if not exists ai_private;
revoke all on schema ai_private from public, anon, authenticated;
grant usage on schema ai_private to service_role;
create table ai_private.workspaces (
  id uuid primary key default gen_random_uuid(), owner_id uuid unique not null default gen_random_uuid(), created_at timestamptz not null default now()
);
create table ai_private.pair_codes (
  code_hash text primary key check (code_hash ~ '^[a-f0-9]{64}$'),
  workspace_id uuid not null references ai_private.workspaces(id),
  role text not null check (role in ('agent','planner')),
  expires_at timestamptz not null, used_at timestamptz
);
create table ai_private.connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references ai_private.workspaces(id),
  token_hash text unique not null check (token_hash ~ '^[a-f0-9]{64}$'),
  role text not null check (role in ('agent','planner')),
  label text not null check (char_length(label) between 1 and 80),
  created_at timestamptz not null default now(), revoked_at timestamptz
);
create table ai_private.inbox (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references ai_private.workspaces(id),
  connection_id uuid not null references ai_private.connections(id),
  kind text not null check (kind in ('task','project','event')),
  title text not null check (char_length(title) between 1 and 200),
  scheduled_at date, due_at date, 
  parent_id uuid references ai_private.inbox(id),
  fingerprint text not null,
  created_at timestamptz not null default now(),
  unique(workspace_id,fingerprint)
);
create index ai_inbox_read on ai_private.inbox(workspace_id,created_at,id);
create table ai_private.requests (
  connection_id uuid not null references ai_private.connections(id),
  request_id text not null check (char_length(request_id) between 1 and 128),
  fingerprint text not null,
  inbox_id uuid not null references ai_private.inbox(id),
  primary key(connection_id,request_id)
);
alter table ai_private.workspaces enable row level security;
alter table ai_private.pair_codes enable row level security;
alter table ai_private.connections enable row level security;
alter table ai_private.inbox enable row level security;
alter table ai_private.requests enable row level security;
revoke all on all tables in schema ai_private from public, anon, authenticated;
grant select,insert,update on all tables in schema ai_private to service_role;

create function public.pplan_pair(p_code_hash text,p_token_hash text,p_label text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare p ai_private.pair_codes%rowtype; c uuid;
begin
  update ai_private.pair_codes set used_at=now()
  where code_hash=p_code_hash and used_at is null and expires_at>now() returning * into p;
  if not found then return jsonb_build_object('error','invalid_pair'); end if;
  insert into ai_private.connections(workspace_id,token_hash,role,label)
  values(p.workspace_id,p_token_hash,p.role,p_label) returning id into c;
  return jsonb_build_object('connection_id',c,'role',p.role);
end $$;

create function public.pplan_submit(p_token_hash text,p_request_id text,p_kind text,p_title text,p_scheduled_at date,p_due_at date,p_parent_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare c ai_private.connections%rowtype; prior ai_private.requests%rowtype; item ai_private.inbox%rowtype; fp text; inserted boolean;
begin
  select * into c from ai_private.connections where token_hash=p_token_hash and revoked_at is null and role='agent' for update;
  if not found then return jsonb_build_object('error','unauthorized'); end if;
  if p_parent_id is not null and not exists(select 1 from ai_private.inbox where id=p_parent_id and workspace_id=c.workspace_id and kind='project') then
    return jsonb_build_object('error','invalid_parent');
  end if;
  fp := encode(sha256(convert_to(jsonb_build_array(p_kind,lower(regexp_replace(trim(p_title),'[[:space:]]+',' ','g')),p_scheduled_at,p_due_at,p_parent_id)::text,'UTF8')),'hex');
  select * into prior from ai_private.requests where connection_id=c.id and request_id=p_request_id;
  if found then
    if prior.fingerprint<>fp then return jsonb_build_object('error','idempotency_conflict'); end if;
    return jsonb_build_object('id',prior.inbox_id,'duplicate',true);
  end if;
  if (select count(*) from ai_private.inbox where workspace_id=c.workspace_id and created_at>now()-interval '24 hours')>=200 then
    return jsonb_build_object('error','daily_limit');
  end if;
  insert into ai_private.inbox(workspace_id,connection_id,kind,title,scheduled_at,due_at,parent_id,fingerprint)
    values(c.workspace_id,c.id,p_kind,trim(p_title),p_scheduled_at,p_due_at,p_parent_id,fp)
    on conflict(workspace_id,fingerprint) do nothing returning * into item;
  inserted := found;
  if not inserted then select * into item from ai_private.inbox where workspace_id=c.workspace_id and fingerprint=fp; end if;
  insert into ai_private.requests values(c.id,p_request_id,fp,item.id);
  return jsonb_build_object('id',item.id,'duplicate',not inserted);
end $$;

create function public.pplan_inbox(p_token_hash text,p_after timestamptz,p_after_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w uuid; result jsonb;
begin
  select workspace_id into w from ai_private.connections where token_hash=p_token_hash and revoked_at is null and role='planner';
  if not found then return jsonb_build_object('error','unauthorized'); end if;
  select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at,i.id),'[]'::jsonb) into result from (
    select id,kind,title,scheduled_at,due_at,parent_id,created_at from ai_private.inbox 
    where workspace_id=w and (p_after is null or (created_at,id)>(p_after,p_after_id)) order by created_at,id limit 100
  ) i;
  return jsonb_build_object('items',result);
end $$;
revoke all on function public.pplan_pair(text,text,text),public.pplan_submit(text,text,text,text,date,date,uuid),public.pplan_inbox(text,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.pplan_pair(text,text,text),public.pplan_submit(text,text,text,text,date,date,uuid),public.pplan_inbox(text,timestamptz,uuid) to service_role;
