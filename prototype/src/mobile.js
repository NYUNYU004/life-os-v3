/*
 * PPLAN (피플랜) — 모바일 390px 전용 뷰 (Life OS v3.0 프로토타입 계승)
 *  - P4 모바일 홈 벤토 대시보드: 첫 화면(오늘 탭)은
 *      ① 2×2 요약 KPI(오늘 · 밀린 · 프로젝트 · 완료율)
 *      ② '지금 처리할 일' 카드 — 원클릭 [완료] / [내일로 · 오늘로]
 *      ③ '확인 필요' 알림 카드 — 원클릭 [오늘로 확정 · 첫 선택지] / [보류]
 *      ④ '프로젝트 진행률' 카드 — 말단 작업 기준 진행률 바
 *      ⑤ '다가오는 일정 · 장보기' 카드
 *    벤토 카드 4개는 그립(⠿)을 드래그해 순서를 바꿀 수 있고(점선 슬롯 · 기울어진 카드 · localStorage 저장)
 *    하단 탭 [오늘 · 목록 · 캔버스] 으로 목록(기존 3블록)과 노드 캔버스로 이어진다.
 *  - 목록 탭: PC 좌측 '내 목록'과 같은 3블록(할 일 / 프로젝트 / 메모 · 장보기),
 *    완료(2A)는 제외·재정렬 없이 제자리 취소선으로만 표시한다(장보기 포함).
 *  - 캔버스 탭: PC 노드 캔버스를 모바일 화면에 그대로 띄운다(body.m-canvas, 하단 탭은 유지).
 */

import {
  getProgress,
  getSummaryCounts,
  buildLeftListModel,
  leftDateBadge,
  CATEGORY_LABEL,
  LEFT_LIST_BLOCKS,
  buildBentoModel,
  bentoPostponePatch,
  bentoTodayPatch,
  effectiveDueAt,
} from './store.js';
import { attachBentoDrag, readBentoOrder, writeBentoOrder } from './bento.js';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function createMobileView({ store, root, ui }) {
  const frame = root.querySelector('#mobile-frame');
  const mStorage = (() => {
    try {
      return typeof window !== 'undefined' ? window.localStorage : null;
    } catch (e) {
      return null;
    }
  })();

  let activeTab = 'today'; // today | list | canvas
  let activeSummary = 'today';
  let tabJustSwitched = true;
  let mBentoOrder = readBentoOrder(mStorage);
  let mBentoDrag = null;
  let mQuickAdd = null; // { card, draft } — 모바일 벤토 카드별 + 추가 인라인 입력
  const M_QUICK_PLACEHOLDER = {
    focus: '오늘 할 일 입력 후 Enter (예: 치과 예약)',
    projects: '새 프로젝트 이름 입력 후 Enter',
    upcoming: '일정 · 장보기 입력 후 Enter (예: 우유 떨어짐)',
  };
  const mSnoozeOpen = new Set();
  let mCustomOpen = null;
  const mLeaving = new Map(); // id → { timer, card, kind, badge, when }
  const mPrevPct = new Map();
  let mPrevCompletion = null;

  const SUMMARY_TARGET = { today: 'today', dueSoon: 'today', projects: 'projects' };
  const SECTION_TO_SUMMARY = { 'm-sec-today': 'today', 'm-sec-projects': 'projects' };

  function updateSummaryActive() {
    const btns = frame.querySelectorAll('[data-m-summary]');
    for (let i = 0; i < btns.length; i += 1) {
      const b = btns[i];
      const on = b.dataset.mSummary === activeSummary;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function syncLabel() {
    const st = ui && ui.getSyncStatus ? ui.getSyncStatus() : null;
    const s = (st && st.status) || 'off';
    const map = { off: '오프라인', connecting: '연결 중', live: '연결됨', syncing: '동기화 중', offline: '오프라인' };
    return { status: s, label: map[s] || '오프라인' };
  }

  function setActiveTab(tab) {
    activeTab = tab === 'list' ? 'list' : tab === 'canvas' ? 'canvas' : 'today';
    tabJustSwitched = true;
    if (typeof frame.querySelectorAll === 'function') {
      const tabs = frame.querySelectorAll('[data-m-tab]');
      for (let i = 0; i < tabs.length; i += 1) tabs[i].classList.toggle('active', tabs[i].dataset.mTab === activeTab);
      const panels = frame.querySelectorAll('[data-m-panel]');
      for (let i = 0; i < panels.length; i += 1) panels[i].classList.toggle('active', panels[i].dataset.mPanel === activeTab);
    }
    if (activeTab !== 'canvas') {
      const sc = frame.querySelector('.m-scroll');
      if (sc && sc.scrollTop != null) sc.scrollTop = 0;
    }
  }

  /* ----------------------------- 목록 탭 (기존 3블록) ----------------------------- */

  function row(item, opts) {
    const o = opts || {};
    const today = store.today();
    const isEvent = item.type === 'event';
    const isNote = item.type === 'note';
    const done = item.status === 'done';
    const optional = item.status === 'optional';
    const badge = leftDateBadge(item, today);
    const cls = ['m-row', done ? 'done is-done' : '', optional ? 'is-optional' : '', o.sub ? 'm-subrow' : '', o.depth === 2 ? 'm-subrow2' : '']
      .filter(Boolean)
      .join(' ');
    const catLabel = CATEGORY_LABEL[item.category] || '';
    let check;
    if (isNote) {
      check = `<span class="m-check note" aria-hidden="true" style="visibility:hidden"></span>`;
    } else {
      // P5: 일정(event)도 할 일과 같은 동그라미 완료 체크 버튼으로 통일
      check = `<button type="button" class="m-check${done ? ' on' : ''}" data-m-check="${item.id}" aria-label="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>`;
    }
    return `<div class="${cls}" data-m-item="${item.id}" data-status="${item.status}">
      ${check}
      <span class="m-row-main">
        <span class="m-title">${esc(item.title)}${item.important ? ' <span class="m-tag">★</span>' : ''}</span>
        <span class="m-row-meta">
          ${catLabel ? `<span class="m-cat">${esc(catLabel)}</span>` : ''}
          ${badge ? `<span class="m-chip ${badge.cls}" title="${esc(badge.title || '')}">${esc(badge.text)}</span>` : ''}
        </span>
      </span>
      <button type="button" class="m-edit" data-m-edit="${item.id}" aria-label="속성 편집" title="카테고리·상태·날짜 편집">✎</button>
    </div>`;
  }

  function projectCard(proj) {
    const p = proj.item;
    const pr = proj.progress || { done: 0, total: 0, pct: null };
    const pct = pr.pct == null ? 0 : pr.pct;
    const label = pr.total > 0 ? `${pr.done}/${pr.total}${pr.pct != null ? ' · ' + pr.pct + '%' : ''}` : '집계 제외';
    return `<div class="m-card m-proj${p.status === 'done' ? ' is-done' : ''}" data-m-project="${p.id}">
      <div class="m-card-head">▣ ${esc(p.title)}${p.important ? ' <span class="m-tag">★</span>' : ''} <span class="m-card-count">${esc(label)}</span></div>
      <div class="m-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(p.title)} 진행률 ${pr.pct == null ? '집계 제외' : pct + '%'}"><div class="m-progress-bar"><i style="width:${pct}%"></i></div></div>
      ${proj.children.map((c) => row(c.item, { sub: true, depth: c.depth })).join('') || '<div class="m-empty">하위 작업이 없어요.</div>'}
    </div>`;
  }

  /* ----------------------------- 오늘 탭 (벤토 대시보드) ----------------------------- */

  function mFocusRow(r, leaving) {
    const it = r.item;
    const urgent = r.kind === 'overdue';
    const isDone = it.status === 'done';
    const acts = leaving
      ? ''
      : isDone
      ? `<button type="button" class="m-act m-act-done is-done-btn" data-m-bento-act="complete" data-id="${it.id}" aria-label="${esc(it.title)} 완료 해제">완료 취소</button>`
      : `<button type="button" class="m-act m-act-done" data-m-bento-act="complete" data-id="${it.id}" aria-label="${esc(it.title)} 완료">완료</button>` +
        (urgent
          ? `<button type="button" class="m-act" data-m-bento-act="today" data-id="${it.id}">오늘로</button>`
          : `<button type="button" class="m-act" data-m-bento-act="postpone" data-id="${it.id}">미루기</button>`);
    const cat = CATEGORY_LABEL[it.category] || '';
    return `<div class="m-focus-row${urgent ? ' is-urgent' : ''}${isDone ? ' is-done' : ''}${leaving ? ' is-leaving' : ''}" data-m-focus-row="${it.id}">
      <button type="button" class="m-focus-main" data-m-bento-act="edit" data-id="${it.id}" title="속성 편집">
        <span class="m-focus-title"><i class="m-focus-dot" aria-hidden="true"></i>${isDone ? '✓ ' : ''}${esc(it.title)}${it.important ? ' <span class="m-tag">★</span>' : ''}</span>
        <span class="m-focus-meta">${urgent ? '<span class="m-cat is-urgent">긴급</span>' : cat ? `<span class="m-cat">${esc(cat)}</span>` : ''}${r.when ? `<span class="m-focus-when">${esc(r.when)}</span>` : ''}</span>
      </button>
      <span class="m-focus-acts">${leaving ? '<span class="m-leaving-mark" aria-hidden="true">✓</span>' : acts}</span>
    </div>`;
  }

  function mUpcomingRow(r, leaving) {
    const it = r.item;
    const isNote = r.kind === 'note';
    const act = leaving
      ? ''
      : isNote
      ? `<button type="button" class="m-act" data-m-bento-act="note" data-id="${it.id}">확인</button>`
      : `<button type="button" class="m-act m-act-done" data-m-bento-act="complete" data-id="${it.id}">완료</button>`;
    return `<div class="m-focus-row m-focus-row-compact${leaving ? ' is-leaving' : ''}" data-m-focus-row="${it.id}">
      <button type="button" class="m-focus-main" data-m-bento-act="edit" data-id="${it.id}" title="속성 편집">
        <span class="m-focus-title"><i class="m-focus-dot" aria-hidden="true"></i>${esc(it.title)}</span>
        <span class="m-focus-meta"><span class="m-cat">${esc(r.badge)}</span>${r.when ? `<span class="m-focus-when">${esc(r.when)}</span>` : ''}</span>
      </button>
      <span class="m-focus-acts">${leaving ? '<span class="m-leaving-mark" aria-hidden="true">✓</span>' : act}</span>
    </div>`;
  }

  /* ---- 모바일 통합 알림 카드 — 상단 알림함과 같은 모델·규칙(선택지 최대 3개 · 나중에 답하기 하나로 통합) ---- */
  function mNotifCard(entry) {
    const qid = entry.id;
    const choices = (entry.choices || []).slice(0, 3);
    const primary = entry.primary || { isToday: false, choices: choices };
    const open = mSnoozeOpen.has(qid);
    const customOpen = mCustomOpen === qid;
    const btns = choices
      .map((c, i) => {
        if (i === 0 && primary.isToday) {
          return `<button type="button" class="m-act m-act-primary" data-m-nq-act="confirm" data-qid="${esc(qid)}" data-m-choice="${esc(c)}">오늘로 확정</button>`;
        }
        return `<button type="button" class="m-act${i === 0 ? ' m-act-primary' : ''}" data-m-nq-act="answer" data-qid="${esc(qid)}" data-m-choice="${esc(c)}">${esc(c)}</button>`;
      })
      .join('');
    return `<div class="m-notif-card" data-m-nq-id="${esc(qid)}">
      <div class="m-notif-task">${esc(entry.itemTitle || '알림')}</div>
      <p class="m-notif-q">${esc(entry.text || '')}</p>
      ${choices.length ? `<div class="m-notif-choices">${btns}</div>` : ''}
      ${choices.length === 0 ? `<form class="m-notif-free" data-m-nq-free="${esc(qid)}"><input type="text" data-m-nq-free-input placeholder="답변을 입력하세요" aria-label="직접 답변" /><button type="submit" class="m-act m-act-primary">답변</button></form>` : ''}
      <button type="button" class="m-act m-act-ghost m-notif-snooze-btn" data-m-nq-act="snooze-toggle" data-qid="${esc(qid)}" aria-expanded="${open ? 'true' : 'false'}">나중에 답하기</button>
      ${open ? `<div class="m-notif-snooze" role="group" aria-label="나중에 답하기">
        <button type="button" class="m-act m-act-ghost" data-m-nq-act="snooze" data-qid="${esc(qid)}" data-mode="1h">1시간 뒤</button>
        <button type="button" class="m-act m-act-ghost" data-m-nq-act="snooze" data-qid="${esc(qid)}" data-mode="3h">3시간 뒤</button>
        <button type="button" class="m-act m-act-ghost" data-m-nq-act="snooze" data-qid="${esc(qid)}" data-mode="tomorrow">내일 오전 9시</button>
        <button type="button" class="m-act m-act-ghost" data-m-nq-act="snooze-custom" data-qid="${esc(qid)}">직접 지정</button>
        ${customOpen ? `<div class="m-notif-custom"><input type="datetime-local" data-m-nq-custom-input="${esc(qid)}" aria-label="다시 알림 시각" /><button type="button" class="m-act m-act-primary" data-m-nq-act="snooze-custom-apply" data-qid="${esc(qid)}">이 시각에</button></div>` : ''}
      </div>` : ''}
    </div>`;
  }

  function bentoCardHtml(key, titleHtml, count, inner, extraCls, quickPlaceholder) {
    const quickBtn = quickPlaceholder
      ? `<button type="button" class="m-bento-quick-add" data-m-bento-quick-add="${key}" aria-expanded="${mQuickAdd && mQuickAdd.card === key ? 'true' : 'false'}" title="빠르게 추가">＋ 추가</button>`
      : '';
    const quickForm =
      quickPlaceholder && mQuickAdd && mQuickAdd.card === key
        ? `<form class="m-bento-quick-form" data-m-bento-quick-form="${key}" autocomplete="off">
            <input type="text" class="m-bento-quick-input" data-m-bento-quick-input="${key}" value="${esc(mQuickAdd.draft || '')}" placeholder="${esc(quickPlaceholder)}" aria-label="빠른 추가 입력" />
            <button type="submit" class="m-bento-quick-submit">추가</button>
            <button type="button" class="m-bento-quick-cancel" data-m-bento-quick-cancel="${key}" aria-label="취소">✕</button>
          </form>`
        : '';
    return `<article class="m-card m-bento-card ${extraCls || ''}" data-bento="${key}">
      <div class="m-card-head">
        <span class="m-bento-title">${titleHtml}</span>
        <span class="m-card-count">${count}</span>
        ${quickBtn}
        <button type="button" class="m-grip" data-bento-grip aria-label="길게 끌어 카드 순서 변경" title="드래그해서 순서 변경">⠿</button>
      </div>
      ${quickForm}
      ${inner}
    </article>`;
  }

  function todayPanel(bento, s) {
    const k = bento.kpi;
    const prevCompletion = mPrevCompletion == null ? 0 : mPrevCompletion;
    const kpis = `<div class="m-kpis" role="group" aria-label="오늘 요약">
      <button type="button" class="m-kpi m-kpi-today" data-m-kpi="today" title="목록의 할 일로 이동">
        <span class="m-kpi-label">오늘</span><b class="m-kpi-val">${k.today}</b><span class="m-kpi-ico" aria-hidden="true">▦</span>
      </button>
      <button type="button" class="m-kpi m-kpi-overdue" data-m-kpi="overdue" title="목록의 밀린 할 일로 이동">
        <span class="m-kpi-label">밀린</span><b class="m-kpi-val">${k.overdue}</b><span class="m-kpi-ico" aria-hidden="true">◷</span>
      </button>
      <button type="button" class="m-kpi m-kpi-projects" data-m-kpi="projects" title="목록의 프로젝트로 이동">
        <span class="m-kpi-label">프로젝트</span><b class="m-kpi-val">${k.projects}</b><span class="m-kpi-ico" aria-hidden="true">▣</span>
      </button>
      <button type="button" class="m-kpi m-kpi-completion" data-m-kpi="completion" title="오늘 완료율 — 목록의 할 일로 이동">
        <span class="m-kpi-label">완료</span><b class="m-kpi-val">${k.completionPct}%</b>
        <span class="m-kpi-ico m-kpi-ring" aria-hidden="true"><svg viewBox="0 0 40 40"><circle class="ring-bg" cx="20" cy="20" r="15"></circle><circle class="ring-fg" data-m-ring data-pct="${k.completionPct}" cx="20" cy="20" r="15" pathLength="100" style="stroke-dasharray:100;stroke-dashoffset:${100 - prevCompletion}"></circle></svg></span>
      </button>
    </div>`;

    // 지금 처리할 일 (밀린 일 → 오늘 할 일)
    const focusIds = new Set(bento.focus.map((r) => r.id));
    const focusRows = bento.focus.map((r) => mFocusRow(r, false));
    mLeaving.forEach((info, id) => {
      if (info.card !== 'focus' || focusIds.has(id)) return;
      const it = s.items[id];
      if (it) focusRows.push(mFocusRow({ item: it, kind: info.kind, badge: info.badge, when: info.when }, true));
    });
    const focusCard = bentoCardHtml(
      'focus',
      '<i class="m-bento-dot is-urgent" aria-hidden="true"></i>지금 처리할 일',
      bento.counts.focus,
      `<div class="m-focus-list">${focusRows.length ? focusRows.join('') : '<div class="m-empty">오늘 처리할 일이 없어요.</div>'}</div>`,
      '',
      M_QUICK_PLACEHOLDER.focus
    );

    // 확인 필요 — 상단 알림함과 같은 통합 모델(bento.questions) · 같은 규칙(선택지 최대 3개 · 나중에 답하기)
    const dueEntries = bento.questions.map((x) => ({
      id: x.id,
      question: x.question,
      text: x.text,
      itemTitle: x.itemTitle || x.linkedTitle,
      choices: x.choices,
      primary: x.primary,
      due: true,
    }));
    const aiInner = dueEntries.length ? dueEntries.map((e) => mNotifCard(e)).join('') : '<div class="m-empty">확인할 알림이 없어요</div>';
    const aiCard = bentoCardHtml('questions', '<i class="m-bento-spark" aria-hidden="true">✦</i>확인 필요', bento.counts.questions, aiInner, 'm-ai-card');

    // 프로젝트 진행률
    const projRows = bento.projects
      .map((p) => {
        const key = 'p:' + p.item.id;
        const prev = mPrevPct.has(key) ? mPrevPct.get(key) : 0;
        return `<button type="button" class="m-proj-row" data-m-bento-act="project" data-id="${p.item.id}" title="노드 캔버스에서 ‘${esc(p.item.title)}’ 프로젝트 보기">
          <span class="m-proj-top"><span class="m-proj-name">${esc(p.item.title)}</span><span class="m-proj-pct">${p.pct}%</span></span>
          <span class="m-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.pct}" aria-label="${esc(p.item.title)} 진행률 ${p.pct}%"><span class="m-progress-bar"><i data-m-bar="${key}" data-pct="${p.pct}" style="width:${prev}%"></i></span></span>
        </button>`;
      })
      .join('');
    const projectsCard = bentoCardHtml(
      'projects',
      '<i class="m-bento-ico" aria-hidden="true">▣</i>프로젝트 진행률',
      bento.counts.projects,
      projRows || '<div class="m-empty">진행 중인 프로젝트가 없어요.</div>',
      '',
      M_QUICK_PLACEHOLDER.projects
    );

    // 다가오는 일정 · 장보기 · 메모
    const upBase = [].concat(bento.upcoming, bento.shopping, bento.notes);
    const upIds = new Set(upBase.map((r) => r.id));
    const upRows = upBase.map((r) => mUpcomingRow(r, false));
    mLeaving.forEach((info, id) => {
      if (info.card !== 'upcoming' || upIds.has(id)) return;
      const it = s.items[id];
      if (it) upRows.push(mUpcomingRow({ item: it, kind: info.kind, badge: info.badge, when: info.when }, true));
    });
    const upcomingCard = bentoCardHtml(
      'upcoming',
      '<i class="m-bento-ico" aria-hidden="true">▦</i>다가오는 일정 · 장보기',
      bento.counts.upcoming,
      `<div class="m-focus-list">${upRows.length ? upRows.join('') : '<div class="m-empty">다가오는 일정이나 장보기 항목이 없어요.</div>'}</div>`,
      '',
      M_QUICK_PLACEHOLDER.upcoming
    );

    const htmlByKey = { focus: focusCard, questions: aiCard, projects: projectsCard, upcoming: upcomingCard };
    const cardsHtml = mBentoOrder.map((key) => htmlByKey[key] || '').join('');
    return { kpis, cardsHtml };
  }

  /* ----------------------------- render ----------------------------- */

  function render() {
    if (mBentoDrag && mBentoDrag.isDragging()) return; // 카드 드래그 중에는 재렌더 보류
    const s = store.getState();
    const today = store.today();
    const scrollEl = frame.querySelector('.m-scroll');
    const scrollTop = scrollEl ? scrollEl.scrollTop : 0;

    const openCount = store.openQuestionCount();

    // 목록 탭: PC 좌측 '내 목록'과 같은 단일 모델(3블록, 완료 제자리 유지)을 그대로 쓴다.
    const model = buildLeftListModel(s, today);
    const summary = getSummaryCounts(s, today);
    const bento = buildBentoModel(s, today, store.now());
    const syncInfo = syncLabel();
    const sumCls = (key) => (activeSummary === key ? 'active' : '');
    const sumPressed = (key) => (activeSummary === key ? 'true' : 'false');

    const tasksHtml = model.tasks.length
      ? model.tasks.map((i) => row(i)).join('')
      : '<div class="m-empty">할 일이 없어요.</div>';

    const projectsHtml = model.projects.length
      ? model.projects.map(projectCard).join('')
      : '<div class="m-card"><div class="m-card-head">프로젝트</div><div class="m-empty">프로젝트가 없어요.</div></div>';

    const notesHtml = model.notes.length
      ? `<div class="m-card" id="m-sec-notes">
          <div class="m-card-head">${esc(LEFT_LIST_BLOCKS.notes)} <span class="m-card-count">${model.notes.length}개</span></div>
          ${model.notes.map((i) => row(i)).join('')}
        </div>`
      : '';

    const tp = todayPanel(bento, s);
    const panelCls = (k) => 'm-panel m-panel-' + k + (activeTab === k ? ' active' : '') + (activeTab === k && tabJustSwitched ? ' is-entering' : '');
    const tabCls = (k) => (activeTab === k ? 'active' : '');
    tabJustSwitched = false;

    frame.innerHTML = `
      <div class="m-head">
        <span class="m-title">PPLAN</span>
        <span class="m-head-ver">피플랜</span>
        <div class="m-head-right">
          <button type="button" class="m-bell" data-m-open="sync" aria-label="동기화" title="동기화: ${esc(syncInfo.label)}">⇅<span class="sync-dot ${syncInfo.status}" aria-hidden="true"></span></button>
          <button type="button" class="m-bell" data-m-open="questions" aria-label="알림" title="알림 ${openCount}개">🔔${openCount ? `<span class="m-bell-badge">${openCount}</span>` : ''}</button>
          <button type="button" class="m-bell" data-m-open="search" aria-label="통합 검색" title="통합 검색">⌕</button>
          ${
            store.getState().settings.mobilePreview
              ? '<button type="button" class="m-bell m-desk-btn" data-m-open="desktop" aria-label="PC 보기로 전환" title="PC 보기로 전환">PC</button>'
              : ''
          }
        </div>
      </div>
      <div class="m-scroll">
        <form class="m-nlp" id="m-nlp-form" autocomplete="off">
          <span class="m-nlp-plus" aria-hidden="true">＋</span>
          <input id="m-nlp-input" type="text" placeholder="할 일 추가…  예: 쌀 샀어 / 담주에 홈택스 확인해야" aria-label="자연어 입력" />
          <button type="submit" aria-label="입력" title="입력 (Enter)">↵</button>
        </form>

        <section class="${panelCls('today')}" data-m-panel="today" aria-label="오늘 보기">
          ${tp.kpis}
          <div class="m-bento" data-m-bento>${tp.cardsHtml}</div>
        </section>

        <section class="${panelCls('list')}" data-m-panel="list" aria-label="목록">
          <div class="m-summary" role="group" aria-label="요약">
            <button type="button" data-m-summary="today" class="${sumCls('today')}" aria-pressed="${sumPressed('today')}" title="오늘 할 일로 이동">오늘 <b>${summary.today}</b></button>
            <button type="button" data-m-summary="dueSoon" class="${sumCls('dueSoon')}" aria-pressed="${sumPressed('dueSoon')}" title="마감 임박 항목으로 이동">마감 <b>${summary.dueSoon}</b></button>
            <button type="button" data-m-summary="projects" class="${sumCls('projects')}" aria-pressed="${sumPressed('projects')}" title="프로젝트로 이동">프로젝트 <b>${summary.projects}</b></button>
          </div>
          <div class="m-card" id="m-sec-today">
            <div class="m-card-head">${esc(LEFT_LIST_BLOCKS.tasks)} <span class="m-card-count">${model.tasks.length}개</span></div>
            ${tasksHtml}
          </div>
          <div id="m-sec-projects">${projectsHtml}</div>
          ${notesHtml}
        </section>
      </div>
      <nav class="m-tabs" aria-label="모바일 탭">
        <button type="button" data-m-tab="today" class="${tabCls('today')}"><b>▦</b>오늘</button>
        <button type="button" data-m-tab="list" class="${tabCls('list')}"><b>☰</b>목록</button>
        <button type="button" data-m-tab="canvas" class="${tabCls('canvas')}"><b>▣</b>캔버스</button>
      </nav>`;

    const sc = frame.querySelector('.m-scroll');
    if (sc) {
      sc.scrollTop = scrollTop;
      if (typeof sc.addEventListener === 'function') {
        sc.addEventListener(
          'scroll',
          () => {
            if (sc.scrollTop == null || activeTab !== 'list') return;
            let current = activeSummary;
            for (let i = 0; i < sc.children.length; i += 1) {
              const sec = sc.children[i];
              const sid = sec && sec.id ? sec.id : '';
              if (!SECTION_TO_SUMMARY[sid]) continue;
              const top = typeof sec.offsetTop === 'number' ? sec.offsetTop : 0;
              if (top <= sc.scrollTop + 80) current = SECTION_TO_SUMMARY[sid];
            }
            if (current !== activeSummary) {
              activeSummary = current;
              updateSummaryActive();
            }
          },
          { passive: true }
        );
      }
    }

    // 벤토 카드 드래그 재배치 (터치 포함) + localStorage 저장
    const mBentoEl = frame.querySelector('.m-bento');
    if (mBentoDrag && mBentoDrag.destroy) mBentoDrag.destroy();
    mBentoDrag = attachBentoDrag(mBentoEl, {
      onReorder: (order) => {
        mBentoOrder = order;
        writeBentoOrder(mStorage, order);
        if (ui && ui.toast) ui.toast('카드 순서를 저장했어요.', '', { duration: 1600 });
      },
    });
    if (mQuickAdd && frame.querySelector) {
      const qinp = frame.querySelector('[data-m-bento-quick-input]');
      if (qinp && qinp.focus) {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { qinp.focus(); if (qinp.select) qinp.select(); });
        else qinp.focus();
      }
    }

    // 진행률 바 · 완료율 링 전환 모션
    const animate = () => {
      const bars = frame.querySelectorAll ? frame.querySelectorAll('.m-panel-today [data-m-bar]') : [];
      for (let i = 0; i < bars.length; i += 1) {
        const b = bars[i];
        const pct = Number(b.dataset.pct || 0);
        b.style.width = pct + '%';
        mPrevPct.set(b.dataset.mBar, pct);
      }
      const ring = frame.querySelector ? frame.querySelector('.m-panel-today [data-m-ring]') : null;
      if (ring && ring.dataset) {
        const pct = Number(ring.dataset.pct || 0);
        ring.style.strokeDashoffset = String(100 - pct);
        mPrevCompletion = pct;
      }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(animate);
    else animate();
  }

  /* ----------------------------- 액션 (원클릭) ----------------------------- */

  function markLeaving(id, info) {
    if (mLeaving.has(id)) clearTimeout(mLeaving.get(id).timer);
    const timer = setTimeout(() => {
      mLeaving.delete(id);
      render();
    }, 460);
    mLeaving.set(id, Object.assign({ timer }, info));
  }

  function undoToast(message) {
    if (ui && ui.toast) {
      ui.toast(message, 'success', {
        actionLabel: '되돌리기',
        onAction: () => {
          store.undo();
          if (ui && ui.toast) ui.toast('방금 변경을 되돌렸어요.');
        },
      });
    }
  }

  function completeFromBento(id) {
    const it = store.getState().items[id];
    if (!it) return;
    if (it.status === 'done') {
      store.toggleDone(id);
      undoToast(`‘${it.title}’ 완료를 해제했어요.`);
      return;
    }
    const pr = getProgress(store.getState(), id);
    if (pr && pr.hasChildren && pr.total > pr.done) return; // 프로젝트는 목록/캔버스에서 확인 후 완료
    const due = effectiveDueAt(it);
    const inFocus = !!due && due <= store.today();
    if (!inFocus) {
      if (it.type === 'task' && it.category === 'shopping') markLeaving(id, { card: 'upcoming', kind: 'shopping', badge: '장보기', when: '완료 ✓' });
      else markLeaving(id, { card: 'upcoming', kind: 'upcoming', badge: CATEGORY_LABEL[it.category] || '일정', when: '완료 ✓' });
    }
    store.toggleDone(id);
    undoToast(`‘${it.title}’ 완료했어요.`);
  }

  function postponeFromBento(id) {
    const it = store.getState().items[id];
    if (!it) return;
    markLeaving(id, { card: 'focus', kind: 'today', badge: CATEGORY_LABEL[it.category] || '일정', when: '내일로 →' });
    store.updateItem(id, bentoPostponePatch(it, store.today()), { label: '내일로 미루기' });
    undoToast(`‘${it.title}’ 내일로 미뤘어요.`);
  }

  function bringTodayFromBento(id) {
    const it = store.getState().items[id];
    if (!it) return;
    store.updateItem(id, bentoTodayPatch(it, store.today()), { label: '오늘로 당기기' });
    undoToast(`‘${it.title}’ 오늘로 당겼어요.`);
  }

  function answerFromBento(qid, choice) {
    if (choice == null) {
      const res = store.confirmQuestionToday(qid);
      if (res && res.ok) undoToast(`확정: “${res.answer}”`);
      return;
    }
    store.answerQuestion(qid, choice);
    undoToast(`답변 저장: “${choice}”`);
  }

  function snoozeFromBento(qid) {
    store.snoozeQuestion(qid, 'tomorrow');
    undoToast('질문을 보류했어요 — 내일 오전 9시에 다시 확인해요.');
  }

  function scrollToList(selector) {
    setActiveTab('list');
    const sc = frame.querySelector('.m-scroll');
    const target = selector ? frame.querySelector(selector) : null;
    if (sc && sc.scrollTop != null) sc.scrollTop = 0;
    if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ----------------------------- 이벤트 ----------------------------- */

  frame.addEventListener('click', (e) => {
    if (!e.target || !e.target.closest) return;
    const mQuickBtn = e.target.closest('[data-m-bento-quick-add]');
    if (mQuickBtn) {
      const key = mQuickBtn.dataset.mBentoQuickAdd;
      mQuickAdd = mQuickAdd && mQuickAdd.card === key ? null : { card: key, draft: '' };
      render();
      if (!mQuickAdd) {
        const btn = frame.querySelector(`[data-m-bento-quick-add="${key}"]`);
        if (btn && btn.focus) btn.focus();
      }
      return;
    }
    const mQuickCancel = e.target.closest('[data-m-bento-quick-cancel]');
    if (mQuickCancel) {
      const key = mQuickCancel.dataset.mBentoQuickCancel;
      mQuickAdd = null;
      render();
      const btn = frame.querySelector(`[data-m-bento-quick-add="${key}"]`);
      if (btn && btn.focus) btn.focus();
      return;
    }
    const check = e.target.closest('[data-m-check]');
    if (check) {
      store.toggleDone(check.dataset.mCheck);
      return;
    }
    const edit = e.target.closest('[data-m-edit]');
    if (edit) {
      if (ui && ui.openInlineEditor) ui.openInlineEditor(edit.dataset.mEdit, 'mobile');
      return;
    }
    // 통합 알림함 액션(오늘 보기 확인 필요 카드)
    const nq = e.target.closest('[data-m-nq-act]');
    if (nq) {
      const kind = nq.dataset.mNqAct;
      const qid = nq.dataset.qid;
      if (kind === 'snooze-toggle') {
        if (mSnoozeOpen.has(qid)) mSnoozeOpen.delete(qid);
        else mSnoozeOpen.add(qid);
        if (mCustomOpen === qid) mCustomOpen = null;
        render();
        return;
      }
      if (kind === 'snooze-custom') {
        mCustomOpen = qid;
        render();
        return;
      }
      if (kind === 'snooze-custom-apply') {
        const inp = frame.querySelector(`[data-m-nq-custom-input="${qid}"]`);
        const until = inp && inp.value ? new Date(inp.value) : null;
        if (!until || isNaN(until.getTime())) {
          if (ui && ui.toast) ui.toast('다시 알릴 날짜와 시각을 선택해 주세요.', 'warn');
          return;
        }
        mSnoozeOpen.delete(qid);
        mCustomOpen = null;
        store.snoozeQuestion(qid, 'custom', until.toISOString());
        undoToast('나중에 다시 알려드릴게요.');
        render();
        return;
      }
      if (kind === 'snooze') {
        const mode = nq.dataset.mode;
        mSnoozeOpen.delete(qid);
        mCustomOpen = null;
        store.snoozeQuestion(qid, mode);
        const label = { '1h': '1시간 뒤', '3h': '3시간 뒤', tomorrow: '내일 오전 9시' }[mode] || '';
        undoToast(`나중에 다시 알려드릴게요 — ${label}`);
        render();
        return;
      }
      if (kind === 'answer' || kind === 'confirm') {
        const choice = kind === 'confirm' ? null : nq.dataset.mChoice;
        const res = choice == null ? store.confirmQuestionToday(qid) : (store.answerQuestion(qid, choice), { ok: true });
        mSnoozeOpen.delete(qid);
        if (mCustomOpen === qid) mCustomOpen = null;
        if (res && res.ok === false) {
          if (ui && ui.toast) ui.toast(res.reason || '반영하지 못했어요.', 'warn');
        } else undoToast('답변을 반영했어요.');
        render();
        return;
      }
    }
    // 벤토 원클릭 액션
    const bAct = e.target.closest('[data-m-bento-act]');
    if (bAct) {
      if (bAct.classList) {
        bAct.classList.add('is-pop');
        setTimeout(() => bAct.classList.remove('is-pop'), 420);
      }
      const kind = bAct.dataset.mBentoAct;
      const id = bAct.dataset.id;
      if (kind === 'complete') completeFromBento(id);
      else if (kind === 'postpone') postponeFromBento(id);
      else if (kind === 'today') bringTodayFromBento(id);
      else if (kind === 'edit' || kind === 'note') ui && ui.openInlineEditor && ui.openInlineEditor(id, 'mobile');
      else if (kind === 'project') ui && ui.openCanvasItem && ui.openCanvasItem(id);
      else if (kind === 'q-confirm') answerFromBento(bAct.dataset.qid, null);
      else if (kind === 'q-answer') answerFromBento(bAct.dataset.qid, bAct.dataset.choice || null);
      else if (kind === 'q-snooze') snoozeFromBento(bAct.dataset.qid);
      return;
    }
    // 벤토 KPI → 목록 탭의 해당 블록으로 이동
    const kpi = e.target.closest('[data-m-kpi]');
    if (kpi) {
      const kk = kpi.dataset.mKpi;
      activeSummary = kk === 'projects' ? 'projects' : 'today';
      if (kk === 'overdue') {
        setActiveTab('list');
        const firstBadge = frame.querySelector('#m-sec-today .m-chip.overdue');
        if (firstBadge && firstBadge.scrollIntoView) firstBadge.scrollIntoView({ behavior: 'smooth', block: 'center' });
        else scrollToList('#m-sec-today');
        return;
      }
      scrollToList(kk === 'projects' ? '#m-sec-projects' : '#m-sec-today');
      return;
    }
    const msum = e.target.closest('[data-m-summary]');
    if (msum) {
      const k = msum.dataset.mSummary;
      activeSummary = k;
      updateSummaryActive();
      let target = null;
      if (k === 'dueSoon') {
        target = frame.querySelector('#m-sec-today .m-chip.soon') || frame.querySelector('#m-sec-today .m-chip.overdue') || frame.querySelector('#m-sec-today');
      } else {
        target = frame.querySelector('#m-sec-' + (SUMMARY_TARGET[k] || k));
      }
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const choice = e.target.closest('[data-m-choice]');
    if (choice) {
      store.answerQuestion(choice.dataset.mQid, choice.dataset.mChoice);
      if (ui && ui.toast) ui.toast(`답변 저장: “${choice.dataset.mChoice}”`);
      return;
    }
    const snz = e.target.closest('[data-m-snooze]');
    if (snz) {
      store.snoozeQuestion(snz.dataset.mQid, snz.dataset.mSnooze);
      return;
    }
    const open = e.target.closest('[data-m-open]');
    if (open) {
      if (open.dataset.mOpen === 'search') ui && ui.openSearch && ui.openSearch();
      else if (open.dataset.mOpen === 'desktop') ui && ui.openDesktop && ui.openDesktop();
      else if (open.dataset.mOpen === 'sync') ui && ui.openSyncPopup && ui.openSyncPopup();
      else ui && ui.openQuestionPopup && ui.openQuestionPopup();
      return;
    }
    const tab = e.target.closest('[data-m-tab]');
    if (tab) {
      const t = tab.dataset.mTab;
      if (t === 'canvas') {
        setActiveTab('canvas');
        if (ui && ui.onMobileTab) ui.onMobileTab('canvas');
        return;
      }
      setActiveTab(t);
      if (ui && ui.onMobileTab) ui.onMobileTab(t);
    }
  });

  frame.addEventListener('submit', (e) => {
    if (e.target && e.target.dataset && e.target.dataset.mBentoQuickForm) {
      e.preventDefault();
      const key = e.target.dataset.mBentoQuickForm;
      const qinp = e.target.querySelector('[data-m-bento-quick-input]');
      const val = qinp ? qinp.value.trim() : '';
      if (!val) { if (qinp) qinp.focus(); return; }
      mQuickAdd = null;
      if (ui && ui.quickAdd) ui.quickAdd(key, val);
      render();
      return;
    }
    if (e.target && e.target.dataset && e.target.dataset.mNqFree) {
      e.preventDefault();
      const inp = e.target.querySelector('[data-m-nq-free-input]');
      const val = inp ? inp.value.trim() : '';
      if (!val) return;
      store.answerQuestion(e.target.dataset.mNqFree, val);
      undoToast('답변을 저장했어요.');
      render();
      return;
    }
    if (e.target && e.target.id === 'm-nlp-form') {
      e.preventDefault();
      const inp = frame.querySelector('#m-nlp-input');
      const val = inp ? inp.value.trim() : '';
      if (!val) return;
      if (ui && ui.submitNlp) ui.submitNlp(val);
      render();
    }
  });

  frame.addEventListener('input', (e) => {
    const inp = e.target && e.target.closest ? e.target.closest('[data-m-bento-quick-input]') : null;
    if (inp && mQuickAdd) mQuickAdd.draft = inp.value;
  });
  frame.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const form = e.target && e.target.closest ? e.target.closest('[data-m-bento-quick-form]') : null;
    if (!form) return;
    e.preventDefault();
    e.stopPropagation();
    const key = form.dataset.mBentoQuickForm;
    mQuickAdd = null;
    render();
    const btn = frame.querySelector(`[data-m-bento-quick-add="${key}"]`);
    if (btn && btn.focus) btn.focus();
  });

  return {
    render,
    setTab: (tab) => setActiveTab(tab),
    getTab: () => activeTab,
    _internal: { frame, getLeaving: () => Array.from(mLeaving.keys()), getOrder: () => mBentoOrder.slice(), getQuickAdd: () => (mQuickAdd ? Object.assign({}, mQuickAdd) : null) },
  };
}
