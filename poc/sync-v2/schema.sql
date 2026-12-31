-- New P.Plan project only. Legacy daily-memo is not modified.
alter table ai_private.pair_codes drop constraint pair_codes_role_check;
alter table ai_private.pair_codes add constraint pair_codes_role_check check (role in ('agent','planner','sync_owner'));
alter table ai_private.connections drop constraint connections_role_check;
alter table ai_private.connections add constraint connections_role_check check (role in ('agent','planner','sync_owner'));

create table ai_private.sync_heads (
 workspace_id uuid primary key references ai_private.workspaces(id),
 rev bigint not null default 0
);
create table ai_private.sync_records (
 workspace_id uuid not null references ai_private.workspaces(id),
 record_key text not null check (length(record_key) between 1 and 300),
 value jsonb,
 deleted boolean not null default false,
 rev bigint not null,
 primary key(workspace_id,record_key)
);
create table ai_private.sync_history (
 workspace_id uuid not null references ai_private.workspaces(id),
 rev bigint not null,
 record_key text not null,
 old_value jsonb,
 new_value jsonb,
 action text not null check(action in ('put','delete','restore')),
 created_at timestamptz not null default now(),
 primary key(workspace_id,rev,record_key)
);
create table ai_private.sync_requests (
 connection_id uuid not null references ai_private.connections(id),
 request_id text not null,
 fingerprint text not null,
 result_rev bigint not null,
 primary key(connection_id,request_id)
);
alter table ai_private.sync_heads enable row level security;
alter table ai_private.sync_records enable row level security;
alter table ai_private.sync_history enable row level security;
alter table ai_private.sync_requests enable row level security;
revoke all on ai_private.sync_heads, ai_private.sync_records, ai_private.sync_history, ai_private.sync_requests from public,anon,authenticated;
grant select,insert,update on ai_private.sync_heads, ai_private.sync_records, ai_private.sync_history, ai_private.sync_requests to service_role;

create function public.pplan_sync_pull(p_token_hash text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w uuid; h bigint; records jsonb;
begin
 select workspace_id into w from ai_private.connections where token_hash=p_token_hash and revoked_at is null and role='sync_owner';
 if not found then return jsonb_build_object('error','unauthorized');end if;
 insert into ai_private.sync_heads(workspace_id) values(w) on conflict do nothing;
 select rev into h from ai_private.sync_heads where workspace_id=w for share;
 select coalesce(jsonb_object_agg(record_key,jsonb_build_object('value',case when deleted then null else value end,'deleted',deleted,'rev',rev)),'{}'::jsonb) into records
 from ai_private.sync_records where workspace_id=w;
 return jsonb_build_object('rev',h,'records',records);
end $$;

create function public.pplan_sync_commit(p_token_hash text,p_request_id text,p_base_rev bigint,p_ops jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare c ai_private.connections%rowtype; h bigint; op jsonb; prev ai_private.sync_records%rowtype; prior ai_private.sync_requests%rowtype; fp text; k text; a text; v jsonb;
begin
 select * into c from ai_private.connections where token_hash=p_token_hash and revoked_at is null and role='sync_owner';
 if not found then return jsonb_build_object('error','unauthorized');end if;
 if p_request_id is null or length(p_request_id) not between 1 and 128 or p_base_rev is null or p_base_rev<0 or jsonb_typeof(p_ops) is distinct from 'array' or jsonb_array_length(p_ops) not between 1 and 500 or pg_column_size(p_ops)>1000000 then return jsonb_build_object('error','invalid_input');end if;
 fp:=encode(sha256(convert_to(jsonb_build_array(p_base_rev,p_ops)::text,'UTF8')),'hex');
 insert into ai_private.sync_heads(workspace_id) values(c.workspace_id) on conflict do nothing;
 select rev into h from ai_private.sync_heads where workspace_id=c.workspace_id for update;
 select * into prior from ai_private.sync_requests where connection_id=c.id and request_id=p_request_id;
 if found then
   if fp<>prior.fingerprint then return jsonb_build_object('error','idempotency_conflict');end if;
   return jsonb_build_object('rev',prior.result_rev,'duplicate',true);
 end if;
 if h<>p_base_rev then return jsonb_build_object('error','revision_conflict','rev',h);end if;
 if (select count(distinct x->>'key') from jsonb_array_elements(p_ops) x)<>jsonb_array_length(p_ops) then return jsonb_build_object('error','invalid_input');end if;
 -- Validate every operation before writing any.
 for op in select * from jsonb_array_elements(p_ops) loop
  k:=op->>'key'; a:=op->>'action';
  if k is null or length(k) not between 1 and 300 or a is null or a not in ('put','delete','restore') or (a<>'delete' and (not(op?'value') or op->'value'='null'::jsonb)) then return jsonb_build_object('error','invalid_input');end if;
  select * into prev from ai_private.sync_records where workspace_id=c.workspace_id and record_key=k;
  if found and prev.deleted and a='put' then return jsonb_build_object('error','tombstone_conflict','key',k);end if;
  if a='restore' and (not found or not prev.deleted) then return jsonb_build_object('error','invalid_restore','key',k);end if;
 end loop;
 h:=h+1;
 for op in select * from jsonb_array_elements(p_ops) loop
  k:=op->>'key'; a:=op->>'action'; v:=op->'value';
  select * into prev from ai_private.sync_records where workspace_id=c.workspace_id and record_key=k;
  if a='delete' then v:=prev.value;end if;
  insert into ai_private.sync_history(workspace_id,rev,record_key,old_value,new_value,action) values(c.workspace_id,h,k,prev.value,v,a);
  insert into ai_private.sync_records values(c.workspace_id,k,v,a='delete',h) on conflict(workspace_id,record_key) do update set value=excluded.value,deleted=excluded.deleted,rev=excluded.rev;
 end loop;
 update ai_private.sync_heads set rev=h where workspace_id=c.workspace_id;
 insert into ai_private.sync_requests values(c.id,p_request_id,fp,h);
 return jsonb_build_object('rev',h,'duplicate',false);
end $$;
revoke all on function public.pplan_sync_pull(text),public.pplan_sync_commit(text,text,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.pplan_sync_pull(text),public.pplan_sync_commit(text,text,bigint,jsonb) to service_role;
