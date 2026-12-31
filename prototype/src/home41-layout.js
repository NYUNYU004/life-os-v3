/*
 * PPLAN (피플랜) r44 — 홈 카드 자유 배치 · 크기 조절 레이아웃 엔진 (자산 버전 r17-20261231d)
 * ----------------------------------------------------------------------------
 * r41 이후 홈(r43 스킨)은 CSS 그리드 고정 배치였다. 이 모듈은 스킨/테마 CSS와
 * 완전히 분리되어, 홈 카드 5개(#h41-today · #h41-unsched · #h41-side ·
 * #h41-projects · #h41-focus)의 '위치(열·행)'와 '크기(열 span · 높이 px)'만
 * 관리한다. 스킨 CSS가 바뀌어도 이 파일은 다시 쓰지 않아도 된다.
 *
 *  - 기본값(저장 없음)은 r43 CSS 그리드 그대로 → 인라인 스타일을 하나도 넣지 않는다.
 *  - 커스텀 상태에서만 .h41-grid 인라인(grid-template-rows: none / grid-auto-rows: auto)과
 *    카드별 grid-column / grid-row / height 를 적용한다.
 *  - 이동: 카드 헤더의 그립([data-h41-grip])을 포인터로 끌어 다른 카드 위에 놓으면 자리 교환,
 *          빈 칸에 놓으면 그 칸으로 이동. (마우스 · 터치 · 트랙패드 공통 Pointer Events)
 *  - 크기: 카드 오른쪽 아래 모서리 핸들([data-h41-resize])을 끌어 가로는 열 span(1~3칸),
 *          세로는 px(카드별 최소 높이 이상)로 조절.
 *  - 저장: localStorage 'pplan.h41.layout.v1' · 초기화: reset()
 *  - 좁은 화면(<= 900px)에서는 인라인 스타일을 걷어내고 CSS 반응형 순서로 떨어진다.
 */

export const H41_LAYOUT_KEY = 'pplan.h41.layout.v1';
export const H41_CARD_KEYS = ['today', 'unsched', 'side', 'projects', 'focus'];
const CARD_SEL = {
  today: '#h41-today',
  unsched: '#h41-unsched',
  side: '#h41-side',
  projects: '#h41-projects',
  focus: '#h41-focus',
};
export const H41_DEFAULT_LAYOUT = {
  v: 1,
  cards: {
    today: { col: 1, row: 1, w: 1, h: 0 },
    unsched: { col: 2, row: 1, w: 1, h: 0 },
    side: { col: 3, row: 1, w: 1, h: 0 },
    projects: { col: 1, row: 2, w: 2, h: 0 },
    focus: { col: 3, row: 2, w: 1, h: 0 },
  },
};
export const H41_MIN_H = { today: 300, unsched: 220, side: 360, projects: 120, focus: 190 };
export const H41_MAX_H = 1400;
export const H41_COMPACT_W = 900;
const COLS = 3;
const GAP_DEFAULT = 16;

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
function cloneLayout(L) { return L ? JSON.parse(JSON.stringify(L)) : null; }

export function normalizeLayout(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw.cards && typeof raw.cards === 'object' ? raw.cards : null;
  if (!src) return null;
  const cards = {};
  for (const k of H41_CARD_KEYS) {
    const c = src[k] && typeof src[k] === 'object' ? src[k] : {};
    const w = clamp(Math.round(num(c.w) || 1), 1, COLS);
    const col = clamp(Math.round(num(c.col) || 1), 1, COLS - w + 1);
    const row = clamp(Math.round(num(c.row) || 1), 1, 12);
    const h = num(c.h) || 0;
    cards[k] = { col, row, w, h: h > 0 ? clamp(Math.round(h), 80, H41_MAX_H) : 0 };
  }
  return { v: 1, cards };
}

export function isDefaultLayout(L) {
  if (!L || !L.cards) return true;
  for (const k of H41_CARD_KEYS) {
    const c = L.cards[k];
    const d = H41_DEFAULT_LAYOUT.cards[k];
    if (!c || c.col !== d.col || c.row !== d.row || c.w !== d.w || (c.h || 0) !== 0) return false;
  }
  return true;
}

/* 같은 행에서 열 범위가 겹치는가 */
function collides(a, b) {
  if (a.row !== b.row) return false;
  return a.col < b.col + b.w && b.col < a.col + a.w;
}

function findFreeSlot(L, key, w, preferRow) {
  const others = H41_CARD_KEYS.filter((k) => k !== key).map((k) => L.cards[k]);
  const maxRow = Math.max(2, ...others.map((c) => c.row)) + 2;
  const start = Math.max(1, preferRow || 1);
  const order = [];
  for (let r = start; r <= maxRow; r += 1) order.push(r);
  for (let r = 1; r < start; r += 1) order.push(r);
  for (const row of order) {
    for (let col = 1; col <= COLS - w + 1; col += 1) {
      const cand = { col, row, w };
      if (!others.some((c) => collides(cand, c))) return { col, row };
    }
  }
  return { col: 1, row: maxRow + 1 };
}

function compactRows(L) {
  const used = Array.from(new Set(H41_CARD_KEYS.map((k) => L.cards[k].row))).sort((a, b) => a - b);
  const map = {};
  used.forEach((r, i) => { map[r] = i + 1; });
  for (const k of H41_CARD_KEYS) L.cards[k].row = map[L.cards[k].row] || 1;
}

function conflictsFor(L, key, target) {
  const out = [];
  for (const k of H41_CARD_KEYS) {
    if (k === key) continue;
    if (collides(target, L.cards[k])) out.push(k);
  }
  return out;
}

/* 카드 A를 (col,row)로 — 빈 자리면 이동, 한 카드와 겹치면 자리 교환, 여러 카드와 겹치면 가까운 빈 자리로 밀어냄 */
export function moveCardInLayout(L, key, col, row) {
  const a = L.cards[key];
  if (!a) return false;
  const old = { col: a.col, row: a.row };
  const target = { col: clamp(col, 1, COLS - a.w + 1), row: clamp(row, 1, 12), w: a.w };
  if (target.col === old.col && target.row === old.row) return false;
  const conflictKeys = conflictsFor(L, key, target);
  if (!conflictKeys.length) {
    a.col = target.col; a.row = target.row;
    compactRows(L);
    return true;
  }
  if (conflictKeys.length === 1) {
    const bk = conflictKeys[0];
    const b = L.cards[bk];
    a.col = target.col; a.row = target.row;
    b.col = clamp(old.col, 1, COLS - b.w + 1); b.row = old.row;
    const still = conflictsFor(L, bk, b);
    if (still.length) {
      const free = findFreeSlot(L, bk, b.w, old.row + 1);
      b.col = free.col; b.row = free.row;
    }
    compactRows(L);
    return true;
  }
  a.col = target.col; a.row = target.row;
  for (const k of conflictKeys) {
    const c = L.cards[k];
    const free = findFreeSlot(L, k, c.w, old.row);
    c.col = free.col; c.row = free.row;
  }
  compactRows(L);
  return true;
}

/* 카드 크기 변경(열 span · 높이 px) — 넓어진 만큼 겹치는 카드는 빈 자리로 */
export function resizeCardInLayout(L, key, w, h) {
  const c = L.cards[key];
  if (!c) return false;
  const nw = clamp(Math.round(w), 1, COLS - c.col + 1);
  if (h != null) c.h = clamp(Math.round(h), H41_MIN_H[key] || 180, H41_MAX_H);
  c.w = nw;
  const conflictKeys = conflictsFor(L, key, c);
  for (const k of conflictKeys) {
    const o = L.cards[k];
    const free = findFreeSlot(L, k, o.w, c.row);
    o.col = free.col; o.row = free.row;
  }
  compactRows(L);
  return true;
}

/* 그리드 열 폭(px) — '2.05fr 1fr 300px' 실제 트랙 크기를 계산값에서 읽는다 */
function measureTracks(grid) {
  const w = grid.getBoundingClientRect().width || 1200;
  const rest = Math.max(180, w - 2 * GAP_DEFAULT - 300);
  return [rest * 2.05 / 3.05, rest * 1 / 3.05, 300];
}

export function createHome41Layout(opts) {
  const o = opts || {};
  const root = o.root || document.getElementById('today-view');
  const grid = o.grid || (root && root.querySelector('.h41-grid'));
  const onChange = typeof o.onChange === 'function' ? o.onChange : () => {};
  const els = {};
  let layout = null;
  let drag = null;
  let decorated = false;

  function cardEl(key) {
    if (!els[key] || !root || !root.contains(els[key])) els[key] = root ? root.querySelector(CARD_SEL[key]) : null;
    return els[key];
  }
  function isCompact() {
    const w = (typeof window !== 'undefined' && window.innerWidth) || (document.documentElement && document.documentElement.clientWidth) || 1440;
    return w <= H41_COMPACT_W;
  }
  function readStored() {
    try {
      const raw = window.localStorage && localStorage.getItem(H41_LAYOUT_KEY);
      if (!raw) return null;
      const L = normalizeLayout(JSON.parse(raw));
      return L && !isDefaultLayout(L) ? L : null;
    } catch (e) { return null; }
  }
  function persist() {
    try {
      if (layout) localStorage.setItem(H41_LAYOUT_KEY, JSON.stringify(layout));
      else localStorage.removeItem(H41_LAYOUT_KEY);
    } catch (e) { /* noop */ }
  }
  function notify() {
    onChange({ custom: !!layout, active: !!layout && !isCompact() });
  }

  function clearInline() {
    if (grid) {
      grid.style.gridTemplateRows = '';
      grid.style.gridAutoRows = '';
      grid.style.flex = '';
      grid.classList.remove('is-custom');
      const mainEl = grid.closest('.h41-main');
      if (mainEl) mainEl.classList.remove('is-layout-custom');
    }
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      if (!el) continue;
      el.style.gridColumn = '';
      el.style.gridRow = '';
      el.style.height = '';
      el.style.transform = '';
    }
  }

  function apply() {
    if (!grid) return;
    const customActive = !!layout && !isCompact();
    if (!customActive) {
      clearInline();
      grid.classList.toggle('is-layout-fallback', !!layout && isCompact());
      notify();
      return;
    }
    grid.classList.remove('is-layout-fallback');
    grid.classList.add('is-custom');
    grid.style.gridTemplateRows = 'none';
    grid.style.gridAutoRows = 'auto';
    grid.style.flex = '0 0 auto';
    const mainEl = grid.closest('.h41-main');
    if (mainEl) mainEl.classList.add('is-layout-custom');
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      const c = layout.cards[k];
      if (!el || !c) continue;
      el.style.gridColumn = `${c.col} / span ${c.w}`;
      el.style.gridRow = `${c.row} / span 1`;
      el.style.height = c.h > 0 ? `${c.h}px` : '';
    }
    notify();
  }

  /* 이전 커스텀 상태가 없을 때: 지금 화면(DOM)의 높이를 그대로 측정해 기본 배치 모델을 만든다 → 첫 드래그 때 화면이 튀지 않는다 */
  function snapshotFromDom() {
    const cards = {};
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      const d = H41_DEFAULT_LAYOUT.cards[k];
      const h = el ? Math.round(el.getBoundingClientRect().height) : 0;
      cards[k] = { col: d.col, row: d.row, w: d.w, h };
    }
    return { v: 1, cards };
  }

  function getTracks() {
    const cs = window.getComputedStyle(grid);
    const arr = String(cs.gridTemplateColumns || '').split(/\s+/).map((s) => parseFloat(s)).filter((n) => isFinite(n) && n > 0);
    return arr.length === COLS ? arr : measureTracks(grid);
  }
  function getGap() {
    const cs = window.getComputedStyle(grid);
    const g = parseFloat(cs.columnGap || cs.gap || '');
    return isFinite(g) ? g : GAP_DEFAULT;
  }
  function colAtX(x, tracks, gap) {
    let acc = 0;
    for (let i = 0; i < tracks.length; i += 1) {
      if (x < acc + tracks[i] + gap / 2) return i + 1;
      acc += tracks[i] + gap;
    }
    return COLS;
  }
  function cardRects() {
    const gr = grid.getBoundingClientRect();
    const out = {};
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      out[k] = { left: r.left - gr.left, top: r.top - gr.top, width: r.width, height: r.height, right: r.right - gr.left, bottom: r.bottom - gr.top };
    }
    return out;
  }
  function rowBounds(rects, L) {
    const map = {};
    for (const k of H41_CARD_KEYS) {
      const c = L.cards[k];
      const r = rects[k];
      if (!c || !r) continue;
      if (!map[c.row]) map[c.row] = { top: r.top, bottom: r.bottom };
      else { map[c.row].top = Math.min(map[c.row].top, r.top); map[c.row].bottom = Math.max(map[c.row].bottom, r.bottom); }
    }
    return map;
  }
  function rowAtY(y, bounds, gap) {
    const rows = Object.keys(bounds).map(Number).sort((a, b) => a - b);
    if (!rows.length) return 1;
    const last = rows[rows.length - 1];
    if (y > bounds[last].bottom + gap * 0.5) return last + 1;
    if (y < bounds[rows[0]].top - gap * 0.5) return 1;
    let best = rows[0];
    let bestD = Infinity;
    for (const r of rows) {
      const b = bounds[r];
      const d = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
      if (d < bestD) { bestD = d; best = r; }
    }
    return best;
  }
  function snapSpan(col, tracks, gap, px) {
    let best = 1;
    let bestD = Infinity;
    const maxW = COLS - col + 1;
    for (let w = 1; w <= maxW; w += 1) {
      let span = 0;
      for (let i = 0; i < w; i += 1) span += tracks[col - 1 + i];
      span += gap * (w - 1);
      const d = Math.abs(span - px);
      if (d < bestD) { bestD = d; best = w; }
    }
    return best;
  }

  /* 이동 드래그의 놓을 자리 계산: 포인터가 다른 카드 위면 그 카드와 자리 교환,
     아니면 끌린 카드의 좌상단(가로 열)·세로 중심(행)으로 그리드 칸을 찾는다 */
  function hitTestMove(d, dx, dy, clientX, clientY) {
    const L = layout;
    const gr = grid.getBoundingClientRect();
    const px = clientX - gr.left;
    const py = clientY - gr.top;
    const rects = cardRects();
    for (const k of H41_CARD_KEYS) {
      if (k === d.key) continue;
      const r = rects[k];
      if (!r) continue;
      if (px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) {
        return { col: L.cards[k].col, row: L.cards[k].row, swapKey: k };
      }
    }
    const col = colAtX(d.startLeft + dx + 10, d.tracks, d.gap);
    const tc = clamp(col, 1, COLS - d.base.w + 1);
    const cy = d.startTop + dy + d.startH / 2;
    const row = rowAtY(cy, rowBounds(rects, L), d.gap);
    const target = { col: tc, row, w: d.base.w };
    const conf = conflictsFor(L, d.key, target);
    return { col: tc, row, swapKey: conf.length ? conf[0] : null };
  }

  function onPointerMove(e) {
    if (!drag) return;
    if (drag.pointerId != null && e.pointerId != null && e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    if (!drag.moved) {
      drag.moved = true;
      grid.classList.add('is-layout-dragging');
      drag.el.classList.add(drag.kind === 'move' ? 'is-moving' : 'is-resizing');
    }
    if (e.cancelable) e.preventDefault();
    if (drag.kind === 'move') {
      drag.el.style.transform = `translate(${dx}px, ${dy}px)`;
      const target = hitTestMove(drag, dx, dy, e.clientX, e.clientY);
      drag.target = target;
      for (const k of H41_CARD_KEYS) {
        const el = cardEl(k);
        if (el) el.classList.toggle('is-swap-target', !!(target && target.swapKey === k));
      }
      return;
    }
    // 크기 조절: 가로는 열 span 스냅, 세로는 px — 레이아웃에 바로 반영해 다른 카드도 즉시 밀려난다
    const w = snapSpan(drag.base.col, drag.tracks, drag.gap, drag.startW + dx);
    const h = clamp(Math.round(drag.startH + dy), H41_MIN_H[drag.key] || 180, H41_MAX_H);
    resizeCardInLayout(layout, drag.key, w, h);
    apply();
  }

  function endDrag(e) {
    if (!drag) return;
    if (e && drag.pointerId != null && e.pointerId != null && e.pointerId !== drag.pointerId) return;
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', endDrag, true);
    window.removeEventListener('pointercancel', endDrag, true);
    const d = drag;
    drag = null;
    if (grid) grid.classList.remove('is-layout-dragging');
    if (d.el) {
      d.el.classList.remove('is-moving', 'is-resizing');
      d.el.style.transform = '';
    }
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      if (el) el.classList.remove('is-swap-target');
    }
    if (!d.moved) {
      // 그립/핸들을 살짝 눌렀다 뗀 것 — 처음 만들어진 커스텀 상태라면 없던 일로
      if (d.created) { layout = null; apply(); }
      return;
    }
    if (d.kind === 'move' && d.target) {
      const changed = moveCardInLayout(layout, d.key, d.target.col, d.target.row);
      if (!changed && d.created) layout = null; // 제자리 드롭 → 커스텀 진입 취소
      else if (layout && isDefaultLayout(layout)) layout = null;
    }
    persist();
    apply();
  }

  function onPointerDown(e) {
    if (!grid || !root) return;
    if (e.pointerType === 'mouse' && e.button != null && e.button !== 0) return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (isCompact()) return;
    const grip = t.closest('[data-h41-grip]');
    const rz = t.closest('[data-h41-resize]');
    if (!grip && !rz) return;
    const key = grip ? grip.dataset.h41Grip : rz.dataset.h41Resize;
    const el = cardEl(key);
    if (!el) return;
    if (grip && grip.disabled) return;
    if (e.cancelable) e.preventDefault();
    const created = !layout;
    if (created) layout = snapshotFromDom();
    apply();
    const gr = grid.getBoundingClientRect();
    const cr = el.getBoundingClientRect();
    const base = { ...layout.cards[key] };
    drag = {
      kind: grip ? 'move' : 'resize',
      key,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      created,
      moved: false,
      el,
      startLeft: cr.left - gr.left,
      startTop: cr.top - gr.top,
      startW: cr.width,
      startH: cr.height,
      tracks: getTracks(),
      gap: getGap(),
      base,
      target: null,
    };
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', endDrag, true);
    window.addEventListener('pointercancel', endDrag, true);
  }

  function onResize() { if (!drag) apply(); }

  /* 렌더 후마다: 카드 안 HTML 이 새로 그려지므로 오른쪽 아래 크기 조절 핸들을 다시 붙이고 레이아웃을 재적용 */
  function decorate() {
    if (!grid || !root) return;
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      if (!el) continue;
      if (!el.querySelector('[data-h41-resize]')) {
        const h = document.createElement('div');
        h.className = 'h41-resize';
        h.setAttribute('data-h41-resize', k);
        h.setAttribute('role', 'button');
        h.setAttribute('aria-label', '카드 크기 조절');
        h.title = '왼쪽 위로 끌어 크기를 줄이거나, 오른쪽 아래로 끌어 늘려요';
        h.innerHTML = '<span class="h41-resize-grip" aria-hidden="true"></span>';
        el.appendChild(h);
      }
    }
    if (!decorated) {
      decorated = true;
      root.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('resize', onResize);
    }
    if (!drag) apply();
  }

  function reset() {
    const prev = cloneLayout(layout);
    layout = null;
    persist();
    apply();
    return prev;
  }
  function setLayout(L) {
    const n = normalizeLayout(L);
    layout = n && !isDefaultLayout(n) ? n : null;
    persist();
    apply();
  }

  layout = readStored();

  return {
    key: H41_LAYOUT_KEY,
    decorate,
    apply,
    reset,
    setLayout,
    isCustom: () => !!layout,
    getLayout: () => cloneLayout(layout),
    getState: () => ({ custom: !!layout, active: !!layout && !isCompact(), dragging: !!drag }),
  };
}
