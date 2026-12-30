/*
 * PPLAN (피플랜) r16 — 홈 화면 · 12열 반응형 동적 벤토 그리드
 *  - 고정 영역: 상단 공통바(app.js) · 좌측 내비게이션
 *  - 벤토 그리드(12열 · 16px): 고정 카드(오늘 실행 현황 요약 · 확인 필요 알림) + 자유 위젯 6개
 *    (오늘 · 예정 · 미정 · 진행 중 프로젝트 · 캘린더 · 집중 도구[타이머+스톱워치])
 *  - 이동 시 주변 카드 자동 재배치 · 드롭 예정 영역 미리보기 · 빈 공간 자동 정리 · 잠금 유지
 *    · 가로(열 span)/세로(px) 크기 조절 · 자동 저장 · 기본 배치 복원
 *  - 캔버스와 데이터/설정은 독립(settings.homeWorkspace), 작업 데이터는 단일 itemId 모델 공유.
 */
import {
  buildUnifiedLeftModel,
  buildNotificationModel,
  effectiveDueAt,
  diffDays,
  getProjectProgress,
  getChildrenIds,
  isProjectItem,
  findOpenNodePosition,
  LAYOUT,
} from './store.js?v=r17-20261230i';
import {
  HOME_WIDGET_KEYS,
  HOME_GRID_GAP,
  WS_WIDGET_TITLE,
  HOME_WIDGET_DEFAULT,
  HOME_RAIL_DEFAULT,
  HOME_RAIL_MIN,
  HOME_RAIL_MAX,
  HOME_NAV_DEFAULT,
  HOME_NAV_MIN,
  HOME_NAV_MAX,
  clampHomeRailWidth,
  clampHomeNavWidth,
  normalizeHomeWorkspace,
  defaultHomeWorkspace,
  packHomeBento,
  bentoColumnsFor,
  responsiveSpan,
  responsiveCol,
  bentoColAt,
  resizeDockTree,
  dockPanelEdge,
  pruneDockTree,
  dockLeaves,
} from './workspace.js?v=r17-20261230i';
import { twFocusHtml, twCalendarHtml, twRefreshCalendars, initTimeWidgets, twFocusMini, syncFocusModeDom } from './timewidgets.js?v=r17-20261230i';
import { createMemoPanel } from './memo-panel.js?v=r17-20261230i';

const GAP = HOME_GRID_GAP;
const DOCK_ZONE = 72;
const RAIL_ACTIVE_MIN_CANVAS = 900; // 이 폭 이상에서만 고정폭 오른쪽 레일 + 드래그 핸들 활성(좁으면 기존 비례 배치)
const RAIL_MIN_LEFT = 560; // 레일을 최대로 넓혀도 왼쪽 메인 그리드에 남겨둘 최소 폭
const GLOW_MS = 3000; // r18: 통계 클릭·이전 미완료 등 일시 하이라이트 유지 시간(2.8~3.2초)
function trashIcon() {
  return '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M9 7V4.8h6V7M7 7l1 13h8l1-13M10.5 10.5v6M13.5 10.5v6"/></svg>';
}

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
  focus: svg('<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6M9.5 3h5"/>'),
  lock: svg('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', 16),
  unlock: svg('<rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 7.5-1.8"/>', 16),
  more: svg('<circle cx="5.5" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="18.5" cy="12" r="1.1" fill="currentColor" stroke="none"/>', 18),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 16),
  edit: svg('<path d="M4 20h4l11-11a2.1 2.1 0 0 0-3-3L5 17v3Z"/>', 14),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 15),
  bell: svg('<path d="M6 9a6 6 0 1 1 12 0c0 4 1.6 5.6 2 6H4c.4-.4 2-2 2-6Z"/><path d="M10 19a2 2 0 0 0 4 0"/>', 16),
  chevD: svg('<path d="m6 9 6 6 6-6"/>', 14),
  chevR: svg('<path d="m9 6 6 6-6 6"/>', 14),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7"/>', 14),
  star: svg('<path d="m12 3.5 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 17.4l-5.4 2.9 1.1-6.1L3.2 9.9l6.1-.8L12 3.5Z"/>', 13),
  grip: svg('<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>', 15),
};
const WIDGET_ICON = { today: IC.sun, scheduled: IC.calendar, unscheduled: IC.inbox, projects: IC.folder, calendar: IC.calendar, focus: IC.focus };

function widgetMinH(key) { return (HOME_WIDGET_DEFAULT[key] && HOME_WIDGET_DEFAULT[key].minH) || 110; }
function widgetMinSpan(key) { return (HOME_WIDGET_DEFAULT[key] && HOME_WIDGET_DEFAULT[key].minSpan) || 2; }

export function createHome(props) {
  const store = props.store;
  const ui = props.ui || {};
  const root = document.getElementById('today-view');
  const navEl = document.getElementById('home-nav');
  const navResizer = document.getElementById('hm-nav-resizer');
  const railResizer = document.getElementById('hm-rail-resizer');
  const railBadge = document.getElementById('hm-rail-badge');
  const layerEl = document.getElementById('today-cards');
  const canvasEl = document.getElementById('hm-canvas');
  const scrollEl = document.getElementById('hm-scrollarea');
  const stageEl = document.getElementById('hm-stage');
  const dockRightEl = document.getElementById('hm-dock-right');
  const dockBottomEl = document.getElementById('hm-dock-bottom');
  const dockRightResizer = document.getElementById('hm-dock-right-resizer');
  const dockBottomResizer = document.getElementById('hm-dock-bottom-resizer');
  const dockPreviewEl = document.getElementById('hm-dock-preview');
  const placeholderEl = document.getElementById('hm-placeholder');
  const menuEl = document.getElementById('hm-widget-menu');
  const navProjectsEl = document.getElementById('hn-projects');
  const navNotesEl = document.getElementById('hn-notes');
  const navArchiveEl = document.getElementById('hn-archive');
  const celebrateEl = document.getElementById('hm-celebrate');
  const celebrateTitleEl = document.getElementById('hm-celebrate-title');
  const confettiEl = document.getElementById('hm-confetti');

  if (!root || !layerEl) return { render() {}, onState() {} };

  const memoPanel = navNotesEl ? createMemoPanel(navNotesEl, {
    store,
    surface: 'home',
    ui: { toast: ui.toast, canvasDropTarget: null, onMemoDrop: null, onLocateMemo: ui.onLocateMemo },
  }) : null;

  let model = null;
  let hmQuick = null;
  let hmPrevOpen = false;
  let prevGlowTimer = null;
  let hmRename = null; // { id, input, original, closed }
  let hmProjRename = null; // r34: 진행 중 프로젝트 카드 인라인 이름 수정 { id, input }
  let hmRowMenuEl = null; // r32: 홈 할 일 행 우클릭 메뉴 { el, itemId }
  let hmProjMenuEl = null; // r34: 홈 프로젝트 카드 우클릭 메뉴 { el, itemId }
  let hmDatePopEl = null; // r32: 예정 날짜 박스 클릭 날짜 변경 팝오버(폴백)
  let hmDatePickEl = null; // r34: 예정 날짜 박스 클릭 → 네이티브 date 픽커 입력
  let projDrag = null; // r32: 진행 중 프로젝트 카드 드래그 순서 변경
  let suppressProjClickUntil = 0;
  let drag = null;
  let dockDrag = null;
  let railDrag = null; // r18: 오른쪽 레일 너비 드래그
  let navDrag = null; // r18: 왼쪽 내비게이션 너비 드래그
  let menuKey = null;
  let longPressTimer = null;
  let longPressFired = false;
  let longPressStart = null;
  const navOpen = { projects: false, notes: false, archive: false };
  let alertOpen = false;
  let questionIndex = 0;
  let questionCustomOpen = false;
  let questionSnoozeOpen = false;
  let allDoneFlash = false;
  let pendingAllDone = false; // r17: 답변 커밋(비동기) 후 확인 필요 0건이 되면 '확인 완료' 표시
  let packScheduled = false;
  let curLayout = null;
  let relayoutRaf = 0;
  let layoutObserver = null;
  let measuredHeights = {};

  initTimeWidgets({
    store,
    ui: { toast: ui.toast, openInlineEditor: ui.openInlineEditor },
    onLayoutChange: scheduleRelayout,
  });

  // r21: 집중 도구 탭 전환·미니 전환 직전 — 기존 기기에 저장된 수동 높이(h>0·autoH:false)가 얼마든 무시하고
  // 무조건 자동 높이로 풀어 현재 모드(타이머/스톱워치/미니)의 실제 내용 높이에 딱 맞게 축소·조정한다.
  // (r20은 저장 높이가 현재 내용보다 크지 않을 때만 풀어서, 큰 수동 높이가 남은 기기에서 아래 빈 공간이 그대로 남았다)
  function unfreezeFocusHomeHeight() {
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
    const w = ws.widgets.focus;
    if (!w) return;
    if (w.h > 0 || w.autoH === false) {
      store.setHomeWidgetState('focus', { h: 0, autoH: true }, { label: '집중 도구 높이 자동 맞춤' });
    }
    // 스토어 반영·재렌더 타이밍과 별개로 현재 DOM에 고정된 높이도 즉시 풀어 둔다
    const el = layerEl.querySelector('.hm-widget[data-hm-widget="focus"]');
    if (el) {
      if (el.style.height) el.style.height = '';
      el.classList.remove('is-manualh');
      el.classList.add('is-autoh');
    }
    scheduleRelayout();
  }
  document.addEventListener('pplan:focus-tab-before', unfreezeFocusHomeHeight);
  document.addEventListener('pplan:focus-height-reset', unfreezeFocusHomeHeight);

  const kpiEl = document.createElement('section');
  kpiEl.id = 'today-kpis';
  kpiEl.className = 'hm-card hm-kpi-card';
  kpiEl.setAttribute('aria-label', '오늘 요약');
  kpiEl.dataset.bentoKey = 'kpi';
  const alertCardEl = document.createElement('section');
  alertCardEl.id = 'today-alert';
  alertCardEl.className = 'hm-card hm-alert-card';
  alertCardEl.setAttribute('aria-label', '확인 필요');
  alertCardEl.setAttribute('aria-live', 'polite');
  alertCardEl.dataset.bentoKey = 'alert';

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
    projects.sort((a, b) => {
      // r32: 사용자가 드래그로 정한 프로젝트 순서(settings.leftOrder)를 우선 적용
      const ord = (st.settings && Array.isArray(st.settings.leftOrder)) ? st.settings.leftOrder : [];
      const ra = ord.indexOf(a.item.id), rb = ord.indexOf(b.item.id);
      const ka = ra < 0 ? 1e9 : ra, kb = rb < 0 ? 1e9 : rb;
      if (ka !== kb) return ka - kb;
      return (b.item.important ? 1 : 0) - (a.item.important ? 1 : 0) || (a.dueDays == null ? 999 : a.dueDays) - (b.dueDays == null ? 999 : b.dueDays) || String(a.item.title).localeCompare(String(b.item.title));
    });
    const archivedProjects = Object.values(st.items || {}).filter((i) => i && i.type === 'task' && isProjectItem(i) && i.status === 'archived');
    return {
      lm, todayList, todayDone, todayTotal: todayList.length,
      pct: todayList.length ? Math.round((todayDone / todayList.length) * 100) : 0,
      prevIncomplete, upcoming, undated, projects, completedProjects, archivedProjects,
    };
  }

  /* --------------------------- 고정 카드: 요약 --------------------------- */
  /* r17 P2.9 — 원형 진행률(72~80px) + 균등 4열 통계 대시보드(작은 뱃지 나열 제거) */
  function renderKpis(m) {
    if (!kpiEl) return;
    const remain = m.todayTotal - m.todayDone;
    const remainTxt = m.todayTotal === 0 ? '오늘 할 일 없음' : remain > 0 ? `남은 ${remain}개` : '모두 완료';
    const stats = [
      { key: 'today', label: '오늘', value: m.todayTotal, title: '오늘 위젯으로 이동' },
      { key: 'scheduled', label: '예정', value: m.upcoming.length, title: '예정 위젯으로 이동' },
      { key: 'projects', label: '프로젝트', value: m.projects.length, title: '진행 중 프로젝트 위젯으로 이동' },
      { key: 'overdue', label: '이전 미완료', value: m.prevIncomplete.length, title: '이전 미완료 펼치기', amber: m.prevIncomplete.length > 0 },
    ];
    kpiEl.innerHTML = `<div class="hm-kpi-dash">
      <div class="hm-kpi-progress" data-hm-kpi="completion" title="오늘 진행률 ${m.pct}% · ${m.todayDone}/${m.todayTotal} 완료">
        <span class="tv-ring" role="img" aria-label="오늘 진행률 ${m.pct}%">
          <svg viewBox="0 0 64 64" aria-hidden="true"><circle class="tv-ring-bg" cx="32" cy="32" r="26"></circle><circle class="tv-ring-fg" cx="32" cy="32" r="26" pathLength="100" style="stroke-dasharray:100;stroke-dashoffset:${100 - m.pct}"></circle></svg>
          <b class="tv-ring-num">${m.pct}%</b>
        </span>
        <span class="hm-kpi-progress-col">
          <b class="hm-kpi-progress-title">오늘 진행률</b>
          <span class="hm-kpi-progress-sub">${m.todayDone} / ${m.todayTotal} 완료</span>
          <span class="hm-kpi-progress-sub">${remainTxt}</span>
        </span>
      </div>
      <div class="hm-kpi-stats" role="group" aria-label="작업 통계">
        ${stats.map((st, i) => `<button type="button" class="hm-kpi-stat${st.amber ? ' is-amber' : ''}" data-hm-kpi="${st.key}" title="${st.title}"><b class="hm-kpi-stat-num">${st.value}</b><span class="hm-kpi-stat-label">${st.label}</span></button>${i < stats.length - 1 ? '<i class="hm-kpi-sep" aria-hidden="true"></i>' : ''}`).join('')}
      </div>
    </div>`;
  }

  /* --------------------------- 고정 카드: 확인 필요 ----------------------- */
  function renderAlert() {
    if (!alertCardEl) return;
    const st = store.getState();
    const notif = buildNotificationModel(st, store.today(), store.now());
    const due = notif.due || [];
    const count = due.length;
    const badge = document.getElementById('tv-nav-alert-count');
    if (badge) { badge.textContent = String(count); badge.hidden = !count; }
    if (alertCardEl) {
      alertCardEl.classList.remove('is-glow-required', 'is-glow-decision');
    }
    if (!count) {
      if (pendingAllDone) { allDoneFlash = true; pendingAllDone = false; }
      if (alertCardEl) alertCardEl.classList.add('is-slim'); // r17 P3.10: 확인할 알림이 없으면 강조 제거 + 높이 축소
      const sug = notif.counts && notif.counts.suggestions ? notif.counts.suggestions : 0;
      const doneHtml = allDoneFlash
        ? `<div class="hm-alert-inner is-done" data-alert-cat="done" data-hm-qact="open-inbox" role="button" tabindex="0" title="알림함 열기"><span class="hm-alert-tag is-done">${IC.check} 확인 완료</span><span class="hm-alert-none">모두 처리했어요.</span><span class="hm-alert-inbox-hint">알림함 ›</span></div>`
        : `<div class="hm-alert-inner is-empty" data-alert-cat="empty" data-hm-qact="open-inbox" role="button" tabindex="0" title="알림함 열기"><span class="hm-alert-tag">${IC.bell} 확인 필요</span><span class="hm-alert-none">지금 확인할 것은 없어요${sug ? ` · 제안 ${sug}개는 알림함에 있어요` : ''}</span><span class="hm-alert-inbox-hint">알림함 ›</span></div>`;
      alertCardEl.innerHTML = doneHtml;
      return;
    }
    pendingAllDone = false;
    if (questionIndex >= count) questionIndex = 0;
    if (questionIndex < 0) questionIndex = 0;
    const entry = due[questionIndex];
    const qid = entry.id;
    const cat = entry.category || 'decision';
    const catLabel = cat === 'required' ? '필수 확인' : '결정 필요';
    if (alertCardEl) {
      alertCardEl.classList.remove('is-slim');
      alertCardEl.classList.toggle('is-glow-required', cat === 'required');
      alertCardEl.classList.toggle('is-glow-decision', cat === 'decision');
    }
    const choices = (entry.choices || []).slice(0, 3);
    const isTodayChoice = (c) => String(c).indexOf('오늘') !== -1;
    const primaryIsTodayFor = (arr) => !!(arr && arr.length && isTodayChoice(arr[0]));
    const choiceLabel = (c) => (String(c) === '내일' ? '내일로 마감 미루기' : String(c));
    const btns = choices.map((c, i) => {
      if (i === 0 && isTodayChoice(c)) {
        return `<button type="button" class="tv-q-choice tv-q-primary" data-hm-qact="confirm" data-qid="${esc(qid)}" title="${esc(c)}">오늘로 확정</button>`;
      }
      return `<button type="button" class="tv-q-choice${i === 0 ? ' tv-q-primary' : ''}" data-hm-qact="answer" data-qid="${esc(qid)}" data-choice="${esc(c)}">${esc(choiceLabel(c))}</button>`;
    }).join('');
    const taskHtml = entry.itemId
      ? `<button type="button" class="tv-q-task tv-q-task-link" data-hm-qact="item" data-id="${esc(entry.itemId)}" title="노드 캔버스에서 찾아가기">${esc(entry.itemTitle || '알림')}</button>`
      : `<span class="tv-q-task">${esc(entry.itemTitle || '알림')}</span>`;
    const isOpen = !!alertOpen;
    const navHtml = `<div class="tv-alert-nav" role="group" aria-label="질문 이동">
        <button type="button" class="tv-alert-arrow" data-hm-qact="prev" aria-label="이전 질문" title="이전 질문"${questionIndex <= 0 ? ' disabled' : ''}>‹</button>
        <span class="tv-alert-pos" aria-label="질문 ${questionIndex + 1} / ${count}">${questionIndex + 1} / ${count}</span>
        <button type="button" class="tv-alert-arrow" data-hm-qact="next" aria-label="다음 질문" title="다음 질문"${questionIndex >= count - 1 ? ' disabled' : ''}>›</button>
      </div>`;
    const customFormHtml = questionCustomOpen || !choices.length
      ? `<form class="tv-q-form" data-hm-qfree="${esc(qid)}"><input type="text" class="tv-q-input" data-hm-qinput-free placeholder="답변을 입력하세요" aria-label="직접 답변" autocomplete="off" /><button type="submit" class="tv-q-choice tv-q-primary">답변</button></form>`
      : '';
    const snoozeHtml = questionSnoozeOpen
      ? `<div class="tv-q-snooze" role="group" aria-label="나중에 답하기">
          <button type="button" class="tv-q-choice" data-hm-qact="snooze" data-qid="${esc(qid)}" data-mode="1h">1시간 뒤</button>
          <button type="button" class="tv-q-choice" data-hm-qact="snooze" data-qid="${esc(qid)}" data-mode="3h">3시간 뒤</button>
          <button type="button" class="tv-q-choice" data-hm-qact="snooze" data-qid="${esc(qid)}" data-mode="tomorrow">내일 오전 9시</button>
        </div>`
      : '';

    if (isOpen) {
      // r24: 펼침 상태 = 2안 좌우 2단 분할 카드(좌: 상태 태그·제목·질문 / 우: 주요 액션 + 보조 링크·페이지·접기)
      const linkedItem = entry.itemId ? st.items[entry.itemId] : null;
      const dueDate = linkedItem ? (linkedItem.dueAt || linkedItem.scheduledAt || null) : null;
      const isDday = !!(dueDate && String(dueDate) <= store.today() && (entry.category === 'required' || entry.question && entry.question.priority === 'high'));
      const tagText = `${isDday ? 'D-DAY · ' : ''}${catLabel}`;
      alertCardEl.innerHTML = `<div class="hm-alert-inner is-open" data-alert-cat="${cat}" data-tq-id="${esc(qid)}">
      <div class="tv-alert-main hm-alert-split">
        <div class="hm-alert-col hm-alert-left">
          <span class="hm-alert-tag is-${cat}"><span class="hm-alert-dot" aria-hidden="true">●</span> ${esc(tagText)}</span>
          ${taskHtml}
          <p class="tv-q-text hm-alert-qtext">${esc(entry.text || '')}</p>
          ${entry.hint ? `<p class="hm-alert-hint">${esc(entry.hint)}</p>` : ''}
        </div>
        <div class="hm-alert-col hm-alert-right">
          <div class="tv-alert-detail">
            ${choices.length ? `<div class="tv-q-choices">${btns}</div>` : ''}
            ${customFormHtml}
            ${snoozeHtml}
          </div>
          <div class="hm-alert-foot">
            <div class="hm-alert-links">
              <button type="button" class="tv-q-link" data-hm-qact="custom-toggle" data-qid="${esc(qid)}" aria-expanded="${questionCustomOpen ? 'true' : 'false'}">직접 입력</button>
              <span class="tv-q-dot" aria-hidden="true">·</span>
              <button type="button" class="tv-q-link" data-hm-qact="snooze-toggle" data-qid="${esc(qid)}" aria-expanded="${questionSnoozeOpen ? 'true' : 'false'}">나중에</button>
            </div>
            ${navHtml}
            <button type="button" class="tv-alert-chev" data-hm-qact="toggle" aria-label="질문 접기" aria-expanded="true" title="접기">⌃</button>
          </div>
        </div>
      </div>
    </div>`;
      return;
    }

    // r24: 기본(접힘) = 1안 컴팩트 1줄 액션 바 — 태그·제목·요약 + [오늘로 확정]·[내일로 미루기]·나중에·< 1/N >·⌄
    const quickBtns = [];
    if (choices.length) {
      if (primaryIsTodayFor(choices)) quickBtns.push(`<button type="button" class="tv-q-choice tv-q-primary hm-alert-quick-primary" data-hm-qact="confirm" data-qid="${esc(qid)}" title="${esc(choices[0])}">오늘로 확정</button>`);
      else quickBtns.push(`<button type="button" class="tv-q-choice tv-q-primary hm-alert-quick-primary" data-hm-qact="answer" data-qid="${esc(qid)}" data-choice="${esc(choices[0])}">${esc(choiceLabel(choices[0]))}</button>`);
      if (choices[1]) quickBtns.push(`<button type="button" class="tv-q-choice hm-alert-quick-second" data-hm-qact="answer" data-qid="${esc(qid)}" data-choice="${esc(choices[1])}">${esc(choiceLabel(choices[1]))}</button>`);
    }
    alertCardEl.innerHTML = `<div class="hm-alert-inner hm-alert-compact" data-alert-cat="${cat}" data-tq-id="${esc(qid)}">
      <span class="hm-alert-tag is-${cat}">${cat === 'required' ? IC.bell : IC.sun} ${catLabel}</span>
      <div class="tv-alert-main">
        <div class="tv-alert-line" data-hm-qact="toggle" role="button" tabindex="0" aria-expanded="false" title="눌러서 크게 보기">
          ${taskHtml}
          <p class="tv-q-text">${esc(entry.text || '')}</p>
        </div>
        <div class="tv-alert-detail" hidden></div>
      </div>
      <div class="hm-alert-quick">
        ${quickBtns.join('')}
        <button type="button" class="tv-q-link hm-alert-quick-snooze" data-hm-qact="snooze-toggle" data-qid="${esc(qid)}">나중에</button>
        ${navHtml}
        <button type="button" class="tv-alert-chev" data-hm-qact="toggle" aria-label="질문 펼치기" aria-expanded="false" title="펼치기">⌄</button>
      </div>
    </div>`;
  }

  /* ----------------------------- 좌측 내비게이션 -------------------------- */
  function renderNav(m, st) {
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
      if (navOpen.notes && memoPanel) memoPanel.render();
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
        navArchiveEl.innerHTML = (rowsDone + rowsArchived) || '<div class="hm-nav-empty">보관된 프로젝트 없음</div>';
      }
    }
  }

  /* ------------------------------ 위젯 HTML ------------------------------- */
  function hmRow(it, opts) {
    const o = opts || {};
    const done = it.status === 'done';
    const due = effectiveDueAt(it);
    const dateHtml = o.showDate && due ? `<span class="hm-item-date" title="원래 마감일 ${esc(due)}">${esc(shortDate(due))}</span>` : '';
    // r18: 연필 = 이 자리에서 제목 바로 수정, 휴지통 = 삭제(되돌리기 토스트). 평소 숨김 → 행 호버·포커스 시 표시
    const titleHtml = hmRename && hmRename.id === it.id
      ? `<input type="text" class="hm-item-rename" data-hm-rename="${esc(it.id)}" value="${esc(it.title)}" aria-label="제목 수정" autocomplete="off" />`
      : `<button type="button" class="hm-item-title" data-hm-act="title" data-id="${esc(it.id)}" title="${esc(it.title)} — 완료 전환">${esc(it.title)}</button>`;
    return `<li class="hm-item${done ? ' is-done' : ''}" data-hm-item="${esc(it.id)}">
      <button type="button" class="hm-check${done ? ' is-on' : ''}" data-hm-act="check" data-id="${esc(it.id)}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>
      ${titleHtml}
      ${it.important ? `<span class="hm-star" title="중요" aria-label="중요">${IC.star}</span>` : ''}
      ${dateHtml}
      <span class="hm-item-acts">
        <button type="button" class="hm-item-edit" data-hm-act="rename" data-id="${esc(it.id)}" title="제목 수정" aria-label="제목 수정">${IC.edit}</button>
        <button type="button" class="hm-item-del" data-hm-act="delete" data-id="${esc(it.id)}" title="삭제" aria-label="삭제">${trashIcon()}</button>
      </span>
    </li>`;
  }

  /* ---------- r18: 홈 목록 행 제목 인라인 수정 · 삭제 ---------- */
  function attachHmRename(inp, id) {
    let closed = false;
    const finish = (save) => {
      if (closed) return;
      closed = true;
      if (hmRename && hmRename.id === id) hmRename = null;
      const it = store.getState().items[id];
      const val = String(inp.value || '').trim();
      if (save && it && val && val !== it.title) {
        store.updateItem(id, { title: val }, { label: '제목 수정' });
        if (ui.toast) ui.toast('제목을 수정했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      } else {
        render();
      }
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
  }
  function startHomeRename(id) {
    const it = store.getState().items[id];
    if (!it) return;
    const row = root.querySelector(`.hm-item[data-hm-item="${id}"]`);
    const titleBtn = row && row.querySelector('.hm-item-title');
    if (!row || !titleBtn) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'hm-item-rename';
    inp.value = it.title;
    inp.setAttribute('data-hm-rename', id);
    inp.setAttribute('aria-label', '제목 수정');
    inp.setAttribute('autocomplete', 'off');
    titleBtn.replaceWith(inp);
    hmRename = { id, input: inp };
    attachHmRename(inp, id);
    inp.focus();
    if (inp.select) inp.select();
  }
  function deleteHomeItem(id) {
    const st = store.getState();
    const it = st.items[id];
    if (!it) return;
    if (hmRename && hmRename.id === id) hmRename = null;
    const kids = getChildrenIds(st, id);
    store.deleteItems([id], { label: '삭제', withDescendants: kids.length > 0 });
    const msg = kids.length ? `‘${it.title}’ 및 하위 ${kids.length}개를 삭제했어요.` : `‘${it.title}’을(를) 삭제했어요.`;
    if (ui.toast) ui.toast(msg, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
  }

  /* ---------- r34: 진행 중 프로젝트 카드 인라인 이름 수정 · 삭제 · 우클릭 메뉴 ---------- */
  function attachProjRename(inp, id) {
    let closed = false;
    const finish = (save) => {
      if (closed) return;
      closed = true;
      if (hmProjRename && hmProjRename.id === id) hmProjRename = null;
      const it = store.getState().items[id];
      const val = String(inp.value || '').trim();
      if (save && it && val && val !== it.title) {
        store.updateItem(id, { title: val }, { label: '프로젝트 이름 수정' });
        if (ui.toast) ui.toast(`프로젝트 이름을 ‘${val}’(으)로 수정했어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      } else {
        render();
      }
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
  }
  function startHomeProjRename(id) {
    const it = store.getState().items[id];
    if (!it) return;
    const card = root.querySelector(`.hm-proj-grid:not(.hm-proj-done) .hm-proj-card[data-proj-id="${id}"]`);
    const nameEl = card && card.querySelector('.hm-proj-name');
    if (!card || !nameEl) return;
    if (hmProjRename && hmProjRename.id === id && hmProjRename.input && hmProjRename.input.isConnected) { hmProjRename.input.focus(); if (hmProjRename.input.select) hmProjRename.input.select(); return; }
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'hm-proj-rename';
    inp.value = it.title;
    inp.setAttribute('data-hm-proj-rename', id);
    inp.setAttribute('aria-label', '프로젝트 이름 수정');
    inp.setAttribute('autocomplete', 'off');
    nameEl.replaceWith(inp);
    hmProjRename = { id, input: inp };
    attachProjRename(inp, id);
    inp.focus();
    if (inp.select) inp.select();
  }
  function deleteHomeProject(id) {
    const st = store.getState();
    const it = st.items[id];
    if (!it) return;
    if (hmProjRename && hmProjRename.id === id) hmProjRename = null;
    const kids = getChildrenIds(st, id);
    const doDelete = () => {
      const cur = store.getState().items[id];
      if (!cur) return;
      const k = getChildrenIds(store.getState(), id);
      const n = store.deleteItems([id], { label: '프로젝트 삭제', withDescendants: k.length > 0 });
      if (!n) return;
      const msg = k.length ? `‘${cur.title}’ 프로젝트 및 하위 ${k.length}개를 삭제했어요.` : `‘${cur.title}’ 프로젝트를 삭제했어요.`;
      if (ui.toast) ui.toast(msg, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); if (ui.toast) ui.toast('프로젝트 삭제를 되돌렸어요.'); } });
    };
    // 하위 작업이 없으면 즉시 삭제(Undo 1회) · 있으면 하위까지 통째로 지워지지 않게 확인 모달(기존 캔버스 삭제 확인 규칙과 동일)
    if (!kids.length) { doDelete(); return; }
    if (ui.confirm) {
      ui.confirm({
        title: '프로젝트를 삭제할까요?',
        message: `‘${it.title}’ 프로젝트와 하위 작업 ${kids.length}개를 함께 삭제합니다. 캔버스 노드와 연결선도 함께 사라지며, 삭제 후 [되돌리기]나 Ctrl+Z 로 복원할 수 있습니다.`,
        confirmLabel: '삭제',
        danger: true,
        onConfirm: doDelete,
      });
    } else {
      doDelete();
    }
  }
  function hideHmProjMenu() {
    if (hmProjMenuEl && hmProjMenuEl.el && hmProjMenuEl.el.parentElement) hmProjMenuEl.el.parentElement.removeChild(hmProjMenuEl.el);
    hmProjMenuEl = null;
  }
  function showHomeProjMenu(projId, clientX, clientY) {
    hideHmProjMenu();
    hideHmRowMenu();
    const it = store.getState().items[projId];
    if (!it) return;
    const menu = document.createElement('div');
    menu.id = 'hm-proj-menu';
    menu.className = 'canvas-context-menu row-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', '프로젝트 메뉴');
    menu.dataset.hmProjItem = projId;
    menu.innerHTML =
      '<button type="button" class="ctx-item" role="menuitem" data-hm-proj-menu="open">캔버스에서 보기</button>' +
      '<div class="ctx-sep" aria-hidden="true"></div>' +
      '<button type="button" class="ctx-item" role="menuitem" data-hm-proj-menu="rename">이름 수정</button>' +
      '<button type="button" class="ctx-item ctx-danger" role="menuitem" data-hm-proj-menu="delete">삭제</button>';
    hmPlaceMenu(menu, clientX, clientY);
    hmProjMenuEl = { el: menu, itemId: projId };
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
    // r30: 진행 중 프로젝트 위젯의 + 는 '프로젝트' 추가 — 전용 placeholder/aria-label
    const placeholder = key === 'today' ? '오늘 할 일 추가' : key === 'scheduled' ? '예정 작업 추가' : key === 'projects' ? '새 프로젝트 이름 입력 후 Enter' : '날짜 없는 할 일 추가';
    const inputLabel = key === 'projects' ? '새 프로젝트 이름 입력' : `${WS_WIDGET_TITLE[key]} 작업 빠른 추가`;
    return `<form class="hm-quick-form" data-hm-qform="${key}" autocomplete="off">
      <input type="text" class="hm-quick-input" data-hm-qinput="${key}" value="${esc(hmQuick.draft || '')}" placeholder="${placeholder}" aria-label="${esc(inputLabel)}" autocomplete="off" />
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
      return `${quickFormHtml('today')}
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
          <button type="button" class="hm-date-box" data-hm-date-box="${esc(d)}" title="클릭해서 예정 날짜 변경" aria-label="${esc(shortDate(d))} — 클릭해서 예정 날짜 변경"><b>${esc(db.num)}</b><span>${esc(db.wk)}</span></button>
          <ul class="hm-list">${groups.get(d).map((it) => hmRow(it, {})).join('')}</ul>
        </div>`;
      }).join('');
      return `${quickFormHtml('scheduled')}${blocks}`;
    }
    if (key === 'unscheduled') {
      // r26: 목록만 스크롤(미정 목록이 길어도 하단 버튼은 카드 하단 고정) · 하단 '+ 빠른 추가' → '캔버스에서 정리 →'(화면 전환·포커스만, 데이터 변경 없음)
      const rows = m.undated.map((it) => hmRow(it, {})).join('');
      return `${quickFormHtml('unscheduled')}
        <div class="hm-unsched-scroll">
          <ul class="hm-list">${rows}</ul>
          ${m.undated.length ? '' : '<div class="hm-empty">날짜 미정 작업이 없어요.</div>'}
        </div>
        <button type="button" class="hm-unsched-goto" data-hm-act="canvas-organize" data-key="unscheduled" title="노드 캔버스로 이동해 미정 작업을 찾기 쉽게 보여줍니다 · 작업을 옮기거나 바꾸지 않아요">캔버스에서 정리 →</button>`;
    }
    if (key === 'projects') {
      if (!m.projects.length && !m.completedProjects.length) return `${quickFormHtml('projects')}<div class="hm-empty">진행 중인 프로젝트가 없어요.</div>`;
      const cards = m.projects.map((p) => {
        const dday = p.dueDays == null ? '' : p.dueDays < 0 ? `D+${-p.dueDays}` : p.dueDays === 0 ? 'D-DAY' : `D-${p.dueDays}`;
        // r34: 호버/포커스/터치 시 ✏️ 이름 수정 · 🗑️ 삭제 버튼 — 카드 클릭(캔버스 이동)과 분리
        const nameHtml = hmProjRename && hmProjRename.id === p.item.id
          ? `<input type="text" class="hm-proj-rename" data-hm-proj-rename="${esc(p.item.id)}" value="${esc(p.item.title)}" aria-label="프로젝트 이름 수정" autocomplete="off" />`
          : `<span class="hm-proj-name">${esc(p.item.title)}</span>`;
        return `<div class="hm-proj-card" role="button" tabindex="0" data-hm-act="project-open" data-id="${esc(p.item.id)}" data-proj-id="${esc(p.item.id)}" title="${esc(p.item.title)} — 캔버스에서 보기 (드래그해서 순서 변경 · 우클릭 메뉴)">
          <span class="hm-proj-row">
            <span class="hm-proj-main">
              <span class="hm-proj-top"><span class="hm-proj-ico" aria-hidden="true">${IC.folder}</span>${nameHtml}<span class="hm-proj-pct">${p.pct}%</span></span>
              <span class="hm-proj-bar"><i style="width:${p.pct}%"></i></span>
              <span class="hm-proj-meta">${p.total ? `${p.done}/${p.total} 완료` : '하위 작업 없음'}${dday ? ` · <b>${dday}</b>` : ''}</span>
            </span>
            <span class="hm-proj-acts">
              <button type="button" class="hm-proj-edit" data-hm-proj-act="rename" data-id="${esc(p.item.id)}" title="이름 수정" aria-label="프로젝트 이름 수정">${IC.edit}</button>
              <button type="button" class="hm-proj-del" data-hm-proj-act="delete" data-id="${esc(p.item.id)}" title="프로젝트 삭제" aria-label="프로젝트 삭제">${trashIcon()}</button>
            </span>
          </span>
        </div>`;
      }).join('');
      const doneCards = m.completedProjects.length
        ? `<div class="hm-proj-done-block"><span class="hm-proj-done-label">완료된 프로젝트 ${m.completedProjects.length}</span><div class="hm-proj-grid hm-proj-done">${m.completedProjects.map((p) => `<div class="hm-proj-card is-done" data-hm-act="project-open" data-id="${esc(p.item.id)}" role="button" tabindex="0" title="${esc(p.item.title)} — 캔버스에서 보기"><span class="hm-proj-top"><span class="hm-proj-ico" aria-hidden="true">${IC.check}</span><span class="hm-proj-name">${esc(p.item.title)}</span><span class="hm-proj-pct">100%</span></span><span class="hm-proj-meta">${p.done}/${p.total} 완료</span></button>`).join('')}</div></div>`
        : '';
      return `${quickFormHtml('projects')}<div class="hm-proj-grid">${cards}</div>${doneCards}`;
    }
    if (key === 'calendar') return `<div class="tw tw-cal" data-tw-cal>${twCalendarHtml()}</div>`;
    if (key === 'focus') return twFocusHtml();
    return '';
  }

  function buildWidgetEl(key, w) {
    const collapsed = !!w.collapsed;
    const countMap = {
      today: model.todayTotal, scheduled: model.upcoming.length, unscheduled: model.undated.length, projects: model.projects.length,
    };
    const count = countMap[key];
    const el = document.createElement('article');
    el.className = `hm-widget hm-w-${key} hm-card${collapsed ? ' is-collapsed' : ''}${w.locked ? ' is-locked' : ''}${w.h > 0 ? ' is-manualh' : ' is-autoh'}${key === 'focus' && twFocusMini() ? ' is-mini' : ''}`;
    el.dataset.hmWidget = key;
    el.dataset.bentoKey = key;
    el.tabIndex = 0;
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', `${WS_WIDGET_TITLE[key] || key} 위젯`);
    const quickable = key === 'today' || key === 'scheduled' || key === 'unscheduled' || key === 'projects';
    el.innerHTML = `<header class="hm-w-head" data-hm-drag="1">
        <span class="hm-w-ico" aria-hidden="true">${WIDGET_ICON[key] || IC.folder}</span>
        <h3 class="hm-w-title">${esc(WS_WIDGET_TITLE[key] || key)}</h3>
        ${count != null ? `<span class="hm-w-count" title="전체 ${count}개">${count}</span>` : ''}
        ${w.locked ? `<span class="hm-w-lockmark" title="위치 잠금됨" aria-label="위치 잠금됨">${IC.lock}</span>` : ''}
        <span class="hm-w-tools">
          ${quickable ? `<button type="button" class="hm-w-btn" data-hm-act="quick-add" data-key="${key}" aria-label="${esc(WS_WIDGET_TITLE[key])}에 추가" title="작업 추가">${IC.plus}</button>` : ''}
          <button type="button" class="hm-w-btn hm-w-collapse" data-hm-act="collapse" data-key="${key}" aria-label="${collapsed ? '위젯 펼치기' : '위젯 접기'}" title="${collapsed ? '펼치기' : '접기'}" aria-expanded="${collapsed ? 'false' : 'true'}">${collapsed ? IC.chevR : IC.chevD}</button>
          <button type="button" class="hm-w-btn" data-hm-act="more" data-key="${key}" aria-label="더보기" title="더보기" aria-haspopup="menu">${IC.more}</button>
        </span>
      </header>
      ${collapsed ? '' : `<div class="hm-w-body">${bodyHtml(key, model)}</div>`}
      <div class="hm-resize-handle hm-rz-e" data-hm-resize="e" aria-hidden="true" title="드래그해서 너비(열) 조절"></div>
      <div class="hm-resize-handle hm-rz-s" data-hm-resize="s" aria-hidden="true" title="드래그해서 높이 조절 · 더블클릭하면 내용에 맞춤"></div>
      <div class="hm-resize-corner" data-hm-resize="se" aria-hidden="true" title="드래그해서 크기 조절"></div>`;
    return el;
  }

  /* ----------------------- 벤토 레이아웃 계산·적용 ------------------------ */
  /* r18: 넓은 화면에서는 오른쪽 마지막 3열을 고정 px 폭 레일(기본 300 · 240~480)로 두고
   *      왼쪽 9열(요약·확인 필요·오늘·예정·미정·프로젝트)이 남은 가용 폭을 나눠 쓴다. */
  function railSetting(ws) {
    return clampHomeRailWidth(ws && ws.railWidth != null ? ws.railWidth : HOME_RAIL_DEFAULT);
  }
  function gridMetrics(ws, railOverride) {
    const width = Math.max(320, canvasEl.clientWidth || layerEl.clientWidth || 900);
    const cols = bentoColumnsFor(width);
    let colW = (width - GAP * (cols - 1)) / cols;
    let xs = null;
    let railActive = false;
    let railW = 0;
    let railMax = HOME_RAIL_MAX;
    if (cols >= 12 && width >= RAIL_ACTIVE_MIN_CANVAS) {
      railActive = true;
      const leftCols = cols - 3;
      railMax = Math.max(HOME_RAIL_MIN, Math.min(HOME_RAIL_MAX, width - GAP - RAIL_MIN_LEFT));
      const want = clampHomeRailWidth(railOverride != null ? railOverride : railSetting(ws));
      railW = Math.max(HOME_RAIL_MIN, Math.min(railMax, want));
      const leftW = Math.max(220, width - GAP - railW);
      colW = (leftW - GAP * (leftCols - 1)) / leftCols;
      const railColW = (railW - GAP * 2) / 3;
      xs = [0];
      for (let c = 1; c <= cols; c += 1) {
        xs.push(c <= leftCols ? xs[c - 1] + colW + GAP : xs[c - 1] + railColW + GAP);
      }
    }
    return { width, cols, colW, railActive, railW, railMax, xs };
  }
  function spanWidth(span, metrics, col) {
    if (metrics && metrics.xs) {
      const c0 = Math.max(0, Math.min(metrics.cols, col || 0));
      const c1 = Math.max(0, Math.min(metrics.cols, c0 + span));
      return Math.round(metrics.xs[c1] - GAP - metrics.xs[c0]);
    }
    return Math.round(span * metrics.colW + (span - 1) * GAP);
  }
  /** r18: 포인터 x → 열 인덱스(고정폭 레일이 있으면 비균등 xs 기준으로 가장 가까운 열) */
  function colAtX(px, metrics, span) {
    if (metrics && metrics.xs) {
      const maxCol = Math.max(0, metrics.cols - span);
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c <= maxCol; c += 1) {
        const d = Math.abs(metrics.xs[c] - px);
        if (d < bestD) { bestD = d; best = c; }
      }
      return best;
    }
    return bentoColAt(px, metrics.width, metrics.cols, span, GAP);
  }
  function updateRailHandle(metrics, ws) {
    if (!railResizer) return;
    const inRail = HOME_WIDGET_KEYS.some((k) => {
      if (k !== 'calendar' && k !== 'focus') return false;
      const w = ws && ws.widgets && ws.widgets[k];
      if (!w || w.present === false || w.docked) return false;
      return (w.col + w.span) > 9; // 오른쪽 레일 열(9~11)에 걸쳐 있으면 표시
    });
    const show = !!(metrics && metrics.railActive && inRail);
    railResizer.hidden = !show;
    if (!show) return;
    const leftW = metrics.xs[9] - GAP;
    railResizer.style.left = `${2 + leftW + GAP / 2}px`;
    // r20: 레일 리사이저 높이를 오른쪽 레일 위젯들의 현재 세로 범위로 제한 — 아래 전체 폭 카드 위를 가로지르지 않게
    const railEls = ['calendar', 'focus'].map((k) => layerEl.querySelector(`.hm-widget[data-hm-widget="${k}"]`)).filter(Boolean);
    if (railEls.length) {
      const parentRect = (railResizer.offsetParent || stageEl).getBoundingClientRect();
      let top = Infinity, bottom = -Infinity;
      for (const el of railEls) { const r = el.getBoundingClientRect(); top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom); }
      const topPx = Math.max(0, Math.round(top - parentRect.top));
      const heightPx = Math.max(140, Math.round(bottom - top));
      railResizer.style.top = `${topPx}px`;
      railResizer.style.height = `${heightPx}px`;
      railResizer.style.bottom = 'auto';
    }
    railResizer.setAttribute('aria-valuemin', String(HOME_RAIL_MIN));
    railResizer.setAttribute('aria-valuemax', String(Math.round(metrics.railMax || HOME_RAIL_MAX)));
    railResizer.setAttribute('aria-valuenow', String(Math.round(metrics.railW)));
    railResizer.setAttribute('aria-valuetext', `${Math.round(metrics.railW)}px`);
  }
  function baseSpan(span, cols) {
    if (cols >= 12) return span;
    return Math.max(1, Math.min(12, Math.round(span * 12 / cols)));
  }
  function baseCol(col, cols) {
    if (cols >= 12) return col;
    return Math.max(0, Math.min(11, Math.round(col * 12 / cols)));
  }

  function computeLayout(ws, overrides, measure, metricsOpt) {
    const metrics = metricsOpt || gridMetrics(ws);
    const { cols, width } = metrics;
    const fixedSpan = cols >= 12 ? 9 : cols;
    const items = [];
    for (const key of HOME_WIDGET_KEYS) {
      const w = ws.widgets[key];
      if (!w || w.present === false || w.docked) continue;
      const ov = (overrides && overrides[key]) || {};
      const bSpan0 = ov.span != null ? ov.span : w.span;
      const bCol0 = ov.col != null ? ov.col : w.col;
      const rSpan = responsiveSpan(bSpan0, cols);
      const rCol = responsiveCol(bCol0, bSpan0, cols);
      const span = ov.rSpan != null ? ov.rSpan : (ov.span != null ? responsiveSpan(ov.span, cols) : rSpan);
      const col = ov.rCol != null ? ov.rCol : (ov.col != null ? responsiveCol(ov.col, bSpan0, cols) : rCol);
      const mh = ov.measuredH != null ? ov.measuredH : measure(key);
      items.push({
        key,
        order: ov.order != null ? ov.order : w.order,
        col,
        span,
        rCol: col,
        rSpan: span,
        locked: w.locked && !ov.unlock ? true : false,
        x: w.x, y: w.y,
        measuredH: mh,
      });
    }
    // 잠금 위젯은 packHomeBento 가 px 좌표(x,y)로 고정 배치한다
    for (const it of items) {
      if (it.locked) { it.col = it.rCol; it.span = it.rSpan; }
    }
    const fixed = [
      { key: 'kpi', col: 0, span: fixedSpan, h: measure('kpi'), y: 0, order: -2 },
      { key: 'alert', col: 0, span: fixedSpan, h: measure('alert'), y: 0, order: -1 },
    ];
    const res = packHomeBento(items, { cols, width, gap: GAP, fixed, railWidth: metrics.railActive ? metrics.railW : undefined });
    return { metrics, res };
  }

  function setPxStyle(el, prop, px) {
    const v = `${px}px`;
    if (el.style[prop] !== v) el.style[prop] = v;
  }

  function applyPositions(layout, exceptKey) {
    for (const [key, pos] of Object.entries(layout.res.positions)) {
      if (key === exceptKey) continue;
      const el = key === 'kpi' ? kpiEl : key === 'alert' ? alertCardEl : layerEl.querySelector(`.hm-widget[data-hm-widget="${key}"]`);
      if (!el) continue;
      setPxStyle(el, 'left', pos.x);
      setPxStyle(el, 'top', pos.y);
      setPxStyle(el, 'width', pos.w);
      const widget = store.getState().settings.homeWorkspace.widgets[key];
      const manual = widget && widget.h > 0 && key !== 'kpi' && key !== 'alert';
      if (manual) {
        setPxStyle(el, 'height', pos.h);
      } else if (el.style.height !== '') {
        el.style.height = '';
      }
    }
    const layerH = `${Math.max(240, layout.res.height + 28)}px`;
    if (layerEl.style.height !== layerH) layerEl.style.height = layerH;
  }

  function measureMap() {
    const out = {};
    out.kpi = kpiEl ? Math.max(64, kpiEl.offsetHeight || 84) : 84;
    out.alert = alertCardEl ? Math.max(44, alertCardEl.offsetHeight || 52) : 52;
    layerEl.querySelectorAll('.hm-widget').forEach((el) => {
      const k = el.dataset.hmWidget;
      if (k) out[k] = Math.max(60, el.offsetHeight || widgetMinH(k));
    });
    return out;
  }

  function doLayout(ws, railOverride) {
    const metrics = gridMetrics(ws, railOverride);
    // 먼저 폭을 지정해야 높이 측정이 정확하다
    for (const key of HOME_WIDGET_KEYS) {
      const w = ws.widgets[key];
      if (!w || w.present === false || w.docked) continue;
      const el = layerEl.querySelector(`.hm-widget[data-hm-widget="${key}"]`);
      if (!el) continue;
      const rSpan = responsiveSpan(w.span, metrics.cols);
      const rCol = responsiveCol(w.col, w.span, metrics.cols);
      setPxStyle(el, 'width', spanWidth(rSpan, metrics, rCol));
    }
    setPxStyle(kpiEl, 'width', spanWidth(metrics.cols >= 12 ? 9 : metrics.cols, metrics, 0));
    setPxStyle(alertCardEl, 'width', spanWidth(metrics.cols >= 12 ? 9 : metrics.cols, metrics, 0));
    let layout = null;
    let prevSig = '';
    for (let pass = 0; pass < 3; pass += 1) {
      const mm = measureMap();
      layout = computeLayout(ws, null, (k) => mm[k] || 120, metrics);
      const sig = JSON.stringify(Object.fromEntries(Object.entries(layout.res.positions).map(([k, p]) => [k, [p.x, p.y, p.w, p.h]])));
      if (sig === prevSig) break;
      prevSig = sig;
      applyPositions(layout);
    }
    curLayout = layout;
    measuredHeights = measureMap();
    updateRailHandle(metrics, ws);
    return layout;
  }

  /* ------------------- 동적 높이 변화 감지 · 벤토 재배치 -------------------
   * 캘린더 날짜 펼침·월 이동·할 일 추가, 오늘의 이전 미완료 펼침, 집중 도구 설정 열기,
   * 위젯 안 작업 추가·삭제처럼 콘텐츠 높이가 바뀌면(스토어 렌더 없이 DOM만 바뀌는 경우 포함)
   * 실제 DOM 높이를 다시 측정해 packHomeBento 로 아래 위젯들을 16px 간격으로 밀어낸다.
   *  - ResizeObserver: 모든 홈 벤토 카드(고정 카드 + 자유 위젯)의 크기 변화 감지
   *  - 명시적 콜백(onLayoutChange): timewidgets 의 달력·설정 토글 직후 즉시 예약
   *  - requestAnimationFrame 으로 한 프레임에 1회만 실행 · 드래그 중에는 건너뜀
   */
  function measureElH(key, el) {
    if (!el) return 0;
    if (key === 'kpi') return Math.max(64, el.offsetHeight || 0);
    if (key === 'alert') return Math.max(44, el.offsetHeight || 0);
    return Math.max(60, el.offsetHeight || widgetMinH(key));
  }

  function heightsChanged(heights) {
    for (const [key, h] of Object.entries(heights)) {
      if (measuredHeights[key] == null) continue;
      if (Math.abs(h - measuredHeights[key]) >= 1) return true;
    }
    return false;
  }

  function scheduleRelayout() {
    if (relayoutRaf || drag || dockDrag || railDrag || navDrag) return;
    const run = () => {
      relayoutRaf = 0;
      if (drag || dockDrag || railDrag || navDrag) return;
      if (!layerEl || !layerEl.clientWidth) return;
      if (!heightsChanged(measureMap())) return;
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      doLayout(ws);
    };
    if (typeof requestAnimationFrame === 'function') relayoutRaf = requestAnimationFrame(run);
    else run();
  }

  function syncLayoutObserver() {
    if (!layoutObserver) return;
    layoutObserver.disconnect();
    if (kpiEl) layoutObserver.observe(kpiEl);
    if (alertCardEl) layoutObserver.observe(alertCardEl);
    layerEl.querySelectorAll('.hm-widget').forEach((el) => layoutObserver.observe(el));
  }

  if (typeof ResizeObserver === 'function') {
    layoutObserver = new ResizeObserver((entries) => {
      if (drag || dockDrag || railDrag || navDrag) return;
      const heights = {};
      for (const en of entries) {
        const el = en.target;
        if (!el) continue;
        if (el !== kpiEl && el !== alertCardEl && !layerEl.contains(el)) continue;
        const key = el === kpiEl ? 'kpi' : el === alertCardEl ? 'alert' : (el.dataset && el.dataset.hmWidget);
        if (!key) continue;
        heights[key] = measureElH(key, el);
      }
      if (heightsChanged(heights)) scheduleRelayout();
    });
  }

  /* ------------------------------ 도킹 렌더 ------------------------------- */
  function mountDockTree(tree, panels, path, side) {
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
    const na = mountDockTree(tree.a, panels, `${p}a`, side);
    const nb = mountDockTree(tree.b, panels, `${p}b`, side);
    if (na) a.appendChild(na);
    if (nb) b.appendChild(nb);
    const sep = document.createElement('div');
    sep.className = `hm-dock-sep axis-${tree.axis}`;
    sep.dataset.hmSep = side || '1';
    sep.dataset.hmAxis = tree.axis;
    sep.dataset.hmPath = p;
    sep.setAttribute('role', 'separator');
    sep.setAttribute('aria-orientation', tree.axis === 'x' ? 'vertical' : 'horizontal');
    sep.title = '드래그해서 양쪽 패널 크기 조절';
    split.append(a, sep, b);
    return split;
  }

  function renderWidgets(ws) {
    if (drag || railDrag || navDrag) return;
    hmRename = null;
    hmProjRename = null;
    layerEl.querySelectorAll('.hm-widget').forEach((n) => n.remove());
    if (!kpiEl.parentNode) layerEl.appendChild(kpiEl);
    if (!alertCardEl.parentNode) layerEl.appendChild(alertCardEl);
    if (dockRightEl) dockRightEl.innerHTML = '';
    if (dockBottomEl) dockBottomEl.innerHTML = '';
    const panels = {};
    for (const key of HOME_WIDGET_KEYS) {
      const w = ws.widgets[key];
      if (!w || w.present === false) continue;
      const el = buildWidgetEl(key, w);
      el.dataset.docked = w.docked ? '1' : '0';
      if (w.docked && (w.dockSide === 'right' || w.dockSide === 'bottom')) {
        el.classList.add('is-docked');
        panels[key] = el;
      } else {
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
        if (!effectiveTree) {
          for (const k of order) { if (panels[k]) elD.appendChild(panels[k]); }
        } else {
          const node = mountDockTree(effectiveTree, panels, '', side);
          if (node) elD.appendChild(node);
          for (const k of order) if (!dockLeaves(effectiveTree).includes(k) && panels[k]) elD.appendChild(panels[k]);
        }
      }
    }
  }

  function applyTimeUpdates() {
    if (typeof document === 'undefined') return;
    twRefreshCalendars();
  }

  /* ------------------------------ 렌더 진입점 ----------------------------- */
  function render() {
    if (!root) return;
    if (drag || railDrag || navDrag) return;
    const st = store.getState();
    const today = store.today();
    applyNavWidth(st);
    model = buildModel(st, today);
    const ws = normalizeHomeWorkspace(st.settings.homeWorkspace);
    renderKpis(model);
    renderAlert();
    renderNav(model, st);
    renderWidgets(ws);
    doLayout(ws);
    syncLayoutObserver();
    requestAnimationFrame(() => {
      applyTimeUpdates();
      if (hmQuick) {
        const inp = root.querySelector(`[data-hm-qinput="${hmQuick.key}"]`);
        if (inp && inp.focus && document.activeElement !== inp) inp.focus();
      }
    });
    if (!ws.placed && !packScheduled) {
      packScheduled = true;
      requestAnimationFrame(() => {
        packScheduled = false;
        const ws2 = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
        if (!ws2.placed) packDefaults(ws2);
      });
    }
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
    const el = root.querySelector(`.hm-widget[data-hm-widget="${key}"]`);
    if (!el) return;
    if (el.scrollIntoView) {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { el.scrollIntoView(); }
    }
    el.classList.remove('hm-flash');
    void el.offsetWidth;
    el.classList.add('hm-flash');
    setTimeout(() => el.classList.remove('hm-flash'), GLOW_MS);
  }
  /* r18: '이전 미완료' 통계 클릭 → 펼쳐진 이전 미완료 블록에 앰버 글로우(약 3초 유지) */
  function glowPrevBlock() {
    const block = root.querySelector('.hm-w-today .hm-prev-block');
    if (!block) return;
    block.classList.remove('is-glow');
    void block.offsetWidth;
    block.classList.add('is-glow');
    if (prevGlowTimer) clearTimeout(prevGlowTimer);
    prevGlowTimer = setTimeout(() => {
      prevGlowTimer = null;
      const cur = root.querySelector('.hm-w-today .hm-prev-block');
      if (cur) cur.classList.remove('is-glow');
    }, GLOW_MS);
  }

  /* -------------------- r18: 홈 왼쪽 내비 너비(200~480) -------------------- */
  function navWidthOf(st) {
    const raw = st && st.settings ? st.settings.homeNavWidth : null;
    if (raw == null) return HOME_NAV_DEFAULT;
    return clampHomeNavWidth(raw);
  }
  function applyNavWidth(st) {
    if (!navEl) return;
    // 1180px 이하(아이패드·좁은 창)에서는 CSS 반응형 내비 폭(198/188/64px)을 그대로 쓴다
    const narrow = typeof window !== 'undefined' && window.innerWidth && window.innerWidth <= 1180;
    const w = navWidthOf(st);
    const nextW = narrow ? '' : `${w}px`;
    // r17 .hm-nav width transition(200ms) 때문에 바로 이어지는 doLayout 이 옛 폭을 읽지 않도록,
    // 폭이 실제로 바뀌는 순간에만 전환을 잠시 끄고(레이아웃 강제 후) 되돌린다.
    const changed = (navEl.style.width || '') !== nextW;
    if (changed) navEl.style.transition = 'none';
    if (narrow) {
      navEl.style.width = '';
      navEl.style.flexBasis = '';
      if (navResizer) navResizer.hidden = true;
    } else {
      navEl.style.width = nextW;
      navEl.style.flexBasis = nextW;
      if (navResizer) {
        navResizer.hidden = false;
        navResizer.setAttribute('aria-valuenow', String(w));
        navResizer.setAttribute('aria-valuetext', `${w}px`);
      }
    }
    if (changed) {
      void navEl.offsetWidth;
      navEl.style.transition = '';
    }
  }
  /* r18: 오른쪽 레일 너비 드래그(240~480) */
  function showRailBadge(w) {
    if (!railBadge) return;
    railBadge.hidden = false;
    railBadge.textContent = `${Math.round(w)}px`;
  }
  function onRailPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (!curLayout || !curLayout.metrics || !curLayout.metrics.railActive) return;
    e.preventDefault();
    e.stopPropagation();
    const m = curLayout.metrics;
    railDrag = { pointerId: e.pointerId, startX: e.clientX, startW: m.railW, w: m.railW, max: m.railMax || HOME_RAIL_MAX, moved: false };
    if (railResizer) railResizer.classList.add('is-active');
    if (document.body && document.body.classList) document.body.classList.add('hm-rail-resizing');
    try { railResizer.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    showRailBadge(m.railW);
  }
  function onRailDragMove(e) {
    const d = railDrag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 2) return;
    d.moved = true;
    const w = Math.max(HOME_RAIL_MIN, Math.min(d.max, Math.round(d.startW - dx)));
    if (w === d.w) return;
    d.w = w;
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
    doLayout(ws, w);
    showRailBadge(w);
  }
  function finishRailDrag(e) {
    const d = railDrag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    railDrag = null;
    if (railResizer) railResizer.classList.remove('is-active');
    if (document.body && document.body.classList) document.body.classList.remove('hm-rail-resizing');
    if (railBadge) railBadge.hidden = true;
    if (d.moved && d.w !== d.startW) {
      store.setHomeRailWidth(d.w, { label: '홈 오른쪽 영역 너비 조절' });
    } else {
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      doLayout(ws);
    }
  }
  /* r18: 왼쪽 내비게이션 너비 드래그(200~480) */
  function onNavPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (!navEl) return;
    if (typeof window !== 'undefined' && window.innerWidth && window.innerWidth <= 1180) return;
    e.preventDefault();
    e.stopPropagation();
    const st = store.getState();
    navDrag = { pointerId: e.pointerId, startX: e.clientX, startW: navWidthOf(st), w: navWidthOf(st), moved: false };
    if (navResizer) navResizer.classList.add('is-active');
    if (document.body && document.body.classList) document.body.classList.add('hm-nav-resizing');
    try { navResizer.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  }
  function onNavDragMove(e) {
    const d = navDrag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) < 2) return;
    d.moved = true;
    const w = Math.max(HOME_NAV_MIN, Math.min(HOME_NAV_MAX, Math.round(d.startW + dx)));
    if (w === d.w) return;
    d.w = w;
    navEl.style.width = `${w}px`;
    navEl.style.flexBasis = `${w}px`;
    if (navResizer) { navResizer.setAttribute('aria-valuenow', String(w)); navResizer.setAttribute('aria-valuetext', `${w}px`); }
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
    doLayout(ws);
  }
  function finishNavDrag(e) {
    const d = navDrag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    navDrag = null;
    if (navResizer) navResizer.classList.remove('is-active');
    if (document.body && document.body.classList) document.body.classList.remove('hm-nav-resizing');
    if (d.moved && d.w !== d.startW) {
      store.setSetting('homeNavWidth', d.w);
      if (ui.toast) ui.toast(`왼쪽 내비 너비를 ${d.w}px로 조절했어요.`, 'success', { actionLabel: '기본값', onAction: () => { store.setSetting('homeNavWidth', HOME_NAV_DEFAULT); } });
    } else {
      applyNavWidth(store.getState());
    }
  }

  /* --------------------------- 위젯 메뉴(더보기/우클릭) -------------------- */
  function menuItemsHtml(key) {
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
    const w = ws.widgets[key];
    if (!w) return '';
    const canCanvas = key === 'calendar' || key === 'focus';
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

  /* ------------------------------ 도킹 미리보기 --------------------------- */
  function dockTargetAt(clientX, clientY, draggedKey) {
    const cr = canvasEl.getBoundingClientRect();
    const dr = dockRightEl && !dockRightEl.hidden ? dockRightEl.getBoundingClientRect() : null;
    const db = dockBottomEl && !dockBottomEl.hidden ? dockBottomEl.getBoundingClientRect() : null;
    const inside = (r) => r && clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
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
      const last = widgets.filter((x) => x.dataset.hmWidget !== draggedKey).pop();
      return { side, anchor: last ? last.dataset.hmWidget : null, edge: side === 'right' ? 'bottom' : 'right', rect: panelR };
    }
    const zone = DOCK_ZONE;
    const nearRight = cr.right - clientX <= zone && clientX <= cr.right + 4;
    const nearBottom = cr.bottom - clientY <= zone && clientY <= cr.bottom + 4;
    if (nearRight && nearBottom) {
      return (cr.right - clientX) <= (cr.bottom - clientY)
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
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      const wT = Math.min(ws.dock.right.size, sr.width * 0.46);
      r = { left: sr.right - wT, top: sr.top, width: wT, height: sr.height };
    } else {
      const sr = stageEl.getBoundingClientRect();
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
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
    // r20: 간단히(미니) 모드에서는 헤더가 숨겨지므로 숫자 영역을 잡고 드래그해도 이동할 수 있다
    const miniHost = !head && t.closest('.hm-widget.is-mini') ? t.closest('.hm-widget') : null;
    const wEl = head ? head.closest('.hm-widget') : miniHost;
    if (!wEl) return;
    const fromMini = !head;
    const key = wEl.dataset.hmWidget;
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
    const w = ws.widgets[key];
    if (!w || w.locked || w.docked) return;
    const pos = curLayout && curLayout.res.positions[key];
    if (!pos) return;
    const metrics = gridMetrics(ws);
    drag = {
      type: 'move', key, el: wEl, pointerId: e.pointerId,
      startX: e.clientX, startY: e.clientY, moved: false,
      startPos: { x: pos.x, y: pos.y, w: pos.w, h: pos.h, col: pos.col, span: pos.span },
      metrics, dockTarget: null, preview: null,
      fromMini, deferCapture: fromMini,
    };
    if (!fromMini) {
      e.preventDefault();
      try { wEl.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    }
  }

  function buildPreview(d, overrides) {
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
    const mm = measureMap();
    return computeLayout(ws, overrides, (k) => mm[k] || 120, d.metrics);
  }

  function onWindowPointerMove(e) {
    if (railDrag) { onRailDragMove(e); return; }
    if (navDrag) { onNavDragMove(e); return; }
    if (dockDrag) { onDockResizeMove(e); return; }
    if (!drag) return;
    if (drag.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    // r20: 끌기 시작한 뒤에만 포인터 캡처(미니 모드 숫자 클릭이 click 으로 도달하도록) · 드래그 중 모든 이동 transition 정지(잔상 제거)
    if (drag.deferCapture) { drag.deferCapture = false; try { drag.el.setPointerCapture(drag.pointerId); } catch (err) { /* 무시 */ } }
    document.body.classList.add('hm-layout-dragging');

    if (drag.type === 'move') {
      const d = drag;
      d.el.classList.add('is-dragging');
      const nx = d.startPos.x + dx;
      const ny = d.startPos.y + dy;
      d.el.style.left = `${nx}px`;
      d.el.style.top = `${ny}px`;

      // 도킹 대상 확인(가장자리/도킹 패널)
      const dockT = dockTargetAt(e.clientX, e.clientY, d.key);
      if (dockT) {
        hidePlaceholder();
        showDockPreview(dockT);
        d.dockTarget = dockT;
        d.el.classList.add('is-dock-hover');
        return;
      }
      d.dockTarget = null;
      d.el.classList.remove('is-dock-hover');
      hideDockPreview();

      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      const { cols } = d.metrics;
      const span = responsiveSpan(ws.widgets[d.key].span, cols);
      const col = colAtX(nx, d.metrics, span);
      // 삽입 순서: 현재 레이아웃의 다른 카드 중심선과 포인터 y 비교
      const others = HOME_WIDGET_KEYS.filter((k) => k !== d.key && ws.widgets[k] && ws.widgets[k].present !== false && !ws.widgets[k].docked)
        .sort((a, b) => ws.widgets[a].order - ws.widgets[b].order);
      const pointerCenterY = ny + d.startPos.h / 2;
      let insertAt = others.length;
      for (let i = 0; i < others.length; i += 1) {
        const p = curLayout.res.positions[others[i]];
        if (!p) continue;
        if (p.y + p.h / 2 > pointerCenterY) { insertAt = i; break; }
      }
      const orderKeys = others.slice();
      orderKeys.splice(insertAt, 0, d.key);
      const overrides = { [d.key]: { rCol: col, col: baseCol(col, cols), span: baseSpan(span, cols), rSpan: span } };
      orderKeys.forEach((k, i) => { overrides[k] = Object.assign({}, overrides[k], { order: i }); });
      const layout = buildPreview(d, overrides);
      d.preview = { layout, overrides, orderKeys, col: baseCol(col, cols), span: baseSpan(span, cols) };
      applyPositions(layout, d.key);
      const target = layout.res.positions[d.key];
      if (placeholderEl && target) {
        placeholderEl.hidden = false;
        Object.assign(placeholderEl.style, { left: `${target.x}px`, top: `${target.y}px`, width: `${target.w}px`, height: `${target.h}px` });
      }
      return;
    }

    if (drag.type === 'resize') {
      const d = drag;
      const { cols, colW, width } = d.metrics;
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      const w = ws.widgets[d.key];
      let rSpan = d.startPos.rSpan;
      let rCol = d.startPos.rCol;
      let h = d.startH;
      if (d.dir === 'e' || d.dir === 'se') {
        const minRs = Math.max(1, Math.round(responsiveSpan(widgetMinSpan(d.key), cols)));
        if (d.metrics.xs) {
          // r18: 고정폭 레일이 있으면 실제 열 경계(xs)에 가장 가까운 span 선택
          const xs = d.metrics.xs;
          const targetRight = d.startPos.x + d.startPos.w + dx;
          let newSpan = rSpan;
          let bestD = Infinity;
          for (let s = 1; s <= cols - rCol; s += 1) {
            const dist = Math.abs((xs[rCol + s] - GAP) - targetRight);
            if (dist < bestD) { bestD = dist; newSpan = s; }
          }
          rSpan = Math.max(minRs, Math.min(cols - rCol, newSpan));
        } else {
          const rawSpan = Math.round((d.startPos.w + dx + GAP) / (colW + GAP));
          rSpan = Math.max(minRs, Math.min(cols - rCol, rawSpan));
        }
      }
      if (d.dir === 's' || d.dir === 'se') {
        h = Math.max(widgetMinH(d.key), Math.round(d.startH + dy));
      }
      const overrides = { [d.key]: { rCol: rCol, rSpan: rSpan, measuredH: h } };
      // 패커는 col/span(12열 기준) 대신 rCol/rSpan을 쓴다
      const layout = buildPreview(d, overrides);
      d.resizePreview = { rSpan, rCol, h, span: baseSpan(rSpan, cols), col: baseCol(rCol, cols) };
      applyPositions(layout);
      d.el.classList.add('is-dragging');
      d.el.style.left = `${layout.res.positions[d.key].x}px`;
      d.el.style.top = `${layout.res.positions[d.key].y}px`;
      d.el.style.width = `${layout.res.positions[d.key].w}px`;
      if (d.dir === 's' || d.dir === 'se') d.el.style.height = `${h}px`;
      return;
    }
  }

  function hidePlaceholder() {
    if (placeholderEl) placeholderEl.hidden = true;
  }
  function clearHomeDragVisual() {
    hidePlaceholder();
    if (typeof document !== 'undefined' && document.body) document.body.classList.remove('hm-layout-dragging');
  }

  function onWindowPointerUp(e) {
    if (railDrag) { finishRailDrag(e); return; }
    if (navDrag) { finishNavDrag(e); return; }
    if (dockDrag) { finishDockResize(e); return; }
    if (!drag) return;
    if (drag.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== drag.pointerId) return;
    const d = drag;
    drag = null;
    clearHomeDragVisual();
    hideDockPreview();
    if (d.el) d.el.classList.remove('is-dragging', 'is-dock-hover');
    // r20: 미니 모드 숫자를 그냥 클릭한 경우(이동 없음)는 재렌더하지 않고 click 이벤트가 미니 모드 토글로 전달되게 둔다
    if (!d.moved) { if (d.fromMini) return; render(); return; }

    if (d.type === 'move') {
      if (d.dockTarget) {
        const pos = d.startPos;
        store.setHomeWidgetState(d.key, { docked: true, dockSide: d.dockTarget.side, dockSize: 0, x: Math.round(pos.x), y: Math.round(pos.y) }, { dockTarget: d.dockTarget, label: `${WS_WIDGET_TITLE[d.key] || d.key} 도킹` });
        return;
      }
      if (!d.preview) { render(); return; }
      const map = {};
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      for (const k of d.preview.orderKeys) {
        const pos = d.preview.layout.res.positions[k];
        if (!pos) continue;
        const w = ws.widgets[k];
        if (w.locked) continue;
        map[k] = { order: d.preview.orderKeys.indexOf(k), col: k === d.key ? d.preview.col : baseCol(pos.col, d.metrics.cols), span: baseSpan(pos.span, d.metrics.cols), y: pos.y };
      }
      store.setHomeWidgetPositions(map, { label: '홈 위젯 이동' });
      return;
    }
    if (d.type === 'resize') {
      if (!d.resizePreview) { render(); return; }
      const p = d.resizePreview;
      const vertical = d.dir === 's' || d.dir === 'se';
      if (vertical) {
        store.setHomeWidgetState(d.key, { col: p.col, span: p.span, h: p.h > 0 ? p.h : 0, autoH: !(p.h > 0) }, { label: '홈 위젯 크기 변경' });
      } else {
        // r20: 너비(열)만 바꾼 경우 높이는 자동 높이를 그대로 유지한다(수동 높이 고정 방지)
        const prevW = normalizeHomeWorkspace(store.getState().settings.homeWorkspace).widgets[d.key];
        const keepManualH = !!(prevW && prevW.h > 0 && prevW.autoH === false);
        store.setHomeWidgetState(d.key, { col: p.col, span: p.span, h: keepManualH ? prevW.h : 0, autoH: !keepManualH }, { label: '홈 위젯 크기 변경' });
      }
      return;
    }
  }

  /* ------------------------------ 리사이즈 시작 --------------------------- */
  function onResizePointerDown(e) {
    const handle = e.target && e.target.closest ? e.target.closest('[data-hm-resize]') : null;
    if (!handle) return;
    const wEl = handle.closest('.hm-widget');
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
    const w = ws.widgets[key];
    if (!w || w.locked || w.docked) return;
    const pos = curLayout && curLayout.res.positions[key];
    if (!pos) return;
    e.preventDefault();
    e.stopPropagation();
    drag = {
      type: 'resize', key, el: wEl, dir: handle.dataset.hmResize,
      startX: e.clientX, startY: e.clientY, moved: false,
      metrics: gridMetrics(ws),
      startPos: { x: pos.x, y: pos.y, w: pos.w, h: pos.h, rCol: pos.col, rSpan: pos.span },
      startH: pos.h,
      pointerId: e.pointerId,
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
    const tree = normalizeHomeWorkspace(store.getState().settings.homeWorkspace).dock[side].tree;
    if (!tree || typeof tree === 'string') return;
    dockDrag = { type: 'sep', side, axis: sep.dataset.hmAxis, split, sep, path: sep.dataset.hmPath || '', pointerId: e.pointerId };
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
        const w = Math.max(200, Math.min(stageR.width * 0.7, stageR.right - e.clientX));
        d.size = Math.round(w);
        dockRightEl.style.width = `${d.size}px`;
      } else {
        const stageR = stageEl.getBoundingClientRect();
        const h = Math.max(200, Math.min(stageR.height * 0.7, stageR.bottom - e.clientY));
        d.size = Math.round(h);
        dockBottomEl.style.height = `${d.size}px`;
      }
    }
  }
  function finishDockResize(e) {
    const d = dockDrag;
    if (!d || (d.pointerId !== undefined && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    dockDrag = null;
    const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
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
  function quickSubmit(key) {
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
    // r30: key === 'projects' 는 일반 할 일(category 'life')이 아니라 실제 프로젝트(category 'project')로 생성
    //      addItem 이 동기로 render 를 부르므로 그 전에 입력 폼을 닫아 둔다(제출 후 폼이 남지 않음)
    const isProject = key === 'projects';
    // r34: 제출 성공 시 입력칸에 방금 쓴 글이 남지 않도록 초안·DOM 값을 즉시 비우고 빈 입력칸을 유지한다
    const pendingDraft = (hmQuick && hmQuick.draft) || '';
    if (hmQuick) hmQuick.draft = '';
    const quickInpNow = root.querySelector(`[data-hm-qinput="${key}"]`);
    if (quickInpNow) quickInpNow.value = '';
    let created = null;
    if (isProject) {
      // r31: 홈에서 만든 프로젝트는 캔버스에도 프로젝트 노드를 즉시 함께 생성한다.
      //      beginBatch/endBatch 로 묶어 Undo 1단계에 프로젝트 + 캔버스 노드 + 프로젝트 영역 정렬이 함께 되돌려진다.
      store.beginBatch('프로젝트 추가');
      try {
        created = store.addItem({ title, type: 'task', category: 'project', source: 'manual' }, { label: '프로젝트 추가' });
        if (created) {
          const s = store.getState();
          const sizes = typeof ui.getNodeSizes === 'function' ? ui.getNodeSizes() || {} : {};
          const pos = findOpenNodePosition(s, LAYOUT.originX, LAYOUT.originY + LAYOUT.headH + LAYOUT.headGap, { gap: 16, sizes });
          store.placeOnCanvas(created.id, pos.x, pos.y, { label: '프로젝트 추가' });
          if (typeof store.reflowArea === 'function') store.reflowArea('projects', { sizes });
        }
      } finally {
        store.endBatch();
      }
    } else {
      created = store.addItem({ title, type: 'task', category: 'life', dueAt, scheduledAt, source: 'manual' }, { label: `${WS_WIDGET_TITLE[key]} 위젯에 추가` });
    }
    if (!created) {
      if (hmQuick) hmQuick.draft = pendingDraft;
      if (quickInpNow) quickInpNow.value = pendingDraft;
      render();
      return;
    }
    // r35: 항목 추가 성공 시 입력창을 즉시 닫아 목록만 보이게 한다
    hmQuick = null;
    render();
    if (ui.toast) ui.toast(`‘${title}’을(를) ${WS_WIDGET_TITLE[key]}에 추가했어요.`, 'success', {
      actionLabel: '실행 취소',
      onAction: () => { store.undo(); },
    });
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
    if (act === 'canvas-organize') {
      // r26: 노드 캔버스로 이동해 미정 위젯을 보기 좋게 포커스·하이라이트(작업 이동·복제·배치 변경 없음)
      if (ui.organizeUnscheduledOnCanvas) ui.organizeUnscheduledOnCanvas();
      else if (ui.setPcView) ui.setPcView('canvas');
      return;
    }
    if (act === 'quick-cancel') { hmQuick = null; render(); return; }
    if (act === 'toggle-prev') { hmPrevOpen = !hmPrevOpen; render(); return; }
    if (act === 'check' || act === 'title') {
      if (id) store.toggleDone(id);
      return;
    }
    if (act === 'edit') { if (id && ui.openInlineEditor) ui.openInlineEditor(id, 'today'); return; }
    if (act === 'rename') { if (id) startHomeRename(id); return; }
    if (act === 'delete') { if (id) deleteHomeItem(id); return; }
    if (act === 'lock') {
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      const w = ws.widgets[key];
      if (!w) return;
      const pos = curLayout && curLayout.res.positions[key];
      if (w.locked) {
        store.setHomeWidgetState(key, { locked: false, col: pos ? baseCol(pos.col, gridMetrics().cols) : w.col, span: pos ? baseSpan(pos.span, gridMetrics().cols) : w.span, x: pos ? pos.x : w.x, y: pos ? pos.y : w.y }, { label: '위젯 위치 잠금 해제' });
      } else {
        store.setHomeWidgetState(key, { locked: true, x: pos ? pos.x : 0, y: pos ? pos.y : 0 }, { label: '위젯 위치 잠금' });
      }
      closeMenu();
      return;
    }
    if (act === 'collapse') {
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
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
      const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
      const order = ws.dock[side].order.filter((k) => k !== key);
      const anchor = order.length ? order[order.length - 1] : null;
      store.setHomeWidgetState(key, { docked: true, dockSide: side, dockSize: 0 }, { dockTarget: { side, anchor, edge: side === 'right' ? 'bottom' : 'right' }, label: `${WS_WIDGET_TITLE[key]} 도킹` });
      closeMenu();
      return;
    }
    if (act === 'undock') {
      store.setHomeWidgetState(key, { docked: false, dockSide: null }, { label: '홈 위젯 도킹 해제' });
      closeMenu();
      return;
    }
    if (act === 'canvas-show') {
      if (key === 'calendar' || key === 'focus') {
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
    if (act === 'open-inbox') { if (ui.openBell) ui.openBell(document.querySelector('#home-nav [data-hm-nav="alerts"]')); return; }
    if (act === 'toggle') { alertOpen = !alertOpen; renderAlert(); doLayout(normalizeHomeWorkspace(store.getState().settings.homeWorkspace)); return; }
    if (act === 'item') { if (el.dataset.id && ui.openItemOnCanvas) ui.openItemOnCanvas(el.dataset.id); return; }
    if (act === 'prev' || act === 'next') {
      const dueLen = buildNotificationModel(store.getState(), store.today(), store.now()).due.length;
      if (dueLen > 0) {
        questionIndex = ((questionIndex + (act === 'next' ? 1 : -1)) % dueLen + dueLen) % dueLen;
        questionCustomOpen = false; questionSnoozeOpen = false; alertOpen = false;
        renderAlert(); doLayout(normalizeHomeWorkspace(store.getState().settings.homeWorkspace));
      }
      return;
    }
    if (act === 'custom-toggle') { questionCustomOpen = !questionCustomOpen; alertOpen = true; renderAlert(); const inp = alertCardEl && alertCardEl.querySelector('[data-hm-qinput-free]'); if (inp && inp.focus) inp.focus(); return; }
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
      const remain = buildNotificationModel(store.getState(), store.today(), store.now()).due.length;
      pendingAllDone = true;
      allDoneFlash = remain === 0;
      // r17 P0.4: 마지막 질문 답변 직후 '확인 완료' 상태를 즉시 그린다(스토어 알림 렌더는 플래그 설정 전에 끝났다)
      if (allDoneFlash) render();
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
  let confettiCleanupTimer = null;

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
    fireConfetti(pendingCelebration.id);
  }
  // r38: 방사형 폭죽(burst) — 완료된 프로젝트 노드·카드 중앙(없으면 화면 중앙)에서 사방으로 퍼졌다가 감속·중력·축소 후 사라진다.
  function confettiOrigin(itemId) {
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    if (itemId) {
      const id = (window.CSS && CSS.escape) ? CSS.escape(String(itemId)) : String(itemId).replace(/["\\]/g, '\\$&');
      const selectors = [
        `.node[data-item-id="${id}"]`,
        `.hm-proj-card[data-id="${id}"]`,
        `.hm-item[data-hm-item="${id}"]`,
        `.ws-item[data-ws-item="${id}"]`,
        `.tv-row[data-tv-row="${id}"]`,
        `.m-card[data-m-project="${id}"]`,
        `.m-row[data-m-item="${id}"]`,
      ];
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;
        return {
          x: Math.max(8, Math.min(vw - 8, r.left + r.width / 2)),
          y: Math.max(8, Math.min(vh - 8, r.top + r.height / 2)),
        };
      }
    }
    return { x: vw / 2, y: vh / 2 };
  }
  function fireConfetti(itemId) {
    if (!confettiEl) return;
    if (confettiCleanupTimer) { clearTimeout(confettiCleanupTimer); confettiCleanupTimer = null; }
    confettiEl.innerHTML = '';
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { confettiEl.hidden = true; return; }
    const origin = confettiOrigin(itemId);
    const theme = document.documentElement.getAttribute('data-theme') || 'dark';
    const isLight = theme === 'light' || theme === 'hybrid';
    const colors = isLight
      ? ['#2563EB', '#3B82F6', '#60A5FA', '#93C5FD', '#A3C93A', '#1D4ED8']
      : ['#3B82F6', '#60A5FA', '#93C5FD', '#DBEAFE', '#D4F875', '#F3F6FA'];
    // 두 발을 120ms 시차로 터뜨려 폭죽이 살짝 겹치며 퍼지게 한다(과하지 않게 총 52개)
    const shells = [
      { count: 30, delay: 0, speed: 1 },
      { count: 22, delay: 120, speed: 0.82 },
    ];
    let maxEnd = 0;
    confettiEl.hidden = false;
    for (const shell of shells) {
      for (let i = 0; i < shell.count; i += 1) {
        const sp = document.createElement('i');
        sp.className = 'hm-confetti-bit';
        const angle = (i / shell.count) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
        const reach = (90 + Math.random() * 130) * shell.speed;
        const dx = Math.cos(angle) * reach;
        const dy = Math.sin(angle) * reach * 0.86 + 18; // 세로는 살짝 눌러 타원형으로 + 아래쪽 중력 편향
        const dur = Math.round((720 + Math.random() * 260) / shell.speed);
        const delay = shell.delay + Math.round(Math.random() * 30);
        const w = 5 + Math.random() * 5;
        const h = 7 + Math.random() * 8;
        const rot = Math.round((Math.random() < 0.5 ? -1 : 1) * (220 + Math.random() * 420));
        sp.style.left = `${origin.x}px`;
        sp.style.top = `${origin.y}px`;
        sp.style.width = `${w.toFixed(1)}px`;
        sp.style.height = `${h.toFixed(1)}px`;
        sp.style.background = colors[(i + shell.count) % colors.length];
        sp.style.borderRadius = Math.random() < 0.3 ? '50%' : '2px';
        sp.style.setProperty('--cf-dx', `${dx.toFixed(1)}px`);
        sp.style.setProperty('--cf-dy', `${dy.toFixed(1)}px`);
        sp.style.setProperty('--cf-rot', `${rot}deg`);
        sp.style.setProperty('--cf-dur', `${dur}ms`);
        sp.style.setProperty('--cf-delay', `${delay}ms`);
        confettiEl.appendChild(sp);
        maxEnd = Math.max(maxEnd, dur + delay);
      }
    }
    // 버스트 종료 후 DOM 잔여물 0 — 타이머도 하나만 유지해 중복 발사 시 누수 없음
    confettiCleanupTimer = setTimeout(() => {
      confettiEl.hidden = true;
      confettiEl.innerHTML = '';
      confettiCleanupTimer = null;
    }, maxEnd + 120);
  }
  function closeCelebration() {
    if (celebrateEl) celebrateEl.hidden = true;
    pendingCelebration = null;
  }

  /* --------------------------- 기본 배치(최초/초기화) --------------------- */
  function packDefaults() {
    // 기본 벤토는 store.defaultHomeWorkspace() 와 동일한 col/span/order 를 갖는다 — placed=true 로 저장만 하면 된다.
    store.setHomeWidgetPositions({
      today: { col: 0, span: 3, order: 2, x: 0, y: 0, h: 0, autoH: true },
      scheduled: { col: 3, span: 3, order: 3, x: 0, y: 0, h: 0, autoH: true },
      unscheduled: { col: 6, span: 3, order: 4, x: 0, y: 0, h: 0, autoH: true },
      calendar: { col: 9, span: 3, order: 5, x: 0, y: 0, h: 0, autoH: true },
      focus: { col: 9, span: 3, order: 6, x: 0, y: 0, h: 0, autoH: true },
      projects: { col: 0, span: 9, order: 7, x: 0, y: 0, h: 0, autoH: true },
    }, { label: '홈 위젯 기본 배치', history: false });
  }

  /* ------------------------------ r32: 컨텍스트 메뉴 · 날짜 변경 · 프로젝트 순서 -------------- */
  function hmPlaceMenu(menu, clientX, clientY) {
    document.body.appendChild(menu);
    const mw = menu.offsetWidth || 210, mh = menu.offsetHeight || 230;
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
    menu.style.left = Math.max(8, Math.min(clientX, vw - mw - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(clientY, vh - mh - 8)) + 'px';
  }
  function hideHmRowMenu() {
    if (hmRowMenuEl && hmRowMenuEl.el && hmRowMenuEl.el.parentElement) hmRowMenuEl.el.parentElement.removeChild(hmRowMenuEl.el);
    hmRowMenuEl = null;
  }
  function applyHomeRowDue(itemId, dateStr) {
    const it = store.getState().items[itemId];
    if (!it) return;
    const cur = effectiveDueAt(it) || null;
    if ((dateStr || null) === cur) return;
    const res = store.updateItemProperties(itemId, { dueAt: dateStr || null, scheduledAt: null }, { label: dateStr ? '마감일 설정' : '마감일 지우기' });
    if (!res || !res.ok) { if (ui.toast) ui.toast((res && res.reason) || '날짜를 바꾸지 못했어요.', 'warn'); return; }
    render();
    if (ui.toast) {
      ui.toast(dateStr ? `‘${it.title}’ 마감일을 ${dateStr}(으)로 설정했어요.` : `‘${it.title}’ 마감일을 지웠어요(미정).`, 'success', {
        actionLabel: '실행 취소',
        onAction: () => { store.undo(); render(); if (ui.toast) ui.toast('마감일 변경을 되돌렸어요.'); },
      });
    }
  }
  function showHomeRowMenu(itemId, clientX, clientY) {
    hideHmRowMenu();
    const it = store.getState().items[itemId];
    if (!it) return;
    const cur = effectiveDueAt(it) || '';
    const menu = document.createElement('div');
    menu.id = 'hm-row-menu';
    menu.className = 'canvas-context-menu row-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', '할 일 메뉴');
    menu.dataset.hmRowItem = itemId;
    menu.innerHTML =
      '<div class="ctx-menu-title">마감일(D-day) 설정</div>' +
      '<div class="ctx-date-row">' +
      '<button type="button" class="ctx-chip" role="menuitem" data-hm-row-menu="due-today">오늘</button>' +
      '<button type="button" class="ctx-chip" role="menuitem" data-hm-row-menu="due-tomorrow">내일</button>' +
      '<button type="button" class="ctx-chip" role="menuitem" data-hm-row-menu="due-clear">날짜 지우기(미정)</button>' +
      '</div>' +
      `<label class="ctx-date-label">날짜 선택 <input type="date" class="ctx-date-input" data-hm-row-date="1" value="${esc(cur)}" aria-label="마감일 날짜 선택" /></label>` +
      '<div class="ctx-sep" aria-hidden="true"></div>' +
      '<button type="button" class="ctx-item" role="menuitem" data-hm-row-menu="rename">이름 수정</button>' +
      `<button type="button" class="ctx-item" role="menuitem" data-hm-row-menu="important">${it.important ? '★ 중요 해제' : '☆ 중요 표시'}</button>` +
      '<button type="button" class="ctx-item" role="menuitem" data-hm-row-menu="detail">상세 편집</button>' +
      '<div class="ctx-sep" aria-hidden="true"></div>' +
      '<button type="button" class="ctx-item ctx-danger" role="menuitem" data-hm-row-menu="delete">삭제</button>';
    hmPlaceMenu(menu, clientX, clientY);
    hmRowMenuEl = { el: menu, itemId };
    const dateInp = menu.querySelector('.ctx-date-input');
    if (dateInp) {
      dateInp.addEventListener('change', () => {
        const val = String(dateInp.value || '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return;
        hideHmRowMenu();
        applyHomeRowDue(itemId, val);
      });
      dateInp.addEventListener('click', (ev) => ev.stopPropagation());
    }
  }

  function hideHomeDatePop() {
    if (hmDatePopEl && hmDatePopEl.parentElement) hmDatePopEl.parentElement.removeChild(hmDatePopEl);
    hmDatePopEl = null;
  }
  function applyHomeDateGroupChange(oldDate, newDate) {
    if (!oldDate || !newDate || oldDate === newDate) return;
    const st = store.getState();
    const today = store.today();
    const targets = (buildUnifiedLeftModel(st, today).upcoming || []).filter((i) => i && i.type !== 'note' && effectiveDueAt(i) === oldDate);
    if (!targets.length) return;
    store.beginBatch('예정 날짜 변경');
    let okCount = 0;
    try {
      for (const it of targets) {
        const res = store.updateItemProperties(it.id, { dueAt: newDate, scheduledAt: null }, { label: '예정 날짜 변경' });
        if (res && res.ok) okCount += 1;
      }
    } finally { store.endBatch(); }
    render();
    if (ui.toast) {
      ui.toast(`예정 날짜를 ${oldDate} → ${newDate}(으)로 바꿨어요 (${okCount}개)`, 'success', {
        actionLabel: '실행 취소',
        onAction: () => { store.undo(); render(); if (ui.toast) ui.toast('예정 날짜 변경을 되돌렸어요.'); },
      });
    }
  }
  function openHomeDatePop(boxEl, dateStr) {
    hideHomeDatePop();
    if (!boxEl || !dateStr) return;
    const st = store.getState();
    const targets = (buildUnifiedLeftModel(st, store.today()).upcoming || []).filter((i) => i && i.type !== 'note' && effectiveDueAt(i) === dateStr);
    const pop = document.createElement('div');
    pop.className = 'date-edit-pop hm-date-pop';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', '예정 날짜 변경');
    pop.innerHTML = '<div class="dep-title">예정 날짜 변경</div>' +
      `<label class="dep-row">날짜 <input type="date" class="dep-input" value="${esc(dateStr)}" aria-label="새 예정 날짜" /></label>` +
      '<div class="dep-actions"><button type="button" class="dep-apply">적용</button><button type="button" class="dep-cancel">취소</button></div>' +
      `<div class="dep-hint">${targets.length}개 작업의 예정 날짜를 한 번에 바꿉니다.</div>`;
    document.body.appendChild(pop);
    const br = boxEl.getBoundingClientRect();
    const pw = pop.offsetWidth || 220, ph = pop.offsetHeight || 120;
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
    pop.style.left = Math.max(8, Math.min(br.left, vw - pw - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(br.bottom + 6, vh - ph - 8)) + 'px';
    hmDatePopEl = pop;
    const inp = pop.querySelector('.dep-input');
    const apply = () => {
      const val = String(inp && inp.value || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) { if (ui.toast) ui.toast('날짜를 선택해 주세요.', 'warn'); return; }
      hideHomeDatePop();
      applyHomeDateGroupChange(dateStr, val);
    };
    const aBtn = pop.querySelector('.dep-apply');
    const cBtn = pop.querySelector('.dep-cancel');
    if (aBtn) aBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); apply(); });
    if (cBtn) cBtn.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); hideHomeDatePop(); });
    if (inp) {
      inp.addEventListener('click', (ev) => ev.stopPropagation());
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); apply(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); hideHomeDatePop(); }
      });
      try { inp.focus(); } catch (err) { /* 무시 */ }
    }
  }

  /* ---- r34: 홈 예정 날짜 박스 클릭 → 중간 팝오버 없이 네이티브 date 픽커를 한 번에 연다 ---- */
  function hideHmDatePick() {
    if (hmDatePickEl && hmDatePickEl.parentElement) hmDatePickEl.parentElement.removeChild(hmDatePickEl);
    hmDatePickEl = null;
  }
  function openHomeDatePicker(boxEl, dateStr) {
    hideHomeDatePop();
    hideHmDatePick();
    if (!boxEl || !dateStr) return;
    const br = boxEl.getBoundingClientRect ? boxEl.getBoundingClientRect() : { left: 0, bottom: 0, width: 120, height: 32 };
    const vw = window.innerWidth || 1280, vh = window.innerHeight || 800;
    const width = 150;
    const inp = document.createElement('input');
    inp.type = 'date';
    inp.className = 'date-native-pick hm-date-native';
    inp.value = dateStr;
    inp.setAttribute('data-hm-date-picker', dateStr);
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
      hideHmDatePick();
      if (apply && /^\d{4}-\d{2}-\d{2}$/.test(val) && val !== dateStr) applyHomeDateGroupChange(dateStr, val);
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
    hmDatePickEl = inp;
    try { inp.focus(); } catch (e) { /* 무시 */ }
    if (typeof inp.showPicker === 'function') {
      try { inp.showPicker(); }
      catch (err) { done = true; hideHmDatePick(); openHomeDatePop(boxEl, dateStr); }
    } else {
      done = true;
      hideHmDatePick();
      openHomeDatePop(boxEl, dateStr);
    }
  }

  /* ---- r32: 진행 중 프로젝트 카드 드래그 순서 변경 ---- */
  function onProjCardPointerDown(e) {
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    const t = e.target;
    if (!t || !t.closest) return;
    const card = t.closest('.hm-proj-grid:not(.hm-proj-done) .hm-proj-card[data-proj-id]');
    if (!card || card.classList.contains('is-done')) return;
    if (t.closest('input, textarea, select, button, [data-hm-proj-act], .hm-proj-acts')) return;
    projDrag = { pointerId: e.pointerId, id: card.dataset.projId, card, startX: e.clientX, startY: e.clientY, moved: false };
  }
  function onProjCardPointerMove(e) {
    const d = projDrag;
    if (!d || (e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    if (!d.moved) {
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 6) return;
      d.moved = true;
      d.card.classList.add('is-dragging');
      d.card.style.pointerEvents = 'none';
    }
    if (e.preventDefault) e.preventDefault();
  }
  function finishProjCardDrag(e, cancelled) {
    const d = projDrag;
    if (!d || (e && e.pointerId !== undefined && e.pointerId !== d.pointerId)) return;
    projDrag = null;
    d.card.style.pointerEvents = '';
    d.card.classList.remove('is-dragging');
    if (!d.moved || cancelled || !e) return;
    suppressProjClickUntil = Date.now() + 450;
    const grid = d.card.closest('.hm-proj-grid');
    if (!grid) return;
    const cards = Array.from(grid.querySelectorAll('.hm-proj-card[data-proj-id]'));
    const order = cards.map((c) => c.dataset.projId);
    let target = null;
    for (const c of cards) {
      if (c === d.card) continue;
      const r = c.getBoundingClientRect();
      if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top - 12 && e.clientY <= r.bottom + 12) { target = c; break; }
    }
    if (!target) {
      let bestD = Infinity;
      for (const c of cards) {
        if (c === d.card) continue;
        const r = c.getBoundingClientRect();
        const dd = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2));
        if (dd < bestD) { bestD = dd; target = c; }
      }
    }
    if (!target) return;
    const rest = order.filter((id) => id !== d.id);
    const idx = rest.indexOf(target.dataset.projId);
    if (idx < 0) return;
    const tr = target.getBoundingClientRect();
    const after = e.clientX > tr.left + tr.width / 2;
    rest.splice(idx + (after ? 1 : 0), 0, d.id);
    if (rest.join('|') === order.join('|')) return;
    const res = store.reorderProjects(rest, { label: '프로젝트 순서 변경' });
    if (res === false) return;
    render();
    const it = store.getState().items[d.id];
    if (ui.toast) ui.toast(`‘${it ? it.title : '프로젝트'}’ 순서를 바꿨어요.`, 'success', { actionLabel: '실행 취소', onAction: () => { store.undo(); render(); if (ui.toast) ui.toast('프로젝트 순서를 되돌렸어요.'); } });
  }

  /* ------------------------------ 이벤트 연결 ----------------------------- */
  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    // r32: 프로젝트 카드 드래그 직후의 click(→캔버스 이동)을 막는다
    if (Date.now() < suppressProjClickUntil && t.closest('.hm-proj-card')) { e.preventDefault(); e.stopPropagation(); return; }
    // r34: 프로젝트 카드 호버 액션(✏️ 이름 수정 · 🗑️ 삭제) — 카드 클릭(캔버스 이동)과 분리
    const projActBtn = t.closest('[data-hm-proj-act]');
    if (projActBtn) {
      e.preventDefault(); e.stopPropagation();
      const pid = projActBtn.dataset.id;
      if (projActBtn.dataset.hmProjAct === 'rename') startHomeProjRename(pid);
      else if (projActBtn.dataset.hmProjAct === 'delete') deleteHomeProject(pid);
      return;
    }
    if (t.closest('.hm-proj-rename')) { e.stopPropagation(); return; }
    // r34: 예정 날짜 박스 클릭 → 중간 팝오버 없이 네이티브 date 픽커 바로 열기(미지원 시 기존 팝오버 폴백)
    const hmDateBox = t.closest('[data-hm-date-box]');
    if (hmDateBox) { e.preventDefault(); e.stopPropagation(); openHomeDatePicker(hmDateBox, hmDateBox.dataset.hmDateBox); return; }
    if (menuEl && !menuEl.hidden && !t.closest('#hm-widget-menu')) closeMenu();
    if (t.closest('#hn-notes')) return; // 메모 패널은 memo-panel 이 처리

    const qact = t.closest('[data-hm-qact]');
    if (qact) { e.preventDefault(); handleQuestionAct(qact); return; }
    // r24: 1안 컴팩트 배너의 빈 영역을 눌러도 2안 분할 카드로 펼침
    const alertEmptyArea = t.closest('#today-alert .hm-alert-inner.hm-alert-compact');
    if (alertEmptyArea && !t.closest('button, a, input, form')) {
      alertOpen = true;
      renderAlert();
      doLayout(normalizeHomeWorkspace(store.getState().settings.homeWorkspace));
      return;
    }
    const kpi = t.closest('[data-hm-kpi]');
    if (kpi) {
      const k = kpi.dataset.hmKpi;
      if (k === 'today') flashWidget('today');
      else if (k === 'scheduled') flashWidget('scheduled');
      else if (k === 'projects') flashWidget('projects');
      else if (k === 'overdue') { hmPrevOpen = true; flashWidget('today'); render(); glowPrevBlock(); }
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
        if (kind === 'notes' && navOpen.notes && memoPanel) memoPanel.render();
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
      if (kind === 'alerts') { e.stopPropagation(); e.preventDefault(); if (ui.openBell) ui.openBell(nav); return; }
      if (kind === 'settings') { e.preventDefault(); e.stopPropagation(); if (ui.openSettings) ui.openSettings(nav); return; }
      return;
    }
    const actEl = t.closest('[data-hm-act]');
    if (actEl) { e.preventDefault(); handleAct(actEl); return; }
  });

  root.addEventListener('dblclick', (e) => {
    if (e.target && e.target.closest && e.target.closest('#hm-rail-resizer')) {
      e.preventDefault();
      e.stopPropagation();
      store.setHomeRailWidth(HOME_RAIL_DEFAULT, { label: '홈 오른쪽 영역 너비 기본값' });
      if (ui.toast) ui.toast(`오른쪽 영역 너비를 기본값(${HOME_RAIL_DEFAULT}px)으로 되돌렸어요.`);
      return;
    }
    if (e.target && e.target.closest && e.target.closest('#hm-nav-resizer')) {
      e.preventDefault();
      e.stopPropagation();
      store.setSetting('homeNavWidth', HOME_NAV_DEFAULT);
      if (ui.toast) ui.toast(`왼쪽 내비 너비를 기본값(${HOME_NAV_DEFAULT}px)으로 되돌렸어요.`);
      return;
    }
    const sHandle = e.target && e.target.closest ? e.target.closest('.hm-resize-handle[data-hm-resize="s"], .hm-resize-corner') : null;
    if (!sHandle) return;
    const wEl = sHandle.closest('.hm-widget');
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    e.preventDefault();
    e.stopPropagation();
    store.setHomeWidgetState(key, { autoH: true, h: 0 }, { label: '위젯 높이 자동 맞춤' });
    if (ui.toast) ui.toast('위젯 높이를 내용에 맞췄어요.');
  });

  root.addEventListener('submit', (e) => {
    const form = e.target && e.target.closest ? e.target.closest('[data-hm-qform], [data-hm-qfree]') : null;
    if (!form) return;
    e.preventDefault();
    if (form.dataset.hmQform) { quickSubmit(form.dataset.hmQform); return; }
    if (form.dataset.hmQfree) {
      const qid = form.dataset.hmQfree;
      const inp = form.querySelector('[data-hm-qinput-free]');
      const val = inp ? inp.value.trim() : '';
      if (!val) { if (inp && inp.focus) inp.focus(); return; }
      store.answerQuestion(qid, val);
      questionCustomOpen = false; alertOpen = false; questionIndex = 0;
      const remain = buildNotificationModel(store.getState(), store.today(), store.now()).due.length;
      pendingAllDone = true;
      allDoneFlash = remain === 0;
      if (allDoneFlash) render();
      if (ui.toast) ui.toast('답변을 저장했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      return;
    }
  });

  root.addEventListener('input', (e) => {
    const t = e.target;
    if (!t || !t.dataset) return;
    if (t.dataset.hmQinput && hmQuick) hmQuick.draft = t.value;
    if (t.dataset.hmQdate && hmQuick) hmQuick.date = t.value;
  });

  root.addEventListener('keydown', (e) => {
    const inboxEl = e.target && e.target.closest ? e.target.closest('.hm-alert-inner[data-hm-qact="open-inbox"]') : null;
    if (inboxEl && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); handleQuestionAct(inboxEl); return; }
    const line = e.target && e.target.closest ? e.target.closest('.tv-alert-line') : null;
    if (line && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      alertOpen = !alertOpen;
      renderAlert();
      doLayout(normalizeHomeWorkspace(store.getState().settings.homeWorkspace));
      return;
    }
    if (e.key === 'Escape') {
      if (menuEl && !menuEl.hidden) { closeMenu(); return; }
      if (hmQuick) { hmQuick = null; render(); return; }
    }
    // r34: 프로젝트 카드 키보드(Enter/Space) → 캔버스에서 보기
    if (e.key === 'Enter' || e.key === ' ') {
      const pc = e.target && e.target.closest ? e.target.closest('.hm-proj-card[data-hm-act="project-open"]') : null;
      if (pc && e.target === pc) { e.preventDefault(); if (ui.openItemOnCanvas) ui.openItemOnCanvas(pc.dataset.id); return; }
    }
  });

  // 우클릭: 할 일 행 → 행 컨텍스트 메뉴 / 캘린더·집중 도구 → '캔버스에도 표시' 메뉴 / 위젯 메뉴
  root.addEventListener('contextmenu', (e) => {
    const tctx = e.target;
    const hmItemCtx = tctx && tctx.closest ? tctx.closest('.hm-item[data-hm-item]') : null;
    if (hmItemCtx) {
      e.preventDefault(); e.stopPropagation();
      showHomeRowMenu(hmItemCtx.dataset.hmItem, e.clientX, e.clientY);
      return;
    }
    // r34: 진행 중 프로젝트 카드 우클릭 → 프로젝트 메뉴(캔버스에서 보기 · 이름 수정 · 삭제)
    const hmProjCtx = tctx && tctx.closest ? tctx.closest('.hm-proj-grid:not(.hm-proj-done) .hm-proj-card[data-proj-id]') : null;
    if (hmProjCtx) {
      if (tctx.closest('input, textarea, select')) return;
      e.preventDefault(); e.stopPropagation();
      showHomeProjMenu(hmProjCtx.dataset.projId, e.clientX, e.clientY);
      return;
    }
    const wEl = tctx && tctx.closest ? tctx.closest('.hm-widget') : null;
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    if (key !== 'calendar' && key !== 'focus') return;
    e.preventDefault();
    openWidgetMenu(key, e.clientX, e.clientY);
  });

  // r32: 행 우클릭 메뉴 클릭·바깥 포인터·Esc · 진행 중 프로젝트 카드 드래그
  document.addEventListener('click', (e) => {
    const t = e.target;
    // r34: 프로젝트 카드 우클릭 메뉴
    const pbtn = t && t.closest ? t.closest('button[data-hm-proj-menu]') : null;
    if (pbtn && hmProjMenuEl) {
      e.preventDefault();
      const projId = hmProjMenuEl.itemId;
      const pact = pbtn.dataset.hmProjMenu;
      hideHmProjMenu();
      if (!store.getState().items[projId]) return;
      if (pact === 'open') { if (ui.openItemOnCanvas) ui.openItemOnCanvas(projId); }
      else if (pact === 'rename') startHomeProjRename(projId);
      else if (pact === 'delete') deleteHomeProject(projId);
      return;
    }
    // r34: 프로젝트 메뉴 바깥 클릭 → 닫기
    if (hmProjMenuEl && !(t && hmProjMenuEl.el.contains(t))) hideHmProjMenu();
    const btn = t && t.closest ? t.closest('button[data-hm-row-menu]') : null;
    if (!btn || !hmRowMenuEl) return;
    e.preventDefault();
    const itemId = hmRowMenuEl.itemId;
    const act = btn.dataset.hmRowMenu;
    const it = store.getState().items[itemId];
    hideHmRowMenu();
    if (!it) return;
    if (act === 'due-today') applyHomeRowDue(itemId, store.today());
    else if (act === 'due-tomorrow') applyHomeRowDue(itemId, addDays(store.today(), 1));
    else if (act === 'due-clear') applyHomeRowDue(itemId, null);
    else if (act === 'rename') startHomeRename(itemId);
    else if (act === 'important') {
      store.toggleImportant(itemId);
      if (ui.toast) ui.toast(it.important ? '중요 표시를 껐어요.' : '중요 작업으로 표시했어요.');
    } else if (act === 'detail') {
      if (ui.openInlineEditor) ui.openInlineEditor(itemId, 'today');
    } else if (act === 'delete') {
      deleteHomeItem(itemId);
    }
  });
  document.addEventListener('pointerdown', (e) => {
    if (hmRowMenuEl && !(e.target && hmRowMenuEl.el.contains(e.target))) hideHmRowMenu();
    if (hmProjMenuEl && !(e.target && hmProjMenuEl.el.contains(e.target))) hideHmProjMenu();
    if (hmDatePopEl && !(e.target && hmDatePopEl.contains(e.target))) hideHomeDatePop();
    if (hmDatePickEl && e.target !== hmDatePickEl) hideHmDatePick();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (hmRowMenuEl) hideHmRowMenu();
      if (hmProjMenuEl) hideHmProjMenu();
      if (hmDatePopEl) hideHomeDatePop();
      if (hmDatePickEl) hideHmDatePick();
    }
  });
  root.addEventListener('pointerdown', onProjCardPointerDown);
  window.addEventListener('pointermove', onProjCardPointerMove);
  window.addEventListener('pointerup', (e) => finishProjCardDrag(e, false));
  window.addEventListener('pointercancel', (e) => finishProjCardDrag(e, true));

  // iPad 길게 누르기 → 같은 메뉴
  root.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const wEl = e.target && e.target.closest ? e.target.closest('.hm-widget') : null;
    if (!wEl) return;
    const key = wEl.dataset.hmWidget;
    if (key !== 'calendar' && key !== 'focus') return;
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
    if (e.target && e.target.closest && e.target.closest('#hm-rail-resizer')) { onRailPointerDown(e); return; }
    if (e.target && e.target.closest && e.target.closest('#hm-nav-resizer')) { onNavPointerDown(e); return; }
    if (e.target.closest && e.target.closest('#hn-notes')) return;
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
  if (dockRightResizer) dockRightResizer.addEventListener('pointerdown', (e) => onDockOverallResizerDown(e, 'right'));
  if (dockBottomResizer) dockBottomResizer.addEventListener('pointerdown', (e) => onDockOverallResizerDown(e, 'bottom'));
  // r18: 레일·내비게이션 리사이저 키보드 조절(←/→ 16px, Home/End 최소·최대)
  if (railResizer) {
    railResizer.addEventListener('keydown', (e) => {
      if (!curLayout || !curLayout.metrics || !curLayout.metrics.railActive) return;
      const cur = curLayout.metrics.railW;
      const max = curLayout.metrics.railMax || HOME_RAIL_MAX;
      let next = null;
      if (e.key === 'ArrowLeft') next = cur + 16;
      else if (e.key === 'ArrowRight') next = cur - 16;
      else if (e.key === 'Home') next = HOME_RAIL_MIN;
      else if (e.key === 'End') next = max;
      if (next == null) return;
      e.preventDefault();
      e.stopPropagation();
      store.setHomeRailWidth(Math.max(HOME_RAIL_MIN, Math.min(max, next)), { label: '홈 오른쪽 영역 너비 조절' });
    });
  }
  if (navResizer) {
    navResizer.addEventListener('keydown', (e) => {
      const cur = navWidthOf(store.getState());
      let next = null;
      if (e.key === 'ArrowRight') next = cur + 16;
      else if (e.key === 'ArrowLeft') next = cur - 16;
      else if (e.key === 'Home') next = HOME_NAV_MIN;
      else if (e.key === 'End') next = HOME_NAV_MAX;
      if (next == null) return;
      e.preventDefault();
      e.stopPropagation();
      store.setSetting('homeNavWidth', Math.max(HOME_NAV_MIN, Math.min(HOME_NAV_MAX, next)));
    });
  }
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

  store.subscribe(() => {
    const st = store.getState();
    checkCelebrations(st);
  });

  window.addEventListener('resize', () => {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        if (drag || railDrag || navDrag) return;
        applyNavWidth(store.getState());
        const ws = normalizeHomeWorkspace(store.getState().settings.homeWorkspace);
        doLayout(ws);
      });
    }
  });

  applyNavWidth(store.getState());

  return {
    render,
    checkCelebrations: () => checkCelebrations(store.getState()),
    resetBaseline: () => { progressBaseline = snapshotProjectProgress(store.getState()); },
    openNav: (kind) => {
      if (kind === 'projects' || kind === 'notes' || kind === 'archive') {
        navOpen[kind] = true;
        renderNav(model || buildModel(store.getState(), store.today()), store.getState());
        if (kind === 'notes' && memoPanel) memoPanel.render(true);
      }
    },
    getState: () => ({ navOpen: Object.assign({}, navOpen), layout: curLayout }),
    memoPanel,
  };
}
