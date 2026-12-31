const INSTALL = "# P.Plan AI Bridge (isolated PoC)\n\nPurpose: register only a task, project or date-based event that the user has actually committed to during ordinary conversation. Never register brainstorming, hypothetical options or another person's plans. Do not send the full conversation or unrelated private data. Never delete or modify existing planner records.\n\n## Connect once\nRequires explicit user consent, the user's one-time pairing code, an authorized outbound HTTPS tool, and secure credential storage. If you cannot execute authenticated POST requests or retain credentials securely, say so; do not simulate success.\nPOST https://ksqjgamilhvnzjlgawnh.supabase.co/functions/v1/ai-bridge/pair\nContent-Type: application/json\nBody: {\"code\":\"USER_ONE_TIME_CODE\",\"label\":\"Your AI service name\"}\nHTTP 201 returns token, connection_id and role. Save the token privately. Never print, share or log it. The pairing code is single-use and expires. Do not use a user password, planner sync code or another API key.\n\n## Register after a confirmed commitment\nPOST https://ksqjgamilhvnzjlgawnh.supabase.co/functions/v1/ai-bridge/submit\nAuthorization: Bearer YOUR_PRIVATE_TOKEN\nContent-Type: application/json\nBody: {\"request_id\":\"stable-unique-id-for-this-confirmed-intent\",\"kind\":\"task\",\"title\":\"연동 기능 테스트하기\",\"scheduled_at\":\"2027-01-02\",\"due_at\":null,\"parent_id\":null}\n\nkind: task, project, or event. Prefer a short title. Dates: YYYY-MM-DD in user's local timezone; distinguish execution date from deadline. If unknown, send null rather than guessing. Use stable request_id on retries. To associate a task with a new project, submit the project first and use its returned id as parent_id. Do not invent existing project IDs. Events currently support dates only, not start/end times.\nHTTP 201 = queued; HTTP 200 with duplicate=true = already registered; 401 = authentication failed; 409 = conflicting reuse of request ID; 429 = quota reached. Only say the task reached P.Plan's PoC inbox after a real successful response. A queue entry is not proof that the live planner UI updated.\n\nNo API access to read planner data, delete or edit records. The APIs are only for the isolated PoC. If the platform doesn't support the required tools/credential storage, integration is not supported yet. Respect platform policies and user authorization.\n";
const BASE = Deno.env.get("SUPABASE_URL")!;
const SECRET = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const cors = {"access-control-allow-origin":"https://nyunyu004.github.io","access-control-allow-methods":"POST, GET, OPTIONS","access-control-allow-headers":"authorization, content-type","vary":"Origin"};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status, headers: {...cors,"content-type": "application/json", "cache-control": "no-store"}});
const hash = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,"0")).join("");
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
const day = (v: unknown) => v == null || (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v);
const uuid = (v: unknown) => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
async function rpc(name: string, args: Record<string,unknown>) {
  const r = await fetch(BASE+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:SECRET,authorization:"Bearer "+SECRET,"content-type":"application/json"},body:JSON.stringify(args)});
  if(!r.ok) throw new Error("database_error");
  return await r.json();
}
Deno.serve(async req => {
  try {
    if(req.method==="OPTIONS") return new Response(null,{status:204,headers:cors});
    const path=new URL(req.url).pathname.replace(/^.*\/ai-bridge\/?/,"");
    if(req.method==="GET" && path==="install.md") return new Response(INSTALL,{headers:{"content-type":"text/plain; charset=utf-8","cache-control":"no-store"}});
    if(req.method==="GET" && path==="health") return json({ok:true,mode:"poc"});
    if(req.method!=="POST") return json({error:"method_not_allowed"},405);
    if(!["pair","submit","inbox","sync-pull","sync-commit"].includes(path)) return json({error:"not_found"},404);
    // Bound the body before parsing.
    const reader=req.body?.getReader(); let bytes=0; const chunks:Uint8Array[]=[];
    if(reader) { while(true){ const {done,value}=await reader.read(); if(done)break; bytes+=value.length;if(bytes>(path==="sync-commit"?1000000:4096)){await reader.cancel();return json({error:"too_large"},413);}chunks.push(value);} }
    let b; try{b=JSON.parse(await new Blob(chunks).text());}catch{return json({error:"invalid_json"},400);}
    if(!b || typeof b!=="object" || Array.isArray(b)) return json({error:"invalid_body"},400);
    if(path==="pair"){
      if(typeof b.code!=="string" || !/^[a-f0-9]{64}$/.test(b.code) || typeof b.label!=="string" || !b.label.trim() || b.label.trim().length>80)return json({error:"invalid_input"},400);
      const token=random(); const r=await rpc("pplan_pair",{p_code_hash:await hash(b.code),p_token_hash:await hash(token),p_label:b.label.trim()});
      return r.error?json(r,401):json({...r,token},201);
    }
    const m=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization")||"");
    if(!m)return json({error:"unauthorized"},401);
    const h=await hash(m[1]);
    if(path==="sync-pull"){
      const r=await rpc("pplan_sync_pull",{p_token_hash:h});return json(r,r.error?401:200);
    }
    if(path==="sync-commit"){
      if(typeof b.request_id!=="string"||!Number.isSafeInteger(b.base_rev)||!Array.isArray(b.ops))return json({error:"invalid_input"},400);
      const r=await rpc("pplan_sync_commit",{p_token_hash:h,p_request_id:b.request_id,p_base_rev:b.base_rev,p_ops:b.ops});
      return json(r,r.error?({unauthorized:401,revision_conflict:409,tombstone_conflict:409,idempotency_conflict:409}[r.error]||400):200);
    }
    if(path==="submit"){
      if(typeof b.request_id!=="string"||!b.request_id.trim()||b.request_id.length>128||!["task","project","event"].includes(b.kind)||typeof b.title!=="string"||!b.title.trim()||b.title.trim().length>200||!day(b.scheduled_at)||!day(b.due_at)||(b.parent_id!=null&&!uuid(b.parent_id)))return json({error:"invalid_input"},400);
      const r=await rpc("pplan_submit",{p_token_hash:h,p_request_id:b.request_id,p_kind:b.kind,p_title:b.title.trim(),p_scheduled_at:b.scheduled_at??null,p_due_at:b.due_at??null,p_parent_id:b.parent_id??null});
      return json(r,r.error?({unauthorized:401,invalid_parent:400,idempotency_conflict:409,daily_limit:429}[r.error]||400):r.duplicate?200:201);
    }
    if((b.after==null)!==(b.after_id==null)||(b.after!=null&&(typeof b.after!=="string"||isNaN(Date.parse(b.after))||!uuid(b.after_id))))return json({error:"invalid_cursor"},400);
    const r=await rpc("pplan_inbox",{p_token_hash:h,p_after:b.after??null,p_after_id:b.after_id??null});
    return json(r,r.error?401:200);
  } catch { return json({error:"internal_error"},500); }
});
