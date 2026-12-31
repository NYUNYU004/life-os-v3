begin;
do $$
declare w uuid; other uuid; a text:=repeat('a',64); b text:=repeat('b',64); c text:=repeat('c',64); d text:=repeat('d',64); r jsonb;
begin
 insert into ai_private.workspaces default values returning id into w;
 insert into ai_private.workspaces default values returning id into other;
 insert into ai_private.connections(workspace_id,token_hash,role,label) values (w,a,'sync_owner','PC'),(w,b,'sync_owner','mobile'),(w,c,'agent','AI'),(other,d,'sync_owner','other');
 r:=public.pplan_sync_commit(a,'first',0,'[{"key":"item:1","action":"put","value":{"title":"old"}},{"key":"item:2","action":"put","value":{"title":"existing"}}]'); if (r->>'rev')::int<>1 then raise exception 'initial';end if;
 r:=public.pplan_sync_commit(b,'old-client',0,'[{"key":"item:3","action":"put","value":{"title":"new"}}]');if r->>'error'<>'revision_conflict' then raise exception 'stale write';end if;
 r:=public.pplan_sync_commit(b,'rebased',1,'[{"key":"item:3","action":"put","value":{"title":"new"}}]');if (r->>'rev')::int<>2 then raise exception 'rebase';end if;
 r:=public.pplan_sync_commit(b,'rebased',1,'[{"key":"item:3","action":"put","value":{"title":"new"}}]');if r->>'duplicate'<>'true' then raise exception 'retry';end if;
 r:=public.pplan_sync_commit(a,'delete',2,'[{"key":"item:1","action":"delete"}]');if (r->>'rev')::int<>3 then raise exception 'delete';end if;
 r:=public.pplan_sync_commit(b,'resurrect',3,'[{"key":"item:1","action":"put","value":{"title":"old"}}]');if r->>'error'<>'tombstone_conflict' then raise exception 'resurrected';end if;
 r:=public.pplan_sync_pull(a);if r#>>'{records,item:1,deleted}'<>'true' or r#>>'{records,item:2,value,title}'<>'existing' or r#>>'{records,item:3,value,title}'<>'new' then raise exception 'records lost';end if;
 r:=public.pplan_sync_pull(c);if r->>'error'<>'unauthorized' then raise exception 'agent read';end if;
 r:=public.pplan_sync_commit(c,'bad',3,'[{"key":"item:2","action":"delete"}]');if r->>'error'<>'unauthorized' then raise exception 'agent delete';end if;
 r:=public.pplan_sync_pull(d);if r->'records'<>'{}'::jsonb then raise exception 'isolation';end if;
 r:=public.pplan_sync_commit(a,'explicit-restore',3,'[{"key":"item:1","action":"restore","value":{"title":"restored"}}]');if (r->>'rev')::int<>4 then raise exception 'explicit restore';end if;
 if (select count(*) from ai_private.sync_history where workspace_id=w)<>5 then raise exception 'history';end if;
end $$;
select 'PASS: CAS, concurrent edits, retry, tombstone, explicit restore, history, role and tenant isolation' as result;
rollback;
