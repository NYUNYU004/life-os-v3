/*
 * PPLAN (피플랜) — 무한 캔버스 (노드·연결선·그룹·미니맵·줌/팬)
 * (Life OS v3.0 프로토타입 계승)
 * 의존성 없음: DOM + SVG 로 직접 구현. store 를 유일한 상태 원천으로 사용.
 */

import {
  EDGE_TYPES,
  STATUS_LABEL,
  getChildrenIds,
  getParentIds,
  getProgress,
  getProjectProgress,
  diffDays,
  toDateStr,
  computePinchView,
  computeBranchNodePosition,
  findOpenNodePosition,
  pcFilterItems,
  STICKY_COLORS,
  STICKY_COLOR_KEYS,
  STICKY_DEFAULT_SIZE,
  STICKY_MIN_SIZE,
  stickyNoteView,
  isNoteSticky,
  clampStickySize,
  DEFAULT_CANVAS_FILTER,
  hiddenDescendantCount,
  effectiveDueAt,
  LAYOUT,
  canAddEdge,
  resolveCanvasConnectionType,
  isProjectItem,
  isProjectOwnedItem,
  isDoneStyle2,
  projectRootOfItem,
  canvasAreaOfItem,
  computeAreaGeometry,
  CANVAS_AREA_LABEL,
  CANVAS_AREA_ORDER,
  addDaysStr,
  buildUnifiedLeftModel,
  keepVisibleByDoneFilter,
  duePeriodLabel,
} from './store.js?v=r17-20270102a';
import {
  WS_WIDGET_KEYS,
  WS_EXTRA_WIDGET_KEYS,
  WS_WIDGET_TITLE,
  WS_WIDGET_DEFAULT,
  WS_AREA_WIDGET,
  workspaceOf,
  computeRectSnap,
  computeResizeSnap,
  dockPanelEdge,
  resizeDockTree,
  defaultWidgetCoords,
  widgetMinWidth,
} from './workspace.js?v=r17-20270102a';
import { parseExternalTextLines } from './nlp.js?v=r17-20270102a';
import { twCalendarHtml, twFocusHtml, twRefreshCalendars, twFocusMini, twToggleFocusMini, syncFocusModeDom } from './timewidgets.js?v=r17-20270102a';

/** The three schedule lanes are not part of any project graph. */
export function shouldShowCanvasEdge(s, e, today) {
  const a = canvasAreaOfItem(s, e.from, today), b = canvasAreaOfItem(s, e.to, today);
  if (a !== 'projects' || b !== 'projects') return false;
  // A previous reference must not create a second line after an item is incorporated.
  if (e.type !== 'parent_child' && s.edges.some(x => x.type === 'parent_child' &&
      ((x.from === e.from && x.to === e.to) || (x.from === e.to && x.to === e.from)))) return false;
  return true;
}

/** Use geometry as well as hit-testing, including the last pointer release position. */
export function chooseProjectDropTarget(point, draggedRect, candidates) {
  let best = null, score = 0;
  for (const c of candidates) {
    const r = c.rect;
    if (!r) continue;
    if (point.x >= r.x && point.x <= r.x+r.w && point.y >= r.y && point.y <= r.y+r.h) return c;
    if (!draggedRect) continue;
    const overlap = Math.max(0,Math.min(r.x+r.w,draggedRect.x+draggedRect.w)-Math.max(r.x,draggedRect.x)) *
      Math.max(0,Math.min(r.y+r.h,draggedRect.y+draggedRect.h)-Math.max(r.y,draggedRect.y));
    const ratio = overlap / Math.max(1,Math.min(r.w*r.h,draggedRect.w*draggedRect.h));
    if (ratio >= .25 && ratio > score) {score=ratio;best=c;}
  }
  return best;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ZOOM_MIN = 0.10; // r33: 프로젝트가 많아도 한눈에 담을 수 있게 최소 10%까지 축소
const ZOOM_MAX = 2.0;
export const SKIP_DELETE_CONFIRM_KEY = 'pplan:skip-delete-confirm';

function skipDeleteConfirm() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(SKIP_DELETE_CONFIRM_KEY) === '1';
  } catch (e) {
    return false;
  }
}
function setSkipDeleteConfirm(on) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (on) localStorage.setItem(SKIP_DELETE_CONFIRM_KEY, '1');
    else localStorage.removeItem(SKIP_DELETE_CONFIRM_KEY);
  } catch (e) {
    /* 저장 불가 시 무시 */
  }
}

function el(tag, cls, attrs) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

function svgEl(tag, attrs) {
  const e = document.createElementNS(SVG_NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** Lucide 스타일 아이콘(인라인 SVG, stroke 1.75, 24 viewBox) — 포스트잇·메뉴·새 도구 공용 */
const LU = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4m0-14.2-1.4 1.4M6.3 17.7l-1.4 1.4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  inbox: '<path d="M4 4h16l2 9v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-6Z"/><path d="M2 13h6l2 3h4l2-3h6"/>',
  sticky: '<path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z"/><path d="M15 3v6h6"/>',
  more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  grip: '<circle cx="9" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="18" r="1"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  unlink: '<path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71"/><path d="m8 2v3"/><path d="M10 10l-6 6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6M9.5 3h5"/>',
  stopwatch: '<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2.2 1.4M9.5 3h5M12 3v2.5M18.5 6.5l1.5-1.5"/>',
};
function lu(name, cls) {
  return `<svg class="lu${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LU[name] || ''}</svg>`;
}

export function createCanvasController({ store, root, ui }) {
  const viewport = root.querySelector('#canvas-viewport');
  const world = root.querySelector('#canvas-world');
  const edgeLayer = root.querySelector('#edge-layer');
  const groupLayer = root.querySelector('#group-layer');
  const nodeLayer = root.querySelector('#node-layer');
  const stickyLayer = root.querySelector('#sticky-layer');
  const stickyLinkLayer = root.querySelector('#sticky-link-layer');
  const tempLayer = root.querySelector('#temp-layer');
  const areaLayer = root.querySelector('#area-layer');
  const widgetLayer = root.querySelector('#widget-layer'); // r16: 화면 고정(fixed) 위젯 레이어 (뷰포트 오버레이)
  const widgetWorldLayer = root.querySelector('#widget-world-layer'); // r16: 캔버스 배율 연동(zoom-linked) 위젯 레이어 (월드 내부)
  const dockRightEl = root.querySelector('#dock-right');
  const dockBottomEl = root.querySelector('#dock-bottom');
  const dockRightResizer = root.querySelector('#dock-right-resizer');
  const dockBottomResizer = root.querySelector('#dock-bottom-resizer');
  const dockPreviewEl = root.querySelector('#dock-preview');
  if (dockPreviewEl) document.body.appendChild(dockPreviewEl);
  const edgeMenu = root.querySelector('#edge-menu');
  const minimapWrap = root.querySelector('#minimap');
  const minimapCanvas = root.querySelector('#minimap-canvas');
  const emptyHint = root.querySelector('#canvas-empty');
  const connectGuide = root.querySelector('#connect-guide');
  const connectCancelBtn = root.querySelector('#connect-cancel');
  const connectGuideText = root.querySelector('#connect-guide-text');

  const sizes = new Map(); // nodeId -> {w,h}
  const stickySizes = new Map(); // stickyId -> {w,h}
  // r33: 자동 정렬용 '전체 표시' 기준 크기 — 배율(far/mid)에 따라 노드 DOM 높이가 달라져도
  //      레이아웃은 항상 가장 큰(far 표시) 높이로 계산해 어떤 배율에서도 형제 노드가 겹치지 않게 한다.
  const layoutSizes = new Map(); // nodeId -> {w,h} (far/mid 중 큰 값)
  const midSizes = new Map(); // nodeId -> {w,h} (100% 표시 기준 — 축소 배율 겹침이 배율 때문에 생겼는지 판단용)
  function layoutSizesObj() {
    const o = Object.fromEntries(sizes);
    for (const [id, sz] of layoutSizes) o[id] = sz;
    return o;
  }
  function measureLayoutSizes() {
    if (!nodeLayer || !nodeLayer.querySelectorAll || !root || !root.classList) return;
    const els = Array.from(nodeLayer.querySelectorAll('.node[data-node-id]')).filter((el) => el && el.dataset && el.dataset.nodeId && el.style.display !== 'none');
    if (!els.length) return;
    const hadFar = root.classList.contains('zoom-far');
    const hadNear = root.classList.contains('zoom-near');
    const snap = () => {
      const m = new Map();
      for (const el of els) {
        const w = el.offsetWidth, h = el.offsetHeight;
        if (!(w > 1 && h > 1)) continue;
        m.set(el.dataset.nodeId, { w, h });
      }
      return m;
    };
    const cur = snap();
    root.classList.remove('zoom-near'); root.classList.add('zoom-far');
    const far = snap();
    root.classList.remove('zoom-far'); root.classList.remove('zoom-near');
    const mid = snap();
    root.classList.toggle('zoom-far', hadFar);
    root.classList.toggle('zoom-near', hadNear);
    for (const el of els) {
      const id = el.dataset.nodeId;
      const cand = [cur.get(id), far.get(id), mid.get(id)].filter(Boolean);
      if (!cand.length) continue;
      layoutSizes.set(id, { w: Math.max(...cand.map((x) => x.w)), h: Math.max(...cand.map((x) => x.h)) });
      const mm = mid.get(id) || cur.get(id) || cand[0];
      midSizes.set(id, { w: mm.w, h: mm.h });
    }
  }
  /** r33: 축소 배율(far, <60%)에서 CSS 로 노드가 전체 표시되어 높이가 커지며 형제끼리 겹치면,
   *  배율 때문에 새로 생긴 겹침만 아래로 밀어 없앤다. 100% 에서도 겹치는(사용자가 일부로 겹쳐 둔) 쌍은 건드리지 않는다. */
  let overlapFixScheduled = false;
  function scheduleSiblingOverlapFix() {
    if (overlapFixScheduled || typeof requestAnimationFrame !== 'function') return;
    overlapFixScheduled = true;
    requestAnimationFrame(() => {
      overlapFixScheduled = false;
      if (drag || stickyDrag || stickyResize || areaDrag || subDrag || stickyItemDrag || editing) return;
      if (!(currentView().zoom < 0.6)) return;
      fixSiblingOverlapsAtFar();
    });
  }
  function fixSiblingOverlapsAtFar() {
    const s = state();
    const byItem = new Map();
    for (const n of Object.values(s.canvas.nodes)) if (s.items[n.itemId]) byItem.set(n.itemId, n);
    const parentOf = new Map();
    for (const e of s.edges || []) {
      if (e.type !== 'parent_child') continue;
      const p = byItem.get(e.from), c = byItem.get(e.to);
      if (!p || !c || p === c || parentOf.has(c.id)) continue;
      parentOf.set(c.id, p.id);
    }
    if (!parentOf.size) return;
    const rects = new Map();
    for (const n of byItem.values()) {
      if (!isRenderedNode(s, n) || isHiddenByGroup(n)) continue;
      const el = nodeLayer.querySelector(`.node[data-node-id="${n.id}"]`);
      if (!el || el.style.display === 'none') continue;
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!(w > 1 && h > 1)) continue;
      rects.set(n.id, { x: n.x, y: n.y, w, h });
    }
    const kidsOf = new Map();
    for (const [cid, pid] of parentOf) {
      if (!rects.has(cid) || !rects.has(pid)) continue;
      if (!kidsOf.has(pid)) kidsOf.set(pid, []);
      kidsOf.get(pid).push(cid);
    }
    if (!kidsOf.size) return;
    const GAP = 16;
    const shifts = new Map();
    const shiftOf = (id) => shifts.get(id) || 0;
    const descOf = (id) => {
      const out = [];
      const stack = (kidsOf.get(id) || []).slice();
      const seen = new Set([id]);
      while (stack.length) {
        const c = stack.pop();
        if (seen.has(c)) continue;
        seen.add(c);
        out.push(c);
        for (const k of kidsOf.get(c) || []) stack.push(k);
      }
      return out;
    };
    let any = false;
    for (let pass = 0; pass < 6; pass += 1) {
      let changed = false;
      for (const kids of kidsOf.values()) {
        const list = kids.slice().sort((a, b) => (rects.get(a).y + shiftOf(a)) - (rects.get(b).y + shiftOf(b)) || String(a).localeCompare(String(b)));
        for (let i = 1; i < list.length; i += 1) {
          const a = rects.get(list[i - 1]), b = rects.get(list[i]);
          if (!(a.x < b.x + b.w && a.x + a.w > b.x)) continue; // 가로로 떨어져 있으면 세로 겹침 아님
          const ay = a.y + shiftOf(list[i - 1]);
          const by = b.y + shiftOf(list[i]);
          const need = ay + a.h + GAP - by;
          if (need <= 0) continue;
          // 100% 표시 기준으로도 이미 겹치면 배율 때문이 아님 → 사용자 배치 존중
          const ma = midSizes.get(list[i - 1]) || a;
          if (a.y + ma.h + 1 > b.y) continue;
          const sub = [list[i], ...descOf(list[i])];
          if (sub.some((id) => { const n = s.canvas.nodes[id]; return !n || n.locked; })) continue;
          for (const id of sub) shifts.set(id, shiftOf(id) + Math.ceil(need));
          changed = true; any = true;
        }
      }
      if (!changed) break;
    }
    if (!any) return;
    const moves = [];
    for (const [id, dy] of shifts) {
      const n = s.canvas.nodes[id];
      if (!n || n.locked || !dy) continue;
      moves.push({ nodeId: id, x: n.x, y: n.y + dy });
    }
    if (!moves.length) return;
    store.moveNodes(moves, { manual: false, label: '축소 배율 겹침 정리' });
  }
  const selection = { nodes: new Set(), edges: new Set(), stickies: new Set(), widgets: new Set() };
  let editing = null; // {nodeId, kind:'title'|'subtask'}
  let drag = null; // {kind:'nodes'|'pan'|'connect', pointerId, ...}
  let connecting = null;
  let edgeMenuEdgeId = null;
  let subDrag = null; // 하위 작업 행 드래그(순서 변경 · 다른 노드로 이동 · 캔버스/포스트잇으로 변환)
  let pinch = null; // 두 손가락 핀치 줌 + 팬
  let ignoreUntilPointersClear = false; // 핀치가 끝난 뒤 남은 손가락으로 노드가 튀지 않게
  let suppressEditBlur = false; // Enter 체인 중 DOM 교체로 인한 blur 중복 처리 방지
  let lastEmptyTap = { t: 0, x: 0, y: 0 }; // 터치 두 번 탭 → 빈 캔버스에 새 노드
  let lastTouchCreateAt = 0; // 터치 두 번 탭으로 만든 직후의 dblclick 중복 생성 방지
  const pointers = new Map(); // pointerId -> {x, y, type} (활성 포인터 추적)
  const spaceHeld = { value: false };
  // 포스트잇 상태(6~8절)
  let stickyDrag = null; // {stickyId, pointerId, startX, startY, st:{x,y}, moved, attachTarget}
  let stickyResize = null; // {stickyId, dir, pointerId, startX, startY, zoom, rect, el, moved}
  let stickyItemDrag = null; // {stickyId, itemId, pointerId, startX, startY, active, mode, beforeItemId, targetStickyId}
  let stickyEdit = null; // {stickyId, itemId|null, afterItemId} — 체크리스트 항목/새 항목 입력
  let stickyMenuId = null; // 더보기 메뉴가 열린 stickyId
  let noteTextFocus = null; // r17: 새 메모 포스트잇을 만들면 텍스트 입력칸에 바로 포커스
  let stickyDragMovedAt = 0; // r19: 포스트잇을 실제로 드래그한 직후에는 클릭 포커스 이동을 하지 않는다
  let stickyHighlightId = null; // r17: 메모 위치 아이콘으로 찾아왔을 때 짧은 하이라이트
  let stickyHighlightTimer = null;
  let noteTextTimer = null;
  let stickyMenuSub = null; // 'reparent' — 더보기 메뉴의 소속 변경 목록 열림
  let stickyAttachPreview = null; // 드래그 중 부착 미리보기 {nodeId, x, y, w, h}
  let stickyGuideEl = null; // 부착 위치 가이드(월드 좌표 div)
  let dropGuideEl = null; // 편입/순서 변경 라임 삽입 가이드(월드 좌표 div)
  let reflowScheduled = false; // 하단 독립 영역 자동 재배치 rAF 예약
  let suppressStickyBlur = false;
  let stickyPointerDownInside = false;
  let lastNodeDragMovedAt = 0;
  // ---- PLAN.P 2차 상태 ----
  let clipboard = null; // { payload, text, at }
  let clipboardAt = 0;
  let nodeClickTimer = null; // 제목 클릭(완료) vs 더블클릭(편집) 구분
  let focusState = null; // { overrideNodes:Set, overrideStickies:Set, timer, glowTimer }
  let guidesEl = null; // 스냅 정렬 가이드
  let linkMenuEl = null; // 드래그 연결 선택 메뉴
  let pendingLinkDrop = null; // { primary, targetNodeId, movedAt, dropPos }
  let incorporateMenuEl = null; // 독립 작업 → 프로젝트 편입 선택 메뉴
  let pendingIncorporate = null; // { primary, targetNodeId }
  let quickbarEl = null; // 노드 주변 빠른 편집 메뉴
  let cameraAnim = null;
  let lastPointer = { x: null, y: null };
  // ---- 4차 상태 ----
  let areaGeometry = null; // 마지막 렌더의 영역 헤더 기하 { areas, indepTop, colW }
  let areaDrag = null; // 영역 제목 드래그(소속 노드 일괄 이동)
  let areaForm = null; // 영역별 + 빠른 추가 폼 { area, draft, date }
  let areaDropTarget = null; // 노드 드래그 중 놓을 독립 영역
  let hoverNodeId = null; // 호버 중인 노드(호버 리프트 -2px 를 연결선 좌표에 반영)
  const knownNodeIds = new Set(); // 생성 Fade-in 판별용
  quickbarEl = root.querySelector('#node-quickbar');
  guidesEl = root.querySelector('#snap-guides');

  /* ------------------------------- helpers ------------------------------- */

  function state() {
    return store.getState();
  }

  function currentView() {
    return state().canvas.view;
  }

  function applyViewTransform() {
    const v = currentView();
    world.style.transform = `translate(${v.panX}px, ${v.panY}px) scale(${v.zoom})`;
    world.style.setProperty('--zoom', String(v.zoom));
    // 축소 배율에서도 제목이 읽히도록 역보정하되, 과도하게 키워 카드 안에서 제목이 2줄로 접히지 않도록 상한을 낮춘다(최대 1.3)
    world.style.setProperty('--zoom-comp', '1');
    // 리사이즈 핸들 등 '화면 기준' 히트 영역 역보정 (축소해도 최소 10~16px 로 잡히게)
    const zoomHit = Math.min(2.2, Math.max(1, 1 / Math.max(0.05, v.zoom)));
    world.style.setProperty('--zoom-hit', String(Math.round(zoomHit * 1000) / 1000));
    // Semantic Zoom (3-5): 축소/보통/확대 단계를 캔버스 루트에 표시 — 데이터·좌표는 변하지 않는다
    const prevLevel = root.dataset.zoomLevel;
    const level = v.zoom < 0.6 ? 'far' : v.zoom > 1.15 ? 'near' : 'mid';
    root.dataset.zoomLevel = level;
    root.classList.toggle('zoom-far', level === 'far');
    root.classList.toggle('zoom-near', level === 'near');
    // 줌 단계가 바뀌면 CSS(zoom-far 등)로 노드 DOM 높이가 달라질 수 있다(핀치·카메라 이동 중에는
    // renderNodes 를 다시 부르지 않는다). 클래스 적용 직후 실제 DOM 크기를 다시 재어 두지 않으면
    // renderEdges 가 이전 배율의 캐시된 높이로 포트를 계산해 연결선이 포트에서 어긋난다.
    if (prevLevel !== level) measureSizesFromDom();
    const zoomLabel = root.querySelector('#zoom-label');
    if (zoomLabel) zoomLabel.textContent = Math.round(v.zoom * 100) + '%';
    const grid = root.querySelector('#canvas-viewport');
    if (grid) {
      // r17 P4.11: 확대·축소해도 도트 간격이 너무 촘촘하거나 사라지지 않게 14~44px 로 제한
      const minor = Math.max(14, Math.min(44, 24 * v.zoom));
      grid.style.backgroundSize = `${minor}px ${minor}px, ${minor * 5}px ${minor * 5}px`;
      grid.style.backgroundPosition = `${v.panX}px ${v.panY}px, ${v.panX}px ${v.panY}px`;
    }
    if (quickbarEl && !quickbarEl.hidden) renderQuickbar();
  }

  function getDelta(nodeId) {
    if (drag && drag.kind === 'nodes' && drag.deltas && drag.deltas.has(nodeId)) return drag.deltas.get(nodeId);
    return { dx: 0, dy: 0 };
  }

  /** 현재 DOM 이 실제로 그려낸 카드·포스트잇의 레이아웃 크기(world 단위)를 다시 측정한다.
   *  getBoundingClientRect()/zoom 은 화면 픽셀 양자화 오차가 배율에 반비례해 커지므로(축소할수록 오차 증가)
   *  변환(scale)의 영향을 받지 않는 offsetWidth/offsetHeight(레이아웃 px)로 측정해 포트·연결선을 맞춘다. */
  function measureSizesFromDom() {
    if (!nodeLayer) return false;
    let changed = false;
    nodeLayer.querySelectorAll('.node[data-node-id]').forEach((el) => {
      const id = el.dataset.nodeId;
      if (!id) return;
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!(w > 1 && h > 1)) return; // display:none 등으로 측정 불가한 노드는 기존 크기 유지
      const old = sizes.get(id);
      if (!old || old.w !== w || old.h !== h) {
        sizes.set(id, { w, h });
        changed = true;
      }
    });
    if (stickyLayer) {
      stickyLayer.querySelectorAll('.sticky[data-sticky-id]').forEach((el) => {
        const id = el.dataset.stickyId;
        if (!id) return;
        const w = el.offsetWidth, h = el.offsetHeight;
        if (!(w > 1 && h > 1)) return;
        const old = stickySizes.get(id);
        if (!old || old.w !== w || old.h !== h) {
          stickySizes.set(id, { w, h });
          changed = true;
        }
      });
    }
    return changed;
  }

  function getNodeRect(nodeId) {
    let n = state().canvas.nodes[nodeId];
    if (!n) return null;
    let sz = sizes.get(nodeId);
    // r11: 캐시된 크기만 믿지 않고 지금 DOM 의 실제 레이아웃 크기를 읽는다.
    // 폰트가 늦게 로드(font swap)되거나 호버/선택/편집 상태에서 카드 높이가 바뀌면 캐시는 금방 낡는데,
    // 그 상태로 포트(y + h/2)를 계산하면 연결선이 포트에서 어긋난다.
    const el = nodeLayer.querySelector(`.node[data-node-id="${nodeId}"]`);
    if (el) {
      const lw = el.offsetWidth, lh = el.offsetHeight;
      if (lw > 1 && lh > 1) {
        if (!sz || sz.w !== lw || sz.h !== lh) {
          sz = { w: lw, h: lh };
          sizes.set(nodeId, sz);
        }
      }
    }
    if (!sz) sz = { w: 300, h: 130 };
    const d = getDelta(nodeId);
    // CSS 로 적용되는 호버(-2px)·선택(-5px) 리프트를 연결선 좌표에도 반영해 포트·연결선을 정확히 일치시킨다
    const dragging = !!(drag && drag.kind === 'nodes' && drag.starts && drag.starts.has(nodeId));
    const lift = dragging ? 0 : selection.nodes.has(nodeId) ? -5 : hoverNodeId === nodeId ? -2 : 0;
    return { x: n.x + d.dx, y: n.y + d.dy + lift, w: sz.w, h: sz.h };
  }

  function currentCanvasFilter(st) {
    const s = st || state();
    return Object.assign({}, DEFAULT_CANVAS_FILTER, (s.settings && s.settings.canvasFilter) || {});
  }
  function doneDisplayMode(st) {
    const s = st || state();
    const d = s.settings && s.settings.doneDisplay;
    if (d === 'show' || d === 'dim' || d === 'hide') return d;
    return s.settings && s.settings.pcShowDone === false ? 'hide' : 'dim';
  }
  function focusOverrides() {
    return focusState ? focusState.overrideNodes : null;
  }
  function isFocusRevealed(nodeId) {
    return !!(focusState && focusState.overrideNodes && focusState.overrideNodes.has(nodeId));
  }
  function isStickyFocusRevealed(stickyId) {
    return !!(focusState && focusState.overrideStickies && focusState.overrideStickies.has(stickyId));
  }
  function itemHasUnfinishedDescendant(st, itemId) {
    const stack = getChildrenIds(st, itemId).slice();
    const seen = new Set([itemId]);
    while (stack.length) {
      const cid = stack.pop();
      if (seen.has(cid)) continue;
      seen.add(cid);
      const ci = st.items[cid];
      if (ci && ci.status !== 'done' && ci.status !== 'optional' && ci.status !== 'archived' && ci.status !== 'cancelled') return true;
      for (const c of getChildrenIds(st, cid)) stack.push(c);
    }
    return false;
  }
  function isHiddenByGroup(node) {
    if (!node) return true;
    const st = state();
    const item = st.items[node.itemId];
    if (!item || ['archived', 'cancelled'].includes(item.status)) return true;
    if (isFocusRevealed(node.id)) return false;
    const today = store.today();
    // 4차 9절: 접힌 캔버스 영역의 소속 노드는 숨김(필요 시 focus 로 일시 표시)
    const areaKey = canvasAreaOfItem(st, node.itemId, today);
    const areaCollapsed = !!(st.canvas.areas && st.canvas.areas.collapsed && areaKey && st.canvas.areas.collapsed[areaKey]);
    if (areaCollapsed) return true;
    // 10절: 접힌 프로젝트의 모든 하위 계층 숨김
    const visited = new Set();
    let parents = getParentIds(st, node.itemId).slice();
    let collapsedAncestor = false;
    while (parents.length) {
      const pid = parents.shift();
      if (visited.has(pid)) continue;
      visited.add(pid);
      const p = Object.values(st.canvas.nodes).find((n) => n.itemId === pid);
      if (p && p.collapsed) { collapsedAncestor = true; break; }
      parents.push(...getParentIds(st, pid));
    }
    if (collapsedAncestor) return true;
    if (node.groupId) {
      const g = st.canvas.groups.find((x) => x.id === node.groupId);
      if (g && g.collapsed) return true;
    }
    // 11절: 완료 작업 표시 — 숨기기(미완료 하위가 있으면 접근 불가 방지 위해 유지)
    if (item.status === 'done' && doneDisplayMode(st) === 'hide') {
      if (!itemHasUnfinishedDescendant(st, item.id)) return true;
    }
    // 13절: 캔버스 보기 필터(화면 표시만 변경 — 데이터·위치 불변)
    const f = currentCanvasFilter(st);
    const children = getChildrenIds(st, item.id);
    // 4차 7절: 프로젝트 여부는 실제 저장된 노드 타입(category === 'project')으로만 판단
    const isProjectNode = isProjectItem(item);
    const subActive = !!(f.todayOnly || f.importantOnly || f.overdueOnly);
    const matches = (it) => {
      if (!it) return false;
      if (f.todayOnly && effectiveDueAt(it) === today) return true;
      if (f.importantOnly && it.important) return true;
      if (f.overdueOnly) {
        const d = effectiveDueAt(it);
        if (d && d < today && it.status !== 'done') return true;
      }
      return false;
    };
    let neededAsAncestor = false;
    if (subActive) {
      if (matches(item)) {
        neededAsAncestor = false;
      } else {
        let found = false;
        const stack = children.slice();
        const seen = new Set();
        while (stack.length) {
          const cid = stack.pop();
          if (seen.has(cid)) continue;
          seen.add(cid);
          if (matches(st.items[cid])) { found = true; break; }
          for (const c of getChildrenIds(st, cid)) stack.push(c);
        }
        if (!found) return true;
        neededAsAncestor = true;
      }
    }
    if (isProjectNode && !f.projects && !neededAsAncestor) return true;
    if (!isProjectNode && !f.tasks) return true;
    // 기존 요약 필터(activeFilter)도 유지 — 프로젝트 필터 시 하위 작업·연결은 문맥으로 유지
    const filter = pcFilterItems(st, today);
    if (filter !== null) {
      let keep = filter.some((i) => i.id === node.itemId || visited.has(i.id));
      if (!keep) {
        for (const it of filter) {
          // 필터 항목이 프로젝트면 그 하위 계층도 함께 유지
          const stackC = [it.id];
          const seenC = new Set([it.id]);
          while (stackC.length && !keep) {
            const cid = stackC.pop();
            if (cid === node.itemId) { keep = true; break; }
            for (const c of getChildrenIds(st, cid)) { if (!seenC.has(c)) { seenC.add(c); stackC.push(c); } }
          }
          if (keep) break;
          let todo = getParentIds(st, it.id).slice(), checked = new Set();
          while (todo.length) {
            const id = todo.shift();
            if (id === node.itemId) { keep = true; break; }
            if (checked.has(id)) continue;
            checked.add(id);
            todo.push(...getParentIds(st, id));
          }
          if (keep) break;
        }
      }
      if (!keep) return true;
    }
    return false;
  }
  function isStickyHidden(st) {
    if (!st) return true;
    if (isStickyFocusRevealed(st.id)) return false;
    const s = state();
    const f = currentCanvasFilter(s);
    if (st.attachedNodeId) {
      const n = s.canvas.nodes[st.attachedNodeId];
      if (!n) return false;
      if (isFocusRevealed(n.id)) return false;
      return isHiddenByGroup(n);
    }
    if (!f.stickies) return true;
    if (f.todayOnly || f.importantOnly || f.overdueOnly) return true;
    return false;
  }

  function screenToWorld(clientX, clientY) {
    const r = viewport.getBoundingClientRect();
    const v = currentView();
    return { x: (clientX - r.left - v.panX) / v.zoom, y: (clientY - r.top - v.panY) / v.zoom };
  }

  function worldToScreen(x, y) {
    const v = currentView();
    return { x: x * v.zoom + v.panX, y: y * v.zoom + v.panY };
  }

  function nodeIdOfItem(itemId) {
    const n = Object.values(state().canvas.nodes).find((x) => x.itemId === itemId);
    return n ? n.id : null;
  }

  /* ------------------------------ node render ----------------------------- */

  function fmtShortDate(dateStr) {
    if (!dateStr) return '';
    const [y,m,d]=dateStr.split('-').map(Number);
    const weekday='일월화수목금토'[new Date(y,m-1,d).getDay()];
    return `${m}/${d}(${weekday})`;
  }

  function dateChips(item, today) {
    // P5: 단일 마감일 기준 — 마감일(dueAt), 없으면 기존 scheduledAt 을 폴백한다.
    const due = item.dueAt || item.scheduledAt || null;
    if (!due) return '';
    const dd = diffDays(today, due);
    const cls = dd < 0 ? 'chip chip-danger' : dd <= 1 ? 'chip chip-warn' : 'chip';
    const period = duePeriodLabel(item, today);
    if (period) return `<span class="chip" title="${due}까지">${period}</span>`;
    return `<span class="${cls}" title="마감일">${dd < 0 ? 'D+' + (-dd) : dd === 0 ? 'D-day' : 'D-' + dd} · ${fmtShortDate(due)}</span>`;
  }

  /** 4차 8절: 일반 작업 노드 하단 보조 정보 행 — 날짜·D-day. 기한 초과는 날짜 텍스트만 레드. */
  function nodeDateChip(item, today) {
    const due = effectiveDueAt(item);
    if (!due) return '';
    const dd = diffDays(today, due);
    if (dd === null) return '';
    const period = duePeriodLabel(item, today);
    if (period) return `<span class="node-date" title="${due}까지">${period}</span>`;
    if (dd < 0) return `<span class="node-date is-overdue" title="기한 초과 · 마감일 ${due}">${fmtShortDate(due)} · D+${-dd}</span>`;
    if (dd === 0) return `<span class="node-date is-today" title="마감일 ${due}">오늘 · ${fmtShortDate(due)}</span>`;
    return `<span class="node-date" title="마감일 ${due}">${fmtShortDate(due)} · D-${dd}</span>`;
  }

  function renderNodes() {
    const s = state();
    const today = store.today();
    nodeLayer.innerHTML = '';

    const foldSvg = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>';
    const nodes = Object.values(s.canvas.nodes);

    const appendSubList = (host, kids) => {
      const list = el('ul', 'node-subs');
      for (const cid of kids) {
        const child = s.items[cid];
        if (!child) continue;
        const onCanvas = !!nodeIdOfItem(cid);
        if (onCanvas) continue;
        const li = el('li', 'node-sub' + (child.status === 'done' ? ' done' : '') + (child.status === 'optional' ? ' optional' : ''));
        // r39: 진행 중(<100%) 프로젝트의 완료 하위 → 2안(초록 체크). 그 외 → 3안(무채색 수평바)
        if (child.status === 'done' && isDoneStyle2(s, cid)) li.classList.add('is-done-2');
        li.dataset.itemId = cid;
        if (focusState && focusState.checklistItemId === cid) li.classList.add('sub-glow');
        const handle = el('button', 'sub-drag-handle', {
          type: 'button',
          'data-action': 'sub-drag',
          'data-item-id': cid,
          title: '드래그해서 순서 바꾸기 · 다른 노드로 옮기기',
          'aria-label': '하위 작업 이동 핸들',
        });
        handle.innerHTML = '<i></i><i></i><i></i><i></i><i></i><i></i>';
        li.appendChild(handle);
        const cb = el('button', 'sub-check', { type: 'button', 'data-action': 'sub-check', 'data-item-id': cid, 'aria-label': child.status === 'done' ? '완료 취소' : '완료 처리' });
        cb.textContent = child.status === 'done' ? '✓' : '';
        li.appendChild(cb);
        const span = el('button', 'sub-title', { type: 'button', 'data-action': 'sub-check', 'data-item-id': cid });
        span.textContent = child.title;
        li.appendChild(span);
        if (child.dueAt) {
          const chip = el('span', 'sub-chip');
          chip.textContent = fmtShortDate(child.dueAt);
          li.appendChild(chip);
        }
        const branchBtn = el('button', 'sub-branch', {
          type: 'button',
          'data-action': 'sub-branch',
          'data-item-id': cid,
          title: onCanvas ? '이미 캔버스에 있어요 — 해당 노드로 이동' : '자식 노드로 펼치기',
          'aria-label': '자식 노드로 펼치기',
        });
        branchBtn.textContent = onCanvas ? '◈' : '＋';
        li.appendChild(branchBtn);
        if (onCanvas) li.classList.add('on-canvas');
        list.appendChild(li);
      }
      if (list.children.length) host.appendChild(list);
    };

    for (const node of nodes) {
      const item = s.items[node.itemId];
      if (!item) continue; // 데이터가 사라진 노드는 그리지 않음
      // r12: 독립 작업(프로젝트 미소속)은 캔버스 노드가 아니라 오늘·예정·미정 위젯에서 표시한다(데이터는 보존)
      if (!isRenderedNode(s, node)) continue;
      const hidden = isHiddenByGroup(node);
      const isProject = isProjectItem(item); // 실제 저장된 노드 타입으로만 판단
      const isNote = item.type === 'note';
      const children = getChildrenIds(s, item.id);
      const parents = getParentIds(s, item.id);
      const checklistKids = children.filter((cid) => {
        const c = s.items[cid];
        return !!c && c.status !== 'archived' && c.status !== 'cancelled' && !nodeIdOfItem(cid);
      });
      const hasChecklist = checklistKids.length > 0;
      const hasAnyChild = children.length > 0;
      const independent = !isProjectOwnedItem(s,item.id) && !isNote;
      const compact = independent && !hasChecklist && !(editing && editing.nodeId === node.id && editing.kind === 'subtask');
      const selected = selection.nodes.has(node.id);

      let progress = null;
      if (isProject) {
        progress = getProjectProgress(s, item.id) || { done: 0, total: 0, pct: 0, hasChildren: false };
      } else if (hasChecklist) {
        progress = getProgress(s, item.id);
      }

      const nodeEl = el('div', 'node' + (isProject ? ' project-node is-project' : ' is-task'), {
        'data-node-id': node.id,
        'data-item-id': item.id,
        tabindex: '0',
        role: 'group',
        'aria-label': `${item.title} ${isProject ? '프로젝트' : '작업'} 노드`,
      });
      nodeEl.style.left = node.x + 'px';
      nodeEl.style.top = node.y + 'px';
      nodeEl.dataset.nodeKind = isProject ? 'project' : 'task';
      if (independent) nodeEl.classList.add('is-independent');
      if (compact) nodeEl.classList.add('is-compact-task');
      if (hidden) nodeEl.style.display = 'none';
      if (!knownNodeIds.has(node.id)) {
        knownNodeIds.add(node.id);
        nodeEl.classList.add('node-enter');
      }
      if (selected) nodeEl.classList.add('selected');
      if (editing && editing.nodeId === node.id) nodeEl.classList.add('is-editing');
      if (node.locked) nodeEl.classList.add('locked');
      if (node.collapsed) nodeEl.classList.add('collapsed');
      if (item.status === 'progress') nodeEl.classList.add('is-progress');
      if (item.status === 'hold') nodeEl.classList.add('is-hold');
      // r39: 프로젝트 노드는 '100% 완료'일 때만 완료 스타일(3안) — 진행 중이면 남은 하위가 있어 미완료로 보인다
      const effectiveDone = isProject ? (progress && progress.hasChildren && progress.total > 0 ? progress.pct >= 100 : item.status === 'done') : item.status === 'done';
      const doneStyle2 = effectiveDone && isDoneStyle2(s, item.id);
      if (effectiveDone) {
        nodeEl.classList.add('is-done');
        if (doneStyle2) nodeEl.classList.add('is-done-2');
        const dm = doneDisplayMode(s);
        if (dm === 'dim') nodeEl.classList.add('is-done-dim');
        else if (dm === 'show') nodeEl.classList.add('is-done-show');
      }
      if (isFocusRevealed(node.id)) nodeEl.classList.add('focus-temp');
      if (focusState && focusState.glowNodeIds && focusState.glowNodeIds.has(node.id)) nodeEl.classList.add('focus-glow');
      if (item.status === 'optional') nodeEl.classList.add('is-optional');
      if (item.status === 'archived') nodeEl.classList.add('is-archived');
      if (item.status === 'cancelled') nodeEl.classList.add('is-cancelled');
      if (item.type === 'note') nodeEl.classList.add('type-note');
      if (item.type === 'event') nodeEl.classList.add('type-event');
      if (item.important) nodeEl.classList.add('is-important');

      // ---- header: 체크박스 + 제목 같은 행 (프로젝트는 폴더 아이콘 + PROJECT 라벨) ----
      const head = el('div', 'node-head');
      if (isProject) {
        const pico = el('span', 'node-proj-ico', { 'aria-hidden': 'true', title: '프로젝트' });
        pico.innerHTML = foldSvg;
        head.appendChild(pico);
        const plabel = el('span', 'node-proj-label');
        plabel.textContent = 'PROJECT';
        head.appendChild(plabel);
      }
      const checkBtn = el('button', 'node-check', { type: 'button', 'aria-label': effectiveDone ? '완료 취소' : '완료 처리' });
      checkBtn.textContent = effectiveDone ? '✓' : '';
      checkBtn.dataset.action = 'check';
      if (isNote) checkBtn.hidden = true;
      head.appendChild(checkBtn);

      const titleWrap = el('div', 'node-title-wrap');
      if (item.important) {
        const star = el('span', 'node-star', { title: '중요 작업' });
        star.innerHTML = lu('star');
        titleWrap.appendChild(star);
      }
      if (editing && editing.nodeId === node.id && editing.kind === 'title') {
        const inp = el('input', 'node-title-input', { type: 'text', value: editing.createdNew ? '' : item.title, placeholder: '제목 입력 (Enter 완료 · Esc 취소)', 'aria-label': '노드 제목' });
        inp.dataset.edit = 'title';
        titleWrap.appendChild(inp);
      } else {
        const h3 = el('button', 'node-title', { type: 'button', 'data-action': 'title', title: '제목 클릭: 완료 · 더블클릭/✎: 상세' });
        h3.textContent = item.title;
        titleWrap.appendChild(h3);
      }
      head.appendChild(titleWrap);
      // r39: 2안(진행 중 프로젝트의 완료 하위)에만 초록 '완료' 뱃지 — 3안(100% 완료 프로젝트)에서는 숨김
      if (doneStyle2) {
        const doneBadge = el('span', 'node-done-badge');
        doneBadge.textContent = '완료';
        head.appendChild(doneBadge);
      }
      // r32: 날짜 배지(12/31(목) · D-1)는 제목 줄이 아니라 제목 아래 메타 줄로 — 제목 폭을 깎지 않는다
      let compactDueEl = null;
      if (compact && effectiveDueAt(item) && effectiveDueAt(item) !== today) {
        const date = el('div', 'compact-due');
        date.innerHTML = nodeDateChip(item,today);
        compactDueEl = date;
      }

      if (node.collapsed) {
        const hid = hiddenDescendantCount(s, node);
        if (hid > 0) {
          const hb = el('span', 'node-hidden-count', { title: `접힘 — 숨겨진 하위 작업 ${hid}개` });
          hb.textContent = `+${hid}`;
          head.appendChild(hb);
        }
      }

      // r32: 우측 도구 아이콘은 제목 흐름에서 빠진 절대 위치 오버레이(.node-tools)에 모은다 —
      //      평소에도 호버·선택 시에도 제목 폭을 깎거나 줄바꿈을 밀어내지 않는다.
      const tools = el('div', 'node-tools');
      const editBtn = el('button', 'node-icon', { type: 'button', title: '제목 수정 (연필)', 'aria-label': '제목 수정', 'data-action': 'edit' });
      editBtn.textContent = '✎';
      tools.appendChild(editBtn);
      if (compact && item.type === 'task') {
        const plus = el('button','node-icon compact-sub-add',{type:'button','data-action':'add-sub','aria-label':'체크리스트 추가',title:'체크리스트 추가'});
        plus.textContent = '＋'; tools.appendChild(plus);
      }

      const lockBtn = el('button', 'node-icon', { type: 'button', title: node.locked ? '위치 고정 해제' : '위치 고정', 'aria-label': '위치 고정', 'data-action': 'lock' });
      lockBtn.textContent = node.locked ? '🔒' : '🔓';
      tools.appendChild(lockBtn);

      // r31: 노드 인라인 휴지통 — 호버·선택·포커스 시 노출, 클릭 시 기존 노드 데이터 삭제 로직(확인 모달 설정 존중 · Undo)
      const delBtn = el('button', 'node-icon node-del', { type: 'button', title: '삭제', 'aria-label': '노드 삭제', 'data-action': 'delete' });
      delBtn.textContent = '🗑';
      tools.appendChild(delBtn);

      if (hasAnyChild || hasChecklist || item.type === 'note') {
        const colBtn = el('button', 'node-icon', { type: 'button', title: node.collapsed ? '펼치기' : '접기', 'aria-label': '접기/펼치기', 'data-action': 'collapse' });
        colBtn.textContent = node.collapsed ? '▸' : '▾';
        tools.appendChild(colBtn);
      }
      head.appendChild(tools);
      nodeEl.appendChild(head);
      if (compactDueEl) nodeEl.appendChild(compactDueEl);

      // ---- body ----
      if (!node.collapsed) {
        const body = el('div', 'node-body');

        if (isProject) {
          // 7절 프로젝트 노드: 큰 진행률 숫자 + 5~6px 바 + 완료/전체 작업 수
          const pct = progress && progress.pct != null ? progress.pct : 0;
          const prow = el('div', 'proj-progress-row');
          const pnum = el('span', 'proj-pct');
          pnum.textContent = `${pct}%`;
          prow.appendChild(pnum);
          const pctLabel = el('span', 'proj-meta');
          pctLabel.textContent = progress && progress.total > 0 ? `완료 ${progress.done}/${progress.total}` : '완료 0/0';
          if (progress && progress.total === 0) pctLabel.title = '하위 작업 없음';
          prow.appendChild(pctLabel);
          body.appendChild(prow);
          const bar = el('div', 'proj-bar');
          bar.setAttribute('role', 'progressbar');
          bar.setAttribute('aria-valuemin', '0');
          bar.setAttribute('aria-valuemax', '100');
          bar.setAttribute('aria-valuenow', String(pct));
          const fill = el('i');
          fill.style.width = pct + '%';
          bar.appendChild(fill);
          body.appendChild(bar);
          if (item.memo) {
            const memo = el('div', 'node-memo');
            memo.textContent = item.memo;
            body.appendChild(memo);
          }
          appendSubList(body, checklistKids);
          if (editing && editing.nodeId === node.id && editing.kind === 'subtask') {
            const inp = el('input', 'node-sub-input', { type: 'text', placeholder: '하위 작업 제목 — Enter 로 계속 추가 (Esc 종료)', 'aria-label': '하위 작업 추가' });
            inp.dataset.edit = 'subtask';
            body.appendChild(inp);
          } else {
            const addBtn = el('button', 'node-add-sub', { type: 'button', 'data-action': 'add-sub' });
            addBtn.textContent = '＋ 하위 작업';
            body.appendChild(addBtn);
          }
        } else if (isNote) {
          if (item.memo) {
            const memo = el('div', 'node-memo');
            memo.textContent = item.memo;
            body.appendChild(memo);
          }
          const conv = el('button', 'node-convert', { type: 'button', 'data-action': 'convert' });
          conv.textContent = '↗ 할 일로 전환';
          body.appendChild(conv);
        } else {
          // 8절 일반 작업 노드: 체크리스트(있는 경우) + 완료 개수·3px 바·접기 + 날짜/ D-day 하단 행
          if (hasChecklist) {
            const pct = progress && progress.pct != null ? progress.pct : 0;
            const chead = el('div', 'task-checklist-head');
            const ctxt = el('span', 'task-check-label');
            ctxt.textContent = `체크리스트 완료 ${progress.done}/${progress.total}`;
            chead.appendChild(ctxt);
            const tog = el('button', 'checklist-toggle', { type: 'button', 'data-action': 'collapse', 'aria-label': '체크리스트 접기', title: '체크리스트 접기' });
            tog.textContent = '▾';
            chead.appendChild(tog);
            body.appendChild(chead);
            const bar = el('div', 'node-bar task-bar');
            bar.setAttribute('role', 'progressbar');
            bar.setAttribute('aria-valuemin', '0');
            bar.setAttribute('aria-valuemax', '100');
            bar.setAttribute('aria-valuenow', String(pct));
            const fill = el('i');
            fill.style.width = pct + '%';
            bar.appendChild(fill);
            body.appendChild(bar);
            appendSubList(body, checklistKids);
          }
          const dateHtml = nodeDateChip(item, today);
          if (dateHtml) {
            const dateRow = el('div', 'node-date-row');
            dateRow.innerHTML = dateHtml;
            body.appendChild(dateRow);
          }
          if (item.memo || item.important) {
            const detail = el('div', 'node-detail');
            // 불필요한 메타데이터(상태 텍스트·'중요 작업' 설명) 제거 — 중요는 ★ 아이콘, 메모는 본문만
            detail.innerHTML = item.memo ? `<span class="nd-memo">${escapeHtml(item.memo)}</span>` : '';
            if (detail.innerHTML) body.appendChild(detail);
          }
          if (editing && editing.nodeId === node.id && editing.kind === 'subtask') {
            const inp = el('input', 'node-sub-input', { type: 'text', placeholder: '하위 작업 제목 — Enter 로 계속 추가 (Esc 종료)', 'aria-label': '하위 작업 추가' });
            inp.dataset.edit = 'subtask';
            body.appendChild(inp);
          } else {
            const addBtn = el('button', 'node-add-sub', { type: 'button', 'data-action': 'add-sub' });
            addBtn.textContent = '＋ 하위 작업';
            body.appendChild(addBtn);
          }
        }
        nodeEl.appendChild(body);
      }

      // ports — 좌(들어오는)·우(나가는)·상·하 모두 드래그해서 연결 시작 가능
      if (!node.collapsed && (!independent || isRenderedNode(s, node))) {
        const port = el('div', 'node-port port-out', { title: '드래그해서 다른 노드·빈 공간에 연결', 'aria-hidden': 'true', 'data-port': 'right' });
        nodeEl.appendChild(port);
        const portIn = el('div', 'node-port port-in', { title: '드래그해서 다른 노드·빈 공간에 연결', 'aria-hidden': 'true', 'data-port': 'left' });
        nodeEl.appendChild(portIn);
        const portTop = el('div', 'node-port port-top', { title: '드래그해서 다른 노드·빈 공간에 연결', 'aria-hidden': 'true', 'data-port': 'top' });
        nodeEl.appendChild(portTop);
        const portBottom = el('div', 'node-port port-bottom', { title: '드래그해서 다른 노드·빈 공간에 연결', 'aria-hidden': 'true', 'data-port': 'bottom' });
        nodeEl.appendChild(portBottom);
      }
      if (item.type !== 'note' && (!independent || isRenderedNode(s, node))) {
        const addChild = el('button', 'node-add-child', { type: 'button', 'data-action': 'add-child', title: '하위 작업 만들기', 'aria-label': '하위 작업 만들기' });
        addChild.textContent = '+';
        nodeEl.appendChild(addChild);
      }
      if (parents.length > 1) {
        const badge = el('span', 'node-badge');
        badge.title = '상위 항목이 여러 개(다중 상위)';
        badge.textContent = `상위 ${parents.length}`;
        nodeEl.appendChild(badge);
      }

      nodeLayer.appendChild(nodeEl);
      if (hidden) { nodeEl.style.display = ''; nodeEl.style.visibility = 'hidden'; }
      const oldSize = sizes.get(node.id);
      if (nodeEl.offsetWidth && nodeEl.offsetHeight) {
        // 변환(scale)과 무관한 레이아웃 크기로 측정 — 축소 배율에서도 포트 중심이 정확히 맞는다
        const mw = nodeEl.offsetWidth, mh = nodeEl.offsetHeight;
        sizes.set(node.id, { w: mw, h: mh });
      } else if (!oldSize) sizes.set(node.id, { w: isProject ? 420 : LAYOUT.nodeW, h: LAYOUT.nodeH });
      if (hidden) { nodeEl.style.display = 'none'; nodeEl.style.visibility = ''; }
    }

    if (connecting) {
      const srcEl = nodeLayer.querySelector(`.node[data-node-id="${connecting.fromNodeId}"]`);
      if (srcEl) srcEl.classList.add('connect-source');
    }

    applyPortMarks();
    updateEmptyHint();
    updateToolbarState();
    observeNodeResize();
    measureLayoutSizes();
    if (editing) focusEditor();
  }

  /* r11: 노드 DOM 크기가 변하면(폰트 로드·호버/선택으로 추가 버튼 노출·편집 등) 즉시 연결선을 다시 계산한다. */
  let nodeResizeObserver = null;
  let edgeRefreshRaf = 0;
  function scheduleEdgeReflowFromDom() {
    if (typeof requestAnimationFrame !== 'function') { measureSizesFromDom(); renderEdges(); return; }
    if (edgeRefreshRaf) return;
    edgeRefreshRaf = requestAnimationFrame(() => {
      edgeRefreshRaf = 0;
      measureSizesFromDom();
      renderEdges();
      renderGroups();
      renderMinimap();
    });
  }
  function observeNodeResize() {
    if (typeof ResizeObserver !== 'function' || !nodeLayer) return;
    if (!nodeResizeObserver) nodeResizeObserver = new ResizeObserver(() => scheduleEdgeReflowFromDom());
    else nodeResizeObserver.disconnect();
    nodeLayer.querySelectorAll('.node').forEach((el) => nodeResizeObserver.observe(el));
  }

  /* ------------------------------ sticky render --------------------------- */

  function stickyColorVars(st) {
    const c = STICKY_COLORS[st.color] || STICKY_COLORS.lime;
    return `--sticky-bg:${c.bg};--sticky-border:${c.border};--sticky-text:${c.text}`;
  }

  function stickyParentNode(st) {
    const s = state();
    return st && st.attachedNodeId ? s.canvas.nodes[st.attachedNodeId] || null : null;
  }

  function stickyParentItem(st) {
    const n = stickyParentNode(st);
    return n ? state().items[n.itemId] || null : null;
  }

  /** D안 소속 탭 — 부모 이름은 매 렌더마다 현재 상태에서 읽으므로 부모 이름을 바꾸면 자동 갱신된다. */
  function stickyTabLabel(st) {
    const p = stickyParentItem(st);
    return p ? `↳ ${p.title}` : '메모';
  }

  function stickyFocus() {
    if (stickyEdit) {
      const inp = stickyLayer.querySelector('.sticky-item-input');
      if (inp) inp.focus();
    }
  }

  function stickyItemRow(st, it) {
    const row = el('div', 'sticky-item' + (it.done ? ' done' : ''), { 'data-sticky-item-id': it.id });
    const grip = el('button', 'sticky-item-grip', {
      type: 'button',
      'data-sticky-grip': it.id,
      title: '드래그해서 순서 변경 · 캔버스/프로젝트로 꺼내기',
      'aria-label': '메모 항목 이동',
    });
    grip.innerHTML = lu('grip');
    row.appendChild(grip);
    const cb = el('button', 'sticky-check', {
      type: 'button',
      'data-sticky-check': it.id,
      'aria-label': it.done ? '완료 취소' : '완료 체크',
      'aria-pressed': it.done ? 'true' : 'false',
    });
    cb.innerHTML = it.done ? lu('check') : '';
    row.appendChild(cb);
    const editingThis = stickyEdit && stickyEdit.stickyId === st.id && stickyEdit.itemId === it.id;
    if (editingThis) {
      const inp = el('input', 'sticky-item-input', { type: 'text', value: it.title, 'aria-label': '항목 수정' });
      inp.dataset.stickyItemInput = '1';
      inp.dataset.stickyId = st.id;
      inp.dataset.itemId = it.id;
      row.appendChild(inp);
    } else {
      const txt = el('button', 'sticky-item-text', {
        type: 'button',
        'data-sticky-item-text': it.id,
        title: '더블클릭해서 수정',
      });
      txt.textContent = it.title;
      row.appendChild(txt);
    }
    const del = el('button', 'sticky-item-del', { type: 'button', 'data-sticky-item-del': it.id, title: '항목 삭제', 'aria-label': '항목 삭제' });
    del.innerHTML = lu('x');
    row.appendChild(del);
    return row;
  }

  function stickyDraftRow(st) {
    const row = el('div', 'sticky-item is-draft');
    const inp = el('input', 'sticky-item-input', {
      type: 'text',
      placeholder: '내용을 입력하세요',
      'aria-label': '메모 내용 입력',
      autocomplete: 'off',
    });
    inp.dataset.stickyItemInput = '1';
    inp.dataset.stickyId = st.id;
    inp.dataset.draft = '1';
    row.appendChild(inp);
    return row;
  }

  function stickyMenuHtml(st) {
    const swatches = STICKY_COLOR_KEYS.map((key) => {
      const c = STICKY_COLORS[key];
      const on = st.color === key;
      return `<button type="button" class="sticky-swatch${on ? ' is-on' : ''}" data-sticky-color="${key}" title="${escapeHtml(c.label)}" aria-label="${escapeHtml(c.label)}" aria-pressed="${on ? 'true' : 'false'}"><i style="background:${c.bg};border-color:${c.border}"></i>${on ? lu('check') : ''}</button>`;
    }).join('');
    const attached = !!(st.attachedNodeId && state().canvas.nodes[st.attachedNodeId]);
    const sNow = state();
    const targets = Object.values(sNow.canvas.nodes).filter((n) => {
      const it = sNow.items[n.itemId];
      if (!it || it.status === 'archived' || it.status === 'cancelled') return false;
      if (attached && n.id === st.attachedNodeId) return false;
      return true;
    });
    const reparentOpen = stickyMenuSub === st.id;
    const reparentList = reparentOpen && targets.length
      ? `<div class="sm-reparent-list" role="group" aria-label="소속 변경 대상">${targets
          .map((n) => `<button type="button" class="sm-reparent-item" data-sticky-reparent="${n.id}">${escapeHtml(sNow.items[n.itemId].title)}</button>`)
          .join('')}</div>`
      : '';
    const noteLinked = st.fromNote === true;
    // r17b: '캔버스에서 빼기(메모 유지)' 와 '메모 삭제(목록에서도 삭제)' 를 라벨·설명으로 분명히 구분한다
    return `<div class="sticky-menu" role="menu" aria-label="메모 더보기">
      <div class="sm-label">색상</div>
      <div class="sm-swatches">${swatches}</div>
      ${targets.length ? `<button type="button" class="sm-item" data-sticky-action="reparent" role="menuitem" aria-expanded="${reparentOpen ? 'true' : 'false'}">${lu('link')}<span>소속 변경</span></button>` : ''}
      ${reparentList}
      ${attached ? `<button type="button" class="sm-item" data-sticky-action="detach" role="menuitem">${lu('unlink')}<span>소속 해제</span></button>` : ''}
      ${noteLinked ? `<button type="button" class="sm-item" data-sticky-action="duplicate" role="menuitem">${lu('plus')}<span>복제</span></button>
      <button type="button" class="sm-item" data-sticky-action="undock-canvas" role="menuitem" title="캔버스에서만 빼요 — 메모 목록(사이드바)에는 그대로 남아요">${lu('unlink')}<span class="sm-text"><span>캔버스에서 빼기</span><small>메모 목록에는 그대로 유지</small></span></button>` : ''}
      <button type="button" class="sm-item sm-danger" data-sticky-action="delete" role="menuitem" title="${noteLinked ? '메모 목록에서도 함께 삭제해요' : '포스트잇을 삭제해요'}">${lu('trash')}<span class="sm-text"><span>${noteLinked ? '메모 삭제' : '포스트잇 삭제'}</span><small>${noteLinked ? '메모 목록에서도 함께 삭제' : '캔버스에서만 삭제'}</small></span></button>
    </div>`;
  }

  /* ------------------------- r33: 텍스트 포스트잇 높이 자동 확장 -------------------------
     글을 입력하다 현재 포스트잇 높이를 넘치면(scrollHeight > clientHeight) 카드 높이를 내용 분량만큼 늘린다.
     사용자가 수동으로 키운 높이는 그대로 두고(줄이지 않음) 넘치는 만큼만 더한다.
     입력 중에는 DOM 스타일만 즉시 바꾸고(포커스·커서 유지), 상태에는 defer 로 조용히 반영해
     기존 디바운스 메모 저장(updateItem)이 함께 persist 하도록 한다. */
  function stickyTextOverflowPx(ta) {
    if (!ta) return 0;
    const sh = Number(ta.scrollHeight) || 0;
    const ch = Number(ta.clientHeight) || 0;
    if (!(sh > 0 && ch > 0)) return 0;
    const extra = sh - ch;
    return extra > 1 ? Math.ceil(extra) : 0;
  }

  /** 텍스트 포스트잇이 내용보다 작으면 카드 높이를 내용만큼 키운다. 키운 높이(px)를 반환, 변화 없으면 0. */
  function growStickyTextToFit(elSt, stickyId) {
    if (!elSt) return 0;
    const ta = elSt.querySelector('.sticky-note-text');
    const extra = stickyTextOverflowPx(ta);
    if (!extra) return 0;
    const curH = elSt.offsetHeight || 0;
    if (!(curH > 0)) return 0;
    const curW = elSt.offsetWidth || 240;
    const nextH = clampStickySize(curW, curH + extra).h;
    if (!(nextH > curH)) return 0;
    // DOM 스타일만 즉시 반영 — textarea value/포커스/커서를 건드리지 않는다
    elSt.style.height = nextH + 'px';
    elSt.classList.remove('is-auto-h');
    stickySizes.set(stickyId, { w: curW, h: nextH });
    const st = state().stickies[stickyId];
    if (st && !(st.h === nextH && st.autoH === false)) {
      // defer: emit/persist 없이 상태만 갱신(입력 중 재렌더 금지) — 디바운스 저장이 이어서 persist 한다
      store.resizeSticky(stickyId, { h: nextH, autoH: false }, { defer: true, checkpoint: false, label: '메모 높이 자동 확장' });
    }
    return nextH;
  }

  /** autoFitSticky 용 — textarea 의 내용 자연 높이(패딩 포함, 최소 72px). DOM 은 건드리지 않고 복제본으로 잰다. */
  function stickyTextNaturalHeight(ta) {
    if (!ta) return 0;
    const MinH = 72;
    if (typeof document === 'undefined' || !document.body || !document.createElement) return MinH;
    try {
      const cs = getComputedStyle(ta);
      const w = ta.offsetWidth || 200;
      const probe = document.createElement('textarea');
      probe.className = 'sticky-note-text';
      probe.value = String(ta.value || '');
      probe.style.cssText = `position:absolute;left:-9999px;top:-9999px;visibility:hidden;pointer-events:none;display:block;width:${w}px;height:1px;min-height:0;max-height:none;overflow:hidden;resize:none;box-sizing:border-box;`;
      if (cs) {
        probe.style.fontSize = cs.fontSize;
        probe.style.fontFamily = cs.fontFamily;
        probe.style.lineHeight = cs.lineHeight;
        probe.style.letterSpacing = cs.letterSpacing;
        probe.style.padding = cs.padding;
      }
      document.body.appendChild(probe);
      const h = probe.scrollHeight || 0;
      document.body.removeChild(probe);
      // 기본 rows="4" 높이(4줄)는 짧은 글에서도 유지 — 내용이 그보다 짧으면 4줄 높이를 돌려준다
      const lh = cs ? (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 || 20.25) : 20.25;
      const padV = cs ? ((parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)) : 6;
      const base4 = Math.ceil(4 * lh + padV);
      return Math.max(MinH, base4, Math.ceil(h));
    } catch (e) {
      return Math.max(MinH, Number(ta.scrollHeight) || MinH);
    }
  }

  /** r34: 접힌 포스트잇 요약 — 본문(textMemo·items·legacy text/title)에서 첫 번째 비어 있지 않은 줄을 찾는다 */
  function stickyCollapsedSummary(view, items) {
    const list = Array.isArray(items) ? items : [];
    const cleanLine = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    // r25 빈 메모 판별과 같은 자리표시자·기본 제목은 내용이 아니다
    const emptyBodies = ['여기에 바로 적어보세요', '빈 메모', '새 메모', '내용 없음', '메모', '제목 없음', '제목 없는 메모', '체크리스트'];
    const pickLine = (raw) => {
      const lines = String(raw == null ? '' : raw).split(/\r?\n/);
      for (const line of lines) {
        const t = cleanLine(line);
        if (t && emptyBodies.indexOf(t) === -1) return t;
      }
      return '';
    };
    if (view && view.isChecklist) {
      const firstItem = list.map((x) => cleanLine(x && x.title)).find(Boolean) || '';
      return { text: firstItem, count: list.length };
    }
    if (list.length) {
      const firstItem = list.map((x) => cleanLine(x && x.title)).find(Boolean) || '';
      return { text: firstItem, count: list.length };
    }
    // 텍스트 메모(fromNote): 본문(it.memo) → 레거시 text → 제목/noteTitle 순으로 첫 비어 있지 않은 줄
    const candidates = [view && view.textMemo, view && view.text, view && view.noteTitle, view && view.title];
    for (const c of candidates) {
      const line = pickLine(c);
      if (line) return { text: line, count: 0 };
    }
    return { text: '', count: 0 };
  }

  function renderStickies() {
    if (!stickyLayer) return;
    const s = state();
    // r33: 입력 중 디바운스 저장으로 재렌더되어도 textarea 포커스·커서 위치가 날아가지 않게 복원용으로 기억
    const prevActive = typeof document !== 'undefined' ? document.activeElement : null;
    const keepFocus = prevActive && prevActive.classList && prevActive.classList.contains('sticky-note-text')
      ? { sid: prevActive.dataset.stickyNoteText, start: prevActive.selectionStart, end: prevActive.selectionEnd, dir: prevActive.selectionDirection, scrollTop: prevActive.scrollTop }
      : null;
    const grownIds = [];
    stickyLayer.innerHTML = '';
    const stickies = Object.values(s.stickies || {});
    for (const st of stickies) {
      const view = stickyNoteView(s, st.id) || st; // r17 P0.1: 메모 항목이 원본(제목·색·내용)
      const attached = !!(st.attachedNodeId && s.canvas.nodes[st.attachedNodeId]);
      const hidden = isStickyHidden(st);
      const selected = selection.stickies.has(st.id);
      const collapsed = !!st.collapsed;
      const autoH = st.autoH !== false;
      const cls = ['sticky', hidden ? 'is-hidden' : '', selected ? 'selected' : '', attached ? 'is-attached' : '', collapsed ? 'is-collapsed' : '', autoH ? 'is-auto-h' : '', stickyDrag && stickyDrag.stickyId === st.id && stickyDrag.moved ? 'dragging' : '', stickyMenuId === st.id ? 'menu-open' : ''].filter(Boolean).join(' ');
      if (hidden) {
        // 접힌 프로젝트/필터로 숨겨진 메모는 그리지 않지만 크기 정보는 유지
        stickySizes.set(st.id, { w: st.w, h: st.h });
        continue;
      }
      const color = STICKY_COLORS[view.color] || STICKY_COLORS.lime;
      const elSt = el('div', cls, { 'data-sticky-id': st.id, 'data-color': view.color, 'data-from-note': view.fromNote ? '1' : '0', tabindex: '0', role: 'group', 'aria-label': `${view.title || '제목 없는 메모'} 메모` });
      elSt.style.setProperty('--sticky-bg', color.bg);
      elSt.style.setProperty('--sticky-border', color.border);
      elSt.style.setProperty('--sticky-text', color.text);
      elSt.style.left = st.x + 'px';
      elSt.style.top = st.y + 'px';
      elSt.style.width = (collapsed && Number.isFinite(st.expandedW) ? st.expandedW : st.w) + 'px';
      if (!collapsed && !autoH) elSt.style.height = st.h + 'px';

      // ---- D안 상단: 소속 탭(왼쪽) + 접기/더보기(오른쪽, 같은 높이) ----
      const head = el('div', 'sticky-head');
      const tab = el('span', 'sticky-tab' + (attached ? ' is-attached-tab' : ''), {
        title: attached ? `소속: ${stickyTabLabel(st).replace(/^↳\s*/, '')} — 부모와 함께 이동합니다` : '독립 메모',
      });
      tab.textContent = stickyTabLabel(st);
      head.appendChild(tab);
      const headActs = el('span', 'sticky-head-actions');
      const colBtn = el('button', 'sticky-collapse-btn', {
        type: 'button',
        'data-sticky-collapse': st.id,
        title: collapsed ? '펼치기' : '접기',
        'aria-label': collapsed ? '메모 펼치기' : '메모 접기',
        'aria-expanded': collapsed ? 'false' : 'true',
      });
      colBtn.textContent = collapsed ? '⌄' : '⌃';
      headActs.appendChild(colBtn);
      const more = el('button', 'sticky-more', { type: 'button', 'data-sticky-more': st.id, title: '색상 · 소속 변경 · 삭제', 'aria-label': '메모 더보기', 'aria-haspopup': 'menu', 'aria-expanded': stickyMenuId === st.id ? 'true' : 'false' });
      more.innerHTML = lu('more');
      headActs.appendChild(more);
      // r17b: 포스트잇 우상단 휴지통 = 메모 삭제(원본 메모+사이드바 목록에서도 함께 제거). 캔버스에서만 빼기는 더보기 메뉴.
      const headDel = el('button', 'sticky-del-btn', {
        type: 'button',
        'data-sticky-del': st.id,
        title: view.fromNote ? '메모 삭제 — 메모 목록에서도 함께 사라져요' : '포스트잇 삭제 (Ctrl+Z 로 되돌릴 수 있음)',
        'aria-label': view.fromNote ? '메모 삭제 (목록에서도 함께 삭제)' : '포스트잇 삭제',
      });
      headDel.innerHTML = lu('trash');
      headActs.appendChild(headDel);
      head.appendChild(headActs);
      elSt.appendChild(head);
      if (stickyMenuId === st.id) {
        const wrap = el('div', 'sticky-menu-wrap');
        wrap.innerHTML = stickyMenuHtml(view);
        elSt.appendChild(wrap.firstElementChild || wrap);
      }

      const items = Array.isArray(view.items) ? view.items : [];
      if (collapsed) {
        // ---- r34: 접힌 상태 — 본문의 첫 번째 비어 있지 않은 줄(체크리스트면 첫 항목 + 개수) · 정말 비었을 때만 '빈 메모' ----
        const cbody = el('div', 'sticky-collapsed-body');
        const sum = stickyCollapsedSummary(view, items);
        const prev = el('span', 'sticky-preview');
        prev.textContent = sum.text || '빈 메모';
        if (sum.text) prev.title = sum.text;
        cbody.appendChild(prev);
        if (sum.text && sum.count > 0) {
          const cnt = el('span', 'sticky-item-count');
          cnt.textContent = `${sum.count}개 항목`;
          cbody.appendChild(cnt);
        }
        elSt.appendChild(cbody);
      } else {
        // ---- r19: 제목 입력칸 없이 바로 본문(텍스트/체크리스트)만 — 클릭하면 즉시 입력 ----
        const body = el('div', 'sticky-body');
        if (!view.fromNote && view.title) {
          // 레거시(승격 전) 포스트잇 제목은 읽기 전용 캡션으로만 표시
          const lg = el('span', 'sticky-legacy-title', { title: '기존 포스트잇 제목' });
          lg.textContent = view.title;
          body.appendChild(lg);
        }
        if (view.fromNote && !view.isChecklist) {
          // r17/r19: 텍스트 메모 — 제목 없이 메모 항목의 memo 를 그대로 편집(사이드바와 즉시 동기화)
          const ta = el('textarea', 'sticky-note-text', { rows: '4', placeholder: '바로 적어보세요…', 'aria-label': '메모 내용' });
          ta.dataset.stickyNoteText = st.id;
          ta.value = view.textMemo || '';
          body.appendChild(ta);
        } else {
          const list = el('div', 'sticky-list');
          const draftHere = stickyEdit && stickyEdit.stickyId === st.id && stickyEdit.itemId === null;
          let draftPlaced = false;
          for (const it of items) {
            if (draftHere && stickyEdit.insertBeforeId === it.id) {
              list.appendChild(stickyDraftRow(st));
              draftPlaced = true;
            }
            list.appendChild(stickyItemRow(view, it));
          }
          if (draftHere && !draftPlaced) list.appendChild(stickyDraftRow(st));
          if (!items.length && !draftHere && !view.title) {
            const ph = el('button', 'sticky-placeholder', { type: 'button', 'data-sticky-add': st.id });
            ph.textContent = '바로 적어보세요…';
            list.appendChild(ph);
          }
          body.appendChild(list);
          const add = el('button', 'sticky-add', { type: 'button', 'data-sticky-add': st.id });
          add.innerHTML = `${lu('plus')}<span>항목 추가</span>`;
          body.appendChild(add);
        }
        elSt.appendChild(body);
      }

      // ---- resize handles: 8방향(4모서리 + 4변) ----
      const dirLabel = { n: '위 변', s: '아래 변', e: '오른쪽 변', w: '왼쪽 변', ne: '오른쪽 위 모서리', nw: '왼쪽 위 모서리', se: '오른쪽 아래 모서리', sw: '왼쪽 아래 모서리' };
      for (const dir of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
        const h = el('div', 'sticky-resize rh-' + dir, { 'data-sticky-resize': st.id, 'data-dir': dir, role: 'separator', 'aria-label': `메모 크기 조절 (${dirLabel[dir]})`, 'aria-orientation': dir === 'n' || dir === 's' ? 'horizontal' : dir === 'e' || dir === 'w' ? 'vertical' : 'diagonal', title: '드래그해서 크기 조절 · 더블클릭하면 내용에 맞춤' });
        elSt.appendChild(h);
      }

      stickyLayer.appendChild(elSt);
      // r33: 텍스트 포스트잇 — 저장된 높이(또는 4줄 기본 높이)에 내용이 넘치면 내용 분량만큼 세로로 늘린다
      if (!collapsed) {
        const g = growStickyTextToFit(elSt, st.id);
        if (g > 0) grownIds.push(st.id);
      }
      stickySizes.set(st.id, { w: elSt.offsetWidth || st.w, h: elSt.offsetHeight || (collapsed ? 48 : st.h) });
      if (isFocusRevealed(st.attachedNodeId || '') || isStickyFocusRevealed(st.id)) elSt.classList.add('focus-temp');
      if (focusState && focusState.glowStickyIds && focusState.glowStickyIds.has(st.id)) elSt.classList.add('focus-glow');
    }
    stickyFocus();
    renderStickyLinks();
    if (noteTextFocus) {
      const fid = noteTextFocus;
      noteTextFocus = null;
      const ta = stickyLayer.querySelector(`.sticky-note-text[data-sticky-note-text="${fid}"]`);
      if (ta && ta.focus) {
        ta.focus();
        try { const len = String(ta.value || '').length; if (ta.setSelectionRange) ta.setSelectionRange(len, len); } catch (e) { /* 무시 */ }
      }
    } else if (keepFocus && keepFocus.sid) {
      const ta = stickyLayer.querySelector(`.sticky-note-text[data-sticky-note-text="${keepFocus.sid}"]`);
      if (ta && ta.focus) {
        try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); }
        try {
          const len = String(ta.value || '').length;
          const st0 = Number.isFinite(keepFocus.start) ? Math.min(keepFocus.start, len) : len;
          const en0 = Number.isFinite(keepFocus.end) ? Math.min(keepFocus.end, len) : len;
          if (ta.setSelectionRange) ta.setSelectionRange(st0, en0, keepFocus.dir || 'none');
        } catch (e) { /* 무시 */ }
        if (Number.isFinite(keepFocus.scrollTop)) ta.scrollTop = keepFocus.scrollTop;
      }
    }
    if (stickyHighlightId) {
      const hel = stickyLayer.querySelector(`.sticky[data-sticky-id="${stickyHighlightId}"]`);
      if (hel) hel.classList.add('sticky-locate-flash');
    }
    // 렌더 중 자란 높이는 렌더가 끝난 뒤 한 번만 저장(emit → 재렌더되어도 이제 넘침이 없어 멈춘다)
    if (grownIds.length && typeof setTimeout === 'function') {
      setTimeout(() => {
        for (const gid of grownIds) {
          const stG = state().stickies[gid];
          if (stG && stG.autoH === false) {
            if (stickyResize && stickyResize.stickyId === gid) continue;
            store.resizeSticky(gid, { h: stG.h, autoH: false }, { checkpoint: false, label: '메모 높이 자동 확장' });
          }
        }
      }, 0);
    }
  }

  /* ---- 5차 10절: 부모 노드 ↔ 부착 메모 짧은 점선(팔레트 연동 · 화살표/포트 없음 · 접어도 유지) ---- */
  function rectEdgePoints(a, b) {
    // 두 사각형 중심을 잇는 직선이 각 사각형의 변과 만나는 지점(서로를 향하는 변)
    const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const dx = bc.x - ac.x;
    const dy = bc.y - ac.y;
    if (!dx && !dy) return null;
    const clip = (c, r, vx, vy) => {
      const hw = r.w / 2, hh = r.h / 2;
      const tx = vx === 0 ? Infinity : hw / Math.abs(vx);
      const ty = vy === 0 ? Infinity : hh / Math.abs(vy);
      const t = Math.min(tx, ty);
      return { x: c.x + vx * t, y: c.y + vy * t };
    };
    const p1 = clip(ac, a, dx, dy);
    const p2 = clip(bc, b, -dx, -dy);
    return { x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y };
  }

  function renderStickyLinks() {
    if (!stickyLinkLayer) return;
    stickyLinkLayer.innerHTML = '';
    const s = state();
    for (const st of Object.values(s.stickies || {})) {
      const node = stickyParentNode(st);
      if (!node || isStickyHidden(st)) continue;
      const nEl = nodeLayer.querySelector(`.node[data-node-id="${node.id}"]`);
      const stEl = stickyLayer.querySelector(`.sticky[data-sticky-id="${st.id}"]`);
      if ((nEl && nEl.style.display === 'none') || !stEl) continue;
      const nsz = sizes.get(node.id) || { w: LAYOUT.nodeW, h: LAYOUT.nodeH };
      const ssz = stickySizes.get(st.id) || { w: st.w, h: st.h };
      // 드래그/리사이즈 미리보기 중에는 DOM 의 현재 좌표를 우선(무지연 동반 이동)
      const nx = nEl && nEl.style.left ? parseFloat(nEl.style.left) : node.x;
      const ny = nEl && nEl.style.top ? parseFloat(nEl.style.top) : node.y;
      const sx = stEl && stEl.style.left ? parseFloat(stEl.style.left) : st.x;
      const sy = stEl && stEl.style.top ? parseFloat(stEl.style.top) : st.y;
      const sw = stEl && stEl.offsetWidth ? stEl.offsetWidth : ssz.w;
      const sh = stEl && stEl.offsetHeight ? stEl.offsetHeight : ssz.h;
      // r50: 꺾인 엘보 없이 언제나 곧은 일직선(line) — 포스트잇이 노드 오른쪽에 있으면
      //      노드 오른쪽 위쪽(같은 top 기준)에서 포스트잇 왼쪽 같은 높이로 수평 일직선을 긋는다.
      //      색·굵기·점선은 styles.css(.sticky-link)가 테마별로 정한다(여린 크림/골드 1.2px, 4 4).
      let linkEl;
      const gapX = sx - (nx + nsz.w);
      if (gapX >= -2) {
        const off = Math.max(8, Math.min(28, nsz.h / 2, sh / 2));
        const x1 = Math.round(nx + nsz.w), y1 = Math.round(ny + off);
        const x2 = Math.round(sx), y2 = Math.round(sy + off);
        linkEl = svgEl('line', {
          class: 'sticky-link',
          x1, y1, x2, y2,
          'vector-effect': 'non-scaling-stroke',
        });
      } else {
        const pt = rectEdgePoints({ x: nx, y: ny, w: nsz.w, h: nsz.h }, { x: sx, y: sy, w: sw, h: sh });
        if (!pt) continue;
        linkEl = svgEl('line', {
          class: 'sticky-link',
          x1: Math.round(pt.x1), y1: Math.round(pt.y1), x2: Math.round(pt.x2), y2: Math.round(pt.y2),
          'vector-effect': 'non-scaling-stroke',
        });
      }
      stickyLinkLayer.appendChild(linkEl);
    }
  }

  /* ------------------------------ sticky actions -------------------------- */

  function findNodeElUnder(clientX, clientY) {
    if (typeof document.elementFromPoint !== 'function') return null;
    const over = document.elementFromPoint(clientX, clientY);
    return over && over.closest ? over.closest('#node-layer .node[data-node-id]') : null;
  }
  function findStickyElUnder(clientX, clientY) {
    if (typeof document.elementFromPoint !== 'function') return null;
    const over = document.elementFromPoint(clientX, clientY);
    return over && over.closest ? over.closest('#sticky-layer .sticky[data-sticky-id]') : null;
  }

  function clearStickyAttachMarks() {
    nodeLayer.querySelectorAll('.sticky-attach-target').forEach((n) => n.classList.remove('sticky-attach-target'));
    stickyLayer.querySelectorAll('.sticky.sticky-drop-target, .sticky.project-drop-target').forEach((n) => n.classList.remove('sticky-drop-target', 'project-drop-target'));
  }

  function selectSticky(stickyId, additive) {
    if (!additive) {
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.widgets.clear();
    }
    selection.stickies.add(stickyId);
    hideEdgeMenu();
    updateSelectionClasses();
    renderStickies();
    updateToolbarState();
  }

  function ensureStickyGuideEl() {
    if (stickyGuideEl && stickyGuideEl.parentElement === world) return stickyGuideEl;
    stickyGuideEl = el('div', 'sticky-attach-guide', { 'aria-hidden': 'true' });
    stickyGuideEl.style.display = 'none';
    world.appendChild(stickyGuideEl);
    return stickyGuideEl;
  }

  function ensureDropGuideEl() {
    if (dropGuideEl && dropGuideEl.parentElement === world) return dropGuideEl;
    dropGuideEl = el('div', 'drop-insert-guide', { 'aria-hidden': 'true' });
    dropGuideEl.style.display = 'none';
    world.appendChild(dropGuideEl);
    return dropGuideEl;
  }

  function hideDropGuide() {
    if (dropGuideEl) dropGuideEl.style.display = 'none';
  }

  function clearStickyAttachPreview() {
    stickyAttachPreview = null;
    if (stickyGuideEl) stickyGuideEl.style.display = 'none';
    if (tempLayer && tempLayer.querySelectorAll) tempLayer.querySelectorAll('.sticky-attach-preview').forEach((n) => n.remove());
  }

  /** 드래그 중인 메모의 포인터(월드 좌표) 근처(노드 카드 + 14px)에 있는 부모 노드 후보 */
  function attachNodeAtWorld(wx, wy, selfStickyId) {
    const s = state();
    let best = null;
    let bestD = Infinity;
    for (const n of Object.values(s.canvas.nodes)) {
      const it = s.items[n.itemId];
      if (!it || it.status === 'archived' || it.status === 'cancelled') continue;
      const nEl = nodeLayer.querySelector(`.node[data-node-id="${n.id}"]`);
      if (nEl && nEl.style.display === 'none') continue;
      const sz = sizes.get(n.id) || { w: 300, h: 140 };
      const pad = 14;
      if (wx < n.x - pad || wx > n.x + sz.w + pad || wy < n.y - pad || wy > n.y + sz.h + pad) continue;
      const dx = Math.max(n.x - wx, 0, wx - (n.x + sz.w));
      const dy = Math.max(n.y - wy, 0, wy - (n.y + sz.h));
      const d = dx + dy;
      void selfStickyId;
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  /** 부착 시 배치될 위치(월드 좌표) — 메모 가운데가 노드 안이면 노드 옆 첫 빈 자리, 아니면 놓은 그대로 */
  function computeAttachGuidePosition(node, st, curX, curY, selfStickyId) {
    const s = state();
    const szNode = sizes.get(node.id) || { w: 300, h: 140 };
    const w = st.w;
    const h = (stickySizes.get(st.id) && stickySizes.get(st.id).h) || st.h || 160;
    const cx = curX + w / 2;
    const cy = curY + h / 2;
    const overNode = cx > node.x && cx < node.x + szNode.w && cy > node.y && cy < node.y + szNode.h;
    if (!overNode) return { x: curX, y: curY };
    const cands = [
      { x: node.x + szNode.w + 24, y: node.y },
      { x: node.x, y: node.y + szNode.h + 24 },
      { x: node.x - w - 24, y: node.y },
      { x: node.x, y: node.y - h - 24 },
    ];
    const blocked = (c) => {
      const r = { x: c.x, y: c.y, w, h };
      const hit = (o) => r.x < o.x + o.w + 8 && r.x + r.w + 8 > o.x && r.y < o.y + o.h + 8 && r.y + r.h + 8 > o.y;
      for (const n2 of Object.values(s.canvas.nodes)) {
        if (n2.id === node.id) continue;
        const sz2 = sizes.get(n2.id) || { w: 300, h: 140 };
        if (hit({ x: n2.x, y: n2.y, w: sz2.w, h: sz2.h })) return true;
      }
      for (const s2 of Object.values(s.stickies || {})) {
        if (s2.id === selfStickyId) continue;
        const ss = stickySizes.get(s2.id) || { w: s2.w, h: s2.h };
        if (hit({ x: s2.x, y: s2.y, w: ss.w, h: ss.h })) return true;
      }
      return false;
    };
    return cands.find((c) => !blocked(c)) || cands[0];
  }

  function previewStickyAttach(st, node, guide) {
    const elG = ensureStickyGuideEl();
    const color = STICKY_COLORS[st.color] || STICKY_COLORS.lime;
    const h = (stickySizes.get(st.id) && stickySizes.get(st.id).h) || st.h || 160;
    elG.style.display = 'block';
    elG.style.left = Math.round(guide.x) + 'px';
    elG.style.top = Math.round(guide.y) + 'px';
    elG.style.width = Math.round(st.w) + 'px';
    elG.style.height = Math.round(h) + 'px';
    elG.style.borderColor = color.border;
    const nsz = sizes.get(node.id) || { w: 300, h: 140 };
    const pt = rectEdgePoints({ x: node.x, y: node.y, w: nsz.w, h: nsz.h }, { x: guide.x, y: guide.y, w: st.w, h });
    if (tempLayer && tempLayer.querySelectorAll) tempLayer.querySelectorAll('.sticky-attach-preview').forEach((n) => n.remove());
    if (pt) {
      const line = svgEl('line', {
        class: 'sticky-attach-preview',
        x1: Math.round(pt.x1), y1: Math.round(pt.y1), x2: Math.round(pt.x2), y2: Math.round(pt.y2),
        stroke: color.border,
      });
      tempLayer.appendChild(line);
    }
  }

  function startStickyDrag(e, stickyEl, opts) {
    const o = opts || {};
    const stickyId = stickyEl.dataset.stickyId;
    const st = state().stickies[stickyId];
    if (!st) return;
    stickyMenuId = null;
    stickyMenuSub = null;
    const additive = !!(e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode);
    // r12: Shift 다중 선택 — 선택된 노드·위젯·다른 포스트잇도 함께 이동(잠긴 요소 제외)
    const nodeStarts = new Map();
    const widgetStarts = new Map();
    const stickyStarts = new Map();
    if (additive && selection.stickies.has(stickyId)) {
      for (const nid of selection.nodes) {
        const n = state().canvas.nodes[nid];
        if (n && !n.locked && canvasAreaOfItem(state(), n.itemId, store.today()) === 'projects') nodeStarts.set(nid, { x: n.x, y: n.y });
      }
      const ws0 = workspaceOf(state());
      const defs0 = wsDefaults(state());
      for (const wid of selection.widgets) {
        const ww = ws0.widgets[wid];
        if (!ww || ww.docked || ww.locked) continue;
        const ee = wsEffectiveWidget(wid, ws0, defs0);
        const elW = findWidgetEl(wid);
        widgetStarts.set(wid, { x: ee.x, y: ee.y, w: ee.w, h: elW ? elW.offsetHeight : ww.h });
      }
      for (const sid of selection.stickies) {
        if (sid === stickyId) continue;
        const st0 = state().stickies[sid];
        if (!st0 || st0.locked) continue;
        if (st0.attachedNodeId && nodeStarts.has(st0.attachedNodeId)) continue;
        stickyStarts.set(sid, { x: st0.x, y: st0.y });
      }
    }
    stickyDrag = {
      stickyId,
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      startX: e.clientX,
      startY: e.clientY,
      st: { x: st.x, y: st.y, w: elStWidth(stickyEl, st), h: elStHeight(stickyEl, st) },
      moved: false,
      attachTarget: null,
      guide: null,
      nodeStarts,
      widgetStarts,
      stickyStarts,
      toggleOnClick: o.toggleOnClick ? stickyId : null,
      lastDx: 0,
      lastDy: 0,
    };
    capturePointer(viewport, e.pointerId);
  }

  function elStWidth(stickyEl, st) {
    return (stickyEl && stickyEl.offsetWidth) || st.w;
  }
  function elStHeight(stickyEl, st) {
    return (stickyEl && stickyEl.offsetHeight) || st.h;
  }

  function updateStickyDrag(e) {
    if (!stickyDrag) return;
    const v = currentView();
    const dx = (e.clientX - stickyDrag.startX) / v.zoom;
    const dy = (e.clientY - stickyDrag.startY) / v.zoom;
    if (!stickyDrag.moved && Math.hypot(dx, dy) * v.zoom < 4) return;
    stickyDrag.moved = true;
    const st = state().stickies[stickyDrag.stickyId];
    if (!st) return;
    let nx = Math.round(stickyDrag.st.x + dx);
    let ny = Math.round(stickyDrag.st.y + dy);
    const elSt = stickyLayer.querySelector(`.sticky[data-sticky-id="${stickyDrag.stickyId}"]`);
    clearStickyAttachMarks();
    clearStickyAttachPreview();
    const wpt = screenToWorld(e.clientX, e.clientY);
    const targetNode = attachNodeAtWorld(wpt.x, wpt.y, stickyDrag.stickyId);
    stickyDrag.attachTarget = targetNode ? targetNode.id : null;
    stickyDrag.guide = null;
    if (targetNode) {
      const guide = computeAttachGuidePosition(targetNode, st, nx, ny, stickyDrag.stickyId);
      stickyDrag.guide = guide;
      nx = guide.x;
      ny = guide.y;
      const nEl = nodeLayer.querySelector(`.node[data-node-id="${targetNode.id}"]`);
      if (nEl) nEl.classList.add('sticky-attach-target');
      previewStickyAttach(st, targetNode, guide);
    }
    if (elSt) {
      elSt.style.left = nx + 'px';
      elSt.style.top = ny + 'px';
      elSt.classList.add('dragging');
    }
    stickyDrag.x = nx;
    stickyDrag.y = ny;
    // 함께 선택된 요소도 같은 델타로 미리보기 이동
    const ddx = nx - stickyDrag.st.x;
    const ddy = ny - stickyDrag.st.y;
    stickyDrag.lastDx = ddx;
    stickyDrag.lastDy = ddy;
    if (stickyDrag.nodeStarts && stickyDrag.nodeStarts.size) {
      for (const [nid, ns] of stickyDrag.nodeStarts) {
        const elN = nodeLayer.querySelector(`.node[data-node-id="${nid}"]`);
        if (elN) { elN.style.left = ns.x + ddx + 'px'; elN.style.top = ns.y + ddy + 'px'; elN.classList.add('dragging'); }
        for (const stk of Object.values(state().stickies || {})) {
          if (stk.attachedNodeId !== nid) continue;
          const stEl = stickyLayer.querySelector(`.sticky[data-sticky-id="${stk.id}"]`);
          if (stEl) { stEl.style.left = stk.x + ddx + 'px'; stEl.style.top = stk.y + ddy + 'px'; }
        }
      }
    }
    if (stickyDrag.widgetStarts && stickyDrag.widgetStarts.size) {
      for (const [wid, wst] of stickyDrag.widgetStarts) {
        const elW = findWidgetEl(wid);
        if (elW) { elW.style.left = wst.x + ddx + 'px'; elW.style.top = wst.y + ddy + 'px'; elW.classList.add('dragging'); }
      }
    }
    if (stickyDrag.stickyStarts && stickyDrag.stickyStarts.size) {
      for (const [sid, ss] of stickyDrag.stickyStarts) {
        const stEl = stickyLayer.querySelector(`.sticky[data-sticky-id="${sid}"]`);
        if (stEl) { stEl.style.left = ss.x + ddx + 'px'; stEl.style.top = ss.y + ddy + 'px'; stEl.classList.add('dragging'); }
      }
    }
    renderStickyLinks();
  }

  function finishStickyDrag(e, cancelled) {
    if (!stickyDrag) return;
    const d = stickyDrag;
    stickyDrag = null;
    if (d.moved) stickyDragMovedAt = Date.now();
    releasePointer(viewport, e && e.pointerId !== undefined ? e.pointerId : d.pointerId);
    clearStickyAttachMarks();
    clearStickyAttachPreview();
    if (!d.moved && d.toggleOnClick) {
      selection.stickies.delete(d.toggleOnClick);
      updateSelectionClasses();
      renderStickies();
      return;
    }
    if (cancelled || !d.moved) {
      if (cancelled) render();
      return;
    }
    // 함께 선택된 요소(노드·위젯·다른 포스트잇) 이동을 한 배치(Undo 1단계)로 저장
    if ((d.nodeStarts && d.nodeStarts.size) || (d.widgetStarts && d.widgetStarts.size) || (d.stickyStarts && d.stickyStarts.size)) {
      const ddx = d.lastDx || 0;
      const ddy = d.lastDy || 0;
      const moves = [];
      for (const [nid, ns] of d.nodeStarts || new Map()) moves.push({ nodeId: nid, x: ns.x + ddx, y: ns.y + ddy });
      store.beginBatch('요소 이동');
      try {
        if (d.guide && d.attachTarget) { /* 부착 위치는 아래 단일 경로에서 처리 */ }
        if (moves.length) store.moveNodes(moves, { checkpoint: true, defer: true });
        for (const [wid, wst] of d.widgetStarts || new Map()) store.setWidgetState(wid, { x: Math.round(wst.x + ddx), y: Math.round(wst.y + ddy) }, { label: '요소 이동' });
        for (const [sid, ss] of d.stickyStarts || new Map()) store.updateSticky(sid, { x: Math.round(ss.x + ddx), y: Math.round(ss.y + ddy) }, { defer: true });
        const stx = state().stickies[d.stickyId];
        if (stx) {
          const targetId = d.attachTarget && state().canvas.nodes[d.attachTarget] ? d.attachTarget : null;
          const x = d.guide && targetId ? d.guide.x : (Number.isFinite(d.x) ? d.x : stx.x);
          const y = d.guide && targetId ? d.guide.y : (Number.isFinite(d.y) ? d.y : stx.y);
          store.updateSticky(d.stickyId, targetId ? { x, y, attachedNodeId: targetId } : { x, y }, { defer: true });
        }
      } finally {
        store.endBatch();
      }
      if (ui && ui.toast) ui.toast(`선택한 요소 ${moves.length + (d.widgetStarts ? d.widgetStarts.size : 0) + (d.stickyStarts ? d.stickyStarts.size : 0) + 1}개를 함께 이동했어요.`, 'success');
      render();
      return;
    }
    const st = state().stickies[d.stickyId];
    if (!st) return;
    const targetId = d.attachTarget && state().canvas.nodes[d.attachTarget] ? d.attachTarget : null;
    const x = d.guide && targetId ? d.guide.x : (Number.isFinite(d.x) ? d.x : st.x);
    const y = d.guide && targetId ? d.guide.y : (Number.isFinite(d.y) ? d.y : st.y);
    if (targetId) {
      const prevParent = st.attachedNodeId && state().canvas.nodes[st.attachedNodeId] ? st.attachedNodeId : null;
      const applyAttach = () => {
        const label = prevParent && prevParent !== targetId ? '메모 소속 변경' : prevParent === targetId ? '메모 이동' : '메모 부착';
        store.updateSticky(d.stickyId, { x, y, attachedNodeId: targetId }, { checkpoint: true, label });
        const host = state().items[state().canvas.nodes[targetId].itemId];
        if (ui && ui.toast) {
          if (prevParent && prevParent !== targetId) ui.toast(`메모 소속을 ‘${host ? host.title : '노드'}’(으)로 바꿨어요`);
          else if (prevParent === targetId) ui.toast(`‘${host ? host.title : '노드'}’에 부착된 메모 위치를 옮겼어요`);
          else ui.toast(`‘${host ? host.title : '노드'}’에 메모를 부착했어요 · 부모와 함께 이동합니다`);
        }
        render();
      };
      if (prevParent && prevParent !== targetId) {
        const host = state().items[state().canvas.nodes[targetId].itemId];
        if (ui && ui.confirm) {
          ui.confirm({
            title: '메모 소속을 바꿀까요?',
            message: `이 메모는 지금 다른 노드에 부착되어 있어요. ‘${host ? host.title : '대상'}’(으)로 소속을 바꿀까요?`,
            confirmLabel: '소속 변경',
            onConfirm: applyAttach,
            onCancel: () => { renderStickies(); },
          });
        } else applyAttach();
      } else applyAttach();
      return;
    }
    if (st.attachedNodeId && state().canvas.nodes[st.attachedNodeId]) {
      // 5차 05절: 부모가 있는 메모를 조금 옮겼다고 소속을 자동 해제하지 않는다 — 부모 기준 상대 좌표만 갱신
      store.updateSticky(d.stickyId, { x, y }, { checkpoint: true, label: '메모 이동' });
      renderStickies();
      return;
    }
    store.updateSticky(d.stickyId, { x, y }, { checkpoint: true, label: '메모 이동' });
  }

  function startStickyResize(e, handle) {
    const stickyId = handle.dataset.stickyResize;
    const dir = handle.dataset.dir || 'se';
    const st = state().stickies[stickyId];
    if (!st) return;
    const elSt = handle.closest('.sticky');
    const v = currentView();
    const w0 = (elSt && elSt.offsetWidth) || st.w;
    const h0 = (elSt && elSt.offsetHeight) || st.h;
    stickyResize = {
      stickyId,
      dir,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      zoom: v.zoom || 1,
      rect: { x: st.x, y: st.y, w: w0, h: h0 },
      cur: { x: st.x, y: st.y, w: w0, h: h0 },
      autoH: st.autoH !== false,
      el: elSt,
      moved: false,
    };
    viewport.classList.add('sticky-resizing');
    if (typeof document !== 'undefined' && document.body && document.body.classList) document.body.classList.add('sticky-resizing');
    capturePointer(handle, e.pointerId);
  }

  function updateStickyResize(e) {
    if (!stickyResize) return;
    const v = currentView();
    const dx = (e.clientX - stickyResize.startX) / v.zoom;
    const dy = (e.clientY - stickyResize.startY) / v.zoom;
    if (!stickyResize.moved && Math.abs(dx) + Math.abs(dy) < 1) return;
    stickyResize.moved = true;
    const r0 = stickyResize.rect;
    const dir = stickyResize.dir;
    let x = r0.x;
    let y = r0.y;
    let w = r0.w;
    let h = r0.h;
    const vertical = dir.indexOf('n') !== -1 || dir.indexOf('s') !== -1;
    if (dir.indexOf('e') !== -1) w = r0.w + dx;
    if (dir.indexOf('s') !== -1) h = r0.h + dy;
    if (dir.indexOf('w') !== -1) { w = r0.w - dx; x = r0.x + (r0.w - clampMaxMinW(w)); }
    if (dir.indexOf('n') !== -1) { h = r0.h - dy; y = r0.y + (r0.h - clampMaxMinH(h)); }
    const sz = clampStickySize(w, vertical ? h : r0.h);
    if (dir.indexOf('w') !== -1) x = Math.round(r0.x + r0.w - sz.w);
    if (dir.indexOf('n') !== -1) y = Math.round(r0.y + r0.h - (vertical ? sz.h : r0.h));
    stickyResize.cur = { x: Math.round(x), y: Math.round(y), w: sz.w, h: vertical ? sz.h : Math.round(r0.h) };
    const elSt = stickyResize.el;
    if (elSt) {
      elSt.style.left = stickyResize.cur.x + 'px';
      elSt.style.top = stickyResize.cur.y + 'px';
      elSt.style.width = stickyResize.cur.w + 'px';
      if (vertical) elSt.style.height = stickyResize.cur.h + 'px';
      elSt.classList.add('is-resizing');
    }
    renderStickyLinks();
  }

  function clampMaxMinW(w) {
    const sz = clampStickySize(w, STICKY_MIN_SIZE.h);
    return sz.w;
  }
  function clampMaxMinH(h) {
    const sz = clampStickySize(STICKY_MIN_SIZE.w, h);
    return sz.h;
  }

  function finishStickyResize(e, cancelled) {
    if (!stickyResize) return;
    const d = stickyResize;
    stickyResize = null;
    releasePointer(d.el, e && e.pointerId !== undefined ? e.pointerId : d.pointerId);
    viewport.classList.remove('sticky-resizing');
    if (typeof document !== 'undefined' && document.body && document.body.classList) document.body.classList.remove('sticky-resizing');
    if (d.el) d.el.classList.remove('is-resizing');
    if (cancelled || !d.moved) {
      if (cancelled) renderStickies();
      return;
    }
    const vertical = d.dir.indexOf('n') !== -1 || d.dir.indexOf('s') !== -1;
    const patch = { x: d.cur.x, y: d.cur.y, w: d.cur.w };
    if (vertical) {
      patch.h = d.cur.h;
      patch.autoH = false;
    }
    store.resizeSticky(d.stickyId, patch, { checkpoint: true, label: '메모 크기 조절' });
    renderStickies();
  }

  function autoFitSticky(stickyId) {
    const st = state().stickies[stickyId];
    if (!st) return;
    const elSt = stickyLayer.querySelector(`.sticky[data-sticky-id="${stickyId}"]`);
    if (!elSt) return;
    // 내용 맞춤: 수동 높이에서 늘어난 flex 영역이 아니라 실제 내용(항목 + 추가 버튼)의 자연 높이를 합산한다
    const head = elSt.querySelector('.sticky-head');
    const headH = (head && head.offsetHeight) || 32;
    const body = elSt.querySelector('.sticky-body');
    let contentH = 0;
    let hasTextArea = false;
    if (body) {
      const bcs = typeof getComputedStyle === 'function' ? getComputedStyle(body) : null;
      const padT = bcs ? parseFloat(bcs.paddingTop) || 0 : 0;
      const padB = bcs ? parseFloat(bcs.paddingBottom) || 0 : 0;
      const gap = bcs ? parseFloat(bcs.rowGap || bcs.gap) || 8 : 8;
      const kids = Array.from(body.children);
      let sum = 0;
      kids.forEach((k, i) => {
        if (k.classList && k.classList.contains('sticky-list')) {
          const items = Array.from(k.children);
          let lh = 0;
          items.forEach((it, j) => {
            lh += it.offsetHeight || 0;
            if (j) lh += gap;
          });
          sum += lh;
        } else if (k.classList && k.classList.contains('sticky-note-text')) {
          // r33: textarea 는 카드 높이를 채우도록 늘어나 offsetHeight 가 아니라 글 내용의 자연 높이로 맞춘다
          hasTextArea = true;
          sum += stickyTextNaturalHeight(k);
        } else {
          sum += k.offsetHeight || 0;
        }
        if (i) sum += gap;
      });
      contentH = padT + sum + padB;
    }
    const needed = Math.max(STICKY_MIN_SIZE.h, headH + contentH + 2);
    const sz = clampStickySize(st.w, needed);
    // r33: 텍스트 포스트잇은 글 분량으로 높이를 고정(autoH:false) — 이후 입력은 자동 확장으로 다시 늘어난다
    store.resizeSticky(stickyId, { w: sz.w, h: sz.h, autoH: hasTextArea ? false : true }, { checkpoint: true, label: '메모 크기 자동 맞춤' });
    renderStickies();
  }

  /* ---- 포스트잇 체크리스트 항목 드래그(순서 변경 · 작업 노드/프로젝트 체크리스트로 변환) ---- */

  function clearStickyItemDropMarks() {
    stickyLayer.querySelectorAll('.sticky-item.drop-before, .sticky-item.drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
    stickyLayer.querySelectorAll('.sticky.sticky-drop-target, .sticky.project-drop-target').forEach((n) => n.classList.remove('sticky-drop-target', 'project-drop-target'));
    nodeLayer.querySelectorAll('.project-drop-target').forEach((n) => n.classList.remove('project-drop-target'));
  }

  function removeStickyItemGhost() {
    if (stickyItemDrag && stickyItemDrag.ghost && stickyItemDrag.ghost.parentElement) stickyItemDrag.ghost.parentElement.removeChild(stickyItemDrag.ghost);
    if (stickyItemDrag) stickyItemDrag.ghost = null;
  }

  function startStickyItemDrag(e, grip) {
    const row = grip.closest('.sticky-item');
    const stickyEl = grip.closest('.sticky');
    if (!row || !stickyEl) return;
    const stickyId = stickyEl.dataset.stickyId;
    const itemId = grip.dataset.stickyGrip || row.dataset.stickyItemId;
    const view = stickyNoteView(state(), stickyId);
    const entry = view && Array.isArray(view.items) ? view.items.find((x) => x.id === itemId) : null;
    if (!entry) return;
    stickyItemDrag = {
      stickyId,
      itemId,
      title: entry.title,
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      mode: 'none',
      beforeItemId: null,
      targetStickyId: null,
      targetNodeId: null,
      ghost: null,
    };
    capturePointer(grip, e.pointerId);
  }

  function updateStickyItemDrag(e) {
    if (!stickyItemDrag) return;
    const dx = e.clientX - stickyItemDrag.startX;
    const dy = e.clientY - stickyItemDrag.startY;
    if (!stickyItemDrag.active) {
      if (Math.hypot(dx, dy) < 6) return;
      stickyItemDrag.active = true;
      const row = stickyLayer.querySelector(`.sticky-item[data-sticky-item-id="${stickyItemDrag.itemId}"]`);
      if (row) row.classList.add('sub-dragging');
      const ghost = el('div', 'sticky-item-ghost', { 'aria-hidden': 'true' });
      ghost.textContent = stickyItemDrag.title;
      document.body.appendChild(ghost);
      stickyItemDrag.ghost = ghost;
      viewport.classList.add('subtask-dragging');
    }
    if (stickyItemDrag.ghost) {
      stickyItemDrag.ghost.style.left = e.clientX + 14 + 'px';
      stickyItemDrag.ghost.style.top = e.clientY - 14 + 'px';
    }
    clearStickyItemDropMarks();
    stickyItemDrag.mode = 'none';
    stickyItemDrag.beforeItemId = null;
    stickyItemDrag.targetStickyId = null;
    stickyItemDrag.targetNodeId = null;
    const stickyEl = stickyLayer.querySelector(`.sticky[data-sticky-id="${stickyItemDrag.stickyId}"]`);
    const rect = stickyEl ? stickyEl.getBoundingClientRect() : null;
    const insideOwn = rect && e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    if (insideOwn) {
      // 같은 포스트잇 안 → 순서 변경 (포인터 y 기준 삽입선)
      const st = state().stickies[stickyItemDrag.stickyId];
      const rows = Array.from(stickyEl.querySelectorAll('.sticky-item[data-sticky-item-id]')).filter((r) => r.dataset.stickyItemId !== stickyItemDrag.itemId);
      if (!rows.length) return;
      stickyItemDrag.mode = 'reorder';
      let before = null;
      for (const rEl of rows) {
        const rr = rEl.getBoundingClientRect();
        if (e.clientY < rr.top + rr.height / 2) {
          before = rEl.dataset.stickyItemId;
          rEl.classList.add('drop-before');
          break;
        }
      }
      if (before) stickyItemDrag.beforeItemId = before;
      else {
        stickyItemDrag.beforeItemId = null;
        rows[rows.length - 1].classList.add('drop-after');
      }
      void st;
      return;
    }
    // 포스트잇 밖 → 캔버스 작업 노드 / 프로젝트 체크리스트 / 다른 포스트잇으로 꺼내기
    stickyItemDrag.mode = 'to-canvas';
    const nEl = findNodeElUnder(e.clientX, e.clientY);
    if (nEl) {
      const node = state().canvas.nodes[nEl.dataset.nodeId];
      if (node) {
        stickyItemDrag.targetNodeId = node.id;
        if (nEl.classList.contains('project-node')) {
          stickyItemDrag.mode = 'to-project';
          nEl.classList.add('project-drop-target');
        }
      }
      return;
    }
    const otherSticky = findStickyElUnder(e.clientX, e.clientY);
    if (otherSticky && otherSticky.dataset.stickyId !== stickyItemDrag.stickyId) {
      stickyItemDrag.mode = 'to-sticky';
      stickyItemDrag.targetStickyId = otherSticky.dataset.stickyId;
      otherSticky.classList.add('sticky-drop-target');
    }
  }

  function cancelStickyItemDrag() {
    if (!stickyItemDrag) return;
    stickyItemDrag = null;
    removeStickyItemGhost();
    clearStickyItemDropMarks();
    stickyLayer.querySelectorAll('.sticky-item.sub-dragging').forEach((r) => r.classList.remove('sub-dragging'));
    viewport.classList.remove('subtask-dragging');
  }

  function finishStickyItemDrag(e, cancelled) {
    if (!stickyItemDrag) return;
    const d = stickyItemDrag;
    stickyItemDrag = null;
    removeStickyItemGhost();
    clearStickyItemDropMarks();
    stickyLayer.querySelectorAll('.sticky-item.sub-dragging').forEach((r) => r.classList.remove('sub-dragging'));
    viewport.classList.remove('subtask-dragging');
    if (cancelled || !d.active || d.mode === 'none') {
      renderStickies();
      return;
    }
    if (d.mode === 'reorder') {
      const res = store.reorderStickyItem(d.stickyId, d.itemId, d.beforeItemId);
      if (res.ok && res.changed && ui && ui.toast) ui.toast('포스트잇 항목 순서를 바꿨어요');
      return;
    }
    if (d.mode === 'to-project' && d.targetNodeId) {
      const node = state().canvas.nodes[d.targetNodeId];
      if (!node) return;
      const res = store.stickyItemToTask(d.stickyId, d.itemId, 0, 0, { parentItemId: node.itemId, label: '포스트잇 항목을 프로젝트 체크리스트로 전환' });
      if (!res.ok) {
        if (ui && ui.toast) ui.toast(res.reason, 'warn');
        return;
      }
      const host = state().items[node.itemId];
      if (ui && ui.toast) ui.toast(`‘${res.item.title}’을(를) ‘${host ? host.title : '프로젝트'}’ 내부 체크리스트로 옮겼어요`);
      store.reflowArea('projects', { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) });
      render();
      return;
    }
    if (d.mode === 'to-sticky' && d.targetStickyId) {
      // 다른 포스트잇으로 이동(같은 항목 id 유지)
      const v0 = stickyNoteView(state(), d.stickyId);
      const entry = v0 && Array.isArray(v0.items) ? v0.items.find((x) => x.id === d.itemId) : null;
      const dest = state().stickies[d.targetStickyId];
      if (!entry || !dest) return;
      store.beginBatch('포스트잇 항목 옮기기');
      const tmpToTask = store.stickyItemToTask(d.stickyId, d.itemId, 0, 0, { parentItemId: null, label: '포스트잇 항목 옮기기' });
      if (tmpToTask.ok) {
        store.taskToSticky(tmpToTask.item.id, d.targetStickyId, { label: '포스트잇 항목 옮기기' });
      }
      store.endBatch();
      if (ui && ui.toast) ui.toast('포스트잇 항목을 옮겼어요');
      return;
    }
    if (d.mode === 'to-canvas') {
      if (d.targetNodeId) {
        // 프로젝트가 아닌 작업 노드 위: 그 자리 옆에 독립 작업 노드로 꺼낸다
        const node = state().canvas.nodes[d.targetNodeId];
        const px = node ? node.x + (sizes.get(node.id)?.w || 300) + 48 : 72;
        const py = node ? node.y : 72;
        const res = store.stickyItemToTask(d.stickyId, d.itemId, px, py, { label: '포스트잇 항목을 작업으로 전환' });
        if (res.ok) {
          const created = Object.values(state().canvas.nodes).find((n) => n.itemId === res.item.id);
          render();
          scheduleIndependentReflow();
          if (created) selectAndFocusNode(created.id);
          if (ui && ui.toast) ui.toast(`‘${res.item.title}’을(를) 작업으로 만들었어요`);
        }
        return;
      }
      const w = screenToWorld(e.clientX, e.clientY);
      const res = store.stickyItemToTask(d.stickyId, d.itemId, w.x - 150, w.y - 28, { label: '포스트잇 항목을 작업으로 전환' });
      if (!res.ok) {
        if (ui && ui.toast) ui.toast(res.reason, 'warn');
        return;
      }
      const created = Object.values(state().canvas.nodes).find((n) => n.itemId === res.item.id);
      if (created) {
        selection.nodes.clear();
        selection.nodes.add(created.id);
        render();
        scheduleIndependentReflow();
        selectAndFocusNode(created.id);
      }
      if (ui && ui.toast) ui.toast(`‘${res.item.title}’을(를) 작업 노드로 만들었어요 · 포스트잇 색상은 상속되지 않아요`);
    }
  }

  function updateEmptyHint() {
    if (!emptyHint) return;
    const empty = Object.keys(state().canvas.nodes).length === 0;
    emptyHint.hidden = !empty;
  }

  /* 연결선 경로 — 노드 포트(좌·우·상·하) 중 기하학적으로 가장 짧고 자연스러운 쌍을 고른다.
   *  - 좌우로 충분히 떨어짐(16px↑): 우측 → 좌측(또는 반대) — 기존 규칙·Shared Trunk 유지
   *  - 가로로 겹치고 세로로 충분히 떨어짐(48px↑): 하단 중앙 → 상단 중앙 직결
   *  - 가로로 겹치는 같은 열(위아래 어긋남): 좌→좌 / 우→우 중 더 짧은 바깥 우회
   * 양 끝 카드도 장애물로 취급하고 16px 여유(CLEAR)를 지킨다. */
  function edgePath(a, b, obstacles) {
    const o = arguments[3] || {};
    obstacles = obstacles || [];
    const list = [];
    const seen = new Set();
    for (const r of obstacles) {
      if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.w)) continue;
      const k = [r.x, r.y, r.w, r.h].join(',');
      if (seen.has(k)) continue;
      seen.add(k);
      list.push(r);
    }
    for (const r of [a, b]) {
      const k = [r.x, r.y, r.w, r.h].join(',');
      if (seen.has(k)) continue;
      seen.add(k);
      list.push(r);
    }
    // 16px clearance (candidate lines run 24px off each card edge): keeps routes from
    // brushing card borders/ports when two cards leave only a narrow gap between them.
    const CLEAR = 16;
    const clear = (p, q) => !obstacles.some((r) => segHitsRect(p, q, r, CLEAR)) && !segHitsRect(p, q, a, CLEAR) && !segHitsRect(p, q, b, CLEAR);
    const good = (points) => points.every((p, i) => !i || clear(points[i - 1], p));
    const avoid = Array.isArray(o.avoid) ? o.avoid : [];
    const score = (points) => length(points) + avoidCost(points, avoid);
    // 후보 포트 쌍 하나에 대한 최적 직각 경로
    const routeFor = (anchors) => {
      const start = anchors.start;
      const end = anchors.end;
      const s = { x: start.x + anchors.out.x, y: start.y + anchors.out.y };
      const t = { x: end.x + anchors.into.x, y: end.y + anchors.into.y };
      // 미세 단차(≤14px): 짧은 Z자 꺾임을 그리지 않고 두 포트를 그대로 잇는 깔끔한 직선으로
      const horizontal = anchors.out.y === 0 && anchors.into.y === 0;
      const vDiff = Math.abs(start.y - end.y);
      if (horizontal && vDiff > 0.5 && vDiff <= 14 && Math.abs(end.x - start.x) > vDiff * 2) {
        return { anchors, path: [end], cost: Math.abs(end.x - start.x), blocked: 0 };
      }
      const candidates = [];
      if (s.x === t.x || s.y === t.y) candidates.push([s, t]);
      candidates.push([s, { x: t.x, y: s.y }, t], [s, { x: s.x, y: t.y }, t]);
      for (const r of list) {
        for (const x of [r.x - 24, r.x + r.w + 24]) candidates.push([s, { x, y: s.y }, { x, y: t.y }, t]);
        for (const y of [r.y - 24, r.y + r.h + 24]) candidates.push([s, { x: s.x, y }, { x: t.x, y }, t]);
      }
      const goods = candidates.filter(good);
      let path = goods.length ? goods.slice().sort((u, v) => score(u) - score(v))[0] : routeAroundObstacles(s, t, list, clear, avoid);
      if (!path) {
        // Last resort (e.g. cards overlap so tightly no lane exists): pick the dogleg that crosses fewer cards.
        const fallback = [[s, { x: t.x, y: s.y }, t], [s, { x: s.x, y: t.y }, t]];
        const hits = (pts) => pts.slice(1).reduce((sum, p, i) => sum + (clear(pts[i], p) ? 0 : 1), 0);
        path = fallback.sort((u, v) => hits(u) - hits(v) || score(u) - score(v))[0];
      }
      const blocked = path.slice(1).reduce((sum, p, i) => sum + (clear(path[i], p) ? 0 : 1), 0);
      return { anchors, path, cost: score(path) + blocked * 1000000, blocked };
    };

    const primary = portAnchors(a, b, o);
    const options = [primary];
    // 가로로 겹치는 위아래 노드(같은 열)는 같은 쪽 포트 두 방향(좌→좌 · 우→우) 중 더 짧고 깨끗한 경로를 고른다
    if (primary.dir === 'right-right') options.push(portAnchorsFor(a, b, 'left-left'));
    else if (primary.dir === 'left-left') options.push(portAnchorsFor(a, b, 'right-right'));
    let best = null;
    for (const anchors of options) {
      const r = routeFor(anchors);
      if (!best || r.cost < best.cost) best = r;
    }
    const rawPoints = [best.anchors.start].concat(best.path, [best.anchors.end]);
    const points = [];
    for (const p of rawPoints) {
      const prev = points[points.length - 1];
      if (prev && Math.round(prev.x) === Math.round(p.x) && Math.round(prev.y) === Math.round(p.y)) continue;
      points.push(p);
    }
    return {
      d: points.map((p, i) => `${i ? 'L' : 'M'} ${Math.round(p.x)} ${Math.round(p.y)}`).join(' '),
      dir: best.anchors.dir,
    };
  }

  /* 포트 앵커 — 노드 포트는 좌(port-in)·우(port-out)·상(port-top)·하(port-bottom) 네 곳.
   *  - 좌우 분리: 우→좌 / 좌→우
   *  - 가로로 겹치고 세로로 떨어짐: 하→상(위 노드 하단 중앙 → 아래 노드 상단 중앙) / 상→하
   *  - 같은 열(가로로 겹치고 세로로도 가까움): 좌→좌 / 우→우 */
  function portAnchorsFor(a, b, dir) {
    const acx = a.x + a.w / 2, acy = a.y + a.h / 2;
    const bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;
    if (dir === 'right-left') return { dir, start: { x: a.x + a.w, y: acy }, end: { x: b.x, y: bcy }, out: { x: 24, y: 0 }, into: { x: -24, y: 0 } };
    if (dir === 'left-right') return { dir, start: { x: a.x, y: acy }, end: { x: b.x + b.w, y: bcy }, out: { x: -24, y: 0 }, into: { x: 24, y: 0 } };
    if (dir === 'right-right') return { dir, start: { x: a.x + a.w, y: acy }, end: { x: b.x + b.w, y: bcy }, out: { x: 24, y: 0 }, into: { x: 24, y: 0 } };
    if (dir === 'left-left') return { dir, start: { x: a.x, y: acy }, end: { x: b.x, y: bcy }, out: { x: -24, y: 0 }, into: { x: -24, y: 0 } };
    if (dir === 'bottom-top') return { dir, start: { x: acx, y: a.y + a.h }, end: { x: bcx, y: b.y }, out: { x: 0, y: 24 }, into: { x: 0, y: -24 } };
    return { dir: 'top-bottom', start: { x: acx, y: a.y }, end: { x: bcx, y: b.y + b.h }, out: { x: 0, y: -24 }, into: { x: 0, y: 24 } };
  }

  function portAnchors(a, b, opts) {
    const HS = 16; // 좌우 분리 최소 간격
    const VG = 48; // 상하 직결 최소 간격(24px 스텁 두 개가 겹치지 않는 간격)
    // 1) 좌우로 충분히 떨어짐 — 기존 규칙 우선
    if (b.x >= a.x + a.w + HS) return portAnchorsFor(a, b, 'right-left');
    if (a.x >= b.x + b.w + HS) return portAnchorsFor(a, b, 'left-right');
    // 2) 가로로 겹치고 세로로 떨어짐 — 상하단 중앙 포트로 직결
    if (b.y >= a.y + a.h + VG) return portAnchorsFor(a, b, 'bottom-top');
    if (a.y >= b.y + b.h + VG) return portAnchorsFor(a, b, 'top-bottom');
    // 3) 같은 열(가로로 겹치고 세로로도 가까움) — 같은 쪽 포트(좌→좌 / 우→우), 짧은 쪽 우선
    const rightLen = Math.abs(a.x + a.w - (b.x + b.w));
    const leftLen = Math.abs(a.x - b.x);
    return portAnchorsFor(a, b, rightLen <= leftLen ? 'right-right' : 'left-left');
  }

  function segHitsRect(p, q, r, inset) {
    const c = inset == null ? 16 : inset;
    const left = r.x - c, right = r.x + r.w + c, top = r.y - c, bottom = r.y + r.h + c;
    if (p.x === q.x) return p.x > left && p.x < right && Math.max(p.y, q.y) > top && Math.min(p.y, q.y) < bottom;
    if (p.y === q.y) return p.y > top && p.y < bottom && Math.max(p.x, q.x) > left && Math.min(p.x, q.x) < right;
    return true;
  }

  // 이미 그린 연결선(트렁크 등)과 같은 좌표로 겹치면 큰 감점, 직각 교차는 작게 감점 → 불필요한 평행·중복 선 방지.
  function segAvoidCost(p, q, seg) {
    const vSeg = p.x === q.x;
    const vOther = seg[0] === seg[2];
    const x1 = Math.min(p.x, q.x), x2 = Math.max(p.x, q.x);
    const y1 = Math.min(p.y, q.y), y2 = Math.max(p.y, q.y);
    if (vSeg && vOther) {
      if (Math.abs(p.x - seg[0]) > 2.5) return 0;
      const ov = Math.min(y2, Math.max(seg[1], seg[3])) - Math.max(y1, Math.min(seg[1], seg[3]));
      return ov > 4 ? ov * 90 : 0;
    }
    if (!vSeg && !vOther) {
      if (Math.abs(p.y - seg[1]) > 2.5) return 0;
      const ov = Math.min(x2, Math.max(seg[0], seg[2])) - Math.max(x1, Math.min(seg[0], seg[2]));
      return ov > 4 ? ov * 90 : 0;
    }
    if (vSeg) {
      const sx = seg[0], sy1 = Math.min(seg[1], seg[3]), sy2 = Math.max(seg[1], seg[3]);
      if (sx > x1 + 2 && sx < x2 - 2 && p.y > sy1 + 2 && p.y < sy2 - 2) return 18;
    } else {
      const sy = seg[1], sx1 = Math.min(seg[0], seg[2]), sx2 = Math.max(seg[0], seg[2]);
      if (sy > y1 + 2 && sy < y2 - 2 && p.x > sx1 + 2 && p.x < sx2 - 2) return 18;
    }
    return 0;
  }
  function avoidCost(points, avoid) {
    if (!avoid || !avoid.length) return 0;
    let score = 0;
    for (let i = 1; i < points.length; i++) {
      const p = points[i - 1], q = points[i];
      if (p.x !== q.x && p.y !== q.y) continue;
      for (let k = 0; k < avoid.length; k++) score += segAvoidCost(p, q, avoid[k]);
    }
    return score;
  }
  // 둥근 경로 문자열(Q 제어점 = 직각 모서리)에서 직각 폴리라인 근사점 추출
  function pathPolyline(d) {
    const pts = [];
    const re = /([MLQ])([^MLQ]*)/g;
    let m;
    while ((m = re.exec(String(d || '')))) {
      const nums = (m[2].match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      if (m[1] === 'Q') {
        if (nums.length >= 2) pts.push({ x: nums[0], y: nums[1] });
        if (nums.length >= 4) pts.push({ x: nums[2], y: nums[3] });
      } else if (nums.length >= 2) {
        pts.push({ x: nums[0], y: nums[1] });
      }
    }
    return pts;
  }
  function pathSegs(d) {
    const pts = pathPolyline(d);
    const segs = [];
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i - 1], q = pts[i];
      segs.push([Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y)]);
    }
    return segs;
  }

  function length(points) {
    return points.slice(1).reduce((sum, p, i) => sum + Math.abs(p.x - points[i].x) + Math.abs(p.y - points[i].y), 0);
  }

  function pathPoints(d) {
    const pts = [];
    const re = /[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g;
    let m;
    while ((m = re.exec(String(d || '')))) pts.push({ x: Number(m[1]), y: Number(m[2]) });
    return pts;
  }

  // Point halfway along an orthogonal path (used to anchor the edge menu near its edge).
  function pathMidpoint(d) {
    const pts = pathPoints(d);
    if (!pts.length) return { x: 0, y: 0 };
    let half = length(pts) / 2;
    for (let i = 1; i < pts.length; i++) {
      const seg = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
      if (seg > 0 && half <= seg) {
        const t = half / seg;
        return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t };
      }
      half -= seg;
    }
    return pts[pts.length - 1];
  }

  // Sparse orthogonal grid is used only when short doglegs are blocked.
  function routeAroundObstacles(start, end, obstacles, clear) {
    const avoid = arguments[4] || [];
    const near = obstacles;
    const xs = [...new Set([start.x, end.x, ...near.flatMap((r) => [r.x - 24, r.x + r.w + 24])])].sort((a, b) => a - b);
    const ys = [...new Set([start.y, end.y, ...near.flatMap((r) => [r.y - 24, r.y + r.h + 24])])].sort((a, b) => a - b);
    const key = (x, y) => `${x},${y}`;
    const open = [{ x: start.x, y: start.y, cost: 0 }], best = new Map([[key(start.x, start.y), 0]]), prev = new Map();
    const goal = key(end.x, end.y);
    for (let steps = 0; open.length && steps < 12000; steps++) {
      open.sort((a, b) => a.cost + Math.abs(end.x - a.x) + Math.abs(end.y - a.y) - b.cost - Math.abs(end.x - b.x) - Math.abs(end.y - b.y));
      const cur = open.shift(); let id = key(cur.x, cur.y);
      if (cur.cost !== best.get(id)) continue;
      if (id === goal) {
        const path = [{ x: cur.x, y: cur.y }];
        while (prev.has(id)) { const p = prev.get(id); path.unshift(p.point); id = p.id; }
        return path;
      }
      const xi = xs.indexOf(cur.x), yi = ys.indexOf(cur.y);
      for (const [nx, ny] of [[xs[xi - 1], cur.y], [xs[xi + 1], cur.y], [cur.x, ys[yi - 1]], [cur.x, ys[yi + 1]]]) {
        if (nx === undefined || ny === undefined || !clear(cur, { x: nx, y: ny })) continue;
        const nid = key(nx, ny);
        const extra = avoid && avoid.length ? avoidCost([cur, { x: nx, y: ny }], avoid) : 0;
        const cost = cur.cost + Math.abs(nx - cur.x) + Math.abs(ny - cur.y) + extra;
        if (cost >= (best.get(nid) ?? Infinity)) continue;
        best.set(nid, cost); prev.set(nid, { id, point: { x: cur.x, y: cur.y } }); open.push({ x: nx, y: ny, cost });
      }
    }
    return null;
  }

  // 직각 폴리라인을 모서리가 부드럽게 라운딩된 경로로 바꾼다(2-5). 형상 계산(edgePath)은 그대로 둔다.
  function roundedPathD(d, radius) {
    const pts = pathPoints(d);
    if (pts.length < 3) return d;
    const R = Number.isFinite(radius) ? radius : 10;
    let out = `M ${Math.round(pts[0].x)} ${Math.round(pts[0].y)}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const next = pts[i + 1];
      const lenA = Math.abs(cur.x - prev.x) + Math.abs(cur.y - prev.y);
      const lenB = Math.abs(next.x - cur.x) + Math.abs(next.y - cur.y);
      if (!lenA || !lenB) continue;
      const r = Math.min(R, lenA / 2, lenB / 2);
      const ax = cur.x + (prev.x - cur.x) * (r / lenA);
      const ay = cur.y + (prev.y - cur.y) * (r / lenA);
      const bx = cur.x + (next.x - cur.x) * (r / lenB);
      const by = cur.y + (next.y - cur.y) * (r / lenB);
      out += ` L ${Math.round(ax)} ${Math.round(ay)} Q ${Math.round(cur.x)} ${Math.round(cur.y)} ${Math.round(bx)} ${Math.round(by)}`;
    }
    const last = pts[pts.length - 1];
    out += ` L ${Math.round(last.x)} ${Math.round(last.y)}`;
    return out;
  }

  /** 선택된 노드와 이어진 상위 경로 / 하위 연결선을 강조할 edge id 집합(3-3) */
  function highlightedEdgeIds(s) {
    const ids = new Set();
    if (!selection.nodes.size) return ids;
    const nodeIdByItem = new Map(Object.values(s.canvas.nodes).map((n) => [n.itemId, n.id]));
    for (const nid of selection.nodes) {
      const node = s.canvas.nodes[nid];
      if (!node) continue;
      const item = s.items[node.itemId];
      if (!item) continue;
      const children = getChildrenIds(s, item.id);
      if (children.length) {
        // 프로젝트 선택: 하위 작업 연결선 전체 강조
        const stack = [item.id];
        const seen = new Set([item.id]);
        while (stack.length) {
          const cur = stack.pop();
          for (const e of s.edges) {
            if (e.type === 'parent_child' && e.from === cur && nodeIdByItem.has(e.to)) {
              ids.add(e.id);
              if (!seen.has(e.to)) { seen.add(e.to); stack.push(e.to); }
            }
          }
        }
      } else {
        // 작업 선택: 상위 프로젝트로 이어지는 연결 경로 강조
        let cur = item.id;
        const seen = new Set([cur]);
        for (let guard = 0; guard < 32; guard++) {
          const parents = getParentIds(s, cur).filter((p) => nodeIdByItem.has(p));
          if (!parents.length) break;
          const p = parents[0];
          for (const e of s.edges) {
            if (e.type === 'parent_child' && e.from === p && e.to === cur) ids.add(e.id);
          }
          if (seen.has(p)) break;
          seen.add(p);
          cur = p;
        }
      }
    }
    return ids;
  }

  /**
   * 7절 Shared Trunk — 같은 부모에서 나가는 parent_child 연결선 묶음.
   *  - 자식이 오른쪽에 있으면: 공통 가로 → 공통 세로 버스(T자 분기) → 각 자식 좌측 포트.
   *  - 자식이 부모 아래/살짝 왼쪽이면: 같은 부모의 우측 포트에서 출발해 장애물을 피해
   *    자식 좌측 포트로 들어가는 직각 라운드 경로(겹침 없음)로 라우팅한다.
   * 반환: targets 순서와 같은 [d, d, ...] (실패 시 null)
   */
  function sharedTrunkPaths(parentRect, targets, obstacles, opts) {
    const o = opts || {};
    const CLEAR = 16;
    const exit = { x: parentRect.x + parentRect.w, y: parentRect.y + parentRect.h / 2 };
    const avoid = o.avoid || [];
    if (!targets.length) return null;
    const rightIdx = [];
    const otherIdx = [];
    for (let i = 0; i < targets.length; i++) {
      if (targets[i].x >= exit.x + 16) rightIdx.push(i);
      else otherIdx.push(i);
    }
    const out = new Array(targets.length).fill(null);
    const placedSegs = [];
    if (rightIdx.length >= 1) {
      const minChildX = Math.min.apply(null, rightIdx.map((i) => targets[i].x));
      const ys = rightIdx.map((i) => targets[i].y + targets[i].h / 2);
      const minY = Math.min.apply(null, [exit.y].concat(ys));
      const maxY = Math.max.apply(null, [exit.y].concat(ys));
      const span = minChildX - exit.x;
      let xs = [];
      if (span >= 40) {
        const cand = new Set([exit.x + 28, exit.x + 44, minChildX - 28, minChildX - 44]);
        for (const r of obstacles) {
          if (r.y - CLEAR < maxY && r.y + r.h + CLEAR > minY) {
            cand.add(r.x - 28);
            cand.add(r.x + r.w + 28);
          }
        }
        xs = Array.from(cand).filter((x) => x > exit.x + 12 && x < minChildX - 8).sort((a, b) => a - b);
      }
      if (!xs.length) xs.push(exit.x + span / 2);
      let best = null;
      for (const busX of xs) {
        let hits = 0;
        const trunkP = exit, trunkQ = { x: busX, y: exit.y };
        const busP = { x: busX, y: minY }, busQ = { x: busX, y: maxY };
        for (const r of obstacles) {
          if (segHitsRect(trunkP, trunkQ, r, CLEAR)) hits += 1;
          if (segHitsRect(busP, busQ, r, CLEAR)) hits += 1;
        }
        for (let k = 0; k < rightIdx.length; k++) {
          const b = targets[rightIdx[k]];
          const cy = b.y + b.h / 2;
          if (Math.abs(cy - exit.y) < 0.5) continue;
          for (const r of obstacles) {
            if (r.id === b.id) continue;
            if (segHitsRect({ x: busX, y: cy }, { x: b.x, y: cy }, r, CLEAR)) hits += 1;
          }
        }
        const ov = avoidCost([exit, trunkQ], avoid) + avoidCost([busP, busQ], avoid);
        const len = Math.abs(busX - exit.x) + (maxY - minY) + rightIdx.reduce((sum, i) => sum + Math.abs(targets[i].x - busX), 0);
        const sc = hits * 100000 + ov + len;
        if (!best || sc < best.score) best = { busX, score: sc };
      }
      const busX = best.busX;
      for (let k = 0; k < rightIdx.length; k++) {
        const i = rightIdx[k];
        const b = targets[i];
        const cy = b.y + b.h / 2;
        let pts;
        if (Math.abs(cy - exit.y) < 0.5) pts = [exit, { x: b.x, y: cy }];
        else pts = [exit, { x: busX, y: exit.y }, { x: busX, y: cy }, { x: b.x, y: cy }];
        // 이 가지가 다른 카드를 관통하면 공유 트렁크 대신 개별 우회 경로로 보낸다.
        let branchClear = true;
        for (let j = 1; j < pts.length && branchClear; j++) {
          for (const r of obstacles) {
            if (r.id === b.id) continue;
            if (segHitsRect(pts[j - 1], pts[j], r, CLEAR)) { branchClear = false; break; }
          }
        }
        if (!branchClear) continue;
        const clean = [];
        for (const p of pts) {
          const q = { x: Math.round(p.x), y: Math.round(p.y) };
          if (clean.length && clean[clean.length - 1].x === q.x && clean[clean.length - 1].y === q.y) continue;
          if (clean.length >= 2) {
            const pa = clean[clean.length - 2], pb = clean[clean.length - 1];
            if ((pa.x === pb.x && pb.x === q.x) || (pa.y === pb.y && pb.y === q.y)) clean[clean.length - 1] = q;
            else clean.push(q);
          } else clean.push(q);
        }
        const raw = clean.map((p, idx2) => `${idx2 ? 'L' : 'M'} ${p.x} ${p.y}`).join(' ');
        out[i] = roundedPathD(raw, 10);
        for (const sg of pathSegs(out[i])) placedSegs.push(sg);
      }
    }
    // 오른쪽으로 공유 트렁크를 못 만든 자식(또는 아래/왼쪽 자식)은 우측 포트→좌측 포트 직각 우회
    for (let i = 0; i < targets.length; i++) {
      if (out[i]) continue;
      const b = targets[i];
      const geo = edgePath(parentRect, b, obstacles, { side: 'right-left', avoid: avoid.concat(placedSegs) });
      out[i] = roundedPathD(geo.d, 10);
      for (const sg of pathSegs(out[i])) placedSegs.push(sg);
    }
    return out;
  }

  function renderEdges() {
    const s = state();
    edgeLayer.innerHTML = '';
    const rects = Object.values(s.canvas.nodes).filter((n) => !isHiddenByGroup(n) && isRenderedNode(s, n)).map((n) => ({ id: n.id, ...getNodeRect(n.id) }));
    // 연결선이 포스트잇도 관통하지 않도록 장애물에 포함한다(2-3절) — 숨겨진 포스트잇 제외
    const stickyRects = Object.values(s.stickies || {}).filter((st) => !isStickyHidden(st)).map((st) => ({ id: 'sticky-obstacle-' + st.id, x: st.x, y: st.y, w: st.w, h: st.h }));
    const obstacles = rects.concat(stickyRects);
    const emphasis = highlightedEdgeIds(s);
    const focusEdges = focusState && focusState.edgeIds ? focusState.edgeIds : null;

    // 표시할 연결선 목록
    const visible = [];
    for (const e of s.edges) {
      if (!shouldShowCanvasEdge(s,e,store.today())) continue;
      const fromNode = nodeIdOfItem(e.from);
      const toNode = nodeIdOfItem(e.to);
      if (!fromNode || !toNode) continue; // 캔버스에 없으면 연결선도 표시하지 않음(데이터 엣지는 유지)
      const fromN = s.canvas.nodes[fromNode];
      const toN = s.canvas.nodes[toNode];
      if (isHiddenByGroup(fromN) || isHiddenByGroup(toN)) continue;
      // r22: 보관·취소 등으로 캔버스에서 숨긴 노드로 이어지는 연결선은 그리지 않는다
      if (!isRenderedNode(s, fromN) || !isRenderedNode(s, toN)) continue;
      const a = getNodeRect(fromNode);
      const b = getNodeRect(toNode);
      if (!a || !b) continue;
      visible.push({ e, fromNode, toNode, a, b });
    }

    // 1) 같은 시작 노드에서 오른쪽으로 나가는 모든 연결선(parent_child·related·sequence 구분 없이,
    //    자기 자신 제외)을 하나의 그룹으로 묶어 단일 공통 버스(busX) T자 트렁크로 라우팅한다.
    //    유형별로 따로 라우팅하면 related·sequence 가지가 서로를 회피하며 세로 줄기가 여러 개로
    //    갈라지고 교차하는 거미줄이 됐다(2026-12-28 제보).
    const routeD = new Map();
    const trunkIds = new Set();
    const usedSegs = [];
    const trunkGroups = new Map();
    const goesRightFromSource = (item) => item.fromNode !== item.toNode && item.b.x >= item.a.x + item.a.w + 16;
    for (const item of visible) {
      if (item.e.type !== 'parent_child' || !goesRightFromSource(item)) continue;
      if (!trunkGroups.has(item.fromNode)) trunkGroups.set(item.fromNode, []);
      trunkGroups.get(item.fromNode).push(item);
    }
    for (const [fromNode, list] of trunkGroups.entries()) {
      const parentRect = list[0].a;
      const obs = obstacles.filter((r) => r.id !== fromNode);
      if (list.length >= 2) {
        const targets = list.map((x) => ({ id: x.toNode, x: x.b.x, y: x.b.y, w: x.b.w, h: x.b.h }));
        const ds = sharedTrunkPaths(parentRect, targets, obs, { avoid: usedSegs.slice() });
        if (ds) {
          list.forEach((item, idx) => {
            if (ds[idx]) { routeD.set(item.e.id, ds[idx]); trunkIds.add(item.e.id); }
          });
        }
      }
      for (const item of list) {
        if (routeD.has(item.e.id)) continue;
        const geo = edgePath(item.a, item.b, obstacles, { side: 'right-left', avoid: usedSegs.slice() });
        routeD.set(item.e.id, roundedPathD(geo.d, 10));
      }
      for (const item of list) {
        const d = routeD.get(item.e.id);
        if (d) for (const sg of pathSegs(d)) usedSegs.push(sg);
      }
    }

    // 2) 오른쪽으로 나가지 않는 연결선(위·아래·왼쪽 등) — 기존 트렁크/경로와 같은 좌표로 겹치지 않게 개별 라우팅
    for (const item of visible) {
      if (routeD.has(item.e.id)) continue;
      const geo = edgePath(item.a, item.b, obstacles, { avoid: usedSegs.slice() });
      const d = roundedPathD(geo.d, 10);
      routeD.set(item.e.id, d);
      for (const sg of pathSegs(d)) usedSegs.push(sg);
    }

    // 3) 원래 순서대로 SVG 생성
    for (const item of visible) {
      const e = item.e;
      const dTrunk = trunkIds.has(e.id) ? routeD.get(e.id) : null;
      const isFocus = !!(focusEdges && focusEdges.has(e.id));
      const cls = `edge edge-${e.type}` + (selection.edges.has(e.id) ? ' selected' : '') + (emphasis.has(e.id) ? ' edge-emphasis' : '') + (isFocus ? ' edge-focus' : '') + (dTrunk ? ' edge-trunk' : '');
      const g = svgEl('g', { class: cls, 'data-edge-id': e.id, 'data-type': e.type });
      const lineD = routeD.get(e.id) || roundedPathD(edgePath(item.a, item.b, obstacles).d, 10);
      // vector-effect: non-scaling-stroke — 줌 배율과 무관하게 선 두께를 화면 기준(px)으로 유지해
      // 축소 시 선이 1px 미만으로 얇아지거나 서브픽셀에 걸려 끊겨 보이지 않게 한다.
      const hit = svgEl('path', { d: lineD, class: 'edge-hit', 'vector-effect': 'non-scaling-stroke' });
      const line = svgEl('path', { d: lineD, class: 'edge-line', 'vector-effect': 'non-scaling-stroke' });
      g.appendChild(hit);
      g.appendChild(line);
      edgeLayer.appendChild(g);
    }
    applyPortMarks();
  }

  /** 세로 직결(상·하단 포트) 경로에 쓰이는 노드의 상/하단 포트를 강조 표시한다. */
  function applyPortMarks() {
    nodeLayer.querySelectorAll('.port-on-top, .port-on-bottom').forEach((n) => n.classList.remove('port-on-top', 'port-on-bottom'));
    const s = state();
    for (const e of s.edges || []) {
      if (!shouldShowCanvasEdge(s,e,store.today())) continue;
      const fn = nodeIdOfItem(e.from);
      const tn = nodeIdOfItem(e.to);
      if (!fn || !tn) continue;
      const a = getNodeRect(fn), b = getNodeRect(tn);
      if (!a || !b) continue;
      let dir = null;
      if (b.x >= a.x + a.w + 16) dir = 'right-left';
      else if (a.x >= b.x + b.w + 16) dir = 'left-right';
      else if (b.y >= a.y + a.h + 48) dir = 'bottom-top';
      else if (a.y >= b.y + b.h + 48) dir = 'top-bottom';
      if (dir !== 'bottom-top' && dir !== 'top-bottom') continue;
      const fEl = nodeLayer.querySelector(`.node[data-node-id="${fn}"]`);
      const tEl = nodeLayer.querySelector(`.node[data-node-id="${tn}"]`);
      if (dir === 'bottom-top') {
        if (fEl) fEl.classList.add('port-on-bottom');
        if (tEl) tEl.classList.add('port-on-top');
      } else {
        if (fEl) fEl.classList.add('port-on-top');
        if (tEl) tEl.classList.add('port-on-bottom');
      }
    }
  }

  function renderTempEdge() {
    tempLayer.innerHTML = '';
    if (connecting) {
      const d = `M ${connecting.x1} ${connecting.y1} C ${connecting.x1 + 90} ${connecting.y1}, ${connecting.x2 - 90} ${connecting.y2}, ${connecting.x2} ${connecting.y2}`;
      const p = svgEl('path', { d, class: `temp-edge type-${resolveCanvasConnectionType(state(), connecting.fromItemId, null, connecting.type)}`, 'vector-effect': 'non-scaling-stroke' });
      tempLayer.appendChild(p);
    }
  }

  /* ------------------------------ group render ---------------------------- */

  function renderGroups() {
    const s = state();
    groupLayer.innerHTML = '';
    for (const g of s.canvas.groups) {
      const rects = g.nodeIds.map((nid) => (s.canvas.nodes[nid] ? getNodeRect(nid) : null)).filter(Boolean);
      if (!rects.length) continue;
      const minX = Math.min(...rects.map((r) => r.x)) - 16;
      const minY = Math.min(...rects.map((r) => r.y)) - 44;
      const maxX = Math.max(...rects.map((r) => r.x + r.w)) + 16;
      const maxY = Math.max(...rects.map((r) => r.y + r.h)) + 16;
      const box = el('div', 'group-box' + (g.collapsed ? ' collapsed' : ''), { 'data-group-id': g.id });
      box.style.left = minX + 'px';
      box.style.top = minY + 'px';
      box.style.width = (g.collapsed ? Math.min(320, maxX - minX) : maxX - minX) + 'px';
      box.style.height = g.collapsed ? '40px' : maxY - minY + 'px';
      box.innerHTML = `<div class="group-head">
        <button type="button" class="group-btn" data-group-action="collapse" title="${g.collapsed ? '그룹 펼치기' : '그룹 접기'}">${g.collapsed ? '▸' : '▾'}</button>
        <span class="group-title">${escapeHtml(g.title)}</span>
        <span class="group-count">${g.nodeIds.length}개</span>
        <button type="button" class="group-btn" data-group-action="ungroup" title="그룹 해제">✕</button>
      </div>`;
      groupLayer.appendChild(box);
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* -------------------------------- minimap ------------------------------- */

  function renderMinimap() {
    if (!minimapWrap) return;
    // r48: 미니맵 표시 여부는 settings.showMinimap · canvas.showMinimap 모두 일치해야 보인다(토글 수정)
    const show = state().settings.showMinimap !== false && state().canvas.showMinimap !== false;
    minimapWrap.hidden = !show;
    if (!show && minimapWrap) minimapWrap.setAttribute('hidden', '');
    else if (minimapWrap) minimapWrap.removeAttribute('hidden');
    if (!show || !minimapCanvas) return;
    const ctx = minimapCanvas.getContext('2d');
    const W = minimapCanvas.width;
    const H = minimapCanvas.height;
    const light = typeof document !== 'undefined' && document.documentElement && (document.documentElement.dataset.theme === 'light' || document.documentElement.dataset.theme === 'hybrid');
    const s = state();
    const items = [];
    for (const n of Object.values(s.canvas.nodes)) {
      if (isHiddenByGroup(n) || !isRenderedNode(s, n)) continue;
      const r = getNodeRect(n.id);
      if (!r) continue;
      const it = s.items[n.itemId];
      const kind = it && isProjectItem(it) ? 'project' : 'task';
      items.push({ r, kind, selected: selection.nodes.has(n.id), done: !!(it && it.status === 'done') });
    }
    for (const wr of wsFreeRects()) items.push({ r: wr, kind: 'widget', selected: false });
    for (const st of Object.values(s.stickies || {})) {
      if (isStickyHidden(st)) continue;
      items.push({ r: { x: st.x, y: st.y, ...(stickySizes.get(st.id) || { w: st.w, h: st.h }) }, kind: 'sticky', selected: selection.stickies.has(st.id) });
    }
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const v = currentView();
    const viewRect = { x: -v.panX / v.zoom, y: -v.panY / v.zoom, w: vw / v.zoom, h: vh / v.zoom };
    const all = items.map((x) => x.r).concat([viewRect]);
    const minX = Math.min(...all.map((r) => r.x)) - 60;
    const minY = Math.min(...all.map((r) => r.y)) - 60;
    const maxX = Math.max(...all.map((r) => r.x + r.w)) + 60;
    const maxY = Math.max(...all.map((r) => r.y + r.h)) + 60;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const scale = Math.min(W / bw, H / bh);
    const ox = (W - bw * scale) / 2 - minX * scale;
    const oy = (H - bh * scale) / 2 - minY * scale;
    minimapCanvas._transform = { scale, ox, oy, minX, minY };

    // r50: 캔버스와 같은 깊은 배경(다크 #0A0D12 / 라이트 #F8FAFC) + 은은한 도트 그리드
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = light ? '#F8FAFC' : '#0A0D12';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = light ? 'rgba(100,116,139,0.22)' : 'rgba(148,163,184,0.16)';
    for (let gy = 12; gy < H; gy += 24) for (let gx = 12; gx < W; gx += 24) ctx.fillRect(gx, gy, 1, 1);

    // 색 구분 블록 — 프로젝트 #3B82F6 · 작업 #CBD5E1 · 포스트잇 #FACC15
    for (const { r, kind, selected, done } of items) {
      let color;
      if (kind === 'project') color = selected ? '#93C5FD' : '#3B82F6';
      else if (kind === 'sticky') color = selected ? '#FDE047' : '#FACC15';
      else if (kind === 'widget') color = light ? '#CBD5E1' : '#334155';
      else color = selected ? '#FFFFFF' : (light ? '#64748B' : '#CBD5E1');
      ctx.globalAlpha = done && kind === 'task' ? 0.5 : 1;
      ctx.fillStyle = color;
      const x = r.x * scale + ox, y = r.y * scale + oy;
      const w = Math.max(2.5, r.w * scale), h = Math.max(2.5, r.h * scale);
      ctx.fillRect(x, y, w, h);
    }
    ctx.globalAlpha = 1;

    // 밝고 또렷한 뷰포트 상자(현재 보이는 영역) — 옅은 파란 채움 + 밝은 테두리
    const vx = viewRect.x * scale + ox, vy = viewRect.y * scale + oy;
    const vwS = Math.max(6, viewRect.w * scale), vhS = Math.max(6, viewRect.h * scale);
    ctx.fillStyle = light ? 'rgba(59,130,246,0.12)' : 'rgba(59,130,246,0.18)';
    ctx.fillRect(vx, vy, vwS, vhS);
    ctx.strokeStyle = light ? '#11131A' : '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(vx + 0.5, vy + 0.5, Math.max(1, vwS - 1), Math.max(1, vhS - 1));
    ctx.strokeStyle = 'rgba(59,130,246,0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(vx - 1.5, vy - 1.5, vwS + 3, vhS + 3);
  }

  /* --------------------------- toolbar / selection ------------------------ */

  function updateToolbarState() {
    const hasNodes = selection.nodes.size > 0;
    const hasEdges = selection.edges.size > 0;
    const hasStickies = selection.stickies.size > 0;
    const hasWidgets = selection.widgets.size > 0;
    root.querySelectorAll('[data-sel-action]').forEach((b) => {
      const act = b.dataset.selAction;
      if (act === 'group') b.disabled = selection.nodes.size < 2;
      else if (act === 'delete-data') b.disabled = !(hasNodes || hasStickies);
      else if (act === 'remove-node' || act === 'lock' || act === 'collapse' || act === 'detach') b.disabled = !hasNodes;
      else if (act === 'arrange-selected') b.disabled = !hasNodes;
      else if (act === 'delete-edge') b.disabled = !hasEdges;
      else b.disabled = false;
    });
    const selInfo = root.querySelector('#selection-info');
    if (selInfo) {
      const total = selection.nodes.size + selection.stickies.size + selection.widgets.size;
      selInfo.textContent = total > 1
        ? `요소 ${total}개 선택${hasWidgets ? ` (위젯 ${selection.widgets.size})` : ''}`
        : hasNodes ? `노드 ${selection.nodes.size}개 선택` : hasStickies ? `포스트잇 ${selection.stickies.size}개 선택` : hasWidgets ? `위젯 ${WS_WIDGET_TITLE[Array.from(selection.widgets)[0]] || ''} ${selection.widgets.size}개 선택` : hasEdges ? `연결 ${selection.edges.size}개 선택` : '';
    }
    // P2: 선택했을 때만 선택 도구 필을 표시한다(평소 캔버스는 비워 둔다)
    // r50: 노드 1개만 선택하면 노드 위 #node-quickbar 가 같은 도구를 이미 보여 주므로 중복 필은 숨긴다
    //      (2개 이상 다중 선택·연결선·포스트잇·위젯 선택 때만 상단 필을 쓴다).
    const selBar = root.querySelector('#selection-bar');
    const singleNodeOnly = hasNodes && selection.nodes.size === 1 && !hasEdges && !hasStickies && !hasWidgets;
    if (selBar) selBar.hidden = !(hasNodes || hasEdges || hasStickies || hasWidgets) || singleNodeOnly;
    const undoBtn = root.querySelector('#btn-undo');
    const redoBtn = root.querySelector('#btn-redo');
    if (undoBtn) undoBtn.disabled = !store.canUndo();
    if (redoBtn) redoBtn.disabled = !store.canRedo();
  }

  function updateSelectionClasses() {
    nodeLayer.querySelectorAll('.node').forEach((n) => {
      n.classList.toggle('selected', selection.nodes.has(n.dataset.nodeId));
    });
    stickyLayer.querySelectorAll('.sticky').forEach((n) => {
      n.classList.toggle('selected', selection.stickies.has(n.dataset.stickyId));
    });
    if (root.querySelectorAll) {
      root.querySelectorAll('.ws-widget').forEach((n) => {
        n.classList.toggle('selected', selection.widgets.has(n.dataset.widgetId));
      });
    }
    edgeLayer.querySelectorAll('.edge').forEach((e) => {
      e.classList.toggle('selected', selection.edges.has(e.dataset.edgeId));
    });
    updateToolbarState();
    renderQuickbar();
  }

  function clearSelection() {
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    selection.widgets.clear();
    hideEdgeMenu();
    stickyMenuId = null;
    updateSelectionClasses();
    renderEdges();
    renderStickies();
    renderMinimap();
    if (quickbarEl) quickbarEl.hidden = true;
    if (ui && ui.onSelectItem) ui.onSelectItem(null);
  }

  function selectNode(nodeId, additive) {
    if (!additive) {
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.widgets.clear();
    }
    if (additive && selection.nodes.has(nodeId)) selection.nodes.delete(nodeId);
    else selection.nodes.add(nodeId);
    hideEdgeMenu();
    updateSelectionClasses();
    renderEdges();
    renderMinimap();
    renderQuickbar();
    if (ui && ui.onSelectItem) {
      const sn = state().canvas.nodes[nodeId];
      const si = sn && state().items[sn.itemId];
      if (si) ui.onSelectItem(si.id);
    }
  }

  function selectEdge(edgeId, anchor) {
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    selection.widgets.clear();
    selection.edges.add(edgeId);
    updateSelectionClasses();
    renderEdges();
    showEdgeMenu(edgeId, anchor);
  }

  function showEdgeMenu(edgeId, anchor) {
    const e = state().edges.find((x) => x.id === edgeId);
    if (!e || !edgeMenu) return;
    edgeMenuEdgeId = edgeId;
    edgeMenu.hidden = false;
    edgeMenu.innerHTML = `
      <div class="edge-menu-title">연결 유형</div>
      <div class="edge-menu-types">
        ${Object.entries(EDGE_TYPES)
          .map(
            ([t, label]) =>
              `<button type="button" class="edge-type-btn type-${t}${e.type === t ? ' active' : ''}" data-edge-type="${t}"><i></i>${label}</button>`
          )
          .join('')}
      </div>
      <button type="button" class="edge-del-btn" data-edge-delete="1">연결 삭제</button>
      <div class="edge-menu-hint">상위·하위만 프로젝트 소속 및 진행률에 반영됩니다. 관련 연결은 소속을 변경하지 않습니다.</div>`;
    const r = viewport.getBoundingClientRect();
    const v = currentView();
    const fromNode = nodeIdOfItem(e.from);
    const toNode = nodeIdOfItem(e.to);
    let sx = r.width / 2;
    let sy = r.height / 2;
    if (fromNode && toNode) {
      const a = getNodeRect(fromNode);
      const b = getNodeRect(toNode);
      if (a && b) {
        const rects = Object.values(state().canvas.nodes).filter((n) => !isHiddenByGroup(n)).map((n) => ({ id: n.id, ...getNodeRect(n.id) }));
        const geo = edgePath(a, b, rects.filter((r0) => r0.id !== fromNode && r0.id !== toNode));
        const mid = pathMidpoint(geo.d);
        const p = worldToScreen(mid.x, mid.y);
        sx = clamp(p.x, 140, r.width - 200);
        sy = clamp(p.y + 12, 60, r.height - 150);
      }
    }
    edgeMenu.style.left = sx + 'px';
    edgeMenu.style.top = sy + 'px';
  }

  function hideEdgeMenu() {
    if (edgeMenu) edgeMenu.hidden = true;
    edgeMenuEdgeId = null;
  }

  /* --------------------------- 4차 캔버스 영역 헤더 --------------------------- */

  function currentFilterRows(s) {
    const today = store.today();
    const f = s.settings.activeFilter;
    if (!f) return null;
    try {
      const rows = pcFilterItems(s, today);
      if (rows !== null) return rows;
      if (f.kind === 'range') return filterItemsByRangeLocal(s, f.range);
      if (f.kind === 'item') return s.items[f.itemId] ? [s.items[f.itemId]] : [];
      return null;
    } catch (e) {
      return null;
    }
  }
  function filterItemsByRangeLocal(s, range) {
    const start = range && range.start;
    const end = range && range.end;
    return Object.values(s.items).filter((i) => {
      if (i.type === 'note' || i.status === 'cancelled' || i.status === 'archived') return false;
      const d = effectiveDueAt(i);
      return !!d && d >= start && d <= end;
    });
  }

  function computeAndRenderAreas() {
    const s = state();
    const today = store.today();
    if (!areaLayer) return;
    const hiddenIds = new Set();
    for (const n of Object.values(s.canvas.nodes)) if (isHiddenByGroup(n)) hiddenIds.add(n.id);
    const filterRows = currentFilterRows(s);
    const geo = computeAreaGeometry(s, {
      sizes: layoutSizesObj(),
      stickySizes: Object.fromEntries(stickySizes),
      hiddenIds,
      today,
      filterRows,
    });
    areaGeometry = geo;
    renderAreaHeaders(geo, s, today);
  }

  function renderAreaHeaders(geo, s, today) {
    if (!areaLayer) return;
    // r12: 기존 하단 고정 영역 헤더 폐지 — 오늘·예정·미정은 독립 이동형 위젯(#widget-layer)이 담당
    areaLayer.innerHTML = '';
    areaLayer.hidden = true;
    return;
    const collapsedMap = (s.canvas.areas && s.canvas.areas.collapsed) || {};
    const order = ['projects'].concat(CANVAS_AREA_ORDER);
    const placeholders = {
      projects: '새 프로젝트 이름 후 Enter',
      overdue: '기한 초과 작업 이름 후 Enter',
      today: '오늘 작업 이름 후 Enter',
      upcoming: '예정 작업 이름 후 Enter',
      undated: '미정 작업 이름 후 Enter',
    };
    for (const key of order) {
      const a = geo.areas[key];
      if (!a || !a.show) continue;
      const collapsed = !!collapsedMap[key];
      if (key !== 'projects') {
        const block = el('div', 'canvas-area-block' + (areaDropTarget === key ? ' is-target' : ''), { 'data-area-block': key, 'aria-hidden': 'true' });
        block.style.left = Math.round(a.x) + 'px';
        block.style.top = Math.round(a.y) + 'px';
        block.style.width = Math.round(a.w) + 'px';
        block.style.height = Math.round(collapsed ? LAYOUT.headH + 16 : a.h || LAYOUT.headH + 56) + 'px';
        areaLayer.appendChild(block);
      }
      const head = el('div', 'canvas-area-head' + (collapsed ? ' is-collapsed' : '') + (key === 'projects' ? ' area-head-draggable' : ' area-head-static'), {
        'data-area': key,
        role: 'group',
        'aria-label': `${CANVAS_AREA_LABEL[key]} 영역`,
      });
      head.style.left = Math.round(a.x) + 'px';
      head.style.top = Math.round(a.y) + 'px';
      head.style.setProperty('--area-w', Math.round(a.w || LAYOUT.indepW) + 'px');
      if (areaDropTarget === key) head.classList.add('area-drop-target');
      const caret = el('button', 'area-caret', {
        type: 'button',
        'data-area-action': 'collapse',
        'aria-label': collapsed ? '영역 펼치기' : '영역 접기',
        'aria-expanded': String(!collapsed),
        title: collapsed ? '영역 펼치기' : '영역 접기',
      });
      caret.textContent = collapsed ? '▸' : '▾';
      head.appendChild(caret);
      const title = el('h3', 'area-title');
      const headerIcons = {projects: 'folder', today: 'sun', upcoming: 'calendar', undated: 'inbox'};
      title.innerHTML = lu(headerIcons[key] || 'folder') + '<span>' + escapeHtml(CANVAS_AREA_LABEL[key]) + '</span>';
      head.appendChild(title);
      const count = el('span', 'area-count');
      count.textContent = String(a.count);
      head.appendChild(count);
      const add = el('button', 'area-add', {
        type: 'button',
        'data-area-action': 'add',
        'aria-label': `${CANVAS_AREA_LABEL[key]}에 추가`,
        title: `${CANVAS_AREA_LABEL[key]}에 작업 추가`,
      });
      add.textContent = '＋';
      head.appendChild(add);
      if (key !== 'projects') {
        const arr = el('button', 'area-arrange', {
          type: 'button',
          'data-area-action': 'arrange',
          'aria-label': `${CANVAS_AREA_LABEL[key]} 영역 정렬`,
          title: '이 영역 자동 정렬',
        });
        arr.textContent = '↕';
        head.appendChild(arr);
      }
      areaLayer.appendChild(head);
      if (key === 'today' && !collapsed && a.previousY != null && geo.model.overdue.length) {
        const prior = el('div', 'canvas-area-prior');
        prior.textContent = '이전 미완료 ' + geo.model.overdue.length;
        prior.style.left = Math.round(a.x + 16) + 'px';
        prior.style.top = Math.round(a.previousY) + 'px';
        areaLayer.appendChild(prior);
      }
      if (areaForm && areaForm.area === key) {
        const form = el('form', 'area-add-form', { 'data-area-form': key, autocomplete: 'off' });
        form.style.left = Math.max(8, Math.round(a.x)) + 'px';
        form.style.top = Math.round(a.y + 36) + 'px';
        const inp = el('input', 'area-add-input', {
          type: 'text',
          'data-area-add-input': key,
          placeholder: placeholders[key],
          'aria-label': placeholders[key],
          value: areaForm.draft || '',
        });
        form.appendChild(inp);
        if (key === 'upcoming' || key === 'overdue') {
          const di = el('input', 'area-add-date', {
            type: 'date',
            'data-area-add-date': key,
            'aria-label': key === 'upcoming' ? '예정 날짜 선택' : '지난 날짜 선택',
            value: areaForm.date || (key === 'upcoming' ? addDaysStr(today, 1) : ''),
          });
          if (key === 'upcoming') di.min = addDaysStr(today, 1);
          else di.max = addDaysStr(today, -1);
          form.appendChild(di);
        }
        const sub = el('button', 'area-add-submit', { type: 'submit' });
        sub.textContent = '추가';
        form.appendChild(sub);
        const cancel = el('button', 'area-add-cancel', { type: 'button', 'data-area-cancel': '1', 'aria-label': '닫기', title: '닫기 (Esc)' });
        cancel.textContent = '✕';
        form.appendChild(cancel);
        areaLayer.appendChild(form);
      }
    }
  }

  function focusAreaInput() {
    if (!areaForm || !areaLayer || !areaLayer.querySelector) return;
    const inp = areaLayer.querySelector(`[data-area-add-input="${areaForm.area}"]`);
    if (inp && inp.focus) {
      inp.focus();
      if (inp.select) inp.select();
    }
  }

  function createAreaItem(areaKey, rawTitle, dateVal) {
    const title = String(rawTitle || '').trim();
    if (!title) return null;
    const today = store.today();
    const tomorrow = addDaysStr(today, 1);
    let dueAt = null;
    let category = 'life';
    let label = `${CANVAS_AREA_LABEL[areaKey] || ''} 영역에 추가`;
    if (areaKey === 'projects') {
      category = 'project';
      label = '프로젝트 추가';
    } else if (areaKey === 'today') {
      dueAt = today;
    } else if (areaKey === 'upcoming') {
      const d = String(dateVal || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= today) {
        if (ui && ui.toast) ui.toast('예정 영역은 오늘 이후의 날짜를 선택해야 해요.', 'warn');
        return null;
      }
      dueAt = d;
    } else if (areaKey === 'overdue') {
      const d = String(dateVal || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d >= today) {
        if (ui && ui.toast) ui.toast('기한 초과 영역은 지난 날짜를 선택해야 해요. 과거 날짜를 임의로 정하지 않습니다.', 'warn');
        return null;
      }
      dueAt = d;
    }
    const opts = { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) };
    store.beginBatch(label);
    let node = null;
    try {
      const created = store.addItem({ title, type: 'task', category, dueAt, scheduledAt: null, source: 'manual' }, { label });
      if (!created) return null;
      const a = areaGeometry && areaGeometry.areas[areaKey];
      const baseX = a && Number.isFinite(a.x) ? a.x : LAYOUT.originX;
      const baseY = a && Number.isFinite(a.y) ? a.y + LAYOUT.headH + LAYOUT.headGap : LAYOUT.originY + 96;
      const pos = findOpenNodePosition(state(), baseX, baseY, { sizes, gap: 16 });
      node = store.placeOnCanvas(created.id, pos.x, pos.y, { label });
      if (!node) {
        store.cancelBatch();
        return null;
      }
      store.reflowArea(areaKey, opts);
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.nodes.add(node.id);
    } finally {
      store.endBatch();
    }
    if (node) render();
    return node;
  }

  function arrangeArea(areaKey) {
    const s = state();
    const today = store.today();
    const ids = Object.values(s.canvas.nodes)
      .filter((n) => s.items[n.itemId] && canvasAreaOfItem(s, n.itemId, today) === areaKey && !n.locked)
      .map((n) => n.id);
    if (!ids.length) {
      if (ui && ui.toast) ui.toast('정렬할 노드가 없어요.');
      return null;
    }
    const res = animateArrange({ sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes), onlyNodeIds: ids });
    if (res && ui && ui.toast) {
      ui.toast(`${CANVAS_AREA_LABEL[areaKey]} 영역 정렬 — 노드 ${Object.keys(res.moved).length}개`, 'success', {
        actionLabel: '실행 취소',
        onAction: () => {
          store.undo();
          render();
        },
      });
    }
    return res;
  }

  function areaAtWorldPoint(wx, wy) {
    // r12: 기존 하단 고정 영역 폐지 — 독립 작업은 오늘·예정·미정 위젯이 담당한다
    return null;
    if (!areaGeometry) return null;
    const g = areaGeometry;
    for (const key of CANVAS_AREA_ORDER) {
      if (key === 'projects') continue; // 하단 독립 작업 영역만 — 프로젝트 영역은 자유 배치
      const a = g.areas[key];
      if (!a || !a.show || a.x == null) continue;
      // 헤더 행 또는 해당 열의 세로 밴드 — 카드 아래 빈 공간까지 넉넉히 드롭 가능하게(열끼리는 가로 40px 간격으로 겹치지 않음)
      const bandH = Math.max(a.h || 0, 200) + 180;
      if (wx >= a.x && wx <= a.x + a.w && wy >= a.y - 8 && wy <= a.y + bandH) return key;
    }
    return null;
  }

  function startAreaDrag(e, head) {
    const key = head.dataset.area;
    // 5차 03절: 하단 독립 작업 영역은 고정 그리드 — 영역 제목 드래그는 프로젝트 영역 일괄 이동만 허용한다
    if (key !== 'projects') return;
    const s = state();
    const today = store.today();
    const starts = new Map();
    for (const n of Object.values(s.canvas.nodes)) {
      if (!s.items[n.itemId] || n.locked) continue;
      if (canvasAreaOfItem(s, n.itemId, today) !== key) continue;
      starts.set(n.id, { x: n.x, y: n.y });
    }
    const stickyStarts = new Map();
    for (const st of Object.values(s.stickies || {})) {
      if (st.attachedNodeId && starts.has(st.attachedNodeId)) stickyStarts.set(st.id, { x: st.x, y: st.y });
    }
    areaDrag = {
      area: key,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      starts,
      stickyStarts,
      moved: false,
      dx: 0,
      dy: 0,
      head,
      headLeft: parseFloat(head.style.left) || 0,
      headTop: parseFloat(head.style.top) || 0,
    };
    capturePointer(viewport, e.pointerId);
  }

  function updateAreaDrag(e) {
    if (!areaDrag) return;
    const v = currentView();
    const dx = Math.round((e.clientX - areaDrag.startX) / v.zoom);
    const dy = Math.round((e.clientY - areaDrag.startY) / v.zoom);
    if (!areaDrag.moved && Math.hypot(e.clientX - areaDrag.startX, e.clientY - areaDrag.startY) < 3) return;
    areaDrag.moved = true;
    areaDrag.dx = dx;
    areaDrag.dy = dy;
    if (areaDrag.head) {
      areaDrag.head.style.left = areaDrag.headLeft + dx + 'px';
      areaDrag.head.style.top = areaDrag.headTop + dy + 'px';
    }
    for (const [id, st] of areaDrag.starts) {
      const nodeEl = nodeLayer.querySelector(`.node[data-node-id="${id}"]`);
      if (nodeEl) {
        nodeEl.style.left = st.x + dx + 'px';
        nodeEl.style.top = st.y + dy + 'px';
        nodeEl.classList.add('dragging');
      }
    }
    for (const [sid, st] of areaDrag.stickyStarts) {
      const stEl = stickyLayer && stickyLayer.querySelector(`.sticky[data-sticky-id="${sid}"]`);
      if (stEl) {
        stEl.style.left = st.x + dx + 'px';
        stEl.style.top = st.y + dy + 'px';
      }
    }
    renderEdges();
    renderStickyLinks();
  }

  function finishAreaDrag(e, cancelled) {
    const d = areaDrag;
    areaDrag = null;
    if (!d) return;
    releasePointer(viewport, d.pointerId);
    if (cancelled || !d.moved) {
      render();
      return;
    }
    const res = store.moveAreaNodes(d.area, d.dx, d.dy, { label: '프로젝트 영역 이동' });
    if (ui && ui.toast) {
      if (res > 0) ui.toast(`${CANVAS_AREA_LABEL[d.area]} 영역 이동 · 노드 ${res}개`, 'success', { actionLabel: '실행 취소', onAction: () => { store.undo(); render(); } });
      else ui.toast('이동할 노드가 없어요.', 'warn');
    }
    scheduleIndependentReflow();
  }

  /* ---- 5차 03·06절: 하단 독립 작업 영역 자동 재배치(작업 추가·삭제·확장·프로젝트 이동/삭제 뒤) ---- */
  function scheduleIndependentReflow() {
    if (reflowScheduled) return;
    const run = () => {
      reflowScheduled = false;
      if (drag || stickyDrag || stickyResize || areaDrag || subDrag || stickyItemDrag || editing || !viewport.offsetWidth || !viewport.offsetHeight) return;
      if (typeof store.reflowIndependentAreas !== 'function') return;
      store.reflowIndependentAreas({
        sizes: layoutSizesObj(),
        stickySizes: Object.fromEntries(stickySizes),
        silent: true,
      });
    };
    if (typeof requestAnimationFrame === 'function') {
      reflowScheduled = true;
      requestAnimationFrame(run);
    } else run();
  }

  /** 4차 14절: 독립 작업을 다른 일정 영역으로 드래그 → 날짜 변경 제안 후 확인 적용 (preAction: 소속 해제 등 같은 Undo 단계로 묶을 준비 작업) */
  function proposeAreaMove(itemId, targetArea, preAction) {
    const it = state().items[itemId];
    if (!it) return;
    const today = store.today();
    const curArea = canvasAreaOfItem(state(), itemId, today);
    if (curArea === targetArea) {
      if (typeof preAction === 'function') {
        store.beginBatch('프로젝트 소속 해제');
        try { preAction(); } finally { store.endBatch(); }
        render(); scheduleIndependentReflow();
        if (ui && ui.toast) ui.toast(`‘${it.title}’을(를) 독립 작업으로 옮겼어요 (실행 취소 가능)`);
      }
      return;
    }
    const applyDate = (patch, label, msg) => {
      const opts = { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) };
      store.beginBatch(label);
      if (typeof preAction === 'function') preAction();
      const oldArea = canvasAreaOfItem(store.getState(), itemId, store.today());
      const r = store.updateItemProperties(itemId, patch, { label });
      if (!r || !r.ok) {
        store.endBatch();
        if (ui && ui.toast) ui.toast((r && r.reason) || '날짜를 바꾸지 못했어요.', 'warn');
        return;
      }
      if (oldArea && oldArea !== 'projects') store.reflowArea(oldArea, opts);
      if (targetArea && targetArea !== oldArea) store.reflowArea(targetArea, opts);
      store.endBatch();
      selection.nodes.clear();
      const n = nodeIdOfItem(itemId);
      if (n) selection.nodes.add(n);
      render();
      scheduleIndependentReflow();
      if (ui && ui.toast) {
        ui.toast(msg || `‘${it.title}’ 날짜를 바꿨어요.`, 'success', {
          actionLabel: '실행 취소',
          onAction: () => {
            store.undo();
            render();
          },
        });
      }
    };
    if (targetArea === 'today') {
      const run = () => applyDate({ dueAt: today, scheduledAt: null }, '날짜 변경', `‘${it.title}’을(를) 오늘로 옮겼어요.`);
      if (ui && ui.confirm) {
        ui.confirm({
          title: '오늘 영역으로 이동할까요?',
          message: `‘${it.title}’의 마감일을 오늘(${today})로 바꿀까요? 단순한 위치 이동이 아니라 날짜가 변경됩니다.`,
          confirmLabel: '오늘로 설정',
          onConfirm: run,
        });
      } else run();
      return;
    }
    if (targetArea === 'undated') {
      const run = () => applyDate({ dueAt: null, scheduledAt: null }, '날짜 제거', `‘${it.title}’의 날짜를 지우고 미정 영역으로 옮겼어요.`);
      if (ui && ui.confirm) {
        ui.confirm({
          title: '미정 영역으로 이동할까요?',
          message: `‘${it.title}’의 날짜를 지우고 미정 영역으로 옮길까요?`,
          confirmLabel: '날짜 지우기',
          onConfirm: run,
        });
      } else run();
      return;
    }
    if (targetArea === 'upcoming') {
      const def = addDaysStr(today, 1);
      const open = () => {
        if (!ui || !ui.confirm) {
          applyDate({ dueAt: def, scheduledAt: null }, '날짜 변경');
          return;
        }
        ui.confirm({
          title: '예정 영역으로 이동할까요?',
          message: `‘${it.title}’의 미래 날짜를 선택해 주세요. 선택한 날짜로 마감일이 바뀝니다.`,
          extraHtml: `<label class="confirm-date-label">날짜 <input type="date" id="area-move-date" class="ie-control" min="${def}" value="${def}" /></label>`,
          confirmLabel: '날짜 적용',
          onConfirm: () => {
            const inp = typeof document !== 'undefined' ? document.querySelector('#area-move-date') : null;
            const val = inp ? String(inp.value || '') : '';
            if (!/^\d{4}-\d{2}-\d{2}$/.test(val) || val <= today) {
              if (ui && ui.toast) ui.toast('예정 영역은 오늘 이후의 날짜를 선택해야 해요.', 'warn');
              open();
              return;
            }
            applyDate({ dueAt: val, scheduledAt: null }, '날짜 변경', `‘${it.title}’을(를) ${val} 예정으로 옮겼어요.`);
          },
        });
      };
      open();
      return;
    }
    if (targetArea === 'overdue') {
      const maxPast = addDaysStr(today, -1);
      const open = () => {
        if (!ui || !ui.confirm) return;
        ui.confirm({
          title: '기한 초과 영역으로 이동',
          message: '과거 날짜를 임의로 정하지 않습니다. 이동할 지난 날짜를 직접 선택해 주세요.',
          extraHtml: `<label class="confirm-date-label">지난 날짜 <input type="date" id="area-move-date" class="ie-control" max="${maxPast}" /></label>`,
          confirmLabel: '날짜 적용',
          onConfirm: () => {
            const inp = typeof document !== 'undefined' ? document.querySelector('#area-move-date') : null;
            const val = inp ? String(inp.value || '') : '';
            if (!/^\d{4}-\d{2}-\d{2}$/.test(val) || val >= today) {
              if (ui && ui.toast) ui.toast('기한 초과 영역은 오늘 이전의 지난 날짜를 선택해 주세요.', 'warn');
              open();
              return;
            }
            applyDate({ dueAt: val, scheduledAt: null }, '날짜 변경', `‘${it.title}’의 마감일을 ${val}로 바꿨어요.`);
          },
        });
      };
      open();
    }
  }

  /* ------------------------------ full render ----------------------------- */

  function render() {
    const s = state();
    // 존재하지 않는 아이템을 가리키는 노드 정리(방어)
    applyViewTransform();
    renderGroups();
    renderNodes();
    renderStickies();
    computeAndRenderAreas();
    renderWidgets();
    renderEdges();
    renderMinimap();
    const ct = root.querySelector('#connect-type');
    if (ct) { const mode = s.canvas.connectModeVersion ? s.canvas.connectType : 'auto'; if (ct.value !== mode) ct.value = mode; }
    const toggleMap = root.querySelector('#btn-minimap');
    if (toggleMap) toggleMap.classList.toggle('active', s.settings.showMinimap !== false && s.canvas.showMinimap !== false);
    if (editing) focusEditor();
    scheduleIndependentReflow();
    scheduleSiblingOverlapFix();
  }

  function focusEditor() {
    const sel = editing && editing.kind === 'title' ? '.node-title-input' : '.node-sub-input';
    const inp = nodeLayer.querySelector(sel);
    if (inp) {
      inp.focus();
      if (editing.kind === 'title') inp.select();
    }
  }

  /* ====================================================================== */
  /* r12 — PC 커스텀 워크스페이스: 오늘·예정·미정 독립 위젯 · 자유 이동/크기 · 스냅 · 도킹 */
  /* ====================================================================== */

  const WS_ICON_NAME = { today: 'sun', scheduled: 'calendar', unscheduled: 'inbox', calendar: 'calendar', timer: 'timer', stopwatch: 'stopwatch' };
  const WS_PLACEHOLDER = { today: '오늘 할 일 입력 후 Enter', scheduled: '예정 작업 이름 후 Enter', unscheduled: '미정 작업 이름 입력 후 Enter' };
  const WS_LOAD_LU = {
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    chevDown: '<path d="m6 9 6 6 6-6"/>',
    chevRight: '<path d="m9 6 6 6-6 6"/>',
    more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  };
  function wsLu(name) {
    return `<svg class="lu" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WS_LOAD_LU[name] || ''}</svg>`;
  }

  let wsDrag = null; // {widgetId, pointerId, startX, startY, moved, widgetStarts, nodeStarts, stickyStarts, ...}
  let wsResize = null; // {widgetId, dir, pointerId, startX, startY, rect, ...}

  // r21: 집중 도구 탭 전환·미니 전환 직전 — 저장된 수동 높이(autoH:false·h)가 얼마든 무시하고
  // 무조건 자동 높이로 풀어 현재 모드(타이머/스톱워치/미니)의 실제 내용 높이에 딱 맞게 축소·조정한다.
  function unfreezeFocusCanvasHeight() {
    const ws = workspaceOf(state());
    const w = ws.widgets.focus;
    if (!w) return;
    if (w.autoH === false) {
      store.setWidgetState('focus', { h: 0, autoH: true }, { label: '집중 도구 높이 자동 맞춤' });
    }
    const elF = document.querySelector('.ws-widget[data-widget-id="focus"]');
    if (elF) {
      if (elF.style.height) elF.style.height = '';
      elF.classList.remove('is-manualh');
      elF.classList.add('is-autoh');
    }
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('pplan:focus-tab-before', unfreezeFocusCanvasHeight);
    document.addEventListener('pplan:focus-height-reset', unfreezeFocusCanvasHeight);
  }
  let wsItemDrag = null; // {widgetId, itemId, pointerId, startX, startY, active, ghost, targetKind, targetId}
  let wsDockResize = null; // {side, pointerId, startX, startY, startSize}
  let wsSepDrag = null; // {side, beforeKey, pointerId, startX, startY, startSize, el}
  let wsForm = null; // {widget, draft, date}
  let wsGrowKey = null; // r35: 내용이 늘어난 직후 수동 높이 위젯을 내용 높이까지 자동 확장할 위젯 키
  let wsFitting = false; // r35: 화면 밖 잘림 보정 재진입 방지
  const wsPrevCounts = new Map(); // r35: 위젯별 직전 항목 수 — 항목이 새로 들어난 위젯만 화면 안으로 자동 이동(배치 저장)
  let wsPrevCountsReady = false;
  const wsAutoGrowKeys = new Set(); // r35: 항목 수가 늘어난 위젯 키(다음 fit 에서 소비)
  function noteWidgetItemGrowth(model) {
    const map = { today: (model.today || []).length, scheduled: (model.upcoming || []).length, unscheduled: (model.undated || []).length };
    if (wsPrevCountsReady) {
      for (const k of Object.keys(map)) if (map[k] > (wsPrevCounts.get(k) || 0)) wsAutoGrowKeys.add(k);
    }
    for (const k of Object.keys(map)) wsPrevCounts.set(k, map[k]);
    wsPrevCountsReady = true;
  }
  let wsPrevOpen = false;
  // r26: '캔버스에서 정리 →' — 접힘(또는 접힌 도킹) 미정 위젯을 일시적으로 펼쳐 보여주는 표시 상태(저장 안 함)
  let wsPeekKey = null;
  let wsPeekTimer = null;
  let wsFocusTimer = null;
  let wsTitleTimer = null;
  let wsClickSuppressUntil = 0; // 위젯 클릭 직후 노드 완료 토글 중복 방지
  let multiSelectMode = false; // iPad·터치용 Shift 없는 다중 선택 모드

  function isRenderedNode(s, node) {
    if (!node) return false;
    const it = s.items[node.itemId];
    if (!it) return false;
    // r22: 보관(archived)·취소된 일반 작업 노드는 캔버스에서도 숨긴다(완료 비우기 후 캔버스에서 사라짐 · Undo 로 복원).
    if ((it.status === 'archived' || it.status === 'cancelled') && !isProjectItem(it)) return false;
    if (canvasAreaOfItem(s, node.itemId, store.today()) === 'projects') return true;
    // r12: 캔버스에 직접 만든 일반 작업 노드(canvasCard)는 노드로 표시하고, 나머지 독립 작업은 위젯에서 표시한다
    if (node.canvasCard && it.type === 'task' && !isProjectItem(it)) return true;
    return false;
  }

  function projectBoundsBottom(s) {
    let maxB = null;
    for (const n of Object.values(s.canvas.nodes)) {
      if (!isRenderedNode(s, n) || isHiddenByGroup(n)) continue;
      const r = getNodeRect(n.id);
      if (!r) continue;
      maxB = maxB == null ? r.y + r.h : Math.max(maxB, r.y + r.h);
      for (const st of Object.values(s.stickies || {})) {
        if (st.attachedNodeId !== n.id) continue;
        const ss = stickySizes.get(st.id) || { w: st.w, h: st.h };
        maxB = Math.max(maxB, st.y + ss.h);
      }
    }
    return maxB;
  }

  function wsDefaults(s) {
    // r16: 캔버스 위젯은 기본이 '화면 고정' 이므로 기본 좌표도 뷰포트(화면) 기준으로 잡는다
    const vp = viewport && viewport.getBoundingClientRect ? viewport.getBoundingClientRect() : { width: 1000, height: 700 };
    const vw = Math.max(320, vp.width || 1000), vh = Math.max(240, vp.height || 700);
    const allKeys = WS_WIDGET_KEYS.concat(WS_EXTRA_WIDGET_KEYS);
    const out = {};
    let x = 20;
    let y = Math.max(72, vh - 340);
    for (const id of allKeys) {
      const ww = id === 'calendar' ? 320 : id === 'focus' ? 280 : (wsWidgetWidthFor(id));
      if (x > 20 && x + ww > vw - 12) { x = 20; y += 236; }
      out[id] = { x: Math.round(x), y: Math.round(y) };
      x += ww + 16;
    }
    return out;
  }
  function wsWidgetWidthFor(id) { return workspaceOf(state()).widgets[id] ? workspaceOf(state()).widgets[id].w : 340; }

  function wsEffectiveWidget(id, ws, defaults) {
    const w = ws.widgets[id];
    if (w.zoomLinked) {
      // 배율 연동 위젯은 월드 좌표 — 레거시 기본 좌표(프로젝트 아래)를 쓴다
      if (ws.placed && ws.fixedVersion === 2 && Number.isFinite(Number(w.x)) && Number.isFinite(Number(w.y))) return Object.assign({}, w);
      const d = defaultWidgetCoords(projectBoundsBottom(state()))[id] || { x: w.x, y: w.y };
      return Object.assign({}, w, { x: d.x, y: d.y });
    }
    if (ws.placed) return Object.assign({}, w);
    const d = (defaults && defaults[id]) || { x: w.x, y: w.y };
    return Object.assign({}, w, { x: d.x, y: d.y });
  }
  function findWidgetEl(id) {
    return root.querySelector(`.ws-widget[data-widget-id="${id}"]`);
  }

  function wsElRectInWorld(elW) {
    if (!elW) return null;
    return {
      x: parseFloat(elW.style.left) || 0,
      y: parseFloat(elW.style.top) || 0,
      w: elW.offsetWidth || WS_WIDGET_DEFAULT.w,
      h: elW.offsetHeight || 120,
    };
  }

  function wsFreeRects(excludeIds, opts) {
    const o = opts || {};
    const out = [];
    const ws = workspaceOf(state());
    const list = root.querySelectorAll ? root.querySelectorAll('.ws-widget') : [];
    for (let i = 0; i < list.length; i += 1) {
      const elW = list[i];
      const id = elW.dataset.widgetId;
      if (!id || (excludeIds && excludeIds.has(id))) continue;
      const ww = ws.widgets[id];
      if (!ww || ww.docked || ww.present === false) continue;
      const linked = !!ww.zoomLinked;
      if (o.fixedSpace != null && linked === !!o.fixedSpace) continue; // 반대 공간은 제외
      const r = linked
        ? { x: parseFloat(elW.style.left) || 0, y: parseFloat(elW.style.top) || 0, w: elW.offsetWidth || ww.w, h: elW.offsetHeight || ww.h }
        : { x: parseFloat(elW.style.left) || 0, y: parseFloat(elW.style.top) || 0, w: elW.offsetWidth || ww.w, h: elW.offsetHeight || ww.h };
      if (r) out.push(Object.assign({ id: 'ws:' + id }, r));
    }
    return out;
  }

  /** 스냅 대상이 되는 모든 자유 요소의 월드 사각형(프로젝트/작업 노드 · 포스트잇 · 자유 위젯) */
  function wsSnapTargets(exclude, fixedSpace) {
    const s = state();
    const ex = exclude || {};
    const out = [];
    if (fixedSpace) {
      // 화면 고정 위젯은 같은 화면-고정 공간의 위젯끼리만 자석 정렬한다(월드 노드·포스트잇과 무관)
      out.push.apply(out, wsFreeRects(ex.widgets, { fixedSpace: true }));
      return out;
    }
    for (const n of Object.values(s.canvas.nodes)) {
      if (!isRenderedNode(s, n) || isHiddenByGroup(n)) continue;
      if (ex.nodes && ex.nodes.has(n.id)) continue;
      const r = getNodeRect(n.id);
      if (r) out.push(r);
    }
    for (const st of Object.values(s.stickies || {})) {
      if (isStickyHidden(st)) continue;
      if (st.attachedNodeId && ex.nodes && ex.nodes.has(st.attachedNodeId)) continue;
      if (ex.stickies && ex.stickies.has(st.id)) continue;
      const sz = stickySizes.get(st.id) || { w: st.w, h: st.h };
      out.push({ x: st.x, y: st.y, w: sz.w, h: sz.h });
    }
    out.push.apply(out, wsFreeRects(ex.widgets, { fixedSpace: false }));
    return out;
  }

  function wsWidgetAtPoint(clientX, clientY) {
    if (typeof document.elementFromPoint !== 'function') return null;
    const over = document.elementFromPoint(clientX, clientY);
    const elW = over && over.closest ? over.closest('.ws-widget') : null;
    if (!elW || !elW.dataset.widgetId) return null;
    return { id: elW.dataset.widgetId, el: elW };
  }

  function wsDateBlock(dateStr) {
    const p = String(dateStr || '').split('-').map(Number);
    if (p.length < 3) return { num: String(dateStr || ''), wk: '' };
    const d = new Date(p[0], p[1] - 1, p[2]);
    return { num: String(p[2]).padStart(2, '0'), wk: '일월화수목금토'[d.getDay()] };
  }
  function wsShortDate(dateStr) {
    const p = String(dateStr || '').split('-').map(Number);
    if (p.length < 3) return '';
    const d = new Date(p[0], p[1] - 1, p[2]);
    return `${p[1]}/${p[2]} ${'일월화수목금토'[d.getDay()]}`;
  }

  function wsRowHtml(it, opts) {
    const o = opts || {};
    const done = it.status === 'done';
    const isNote = it.type === 'note';
    const due = effectiveDueAt(it);
    const period = duePeriodLabel(it, store.today());
    const dateHtml = period
      ? `<span class="ws-item-date" title="${due}까지">${period}</span>`
      : o.showDate && due ? `<span class="ws-item-date">${escapeHtml(wsShortDate(due))}</span>` : '';
    return `<li class="ws-item${done ? ' is-done' : ''}${isNote ? ' is-note' : ''}" data-ws-item="${it.id}" data-ws-item-kind="${o.kind || 'item'}">
      <button type="button" class="ws-item-grip" data-ws-grip="${it.id}" aria-label="작업 이동" title="드래그해서 캔버스로 꺼내기 · 프로젝트 편입 · 다른 위젯으로 옮기기">${lu('grip')}</button>
      ${isNote ? '<span class="ws-note-dot" aria-hidden="true">✎</span>' : `<button type="button" class="ws-check${done ? ' is-on' : ''}" data-ws-act="check" data-item-id="${it.id}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>`}
      <button type="button" class="ws-item-title" data-ws-act="title" data-item-id="${it.id}" title="${escapeHtml(it.title)}">${escapeHtml(it.title)}</button>
      ${it.important ? '<span class="ws-star" title="중요 작업" aria-label="중요">★</span>' : ''}
      ${dateHtml}
      <button type="button" class="ws-item-edit" data-ws-act="edit" data-item-id="${it.id}" title="제목 수정" aria-label="제목 수정">✎</button>
      <button type="button" class="ws-item-del" data-ws-act="delete" data-item-id="${it.id}" title="삭제" aria-label="삭제">${wsTrashIcon()}</button>
    </li>`;
  }

  /** r31: 위젯 작업 행 휴지통 — 홈 할 일 행과 같은 휴지통 아이콘 */
  function wsTrashIcon() {
    return '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M9 7V4.8h6V7M7 7l1 13h8l1-13M10.5 10.5v6M13.5 10.5v6"/></svg>';
  }

  function wsQuickFormHtml(key) {
    const dateField =
      key === 'scheduled'
        ? `<input type="date" class="ws-quick-date" data-ws-date="${key}" value="${escapeHtml((wsForm && wsForm.date) || '')}" min="${addDaysStr(store.today(), 1)}" aria-label="예정 날짜" title="예정 날짜" />`
        : '';
    return `<form class="ws-quick-form" data-ws-form="${key}" autocomplete="off">
      <input type="text" class="ws-quick-input" data-ws-input="${key}" value="${escapeHtml((wsForm && wsForm.draft) || '')}" placeholder="${escapeHtml(WS_PLACEHOLDER[key])}" aria-label="${WS_WIDGET_TITLE[key]} 작업 빠른 추가" />
      ${dateField}
      <button type="submit" class="ws-quick-submit" title="추가 (Enter)">추가</button>
      <button type="button" class="ws-quick-cancel" data-ws-act="quick-cancel" aria-label="취소" title="취소 (Esc)">✕</button>
    </form>`;
  }

  function buildWidgetEl(key, w, ws, model, today, peek) {
    // peek=true 이면 저장된 접힘 상태는 그대로 두고 이번 렌더에서만 펼쳐 보여준다(r26)
    const collapsed = !!w.collapsed && !peek;
    const docked = !!w.docked;
    const countMap = {
      today: (model.today || []).length,
      scheduled: (model.upcoming || []).length,
      unscheduled: (model.undated || []).length,
    };
    const isExtra = WS_EXTRA_WIDGET_KEYS.includes(key);
    const count = countMap[key];
    const elW = el('article', 'ws-widget ws-w-' + key + (collapsed ? ' is-collapsed' : '') + (w.locked ? ' is-locked' : '') + (w.autoH ? ' is-autoh' : ' is-manualh') + (key === 'focus' ? ' ws-w-focus-clean' : '') + (key === 'focus' && twFocusMini() ? ' is-mini' : ''), {
      'data-widget-id': key,
      tabindex: '0',
      role: 'group',
      'aria-label': `${WS_WIDGET_TITLE[key]} 위젯`,
    });
    elW.dataset.docked = docked ? '1' : '0';

    const head = el('header', 'ws-w-head');
    head.dataset.wsDrag = 'widget';
    head.innerHTML =
      `<span class="ws-w-ico" aria-hidden="true">${lu(WS_ICON_NAME[key])}</span>` +
      `<h3 class="ws-w-title">${WS_WIDGET_TITLE[key]}</h3>` +
      (count != null ? `<span class="ws-w-count" title="전체 작업 ${count}개">${count}</span>` : '') +
      (w.locked ? `<span class="ws-w-lockmark" title="위치 잠금됨" aria-label="위치 잠금됨">${wsLu('lock')}</span>` : '') +
      `<span class="ws-w-tools">` +
      (isExtra
        ? `<button type="button" class="ws-w-btn" data-ws-act="hide-widget" data-widget="${key}" aria-label="캔버스에서 숨기기" title="캔버스에서 숨기기">${lu('x')}</button>`
        : `<button type="button" class="ws-w-btn" data-ws-act="add" data-widget="${key}" aria-label="${WS_WIDGET_TITLE[key]}에 추가" title="작업 추가">${lu('plus')}</button>`) +
      `<button type="button" class="ws-w-btn ws-w-collapse" data-ws-act="collapse" data-widget="${key}" aria-label="${collapsed ? '펼치기' : '접기'}" title="${collapsed ? '펼치기' : '접기'}" aria-expanded="${collapsed ? 'false' : 'true'}">${wsLu(collapsed ? 'chevRight' : 'chevDown')}</button>` +
      `<button type="button" class="ws-w-btn ws-w-more" data-ws-act="more" data-widget="${key}" aria-label="더보기" title="더보기" aria-haspopup="menu">${wsLu('more')}</button>` +
      `</span>`;
    elW.appendChild(head);

    if (!collapsed) {
      // r15: 캔버스에 추가된 홈 위젯(캘린더·타이머·스톱워치) — 홈과 같은 데이터/상태를 공유한다
      if (isExtra) {
        const extBody = el('div', 'ws-w-body ws-w-body-extra');
        if (key === 'calendar') extBody.innerHTML = `<div class="tw tw-cal" data-tw-cal>${twCalendarHtml()}</div>`;
        // r48: 캔버스 집중 도구도 홈 집중 도구 카드(.h41-focus-widget)와 같은 모양 — 탭(타이머|스톱워치)·132px 링·30px 숫자·↻ 위치까지 동일
        else extBody.innerHTML = `<div class="h41-focus-widget" data-h41-focus-widget="1">${twFocusHtml()}</div>`;
        elW.appendChild(extBody);
      } else {
      // r35: 오늘 위젯 내부의 '완료 N/M' 줄·진행 바 제거 — 예정·미정처럼 헤더 바로 아래에서 첫 할 일 줄이 시작된다(상단 히어로 카드의 오늘 진행률은 유지)
      const body = el('div', 'ws-w-body');

      if (wsForm && wsForm.widget === key) {
        const wrap = el('div', 'ws-quick-wrap');
        wrap.innerHTML = wsQuickFormHtml(key);
        body.appendChild(wrap);
      }

      if (key === 'today') {
        const list = model.today || [];
        const prev = (model.overdue || []).filter((it) => it.status !== 'done');
        if (list.length) {
          const ul = el('ul', 'ws-list');
          ul.innerHTML = list.map((it) => wsRowHtml(it, {})).join('');
          body.appendChild(ul);
        } else {
          const empty = el('div', 'ws-empty');
          empty.textContent = '오늘 할 일이 없어요.';
          body.appendChild(empty);
        }
        if (prev.length) {
          const prevBlock = el('div', 'ws-prev-block');
          prevBlock.innerHTML =
            `<button type="button" class="ws-prev-toggle" data-ws-act="toggle-prev" aria-expanded="${wsPrevOpen ? 'true' : 'false'}" title="이전 미완료 작업 펼치기/접기">${wsLu('clock')}<span>이전 미완료 ${prev.length}</span><span class="ws-prev-chev" aria-hidden="true">${wsPrevOpen ? '⌃' : '⌄'}</span></button>` +
            (wsPrevOpen ? `<ul class="ws-list ws-prev-list">${prev.map((it) => wsRowHtml(it, {})).join('')}</ul>` : '');
          body.appendChild(prevBlock);
        }
      } else if (key === 'scheduled') {
        const list = model.upcoming || [];
        const groups = new Map();
        for (const it of list) {
          const d = effectiveDueAt(it);
          if (!d) continue;
          if (!groups.has(d)) groups.set(d, []);
          groups.get(d).push(it);
        }
        const dates = Array.from(groups.keys()).sort();
        if (!dates.length) {
          const empty = el('div', 'ws-empty');
          empty.textContent = '예정 작업이 없어요.';
          body.appendChild(empty);
        }
        for (const d of dates) {
          const db = wsDateBlock(d);
          const grp = el('div', 'ws-date-group');
          grp.innerHTML =
            `<button type="button" class="ws-date-box" data-ws-date-box="${escapeHtml(d)}" title="클릭해서 예정 날짜 변경" aria-label="${escapeHtml(wsShortDate(d))} — 클릭해서 예정 날짜 변경"><span class="ws-date-num">${escapeHtml(db.num)}</span><span class="ws-date-wk">${escapeHtml(db.wk)}</span></button>` +
            `<ul class="ws-list">${groups.get(d).map((it) => wsRowHtml(it, {})).join('')}</ul>`;
          body.appendChild(grp);
        }
      } else {
        // r26: 미정 목록만 스크롤 — 목록이 길어도 하단 '+ 빠른 추가' 버튼은 위젯 하단에 고정
        const list = model.undated || [];
        const scroll = el('div', 'ws-unsched-scroll');
        if (list.length) {
          const ul = el('ul', 'ws-list');
          ul.innerHTML = list.map((it) => wsRowHtml(it, {})).join('');
          scroll.appendChild(ul);
        } else {
          const empty = el('div', 'ws-empty');
          empty.textContent = '날짜 미정 작업이 없어요.';
          scroll.appendChild(empty);
        }
        body.appendChild(scroll);
        // r34: 캔버스 미정 위젯 하단 '+ 빠른 추가' 버튼 제거 — 오늘·예정과 같이 헤더 + 버튼으로 통일
      }
      elW.appendChild(body);
      }
    }

    if (!docked) {
      // 자유 위젯 전용: 좌우(너비)·하단(높이)·모서리 리사이즈 핸들 — 호버/선택 시 노출
      elW.appendChild(el('div', 'ws-resize-handle ws-rz-top', { 'data-ws-resize': 'n', 'aria-hidden': 'true', title: '위쪽 가장자리를 드래그해서 높이 조절(위에서 아래로 줄이기)' }));
      elW.appendChild(el('div', 'ws-resize-handle ws-rz-left', { 'data-ws-resize': 'w', 'aria-hidden': 'true', title: '드래그해서 너비 조절' }));
      elW.appendChild(el('div', 'ws-resize-handle ws-rz-right', { 'data-ws-resize': 'e', 'aria-hidden': 'true', title: '드래그해서 너비 조절' }));
      elW.appendChild(el('div', 'ws-resize-handle ws-rz-bottom', { 'data-ws-resize': 's', 'aria-hidden': 'true', title: '드래그해서 높이 조절 · 더블클릭하면 내용에 맞춤' }));
      elW.appendChild(el('div', 'ws-resize-corner', { 'data-ws-resize': 'se', 'aria-hidden': 'true', title: '드래그해서 크기 조절' }));
    }
    return elW;
  }

  let lastWsRenderSig = '';
  // r52: 캔버스에 새로 올린 홈 위젯(집중 도구·캘린더)을 기존 화면 고정 위젯과 겹치지 않는 빈자리에 놓기 위한 기준
  let wsSeenPresentKeys = (() => {
    try { const ws0 = workspaceOf(store.getState()); return new Set(wsPresentFixedKeys(ws0)); } catch (e) { return null; }
  })();
  function wsPresentFixedKeys(ws) {
    return Object.keys(ws.widgets || {}).filter((k) => {
      const w = ws.widgets[k];
      return !!w && w.present !== false;
    });
  }
  /** r52: 새로 표시된 집중 도구·캘린더 위젯이 다른 위젯과 겹치거나 화면 밖으로 잘리면
   *  가장 가까운 빈자리(기본: 위젯 줄 바로 위)로 조용히 옮긴다. 사용자가 직접 옮긴 뒤에는 다시 건드리지 않는다
   *  (present 목록의 '새로 늘어난 키'일 때 한 번만 실행). */
  function placeNewlyShownExtraWidgets() {
    if (!widgetLayer || typeof widgetLayer.querySelector !== 'function') return;
    if (typeof document === 'undefined' || !document.body || !document.body.classList.contains('canvas-mode')) return;
    const ws = workspaceOf(state());
    const present = new Set(wsPresentFixedKeys(ws));
    if (!wsSeenPresentKeys) { wsSeenPresentKeys = present; return; }
    const added = Array.from(present).filter((k) => !wsSeenPresentKeys.has(k) && WS_EXTRA_WIDGET_KEYS.indexOf(k) !== -1);
    for (const k of Array.from(wsSeenPresentKeys)) if (!present.has(k)) wsSeenPresentKeys.delete(k);
    for (const key of added) {
      wsSeenPresentKeys.add(key);
      nudgeExtraWidgetIntoFreeSpot(key, ws);
    }
  }
  function nudgeExtraWidgetIntoFreeSpot(key, ws) {
    const elW = widgetLayer.querySelector(`.ws-widget[data-widget-id="${key}"]`);
    if (!elW || typeof elW.getBoundingClientRect !== 'function') return;
    const layerRect = widgetLayer.getBoundingClientRect ? widgetLayer.getBoundingClientRect() : { left: 0, top: 0 };
    const r = elW.getBoundingClientRect();
    if (!(r.width > 1 && r.height > 1)) return;
    const pad = 8;
    const gap = 16;
    const bounds = {
      l: Math.max(8, layerRect.left + pad),
      t: Math.max(8, layerRect.top + pad),
      r: Math.max(0, (typeof window !== 'undefined' && window.innerWidth) || 1440) - pad,
      b: Math.max(0, (typeof window !== 'undefined' && window.innerHeight) || 900) - pad,
    };
    const others = [];
    const all = widgetLayer.querySelectorAll ? widgetLayer.querySelectorAll('.ws-widget.is-screen-fixed') : [];
    for (const o of all) {
      if (o === elW || o.dataset.widgetId === key) continue;
      if (!o.getBoundingClientRect) continue;
      const or = o.getBoundingClientRect();
      if (or.width > 1 && or.height > 1) others.push({ l: or.left, t: or.top, r: or.right, b: or.bottom });
    }
    // r52: 빈 캔버스 안내 문구(#canvas-empty 의 글줄)도 가리지 않도록 장애물로 취급한다
    const emptyHintEl = root.querySelector ? root.querySelector('#canvas-empty') : null;
    if (emptyHintEl && emptyHintEl.getBoundingClientRect && !emptyHintEl.hidden) {
      const csHint = typeof window !== 'undefined' && window.getComputedStyle ? window.getComputedStyle(emptyHintEl) : null;
      const hintVisible = !csHint || (csHint.display !== 'none' && csHint.visibility !== 'hidden' && Number(csHint.opacity) > 0);
      if (hintVisible && emptyHintEl.children) {
        for (const ch of emptyHintEl.children) {
          if (!ch.getBoundingClientRect) continue;
          const cr = ch.getBoundingClientRect();
          if (cr.width > 1 && cr.height > 1 && cr.bottom > 0 && cr.top < bounds.b) others.push({ l: cr.left, t: cr.top, r: cr.right, b: cr.bottom });
        }
      }
    }
    const inside = (c) => c.l >= bounds.l - 0.5 && c.t >= bounds.t - 0.5 && c.l + r.width <= bounds.r + 0.5 && c.t + r.height <= bounds.b + 0.5;
    const overlaps = (c, margin) => others.some((o) => c.l < o.r + margin && c.l + r.width > o.l - margin && c.t < o.b + margin && c.t + r.height > o.t - margin);
    const cur = { l: r.left, t: r.top };
    if (inside(cur) && !overlaps(cur, 0)) return;
    const cand = [];
    if (others.length) {
      const minT = Math.min(...others.map((o) => o.t));
      const maxB = Math.max(...others.map((o) => o.b));
      const minL = Math.min(...others.map((o) => o.l));
      const maxR = Math.max(...others.map((o) => o.r));
      const cx = Math.max(bounds.l, Math.min(bounds.r - r.width, r.left));
      const cy = Math.max(bounds.t, Math.min(bounds.b - r.height, r.top));
      cand.push({ l: cx, t: minT - gap - r.height });
      cand.push({ l: cx, t: maxB + gap });
      cand.push({ l: maxR + gap, t: cy });
      cand.push({ l: minL - gap - r.width, t: cy });
    }
    let target = null;
    for (const c of cand) {
      if (inside(c) && !overlaps(c, gap)) { target = c; break; }
    }
    if (!target && others.length) {
      const step = 16;
      for (let ty = bounds.t; ty + r.height <= bounds.b + 0.5 && !target; ty += step) {
        for (let tx = bounds.l; tx + r.width <= bounds.r + 0.5; tx += step) {
          const c = { l: tx, t: ty };
          if (!overlaps(c, gap)) { target = c; break; }
        }
      }
    }
    if (!target) return;
    const dx = Math.round(target.l - cur.l);
    const dy = Math.round(target.t - cur.t);
    if (!dx && !dy) return;
    const curLeft = parseFloat(elW.style.left) || 0;
    const curTop = parseFloat(elW.style.top) || 0;
    const nx = Math.round(curLeft + dx);
    const ny = Math.round(curTop + dy);
    store.setWidgetState(key, { x: nx, y: ny }, { history: false, silent: true, label: '새 위젯이 다른 위젯과 겹치지 않게 배치' });
    elW.style.left = nx + 'px';
    elW.style.top = ny + 'px';
    try { syncFocusModeDom(); } catch (e) { /* 무시 */ }
  }
  function renderWidgets(force) {
    if (!widgetLayer) return;
    const s = state();
    const today = store.today();
    const ws = workspaceOf(s);
    // r17 P0.3: 배율·팬 변경만으로는 위젯 DOM(타이머·스톱워치 포함)을 재생성하지 않는다
    {
      const vpr0 = viewport && viewport.getBoundingClientRect ? viewport.getBoundingClientRect() : { width: 0, height: 0 };
      const sigItems = JSON.stringify([ws, today, wsForm, wsPrevOpen, wsPeekKey, Math.round(vpr0.width), Math.round(vpr0.height),
        // r30: 좌측 수동 순서(leftOrder) 변경도 위젯 목록 순서 갱신에 반영(위젯 내 순서 변경 드롭)
        (s.settings && s.settings.leftOrder) || [],
        Object.values(s.items || {}).map((i) => [i.id, i.title, i.status, i.dueAt, i.scheduledAt, i.important, i.type, i.updatedAt, i.memo]),
        // r30: 캔버스 노드 유무·canvasCard 변경도 위젯 목록 갱신에 반영(위젯 → 빈 캔버스로 꺼낸 작업이 목록에서 즉시 빠진다)
        Object.values(s.canvas.nodes || {}).map((n) => [n.id, n.itemId, n.canvasCard ? 1 : 0, n.collapsed ? 1 : 0, n.locked ? 1 : 0]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
        (s.questions || []).length]);
      const sig = sigItems;
      if (!force && sig === lastWsRenderSig) return;
      lastWsRenderSig = sig;
    }
    const modelAll = buildUnifiedLeftModel(s, today);
    // r16: 메모(체크리스트)는 할 일 개수·진행률 집계에서 제외한다(홈 위젯과 동일 규칙)
    const noNotes = (arr) => (arr || []).filter((it) => it && it.type !== 'note');
    const model = Object.assign({}, modelAll, {
      today: noNotes(modelAll.today), overdue: noNotes(modelAll.overdue), upcoming: noNotes(modelAll.upcoming), undated: noNotes(modelAll.undated),
    });
    noteWidgetItemGrowth(model); // r35: 항목이 새로 늘어난 위젯 확인
    const defaults = wsDefaults(s);
    const dockEls = { right: dockRightEl, bottom: dockBottomEl };
    const dockResizers = { right: dockRightResizer, bottom: dockBottomResizer };
    function dockSpan(tree,axis) {
      if(!tree||typeof tree==='string')return 1;
      const a=dockSpan(tree.a,axis),b=dockSpan(tree.b,axis);
      return tree.axis===axis?a+b:Math.max(a,b);
    }
    for (const side of ['right', 'bottom']) {
      const elD = dockEls[side];
      if (!elD) continue;
      const order = ws.dock[side].order;
      const dCollapsedEarly = ws.dock[side].collapsed === true && !(wsPeekKey && order.includes(wsPeekKey));
      // r48: 도크에 담긴 위젯이 모두 접혔거나 도크 전체가 접힘 → 빈 검은 구역 대신 탭 한 줄(약 48px) 높이로 줄인다
      const allCollapsedHome = order.length > 0 && (dCollapsedEarly || order.every((k) => ws.widgets[k] && ws.widgets[k].collapsed === true));
      elD.hidden = order.length === 0;
      if (dockResizers[side]) dockResizers[side].hidden = order.length === 0;
      elD.classList.toggle('is-strip-collapsed', allCollapsedHome);
      if (order.length && !allCollapsedHome) {
        if (side === 'right') elD.style.width = Math.max(ws.dock[side].size,dockSpan(ws.dock[side].tree,'x')*220) + 'px';
        else elD.style.height = Math.max(ws.dock[side].size,dockSpan(ws.dock[side].tree,'y')*120) + 'px';
      } else {
        elD.style.width = '';
        elD.style.height = '';
      }
      elD.innerHTML = '';
    }
    widgetLayer.innerHTML = '';
    if (widgetWorldLayer) widgetWorldLayer.innerHTML = '';
    const dockPanels = {};
    for (const key of Object.keys(ws.widgets)) {
      const w = ws.widgets[key];
      if (!w || w.present === false) continue;
      const eff = wsEffectiveWidget(key, ws, defaults);
      const elW = buildWidgetEl(key, eff, ws, model, today, wsPeekKey === key);
      if (w.docked && dockEls[w.dockSide]) {
        elW.classList.add('is-docked');
        elW.dataset.docked = '1';
        dockPanels[key] = elW;
      } else if (w.zoomLinked) {
        elW.classList.add('is-zoom-linked');
        elW.dataset.zoomLinked = '1';
        elW.style.left = eff.x + 'px';
        elW.style.top = eff.y + 'px';
        elW.style.width = eff.w + 'px';
        if (!w.collapsed && !w.autoH) elW.style.height = Math.max(WS_WIDGET_DEFAULT.minH, w.h) + 'px';
        (widgetWorldLayer || widgetLayer).appendChild(elW);
      } else {
        // r16 기본: 화면 고정 — 캔버스 배율/팬과 무관하게 뷰포트 기준 좌표로 표시한다
        const vpr = viewport.getBoundingClientRect();
        const vw = vpr.width || 1000, vh = vpr.height || 700;
        const cx = Math.max(0, Math.min(Math.max(0, vw - 80), eff.x));
        const cy = Math.max(0, Math.min(Math.max(0, vh - 48), eff.y));
        elW.classList.add('is-screen-fixed');
        elW.dataset.zoomLinked = '0';
        elW.style.left = cx + 'px';
        elW.style.top = cy + 'px';
        elW.style.width = eff.w + 'px';
        if (!w.collapsed && !w.autoH) elW.style.height = Math.max(WS_WIDGET_DEFAULT.minH, w.h) + 'px';
        widgetLayer.appendChild(elW);
      }
    }
    function dockLeafCount(t) {
      if (typeof t === 'string') return 1;
      if (!t) return 0;
      return dockLeafCount(t.a) + dockLeafCount(t.b);
    }
    function dockNodeManual(t) {
      if (!t || typeof t !== 'object') return false;
      if (t.manual === true) return true;
      return Math.abs((Number.isFinite(Number(t.ratio)) ? Number(t.ratio) : 0.5) - 0.5) > 0.02;
    }
    function dockSingleEvenAxis(t) {
      if (typeof t === 'string') return '';
      if (!t || typeof t !== 'object' || dockNodeManual(t)) return null;
      const axis = t.axis;
      const walk = (n) => {
        if (typeof n === 'string') return true;
        if (!n || typeof n !== 'object' || dockNodeManual(n) || n.axis !== axis) return false;
        return walk(n.a) && walk(n.b);
      };
      return walk(t) ? axis : null;
    }
    function mountDockTree(tree,side,path='') {
      if (typeof tree === 'string') return dockPanels[tree];
      if (!tree) return null;
      const split = el('div','ws-dock-split axis-'+tree.axis);
      const a = el('div','ws-dock-cell'), b = el('div','ws-dock-cell');
      // r37: 사용자가 구분선을 직접 조절하지 않은 기본 도킹 트리는 리프(위젯) 수 기준으로 균등 분배
      //      → 1~4개 위젯이 도크 전체 가로/세로 폭을 꽉 채우고 오른쪽 빈 공간이 남지 않는다.
      let ratioA = Number.isFinite(Number(tree.ratio)) ? Number(tree.ratio) : 0.5;
      if (!dockNodeManual(tree)) {
        const la = dockLeafCount(tree.a), lb = dockLeafCount(tree.b);
        if (la + lb > 0) ratioA = la / (la + lb);
      }
      a.style.flex = ratioA+' 1 0px'; b.style.flex = (1-ratioA)+' 1 0px';
      const na=mountDockTree(tree.a,side,path+'a'), nb=mountDockTree(tree.b,side,path+'b');
      if (na) a.appendChild(na); if (nb) b.appendChild(nb);
      const sep = el('div','ws-dock-sep axis-'+tree.axis,{
        'data-ws-sep':side,'data-ws-path':path,'data-ws-axis':tree.axis,
        role:'separator','aria-orientation':tree.axis==='x'?'vertical':'horizontal',
        title:'드래그해서 양쪽 패널 크기 조절'
      });
      split.append(a,sep,b); return split;
    }
    for (const side of ['right','bottom']) {
      const elD=dockEls[side]; if (!elD) continue;
      const tree=ws.dock[side].tree;
      const dCollapsed = ws.dock[side].collapsed === true && !(wsPeekKey && ws.dock[side].order.includes(wsPeekKey));
      elD.classList.toggle('has-split',!!tree && typeof tree!=='string');
      elD.classList.toggle('is-dock-collapsed', dCollapsed);
      if (ws.dock[side].order.length) {
        // r17 P4.12: 전체 도킹 영역 접기·펼치기 바
        const bar = el('div', 'ws-dock-bar');
        const tbtn = el('button', 'ws-dock-bar-btn', {
          type: 'button', 'data-ws-dock-toggle': side, 'aria-expanded': dCollapsed ? 'false' : 'true',
          title: dCollapsed ? '도킹 영역 펼치기' : '도킹 영역 접기', 'aria-label': dCollapsed ? '도킹 영역 펼치기' : '도킹 영역 접기',
        });
        tbtn.textContent = side === 'right' ? (dCollapsed ? '‹ 펼치기' : '접기 ›') : (dCollapsed ? '펼치기 ⌃' : '접기 ⌄');
        bar.appendChild(tbtn);
        elD.appendChild(bar);
      }
      let panel=null;
      const flatAxis = tree && typeof tree==='object' ? dockSingleEvenAxis(tree) : null;
      const leafOrder = ws.dock[side].order || [];
      if (flatAxis && leafOrder.length >= 2) {
        // r37: 사용자가 구분선을 조절하지 않은 기본 도킹은 평평한 단일 축 트리로 만들어
        //      구분선 폭까지 공유해 모든 위젯이 정확히 같은 폭/높이로 도크 끝까지 꽉 채운다.
        const flat = el('div','ws-dock-split axis-'+flatAxis);
        leafOrder.forEach((k,i)=>{
          if (i>0) flat.appendChild(el('div','ws-dock-sep axis-'+flatAxis,{
            'data-ws-sep':side,'data-ws-path':'','data-ws-axis':flatAxis,
            role:'separator','aria-orientation':flatAxis==='x'?'vertical':'horizontal',
            title:'드래그해서 양쪽 패널 크기 조절'
          }));
          const cell = el('div','ws-dock-cell');
          cell.style.flex = '1 1 0';
          if (dockPanels[k]) cell.appendChild(dockPanels[k]);
          flat.appendChild(cell);
        });
        panel = flat;
      } else {
        panel = mountDockTree(tree,side);
      }
      if(panel) elD.appendChild(panel);
    }
    syncFocusModeDom();
    if (wsForm && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        const inp = root.querySelector(`[data-ws-input="${wsForm ? wsForm.widget : ''}"]`);
        if (inp && inp.focus && document.activeElement !== inp) inp.focus();
      });
    }
    // r35: 내용 높이가 바뀌면 화면 고정 위젯이 뷰포트 아래로 잘리지 않도록 높이·위치를 다시 맞춘다
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => fitWsWidgetsInViewport());
    else fitWsWidgetsInViewport();
    // r52: 새로 올린 집중 도구·캘린더 위젯은 자리 맞춤 뒤에 겹치지 않는 빈자리로 (별도 rAF — fit 다음 순서)
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => placeNewlyShownExtraWidgets());
    else placeNewlyShownExtraWidgets();
  }

  /**
   * r35: 화면 고정 캔버스 위젯(오늘·예정·미정)이 뷰포트 아래로 넘쳐 마지막 줄이 잘리지 않게 맞춘다.
   *  - 내용이 뷰포트보다 짧으면: 위젯 하단이 레이어 안에 들어오도록 위로 밀어 올린다(위치는 저장, Undo 기록 없음).
   *  - 내용이 뷰포트보다 크면: 위젯 최대 높이를 레이어에 맞추고 본문만 스크롤한다.
   *  - 빠른 추가 폼을 열거나 항목을 막 추가해 내용이 늘어난 수동 높이 위젯은 내용 높이까지 높이를 늘린다.
   */
  function fitWsWidgetsInViewport() {
    if (wsFitting || !widgetLayer || !root) return;
    const layerH = widgetLayer.clientHeight || (viewport && viewport.clientHeight) || 0;
    if (!layerH) return;
    const growKey = wsGrowKey;
    wsGrowKey = null;
    const grewKeys = new Set(wsAutoGrowKeys);
    wsAutoGrowKeys.clear();
    wsFitting = true;
    try {
      const list = root.querySelectorAll ? root.querySelectorAll('.ws-widget.is-screen-fixed:not(.is-collapsed)') : [];
      const ws = workspaceOf(state());
      const pad = 8;
      for (let i = 0; i < list.length; i += 1) {
        const elW = list[i];
        const key = elW.dataset.widgetId;
        const w = ws.widgets[key];
        if (!w || w.docked) continue;
        // 1) 수동 높이 위젯이라도 빠른 추가/항목 추가 직후에는 내용 높이까지 늘려 마지막 줄을 보여 준다
        if (key === growKey && elW.classList.contains('is-manualh')) {
          const headEl = elW.querySelector('.ws-w-head');
          const bodyEl = elW.querySelector('.ws-w-body');
          if (headEl && bodyEl) {
            const needed = Math.ceil(headEl.offsetHeight + bodyEl.scrollHeight + 2);
            if (needed > (Number(w.h) || 0) + 1) {
              elW.style.height = needed + 'px';
              // silent: 재렌더 없이 상태만 갱신 — 옵니다 그려진 하이라이트·포커스 표시를 지우지 않는다
              store.setWidgetState(key, { h: needed }, { history: false, silent: true, label: '위젯 높이 내용에 맞춤' });
              continue;
            }
          }
        }
        // 2) 뷰포트보다 긴 위젯은 최대 높이를 제한하고 본문 스크롤
        //    r48: 자동 높이(is-autoh · 수동 크기 조절 아님)의 화면 고정 위젯(오늘·예정·미정)은
        //         화면 높이의 1/3을 넘지 않는다(목록은 본문 내부 스크롤) — 수동 리사이즈(is-manualh)는 예외
        const autoCap = elW.classList.contains('is-autoh')
          ? Math.max(120, Math.floor(((typeof window !== 'undefined' && window.innerHeight) || layerH) / 3))
          : Infinity;
        const maxH = Math.max(120, Math.min(layerH - pad * 2, autoCap));
        elW.classList.remove('is-vscroll');
        elW.style.maxHeight = '';
        let rect = elW.getBoundingClientRect();
        if (rect.height > maxH + 0.5) {
          elW.style.maxHeight = Math.round(maxH) + 'px';
          elW.classList.add('is-vscroll');
          if (typeof elW.getBoundingClientRect === 'function') rect = elW.getBoundingClientRect();
        }
        const hNow = Math.min(rect.height, maxH);
        // 3) 하단이 레이어 밖으로 넘치면 위로 올려 화면 안에 맞춘다.
        //    상태 저장은 내용이 늘어난 경우(빠른 추가 폼 열기·항목 추가)에만 — '캔버스에서 정리 →' 같은 읽기 동작은 배치를 바꾸지 않는다.
        const formOpen = !!(wsForm && wsForm.widget === key);
        const allowMove = key === growKey || formOpen || grewKeys.has(key);
        const top = parseFloat(elW.style.top) || 0;
        if (top + hNow > layerH - pad) {
          const newTop = Math.max(pad, Math.round(layerH - pad - hNow));
          elW.style.top = newTop + 'px';
          if (allowMove) {
            // silent: 이 자리에서 다시 렌더하지 않고 상태만 저장 — 방금 그린 강조(ws-focus-glow 등)를 보존한다
            store.setWidgetState(key, { x: Math.round(parseFloat(elW.style.left) || 0), y: newTop }, { history: false, silent: true, label: '위젯이 화면 밖으로 잘리지 않게 위치 조정' });
          }
        }
      }
    } finally {
      wsFitting = false;
    }
    // r51: 위젯 자동 자리 맞춤으로 집중 도구 위젯이 움직이면 미니 플로팅 링도 그 자리로 다시 맞춘다
    try { syncFocusModeDom(); } catch (e) { /* 무시 */ }
  }

  function focusWsInput() {
    if (!wsForm) return;
    const inp = root.querySelector(`[data-ws-input="${wsForm.widget}"]`);
    if (inp && inp.focus) inp.focus();
  }

  function wsQuickSubmit(key) {
    if (!wsForm) return;
    const title = String(wsForm.draft || '').trim();
    if (!title) return;
    const today = store.today();
    let dueAt = null;
    if (key === 'today') dueAt = today;
    else if (key === 'scheduled') {
      const d = String(wsForm.date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= today) {
        if (ui && ui.toast) ui.toast('예정 위젯은 오늘 이후의 날짜를 선택해야 해요.', 'warn');
        return;
      }
      dueAt = d;
    }
    // r34: 제출 성공 시 입력칸에 방금 쓴 글이 남지 않도록 초안·DOM 값을 즉시 비우고 빈 입력칸을 유지한다
    const pendingDraft = wsForm.draft;
    wsForm.draft = '';
    const quickInpNow = root.querySelector(`[data-ws-input="${key}"]`);
    if (quickInpNow) quickInpNow.value = '';
    wsGrowKey = key;
    const created = store.addItem({ title, type: 'task', category: 'life', dueAt, scheduledAt: null, source: 'manual' }, { label: `${WS_WIDGET_TITLE[key]} 위젯에 추가` });
    if (!created) {
      wsGrowKey = null;
      if (wsForm && wsForm.widget === key) wsForm.draft = pendingDraft;
      if (quickInpNow) quickInpNow.value = pendingDraft;
      return;
    }
    // r35: 항목 추가 성공 시 입력창을 즉시 닫아 목록만 보이게 한다
    wsForm = null;
    renderWidgets();
    if (ui && ui.toast) {
      ui.toast(`‘${title}’을(를) ${WS_WIDGET_TITLE[key]}에 추가했어요.`, 'success', {
        actionLabel: '실행 취소',
        onAction: () => { store.undo(); if (ui && ui.toast) ui.toast('방금 추가를 되돌렸어요.'); },
      });
    }
  }

  /* r17 P4.12: 위젯 더보기 메뉴(헤더 ⋯ · 우클릭 공용) — 도킹 위치·잠금·배율 연동을 한 곳에서 */
  let wsWidgetMenuEl = null;
  let wsWidgetMenuKey = null;
  function wsWidgetMenuItemsHtml(key) {
    const ws = workspaceOf(state());
    const w = ws.widgets[key];
    if (!w) return '';
    const isExtra = WS_EXTRA_WIDGET_KEYS.includes(key);
    const title = WS_WIDGET_TITLE[key] || key;
    return `
      <button type="button" class="ws-w-menu-item" role="menuitem" data-ws-menu-act="lock" data-widget="${key}">${w.locked ? '위치 잠금 해제' : '위치 잠금'}</button>
      <button type="button" class="ws-w-menu-item" role="menuitem" data-ws-menu-act="collapse" data-widget="${key}">${w.collapsed ? `${title} 펼치기` : `${title} 접기`}</button>
      <div class="ws-w-menu-sep" role="separator"></div>
      ${w.docked
        ? `<button type="button" class="ws-w-menu-item" role="menuitem" data-ws-menu-act="undock" data-widget="${key}">자유 배치로 꺼내기</button>`
        : `<button type="button" class="ws-w-menu-item" role="menuitem" data-ws-menu-act="dock-right" data-widget="${key}">오른쪽에 도킹</button>
           <button type="button" class="ws-w-menu-item" role="menuitem" data-ws-menu-act="dock-bottom" data-widget="${key}">하단에 도킹</button>`}
      <button type="button" class="ws-w-menu-item" role="menuitem" data-ws-menu-act="zoom-linked" data-widget="${key}">${w.zoomLinked ? '화면 고정으로 전환 (배율 무관)' : '캔버스 배율과 함께 확대·축소'}</button>
      <div class="ws-w-menu-sep" role="separator"></div>
      <button type="button" class="ws-w-menu-item" role="menuitem" data-ws-menu-act="hide-widget" data-widget="${key}">캔버스에서 숨기기${isExtra ? '' : ' (홈에는 유지)'}</button>`;
  }
  function ensureWsWidgetMenuEl() {
    if (wsWidgetMenuEl) return wsWidgetMenuEl;
    if (typeof document === 'undefined' || !document.body) return null;
    wsWidgetMenuEl = document.createElement('div');
    wsWidgetMenuEl.className = 'ws-w-menu';
    wsWidgetMenuEl.setAttribute('role', 'menu');
    wsWidgetMenuEl.hidden = true;
    document.body.appendChild(wsWidgetMenuEl);
    return wsWidgetMenuEl;
  }
  function closeWsWidgetMenu() {
    if (!wsWidgetMenuEl) return;
    wsWidgetMenuEl.hidden = true;
    wsWidgetMenuKey = null;
  }
  function openWsWidgetMenu(key, x, y) {
    const mEl = ensureWsWidgetMenuEl();
    if (!mEl) return;
    wsWidgetMenuKey = key;
    mEl.innerHTML = wsWidgetMenuItemsHtml(key);
    mEl.hidden = false;
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
    const mw = mEl.offsetWidth || 210, mh = mEl.offsetHeight || 260;
    mEl.style.left = `${Math.max(8, Math.min(vw - mw - 8, x))}px`;
    mEl.style.top = `${Math.max(8, Math.min(vh - mh - 8, y))}px`;
  }
  function handleWsWidgetMenuAction(actEl) {
    const act = actEl.dataset.wsMenuAct;
    const key = actEl.dataset.widget;
    const ws = workspaceOf(state());
    const w = ws.widgets[key];
    closeWsWidgetMenu();
    if (!w) return;
    if (act === 'lock') { store.setWidgetState(key, { locked: !w.locked }, { label: w.locked ? '위젯 잠금 해제' : '위젯 위치 잠금' }); return; }
    if (act === 'collapse') { store.setWidgetState(key, { collapsed: !w.collapsed }, { label: w.collapsed ? '위젯 펼치기' : '위젯 접기' }); return; }
    if (act === 'dock-right' || act === 'dock-bottom') {
      const side = act === 'dock-right' ? 'right' : 'bottom';
      if (w.locked) { store.setWidgetState(key, { locked: false }, { label: '위젯 잠금 해제' }); }
      const order = ws.dock[side].order.filter((id) => id !== key);
      const anchor = order.length ? order[order.length - 1] : null;
      store.setWidgetState(key, { docked: true, dockSide: side, dockSize: 0 }, { dockTarget: { side, anchor, edge: side === 'right' ? 'bottom' : 'right' }, label: `${WS_WIDGET_TITLE[key]} 도킹` });
      return;
    }
    if (act === 'undock') {
      const elW = findWidgetEl(key);
      const vpr = viewport.getBoundingClientRect();
      let wx = 80, wy = 80;
      if (elW) {
        const r = elW.getBoundingClientRect();
        if (w.zoomLinked) {
          const p = screenToWorld(r.left, r.top);
          wx = Math.round(p.x); wy = Math.round(p.y);
        } else {
          // 화면 고정 위젯은 화면(뷰포트) 좌표로 되돌린다
          wx = Math.round(r.left - vpr.left);
          wy = Math.round(r.top - vpr.top);
        }
      }
      store.setWidgetState(key, { docked: false, dockSide: null, x: wx, y: wy }, { label: '도킹 해제' });
      return;
    }
    if (act === 'zoom-linked') {
      store.setWidgetState(key, { zoomLinked: !w.zoomLinked }, { label: w.zoomLinked ? '화면 고정 위젯' : '캔버스 배율 연동 위젯' });
      if (ui && ui.toast) ui.toast(w.zoomLinked ? '화면 고정 위젯으로 바꿨어요 — 캔버스 배율과 무관하게 같은 크기로 보여요.' : '캔버스 배율과 함께 확대·축소되는 위젯으로 바꿨어요.');
      return;
    }
    if (act === 'hide-widget') {
      store.hideWidgetFromCanvas(key);
      if (ui && ui.toast) ui.toast(`‘${WS_WIDGET_TITLE[key] || key}’ 위젯을 캔버스에서 숨겼어요.`);
      return;
    }
  }

  function onWorkspaceClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const wEl = t.closest('.ws-widget');
    if (!wEl) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode) return;
    const key = wEl.dataset.widgetId;
    const ws = workspaceOf(state());
    const w = ws.widgets[key];
    if (!w) return;
    const actEl = t.closest('[data-ws-act]');
    if (!actEl) return;
    e.preventDefault();
    e.stopPropagation();
    const act = actEl.dataset.wsAct;
    if (act === 'check') {
      const id = actEl.dataset.itemId;
      if (id && e.detail < 2) (ui.toggleDone || store.toggleDone)(id);
      return;
    }
    if (act === 'title') {
      const id = actEl.dataset.itemId;
      const it = state().items[id];
      if (!it) return;
      if (it.type === 'note') {
        if (ui && ui.openInlineEditor) ui.openInlineEditor(id, 'widget');
        return;
      }
      if (wsTitleTimer) clearTimeout(wsTitleTimer);
      wsTitleTimer = setTimeout(() => {
        wsTitleTimer = null;
        if (state().items[id]) (ui.toggleDone || store.toggleDone)(id);
      }, 230);
      return;
    }
    if (act === 'edit') {
      // r32: ✎ = 그 자리에서 제목 인라인 수정(오른쪽 상세 패널 대신 — 상세는 우클릭 메뉴에서)
      const id = actEl.dataset.itemId;
      if (id) startWsRowRename(id);
      return;
    }
    if (act === 'delete') {
      const id = actEl.dataset.itemId;
      if (id) deleteWidgetItem(id);
      return;
    }
    if (act === 'add' || act === 'quick-add') {
      wsForm = { widget: key, draft: '', date: key === 'scheduled' ? addDaysStr(store.today(), 1) : '' };
      wsGrowKey = key;
      renderWidgets();
      focusWsInput();
      return;
    }
    if (act === 'quick-cancel') {
      wsForm = null;
      renderWidgets();
      return;
    }
    if (act === 'collapse') {
      store.setWidgetState(key, { collapsed: !w.collapsed }, { label: w.collapsed ? '위젯 펼치기' : '위젯 접기' });
      return;
    }
    if (act === 'more') {
      const r = actEl.getBoundingClientRect();
      openWsWidgetMenu(key, r.right - 190, r.bottom + 6);
      return;
    }
    if (act === 'lock') {
      store.setWidgetState(key, { locked: !w.locked }, { label: w.locked ? '위젯 잠금 해제' : '위젯 위치 잠금' });
      return;
    }
    if (act === 'toggle-prev') {
      wsPrevOpen = !wsPrevOpen;
      renderWidgets();
      return;
    }
    if (act === 'hide-widget') {
      store.hideWidgetFromCanvas(key);
      if (ui && ui.toast) ui.toast(`‘${WS_WIDGET_TITLE[key] || key}’ 위젯을 캔버스에서 숨겼어요. 홈에서는 그대로 보여요.`);
      return;
    }
  }

  function wsTitleDblClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const titleBtn = t.closest('.ws-item-title');
    if (!titleBtn) return;
    if (wsTitleTimer) { clearTimeout(wsTitleTimer); wsTitleTimer = null; }
    const id = titleBtn.dataset.itemId;
    if (id && ui && ui.openInlineEditor) ui.openInlineEditor(id, 'widget');
  }

  /** r31: 위젯(오늘·예정·미정) 목록 행 휴지통 — 홈 할 일 행과 같은 규칙(하위 있으면 함께 삭제 · 즉시 삭제 + 되돌리기 토스트) */
  function deleteWidgetItem(itemId) {
    const st = state();
    const it = st.items[itemId];
    if (!it) return;
    if (wsTitleTimer) { clearTimeout(wsTitleTimer); wsTitleTimer = null; }
    const kids = getChildrenIds(st, itemId);
    const n = store.deleteItems([itemId], { label: '삭제', withDescendants: kids.length > 0 });
    if (!n) return;
    render();
    const msg = kids.length ? `‘${it.title}’ 및 하위 ${kids.length}개를 삭제했어요.` : `‘${it.title}’을(를) 삭제했어요.`;
    if (ui && ui.toast) {
      ui.toast(msg, 'success', {
        actionLabel: '되돌리기',
        onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('방금 삭제를 되돌렸어요.'); },
      });
    }
  }

  function selectWidget(widgetId, additive) {
    if (!additive) {
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.widgets.clear();
    }
    if (additive && selection.widgets.has(widgetId)) selection.widgets.delete(widgetId);
    else selection.widgets.add(widgetId);
    hideEdgeMenu();
    if (quickbarEl) quickbarEl.hidden = true;
    updateSelectionClasses();
    renderEdges();
    updateToolbarState();
  }

  function clearWidgetMarks() {
    if (!root.querySelectorAll) return;
    root.querySelectorAll('.ws-widget.ws-drop-target, .ws-widget.ws-drop-self').forEach((n) => n.classList.remove('ws-drop-target', 'ws-drop-self'));
    nodeLayer.querySelectorAll('.node.incorporate-target').forEach((n) => n.classList.remove('incorporate-target'));
    if (viewport && viewport.classList) viewport.classList.remove('ws-canvas-drop');
  }

  /* ---- 위젯 자유 이동 + 도킹 ---- */

  function visibleDockRect() {
    const r=root.getBoundingClientRect(), vv=window.visualViewport;
    return {left:Math.max(r.left,0),top:Math.max(r.top,0),
      right:Math.min(r.right,vv?vv.offsetLeft+vv.width:window.innerWidth),
      bottom:Math.min(r.bottom,vv?vv.offsetTop+vv.height:window.innerHeight)};
  }
  function dockZoneAt(x,y,draggedKey) {
    const area=visibleDockRect(), vp=viewport.getBoundingClientRect();
    const inside=(r)=>x>=r.left && x<=r.right && y>=r.top && y<=r.bottom;
    if(x<area.left-8||x>area.right+12||y<area.top||y>area.bottom+12) return null;
    for(const [side,panel] of [['right',dockRightEl],['bottom',dockBottomEl]]) {
      if(!panel||panel.hidden) continue;
      for(const w of panel.querySelectorAll('.ws-widget')) {
        if(w.dataset.widgetId===draggedKey) continue;
        const r=w.getBoundingClientRect();
        if(inside(r)) return {side,anchor:w.dataset.widgetId,edge:dockPanelEdge(r,x,y),rect:r};
      }
      const r=panel.getBoundingClientRect();
      if(inside(r)) return {side,anchor:null,edge:side==='right'?'bottom':'right',rect:r};
    }
    const dr=area.right-x, db=area.bottom-y, z=WS_WIDGET_DEFAULT.dockZone;
    if(db>=-12&&db<=z&&x<=vp.right+8&&(dr>z||db<dr)) return {side:'bottom',edge:'right'};
    if(dr>=-12&&dr<=z) return {side:'right',edge:'bottom'};
    if(db>=-12&&db<=z&&x<=vp.right+8) return {side:'bottom',edge:'right'};
    return null;
  }
  function showDockPreview(target) {
    if (!dockPreviewEl || !target) return;
    const {side,edge,rect}=target, area=visibleDockRect();
    const vp=viewport.getBoundingClientRect(), ws=workspaceOf(state());
    dockPreviewEl.hidden=false;
    dockPreviewEl.className='cv-dock-preview is-'+side;
    let r;
    if(rect) {
      const horizontal=edge==='left'||edge==='right';
      r={left:rect.left,top:rect.top,width:rect.width,height:rect.height};
      if(horizontal) {r.width*=.5;if(edge==='right')r.left+=r.width;}
      else {r.height*=.5;if(edge==='bottom')r.top+=r.height;}
    } else if(side==='right') {
      const w=Math.min(ws.dock.right.size,(area.right-area.left)*.46);
      r={left:area.right-w,top:area.top,width:w,height:area.bottom-area.top};
    } else {
      const h=Math.min(ws.dock.bottom.size,(area.bottom-area.top)*.42);
      r={left:vp.left,top:area.bottom-h,width:Math.max(0,vp.right-vp.left),height:h};
    }
    Object.assign(dockPreviewEl.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});
    dockPreviewEl.textContent=(side==='right'?'오른쪽':'하단')+' · '+({left:'왼쪽에 삽입',right:'오른쪽에 삽입',top:'위에 삽입',bottom:'아래에 삽입'}[edge]);
  }
  function hideDockPreview() {
    if (dockPreviewEl) dockPreviewEl.hidden = true;
  }

  function startWidgetDrag(e, wId, wsEl, opts) {
    const dragOpts = opts || {};
    const ws = workspaceOf(state());
    const w = ws.widgets[wId];
    if (!w || w.locked) return;
    const today = store.today();
    const defaults = wsDefaults(state());
    const eff = wsEffectiveWidget(wId, ws, defaults);
    const widgetStarts = new Map();
    const nodeStarts = new Map();
    const stickyStarts = new Map();
    if (w.docked) {
      const gr = wsEl.getBoundingClientRect();
      widgetStarts.set(wId, { x: eff.x, y: eff.y, w: w.w, h: w.h });
      wsDrag = {
        pointerId: e.pointerId,
        pointerType: pointerTypeOf(e),
        widgetId: wId,
        docked: true,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
        widgetStarts,
        nodeStarts,
        stickyStarts,
        rect0: { x: 0, y: 0, w: gr.width, h: gr.height },
        grabDX: e.clientX - gr.left,
        grabDY: e.clientY - gr.top,
        ghostW: gr.width,
        ghostH: gr.height,
        el: wsEl,
        dockPreview: null,
        lastDx: 0,
        lastDy: 0,
        originDock: { side: w.dockSide, dockOrder: w.dockOrder, dockSize: w.dockSize },
      };
      capturePointer(wsEl, e.pointerId);
      return;
    }
    const selected = selection.widgets.has(wId);
    const idsToMove = selected ? Array.from(selection.widgets) : [wId];
    for (const id of idsToMove) {
      const ww = ws.widgets[id];
      if (!ww || ww.docked || ww.locked) continue;
      const ee = wsEffectiveWidget(id, ws, defaults);
      const elW = findWidgetEl(id);
      widgetStarts.set(id, { x: ee.x, y: ee.y, w: ee.w, h: elW ? elW.offsetHeight : ww.h, el: elW, zoomLinked: !!ww.zoomLinked });
    }
    if (!widgetStarts.size) return;
    const multi = selected && (selection.nodes.size || selection.stickies.size || selection.widgets.size > 1);
    const dragNodes = new Set();
    if (multi) {
      for (const nid of selection.nodes) {
        const n = state().canvas.nodes[nid];
        if (!n || n.locked || !isRenderedNode(state(), n)) continue;
        nodeStarts.set(nid, { x: n.x, y: n.y });
        dragNodes.add(nid);
      }
      for (const sid of selection.stickies) {
        const st = state().stickies[sid];
        if (!st || st.locked) continue;
        if (st.attachedNodeId && dragNodes.has(st.attachedNodeId)) continue;
        stickyStarts.set(sid, { x: st.x, y: st.y, el: stickyLayer ? stickyLayer.querySelector(`.sticky[data-sticky-id="${sid}"]`) : null });
      }
    }
    // 스냅 기준 사각형: 움직일 전체 요소의 바운딩 박스
    let bx1 = Infinity, by1 = Infinity, bx2 = -Infinity, by2 = -Infinity;
    for (const st of widgetStarts.values()) { bx1 = Math.min(bx1, st.x); by1 = Math.min(by1, st.y); bx2 = Math.max(bx2, st.x + st.w); by2 = Math.max(by2, st.y + st.h); }
    for (const [nid, st] of nodeStarts) { const sz = sizes.get(nid) || { w: 300, h: 130 }; bx1 = Math.min(bx1, st.x); by1 = Math.min(by1, st.y); bx2 = Math.max(bx2, st.x + sz.w); by2 = Math.max(by2, st.y + sz.h); }
    for (const [sid, st] of stickyStarts) { const st0 = state().stickies[sid]; const sz = stickySizes.get(sid) || { w: st0.w, h: st0.h }; bx1 = Math.min(bx1, st.x); by1 = Math.min(by1, st.y); bx2 = Math.max(bx2, st.x + sz.w); by2 = Math.max(by2, st.y + sz.h); }
    wsDrag = {
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      widgetId: wId,
      docked: false,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      widgetStarts,
      nodeStarts,
      stickyStarts,
      dragNodes,
      rect0: { x: bx1, y: by1, w: bx2 - bx1, h: by2 - by1 },
      el: wsEl,
      dockPreview: null,
      lastDx: 0,
      lastDy: 0,
      zoomLinked: !!w.zoomLinked,
      originDock: null,
      fromMiniClick: !!dragOpts.fromMiniClick,
      hostMiniClick: !!dragOpts.hostMiniClick, // r48: 플로팅 링이 켜져 숫자 영역이 가려진 캔버스 미니 위젯의 호스트 클릭
      focusBodyClick: !!dragOpts.focusBodyClick, // r55: 집중 도구 카드 본체(버튼이 아닌 표면) 클릭 — 이동 없는 클릭은 미니 전환
      focusMiniClick: !!dragOpts.focusMiniClick, // r55: 그 클릭이 data-tw-act=mini-toggle 위였는지(click 이벤트로 twToggleFocusMini 가 처리)
      deferCapture: !!dragOpts.deferCapture,
    };
    const gr=wsEl.getBoundingClientRect();
    Object.assign(wsDrag,{grabDX:e.clientX-gr.left,grabDY:e.clientY-gr.top,ghostW:gr.width,ghostH:gr.height});
    // r20: 미니 모드 숫자 클릭이 click 이벤트로 도달하도록 실제로 끌기 시작할 때까지 포인터 캐처를 미룬다
    if (!dragOpts.deferCapture) capturePointer(viewport, e.pointerId);
  }

  function updateWidgetDrag(e) {
    const d = wsDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
    if (!d.moved && dist < 5) return;
    d.moved = true;
    if (d.deferCapture) { d.deferCapture = false; capturePointer(viewport, d.pointerId); }
    const single=d.widgetStarts.size===1&&!d.nodeStarts.size&&!d.stickyStarts.size;
    // r20: 고스트 복제본은 '도킹된 위젯을 꺼내기' 드래그에만 사용한다 — 자유 위젯을 끌 때 원본이 잔상처럼 남지 않게 원본을 직접 움직인다
    if (d.docked) {
      if (!d.ghostEl) {
        const elD = d.el;
        const gh = elD.cloneNode(true);
        gh.classList.remove('is-docked','selected','dragging','ws-undock-source');
        gh.classList.add('ws-dock-ghost');
        gh.style.position = 'fixed';
        gh.style.pointerEvents = 'none';
        gh.style.zIndex = '1200';
        const scale=d.docked?1:(d.zoomLinked?currentView().zoom:1);
        gh.style.width = d.ghostW/scale + 'px';
        gh.style.height = d.ghostH/scale + 'px';
        gh.style.transformOrigin='top left'; gh.style.transform='scale('+scale+')';
        gh.style.opacity = '0.96';
        gh.setAttribute('aria-hidden','true'); gh.inert=true;
        gh.removeAttribute('data-widget-id');
        document.body.appendChild(gh);
        d.ghostEl = gh;
        elD.classList.add('ws-undock-source');
      }
      d.ghostEl.style.left = Math.round(e.clientX - d.grabDX) + 'px';
      d.ghostEl.style.top = Math.round(e.clientY - d.grabDY) + 'px';
      const vpRect = viewport.getBoundingClientRect();
      const inside = e.clientX >= vpRect.left + 12 && e.clientX <= vpRect.right - 12 && e.clientY >= vpRect.top + 12 && e.clientY <= vpRect.bottom - 12;
      const zone = dockZoneAt(e.clientX, e.clientY,d.widgetId);
      d.dockPreview = zone;
      if (zone) showDockPreview(zone);
      else hideDockPreview();
      d.ghostEl.classList.toggle('is-undock-ready', inside && !zone);
      if(d.docked) return;
    }
    const v = currentView();
    const fixedSpace = !d.zoomLinked && !d.nodeStarts.size && !d.stickyStarts.size;
    const spaceScale = d.zoomLinked ? v.zoom : 1;
    const rawDx = (e.clientX - d.startX) / spaceScale;
    const rawDy = (e.clientY - d.startY) / spaceScale;
    const exclude = { nodes: d.dragNodes, stickies: new Set(d.stickyStarts.keys()), widgets: new Set(d.widgetStarts.keys()) };
    const targets = wsSnapTargets(exclude, fixedSpace);
    const snapped = computeRectSnap({ x: d.rect0.x + rawDx, y: d.rect0.y + rawDy, w: d.rect0.w, h: d.rect0.h }, targets, { threshold: WS_WIDGET_DEFAULT.snapPx / spaceScale, gap: WS_WIDGET_DEFAULT.gap });
    const dx = Math.round(rawDx + snapped.dx);
    const dy = Math.round(rawDy + snapped.dy);
    d.lastDx = dx;
    d.lastDy = dy;
    showGuides(snapped.vx, snapped.hy);
    for (const [id, st] of d.widgetStarts) {
      const elW = st.el || findWidgetEl(id);
      if (elW) {
        elW.style.left = st.x + dx + 'px';
        elW.style.top = st.y + dy + 'px';
        elW.classList.add('dragging');
      }
    }
    for (const [nid, st] of d.nodeStarts) {
      const elN = nodeLayer.querySelector(`.node[data-node-id="${nid}"]`);
      if (elN) { elN.style.left = st.x + dx + 'px'; elN.style.top = st.y + dy + 'px'; elN.classList.add('dragging'); }
      for (const stk of Object.values(state().stickies || {})) {
        if (stk.attachedNodeId !== nid) continue;
        const stEl = stickyLayer.querySelector(`.sticky[data-sticky-id="${stk.id}"]`);
        if (stEl) { stEl.style.left = stk.x + dx + 'px'; stEl.style.top = stk.y + dy + 'px'; }
      }
    }
    for (const [sid, st] of d.stickyStarts) {
      const stEl = st.el || (stickyLayer && stickyLayer.querySelector(`.sticky[data-sticky-id="${sid}"]`));
      if (stEl) { stEl.style.left = st.x + dx + 'px'; stEl.style.top = st.y + dy + 'px'; stEl.classList.add('dragging'); }
    }
    if(single&&d.ghostEl&&!d.dockPreview) {
      d.ghostEl.style.left=(e.clientX-d.grabDX+snapped.dx*spaceScale)+'px';
      d.ghostEl.style.top=(e.clientY-d.grabDY+snapped.dy*spaceScale)+'px';
    }
    // r50: 자유 위젯을 끌 때도 화면 오른쪽·하단 가장자리 도킹 미리보기를 보여 준다(우측 도킹이 되는지 한눈에)
    if (single) {
      const zNow = dockZoneAt(e.clientX, e.clientY, d.widgetId);
      d.dockPreview = zNow;
      if (zNow) showDockPreview(zNow); else hideDockPreview();
    } else hideDockPreview();
  }

  function cleanupWidgetDragVisual() {
    hideGuides();
    hideDockPreview();
    nodeLayer.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging'));
    stickyLayer.querySelectorAll('.sticky.dragging').forEach((n) => n.classList.remove('dragging'));
    root.querySelectorAll('.ws-widget.dragging').forEach((n) => n.classList.remove('dragging'));
  }

  function finishWidgetDrag(e, cancelled) {
    const d = wsDrag;
    if (!d) return;
    wsDrag = null;
    releasePointer(viewport, d.pointerId);
    if (d.el) releasePointer(d.el, d.pointerId);
    const cancelledEvt = cancelled || (e && e.type === 'pointercancel');
    const key = d.widgetId;
    const label = WS_WIDGET_TITLE[key];
    if (d.ghostEl) d.ghostEl.remove();
    if (d.el) d.el.classList.remove('ws-undock-source');
    if (d.docked) {
      hideDockPreview();
      if (cancelledEvt) {
        render();
        return;
      }
      if (!d.moved) {
        if (d.toggleOnClick) { selection.widgets.delete(d.toggleOnClick); updateSelectionClasses(); }
        render();
        return;
      }
      const vpRect = viewport.getBoundingClientRect();
      const inside = e.clientX >= vpRect.left && e.clientX <= vpRect.right && e.clientY >= vpRect.top && e.clientY <= vpRect.bottom;
      const zone = dockZoneAt(e.clientX,e.clientY,key);
      if (inside && !zone) {
        const v = currentView();
        const linked = !!(workspaceOf(state()).widgets[key] && workspaceOf(state()).widgets[key].zoomLinked);
        const wx = linked ? Math.round((e.clientX - d.grabDX - vpRect.left - v.panX) / v.zoom) : Math.max(0, Math.round(e.clientX - d.grabDX - vpRect.left));
        const wy = linked ? Math.round((e.clientY - d.grabDY - vpRect.top - v.panY) / v.zoom) : Math.max(0, Math.round(e.clientY - d.grabDY - vpRect.top));
        store.setWidgetState(key, { docked: false, dockSide: null, x: wx, y: wy }, { label: `${label} 패널 도킹 해제` });
        selection.widgets.clear();
        selection.widgets.add(key);
        updateSelectionClasses();
        if (ui && ui.toast) ui.toast(`‘${label}’ 패널을 자유 위젯으로 전환했어요.`, 'success');
        return;
      }
      if (zone) {
        store.setWidgetState(key,{docked:true,dockSide:zone.side,dockSize:0},{dockTarget:zone,label:label+' 패널 도킹 위치 변경'});
        return;
      }
      render();
      return;
    }
    cleanupWidgetDragVisual();
    if (!d.moved && d.toggleOnClick && !cancelledEvt) {
      selection.widgets.delete(d.toggleOnClick);
      updateSelectionClasses();
      render();
      return;
    }
    if (!d.moved && d.fromMiniClick && !cancelledEvt) {
      // r20: 미니 모드 숫자를 그냥 클릭한 경우 — 재렌더하지 않고 click 이벤트가 미니 모드 토글로 전달되게 둔다
      // r48: 플로팅 링(tw-float-on)이 켜져 숫자 영역이 pointer-events:none 으로 가려진 경우에는
      //      호스트(위젯 몸체) 클릭으로 직접 미니를 풀어 제자리에서 카드를 펼친다 — 홈으로 이동하지 않음
      if (d.hostMiniClick) twToggleFocusMini();
      return;
    }
    if (!d.moved && d.focusBodyClick && !cancelledEvt) {
      // r55: 집중 도구 카드 본체를 움직이지 않고 클릭한 경우 — 링·숫자([data-tw-act=mini-toggle]) 위였으면
      //      재렌더 없이 click 이벤트가 timewidgets 의 미니 토글로 흐르게 두고, 빈 여백이면 홈 카드처럼 여기서 간단히 보기를 토글한다
      if (!d.focusMiniClick) twToggleFocusMini();
      return;
    }
    if (d.moved) wsClickSuppressUntil = Date.now() + 250;
    if (cancelledEvt || !d.moved) {
      render();
      return;
    }
    const dx = d.lastDx;
    const dy = d.lastDy;
    const zone=d.widgetStarts.size===1&&!d.nodeStarts.size&&!d.stickyStarts.size?dockZoneAt(e.clientX,e.clientY,key):null;
    if (zone) {
      const st0=d.widgetStarts.get(key);
      store.setWidgetState(key,{docked:true,dockSide:zone.side,dockSize:0,x:Math.round(st0.x),y:Math.round(st0.y)}, {dockTarget:zone,label:label+' 패널 도킹'});
      return;
    }
    const moves = [];
    for (const [nid, st] of d.nodeStarts) moves.push({ nodeId: nid, x: st.x + dx, y: st.y + dy });
    store.beginBatch(d.nodeStarts.size || d.stickyStarts.size || d.widgetStarts.size > 1 ? '요소 이동' : '위젯 이동');
    try {
      for (const [id, st] of d.widgetStarts) {
        store.setWidgetState(id, { x: Math.round(st.x + dx), y: Math.round(st.y + dy) }, { label: '위젯 이동' });
      }
      if (moves.length) store.moveNodes(moves, { checkpoint: true, defer: true });
      for (const [sid, st] of d.stickyStarts) {
        store.updateSticky(sid, { x: Math.round(st.x + dx), y: Math.round(st.y + dy) }, { defer: true });
      }
    } finally {
      store.endBatch();
    }
    render();
  }

  /* ---- 위젯 크기 조절 ---- */

  function widgetResizeMinH(key) {
    // r50: 오늘·예정·미정 위젯은 헤더+한 줄이 보이는 콤팩트 높이(120px)까지 줄일 수 있다
    return WS_WIDGET_KEYS.includes(key) ? 120 : WS_WIDGET_DEFAULT.minH;
  }

  function startWidgetResize(e, wEl, dir) {
    const id = wEl.dataset.widgetId;
    const ws = workspaceOf(state());
    const w = ws.widgets[id];
    if (!w || w.docked || w.locked) return;
    const eff = wsEffectiveWidget(id, ws, wsDefaults(state()));
    wsResize = {
      widgetId: id,
      dir,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      zoom: currentView().zoom,
      zoomLinked: !!w.zoomLinked,
      rect: { x: eff.x, y: eff.y, w: wEl.offsetWidth || eff.w, h: wEl.offsetHeight || w.h },
      autoH: w.autoH,
      el: wEl,
      cur: null,
    };
    wEl.classList.add('resizing');
    capturePointer(viewport, e.pointerId);
  }

  function updateWidgetResize(e) {
    const d = wsResize;
    if (!d || e.pointerId !== d.pointerId) return;
    const zoom = d.zoomLinked ? (d.zoom || 1) : 1;
    const dx = (e.clientX - d.startX) / zoom;
    const dy = (e.clientY - d.startY) / zoom;
    const minW = widgetMinWidth(d.widgetId);
    const minH = widgetResizeMinH(d.widgetId);
    let x = d.rect.x, y = d.rect.y, w = d.rect.w, h = d.rect.h;
    const dir = d.dir;
    if (dir === 'e') w = Math.max(minW, d.rect.w + dx);
    else if (dir === 'w') { w = Math.max(minW, d.rect.w - dx); x = d.rect.x + (d.rect.w - w); }
    else if (dir === 's') h = Math.max(minH, d.rect.h + dy);
    else if (dir === 'n') { h = Math.max(minH, d.rect.h - dy); y = d.rect.y + (d.rect.h - h); }
    else if (dir === 'se') { w = Math.max(minW, d.rect.w + dx); h = Math.max(minH, d.rect.h + dy); }
    // 스냅(이웃 모서리·중심선·같은 너비/높이·16px 간격) — 위/아래/왼쪽/오른쪽 4변 모두
    const exclude = { nodes: new Set(), stickies: new Set(), widgets: new Set([d.widgetId]) };
    const targets = d.zoomLinked ? wsSnapTargets(exclude, false) : wsSnapTargets(exclude, true);
    const edge = dir === 'e' ? 'e' : dir === 'w' ? 'w' : dir === 's' ? 's' : dir === 'n' ? 'n' : 'se';
    const snap = computeResizeSnap({ x, y, w, h }, edge, targets, { threshold: WS_WIDGET_DEFAULT.snapPx / zoom, gap: WS_WIDGET_DEFAULT.gap });
    if (edge === 'e' || edge === 'se') w = Math.max(minW, w + snap.dw);
    if (edge === 'w') { const adj = snap.dx; const nx = x + adj; const nw = w - adj; if (nw >= minW) { x = nx; w = nw; } }
    if (edge === 's' || edge === 'se') h = Math.max(minH, h + snap.dh);
    if (edge === 'n') {
      // 위쪽 변 스냅: 위쪽 변을 옮기되 minH 이하로는 줄이지 않는다
      const adj = snap.dy;
      const nh = h - adj; const ny = y + adj;
      if (nh >= minH) { h = nh; y = ny; } else { const dH = h - minH; y = y + dH; h = minH; }
    }
    // r50: 위/아래 어느 쪽으로 줄이든 '수동 높이'로 저장 — 다시 내용 높이로 돌아가지 않는다
    d.cur = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), manualH: edge === 's' || edge === 'se' || edge === 'n' };
    d.el.style.left = d.cur.x + 'px';
    d.el.style.top = d.cur.y + 'px';
    d.el.style.width = d.cur.w + 'px';
    if (d.cur.manualH) {
      d.el.style.height = d.cur.h + 'px';
      d.el.classList.remove('is-autoh');
      d.el.classList.add('is-manualh');
      syncFocusModeDom();
    }
    showGuides(snap.vx, snap.hy);
  }

  function finishWidgetResize(e, cancelled) {
    const d = wsResize;
    if (!d) return;
    wsResize = null;
    releasePointer(viewport, d.pointerId);
    if (d.el) d.el.classList.remove('resizing');
    hideGuides();
    if (cancelled || e && e.type === 'pointercancel' || !d.cur) {
      render();
      return;
    }
    const cur = d.cur;
    const patch = { x: cur.x, y: cur.y, w: cur.w };
    if (cur.manualH) { patch.h = cur.h; patch.autoH = false; }
    store.setWidgetState(d.widgetId, patch, { label: '위젯 크기 조절' });
  }

  /* ---- 도킹 영역 크기 · 패널 구분선 ---- */

  function startDockResize(e, side) {
    const ws = workspaceOf(state());
    wsDockResize = { side, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, startSize: side==='right'?dockRightEl.getBoundingClientRect().width:dockBottomEl.getBoundingClientRect().height };
    capturePointer(side === 'right' ? dockRightResizer : dockBottomResizer, e.pointerId);
  }
  function updateDockResize(e) {
    const d = wsDockResize;
    if (!d || e.pointerId !== d.pointerId) return;
    const areaRect = root.getBoundingClientRect();
    const maxSize = d.side === 'right' ? Math.max(240, areaRect.width * 0.46) : Math.max(200, areaRect.height * 0.42);
    let size;
    if (d.side === 'right') size = d.startSize - (e.clientX - d.startX);
    else size = d.startSize - (e.clientY - d.startY);
    size = Math.round(Math.max(WS_WIDGET_DEFAULT.dockMin, Math.min(maxSize, size)));
    d.cur = size;
    const elD = d.side === 'right' ? dockRightEl : dockBottomEl;
    if (elD) { if (d.side === 'right') elD.style.width = size + 'px'; else elD.style.height = size + 'px'; }
  }
  function finishDockResize(cancelled=false) {
    const d = wsDockResize;
    if (!d) return;
    wsDockResize = null;
    if(cancelled) { renderWidgets(); return; }
    if (d.cur != null) store.setDockState(d.side, { size: d.cur }, { label: d.side === 'right' ? '오른쪽 도킹 영역 너비 변경' : '하단 도킹 영역 높이 변경' });
  }

  function startDockSepDrag(e,sep) {
    const a=sep.previousElementSibling,b=sep.nextElementSibling;
    if(!a||!b)return;
    const axis=sep.dataset.wsAxis, ar=a.getBoundingClientRect(),br=b.getBoundingClientRect();
    const aSize=axis==='x'?ar.width:ar.height, total=aSize+(axis==='x'?br.width:br.height);
    wsSepDrag={side:sep.dataset.wsSep,path:sep.dataset.wsPath,axis,a,b,total,aSize,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,sep};
    capturePointer(sep,e.pointerId);sep.classList.add('active');
  }
  function updateDockSepDrag(e) {
    const d=wsSepDrag;if(!d||e.pointerId!==d.pointerId)return;
    const delta=d.axis==='x'?e.clientX-d.startX:e.clientY-d.startY;
    const min=Math.min(.42,(d.axis==='x'?130:64)/Math.max(1,d.total));
    d.cur=Math.max(min,Math.min(1-min,(d.aSize+delta)/Math.max(1,d.total)));
    d.a.style.flex=d.cur+' 1 0px';d.b.style.flex=(1-d.cur)+' 1 0px';
  }
  function finishDockSepDrag(cancelled=false) {
    const d=wsSepDrag;if(!d)return;wsSepDrag=null;
    releasePointer(d.sep,d.pointerId);d.sep.classList.remove('active');
    if(!cancelled&&d.cur!=null) {
      const tree=workspaceOf(state()).dock[d.side].tree;
      store.setDockState(d.side,{tree:resizeDockTree(tree,d.path,d.cur)},{label:'인접 패널 크기 조절'});
    } else renderWidgets();
  }

  /* ---- 위젯 내부 작업 행 드래그(빈 캔버스로 꺼내기 · 프로젝트 편입 · 위젯 간 날짜 이동 · 순서 변경) ---- */

  function startWsItemDrag(e, widgetId, itemId, gripEl, opts) {
    const o = opts || {};
    const row = gripEl && gripEl.closest ? gripEl.closest('.ws-item') : null;
    wsItemDrag = {
      widgetId,
      itemId,
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      row,
      rowRect: row ? row.getBoundingClientRect() : null,
      ghost: null,
      targetKind: null,
      targetId: null,
      beforeItemId: null,
      captured: false,
    };
    // r31: 행·제목 글씨에서 시작한 드래그는 임계값(6px)을 넘어 실제 드래그가 될 때만 포인터를 캡처한다
    //      (캡처하면 일반 클릭·더블클릭이 제목 버튼으로 전달되지 않으므로). ⠿ 핸들은 기존처럼 즉시 캡처.
    if (!o.deferCapture) {
      capturePointer(viewport, e.pointerId);
      wsItemDrag.captured = true;
    }
  }

  function updateWsItemDrag(e) {
    const d = wsItemDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (!d.active) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
      d.active = true;
      wsClickSuppressUntil = Date.now() + 400;
      if (!d.captured) {
        capturePointer(viewport, e.pointerId);
        d.captured = true;
      }
      if (d.row) {
        const gh = d.row.cloneNode(true);
        gh.classList.add('ws-item-ghost');
        gh.style.position = 'fixed';
        gh.style.width = (d.rowRect ? d.rowRect.width : 240) + 'px';
        gh.style.left = Math.round(e.clientX - 16) + 'px';
        gh.style.top = Math.round(e.clientY - 14) + 'px';
        document.body.appendChild(gh);
        d.ghost = gh;
        d.grabDX = e.clientX - d.rowRect.left;
        d.grabDY = e.clientY - d.rowRect.top;
        d.row.classList.add('is-dragging');
      }
    }
    if (d.ghost) {
      d.ghost.style.left = Math.round(e.clientX - (d.grabDX || 16)) + 'px';
      d.ghost.style.top = Math.round(e.clientY - (d.grabDY || 14)) + 'px';
    }
    clearWidgetMarks();
    d.targetKind = null;
    d.targetId = null;
    d.beforeItemId = null;
    const over = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
    if (!over || !over.closest) return;
    const nodeEl = over.closest('#node-layer .node[data-node-id]');
    if (nodeEl) {
      const sNow = state();
      const node = sNow.canvas.nodes[nodeEl.dataset.nodeId];
      if (node && isRenderedNode(sNow, node) && sNow.items[node.itemId]) {
        d.targetKind = 'node';
        d.targetId = nodeEl.dataset.nodeId;
        nodeEl.classList.add('incorporate-target');
        return;
      }
    }
    const wEl = over.closest('.ws-widget');
    if (wEl && wEl.dataset.widgetId) {
      const targetWidget = wEl.dataset.widgetId;
      if (targetWidget === d.widgetId) {
        // 같은 위젯 안 순서 변경: 포인터보다 아래에 있는 첫 행 앞에 삽입
        const rows = wEl.querySelectorAll ? Array.from(wEl.querySelectorAll('.ws-item')) : [];
        let before = null;
        for (const r of rows) {
          if (r.dataset.wsItem === d.itemId) continue;
          const rr = r.getBoundingClientRect();
          if (e.clientY < rr.top + rr.height / 2) { before = r.dataset.wsItem; break; }
        }
        d.targetKind = 'reorder';
        d.beforeItemId = before;
        wEl.classList.add('ws-drop-self');
      } else {
        d.targetKind = 'widget';
        d.targetId = targetWidget;
        wEl.classList.add('ws-drop-target');
      }
      return;
    }
    // r30: 노드·위젯이 아닌 빈 캔버스 영역 위로 옮기면 캔버스 노드로 꺼내기(기존 노드가 있으면 그 위치로 이동)
    if (!wEl && !nodeEl && isEmptyCanvasTarget(over)) {
      const vr = viewport.getBoundingClientRect();
      const inViewport = e.clientX >= vr.left && e.clientX <= vr.right && e.clientY >= vr.top && e.clientY <= vr.bottom;
      if (inViewport) {
        d.targetKind = 'canvas';
        viewport.classList.add('ws-canvas-drop');
      }
    }
  }

  function cleanupWsItemDrag(dArg) {
    const d = dArg || wsItemDrag;
    if (!d) return;
    if (d.ghost && d.ghost.parentElement) d.ghost.parentElement.removeChild(d.ghost);
    if (d.row) d.row.classList.remove('is-dragging');
    clearWidgetMarks();
  }

  function finishWsItemDrag(e, cancelled) {
    const d = wsItemDrag;
    if (!d) return;
    wsItemDrag = null;
    releasePointer(viewport, d.pointerId);
    cleanupWsItemDrag(d);
    if (cancelled || e && e.type === 'pointercancel' || !d.active) return;
    const s = state();
    const item = s.items[d.itemId];
    if (!item) return;

    if (d.targetKind === 'node' && d.targetId) {
      const targetNode = s.canvas.nodes[d.targetId];
      const targetItem = targetNode && s.items[targetNode.itemId];
      if (!targetNode || !targetItem) return;
      const sizesObj = layoutSizesObj();
      store.beginBatch('프로젝트에 편입');
      let ok = false;
      let res = null;
      try {
        res = store.moveSubtask(d.itemId, targetItem.id, { label: '프로젝트에 편입' });
        if (res && res.ok) {
          ok = true;
          let nodeId = nodeIdOfItem(d.itemId);
          const pos = computeBranchNodePosition(state(), targetNode.id, { sizes: sizesObj });
          if (nodeId) {
            store.moveNode(nodeId, pos.x, pos.y, { label: '프로젝트에 편입', defer: true, manual: false });
          } else {
            const createdNode = store.placeOnCanvas(d.itemId, pos.x, pos.y, { label: '프로젝트에 편입' });
            nodeId = createdNode ? createdNode.id : null;
          }
          if (nodeId) {
            selection.nodes.clear();
            selection.edges.clear();
            selection.stickies.clear();
            selection.widgets.clear();
            selection.nodes.add(nodeId);
          }
        }
      } finally {
        if (!ok) store.cancelBatch();
        else store.endBatch();
      }
      if (ok) {
        if (ui && ui.toast) {
          ui.toast(`‘${item.title}’을(를) ‘${targetItem.title}’ 아래에 편입했어요 · 기존 ID·완료·날짜·메모를 유지합니다`, 'success', {
            actionLabel: '실행 취소',
            onAction: () => { store.undo(); if (ui && ui.toast) ui.toast('편입을 되돌렸어요.'); },
          });
        }
      } else if (ui && ui.toast) {
        ui.toast((res && res.reason) || '편입하지 못했어요.', 'warn');
      }
      return;
    }

    if (d.targetKind === 'widget' && d.targetId) {
      const target = d.targetId;
      const today = store.today();
      const applyDate = (patch, msg) => {
        const res = store.updateItemProperties(d.itemId, patch, { label: '위젯 이동 · 날짜 변경' });
        if (!res || !res.ok) {
          if (ui && ui.toast) ui.toast((res && res.reason) || '날짜를 바꾸지 못했어요.', 'warn');
          return;
        }
        if (ui && ui.toast) {
          ui.toast(msg, 'success', {
            actionLabel: '실행 취소',
            onAction: () => { store.undo(); if (ui && ui.toast) ui.toast('날짜 변경을 되돌렸어요.'); },
          });
        }
      };
      if (target === 'today') {
        if (effectiveDueAt(item) === today) return;
        applyDate({ dueAt: today, scheduledAt: null }, `‘${item.title}’을(를) 오늘로 옮겼어요.`);
      } else if (target === 'unscheduled') {
        if (!effectiveDueAt(item)) return;
        applyDate({ dueAt: null, scheduledAt: null }, `‘${item.title}’의 날짜를 지우고 미정으로 옮겼어요.`);
      } else if (target === 'scheduled') {
        const def = addDaysStr(today, 1);
        const run = (dval) => applyDate({ dueAt: dval, scheduledAt: null }, `‘${item.title}’을(를) ${dval} 예정으로 옮겼어요.`);
        if (d.pointerType === 'touch' || !ui || !ui.confirm) { run(def); return; }
        const ask = () => ui.confirm({
          title: '예정 날짜 선택',
          message: `‘${item.title}’의 예정 날짜를 선택해 주세요. 선택한 날짜로 마감일이 바뀝니다.`,
          extraHtml: `<label class="confirm-date-label">날짜 <input type="date" id="area-move-date" class="ie-control" min="${def}" value="${def}" /></label>`,
          confirmLabel: '날짜 적용',
          onConfirm: () => {
            const inp = typeof document !== 'undefined' ? document.querySelector('#area-move-date') : null;
            const val = inp ? String(inp.value || '') : '';
            if (!/^\d{4}-\d{2}-\d{2}$/.test(val) || val <= today) {
              if (ui && ui.toast) ui.toast('예정 위젯은 오늘 이후의 날짜를 선택해야 해요.', 'warn');
              ask();
              return;
            }
            run(val);
          },
        });
        ask();
      }
      return;
    }

    if (d.targetKind === 'canvas') {
      // r31: 빈 캔버스에 드롭 → 사용자가 놓은 바로 그 좌표에 노드를 생성/배치한다.
      //      (r30의 reflowIndependentAreas 호출은 드롭 위치를 무시하고 하단 그리드로 순간이동시켜 노드가 안 보이게 만들었으므로 제거)
      //      manual:true 로 저장되어 이후 자동 재정렬(reflowIndependentAreas)에도 끌려가지 않는다.
      const w = screenToWorld(e.clientX, e.clientY);
      const tx = Math.round(w.x - 110);
      const ty = Math.round(w.y - 28);
      const existingId = nodeIdOfItem(d.itemId);
      if (existingId) {
        const ex = state().canvas.nodes[existingId];
        if (ex && ex.locked) {
          if (ui && ui.toast) ui.toast(`‘${item.title}’ 노드는 위치가 잠겨 있어 옮길 수 없어요. 잠금을 풀고 다시 시도해 주세요.`, 'warn');
          return;
        }
        const areaNow = canvasAreaOfItem(state(), d.itemId, store.today());
        const needPromote = !!(ex && !ex.canvasCard && areaNow !== 'projects');
        store.beginBatch('캔버스로 이동');
        try {
          store.moveNode(existingId, tx, ty, { checkpoint: true, label: '캔버스로 이동' });
          // 상단 자연어 입력 등으로 추가돼 숨김 노드만 있던 작업은 캔버스 카드 노드로 승격해야 화면에 보인다
          if (needPromote && typeof store.setNodeCanvasCard === 'function') store.setNodeCanvasCard(existingId, true, { label: '캔버스로 이동' });
        } finally {
          store.endBatch();
        }
        render();
        selectAndFocusNode(existingId);
        if (ui && ui.toast) {
          ui.toast(`‘${item.title}’ 노드를 캔버스로 옮겼어요.`, 'success', {
            actionLabel: '실행 취소',
            onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('이동을 되돌렸어요.'); },
          });
        }
        return;
      }
      const card = canvasAreaOfItem(state(), d.itemId, store.today()) !== 'projects';
      const node = store.placeOnCanvas(d.itemId, tx, ty, { label: '캔버스에 배치', canvasCard: card });
      if (!node) return;
      render();
      selectAndFocusNode(node.id);
      if (ui && ui.toast) {
        ui.toast(`‘${item.title}’을(를) 캔버스로 꺼냈어요 — 이제 노드로 옮기고 연결할 수 있어요.`, 'success', {
          actionLabel: '실행 취소',
          onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('캔버스 배치를 되돌렸어요.'); },
        });
      }
      return;
    }

    if (d.targetKind === 'reorder') {
      const res = store.reorderInArea(d.itemId, d.beforeItemId || null);
      if (res && res.changed && ui && ui.toast) ui.toast(`‘${item.title}’ 순서를 바꿨어요.`);
    }
  }

  /** 캔버스 노드를 박스로 되돌린다: 날짜를 박스 기준으로 바꾸고, 연결이 없는 카드는 목록으로 접는다(Undo 1단계). */
  function returnNodeToWidget(nodeId, itemId, widgetId) {
    const item = state().items[itemId];
    if (!item) return;
    const today = store.today();
    const title = WS_WIDGET_TITLE[widgetId] || '미정';
    const apply = (patch) => {
      store.beginBatch('박스로 되돌리기');
      try {
        if (patch) store.updateItemProperties(itemId, patch);
        const s = state();
        const linked = s.edges.some((ed) => ed.from === itemId || ed.to === itemId)
          || Object.values(s.stickies || {}).some((st) => st.attachedNodeId === nodeId);
        if (!linked && s.canvas.nodes[nodeId] && s.canvas.nodes[nodeId].canvasCard) store.setNodeCanvasCard(nodeId, false);
      } finally {
        store.endBatch();
      }
      selection.nodes.clear();
      render();
      if (ui && ui.toast) {
        ui.toast(`‘${item.title}’을(를) ${title}(으)로 옮겼어요.`, 'success', {
          actionLabel: '실행 취소',
          onAction: () => { store.undo(); render(); },
        });
      }
    };
    const due = effectiveDueAt(item);
    if (widgetId === 'today') return apply(due && due <= today ? null : { dueAt: today, scheduledAt: null });
    if (widgetId === 'unscheduled') return apply(due ? { dueAt: null, scheduledAt: null } : null);
    if (due && due > today) return apply(null);
    const def = addDaysStr(today, 1);
    if (!ui || !ui.confirm) return apply({ dueAt: def, scheduledAt: null });
    ui.confirm({
      title: '예정 날짜 선택',
      message: `‘${item.title}’의 예정 날짜를 선택해 주세요.`,
      extraHtml: `<label class="confirm-date-label">날짜 <input type="date" id="area-move-date" class="ie-control" min="${def}" value="${def}" /></label>`,
      confirmLabel: '날짜 적용',
      onConfirm: () => {
        const inp = document.querySelector('#area-move-date');
        const val = inp ? String(inp.value || '') : '';
        apply({ dueAt: /^\d{4}-\d{2}-\d{2}$/.test(val) && val > today ? val : def, scheduledAt: null });
      },
    });
  }

  /* ---- 프로젝트 작업 → 독립 위젯으로 분리 ---- */

  function proposeDetachToWidget(node, item, widgetId) {
    const areaMap = { today: 'today', scheduled: 'upcoming', unscheduled: 'undated' };
    const targetArea = areaMap[widgetId] || 'undated';
    const today = store.today();
    const kids = getChildrenIds(state(), item.id);
    const wTitle = WS_WIDGET_TITLE[widgetId] || '미정';
    const detachNote = kids.length
      ? `‘${item.title}’에는 하위 작업 ${kids.length}개가 있어요. 소속을 해제하면 이 작업과 하위 작업이 함께 독립 작업으로 분리됩니다(하위 관계는 그대로 유지).`
      : `‘${item.title}’의 프로젝트 소속을 해제하고 ${wTitle} 위젯으로 옮길까요?`;
    const dateNote = widgetId === 'today' ? ' 마감일은 오늘로 바뀝니다.' : widgetId === 'unscheduled' ? ' 날짜는 지워집니다.' : ' 예정 날짜를 선택해 주세요.';
    const finish = (dateVal) => {
      store.beginBatch('프로젝트 소속 해제');
      let res = null;
      try {
        const det = store.detachItems([item.id]);
        if (det && det.ok === false) { store.cancelBatch(); return; }
        const patch = widgetId === 'today' ? { dueAt: today, scheduledAt: null } : widgetId === 'unscheduled' ? { dueAt: null, scheduledAt: null } : { dueAt: dateVal, scheduledAt: null };
        res = store.updateItemProperties(item.id, patch, { label: '프로젝트 소속 해제' });
      } finally {
        store.endBatch();
      }
      selection.nodes.clear();
      render();
      if (ui && ui.toast) {
        ui.toast(`‘${item.title}’을(를) ${wTitle} 위젯으로 옮겼어요 · 프로젝트 소속과 연결선을 해제했습니다`, 'success', {
          actionLabel: '실행 취소',
          onAction: () => { store.undo(); if (ui && ui.toast) ui.toast('소속 해제를 되돌렸어요.'); },
        });
      }
    };
    const open = () => {
      if (!ui || !ui.confirm) { finish(widgetId === 'scheduled' ? addDaysStr(today, 1) : null); return; }
      if (widgetId === 'scheduled') {
        const def = addDaysStr(today, 1);
        ui.confirm({
          title: `${wTitle} 위젯으로 옮길까요?`,
          message: detachNote + dateNote,
          extraHtml: `<label class="confirm-date-label">예정 날짜 <input type="date" id="area-move-date" class="ie-control" min="${def}" value="${def}" /></label>`,
          confirmLabel: '소속 해제 · 이동',
          onConfirm: () => {
            const inp = typeof document !== 'undefined' ? document.querySelector('#area-move-date') : null;
            const val = inp ? String(inp.value || '') : '';
            if (!/^\d{4}-\d{2}-\d{2}$/.test(val) || val <= today) {
              if (ui && ui.toast) ui.toast('예정 위젯은 오늘 이후의 날짜를 선택해야 해요.', 'warn');
              open();
              return;
            }
            finish(val);
          },
          onCancel: () => { render(); },
        });
      } else {
        ui.confirm({
          title: `${wTitle} 위젯으로 옮길까요?`,
          message: detachNote + dateNote,
          confirmLabel: '소속 해제 · 이동',
          onConfirm: () => finish(null),
          onCancel: () => { render(); },
        });
      }
    };
    open();
  }

  /* ---- 스냅 가이드 확장(세로 2 · 가로 2) ---- */

  function showGuidesRich(vx, hy) {
    const g = ensureGuidesEl();
    if (!g) return;
    const v = currentView();
    const vList = Array.isArray(vx) ? vx.filter((x) => Number.isFinite(x)).slice(0, 2) : Number.isFinite(vx) ? [vx] : [];
    let hList = Array.isArray(hy) ? hy.filter((y) => Number.isFinite(y)).slice(0, 2) : Number.isFinite(hy) ? [hy] : [];
    // 같은 선이 중복되면 하나만 표시
    const uniq = (arr) => arr.filter((x, i) => arr.findIndex((y) => Math.abs(y - x) < 0.5) === i);
    const vs = uniq(vList);
    const hs = uniq(hList);
    let vEls = g.querySelectorAll('.sg-v');
    let hEls = g.querySelectorAll('.sg-h');
    if (!vEls || vEls.length < 2 || !hEls || hEls.length < 2) {
      g.innerHTML = '<i class="sg-v"></i><i class="sg-v sg-v2"></i><i class="sg-h"></i><i class="sg-h sg-h2"></i>';
      vEls = g.querySelectorAll('.sg-v');
      hEls = g.querySelectorAll('.sg-h');
    }
    for (let i = 0; i < vEls.length; i += 1) {
      const x = vs[i];
      if (Number.isFinite(x)) { vEls[i].style.display = 'block'; vEls[i].style.left = Math.round(x * v.zoom + v.panX) + 'px'; }
      else vEls[i].style.display = 'none';
    }
    for (let i = 0; i < hEls.length; i += 1) {
      const y = hs[i];
      if (Number.isFinite(y)) { hEls[i].style.display = 'block'; hEls[i].style.top = Math.round(y * v.zoom + v.panY) + 'px'; }
      else hEls[i].style.display = 'none';
    }
    g.classList.add('is-on');
  }

  /** 드래그 중인 전체 선택 범위(바운딩 박스) 기준 마그네틱 스냅 — 노드·위젯·포스트잇 공통 */
  function computeDragSnapGeneric(dragObj, rawDx, rawDy) {
    const s = state();
    const v = currentView();
    const exNodes = new Set();
    const exStickies = new Set();
    const exWidgets = new Set();
    let bx1 = Infinity, by1 = Infinity, bx2 = -Infinity, by2 = -Infinity;
    for (const [id, st] of dragObj.starts || new Map()) {
      if (st.locked) continue;
      const sz = sizes.get(id) || { w: 300, h: 130 };
      exNodes.add(id);
      bx1 = Math.min(bx1, st.x); by1 = Math.min(by1, st.y); bx2 = Math.max(bx2, st.x + sz.w); by2 = Math.max(by2, st.y + sz.h);
    }
    for (const [wid, st] of dragObj.widgetStarts || new Map()) {
      exWidgets.add(wid);
      bx1 = Math.min(bx1, st.x); by1 = Math.min(by1, st.y); bx2 = Math.max(bx2, st.x + st.w); by2 = Math.max(by2, st.y + st.h);
    }
    for (const [sid, st] of dragObj.stickyStarts || new Map()) {
      exStickies.add(sid);
      const s0 = s.stickies[sid];
      const sz = stickySizes.get(sid) || { w: s0 ? s0.w : 240, h: s0 ? s0.h : 180 };
      bx1 = Math.min(bx1, st.x); by1 = Math.min(by1, st.y); bx2 = Math.max(bx2, st.x + sz.w); by2 = Math.max(by2, st.y + sz.h);
    }
    if (!Number.isFinite(bx1)) return { dx: rawDx, dy: rawDy, vx: [], hy: [] };
    const targets = wsSnapTargets({ nodes: exNodes, stickies: exStickies, widgets: exWidgets });
    const snapped = computeRectSnap({ x: bx1 + rawDx, y: by1 + rawDy, w: bx2 - bx1, h: by2 - by1 }, targets, {
      threshold: WS_WIDGET_DEFAULT.snapPx / Math.max(0.05, v.zoom),
      gap: WS_WIDGET_DEFAULT.gap,
    });
    return { dx: rawDx + snapped.dx, dy: rawDy + snapped.dy, vx: snapped.vx, hy: snapped.hy };
  }

  function focusWidgetItems(ids, o) {
    const s = state();
    const today = store.today();
    let hit = false;
    for (const id of ids) {
      const area = canvasAreaOfItem(s, id, today);
      const wk = WS_AREA_WIDGET[area] || 'unscheduled';
      const elW = root.querySelector(`.ws-widget[data-widget-id="${wk}"]`);
      if (!elW) continue;
      hit = true;
      elW.classList.remove('ws-focus-glow');
      elW.classList.add('ws-focus-glow');
      const row = elW.querySelector(`.ws-item[data-ws-item="${id}"]`);
      if (row) {
        row.classList.add('ws-row-glow');
        if (row.scrollIntoView) { try { row.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ } }
      }
      setTimeout(() => {
        elW.classList.remove('ws-focus-glow');
        if (row) row.classList.remove('ws-row-glow');
      }, 3000);
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.widgets.clear();
      if (elW.dataset.docked !== '1') selection.widgets.add(wk);
      updateSelectionClasses();
      if (elW.dataset.docked !== '1') {
        const ws = workspaceOf(s);
        const eff = wsEffectiveWidget(wk, ws, wsDefaults(s));
        const w = elW.offsetWidth || 300;
        const h = elW.offsetHeight || 200;
        const v = currentView();
        const vr = viewport.getBoundingClientRect();
        const cx = (eff.x + w / 2) * v.zoom + v.panX;
        const cy = (eff.y + h / 2) * v.zoom + v.panY;
        if (cx < 60 || cy < 60 || cx > vr.width - 60 || cy > vr.height - 60) {
          store.setView({ panX: vr.width / 2 - (eff.x + w / 2) * v.zoom, panY: vr.height / 2 - (eff.y + h / 2) * v.zoom });
        }
      }
    }
    return hit;
  }

  /**
   * r26: 홈 미정 위젯 '캔버스에서 정리 →' 전용 포커스.
   *  - 미정 위젯이 보이게: 접혀 있으면 일시적으로 펼쳐 보여주고(저장 상태 유지), 배율 연동 위젯이
   *    화면 밖이면 카메라를 위젯 쪽으로 팬하며, 화면 고정 위젯이 화면 밖으로 나가 있으면
   *    일시적으로 화면 안으로 당겨 보여준다(저장 안 함).
   *  - 위젯·미정 작업 행을 약 3초 라임으로 하이라이트하고 목록 맨 위로 스크롤한다.
   *  - items·edges·nodes·stickies·canvas.workspace·homeWorkspace 는 전혀 바꾸지 않는다.
   */
  function focusUnscheduledWidget() {
    const key = 'unscheduled';
    const s = state();
    const ws = workspaceOf(s);
    const w = ws.widgets[key];
    if (!w || w.present === false) return false;
    const dockSide = w.docked ? w.dockSide : null;
    const dockCollapsed = !!(dockSide && ws.dock[dockSide] && ws.dock[dockSide].collapsed);
    if (w.collapsed || dockCollapsed) {
      wsPeekKey = key;
      if (wsPeekTimer) clearTimeout(wsPeekTimer);
      wsPeekTimer = setTimeout(() => {
        wsPeekTimer = null;
        if (wsPeekKey === key) { wsPeekKey = null; renderWidgets(true); }
      }, 8000);
      renderWidgets(true);
    }
    let elW = findWidgetEl(key);
    if (!elW) return false;
    const vr = viewport.getBoundingClientRect();
    const v = currentView();
    if (w.zoomLinked && !w.docked) {
      const eff = wsEffectiveWidget(key, ws, wsDefaults(s));
      const ww = elW.offsetWidth || eff.w || 340;
      const hh = elW.offsetHeight || 220;
      const cx = (eff.x + ww / 2) * v.zoom + v.panX;
      const cy = (eff.y + hh / 2) * v.zoom + v.panY;
      if (cx < 80 || cy < 80 || cx > vr.width - 80 || cy > vr.height - 80) {
        store.setView({ panX: Math.round(vr.width / 2 - (eff.x + ww / 2) * v.zoom), panY: Math.round(vr.height / 2 - (eff.y + hh / 2) * v.zoom) });
      }
    }
    elW = findWidgetEl(key) || elW;
    let shifted = false;
    if (!w.docked && !w.zoomLinked) {
      const r = elW.getBoundingClientRect();
      const pad = 8;
      let dx = 0, dy = 0;
      if (r.right > vr.right - pad) dx = vr.right - pad - r.right;
      if (r.left + dx < vr.left + pad) dx = vr.left + pad - r.left;
      if (r.bottom > vr.bottom - pad) dy = vr.bottom - pad - r.bottom;
      if (r.top + dy < vr.top + pad) dy = vr.top + pad - r.top;
      if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
        shifted = true;
        elW.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`;
        elW.style.zIndex = '25';
      }
    }
    // 선택(빠른 편집 바)은 띄우지 않고 글로우·행 강조만으로 찾기 쉽게 보여준다(빠른 편집 바가 목록을 가리지 않게)
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    selection.widgets.clear();
    updateSelectionClasses();
    elW.classList.remove('ws-focus-glow');
    void elW.offsetWidth;
    elW.classList.add('ws-focus-glow');
    const body = elW.querySelector('.ws-w-body');
    if (body) body.scrollTop = 0;
    const scrollBox = elW.querySelector('.ws-unsched-scroll');
    if (scrollBox) scrollBox.scrollTop = 0;
    const rows = Array.from(elW.querySelectorAll('.ws-item'));
    rows.forEach((row) => row.classList.add('ws-row-glow'));
    if (wsFocusTimer) clearTimeout(wsFocusTimer);
    wsFocusTimer = setTimeout(() => {
      wsFocusTimer = null;
      elW.classList.remove('ws-focus-glow');
      rows.forEach((row) => row.classList.remove('ws-row-glow'));
      if (shifted) { elW.style.transform = ''; elW.style.zIndex = ''; }
    }, 3000);
    return true;
  }


  /* ------------------------------- gestures ------------------------------- */

  const pointerTypeOf = (e) => e.pointerType || 'mouse';

  function capturePointer(el, pointerId) {
    try {
      if (el && el.setPointerCapture && pointerId !== undefined && pointerId !== null) el.setPointerCapture(pointerId);
    } catch (err) {
      /* 합성 이벤트·지원하지 않는 환경 무시 */
    }
  }

  function releasePointer(el, pointerId) {
    try {
      if (el && el.releasePointerCapture && el.hasPointerCapture && el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
    } catch (err) {
      /* 무시 */
    }
  }

  function startPan(e, onEmpty) {
    const v = currentView();
    drag = {
      kind: 'pan',
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      startX: e.clientX,
      startY: e.clientY,
      panX: v.panX,
      panY: v.panY,
      moved: false,
      onEmpty: !!onEmpty,
    };
    viewport.classList.add('panning');
    capturePointer(viewport, e.pointerId);
  }

  /* ---- Ctrl/Cmd(또는 Shift)+빈 캔버스 드래그 → 사각형 영역(마키 박스) 선택 ---- */
  let marqueeEl = null;
  let lastMarqueeEndAt = 0;
  function ensureMarqueeEl() {
    if (marqueeEl && marqueeEl.parentElement) return marqueeEl;
    marqueeEl = el('div', 'marquee-box', { id: 'marquee-box', 'aria-hidden': 'true' });
    viewport.appendChild(marqueeEl);
    return marqueeEl;
  }
  function hideMarquee() {
    if (marqueeEl) marqueeEl.style.display = 'none';
  }
  function startMarquee(e) {
    const r = viewport.getBoundingClientRect();
    drag = {
      kind: 'marquee',
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      startClientX: e.clientX,
      startClientY: e.clientY,
      viewportLeft: r.left,
      viewportTop: r.top,
      moved: false,
    };
    capturePointer(viewport, e.pointerId);
    viewport.classList.add('marquee-selecting');
  }
  function selectInMarqueeRect(wr) {
    const s = state();
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    selection.widgets.clear();
    for (const n of Object.values(s.canvas.nodes)) {
      if (isHiddenByGroup(n) || !isRenderedNode(s, n)) continue;
      const r = getNodeRect(n.id);
      if (!r) continue;
      if (r.x < wr.x + wr.w && r.x + r.w > wr.x && r.y < wr.y + wr.h && r.y + r.h > wr.y) selection.nodes.add(n.id);
    }
    for (const st of Object.values(s.stickies || {})) {
      if (isStickyHidden(st)) continue;
      const sz = stickySizes.get(st.id) || { w: st.w, h: st.h };
      if (st.x < wr.x + wr.w && st.x + sz.w > wr.x && st.y < wr.y + wr.h && st.y + sz.h > wr.y) selection.stickies.add(st.id);
    }
    for (const r of wsFreeRects()) {
      if (r.x < wr.x + wr.w && r.x + r.w > wr.x && r.y < wr.y + wr.h && r.y + r.h > wr.y) {
        const wkid = r.id && r.id.indexOf('ws:') === 0 ? r.id.slice(3) : null;
        if (wkid) selection.widgets.add(wkid);
      }
    }
    hideEdgeMenu();
    updateSelectionClasses();
    renderEdges();
    renderMinimap();
    renderQuickbar();
  }

  function startNodeDrag(e, nodeEl, opts) {
    const o = opts || {};
    const nodeId = nodeEl.dataset.nodeId;
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    const additive = !!(e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode);
    const ids = selection.nodes.has(nodeId) ? Array.from(selection.nodes) : [nodeId];
    const starts = new Map();
    for (const id of ids) {
      const n = state().canvas.nodes[id];
      if (!n) continue;
      starts.set(id, { x: n.x, y: n.y, locked: !!n.locked });
    }
    // r12: Shift 다중 선택 — 선택된 위젯·포스트잇도 같은 델타로 함께 이동(영구 그룹 아님)
    const widgetStarts = new Map();
    if (selection.widgets.size) {
      const ws0 = workspaceOf(state());
      const defs = wsDefaults(state());
      for (const wid of selection.widgets) {
        const ww = ws0.widgets[wid];
        if (!ww || ww.docked || ww.locked) continue;
        const ee = wsEffectiveWidget(wid, ws0, defs);
        const elW = findWidgetEl(wid);
        widgetStarts.set(wid, { x: ee.x, y: ee.y, w: ee.w, h: elW ? elW.offsetHeight : ww.h, el: elW });
      }
    }
    const stickyStarts = new Map();
    if (selection.stickies.size && !o.singleOnly) {
      for (const sid of selection.stickies) {
        const st = state().stickies[sid];
        if (!st || st.locked) continue;
        if (st.attachedNodeId && starts.has(st.attachedNodeId)) continue;
        if (sid === nodeId) continue;
        stickyStarts.set(sid, { x: st.x, y: st.y });
      }
    }
    drag = {
      kind: 'nodes',
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      startX: e.clientX,
      startY: e.clientY,
      starts,
      widgetStarts,
      stickyStarts,
      deltas: new Map(),
      moved: false,
      primary: nodeId,
      additive,
      clickToggleNodeId: additive && o.toggleOnClick ? nodeId : null,
      clickReduceNodeId: o.reduceOnClick ? nodeId : null,
      lastDx: 0,
      lastDy: 0,
      guides: { vx: [], hy: [] },
    };
    if (quickbarEl) quickbarEl.hidden = true;
  }

  function revertNodeDragVisual(d) {
    if (!d || d.kind !== 'nodes') return;
    hideGuides();
    nodeLayer.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging'));
    for (const [id, st] of d.starts) {
      const nodeEl = nodeLayer.querySelector(`.node[data-node-id="${id}"]`);
      if (nodeEl) {
        nodeEl.style.left = st.x + 'px';
        nodeEl.style.top = st.y + 'px';
      }
    }
    for (const [wid, wst] of d.widgetStarts || new Map()) {
      const elW = wst.el || findWidgetEl(wid);
      if (elW) { elW.style.left = wst.x + 'px'; elW.style.top = wst.y + 'px'; elW.classList.remove('dragging'); }
    }
    for (const [sid, sst] of d.stickyStarts || new Map()) {
      const stEl = stickyLayer && stickyLayer.querySelector(`.sticky[data-sticky-id="${sid}"]`);
      if (stEl) { stEl.style.left = sst.x + 'px'; stEl.style.top = sst.y + 'px'; stEl.classList.remove('dragging'); }
    }
    clearWidgetMarks();
    // 주의: d.deltas 는 지우지 않는다 — 링크 선택 메뉴(showLinkChoice)가 ‘위치만 이동/연결하기’에 쓸 이동량을 읽는다
    clearNodeDropMarks();
    renderStickies();
  }

  /* ---- 14절 드래그 연결 변경 — 간결한 선택 메뉴(연결하기 / 위치만 이동) ---- */
  function hideLinkMenu() {
    if (linkMenuEl && linkMenuEl.parentElement) linkMenuEl.parentElement.removeChild(linkMenuEl);
    linkMenuEl = null;
  }
  function applyLinkChoice(choice) {
    const pend = pendingLinkDrop;
    pendingLinkDrop = null;
    hideLinkMenu();
    if (!pend) return;
    if (choice === 'cancel') {
      render();
      return;
    }
    if (choice === 'move') {
      if (pend.moved.length) store.moveNodes(pend.moved, { checkpoint: true, label: '노드 이동' });
      render();
      return;
    }
    if (choice === 'link') {
      const primaryNode = state().canvas.nodes[pend.primary];
      const targetNode = state().canvas.nodes[pend.targetNodeId];
      const draggedItem = primaryNode && state().items[primaryNode.itemId];
      const targetItem = targetNode && state().items[targetNode.itemId];
      store.beginBatch('연결 변경');
      let res;
      try {
        if (pend.moved.length) store.moveNodes(pend.moved, { checkpoint: false });
        res = store.reparentNodes([pend.primary], pend.targetNodeId, { label: '연결 변경' });
      } finally {
        store.endBatch();
      }
      if (res && res.ok) {
        if (ui && ui.toast) ui.toast(`‘${draggedItem ? draggedItem.title : ''}’을(를) ‘${targetItem ? targetItem.title : ''}’ 아래에 연결했어요.`);
      } else if (res && res.reason && ui && ui.toast) ui.toast(res.reason, 'warn');
      render();
    }
  }
  function showLinkChoice(d, e) {
    hideLinkMenu();
    const targetNode = state().canvas.nodes[d.dropTargetId];
    const targetItem = targetNode && state().items[targetNode.itemId];
    const draggedNode = state().canvas.nodes[d.primary];
    const draggedItem = draggedNode && state().items[draggedNode.itemId];
    if (!targetNode || !targetItem || !draggedNode || !draggedItem) return;
    const oldParents = getParentIds(state(), draggedItem.id).map((id) => state().items[id]).filter(Boolean);
    const moved = [];
    for (const [id, st] of d.starts) {
      const dl = d.deltas.get(id);
      if (!dl || st.locked) continue;
      moved.push({ nodeId: id, x: st.x + dl.dx, y: st.y + dl.dy });
    }
    pendingLinkDrop = { primary: d.primary, targetNodeId: d.dropTargetId, moved };
    const menu = el('div', 'link-choice-menu', { id: 'link-choice-menu', role: 'menu', 'aria-label': '연결 변경' });
    const hint = oldParents.length
      ? `기존 상위 ‘${oldParents[0].title}’에서 ‘${targetItem.title}’ 아래로 프로젝트 소속이 바뀝니다.`
      : `‘${draggedItem.title}’을(를) ‘${targetItem.title}’의 하위 작업으로 연결합니다.`;
    menu.innerHTML = `<div class="lcm-title">‘${escapeHtml(targetItem.title)}’ 위에 놓았어요</div><div class="lcm-hint">${escapeHtml(hint)}</div><div class="lcm-btns"><button type="button" class="lcm-btn lcm-primary" data-link-choice="link" role="menuitem">연결하기</button><button type="button" class="lcm-btn" data-link-choice="move" role="menuitem">위치만 이동</button><button type="button" class="lcm-close" data-link-choice="cancel" aria-label="취소" title="취소 (Esc)">✕</button></div>`;
    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 300;
    const mh = menu.offsetHeight || 100;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    menu.style.left = clamp(e.clientX, 8, vw - mw - 8) + 'px';
    menu.style.top = clamp(e.clientY + 12, 8, vh - mh - 8) + 'px';
    linkMenuEl = menu;
  }

  /* ---- 5차 04절: 독립 작업을 프로젝트·하위 작업에 드롭 → 편입 선택 메뉴(하위 노드 / 내부 체크리스트 / 취소) ---- */
  function showDropGuide(kind, r) {
    const g = ensureDropGuideEl();
    g.className = 'drop-insert-guide is-' + kind;
    g.style.display = 'block';
    g.style.left = Math.round(r.x) + 'px';
    g.style.top = Math.round(r.y) + 'px';
    g.style.width = Math.round(r.w) + 'px';
    g.style.height = Math.round(r.h) + 'px';
  }

  function reorderInfoForDrag(primaryNode, item, wa, today) {
    const s = state();
    const cat = canvasAreaOfItem(s, item.id, today);
    if (!cat || cat === 'projects') return null;
    const colNodes = Object.values(s.canvas.nodes)
      .filter((n) => n.id !== primaryNode.id && s.items[n.itemId] && canvasAreaOfItem(s, n.itemId, today) === cat)
      .sort((a, b) => a.y - b.y);
    let beforeItemId = null;
    let gapY = null;
    for (const n of colNodes) {
      const sz = sizes.get(n.id) || { w: LAYOUT.nodeW, h: 90 };
      if (wa.y < n.y + sz.h / 2) {
        beforeItemId = n.itemId;
        gapY = n.y - 9;
        break;
      }
    }
    if (!beforeItemId && colNodes.length) {
      const last = colNodes[colNodes.length - 1];
      const sz = sizes.get(last.id) || { w: LAYOUT.nodeW, h: 90 };
      gapY = last.y + sz.h + 9;
    }
    if (gapY == null) gapY = primaryNode.y;
    return { cat, beforeItemId, gapY };
  }

  function hideIncorporateMenu() {
    if (incorporateMenuEl && incorporateMenuEl.parentElement) incorporateMenuEl.parentElement.removeChild(incorporateMenuEl);
    incorporateMenuEl = null;
  }

  function showIncorporateMenu(d, e) {
    hideIncorporateMenu();
    const targetNode = state().canvas.nodes[d.dropTargetId];
    const targetItem = targetNode && state().items[targetNode.itemId];
    const draggedNode = state().canvas.nodes[d.primary];
    const draggedItem = draggedNode && state().items[draggedNode.itemId];
    if (!targetNode || !targetItem || !draggedNode || !draggedItem) return;
    pendingIncorporate = { primary: d.primary, targetNodeId: d.dropTargetId };
    const menu = el('div', 'incorporate-menu link-choice-menu', { id: 'incorporate-menu', role: 'menu', 'aria-label': '프로젝트 편입' });
    menu.innerHTML = `<div class="lcm-title">‘${escapeHtml(targetItem.title)}’에 편입할까요?</div><div class="lcm-hint">‘${escapeHtml(draggedItem.title)}’을(를) 어떤 방식으로 넣을지 선택하세요.</div><div class="lcm-btns"><button type="button" class="lcm-btn lcm-primary" data-incorporate-choice="child" role="menuitem">하위 노드로 연결</button><button type="button" class="lcm-btn" data-incorporate-choice="checklist" role="menuitem">내부 체크리스트로 추가</button><button type="button" class="lcm-close" data-incorporate-choice="cancel" aria-label="취소" title="취소 (Esc)">✕</button></div>`;
    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 320;
    const mh = menu.offsetHeight || 110;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    menu.style.left = clamp(e.clientX, 8, vw - mw - 8) + 'px';
    menu.style.top = clamp(e.clientY + 12, 8, vh - mh - 8) + 'px';
    incorporateMenuEl = menu;
  }

  function applyIncorporateChoice(choice) {
    const pend = pendingIncorporate;
    pendingIncorporate = null;
    hideIncorporateMenu();
    if (!pend) return;
    if (choice === 'cancel') {
      render();
      return;
    }
    const node = state().canvas.nodes[pend.primary];
    const targetNode = state().canvas.nodes[pend.targetNodeId];
    const item = node && state().items[node.itemId];
    const tItem = targetNode && state().items[targetNode.itemId];
    if (!node || !targetNode || !item || !tItem) return;
    const opts = { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) };
    if (choice === 'child') {
      store.beginBatch('프로젝트 하위 노드로 연결');
      let res;
      try {
        res = store.reparentNodes([pend.primary], pend.targetNodeId, { label: '프로젝트 하위 노드로 연결' });
        if (res && res.ok) store.reflowArea('projects', opts);
      } finally {
        store.endBatch();
      }
      if (res && res.ok) {
        if (ui && ui.toast) ui.toast(`‘${item.title}’을(를) ‘${tItem.title}’의 하위 노드로 연결했어요 · 같은 작업 데이터를 유지합니다`);
      } else if (res && res.reason && ui && ui.toast) ui.toast(res.reason, 'warn');
      render();
      scheduleIndependentReflow();
      return;
    }
    if (choice === 'checklist') {
      const res = store.nodeToChecklist(pend.primary, tItem.id);
      if (res && res.ok) {
        store.reflowArea('projects', opts);
        selection.nodes.clear();
        render();
        scheduleIndependentReflow();
        if (ui && ui.toast) ui.toast(`‘${item.title}’을(를) ‘${tItem.title}’ 내부 체크리스트로 추가했어요 · 같은 작업 ID 유지`);
      } else {
        render();
        if (ui && ui.toast) ui.toast((res && res.reason) || '변환하지 못했어요', 'warn');
      }
    }
  }

  /** 5차 04절: 프로젝트 소속 작업을 하단 독립 작업 영역으로 드롭 → 소속 해제(하위 관계 보존) + 날짜 변경 제안 */
  function proposeDetachToArea(node, item, targetArea) {
    const kids = getChildrenIds(state(), item.id);
    // 소속 해제와 날짜 변경을 하나의 Undo 단계로 묶는다 (preAction 이 같은 배치 안에서 실행)
    const detachNow = () => { store.detachItems([item.id]); };
    const msg = kids.length
      ? `‘${item.title}’에는 하위 작업 ${kids.length}개가 있어요. 소속을 해제하면 이 작업과 하위 작업이 함께 독립 작업으로 분리됩니다(하위 관계는 그대로 유지).`
      : `‘${item.title}’의 프로젝트 소속을 해제하고 독립 작업으로 옮길까요?`;
    const proceed = () => proposeAreaMove(item.id, targetArea, detachNow);
    if (ui && ui.confirm) {
      ui.confirm({ title: '프로젝트 소속을 해제할까요?', message: msg, confirmLabel: '소속 해제', onConfirm: proceed });
    } else proceed();
  }

  function clearNodeDropMarks() {
    nodeLayer.querySelectorAll('.project-drop-target').forEach((n) => n.classList.remove('project-drop-target'));
    nodeLayer.querySelectorAll('.link-target').forEach((n) => n.classList.remove('link-target'));
    nodeLayer.querySelectorAll('.is-link-candidate').forEach((n) => n.classList.remove('is-link-candidate'));
    nodeLayer.querySelectorAll('.incorporate-target').forEach((n) => n.classList.remove('incorporate-target'));
    stickyLayer.querySelectorAll('.sticky.sticky-drop-target').forEach((n) => n.classList.remove('sticky-drop-target'));
    clearWidgetMarks();
  }

  /* ---- 22-1 스냅 및 정렬 가이드 (드래그 중에만 표시) ---- */
  function ensureGuidesEl() {
    if (guidesEl || !viewport) return guidesEl;
    let g = viewport.querySelector('#snap-guides');
    if (!g) {
      g = el('div', 'snap-guides', { id: 'snap-guides', 'aria-hidden': 'true' });
      g.innerHTML = '<i class="sg-v"></i><i class="sg-v sg-v2"></i><i class="sg-h"></i><i class="sg-h sg-h2"></i>';
      viewport.appendChild(g);
    }
    guidesEl = g;
    return g;
  }
  function hideGuides() {
    if (guidesEl) guidesEl.classList.remove('is-on');
  }
  function showGuides(vx, hy) {
    showGuidesRich(vx, hy);
  }
  function computeSnapForDrag(dragObj, dxs, dys) {
    // r12: 노드·위젯·포스트잇 어느 것이든 전체 선택 범위(바운딩 박스) 기준 마그네틱 스냅
    return computeDragSnapGeneric(dragObj, dxs, dys);
  }

  /* ------------------------ pinch zoom + two-finger pan ------------------- */

  function pointerPair() {
    const arr = Array.from(pointers.entries()).filter(([,p]) => p.type === 'touch');
    if (arr.length < 2) return null;
    const a = arr[0][1];
    const b = arr[1][1];
    return {
      dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  }

  function startPinch() {
    const pair = pointerPair();
    if (!pair) return;
    const v = currentView();
    pinch = {
      base: { zoom: v.zoom, panX: v.panX, panY: v.panY },
      startDist: pair.dist,
      startMid: pair.mid,
    };
    viewport.classList.add('pinching');
  }

  function updatePinch() {
    const pair = pointerPair();
    if (!pinch || !pair) return;
    const r = viewport.getBoundingClientRect();
    const next = computePinchView(pinch.base, pinch.startMid, pinch.startDist, pair.mid, pair.dist, { left: r.left, top: r.top }, { zoomMin: ZOOM_MIN, zoomMax: ZOOM_MAX });
    const v = currentView();
    v.zoom = next.zoom;
    v.panX = next.panX;
    v.panY = next.panY;
    applyViewTransform();
    renderEdges();
    renderMinimap();
  }

  function endPinch(persist) {
    if (!pinch) return;
    pinch = null;
    viewport.classList.remove('pinching');
    if (persist) {
      const v = currentView();
      store.setView({ zoom: v.zoom, panX: v.panX, panY: v.panY });
    }
    if (pointers.size > 0) ignoreUntilPointersClear = true;
  }

  function hasActiveItemGesture() {
    if (drag && drag.kind === 'nodes' && drag.moved) return true;
    if (drag && drag.kind === 'connect') return true;
    if (stickyDrag || stickyResize || stickyItemDrag || areaDrag) return true;
    return false;
  }

  /* 중단된 드래그·핀치·임시 요소를 모두 깨끗하게 정리한다(blur·pagehide·캡처 소실 시). */
  function cancelAllPointerGestures() {
    pointers.clear();
    if (pinch) endPinch(false);
    ignoreUntilPointersClear = false;
    if (areaDrag) { areaDrag = null; render(); }
    if (subDrag) cancelSubtaskDrag();
    if (stickyDrag) { stickyDrag = null; clearStickyAttachMarks(); renderStickies(); }
    if (stickyResize) { stickyResize = null; viewport.classList.remove('sticky-resizing'); renderStickies(); }
    if (stickyItemDrag) cancelStickyItemDrag();
    if (wsDrag) {
      const dW = wsDrag;
      wsDrag = null;
      if (dW.ghostEl && dW.ghostEl.parentElement) dW.ghostEl.parentElement.removeChild(dW.ghostEl);
      if (dW.el) dW.el.classList.remove('ws-undock-source');
      hideDockPreview();
    }
    if (wsResize) { wsResize = null; }
    if (wsItemDrag) { const dI = wsItemDrag; wsItemDrag = null; cleanupWsItemDrag(); void dI; }
    if (wsDockResize) wsDockResize = null;
    if (wsSepDrag) wsSepDrag = null;
    if (drag) {
      const d = drag;
      drag = null;
      if (d.kind === 'nodes') {
        revertNodeDragVisual(d);
        hideDropGuide();
        clearNodeDropMarks();
        renderEdges();
        renderGroups();
        renderMinimap();
        renderQuickbar();
      } else if (d.kind === 'pan') {
        const v = currentView();
        store.setView({ panX: v.panX, panY: v.panY });
      } else if (d.kind === 'connect') {
        cancelConnect(null);
      } else if (d.kind === 'marquee') {
        hideMarquee();
      }
      viewport.classList.remove('panning', 'connecting', 'marquee-selecting');
    }
    if (connecting) cancelConnect(null);
    if (nodeLayer) nodeLayer.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging'));
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      document.querySelectorAll('.sub-drag-ghost').forEach((g) => g.remove());
      document.querySelectorAll('.link-choice-menu').forEach((m) => m.remove());
    }
    hideGuides();
    hideDropGuide();
    clearNodeDropMarks();
    clearSubtaskDropMarks();
    viewport.classList.remove('subtask-dragging', 'checklist-drop-canvas');
    pendingLinkDrop = null;
    pendingIncorporate = null;
    hideLinkMenu();
    hideIncorporateMenu();
  }

  function cancelSingleGestureForPinch() {
    if (wsResize) { wsResize = null; }
    if (wsItemDrag) { const dI2 = wsItemDrag; wsItemDrag = null; cleanupWsItemDrag(dI2); }
    if (wsDrag) { const dW = wsDrag; wsDrag = null; if (dW.ghostEl && dW.ghostEl.parentElement) dW.ghostEl.parentElement.removeChild(dW.ghostEl); if (dW.el) dW.el.classList.remove('ws-undock-source'); hideDockPreview(); }
    if (wsDockResize) wsDockResize = null;
    if (wsSepDrag) wsSepDrag = null;
    if (areaDrag) { areaDrag = null; render(); }
    if (subDrag) cancelSubtaskDrag();
    if (stickyDrag) { stickyDrag = null; clearStickyAttachMarks(); renderStickies(); }
    if (stickyResize) { stickyResize = null; viewport.classList.remove('sticky-resizing'); renderStickies(); }
    if (stickyItemDrag) cancelStickyItemDrag();
    if (drag) {
      const d = drag;
      drag = null;
      if (d.kind === 'nodes') {
        revertNodeDragVisual(d);
        renderEdges();
        renderGroups();
        renderMinimap();
      } else if (d.kind === 'pan') {
        const v = currentView();
        store.setView({ panX: v.panX, panY: v.panY });
      } else if (d.kind === 'connect') {
        cancelConnect(null);
      } else if (d.kind === 'marquee') {
        hideMarquee();
      }
      viewport.classList.remove('panning', 'connecting', 'marquee-selecting');
    }
    if (connecting) cancelConnect(null);
  }

  function onPointerDown(e) {
    if (e.button === 2) return;
    // r46: 뷰포트 안으로 옮긴 선택 도구 필(버튼·스크롤) 위의 포인터는 캔버스 팬·선택에 쓰지 않는다
    if (e.target && e.target.closest && e.target.closest('#selection-bar')) return;
    const ptype = pointerTypeOf(e);
    // A checklist drag owns its pointer until release; a second finger must not start a pinch.
    if (subDrag) {
      if (e.isTrusted && e.isPrimary && e.pointerId !== subDrag.pointerId) {
        cancelSubtaskDrag(); // recovery if Safari lost the previous touch's release
        pointers.clear();
      } else {
        if (e.cancelable) e.preventDefault();
        return;
      }
    }
    // A new physical primary touch means there is no previous active touch of that type.
    if (ptype === 'touch' && e.isTrusted && e.isPrimary && !pointers.has(e.pointerId) &&
        Array.from(pointers.values()).some(p => p.type === 'touch')) {
      cancelSingleGestureForPinch();
      if (pinch) endPinch(false);
      pointers.clear();
      ignoreUntilPointersClear = false;
    }
    // 진행 중인 노드·메모 드래그 중 두 번째 손가락은 핀치 줌으로 전환하지 않고 무시한다(드래그 도중 줌 이탈 방지).
    if (ptype === 'touch' && hasActiveItemGesture() && !(drag && drag.pointerId === e.pointerId)) {
      if (e.cancelable) e.preventDefault();
      return;
    }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: ptype });
    // 두 번째 손가락 → 핀치 줌 + 두 손가락 팬 (진행 중이던 단일 포인터 제스처는 정리)
    if (pointers.size === 2 && pointerPair()) {
      e.preventDefault();
      cancelSingleGestureForPinch();
      ignoreUntilPointersClear = false;
      startPinch();
      return;
    }
    if (pointers.size > 2 || pinch) return;

    // 20절 Space+드래그 → 노드 위에서도 캔버스 이동
    if (spaceHeld.value && !(e.target && e.target.closest && e.target.closest('#node-quickbar, .zoom-controls, .minimap, #edge-menu'))) {
      e.preventDefault();
      if (!e.shiftKey) clearSelection();
      startPan(e, true);
      return;
    }

    const target = e.target;
    stickyPointerDownInside = !!(target && target.closest && target.closest('.sticky'));
    if (!stickyPointerDownInside && stickyEdit) commitPendingStickyEdits();

    // 4차: 캔버스 영역 헤더 드래그(소속 노드 일괄 이동)·영역별 + 추가 폼 — 일반 노드/백그라운드 처리보다 먼저
    if (target.closest('.area-add-form')) return;
    const areaHeadEl = target.closest('.canvas-area-head');
    if (areaHeadEl) {
      if (isInteractive(target)) return; // 버튼은 areaLayer click 핸들러에서 처리
      e.preventDefault();
      e.stopPropagation();
      startAreaDrag(e, areaHeadEl);
      return;
    }

    // r12: 위젯 리사이즈 핸들(자유 위젯 좌우·하단·모서리)
    const wsRzEl = target.closest('.ws-resize-handle, .ws-resize-corner');
    if (wsRzEl) {
      const wEl0 = wsRzEl.closest('.ws-widget');
      if (wEl0) { e.preventDefault(); e.stopPropagation(); startWidgetResize(e, wEl0, wsRzEl.dataset.wsResize || 'se'); return; }
    }
    // r12: 도킹 패널 사이 드래그 구분선
    const wsSepEl = target.closest('.ws-dock-sep');
    if (wsSepEl) {
      e.preventDefault(); e.stopPropagation(); startDockSepDrag(e, wsSepEl); return;
    }
    // r12/r31: 위젯 내부 작업 행 드래그 — ⠿ 핸들뿐 아니라 행 자체·제목 글씨를 잡고 끌어도 캔버스로 꺼낼 수 있다.
    //          단 완료 체크·상세 편집(✎)·삭제(🗑) 등 버튼/입력/동작 요소는 제외. 6px 임계값 전 일반 클릭(제목 클릭=완료 토글·더블클릭=편집)은 그대로.
    const wsGripEl = target.closest('.ws-item-grip');
    const wsRowEl = target.closest('.ws-item');
    if (wsRowEl) {
      const wEl0 = wsRowEl.closest('.ws-widget');
      if (wEl0 && wEl0.dataset.widgetId && wsRowEl.dataset.wsItem) {
        const titleEl = !wsGripEl ? target.closest('.ws-item-title') : null;
        const blocked = !wsGripEl && !titleEl && target.closest('.ws-check, button, input, textarea, select, [data-ws-act], .ws-prev-toggle, .ws-quick-add');
        if (!blocked) {
          if (wsGripEl) {
            e.preventDefault(); e.stopPropagation();
            wsClickSuppressUntil = Date.now() + 250;
          } else {
            e.stopPropagation(); // click/dblclick 은 그대로 (제목 클릭 = 완료 토글 · 더블클릭 = 상세 편집)
          }
          startWsItemDrag(e, wEl0.dataset.widgetId, wsRowEl.dataset.wsItem, wsGripEl || wsRowEl.querySelector('.ws-item-grip') || wsRowEl, { deferCapture: !wsGripEl });
          return;
        }
      }
    }
    // r12: 위젯 — 제목 영역 드래그 = 위젯 전체 이동/도킹, 본문 클릭은 선택 유지
    const wsEl0 = target.closest('.ws-widget');
    if (wsEl0) {
      const wId0 = wsEl0.dataset.widgetId;
      // r51: 집중 도구 탭(타이머|스톱워치)·스톱워치 컨트롤도 위젯 드래그/선택/리사이즈로 새지 않고 timewidgets 클릭 핸들러가 받도록 여기서 멈춘다
      if (target.closest('[data-tw-act="edit-timer"], [data-tw-act="toggle"], [data-tw-act="reset"], [data-tw-act="tab"], .tw-tabs, .tw-tab, .tw-time-input')) { e.stopPropagation(); return; }
      if (target.closest('input, textarea, select, form')) return;
      if (target.closest('[data-ws-act], .ws-item-title, .ws-check, .ws-prev-toggle, .ws-quick-add')) {
        if ((e.shiftKey || multiSelectMode) && !target.closest('input')) {
          e.preventDefault(); e.stopPropagation();
          if (!selection.widgets.has(wId0)) selectWidget(wId0, true);
          else { selection.widgets.delete(wId0); updateSelectionClasses(); }
        }
        return; // 버튼은 click 핸들러에서 처리
      }
      const headEl = target.closest('.ws-w-head');
      if (!headEl) {
        // r20: 간단히(미니) 모드에서는 헤더가 숨겨지므로 숫자 영역을 잡고 끌면 위젯을 이동(이동 없는 클릭은 미니 모드 토글)
        // r48: 플로팅 링이 켜진 미니 위젯은 숫자 영역이 가려지므로(pointer-events none) 위젯 몸체를 클릭해도 미니를 풀어
        //      캔버스 위 제자리에서 전체 카드로 펼친다 — 홈으로 돌아가지 않는다
        const focusHostMini = wId0 === 'focus' && (wsEl0.classList.contains('is-mini') || !!wsEl0.querySelector('.tw-focus.is-mini'));
        const miniFocus = !!target.closest('.tw-focus') && focusHostMini;
        if (focusHostMini) {
          e.stopPropagation();
          const additiveM = !!(e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode);
          if (!additiveM) {
            if (!selection.widgets.has(wId0) || selection.nodes.size || selection.stickies.size || selection.widgets.size > 1) selectWidget(wId0, false);
          } else if (!selection.widgets.has(wId0)) selectWidget(wId0, true);
          startWidgetDrag(e, wId0, wsEl0, { deferCapture: true, fromMiniClick: true, hostMiniClick: !miniFocus });
          return;
        }
        // r55: 집중 도구(focus) 위젯은 카드 본체의 버튼이 아닌 표면(링 둘레·빈 여백·탭 바깥 여백 등)을 잡고 끌어 이동한다.
        //      포인터 캡처를 5px 이상 움직일 때까지 미뤄, 이동 없는 클릭은 그대로 click(탭·버튼·미니 토글)으로 흐른다.
        if (wId0 === 'focus') {
          e.stopPropagation();
          const additiveF = !!(e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode);
          if (!additiveF) {
            if (!selection.widgets.has(wId0) || selection.nodes.size || selection.stickies.size || selection.widgets.size > 1) selectWidget(wId0, false);
          } else if (!selection.widgets.has(wId0)) selectWidget(wId0, true);
          startWidgetDrag(e, wId0, wsEl0, { deferCapture: true, focusBodyClick: true, focusMiniClick: !!target.closest('[data-tw-act="mini-toggle"]') });
          return;
        }
        e.stopPropagation(); return;
      }
      e.preventDefault();
      e.stopPropagation();
      const additive0 = !!(e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode);
      if (additive0) {
        if (!selection.widgets.has(wId0)) {
          selectWidget(wId0, true);
          startWidgetDrag(e, wId0, wsEl0);
        } else {
          startWidgetDrag(e, wId0, wsEl0);
          if (wsDrag) wsDrag.toggleOnClick = wId0;
        }
      } else {
        if (!selection.widgets.has(wId0) || selection.nodes.size || selection.stickies.size || selection.widgets.size > 1) selectWidget(wId0, false);
        else { selection.edges.clear(); updateSelectionClasses(); }
        startWidgetDrag(e, wId0, wsEl0);
      }
      return;
    }

    // 포스트잇 리사이즈 핸들(8방향) — 노드 이동·패닝보다 먼저 처리
    if (target.closest('.sticky-resize')) {
      e.preventDefault();
      e.stopPropagation();
      startStickyResize(e, target.closest('.sticky-resize'));
      return;
    }
    // 포스트잇 체크리스트 항목 드래그 핸들 — 순서 변경 · 작업 노드/프로젝트 체크리스트로 꺼내기
    if (target.closest('.sticky-item-grip')) {
      e.preventDefault();
      e.stopPropagation();
      startStickyItemDrag(e, target.closest('.sticky-item-grip'));
      return;
    }
    // 포스트잇 본체 — 선택 · 자유 이동 · 부착
    const stickyEl = target.closest('.sticky');
    if (stickyEl) {
      if (target.closest('input, textarea, select')) return; // 입력 커서·선택은 브라우저 기본 동작
      if (isInteractive(target)) return; // 버튼은 click 핸들러에서
      if (stickyEl.dataset.stickyId) {
        if (stickyEdit) commitPendingStickyEdits();
        e.stopPropagation();
        const sid0 = stickyEl.dataset.stickyId;
        const additiveS = e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode;
        if (additiveS && selection.stickies.has(sid0)) {
          startStickyDrag(e, stickyEl, { toggleOnClick: true });
        } else {
          selectSticky(sid0, additiveS);
          startStickyDrag(e, stickyEl);
        }
      }
      return;
    }

    // P3: 하위 작업 행 드래그 핸들 → 같은 노드 안 순서 변경 / 다른 노드로 이동
    if (target.closest('.sub-drag-handle')) {
      e.preventDefault();
      e.stopPropagation();
      startSubtaskDrag(e, target.closest('.sub-drag-handle'));
      return;
    }

    // 툴바/오버레이 등은 canvas 밖
    const portEl = target.closest('.port-out, .port-in, .port-top, .port-bottom');
    if (portEl && portEl.closest('.node')) {
      e.preventDefault();
      e.stopPropagation();
      beginConnect(e, portEl.closest('.node').dataset.nodeId, portEl.dataset.port || 'right');
      return;
    }
    if (target.closest('#edge-menu')) return;
    if (target.closest('#node-quickbar')) return;
    if (target.closest('.zoom-controls, .minimap, .canvas-legend, .canvas-empty, .connect-guide, #snap-guides')) return;
    if (target.closest('.node')) {
      const nodeEl = target.closest('.node');
      onNodePointerDown(e, nodeEl);
      return;
    }
    const edgeG = target.closest('.edge');
    if (edgeG) {
      e.stopPropagation();
      selectEdge(edgeG.dataset.edgeId);
      return;
    }
    if (target.closest('.group-box')) return;
    // 빈 캔버스 + Ctrl/Cmd(또는 Shift · 다중 선택 모드) 드래그 → 사각형 박스 선택 (브라우저 기본 선택·컨텍스트 메뉴 차단)
    if (e.ctrlKey || e.metaKey || e.shiftKey || multiSelectMode) {
      e.preventDefault();
      hideContextMenu();
      startMarquee(e);
      return;
    }
    // 빈 캔버스 → 팬
    if (spaceHeld.value || e.button === 1) {
      e.preventDefault();
      startPan(e, true);
      return;
    }
    // 일반 배경 클릭: 팬 + 선택 해제
    if (!e.shiftKey) clearSelection();
    startPan(e, true);
  }

  function isInteractive(target) {
    return !!target.closest('button, input, textarea, select, [contenteditable="true"]');
  }

  function onNodePointerDown(e, nodeEl) {
    const nodeId = nodeEl.dataset.nodeId;
    const target = e.target;
    const action = target.closest('[data-action]');
    const actionName = action ? action.dataset.action : null;

    if (actionName === 'title' && editing && editing.nodeId === nodeId && editing.kind === 'title') return;
    if (isInteractive(target) && actionName !== 'title') return; // 그 밖의 버튼 클릭은 click 핸들러에서 처리
    // r32: 제목 글씨도 Shift/Ctrl 다중 선택에 참여한다(제목은 버튼이지만 드래그 핸들이기도 함)

    // 제목 더블클릭 → 편집


    if (e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode) {
      e.stopPropagation();
      if (!selection.nodes.has(nodeId)) {
        selectNode(nodeId, true);
        startNodeDrag(e, nodeEl);
      } else {
        // 이미 선택된 요소를 Shift+드래그 → 선택된 요소 함께 이동 / 이동 없이 놓으면 선택 해제
        startNodeDrag(e, nodeEl, { toggleOnClick: true });
      }
      return;
    }
    e.stopPropagation();
    if (!selection.nodes.has(nodeId)) selectNode(nodeId, false);
    else {
      selection.edges.clear();
      hideEdgeMenu();
      updateSelectionClasses();
    }
    const otherSelected = selection.nodes.size + selection.stickies.size + selection.widgets.size > 1;
    startNodeDrag(e, nodeEl, { reduceOnClick: selection.nodes.has(nodeId) && otherSelected });
  }

  function cancelConnect(reason) {
    const wasConnecting = !!connecting;
    connecting = null;
    if (drag && drag.kind === 'connect') drag = null;
    tempLayer.innerHTML = '';
    nodeLayer.querySelectorAll('.node.connect-target').forEach((n) => n.classList.remove('connect-target'));
    nodeLayer.querySelectorAll('.node.connect-source').forEach((n) => n.classList.remove('connect-source'));
    if (connectGuide) connectGuide.hidden = true;
    viewport.classList.remove('connecting');
    if (wasConnecting && reason && reason !== 'esc' && ui && ui.toast) {
      if (reason === 'same-node') ui.toast('시작 노드를 다시 눌러 연결을 취소했어요.');
      else if (reason === 'button') ui.toast('연결을 취소했어요.');
    }
    return wasConnecting;
  }

  function beginConnect(e, nodeId, port) {
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    const r = nodeElRect(nodeId);
    const fromPort = port === 'left' || port === 'top' || port === 'bottom' ? port : 'right';
    let x1 = r.x + r.w, y1 = r.y + r.h / 2;
    if (fromPort === 'left') { x1 = r.x; y1 = r.y + r.h / 2; }
    else if (fromPort === 'top') { x1 = r.x + r.w / 2; y1 = r.y; }
    else if (fromPort === 'bottom') { x1 = r.x + r.w / 2; y1 = r.y + r.h; }
    const type = state().canvas.connectModeVersion ? (state().canvas.connectType || 'auto') : 'auto';
    connecting = {
      fromNodeId: nodeId,
      fromItemId: node.itemId,
      fromPort,
      type,
      x1,
      y1,
      x2: x1,
      y2: y1,
    };
    drag = { kind: 'connect', pointerId: e.pointerId, pointerType: pointerTypeOf(e) };
    capturePointer(viewport, e.pointerId);
    renderTempEdge();
    viewport.classList.add('connecting');
    // P1 연결 UX: 시작 노드 하이라이트 + 안내 상태바(취소 버튼)
    nodeLayer.querySelectorAll('.node.connect-target').forEach((n) => n.classList.remove('connect-target'));
    nodeLayer.querySelectorAll('.node.connect-source').forEach((n) => n.classList.remove('connect-source'));
    const srcEl = nodeLayer.querySelector(`.node[data-node-id="${nodeId}"]`);
    if (srcEl) srcEl.classList.add('connect-source');
    if (connectGuide) {
      connectGuide.hidden = false;
      if (connectGuideText) {
        connectGuideText.textContent = `연결 중 · ${EDGE_TYPES[type] || '자동(프로젝트는 하위 작업)'} — 대상 노드 위에 놓아 연결하세요. Esc · 취소 버튼 · 시작 노드 재클릭으로 취소`;
      }
    }
  }

  function nodeElRect(nodeId) {
    return getNodeRect(nodeId) || { x: 0, y: 0, w: 300, h: 130 };
  }

  function independentProjectTarget(d, e, includeOverlap = true) {
    const st = state(), n = st.canvas.nodes[d.primary], it = n && st.items[n.itemId];
    if (!it || it.type !== 'task' || isProjectOwnedItem(st,it.id) || d.starts.size !== 1 || n.locked) return null;
    const pt = screenToWorld(e.clientX,e.clientY);
    if (areaAtWorldPoint(pt.x,pt.y)) return null;
    const deltaX = (e.clientX-d.startX)/currentView().zoom, deltaY = (e.clientY-d.startY)/currentView().zoom;
    const sz = sizes.get(n.id) || {w:LAYOUT.nodeW,h:56};
    const rect = {x:n.x+deltaX,y:n.y+deltaY,w:sz.w,h:sz.h};
    const candidates = Object.values(st.canvas.nodes).filter(t => t.id !== n.id && !isHiddenByGroup(t) &&
      isProjectOwnedItem(st,t.itemId) && st.items[t.itemId]?.type === 'task' &&
      canAddEdge(st,t.itemId,it.id,'parent_child').ok)
      .map(t => ({node:t,item:st.items[t.itemId],rect:getNodeRect(t.id),el:nodeLayer.querySelector('.node[data-node-id="'+t.id+'"]')}))
      .filter(t => t.el && t.rect);
    return chooseProjectDropTarget(pt,includeOverlap?rect:null,candidates);
  }

  function onPointerMove(e) {
    lastPointer = { x: e.clientX, y: e.clientY };
    if (pointers.has(e.pointerId)) {
      const p = pointers.get(e.pointerId);
      p.x = e.clientX;
      p.y = e.clientY;
    }
    if (pinch) {
      if (pointers.size >= 2) updatePinch();
      return;
    }
    if (ignoreUntilPointersClear) return;
    if (wsResize) {
      if (e.pointerId === wsResize.pointerId) updateWidgetResize(e);
      return;
    }
    if (wsItemDrag) {
      if (e.pointerId === wsItemDrag.pointerId) updateWsItemDrag(e);
      return;
    }
    if (wsDrag) {
      if (e.pointerId === wsDrag.pointerId) updateWidgetDrag(e);
      return;
    }
    if (wsDockResize) {
      if (e.pointerId === wsDockResize.pointerId) updateDockResize(e);
      return;
    }
    if (wsSepDrag) {
      if (e.pointerId === wsSepDrag.pointerId) updateDockSepDrag(e);
      return;
    }
    if (stickyResize) {
      if (e.pointerId === stickyResize.pointerId) updateStickyResize(e);
      return;
    }
    if (stickyItemDrag) {
      if (e.pointerId === stickyItemDrag.pointerId) updateStickyItemDrag(e);
      return;
    }
    if (stickyDrag) {
      if (e.pointerId === stickyDrag.pointerId) updateStickyDrag(e);
      return;
    }
    if (subDrag) {
      if (e.pointerId === subDrag.pointerId) updateSubtaskDrag(e);
      return;
    }
    if (areaDrag) {
      if (e.pointerId === areaDrag.pointerId) updateAreaDrag(e);
      return;
    }
    if (!drag) return;
    if (drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    if (drag.kind === 'marquee') {
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      const x1 = Math.min(drag.startClientX, e.clientX), y1 = Math.min(drag.startClientY, e.clientY);
      const x2 = Math.max(drag.startClientX, e.clientX), y2 = Math.max(drag.startClientY, e.clientY);
      const box = ensureMarqueeEl();
      box.style.display = 'block';
      box.style.left = (x1 - drag.viewportLeft) + 'px';
      box.style.top = (y1 - drag.viewportTop) + 'px';
      box.style.width = Math.max(0, x2 - x1) + 'px';
      box.style.height = Math.max(0, y2 - y1) + 'px';
      const v = currentView();
      const wr = { x: (x1 - drag.viewportLeft - v.panX) / v.zoom, y: (y1 - drag.viewportTop - v.panY) / v.zoom, w: (x2 - x1) / v.zoom, h: (y2 - y1) / v.zoom };
      selectInMarqueeRect(wr);
      return;
    }
    if (drag.kind === 'pan') {
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      const v = currentView();
      v.panX = drag.panX + dx;
      v.panY = drag.panY + dy;
      applyViewTransform();
      renderEdges();
      renderMinimap();
      return;
    }
    if (drag.kind === 'nodes') {
      const v = currentView();
      const rawDx = (e.clientX - drag.startX) / v.zoom;
      const rawDy = (e.clientY - drag.startY) / v.zoom;
      if (!drag.moved && Math.hypot(rawDx, rawDy) * v.zoom < 4) return;
      if (!drag.moved) capturePointer(viewport, drag.pointerId); // 실제로 이동이 시작될 때만 캡처(클릭·더블클릭 표적 유지)
      drag.moved = true;
      const sNow = state();
      const todayNow = store.today();
      const primaryNode = sNow.canvas.nodes[drag.primary];
      const primaryItem = primaryNode && sNow.items[primaryNode.itemId];
      const primaryArea = primaryItem ? canvasAreaOfItem(sNow, primaryItem.id, todayNow) : null;
      const primaryIndependent = !!primaryItem && primaryArea !== 'projects' && primaryItem.type !== 'note';
      // r12: 노드·위젯·포스트잇 공통 마그네틱 스냅(바운딩 박스 기준 · 화면 10px 감지)
      let dxs, dys;
      if (primaryIndependent && drag.starts.size === 1 && !(drag.widgetStarts && drag.widgetStarts.size)) {
        dxs = Math.round(rawDx);
        dys = Math.round(rawDy);
        drag.guides = { vx: [], hy: [] };
        hideGuides();
      } else {
        const snapped = computeSnapForDrag(drag, rawDx, rawDy);
        dxs = Math.round(snapped.dx);
        dys = Math.round(snapped.dy);
        drag.guides = { vx: snapped.vx, hy: snapped.hy };
        showGuides(snapped.vx, snapped.hy);
      }
      drag.lastDx = dxs;
      drag.lastDy = dys;
      drag.deltas.clear();
      for (const [id, st] of drag.starts) {
        if (st.locked) continue;
        drag.deltas.set(id, { dx: dxs, dy: dys });
        const nodeEl = nodeLayer.querySelector(`.node[data-node-id="${id}"]`);
        if (nodeEl) {
          nodeEl.style.left = st.x + dxs + 'px';
          nodeEl.style.top = st.y + dys + 'px';
          nodeEl.classList.add('dragging');
        }
        // 부착된 메모도 같은 델타로 지연 없이 미리보기 이동(놓을 때 store 가 최종 반영)
        for (const stk of Object.values(sNow.stickies || {})) {
          if (stk.attachedNodeId !== id) continue;
          const stEl = stickyLayer.querySelector(`.sticky[data-sticky-id="${stk.id}"]`);
          if (stEl) {
            stEl.style.left = stk.x + dxs + 'px';
            stEl.style.top = stk.y + dys + 'px';
          }
        }
      }
      // 함께 선택된 위젯·포스트잇도 같은 델타로 미리보기 이동
      for (const [wid, wst] of drag.widgetStarts || new Map()) {
        const elW = wst.el || findWidgetEl(wid);
        if (elW) { elW.style.left = wst.x + dxs + 'px'; elW.style.top = wst.y + dys + 'px'; elW.classList.add('dragging'); }
      }
      for (const [sid, sst] of drag.stickyStarts || new Map()) {
        const stEl = stickyLayer && stickyLayer.querySelector(`.sticky[data-sticky-id="${sid}"]`);
        if (stEl) { stEl.style.left = sst.x + dxs + 'px'; stEl.style.top = sst.y + dys + 'px'; stEl.classList.add('dragging'); }
      }
      // 드롭 대상 안내: 메모(변환) / 프로젝트 편입 / 같은 영역 순서 변경 / 다른 영역 날짜 변경 / 소속 해제 / 연결 변경
      clearNodeDropMarks();
      hideDropGuide();
      drag.dropKind = null;
      drag.dropTargetId = null;
      drag.dropArea = null;
      drag.beforeItemId = null;
      areaDropTarget = null;
      if (drag.starts.size === 1 && primaryItem) {
        const overNow = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
        const sEl = findStickyElUnder(e.clientX, e.clientY);
        const nEl = overNow && overNow.closest ? overNow.closest('#node-layer .node[data-node-id]') : null;
        const inChecklistZone = !!(overNow && overNow.closest && overNow.closest('.node-subs'));
        const wa = screenToWorld(e.clientX, e.clientY);
        if (sEl && sEl.dataset.stickyId && primaryItem.type !== 'note') {
          drag.dropKind = 'sticky';
          drag.dropTargetId = sEl.dataset.stickyId;
          sEl.classList.add('sticky-drop-target');
        } else if (primaryIndependent) {
          // 5차 04절: 독립 작업 드래그
          // 캔버스로 꺼낸 노드를 오늘·예정·미정 박스에 다시 놓으면 그 분류로 되돌린다(박스가 최우선)
          const wBack = primaryItem.type === 'task' && !isProjectItem(primaryItem) ? wsWidgetAtPoint(e.clientX, e.clientY) : null;
          const incTarget = wBack ? null : independentProjectTarget(drag,e);
          if (wBack && ['today', 'scheduled', 'unscheduled'].includes(wBack.id)) {
            drag.dropKind = 'widget-return';
            drag.dropWidget = wBack.id;
            wBack.el.classList.add('ws-drop-target');
          } else if (incTarget) {
            drag.dropKind = 'incorporate';
            drag.dropTargetId = incTarget.node.id;
            incTarget.el.classList.add('incorporate-target');
            const tsz = sizes.get(incTarget.node.id) || { w: LAYOUT.nodeW, h: LAYOUT.nodeH };
            showDropGuide('incorporate', { x: incTarget.node.x, y: incTarget.node.y + tsz.h + 6, w: tsz.w, h: 28 });
          } else {
            const atArea = areaAtWorldPoint(wa.x, wa.y);
            if (atArea && atArea !== primaryArea) {
              drag.dropKind = 'area';
              drag.dropArea = atArea;
              areaDropTarget = atArea;
            } else if (atArea === primaryArea) {
              const info = reorderInfoForDrag(primaryNode, primaryItem, wa, todayNow);
              if (info) {
                drag.dropKind = 'reorder';
                drag.beforeItemId = info.beforeItemId;
                const colA = areaGeometry && areaGeometry.areas[primaryArea];
                const cx = colA && Number.isFinite(colA.x) ? colA.x : primaryNode.x;
                const cw = colA && Number.isFinite(colA.w) ? colA.w : LAYOUT.indepW;
                showDropGuide('reorder', { x: cx, y: Math.round(info.gapY), w: cw, h: 3 });
              }
            }
          }
        } else {
          // 프로젝트 영역 노드(자유 배치)
          let handled = false;
          if (nEl && nEl.dataset.nodeId !== drag.primary) {
            const tn = sNow.canvas.nodes[nEl.dataset.nodeId];
            const tItem = tn && sNow.items[tn.itemId];
            if (tItem) {
              const targetIsProject = isProjectItem(tItem);
              const hasEdge = sNow.edges.some((ed) => ed.type === 'parent_child' && ed.from === tItem.id && ed.to === primaryItem.id);
              const anyParent = getParentIds(sNow, primaryItem.id).length > 0;
              if (inChecklistZone && targetIsProject && primaryItem.type !== 'note' && (hasEdge || !anyParent)) {
                // 프로젝트 내부 체크리스트 변환 영역(리스트 위)
                drag.dropKind = 'project-checklist';
                drag.dropTargetId = nEl.dataset.nodeId;
                nEl.classList.add('project-drop-target');
                handled = true;
              } else if (isProjectOwnedItem(sNow, tItem.id) && primaryItem.type !== 'note' && tItem.type !== 'note' && primaryItem.type !== 'event') {
                // 프로젝트 영역 안의 노드 위에서만 연결 변경 후보. 하단 독립 작업 위는 소속 해제+날짜 변경 대상으로 넘긴다
                const canLink = !getParentIds(sNow, primaryItem.id).includes(tItem.id) && canAddEdge(sNow, tItem.id, primaryItem.id, 'parent_child').ok;
                if (canLink) {
                  drag.dropKind = 'link';
                  drag.dropTargetId = nEl.dataset.nodeId;
                  nEl.classList.add('link-target', 'is-link-candidate');
                  handled = true;
                }
              }
            }
          }
          if (!handled) {
            // r12: 프로젝트 소속 작업을 오늘·예정·미정 위젯 위로 드롭 → 소속 해제 + 날짜 분류 안내
            const wOver = wsWidgetAtPoint(e.clientX, e.clientY);
            if (wOver && primaryItem.type === 'task' && !isProjectItem(primaryItem) && drag.starts.size === 1) {
              drag.dropKind = 'detach-widget';
              drag.dropWidget = wOver.id;
              wOver.el.classList.add('ws-drop-target');
            }
          }
        }
      }
      if (areaGeometry) renderAreaHeaders(areaGeometry, state(), store.today());
      renderEdges();
      renderGroups();
      renderMinimap();
      renderStickyLinks();
      return;
    }
    if (drag.kind === 'connect' && connecting) {
      const w = screenToWorld(e.clientX, e.clientY);
      connecting.x2 = w.x;
      connecting.y2 = w.y;
      renderTempEdge();
      const over = document.elementFromPoint(e.clientX, e.clientY);
      nodeLayer.querySelectorAll('.node.connect-target').forEach((n) => n.classList.remove('connect-target'));
      const tn = over && over.closest ? over.closest('.node') : null;
      if (tn && tn.dataset.nodeId !== connecting.fromNodeId) tn.classList.add('connect-target');
    }
  }

  function onPointerUp(e) {
    pointers.delete(e.pointerId);
    if (pinch) {
      if (pointers.size < 2) endPinch(true);
      return;
    }
    if (wsResize && e.pointerId === wsResize.pointerId) {
      finishWidgetResize(e, e.type === 'pointercancel');
      return;
    }
    if (wsItemDrag && e.pointerId === wsItemDrag.pointerId) {
      finishWsItemDrag(e, e.type === 'pointercancel');
      return;
    }
    if (wsDrag && e.pointerId === wsDrag.pointerId) {
      finishWidgetDrag(e, e.type === 'pointercancel');
      return;
    }
    if (wsDockResize && e.pointerId === wsDockResize.pointerId) {
      finishDockResize(e.type==='pointercancel');
      return;
    }
    if (wsSepDrag && e.pointerId === wsSepDrag.pointerId) {
      finishDockSepDrag(e.type==='pointercancel');
      return;
    }
    if (areaDrag && e.pointerId === areaDrag.pointerId) {
      finishAreaDrag(e, e.type === 'pointercancel');
      return;
    }
    if (stickyResize && e.pointerId === stickyResize.pointerId) {
      finishStickyResize(e, e.type === 'pointercancel');
      return;
    }
    if (stickyItemDrag && e.pointerId === stickyItemDrag.pointerId) {
      finishStickyItemDrag(e, e.type === 'pointercancel');
      return;
    }
    if (stickyDrag && e.pointerId === stickyDrag.pointerId) {
      finishStickyDrag(e, e.type === 'pointercancel');
      return;
    }
    if (subDrag && e.pointerId === subDrag.pointerId) {
      finishSubtaskDrag(e, e.type === 'pointercancel');
      return;
    }
    if (ignoreUntilPointersClear) {
      if (pointers.size === 0) ignoreUntilPointersClear = false;
      return;
    }
    if (!drag) return;
    if (drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const d = drag;
    const cancelled = e.type === 'pointercancel';
    if (!cancelled && d.kind === 'nodes' && d.moved && !['sticky','area','reorder'].includes(d.dropKind)) {
      const target = independentProjectTarget(d,e);
      if (target) {d.dropKind='incorporate';d.dropTargetId=target.node.id;}
      else if (d.dropKind === 'incorporate') {d.dropKind=null;d.dropTargetId=null;}
    }
    drag = null;
    viewport.classList.remove('panning', 'connecting', 'marquee-selecting');
    releasePointer(viewport, e.pointerId);
    if (d.kind === 'marquee') {
      hideMarquee();
      lastMarqueeEndAt = Date.now();
      if (!d.moved && !cancelled) clearSelection();
      return;
    }
    if (d.kind === 'pan') {
      if (d.moved) {
        const v = currentView();
        store.setView({ panX: v.panX, panY: v.panY });
      } else if (!cancelled && d.onEmpty && d.pointerType === 'touch') {
        // 터치 두 번 탭 → 빈 캔버스에 새 노드 (더블클릭 대체)
        const now = Date.now();
        if (lastEmptyTap.t && now - lastEmptyTap.t < 380 && Math.hypot(e.clientX - lastEmptyTap.x, e.clientY - lastEmptyTap.y) < 36) {
          lastEmptyTap = { t: 0, x: 0, y: 0 };
          lastTouchCreateAt = Date.now();
          api.createNodeAt(e.clientX, e.clientY);
        } else {
          lastEmptyTap = { t: now, x: e.clientX, y: e.clientY };
        }
      }
      return;
    }
    if (d.kind === 'nodes') {
      hideGuides();
      if (!d.moved && d.clickToggleNodeId) {
        selection.nodes.delete(d.clickToggleNodeId);
        updateSelectionClasses();
        renderQuickbar();
        return;
      }
      if (!d.moved && d.clickReduceNodeId) {
        selectNode(d.clickReduceNodeId, false);
        renderQuickbar();
        return;
      }
      if (cancelled) {
        revertNodeDragVisual(d);
        hideDropGuide();
        renderEdges();
        renderGroups();
        renderMinimap();
        renderQuickbar();
        return;
      }
      nodeLayer.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging'));
      clearNodeDropMarks();
      hideDropGuide();
      if (d.moved && d.dropKind === 'link' && d.dropTargetId) {
        // 위치는 아직 저장하지 않는다 — 메뉴에서 ‘연결하기’/‘위치만 이동’을 고른 뒤 커밋, 취소 시 원래 위치 유지
        revertNodeDragVisual(d);
        renderEdges();
        renderGroups();
        renderMinimap();
        showLinkChoice(d, e);
        renderQuickbar();
        return;
      }
      if (d.moved && d.dropKind === 'sticky' && d.dropTargetId) {
        const node = state().canvas.nodes[d.primary];
        if (node) {
          const res = store.taskToSticky(node.itemId, d.dropTargetId, { label: '작업을 포스트잇 항목으로 전환' });
          if (res.ok) {
            selection.nodes.clear();
            render();
            if (ui && ui.toast) ui.toast('작업을 포스트잇 체크리스트 항목으로 옮겼어요 · 프로젝트 진행률에서 제외됩니다');
          } else if (ui && ui.toast) ui.toast(res.reason, 'warn');
        }
        return;
      }
      if (d.moved && d.dropKind === 'incorporate' && d.dropTargetId) {
        revertNodeDragVisual(d);
        renderEdges();
        renderGroups();
        renderMinimap();
        renderStickyLinks();
        showIncorporateMenu(d, e);
        renderQuickbar();
        return;
      }
      if (d.moved && d.dropKind === 'reorder') {
        revertNodeDragVisual(d);
        const node = state().canvas.nodes[d.primary];
        const item = node && state().items[node.itemId];
        let res = null;
        if (item) res = store.reorderInArea(item.id, d.beforeItemId || null);
        render();
        scheduleIndependentReflow();
        if (res && res.changed && ui && ui.toast) ui.toast(`‘${item.title}’ 순서를 바꿨어요`);
        renderEdges();
        renderMinimap();
        renderQuickbar();
        return;
      }
      if (d.moved && d.dropKind === 'widget-return' && d.dropWidget) {
        const node = state().canvas.nodes[d.primary];
        revertNodeDragVisual(d);
        clearWidgetMarks();
        renderEdges();
        renderMinimap();
        renderQuickbar();
        if (node) returnNodeToWidget(node.id, node.itemId, d.dropWidget);
        return;
      }
      if (d.moved && d.dropKind === 'detach-widget' && d.dropWidget) {
        const node = state().canvas.nodes[d.primary];
        const item = node && state().items[node.itemId];
        revertNodeDragVisual(d);
        clearWidgetMarks();
        renderEdges();
        renderMinimap();
        renderQuickbar();
        if (item) proposeDetachToWidget(node, item, d.dropWidget);
        return;
      }
      if (d.moved && d.dropKind === 'detach-area' && d.dropArea) {
        const node = state().canvas.nodes[d.primary];
        const item = node && state().items[node.itemId];
        const targetArea = d.dropArea;
        revertNodeDragVisual(d);
        areaDropTarget = null;
        if (areaGeometry) renderAreaHeaders(areaGeometry, state(), store.today());
        renderEdges();
        renderMinimap();
        renderQuickbar();
        if (item) proposeDetachToArea(node, item, targetArea);
        return;
      }
      if (d.moved && d.dropKind === 'project-checklist' && d.dropTargetId) {
        const targetNode = state().canvas.nodes[d.dropTargetId];
        const node = state().canvas.nodes[d.primary];
        if (targetNode && node) {
          const res = store.nodeToChecklist(d.primary, targetNode.itemId);
          if (res && res.ok) {
            selection.nodes.clear();
            store.reflowArea('projects', { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) });
            render();
            scheduleIndependentReflow();
            const host = state().items[targetNode.itemId];
            if (ui && ui.toast) ui.toast(`‘${host ? host.title : '프로젝트'}’ 내부 체크리스트로 옮겼어요 · 같은 작업 ID 유지`);
          } else if (ui && ui.toast) ui.toast((res && res.reason) || '변환하지 못했어요', 'warn');
        }
        return;
      }
      if (d.moved && d.dropArea) {
        // 독립 작업을 다른 일정 영역으로 드롭 → 날짜 변경 확인 모달 후 적용
        const node = state().canvas.nodes[d.primary];
        revertNodeDragVisual(d);
        const targetArea = d.dropArea;
        areaDropTarget = null;
        if (areaGeometry) renderAreaHeaders(areaGeometry, state(), store.today());
        renderEdges();
        renderMinimap();
        renderQuickbar();
        if (node) proposeAreaMove(node.itemId, targetArea);
        return;
      }
      areaDropTarget = null;
      if (d.moved) {
        lastNodeDragMovedAt = Date.now();
        const sEnd = state();
        const todayEnd = store.today();
        const moves = [];
        for (const [id, st] of d.starts) {
          const dl = d.deltas.get(id);
          if (!dl || st.locked) continue;
          const nd = sEnd.canvas.nodes[id];
          if (!nd || !sEnd.items[nd.itemId]) continue;
          // r32: 독립 작업 노드(오늘·예정·미정·canvasCard)도 프로젝트 노드와 같이 놓은 자리로 자유롭게 이동한다.
          //      (5차 03절 차단 규칙 폐지 · manual:true 로 저장되어 자동 재정렬에도 끌려가지 않는다)
          moves.push({ nodeId: id, x: st.x + dl.dx, y: st.y + dl.dy });
        }
        const wStarts = d.widgetStarts || new Map();
        const sStarts = d.stickyStarts || new Map();
        if (moves.length || wStarts.size || sStarts.size) {
          const ddx = d.lastDx || 0;
          const ddy = d.lastDy || 0;
          store.beginBatch(moves.length + wStarts.size + sStarts.size > 1 ? '요소 이동' : '노드 이동');
          try {
            if (moves.length) store.moveNodes(moves, { checkpoint: true });
            for (const [wid, wst] of wStarts) {
              store.setWidgetState(wid, { x: Math.round(wst.x + ddx), y: Math.round(wst.y + ddy) }, { label: '요소 이동' });
            }
            for (const [sid, sst] of sStarts) {
              store.updateSticky(sid, { x: Math.round(sst.x + ddx), y: Math.round(sst.y + ddy) }, { defer: true });
            }
          } finally {
            store.endBatch();
          }
          renderStickies();
          renderEdges();
          const totalMoved = moves.length + wStarts.size + sStarts.size;
          if (ui && ui.toast) ui.toast(totalMoved > 1 ? `선택한 요소 ${totalMoved}개를 함께 이동했어요.` : `노드 ${totalMoved}개 이동 · 위치가 수동 위치로 저장됩니다`);
        }
      }
      renderStickyLinks();
      renderQuickbar();
      return;
    }
    if (d.kind === 'connect' && connecting) {
      if (cancelled) {
        cancelConnect(null);
        return;
      }
      const conn = connecting;
      connecting = null;
      tempLayer.innerHTML = '';
      nodeLayer.querySelectorAll('.node.connect-target').forEach((n) => n.classList.remove('connect-target'));
      nodeLayer.querySelectorAll('.node.connect-source').forEach((n) => n.classList.remove('connect-source'));
      if (connectGuide) connectGuide.hidden = true;
      const overUp = document.elementFromPoint(e.clientX, e.clientY);
      const upNodeEl = overUp && overUp.closest ? overUp.closest('.node') : null;
      // P1: 시작 노드를 다시 클릭(놓기)하면 연결을 취소한다
      if (upNodeEl && upNodeEl.dataset.nodeId === conn.fromNodeId) {
        if (ui && ui.toast) ui.toast('시작 노드를 다시 눌러 연결을 취소했어요.');
        return;
      }
      finishConnect(conn, e);
    }
  }

  function finishConnect(conn, e) {
    const over = document.elementFromPoint(e.clientX, e.clientY);
    const targetNodeEl = over && over.closest ? over.closest('.node') : null;
    // 왼쪽·상단 포트에서 당기면 '이 노드로 들어오는 연결' → 상대 → 이 노드 방향
    const incoming = conn.fromPort === 'left' || conn.fromPort === 'top';
    if (targetNodeEl) {
      const targetNode = state().canvas.nodes[targetNodeEl.dataset.nodeId];
      if (!targetNode) return;
      if (targetNode.itemId === conn.fromItemId) return;
      const fromItem = incoming ? targetNode.itemId : conn.fromItemId;
      const toItem = incoming ? conn.fromItemId : targetNode.itemId;
      const edgeType = resolveCanvasConnectionType(state(), fromItem, toItem, conn.type);
      const fromArea = canvasAreaOfItem(state(), fromItem, store.today());
      const toArea = canvasAreaOfItem(state(), toItem, store.today());
      if (fromArea !== toArea && !(edgeType === 'parent_child' && fromArea === 'projects' && toArea !== 'projects' && state().items[toItem]?.type === 'task')) {
        if (ui && ui.toast) ui.toast('독립 영역 간 연결은 만들지 않아요. 프로젝트에 넣으려면 작업을 프로젝트 위로 드래그하세요.', 'warn');
        return;
      }

      if (conn.type === 'auto' && edgeType === 'parent_child' && getParentIds(state(), toItem).some((id) => id !== fromItem)) {
        if (ui && ui.toast) ui.toast('이미 소속이 있는 작업이에요. 노드를 프로젝트 위로 옮겨 소속을 변경하거나 관련 연결을 선택하세요.', 'warn');
        return;
      }
      let res;
      store.beginBatch('연결 추가');
      try {
        res = store.tryAddEdge(fromItem, toItem, edgeType);
        if (res.ok && edgeType === 'parent_child' && isProjectOwnedItem(state(), fromItem)) {
          store.reflowArea('projects', { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) });
        }
      } finally { store.endBatch(); }
      if (!res.ok) {
        if (ui && ui.toast) ui.toast(res.reason, 'warn');
      } else if (ui && ui.toast) {
        ui.toast(`${EDGE_TYPES[edgeType]} 연결: ‘${state().items[fromItem].title}’ → ‘${state().items[toItem].title}’`);
      }
      return;
    }
    // 빈 공간에 드롭 → 새 노드 생성 + 연결 (시작한 포트 방향에 새 노드를 배치)
    const w = screenToWorld(e.clientX, e.clientY);
    const inCanvas = e.clientX >= viewport.getBoundingClientRect().left && e.clientY >= viewport.getBoundingClientRect().top;
    if (!inCanvas) return;
    // 오늘·예정·미정 박스(또는 다른 패널) 위에 놓은 선은 '빈 공간'이 아니다 → 취소
    if (wsWidgetAtPoint(e.clientX, e.clientY)) return;
    const srcRect = nodeElRect(conn.fromNodeId);
    let nx = w.x - 110;
    let ny = w.y - 20;
    if (conn.fromPort === 'right') { nx = srcRect.x + srcRect.w + 160; ny = w.y - 24; }
    else if (conn.fromPort === 'left') { nx = srcRect.x - 160 - 320; ny = w.y - 24; }
    else if (conn.fromPort === 'bottom') { nx = w.x - 160; ny = srcRect.y + srcRect.h + 100; }
    else if (conn.fromPort === 'top') { nx = w.x - 160; ny = srcRect.y - 100 - 150; }
    store.beginBatch('빈 공간에 새 노드');
    const created = store.addItem(
      { title: '새 작업', type: 'task', category: 'life', source: 'canvas' },
      { source: 'canvas', label: '빈 공간에 새 노드' }
    );
    const node = store.placeOnCanvas(created.id, nx, ny, { label: '빈 공간에 새 노드' });
    if (node) {
      const from = incoming ? created.id : conn.fromItemId;
      const to = incoming ? conn.fromItemId : created.id;
      store.tryAddEdge(from, to, resolveCanvasConnectionType(state(), from, to, conn.type));
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.nodes.add(node.id);
      editing = { nodeId: node.id, kind: 'title', chain: true, createdNew: true };
      render();
      if (ui && ui.toast) ui.toast('새 노드를 만들고 연결했어요. 이름을 입력하세요.');
    } else {
      store.cancelBatch();
    }
  }

  /* --------------------------- subtask drag & drop ------------------------- */

  function clearSubtaskDropMarks() {
    nodeLayer.querySelectorAll('.node.sub-drop-target').forEach((n) => n.classList.remove('sub-drop-target'));
    nodeLayer.querySelectorAll('.node-sub.drop-before, .node-sub.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    nodeLayer.querySelectorAll('.project-drop-target').forEach((n) => n.classList.remove('project-drop-target'));
    stickyLayer.querySelectorAll('.sticky.sticky-drop-target').forEach((n) => n.classList.remove('sticky-drop-target'));
    viewport.classList.remove('checklist-drop-canvas');
    document.querySelectorAll('.ws-drop-target').forEach((n) => n.classList.remove('ws-drop-target'));
  }

  function removeDragGhost(d) {
    if (d && d.ghost && d.ghost.parentElement) d.ghost.parentElement.removeChild(d.ghost);
    if (d) d.ghost = null;
  }

  function startSubtaskDrag(e, handle) {
    const li = handle.closest('.node-sub');
    const nodeEl = handle.closest('.node');
    if (!li || !nodeEl) return;
    const node = state().canvas.nodes[nodeEl.dataset.nodeId];
    const itemId = handle.dataset.itemId || li.dataset.itemId;
    if (!node || !itemId || !state().items[itemId]) return;
    subDrag = {
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      itemId,
      parentItemId: node.itemId,
      nodeId: node.id,
      handle,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      ghost: null,
      targetNodeId: node.id,
      targetParentId: node.itemId,
      beforeItemId: null,
      targetStickyId: null,
      dropMode: 'none',
    };
    // Capture on the persistent viewport, not the checklist row that is removed on render.
    capturePointer(viewport, e.pointerId);
  }

  function updateSubtaskDrag(e) {
    if (!subDrag) return;
    const dx = e.clientX - subDrag.startX;
    const dy = e.clientY - subDrag.startY;
    if (!subDrag.active) {
      if (Math.hypot(dx, dy) < 6) return;
      subDrag.active = true;
      const item = state().items[subDrag.itemId];
      const li = nodeLayer.querySelector(`.node[data-node-id="${subDrag.nodeId}"] .node-sub[data-item-id="${subDrag.itemId}"]`);
      if (li) li.classList.add('sub-dragging');
      const ghost = el('div', 'sub-drag-ghost', { 'aria-hidden': 'true' });
      ghost.textContent = item ? item.title : '';
      document.body.appendChild(ghost);
      subDrag.ghost = ghost;
      viewport.classList.add('subtask-dragging');
    }
    if (subDrag.ghost) {
      subDrag.ghost.style.left = e.clientX + 14 + 'px';
      subDrag.ghost.style.top = e.clientY - 14 + 'px';
    }
    clearSubtaskDropMarks();
    const over = document.elementFromPoint(e.clientX, e.clientY);
    const overNodeEl = over && over.closest ? over.closest('.node') : null;
    const overNode = overNodeEl ? state().canvas.nodes[overNodeEl.dataset.nodeId] : null;
    subDrag.targetNodeId = subDrag.nodeId;
    subDrag.targetParentId = subDrag.parentItemId;
    subDrag.beforeItemId = null;
    subDrag.targetStickyId = null;
    subDrag.dropMode = 'none';
    if (!overNode || overNode.itemId === subDrag.itemId) {
      // 노드 밖: ① 포스트잇 위 → 포스트잇 체크리스트 항목으로 ② 빈 캔버스 → 그 자리에 작업 노드로
      const overSticky = findStickyElUnder(e.clientX, e.clientY);
      if (overSticky && overSticky.dataset.stickyId) {
        subDrag.dropMode = 'to-sticky';
        subDrag.targetStickyId = overSticky.dataset.stickyId;
        overSticky.classList.add('sticky-drop-target');
        return;
      }
      // 오늘·예정·미정 박스 위 → 소속 해제 + 박스 기준 날짜(노드 드롭과 같은 확인 창)
      const boxOver = wsWidgetAtPoint(e.clientX, e.clientY);
      if (boxOver) {
        subDrag.dropMode = 'to-widget';
        subDrag.targetWidgetId = boxOver.id;
        boxOver.el.classList.add('ws-drop-target');
        return;
      }
      const vr = viewport.getBoundingClientRect();
      const inVp = e.clientX >= vr.left && e.clientX <= vr.right && e.clientY >= vr.top && e.clientY <= vr.bottom;
      if (inVp) {
        subDrag.dropMode = 'to-canvas';
        viewport.classList.add('checklist-drop-canvas');
      }
      return;
    }

    if (overNode.id !== subDrag.nodeId) {
      // 다른 노드 위 → 그 노드의 하위 작업으로 이동(상위 항목 변경)
      subDrag.dropMode = 'reparent';
      subDrag.targetNodeId = overNode.id;
      subDrag.targetParentId = overNode.itemId;
      overNodeEl.classList.add('sub-drop-target');
      const overSub = over.closest('.node-sub');
      if (overSub && overSub.dataset.itemId && overSub.dataset.itemId !== subDrag.itemId) {
        subDrag.beforeItemId = overSub.dataset.itemId;
        overSub.classList.add('drop-before');
      }
      return;
    }
    // 같은 노드 안 → 순서 변경 (포인터 y 위치 기준 삽입선)
    const subs = Array.from(overNodeEl.querySelectorAll('.node-sub')).filter((n) => n.dataset.itemId !== subDrag.itemId);
    if (!subs.length) return;
    let before = null;
    for (const sEl of subs) {
      const r = sEl.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) {
        before = sEl.dataset.itemId;
        sEl.classList.add('drop-before');
        break;
      }
    }
    subDrag.dropMode = 'reorder';
    if (before) {
      subDrag.beforeItemId = before;
    } else {
      subDrag.beforeItemId = null;
      subs[subs.length - 1].classList.add('drop-after');
    }
  }

  function cleanupSubtaskDrag(d) {
    removeDragGhost(d);
    // Defensive cleanup of any orphaned ghost left by an interrupted earlier gesture.
    document.querySelectorAll('.sub-drag-ghost').forEach(g => g.remove());
    clearSubtaskDropMarks();
    nodeLayer.querySelectorAll('.node-sub.sub-dragging').forEach((n) => n.classList.remove('sub-dragging'));
    viewport.classList.remove('subtask-dragging', 'checklist-drop-canvas');
    if (d) {
      pointers.delete(d.pointerId);
      releasePointer(viewport, d.pointerId);
      if (d.active) lastNodeDragMovedAt = Date.now();
    }
  }

  function cancelSubtaskDrag() {
    if (!subDrag) return;
    const d = subDrag;
    subDrag = null;
    cleanupSubtaskDrag(d);
  }

  function finishSubtaskDrag(e, cancelled) {
    if (!subDrag) return;
    const d = subDrag;
    // Use the final pointer coordinates in case Safari coalesced the last move.
    if (!cancelled && d.active) updateSubtaskDrag(e);
    subDrag = null;
    cleanupSubtaskDrag(d);
    if (cancelled || !d.active || d.dropMode === 'none') return;
    const movedTitle = (state().items[d.itemId] && state().items[d.itemId].title) || '';
    if (d.dropMode === 'to-sticky' && d.targetStickyId) {
      // 프로젝트 내부 체크리스트 → 포스트잇 체크리스트 (같은 id·데이터 보존)
      const r = store.taskToSticky(d.itemId, d.targetStickyId, { label: '체크리스트 항목을 포스트잇으로 전환' });
      if (r.ok) {
        if (ui && ui.toast) ui.toast(`‘${movedTitle}’을(를) 포스트잇으로 옮겼어요 · 진행률에서 제외됩니다`);
      } else if (ui && ui.toast) ui.toast(r.reason, 'warn');
      render();
      return;
    }
    if (d.dropMode === 'to-widget') {
      const item = state().items[d.itemId];
      if (item) proposeDetachToWidget(null, item, d.targetWidgetId);
      return;
    }
    if (d.dropMode === 'to-canvas') {
      // 프로젝트 내부 체크리스트 → 그 자리에 독립 작업 노드 생성(같은 itemId·데이터 보존, 프로젝트 소속 해제)
      const existingNode = nodeIdOfItem(d.itemId);
      if (existingNode) {
        selectAndFocusNode(existingNode);
        return;
      }
      const w = screenToWorld(e.clientX, e.clientY);
      store.beginBatch('체크리스트 항목을 독립 작업 노드로');
      let created = null;
      try {
        created = store.placeOnCanvas(d.itemId, w.x - 150, w.y - 28, { label: '체크리스트 항목을 캔버스 노드로' });
        if (created) store.detachItems([d.itemId]);
      } finally {
        store.endBatch();
      }
      if (created) {
        selection.nodes.clear();
        selection.nodes.add(created.id);
        render();
        scheduleIndependentReflow();
        if (ui && ui.toast) ui.toast(`‘${movedTitle}’을(를) 독립 작업 노드로 꺼냈어요 · 같은 작업 ID 유지`);
      }
      return;
    }
    const res = store.moveSubtask(d.itemId, d.targetParentId, { fromParentId: d.parentItemId, beforeItemId: d.beforeItemId });
    if (!res.ok) {
      if (ui && ui.toast) ui.toast(res.reason, 'warn');
      render();
      return;
    }
    if (!res.changed) return;
    if (ui && ui.toast) {
      const moved = state().items[d.itemId];
      const parent = state().items[d.targetParentId];
      if (d.dropMode === 'reparent') ui.toast(`‘${moved ? moved.title : ''}’을(를) ‘${parent ? parent.title : ''}’ 아래로 옮겼어요`);
      else ui.toast(`‘${moved ? moved.title : ''}’ 순서를 바꿨어요`);
    }
    render();
  }

  /* ------------------------------ empty dblclick --------------------------- */

  function isEmptyCanvasTarget(target) {
    if (!target || !target.closest) return true;
    if (target.closest('.node, .edge, .group-box, .sticky, .ws-widget, .cv-dock, #edge-menu, .zoom-controls, .minimap, .canvas-legend, .canvas-empty, .connect-guide, #node-quickbar, #snap-guides')) return false;
    if (target.closest('button, input, textarea, select')) return false;
    return true;
  }

  function onViewportDblClick(e) {
    if (e.target && e.target.closest && e.target.closest('#selection-bar')) return;
    if (!isEmptyCanvasTarget(e.target)) return;
    if (Date.now() - lastTouchCreateAt < 600) return; // 터치 두 번 탭과 중복 생성 방지
    e.preventDefault();
    api.createNodeAt(e.clientX, e.clientY);
  }


  /* ------------------------------------------------------------------ */
  /* 17절 노드 주변 빠른 편집 메뉴 (플로팅 툴바)                         */
  /* ------------------------------------------------------------------ */

  function isNodeDraggingNow() {
    return !!(drag && drag.kind === 'nodes' && drag.moved);
  }
  function positionQuickbar(nodeId) {
    if (!quickbarEl || quickbarEl.hidden) return;
    const r = getNodeRect(nodeId);
    const node = state().canvas.nodes[nodeId];
    if (!r || !node) return;
    const v = currentView();
    const vr = viewport.getBoundingClientRect();
    const w = quickbarEl.offsetWidth || 320;
    const h = quickbarEl.offsetHeight || 38;
    let sx = r.x * v.zoom + v.panX + r.w * v.zoom - w;
    let sy = r.y * v.zoom + v.panY - h - 10;
    if (sy < 8) sy = r.y * v.zoom + v.panY + r.h * v.zoom + 10;
    sx = clamp(sx, 8, Math.max(8, vr.width - w - 8));
    sy = clamp(sy, 8, Math.max(8, vr.height - h - 8));
    quickbarEl.style.left = Math.round(sx) + 'px';
    quickbarEl.style.top = Math.round(sy) + 'px';
  }
  function renderQuickbar() {
    if (!quickbarEl) return;
    const sel = Array.from(selection.nodes);
    if (!sel.length || isNodeDraggingNow() || stickyDrag || stickyResize) {
      quickbarEl.hidden = true;
      return;
    }
    if (sel.length === 1) {
      const node = state().canvas.nodes[sel[0]];
      const item = node && state().items[node.itemId];
      if (!node || !item) {
        quickbarEl.hidden = true;
        return;
      }
      quickbarEl.innerHTML =
        `<button type="button" class="nqb-btn" data-nqb="due" title="일정 변경">📅 일정</button>` +
        `<button type="button" class="nqb-btn${item.important ? ' is-on' : ''}" data-nqb="important" title="중요도 ${item.important ? '해제' : '설정'}" aria-pressed="${item.important ? 'true' : 'false'}">★</button>` +
        `<button type="button" class="nqb-btn" data-nqb="connect" title="연결 관리 — 다른 노드로 연결">⇢ 연결</button>` +
        `<button type="button" class="nqb-btn${node.locked ? ' is-on' : ''}" data-nqb="lock" title="${node.locked ? '위치 잠금 해제' : '위치 잠금'}" aria-pressed="${node.locked ? 'true' : 'false'}">${node.locked ? '🔒' : '🔓'}</button>` +
        `<button type="button" class="nqb-btn" data-nqb="detail" title="제목 수정">✎</button>` +
        `<button type="button" class="nqb-btn nqb-danger" data-nqb="delete" title="삭제 (Delete)">🗑</button>` +
        `<button type="button" class="nqb-btn" data-nqb="more" title="더보기" aria-haspopup="menu">⋯</button>` +
        `<div class="nqb-more" role="menu" hidden>` +
        `<button type="button" class="nqb-more-item" data-nqb="detail-full" role="menuitem">상세 편집</button>` +
        `<button type="button" class="nqb-more-item" data-nqb="duplicate" role="menuitem">복제 (Ctrl+D)</button>` +
        `<button type="button" class="nqb-more-item" data-nqb="detach" role="menuitem">상위 연결 해제</button>` +
        `<button type="button" class="nqb-more-item" data-nqb="hide-node" role="menuitem">캔버스에서 숨기기</button>` +
        `</div>`;
      quickbarEl.hidden = false;
      positionQuickbar(sel[0]);
    } else {
      quickbarEl.innerHTML =
        `<button type="button" class="nqb-btn" data-nqb="lock" title="선택 노드 위치 잠금">🔒 고정</button>` +
        `<button type="button" class="nqb-btn" data-nqb="duplicate" title="선택 노드 복제 (Ctrl+D)">⧉ 복제</button>` +
        `<button type="button" class="nqb-btn nqb-danger" data-nqb="delete" title="선택 노드 삭제 (Delete)">🗑 삭제</button>` +
        `<button type="button" class="nqb-btn" data-nqb="more" title="더보기" aria-haspopup="menu">⋯</button>` +
        `<div class="nqb-more" role="menu" hidden>` +
        `<button type="button" class="nqb-more-item" data-nqb="detach" role="menuitem">상위 연결 해제</button>` +
        `<button type="button" class="nqb-more-item" data-nqb="hide-node" role="menuitem">캔버스에서 숨기기</button>` +
        `</div>`;
      quickbarEl.hidden = false;
      positionQuickbar(sel[0]);
    }
  }
  function onQuickbarClick(e) {
    const btn = e.target.closest ? e.target.closest('[data-nqb]') : null;
    if (!btn || !quickbarEl || !quickbarEl.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    const act = btn.dataset.nqb;
    const sel = Array.from(selection.nodes);
    if (!sel.length) return;
    const nodeId = sel[0];
    const node = state().canvas.nodes[nodeId];
    const item = node && state().items[node.itemId];
    if (!node || !item) return;
    const more = quickbarEl.querySelector('.nqb-more');
    if (act === 'more') {
      if (more) more.hidden = !more.hidden;
      return;
    }
    if (more) more.hidden = true;
    if (act === 'due') {
      // r50: 📅 일정 = 상세 패널 대신 콤팩트 미니 달력 팝오버(오늘·내일·날짜 해제 칩 포함)
      openNodeDatePop(nodeId, btn);
    } else if (act === 'important') {
      store.toggleImportant(item.id);
      if (ui && ui.toast) ui.toast(item.important ? '중요 표시를 꺼졌어요.' : '중요 작업으로 표시했어요.');
      renderQuickbar();
    } else if (act === 'connect') {
      beginConnect({ pointerId: undefined }, nodeId);
    } else if (act === 'lock') {
      if (sel.length > 1) selectionActions().lockSelected();
      else {
        store.setNodeLocked(nodeId, !node.locked);
        if (ui && ui.toast) ui.toast(node.locked ? '위치 고정을 해제했어요.' : '선택 노드 위치를 고정했어요(자동 정렬에서 제외).');
      }
      renderQuickbar();
    } else if (act === 'detail') {
      // r32: 퀵바 ✎ = 그 자리에서 제목 인라인 수정(상세 편집은 ⋯ 더보기 메뉴에서)
      startTitleEdit(nodeId);
    } else if (act === 'detail-full') {
      if (ui && ui.openInlineEditor) ui.openInlineEditor(item.id, 'node', nodeId);
    } else if (act === 'delete') {
      selectionActions().deleteNodesData();
    } else if (act === 'duplicate') {
      duplicateSelection();
    } else if (act === 'detach') {
      selectionActions().detachSelected();
    } else if (act === 'hide-node') {
      selectionActions().removeNodesFromCanvas();
    }
  }

  /* r50: 노드 퀵바 📅 일정 — 콤팩트 미니 달력 팝오버(오늘·내일·날짜 해제 칩) */
  let nodeDatePopEl = null;
  let nodeDatePop = null; // { nodeId, y, m }
  function ensureNodeDatePop() {
    if (nodeDatePopEl) return nodeDatePopEl;
    if (typeof document === 'undefined' || !document.body) return null;
    nodeDatePopEl = document.createElement('div');
    nodeDatePopEl.id = 'node-date-pop';
    nodeDatePopEl.className = 'h41-date-pop node-date-pop';
    nodeDatePopEl.setAttribute('role', 'dialog');
    nodeDatePopEl.setAttribute('aria-label', '일정 날짜 선택');
    nodeDatePopEl.hidden = true;
    document.body.appendChild(nodeDatePopEl);
    nodeDatePopEl.addEventListener('click', (e) => {
      const t = e.target;
      if (!t || !t.closest) return;
      e.stopPropagation();
      if (!nodeDatePop) return;
      const nav = t.closest('[data-ndp-nav]');
      if (nav) {
        const d = new Date(nodeDatePop.y, nodeDatePop.m - 1 + Number(nav.dataset.ndpNav), 1);
        nodeDatePop.y = d.getFullYear(); nodeDatePop.m = d.getMonth() + 1;
        nodeDatePop.keepCal = true;
        openNodeDatePop(nodeDatePop.nodeId, nodeDatePop.anchor);
        return;
      }
      const chip = t.closest('[data-ndp-chip]');
      if (chip) {
        const kind = chip.dataset.ndpChip;
        const node = state().canvas.nodes[nodeDatePop.nodeId];
        const it = node && state().items[node.itemId];
        if (!it) return;
        const today = store.today();
        if (kind === 'clear') store.updateItem(it.id, { dueAt: null, scheduledAt: null }, { label: '일정 해제' });
        else {
          const ds = kind === 'tomorrow' ? addDaysStr(today, 1) : today;
          store.updateItem(it.id, { dueAt: ds, scheduledAt: ds }, { label: kind === 'tomorrow' ? '일정 내일로' : '일정 오늘로' });
        }
        closeNodeDatePop();
        render();
        if (ui && ui.toast) ui.toast(kind === 'clear' ? `‘${it.title}’ 일정을 해제했어요.` : `‘${it.title}’ 일정을 ${kind === 'tomorrow' ? '내일' : '오늘'}로 옮겼어요.`, 'success');
        return;
      }
      const day = t.closest('[data-ndp-date]');
      if (day) {
        const node = state().canvas.nodes[nodeDatePop.nodeId];
        const it = node && state().items[node.itemId];
        if (!it) return;
        const ds = day.dataset.ndpDate;
        const today = store.today();
        const patch = ds <= today ? { dueAt: today, scheduledAt: today } : { dueAt: ds, scheduledAt: ds };
        store.updateItem(it.id, patch, { label: '일정 변경' });
        closeNodeDatePop();
        render();
      }
    });
    document.addEventListener('pointerdown', (e) => {
      if (!nodeDatePopEl || nodeDatePopEl.hidden) return;
      const t = e.target;
      if (nodeDatePopEl.contains(t)) return;
      if (t && t.closest && (t.closest('#node-quickbar [data-nqb="due"]'))) return;
      closeNodeDatePop();
    }, true);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeNodeDatePop(); });
    return nodeDatePopEl;
  }
  function closeNodeDatePop() {
    if (nodeDatePopEl) { nodeDatePopEl.hidden = true; nodeDatePopEl.innerHTML = ''; }
    nodeDatePop = null;
  }
  function openNodeDatePop(nodeId, anchor) {
    const node = state().canvas.nodes[nodeId];
    const it = node && state().items[node.itemId];
    const el = ensureNodeDatePop();
    if (!it || !el) return;
    const today = store.today();
    const due = effectiveDueAt(it);
    const base = due || today;
    const p = String(base).split('-').map(Number);
    const keepCal = !!(nodeDatePop && nodeDatePop.nodeId === nodeId && nodeDatePop.keepCal);
    if (!keepCal) nodeDatePop = { nodeId, anchor, y: p[0], m: p[1] };
    else { nodeDatePop.anchor = anchor; nodeDatePop.keepCal = false; }
    const { y, m } = nodeDatePop;
    const first = new Date(y, m - 1, 1);
    const daysInMonth = new Date(y, m, 0).getDate();
    const startDow = first.getDay();
    const pad2 = (n) => String(n).padStart(2, '0');
    const cells = [];
    for (let i = 0; i < startDow; i += 1) cells.push('<span class="h41-dp-blank" aria-hidden="true"></span>');
    for (let d = 1; d <= daysInMonth; d += 1) {
      const ds = `${y}-${pad2(m)}-${pad2(d)}`;
      const isToday = ds === today;
      const isSel = ds === due;
      cells.push(`<button type="button" class="h41-dp-day${isToday ? ' is-today' : ''}${isSel ? ' is-sel' : ''}${ds < today ? ' is-past' : ''}" data-ndp-date="${ds}" aria-label="${m}월 ${d}일${isToday ? ' (오늘)' : ''}"${isSel ? ' aria-pressed="true"' : ''}>${d}</button>`);
    }
    el.innerHTML =
      `<div class="h41-dp-head"><button type="button" class="h41-dp-arrow" data-ndp-nav="-1" aria-label="이전 달" title="이전 달">‹</button><b class="h41-dp-title">${y}년 ${m}월</b><button type="button" class="h41-dp-arrow" data-ndp-nav="1" aria-label="다음 달" title="다음 달">›</button></div>` +
      `<div class="ndp-chips"><button type="button" class="ndp-chip" data-ndp-chip="today">오늘</button><button type="button" class="ndp-chip" data-ndp-chip="tomorrow">내일</button><button type="button" class="ndp-chip" data-ndp-chip="clear">날짜 해제</button></div>` +
      `<div class="h41-dp-grid">${['일', '월', '화', '수', '목', '금', '토'].map((w) => `<span class="h41-dp-dow">${w}</span>`).join('')}${cells.join('')}</div>` +
      `<div class="h41-dp-foot">${due ? `현재 ${due}` : '날짜 없음'} · 고르면 바로 적용</div>`;
    el.hidden = false;
    const anchorEl = anchor || root.querySelector('#node-quickbar [data-nqb="due"]');
    const r = anchorEl && anchorEl.getBoundingClientRect ? anchorEl.getBoundingClientRect() : { left: 200, bottom: 200, top: 170, right: 260 };
    const w = el.offsetWidth || 264;
    const h = el.offsetHeight || 330;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const left = Math.min(Math.max(8, r.left), vw - w - 8);
    let top = r.bottom + 6;
    if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    if (nodeDatePop) { nodeDatePop.keepCal = false; nodeDatePop.anchor = anchorEl; }
  }

  /* ------------------------------------------------------------------ */
  /* 15절 Focus Navigation + 순간 올리브 라임 글로우 + 카메라 이동        */
  /* ------------------------------------------------------------------ */

  function clearFocusState(skipRender) {
    if (!focusState) return;
    if (focusState.timer) clearTimeout(focusState.timer);
    if (focusState.timer2) clearTimeout(focusState.timer2);
    focusState = null;
    if (!skipRender) {
      renderNodes();
      renderStickies();
      renderEdges();
      renderGroups();
      renderMinimap();
    }
  }
  function animateCamera(to, duration) {
    if (cameraAnim && cameraAnim.raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(cameraAnim.raf);
    cameraAnim = null;
    if (!duration || typeof requestAnimationFrame !== 'function') {
      store.setView(to);
      return;
    }
    const from = { zoom: currentView().zoom, panX: currentView().panX, panY: currentView().panY };
    const t0 = (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
    const step = (now) => {
      const raw = Math.min(1, Math.max(0, (now - t0) / duration));
      const e = raw < 0.5 ? 2 * raw * raw : 1 - Math.pow(-2 * raw + 2, 2) / 2;
      const v = state().canvas.view;
      v.zoom = from.zoom + (to.zoom - from.zoom) * e;
      v.panX = from.panX + (to.panX - from.panX) * e;
      v.panY = from.panY + (to.panY - from.panY) * e;
      applyViewTransform();
      renderEdges();
      renderMinimap();
      if (raw < 1) {
        cameraAnim = { raf: requestAnimationFrame(step) };
      } else {
        cameraAnim = null;
        store.setView(to);
      }
    };
    cameraAnim = { raf: requestAnimationFrame(step) };
  }
  function pulseProject(nodeId) {
    const s = state();
    const n = s.canvas.nodes[nodeId];
    const it = n && s.items[n.itemId];
    if (!it || !isProjectItem(it)) return;
    focusOnItems([it.id], { glowOnly: true });
  }

  function focusOnItems(itemIds, opts) {
    const o = opts || {};
    const ids = Array.isArray(itemIds) ? itemIds : [itemIds];
    // r12: 프로젝트 미소속 독립 작업은 위젯으로 이동 + 순간 강조(노드/연결선 없음)
    const preW = state();
    const todayW = store.today();
    const wIds = ids.filter((id) => preW.items[id] && canvasAreaOfItem(preW, id, todayW) !== 'projects');
    if (wIds.length && wIds.length === ids.length) return focusWidgetItems(ids, o);
    // 4차 13절: 접힌 영역·접힌 프로젝트 계층이면 필요한 부분을 펼친다
    let pre = state();
    for (const id of ids) {
      if (!pre.items[id]) continue;
      const area = canvasAreaOfItem(pre, id, store.today());
      if (area && pre.canvas.areas && pre.canvas.areas.collapsed && pre.canvas.areas.collapsed[area]) {
        store.setAreaCollapsed(area, false);
        pre = state();
      }
      for (const n of Object.values(pre.canvas.nodes)) {
        if (!n.collapsed) continue;
        const desc = new Set([n.itemId]);
        const stack = getChildrenIds(pre, n.itemId).slice();
        while (stack.length) {
          const c = stack.pop();
          if (desc.has(c)) continue;
          desc.add(c);
          for (const cc of getChildrenIds(pre, c)) stack.push(cc);
        }
        if (desc.has(id)) {
          store.setNodeCollapsed(n.id, false);
          pre = state();
        }
      }
    }
    const s = state();
    const targetItems = new Set();
    const addItemWithDesc = (id) => {
      if (!id || !s.items[id] || targetItems.has(id)) return;
      targetItems.add(id);
      for (const cid of getChildrenIds(s, id)) addItemWithDesc(cid);
    };
    ids.forEach(addItemWithDesc);
    if (!targetItems.size) return false;
    clearFocusState(true);
    const overrideNodes = new Set();
    const overrideStickies = new Set();
    for (const node of Object.values(s.canvas.nodes)) {
      if (targetItems.has(node.itemId)) overrideNodes.add(node.id);
    }
    // 4차 13절: 내부 체크리스트 항목이면 부모 노드로 이동한 뒤 해당 항목을 강조한다
    let checklistItemId = null;
    if (!overrideNodes.size) {
      for (const id of ids) {
        let cur = id;
        const seenP = new Set([cur]);
        for (let g = 0; g < 32; g += 1) {
          const ps = getParentIds(s, cur);
          if (!ps.length) break;
          const p = ps[0];
          if (seenP.has(p)) break;
          seenP.add(p);
          const pn = Object.values(s.canvas.nodes).find((n) => n.itemId === p);
          if (pn) {
            overrideNodes.add(pn.id);
            targetItems.add(p);
            checklistItemId = id;
            break;
          }
          cur = p;
        }
        if (overrideNodes.size) break;
      }
    }
    if (!overrideNodes.size) return false;
    for (const st of Object.values(s.stickies || {})) {
      if (st.attachedNodeId && overrideNodes.has(st.attachedNodeId)) overrideStickies.add(st.id);
    }
    // 관련 연결선: 대상 내부 연결 + (단일 작업이면) 상위로 이어지는 경로
    const nodeByItem = new Map(Object.values(s.canvas.nodes).map((n) => [n.itemId, n]));
    const edgeIds = new Set();
    const glowNodeIds = new Set(overrideNodes);
    for (const e of s.edges) {
      if (targetItems.has(e.from) && targetItems.has(e.to) && nodeByItem.has(e.from) && nodeByItem.has(e.to)) edgeIds.add(e.id);
    }
    const primaryItem = ids[0];
    const primaryIsProject = !!primaryItem && isProjectItem(s.items[primaryItem]);
    if (!primaryIsProject && primaryItem && !checklistItemId) {
      let cur = primaryItem;
      const seen = new Set([cur]);
      for (let guard = 0; guard < 32; guard += 1) {
        const parents = getParentIds(s, cur).filter((p) => nodeByItem.has(p));
        if (!parents.length) break;
        const p = parents[0];
        if (seen.has(p)) break;
        seen.add(p);
        const pn = nodeByItem.get(p);
        if (pn) {
          glowNodeIds.add(pn.id);
          for (const e of s.edges) if (e.type === 'parent_child' && e.from === p && e.to === cur) edgeIds.add(e.id);
        }
        cur = p;
      }
    }
    focusState = { overrideNodes, overrideStickies, edgeIds, glowNodeIds, glowStickyIds: overrideStickies, checklistItemId, timer: null, timer2: null };
    // 선택 동기화: 첫 대상 노드 선택
    const primaryNode = nodeByItem.get(primaryItem) || s.canvas.nodes[Array.from(overrideNodes)[0]];
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    if (primaryNode) selection.nodes.add(primaryNode.id);
    render();
    const reduce = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scheduleFade = (holdMs) => {
      if (!focusState) return;
      focusState.timer = setTimeout(() => {
        if (!focusState) return;
        nodeLayer.querySelectorAll('.focus-glow').forEach((n) => n.classList.add('is-fading'));
        stickyLayer.querySelectorAll('.focus-glow').forEach((n) => n.classList.add('is-fading'));
        edgeLayer.querySelectorAll('.edge-focus').forEach((n) => n.classList.add('is-fading'));
        nodeLayer.querySelectorAll('.node-sub.sub-glow').forEach((n) => n.classList.add('is-fading'));
        focusState.timer2 = setTimeout(() => {
          clearFocusState();
        }, reduce ? 60 : 500);
      }, holdMs);
    };
    if (o.glowOnly) {
      // 프로젝트 클릭 순간 강조 — 카메라 이동 없이 하위·연결선·부착 포스트잇만 일시적으로 글로우
      scheduleFade(reduce ? 1500 : 3000);
      return true;
    }
    // 카메라: 대상 + 부착 포스트잇 외곽에 맞춤(과도하게 낮은 줌 금지 · 최대 100%)
    const rects = [];
    for (const nid of overrideNodes) {
      const r = getNodeRect(nid);
      if (r) rects.push(r);
    }
    for (const sid of overrideStickies) {
      const st = s.stickies[sid];
      if (st) rects.push({ x: st.x, y: st.y, w: st.w, h: st.h });
    }
    if (rects.length) {
      const vr = viewport.getBoundingClientRect();
      const minX = Math.min.apply(null, rects.map((r) => r.x));
      const minY = Math.min.apply(null, rects.map((r) => r.y));
      const maxX = Math.max.apply(null, rects.map((r) => r.x + r.w));
      const maxY = Math.max.apply(null, rects.map((r) => r.y + r.h));
      const pad = 80;
      const bw = Math.max(1, maxX - minX);
      const bh = Math.max(1, maxY - minY);
      const fitZoom = Math.min((vr.width - pad * 2) / bw, (vr.height - pad * 2) / bh);
      const zoom = clamp(fitZoom, 0.55, 1);
      const panX = (vr.width - bw * zoom) / 2 - minX * zoom;
      const panY = (vr.height - bh * zoom) / 2 - minY * zoom;
      animateCamera({ zoom, panX, panY }, reduce ? 0 : 420);
      scheduleFade(reduce ? 1500 : 3000);
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* 21절 복사·붙여넣기 · 외부 텍스트 · 20절 단축키                       */
  /* ------------------------------------------------------------------ */

  function selectAllVisible() {
    const s = state();
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    for (const n of Object.values(s.canvas.nodes)) if (!isHiddenByGroup(n) && isRenderedNode(s, n)) selection.nodes.add(n.id);
    for (const st of Object.values(s.stickies || {})) if (!isStickyHidden(st)) selection.stickies.add(st.id);
    for (const wr of wsFreeRects()) { const wkid = wr.id && wr.id.indexOf('ws:') === 0 ? wr.id.slice(3) : null; if (wkid) selection.widgets.add(wkid); }
    updateSelectionClasses();
    renderEdges();
    renderMinimap();
    renderQuickbar();
  }
  function copySelection() {
    const nodeIds = Array.from(selection.nodes);
    const stickyIds = Array.from(selection.stickies);
    if (!nodeIds.length && !stickyIds.length) return false;
    const payload = store.copyPayload(nodeIds, stickyIds);
    if (!payload) return false;
    clipboard = { payload, text: payload.text || '' };
    clipboardAt = Date.now();
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText && payload.text) {
        navigator.clipboard.writeText(payload.text).catch(() => {});
      }
    } catch (e) {
      /* 클립보드 쓰기 불가 시 내부 클립보드만 사용 */
    }
    if (ui && ui.toast) ui.toast(`복사됨 — 노드 ${nodeIds.length}개${stickyIds.length ? ` · 포스트잇 ${stickyIds.length}개` : ''}`);
    return true;
  }
  function cutSelection() {
    if (!copySelection()) return false;
    const s = state();
    const itemIds = Array.from(selection.nodes).map((nid) => s.canvas.nodes[nid] && s.canvas.nodes[nid].itemId).filter(Boolean);
    const stickyIds = Array.from(selection.stickies);
    store.beginBatch('잘라내기');
    try {
      if (itemIds.length) store.deleteItems(itemIds, { label: '잘라내기', withDescendants: true });
      // r17 P0.1: 메모 포스트잇은 원본 메모까지 함께 잘라낸다(잘라내기 = 복사 후 삭제)
      {
        const sCut = state();
        const noteCut = stickyIds.filter((sid) => isNoteSticky(sCut, sid));
        const legacyCut = stickyIds.filter((sid) => !isNoteSticky(sCut, sid));
        if (noteCut.length) store.deleteItems(noteCut, { label: '잘라내기' });
        for (const sid of legacyCut) store.deleteSticky(sid);
      }
    } finally {
      store.endBatch();
    }
    selection.nodes.clear();
    selection.stickies.clear();
    render();
    if (ui && ui.toast) ui.toast('잘라냈어요 · Ctrl+V 로 붙여넣기 (Ctrl+Z 로 되돌리기)');
    return true;
  }
  function duplicateSelection() {
    const nodeIds = Array.from(selection.nodes);
    const stickyIds = Array.from(selection.stickies);
    if (!nodeIds.length && !stickyIds.length) return false;
    const payload = store.copyPayload(nodeIds, stickyIds);
    if (!payload) return false;
    const res = store.pastePayload(payload, { sizes: layoutSizesObj(), label: '복제' });
    if (!res || !res.ok) return false;
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    res.nodeIds.forEach((id) => selection.nodes.add(id));
    res.stickyIds.forEach((id) => selection.stickies.add(id));
    render();
    if (ui && ui.toast) ui.toast(`복제됨 — 노드 ${res.nodeIds.length}개 (새 ID · 연결 유지)`);
    return true;
  }
  function pasteInternal(opts) {
    if (!clipboard || !clipboard.payload) return false;
    const o = opts || {};
    const res = store.pastePayload(clipboard.payload, { sizes: layoutSizesObj(), at: o.world || undefined, label: '붙여넣기' });
    if (!res || !res.ok) return false;
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    res.nodeIds.forEach((id) => selection.nodes.add(id));
    res.stickyIds.forEach((id) => selection.stickies.add(id));
    render();
    if (ui && ui.toast) ui.toast(`붙여넣기 — 노드 ${res.nodeIds.length}개${res.stickyIds.length ? ` · 포스트잇 ${res.stickyIds.length}개` : ''}`);
    return true;
  }
  function resolvePasteTarget(point) {
    const s = state();
    if (point && Number.isFinite(point.x)) {
      const over = document.elementFromPoint(point.x, point.y);
      if (over && over.closest) {
        const stickyEl = over.closest('.sticky[data-sticky-id]');
        if (stickyEl) return { target: 'sticky', stickyId: stickyEl.dataset.stickyId };
        const nodeEl = over.closest('#node-layer .node[data-node-id]');
        if (nodeEl) {
          const n = s.canvas.nodes[nodeEl.dataset.nodeId];
          const it = n && s.items[n.itemId];
          if (isProjectItem(it)) return { target: 'project', parentItemId: it.id };
          return { target: 'canvas' };
        }
        // 21-2절: 빈 캔버스 위에서 붙여넣으면 선택 상태와 무관하게 독립 작업 노드로 만든다
        if (viewport && viewport.contains && viewport.contains(over)) return { target: 'canvas' };
      }
    }
    if (selection.stickies.size === 1 && !selection.nodes.size) return { target: 'sticky', stickyId: Array.from(selection.stickies)[0] };
    if (selection.nodes.size === 1) {
      const n = s.canvas.nodes[Array.from(selection.nodes)[0]];
      const it = n && s.items[n.itemId];
      if (isProjectItem(it)) return { target: 'project', parentItemId: it.id };
    }
    return { target: 'canvas' };
  }
  function doPasteLines(lines, opts) {
    const o = opts || {};
    const point = o.point || lastPointer;
    const tgt = resolvePasteTarget(point);
    let at;
    if (point && Number.isFinite(point.x)) {
      const w = screenToWorld(point.x, point.y);
      at = { x: w.x - 20, y: w.y - 20 };
    } else {
      const r = viewport.getBoundingClientRect();
      const w = screenToWorld(r.left + r.width / 2 - 160, r.top + r.height / 2 - 50);
      at = { x: w.x, y: w.y };
    }
    const res = store.pasteLines(lines, Object.assign({}, tgt, { at, sizes: layoutSizesObj(), nodeW: 320, nodeH: 110, label: '텍스트 붙여넣기' }));
    if (res && res.ok && res.count) {
      if (res.nodeIds.length) {
        selection.nodes.clear();
        selection.stickies.clear();
        selection.edges.clear();
        res.nodeIds.forEach((id) => selection.nodes.add(id));
      }
      render();
      const where = tgt.target === 'project' ? '프로젝트 체크리스트로' : tgt.target === 'sticky' ? '포스트잇 메모로' : '새 작업 노드로';
      if (ui && ui.toast) ui.toast(`${res.count}개 항목을 붙여넣었어요 · ${where} (Ctrl+Z 한 번에 취소)`);
    } else if (ui && ui.toast) ui.toast((res && res.reason) || '붙여넣지 못했어요.', 'warn');
    return !!(res && res.ok);
  }
  function pasteExternalText(text, opts) {
    const o = opts || {};
    const lines = parseExternalTextLines(text, { today: store.today() });
    if (!lines.length) return false;
    if (lines.length > 30 && ui && ui.confirm) {
      ui.confirm({
        title: `텍스트 ${lines.length}줄을 붙여넣을까요?`,
        message: `한 번에 ${lines.length}개의 작업/체크리스트 항목이 만들어집니다. Ctrl+Z 로 한 번에 취소할 수 있어요.`,
        confirmLabel: '붙여넣기',
        onConfirm: () => doPasteLines(lines, o),
      });
      return true;
    }
    return doPasteLines(lines, o);
  }
  function pasteFromMenu(clientX, clientY) {
    if (clipboard && clipboard.payload) {
      const w = screenToWorld(clientX, clientY);
      return pasteInternal({ world: { x: w.x - 20, y: w.y - 20 } });
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard
          .readText()
          .then((t) => {
            if (t && t.trim()) pasteExternalText(t, { point: { x: clientX, y: clientY } });
            else if (ui && ui.toast) ui.toast('붙여넣을 내용이 없어요.');
          })
          .catch(() => {
            if (ui && ui.toast) ui.toast('클립보드를 읽을 수 없어요 — Ctrl+V 로 붙여넣어 주세요.', 'warn');
          });
        return true;
      }
    } catch (e) {
      /* 무시 */
    }
    if (ui && ui.toast) ui.toast('붙여넣을 내용이 없어요.');
    return false;
  }
  function onDocumentPaste(e) {
    const t = e.target;
    if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"], #inline-editor, #question-popup, #search-overlay, #settings-popup, #mobile-view')) return;
    if (document.body.classList.contains('today-mode') || document.body.classList.contains('mobile-mode')) return;
    const text = e.clipboardData && typeof e.clipboardData.getData === 'function' ? e.clipboardData.getData('text/plain') : '';
    if (clipboard && clipboard.payload && Date.now() - clipboardAt < 3000 && (!text || text.trim() === String(clipboard.text || '').trim())) {
      e.preventDefault();
      pasteInternal();
      return;
    }
    if (!text || !text.trim()) return;
    e.preventDefault();
    pasteExternalText(text, {});
  }

  /* ---- 8절 생성 공통 — 즉시 제목 입력 + 취소 시 임시 노드·연결 미생성 ---- */
  function beginCreatedNodeTitle(nodeId, chain) {
    // 포스트잇 입력 중이었다면 먼저 저장해 포커스가 뺏기지 않게 한다(새 노드 제목 입력 보호)
    if (stickyEdit) commitPendingStickyEdits();
    editing = { nodeId, kind: 'title', chain: !!chain, createdNew: true };
    render();
  }
  function createChildAt(parentNodeId) {
    const pn = state().canvas.nodes[parentNodeId];
    const pi = pn && state().items[pn.itemId];
    if (!pn || !pi) return null;
    const pos = computeBranchNodePosition(state(), parentNodeId, { sizes });
    if (!pos) return null;
    store.beginBatch('하위 작업 추가');
    const r = store.addSubtask(pi.id, '새 작업');
    if (!r.ok) {
      store.cancelBatch();
      if (ui && ui.toast) ui.toast(r.reason || '하위 작업을 만들지 못했어요.', 'warn');
      return null;
    }
    const node = store.placeOnCanvas(r.item.id, pos.x, pos.y, { label: '하위 작업 추가' });
    if (!node) {
      store.cancelBatch();
      return null;
    }
    selection.nodes.clear();
    selection.edges.clear();
    selection.stickies.clear();
    selection.nodes.add(node.id);
    beginCreatedNodeTitle(node.id, false);
    return node;
  }
  function cancelCreatedEdit(nodeId) {
    suppressEditBlur = true;
    try {
      store.cancelBatch();
      selection.nodes.delete(nodeId);
      editing = null;
      render();
    } finally {
      suppressEditBlur = false;
    }
  }
  function startTitleEdit(nodeId) {
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    editing = { nodeId, kind: 'title', chain: false };
    renderNodes();
    focusEditor();
  }

  /* ------------------------ context menu (right click) --------------------- */

  let ctxMenu = null;

  function hideContextMenu() {
    if (ctxMenu && ctxMenu.parentElement) ctxMenu.parentElement.removeChild(ctxMenu);
    ctxMenu = null;
  }

  function showContextMenu(clientX, clientY) {
    hideContextMenu();
    const menu = document.createElement('div');
    menu.id = 'canvas-context-menu';
    menu.className = 'canvas-context-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML =
      '<button type="button" class="ctx-item" role="menuitem" data-ctx-action="new-task">＋ 새 작업</button>' +
      '<button type="button" class="ctx-item" role="menuitem" data-ctx-action="new-project">▣ 새 프로젝트</button>' +
      '<button type="button" class="ctx-item" role="menuitem" data-ctx-action="new-sticky">▤ 새 포스트잇</button>' +
      '<button type="button" class="ctx-item" role="menuitem" data-ctx-action="paste">⎘ 붙여넣기</button>' +
      '<div class="ctx-sep" aria-hidden="true"></div>' +
      '<button type="button" class="ctx-item" role="menuitem" data-ctx-action="align-inner" title="루트 위치는 그대로 두고 하위 노드·선만 정리">▤ 내부 정렬</button>' +
      '<button type="button" class="ctx-item" role="menuitem" data-ctx-action="auto-arrange" title="큰 틀 위치까지 캔버스 전체 정리">▦ 전체 정렬</button>';
    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 172;
    const mh = menu.offsetHeight || 190;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    menu.style.left = Math.max(8, Math.min(clientX, vw - mw - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(clientY, vh - mh - 8)) + 'px';
    menu._client = { x: clientX, y: clientY };
    ctxMenu = menu;
  }

  /* ---- r32: 노드 우클릭 메뉴 + 캔버스 위젯 할 일 행 우클릭 메뉴 ---- */
  let nodeMenuEl = null; // { el, nodeId }
  let rowMenuEl = null;  // { el, itemId }

  function hideNodeMenu() {
    if (nodeMenuEl && nodeMenuEl.el && nodeMenuEl.el.parentElement) nodeMenuEl.el.parentElement.removeChild(nodeMenuEl.el);
    nodeMenuEl = null;
  }
  function hideRowMenu() {
    if (rowMenuEl && rowMenuEl.el && rowMenuEl.el.parentElement) rowMenuEl.el.parentElement.removeChild(rowMenuEl.el);
    rowMenuEl = null;
  }
  function placeCtxMenu(menu, clientX, clientY) {
    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 210;
    const mh = menu.offsetHeight || 230;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    menu.style.left = Math.max(8, Math.min(clientX, vw - mw - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(clientY, vh - mh - 8)) + 'px';
  }

  function showNodeMenu(nodeId, clientX, clientY) {
    hideNodeMenu(); hideRowMenu(); hideContextMenu();
    const n = state().canvas.nodes[nodeId];
    const it = n && state().items[n.itemId];
    if (!n || !it) return;
    const isProj = isProjectItem(it);
    const isNote = it.type === 'note';
    const isTask = it.type === 'task';
    const rows = [];
    if (isTask && !isProj) rows.push(['convert-project', '▣ 프로젝트로 변환']);
    if (isProj) rows.push(['convert-task', '□ 일반 작업으로 변환']);
    if (isTask) rows.push(['convert-sticky', '▤ 포스트잇으로 변환']);
    if (isNote) rows.push(['convert-task-note', '↗ 할 일로 변환']);
    rows.push(['-']);
    rows.push(['detail', '✎ 상세 편집']);
    if (isTask) rows.push(['add-sub', '＋ 하위 작업 추가']);
    rows.push(['lock', n.locked ? '🔓 위치 잠금 해제' : '🔒 위치 잠금']);
    rows.push(['-']);
    rows.push(['delete', '🗑 삭제']);
    const menu = el('div', 'canvas-context-menu node-context-menu', { id: 'node-context-menu', role: 'menu', 'aria-label': '노드 메뉴' });
    menu.innerHTML = rows.map(([k, label]) => (k === '-' ? '<div class="ctx-sep" aria-hidden="true"></div>' : `<button type="button" class="ctx-item${k === 'delete' ? ' ctx-danger' : ''}" role="menuitem" data-node-menu="${k}">${label}</button>`)).join('');
    placeCtxMenu(menu, clientX, clientY);
    nodeMenuEl = { el: menu, nodeId };
  }

  function handleNodeMenuAction(act, nodeId) {
    const n = state().canvas.nodes[nodeId];
    const it = n && state().items[n.itemId];
    hideNodeMenu();
    if (!n || !it) return;
    const undoToast = (msg) => {
      if (!ui || !ui.toast) return;
      ui.toast(msg, 'success', { actionLabel: '실행 취소', onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('변환을 되돌렸어요.'); } });
    };
    if (act === 'convert-project') {
      store.beginBatch('프로젝트로 변환');
      let res;
      try {
        // r40: 변환은 그 자리에서만 — 프로젝트 전체 자동 정렬을 호출하지 않는다
        res = store.convertNodeToProject(nodeId);
      } finally { store.endBatch(); }
      if (res && res.ok) {
        selection.nodes.clear(); selection.edges.clear(); selection.stickies.clear(); selection.widgets.clear();
        selection.nodes.add(nodeId);
        render();
        undoToast(`‘${it.title}’을(를) 프로젝트로 변환했어요 · 홈 진행 중 프로젝트에 바로 반영됩니다`);
      } else if (ui && ui.toast) ui.toast((res && res.reason) || '프로젝트로 변환하지 못했어요.', 'warn');
      return;
    }
    if (act === 'convert-task') {
      store.beginBatch('일반 작업으로 변환');
      let res;
      try { res = store.convertProjectToTask(nodeId); } finally { store.endBatch(); }
      if (res && res.ok) {
        render();
        undoToast(`‘${it.title}’을(를) 일반 작업으로 변환했어요`);
      } else if (ui && ui.toast) ui.toast((res && res.reason) || '일반 작업으로 변환하지 못했어요.', 'warn');
      return;
    }
    if (act === 'convert-sticky') {
      const res = store.convertNodeToSticky(nodeId);
      if (res && res.ok) {
        selection.nodes.clear(); selection.stickies.clear(); selection.edges.clear();
        render();
        if (ui && ui.toast) ui.toast(`‘${it.title}’을(를) 포스트잇으로 변환했어요`, 'success', { actionLabel: '실행 취소', onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('변환을 되돌렸어요.'); } });
      } else if (ui && ui.toast) ui.toast((res && res.reason) || '포스트잇으로 변환하지 못했어요.', 'warn');
      return;
    }
    if (act === 'convert-task-note') {
      store.convertNoteToTask(it.id);
      render();
      if (ui && ui.toast) ui.toast('메모를 할 일로 전환했어요. 같은 itemId 라서 리스트·캔버스에 즉시 반영됩니다.');
      return;
    }
    if (act === 'detail') {
      if (ui && ui.openInlineEditor) ui.openInlineEditor(it.id, 'node', nodeId);
      return;
    }
    if (act === 'add-sub') {
      selection.nodes.clear(); selection.nodes.add(nodeId);
      editing = { nodeId, kind: 'subtask', chain: true };
      renderNodes();
      focusEditor();
      return;
    }
    if (act === 'lock') { store.setNodeLocked(nodeId, !n.locked); return; }
    if (act === 'delete') {
      if (nodeClickTimer) { clearTimeout(nodeClickTimer); nodeClickTimer = null; }
      selection.nodes.clear(); selection.edges.clear(); selection.stickies.clear(); selection.widgets.clear();
      selection.nodes.add(nodeId);
      updateSelectionClasses();
      selectionActions().deleteNodesData();
      return;
    }
  }

  function applyWsRowDue(itemId, dateStr) {
    const it = state().items[itemId];
    if (!it) return;
    const cur = effectiveDueAt(it) || null;
    if ((dateStr || null) === cur) return;
    const res = store.updateItemProperties(itemId, { dueAt: dateStr || null, scheduledAt: null }, { label: dateStr ? '마감일 설정' : '마감일 지우기' });
    if (!res || !res.ok) {
      if (ui && ui.toast) ui.toast((res && res.reason) || '날짜를 바꾸지 못했어요.', 'warn');
      return;
    }
    render();
    if (ui && ui.toast) {
      ui.toast(dateStr ? `‘${it.title}’ 마감일을 ${dateStr}(으)로 설정했어요.` : `‘${it.title}’ 마감일을 지웠어요(미정).`, 'success', {
        actionLabel: '실행 취소',
        onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('마감일 변경을 되돌렸어요.'); },
      });
    }
  }

  function showRowMenu(itemId, clientX, clientY) {
    hideRowMenu(); hideNodeMenu(); hideContextMenu();
    const it = state().items[itemId];
    if (!it) return;
    const cur = effectiveDueAt(it) || '';
    const menu = el('div', 'canvas-context-menu row-context-menu', { id: 'ws-row-menu', role: 'menu', 'aria-label': '할 일 메뉴', 'data-row-item': itemId });
    menu.innerHTML =
      '<div class="ctx-menu-title">마감일(D-day) 설정</div>' +
      '<div class="ctx-date-row">' +
      '<button type="button" class="ctx-chip" role="menuitem" data-row-menu="due-today">오늘</button>' +
      '<button type="button" class="ctx-chip" role="menuitem" data-row-menu="due-tomorrow">내일</button>' +
      '<button type="button" class="ctx-chip" role="menuitem" data-row-menu="due-clear">날짜 지우기(미정)</button>' +
      '</div>' +
      `<label class="ctx-date-label">날짜 선택 <input type="date" class="ctx-date-input" data-row-date="1" value="${escapeHtml(cur)}" aria-label="마감일 날짜 선택" /></label>` +
      '<div class="ctx-sep" aria-hidden="true"></div>' +
      '<button type="button" class="ctx-item" role="menuitem" data-row-menu="rename">이름 수정</button>' +
      `<button type="button" class="ctx-item" role="menuitem" data-row-menu="important">${it.important ? '★ 중요 해제' : '☆ 중요 표시'}</button>` +
      '<button type="button" class="ctx-item" role="menuitem" data-row-menu="detail">상세 편집</button>' +
      '<div class="ctx-sep" aria-hidden="true"></div>' +
      '<button type="button" class="ctx-item ctx-danger" role="menuitem" data-row-menu="delete">삭제</button>';
    placeCtxMenu(menu, clientX, clientY);
    rowMenuEl = { el: menu, itemId };
    const dateInp = menu.querySelector('.ctx-date-input');
    if (dateInp) {
      dateInp.addEventListener('change', () => {
        const val = String(dateInp.value || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
        hideRowMenu();
        applyWsRowDue(itemId, val);
      });
      dateInp.addEventListener('click', (ev) => ev.stopPropagation());
    }
  }

  function startWsRowRename(itemId) {
    const it = state().items[itemId];
    if (!it) return;
    const row = root.querySelector(`.ws-item[data-ws-item="${itemId}"]`);
    const titleBtn = row && row.querySelector('.ws-item-title');
    if (!row || !titleBtn) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'ws-item-rename';
    inp.value = it.title;
    inp.setAttribute('data-ws-rename', itemId);
    inp.setAttribute('aria-label', '제목 수정');
    inp.setAttribute('autocomplete', 'off');
    titleBtn.replaceWith(inp);
    let closed = false;
    const finish = (save) => {
      if (closed) return;
      closed = true;
      const cur = state().items[itemId];
      const val = String(inp.value || '').trim();
      if (save && cur && val && val !== cur.title) {
        store.updateItem(itemId, { title: val }, { label: '제목 수정' });
        if (ui && ui.toast) ui.toast('제목을 수정했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      }
      renderWidgets(true);
    };
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (ev) => ev.stopPropagation());
    inp.focus();
    if (inp.select) inp.select();
  }

  /* ---- 위젯 예정 날짜 박스 클릭 → 그 날짜 그룹 전체 마감일 변경 (r32 · r34 네이티브 픽커) ---- */
  let wsDatePopEl = null;
  let wsDatePickEl = null;
  function hideWsDatePop() {
    if (wsDatePopEl && wsDatePopEl.parentElement) wsDatePopEl.parentElement.removeChild(wsDatePopEl);
    wsDatePopEl = null;
  }
  function hideWsDatePick() {
    if (wsDatePickEl && wsDatePickEl.parentElement) wsDatePickEl.parentElement.removeChild(wsDatePickEl);
    wsDatePickEl = null;
  }
  /** r34: 날짜 박스 클릭 → 중간 팝오버 없이 날짜 박스 아래 <input type=date> 를 띄우고 showPicker() 로 달력을 한 번에 연다.
   *       showPicker 미지원·차단 환경은 기존 팝오버(openWsDatePop)로 폴백. */
  function openWsDatePicker(boxEl, dateStr) {
    hideWsDatePop();
    hideWsDatePick();
    if (!boxEl || !dateStr) return;
    const br = boxEl.getBoundingClientRect ? boxEl.getBoundingClientRect() : { left: 0, bottom: 0, width: 120, height: 32 };
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    const width = 150;
    const inp = document.createElement('input');
    inp.type = 'date';
    inp.className = 'date-native-pick ws-date-native';
    inp.value = dateStr;
    inp.setAttribute('data-ws-date-picker', dateStr);
    inp.setAttribute('aria-label', '예정 날짜 변경');
    inp.setAttribute('title', '예정 날짜 변경');
    inp.style.left = Math.max(8, Math.min(br.left, vw - width - 8)) + 'px';
    inp.style.top = Math.max(8, Math.min(br.bottom + 6, vh - 44)) + 'px';
    inp.style.width = width + 'px';
    let done = false;
    const finish = (apply) => {
      if (done) return;
      const val = String(inp.value || '');
      done = true;
      hideWsDatePick();
      if (apply && /^\d{4}-\d{2}-\d{2}$/.test(val) && val !== dateStr) applyWsDateGroupChange(dateStr, val);
    };
    inp.addEventListener('change', () => finish(true));
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); finish(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); }
    });
    inp.addEventListener('click', (ev) => ev.stopPropagation());
    inp.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    inp.addEventListener('blur', () => setTimeout(() => { if (!done && !inp.matches(':focus')) finish(true); }, 0));
    document.body.appendChild(inp);
    wsDatePickEl = inp;
    try { inp.focus(); } catch (e) { /* 무시 */ }
    if (typeof inp.showPicker === 'function') {
      try { inp.showPicker(); }
      catch (err) { done = true; hideWsDatePick(); openWsDatePop(boxEl, dateStr); }
    } else {
      done = true;
      hideWsDatePick();
      openWsDatePop(boxEl, dateStr);
    }
  }
  function openWsDatePop(boxEl, dateStr) {
    hideWsDatePop();
    if (!boxEl || !dateStr) return;
    const pop = el('div', 'date-edit-pop ws-date-pop', { role: 'dialog', 'aria-label': '예정 날짜 변경' });
    const groupItems = (buildUnifiedLeftModel(state(), store.today()).upcoming || []).filter((i) => effectiveDueAt(i) === dateStr);
    pop.innerHTML = `<div class="dep-title">예정 날짜 변경</div>` +
      `<label class="dep-row">날짜 <input type="date" class="dep-input" value="${escapeHtml(dateStr)}" aria-label="새 예정 날짜" /></label>` +
      `<div class="dep-actions"><button type="button" class="dep-apply">적용</button><button type="button" class="dep-cancel">취소</button></div>` +
      `<div class="dep-hint">${groupItems.length}개 작업의 예정 날짜를 한 번에 바꿉니다.</div>`;
    document.body.appendChild(pop);
    const br = boxEl.getBoundingClientRect();
    const pw = pop.offsetWidth || 220, ph = pop.offsetHeight || 120;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    pop.style.left = Math.max(8, Math.min(br.left, vw - pw - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(br.bottom + 6, vh - ph - 8)) + 'px';
    wsDatePopEl = pop;
    const inp = pop.querySelector('.dep-input');
    const apply = () => {
      const val = String(inp && inp.value || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) { if (ui && ui.toast) ui.toast('날짜를 선택해 주세요.', 'warn'); return; }
      hideWsDatePop();
      applyWsDateGroupChange(dateStr, val);
    };
    const aBtn = pop.querySelector('.dep-apply');
    const cBtn = pop.querySelector('.dep-cancel');
    if (aBtn) aBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); apply(); });
    if (cBtn) cBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); hideWsDatePop(); });
    if (inp) {
      inp.addEventListener('click', (ev) => ev.stopPropagation());
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); apply(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); hideWsDatePop(); }
      });
      try { inp.focus(); } catch (err) { /* 무시 */ }
    }
  }
  function applyWsDateGroupChange(oldDate, newDate) {
    if (!oldDate || !newDate || oldDate === newDate) return;
    const today = store.today();
    const targets = (buildUnifiedLeftModel(state(), today).upcoming || []).filter((i) => effectiveDueAt(i) === oldDate);
    if (!targets.length) return;
    const ids = targets.map((i) => i.id);
    store.beginBatch('예정 날짜 변경');
    let okCount = 0;
    try {
      for (const id of ids) {
        const res = store.updateItemProperties(id, { dueAt: newDate, scheduledAt: null }, { label: '예정 날짜 변경' });
        if (res && res.ok) okCount += 1;
      }
    } finally { store.endBatch(); }
    render();
    if (ui && ui.toast) {
      ui.toast(`예정 날짜를 ${oldDate} → ${newDate}(으)로 바꿨어요 (${okCount}개)`, 'success', {
        actionLabel: '실행 취소',
        onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('예정 날짜 변경을 되돌렸어요.'); },
      });
    }
  }

  function onViewportContextMenu(e) {
    if (e.target && e.target.closest && e.target.closest('#selection-bar')) return;
    // Ctrl/Cmd 박스 선택 중(또는 Ctrl+드래그 직후)에는 브라우저 컨텍스트 메뉴가 끼어들지 않게 한다.
    if ((drag && drag.kind === 'marquee') || Date.now() - lastMarqueeEndAt < 400) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    const t = e.target;
    if (!t || !t.closest) return;
    // r32: 캔버스 위젯 할 일 행 우클릭 → 행 컨텍스트 메뉴만 연다(위젯 배율 전환·위젯 메뉴로 절대 전파 금지)
    const wsRowCtx = t.closest('.ws-item');
    if (wsRowCtx && wsRowCtx.dataset.wsItem) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      if (typeof e.stopPropagation === 'function') e.stopPropagation();
      showRowMenu(wsRowCtx.dataset.wsItem, e.clientX, e.clientY);
      return;
    }
    // r32: 위젯 본문(행이 아닌 영역·입력 등) 우클릭은 배율 전환/위젯 메뉴를 열지 않는다
    if (t.closest('.ws-w-body') && !t.closest('.ws-w-head')) return;
    // r16: 캔버스 위젯(헤더/카드) 우클릭 → 화면 고정 ↔ 캔버스 배율 연동 전환
    const wElCtx = t.closest('.ws-widget');
    if (wElCtx && wElCtx.dataset.widgetId) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      const wid = wElCtx.dataset.widgetId;
      const wsNow = workspaceOf(state());
      const ww = wsNow.widgets[wid];
      if (!ww) return;
      const next = !ww.zoomLinked;
      const curEl = findWidgetEl(wid);
      const v = currentView();
      let patch;
      if (next) {
        // 화면 좌표 → 월드 좌표로 변환해 옮긴다
        const vpr = viewport.getBoundingClientRect();
        const lx = parseFloat(curEl && curEl.style.left) || 0;
        const ly = parseFloat(curEl && curEl.style.top) || 0;
        patch = { zoomLinked: true, x: Math.round((lx - v.panX) / v.zoom), y: Math.round((ly - v.panY) / v.zoom) };
      } else {
        const vpr = viewport.getBoundingClientRect();
        const vw = vpr.width || 1000, vh = vpr.height || 700;
        patch = { zoomLinked: false, x: Math.max(0, Math.min(vw - 80, Math.round(ww.x * v.zoom + v.panX))), y: Math.max(0, Math.min(vh - 48, Math.round(ww.y * v.zoom + v.panY))) };
      }
      store.setWidgetState(wid, patch, { label: next ? '캔버스 배율 연동 켜기' : '화면 고정으로 전환' });
      if (ui && ui.toast) ui.toast(next ? `‘${WS_WIDGET_TITLE[wid] || wid}’ 위젯을 캔버스 배율에 연동했어요.` : `‘${WS_WIDGET_TITLE[wid] || wid}’ 위젯을 화면에 고정했어요.`);
      return;
    }
    if (t.closest('.zoom-controls, .minimap, .canvas-legend, .canvas-empty, .connect-guide, #edge-menu, #node-quickbar, #snap-guides, input, textarea, select')) return;
    // r32: 캔버스 노드 우클릭 → 노드 컨텍스트 메뉴(프로젝트/포스트잇 변환·상세 편집·하위 작업·잠금·삭제)
    const nodeCtx = t.closest('#node-layer .node[data-node-id]');
    if (nodeCtx) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      showNodeMenu(nodeCtx.dataset.nodeId, e.clientX, e.clientY);
      return;
    }
    const onNode = false;
    if (!onNode && !isEmptyCanvasTarget(t)) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    showContextMenu(e.clientX, e.clientY);
  }

  function onDocumentPointerDownForMenu(e) {
    if (linkMenuEl) {
      if (e.target && linkMenuEl.contains && linkMenuEl.contains(e.target)) return;
      applyLinkChoice('cancel');
    }
    if (incorporateMenuEl) {
      if (e.target && incorporateMenuEl.contains && incorporateMenuEl.contains(e.target)) return;
      applyIncorporateChoice('cancel');
    }
    if (nodeMenuEl) {
      if (e.target && nodeMenuEl.el.contains && nodeMenuEl.el.contains(e.target)) return;
      hideNodeMenu();
    }
    if (rowMenuEl) {
      if (e.target && rowMenuEl.el.contains && rowMenuEl.el.contains(e.target)) return;
      hideRowMenu();
    }
    if (wsDatePopEl) {
      if (e.target && wsDatePopEl.contains && wsDatePopEl.contains(e.target)) return;
      hideWsDatePop();
    }
    if (wsDatePickEl && e.target !== wsDatePickEl) hideWsDatePick();
    if (!ctxMenu) return;
    if (e.target && ctxMenu.contains && ctxMenu.contains(e.target)) return;
    hideContextMenu();
  }
  function onDocumentClickForMenu(e) {
    const t = e.target;
    const lbtn = t && t.closest ? t.closest('[data-link-choice]') : null;
    if (lbtn && linkMenuEl) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      applyLinkChoice(lbtn.dataset.linkChoice);
      return;
    }
    const ibtn = t && t.closest ? t.closest('[data-incorporate-choice]') : null;
    if (ibtn && incorporateMenuEl) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      applyIncorporateChoice(ibtn.dataset.incorporateChoice);
      return;
    }
    const btn = t && t.closest ? t.closest('[data-ctx-action]') : null;
    // r32: 노드 우클릭 메뉴
    const nbtn = t && t.closest ? t.closest('[data-node-menu]') : null;
    if (nbtn && nodeMenuEl) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      handleNodeMenuAction(nbtn.dataset.nodeMenu, nodeMenuEl.nodeId);
      return;
    }
    // r32: 캔버스 위젯 할 일 행 우클릭 메뉴
    const rbtn = t && t.closest ? t.closest('button[data-row-menu]') : null;
    if (rbtn && rowMenuEl) {
      if (typeof e.preventDefault === 'function') e.preventDefault();
      const itemId = rowMenuEl.itemId;
      const act = rbtn.dataset.rowMenu;
      const it = state().items[itemId];
      hideRowMenu();
      if (!it) return;
      if (act === 'due-today') applyWsRowDue(itemId, store.today());
      else if (act === 'due-tomorrow') applyWsRowDue(itemId, addDaysStr(store.today(), 1));
      else if (act === 'due-clear') applyWsRowDue(itemId, null);
      else if (act === 'rename') startWsRowRename(itemId);
      else if (act === 'important') {
        store.toggleImportant(itemId);
        if (ui && ui.toast) ui.toast(it.important ? '중요 표시를 껐어요.' : '중요 작업으로 표시했어요.');
      } else if (act === 'detail') {
        if (ui && ui.openInlineEditor) ui.openInlineEditor(itemId, 'widget');
      } else if (act === 'delete') {
        deleteWidgetItem(itemId);
      }
      return;
    }
    if (!btn || !ctxMenu) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    const pos = ctxMenu._client || { x: 0, y: 0 };
    hideContextMenu();
    const act = btn.dataset.ctxAction;
    if (act === 'new-task' || act === 'new-list') {
      api.createNodeAt(pos.x + 10, pos.y + 6, { chain: false, label: '새 작업' });
    } else if (act === 'new-project') {
      api.createProjectAt(pos.x + 10, pos.y + 6);
    } else if (act === 'new-sticky') {
      api.createStickyAt(pos.x + 10, pos.y + 6);
      if (ui && ui.toast) ui.toast('새 포스트잇을 만들었어요. 항목을 입력해 보세요.');
    } else if (act === 'paste') {
      pasteFromMenu(pos.x + 10, pos.y + 6);
    } else if (act === 'align-inner') {
      api.alignSubtreesInPlace();
    } else if (act === 'auto-arrange') {
      api.runAutoArrange();
    }
  }
  function onDocumentKeyForMenu(e) {
    if (e.key === 'Escape' && linkMenuEl) applyLinkChoice('cancel');
    if (e.key === 'Escape' && incorporateMenuEl) applyIncorporateChoice('cancel');
    if (e.key === 'Escape' && ctxMenu) hideContextMenu();
    if (e.key === 'Escape' && nodeMenuEl) hideNodeMenu();
    if (e.key === 'Escape' && rowMenuEl) hideRowMenu();
    if (e.key === 'Escape' && wsDatePopEl) hideWsDatePop();
    if (e.key === 'Escape' && wsDatePickEl) hideWsDatePick();
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('pointerdown', onDocumentPointerDownForMenu, true);
    document.addEventListener('click', onDocumentClickForMenu);
    document.addEventListener('keydown', onDocumentKeyForMenu);
  }

  /* ------------------------ quick create / branch node -------------------- */

  function startQuickCreate(nodeId) {
    // Tree Todo 흐름: 제목 입력 → Enter → 바로 첫 하위 작업 입력 → Enter 연속 추가
    editing = { nodeId, kind: 'title', chain: true };
    renderNodes();
    focusEditor();
  }

  function branchSubtaskToNode(nodeId, childItemId) {
    const parentNode = state().canvas.nodes[nodeId];
    const child = state().items[childItemId];
    if (!parentNode || !child) return null;
    const existingId = nodeIdOfItem(childItemId);
    if (existingId) {
      selectAndFocusNode(existingId);
      if (ui && ui.toast) ui.toast(`‘${child.title}’은(는) 이미 캔버스에 있어요 — 해당 노드로 이동했습니다.`);
      return existingId;
    }
    const pos = computeBranchNodePosition(state(), nodeId, { sizes });
    if (!pos) return null;
    const created = store.placeOnCanvas(childItemId, pos.x, pos.y, { label: '하위 작업을 자식 노드로 펼치기' });
    if (!created) return null;
    selection.nodes.clear();
    selection.nodes.add(created.id);
    render();
    selectAndFocusNode(created.id);
    if (ui && ui.toast) ui.toast(`‘${child.title}’을(를) 자식 노드로 펼쳤어요 · 상위·하위 연결 유지`);
    return created.id;
  }

  /* --------------------------------- clicks ------------------------------- */

  function onNodeClick(e) {
    const nodeEl = e.target.closest('.node');
    if (!nodeEl) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey || multiSelectMode) return; // 다중 선택 클릭은 완료 처리하지 않는다
    // 방금 노드를 드래그로 옮겼다면 그 뒤 따라오는 click 은 무시(완료 토글 방지)
    if (lastNodeDragMovedAt && Date.now() - lastNodeDragMovedAt < 120) return;
    const nodeId = nodeEl.dataset.nodeId;
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) {
      const n = state().canvas.nodes[nodeId];
      if (n) {
        ui?.selectItem?.(n.itemId);
        // 4차 13절: 프로젝트 클릭 시 해당 프로젝트·하위 작업·연결선·부착 포스트잇을 순간적으로 강조
        pulseProject(nodeId);
      }
      return;
    }
    const action = actionEl.dataset.action;
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    if (action === 'check') {
      if (e.detail < 2 && state().items[node.itemId]?.type !== 'note') (ui?.toggleDone || store.toggleDone)(node.itemId);
    } else if (action === 'title') {
      // 12절: 제목 클릭(완료)과 더블클릭(제목 편집)을 명확히 구분 — 더블클릭에서 완료가 함께 바뀌지 않는다
      if (e.detail >= 2) {
        if (nodeClickTimer) { clearTimeout(nodeClickTimer); nodeClickTimer = null; }
        return;
      }
      if (state().items[node.itemId]?.type === 'note') return;
      if (nodeClickTimer) clearTimeout(nodeClickTimer);
      const targetItemId = node.itemId;
      nodeClickTimer = setTimeout(() => {
        nodeClickTimer = null;
        if (state().canvas.nodes[nodeId] && state().items[targetItemId]) (ui?.toggleDone || store.toggleDone)(targetItemId);
      }, 230);
      return;
    } else if (action === 'add-child') {
      createChildAt(nodeId);
    } else if (action === 'edit') {
      // r32: 연필 = 그 자리에서 제목 인라인 수정(상세 편집 패널 아님 — 상세는 우클릭 메뉴/⋯ 에서)
      startTitleEdit(nodeId);
    } else if (action === 'delete') {
      // r31: 노드 인라인 휴지통 — 이 노드만 선택해 기존 노드 데이터 삭제 로직(삭제 확인 모달 설정 존중 · Ctrl+Z/토스트 Undo)으로 삭제
      if (nodeClickTimer) { clearTimeout(nodeClickTimer); nodeClickTimer = null; }
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.widgets.clear();
      selection.nodes.add(nodeId);
      updateSelectionClasses();
      selectionActions().deleteNodesData();
    } else if (action === 'lock') {
      store.setNodeLocked(nodeId, !node.locked);
    } else if (action === 'collapse') {
      store.toggleNodeCollapsed(nodeId);
    } else if (action === 'add-sub') {
      editing = { nodeId, kind: 'subtask', chain: true };
      renderNodes();
    } else if (action === 'convert') {
      store.convertNoteToTask(node.itemId);
      if (ui && ui.toast) ui.toast('메모를 할 일로 전환했어요. 같은 itemId 라서 리스트·캔버스에 즉시 반영됩니다.');
    } else if (action === 'sub-check') {
      const itemId = actionEl.dataset.itemId;
      if (itemId && e.detail<2) (ui?.toggleDone||store.toggleDone)(itemId);
    } else if (action === 'sub-branch') {
      const itemId = actionEl.dataset.itemId;
      if (itemId) branchSubtaskToNode(nodeId, itemId);
    }
  }

  function onNodeDblClick(e) {
    const nodeEl = e.target.closest('.node');
    if (!nodeEl) return;
    if (nodeClickTimer) { clearTimeout(nodeClickTimer); nodeClickTimer = null; }
    const t = e.target;
    const nodeId = nodeEl.dataset.nodeId;
    const n = state().canvas.nodes[nodeId];
    if (!n) return;
    // 12절: 제목 더블클릭 → 제목 직접 편집
    if (t.closest('.node-title-wrap') || t.closest('.node-title')) {
      if (t.closest('.node-proj-ico')) return;
      editing = { nodeId, kind: 'title', chain: false };
      renderNodes();
      focusEditor();
      return;
    }
    // 제목 외 노드 영역 더블클릭 → 상세 패널
    if (t.closest('button, input, textarea, select, [data-action]')) return;
    ui?.openInlineEditor?.(n.itemId, 'node', n.id);
  }

  /**
   * P3: 편집 입력을 커밋한다(키보드 체인·blur·테스트 공용).
   *  - title + chain: Enter 치면 제목을 저장하고 바로 첫 하위 작업 입력으로 이어 간다.
   *  - subtask + keepOpen: Enter/탭마다 계속 추가할 수 있게 입력을 유지한다(빈 값이면 종료).
   */
  function submitEditValue(nodeId, kind, rawValue, opts) {
    const o = opts || {};
    const node = state().canvas.nodes[nodeId];
    const val = String(rawValue == null ? '' : rawValue).trim();
    if (!node || !state().items[node.itemId]) {
      editing = null;
      renderNodes();
      return { ok: false };
    }
    if (kind === 'title') {
      const createdNew = !!(editing && editing.createdNew);
      const chain = !!o.chain;
      let saved = false;
      suppressEditBlur = true;
      try {
        if (val) {
          store.updateItem(node.itemId, { title: val }, { label: createdNew ? '새 작업 만들기' : '노드 이름 변경' });
          saved = true;
          if (createdNew && typeof store.endBatch === 'function') store.endBatch();
          editing = saved && chain ? { nodeId, kind: 'subtask', chain: true } : null;
          renderNodes();
        } else {
          // 빈 값으로 Enter/blur: 새 노드를 지우지 않고 기본 제목 그대로 확정한다.
          // (명시 취소는 Esc → cancelCreatedEdit 로만 처리 — 클릭·포커스 이동으로 방금 만든 노드가 사리지지 않게)
          if (createdNew && typeof store.endBatch === 'function') store.endBatch();
          saved = !!createdNew;
          editing = null;
          renderNodes();
        }
      } finally {
        suppressEditBlur = false;
      }
      return { ok: saved };
    }
    if (kind === 'subtask') {
      let added = null;
      suppressEditBlur = true;
      try {
        if (val) {
          const r = store.addSubtask(node.itemId, val);
          if (!r.ok) {
            if (ui && ui.toast) ui.toast(r.reason, 'warn');
          } else added = r.item;
          // Enter/Tab 로 줄줄이 추가 — 다음 하위 작업 입력으로 이어 간다(keepOpen:false 면 종료)
          editing = { nodeId, kind: 'subtask', chain: o.keepOpen !== false };
        } else {
          editing = null;
        }
        renderNodes();
      } finally {
        suppressEditBlur = false;
      }
      return { ok: !!added, added };
    }
    editing = null;
    renderNodes();
    return { ok: false };
  }

  function onEditKey(e) {
    const inp = e.target.closest ? e.target.closest('input[data-edit]') : null;
    if (!inp) return;
    const nodeId = inp.closest('.node').dataset.nodeId;
    const kind = inp.dataset.edit;
    const chain = !!(editing && editing.chain);
    if (e.key === 'Enter') {
      e.preventDefault();
      submitEditValue(nodeId, kind, inp.value, { chain, keepOpen: true });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (editing && editing.createdNew) {
        cancelCreatedEdit(nodeId);
      } else {
        editing = null;
        renderNodes();
      }
    } else if (e.key === 'Tab' && kind === 'subtask') {
      e.preventDefault();
      submitEditValue(nodeId, kind, inp.value, { chain: true, keepOpen: true });
    }
  }

  function onEditBlur(e) {
    const inp = e.target.closest ? e.target.closest('input[data-edit]') : null;
    if (!inp) return;
    if (suppressEditBlur || !editing) return;
    if (inp.isConnected === false) return; // DOM 교체로 제거된 입력의 blur 무시
    const nodeId = inp.closest('.node').dataset.nodeId;
    const kind = inp.dataset.edit;
    submitEditValue(nodeId, kind, inp.value, { chain: false, keepOpen: false });
  }

  /* ------------------------------ view controls --------------------------- */

  function setZoom(z, anchorClient) {
    const v = currentView();
    const nz = clamp(z, ZOOM_MIN, ZOOM_MAX);
    if (anchorClient) {
      const r = viewport.getBoundingClientRect();
      const ax = anchorClient.x - r.left;
      const ay = anchorClient.y - r.top;
      const wx = (ax - v.panX) / v.zoom;
      const wy = (ay - v.panY) / v.zoom;
      store.setView({ zoom: nz, panX: ax - wx * nz, panY: ay - wy * nz });
    } else {
      const r = viewport.getBoundingClientRect();
      const cx = r.width / 2;
      const cy = r.height / 2;
      const wx = (cx - v.panX) / v.zoom;
      const wy = (cy - v.panY) / v.zoom;
      store.setView({ zoom: nz, panX: cx - wx * nz, panY: cy - wy * nz });
    }
  }

  function zoomBy(factor, anchorClient) {
    setZoom(currentView().zoom * factor, anchorClient);
  }

  function visibleRects() {
    const s = state();
    const rects = [];
    for (const n of Object.values(s.canvas.nodes)) {
      if (isHiddenByGroup(n) || !isRenderedNode(s, n)) continue;
      const r = getNodeRect(n.id);
      if (r) rects.push(r);
    }
    for (const st of Object.values(s.stickies || {})) {
      if (isStickyHidden(st)) continue;
      const sz = stickySizes.get(st.id) || { w: st.w, h: st.h };
      rects.push({ x: st.x, y: st.y, w: sz.w, h: sz.h });
    }
    // 화면 고정 위젯은 캔버스 배율과 무관하므로 전체 화면 맞춤 대상에서 제외한다
    for (const wr of wsFreeRects(null, { fixedSpace: false })) rects.push({ x: wr.x, y: wr.y, w: wr.w, h: wr.h });
    return rects;
  }

  function fitView() {
    const all = visibleRects().slice();
    if (!all.length) {
      store.setView({ zoom: 1, panX: 24, panY: 16 });
      return;
    }
    const r = viewport.getBoundingClientRect();
    // 멀리 떨어진 포스트잇 하나 때문에 전체가 극단적으로 축소되지 않도록 중심 군집 밖의 이상치를 제외한다
    const med = (arr) => { const s = arr.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)] || 0; };
    const cx0 = med(all.map((q) => q.x + q.w / 2));
    const cy0 = med(all.map((q) => q.y + q.h / 2));
    const limX = Math.max((r.width || 1000) * 3, 2200), limY = Math.max((r.height || 700) * 3, 1800);
    let rects = all.filter((q) => Math.abs(q.x + q.w / 2 - cx0) <= limX && Math.abs(q.y + q.h / 2 - cy0) <= limY);
    if (!rects.length) rects = all;
    const minX = Math.min(...rects.map((q) => q.x));
    const minY = Math.min(...rects.map((q) => q.y));
    const maxX = Math.max(...rects.map((q) => q.x + q.w));
    const maxY = Math.max(...rects.map((q) => q.y + q.h));
    const pad = 40;
    const topPad = 16; // 도구바가 뷰포트 밖에 있으므로 별도 여백만 유지
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const availH = Math.max(120, r.height - pad * 2 - topPad);
    // r33: 한눈에 보기(fit) — 프로젝트가 많아도 전체가 들어오도록 최소 10%(ZOOM_MIN)까지 축소 허용
    const zoom = clamp(Math.min((r.width - pad * 2) / bw, availH / bh), ZOOM_MIN, 1);
    const panX = (r.width - bw * zoom) / 2 - minX * zoom;
    const panY = topPad + pad + Math.max(0, (availH - bh * zoom) / 2) - minY * zoom;
    store.setView({ zoom, panX, panY });
  }

  function centerOnNode(nodeId) {
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    const r = viewport.getBoundingClientRect();
    const v = currentView();
    const sz = sizes.get(nodeId) || { w: 300, h: 130 };
    const panX = r.width / 2 - (node.x + sz.w / 2) * v.zoom;
    const panY = r.height / 2 - (node.y + sz.h / 2) * v.zoom;
    store.setView({ panX, panY });
  }

  function selectAndFocusNode(nodeId) {
    const v = currentView();
    selectNode(nodeId, false);
    const node = state().canvas.nodes[nodeId];
    const sz = sizes.get(nodeId) || { w: 300, h: 130 };
    const r = viewport.getBoundingClientRect();
    const sx = (node.x + sz.w / 2) * v.zoom + v.panX;
    const sy = (node.y + sz.h / 2) * v.zoom + v.panY;
    if (sx < 40 || sy < 40 || sx > r.width - 40 || sy > r.height - 40) centerOnNode(nodeId);
  }

  /* ------------------------------ selection acts -------------------------- */

  /**
   * 자동 정렬 + FLIP 애니메이션(4-2): 이전 위치에서 새 위치로 부드럽게 이동.
   *  - 노드·부착 포스트잇 모두 old→new 를 220ms 로 이동(데이터 저장은 store.autoArrange 1커밋 = Undo 1단계).
   */
  function animateArrange(opts) {
    const before = {};
    for (const [id, n] of Object.entries(state().canvas.nodes)) before[id] = { x: n.x, y: n.y };
    const beforeSticky = {};
    for (const [id, st] of Object.entries(state().stickies || {})) beforeSticky[id] = { x: st.x, y: st.y };
    const res = store.autoArrange(opts);
    if (!res) return null;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (fn) => fn();
    const after = state();
    for (const [id, pos] of Object.entries(res.moved)) {
      const elN = nodeLayer.querySelector(`.node[data-node-id="${id}"]`);
      if (!elN || !before[id]) continue;
      const dx = before[id].x - pos.x;
      const dy = before[id].y - pos.y;
      if (!dx && !dy) continue;
      elN.classList.add('arranging');
      elN.style.left = before[id].x + 'px';
      elN.style.top = before[id].y + 'px';
      raf(() => {
        elN.style.left = pos.x + 'px';
        elN.style.top = pos.y + 'px';
        setTimeout(() => elN.classList.remove('arranging'), 260);
      });
    }
    for (const [id, st] of Object.entries(after.stickies || {})) {
      if (!st.attachedNodeId || !beforeSticky[id]) continue;
      if (!res.moved[st.attachedNodeId]) continue;
      const elSt = stickyLayer.querySelector(`.sticky[data-sticky-id="${id}"]`);
      if (!elSt) continue;
      const dx = beforeSticky[id].x - st.x;
      const dy = beforeSticky[id].y - st.y;
      if (!dx && !dy) continue;
      elSt.classList.add('arranging');
      elSt.style.left = beforeSticky[id].x + 'px';
      elSt.style.top = beforeSticky[id].y + 'px';
      raf(() => {
        elSt.style.left = st.x + 'px';
        elSt.style.top = st.y + 'px';
        setTimeout(() => elSt.classList.remove('arranging'), 260);
      });
    }
    return res;
  }

  function selectionActions() {
    return {
      groupSelected() {
        const r = store.groupNodes(Array.from(selection.nodes));
        if (!r.ok) {
          if (ui && ui.toast) ui.toast(r.reason, 'warn');
        } else {
          selection.nodes.clear();
          render();
          if (ui && ui.toast) ui.toast('선택한 노드를 그룹으로 묶었어요.');
        }
      },
      lockSelected() {
        const ids = Array.from(selection.nodes);
        if (!ids.length) return;
        const anyUnlocked = ids.some((id) => !state().canvas.nodes[id].locked);
        store.setNodesLocked(ids, anyUnlocked);
        if (ui && ui.toast) ui.toast(anyUnlocked ? '선택 노드 위치를 고정했어요(자동 정렬에서 제외).' : '위치 고정을 해제했어요.');
      },
      collapseSelected() {
        const ids = Array.from(selection.nodes);
        if (!ids.length) return;
        const anyExpanded = ids.some((id) => !state().canvas.nodes[id].collapsed);
        store.setNodesCollapsed(ids, anyExpanded);
      },
      removeNodesFromCanvas() {
        const ids = Array.from(selection.nodes);
        if (!ids.length) return;
        store.removeNodesFromCanvas(ids);
        selection.nodes.clear();
        render();
        if (ui && ui.toast) ui.toast('캔버스에서 노드만 숨겼어요. 할 일 데이터는 목록·체크리스트에 그대로 남아 있습니다.');
      },
      /** 연결 해제(5-6): 상위 프로젝트와의 연결만 제거하고 작업·노드는 독립 작업으로 유지 */
      detachSelected() {
        const ids = Array.from(selection.nodes);
        if (!ids.length) return;
        const itemIds = ids.map((nid) => state().canvas.nodes[nid] && state().canvas.nodes[nid].itemId).filter(Boolean);
        const hasParent = itemIds.some((iid) => getParentIds(state(), iid).length > 0);
        if (!hasParent) {
          if (ui && ui.toast) ui.toast('선택한 노드는 상위 프로젝트에 연결되어 있지 않아요.');
          return;
        }
        const hasKids = itemIds.some((iid) => getChildrenIds(state(), iid).length > 0);
        const doDetach = () => {
          store.beginBatch('상위 연결 해제');
          try {
            store.detachItems(itemIds);
            store.reflowArea('projects', { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) });
          } finally {
            store.endBatch();
          }
          render();
          scheduleIndependentReflow();
          if (ui && ui.toast) ui.toast('프로젝트 소속을 해제했어요 · 작업은 하단 독립 작업 영역으로 이동합니다 (실행 취소 가능)');
        };
        if (hasKids && ui && ui.confirm) {
          ui.confirm({
            title: '프로젝트 소속을 해제할까요?',
            message: '하위 작업이 있는 항목이에요. 소속을 해제하면 이 작업과 하위 작업이 함께 독립 작업으로 분리됩니다(하위 관계는 유지).',
            confirmLabel: '소속 해제',
            onConfirm: doDetach,
          });
        } else doDetach();
      },
      /** 선택된 노드만 자동 정렬 (4-2) — 나머지는 고정 장애물로 고려 */
      arrangeSelected() {
        const ids = Array.from(selection.nodes);
        if (!ids.length) return;
        const res = animateArrange({ sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes), onlyNodeIds: ids });
        if (res) {
          if (ui && ui.toast) ui.toast(`선택한 노드 ${Object.keys(res.moved).length}개를 정렬했어요 · 잠금 ${res.skipped.length}개 유지`);
        }
      },
      deleteStickies() {
        const ids = Array.from(selection.stickies);
        if (!ids.length) return;
        const sDel = state();
        const noteIds = ids.filter((sid) => isNoteSticky(sDel, sid));
        const legacyIds = ids.filter((sid) => !isNoteSticky(sDel, sid));
        store.beginBatch(noteIds.length ? '메모 삭제' : '포스트잇 삭제');
        if (noteIds.length) store.deleteItems(noteIds, { label: '메모 삭제' });
        for (const sid of legacyIds) store.deleteSticky(sid);
        store.endBatch();
        selection.stickies.clear();
        render();
        if (ui && ui.toast) ui.toast(noteIds.length ? '메모를 삭제했어요 — 메모 목록과 캔버스에서 모두 사라져요 (Ctrl+Z 로 되돌릴 수 있음).' : '포스트잇을 삭제했어요 (Ctrl+Z 로 되돌릴 수 있음).');
      },
      deleteNodesData() {
        const ids = Array.from(selection.nodes);
        if (!ids.length) {
          if (selection.stickies.size) {
            selectionActions().deleteStickies();
            return;
          }
          return;
        }
        const itemIds = ids.map((nid) => state().canvas.nodes[nid] && state().canvas.nodes[nid].itemId).filter(Boolean);
        const titles = itemIds.map((iid) => state().items[iid].title);
        // r17b: 노드와 함께 선택된 메모 포스트잇도 같은 삭제 동작에서 빠짐없이 처리한다
        const run = () => {
          const stickyIds = Array.from(selection.stickies);
          const sCur = state();
          const noteStickyIds = stickyIds.filter((sid) => isNoteSticky(sCur, sid));
          const legacyStickyIds = stickyIds.filter((sid) => !isNoteSticky(sCur, sid));
          if (noteStickyIds.length || legacyStickyIds.length) store.beginBatch('삭제');
          store.deleteItems(noteStickyIds.length ? itemIds.concat(noteStickyIds) : itemIds, { label: '삭제', withDescendants: true });
          for (const sid of legacyStickyIds) store.deleteSticky(sid);
          if (noteStickyIds.length || legacyStickyIds.length) store.endBatch();
          selection.nodes.clear();
          selection.stickies.clear();
          render();
          if (ui && ui.toast) ui.toast('작업을 삭제했어요 · 체크리스트로 되살아나지 않습니다 (Ctrl+Z 로 되돌릴 수 있음).', 'success', {
            actionLabel: '실행 취소',
            onAction: () => { store.undo(); render(); if (ui && ui.toast) ui.toast('삭제를 되돌렸어요.'); },
          });
        };
        if (skipDeleteConfirm()) {
          run();
          return;
        }
        if (ui && ui.confirm) {
          ui.confirm({
            title: '삭제하시겠습니까?',
            message: `선택한 ${ids.length}개 항목을 삭제합니다: ${titles.join(', ')}. 연결선과 캔버스 노드도 함께 사라지며, 목록에서도 없어집니다. (실행 후 Ctrl+Z 로 되돌릴 수 있음)`,
            extraHtml: '<label class="confirm-skip"><input type="checkbox" id="confirm-skip-next" /> 다음부터 묻지 않기</label>',
            confirmLabel: '삭제',
            danger: true,
            onConfirm: () => {
              const chk = typeof document.querySelector === 'function' ? document.querySelector('#confirm-skip-next') : null;
              if (chk && chk.checked) setSkipDeleteConfirm(true);
              run();
            },
          });
        } else run();
      },
      deleteEdges() {
        const ids = Array.from(selection.edges);
        if (!ids.length) return;
        store.removeEdges(ids);
        selection.edges.clear();
        hideEdgeMenu();
        render();
      },
    };
  }

  /* ------------------------------ sticky events --------------------------- */

  function commitPendingStickyEdits() {
    const itemInp = stickyLayer.querySelector('.sticky-item-input');
    if (!itemInp) return;
    suppressStickyBlur = true;
    try {
      if (itemInp) {
        const sid = itemInp.dataset.stickyId;
        const itemId = itemInp.dataset.itemId || null;
        const val = String(itemInp.value || '').trim();
        const insertBeforeId = stickyEdit && stickyEdit.insertBeforeId ? stickyEdit.insertBeforeId : null;
        const st = state().stickies[sid];
        stickyEdit = null;
        if (st) {
          if (itemId) {
            if (val) store.updateStickyItem(sid, itemId, { title: val });
          } else if (val) {
            store.addStickyItem(sid, val, { beforeItemId: insertBeforeId });
          }
        }
      }
    } finally {
      suppressStickyBlur = false;
    }
    renderStickies();
  }

  /** r17b: 포스트잇 더보기 메뉴·헤더 휴지통이 공유하는 동작 처리기(테스트에서도 직접 호출) */
  function runStickyAction(stickyId, act) {
    if (act === 'reparent') {
      stickyMenuSub = stickyMenuSub === stickyId ? null : stickyId;
      renderStickies();
      return;
    }
    stickyMenuId = null;
    stickyMenuSub = null;
    if (act === 'detach') {
      store.detachSticky(stickyId);
      renderStickies();
      if (ui && ui.toast) ui.toast('메모 소속을 해제했어요 · 독립 메모로 자유롭게 옮길 수 있어요');
    } else if (act === 'undock-canvas') {
      // r17 P0.1: 배치 해제 — 사이드바 원본 메모는 유지하고 캔버스 포스트잇만 뺀다
      selection.stickies.delete(stickyId);
      store.deleteSticky(stickyId);
      renderStickies();
      if (ui && ui.toast) ui.toast('캔버스에서 뺐어요 · 메모는 메모 목록에 그대로 있어요', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); render(); } });
    } else if (act === 'duplicate') {
      const copy = store.duplicateNoteSticky ? store.duplicateNoteSticky(stickyId, 28) : null;
      renderStickies();
      if (copy && ui && ui.toast) ui.toast('메모를 복제했어요 (새 메모 · 새 항목).');
    } else if (act === 'delete') {
      const wasNote = isNoteSticky(state(), stickyId);
      selection.stickies.delete(stickyId);
      if (wasNote) {
        // r17: 메모 삭제 = 원본 메모 + 캔버스 포스트잇 모두 제거 → 사이드바 메모 목록에서도 즉시 사라짐
        store.deleteItem(stickyId, { label: '메모 삭제' });
      } else {
        store.deleteSticky(stickyId);
      }
      renderStickies();
      if (ui && ui.toast) ui.toast(wasNote ? '메모를 삭제했어요 — 메모 목록과 캔버스에서 모두 사라져요 (Ctrl+Z 로 되돌릴 수 있음).' : '포스트잇을 삭제했어요 (Ctrl+Z 로 되돌릴 수 있음).');
    }
  }

  /** r17b: 포스트잇 우클릭 → 더보기 메뉴와 같은 메뉴를 연다(입력 영역은 브라우저 기본 메뉴 유지) */
  function onStickyLayerContextMenu(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const stickyEl = t.closest('.sticky');
    if (!stickyEl) return;
    if (t.closest('input, textarea, select')) return;
    e.preventDefault();
    e.stopPropagation();
    const stickyId = stickyEl.dataset.stickyId;
    if (!stickyId || !state().stickies[stickyId]) return;
    if (stickyLayer.querySelector('.sticky-item-input')) commitPendingStickyEdits();
    if (!selection.stickies.has(stickyId)) selectSticky(stickyId, false);
    stickyMenuId = stickyId;
    stickyMenuSub = null;
    renderStickies();
  }

  function onStickyLayerClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const stickyEl = t.closest('.sticky');
    if (!stickyEl) return;
    const stickyId = stickyEl.dataset.stickyId;
    const moreBtn = t.closest('[data-sticky-more]');
    const collapseBtn = t.closest('[data-sticky-collapse]');
    const colorBtn = t.closest('[data-sticky-color]');
    const actBtn = t.closest('[data-sticky-action]');
    const reparentBtn = t.closest('[data-sticky-reparent]');
    const addBtn = t.closest('[data-sticky-add]');
    const checkBtn = t.closest('[data-sticky-check]');
    const delBtn = t.closest('[data-sticky-item-del]');
    const headDelBtn = t.closest('[data-sticky-del]');
    // 편집 중인 입력이 있으면 먼저 저장(클릭한 버튼의 dataset 은 미리 잡아 둔 참조로 계속 처리)
    if (stickyLayer.querySelector('.sticky-item-input')) commitPendingStickyEdits();
    if (moreBtn || collapseBtn || colorBtn || actBtn || reparentBtn || addBtn || checkBtn || delBtn || headDelBtn) e.stopPropagation();
    if (headDelBtn) {
      runStickyAction(stickyId, 'delete');
      return;
    }
    if (collapseBtn) {
      stickyMenuId = null;
      stickyMenuSub = null;
      store.toggleStickyCollapsed(stickyId);
      renderStickies();
      return;
    }
    if (moreBtn) {
      stickyMenuId = stickyMenuId === stickyId ? null : stickyId;
      if (stickyMenuId !== stickyId) stickyMenuSub = null;
      renderStickies();
      return;
    }
    if (colorBtn) {
      const color = colorBtn.dataset.stickyColor;
      stickyMenuId = null;
      stickyMenuSub = null;
      store.setStickyColor(stickyId, color);
      renderStickies();
      if (ui && ui.toast) ui.toast(`메모 색상 → ${(STICKY_COLORS[color] || {}).label || color}`);
      return;
    }
    if (reparentBtn) {
      const targetNodeId = reparentBtn.dataset.stickyReparent;
      stickyMenuId = null;
      stickyMenuSub = null;
      const node = state().canvas.nodes[targetNodeId];
      if (!node) return;
      const host = state().items[node.itemId];
      store.updateSticky(stickyId, { attachedNodeId: targetNodeId }, { checkpoint: true, label: '메모 소속 변경' });
      renderStickies();
      if (ui && ui.toast) ui.toast(`메모 소속을 ‘${host ? host.title : '노드'}’(으)로 바꿨어요`);
      return;
    }
    if (actBtn) {
      runStickyAction(stickyId, actBtn.dataset.stickyAction);
      return;
    }
    if (addBtn) {
      stickyEdit = { stickyId, itemId: null, insertBeforeId: null };
      renderStickies();
      return;
    }
    if (checkBtn) {
      store.toggleStickyItem(stickyId, checkBtn.dataset.stickyCheck);
      return;
    }
    if (delBtn) {
      store.removeStickyItem(stickyId, delBtn.dataset.stickyItemDel);
      if (ui && ui.toast) ui.toast('포스트잇 항목을 삭제했어요 (Ctrl+Z 로 되돌리기)');
      return;
    }
    if (stickyMenuId === stickyId) {
      stickyMenuId = null;
      renderStickies();
      return;
    }
    // r19: 제목 없이 바로 본문 입력 — 포스트잇 본체 클릭 시 텍스트/체크리스트 입력칸으로 즉시 포커스
    const isControl = !!(moreBtn || collapseBtn || colorBtn || actBtn || reparentBtn || addBtn || checkBtn || delBtn || headDelBtn || t.closest('button, input, textarea, select, .sticky-menu, .sticky-resize, .sticky-head, .sticky-item-text'));
    if (!isControl && !(stickyDragMovedAt && Date.now() - stickyDragMovedAt < 300)) focusStickyBody(stickyId);
  }

  /** r19: 포스트잇 클릭 → 바로 본문 입력(텍스트는 textarea 끝으로, 체크리스트는 새 항목 입력칸 열기) */
  function focusStickyBody(stickyId) {
    const st = state().stickies[stickyId];
    if (!st) return;
    if (st.collapsed) {
      store.toggleStickyCollapsed(stickyId);
      renderStickies();
    }
    const elNow = stickyLayer.querySelector(`.sticky[data-sticky-id="${stickyId}"]`);
    if (!elNow) return;
    const ta = elNow.querySelector('.sticky-note-text');
    if (ta) {
      if (ta.focus) ta.focus();
      try { const len = String(ta.value || '').length; if (ta.setSelectionRange) ta.setSelectionRange(len, len); } catch (e) { /* 무시 */ }
      return;
    }
    const editInp = elNow.querySelector('.sticky-item-input');
    if (editInp) { if (editInp.focus) editInp.focus(); return; }
    if (elNow.querySelector('.sticky-list')) {
      stickyEdit = { stickyId, itemId: null, insertBeforeId: null };
      renderStickies();
    }
  }

  function onStickyLayerDblClick(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const handle = t.closest('.sticky-resize');
    if (handle) {
      e.preventDefault();
      e.stopPropagation();
      autoFitSticky(handle.dataset.stickyResize);
      return;
    }
    const stickyEl = t.closest('.sticky');
    if (!stickyEl) return;
    const stickyId = stickyEl.dataset.stickyId;
    const itemBtn = t.closest('[data-sticky-item-text]');
    if (itemBtn) {
      e.preventDefault();
      e.stopPropagation();
      stickyEdit = { stickyId, itemId: itemBtn.dataset.stickyItemText, insertBeforeId: null };
      renderStickies();
    }
  }

  function onStickyKeyDown(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const inp = t.closest('.sticky-item-input');
    if (!inp) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      suppressStickyBlur = true;
      stickyEdit = null;
      try {
        renderStickies();
      } finally {
        suppressStickyBlur = false;
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const stickyId = inp.dataset.stickyId;
      const itemId = inp.dataset.itemId || null;
      const val = String(inp.value || '').trim();
      suppressStickyBlur = true;
      try {
        if (itemId) {
          if (val) store.updateStickyItem(stickyId, itemId, { title: val });
          const v1 = stickyNoteView(state(), stickyId);
          const items = v1 && Array.isArray(v1.items) ? v1.items : [];
          const idx = items.findIndex((x) => x.id === itemId);
          const next = idx >= 0 && items[idx + 1] ? items[idx + 1].id : null;
          stickyEdit = { stickyId, itemId: null, insertBeforeId: next };
        } else {
          const insertBeforeId = stickyEdit && stickyEdit.insertBeforeId ? stickyEdit.insertBeforeId : null;
          if (val) {
            const r = store.addStickyItem(stickyId, val, { beforeItemId: insertBeforeId });
            if (r.ok) {
              const v2 = stickyNoteView(state(), stickyId);
              const items = v2 && Array.isArray(v2.items) ? v2.items : [];
              const idx = items.findIndex((x) => x.id === r.item.id);
              stickyEdit = { stickyId, itemId: null, insertBeforeId: idx >= 0 && items[idx + 1] ? items[idx + 1].id : null };
            } else {
              stickyEdit = null;
            }
          } else {
            stickyEdit = null;
          }
        }
      } finally {
        suppressStickyBlur = false;
      }
      renderStickies();
    }
  }

  function onStickyFocusOut(e) {
    if (suppressStickyBlur) return;
    const inp = e.target && e.target.closest ? e.target.closest('.sticky-item-input') : null;
    if (!inp) return;
    if (stickyPointerDownInside) return;
    // Enter 연속 입력으로 새 입력칸이 포커스를 받은 직후에는 닫지 않는다
    const run = () => {
      if (suppressStickyBlur) return;
      const active = typeof document !== 'undefined' ? document.activeElement : null;
      if (active && active.closest && active.closest('.sticky-item-input')) return;
      if (inp.isConnected === false) return;
      commitPendingStickyEdits();
    };
    if (typeof setTimeout === 'function') setTimeout(run, 0);
    else run();
  }

  /* r50: 새 노드·포스트잇이 화면 고정 위젯(오늘·예정·미정·집중 도구)·도킹 위젯 뒤에 숨지 않도록
     현재 화면에 보이는 모든 .ws-widget 의 화면 사각형을 월드 좌표로 바꿔 장애물로 넘긴다. */
  function widgetObstaclesWorld() {
    const out = [];
    if (!viewport || !root.querySelectorAll) return out;
    const vr = viewport.getBoundingClientRect();
    const v = currentView();
    root.querySelectorAll('.ws-widget').forEach((elW) => {
      if (!elW.getClientRects || !elW.getClientRects().length) return;
      const r = elW.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return;
      out.push({
        x: (r.left - vr.left - v.panX) / v.zoom,
        y: (r.top - vr.top - v.panY) / v.zoom,
        w: r.width / v.zoom,
        h: r.height / v.zoom,
      });
    });
    return out;
  }
  function findOpenStickyPosition(stateRef, x, y, w, h, extraRects) {
    const occupied = [];
    for (const n of Object.values(stateRef.canvas.nodes)) {
      const sz = sizes.get(n.id) || { w: 300, h: 140 };
      occupied.push({ x: n.x, y: n.y, w: sz.w, h: sz.h });
    }
    for (const st of Object.values(stateRef.stickies || {})) {
      occupied.push({ x: st.x, y: st.y, w: st.w, h: st.h });
    }
    for (const r of (extraRects || [])) occupied.push(r);
    let px = Math.round(x);
    let py = Math.round(y);
    const overlaps = (r) => occupied.some((o) => r.x < o.x + o.w + 24 && r.x + r.w + 24 > o.x && r.y < o.y + o.h + 24 && r.y + r.h + 24 > o.y);
    for (let guard = 0; guard < 120; guard++) {
      if (!overlaps({ x: px, y: py, w, h })) break;
      py += 36;
    }
    return { x: px, y: py };
  }
  /** r50: 노드도 위젯 장애물을 피해 빈 자리로 — findOpenNodePosition 결과에서 위젯과 겹치면 아래로 민다 */
  function avoidWidgetsForNode(pos, w, h) {
    const obstacles = widgetObstaclesWorld();
    let px = Math.round(pos.x), py = Math.round(pos.y);
    const overlaps = (r) => obstacles.some((o) => r.x < o.x + o.w + 20 && r.x + r.w + 20 > o.x && r.y < o.y + o.h + 20 && r.y + r.h + 20 > o.y);
    for (let guard = 0; guard < 120; guard++) {
      if (!overlaps({ x: px, y: py, w, h })) break;
      py += 40;
    }
    return { x: px, y: py };
  }
  /** r50: 새로 만든 노드·포스트잇·프로젝트로 부드럽게 팬 + 살짝 줌인(이미 더 가까우면 줌아웃 없음) + 파란 강조 펄스 */
  function gentleRevealRect(rect, pulseSelector) {
    if (!rect || !viewport || !viewport.getBoundingClientRect) return;
    const vr = viewport.getBoundingClientRect();
    if (!vr.width || !vr.height) return;
    const v = currentView();
    const z0 = v.zoom;
    const z1 = z0 < 0.75 ? 0.85 : z0;
    const cx = rect.x + rect.w / 2;
    const cy = rect.y + rect.h / 2;
    const targetX = vr.width / 2;
    const targetY = vr.height * 0.40; // 하단 고정 위젯(오늘·예정·미정)을 피해 화면 위쪽 중앙에 보이게
    let animated = false;
    if (z1 > z0 + 0.001) {
      const to = { zoom: z1, panX: targetX - cx * z1, panY: targetY - cy * z1 };
      if (typeof animateCamera === 'function') animateCamera(to, 320); else store.setView(to);
      animated = true;
    } else {
      const sx = cx * z0 + v.panX;
      const sy = cy * z0 + v.panY;
      if (sx < vr.width * 0.18 || sx > vr.width * 0.82 || sy < vr.height * 0.14 || sy > vr.height * 0.72) {
        const to = { zoom: z0, panX: targetX - cx * z0, panY: targetY - cy * z0 };
        if (typeof animateCamera === 'function') animateCamera(to, 280); else store.setView(to);
        animated = true;
      }
    }
    return animated;
  }
  function pulseCreated(pulseSelector) {
    if (!pulseSelector) return;
    const elP = root.querySelector(pulseSelector);
    if (!elP || !elP.classList) return;
    elP.classList.remove('node-created-pulse');
    void elP.offsetWidth;
    elP.classList.add('node-created-pulse');
    setTimeout(() => { if (elP.classList) elP.classList.remove('node-created-pulse'); }, 1600);
  }
  /** r50: 카메라 이동이 끝난 뒤 새 요소가 화면 고정 위젯과 겹치면(줌인 때문에 위치가 바뀜) 위젯을 피해 조용히 자리 조정 */
  function nudgeRectAwayFromWidgets(rect) {
    if (!root.querySelectorAll) return { x: rect.x, y: rect.y };
    const vr = viewport.getBoundingClientRect();
    const v = currentView();
    const pad = 12;
    const ws = [];
    root.querySelectorAll('.ws-widget').forEach((elW) => {
      if (!elW.getClientRects || !elW.getClientRects().length) return;
      const r = elW.getBoundingClientRect();
      if (r.width < 8 || r.height < 8) return;
      ws.push({ x: (r.left - vr.left - v.panX) / v.zoom, y: (r.top - vr.top - v.panY) / v.zoom, w: r.width / v.zoom, h: r.height / v.zoom });
    });
    if (!ws.length) return { x: rect.x, y: rect.y };
    let x = rect.x, y = rect.y;
    const w = rect.w, h = rect.h;
    for (let iter = 0; iter < 24; iter += 1) {
      const hits = ws.filter((o) => x < o.x + o.w + pad && x + w + pad > o.x && y < o.y + o.h + pad && y + h + pad > o.y);
      if (!hits.length) break;
      const cands = [];
      for (const o of hits) {
        cands.push({ dx: 0, dy: o.y - pad - (y + h) });
        cands.push({ dx: 0, dy: o.y + o.h + pad - y });
        cands.push({ dx: o.x - pad - (x + w), dy: 0 });
        cands.push({ dx: o.x + o.w + pad - x, dy: 0 });
      }
      cands.sort((a, b) => (Math.abs(a.dx) + Math.abs(a.dy)) - (Math.abs(b.dx) + Math.abs(b.dy)));
      x += cands[0].dx; y += cands[0].dy;
    }
    return { x: Math.round(x), y: Math.round(y) };
  }
  function revealCreated(kind, id) {
    const getRect = () => {
      const s = state();
      if (kind === 'sticky') {
        const st = s.stickies[id]; if (!st) return null;
        const sz = stickySizes.get(id) || { w: st.w, h: st.h };
        return { x: st.x, y: st.y, w: sz.w, h: sz.h };
      }
      const n = s.canvas.nodes[id]; if (!n) return null;
      const sz = sizes.get(id) || { w: LAYOUT.nodeW, h: LAYOUT.nodeH };
      return { x: n.x, y: n.y, w: sz.w, h: sz.h };
    };
    const sel = kind === 'sticky' ? `.sticky[data-sticky-id="${id}"]` : `.node[data-node-id="${id}"]`;
    const r0 = getRect();
    if (!r0) return;
    gentleRevealRect(r0, sel);
    const settle = () => {
      // 1) 카메라 이동 후 화면 기준으로 위젯과 겹치면 가장 가까운 빈 방향으로 조용히 이동
      const cur = getRect();
      if (!cur) return;
      const nx = nudgeRectAwayFromWidgets(cur);
      if (nx.x !== cur.x || nx.y !== cur.y) {
        if (kind === 'sticky') store.updateSticky(id, { x: nx.x, y: nx.y }, { defer: false });
        else store.moveNodes([{ nodeId: id, x: nx.x, y: nx.y }], { defer: false, manual: false });
        if (typeof render === 'function') render();
      }
      // 2) 파란 펄스(재렌더 뒤에도 살아남도록 잠시 뒤에)
      pulseCreated(sel);
    };
    setTimeout(settle, 380);
  }

  /* --------------------------------- events ------------------------------- */

  viewport.addEventListener('pointerdown', onPointerDown);
  {
    const multiBtn = typeof document !== 'undefined' && document.getElementById ? document.getElementById('btn-multi-select') : null;
    if (multiBtn) multiBtn.addEventListener('click', () => api.toggleMultiSelect());
  }
  // r12: 도킹 패널(화면 좌표 고정)도 같은 포인터 제스처 처리기를 사용한다
  if (dockRightEl) dockRightEl.addEventListener('pointerdown', onPointerDown);
  if (dockBottomEl) dockBottomEl.addEventListener('pointerdown', onPointerDown);
  if (dockRightResizer) dockRightResizer.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); startDockResize(e, 'right'); });
  if (dockBottomResizer) dockBottomResizer.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); startDockResize(e, 'bottom'); });
  // r17 P4.12: 위젯 더보기 메뉴(헤더 ⋯ / 우클릭) + 도킹 영역 전체 접기·펼치기
  document.addEventListener('click', (e) => {
    if (!wsWidgetMenuEl || wsWidgetMenuEl.hidden) return;
    const item = e.target && e.target.closest ? e.target.closest('[data-ws-menu-act]') : null;
    if (item) { e.preventDefault(); e.stopPropagation(); handleWsWidgetMenuAction(item); return; }
    if (!e.target.closest('.ws-w-menu') && !e.target.closest('[data-ws-act="more"]')) closeWsWidgetMenu();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && wsWidgetMenuEl && !wsWidgetMenuEl.hidden) { e.stopPropagation(); closeWsWidgetMenu(); }
  }, true);
  if (dockRightEl) dockRightEl.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-ws-dock-toggle]') : null;
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const side = b.dataset.wsDockToggle === 'bottom' ? 'bottom' : 'right';
    const cur = workspaceOf(state()).dock[side].collapsed === true;
    store.setDockCollapsed(side, !cur, { label: cur ? '도킹 영역 펼치기' : '도킹 영역 접기' });
  });
  if (dockBottomEl) dockBottomEl.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-ws-dock-toggle]') : null;
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const side = b.dataset.wsDockToggle === 'bottom' ? 'bottom' : 'right';
    const cur = workspaceOf(state()).dock[side].collapsed === true;
    store.setDockCollapsed(side, !cur, { label: cur ? '도킹 영역 펼치기' : '도킹 영역 접기' });
  });
  // 위젯 헤더 우클릭 → 같은 더보기 메뉴 (P1.6: 우클릭·더보기 = 오버플로 기본 위치)
  root.addEventListener('contextmenu', (e) => {
    const tgt = e.target;
    // r32: 할 일 행·위젯 본문 우클릭은 위젯 메뉴(배율 전환 포함)를 열지 않는다
    if (tgt && tgt.closest && (tgt.closest('.ws-item') || tgt.closest('.ws-w-body'))) return;
    const wEl = tgt && tgt.closest ? tgt.closest('.ws-widget') : null;
    if (!wEl) return;
    const key = wEl.dataset.widgetId;
    if (!key) return;
    e.preventDefault(); e.stopPropagation();
    openWsWidgetMenu(key, e.clientX, e.clientY);
  });
  root.addEventListener('click', (e) => {
    if (!e.target || !e.target.closest) return;
    // r34: 예정 날짜 박스 클릭 → 중간 팝오버 없이 네이티브 date 픽커 바로 열기(미지원 시 기존 팝오버 폴백)
    const dateBox = e.target.closest('.ws-date-box[data-ws-date-box]');
    if (dateBox) {
      e.preventDefault(); e.stopPropagation();
      openWsDatePicker(dateBox, dateBox.dataset.wsDateBox);
      return;
    }
    if (!e.target.closest('.ws-widget')) return;
    if (Date.now() < wsClickSuppressUntil) { e.preventDefault(); e.stopPropagation(); return; }
    onWorkspaceClick(e);
  });
  root.addEventListener('dblclick', (e) => {
    if (!e.target || !e.target.closest) return;
    const sHandle = e.target.closest('.ws-resize-handle[data-ws-resize="s"], .ws-resize-corner');
    if (sHandle) {
      const wElD = sHandle.closest('.ws-widget');
      const idD = wElD && wElD.dataset.widgetId;
      if (idD) { e.preventDefault(); e.stopPropagation(); store.setWidgetState(idD, { autoH: true }, { label: '위젯 높이 자동 맞춤' }); if (ui && ui.toast) ui.toast('위젯 높이를 내용에 맞췄어요.'); }
      return;
    }
    if (e.target.closest('.ws-widget')) wsTitleDblClick(e);
  });
  root.addEventListener('submit', (e) => {
    const form = e.target && e.target.closest ? e.target.closest('[data-ws-form]') : null;
    if (!form) return;
    e.preventDefault();
    wsQuickSubmit(form.dataset.wsForm);
  });
  root.addEventListener('input', (e) => {
    if (!wsForm) return;
    const t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.wsInput) wsForm.draft = t.value;
    if (t.dataset.wsDate) wsForm.date = t.value;
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && wsForm) {
      e.preventDefault();
      e.stopPropagation();
      wsForm = null;
      renderWidgets();
    }
  });
  if (connectCancelBtn) {
    connectCancelBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    connectCancelBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!cancelConnect('button')) {
        // 이미 끝난 경우에도 안내바만 확실히 닫는다
        if (connectGuide) connectGuide.hidden = true;
      }
    });
  }
  viewport.addEventListener('click', (e) => {
    // r46: 선택 도구 필 클릭은 캔버스 빈 곳 클릭(선택 해제)으로 새지 않게
    if (e.target.closest && e.target.closest('#selection-bar')) return;
    // 17절 노드 주변 빠른 편집 메뉴
    if (e.target.closest && e.target.closest('#node-quickbar')) {
      onQuickbarClick(e);
      return;
    }
    // 엣지 메뉴
    const etype = e.target.closest('[data-edge-type]');
    if (etype && edgeMenuEdgeId) {
      const oldEdge = state().edges.find((ed) => ed.id === edgeMenuEdgeId);
      const wasHierarchy = oldEdge && oldEdge.type === 'parent_child';
      let res;
      store.beginBatch('연결 유형 변경');
      try {
        res = store.trySetEdgeType(edgeMenuEdgeId, etype.dataset.edgeType);
        if (res.ok && (wasHierarchy || etype.dataset.edgeType === 'parent_child')) {
          store.reflowArea('projects', { sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) });
          store.reflowIndependentAreas({ sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes), silent: true });
        }
      } finally { store.endBatch(); }
      if (!res.ok) ui && ui.toast && ui.toast(res.reason, 'warn');
      else {
        updateToolbarState();
        showEdgeMenu(edgeMenuEdgeId);
      }
      return;
    }
    if (e.target.closest('[data-edge-delete]') && edgeMenuEdgeId) {
      store.removeEdge(edgeMenuEdgeId);
      selection.edges.clear();
      hideEdgeMenu();
      render();
      return;
    }
    // 그룹 버튼
    const gbtn = e.target.closest('[data-group-action]');
    if (gbtn) {
      const gid = gbtn.closest('.group-box').dataset.groupId;
      const act = gbtn.dataset.groupAction;
      if (act === 'collapse') store.toggleGroupCollapsed(gid);
      else if (act === 'ungroup') store.ungroup(gid);
      return;
    }
    onNodeClick(e);
  });
  nodeLayer.addEventListener('dblclick', onNodeDblClick);
  // 호버 리프트(-2px)를 연결선 좌표에 반영 — 호버 중에도 포트·연결선이 정확히 일치
  nodeLayer.addEventListener('pointerover', (e) => {
    const n = e.target && e.target.closest ? e.target.closest('.node') : null;
    if (n && n.dataset.nodeId && n.dataset.nodeId !== hoverNodeId) {
      hoverNodeId = n.dataset.nodeId;
      renderEdges();
    }
  });
  nodeLayer.addEventListener('pointerout', (e) => {
    const n = e.target && e.target.closest ? e.target.closest('.node') : null;
    if (!n || !n.dataset.nodeId) return;
    const to = e.relatedTarget;
    if (to && typeof n.contains === 'function' && n.contains(to)) return;
    if (hoverNodeId === n.dataset.nodeId) {
      hoverNodeId = null;
      renderEdges();
    }
  });
  // 4차 9절: 영역 제목 버튼(접기/추가/정렬)·영역별 빠른 추가 폼
  if (areaLayer) {
    areaLayer.addEventListener('click', (e) => {
      const cancel = e.target.closest ? e.target.closest('[data-area-cancel]') : null;
      if (cancel) {
        e.preventDefault();
        areaForm = null;
        computeAndRenderAreas();
        return;
      }
      const btn = e.target.closest ? e.target.closest('[data-area-action]') : null;
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const head = btn.closest('.canvas-area-head');
      const key = head ? head.dataset.area : null;
      if (!key) return;
      const act = btn.dataset.areaAction;
      const st0 = state();
      const collapsed = !!(st0.canvas.areas && st0.canvas.areas.collapsed && st0.canvas.areas.collapsed[key]);
      if (act === 'collapse') {
        store.setAreaCollapsed(key, !collapsed);
      } else if (act === 'add') {
        if (areaForm && areaForm.area === key) areaForm = null;
        else areaForm = { area: key, draft: '', date: key === 'upcoming' ? addDaysStr(store.today(), 1) : '' };
        computeAndRenderAreas();
        if (areaForm) {
          if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focusAreaInput);
          else focusAreaInput();
        }
      } else if (act === 'arrange') {
        arrangeArea(key);
      }
    });
    areaLayer.addEventListener('submit', (e) => {
      const form = e.target && e.target.closest ? e.target.closest('[data-area-form]') : null;
      if (!form) return;
      e.preventDefault();
      const key = form.dataset.areaForm;
      const inp = form.querySelector ? form.querySelector('[data-area-add-input]') : null;
      const dateInp = form.querySelector ? form.querySelector('[data-area-add-date]') : null;
      const title = inp ? inp.value : '';
      const dateVal = dateInp ? dateInp.value : areaForm && areaForm.date;
      const node = createAreaItem(key, title, dateVal);
      if (node) {
        areaForm = null; // 한 건 추가 후 폼 닫기(새 노드는 선택되어 바로 편집 가능)
        computeAndRenderAreas();
      }
    });
    areaLayer.addEventListener('input', (e) => {
      if (!areaForm) return;
      const t = e.target;
      if (!t || !t.dataset) return;
      if (t.dataset.areaAddInput) areaForm.draft = t.value;
      if (t.dataset.areaAddDate) areaForm.date = t.value;
    });
    areaLayer.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && areaForm) {
        e.preventDefault();
        e.stopPropagation();
        areaForm = null;
        computeAndRenderAreas();
      }
    });
  }
  nodeLayer.addEventListener('keydown', onEditKey);
  nodeLayer.addEventListener('focusout', onEditBlur);
  if (stickyLayer) {
    stickyLayer.addEventListener('click', onStickyLayerClick);
    stickyLayer.addEventListener('contextmenu', onStickyLayerContextMenu);
    stickyLayer.addEventListener('dblclick', onStickyLayerDblClick);
    stickyLayer.addEventListener('keydown', onStickyKeyDown);
    stickyLayer.addEventListener('focusout', onStickyFocusOut);
    // r17 P0.1: 텍스트 메모 포스트잇 편집 → 메모 항목(memo)에 즉시 동기화(포커스 유지를 위해 입력 중 재렌더 금지)
    // r33: 입력할 때마다 넘치는 글 분량만큼 카드 높이를 DOM 스타일로 즉시 늘린다(포커스·커서 유지)
    stickyLayer.addEventListener('input', (e) => {
      const ta = e.target && e.target.closest ? e.target.closest('.sticky-note-text') : null;
      if (!ta) return;
      const sid = ta.dataset.stickyNoteText;
      const it = state().items[sid];
      if (!it) return;
      const elStNow = ta.closest ? ta.closest('.sticky') : null;
      if (elStNow) {
        growStickyTextToFit(elStNow, sid);
        renderStickyLinks();
      }
      if (noteTextTimer) clearTimeout(noteTextTimer);
      noteTextTimer = setTimeout(() => {
        noteTextTimer = null;
        const cur = ta.value;
        if (state().items[sid] && state().items[sid].memo !== cur) store.updateItem(sid, { memo: cur }, { label: '메모 편집' });
      }, 450);
    });
    stickyLayer.addEventListener('change', (e) => {
      const ta = e.target && e.target.closest ? e.target.closest('.sticky-note-text') : null;
      if (!ta) return;
      const sid = ta.dataset.stickyNoteText;
      if (noteTextTimer) { clearTimeout(noteTextTimer); noteTextTimer = null; }
      if (state().items[sid] && state().items[sid].memo !== ta.value) store.updateItem(sid, { memo: ta.value }, { label: '메모 편집' });
    });
  }
  // P3: 빈 캔버스 더블클릭 → 새 노드 + 제목 입력 → Enter 로 하위 작업 연속 추가
  viewport.addEventListener('dblclick', onViewportDblClick);
  viewport.addEventListener('contextmenu', onViewportContextMenu);
  // 21절: 외부 텍스트/내부 노드 붙여넣기 (입력창에서는 기본 동작 유지)
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('paste', onDocumentPaste);

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  viewport.addEventListener('lostpointercapture', (e) => {
    if (subDrag && subDrag.pointerId === e.pointerId) cancelSubtaskDrag();
    else if (drag && drag.pointerId === e.pointerId) cancelAllPointerGestures();
  });
  window.addEventListener('blur', () => { cancelAllPointerGestures(); });
  window.addEventListener('pagehide', () => { cancelAllPointerGestures(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancelAllPointerGestures();
  });

  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (subDrag) return; // wheel/pinch events cannot change zoom mid-checklist extraction
      if (drag && drag.kind === 'nodes' && drag.moved) return; // 드래그 도중 휠·트랙패드 확대로 화면이 튀지 않게
      if (e.deltaY) {
        const factor = Math.exp(-e.deltaY * 0.0025);
        zoomBy(factor, { x: e.clientX, y: e.clientY });
      } else if (e.deltaX) {
        const v = currentView();
        store.setView({ panX: v.panX - e.deltaX });
      }
    },
    { passive: false }
  );

  // 왼쪽 리스트 → 캔버스 드래그앤드롭
  viewport.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('application/x-lifeos-item')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      viewport.classList.add('drop-target');
    }
  });
  viewport.addEventListener('dragleave', () => viewport.classList.remove('drop-target'));
  viewport.addEventListener('drop', (e) => {
    viewport.classList.remove('drop-target');
    const itemId = e.dataTransfer ? e.dataTransfer.getData('application/x-lifeos-item') || e.dataTransfer.getData('text/plain') : '';
    if (!itemId) return;
    e.preventDefault();
    const item = state().items[itemId];
    if (!item) return;
    const existing = Object.values(state().canvas.nodes).find((n) => n.itemId === itemId);
    const w = screenToWorld(e.clientX, e.clientY);
    if (existing) {
      selectAndFocusNode(existing.id);
      if (ui && ui.toast) ui.toast(`‘${item.title}’은(는) 이미 캔버스에 있어요. 같은 itemId 노드를 선택했습니다.`);
      return;
    }
    const card = canvasAreaOfItem(state(), itemId, store.today()) !== 'projects';
    const node = store.placeOnCanvas(itemId, w.x - 110, w.y - 28, { label: '캔버스로 드래그', canvasCard: card });
    if (node) {
      selection.nodes.clear();
      selection.nodes.add(node.id);
      render();
      if (ui && ui.toast) ui.toast(`‘${item.title}’ 노드 생성 — 같은 itemId 를 참조(데이터 복제 없음)`);
    }
  });

  // r50: 미니맵 클릭 + 드래그 팬 — 누르거나 끌면 그 지점이 뷰포트 중앙으로 온다
  let minimapDrag = null;
  function minimapPanTo(e) {
    const t = minimapCanvas._transform;
    if (!t) return;
    const r = minimapCanvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const wx = (px - t.ox) / t.scale;
    const wy = (py - t.oy) / t.scale;
    const vr = viewport.getBoundingClientRect();
    const v = currentView();
    store.setView({ panX: vr.width / 2 - wx * v.zoom, panY: vr.height / 2 - wy * v.zoom });
  }
  if (minimapCanvas) {
    minimapCanvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      minimapDrag = { pointerId: e.pointerId };
      try { minimapCanvas.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      minimapPanTo(e);
    });
    minimapCanvas.addEventListener('pointermove', (e) => {
      if (!minimapDrag || minimapDrag.pointerId !== e.pointerId) return;
      e.preventDefault();
      minimapPanTo(e);
    });
    const endMinimapDrag = (e) => {
      if (!minimapDrag) return;
      minimapDrag = null;
      try { minimapCanvas.releasePointerCapture(e.pointerId); } catch (err) { /* noop */ }
    };
    minimapCanvas.addEventListener('pointerup', endMinimapDrag);
    minimapCanvas.addEventListener('pointercancel', endMinimapDrag);
  }

  /* --------------------------------- API ---------------------------------- */

  const api = {
    render,
    fitView,
    selectWidget,
    toggleMultiSelect(force) {
      multiSelectMode = typeof force === 'boolean' ? force : !multiSelectMode;
      if (typeof document !== 'undefined' && document.body) document.body.classList.toggle('ws-multi-mode', multiSelectMode);
      if (quickbarEl) quickbarEl.hidden = true;
      const btn = typeof document !== 'undefined' ? document.getElementById('btn-multi-select') : null;
      if (btn) { btn.setAttribute('aria-pressed', String(multiSelectMode)); btn.classList.toggle('active', multiSelectMode); }
      if (multiSelectMode) { selection.edges.clear(); updateSelectionClasses(); }
      if (ui && ui.toast) ui.toast(multiSelectMode ? '다중 선택 모드 — 요소를 눌러 선택/해제하고, 선택된 요소를 끌면 함께 이동해요. (Esc 또는 버튼으로 종료)' : '다중 선택 모드를 종료했어요.');
      return multiSelectMode;
    },
    isMultiSelectMode: () => multiSelectMode,
    focusWidgetItem(itemId) { return focusWidgetItems([itemId], {}); },
    focusUnscheduledWidget,
    getWorkspaceState() { return JSON.parse(JSON.stringify(workspaceOf(state()))); },
    getWidgetScreenRect(widgetId) {
      const elW = root.querySelector(`.ws-widget[data-widget-id="${widgetId}"]`);
      if (!elW || !elW.getBoundingClientRect) return null;
      const r = elW.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, docked: elW.dataset.docked === '1' };
    },
    getWidgetEl(widgetId) { return root.querySelector(`.ws-widget[data-widget-id="${widgetId}"]`); },
    getNodeSizes: () => Object.fromEntries(sizes),
    getStickySizes: () => Object.fromEntries(stickySizes),
    animateArrange,
    autoFitSticky,
    setZoom,
    zoomBy,
    centerOnNode,
    selectAndFocusNode,
    clearSelection,
    cancelConnect,
    getSelection: () => ({ nodes: Array.from(selection.nodes), edges: Array.from(selection.edges), stickies: Array.from(selection.stickies), widgets: Array.from(selection.widgets) }),
    selectionActions,

    /** 포스트잇 생성 — 캔버스 영역 한가운데(기본 스틸 블루) */
    createStickyAtCenter() {
      const r = viewport.getBoundingClientRect();
      return api.createStickyAt(r.left + r.width / 2, r.top + r.height / 2 + 90);
    },

    /** 지정한 화면 좌표에 새 포스트잇 생성(기본 스틸 블루 · 240×180) — 항목 입력 바로 시작 */
    createStickyAt(clientX, clientY) {
      const w = screenToWorld(clientX, clientY);
      // r50: 화면 고정 위젯(오늘·예정·미정·집중 도구) 뒤에 숨지 않게 위젯 사각형도 장애물로 피한다
      const pos = findOpenStickyPosition(state(), w.x - STICKY_DEFAULT_SIZE.w / 2, w.y - STICKY_DEFAULT_SIZE.h / 2, STICKY_DEFAULT_SIZE.w, STICKY_DEFAULT_SIZE.h, widgetObstaclesWorld());
      // r17 P0.1: 캔버스 포스트잇도 메모 항목에서 만든다(사이드바 메모 목록과 같은 원본 · 같은 id)
      store.beginBatch('메모 추가');
      const note = store.addItem({ title: '메모', memo: '', type: 'note', category: 'idea', source: 'canvas', noteColor: 'lime' }, { label: '메모 추가' });
      const st = note ? store.placeNoteOnCanvas(note.id, { x: pos.x, y: pos.y, w: STICKY_DEFAULT_SIZE.w, h: STICKY_DEFAULT_SIZE.h, collapsed: false, autoH: true }, { label: '메모 추가' }) : null;
      if (!st) { store.cancelBatch(); return null; }
      store.endBatch();
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.stickies.add(st.id);
      stickyEdit = null;
      noteTextFocus = st.id;
      render();
      // r50: 새 포스트잇으로 부드럽게 팬 + 살짝 줌인 + 위젯 회피 + 파란 펄스
      requestAnimationFrame(() => revealCreated('sticky', st.id));
      return st;
    },

    /** 캔버스 영역 한가운데에 새 작업 노드 생성 (겹치면 아래 빈 자리로) — 제목→하위 작업 연속 입력 시작 */
    createNodeAtCenter(title) {
      const r = viewport.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2 + Math.random() * 40 - 20;
      const node = api.createNodeAt(cx, cy, { title: title || '새 작업', chain: true, label: '새 노드' });
      return node;
    },

    /** P3/23절: 빈 캔버스 더블클릭(또는 터치 두 번 탭)·우클릭한 지점에 새 노드 생성 + 제목 즉시 입력 */
    createNodeAt(clientX, clientY, opts) {
      const o = opts || {};
      const w = screenToWorld(clientX, clientY);
      store.beginBatch(o.label || '빈 캔버스에 새 노드');
      const created = store.addItem({ title: o.title || '새 작업', type: 'task', category: o.category || 'life', source: 'canvas' }, { source: 'canvas', label: o.label || '빈 캔버스에 새 노드' });
      // r50: 화면 고정 위젯 뒤에 숨지 않게 위젯 사각형도 피해 배치
      const pos0 = findOpenNodePosition(state(), w.x - 150, w.y - 28, { sizes });
      const pos = avoidWidgetsForNode(pos0, LAYOUT.nodeW, LAYOUT.nodeH);
      const node = store.placeOnCanvas(created.id, pos.x, pos.y, { label: o.label || '빈 캔버스에 새 노드', canvasCard: true });
      if (node) {
        selection.nodes.clear();
        selection.edges.clear();
        selection.stickies.clear();
        selection.nodes.add(node.id);
        editing = { nodeId: node.id, kind: 'title', chain: o.chain !== false, createdNew: true };
        render();
        // r50: 새 노드·새 프로젝트로 부드럽게 팬 + 살짝 줌인 + 위젯 회피 + 파란 펄스
        requestAnimationFrame(() => revealCreated('node', node.id));
      } else {
        store.cancelBatch();
      }
      return node;
    },

    /** 8-5절 우클릭 새 프로젝트 — 생성 즉시 제목 입력 */
    createProjectAt(clientX, clientY) {
      return api.createNodeAt(clientX, clientY, { title: '새 프로젝트', category: 'project', chain: false, label: '새 프로젝트' });
    },

    /** 8-4절 노드 외부 + 버튼 — 비겹침 위치에 하위 작업 생성 + 자동 연결 + 즉시 제목 입력 */
    createChildAt,

    /** r33: 내부 정렬 — 루트(큰 틀) 위치는 그대로 두고 하위·손자 노드와 연결선만 반듯하게 재정렬 (Undo 1회) */
    alignSubtreesInPlace(opts) {
      const res = store.alignSubtreesInPlace(Object.assign({ sizes: layoutSizesObj(), stickySizes: Object.fromEntries(stickySizes) }, opts || {}));
      if (!res) return null;
      const nNodes = res.changed || 0;
      const nStickies = res.stickiesChanged || 0;
      const nShifted = (res.shiftedRoots || []).length;
      if (nNodes > 0 || nStickies > 0 || nShifted > 0) render();
      if (ui && ui.toast) {
        if (nNodes > 0 || nStickies > 0 || nShifted > 0) {
          const parts = [];
          if (nNodes > 0) parts.push(`하위 노드 ${nNodes}개`);
          if (nStickies > 0) parts.push(`포스트잇 ${nStickies}개`);
          if (nShifted > 0) parts.push(`클러스터 ${nShifted}개 이동`);
          ui.toast(`내부 정렬: ${parts.join(' · ')} 정돈${nShifted > 0 ? '' : ' — 루트 위치는 그대로'}`, 'success', {
            actionLabel: '실행 취소',
            onAction: () => { store.undo(); render(); },
          });
        } else {
          ui.toast('내부 정렬: 하위 노드가 이미 반듯해요.');
        }
      }
      return res;
    },

    /**
     * 자동 정렬 r16 — 프로젝트 계층 · 독립 작업(오늘/예정/미정) · 독립 포스트잇 · 화면 고정 위젯까지 정렬.
     *  - 잠긴 요소·도킹된 위젯은 그대로 두고, 사용자가 정한 위젯 크기를 유지한다.
     *  - 배율은 무조건 축소하지 않는다(현재 배율 유지 · 55% 미만이면 읽을 수 있게 복구).
     */
    runAutoArrange(opts) {
      const s0 = state();
      const ws0 = workspaceOf(s0);
      const defs0 = wsDefaults(s0);
      const linkedWidgets = [];
      const fixedWidgets = [];
      const freeFixed = [];
      const vpr = viewport.getBoundingClientRect();
      const vw = vpr.width || 1000, vh = vpr.height || 700;
      const orderKeys = WS_WIDGET_KEYS.concat(WS_EXTRA_WIDGET_KEYS);
      for (const id of Object.keys(ws0.widgets)) {
        const w0 = ws0.widgets[id];
        if (!w0 || w0.docked || w0.present === false) continue;
        const eff0 = wsEffectiveWidget(id, ws0, defs0);
        const elW = findWidgetEl(id);
        const ww = elW ? elW.offsetWidth : w0.w, hh = elW ? elW.offsetHeight : w0.h;
        if (w0.zoomLinked) { linkedWidgets.push({ id, x: eff0.x, y: eff0.y, w: ww, h: hh, locked: !!w0.locked, docked: false }); continue; }
        if (w0.locked) { fixedWidgets.push({ id, x: eff0.x, y: eff0.y, w: ww, h: hh }); continue; }
        freeFixed.push({ id, x: eff0.x, y: eff0.y, w: ww, h: hh });
      }
      // 화면 고정 위젯: 뷰포트 아래쪽부터 줄 맞춤(빈 공간 자동 정리 · 겹침 방지 · 잠긴 위젯 고정)
      freeFixed.sort((a, b) => orderKeys.indexOf(a.id) - orderKeys.indexOf(b.id));
      const occupied = fixedWidgets.map((w) => Object.assign({}, w));
      const fixedPos = {};
      let cursorX = 16, rowBottom = vh - 16, rowH = 0;
      // 첫 줄에 들어가는 박스들의 최대 높이 — 이 높이를 기준으로 윗선을 통일한다
      let firstRowW = 16, firstRowH = 0;
      for (const w of freeFixed) {
        if (firstRowW > 16 && firstRowW + w.w > vw - 16) break;
        firstRowH = Math.max(firstRowH, w.h);
        firstRowW += w.w + 16;
      }
      let firstRow = true;
      for (const w of freeFixed) {
        let x = cursorX;
        if (x > 16 && x + w.w > vw - 16) { rowBottom = rowBottom - (firstRow ? firstRowH : rowH) - 16; rowH = 0; x = 16; firstRow = false; }
        let y = rowBottom - (firstRow ? firstRowH : w.h);
        for (let guard = 0; guard < 24; guard += 1) {
          const hit = occupied.find((p) => x < p.x + p.w + 16 && x + w.w + 16 > p.x && y < p.y + p.h + 16 && y + w.h + 16 > p.y);
          if (!hit) break;
          rowBottom = Math.min(...occupied.filter((p) => x < p.x + p.w + 16 && x + w.w + 16 > p.x).map((p) => p.y)) - 16;
          y = rowBottom - w.h;
          if (y < 8) { x = Math.max(16, x + w.w + 16); y = Math.max(8, vh - w.h - 16); rowBottom = y + w.h; break; }
        }
        y = Math.max(8, y);
        fixedPos[w.id] = { x: Math.round(x), y: Math.round(y) };
        occupied.push({ id: w.id, x, y, w: w.w, h: w.h });
        cursorX = x + w.w + 16;
        rowH = Math.max(rowH, w.h);
      }
      for (const w of fixedWidgets) fixedPos[w.id] = { x: Math.round(w.x), y: Math.round(w.y) };
      const extraObstacles = linkedWidgets.map((w) => ({ id: 'ws:' + w.id, x: w.x, y: w.y, w: w.w, h: w.h }));
      const res = animateArrange(Object.assign({
        sizes: layoutSizesObj(),
        stickySizes: Object.fromEntries(stickySizes),
        widgets: linkedWidgets,
        extraObstacles,
        fixedWidgets: fixedPos,
        skipIndependent: false,
      }, opts || {}));
      if (res) {
        if (ui && ui.toast) {
          const nMoved = Object.keys(res.moved).length + Object.keys(res.widgets || {}).length + Object.keys(res.stickies || {}).length;
          ui.toast(`전체 정렬: ${nMoved}개 요소 정돈 · 잠금 ${res.skipped.length}개 유지`, 'success', {
            actionLabel: '실행 취소',
            onAction: () => {
              store.undo();
              render();
              if (ui && ui.toast) ui.toast('전체 정렬을 되돌렸어요.');
            },
          });
        }
      }
      if (currentView().zoom < 0.55) setZoom(0.55);
      // r17 P0.2 자동 줌 — 소수의 항목은 읽을 수 있는 배율(≥80%)에서 한 화면에 정리하고,
      //  많은 항목은 현재 배율을 유지한다(과도한 축소 금지 · 전체 화면 맞춤과 구분).
      try {
        const rectsA = [];
        const sNow = state();
        for (const n of Object.values(sNow.canvas.nodes)) {
          if (!isRenderedNode(sNow, n) || isHiddenByGroup(n)) continue;
          const r = getNodeRect(n.id);
          if (r) rectsA.push(r);
        }
        for (const st of Object.values(sNow.stickies || {})) {
          if (isStickyHidden(st)) continue;
          const sz = stickySizes.get(st.id) || { w: st.w, h: st.h };
          rectsA.push({ x: st.x, y: st.y, w: sz.w, h: sz.h });
        }
        const wsNow = workspaceOf(sNow);
        const defsNow = wsDefaults(sNow);
        for (const id of Object.keys(wsNow.widgets)) {
          const w0 = wsNow.widgets[id];
          if (!w0 || w0.docked || w0.present === false || !w0.zoomLinked) continue;
          const e0 = wsEffectiveWidget(id, wsNow, defsNow);
          const elW = findWidgetEl(id);
          rectsA.push({ x: e0.x, y: e0.y, w: elW ? elW.offsetWidth : w0.w, h: elW ? elW.offsetHeight : w0.h });
        }
        if (rectsA.length) {
          let ax0 = Infinity, ay0 = Infinity, ax1 = -Infinity, ay1 = -Infinity;
          for (const r of rectsA) { ax0 = Math.min(ax0, r.x); ay0 = Math.min(ay0, r.y); ax1 = Math.max(ax1, r.x + r.w); ay1 = Math.max(ay1, r.y + r.h); }
          const bw = Math.max(1, ax1 - ax0) + 96, bh = Math.max(1, ay1 - ay0) + 96;
          const fitZ = Math.min(vw / bw, vh / bh);
          const curZ = currentView().zoom;
          let targetZ = curZ;
          if (curZ < 0.8) targetZ = Math.max(0.8, Math.min(1, fitZ));
          else if (fitZ < curZ) targetZ = Math.max(0.8, fitZ);
          targetZ = Math.round(targetZ * 1000) / 1000;
          const ccx = (ax0 + ax1) / 2, ccy = (ay0 + ay1) / 2;
          store.setView({ zoom: targetZ, panX: Math.round(vw / 2 - ccx * targetZ), panY: Math.round(vh / 2 - ccy * targetZ) });
        }
      } catch (e) { /* 자동 줌 보정 실패는 무시(배치 결과는 유지) */ }
      return res;
    },

    /** 15절 공통 Focus Navigation — 단일 작업/프로젝트를 카메라로 찾아가 강조 */
    focusOnItems(itemIds, opts) {
      return focusOnItems(itemIds, opts);
    },
    focusItem(itemId, opts) {
      return focusOnItems([itemId], opts);
    },
    screenToWorld(clientX, clientY) { return screenToWorld(clientX, clientY); },
    getViewportRect() { const r = viewport.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
    /** r17 P0.1: 메모 위치 아이콘 → 해당 포스트잇으로 이동 + 짧은 하이라이트(1.4초) */
    focusSticky(stickyId) {
      const st = state().stickies[stickyId];
      if (!st) return false;
      selection.nodes.clear();
      selection.edges.clear();
      selection.stickies.clear();
      selection.widgets.clear();
      selection.stickies.add(stickyId);
      const r = viewport.getBoundingClientRect();
      const v = currentView();
      const sz = stickySizes.get(stickyId) || { w: st.w, h: st.h };
      const w = st.w || sz.w, h = Math.max(60, sz.h || st.h || 140);
      const panX = r.width / 2 - (st.x + w / 2) * v.zoom;
      const panY = r.height / 2 - (st.y + h / 2) * v.zoom;
      store.setView({ panX, panY });
      stickyHighlightId = stickyId;
      render();
      if (stickyHighlightTimer) clearTimeout(stickyHighlightTimer);
      stickyHighlightTimer = setTimeout(() => {
        stickyHighlightTimer = null;
        stickyHighlightId = null;
        renderStickies();
      }, 3000);
      return true;
    },
    copySelection,
    pasteInternal,
    duplicateSelection,
    pasteExternalText,

    /** 좌측 목록 행을 캔버스 위에 놓았을 때: 그 자리에 노드로 올린다(이미 있으면 선택) */
    placeItemAtScreen(itemId, clientX, clientY) {
      const item = state().items[itemId];
      if (!item) return null;
      const existing = Object.values(state().canvas.nodes).find((n) => n.itemId === itemId);
      if (existing) {
        selection.nodes.clear();
        selection.nodes.add(existing.id);
        render();
        selectAndFocusNode(existing.id);
        if (ui && ui.toast) ui.toast(`‘${item.title}’은(는) 이미 캔버스에 있어요. 같은 itemId 노드를 선택했습니다.`);
        return existing;
      }
      const w = screenToWorld(clientX, clientY);
      const card = canvasAreaOfItem(state(), itemId, store.today()) !== 'projects';
      const node = store.placeOnCanvas(itemId, w.x - 110, w.y - 28, { label: '캔버스로 드래그', canvasCard: card });
      if (node) {
        selection.nodes.clear();
        selection.nodes.add(node.id);
        render();
        if (ui && ui.toast) ui.toast(`‘${item.title}’ 노드 생성 — 같은 itemId 를 참조(데이터 복제 없음)`);
      }
      return node;
    },
    hideContextMenu,

    /** P3: 하위 작업을 부모 노드 오른쪽 빈 자리에 이미 연결된(parent_child) 자식 노드로 펼친다 */
    branchSubtask: branchSubtaskToNode,

    /** 키보드 처리 (입력창에 포커스가 없을 때만 app.js 가 호출) */
    handleKey(e) {
      if (e.key === ' ') {
        spaceHeld.value = true;
        viewport.classList.add('space-pan');
        return false;
      }
      if (e.key === 'F2') {
        if (selection.nodes.size === 1) {
          e.preventDefault();
          startTitleEdit(Array.from(selection.nodes)[0]);
          return true;
        }
        return false;
      }
      if (e.key === 'Escape') {
        if (wsForm) { e.preventDefault(); wsForm = null; renderWidgets(); return true; }
        if (wsItemDrag) { finishWsItemDrag(null, true); return true; }
        if (wsDrag) { finishWidgetDrag(null, true); return true; }
        if (wsResize) { finishWidgetResize(null, true); return true; }
        if (stickyItemDrag) {
          cancelStickyItemDrag();
          return true;
        }
        if (stickyDrag) {
          stickyDrag = null;
          clearStickyAttachMarks();
          renderStickies();
          return true;
        }
        if (stickyResize) {
          finishStickyResize(e, true);
          return true;
        }
        if (stickyEdit) {
          stickyEdit = null;
          renderStickies();
          return true;
        }
        const aeEsc = typeof document !== 'undefined' ? document.activeElement : null;
        if (aeEsc && aeEsc.closest && aeEsc.closest('.sticky-note-text')) {
          aeEsc.blur();
          return true;
        }
        if (stickyMenuId || stickyMenuSub) {
          stickyMenuId = null;
          stickyMenuSub = null;
          renderStickies();
          return true;
        }
        if (subDrag) {
          cancelSubtaskDrag();
          return true;
        }
        if (connecting) {
          cancelConnect('esc');
          return true;
        }
        if (editing) {
          editing = null;
          renderNodes();
          return true;
        }
        if (focusState) {
          clearFocusState();
          return true;
        }
        if (selection.nodes.size || selection.edges.size || selection.stickies.size || selection.widgets.size) {
          clearSelection();
          return true;
        }
        if (multiSelectMode) { api.toggleMultiSelect(false); return true; }
        return false;
      }
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey || e.altKey) && e.altKey) return false;
      // 20·21절 표준 PC 단축키 (입력창에서는 app.js 가 먼저 텍스트 편집을 우선한다)
      if ((e.ctrlKey || e.metaKey) && key === 'a') {
        e.preventDefault();
        selectAllVisible();
        return true;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'c') {
        if (copySelection()) e.preventDefault();
        return true;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'x') {
        if (cutSelection()) e.preventDefault();
        return true;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'd') {
        e.preventDefault();
        duplicateSelection();
        return true;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'v') {
        if (clipboard && clipboard.payload && Date.now() - clipboardAt < 3000) {
          e.preventDefault();
          pasteInternal();
          return true;
        }
        return false; // 외부 텍스트는 paste 이벤트에서 처리
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return false;

      const arrowPan = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }[e.key];
      if (arrowPan) {
        e.preventDefault();
        const v = currentView();
        store.setView({ panX: v.panX + arrowPan[0], panY: v.panY + arrowPan[1] });
        return true;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection.edges.size) {
          e.preventDefault();
          selectionActions().deleteEdges();
          return true;
        }
        if (selection.stickies.size && !selection.nodes.size) {
          e.preventDefault();
          selectionActions().deleteStickies();
          return true;
        }
        if (selection.nodes.size) {
          e.preventDefault();
          // 5-6: 삭제는 데이터를 실제로 삭제한다(체크리스트로 되살아나지 않음). 연결 해제는 별도 동작.
          selectionActions().deleteNodesData();
          return true;
        }
        return false;
      }
      if (key === 'n') {
        e.preventDefault();
        api.createNodeAtCenter();
        return true;
      }
      if (key === 'l' && selection.nodes.size) {
        e.preventDefault();
        selectionActions().lockSelected();
        return true;
      }
      if ((key === 'c' || key === 'e') && selection.nodes.size) {
        e.preventDefault();
        selectionActions().collapseSelected();
        return true;
      }
      if (key === 'g') {
        e.preventDefault();
        store.setSetting('showMinimap', false);
        return true;
      }
      if (key === 'm') {
        e.preventDefault();
        store.setSetting('showMinimap', !(state().settings.showMinimap !== false && state().canvas.showMinimap !== false));
        return true;
      }
      if (key === '0') {
        e.preventDefault();
        setZoom(1);
        return true;
      }
      if (key === '1' || key === 'f' && e.shiftKey) {
        e.preventDefault();
        fitView();
        return true;
      }
      if (key === '2' && selection.nodes.size) {
        e.preventDefault();
        const id = Array.from(selection.nodes)[0];
        centerOnNode(id);
        return true;
      }
      if (key === '+' || key === '=') {
        e.preventDefault();
        zoomBy(1.15);
        return true;
      }
      if (key === '-') {
        e.preventDefault();
        zoomBy(1 / 1.15);
        return true;
      }
      return false;
    },
    handleKeyUp(e) {
      if (e.key === ' ') {
        spaceHeld.value = false;
        viewport.classList.remove('space-pan');
      }
    },
    _internal: {
      selection,
      sizes,
      stickySizes,
      nodeIdOfItem,
      getEditing: () => editing,
      submitEdit: submitEditValue,
      branchSubtaskToNode,
      getSubDrag: () => subDrag,
      getWsDrag: () => wsDrag,
      getWsResize: () => wsResize,
      getWsItemDrag: () => wsItemDrag,
      getStickyDrag: () => stickyDrag,
      getStickyResize: () => stickyResize,
      getStickyItemDrag: () => stickyItemDrag,
      getStickyEdit: () => stickyEdit,
      getStickyMenuId: () => stickyMenuId,
      getPinch: () => pinch,
      getDrag: () => drag,
      getEditingInfo: () => editing,
      getClipboard: () => clipboard,
      getFocusState: () => focusState,
      getPendingLinkDrop: () => pendingLinkDrop,
      createChildAt,
      isIgnoringPointers: () => ignoreUntilPointersClear,
      getPointerCount: () => pointers.size,
      isEmptyCanvasTarget,
      pointerPair,
      showContextMenu,
      hideContextMenu,
      isContextMenuOpen: () => !!ctxMenu,
      runStickyAction,
      onStickyLayerContextMenu,
    },
  };

  // 초기 렌더
  render();
  // r11: 웹폰트가 늦게 적용되면 카드 높이가 달라져 포트 위치가 바뀐다 — 폰트 준비 후 연결선 재정렬
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready && document.fonts.ready.then) {
    document.fonts.ready.then(() => scheduleEdgeReflowFromDom()).catch(() => {});
  }
  return api;
}
