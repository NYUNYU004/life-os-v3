/* Opt-in, isolated P.Plan PoC. No existing sync workspace is read or written. */
import {findOpenNodePosition} from '../../prototype/src/store.js?v=r17-20270102b';
const BASE='https://ksqjgamilhvnzjlgawnh.supabase.co/functions/v1/ai-bridge';
const TOKEN_KEY='pplan.ai-poc.reader.v1';
export function importAiRows(store, rows) {
  const applied=[];
  const receipts={...(store.getState().settings.aiPocReceipts||{})};
  store.beginBatch('외부 AI 작업 추가');
  try {
    for(const row of rows){
      if(!/^[0-9a-f-]{36}$/i.test(row.id)||!['task','project','event'].includes(row.kind)||typeof row.title!=='string')continue;
      if(receipts[row.id])continue;
      const id='ai_'+row.id, parent=row.parent_id?'ai_'+row.parent_id:null;
      if(parent&&!store.getState().items[parent])continue;
      if(!store.getState().items[id])store.addItem({id,title:row.title,type:row.kind==='event'?'event':'task',category:row.kind==='project'?'project':row.kind==='event'?'event':'life',scheduledAt:row.scheduled_at||null,dueAt:row.due_at||null,source:'external_ai'},{label:'외부 AI 작업 추가'});
      if(!Object.values(store.getState().canvas.nodes).some(n=>n.itemId===id)){
        const p=findOpenNodePosition(store.getState(),72,72);
        store.placeOnCanvas(id,p.x,p.y,{label:'외부 AI 노드 추가'});
      }
      if(parent&&!store.getState().edges.some(e=>e.from===parent&&e.to===id&&e.type==='parent_child')){
        if(!store.tryAddEdge(parent,id,'parent_child').ok)continue;
      }
      receipts[row.id]=true; applied.push(id);
    }
    if(applied.length)store.setSetting('aiPocReceipts',receipts);
  } finally {store.endBatch();}
  return applied;
}
async function post(path,body,token){
  const r=await fetch(BASE+'/'+path,{method:'POST',cache:'no-store',credentials:'omit',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)});
  const b=await r.json();
  if(!r.ok)throw new Error(b.error||'api_error');
  return b;
}
export async function startAiPoc({store,toast}){
  if(new URLSearchParams(location.search).get('ai-poc')!=='1')return;
  document.title='P.Plan · AI 연동 테스트';
  // Never interpret this fragment as a production sync code; remove before network requests.
  const code=new URLSearchParams(location.hash.slice(1)).get('aiPair');
  if(code)history.replaceState(null,'',location.pathname+location.search);
  let token,role;
  try{
    token=localStorage.getItem(TOKEN_KEY);role=localStorage.getItem(TOKEN_KEY+'.role');
    if(code){
      const r=await post('pair',{code,label:'P.Plan isolated reader'});
      if(!['planner','sync_owner'].includes(r.role)||typeof r.token!=='string')throw new Error('wrong_role');
      token=r.token;role=r.role;localStorage.setItem(TOKEN_KEY,token);localStorage.setItem(TOKEN_KEY+'.role',role);
      // A new pairing may point at a different workspace: drop the old sync baseline so the next pull replaces local state instead of rebasing the old workspace onto it.
      store.setSetting('_syncV2Base',null);
    }
  }catch(e){toast('AI 테스트 연결 실패: '+e.message,'warn');return;}
  if(!token){toast('AI 연동 테스트: 일회용 연결 링크가 필요합니다.','warn');return;}
  console.info('[P.Plan sync-v2] role='+role);
  if(role==='sync_owner'){
    const {createRecordSync}=await import('./sync-v2-client.js?v=3');
    const controller=createRecordSync({store,post,token,toast,importAiRows});
    await controller.step();
    setInterval(()=>controller.step(),5000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)controller.step();});
    return;
  }
  // Use one active tab. Web Locks avoids simultaneous ingestion where supported.
  let busy=false;
  const poll=async()=>{
    if(busy||document.hidden)return;
    busy=true;
    try{
      const run=async()=>{
        let after=null,after_id=null,added=0;
        // Read complete pages every poll; receipts prevent undo/deleted tasks reappearing.
        for(let p=0;p<20;p++){
          const {items}=await post('inbox',{after,after_id},token);
          if(!Array.isArray(items))throw new Error('invalid_inbox');
          const ids=importAiRows(store,items);added+=ids.length;
          if(items.length<100)break;
          const last=items.at(-1);after=last.created_at;after_id=last.id;
        }
        if(added){const saved=await store.retrySave();if(!saved)throw new Error('local_save_failed');toast('AI 작업 '+added+'개가 반영됐어요.');}
      };
      if(navigator.locks?.request)await navigator.locks.request('pplan-ai-poc-import',{ifAvailable:true},async lock=>{if(lock)await run();});
      else await run();
    }catch(e){console.warn('[P.Plan AI PoC]',e.message);toast('AI 테스트 수신 실패: '+e.message,'warn');}
    finally{busy=false;}
  };
  await poll();
  setInterval(poll,5000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)poll();});
}
