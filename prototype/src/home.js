/*
 * PPLAN (피플랜) r15 — 홈 화면 자유 배치 워크스페이스
 *  - 고정: 상단 공통바(app.js) · 좌측 내비게이션 · 상단 요약 통계 · 확인 필요 알림
 *  - 자유 위젯 7개: 오늘 · 예정 · 미정 · 진행 중 프로젝트 · 캘린더 · 포커스 타이머 · 스톱워치
 *    (제목 영역 드래그 이동 · 리사이즈 · 자동 높이 · 위치 잠금 · 자석 스냅 · 정렬 가이드
 *     · 오른쪽/하단 도킹 + 경계선 크기 조절 · Shift/터치 다중 선택 이동 · 배치 저장/초기화)
 *  - 캔버스 워크스페이스와 배치 정보는 독립(settings.homeWorkspace)이며, 작업 데이터는 단일 itemId 모델 공유.
 */
import {
  buildUnifiedLeftModel,
  buildNotificationModel,
  effectiveDueAt,
  diffDays,
  getProjectProgress,
  getChildrenIds,
  isProjectItem,
} from './store.js?v=r15-20261229';
import {
  HOME_WIDGET_KEYS,
  HOME_WIDGET_DEFAULT,
  WS_WIDGET_TITLE,
  WS_WIDGET_DEFAULT,
  normalizeWorkspace,
  computeRectSnap,
  computeResizeSnap,
  resizeDockTree,
  dockPanelEdge,
  dockInsertIndex,
  pruneDockTree,
  dockLeaves,
} from './workspace.js?v=r15-20261229';
import {
  twTimerHtml,
  twStopwatchHtml,
  twCalendarHtml,
  twRefreshCalendars,
  initTimeWidgets,
} from './timewidgets.js?v=r15-20261229';

const GAP = HOME_WIDGET_DEFAULT.gap;
const SNAP_PX = HOME_WIDGET_DEFAULT.snapPx;
const DOCK_ZONE = HOME_WIDGET_DEFAULT.dockZone;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function svg(path, size) {
  return `<svg viewBox="0 0 24 24" width="${size || 18}" height="${size || 18}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
const IC = {
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.3 4.3l1.6 1.6M18.1 18.1l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.3 19.7l1.6-1.6M18.1 5.9l1.6-1.6"/>'),
  calendar: svg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>'),
  inbox: svg('<path d="M4 13.5 6.2 5h11.6L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18v-4.5Z"/><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20"/>'),
  folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>'),
  timer: svg('<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6M9.5 3h5"/>'),
  stopwatch: svg('<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2.2 1.4M9.5 3h5M12 3v2.5M18.5 6.5l1.5-1.5"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', 16),
  unlock: svg('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 7.5-1.8"/>', 16),
  more: svg('<circle cx="5.5" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.1" fill="currentColor" stroke="none"/>', 18),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 16),
  edit: svg('<path d="M4 20h4l11-11a2.1 2.1 0 0 0-3-3L5 17v3Z"/>', 14),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 15),
  bell: svg('<path d="M6 9a6 6 0 1 1 12 0c0 4 1.6 5.6 2 6H4c.4-.4 2-2 2-6Z"/><path d="M10 19a2 2 0 0 0 4 0"/>', 16),
  home: svg('<path d="M3.5 10.5 12 3l8.5 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M9.5 20v-6h5v6"/>'),
  canvas: svg('<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="12" r="2.2"/><circle cx="8" cy="19" r="2.2"/><path d="M8 7.4 15.9 11M15.6 13.5 9.8 17.6"/>'),
  tasks: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12.2 2.7 2.7L16 9.5"/>'),
  note: svg('<path d="M5 4h14a1.5 1.5 0 0 1 1.5 1.5v9.5L15 20.5H5A1.5 1.5 0 0 1 3.5 19V5.5A1.5 1.5 0 0 1 5 4Z"/><path d="M15 20.5V15h5.5"/><path d="M7.5 9h9M7.5 13h6"/>'),
  archive: svg('<path d="M4 7.5h16v3H4zM5.5 10.5v9h13v-9M9.5 14h5"/>'),
  settings: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M5.5 18.5 7 17M17 7l1.5-1.5"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-3.6-3.6"/>'),
  chevD: svg('<path d="m6 9 6 6 6-6"/>', 14),
  chevR: svg('<path d="m9 6 6 6-6 6"/>', 14),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7"/>', 14),
  trash: svg('<path d="M5 7h14M9 7V4.8h6V7M7 7l1 13h8l1-13"/>', 14),
  star: svg('<path d="m12 3.5 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17.4l-5.4 2.9 1.1-6.1L3.2 9.9l6.1-.8L12 3.5Z"/>', 13),
};
const WIDGET_ICON = { today: IC.sun, scheduled: IC.calendar, unscheduled: IC.inbox, projects: IC.folder, calendar: IC.calendar, timer: IC.timer, stopwatch: IC.stopwatch };

function widgetMinW(key) { return (HOME_WIDGET_DEFAULT[key] && HOME_WIDGET_DEFAULT[key].minW) || WS_WIDGET_DEFAULT.minW; }
function widgetMinH(key) { return (HOME_WIDGET_DEFAULT[key] && HOME_WIDGET_DEFAULT[key].minH) || WS_WIDGET_DEFAULT.minH; }
function hmNorm(raw) { return normalizeWorkspace(raw, { keys: HOME_WIDGET_KEYS, defaults: HOME_WIDGET_DEFAULT }); }

/* ---------------------------------------------------------------------------- */

export function createHome(props) {
  const store = props.store;
  const ui = props.ui || {};
  const root = document.getElementById('today-view');
  const kpisEl = document.getElementById('today-kpis');
  const alertEl = document.getElementById('today-alert');
  const layerEl = document.getElementById('today-cards');
  const canvasEl = document.getElementById('hm-canvas');
  const scrollEl = document.getElementById('hm-scrollarea');
  const stageEl = document.getElementById('hm-stage');
  const dockRightEl = document.getElementById('hm-dock-right');
  const dockBottomEl = document.getElementById('hm-dock-bottom');
  const dockRightResizer = document.getElementById('hm-dock-right-resizer');
  const dockBottomResizer = document.getElementById('hm-dock-bottom-resizer');
  const dockPreviewEl = document.getElementById('hm-dock-preview');
  const guidesEl = document.getElementById('hm-guides');
  const menuEl = document.getElementById('hm-widget-menu');
  const navProjectsEl = document.getElementById('hn-projects');
  const navNotesEl = document.getElementById('hn-notes');
  const navArchiveEl = document.getElementById('hn-archive');
  const celebrateEl = document.getElementById('hm-celebrate');
  const celebrateTitleEl = document.getElementById('hm-celebrate-title');
  const confettiEl = document.getElementById('hm-confetti');
  const multiBtn = document.getElementById('hm-multi-select');

  if (!root || !layerEl) return { render() {}, onState() {} };

  initTimeWidgets({ store, ui: { toast: ui.toast, openInlineEditor: ui.openInlineEditor } });

  let model = null;
  let hmQuick = null;
  let hmPrevOpen = false;
  let multiMode = false;
  const multiSel = new Set();
  let drag = null;
  let dockDrag = null;
  let menuKey = null;
  let contextKey = null;
  let longPressTimer = null;
  let longPressFired = false;
  let longPressStart = null;
  const navOpen = { projects: false, notes: false, archive: false };
  let expandedNote = null;
  let noteAddMode = 'text';
  let noteDraft = '';
  const noteTimers = new Map();
  const notePending = new Map();
  let alertOpen = false;
  let questionIndex = 0;
  let questionCustomOpen = false;
  let questionSnoozeOpen = false;
  let lastWidgetRect = null;
  let packScheduled = false;

  /* ----------------------------- 모델 ------------------------------------ */
  function buildModel(st, today) {
    const lm = buildUnifiedLeftModel(st, today);
    const notNote = (i) => !!i && i.type !== 'note';
    const todayList = (lm.today || []).filter(notNote);
    const todayDone = todayList.filter((i) => i.status === 'done').length;
    const prevIncomplete = (lm.overdue || []).filter((i) => notNote(i) && i.status !== 'done' && i.status !== 'optional');
    const upcoming = (lm.upcoming || []).filter(notNote).slice().sort((a, b) => String(effectiveDueAt(a)).localeCompare(String(effectiveDueAt(b))) || String(a.title).localeCompare(String(b.title)));
    const undated = (lm.undated || []).filter(notNote);
    const projects = [];
    const completedProjects = [];
    for (const p of lm.projects || []) {
      const pr = getProjectProgress(st, p.item.id) || { done: 0, total: 0, pct: 0, hasChildren: false };
      const hasCh = pr.hasChildren !== false && (getChildrenIds(st, p.item.id).length > 0);
      const total = hasCh ? (pr.total || 0) : 0;
      const done = hasCh ? (pr.done || 0) : 0;
      const pct = total > 0 ? pr.pct : 0;
      const due = effectiveDueAt(p.item);
      const rec = { item: p.item, done, total, pct, dueDays: due ? diffDays(today, due) : null };
      if (p.item.status === 'done' || (total > 0 && pct >= 100)) completedProjects.push(rec);
      else projects.push(rec);
    }
    projects.sort((a, b) => (b.item.important ? 1 : 0) - (a.item.important ? 1 : 0) || (a.dueDays == null ? 999 : a.dueDays) - (b.dueDays == null ? 999 : b.dueDays) || String(a.item.title).localeCompare(String(b.item.title)));
    const archivedProjects = Object.values(st.items || {}).filter((i) => i && i.type === 'task' && isProjectItem(i) && i.status === 'archived');
    return {
      lm, todayList, todayDone, todayTotal: todayList.length,
      pct: todayList.length ? Math.round((todayDone / todayList.length) * 100) : 0,
      prevIncomplete, upcoming, undated, projects, completedProjects, archivedProjects,
    };
  }

  /* --------------------------- 고정: 요약 통계 ---------------------------- */
  function renderKpis(m) {
    if (!kpisEl) return;
    const remain = m.todayTotal - m.todayDone;
    const remainTxt = m.todayTotal === 0 ? '할 일 없음' : remain > 0 ? `남은 ${remain}개` : '모두 완료';
    kpisEl.innerHTML = `
      <div class="tv-sum-item tv-sum-static tv-sum-progress-cell" data-hm-kpi="completion" title="오늘 진행률 ${m.pct}% · ${m.todayDone}/${m.todayTotal} 완료">
        <span class="tv-ring" role="img" aria-label="오늘 진행률 ${m.pct}%">
          <svg viewBox="0 0 64 64" aria-hidden="true"><circle class="tv-ring-bg" cx="32" cy="32" r="26"></circle><circle class="tv-ring-fg" cx="32" cy="32" r="26" pathLength="100" style="stroke-dasharray:100;stroke-dashoffset:${100 - m.pct}"></circle></svg>
          <b class="tv-ring-num">${m.pct}%</b>
        </span>
        <span class="tv-sum-col tv-sum-label">오늘 진행률<small>${m.todayDone} / ${m.todayTotal} 완료</small></span>
      </div>
      <button type="button" class="tv-sum-item" data-hm-kpi="today" title="오늘 위젯으로 이동 — 오늘 할 일 전체 ${m.todayTotal}개 · ${remainTxt}">
        <span class="tv-sum-ico" aria-hidden="true">${IC.sun}</span>
        <span class="tv-sum-col"><span class="tv-sum-label">오늘 할 일</span><span class="tv-sum-num">${m.todayTotal}</span><span class="tv-sum-sub">${remainTxt}</span></span>
      </button>
      <button type="button" class="tv-sum-item" data-hm-kpi="scheduled" title="예정 위젯으로 이동 — 다가오는 일정 ${m.upcoming.length}개">
        <span class="tv-sum-ico" aria-hidden="true">${IC.calendar}</span>
        <span class="tv-sum-col"><span class="tv-sum-label">다가오는 일정</span><span class="tv-sum-num">${m.upcoming.length}</span></span>
      </button>
      <button type="button" class="tv-sum-item" data-hm-kpi="projects" title="진행 중 프로젝트 위젯으로 이동">
        <span class="tv-sum-ico" aria-hidden="true">${IC.folder}</span>
        <span class="tv-sum-col"><span class="tv-sum-label">진행 중 프로젝트</span><span class="tv-sum-num">${m.projects.length}</span></span>
      </button>
      <button type="button" class="tv-sum-item" data-hm-kpi="overdue" title="이전 미완료 펼치기 — 실제 미완료 ${m.prevIncomplete.length}개">
        <span class="tv-sum-ico" aria-hidden="true">${IC.clock}</span>
        <span class="tv-sum-col"><span class="tv-sum-label">기한 초과</span><span class="tv-sum-num${m.prevIncomplete.length ? ' is-overdue' : ''}">${m.prevIncomplete.length}</span></span>
      </button>`;
  }

  /* --------------------------- 고정: 확인 필요 알림 ----------------------- */
  function alertHtml() {
    const st = store.getState();
    const notif = buildNotificationModel(st, store.today(), store.now());
    const due = notif.due || [];
    const count = due.length;
    if (!count) {
      return `<div class="tv-alert-inner is-empty" data-widget="questions"><span class="tv-alert-tag">${IC.bell} 확인 필요</span><span class="tv-alert-none">확인할 알림이 없어요</span></div>`;
    }
    if (questionIndex >= count) questionIndex = 0;
    if (questionIndex < 0) questionIndex = 0;
    const entry = due[questionIndex];
    const qid = entry.id;
    const choices = (entry.choices || []).slice(0, 3);
    const isTodayChoice = (c) => String(c).indexOf('오늘') !== -1;
    const btns = choices.map((c, i) => {
      if (i === 0 && isTodayChoice(c)) {
        return `<button type="button" class="tv-q-choice tv-q-primary" data-hm-qact="confirm" data-qid="${esc(qid)}" title="${esc(c)}">오늘로 확정</button>`;
      }
      return `<button type="button" class="tv-q-choice${i === 0 ? ' tv-q-primary' : ''}" data-hm-qact="answer" data-qid="${esc(qid)}" data-choice="${esc(c)}">${esc(c)}</button>`;
    }).join('');
    const taskHtml = entry.itemId
      ? `<button type="button" class="tv-q-task tv-q-task-link" data-hm-qact="item" data-id="${esc(entry.itemId)}" title="노드 캔버스에서 찾아가기">${esc(entry.itemTitle || '알림')}</button>`
      : `<span class="tv-q-task">${esc(entry.itemTitle || '알림')}</span>`;
    const isOpen = !!alertOpen;
    return `<div class="tv-alert-inner${isOpen ? ' is-open' : ''}" data-widget="questions" data-tq-id="${esc(qid)}">
      <span class="tv-alert-tag">${IC.bell} 확인 필요</span>
      <div class="tv-alert-main">
        <div class="tv-alert-line" data-hm-qact="toggle" role="button" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}" title="${isOpen ? '접기' : '눌러서 질문과 답변 보기'}">
          ${taskHtml}
          <p class="tv-q-text">${esc(entry.text || '')}</p>
          <span class="tv-alert-open-hint" aria-hidden="true">${isOpen ? '접기' : '답하기'}</span>
        </div>
        <div class="tv-alert-detail"${isOpen ? '' : ' hidden'}>
          ${choices.length ? `<div class="tv-q-choices">${btns}</div>` : ''}
          <div class="tv-q-custom-row">
            <button type="button" class="tv-q-link" data-hm-qact="custom-toggle" data-qid="${esc(qid)}" aria-expanded="${questionCustomOpen ? 'true' : 'false'}">직접 입력</button>
            <span class="tv-q-dot" aria-hidden="true">·</span>
            <button type="button" class="tv-q-link" data-hm-qact="snooze-toggle" data-qid="${esc(qid)}" aria-expanded="${questionSnoozeOpen ? 'true' : 'false'}">나중에 답하기</button>
          </div>
          ${questionCustomOpen || !choices.length
            ? `<form class="tv-q-form" data-hm-qfree="${esc(qid)}"><input type="text" class="tv-q-input" data-hm-qinput-free placeholder="답변을 입력하세요" aria-label="직접 답변" autocomplete="off" /><button type="submit" class="tv-q-choice tv-q-primary">답변</button></form>`
            : ''}
          ${questionSnoozeOpen
            ? `<div class="tv-q-snooze" role="group" aria-label="나중에 답하기">
                <button type="button" class="tv-q-choice" data-hm-qact="snooze" data-qid="${esc(qid)}" data-mode="1h">1시간 뒤</button>
                <button type="button" class="tv-q-choice" data-hm-qact="snooze" data-qid="${esc(qid)}" data-mode="3h">3시간 뒤</button>
                <button type="button" class="tv-q-choice" data-hm-qact="snooze" data-qid="${esc(qid)}" data-mode="tomorrow">내일 오전 9시</button>
              </div>`
            : ''}
        </div>
      </div>
      <div class="tv-alert-nav" role="group" aria-label="질문 이동">
        <button type="button" class="tv-alert-arrow" data-hm-qact="prev" aria-label="이전 질문" title="이전 질문"${questionIndex <= 0 ? ' disabled' : ''}>‹</button>
        <span class="tv-alert-pos" aria-label="질문 ${questionIndex + 1} / ${count}">${questionIndex + 1} / ${count}</span>
        <button type="button" class="tv-alert-arrow" data-hm-qact="next" aria-label="다음 질문" title="다음 질문"${questionIndex >= count - 1 ? ' disabled' : ''}>›</button>
      </div>
      <button type="button" class="tv-alert-chev" data-hm-qact="toggle" aria-label="${isOpen ? '질문 접기' : '질문 펼치기'}" aria-expanded="${isOpen ? 'true' : 'false'}" title="${isOpen ? '접기' : '펼치기'}">${isOpen ? '⌃' : '⌄'}</button>
    </div>`;
  }

  function renderAlert() {
    if (alertEl) alertEl.innerHTML = alertHtml();
    const badge = document.getElementById('tv-nav-alert-count');
    const n = buildNotificationModel(store.getState(), store.today(), store.now()).due.length;
    if (badge) { badge.textContent = String(n); badge.hidden = !n; }
  }

  /* ----------------------------- 좌측 내비게이션 -------------------------- */
  function parseChecklist(memo) {
    const lines = String(memo || '').split('\n');
    const items = [];
    lines.forEach((line, idx) => {
      const m = /^\s*- \[( |x|X)\] (.*)$/.exec(line);
      if (m) items.push({ idx, done: m[1].toLowerCase() === 'x', text: m[2] });
    });
    return { lines, items };
  }

  function noteRowHtml(n) {
    const open = expandedNote === n.id;
    const cl = parseChecklist(n.memo);
    const isChecklist = cl.items.length > 0;
    const checklistHtml = cl.items.map((it) => `<div class="hm-chk-row${it.done ? ' is-done' : ''}">
        <button type="button" class="hm-check${it.done ? ' is-on' : ''}" data-hm-act="note-check" data-id="${n.id}" data-line="${it.idx}" aria-label="${it.done ? '체크 해제' : '체크'}" title="${it.done ? '체크 해제' : '체크'}">${it.done ? '✓' : ''}</button>
        <span class="hm-chk-text">${esc(it.text)}</span>
      </div>`).join('');
    return `<div class="hm-note${open ? ' is-open' : ''}" data-note-id="${esc(n.id)}">
      <div class="hm-note-row">
        <button type="button" class="hm-note-toggle" data-hm-act="note-toggle" data-id="${esc(n.id)}" aria-expanded="${open ? 'true' : 'false'}" title="${esc(n.title)} — 열기/닫기">
          <span class="hm-note-name">${esc(n.title)}</span>
          <span class="hm-note-type">${isChecklist ? '체크리스트' : '텍스트'}</span>
        </button>
      </div>
      ${open ? `<div class="hm-note-edit">
        <input type="text" class="hm-note-title-input" data-hm-note-title="${esc(n.id)}" value="${esc(n.title)}" aria-label="메모 제목" autocomplete="off" />
        ${isChecklist ? `<div class="hm-chk-list">${checklistHtml}</div>` : ''}
        <form class="hm-chk-add" data-hm-checklist-add="${esc(n.id)}" autocomplete="off">
          <input type="text" class="hm-chk-add-input" placeholder="체크리스트 항목 추가" aria-label="체크리스트 항목 추가" autocomplete="off" />
          <button type="submit" class="hm-mini-btn" title="항목 추가">${IC.plus}</button>
        </form>
        <textarea class="hm-note-memo" data-hm-note-memo="${esc(n.id)}" rows="3" placeholder="메모 내용을 입력하세요 (자동 저장)" aria-label="메모 내용">${esc(n.memo || '')}</textarea>
        <div class="hm-note-actions">
          <button type="button" class="hm-mini-btn" data-hm-act="note-to-task" data-id="${esc(n.id)}" title="이 메모를 날짜 없는 실제 할 일(미정)로 전환">할 일로 전환</button>
          <button type="button" class="hm-mini-btn" data-hm-act="note-to-sticky" data-id="${esc(n.id)}" title="캔버스에 포스트잇으로 만들기">포스트잇으로</button>
          <button type="button" class="hm-mini-btn is-danger" data-hm-act="note-delete" data-id="${esc(n.id)}" title="메모 삭제">${IC.trash} 삭제</button>
        </div>
      </div>` : ''}
    </div>`;
  }

  function renderNav(m, st) {
    // 활성 상태 표시
    document.querySelectorAll('#home-nav [data-hm-nav]').forEach((b) => {
      const k = b.dataset.hmNav;
      b.classList.toggle('is-active', k === 'home');
      b.classList.toggle('is-open', !!navOpen[k]);
      b.setAttribute('aria-expanded', (k === 'projects' || k === 'notes' || k === 'archive') ? String(!!navOpen[k]) : 'false');
    });
    if (navProjectsEl) {
      navProjectsEl.hidden = !navOpen.projects;
      if (navOpen.projects) {
        const rows = m.projects.map((p) => `<button type="button" class="hm-nav-row" data-hm-act="nav-project" data-id="${esc(p.item.id)}" title="${esc(p.item.title)} — 캔버스에서 보기">
            <span class="hm-nav-row-title">${esc(p.item.title)}</span>
            <span class="hm-nav-row-meta">${p.total ? `${p.done}/${p.total} · ${p.pct}%` : '하위 없음'}</span>
          </button>`).join('');
        const doneRows = m.completedProjects.map((p) => `<button type="button" class="hm-nav-row is-done" data-hm-act="nav-project" data-id="${esc(p.item.id)}" title="${esc(p.item.title)} — 캔버스에서 보기">
            <span class="hm-nav-row-title">${esc(p.item.title)}</span>
            <span class="hm-nav-row-meta">완료 100%</span>
          </button>`).join('');
        navProjectsEl.innerHTML = (rows + doneRows) || '<div class="hm-nav-empty">진행 중인 프로젝트가 없어요.</div>';
      }
    }
    if (navNotesEl) {
      navNotesEl.hidden = !navOpen.notes;
      if (navOpen.notes) {
        const notes = Object.values(st.items || {})
          .filter((i) => i && i.type === 'note' && i.status !== 'archived' && i.status !== 'cancelled')
          .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) || String(a.title).localeCompare(String(b.title)));
        navNotesEl.innerHTML = `
          <div class="hm-note-add">
            <div class="hm-note-modes" role="group" aria-label="메모 종류">
              <button type="button" class="hm-mode-btn${noteAddMode === 'text' ? ' is-active' : ''}" data-hm-act="note-mode" data-mode="text" aria-pressed="${noteAddMode === 'text'}">텍스트</button>
              <button type="button" class="hm-mode-btn${noteAddMode === 'checklist' ? ' is-active' : ''}" data-hm-act="note-mode" data-mode="checklist" aria-pressed="${noteAddMode === 'checklist'}">체크리스트</button>
            </div>
            <form class="hm-note-add-form" data-hm-note-add autocomplete="off">
              <input type="text" class="hm-note-add-input" data-hm-note-new value="${esc(noteDraft)}" placeholder="${noteAddMode === 'checklist' ? '체크리스트 항목 입력 후 Enter' : '빠른 메모 입력 후 Enter'}" aria-label="새 메모" autocomplete="off" />
              <button type="submit" class="hm-mini-btn hm-mini-primary" title="메모 추가">${IC.plus}</button>
            </form>
          </div>
          <div class="hm-note-list">${notes.length ? notes.map(noteRowHtml).join('') : '<div class="hm-nav-empty">적어둔 메모가 없어요.</div>'}</div>`;
      }
    }
    if (navArchiveEl) {
      navArchiveEl.hidden = !navOpen.archive;
      if (navOpen.archive) {
        const archived = m.archivedProjects.slice().sort((a, b) => String(b.archivedAt || '').localeCompare(String(a.archivedAt || '')));
        const rowsArchived = archived.map((p) => {
          const pr = getProjectProgress(st, p.id) || { done: 0, total: 0, pct: 0 };
          return `<div class="hm-nav-row hm-arch-row">
            <span class="hm-nav-row-title">${esc(p.title)}</span>
            <span class="hm-nav-row-meta">보관 · ${pr.total ? `${pr.done}/${pr.total}` : '0/0'}</span>
            <button type="button" class="hm-mini-btn" data-hm-act="archive-restore" data-id="${esc(p.id)}" title="보관함에서 꺼내기">복원</button>
          </div>`;
        }).join('');
        const rowsDone = m.completedProjects.map((p) => `<div class="hm-nav-row hm-arch-row">
            <span class="hm-nav-row-title">${esc(p.item.title)}</span>
            <span class="hm-nav-row-meta">완료 100% · ${p.done}/${p.total}</span>
            <button type="button" class="hm-mini-btn" data-hm-act="archive-put" data-id="${esc(p.item.id)}" title="완료 프로젝트 보관하기">보관하기</button>
          </div>`).join('');
        navArchiveEl.innerHTML = (rowsDone + rowsArchived) || '<div class="hm-nav-empty">보관하거나 완료한 프로젝트가 없어요.</div>';
      }
    }
  }

  /* ------------------------------ 위젯 HTML ------------------------------- */
  function hmRow(it, opts) {
    const o = opts || {};
    const done = it.status === 'done';
    const due = effectiveDueAt(it);
    const dateHtml = o.showDate && due ? `<span class="hm-item-date">${esc(shortDate(due))}</span>` : '';
    return `<li class="hm-item${done ? ' is-done' : ''}" data-hm-item="${esc(it.id)}">
      <button type="button" class="hm-check${done ? ' is-on' : ''}" data-hm-act="check" data-id="${esc(it.id)}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>
      <button type="button" class="hm-item-title" data-hm-act="title" data-id="${esc(it.id)}" title="${esc(it.title)} — 완료 전환">${esc(it.title)}</button>
      ${it.important ? `<span class="hm-star" title="중요" aria-label="중요">${IC.star}</span>` : ''}
      ${dateHtml}
      <button type="button" class="hm-item-edit" data-hm-act="edit" data-id="${esc(it.id)}" title="상세 편집" aria-label="상세 편집">${IC.edit}</button>
    </li>`;
  }
  function shortDate(d) {
    const p = String(d || '').split('-').map(Number);
    if (p.length < 3) return String(d || '');
    const wd = '일월화수목금토'[new Date(p[0], p[1] - 1, p[2]).getDay()];
    return `${p[1]}/${p[2]} ${wd}`;
  }
  function dateBlock(d) {
    const p = String(d || '').split('-').map(Number);
    if (p.length < 3) return { num: String(d || ''), wk: '' };
    const wd = '일월화수목금토'[new Date(p[0], p[1] - 1, p[2]).getDay()];
    return { num: String(p[2]).padStart(2, '0'), wk: wd };
  }
  function quickFormHtml(key) {
    if (!hmQuick || hmQuick.key !== key) return '';
    const dateInput = key === 'scheduled'
      ? `<input type="date" class="hm-quick-date" data-hm-qdate="${key}" value="${esc(hmQuick.date || '')}" aria-label="예정 날짜" title="예정 날짜" />`
      : '';
    return `<form class="hm-quick-form" data-hm-qform="${key}" autocomplete="off">
      <input type="text" class="hm-quick-input" data-hm-qinput="${key}" value="${esc(hmQuick.draft || '')}" placeholder="${key === 'today' ? '오늘 할 일 추가' : key === 'scheduled' ? '예정 작업 추가' : '날짜 없는 할 일 추가'}" aria-label="${esc(WS_WIDGET_TITLE[key])} 작업 빠른 추가" autocomplete="off" />
      ${dateInput}
      <button type="submit" class="hm-quick-submit">추가</button>
      <button type="button" class="hm-quick-cancel" data-hm-act="quick-cancel" aria-label="취소" title="취소">✕</button>
    </form>`;
  }

  function bodyHtml(key, m) {
    if (key === 'today') {
      const list = m.todayList;
      const rows = list.map((it) => hmRow(it, {})).join('');
      const prevRows = m.prevIncomplete.map((it) => hmRow(it, { showDate: true })).join('');
      return `<div class="hm-progress-row"><div class="hm-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${m.pct}" aria-label="오늘 진행률 ${m.pct}%"><i style="width:${m.pct}%"></i></div><span class="hm-progress-txt">완료 ${m.todayDone}/${m.todayTotal}</span></div>
        ${quickFormHtml('today')}
        <ul class="hm-list">${rows}</ul>
        ${list.length ? '' : '<div class="hm-empty">오늘 할 일이 없어요.</div>'}
        ${m.prevIncomplete.length ? `<div class="hm-prev-block">
          <button type="button" class="hm-prev-toggle" data-hm-act="toggle-prev" aria-expanded="${hmPrevOpen ? 'true' : 'false'}" title="이전 미완료 작업 펼치기/접기">${IC.clock}<span>이전 미완료 ${m.prevIncomplete.length}</span><span class="hm-prev-chev" aria-hidden="true">${hmPrevOpen ? '⌃' : '⌄'}</span></button>
          ${hmPrevOpen ? `<ul class="hm-list hm-prev-list">${prevRows}</ul>` : ''}
        </div>` : ''}`;
    }
    if (key === 'scheduled') {
      const groups = new Map();
      for (const it of m.upcoming) {
        const d = effectiveDueAt(it);
        if (!d) continue;
        if (!groups.has(d)) groups.set(d, []);
        groups.get(d).push(it);
      }
      const dates = Array.from(groups.keys()).sort();
      if (!dates.length) return `${quickFormHtml('scheduled')}<div class="hm-empty">예정된 작업이 없어요.</div>`;
      const blocks = dates.map((d) => {
        const db = dateBlock(d);
        return `<div class="hm-date-group">
          <div class="hm-date-box" title="${esc(d)}" aria-label="${esc(shortDate(d))}"><b>${esc(db.num)}</b><span>${esc(db.wk)}</span></div>
          <ul class="hm-list">${groups.get(d).map((it) => hmRow(it, {})).join('')}</ul>
        </div>`;
      }).join('');
      return `${quickFormHtml('scheduled')}${blocks}`;
    }
    if (key === 'unscheduled') {
      const rows = m.undated.map((it) => hmRow(it, {})).join('');
      return `${quickFormHtml('unscheduled')}
        <ul class="hm-list">${rows}</ul>
        ${m.undated.length ? '' : '<div class="hm-empty">날짜 미정 작업이 없어요.</div>'}
        <button type="button" class="hm-quick-add" data-hm-act="quick-add" data-key="unscheduled" title="미정 작업 빠른 추가">＋ 빠른 추가</button>`;
    }
    if (key === 'projects') {
      if (!m.projects.length) return `${quickFormHtml('projects')}<div class="hm-empty">진행 중인 프로젝트가 없어요.</div>`;
      const cards = m.projects.map((p) => {
        const dday = p.dueDays == null ? '' : p.dueDays < 0 ? `D+${-p.dueDays}` : p.dueDays === 0 ? 'D-DAY' : `D-${p.dueDays}`;
        return `<button type="button" class="hm-proj-card" data-hm-act="project-open" data-id="${esc(p.item.id)}" title="${esc(p.item.title)} — 캔버스에서 보기">
          <span class="hm-proj-top"><span class="hm-proj-ico" aria-hidden="true">${IC.folder}</span><span class="hm-proj-name">${esc(p.item.title)}</span><span class="hm-proj-pct">${p.pct}%</span></span>
          <span class="hm-proj-bar"><i style="width:${p.pct}%"></i></span>
          <span class="hm-proj-meta">${p.total ? `${p.done}/${p.total} 완료` : '하위 작업 없음'}${dday ? ` · <b>${dday}</b>` : ''}</span>
        </button>`;
      }).join('');
      return `${quickFormHtml('projects')}<div class="hm-proj-grid">${cards}</div>`;
    }
    if (key === 'calendar') return `<div class="tw tw-cal" data-tw-cal>${twCalendarHtml()}</div>`.replace('data-tw-cal>', 'data-tw-cal>');
    if (key === 'timer') return twTimerHtml();
    if (key === 'stopwatch') return twStopwatchHtml();
    return '';
  }

  function buildWidgetEl(key, w, opts) {
    const o = opts || {};
    const docked = !!w.docked;
    const collapsed = !!w.collapsed;
    const countMap = {
      today: model.todayTotal, scheduled: model.upcoming.length, unscheduled: model.undated.length, projects: model.projects.length,
    };
    const count = countMap[key];
    const el = document.createElement('article');
    el.className = `hm-widget hm-w-${key}${collapsed ? ' is-collapsed' : ''}${w.locked ? ' is-locked' : ''}${w.autoH ? ' is-autoh' : ' is-manualh'}${multiSel.has(key) ? ' is-multi-sel' : ''}${docked ? ' is-docked' : ''}`;
    el.dataset.hmWidget = key;
    el.tabIndex = 0;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', `${WS_WIDGET_TITLE[key] || key} 위젯`);
    el.dataset.docked = docked ? '1' : '0';
    const quickable = key === 'today' || key === 'scheduled' || key === 'unscheduled' || key === 'projects';
    el.innerHTML = `<header class="hm-w-head" data-hm-drag="1">
        <span class="hm-w-ico" aria-hidden="true">${WIDGET_ICON[key] || IC.folder}</span>
        <h3 class="hm-w-title">${esc(WS_WIDGET_TITLE[key] || key)}</h3>
        ${count != null ? `<span class="hm-w-count" title="전체 ${count}개">${count}</span>` : ''}
        <span class="hm-w-tools">
          ${quickable ? `<button type="button" class="hm-w-btn" data-hm-act="quick-add" data-key="${key}" aria-label="${esc(WS_WIDGET_TITLE[key])}에 추가" title="작업 추가">${IC.plus}</button>` : ''}
          <button type="button" class="hm-w-btn hm-w-lock${w.locked ? ' is-on' : ''}" data-hm-act="lock" data-key="${key}" aria-label="${w.locked ? '위치 잠금 해제' : '위치 잠금'}" title="${w.locked ? '위치 잠금 해제' : '위치 잠금'}" aria-pressed="${w.locked ? 'true' : 'false'}">${w.locked ? IC.lock : IC.unlock}</button>
          <button type="button" class="hm-w-btn" data-hm-act="more" data-key="${key}" aria-label="더보기" title="더보기" aria-haspopup="menu">${IC.more}</button>
        </span>
      </header>
      ${collapsed ? '' : `<div class="hm-w-body">${bodyHtml(key, model)}</div>`}
      ${!docked ? `<div class="hm-resize-handle hm-rz-left" data-hm-resize="w" aria-hidden="true" title="드래그해서 너비 조절"></div>
        <div class="hm-resize-handle hm-rz-right" data-hm-resize="e" aria-hidden="true" title="드래그해서 너비 조절"></div>
        <div class="hm-resize-handle hm-rz-bottom" data-hm-resize="s" aria-hidden="true" title="드래그해서 높이 조절 · 더블클릭하면 내용에 맞춤"></div>
        <div class="hm-resize-corner" data-hm-resize="se" aria-hidden="true" title="드래그해서 크기 조절"></div>` : ''}`;
    return el;
  }

  function mountDockTree(tree, panels, path) {
    const p = path || '';
    if (typeof tree === 'string') return panels[tree] || null;
    if (!tree) return null;
    const split = document.createElement('div');
    split.className = `hm-dock-split axis-${tree.axis}`;
    split.dataset.hmPath = p;
    const a = document.createElement('div'); a.className = 'hm-dock-cell';
    const b = document.createElement('div'); b.className = 'hm-dock-cell';
    a.style.flex = `${tree.ratio} 1 0px`;
    b.style.flex = `${1 - tree.ratio} 1 0px`;
    const na = mountDockTree(tree.a, panels, `${p}a`);
    const nb = mountDockTree(tree.b, panels, `${p}b`);
    if (na) a.appendChild(na);
    if (nb) b.appendChild(nb);
    const sep = document.createElement('div');
    sep.className = `hm-dock-sep axis-${tree.axis}`;
    sep.dataset.hmSep = '1';
    sep.dataset.hmAxis = tree.axis;
    sep.dataset.hmPath = p;
    sep.setAttribute('role', 'separator');
    sep.setAttribute('aria-orientation', tree.axis === 'x' ? 'vertical' : 'horizontal');
    sep.title = '드래그해서 양쪽 패널 크기 조절';
    split.append(a, sep, b);
    return split;
  }

  function renderWidgets(ws) {
    layerEl.innerHTML = '';
    if (dockRightEl) dockRightEl.innerHTML = '';
    if (dockBottomEl) dockBottomEl.innerHTML = '';
    const panels = {};
    for (const key of HOME_WIDGET_KEYS) {
      const w = ws.widgets[key];
      if (!w) continue;
      const el = buildWidgetEl(key, w);
      if (w.docked && (w.dockSide === 'right' || w.dockSide === 'bottom')) {
        panels[key] = el;
      } else {
        el.style.left = `${Math.round(w.x)}px`;
        el.style.top = `${Math.round(w.y)}px`;
        el.style.width = `${Math.round(w.w)}px`;
        if (!w.collapsed && !w.autoH) el.style.height = `${Math.max(widgetMinH(key), w.h)}px`;
        layerEl.appendChild(el);
      }
    }
    for (const side of ['right', 'bottom']) {
      const elD = side === 'right' ? dockRightEl : dockBottomEl;
      const resizer = side === 'right' ? dockRightResizer : dockBottomResizer;
      const order = ws.dock[side].order.filter((k) => ws.widgets[k] && ws.widgets[k].docked && ws.widgets[k].present !== false);
      if (!elD) continue;
      elD.hidden = order.length === 0;
      if (resizer) resizer.hidden = order.length === 0;
      if (order.length) {
        elD.classList.toggle('has-split', !!ws.dock[side].tree && typeof ws.dock[side].tree !== 'string');
        if (side === 'right') elD.style.width = `${ws.dock[side].size}px`;
        else elD.style.height = `${ws.dock[side].size}px`;
        let effectiveTree = pruneDockTree(ws.dock[side].tree, order);
        if (!effectiveTree) effectiveTree = null;
        if (!effectiveTree) {
          for (const k of order) { if (panels[k]) elD.appendChild(panels[k]); }
        } else {
          // 트리에 없지만 도킹된 위젯이 있으면 순서대로 뒤에 붙인다
          const node = mountDockTree(effectiveTree, panels, '');
          if (node) elD.appendChild(node);
          for (const k of order) if (!dockLeaves(effectiveTree).includes(k) && panels[k]) elD.appendChild(panels[k]);
        }
      }
    }
    requestAnimationFrame(() => {
      updateLayerHeight();
      applyTimeUpdates();
      if (hmQuick) {
        const inp = root.querySelector(`[data-hm-qinput="${hmQuick.key}"]`);
        if (inp && inp.focus && document.activeElement !== inp) inp.focus();
      }
    });
  }

  function updateLayerHeight() {
    if (!layerEl) return;
    let maxBottom = 0;
    layerEl.querySelectorAll('.hm-widget').forEach((el) => {
      const top = parseFloat(el.style.top) || 0;
      maxBottom = Math.max(maxBottom, top + (el.offsetHeight || 120));
    });
    layerEl.style.height = `${Math.max(200, Math.round(maxBottom + 32))}px`;
  }
  function applyTimeUpdates() {
    if (typeof document === 'undefined') return;
    // 타이머/스톱워치 표시·캘린더 갱신은 timewidgets 가 담당하지만, 새로 그린 DOM에는 값이 이미 들어가 있다.
    twRefreshCalendars();
  }

  /* --------------------------- 기본 배치(최초/초기화) --------------------- */
  function packDefaults(ws) {
    const keys = HOME_WIDGET_KEYS;
    const measure = (k) => {
      const el = layerEl.querySelector(`.hm-widget[data-hm-widget="${k}"]`);
      return el ? Math.max(60, el.offsetHeight || 160) : 160;
    };
    const availW = Math.max(320, layerEl.clientWidth || canvasEl.clientWidth || 900);
    const nCols = availW >= 980 ? 3 : 2;
    const colW = Math.max(240, Math.floor((availW - GAP * (nCols - 1)) / nCols));
    const rows = nCols === 3
      ? [[['today', 1], ['scheduled', 1], ['unscheduled', 1]], [['projects', 2], ['calendar', 1]], [['timer', 1], ['stopwatch', 1]]]
      : [[['today', 1], ['scheduled', 1]], [['unscheduled', 1], ['calendar', 1]], [['projects', 2]], [['timer', 1], ['stopwatch', 1]]];
    let y = 0;
    const patch = {};
    for (const row of rows) {
      let col = 0;
      let rowH = 0;
      for (const [key, span] of row) {
        if (!keys.includes(key)) continue;
        const w = span * colW + (span - 1) * GAP;
        const x = col * (colW + GAP);
        patch[key] = { x, y, w, autoH: true };
        rowH = Math.max(rowH, measure(key));
        col += span;
      }
      y += rowH + GAP;
    }
    const any = Object.keys(patch).length;
    if (!any) return;
    store.setHomeWidgetPositions(patch, { label: '홈 위젯 기본 배치', history: false });
  }

  /* ------------------------------ 렌더 진입점 ----------------------------- */
  function render() {
    if (!root) return;
    if (drag) return;
    const st = store.getState();
    const today = store.today();
    model = buildModel(st, today);
    const ws = hmNorm(st.settings.homeWorkspace);
    renderKpis(model);
    renderAlert();
    renderNav(model, st);
    renderWidgets(ws);
    if (!ws.placed && !packScheduled) {
      packScheduled = true;
      requestAnimationFrame(() => {
        packScheduled = false;
        const ws2 = hmNorm(store.getState().settings.homeWorkspace);
        if (!ws2.placed) packDefaults(ws2);
      });
    }
    // 현재 날짜 표시(숨김 h1) 갱신
    const dateEl = document.getElementById('today-date');
    if (dateEl) dateEl.textContent = dateHeading(today);
  }

  function dateHeading(today) {
    const p = String(today || '').split('-').map(Number);
    if (p.length < 3) return today || '';
    const wd = '일월화수목금토'[new Date(p[0], p[1] - 1, p[2]).getDay()];
    return `${p[1]}월 ${p[2]}일 ${wd}요일`;
  }

  function flashWidget(key) {
    let el = root.querySelector(`.hm-widget[data-hm-widget="${key}"]`);
    if (!el) return;
    if (el.scrollIntoView) {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { el.scrollIntoView(); }
    }
    el.classList.remove('hm-flash');
    void el.offsetWidth;
    el.classList.add('hm-flash');
    setTimeout(() => el.classList.remove('hm-flash'), 1100);
  }

  /* --------------------------- 위젯 메뉴(더보기/우클릭) -------------------- */
  function menuItemsHtml(key) {
    const ws = hmNorm(store.getState().settings.homeWorkspace);
    const w = ws.widgets[key];
    if (!w) return '';
    const canCanvas = key === 'calendar' || key === 'timer' || key === 'stopwatch';
    return `
      <button type="button" class="hm-menu-item" role="menuitem" data-hm-act="lock" data-key="${key}">${w.locked ? '위치 잠금 해제' : '위치 잠금'}</button>
      <button type="button" class="hm-menu-item" role="menuitem" data-hm-act="collapse" data-key="${key}">${w.collapsed ? '펼치기' : '접기'}</button>
      <div class="hm-menu-sep" role="separator"></div>
      ${w.docked ? `<button type="button" class="hm-menu-item" role="menuitem" data-hm-act="undock" data-key="${key}">자유 배치로 꺼내기</button>` : `<button type="button" class="hm-menu-item" role="menuitem" data-hm-act="dock" data-side="right" data-key="${key}">오른쪽에 도킹</button>
      <button type="button" class="hm-menu-item" role="menuitem" data-hm-act="dock" data-side="bottom" data-key="${key}">하단에 도킹</button>`}
      ${canCanvas ? `<div class="hm-menu-sep" role="separator"></div><button type="button" class="hm-menu-item" role="menuitem" data-hm-act="canvas-show" data-key="${key}">캔버스에도 표시</button>` : ''}`;
  }

  function openWidgetMenu(key, x, y) {
    if (!menuEl) return;
    menuKey = key;
    menuEl.innerHTML = menuItemsHtml(key);
    menuEl.hidden = false;
    const vw = window.innerWidth || 1200, vh = window.innerHeight || 800;
    const mw = menuEl.offsetWidth || 170, mh = menuEl.offsetHeight || 200;
    menuEl.style.left = `${Math.max(8, Math.min(vw - mw - 8, x))}px`;
    menuEl.style.top = `${Math.max(8, Math.min(vh - mh - 8, y))}px`;
  }
  function closeMenu() {
    if (menuEl) menuEl.hidden = true;
    menuKey = null;
  }

  /* ------------------------------ 스냅·가이드 ----------------------------- */
  function freeRects(excludeSet) {
    const out = [];
    layerEl.querySelectorAll('.hm-widget').forEach((el) => {
      const k = el.dataset.hmWidget;
      if (!k || (excludeSet && excludeSet.has(k))) return;
      const r = widgetRectFromDom(el);
      if (r) out.push(r);
    });
    return out;
  }
  function widgetRectFromDom(el) {
    const x = parseFloat(el.style.left);
    const y = parseFloat(el.style.top);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y, w: el.offsetWidth || 300, h: el.offsetHeight || 120 };
  }
  function showGuides(snap) {
    if (!guidesEl) return;
    const vs = guidesEl.querySelectorAll('.sg-v');
    const hs = guidesEl.querySelectorAll('.sg-h');
    const vx = (snap && snap.vx) || [];
    const hy = (snap && snap.hy) || [];
    for (let i = 0; i < vs.length; i += 1) {
      if (vx[i] != null) { vs[i].style.display = 'block'; vs[i].style.left = `${Math.round(vx[i])}px`; }
      else vs[i].style.display = 'none';
    }
    for (let i = 0; i < hs.length; i += 1) {
      if (hy[i] != null) { hs[i].style.display = 'block'; hs[i].style.top = `${Math.round(hy[i])}px`; }
      else hs[i].style.display = 'none';
    }
  }
  function hideGuides() {
    if (!guidesEl) return;
    guidesEl.querySelectorAll('i').forEach((i) => { i.style.display = 'none'; });
  }

  /* ------------------------------ 도킹 미리보기 --------------------------- */
  function stageRects() {
    const canvasR = canvasEl.getBoundingClientRect();
    const dr = dockRightEl && !dockRightEl.hidden ? dockRightEl.getBoundingClientRect() : null;
    const db = dockBottomEl && !dockBottomEl.hidden ? dockBottomEl.getBoundingClientRect() : null;
    return { canvasR, dr, db };
  }
  function dockTargetAt(clientX, clientY, draggedKey) {
    const { canvasR, dr, db } = stageRects();
    const inside = (r) => r && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
    // 이미 도킹된 패널 위 → 그 패널 기준 상대 위치 삽입
    for (const [side, panel] of [['right', dockRightEl], ['bottom', dockBottomEl]]) {
      if (!panel || panel.hidden) continue;
      const panelR = panel.getBoundingClientRect();
      if (!inside(panelR)) continue;
      const widgets = Array.from(panel.querySelectorAll('.hm-widget'));
      for (const wEl of widgets) {
        if (wEl.dataset.hmWidget === draggedKey) continue;
        const r = wEl.getBoundingClientRect();
        if (inside(r)) return { side, anchor: wEl.dataset.hmWidget, edge: dockPanelEdge(r, clientX, clientY), rect: r };
      }
      // 패널 빈 영역 → 마지막 위젯 뒤에 붙인다
      const last = widgets.filter((x) => x.dataset.hmWidget !== draggedKey).pop();
      return { side, anchor: last ? last.dataset.hmWidget : null, edge: side === 'right' ? 'bottom' : 'right', rect: panelR };
    }
    const zone = DOCK_ZONE;
    const nearRight = canvasR.right - clientX <= zone && clientX <= canvasR.right + 4;
    const nearBottom = canvasR.bottom - clientY <= zone && clientY <= canvasR.bottom + 4;
    if (nearRight && nearBottom) {
      return (canvasR.right - clientX) <= (canvasR.bottom - clientY)
        ? { side: 'right', anchor: null, edge: 'bottom', rect: null }
        : { side: 'bottom', anchor: null, edge: 'right', rect: null };
    }
    if (nearRight) return { side: 'right', anchor: null, edge: 'bottom', rect: null };
    if (nearBottom) return { side: 'bottom', anchor: null, edge: 'right', rect: null };
    return null;
  }
  function showDockPreview(target) {
    if (!dockPreviewEl || !target) return;
    const { side, edge, rect } = target;
    dockPreviewEl.hidden = false;
    dockPreviewEl.className = `hm-dock-preview is-${side}`;
    let r;
    if (rect) {
      const horizontal = edge === 'left' || edge === 'right';
      r = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      if (horizontal) { r.width *= 0.5; if (edge === 'right') r.left += r.width; }
      else { r.height *= 0.5; if (edge === 'bottom') r.top += r.height; }
    } else if (side === 'right') {
      const sr = stageEl.getBoundingClientRect();
      const ws = hmNorm(store.getState().settings.homeWorkspace);
      const wT = Math.min(ws.dock.right.size, sr.width * 0.46);
      r = { left: sr.right - wT, top: sr.top, width: wT, height: sr.height };
    } else {
      const sr = stageEl.getBoundingClientRect();
      const ws = hmNorm(store.getState().settings.homeWorkspace);
      const hT = Math.min(ws.dock.bottom.size, sr.height * 0.42);
      r = { left: sr.left, top: sr.bottom - hT, width: sr.width, height: hT };
    }
    Object.assign(dockPreviewEl.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    dockPreviewEl.textContent = `${side === 'right' ? '오른쪽' : '하단'} · ${{ left: '왼쪽에 삽입', right: '오른쪽에 삽입', top: '위에 삽입', bottom: '아래에 삽입' }[edge]}`;
  }
  function hideDockPreview() { if (dockPreviewEl) dockPreviewEl.hidden = true; }

  /* ------------------------------ 드래그 이동 ----------------------------- */
  function onHeadPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('button, input, select, textarea, a, form')) return;
    const head = t.closest('.hm-w-head');
    if (!head) return;
    const wEl = head.closest('.hm-widget');
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    const ws = hmNorm(store.getState().settings.homeWorkspace);
    const w = ws.widgets[key];
    if (!w) return;

    // 다중 선택(Shift+클릭 또는 터치 다중 선택 모드) — 잠금 위젯은 선택 제외
    const additive = e.shiftKey || multiMode;
    if (additive && !w.locked) {
      if (multiSel.has(key)) multiSel.delete(key);
      else multiSel.add(key);
      wEl.classList.toggle('is-multi-sel', multiSel.has(key));
      if (!multiSel.has(key)) return;
    } else if (!w.locked && multiSel.size && !multiSel.has(key)) {
      multiSel.clear();
      multiSel.add(key);
      layerEl.querySelectorAll('.hm-widget.is-multi-sel').forEach((x) => x.classList.remove('is-multi-sel'));
      wEl.classList.add('is-multi-sel');
    }

    // 도킹된 위젯: 캔버스로 끌어내면 자유 배치로 꺼낸다
    if (w.docked) {
      startDockDragOut(e, key, wEl, ws);
      return;
    }
    if (w.locked) return;
    const keys = multiSel.size > 1 && multiSel.has(key) ? Array.from(multiSel).filter((k) => { const ww = ws.widgets[k]; return ww && !ww.locked && !ww.docked; }) : [key];
    const starts = new Map();
    for (const k of keys) {
      const el = layerEl.querySelector(`.hm-widget[data-hm-widget="${k}"]`);
      if (!el) continue;
      const x = parseFloat(el.style.left) || 0;
      const y = parseFloat(el.style.top) || 0;
      starts.set(k, { x, y, w: el.offsetWidth || ws.widgets[k].w, h: el.offsetHeight || ws.widgets[k].h, el });
    }
    if (!starts.has(key)) return;
    drag = {
      type: 'move', primary: key, keys: Array.from(starts.keys()), starts,
      pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
      moved: false, dockTarget: null, wasMultiSel: multiSel.has(key),
    };
    e.preventDefault();
    try { head.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  }

  function startDockDragOut(e, key, wEl, ws) {
    const rect = wEl.getBoundingClientRect();
    const ghost = wEl.cloneNode(true);
    ghost.classList.add('hm-drag-ghost');
    ghost.classList.remove('is-docked');
    Object.assign(ghost.style, { position: 'fixed', left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`, margin: '0', zIndex: '1200', pointerEvents: 'none' });
    document.body.appendChild(ghost);
    wEl.style.opacity = '0.35';
    drag = {
      type: 'dockout', primary: key, keys: [key], ghost, sourceEl: wEl,
      pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY,
      offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top, moved: false,
      w: ws.widgets[key].w || 320,
    };
    e.preventDefault();
    try { wEl.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  }

  function onWindowPointerMove(e) {
    if (dockDrag) { onDockResizeMove(e); return; }
    if (!drag) return;
    if (drag.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;

    if (drag.type === 'dockout') {
      if (drag.ghost) {
        drag.ghost.style.left = `${e.clientX - drag.offsetX}px`;
        drag.ghost.style.top = `${e.clientY - drag.offsetY}px`;
      }
      return;
    }
    if (drag.type === 'resize') {
      const d = drag;
      const key = d.primary;
      const start = d.starts.get(key);
      let x = start.x, y = start.y, w = start.w, h = start.h;
      const minW = widgetMinW(key), minH = widgetMinH(key);
      if (d.dir === 'e') w = Math.max(minW, start.w + dx);
      else if (d.dir === 'w') { w = Math.max(minW, start.w - dx); x = start.x + (start.w - w); }
      else if (d.dir === 's') h = Math.max(minH, start.h + dy);
      else if (d.dir === 'se') { w = Math.max(minW, start.w + dx); h = Math.max(minH, start.h + dy); }
      const others = freeRects(new Set([key]));
      const snap = computeResizeSnap({ x, y, w, h }, d.dir === 'e' ? 'e' : d.dir === 'w' ? 'w' : d.dir === 's' ? 's' : 'se', others, { threshold: SNAP_PX, gap: GAP });
      if ((d.dir === 'e' || d.dir === 'se') && w + snap.dw >= minW) w += snap.dw;
      if (d.dir === 'w') { const nx = x + snap.dx; const nw = w - snap.dx; if (nw >= minW) { x = nx; w = nw; } }
      if ((d.dir === 's' || d.dir === 'se') && h + snap.dh >= minH) h += snap.dh;
      d.cur = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
      const el = start.el;
      el.style.left = `${d.cur.x}px`;
      el.style.width = `${d.cur.w}px`;
      if (d.dir === 's' || d.dir === 'se') {
        el.classList.remove('is-autoh');
        el.classList.add('is-manualh');
        el.style.height = `${d.cur.h}px`;
      }
      showGuides(snap);
      return;
    }
    // move — 스냅 기준 사각형은 대표 위젯
    const start = drag.starts.get(drag.primary);
    const others = freeRects(new Set(drag.keys));
    const proposed = { x: start.x + dx, y: start.y + dy, w: start.w, h: start.h };
    const snap = computeRectSnap(proposed, others, { threshold: SNAP_PX, gap: GAP });
    const sdx = (drag.dockTarget ? 0 : snap.dx);
    const sdy = (drag.dockTarget ? 0 : snap.dy);
    drag.lastDx = dx + sdx;
    drag.lastDy = dy + sdy;
    for (const k of drag.keys) {
      const s = drag.starts.get(k);
      if (!s) continue;
      s.el.style.left = `${Math.round(s.x + drag.lastDx)}px`;
      s.el.style.top = `${Math.round(s.y + drag.lastDy)}px`;
    }
    showGuides(snap);
    // 도킹 대상(단일 선택 이동일 때)
    if (drag.keys.length === 1) {
      const target = dockTargetAt(e.clientX, e.clientY, drag.primary);
      const changed = (target && !drag.dockTarget) || (!target && drag.dockTarget) || (target && drag.dockTarget && (target.side !== drag.dockTarget.side || target.anchor !== drag.dockTarget.anchor || target.edge !== drag.dockTarget.edge));
      drag.dockTarget = target;
      if (target) { showDockPreview(target); if (changed) { /* preview only */ } }
      else hideDockPreview();
    }
  }

  function onWindowPointerUp(e) {
    if (dockDrag) { finishDockResize(e); return; }
    if (!drag) return;
    if (drag.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    hideGuides();
    hideDockPreview();
    if (d.type === 'dockout') {
      if (d.ghost && d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
      if (d.sourceEl) d.sourceEl.style.opacity = '';
      if (!d.moved) { render(); return; }
      const cR = canvasEl.getBoundingClientRect();
      const inside = e.clientX >= cR.left && e.clientX <= cR.right && e.clientY >= cR.top && e.clientY <= cR.bottom;
      if (!inside) { render(); return; }
      const nx = Math.round((scrollEl ? scrollEl.scrollLeft : 0) + (e.clientX - cR.left) - d.offsetX);
      const ny = Math.round((scrollEl ? scrollEl.scrollTop : 0) + (e.clientY - cR.top) - d.offsetY);
      store.setHomeWidgetState(d.primary, { docked: false, dockSide: null, x: Math.max(0, nx), y: Math.max(0, ny) }, { label: '홈 위젯 도킹 해제' });
      return;
    }
    if (!d.moved) {
      // 클릭: 다중 선택 모드·Shift 에서 토글 상태 유지(단일 일반 클릭은 선택 해제)
      if (!(e.shiftKey || multiMode)) {
        if (multiSel.size) { multiSel.clear(); render(); }
      }
      return;
    }
    if (d.type === 'resize') {
      const cur = d.cur || {};
      const patch = { x: cur.x, y: cur.y, w: cur.w };
      if (d.dir === 's' || d.dir === 'se') { patch.h = cur.h; patch.autoH = false; }
      store.setHomeWidgetState(d.primary, patch, { label: '홈 위젯 크기 변경' });
      return;
    }
    // move drop
    if (d.dockTarget) {
      const s = d.starts.get(d.primary);
      store.setHomeWidgetState(d.primary, { docked: true, dockSide: d.dockTarget.side, dockSize: 0, x: Math.round(s.x), y: Math.round(s.y) }, { dockTarget: d.dockTarget, label: `${WS_WIDGET_TITLE[d.primary] || d.primary} 도킹` });
      return;
    }
    const patch = {};
    for (const k of d.keys) {
      const s = d.starts.get(k);
      if (!s) continue;
      patch[k] = { x: Math.round(s.x + (d.lastDx || 0)), y: Math.round(s.y + (d.lastDy || 0)) };
    }
    store.setHomeWidgetPositions(patch, { label: '홈 위젯 이동' });
  }

  /* ------------------------------ 리사이즈 시작 --------------------------- */
  function onResizePointerDown(e) {
    const handle = e.target && e.target.closest ? e.target.closest('[data-hm-resize]') : null;
    if (!handle) return;
    const wEl = handle.closest('.hm-widget');
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    const ws = hmNorm(store.getState().settings.homeWorkspace);
    const w = ws.widgets[key];
    if (!w || w.locked || w.docked) return;
    e.preventDefault();
    e.stopPropagation();
    const x = parseFloat(wEl.style.left) || 0;
    const y = parseFloat(wEl.style.top) || 0;
    drag = {
      type: 'resize', primary: key, keys: [key], dir: handle.dataset.hmResize,
      starts: new Map([[key, { x, y, w: wEl.offsetWidth || w.w, h: wEl.offsetHeight || w.h, el: wEl }]]),
      pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, moved: false,
    };
    try { handle.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  }

  /* --------------------------- 도크 경계선·전체 크기 ---------------------- */
  function onDockSepPointerDown(e) {
    const sep = e.target && e.target.closest ? e.target.closest('.hm-dock-sep[data-hm-sep]') : null;
    if (!sep) return;
    e.preventDefault();
    e.stopPropagation();
    const side = sep.closest('#hm-dock-right') ? 'right' : 'bottom';
    const split = sep.parentElement;
    const tree = hmNorm(store.getState().settings.homeWorkspace).dock[side].tree;
    if (!tree || typeof tree === 'string') return;
    dockDrag = {
      type: 'sep', side, axis: sep.dataset.hmAxis, split, sep, path: sep.dataset.hmPath || '',
      pointerId: e.pointerId,
    };
    try { sep.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  }
  function onDockResizeMove(e) {
    const d = dockDrag;
    if (!d || e.pointerId !== d.pointerId) return;
    if (d.type === 'sep') {
      const rect = d.split.getBoundingClientRect();
      let ratio = d.axis === 'x' ? (e.clientX - rect.left) / Math.max(1, rect.width) : (e.clientY - rect.top) / Math.max(1, rect.height);
      ratio = Math.max(0.15, Math.min(0.85, ratio));
      d.ratio = ratio;
      d.split.children[0].style.flex = `${ratio} 1 0px`;
      d.split.children[2].style.flex = `${1 - ratio} 1 0px`;
    } else if (d.type === 'size') {
      if (d.side === 'right') {
        const stageR = stageEl.getBoundingClientRect();
        const w = Math.max(WS_WIDGET_DEFAULT.dockMin, Math.min(stageR.width * 0.7, stageR.right - e.clientX));
        d.size = Math.round(w);
        (d.side === 'right' ? dockRightEl : dockBottomEl).style.width = `${d.size}px`;
      } else {
        const stageR = stageEl.getBoundingClientRect();
        const h = Math.max(WS_WIDGET_DEFAULT.dockMin, Math.min(stageR.height * 0.7, stageR.bottom - e.clientY));
        d.size = Math.round(h);
        (d.side === 'right' ? dockRightEl : dockBottomEl).style.height = `${d.size}px`;
      }
    }
  }
  function finishDockResize(e) {
    const d = dockDrag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    dockDrag = null;
    const st = store.getState();
    const ws = hmNorm(st.settings.homeWorkspace);
    if (d.type === 'sep' && d.ratio != null) {
      store.setHomeDockState(d.side, { tree: resizeDockTree(ws.dock[d.side].tree, d.path, d.ratio) }, { label: '홈 도킹 패널 크기 조절' });
    } else if (d.type === 'size' && d.size != null) {
      store.setHomeDockState(d.side, { size: d.size }, { label: '홈 도킹 영역 크기 조절' });
    }
  }
  function onDockOverallResizerDown(e, side) {
    e.preventDefault();
    e.stopPropagation();
    dockDrag = { type: 'size', side, pointerId: e.pointerId };
  }

  /* ------------------------------ 액션 처리 ------------------------------- */
  function quickSubmit(key, form) {
    const title = String((hmQuick && hmQuick.draft) || '').trim();
    if (!title) {
      const inp = root.querySelector(`[data-hm-qinput="${key}"]`);
      if (inp && inp.focus) inp.focus();
      return;
    }
    const today = store.today();
    let dueAt = null;
    let scheduledAt = null;
    if (key === 'today') dueAt = today;
    else if (key === 'scheduled') {
      const d = String((hmQuick && hmQuick.date) || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        if (ui.toast) ui.toast('예정 위젯은 날짜를 선택해 주세요.', 'warn');
        return;
      }
      dueAt = d;
    }
    const created = store.addItem({ title, type: 'task', category: 'life', dueAt, scheduledAt, source: 'manual' }, { label: `${WS_WIDGET_TITLE[key]} 위젯에 추가` });
    if (!created) return;
    hmQuick = null;
    if (ui.toast) ui.toast(`‘${title}’을(를) ${WS_WIDGET_TITLE[key]}에 추가했어요.`, 'success', {
      actionLabel: '실행 취소',
      onAction: () => { store.undo(); },
    });
  }

  function scheduleNoteSave(id, field, value) {
    const patch = notePending.get(id) || {};
    if (field === 'title') {
      if (String(value).trim() === '') return;
      patch.title = value;
    } else patch.memo = value;
    notePending.set(id, patch);
    if (noteTimers.has(id)) clearTimeout(noteTimers.get(id));
    noteTimers.set(id, setTimeout(() => {
      noteTimers.delete(id);
      const p = notePending.get(id);
      notePending.delete(id);
      if (p) store.updateItem(id, p, { label: '메모 편집' });
    }, 700));
  }

  function toggleNoteChecklistLine(noteId, lineIdx) {
    const it = store.getState().items[noteId];
    if (!it) return;
    const lines = String(it.memo || '').split('\n');
    const line = lines[lineIdx];
    const m = /^\s*- \[( |x|X)\] (.*)$/.exec(line || '');
    if (!m) return;
    lines[lineIdx] = `- [${m[1].toLowerCase() === 'x' ? ' ' : 'x'}] ${m[2]}`;
    store.updateItem(noteId, { memo: lines.join('\n') }, { label: '메모 체크리스트' });
  }

  function handleAct(actEl) {
    const act = actEl.dataset.hmAct;
    const key = actEl.dataset.key;
    const id = actEl.dataset.id;
    if (act === 'quick-add') {
      hmQuick = { key, draft: '', date: key === 'scheduled' ? addDays(store.today(), 1) : '' };
      render();
      return;
    }
    if (act === 'quick-cancel') { hmQuick = null; render(); return; }
    if (act === 'toggle-prev') { hmPrevOpen = !hmPrevOpen; render(); return; }
    if (act === 'check' || act === 'title') {
      if (id) store.toggleDone(id);
      return;
    }
    if (act === 'edit') { if (id && ui.openInlineEditor) ui.openInlineEditor(id, 'today'); return; }
    if (act === 'lock') {
      const ws = hmNorm(store.getState().settings.homeWorkspace);
      const w = ws.widgets[key];
      if (w) store.setHomeWidgetState(key, { locked: !w.locked }, { label: w.locked ? '위젯 위치 잠금 해제' : '위젯 위치 잠금' });
      closeMenu();
      return;
    }
    if (act === 'collapse') {
      const ws = hmNorm(store.getState().settings.homeWorkspace);
      const w = ws.widgets[key];
      if (w) store.setHomeWidgetState(key, { collapsed: !w.collapsed }, { label: w.collapsed ? '위젯 펼치기' : '위젯 접기' });
      closeMenu();
      return;
    }
    if (act === 'more') {
      const rect = actEl.getBoundingClientRect();
      openWidgetMenu(key, rect.right - 180, rect.bottom + 6);
      return;
    }
    if (act === 'dock') {
      const side = actEl.dataset.side;
      const ws = hmNorm(store.getState().settings.homeWorkspace);
      const order = ws.dock[side].order.filter((k) => k !== key);
      const anchor = order.length ? order[order.length - 1] : null;
      store.setHomeWidgetState(key, { docked: true, dockSide: side, dockSize: 0 }, { dockTarget: { side, anchor, edge: side === 'right' ? 'bottom' : 'right' }, label: `${WS_WIDGET_TITLE[key]} 도킹` });
      closeMenu();
      return;
    }
    if (act === 'undock') {
      const ws = hmNorm(store.getState().settings.homeWorkspace);
      const w = ws.widgets[key];
      store.setHomeWidgetState(key, { docked: false, dockSide: null, x: Math.max(0, w.x || 40), y: Math.max(0, w.y || 40) }, { label: '홈 위젯 도킹 해제' });
      closeMenu();
      return;
    }
    if (act === 'canvas-show') {
      if (key === 'calendar' || key === 'timer' || key === 'stopwatch') {
        store.showWidgetOnCanvas(key);
        if (ui.toast) ui.toast(`‘${WS_WIDGET_TITLE[key]}’ 위젯을 노드 캔버스에도 표시했어요.`);
      }
      closeMenu();
      return;
    }
    if (act === 'project-open' || act === 'nav-project') {
      if (id && ui.openItemOnCanvas) ui.openItemOnCanvas(id);
      return;
    }
    if (act === 'note-mode') {
      noteAddMode = actEl.dataset.mode === 'checklist' ? 'checklist' : 'text';
      renderNav(model, store.getState());
      const inp = navNotesEl && navNotesEl.querySelector('[data-hm-note-new]');
      if (inp && inp.focus) inp.focus();
      return;
    }
    if (act === 'note-toggle') {
      expandedNote = expandedNote === id ? null : id;
      renderNav(model, store.getState());
      return;
    }
    if (act === 'note-check') {
      toggleNoteChecklistLine(id, Number(actEl.dataset.line));
      return;
    }
    if (act === 'note-to-task') {
      const note = store.getState().items[id];
      const res = store.convertNoteToTask(id);
      expandedNote = null;
      if (res) {
        if (ui.toast) ui.toast(`‘${note ? note.title : '메모'}’을(를) 날짜 없는 할 일(미정)로 전환했어요.`, 'success', {
          actionLabel: '되돌리기', onAction: () => { store.undo(); },
        });
      }
      return;
    }
    if (act === 'note-to-sticky') {
      const note = store.getState().items[id];
      if (note && ui.createStickyFromNote) ui.createStickyFromNote(note);
      return;
    }
    if (act === 'note-delete') {
      const note = store.getState().items[id];
      expandedNote = null;
      store.deleteItem(id);
      if (ui.toast) ui.toast(`메모 ‘${note ? note.title : ''}’을(를) 삭제했어요.`, 'success', {
        actionLabel: '되돌리기', onAction: () => { store.undo(); },
      });
      return;
    }
    if (act === 'archive-put') {
      store.archiveItem(id);
      if (ui.toast) ui.toast('완료한 프로젝트를 보관함에 넣었어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      return;
    }
    if (act === 'archive-restore') {
      store.restoreArchivedItem(id);
      if (ui.toast) ui.toast('보관함에서 프로젝트를 복원했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      return;
    }
  }

  function addDays(dateStr, n) {
    const p = String(dateStr).split('-').map(Number);
    const d = new Date(p[0], p[1] - 1, p[2]);
    d.setDate(d.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /* ------------------------------ 확인 필요 액션 -------------------------- */
  function handleQuestionAct(el) {
    const act = el.dataset.hmQact;
    if (act === 'toggle') { alertOpen = !alertOpen; renderAlert(); return; }
    if (act === 'item') { if (el.dataset.id && ui.openItemOnCanvas) ui.openItemOnCanvas(el.dataset.id); return; }
    if (act === 'prev' || act === 'next') {
      const dueLen = buildNotificationModel(store.getState(), store.today(), store.now()).due.length;
      if (dueLen > 0) {
        questionIndex = ((questionIndex + (act === 'next' ? 1 : -1)) % dueLen + dueLen) % dueLen;
        questionCustomOpen = false; questionSnoozeOpen = false; alertOpen = true;
        renderAlert();
      }
      return;
    }
    if (act === 'custom-toggle') { questionCustomOpen = !questionCustomOpen; alertOpen = true; renderAlert(); const inp = alertEl && alertEl.querySelector('[data-hm-qinput-free]'); if (inp && inp.focus) inp.focus(); return; }
    if (act === 'snooze-toggle') { questionSnoozeOpen = !questionSnoozeOpen; alertOpen = true; renderAlert(); return; }
    if (act === 'snooze') {
      const qid = el.dataset.qid;
      const mode = el.dataset.mode;
      questionSnoozeOpen = false; alertOpen = false; questionIndex = 0;
      store.snoozeQuestion(qid, mode);
      const label = { '1h': '1시간 뒤', '3h': '3시간 뒤', tomorrow: '내일 오전 9시' }[mode] || mode;
      if (ui.toast) ui.toast(`나중에 다시 알려드릴게요 — ${label}`);
      return;
    }
    if (act === 'answer' || act === 'confirm') {
      const qid = el.dataset.qid;
      const choice = act === 'confirm' ? null : el.dataset.choice;
      const q0 = store.getState().questions.find((x) => x.id === qid);
      const res = choice == null ? store.confirmQuestionToday(qid) : (store.answerQuestion(qid, choice), { ok: true });
      questionCustomOpen = false; questionSnoozeOpen = false; alertOpen = false; questionIndex = 0;
      if (res && res.ok === false) { if (ui.toast) ui.toast(res.reason || '반영하지 못했어요.', 'warn'); }
      else if (ui.toast) {
        const linked = q0 && q0.linkedItemId && store.getState().items[q0.linkedItemId];
        ui.toast(linked ? `‘${linked.title}’에 반영했어요.` : '답변을 저장했어요.', 'success', {
          actionLabel: '되돌리기', onAction: () => { store.undo(); },
        });
      }
      return;
    }
  }

  /* ------------------------------ 완료 100% 연출 -------------------------- */
  let progressBaseline = null;
  let pendingCelebration = null;
  let checkingCelebrations = false;

  function snapshotProjectProgress(st) {
    const out = new Map();
    for (const it of Object.values(st.items || {})) {
      if (!it || it.type !== 'task' || !isProjectItem(it) || it.status === 'archived' || it.status === 'cancelled') continue;
      const pr = getProjectProgress(st, it.id);
      if (!pr || !pr.hasChildren || !(pr.total > 0)) continue;
      out.set(it.id, { pct: pr.pct, celebrated: it.celebrated === true, title: it.title });
    }
    return out;
  }

  function checkCelebrations(st) {
    if (checkingCelebrations) return;
    const cur = snapshotProjectProgress(st);
    if (!progressBaseline) { progressBaseline = cur; return; }
    for (const [id, info] of cur) {
      const prev = progressBaseline.get(id);
      if (info.pct >= 100 && !info.celebrated && prev && prev.pct < 100) {
        checkingCelebrations = true;
        pendingCelebration = { id, title: info.title };
        store.markProjectCelebrated(id);
        checkingCelebrations = false;
        progressBaseline = snapshotProjectProgress(store.getState());
        showCelebration();
        return;
      }
    }
    progressBaseline = cur;
  }

  function showCelebration() {
    if (!pendingCelebration || !celebrateEl) return;
    if (celebrateTitleEl) celebrateTitleEl.textContent = `‘${pendingCelebration.title}’`;
    celebrateEl.hidden = false;
    fireConfetti();
  }
  function fireConfetti() {
    if (!confettiEl) return;
    confettiEl.innerHTML = '';
    const colors = ['#D4F875', '#8FB8E0', '#F2F4F6', '#A8C9E9', '#C4D86B'];
    for (let i = 0; i < 42; i += 1) {
      const sp = document.createElement('i');
      sp.className = 'hm-confetti-bit';
      sp.style.left = `${5 + Math.random() * 90}%`;
      sp.style.background = colors[i % colors.length];
      sp.style.animationDelay = `${Math.random() * 0.25}s`;
      sp.style.animationDuration = `${0.9 + Math.random() * 0.7}s`;
      sp.style.transform = `rotate(${Math.random() * 360}deg)`;
      sp.style.width = `${5 + Math.random() * 5}px`;
      sp.style.height = `${8 + Math.random() * 8}px`;
      confettiEl.appendChild(sp);
    }
    confettiEl.hidden = false;
    setTimeout(() => { confettiEl.hidden = true; confettiEl.innerHTML = ''; }, 1700);
  }
  function closeCelebration() {
    if (celebrateEl) celebrateEl.hidden = true;
    pendingCelebration = null;
  }

  /* ------------------------------ 이벤트 연결 ----------------------------- */
  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    // 메뉴 밖 클릭 시 메뉴 닫기
    if (menuEl && !menuEl.hidden && !t.closest('#hm-widget-menu')) closeMenu();

    const qact = t.closest('[data-hm-qact]');
    if (qact) { e.preventDefault(); handleQuestionAct(qact); return; }
    const kpi = t.closest('[data-hm-kpi]');
    if (kpi) {
      const k = kpi.dataset.hmKpi;
      if (k === 'today') flashWidget('today');
      else if (k === 'scheduled') flashWidget('scheduled');
      else if (k === 'projects') flashWidget('projects');
      else if (k === 'overdue') { hmPrevOpen = true; flashWidget('today'); }
      return;
    }
    const nav = t.closest('[data-hm-nav]');
    if (nav) {
      const kind = nav.dataset.hmNav;
      if (kind === 'home') { if (ui.setPcView) ui.setPcView('today'); if (scrollEl) scrollEl.scrollTop = 0; return; }
      if (kind === 'canvas') { if (ui.setPcView) ui.setPcView('canvas'); return; }
      if (kind === 'projects' || kind === 'notes' || kind === 'archive') {
        navOpen[kind] = !navOpen[kind];
        renderNav(model, store.getState());
        if (kind === 'notes' && navOpen.notes) {
          const inp = navNotesEl && navNotesEl.querySelector('[data-hm-note-new]');
          if (inp && inp.focus) inp.focus();
        }
        return;
      }
      if (kind === 'tasks') {
        const tc = document.querySelector('.hm-widget[data-hm-widget="today"]');
        if (tc && tc.classList.contains('is-collapsed')) {
          store.setHomeWidgetState('today', { collapsed: false }, { label: '오늘 위젯 펼치기' });
        }
        flashWidget('today');
        return;
      }
      if (kind === 'alerts') { if (ui.openBell) ui.openBell(); return; }
      if (kind === 'settings') { if (ui.openSettings) ui.openSettings(); return; }
      return;
    }
    const actEl = t.closest('[data-hm-act]');
    if (actEl) { e.preventDefault(); handleAct(actEl); return; }
  });

  root.addEventListener('dblclick', (e) => {
    const sHandle = e.target && e.target.closest ? e.target.closest('.hm-resize-handle[data-hm-resize="s"], .hm-resize-corner') : null;
    if (!sHandle) return;
    const wEl = sHandle.closest('.hm-widget');
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    e.preventDefault();
    e.stopPropagation();
    store.setHomeWidgetState(key, { autoH: true, h: null }, { label: '위젯 높이 자동 맞춤' });
    if (ui.toast) ui.toast('위젯 높이를 내용에 맞췄어요.');
  });

  root.addEventListener('submit', (e) => {
    const form = e.target && e.target.closest ? e.target.closest('[data-hm-qform], [data-hm-qfree], [data-hm-note-add], [data-hm-checklist-add]') : null;
    if (!form) return;
    e.preventDefault();
    if (form.dataset.hmQform) { quickSubmit(form.dataset.hmQform, form); return; }
    if (form.dataset.hmQfree) {
      const qid = form.dataset.hmQfree;
      const inp = form.querySelector('[data-hm-qinput-free]');
      const val = inp ? inp.value.trim() : '';
      if (!val) { if (inp && inp.focus) inp.focus(); return; }
      store.answerQuestion(qid, val);
      questionCustomOpen = false; alertOpen = false; questionIndex = 0;
      if (ui.toast) ui.toast('답변을 저장했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      return;
    }
    if (form.hasAttribute('data-hm-note-add')) {
      const title = String(noteDraft || '').trim();
      if (!title) { const inp = form.querySelector('[data-hm-note-new]'); if (inp && inp.focus) inp.focus(); return; }
      noteDraft = '';
      const memo = noteAddMode === 'checklist' ? `- [ ] ${title}` : '';
      store.addItem({ title, memo, type: 'note', category: 'idea', source: 'manual' }, { label: '메모 추가' });
      return;
    }
    if (form.dataset.hmChecklistAdd) {
      const noteId = form.dataset.hmChecklistAdd;
      const inp = form.querySelector('.hm-chk-add-input');
      const val = inp ? inp.value.trim() : '';
      if (!val) { if (inp && inp.focus) inp.focus(); return; }
      const it = store.getState().items[noteId];
      if (!it) return;
      const next = `${String(it.memo || '').replace(/\s+$/, '')}${it.memo ? '\n' : ''}- [ ] ${val}`;
      store.updateItem(noteId, { memo: next }, { label: '체크리스트 항목 추가' });
      const inp2 = root.querySelector(`[data-hm-checklist-add="${noteId}"] .hm-chk-add-input`);
      if (inp2 && inp2.focus) inp2.focus();
      return;
    }
  });

  root.addEventListener('input', (e) => {
    const t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.hmQinput && hmQuick) hmQuick.draft = t.value;
    if (t.dataset.hmQdate && hmQuick) hmQuick.date = t.value;
    if (t.hasAttribute('data-hm-note-new')) noteDraft = t.value;
    if (t.dataset.hmNoteTitle) scheduleNoteSave(t.dataset.hmNoteTitle, 'title', t.value);
    if (t.dataset.hmNoteMemo) scheduleNoteSave(t.dataset.hmNoteMemo, 'memo', t.value);
  });

  root.addEventListener('keydown', (e) => {
    const line = e.target && e.target.closest ? e.target.closest('.tv-alert-line') : null;
    if (line && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      alertOpen = !alertOpen;
      renderAlert();
      return;
    }
    if (e.key === 'Escape') {
      if (menuEl && !menuEl.hidden) { closeMenu(); return; }
      if (hmQuick) { hmQuick = null; render(); return; }
      if (multiSel.size) { multiSel.clear(); root.querySelectorAll('.hm-widget.is-multi-sel').forEach((x) => x.classList.remove('is-multi-sel')); return; }
    }
  });

  // 우클릭(캘린더·타이머·스톱워치) → '캔버스에도 표시' 메뉴
  root.addEventListener('contextmenu', (e) => {
    const wEl = e.target && e.target.closest ? e.target.closest('.hm-widget') : null;
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    if (key !== 'calendar' && key !== 'timer' && key !== 'stopwatch') return;
    e.preventDefault();
    openWidgetMenu(key, e.clientX, e.clientY);
  });

  // iPad 길게 누르기 → 같은 메뉴
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const wEl = e.target && e.target.closest ? e.target.closest('.hm-widget') : null;
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    if (key !== 'calendar' && key !== 'timer' && key !== 'stopwatch') return;
    if (e.target.closest('button, input, textarea, a, form')) return;
    longPressFired = false;
    if (longPressTimer) clearTimeout(longPressTimer);
    longPressStart = { x: e.clientX, y: e.clientY };
    longPressTimer = setTimeout(() => {
      longPressFired = true;
      longPressTimer = null;
      openWidgetMenu(key, e.clientX, e.clientY);
    }, 560);
  }, true);
  root.addEventListener('pointermove', (e) => {
    if (!longPressTimer || !longPressStart || e.pointerType === 'mouse') return;
    if (Math.hypot(e.clientX - longPressStart.x, e.clientY - longPressStart.y) > 8) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }, true);
  root.addEventListener('pointerup', () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } longPressStart = null; }, true);
  root.addEventListener('pointercancel', () => { if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; } longPressStart = null; }, true);

  // 위젯 헤더 드래그·리사이즈 시작
  root.addEventListener('pointerdown', (e) => {
    if (longPressFired) { longPressFired = false; return; }
    const handle = e.target && e.target.closest ? e.target.closest('[data-hm-resize]') : null;
    if (handle) { onResizePointerDown(e); return; }
    onHeadPointerDown(e);
  });
  // 도크 구분선
  root.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && e.target.closest('.hm-dock-sep[data-hm-sep]')) onDockSepPointerDown(e);
  });
  if (menuEl) {
    menuEl.addEventListener('click', (e) => {
      const actEl = e.target && e.target.closest ? e.target.closest('[data-hm-act]') : null;
      if (!actEl) return;
      e.preventDefault();
      e.stopPropagation();
      handleAct(actEl);
      if (actEl.dataset.hmAct !== 'more') closeMenu();
    });
    document.addEventListener('pointerdown', (e) => {
      if (menuEl.hidden) return;
      if (e.target && e.target.closest && (e.target.closest('#hm-widget-menu') || e.target.closest('[data-hm-act="more"]'))) return;
      closeMenu();
    });
  }
  if (multiBtn) {
    multiBtn.addEventListener('click', () => {
      multiMode = !multiMode;
      multiBtn.setAttribute('aria-pressed', multiMode ? 'true' : 'false');
      multiBtn.classList.toggle('is-active', multiMode);
      document.body.classList.toggle('hm-multi-mode', multiMode);
      if (!multiMode) {
        multiSel.clear();
        root.querySelectorAll('.hm-widget.is-multi-sel').forEach((x) => x.classList.remove('is-multi-sel'));
      }
    });
  }
  if (dockRightResizer) dockRightResizer.addEventListener('pointerdown', (e) => onDockOverallResizerDown(e, 'right'));
  if (dockBottomResizer) dockBottomResizer.addEventListener('pointerdown', (e) => onDockOverallResizerDown(e, 'bottom'));
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerUp);

  // 완료 연출 팝업 버튼
  if (celebrateEl) {
    celebrateEl.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-hm-celebrate]') : null;
      if (!btn) return;
      const choice = btn.dataset.hmCelebrate;
      const pending = pendingCelebration;
      closeCelebration();
      if (choice === 'archive' && pending && pending.id) {
        store.archiveItem(pending.id);
        if (ui.toast) ui.toast(`‘${pending.title}’을(를) 보관함에 넣었어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      }
    });
  }

  // 보관함/완료 프로젝트가 바뀌면(캔버스 체크 등) 진행률 기준 재계산 + 연출 감지
  store.subscribe(() => {
    const st = store.getState();
    checkCelebrations(st);
  });

  // 창 크기 변경 시 캘린더/레이아웃 높이 갱신
  window.addEventListener('resize', () => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(updateLayerHeight);
  });

  return {
    render,
    checkCelebrations: () => checkCelebrations(store.getState()),
    resetBaseline: () => { progressBaseline = snapshotProjectProgress(store.getState()); },
    openNav: (kind) => {
      if (kind === 'projects' || kind === 'notes' || kind === 'archive') {
        navOpen[kind] = true;
        renderNav(model || buildModel(store.getState(), store.today()), store.getState());
        if (kind === 'notes' && navNotesEl) {
          const inp = navNotesEl.querySelector('[data-hm-note-new]');
          if (inp && inp.focus) inp.focus();
        }
      }
    },
    getState: () => ({ multiSel: Array.from(multiSel), multiMode, navOpen: Object.assign({}, navOpen), expandedNote }),
  };
}
