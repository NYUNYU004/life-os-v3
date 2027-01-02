/*
 * PPLAN (피플랜) — PC↔모바일 실시간 동기화 (선택형 · 로컬 우선)
 * ---------------------------------------------------------------------------
 * - 1차 저장소는 언제나 브라우저 IndexedDB(life-os-v3-db / life-os-v3) 이다.
 * - 동기화 코드(URL 해시 #sync=<code> 또는 설정)가 있을 때만 외부(Supabase)와 통신한다.
 *   코드가 없으면 모든 메서드는 안전한 no-op(상태 'off').
 * - 기존 daily-memo 앱이 쓰는 Supabase 프로젝트(kircwomsiuqncxdrnvcs, Seoul)의
 *   public.memos 테이블을 그대로 재사용한다(별도 SQL/테이블 생성 불필요):
 *     id           = 'pplan_doc:<syncCode>'
 *     workspace_id = 'pplan:<syncCode>'      ← daily-memo 의 workspace_id 와 격리
 *     text         = JSON 문자열(문서 전체 상태 + rev/clientId)
 *     date_label   = 'pplan-doc'
 * - 관리자(비밀) 키나 비밀 자격증명은 쓰지 않는다. 공개 anon 키 + 동기화 코드로 방을 분리한다.
 * - 실시간: supabase-js(postgres_changes, memos) + 폴백 폴링(기본 4초).
 * - 충돌: 문서 단위 last-write-wins(rev = epoch ms, 단조 증가). 자기 클라이언트의 에코는 무시.
 */

import { VERSION, validateImportedState, clone } from './store.js?v=r17-20270102b';

/* 공개 클라이언트 설정 (anon 키는 공개용 — 관리자 비밀 키 아님) */
export const SUPABASE_URL = 'https://kircwomsiuqncxdrnvcs.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImtpcmN3b21zaXVxbmN4ZHJudmNzIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgwNTM4NzYsImV4cCI6MjExMzYyOTg3Nn0._XQejJxj-JApwRTSjWqM7MyUfPwv3sdsmJ7lQv9Yp60';
export const SUPABASE_CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
export const SYNC_TABLE = 'memos';
export const SYNC_DOC_PREFIX = 'pplan_doc:';
export const SYNC_WORKSPACE_PREFIX = 'pplan:';
export const SYNC_SCHEMA = 1;
export const SYNC_CODE_RE = /^[A-Za-z0-9_-]{8,64}$/;

/* ------------------------------------------------------------------ */
/* 동기화 코드 (방 키)                                                 */
/* ------------------------------------------------------------------ */

export function isValidSyncCode(code) {
  return typeof code === 'string' && SYNC_CODE_RE.test(code.trim());
}

/**
 * 코드 입력/URL/해시에서 동기화 코드를 뽑는다.
 *  - 'AbCd1234'                        → 그대로
 *  - '.../#sync=AbCd1234'              → 해시의 sync
 *  - '.../?sync=AbCd1234'              → 쿼리의 sync
 *  - '.../#key=AbCd1234'               → 해시의 key (별칭)
 *  - 'sync=AbCd1234'                   → 파라미터 형식
 * 8~64자 [A-Za-z0-9_-] 가 아니면 ''.
 */
export function extractSyncCode(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return '';
  let v = raw;
  const m = /[#?&](?:sync|key)=([^&#\s]+)/.exec(v);
  if (m) v = m[1];
  else if (/^(?:sync|key)=/.test(v)) v = v.replace(/^(?:sync|key)=/, '');
  try {
    v = decodeURIComponent(v);
  } catch (e) {
    /* 이미 디코딩된 값 */
  }
  v = v.trim();
  return isValidSyncCode(v) ? v : '';
}

/** URL 해시/쿼리에서 코드를 찾는다 (#sync= 우선, 없으면 #key=). */
export function parseSyncHash(hash) {
  const h = String(hash == null ? '' : hash);
  if (!h) return '';
  return extractSyncCode(h);
}

export function generateSyncCode() {
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function' && typeof Uint8Array !== 'undefined') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 16; i += 1) out += alphabet[bytes[i] % alphabet.length];
    return out;
  }
  for (let i = 0; i < 16; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

/** 동기화 링크 만들기 (base = origin + pathname + search) */
export function buildSyncLink(code, base) {
  const c = extractSyncCode(code);
  if (!c) return '';
  const b = String(base || '').replace(/#.*$/, '');
  return `${b}#sync=${c}`;
}

export function docIdForCode(code) {
  return SYNC_DOC_PREFIX + code;
}

export function workspaceForCode(code) {
  return SYNC_WORKSPACE_PREFIX + code;
}

/* ------------------------------------------------------------------ */
/* 직렬화 / 역직렬화                                                    */
/* ------------------------------------------------------------------ */

export function buildSyncPayload(state, meta) {
  const m = meta || {};
  const rev = Number(m.rev) || Date.now();
  return {
    app: 'pplan',
    schema: SYNC_SCHEMA,
    version: VERSION,
    clientId: String(m.clientId || ''),
    rev,
    updatedAt: m.updatedAt || new Date(rev).toISOString(),
    state: clone({
      version: VERSION,
      items: (state && state.items) || {},
      edges: (state && state.edges) || [],
      stickies: (state && state.stickies) || {},
      canvas: (state && state.canvas) || {},
      questions: (state && state.questions) || [],
      rawCaptures: (state && state.rawCaptures) || [],
      settings: (state && state.settings) || {},
      meta: (state && state.meta) || {},
    }),
  };
}

export function parseSyncPayload(input) {
  let obj = input;
  if (typeof input === 'string') {
    try {
      obj = JSON.parse(input);
    } catch (e) {
      return { ok: false, reason: '동기화 JSON 문법이 올바르지 않습니다.' };
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, reason: '동기화 페이로드가 객체가 아닙니다.' };
  if (obj.app !== 'pplan') return { ok: false, reason: 'PPLAN 동기화 페이로드가 아닙니다.' };
  if (obj.schema !== SYNC_SCHEMA) return { ok: false, reason: '지원하지 않는 동기화 스키마입니다.' };
  if (obj.version !== VERSION) return { ok: false, reason: '지원하지 않는 데이터 버전입니다.' };
  if (typeof obj.rev !== 'number' || !isFinite(obj.rev)) return { ok: false, reason: 'rev 값이 없습니다.' };
  const v = validateImportedState(obj.state);
  if (!v.ok) return { ok: false, reason: v.reason };
  return {
    ok: true,
    payload: {
      app: 'pplan',
      schema: SYNC_SCHEMA,
      version: VERSION,
      clientId: typeof obj.clientId === 'string' ? obj.clientId : '',
      rev: obj.rev,
      updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date(obj.rev).toISOString(),
      state: v.state,
    },
  };
}

/** documents 행(memos 테이블 row)으로 변환 */
export function buildDocRow(code, payload, nowMs) {
  const t = Number(nowMs) || Date.now();
  return {
    id: docIdForCode(code),
    workspace_id: workspaceForCode(code),
    text: JSON.stringify(payload),
    pinned: false,
    date_label: 'pplan-doc',
    created_at: t,
    updated_at: t,
  };
}

export function rowToSyncPayload(row) {
  if (!row || typeof row.text !== 'string') return { ok: false, reason: '원격 문서가 비어 있습니다.' };
  return parseSyncPayload(row.text);
}

/* ------------------------------------------------------------------ */
/* 충돌 / 에코 방지 규칙 (순수 함수)                                      */
/* ------------------------------------------------------------------ */

/** 다른 기기에서 온 페이로드를 적용할지 결정한다. */
export function decideRemote(payload, ctx) {
  const c = ctx || {};
  if (!payload) return { action: 'ignore', reason: 'invalid' };
  if (c.clientId && payload.clientId && payload.clientId === c.clientId) return { action: 'ignore', reason: 'echo' };
  if (typeof c.lastRev === 'number' && c.lastRev > 0 && payload.rev <= c.lastRev) return { action: 'ignore', reason: 'stale' };
  return { action: 'apply', reason: 'newer' };
}

/**
 * 동기화에 처음 연결될 때: 원격이 없으면 내 상태를 올리고, 있으면
 * 마지막 로컬 편집 시각(meta.updatedAt)과 원격 rev(epoch ms)를 비교해 승자를 고른다.
 * 반환: 'push' | 'apply'
 */
export function resolveInitialJoin(options) {
  const o = options || {};
  if (!o.remote) return 'push';
  const localMs = Number(o.localUpdatedAtMs) || 0;
  if (localMs > o.remote.rev) return 'push';
  return 'apply';
}

export function nextRev(nowMs, lastRev) {
  return Math.max(Number(nowMs) || 0, (Number(lastRev) || 0) + 1);
}

/* ------------------------------------------------------------------ */
/* r29 — 최초 연결 시 양쪽 기기 데이터 안전 병합 (id 기준 합집합)          */
/* ------------------------------------------------------------------ */

function recordTimeMs(rec) {
  if (!rec || typeof rec !== 'object') return 0;
  const t = Date.parse(rec.updatedAt || rec.createdAt || rec.completedAt || rec.archivedAt || '');
  return isFinite(t) ? t : 0;
}

function pickNewerRecord(a, b) {
  // a=로컬, b=원격. updatedAt/createdAt 이 더 최신인 쪽을 고른다(같으면 원격 유지).
  if (!a) return clone(b);
  if (!b) return clone(a);
  return recordTimeMs(a) > recordTimeMs(b) ? clone(a) : clone(b);
}

function mergeRecordMap(localMap, remoteMap, stats, kind) {
  const out = {};
  const a = localMap && typeof localMap === 'object' ? localMap : {};
  const b = remoteMap && typeof remoteMap === 'object' ? remoteMap : {};
  const keys = Object.keys(a).concat(Object.keys(b).filter((k) => !Object.prototype.hasOwnProperty.call(a, k)));
  for (const k of keys) {
    const x = a[k];
    const y = b[k];
    if (x && y) {
      out[k] = pickNewerRecord(x, y);
      if (recordTimeMs(x) > recordTimeMs(y)) stats.updated += 1;
    } else if (x) {
      out[k] = clone(x);
      stats.addedLocal += 1;
    } else {
      out[k] = clone(y);
      stats.addedRemote += 1;
    }
  }
  void kind;
  return out;
}

function recordListKey(rec, fallback) {
  if (rec && typeof rec === 'object') {
    if (rec.id) return `id:${rec.id}`;
    if (rec.from && rec.to) return `e:${rec.from}>${rec.to}:${rec.type || ''}`;
  }
  return `raw:${fallback}:${JSON.stringify(rec)}`;
}

function mergeRecordList(localList, remoteList, stats) {
  const out = [];
  const seen = new Map();
  const a = Array.isArray(localList) ? localList : [];
  const b = Array.isArray(remoteList) ? remoteList : [];
  b.forEach((rec, i) => {
    const k = recordListKey(rec, `r${i}`);
    seen.set(k, out.length);
    out.push(clone(rec));
  });
  a.forEach((rec, i) => {
    const k = recordListKey(rec, `l${i}`);
    if (seen.has(k)) {
      const idx = seen.get(k);
      const cur = out[idx];
      out[idx] = pickNewerRecord(rec, cur);
      if (recordTimeMs(rec) !== recordTimeMs(cur)) stats.updated += 1;
    } else {
      seen.set(k, out.length);
      out.push(clone(rec));
      stats.addedLocal += 1;
    }
  });
  return out;
}

/**
 * 최초 동기화 연결에서 로컬 문서와 원격 문서를 id 기준으로 합집합 병합한다.
 *  - 항목(items) · 포스트잇(stickies) · 프로젝트(project 항목) · 연결(edges) · 알림(questions) · 원문(rawCaptures)을 합친다.
 *  - 같은 id 가 양쪽에 있으면 수정 시각(updatedAt/createdAt)이 더 최신인 쪽을 남긴다.
 *  - 명시적 삭제(완료 비우기·초기화·삭제)가 다시 살아나지 않도록 이 병합은 '코드당 기기당 최초 1회'만 수행한다.
 * 반환: { state, changed, stats }
 */
export function mergeSyncStates(localState, remoteState) {
  const L = localState || {};
  const R = remoteState || {};
  const stats = { addedLocal: 0, addedRemote: 0, updated: 0 };
  const items = mergeRecordMap(L.items, R.items, stats, 'items');
  const stickies = mergeRecordMap(L.stickies, R.stickies, stats, 'stickies');
  const edges = mergeRecordList(L.edges, R.edges, stats);
  const questions = mergeRecordList(L.questions, R.questions, stats);
  const rawCaptures = mergeRecordList(L.rawCaptures, R.rawCaptures, stats);
  const lc = (L.canvas && typeof L.canvas === 'object') ? L.canvas : {};
  const rc = (R.canvas && typeof R.canvas === 'object') ? R.canvas : {};
  const ln = (lc.nodes && typeof lc.nodes === 'object') ? lc.nodes : {};
  const rn = (rc.nodes && typeof rc.nodes === 'object') ? rc.nodes : {};
  const localHasCanvas = Object.keys(ln).length > 0;
  const canvasBase = localHasCanvas ? clone(lc) : clone(rc);
  const canvas = Object.assign({}, canvasBase);
  canvas.nodes = mergeRecordMap(lc.nodes, rc.nodes, stats, 'nodes');
  canvas.groups = mergeRecordList(lc.groups, rc.groups, stats);
  const lm = (L.meta && typeof L.meta === 'object') ? L.meta : {};
  const rm = (R.meta && typeof R.meta === 'object') ? R.meta : {};
  const localNewer = recordTimeMs(lm) > recordTimeMs(rm);
  const meta = Object.assign({}, clone(rm), clone(lm));
  const baseMs = Math.max(recordTimeMs(lm), recordTimeMs(rm));
  meta.updatedAt = new Date(baseMs || Date.now()).toISOString();
  meta.editSeq = Math.max(Number(lm.editSeq) || 0, Number(rm.editSeq) || 0);
  const state = {
    version: L.version || R.version,
    items,
    edges,
    stickies,
    canvas,
    questions,
    rawCaptures,
    settings: Object.assign({}, clone(R.settings || {}), clone(L.settings || {})),
    meta,
  };
  const changed = stats.addedLocal > 0 || stats.addedRemote > 0 || stats.updated > 0;
  void localNewer;
  return { state, changed, stats };
}

export function syncJoinKey(code) {
  return `pplan-sync-joined:${code}`;
}

/** r32: 사용자가 손대지 않은 기본 시드(demo·subtask 만 있고 편집 흔적·수동 배치·원문 캡처 없음)인지 판별.
 *  새 기기/새 브라우저에서 #sync= 원격 방에 처음 붙을 때, 이 기본 시드(치과 예약·운동 30분 등)를
 *  원격 방에 합쳐 넣지 않고 원격 데이터를 그대로 따르게 하는 데 쓴다. */
export function isUntouchedDemoSeedState(state) {
  const st = state || {};
  const items = Object.values(st.items || {});
  if (!items.length) return true;
  if (!items.every((i) => i && (i.source === 'demo' || i.source === 'subtask'))) return false;
  if (!items.every((i) => !i.updatedAt || i.updatedAt === i.createdAt)) return false;
  if ((st.rawCaptures || []).length > 0) return false;
  const nodes = Object.values((st.canvas && st.canvas.nodes) || {});
  if (!nodes.every((n) => n && !n.manual && !n.locked)) return false;
  return true;
}

/** 최조 연결 판단(순수 함수) — r29: 코드당 기기당 최초 연결이면 합집합 병합, 아니면 기존 rev 비교. */
export function planInitialJoin(options) {
  const o = options || {};
  if (!o.remote) return { action: 'push', reason: 'empty-remote' };
  if (o.remote.state) {
    const localCount = countLocalRecords(o.localState);
    // r32: 원격 방에 이미 사용자 데이터가 있고 로컬이 미수정 기본 시드뿐이면 합치지 않고 원격을 채택한다
    if (o.firstJoin !== false && countLocalRecords(o.remote.state) > 0 && isUntouchedDemoSeedState(o.localState)) {
      return { action: 'apply', reason: 'local-default-seed' };
    }
    if (o.firstJoin !== false && localCount > 0) {
      const merged = mergeSyncStates(o.localState, o.remote.state);
      if (merged.changed) return { action: 'merge', reason: 'first-join', merged };
    }
  }
  const localMs = Number(o.localUpdatedAtMs) || 0;
  // 마지막으로 맞춘 뒤 양쪽이 모두 바뀌었으면 어느 쪽도 버리지 않고 합친다(삭제한 항목이 되살아날 수는 있다).
  const seen = Number(o.lastSeenRev) || 0;
  if (seen && o.remote.state && o.remote.rev > seen && localMs > seen) {
    return { action: 'merge', reason: 'both-changed', merged: mergeSyncStates(o.localState, o.remote.state) };
  }
  if (localMs > o.remote.rev) return { action: 'push', reason: 'local-newer' };
  return { action: 'apply', reason: 'remote-newer' };
}

export function countLocalRecords(state) {
  const st = state || {};
  return Object.keys(st.items || {}).length + Object.keys(st.stickies || {}).length;
}

/* ------------------------------------------------------------------ */
/* Supabase 백엔드 (REST + Realtime)                                    */
/* ------------------------------------------------------------------ */

/** supabase-js UMD 를 필요할 때만 CDN 에서 불러온다(실시간용, 실패해도 폴링으로 동작). */
export function loadSupabaseUmd(timeoutMs) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return resolve(null);
    if (window.supabase && typeof window.supabase.createClient === 'function') return resolve(window.supabase);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(window.supabase && typeof window.supabase.createClient === 'function' ? window.supabase : null);
    };
    try {
      const s = document.createElement('script');
      s.src = SUPABASE_CDN;
      s.async = true;
      s.setAttribute('data-pplan-supabase', '1');
      s.addEventListener('load', finish);
      s.addEventListener('error', finish);
      if (document.head && document.head.appendChild) document.head.appendChild(s);
      else finish();
    } catch (e) {
      finish();
      return;
    }
    if (typeof setTimeout === 'function') setTimeout(finish, timeoutMs || 6000);
  });
}

/**
 * Supabase 백엔드 어댑터 — 기존 memos 테이블 재사용(별도 SQL 불필요).
 * 테스트에서는 fetchImpl / getClient 를 주입해 네트워크 없이 대체할 수 있다.
 */
export function createSupabaseBackend(options) {
  const o = options || {};
  const url = String(o.url || SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = o.anonKey || SUPABASE_ANON_KEY;
  const table = o.table || SYNC_TABLE;
  const fetchImpl = o.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const getClient =
    o.getClient ||
    (() => (typeof window !== 'undefined' && window.supabase && typeof window.supabase.createClient === 'function' ? window.supabase.createClient(url, anonKey) : null));

  function headers(extra) {
    const h = { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'Content-Type': 'application/json' };
    if (extra) for (const k of Object.keys(extra)) h[k] = extra[k];
    return h;
  }

  async function pull(code) {
    if (!fetchImpl) throw new Error('fetch 를 사용할 수 없습니다.');
    const docId = encodeURIComponent(docIdForCode(code));
    const res = await fetchImpl(`${url}/rest/v1/${table}?id=eq.${docId}&select=*`, { headers: headers() });
    if (!res || !res.ok) throw new Error(`동기화 조회 실패(HTTP ${res ? res.status : '?'})`);
    const rows = await res.json();
    return Array.isArray(rows) && rows.length ? rows[0] : null;
  }

  async function push(code, row) {
    if (!fetchImpl) throw new Error('fetch 를 사용할 수 없습니다.');
    const res = await fetchImpl(`${url}/rest/v1/${table}?on_conflict=id`, {
      method: 'POST',
      headers: headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
      body: JSON.stringify([row || buildDocRow(code, {})]),
    });
    if (!res || !res.ok) throw new Error(`동기화 저장 실패(HTTP ${res ? res.status : '?'})`);
    return true;
  }

  let client = null;
  let clientTried = false;
  function ensureClient() {
    if (clientTried) return client;
    clientTried = true;
    try {
      client = getClient();
    } catch (e) {
      client = null;
    }
    return client;
  }

  function subscribe(code, handlers) {
    const h = handlers || {};
    const c = ensureClient();
    if (!c) return null;
    let channel = null;
    try {
      channel = c
        .channel(`pplan-doc-${code}`)
        .on('postgres_changes', { event: '*', schema: 'public', table, filter: `workspace_id=eq.${workspaceForCode(code)}` }, () => {
          if (typeof h.onRow === 'function') h.onRow();
        })
        .subscribe((st) => {
          if (typeof h.onStatus === 'function') h.onStatus(st);
        });
    } catch (e) {
      return null;
    }
    return () => {
      try {
        if (channel) c.removeChannel(channel);
      } catch (e) {
        /* 정리 실패는 무시 */
      }
    };
  }

  return { pull, push, subscribe, table, url };
}

/* ------------------------------------------------------------------ */
/* 동기화 컨트롤러                                                     */
/* ------------------------------------------------------------------ */

export function createSyncController(options) {
  const o = options || {};
  const store = o.store;
  const backend = o.backend || null;
  const clientId = String(o.clientId || 'client');
  const debounceMs = o.debounceMs == null ? 600 : o.debounceMs;
  const pollMs = o.pollMs == null ? 4000 : o.pollMs;
  const getNow = o.getNow || (() => Date.now());
  const onChange = typeof o.onChange === 'function' ? o.onChange : () => {};

  let code = '';
  let status = 'off'; // off | connecting | live | syncing | offline
  let ready = false;
  let lastRev = 0;
  let applyingRemote = false;
  let pushInFlight = false;
  let dirty = false;
  let generation = 0;
  let pushTimer = null;
  let pollTimer = null;
  let retryTimer = null;
  let unsubBackend = null;
  let lastSyncedAt = null;
  let lastError = null;
  let lastEditStamp = '';

  /** 실제 데이터 편집 표시(meta.updatedAt + editSeq) — setView/setSetting 같은 UI 설정 변경은 업로드를 유발하지 않는다 */
  function currentEditStamp() {
    const st = store.getState();
    const m = (st && st.meta) || {};
    return `${m.updatedAt || ''}#${m.editSeq || 0}`;
  }

  function snapshot() {
    return { code, status, ready, lastSyncedAt, lastError, lastRev };
  }
  function notify() {
    try {
      onChange(snapshot());
    } catch (e) {
      /* UI 콜백 오류가 동기화를 막지 않는다 */
    }
  }
  function setStatus(next, detail) {
    status = next;
    if (detail !== undefined) lastError = detail;
    notify();
  }

  function clearTimer(t) {
    if (t && typeof clearTimeout === 'function') clearTimeout(t);
    return null;
  }
  function clearIntervalSafe(t) {
    if (t && typeof clearInterval === 'function') clearInterval(t);
    return null;
  }

  function stopInternal() {
    pushTimer = clearTimer(pushTimer);
    retryTimer = clearTimer(retryTimer);
    pollTimer = clearIntervalSafe(pollTimer);
    if (unsubBackend) {
      try {
        unsubBackend();
      } catch (e) {
        /* 무시 */
      }
    }
    unsubBackend = null;
    pushInFlight = false;
    dirty = false;
  }

  // 로컬 편집 → 디바운스 업로드 (원격 적용 중에는 에코 방지를 위해 건너뛴다)
  const unsubStore = store.subscribe(() => {
    if (!code || !ready || applyingRemote) return;
    const stamp = currentEditStamp();
    if (stamp === lastEditStamp) return; // 설정·팬/줌 등 UI 상태만 바뀐 경우
    lastEditStamp = stamp;
    dirty = true;
    schedulePush();
  });

  function schedulePush() {
    if (!code || !ready) return;
    if (pushInFlight) return; // 끝나면 dirty 를 보고 다시 예약
    pushTimer = clearTimer(pushTimer);
    setStatus('syncing');
    const gen = generation;
    if (typeof setTimeout !== 'function') {
      pushNow();
      return;
    }
    pushTimer = setTimeout(() => {
      pushTimer = null;
      if (gen !== generation) return;
      pushNow();
    }, debounceMs);
  }

  function schedulePull(delay) {
    if (!code) return;
    const gen = generation;
    if (typeof setTimeout !== 'function') {
      pullNow(false);
      return;
    }
    retryTimer = clearTimer(retryTimer);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (gen !== generation) return;
      pullNow(false);
    }, delay == null ? 150 : delay);
  }

  async function pushNow() {
    if (!code || !backend || !ready) return { ok: false, reason: 'inactive' };
    if (pushInFlight) {
      dirty = true;
      return { ok: false, reason: 'busy' };
    }
    const gen = generation;
    const myCode = code;
    pushInFlight = true;
    dirty = false;
    const now = getNow();
    const rev = nextRev(now, lastRev);
    lastEditStamp = currentEditStamp();
    const payload = buildSyncPayload(store.getState(), { clientId, rev, updatedAt: new Date(rev).toISOString() });
    const row = buildDocRow(myCode, payload, now);
    lastRev = rev; // 내 에코(rev <= lastRev 또는 같은 clientId)를 무시하도록 먼저 기록
    setStatus('syncing');
    try {
      await backend.push(myCode, row);
      writeSeen(myCode, rev);
      pushInFlight = false;
      if (gen !== generation) return { ok: false, reason: 'stale' };
      lastSyncedAt = getNow();
      lastError = null;
      setStatus('live');
      if (dirty) schedulePush();
      return { ok: true, rev };
    } catch (e) {
      pushInFlight = false;
      if (gen !== generation) return { ok: false, reason: 'stale' };
      const msg = String((e && e.message) || e || '동기화 저장 실패');
      setStatus('offline', msg);
      if (typeof setTimeout === 'function') {
        const g2 = generation;
        retryTimer = clearTimer(retryTimer);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (g2 !== generation) return;
          if (dirty) schedulePush();
          else pullNow(false);
        }, 3000);
      }
      return { ok: false, reason: msg };
    }
  }

  function applyRemote(remote) {
    applyingRemote = true;
    try {
      store.applyRemoteState(remote.state, { rev: remote.rev, clientId: remote.clientId });
      lastEditStamp = currentEditStamp();
      lastRev = Math.max(lastRev, remote.rev);
      writeSeen(code, remote.rev);
      lastSyncedAt = getNow();
      lastError = null;
    } finally {
      applyingRemote = false;
    }
  }

  /* r29: 코드당 기기당 '최초 연결' 여부 — 최초 1회만 합집합 병합하고, 이후에는 기존 LWW/rev 규칙을 따른다. */
  const joinedMem = new Set();
  let joinedStorage = null;
  try {
    joinedStorage = o.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  } catch (e) {
    joinedStorage = null;
  }
  function hasJoined(c) {
    if (joinedMem.has(c)) return true;
    try {
      if (joinedStorage && typeof joinedStorage.getItem === 'function' && joinedStorage.getItem(syncJoinKey(c)) === '1') {
        joinedMem.add(c);
        return true;
      }
    } catch (e) {
      /* 저장소 접근 불가 → 메모리 플래그만 사용 */
    }
    return false;
  }
  function markJoined(c) {
    joinedMem.add(c);
    try {
      if (joinedStorage && typeof joinedStorage.setItem === 'function') joinedStorage.setItem(syncJoinKey(c), '1');
    } catch (e) {
      /* 무시 */
    }
  }

  function applyMergedState(mergedState, remote) {
    applyingRemote = true;
    try {
      store.applyRemoteState(mergedState, { rev: remote.rev, clientId: remote.clientId });
      lastEditStamp = currentEditStamp();
      lastRev = Math.max(lastRev, remote.rev);
      lastSyncedAt = getNow();
      lastError = null;
    } finally {
      applyingRemote = false;
    }
  }

  /* 이 기기가 마지막으로 원격과 같았던 rev — 다음 연결 때 '양쪽 모두 수정'을 알아보기 위해 저장한다. */
  const seenKey = (c) => `pplan-sync-seen:${c}`;
  function readSeen(c) {
    try { return Number(joinedStorage && joinedStorage.getItem && joinedStorage.getItem(seenKey(c))) || 0; } catch (e) { return 0; }
  }
  function writeSeen(c, rev) {
    try { if (joinedStorage && joinedStorage.setItem) joinedStorage.setItem(seenKey(c), String(rev)); } catch (e) { /* 무시 */ }
  }

  async function pullNow(initial) {
    if (!code || !backend) return { ok: false, reason: 'inactive' };
    const gen = generation;
    const myCode = code;
    try {
      const row = await backend.pull(myCode);
      if (gen !== generation) return { ok: false, reason: 'stale' };
      if (!row) {
        if (initial) {
          markJoined(myCode);
          ready = true;
          return await pushNow();
        }
        if (status === 'offline') setStatus('live');
        return { ok: true, empty: true };
      }
      const parsed = rowToSyncPayload(row);
      if (!parsed.ok) {
        setStatus('offline', `원격 데이터를 읽을 수 없습니다: ${parsed.reason}`);
        return { ok: false, reason: parsed.reason };
      }
      const remote = parsed.payload;
      if (initial) {
        const st = store.getState();
        const localMs = Date.parse((st.meta && st.meta.updatedAt) || '') || 0;
        const plan = planInitialJoin({
          firstJoin: !hasJoined(myCode) && o.mergeOnFirstJoin !== false,
          localState: st,
          localUpdatedAtMs: localMs,
          lastSeenRev: readSeen(myCode),
          remote,
        });
        if (plan.action === 'merge') {
          applyMergedState(plan.merged.state, remote);
          markJoined(myCode);
          ready = true;
          return await pushNow();
        }
        markJoined(myCode);
        if (plan.action === 'push') {
          lastRev = Math.max(lastRev, remote.rev);
          ready = true;
          return await pushNow();
        }
        applyRemote(remote);
        ready = true;
        setStatus('live');
        return { ok: true, applied: remote.rev };
      }
      const decision = decideRemote(remote, { clientId, lastRev });
      if (decision.action === 'apply') {
        applyRemote(remote);
        setStatus('live');
        return { ok: true, applied: remote.rev };
      }
      if (status === 'offline') setStatus('live');
      return { ok: true, ignored: decision.reason };
    } catch (e) {
      if (gen !== generation) return { ok: false, reason: 'stale' };
      const msg = String((e && e.message) || e || '동기화 조회 실패');
      setStatus('offline', msg);
      if (initial && typeof setTimeout === 'function') {
        const g2 = generation;
        retryTimer = clearTimer(retryTimer);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (g2 !== generation) return;
          pullNow(true);
        }, 3000);
      }
      return { ok: false, reason: msg };
    }
  }

  function handleChannelStatus(st) {
    if (st === 'SUBSCRIBED') {
      if (status === 'connecting' || status === 'offline') setStatus('live');
    } else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') {
      schedulePull(300); // 실시간 채널 실패 → 폴링 폴백
    }
  }

  function activate(nextCode) {
    const c = extractSyncCode(nextCode);
    if (!c) {
      lastError = '동기화 코드는 8~64자의 영문·숫자·- _ 만 사용할 수 있습니다.';
      notify();
      return { ok: false, reason: lastError };
    }
    generation += 1;
    stopInternal();
    code = c;
    ready = false;
    lastRev = 0;
    lastSyncedAt = null;
    lastError = null;
    lastEditStamp = '';
    status = 'connecting';
    notify();
    if (!backend) {
      setStatus('offline', '동기화 백엔드를 사용할 수 없습니다.');
      return { ok: false, reason: lastError };
    }
    try {
      const un = backend.subscribe(code, { onRow: () => schedulePull(120), onStatus: handleChannelStatus });
      unsubBackend = typeof un === 'function' ? un : null;
    } catch (e) {
      unsubBackend = null;
    }
    if (typeof setInterval === 'function' && pollMs > 0) {
      const gen = generation;
      pollTimer = setInterval(() => {
        if (gen !== generation) return;
        pullNow(false);
      }, pollMs);
    }
    const pullPromise = pullNow(true);
    return { ok: true, code, ready: pullPromise };
  }

  function deactivate() {
    generation += 1;
    stopInternal();
    code = '';
    status = 'off';
    ready = false;
    lastRev = 0;
    lastSyncedAt = null;
    lastError = null;
    notify();
    return true;
  }

  return {
    activate,
    deactivate,
    pullNow,
    pushNow,
    isActive: () => !!code,
    isReady: () => ready,
    getCode: () => code,
    getStatus: snapshot,
    hasJoined: (c) => hasJoined(c || code),
    unsubscribeStore: () => unsubStore(),
    _internal: () => ({ generation, applyingRemote, pushInFlight, dirty }),
  };
}
