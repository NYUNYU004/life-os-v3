/*
 * PPLAN (피플랜) — 모바일 390px 전용 뷰 (Life OS v3.0 프로토타입 계승)
 *  - P0 요약 스트립(오늘/마감/프로젝트/보류·질문)과 행별 ✎ 속성 편집 버튼 포함
 *  - PC 캔버스를 축소하지 않는다. 모바일에서 필요한 것만 얇게 재배치:
 *    빠른 자연어 입력, AI 알림, 오늘 일정·할 일, 다가오는 마감, 프로젝트(하위 작업 직접 노출), 장보기, 메모
 */

import { getChildrenIds, getParentIds, getProgress, getSummaryCounts, diffDays, CATEGORY_LABEL } from './store.js';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function shortDate(d) {
  if (!d) return '';
  const p = d.split('-');
  return `${Number(p[1])}/${Number(p[2])}`;
}

function dueLabel(item, today) {
  if (item.dueAt) {
    const dd = diffDays(today, item.dueAt);
    if (dd < 0) return { text: `마감 ${shortDate(item.dueAt)} · 지남`, cls: 'overdue' };
    if (dd === 0) return { text: '오늘 마감', cls: 'today' };
    if (dd === 1) return { text: '내일 마감', cls: 'today' };
    return { text: `마감 ${shortDate(item.dueAt)}`, cls: '' };
  }
  if (item.scheduledAt) {
    if (item.scheduledAt === today) return { text: '오늘 예정', cls: 'sched' };
    return { text: `예정 ${shortDate(item.scheduledAt)}`, cls: 'sched' };
  }
  return null;
}

export function createMobileView({ store, root, ui }) {
  const frame = root.querySelector('#mobile-frame');

  function row(item, opts) {
    const o = opts || {};
    const s = store.getState();
    const today = store.today();
    const isEvent = item.type === 'event';
    const done = item.status === 'done';
    const dl = dueLabel(item, today);
    const cls = ['m-row', done ? 'done' : '', o.sub ? 'm-subrow' : ''].filter(Boolean).join(' ');
    return `<div class="${cls}" data-m-item="${item.id}">
      ${
        isEvent
          ? `<span class="m-check event" aria-hidden="true" style="border-radius:5px;border:1.5px solid var(--accent)"></span>`
          : `<button type="button" class="m-check${done ? ' on' : ''}" data-m-check="${item.id}" aria-label="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>`
      }
      <span class="m-title">${esc(item.title)}</span>
      ${item.important ? '<span class="m-tag">★</span>' : ''}
      ${dl ? `<span class="m-chip ${dl.cls}">${esc(dl.text)}</span>` : ''}
      <button type="button" class="m-edit" data-m-edit="${item.id}" aria-label="속성 편집" title="카테고리·상태·날짜 편집">✎</button>
    </div>`;
  }

  function render() {
    const s = store.getState();
    const today = store.today();
    const scrollTop = frame.querySelector('.m-scroll') ? frame.querySelector('.m-scroll').scrollTop : 0;

    const due = store.dueQuestions();
    const q = due[0] || null;
    const dueCount = due.length;
    const openCount = store.openQuestionCount();

    const items = Object.values(s.items);
    const eventsToday = items
      .filter((i) => i.type === 'event' && i.scheduledAt === today && i.status !== 'archived' && i.status !== 'cancelled')
      .sort((a, b) => a.title.localeCompare(b.title));
    const todayTasks = items
      .filter(
        (i) =>
          i.type === 'task' &&
          i.status !== 'done' &&
          i.status !== 'archived' &&
          i.status !== 'cancelled' &&
          (i.scheduledAt === today || i.dueAt === today) &&
          getParentIds(s, i.id).length === 0
      )
      .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0));
    const upcoming = items
      .filter((i) => i.type === 'task' && i.status === 'todo' && i.dueAt && i.dueAt > today && diffDays(today, i.dueAt) <= 7)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

    const projects = items
      .filter((i) => i.type === 'task' && getChildrenIds(s, i.id).length > 0 && i.status !== 'archived' && i.status !== 'cancelled')
      .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0));

    const shopping = items
      .filter((i) => i.category === 'shopping' && i.type === 'task' && i.status !== 'archived' && i.status !== 'cancelled')
      .sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0));

    const projectChildIds = new Set();
    for (const p of projects) for (const c of getChildrenIds(s, p.id)) projectChildIds.add(c);
    const otherTasks = items
      .filter(
        (i) =>
          i.type === 'task' &&
          i.status === 'todo' &&
          i.category !== 'shopping' &&
          getParentIds(s, i.id).length === 0 &&
          !projectChildIds.has(i.id) &&
          i.scheduledAt !== today &&
          i.dueAt !== today
      )
      .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0));

    const notes = items.filter((i) => i.type === 'note').slice(0, 5);
    const summary = getSummaryCounts(s, today);

    let aiCard = '';
    if (q) {
      aiCard = `<div class="m-card ai" id="m-sec-ai">
        <div class="m-card-head">✦ AI 알림 <span class="m-card-count">${dueCount > 1 ? `질문 1 / ${dueCount}` : '질문 1개'}</span></div>
        <div class="m-ai-q">${esc(q.text)}</div>
        ${q.hint ? `<p class="m-ai-hint">${esc(q.hint)}</p>` : ''}
        <div class="m-ai-choices">
          ${(q.choices || []).map((c) => `<button type="button" data-m-choice="${esc(c)}" data-m-qid="${q.id}">${esc(c)}</button>`).join('')}
        </div>
        <div class="m-ai-actions">
          <button type="button" data-m-snooze="1h" data-m-qid="${q.id}">1시간 뒤</button>
          <button type="button" data-m-snooze="tomorrow" data-m-qid="${q.id}">내일</button>
          <button type="button" data-m-snooze="archive" data-m-qid="${q.id}">보관</button>
        </div>
      </div>`;
    } else {
      aiCard = `<div class="m-card" id="m-sec-ai">
        <div class="m-card-head">🔔 AI 알림 <span class="m-card-count">${dueCount === 0 ? '지금 처리할 질문 없음' : ''}</span></div>
        <div class="m-empty">대기 중인 질문이 없어요. 새 질문은 상단 🔔 에서 확인할 수 있어요.</div>
      </div>`;
    }

    const projectHtml = projects.length
      ? projects
          .map((p) => {
            const prog = getProgress(s, p.id);
            const kids = getChildrenIds(s, p.id);
            return `<div class="m-card" data-m-project="${p.id}">
              <div class="m-card-head">▣ ${esc(p.title)} <span class="m-card-count">${prog && prog.total ? `${prog.done}/${prog.total} · ${prog.pct}%` : '집계 제외'}</span></div>
              <div class="m-progress"><div class="m-progress-bar"><i style="width:${prog && prog.pct != null ? prog.pct : 0}%"></i></div></div>
              ${kids.map((cid) => (s.items[cid] ? row(s.items[cid], { sub: true }) : '')).join('')}
            </div>`;
          })
          .join('')
      : '<div class="m-card"><div class="m-empty">프로젝트가 없어요.</div></div>';

    frame.innerHTML = `
      <div class="m-head">
        <span class="m-title">PPLAN</span>
        <span class="m-head-ver">피플랜</span>
        <div class="m-head-right">
          <button type="button" class="m-bell" data-m-open="questions" aria-label="AI 알림">🔔${openCount ? `<span class="m-bell-badge">${openCount}</span>` : ''}</button>
          <button type="button" class="m-bell" data-m-open="search" aria-label="통합 검색">⌕</button>
          ${
            store.getState().settings.mobilePreview
              ? '<button type="button" class="m-bell m-desk-btn" data-m-open="desktop" aria-label="PC 보기로 전환" title="PC 보기로 전환">PC</button>'
              : ''
          }
        </div>
      </div>
      <div class="m-scroll">
        <form class="m-nlp" id="m-nlp-form" autocomplete="off">
          <input id="m-nlp-input" type="text" placeholder="자연어로 적기 — 예: 쌀 샀어 / 담주에 홈택스 확인해야" aria-label="자연어 입력" />
          <button type="submit">입력</button>
        </form>

        <!-- P0 요약 스트립: 빠른 입력 바로 아래, 첫 화면에서 핵심 4가지 즉시 노출 -->
        <div class="m-summary" role="group" aria-label="요약">
          <button type="button" data-m-summary="today" title="오늘 일정·할 일로 이동">오늘 <b>${summary.today}</b></button>
          <button type="button" data-m-summary="dueSoon" title="다가오는 마감으로 이동">마감 <b>${summary.dueSoon}</b></button>
          <button type="button" data-m-summary="projects" title="프로젝트로 이동">프로젝트 <b>${summary.projects}</b></button>
          <button type="button" data-m-summary="holdQuestions" title="선택(보류) 항목 + 대기·보류 질문">보류·질문 <b>${summary.holdQuestions}</b></button>
        </div>

        ${aiCard}

        <div class="m-card" id="m-sec-today">
          <div class="m-card-head">☀ 오늘 일정 · 할 일 <span class="m-card-count">${eventsToday.length + todayTasks.length}개</span></div>
          ${eventsToday.map((i) => row(i)).join('')}
          ${todayTasks.map((i) => row(i)).join('')}
          ${eventsToday.length + todayTasks.length === 0 ? '<div class="m-empty">오늘 일정이 없어요.</div>' : ''}
        </div>

        <div class="m-card" id="m-sec-upcoming">
          <div class="m-card-head">⏳ 다가오는 마감 <span class="m-card-count">7일 내 ${upcoming.length}개</span></div>
          ${upcoming.map((i) => row(i)).join('')}
          ${upcoming.length === 0 ? '<div class="m-empty">7일 내 마감이 없어요.</div>' : ''}
        </div>

        <div id="m-sec-projects">${projectHtml}</div>

        <div class="m-card" id="m-sec-shopping">
          <div class="m-card-head">🛒 장보기 <span class="m-card-count">${shopping.filter((i) => i.status !== 'done').length}개 남음</span></div>
          ${shopping.map((i) => row(i)).join('')}
          ${shopping.length === 0 ? '<div class="m-empty">장보기 목록이 비어 있어요.</div>' : ''}
        </div>

        <div class="m-card" id="m-sec-other">
          <div class="m-card-head">• 기타 할 일 <span class="m-card-count">${otherTasks.length}개</span></div>
          ${otherTasks.map((i) => row(i)).join('')}
          ${otherTasks.length === 0 ? '<div class="m-empty">남은 할 일이 없어요.</div>' : ''}
        </div>

        ${
          notes.length
            ? `<div class="m-card" id="m-sec-notes">
                <div class="m-card-head">✎ 최근 메모 <span class="m-card-count">${notes.length}개</span></div>
                ${notes.map((n) => `<div class="m-row"><span class="m-title">${esc(n.title)}</span></div>`).join('')}
              </div>`
            : ''
        }
      </div>
      <nav class="m-tabs" aria-label="모바일 탭">
        <button type="button" data-m-tab="today" class="active"><b>☀</b>오늘</button>
        <button type="button" data-m-tab="projects"><b>▣</b>프로젝트</button>
        <button type="button" data-m-tab="shopping"><b>🛒</b>장보기</button>
        <button type="button" data-m-tab="questions"><b>🔔</b>알림</button>
        <button type="button" data-m-tab="search"><b>⌕</b>검색</button>
      </nav>`;

    const sc = frame.querySelector('.m-scroll');
    if (sc) sc.scrollTop = scrollTop;
  }

  frame.addEventListener('click', (e) => {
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
    const msum = e.target.closest('[data-m-summary]');
    if (msum) {
      const k = msum.dataset.mSummary;
      if (k === 'holdQuestions') {
        if (ui && ui.openQuestionPopup) ui.openQuestionPopup();
        return;
      }
      const secMap = { today: 'today', dueSoon: 'upcoming', projects: 'projects' };
      const target = frame.querySelector('#m-sec-' + (secMap[k] || k));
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
      else ui && ui.openQuestionPopup && ui.openQuestionPopup();
      return;
    }
    const tab = e.target.closest('[data-m-tab]');
    if (tab) {
      frame.querySelectorAll('.m-tabs button').forEach((b) => b.classList.toggle('active', b === tab));
      const t = tab.dataset.mTab;
      if (t === 'questions') {
        ui && ui.openQuestionPopup && ui.openQuestionPopup();
        return;
      }
      if (t === 'search') {
        ui && ui.openSearch && ui.openSearch();
        return;
      }
      const target = frame.querySelector(t === 'today' ? '#m-sec-today' : t === 'projects' ? '#m-sec-projects' : '#m-sec-shopping');
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });

  frame.addEventListener('submit', (e) => {
    if (e.target && e.target.id === 'm-nlp-form') {
      e.preventDefault();
      const inp = frame.querySelector('#m-nlp-input');
      const val = inp ? inp.value.trim() : '';
      if (!val) return;
      if (ui && ui.submitNlp) ui.submitNlp(val);
      render();
    }
  });

  return { render };
}
