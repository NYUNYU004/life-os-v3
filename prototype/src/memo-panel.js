/*
 * PPLAN (피플랜) r16 — 좌측 메모 패널 (스틸블루 디지털 포스트잇)
 *  - 홈 좌측 내비(메모 아래 펼침)와 캔버스 메모 패널이 같은 컴포넌트를 쓴다.
 *  - 카드 안에서 바로 작성(제목 강제 없음 · 외부 입력 폼 없음) · 입력 즉시 자동 저장
 *  - 아이콘으로 텍스트/체크리스트 모드 전환 · 색상 · 접기 · 삭제 · 새 메모
 *  - 메모 전체를 캔버스로 끌어다 놓으면 포스트잇으로 배치, 체크리스트 항목은 작업 노드로 전환
 *  - 메모는 type:'note' 데이터(items)이며 진행률·할 일·기한 초과·알림 집계에서 제외된다.
 */
import { effectiveDueAt, isNoteSticky } from './store.js?v=r17-20261229n';

const COLORS = ['steel', 'amber', 'rose', 'sage', 'charcoal'];
const NOTE_COLOR = {
  steel: '#263847', amber: '#3A3122', rose: '#3A2A31', sage: '#28362E', charcoal: '#2A2E34',
};
const IC = {
  grip: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></svg>',
  text: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h9"/></svg>',
  checklist: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 7.5 1.8 1.8L9.5 6M4.5 16.5l1.8 1.8L9.5 15"/><path d="M12.5 7.5H20M12.5 16.5H20"/></svg>',
  palette: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="9.5" r="1" fill="currentColor" stroke="none"/><circle cx="15.5" cy="14.5" r="1" fill="currentColor" stroke="none"/></svg>',
  chevD: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M9 7V4.8h6V7M7 7l1 13h8l1-13"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  sticky: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h14a1.5 1.5 0 0 1 1.5 1.5v9.5L15 20.5H5A1.5 1.5 0 0 1 3.5 19V5.5A1.5 1.5 0 0 1 5 4Z"/><path d="M15 20.5V15h5.5"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h10"/></svg>',
  card: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4.5" width="16" height="15" rx="2.5"/><path d="M8 9.5h8M8 13h8M8 16h5"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s6.5-5.4 6.5-11a6.5 6.5 0 1 0-13 0C5.5 15.6 12 21 12 21Z"/><circle cx="12" cy="10" r="2.2"/></svg>',
};

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function parseLines(memo) {
  const lines = String(memo || '').split('\n');
  return lines.map((line) => {
    const m = /^\s*- \[( |x|X)\] ?(.*)$/.exec(line);
    return m ? { check: true, done: m[1].toLowerCase() === 'x', text: m[2] } : { check: false, text: line };
  });
}
function isChecklistMemo(memo) {
  return parseLines(memo).some((l) => l.check);
}
function serializeLines(rows) {
  return rows.map((r) => (r.check ? `- [${r.done ? 'x' : ' '}] ${r.text}` : r.text)).join('\n');
}

export function createMemoPanel(container, opts) {
  const store = opts.store;
  const ui = opts.ui || {};
  const surface = opts.surface === 'home' ? 'home' : 'canvas';
  const VIEW_KEY = 'pplan:memo-view:' + surface;
  function loadView() {
    try {
      const v = typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(VIEW_KEY) : null;
      if (v === 'list' || v === 'card') return v;
    } catch (e) { /* 저장 접근 불가 무시 */ }
    // 기본: 좁은 홈 사이드바는 목록형, 넓은 캔버스 패널은 카드형 — 두 화면이 서로 다르게 보인다
    return surface === 'home' ? 'list' : 'card';
  }
  function saveView() {
    try { if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem(VIEW_KEY, state.view); } catch (e) { /* 무시 */ }
  }
  const state = {
    view: loadView(), // r18: 'list'(컴팩트 목록) | 'card'(상세 카드)
    openId: null, // 목록형에서 펼쳐서 편집 중인 메모 id
    expanded: new Set(),
    collapsed: new Set(),
    addMode: 'text',
    pending: new Map(), // key -> { patch, timer }
    drag: null,
    ghost: null,
  };
  let lastNotesSig = '';
  let lastTextSig = '';
  let lastShapeSig = '';

  function notesList() {
    return Object.values(store.getState().items || {})
      .filter((i) => i && i.type === 'note' && i.status !== 'archived' && i.status !== 'cancelled')
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) || String(a.title).localeCompare(String(b.title)));
  }

  /* r19: 제목 없는 메모 — 본문 첫 줄을 요약 제목으로 파생한다(없으면 레거시 제목 → '제목 없는 메모'). */
  function noteTitle(n) {
    if (!n) return '';
    const rows = parseLines(n.memo);
    const first = rows.find((r) => String(r.text || '').trim());
    if (first) return String(first.text).trim().slice(0, 60);
    const t = String(n.title || '').trim();
    if (t && t !== '제목 없음' && t !== '메모' && t !== '체크리스트') return t;
    return '';
  }
  function noteHeading(n) {
    return noteTitle(n) || '제목 없는 메모';
  }
  function isPlaced(n) {
    return isNoteSticky(store.getState(), n.id);
  }

  function checklistRowsHtml(n, rows) {
    const items = rows.map((r, i) => (r.check ? { ...r, lineIdx: i } : null)).filter(Boolean);
    return items.map((r) => `<div class="memo-chk${r.done ? ' is-done' : ''}" data-memo-line="${r.lineIdx}">
        <button type="button" class="memo-chk-grip" data-memo-drag="item" data-line="${r.lineIdx}" title="캔버스로 끌어 작업으로 전환" aria-label="항목 끌기">${IC.grip}</button>
        <button type="button" class="memo-chk-box${r.done ? ' is-on' : ''}" data-memo-act="check" data-line="${r.lineIdx}" aria-label="${r.done ? '체크 해제' : '체크'}">${r.done ? '✓' : ''}</button>
        <input type="text" class="memo-chk-text" data-memo-field="line" data-line="${r.lineIdx}" value="${esc(r.text)}" placeholder="할 일" autocomplete="off" />
      </div>`).join('');
  }

  /** r18: 목록형(컴팩트) 행 — 본문 첫 줄(요약 제목) + 배치 뱃지 + 다음 줄 요약, 높이 40px */
  function rowHtml(n) {
    const color = COLORS.includes(n.noteColor) ? n.noteColor : 'steel';
    const rows = parseLines(n.memo);
    const check = isChecklistMemo(n.memo);
    const placed = isPlaced(n);
    const title = noteHeading(n);
    let sum;
    let meta = '';
    if (check) {
      const items = rows.filter((r) => r.check);
      const done = items.filter((r) => r.done).length;
      const next = items.find((r) => !r.done);
      meta = `${done}/${items.length}`;
      sum = items.length ? (next ? next.text : '모두 완료') : '항목 없음';
    } else {
      const lines = rows.map((r) => String(r.text || '').trim()).filter(Boolean);
      sum = lines.slice(1).join(' ').replace(/\s+/g, ' ').trim() || (lines.length ? '한 줄 메모' : '내용 없음');
    }
    return `<article class="memo-row${placed ? ' is-placed' : ''}${check ? ' is-checklist' : ''}" data-memo-id="${esc(n.id)}" data-color="${color}" style="--memo-bg:${NOTE_COLOR[color]}" data-memo-row="1">
      <span class="memo-row-grip" data-memo-drag="note" title="끌어서 캔버스에 포스트잇으로 배치" aria-hidden="true">${IC.grip}</span>
      <button type="button" class="memo-row-open" data-memo-act="open" title="${esc(title)} — 눌러서 열기" aria-label="${esc(title)} 메모 열기">
        <span class="memo-row-dot" aria-hidden="true"></span>
        <span class="memo-row-main">
          <span class="memo-row-line"><b class="memo-row-title">${esc(title)}</b>${placed ? `<span class="memo-row-badge">${IC.pin}배치됨</span>` : ''}</span>
          <span class="memo-row-sum">${esc(sum)}</span>
        </span>
        ${check && meta ? `<span class="memo-row-meta" title="체크 완료 / 전체">${esc(meta)}</span>` : ''}
        <span class="memo-row-chev" aria-hidden="true">${IC.chevR}</span>
      </button>
    </article>`;
  }

  function postitHtml(n) {
    const open = !state.expanded.has(n.id) ? false : true;
    const color = COLORS.includes(n.noteColor) ? n.noteColor : 'steel';
    const rows = parseLines(n.memo);
    const check = isChecklistMemo(n.memo);
    const listOpen = state.view === 'list';
    const collapsed = listOpen ? false : state.collapsed.has(n.id);
    const placed = isPlaced(n);
    const preview = check ? `${rows.filter((r) => r.check && !r.done).length}개 남음` : String(n.memo || '').replace(/\s+/g, ' ').slice(0, 48);
    return `<article class="memo-postit${collapsed ? ' is-collapsed' : ''}${check ? ' is-checklist' : ''}${placed ? ' is-placed' : ''}${listOpen ? ' is-open-card' : ''}" data-memo-id="${esc(n.id)}" data-color="${color}" style="--memo-bg:${NOTE_COLOR[color]}">
      <div class="memo-postit-top" data-memo-drag="note" title="끌어서 캔버스에 포스트잇으로 배치">
        <span class="memo-grip" aria-hidden="true">${IC.grip}</span>
        <span class="memo-card-title${noteTitle(n) ? '' : ' is-empty'}" title="${esc(noteHeading(n))}">${esc(noteHeading(n))}</span>
        <span class="memo-ics">
          ${placed ? `<button type="button" class="memo-ic memo-locate" data-memo-act="locate" title="캔버스에 배치됨 — 눌러서 위치 보기" aria-label="캔버스에서 위치 보기">${IC.pin}</button>` : ''}
          <button type="button" class="memo-ic" data-memo-act="mode" title="${check ? '텍스트 메모로 전환' : '체크리스트로 전환'}" aria-label="${check ? '텍스트 메모로 전환' : '체크리스트로 전환'}">${check ? IC.text : IC.checklist}</button>
          <button type="button" class="memo-ic" data-memo-act="color" title="색상 변경" aria-label="색상 변경">${IC.palette}</button>
          <button type="button" class="memo-ic memo-collapse" data-memo-act="collapse" title="${listOpen ? '목록으로 접기' : collapsed ? '펼치기' : '접기'}" aria-label="${listOpen ? '목록으로 접기' : collapsed ? '펼치기' : '접기'}" aria-expanded="${collapsed ? 'false' : 'true'}">${listOpen || collapsed ? IC.chevR : IC.chevD}</button>
          <button type="button" class="memo-ic memo-del" data-memo-act="delete" title="메모 삭제" aria-label="메모 삭제">${IC.trash}</button>
        </span>
      </div>
      ${placed ? `<div class="memo-placed-row"><span class="memo-placed-badge">${IC.pin} 캔버스 배치됨</span><button type="button" class="memo-locate-link" data-memo-act="locate">위치 보기 →</button></div>` : ''}
      ${collapsed ? (preview ? `<div class="memo-preview">${esc(preview)}</div>` : '') : (check
        ? `<div class="memo-chk-list">${checklistRowsHtml(n, rows)}<form class="memo-chk-add" data-memo-addrow="${esc(n.id)}" autocomplete="off"><input type="text" class="memo-chk-new" placeholder="항목 추가 후 Enter" aria-label="체크리스트 항목 추가" autocomplete="off" /></form></div>`
        : `<textarea class="memo-body" data-memo-field="memo" rows="2" placeholder="여기에 바로 적어보세요" aria-label="메모 내용">${esc(n.memo || '')}</textarea>`)}
    </article>`;
  }

  function panelHtml() {
    const notes = notesList();
    const v = state.view;
    const addHtml = `<div class="memo-add">
      <div class="memo-add-modes" role="group" aria-label="새 메모 종류">
        <button type="button" class="memo-add-ic${state.addMode === 'text' ? ' is-active' : ''}" data-memo-act="add-mode" data-mode="text" title="텍스트 메모 추가" aria-label="텍스트 메모 추가">${IC.text}</button>
        <button type="button" class="memo-add-ic${state.addMode === 'checklist' ? ' is-active' : ''}" data-memo-act="add-mode" data-mode="checklist" title="체크리스트 추가" aria-label="체크리스트 추가">${IC.checklist}</button>
      </div>
      <div class="memo-view-toggle" role="group" aria-label="메모 보기 방식">
        <button type="button" class="memo-view-btn${v === 'list' ? ' is-active' : ''}" data-memo-act="view" data-view="list" aria-pressed="${v === 'list'}" title="목록형 — 제목·배치 상태·1줄 요약만 컴팩트하게" aria-label="목록형 보기">${IC.list}</button>
        <button type="button" class="memo-view-btn${v === 'card' ? ' is-active' : ''}" data-memo-act="view" data-view="card" aria-pressed="${v === 'card'}" title="카드형 — 본문·체크리스트 전체 미리보기" aria-label="카드형 보기">${IC.card}</button>
      </div>
      <button type="button" class="memo-add-btn" data-memo-act="add" title="${state.addMode === 'checklist' ? '체크리스트 추가' : '메모 추가'}">${IC.plus}<span>새 메모</span></button>
    </div>`;
    const body = notes.length
      ? notes.map((n) => (v === 'list' && state.openId !== n.id ? rowHtml(n) : postitHtml(n))).join('')
      : '<div class="memo-empty">적어둔 메모가 없어요.</div>';
    return `${addHtml}<div class="memo-list memo-list-${v}">${body}</div>`;
  }

  // r17b: 입력 중 재렌더를 생명으로 판단하는 구조 시그니처(메모 추가/삭제·배치·색상·체크리스트 전환·접기/펼치기·추가 모드)
  function shapeSigOf(list) {
    return list.map((n) => [n.id, isPlaced(n) ? 1 : 0, COLORS.includes(n.noteColor) ? n.noteColor : 'steel', isChecklistMemo(n.memo) ? 1 : 0].join(':')).join(',') + '|' + Array.from(state.collapsed || []).join(',') + '|' + state.addMode + '|' + state.view + '|' + (state.openId || '') + '|' + Array.from(state.expanded).join(',');
  }

  function render(force) {
    if (!container) return;
    const list = notesList();
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const textSig = JSON.stringify(list.map((n) => [n.id, n.title, n.memo, n.noteColor, n.updatedAt])) + '|' + Array.from(state.expanded).join(',') + '|' + Array.from(state.collapsed || []).join(',') + '|' + state.addMode + '|' + state.view + '|' + (state.openId || '');
    const sig = textSig + '|' + list.map((n) => (isPlaced(n) ? 1 : 0)).join('');
    const shapeSig = shapeSigOf(list);
    if (!force && sig === lastNotesSig) return;
    // r17b: 입력 중에는 자동 저장으로 상태가 바뀌어도 전체 재렌더를 하지 않는다(포커스·커서 유지).
    //  단, 메모 추가/삭제·배치 상태·색상·체크리스트 전환·접기 등 구조가 바뀌면 즉시 반영한다.
    const editing = !force && active && container.contains(active) && active.matches && active.matches('[data-memo-field], .memo-chk-new');
    if (editing && shapeSig === lastShapeSig) {
      lastTextSig = textSig;
      lastNotesSig = sig;
      return;
    }
    lastShapeSig = shapeSig;
    lastTextSig = textSig;
    lastNotesSig = sig;
    container.innerHTML = panelHtml();
    // textarea 자동 높이
    if (container.querySelectorAll) container.querySelectorAll('textarea.memo-body').forEach((ta) => { autoGrow(ta); });
  }

  function autoGrow(ta) {
    if (!ta || !ta.style) return;
    ta.style.height = 'auto';
    const h = Math.min(320, Math.max(44, ta.scrollHeight || 44));
    ta.style.height = `${h}px`;
  }

  function findNote(id) { return store.getState().items[id]; }

  function scheduleSave(id, patch, immediate) {
    const cur = state.pending.get(id) || { patch: {}, timer: null };
    Object.assign(cur.patch, patch);
    if (cur.timer) clearTimeout(cur.timer);
    const run = () => {
      const p = cur.patch;
      state.pending.delete(id);
      if (!findNote(id)) return;
      const st = store.getState().items[id];
      const changed = Object.keys(p).some((k) => st[k] !== p[k]);
      if (changed) store.updateItem(id, p, { label: '메모 편집' });
    };
    if (immediate) { if (cur.timer) clearTimeout(cur.timer); run(); }
    else {
      cur.timer = setTimeout(run, 500);
      state.pending.set(id, cur);
    }
  }

  function flushPending() {
    for (const [id, cur] of Array.from(state.pending.entries())) {
      if (cur.timer) clearTimeout(cur.timer);
      state.pending.delete(id);
      if (!findNote(id)) continue;
      store.updateItem(id, cur.patch, { label: '메모 편집' });
    }
  }

  function updateLine(noteId, lineIdx, value, doneToggle) {
    const n = findNote(noteId);
    if (!n) return;
    const rows = parseLines(n.memo);
    const line = rows[lineIdx];
    if (!line) return;
    if (doneToggle != null) line.done = doneToggle;
    else line.text = value;
    const memo = serializeLines(rows);
    scheduleSave(noteId, { memo }, !!doneToggle);
    if (doneToggle != null) render(true);
  }

  function addCheckRow(noteId, afterLine, text) {
    const n = findNote(noteId);
    if (!n) return -1;
    const rows = parseLines(n.memo);
    const entries = rows.map((r, i) => ({ ...r, i })).filter((r) => r.check);
    let insertAt;
    if (afterLine == null) insertAt = rows.length;
    else {
      const pos = entries.findIndex((e) => e.i === afterLine);
      insertAt = pos >= 0 ? entries[pos].i + 1 : rows.length;
    }
    // 체크리스트가 아닌 빈 줄은 '새 줄 추가' 시 치환한다
    if (rows.length === 1 && !rows[0].check && !String(rows[0].text || '').trim() && rows[0].text !== '') rows.splice(0, 1);
    rows.splice(insertAt, 0, { check: true, done: false, text: text || '' });
    store.updateItem(noteId, { memo: serializeLines(rows) }, { label: '체크리스트 항목 추가' });
    render(true);
    return insertAt;
  }

  function toggleMode(noteId) {
    const n = findNote(noteId);
    if (!n) return;
    const rows = parseLines(n.memo);
    const hasChk = rows.some((r) => r.check);
    let next;
    if (hasChk) {
      next = rows.map((r) => r.text).join('\n');
    } else {
      const lines = String(n.memo || '').split('\n').filter((l) => l.trim().length);
      next = (lines.length ? lines : ['']).map((l) => `- [ ] ${l}`).join('\n');
    }
    store.updateItem(noteId, { memo: next }, { label: hasChk ? '텍스트 메모로 전환' : '체크리스트로 전환' });
    if (state.collapsed) state.collapsed.delete(noteId);
    render(true);
  }

  function addNote() {
    const title = state.addMode === 'checklist' ? '체크리스트' : '메모';
    const memo = state.addMode === 'checklist' ? '- [ ] ' : '';
    const created = store.addItem({ title, memo, type: 'note', category: 'idea', source: 'manual', noteColor: 'steel' }, { label: '메모 추가' });
    if (created) {
      state.expanded.add(created.id);
      state.openId = created.id; // 목록형에서도 새 메모는 바로 펼쳐 편집
      render(true);
      const card = container.querySelector(`[data-memo-id="${created.id}"]`);
      const focusEl = card && (card.querySelector('textarea.memo-body') || card.querySelector('.memo-chk-text, .memo-chk-new'));
      if (focusEl && focusEl.focus) { focusEl.focus(); if (focusEl.select) focusEl.select(); }
      if (ui.toast) ui.toast('새 메모를 추가했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); render(true); } });
    }
  }

  /* --------------------------- 드래그 → 캔버스 --------------------------- */
  function dropTargetAt(x, y, allowCanvas) {
    if (typeof document.elementFromPoint !== 'function') return null;
    const el = document.elementFromPoint(x, y);
    if (!el || !el.closest) return null;
    const nodeEl = el.closest('.node[data-node-id]');
    if (nodeEl && allowCanvas && allowCanvas.visible()) return { kind: 'node', nodeId: nodeEl.dataset.nodeId };
    const stickyEl = el.closest('.sticky[data-sticky-id]');
    if (stickyEl && allowCanvas && allowCanvas.visible()) return { kind: 'sticky', stickyId: stickyEl.dataset.stickyId };
    if (allowCanvas && allowCanvas.visible() && el.closest('#canvas-viewport')) return { kind: 'canvas' };
    return null;
  }

  function onPointerDown(e) {
    const dragEl = e.target && e.target.closest ? e.target.closest('[data-memo-drag]') : null;
    if (!dragEl) return;
    // r17b: 제목 입력·버튼 등 입력 요소를 누를 때는 드래그를 시작하지 않는다(포커스·클릭 가로채기 방지)
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, button, a')) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    const card = dragEl.closest('[data-memo-id]');
    if (!card) return;
    const noteId = card.dataset.memoId;
    const kind = dragEl.dataset.memoDrag; // note | item
    state.drag = {
      noteId, kind, lineIdx: dragEl.dataset.line != null ? Number(dragEl.dataset.line) : null,
      startX: e.clientX, startY: e.clientY, moved: false, pointerId: e.pointerId,
    };
    e.preventDefault();
    // 드래그 시작 시 편집 포커스를 해제해 드롭 후 배치 상태가 바로 갱신되게 한다
    try { if (document.activeElement && document.activeElement !== dragEl && document.activeElement.blur) document.activeElement.blur(); } catch (err) { /* 무시 */ }
    try { dragEl.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  }

  function onPointerMove(e) {
    const d = state.drag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
    if (!d.moved) {
      d.moved = true;
      const n = findNote(d.noteId);
      const ghost = document.createElement('div');
      ghost.className = 'memo-drag-ghost';
      const title = n ? noteHeading(n) : '제목 없는 메모';
      let label = title;
      if (d.kind === 'item' && n) {
        const row = parseLines(n.memo)[d.lineIdx];
        label = row ? row.text : title;
      }
      ghost.innerHTML = `<span>${esc(label)}</span><small>${d.kind === 'item' ? '작업으로 전환' : '포스트잇으로 배치'}</small>`;
      document.body.appendChild(ghost);
      state.ghost = ghost;
    }
    if (state.ghost) {
      state.ghost.style.left = `${e.clientX + 12}px`;
      state.ghost.style.top = `${e.clientY + 12}px`;
    }
    const t = dropTargetAt(e.clientX, e.clientY, ui.canvasDropTarget);
    d.target = t;
    if (state.ghost) state.ghost.classList.toggle('is-over', !!t);
  }

  function onPointerUp(e) {
    const d = state.drag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    state.drag = null;
    if (state.ghost && state.ghost.parentNode) state.ghost.parentNode.removeChild(state.ghost);
    state.ghost = null;
    if (!d.moved) return;
    if (d.target && ui.onMemoDrop) {
      const n = findNote(d.noteId);
      const row = d.kind === 'item' && n ? parseLines(n.memo)[d.lineIdx] : null;
      ui.onMemoDrop({
        kind: d.kind, noteId: d.noteId, note: n, lineIdx: d.lineIdx, text: row ? row.text : '',
        target: d.target, clientX: e.clientX, clientY: e.clientY,
      });
    }
  }

  function onClick(e) {
    const actEl = e.target && e.target.closest ? e.target.closest('[data-memo-act]') : null;
    if (!actEl) return;
    const act = actEl.dataset.memoAct;
    if (act === 'add') { e.preventDefault(); addNote(); lastNotesSig = ''; return; }
    if (act === 'add-mode') { e.preventDefault(); state.addMode = actEl.dataset.mode === 'checklist' ? 'checklist' : 'text'; render(true); return; }
    if (act === 'view') {
      e.preventDefault();
      state.view = actEl.dataset.view === 'card' ? 'card' : 'list';
      state.openId = null;
      saveView();
      render(true);
      return;
    }
    const card = actEl.closest('[data-memo-id]');
    if (!card) return;
    const id = card.dataset.memoId;
    if (act === 'open') {
      e.preventDefault();
      state.openId = id;
      state.expanded.add(id);
      render(true);
      const opened = container.querySelector(`[data-memo-id="${id}"] textarea.memo-body, [data-memo-id="${id}"] .memo-chk-text, [data-memo-id="${id}"] .memo-chk-new`);
      if (opened && opened.focus) opened.focus();
      return;
    }
    if (act === 'locate') { e.preventDefault(); if (ui.onLocateMemo) ui.onLocateMemo(id); return; }
    if (act === 'mode') { e.preventDefault(); toggleMode(id); return; }
    if (act === 'color') {
      e.preventDefault();
      const n = findNote(id);
      if (!n) return;
      const cur = COLORS.includes(n.noteColor) ? n.noteColor : 'steel';
      const next = COLORS[(COLORS.indexOf(cur) + 1) % COLORS.length];
      store.updateItem(id, { noteColor: next }, { label: '메모 색상 변경' });
      render(true);
      return;
    }
    if (act === 'collapse') {
      e.preventDefault();
      if (state.view === 'list') {
        // 목록형: 펼친 카드를 다시 컴팩트 행으로 접는다
        state.openId = null;
        render(true);
        return;
      }
      if (!state.collapsed) state.collapsed = new Set();
      if (state.collapsed.has(id)) state.collapsed.delete(id);
      else state.collapsed.add(id);
      render(true);
      return;
    }
    if (act === 'delete') {
      e.preventDefault();
      const n = findNote(id);
      if (!n) return;
      flushPending();
      store.deleteItem(id, { label: '메모 삭제' });
      state.expanded.delete(id);
      if (state.openId === id) state.openId = null;
      render(true);
      if (ui.toast) ui.toast(`메모 ‘${noteHeading(n)}’을(를) 삭제했어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); render(true); } });
      return;
    }
    if (act === 'check') {
      e.preventDefault();
      const idx = Number(actEl.dataset.line);
      const n = findNote(id);
      if (!n) return;
      const row = parseLines(n.memo)[idx];
      if (row) updateLine(id, idx, null, !row.done);
      return;
    }
  }

  function onInput(e) {
    const t = e.target;
    if (!t || !t.dataset) return;
    const card = t.closest ? t.closest('[data-memo-id]') : null;
    if (!card) return;
    const id = card.dataset.memoId;
    const field = t.dataset.memoField;
    if (!field) return;
    if (field === 'memo') { scheduleSave(id, { memo: t.value }); autoGrow(t); }
    else if (field === 'line') {
      const idx = Number(t.dataset.line);
      updateLine(id, idx, t.value);
      // Enter 로 다음 항목 추가는 keydown 에서 처리
    }
  }

  function onKeyDown(e) {
    const t = e.target;
    if (!t || !t.dataset) return;
    if (e.key === 'Enter' && t.dataset.memoField === 'line' && !e.shiftKey && !e.isComposing) {
      const card = t.closest('[data-memo-id]');
      if (!card) return;
      e.preventDefault();
      const id = card.dataset.memoId;
      // 현재 입력값 먼저 반영
      updateLine(id, Number(t.dataset.line), t.value);
      flushPending();
      const newIdx = addCheckRow(id, Number(t.dataset.line), '');
      if (newIdx >= 0) {
        const nextInput = container.querySelector(`[data-memo-id="${id}"] [data-memo-field="line"][data-line="${newIdx}"]`);
        if (nextInput && nextInput.focus) nextInput.focus();
      }
    } else if (e.key === 'Escape' && t.matches && t.matches('input, textarea')) {
      t.blur();
    }
  }

  function onSubmit(e) {
    const form = e.target && e.target.closest ? e.target.closest('[data-memo-addrow]') : null;
    if (!form) return;
    e.preventDefault();
    const id = form.dataset.memoAddrow;
    const inp = form.querySelector('.memo-chk-new');
    const val = inp ? inp.value.trim() : '';
    if (!val) { if (inp && inp.focus) inp.focus(); return; }
    flushPending();
    store.beginBatch('체크리스트 항목 추가');
    const idx = addCheckRow(id, null, val);
    store.endBatch();
    render(true);
    const nextNew = container.querySelector(`[data-memo-addrow="${id}"] .memo-chk-new`);
    if (nextNew && nextNew.focus) nextNew.focus();
    void idx;
  }

  function bind() {
    if (!container) return;
    container.addEventListener('click', onClick);
    container.addEventListener('input', onInput);
    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('submit', onSubmit);
    container.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t && t.closest) {
        const card = t.closest('[data-memo-id]');
        if (card && t.matches && t.matches('[data-memo-field], .memo-chk-new')) state.expanded.add(card.dataset.memoId);
      }
    });
    container.addEventListener('focusout', (e) => {
      const t = e.target;
      if (t && t.dataset && t.dataset.memoField) {
        const card = t.closest('[data-memo-id]');
        if (card) {
          const id = card.dataset.memoId;
          const cur = state.pending.get(id);
          if (cur) {
            if (cur.timer) clearTimeout(cur.timer);
            const p = cur.patch;
            state.pending.delete(id);
            if (findNote(id)) store.updateItem(id, p, { label: '메모 편집' });
          }
        }
      }
    });
    if (typeof window !== 'undefined') {
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    }
  }

  bind();
  return {
    render,
    flushPending,
    refresh: () => render(true),
    notesList,
  };
}
