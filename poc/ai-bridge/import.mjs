import {findOpenNodePosition} from '../../prototype/src/store.js';
// Single-writer PoC: call only from planner, never from an external AI.
// Deterministic item id makes replay harmless; do not overwrite edits.
export function importInbox(store, rows) {
  const applied=[];
  store.beginBatch('외부 AI 작업 추가');
  try {
    for(const row of rows) {
      const id='ai_'+row.id;
      const parent=row.parent_id?'ai_'+row.parent_id:null;
      if(parent&&!store.getState().items[parent]) throw new Error('Parent not imported yet');
      if(!store.getState().items[id]) store.addItem({id,title:row.title,type:row.kind==='event'?'event':'task',category:row.kind==='project'?'project':row.kind==='event'?'event':'life',scheduledAt:row.scheduled_at,dueAt:row.due_at,source:'external_ai'},{label:'외부 AI 작업 추가'});
      if(!Object.values(store.getState().canvas.nodes).some(n=>n.itemId===id)){
        const p=findOpenNodePosition(store.getState(),72,72);
        store.placeOnCanvas(id,p.x,p.y,{label:'외부 AI 노드 추가'});
      }
      if(parent&&!store.getState().edges.some(e=>e.from===parent&&e.to===id&&e.type==='parent_child')){
        const r=store.tryAddEdge(parent,id,'parent_child');
        if(!r.ok)throw new Error(r.reason);
      }
      applied.push(id);
    }
  } finally {store.endBatch();}
  return applied;
}
