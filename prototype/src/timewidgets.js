/*
 * PPLAN (피플랜) r15 — 홈·캔버스 공용 시간·달력 위젯
 *  - 포커스 타이머(15/30/45/60 프리셋 + 직접 입력) · 스톱워치: 실제 시각(Date.now) 기준 계산
 *    → 백그라운드 탭·홈↔캔버스 이동·새로고침 후에도 측정 시간이 이어진다(localStorage 저장).
 *  - 캘린더: 날짜 중심 탐색(월 이동 · 일정 있는 날 점/개수 · 날짜 선택 시 그 날 일정 표시 · 날짜에 할 일 추가)
 *  - 두 화면(홈 자유 위젯 · 캔버스 위젯)이 같은 상태를 공유한다. 위치만 각 화면 워크스페이스가 따로 관리.
 */
import { buildUnifiedLeftModel, effectiveDueAt } from './store.js?v=r17-20270101e';

export const TIMER_PRESETS = [10, 30, 60]; // r19 확정: 10분 · 30분 · 60분
export const TIMER_KEY = 'pplan:focus-timer';
export const STOPWATCH_KEY = 'pplan:stopwatch';

let storeRef = null;
let uiRef = null;
let bound = false;
let calView = null; // { y, m }
let calSelected = null; // null = 날짜 미선택(기본: 상세 목록 접힘)
let tickHandle = null;
let focusTab = 'timer'; // 집중 도구 기본 탭: 타이머
const MINI_KEY = 'pplan:focus-mini'; // r20: 간단히(숫자 클릭 토글) 미니 모드 저장 키
let focusMini = (() => { try { return window.localStorage.getItem(MINI_KEY) === '1'; } catch (e) { return false; } })();
function saveFocusMini() { try { window.localStorage.setItem(MINI_KEY, focusMini ? '1' : '0'); } catch (e) { /* 저장 불가 무시 */ } }
let audioCtx = null;
let layoutCb = null; // 콘텐츠 높이가 바뀐 직후 호출할 재배치 콜백(홈 벤토 등)

/* r47: 간단히 보기(미니) 전역 플로팅 링 — 홈·캔버스·메모·보관함 어디서도 화면 최상단에 떠서 겹쳐 보인다.
 *  - position: fixed · z-index 390 (드로어 380 위, 모달 400 아래)
 *  - 링을 6px 이상 끌면 화면 안에서 이동(viewport 안으로 clamp) · 위치는 localStorage 에 저장
 *  - 200ms 미만 · 6px 미만의 짧은 클릭은 간단히 보기 종료(전체 카드로 복귀)
 *  - 기본(저장 없음)은 오른쪽 아래 구석. */
const MINI_POS_KEY = 'pplan:focus-mini-pos';
const FLOAT_DRAG_DIST = 6;
const FLOAT_CLICK_MS = 200;
/* r48: 미니 해제는 절대 화면을 홈으로 강제 전환하지 않는다 — 캔버스/드로어 등 지금 보던 화면 그대로 제자리에서 전체 카드가 돌아온다 */
let miniPos = loadMiniPos();
/* r51: 미니 진입 시에는 저장 좌표(기본 구석)가 아니라 "그 자리에서 배경만 사라지는" 자리 — 지금 보고 있는 집중 도구 위젯의 화면 사각형 — 에 플로팅 링을 놓는다.
 *      사용자가 이번 미니 세션에서 직접 끌어 옮기면(miniUserDragged) 그 위치를 탭/화면을 옮겨도 유지한다.
 * r55: 앵커는 "미니로 줄어든 뒤의 위젯 중심"이 아니라 전환 직전 눈에 보이던 링(또는 스톱워치 표시)의 실제 화면 중심이다. */
let miniUserDragged = false;
let miniAnchor = null; // r55: 미니 진입 순간 보이던 링/스톱워치 표시의 화면 중심 { cx, cy }
let miniAnchorView = null; // r55: miniAnchor 를 잰 화면('home'|'canvas') — 실제로 화면을 옮겼을 때만 새 화면 자리로 다시 잡는다
let floatEl = null;
let floatDrag = null;
let floatSwallowUntil = 0;
function loadMiniPos() {
  try {
    const raw = window.localStorage.getItem(MINI_POS_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (p && typeof p.left === 'number' && typeof p.top === 'number' && isFinite(p.left) && isFinite(p.top)) return { left: p.left, top: p.top };
  } catch (e) { /* 저장 접근 불가 무시 */ }
  return null;
}
function saveMiniPos() {
  try {
    if (miniPos) window.localStorage.setItem(MINI_POS_KEY, JSON.stringify({ left: Math.round(miniPos.left), top: Math.round(miniPos.top) }));
    else window.localStorage.removeItem(MINI_POS_KEY);
  } catch (e) { /* 무시 */ }
}
function floatViewport() {
  return { vw: (typeof window !== 'undefined' && window.innerWidth) || 1280, vh: (typeof window !== 'undefined' && window.innerHeight) || 800 };
}
function clampFloatPos(left, top) {
  const { vw, vh } = floatViewport();
  const w = (floatEl && floatEl.offsetWidth) || 172;
  const h = (floatEl && floatEl.offsetHeight) || 168;
  return {
    left: Math.max(8, Math.min(vw - w - 8, left)),
    top: Math.max(8, Math.min(vh - h - 8, top)),
  };
}
function applyFloatStyle(p) {
  if (!floatEl) return;
  floatEl.style.left = `${Math.round(p.left)}px`;
  floatEl.style.top = `${Math.round(p.top)}px`;
}
/* r51: 현재 화면(홈/캔버스)에 보이는 집중 도구 위젯 요소 — 플로팅 링의 기준 자리 */
function focusAnchorHost() {
  if (typeof document === 'undefined' || !document.body) return null;
  const isCanvas = document.body.classList.contains('canvas-mode');
  if (isCanvas) {
    const w = document.querySelector('.ws-widget.ws-w-focus-clean');
    if (w && w.getBoundingClientRect().width > 0) return w;
    return null;
  }
  const card = document.querySelector('#h41-focus');
  if (card && card.getBoundingClientRect().width > 0) return card;
  return null;
}
/** r55: 지금 보이는 화면 키 — 미니 앵커가 홈 기준인지 캔버스 기준인지 구분한다 */
function focusViewKey() {
  if (typeof document === 'undefined' || !document.body) return 'home';
  return document.body.classList.contains('canvas-mode') ? 'canvas' : 'home';
}
/** r55: 집중 도구 안에서 "지금 눈에 보이는 기준 요소" — 타이머는 링(.tw-ring-wrap), 스톱워치는 스톱워치 표시 영역 */
function focusAnchorInner(host, tab) {
  if (!host || !host.querySelector) return null;
  const isSw = tab === 'stopwatch';
  const el = host.querySelector(isSw ? '.tw-pane-stopwatch' : '.tw-pane-timer .tw-ring-wrap');
  if (!el || !el.getBoundingClientRect) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}
/** r55: 미니 진입 직전 호스트(위젯/카드)의 실제 표시 요소 중심 — 위젯 상자 중심이 아니라 링/스톱워치 표시의 중심 */
function measureFocusAnchor(host) {
  const h = host || focusAnchorHost();
  if (!h || !h.getBoundingClientRect) return null;
  const inner = focusAnchorInner(h, focusTab) || h;
  const r = inner.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
}
function applyFloatPos() {
  if (!floatEl || floatEl.hidden) return;
  if (miniUserDragged && miniPos) { applyFloatStyle(clampFloatPos(miniPos.left, miniPos.top)); return; }
  const viewNow = focusViewKey();
  // r55: 같은 화면에서 레이아웃이 다시 그려질 때(applyLayout)는 진입 때 잰 앵커를 그대로 유지하고,
  //      실제로 화면(홈↔캔버스)을 옮겼거나 앵커가 없을 때만 현재 호스트에서 다시 잰다.
  if (!miniAnchor || (miniAnchorView && miniAnchorView !== viewNow)) {
    const a = measureFocusAnchor();
    if (a) { miniAnchor = a; miniAnchorView = viewNow; }
  }
  let p = null;
  if (miniAnchor) {
    // r55: 플로팅 링(또는 스톱워치 표시)의 "렌더된 중심"이 앵커와 정확히 같도록 현재 위치에서 차이만큼만 옮긴다
    const fr = floatEl.getBoundingClientRect();
    const inner = focusAnchorInner(floatEl, focusTab);
    const ir = inner ? inner.getBoundingClientRect() : fr;
    const icx = ir.left + ir.width / 2;
    const icy = ir.top + ir.height / 2;
    p = clampFloatPos(fr.left + (miniAnchor.cx - icx), fr.top + (miniAnchor.cy - icy));
  }
  if (!p && miniPos) p = clampFloatPos(miniPos.left, miniPos.top);
  if (!p) {
    const { vw, vh } = floatViewport();
    const w = floatEl.offsetWidth || 172;
    const h = floatEl.offsetHeight || 168;
    p = clampFloatPos(vw - w - 28, vh - h - 28);
  }
  applyFloatStyle(p);
}
function shouldFloat() {
  if (!focusMini) return false;
  if (typeof document === 'undefined' || !document.body) return false;
  if (document.body.classList.contains('mobile-mode')) return false; // 모바일 화면은 이번 범위 아님
  return true;
}
function ensureFloatEl() {
  if (floatEl && floatEl.isConnected) return floatEl;
  if (typeof document === 'undefined' || !document.body) return null;
  const el = document.createElement('div');
  el.id = 'tw-mini-float';
  el.className = 'tw-mini-float';
  el.setAttribute('data-tw-mini-float', '1');
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', '간단히 보기 타이머 · 끌어서 옮기기');
  el.innerHTML = twFocusHtml();
  document.body.appendChild(el);
  bindFloatEvents(el);
  floatEl = el;
  return el;
}
function bindFloatEvents(el) {
  el.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button != null && e.button !== 0) return;
    const t = e.target;
    if (t && t.closest && t.closest('[data-tw-act="toggle"], [data-tw-act="reset"], [data-tw-act="edit-timer"], [data-tw-act="tab"], input, textarea, select')) return;
    const r = el.getBoundingClientRect();
    const onToggle = !!(t && t.closest && t.closest('[data-tw-act="mini-toggle"]'));
    floatDrag = {
      pointerId: e.pointerId, startX: e.clientX, startY: e.clientY,
      startLeft: r.left, startTop: r.top, moved: false, t: Date.now(), onToggle,
    };
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('pointermove', onFloatMove, true);
      window.addEventListener('pointerup', onFloatUp, true);
      window.addEventListener('pointercancel', onFloatUp, true);
    }
  });
  el.addEventListener('click', (e) => {
    if (Date.now() < floatSwallowUntil) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
function onFloatMove(e) {
  if (!floatDrag) return;
  if (floatDrag.pointerId != null && e.pointerId != null && e.pointerId !== floatDrag.pointerId) return;
  const dx = e.clientX - floatDrag.startX;
  const dy = e.clientY - floatDrag.startY;
  if (!floatDrag.moved && Math.hypot(dx, dy) < FLOAT_DRAG_DIST) return;
  if (!floatDrag.moved) {
    floatDrag.moved = true;
    if (floatEl) floatEl.classList.add('is-dragging');
    if (document.documentElement) document.documentElement.classList.add('tw-float-dragging');
  }
  if (e.cancelable) e.preventDefault();
  const p = clampFloatPos(floatDrag.startLeft + dx, floatDrag.startTop + dy);
  miniPos = { left: p.left, top: p.top };
  applyFloatStyle(p);
}
function onFloatUp(e) {
  if (!floatDrag) return;
  if (e && floatDrag.pointerId != null && e.pointerId != null && e.pointerId !== floatDrag.pointerId) return;
  window.removeEventListener('pointermove', onFloatMove, true);
  window.removeEventListener('pointerup', onFloatUp, true);
  window.removeEventListener('pointercancel', onFloatUp, true);
  const d = floatDrag;
  floatDrag = null;
  if (floatEl) floatEl.classList.remove('is-dragging');
  if (document.documentElement) document.documentElement.classList.remove('tw-float-dragging');
  if (d.moved) {
    miniUserDragged = true; // r51: 사용자가 직접 끌어 옮긴 위치 — 탭/화면 이동에도 유지
    saveMiniPos();
    floatSwallowUntil = Date.now() + 350; // 드래그 뒤 따라오는 click 이 미니 종료를 잘못 누르지 않게
    return;
  }
  if (d.onToggle) {
    floatSwallowUntil = Date.now() + 350;
    if ((Date.now() - d.t) < FLOAT_CLICK_MS) twToggleFocusMini(); // 짧은 클릭만 전체 카드로 복귀
  }
}
/** r47: 플로팅 링 표시 상태를 DOM 과 동기화한다 */
function syncFocusFloat() {
  if (typeof document === 'undefined' || !document.body) return;
  const on = shouldFloat();
  if (document.documentElement) document.documentElement.classList.toggle('tw-float-on', on);
  document.body.classList.toggle('tw-float-on', on);
  if (on) {
    const el = ensureFloatEl();
    if (!el) return;
    if (!el.querySelector('.tw-focus')) el.innerHTML = twFocusHtml();
    el.hidden = false;
    applyFloatPos();
  } else if (floatEl) {
    floatEl.hidden = true;
  }
}
/** r47: 플로팅 링 상태(테스트·검증용) */
export function twFocusFloatState() {
  const el = floatEl && floatEl.isConnected ? floatEl : null;
  const r = el ? el.getBoundingClientRect() : null;
  return {
    active: shouldFloat(),
    hidden: el ? !!el.hidden : true,
    left: r ? Math.round(r.left) : null,
    top: r ? Math.round(r.top) : null,
    width: r ? Math.round(r.width) : null,
    height: r ? Math.round(r.height) : null,
  };
}

/** r20: 간단히(미니) 모드 상태 — 숫자(링 가운데 숫자/스톱워치 큰 숫자)를 클릭하면 토글 */
export function twFocusMini() { return focusMini; }
/** r51/r55: 화면(홈↔캔버스)을 실제로 옮겼을 때만 — 사용자가 끌지 않았으면 새 화면의 위젯 자리로 플로팅 링을 다시 맞춘다.
 *  같은 화면에서 applyLayout 이 다시 불릴 때(스토어 갱신 등) 미니 진입 때 잰 앵커를 지우지 않는다 — 지우면
 *  미니로 줄어든 위젯 중심으로 링이 튀어 "딴데로 이동"하게 된다. */
let miniAnchorTimer = null;
export function twSyncMiniAnchor() {
  if (typeof document === 'undefined' || !document.body) return;
  if (!shouldFloat()) return;
  if (miniUserDragged) return;
  const viewNow = focusViewKey();
  if (miniAnchorView !== viewNow || !miniAnchor) {
    const a = measureFocusAnchor();
    if (a) { miniAnchor = a; miniAnchorView = viewNow; }
    else if (miniAnchorView !== viewNow) { miniAnchorView = viewNow; miniAnchor = null; }
  }
  applyFloatPos();
  if (miniAnchorTimer) { clearTimeout(miniAnchorTimer); miniAnchorTimer = null; }
  // 화면 전환 페이드/자리 맞춤(높이 자동 맞춤·전환 트랜지션)이 끝난 뒤 한 번 더 맞춘다(같은 화면이면 앵커는 그대로)
  if (typeof setTimeout === 'function') {
    miniAnchorTimer = setTimeout(() => {
      miniAnchorTimer = null;
      if (!shouldFloat() || miniUserDragged) return;
      if (!miniAnchor && miniAnchorView === focusViewKey()) {
        const a = measureFocusAnchor();
        if (a) { miniAnchor = a; miniAnchorView = focusViewKey(); }
      }
      applyFloatPos();
      miniAnchorTimer = setTimeout(() => { miniAnchorTimer = null; if (shouldFloat() && !miniUserDragged) applyFloatPos(); }, 500);
    }, 340);
  }
}
/** r20: 위젯 호스트(.hm-widget/.ws-widget)와 .tw-focus 에 미니·컴팩트 클래스를 반영한다
 *  r47: 미니 모드에서는 호스트의 링을 숨기고 전역 플로팅 링(#tw-mini-float)만 보여준다 */
export function syncFocusModeDom() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  document.querySelectorAll('.tw-focus').forEach((root) => {
    const host = root.closest ? root.closest('.hm-widget, .ws-widget, .h41-focus-card') : null;
    if (host) host.classList.toggle('is-mini', focusMini);
    root.classList.toggle('is-mini', focusMini);
    const short = !focusMini && !!host && host.classList.contains('is-manualh') && host.clientHeight > 0 && host.clientHeight <= 212;
    root.classList.toggle('is-compact', short);
  });
  syncFocusFloat();
}
export function twToggleFocusMini(force) {
  // r21: 미니 모드 전환 직전 — 탭 전환과 마찬가지로 저장된 수동 높이를 무조건 자동 높이로 풀어 내용에 맞게 축소/확대한다
  dispatchFocusHeightReset('mini');
  const wasMini = focusMini;
  focusMini = force === undefined ? !focusMini : !!force;
  if (!wasMini && focusMini) {
    // r55: 미니 진입 — 이전에 끌어 둔 저장 위치(stale miniPos)를 버리고, 미니로 줄어들기 직전
    //      눈에 보이던 링(또는 스톱워치 표시)의 실제 화면 중심을 그대로 앵커로 잡는다(제자리에서 배경만 사라지는 느낌).
    miniUserDragged = false;
    miniPos = null;
    saveMiniPos();
    miniAnchorView = focusViewKey();
    miniAnchor = measureFocusAnchor();
  } else if (!focusMini) {
    miniUserDragged = false;
    miniAnchor = null;
    miniAnchorView = null;
  }
  saveFocusMini();
  updateAll();
  syncFocusModeDom();
  notifyLayoutChange();
  // r54: 미니 전환을 홈(r54 자리 잠금)에 알린다 — 호스트가 미니 전후 제자리(Δ 0px)를 유지할 수 있게
  try {
    if (typeof document !== 'undefined' && document.dispatchEvent && typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      document.dispatchEvent(new window.CustomEvent('pplan:focus-mini-change', { detail: { mini: focusMini, prev: wasMini } }));
    }
  } catch (e) { /* 무시 */ }
  // r48: 미니 해제 시 홈으로 이동하지 않는다 — 지금 보던 화면(캔버스·드로어 포함) 그대로, 카드만 제자리에서 펼쳐진다
  return focusMini;
}

/** r21: 집중 도구 높이 자동 맞춤 알림 — 호스트(홈·캔버스)가 저장된 수동 높이(h/autoH:false)를 무시하고 autoH로 되돌린다 */
function dispatchFocusHeightReset(reason, detail) {
  try {
    if (typeof document !== 'undefined' && document.dispatchEvent && typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
      document.dispatchEvent(new window.CustomEvent('pplan:focus-height-reset', { detail: Object.assign({ reason: reason || 'tab' }, detail || {}) }));
    }
  } catch (e) { /* 무시 */ }
}

function notifyLayoutChange() {
  if (typeof layoutCb !== 'function') return;
  try { layoutCb(); } catch (e) { /* 무시 */ }
}

/* ---------------------------- 아이콘(선형 통일) ---------------------------- */
const IC = {
  play: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
  reset: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 1 1 2.4 5.7"/><path d="M4 5v6h6"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M5.5 18.5 7 17M17 7l1.5-1.5"/></svg>',
  chevL: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l11-11a2.1 2.1 0 0 0-3-3L5 17v3Z"/></svg>',
};

/* ------------------------------- 타이머 상태 ------------------------------- */
function timerDefault() {
  return { minutes: 30, remainingMs: 30 * 60000, endAt: null, running: false, completedAt: null };
}
function loadTimer() {
  try {
    const raw = window.localStorage.getItem(TIMER_KEY);
    if (!raw) return timerDefault();
    const p = JSON.parse(raw);
    const minutes = Math.min(180, Math.max(1 / 60, Number(p.minutes) || 30));
    const duration = minutes * 60000;
    const remainingMs = Number.isFinite(Number(p.remainingMs)) ? Math.min(duration, Math.max(0, Number(p.remainingMs))) : duration;
    const running = !!p.running && Number.isFinite(Number(p.endAt));
    return { minutes, remainingMs, endAt: running ? Number(p.endAt) : null, running, completedAt: p.completedAt || null };
  } catch (e) { return timerDefault(); }
}
let timer = loadTimer();
function saveTimer() {
  try {
    window.localStorage.setItem(TIMER_KEY, JSON.stringify({
      minutes: timer.minutes, remainingMs: timer.remainingMs, endAt: timer.endAt, running: timer.running, completedAt: timer.completedAt,
    }));
  } catch (e) { /* 저장 불가 무시 */ }
}
export function twTimerRemainingMs() {
  if (timer.running && timer.endAt != null) return Math.max(0, timer.endAt - Date.now());
  return Math.max(0, timer.remainingMs);
}
export function twTimerState() { return Object.assign({}, timer); }
export function twSetTimerMinutes(min) {
  const m = Math.min(180, Math.max(1, Math.round(Number(min) || 30)));
  timer.minutes = m;
  twResetTimer();
}
export function twSetTimerSeconds(seconds) {
  const value = Number(seconds);
  if (!Number.isInteger(value) || value < 1 || value > 180 * 60) return false;
  timer.minutes = value / 60;
  twResetTimer();
  return true;
}
export function twParseTimerInput(value) {
  const text = String(value || '').trim();
  if (/^\d+$/.test(text)) return Number(text) * 60;
  const match = /^(\d{1,3}):([0-5]\d)$/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
}
export function twToggleTimer() {
  if (timer.running) {
    timer.remainingMs = twTimerRemainingMs();
    timer.running = false;
    timer.endAt = null;
    saveTimer();
  } else {
    let rem = twTimerRemainingMs();
    if (rem <= 0) rem = timer.minutes * 60000;
    timer.remainingMs = rem;
    timer.endAt = Date.now() + rem;
    timer.running = true;
    timer.completedAt = null;
    unlockAudio();
    saveTimer();
    ensureTicker();
  }
  updateAll();
}
export function twResetTimer() {
  timer.running = false;
  timer.endAt = null;
  timer.remainingMs = timer.minutes * 60000;
  timer.completedAt = null;
  saveTimer();
  updateAll();
}
function completeTimer() {
  const wasRunning = timer.running;
  timer.running = false;
  timer.endAt = null;
  timer.remainingMs = 0;
  timer.completedAt = Date.now();
  saveTimer();
  updateAll();
  if (wasRunning) {
    beep();
    if (uiRef && uiRef.toast) uiRef.toast(`집중 도구 타이머 완료 — ${twTimerDurationLabel(timer.minutes)}을 채웠어요!`, 'success');
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      document.querySelectorAll('.tw-timer').forEach((el) => {
        const host = el.closest('.hm-widget, .ws-widget') || el;
        host.classList.add('is-complete');
        setTimeout(() => host.classList.remove('is-complete'), 2200);
      });
    }
  }
}

/* ------------------------------ 스톱워치 상태 ------------------------------ */
function swDefault() { return { accumulatedMs: 0, startAt: null, running: false }; }
function loadSw() {
  try {
    const raw = window.localStorage.getItem(STOPWATCH_KEY);
    if (!raw) return swDefault();
    const p = JSON.parse(raw);
    const running = !!p.running && Number.isFinite(Number(p.startAt));
    return {
      accumulatedMs: Number.isFinite(Number(p.accumulatedMs)) ? Math.max(0, Number(p.accumulatedMs)) : 0,
      startAt: running ? Number(p.startAt) : null,
      running,
    };
  } catch (e) { return swDefault(); }
}
let stopwatch = loadSw();
function saveSw() {
  try { window.localStorage.setItem(STOPWATCH_KEY, JSON.stringify(stopwatch)); } catch (e) { /* 무시 */ }
}
export function twStopwatchElapsedMs() {
  if (stopwatch.running && stopwatch.startAt != null) return Math.max(0, stopwatch.accumulatedMs + (Date.now() - stopwatch.startAt));
  return Math.max(0, stopwatch.accumulatedMs);
}
export function twStopwatchState() { return Object.assign({}, stopwatch); }
export function twToggleStopwatch() {
  if (stopwatch.running) {
    stopwatch.accumulatedMs = twStopwatchElapsedMs();
    stopwatch.startAt = null;
    stopwatch.running = false;
  } else {
    stopwatch.startAt = Date.now();
    stopwatch.running = true;
  }
  saveSw();
  ensureTicker();
  updateAll();
}
export function twResetStopwatch() {
  stopwatch = swDefault();
  saveSw();
  updateAll();
}

/* ------------------------------- 표시·타이머 ------------------------------- */
export function twFmtTimer(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const mm = Math.floor(total / 60), ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
export function twFmtStopwatch(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(total / 3600), mm = Math.floor((total % 3600) / 60), ss = total % 60;
  if (hh > 0) return `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
/** r36: 설정 시간 안내 문구 — 초 단위 직접 입력(45초·1분 30초 등)을 자연스럽게 표기 */
export function twTimerDurationLabel(minutes) {
  const totalSec = Math.max(1, Math.round(Number(minutes) * 60));
  const mm = Math.floor(totalSec / 60), ss = totalSec % 60;
  if (mm === 0) return `${ss}초`;
  if (ss === 0) return `${mm}분`;
  return `${mm}분 ${ss}초`;
}

/** r19: 링 안 상태 텍스트 — 남은 시간 / 집중 중… / 일시정지 / 완료 */
function timerStateText() {
  const rem = twTimerRemainingMs();
  if (!timer.running && rem <= 0) return `${twTimerDurationLabel(timer.minutes)} 완료!`;
  if (timer.running) return '집중 중…';
  if (rem < timer.minutes * 60000) return '일시정지';
  return '남은 시간';
}

function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();
  } catch (e) { /* 무시 */ }
}
function beep() {
  unlockAudio();
  if (!audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    [0, 0.22, 0.44].forEach((off, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.exponentialRampToValueAtTime(0.18, now + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.16);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start(now + off);
      o.stop(now + off + 0.18);
    });
  } catch (e) { /* 무시 */ }
}

function tick() {
  if (timer.running && twTimerRemainingMs() <= 0) { completeTimer(); return; }
  updateAll();
  if (!timer.running && !stopwatch.running) {
    if (tickHandle) { clearInterval(tickHandle); tickHandle = null; }
  }
}
function ensureTicker() {
  if (tickHandle) return;
  if (typeof setInterval !== 'function') return;
  tickHandle = setInterval(tick, 200);
}
function updateAll() {
  if (typeof document === 'undefined') return;
  const tRem = twTimerRemainingMs();
  const tDone = !timer.running && tRem <= 0;
  document.querySelectorAll('[data-tw-time="timer"]').forEach((el) => {
    const txt = twFmtTimer(tRem);
    el.textContent = txt;
    if (el.dataset && el.dataset.twAct === 'edit-timer') el.setAttribute('aria-label', `남은 시간 ${txt}, 클릭하여 시간 설정`);
    el.classList.toggle('is-long', txt.length >= 6 && !!(el.closest && el.closest('.tw-ring-center')));
  });
  document.querySelectorAll('.tw-timer').forEach((root) => {
    root.classList.toggle('is-running', !!timer.running);
    root.classList.toggle('is-done', tDone);
    root.classList.toggle('is-paused', !timer.running && tRem > 0 && tRem < timer.minutes * 60000);
    const toggle = root.querySelector('[data-tw-act="toggle"]');
    if (toggle) {
      toggle.innerHTML = timer.running ? IC.pause : IC.play;
      toggle.setAttribute('aria-label', toggleLabel(timer.running, tRem > 0 && tRem < timer.minutes * 60000));
      toggle.setAttribute('aria-pressed', timer.running ? 'true' : 'false');
    }
    const state = root.querySelector('[data-tw-state]');
    if (state) {
      state.textContent = timerStateText();
    }
    root.querySelectorAll('.tw-preset').forEach((b) => {
      const on = Number(b.dataset.min) === timer.minutes;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const inp = root.querySelector('[data-tw-custom-input]');
    if (inp && document.activeElement !== inp) inp.value = String(timer.minutes);
  });

  const elapsed = twStopwatchElapsedMs();
  document.querySelectorAll('[data-tw-time="stopwatch"]').forEach((el) => { el.textContent = twFmtStopwatch(elapsed); });
  document.querySelectorAll('.tw-focus').forEach((root) => {
    root.dataset.tab = focusTab;
    root.querySelectorAll('.tw-tab').forEach((b) => {
      const on = b.dataset.tab === focusTab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    root.querySelectorAll('[data-tw-pane]').forEach((pane) => { pane.hidden = pane.dataset.twPane !== focusTab; });
    const tToggle = root.querySelector('[data-tw-pane="timer"] [data-tw-act="toggle"]');
    if (tToggle) {
      const tProg = tRem > 0 && tRem < timer.minutes * 60000;
      tToggle.innerHTML = timer.running ? IC.pause : IC.play;
      tToggle.setAttribute('aria-label', toggleLabel(timer.running, tProg));
      tToggle.title = toggleLabel(timer.running, tProg);
      tToggle.setAttribute('aria-pressed', timer.running ? 'true' : 'false');
    }
    const tState = root.querySelector('[data-tw-pane="timer"] [data-tw-state]');
    if (tState) tState.textContent = timerStateText();
    const reset = root.querySelector('[data-tw-pane="timer"] [data-tw-act="reset"]');
    if (reset) { const hint = `설정 시간 ${twFmtTimer(timer.minutes * 60000)}으로 초기화`; reset.title = hint; reset.setAttribute('aria-label', hint); }
    // r19: 원형 프로그레스 링 — 남은 비율에 따라 라임 아크가 줄어든다
    const arc = root.querySelector('[data-tw-pane="timer"] .tw-ring-arc');
    if (arc) {
      const total = Math.max(1000, timer.minutes * 60000);
      const frac = Math.min(1, Math.max(0, tRem / total));
      const C = 2 * Math.PI * 52;
      arc.style.strokeDasharray = C.toFixed(2);
      arc.style.strokeDashoffset = (C * (1 - frac)).toFixed(2);
    }
    root.querySelectorAll('.tw-preset').forEach((b) => {
      const on = Number(b.dataset.min) === timer.minutes;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const inp = root.querySelector('[data-tw-custom-input]');
    if (inp && document.activeElement !== inp) inp.value = String(timer.minutes);
    const sToggle = root.querySelector('[data-tw-pane="stopwatch"] [data-tw-act="toggle"]');
    if (sToggle) {
      const sLabel = toggleLabel(stopwatch.running, elapsed > 0);
      sToggle.innerHTML = `<span class="tw-btn-label" data-tw-toggle-label>${sLabel}</span>`;
      sToggle.setAttribute('aria-label', sLabel);
      sToggle.setAttribute('aria-pressed', stopwatch.running ? 'true' : 'false');
    }
    const sState = root.querySelector('[data-tw-pane="stopwatch"] [data-tw-state]');
    if (sState) sState.textContent = stopwatch.running ? '측정 중…' : elapsed > 0 ? '일시정지' : '경과 시간';
    root.classList.toggle('is-timer-running', !!timer.running);
    root.classList.toggle('is-stopwatch-running', !!stopwatch.running);
  });
  syncFocusModeDom();
  document.querySelectorAll('.tw-stopwatch').forEach((root) => {
    root.classList.toggle('is-running', !!stopwatch.running);
    root.classList.toggle('is-paused', !stopwatch.running && elapsed > 0);
    const toggle = root.querySelector('[data-tw-act="toggle"]');
    if (toggle) {
      toggle.innerHTML = stopwatch.running ? IC.pause : IC.play;
      toggle.setAttribute('aria-label', stopwatch.running ? '일시정지' : '시작');
      toggle.setAttribute('aria-pressed', stopwatch.running ? 'true' : 'false');
    }
    const state = root.querySelector('[data-tw-state]');
    if (state) state.textContent = stopwatch.running ? '측정 중…' : elapsed > 0 ? '일시정지' : '경과 시간';
  });
}

/* ------------------------------- HTML 빌더 ------------------------------- */
/* r17: P1.5 타이머·스톱워치 UI 완전 분리 — 타이머는 시간 숫자·프리셋·직접 입력·초기화/시작을
 *      상시 표시(설정 아이콘·숨은 설정 패널 없음), 스톱워치는 시간 숫자와 초기화/시작만 표시한다. */
function focusPresetsHtml() {
  return TIMER_PRESETS.map((m) => `<button type="button" class="tw-preset${timer.minutes === m ? ' is-active' : ''}" data-tw-act="preset" data-min="${m}" aria-pressed="${timer.minutes === m}">${m}분</button>`).join('');
}
function toggleLabel(running, hasProgress) {
  return running ? '일시정지' : hasProgress ? '재개' : '시작';
}
export function twFocusHtml() {
  const tRem = twTimerRemainingMs();
  const tProgress = tRem < timer.minutes * 60000;
  const swElapsed = twStopwatchElapsedMs();
  const ringC = 2 * Math.PI * 52;
  const total = Math.max(1000, timer.minutes * 60000);
  const frac = Math.min(1, Math.max(0, tRem / total));
  const ringOffset = (ringC * (1 - frac)).toFixed(2);
  const tLabel = toggleLabel(timer.running, tProgress);
  const sLabel = toggleLabel(stopwatch.running, swElapsed > 0);
  return `<div class="tw tw-focus${focusMini ? ' is-mini' : ''}" data-tw="focus" data-tab="${focusTab}">
    <div class="tw-focus-top">
      <div class="tw-tabs" role="tablist" aria-label="집중 도구 모드">
        <button type="button" class="tw-tab${focusTab === 'timer' ? ' is-active' : ''}" data-tw-act="tab" data-tab="timer" role="tab" aria-selected="${focusTab === 'timer'}">타이머</button>
        <button type="button" class="tw-tab${focusTab === 'stopwatch' ? ' is-active' : ''}" data-tw-act="tab" data-tab="stopwatch" role="tab" aria-selected="${focusTab === 'stopwatch'}">스톱워치</button>
      </div>
    </div>
    <div class="tw-pane tw-pane-timer" data-tw-pane="timer"${focusTab !== 'timer' ? ' hidden' : ''}>
      <div class="tw-ring-wrap" data-tw-act="mini-toggle">
        <svg class="tw-ring" viewBox="0 0 120 120" aria-hidden="true" focusable="false">
          <circle class="tw-ring-track" cx="60" cy="60" r="52" />
          <circle class="tw-ring-arc" cx="60" cy="60" r="52" style="stroke-dasharray:${ringC.toFixed(2)};stroke-dashoffset:${ringOffset}" />
        </svg>
        <div class="tw-ring-center" data-tw-act="mini-toggle" aria-label="남은 집중 시간">
          <button type="button" class="tw-time tw-time-lg tw-time-edit${twFmtTimer(tRem).length >= 6 ? ' is-long' : ''}" data-tw-time="timer" data-tw-act="edit-timer" aria-label="남은 시간 ${twFmtTimer(tRem)}, 클릭하여 시간 설정" title="클릭하여 시간 설정">${twFmtTimer(tRem)}</button>
          <button type="button" class="tw-ring-play" data-tw-act="toggle" aria-label="${tLabel}" title="${tLabel}" aria-pressed="${timer.running ? 'true' : 'false'}">${timer.running ? IC.pause : IC.play}</button>
        </div>
        <button type="button" class="tw-ring-reset" data-tw-act="reset" aria-label="설정 시간 ${twFmtTimer(timer.minutes * 60000)}으로 초기화" title="설정 시간 ${twFmtTimer(timer.minutes * 60000)}으로 초기화">${IC.reset}</button>
      </div>
    </div>
    <div class="tw-pane tw-pane-stopwatch" data-tw-pane="stopwatch"${focusTab !== 'stopwatch' ? ' hidden' : ''}>
      <span class="tw-time tw-time-lg" data-tw-time="stopwatch" data-tw-act="mini-toggle" role="timer" aria-label="경과 시간">${twFmtStopwatch(swElapsed)}</span>
      <span class="tw-state" data-tw-state aria-live="polite">${stopwatch.running ? '측정 중…' : swElapsed > 0 ? '일시정지' : '경과 시간'}</span>
      <div class="tw-controls">
        <button type="button" class="tw-btn tw-btn-ghost tw-btn-reset" data-tw-act="reset" aria-label="초기화" title="초기화"><span class="tw-btn-label">초기화</span></button>
        <button type="button" class="tw-btn tw-btn-main" data-tw-act="toggle" aria-label="${sLabel}" title="시작 / 일시정지" aria-pressed="${stopwatch.running ? 'true' : 'false'}"><span class="tw-btn-label" data-tw-toggle-label>${sLabel}</span></button>
      </div>
    </div>
  </div>`;
}

/** 레거시 단독 타이머/스톱워치 빌더(호환용) — 집중 도구와 같은 규칙(프리셋·직접 입력 상시, 설정 아이콘 없음) */
export function twTimerHtml() {
  return twFocusHtml().replace('class="tw tw-focus"', 'class="tw tw-timer"').replace(/<div class="tw-focus-top">[\s\S]*?<\/div>\s*<\/div>/, '').replace(/<div class="tw-pane tw-pane-stopwatch"[\s\S]*?<\/div>\s*(?=<span class="tw-state")/, '');
}
export function twStopwatchHtml() {
  return `<div class="tw tw-stopwatch" data-tw="stopwatch">
    <div class="tw-display">
      <span class="tw-time" data-tw-time="stopwatch" role="timer" aria-label="경과 시간">${twFmtStopwatch(twStopwatchElapsedMs())}</span>
      <span class="tw-state" data-tw-state aria-live="polite"></span>
    </div>
    <div class="tw-controls">
      <button type="button" class="tw-btn tw-btn-ghost" data-tw-act="reset" aria-label="초기화" title="초기화">${IC.reset}</button>
      <button type="button" class="tw-btn tw-btn-main" data-tw-act="toggle" aria-label="시작" title="시작 / 일시정지" aria-pressed="false">${IC.play}</button>
    </div>
  </div>`;
}

/** 캘린더에 표시할 날짜별 작업 — 오늘·예정·이전 미완료와 같은 독립 작업 모델(프로젝트 소속 제외) */
function calendarByDate(st, today) {
  const lm = buildUnifiedLeftModel(st, today);
  const byDate = new Map();
  const add = (it) => {
    if (!it || it.type === 'note') return;
    const d = effectiveDueAt(it);
    if (!d) return;
    if (!byDate.has(d)) byDate.set(d, []);
    if (!byDate.get(d).some((x) => x.id === it.id)) byDate.get(d).push(it);
  };
  (lm.overdue || []).forEach(add);
  (lm.today || []).forEach(add);
  (lm.upcoming || []).forEach(add);
  return byDate;
}

export function twCalendarHtml() {
  if (!storeRef) return '';
  const st = storeRef.getState();
  const today = storeRef.today();
  const tp = today.split('-').map(Number);
  if (!calView) calView = { y: tp[0], m: tp[1] };
  const y = calView.y, m = calView.m;
  const first = new Date(y, m - 1, 1);
  const startWd = first.getDay();
  const days = new Date(y, m, 0).getDate();
  const byDate = calendarByDate(st, today);
  const fmt = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const total = Math.ceil((startWd + days) / 7) * 7;
  let cells = '';
  for (let i = 0; i < total; i += 1) {
    const dt = new Date(y, m - 1, 1 - startWd + i);
    const ds = fmt(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    const inMonth = dt.getMonth() === m - 1;
    const n = (byDate.get(ds) || []).length;
    const isToday = ds === today, isSel = ds === calSelected;
    const cls = ['tw-cal-day', inMonth ? '' : 'is-out', isToday ? 'is-today' : '', isSel ? 'is-selected' : '', isToday && isSel ? 'is-today-selected' : '', n ? 'has-due' : ''].filter(Boolean).join(' ');
    const aria = `${dt.getMonth() + 1}월 ${dt.getDate()}일${isToday ? ' (오늘)' : ''}${isSel ? ' (선택)' : ''}${n ? `, 일정 ${n}개` : ''}`;
    cells += `<button type="button" class="${cls}" data-tw-act="cal-pick" data-date="${ds}" aria-label="${aria}" aria-pressed="${isSel}" title="${aria}"><span class="tw-cal-num">${dt.getDate()}</span>${n ? '<span class="tw-cal-dot" aria-hidden="true"></span>' : ''}</button>`;
  }
  let selHtml = '';
  if (calSelected) {
    const sp = calSelected.split('-').map(Number);
    const selWd = '일월화수목금토'[new Date(sp[0], sp[1] - 1, sp[2]).getDay()];
    const items = (byDate.get(calSelected) || []).slice().sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || String(a.title).localeCompare(String(b.title)));
    const rows = items.length
      ? items.map((it) => {
          const done = it.status === 'done';
          return `<li class="tw-cal-row${done ? ' is-done' : ''}">
            <button type="button" class="tw-cal-check${done ? ' is-on' : ''}" data-tw-act="cal-check" data-id="${it.id}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>
            <button type="button" class="tw-cal-title" data-tw-act="cal-edit" data-id="${it.id}" title="${String(it.title).replace(/"/g, '&quot;')} — 상세 편집">${String(it.title).replace(/</g, '&lt;')}</button>
          </li>`;
        }).join('')
      : `<li class="tw-cal-empty">이 날 예정된 할 일이 없어요.</li>`;
    selHtml = `<div class="tw-cal-sel">
      <div class="tw-cal-sel-head"><span>${sp[1]}월 ${sp[2]}일 ${selWd}요일</span>${calSelected === today ? '<em class="tw-cal-today">오늘</em>' : ''}<span class="tw-cal-sel-count" data-tw-cal-count>일정 ${items.length}개</span></div>
      <ul class="tw-cal-list">${rows}</ul>
      <form class="tw-cal-add" data-tw-cal-add="${calSelected}" autocomplete="off">
        <input type="text" class="tw-cal-add-input" data-tw-cal-input placeholder="이 날 할 일 추가" aria-label="${sp[1]}월 ${sp[2]}일 할 일 추가" autocomplete="off" />
        <button type="submit" class="tw-cal-add-btn" aria-label="추가" title="추가">＋</button>
      </form>
    </div>`;
  }
  const wds = ['일', '월', '화', '수', '목', '금', '토'];
  return `<header class="tw-cal-head">
      <b class="tw-cal-month">${y}년 ${m}월</b>
      <span class="tw-cal-nav">
        <button type="button" class="tw-icon-btn" data-tw-act="cal-prev" aria-label="이전 달" title="이전 달">${IC.chevL}</button>
        <button type="button" class="tw-icon-btn" data-tw-act="cal-today" aria-label="오늘로" title="오늘로">오늘</button>
        <button type="button" class="tw-icon-btn" data-tw-act="cal-next" aria-label="다음 달" title="다음 달">${IC.chevR}</button>
      </span>
    </header>
    <div class="tw-cal-grid">
      ${wds.map((w) => `<span class="tw-cal-wd" aria-hidden="true">${w}</span>`).join('')}
      ${cells}
    </div>
    ${selHtml}`;
}

/** 모든 캘린더 위젯(홈·캔버스) 내용을 현재 상태로 다시 그린다 */
export function twRefreshCalendars() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  document.querySelectorAll('[data-tw-cal]').forEach((el) => { el.innerHTML = twCalendarHtml(); });
  updateAll();
  notifyLayoutChange();
}

/* ------------------------------- 이벤트 연결 ------------------------------- */
function findTw(el, sel) {
  return el && el.closest ? el.closest(sel) : null;
}

export function initTimeWidgets(opts) {
  storeRef = opts.store;
  uiRef = opts.ui || null;
  if (opts && typeof opts.onLayoutChange === 'function') layoutCb = opts.onLayoutChange;
  if (bound || typeof document === 'undefined') return;
  bound = true;

  document.addEventListener('click', (e) => {
    const actEl = e.target && e.target.closest ? e.target.closest('[data-tw-act]') : null;
    if (!actEl) return;
    const act = actEl.dataset.twAct;
    const twRoot = actEl.closest('.tw');
    e.preventDefault();
    e.stopPropagation();
    if (act === 'edit-timer') {
      if (timer.running) twToggleTimer();
      const input = document.createElement('input');
      input.type = 'text'; input.inputMode = 'numeric'; input.className = 'tw-time-input';
      input.setAttribute('inputmode', 'numeric'); input.setAttribute('enterkeyhint', 'done'); input.setAttribute('autocomplete', 'off');
      input.setAttribute('aria-label', '시간 입력, 분 또는 분:초');
      input.value = twFmtTimer(timer.minutes * 60000);
      actEl.hidden = true;
      actEl.insertAdjacentElement('afterend', input);
      let cancelled = false;
      input.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      input.addEventListener('click', (ev) => ev.stopPropagation());
      input.addEventListener('keydown', (ev) => {
        ev.stopPropagation();
        if (ev.key === 'Escape') { ev.preventDefault(); cancelled = true; input.blur(); }
        if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
      });
      input.addEventListener('blur', () => {
        const valid = cancelled || twSetTimerSeconds(twParseTimerInput(input.value));
        input.remove(); actEl.hidden = false;
        if (!valid && uiRef && uiRef.toast) uiRef.toast('1초부터 180분까지 분 또는 분:초로 입력해 주세요.', 'warn');
        updateAll();
      }, { once: true });
      input.focus(); input.select();
      return;
    }
    if (act === 'toggle') {
      if (actEl.closest('[data-tw-pane="stopwatch"]') || (twRoot && twRoot.classList.contains('tw-stopwatch'))) twToggleStopwatch();
      else twToggleTimer();
      return;
    }
    if (act === 'reset') {
      if (actEl.closest('[data-tw-pane="stopwatch"]') || (twRoot && twRoot.classList.contains('tw-stopwatch'))) twResetStopwatch();
      else twResetTimer();
      return;
    }
    if (act === 'mini-toggle') {
      twToggleFocusMini();
      return;
    }
    if (act === 'tab') {
      const nextTab = actEl.dataset.tab === 'stopwatch' ? 'stopwatch' : 'timer';
      if (nextTab !== focusTab) {
        // r20: 탭을 바꾸기 전에 호스트(홈·캔버스)가 수동 높이를 자동 높이로 되돌릴 수 있게 알린다
        try {
          if (typeof document !== 'undefined' && document.dispatchEvent && typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
            document.dispatchEvent(new window.CustomEvent('pplan:focus-tab-before', { detail: { from: focusTab, to: nextTab } }));
          }
        } catch (e) { /* 무시 */ }
        // r21: 저장된 수동 높이는 얼마든 무조건 autoH로 되돌린다(높이 조건 없음)
        dispatchFocusHeightReset('tab', { from: focusTab, to: nextTab });
        focusTab = nextTab;
      }
      updateAll();
      notifyLayoutChange();
      return;
    }
    if (act === 'preset') {
      twSetTimerMinutes(Number(actEl.dataset.min));
      notifyLayoutChange();
      return;
    }
    if (act === 'cal-prev' || act === 'cal-next') {
      const base = new Date(calView.y, calView.m - 1 + (act === 'cal-next' ? 1 : -1), 1);
      calView = { y: base.getFullYear(), m: base.getMonth() + 1 };
      twRefreshCalendars();
      return;
    }
    if (act === 'cal-today') {
      const t = storeRef.today().split('-').map(Number);
      calView = { y: t[0], m: t[1] };
      calSelected = storeRef.today();
      twRefreshCalendars();
      return;
    }
    if (act === 'cal-pick') {
      const ds = actEl.dataset.date || '';
      calSelected = calSelected === ds ? null : ds;
      if (calSelected) {
        const p = calSelected.split('-').map(Number);
        if (p.length === 3) calView = { y: p[0], m: p[1] };
      }
      twRefreshCalendars();
      return;
    }
    if (act === 'cal-check') {
      const id = actEl.dataset.id;
      if (id) storeRef.toggleDone(id);
      return;
    }
    if (act === 'cal-edit') {
      const id = actEl.dataset.id;
      if (id && uiRef && uiRef.openInlineEditor) uiRef.openInlineEditor(id, 'today');
      return;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tEl = e.target && e.target.closest ? e.target.closest('[data-tw-act="mini-toggle"]') : null;
    if (!tEl) return;
    if (e.target.closest('[data-tw-act]') !== tEl) return;
    e.preventDefault();
    e.stopPropagation();
    twToggleFocusMini();
  });

  document.addEventListener('submit', (e) => {
    const form = e.target && e.target.closest ? e.target.closest('[data-tw-form], [data-tw-cal-add]') : null;
    if (!form) return;
    e.preventDefault();
    if (form.dataset.twForm === 'timer') {
      const inp = form.querySelector('[data-tw-custom-input]');
      const val = Number(inp ? inp.value : 0);
      if (!Number.isFinite(val) || val < 1 || val > 180) {
        if (uiRef && uiRef.toast) uiRef.toast('1분에서 180분 사이로 입력해 주세요.', 'warn');
        return;
      }
      twSetTimerMinutes(val);
      if (uiRef && uiRef.toast) uiRef.toast(`집중 도구 타이머를 ${timer.minutes}분으로 설정했어요.`);
      notifyLayoutChange();
      return;
    }
    if (form.dataset.twCalAdd) {
      const date = form.dataset.twCalAdd;
      const inp = form.querySelector('[data-tw-cal-input]');
      const val = inp ? inp.value.trim() : '';
      if (!val) { if (inp && inp.focus) inp.focus(); return; }
      const created = storeRef.addItem({ title: val, type: 'task', category: 'life', dueAt: date, scheduledAt: null, source: 'manual' }, { label: '날짜에 할 일 추가' });
      if (created && uiRef && uiRef.toast) {
        uiRef.toast(`‘${val}’을(를) ${date.slice(5).replace('-', '/')}에 추가했어요.`, 'success', {
          actionLabel: '되돌리기',
          onAction: () => { storeRef.undo(); },
        });
      }
      twRefreshCalendars();
      return;
    }
  });

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) tick();
    });
    window.addEventListener('focus', () => tick());
    window.addEventListener('storage', (e) => {
      if (e.key === TIMER_KEY) { timer = loadTimer(); updateAll(); }
      if (e.key === STOPWATCH_KEY) { stopwatch = loadSw(); updateAll(); }
      if (e.key === MINI_POS_KEY) { miniPos = loadMiniPos(); applyFloatPos(); }
      if (e.key === MINI_KEY) { focusMini = window.localStorage.getItem(MINI_KEY) === '1'; updateAll(); }
    });
    window.addEventListener('resize', () => {
      syncFocusModeDom();
      applyFloatPos();
      if (miniPos) { const p = clampFloatPos(miniPos.left, miniPos.top); applyFloatStyle(p); }
    });
  }
  if (timer.running && twTimerRemainingMs() <= 0) {
    timer.running = true;
    completeTimer();
  } else {
    updateAll();
  }
  if (timer.running || stopwatch.running) ensureTicker();
}

/** 테스트·초기화용 — 현재 타이머/스톱워치 상태를 저장본에서 다시 읽는다 */
export function twReloadFromStorage() {
  timer = loadTimer();
  stopwatch = loadSw();
  updateAll();
  if (timer.running || stopwatch.running) ensureTicker();
}
