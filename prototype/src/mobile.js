/*
 * PPLAN (피플랜) — 모바일 390px 전용 뷰 (Life OS v3.0 프로토타입 계승)
 *  - P2 미니멀 첫 화면: 헤더(PPLAN · ⇅ · 🔔 · ⌕ · PC) → 둥근 빠른 입력 → 3개 요약 칩(오늘·마감·프로젝트)
 *    → 여유 있는 할 일 카드 → 하단 탭. 큰 보라색 AI 질문 카드는 첫 화면에서 제거하고 상단 🔔 시트에서 확인한다.
 *  - P2 v3: 목록을 PC 좌측 '내 목록'과 같은 3블록(1A · 2A · 3B)으로 통일한다.
 *    ① 할 일        (`#m-sec-today`, 일반 할 일 + 일정, 날짜 배지로만 강조 · 별도 마감 섹션 없음)
 *    ② 프로젝트     (`#m-sec-projects`, 하위 작업 직접 노출 + 진행률 바)
 *    ③ 메모 · 장보기 (`#m-sec-notes`, note + shopping, 0건이면 숨김)
 *    완료(2A): 항목을 제외하거나 재정렬하지 않고 제자리 취소선으로만 표시한다(장보기 포함).
 *  - PC 캔버스를 축소하지 않는다. 모바일에서 필요한 것만 얇게 재배치한다.
 */

import { getProgress, getSummaryCounts, buildLeftListModel, leftDateBadge, CATEGORY_LABEL, LEFT_LIST_BLOCKS } from './store.js';

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function createMobileView({ store, root, ui }) {
  const frame = root.querySelector('#mobile-frame');
  // P1: 모바일 요약 칩의 현재 선택/활성 블록 (render 사이에 유지)
  let activeSummary = 'today';
  // 별도 마감 섹션이 없어졌으므로 마감 칩도 할 일 블록(날짜 배지 강조)으로 이동한다.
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
    } else if (isEvent) {
      check = `<span class="m-check event" aria-hidden="true" style="border-radius:5px;border:1.5px solid var(--accent)"></span>`;
    } else {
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

  function render() {
    const s = store.getState();
    const today = store.today();
    const scrollTop = frame.querySelector('.m-scroll') ? frame.querySelector('.m-scroll').scrollTop : 0;

    const openCount = store.openQuestionCount();

    // PC 좌측 '내 목록'과 같은 단일 모델(3블록, 완료 제자리 유지, 상태 무관 정렬)을 그대로 쓴다.
    const model = buildLeftListModel(s, today);
    const summary = getSummaryCounts(s, today);
    const syncInfo = syncLabel();
    const sumCls = (key) => (activeSummary === key ? 'active' : '');
    const sumPressed = (key) => (activeSummary === key ? 'true' : 'false');

    // P2: 첫 화면의 큰 AI 질문 카드는 제거 — 상단 🔔 알림 시트에서 확인한다.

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

    frame.innerHTML = `
      <div class="m-head">
        <span class="m-title">PPLAN</span>
        <span class="m-head-ver">피플랜</span>
        <div class="m-head-right">
          <button type="button" class="m-bell" data-m-open="sync" aria-label="동기화" title="동기화: ${esc(syncInfo.label)}">⇅<span class="sync-dot ${syncInfo.status}" aria-hidden="true"></span></button>
          <button type="button" class="m-bell" data-m-open="questions" aria-label="AI 알림" title="AI 알림 ${openCount}개">🔔${openCount ? `<span class="m-bell-badge">${openCount}</span>` : ''}</button>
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

        <!-- P2 요약 스트립: 빠른 입력 바로 아래 3개 핵심 칩(오늘·마감·프로젝트) -->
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
      </div>
      <nav class="m-tabs" aria-label="모바일 탭">
        <button type="button" data-m-tab="today" class="active"><b>☀</b>오늘</button>
        <button type="button" data-m-tab="projects"><b>▣</b>프로젝트</button>
        <button type="button" data-m-tab="shopping"><b>🛒</b>장보기</button>
        <button type="button" data-m-tab="questions"><b>🔔</b>알림</button>
        <button type="button" data-m-tab="search"><b>⌕</b>검색</button>
      </nav>`;

    const sc = frame.querySelector('.m-scroll');
    if (sc) {
      sc.scrollTop = scrollTop;
      if (typeof sc.addEventListener === 'function') {
        sc.addEventListener(
          'scroll',
          () => {
            if (sc.scrollTop == null) return;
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
      activeSummary = k;
      updateSummaryActive();
      let target = null;
      if (k === 'dueSoon') {
        // 별도 섹션 없이 할 일 블록의 날짜 배지(soon/overdue)로만 강조하므로 첫 배지로 이동한다.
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
      if (t === 'today' || t === 'projects') {
        activeSummary = t;
      } else {
        activeSummary = '';
      }
      updateSummaryActive();
      const target = frame.querySelector(t === 'today' ? '#m-sec-today' : t === 'projects' ? '#m-sec-projects' : '#m-sec-notes');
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

  return { render, _internal: { frame } };
}
