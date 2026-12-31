/* P.Plan record-level sync. Existing store remains the UI source of truth. */
const copy=x=>JSON.parse(JSON.stringify(x));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const key=(kind,id)=>kind+'/'+encodeURIComponent(id);
const lists=['edges','questions','rawCaptures'];
const maps=['items','stickies'];
const localSettings=new Set(['_syncV2Base','_syncV2Workspace','aiPocReceipts','mobilePreview','pcView','activeFilter','leftWidthPct','leftCollapsed','leftCollapsedProjects']);
export function flattenState(s){
 const out={};
 for(const k of maps)for(const [id,v] of Object.entries(s[k]||{}))out[key(k,id)]=copy(v);
 const list=(k,a)=>{const order=[];for(let i=0;i<a.length;i++){const v=a[i],id=v?.id??'index-'+i;const x=key(k,id);if(own(out,x))throw Error('duplicate record '+x);out[x]=copy(v);order.push(x);}out['order/'+k]=order;};
 for(const k of lists)list(k,s[k]||[]);
 for(const [id,v] of Object.entries(s.canvas?.nodes||{}))out[key('nodes',id)]=copy(v);
 list('groups',s.canvas?.groups||[]);
 for(const [k,v] of Object.entries(s.canvas||{}))if(!['nodes','groups','view'].includes(k))out[key('canvas',k)]=copy(v);
 for(const [k,v] of Object.entries(s.settings||{}))if(!localSettings.has(k))out[key('settings',k)]=copy(v);
 // Nonvolatile metadata only; record mutations are versioned on server.
 for(const [k,v] of Object.entries(s.meta||{}))if(!['updatedAt','editSeq','remoteRev'].includes(k))out[key('meta',k)]=copy(v);
 return out;
}
export function inflateState(records,empty,local){
 const s=copy(empty);s.settings={...s.settings,...(local?.settings||{})};s.canvas.view=copy(local?.canvas?.view||s.canvas.view);
 const vals={}, order={};
 for(const [k,r] of Object.entries(records||{})){if(r.deleted)continue;const slash=k.indexOf('/');if(slash<0)continue;const kind=k.slice(0,slash),id=decodeURIComponent(k.slice(slash+1)),v=copy(r.value);
  if(['__proto__','prototype','constructor'].includes(id))continue;
  if(maps.includes(kind))s[kind][id]=v;
  else if(kind==='nodes')s.canvas.nodes[id]=v;
  else if(kind==='canvas')s.canvas[id]=v;
  else if(kind==='settings'&&!localSettings.has(id))s.settings[id]=v;
  else if(kind==='meta')s.meta[id]=v;
  else if(kind==='order')order[id]=v;
  else if([...lists,'groups'].includes(kind))(vals[kind]||={})[k]=v;
 }
 for(const kind of [...lists,'groups']){const m=vals[kind]||{},ids=[...new Set([...(order[kind]||[]),...Object.keys(m)])];const a=ids.filter(k=>own(m,k)).map(k=>m[k]);if(kind==='groups')s.canvas.groups=a;else s[kind]=a;}
 // Referential safety: don't recreate nodes/edges of deleted tasks.
 s.edges=s.edges.filter(e=>s.items[e.from]&&s.items[e.to]);
 for(const [id,n] of Object.entries(s.canvas.nodes))if(!s.items[n.itemId])delete s.canvas.nodes[id];
 return s;
}
export function diffRecords(base,local){const ops=[];for(const k of new Set([...Object.keys(base||{}),...Object.keys(local||{})])){
 const b=base[k],l=local[k];if(b?.deleted){if(own(local,k))continue;else continue;}
 if(!own(local,k)){if(b)ops.push({key:k,action:'delete'});continue;}
 if(!b||!same(b.value,l))ops.push({key:k,action:'put',value:l});
 }return ops;}
// Rebase only actual local changes onto newer server values. Never replay stale absent records.
export function rebaseOps(base,remote,local){
 const ops=[],conflicts=[];
 for(const op of diffRecords(base,local)){
  const b=base[op.key],r=remote[op.key];
  const unchanged=(!b&&!r)||(b&&r&&b.deleted===r.deleted&&same(b.value,r.value));
  if(unchanged){ops.push(op);continue;}
  if(op.action==='delete'&&r?.deleted)continue;
  if(op.action==='put'&&r&&!r.deleted&&same(op.value,r.value))continue;
  // For ordered record lists, concurrent additions retain both orders; deleted entries are filtered at inflate.
  if(op.key.startsWith('order/')&&op.action==='put'&&Array.isArray(op.value)&&Array.isArray(r?.value)){
   ops.push({...op,value:[...new Set([...r.value,...op.value])]});continue;
  }
  if(r?.deleted){conflicts.push({key:op.key,reason:'deleted_remote'});continue;}
  conflicts.push({key:op.key,reason:'concurrent_change'});
 }
 return {ops,conflicts};
}
