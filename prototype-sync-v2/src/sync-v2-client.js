import {createEmptyState} from '../../prototype/src/store.js?v=r17-20270101e';
import {flattenState,inflateState,rebaseOps} from './sync-v2-records.js?v=2';
const OWNED_SETTINGS=new Set(['uiFontScale','doneDisplay','canvasFilter','todayLayout','homeWorkspace','detailPanelWidth']);
const manage=k=>!k.startsWith('settings/')||OWNED_SETTINGS.has(decodeURIComponent(k.slice(9)));
const subset=o=>Object.fromEntries(Object.entries(o).filter(([k])=>manage(k)));
const snapshot=s=>JSON.stringify(subset(flattenState(s)));
const validPull=r=>!!r&&typeof r==='object'&&!Array.isArray(r)&&!!r.records&&typeof r.records==='object'&&!Array.isArray(r.records)&&Number.isSafeInteger(r.rev);
export function createRecordSync({store,post,token,toast,importAiRows}){
 let base=store.getState().settings._syncV2Base||null,busy=false,warning='';
 function say(m){if(warning!==m){warning=m;toast(m,'warn');}}
 function warnSync(e){if(!e||e.message!=='revision_conflict')say('동기화 대기: '+(e&&e.message));}
 function applyRemote(remote,first=false){
  const restored=inflateState(remote.records,createEmptyState(),store.getState());
  const receipts={...(store.getState().settings.aiPocReceipts||{})};
  for(const k of Object.keys(remote.records))if(k.startsWith('items/ai_'))receipts[decodeURIComponent(k.slice(9))]=true;
  restored.settings.aiPocReceipts=receipts;
  restored.settings._syncV2Base=remote;
  if(first)store.loadState(restored);
  else{
   store.applyRemoteState(restored,{rev:remote.rev});
   for(const k of OWNED_SETTINGS)if(JSON.stringify(store.getState().settings[k])!==JSON.stringify(restored.settings[k]))store.setSetting(k,restored.settings[k]);
   store.setSetting('aiPocReceipts',receipts);
   store.setSetting('_syncV2Base',remote);
  }
  base=remote;
 }
 // AI Bridge inbox → P.Plan. `remote` is a validated sync-pull result from this tick: its `items/ai_*`
 // tombstones are receipts, so a deleted AI task is never revived from the inbox.
 async function pullInbox(remote){
  let a=null, aid=null,total=0;
  for(let page=0;page<20;page++){
   const r=await post('inbox',{after:a,after_id:aid},token);
   const items=r.items; if(!Array.isArray(items))throw Error('invalid_inbox');
   // A tombstone in the server is a receipt: never revive it from the AI inbox.
   const incoming=items.filter(i=>!remote.records['items/ai_'+i.id]);
   total+=importAiRows(store,incoming).length;
   if(items.length<100)break; const last=items.at(-1);a=last.created_at;aid=last.id;
  }
  if(total){if(!await store.retrySave())throw Error('local_save_failed');toast('AI 할 일 '+total+'개를 반영했어요.');}
  return total;
 }
 // Sync pull/commit half of a tick. Returns true when it finished cleanly, false when it deferred
 // (conflict, concurrent local edit, empty-remote guard). `cur.remote` keeps the latest validated pull.
 async function syncOnce(cur){
  let remote=await post('sync-pull',{},token);
  if(!validPull(remote))throw Error('invalid_sync_pull');
  cur.remote=remote;
  const recordCount=Object.keys(remote.records).length,itemCount=Object.keys(remote.records).filter(k=>k.startsWith('items/')&&!remote.records[k].deleted).length;
  console.info('[P.Plan sync-v2] pull rev='+remote.rev+' records='+recordCount+' items='+itemCount);
  if(!base){
   if(recordCount===0&&Object.keys(store.getState().items||{}).length>0){say('동기화 데이터가 비어 있어 로컬 작업을 지우지 않았습니다. 연결 역할을 확인해 주세요.');return false;}
   applyRemote(remote,true);if(!await store.retrySave())throw Error('local_save_failed');
   toast('동기화 작업 '+itemCount+'개를 불러왔어요.');
  }
  else{
   const local=flattenState(store.getState()),stamp=snapshot(store.getState());
   const plan=rebaseOps(subset(base.records),subset(remote.records),subset(local));
   if(plan.conflicts.length){say('동기화 충돌: 로컬 수정은 보존했습니다. 자동 덮어쓰지 않습니다.');return false;}
   if(plan.ops.length){
    // Requests are atomic; repeat on transient failure with latest revision.
    await post('sync-commit',{request_id:crypto.randomUUID(),base_rev:remote.rev,ops:plan.ops},token);
    remote=await post('sync-pull',{},token);
    if(!validPull(remote))throw Error('invalid_sync_pull');
    cur.remote=remote;
   }
   // Editing while requests are in flight: keep prior baseline and rebase next tick.
   if(snapshot(store.getState())!==stamp)return false;
   if(remote.rev!==base.rev||JSON.stringify(remote.records)!==JSON.stringify(base.records)){applyRemote(remote);if(!await store.retrySave())throw Error('local_save_failed');}
  }
  return true;
 }
 async function step(){
  if(busy||document.hidden)return;
  busy=true;
  const cur={remote:null};
  try{
   let synced=false;
   try{synced=await syncOnce(cur);}catch(e){warnSync(e);}
   // AI inbox polling is independent of the sync outcome: a conflict, a local edit in flight, a
   // revision_conflict or a commit error must not stop a newly submitted AI task from arriving.
   // Skipped only when this tick has no validated server pull (remote null), because its tombstones are receipts.
   if(cur.remote){
    try{await pullInbox(cur.remote);if(synced)warning='';}catch(e){warnSync(e);}
   }
  }finally{busy=false;}
 }
 return {step};
}
