/*
 * PPLAN (피플랜) — PC 캔버스 커스텀 워크스페이스 순수 로직
 *  - 오늘·예정·미정 독립 작업 위젯의 기본값·정규화·마그네틱 스냅·자동 정렬 보조·도킹 순서
 *  - DOM·IndexedDB 의존 없음 (store.js·canvas.js·검증 테스트 공용)
 */

export const WS_WIDGET_KEYS = ['today', 'scheduled', 'unscheduled'];
/** r15: 캔버스에 추가로 표시할 수 있는 홈 위젯(캘린더·집중 도구) — 명시적으로 추가된 것만 캔버스 워크스페이스에 존재한다. */
export const WS_EXTRA_WIDGET_KEYS = ['calendar', 'focus'];
/** r16: 홈 화면의 6개 자유 위젯(고정 영역: 상단 공통바·요약·확인 필요 제외) */
export const HOME_WIDGET_KEYS = ['today', 'scheduled', 'unscheduled', 'projects', 'calendar', 'focus'];
export const WS_WIDGET_TITLE = {
  today: '오늘',
  scheduled: '예정',
  unscheduled: '미정',
  projects: '진행 중 프로젝트',
  calendar: '캘린더',
  focus: '집중 도구',
};
export const WS_WIDGET_AREA = { today: 'today', scheduled: 'upcoming', unscheduled: 'undated' };
export const WS_AREA_WIDGET = { today: 'today', upcoming: 'scheduled', undated: 'unscheduled' };

export const WS_WIDGET_DEFAULT = {
  w: 340,
  minW: 240,
  minH: 96,
  gap: 16,
  snapPx: 10,
  dockZone: 72,
  dockRightSize: 300,
  dockBottomSize: 220,
  dockPanelMin: 96,
  dockMin: 200,
};

/** r16 홈 벤토 그리드 기본값 — 12열 · col(0~11 시작 열) · span(차지 열 수) · order · h(px, 0=내용에 맞춤) */
export const HOME_GRID_COLS = 12;
export const HOME_GRID_GAP = 16;

/** r20: 위젯별 최소 너비 예외 — 집중 도구는 작게 줄여 숫자 위주 컴팩트 보기로 쓸 수 있게 200px 허용 */
export const WIDGET_MIN_W_OVERRIDE = { focus: 200 };

/** r18 홈 오른쪽 레일(캘린더 · 집중 도구) — 넓은 화면에서 마지막 3열을 고정 px 폭으로 잡고 좌우 드래그로 조절 */
export const HOME_RAIL_SPAN = 3;
export const HOME_RAIL_DEFAULT = 300;
export const HOME_RAIL_MIN = 240;
export const HOME_RAIL_MAX = 480;
/** r18 홈 왼쪽 내비게이션 너비 — 경계선 드래그로 200~480px 조절 */
export const HOME_NAV_DEFAULT = 232;
export const HOME_NAV_MIN = 200;
export const HOME_NAV_MAX = 480;
export function clampHomeRailWidth(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return HOME_RAIL_DEFAULT;
  return Math.round(Math.max(HOME_RAIL_MIN, Math.min(HOME_RAIL_MAX, n)));
}
export function clampHomeNavWidth(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return HOME_NAV_DEFAULT;
  return Math.round(Math.max(HOME_NAV_MIN, Math.min(HOME_NAV_MAX, n)));
}
export const HOME_WIDGET_DEFAULT = {
  today: { col: 0, span: 3, order: 2, minSpan: 2, minH: 120, h: 0 },
  scheduled: { col: 3, span: 3, order: 3, minSpan: 2, minH: 120, h: 0 },
  unscheduled: { col: 6, span: 3, order: 4, minSpan: 2, minH: 110, h: 0 },
  projects: { col: 0, span: 9, order: 7, minSpan: 3, minH: 110, h: 0 },
  calendar: { col: 9, span: 3, order: 5, minSpan: 2, minH: 220, h: 0 },
  focus: { col: 9, span: 3, order: 6, minSpan: 2, minH: 190, h: 0 },
  gap: 16,
  snapPx: 10,
  dockZone: 72,
  dockRightSize: 320,
  dockBottomSize: 240,
  dockPanelMin: 96,
  dockMin: 200,
};
/** 홈 기본 배치(12열): 요약·확인 필요(고정)는 cols 0~8, 캘린더·집중 도구는 오른쪽 cols 9~11 */
export const WS_DOCK_SIDES = ['right', 'bottom'];

function finiteOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export const HOME_BENTO_DEFAULT = HOME_WIDGET_KEYS.map((k) => ({ key: k, col: HOME_WIDGET_DEFAULT[k].col, span: HOME_WIDGET_DEFAULT[k].span, order: HOME_WIDGET_DEFAULT[k].order }));

/** 위젯 하나의 기본 상태(캔버스 워크스페이스 기본값 — r16부터 화면 고정(zoomLinked=false) 기본) */
export function defaultWidget(id, opts) {
  const o = opts || {};
  const keys = Array.isArray(o.keys) ? o.keys : WS_WIDGET_KEYS;
  const defs = o.defaults || null;
  const d = defs && defs[id] ? defs[id] : null;
  const cfg = o.defaults || WS_WIDGET_DEFAULT;
  const gap = Number.isFinite(Number(cfg.gap)) ? Number(cfg.gap) : WS_WIDGET_DEFAULT.gap;
  const idx = Math.max(0, keys.indexOf(id));
  const w = d && d.w ? d.w : (id === 'calendar' ? 320 : id === 'focus' ? 280 : WS_WIDGET_DEFAULT.w);
  const h = d && d.h != null ? d.h : (id === 'calendar' ? 300 : id === 'focus' ? 210 : 300);
  return {
    x: Math.round(72 + idx * (w + gap)),
    y: 520,
    w,
    h,
    autoH: true,
    collapsed: false,
    locked: false,
    docked: false,
    dockSide: null,
    dockOrder: 0,
    dockSize: 0,
    present: true,
    zoomLinked: false, // r16: 기본은 화면 고정(캔버스 배율과 무관). 우클릭으로 캔버스 배율 연동 전환
  };
}

export function defaultWorkspaceState(keys, defaults) {
  const keyList = Array.isArray(keys) ? keys : WS_WIDGET_KEYS;
  const defs = defaults || null;
  const widgets = {};
  for (const k of keyList) widgets[k] = defaultWidget(k, { keys: keyList, defaults: defs });
  const dockCfg = defs || WS_WIDGET_DEFAULT;
  return {
    widgets,
    dock: {
      right: { size: Number.isFinite(Number(dockCfg.dockRightSize)) ? Number(dockCfg.dockRightSize) : WS_WIDGET_DEFAULT.dockRightSize, order: [], tree: null, collapsed: false },
      bottom: { size: Number.isFinite(Number(dockCfg.dockBottomSize)) ? Number(dockCfg.dockBottomSize) : WS_WIDGET_DEFAULT.dockBottomSize, order: [], tree: null, collapsed: false },
    },
    placed: false,
    fixedVersion: 2, // r16: 캔버스 위젯 기본 = 화면 고정
  };
}

/** r16: 홈 벤토 워크스페이스 기본값(6개 위젯 · gridVersion 2) */
export function defaultHomeWorkspace() {
  const widgets = {};
  for (const k of HOME_WIDGET_KEYS) {
    const d = HOME_WIDGET_DEFAULT[k];
    widgets[k] = {
      col: d.col, span: d.span, order: d.order, h: 0, minH: d.minH, minSpan: d.minSpan,
      autoH: true, collapsed: false, locked: false,
      docked: false, dockSide: null, dockOrder: 0, dockSize: 0, present: true,
    };
  }
  return {
    gridVersion: 2,
    railWidth: HOME_RAIL_DEFAULT,
    widgets,
    dock: {
      right: { size: HOME_WIDGET_DEFAULT.dockRightSize, order: [], tree: null },
      bottom: { size: HOME_WIDGET_DEFAULT.dockBottomSize, order: [], tree: null },
    },
    placed: false,
  };
}

function clampInt(v, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(v))); }

/** r16: 홈 벤토 워크스페이스 정규화(기존 r15 자유 좌표 배치는 1회 기본 벤토로 이전, 도킹 설정은 유지) */
export function normalizeHomeWorkspace(raw) {
  const src = raw && typeof raw === 'object' ? raw : null;
  if (!src || src.gridVersion !== 2) {
    const base = defaultHomeWorkspace();
    // r15에서 도킹해 둔 위젯이 있으면 도킹 상태만 이어간다
    if (src && src.widgets && typeof src.widgets === 'object') {
      for (const k of HOME_WIDGET_KEYS) {
        const old = src.widgets[k];
        if (old && (old.docked === true) && (old.dockSide === 'right' || old.dockSide === 'bottom')) {
          base.widgets[k].docked = true;
          base.widgets[k].dockSide = old.dockSide;
          base.widgets[k].collapsed = old.collapsed === true;
          base.widgets[k].locked = old.locked === true;
        } else if (old) {
          if (old.collapsed === true) base.widgets[k].collapsed = true;
          if (old.locked === true) base.widgets[k].locked = true;
        }
      }
    }
    if (src && src.dock && typeof src.dock === 'object') {
      for (const side of ['right', 'bottom']) {
        const sd = src.dock[side];
        if (!sd || typeof sd !== 'object') continue;
        if (Number.isFinite(Number(sd.size))) base.dock[side].size = clampInt(Number(sd.size), WS_WIDGET_DEFAULT.dockMin, 2400);
      }
    }
    base.railWidth = clampHomeRailWidth(src && src.railWidth != null ? src.railWidth : HOME_RAIL_DEFAULT);
    const rebuilt = rebuildHomeDock(base);
    return rebuilt;
  }
  const base = defaultHomeWorkspace();
  const srcW = src.widgets && typeof src.widgets === 'object' ? src.widgets : {};
  for (const k of HOME_WIDGET_KEYS) {
    const d = base.widgets[k];
    const w = srcW[k] && typeof srcW[k] === 'object' ? srcW[k] : {};
    d.span = clampInt(finiteOr(w.span, d.span), HOME_WIDGET_DEFAULT[k].minSpan, HOME_GRID_COLS);
    d.col = clampInt(finiteOr(w.col, d.col), 0, HOME_GRID_COLS - d.span);
    d.order = Math.max(0, Math.round(finiteOr(w.order, d.order)));
    d.h = Math.max(0, Math.round(finiteOr(w.h, 0)));
    d.minH = HOME_WIDGET_DEFAULT[k].minH;
    d.minSpan = HOME_WIDGET_DEFAULT[k].minSpan;
    d.autoH = w.autoH !== false && !(d.h > 0);
    d.collapsed = w.collapsed === true;
    d.locked = w.locked === true;
    d.dockSide = w.dockSide === 'right' || w.dockSide === 'bottom' ? w.dockSide : null;
    d.docked = w.docked === true && !!d.dockSide;
    d.dockOrder = Math.max(0, Math.round(finiteOr(w.dockOrder, 0)));
    d.dockSize = Math.max(0, Math.round(finiteOr(w.dockSize, 0)));
    if (!d.docked) d.dockSide = null;
    d.present = w.present !== false;
  }
  // order 중복 보정(결정적)
  const ordered = HOME_WIDGET_KEYS.slice().sort((a, b) => base.widgets[a].order - base.widgets[b].order || HOME_WIDGET_KEYS.indexOf(a) - HOME_WIDGET_KEYS.indexOf(b));
  ordered.forEach((k, i) => { base.widgets[k].order = i; });
  const srcDock = src.dock && typeof src.dock === 'object' ? src.dock : {};
  for (const side of ['right', 'bottom']) {
    const sd = srcDock[side] && typeof srcDock[side] === 'object' ? srcDock[side] : {};
    const fb = side === 'right' ? HOME_WIDGET_DEFAULT.dockRightSize : HOME_WIDGET_DEFAULT.dockBottomSize;
    base.dock[side].size = clampInt(finiteOr(sd.size, fb), WS_WIDGET_DEFAULT.dockMin, 2400);
    const dockedHere = HOME_WIDGET_KEYS.filter((k) => base.widgets[k].docked && base.widgets[k].dockSide === side);
    dockedHere.sort((a, b) => base.widgets[a].dockOrder - base.widgets[b].dockOrder);
    let tree = pruneDockTree(sd.tree, dockedHere);
    for (const k of dockedHere) if (!dockLeaves(tree).includes(k)) tree = insertDockTree(tree, k, null, side === 'right' ? 'bottom' : 'right');
    base.dock[side].tree = tree;
    base.dock[side].order = dockLeaves(tree);
    base.dock[side].order.forEach((k, i) => { base.widgets[k].dockOrder = i; });
  }
  base.railWidth = clampHomeRailWidth(src.railWidth != null ? src.railWidth : HOME_RAIL_DEFAULT);
  base.placed = !!src.placed;
  return base;
}

function rebuildHomeDock(ws) {
  for (const side of ['right', 'bottom']) {
    const dockedHere = HOME_WIDGET_KEYS.filter((k) => ws.widgets[k] && ws.widgets[k].docked && ws.widgets[k].dockSide === side);
    dockedHere.sort((a, b) => ws.widgets[a].dockOrder - ws.widgets[b].dockOrder);
    let tree = null;
    for (const k of dockedHere) tree = insertDockTree(tree, k, null, side === 'right' ? 'bottom' : 'right');
    ws.dock[side].tree = tree;
    ws.dock[side].order = dockLeaves(tree);
    ws.dock[side].order.forEach((k, i) => { ws.widgets[k].dockOrder = i; });
  }
  return ws;
}

/** r16: 홈 벤토 그리드 패킹(순수 함수)
 *  - cols(기본 12) 기반, col/span(열) + h(px), 간격 gap(16)
 *  - locked 위젯은 저장된 x/y(px)에 고정하고 다른 카드는 그 주변으로 재배치한다
 *  - 모든 비잠금 카드는 위에서부터 빈 공간으로 압축(빈 공간 자동 정리 · 겹침 금지)
 *  items: [{ key, col, span, order, locked, x?, y?, h, measuredH, minH }]
 *  fixed: [{ key, col, span, locked:true, x, y, h }] — 요약/확인 필요 같은 고정 카드(항상 맨 위)
 *  반환: { cols, colW, width, height, positions: { key: { x, y, w, h, col, span, order } } }
 */
export function packHomeBento(items, opts) {
  const o = opts || {};
  const cols = o.cols || HOME_GRID_COLS;
  const gap = o.gap != null ? o.gap : HOME_GRID_GAP;
  const width = Math.max(cols, Number(o.width) || 1200);
  // r18: railWidth 가 있으면 마지막 HOME_RAIL_SPAN(3) 열을 고정 px 폭 레일로 두고
  //      왼쪽 나머지 열을 남은 가용 폭에 균등 분배한다(홈 오른쪽 캘린더·집중 도구 영역).
  const railRaw = o.railWidth != null ? Number(o.railWidth) : NaN;
  const useRail = Number.isFinite(railRaw) && railRaw > 0 && cols > HOME_RAIL_SPAN && cols >= 8;
  let colW;
  let xs;
  if (useRail) {
    const railW = Math.max(120, Math.min(railRaw, width - gap * (HOME_RAIL_SPAN + 1)));
    const leftCols = cols - HOME_RAIL_SPAN;
    const leftW = Math.max(leftCols, width - gap - railW);
    colW = (leftW - gap * (leftCols - 1)) / leftCols;
    const railColW = (railW - gap * (HOME_RAIL_SPAN - 1)) / HOME_RAIL_SPAN;
    xs = [0];
    for (let c = 1; c <= cols; c += 1) {
      xs.push(c <= leftCols ? xs[c - 1] + colW + gap : xs[c - 1] + railColW + gap);
    }
  } else {
    colW = (width - gap * (cols - 1)) / cols;
    xs = [0];
    for (let c = 1; c <= cols; c += 1) xs.push(xs[c - 1] + colW + gap);
  }
  const placed = [];
  const positions = {};
  // 반올림 위치 차이(±1px)로 맞닿은 이웃 카드를 충돌로 오인하지 않도록 1.5px 여유를 둔다
  const tol = gap - 1.5;
  const xOfCol = (c) => Math.round(xs[clampInt(c, 0, cols)]);
  const wOfSpan = (col, sp) => Math.round(xs[clampInt(col + sp, 0, cols)] - gap - xs[clampInt(col, 0, cols)]);
  // 1) 고정 카드(요약·확인 필요) 먼저 — 위에서부터 차례로 쌓는다(같은 열 폭이면 아래로)
  for (const f of o.fixed || []) {
    const span = clampInt(f.span || cols, 1, cols);
    const col = clampInt(f.col || 0, 0, cols - span);
    const x = xOfCol(col);
    const w = wOfSpan(col, span);
    const h = Math.max(1, Math.round(f.h || 0));
    let y = 0;
    for (let guard = 0; guard < 60; guard += 1) {
      const hit = placed.find((p) => p.x < x + w + tol && p.x + p.w + tol > x && y < p.y + p.h + tol && y + h + tol > p.y);
      if (!hit) break;
      y = hit.y + hit.h + gap;
    }
    positions[f.key] = { x, y: Math.round(y), w, h, col, span, order: f.order != null ? f.order : -1, fixed: true };
    placed.push({ x, y: Math.round(y), w, h, key: f.key });
  }
  // 2) 잠긴 위젯은 저장 좌표에 고정(다른 카드의 재배치 기준)
  const list = (items || []).filter((it) => it && it.key);
  const sorted = list.slice().sort((a, b) => (a.order - b.order) || (list.indexOf(a) - list.indexOf(b)));
  for (const it of sorted) {
    if (!it.locked) continue;
    const span = clampInt(finiteOr(it.span, 3), 1, cols);
    const col = clampInt(finiteOr(it.col, 0), 0, cols - span);
    const h = Math.max(1, Math.round(finiteOr(it.y ? it.measuredH : it.measuredH, it.measuredH || it.h || 120)));
    let x = xOfCol(col), w = wOfSpan(col, span);
    if (Number.isFinite(Number(it.x)) && Number.isFinite(Number(it.y))) { x = Math.round(Number(it.x)); w = wOfSpan(col, span); }
    const y = Math.max(0, Math.round(Number(it.y) || 0));
    positions[it.key] = { x, y, w, h, col, span, order: it.order };
    placed.push({ x, y, w, h, key: it.key });
  }
  // 3) 비잠금 카드: order 순서대로 위에서부터 압축 배치
  for (const it of sorted) {
    if (it.locked) continue;
    const span = clampInt(finiteOr(it.span, 3), 1, cols);
    const col = clampInt(finiteOr(it.col, 0), 0, cols - span);
    const x = xOfCol(col);
    const w = wOfSpan(col, span);
    const h = Math.max(1, Math.round(finiteOr(it.measuredH, 120)));
    let y = 0;
    for (let guard = 0; guard < 200; guard += 1) {
      let moved = false;
      for (const p of placed) {
        if (p.x < x + w + tol && p.x + p.w + tol > x) {
          if (y < p.y + p.h + tol && y + h + tol > p.y) {
            y = p.y + p.h + gap;
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
    y = Math.round(y);
    positions[it.key] = { x, y, w, h, col, span, order: it.order };
    placed.push({ x, y, w, h, key: it.key });
  }
  let height = 0;
  for (const p of Object.values(positions)) height = Math.max(height, p.y + p.h);
  return { cols, colW, width, height: Math.round(height), positions, xs };
}

/** r16: 화면 가로 폭에 따른 벤토 열 수(좁으면 6열) 및 12열 스팬을 반응형으로 변환 */
export function bentoColumnsFor(width) {
  return (Number(width) || 1200) < 760 ? 6 : 12;
}
export function responsiveSpan(span, cols) {
  if (cols >= 12) return span;
  const ratio = cols / 12;
  return Math.max(1, Math.min(cols, Math.round(span * ratio)));
}
export function responsiveCol(col, span, cols) {
  const ratio = cols / 12;
  const outSpan = responsiveSpan(span, cols);
  return Math.max(0, Math.min(cols - outSpan, Math.round(col * ratio)));
}
/** 포인터 x(로컬 px) → 12열 기준 열 인덱스 */
export function bentoColAt(px, width, cols, span, gap) {
  const c = cols || HOME_GRID_COLS;
  const g = gap != null ? gap : HOME_GRID_GAP;
  const w = Math.max(c, Number(width) || 1200);
  const colW = (w - g * (c - 1)) / c;
  const step = colW + g;
  const raw = Math.round((Number(px) || 0) / step);
  const sp = Math.min(span || 1, c);
  return Math.max(0, Math.min(c - sp, raw));
}

/**
 * 저장본·레거시 데이터 정규화(누락 필드는 기본값, 기존 값은 최대한 보존).
 *  - options.keys: 정규화할 위젯 키 목록(홈은 HOME_WIDGET_KEYS 7개)
 *  - options.defaults: 키별 기본 크기·최소 크기·도크 크기(홈은 HOME_WIDGET_DEFAULT)
 *  - options 생략 시 캔버스: 기본 3개 + 저장본에 실제로 추가된 확장 위젯(캘린더·타이머·스톱워치)
 */
export function normalizeWorkspace(raw, options) {
  const o = Array.isArray(options) ? { keys: options } : (options || {});
  const rawOk = raw && typeof raw === 'object' ? raw : null;
  const srcWidgets0 = rawOk && rawOk.widgets && typeof rawOk.widgets === 'object' ? rawOk.widgets : {};
  let keyList;
  if (Array.isArray(o.keys)) keyList = o.keys.slice();
  else {
    const presentExtras = WS_EXTRA_WIDGET_KEYS.filter((k) => srcWidgets0[k] && typeof srcWidgets0[k] === 'object' && srcWidgets0[k].present !== undefined);
    // r16 마이그레이션: 분리돼 있던 타이머·스톱워치 위젯은 '집중 도구(focus)' 하나로 합친다
    const legacyFocus = (srcWidgets0.timer && srcWidgets0.timer.present) || (srcWidgets0.stopwatch && srcWidgets0.stopwatch.present);
    if (legacyFocus && presentExtras.indexOf('focus') === -1) presentExtras.unshift('focus');
    keyList = WS_WIDGET_KEYS.concat(presentExtras);
  }
  const defs = o.defaults || null;
  const dockCfg = defs || WS_WIDGET_DEFAULT;
  const base = defaultWorkspaceState(keyList, defs);
  if (!rawOk) return base;
  const srcWidgets = srcWidgets0;
  for (const k of keyList) {
    const d = base.widgets[k];
    const src = srcWidgets[k] && typeof srcWidgets[k] === 'object' ? srcWidgets[k] : {};
    const keyDef = defs && defs[k] ? defs[k] : null;
    const minW = keyDef && keyDef.minW != null ? keyDef.minW : (WIDGET_MIN_W_OVERRIDE[k] || WS_WIDGET_DEFAULT.minW);
    const minH = keyDef && keyDef.minH != null ? keyDef.minH : WS_WIDGET_DEFAULT.minH;
    d.x = Math.round(finiteOr(src.x, d.x));
    d.y = Math.round(finiteOr(src.y, d.y));
    d.w = Math.round(clampNum(finiteOr(src.w, d.w), minW, 2400));
    d.h = Math.round(clampNum(finiteOr(src.h, d.h), minH, 3000));
    d.autoH = src.autoH !== false;
    d.collapsed = src.collapsed === true;
    d.locked = src.locked === true;
    d.dockSide = src.dockSide === 'right' || src.dockSide === 'bottom' ? src.dockSide : null;
    d.docked = src.docked === true && !!d.dockSide;
    d.dockOrder = Math.max(0, Math.round(finiteOr(src.dockOrder, 0)));
    d.dockSize = Math.max(0, Math.round(finiteOr(src.dockSize, 0)));
    if (d.dockSize > 0) d.dockSize = Math.max(WS_WIDGET_DEFAULT.dockPanelMin, d.dockSize);
    if (!d.docked) d.dockSide = null;
    d.present = src.present !== false;
    d.zoomLinked = src.zoomLinked === true;
    if (!d.present) { d.docked = false; d.dockSide = null; }
  }
  // r16: 타이머·스톱워치 → 집중 도구 마이그레이션(표시·도킹 상태 승계)
  if (!Array.isArray(o.keys) && srcWidgets0.focus == null && (srcWidgets0.timer || srcWidgets0.stopwatch)) {
    const legacy = srcWidgets0.timer || srcWidgets0.stopwatch;
    const f = base.widgets.focus;
    if (f) {
      f.present = legacy.present !== false;
      f.collapsed = legacy.collapsed === true;
      f.locked = legacy.locked === true;
      f.docked = legacy.docked === true && (legacy.dockSide === 'right' || legacy.dockSide === 'bottom');
      if (f.docked) { f.dockSide = legacy.dockSide; f.dockSize = legacy.dockSize; }
      f.x = legacy.x; f.y = legacy.y;
    }
  }
  const srcDock = rawOk.dock && typeof rawOk.dock === 'object' ? rawOk.dock : {};
  for (const side of WS_DOCK_SIDES) {
    const sd = srcDock[side] && typeof srcDock[side] === 'object' ? srcDock[side] : {};
    const fallbackSize = side === 'right'
      ? (Number.isFinite(Number(dockCfg.dockRightSize)) ? Number(dockCfg.dockRightSize) : WS_WIDGET_DEFAULT.dockRightSize)
      : (Number.isFinite(Number(dockCfg.dockBottomSize)) ? Number(dockCfg.dockBottomSize) : WS_WIDGET_DEFAULT.dockBottomSize);
    base.dock[side].size = Math.round(clampNum(finiteOr(sd.size, fallbackSize), WS_WIDGET_DEFAULT.dockMin, 2400));
    const rawOrder = Array.isArray(sd.order) ? sd.order.filter((k, i, a) => keyList.indexOf(k) !== -1 && a.indexOf(k) === i) : [];
    // 실제 도킹 상태와 순서 배열을 일치시킨다(도킹된 위젯은 빠짐없이, 도킹 안 된 위젯은 제외).
    const dockedHere = keyList.filter((k) => base.widgets[k] && base.widgets[k].docked && base.widgets[k].dockSide === side);
    const order = rawOrder.filter((k) => dockedHere.indexOf(k) !== -1);
    for (const k of dockedHere) if (order.indexOf(k) === -1) order.push(k);
    // dockOrder 힌트가 있으면 그 순서를 우선 적용
    order.sort((a, b) => base.widgets[a].dockOrder - base.widgets[b].dockOrder);
    let tree = pruneDockTree(sd.tree, order);
    for (const k of order) if (!dockLeaves(tree).includes(k)) tree = insertDockTree(tree,k,null,side === 'right' ? 'bottom' : 'right');
    base.dock[side].tree = tree;
    base.dock[side].order = dockLeaves(tree);
    base.dock[side].order.forEach((k, i) => { base.widgets[k].dockOrder = i; });
    base.dock[side].collapsed = sd.collapsed === true; // r17: 전체 도킹 영역 접기 상태
  }
  // r16: 화면 고정 위젯 도입 — 이전(월드 좌표) 저장본은 위치만 기본 화면 좌표로 1회 이전한다(도킹·잠금·접기 상태는 유지)
  base.fixedVersion = 2;
  base.placed = rawOk.fixedVersion === 2 ? !!rawOk.placed : false;
  return base;
}

/** 현재 상태의 워크스페이스(정규화 보장). */
export function workspaceOf(state) {
  const ws = state && state.canvas && state.canvas.workspace;
  return normalizeWorkspace(ws);
}

/** r15: 홈 화면 워크스페이스(7개 위젯 · 캔버스와 독립 저장). */
export function homeWorkspaceOf(state) {
  const ws = state && state.settings && state.settings.homeWorkspace;
  return normalizeHomeWorkspace(ws);
}

export function widgetMinWidth(id, defaults) {
  const d = defaults && defaults[id];
  return d && d.minW != null ? d.minW : (WIDGET_MIN_W_OVERRIDE[id] || WS_WIDGET_DEFAULT.minW);
}
export function widgetMinHeight(id, defaults) {
  const d = defaults && defaults[id];
  return d && d.minH != null ? d.minH : WS_WIDGET_DEFAULT.minH;
}

export function widgetElementRect(widget, w, h) {
  return { x: widget.x, y: widget.y, w, h };
}

/* ------------------------------------------------------------------ */
/* 마그네틱 스냅 (월드 좌표 · threshold 는 화면 px / zoom)              */
/* ------------------------------------------------------------------ */

/**
 * 드래그 중인 사각형(rect)을 주변 요소(others)에 자석처럼 정렬한다.
 *  - 좌/우 모서리, 상/하 모서리, 가로·세로 중심선, 인접 간격(16px)
 *  - threshold(월드 px) 이내의 가장 가까운 후보 하나만 선택한다.
 * 반환: { dx, dy, vx: number[], hy: number[] } — 가이드 선은 월드 좌표.
 */
export function computeRectSnap(rect, others, opts) {
  const o = opts || {};
  const gap = o.gap != null ? o.gap : WS_WIDGET_DEFAULT.gap;
  const thr = o.threshold != null ? o.threshold : WS_WIDGET_DEFAULT.snapPx;
  const out = { dx: 0, dy: 0, vx: [], hy: [] };
  if (!rect || !Array.isArray(others) || !others.length) return out;
  const list = others.filter((r) => r && r.w > 0 && r.h > 0);
  if (!list.length) return out;

  let bestX = null;
  for (const r of list) {
    const targets = [r.x, r.x + r.w / 2, r.x + r.w];
    const cands = [];
    for (const t of targets) {
      cands.push({ left: t, guide: t }); // 내 왼쪽 모서리 = 기준선
      cands.push({ left: t - rect.w, guide: t }); // 내 오른쪽 모서리 = 기준선
      cands.push({ left: t - rect.w / 2, guide: t }); // 내 중심선 = 기준선
    }
    // 인접 간격 16px
    cands.push({ left: r.x + r.w + gap, guide: r.x + r.w });
    cands.push({ left: r.x - gap - rect.w, guide: r.x });
    for (const c of cands) {
      const d = c.left - rect.x;
      if (Math.abs(d) <= thr && (!bestX || Math.abs(d) < Math.abs(bestX.d))) bestX = { d, guides: [c.guide, c.left] };
    }
  }
  let bestY = null;
  for (const r of list) {
    const targets = [r.y, r.y + r.h / 2, r.y + r.h];
    const cands = [];
    for (const t of targets) {
      cands.push({ top: t, guide: t });
      cands.push({ top: t - rect.h, guide: t });
      cands.push({ top: t - rect.h / 2, guide: t });
    }
    cands.push({ top: r.y + r.h + gap, guide: r.y + r.h });
    cands.push({ top: r.y - gap - rect.h, guide: r.y });
    for (const c of cands) {
      const d = c.top - rect.y;
      if (Math.abs(d) <= thr && (!bestY || Math.abs(d) < Math.abs(bestY.d))) bestY = { d, guides: [c.guide, c.top] };
    }
  }
  if (bestX) {
    out.dx = bestX.d;
    const rectEdge = rect.x + bestX.d;
    out.vx = [bestX.guides[0], rectEdge];
  }
  if (bestY) {
    out.dy = bestY.d;
    const rectEdge = rect.y + bestY.d;
    out.hy = [bestY.guides[0], rectEdge];
  }
  return out;
}

/**
 * 리사이즈 스냅: 변(edge)을 끌 때 이웃 요소의 모서리·중심선·인접 간격과
 * 너비/높이가 같아지도록 맞춘다.
 *  kind: 'w' | 'e' (가로) · 's' · 'n'(세로)
 *  rect: { x, y, w, h } 리사이즈 중인 현재 사각형(조정 전)
 * 반환: { dx, dw, dy, dh, vx: number[], hy: number[] } — rect 에 더할 보정값
 */
export function computeResizeSnap(rect, edge, others, opts) {
  const o = opts || {};
  const gap = o.gap != null ? o.gap : WS_WIDGET_DEFAULT.gap;
  const thr = o.threshold != null ? o.threshold : WS_WIDGET_DEFAULT.snapPx;
  const out = { dx: 0, dw: 0, dy: 0, dh: 0, vx: [], hy: [] };
  if (!rect || !Array.isArray(others)) return out;
  const list = others.filter((r) => r && r.w > 0 && r.h > 0);
  if (!list.length) return out;

  if (edge === 'e' || edge === 'w') {
    const right = rect.x + rect.w;
    let best = null;
    if (edge === 'e') {
      for (const r of list) {
        const cands = [r.x, r.x + r.w / 2, r.x + r.w, r.x - gap, rect.x + r.w]; // 마지막: 이웃과 같은 너비
        cands[cands.length - 1] = rect.x + r.w;
        for (const cand of cands) {
          const d = cand - right;
          if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, guide: cand };
        }
      }
      if (best) { out.dw = best.d; out.vx = [best.guide, rect.x + rect.w + best.d]; }
    } else {
      const left = rect.x;
      for (const r of list) {
        const cands = [r.x, r.x + r.w / 2, r.x + r.w, r.x + r.w + gap, right - r.w];
        for (const cand of cands) {
          const d = left - cand; // 왼쪽 변을 cand 로 옮기는 dx
          if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, guide: cand };
        }
      }
      if (best) { out.dx = best.d; out.dw = -best.d; out.vx = [best.guide, rect.x + best.d]; }
    }
  }
  if (edge === 's' || edge === 'se') {
    const bottom = rect.y + rect.h;
    let best = null;
    for (const r of list) {
      const cands = [r.y, r.y + r.h / 2, r.y + r.h, r.y - gap, rect.y + r.h];
      for (const cand of cands) {
        const d = cand - bottom;
        if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, guide: cand };
      }
    }
    if (best) { out.dh = best.d; out.hy = [best.guide, rect.y + rect.h + best.d]; }
  }
  // r50: 위쪽 변(edge 'n') 리사이즈 스냅 — 이웃의 위/아래 모서리·중심선·16px 간격에 자석처럼 붙는다
  if (edge === 'n') {
    const top = rect.y;
    let best = null;
    for (const r of list) {
      const cands = [r.y, r.y + r.h / 2, r.y + r.h, r.y + r.h + gap, rect.y + rect.h - r.h];
      for (const cand of cands) {
        const d = cand - top;
        if (Math.abs(d) <= thr && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, guide: cand };
      }
    }
    if (best) { out.dy = best.d; out.dh = -best.d; out.hy = [best.guide, rect.y + best.d]; }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 자동 정렬 보조 — 잠금 해제된 자유 요소(위젯·독립 메모)를 최소 이동으로 충돌 회피 */
/* ------------------------------------------------------------------ */

function rectsOverlapGap(a, b, gap) {
  return a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;
}

/**
 * projectRects: 이미 배치된 고정/프로젝트 요소 사각형 [{x,y,w,h}]
 * items: [{ kind:'widget'|'sticky', id, x, y, w, h, locked }] — 현재 위치를 최대한 존중한다.
 * 반환: { widgets: {id:{x,y}}, stickies: {id:{x,y}} } — 실제로 움직인 요소만.
 */
export function arrangeFreeElements(projectRects, items, opts) {
  const o = opts || {};
  const gap = o.gap != null ? o.gap : WS_WIDGET_DEFAULT.gap;
  const placed = (projectRects || []).map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h }));
  const out = { widgets: {}, stickies: {} };
  for (const it of items || []) {
    if (!it || !(it.w > 0) || !(it.h > 0)) continue;
    const rect = { x: it.x, y: it.y, w: it.w, h: it.h };
    if (it.locked) {
      placed.push(rect);
      continue;
    }
    let moved = false;
    for (let guard = 0; guard < 120; guard += 1) {
      const hits = placed.filter((p) => rectsOverlapGap(rect, p, gap));
      if (!hits.length) break;
      // 가장 가까운 아래쪽 배치: 충돌한 요소들의 최대 하단 + gap 으로 내린다
      let low = 0;
      for (const p of hits) low = Math.max(low, p.y + p.h + gap - rect.y);
      if (low <= 0) low = 1;
      rect.y += Math.ceil(low);
      moved = true;
    }
    placed.push(rect);
    if (moved || rect.x !== it.x || rect.y !== it.y) {
      const bucket = it.kind === 'widget' ? out.widgets : out.stickies;
      bucket[it.id] = { x: Math.round(rect.x), y: Math.round(rect.y) };
    }
  }
  return out;
}

/** 도킹 순서 배열에서 드롭 위치(px)에 해당하는 삽입 인덱스 */
export function dockInsertIndex(order, rectsByKey, pos, axis) {
  const list = Array.isArray(order) ? order : [];
  let idx = list.length;
  for (let i = 0; i < list.length; i += 1) {
    const r = rectsByKey && rectsByKey[list[i]];
    if (!r) continue;
    const mid = axis === 'y' ? (r.y ?? r.top) + (r.h ?? r.height) / 2 : (r.x ?? r.left) + (r.w ?? r.width) / 2;
    if (pos < mid) { idx = i; break; }
  }
  return idx;
}

/** 기본 위젯 가로 배치 좌표(프로젝트 영역 아래). */
export function defaultWidgetCoords(projectBottomY) {
  const y = Number.isFinite(projectBottomY) ? Math.round(projectBottomY + 56) : 72;
  const coords = {};
  WS_WIDGET_KEYS.forEach((k, i) => {
    coords[k] = { x: 72 + i * (WS_WIDGET_DEFAULT.w + WS_WIDGET_DEFAULT.gap), y };
  });
  return coords;
}

/** Adjacent split docking without tabs/groups. Leaves are the original widget IDs. */
export function dockLeaves(tree) {
  return typeof tree === 'string' ? [tree] : tree ? [...dockLeaves(tree.a), ...dockLeaves(tree.b)] : [];
}
export function pruneDockTree(tree, allowed) {
  const seen = new Set();
  function visit(t, depth = 0) {
    if (typeof t === 'string') {
      if (!allowed.includes(t) || seen.has(t)) return null;
      seen.add(t); return t;
    }
    if (!t || depth > 6) return null;
    const a = visit(t.a, depth+1), b = visit(t.b, depth+1);
    if (!a || !b) return a || b;
    return {axis:t.axis==='x'?'x':'y', ratio:clampNum(finiteOr(t.ratio,.5),.15,.85), a,b};
  }
  return visit(tree);
}
export function insertDockTree(tree, key, anchor, edge) {
  if (!tree) return key;
  const axis = edge === 'left' || edge === 'right' ? 'x' : 'y';
  const before = edge === 'left' || edge === 'top';
  const split = old => ({axis,ratio:.5,a:before?key:old,b:before?old:key});
  if (!anchor || !dockLeaves(tree).includes(anchor)) return split(tree);
  function visit(t) {
    if (typeof t === 'string') return t===anchor ? split(t) : t;
    return {...t,a:visit(t.a),b:visit(t.b)};
  }
  return visit(tree);
}
export function resizeDockTree(tree,path,ratio) {
  if (!tree || typeof tree==='string') return tree;
  if (!path) return {...tree,ratio:clampNum(ratio,.15,.85),manual:true};
  const k=path[0];
  return {...tree,[k]:resizeDockTree(tree[k],path.slice(1),ratio)};
}
export function dockPanelEdge(r,x,y) {
  const dx=(x-r.left)/Math.max(1,r.width),dy=(y-r.top)/Math.max(1,r.height);
  const edges=[['left',dx],['right',1-dx],['top',dy],['bottom',1-dy]];
  return edges.sort((a,b)=>a[1]-b[1])[0][0];
}
