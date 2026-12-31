/*
 * PPLAN (피플랜) r45 — 홈 카드 자유 배치 · 크기 조절 레이아웃 엔진 (자산 버전 r17-20270101e)
 * ----------------------------------------------------------------------------
 * r41 이후 홈(r43 스킨)은 CSS 그리드 고정 배치였다. 이 모듈은 스킨/테마 CSS와
 * 완전히 분리되어, 홈 카드 5개(#h41-today · #h41-unsched · #h41-side ·
 * #h41-projects · #h41-focus)의 '위치(열·행)'와 '크기(열 칸 수 · 높이 px)'만
 * 관리한다. 스킨 CSS가 바뀌어도 이 파일은 다시 쓰지 않아도 된다.
 *
 *  - 커스텀 배치는 12열 같은-폭 그리드다. 카드마다 '자신의 열 수(w: 1..12)'와
 *    '자신의 높이(h: px)'를 가지며, 기본값은 today 6 · unsched 3 · side 3 /
 *    projects 9 · focus 3 (1행 12칸, 2행 12칸을 꽉 채운다).
 *  - 이동해도 각 카드의 w·h 는 그대로다 — 다른 카드와 자리를 바꿔도 상대 크기를
 *    물려받지 않는다. 크기는 오른쪽 아래 핸들을 직접 끌 때만 바뀐다.
 *  - 이동: 그립 아이콘 없음. 카드의 비상호작용 표면(헤더·여백·링 바깥 등)을
 *    200ms 이상 꾹 누르거나 6px 이상 끌면 드래그가 시작된다.
 *    버튼·입력·체크박스·할 일 행·달력 칸·주간 캡슐·리사이즈 핸들 위에서는 시작하지 않는다.
 *  - 저장: localStorage 'pplan.h41.layout.v1' (v: 2). r44(v:1) 저장값은 불러올 때 버리고,
 *    겹침·범위 이탈이 있는 저장값도 기본값으로 되돌린다(sanitize).
 *  - 좁은 화면(<= 900px)에서는 인라인 스타일을 걷어내고 CSS 반응형 순서로 떨어진다.
 */

export const H41_LAYOUT_KEY = 'pplan.h41.layout.v1';
export const H41_LAYOUT_VER = 2;
export const H41_COLS = 12;
export const H41_CARD_KEYS = ['today', 'unsched', 'side', 'projects', 'focus'];
const CARD_SEL = {
  today: '#h41-today',
  unsched: '#h41-unsched',
  side: '#h41-side',
  projects: '#h41-projects',
  focus: '#h41-focus',
};
export const H41_DEFAULT_LAYOUT = {
  v: 2,
  cards: {
    today: { col: 1, row: 1, w: 6, h: 0 },
    unsched: { col: 7, row: 1, w: 3, h: 0 },
    side: { col: 10, row: 1, w: 3, h: 0 },
    projects: { col: 1, row: 2, w: 9, h: 0 },
    focus: { col: 10, row: 2, w: 3, h: 0 },
  },
};
/* 카드별 최소 크기 — 리사이즈로 줄일 수 있는 하한 */
export const H41_MIN_W = { today: 4, unsched: 2, side: 2, projects: 4, focus: 2 };
export const H41_MIN_H = { today: 260, unsched: 170, side: 220, projects: 100, focus: 150 };
export const H41_MAX_H = 1400;
export const H41_COMPACT_W = 900;
export const H41_HOLD_MS = 200;
export const H41_DRAG_DIST = 6;
export const H41_SNAP_PX = 10; // r47: 다른 카드 가장자리 ±10px 안이면 자석처럼 일직선 정렬 + 스마트 가이드
const GAP_DEFAULT = 16;

/* 이동 드래그를 시작하면 안 되는 상호작용 요소 — 이 안에서 누르면 카드 이동이 아니다 */
const NO_DRAG_SEL = [
  'button', 'a', 'input', 'textarea', 'select', 'option', 'label',
  '[contenteditable="true"]', '[role="button"]', '[data-h41-resize]', '[data-h41-act]',
  '.h41-item', '.h41-list', '.h41-cal', '.h41-week', '.h41-quick', '.h41-proj-card',
  '.h41-proj-track', '.h41-proj-sb', '.h41-check', '.tw-btn', '.tw-tab', '.tw-preset', '.tw-time-edit',
].join(', ');

function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
function cloneLayout(L) { return L ? JSON.parse(JSON.stringify(L)) : null; }

/* 같은 행에서 열 범위가 겹치는가 */
function collides(a, b) {
  if (a.row !== b.row) return false;
  return a.col < b.col + b.w && b.col < a.col + a.w;
}

function hasOverlap(L) {
  for (let i = 0; i < H41_CARD_KEYS.length; i += 1) {
    for (let j = i + 1; j < H41_CARD_KEYS.length; j += 1) {
      if (collides(L.cards[H41_CARD_KEYS[i]], L.cards[H41_CARD_KEYS[j]])) return true;
    }
  }
  return false;
}

/* 저장값 정규화 — v2만 인정 · 범위 보정 · 겹침/불량이면 null(기본값으로 되돌림) */
export function normalizeLayout(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.v !== H41_LAYOUT_VER) return null; // r44(v1) 저장값은 크기 의미가 달라 버린다(sanitize)
  const src = raw.cards && typeof raw.cards === 'object' ? raw.cards : null;
  if (!src) return null;
  const cards = {};
  for (const k of H41_CARD_KEYS) {
    const c = src[k] && typeof src[k] === 'object' ? src[k] : null;
    if (!c) return null;
    const d = H41_DEFAULT_LAYOUT.cards[k];
    const minW = H41_MIN_W[k] || 1;
    const wv = num(c.w);
    const colv = num(c.col);
    const rowv = num(c.row);
    if (wv == null || colv == null || rowv == null) return null;
    const w = clamp(Math.round(wv), minW, H41_COLS);
    const col = clamp(Math.round(colv), 1, H41_COLS - w + 1);
    const row = clamp(Math.round(rowv), 1, 12);
    if (col !== Math.round(colv) || w !== Math.round(wv) || row !== Math.round(rowv)) return null; // 밖으로 벗어난 값 = 손상
    const h = num(c.h) || 0;
    cards[k] = { col, row, w, h: h > 0 ? clamp(Math.round(h), H41_MIN_H[k] || 80, H41_MAX_H) : 0 };
    void d;
  }
  const L = { v: H41_LAYOUT_VER, cards };
  if (hasOverlap(L)) return null;
  return L;
}

/* 위치·열 수만 기본값과 같은가(높이는 무시) — 기본 배치로 되돌아오면 r43 CSS 그대로에 맡긴다 */
export function isDefaultGeometry(L) {
  if (!L || !L.cards) return true;
  for (const k of H41_CARD_KEYS) {
    const c = L.cards[k];
    const d = H41_DEFAULT_LAYOUT.cards[k];
    if (!c || c.col !== d.col || c.row !== d.row || c.w !== d.w) return false;
  }
  return true;
}

export function isDefaultLayout(L) {
  if (!L || !L.cards) return true;
  if (!isDefaultGeometry(L)) return false;
  for (const k of H41_CARD_KEYS) {
    if ((L.cards[k].h || 0) !== 0) return false;
  }
  return true;
}

function findFreeSlot(L, key, w, preferRow) {
  const others = H41_CARD_KEYS.filter((k) => k !== key).map((k) => L.cards[k]);
  const maxRow = Math.max(2, ...others.map((c) => c.row)) + 2;
  const start = Math.max(1, preferRow || 1);
  const order = [];
  for (let r = start; r <= maxRow; r += 1) order.push(r);
  for (let r = 1; r < start; r += 1) order.push(r);
  for (const row of order) {
    for (let col = 1; col <= H41_COLS - w + 1; col += 1) {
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

/* 카드 A를 (col,row)로 — 각 카드는 자기 w·h 를 그대로 유지한다.
 *  - 빈 자리면 이동
 *  - 겹치면 A는 목표 자리에 자기 폭으로 들어가고, 밀려난 카드들은 A의 원래 자리(자기 폭) →
 *    안 되면 A의 원래 행 근처 가까운 빈 자리 순으로 자리를 잡는다.
 *    높이(h)는 어느 경우에도 바꾸지 않는다. */
export function moveCardInLayout(L, key, col, row) {
  const a = L.cards[key];
  if (!a) return false;
  const old = { col: a.col, row: a.row };
  const target = { col: clamp(col, 1, H41_COLS - a.w + 1), row: clamp(row, 1, 12), w: a.w };
  if (target.col === old.col && target.row === old.row) return false;
  const conflictKeys = conflictsFor(L, key, target);
  if (!conflictKeys.length) {
    a.col = target.col; a.row = target.row;
    compactRows(L);
    return true;
  }
  a.col = target.col; a.row = target.row;
  for (const k of conflictKeys) {
    const c = L.cards[k];
    let placed = false;
    const oldCol = clamp(old.col, 1, H41_COLS - c.w + 1);
    const cand = { col: oldCol, row: old.row, w: c.w };
    if (!conflictsFor(L, k, cand).length) { c.col = oldCol; c.row = old.row; placed = true; }
    if (!placed) {
      const free = findFreeSlot(L, k, c.w, old.row);
      c.col = free.col; c.row = free.row;
    }
  }
  compactRows(L);
  return true;
}

/* 카드 크기 변경(열 칸 수 · 높이 px) — 사용자가 리사이즈 핸들을 끌 때만 호출한다.
 * 넓어진 만큼 같은 행에서 겹치는 카드는 빈 자리로 밀려난다(자기 크기 유지). */
export function resizeCardInLayout(L, key, w, h) {
  const c = L.cards[key];
  if (!c) return false;
  const minW = H41_MIN_W[key] || 1;
  const nw = clamp(Math.round(w), minW, H41_COLS - c.col + 1);
  if (h != null) c.h = clamp(Math.round(h), H41_MIN_H[key] || 120, H41_MAX_H);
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

export function createHome41Layout(opts) {
  const o = opts || {};
  const root = o.root || document.getElementById('today-view');
  const grid = o.grid || (root && root.querySelector('.h41-grid'));
  const onChange = typeof o.onChange === 'function' ? o.onChange : () => {};
  const els = {};
  let layout = null;
  let drag = null;
  let pending = null;
  let decorated = false;
  let bound = false;
  /* r47: 리사이즈 스마트 가이드(다른 카드 가장자리에 맞춰질 때 1px 파란 선) — document.body 에 fixed 로 띄운다 */
  let guideV = null;
  let guideH = null;
  function ensureGuides() {
    if (typeof document === 'undefined' || !document.body) return;
    if (!guideV) {
      guideV = document.createElement('div');
      guideV.className = 'h41-smart-guide is-v';
      guideV.setAttribute('data-h41-guide', 'v');
      guideV.hidden = true;
      document.body.appendChild(guideV);
    }
    if (!guideH) {
      guideH = document.createElement('div');
      guideH.className = 'h41-smart-guide is-h';
      guideH.setAttribute('data-h41-guide', 'h');
      guideH.hidden = true;
      document.body.appendChild(guideH);
    }
  }
  function showGuides(g) {
    ensureGuides();
    if (!guideV) return;
    if (g && g.v != null) {
      guideV.hidden = false;
      guideV.style.left = `${Math.round(g.v)}px`;
      guideV.style.top = `${Math.round(g.vTop)}px`;
      guideV.style.height = `${Math.round(g.vH)}px`;
      guideV.style.width = '1px';
    } else guideV.hidden = true;
    if (g && g.h != null) {
      guideH.hidden = false;
      guideH.style.top = `${Math.round(g.h)}px`;
      guideH.style.left = `${Math.round(g.hLeft)}px`;
      guideH.style.width = `${Math.round(g.hW)}px`;
      guideH.style.height = '1px';
    } else guideH.hidden = true;
  }
  function hideGuides() {
    if (guideV) guideV.hidden = true;
    if (guideH) guideH.hidden = true;
  }

  function cardEl(key) {
    if (!els[key] || !root || !root.contains(els[key])) els[key] = root ? root.querySelector(CARD_SEL[key]) : null;
    return els[key];
  }
  function keyOfCard(el) {
    for (const k of H41_CARD_KEYS) if (cardEl(k) === el) return k;
    return null;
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
      if (!L) {
        // 손상된 저장값(r44 v1 · 겹침 등)은 지우고 기본 배치로 — 사용자가 늘어난 카드에 갇히지 않게
        try { localStorage.removeItem(H41_LAYOUT_KEY); } catch (e) { /* noop */ }
        return null;
      }
      return isDefaultLayout(L) ? null : L;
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
      grid.style.gridTemplateColumns = '';
      grid.style.flex = '';
      grid.style.height = '';
      grid.style.position = '';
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
      el.style.position = '';
      el.style.left = '';
      el.style.top = '';
      el.style.width = '';
    }
  }

  /* r48: 12열 트랙에서 col 열의 왼쪽 x · span 칸의 폭(px) */
  function colLeft(col, tracks, gap) {
    let x = 0;
    for (let i = 0; i < Math.min(col - 1, tracks.length); i += 1) x += tracks[i] + gap;
    return x;
  }
  function colSpanWidth(col, span, tracks, gap) {
    let w = 0, n = 0;
    for (let i = 0; i < span && col - 1 + i < tracks.length; i += 1) { w += tracks[col - 1 + i]; n += 1; }
    return w + gap * Math.max(0, n - 1);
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
    grid.style.gridTemplateColumns = `repeat(${H41_COLS}, minmax(0, 1fr))`;
    grid.style.gridTemplateRows = 'none';
    grid.style.gridAutoRows = 'auto';
    grid.style.flex = '0 0 auto';
    const mainEl = grid.closest('.h41-main');
    if (mainEl) mainEl.classList.add('is-layout-custom');
    /* r48: 커스텀 배치는 절대 위치 + 앵커드 세로 쌓기 — 같은 row 번호라도 카드마다 자기 높이를 가지고,
       아래 행 카드는 '가로로 겹치는 위쪽 카드들의 바닥' 바로 아래에만 놓인다.
       → 오른쪽 캘린더(#h41-side)를 길게 늘여도 왼쪽 오늘·미정 아래의 '진행 중 프로젝트'는 내려가지 않는다. */
    grid.style.position = 'relative';
    grid.style.height = '';
    const tracks = getTracks();
    const gap = getGap();
    const hs = {};
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      const c = layout.cards[k];
      if (!el || !c) continue;
      el.style.position = 'absolute';
      el.style.left = `${Math.round(colLeft(c.col, tracks, gap))}px`;
      el.style.top = '0px';
      el.style.width = `${Math.round(colSpanWidth(c.col, c.w, tracks, gap))}px`;
      el.style.gridColumn = '';
      el.style.gridRow = '';
      el.style.height = c.h > 0 ? `${c.h}px` : '';
      hs[k] = c.h > 0 ? c.h : Math.max(0, Math.round(el.getBoundingClientRect().height));
    }
    const order = H41_CARD_KEYS.slice().sort((a, b) => (layout.cards[a].row - layout.cards[b].row) || (layout.cards[a].col - layout.cards[b].col));
    const placed = [];
    let total = 0;
    for (const k of order) {
      const el = cardEl(k);
      const c = layout.cards[k];
      if (!el || !c) continue;
      const x = colLeft(c.col, tracks, gap);
      const w = colSpanWidth(c.col, c.w, tracks, gap);
      const h = hs[k] || 0;
      let y = 0;
      for (const p of placed) {
        if (p.x < x + w - 0.5 && x < p.x + p.w - 0.5) y = Math.max(y, p.y + p.h + gap);
      }
      el.style.top = `${Math.round(y)}px`;
      placed.push({ x, y, w, h });
      total = Math.max(total, y + h);
    }
    if (total > 0) grid.style.height = `${Math.round(total)}px`;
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
    return { v: H41_LAYOUT_VER, cards };
  }

  function getTracks() {
    const cs = window.getComputedStyle(grid);
    const arr = String(cs.gridTemplateColumns || '').split(/\s+/).map((s) => parseFloat(s)).filter((n) => isFinite(n) && n > 0);
    return arr.length ? arr : new Array(H41_COLS).fill(100);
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
    return tracks.length;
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
  /* r48: 앵커드 배치에서의 행 판정 — 드롭할 열 범위 [col, col+span) 와 가로로 겹치는 카드들만 보고
     세로 위치 cy 에 가장 가까운 행(또는 그 아래 새 행)을 고른다. 왼쪽 빈칸(오늘 아래)에 놓으면
     오른쪽 캘린더(길어진 side)에 끌려가지 않고 왼쪽 카드 아래 행으로 간다. */
  function rowAtYInCols(cy, rects, L, tracks, gap, col, span) {
    const x0 = colLeft(col, tracks, gap);
    const x1 = x0 + colSpanWidth(col, span, tracks, gap);
    const map = {};
    for (const k of H41_CARD_KEYS) {
      const r = rects[k];
      const c = L.cards[k];
      if (!r || !c) continue;
      if (!(r.left < x1 - 1 && x0 < r.right - 1)) continue;
      const row = c.row;
      if (!map[row]) map[row] = { top: r.top, bottom: r.bottom };
      else { map[row].top = Math.min(map[row].top, r.top); map[row].bottom = Math.max(map[row].bottom, r.bottom); }
    }
    const rows = Object.keys(map).map(Number).sort((a, b) => a - b);
    if (!rows.length) return 1;
    const last = rows[rows.length - 1];
    if (cy > map[last].bottom + gap * 0.5) return last + 1;
    if (cy < map[rows[0]].top - gap * 0.5) return rows[0];
    let best = rows[0];
    let bestD = Infinity;
    for (const r of rows) {
      const b = map[r];
      const d = cy < b.top ? b.top - cy : cy > b.bottom ? cy - b.bottom : 0;
      if (d < bestD) { bestD = d; best = r; }
    }
    return best;
  }
  function snapSpan(col, tracks, gap, px) {
    let best = 1;
    let bestD = Infinity;
    const maxW = Math.min(H41_COLS, tracks.length - col + 1);
    for (let w = 1; w <= maxW; w += 1) {
      let span = 0;
      for (let i = 0; i < w; i += 1) span += tracks[col - 1 + i];
      span += gap * (w - 1);
      const d = Math.abs(span - px);
      if (d < bestD) { bestD = d; best = w; }
    }
    return best;
  }

  /* 이동 드래그의 놓을 자리 계산:
     - 포인터가 다른 카드 위 → 그 카드의 행 + 포인터 x가 가리키는 열(끌린 카드의 자기 폭에 맞게 clamp)
       (넓은 카드의 오른쪽 끝에 놓으면 그 열로 가므로 원래 자리로 정확히 돌아온다)
     - 아니면 끌린 카드 좌상단 x · 세로 중심 y 로 그리드 칸을 찾는다 */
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
        const col = clamp(colAtX(px, d.tracks, d.gap), 1, H41_COLS - d.base.w + 1);
        return { col, row: L.cards[k].row, swapKey: k };
      }
    }
    const col = colAtX(d.startLeft + dx + 10, d.tracks, d.gap);
    const tc = clamp(col, 1, H41_COLS - d.base.w + 1);
    const cy = d.startTop + dy + d.startH / 2;
    const row = rowAtYInCols(cy, rects, L, d.tracks, d.gap, tc, d.base.w);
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
    // 크기 조절: 가로는 열 칸 스냅, 세로는 px — 레이아웃에 바로 반영해 다른 카드도 즉시 밀려난다
    // r47: 다른 카드의 가장자리(±10px)에 닿으면 일직선으로 자석 정렬하고 1px 파란 가이드를 보여준다
    const gr = grid.getBoundingClientRect();
    let others = [];
    for (const k of H41_CARD_KEYS) {
      if (k === drag.key) continue;
      const el = cardEl(k);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) others.push({ key: k, r });
    }
    const cardRect = drag.el.getBoundingClientRect();
    const cardLeft = cardRect.left;
    const cardTop = cardRect.top;
    const rawRight = cardLeft + drag.startW + dx;
    const rawBottom = cardTop + drag.startH + dy;
    const maxW = Math.min(H41_COLS, drag.tracks.length - drag.base.col + 1);
    const rightEdgeOf = (wv) => {
      let sum = 0;
      for (let i = 0; i < wv; i += 1) sum += drag.tracks[drag.base.col - 1 + i] || 0;
      return cardLeft + sum + drag.gap * (wv - 1);
    };
    let snapX = null;
    for (const o of others) {
      for (const ex of [o.r.left, o.r.right]) {
        const d = Math.abs(rawRight - ex);
        if (d <= H41_SNAP_PX && (!snapX || d < snapX.d)) snapX = { x: ex, d };
      }
    }
    let w = snapSpan(drag.base.col, drag.tracks, drag.gap, drag.startW + dx);
    if (snapX) {
      let bestW = 0, bestD = Infinity;
      for (let wv = 1; wv <= maxW; wv += 1) {
        const d = Math.abs(rightEdgeOf(wv) - snapX.x);
        if (d < bestD) { bestD = d; bestW = wv; }
      }
      if (bestW && bestD <= 2) w = bestW; else snapX = null;
    }
    let snapY = null;
    for (const o of others) {
      for (const ey of [o.r.top, o.r.bottom]) {
        const d = Math.abs(rawBottom - ey);
        if (d <= H41_SNAP_PX && (!snapY || d < snapY.d)) snapY = { y: ey, d };
      }
    }
    let h = clamp(Math.round(drag.startH + dy), H41_MIN_H[drag.key] || 120, H41_MAX_H);
    if (snapY) {
      const snapped = Math.round(snapY.y - cardTop);
      if (snapped >= (H41_MIN_H[drag.key] || 120) && snapped <= H41_MAX_H) h = snapped;
      else snapY = null;
    }
    resizeCardInLayout(layout, drag.key, w, h);
    apply();
    // 가이드: 카드가 놓인 뒤의 실제 테두리 위치 기준
    const placed = drag.el.getBoundingClientRect();
    showGuides({
      v: snapX ? snapX.x : null, vTop: gr.top, vH: gr.height,
      h: snapY ? snapY.y : null, hLeft: gr.left, hW: gr.width,
    });
    void placed;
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
    hideGuides();
    if (d.el) {
      d.el.classList.remove('is-moving', 'is-resizing');
      d.el.style.transform = '';
    }
    for (const k of H41_CARD_KEYS) {
      const el = cardEl(k);
      if (el) el.classList.remove('is-swap-target');
    }
    if (!d.moved) {
      // 살짝 눌렀다 뗀 것 — 처음 만들어진 커스텀 상태라면 없던 일로
      if (d.created) { layout = null; apply(); }
      return;
    }
    // 드래그 뒤에 따라오는 click 이 미니 전환·버튼을 잘못 누르지 않게 한 번만 삼킨다
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', swallow, true);
    setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    if (d.kind === 'move' && d.target) {
      const changed = moveCardInLayout(layout, d.key, d.target.col, d.target.row);
      if (!changed && d.created) layout = null; // 제자리 드롭 → 커스텀 진입 취소
      else if (layout && isDefaultGeometry(layout)) layout = null; // 기본 배치로 되돌아오면 r43 CSS 그대로
    }
    persist();
    apply();
  }

  function startDrag(kind, key, pointerId, startX, startY) {
    const el = cardEl(key);
    if (!el || !grid) return;
    hideGuides();
    const created = !layout;
    if (created) layout = snapshotFromDom();
    apply();
    const gr = grid.getBoundingClientRect();
    const cr = el.getBoundingClientRect();
    drag = {
      kind,
      key,
      pointerId,
      startX,
      startY,
      created,
      moved: false,
      el,
      startLeft: cr.left - gr.left,
      startTop: cr.top - gr.top,
      startW: cr.width,
      startH: cr.height,
      tracks: getTracks(),
      gap: getGap(),
      base: { ...layout.cards[key] },
      target: null,
    };
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerup', endDrag, true);
    window.addEventListener('pointercancel', endDrag, true);
  }

  /* ---- 꾹 누르기(200ms) 또는 6px 이상 끌기로 카드 이동 시작 ---- */
  function clearPending() {
    if (!pending) return;
    clearTimeout(pending.timer);
    window.removeEventListener('pointermove', onPendingMove, true);
    window.removeEventListener('pointerup', onPendingUp, true);
    window.removeEventListener('pointercancel', onPendingUp, true);
    if (pending.el) pending.el.classList.remove('is-drag-pending');
    pending = null;
  }
  function onPendingMove(e) {
    if (!pending) return;
    if (pending.pointerId != null && e.pointerId != null && e.pointerId !== pending.pointerId) return;
    const dx = e.clientX - pending.startX;
    const dy = e.clientY - pending.startY;
    if (Math.hypot(dx, dy) < H41_DRAG_DIST) return;
    if (e.cancelable) e.preventDefault();
    const p = pending;
    clearPending();
    startDrag('move', p.key, p.pointerId, p.startX, p.startY);
    onPointerMove(e);
  }
  function onPendingUp(e) {
    if (!pending) return;
    if (e && e.pointerId != null && pending.pointerId != null && e.pointerId !== pending.pointerId) return;
    clearPending();
  }
  function beginHoldDrag() {
    if (!pending) return;
    const p = pending;
    clearPending();
    startDrag('move', p.key, p.pointerId, p.startX, p.startY);
  }

  function onPointerDown(e) {
    if (!grid || !root) return;
    if (e.pointerType === 'mouse' && e.button != null && e.button !== 0) return;
    if (e.isPrimary === false) return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (isCompact()) return;
    const rz = t.closest('[data-h41-resize]');
    if (rz) {
      const key = rz.dataset.h41Resize;
      if (!cardEl(key)) return;
      if (e.cancelable) e.preventDefault();
      startDrag('resize', key, e.pointerId, e.clientX, e.clientY);
      return;
    }
    if (t.closest(NO_DRAG_SEL)) return;
    const card = t.closest('.h41-card');
    if (!card || !root.contains(card)) return;
    const key = keyOfCard(card);
    if (!key) return;
    if (e.cancelable) e.preventDefault();
    if (pending) clearPending();
    card.classList.add('is-drag-pending');
    pending = {
      key,
      el: card,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      timer: setTimeout(beginHoldDrag, H41_HOLD_MS),
    };
    window.addEventListener('pointermove', onPendingMove, true);
    window.addEventListener('pointerup', onPendingUp, true);
    window.addEventListener('pointercancel', onPendingUp, true);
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
        h.title = '끌어서 카드 크기 조절';
        h.innerHTML = '<span class="h41-resize-grip" aria-hidden="true"></span>';
        el.appendChild(h);
      }
    }
    if (!decorated) {
      decorated = true;
      root.addEventListener('pointerdown', onPointerDown);
      window.addEventListener('resize', onResize);
    }
    if (!bound) {
      bound = true;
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
    getState: () => ({ custom: !!layout, active: !!layout && !isCompact(), dragging: !!drag, pending: !!pending }),
  };
}
