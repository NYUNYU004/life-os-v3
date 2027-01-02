/*
 * PPLAN (피플랜) — prototype store (single source of truth)
 * (Life OS v3.0 프로토타입의 단일 itemId 모델·저장 키를 그대로 계승)
 * ---------------------------------------------------------------------------
 * 순수 데이터 계층. DOM / IndexedDB 에 직접 의존하지 않는다.
 *  - 영구 저장은 adapter(load/save/clear)로 주입 (브라우저: IndexedDB, 테스트: 메모리)
 *  - 단일 itemId 모델: 리스트·캔버스 노드·하위 작업·질문이 모두 같은 item 을 참조
 *  - 3종 엣지: related(관련 정보) / parent_child(상위·하위) / sequence(선행·후속)
 *  - 진행률은 parent_child 로 이어진 "말단(leaf) 작업"만으로 계산
 *  - Undo/Redo: 스냅샷 스택(최대 60단계)
 */

import { generateLocalQuestionCandidates, questionCategoryOf } from './question-generator.js?v=r17-20270102b';
import { WS_WIDGET_KEYS, WS_EXTRA_WIDGET_KEYS, HOME_WIDGET_KEYS, HOME_WIDGET_DEFAULT, WS_WIDGET_DEFAULT, WS_WIDGET_TITLE, defaultWorkspaceState, defaultHomeWorkspace, defaultWidget, normalizeWorkspace, normalizeHomeWorkspace, clampHomeRailWidth, arrangeFreeElements, defaultWidgetCoords, dockLeaves, pruneDockTree, insertDockTree } from './workspace.js?v=r17-20270102b';

export { generateLocalQuestionCandidates, questionCategoryOf };
export const VERSION = 3;
export const STORAGE_KEY = 'life-os-v3';
export const DB_NAME = 'life-os-v3-db';

export const EDGE_TYPES = {
  related: '관련 정보',
  parent_child: '상위·하위',
  sequence: '선행·후속',
};

export const STATUS_LABEL = {
  todo: '시작 전',
  progress: '진행 중',
  hold: '보류',
  done: '완료',
  optional: '선택',
  archived: '보관',
  cancelled: '취소',
};

export const CATEGORY_LABEL = {
  shopping: '장보기',
  work: '업무',
  life: '생활',
  health: '건강',
  admin: '행정',
  study: '공부',
  event: '일정',
  idea: '아이디어',
  project: '프로젝트',
};

export const EXCLUDED_STATUSES = ['optional', 'archived', 'cancelled'];

export const CATEGORY_KEYS = Object.keys(CATEGORY_LABEL);
export const STATUS_KEYS = Object.keys(STATUS_LABEL);

/* ------------------------------------------------------------------ */
/* PLAN.P Graphite & Olive — 포스트잇(메모 노드) 데이터 모델            */
/*  - 정식 작업(item)과 별도 유형(state.stickies). 정식 task 아님 →      */
/*    프로젝트 진행률·오늘 할 일·기한 초과·완료율·알림 집계에서 자동 제외. */
/*  - 체크리스트 항목은 '작업과 같은 id'를 쓸 수 있고(item.id 규칙 유지),  */
/*    작업↔포스트잇 변환 시 같은 id 로 데이터를 보존한다(중복 없음).       */
/* ------------------------------------------------------------------ */

export const STICKY_COLORS = {
  lime: { label: '연한 라임', bg: '#F5FFC7', border: '#6E8F24', text: '#1A2E05' },
  amber: { label: '뮤트 앰버', bg: '#383126', border: '#B39A65', text: '#E0D2B7' },
  rose: { label: '더스티 로즈', bg: '#382C32', border: '#AE8295', text: '#E1C9D3' },
  sage: { label: '세이지 그린', bg: '#29362F', border: '#789B86', text: '#CADDD0' },
  charcoal: { label: '차콜', bg: '#292929', border: '#777777', text: '#DDDDDD' },
};
export const STICKY_COLOR_KEYS = Object.keys(STICKY_COLORS);
export const STICKY_DEFAULT_COLOR = 'lime';
export const STICKY_DEFAULT_SIZE = { w: 240, h: 180 };
export const STICKY_MIN_SIZE = { w: 180, h: 120 };
export const STICKY_MAX_SIZE = { w: 960, h: 1200 };

/* ------------------------------------------------------------------ */
/* PLAN.P 2차 — 사용자별 UI 설정 · 캔버스 보기 필터 · 위젯 레이아웃     */
/*  저장·계정 동기화 지원(비파괴적 추가 필드, 기존 데이터는 기본값으로 보정) */
/* ------------------------------------------------------------------ */

export const UI_FONT_SCALES = [0.9, 1, 1.15, 1.3];
export const UI_FONT_LABEL = { 0.9: '작게', 1: '기본', 1.15: '크게', 1.3: '매우 크게' };
export const DONE_DISPLAY_MODES = { show: '모두 표시', dim: '흐리게 표시', hide: '숨기기' };
export const DEFAULT_CANVAS_FILTER = {
  projects: true,
  tasks: true,
  stickies: true,
  todayOnly: false,
  importantOnly: false,
  overdueOnly: false,
};
export const SYNCED_SETTING_KEYS = ['uiFontScale', 'doneDisplay', 'canvasFilter', 'todayLayout', 'homeWorkspace', 'detailPanelWidth'];

/** r16: 캔버스에 추가 가능한 홈 위젯(캘린더·집중 도구) 기본 크기 — 화면 고정 위젯 기준 */
export const CANVAS_EXTRA_WIDGET_DEFAULT = {
  calendar: { w: 320, h: 300, minW: 260, minH: 220 },
  focus: { w: 280, h: 210, minW: 220, minH: 170 },
  dockRightSize: 300,
  dockBottomSize: 220,
  gap: 16,
};

/** r16: 홈 워크스페이스 정규화(6개 위젯 · 벤토 그리드 · 캔버스와 독립) */
export function normalizeHome(raw) {
  return normalizeHomeWorkspace(raw);
}

function WS_WIDGET_TITLE_FOR(key) {
  return WS_WIDGET_TITLE[key] || key;
}

/** 위젯 하나의 상태 변경(자유 이동·크기·도킹·잠금·접기)을 워크스페이스에 반영한다. */
function applyWidgetState(ws, widgetId, patch, o) {
  const opt = o || {};
  const prev = ws.widgets[widgetId];
  if (!prev) return ws;
  const cur = Object.assign({}, prev, patch || {});
  if (cur.docked && !cur.dockSide) cur.docked = false;
  if (!cur.docked) cur.dockSide = null;
  ws.widgets[widgetId] = cur;
  for (const side of ['right', 'bottom']) {
    const ord = ws.dock[side].order.filter((k) => k !== widgetId);
    if (cur.docked && cur.dockSide === side) {
      const idx = Math.max(0, Math.min(ord.length, Math.round(Number.isFinite(Number(cur.dockOrder)) ? Number(cur.dockOrder) : ord.length)));
      ord.splice(idx, 0, widgetId);
    }
    let tree = ws.dock[side].tree;
    const moved = opt.dockTarget || prev.docked !== cur.docked || prev.dockSide !== cur.dockSide || prev.dockOrder !== cur.dockOrder;
    if (moved) {
      const remaining = ord.filter((k) => k !== widgetId);
      tree = pruneDockTree(tree, remaining);
      if (cur.docked && cur.dockSide === side) {
        if (opt.dockTarget) tree = insertDockTree(tree, widgetId, opt.dockTarget.anchor, opt.dockTarget.edge || (side === 'right' ? 'bottom' : 'right'));
        else { tree = null; for (const k of ord) tree = insertDockTree(tree, k, null, side === 'right' ? 'bottom' : 'right'); }
      }
    }
    ws.dock[side].tree = tree;
    ws.dock[side].order = dockLeaves(tree);
    ws.dock[side].order.forEach((k, i) => { if (ws.widgets[k]) ws.widgets[k].dockOrder = i; });
  }
  if (opt.placed !== false && Object.keys(patch || {}).some((k) => ['x', 'y', 'w', 'h', 'col', 'span', 'order', 'docked', 'dockSide', 'dockOrder', 'dockSize'].includes(k))) {
    ws.placed = true;
  }
  return ws;
}

export function normalizeUiFontScale(v) {
  const n = Number(v);
  return UI_FONT_SCALES.indexOf(n) !== -1 ? n : 1;
}
export function normalizeDoneDisplay(v) {
  return DONE_DISPLAY_MODES[v] ? v : 'dim';
}
export function normalizeTheme(v) {
  return v === 'light' || v === 'hybrid' ? v : 'dark';
}
export function normalizeCanvasFilter(raw) {
  const base = Object.assign({}, DEFAULT_CANVAS_FILTER);
  if (raw && typeof raw === 'object') {
    for (const k of Object.keys(base)) if (k in raw) base[k] = !!raw[k];
  }
  return base;
}
export function normalizeTodayLayout(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw)) {
    const l = raw[key];
    if (!l || typeof l !== 'object') continue;
    const rec = {};
    for (const f of ['xPct', 'y', 'wPct', 'h', 'contentH']) {
      if (Number.isFinite(Number(l[f]))) rec[f] = Math.round(Number(l[f]) * 100) / 100;
    }
    if (typeof l.autoH === 'boolean') rec.autoH = l.autoH;
    if (typeof l.manualHeight === 'boolean') rec.manualHeight = l.manualHeight;
    if (typeof l.manualWidth === 'boolean') rec.manualWidth = l.manualWidth;
    if (Object.keys(rec).length) out[key] = rec;
  }
  return out;
}

export function clampStickySize(w, h) {
  const nw = Number(w);
  const nh = Number(h);
  return {
    w: Math.round(Math.max(STICKY_MIN_SIZE.w, Math.min(STICKY_MAX_SIZE.w, Number.isFinite(nw) && nw > 0 ? nw : STICKY_DEFAULT_SIZE.w))),
    h: Math.round(Math.max(STICKY_MIN_SIZE.h, Math.min(STICKY_MAX_SIZE.h, Number.isFinite(nh) && nh > 0 ? nh : STICKY_DEFAULT_SIZE.h))),
  };
}

export function stickyAttachedNode(state, sticky) {
  if (!sticky || !sticky.attachedNodeId) return null;
  return (state && state.canvas && state.canvas.nodes && state.canvas.nodes[sticky.attachedNodeId]) || null;
}

export function stickyRect(sticky, sizes) {
  const sz = (sizes && sizes[sticky.id]) || { w: sticky.w, h: sticky.h };
  return { x: sticky.x, y: sticky.y, w: sz.w, h: sz.h };
}

/* ------------------------------------------------------------------ */
/* 유틸                                                                */
/* ------------------------------------------------------------------ */

let _seq = 0;
export function uid(prefix = 'id') {
  _seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}${_seq.toString(36)}`;
}

export function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

/** 로컬 날짜 기준 YYYY-MM-DD */
export function toDateStr(d) {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

/** 'YYYY-MM-DD' → 로컬 자정 Date */
export function parseDateStr(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

export function addDaysStr(dateStr, days) {
  const d = parseDateStr(dateStr) || new Date();
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

export function diffDays(fromStr, toStr) {
  const a = parseDateStr(fromStr);
  const b = parseDateStr(toStr);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** 그 주의 월요일 (한국식 주: 월~일) */
export function mondayOf(dateStr) {
  const d = parseDateStr(dateStr) || new Date();
  const dow = d.getDay(); // 0=일
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return toDateStr(d);
}

export function weekRange(dateStr) {
  const mon = mondayOf(dateStr);
  return { start: mon, end: addDaysStr(mon, 6) };
}

export function monthEnd(dateStr) {
  const d = parseDateStr(dateStr) || new Date();
  const e = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return toDateStr(e);
}

export function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function isExcludedStatus(status) {
  return EXCLUDED_STATUSES.indexOf(status) !== -1;
}

/* ------------------------------------------------------------------ */
/* 기본 상태 생성                                                      */
/* ------------------------------------------------------------------ */

export function createEmptyState() {
  return {
    version: VERSION,
    items: {},
    edges: [],
    stickies: {},
    canvas: {
      nodes: {},
      groups: [],
      view: { zoom: 1, panX: 24, panY: 16 },
      connectType: 'auto',
      connectModeVersion: 1,
      showMinimap: false, // P2 미니멀: 미니맵은 기본 숨김(툴바 토글/M 키)
      showDone: true,
      // 4차: 캔버스 영역 접기 상태 · 헤더 위치 저장(프로젝트 / 기한 초과 / 오늘 / 예정 / 미정)
      areas: { collapsed: {}, positions: {} },
      // r12: PC 커스텀 워크스페이스 — 오늘·예정·미정 독립 위젯(자유 좌표·크기·도킹) 상태
      workspace: defaultWorkspaceState(),
    },
    questions: [],
    rawCaptures: [], // 자연어 원문 보존
    settings: {
      leftWidthPct: 19,
      pcListMode: 'project',
      pcShowDone: true,
      leftCollapsed: false,
      mobilePreview: false,
      activeFilter: null, // {kind:'week'|'today'|'search'|'notes', label, ...}
      leftOrder: [], // 좌측 목록에서 드래그로 정한 수동 순서(항목 id 배열) — 없으면 기본 정렬
      notifyMode: 'inapp', // 알림 수신 방식: inapp | push (이메일은 초기 버전 제외)
      /* 2차 추가 — 사용자별 UI 설정(동기화 대상) */
      uiFontScale: 1, // 0.9 | 1 | 1.15 | 1.3
      theme: 'dark', // r19/r27: 'dark'(기본) | 'light' (Boltshift Azure Blue) | 'hybrid' (혼합: 라이트 + 다크 카드)
      doneDisplay: 'dim', // show | dim(기본) | hide
      canvasFilter: Object.assign({}, DEFAULT_CANVAS_FILTER),
      todayLayout: {}, // 위젯 위치·크기 { key: { xPct, y, wPct, h, autoH } }
      homeWorkspace: defaultHomeWorkspace(), // r16: 홈 벤토 그리드 위젯 배치(6개) — 캔버스 workspace 와 독립
      detailPanelWidth: 380,
      leftCollapsedProjects: {}, // 좌측 프로젝트 접기 상태 { itemId: true }
      pcView: 'canvas',
      canvasListOpen: false, // r12: 캔버스 전체 작업 목록 패널(기본 숨김 · 좌측 내비 목록 아이콘으로 열기)
      canvasMemoOpen: false, // r16: 캔버스 메모 패널(좌측 내비 메모 아이콘 · 목록과 서로 전환)
    },
    meta: { createdAt: new Date().toISOString(), updatedAt: null, seed: null }, // updatedAt: 마지막 로컬 편집 시각(동기화 LWW 기준)
  };
}

function blankSticky(partial, clock) {
  const nowIso = (clock ? clock() : new Date()).toISOString();
  const p = partial || {};
  const sz = clampStickySize(p.w, p.h);
  return {
    id: p.id || uid('stk'),
    title: typeof p.title === 'string' ? p.title : '',
    x: Math.round(Number(p.x) || 0),
    y: Math.round(Number(p.y) || 0),
    w: sz.w,
    h: sz.h,
    color: STICKY_COLORS[p.color] ? p.color : STICKY_DEFAULT_COLOR,
    items: Array.isArray(p.items) ? p.items.map((it) => normalizeStickyItem(it)) : [],
    attachedNodeId: p.attachedNodeId || null,
    relX: Number.isFinite(p.relX) ? p.relX : null,
    relY: Number.isFinite(p.relY) ? p.relY : null,
    /* 5차 D안 컴팩트 탭형 메모: 접기 상태 · 접기 전 크기 보존 · 내용에 맞춘 자동 높이 */
    collapsed: !!p.collapsed,
    autoH: p.autoH !== false,
    expandedW: Number.isFinite(p.expandedW) ? p.expandedW : null,
    expandedH: Number.isFinite(p.expandedH) ? p.expandedH : null,
    expandedAutoH: p.expandedAutoH === undefined ? null : !!p.expandedAutoH,
    createdAt: p.createdAt || nowIso,
    updatedAt: p.updatedAt || nowIso,
    fromNote: p.fromNote === true, // r17: 메모 항목(id 동일)의 배치 전용 포스트잇
  };
}

function normalizeStickyItem(it) {
  const o = it && typeof it === 'object' ? it : {};
  return {
    id: typeof o.id === 'string' && o.id ? o.id : uid('itm'),
    title: typeof o.title === 'string' ? o.title : String(o.title || ''),
    done: !!o.done,
    itemData: o.itemData && typeof o.itemData === 'object' ? clone(o.itemData) : null,
  };
}

/** 포스트잇 데이터 정규화(저장본·가져오기·동기화 공용, 비파괴적) */
export function normalizeStickies(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw)) {
    const st = raw[key];
    if (!st || typeof st !== 'object') continue;
    const id = typeof st.id === 'string' && st.id ? st.id : key;
    out[id] = blankSticky(Object.assign({}, st, { id }), null);
  }
  return out;
}

/* ---------------------------------------------------------------------------
 * r17 P0.1 — 메모(items: type 'note')와 캔버스 포스트잇(state.stickies) 단일 원본
 *  - 캔버스에 배치된 메모의 포스트잇은 id === 메모 item.id, fromNote:true 이며
 *    제목·색·내용(체크리스트/텍스트)은 항상 메모 항목에서 읽는다(사본 생성 금지).
 *  - 포스트잇 자체는 위치·크기·접힘·소속 같은 '배치 정보'만 보관한다.
 *  - 레거시 포스트잇은 로드 시 1회 메모 항목으로 승격한다(데이터 보존).
 * ------------------------------------------------------------------------- */
const NOTE_CHECK_RE = /^\s*-\s*\[( |x|X)\]\s?(.*)$/;

export function noteMemoLines(memo) {
  return String(memo == null ? '' : memo).split('\n');
}
export function noteChecklistOf(memo) {
  const out = [];
  noteMemoLines(memo).forEach((line, lineIdx) => {
    const m = NOTE_CHECK_RE.exec(line);
    if (m) out.push({ lineIdx, done: m[1].toLowerCase() === 'x', text: m[2] });
  });
  return out;
}
export function noteLineId(lineIdx) { return `ln-${lineIdx}`; }
export function noteLineIdxOf(itemId) {
  const m = /^ln-(\d+)$/.exec(String(itemId || ''));
  return m ? Number(m[1]) : -1;
}
export function noteFormatCheckLine(text, done) {
  return `- [${done ? 'x' : ' '}] ${String(text == null ? '' : text)}`;
}
/** r19: 제목 없는 메모 — 본문 첫 줄을 제목으로 파생한다(줄 앞 체크리스트 기호는 제거). */
export function noteTitleFromMemo(memo, fallback) {
  const lines = String(memo == null ? '' : memo)
    .split('\n')
    .map((l) => l.trim().replace(/^-\s*\[( |x|X)\]\s?/, '').trim())
    .filter(Boolean);
  if (lines.length) return lines[0].slice(0, 80);
  const fb = String(fallback == null ? '' : fallback).trim();
  if (fb && fb !== '제목 없음' && fb !== '제목 없는 메모' && fb !== '메모' && fb !== '체크리스트') return fb;
  return '제목 없는 메모';
}
function applyNoteTitleFromMemo(it) {
  if (it && it.type === 'note') it.title = noteTitleFromMemo(it.memo, it.title);
}
/* ---------------------------------------------------------------------------
 * r25 — 빈 메모 · 빈 포스트잇 판별 (완료 비우기 정리용)
 *  - 제목이 비었거나 기본 플레이스홀더('메모'·'새 메모'·'빈 메모'·'제목 없는 메모' 등)이고
 *    본문에도 실제 내용이 없을 때만 빈 메모로 본다.
 *  - 본문이 비었거나 입력 안내문('여기에 바로 적어보세요')·빈 체크리스트 줄(`- [ ] `)만 있으면 실제 내용 없음.
 *  - 실제 내용이 적힌 메모·포스트잇은 그대로 유지한다.
 * ------------------------------------------------------------------------- */
const NOTE_EMPTY_TITLES = ['', '제목 없음', '제목 없는 메모', '메모', '새 메모', '빈 메모', '체크리스트', '내용 없음'];
const NOTE_EMPTY_BODIES = ['여기에 바로 적어보세요', '빈 메모', '새 메모', '내용 없음'];
export function hasMeaningfulNoteText(raw) {
  return String(raw == null ? '' : raw).split('\n').some((line) => {
    let t = String(line).trim();
    if (!t) return false;
    const m = /^-\s*\[(?: |x|X)\]\s?(.*)$/.exec(t);
    if (m) t = m[1].trim();
    if (!t) return false;
    return NOTE_EMPTY_BODIES.indexOf(t) === -1;
  });
}
export function isEmptyNoteItem(item) {
  if (!item || item.type !== 'note') return false;
  const title = String(item.title == null ? '' : item.title).trim();
  if (NOTE_EMPTY_TITLES.indexOf(title) === -1) return false;
  return !hasMeaningfulNoteText(item.memo);
}
export function isEmptySticky(st, stateObj) {
  if (!st) return false;
  if (st.fromNote && stateObj && stateObj.items && stateObj.items[st.id] && stateObj.items[st.id].type === 'note') {
    return isEmptyNoteItem(stateObj.items[st.id]);
  }
  const title = String(st.title == null ? '' : st.title).trim();
  if (NOTE_EMPTY_TITLES.indexOf(title) === -1) return false;
  if (hasMeaningfulNoteText(st.text)) return false;
  const items = Array.isArray(st.items) ? st.items : [];
  if (items.some((it) => it && hasMeaningfulNoteText(it.title))) return false;
  return true;
}
/* ---------------------------------------------------------------------------
 * r49 — 캔버스 '빈 항목 정리' 판별
 *  - 빈 프로젝트: 제목이 비었거나 기본 플레이스홀더('새 프로젝트'·'제목 없음' 등)이고
 *    메모·내용 있는 부착 포스트잇·내용 있는 하위 작업이 하나도 없다.
 *  - 빈 목록/할 일 노드: 제목이 비었거나 플레이스홀더('새 작업'·'새 노드' 등)이고
 *    메모·내용 있는 부착 포스트잇·내용 있는 하위 작업이 하나도 없다.
 *  - 빈 포스트잇: 내용이 없는 메모/포스트잇(isEmptyNoteItem·isEmptySticky).
 *  - 제목이 실제로 적힌 프로젝트·작업은 하위가 없어도 지우지 않는다.
 * ------------------------------------------------------------------------- */
const EMPTY_NODE_TITLES = NOTE_EMPTY_TITLES.concat(['새 작업', '새 노드', '새 프로젝트', '새 할 일', '새 목록']);
export function isEmptyNodeTitle(raw) {
  return EMPTY_NODE_TITLES.indexOf(String(raw == null ? '' : raw).trim()) !== -1;
}
export function findEmptyItems(state) {
  const s = state || {};
  const items = s.items || {};
  const nodes = (s.canvas && s.canvas.nodes) || {};
  const stickies = s.stickies || {};
  const active = (it) => !!it && it.status !== 'archived' && it.status !== 'cancelled';
  const nodeByItem = new Map();
  for (const n of Object.values(nodes)) if (n && n.itemId) nodeByItem.set(n.itemId, n);
  const kidsOf = new Map();
  for (const e of s.edges || []) {
    if (!e || e.type !== 'parent_child') continue;
    if (!items[e.from] || !items[e.to]) continue;
    if (!kidsOf.has(e.from)) kidsOf.set(e.from, []);
    kidsOf.get(e.from).push(e.to);
  }
  // 내용 있는 부착 포스트잇을 가진 노드는 빈 항목이 아니다
  const nodesWithStickyContent = new Set();
  for (const st of Object.values(stickies)) {
    if (!st || !st.attachedNodeId) continue;
    if (!isEmptySticky(st, s)) nodesWithStickyContent.add(st.attachedNodeId);
  }
  const taskEmpty = new Map();
  const visiting = new Set();
  const isTaskEmpty = (id) => {
    if (taskEmpty.has(id)) return taskEmpty.get(id);
    if (visiting.has(id)) return true;
    visiting.add(id);
    let empty = false;
    const it = items[id];
    if (it && it.type === 'task' && active(it)) {
      if (!isEmptyNodeTitle(it.title)) empty = false;
      else if (hasMeaningfulNoteText(it.memo)) empty = false;
      else {
        const n = nodeByItem.get(id);
        if (n && nodesWithStickyContent.has(n.id)) empty = false;
        else {
          const kids = (kidsOf.get(id) || []).filter((cid) => active(items[cid]));
          empty = !kids.some((cid) => {
            const c = items[cid];
            if (!c) return false;
            if (c.type === 'note') return !isEmptyNoteItem(c);
            if (c.type === 'task') return !isTaskEmpty(cid);
            return hasMeaningfulNoteText(c.title) || hasMeaningfulNoteText(c.memo);
          });
        }
      }
    }
    visiting.delete(id);
    taskEmpty.set(id, empty);
    return empty;
  };
  const projectIds = [];
  const listIds = [];
  const noteIds = [];
  const legacyStickyIds = [];
  for (const it of Object.values(items)) {
    if (!it || !active(it)) continue;
    if (it.type === 'note') {
      if (isEmptyNoteItem(it)) noteIds.push(it.id);
      continue;
    }
    if (it.type === 'task' && isTaskEmpty(it.id)) {
      if (isProjectItem(it)) projectIds.push(it.id);
      else listIds.push(it.id);
    }
  }
  const noteSet = new Set(noteIds);
  for (const st of Object.values(stickies)) {
    if (!st || noteSet.has(st.id)) continue;
    if (st.fromNote && items[st.id] && items[st.id].type === 'note') continue;
    if (isEmptySticky(st, s)) legacyStickyIds.push(st.id);
  }
  const stickyIds = noteIds.concat(legacyStickyIds);
  return {
    projectIds, listIds, noteIds, legacyStickyIds, stickyIds,
    counts: { projects: projectIds.length, lists: listIds.length, stickies: stickyIds.length },
    total: projectIds.length + listIds.length + stickyIds.length,
  };
}
export function isNoteSticky(state, stickyId) {
  const st = state && state.stickies ? state.stickies[stickyId] : null;
  const it = state && state.items ? state.items[stickyId] : null;
  return !!(st && st.fromNote && it && it.type === 'note');
}
/** 포스트잇 렌더·동작용 뷰 — fromNote 포스트잇은 메모 항목의 제목·색·내용을 그대로 읽는다 */
export function stickyNoteView(state, stickyId) {
  const st = state && state.stickies ? state.stickies[stickyId] : null;
  if (!st) return null;
  const it = isNoteSticky(state, stickyId) ? state.items[stickyId] : null;
  if (!it) return st;
  const rows = noteChecklistOf(it.memo);
  const isCheck = rows.length > 0;
  const rawTitle = String(it.title || '').trim();
  const generic = rawTitle === '' || rawTitle === '제목 없음' || rawTitle === '메모' || rawTitle === '체크리스트';
  return Object.assign({}, st, {
    fromNote: true,
    title: generic ? '' : rawTitle,
    noteTitle: it.title || '',
    color: STICKY_COLORS[it.noteColor] ? it.noteColor : (STICKY_COLORS[st.color] ? st.color : 'lime'),
    isChecklist: isCheck,
    items: rows.map((r) => ({ id: noteLineId(r.lineIdx), title: r.text, done: r.done, lineIdx: r.lineIdx })),
    textMemo: isCheck ? '' : String(it.memo || ''),
  });
}
/** 레거시 포스트잇(state.stickies, fromNote 없음) → 메모 항목 + 배치로 1회 승격 */
export function migrateLegacyStickiesToNotes(s, clockFn) {
  if (!s || !s.stickies || typeof s.stickies !== 'object') return 0;
  if (!s.items) s.items = {};
  const nowIso = (clockFn ? clockFn() : new Date()).toISOString();
  let n = 0;
  for (const [id, st] of Object.entries(s.stickies)) {
    if (!st || typeof st !== 'object') continue;
    if (st.fromNote) continue;
    const existing = s.items[id];
    if (existing && existing.type === 'note') { st.fromNote = true; n += 1; continue; }
    if (existing) continue; // 같은 id 의 다른 항목은 건드리지 않는다
    const items = Array.isArray(st.items) ? st.items : [];
    const memo = items.map((it) => noteFormatCheckLine(it.title || '', !!it.done)).join('\n');
    const title = String(st.title || '').trim() || (items.length ? '체크리스트' : '메모');
    const note = blankItem({
      id, type: 'note', title, memo, category: 'idea', source: 'sticky',
      noteColor: STICKY_COLORS[st.color] ? st.color : 'lime',
      createdAt: st.createdAt || nowIso, updatedAt: st.updatedAt || nowIso,
    }, clockFn);
    s.items[id] = note;
    st.fromNote = true;
    delete st.title;
    delete st.items;
    n += 1;
  }
  return n;
}

function detachStickiesFromNodeInState(s, nodeId) {
  let n = 0;
  for (const st of Object.values(s.stickies || {})) {
    if (st.attachedNodeId === nodeId) {
      st.attachedNodeId = null;
      st.relX = null;
      st.relY = null;
      n += 1;
    }
  }
  return n;
}

function translateAttachedStickiesInState(s, nodeId, dx, dy) {
  if (!dx && !dy) return 0;
  let n = 0;
  for (const st of Object.values(s.stickies || {})) {
    if (st.attachedNodeId === nodeId) {
      st.x = Math.round(st.x + dx);
      st.y = Math.round(st.y + dy);
      n += 1;
    }
  }
  return n;
}

/* ------------------------------------------------------------------ */
/* 10절 프로젝트 접기·펼치기 — 상대 위치 스냅샷 · 최소 충돌 보정         */
/* ------------------------------------------------------------------ */

function descendantItemIdsOf(state, itemId) {
  const out = [];
  const seen = new Set([itemId]);
  const stack = getChildrenIds(state, itemId).slice();
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    for (const c of getChildrenIds(state, id)) stack.push(c);
  }
  return out;
}

/** 접힌 노드 때문에 화면에서 숨겨지는 하위 노드 수(대표 노드에 +N 표시용) */
export function hiddenDescendantCount(state, node) {
  if (!state || !node) return 0;
  const ids = new Set(descendantItemIdsOf(state, node.itemId));
  let n = 0;
  for (const nd of Object.values((state.canvas && state.canvas.nodes) || {})) {
    if (ids.has(nd.itemId)) n += 1;
  }
  return n;
}

function collapseNodeInState(s, n) {
  if (!n || n.collapsed) return;
  n.collapsed = true;
  const ids = new Set(descendantItemIdsOf(s, n.itemId));
  const rel = {};
  for (const nd of Object.values(s.canvas.nodes)) {
    if (ids.has(nd.itemId)) rel[nd.id] = { rx: nd.x - n.x, ry: nd.y - n.y };
  }
  n.collapseRel = rel;
  n.collapsePos = { x: n.x, y: n.y };
}

function expandNodeInState(s, n, opts) {
  if (!n || !n.collapsed) return;
  n.collapsed = false;
  const rel = n.collapseRel && typeof n.collapseRel === 'object' ? n.collapseRel : null;
  if (!rel) return;
  const restored = [];
  for (const [cid, p] of Object.entries(rel)) {
    const cn = s.canvas.nodes[cid];
    if (!cn) continue;
    if (!cn.locked) {
      cn.x = Math.round(n.x + (Number(p.rx) || 0));
      cn.y = Math.round(n.y + (Number(p.ry) || 0));
    }
    restored.push(cn);
  }
  delete n.collapseRel;
  delete n.collapsePos;
  if (restored.length && !(opts && opts.noResolve)) {
    // 다른 노드(접힌 다른 프로젝트·잠금 노드 등)와 겹치면 아래로 최소한만 비켜 놓는다(결정적)
    const restoredIds = new Set(restored.map((x) => x.id));
    const descendants = new Set(descendantItemIdsOf(s, n.itemId));
    descendants.add(n.itemId);
    const others = Object.values(s.canvas.nodes).filter((x) => !restoredIds.has(x.id) && !descendants.has(x.itemId));
    const blocks = (r, o) => r.x < o.x + o.w && r.x + r.w > o.x && r.y < o.y + o.h && r.y + r.h > o.y;
    const sorted = restored.slice().sort((a, b) => a.y - b.y || a.x - b.x || String(a.id).localeCompare(String(b.id)));
    for (const cn of sorted) {
      if (cn.locked) continue;
      for (let tries = 0; tries < 80; tries++) {
        const r = { x: cn.x, y: cn.y, w: 300, h: 140 };
        let low = null;
        for (const o of others) {
          if (blocks(r, { x: o.x, y: o.y, w: 300, h: 140 })) low = low == null ? o.y + 140 : Math.max(low, o.y + 140);
        }
        for (const o of restored) {
          if (o === cn) continue;
          if (blocks(r, { x: o.x, y: o.y, w: 300, h: 140 })) low = low == null ? o.y + 140 : Math.max(low, o.y + 140);
        }
        if (low == null) break;
        cn.y = Math.max(cn.y + 1, low);
      }
    }
    // 부착 포스트잇도 복원된 노드 위치를 따라간다
    for (const cn of restored) {
      const st = s.stickies || {};
      for (const sk of Object.values(st)) {
        if (sk.attachedNodeId === cn.id && Number.isFinite(sk.relX) && Number.isFinite(sk.relY)) {
          sk.x = cn.x + sk.relX;
          sk.y = cn.y + sk.relY;
        }
      }
    }
  }
}

function blankItem(partial, clock) {
  const nowIso = (clock ? clock() : new Date()).toISOString();
  return {
    id: partial.id || uid('itm'),
    type: partial.type || 'task', // task | note | event
    title: partial.title || '제목 없음',
    memo: partial.memo || '',
    status: partial.status || 'todo', // todo | done | optional | archived | cancelled
    important: partial.priority === 'high' || !!partial.important,
    priority: ['low','normal','high'].includes(partial.priority) ? partial.priority : partial.important ? 'high' : 'normal',
    category: partial.category || 'life',
    scheduledAt: partial.scheduledAt || null, // 실행 예정일 YYYY-MM-DD
    dueAt: partial.dueAt || null, // 마감일 YYYY-MM-DD
    duePeriod: DUE_PERIODS.indexOf(partial.duePeriod) !== -1 ? partial.duePeriod : null, // '이번 주 안' 같은 기간형 마감(dueAt = 기간 말일)
    remindAt: partial.remindAt || null, // 알림 시점 ISO datetime (독립)
    createdAt: partial.createdAt || nowIso,
    updatedAt: partial.updatedAt || nowIso,
    completedAt: partial.completedAt || null,
    source: partial.source || 'manual', // manual | nlp | demo | subtask | note
    rawText: partial.rawText || null,
    autoDone: !!partial.autoDone,
    recurrence: RECURRENCE_LABEL[partial.recurrence] ? partial.recurrence : null, // daily | weekly | monthly
    seriesId: partial.seriesId || null, // 반복 일정 계열 id(원본 id)
    noteColor: STICKY_COLORS[partial.noteColor] ? partial.noteColor : null, // r17: 메모 색(캔버스 포스트잇과 공유)
  };
}

export const RECURRENCE_LABEL = { daily: '매일', weekly: '매주', monthly: '매월' };

/** 반복 일정의 다음 날짜(YYYY-MM-DD) — daily +1일 · weekly +7일 · monthly 다음 달 같은 날(말일 보정). */
export function nextRecurrenceDate(dateStr, recurrence) {
  const base = parseDateStr(dateStr);
  if (!base || !RECURRENCE_LABEL[recurrence]) return null;
  const d = new Date(base.getTime());
  if (recurrence === 'daily') d.setDate(d.getDate() + 1);
  else if (recurrence === 'weekly') d.setDate(d.getDate() + 7);
  else if (recurrence === 'monthly') {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
  }
  return toDateStr(d);
}

/**
 * 반복 일정 완료 처리: 완료 기록(원본 항목)은 그대로 두고 다음 날짜의 새 작업을 만든다.
 *  - 같은 계열에 아직 끝나지 않은 다음 회차가 이미 있으면 중복 생성하지 않는다.
 *  - 원본이 프로젝트 하위 작업이면 새 작업도 같은 상위에 연결한다.
 */
function spawnNextRecurrence(s, item, nowIso, clock) {
  if (!item || item.type !== 'task' || !RECURRENCE_LABEL[item.recurrence]) return null;
  const from = effectiveDueAt(item);
  const nextDate = nextRecurrenceDate(from || toDateStr(clock()), item.recurrence);
  if (!nextDate) return null;
  const seriesId = item.seriesId || item.id;
  if (!item.seriesId) item.seriesId = seriesId;
  const dup = Object.values(s.items).some(
    (x) => x && x.id !== item.id && x.seriesId === seriesId && x.status !== 'done' && x.status !== 'archived' && x.status !== 'cancelled' && effectiveDueAt(x) === nextDate
  );
  if (dup) return null;
  const it = blankItem(
    {
      title: item.title,
      type: 'task',
      category: item.category,
      memo: item.memo,
      important: !!item.important,
      priority: item.priority,
      dueAt: nextDate,
      scheduledAt: item.scheduledAt ? nextDate : null,
      source: item.source,
      recurrence: item.recurrence,
      seriesId,
    },
    clock
  );
  s.items[it.id] = it;
  for (const pid of getParentIds(s, item.id)) {
    if (s.items[pid] && s.items[pid].status !== 'archived' && s.items[pid].status !== 'cancelled') rawEdge(s, pid, it.id, 'parent_child');
  }
  const origNode = Object.values(s.canvas.nodes).find((n) => n.itemId === item.id);
  const parentPid = getParentIds(s, item.id)[0];
  const parentNode = parentPid ? Object.values(s.canvas.nodes).find((n) => n.itemId === parentPid) : null;
  let pos;
  if (origNode) pos = { x: origNode.x, y: origNode.y + 80 };
  else if (parentNode) pos = computeBranchNodePosition(s, parentNode.id);
  else pos = findOpenNodePosition(s, 72, 72);
  const id = uid('nod');
  s.canvas.nodes[id] = { id, itemId: it.id, x: pos.x, y: pos.y, locked: false, manual: false, collapsed: false, groupId: null };
  it.updatedAt = nowIso;
  return it;
}

function addRawItem(state, partial, clock) {
  const it = blankItem(partial, clock);
  state.items[it.id] = it;
  return it;
}

function rawEdge(state, from, to, type) {
  const e = { id: uid('edg'), from, to, type, createdAt: new Date().toISOString() };
  state.edges.push(e);
  return e;
}

function addQuestion(state, q) {
  const item = Object.assign(
    {
      id: uid('q'),
      text: '',
      hint: '',
      choices: [],
      linkedItemId: null,
      createdAt: new Date().toISOString(),
      remindAt: null,
      remindMode: 'inapp', // inapp | push | email
      status: 'open', // open | snoozed | archived | dismissed | answered
      snoozeUntil: null,
      answer: null,
      answeredAt: null,
      dismissedPermanently: false,
      source: null, // local-ai = 기기 안에서 생성한 질문
      dedupeKey: null,
      reason: null,
      priority: null,
      category: null, // required(필수 확인) | decision(결정 필요) | suggestion(제안)
      choiceActions: {},
    },
    q
  );
  state.questions.push(item);
  return item;
}

/* ------------------------------------------------------------------ */
/* 진행률 (leaf 기반)                                                  */
/* ------------------------------------------------------------------ */

export function getChildrenIds(state, itemId) {
  const out = [];
  for (const e of state.edges) {
    if (e.type === 'parent_child' && e.from === itemId && state.items[e.to]) out.push(e.to);
  }
  return out;
}

export function getParentIds(state, itemId) {
  const out = [];
  for (const e of state.edges) {
    if (e.type === 'parent_child' && e.to === itemId && state.items[e.from]) out.push(e.from);
  }
  return out;
}

/**
 * itemId 아래의 "말단 작업(leaf)" itemId 집합.
 *  - parent_child 자식이 없으면 자기 자신이 leaf
 *  - 자식이 모두 제외 상태(선택/보관/취소)면 빈 배열
 *  - cycle 방어: visited
 */
/** 완료한 뒤 보관한 작업 — 목록에서는 숨기지만 '끝낸 일'이므로 진행률에는 완료로 남는다. */
export function isArchivedDone(item) {
  return !!item && item.status === 'archived' && !!item.completedAt;
}
function isProgressExcluded(item) {
  return isExcludedStatus(item.status) && !isArchivedDone(item);
}

export function collectLeafIds(state, itemId, visited) {
  const seen = visited || new Set();
  if (seen.has(itemId)) return [];
  seen.add(itemId);
  const item = state.items[itemId];
  if (!item || item.type === 'note') return [];
  const rawChildren = getChildrenIds(state, itemId).filter((cid) => !!state.items[cid]);
  if (rawChildren.length === 0) return item.type === 'note' || isProjectItem(item) || isProgressExcluded(item) ? [] : [itemId];
  // 자식이 모두 제외 상태(선택/보관/취소)면 이 항목은 집계에서 빠진다(빈 배열)
  const children = rawChildren.filter((cid) => !isProgressExcluded(state.items[cid]));
  if (children.length === 0) return [];
  const leaves = [];
  for (const c of children) {
    for (const l of collectLeafIds(state, c, seen)) {
      if (leaves.indexOf(l) === -1) leaves.push(l);
    }
  }
  return leaves;
}

/**
 * 진행률: 말단 작업 기준. 중간 단계(parent)의 status 는 분모/분자에 직접 들어가지 않는다.
 * 반환: { done, total, pct, excluded, allExcluded, hasChildren, leafIds }
 */
export function getProgress(state, itemId) {
  const item = state.items[itemId];
  if (!item) return null;
  const children = getChildrenIds(state, itemId);
  if (children.length === 0) {
    if (isProgressExcluded(item)) {
      return { done: 0, total: 0, pct: null, excluded: true, allExcluded: true, hasChildren: false, leafIds: [] };
    }
    const done = item.status === 'done' || isArchivedDone(item) ? 1 : 0;
    return { done, total: 1, pct: done * 100, excluded: false, allExcluded: false, hasChildren: false, leafIds: [itemId] };
  }
  const leafIds = collectLeafIds(state, itemId);
  const total = leafIds.length;
  const done = leafIds.filter((id) => state.items[id] && (state.items[id].status === 'done' || isArchivedDone(state.items[id]))).length;
  return {
    done,
    total,
    pct: total === 0 ? null : Math.round((done / total) * 100),
    excluded: false,
    allExcluded: total === 0,
    hasChildren: true,
    leafIds,
  };
}

/**
 * 5차 공통 프로젝트 진행률 — 프로젝트 카드·좌측 목록·오늘 보기·모바일이 모두 같은 값을 쓴다.
 *  - 실제 parent_child 하위(내부 체크리스트 포함)의 말단 작업만 집계(메모 내부 항목은 state.items 가 아니므로 자동 제외)
 *  - 하위가 없으면 0/0 (누락 없음). 다이아몬드 구조의 중복 계상은 collectLeafIds 의 공유 visited 가 막는다.
 */
export function getProjectProgress(state, itemId) {
  const item = state && state.items ? state.items[itemId] : null;
  if (!item) return null;
  const children = getChildrenIds(state, itemId);
  if (!children.length) return { done: 0, total: 0, pct: 0, hasChildren: false, leafIds: [] };
  const pr = getProgress(state, itemId);
  return Object.assign({}, pr, { pct: pr.total > 0 ? pr.pct : 0 });
}

/** r39: 프로젝트가 100% 완료(또는 done) 상태인가 */
export function isProjectFullyDone(state, projectId) {
  const p = state && state.items ? state.items[projectId] : null;
  if (!p || !isProjectItem(p)) return false;
  const pr = getProjectProgress(state, projectId);
  if (pr && pr.hasChildren && pr.total > 0) return pr.pct >= 100;
  return p.status === 'done';
}

/**
 * r39 완료 스타일 2단계:
 *  - 2안(초록 체크 + 완료 뱃지): 진행 중(<100%) 프로젝트에 속한 완료 하위 작업·체크리스트
 *  - 3안(무채색 체크 + 중앙 수평바): 그 외 모든 완료(단독 작업, 100% 완료된 프로젝트와 그 하위 전체)
 */
export function isDoneStyle2(state, itemId) {
  const root = projectRootOfItem(state, itemId);
  if (!root) return false;
  if (root.id === itemId) return false; // 프로젝트 노드 자체는 100% 완료 시 3안
  if (isProjectFullyDone(state, root.id)) return false;
  return true;
}

/**
 * 단일 날짜 기준 — 마감일(dueAt)이 우선이고, 기존 데이터에 실행 예정일(scheduledAt)만 있으면
 * 그 날짜를 마감일처럼 안전하게 폴백한다(데이터는 지우지 않음).
 */
export const DUE_PERIODS = ['week', 'month', 'year'];

/** 기간형 마감의 표시 문구('이번 주 안' 등). 기간이 지났거나 특정일 마감이면 null → 기존 D-day 표기를 쓴다. */
export function duePeriodLabel(item, todayStr) {
  const due = item && item.dueAt;
  if (!due || !item.duePeriod || !todayStr || due < todayStr) return null;
  if (item.duePeriod === 'week') {
    const end = weekRange(todayStr).end;
    if (due <= end) return '이번 주 안';
    return due <= addDaysStr(end, 7) ? '다음 주 안' : null;
  }
  if (item.duePeriod === 'month') return due.slice(0, 7) === todayStr.slice(0, 7) ? '이번 달 안' : null;
  if (item.duePeriod === 'year') return due.slice(0, 4) === todayStr.slice(0, 4) ? '올해 안' : null;
  return null;
}

export function effectiveDueAt(item) {
  if (!item) return null;
  return item.dueAt || item.scheduledAt || null;
}

/** 좌측 목록 수동 순서(leftOrder)를 먼저 적용하고, 없으면 기존 정렬 순서를 유지한다. */
export function sortByLeftOrder(items, order) {
  const list = Array.isArray(items) ? items : [];
  const idx = new Map();
  if (Array.isArray(order)) order.forEach((id, i) => { if (!idx.has(id)) idx.set(id, i); });
  return list
    .map((it, i) => ({ it, i, o: idx.has(it.id) ? idx.get(it.id) : Infinity }))
    .sort((a, b) => (a.o !== b.o ? a.o - b.o : a.i - b.i))
    .map((x) => x.it);
}

/** leftOrder 안의 위치(없으면 Infinity) — 같은 날짜·같은 카테고리 안의 순서 비교에만 쓴다. */
export function leftOrderRank(order, id) {
  if (!Array.isArray(order)) return Infinity;
  const i = order.indexOf(id);
  return i === -1 ? Infinity : i;
}

/** 완료 작업 숨기기 필터 — 사용자가 명시적으로 '숨기기'(doneDisplay === 'hide')를 고른 경우에만 숨긴다. */
export function isDoneHiddenByFilter(state) {
  return !!(state && state.settings && state.settings.doneDisplay === 'hide');
}

/** 하위 중 아직 끝나지 않은(완료가 아닌) 항목이 있는가 — 완료된 상위는 미완료 하위가 있으면 숨기지 않는다. */
export function itemHasUnfinishedDescendant(state, itemId) {
  const seen = new Set([itemId]);
  const stack = getChildrenIds(state, itemId).slice();
  while (stack.length) {
    const cid = stack.pop();
    if (seen.has(cid)) continue;
    seen.add(cid);
    const ci = state.items[cid];
    if (ci && ci.status !== 'done' && ci.status !== 'optional' && ci.status !== 'archived' && ci.status !== 'cancelled') return true;
    for (const c of getChildrenIds(state, cid)) if (!seen.has(c)) stack.push(c);
  }
  return false;
}

/** 목록·캔버스·오늘 보기 공용 — 완료 숨기기 필터가 켜졌을 때만 완료 항목을 뺀다(기본은 제자리 유지). */
export function keepVisibleByDoneFilter(state, item) {
  if (!item) return false;
  if (!isDoneHiddenByFilter(state)) return true;
  if (item.status !== 'done') return true;
  return itemHasUnfinishedDescendant(state, item.id);
}

/**
 * 이번 주/오늘 같은 날짜 범위에 걸리는 작업(마감일 기준) — 목록 필터용
 */
export function filterItemsByRange(state, range) {
  const start = range.start;
  const end = range.end;
  return Object.values(state.items)
    .filter((i) => {
      if (i.type === 'note' || i.status === 'cancelled' || i.status === 'archived') return false;
      const d = effectiveDueAt(i);
      return !!d && d >= start && d <= end;
    })
    .sort((a, b) => String(effectiveDueAt(a)).localeCompare(String(effectiveDueAt(b))));
}

/* ------------------------------------------------------------------ */
/* P0 요약 대시보드 카운트 (PC 스트립 · 모바일 첫 화면)                 */
/* ------------------------------------------------------------------ */

const SUMMARY_DUE_SOON_DAYS = 3;

export const SUMMARY_LABEL = {
  all: '전체',
  today: '오늘',
  overdue: '기한 초과',
  dueSoon: '예정',
  projects: '진행 중 프로젝트',
  pending: '미완료/보류',
  holdQuestions: '보류·질문',
};

/**
 * 요약 스트립 카운트 — 모두 단일 itemId 상태에서 파생(별도 저장 없음).
 *  - today: 오늘(예정일 또는 마감일 = 오늘)인 미완료 task·event (보관/취소 제외)
 *  - overdue: 마감일이 오늘보다 이전으로 지난 예정(todo) task  (P1: 별도 칩)
 *  - dueSoon: 마감일이 오늘부터 3일 이내로 남은 예정(todo) task (지난 마감은 overdue 로 분리)
 *  - projects: 하위 작업이 있는 진행 중 프로젝트(task)
 *  - pending: 프로젝트(상위 항목)를 제외한, 상태가 예정(todo) 또는 선택(optional)인 말단 task
 *  - questions: 대기(open) 또는 보류(snoozed) 질문 수
 *  - holdQuestions: 선택(optional) task + questions  (모바일 '보류·질문' 칩)
 */
export function getSummaryCounts(state, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const items = Object.values(state.items);
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';
  const tasks = items.filter((i) => i.type === 'task');
  const hasChildren = (i) => getChildrenIds(state, i.id).length > 0;

  const todayCount = items.filter(
    (i) =>
      (i.type === 'task' || i.type === 'event') &&
      active(i) &&
      i.status !== 'done' &&
      effectiveDueAt(i) === today
  ).length;
  const overdue = tasks.filter(
    (i) => active(i) && i.status === 'todo' && effectiveDueAt(i) && diffDays(today, effectiveDueAt(i)) !== null && diffDays(today, effectiveDueAt(i)) < 0
  ).length;
  const dueSoon = tasks.filter((i) => {
    if (!(active(i) && i.status === 'todo' && effectiveDueAt(i))) return false;
    const dd = diffDays(today, effectiveDueAt(i));
    return dd !== null && dd >= 0 && dd <= SUMMARY_DUE_SOON_DAYS;
  }).length;
  const projects = tasks.filter((i) => active(i) && isProjectItem(i) && i.status !== 'done').length;
  const leafActive = tasks.filter((i) => !hasChildren(i) && !isProjectItem(i) && (i.status === 'todo' || i.status === 'optional'));
  const pending = leafActive.length;
  const optionalTasks = leafActive.filter((i) => i.status === 'optional').length;
  const questions = (state.questions || []).filter((q) => (q.status === 'open' || q.status === 'snoozed') && questionCategoryOf(q) !== 'suggestion').length;
  return { today: todayCount, overdue, dueSoon, projects, pending, questions, holdQuestions: optionalTasks + questions };
}

/** 요약 칩 클릭 시 목록에 적용할 필터 결과 (getSummaryCounts 와 같은 규칙) */
export function filterItemsBySummary(state, kind, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const items = Object.values(state.items);
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';
  const hasChildren = (i) => getChildrenIds(state, i.id).length > 0;
  let rows = [];
  if (kind === 'all') {
    rows = items.filter(active);
  } else if (kind === 'today') {
    rows = items.filter(
      (i) =>
        (i.type === 'task' || i.type === 'event') &&
        active(i) &&
        i.status !== 'done' &&
        effectiveDueAt(i) === today
    );
  } else if (kind === 'overdue') {
    rows = items.filter(
      (i) => i.type === 'task' && active(i) && i.status === 'todo' && effectiveDueAt(i) && diffDays(today, effectiveDueAt(i)) !== null && diffDays(today, effectiveDueAt(i)) < 0
    );
  } else if (kind === 'dueSoon') {
    rows = items.filter((i) => {
      if (!(i.type === 'task' && active(i) && i.status === 'todo' && effectiveDueAt(i))) return false;
      const dd = diffDays(today, effectiveDueAt(i));
      return dd !== null && dd >= 0 && dd <= SUMMARY_DUE_SOON_DAYS;
    });
  } else if (kind === 'projects') {
    rows = items.filter((i) => isProjectItem(i) && active(i) && i.status !== 'done');
  } else if (kind === 'pending') {
    rows = items.filter((i) => i.type === 'task' && !hasChildren(i) && !isProjectItem(i) && (i.status === 'todo' || i.status === 'optional'));
  } else {
    return [];
  }
  return rows.sort((a, b) => {
    const da = effectiveDueAt(a) || '9999-99-99';
    const db = effectiveDueAt(b) || '9999-99-99';
    if (da !== db) return String(da).localeCompare(String(db));
    return (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.title).localeCompare(String(b.title));
  });
}

/**
 * PC 좌측 '시간순' 목록 모델 — 단일 마감일(effectiveDueAt) 기준으로 분류한다.
 * P5(2A): 완료(done) 항목도 목록에서 사라지지 않고 원래 섹션 제자리에 남는다(상태는 정렬에 쓰지 않음).
 *  - overdue: 마감일 < 오늘 / today: 마감일 = 오늘 / upcoming: 마감일 > 오늘 / undated: 날짜 없음
 *  - projects: 진행 중 프로젝트(완료되지 않은 것)
 */
export function pcExecutionModel(state, today) {
  const items = Object.values(state.items).filter(i => !['archived','cancelled'].includes(i.status));
  const leaf = items.filter(i => i.type !== 'note' && i.category !== 'project' && !getChildrenIds(state,i.id).length);
  const overdue = leaf.filter(i => { const d = effectiveDueAt(i); return !!d && d < today; });
  const todays = leaf.filter(i => effectiveDueAt(i) === today);
  const overdueSet = new Set(overdue.map(i=>i.id)), todaySet = new Set(todays.map(i=>i.id));
  // 5차: 완료된 프로젝트도 목록에서 사라지지 않는다(강조도만 낮춤). '진행 중 프로젝트' 개수는 activeProjects 로 센다.
  const projects = items.filter(i => i.type !== 'note' && isProjectItem(i) && !getParentIds(state,i.id).length);
  const activeProjects = projects.filter(i => i.status !== 'done');
  const upcoming = leaf.filter(i => { const d = effectiveDueAt(i); return !!d && d > today && !overdueSet.has(i.id) && !todaySet.has(i.id); });
  const undated = leaf.filter(i => !effectiveDueAt(i) && !overdueSet.has(i.id) && !todaySet.has(i.id));
  return {overdue, today:todays, projects, activeProjects, upcoming, undated, done:todays.filter(i=>i.status==='done').length};
}
export function pcFilterItems(state, today) {
  const f=state.settings.activeFilter;
  if(!f) return null;
  if(f.kind==='summary') {
    if(f.summary==='all') return Object.values(state.items).filter(i=>i && i.status!=='archived' && i.status!=='cancelled');
    const m=pcExecutionModel(state,today);
    if(f.summary==='today') return m.today;
    if(f.summary==='overdue') return m.overdue;
    if(f.summary==='projects') return m.activeProjects;
  }
  if(f.kind==='range') return filterItemsByRange(state,f.range);
  if(f.kind==='item') return state.items[f.itemId]?[state.items[f.itemId]]:[];
  return null;
}

/**
 * 필터된 항목들을 시간순 4구역(밀린 할 일 / 오늘 할 일 / 다가오는 할 일 / 미분류 · 날짜 미정)으로 분류한다.
 * pcExecutionModel 과 같은 마감일(effectiveDueAt) 기준이며, 입력 순서(좌측 수동 순서)를 그대로 유지한다.
 */
export function pcTimeGroups(items, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const out = { overdue: [], today: [], upcoming: [], undated: [] };
  for (const it of items || []) {
    if (!it) continue;
    const d = effectiveDueAt(it);
    if (!d) out.undated.push(it);
    else if (d < today) out.overdue.push(it);
    else if (d > today) out.upcoming.push(it);
    else out.today.push(it);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* P2 v2 좌측 '내 목록' 3블록 모델 (1A · 2A · 3B)                      */
/* ------------------------------------------------------------------ */

export const LEFT_LIST_BLOCKS = {
  tasks: '할 일',
  projects: '프로젝트',
  notes: '메모 · 장보기',
};

/** 'YYYY-MM-DD' → '12/27' */
export function shortMonthDay(dateStr) {
  if (!dateStr) return '';
  const p = String(dateStr).split('-');
  if (p.length < 3) return String(dateStr);
  return `${Number(p[1])}/${Number(p[2])}`;
}

/**
 * 좌측 목록 날짜 배지 — 단일 마감일 기준(마감일이 없으면 기존 scheduledAt 을 폴백).
 *  - 지남 12/01 · 오늘 · D-2(7일 이내) · 12/27(그 이후)
 */
export function leftDateBadge(item, todayStr) {
  const today = todayStr || toDateStr(new Date());
  if (!item) return null;
  const due = effectiveDueAt(item);
  if (!due) return null;
  const dd = diffDays(today, due);
  if (dd === null) return null;
  if (dd < 0) return { text: `지남 ${shortMonthDay(due)}`, cls: 'overdue', kind: 'due', title: `마감일 ${due} · ${-dd}일 지남` };
  if (dd === 0) return { text: '오늘', cls: 'today', kind: 'due', title: `마감일 ${due}` };
  const periodText = duePeriodLabel(item, todayStr);
  if (periodText) return { text: periodText, cls: 'soon', kind: 'due', title: `${periodText}에 완료 · ${due}까지` };
  if (dd <= 7) return { text: `D-${dd}`, cls: 'soon', kind: 'due', title: `마감일 ${due}` };
  return { text: shortMonthDay(due), cls: '', kind: 'due', title: `마감일 ${due}` };
}

function leftListDateKey(item) {
  return effectiveDueAt(item) || '9999-99-99';
}

/**
 * 좌측 '내 목록' 3블록 모델 (1A · 2A · 3B).
 *  ① tasks(할 일): 일반 할 일 + 일정(event) 통합. 프로젝트(하위 작업 보유)와 그 하위 작업은 중복 표시하지 않는다.
 *  ② projects(프로젝트): 하위 작업이 있는 task + 말단 기준 진행률 + 하위 작업 트리(depth 1~2).
 *  ③ notes(메모 · 장보기): memo(type note) · shopping(category shopping) 항목.
 *
 * 2A(제자리 취소선): 완료(done) 항목도 제외하지 않고 원래 있던 자리 그대로 남긴다.
 * 정렬은 상태(status)와 무관하므로 완료 체크만으로는 항목이 이동하지 않는다.
 */
export function buildLeftListModel(state, todayStr) {
  const today = todayStr || toDateStr(new Date());
  void today;
  const all = Object.values((state && state.items) || {});
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';

  const parents = all.filter((i) => i.type === 'task' && active(i) && (getChildrenIds(state, i.id).length > 0 || i.category === 'project'));
  const parentIds = new Set(parents.map((p) => p.id));
  const childIds = new Set();
  const walkChildren = (pid) => {
    for (const cid of getChildrenIds(state, pid)) {
      if (childIds.has(cid)) continue;
      childIds.add(cid);
      walkChildren(cid);
    }
  };
  for (const p of parents) walkChildren(p.id);
  // 보관/취소된 상위 항목에 속한 하위 작업도 일반 '할 일'에 중복 노출하지 않는다
  for (const i of all) {
    if (i.type === 'task' && !active(i) && getChildrenIds(state, i.id).length > 0) walkChildren(i.id);
  }

  const order = state.settings && Array.isArray(state.settings.leftOrder) ? state.settings.leftOrder : [];
  const tasks = sortByLeftOrder(all
    .filter((i) => {
      if (!active(i)) return false;
      if (i.type === 'event') return !childIds.has(i.id);
      if (i.type !== 'task') return false;
      if (i.category === 'shopping') return false;
      if (parentIds.has(i.id) || childIds.has(i.id)) return false;
      return true;
    })
    .sort((a, b) => {
      const da = leftListDateKey(a);
      const db = leftListDateKey(b);
      if (da !== db) return String(da).localeCompare(String(db));
      return (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    }), order);

  const projectsRaw = parents.map((p) => {
    const progress = getProgress(state, p.id);
    const children = [];
    const collect = (pid, depth) => {
      for (const cid of getChildrenIds(state, pid)) {
        const c = state.items[cid];
        if (!c || !active(c)) continue;
        children.push({ item: c, depth: Math.min(depth, 2) });
        collect(cid, depth + 1);
      }
    };
    collect(p.id, 1);
    return { item: p, progress, children };
  });
  const projects = sortByLeftOrder(projectsRaw.map((p, i) => ({ id: p.item.id, p, i })), order).map((x) => x.p);

  const notes = sortByLeftOrder(all
    .filter((i) => active(i) && (i.type === 'note' || (i.type === 'task' && i.category === 'shopping')))
    .sort((a, b) => {
      const d = (b.important ? 1 : 0) - (a.important ? 1 : 0);
      if (d !== 0) return d;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    }), order);

  return { tasks, projects, notes };
}

/**
 * 필터(activeFilter)로 걸러진 항목들을 '프로젝트별' 뷰(할 일 / 프로젝트 / 메모 · 장보기)로 구성한다.
 *  - 걸러진 항목이 프로젝트의 하위 작업이면 소속 프로젝트를 맥락으로 함께 보여 주고,
 *    그 아래에는 필터에 걸린 하위 작업만 트리(depth 1~2)로 표시한다.
 *  - 걸러진 항목 자체가 프로젝트(상위 항목)이면 프로젝트 블록에 표시하고, 걸러진 하위 작업을 함께 붙인다.
 *  - 반환 형태는 buildLeftListModel 과 동일: { tasks, projects, notes }.
 */
export function buildFilteredProjectModel(state, rows) {
  const rowItems = (rows || []).filter(Boolean);
  const rowIds = new Set(rowItems.map((i) => i.id));
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';
  const isProjectLike = (i) => !!i && i.type === 'task' && active(i) && (getChildrenIds(state, i.id).length > 0 || i.category === 'project');

  // 필터에 걸린 항목 자신이 프로젝트거나, 걸러진 항목의 조상(소속 프로젝트)을 맥락으로 포함한다.
  const projectIds = new Set();
  for (const r of rowItems) {
    if (isProjectLike(r)) projectIds.add(r.id);
    const seen = new Set([r.id]);
    const queue = [r.id];
    while (queue.length) {
      const id = queue.shift();
      for (const pid of getParentIds(state, id)) {
        if (seen.has(pid)) continue;
        seen.add(pid);
        if (isProjectLike(state.items[pid])) projectIds.add(pid);
        queue.push(pid);
      }
    }
  }

  const projectsRaw = [];
  for (const pid of projectIds) {
    const p = state.items[pid];
    if (!p) continue;
    const progress = getProgress(state, pid);
    const children = [];
    const walk = (id, depth) => {
      for (const cid of getChildrenIds(state, id)) {
        const c = state.items[cid];
        if (!c || !active(c)) continue;
        if (rowIds.has(cid)) children.push({ item: c, depth: Math.min(depth, 2) });
        walk(cid, depth + 1);
      }
    };
    walk(pid, 1);
    projectsRaw.push({ item: p, progress, children });
  }
  const order = state.settings && Array.isArray(state.settings.leftOrder) ? state.settings.leftOrder : [];
  const projects = sortByLeftOrder(projectsRaw.map((p, i) => ({ id: p.item.id, p, i })), order).map((x) => x.p);

  const projectEntryIds = new Set(projects.map((p) => p.item.id));
  const childRowIds = new Set();
  for (const p of projects) for (const c of p.children) childRowIds.add(c.item.id);

  const tasks = rowItems.filter((i) => {
    if (projectEntryIds.has(i.id) || childRowIds.has(i.id)) return false;
    if (i.type === 'note') return false;
    if (i.type === 'task' && i.category === 'shopping') return false;
    return true;
  });
  const notes = rowItems.filter((i) => i.type === 'note' || (i.type === 'task' && i.category === 'shopping'));
  return { tasks, projects, notes };
}

/* ------------------------------------------------------------------ */
/* P4 벤토 '오늘 보기' 대시보드 (PC 오늘 보기 · 모바일 홈 공용 모델)      */
/* ------------------------------------------------------------------ */

/** 벤토 카드 4종 — 기본 순서(로컬 순서 저장이 없을 때) */
export const BENTO_CARD_KEYS = ['focus', 'questions', 'projects', 'upcoming'];
export const BENTO_CARD_LABEL = {
  focus: '기한 초과 · 오늘',
  questions: '확인 필요',
  projects: '진행 중 프로젝트',
  upcoming: '예정 · 장보기',
};

/** 로컬에 저장된 카드 순서를 4개 키의 유효한 순열로 정규화한다(누락·중복·모르는 키 보정). */
export function normalizeBentoOrder(order) {
  const out = [];
  if (Array.isArray(order)) {
    for (const k of order) {
      if (BENTO_CARD_KEYS.indexOf(k) !== -1 && out.indexOf(k) === -1) out.push(k);
    }
  }
  for (const k of BENTO_CARD_KEYS) {
    if (out.indexOf(k) === -1) out.push(k);
  }
  return out;
}

/** 카드 키 하나를 한 칸 앞(-1) 또는 뒤(+1)로 옮긴 새 순서(키보드 접근성용). 경계면 그대로. */
export function moveBentoKey(order, key, delta) {
  const arr = normalizeBentoOrder(order);
  const i = arr.indexOf(key);
  const j = i + (Number(delta) < 0 ? -1 : Number(delta) > 0 ? 1 : 0);
  if (i === -1 || j < 0 || j >= arr.length || i === j) return arr;
  const tmp = arr[i];
  arr[i] = arr[j];
  arr[j] = tmp;
  return arr;
}

/**
 * '미루기' 패치 — 단일 마감일(dueAt)이 오늘이거나 그 이전이면 내일로 옮긴다.
 *  - 내일 이후로 남아 있는 마감일(예: 프로토타입 버그 수정 dueAt = 오늘+2)은 건드리지 않는다.
 *  - 기존 데이터에 scheduledAt 만 있는 경우에도 dueAt 을 내일로 써서 단일 마감일을 옮긴다(원본 scheduledAt 은 보존).
 */
export function bentoPostponePatch(item, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const tomorrow = addDaysStr(today, 1);
  const patch = {};
  const due = effectiveDueAt(item);
  if (due && due <= today) patch.dueAt = tomorrow;
  if (!patch.dueAt && !due) patch.dueAt = tomorrow;
  return patch;
}

/**
 * '오늘로' 패치(밀린 항목 되돌리기) — 오늘보다 이전으로 지난 마감일을 오늘로 당긴다.
 *  - 이미 오늘 이후로 잡힌 날짜는 그대로 둔다.
 */
export function bentoTodayPatch(item, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const patch = {};
  const due = effectiveDueAt(item);
  if (due && due < today) patch.dueAt = today;
  if (!patch.dueAt && !due) patch.dueAt = today;
  return patch;
}

/**
 * 알림 질문의 원클릭 대표 선택지 — 주요 선택지는 최대 3개로 제한한다.
 *  - 선택지에 ‘오늘’이 들어간 것이 있으면 그것을 ‘오늘로 확정’ 으로 쓴다.
 *  - 없으면 첫 번째 선택지, 선택지가 없으면 ‘확인’.
 */
export function bentoQuestionPrimary(q) {
  const choices = Array.isArray(q && q.choices) ? q.choices.map((c) => String(c)).filter(Boolean).slice(0, 3) : [];
  const todayChoice = choices.filter((c) => c.indexOf('오늘') !== -1)[0];
  if (todayChoice) return { answer: todayChoice, label: '오늘로 확정', isToday: true, choices: choices };
  if (choices.length) return { answer: choices[0], label: choices[0], isToday: false, choices: choices };
  return { answer: '확인', label: '확인', isToday: false, choices: choices };
}

/** 알림함 상태 라벨(전체 알림 탭) */
export const NOTIF_STATUS_LABEL = {
  open: '확인 필요',
  snoozed: '나중에',
  answered: '답변함',
  archived: '보관함',
  dismissed: '숨김',
};

/** 알림 카드의 주요 답변 선택지 — 최대 3개 */
export function notificationChoices(q) {
  if (!q || !Array.isArray(q.choices)) return [];
  return q.choices.map((c) => String(c)).filter(Boolean).slice(0, 3);
}

function isQuestionDueAt(q, nowMs) {
  if (!q) return false;
  if (q.status === 'open') return !q.remindAt || new Date(q.remindAt).getTime() <= nowMs;
  if (q.status === 'snoozed') return !!q.snoozeUntil && new Date(q.snoozeUntil).getTime() <= nowMs;
  return false;
}

/**
 * 통합 알림함 모델 — 상단 알림 팝오버와 '오늘 보기' 확인 필요 카드가 함께 쓰는 단일 출처.
 *  - due: 지금 확인이 필요한 알림(open 또는 보류 시각이 도래) — 우선순위순
 *  - all: 전체 알림(확인 필요 → 나중에 → 답변함 → 보관함 → 숨김)
 *  - 각 항목: { id, question, itemId, itemTitle, text, choices(≤3), primary, due, status, answer, snoozeUntil }
 */
export const NOTIF_CATEGORY_LABEL = {
  required: { label: '필수 확인', key: 'required' },
  decision: { label: '결정 필요', key: 'decision' },
  suggestion: { label: '제안', key: 'suggestion' },
};

/**
 * 통합 알림함 모델 — 상단 알림 팝오버와 홈 '확인 필요' 영역이 함께 쓰는 단일 출처.
 *  - 알림을 세 종류로 구분: A. 필수 확인(required · 앰버) / B. 결정 필요(decision · 라임) / C. 제안(suggestion · 스틸블루)
 *  - due: 지금 처리가 필요한 A·B만(확인 필요 개수 = A+B, C 제안은 제외)
 *  - suggestions: 지금 볼 수 있는 C 제안(무시해도 작업 진행에 영향 없음)
 *  - all: 전체 알림(처리 필요 → 나중에 → 응답 → 보관 → 숨김)
 *  - 삭제·보관·취소된 항목이나 이미 완료된 작업에 연결된 질문은 노출하지 않는다.
 */
export function buildNotificationModel(state, todayStr, nowDate) {
  void todayStr;
  const nowMs = nowDate ? new Date(nowDate).getTime() : Date.now();
  const items = (state && state.items) || {};
  const all = [];
  for (const q of (state && state.questions) || []) {
    const linked = q.linkedItemId && items[q.linkedItemId] ? items[q.linkedItemId] : null;
    // 연결된 항목이 삭제·보관·취소됐거나 이미 완료됐으면 더 이상 확인을 요청하지 않는다(이력도 숨긴다)
    if (q.linkedItemId) {
      if (!linked) continue;
      if (linked.status === 'archived' || linked.status === 'cancelled') continue;
      if (linked.status === 'done' && (q.status === 'open' || q.status === 'snoozed')) continue;
    }
    const category = questionCategoryOf(q);
    const choices = notificationChoices(q);
    const primary = bentoQuestionPrimary({ choices });
    all.push({
      id: q.id,
      question: q,
      category,
      categoryLabel: NOTIF_CATEGORY_LABEL[category].label,
      itemId: linked ? linked.id : null,
      itemTitle: linked ? linked.title : null,
      text: String(q.text || '').trim(),
      hint: String(q.hint || '').trim(),
      choices,
      primary,
      due: isQuestionDueAt(q, nowMs),
      status: q.status || 'open',
      answer: q.answer || null,
      snoozeUntil: q.snoozeUntil || null,
    });
  }
  const catRank = { required: 0, decision: 1, suggestion: 2 };
  const sortDue = (a, b) => (catRank[a.category] - catRank[b.category]) || (b.question.priority || 0) - (a.question.priority || 0) || String(a.question.createdAt || '').localeCompare(String(b.question.createdAt || ''));
  const dueAll = all.filter((x) => x.due).sort(sortDue);
  const due = dueAll.filter((x) => x.category !== 'suggestion');
  const suggestions = dueAll.filter((x) => x.category === 'suggestion');
  const counts = {
    due: due.length,
    required: due.filter((x) => x.category === 'required').length,
    decision: due.filter((x) => x.category === 'decision').length,
    suggestions: suggestions.length,
    total: all.length,
  };
  const statusOrder = { open: 0, snoozed: 1, answered: 2, archived: 3, dismissed: 4 };
  const list = all.slice().sort((a, b) => {
    if (a.due !== b.due) return a.due ? -1 : 1;
    const so = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
    if (so) return so;
    return sortDue(a, b);
  });
  return { due, suggestions, all: list, counts };
}

/**
 * 벤토 '오늘 보기' 모델 — 단일 itemId 상태에서 파생(별도 저장 없음).
 *  kpi: { today(남은 오늘 할 일), todayTotal, todayDone, overdue, projects, completionPct }
 *  focus: 밀린 일(긴급) + 오늘 할 일 행 — { id, item, kind:'overdue'|'today', badge, when, actions }
 *  questions: 지금 확인 대기(due) 질문 — { question, primary, linkedTitle }
 *  projects: 진행 중 프로젝트 + 말단 작업 기준 진행률 — { item, done, total, pct, dueDays }
 *  upcoming / shopping / notes: 다가오는 일정 · 장보기 · 메모 행
 */
export function buildBentoModel(state, todayStr, nowDate) {
  const today = todayStr || toDateStr(new Date());
  const nowMs = nowDate ? new Date(nowDate).getTime() : Date.now();
  const m = pcExecutionModel(state, today);
  const all = Object.values((state && state.items) || {});
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';
  const hideDone = isDoneHiddenByFilter(state);
  const visDone = (i) => !(hideDone && i && i.status === 'done');

  const todayItems = m.today || [];
  const todayDone = todayItems.filter((i) => i.status === 'done').length;
  const todayTotal = todayItems.length;
  const kpi = {
    today: todayTotal - todayDone,
    todayTotal,
    todayDone,
    overdue: (m.overdue || []).filter((i) => i.status !== 'done').length,
    projects: (m.activeProjects || []).length,
    completionPct: todayTotal ? Math.round((todayDone / todayTotal) * 100) : 0,
  };

  const dateKey = (it) => effectiveDueAt(it) || '9999-99-99';
  function whenLabel(it) {
    const d = effectiveDueAt(it);
    if (!d) return '';
    const dh = diffDays(today, d);
    if (dh === null) return '';
    if (dh < 0) return `${-dh}일 지남`;
    if (dh === 0) return '오늘';
    if (dh <= 7) return `D-${dh}`;
    return shortMonthDay(d);
  }

  // P5: 완료한 행도 제자리에 남는다(긴급·오늘 할 일 카드) — 상태는 정렬에 쓰지 않는다.
  // 5차: 완료 작업 숨기기 필터(doneDisplay === 'hide')를 사용자가 고른 경우에만 뺨다.
  const overdueRows = (m.overdue || [])
    .filter(visDone)
    .slice()
    .sort((a, b) => String(dateKey(a)).localeCompare(String(dateKey(b))) || (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.title).localeCompare(String(b.title)))
    .map((it) => ({
      id: it.id,
      item: it,
      kind: 'overdue',
      badge: '기한 초과',
      when: whenLabel(it),
      actions: ['complete', 'today', 'postpone'],
    }));
  const overdueIds = new Set(overdueRows.map((r) => r.id));
  const todayRows = todayItems
    .filter((i) => !overdueIds.has(i.id) && visDone(i))
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(dateKey(a)).localeCompare(String(dateKey(b))) || String(a.title).localeCompare(String(b.title)))
    .map((it) => ({
      id: it.id,
      item: it,
      kind: 'today',
      badge: CATEGORY_LABEL[it.category] || '할 일',
      when: whenLabel(it) || '오늘',
      actions: ['complete', 'postpone'],
    }));
  const focus = overdueRows.concat(todayRows);

  // 통합 알림함 모델과 같은 규칙·같은 선택지(최대 3개)를 쓴다.
  const notif = buildNotificationModel(state, today, nowDate);
  const questions = notif.due.map((e) => ({
    id: e.id,
    question: e.question,
    primary: e.primary,
    linkedTitle: e.itemTitle,
    itemTitle: e.itemTitle,
    text: e.text,
    choices: e.choices,
  }));

  const projects = (m.projects || [])
    .filter(visDone)
    .map((p) => {
      const pr = getProjectProgress(state, p.id) || { done: 0, total: 0, pct: 0 };
      const hasCh = getChildrenIds(state, p.id).length > 0;
      const due = effectiveDueAt(p);
      const dueDays = due ? diffDays(today, due) : null;
      return { item: p, done: hasCh ? pr.done : 0, total: hasCh ? pr.total : 0, pct: hasCh && pr.pct != null ? pr.pct : 0, dueDays };
    })
    // r11: '진행 중 프로젝트'는 실제로 진행 중인 것만 — 완료 상태·100% 완료·아카이브(이미 m.items 에서 제외) 제외
    .filter((p) => p.item.status !== 'done' && !(p.total > 0 && p.pct >= 100))
    .sort((a, b) => (b.item.important ? 1 : 0) - (a.item.important ? 1 : 0) || (a.dueDays == null ? 999 : a.dueDays) - (b.dueDays == null ? 999 : b.dueDays) || String(a.item.title).localeCompare(String(b.item.title)));

  const isLeaf = (i) => getChildrenIds(state, i.id).length === 0;
  const todayIds = new Set(todayItems.map((i) => i.id));
  const upcoming = all
    .filter((i) => {
      if (i.type === 'note' || !active(i) || i.category === 'project' || !isLeaf(i)) return false;
      if (i.status === 'optional') return false;
      if (hideDone && i.status === 'done') return false;
      if (todayIds.has(i.id) || overdueIds.has(i.id)) return false;
      const d = effectiveDueAt(i);
      return !!d && d > today;
    })
    .sort((a, b) => String(effectiveDueAt(a)).localeCompare(String(effectiveDueAt(b))) || (b.important ? 1 : 0) - (a.important ? 1 : 0))
    .map((it) => ({ id: it.id, item: it, kind: 'upcoming', badge: CATEGORY_LABEL[it.category] || '일정', when: whenLabel(it) }));

  const shopping = all
    .filter((i) => i.type === 'task' && i.category === 'shopping' && active(i) && (!hideDone || i.status !== 'done') && isLeaf(i))
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map((it) => ({ id: it.id, item: it, kind: 'shopping', badge: '장보기', when: '' }));

  const notes = all
    .filter((i) => i.type === 'note' && active(i) && visDone(i))
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map((it) => ({ id: it.id, item: it, kind: 'note', badge: '메모', when: '' }));

  return {
    kpi,
    focus,
    questions,
    projects,
    upcoming,
    shopping,
    notes,
    counts: {
      focus: focus.length,
      questions: questions.length,
      projects: projects.length,
      upcoming: upcoming.length + shopping.length + notes.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* P1 JSON 백업/복원 (로컬 파일 Export/Import — 외부 전송 없음)          */
/* ------------------------------------------------------------------ */

export const BACKUP_APP = 'pplan';
export const BACKUP_FORMAT = 1;

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 현재 상태를 JSON 문자열로 직렬화한다(P1 내보내기).
 * 포함: app/format/version/exportedAt + items · edges · questions · settings · canvas · rawCaptures · meta
 */
export function exportStateToJson(state, opts) {
  const o = opts || {};
  const now = o.now ? new Date(o.now) : new Date();
  const payload = {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    version: VERSION,
    exportedAt: now.toISOString(),
    items: clone((state && state.items) || {}),
    edges: clone((state && state.edges) || []),
    stickies: clone((state && state.stickies) || {}),
    questions: clone((state && state.questions) || []),
    settings: clone((state && state.settings) || {}),
    canvas: clone((state && state.canvas) || createEmptyState().canvas),
    rawCaptures: clone((state && state.rawCaptures) || []),
    meta: clone((state && state.meta) || {}),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 가져온 객체 검증(스키마 · 버전 · 필수 배열 · 항목/연결 참조).
 * 통과 시 정규화된 상태를 돌려준다. 실패 시 { ok:false, reason } — 기존 데이터는 건드리지 않는다.
 */
export function validateImportedState(raw) {
  const obj = raw;
  if (!isPlainObject(obj)) return { ok: false, reason: 'JSON 최상위가 객체가 아닙니다.' };
  if (obj.app !== undefined && obj.app !== BACKUP_APP) return { ok: false, reason: 'PPLAN 백업 파일이 아닙니다.' };
  if (obj.version !== VERSION) return { ok: false, reason: `지원하지 않는 버전입니다(현재 버전 ${VERSION} 필요).` };
  if (!isPlainObject(obj.items)) return { ok: false, reason: 'items 객체가 없습니다.' };
  if (!Array.isArray(obj.edges)) return { ok: false, reason: 'edges 배열이 없습니다.' };
  if (!Array.isArray(obj.questions)) return { ok: false, reason: 'questions 배열이 없습니다.' };
  if (obj.settings !== undefined && !isPlainObject(obj.settings)) return { ok: false, reason: 'settings 형식이 잘못되었습니다.' };
  if (obj.canvas !== undefined && !isPlainObject(obj.canvas)) return { ok: false, reason: 'canvas 형식이 잘못되었습니다.' };
  if (obj.canvas && obj.canvas.nodes !== undefined && !isPlainObject(obj.canvas.nodes)) return { ok: false, reason: 'canvas.nodes 형식이 잘못되었습니다.' };
  if (obj.stickies !== undefined && !isPlainObject(obj.stickies)) return { ok: false, reason: 'stickies 형식이 잘못되었습니다.' };
  if (obj.canvas && obj.canvas.groups !== undefined && !Array.isArray(obj.canvas.groups)) return { ok: false, reason: 'canvas.groups 배열이 아닙니다.' };
  if (obj.rawCaptures !== undefined && !Array.isArray(obj.rawCaptures)) return { ok: false, reason: 'rawCaptures 배열이 아닙니다.' };
  if (obj.meta !== undefined && !isPlainObject(obj.meta)) return { ok: false, reason: 'meta 형식이 잘못되었습니다.' };

  const items = {};
  for (const key of Object.keys(obj.items)) {
    const it = obj.items[key];
    if (!isPlainObject(it)) return { ok: false, reason: `items['${key}'] 항목 형식이 잘못되었습니다.` };
    if (typeof it.id !== 'string' || !it.id) return { ok: false, reason: `항목 id 누락('${key}').` };
    if (it.id !== key) return { ok: false, reason: `항목 키와 id 불일치('${key}').` };
    if (typeof it.title !== 'string' || !it.title.trim()) return { ok: false, reason: `항목 제목 누락('${key}').` };
    if (it.category !== undefined && !CATEGORY_LABEL[it.category]) return { ok: false, reason: `알 수 없는 카테고리('${key}': ${it.category}).` };
    if (it.status !== undefined && !STATUS_LABEL[it.status]) return { ok: false, reason: `알 수 없는 상태('${key}': ${it.status}).` };
    for (const dk of ['scheduledAt', 'dueAt']) {
      const dv = it[dk];
      if (dv != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(dv))) return { ok: false, reason: `날짜 형식 오류('${key}'.${dk}).` };
    }
    if (it.memo !== undefined && typeof it.memo !== 'string') return { ok: false, reason: `메모 형식 오류('${key}').` };
    items[key] = clone(it);
  }

  const edges = [];
  for (let i = 0; i < obj.edges.length; i += 1) {
    const e = obj.edges[i];
    if (!isPlainObject(e) || typeof e.id !== 'string' || typeof e.from !== 'string' || typeof e.to !== 'string') {
      return { ok: false, reason: `edges[${i}] 형식이 잘못되었습니다.` };
    }
    if (!EDGE_TYPES[e.type]) return { ok: false, reason: `edges[${i}] 알 수 없는 연결 유형(${e.type}).` };
    if (!items[e.from] || !items[e.to]) return { ok: false, reason: `edges[${i}] 존재하지 않는 항목을 참조합니다.` };
    edges.push(clone(e));
  }

  const questions = [];
  for (let i = 0; i < obj.questions.length; i += 1) {
    const q = obj.questions[i];
    if (!isPlainObject(q) || typeof q.id !== 'string' || typeof q.text !== 'string') {
      return { ok: false, reason: `questions[${i}] 형식이 잘못되었습니다.` };
    }
    questions.push(clone(q));
  }

  const base = createEmptyState();
  const normalized = {
    version: VERSION,
    items,
    edges,
    stickies: normalizeStickies(obj.stickies),
    canvas: Object.assign({}, base.canvas, clone(obj.canvas || {})),
    questions,
    rawCaptures: clone(obj.rawCaptures || []),
    settings: Object.assign({}, base.settings, clone(obj.settings || {})),
    meta: clone(obj.meta || base.meta),
  };
  if (!isPlainObject(normalized.canvas.nodes)) normalized.canvas.nodes = {};
  if (!Array.isArray(normalized.canvas.groups)) normalized.canvas.groups = [];
  if (!isPlainObject(normalized.canvas.view)) normalized.canvas.view = clone(base.canvas.view);
  return { ok: true, state: normalized };
}

/** JSON 문자열 파싱 + 검증 */
export function parseImportedJson(text) {
  let obj;
  try {
    obj = JSON.parse(String(text));
  } catch (e) {
    return { ok: false, reason: 'JSON 문법이 올바르지 않습니다.' };
  }
  return validateImportedState(obj);
}

/* ------------------------------------------------------------------ */
/* 엣지 검증                                                           */
/* ------------------------------------------------------------------ */

export function hasPath(state, src, dst, type, ignoreEdgeId) {
  if (src === dst) return true;
  const adj = new Map();
  for (const e of state.edges) {
    if (e.type !== type) continue;
    if (ignoreEdgeId && e.id === ignoreEdgeId) continue;
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from).push(e.to);
  }
  const q = [src];
  const seen = new Set([src]);
  while (q.length) {
    const cur = q.shift();
    if (cur === dst) return true;
    const next = adj.get(cur) || [];
    for (const n of next) {
      if (!seen.has(n)) {
        seen.add(n);
        q.push(n);
      }
    }
  }
  return false;
}

export function canAddEdge(state, from, to, type, ignoreEdgeId) {
  if (!state.items[from] || !state.items[to]) return { ok: false, reason: '존재하지 않는 항목에는 연결할 수 없습니다.' };
  if (from === to) return { ok: false, reason: '같은 항목에는 연결할 수 없습니다.' };
  if (!EDGE_TYPES[type]) return { ok: false, reason: '알 수 없는 연결 유형입니다.' };
  const dup = state.edges.find(
    (e) =>
      e.id !== ignoreEdgeId &&
      e.type === type &&
      (type === 'sequence'
        ? e.from === from && e.to === to
        : (e.from === from && e.to === to) || (e.from === to && e.to === from))
  );
  if (dup) return { ok: false, reason: '이미 같은 유형으로 연결되어 있어 중복 연결을 막았습니다.' };
  if (type === 'parent_child' || type === 'sequence') {
    if (hasPath(state, to, from, type, ignoreEdgeId)) {
      return {
        ok: false,
        reason:
          type === 'parent_child'
            ? '순환 상위·하위가 되어 연결할 수 없습니다(이미 내 하위/상위로 이어져 있음).'
            : '순환 의존성이 생겨 연결할 수 없습니다(후속 작업이 이미 선행으로 이어져 있음).',
      };
    }
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* 자동 배치 (수동 위치·잠금 존중)                                       */
/* ------------------------------------------------------------------ */

// PLAN.P Graphite & Olive — 자동 정렬 최소 간격(4절)
//  - 상위·하위 가로 160 / 같은 프로젝트 형제 세로 80 / 다른 프로젝트 240 / 독립 작업 100
export const LAYOUT = {
  nodeW: 264, // r17 P4.11: 일반 작업 노드 기본 너비 240~280
  nodeH: 150,
  gapX: 72, // 연결 노드 간 가로 여백 60~80
  gapY: 28, // 하위 작업 간 세로 여백 24~32
  projectGap: 120,
  freeGap: 72,
  originX: 72,
  originY: 72,
  gridMinWidth: 1280,
  /* 4차: 캔버스 영역(상단 프로젝트 + 하단 독립 작업 4영역) */
  areaGap: 120,
  emptyProjGap: 24,
  colGap: 40,
  rowGap: 14,
  headH: 28,
  headGap: 20,
  indepW: 264,
};

/* ------------------------------------------------------------------ */
/* 4차 — 캔버스 영역(프로젝트 / 기한 초과 / 오늘 / 예정 / 미정) 모델     */
/* ------------------------------------------------------------------ */

export const CANVAS_AREA_ORDER = ['today', 'upcoming', 'undated'];
export const CANVAS_AREA_LABEL = {
  projects: '프로젝트',
  overdue: '기한 초과',
  today: '오늘',
  upcoming: '예정',
  undated: '미정',
};

/**
 * 프로젝트 여부는 '실제 저장된 노드 타입'으로만 판단한다(category === 'project').
 * 하위 작업이나 체크리스트가 있다는 이유만으로 일반 작업을 프로젝트로 표시하지 않는다.
 */
export function isProjectItem(item) {
  return !!(item && item.type === 'task' && item.category === 'project');
}

/**
 * 5차 공통 프로젝트 소속 판별 (02절 단일 출처)
 *  - '프로젝트 소속'은 parent_child 계층만 본다.
 *    · related(관련) · sequence(선행·후속) 같은 일반 의존 관계는 프로젝트 소속이 아니다.
 *  - 다중 상위(여러 부모)도 BFS 로 모두 따라가 프로젝트 조상을 빠짐없이 찾는다.
 */
export function projectRootOfItem(state, itemId) {
  if (!state || !state.items || !itemId) return null;
  const self = state.items[itemId];
  if (!self) return null;
  if (isProjectItem(self)) return self;
  const seen = new Set([itemId]);
  const queue = getParentIds(state, itemId).slice();
  while (queue.length) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const pi = state.items[pid];
    if (!activeListItem(pi)) continue;
    if (isProjectItem(pi)) return pi;
    for (const pp of getParentIds(state, pid)) if (!seen.has(pp)) queue.push(pp);
  }
  return null;
}

export function resolveCanvasConnectionType(state, from, to, mode = 'auto') {
  if (mode !== 'auto' && EDGE_TYPES[mode]) return mode;
  const source = state.items[from];
  const target = state.items[to];
  if (source && source.type === 'task' && (!target || target.type === 'task') &&
      (isProjectOwnedItem(state, from) || isProjectItem(source))) return 'parent_child';
  return 'related';
}

export function isProjectOwnedItem(state, itemId) {
  return !!projectRootOfItem(state, itemId);
}

/** 이 항목이 프로젝트 자신이거나, parent_child 조상(임의 깊이·다중 상위)에 프로젝트가 있는가. */
export function isInProjectTree(state, itemId) {
  return !!projectRootOfItem(state, itemId);
}

/** parent_child 상위를 따라 가장 가까운 프로젝트 조상 제목을 찾는다(시간순 보기 태그·메모 소속 탭용). */
export function projectAncestorTitle(state, itemId) {
  const it = state && state.items ? state.items[itemId] : null;
  if (!it) return null;
  const selfIsProj = isProjectItem(it);
  const seen = new Set([itemId]);
  const queue = getParentIds(state, itemId).slice();
  while (queue.length) {
    const pid = queue.shift();
    if (seen.has(pid)) continue;
    seen.add(pid);
    const pi = state.items[pid];
    if (!pi) continue;
    if (isProjectItem(pi)) return pi.title;
    for (const pp of getParentIds(state, pid)) if (!seen.has(pp)) queue.push(pp);
  }
  return selfIsProj ? it.title : null;
}

/** 항목이 속한 캔버스 영역 키. 프로젝트 소속(프로젝트+하위)은 날짜와 무관하게 'projects'. */
export function canvasAreaOfItem(state, itemId, todayStr) {
  const it = state && state.items ? state.items[itemId] : null;
  if (!it) return null;
  if (isProjectOwnedItem(state, itemId)) return 'projects';
  const today = todayStr || toDateStr(new Date());
  const d = effectiveDueAt(it);
  if (!d) return 'undated';
  if (d <= today) return 'today';
  return 'upcoming';
}

function activeListItem(it) {
  return !!it && it.status !== 'archived' && it.status !== 'cancelled';
}

/**
 * 4차 — 좌측 목록과 캔버스가 공유하는 단일 분류 모델.
 *  - projects: 실제 프로젝트(category === 'project') 계층 트리(하위 작업 depth 1~4)
 *  - overdue / today / upcoming / undated: 프로젝트에 소속되지 않은 독립 작업
 *    · 프로젝트 밖 부모의 '내부 체크리스트' 항목(캔버스 노드 없음)은 부모 행 아래에만 표시한다.
 *    · 노드가 있는 독립 작업은 모두 날짜 영역에 포함한다(캔버스 노드와 1:1 일치).
 * filterRows: 배열이면 그 항목(필터 결과)만 + 프로젝트 맥락(상위)으로 구성한다.
 */
export function buildUnifiedLeftModel(state, todayStr, filterRows) {
  const today = todayStr || toDateStr(new Date());
  const filtered = Array.isArray(filterRows) ? new Set(filterRows.filter(Boolean).map((r) => (typeof r === 'string' ? r : r.id))) : null;
  const all = Object.values((state && state.items) || {});
  const active = all.filter(activeListItem);
  const hideDone = isDoneHiddenByFilter(state);
  const visible = (it) => !!it && activeListItem(it) && (!hideDone || keepVisibleByDoneFilter(state, it));
  const order = state.settings && Array.isArray(state.settings.leftOrder) ? state.settings.leftOrder : [];
  const nodeItemIds = new Set(Object.values((state && state.canvas && state.canvas.nodes) || {}).map((n) => n.itemId));
  // r32: 캔버스로 꺼낸 일반 작업 노드(canvasCard)도 할 일 목록(오늘·예정·미정·홈)에 그대로 남는다.
  //      같은 itemId 를 쓰므로 캔버스 노드와 목록이 함께 표시되고 완료·제목·날짜가 즉시 양쪽에 동기화된다.
  //      (프로젝트 소속 작업은 아래 프로젝트 트리 규칙이 그대로 처리한다)

  // ---- 프로젝트: 최상위 프로젝트부터 parent_child 계층 트리 ----
  const hasActiveProjectAncestor = (id) => {
    const seen = new Set([id]), queue = getParentIds(state, id).slice();
    while (queue.length) {
      const pid = queue.shift();
      if (seen.has(pid)) continue;
      seen.add(pid);
      const parent = state.items[pid];
      if (!activeListItem(parent)) continue;
      if (isProjectItem(parent)) return true;
      queue.push(...getParentIds(state, pid));
    }
    return false;
  };
  const projectRoots = sortByLeftOrder(active.filter((it) => isProjectItem(it) && !hasActiveProjectAncestor(it.id) && (!hideDone || keepVisibleByDoneFilter(state, it))), order);
  const projectOwned = new Set();
  const subtreeMatches = (id, seenM) => {
    if (!filtered) return true;
    if (filtered.has(id)) return true;
    if (seenM.has(id)) return false;
    seenM.add(id);
    for (const cid of getChildrenIds(state, id)) {
      if (activeListItem(state.items[cid]) && subtreeMatches(cid, seenM)) return true;
    }
    return false;
  };
  const projects = [];
  for (const p of projectRoots) {
    const children = [];
    const seenP = new Set([p.id]);
    const walk = (pid, depth) => {
      for (const cid of getChildrenIds(state, pid)) {
        if (seenP.has(cid) || projectOwned.has(cid)) continue;
        const c = state.items[cid];
        if (!visible(c)) continue;
        seenP.add(cid);
        if (!filtered || subtreeMatches(cid, new Set())) {
          projectOwned.add(cid);
          children.push({ item: c, depth: Math.min(depth, 4), context: !!filtered && !filtered.has(cid) });
          walk(cid, depth + 1);
        }
      }
    };
    walk(p.id, 1);
    if (filtered && !filtered.has(p.id) && !children.some((c) => !c.context)) continue;
    projects.push({ item: p, progress: getProjectProgress(state, p.id), children });
  }
  const projectRootIds = new Set(projects.map((p) => p.item.id));

  // ---- 독립 작업(프로젝트 미소속 — 공통 소속 판별 사용) ----
  const indep = active.filter((i) => {
    if (!visible(i)) return false;
    if (projectRootIds.has(i.id) || projectOwned.has(i.id)) return false;
    if (isProjectOwnedItem(state, i.id)) return false;
    const hasParent = getParentIds(state, i.id).length > 0;
    if (hasParent && !nodeItemIds.has(i.id)) return false; // 내부 체크리스트(부모 행 아래에 표시)
    if (filtered) return filtered.has(i.id);
    return true;
  });
  const byCreated = (a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  const cmpOrder = (a, b) => {
    const ra = leftOrderRank(order, a.id), rb = leftOrderRank(order, b.id);
    if (ra === rb) return 0;
    return ra < rb ? -1 : 1;
  };
  const overdue = indep
    .filter((i) => { const d = effectiveDueAt(i); return !!d && d < today; })
    .sort((a, b) => String(effectiveDueAt(a)).localeCompare(String(effectiveDueAt(b))) || cmpOrder(a, b) || byCreated(a, b));
  const todayList = sortByLeftOrder(
    indep.filter((i) => effectiveDueAt(i) === today).sort(byCreated),
    order
  );
  const upcoming = indep
    .filter((i) => { const d = effectiveDueAt(i); return !!d && d > today; })
    .sort((a, b) => String(effectiveDueAt(a)).localeCompare(String(effectiveDueAt(b))) || cmpOrder(a, b) || byCreated(a, b));
  const undated = sortByLeftOrder(
    indep.filter((i) => !effectiveDueAt(i)).sort(byCreated),
    order
  );
  return { projects, overdue, today: todayList, upcoming, undated };
}

// 지난 미완료는 오늘의 하위 그룹으로 유지한다. 원래 날짜는 변경하지 않는다.
export function canvasAreaItems(model, key) {
  if (key === 'today') return (model.today || []).concat(model.overdue || []);
  return model[key] || [];
}

/** 캔버스 영역별 작업 개수·표시 여부(좌측 모델과 동일 집계 — 중복 집계 없음). */
export function canvasAreaCounts(state, todayStr, filterRows) {
  const m = buildUnifiedLeftModel(state, todayStr, filterRows);
  return {
    projects: m.projects.length,
    overdue: m.overdue.length,
    today: canvasAreaItems(m, 'today').length,
    upcoming: m.upcoming.length,
    undated: m.undated.length,
  };
}

/**
 * 캔버스 영역 제목(헤더) 위치·너비 계산 — 실제 노드 좌표에서 결정적으로 파생한다.
 * (영역 제목을 드래그하면 소속 노드가 함께 움직이므로 헤더도 자연스럽게 따라간다.)
 * opts: { sizes, stickySizes, hiddenIds:Set, today, filterRows }
 */
export function computeAreaGeometry(state, opts) {
  const o = opts || {};
  const today = o.today || toDateStr(new Date());
  const L = Object.assign({}, LAYOUT, o.layout || {});
  const sizes = o.sizes || {};
  const stickySizes = o.stickySizes || {};
  const hiddenIds = o.hiddenIds ? new Set(o.hiddenIds) : null;
  const nodes = Object.values((state && state.canvas && state.canvas.nodes) || {});
  const stickies = Object.values((state && state.stickies) || {});
  const model = buildUnifiedLeftModel(state, today, o.filterRows);
  const saved = (state && state.canvas && state.canvas.areas && state.canvas.areas.positions) || {};
  const sizeOf = (n) => ({ w: Math.max(1, Number(sizes[n.id] && sizes[n.id].w) || L.nodeW), h: Math.max(1, Number(sizes[n.id] && sizes[n.id].h) || L.nodeH) });
  const visibleNodes = nodes.filter((n) => {
    const it = state.items[n.itemId];
    if (!activeListItem(it)) return false;
    if (hiddenIds && hiddenIds.has(n.id)) return false;
    return true;
  });
  const boundsOf = (n) => {
    const s = sizeOf(n);
    let minX = n.x, minY = n.y, maxX = n.x + s.w, maxY = n.y + s.h;
    for (const st of stickies) {
      if (st.attachedNodeId !== n.id) continue;
      const ss = stickySizes[st.id] || { w: st.w, h: st.h };
      minX = Math.min(minX, st.x); minY = Math.min(minY, st.y);
      maxX = Math.max(maxX, st.x + ss.w); maxY = Math.max(maxY, st.y + ss.h);
    }
    return { minX, minY, maxX, maxY };
  };
  const projectNodes = visibleNodes.filter((n) => canvasAreaOfItem(state, n.itemId, today) === 'projects');
  const independentIds = nodes.filter((n) => activeListItem(state.items[n.itemId]) && canvasAreaOfItem(state, n.itemId, today) !== 'projects').map((n) => n.id);
  const plan = computeAutoLayout(state, Object.assign({}, L, { sizes, stickySizes, today, onlyNodeIds: independentIds }));
  const counts = Object.fromEntries(CANVAS_AREA_ORDER.map((k) => [k, canvasAreaItems(model, k).length]));
  const collapsed = (state.canvas.areas && state.canvas.areas.collapsed) || {};
  const minY = projectNodes.length ? Math.min(...projectNodes.map((n) => boundsOf(n).minY)) : L.originY + L.headH + L.headGap;
  const minX = projectNodes.length ? Math.min(...projectNodes.map((n) => boundsOf(n).minX)) : L.originX;
  const areas = {
    projects: { key: 'projects', label: CANVAS_AREA_LABEL.projects, x: minX, y: minY - L.headH - L.headGap, w: L.nodeW, count: model.projects.length, show: true, collapsed: !!collapsed.projects }
  };
  for (const cat of CANVAS_AREA_ORDER) {
    const a = plan.areas[cat];
    areas[cat] = Object.assign({}, a, {key: cat, label: CANVAS_AREA_LABEL[cat], count: counts[cat], collapsed: !!collapsed[cat]});
  }
  return { areas, indepTop: plan.indepTop, colW: L.indepW, colGap: L.colGap, counts, model };
}

/**
 * 자동 정렬 (4차 — 프로젝트 상단 계층 + 하단 독립 작업 4영역)
 *  1) 프로젝트(저장된 category === 'project' 노드)를 좌→우 계층 트리로 배치하고 세로로 쌓는다.
 *     · 프로젝트 간 240px+, 부모·자식 가로 160px+, 같은 부모 형제 세로 80px+ (실제 카드/첨부 외곽 기준)
 *  2) 모든 프로젝트 영역의 실제 하단을 계산한 뒤 80px+ 여백을 두고
 *     독립 작업을 [기한 초과 → 오늘 → 예정 → 미정] 가로 4칸(간격 40px)에 세로로 쌓는다(노드 간 14px).
 *     · 기한 초과 작업이 없으면 그 영역은 숨긴다.
 *     · 같은 영역 노드는 동일한 열 너비로 통일한다.
 *  - 잠긴 노드는 이동하지 않고 장애물로 회피, 접힌 노드의 숨은 하위는 배치 제외, 부착 포스트잇은 상대 위치 유지.
 *  - onlyNodeIds: 해당 노드만 이동(선택 정렬·영역 재정렬용), 나머지는 고정 장애물.
 *  - 결정적: 반복 실행해도 같은 좌표.
 * opts: { sizes, stickySizes, onlyNodeIds, today, ...LAYOUT }
 * 반환: { moved: {nodeId:{x,y}}, skipped: [nodeId], columns, areas, areaColumns }
 */
export function computeAutoLayout(state, layout) {
  const L = Object.assign({}, LAYOUT, layout || {});
  const nodes = Object.values((state && state.canvas && state.canvas.nodes) || {});
  const stickies = Object.values((state && state.stickies) || {});
  const sizes = L.sizes || {};
  const stickySizes = L.stickySizes || {};
  const only = L.onlyNodeIds ? new Set(Array.isArray(L.onlyNodeIds) ? L.onlyNodeIds : Array.from(L.onlyNodeIds)) : null;
  const today = L.today || toDateStr(new Date());
  const size = (n) => ({ w: Math.max(1, Number(sizes[n.id] && sizes[n.id].w) || L.nodeW), h: Math.max(1, Number(sizes[n.id] && sizes[n.id].h) || L.nodeH) });
  const stickSize = (st) => {
    const sz = stickySizes[st.id];
    return { w: Math.max(1, Number(sz && sz.w) || st.w || STICKY_DEFAULT_SIZE.w), h: Math.max(1, Number(sz && sz.h) || st.h || STICKY_DEFAULT_SIZE.h) };
  };
  const byItem = new Map(nodes.filter((n) => state.items[n.itemId]).map((n) => [n.itemId, n]));

  // ---- 1) 접힌 노드: 숨겨진 하위 노드는 배치에서 제외 ----
  const parentItemLists = new Map();
  for (const e of state.edges || []) {
    if (e.type !== 'parent_child') continue;
    if (!state.items[e.from] || !state.items[e.to]) continue;
    if (!parentItemLists.has(e.to)) parentItemLists.set(e.to, []);
    parentItemLists.get(e.to).push(e.from);
  }
  const collapsedItems = new Set(nodes.filter((n) => n.collapsed).map((n) => n.itemId));
  const hiddenByCollapse = (itemId) => {
    let queue = (parentItemLists.get(itemId) || []).slice();
    const seen = new Set([itemId]);
    while (queue.length) {
      const p = queue.shift();
      if (seen.has(p)) continue;
      seen.add(p);
      if (collapsedItems.has(p)) return true;
      queue = queue.concat(parentItemLists.get(p) || []);
    }
    return false;
  };
  const activeNodes = nodes.filter((n) => {
    const it = state.items[n.itemId];
    if (!it) return false;
    if (it.status === 'archived' || it.status === 'cancelled') return false;
    return !hiddenByCollapse(n.itemId);
  });
  const activeSet = new Set(activeNodes.map((n) => n.id));

  // 부착 포스트잇(부모 기준 상대 좌표) / 독립 포스트잇(장애물)
  const attachedByNode = new Map();
  const independentStickyRects = [];
  for (const st of stickies) {
    const sz = stickSize(st);
    if (st.attachedNodeId && activeSet.has(st.attachedNodeId)) {
      const p = state.canvas.nodes[st.attachedNodeId];
      if (!p) continue;
      let rx = Number.isFinite(st.relX) ? st.relX : st.x - p.x;
      let ry = Number.isFinite(st.relY) ? st.relY : st.y - p.y;
      if (!Number.isFinite(rx)) rx = 0;
      if (!Number.isFinite(ry)) ry = 0;
      if (!attachedByNode.has(st.attachedNodeId)) attachedByNode.set(st.attachedNodeId, []);
      attachedByNode.get(st.attachedNodeId).push({ id: st.id, rx: Math.round(rx), ry: Math.round(ry), w: sz.w, h: sz.h });
    } else if (!st.attachedNodeId) {
      independentStickyRects.push({ id: st.id, x: st.x, y: st.y, w: sz.w, h: sz.h, sticky: true, locked: st.locked === true });
    }
  }
  // ---- r17 P0.2: 소속 포스트잇은 부모 바로 아래 → 오른쪽 → 위 → 왼쪽의 가까운 빈 자리로(멀리 떨어진 메모만) ----
  const attachedMoved = {};
  {
    const PAD = 16;
    const SGAP = 8;
    for (const [nodeId, list] of Array.from(attachedByNode.entries())) {
      const pn = state.canvas.nodes[nodeId];
      if (!pn) continue;
      const ps = size(pn);
      const kept = [];
      const far = [];
      for (const a of list) {
        if (a.locked) { kept.push({ x: a.rx, y: a.ry, w: a.w, h: a.h }); continue; }
        const best = Math.max(a.rx - ps.w, -(a.rx + a.w), a.ry - ps.h, -(a.ry + a.h));
        if (best <= 48 && best >= -4) kept.push({ x: a.rx, y: a.ry, w: a.w, h: a.h });
        else far.push(a);
      }
      if (!far.length) continue;
      const parentRect = { x: -8, y: -8, w: ps.w + 16, h: ps.h + 16 };
      const hit = (x, y, w, h) => {
        const r = { x: x - SGAP, y: y - SGAP, w: w + SGAP * 2, h: h + SGAP * 2 };
        const ov = (o) => r.x < o.x + o.w && r.x + r.w > o.x && r.y < o.y + o.h && r.y + r.h > o.y;
        if (ov(parentRect)) return true;
        for (const o of kept) if (ov(o)) return true;
        return false;
      };
      for (const a of far) {
        let placed = null;
        const cands = [];
        // 아래 줄(부모 왼쪽 기준 가로), 오른쪽 열, 위 줄, 왼쪽 열 — 각각 0..3 단계 밀기
        for (let k = 0; k < 4 && !placed; k += 1) {
          for (let s2 = 0; s2 < 4 && !placed; s2 += 1) {
            const cUnder = { x: 0, y: ps.h + PAD };
            const cRight = { x: ps.w + PAD, y: 0 };
            const cAbove = { x: 0, y: -(a.h + PAD) };
            const cLeft = { x: -(a.w + PAD), y: 0 };
            const pool = [cUnder, cRight, cAbove, cLeft];
            const c = pool[k];
            const cx = c.x + (k === 1 || k === 3 ? 0 : s2 * 24);
            const cy = c.y + (k === 1 || k === 3 ? s2 * (a.h + SGAP) : 0) + (k === 0 || k === 2 ? 0 : 0);
            cands.push({ x: cx, y: cy });
          }
        }
        for (const c of cands) {
          if (!hit(c.x, c.y, a.w, a.h)) { placed = { x: Math.round(c.x), y: Math.round(c.y) }; break; }
        }
        if (!placed) placed = { x: 0, y: ps.h + PAD };
        const rxOld = a.rx, ryOld = a.ry;
        a.rx = placed.x; a.ry = placed.y;
        kept.push({ x: placed.x, y: placed.y, w: a.w, h: a.h });
        if (rxOld !== a.rx || ryOld !== a.ry) attachedMoved[a.id] = { rx: a.rx, ry: a.ry };
      }
    }
  }
  const attachedFor = (n) => attachedByNode.get(n.id) || [];
  function footprint(n, x, y) {
    const s = size(n);
    const out = [{ x, y, w: s.w, h: s.h, id: n.id }];
    for (const a of attachedFor(n)) out.push({ x: x + a.rx, y: y + a.ry, w: a.w, h: a.h, id: a.id, stickyOf: n.id });
    return out;
  }
  const topExtOf = (n) => { let t = 0; for (const a of attachedFor(n)) if (a.ry < 0) t = Math.max(t, -a.ry); return t; };
  const bottomExtOf = (n) => { let b = size(n).h; for (const a of attachedFor(n)) b = Math.max(b, a.ry + a.h); return b; };
  const leftExtOf = (n) => { let l = 0; for (const a of attachedFor(n)) if (a.rx < 0) l = Math.max(l, -a.rx); return l; };
  const rightExtOf = (n) => { let r = size(n).w; for (const a of attachedFor(n)) r = Math.max(r, a.rx + a.w); return r; };

  // ---- 2) 소속 파악(공통 판별) + 계층 트리(parent_child) ----
  const parent = new Map();
  const children = new Map(activeNodes.map((n) => [n.id, []]));
  for (const e of state.edges || []) {
    if (e.type !== 'parent_child') continue;
    const p = byItem.get(e.from);
    const c = byItem.get(e.to);
    if (!p || !c || p === c) continue;
    if (!activeSet.has(p.id) || !activeSet.has(c.id)) continue;
    if (parent.has(c.id)) continue;
    parent.set(c.id, p.id);
    children.get(p.id).push(c);
  }
  const isProjectNode = (n) => isProjectItem(state.items && state.items[n.itemId]);
  const hasProjectAncestor = (n) => {
    let cur = parent.get(n.id);
    const seen = new Set([n.id]);
    while (cur) {
      if (seen.has(cur)) break;
      seen.add(cur);
      const pn = state.canvas.nodes[cur];
      if (pn && isProjectNode(pn)) return true;
      cur = parent.get(cur);
    }
    return false;
  };
  const projectAreaNodes = activeNodes.filter((n) => canvasAreaOfItem(state, n.itemId, today) === 'projects');
  const projectRootNodes = projectAreaNodes
    .filter((n) => isProjectNode(n) && !hasProjectAncestor(n))
    .sort((a, b) => (a.y - b.y) || (a.x - b.x) || String(a.id).localeCompare(String(b.id)));

  const groups = [];
  const groupNodeIds = new Set();
  for (const root of projectRootNodes) {
    const list = [];
    const seenG = new Set();
    (function collect(n) {
      if (seenG.has(n.id) || groupNodeIds.has(n.id)) return;
      seenG.add(n.id);
      list.push(n);
      for (const c of children.get(n.id) || []) collect(c);
    })(root);
    if (!list.length) continue;
    groups.push({ root, nodes: list });
    for (const n of list) groupNodeIds.add(n.id);
  }
  // 프로젝트 루트 노드가 캔버스에 없는 경우에도 프로젝트 소속 노드는 하단 영역이 아니라 프로젝트 영역 그룹으로 배치한다
  // (공통 소속 판별이 'projects' 라면 절대 미정/오늘/예정/기한 초과 열로 보내지 않는다)
  for (const n of projectAreaNodes) {
    if (groupNodeIds.has(n.id)) continue;
    const root = n;
    const list = [];
    const seenG = new Set();
    (function collect(x) {
      if (seenG.has(x.id) || groupNodeIds.has(x.id)) return;
      seenG.add(x.id);
      list.push(x);
      for (const c of children.get(x.id) || []) collect(c);
    })(root);
    if (!list.length) continue;
    groups.push({ root, nodes: list });
    for (const x of list) groupNodeIds.add(x.id);
  }

  const isMovable = (n) => activeSet.has(n.id) && !n.locked && (!only || only.has(n.id));
  const skipped = nodes.filter((n) => !isMovable(n)).map((n) => n.id);
  const obstacles = [];
  for (const n of nodes) {
    if (!activeSet.has(n.id) || isMovable(n)) continue;
    for (const r of footprint(n, n.x, n.y)) obstacles.push(Object.assign(r, { fixed: true }));
  }
  for (const r of independentStickyRects) obstacles.push(Object.assign({}, r, { fixed: true }));
  // r12 커스텀 워크스페이스: 자유 위젯·잠긴 요소 등 추가 장애물(실제 크기 사각형)
  if (Array.isArray(L.extraObstacles)) {
    for (const r of L.extraObstacles) {
      if (!r) continue;
      obstacles.push({ id: r.id || 'obstacle', x: r.x, y: r.y, w: r.w, h: r.h, fixed: true });
    }
  }
  const moved = {};
  const placedRects = [];
  const projectRects = [];
  let flowBottom = null;
  let maxProjectRight = L.originX;
  let maxDepth = 0;
  let hasProjectArea = false;

  const hitGap = (r, o, g) => r.x < o.x + o.w + g && r.x + r.w + g > o.x && r.y < o.y + o.h + g && r.y + r.h + g > o.y;

  // 그룹 내부 로컬 좌표(좌→우 열 + tidy tree 세로)
  function layoutGroupLocal(group) {
    const groupSet = new Set(group.nodes.map((n) => n.id));
    const levels = new Map();
    const visiting = new Set();
    function depthOf(n) {
      if (levels.has(n.id)) return levels.get(n.id);
      if (visiting.has(n.id)) return 0;
      visiting.add(n.id);
      const p = parent.get(n.id);
      const d = p && groupSet.has(p) ? depthOf(state.canvas.nodes[p]) + 1 : 0;
      visiting.delete(n.id);
      levels.set(n.id, d);
      return d;
    }
    for (const n of group.nodes) depthOf(n);
    const colLeftExt = [];
    const colRightExt = [];
    let maxD = 0;
    for (const n of group.nodes) {
      const d = levels.get(n.id) || 0;
      colLeftExt[d] = Math.max(colLeftExt[d] || 0, leftExtOf(n));
      colRightExt[d] = Math.max(colRightExt[d] || 0, rightExtOf(n));
      maxD = Math.max(maxD, d);
    }
    const colX = [0];
    for (let d = 1; d <= maxD; d += 1) {
      const prevW = (colRightExt[d - 1] || 0) + (colLeftExt[d - 1] || 0);
      colX[d] = colX[d - 1] + prevW + Math.max(64, L.gapX);
    }
    const local = new Map();
    const placeState = new Map();
    let rowY = 0;
    function place(n) {
      if (local.has(n.id)) return local.get(n.id);
      if (placeState.get(n.id) === 1) return { x: 0, y: rowY };
      placeState.set(n.id, 1);
      const kids = (children.get(n.id) || []).filter((c) => groupSet.has(c.id) && placeState.get(c.id) !== 1);
      let y;
      if (kids.length) {
        const placed = kids.map((c) => place(c));
        const centers = kids.map((c, i) => placed[i].y + size(c).h / 2);
        const avgCenter = centers.reduce((a, b) => a + b, 0) / centers.length;
        y = avgCenter - size(n).h / 2;
      } else {
        y = rowY + topExtOf(n);
        rowY += topExtOf(n) + bottomExtOf(n) + Math.max(24, L.gapY);
      }
      const d = levels.get(n.id) || 0;
      const pos = { x: colX[d] + (colLeftExt[d] || 0), y: Math.round(y) };
      local.set(n.id, pos);
      placeState.set(n.id, 2);
      return pos;
    }
    place(group.root);
    for (const n of group.nodes) place(n);
    let minLocalY = Infinity;
    for (const p of local.values()) minLocalY = Math.min(minLocalY, p.y);
    if (minLocalY < 0 && Number.isFinite(minLocalY)) for (const p of local.values()) p.y -= minLocalY;

    const descOf = (id) => {
      const out = [];
      const stack = (children.get(id) || []).filter((c) => groupSet.has(c.id)).slice();
      const seenD = new Set([id]);
      while (stack.length) {
        const c = stack.pop();
        if (seenD.has(c.id)) continue;
        seenD.add(c.id);
        out.push(c);
        for (const k of children.get(c.id) || []) if (groupSet.has(k.id)) stack.push(k);
      }
      return out;
    };
    const shiftSubtree = (n, delta) => {
      if (!delta) return;
      const p0 = local.get(n.id);
      if (p0) p0.y += delta;
      for (const d of descOf(n.id)) {
        const pd = local.get(d.id);
        if (pd) pd.y += delta;
      }
    };
    for (let pass = 0; pass < 16; pass += 1) {
      let changed = false;
      for (let d = 0; d <= maxD; d += 1) {
        const col = group.nodes.filter((n) => (levels.get(n.id) || 0) === d).sort((a, b) => local.get(a.id).y - local.get(b.id).y || String(a.id).localeCompare(String(b.id)));
        for (let i = 1; i < col.length; i += 1) {
          const na = col[i - 1], nb = col[i];
          const pa = local.get(na.id), pb = local.get(nb.id);
          const fa = footprint(na, pa.x, pa.y), fb = footprint(nb, pb.x, pb.y);
          let need = 0;
          for (const ra of fa) for (const rb of fb) if (hitGap(ra, rb, Math.max(24, L.gapY))) need = Math.max(need, ra.y + ra.h + Math.max(24, L.gapY) - rb.y);
          if (need > 0) { shiftSubtree(nb, Math.round(need)); changed = true; }
        }
      }
      if (!changed) break;
    }
    return { local, levels, maxD };
  }

  // ---- 3) 프로젝트 그룹 배치 (상단 자유 배치 · 세로로 쌓기 · 부착 메모 포함 외곽) ----
  const isAnchoredGroup = (g) => g.nodes.some((n) => n.locked) || (!!only && g.nodes.some(isMovable));
  const projectGroups = groups.slice().sort((a, b) => {
    const aa = isAnchoredGroup(a) ? 0 : 1, ab = isAnchoredGroup(b) ? 0 : 1;
    if (aa !== ab) return aa - ab;
    return (a.root.y - b.root.y) || (a.root.x - b.root.x) || String(a.root.id).localeCompare(String(b.root.id));
  });

  for (const group of projectGroups) {
    hasProjectArea = true;
    const movableNodes = group.nodes.filter(isMovable);
    const lockedNodes = group.nodes.filter((n) => n.locked);
    const fixedNodes = group.nodes.filter((n) => !isMovable(n));
    for (const n of fixedNodes) for (const r of footprint(n, n.x, n.y)) projectRects.push(r);
    if (!movableNodes.length) {
      for (const n of fixedNodes) for (const r of footprint(n, n.x, n.y)) {
        placedRects.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: r.id });
        flowBottom = flowBottom == null ? r.y + r.h : Math.max(flowBottom, r.y + r.h);
        maxProjectRight = Math.max(maxProjectRight, r.x + r.w);
      }
      continue;
    }
    const { local, maxD } = layoutGroupLocal(group);
    maxDepth = Math.max(maxDepth, maxD);
    const fixedRects = [];
    for (const n of fixedNodes) for (const r of footprint(n, n.x, n.y)) fixedRects.push(Object.assign({}, r, { own: true }));
    const movableRectsAt = (dx, dy) => {
      const out = [];
      for (const n of movableNodes) {
        const p = local.get(n.id);
        for (const r of footprint(n, p.x + dx, p.y + dy)) out.push(r);
      }
      return out;
    };
    let anchor = null;
    if (lockedNodes.length) anchor = lockedNodes.slice().sort((a, b) => a.y - b.y || a.x - b.x || String(a.id).localeCompare(String(b.id)))[0];
    else if (fixedNodes.length) anchor = fixedNodes.find((n) => n.id === group.root.id) || fixedNodes[0];

    let dx, dy;
    if (anchor) {
      const loc = local.get(anchor.id);
      dx = anchor.x - loc.x;
      dy = anchor.y - loc.y;
      for (const n of movableNodes) {
        const p = local.get(n.id);
        for (let tries = 0; tries < 60; tries += 1) {
          const rects = footprint(n, p.x + dx, p.y + dy);
          let low = 0;
          for (const r of rects) {
            for (const o of obstacles) { if (hitGap(r, o, Math.max(L.gapY, 24))) low = Math.max(low, o.y + o.h + Math.max(L.gapY, 24) - r.y); }
            for (const o of fixedRects) { if (o.id === n.id) continue; if (hitGap(r, o, Math.max(L.gapY, 24))) low = Math.max(low, o.y + o.h + Math.max(L.gapY, 24) - r.y); }
          }
          if (low <= 0) break;
          p.y += Math.round(low);
        }
      }
    } else {
      dx = L.originX;
      // r17 P0.2: 프로젝트 그룹끼리는 구별되되 과하지 않은 간격(120px)으로 쌓는다
      const groupGap = Math.max(L.projectGap, 120);
      dy = flowBottom == null ? L.originY + L.headH + L.headGap : flowBottom + groupGap;
      for (let tries = 0; tries < nodes.length * 4 + 16; tries += 1) {
        const rects = movableRectsAt(dx, dy);
        let low = 0;
        // 이전 프로젝트 그룹과는 240px 이상
        for (const r of rects) for (const o of placedRects) if (hitGap(r, o, groupGap)) low = Math.max(low, o.y + o.h + groupGap - r.y);
        // 고정 장애물(잠금 노드·독립 포스트잇)과는 80px 여유
        for (const r of rects) for (const o of obstacles) if (hitGap(r, o, Math.max(L.gapY, 24))) low = Math.max(low, o.y + o.h + Math.max(L.gapY, 24) - r.y);
        if (low <= 0) break;
        dy += Math.round(low);
      }
    }
    for (const n of movableNodes) {
      const p = local.get(n.id);
      const x = Math.round(p.x + dx);
      const y = Math.round(p.y + dy);
      moved[n.id] = { x, y };
      for (const r of footprint(n, x, y)) {
        placedRects.push(r);
        projectRects.push(r);
      }
    }
    for (const r of fixedRects) { placedRects.push({ x: r.x, y: r.y, w: r.w, h: r.h, id: r.id }); projectRects.push(r); }
    for (const r of projectRects) {
      flowBottom = flowBottom == null ? r.y + r.h : Math.max(flowBottom, r.y + r.h);
      maxProjectRight = Math.max(maxProjectRight, r.x + r.w);
    }
  }
  // 잠금/고정 프로젝트 노드만 있는 경우에도 프로젝트 영역으로 인식
  if (!hasProjectArea && projectAreaNodes.length) {
    for (const n of projectAreaNodes) for (const r of footprint(n, n.x, n.y)) {
      flowBottom = flowBottom == null ? r.y + r.h : Math.max(flowBottom, r.y + r.h);
      maxProjectRight = Math.max(maxProjectRight, r.x + r.w);
      placedRects.push(r);
    }
    hasProjectArea = true;
  }

  // ---- 4) 하단 독립 작업 영역: 프로젝트 최하단 + 120px (프로젝트 없으면 빈 상단 공간 없이 시작) ----
  const indepTop = flowBottom != null ? Math.round(flowBottom + L.areaGap) : Math.round(L.originY + L.headH + (L.emptyProjGap || 24));
  const firstNodeY = indepTop + L.headH + L.headGap;
  const model = buildUnifiedLeftModel(state, today);
  const cats = CANVAS_AREA_ORDER;
  // 하단 영역에는 '프로젝트 소속이 아닌' 노드만 들어간다 (공통 소속 판별).
  const indepNodes = L.skipIndependent ? [] : activeNodes.filter((n) => !groupNodeIds.has(n.id) && canvasAreaOfItem(state, n.itemId, today) !== 'projects');
  const catOfNode = (n) => {
    const a = canvasAreaOfItem(state, n.itemId, today);
    return a === 'projects' ? 'undated' : a || 'undated';
  };
  let colW = L.indepW;
  for (const n of indepNodes) colW = Math.max(colW, size(n).w);
  // 카테고리별 순서(좌측 모델 = 캔버스 공통 순서)
  const orderByCat = {};
  for (const cat of CANVAS_AREA_ORDER) {
    const list = canvasAreaItems(model, cat);
    const idx = new Map(list.map((it, i) => [it.id, i]));
    orderByCat[cat] = idx;
  }
  const blockPad = 16;
  let cursorX = L.originX;
  const areaColumns = {};
  for (const cat of cats) {
    const catNodes = indepNodes
      .filter((n) => catOfNode(n) === cat)
      .sort((a, b) => {
        const ia = orderByCat[cat].has(a.itemId) ? orderByCat[cat].get(a.itemId) : 99999;
        const ib = orderByCat[cat].has(b.itemId) ? orderByCat[cat].get(b.itemId) : 99999;
        if (ia !== ib) return ia - ib;
        return (a.y - b.y) || (a.x - b.x) || String(a.id).localeCompare(String(b.id));
      });
    let leftExt = 0, rightExt = colW;
    for (const n of catNodes) {
      leftExt = Math.max(leftExt, leftExtOf(n));
      rightExt = Math.max(rightExt, rightExtOf(n));
    }
    const colX = cursorX + blockPad + leftExt;
    const inCol = [];
    let yCur = firstNodeY;
    let previousY = null;
    for (const n of catNodes) {
      if (!isMovable(n)) continue;
      const topExt = topExtOf(n);
      const bottomExt = bottomExtOf(n);
      if (cat === 'today' && effectiveDueAt(state.items[n.itemId]) < today && previousY == null) { previousY = yCur; yCur += 30; }
      const x = colX;
      let y = yCur + topExt;
      const others = obstacles.concat(placedRects);
      for (let tries = 0; tries < nodes.length * 4 + 24; tries += 1) {
        const rects = footprint(n, x, y);
        let low = 0;
        for (const r of rects) for (const o of others) if (hitGap(r, o, Math.max(L.rowGap, 12))) low = Math.max(low, o.y + o.h + Math.max(L.rowGap, 12) - r.y);
        if (low <= 0) break;
        y += Math.round(low);
      }
      moved[n.id] = { x: Math.round(x), y: Math.round(y) };
      const rects = footprint(n, x, y);
      for (const r of rects) placedRects.push(r);
      inCol.push(n.id);
      yCur = y + bottomExt + L.rowGap;
    }
    const blockW = blockPad * 2 + leftExt + Math.max(colW, rightExt);
    const blockH = Math.max(L.headH + L.headGap + 56, yCur - indepTop - L.rowGap + blockPad);
    areaColumns[cat] = { x: Math.round(cursorX), y: Math.round(indepTop), w: Math.round(blockW), h: Math.round(blockH), previousY, nodeIds: inCol };
    cursorX += blockW + L.colGap;
  }

  // ---- 4-b) r17 P0.2 독립 포스트잇: 프로젝트 주변의 빈 공간 우선 배치(하단 일괄 나열 금지) ----
  //  시도 순서: ① 프로젝트 오른쪽 여백 ② 전체 콘텐츠 오른쪽 ③ 왼쪽 여백 ④ 프로젝트 아래(마지막 수단)
  //  각 구역은 24px 격자로 훑어 겹치지 않는 가장 가까운 자리를 잡는다(카드 실제 크기 반영 · 잠긴 포스트잇 유지).
  const movedStickies = {};
  const freeStickies = independentStickyRects.filter((r) => !r.locked);
  if (freeStickies.length) {
    const STICKY_GAP = 16;
    const lockedStickies = independentStickyRects.filter((r) => r.locked);
    const contentRects = placedRects.concat(projectRects);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const r of contentRects) {
      minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
      maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
    }
    let projRight = L.originX, projMinY = L.originY, projMaxY = L.originY;
    for (const r of projectRects) {
      projRight = Math.max(projRight, r.x + r.w);
      projMinY = Math.min(projMinY, r.y);
      projMaxY = Math.max(projMaxY, r.y + r.h);
    }
    if (!contentRects.length) { minX = L.originX; minY = L.originY; maxX = L.originX; maxY = L.originY; projRight = L.originX; projMinY = L.originY; projMaxY = L.originY; }
    const fixedRects = obstacles.concat(lockedStickies);
    const stickyPlaced = [];
    const collides = (x, y, w, h) => {
      const r = { x, y, w, h };
      for (const o of placedRects) if (hitGap(r, o, STICKY_GAP)) return true;
      for (const o of fixedRects) if (hitGap(r, o, STICKY_GAP)) return true;
      for (const o of stickyPlaced) if (hitGap(r, o, STICKY_GAP)) return true;
      return false;
    };
    const scanStrip = (w, h, x0, y0, x1, y1, stepX, stepY) => {
      for (let x = x0; stepX > 0 ? x <= x1 : x >= x1; x += stepX) {
        for (let y = y0; y <= y1; y += stepY) {
          if (!collides(x, y, w, h)) return { x, y };
        }
      }
      return null;
    };
    const findStickySpot = (w, h) => {
      const STEP = 24;
      // ① 프로젝트 오른쪽 여백(프로젝트 영역 높이 안) — 부모/프로젝트와 가까운 자리 우선
      let p = scanStrip(w, h, Math.round(projRight + 32), Math.round(projMinY), Math.round(projRight + 32 + w + 320), Math.round(Math.max(projMaxY, projMinY + 80)), STEP, STEP);
      if (p) return p;
      // ② 전체 콘텐츠 오른쪽
      p = scanStrip(w, h, Math.round(maxX + 32), Math.round(minY), Math.round(maxX + 32 + w + 320), Math.round(maxY), STEP, STEP);
      if (p) return p;
      // ③ 왼쪽 여백(음수 좌표 허용 — 화면 밖으로 밀지 않기 위해 originX 보다 왼쪽은 최대 320px 까지만)
      p = scanStrip(w, h, Math.round(minX - 32 - w), Math.round(minY), Math.max(L.originX - 320, Math.round(minX - 32 - w - 320)), Math.round(maxY), -STEP, STEP);
      if (p) return p;
      // ④ 마지막 수단: 콘텐츠 아래 줄 맞춤(가로로 길게 나열하지 않고 4열 내외로 접는다)
      const rowLimit = Math.round(maxX + 480);
      for (let y = Math.round(maxY + 32); y < Math.round(maxY + 32 + h * 12 + 600); y += STEP) {
        for (let x = Math.round(minX); x <= rowLimit; x += STEP) {
          if (!collides(x, y, w, h)) return { x, y };
        }
      }
      return { x: Math.round(maxX + 32), y: Math.round(maxY + 32) };
    };
    freeStickies.sort((a, b) => (a.y - b.y) || (a.x - b.x) || String(a.id).localeCompare(String(b.id)));
    for (const st of freeStickies) {
      const spot = findStickySpot(st.w, st.h);
      const sx = Math.round(spot.x), sy = Math.round(spot.y);
      if (Math.abs(st.x - sx) > 1 || Math.abs(st.y - sy) > 1) movedStickies[st.id] = { x: sx, y: sy };
      stickyPlaced.push({ x: sx, y: sy, w: st.w, h: st.h });
      placedRects.push({ x: sx, y: sy, w: st.w, h: st.h, id: st.id });
    }
  }

  // ---- 5) 영역 헤더 위치(저장용) ----
  const areas = {
    projects: { x: L.originX, y: L.originY, w: Math.max(L.nodeW, maxProjectRight - L.originX, 0), count: model.projects.length, show: true },
  };
  for (const cat of CANVAS_AREA_ORDER) {
    areas[cat] = Object.assign({}, areaColumns[cat], { count: canvasAreaItems(model, cat).length, show: true });
  }

  return { moved, movedStickies, attachedMoved, skipped, columns: maxDepth + 1, areas, areaColumns, indepTop };
}

/**
 * r37: 제자리 내부 정렬 v2 — 프로젝트 클러스터 단위 정렬.
 *  1) 각 프로젝트 클러스터(루트 + 하위·손자 노드 + 연결된 포스트잇)를 루트 위치 기준으로
 *     내부 정렬한다: 하위 노드는 오른쪽 열(깊이별), 연결 포스트잇은 부모 노드 오른쪽 전용 열에
 *     실제 렌더 크기(w·h)로 쌓고, 잠금 요소·장애물을 피해 아래로 최소 밀기(겹침 0).
 *  2) 클러스터 내부 정리가 끝나면 클러스터(및 독립 노드·독립 포스트잇)의 바운딩 박스를 구해
 *     서로 겹치는 클러스터는 통째로 최소 이동량만큼 밀어낸다(다른 프로젝트 사이에 끼어들지 않게).
 *  - 부모·자식(parent_child) 관계만 사용한다. related 연결선은 건드리지 않는다.
 *  - opts: { sizes, stickySizes, today, gapX, gapY }
 *  - 반환: { moved: { nodeId: {x,y} }, movedStickies: { stickyId: {x,y} }, skipped, roots, shiftedRoots, clusters }
 */
export function computeInPlaceLayout(state, layout) {
  const L = Object.assign({}, LAYOUT, layout || {});
  const nodes = Object.values((state && state.canvas && state.canvas.nodes) || {});
  const sizes = L.sizes || {};
  const stickySizes = L.stickySizes || {};
  const size = (n) => ({ w: Math.max(1, Number(sizes[n.id] && sizes[n.id].w) || L.nodeW), h: Math.max(1, Number(sizes[n.id] && sizes[n.id].h) || L.nodeH) });
  const stickySize = (st) => {
    const ss = stickySizes[st.id];
    const w = Math.max(1, Number(ss && ss.w) || Number(st.w) || 240);
    const h = Math.max(1, Number(ss && ss.h) || Number(st.collapsed ? 48 : st.h) || 180);
    return { w, h };
  };
  const byItem = new Map(nodes.filter((n) => state.items && state.items[n.itemId]).map((n) => [n.itemId, n]));
  const GAP_X = Math.max(48, Number(L.gapX) || 72);
  const GAP_Y = Math.max(16, Number(L.gapY) || 28);
  const STICKY_GAP = 40;
  const CLUSTER_GAP = Math.max(16, GAP_Y);
  const alive = (n) => { const it = state.items && state.items[n.itemId]; return !!it && it.status !== 'archived' && it.status !== 'cancelled'; };
  const parentOf = new Map();
  const kidsOf = new Map();
  for (const e of state.edges || []) {
    if (e.type !== 'parent_child') continue;
    const p = byItem.get(e.from), c = byItem.get(e.to);
    if (!p || !c || p === c) continue;
    if (!alive(p) || !alive(c)) continue;
    if (parentOf.has(c.id)) continue;
    parentOf.set(c.id, p.id);
    if (!kidsOf.has(p.id)) kidsOf.set(p.id, []);
    kidsOf.get(p.id).push(c.id);
  }
  const collapsed = new Set(nodes.filter((n) => n.collapsed).map((n) => n.id));
  const hiddenByCollapse = (id) => {
    let cur = parentOf.get(id);
    const seen = new Set([id]);
    while (cur) { if (seen.has(cur)) break; seen.add(cur); if (collapsed.has(cur)) return true; cur = parentOf.get(cur); }
    return false;
  };
  const activeKids = (id) => (kidsOf.get(id) || []).filter((c) => state.canvas.nodes[c] && !hiddenByCollapse(c));
  const descOf = (id) => {
    const out = [];
    const stack = activeKids(id).slice();
    const seen = new Set([id]);
    while (stack.length) {
      const c = stack.pop();
      if (seen.has(c)) continue;
      seen.add(c);
      out.push(c);
      for (const k of activeKids(c)) stack.push(k);
    }
    return out;
  };
  const visibleNodes = nodes.filter((n) => alive(n) && !hiddenByCollapse(n.id));
  const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
  const allStickies = Object.values((state && state.stickies) || {}).filter(Boolean);
  const stickyIsVisible = (st) => {
    if (!st) return false;
    if (st.attachedNodeId) {
      const n = state.canvas.nodes[st.attachedNodeId];
      if (!n) return true;
      return visibleNodeIds.has(n.id);
    }
    return true;
  };
  const stickiesByNode = new Map();
  const freeStickies = [];
  for (const st of allStickies) {
    if (!stickyIsVisible(st)) continue;
    const nid = st.attachedNodeId && state.canvas.nodes[st.attachedNodeId] && visibleNodeIds.has(st.attachedNodeId) ? st.attachedNodeId : null;
    if (nid) {
      if (!stickiesByNode.has(nid)) stickiesByNode.set(nid, []);
      stickiesByNode.get(nid).push(st);
    } else freeStickies.push(st);
  }
  const attachedOf = (nid) => stickiesByNode.get(nid) || [];
  const roots = visibleNodes.filter((n) => !parentOf.has(n.id) && (activeKids(n.id).length > 0 || attachedOf(n.id).length > 0));
  const memberSet = new Set();
  for (const r of roots) for (const d of descOf(r.id)) memberSet.add(d);
  const rootSet = new Set(roots.map((r) => r.id));
  const isMovableNode = (id) => {
    if (!memberSet.has(id)) return false;
    const n = state.canvas.nodes[id];
    if (!n || n.locked) return false;
    let cur = parentOf.get(id);
    const seen = new Set();
    while (cur) { if (seen.has(cur)) break; seen.add(cur); const cn = state.canvas.nodes[cur]; if (cn && cn.locked) return false; cur = parentOf.get(cur); }
    return true;
  };
  const skipped = [];
  for (const n of nodes) if (isMovableNode(n.id)) skipped.push(n.id);

  const hitRect = (a, o, g) => a.x < o.x + o.w + g && a.x + a.w + g > o.x && a.y < o.y + o.h + g && a.y + a.h + g > o.y;
  const rectOfSticky = (st, x, y) => { const s = stickySize(st); return { x, y, w: s.w, h: s.h }; };
  const bboxOf = (rects) => {
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const r of rects) { x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y); x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h); }
    if (!Number.isFinite(x1)) return null;
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  };

  // ---- 1) 클러스터(프로젝트 루트 + 하위 트리 + 연결 포스트잇) 내부 정렬 ----
  const boxes = [];
  const clusters = [];
  const moved = {};
  const movedStickies = {};

  const buildClusterBox = (root) => {
    const rs = size(root);
    const rx = Math.round(root.x), ry = Math.round(root.y);
    const desc = descOf(root.id);
    const memberIds = [root.id].concat(desc);
    const depth = new Map([[root.id, 0]]);
    const queue = [root.id];
    while (queue.length) {
      const cur = queue.shift();
      for (const c of activeKids(cur)) { if (depth.has(c)) continue; depth.set(c, depth.get(cur) + 1); queue.push(c); }
    }
    const movable = desc.filter((id) => depth.has(id) && isMovableNode(id));
    const movableSet = new Set(movable);
    const movableStickyOf = (st) => {
      if (!st || st.locked) return false;
      const nid = st.attachedNodeId;
      if (!nid || !state.canvas.nodes[nid] || !visibleNodeIds.has(nid)) return false;
      if (memberIds.indexOf(nid) === -1) return false;
      const pn = state.canvas.nodes[nid];
      if (pn.locked) return false;
      if (memberSet.has(nid)) {
        let cur = parentOf.get(nid);
        const seen = new Set();
        while (cur) { if (seen.has(cur)) break; seen.add(cur); const cn = state.canvas.nodes[cur]; if (cn && cn.locked) return false; cur = parentOf.get(cur); }
      }
      return true;
    };
    const stickyItems = [];
    for (const nid of memberIds) for (const st of attachedOf(nid)) stickyItems.push({ st, movable: movableStickyOf(st) });
    const movableStickies = stickyItems.filter((x) => x.movable).map((x) => x.st);
    const maxDepth = movable.length ? Math.max(...movable.map((id) => depth.get(id))) : 0;

    const nodePos = new Map();
    const stickyPos = new Map();
    nodePos.set(root.id, { x: rx, y: ry });
    for (const nid of desc) { const n = state.canvas.nodes[nid]; nodePos.set(nid, { x: Math.round(n.x), y: Math.round(n.y) }); }
    for (const x of stickyItems) stickyPos.set(x.st.id, { x: Math.round(x.st.x), y: Math.round(x.st.y) });

    if (movable.length || movableStickies.length) {
      const nodeCols = new Map();
      for (const id of movable) {
        const d = depth.get(id);
        if (!nodeCols.has(d)) nodeCols.set(d, []);
        nodeCols.get(d).push(id);
      }
      const colX = new Map([[0, rx]]);
      const colW = new Map([[0, rs.w]]);
      const stickyX = new Map();
      const stickyCols = new Map();
      for (const st of movableStickies) {
        const pn = st.attachedNodeId;
        const d = depth.has(pn) ? depth.get(pn) : 0;
        if (!stickyCols.has(d)) stickyCols.set(d, []);
        stickyCols.get(d).push(st);
      }
      let right = rx + rs.w;
      for (let d = 0; d <= maxDepth; d += 1) {
        const sl = stickyCols.get(d) || [];
        if (sl.length) {
          const w = Math.max(...sl.map((st) => stickySize(st).w));
          const sx = Math.round(right + STICKY_GAP);
          stickyX.set(d, sx);
          right = sx + w;
        }
        if (d < maxDepth) {
          const nl = (nodeCols.get(d + 1) || []);
          const w = nl.length ? Math.max(...nl.map((id) => size(state.canvas.nodes[id]).w)) : 0;
          const cx = Math.round(right + GAP_X);
          colX.set(d + 1, cx);
          colW.set(d + 1, w);
          right = cx + w;
        }
      }

      // r50: 형제 노드는 노드 높이만으로 촘촘하고 고르게 쌓는다(포스트잇이 길다고 아래 빈칸을 벌리지 않는다).
      //      부착 포스트잇은 노드 옆 빈 공간으로 부채꼴처럼 밀어 내며(오른쪽 일직선 → 위-오른쪽 → 아래-오른쪽)
      //      어느 노드·포스트잇과도 겹치지 않는 가장 가까운 자리에 놓는다.
      const rowH = (id) => size(state.canvas.nodes[id]).h;

      // 세로 초기 위치 — 티디 트리(잎은 위→아래, 부모는 자식 세로 중앙), 루트 중심에 맞춤
      const tidyY = new Map();
      const placing = new Set();
      let rowY = 0;
      const placeY = (id) => {
        if (tidyY.has(id)) return tidyY.get(id);
        if (placing.has(id)) return rowY;
        placing.add(id);
        const laidKids = activeKids(id).filter((c) => movableSet.has(c) && depth.has(c));
        let y;
        if (laidKids.length) {
          const centers = laidKids.map((c) => placeY(c) + rowH(c) / 2);
          y = centers.reduce((a, b) => a + b, 0) / centers.length - rowH(id) / 2;
        } else {
          y = rowY;
          rowY += rowH(id) + GAP_Y;
        }
        placing.delete(id);
        tidyY.set(id, y);
        return y;
      };
      const rootKids = activeKids(root.id).filter((c) => movableSet.has(c) && depth.has(c));
      for (const c of rootKids) placeY(c);
      let shiftY = 0;
      if (rootKids.length) {
        const centers = rootKids.map((c) => tidyY.get(c) + rowH(c) / 2);
        shiftY = Math.round(ry + rs.h / 2 - centers.reduce((a, b) => a + b, 0) / centers.length);
      }
      for (const [id, y] of Array.from(tidyY.entries())) tidyY.set(id, Math.round(y + shiftY));

      // 내부 장애물: 루트(고정) + 잠긴(또는 잠긴 조상 아래) 하위 노드 + 이동하지 않는 부착 포스트잇
      const placed = [];
      placed.push({ id: root.id, x: rx, y: ry, w: rs.w, h: rs.h, kind: 'node' });
      for (const id of desc) {
        if (movableSet.has(id)) continue;
        const n = state.canvas.nodes[id];
        const s = size(n);
        placed.push({ id, x: Math.round(n.x), y: Math.round(n.y), w: s.w, h: s.h, kind: 'node' });
      }
      for (const x of stickyItems) {
        if (x.movable) continue;
        const r = rectOfSticky(x.st, Math.round(x.st.x), Math.round(x.st.y));
        placed.push({ id: x.st.id, x: r.x, y: r.y, w: r.w, h: r.h, kind: 'sticky' });
      }
      const settleY = (x, baseY, w, h) => {
        let y = Math.round(baseY);
        for (let guard = 0; guard < 400; guard += 1) {
          let low = null;
          for (const o of placed) {
            if (!hitRect({ x, y, w, h }, o, GAP_Y)) continue;
            const bottom = o.y + o.h + GAP_Y;
            if (low == null || bottom > low) low = bottom;
          }
          if (low == null) break;
          y = Math.round(low);
        }
        return y;
      };
      const nodeDelta = new Map([[root.id, 0]]);
      const placeStickyCol = (d) => {
        const sl = (stickyCols.get(d) || []).slice().sort((a, b) => {
          const pa = nodePos.get(a.attachedNodeId) || { y: 0 };
          const pb = nodePos.get(b.attachedNodeId) || { y: 0 };
          return (pa.y - pb.y) || (Number(a.y) - Number(b.y)) || String(a.id).localeCompare(String(b.id));
        });
        if (!sl.length) return;
        const sx = stickyX.get(d);
        const lastBottom = new Map();
        for (const st of sl) {
          const sz = stickySize(st);
          const pid = st.attachedNodeId;
          const pp = nodePos.get(pid) || { y: ry };
          const baseY = lastBottom.has(pid) ? lastBottom.get(pid) + GAP_Y : pp.y;
          const y = settleY(sx, baseY, sz.w, sz.h);
          stickyPos.set(st.id, { x: sx, y });
          lastBottom.set(pid, y + sz.h);
          placed.push({ id: st.id, x: sx, y, w: sz.w, h: sz.h, kind: 'sticky' });
        }
      };
      // 노드 배치 — 형제끼리 노드 높이 + GAP_Y 로 촘촘하게(포스트잇 때문에 벌어지지 않는다)
      for (let d = 1; d <= maxDepth; d += 1) {
        const list = (nodeCols.get(d) || []).slice().sort((a, b) => (tidyY.get(a) - tidyY.get(b)) || String(a).localeCompare(String(b)));
        let prevRowBottom = null;
        for (const id of list) {
          const n = state.canvas.nodes[id];
          const s = size(n);
          const pid = parentOf.get(id);
          const pDelta = nodeDelta.has(pid) ? nodeDelta.get(pid) : 0;
          const x = colX.get(d);
          const base0 = tidyY.get(id) + pDelta;
          const minY = prevRowBottom == null ? -Infinity : prevRowBottom + GAP_Y;
          const y = settleY(x, Math.max(base0, minY), s.w, s.h);
          nodePos.set(id, { x, y });
          nodeDelta.set(id, y - tidyY.get(id));
          placed.push({ id, x, y, w: s.w, h: s.h, kind: 'node' });
          prevRowBottom = y + s.h;
        }
      }
      // r50: 부착 포스트잇을 소유 노드 옆 빈 공간으로 부채꼴 배치 — 일직선 연결이 되도록 같은 top 을 먼저,
      //      막히면 가장 가까운 위/아래 빈자리로 (노드·다른 포스트잇과 겹침 0)
      const placeFannedStickies = () => {
        for (let d = 0; d <= maxDepth; d += 1) {
          const sx = stickyX.get(d);
          if (sx == null) continue;
          const sl = (stickyCols.get(d) || []).slice().sort((a, b) => {
            const pa = nodePos.get(a.attachedNodeId) || { y: 0 };
            const pb = nodePos.get(b.attachedNodeId) || { y: 0 };
            return (pa.y - pb.y) || (Number(a.y) - Number(b.y)) || String(a.id).localeCompare(String(b.id));
          });
          for (const st of sl) {
            const sz = stickySize(st);
            const pid = st.attachedNodeId;
            const np = nodePos.get(pid) || { x: rx, y: ry };
            const ns = state.canvas.nodes[pid] ? size(state.canvas.nodes[pid]) : { w: rs.w, h: rs.h };
            const base = Math.round(np.y);
            const gapN = 12;
            const freeY = (cy) => !placed.some((o) => hitRect({ x: sx, y: cy, w: sz.w, h: sz.h }, o, gapN));
            const cands = [
              base,                                             // 오른쪽 일직선(같은 top → 수평 연결선)
              base - sz.h - GAP_Y,                              // 위-오른쪽
              base + ns.h + GAP_Y,                              // 아래-오른쪽
              Math.round(np.y + (ns.h - sz.h) / 2),             // 오른쪽 세로 중앙
            ];
            for (let step = 24; step <= 2400; step += 24) {
              cands.push(base - sz.h - GAP_Y - step);
              cands.push(base + ns.h + GAP_Y + step);
            }
            let y = cands.find((cy) => freeY(cy));
            if (y == null) y = base;
            stickyPos.set(st.id, { x: sx, y: Math.round(y) });
            placed.push({ id: st.id, x: sx, y: Math.round(y), w: sz.w, h: sz.h, kind: 'sticky' });
          }
        }
      };
      placeFannedStickies();
    }

    const items = [];
    for (const nid of memberIds) {
      const n = state.canvas.nodes[nid];
      const p = nodePos.get(nid);
      const s = size(n);
      items.push({ type: 'node', id: nid, x: p.x, y: p.y, w: s.w, h: s.h });
      for (const st of attachedOf(nid)) {
        const sp = stickyPos.get(st.id);
        const ss = stickySize(st);
        items.push({ type: 'sticky', id: st.id, x: sp.x, y: sp.y, w: ss.w, h: ss.h });
      }
    }
    let fixed = !!(root.locked);
    for (const nid of desc) { const n = state.canvas.nodes[nid]; if (n && n.locked) fixed = true; }
    for (const x of stickyItems) if (x.st.locked) fixed = true;
    const box = { kind: 'cluster', id: root.id, rootId: root.id, items, fixed, anchor: { x: rx, y: ry }, movableNodeIds: movable, laidStickyIds: movableStickies.map((st) => st.id) };
    clusters.push(box);
    return box;
  };

  for (const r of roots) boxes.push(buildClusterBox(r));

  // 독립 노드(하위 없는 노드) + 부착 포스트잇 박스
  for (const n of visibleNodes) {
    if (rootSet.has(n.id) || memberSet.has(n.id)) continue;
    const s = size(n);
    const items = [{ type: 'node', id: n.id, x: Math.round(n.x), y: Math.round(n.y), w: s.w, h: s.h }];
    let fixed = !!n.locked;
    for (const st of attachedOf(n.id)) {
      const ss = stickySize(st);
      items.push({ type: 'sticky', id: st.id, x: Math.round(st.x), y: Math.round(st.y), w: ss.w, h: ss.h });
      if (st.locked) fixed = true;
    }
    boxes.push({ kind: 'node', id: n.id, items, fixed, anchor: { x: Math.round(n.x), y: Math.round(n.y) } });
  }
  // 독립 포스트잇 박스
  for (const st of freeStickies) {
    const ss = stickySize(st);
    boxes.push({ kind: 'sticky', id: st.id, items: [{ type: 'sticky', id: st.id, x: Math.round(st.x), y: Math.round(st.y), w: ss.w, h: ss.h }], fixed: !!st.locked, anchor: { x: Math.round(st.x), y: Math.round(st.y) } });
  }
  for (const b of boxes) b.bbox = bboxOf(b.items);

  // ---- 2) 클러스터 바운딩 박스 단위 최소 이동 충돌 해소 ----
  const shiftBox = (b, dx, dy) => {
    if (!dx && !dy) return;
    for (const it of b.items) { it.x += dx; it.y += dy; }
    b.bbox = { x: b.bbox.x + dx, y: b.bbox.y + dy, w: b.bbox.w, h: b.bbox.h };
    b.anchor = { x: b.anchor.x + dx, y: b.anchor.y + dy };
  };
  const placedBoxes = [];
  const fixedBoxes = boxes.filter((b) => b.fixed).sort((a, b) => (a.bbox.y - b.bbox.y) || (a.bbox.x - b.bbox.x) || String(a.id).localeCompare(String(b.id)));
  for (const b of fixedBoxes) placedBoxes.push(b);
  const movableBoxes = boxes.filter((b) => !b.fixed).sort((a, b) => (a.anchor.y - b.anchor.y) || (a.anchor.x - b.anchor.x) || String(a.id).localeCompare(String(b.id)));
  const boxHit = (x, y, w, h, o) => x < o.x + o.w + CLUSTER_GAP && x + w + CLUSTER_GAP > o.x && y < o.y + o.h + CLUSTER_GAP && y + h + CLUSTER_GAP > o.y;
  const shiftedIds = [];
  for (const b of movableBoxes) {
    let x = b.bbox.x, y = b.bbox.y;
    const w = b.bbox.w, h = b.bbox.h;
    const ox = x, oy = y;
    for (let iter = 0; iter < 120; iter += 1) {
      const hits = placedBoxes.filter((pb) => boxHit(x, y, w, h, pb.bbox));
      if (!hits.length) break;
      let dyDown = -Infinity, dyUp = Infinity, dxRight = -Infinity, dxLeft = Infinity;
      for (const pb of hits) {
        const r = pb.bbox;
        dyDown = Math.max(dyDown, r.y + r.h + CLUSTER_GAP - y);
        dyUp = Math.min(dyUp, r.y - CLUSTER_GAP - (y + h));
        dxRight = Math.max(dxRight, r.x + r.w + CLUSTER_GAP - x);
        dxLeft = Math.min(dxLeft, r.x - CLUSTER_GAP - (x + w));
      }
      const cands = [
        { dx: 0, dy: dyDown },
        { dx: dxRight, dy: 0 },
        { dx: dxLeft, dy: 0 },
        { dx: 0, dy: dyUp },
      ].filter((c) => Number.isFinite(c.dx) && Number.isFinite(c.dy) && (c.dx !== 0 || c.dy !== 0));
      if (!cands.length) break;
      let best = cands[0], bestScore = Math.abs(best.dx) + Math.abs(best.dy);
      for (let i = 1; i < cands.length; i += 1) {
        const sc = Math.abs(cands[i].dx) + Math.abs(cands[i].dy);
        if (sc < bestScore - 1e-6) { best = cands[i]; bestScore = sc; }
      }
      x += best.dx;
      y += best.dy;
      if (iter === 119) {
        let below = y;
        for (const pb of placedBoxes) {
          const r = pb.bbox;
          if (x < r.x + r.w + CLUSTER_GAP && x + w + CLUSTER_GAP > r.x) below = Math.max(below, r.y + r.h + CLUSTER_GAP);
        }
        y = below;
      }
    }
    const dx = Math.round(x - ox), dy = Math.round(y - oy);
    if (dx || dy) { shiftBox(b, dx, dy); if (b.kind !== 'sticky') shiftedIds.push(b.id); }
    placedBoxes.push(b);
  }

  // ---- 3) 결과: 이동한 노드·포스트잇 좌표를 원래 상태와 비교해 반환 ----
  const nodeItemById = new Map();
  const stickyItemById = new Map();
  for (const b of boxes) for (const it of b.items) { if (it.type === 'node') nodeItemById.set(it.id, it); else stickyItemById.set(it.id, it); }
  for (const b of boxes) {
    if (b.kind !== 'cluster') continue;
    const root = state.canvas.nodes[b.rootId];
    const rootItem = nodeItemById.get(b.rootId);
    const rootShifted = rootItem && (rootItem.x !== Math.round(root.x) || rootItem.y !== Math.round(root.y));
    if (rootShifted) moved[b.rootId] = { x: rootItem.x, y: rootItem.y };
    for (const nid of (b.movableNodeIds || [])) {
      const it = nodeItemById.get(nid);
      if (it) moved[nid] = { x: it.x, y: it.y };
    }
    for (const sid of (b.laidStickyIds || [])) {
      const it = stickyItemById.get(sid);
      if (it) movedStickies[sid] = { x: it.x, y: it.y };
    }
  }
  for (const b of boxes) {
    for (const it of b.items) {
      if (it.type === 'node') {
        const n = state.canvas.nodes[it.id];
        if (!n || n.locked) continue;
        if (it.x !== Math.round(n.x) || it.y !== Math.round(n.y)) moved[it.id] = { x: it.x, y: it.y };
      } else {
        const st = state.stickies[it.id];
        if (!st || st.locked) continue;
        if (it.x !== Math.round(st.x) || it.y !== Math.round(st.y)) movedStickies[it.id] = { x: it.x, y: it.y };
      }
    }
  }
  return { moved, movedStickies, skipped, roots: roots.map((r) => r.id), shiftedRoots: shiftedIds, clusters: clusters.map((b) => ({ rootId: b.rootId, bbox: b.bbox, itemCount: b.items.length })) };
}


/* ------------------------------------------------------------------ */
/* 21절 노드/포스트잇 복사 페이로드 (순수 함수)                          */
/* ------------------------------------------------------------------ */

export function buildCopyPayload(state, opts) {
  const o = opts || {};
  const nodeIds = Array.from(o.nodeIds || []);
  const stickyIds = Array.from(o.stickyIds || []);
  const nodeByItem = new Map(Object.values(state.canvas.nodes).map((n) => [n.itemId, n]));
  const includedNodeIds = new Set();
  const addNodeWithDesc = (nid) => {
    const n = state.canvas.nodes[nid];
    if (!n || includedNodeIds.has(nid)) return;
    includedNodeIds.add(nid);
    for (const cid of getChildrenIds(state, n.itemId)) {
      const cn = nodeByItem.get(cid);
      if (cn) addNodeWithDesc(cn.id);
    }
  };
  nodeIds.forEach(addNodeWithDesc);
  const stickiesOut = {};
  const hasSticky = (id) => !!(state.stickies && state.stickies[id]);
  if (!includedNodeIds.size && !stickyIds.some(hasSticky)) return null;
  const items = {};
  for (const nid of includedNodeIds) {
    const n = state.canvas.nodes[nid];
    const it = state.items[n.itemId];
    if (it) items[it.id] = clone(it);
  }
  const edges = (state.edges || []).filter((e) => items[e.from] && items[e.to]).map((e) => clone(e));
  for (const st of Object.values(state.stickies || {})) {
    if (stickyIds.indexOf(st.id) !== -1 || (st.attachedNodeId && includedNodeIds.has(st.attachedNodeId))) stickiesOut[st.id] = clone(st);
  }
  const xs = [];
  const ys = [];
  for (const nid of includedNodeIds) {
    const n = state.canvas.nodes[nid];
    xs.push(n.x); ys.push(n.y);
  }
  for (const st of Object.values(stickiesOut)) {
    xs.push(st.x); ys.push(st.y);
  }
  if (!xs.length) return null;
  const baseX = Math.min.apply(null, xs);
  const baseY = Math.min.apply(null, ys);
  const payload = {
    kind: 'nodes',
    version: 1,
    baseX,
    baseY,
    items,
    edges,
    nodes: [],
    stickies: [],
    text: '',
  };
  for (const nid of includedNodeIds) {
    const n = state.canvas.nodes[nid];
    payload.nodes.push({ itemId: n.itemId, rx: n.x - baseX, ry: n.y - baseY, collapsed: !!n.collapsed });
  }
  for (const st of Object.values(stickiesOut)) {
    let attachedItemId = null;
    if (st.attachedNodeId && includedNodeIds.has(st.attachedNodeId)) {
      const an = state.canvas.nodes[st.attachedNodeId];
      attachedItemId = an ? an.itemId : null;
    }
    const noteLinked = isNoteSticky(state, st.id);
    const noteSrc = noteLinked ? state.items[st.id] : null;
    payload.stickies.push({
      title: st.title || '',
      color: st.color,
      w: st.w,
      h: st.h,
      items: clone(st.items || []),
      rx: st.x - baseX,
      ry: st.y - baseY,
      attachedItemId,
      relX: attachedItemId ? st.relX : null,
      relY: attachedItemId ? st.relY : null,
      fromNote: noteLinked,
      note: noteSrc ? { title: noteSrc.title, memo: noteSrc.memo, noteColor: noteSrc.noteColor || null, category: noteSrc.category || 'idea' } : null,
      collapsed: !!st.collapsed,
      autoH: st.autoH !== false,
    });
  }
  const lines = [];
  for (const nid of includedNodeIds) {
    const n = state.canvas.nodes[nid];
    const it = state.items[n.itemId];
    if (it && it.type !== 'note') lines.push(it.title);
  }
  payload.text = lines.join('\n');
  return payload;
}

export function payloadBounds(payload, sizes) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const sz = sizes || {};
  const nodesById = new Map((payload.nodes || []).map((n) => [n.itemId, n]));
  for (const n of payload.nodes || []) {
    const s = sz[n.itemId] || { w: LAYOUT.nodeW, h: LAYOUT.nodeH };
    minX = Math.min(minX, n.rx); minY = Math.min(minY, n.ry);
    maxX = Math.max(maxX, n.rx + s.w); maxY = Math.max(maxY, n.ry + s.h);
  }
  for (const st of payload.stickies || []) {
    minX = Math.min(minX, st.rx); minY = Math.min(minY, st.ry);
    maxX = Math.max(maxX, st.rx + (st.w || STICKY_DEFAULT_SIZE.w)); maxY = Math.max(maxY, st.ry + (st.h || STICKY_DEFAULT_SIZE.h));
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/* ------------------------------------------------------------------ */
/* P3 트리 투두 UX — 순수 배치·핀치 계산                                */
/* ------------------------------------------------------------------ */

/**
 * P3: 두 손가락 핀치 줌 + 두 손가락 팬 뷰 계산 (순수 함수).
 *  - startMid/curMid: 화면 좌표(clientX, clientY)
 *  - startDist/curDist: 두 손가락 사이 거리(px)
 *  - rect: viewport.getBoundingClientRect() 의 {left, top}
 *  - 시작 시 중점 아래의 월드 좌표가 현재 중점 아래에 머물도록 pan 을 맞춘다 → 핀치 줌과 두 손가락 팬이 동시에 동작한다.
 */
export function computePinchView(baseView, startMid, startDist, curMid, curDist, rect, opts) {
  const o = opts || {};
  const minZ = Number.isFinite(o.zoomMin) ? o.zoomMin : 0.10; // r33: 핀치 줌 하한 10%
  const maxZ = Number.isFinite(o.zoomMax) ? o.zoomMax : 2.0;
  const bz = baseView && Number.isFinite(baseView.zoom) ? baseView.zoom : 1;
  const bpanX = baseView && Number.isFinite(baseView.panX) ? baseView.panX : 0;
  const bpanY = baseView && Number.isFinite(baseView.panY) ? baseView.panY : 0;
  const left = rect && Number.isFinite(rect.left) ? rect.left : 0;
  const top = rect && Number.isFinite(rect.top) ? rect.top : 0;
  const ratio = startDist > 0 && curDist > 0 ? curDist / startDist : 1;
  const zoom = Math.max(minZ, Math.min(maxZ, bz * ratio));
  const sx = (startMid ? startMid.x : 0) - left;
  const sy = (startMid ? startMid.y : 0) - top;
  const wx = (sx - bpanX) / bz;
  const wy = (sy - bpanY) / bz;
  const cx = (curMid ? curMid.x : 0) - left;
  const cy = (curMid ? curMid.y : 0) - top;
  return { zoom, panX: cx - wx * zoom, panY: cy - wy * zoom };
}

function nodeRectsOverlap(a, b, margin) {
  const m = margin || 0;
  return a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
}

/**
 * P3: 캔버스에 노드를 놓을 빈 자리를 찾는다 — 겹치면 아래 행으로 내려가며 빈 슬롯을 찾는다.
 * opts: { w, h, sizes:{nodeId:{w,h}}, gap, margin, layout }
 */
export function findOpenNodePosition(state, x, y, opts) {
  const o = opts || {};
  const L = Object.assign({}, LAYOUT, o.layout || {});
  const w = Number.isFinite(o.w) ? o.w : L.nodeW;
  const h = Number.isFinite(o.h) ? o.h : L.nodeH;
  const gap = Number.isFinite(o.gap) ? o.gap : L.gapY;
  const margin = Number.isFinite(o.margin) ? o.margin : 16;
  const sizes = o.sizes || {};
  const nodes = Object.values((state && state.canvas && state.canvas.nodes) || {});
  const rects = nodes.map((n) => {
    const sz = sizes[n.id] || { w: L.nodeW, h: L.nodeH };
    return { x: n.x, y: n.y, w: sz.w, h: sz.h };
  });
  let px = Math.round(x);
  let py = Math.round(y);
  let guard = 0;
  while (guard < 200) {
    const cand = { x: px, y: py, w, h };
    if (!rects.some((r) => nodeRectsOverlap(cand, r, margin))) break;
    py = Math.round(py + h + gap);
    guard += 1;
  }
  return { x: px, y: py };
}

/**
 * P3: 하위 작업을 '자식 노드로 펼치기' 할 때의 위치 — 부모 노드 오른쪽(다음 열) 빈 자리.
 *  - x = 부모 오른쪽 + gapX (자동 정렬과 같은 열 간격)
 *  - y = 부모 y 에 맞추려 시도하고, 겹치면 아래로 내려 빈 자리를 찾는다.
 */
export function computeBranchNodePosition(state, parentNodeId, opts) {
  const o = opts || {};
  const L = Object.assign({}, LAYOUT, o.layout || {});
  const parent = state && state.canvas && state.canvas.nodes ? state.canvas.nodes[parentNodeId] : null;
  if (!parent) return null;
  const sz = (o.sizes && o.sizes[parentNodeId]) || { w: L.nodeW, h: L.nodeH };
  const gapX = Number.isFinite(o.gapX) ? o.gapX : L.gapX;
  return findOpenNodePosition(state, parent.x + sz.w + gapX, parent.y, {
    w: L.nodeW,
    h: L.nodeH,
    sizes: o.sizes,
    gap: L.gapY,
    margin: 16,
  });
}

/* ------------------------------------------------------------------ */
/* 초기 시드 / 데모 데이터                                              */
/* ------------------------------------------------------------------ */

function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * P2 미니멀 기본 시드 — 처음 열었을 때 부담 없이 한눈에 들어오는 핵심 항목 6개.
 *  - 프로젝트 1개(`PPLAN 출시 준비`) + 하위 2개(완료 1 · 진행 1)
 *  - 오늘 일정 2개(`오전 팀 회의` · `치과 예약`)
 *  - 생활/운동 1개(`운동 30분` — 캔버스에는 아직 올리지 않은 항목)
 *  - 캔버스 노드는 프로젝트 트리 3개만, 간격을 넓게 배치한다.
 */
export function seedInitialState(clock) {
  const now = clock ? clock() : new Date();
  const today = toDateStr(now);
  const state = createEmptyState();
  state.meta.createdAt = now.toISOString();
  state.meta.seed = 'default';

  // --- 프로젝트 1: PPLAN 출시 준비 (하위 2개) — 프로젝트 여부는 저장된 category('project')로만 판단 ---
  const p1 = addRawItem(state, { title: 'PPLAN 출시 준비', type: 'task', category: 'project', important: true, source: 'demo' }, clock);
  const p1c1 = addRawItem(
    state,
    {
      title: '미니멀 UI 시안 검토',
      category: 'work',
      status: 'done',
      memo: '디자인 시스템 정리 — 카드 모서리 12px, 여백·간격을 넓게',
      source: 'subtask',
      completedAt: now.toISOString(),
    },
    clock
  );
  const p1c2 = addRawItem(
    state,
    { title: '프로토타입 버그 수정', category: 'work', scheduledAt: today, dueAt: addDaysStr(today, 2), important: true, memo: '디자인 QA 와 함께 점검', source: 'subtask' },
    clock
  );
  rawEdge(state, p1.id, p1c1.id, 'parent_child');
  rawEdge(state, p1.id, p1c2.id, 'parent_child');

  // --- 오늘 일정 2개 ---
  const ev1 = addRawItem(state, { title: '오전 팀 회의', type: 'event', category: 'event', scheduledAt: today, source: 'demo' }, clock);
  const ev2 = addRawItem(state, { title: '치과 예약', type: 'event', category: 'health', scheduledAt: today, source: 'demo' }, clock);

  // --- 생활/운동 1개 (오늘 독립 작업 영역에 노드로 배치 — 좌측 목록·캔버스 1:1 일치) ---
  const ex0 = addRawItem(state, { title: '운동 30분', category: 'health', scheduledAt: today, source: 'demo' }, clock);

  // --- 캔버스 배치 (manual=false → 자동 정렬 대상) ---
  function node(item, x, y, extra) {
    const id = uid('nod');
    state.canvas.nodes[id] = Object.assign({ id, itemId: item.id, x, y, locked: false, manual: false, collapsed: false, groupId: null }, extra || {});
    return state.canvas.nodes[id];
  }
  node(p1, LAYOUT.originX, LAYOUT.originY + LAYOUT.headH + LAYOUT.headGap);
  node(p1c1, LAYOUT.originX + LAYOUT.nodeW + LAYOUT.gapX, LAYOUT.originY + LAYOUT.headH + LAYOUT.headGap);
  node(p1c2, LAYOUT.originX + LAYOUT.nodeW + LAYOUT.gapX, LAYOUT.originY + LAYOUT.headH + LAYOUT.headGap + LAYOUT.nodeH + LAYOUT.gapY);
  node(ex0, LAYOUT.originX, LAYOUT.originY + 600);
  node(ev1, LAYOUT.originX, LAYOUT.originY + 600);
  node(ev2, LAYOUT.originX, LAYOUT.originY + 600);

  // --- 확인 필요 알림 시드 2개 (짧은 한 문장 · 선택지 최대 3개 · 결정이 필요한 것만) ---
  addQuestion(state, {
    text: '‘프로토타입 버그 수정’, 오늘 할까요 내일 할까요?',
    hint: `마감일은 ${addDaysStr(today, 2)} 이에요.`,
    choices: ['오늘', '내일', '이번 주말'],
    linkedItemId: p1c2.id,
    remindMode: 'inapp',
  });
  addQuestion(state, {
    text: '‘PPLAN 출시 준비’에 ‘배포 체크리스트’를 추가할까요?',
    hint: '하위 작업으로 추가하면 진행률에 반영됩니다.',
    choices: ['추가', '아니요'],
    linkedItemId: p1.id,
    remindMode: 'inapp',
  });

  // 초기 자동 배치 적용(manual=false 노드만 이동) + 영역 헤더 위치 저장
  // 4차: 실제 렌더 카드 높이에 가까운 추정 크기로 계산해 독립 영역 세로 간격 12~16px 유지
  const seedSizes = {};
  for (const n of Object.values(state.canvas.nodes)) {
    if (n.itemId === p1.id) seedSizes[n.id] = { w: 420, h: 125 };
    else if (n.itemId === p1c1.id) seedSizes[n.id] = { w: 332, h: 50 };
    else seedSizes[n.id] = { w: 332, h: 77 };
  }
  const layout = computeAutoLayout(state, { today, sizes: seedSizes });
  for (const [nid, pos] of Object.entries(layout.moved)) {
    state.canvas.nodes[nid].x = pos.x;
    state.canvas.nodes[nid].y = pos.y;
  }
  state.canvas.areas.positions = layout.areas || {};

  return state;
}

/* ------------------------------------------------------------------ */
/* 구버전 데모 시드 자동 갱신 (P2 v3)                                    */
/* ------------------------------------------------------------------ */

export const LEGACY_DEMO_SEED_MARKER = '가전 구매 견적';
export const LEGACY_DEMO_SEED_ITEM_COUNT = 21;

/**
 * 구버전(21개 항목) 기본 데모 시드가 사용자 편집 없이 그대로 남아 있는지 판별한다.
 *  - 정확히 21개 항목 + 구 시드에만 있던 '가전 구매 견적' 포함
 *  - 모든 항목 source 가 demo/subtask (사용자가 추가·자연어 입력한 항목 없음)
 *  - 모든 항목의 updatedAt === createdAt (체크·수정·이동 등 편집 흔적 없음)
 *  - rawCaptures 비어 있음, 질문은 모두 미답변(open) 상태
 *  - 캔버스 노드는 자동 배치 그대로(manual/locked 없음)
 *  - meta.seed 가 기본(default/null) — 프리셋·가져오기·동기화 상태 제외
 * 하나라도 어긋나면 false → 사용자 데이터로 보고 절대 덮어쓰지 않는다.
 */
export function isLegacyDemoSeed(state) {
  if (!state || typeof state !== 'object') return false;
  if (state.version !== VERSION) return false;
  if (!state.items || typeof state.items !== 'object') return false;
  const items = Object.values(state.items);
  if (items.length !== LEGACY_DEMO_SEED_ITEM_COUNT) return false;
  if (!items.some((i) => i && i.title === LEGACY_DEMO_SEED_MARKER)) return false;
  if (!items.every((i) => i && (i.source === 'demo' || i.source === 'subtask'))) return false;
  if (!items.every((i) => !i.updatedAt || i.updatedAt === i.createdAt)) return false;
  if ((state.rawCaptures || []).length > 0) return false;
  const seed = state.meta && state.meta.seed ? state.meta.seed : 'default';
  if (seed !== 'default') return false;
  const questions = Array.isArray(state.questions) ? state.questions : [];
  if (!questions.every((q) => q && q.status === 'open' && !q.answer)) return false;
  const nodes = Object.values((state.canvas && state.canvas.nodes) || {});
  if (!nodes.every((n) => n && !n.manual && !n.locked)) return false;
  return true;
}

/**
 * 4차 기본 시드 마이그레이션: 프로젝트 여부를 저장된 category === 'project' 로 판단하도록
 * 편집 흔적이 없는 기본 시드의 'PPLAN 출시 준비'(category 'work')만 'project' 로 바꾼다.
 */
export function migrateDefaultSeedProjectType(loaded) {
  if (!loaded || !loaded.items) return { state: loaded, migrated: false };
  const seed = loaded.meta && loaded.meta.seed ? loaded.meta.seed : 'default';
  if (seed !== 'default') return { state: loaded, migrated: false };
  const items = Object.values(loaded.items);
  if (items.length !== 6) return { state: loaded, migrated: false };
  const p = items.find((i) => i.title === 'PPLAN 출시 준비');
  if (!p || p.category !== 'work') return { state: loaded, migrated: false };
  if (!items.every((i) => !i.updatedAt || i.updatedAt === i.createdAt)) return { state: loaded, migrated: false };
  if (!(loaded.questions || []).every((q) => q && q.status === 'open' && !q.answer)) return { state: loaded, migrated: false };
  const next = clone(loaded);
  next.items[p.id].category = 'project';
  return { state: next, migrated: true };
}

/**
 * 구버전 데모 시드가 사용자 편집 없이 남아 있으면 새 P2 미니멀 시드(6항목)로 교체한다.
 * 반환: { state, migrated } — migrated 가 false 면 입력 상태를 그대로 돌려준다(사용자 데이터 보존).
 */
export function migrateLegacyDemoSeed(loaded, clock) {
  if (!isLegacyDemoSeed(loaded)) return { state: loaded, migrated: false };
  return { state: seedInitialState(clock), migrated: true };
}

/**
 * 부하 테스트용 프리셋: 총 count 개 아이템(프로젝트+하위+장보기+메모+일정)을 결정적으로 생성.
 */
export function seedPresetState(count, clock) {
  const now = clock ? clock() : new Date();
  const today = toDateStr(now);
  const rnd = seededRandom(count * 7919 + 13);
  const state = createEmptyState();
  state.meta.createdAt = now.toISOString();
  state.meta.seed = 'preset-' + count;

  const topics = ['출시', '마케팅', '디자인', '개발', '재무', '여행', '건강', '공부', '집안일', '행사'];
  const verbs = ['기획', '검토', '정리', '작성', '확인', '예약', '구매', '점검', '공유', '업로드', '테스트', '회의'];
  const groceries = ['쌀', '계란', '우유', '김치', '두부', '양파', '사과', '생수', '휴지', '세제', '커피', '빵', '고기', '채소', '과일'];
  const cats = ['work', 'life', 'admin', 'health', 'study'];

  let made = 0;
  const canvasItems = [];
  const projects = Math.max(3, Math.round(count / 9));
  for (let p = 0; p < projects && made < count; p++) {
    const topic = topics[p % topics.length];
    const parent = addRawItem(
      state,
      {
        title: `${topic} 프로젝트 ${p + 1}`,
        category: 'work',
        important: rnd() < 0.3,
        scheduledAt: rnd() < 0.4 ? today : null,
        dueAt: addDaysStr(today, 3 + Math.floor(rnd() * 20)),
        source: 'demo',
      },
      clock
    );
    made += 1;
    canvasItems.push(parent);
    const kids = 3 + Math.floor(rnd() * 4);
    for (let k = 0; k < kids && made < count; k++) {
      const verb = verbs[Math.floor(rnd() * verbs.length)];
      const doneRoll = rnd();
      const child = addRawItem(
        state,
        {
          title: `${topic} ${verb} ${k + 1}`,
          category: cats[Math.floor(rnd() * cats.length)],
          status: doneRoll < 0.35 ? 'done' : doneRoll < 0.42 ? 'optional' : 'todo',
          important: rnd() < 0.25,
          scheduledAt: rnd() < 0.35 ? addDaysStr(today, Math.floor(rnd() * 7)) : null,
          dueAt: rnd() < 0.45 ? addDaysStr(today, 1 + Math.floor(rnd() * 14)) : null,
          source: 'subtask',
        },
        clock
      );
      rawEdge(state, parent.id, child.id, 'parent_child');
      made += 1;
      if (k === 0) canvasItems.push(child);
    }
  }

  // 장보기
  let gi = 0;
  while (made < count && gi < groceries.length * 3) {
    const name = groceries[gi % groceries.length];
    addRawItem(
      state,
      {
        title: gi < groceries.length ? name : `${name} (재구매 ${Math.floor(gi / groceries.length)})`,
        category: 'shopping',
        status: rnd() < 0.25 ? 'done' : 'todo',
        important: rnd() < 0.2,
        source: 'demo',
      },
      clock
    );
    made += 1;
    gi += 1;
  }

  // 나머지: 할 일 / 메모 / 일정
  let guard = 0;
  while (made < count && guard < count * 4) {
    guard += 1;
    const topic = topics[Math.floor(rnd() * topics.length)];
    const verb = verbs[Math.floor(rnd() * verbs.length)];
    const roll = rnd();
    if (roll < 0.12) {
      addRawItem(state, { title: `메모 — ${topic} 아이디어 ${made + 1}`, type: 'note', category: 'idea', memo: `${topic} 관련 아이디어 메모`, source: 'demo' }, clock);
    } else if (roll < 0.22) {
      addRawItem(state, { title: `${topic} 일정 ${made + 1}`, type: 'event', category: 'event', scheduledAt: addDaysStr(today, Math.floor(rnd() * 10)), source: 'demo' }, clock);
    } else {
      addRawItem(
        state,
        {
          title: `${topic} ${verb} (일반) ${made + 1}`,
          category: cats[Math.floor(rnd() * cats.length)],
          status: rnd() < 0.3 ? 'done' : 'todo',
          important: rnd() < 0.2,
          scheduledAt: rnd() < 0.3 ? addDaysStr(today, Math.floor(rnd() * 7)) : null,
          dueAt: rnd() < 0.35 ? addDaysStr(today, 1 + Math.floor(rnd() * 20)) : null,
          source: 'demo',
        },
        clock
      );
    }
    made += 1;
  }

  // 캔버스: 프로젝트/첫 하위 + 장보기 일부
  let col = 0;
  const placed = canvasItems.slice(0, 24);
  for (let i = 0; i < placed.length; i++) {
    const item = placed[i];
    const depth = getParentIds(state, item.id).length > 0 ? 1 : 0;
    const id = uid('nod');
    state.canvas.nodes[id] = {
      id,
      itemId: item.id,
      x: 48 + depth * 396 + (col % 3) * 0,
      y: 48 + Math.floor(i / (depth === 0 ? 1 : 1)) * 0 + i * 0,
      locked: false,
      manual: false,
      collapsed: false,
      groupId: null,
    };
    col += 1;
  }
  const layout = computeAutoLayout(state);
  for (const [nid, pos] of Object.entries(layout.moved)) {
    state.canvas.nodes[nid].x = pos.x;
    state.canvas.nodes[nid].y = pos.y;
  }

  addQuestion(state, {
    text: `‘${Object.values(state.items).find((i) => i.title.includes('프로젝트'))?.title || '프로젝트'}’을 이번 주에 어디까지 진행할까요?`,
    hint: '프리셋 데모 질문입니다.',
    choices: ['계획까지', '절반까지', '전부'],
    remindMode: 'inapp',
  });

  return state;
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export function createStore(options) {
  const opts = options || {};
  const clock = opts.now || (() => new Date());
  const adapter = opts.adapter || null;

  let state = opts.initial ? clone(opts.initial) : seedInitialState(clock);
  if (!state.stickies) state.stickies = {};
  function ensureUiSettings() {
    const def = createEmptyState().settings;
    if (!state.settings) state.settings = {};
    for (const k of Object.keys(def)) if (!(k in state.settings)) state.settings[k] = clone(def[k]);
    state.settings.uiFontScale = normalizeUiFontScale(state.settings.uiFontScale);
    state.settings.theme = normalizeTheme(state.settings.theme);
    state.settings.doneDisplay = normalizeDoneDisplay(state.settings.doneDisplay);
    state.settings.pcShowDone = state.settings.doneDisplay !== 'hide';
    state.settings.canvasFilter = normalizeCanvasFilter(state.settings.canvasFilter);
    state.settings.todayLayout = normalizeTodayLayout(state.settings.todayLayout);
    state.settings.homeWorkspace = normalizeHomeWorkspace(state.settings.homeWorkspace);
    if (!Number.isFinite(Number(state.settings.detailPanelWidth))) state.settings.detailPanelWidth = def.detailPanelWidth;
    if (!state.settings.leftCollapsedProjects || typeof state.settings.leftCollapsedProjects !== 'object') state.settings.leftCollapsedProjects = {};
    if (!state.canvas) state.canvas = createEmptyState().canvas;
    if (!state.canvas.connectModeVersion) { state.canvas.connectType = 'auto'; state.canvas.connectModeVersion = 1; }
    if (!state.canvas.areas || typeof state.canvas.areas !== 'object') state.canvas.areas = { collapsed: {}, positions: {} };
    if (!state.canvas.areas.collapsed || typeof state.canvas.areas.collapsed !== 'object') state.canvas.areas.collapsed = {};
    if (!state.canvas.areas.positions || typeof state.canvas.areas.positions !== 'object') state.canvas.areas.positions = {};
    state.canvas.workspace = normalizeWorkspace(state.canvas.workspace);
  }
  ensureUiSettings();
  const listeners = new Set();
  const history = { past: [], future: [] };
  const MAX_HISTORY = 60;
  let batch = null; // beginBatch ~ endBatch 사이의 여러 커밋을 Undo 1단계로 묶는다

  function currentStateSnapshot() {
    return clone({
      items: state.items,
      edges: state.edges,
      canvas: state.canvas,
      questions: state.questions,
      stickies: state.stickies || {},
      rawCaptures: state.rawCaptures || [],
      todayLayout: (state.settings && state.settings.todayLayout) || {},
      homeWorkspace: (state.settings && state.settings.homeWorkspace) || null,
      // r32: 프로젝트·작업 수동 순서(settings.leftOrder)도 Undo 대상에 포함
      leftOrder: (state.settings && Array.isArray(state.settings.leftOrder)) ? state.settings.leftOrder : [],
    });
  }
  function applySnapshot(snap) {
    state.items = snap.items;
    state.edges = snap.edges;
    state.canvas = snap.canvas;
    state.questions = snap.questions;
    state.stickies = snap.stickies || {};
    if (Array.isArray(snap.rawCaptures)) state.rawCaptures = clone(snap.rawCaptures);
    if (state.settings && Object.prototype.hasOwnProperty.call(snap, 'leftOrder')) {
      state.settings.leftOrder = Array.isArray(snap.leftOrder) ? snap.leftOrder.slice() : [];
    }
    if (state.settings && Object.prototype.hasOwnProperty.call(snap, 'todayLayout')) {
      state.settings.todayLayout = clone(snap.todayLayout || {});
    }
    if (state.settings && Object.prototype.hasOwnProperty.call(snap, 'homeWorkspace')) {
      state.settings.homeWorkspace = normalizeHomeWorkspace(clone(snap.homeWorkspace));
    }
  }
  function pushHistory(label) {
    if (batch) {
      batch.dirty = true;
      return;
    }
    history.past.push({ snap: currentStateSnapshot(), label: label || '' });
    if (history.past.length > MAX_HISTORY) history.past.shift();
    history.future = [];
  }
  /** 여러 커밋(예: 자연어 입력 1문장 → 3건 추가)을 Undo 1단계로 묶는다 */
  function beginBatch(label) {
    if (batch) return;
    batch = { snap: currentStateSnapshot(), label: label || '', dirty: false };
  }
  function endBatch() {
    if (!batch) return;
    const b = batch;
    batch = null;
    if (b.dirty) {
      history.past.push({ snap: b.snap, label: b.label });
      if (history.past.length > MAX_HISTORY) history.past.shift();
      history.future = [];
    }
  }
  /** 2차: 빈 값/Esc 로 취소한 신규 생성처럼, 진행 중인 배치를 기록 없이 원상복구한다 */
  function cancelBatch() {
    if (!batch) return false;
    const b = batch;
    batch = null;
    if (b.dirty) {
      applySnapshot(b.snap);
      emit();
      persist();
    }
    return b.dirty;
  }

  let saveTimer = null;
  let saveStatus = 'saved'; // saved | saving | failed
  const saveStatusListeners = new Set();
  function setSaveStatus(next) {
    if (saveStatus === next) return;
    saveStatus = next;
    for (const fn of Array.from(saveStatusListeners)) {
      try {
        fn(saveStatus);
      } catch (e) {
        /* 상태 리스너 오류 무시 */
      }
    }
  }
  function persistNow() {
    if (!adapter) {
      setSaveStatus('saved');
      return Promise.resolve(true);
    }
    setSaveStatus('saving');
    try {
      const p = adapter.save(clone(state));
      if (p && typeof p.then === 'function') {
        return p.then(
          () => {
            setSaveStatus('saved');
            return true;
          },
          () => {
            setSaveStatus('failed');
            return false;
          }
        );
      }
      setSaveStatus('saved');
      return Promise.resolve(true);
    } catch (e) {
      setSaveStatus('failed');
      return Promise.resolve(false);
    }
  }
  function persist() {
    if (!adapter) return;
    if (saveTimer) clearTimeout(saveTimer);
    setSaveStatus('saving');
    if (typeof setTimeout === 'function') {
      saveTimer = setTimeout(() => {
        saveTimer = null;
        persistNow();
      }, 120);
    } else {
      persistNow();
    }
  }
  function emit() {
    for (const fn of Array.from(listeners)) {
      try {
        fn(state);
      } catch (e) {
        // 리스너 오류가 다른 리스너를 막지 않게
        if (typeof console !== 'undefined') console.error(e);
      }
    }
  }
  function markEdited() {
    if (!state.meta) state.meta = {};
    state.meta.updatedAt = clock().toISOString();
    state.meta.editSeq = (Number(state.meta.editSeq) || 0) + 1;
  }
  function commit(mutator, meta) {
    const m = meta || {};
    if (m.history !== false) pushHistory(m.label);
    const result = mutator(state);
    // system: 앱이 스스로 한 정리(누락 노드 배치 등)는 '사용자 편집'이 아니다.
    // 편집 시각을 올리면 오래된 기기가 켜지는 순간 동기화의 최신 데이터를 덮어쓴다.
    if (m.system !== true) markEdited();
    if (m.silent !== true) emit();
    persist();
    return result;
  }
  /** 드래그처럼 연속 변경 전에 한 번만 스냅샷을 쌓는다 */
  function checkpoint(label) {
    pushHistory(label || '');
  }
  function touch(meta) {
    if (!meta || meta.history !== false) pushHistory(meta && meta.label);
    markEdited();
    emit();
    persist();
  }

  function recomputeAncestorsFrom(itemId) {
    let queue = [itemId];
    const seen = new Set();
    while (queue.length) {
      const pid = queue.shift();
      if (seen.has(pid)) continue;
      seen.add(pid);
      const p = state.items[pid];
      if (!p) continue;
      // r25: 보관·취소된 상위는 진행률 재계산으로 상태를 되돌리지 않는다(보관한 완료 프로젝트가 todo 로 살아나지 않게).
      if (p.status === 'archived' || p.status === 'cancelled') {
        queue = queue.concat(getParentIds(state, pid));
        continue;
      }
      const prog = getProgress(state, pid);
      if (prog && prog.hasChildren && prog.total > 0) {
        if (prog.done === prog.total && p.status !== 'done') {
          p.status = 'done';
          p.autoDone = true;
          p.completedAt = clock().toISOString();
          p.updatedAt = p.completedAt;
        } else if (prog.done < prog.total && p.status === 'done' && p.autoDone) {
          p.status = 'todo';
          p.autoDone = false;
          p.completedAt = null;
          p.updatedAt = clock().toISOString();
          // r39: 100% 아래로 내려가면 완료 연출 기록 초기화 → 다시 100%가 될 때 폭죽 재발사
          delete p.celebrated;
          delete p.celebratedAt;
        }
      } else if (isProjectItem(p) && p.autoDone && (!prog || !prog.hasChildren || !prog.total)) {
        p.status = 'todo'; p.autoDone = false; p.completedAt = null; p.updatedAt = clock().toISOString();
      }
      queue = queue.concat(getParentIds(state, pid));
    }
  }

  /**
   * 어제 이전에 완료한 '독립 작업'을 보관한다(completedAt 은 보존 → 날짜별 확인·복원).
   *  - 프로젝트와 그 하위 작업은 진행률·트리 유지를 위해 건드리지 않는다.
   *  - 사용자의 편집이 아니므로 updatedAt/Undo 기록을 남기지 않는다(동기화에서 오래된 기기가 이기는 것 방지).
   */
  function archiveStaleDone() {
    const today = toDateStr(clock());
    const linked = new Set();
    for (const e of state.edges) if (e.type === 'parent_child') { linked.add(e.from); linked.add(e.to); }
    let count = 0;
    for (const it of Object.values(state.items)) {
      if (!it || it.type !== 'task' || it.status !== 'done' || !it.completedAt) continue;
      if (isProjectItem(it) || linked.has(it.id)) continue;
      if (toDateStr(new Date(it.completedAt)) >= today) continue;
      it.status = 'archived';
      it.archivedAt = clock().toISOString();
      count += 1;
    }
    return count;
  }

  const store = {
    /** 지연 저장이 남아 있으면 즉시 기록한다(새로고침·탭 닫기 직전). 남은 게 없으면 아무것도 쓰지 않는다. */
    flush() {
      if (!saveTimer) return Promise.resolve(true);
      clearTimeout(saveTimer);
      saveTimer = null;
      return persistNow();
    },
    archiveStaleDone() {
      const count = archiveStaleDone();
      if (count) { emit(); persist(); }
      return count;
    },
    /* ---------- 조회 ---------- */
    getState() {
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    now() {
      return clock();
    },
    today() {
      return toDateStr(clock());
    },
    beginBatch(label) {
      beginBatch(label);
    },
    endBatch() {
      endBatch();
    },
    cancelBatch() {
      return cancelBatch();
    },
    getSaveStatus() {
      return saveStatus;
    },
    subscribeSaveStatus(fn) {
      saveStatusListeners.add(fn);
      return () => saveStatusListeners.delete(fn);
    },
    retrySave() {
      return persistNow();
    },
    canUndo() {
      return history.past.length > 0;
    },
    canRedo() {
      return history.future.length > 0;
    },
    historyLabels() {
      return { past: history.past.map((h) => h.label), future: history.future.map((h) => h.label) };
    },

    /* ---------- Undo / Redo ---------- */
    /* r48: 되돌리기·다시 실행은 '작업 내역'만 되돌린다 — 캔버스 확대·축소·팬(카메라, canvas.view)은
       스냅샷에서 되돌리지 않고 지금 보던 화면 그대로 유지한다. setView 는 히스토리를 쌓지 않는다. */
    undo() {
      if (!history.past.length) return false;
      history.future.push({ snap: currentStateSnapshot(), label: '' });
      const prev = history.past.pop();
      const viewNow = state.canvas && state.canvas.view ? clone(state.canvas.view) : null;
      applySnapshot(prev.snap);
      if (viewNow && state.canvas) state.canvas.view = viewNow;
      markEdited();
      emit();
      persist();
      return true;
    },
    redo() {
      if (!history.future.length) return false;
      history.past.push({ snap: currentStateSnapshot(), label: '' });
      const next = history.future.pop();
      const viewNow = state.canvas && state.canvas.view ? clone(state.canvas.view) : null;
      applySnapshot(next.snap);
      if (viewNow && state.canvas) state.canvas.view = viewNow;
      markEdited();
      emit();
      persist();
      return true;
    },

    /* ---------- 전체 교체/로드 ---------- */
    replaceState(nextState, meta) {
      pushHistory((meta && meta.label) || '전체 교체');
      applySnapshot(clone({ items: nextState.items, edges: nextState.edges, canvas: nextState.canvas, questions: nextState.questions, stickies: nextState.stickies || {} }));
      state.rawCaptures = clone(nextState.rawCaptures || []);
      state.settings = Object.assign({}, state.settings, nextState.settings || {});
      state.meta = clone(nextState.meta || state.meta);
      markEdited();
      emit();
      persist();
    },
    /**
     * P1: JSON 백업 가져오기 전용 — 검증을 통과한 상태를 한 번의 Undo 단계로 적용하고
     * 즉시 IndexedDB 에 저장(persistNow) + 전체 렌더(emit)한다.
     */
    importState(nextState, meta) {
      pushHistory((meta && meta.label) || 'JSON 가져오기');
      applySnapshot(clone({ items: nextState.items || {}, edges: nextState.edges || [], canvas: nextState.canvas || createEmptyState().canvas, questions: nextState.questions || [], stickies: nextState.stickies || {} }));
      state.rawCaptures = clone(nextState.rawCaptures || []);
      state.settings = Object.assign({}, createEmptyState().settings, clone(nextState.settings || {}));
      ensureUiSettings();
      state.meta = clone(nextState.meta || { createdAt: clock().toISOString(), seed: null });
      state.version = VERSION;
      markEdited();
      persistNow();
      emit();
      return state;
    },
    /**
     * P1 실시간 동기화: 다른 기기에서 온 상태를 히스토리 없이 반영한다.
     *  - 항목·연결·캔버스·질문·원문·메타는 원격 것을 쓰고, 기기별 UI 설정(mobilePreview 등)은 로컬을 유지한다.
     *  - 즉시 IndexedDB 저장 + emit(전체 렌더).
     */
    applyRemoteState(nextState, meta) {
      const localSettings = state.settings;
      applySnapshot(clone({ items: nextState.items || {}, edges: nextState.edges || [], canvas: nextState.canvas || createEmptyState().canvas, questions: nextState.questions || [], stickies: nextState.stickies || {} }));
      state.rawCaptures = clone(nextState.rawCaptures || []);
      state.meta = clone(nextState.meta || state.meta);
      state.settings = localSettings; // PC/모바일 보기 등 기기별 UI 설정은 덮어쓰지 않는다
      // 2차: 사용자별 설정(글자 크기·완료 표시·보기 필터·위젯 배치·패널 너비)은 계정 동기화 대상
      const remoteSettings = (nextState && nextState.settings) || {};
      if (localSettings && remoteSettings.uiFontScale !== undefined) localSettings.uiFontScale = normalizeUiFontScale(remoteSettings.uiFontScale);
      if (localSettings && remoteSettings.doneDisplay !== undefined) {
        localSettings.doneDisplay = normalizeDoneDisplay(remoteSettings.doneDisplay);
        localSettings.pcShowDone = localSettings.doneDisplay !== 'hide';
      }
      if (localSettings && remoteSettings.canvasFilter !== undefined) localSettings.canvasFilter = normalizeCanvasFilter(remoteSettings.canvasFilter);
      if (localSettings && remoteSettings.todayLayout !== undefined) localSettings.todayLayout = normalizeTodayLayout(remoteSettings.todayLayout);
      if (localSettings && Number.isFinite(Number(remoteSettings.detailPanelWidth))) localSettings.detailPanelWidth = Number(remoteSettings.detailPanelWidth);
      state.version = VERSION;
      if (meta && typeof meta.rev === 'number' && state.meta) state.meta.remoteRev = meta.rev;
      archiveStaleDone();
      persistNow();
      emit();
      return state;
    },
    loadState(loaded) {
      // 저장본 복원: history 초기화
      const merged = Object.assign(createEmptyState(), loaded || {});
      if (!merged.items) merged.items = {};
      if (!Array.isArray(merged.edges)) merged.edges = [];
      if (!merged.canvas) merged.canvas = createEmptyState().canvas;
      if (!merged.canvas.nodes) merged.canvas.nodes = {};
      if (!Array.isArray(merged.canvas.groups)) merged.canvas.groups = [];
      if (!merged.canvas.view) merged.canvas.view = { zoom: 1, panX: 24, panY: 16 };
      if (!merged.canvas.connectModeVersion) {
        merged.canvas.connectType = 'auto';
        merged.canvas.connectModeVersion = 1;
      }
      if (merged.canvas.connectType !== 'auto' && !EDGE_TYPES[merged.canvas.connectType]) merged.canvas.connectType = 'auto';
      if (!merged.canvas.areas || typeof merged.canvas.areas !== 'object') merged.canvas.areas = { collapsed: {}, positions: {} };
      if (!merged.canvas.areas.collapsed || typeof merged.canvas.areas.collapsed !== 'object') merged.canvas.areas.collapsed = {};
      if (!merged.canvas.areas.positions || typeof merged.canvas.areas.positions !== 'object') merged.canvas.areas.positions = {};
      merged.canvas.workspace = normalizeWorkspace(merged.canvas.workspace);
      if (!Array.isArray(merged.questions)) merged.questions = [];
      if (!Array.isArray(merged.rawCaptures)) merged.rawCaptures = [];
      merged.stickies = normalizeStickies(merged.stickies);
      migrateLegacyStickiesToNotes(merged, clock);
      if (!merged.settings) merged.settings = createEmptyState().settings;
      const def = createEmptyState().settings;
      merged.settings.uiFontScale = normalizeUiFontScale(merged.settings.uiFontScale);
      merged.settings.theme = normalizeTheme(merged.settings.theme);
      merged.settings.doneDisplay = normalizeDoneDisplay(merged.settings.doneDisplay);
      merged.settings.pcShowDone = merged.settings.doneDisplay !== 'hide';
      merged.settings.canvasFilter = normalizeCanvasFilter(merged.settings.canvasFilter);
      merged.settings.todayLayout = normalizeTodayLayout(merged.settings.todayLayout);
      merged.settings.homeWorkspace = normalizeHomeWorkspace(merged.settings.homeWorkspace);
      if (!Number.isFinite(Number(merged.settings.detailPanelWidth))) merged.settings.detailPanelWidth = def.detailPanelWidth;
      if (!merged.settings.leftCollapsedProjects || typeof merged.settings.leftCollapsedProjects !== 'object') merged.settings.leftCollapsedProjects = {};
      state = merged;
      history.past = [];
      history.future = [];
      emit();
      return state;
    },
    /**
     * 16절 캔버스 전체 초기화 — 모든 작업·프로젝트·연결·포스트잇·알림을 삭제하고 빈 캔버스로 만든다.
     *  - 사용자 설정(글자 크기·완료 표시·보기 필터·알림 방식·동기화 코드 등 settings)은 그대로 보존한다.
     *  - Undo 1단계로 되돌릴 수 있다.
     */
    clearAllData(meta) {
      pushHistory((meta && meta.label) || '캔버스 전체 초기화');
      const fresh = createEmptyState();
      const keptSettings = Object.assign({}, clone(state.settings || {}), {
        activeFilter: null,
        leftCollapsed: false,
        pcView: (state.settings && state.settings.pcView) || 'canvas',
      });
      applySnapshot(clone({ items: {}, edges: [], canvas: fresh.canvas, questions: [], stickies: {} }));
      state.rawCaptures = [];
      state.settings = Object.assign({}, fresh.settings, keptSettings);
      ensureUiSettings();
      state.meta = { createdAt: (state.meta && state.meta.createdAt) || clock().toISOString(), updatedAt: clock().toISOString(), seed: 'cleared' };
      markEdited();
      emit();
      persistNow();
      return state;
    },
    /**
     * r24: 할 일 초기화 — 일반 할 일(type==='task' && category!=='project')만 모두 삭제한다.
     *  - 프로젝트(category==='project')·메모(type==='note', 포스트잇 포함)·홈/캔버스 위젯 배치는 그대로 유지.
     *  - 삭제된 할 일의 연결선·캔버스 노드는 정리하고, 노드에 붙어 있던 포스트잇은 떼어내 보존한다.
     *  - 프로젝트 진행률·자동 완료 상태를 재계산하며 Undo 1단계로 되돌릴 수 있다.
     */
    resetTasksOnly(opts) {
      const o = opts || {};
      return commit(
        (s) => {
          const targets = Object.values(s.items).filter((it) => it && it.type === 'task' && it.category !== 'project');
          if (!targets.length) return 0;
          const set = new Set(targets.map((it) => it.id));
          const parents = new Set();
          for (const e of s.edges || []) {
            if (e.type !== 'parent_child') continue;
            if (set.has(e.to) && s.items[e.from] && !set.has(e.from)) parents.add(e.from);
          }
          for (const id of set) delete s.items[id];
          s.edges = (s.edges || []).filter((e) => !set.has(e.from) && !set.has(e.to));
          for (const n of Object.values(s.canvas.nodes || {})) {
            if (set.has(n.itemId)) {
              detachStickiesFromNodeInState(s, n.id);
              delete s.canvas.nodes[n.id];
              for (const g of s.canvas.groups || []) g.nodeIds = g.nodeIds.filter((nid) => nid !== n.id);
            }
          }
          s.canvas.groups = (s.canvas.groups || []).filter((g) => g.nodeIds.length > 0);
          for (const q of s.questions || []) if (q.linkedItemId && set.has(q.linkedItemId)) q.linkedItemId = null;
          for (const pid of parents) recomputeAncestorsFrom(pid);
          if (s.settings && s.settings.pcActiveProject && set.has(s.settings.pcActiveProject)) s.settings.pcActiveProject = null;
          return targets.length;
        },
        { label: o.label || '할 일 초기화' }
      );
    },
    /**
     * r24: 데이터 초기화 — 할 일·프로젝트·메모(포스트잇)·연결선·알림 등 모든 데이터를 삭제해 빈 상태로 만든다.
     *  - 홈·캔버스 위젯 배치(workspace)와 줌/시점(view)·사용자 설정은 그대로 유지한다.
     *  - Undo 1단계로 되돌릴 수 있다.
     */
    resetDataKeepLayout(opts) {
      const o = opts || {};
      return commit(
        (s) => {
          s.items = {};
          s.edges = [];
          s.questions = [];
          s.stickies = {};
          s.rawCaptures = [];
          if (s.canvas) {
            s.canvas.nodes = {};
            s.canvas.groups = [];
            s.canvas.areas = { collapsed: {}, positions: {} };
          }
          if (s.settings) {
            s.settings.activeFilter = null;
            s.settings.leftCollapsedProjects = {};
            s.settings.pcActiveProject = null;
          }
          s.meta = Object.assign({}, s.meta || {}, { updatedAt: clock().toISOString(), seed: 'cleared' });
          return true;
        },
        { label: o.label || '데이터 초기화' }
      );
    },
    /**
     * r24: 전체 초기화 — 모든 데이터 + 홈·캔버스 위젯 배치·줌/시점까지 처음 상태로 되돌린다.
     *  - 글자 크기·테마·알림 방식 같은 사용자 설정은 그대로 유지한다.
     *  - Undo 1단계로 되돌릴 수 있다.
     */
    resetAll(opts) {
      const o = opts || {};
      return commit(
        (s) => {
          s.items = {};
          s.edges = [];
          s.questions = [];
          s.stickies = {};
          s.rawCaptures = [];
          if (s.canvas) {
            s.canvas.nodes = {};
            s.canvas.groups = [];
            s.canvas.areas = { collapsed: {}, positions: {} };
            s.canvas.workspace = defaultWorkspaceState();
            s.canvas.view = { zoom: 1, panX: 24, panY: 16 };
          }
          if (s.settings) {
            s.settings.homeWorkspace = defaultHomeWorkspace();
            s.settings.activeFilter = null;
            s.settings.leftCollapsedProjects = {};
            s.settings.pcActiveProject = null;
          }
          s.meta = Object.assign({}, s.meta || {}, { updatedAt: clock().toISOString(), seed: 'cleared' });
          return true;
        },
        { label: o.label || '전체 초기화' }
      );
    },
    resetTo(seedFn) {
      pushHistory('초기화');
      const fresh = typeof seedFn === 'function' ? seedFn(clock) : createEmptyState();
      applySnapshot(clone({ items: fresh.items, edges: fresh.edges, canvas: fresh.canvas, questions: fresh.questions, stickies: fresh.stickies || {} }));
      state.rawCaptures = [];
      state.meta = clone(fresh.meta);
      state.settings.activeFilter = null;
      state.settings.leftCollapsed = false;
      markEdited();
      emit();
      persistNow();
      return state;
    },

    ensureOverviewNodes() {
      const existing=new Set(Object.values(state.canvas.nodes).map(n=>n.itemId));
      const missing=Object.values(state.items).filter(i=>!existing.has(i.id)&&!['archived','cancelled'].includes(i.status));
      if(!missing.length) return 0;
      return commit(s=>{
        for(const it of missing) {
          const pid=getParentIds(s,it.id)[0];
          const pn=pid&&Object.values(s.canvas.nodes).find(n=>n.itemId===pid);
          const pos=pn?computeBranchNodePosition(s,pn.id):findOpenNodePosition(s,72,72);
          const id=uid('nod');
          s.canvas.nodes[id]={id,itemId:it.id,x:pos.x,y:pos.y,locked:false,manual:false,collapsed:false,groupId:null};
        }
        return missing.length;
      },{label:'전체 캔버스 표시'});
    },

    /* ---------- item ---------- */
    addItem(partial, meta) {
      const m = meta || {};
      return commit(
        (s) => {
          const it = blankItem(Object.assign({ source: m.source || 'manual' }, partial), clock);
          s.items[it.id] = it;
          if (m.source === 'nlp') {
            const roots=Object.values(s.items).filter(i=>i.id!==it.id && i.type==='task' && getChildrenIds(s,i.id).length && !getParentIds(s,i.id).length && i.status!=='archived');
            const explicit=roots.filter(i=>it.title.includes(i.title));
            // r22: 날짜·프로젝트 매칭이 안 된 자연어 입력은 현재 선택된 프로젝트(settings.pcActiveProject)에
            // 몰래 붙이지 않는다 — 일반 '미정' 할 일(task, 날짜 없음)로 저장되어 홈 미정 카드·캔버스 위젯 양쪽에 나온다.
            const active=explicit.length===1?explicit[0]:null;
            const parent=active && active.type==='task' && active.status!=='archived' && active.id!==it.id ? active : null;
            if(parent) rawEdge(s,parent.id,it.id,'parent_child');
            const pn=parent && Object.values(s.canvas.nodes).find(n=>n.itemId===parent.id);
            const pos=pn ? computeBranchNodePosition(s,pn.id) : findOpenNodePosition(s,72,72);
            const id=uid('nod');
            s.canvas.nodes[id]={id,itemId:it.id,x:pos.x,y:pos.y,locked:false,manual:false,collapsed:false,groupId:null};
            if(parent) recomputeAncestorsFrom(it.id);
          }
          return it;
        },
        { label: m.label || '항목 추가' }
      );
    },
    updateItem(id, patch, meta) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          // 날짜를 새로 정하면 '이번 주 안' 같은 기간 표시는 해제한다
          if ('dueAt' in patch && !('duePeriod' in patch) && patch.dueAt !== it.dueAt) it.duePeriod = null;
          Object.assign(it, patch, { updatedAt: clock().toISOString() });
          if (it.type === 'note' && 'memo' in patch && !('title' in patch)) applyNoteTitleFromMemo(it);
          return it;
        },
        { label: (meta && meta.label) || '항목 수정' }
      );
    },
    toggleImportant(id) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return;
          it.important = !it.important;
          it.priority = it.important ? 'high' : 'normal';
          it.updatedAt = clock().toISOString();
        },
        { label: '중요 표시' }
      );
    },
    /**
     * 인라인 속성 편집 전용: category / status / scheduledAt / dueAt / important / title / note 를
     * 한 번의 Undo 단계로 검증·적용한다.
     *  - title: 문자열만 허용, trim 후 공백이면 거부
     *  - note: 문자열만 허용(빈 문자열로 지우기 가능). 기존 데이터 모델의 memo 필드에 저장한다.
     *    (`memo` 키로도 같은 필드를 받는다 — 하위 호환)
     *  - status 가 done 이면 체크박스(toggleDone)와 동일하게 하위 leaf 까지 완료(선택/보관/취소 제외)
     *  - 그 외 상태는 setStatus 와 동일하게 completedAt·autoDone·상위 진행률을 재계산
     * 반환: { ok, item, changed } 또는 { ok:false, reason }
     */
    updateItemProperties(id, patch, meta) {
      const p = patch || {};
      const it0 = state.items[id];
      if (!it0) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
      const clean = {};
      if ('category' in p) {
        if (!CATEGORY_LABEL[p.category]) return { ok: false, reason: '알 수 없는 카테고리입니다.' };
        clean.category = p.category;
      }
      if ('status' in p) {
        if (!STATUS_LABEL[p.status]) return { ok: false, reason: '알 수 없는 상태입니다.' };
        clean.status = p.status;
      }
      if ('title' in p) {
        if (typeof p.title !== 'string') return { ok: false, reason: '제목은 문자열이어야 합니다.' };
        const t = p.title.trim();
        if (!t) return { ok: false, reason: '제목은 비워 둘 수 없습니다.' };
        clean.title = t;
      }
      if ('note' in p || 'memo' in p) {
        const rawNote = 'note' in p ? p.note : p.memo;
        if (typeof rawNote !== 'string') return { ok: false, reason: '메모는 문자열이어야 합니다.' };
        clean.memo = rawNote;
      }
      for (const key of ['scheduledAt', 'dueAt']) {
        if (!(key in p)) continue;
        const raw = p[key];
        if (raw === null || raw === undefined || raw === '') {
          clean[key] = null;
          continue;
        }
        const s = String(raw).trim();
        const d = parseDateStr(s);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !d || toDateStr(d) !== s) {
          return { ok: false, reason: '날짜는 YYYY-MM-DD 형식이어야 합니다.' };
        }
        clean[key] = s;
      }
      if ('priority' in p) {
        if (!['low','normal','high'].includes(p.priority)) return { ok:false, reason:'알 수 없는 중요도입니다.' };
        clean.priority = p.priority;
        clean.important = p.priority === 'high';
      } else if ('important' in p) { clean.important = !!p.important; clean.priority = clean.important ? 'high' : 'normal'; }
      if ('recurrence' in p) {
        const rv = p.recurrence === '' ? null : p.recurrence;
        if (rv !== null && !RECURRENCE_LABEL[rv]) return { ok: false, reason: '알 수 없는 반복 주기입니다.' };
        clean.recurrence = rv;
      }

      const keys = Object.keys(clean);
      if (!keys.length) return { ok: true, item: it0, changed: false };
      if (!keys.some((k) => it0[k] !== clean[k])) return { ok: true, item: it0, changed: false };

      const item = commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          const nowIso = clock().toISOString();
          if ('title' in clean) it.title = clean.title;
          if ('memo' in clean) { it.memo = clean.memo; if (it.type === 'note' && !('title' in clean)) applyNoteTitleFromMemo(it); }
          if ('category' in clean) it.category = clean.category;
          if ('important' in clean) it.important = clean.important;
          if ('priority' in clean) it.priority = clean.priority;
          if ('scheduledAt' in clean) it.scheduledAt = clean.scheduledAt;
          if ('dueAt' in clean) {
            if (clean.dueAt !== it.dueAt) it.duePeriod = null;
            it.dueAt = clean.dueAt;
          }
          if ('recurrence' in clean) it.recurrence = clean.recurrence;
          if ('status' in clean && clean.status !== it.status) {
            const next = clean.status;
            if (next === 'done') {
              it.status = 'done';
              it.autoDone = false;
              it.completedAt = nowIso;
              spawnNextRecurrence(s, it, nowIso, clock);
              const stack = getChildrenIds(s, id).slice();
              const seen = new Set([id]);
              while (stack.length) {
                const cur = stack.pop();
                if (seen.has(cur)) continue;
                seen.add(cur);
                const ci = s.items[cur];
                if (!ci) continue;
                if (ci.status !== 'archived' && ci.status !== 'cancelled' && ci.status !== 'optional') {
                  ci.status = 'done';
                  ci.completedAt = nowIso;
                  ci.updatedAt = nowIso;
                }
                for (const c of getChildrenIds(s, cur)) stack.push(c);
              }
            } else {
              it.status = next;
              it.autoDone = false;
              it.completedAt = null;
            }
            recomputeAncestorsFrom(id);
          }
          it.updatedAt = nowIso;
          return it;
        },
        { label: (meta && meta.label) || '항목 속성 편집' }
      );
      return { ok: true, item, changed: true };
    },
    setStatus(id, status, meta) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return;
          const wasDone = it.status === 'done';
          it.status = status;
          it.autoDone = false;
          it.completedAt = status === 'done' ? clock().toISOString() : null;
          it.updatedAt = clock().toISOString();
          if (status === 'done' && !wasDone) spawnNextRecurrence(s, it, it.completedAt, clock);
          if (status === 'done') {
            // 상위는 leaf 완료 시 자동 동기화
            recomputeAncestorsFrom(id);
          } else {
            recomputeAncestorsFrom(id);
          }
        },
        { label: (meta && meta.label) || '상태 변경' }
      );
    },
    /**
     * 체크 토글: 하위가 있으면 모든 하위 leaf 까지 완료 처리(상위→하위 연동).
     *  - 클릭한 항목 자체는 선택(optional) 상태여도 완료로 전환한다(다시 클릭하면 복원).
     *  - 하위 작업 중 선택(optional)·보관·취소 작업은 건드리지 않는다(진행률에서도 제외).
     */
    toggleDone(id) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          if (it.status === 'archived' || it.status === 'cancelled') return it;
          const nowIso = clock().toISOString();
          const progNow = getProgress(s, id);
          const allDone = it.status === 'done' || !!(progNow && progNow.hasChildren && progNow.total > 0 && progNow.done === progNow.total);
          if (!allDone) {
            // 클릭한 항목 자체는 선택(optional) 상태여도 완료로 전환한다.
            it.status = 'done';
            it.autoDone = false;
            it.completedAt = nowIso;
            it.updatedAt = nowIso;
            // 반복 일정: 완료 기록은 유지하고 다음 날짜의 새 작업을 만든다
            spawnNextRecurrence(s, it, nowIso, clock);
            // 하위 전체 완료 (선택·보관·취소 하위는 제외)
            const stack = getChildrenIds(s, id).slice();
            const seen = new Set([id]);
            while (stack.length) {
              const cur = stack.pop();
              if (seen.has(cur)) continue;
              seen.add(cur);
              const ci = s.items[cur];
              if (!ci) continue;
              // 선택(optional)·보관·취소 작업은 건드리지 않는다 (진행률에서도 제외되므로 부모 완료에 방해되지 않음)
              if (ci.status !== 'archived' && ci.status !== 'cancelled' && ci.status !== 'optional') {
                ci.status = 'done';
                ci.completedAt = nowIso;
                ci.updatedAt = nowIso;
              }
              for (const c of getChildrenIds(s, cur)) stack.push(c);
            }
            recomputeAncestorsFrom(id);
          } else {
            // r39: 대표 체크 해제 → 대표 + 하위 전체 체크 해제(진행 중이던 선택·보관·취소 하위는 유지)
            it.status = 'todo';
            it.autoDone = false;
            it.completedAt = null;
            it.updatedAt = nowIso;
            delete it.celebrated;
            delete it.celebratedAt;
            const stackOff = getChildrenIds(s, id).slice();
            const seenOff = new Set([id]);
            while (stackOff.length) {
              const cur = stackOff.pop();
              if (seenOff.has(cur)) continue;
              seenOff.add(cur);
              const ci = s.items[cur];
              if (!ci) continue;
              if (ci.status === 'done') {
                ci.status = 'todo';
                ci.autoDone = false;
                ci.completedAt = null;
                ci.updatedAt = nowIso;
                delete ci.celebrated;
                delete ci.celebratedAt;
              }
              for (const c of getChildrenIds(s, cur)) stackOff.push(c);
            }
            recomputeAncestorsFrom(id);
          }
          return it;
        },
        { label: '완료 체크' }
      );
    },
    deleteItem(id, meta) {
      return store.deleteItems([id], meta);
    },
    deleteItems(ids, meta) {
      const m = meta || {};
      return commit(
        (s) => {
          // 삭제는 데이터 자체를 실제로 지운다(체크리스트로 되살아나지 않음).
          // withDescendants: 프로젝트 노드 삭제 시 하위 작업도 함께 삭제(Undo 가능).
          const targetSet = new Set(ids);
          if (m.withDescendants) {
            const stack = Array.from(targetSet);
            const seenD = new Set();
            while (stack.length) {
              const cur = stack.pop();
              if (seenD.has(cur)) continue;
              seenD.add(cur);
              for (const cid of getChildrenIds(s, cur)) {
                if (!targetSet.has(cid)) targetSet.add(cid);
                stack.push(cid);
              }
            }
          }
          let n0 = 0;
          for (const id of targetSet) {
            if (!s.items[id]) continue;
            delete s.items[id];
            if (s.stickies && s.stickies[id]) delete s.stickies[id]; // r17: 메모 삭제 시 캔버스 포스트잇도 함께 제거
            n0 += 1;
          }
          if (!n0) return 0;
          const set = targetSet;
          s.edges = s.edges.filter((e) => !set.has(e.from) && !set.has(e.to));
          for (const n of Object.values(s.canvas.nodes)) {
            if (set.has(n.itemId)) {
              detachStickiesFromNodeInState(s, n.id);
              delete s.canvas.nodes[n.id];
              for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== n.id);
            }
          }
          s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
          for (const q of s.questions) {
            if (q.linkedItemId && set.has(q.linkedItemId)) q.linkedItemId = null;
          }
          return n0;
        },
        { label: m.label || '데이터 영구 삭제' }
      );
    },

    /* ---------- 엣지 ---------- */
    tryAddEdge(from, to, type, meta) {
      const check = canAddEdge(state, from, to, type);
      if (!check.ok) return { ok: false, reason: check.reason, edge: null };
      const edge = commit(
        (s) => {
          const e = rawEdge(s, from, to, type);
          if (type === 'parent_child') {
            recomputeAncestorsFrom(to);
            recomputeAncestorsFrom(from);
          }
          return e;
        },
        { label: (meta && meta.label) || '연결 추가' }
      );
      return { ok: true, edge, reason: null };
    },
    trySetEdgeType(edgeId, type) {
      const e = state.edges.find((x) => x.id === edgeId);
      if (!e) return { ok: false, reason: '연결을 찾을 수 없습니다.' };
      const wasParent = e.type === 'parent_child';
      const check = canAddEdge(state, e.from, e.to, type, edgeId);
      if (!check.ok) return { ok: false, reason: check.reason };
      commit(
        (s) => {
          const t = s.edges.find((x) => x.id === edgeId);
          if (t) t.type = type;
          if (type === 'parent_child' || wasParent) {
            recomputeAncestorsFrom(e.to);
            recomputeAncestorsFrom(e.from);
          }
        },
        { label: '연결 유형 변경' }
      );
      return { ok: true, reason: null };
    },
    removeEdge(edgeId) {
      return store.removeEdges([edgeId]);
    },
    removeEdges(edgeIds) {
      return commit(
        (s) => {
          const set = new Set(edgeIds);
          const removed = s.edges.filter((x) => set.has(x.id));
          s.edges = s.edges.filter((x) => !set.has(x.id));
          for (const e of removed) {
            if (e.type === 'parent_child') {
              recomputeAncestorsFrom(e.to);
              recomputeAncestorsFrom(e.from);
            }
          }
        },
        { label: '연결 삭제' }
      );
    },


    /* ---------- 21절 복사·붙여넣기 / 외부 텍스트 / 14절 연결 변경 ---------- */
    copyPayload(nodeIds, stickyIds) {
      return buildCopyPayload(state, { nodeIds, stickyIds });
    },
    pastePayload(payload, opts) {
      const o = opts || {};
      if (!payload || !Array.isArray(payload.nodes) || (!payload.nodes.length && !(payload.stickies || []).length)) {
        return { ok: false, reason: '붙여넣을 내용이 없습니다.' };
      }
      const sz = o.sizes || {};
      const bb = payloadBounds(payload, sz);
      let atX = o.at && Number.isFinite(Number(o.at.x)) ? Number(o.at.x) : (payload.baseX || 0) + 48;
      let atY = o.at && Number.isFinite(Number(o.at.y)) ? Number(o.at.y) : (payload.baseY || 0) + 48;
      if (!o.forcePosition) {
        const rects = [];
        for (const n of Object.values(state.canvas.nodes)) {
          const s = sz[n.itemId] || { w: LAYOUT.nodeW, h: LAYOUT.nodeH };
          rects.push({ x: n.x, y: n.y, w: s.w, h: s.h });
        }
        for (const st of Object.values(state.stickies || {})) rects.push({ x: st.x, y: st.y, w: st.w, h: st.h });
        const overlaps = (x, y) => rects.some((r) => x < r.x + r.w + 16 && x + bb.w + 16 > r.x && y < r.y + r.h + 16 && y + bb.h + 16 > r.y);
        for (let tries = 0; tries < 80 && overlaps(atX, atY); tries++) {
          atX += 48;
          atY += 48;
        }
      }
      const offX = Math.round(atX);
      const offY = Math.round(atY);
      const created = commit(
        (s) => {
          const nowIso = clock().toISOString();
          const idMap = {};
          const createdItemIds = [];
          for (const [oldId, it0] of Object.entries(payload.items || {})) {
            const newId = uid('itm');
            idMap[oldId] = newId;
            const it = Object.assign({}, clone(it0), { id: newId, createdAt: nowIso, updatedAt: nowIso });
            s.items[newId] = it;
            createdItemIds.push(newId);
          }
          const itemToNode = {};
          const createdNodeIds = [];
          for (const pn of payload.nodes || []) {
            const itemId = idMap[pn.itemId];
            if (!itemId) continue;
            const nid = uid('nod');
            s.canvas.nodes[nid] = {
              id: nid,
              itemId,
              x: Math.round(offX + (Number(pn.rx) || 0) - bb.x),
              y: Math.round(offY + (Number(pn.ry) || 0) - bb.y),
              locked: false,
              manual: true,
              collapsed: false,
              groupId: null,
            };
            itemToNode[pn.itemId] = nid;
            createdNodeIds.push(nid);
          }
          for (const e of payload.edges || []) {
            if (!idMap[e.from] || !idMap[e.to]) continue;
            s.edges.push({ id: uid('edg'), from: idMap[e.from], to: idMap[e.to], type: e.type, createdAt: nowIso });
          }
          const createdStickyIds = [];
          for (const ps of payload.stickies || []) {
            let sid = uid('stk');
            let attachedNodeId = null;
            let relX = null;
            let relY = null;
            let x = Math.round(offX + (Number(ps.rx) || 0) - bb.x);
            let y = Math.round(offY + (Number(ps.ry) || 0) - bb.y);
            if (ps.attachedItemId && itemToNode[ps.attachedItemId]) {
              attachedNodeId = itemToNode[ps.attachedItemId];
              const cn = s.canvas.nodes[attachedNodeId];
              const origNode = (payload.nodes || []).find((n) => n.itemId === ps.attachedItemId);
              relX = Number.isFinite(ps.relX) ? ps.relX : origNode ? ps.rx - origNode.rx : 0;
              relY = Number.isFinite(ps.relY) ? ps.relY : origNode ? ps.ry - origNode.ry : 0;
              x = cn.x + relX;
              y = cn.y + relY;
            }
            if (ps.fromNote && ps.note) {
              // r17 P0.1: 메모 포스트잇 복제 = 새 메모 항목 + 같은 id 의 배치(단일 원본 유지)
              const newNote = blankItem({ type: 'note', title: ps.note.title || '메모', memo: ps.note.memo || '', category: ps.note.category || 'idea', source: 'canvas', noteColor: ps.note.noteColor || null }, clock);
              s.items[newNote.id] = newNote;
              createdItemIds.push(newNote.id);
              sid = newNote.id;
              const st2 = blankSticky({ id: sid, color: ps.note.noteColor || ps.color || 'lime', w: ps.w, h: ps.h, attachedNodeId, relX, relY, x, y, collapsed: !!ps.collapsed, autoH: ps.autoH !== false }, clock);
              st2.fromNote = true;
              delete st2.title;
              delete st2.items;
              s.stickies[sid] = st2;
              createdStickyIds.push(sid);
              continue;
            }
            s.stickies[sid] = blankSticky(
              { id: sid, title: ps.title || '', color: ps.color, w: ps.w, h: ps.h, items: ps.items, attachedNodeId, relX, relY, x, y },
              clock
            );
            createdStickyIds.push(sid);
          }
          return { ok: true, nodeIds: createdNodeIds, itemIds: createdItemIds, stickyIds: createdStickyIds, at: { x: offX, y: offY } };
        },
        { label: o.label || '붙여넣기' }
      );
      return created;
    },
    duplicateNodes(nodeIds, opts) {
      const payload = buildCopyPayload(state, { nodeIds, stickyIds: (opts && opts.stickyIds) || [] });
      if (!payload) return { ok: false, reason: '복제할 노드가 없습니다.' };
      return store.pastePayload(payload, Object.assign({ label: '복제' }, opts || {}, { at: { x: payload.baseX + 48, y: payload.baseY + 48 } }));
    },
    /**
     * 14절 드래그로 연결 관계 변경 — 대상 노드 아래로 상위·하위(parent_child) 연결.
     *  - 자기 자신 / 중복 / 순환은 거부. 기존 상위 프로젝트 연결은 새 상위로 바꾼다(프로젝트 소속 변경).
     *  - 노드 위치는 호출자가 별도로 moveNodes 로 함께 저장한다(1커밋은 호출자 배치로 묶음).
     */
    reparentNodes(nodeIds, targetNodeId, opts) {
      const o = opts || {};
      const targetNode = state.canvas.nodes[targetNodeId];
      if (!targetNode) return { ok: false, changed: false, reason: '연결할 대상 노드를 찾을 수 없습니다.' };
      const ids = Array.from(nodeIds || [])
        .map((nid) => state.canvas.nodes[nid] && state.canvas.nodes[nid].itemId)
        .filter(Boolean);
      if (!ids.length) return { ok: false, changed: false, reason: '연결할 노드가 없습니다.' };
      const valid = [];
      for (const itemId of ids) {
        if (itemId === targetNode.itemId) return { ok: false, changed: false, reason: '자기 자신에게는 연결할 수 없습니다.' };
        const parents = getParentIds(state, itemId);
        if (parents.indexOf(targetNode.itemId) !== -1) return { ok: false, changed: false, reason: '이미 연결되어 있습니다.' };
        const check = canAddEdge(state, targetNode.itemId, itemId, 'parent_child');
        if (!check.ok) return { ok: false, changed: false, reason: check.reason };
        valid.push(itemId);
      }
      commit(
        (s) => {
          for (const itemId of valid) {
            const oldParents = getParentIds(s, itemId);
            s.edges = s.edges.filter((e) => !(e.type === 'parent_child' && e.to === itemId));
            rawEdge(s, targetNode.itemId, itemId, 'parent_child');
            for (const op of oldParents) recomputeAncestorsFrom(op);
            recomputeAncestorsFrom(itemId);
            recomputeAncestorsFrom(targetNode.itemId);
          }
        },
        { label: o.label || '연결 변경' }
      );
      return { ok: true, changed: true, itemIds: valid };
    },
    /**
     * 21-4 외부 텍스트 붙여넣기 — 위치별 동작(빈 캔버스/프로젝트 내부/포스트잇 내부).
     *  lines: [{ title, dueAt?, scheduledAt?, category?, important?, memo? }] (NLP 규칙 해석은 nlp.js 에서)
     *  opts: { target: 'canvas'|'project'|'sticky', parentItemId, stickyId, at:{x,y}, sizes, nodeW, nodeH }
     *  전체를 1배치로 묶어 Ctrl+Z 한 번에 취소.
     */
    pasteLines(lines, opts) {
      const o = opts || {};
      const list = (Array.isArray(lines) ? lines : [])
        .map((l) => (typeof l === 'string' ? { title: l } : l))
        .filter((l) => l && String(l.title || '').trim());
      if (!list.length) return { ok: false, reason: '붙여넣을 내용이 없습니다.' };
      const target = o.target === 'project' && state.items[o.parentItemId] ? 'project' : o.target === 'sticky' && state.stickies && state.stickies[o.stickyId] ? 'sticky' : 'canvas';
      const result = { ok: true, target, count: 0, items: [], nodeIds: [], stickyItemIds: [] };
      store.beginBatch(o.label || '텍스트 붙여넣기');
      try {
        if (target === 'project') {
          for (const line of list) {
            const extra = {};
            if (line.dueAt) extra.dueAt = line.dueAt;
            if (line.scheduledAt) extra.scheduledAt = line.scheduledAt;
            if (line.memo) extra.memo = line.memo;
            if (line.important) extra.important = true;
            if (line.category && CATEGORY_LABEL[line.category]) extra.category = line.category;
            const r = store.addSubtask(o.parentItemId, String(line.title).trim(), extra);
            if (r && r.ok) {
              result.items.push(r.item);
              result.count += 1;
            }
          }
        } else if (target === 'sticky') {
          for (const line of list) {
            const r = store.addStickyItem(o.stickyId, String(line.title).trim());
            if (r && r.ok) {
              result.stickyItemIds.push(r.item.id);
              result.count += 1;
            }
          }
        } else {
          const sz = o.sizes || {};
          const nodeW = Number(o.nodeW) || LAYOUT.nodeW + 20;
          const nodeH = Number(o.nodeH) || 110;
          const base = o.at && Number.isFinite(Number(o.at.x)) ? o.at : { x: LAYOUT.originX + 300, y: LAYOUT.originY + 180 };
          for (let i = 0; i < list.length; i++) {
            const line = list[i];
            const col = i % 2;
            const row = Math.floor(i / 2);
            const it = store.addItem(
              {
                title: String(line.title).trim(),
                type: line.type || 'task',
                category: line.category || 'life',
                important: !!line.important,
                dueAt: line.dueAt || null,
                scheduledAt: line.scheduledAt || null,
                memo: line.memo || '',
                source: 'paste',
              },
              { source: 'paste', label: o.label || '텍스트 붙여넣기' }
            );
            const gx = base.x + col * (nodeW + Math.max(100, LAYOUT.freeGap)) - Math.floor(col) * 0;
            const gy = base.y + row * (nodeH + Math.max(100, LAYOUT.freeGap));
            const pos = findOpenNodePosition(state, gx, gy, { w: nodeW, h: nodeH, sizes: sz, gap: 100, margin: 16 });
            const node = store.placeOnCanvas(it.id, pos.x, pos.y, { label: o.label || '텍스트 붙여넣기' });
            if (node) result.nodeIds.push(node.id);
            result.items.push(it);
            result.count += 1;
          }
        }
      } finally {
        store.endBatch();
      }
      return result;
    },

    /* ---------- 캔버스 노드 ---------- */
    placeOnCanvas(itemId, x, y, meta) {
      if (!state.items[itemId]) return null;
      const dup = Object.values(state.canvas.nodes).find((n) => n.itemId === itemId);
      if (dup) {
        // 이미 올라와 있으면 새 노드를 만들지 않고 그 노드를 돌려준다(동일 itemId 참조).
        return dup;
      }
      return commit(
        (s) => {
          const id = uid('nod');
          const n = { id, itemId, x: Math.round(x), y: Math.round(y), locked: false, manual: true, collapsed: false, groupId: null };
          if (meta && meta.canvasCard) n.canvasCard = true;
          s.canvas.nodes[id] = n;
          return n;
        },
        { label: (meta && meta.label) || '캔버스에 노드 배치' }
      );
    },
    moveNode(nodeId, x, y, opts) {
      const o = opts || {};
      if (o.checkpoint) checkpoint(o.label || '노드 이동');
      const n = state.canvas.nodes[nodeId];
      if (!n || n.locked) return false;
      const dx = Math.round(x) - n.x;
      const dy = Math.round(y) - n.y;
      n.x = Math.round(x);
      n.y = Math.round(y);
      if (o.manual !== false) n.manual = true;
      // 부착된 포스트잇은 상대 위치를 유지하며 부모 노드와 함께 이동한다(5.7/4-3)
      translateAttachedStickiesInState(state, nodeId, dx, dy);
      if (o.defer !== true) {
        markEdited();
        emit();
        persist();
      }
      return true;
    },
    moveNodes(moves, opts) {
      // moves: [{nodeId,x,y}] — 드래그용, checkpoint 는 한 번만
      const o = opts || {};
      if (o.checkpoint) checkpoint(o.label || '노드 이동');
      for (const mv of moves) {
        const n = state.canvas.nodes[mv.nodeId];
        if (!n || n.locked) continue;
        const dx = Math.round(mv.x) - n.x;
        const dy = Math.round(mv.y) - n.y;
        n.x = Math.round(mv.x);
        n.y = Math.round(mv.y);
        if (o.manual !== false) n.manual = true;
        translateAttachedStickiesInState(state, mv.nodeId, dx, dy);
      }
      if (o.defer !== true) {
        markEdited();
        emit();
        persist();
      }
    },
    /** r31: 캔버스 카드 노드 승격/해제 — NLP 등으로 추가돼 숨김 노드만 있던 위젯 작업을 빈 캔버스로 꺼낼 때 표시 노드로 바꾼다 */
    setNodeCanvasCard(nodeId, on, meta) {
      if (!state.canvas.nodes[nodeId]) return null;
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          if (!n) return null;
          if (on) n.canvasCard = true;
          else delete n.canvasCard;
          return n;
        },
        { label: (meta && meta.label) || (on ? '캔버스에 배치' : '캔버스 카드 해제') }
      );
    },
    setNodeLocked(nodeId, locked) {
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          if (!n) return;
          n.locked = !!locked;
        },
        { label: locked ? '위치 고정' : '위치 고정 해제' }
      );
    },
    setNodesLocked(nodeIds, locked) {
      return commit(
        (s) => {
          let n0 = 0;
          for (const id of nodeIds) {
            const n = s.canvas.nodes[id];
            if (!n) continue;
            n.locked = !!locked;
            n0 += 1;
          }
          return n0;
        },
        { label: locked ? '위치 고정' : '위치 고정 해제' }
      );
    },
    toggleNodeCollapsed(nodeId) {
      const n = state.canvas.nodes[nodeId];
      if (!n) return;
      return commit(
        (s) => {
          const nn = s.canvas.nodes[nodeId];
          if (!nn) return;
          if (nn.collapsed) expandNodeInState(s, nn);
          else collapseNodeInState(s, nn);
        },
        { label: '노드 접기/펼치기' }
      );
    },
    setNodeCollapsed(nodeId, collapsed) {
      const n = state.canvas.nodes[nodeId];
      if (!n) return;
      return commit(
        (s) => {
          const nn = s.canvas.nodes[nodeId];
          if (!nn) return;
          if (collapsed) collapseNodeInState(s, nn);
          else expandNodeInState(s, nn);
        },
        { label: collapsed ? '노드 접기' : '노드 펼치기' }
      );
    },
    setNodesCollapsed(nodeIds, collapsed) {
      return commit(
        (s) => {
          for (const id of nodeIds) {
            const n = s.canvas.nodes[id];
            if (!n) continue;
            if (collapsed) collapseNodeInState(s, n);
            else expandNodeInState(s, n);
          }
        },
        { label: collapsed ? '노드 접기' : '노드 펼치기' }
      );
    },
    removeNodeFromCanvas(nodeId) {
      return this.removeNodesFromCanvas([nodeId]);
    },
    removeNodesFromCanvas(nodeIds) {
      return commit(
        (s) => {
          let n0 = 0;
          for (const nodeId of nodeIds) {
            if (!s.canvas.nodes[nodeId]) continue;
            // 부착 포스트잇은 삭제하지 않고 독립 포스트잇으로 보존 (6-7)
            detachStickiesFromNodeInState(s, nodeId);
            delete s.canvas.nodes[nodeId];
            for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== nodeId);
            n0 += 1;
          }
          s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
          return n0;
        },
        { label: '캔버스에서 노드 제거' }
      );
    },
    groupNodes(nodeIds, title) {
      const ids = nodeIds.filter((id) => state.canvas.nodes[id]);
      if (ids.length < 2) return { ok: false, reason: '그룹은 노드 2개 이상을 선택해야 만들 수 있습니다.' };
      // 이미 다른 그룹에 속한 노드는 빼고
      const fresh = ids.filter((id) => !state.canvas.nodes[id].groupId);
      if (fresh.length < 2) return { ok: false, reason: '이미 그룹에 속한 노드입니다.' };
      const g = commit(
        (s) => {
          const grp = { id: uid('grp'), title: title || `그룹 ${s.canvas.groups.length + 1}`, nodeIds: fresh.slice(), collapsed: false };
          s.canvas.groups.push(grp);
          for (const nid of fresh) s.canvas.nodes[nid].groupId = grp.id;
          return grp;
        },
        { label: '그룹화' }
      );
      return { ok: true, group: g };
    },
    ungroup(groupId) {
      return commit(
        (s) => {
          const g = s.canvas.groups.find((x) => x.id === groupId);
          if (!g) return;
          for (const nid of g.nodeIds) {
            if (s.canvas.nodes[nid]) s.canvas.nodes[nid].groupId = null;
          }
          s.canvas.groups = s.canvas.groups.filter((x) => x.id !== groupId);
        },
        { label: '그룹 해제' }
      );
    },
    toggleGroupCollapsed(groupId) {
      return commit(
        (s) => {
          const g = s.canvas.groups.find((x) => x.id === groupId);
          if (!g) return;
          g.collapsed = !g.collapsed;
        },
        { label: '그룹 접기/펼치기' }
      );
    },
    alignSubtreesInPlace(layout) {
      const lay = layout || {};
      const todayStr = toDateStr(clock());
      return commit(
        (s) => {
          const res = computeInPlaceLayout(s, Object.assign({ today: todayStr }, lay));
          const stickyMoved = res.movedStickies || {};
          let changed = 0;
          for (const [nid, pos] of Object.entries(res.moved)) {
            const node = s.canvas.nodes[nid];
            if (!node || node.locked) continue;
            const dx = pos.x - node.x;
            const dy = pos.y - node.y;
            node.manual = false; // 자동 배치 결과 — 다음 내부 정렬에서도 따라 움직인다
            if (!dx && !dy) continue;
            node.x = pos.x;
            node.y = pos.y;
            // r37: 부착 포스트잇은 정렬 결과(movedStickies)에 있으면 그 좌표로, 없으면 상대 이동만 보정
            for (const st of Object.values(s.stickies || {})) {
              if (st.attachedNodeId !== nid) continue;
              if (stickyMoved[st.id]) continue;
              if (st.locked) continue;
              st.x = Math.round(st.x + dx);
              st.y = Math.round(st.y + dy);
              st.relX = st.x - node.x;
              st.relY = st.y - node.y;
            }
            changed += 1;
          }
          let stickiesChanged = 0;
          for (const [sid, pos] of Object.entries(stickyMoved)) {
            const st = s.stickies[sid];
            if (!st || st.locked) continue;
            if (st.x === pos.x && st.y === pos.y) continue;
            st.x = pos.x;
            st.y = pos.y;
            if (st.attachedNodeId && s.canvas.nodes[st.attachedNodeId]) {
              const pn = s.canvas.nodes[st.attachedNodeId];
              st.relX = st.x - pn.x;
              st.relY = st.y - pn.y;
            }
            stickiesChanged += 1;
          }
          res.changed = changed;
          res.stickiesChanged = stickiesChanged;
          return res;
        },
        { label: '제자리 내부 정렬' }
      );
    },
    autoArrange(layout) {
      const lay = layout || {};
      const todayStr = toDateStr(clock());
      return commit(
        (s) => {
          // r12: 프로젝트 배치와 자유 위젯 정리가 서로의 위치를 바꾸므로(위젯이 프로젝트 자리를 피하면
          // 프로젝트가 다시 위로 올라올 수 있다) 변화가 없을 때까지 최대 4회 수렴시킨다 → 첫 실행에도 결정적.
          const total = { moved: {}, skipped: [], widgets: {}, stickies: {}, areas: null };
          // 자유 위젯의 현재 유효 좌표(패스마다 정리된 위치로 갱신해 다음 패스의 장애물로 쓴다)
          const effWidgets = Array.isArray(lay.widgets) ? lay.widgets.map((w) => (w ? Object.assign({}, w) : w)) : null;
          for (let pass = 0; pass < 4; pass += 1) {
            const passLay = Object.assign({}, lay);
            if (effWidgets) {
              passLay.widgets = effWidgets;
              if (Array.isArray(lay.extraObstacles)) {
                const byId = {};
                effWidgets.forEach((w) => { if (w) byId['ws:' + w.id] = w; });
                passLay.extraObstacles = lay.extraObstacles.map((r) => {
                  const w = r && byId[r.id];
                  return w ? Object.assign({}, r, { x: w.x, y: w.y }) : r;
                });
              }
            }
            // 사용자의 현지 시간대(store clock) 기준 오늘 날짜로 기한 초과/오늘/예정/미정 분류 — 자정 경과·테스트 시계 반영
            const res = computeAutoLayout(s, Object.assign({ today: todayStr }, passLay));
            let changed = 0;
            for (const [nid, pos] of Object.entries(res.moved)) {
              const node = s.canvas.nodes[nid];
              if (!node) continue;
              const dx = pos.x - node.x;
              const dy = pos.y - node.y;
              if (!dx && !dy) continue;
              node.x = pos.x;
              node.y = pos.y;
              node.manual = false;
              // 부착 포스트잇은 상대 위치를 유지하며 함께 이동
              translateAttachedStickiesInState(s, nid, dx, dy);
              total.moved[nid] = pos;
              changed += 1;
            }
            for (const [sid, off] of Object.entries(res.attachedMoved || {})) {
              const st = s.stickies[sid];
              const pn = st && st.attachedNodeId ? s.canvas.nodes[st.attachedNodeId] : null;
              if (!st || !pn) continue;
              if (st.relX === off.rx && st.relY === off.ry && st.x === Math.round(pn.x + off.rx) && st.y === Math.round(pn.y + off.ry)) continue;
              st.relX = off.rx;
              st.relY = off.ry;
              st.x = Math.round(pn.x + off.rx);
              st.y = Math.round(pn.y + off.ry);
              total.stickies[sid] = { x: st.x, y: st.y };
              changed += 1;
            }
            for (const [sid, pos] of Object.entries(res.movedStickies || {})) {
              const st = s.stickies[sid];
              if (!st) continue;
              if (st.x === pos.x && st.y === pos.y) continue;
              st.x = pos.x;
              st.y = pos.y;
              total.stickies[sid] = pos;
              changed += 1;
            }
            if (res.areas) {
              if (!s.canvas.areas) s.canvas.areas = { collapsed: {}, positions: {} };
              s.canvas.areas.positions = res.areas;
              total.areas = res.areas;
            }
            // r12 커스텀 워크스페이스: 잠금 해제된 자유 위젯·독립 포스트잇은 위치를 존중하되
            // 실제 크기 기준으로 충돌·간격만 최소한으로 정리한다(도킹 패널·잠긴 요소 제외).
            if (Array.isArray(passLay.widgets)) {
              const ws = normalizeWorkspace(s.canvas.workspace);
              const sizes = passLay.sizes || {};
              const stickySizes = passLay.stickySizes || {};
              const projectRects = [];
              for (const n of Object.values(s.canvas.nodes)) {
                const it = s.items[n.itemId];
                if (!it || canvasAreaOfItem(s, n.itemId, todayStr) !== 'projects') continue;
                const sz = sizes[n.id] || { w: LAYOUT.nodeW, h: LAYOUT.nodeH };
                projectRects.push({ x: n.x, y: n.y, w: sz.w, h: sz.h });
                for (const st of Object.values(s.stickies || {})) {
                  if (st.attachedNodeId !== n.id) continue;
                  const ss = stickySizes[st.id] || { w: st.w, h: st.h };
                  const rx = Number.isFinite(st.relX) ? st.relX : st.x - n.x;
                  const ry = Number.isFinite(st.relY) ? st.relY : st.y - n.y;
                  projectRects.push({ x: n.x + (Number.isFinite(rx) ? rx : 0), y: n.y + (Number.isFinite(ry) ? ry : 0), w: ss.w, h: ss.h });
                }
              }
              const items = [];
              for (const w of passLay.widgets) {
                if (!w || w.docked) continue;
                const ww = ws.widgets[w.id];
                if (!ww) continue;
                items.push({ kind: 'widget', id: w.id, x: Math.round(w.x), y: Math.round(w.y), w: w.w, h: w.h, locked: !!ww.locked });
              }
              for (const st of Object.values(s.stickies || {})) {
                if (st.attachedNodeId) continue;
                const ss = stickySizes[st.id] || { w: st.w, h: st.h };
                items.push({ kind: 'sticky', id: st.id, x: st.x, y: st.y, w: ss.w, h: ss.h, locked: !!st.locked });
              }
              const arranged = arrangeFreeElements(projectRects, items, { gap: WS_WIDGET_DEFAULT.gap });
              for (const [id, pos] of Object.entries(arranged.widgets)) {
                const ww = s.canvas.workspace.widgets[id];
                if (!ww) continue;
                ww.x = pos.x;
                ww.y = pos.y;
                s.canvas.workspace.placed = true;
                const ew = effWidgets && effWidgets.find((w) => w && w.id === id);
                if (ew) { ew.x = pos.x; ew.y = pos.y; }
                total.widgets[id] = pos;
                changed += 1;
              }
              for (const [id, pos] of Object.entries(arranged.stickies)) {
                const st = s.stickies[id];
                if (!st) continue;
                st.x = pos.x;
                st.y = pos.y;
                total.stickies[id] = pos;
                changed += 1;
              }
            }
            total.skipped = res.skipped || [];
            // 아직 기본 배치(placed=false)라면 위젯 기본 좌표는 '프로젝트 영역 최하단 + 56'을 따라간다.
            // 프로젝트가 이동한 패스에서는 기본 좌표를 다시 계산해 다음 패스가 같은 기준으로 수렴하게 한다.
            if (effWidgets && !s.canvas.workspace.placed) {
              const projSizes = passLay.sizes || {};
              let maxBottom = null;
              for (const n of Object.values(s.canvas.nodes)) {
                const it = s.items[n.itemId];
                if (!it || canvasAreaOfItem(s, n.itemId, todayStr) !== 'projects') continue;
                const sz = projSizes[n.id] || { w: LAYOUT.nodeW, h: LAYOUT.nodeH };
                maxBottom = maxBottom == null ? n.y + sz.h : Math.max(maxBottom, n.y + sz.h);
              }
              const defs2 = defaultWidgetCoords(maxBottom);
              effWidgets.forEach((w) => {
                if (!w || !defs2[w.id]) return;
                if (w.x !== defs2[w.id].x || w.y !== defs2[w.id].y) {
                  w.x = defs2[w.id].x;
                  w.y = defs2[w.id].y;
                  changed += 1;
                }
              });
            }
            if (!changed) break;
          }
          // r16: 화면 고정 위젯 정렬 결과(뷰포트 좌표)를 한 커밋 안에서 함께 저장한다
          if (lay.fixedWidgets && typeof lay.fixedWidgets === 'object') {
            let wsFw = normalizeWorkspace(s.canvas.workspace);
            for (const [id, pos] of Object.entries(lay.fixedWidgets)) {
              const ww = wsFw.widgets[id];
              if (!ww || ww.docked || ww.zoomLinked || ww.locked) continue;
              if (!pos || !Number.isFinite(Number(pos.x)) || !Number.isFinite(Number(pos.y))) continue;
              const nx = Math.round(Number(pos.x)), ny = Math.round(Number(pos.y));
              if (ww.x === nx && ww.y === ny) continue;
              ww.x = nx;
              ww.y = ny;
              wsFw.placed = true;
              total.widgets[id] = { x: nx, y: ny };
            }
            s.canvas.workspace = normalizeWorkspace(wsFw);
            s.canvas.workspace.placed = true;
          }
          return total;
        },
        { label: '전체 정렬' }
      );
    },
    /** 4차 9절: 영역 접기/펼치기 상태 저장 */
    setAreaCollapsed(areaKey, collapsed) {
      if (!CANVAS_AREA_LABEL[areaKey]) return false;
      return commit(
        (s) => {
          if (!s.canvas.areas) s.canvas.areas = { collapsed: {}, positions: {} };
          if (!s.canvas.areas.collapsed) s.canvas.areas.collapsed = {};
          s.canvas.areas.collapsed[areaKey] = !!collapsed;
          return true;
        },
        { label: collapsed ? '영역 접기' : '영역 펼치기' }
      );
    },
    /** 4차 9절: 영역 제목 드래그 — 소속 노드 일괄 이동 + 헤더 위치 저장 */
    moveAreaNodes(areaKey, dx, dy, opts) {
      const o = opts || {};
      const today = o.today || toDateStr(clock());
      if (!dx && !dy) return 0;
      return commit(
        (s) => {
          let n0 = 0;
          for (const n of Object.values(s.canvas.nodes)) {
            const it = s.items[n.itemId];
            if (!it || n.locked) continue;
            if (canvasAreaOfItem(s, n.itemId, today) !== areaKey) continue;
            n.x = Math.round(n.x + dx);
            n.y = Math.round(n.y + dy);
            n.manual = true;
            translateAttachedStickiesInState(s, n.id, dx, dy);
            n0 += 1;
          }
          if (s.canvas.areas && s.canvas.areas.positions && s.canvas.areas.positions[areaKey]) {
            const p = s.canvas.areas.positions[areaKey];
            if (Number.isFinite(Number(p.x))) p.x = Math.round(Number(p.x) + dx);
            if (Number.isFinite(Number(p.y))) p.y = Math.round(Number(p.y) + dy);
          }
          return n0;
        },
        { label: o.label || '영역 이동' }
      );
    },
    /** 4차 16절: 전체 재정렬 없이 해당 영역 노드만 최소 재배치(작업 추가·날짜 변경 시) */
    reflowArea(areaKey, opts) {
      const o = opts || {};
      const today = o.today || toDateStr(clock());
      const targets = Object.values(state.canvas.nodes).filter((n) => state.items[n.itemId] && (areaKey === 'projects' ? canvasAreaOfItem(state, n.itemId, today) === 'projects' : canvasAreaOfItem(state, n.itemId, today) !== 'projects') && !n.locked);
      if (!targets.length) return { ok: false, moved: {}, skipped: [], areas: null };
      return commit(
        (s) => {
          const res = computeAutoLayout(s, Object.assign({}, o, { onlyNodeIds: areaKey === 'projects' ? Object.values(s.canvas.nodes).filter((n) => s.items[n.itemId] && canvasAreaOfItem(s, n.itemId, today) === 'projects' && !n.locked).map((n) => n.id) : targets.map((n) => n.id), today }));
          for (const [nid, pos] of Object.entries(res.moved)) {
            const node = s.canvas.nodes[nid];
            if (!node) continue;
            const dx = pos.x - node.x;
            const dy = pos.y - node.y;
            node.x = pos.x;
            node.y = pos.y;
            translateAttachedStickiesInState(s, nid, dx, dy);
          }
          if (res.areas) {
            if (!s.canvas.areas) s.canvas.areas = { collapsed: {}, positions: {} };
            s.canvas.areas.positions = res.areas;
          }
          return res;
        },
        { label: o.label || '영역 정렬' }
      );
    },
    /**
     * 5차 03·06절: 하단 독립 작업 영역(기한 초과→오늘→예정→미정) 고정 그리드 재배치.
     *  - 프로젝트 영역 최하단 + 120px 에서 시작, 카테고리 열/순서는 좌측 모델(buildUnifiedLeftModel)과 1:1
     *  - 작업 추가·삭제·체크리스트 확장·프로젝트 이동/삭제 뒤 자동 재배치(변경이 없으면 아무것도 하지 않음)
     *  - silent:true 는 히스토리 단계를 만들지 않고 저장만 갱신(자동 재배치용)
     */
    reflowIndependentAreas(opts) {
      const o = opts || {};
      const today = o.today || toDateStr(clock());
      // r31: 사용자가 캔버스의 원하는 자리에 직접 놓은 노드(manual:true — 빈 캔버스 드롭·새 노드·좌측 목록에서 끌어 놓기)는
      //      자동 재배치 대상에서 제외한다. 드롭한 자리에서 딴 데로 끌려가지 않게(위치 고정은 locked, 자동 배치는 manual:false 대상).
      const targets = Object.values(state.canvas.nodes).filter((n) => state.items[n.itemId] && canvasAreaOfItem(state, n.itemId, today) !== 'projects' && !n.locked && !n.manual);
      if (!targets.length) return { ok: false, moved: 0, res: null };
      const res = computeAutoLayout(state, Object.assign({}, o, { onlyNodeIds: targets.map((n) => n.id), today }));
      let changed = 0;
      for (const [nid, pos] of Object.entries(res.moved)) {
        const node = state.canvas.nodes[nid];
        if (node && (node.x !== pos.x || node.y !== pos.y)) changed += 1;
      }
      if (!changed) return { ok: true, moved: 0, res };
      if (!o.silent) checkpoint(o.label || '영역 자동 배치');
      for (const [nid, pos] of Object.entries(res.moved)) {
        const node = state.canvas.nodes[nid];
        if (!node) continue;
        const dx = pos.x - node.x;
        const dy = pos.y - node.y;
        if (!dx && !dy) continue;
        node.x = pos.x;
        node.y = pos.y;
        translateAttachedStickiesInState(state, nid, dx, dy);
      }
      if (res.areas) {
        if (!state.canvas.areas) state.canvas.areas = { collapsed: {}, positions: {} };
        state.canvas.areas.positions = res.areas;
      }
      markEdited();
      emit();
      persist();
      return { ok: true, moved: changed, res };
    },
    /** 5차 04절: 독립 작업을 같은 카테고리 안에서 beforeItemId 위치로 재정렬(드래그 순서 변경) */
    reorderInArea(itemId, beforeItemId) {
      const today = toDateStr(clock());
      if (!state.items[itemId]) return { ok: false, changed: false };
      const cat = canvasAreaOfItem(state, itemId, today);
      if (!cat || cat === 'projects') return { ok: false, changed: false };
      if (beforeItemId === itemId) return { ok: true, changed: false };
      const model = buildUnifiedLeftModel(state, today);
      const catItems = canvasAreaItems(model, cat).filter((x) => x.id !== itemId);
      const ids = catItems.map((x) => x.id);
      const idx = beforeItemId ? ids.indexOf(beforeItemId) : -1;
      if (idx < 0) ids.push(itemId);
      else ids.splice(idx, 0, itemId);
      const catSet = new Set(canvasAreaItems(model, cat).map((x) => x.id));
      const prev = state.settings && Array.isArray(state.settings.leftOrder) ? state.settings.leftOrder.slice() : [];
      const out = [];
      let placed = false;
      for (const id of prev) {
        if (catSet.has(id)) {
          if (!placed) { out.push.apply(out, ids); placed = true; }
        } else out.push(id);
      }
      if (!placed) out.push.apply(out, ids);
      if (out.join('|') === prev.join('|')) return { ok: true, changed: false };
      return commit(
        (s) => {
          s.settings.leftOrder = out;
          return out;
        },
        { label: '작업 순서 변경' }
      );
    },
    /** 4차 12절: 좌측 목록의 모든 독립 작업이 캔버스 실제 노드로 보이도록 누락 노드만 생성·배치 */
    ensureIndependentNodes(opts) {
      const o = opts || {};
      const today = o.today || toDateStr(clock());
      const have = new Set(Object.values(state.canvas.nodes).map((n) => n.itemId));
      const model = buildUnifiedLeftModel(state, today);
      const missing = [].concat(model.overdue, model.today, model.upcoming, model.undated).filter((it) => !have.has(it.id));
      if (!missing.length) return 0;
      return commit(
        (s) => {
          const created = [];
          for (const it of missing) {
            const id = uid('nod');
            s.canvas.nodes[id] = { id, itemId: it.id, x: LAYOUT.originX, y: LAYOUT.originY, locked: false, manual: false, collapsed: false, groupId: null };
            created.push(id);
          }
          const res = computeAutoLayout(s, { onlyNodeIds: created, today, sizes: o.sizes || {} });
          for (const [nid, pos] of Object.entries(res.moved)) {
            s.canvas.nodes[nid].x = pos.x;
            s.canvas.nodes[nid].y = pos.y;
          }
          if (res.areas) {
            if (!s.canvas.areas) s.canvas.areas = { collapsed: {}, positions: {} };
            s.canvas.areas.positions = res.areas;
          }
          return created.length;
        },
        { label: o.label || '독립 작업 노드 배치', system: true, history: false }
      );
    },
    setView(view) {
      Object.assign(state.canvas.view, view);
      emit();
      persist();
    },
    /* ---------- r12: PC 커스텀 워크스페이스(오늘·예정·미정 위젯·도킹) ---------- */
    /** r17 P4.12: 캔버스 오른쪽/하단 도킹 영역 전체 접기·펼치기(개별 위젯 접힘·순서·크기는 유지) */
    setDockCollapsed(side, collapsed, meta) {
      const sd = side === 'bottom' ? 'bottom' : 'right';
      return commit(
        (s) => {
          const ws = normalizeWorkspace(s.canvas.workspace);
          ws.dock[sd].collapsed = !!collapsed;
          s.canvas.workspace = ws;
          return ws;
        },
        { label: (meta && meta.label) || (collapsed ? '도킹 영역 접기' : '도킹 영역 펼치기') }
      );
    },
    setWidgetState(widgetId, patch, opts) {
      const o = opts || {};
      const wsNow = normalizeWorkspace(state.canvas.workspace);
      const known = WS_WIDGET_KEYS.includes(widgetId) || (WS_EXTRA_WIDGET_KEYS.includes(widgetId) && !!wsNow.widgets[widgetId]);
      if (!known) return null;
      if (o.checkpoint) checkpoint(o.label || '위젯 이동');
      return commit(
        (s) => {
          const ws = applyWidgetState(normalizeWorkspace(s.canvas.workspace), widgetId, patch, o);
          s.canvas.workspace = normalizeWorkspace(ws);
          return s.canvas.workspace.widgets[widgetId];
        },
        { label: o.label || '위젯 배치 변경', history: o.history }
      );
    },
    setDockState(side, patch, opts) {
      const o = opts || {};
      if (side !== 'right' && side !== 'bottom') return null;
      return commit(
        (s) => {
          const ws = normalizeWorkspace(s.canvas.workspace);
          if (patch && patch.size != null) {
            const min = WS_WIDGET_DEFAULT.dockMin;
            ws.dock[side].size = Math.round(Math.max(min, Math.min(2000, Number(patch.size) || ws.dock[side].size)));
          }
          if (patch && Array.isArray(patch.order)) {
            const want = patch.order.filter((k, i, a) => !!ws.widgets[k] && a.indexOf(k) === i && ws.widgets[k].docked && ws.widgets[k].dockSide === side);
            for (const k of ws.dock[side].order) if (want.indexOf(k) === -1) want.push(k);
            ws.dock[side].order = want;
            ws.dock[side].tree = null;
            want.forEach((k, i) => { ws.widgets[k].dockOrder = i; });
          }
          if (patch && patch.tree) ws.dock[side].tree = patch.tree;
          s.canvas.workspace = normalizeWorkspace(ws);
          return s.canvas.workspace.dock[side];
        },
        { label: o.label || '도킹 패널 크기 변경', history: o.history }
      );
    },
    /** 레이아웃 초기화 — 위젯·도크·캔버스 보기만 기본값으로. 작업 데이터·완료·계층은 그대로 둔다. */
    resetWorkspaceLayout(opts) {
      const o = opts || {};
      return commit(
        (s) => {
          const prevWs = normalizeWorkspace(s.canvas.workspace);
          const fresh = defaultWorkspaceState();
          // r15: 캔버스에 추가해 둔 홈 위젯(캘린더·타이머·스톱워치)은 유지하되 자유 위치로 되돌린다
          for (const k of WS_EXTRA_WIDGET_KEYS) {
            if (prevWs.widgets[k] && prevWs.widgets[k].present) {
              fresh.widgets[k] = Object.assign({}, prevWs.widgets[k], { docked: false, dockSide: null, dockOrder: 0, dockSize: 0, present: true });
            }
          }
          s.canvas.workspace = normalizeWorkspace(fresh);
          s.canvas.view = { zoom: 1, panX: 24, panY: 16 };
          // r24: 캔버스의 '접기' 상태(영역·노드·그룹)도 레이아웃이므로 함께 초기화한다.
          // 데이터(items·edges·stickies·questions)는 절대 건드리지 않는다.
          if (s.canvas.areas && typeof s.canvas.areas === 'object') s.canvas.areas.collapsed = {};
          for (const n of Object.values(s.canvas.nodes || {})) { if (n) n.collapsed = false; }
          for (const g of s.canvas.groups || []) { if (g) g.collapsed = false; }
          return s.canvas.workspace;
        },
        { label: o.label || '레이아웃 초기화' }
      );
    },

    /* ---------- r15: 홈 자유 위젯 워크스페이스(캔버스와 독립 저장) ---------- */
    setHomeWidgetState(widgetId, patch, opts) {
      const o = opts || {};
      if (!HOME_WIDGET_KEYS.includes(widgetId)) return null;
      if (o.checkpoint) checkpoint(o.label || '홈 위젯 이동');
      return commit(
        (s) => {
          const ws = applyWidgetState(normalizeHomeWorkspace(s.settings.homeWorkspace), widgetId, patch, o);
          s.settings.homeWorkspace = normalizeHomeWorkspace(ws);
          return s.settings.homeWorkspace.widgets[widgetId];
        },
        { label: o.label || '홈 위젯 배치 변경', history: o.history }
      );
    },
    /** 여러 홈 위젯 위치·크기를 한 커밋(Undo 1단계)으로 저장 */
    setHomeWidgetPositions(map, opts) {
      const o = opts || {};
      return commit(
        (s) => {
          let ws = normalizeHomeWorkspace(s.settings.homeWorkspace);
          for (const id of Object.keys(map || {})) {
            if (!HOME_WIDGET_KEYS.includes(id) || !ws.widgets[id]) continue;
            ws = applyWidgetState(ws, id, map[id], {});
          }
          ws.placed = true;
          s.settings.homeWorkspace = normalizeHomeWorkspace(ws);
          return s.settings.homeWorkspace;
        },
        { label: o.label || '홈 위젯 배치 변경', history: o.history }
      );
    },
    setHomeDockState(side, patch, opts) {
      const o = opts || {};
      if (side !== 'right' && side !== 'bottom') return null;
      return commit(
        (s) => {
          const ws = normalizeHomeWorkspace(s.settings.homeWorkspace);
          if (patch && patch.size != null) {
            ws.dock[side].size = Math.round(Math.max(WS_WIDGET_DEFAULT.dockMin, Math.min(2400, Number(patch.size) || ws.dock[side].size)));
          }
          if (patch && patch.order) {
            const want = patch.order.filter((k, i, a) => !!ws.widgets[k] && a.indexOf(k) === i);
            for (const k of ws.dock[side].order) if (want.indexOf(k) === -1) want.push(k);
            ws.dock[side].order = want;
            ws.dock[side].tree = null;
            want.forEach((k, i) => { ws.widgets[k].dockOrder = i; });
          }
          if (patch && patch.tree) ws.dock[side].tree = patch.tree;
          s.settings.homeWorkspace = normalizeHomeWorkspace(ws);
          return s.settings.homeWorkspace.dock[side];
        },
        { label: o.label || '홈 도킹 패널 크기 변경', history: o.history }
      );
    },
    /** r18: 홈 오른쪽 레일(캘린더·집중 도구) 너비 저장 — 240~480px, 새로고침·기기 동기화 유지 */
    setHomeRailWidth(width, opts) {
      const o = opts || {};
      return commit(
        (s) => {
          const ws = normalizeHomeWorkspace(s.settings.homeWorkspace);
          ws.railWidth = clampHomeRailWidth(width);
          s.settings.homeWorkspace = normalizeHomeWorkspace(ws);
          return s.settings.homeWorkspace.railWidth;
        },
        { label: o.label || '홈 오른쪽 영역 너비 조절', history: o.history }
      );
    },
    /** r15: 홈 위젯 배치를 기본으로 복원(작업 데이터·캔버스 배치는 유지) */
    resetHomeLayout(opts) {
      const o = opts || {};
      return commit(
        (s) => {
          s.settings.homeWorkspace = defaultHomeWorkspace();
          return s.settings.homeWorkspace;
        },
        { label: o.label || '홈 위젯 배치 초기화' }
      );
    },

    /* ---------- r15: 홈 위젯을 노드 캔버스에도 표시(캘린더·타이머·스톱워치) ---------- */
    showWidgetOnCanvas(key, opts) {
      const o = opts || {};
      if (!WS_EXTRA_WIDGET_KEYS.includes(key)) return null;
      return commit(
        (s) => {
          const ws = normalizeWorkspace(s.canvas.workspace);
          if (ws.widgets[key]) {
            ws.widgets[key].present = true;
            ws.widgets[key].docked = false;
            ws.widgets[key].dockSide = null;
            ws.placed = true;
          } else {
            const def = defaultWidget(key, { keys: WS_WIDGET_KEYS.concat(WS_EXTRA_WIDGET_KEYS), defaults: Object.assign({}, WS_WIDGET_DEFAULT, CANVAS_EXTRA_WIDGET_DEFAULT) });
            const idx = WS_EXTRA_WIDGET_KEYS.indexOf(key);
            let maxBottom = 440;
            for (const k of WS_WIDGET_KEYS) {
              const w = ws.widgets[k];
              if (w) maxBottom = Math.max(maxBottom, w.y + Math.max(w.h || 0, 120));
            }
            def.x = 72 + idx * (def.w + WS_WIDGET_DEFAULT.gap);
            def.y = Math.round(maxBottom + 56);
            def.present = true;
            ws.widgets[key] = def;
            ws.placed = true;
          }
          s.canvas.workspace = normalizeWorkspace(ws);
          return s.canvas.workspace.widgets[key];
        },
        { label: o.label || `${WS_WIDGET_TITLE_FOR(key)} 캔버스에 표시` }
      );
    },
    hideWidgetFromCanvas(key, opts) {
      const o = opts || {};
      if (!WS_EXTRA_WIDGET_KEYS.includes(key)) return null;
      return commit(
        (s) => {
          const ws = normalizeWorkspace(s.canvas.workspace);
          if (!ws.widgets[key]) return null;
          for (const side of ['right', 'bottom']) {
            ws.dock[side].tree = pruneDockTree(ws.dock[side].tree, ws.dock[side].order.filter((k) => k !== key));
            ws.dock[side].order = dockLeaves(ws.dock[side].tree);
          }
          ws.widgets[key] = Object.assign({}, ws.widgets[key], { present: false, docked: false, dockSide: null });
          s.canvas.workspace = normalizeWorkspace(ws);
          return s.canvas.workspace.widgets[key];
        },
        { label: o.label || `${WS_WIDGET_TITLE_FOR(key)} 캔버스에서 숨기기` }
      );
    },

    /* ---------- r15: 프로젝트 보관함 · 100% 완료 1회 연출 표시 ---------- */
    /**
     * r22 → r25: 완료 비우기 — 한 번의 클릭(커밋 1회 = Undo 1단계)으로 아래를 함께 정리한다.
     *  1) 체크(완료)된 일반 할 일(type==='task' && category!=='project' && status==='done') → archived
     *  2) 체크(완료)된 프로젝트(category==='project' && status==='done') → archived (진행 중 프로젝트는 유지)
     *     · 완료 프로젝트 아래 남은 미완료 하위는 parent_child 연결만 끊어 고립을 막는다.
     *  3) 실제 내용이 없는 빈 메모(type==='note') → 항목·캔버스 포스트잇 배치를 함께 제거
     *  4) 실제 내용이 없는 빈 포스트잇(state.stickies) → 제거
     *  내용이 적힌 메모·포스트잇, 미완료 할 일·프로젝트는 그대로 둔다. 전부 한 Undo 스냅샷으로 복원된다.
     */
    archiveCompletedTasks(meta) {
      const sn = state;
      const doneTaskIds = [];
      const doneProjectIds = [];
      for (const it of Object.values(sn.items || {})) {
        if (!it || it.type !== 'task' || it.status !== 'done') continue;
        if (isProjectItem(it)) doneProjectIds.push(it.id);
        else doneTaskIds.push(it.id);
      }
      const emptyNoteIds = [];
      for (const it of Object.values(sn.items || {})) {
        if (!it || it.type !== 'note' || it.status === 'archived' || it.status === 'cancelled') continue;
        if (isEmptyNoteItem(it)) emptyNoteIds.push(it.id);
      }
      const emptyNoteSet = new Set(emptyNoteIds);
      const emptyStickyIds = [];
      for (const [sid, st] of Object.entries(sn.stickies || {})) {
        if (!st || emptyNoteSet.has(sid)) continue;
        const backedNote = sn.items && sn.items[sid];
        if (st.fromNote && backedNote && backedNote.type === 'note') continue; // 메모 항목과 함께 정리되거나(빈 메모) 유지(내용 있음)
        if (isEmptySticky(st, sn)) emptyStickyIds.push(sid);
      }
      const archivedIds = doneTaskIds.concat(doneProjectIds);
      if (!archivedIds.length && !emptyNoteIds.length && !emptyStickyIds.length) return { count: 0, changed: false };
      const archivedSet = new Set(archivedIds);
      const noteSet = new Set(emptyNoteIds);
      const stickySet = new Set(emptyStickyIds);
      let count = 0;
      commit(
        (s) => {
          const nowIso = clock().toISOString();
          // 보관되는 상위(완료 할 일·완료 프로젝트) 아래의 살아있는 하위 작업이 고립되지 않도록,
          // 남는 하위와의 parent_child 연결은 끊어 독립시킨다.
          const detach = new Set();
          for (const e of s.edges) {
            if (e.type !== 'parent_child' || !archivedSet.has(e.from) || archivedSet.has(e.to)) continue;
            const child = s.items[e.to];
            if (child && child.status !== 'archived' && child.status !== 'cancelled') detach.add(e.id);
          }
          if (detach.size) s.edges = s.edges.filter((e) => !detach.has(e.id));
          const parentIds = new Set();
          for (const id of archivedIds) {
            const it = s.items[id];
            if (!it || it.type !== 'task' || it.status !== 'done') continue;
            for (const pid of getParentIds(s, id)) parentIds.add(pid);
            it.status = 'archived';
            it.archivedAt = nowIso;
            it.updatedAt = nowIso;
            count += 1;
          }
          // 빈 메모는 항목 자체와 캔버스 포스트잇 배치를 함께 제거(내용 없는 포스트잇만 남지 않게)
          for (const id of emptyNoteIds) {
            if (!s.items[id] || s.items[id].type !== 'note') continue;
            delete s.items[id];
            if (s.stickies && s.stickies[id]) delete s.stickies[id];
            count += 1;
          }
          // 내용 없는 레거시 포스트잇도 제거
          for (const sid of emptyStickyIds) {
            if (!s.stickies || !s.stickies[sid]) continue;
            delete s.stickies[sid];
            count += 1;
          }
          if (noteSet.size || stickySet.size) {
            const removed = new Set([...noteSet, ...stickySet]);
            s.edges = s.edges.filter((e) => !removed.has(e.from) && !removed.has(e.to));
            for (const n of Object.values(s.canvas.nodes)) {
              if (removed.has(n.itemId)) delete s.canvas.nodes[n.id];
            }
            for (const q of s.questions || []) {
              if (q.linkedItemId && removed.has(q.linkedItemId)) q.linkedItemId = null;
            }
          }
          // 보관으로 상태가 바뀐 상위(보관 프로젝트 포함)는 되살리지 않는다 — recomputeAncestorsFrom 가 archived 를 건너뛴다.
          for (const pid of parentIds) recomputeAncestorsFrom(pid);
          return count;
        },
        { label: (meta && meta.label) || '완료 항목 비우기' }
      );
      return { count, changed: count > 0 };
    },
    /**
     * r49: 캔버스 '빈 항목 정리' — 제목·내용이 없는 빈 프로젝트/빈 목록/빈 포스트잇을
     * 한 번의 클릭(커밋 1회 = Undo 1단계)으로 모두 제거한다. Ctrl+Z 한 번이면 전부 복원.
     */
    cleanEmptyItems(meta) {
      const found = findEmptyItems(state);
      const counts = found.counts;
      if (!found.total) return { count: 0, changed: false, projects: 0, lists: 0, stickies: 0 };
      const removeItemSet = new Set(found.projectIds.concat(found.listIds, found.noteIds));
      const removeStickyOnly = found.legacyStickyIds.slice();
      commit(
        (s) => {
          const parentIds = new Set();
          for (const id of removeItemSet) {
            for (const pid of getParentIds(s, id)) parentIds.add(pid);
          }
          for (const id of removeItemSet) {
            if (!s.items[id]) continue;
            delete s.items[id];
            if (s.stickies && s.stickies[id]) delete s.stickies[id];
          }
          for (const sid of removeStickyOnly) {
            if (s.stickies && s.stickies[sid]) delete s.stickies[sid];
          }
          if (removeItemSet.size) {
            s.edges = (s.edges || []).filter((e) => !removeItemSet.has(e.from) && !removeItemSet.has(e.to));
            for (const n of Object.values(s.canvas.nodes)) {
              if (removeItemSet.has(n.itemId)) {
                detachStickiesFromNodeInState(s, n.id);
                delete s.canvas.nodes[n.id];
              }
            }
            for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => s.canvas.nodes[nid]);
            s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
            for (const q of s.questions || []) {
              if (q.linkedItemId && removeItemSet.has(q.linkedItemId)) q.linkedItemId = null;
            }
          }
          for (const pid of parentIds) {
            if (s.items[pid]) recomputeAncestorsFrom(pid);
          }
          return found.total;
        },
        { label: (meta && meta.label) || '빈 항목 정리' }
      );
      return { count: found.total, changed: true, projects: counts.projects, lists: counts.lists, stickies: counts.stickies };
    },
    archiveItem(id, meta) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          it.status = 'archived';
          it.archivedAt = clock().toISOString();
          it.updatedAt = it.archivedAt;
          return it;
        },
        { label: (meta && meta.label) || '보관함으로 이동' }
      );
    },
    restoreArchivedItem(id, meta) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          let status = 'todo';
          if (isProjectItem(it)) {
            const pr = getProjectProgress(s, id);
            if (pr && pr.hasChildren && pr.total > 0 && pr.done === pr.total) status = 'done';
          }
          it.status = status;
          it.autoDone = status === 'done';
          it.completedAt = status === 'done' ? (it.completedAt || clock().toISOString()) : null;
          it.archivedAt = null;
          it.updatedAt = clock().toISOString();
          return it;
        },
        { label: (meta && meta.label) || '보관함에서 복원' }
      );
    },
    /** r15: 프로젝트 100% 완료 연출을 이미 보여줬다고 표시(새로고침·화면 이동 시 반복 방지) */
    markProjectCelebrated(id) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          it.celebrated = true;
          it.celebratedAt = clock().toISOString();
          return it;
        },
        { label: '프로젝트 완료 확인', history: false }
      );
    },
    setConnectType(type) {
      if (type !== 'auto' && !EDGE_TYPES[type]) return;
      state.canvas.connectModeVersion = 1;
      state.canvas.connectType = type;
      emit();
      persist();
    },
    setSetting(key, value) {
      state.settings[key] = value;
      if (key === 'doneDisplay') {
        state.settings.doneDisplay = normalizeDoneDisplay(value);
        state.settings.pcShowDone = state.settings.doneDisplay !== 'hide';
      } else if (key === 'pcShowDone') {
        // 11절/13절: 완료 표시는 단일 상태(doneDisplay)로 연동 — 기존 토글도 같은 설정을 갱신한다
        const next = value === false ? 'hide' : state.settings.doneDisplay === 'hide' ? 'dim' : state.settings.doneDisplay || 'dim';
        state.settings.doneDisplay = normalizeDoneDisplay(next);
        state.settings.pcShowDone = state.settings.doneDisplay !== 'hide';
        state.settings[key] = state.settings.pcShowDone;
      } else if (key === 'uiFontScale') {
        state.settings.uiFontScale = normalizeUiFontScale(value);
      } else if (key === 'canvasFilter') {
        state.settings.canvasFilter = normalizeCanvasFilter(value);
      } else if (key === 'showMinimap') {
        // r48: 미니맵 표시 설정은 settings 와 canvas.showMinimap 둘 다 같은 값으로 — 토글이 안 먹힌 원인 수정
        state.settings.showMinimap = value !== false;
        if (state.canvas) state.canvas.showMinimap = value !== false;
      } else if (key === 'todayLayout') {
        state.settings.todayLayout = normalizeTodayLayout(value);
      }
      if (SYNCED_SETTING_KEYS.indexOf(key) !== -1) markEdited();
      emit();
      persist();
    },
    /** 2-2 사용자별 글자 크기 설정(0.9 / 1 / 1.15 / 1.3) — 저장·동기화 */
    setUiFontScale(scale) {
      state.settings.uiFontScale = normalizeUiFontScale(scale);
      markEdited();
      emit();
      persist();
      return state.settings.uiFontScale;
    },
    /** r19/r27: 테마 전환 — 'dark'(기본) | 'light' | 'hybrid' */
    setTheme(theme) {
      state.settings.theme = normalizeTheme(theme);
      markEdited();
      emit();
      persist();
      return state.settings.theme;
    },
    /** 11절 완료 작업 표시 설정 — 모두 보기(show) / 흐리게(dim, 기본) / 숨기기(hide) */
    setDoneDisplay(mode) {
      state.settings.doneDisplay = normalizeDoneDisplay(mode);
      state.settings.pcShowDone = state.settings.doneDisplay !== 'hide';
      markEdited();
      emit();
      persist();
      return state.settings.doneDisplay;
    },
    /** 13절 캔버스 보기 필터 부분 갱신(화면 표시만 변경 — 데이터·위치 불변) */
    updateCanvasFilter(patch, meta) {
      const p = patch || {};
      if ('doneDisplay' in p) {
        state.settings.doneDisplay = normalizeDoneDisplay(p.doneDisplay);
        state.settings.pcShowDone = state.settings.doneDisplay !== 'hide';
      }
      const next = Object.assign({}, state.settings.canvasFilter || {}, p);
      delete next.doneDisplay;
      state.settings.canvasFilter = normalizeCanvasFilter(next);
      markEdited();
      emit();
      persist();
      return state.settings.canvasFilter;
    },
    resetCanvasFilter() {
      state.settings.canvasFilter = normalizeCanvasFilter(null);
      state.settings.doneDisplay = 'dim';
      state.settings.pcShowDone = true;
      markEdited();
      emit();
      persist();
      return state.settings.canvasFilter;
    },
    /** 4절 오늘 보기 위젯 레이아웃 저장(1커밋 = Undo 1단계, 동기화 대상) */
    setTodayLayout(layout, meta) {
      return commit(
        (s) => {
          s.settings.todayLayout = normalizeTodayLayout(layout);
          return s.settings.todayLayout;
        },
        { label: (meta && meta.label) || '위젯 배치 변경' }
      );
    },
    setDetailPanelWidth(width) {
      const w = Math.max(300, Math.min(640, Math.round(Number(width) || 380)));
      state.settings.detailPanelWidth = w;
      markEdited();
      emit();
      persist();
      return w;
    },

    /* ---------- 하위 작업 / 메모→할 일 ---------- */
    addSubtask(parentId, title, extra) {
      const t = String(title || '').trim();
      if (!t) return { ok: false, reason: '제목이 비어 있습니다.' };
      if (!state.items[parentId]) return { ok: false, reason: '상위 항목이 없습니다.' };
      return commit(
        (s) => {
          // 하위 작업은 부모의 'project' 타입을 상속하지 않는다(프로젝트 여부는 저장된 category === 'project' 로만 판단)
          const parentCat = s.items[parentId].category === 'project' ? 'life' : s.items[parentId].category;
          const child = blankItem(Object.assign({ title: t, source: 'subtask', category: parentCat }, extra || {}), clock);
          s.items[child.id] = child;
          rawEdge(s, parentId, child.id, 'parent_child');
          recomputeAncestorsFrom(child.id);
          return { ok: true, item: child };
        },
        { label: '하위 작업 추가' }
      );
    },
    /**
     * P3: 하위 작업(자식 항목)을 같은 노드 안에서 순서 변경하거나 다른 노드(상위 항목)로 옮긴다.
     *  - 순서의 단일 출처는 `state.edges` 의 parent_child 엣지 순서(getChildrenIds 와 동일).
     *  - targetParentId 로 옮기고, beforeItemId 가 있으면 그 형제 바로 앞에, 없으면 맨 뒤에 둔다.
     *  - 다른 상위로 옮길 때는 원래 상위(fromParentId, 없으면 첫 상위)의 parent_child 엣지를 제거한다(다중 상위 중 나머지는 유지).
     *  - 순환(자기 자신/자기 하위로 옮기기)은 canAddEdge 가 거부한다.
     * 반환: { ok, changed, reason?, parentId }
     */
    moveSubtask(itemId, targetParentId, opts) {
      const o = opts || {};
      if (!state.items[itemId] || !state.items[targetParentId]) return { ok: false, changed: false, reason: '항목을 찾을 수 없습니다.' };
      if (itemId === targetParentId) return { ok: false, changed: false, reason: '같은 항목으로는 옮길 수 없습니다.' };
      const parents = getParentIds(state, itemId);
      const sameParent = parents.indexOf(targetParentId) !== -1;
      if (!sameParent) {
        const check = canAddEdge(state, targetParentId, itemId, 'parent_child');
        if (!check.ok) return { ok: false, changed: false, reason: check.reason };
      }
      const fromParentId = o.fromParentId && parents.indexOf(o.fromParentId) !== -1 ? o.fromParentId : sameParent ? targetParentId : parents[0] || null;
      if (o.beforeItemId === itemId) return { ok: true, changed: false, parentId: targetParentId };
      const curChildren = getChildrenIds(state, targetParentId);
      const without = curChildren.filter((cid) => cid !== itemId);
      let nextChildren;
      if (o.beforeItemId && without.indexOf(o.beforeItemId) !== -1) {
        nextChildren = [];
        for (const cid of without) {
          if (cid === o.beforeItemId) nextChildren.push(itemId);
          nextChildren.push(cid);
        }
      } else {
        nextChildren = without.concat([itemId]);
      }
      if (sameParent && nextChildren.join('|') === curChildren.join('|')) return { ok: true, changed: false, parentId: targetParentId };
      commit(
        (s) => {
          let edge = s.edges.find((e) => e.type === 'parent_child' && e.from === targetParentId && e.to === itemId) || null;
          if (!sameParent) {
            s.edges = s.edges.filter((e) => !(e.type === 'parent_child' && e.to === itemId && e.from === fromParentId && e.from !== targetParentId));
          }
          if (edge) {
            s.edges = s.edges.filter((e) => e !== edge);
          } else {
            edge = { id: uid('edg'), from: targetParentId, to: itemId, type: 'parent_child', createdAt: clock().toISOString() };
          }
          edge.from = targetParentId;
          let anchor = null;
          if (o.beforeItemId) {
            anchor = s.edges.find((e) => e.type === 'parent_child' && e.from === targetParentId && e.to === o.beforeItemId) || null;
          }
          if (anchor) {
            s.edges.splice(s.edges.indexOf(anchor), 0, edge);
          } else {
            s.edges.push(edge);
          }
          recomputeAncestorsFrom(itemId);
          recomputeAncestorsFrom(targetParentId);
          if (fromParentId && fromParentId !== targetParentId) recomputeAncestorsFrom(fromParentId);
        },
        { label: o.label || (sameParent ? '하위 작업 순서 변경' : '하위 작업 이동') }
      );
      return { ok: true, changed: true, parentId: targetParentId };
    },
    convertNoteToTask(noteId) {
      return commit(
        (s) => {
          const it = s.items[noteId];
          if (!it) return null;
          it.type = 'task';
          if (it.status === 'archived') it.status = 'todo';
          it.category = it.category === 'idea' ? 'life' : it.category;
          it.updatedAt = clock().toISOString();
          return it;
        },
        { label: '메모를 할 일로 전환' }
      );
    },

    /* ---------- 질문 / AI 알림센터 ---------- */
    addQuestion(q) {
      return commit(
        (s) => {
          return addQuestion(s, q);
        },
        { label: '질문 추가' }
      );
    },
    answerQuestion(id, answer) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.answer = answer;
          q.status = 'answered';
          q.answeredAt = clock().toISOString();
          const action = q.choiceActions && q.choiceActions[answer];
          const item = q.linkedItemId ? s.items[q.linkedItemId] : null;
          if (action && item) {
            if (action.type === 'schedule' && action.date) {
              item.dueAt = action.date;
              item.scheduledAt = action.date;
            }
            if (action.type === 'reschedule-due' && action.date) {
              item.scheduledAt = action.date;
              item.dueAt = action.date;
            }
            if (action.type === 'status' && action.status) {
              item.status = action.status;
              item.completedAt = action.status === 'done' ? clock().toISOString() : null;
              if (action.status !== 'done') item.autoDone = false;
            }
            if (action.type !== 'none') {
              item.updatedAt = clock().toISOString();
              recomputeAncestorsFrom(item.id);
            }
          }
          return q;
        },
        { label: '질문 답변' }
      );
    },
    /**
     * P4 벤토 'AI 확인 대기' 원클릭 — ‘오늘로 확정’.
     *  - bentoQuestionPrimary 로 대표 선택지(‘오늘’ 포함 선택지 → 없으면 첫 선택지)를 골라 답변 처리한다.
     *  - choiceActions 는 answerQuestion 과 같은 규칙으로 적용한다.
     *  - ‘오늘’ 선택지이고 연결된 활성 task/event 가 있으면 실행 예정일을 오늘로 당긴다.
     * 반환: { ok, answer, question } | { ok:false, reason }
     */
    confirmQuestionToday(id) {
      const q0 = state.questions.find((x) => x.id === id);
      if (!q0) return { ok: false, reason: '질문을 찾을 수 없습니다.' };
      if (q0.status !== 'open' && q0.status !== 'snoozed') return { ok: false, reason: '이미 처리된 질문입니다.' };
      const primary = bentoQuestionPrimary(q0);
      const todayStr = toDateStr(clock());
      const nowIso = clock().toISOString();
      commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.answer = primary.answer;
          q.status = 'answered';
          q.answeredAt = nowIso;
          const action = q.choiceActions && q.choiceActions[primary.answer];
          const item = q.linkedItemId ? s.items[q.linkedItemId] : null;
          if (item) {
            const allowed = item.status !== 'archived' && item.status !== 'cancelled' && item.status !== 'done';
            if (allowed && action) {
              if (action.type === 'schedule' && action.date) {
                item.dueAt = action.date;
                item.scheduledAt = action.date;
              }
              if (action.type === 'reschedule-due' && action.date) {
                item.scheduledAt = action.date;
                item.dueAt = action.date;
              }
              if (action.type === 'status' && action.status) {
                item.status = action.status;
                item.completedAt = action.status === 'done' ? nowIso : null;
                if (action.status !== 'done') item.autoDone = false;
              }
              if (action.type !== 'none') item.updatedAt = nowIso;
            }
            if (allowed && primary.isToday && (item.type === 'task' || item.type === 'event') && effectiveDueAt(item) !== todayStr) {
              item.dueAt = todayStr;
              item.scheduledAt = todayStr;
              item.updatedAt = nowIso;
            }
            if (allowed) recomputeAncestorsFrom(item.id);
          }
          return q;
        },
        { label: '질문 오늘로 확정' }
      );
      return { ok: true, answer: primary.answer, question: state.questions.find((x) => x.id === id) };
    },
    /**
     * 기기 안의 데이터만 읽어 새 질문을 만든다.
     * 이미 답했거나 다시 묻지 않기로 한 같은 조건은 반복 생성하지 않고,
     * 대기 중인 로컬 AI 질문은 최대 3개까지만 유지한다.
     */
    generateLocalQuestions(options) {
      const opts = options || {};
      const maxActive = Number.isFinite(opts.maxActive) ? opts.maxActive : 3;
      const maxNew = Number.isFinite(opts.maxNew) ? opts.maxNew : maxActive;
      const existingKeys = new Set(state.questions.map((q) => q.dedupeKey).filter(Boolean));
      const activeGenerated = state.questions.filter(
        (q) => q.source === 'local-ai' && (q.status === 'open' || q.status === 'snoozed')
      ).length;
      const capacity = Math.max(0, Math.min(maxNew, maxActive - activeGenerated));
      if (!capacity) return [];
      const selected = generateLocalQuestionCandidates(state, clock())
        .filter((q) => !existingKeys.has(q.dedupeKey))
        .slice(0, capacity);
      if (!selected.length) return [];
      return commit(
        (s) => selected.map((q) => addQuestion(s, { ...q, createdAt: clock().toISOString() })),
        { label: '로컬 AI 질문 생성' }
      );
    },
    /** mode: 1h | 3h | tomorrow | custom | archive | dismiss */
    snoozeQuestion(id, mode, customUntil) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          const now = clock();
          if (mode === '1h' || mode === '3h') {
            const mins = mode === '1h' ? 60 : 180;
            q.status = 'snoozed';
            q.snoozeUntil = new Date(now.getTime() + mins * 60000).toISOString();
          } else if (mode === 'tomorrow') {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
            q.status = 'snoozed';
            q.snoozeUntil = d.toISOString();
          } else if (mode === 'custom') {
            q.status = 'snoozed';
            q.snoozeUntil = customUntil || new Date(now.getTime() + 3600000).toISOString();
          } else if (mode === 'archive') {
            q.status = 'archived';
            q.snoozeUntil = null;
          } else if (mode === 'dismiss') {
            q.status = 'dismissed';
            q.dismissedPermanently = true;
            q.snoozeUntil = null;
          }
        },
        { label: '질문 보류' }
      );
    },
    restoreQuestion(id) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.status = 'open';
          q.snoozeUntil = null;
        },
        { label: '질문 복원' }
      );
    },
    setRemindMode(id, mode) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.remindMode = mode;
        },
        { label: '알림 방식 변경' }
      );
    },
    /** 지금 울려야 하는 질문(open 이거나 snoozed 인데 snoozeUntil <= now) */
    dueQuestions(nowDate) {
      const now = nowDate || clock();
      return state.questions
        .filter((q) => {
          if (q.status === 'open') return !q.remindAt || new Date(q.remindAt).getTime() <= now.getTime();
          if (q.status === 'snoozed') return q.snoozeUntil && new Date(q.snoozeUntil).getTime() <= now.getTime();
          return false;
        })
        .sort((a, b) => (b.priority || 0) - (a.priority || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
    },
    openQuestionCount(nowDate) {
      const now = nowDate || clock();
      return state.questions.filter((q) => q.status === 'open' || q.status === 'snoozed').filter((q) => {
        if (q.status === 'open') return !q.remindAt || new Date(q.remindAt).getTime() <= now.getTime();
        return q.snoozeUntil && new Date(q.snoozeUntil).getTime() <= now.getTime();
      }).length;
    },

    /* ---------- 포스트잇 (6~8절) ---------- */
    /**
     * r17 P0.1: 메모(item type:'note')를 캔버스 포스트잇으로 배치 — 이미 배치돼 있으면 새로 만들지 않고
     * 같은 포스트잇(id === noteId)을 이동/소속 변경한다(하나의 메모는 캔버스에 하나만).
     */
    placeNoteOnCanvas(noteId, patch, meta) {
      const m = meta || {};
      const p = patch || {};
      return commit(
        (s) => {
          const note = s.items[noteId];
          if (!note || note.type !== 'note') return null;
          let st = s.stickies[noteId];
          if (!st) {
            st = blankSticky(Object.assign({ id: noteId, x: 72, y: 72, w: STICKY_DEFAULT_SIZE.w, h: STICKY_DEFAULT_SIZE.h, collapsed: false, autoH: true }, p, { id: noteId }), clock);
            st.fromNote = true;
            delete st.title;
            delete st.items;
            if (st.attachedNodeId && !s.canvas.nodes[st.attachedNodeId]) st.attachedNodeId = null;
            if (st.attachedNodeId) { const n = s.canvas.nodes[st.attachedNodeId]; st.relX = st.x - n.x; st.relY = st.y - n.y; }
            s.stickies[noteId] = st;
          } else {
            st.fromNote = true;
            if (Number.isFinite(p.x)) st.x = Math.round(p.x);
            if (Number.isFinite(p.y)) st.y = Math.round(p.y);
            if (Number.isFinite(p.w) || Number.isFinite(p.h)) {
              const sz = clampStickySize(Number.isFinite(p.w) ? p.w : st.w, Number.isFinite(p.h) ? p.h : st.h);
              st.w = sz.w; st.h = sz.h;
            }
            if ('collapsed' in p) st.collapsed = !!p.collapsed;
            if ('attachedNodeId' in p) {
              st.attachedNodeId = p.attachedNodeId && s.canvas.nodes[p.attachedNodeId] ? p.attachedNodeId : null;
              if (st.attachedNodeId) { const n = s.canvas.nodes[st.attachedNodeId]; st.relX = st.x - n.x; st.relY = st.y - n.y; }
              else { st.relX = null; st.relY = null; }
            }
            st.updatedAt = clock().toISOString();
          }
          return st;
        },
        { label: m.label || '메모를 캔버스에 배치' }
      );
    },
    /** r17: 포스트잇 명시적 복제 — 메모 항목도 새 id 로 함께 복제한다(의도적 복제만 허용) */
    duplicateNoteSticky(stickyId, offset) {
      return commit(
        (s) => {
          const st = s.stickies[stickyId];
          if (!st || !isNoteSticky(s, stickyId)) return null;
          const note = s.items[stickyId];
          const newNote = blankItem({ type: 'note', title: note.title, memo: note.memo, category: note.category || 'idea', source: note.source || 'canvas', noteColor: note.noteColor }, clock);
          s.items[newNote.id] = newNote;
          const off = Number.isFinite(Number(offset)) ? Number(offset) : 28;
          const nst = blankSticky(Object.assign({}, st, { id: newNote.id, x: st.x + off, y: st.y + off }), clock);
          nst.id = newNote.id;
          nst.fromNote = true;
          delete nst.title;
          delete nst.items;
          nst.attachedNodeId = null; nst.relX = null; nst.relY = null;
          s.stickies[newNote.id] = nst;
          return nst;
        },
        { label: '메모 복제' }
      );
    },
    addSticky(partial, meta) {
      return commit(
        (s) => {
          const st = blankSticky(partial, clock);
          if (st.attachedNodeId) {
            const n = s.canvas.nodes[st.attachedNodeId];
            if (n) {
              st.relX = st.x - n.x;
              st.relY = st.y - n.y;
            } else {
              st.attachedNodeId = null;
              st.relX = null;
              st.relY = null;
            }
          }
          s.stickies[st.id] = st;
          return st;
        },
        { label: (meta && meta.label) || '포스트잇 추가' }
      );
    },
    updateSticky(stickyId, patch, opts) {
      const o = opts || {};
      if (o.checkpoint) checkpoint(o.label || '포스트잇 수정');
      const st = state.stickies[stickyId];
      if (!st) return null;
      const p = patch || {};
      const noteLinked = isNoteSticky(state, stickyId);
      if (typeof p.title === 'string') {
        if (noteLinked) { state.items[stickyId].title = p.title; state.items[stickyId].updatedAt = clock().toISOString(); }
        else st.title = p.title;
      }
      if (Number.isFinite(p.x)) st.x = Math.round(p.x);
      if (Number.isFinite(p.y)) st.y = Math.round(p.y);
      if (Number.isFinite(p.w) || Number.isFinite(p.h)) {
        const sz = clampStickySize(Number.isFinite(p.w) ? p.w : st.w, Number.isFinite(p.h) ? p.h : st.h);
        st.w = sz.w;
        st.h = sz.h;
      }
      if (p.color && STICKY_COLORS[p.color]) {
        st.color = p.color;
        if (noteLinked) { state.items[stickyId].noteColor = p.color; state.items[stickyId].updatedAt = clock().toISOString(); }
      }
      if ('autoH' in p) st.autoH = !!p.autoH;
      if ('collapsed' in p) st.collapsed = !!p.collapsed;
      if ('attachedNodeId' in p) {
        const nid = p.attachedNodeId && state.canvas.nodes[p.attachedNodeId] ? p.attachedNodeId : null;
        st.attachedNodeId = nid;
        if (nid) {
          const n = state.canvas.nodes[nid];
          st.relX = st.x - n.x;
          st.relY = st.y - n.y;
        } else {
          st.relX = null;
          st.relY = null;
        }
      } else if (st.attachedNodeId && state.canvas.nodes[st.attachedNodeId]) {
        const n = state.canvas.nodes[st.attachedNodeId];
        st.relX = st.x - n.x;
        st.relY = st.y - n.y;
      }
      st.updatedAt = clock().toISOString();
      if (o.defer !== true) {
        markEdited();
        emit();
        persist();
      }
      return st;
    },
    /** 5차 07·08절: 메모 접기·펼치기 — 접기 전 크기를 보존하고 펼칠 때 복원한다. */
    toggleStickyCollapsed(stickyId) {
      return commit(
        (s) => {
          const st = s.stickies[stickyId];
          if (!st) return null;
          if (!st.collapsed) {
            st.expandedW = st.w;
            st.expandedH = st.h;
            st.expandedAutoH = st.autoH !== false;
            st.collapsed = true;
          } else {
            st.collapsed = false;
            if (Number.isFinite(st.expandedW)) st.w = clampStickySize(st.expandedW, Number.isFinite(st.expandedH) ? st.expandedH : st.h).w;
            if (Number.isFinite(st.expandedH)) st.h = clampStickySize(st.w, st.expandedH).h;
            if (st.expandedAutoH !== null && st.expandedAutoH !== undefined) st.autoH = !!st.expandedAutoH;
            st.expandedW = null;
            st.expandedH = null;
            st.expandedAutoH = null;
          }
          st.updatedAt = clock().toISOString();
          return st;
        },
        { label: '메모 접기/펼치기' }
      );
    },
    setStickyColor(stickyId, color) {
      if (!STICKY_COLORS[color]) return null;
      return commit(
        (s) => {
          const st = s.stickies[stickyId];
          if (!st) return null;
          st.color = color;
          st.updatedAt = clock().toISOString();
          if (isNoteSticky(s, stickyId)) { s.items[stickyId].noteColor = color; s.items[stickyId].updatedAt = st.updatedAt; }
          return st;
        },
        { label: '포스트잇 색상 변경' }
      );
    },
    attachSticky(stickyId, nodeId) {
      if (!state.canvas.nodes[nodeId]) return null;
      return store.updateSticky(stickyId, { attachedNodeId: nodeId }, { label: '포스트잇 부착' });
    },
    detachSticky(stickyId) {
      return store.updateSticky(stickyId, { attachedNodeId: null }, { label: '포스트잇 부착 해제' });
    },
    resizeSticky(stickyId, rect, opts) {
      const o = opts || {};
      // 한 번의 리사이즈 제스처 = Undo 1단계(드래그 중 defer:true 면 히스토리 없이 화면만 갱신)
      const shouldCheckpoint = o.checkpoint !== undefined ? !!o.checkpoint : o.defer !== true;
      if (shouldCheckpoint) checkpoint(o.label || '포스트잇 크기 조절');
      return store.updateSticky(stickyId, rect || {}, { defer: o.defer, label: o.label || '포스트잇 크기 조절', checkpoint: false });
    },
    deleteSticky(stickyId) {
      return commit(
        (s) => {
          if (!s.stickies[stickyId]) return false;
          delete s.stickies[stickyId];
          return true;
        },
        { label: '포스트잇 삭제' }
      );
    },
    addStickyItem(stickyId, title, opts) {
      const t = String(title == null ? '' : title).trim();
      if (!t) return { ok: false, reason: '빈 항목은 저장하지 않습니다.' };
      const st = state.stickies[stickyId];
      if (!st) return { ok: false, reason: '포스트잇을 찾을 수 없습니다.' };
      const o = opts || {};
      if (isNoteSticky(state, stickyId)) {
        let lines = noteMemoLines(state.items[stickyId].memo);
        if (lines.length === 1 && lines[0].trim() === '') lines = [];
        let at = lines.length;
        const beforeIdx = o.beforeItemId ? noteLineIdxOf(o.beforeItemId) : -1;
        if (beforeIdx >= 0 && beforeIdx <= lines.length) at = beforeIdx;
        commit(
          (s) => {
            const it = s.items[stickyId];
            if (!it) return null;
            let ls = noteMemoLines(it.memo);
            if (ls.length === 1 && ls[0].trim() === '') ls = [];
            ls.splice(at, 0, noteFormatCheckLine(t, !!o.done));
            it.memo = ls.join('\n');
            applyNoteTitleFromMemo(it);
            it.updatedAt = clock().toISOString();
            return it;
          },
          { label: '포스트잇 항목 추가' }
        );
        return { ok: true, item: { id: noteLineId(at), title: t, done: !!o.done } };
      }
      const item = commit(
        (s) => {
          const sitem = normalizeStickyItem({ id: uid('itm'), title: t, done: !!o.done, itemData: null });
          const list = s.stickies[stickyId].items;
          const idx = o.beforeItemId ? list.findIndex((x) => x.id === o.beforeItemId) : -1;
          if (idx >= 0) list.splice(idx, 0, sitem);
          else list.push(sitem);
          s.stickies[stickyId].updatedAt = clock().toISOString();
          return sitem;
        },
        { label: '포스트잇 항목 추가' }
      );
      return { ok: true, item };
    },
    updateStickyItem(stickyId, itemId, patch) {
      const st = state.stickies[stickyId];
      if (!st) return { ok: false, reason: '포스트잇을 찾을 수 없습니다.' };
      const p = patch || {};
      if (isNoteSticky(state, stickyId)) {
        const idx = noteLineIdxOf(itemId);
        const lines0 = noteMemoLines(state.items[stickyId].memo);
        const m0 = idx >= 0 ? NOTE_CHECK_RE.exec(lines0[idx] || '') : null;
        if (!m0) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
        let text = m0[2];
        let done = m0[1].toLowerCase() === 'x';
        if ('title' in p) {
          const t = String(p.title == null ? '' : p.title).trim();
          if (!t) return { ok: false, reason: '항목 제목은 비워 둘 수 없습니다.' };
          text = t;
        }
        if ('done' in p) done = !!p.done;
        commit(
          (s) => {
            const it = s.items[stickyId];
            if (!it) return null;
            const ls = noteMemoLines(it.memo);
            if (!ls[idx] || !NOTE_CHECK_RE.test(ls[idx])) return null;
            ls[idx] = noteFormatCheckLine(text, done);
            it.memo = ls.join('\n');
            applyNoteTitleFromMemo(it);
            it.updatedAt = clock().toISOString();
            return { id: itemId, title: text, done };
          },
          { label: p.label || '포스트잇 항목 수정' }
        );
        return { ok: true };
      }
      const entry = st.items.find((x) => x.id === itemId);
      if (!entry) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
      const clean = {};
      if ('title' in p) {
        const t = String(p.title == null ? '' : p.title).trim();
        if (!t) return { ok: false, reason: '항목 제목은 비워 둘 수 없습니다.' };
        clean.title = t;
      }
      if ('done' in p) clean.done = !!p.done;
      if (!Object.keys(clean).length) return { ok: true, changed: false };
      return commit(
        (s) => {
          const e = s.stickies[stickyId] && s.stickies[stickyId].items.find((x) => x.id === itemId);
          if (!e) return null;
          Object.assign(e, clean);
          s.stickies[stickyId].updatedAt = clock().toISOString();
          return e;
        },
        { label: p.label || '포스트잇 항목 수정' }
      );
    },
    toggleStickyItem(stickyId, itemId) {
      if (isNoteSticky(state, stickyId)) {
        const idx = noteLineIdxOf(itemId);
        const m = idx >= 0 ? NOTE_CHECK_RE.exec(noteMemoLines(state.items[stickyId].memo)[idx] || '') : null;
        if (!m) return false;
        store.updateStickyItem(stickyId, itemId, { done: m[1].toLowerCase() !== 'x', label: '포스트잇 항목 완료 체크' });
        return true;
      }
      const st = state.stickies[stickyId];
      const entry = st && st.items.find((x) => x.id === itemId);
      if (!entry) return false;
      store.updateStickyItem(stickyId, itemId, { done: !entry.done, label: '포스트잇 항목 완료 체크' });
      return true;
    },
    removeStickyItem(stickyId, itemId) {
      if (!state.stickies[stickyId]) return false;
      if (isNoteSticky(state, stickyId)) {
        const idx = noteLineIdxOf(itemId);
        if (idx < 0) return false;
        return commit(
          (s) => {
            const it = s.items[stickyId];
            if (!it) return false;
            const ls = noteMemoLines(it.memo);
            if (!ls[idx] || !NOTE_CHECK_RE.test(ls[idx])) return false;
            ls.splice(idx, 1);
            it.memo = ls.join('\n');
            applyNoteTitleFromMemo(it);
            it.updatedAt = clock().toISOString();
            return true;
          },
          { label: '포스트잇 항목 삭제' }
        );
      }
      return commit(
        (s) => {
          const stk = s.stickies[stickyId];
          const before = stk.items.length;
          stk.items = stk.items.filter((x) => x.id !== itemId);
          stk.updatedAt = clock().toISOString();
          return stk.items.length !== before;
        },
        { label: '포스트잇 항목 삭제' }
      );
    },
    reorderStickyItem(stickyId, itemId, beforeItemId) {
      const st = state.stickies[stickyId];
      if (!st) return { ok: false, changed: false, reason: '포스트잇을 찾을 수 없습니다.' };
      if (isNoteSticky(state, stickyId)) {
        const ls0 = noteMemoLines(state.items[stickyId].memo);
        const from = noteLineIdxOf(itemId);
        const to = beforeItemId ? noteLineIdxOf(beforeItemId) : -1;
        if (from < 0 || !ls0[from] || !NOTE_CHECK_RE.test(ls0[from])) return { ok: false, changed: false, reason: '항목을 찾을 수 없습니다.' };
        const cur = noteChecklistOf(state.items[stickyId].memo).map((r) => r.lineIdx);
        if (to === from) return { ok: true, changed: false };
        const without = cur.filter((i) => i !== from);
        let next = without.slice();
        if (to >= 0 && without.indexOf(to) !== -1) {
          next = [];
          for (const i of without) { if (i === to) next.push(from); next.push(i); }
        } else {
          next = without.concat([from]);
        }
        if (next.join('|') === cur.join('|')) return { ok: true, changed: false };
        commit(
          (s) => {
            const it = s.items[stickyId];
            if (!it) return;
            const ls = noteMemoLines(it.memo);
            const texts = next.map((i) => ls[i]);
            cur.forEach((lineIdx, k) => { ls[lineIdx] = texts[k]; });
            it.memo = ls.join('\n');
            applyNoteTitleFromMemo(it);
            it.updatedAt = clock().toISOString();
          },
          { label: '포스트잇 항목 순서 변경' }
        );
        return { ok: true, changed: true };
      }
      const cur = st.items.map((x) => x.id);
      if (cur.indexOf(itemId) === -1) return { ok: false, changed: false, reason: '항목을 찾을 수 없습니다.' };
      if (beforeItemId === itemId) return { ok: true, changed: false };
      const without = cur.filter((x) => x !== itemId);
      let next = without.slice();
      if (beforeItemId && without.indexOf(beforeItemId) !== -1) {
        next = [];
        for (const id of without) {
          if (id === beforeItemId) next.push(itemId);
          next.push(id);
        }
      } else {
        next = without.concat([itemId]);
      }
      if (next.join('|') === cur.join('|')) return { ok: true, changed: false };
      commit(
        (s) => {
          const stk = s.stickies[stickyId];
          const map = new Map(stk.items.map((x) => [x.id, x]));
          stk.items = next.map((id) => map.get(id)).filter(Boolean);
          stk.updatedAt = clock().toISOString();
        },
        { label: '포스트잇 항목 순서 변경' }
      );
      return { ok: true, changed: true };
    },
    /**
     * 포스트잇 체크리스트 항목 → 정식 작업(작업 노드 또는 프로젝트 내부 체크리스트)
     *  - 같은 id 를 그대로 item.id 로 사용(단일 ID 보존, 중복 없음)
     *  - itemData 가 있으면 메모·날짜·중요도·첨부 등 기존 작업 정보를 복원한다(6-6)
     *  - opts.parentItemId 가 있으면 그 프로젝트의 내부 체크리스트 항목으로 들어간다
     *  - 없으면 (x, y) 위치에 독립 작업 노드로 생성한다
     */
    stickyItemToTask(stickyId, itemId, x, y, opts) {
      const o = opts || {};
      const st = state.stickies[stickyId];
      if (!st) return { ok: false, reason: '포스트잇을 찾을 수 없습니다.' };
      if (isNoteSticky(state, stickyId)) {
        const idx = noteLineIdxOf(itemId);
        const ls0 = noteMemoLines(state.items[stickyId].memo);
        const m0 = idx >= 0 ? NOTE_CHECK_RE.exec(ls0[idx] || '') : null;
        if (!m0) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
        const titleText = String(m0[2] || '').trim();
        if (!titleText) return { ok: false, reason: '빈 항목은 작업으로 바꿀 수 없습니다.' };
        if (o.parentItemId && !state.items[o.parentItemId]) return { ok: false, reason: '대상 작업을 찾을 수 없습니다.' };
        const wasDone = m0[1].toLowerCase() === 'x';
        return commit(
          (s) => {
            const itNote = s.items[stickyId];
            const ls = noteMemoLines(itNote.memo);
            if (!ls[idx] || !NOTE_CHECK_RE.test(ls[idx])) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
            ls.splice(idx, 1);
            itNote.memo = ls.join('\n');
            applyNoteTitleFromMemo(itNote);
            itNote.updatedAt = clock().toISOString();
            const task = blankItem({ source: 'memo', category: 'life', title: titleText, type: 'task' }, clock);
            if (wasDone) { task.status = 'done'; task.completedAt = clock().toISOString(); }
            s.items[task.id] = task;
            if (o.parentItemId) {
              rawEdge(s, o.parentItemId, task.id, 'parent_child');
              recomputeAncestorsFrom(task.id);
              recomputeAncestorsFrom(o.parentItemId);
            } else {
              const nid = uid('nod');
              s.canvas.nodes[nid] = {
                id: nid, itemId: task.id,
                x: Math.round(Number.isFinite(x) ? x : 72), y: Math.round(Number.isFinite(y) ? y : 72),
                locked: false, manual: true, collapsed: false, groupId: null,
              };
            }
            return { ok: true, item: task };
          },
          { label: o.label || '포스트잇 항목을 작업으로 전환' }
        );
      }
      const entry0 = st.items.find((it) => it.id === itemId);
      if (!entry0) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
      if (state.items[itemId]) return { ok: false, reason: '이미 작업으로 존재하는 항목입니다.' };
      if (o.parentItemId && !state.items[o.parentItemId]) return { ok: false, reason: '대상 작업을 찾을 수 없습니다.' };
      return commit(
        (s) => {
          const stk = s.stickies[stickyId];
          const idx = stk.items.findIndex((it) => it.id === itemId);
          if (idx === -1) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
          const entry = stk.items[idx];
          stk.items.splice(idx, 1);
          stk.updatedAt = clock().toISOString();
          const src = entry.itemData ? clone(entry.itemData) : {};
          const partial = Object.assign({ source: 'sticky', category: 'life' }, src, {
            id: entry.id,
            title: entry.title,
            type: src.type && src.type !== 'note' ? src.type : 'task',
          });
          const it = blankItem(partial, clock);
          // 완료 여부는 포스트잇에서 체크한 상태가 우선(변환 후에도 유지)
          if (entry.done) {
            it.status = 'done';
            if (!it.completedAt) it.completedAt = clock().toISOString();
          } else if (it.status === 'done') {
            it.status = 'todo';
            it.completedAt = null;
          }
          if (!it.category || it.category === 'project') it.category = 'life';
          it.updatedAt = clock().toISOString();
          s.items[it.id] = it;
          if (o.parentItemId) {
            rawEdge(s, o.parentItemId, it.id, 'parent_child');
            recomputeAncestorsFrom(it.id);
            recomputeAncestorsFrom(o.parentItemId);
          } else {
            const nid = uid('nod');
            s.canvas.nodes[nid] = {
              id: nid,
              itemId: it.id,
              x: Math.round(Number.isFinite(x) ? x : 72),
              y: Math.round(Number.isFinite(y) ? y : 72),
              locked: false,
              manual: true,
              collapsed: false,
              groupId: null,
            };
          }
          return { ok: true, item: it };
        },
        { label: o.label || '포스트잇 항목을 작업으로 전환' }
      );
    },
    /**
     * 작업 노드/프로젝트 체크리스트 항목 → 포스트잇 항목 (6-6)
     *  - 작업 데이터(itemData)를 보관해 다시 꺼내면 복원된다
     *  - item 을 state.items 에서 제거 → 진행률·요약 집계에서 빠지고, 캔버스 노드·연결선 정리
     *  - 하위 작업(자식)이 있는 프로젝트는 변환할 수 없다(데이터 손실 방지)
     */
    taskToSticky(itemId, stickyId, opts) {
      const o = opts || {};
      const item0 = state.items[itemId];
      const st0 = state.stickies[stickyId];
      if (!item0) return { ok: false, reason: '작업을 찾을 수 없습니다.' };
      if (!st0) return { ok: false, reason: '포스트잇을 찾을 수 없습니다.' };
      if (getChildrenIds(state, itemId).length > 0) return { ok: false, reason: '하위 작업이 있는 프로젝트는 포스트잇으로 옮길 수 없어요.' };
      if (itemId === stickyId) return { ok: false, reason: '메모 자체는 옮길 수 없습니다.' };
      if (isNoteSticky(state, stickyId)) {
        return commit(
          (s) => {
            const it = s.items[itemId];
            const itNote = s.items[stickyId];
            if (!it || !itNote) return { ok: false, reason: '대상을 찾을 수 없습니다.' };
            for (const n of Object.values(s.canvas.nodes)) {
              if (n.itemId !== itemId) continue;
              detachStickiesFromNodeInState(s, n.id);
              delete s.canvas.nodes[n.id];
              for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== n.id);
            }
            s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
            const parents = getParentIds(s, itemId);
            s.edges = s.edges.filter((e) => e.from !== itemId && e.to !== itemId);
            delete s.items[itemId];
            for (const q of s.questions) if (q.linkedItemId === itemId) q.linkedItemId = null;
            let ls = noteMemoLines(itNote.memo);
            if (ls.length === 1 && ls[0].trim() === '') ls = [];
            const line = noteFormatCheckLine(it.title, it.status === 'done');
            const beforeIdx = o.beforeItemId ? noteLineIdxOf(o.beforeItemId) : -1;
            if (beforeIdx >= 0 && beforeIdx <= ls.length) ls.splice(beforeIdx, 0, line);
            else ls.push(line);
            itNote.memo = ls.join('\n');
            applyNoteTitleFromMemo(itNote);
            itNote.updatedAt = clock().toISOString();
            for (const pid of parents) recomputeAncestorsFrom(pid);
            const at = beforeIdx >= 0 && beforeIdx <= ls.length - 1 ? beforeIdx : ls.length - 1;
            return { ok: true, entry: { id: noteLineId(at), title: it.title, done: it.status === 'done' } };
          },
          { label: o.label || '작업을 포스트잇 항목으로 전환' }
        );
      }
      return commit(
        (s) => {
          const it = s.items[itemId];
          const stk = s.stickies[stickyId];
          if (!it || !stk) return { ok: false, reason: '대상을 찾을 수 없습니다.' };
          const beforeId = o.beforeItemId && stk.items.some((x) => x.id === o.beforeItemId) ? o.beforeItemId : null;
          const entry = {
            id: it.id,
            title: it.title,
            done: it.status === 'done',
            itemData: {
              memo: it.memo || '',
              dueAt: it.dueAt || null,
              scheduledAt: it.scheduledAt || null,
              remindAt: it.remindAt || null,
              important: !!it.important,
              priority: it.priority || (it.important ? 'high' : 'normal'),
              category: it.category || 'life',
              type: it.type || 'task',
              status: it.status || 'todo',
              completedAt: it.completedAt || null,
              autoDone: !!it.autoDone,
              source: it.source || 'manual',
              rawText: it.rawText || null,
              createdAt: it.createdAt || null,
            },
          };
          // 캔버스 노드·연결선 정리 + 부착 포스트잇은 독립으로 보존
          for (const n of Object.values(s.canvas.nodes)) {
            if (n.itemId !== itemId) continue;
            detachStickiesFromNodeInState(s, n.id);
            delete s.canvas.nodes[n.id];
            for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== n.id);
          }
          s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
          const parents = getParentIds(s, itemId);
          s.edges = s.edges.filter((e) => e.from !== itemId && e.to !== itemId);
          delete s.items[itemId];
          for (const q of s.questions) {
            if (q.linkedItemId === itemId) q.linkedItemId = null;
          }
          const idx = beforeId ? stk.items.findIndex((x) => x.id === beforeId) : -1;
          if (idx >= 0) stk.items.splice(idx, 0, entry);
          else stk.items.push(entry);
          stk.updatedAt = clock().toISOString();
          for (const pid of parents) recomputeAncestorsFrom(pid);
          return { ok: true, entry };
        },
        { label: o.label || '작업을 포스트잇 항목으로 전환' }
      );
    },
    /** 포스트잇 ↔ 작업 변환의 되돌리기용은 Undo(Ctrl+Z)로 그대로 복원된다(스냅샷). */
    /** 하위 작업 노드 → 상위 프로젝트 카드 내부 체크리스트로 전환 (5-4) */
    nodeToChecklist(nodeId, projectItemId) {
      const node = state.canvas.nodes[nodeId];
      if (!node) return { ok: false, reason: '노드를 찾을 수 없습니다.' };
      const item = state.items[node.itemId];
      const proj = state.items[projectItemId];
      if (!item || !proj) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
      if (node.itemId === projectItemId) return { ok: false, reason: '같은 항목으로는 옮길 수 없습니다.' };
      if (item.category === 'project') return { ok: false, reason: '프로젝트는 체크리스트로 바꿀 수 없어요.' };
      if (getChildrenIds(state, node.itemId).length > 0) return { ok: false, reason: '하위 작업이 있는 항목은 체크리스트 항목으로 바꿀 수 없어요.' };
      const hasEdge = state.edges.some((e) => e.type === 'parent_child' && e.from === projectItemId && e.to === node.itemId);
      if (!hasEdge) {
        const check = canAddEdge(state, projectItemId, node.itemId, 'parent_child');
        if (!check.ok) return { ok: false, reason: check.reason };
      }
      return commit(
        (s) => {
          if (!hasEdge) rawEdge(s, projectItemId, node.itemId, 'parent_child');
          detachStickiesFromNodeInState(s, nodeId);
          delete s.canvas.nodes[nodeId];
          for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== nodeId);
          s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
          s.items[node.itemId].updatedAt = clock().toISOString();
          recomputeAncestorsFrom(node.itemId);
          recomputeAncestorsFrom(projectItemId);
          return { ok: true, itemId: node.itemId };
        },
        { label: '작업을 내부 체크리스트로 전환' }
      );
    },
    /** r32: 노드 우클릭 '프로젝트로 변환' — 같은 itemId 로 category 를 project 로 바꾸고 프로젝트 노드/홈 카드로 즉시 반영(Undo 1단계) */
    convertNodeToProject(nodeId) {
      const node0 = state.canvas.nodes[nodeId];
      const item0 = node0 && state.items[node0.itemId];
      if (!node0 || !item0) return { ok: false, reason: '노드를 찾을 수 없습니다.' };
      if (isProjectItem(item0)) return { ok: false, reason: '이미 프로젝트입니다.' };
      if (item0.type === 'note') return { ok: false, reason: '메모는 프로젝트로 변환할 수 없어요.' };
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          const it = n && s.items[n.itemId];
          if (!n || !it) return { ok: false, reason: '노드를 찾을 수 없습니다.' };
          // 다른 프로젝트의 하위 작업이었다면 상위 연결을 해제해 최상위 프로젝트로 만든다
          const removed = s.edges.filter((e) => e.type === 'parent_child' && e.to === it.id);
          if (removed.length) {
            s.edges = s.edges.filter((e) => !(e.type === 'parent_child' && e.to === it.id));
            for (const e of removed) recomputeAncestorsFrom(e.from);
          }
          it.category = 'project';
          it.type = 'task';
          it.updatedAt = clock().toISOString();
          delete n.canvasCard;
          // r40: 변환된 노드는 있던 자리(x,y) 그대로 — manual:true 로 고정해 자동 재정렬 대상에서 제외
          n.manual = true;
          recomputeAncestorsFrom(it.id);
          return { ok: true, itemId: it.id };
        },
        { label: '프로젝트로 변환' }
      );
    },
    /** r32: 노드 우클릭 '일반 작업으로 변환' — 하위 작업이 있는 프로젝트는 안내 후 거부(안전) · 하위가 없으면 일반 작업 카드 노드로 */
    convertProjectToTask(nodeId) {
      const node0 = state.canvas.nodes[nodeId];
      const item0 = node0 && state.items[node0.itemId];
      if (!node0 || !item0) return { ok: false, reason: '노드를 찾을 수 없습니다.' };
      if (!isProjectItem(item0)) return { ok: false, reason: '프로젝트가 아닙니다.' };
      const kids = getChildrenIds(state, item0.id).filter((cid) => state.items[cid]);
      if (kids.length) return { ok: false, reason: `하위 작업 ${kids.length}개가 있는 프로젝트는 일반 작업으로 바꿀 수 없어요. 하위 작업을 먼저 정리해 주세요.` };
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          const it = n && s.items[n.itemId];
          if (!n || !it) return { ok: false, reason: '노드를 찾을 수 없습니다.' };
          it.category = 'life';
          it.updatedAt = clock().toISOString();
          n.canvasCard = true;
          n.manual = true;
          return { ok: true, itemId: it.id };
        },
        { label: '일반 작업으로 변환' }
      );
    },
    /** r32: 노드 우클릭 '포스트잇으로 변환' — 제목·메모·체크리스트(하위 작업)를 담은 연한 라임 포스트잇을 그 자리에 만들고 작업 노드는 정리(Undo 1단계) */
    convertNodeToSticky(nodeId) {
      const node0 = state.canvas.nodes[nodeId];
      const item0 = node0 && state.items[node0.itemId];
      if (!node0 || !item0) return { ok: false, reason: '노드를 찾을 수 없습니다.' };
      if (item0.type === 'note') return { ok: false, reason: '이미 메모입니다.' };
      const kids0 = getChildrenIds(state, item0.id).filter((cid) => state.items[cid]);
      if (kids0.some((cid) => getChildrenIds(state, cid).length > 0)) return { ok: false, reason: '하위 작업 아래에 또 하위 작업이 있어 포스트잇으로 바꿀 수 없어요.' };
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          const it = n && s.items[n.itemId];
          if (!n || !it) return { ok: false, reason: '노드를 찾을 수 없습니다.' };
          const kidIds = getChildrenIds(s, it.id).filter((cid) => s.items[cid]);
          const isDone = (x) => x && x.status === 'done';
          let memo;
          if (kidIds.length) {
            const rows = [noteFormatCheckLine(it.title, isDone(it))].concat(kidIds.map((cid) => noteFormatCheckLine(s.items[cid].title, isDone(s.items[cid]))));
            if (it.memo && String(it.memo).trim()) {
              String(it.memo).split('\n').map((l) => l.trim()).filter(Boolean).forEach((l) => rows.push(noteFormatCheckLine(l, false)));
            }
            memo = rows.join('\n');
          } else {
            memo = String(it.memo || '').trim() ? `${it.title}\n${it.memo}` : it.title;
          }
          const nowIso = clock().toISOString();
          const note = blankItem({ type: 'note', title: it.title, memo, category: 'idea', source: 'canvas', noteColor: 'lime' }, clock);
          note.updatedAt = nowIso;
          s.items[note.id] = note;
          const st = blankSticky({ id: note.id, x: n.x, y: n.y, w: STICKY_DEFAULT_SIZE.w, h: STICKY_DEFAULT_SIZE.h, collapsed: false, autoH: true, color: 'lime' }, clock);
          st.fromNote = true;
          delete st.title;
          delete st.items;
          s.stickies[note.id] = st;
          const removeIds = new Set([it.id].concat(kidIds));
          for (const nn of Object.values(s.canvas.nodes)) {
            if (!removeIds.has(nn.itemId)) continue;
            detachStickiesFromNodeInState(s, nn.id);
            delete s.canvas.nodes[nn.id];
            for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== nn.id);
          }
          s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
          const parents = getParentIds(s, it.id);
          s.edges = s.edges.filter((e) => !removeIds.has(e.from) && !removeIds.has(e.to));
          for (const rid of removeIds) {
            delete s.items[rid];
            for (const q of s.questions) if (q.linkedItemId === rid) q.linkedItemId = null;
          }
          for (const pid of parents) recomputeAncestorsFrom(pid);
          return { ok: true, noteId: note.id, sticky: st };
        },
        { label: '포스트잇으로 변환' }
      );
    },
    /** r32: 홈 '진행 중 프로젝트' 카드 드래그 순서 변경 — settings.leftOrder 에 저장(좌측 목록·홈 공통 · Undo) */
    reorderProjects(orderedIds, meta) {
      const ids = (Array.isArray(orderedIds) ? orderedIds : []).filter((id) => state.items[id]);
      if (!ids.length) return false;
      return commit(
        (s) => {
          const prev = s.settings && Array.isArray(s.settings.leftOrder) ? s.settings.leftOrder.slice() : [];
          const rest = prev.filter((id) => !ids.includes(id));
          s.settings.leftOrder = ids.concat(rest);
          return s.settings.leftOrder;
        },
        { label: (meta && meta.label) || '프로젝트 순서 변경' }
      );
    },
    /** 캔버스 노드의 작업을 상위 프로젝트에서 분리(연결 해제) — 작업·노드는 독립 작업으로 유지 (5-6) */
    detachItems(ids) {
      const set = new Set(ids || []);
      if (!set.size) return { ok: false, changed: false };
      let changed = false;
      return commit(
        (s) => {
          const removed = s.edges.filter((e) => e.type === 'parent_child' && set.has(e.to));
          if (!removed.length) return { ok: true, changed: false };
          changed = true;
          s.edges = s.edges.filter((e) => !(e.type === 'parent_child' && set.has(e.to)));
          // r12: 프로젝트에서 분리된 작업은 일반 작업 노드가 아니라 위젯(날짜 기준)에서 관리한다
          for (const n of Object.values(s.canvas.nodes)) if (set.has(n.itemId)) delete n.canvasCard;
          const nowIso = clock().toISOString();
          for (const id of set) {
            if (s.items[id]) s.items[id].updatedAt = nowIso;
            recomputeAncestorsFrom(id);
            for (const e of removed) recomputeAncestorsFrom(e.from);
          }
          return { ok: true, changed: true };
        },
        { label: '연결 해제' }
      );
    },

    /* ---------- 검색 ---------- */
    search(query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return { items: [], questions: [], notes: [] };
      const terms = q.split(/\s+/).filter(Boolean);
      const match = (it) => {
        const hay = `${it.title} ${it.memo || ''} ${CATEGORY_LABEL[it.category] || ''} ${it.rawText || ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      };
      const items = Object.values(state.items).filter(match);
      const notes = items.filter((i) => i.type === 'note');
      const questions = state.questions.filter((x) => {
        const hay = `${x.text} ${x.hint || ''} ${x.answer || ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
      return { items, notes, questions };
    },

    /* ---------- 원문 보존 ---------- */
    recordRawCapture(text, result) {
      state.rawCaptures.unshift({
        id: uid('raw'),
        text,
        at: clock().toISOString(),
        summary: result && result.summary ? result.summary : '',
      });
      if (state.rawCaptures.length > 200) state.rawCaptures.length = 200;
      persist();
    },
  };

  return store;
}

/* ------------------------------------------------------------------ */
/* IndexedDB 어댑터 (브라우저 전용; 테스트에서는 사용 안 함)            */
/* ------------------------------------------------------------------ */

export function createIndexedDbAdapter(dbName, storeName) {
  const DB = dbName || DB_NAME;
  const STORE = storeName || 'kv';
  const KEY = STORAGE_KEY;

  // 연결을 재사용한다: 화면을 닫는 순간(pagehide)의 저장이 open() 을 기다리지 않고 바로 트랜잭션을 걸 수 있어야 한다.
  let conn = null;

  function open() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => {
        conn = req.result;
        conn.onversionchange = () => { conn.close(); conn = null; };
        resolve(conn);
      };
      req.onerror = () => reject(req.error);
    });
  }

  function run(db, mode, fn) {
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const os = t.objectStore(STORE);
      const r = fn(os);
      t.oncomplete = () => resolve(r && r.result !== undefined ? r.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('aborted'));
      if (typeof t.commit === 'function') t.commit(); // 닫히는 중에도 바로 확정
    });
  }

  function tx(mode, fn) {
    if (conn) {
      try {
        return run(conn, mode, fn);
      } catch (e) {
        conn = null; // 닫힌 연결 → 다시 연다
      }
    }
    return open().then((db) => run(db, mode, fn));
  }

  return {
    load() {
      return tx('readonly', (os) => os.get(KEY)).catch(() => null);
    },
    save(state) {
      return tx('readwrite', (os) => os.put(state, KEY)).catch(() => null);
    },
    clear() {
      return tx('readwrite', (os) => os.delete(KEY)).catch(() => null);
    },
  };
}

export function createMemoryAdapter(initial) {
  let saved = initial || null;
  return {
    load() {
      return Promise.resolve(saved ? clone(saved) : null);
    },
    save(state) {
      saved = clone(state);
      return Promise.resolve(true);
    },
    clear() {
      saved = null;
      return Promise.resolve(true);
    },
    _peek() {
      return saved;
    },
  };
}
