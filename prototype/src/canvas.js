/*
 * PPLAN (피플랜) — 무한 캔버스 (노드·연결선·그룹·미니맵·줌/팬)
 * (Life OS v3.0 프로토타입 계승)
 * 의존성 없음: DOM + SVG 로 직접 구현. store 를 유일한 상태 원천으로 사용.
 */

import {
  EDGE_TYPES,
  STATUS_LABEL,
  CATEGORY_LABEL,
  getChildrenIds,
  getParentIds,
  getProgress,
  diffDays,
  toDateStr,
  computePinchView,
  computeBranchNodePosition,
  findOpenNodePosition,
  pcFilterItems,
} from './store.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ZOOM_MIN = 0.02;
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

export function createCanvasController({ store, root, ui }) {
  const viewport = root.querySelector('#canvas-viewport');
  const world = root.querySelector('#canvas-world');
  const edgeLayer = root.querySelector('#edge-layer');
  const groupLayer = root.querySelector('#group-layer');
  const nodeLayer = root.querySelector('#node-layer');
  const tempLayer = root.querySelector('#temp-layer');
  const edgeMenu = root.querySelector('#edge-menu');
  const minimapWrap = root.querySelector('#minimap');
  const minimapCanvas = root.querySelector('#minimap-canvas');
  const emptyHint = root.querySelector('#canvas-empty');
  const connectGuide = root.querySelector('#connect-guide');
  const connectCancelBtn = root.querySelector('#connect-cancel');
  const connectGuideText = root.querySelector('#connect-guide-text');

  const sizes = new Map(); // nodeId -> {w,h}
  const selection = { nodes: new Set(), edges: new Set() };
  let editing = null; // {nodeId, kind:'title'|'subtask'}
  let drag = null; // {kind:'nodes'|'pan'|'connect', pointerId, ...}
  let connecting = null;
  let edgeMenuEdgeId = null;
  let subDrag = null; // 하위 작업 행 드래그(순서 변경 · 다른 노드로 이동)
  let pinch = null; // 두 손가락 핀치 줌 + 팬
  let ignoreUntilPointersClear = false; // 핀치가 끝난 뒤 남은 손가락으로 노드가 튀지 않게
  let suppressEditBlur = false; // Enter 체인 중 DOM 교체로 인한 blur 중복 처리 방지
  let lastEmptyTap = { t: 0, x: 0, y: 0 }; // 터치 두 번 탭 → 빈 캔버스에 새 노드
  let lastTouchCreateAt = 0; // 터치 두 번 탭으로 만든 직후의 dblclick 중복 생성 방지
  const pointers = new Map(); // pointerId -> {x, y, type} (활성 포인터 추적)
  const spaceHeld = { value: false };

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
    const zoomLabel = root.querySelector('#zoom-label');
    if (zoomLabel) zoomLabel.textContent = Math.round(v.zoom * 100) + '%';
    const grid = root.querySelector('#canvas-viewport');
    if (grid) {
      const minor = 24 * v.zoom;
      grid.style.backgroundSize = `${minor}px ${minor}px, ${minor * 5}px ${minor * 5}px`;
      grid.style.backgroundPosition = `${v.panX}px ${v.panY}px, ${v.panX}px ${v.panY}px`;
    }
  }

  function getDelta(nodeId) {
    if (drag && drag.kind === 'nodes' && drag.deltas && drag.deltas.has(nodeId)) return drag.deltas.get(nodeId);
    return { dx: 0, dy: 0 };
  }

  function getNodeRect(nodeId) {
    const n = state().canvas.nodes[nodeId];
    if (!n) return null;
    const d = getDelta(nodeId);
    const sz = sizes.get(nodeId) || { w: 300, h: 130 };
    return { x: n.x + d.dx, y: n.y + d.dy, w: sz.w, h: sz.h };
  }

  function isHiddenByGroup(node) {
    if(!node)return true;
    const st=state(), item=st.items[node.itemId];
    if(!item || ['archived','cancelled'].includes(item.status))return true;
    if(st.settings.pcShowDone===false && item.status==='done')return true;
    const visited=new Set(); let parents=getParentIds(st,node.itemId).slice();
    while(parents.length){const pid=parents.shift();if(visited.has(pid))continue;visited.add(pid);const p=Object.values(st.canvas.nodes).find(n=>n.itemId===pid);if(p?.collapsed)return true;parents.push(...getParentIds(st,pid));}
    const filter=pcFilterItems(st,store.today());
    if(filter!==null){
      let keep=filter.some(i=>i.id===node.itemId || visited.has(i.id));
      if(!keep)for(const it of filter){let todo=getParentIds(st,it.id).slice(), checked=new Set();while(todo.length){const id=todo.shift();if(id===node.itemId){keep=true;break;}if(checked.has(id))continue;checked.add(id);todo.push(...getParentIds(st,id));}if(keep)break;}
      if(!keep)return true;
    }
    if (!node.groupId) return false;
    const g = st.canvas.groups.find((x) => x.id === node.groupId);
    return !!(g && g.collapsed);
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
    return `<span class="${cls}" title="마감일">${dd < 0 ? 'D+'+(-dd) : dd === 0 ? 'D-day' : 'D-'+dd} · ${fmtShortDate(due)}</span>`;
  }

  function renderNodes() {
    const s = state();
    const today = store.today();
    nodeLayer.innerHTML = '';

    const nodes = Object.values(s.canvas.nodes).sort((a, b) => (a.itemId === b.itemId ? 0 : 0));
    for (const node of nodes) {
      const item = s.items[node.itemId];
      if (!item) continue; // 데이터가 사라진 노드는 그리지 않음 (원칙상 삭제 시 함께 정리됨)
      const hidden = isHiddenByGroup(node);
      const progress = getProgress(s, item.id);
      const children = getChildrenIds(s, item.id);
      const parents = getParentIds(s, item.id);
      const selected = selection.nodes.has(node.id);
      const isLeaf = children.length === 0;

      const nodeEl = el('div', 'node', {
        'data-node-id': node.id,
        'data-item-id': item.id,
        tabindex: '0',
        role: 'group',
        'aria-label': `${item.title} 노드`,
      });
      nodeEl.style.left = node.x + 'px';
      nodeEl.style.top = node.y + 'px';
      if (hidden) nodeEl.style.display = 'none';
      if(children.length){nodeEl.classList.add('project-node');const rootColor=['#73cba0','#b39be6','#79a9d8','#d2ab72'];let hash=0;for(const ch of item.id)hash=(hash+ch.charCodeAt(0))%4;nodeEl.style.setProperty('--project-accent',item.color||rootColor[hash]);}
      if(item.status==='progress')nodeEl.classList.add('is-progress');
      if(item.status==='hold')nodeEl.classList.add('is-hold');
      if (selected) nodeEl.classList.add('selected');
      if (node.locked) nodeEl.classList.add('locked');
      if (node.collapsed) nodeEl.classList.add('collapsed');
      if (item.status === 'done') nodeEl.classList.add('is-done');
      if (item.status === 'optional') nodeEl.classList.add('is-optional');
      if (item.status === 'archived') nodeEl.classList.add('is-archived');
      if (item.status === 'cancelled') nodeEl.classList.add('is-cancelled');
      if (item.type === 'note') nodeEl.classList.add('type-note');
      if (item.type === 'event') nodeEl.classList.add('type-event');
      if (item.important) nodeEl.classList.add('is-important');

      // ---- header ----
      const head = el('div', 'node-head');
      const checkBtn = el('button', 'node-check', { type: 'button', 'aria-label': item.status === 'done' ? '완료 취소' : '완료 처리' });
      checkBtn.textContent = item.status === 'done' ? '✓' : '';
      checkBtn.dataset.action = 'check';
      if(item.type==='note')checkBtn.hidden=true;
      head.appendChild(checkBtn);

      const titleWrap = el('div', 'node-title-wrap');
      if (item.important) {
        const star = el('span', 'node-star', { title: '중요' });
        star.textContent = '★';
        titleWrap.appendChild(star);
      }
      if (editing && editing.nodeId === node.id && editing.kind === 'title') {
        const inp = el('input', 'node-title-input', { type: 'text', value: item.title });
        inp.dataset.edit = 'title';
        titleWrap.appendChild(inp);
      } else {
        const h3 = el('button', 'node-title', { type:'button','data-action': 'title', title: '제목 클릭: 완료 / 상세 아이콘: 편집' });
        h3.textContent = item.title;
        titleWrap.appendChild(h3);
      }
      head.appendChild(titleWrap);

      if (progress && progress.hasChildren) {
        const prog = el('span', 'node-progress');
        prog.textContent = progress.total === 0 ? '제외' : `${progress.done}/${progress.total}`;
        prog.title = progress.total === 0 ? '모든 하위 작업이 선택/보관/취소 상태' : `말단 작업 기준 ${progress.pct}%`;
        head.appendChild(prog);
      }

      const editBtn = el('button', 'node-icon', { type: 'button', title: '속성 편집 (카테고리·상태·날짜)', 'aria-label': '속성 편집', 'data-action': 'edit' });
      editBtn.textContent = '✎';
      head.appendChild(editBtn);

      const lockBtn = el('button', 'node-icon', { type: 'button', title: node.locked ? '위치 고정 해제' : '위치 고정', 'aria-label': '위치 고정', 'data-action': 'lock' });
      lockBtn.textContent = node.locked ? '🔒' : '🔓';
      head.appendChild(lockBtn);

      if (children.length > 0 || item.type === 'note') {
        const colBtn = el('button', 'node-icon', { type: 'button', title: node.collapsed ? '펼치기' : '접기', 'aria-label': '접기/펼치기', 'data-action': 'collapse' });
        colBtn.textContent = node.collapsed ? '▸' : '▾';
        head.appendChild(colBtn);
      }
      nodeEl.appendChild(head);

      // ---- progress bar ----
      if (progress && progress.hasChildren) {
        const bar = el('div', 'node-bar');
        const fill = el('i');
        fill.style.width = (progress.pct == null ? 0 : progress.pct) + '%';
        bar.appendChild(fill);
        nodeEl.appendChild(bar);
      }

      // ---- body (collapsed hides) ----
      if (!node.collapsed) {
        const body = el('div', 'node-body');
        // P1: 카테고리 배지 (8종 카테고리 라벨을 컴팩트하게 노드 본문에 표시)
        const catLabel = CATEGORY_LABEL[item.category] || '';
        if (catLabel) {
          const catWrap = el('div', 'node-cat-row');
          const catBadge = el('span', 'node-cat', { title: `카테고리: ${catLabel}`, 'data-category': item.category });
          catBadge.textContent = catLabel;
          catWrap.appendChild(catBadge);
          body.appendChild(catWrap);
        }
        if (item.type === 'note') {
          if (item.memo) {
            const memo = el('div', 'node-memo');
            memo.textContent = item.memo;
            body.appendChild(memo);
          }
          const conv = el('button', 'node-convert', { type: 'button', 'data-action': 'convert' });
          conv.textContent = '↗ 할 일로 전환';
          body.appendChild(conv);
        } else if (children.length > 0) {
          const list = el('ul', 'node-subs');
          for (const cid of children) {
            const child = s.items[cid];
            if (!child) continue;
            const onCanvas = !!nodeIdOfItem(cid);
            if(onCanvas) continue;
            const li = el('li', 'node-sub' + (child.status === 'done' ? ' done' : '') + (child.status === 'optional' ? ' optional' : ''));
            li.dataset.itemId = cid;
            // P3: 왼쪽 드래그 핸들 — 포인터 이벤트 기반(마우스·터치 모두)으로 순서 변경 · 다른 노드로 이동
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
            const span = el('button', 'sub-title', {type:'button','data-action':'sub-check','data-item-id':cid});
            span.textContent = child.title;
            li.appendChild(span);
            if (child.dueAt) {
              const chip = el('span', 'sub-chip');
              chip.textContent = fmtShortDate(child.dueAt);
              li.appendChild(chip);
            }
            // P3: 분기 버튼 — 클릭/탭하면 이 하위 작업을 이미 연결된(parent_child) 독립 자식 노드로 펼친다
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
          if(list.childElementCount) body.appendChild(list);
        } else if (item.type !== 'event') {
          // leaf: 날짜 칩
          const chips = dateChips(item, today);
          if (chips) {
            const wrap = el('div', 'node-chips');
            wrap.innerHTML = chips;
            body.appendChild(wrap);
          }
        } else {
          const chips = dateChips(item, today);
          if (chips) {
            const wrap = el('div', 'node-chips');
            wrap.innerHTML = chips;
            body.appendChild(wrap);
          }
        }

        // 하위 작업 추가 (메모 제외)
        if (item.type !== 'note') {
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

      // port (out) — drag to connect
      if (!node.collapsed) {
        const port = el('div', 'node-port port-out', { title: '드래그해서 다른 노드·빈 공간에 연결', 'aria-hidden': 'true' });
        nodeEl.appendChild(port);
        const portIn = el('div', 'node-port port-in', { 'aria-hidden': 'true' });
        nodeEl.appendChild(portIn);
      }

      if (parents.length > 1) {
        const badge = el('span', 'node-badge');
        badge.title = '상위 항목이 여러 개(다중 상위)';
        badge.textContent = `상위 ${parents.length}`;
        nodeEl.appendChild(badge);
      }

      nodeLayer.appendChild(nodeEl);
      sizes.set(node.id, { w: nodeEl.offsetWidth || 300, h: nodeEl.offsetHeight || 130 });
    }

    // 연결 중 렌더가 다시 일어나도 시작 노드 하이라이트 유지
    if (connecting) {
      const srcEl = nodeLayer.querySelector(`.node[data-node-id="${connecting.fromNodeId}"]`);
      if (srcEl) srcEl.classList.add('connect-source');
    }

    updateEmptyHint();
    updateToolbarState();
    if (editing) focusEditor();
  }

  function updateEmptyHint() {
    if (!emptyHint) return;
    const empty = Object.keys(state().canvas.nodes).length === 0;
    emptyHint.hidden = !empty;
  }

  /* ------------------------------ edge render ----------------------------- */

  function edgePath(a, b, obstacles) {
    let start, end, out, into;
    if (b.x >= a.x + a.w + 16) {
      start = { x: a.x + a.w, y: a.y + a.h / 2 }; end = { x: b.x, y: b.y + b.h / 2 };
      out = { x: 24, y: 0 }; into = { x: -24, y: 0 };
    } else if (a.x >= b.x + b.w + 16) {
      start = { x: a.x, y: a.y + a.h / 2 }; end = { x: b.x + b.w, y: b.y + b.h / 2 };
      out = { x: -24, y: 0 }; into = { x: 24, y: 0 };
    } else if (b.y >= a.y + a.h) {
      start = { x: a.x + a.w / 2, y: a.y + a.h }; end = { x: b.x + b.w / 2, y: b.y };
      out = { x: 0, y: 24 }; into = { x: 0, y: -24 };
    } else {
      start = { x: a.x + a.w / 2, y: a.y }; end = { x: b.x + b.w / 2, y: b.y + b.h };
      out = { x: 0, y: -24 }; into = { x: 0, y: 24 };
    }
    const s = { x: start.x + out.x, y: start.y + out.y };
    const t = { x: end.x + into.x, y: end.y + into.y };
    // 16px clearance (candidate lines run 24px off each card edge): keeps routes from
    // brushing card borders/ports when two cards leave only a narrow gap between them.
    const CLEAR = 16;
    const clear = (p, q) => !obstacles.some((r) => {
      const left = r.x - CLEAR, right = r.x + r.w + CLEAR, top = r.y - CLEAR, bottom = r.y + r.h + CLEAR;
      if (p.x === q.x) return p.x > left && p.x < right && Math.max(p.y, q.y) > top && Math.min(p.y, q.y) < bottom;
      if (p.y === q.y) return p.y > top && p.y < bottom && Math.max(p.x, q.x) > left && Math.min(p.x, q.x) < right;
      return true;
    });
    const good = (points) => points.every((p, i) => !i || clear(points[i - 1], p));
    const candidates = [];
    if (s.x === t.x || s.y === t.y) candidates.push([s, t]);
    candidates.push([s, { x: t.x, y: s.y }, t], [s, { x: s.x, y: t.y }, t]);
    for (const r of obstacles) {
      for (const x of [r.x - 24, r.x + r.w + 24]) candidates.push([s, { x, y: s.y }, { x, y: t.y }, t]);
      for (const y of [r.y - 24, r.y + r.h + 24]) candidates.push([s, { x: s.x, y }, { x: t.x, y }, t]);
    }
    let path = candidates.filter(good).sort((u, v) => length(u) - length(v))[0];
    if (!path) path = routeAroundObstacles(s, t, obstacles, clear);
    if (!path) {
      // Last resort (e.g. cards overlap so tightly no lane exists): pick the dogleg that crosses fewer cards.
      const fallback = [[s, { x: t.x, y: s.y }, t], [s, { x: s.x, y: t.y }, t]];
      const hits = (pts) => pts.slice(1).reduce((sum, p, i) => sum + (clear(pts[i], p) ? 0 : 1), 0);
      path = fallback.sort((u, v) => hits(u) - hits(v) || length(u) - length(v))[0];
    }
    const points = [start, ...path, end];
    return { d: points.map((p, i) => `${i ? 'L' : 'M'} ${Math.round(p.x)} ${Math.round(p.y)}`).join(' ') };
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
        const nid = key(nx, ny), cost = cur.cost + Math.abs(nx - cur.x) + Math.abs(ny - cur.y);
        if (cost >= (best.get(nid) ?? Infinity)) continue;
        best.set(nid, cost); prev.set(nid, { id, point: { x: cur.x, y: cur.y } }); open.push({ x: nx, y: ny, cost });
      }
    }
    return null;
  }

  function renderEdges() {
    const s = state();
    edgeLayer.innerHTML = '';
    const rects = Object.values(s.canvas.nodes).filter((n) => !isHiddenByGroup(n)).map((n) => ({ id: n.id, ...getNodeRect(n.id) }));
    const defs=svgEl('defs'), marker=svgEl('marker',{id:'pplan-arrow',viewBox:'0 0 8 8',refX:'7',refY:'4',markerWidth:'7',markerHeight:'7',orient:'auto-start-reverse'});marker.appendChild(svgEl('path',{d:'M0 0 L8 4 L0 8 Z',fill:'#b39be6'}));defs.appendChild(marker);edgeLayer.appendChild(defs);

    for (const e of s.edges) {
      const fromNode = nodeIdOfItem(e.from);
      const toNode = nodeIdOfItem(e.to);
      if (!fromNode || !toNode) continue; // 캔버스에 없으면 연결선도 표시하지 않음(데이터 엣지는 유지)
      const fromN = s.canvas.nodes[fromNode];
      const toN = s.canvas.nodes[toNode];
      if (isHiddenByGroup(fromN) || isHiddenByGroup(toN)) continue;
      const a = getNodeRect(fromNode);
      const b = getNodeRect(toNode);
      if (!a || !b) continue;
      const geo = edgePath(a, b, rects.filter((r) => r.id !== fromNode && r.id !== toNode));
      const g = svgEl('g', { class: `edge edge-${e.type}` + (selection.edges.has(e.id) ? ' selected' : ''), 'data-edge-id': e.id, 'data-type': e.type });
      const hit = svgEl('path', { d: geo.d, class: 'edge-hit' });
      const line = svgEl('path', { d: geo.d, class: 'edge-line', ...(e.type==='sequence'?{'marker-end':'url(#pplan-arrow)'}:{}) });
      g.appendChild(hit);
      g.appendChild(line);
      edgeLayer.appendChild(g);
    }
  }

  function renderTempEdge() {
    tempLayer.innerHTML = '';
    if (connecting) {
      const d = `M ${connecting.x1} ${connecting.y1} C ${connecting.x1 + 90} ${connecting.y1}, ${connecting.x2 - 90} ${connecting.y2}, ${connecting.x2} ${connecting.y2}`;
      const p = svgEl('path', { d, class: `temp-edge type-${connecting.type}` });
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
    const show = state().canvas.showMinimap !== false;
    minimapWrap.hidden = !show;
    if (!show || !minimapCanvas) return;
    const ctx = minimapCanvas.getContext('2d');
    const W = minimapCanvas.width;
    const H = minimapCanvas.height;
    ctx.clearRect(0, 0, W, H);
    const s = state();
    const rects = [];
    for (const n of Object.values(s.canvas.nodes)) {
      if (isHiddenByGroup(n)) continue;
      const r = getNodeRect(n.id);
      if (r) rects.push({ r, n });
    }
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const v = currentView();
    const viewRect = { x: -v.panX / v.zoom, y: -v.panY / v.zoom, w: vw / v.zoom, h: vh / v.zoom };
    const all = rects.map((x) => x.r).concat([viewRect]);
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

    for (const { r, n } of rects) {
      const item = s.items[n.itemId];
      ctx.fillStyle = selection.nodes.has(n.id)
        ? '#B4A9FF'
        : item && item.status === 'done'
        ? '#34D399'
        : item && item.type === 'note'
        ? '#6E7BA8'
        : '#8B7CF6';
      ctx.globalAlpha = 0.9;
      ctx.fillRect(r.x * scale + ox, r.y * scale + oy, Math.max(2, r.w * scale), Math.max(2, r.h * scale));
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#ECEDF1';
    ctx.lineWidth = 1;
    ctx.strokeRect(viewRect.x * scale + ox, viewRect.y * scale + oy, viewRect.w * scale, viewRect.h * scale);
  }

  /* --------------------------- toolbar / selection ------------------------ */

  function updateToolbarState() {
    const hasNodes = selection.nodes.size > 0;
    const hasEdges = selection.edges.size > 0;
    root.querySelectorAll('[data-sel-action]').forEach((b) => {
      const act = b.dataset.selAction;
      if (act === 'group') b.disabled = selection.nodes.size < 2;
      else if (act === 'delete-data' || act === 'remove-node' || act === 'lock' || act === 'collapse') b.disabled = !hasNodes;
      else if (act === 'delete-edge') b.disabled = !hasEdges;
      else b.disabled = false;
    });
    const selInfo = root.querySelector('#selection-info');
    if (selInfo) {
      selInfo.textContent = hasNodes ? `노드 ${selection.nodes.size}개 선택` : hasEdges ? `연결 ${selection.edges.size}개 선택` : '';
    }
    // P2: 선택했을 때만 선택 도구 필을 표시한다(평소 캔버스는 비워 둔다)
    const selBar = root.querySelector('#selection-bar');
    if (selBar) selBar.hidden = !(hasNodes || hasEdges);
    const undoBtn = root.querySelector('#btn-undo');
    const redoBtn = root.querySelector('#btn-redo');
    if (undoBtn) undoBtn.disabled = !store.canUndo();
    if (redoBtn) redoBtn.disabled = !store.canRedo();
  }

  function updateSelectionClasses() {
    nodeLayer.querySelectorAll('.node').forEach((n) => {
      n.classList.toggle('selected', selection.nodes.has(n.dataset.nodeId));
    });
    edgeLayer.querySelectorAll('.edge').forEach((e) => {
      e.classList.toggle('selected', selection.edges.has(e.dataset.edgeId));
    });
    updateToolbarState();
  }

  function clearSelection() {
    selection.nodes.clear();
    selection.edges.clear();
    hideEdgeMenu();
    updateSelectionClasses();
    renderEdges();
    renderMinimap();
  }

  function selectNode(nodeId, additive) {
    if (!additive) {
      selection.nodes.clear();
      selection.edges.clear();
    }
    if (additive && selection.nodes.has(nodeId)) selection.nodes.delete(nodeId);
    else selection.nodes.add(nodeId);
    hideEdgeMenu();
    updateSelectionClasses();
    renderMinimap();
  }

  function selectEdge(edgeId, anchor) {
    selection.nodes.clear();
    selection.edges.clear();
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
      <div class="edge-menu-hint">상위·하위만 진행률에 반영됩니다.</div>`;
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

  /* ------------------------------ full render ----------------------------- */

  function render() {
    const s = state();
    // 존재하지 않는 아이템을 가리키는 노드 정리(방어)
    applyViewTransform();
    renderGroups();
    renderNodes();
    renderEdges();
    renderMinimap();
    const ct = root.querySelector('#connect-type');
    if (ct && ct.value !== s.canvas.connectType) ct.value = s.canvas.connectType;
    const toggleMap = root.querySelector('#btn-minimap');
    if (toggleMap) toggleMap.classList.toggle('active', s.canvas.showMinimap !== false);
    if (editing) focusEditor();
  }

  function focusEditor() {
    const sel = editing && editing.kind === 'title' ? '.node-title-input' : '.node-sub-input';
    const inp = nodeLayer.querySelector(sel);
    if (inp) {
      inp.focus();
      if (editing.kind === 'title') inp.select();
    }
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

  function startNodeDrag(e, nodeEl) {
    const nodeId = nodeEl.dataset.nodeId;
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    const ids = selection.nodes.has(nodeId) ? Array.from(selection.nodes) : [nodeId];
    const starts = new Map();
    for (const id of ids) {
      const n = state().canvas.nodes[id];
      if (!n) continue;
      starts.set(id, { x: n.x, y: n.y, locked: !!n.locked });
    }
    drag = {
      kind: 'nodes',
      pointerId: e.pointerId,
      pointerType: pointerTypeOf(e),
      startX: e.clientX,
      startY: e.clientY,
      starts,
      deltas: new Map(),
      moved: false,
      primary: nodeId,
    };
  }

  function revertNodeDragVisual(d) {
    if (!d || d.kind !== 'nodes') return;
    nodeLayer.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging'));
    for (const [id, st] of d.starts) {
      const nodeEl = nodeLayer.querySelector(`.node[data-node-id="${id}"]`);
      if (nodeEl) {
        nodeEl.style.left = st.x + 'px';
        nodeEl.style.top = st.y + 'px';
      }
    }
    d.deltas.clear();
  }

  /* ------------------------ pinch zoom + two-finger pan ------------------- */

  function pointerPair() {
    const arr = Array.from(pointers.entries());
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

  function cancelSingleGestureForPinch() {
    if (subDrag) cancelSubtaskDrag();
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
      }
      viewport.classList.remove('panning', 'connecting');
    }
    if (connecting) cancelConnect(null);
  }

  function onPointerDown(e) {
    if (e.button === 2) return;
    const ptype = pointerTypeOf(e);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, type: ptype });
    // 두 번째 손가락 → 핀치 줌 + 두 손가락 팬 (진행 중이던 단일 포인터 제스처는 정리)
    if (pointers.size === 2) {
      e.preventDefault();
      cancelSingleGestureForPinch();
      ignoreUntilPointersClear = false;
      startPinch();
      return;
    }
    if (pointers.size > 2 || pinch) return;

    const target = e.target;

    // P3: 하위 작업 행 드래그 핸들 → 같은 노드 안 순서 변경 / 다른 노드로 이동
    if (target.closest('.sub-drag-handle')) {
      e.preventDefault();
      e.stopPropagation();
      startSubtaskDrag(e, target.closest('.sub-drag-handle'));
      return;
    }

    // 툴바/오버레이 등은 canvas 밖
    if (target.closest('.port-out')) {
      e.preventDefault();
      e.stopPropagation();
      beginConnect(e, target.closest('.node').dataset.nodeId);
      return;
    }
    if (target.closest('#edge-menu')) return;
    if (target.closest('.zoom-controls, .minimap, .canvas-legend, .canvas-empty, .connect-guide')) return;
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
    if (isInteractive(target)) return; // 버튼 클릭은 click 핸들러에서 처리

    // 제목 더블클릭 → 편집


    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      e.stopPropagation();
      selectNode(nodeId, true);
      return;
    }
    e.stopPropagation();
    if (!selection.nodes.has(nodeId)) selectNode(nodeId, false);
    else {
      selection.edges.clear();
      hideEdgeMenu();
      updateSelectionClasses();
    }
    startNodeDrag(e, nodeEl);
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

  function beginConnect(e, nodeId) {
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    const r = nodeElRect(nodeId);
    const type = state().canvas.connectType || 'related';
    connecting = {
      fromNodeId: nodeId,
      fromItemId: node.itemId,
      type,
      x1: r.x + r.w,
      y1: r.y + Math.min(34, r.h / 2),
      x2: r.x + r.w,
      y2: r.y + Math.min(34, r.h / 2),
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
        connectGuideText.textContent = `연결 중 · ${EDGE_TYPES[type] || type} — 대상 노드 위에 놓아 연결하세요. Esc · 취소 버튼 · 시작 노드 재클릭으로 취소`;
      }
    }
  }

  function nodeElRect(nodeId) {
    return getNodeRect(nodeId) || { x: 0, y: 0, w: 300, h: 130 };
  }

  function onPointerMove(e) {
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
    if (subDrag) {
      if (e.pointerId === subDrag.pointerId) updateSubtaskDrag(e);
      return;
    }
    if (!drag) return;
    if (drag.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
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
      const dxs = (e.clientX - drag.startX) / v.zoom;
      const dys = (e.clientY - drag.startY) / v.zoom;
      if (!drag.moved && Math.hypot(dxs, dys) * v.zoom < 4) return;
      if (!drag.moved) capturePointer(viewport, drag.pointerId); // 실제로 이동이 시작될 때만 캡처(클릭·더블클릭 표적 유지)
      drag.moved = true;
      drag.deltas.clear();
      for (const [id, st] of drag.starts) {
        if (st.locked) continue;
        const dx = dxs;
        const dy = dys;
        drag.deltas.set(id, { dx, dy });
        const nodeEl = nodeLayer.querySelector(`.node[data-node-id="${id}"]`);
        if (nodeEl) {
          nodeEl.style.left = st.x + dx + 'px';
          nodeEl.style.top = st.y + dy + 'px';
          nodeEl.classList.add('dragging');
        }
      }
      renderEdges();
      renderGroups();
      renderMinimap();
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
    drag = null;
    const cancelled = e.type === 'pointercancel';
    viewport.classList.remove('panning', 'connecting');
    releasePointer(viewport, e.pointerId);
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
      if (cancelled) {
        revertNodeDragVisual(d);
        renderEdges();
        renderGroups();
        renderMinimap();
        return;
      }
      nodeLayer.querySelectorAll('.node.dragging').forEach((n) => n.classList.remove('dragging'));
      if (d.moved) {
        const moves = [];
        for (const [id, st] of d.starts) {
          const dl = d.deltas.get(id);
          if (!dl || st.locked) continue;
          moves.push({ nodeId: id, x: st.x + dl.dx, y: st.y + dl.dy });
        }
        if (moves.length) {
          store.moveNodes(moves, { checkpoint: true });
          if (ui && ui.toast) ui.toast(`노드 ${moves.length}개 이동 · 위치가 수동 위치로 저장됩니다`);
        }
      }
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
    if (targetNodeEl) {
      const targetNode = state().canvas.nodes[targetNodeEl.dataset.nodeId];
      if (!targetNode) return;
      if (targetNode.itemId === conn.fromItemId) return;
      const res = store.tryAddEdge(conn.fromItemId, targetNode.itemId, conn.type);
      if (!res.ok) {
        if (ui && ui.toast) ui.toast(res.reason, 'warn');
      } else if (ui && ui.toast) {
        ui.toast(`${EDGE_TYPES[conn.type]} 연결: ‘${state().items[conn.fromItemId].title}’ → ‘${state().items[targetNode.itemId].title}’`);
      }
      return;
    }
    // 빈 공간에 드롭 → 새 노드 생성 + 연결
    const w = screenToWorld(e.clientX, e.clientY);
    const inCanvas = e.clientX >= viewport.getBoundingClientRect().left && e.clientY >= viewport.getBoundingClientRect().top;
    if (!inCanvas) return;
    const created = store.addItem(
      { title: '새 작업', type: 'task', category: 'life', source: 'canvas' },
      { source: 'canvas', label: '빈 공간에 새 노드' }
    );
    const node = store.placeOnCanvas(created.id, w.x - 110, w.y - 20, { label: '빈 공간에 새 노드' });
    if (node) {
      store.tryAddEdge(conn.fromItemId, created.id, conn.type);
      editing = { nodeId: node.id, kind: 'title', chain: true };
      render();
      if (ui && ui.toast) ui.toast(`새 노드를 만들고 ${EDGE_TYPES[conn.type]}로 연결했어요. 이름을 입력하세요.`);
    }
  }

  /* --------------------------- subtask drag & drop ------------------------- */

  function clearSubtaskDropMarks() {
    nodeLayer.querySelectorAll('.node.sub-drop-target').forEach((n) => n.classList.remove('sub-drop-target'));
    nodeLayer.querySelectorAll('.node-sub.drop-before, .node-sub.drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
  }

  function removeDragGhost() {
    if (subDrag && subDrag.ghost && subDrag.ghost.parentElement) subDrag.ghost.parentElement.removeChild(subDrag.ghost);
    if (subDrag) subDrag.ghost = null;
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
      dropMode: 'none',
    };
    capturePointer(handle, e.pointerId);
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
    subDrag.dropMode = 'none';
    if (!overNode || overNode.itemId === subDrag.itemId) return;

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

  function cleanupSubtaskDrag() {
    removeDragGhost();
    clearSubtaskDropMarks();
    nodeLayer.querySelectorAll('.node-sub.sub-dragging').forEach((n) => n.classList.remove('sub-dragging'));
    viewport.classList.remove('subtask-dragging');
  }

  function cancelSubtaskDrag() {
    if (!subDrag) return;
    releasePointer(subDrag.handle, subDrag.pointerId);
    subDrag = null;
    cleanupSubtaskDrag();
  }

  function finishSubtaskDrag(e, cancelled) {
    if (!subDrag) return;
    const d = subDrag;
    releasePointer(d.handle, e.pointerId);
    subDrag = null;
    cleanupSubtaskDrag();
    if (cancelled || !d.active || d.dropMode === 'none') return;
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
    if (target.closest('.node, .edge, .group-box, #edge-menu, .zoom-controls, .minimap, .canvas-legend, .canvas-empty, .connect-guide')) return false;
    if (target.closest('button, input, textarea, select')) return false;
    return true;
  }

  function onViewportDblClick(e) {
    if (!isEmptyCanvasTarget(e.target)) return;
    if (Date.now() - lastTouchCreateAt < 600) return; // 터치 두 번 탭과 중복 생성 방지
    e.preventDefault();
    api.createNodeAt(e.clientX, e.clientY);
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
    menu.innerHTML = '<button type="button" class="ctx-item" role="menuitem" data-ctx-action="new-list">＋ 새 목록 생성</button>';
    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 172;
    const mh = menu.offsetHeight || 40;
    const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
    const vh = (typeof window !== 'undefined' && window.innerHeight) || 800;
    menu.style.left = Math.max(8, Math.min(clientX, vw - mw - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(clientY, vh - mh - 8)) + 'px';
    menu._client = { x: clientX, y: clientY };
    ctxMenu = menu;
  }

  function onViewportContextMenu(e) {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('.zoom-controls, .minimap, .canvas-legend, .canvas-empty, .connect-guide, #edge-menu, input, textarea, select')) return;
    const onNode = !!t.closest('.node');
    if (!onNode && !isEmptyCanvasTarget(t)) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    showContextMenu(e.clientX, e.clientY);
  }

  function onDocumentPointerDownForMenu(e) {
    if (!ctxMenu) return;
    if (e.target && ctxMenu.contains && ctxMenu.contains(e.target)) return;
    hideContextMenu();
  }
  function onDocumentClickForMenu(e) {
    const t = e.target;
    const btn = t && t.closest ? t.closest('[data-ctx-action]') : null;
    if (!btn || !ctxMenu) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    const pos = ctxMenu._client || { x: 0, y: 0 };
    hideContextMenu();
    if (btn.dataset.ctxAction === 'new-list') {
      api.createNodeAt(pos.x + 10, pos.y + 6);
      if (ui && ui.toast) ui.toast('새 목록을 만들었어요. 제목을 입력하세요.');
    }
  }
  function onDocumentKeyForMenu(e) {
    if (e.key === 'Escape' && ctxMenu) hideContextMenu();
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
    const nodeId = nodeEl.dataset.nodeId;
    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) { const n=state().canvas.nodes[nodeId]; if(n)ui?.selectItem?.(n.itemId);return; }
    const action = actionEl.dataset.action;
    const node = state().canvas.nodes[nodeId];
    if (!node) return;
    if (action === 'check' || action==='title') {
      if(e.detail<2 && state().items[node.itemId]?.type!=='note') (ui?.toggleDone||store.toggleDone)(node.itemId);
    } else if (action === 'edit') {
      if (ui && ui.openInlineEditor) ui.openInlineEditor(node.itemId, 'node', nodeId);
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
    const nodeEl=e.target.closest('.node');
    if(!nodeEl||e.target.closest('button,input,textarea,select,[data-action]'))return;
    const n=state().canvas.nodes[nodeEl.dataset.nodeId];
    if(n)ui?.openInlineEditor?.(n.itemId,'node',n.id);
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
      const chain = !!o.chain;
      let saved = false;
      editing = null;
      suppressEditBlur = true;
      try {
        if (val) {
          store.updateItem(node.itemId, { title: val }, { label: '노드 이름 변경' });
          saved = true;
        }
        if (saved && chain) editing = { nodeId, kind: 'subtask', chain: true };
        renderNodes();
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
      editing = null;
      renderNodes();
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
      if (isHiddenByGroup(n)) continue;
      const r = getNodeRect(n.id);
      if (r) rects.push(r);
    }
    return rects;
  }

  function fitView() {
    const rects = visibleRects();
    if (!rects.length) {
      store.setView({ zoom: 1, panX: 24, panY: 16 });
      return;
    }
    const minX = Math.min(...rects.map((r) => r.x));
    const minY = Math.min(...rects.map((r) => r.y));
    const maxX = Math.max(...rects.map((r) => r.x + r.w));
    const maxY = Math.max(...rects.map((r) => r.y + r.h));
    const r = viewport.getBoundingClientRect();
    const pad = 48;
    const bw = Math.max(1, maxX - minX);
    const bh = Math.max(1, maxY - minY);
    const zoom = clamp(Math.min((r.width - pad * 2) / bw, (r.height - pad * 2) / bh), ZOOM_MIN, 1.2);
    const panX = (r.width - bw * zoom) / 2 - minX * zoom;
    const panY = (r.height - bh * zoom) / 2 - minY * zoom;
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
        if (ui && ui.toast) ui.toast('캔버스에서 노드만 제거했어요. 할 일 데이터는 목록에 그대로 남아 있습니다(데이터 유지).');
      },
      deleteNodesData() {
        const ids = Array.from(selection.nodes);
        if (!ids.length) return;
        const itemIds = ids.map((nid) => state().canvas.nodes[nid] && state().canvas.nodes[nid].itemId).filter(Boolean);
        const titles = itemIds.map((iid) => state().items[iid].title);
        const run = () => {
          store.deleteItems(itemIds, { label: '삭제' });
          selection.nodes.clear();
          render();
          if (ui && ui.toast) ui.toast('삭제했어요 (Ctrl+Z 로 되돌릴 수 있음).');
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

  /* --------------------------------- events ------------------------------- */

  viewport.addEventListener('pointerdown', onPointerDown);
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
    // 엣지 메뉴
    const etype = e.target.closest('[data-edge-type]');
    if (etype && edgeMenuEdgeId) {
      const res = store.trySetEdgeType(edgeMenuEdgeId, etype.dataset.edgeType);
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
  nodeLayer.addEventListener('keydown', onEditKey);
  nodeLayer.addEventListener('focusout', onEditBlur);
  // P3: 빈 캔버스 더블클릭 → 새 노드 + 제목 입력 → Enter 로 하위 작업 연속 추가
  viewport.addEventListener('dblclick', onViewportDblClick);
  viewport.addEventListener('contextmenu', onViewportContextMenu);

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);

  viewport.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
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
    const node = store.placeOnCanvas(itemId, w.x - 110, w.y - 28, { label: '캔버스로 드래그' });
    if (node) {
      selection.nodes.clear();
      selection.nodes.add(node.id);
      render();
      if (ui && ui.toast) ui.toast(`‘${item.title}’ 노드 생성 — 같은 itemId 를 참조(데이터 복제 없음)`);
    }
  });

  // 미니맵 클릭 → 해당 위치로 팬
  if (minimapCanvas) {
    minimapCanvas.addEventListener('click', (e) => {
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
    });
  }

  /* --------------------------------- API ---------------------------------- */

  const api = {
    render,
    fitView,
    getNodeSizes: () => Object.fromEntries(sizes),
    setZoom,
    zoomBy,
    centerOnNode,
    selectAndFocusNode,
    clearSelection,
    cancelConnect,
    getSelection: () => ({ nodes: Array.from(selection.nodes), edges: Array.from(selection.edges) }),
    selectionActions,

    /** 캔버스 영역 한가운데에 새 작업 노드 생성 (겹치면 아래 빈 자리로) — 제목→하위 작업 연속 입력 시작 */
    createNodeAtCenter(title) {
      const r = viewport.getBoundingClientRect();
      const w = screenToWorld(r.left + r.width / 2, r.top + r.height / 2 + Math.random() * 40 - 20);
      const created = store.addItem({ title: title || '새 작업', type: 'task', category: 'life', source: 'canvas' }, { source: 'canvas', label: '새 노드' });
      const pos = findOpenNodePosition(state(), w.x - 150, w.y - 60, { sizes });
      const node = store.placeOnCanvas(created.id, pos.x, pos.y, { label: '새 노드' });
      if (node) {
        selection.nodes.clear();
        selection.nodes.add(node.id);
        render();
        startQuickCreate(node.id);
      }
      return node;
    },

    /** P3: 빈 캔버스 더블클릭(또는 터치 두 번 탭)한 지점에 새 노드 생성 + 제목 입력 */
    createNodeAt(clientX, clientY) {
      const w = screenToWorld(clientX, clientY);
      const created = store.addItem({ title: '새 작업', type: 'task', category: 'life', source: 'canvas' }, { source: 'canvas', label: '빈 캔버스에 새 노드' });
      const pos = findOpenNodePosition(state(), w.x - 150, w.y - 28, { sizes });
      const node = store.placeOnCanvas(created.id, pos.x, pos.y, { label: '빈 캔버스에 새 노드' });
      if (node) {
        selection.nodes.clear();
        selection.nodes.add(node.id);
        render();
        startQuickCreate(node.id);
      }
      return node;
    },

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
      const node = store.placeOnCanvas(itemId, w.x - 110, w.y - 28, { label: '캔버스로 드래그' });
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
      if (e.key === 'Escape') {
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
        if (selection.nodes.size || selection.edges.size) {
          clearSelection();
          return true;
        }
        return false;
      }
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === 'g') {
        e.preventDefault();
        selectionActions().groupSelected();
        return true;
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
        if (selection.nodes.size) {
          e.preventDefault();
          if (e.shiftKey) selectionActions().deleteNodesData();
          else selectionActions().removeNodesFromCanvas();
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
        store.setSetting('showMinimap', state().canvas.showMinimap === false);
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
      nodeIdOfItem,
      getEditing: () => editing,
      submitEdit: submitEditValue,
      branchSubtaskToNode,
      getSubDrag: () => subDrag,
      getPinch: () => pinch,
      getDrag: () => drag,
      isIgnoringPointers: () => ignoreUntilPointersClear,
      getPointerCount: () => pointers.size,
      isEmptyCanvasTarget,
      pointerPair,
      showContextMenu,
      hideContextMenu,
      isContextMenuOpen: () => !!ctxMenu,
    },
  };

  // 초기 렌더
  render();
  return api;
}
