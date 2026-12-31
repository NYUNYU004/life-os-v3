create or replace function public.pplan_inbox(p_token_hash text,p_after timestamptz,p_after_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w uuid; result jsonb;
begin
  select workspace_id into w from ai_private.connections where token_hash=p_token_hash and revoked_at is null and role in ('planner','sync_owner');
  if not found then return jsonb_build_object('error','unauthorized'); end if;
  select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at,i.id),'[]'::jsonb) into result from (
    select id,kind,title,scheduled_at,due_at,parent_id,created_at from ai_private.inbox 
    where workspace_id=w and (p_after is null or (created_at,id)>(p_after,p_after_id)) order by created_at,id limit 100
  ) i;
  return jsonb_build_object('items',result);
end $$;
