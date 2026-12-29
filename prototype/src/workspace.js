/*
 * PPLAN (피플랜) — PC 캔버스 커스텀 워크스페이스 순수 로직
 *  - 오늘·예정·미정 독립 작업 위젯의 기본값·정규화·마그네틱 스냅·자동 정렬 보조·도킹 순서
 *  - DOM·IndexedDB 의존 없음 (store.js·canvas.js·검증 테스트 공용)
 */

export const WS_WIDGET_KEYS = ['today', 'scheduled', 'unscheduled'];
/** r15: 캔버스에 추가로 표시할 수 있는 홈 위젯(캘린더·타이머·스톱워치) — 명시적으로 추가된 것만 캔버스 워크스페이스에 존재한다. */
export const WS_EXTRA_WIDGET_KEYS = ['calendar', 'timer', 'stopwatch'];
/** r15: 홈 화면의 7개 자유 위젯(고정 영역 제외) */
export const HOME_WIDGET_KEYS = ['today', 'scheduled', 'unscheduled', 'projects', 'calendar', 'timer', 'stopwatch'];
export const WS_WIDGET_TITLE = {
  today: '오늘',
  scheduled: '예정',
  unscheduled: '미정',
  projects: '진행 중 프로젝트',
  calendar: '캘린더',
  timer: '포커스 타이머',
  stopwatch: '스톱워치',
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

/** r15 홈 위젯 기본 크기(최소 크기 포함) — 홈 전용 레이아웃이며 캔버스 기본값과 독립적이다. */
export const HOME_WIDGET_DEFAULT = {
  today: { w: 368, h: 260, minW: 260, minH: 120 },
  scheduled: { w: 368, h: 260, minW: 260, minH: 120 },
  unscheduled: { w: 368, h: 200, minW: 260, minH: 110 },
  projects: { w: 752, h: 180, minW: 300, minH: 110 },
  calendar: { w: 360, h: 340, minW: 280, minH: 220 },
  timer: { w: 300, h: 190, minW: 220, minH: 140 },
  stopwatch: { w: 300, h: 190, minW: 220, minH: 140 },
  gap: 16,
  snapPx: 10,
  dockZone: 72,
  dockRightSize: 320,
  dockBottomSize: 240,
  dockPanelMin: 96,
  dockMin: 200,
};

export const WS_DOCK_SIDES = ['right', 'bottom'];

function finiteOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/** 위젯 하나의 기본 상태. 최초 가로 배치(72/388/704)는 canvas.js 가 프로젝트 영역 아래에 맞춰 계산한다. */
export function defaultWidget(id, opts) {
  const o = opts || {};
  const keys = Array.isArray(o.keys) ? o.keys : WS_WIDGET_KEYS;
  const defs = o.defaults || null;
  const d = defs && defs[id] ? defs[id] : null;
  const cfg = o.defaults || WS_WIDGET_DEFAULT;
  const gap = Number.isFinite(Number(cfg.gap)) ? Number(cfg.gap) : WS_WIDGET_DEFAULT.gap;
  const idx = Math.max(0, keys.indexOf(id));
  const w = d ? d.w : WS_WIDGET_DEFAULT.w;
  const h = d && d.h != null ? d.h : 300;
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
      right: { size: Number.isFinite(Number(dockCfg.dockRightSize)) ? Number(dockCfg.dockRightSize) : WS_WIDGET_DEFAULT.dockRightSize, order: [], tree: null },
      bottom: { size: Number.isFinite(Number(dockCfg.dockBottomSize)) ? Number(dockCfg.dockBottomSize) : WS_WIDGET_DEFAULT.dockBottomSize, order: [], tree: null },
    },
    placed: false,
  };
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
    const minW = keyDef && keyDef.minW != null ? keyDef.minW : WS_WIDGET_DEFAULT.minW;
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
    if (!d.present) { d.docked = false; d.dockSide = null; }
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
  }
  base.placed = !!rawOk.placed;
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
  return normalizeWorkspace(ws, { keys: HOME_WIDGET_KEYS, defaults: HOME_WIDGET_DEFAULT });
}

export function widgetMinWidth(id, defaults) {
  const d = defaults && defaults[id];
  return d && d.minW != null ? d.minW : WS_WIDGET_DEFAULT.minW;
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
  if (!path) return {...tree,ratio:clampNum(ratio,.15,.85)};
  const k=path[0];
  return {...tree,[k]:resizeDockTree(tree[k],path.slice(1),ratio)};
}
export function dockPanelEdge(r,x,y) {
  const dx=(x-r.left)/Math.max(1,r.width),dy=(y-r.top)/Math.max(1,r.height);
  const edges=[['left',dx],['right',1-dx],['top',dy],['bottom',1-dy]];
  return edges.sort((a,b)=>a[1]-b[1])[0][0];
}
