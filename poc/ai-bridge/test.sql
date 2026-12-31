begin;
do $$
declare w1 uuid; w2 uuid; r jsonb; first_id uuid; second_id uuid; token1 text:=repeat('a',64); token2 text:=repeat('b',64); token3 text:=repeat('c',64); token4 text:=repeat('d',64);
begin
 insert into ai_private.workspaces default values returning id into w1;
 insert into ai_private.workspaces default values returning id into w2;
 insert into ai_private.pair_codes(code_hash,workspace_id,role,expires_at) values(repeat('1',64),w1,'agent',now()+interval '10 minutes'),(repeat('2',64),w1,'agent',now()+interval '10 minutes'),(repeat('3',64),w1,'planner',now()+interval '10 minutes'),(repeat('4',64),w2,'agent',now()+interval '10 minutes');
 r:=public.pplan_pair(repeat('1',64),token1,'Codex test'); if r->>'role'!='agent' then raise exception 'pair';end if;
 r:=public.pplan_pair(repeat('1',64),repeat('e',64),'replay'); if r->>'error'!='invalid_pair' then raise exception 'reuse';end if;
 perform public.pplan_pair(repeat('2',64),token2,'Other agent');
 perform public.pplan_pair(repeat('3',64),token3,'Planner');
 perform public.pplan_pair(repeat('4',64),token4,'Other user');
 r:=public.pplan_submit(token1,'p1','project','PoC project',null,null,null); first_id:=(r->>'id')::uuid; if first_id is null then raise exception 'create'; end if;
 r:=public.pplan_submit(token1,'t1','task','PoC task','2027-01-02',null,first_id); second_id:=(r->>'id')::uuid; if second_id is null then raise exception 'task';end if;
 r:=public.pplan_submit(token1,'t1','task','PoC task','2027-01-02',null,first_id); if not (r->>'duplicate')::boolean or (r->>'id')::uuid<>second_id then raise exception 'retry';end if;
 r:=public.pplan_submit(token1,'t1','task','Wrong','2027-01-02',null,first_id); if r->>'error'!='idempotency_conflict' then raise exception 'conflict';end if;
 r:=public.pplan_submit(token2,'t2','task','  PoC   task  ','2027-01-02',null,first_id); if not (r->>'duplicate')::boolean then raise exception 'cross-agent dedup';end if;
 r:=public.pplan_submit(token4,'t3','task','PoC task','2027-01-02',null,first_id); if r->>'error'!='invalid_parent' then raise exception 'isolation';end if;
 r:=public.pplan_submit(token4,'t4','task','Other workspace',null,null,null); if r->>'id' is null then raise exception 'other workspace create';end if;
 r:=public.pplan_inbox(token3,null,null); if jsonb_array_length(r->'items')<>2 then raise exception 'inbox count or isolation';end if;
 r:=public.pplan_inbox(token1,null,null); if r->>'error'!='unauthorized' then raise exception 'agent read';end if;
 r:=public.pplan_submit(token3,'x','task','no',null,null,null); if r->>'error'!='unauthorized' then raise exception 'planner write';end if;
 r:=public.pplan_submit(repeat('0',64),'x','task','no',null,null,null); if r->>'error'!='unauthorized' then raise exception 'invalid token';end if;
 if has_function_privilege('anon','public.pplan_submit(text,text,text,text,date,date,uuid)','EXECUTE') or has_function_privilege('authenticated','public.pplan_submit(text,text,text,text,date,date,uuid)','EXECUTE') then raise exception 'rpc exposed';end if;
 update ai_private.connections set revoked_at=now() where token_hash=token1;
 r:=public.pplan_submit(token1,'x','task','no',null,null,null); if r->>'error'!='unauthorized' then raise exception 'revocation';end if;
end $$;
select '14 checks passed; fixtures rolled back' as result;
rollback;
