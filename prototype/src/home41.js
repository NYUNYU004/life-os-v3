/*
 * PPLAN (피플랜) r41 — 홈 리디자인
 *  - 좌측 56px 아이콘 레일(호버 시 200px 오버레이 확장 · 핀 고정) + 상단 유틸리티 바(↶ ↷ 🔍 완료 비우기)
 *  - 헤더(날짜 + 요약) + 전체 폭 자연어 입력 바
 *  - 3열 그리드: 오늘 할 일(히어로 · 내부 진행률 카드) | 미정 | 캘린더 · 다가오는 일정(00.00 점 표기)
 *  - 하단 진행 중 프로젝트 가로 슬라이드 캐러셀(‹ ›)
 *  - 필수 확인: 상단 중앙 가로 알약 글로우 모달(뒷화면 딤·블러 잠금) — 닫아도 🔔 알림함에서 재확인
 *  - 타이머·스톱워치: ⏱ 모달로 이동
 *  - 3방향 드래그(오늘 ↔ 미정 ↔ 다가오는 일정 · 드롭 시 00.00 + 날짜 선택 즉시 오픈)
 *  - r39 완료 2단계 스타일/폭죽/보관 팝업·r32 프로젝트 순서·r34 이름수정/삭제 보존
 */
import {
  buildUnifiedLeftModel,
  buildNotificationModel,
  effectiveDueAt,
  diffDays,
  getProjectProgress,
  getChildrenIds,
  isProjectItem,
  projectAncestorTitle,
  isArchivedDone,
  duePeriodLabel,
} from './store.js?v=r17-20270102b';
import { twFocusHtml, initTimeWidgets, twFocusMini, twToggleFocusMini } from './timewidgets.js?v=r17-20270102b';
import { createMemoPanel } from './memo-panel.js?v=r17-20270102b';
import { createHome41Layout } from './home41-layout.js?v=r17-20270102b';

const PIN_KEY = 'pplan:h41-nav-pin';
const VIEW_DAY_AUTO_RETURN_MS = 600000; // r44: 지난 날 완료 기록을 보다가 10분 뒤 자동으로 오늘로 복귀

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function svg(path, size) {
  return `<svg viewBox="0 0 24 24" width="${size || 18}" height="${size || 18}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}
const IC = {
  check: svg('<path d="m5 12.5 4.5 4.5L19 7"/>', 14),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 16),
  edit: svg('<path d="M4 20h4l11-11a2.1 2.1 0 0 0-3-3L5 17v3Z"/>', 13),
  trash: svg('<path d="M5 7h14M9 7V4.8h6V7M7 7l1 13h8l1-13M10.5 10.5v6M13.5 10.5v6"/>', 13),
  chevL: svg('<path d="m14 6-6 6 6 6"/>', 16),
  chevR: svg('<path d="m10 6 6 6-6 6"/>', 16),
  pin: svg('<path d="M9 4h6l-1 6 3 3H7l3-3-1-6Z"/><path d="M12 13v7"/>', 15),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>', 16),
  star: svg('<path d="m12 2.5 2.2 6.6 6.8.1-5.5 4 2 6.6L12 15.9 6.5 19.8l2-6.6-5.5-4 6.8-.1L12 2.5Z"/>', 15),
  clock: svg('<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6M9.5 3h5"/>', 16),
  cal: svg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', 14),
};

function pad2(n) { return String(n).padStart(2, '0'); }
function dotDate(d) {
  const p = String(d || '').split('-').map(Number);
  if (p.length < 3) return '00.00';
  return `${pad2(p[1])}.${pad2(p[2])}`;
}
function addDays(dateStr, n) {
  const p = String(dateStr).split('-').map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function dayOfWeek(dateStr) {
  const p = String(dateStr).split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]).getDay();
}
function dateHeading(today) {
  const p = String(today).split('-').map(Number);
  const wd = '일월화수목금토'[new Date(p[0], p[1] - 1, p[2]).getDay()];
  return `${p[1]}월 ${p[2]}일 ${wd}요일`;
}
/* r44: 이번 주 월~일 7일(캡슐) — 날짜 키와 요일 라벨 */
function isoWeekDays(today) {
  const wd = dayOfWeek(today);
  const monday = addDays(today, -((wd + 6) % 7));
  const out = [];
  for (let i = 0; i < 7; i += 1) out.push({ d: addDays(monday, i), label: '월화수목금토일'[i] });
  return out;
}
function dowKo(dateStr) { return '일월화수목금토'[dayOfWeek(dateStr)]; }
function fullDateLabel(dateStr) {
  const p = String(dateStr).split('-').map(Number);
  return `${p[0]}년 ${p[1]}월 ${p[2]}일 ${dowKo(dateStr)}요일`;
}
function doneTimeLabel(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
/* r45: 완료 시각(ISO·UTC)을 사용자 로컬 날짜 키(YYYY-MM-DD)로 — 자정 경계에서도 그날 완료 기록이 맞게 잡힌다 */
function localDateKeyOf(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || isNaN(d.getTime())) return String(iso || '').slice(0, 10);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function nowIsoDate() {
  return new Date().toISOString();
}

export function createHome41(props) {
  const store = props.store;
  const ui = props.ui || {};
  const root = document.getElementById('today-view');
  const railEl = document.getElementById('home-nav');
  const dateEl = document.getElementById('h41-date');
  const todayEl = document.getElementById('h41-today');
  const unschedEl = document.getElementById('h41-unsched');
  const sideEl = document.getElementById('h41-side');
  const focusEl = document.getElementById('h41-focus');
  const projEl = document.getElementById('h41-projects');
  const pillEl = document.getElementById('h41-pill-modal');
  const pillBodyEl = document.getElementById('h41-pill');
  const timerModalEl = document.getElementById('h41-timer-modal');
  const timerBodyEl = document.getElementById('h41-timer-body');
  const drawerEl = document.getElementById('h41-drawer');
  const drawerTitleEl = document.getElementById('h41-drawer-title');
  const drawerBodyEl = document.getElementById('h41-drawer-body');
  const notesEl = document.getElementById('hn-notes');
  const archiveEl = document.getElementById('hn-archive');
  const celebrateEl = document.getElementById('hm-celebrate');
  const celebrateTitleEl = document.getElementById('hm-celebrate-title');
  const confettiEl = document.getElementById('hm-confetti');

  if (!root || !todayEl) {
    return { render() {}, checkCelebrations() {}, resetBaseline() {}, openNav() {}, getState() { return {}; }, memoPanel: null, layout: null };
  }

  /* r44: 홈 카드 5개 자유 이동·크기 조절 레이아웃 엔진(r43 CSS 스킨과 분리된 독립 모듈 · localStorage 저장) */
  const layoutResetEl = document.getElementById('h41-layout-reset');
  const layoutEngine = createHome41Layout({
    root,
    grid: root.querySelector('.h41-grid'),
    onChange: ({ custom }) => {
      if (layoutResetEl) {
        layoutResetEl.hidden = !custom;
        // r55: 홈 요약 카운트 줄 제거 — 헤더(.h41-head)는 커스텀 배치일 때 '레이아웃 초기화' 버튼이 보이는 경우에만 자리를 차지한다
        const headEl = layoutResetEl.closest ? layoutResetEl.closest('.h41-head') : null;
        if (headEl) headEl.classList.toggle('has-reset', !!custom);
      }
    },
  });
  /* r45: 설정 팝업 안 “레이아웃 초기화” 버튼 — 헤더의 레이아웃 초기화와 같은 동작(Undo 1단계) */
  const settingsLayoutBtn = document.getElementById('btn-reset-layout');
  if (settingsLayoutBtn) {
    settingsLayoutBtn.addEventListener('click', () => {
      const prev = layoutEngine.reset();
      toast('카드 배치를 기본값으로 되돌렸어요.', 'success', { actionLabel: '되돌리기', onAction: () => { layoutEngine.setLayout(prev); } });
    });
  }
  /* r45: 카드 그립(점 6개) 제거 — 카드의 비상호작용 표면을 200ms 꾹 누르거나 끌면 이동한다 */

  const memoPanel = notesEl
    ? createMemoPanel(notesEl, {
      store,
      surface: 'home',
      ui: { toast: ui.toast, canvasDropTarget: null, onMemoDrop: null, onLocateMemo: ui.onLocateMemo },
    })
    : null;

  /* r42: 집중 도구(타이머·스톱워치) — 우측 캘린더 아래 컴팩트 위젯과 ⏱ 모달이 timewidgets 단일 상태를 공유하도록 초기화 */
  initTimeWidgets({
    store,
    ui: { toast: ui.toast, openInlineEditor: ui.openInlineEditor },
    // r48: 미니 해제 시 홈으로 강제 이동하지 않는다(캔버스·드로어에서도 제자리에서 카드만 펼쳐진다)
  });

  /* r41: 상단바 자연어 입력 폼을 홈 본문 바로 아래 슬롯으로 이동(같은 DOM · 기존 app.js 제출 핸들러 그대로) */
  const nlpForm = document.getElementById('nlp-form');
  const nlpSlot = document.getElementById('h41-nlp-slot');
  if (nlpForm && nlpSlot && nlpForm.parentElement !== nlpSlot) nlpSlot.appendChild(nlpForm);

  /* ------------------------------- 내부 상태 ------------------------------- */
  let model = null;
  let prevActive = false;
  let quickOpen = null; // 'today' | 'unscheduled'
  let quickDraft = '';
  let hmRename = null; // {id}
  let hmProjRename = null; // {id}
  let focusCardDown = null; // r46: 타이머 카드 빈 표면 짧은 클릭 = 간단히 보기 토글(꾹 누르기/끌기는 카드 이동)
  let dragItem = null; // {id, from}
  let dragProj = null; // {id}
  let pendingDate = []; // 미정/오늘 → 다가오는 일정 드롭 직후 00.00 대기 ids
  let pickerFor = null; // 날짜 선택 미니 달력을 띄울 id
  let pickerCal = null; // 미니 달력에 보이는 달 {y, m}
  let datePopEl = null;
  let calView = null; // {y, m}
  let selectedDate = null; // null → 다가오는 일정 목록
  let viewDayKey = null; // r44: 주간 캡슐 클릭으로 보는 '지난 날 완료 기록' 날짜(null → 오늘)
  let viewDayTimer = null; // r44: 지난 날 기록 10분 자동 복귀 타이머
  let viewDayTimerResets = 0; // r46: 지난 날 기록 행을 조작할 때마다 10분 타이머를 다시 시작한 횟수(검증용)
  let pillOpen = false;
  let pillIndex = 0;
  let pillDismissed = false;
  let drawerKind = null;
  // r48: 내비 고정 상태는 홈·캔버스 레일이 공유한다(pplan:h41-nav-pin) — app.js 가 토글·클래스를 관리
  function isNavPinned() { try { return !!(window.localStorage && localStorage.getItem(PIN_KEY) === '1'); } catch (e) { return false; } }

  /* r44: 주간 캡슐로 보는 날 — 오늘 또는 이번 주 '지난 날'만(미래는 보지 않는다 · 미래 예정은 우측 다가오는 일정 소관) */
  function currentViewDay(today) {
    if (!viewDayKey || viewDayKey >= today) { if (viewDayKey) { viewDayKey = null; clearViewDayTimer(); } return today; }
    const week = isoWeekDays(today).map((x) => x.d);
    if (!week.includes(viewDayKey)) { viewDayKey = null; clearViewDayTimer(); return today; }
    return viewDayKey;
  }
  /* r44: 지난 날 기록 보기는 10분 뒤 자동으로 오늘 할 일로 복귀(다른 지난 날을 누르면 타이머 재시작 · 오늘로 돌아오면 해지) */
  function clearViewDayTimer() {
    if (viewDayTimer) { clearTimeout(viewDayTimer); viewDayTimer = null; }
  }
  function armViewDayTimer() {
    clearViewDayTimer();
    if (!viewDayKey) return;
    viewDayTimerResets += 1;
    viewDayTimer = setTimeout(() => {
      viewDayTimer = null;
      if (!viewDayKey) return;
      viewDayKey = null;
      render();
    }, VIEW_DAY_AUTO_RETURN_MS);
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('pagehide', clearViewDayTimer);
    window.addEventListener('beforeunload', clearViewDayTimer);
  }

  /* ------------------------------ 모델 구성 ------------------------------- */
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
      const hasCh = pr.hasChildren !== false && getChildrenIds(st, p.item.id).length > 0;
      const total = hasCh ? (pr.total || 0) : 0;
      const done = hasCh ? (pr.done || 0) : 0;
      const pct = total > 0 ? pr.pct : 0;
      const due = effectiveDueAt(p.item);
      const childIds = getChildrenIds(st, p.item.id);
      let nextChild = null;
      for (const cid of childIds) {
        const c = st.items[cid];
        if (c && c.status !== 'done' && c.status !== 'optional' && c.status !== 'archived' && c.status !== 'cancelled') { nextChild = c; break; }
      }
      const rec = { item: p.item, done, total, pct, dueDays: due ? diffDays(today, due) : null, nextChild };
      if (p.item.status === 'done' || (total > 0 && pct >= 100)) completedProjects.push(rec);
      else projects.push(rec);
    }
    projects.sort((a, b) => {
      const ord = (st.settings && Array.isArray(st.settings.leftOrder)) ? st.settings.leftOrder : [];
      const ra = ord.indexOf(a.item.id), rb = ord.indexOf(b.item.id);
      const ka = ra < 0 ? 1e9 : ra, kb = rb < 0 ? 1e9 : rb;
      if (ka !== kb) return ka - kb;
      return (b.item.important ? 1 : 0) - (a.item.important ? 1 : 0) || (a.dueDays == null ? 999 : a.dueDays) - (b.dueDays == null ? 999 : b.dueDays) || String(a.item.title).localeCompare(String(b.item.title));
    });
    const archivedProjects = Object.values(st.items || {}).filter((i) => i && i.type === 'task' && isProjectItem(i) && i.status === 'archived');
    const notif = buildNotificationModel(st, today, store.now());
    return {
      lm, todayList, todayDone, todayTotal: todayList.length,
      pct: todayList.length ? Math.round((todayDone / todayList.length) * 100) : 0,
      prevIncomplete, upcoming, undated, projects, completedProjects, archivedProjects,
      due: notif.due || [],
    };
  }

  /* --------------------------- 완료 100% 연출 (r39) ------------------------- */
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
      out.set(it.id, { pct: pr.pct, title: it.title });
    }
    return out;
  }
  function checkCelebrations(st) {
    if (checkingCelebrations) return;
    const cur = snapshotProjectProgress(st);
    if (!progressBaseline) { progressBaseline = cur; return; }
    for (const [id, info] of cur) {
      const prev = progressBaseline.get(id);
      if (info.pct >= 100 && prev && prev.pct < 100) {
        checkingCelebrations = true;
        pendingCelebration = { id, title: info.title };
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
  function confettiOrigin() {
    const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
    const vh = window.innerHeight || document.documentElement.clientHeight || 800;
    const modal = celebrateEl && !celebrateEl.hidden ? celebrateEl.querySelector('.hm-modal') : null;
    if (modal) {
      const r = modal.getBoundingClientRect();
      if (r.width >= 2 && r.height >= 2) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: vw / 2, y: vh / 2 };
  }
  function fireConfetti() {
    if (!confettiEl) return;
    if (confettiCleanupTimer) { clearTimeout(confettiCleanupTimer); confettiCleanupTimer = null; }
    confettiEl.innerHTML = '';
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { confettiEl.hidden = true; return; }
    const origin = confettiOrigin();
    const theme = document.documentElement.getAttribute('data-theme') || 'dark';
    const isLight = theme === 'light' || theme === 'hybrid';
    const colors = isLight
      ? ['#2563EB', '#3B82F6', '#60A5FA', '#93C5FD', '#A3C93A', '#1D4ED8']
      : ['#3B82F6', '#60A5FA', '#93C5FD', '#DBEAFE', '#D4F875', '#F3F6FA'];
    const shells = [{ count: 30, delay: 0, speed: 1 }, { count: 22, delay: 120, speed: 0.82 }];
    let maxEnd = 0;
    confettiEl.hidden = false;
    for (const shell of shells) {
      for (let i = 0; i < shell.count; i += 1) {
        const sp = document.createElement('i');
        sp.className = 'hm-confetti-bit';
        const angle = (i / shell.count) * Math.PI * 2 + (Math.random() - 0.5) * 0.55;
        const reach = (90 + Math.random() * 130) * shell.speed;
        const dx = Math.cos(angle) * reach;
        const dy = Math.sin(angle) * reach * 0.86 + 18;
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

  /* ------------------------------- 헤더/요약 ------------------------------ */
  function renderHead(m, today) {
    // r55: 홈 자연어 입력 위의 요약 카운트 줄(오늘 N/M · 미정 · 예정 · 프로젝트) 제거 — 날짜 텍스트만 갱신한다
    if (dateEl) dateEl.textContent = dateHeading(today);
  }

  /* ------------------------------ 목록 행 HTML ----------------------------- */
  function itemRow(it, opts) {
    const o = opts || {};
    const done = it.status === 'done';
    const due = effectiveDueAt(it);
    const isPending = o.zone === 'upcoming' && pendingDate.includes(it.id) && !due;
    const picked = o.zone === 'upcoming' && pickerFor === it.id;
    const dateLabel = isPending ? '00.00' : (o.showDate && due ? duePeriodLabel(it, o.today) || dotDate(due) : '');
    const dateHtml = o.zone === 'upcoming'
      ? `<button type="button" class="h41-item-date${isPending ? ' is-pending' : ''}" data-h41-act="pick-date" data-id="${esc(it.id)}" title="날짜 변경" aria-label="날짜 변경 ${dateLabel}">${dateLabel}</button>${(isPending || picked) ? `<button type="button" class="h41-date-btn${picked ? ' is-on' : ''}" data-h41-act="pick-date" data-id="${esc(it.id)}" aria-pressed="${picked ? 'true' : 'false'}" aria-label="${isPending ? '날짜 선택' : '날짜 변경'}" title="${isPending ? '날짜 선택' : '날짜 변경'}">${IC.cal}</button>` : ''}`
      : (o.zone === 'prior' && due ? `<span class="h41-done-time" title="원래 날짜">${dotDate(due)}</span>` : '');
    const titleHtml = hmRename && hmRename.id === it.id
      ? `<input type="text" class="h41-item-rename" data-h41-rename="${esc(it.id)}" value="${esc(it.title)}" aria-label="제목 수정" autocomplete="off" />`
      : `<button type="button" class="h41-item-title" data-h41-act="title" data-id="${esc(it.id)}" title="${esc(it.title)} — 완료 전환">${esc(it.title)}</button>`;
    return `<li class="h41-item${done ? ' is-done' : ''}${isPending ? ' is-pending' : ''}" data-h41-item="${esc(it.id)}" data-h41-zone="${esc(o.zone || 'today')}" draggable="true">
      <button type="button" class="h41-check${done ? ' is-on' : ''}" data-h41-act="check" data-id="${esc(it.id)}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? IC.check : ''}</button>
      ${dateHtml}
      ${titleHtml}
      ${it.important ? `<span class="h41-star" title="중요" aria-label="중요">${IC.star}</span>` : ''}
      <span class="h41-item-acts">
        <button type="button" class="h41-item-btn" data-h41-act="rename" data-id="${esc(it.id)}" title="제목 수정" aria-label="제목 수정">${IC.edit}</button>
        <button type="button" class="h41-item-btn" data-h41-act="delete" data-id="${esc(it.id)}" title="삭제" aria-label="삭제">${IC.trash}</button>
      </span>
    </li>`;
  }

  /* r43: 집중 도구(타이머·스톱워치) — 캘린더 카드와 분리된 우측 하단 독립 카드(#h41-focus).
     ⏱ 모달과 timewidgets 단일 상태를 공유하고, 카드 내용은 한 번만 그린 뒤 updateAll 이 제자리 갱신한다. */
  function renderFocus() {
    if (!focusEl) return;
    if (focusEl.querySelector('.h41-focus-widget')) return;
    focusEl.innerHTML = `<div class="h41-focus-widget" data-h41-focus-widget="1">${twFocusHtml()}</div>`;
    focusEl.classList.toggle('is-mini', twFocusMini());
  }

  function quickFormHtml(key) {
    if (quickOpen !== key) return '';
    const ph = key === 'today'
      ? '오늘 할 일 추가 후 Enter'
      : key === 'side'
        ? (selectedDate ? `${dotDate(selectedDate)} 일정 추가 후 Enter` : '내일 일정 추가 후 Enter')
        : '날짜 없는 할 일 추가 후 Enter';
    return `<form class="h41-quick" data-h41-qform="${key}" autocomplete="off">
      <input type="text" class="h41-quick-input" data-h41-qinput="${key}" value="${esc(quickDraft)}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" />
      <button type="submit" class="h41-quick-submit">추가</button>
      <button type="button" class="h41-quick-cancel" data-h41-act="quick-cancel" aria-label="취소" title="취소">✕</button>
    </form>`;
  }

  /* r43: + 버튼과 슬림 입력은 카드 헤더가 아니라 목록 바로 아래에 둔다(미정은 캔버스에서 정리 위). */
  function quickAreaHtml(key, label) {
    if (quickOpen === key) return quickFormHtml(key);
    return `<div class="h41-add-row"><button type="button" class="h41-add-btn h41-add-below" data-h41-act="quick-open" data-key="${key}" title="${label}" aria-label="${label}">${IC.plus}</button></div>`;
  }

  /* --------------------------- 오늘 진행률 카드 --------------------------- */
  /* r45: 하루 완료 수 = 그 날 '완료 기록'(pastDayHistory) 행 수와 같은 목록 기준이다.
     pastDayHistory 와 동일한 필터(노트·스티키·프로젝트 루트/하위 제외 · completedAt 날짜 일치)를 쓰므로
     캡슐 막대 높이와 캡슐을 눌렀을 때 보이는 완료 기록 행 수가 언제나 정확히 일치한다. */
  function dayDoneCount(st, dayKey) {
    return pastDayHistory(st, dayKey).length;
  }
  /* r45: 캡슐 높이 공식 — 이번 주 7일의 실제 완료 항목 수(c)를 그 주 최대값(max)으로 정규화한다.
     c > 0 → 30 + (c / max) × 70 (%), c = 0 → 20% 스텁. (예: 이번 주 최대가 1건이면 1건인 날만 100%,
     최대가 3건이면 1건 53% · 2건 77% · 3건 100% · 0건 20%.) 오늘 막대도 예외 없이 같은 공식을 쓴다. */
  function weekBarsHtml(st, today, viewDay) {
    const days = isoWeekDays(today);
    const counts = days.map(({ d, label }) => ({ d, label, c: dayDoneCount(st, d) }));
    const max = Math.max(1, ...counts.map((x) => x.c));
    const capsuleH = (c) => (c ? Math.round(30 + (c / max) * 70) : 20);
    return `<div class="h41-week" role="group" aria-label="이번 주 완료 ${counts.map((x) => `${x.label} ${x.c}`).join(', ')} · 지난 날 캡슐을 누르면 그 날 완료 기록을 봅니다">
      <div class="h41-week-bars">
        ${counts.map((x) => {
          const isToday = x.d === today;
          const isPast = x.d < today;
          const isFuture = x.d > today;
          const isSel = isPast && x.d === viewDay;
          const lbl = fullDateLabel(x.d);
          const cnt = `${x.c}개 완료`;
          const title = isFuture ? `${lbl} — 예정은 오른쪽 '다가오는 일정'에서 봐요` : isToday ? `${lbl} · ${cnt} — 오늘 할 일 보기` : `${lbl} · ${cnt} — 완료 기록 보기`;
          return `<button type="button" class="h41-week-col${isToday ? ' is-today' : ''}${isPast ? ' is-past' : ''}${isFuture ? ' is-future' : ''}${isSel ? ' is-sel' : ''}${isPast && !x.c ? ' is-zero' : ''}" data-h41-act="week-pick" data-date="${x.d}" data-done="${x.c}"${isFuture ? ' disabled aria-disabled="true"' : ''} aria-label="${title}"${isFuture ? '' : ` aria-pressed="${isSel || isToday ? 'true' : 'false'}"`} title="${title}"><span class="h41-week-track"><i class="h41-week-bar" style="height:${capsuleH(x.c)}%"></i></span><b class="h41-week-dow">${x.label}</b></button>`;
        }).join('')}
      </div>
    </div>`;
  }

  /* r43 C안 · 큰 숫자 100% + 세로 캡슐 주간 스펙트럼 — 원형 링·가로 바·D-0 중복 칩 없이
     편집적인 큰 진행률 숫자와 이번 주 7일 캡슐만 보여준다. r44: 보는 날(오늘/지난 날 기록)에 따라 숫자 갱신. */
  function progressCardHtml(pct, doneN, totalN, st, today, viewDay, pastView) {
    return `<div class="h41-progress-card" role="group" aria-label="${pastView ? `${dotDate(viewDay)} 완료 기록 ${pct}%` : `오늘 진행률 ${pct}%`}">
      <div class="h41-prog-top">
        <div class="h41-prog-pct">${pct}%</div>
        <div class="h41-prog-sub">${doneN}/${totalN} 완료</div>
      </div>
      ${weekBarsHtml(st, today, viewDay)}
    </div>`;
  }

  /* r44/r45/r46: 지난 날 완료 기록 — 그 날 completedAt 이 찍힌 완료 항목 전부(미래 예정 섞지 않음).
     r45: 프로젝트 하위 작업도 그날 실제로 끝낸 기록이므로 포함한다(캡슐 높이와 이 목록이 같은 기준).
     r46: 읽기 전용을 풀어 체크 해제(완료 취소)·제목 편집·삭제를 오늘 할 일 행과 같은 패턴으로 할 수 있다.
     프로젝트 루트(카테고리 project)는 제외하고, 하위 작업 행에는 프로젝트 이름을 옅게 붙인다. */
  function pastDayHistory(st, dayKey) {
    const list = [];
    for (const it of Object.values(st.items || {})) {
      if (!it || it.type === 'note' || it.type === 'sticky') continue;
      if (!(it.status === 'done' || isArchivedDone(it)) || !it.completedAt) continue;
      if (isProjectItem(it)) continue;
      if (localDateKeyOf(it.completedAt) !== dayKey) continue;
      list.push(it);
    }
    list.sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')) || String(a.title).localeCompare(String(b.title)));
    return list;
  }
  /* r46: 지난 날 완료 기록 행 — 오늘 할 일 행(itemRow)과 같은 버튼·액션 패턴.
     체크박스(완료 취소 = toggleDone) · 제목/연필(인라인 편집 = startRename) · 삭제(deleteItem).
     완료 모양은 r39 3안(무채색 체크 + 1.8px 취소선) 그대로 두고, 완료 시각과 프로젝트 뱃지는 오른쪽에 유지한다. */
  function historyRow(it, projTitle) {
    const t = doneTimeLabel(it.completedAt);
    const editing = hmRename && hmRename.id === it.id;
    const titleHtml = editing
      ? `<input type="text" class="h41-item-rename" data-h41-rename="${esc(it.id)}" value="${esc(it.title)}" aria-label="제목 수정" autocomplete="off" />`
      : `<button type="button" class="h41-item-title" data-h41-act="rename" data-id="${esc(it.id)}" title="${esc(it.title)} — 제목 편집" aria-label="${esc(it.title)} — 제목 편집">${esc(it.title)}</button>`;
    return `<li class="h41-item is-done is-history" data-h41-item="${esc(it.id)}" data-h41-zone="history">
      <button type="button" class="h41-check is-on" data-h41-act="check" data-id="${esc(it.id)}" aria-label="완료 취소" title="완료 취소">${IC.check}</button>
      ${titleHtml}
      ${projTitle ? `<span class="h41-done-proj" title="프로젝트: ${esc(projTitle)}">${esc(projTitle)}</span>` : ''}
      ${it.important ? `<span class="h41-star" title="중요" aria-label="중요">${IC.star}</span>` : ''}
      ${t ? `<span class="h41-done-time">${t}</span>` : ''}
      <span class="h41-item-acts">
        <button type="button" class="h41-item-btn" data-h41-act="rename" data-id="${esc(it.id)}" title="제목 수정" aria-label="제목 수정">${IC.edit}</button>
        <button type="button" class="h41-item-btn" data-h41-act="delete" data-id="${esc(it.id)}" title="삭제" aria-label="삭제">${IC.trash}</button>
      </span>
    </li>`;
  }

  function dayOf(iso) {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /* -------------------------------- 오늘 카드 ------------------------------ */
  function renderToday(m, st, today) {
    const viewDay = currentViewDay(today);
    const pastView = viewDay < today;
    const pastList = pastView ? pastDayHistory(st, viewDay) : null;
    const srcList = pastView ? pastList : m.todayList;
    const list = srcList.slice().sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0));
    const doneN = pastView ? pastList.length : m.todayDone;
    const totalN = pastView ? pastList.length : m.todayTotal;
    const pct = pastView ? (pastList.length ? 100 : 0) : m.pct;
    // 지난 날짜의 할 일은 미완료면 계속, 오늘 완료했으면 당일 동안 흐리게 남긴다(체크하자마자 사라지지 않게).
    const doneToday = (it) => it.status === 'done' && it.completedAt && dayOf(it.completedAt) === today;
    const priorRows = pastView ? [] : m.prevIncomplete.concat(Object.values(st.items).filter((it) => it.type !== 'note' && doneToday(it)
      && effectiveDueAt(it) && effectiveDueAt(it) < today && !list.some((x) => x.id === it.id)));
    const rows = list.map((it) => (pastView ? historyRow(it, projectAncestorTitle(st, it.id) || '') : itemRow(it, { zone: 'today', today }))).join('');
    const heading = pastView
      ? `<h2 class="h41-card-title">${dotDate(viewDay)} (${dowKo(viewDay)}) 완료 기록</h2>`
      : '<h2 class="h41-card-title">오늘 할 일</h2>';
    /* r46: 빠른 추가 입력줄이 열려 있으면 빈 상태 문구는 숨긴다 — 입력줄이 그 자리를 바로 대신한다 */
    const emptyHtml = pastView
      ? (list.length ? '' : '<div class="h41-empty">이 날은 기록된 할 일이 없어요.</div>')
      : (list.length || quickOpen === 'today' ? '' : '<div class="h41-empty is-illust">오늘 할 일이 없어요. 아래 + 로 추가해 보세요.</div>');
    todayEl.innerHTML = `
      <header class="h41-card-head h41-today-head">
        ${heading}
      </header>
      <div class="h41-today-body">
        ${progressCardHtml(pct, doneN, totalN, st, today, viewDay, pastView)}
        <div class="h41-today-col">
          <ul class="h41-list h41-list-today${pastView ? ' is-history' : ''}" data-h41-list="today">${rows}</ul>
          ${priorRows.length ? `<div class="h41-prior"><h3 class="h41-prior-head">이전 미완료 ${m.prevIncomplete.length}</h3><ul class="h41-list">${priorRows.map((it) => itemRow(it, { zone: 'prior', today })).join('')}</ul></div>` : ''}
          ${emptyHtml}
          ${pastView ? '' : quickAreaHtml('today', '오늘 할 일 추가')}
        </div>
      </div>`;
  }

  /* -------------------------------- 미정 카드 ------------------------------ */
  function renderUnsched(m, today) {
    const rows = m.undated.map((it) => itemRow(it, { zone: 'unscheduled', today })).join('');
    unschedEl.innerHTML = `
      <header class="h41-card-head">
        <h2 class="h41-card-title">미정 <span class="h41-count">${m.undated.length}</span></h2>
      </header>
      <div class="h41-unsched-col">
        <ul class="h41-list h41-list-unsched" data-h41-list="unscheduled">${rows}</ul>
        ${m.undated.length || quickOpen === 'unscheduled' ? '' : '<div class="h41-empty">날짜 미정 할 일이 없어요.</div>'}
        ${quickAreaHtml('unscheduled', '미정 할 일 추가')}
      </div>
      <footer class="h41-unsched-foot">
        <button type="button" class="h41-link-btn" data-h41-act="canvas-organize" title="노드 캔버스로 이동해 미정 작업을 정리합니다">캔버스에서 정리 →</button>
      </footer>`;
  }

  /* --------------------------- 캘린더 · 다가오는 일정 ---------------------- */
  function renderSide(m, st, today) {
    if (!calView) {
      const p = String(today).split('-').map(Number);
      calView = { y: p[0], m: p[1] };
    }
    const first = new Date(calView.y, calView.m - 1, 1);
    const daysInMonth = new Date(calView.y, calView.m, 0).getDate();
    const startDow = first.getDay();
    const cells = [];
    for (let i = 0; i < startDow; i += 1) cells.push('<span class="h41-cal-blank" aria-hidden="true"></span>');
    // 날짜별 일정 유무(오늘·예정·지난 미완료)
    const dateCounts = {};
    for (const it of Object.values(st.items || {})) {
      if (!it || it.type === 'note' || it.status === 'archived' || it.status === 'cancelled') continue;
      const d = effectiveDueAt(it);
      if (!d) continue;
      dateCounts[d] = (dateCounts[d] || 0) + 1;
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const ds = `${calView.y}-${pad2(calView.m)}-${pad2(d)}`;
      const isToday = ds === today;
      const isSel = ds === (selectedDate || today);
      cells.push(`<button type="button" class="h41-cal-day${isToday ? ' is-today' : ''}${isSel ? ' is-sel' : ''}${dateCounts[ds] ? ' has-items' : ''}" data-h41-act="cal-pick" data-date="${ds}" aria-label="${calView.m}월 ${d}일${isToday ? ' (오늘)' : ''}${dateCounts[ds] ? ` · 일정 ${dateCounts[ds]}개` : ''}" aria-pressed="${isSel ? 'true' : 'false'}">${d}</button>`);
    }
    const showingDay = !!(selectedDate && selectedDate !== today);
    let listTitle = '다가오는 일정';
    let listCount = m.upcoming.length;
    let rowsHtml = '';
    if (showingDay) {
      const dayItems = Object.values(st.items || {})
        .filter((it) => it && it.type !== 'note' && it.status !== 'archived' && it.status !== 'cancelled' && effectiveDueAt(it) === selectedDate)
        .sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || String(a.title).localeCompare(String(b.title)));
      listTitle = `${dotDate(selectedDate)} 일정`;
      listCount = dayItems.length;
      rowsHtml = dayItems.map((it) => itemRow(it, { zone: 'day', showDate: true, today })).join('');
    } else {
      const pendRows = pendingDate
        .map((id) => st.items[id])
        .filter(Boolean)
        .map((it) => itemRow(it, { zone: 'upcoming', today }))
        .join('');
      rowsHtml = pendRows + m.upcoming.map((it) => itemRow(it, { zone: 'upcoming', showDate: true, today })).join('');
    }
    sideEl.innerHTML = `
      <div class="h41-cal">
        <div class="h41-cal-head">
          <h2 class="h41-cal-title">${calView.y}년 ${calView.m}월</h2>
          <div class="h41-cal-nav">
            <button type="button" class="h41-cal-arrow" data-h41-act="cal-prev" aria-label="이전 달" title="이전 달">${IC.chevL}</button>
            <button type="button" class="h41-cal-arrow" data-h41-act="cal-next" aria-label="다음 달" title="다음 달">${IC.chevR}</button>
          </div>
        </div>
        <div class="h41-cal-grid" role="grid" aria-label="${calView.y}년 ${calView.m}월 달력">
          ${['일', '월', '화', '수', '목', '금', '토'].map((w) => `<span class="h41-cal-dow" role="columnheader">${w}</span>`).join('')}
          ${cells.join('')}
        </div>
      </div>
      <div class="h41-upcoming" data-h41-zone="upcoming">
        <header class="h41-side-head">
          <h2 class="h41-side-title">${listTitle} <span class="h41-count">${listCount}</span></h2>
          <div class="h41-side-acts">
            ${showingDay ? '<button type="button" class="h41-link-btn h41-back-btn" data-h41-act="upcoming-back">다가오는 일정</button>' : ''}
          </div>
        </header>
        <ul class="h41-list h41-list-upcoming" data-h41-list="upcoming">${rowsHtml}</ul>
        ${listCount || (!showingDay && pendingDate.length) || quickOpen === 'side' ? '' : `<div class="h41-empty">${showingDay ? '이 날은 일정이 없어요.' : '다가오는 일정이 없어요.'}</div>`}
        ${quickAreaHtml('side', showingDay ? `${dotDate(selectedDate)} 일정 추가` : '다가오는 일정 추가')}
      </div>`;
    syncDatePopover();
  }

  /* ------------------------------ 프로젝트 캐러셀 --------------------------- */
  function renderProjects(m, today) {
    if (!m.projects.length) {
      projEl.innerHTML = `<header class="h41-card-head"><h2 class="h41-card-title">진행 중 프로젝트 <span class="h41-count">0</span></h2></header><div class="h41-empty is-illust">진행 중 프로젝트가 없어요.<br>캔버스에서 우클릭하면 새 프로젝트를 만들 수 있어요.</div>`;
      return;
    }
    const cards = m.projects.map((p) => {
      const nameHtml = hmProjRename && hmProjRename.id === p.item.id
        ? `<input type="text" class="h41-proj-rename" data-h41-proj-rename="${esc(p.item.id)}" value="${esc(p.item.title)}" aria-label="프로젝트 이름 수정" autocomplete="off" />`
        : `<span class="h41-proj-name">${esc(p.item.title)}</span>`;
      const sub = p.nextChild ? p.nextChild.title : (p.total ? `${p.done}/${p.total} 완료` : '하위 작업 없음');
      return `<div class="h41-proj-card" role="button" tabindex="0" draggable="true" data-h41-act="project-open" data-id="${esc(p.item.id)}" data-proj-id="${esc(p.item.id)}" title="${esc(p.item.title)} — 캔버스에서 보기 (드래그 순서 변경 · 우클릭 메뉴)">
        <div class="h41-proj-top">${nameHtml}<span class="h41-proj-pct">${p.pct}%</span></div>
        <div class="h41-proj-bar"><i style="width:${p.pct}%"></i></div>
        <div class="h41-proj-sub">${esc(sub)}</div>
        <span class="h41-proj-acts">
          <button type="button" class="h41-proj-btn" data-h41-act="proj-rename" data-id="${esc(p.item.id)}" title="이름 수정" aria-label="프로젝트 이름 수정">${IC.edit}</button>
          <button type="button" class="h41-proj-btn" data-h41-act="proj-delete" data-id="${esc(p.item.id)}" title="프로젝트 삭제" aria-label="프로젝트 삭제">${IC.trash}</button>
        </span>
      </div>`;
    }).join('');
    projEl.innerHTML = `
      <header class="h41-card-head">
        <h2 class="h41-card-title">진행 중 프로젝트 <span class="h41-count">${m.projects.length}</span></h2>
        <div class="h41-proj-arrows">
          <button type="button" class="h41-arrow-btn" data-h41-act="proj-prev" aria-label="이전 프로젝트" title="이전 프로젝트">${IC.chevL}</button>
          <button type="button" class="h41-arrow-btn" data-h41-act="proj-next" aria-label="다음 프로젝트" title="다음 프로젝트">${IC.chevR}</button>
        </div>
      </header>
      <div class="h41-proj-track" id="h41-proj-track">${cards}</div>
      <div class="h41-proj-sb" id="h41-proj-sb" aria-hidden="true"><div class="h41-proj-sb-thumb" id="h41-proj-sb-thumb"></div></div>`;
  }

  /* r53: 진행 중 프로젝트 가로 스크롤바 — 오버레이 스크롤바(맥·헤드리스)에서도 항상 보이도록
     직접 그리는 6px 썸. 트랙 스크롤 위치·폭에 맞춰 갱신하고 끌어서 스크롤할 수 있다. */
  function updateProjScrollbar(track) {
    const sb = document.getElementById('h41-proj-sb');
    const thumb = document.getElementById('h41-proj-sb-thumb');
    if (!track || !sb || !thumb) return;
    const max = track.scrollWidth - track.clientWidth;
    const barW = sb.clientWidth;
    if (max <= 1 || barW <= 0) { sb.classList.add('is-idle'); thumb.style.width = '0px'; thumb.style.left = '0px'; return; }
    sb.classList.remove('is-idle');
    const tw = Math.max(28, Math.min(barW, Math.round(barW * (track.clientWidth / track.scrollWidth))));
    const left = Math.round((barW - tw) * Math.max(0, Math.min(1, track.scrollLeft / max)));
    thumb.style.width = tw + 'px';
    thumb.style.left = left + 'px';
  }

  function updateProjArrows() {
    const track = document.getElementById('h41-proj-track');
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    const prev = projEl.querySelector('[data-h41-act="proj-prev"]');
    const next = projEl.querySelector('[data-h41-act="proj-next"]');
    if (prev) { prev.disabled = track.scrollLeft <= 1; }
    if (next) { next.disabled = max <= 1 || track.scrollLeft >= max - 1; }
    updateProjScrollbar(track);
  }

  /* --------------------------------- 레일 --------------------------------- */
  function renderRail(m, st, today) {
    const pinned = isNavPinned();
    if (railEl) railEl.classList.toggle('is-pinned', pinned);
    const count = m.due.length;
    const b1 = document.getElementById('h41-alert-badge');
    if (b1) { b1.hidden = !count; b1.textContent = String(count); }
    const b2 = document.getElementById('h41-bell-badge');
    if (b2) { b2.hidden = !count; b2.textContent = String(count); }
    const bellWrap = document.getElementById('h41-bell-wrap');
    if (bellWrap) bellWrap.classList.toggle('has-badge', !!count);
    const pinBtn = document.getElementById('h41-pin');
    if (pinBtn) { pinBtn.setAttribute('aria-pressed', pinned ? 'true' : 'false'); pinBtn.title = pinned ? '내비게이션 고정 해제' : '내비게이션 고정'; }
  }

  /* --------------------------- 필수 확인 알약 모달 ------------------------- */
  function pillBtnLabels(entry) {
    const choices = entry.choices || [];
    const pick = (re) => choices.find((c) => re.test(String(c)));
    const todayC = pick(/오늘/);
    const tmrwC = pick(/내일/);
    const restC = pick(/완료/);
    const btns = [];
    btns.push({ key: 'today', label: '오늘로', kind: 'primary', choice: null, confirmToday: true });
    if (tmrwC) btns.push({ key: 'tomorrow', label: '내일로', choice: tmrwC });
    btns.push({ key: 'unsched', label: '미정', choice: null });
    void restC;
    void todayC;
    return btns;
  }

  function renderPill() {
    if (!pillEl || !pillBodyEl) return;
    if (!pillOpen || !model || !model.due.length) { pillEl.hidden = true; document.body.classList.remove('h41-modal-open'); return; }
    if (pillIndex >= model.due.length) pillIndex = 0;
    const entry = model.due[pillIndex];
    const isReq = entry.category === 'required';
    const tagText = `${entry.categoryLabel || (isReq ? '필수 확인' : '결정 필요')} ${pillIndex + 1}/${model.due.length}`;
    const btns = pillBtnLabels(entry).map((b) => `<button type="button" class="h41-pill-btn${b.kind === 'primary' ? ' is-primary' : ''}" data-h41-pill-act="${b.key}" data-qid="${esc(entry.id)}">${esc(b.label)}</button>`).join('');
    pillBodyEl.className = `h41-pill ${isReq ? 'is-required' : 'is-decision'}`;
    pillBodyEl.innerHTML = `
      <span class="h41-pill-dot" aria-hidden="true"></span>
      <span class="h41-pill-tag">${esc(tagText)}</span>
      <span class="h41-pill-sep" aria-hidden="true">·</span>
      <span class="h41-pill-text"><b>${esc(entry.itemTitle || '확인 필요')}</b>${entry.text ? ` <span class="h41-pill-sub">${esc(entry.text)}</span>` : ''}</span>
      <span class="h41-pill-actions">${btns}<button type="button" class="h41-pill-close" data-h41-pill-act="dismiss" aria-label="닫기" title="닫기 (알림함에서 다시 확인)">${IC.close}</button></span>`;
    pillEl.hidden = false;
    document.body.classList.add('h41-modal-open');
  }

  function openPill() {
    if (!model || !model.due.length) return;
    pillOpen = true;
    pillIndex = 0;
    renderPill();
  }

  function dismissPill() {
    pillOpen = false;
    pillDismissed = true;
    renderPill();
  }

  function closePillAfterAction() {
    if (!model) return;
    // 최신 알림에서 다시 계산
    const notif = buildNotificationModel(store.getState(), store.today(), store.now());
    model.due = notif.due || [];
    if (!model.due.length) { pillOpen = false; pillIndex = 0; pillDismissed = true; }
    else pillIndex = 0;
    renderPill();
  }

  function handlePillAct(el) {
    const act = el.dataset.h41PillAct;
    const qid = el.dataset.qid;
    if (act === 'dismiss') { dismissPill(); if (ui.toast) ui.toast('필수 확인을 닫았어요. 🔔 알림에서 언제든 다시 확인할 수 있어요.'); return; }
    const entry = model && model.due.find((d) => d.id === qid);
    if (!entry) return;
    let res = null;
    if (act === 'today') {
      res = store.confirmQuestionToday(qid);
    } else if (act === 'tomorrow') {
      const b = pillBtnLabels(entry).find((x) => x.key === 'tomorrow');
      res = b && b.choice ? (store.answerQuestion(qid, b.choice), { ok: true }) : { ok: false };
    } else if (act === 'done') {
      const b = pillBtnLabels(entry).find((x) => x.key === 'done');
      if (b && b.choice) res = (store.answerQuestion(qid, b.choice), { ok: true });
    } else if (act === 'unsched') {
      const q = store.getState().questions.find((x) => x.id === qid);
      const label = (entry.choices || []).find((c) => /미정/.test(String(c))) || '미정으로 보류';
      store.answerQuestion(qid, label);
      if (q && q.linkedItemId && store.getState().items[q.linkedItemId]) {
        store.updateItem(q.linkedItemId, { dueAt: null, scheduledAt: null }, { label: '미정으로 이동' });
      }
      res = { ok: true };
    }
    if (res && res.ok === false && ui.toast) ui.toast(res.reason || '반영하지 못했어요.', 'warn');
    else {
      const linked = entry.itemId && store.getState().items[entry.itemId];
      if (ui.toast) ui.toast(linked ? `‘${linked.title}’을(를) 처리했어요.` : '반영했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
    }
    closePillAfterAction();
    render();
  }

  /* ------------------------------ 타이머 모달 ------------------------------ */
  function openTimerModal() {
    if (!timerModalEl || !timerBodyEl) return;
    timerBodyEl.innerHTML = `<div class="h41-timer-tw">${twFocusHtml()}</div>`;
    timerModalEl.hidden = false;
    document.body.classList.add('h41-modal-open');
  }
  function closeTimerModal() {
    if (!timerModalEl) return;
    timerModalEl.hidden = true;
    if (timerModalEl && !pillEl?.hidden) return;
    if (!pillEl || pillEl.hidden) document.body.classList.remove('h41-modal-open');
  }

  /* ------------------------------- 드로어(메모/보관함) ---------------------- */
  function openDrawer(kind) {
    if (!drawerEl) return;
    drawerKind = kind;
    if (drawerTitleEl) drawerTitleEl.textContent = kind === 'notes' ? '메모' : '보관함';
    if (notesEl) notesEl.hidden = kind !== 'notes';
    if (archiveEl) archiveEl.hidden = kind !== 'archive';
    if (kind === 'notes' && memoPanel) memoPanel.render(true);
    if (kind === 'archive') renderArchive();
    drawerEl.hidden = false;
    document.body.classList.toggle('rail-drawer-open', true);
    try { document.dispatchEvent(new CustomEvent('pplan:drawer-change', { detail: { kind } })); } catch (e) { /* noop */ }
  }
  function closeDrawer() {
    if (drawerEl) drawerEl.hidden = true;
    drawerKind = null;
    document.body.classList.remove('rail-drawer-open');
    try { document.dispatchEvent(new CustomEvent('pplan:drawer-change', { detail: { kind: null } })); } catch (e) { /* noop */ }
  }
  function renderArchive() {
    if (!archiveEl || !model) return;
    const st = store.getState();
    const archived = model.archivedProjects.slice().sort((a, b) => String(b.archivedAt || '').localeCompare(String(a.archivedAt || '')));
    const rowsArchived = archived.map((p) => {
      const pr = getProjectProgress(st, p.id) || { done: 0, total: 0, pct: 0 };
      return `<div class="h41-arch-row">
        <span class="h41-arch-title">${esc(p.title)}</span>
        <span class="h41-arch-meta">보관 · ${pr.total ? `${pr.done}/${pr.total}` : '0/0'}</span>
        <button type="button" class="h41-mini-btn" data-h41-act="archive-restore" data-id="${esc(p.id)}" title="보관함에서 꺼내기">복원</button>
      </div>`;
    }).join('');
    const rowsDone = model.completedProjects.map((p) => `<div class="h41-arch-row">
        <span class="h41-arch-title">${esc(p.item.title)}</span>
        <span class="h41-arch-meta">완료 100% · ${p.done}/${p.total}</span>
        <button type="button" class="h41-mini-btn" data-h41-act="archive-put" data-id="${esc(p.item.id)}" title="완료 프로젝트 보관하기">보관하기</button>
      </div>`).join('');
    // 보관한 완료 작업 — 완료한 날짜별로 확인하고 되돌린다(최근 날짜부터)
    const byDay = new Map();
    Object.values(st.items || {})
      .filter((i) => i && i.type === 'task' && !isProjectItem(i) && isArchivedDone(i))
      .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)))
      .forEach((i) => {
        const day = localDateKeyOf(i.completedAt);
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(i);
      });
    const rowsTasks = Array.from(byDay, ([day, list]) => `<h4 class="h41-arch-day">${esc(fullDateLabel(day))} 완료 ${list.length}</h4>` + list.map((i) => `<div class="h41-arch-row">
        <span class="h41-arch-title">${esc(i.title)}</span>
        <button type="button" class="h41-mini-btn" data-h41-act="archive-restore" data-id="${esc(i.id)}" title="할 일로 되돌리기">복원</button>
      </div>`).join('')).join('');
    archiveEl.innerHTML = (rowsDone + rowsArchived + rowsTasks) || '<div class="h41-empty">보관한 항목이 없어요.</div>';
  }

  /* --------------------------------- render -------------------------------- */
  function captureScroll() {
    const out = {};
    root.querySelectorAll('.h41-list, .h41-proj-track').forEach((el) => {
      const k = el.dataset.h41List || el.id || 'x';
      out[k] = el.scrollLeft != null ? { top: el.scrollTop, left: el.scrollLeft } : null;
    });
    return out;
  }
  function restoreScroll(snap) {
    root.querySelectorAll('.h41-list, .h41-proj-track').forEach((el) => {
      const k = el.dataset.h41List || el.id || 'x';
      const s = snap[k];
      if (!s) return;
      // r50: 진행 중 프로젝트 가로 스크롤이 체크할 때마다 0으로 튀었다가 smooth 로 되돌아오는 흔들림 방지 —
      //      복원하는 순간만 scroll-behavior:auto 로 즉시 제자리 복원한다.
      const prevBehavior = el.style.scrollBehavior;
      if (s.left) { el.style.scrollBehavior = 'auto'; el.scrollLeft = s.left; }
      if (s.top) el.scrollTop = s.top;
      if (s.left) {
        el.style.scrollBehavior = prevBehavior;
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { if (el.isConnected && Math.abs(el.scrollLeft - s.left) > 1) { const pb = el.style.scrollBehavior; el.style.scrollBehavior = 'auto'; el.scrollLeft = s.left; el.style.scrollBehavior = pb; } });
      }
    });
  }

  let qRefreshing = false;
  function refreshQuestions() {
    if (qRefreshing) return;
    qRefreshing = true;
    try { if (store.generateLocalQuestions) store.generateLocalQuestions(); } catch (e) { /* noop */ }
    qRefreshing = false;
  }

  function render() {
    refreshQuestions();
    const st = store.getState();
    const today = store.today();
    const activeEl = typeof document.activeElement !== 'undefined' ? document.activeElement : null;
    const activeQuick = activeEl && activeEl.classList && activeEl.classList.contains('h41-quick-input') ? { key: activeEl.dataset.h41Qinput, pos: activeEl.selectionStart } : null;
    model = buildModel(st, today);
    const snap = captureScroll();
    renderHead(model, today);
    renderToday(model, st, today);
    renderUnsched(model, today);
    renderSide(model, st, today);
    renderFocus();
    syncFocusSlotLock();
    renderProjects(model, today);
    renderRail(model, st, today);
    if (drawerKind === 'archive') renderArchive();
    layoutEngine.decorate();
    restoreScroll(snap);
    updateProjArrows();
    if (activeQuick) {
      const inp = root.querySelector(`[data-h41-qinput="${activeQuick.key}"]`);
      if (inp) { inp.focus(); try { inp.setSelectionRange(activeQuick.pos, activeQuick.pos); } catch (e) { /* noop */ } }
    }
    // r41: 화면에 진입할 때(비활성 → 활성) 필수 확인 알약 모달 표시
    const isActive = (root.classList.contains('is-active') && document.body.classList.contains('today-mode')) || (!document.body.classList.contains('canvas-mode') && !document.body.classList.contains('mobile-mode') && !document.body.classList.contains('today-mode'));
    if (isActive && !prevActive) { pillDismissed = false; }
    prevActive = isActive;
    if (isActive && !pillOpen && !pillDismissed && model.due.length) openPill();
    if (pillEl && pillOpen) renderPill();
  }

  /* -------------------------------- 액션 ---------------------------------- */
  function toast(msg, kind, opts) { if (ui.toast) ui.toast(msg, kind, opts); }

  function addQuick(key) {
    const inp = root.querySelector(`[data-h41-qinput="${key}"]`);
    const title = inp ? String(inp.value || '').trim() : '';
    if (!title) { if (inp) inp.focus(); return; }
    const today = store.today();
    if (key === 'today') {
      store.addItem({ title, dueAt: today, scheduledAt: today, category: 'life', source: 'manual' }, { label: '오늘 할 일 추가' });
      toast(`‘${title}’을(를) 오늘 할 일에 추가했어요.`, 'success', { actionLabel: '실행 취소', onAction: () => { store.undo(); } });
    } else if (key === 'side') {      const target = selectedDate || addDays(today, 1);
      store.addItem({ title, dueAt: target, scheduledAt: target, category: 'life', source: 'manual' }, { label: selectedDate ? '일정 추가' : '다가오는 일정 추가' });
      toast(`‘${title}’을(를) ${dotDate(target)} 일정에 추가했어요.`, 'success', { actionLabel: '실행 취소', onAction: () => { store.undo(); } });
    } else {
      store.addItem({ title, category: 'life', source: 'manual' }, { label: '미정 할 일 추가' });
      toast(`‘${title}’을(를) 미정에 추가했어요.`, 'success', { actionLabel: '실행 취소', onAction: () => { store.undo(); } });
    }
    quickOpen = null;
    quickDraft = '';
    render();
  }

  function startRename(id) {
    const it = store.getState().items[id];
    if (!it) return;
    if (viewDayKey) armViewDayTimer();
    const row = root.querySelector(`.h41-item[data-h41-item="${id}"]`);
    const titleBtn = row && row.querySelector('.h41-item-title');
    if (!row || !titleBtn) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'h41-item-rename';
    inp.value = it.title;
    inp.setAttribute('data-h41-rename', id);
    inp.setAttribute('aria-label', '제목 수정');
    inp.setAttribute('autocomplete', 'off');
    titleBtn.replaceWith(inp);
    hmRename = { id };
    let closed = false;
    const finish = (save) => {
      if (closed) return;
      closed = true;
      if (hmRename && hmRename.id === id) hmRename = null;
      const cur = store.getState().items[id];
      const val = String(inp.value || '').trim();
      if (save && cur && val && val !== cur.title) {
        store.updateItem(id, { title: val }, { label: '제목 수정' });
        toast('제목을 수정했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      } else {
        render();
      }
      if (viewDayKey) armViewDayTimer();
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
    inp.addEventListener('click', (e) => e.stopPropagation());
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
    inp.addEventListener('dragstart', (e) => e.preventDefault());
    inp.focus();
    if (inp.select) inp.select();
  }

  function deleteItem(id) {
    const st = store.getState();
    const it = st.items[id];
    if (!it) return;
    if (hmRename && hmRename.id === id) hmRename = null;
    const kids = getChildrenIds(st, id);
    store.deleteItems([id], { label: '삭제', withDescendants: kids.length > 0 });
    const msg = kids.length ? `‘${it.title}’ 및 하위 ${kids.length}개를 삭제했어요.` : `‘${it.title}’을(를) 삭제했어요.`;
    toast(msg, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
  }

  function startProjRename(id) {
    const it = store.getState().items[id];
    if (!it) return;
    const card = root.querySelector(`.h41-proj-card[data-proj-id="${id}"]`);
    const nameEl = card && card.querySelector('.h41-proj-name');
    if (!card || !nameEl) return;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'h41-proj-rename';
    inp.value = it.title;
    inp.setAttribute('data-h41-proj-rename', id);
    inp.setAttribute('aria-label', '프로젝트 이름 수정');
    inp.setAttribute('autocomplete', 'off');
    nameEl.replaceWith(inp);
    hmProjRename = { id };
    let closed = false;
    const finish = (save) => {
      if (closed) return;
      closed = true;
      if (hmProjRename && hmProjRename.id === id) hmProjRename = null;
      const cur = store.getState().items[id];
      const val = String(inp.value || '').trim();
      if (save && cur && val && val !== cur.title) {
        store.updateItem(id, { title: val }, { label: '프로젝트 이름 수정' });
        toast(`프로젝트 이름을 ‘${val}’(으)로 수정했어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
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
    inp.addEventListener('dragstart', (e) => e.preventDefault());
    inp.focus();
    if (inp.select) inp.select();
  }

  function deleteProject(id) {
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
      toast(msg, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
    };
    if (!kids.length) { doDelete(); return; }
    if (ui.confirm) {
      ui.confirm({
        title: '프로젝트를 삭제할까요?',
        message: `‘${it.title}’ 프로젝트와 하위 작업 ${kids.length}개를 함께 삭제합니다. 캔버스 노드와 연결선도 함께 사라지며, 삭제 후 [되돌리기]나 Ctrl+Z 로 복원할 수 있습니다.`,
        confirmLabel: '삭제',
        danger: true,
        onConfirm: doDelete,
      });
    } else doDelete();
  }

  /* 프로젝트 카드 우클릭 메뉴 */
  let projMenu = null;
  function hideProjMenu() {
    if (projMenu && projMenu.parentElement) projMenu.parentElement.removeChild(projMenu);
    projMenu = null;
  }
  function showProjMenu(projId, x, y) {
    hideProjMenu();
    const it = store.getState().items[projId];
    if (!it) return;
    const menu = document.createElement('div');
    menu.className = 'h41-ctx canvas-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-h41-proj-menu-for', projId);
    menu.innerHTML =
      '<button type="button" class="ctx-item" role="menuitem" data-h41-proj-menu="open">캔버스에서 보기</button>' +
      '<button type="button" class="ctx-item" role="menuitem" data-h41-proj-menu="rename">이름 수정</button>' +
      '<button type="button" class="ctx-item ctx-danger" role="menuitem" data-h41-proj-menu="delete">삭제</button>';
    document.body.appendChild(menu);
    const w = menu.offsetWidth || 170;
    const h = menu.offsetHeight || 110;
    menu.style.left = `${Math.max(8, Math.min((window.innerWidth || 1280) - w - 8, x))}px`;
    menu.style.top = `${Math.max(8, Math.min((window.innerHeight || 800) - h - 8, y))}px`;
    projMenu = menu;
  }

  /* 날짜로 바로 이동(r42: 선택한 날짜에 드롭 · 달력 셀에 드롭) */
  function moveToDate(id, date) {
    const st = store.getState();
    const it = st.items[id];
    if (!it || !date) return;
    if (effectiveDueAt(it) === date) { pendingDate = pendingDate.filter((x) => x !== id); if (pickerFor === id) pickerFor = null; return; }
    store.updateItem(id, { dueAt: date, scheduledAt: date }, { label: '날짜 지정' });
    pendingDate = pendingDate.filter((x) => x !== id);
    if (pickerFor === id) pickerFor = null;
    toast(`‘${it.title}’을(를) ${dotDate(date)} 일정으로 옮겼어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
    render();
  }

  /* 날짜 이동: 오늘 · 미정 · 다가오는 일정 */
  function moveToZone(id, zone) {
    const st = store.getState();
    const it = st.items[id];
    if (!it) return;
    const today = store.today();
    const cur = effectiveDueAt(it);
    if (zone === 'today') {
      if (cur === today) return;
      store.updateItem(id, { dueAt: today, scheduledAt: today }, { label: '오늘로 이동' });
      pendingDate = pendingDate.filter((x) => x !== id);
      if (pickerFor === id) pickerFor = null;
      toast(`‘${it.title}’을(를) 오늘 할 일로 옮겼어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      render();
      return;
    }
    if (zone === 'unscheduled') {
      if (!cur) return;
      store.updateItem(id, { dueAt: null, scheduledAt: null }, { label: '미정으로 이동' });
      pendingDate = pendingDate.filter((x) => x !== id);
      if (pickerFor === id) pickerFor = null;
      toast(`‘${it.title}’을(를) 미정으로 옮겼어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      render();
      return;
    }
    if (zone === 'upcoming') {
      // r42: 날짜를 콕 집어 선택한 상태라면 끌어다 놓은 즉시 그 날짜 일정으로 들어간다
      if (selectedDate) { moveToDate(id, selectedDate); return; }
      if (cur && cur > today) return; // 이미 다가오는 일정
      if (cur) store.updateItem(id, { dueAt: null, scheduledAt: null }, { label: '다가오는 일정으로 이동' });
      pendingDate = [id].concat(pendingDate.filter((x) => x !== id));
      pickerFor = id;
      pickerCal = null; // r42: 미니 달력은 오늘 달부터
      render();
      toast(`‘${it.title}’ — 날짜를 선택하면 다가오는 일정에 들어가요.`);
    }
  }

  function applyPendingDate(id, dateStr) {
    pendingDate = pendingDate.filter((x) => x !== id);
    if (pickerFor === id) pickerFor = null;
    hideDatePopover();
    const today = store.today();
    if (!dateStr) { render(); return; }
    if (dateStr <= today) {
      // 오늘·과거를 고르면 오늘 할 일로 들어간다
      store.updateItem(id, { dueAt: today, scheduledAt: today }, { label: '날짜 지정 (오늘)' });
    } else {
      store.updateItem(id, { dueAt: dateStr, scheduledAt: dateStr }, { label: '날짜 지정' });
    }
    render();
  }

  /* r42: 미니 달력 팝오버 — 행의 00.00 옆 📅 버튼 아래에 붙는다(제목을 가리지 않는다) */
  function hideDatePopover() {
    if (datePopEl) { datePopEl.hidden = true; datePopEl.innerHTML = ''; }
  }
  function ensureDatePop() {
    if (datePopEl) return datePopEl;
    datePopEl = document.createElement('div');
    datePopEl.className = 'h41-date-pop';
    datePopEl.setAttribute('role', 'dialog');
    datePopEl.setAttribute('aria-label', '날짜 선택');
    datePopEl.hidden = true;
    document.body.appendChild(datePopEl);
    datePopEl.addEventListener('click', (e) => {
      const nav = e.target && e.target.closest ? e.target.closest('[data-h41-dp-nav]') : null;
      if (nav) {
        e.preventDefault();
        const d = new Date(pickerCal.y, pickerCal.m - 1 + Number(nav.dataset.h41DpNav), 1);
        pickerCal = { y: d.getFullYear(), m: d.getMonth() + 1 };
        if (pickerFor) openDatePopover(pickerFor);
        return;
      }
      const day = e.target && e.target.closest ? e.target.closest('[data-h41-dp-date]') : null;
      if (day) {
        e.preventDefault();
        if (pickerFor) applyPendingDate(pickerFor, day.dataset.h41DpDate);
      }
    });
    return datePopEl;
  }
  function openDatePopover(id) {
    const it = store.getState().items[id];
    const today = store.today();
    if (!it) { hideDatePopover(); pickerFor = null; return; }
    const due = effectiveDueAt(it);
    if (!pickerCal) {
      const p = String(due || today).split('-').map(Number);
      pickerCal = { y: p[0], m: p[1] };
    }
    const e = ensureDatePop();
    const first = new Date(pickerCal.y, pickerCal.m - 1, 1);
    const daysInMonth = new Date(pickerCal.y, pickerCal.m, 0).getDate();
    const startDow = first.getDay();
    const cells = [];
    for (let i = 0; i < startDow; i += 1) cells.push('<span class="h41-dp-blank" aria-hidden="true"></span>');
    for (let d = 1; d <= daysInMonth; d += 1) {
      const ds = `${pickerCal.y}-${pad2(pickerCal.m)}-${pad2(d)}`;
      const isToday = ds === today;
      const isSel = ds === due;
      cells.push(`<button type="button" class="h41-dp-day${isToday ? ' is-today' : ''}${isSel ? ' is-sel' : ''}${ds < today ? ' is-past' : ''}" data-h41-dp-date="${ds}" aria-label="${pickerCal.m}월 ${d}일${isToday ? ' (오늘)' : ''}"${isSel ? ' aria-pressed="true"' : ''}>${d}</button>`);
    }
    e.innerHTML = `<div class="h41-dp-head"><button type="button" class="h41-dp-arrow" data-h41-dp-nav="-1" aria-label="이전 달" title="이전 달">${IC.chevL}</button><b class="h41-dp-title">${pickerCal.y}년 ${pickerCal.m}월</b><button type="button" class="h41-dp-arrow" data-h41-dp-nav="1" aria-label="다음 달" title="다음 달">${IC.chevR}</button></div>
      <div class="h41-dp-grid">${['일', '월', '화', '수', '목', '금', '토'].map((w) => `<span class="h41-dp-dow">${w}</span>`).join('')}${cells.join('')}</div>
      <div class="h41-dp-foot">날짜를 고르면 바로 적용 · Esc 취소</div>`;
    e.hidden = false;
    const anchor = root.querySelector(`.h41-item[data-h41-item="${id}"] .h41-date-btn`) || root.querySelector(`.h41-item[data-h41-item="${id}"] .h41-item-date`);
    if (anchor) {
      const r = anchor.getBoundingClientRect();
      const w = e.offsetWidth || 264;
      const h = e.offsetHeight || 296;
      const left = Math.min(Math.max(8, r.left - 12), (window.innerWidth || 1280) - w - 8);
      let top = r.bottom + 6;
      if (top + h > (window.innerHeight || 800) - 8) top = Math.max(8, r.top - h - 6);
      e.style.left = `${left}px`;
      e.style.top = `${top}px`;
    }
  }
  function syncDatePopover() {
    if (pickerFor) openDatePopover(pickerFor);
    else hideDatePopover();
  }

  function handleAct(el) {
    const act = el.dataset.h41Act;
    const id = el.dataset.id;
    if (act === 'quick-open') {
      const key = el.dataset.key;
      quickOpen = quickOpen === key ? null : key;
      quickDraft = '';
      render();
      if (quickOpen) {
        const inp = root.querySelector(`[data-h41-qinput="${quickOpen}"]`);
        if (inp && inp.focus) inp.focus();
        // r43: 목록이 넘칠 때도 방금 연 입력줄이 보이도록 목록을 맨 아래로 스크롤
        const listKey = quickOpen === 'side' ? 'upcoming' : quickOpen === 'unscheduled' ? 'unscheduled' : 'today';
        const list = root.querySelector(`[data-h41-list="${listKey}"]`);
        if (list) list.scrollTop = list.scrollHeight;
      }
      return;
    }
    if (act === 'quick-cancel') { quickOpen = null; quickDraft = ''; render(); return; }
    if (act === 'week-pick') {
      const ds = el.dataset.date;
      const today = store.today();
      if (!ds || ds >= today) { viewDayKey = null; clearViewDayTimer(); }
      else if (viewDayKey === ds) { viewDayKey = null; clearViewDayTimer(); }
      else { viewDayKey = ds; armViewDayTimer(); }
      render();
      return;
    }
    if (act === 'layout-reset') {
      const prev = layoutEngine.reset();
      toast('카드 배치를 기본값으로 되돌렸어요.', 'success', { actionLabel: '되돌리기', onAction: () => { layoutEngine.setLayout(prev); } });
      return;
    }
    if (act === 'check' || act === 'title') {
      if (id) {
        // r46: 지난 날 완료 기록 행의 체크박스는 '완료 취소' — 완료 시각이 지워지고 그날 기록·주간 캡슐에서 빠진다
        const inHistory = !!(el.closest && el.closest('.h41-list.is-history'));
        const cur = inHistory ? store.getState().items[id] : null;
        // 이미 보관된 기록은 toggleDone 대상이 아니므로 복원으로 되돌린다
        const res = inHistory && isArchivedDone(cur) ? store.restoreArchivedItem(id) : store.toggleDone(id);
        if (inHistory && cur && res) toast(`‘${cur.title}’ 완료를 취소했어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      }
      return;
    }
    if (act === 'rename') { if (id) startRename(id); return; }
    if (act === 'delete') { if (id) deleteItem(id); return; }
    if (act === 'canvas-organize') {
      if (ui.organizeUnscheduledOnCanvas) ui.organizeUnscheduledOnCanvas();
      else if (ui.setPcView) ui.setPcView('canvas');
      return;
    }
    if (act === 'proj-rename') { if (id) startProjRename(id); return; }
    if (act === 'proj-delete') { if (id) deleteProject(id); return; }
    if (act === 'project-open') { if (id && ui.openItemOnCanvas) ui.openItemOnCanvas(id); return; }
    if (act === 'proj-prev' || act === 'proj-next') {
      const track = document.getElementById('h41-proj-track');
      if (!track) return;
      const card = track.querySelector('.h41-proj-card');
      const step = card ? card.getBoundingClientRect().width + 12 : 240;
      track.scrollBy({ left: act === 'proj-next' ? step : -step, behavior: 'smooth' });
      setTimeout(updateProjArrows, 320);
      return;
    }
    if (act === 'cal-prev' || act === 'cal-next') {      if (!calView) return;
      const d = new Date(calView.y, calView.m - 1 + (act === 'cal-next' ? 1 : -1), 1);
      calView = { y: d.getFullYear(), m: d.getMonth() + 1 };
      renderSide(model, store.getState(), store.today());
      return;
    }
    if (act === 'cal-pick') {
      const ds = el.dataset.date;
      const today = store.today();
      selectedDate = ds === today ? null : ds;
      renderSide(model, store.getState(), today);
      return;
    }
    if (act === 'upcoming-back') { selectedDate = null; renderSide(model, store.getState(), store.today()); return; }
    if (act === 'pick-date') {
      if (!id) return;
      const it = store.getState().items[id];
      if (!it) return;
      const cur = effectiveDueAt(it);
      const today = store.today();
      if (pickerFor === id) { applyPendingDate(id, ''); return; }
      pickerFor = id;
      if (!cur && !pendingDate.includes(id)) pendingDate = [id].concat(pendingDate);
      const base = cur || selectedDate || today;
      const p = String(base).split('-').map(Number);
      pickerCal = { y: p[0], m: p[1] };
      render();
      return;
    }
    if (act === 'archive-put') {
      store.archiveItem(id);
      toast('완료한 프로젝트를 보관함에 넣었어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      return;
    }
    if (act === 'archive-restore') {
      store.restoreArchivedItem(id);
      toast('보관함에서 복원했어요.', 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      return;
    }
  }

  /* ------------------------------- 내비게이션 ------------------------------ */
  /* r46: 알림·설정은 왼쪽 레일 버튼 바로 옆에 뜬다(anchor = 클릭한 레일 버튼).
     레일 버튼은 호버/핀 상태에 따라 폭이 달라지므로 app.js가 그 시점의 실제 위치를 잰다. */
  function handleNav(kind, trigger) {
    if (kind === 'home') { if (ui.setPcView) ui.setPcView('today'); const sc = document.getElementById('today-scroll'); if (sc) sc.scrollTop = 0; return; }
    if (kind === 'canvas') { if (ui.setPcView) ui.setPcView('canvas'); return; }
    if (kind === 'projects' || kind === 'tasks') {
      const btn = document.querySelector(`#canvas-nav [data-tvnav="${kind}"]`);
      if (btn) btn.click();
      return;
    }
    if (kind === 'notes') { openDrawer('notes'); return; }
    if (kind === 'archive') { openDrawer('archive'); return; }
    if (kind === 'alerts') {
      const qp = document.getElementById('question-popup');
      if (qp && !qp.hidden) { const b = document.getElementById('bell-btn'); if (b) b.click(); return; }
      if (ui.openBell) { ui.openBell(trigger || null); return; }
      const b = document.getElementById('bell-btn'); if (b) b.click(); return;
    }
    if (kind === 'timer') { openTimerModal(); return; }
    if (kind === 'settings') {
      if (ui.openSettings) { ui.openSettings(trigger || null); return; }
      const b = document.getElementById('settings-btn'); if (b) b.click(); return;
    }
  }

  /* ------------------------------- 이벤트 ---------------------------------- */
  /* r46: 타이머 카드(#h41-focus)의 빈 표면(링·탭·숫자·버튼·리사이즈 핸들 밖 여백)을
     짧게(200ms 미만 · 6px 미만 이동) 누르면 간단히 보기(배경 제거)로 전환한다.
     200ms 이상 꾹 누르거나 6px 이상 끌면 카드 이동이므로 미니로 바뀌지 않는다. */
  const FOCUS_NO_TOGGLE_SEL = '[data-tw-act], .tw-tabs, .tw-tab, .tw-time-input, .tw-time-edit, button, a, input, textarea, select, [data-h41-resize]';
  root.addEventListener('pointerdown', (e) => {
    const t = e.target;
    if (e.pointerType === 'mouse' && e.button != null && e.button !== 0) { focusCardDown = null; return; }
    // r54: 미니 중 집중 도구 카드를 직접 크기 조절할 때는 자리 잠금을 풀고 사용자가 정한 높이를 따른다
    if (t && t.closest && t.closest('[data-h41-resize="focus"]') && twFocusMini()) unlockFocusSlot();
    if (!t || !t.closest || !t.closest('#h41-focus') || t.closest(FOCUS_NO_TOGGLE_SEL)) { focusCardDown = null; return; }
    focusCardDown = { x: e.clientX, y: e.clientY, t: Date.now() };
  }, true);
  root.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#h41-focus')) {
      const d = focusCardDown;
      focusCardDown = null;
      if (d && !t.closest(FOCUS_NO_TOGGLE_SEL) && (Date.now() - d.t) < 200 && Math.hypot((e.clientX || 0) - d.x, (e.clientY || 0) - d.y) < 6) {
        twToggleFocusMini();
        return;
      }
    } else {
      focusCardDown = null;
    }
    // r46: 지난 날 완료 기록 행(체크·제목·연필·삭제)을 조작하면 10분 자동 복귀 타이머를 다시 시작한다
    if (viewDayKey && t.closest('.h41-list.is-history')) armViewDayTimer();
    // r45: 우측 컴팩트 집중 도구에서도 링을 누르면 간단히 보기(투명) 전환이 동작한다(아래 timewidgets 클릭 핸들러가 처리)
    const pillBtn = t.closest('[data-h41-pill-act]');
    if (pillBtn) { e.preventDefault(); handlePillAct(pillBtn); return; }
    const nav = t.closest('[data-h41-nav]');
    if (nav) { e.preventDefault(); e.stopPropagation(); handleNav(nav.dataset.h41Nav, nav); return; }
    // r48: #h41-pin 클릭은 app.js 전역 핸들러가 홈·캔버스 공통으로 처리한다(공유 고정 상태)
    if (t.closest('#h41-timer-close') || t.id === 'h41-timer-modal') { closeTimerModal(); return; }
    if (t.closest('#h41-drawer-close')) { closeDrawer(); return; }
    if (t.id === 'h41-drawer') { closeDrawer(); return; }
    const actEl = t.closest('[data-h41-act]');
    if (actEl) {
      e.preventDefault();
      handleAct(actEl);
      return;
    }
  });

  /* r50: 메모·보관함 드로어는 공통 레일(#home-nav)과 함께 홈·캔버스 어디서든 뜨도록 #app-shell 로 나왔다.
     드로어 안의 닫기·바깥 클릭·보관함 버튼(data-h41-act)은 document 위임으로 처리한다. */
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (!t.closest('#h41-drawer')) return;
    if (t.closest('#h41-drawer-close') || t.id === 'h41-drawer') { closeDrawer(); return; }
    const actEl = t.closest('[data-h41-act]');
    if (actEl) { e.preventDefault(); handleAct(actEl); return; }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawerEl && !drawerEl.hidden) closeDrawer();
  });

  root.addEventListener('submit', (e) => {
    const form = e.target && e.target.closest ? e.target.closest('[data-h41-qform]') : null;
    if (!form) return;
    e.preventDefault();
    addQuick(form.dataset.h41Qform);
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t && t.classList && t.classList.contains('h41-quick-input')) quickDraft = t.value;
  });
  root.addEventListener('keydown', (e) => {
    const t = e.target;
    if (!t || !t.classList) return;
    if (t.classList.contains('h41-quick-input') && e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation(); quickOpen = null; quickDraft = ''; render();
    } else if (t.classList.contains('h41-proj-card') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      if (ui.openItemOnCanvas && t.dataset.id) ui.openItemOnCanvas(t.dataset.id);
    }
  });
  root.addEventListener('contextmenu', (e) => {
    const card = e.target && e.target.closest ? e.target.closest('.h41-proj-card') : null;
    if (card) {
      e.preventDefault();
      hideProjMenu();
      hideFocusMenu();
      showProjMenu(card.dataset.projId, e.clientX, e.clientY);
    }
  });

  /* r54: 집중 도구 우클릭 메뉴 — 홈 카드(#h41-focus)뿐 아니라 간단히 보기(배경 제거) 플로팅 링
     (#tw-mini-float · body 포털이라 #today-view 바깥)에서도 document 위임으로 똑같이 연다.
     우클릭은 플로팅 링의 드래그·미니 토글(왼쪽 버튼 전용)에 잡히지 않는다. */
  document.addEventListener('contextmenu', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const hit = t.closest('#h41-focus, .tw-mini-float, [data-tw-mini-float]');
    if (!hit) return;
    e.preventDefault();
    hideProjMenu();
    showFocusMenu(e.clientX, e.clientY);
  });

  /* r47: 집중 도구 카드 우클릭 메뉴 — r41에서 빠졌던 '캔버스에 올리기'(showWidgetOnCanvas('focus')) 복원 */
  let focusMenu = null;
  function hideFocusMenu() {
    if (focusMenu && focusMenu.parentElement) focusMenu.parentElement.removeChild(focusMenu);
    focusMenu = null;
  }
  function showFocusMenu(x, y) {
    hideFocusMenu();
    const menu = document.createElement('div');
    menu.className = 'h41-ctx h41-focus-menu canvas-context-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-h41-focus-menu', '1');
    menu.innerHTML =
      '<button type="button" class="ctx-item" role="menuitem" data-h41-focus-menu-act="canvas-show">캔버스에 올리기</button>' +
      `<button type="button" class="ctx-item" role="menuitem" data-h41-focus-menu-act="mini-toggle">${twFocusMini() ? '전체 보기' : '간단히 보기'}</button>`;
    document.body.appendChild(menu);
    const w = menu.offsetWidth || 180;
    const h = menu.offsetHeight || 90;
    menu.style.left = `${Math.max(8, Math.min((window.innerWidth || 1280) - w - 8, x))}px`;
    menu.style.top = `${Math.max(8, Math.min((window.innerHeight || 800) - h - 8, y))}px`;
    focusMenu = menu;
  }
  document.addEventListener('click', (e) => {
    if (!focusMenu) return;
    const btn = e.target && e.target.closest ? e.target.closest('[data-h41-focus-menu-act]') : null;
    if (!btn) { if (!e.target.closest || !e.target.closest('.h41-focus-menu')) hideFocusMenu(); return; }
    const act = btn.dataset.h41FocusMenuAct;
    hideFocusMenu();
    if (act === 'canvas-show') {
      if (store.showWidgetOnCanvas) store.showWidgetOnCanvas('focus');
      toast('‘집중 도구’ 위젯을 노드 캔버스에도 표시했어요.', 'success', { actionLabel: '캔버스로 가기', onAction: () => { if (ui.setPcView) ui.setPcView('canvas'); } });
    } else if (act === 'mini-toggle') {
      twToggleFocusMini();
    }
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (focusMenu && !(e.target && focusMenu.contains(e.target))) hideFocusMenu();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && focusMenu) { hideFocusMenu(); e.stopPropagation(); }
  }, true);

  /* r54: 간단히 보기(미니) 중에도 홈 집중 도구 카드(#h41-focus)의 '자리'를 그대로 예약한다.
     기본 그리드는 2행 높이가 auto 라 미니 카드 내용이 줄면 행이 함께 줄고(#h41-projects 높이·프로젝트
     트랙 높이가 따라 움직임), 커스텀 배치는 아래 카드 좌표가 밀린다. 미니로 들어가기 전(또는 미니 상태의
     카드를 잠시 전체 크기로 되돌려 잰) 카드 높이를 min-height 로 잠가 #h41-projects 의 rect 와
     .h41-proj-track 의 clientWidth/scrollWidth 가 미니 전후 Δ 0px 로 유지되게 한다. */
  const FOCUS_SLOT_LOCK_ATTR = 'data-h41-slot-lock';
  function unlockFocusSlot() {
    if (!focusEl) return;
    if (focusEl.style.minHeight) focusEl.style.minHeight = '';
    if (focusEl.removeAttribute) focusEl.removeAttribute(FOCUS_SLOT_LOCK_ATTR);
  }
  function syncFocusSlotLock() {
    if (!focusEl) return;
    if (!twFocusMini()) { unlockFocusSlot(); return; }
    // 홈이 화면에 보일 때만 잰다(캔버스 보기에서는 다음 홈 렌더에서 다시 잠근다)
    if (document.body && document.body.classList && !document.body.classList.contains('today-mode')) return;
    const twEl = focusEl.querySelector ? focusEl.querySelector('.tw-focus') : null;
    if (!twEl || !focusEl.classList || !twEl.classList) return;
    const hadCardMini = focusEl.classList.contains('is-mini');
    const hadTwMini = twEl.classList.contains('is-mini');
    const prevMinH = focusEl.style.minHeight;
    // 잠금·미니 스타일을 잠시 걷어 전체 크기를 잰다 — 같은 동기 작업 안이라 화면에는 그려지지 않는다
    focusEl.style.minHeight = 'none';
    if (hadCardMini) focusEl.classList.remove('is-mini');
    if (hadTwMini) twEl.classList.remove('is-mini');
    let h = 0;
    try {
      // offsetHeight 는 CSS transform(화면 전환 페이드·스케일 .985)의 영향을 받지 않는 레이아웃 높이다
      h = Math.round(focusEl.offsetHeight || 0);
      if (!h) { const r = focusEl.getBoundingClientRect(); h = Math.round(r && r.height ? r.height : 0); }
    } catch (e) { h = 0; }
    if (hadCardMini) focusEl.classList.add('is-mini');
    if (hadTwMini) twEl.classList.add('is-mini');
    if (h > 0) {
      focusEl.style.minHeight = `${h}px`;
      if (focusEl.setAttribute) focusEl.setAttribute(FOCUS_SLOT_LOCK_ATTR, String(h));
    } else {
      focusEl.style.minHeight = prevMinH;
    }
  }
  /* r54: timewidgets 의 미니 전환 → 홈 자리 잠금을 먼저 맞춘 뒤 레이아웃(커스텀 절대 배치 포함)을 다시 적용 */
  document.addEventListener('pplan:focus-mini-change', () => {
    syncFocusSlotLock();
    layoutEngine.apply();
    updateProjArrows();
  });
  window.addEventListener('resize', () => {
    if (!twFocusMini()) return;
    syncFocusSlotLock();
    layoutEngine.apply();
  });

  /* r47: 진행 중 프로젝트 가로 스트립 — 세로 휠(deltaY)을 가로 스크롤로 (Shift+휠·트랙패드 가로 스크롤은 그대로) */
  root.addEventListener('wheel', (e) => {
    const t = e.target;
    const track = t && t.closest ? t.closest('#h41-proj-track') : null;
    if (!track) return;
    if (track.scrollWidth <= track.clientWidth + 1) return;
    if (e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || !e.deltaY) return;
    e.preventDefault();
    track.scrollLeft += e.deltaY;
    updateProjArrows();
  }, { passive: false });

  /* 프로젝트 우클릭 메뉴 클릭 */
  document.addEventListener('click', (e) => {
    if (!projMenu) return;
    const btn = e.target && e.target.closest ? e.target.closest('[data-h41-proj-menu]') : null;
    if (!btn) { if (!e.target.closest || !e.target.closest('.h41-ctx')) hideProjMenu(); return; }
    const id = projMenu.getAttribute('data-h41-proj-menu-for');
    const act = btn.dataset.h41ProjMenu;
    hideProjMenu();
    if (act === 'open') { if (ui.openItemOnCanvas) ui.openItemOnCanvas(id); }
    else if (act === 'rename') startProjRename(id);
    else if (act === 'delete') deleteProject(id);
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (projMenu && !(e.target && projMenu.contains(e.target))) hideProjMenu();
  }, true);

  /* ------------------------- HTML5 드래그: 3방향 이동 ---------------------- */
  function clearDropHi() {
    root.querySelectorAll('.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
    root.querySelectorAll('.is-dragging').forEach((n) => n.classList.remove('is-dragging'));
  }
  function zoneOf(el) {
    if (!el || !el.closest) return null;
    if (el.closest('.h41-cal-day[data-date]')) return null;
    const z = el.closest('[data-h41-zone]');
    if (z) {
      const k = z.dataset.h41Zone;
      if (k === 'upcoming') return z.classList.contains('h41-upcoming') ? 'upcoming' : null;
      if (k === 'day') return null;
      if (k === 'history') return null; // r46: 지난 날 기록은 드롭 대상이 아니다(끌어다 놓아도 옮겨지지 않음)
      return k;
    }
    // r42: 우측 캘린더 영역 어디에 놓아도 날짜를 선택했으면 그 날짜로
    if (el.closest('#h41-side')) return selectedDate ? 'upcoming' : null;
    return null;
  }
  root.addEventListener('dragstart', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const proj = t.closest('.h41-proj-card');
    if (proj) {
      if (t.closest('input, textarea')) { e.preventDefault(); return; }
      dragProj = { id: proj.dataset.projId };
      try { e.dataTransfer.setData('text/plain', 'proj:' + dragProj.id); e.dataTransfer.effectAllowed = 'move'; } catch (err) { /* noop */ }
      proj.classList.add('is-dragging');
      return;
    }
    const li = t.closest('.h41-item');
    if (!li) return;
    if (t.closest('input, textarea, .h41-item-rename')) { e.preventDefault(); return; }
    dragItem = { id: li.dataset.h41Item, from: li.dataset.h41Zone };
    try { e.dataTransfer.setData('text/plain', String(dragItem.id)); e.dataTransfer.effectAllowed = 'move'; } catch (err) { /* noop */ }
    li.classList.add('is-dragging');
  });
  root.addEventListener('dragend', () => { dragItem = null; dragProj = null; clearDropHi(); });
  root.addEventListener('dragover', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (dragItem) {
      const calCell = t.closest('.h41-cal-day[data-date]');
      if (calCell) {
        e.preventDefault();
        try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* noop */ }
        root.querySelectorAll('.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
        calCell.classList.add('is-drop-target');
        return;
      }
      const z = zoneOf(t);
      if (!z) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* noop */ }
      root.querySelectorAll('.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
      const zEl = z === 'upcoming' ? sideEl.querySelector('.h41-upcoming') : z === 'today' ? todayEl : unschedEl;
      if (zEl) zEl.classList.add('is-drop-target');
      return;
    }
    if (dragProj) {
      const card = t.closest('.h41-proj-card');
      if (!card) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (err) { /* noop */ }
      root.querySelectorAll('.h41-proj-card.is-drop-target').forEach((n) => n.classList.remove('is-drop-target'));
      if (card.dataset.projId !== dragProj.id) card.classList.add('is-drop-target');
    }
  });
  root.addEventListener('drop', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    if (dragItem) {
      const calCell = t.closest('.h41-cal-day[data-date]');
      if (calCell) {
        e.preventDefault();
        const d = dragItem;
        dragItem = null;
        clearDropHi();
        moveToDate(d.id, calCell.dataset.date);
        return;
      }
      const z = zoneOf(t);
      if (!z) return;
      e.preventDefault();
      const d = dragItem;
      dragItem = null;
      clearDropHi();
      moveToZone(d.id, z);
      return;
    }
    if (dragProj) {
      const card = t.closest('.h41-proj-card');
      if (!card) return;
      e.preventDefault();
      const d = dragProj;
      dragProj = null;
      clearDropHi();
      const ids = (model ? model.projects : []).map((p) => p.item.id);
      const from = ids.indexOf(d.id);
      const to = ids.indexOf(card.dataset.projId);
      if (from < 0 || to < 0 || from === to) return;
      ids.splice(from, 1);
      ids.splice(to, 0, d.id);
      if (store.reorderProjects) store.reorderProjects(ids, { label: '프로젝트 순서 변경' });
      render();
    }
  });

  /* r41: 레일 호버 확장(오버레이) — CSS :hover 와 함께 JS is-open 클래스로도 동기화 */
  if (railEl) {
    railEl.addEventListener('mouseenter', () => railEl.classList.add('is-open'));
    railEl.addEventListener('mouseleave', () => railEl.classList.remove('is-open'));
  }

  /* 알약 모달 배경 클릭은 무시(차단 모달) · Esc 로만 닫기 */
  if (pillEl) {
    pillEl.addEventListener('click', (e) => { if (e.target === pillEl) { e.preventDefault(); e.stopPropagation(); } });
  }

  /* 완료 연출 팝업 버튼 */
  if (celebrateEl) {
    celebrateEl.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-hm-celebrate]') : null;
      if (!btn) return;
      const choice = btn.dataset.hmCelebrate;
      const pending = pendingCelebration;
      closeCelebration();
      if (choice === 'archive' && pending && pending.id) {
        store.archiveItem(pending.id);
        toast(`‘${pending.title}’을(를) 보관함에 넣었어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); } });
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (pickerFor) { applyPendingDate(pickerFor, ''); return; }
    if (pillOpen) { dismissPill(); return; }
    if (timerModalEl && !timerModalEl.hidden) closeTimerModal();
    else if (drawerEl && !drawerEl.hidden) closeDrawer();
  });
  // r42: 날짜 미니 달력 바깥 클릭 → 날짜 선택 취소(미정 복귀). 캡처 단계라 클릭한 버튼의 원래 동작은 그대로 이어진다.
  document.addEventListener('click', (e) => {
    if (!pickerFor || !datePopEl || datePopEl.hidden) return;
    const t = e.target;
    if (datePopEl.contains(t)) return;
    if (t && t.closest && t.closest('.h41-date-btn, .h41-item-date')) return;
    applyPendingDate(pickerFor, '');
  }, true);

  if (projEl) {
    projEl.addEventListener('scroll', updateProjArrows, true);
    /* r53: 커스텀 가로 스크롤바 — 썸 드래그 / 트랙 클릭으로 이동 */
    projEl.addEventListener('pointerdown', (e) => {
      const sb = e.target && e.target.closest ? e.target.closest('#h41-proj-sb') : null;
      if (!sb) return;
      const track = document.getElementById('h41-proj-track');
      if (!track) return;
      const max = track.scrollWidth - track.clientWidth;
      if (max <= 1) return;
      const barW = sb.clientWidth;
      const thumbEl = document.getElementById('h41-proj-sb-thumb');
      const tw = thumbEl ? thumbEl.getBoundingClientRect().width : 28;
      const rect = sb.getBoundingClientRect();
      const onThumb = !!(e.target.closest && e.target.closest('#h41-proj-sb-thumb'));
      if (!onThumb) {
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left - tw / 2) / Math.max(1, barW - tw)));
        track.scrollTo({ left: ratio * max, behavior: 'smooth' });
        setTimeout(updateProjArrows, 320);
        return;
      }
      e.preventDefault();
      const startX = e.clientX; const startLeft = track.scrollLeft;
      sb.classList.add('is-drag');
      try { sb.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
      const move = (ev) => {
        const ratio = (ev.clientX - startX) / Math.max(1, barW - tw);
        const pb = track.style.scrollBehavior;
        track.style.scrollBehavior = 'auto';
        track.scrollLeft = Math.max(0, Math.min(max, startLeft + ratio * max));
        track.style.scrollBehavior = pb;
        updateProjArrows();
      };
      const up = () => {
        sb.classList.remove('is-drag');
        sb.removeEventListener('pointermove', move);
        sb.removeEventListener('pointerup', up);
        sb.removeEventListener('pointercancel', up);
      };
      sb.addEventListener('pointermove', move);
      sb.addEventListener('pointerup', up);
      sb.addEventListener('pointercancel', up);
    });
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('resize', () => { if (projEl && projEl.isConnected) updateProjArrows(); });
  }

  store.subscribe(() => {
    const st = store.getState();
    checkCelebrations(st);
  });

  // r41: 홈을 벗어났다가 다시 들어오면 필수 확인 알약 모달을 다시 띄운다(진입 시 1회)
  if (typeof MutationObserver !== 'undefined' && document.body) {
    new MutationObserver(() => {
      if (!document.body.classList.contains('today-mode')) prevActive = false;
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  progressBaseline = snapshotProjectProgress(store.getState());

  return {
    render,
    checkCelebrations: () => checkCelebrations(store.getState()),
    resetBaseline: () => { progressBaseline = snapshotProjectProgress(store.getState()); },
    openNav: (kind) => {
      if (kind === 'notes' || kind === 'archive') openDrawer(kind);
      else if (kind === 'timer') openTimerModal();
    },
    closeDrawer: () => closeDrawer(),
    getState: () => ({
      pillOpen, selectedDate, quickOpen, pendingDate: pendingDate.slice(), pinned: isNavPinned(),
      viewDayKey: currentViewDay(store.today()),
      viewDayAutoReturnMs: VIEW_DAY_AUTO_RETURN_MS,
      viewDayTimerScheduled: !!viewDayTimer,
      viewDayTimerResets,
      layoutCustom: layoutEngine.isCustom(),
      layout: layoutEngine.getLayout(),
    }),
    memoPanel,
    layout: layoutEngine,
  };
}
