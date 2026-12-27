/*
 * PPLAN (피플랜) — app wiring
 *  (Life OS v3.0 프로토타입의 리스트+캔버스 구조를 계승)
 *  상단바(자연어 입력·검색·AI 알림센터·설정) + 좌측 요약 스트립/고정 리스트 + 우측 무한 캔버스 + 모바일 390px 뷰
 *  + 항목 속성 인라인 편집 패널(리스트 행·캔버스 노드·모바일 공용)
 */

import {
  createStore,
  pcExecutionModel,
  pcFilterItems,
  computeBranchNodePosition,
  createIndexedDbAdapter,
  seedInitialState,
  seedPresetState,
  getChildrenIds,
  getParentIds,
  getProgress,
  filterItemsByRange,
  filterItemsBySummary,
  getSummaryCounts,
  SUMMARY_LABEL,
  LEFT_LIST_BLOCKS,
  leftDateBadge,
  buildLeftListModel,
  CATEGORY_LABEL,
  STATUS_LABEL,
  EDGE_TYPES,
  exportStateToJson,
  parseImportedJson,
  migrateLegacyDemoSeed,
  buildBentoModel,
  bentoPostponePatch,
  bentoTodayPatch,
  bentoQuestionPrimary,
  BENTO_CARD_LABEL,
  shortMonthDay,
} from './store.js';
import { attachBentoDrag, readBentoOrder, writeBentoOrder } from './bento.js';
import {
  createSyncController,
  createSupabaseBackend,
  loadSupabaseUmd,
  extractSyncCode,
  generateSyncCode,
  buildSyncLink,
} from './sync.js';
import { applyParsedInput, confirmPending, NLP_EXAMPLES } from './nlp.js';
import { createCanvasController } from './canvas.js';
import { createMobileView } from './mobile.js';

const $ = (sel) => document.querySelector(sel);
const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const adapter = createIndexedDbAdapter();
const store = createStore({ adapter, now: () => new Date() });

/* ----------------------------------------------------------------------------
   P1 실시간 동기화 컨트롤러 (선택형 — 동기화 코드가 있을 때만 연결, 없으면 no-op)
   -------------------------------------------------------------------------- */

function getSyncClientId() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      let v = sessionStorage.getItem('pplan-sync-client');
      if (!v) {
        v = 'c_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        sessionStorage.setItem('pplan-sync-client', v);
      }
      return v;
    }
  } catch (e) {
    /* sessionStorage 불가 시 */
  }
  return 'c_local_' + Math.floor(Math.random() * 1e9).toString(36);
}

const sync = createSyncController({
  store,
  backend: createSupabaseBackend(),
  clientId: getSyncClientId(),
  onChange: () => {
    renderSync();
  },
});

/* ----------------------------------------------------------------------------
   UI helpers: toast / confirm
   -------------------------------------------------------------------------- */

const toastContainer = $('#toast-container');

function toast(message, type, opts) {
  const o = opts || {};
  const el = document.createElement('div');
  el.className = 'toast' + (type ? ' ' + type : '');
  el.innerHTML = `<span class="toast-msg">${esc(message)}</span>`;
  if (o.actionLabel && typeof o.onAction === 'function') {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-action';
    b.textContent = o.actionLabel;
    b.addEventListener('click', () => {
      o.onAction();
      el.remove();
    });
    el.appendChild(b);
  }
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'toast-close';
  x.textContent = '✕';
  x.setAttribute('aria-label', '알림 닫기');
  x.addEventListener('click', () => el.remove());
  el.appendChild(x);
  toastContainer.appendChild(el);
  while (toastContainer.children.length > 4) toastContainer.firstElementChild.remove();
  const ms = o.duration || (o.actionLabel ? 9000 : 4500);
  setTimeout(() => el.remove(), ms);
  return el;
}

let confirmState = null;
const confirmModal = $('#confirm-modal');
const confirmTitle = $('#confirm-title');
const confirmMessage = $('#confirm-message');
const confirmExtra = $('#confirm-extra');
const confirmOk = $('#confirm-ok');
const confirmCancel = $('#confirm-cancel');

function openConfirm(opts) {
  confirmState = opts;
  confirmTitle.textContent = opts.title || '확인';
  confirmMessage.textContent = opts.message || '';
  confirmExtra.innerHTML = opts.extraHtml || '';
  confirmOk.textContent = opts.confirmLabel || '확인';
  confirmCancel.textContent = opts.cancelLabel || '취소';
  confirmOk.className = 'btn ' + (opts.danger ? 'btn-danger' : 'btn-primary');
  confirmOk.disabled = !!opts.okDisabled;
  confirmModal.hidden = false;
  if (opts.onMount) opts.onMount(confirmExtra, confirmOk);
  confirmOk.focus();
}
function closeConfirm() {
  confirmModal.hidden = true;
  confirmState = null;
}
function takeConfirm() {
  const s = confirmState;
  confirmState = null;
  confirmModal.hidden = true;
  return s;
}
confirmCancel.addEventListener('click', () => {
  const s = takeConfirm();
  if (s && s.onCancel) s.onCancel();
});
confirmOk.addEventListener('click', () => {
  if (!confirmState || confirmOk.disabled) return;
  const s = takeConfirm();
  if (s.onConfirm) s.onConfirm();
});
confirmModal.addEventListener('click', (e) => {
  if (e.target === confirmModal) {
    const s = takeConfirm();
    if (s && s.onCancel) s.onCancel();
  }
});

/* ----------------------------------------------------------------------------
   Canvas / mobile controllers
   -------------------------------------------------------------------------- */

function selectActiveProject(id) {
  const st=store.getState(); let cur=id; const seen=new Set();
  while(cur && !seen.has(cur)){ seen.add(cur); const p=getParentIds(st,cur)[0]; if(!p)break; cur=p; }
  const root=st.items[cur];
  const result=root&&getChildrenIds(st,root.id).length ? root.id : null;
  if(st.settings.pcActiveProject!==result) store.setSetting('pcActiveProject',result);
}
function requestToggle(id) {
  const st=store.getState(), item=st.items[id];
  if(!item||item.type==='note') return;
  const pr=getProgress(st,id);
  if(item.status!=='done' && pr.hasChildren && pr.total>pr.done){
    openConfirm({title:'하위 작업도 완료할까요?',message:`‘${item.title}’의 남은 하위 작업 ${pr.total-pr.done}개도 함께 완료됩니다.`,confirmLabel:'모두 완료',onConfirm:()=>store.toggleDone(id)});
  }else store.toggleDone(id);
}
const uiBridge = {
  toast,
  confirm: openConfirm,
  openInlineEditor: (itemId, source, nodeId) => openInlineEditor(itemId, source, nodeId),
  toggleDone: requestToggle,
  selectItem: selectActiveProject,
};

const canvas = createCanvasController({ store, root: $('#canvas-area'), ui: uiBridge });

const mobile = createMobileView({
  store,
  root: $('#mobile-view'),
  ui: {
    toast,
    submitNlp: (text) => handleNlpText(text),
    openSearch: () => openSearch(''),
    openInlineEditor: (itemId) => openInlineEditor(itemId, 'mobile'),
    getSyncStatus: () => sync.getStatus(),
    openSyncPopup: () => openSyncPopup(),
    openQuestionPopup: () => {
      ensureMobileMode();
      openQuestionPopup();
    },
    openDesktop: () => {
      store.setSetting('mobilePreview', false);
      toast('PC 보기로 전환했습니다.');
    },
    // P4 모바일 홈 벤토 — 하단 탭(오늘/목록/캔버스) 전환과 프로젝트 이동
    onMobileTab: (tab) => setMobileTab(tab),
    openCanvasItem: (itemId) => openMobileCanvasItem(itemId),
  },
});

function setMobileTab(tab) {
  const t = tab === 'canvas' ? 'canvas' : tab === 'list' ? 'list' : 'today';
  const isMobile = document.body.classList.contains('mobile-mode');
  const on = t === 'canvas' && isMobile;
  document.body.classList.toggle('m-canvas', on);
  if (isMobile) {
    applyLayout();
    if (on) {
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.render());
      else canvas.render();
    }
  }
}

function openMobileCanvasItem(itemId) {
  setMobileTab('canvas');
  const st = store.getState();
  const node = Object.values(st.canvas.nodes).find((n) => n.itemId === itemId);
  const go = () => {
    if (node) {
      canvas.selectAndFocusNode(node.id);
      canvas.render();
    } else {
      placeItemOnCanvas(itemId);
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
  else go();
}

/* ----------------------------------------------------------------------------
   Topbar: NLP input
   -------------------------------------------------------------------------- */

const nlpForm = $('#nlp-form');
const nlpInput = $('#nlp-input');

function handleNlpText(text) {
  const t = String(text || '').trim();
  if (!t) return;
  const pastBefore = store.historyLabels().past.length;
  const res = applyParsedInput(store, t, new Date());
  const pastAfter = store.historyLabels().past.length;
  const didMutate = pastAfter > pastBefore;
  nlpInput.value = '';
  if (res.pendingConfirm.length) {
    toast(`확인 필요: ${res.summary || '입력을 확인해 주세요'}`, 'warn');
    pendingQueue = res.pendingConfirm.slice();
    showNextPending();
  } else if (res.summary) {
    toast(res.summary, res.actions.every((a) => a.ok) ? 'success' : 'warn', {
      actionLabel: didMutate && store.canUndo() ? '실행 취소' : null,
      onAction: () => {
        store.undo();
        toast('방금 입력을 되돌렸어요.');
      },
    });
  } else {
    toast('입력을 이해하지 못했어요. 예시는 입력창 옆 ? 버튼에서 볼 수 있어요.', 'warn');
  }
}

nlpForm.addEventListener('submit', (e) => {
  e.preventDefault();
  handleNlpText(nlpInput.value);
});

/* pending confirm queue ----------------------------------------------------- */

let pendingQueue = [];

function showNextPending() {
  if (!pendingQueue.length) return;
  const p = pendingQueue[0];
  const intent = p.intent;
  let selectedId = p.candidates && p.candidates.length ? p.candidates[0].id : null;

  const candHtml = (list) =>
    `<div class="confirm-candidates">` +
    list
      .map(
        (c, i) =>
          `<button type="button" class="confirm-candidate${i === 0 ? ' active' : ''}" data-cand="${c.id}">${esc(c.title)}<span class="cc-meta">${esc(
            STATUS_LABEL[c.status] || c.status
          )}</span></button>`
      )
      .join('') +
    `</div>`;

  if (p.type === 'add') {
    openConfirm({
      title: intent.confirmReason === 'duplicate' ? '이미 비슷한 항목이 있어요' : '이 항목을 추가할까요?',
      message:
        `‘${intent.title}’` +
        (intent.scheduledAt ? ` (실행 예정 ${intent.scheduledAt})` : intent.dueAt ? ` (마감 ${intent.dueAt})` : '') +
        `\n` +
        (intent.confirmReason === 'duplicate'
          ? `비슷한 기존 항목: ${intent.similar.map((x) => `‘${x.title}’`).join(', ')}\n중복일 수 있어 자동으로 저장하지 않았습니다.`
          : '제목이 너무 짧거나 모호해 자동으로 저장하지 않았습니다.'),
      confirmLabel: '추가',
      onConfirm: () => {
        const r = confirmPending(store, p, { accept: true });
        pendingQueue.shift();
        toast(r.ok ? `‘${r.item.title}’ 추가됨` : '추가하지 못했어요', r.ok ? 'success' : 'warn', {
          actionLabel: r.ok ? '실행 취소' : null,
          onAction: () => store.undo(),
        });
        showNextPending();
      },
      onCancel: () => {
        pendingQueue.shift();
        toast('추가를 취소했어요.');
        showNextPending();
      },
    });
    return;
  }

  const isDelete = p.type === 'delete';
  openConfirm({
    title: isDelete ? '삭제할까요?' : p.type === 'complete' ? '어떤 항목을 완료할까요?' : '어떤 항목의 일정을 바꿀까요?',
    message: isDelete
      ? `‘${intent.target}’에 해당하는 항목을 데이터에서 삭제합니다. 연결선·캔버스 노드도 함께 사라지며, 목록에서도 없어집니다.`
      : p.type === 'reschedule'
      ? `‘${intent.target}’ → ${intent.field === 'dueAt' ? '마감일' : intent.field === 'remindAt' ? '알림 시점' : '실행 예정일'} ${intent.scheduledAt} (${intent.field === 'dueAt' ? 'dueAt' : intent.field === 'remindAt' ? 'remindAt' : 'scheduledAt'} 만 변경, 나머지 날짜 필드는 유지)`
      : `‘${intent.target}’에 해당하는 항목이 여러 개예요.`,
    extraHtml: candHtml(p.candidates || []),
    confirmLabel: isDelete ? '삭제' : '적용',
    danger: isDelete,
    onMount: (extraEl) => {
      extraEl.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-cand]');
        if (!b) return;
        extraEl.querySelectorAll('.confirm-candidate').forEach((x) => x.classList.toggle('active', x === b));
        selectedId = b.dataset.cand;
      });
    },
    onConfirm: () => {
      const r = confirmPending(store, p, { accept: true, itemId: selectedId });
      pendingQueue.shift();
      toast(r.ok ? (isDelete ? '삭제했어요 (Ctrl+Z 로 되돌릴 수 있음)' : '반영했어요') : '반영하지 못했어요', r.ok ? 'success' : 'warn');
      showNextPending();
    },
    onCancel: () => {
      pendingQueue.shift();
      showNextPending();
    },
  });
}

/* NLP help modal ------------------------------------------------------------ */

const nlpHelpModal = $('#nlp-help-modal');
$('#nlp-help-btn').addEventListener('click', () => {
  const wrap = $('#nlp-examples');
  wrap.innerHTML = NLP_EXAMPLES.map((ex) => `<button type="button" class="nlp-example" data-nlp-example="${esc(ex)}">${esc(ex)}</button>`).join('');
  nlpHelpModal.hidden = false;
});
nlpHelpModal.addEventListener('click', (e) => {
  if (e.target === nlpHelpModal) nlpHelpModal.hidden = true;
  const ex = e.target.closest('[data-nlp-example]');
  if (ex) {
    nlpHelpModal.hidden = true;
    nlpInput.value = ex.dataset.nlpExample;
    nlpInput.focus();
    toast('예시를 입력창에 넣었어요. Enter 로 실행하세요.');
  }
  const close = e.target.closest('[data-close-modal]');
  if (close) nlpHelpModal.hidden = true;
});

/* ----------------------------------------------------------------------------
   Search overlay
   -------------------------------------------------------------------------- */

const searchOverlay = $('#search-overlay');
const searchInput = $('#search-input');
const searchResults = $('#search-results');

function openSearch(prefill) {
  searchOverlay.hidden = false;
  searchInput.value = prefill || '';
  renderSearchResults(searchInput.value);
  setTimeout(() => searchInput.focus(), 20);
}
function closeSearch() {
  searchOverlay.hidden = true;
}
function renderSearchResults(q) {
  const query = String(q || '').trim();
  if (!query) {
    const st = store.getState();
    const recent = (st.rawCaptures || []).slice(0, 5);
    searchResults.innerHTML =
      `<div class="sr-hint">제목·메모·질문을 한 번에 검색합니다. ↑↓ 없이도 클릭/Enter 로 이동할 수 있어요.</div>` +
      (recent.length
        ? `<div class="sr-group-title">최근 자연어 입력(원문 보존)</div>` +
          recent.map((r, i) => `<div class="sr-item" data-sr-raw="${i}"><span class="sr-icon">✦</span><span class="sr-title">${esc(r.text)}</span></div>`).join('')
        : '');
    return;
  }
  const res = store.search(query);
  const tasks = res.items.filter((i) => i.type !== 'note');
  const notes = res.items.filter((i) => i.type === 'note');
  const qs = res.questions;
  let html = '';
  if (!tasks.length && !notes.length && !qs.length) {
    html = `<div class="sr-empty">‘${esc(query)}’ 검색 결과가 없어요.<br/>Enter 를 누르면 이 문장을 자연어 입력으로 처리해 볼 수 있어요.</div>`;
  } else {
    if (tasks.length)
      html += `<div class="sr-group-title">할 일 · 일정 (${tasks.length})</div>` + tasks.map(srItemHtml).join('');
    if (notes.length) html += `<div class="sr-group-title">메모 (${notes.length})</div>` + notes.map(srItemHtml).join('');
    if (qs.length)
      html +=
        `<div class="sr-group-title">AI 질문 (${qs.length})</div>` +
        qs
          .map(
            (qq) =>
              `<div class="sr-item" data-sr-q="${qq.id}"><span class="sr-icon">✦</span><span class="sr-title">${esc(qq.text)}</span><span class="sr-meta">${esc(
                qStatusLabel(qq)
              )}</span></div>`
          )
          .join('');
  }
  searchResults.innerHTML = html;
}
function srItemHtml(it) {
  const meta = [CATEGORY_LABEL[it.category], STATUS_LABEL[it.status], it.scheduledAt ? `예정 ${it.scheduledAt}` : '', it.dueAt ? `마감 ${it.dueAt}` : '']
    .filter(Boolean)
    .join(' · ');
  const icon = it.type === 'note' ? '✎' : it.type === 'event' ? '◷' : it.status === 'done' ? '✓' : '○';
  return `<div class="sr-item" data-sr-item="${it.id}"><span class="sr-icon">${icon}</span><span class="sr-title">${esc(it.title)}</span><span class="sr-meta">${esc(meta)}</span></div>`;
}
searchOverlay.addEventListener('click', (e) => {
  if (e.target === searchOverlay) closeSearch();
  if (e.target.closest('#search-close')) closeSearch();
  const raw = e.target.closest('[data-sr-raw]');
  if (raw) {
    const r = (store.getState().rawCaptures || [])[Number(raw.dataset.srRaw)];
    if (r) {
      closeSearch();
      nlpInput.value = r.text;
      nlpInput.focus();
    }
    return;
  }
  const qItem = e.target.closest('[data-sr-q]');
  if (qItem) {
    closeSearch();
    questionTab = 'box';
    openQuestionPopup();
    return;
  }
  const item = e.target.closest('[data-sr-item]');
  if (item) {
    focusItemOnItem(item.dataset.srItem);
    closeSearch();
  }
});
searchInput.addEventListener('input', () => renderSearchResults(searchInput.value));
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeSearch();
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    const first = searchResults.querySelector('[data-sr-item]');
    if (first) {
      focusItemOnItem(first.dataset.srItem);
      closeSearch();
    } else {
      const q = searchInput.value.trim();
      if (q) {
        closeSearch();
        nlpInput.value = q;
        handleNlpText(q);
      }
    }
  }
});

function focusItemOnItem(itemId) {
  const st = store.getState();
  if (!st.items[itemId]) return;
  if (document.body.classList.contains('mobile-mode')) {
    toast(`‘${st.items[itemId].title}’ — 모바일 뷰에서는 카드에서 확인하세요.`);
    closeSearch();
    return;
  }
  listState.selectedItemId = itemId;
  listState.renamingId = null;
  const node = Object.values(st.canvas.nodes).find((n) => n.itemId === itemId);
  if (node) {
    canvas.selectAndFocusNode(node.id);
  }
  renderLeft();
  const row = $(`#left-scroll .row[data-item-id="${itemId}"]`);
  if (row) row.scrollIntoView({ block: 'nearest' });
  toast(`‘${st.items[itemId].title}’ ${node ? '노드를 캔버스에서 선택했습니다' : '을 목록에서 선택했습니다'}`);
}

$('#search-open').addEventListener('click', () => openSearch(''));

/* ----------------------------------------------------------------------------
   Left list rendering
   -------------------------------------------------------------------------- */

const leftPanel = $('#left-panel');
const leftScroll = $('#left-scroll');
const leftResizer = $('#left-resizer');
const leftExpandBtn = $('#left-expand-btn');
const leftCollapseBtn = $('#left-collapse-btn');
const workspaceEl = document.querySelector('.workspace');

const listState = {
  collapsedSections: new Set(),
  collapsedParents: new Set(),
  renamingId: null,
  selectedItemId: null,
};

function rowHtml(item, opts) {
  const o = opts || {};
  const st = store.getState();
  const today = store.today();
  const kids = getChildrenIds(st, item.id);
  const isParent = kids.length > 0;
  const isNote = item.type === 'note';
  const isEvent = item.type === 'event';
  const done = item.status === 'done';
  const collapsed = isParent && listState.collapsedParents.has(item.id);
  const progress = isParent ? getProgress(st, item.id) : null;
  const di = leftDateBadge(item, today);
  const depthCls = o.depth === 1 ? ' row-sub' : o.depth === 2 ? ' row-sub2' : '';
  const cls = ['row', depthCls, done ? 'is-done' : '', item.status === 'optional' ? 'is-optional' : item.status === 'archived' ? 'is-archived' : '', listState.selectedItemId === item.id ? 'selected' : '']
    .filter(Boolean)
    .join(' ');

  let caret;
  if (isParent) {
    caret = `<button type="button" class="row-caret" data-row-caret="${item.id}" title="${collapsed ? '펼치기' : '접기'}" aria-label="하위 작업 ${collapsed ? '펼치기' : '접기'}">${collapsed ? '▸' : '▾'}</button>`;
  } else {
    caret = `<span class="row-caret-spacer"></span>`;
  }

  let check;
  if (isNote) check = `<span class="row-check" style="visibility:hidden" aria-hidden="true"></span>`;
  else if (isEvent) check = `<span class="row-check event" aria-hidden="true" title="일정"></span>`;
  else check = `<button type="button" class="row-check${done ? ' on' : ''}" data-row-check="${item.id}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>`;

  let title;
  if (listState.renamingId === item.id) {
    title = `<input class="row-rename-input" data-rename-input="${item.id}" type="text" value="${esc(item.title)}" aria-label="제목 수정" />`;
  } else {
    title = `<span class="row-title" data-row-title="${item.id}" title="${esc(item.title)}${o.parentTitle ? ' — ' + esc(o.parentTitle) : ''}">${esc(item.title)}</span>`;
  }

  const progressPill = progress && !o.hideProgress ? `<span class="row-progress" title="말단 작업 기준 진행률 ${progress.pct == null ? '집계 제외' : progress.pct + '%'}">${progress.total ? `${progress.done}/${progress.total}` : '제외'}</span>` : '';
  const star = `<button type="button" class="row-star${item.important ? ' on' : ''}" data-row-star="${item.id}" title="중요 ${item.important ? '해제' : '표시'}" aria-label="중요 표시">★</button>`;
  const date = di ? `<span class="row-date ${di.cls}" title="${esc(di.title)}">${esc(di.text)}</span>` : '';
  const editBtn = `<button type="button" class="row-edit" data-row-edit="${item.id}" title="속성 편집 (카테고리·상태·예정일·마감일·중요)" aria-label="속성 편집">✎</button>`;
  const openBtn = `<button type="button" class="row-canvas-btn" data-row-open="${item.id}" title="캔버스에 노드로 올리기">⤢</button>`;

  return `<div class="${cls}" data-item-id="${item.id}" data-status="${item.status}" draggable="true" role="listitem">${caret}${check}${title}${progressPill}${o.parentTitle ? `<span class="row-tag">${esc(o.parentTitle)}</span>` : ''}${star}${date}${editBtn}${openBtn}</div>`;
}

/**
 * P2 v2 좌측 '내 목록' 블록 (1A · 2A · 3B): 할 일 / 프로젝트 / 메모 · 장보기.
 * 0건 블록은 숨기고(빈 섹션으로 눈을 어지럽히지 않음), 블록 제목을 누르면 개별 접기한다.
 */
function blockHtml(key, rowsHtml, count, opts) {
  const o = opts || {};
  if (!count) return '';
  const collapsed = listState.collapsedSections.has(key);
  return `<section class="lblock lblock-${key}" data-list-block="${key}">
    <div class="lblock-head">
      <span class="lblock-title" data-sec-toggle="${key}"><span class="sec-caret">${collapsed ? '▸' : '▾'}</span>${esc(LEFT_LIST_BLOCKS[key])}</span>
      <span class="lblock-count">${count}</span>
    </div>
    ${collapsed ? '' : `<div class="lblock-body" role="list">${rowsHtml}</div>`}
  </section>`;
}

function projectHtml(proj) {
  const p = proj.item;
  const collapsed = listState.collapsedParents.has(p.id);
  const pr = proj.progress || { done: 0, total: 0, pct: null };
  const pct = pr.pct == null ? 0 : pr.pct;
  const label = pr.total > 0 ? `${pr.done}/${pr.total}${pr.pct != null ? ' · ' + pr.pct + '%' : ''}` : '집계 제외';
  let html = `<div class="proj-item${p.status === 'done' ? ' is-done' : ''}" data-proj-id="${p.id}">`;
  html += rowHtml(p, { hideProgress: true });
  html += `<div class="proj-progress">
    <span class="proj-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(p.title)} 진행률 ${pr.pct == null ? '집계 제외' : pct + '%'}"><span class="proj-bar-fill" style="width:${pct}%"></span></span>
    <span class="proj-pct" title="말단 작업 기준 진행률">${esc(label)}</span>
  </div>`;
  if (!collapsed && proj.children.length) {
    html += `<div class="proj-kids" role="group" aria-label="${esc(p.title)} 하위 작업">` + proj.children.map((c) => rowHtml(c.item, { depth: c.depth, hideProgress: c.depth > 1 })).join('') + `</div>`;
  }
  html += '</div>';
  return html;
}

function renderLeft() {
  const st = store.getState();
  const today = store.today();
  const all = Object.values(st.items);
  const filter = st.settings.activeFilter;

  // ---- 필터가 적용된 경우 ----
  if (filter) {
    let rows = [];
    let label = filter.label || '필터';
    const pcRows=pcFilterItems(st,today);
    if (pcRows!==null) rows=pcRows;
    else if (filter.kind === 'range') {
      rows = filterItemsByRange(st, filter.range);
    } else if (filter.kind === 'notes') {
      const terms = String(filter.terms || '').split(/\s+/).filter(Boolean);
      rows = all.filter((i) => i.type === 'note' && terms.every((t) => `${i.title} ${i.memo}`.toLowerCase().includes(t.toLowerCase())));
    } else if (filter.kind === 'search') {
      rows = store.search(filter.query).items;
    } else if (filter.kind === 'item') {
      rows = st.items[filter.itemId] ? [st.items[filter.itemId]] : [];
    } else if (filter.kind === 'summary') {
      rows = filterItemsBySummary(st, filter.summary, today);
    }
    const rowsHtml = rows
      .map((it) => {
        const parents = getParentIds(st, it.id);
        const ptitle = parents.length && st.items[parents[0]] ? st.items[parents[0]].title : null;
        return rowHtml(it, { parentTitle: ptitle });
      })
      .join('');
    leftScroll.innerHTML =
      `<div class="filter-banner"><span title="${esc(label)}">${esc(label)} · ${rows.length}개</span><button type="button" data-filter-clear="1" title="필터 해제 (Esc)" aria-label="필터 해제">✕</button></div>` +
      (rowsHtml || `<div class="sec-empty">조건에 맞는 항목이 없어요.</div>`) +
      `<section class="sec"><div class="sec-empty">필터 해제 시 전체 작업을 볼 수 있어요.</div></section>`;
    $('#left-count').textContent = `${rows.length}개`;
    return;
  }

  // ---- 일반 뷰 (P2 v2: 3블록 — ① 할 일 ② 프로젝트 ③ 메모 · 장보기) ----
  const isTime=(st.settings.pcListMode||'time')==='time';
  $('#list-time').setAttribute('aria-pressed', String(isTime));
  $('#list-project').setAttribute('aria-pressed', String(!isTime));
  if(isTime) {
    const m=pcExecutionModel(st,today);
    const section=(key,label,list)=>{
      const collapsed=listState.collapsedSections.has(key);
      return `<section class="lblock lblock-time"><button type="button" class="time-heading" data-sec-toggle="${key}" aria-expanded="${!collapsed}"><span class="time-chevron">${collapsed?'▸':'▾'}</span>${label}<span class="time-count">${list.length}</span></button>${collapsed?'':`<div role="list">${list.map(it=>rowHtml(it,{hideProgress:true})).join('')||'<p class="time-empty">없음</p>'}</div>`}</section>`;
    };
    leftScroll.innerHTML=section('pc-overdue','밀린 할 일',m.overdue)+section('pc-today','오늘 할 일',m.today.filter(i=>!m.overdue.some(o=>o.id===i.id)))+section('pc-upcoming','다가오는 할 일',m.upcoming)+section('pc-undated','미분류 · 날짜 미정',m.undated);
    $('#left-count').textContent=`${all.filter(i=>i.status!=='archived').length}항목`;
    return;
  }
  const model = buildLeftListModel(st, today);
  const tasksHtml = model.tasks.map((i) => rowHtml(i)).join('');
  const projectsHtml = model.projects.map((proj) => projectHtml(proj)).join('');
  const notesHtml = model.notes.map((i) => rowHtml(i)).join('');

  leftScroll.innerHTML =
    blockHtml('tasks', tasksHtml, model.tasks.length) +
    blockHtml('projects', projectsHtml, model.projects.length) +
    blockHtml('notes', notesHtml, model.notes.length) +
    (model.tasks.length + model.projects.length + model.notes.length === 0
      ? `<div class="sec-empty lblock-empty">표시할 항목이 없어요. 상단 입력창에 생각나는 대로 적어 보세요.</div>`
      : '');

  $('#left-count').textContent = `${all.length}항목`;
  if (listState.renamingId) {
    const inp = leftScroll.querySelector(`[data-rename-input="${listState.renamingId}"]`);
    if (inp) {
      inp.focus();
      inp.select();
    }
  }
}

/* left list events ---------------------------------------------------------- */
$('#list-time').addEventListener('click',()=>store.setSetting('pcListMode','time'));
$('#list-project').addEventListener('click',()=>store.setSetting('pcListMode','project'));
$('#scope-all').addEventListener('click',()=>{store.setSetting('activeFilter',null);canvas.fitView();});
$('#scope-today').addEventListener('click',()=>{store.setSetting('activeFilter',{kind:'summary',summary:'today',label:'오늘'});canvas.fitView();});
$('#scope-completed').addEventListener('click',()=>store.setSetting('pcShowDone',store.getState().settings.pcShowDone===false));


leftScroll.addEventListener('click', (e) => {
  const st = store.getState();
  const filterClear = e.target.closest('[data-filter-clear]');
  if (filterClear) {
    store.setSetting('activeFilter', null);
    return;
  }
  const secToggle = e.target.closest('[data-sec-toggle]');
  if (secToggle) {
    const k = secToggle.dataset.secToggle;
    if (listState.collapsedSections.has(k)) listState.collapsedSections.delete(k);
    else listState.collapsedSections.add(k);
    renderLeft();
    return;
  }
  const caret = e.target.closest('[data-row-caret]');
  if (caret) {
    const id = caret.dataset.rowCaret;
    if (listState.collapsedParents.has(id)) listState.collapsedParents.delete(id);
    else listState.collapsedParents.add(id);
    renderLeft();
    return;
  }
  const check = e.target.closest('[data-row-check]');
  if (check) {
    const id = check.dataset.rowCheck;
    listState.selectedItemId = id;
    requestToggle(id);
    return;
  }
  const title=e.target.closest('[data-row-title]');
  if(title && st.items[title.dataset.rowTitle]?.type==='task') { if(e.detail<2) requestToggle(title.dataset.rowTitle); return; }
  const star = e.target.closest('[data-row-star]');
  if (star) {
    store.toggleImportant(star.dataset.rowStar);
    return;
  }
  const editBtn = e.target.closest('[data-row-edit]');
  if (editBtn) {
    const id = editBtn.dataset.rowEdit;
    listState.selectedItemId = id;
    openInlineEditor(id, 'row');
    return;
  }
  const openBtn = e.target.closest('[data-row-open]');
  if (openBtn) {
    placeItemOnCanvas(openBtn.dataset.rowOpen);
    return;
  }
  const row = e.target.closest('.row');
  if (row) {
    const id = row.dataset.itemId;
    listState.selectedItemId = id;
    selectActiveProject(id);
    const node = Object.values(st.canvas.nodes).find((n) => n.itemId === id);
    if (node) canvas.selectAndFocusNode(node.id);
    renderLeft();
  }
});

leftScroll.addEventListener('dblclick', (e) => {
  const row=e.target.closest('.row');
  if(!row || e.target.closest('[data-row-title],button,input'))return;
  openInlineEditor(row.dataset.itemId,'row');
});

leftScroll.addEventListener('keydown', (e) => {
  const inp = e.target.closest('[data-rename-input]');
  if (!inp) return;
  if (e.key === 'Enter') {
    e.preventDefault();
    const id = inp.dataset.renameInput;
    const val = inp.value.trim();
    listState.renamingId = null;
    if (val) store.updateItem(id, { title: val }, { label: '제목 수정' });
    else renderLeft();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    listState.renamingId = null;
    renderLeft();
  }
});
leftScroll.addEventListener(
  'focusout',
  (e) => {
    const inp = e.target.closest('[data-rename-input]');
    if (!inp) return;
    const id = inp.dataset.renameInput;
    const val = inp.value.trim();
    if (listState.renamingId === id) {
      listState.renamingId = null;
      if (val) store.updateItem(id, { title: val }, { label: '제목 수정' });
      else renderLeft();
    }
  },
  true
);

leftScroll.addEventListener('dragstart', (e) => {
  const row = e.target.closest('.row');
  if (!row) return;
  if (e.target.closest('input')) {
    e.preventDefault();
    return;
  }
  const id = row.dataset.itemId;
  if (!id) return;
  e.dataTransfer.setData('application/x-lifeos-item', id);
  e.dataTransfer.setData('text/plain', id);
  e.dataTransfer.effectAllowed = 'copy';
  row.classList.add('dragging');
});
leftScroll.addEventListener('dragend', (e) => {
  const row = e.target.closest('.row');
  if (row) row.classList.remove('dragging');
});

function placeItemOnCanvas(itemId) {
  const st = store.getState();
  const item = st.items[itemId];
  if (!item) return;
  const existing = Object.values(st.canvas.nodes).find((n) => n.itemId === itemId);
  if (existing) {
    canvas.selectAndFocusNode(existing.id);
    toast(`‘${item.title}’은(는) 이미 캔버스에 있어요(같은 itemId 노드).`);
    return;
  }
  const view = st.canvas.view;
  const vp = $('#canvas-viewport').getBoundingClientRect();
  const wx = (vp.width / 2 - view.panX) / view.zoom - 150 + (Object.keys(st.canvas.nodes).length % 5) * 24;
  const wy = (vp.height / 2 - view.panY) / view.zoom - 60 + (Object.keys(st.canvas.nodes).length % 4) * 18;
  const node = store.placeOnCanvas(itemId, wx, wy, { label: '캔버스에 노드 올리기' });
  if (node) {
    canvas.selectAndFocusNode(node.id);
    toast(`‘${item.title}’ 노드를 만들었어요 — 같은 itemId 참조(데이터 복제 없음)`);
  }
}

/* ----------------------------------------------------------------------------
   P0/P1/P2 요약 스트립 (PC 좌측 상단 — 컴팩트 칩: 오늘/마감 임박/진행 프로젝트, 지난 마감은 1건 이상일 때만)
   -------------------------------------------------------------------------- */

const summaryStrip = $('#summary-strip');

function renderSummary() {
  const st = store.getState();
  const m=pcExecutionModel(st,store.today());
  $('#sum-today').textContent=String(m.today.length);
  $('#sum-overdue').textContent=String(m.overdue.length);
  $('#sum-projects').textContent=String(m.projects.length);
  $('#sum-completion').textContent=`${m.done}/${m.today.length} 완료`;
  $('#sum-progress-fill').style.width=(m.today.length?m.done/m.today.length*100:0)+'%';
  $('#scope-all').setAttribute('aria-pressed',String(!st.settings.activeFilter));
  $('#scope-today').setAttribute('aria-pressed',String(st.settings.activeFilter?.summary==='today'));
  $('#scope-completed').setAttribute('aria-pressed',String(st.settings.pcShowDone!==false));
  $('#scope-completed').textContent=st.settings.pcShowDone===false?'완료 숨김':'완료 표시';
  const af = st.settings.activeFilter;
  const current = af && af.kind === 'summary' ? af.summary : null;
  summaryStrip.querySelectorAll('[data-summary]').forEach((b) => {
    const on = b.dataset.summary === current;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

summaryStrip.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-summary]');
  if (!btn) return;
  const kind = btn.dataset.summary;
  const cur = store.getState().settings.activeFilter;
  if (cur && cur.kind === 'summary' && cur.summary === kind) {
    store.setSetting('activeFilter', null);
  } else {
    store.setSetting('activeFilter', { kind: 'summary', summary: kind, label: SUMMARY_LABEL[kind] || '요약' });
    leftScroll.scrollTop = 0;
  }
});

/* ----------------------------------------------------------------------------
   P4 벤토 '오늘 보기' 대시보드 (PC) — 상단 스위치로 노드 캔버스와 전환
   -------------------------------------------------------------------------- */

const appShellEl = $('#app-shell');
const todayViewEl = $('#today-view');
const todayKpisEl = $('#today-kpis');
const todayCardsEl = $('#today-cards');
const bentoStorage = (() => {
  try {
    return window.localStorage;
  } catch (e) {
    return null;
  }
})();
let bentoOrder = readBentoOrder(bentoStorage);
let bentoDrag = null;
const bentoLeaving = new Map(); // id → { timer, card, kind, badge, when } — 완료/미루기 행이 사라지기 전 모션용
const bentoLeavingQ = new Map(); // 질문 id → timer — 답변/보류 직후 빠지는 모션용
const bentoPrevPct = new Map(); // 'p:<id>' → 마지막으로 그린 진행률(%)
let bentoPrevCompletion = null;

function pcView() {
  return store.getState().settings.pcView === 'today' ? 'today' : 'canvas';
}

function setPcView(view) {
  const v = view === 'today' ? 'today' : 'canvas';
  if (store.getState().settings.pcView !== v) store.setSetting('pcView', v);
  else applyLayout();
  if (v === 'canvas') {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.render());
    else canvas.render();
  }
}

function bentoMarkLeaving(id, info) {
  if (bentoLeaving.has(id)) clearTimeout(bentoLeaving.get(id).timer);
  const timer = setTimeout(() => {
    bentoLeaving.delete(id);
    if (pcView() === 'today' && !document.body.classList.contains('mobile-mode')) renderToday();
  }, 460);
  bentoLeaving.set(id, Object.assign({ timer }, info));
}

function bentoUndoToast(message) {
  toast(message, 'success', {
    actionLabel: '되돌리기',
    onAction: () => {
      store.undo();
      toast('방금 변경을 되돌렸어요.');
    },
  });
}

function openItemOnCanvas(itemId) {
  const st = store.getState();
  const item = st.items[itemId];
  if (!item) return;
  const node = Object.values(st.canvas.nodes).find((n) => n.itemId === itemId);
  store.setSetting('pcView', 'canvas');
  const go = () => {
    if (node) {
      canvas.selectAndFocusNode(node.id);
      canvas.render();
    } else {
      placeItemOnCanvas(itemId);
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
  else go();
}

function bentoComplete(id) {
  const it = store.getState().items[id];
  if (!it || it.status === 'done') return;
  const pr = getProgress(store.getState(), id);
  if (it.status !== 'done' && pr && pr.hasChildren && pr.total > pr.done) {
    requestToggle(id);
    return;
  }
  if (it.type === 'task' && it.category === 'shopping') {
    bentoMarkLeaving(id, { card: 'upcoming', kind: 'shopping', badge: '장보기', when: '완료 ✓' });
  } else if (pr && pr.hasChildren) {
    bentoMarkLeaving(id, { card: 'upcoming', kind: 'upcoming', badge: CATEGORY_LABEL[it.category] || '일정', when: '완료 ✓' });
  } else {
    bentoMarkLeaving(id, { card: 'focus', kind: 'today', badge: CATEGORY_LABEL[it.category] || '일정', when: '완료 ✓' });
  }
  store.toggleDone(id);
  bentoUndoToast(`‘${it.title}’ 완료했어요.`);
}

function bentoPostpone(id) {
  const it = store.getState().items[id];
  if (!it) return;
  const patch = bentoPostponePatch(it, store.today());
  bentoMarkLeaving(id, { card: 'focus', kind: 'today', badge: CATEGORY_LABEL[it.category] || '일정', when: '내일로 →' });
  store.updateItem(id, patch, { label: '내일로 미루기' });
  bentoUndoToast(`‘${it.title}’ 내일로 미뤘어요.`);
}

function bentoBringToday(id) {
  const it = store.getState().items[id];
  if (!it) return;
  const patch = bentoTodayPatch(it, store.today());
  store.updateItem(id, patch, { label: '오늘로 당기기' });
  bentoUndoToast(`‘${it.title}’ 오늘로 당겼어요.`);
}

function bentoAnswerQuestion(qid, choice) {
  const q = store.getState().questions.find((x) => x.id === qid);
  if (!q) return;
  bentoMarkQuestionLeaving(qid);
  if (choice == null) {
    const res = store.confirmQuestionToday(qid);
    if (res && res.ok) bentoUndoToast(`확정: “${res.answer}”`);
    return;
  }
  store.answerQuestion(qid, choice);
  bentoUndoToast(`답변 저장: “${choice}”`);
}

function bentoSnoozeQuestion(qid) {
  bentoMarkQuestionLeaving(qid);
  store.snoozeQuestion(qid, 'tomorrow');
  bentoUndoToast('질문을 보류했어요 — 내일 오전 9시에 다시 확인해요.');
}

function bentoMarkQuestionLeaving(qid) {
  if (bentoLeavingQ.has(qid)) clearTimeout(bentoLeavingQ.get(qid));
  const timer = setTimeout(() => {
    bentoLeavingQ.delete(qid);
    if (pcView() === 'today' && !document.body.classList.contains('mobile-mode')) renderToday();
  }, 440);
  bentoLeavingQ.set(qid, timer);
}

function bentoQHtml(q, primary, linkedTitle, leaving) {
  const choices = leaving
    ? ''
    : primary.choices.length
    ? primary.choices
        .map((c, i) => {
          const first = i === 0;
          if (first && primary.isToday) {
            // ‘오늘로 확정’ 은 confirmQuestionToday 로 처리(선택지 답변 + 연결 항목 실행 예정일 오늘로)
            return `<button type="button" class="bento-act act-confirm" data-bento-act="q-confirm" data-qid="${q.id}" title="${esc(c)}">오늘로 확정</button>`;
          }
          return `<button type="button" class="bento-act" data-bento-act="q-answer" data-qid="${q.id}" data-choice="${esc(c)}">${esc(c)}</button>`;
        })
        .join('')
    : `<button type="button" class="bento-act act-confirm" data-bento-act="q-confirm" data-qid="${q.id}">${esc(primary.label)}</button>`;
  return `<div class="bento-q${leaving ? ' is-answered' : ''}" data-bq-id="${q.id}">
    <p class="bento-q-text">${esc(q.text)}</p>
    ${q.hint ? `<p class="bento-q-hint">${esc(q.hint)}</p>` : ''}
    ${linkedTitle ? `<p class="bento-q-linked">관련 항목 · ${esc(linkedTitle)}</p>` : ''}
    ${
      leaving
        ? `<div class="bento-q-acts"><span class="bento-leaving-mark" aria-hidden="true">✓</span><span class="bento-q-linked">${esc(q.answer || '보류')} 처리</span></div>`
        : `<div class="bento-q-acts">${choices}<button type="button" class="bento-act act-ghost" data-bento-act="q-snooze" data-qid="${q.id}" title="내일 오전 9시에 다시 확인">보류</button></div>`
    }
  </div>`;
}

function bentoFocusRow(r, leaving) {
  const it = r.item;
  const urgent = r.kind === 'overdue';
  const acts = leaving
    ? ''
    : [
        `<button type="button" class="bento-act act-done" data-bento-act="complete" data-id="${it.id}" title="완료 처리">완료</button>`,
        urgent
          ? `<button type="button" class="bento-act" data-bento-act="today" data-id="${it.id}" title="오늘로 당기기">오늘로</button>`
          : `<button type="button" class="bento-act" data-bento-act="postpone" data-id="${it.id}" title="내일로 미루기">내일로</button>`,
        `<button type="button" class="bento-act act-ghost" data-bento-act="open" data-id="${it.id}" title="노드 캔버스에서 보기">이동</button>`,
      ].join('');
  return `<div class="bento-row${urgent ? ' is-urgent' : ''}${leaving ? ' is-leaving' : ''}" data-bento-row="${it.id}">
    <span class="bento-badge ${urgent ? 'is-urgent' : 'is-cat'}">${esc(r.badge)}</span>
    <button type="button" class="bento-row-title" data-bento-act="edit" data-id="${it.id}" title="${esc(it.title)} — 속성 편집">${esc(it.title)}${it.important ? ' <span class="bento-star" aria-label="중요">★</span>' : ''}</button>
    <span class="bento-when">${esc(r.when || '')}</span>
    <span class="bento-acts">${leaving ? '<span class="bento-leaving-mark" aria-hidden="true">✓</span>' : acts}</span>
  </div>`;
}

function bentoUpcomingRow(r, leaving) {
  const it = r.item;
  const isNote = r.kind === 'note';
  const act = leaving
    ? ''
    : isNote
    ? `<button type="button" class="bento-act" data-bento-act="note" data-id="${it.id}" title="메모 확인">확인</button>`
    : `<button type="button" class="bento-act act-done" data-bento-act="complete" data-id="${it.id}" title="완료 처리">완료</button>`;
  return `<div class="bento-row bento-row-compact${leaving ? ' is-leaving' : ''}" data-bento-row="${it.id}">
    <span class="bento-badge is-cat">${esc(r.badge)}</span>
    <button type="button" class="bento-row-title" data-bento-act="edit" data-id="${it.id}" title="${esc(it.title)} — 속성 편집">${esc(it.title)}</button>
    <span class="bento-when">${esc(r.when || '')}</span>
    <span class="bento-acts">${act}</span>
  </div>`;
}

function renderToday() {
  if (!todayKpisEl || !todayCardsEl) return;
  if (bentoDrag && bentoDrag.isDragging()) return; // 드래그 중에는 재렌더 보류
  const st = store.getState();
  const model = buildBentoModel(st, store.today(), store.now());
  const k = model.kpi;

  // ---- 1) KPI 4카드 ----
  const prevCompletion = bentoPrevCompletion == null ? 0 : bentoPrevCompletion;
  todayKpisEl.innerHTML = `
    <button type="button" class="kpi-card kpi-today" data-kpi="today" title="오늘 할 일 필터로 이동">
      <span class="kpi-ico" aria-hidden="true">☑</span>
      <span class="kpi-body"><span class="kpi-label">오늘 할 일</span><span class="kpi-value">${k.today}</span><span class="kpi-sub">+${k.todayDone} 완료 · 전체 ${k.todayTotal}</span></span>
    </button>
    <button type="button" class="kpi-card kpi-overdue" data-kpi="overdue" title="밀린 일 필터로 이동">
      <span class="kpi-ico" aria-hidden="true">!</span>
      <span class="kpi-body"><span class="kpi-label">밀린 일</span><span class="kpi-value">${k.overdue}</span><span class="kpi-sub">${k.overdue ? '오늘 안에 정리' : '지연 없음'}</span></span>
    </button>
    <button type="button" class="kpi-card kpi-projects" data-kpi="projects" title="프로젝트 필터로 이동">
      <span class="kpi-ico" aria-hidden="true">▣</span>
      <span class="kpi-body"><span class="kpi-label">진행 중 프로젝트</span><span class="kpi-value">${k.projects}</span><span class="kpi-sub">active</span></span>
    </button>
    <button type="button" class="kpi-card kpi-completion" data-kpi="completion" title="오늘 완료율 — 오늘 할 일 필터로 이동">
      <span class="kpi-ico kpi-ring" aria-hidden="true"><svg viewBox="0 0 40 40"><circle class="ring-bg" cx="20" cy="20" r="15"></circle><circle class="ring-fg" data-ring data-pct="${k.completionPct}" cx="20" cy="20" r="15" pathLength="100" style="stroke-dasharray:100;stroke-dashoffset:${100 - prevCompletion}"></circle></svg></span>
      <span class="kpi-body"><span class="kpi-label">완료율</span><span class="kpi-value">${k.completionPct}%</span><span class="kpi-sub">${k.todayDone}/${k.todayTotal} 완료</span></span>
    </button>`;

  // ---- 2) 벤토 카드 4종 (드래그 순서 = bentoOrder, localStorage 저장) ----
  const focusIds = new Set(model.focus.map((r) => r.id));
  const focusRowsHtml = model.focus.map((r) => bentoFocusRow(r, false));
  const upBase = [].concat(model.upcoming, model.shopping, model.notes);
  const upIds = new Set(upBase.map((r) => r.id));
  const upRowsHtml = upBase.map((r) => bentoUpcomingRow(r, false));
  bentoLeaving.forEach((info, id) => {
    const it = st.items[id];
    if (!it) return;
    if (info.card === 'focus' && !focusIds.has(id)) focusRowsHtml.push(bentoFocusRow({ item: it, kind: info.kind, badge: info.badge, when: info.when }, true));
    if (info.card === 'upcoming' && !upIds.has(id)) upRowsHtml.push(bentoUpcomingRow({ item: it, kind: info.kind, badge: info.badge, when: info.when }, true));
  });

  const focusHtml = `<article class="bento-card bento-focus" data-bento="focus" aria-label="긴급 · 오늘 할 일">
      <header class="bento-head">
        <span class="bento-title"><i class="bento-dot is-urgent" aria-hidden="true"></i>긴급 · 오늘 할 일</span>
        <span class="bento-count">${model.counts.focus}</span>
        <button type="button" class="bento-grip" data-bento-grip aria-label="드래그해서 카드 순서 변경 (←/→ 키로도 이동)" title="드래그해서 순서 변경">⠿</button>
      </header>
      <div class="bento-body">${focusRowsHtml.length ? focusRowsHtml.join('') : '<div class="bento-empty">오늘 처리할 일이 없어요. 여유로운 하루네요.</div>'}</div>
    </article>`;

  const questionsHtml = `<article class="bento-card bento-questions" data-bento="questions" aria-label="AI 확인 대기">
      <header class="bento-head">
        <span class="bento-title"><i class="bento-spark" aria-hidden="true">✦</i>AI 확인 대기</span>
        <span class="bento-count">${model.counts.questions}</span>
        <button type="button" class="bento-grip" data-bento-grip aria-label="드래그해서 카드 순서 변경 (←/→ 키로도 이동)" title="드래그해서 순서 변경">⠿</button>
      </header>
      <div class="bento-body">${(() => {
        const qHtml = model.questions.map(({ question: q, primary, linkedTitle }) => bentoQHtml(q, primary, linkedTitle, false));
        const dueIds = new Set(model.questions.map((x) => x.question.id));
        bentoLeavingQ.forEach((timer, qid) => {
          if (dueIds.has(qid)) return;
          const q = (st.questions || []).find((x) => x.id === qid);
          if (q) qHtml.push(bentoQHtml(q, bentoQuestionPrimary(q), null, true));
        });
        return qHtml.length ? qHtml.join('') : '<div class="bento-empty">확인을 기다리는 AI 질문이 없어요.</div>';
      })()}</div>
    </article>`;

  const projectsHtml = `<article class="bento-card bento-projects" data-bento="projects" aria-label="진행 중 프로젝트">
      <header class="bento-head">
        <span class="bento-title"><i class="bento-ico-folder" aria-hidden="true">▣</i>진행 중 프로젝트</span>
        <span class="bento-count">${model.counts.projects}</span>
        <button type="button" class="bento-grip" data-bento-grip aria-label="드래그해서 카드 순서 변경 (←/→ 키로도 이동)" title="드래그해서 순서 변경">⠿</button>
      </header>
      <div class="bento-body">${model.projects
        .map((p) => {
          const key = 'p:' + p.item.id;
          const prev = bentoPrevPct.has(key) ? bentoPrevPct.get(key) : 0;
          const dueTxt = p.dueDays == null ? '' : p.dueDays < 0 ? `D+${-p.dueDays}` : p.dueDays === 0 ? 'D-DAY' : `D-${p.dueDays}`;
          return `<button type="button" class="bento-proj" data-bento-act="project" data-id="${p.item.id}" title="노드 캔버스에서 ‘${esc(p.item.title)}’ 프로젝트 보기">
            <span class="bento-proj-top"><span class="bento-proj-name">${esc(p.item.title)}</span><span class="bento-proj-meta">${dueTxt ? `<span class="bento-proj-due">${dueTxt}</span> · ` : ''}<span class="bento-proj-pct">${p.pct}%</span></span></span>
            <span class="bento-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.pct}" aria-label="${esc(p.item.title)} 진행률 ${p.pct}%"><i data-bento-bar="${key}" data-pct="${p.pct}" style="width:${prev}%"></i></span>
            <span class="bento-proj-count">${p.total ? `${p.done}/${p.total} 하위 작업 완료` : '하위 작업 없음'}</span>
          </button>`;
        })
        .join('') || '<div class="bento-empty">진행 중인 프로젝트가 없어요.</div>'}</div>
    </article>`;

  const upcomingHtml = `<article class="bento-card bento-upcoming" data-bento="upcoming" aria-label="다가오는 일정 · 장보기">
      <header class="bento-head">
        <span class="bento-title"><i class="bento-ico-cal" aria-hidden="true">▦</i>다가오는 일정 · 장보기</span>
        <span class="bento-count">${model.counts.upcoming}</span>
        <button type="button" class="bento-grip" data-bento-grip aria-label="드래그해서 카드 순서 변경 (←/→ 키로도 이동)" title="드래그해서 순서 변경">⠿</button>
      </header>
      <div class="bento-body">${upRowsHtml.length ? upRowsHtml.join('') : '<div class="bento-empty">다가오는 일정이나 장보기 항목이 없어요.</div>'}</div>
    </article>`;

  const htmlByKey = { focus: focusHtml, questions: questionsHtml, projects: projectsHtml, upcoming: upcomingHtml };
  todayCardsEl.innerHTML = bentoOrder.map((key) => htmlByKey[key] || '').join('');
  attachTodayBentoDrag();

  // 진행률 바 · 완료율 링: 렌더 직후 이전 값 → 새 값으로 부드럽게 전환
  const animate = () => {
    const bars = todayCardsEl.querySelectorAll ? todayCardsEl.querySelectorAll('[data-bento-bar]') : [];
    for (let i = 0; i < bars.length; i += 1) {
      const b = bars[i];
      const pct = Number(b.dataset.pct || 0);
      b.style.width = pct + '%';
      bentoPrevPct.set(b.dataset.bentoBar, pct);
    }
    const ring = todayKpisEl.querySelector ? todayKpisEl.querySelector('[data-ring]') : null;
    if (ring) {
      const pct = Number(ring.dataset.pct || 0);
      ring.style.strokeDashoffset = String(100 - pct);
      bentoPrevCompletion = pct;
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(animate);
  else animate();
}

function attachTodayBentoDrag() {
  if (bentoDrag && bentoDrag.destroy) bentoDrag.destroy();
  bentoDrag = attachBentoDrag(todayCardsEl, {
    onReorder: (order) => {
      bentoOrder = order;
      writeBentoOrder(bentoStorage, order);
      toast('카드 순서를 저장했어요.', 'default', { duration: 1800 });
    },
  });
}

todayViewEl.addEventListener('click', (e) => {
  const kpi = e.target.closest('[data-kpi]');
  if (kpi) {
    const kind = kpi.dataset.kpi;
    const summary = kind === 'overdue' ? 'overdue' : kind === 'projects' ? 'projects' : 'today';
    const cur = store.getState().settings.activeFilter;
    if (!(cur && cur.kind === 'summary' && cur.summary === summary)) {
      store.setSetting('activeFilter', { kind: 'summary', summary, label: SUMMARY_LABEL[summary] || '요약' });
    }
    leftScroll.scrollTop = 0;
    store.setSetting('pcView', 'canvas');
    toast(`‘${SUMMARY_LABEL[summary] || '요약'}’ 필터를 노드 캔버스 목록에 적용했어요.`);
    return;
  }
  const act = e.target.closest('[data-bento-act]');
  if (!act) return;
  if (typeof act.classList !== 'undefined' && act.classList) {
    act.classList.add('is-pop');
    setTimeout(() => act.classList.remove('is-pop'), 420);
  }
  const kind = act.dataset.bentoAct;
  const id = act.dataset.id;
  if (kind === 'complete') bentoComplete(id);
  else if (kind === 'postpone') bentoPostpone(id);
  else if (kind === 'today') bentoBringToday(id);
  else if (kind === 'open') openItemOnCanvas(id);
  else if (kind === 'project') openItemOnCanvas(id);
  else if (kind === 'edit' || kind === 'note') openInlineEditor(id, 'today');
  else if (kind === 'q-answer') bentoAnswerQuestion(act.dataset.qid, act.dataset.choice);
  else if (kind === 'q-confirm') bentoAnswerQuestion(act.dataset.qid, null);
  else if (kind === 'q-snooze') bentoSnoozeQuestion(act.dataset.qid);
});

$('#view-today').addEventListener('click', () => setPcView('today'));
$('#view-canvas').addEventListener('click', () => setPcView('canvas'));

/* ----------------------------------------------------------------------------
   P0 항목 속성 인라인 편집 (리스트 행 · 캔버스 노드 · 모바일 공용)
   카테고리 / 상태 / 실행 예정일(scheduledAt) / 마감일(dueAt) / 중요(important)
   -------------------------------------------------------------------------- */

const inlineEditorEl = $('#inline-editor');
let inlineEditor = null; // { itemId, source: 'row'|'node'|'mobile', nodeId, rect }

function fillInlineEditorOptions() {
  $('#ie-category').innerHTML = Object.keys(CATEGORY_LABEL)
    .map((k) => `<option value="${k}">${esc(CATEGORY_LABEL[k])}</option>`)
    .join('');
  $('#ie-status').innerHTML = Object.keys(STATUS_LABEL)
    .map((k) => `<option value="${k}">${esc(STATUS_LABEL[k])}</option>`)
    .join('');
}

function findInlineAnchorEl(ed) {
  if (!ed) return null;
  if (ed.source === 'node' && ed.nodeId) return document.querySelector(`#node-layer .node[data-node-id="${ed.nodeId}"]`);
  if (ed.source === 'mobile') return document.querySelector(`#mobile-frame .m-row[data-m-item="${ed.itemId}"]`);
  return document.querySelector(`#left-scroll .row[data-item-id="${ed.itemId}"]`);
}

function captureAnchorRect(ed) {
  const anchor = findInlineAnchorEl(ed);
  if (anchor && anchor.getBoundingClientRect) {
    const r = anchor.getBoundingClientRect();
    if (r && (r.width || r.height)) return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  }
  return null;
}

function positionInlineEditor() {
  if(!inlineEditor)return;
  const mobileMode=document.body.classList.contains('mobile-mode');
  const todayMode=document.body.classList.contains('today-mode');
  const floating=mobileMode||todayMode;
  if(floating && inlineEditorEl.parentElement!==document.body) document.body.appendChild(inlineEditorEl);
  else if(!floating && inlineEditorEl.parentElement!==workspaceEl) workspaceEl.appendChild(inlineEditorEl);
  inlineEditorEl.classList.toggle('mobile-sheet', mobileMode);
  inlineEditorEl.classList.toggle('today-sheet', todayMode);
  inlineEditorEl.style.left='';
  inlineEditorEl.style.top='';
}

function refreshInlineEditor() {
  if (!inlineEditor) return;
  const it = store.getState().items[inlineEditor.itemId];
  if (!it) {
    closeInlineEditor();
    return;
  }
  $('#ie-title').textContent = it.title;
  const cat = $('#ie-category');
  const status = $('#ie-status');
  const scheduled = $('#ie-scheduled');
  const due = $('#ie-due');
  const important = $('#ie-important');
  const titleInput = $('#ie-title-input');
  const noteInput = $('#ie-note');
  const focused = document.activeElement;
  // 입력 중인 필드는 사용자가 타이핑한 내용을 덮어쓰지 않는다
  if (titleInput && focused !== titleInput) titleInput.value = it.title;
  if (noteInput && focused !== noteInput) noteInput.value = it.memo || '';
  cat.value = it.category;
  status.value = it.status;
  scheduled.value = it.scheduledAt || '';
  due.value = it.dueAt || '';
  important.checked = !!it.important;
  const states=[['todo','시작 전'],['progress','진행 중'],['hold','보류'],['done','완료']];
  const mapped=it.status==='optional'?'hold':it.status;
  $('#ie-status-options').innerHTML=states.map(([v,l])=>`<button type="button" data-ie-status="${v}" aria-pressed="${mapped===v}">${l}</button>`).join('');
  const pr=it.priority||(it.important?'high':'normal');
  $('#ie-priority-options').innerHTML=[['low','낮음'],['normal','보통'],['high','높음']].map(([v,l])=>`<button type="button" data-ie-priority="${v}" aria-pressed="${pr===v}">${l}</button>`).join('');
  const children=getChildrenIds(store.getState(),it.id).map(id=>store.getState().items[id]).filter(Boolean);
  $('#ie-children').innerHTML=children.map(c=>`<div class="ie-child"><button type="button" data-ie-child="${c.id}" aria-pressed="${c.status==='done'}"><span class="mini-check">${c.status==='done'?'✓':''}</span><span>${esc(c.title)}</span></button></div>`).join('');

  positionInlineEditor();
}

function openInlineEditor(itemId, source, nodeId) {
  const it = store.getState().items[itemId];
  if (!it) return;
  const ed = { itemId, source: source || 'row', nodeId: nodeId || null, rect: null };
  ed.rect = captureAnchorRect(ed);
  inlineEditor = ed;
  inlineEditorEl.hidden = false;
  refreshInlineEditor();
  canvas.render();
}

function closeInlineEditor() {
  inlineEditor = null;
  inlineEditorEl.hidden = true;
  canvas.render();
}

function applyInlinePatch(patch, label, toastMessage) {
  if (!inlineEditor) return;
  const id = inlineEditor.itemId;
  const res = store.updateItemProperties(id, patch, { label });
  if (!res || !res.ok) {
    toast((res && res.reason) || '변경하지 못했어요.', 'warn');
    refreshInlineEditor();
    return;
  }
  if (res.changed) {
    toast(toastMessage || '변경했어요.', 'success', {
      actionLabel: '실행 취소',
      onAction: () => {
        store.undo();
        toast('방금 변경을 되돌렸어요.');
      },
    });
  }
  refreshInlineEditor();
}

$('#ie-add-child').addEventListener('submit',e=>{
  e.preventDefault(); if(!inlineEditor)return; const field=$('#ie-child-title'); const title=field.value.trim(); if(!title)return;
  const parentId=inlineEditor.itemId;
  store.beginBatch('하위 할 일 추가');
  const r=store.addSubtask(parentId,title);
  if(r.ok){const pn=Object.values(store.getState().canvas.nodes).find(n=>n.itemId===parentId);if(pn){const pos=computeBranchNodePosition(store.getState(),pn.id);store.placeOnCanvas(r.item.id,pos.x,pos.y);}}
  store.endBatch();field.value='';field.focus();
});
inlineEditorEl.addEventListener('click', (e) => {
  const statusBtn=e.target.closest('[data-ie-status]');
  if(statusBtn){
    const v=statusBtn.dataset.ieStatus; const it=store.getState().items[inlineEditor?.itemId];
    if(!it)return;
    const p=getProgress(store.getState(),it.id);
    if(v==='done'&&it.status!=='done'&&p.hasChildren&&p.done<p.total){requestToggle(it.id);return;}
    applyInlinePatch({status:v},'상태 변경');return;
  }
  const priorityBtn=e.target.closest('[data-ie-priority]');
  if(priorityBtn){applyInlinePatch({priority:priorityBtn.dataset.iePriority},'중요도 변경');return;}
  const child=e.target.closest('[data-ie-child]');if(child){requestToggle(child.dataset.ieChild);return;}

  if (e.target.closest('#ie-close')) {
    closeInlineEditor();
    return;
  }
  if (e.target.closest('#ie-scheduled-clear')) {
    applyInlinePatch({ scheduledAt: null }, '실행 예정일 변경', '실행 예정일을 지웠어요.');
    return;
  }
  if (e.target.closest('#ie-due-clear')) {
    applyInlinePatch({ dueAt: null }, '마감일 변경', '마감일을 지웠어요.');
  }
});

inlineEditorEl.addEventListener('change', (e) => {
  const t = e.target;
  if (!inlineEditor || !t || !t.id) return;
  if (t.id === 'ie-title-input') {
    const val = String(t.value || '').trim();
    if (!val) {
      toast('제목은 비워 둘 수 없어요.', 'warn');
      refreshInlineEditor();
      return;
    }
    applyInlinePatch({ title: val }, '제목 변경', '제목을 바꿨어요.');
  } else if (t.id === 'ie-note') {
    applyInlinePatch({ note: String(t.value || '') }, '메모 변경', '메모를 저장했어요.');
  } else if (t.id === 'ie-category') {
    applyInlinePatch({ category: t.value }, '카테고리 변경', `카테고리 → ${CATEGORY_LABEL[t.value] || t.value}`);
  } else if (t.id === 'ie-status') {
    applyInlinePatch({ status: t.value }, '상태 변경', `상태 → ${STATUS_LABEL[t.value] || t.value}`);
  } else if (t.id === 'ie-scheduled') {
    applyInlinePatch({ scheduledAt: t.value || null }, '실행 예정일 변경', t.value ? `실행 예정일 → ${t.value}` : '실행 예정일을 지웠어요.');
  } else if (t.id === 'ie-due') {
    applyInlinePatch({ dueAt: t.value || null }, '마감일 변경', t.value ? `마감일 → ${t.value}` : '마감일을 지웠어요.');
  } else if (t.id === 'ie-important') {
    applyInlinePatch({ important: !!t.checked }, '중요 표시', t.checked ? '중요 표시를 켰어요.' : '중요 표시를 껐어요.');
  }
});

inlineEditorEl.addEventListener('keydown', (e) => {
  const t = e.target;
  if (!inlineEditor || !t || t.id !== 'ie-title-input' || e.key !== 'Enter') return;
  e.preventDefault();
  const val = String(t.value || '').trim();
  if (!val) {
    toast('제목은 비워 둘 수 없어요.', 'warn');
    refreshInlineEditor();
    return;
  }
  applyInlinePatch({ title: val }, '제목 변경', '제목을 바꿨어요.');
});

document.addEventListener('click', (e) => {
  if (!inlineEditor) return;
  const floating = document.body.classList.contains('mobile-mode') || document.body.classList.contains('today-mode');
  if (!floating) return;
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest('#inline-editor') || t.closest('[data-row-edit]') || t.closest('[data-m-edit]') || t.closest('[data-action="edit"]') || t.closest('[data-bento-act="edit"]') || t.closest('[data-bento-act="note"]')) return;
  closeInlineEditor();
});

fillInlineEditorOptions();

/* left collapse / resize ---------------------------------------------------- */

function applyLayout() {
  const st = store.getState();
  const collapsed = !!st.settings.leftCollapsed;
  leftPanel.classList.toggle('collapsed', collapsed);
  leftPanel.style.width = collapsed ? '0px' : `${st.settings.leftWidthPct}%`;
  leftResizer.hidden = collapsed;
  leftExpandBtn.hidden = !collapsed;

  const isNarrow = window.innerWidth <= 768;
  const mobileMode = !!st.settings.mobilePreview || isNarrow;
  document.body.classList.toggle('mobile-mode', mobileMode);
  document.body.classList.toggle('mobile-real', isNarrow);
  $('#mobile-view').hidden = !mobileMode;
  $('#app-shell').setAttribute('aria-hidden', mobileMode ? 'true' : 'false');

  // P4: PC '오늘 보기' ↔ '노드 캔버스' 전환 (기본은 기존 노드 캔버스)
  const view = st.settings.pcView === 'today' ? 'today' : 'canvas';
  const todayActive = view === 'today' && !mobileMode;
  document.body.classList.toggle('today-mode', todayActive);
  if (appShellEl) appShellEl.dataset.pcView = view;
  if (todayViewEl) {
    todayViewEl.classList.toggle('is-active', todayActive);
    todayViewEl.setAttribute('aria-hidden', String(!todayActive));
  }
  if (workspaceEl) workspaceEl.classList.toggle('is-behind', todayActive);
  const vt = $('#view-today');
  const vc = $('#view-canvas');
  if (vt) vt.setAttribute('aria-pressed', String(view === 'today'));
  if (vc) vc.setAttribute('aria-pressed', String(view === 'canvas'));
  if (!todayActive && inlineEditor && inlineEditor.source === 'today') closeInlineEditor();
  if (todayActive) renderToday();

  if (!mobileMode) {
    if (document.body.classList.contains('m-canvas')) {
      document.body.classList.remove('m-canvas');
      if (mobile && mobile.setTab) mobile.setTab('today');
    }
  }
  if (mobileMode) mobile.render();
  if (inlineEditor) positionInlineEditor();
}

leftCollapseBtn.addEventListener('click', () => store.setSetting('leftCollapsed', true));
leftExpandBtn.addEventListener('click', () => store.setSetting('leftCollapsed', false));

let resizing = null;
leftResizer.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  resizing = { startX: e.clientX, startPct: store.getState().settings.leftWidthPct, wsWidth: workspaceEl.clientWidth };
  leftResizer.classList.add('active');
  leftResizer.setPointerCapture && leftResizer.setPointerCapture(e.pointerId);
});
window.addEventListener('pointermove', (e) => {
  if (!resizing) return;
  const dx = e.clientX - resizing.startX;
  const pct = Math.max(16, Math.min(42, resizing.startPct + (dx / resizing.wsWidth) * 100));
  leftPanel.style.width = pct + '%';
  resizing.currentPct = Math.round(pct * 10) / 10;
});
window.addEventListener('pointerup', () => {
  if (!resizing) return;
  leftResizer.classList.remove('active');
  const pct = resizing.currentPct;
  resizing = null;
  if (pct != null) store.setSetting('leftWidthPct', pct);
});

/* ----------------------------------------------------------------------------
   AI 알림센터 (bell + popup + 질문함)
   -------------------------------------------------------------------------- */

const bellBtn = $('#bell-btn');
const bellBadge = $('#bell-badge');
const questionPopup = $('#question-popup');
const questionNow = $('#question-now');
const questionBox = $('#question-box');
const qboxCount = $('#qbox-count');

let qPopupOpen = false;
let questionTab = 'now'; // now | box
let customSnoozeOpen = false;

function qStatusLabel(q) {
  if (q.status === 'open') return '대기';
  if (q.status === 'snoozed') return '보류';
  if (q.status === 'archived') return '보관';
  if (q.status === 'dismissed') return '다시 묻지 않음';
  if (q.status === 'answered') return '답변됨';
  return q.status;
}

function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

function updateBell() {
  const n = store.openQuestionCount();
  bellBadge.hidden = n === 0;
  bellBadge.textContent = String(n);
  qboxCount.textContent = String(store.getState().questions.length);
}

function renderQuestionPopup() {
  const st = store.getState();
  const due = store.dueQuestions();
  questionPopup.querySelectorAll('.popup-tab').forEach((t) => t.classList.toggle('active', t.dataset.qtab === questionTab));

  // ---- 지금 질문: 한 번에 1개 ----
  if (!due.length) {
    questionNow.innerHTML = `<div class="q-empty">지금 처리할 질문이 없어요.<br/>위의 <b>새 질문 찾기</b>를 누르면 기기 안 데이터만 분석해 질문을 만들어요.</div>`;
  } else {
    const q = due[0];
    const total = due.length;
    questionNow.innerHTML = `
      <div class="q-progress">질문 1 / ${total} · 한 번에 하나씩만 물어봐요${q.status === 'snoozed' ? ' (보류 후 다시 도래)' : ''}</div>
      ${q.source === 'local-ai' ? `<span class="q-reason">로컬 AI · ${esc(q.reason || '상태 분석')}</span>` : ''}
      <p class="q-title">${esc(q.text)}</p>
      ${q.hint ? `<p class="q-hint">${esc(q.hint)}</p>` : ''}
      <div class="q-choices">
        ${(q.choices || []).map((c) => `<button type="button" class="q-choice" data-q-choice="${esc(c)}" data-qid="${q.id}">${esc(c)}</button>`).join('')}
      </div>
      <form class="q-free" data-q-free-form="${q.id}" autocomplete="off">
        <input type="text" data-q-free-input placeholder="직접 답변 입력" aria-label="직접 답변" />
        <button type="submit">답변</button>
      </form>
      <div class="q-section-label">나중에 답하기 — 보류 6가지</div>
      <div class="q-snooze">
        <button type="button" data-q-snooze="1h" data-qid="${q.id}">1시간 뒤</button>
        <button type="button" data-q-snooze="3h" data-qid="${q.id}">3시간 뒤</button>
        <button type="button" data-q-snooze="tomorrow" data-qid="${q.id}">내일 (오전 9시)</button>
        <button type="button" data-q-snooze="custom" data-qid="${q.id}">직접 지정</button>
        <button type="button" data-q-snooze="archive" data-qid="${q.id}">알림 없이 보관</button>
        <button type="button" data-q-snooze="dismiss" data-qid="${q.id}">다시 묻지 않기</button>
      </div>
      ${
        customSnoozeOpen
          ? `<div class="q-custom-row">
              <input type="datetime-local" id="q-custom-until" aria-label="다시 물을 시점 직접 지정" />
              <button type="button" data-q-custom-apply="${q.id}">이 시점에 다시</button>
            </div>`
          : ''
      }
      <div class="q-section-label">다시 물을 때 알림 방식 (3종)</div>
      <div class="q-remind" role="radiogroup" aria-label="알림 방식">
        <label><input type="radio" name="q-remind-mode" value="inapp" data-q-remind="${q.id}" ${q.remindMode === 'inapp' ? 'checked' : ''}/> 앱 내 알림</label>
        <label><input type="radio" name="q-remind-mode" value="push" data-q-remind="${q.id}" ${q.remindMode === 'push' ? 'checked' : ''}/> 푸시 알림</label>
        <label><input type="radio" name="q-remind-mode" value="email" data-q-remind="${q.id}" ${q.remindMode === 'email' ? 'checked' : ''}/> 이메일 요약</label>
      </div>
      <div class="q-note">재질문 시점(보류)은 할 일의 기한(<code>dueAt</code>)과 <b>독립</b>적으로 관리됩니다 — 질문을 미뤄도 할 일 마감일은 바뀌지 않아요.<br/>로컬 AI 질문은 기기 안 데이터만 분석하며 외부로 전송하지 않습니다. 알림 발송 자체는 시뮬레이션입니다(실제 푸시·이메일은 나가지 않음).</div>`;
  }

  // ---- 질문함 ----
  const order = { open: 0, snoozed: 1, archived: 2, answered: 3, dismissed: 4 };
  const list = st.questions.slice().sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
  questionBox.innerHTML = list.length
    ? list
        .map((q) => {
          const linked = q.linkedItemId && st.items[q.linkedItemId] ? st.items[q.linkedItemId].title : null;
          return `<div class="qbox-item">
            <div class="qbox-text">${esc(q.text)}<span class="qbox-status ${q.status}">${esc(qStatusLabel(q))}</span></div>
            <div class="qbox-meta">${q.answer ? `답변: ${esc(q.answer)} · ` : ''}${q.snoozeUntil ? `다시 물을 시점 ${fmtDateTime(q.snoozeUntil)}` : ''}${
            linked ? ` · 관련 할 일: ${esc(linked)}` : ''
          }</div>
            <div class="qbox-actions">
              ${q.status !== 'open' && q.status !== 'answered' ? `<button type="button" data-q-restore="${q.id}">다시 열기</button>` : ''}
              ${q.status !== 'answered' ? `<button type="button" data-q-opennow="${q.id}">지금 답하기</button>` : ''}
            </div>
          </div>`;
        })
        .join('')
    : `<div class="q-empty">질문함이 비어 있어요.</div>`;

  questionNow.hidden = questionTab !== 'now';
  questionBox.hidden = questionTab !== 'box';
}

const bellWrap = bellBtn.closest('.bell-wrap');
function ensureMobileMode() {
  // 모바일 뷰에서 질문 팝업을 열 때: 팝업을 body 로 옮겨 fixed 시트로 표시
  if (document.body.classList.contains('mobile-mode')) {
    if (questionPopup.parentElement !== document.body) document.body.appendChild(questionPopup);
    questionPopup.classList.add('mobile-sheet');
  }
}
function openQuestionPopup() {
  store.generateLocalQuestions();
  qPopupOpen = true;
  if (document.body.classList.contains('mobile-mode')) {
    if (questionPopup.parentElement !== document.body) document.body.appendChild(questionPopup);
    questionPopup.classList.add('mobile-sheet');
  } else if (questionPopup.parentElement !== bellWrap) {
    bellWrap.appendChild(questionPopup);
    questionPopup.classList.remove('mobile-sheet');
  }
  questionPopup.hidden = false;
  if (settingsPopup) settingsPopup.hidden = true;
  renderQuestionPopup();
  updateBell();
}
function closeQuestionPopup() {
  qPopupOpen = false;
  questionPopup.hidden = true;
  if (!document.body.classList.contains('mobile-mode') && questionPopup.parentElement !== bellWrap) {
    bellWrap.appendChild(questionPopup);
    questionPopup.classList.remove('mobile-sheet');
  }
}
function ensureDesktop() {
  if (!document.body.classList.contains('mobile-mode')) return true;
  if (store.getState().settings.mobilePreview) {
    store.setSetting('mobilePreview', false);
    return true;
  }
  return false;
}

bellBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (qPopupOpen) closeQuestionPopup();
  else {
    questionTab = 'now';
    openQuestionPopup();
  }
});
questionPopup.addEventListener('click', (e) => {
  e.stopPropagation();
  const tab = e.target.closest('[data-qtab]');
  if (tab) {
    questionTab = tab.dataset.qtab;
    customSnoozeOpen = false;
    renderQuestionPopup();
    return;
  }
  if (e.target.closest('#question-popup-close')) {
    closeQuestionPopup();
    return;
  }
  if (e.target.closest('#q-generate')) {
    const created = store.generateLocalQuestions();
    questionTab = 'now';
    renderQuestionPopup();
    updateBell();
    toast(created.length ? `로컬 AI 질문 ${created.length}개를 만들었어요.` : '지금 새로 만들 질문이 없어요.', created.length ? 'success' : '');
    return;
  }
  const choice = e.target.closest('[data-q-choice]');
  if (choice) {
    const before = store.getState().questions.find((q) => q.id === choice.dataset.qid);
    store.answerQuestion(choice.dataset.qid, choice.dataset.qChoice);
    store.generateLocalQuestions();
    customSnoozeOpen = false;
    toast(before && before.choiceActions && before.choiceActions[choice.dataset.qChoice]
      ? `답변을 항목에 반영했어요: “${choice.dataset.qChoice}”`
      : `답변 저장: “${choice.dataset.qChoice}”`, 'success');
    return;
  }
  const snz = e.target.closest('[data-q-snooze]');
  if (snz) {
    const qid = snz.dataset.qid;
    const mode = snz.dataset.qSnooze;
    if (mode === 'custom') {
      customSnoozeOpen = true;
      renderQuestionPopup();
      return;
    }
    store.snoozeQuestion(qid, mode);
    customSnoozeOpen = false;
    const label = { '1h': '1시간 뒤', '3h': '3시간 뒤', tomorrow: '내일 오전 9시', archive: '알림 없이 보관', dismiss: '다시 묻지 않음' }[mode] || mode;
    toast(`질문을 보류했어요 — ${label}${mode === 'archive' || mode === 'dismiss' ? ' (질문함에서 확인)' : ''}`);
    return;
  }
  const apply = e.target.closest('[data-q-custom-apply]');
  if (apply) {
    const inp = $('#q-custom-until');
    if (inp && inp.value) {
      const until = new Date(inp.value);
      if (!isNaN(until.getTime())) {
        store.snoozeQuestion(apply.dataset.qCustomApply, 'custom', until.toISOString());
        customSnoozeOpen = false;
        toast(`질문을 ${fmtDateTime(until.toISOString())} 에 다시 물어볼게요.`);
      }
    } else toast('다시 물을 날짜·시각을 선택해 주세요.', 'warn');
    return;
  }
  const restore = e.target.closest('[data-q-restore]');
  if (restore) {
    store.restoreQuestion(restore.dataset.qRestore);
    toast('질문을 다시 열었어요.');
    return;
  }
  const openNow = e.target.closest('[data-q-opennow]');
  if (openNow) {
    const q = store.getState().questions.find((x) => x.id === openNow.dataset.qOpennow);
    if (q) {
      questionTab = 'now';
      if (q.status !== 'open') store.restoreQuestion(q.id);
      renderQuestionPopup();
    }
  }
});
questionPopup.addEventListener('change', (e) => {
  const r = e.target.closest('[data-q-remind]');
  if (r) {
    store.setRemindMode(r.dataset.qRemind, r.value);
    toast(`알림 방식을 바꿨어요: ${{ inapp: '앱 내 알림', push: '푸시 알림', email: '이메일 요약' }[r.value]} (발송은 시뮬레이션)`);
  }
});
questionPopup.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-q-free-form]');
  if (!form) return;
  e.preventDefault();
  const inp = form.querySelector('[data-q-free-input]');
  const val = inp ? inp.value.trim() : '';
  if (!val) return;
  store.answerQuestion(form.dataset.qFreeForm, val);
  toast(`답변 저장: “${val}”`, 'success');
});

document.addEventListener('click', (e) => {
  if (!e.target || !e.target.closest) return;
  // 모바일 뷰에서 연 팝업/시트는 헤더 버튼 클릭 직후 같은 이벤트로 닫히지 않도록 제외한다.
  const fromMobile = !!e.target.closest('#mobile-view');
  if (qPopupOpen && !fromMobile && !e.target.closest('.bell-wrap') && !e.target.closest('#question-popup')) closeQuestionPopup();
  if (!settingsPopup.hidden && !fromMobile && !e.target.closest('.settings-wrap')) settingsPopup.hidden = true;
  if (syncPopupOpen && !fromMobile && !e.target.closest('.sync-wrap') && !e.target.closest('#sync-popup')) closeSyncPopup();
});

/* ----------------------------------------------------------------------------
   Settings (presets, reset, mobile preview)
   -------------------------------------------------------------------------- */

const settingsBtn = $('#settings-btn');
const settingsPopup = $('#settings-popup');
const toggleMobile = $('#toggle-mobile');

settingsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  settingsPopup.hidden = !settingsPopup.hidden;
  toggleMobile.checked = !!store.getState().settings.mobilePreview;
  if (!settingsPopup.hidden) {
    closeQuestionPopup();
    if (syncPopupOpen) closeSyncPopup();
  }
});
settingsPopup.addEventListener('click', (e) => e.stopPropagation());

toggleMobile.addEventListener('change', () => {
  store.setSetting('mobilePreview', toggleMobile.checked);
  if (toggleMobile.checked) toast('모바일 390px 보기로 전환했습니다. 상단 설정(⚙)에서 PC 보기로 되돌릴 수 있어요.');
  else toast('PC 보기로 전환했습니다.');
});

function loadPreset(count) {
  openConfirm({
    title: `${count}개 부하 테스트 프리셋을 불러올까요?`,
    message: `현재 데이터(항목 ${Object.keys(store.getState().items).length}개)가 결정적으로 생성된 ${count}개 데모로 교체됩니다.\n교체 후에도 Ctrl+Z(실행 취소)로 되돌릴 수 있고, '초기화'로 기본 데이터로 돌아갈 수 있습니다.`,
    confirmLabel: `${count}개 불러오기`,
    onConfirm: () => {
      const st = store.getState();
      const keep = { mobilePreview: st.settings.mobilePreview, leftWidthPct: st.settings.leftWidthPct, leftCollapsed: st.settings.leftCollapsed };
      const preset = seedPresetState(count, () => new Date());
      preset.settings = Object.assign({}, preset.settings, keep, { activeFilter: null });
      store.replaceState(preset, { label: `${count}개 데모 불러오기` });
      settingsPopup.hidden = true;
      toast(`${count}개 데모를 불러왔어요 — 목록·캔버스 가독성을 확인해 보세요.`, 'success', { actionLabel: '실행 취소', onAction: () => store.undo() });
    },
  });
}
$('#load-50').addEventListener('click', () => loadPreset(50));
$('#load-100').addEventListener('click', () => loadPreset(100));
$('#reset-default').addEventListener('click', () => {
  openConfirm({
    title: '기본 데이터로 초기화할까요?',
    message: '모든 항목·연결·캔버스 위치·질문·메모가 기본 시드 상태로 되돌아갑니다. 저장된 IndexedDB 데이터도 덮어씁니다. (직후 Ctrl+Z 로 되돌릴 수 있음)',
    confirmLabel: '초기화',
    danger: true,
    onConfirm: () => {
      store.resetTo(seedInitialState);
      settingsPopup.hidden = true;
      toast('기본 데이터로 초기화했어요.', 'success');
    },
  });
});

/* ----------------------------------------------------------------------------
   P1 JSON 내보내기 / 가져오기 (로컬 백업·복원 — 외부 전송 없음)
   -------------------------------------------------------------------------- */

const importFileInput = $('#import-file');

function backupFilename() {
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  return `pplan-backup-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.json`;
}

function exportBackup() {
  const json = exportStateToJson(store.getState(), { now: Date.now() });
  try {
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupFilename();
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (typeof setTimeout === 'function') setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('JSON 백업 파일을 내보냈어요.', 'success');
  } catch (e) {
    toast('브라우저에서 파일 다운로드를 실행할 수 없어요.', 'warn');
  }
  return json;
}

function importBackupText(text, filename) {
  const parsed = parseImportedJson(text);
  if (!parsed.ok) {
    toast(`가져올 수 없어요 — ${parsed.reason} (기존 데이터 유지)`, 'warn');
    return false;
  }
  const counts = {
    items: Object.keys(parsed.state.items).length,
    edges: parsed.state.edges.length,
    questions: parsed.state.questions.length,
  };
  openConfirm({
    title: 'JSON 백업을 가져올까요?',
    message: `${filename ? `‘${filename}’` : '선택한 파일'}의 항목 ${counts.items}개 · 연결 ${counts.edges}개 · 질문 ${counts.questions}개로 현재 데이터를 바꿉니다.\n적용 직후 Ctrl+Z(실행 취소)로 되돌릴 수 있고, 기존 IndexedDB 데이터는 백업 내용으로 저장됩니다.`,
    confirmLabel: '가져오기',
    onConfirm: () => {
      store.importState(parsed.state, { label: 'JSON 가져오기' });
      settingsPopup.hidden = true;
      toast('JSON 백업을 복원했어요.', 'success', {
        actionLabel: '실행 취소',
        onAction: () => {
          store.undo();
          toast('가져오기 전으로 되돌렸어요.');
        },
      });
    },
  });
  return true;
}

$('#btn-export-json').addEventListener('click', () => exportBackup());
$('#btn-import-json').addEventListener('click', () => {
  if (importFileInput) {
    importFileInput.value = '';
    importFileInput.click();
  }
});
if (importFileInput) {
  importFileInput.addEventListener('change', () => {
    const file = importFileInput.files && importFileInput.files[0];
    if (!file) return;
    const name = file.name || '';
    if (typeof file.text === 'function') {
      file
        .text()
        .then((txt) => importBackupText(txt, name))
        .catch(() => toast('파일을 읽지 못했어요.', 'warn'));
    } else if (typeof FileReader !== 'undefined') {
      const fr = new FileReader();
      fr.onload = () => importBackupText(String(fr.result || ''), name);
      fr.onerror = () => toast('파일을 읽지 못했어요.', 'warn');
      fr.readAsText(file);
    }
  });
}

/* ----------------------------------------------------------------------------
   P1 PC↔모바일 실시간 동기화 UI (상태 배지 + 설정 팝업)
   -------------------------------------------------------------------------- */

const syncWrap = document.querySelector('.sync-wrap');
const syncBadge = $('#sync-badge');
const syncPopup = $('#sync-popup');
let syncPopupOpen = false;

function syncStatusLabel(s) {
  if (s === 'live') return '연결됨';
  if (s === 'syncing') return '동기화 중…';
  if (s === 'connecting') return '연결 중…';
  return '오프라인';
}

function renderSync() {
  const st = sync.getStatus();
  const label = syncStatusLabel(st.status);
  const dotCls = 'sync-dot ' + (st.code ? st.status : 'off');
  const badgeDot = $('#sync-dot');
  const badgeLabel = $('#sync-label');
  if (badgeDot) badgeDot.className = dotCls;
  if (badgeLabel) badgeLabel.textContent = label;
  const statusDot = $('#sync-status-dot');
  const statusText = $('#sync-status-text');
  if (statusDot) statusDot.className = dotCls;
  if (statusText) {
    let detail = st.code ? label : '오프라인 · 로컬 전용';
    if (st.code && st.status === 'offline' && st.lastError) detail += ` — ${st.lastError}`;
    statusText.textContent = detail;
  }
  const codeInput = $('#sync-code-input');
  if (codeInput && document.activeElement !== codeInput && st.code) codeInput.value = st.code;
  const note = $('#sync-note');
  if (note) {
    note.textContent = st.code
      ? `연결된 코드: ${st.code} · 같은 코드/링크를 연 다른 기기와 실시간으로 맞춰집니다.${st.lastSyncedAt ? ` (마지막 동기화 ${fmtDateTime(new Date(st.lastSyncedAt).toISOString())})` : ''}`
      : '동기화 코드를 아직 만들지 않았어요. ‘새 동기화 코드 생성’을 누르면 링크가 만들어집니다.';
  }
  if (syncBadge) {
    syncBadge.classList.toggle('live', st.status === 'live' || st.status === 'syncing');
    syncBadge.classList.toggle('error', st.status === 'offline');
    syncBadge.setAttribute('aria-expanded', syncPopupOpen ? 'true' : 'false');
  }
}

function saveSyncCode(code) {
  try {
    if (code && typeof localStorage !== 'undefined') localStorage.setItem('pplan-sync-code', code);
  } catch (e) {
    /* 저장 불가 시 URL 해시로만 동작 */
  }
}
function loadSavedSyncCode() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem('pplan-sync-code') || '' : '';
  } catch (e) {
    return '';
  }
}
function currentSyncHashFromLocation() {
  try {
    if (typeof window === 'undefined' || !window.location) return '';
    return extractSyncCode(window.location.hash || '') || extractSyncCode(window.location.search || '') || '';
  } catch (e) {
    return '';
  }
}
function setSyncHash(code) {
  try {
    if (typeof window === 'undefined' || !window.location || !window.history || !window.history.replaceState) return;
    const base = window.location.pathname + window.location.search + (code ? `#sync=${encodeURIComponent(code)}` : '');
    window.history.replaceState(null, '', base);
  } catch (e) {
    /* history API 불가 시 무시 */
  }
}
function syncLinkFor(code) {
  try {
    if (typeof window === 'undefined' || !window.location) return '';
    return buildSyncLink(code, window.location.origin + window.location.pathname + window.location.search);
  } catch (e) {
    return '';
  }
}
function fallbackCopyText(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand ? document.execCommand('copy') : false;
    ta.remove();
    return !!ok;
  } catch (e) {
    return false;
  }
}
function copyText(text) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard
        .writeText(text)
        .then(() => true)
        .catch(() => fallbackCopyText(text));
    }
  } catch (e) {
    /* 폴백 */
  }
  return Promise.resolve(fallbackCopyText(text));
}

async function activateSync(code, opts) {
  const c = extractSyncCode(code);
  if (!c) {
    toast('동기화 코드는 8~64자의 영문·숫자·- _ 만 사용할 수 있어요.', 'warn');
    return false;
  }
  const o = opts || {};
  saveSyncCode(c);
  setSyncHash(c);
  if (!o.silent) toast(o.message || '동기화를 연결하는 중…');
  try {
    await loadSupabaseUmd(4000);
  } catch (e) {
    /* CDN 실패 → REST 폴링 폴백 */
  }
  const res = sync.activate(c);
  if (!res.ok) {
    toast(res.reason || '동기화를 연결하지 못했어요.', 'warn');
    return false;
  }
  renderSync();
  return true;
}

function deactivateSync(silent) {
  sync.deactivate();
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem('pplan-sync-code');
  } catch (e) {
    /* 무시 */
  }
  setSyncHash('');
  if (!silent) toast('동기화를 끊었어요. 이 기기의 로컬 데이터는 그대로 유지됩니다.');
  renderSync();
}

function openSyncPopup() {
  syncPopupOpen = true;
  if (document.body.classList.contains('mobile-mode')) {
    if (syncPopup.parentElement !== document.body) document.body.appendChild(syncPopup);
    syncPopup.classList.add('mobile-sheet');
  } else if (syncWrap && syncPopup.parentElement !== syncWrap) {
    syncWrap.appendChild(syncPopup);
    syncPopup.classList.remove('mobile-sheet');
  }
  syncPopup.hidden = false;
  if (qPopupOpen) closeQuestionPopup();
  if (settingsPopup) settingsPopup.hidden = true;
  renderSync();
}
function closeSyncPopup() {
  syncPopupOpen = false;
  syncPopup.hidden = true;
  if (!document.body.classList.contains('mobile-mode') && syncWrap && syncPopup.parentElement !== syncWrap) {
    syncWrap.appendChild(syncPopup);
    syncPopup.classList.remove('mobile-sheet');
  }
}

syncBadge.addEventListener('click', (e) => {
  e.stopPropagation();
  if (syncPopupOpen) closeSyncPopup();
  else openSyncPopup();
});
syncPopup.addEventListener('click', (e) => e.stopPropagation());
$('#sync-popup-close').addEventListener('click', () => closeSyncPopup());
$('#sync-new-code').addEventListener('click', () => {
  const c = generateSyncCode();
  $('#sync-code-input').value = c;
  activateSync(c, { message: '새 동기화 코드를 만들었어요.' });
});
$('#sync-connect').addEventListener('click', () => {
  const c = extractSyncCode($('#sync-code-input').value);
  if (!c) {
    toast('동기화 코드 형식이 올바르지 않아요(8~64자 영문·숫자·- _).', 'warn');
    return;
  }
  activateSync(c, { message: '동기화 코드로 연결하는 중…' });
});
$('#sync-copy-link').addEventListener('click', async () => {
  let code = sync.getCode();
  if (!code) {
    code = generateSyncCode();
    $('#sync-code-input').value = code;
    activateSync(code, { message: '새 동기화 코드를 만들었어요.' });
  }
  const link = syncLinkFor(code);
  if (!link) {
    $('#sync-code-input').value = code;
    toast('이 환경에서는 링크 자동 복사가 안 돼요. 코드를 직접 복사해 주세요.', 'warn');
    return;
  }
  const ok = await copyText(link);
  if (ok) toast(`동기화 링크를 복사했어요 — ${link}`, 'success', { duration: 6500 });
  else {
    $('#sync-code-input').value = code;
    toast('링크 복사에 실패했어요. 코드 입력칸의 코드를 직접 복사해 주세요.', 'warn');
  }
});
$('#sync-disconnect').addEventListener('click', () => deactivateSync(false));
$('#settings-open-sync').addEventListener('click', () => {
  settingsPopup.hidden = true;
  openSyncPopup();
});

/* ----------------------------------------------------------------------------
   Canvas toolbar buttons
   -------------------------------------------------------------------------- */

$('#connect-type').addEventListener('change', (e) => {
  store.setConnectType(e.target.value);
  toast(`새 연결선 유형: ${EDGE_TYPES[e.target.value]} — 노드 오른쪽 점을 드래그해 연결하세요.`);
});
$('#btn-minimap').addEventListener('click', () => {
  store.setSetting('showMinimap', store.getState().canvas.showMinimap === false);
});
$('#btn-add-node').addEventListener('click', () => canvas.createNodeAtCenter());
$('#btn-auto-arrange').addEventListener('click', () => {
  const res = store.autoArrange({ sizes: canvas.getNodeSizes() });
  if (res) {
    canvas.fitView();
    toast(`자동 정렬: ${Object.keys(res.moved).length}개 노드 정돈 · 잠금 ${res.skipped.length}개 유지`, 'success');
  }
});
$('#btn-undo').addEventListener('click', () => {
  if (store.undo()) toast('실행 취소했어요.');
});
$('#btn-redo').addEventListener('click', () => {
  if (store.redo()) toast('다시 실행했어요.');
});
$('#zoom-out').addEventListener('click', () => canvas.zoomBy(1 / 1.15));
$('#zoom-in').addEventListener('click', () => canvas.zoomBy(1.15));
$('#zoom-fit').addEventListener('click', () => canvas.fitView());
$('#zoom-label').addEventListener('click', () => canvas.setZoom(1));

const SEL_ACTION_MAP = {
  lock: 'lockSelected',
  collapse: 'collapseSelected',
  group: 'groupSelected',
  'remove-node': 'removeNodesFromCanvas',
  'delete-data': 'deleteNodesData',
  'delete-edge': 'deleteEdges',
};
$('#canvas-area').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sel-action]');
  if (!b || b.disabled) return;
  const fnName = SEL_ACTION_MAP[b.dataset.selAction];
  if (!fnName) return;
  const acts = canvas.selectionActions();
  if (typeof acts[fnName] === 'function') acts[fnName]();
});

/* ----------------------------------------------------------------------------
   Global keyboard
   -------------------------------------------------------------------------- */

document.addEventListener('keydown', (e) => {
  const tag = (e.target && e.target.tagName) || '';
  const inField = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable);

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (searchOverlay.hidden) openSearch('');
    else closeSearch();
    return;
  }
  if (e.key === 'Escape') {
    if (!searchOverlay.hidden) {
      closeSearch();
      return;
    }
    if (!nlpHelpModal.hidden) {
      nlpHelpModal.hidden = true;
      return;
    }
    if (!confirmModal.hidden) {
      const s = takeConfirm();
      if (s && s.onCancel) s.onCancel();
      return;
    }
    if (syncPopupOpen) {
      closeSyncPopup();
      return;
    }
    if (qPopupOpen) {
      closeQuestionPopup();
      return;
    }
    if (!settingsPopup.hidden) {
      settingsPopup.hidden = true;
      return;
    }
    if (inlineEditor) {
      closeInlineEditor();
      return;
    }
    if (!inField && store.getState().settings.activeFilter) {
      store.setSetting('activeFilter', null);
      return;
    }
  }
  if (inField) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) {
      if (store.redo()) toast('다시 실행했어요.');
    } else if (store.undo()) toast('실행 취소했어요.');
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    if (store.redo()) toast('다시 실행했어요.');
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    openSearch('');
    return;
  }
  if (e.key === '?') {
    e.preventDefault();
    $('#nlp-help-btn').click();
    return;
  }
  // 캔버스 단축키 — 모바일 모드나 PC '오늘 보기'에서는 캔버스 단축키를 쓰지 않는다
  if (document.body.classList.contains('mobile-mode')) return;
  if (document.body.classList.contains('today-mode')) return;
  canvas.handleKey(e);
});
document.addEventListener('keyup', (e) => {
  canvas.handleKeyUp(e);
});

window.addEventListener('resize', () => {
  const saved = { ...store.getState().canvas.view };
  applyLayout();
  canvas.render();
  // 리사이즈 시 뷰포트 크기 변경 → 미니맵만 갱신
  void saved;
});

/* ----------------------------------------------------------------------------
   Render root & boot
   -------------------------------------------------------------------------- */

function renderAll() {
  applyLayout();
  renderSummary();
  canvas.render();
  renderLeft();
  updateBell();
  if (inlineEditor) refreshInlineEditor();
  if (settingsPopup && !settingsPopup.hidden) toggleMobile.checked = !!store.getState().settings.mobilePreview;
  if (qPopupOpen) renderQuestionPopup();
  renderSync();
  if (!$('#search-overlay').hidden) renderSearchResults(searchInput.value);
}

store.subscribe(() => {
  renderAll();
});

async function boot() {
  try {
    const saved = await adapter.load();
    if (saved && saved.version === 3 && saved.items) {
      // 예전 기본 데모 시드(21개 항목)가 사용자 편집 없이 남아 있으면 배너 없이 새 P2 시드(6항목)로 갱신한다.
      // 사용자 편집·추가·원문·답변이 하나라도 있으면 isLegacyDemoSeed 가 false → 저장본을 그대로 연다.
      const refreshed = migrateLegacyDemoSeed(saved, () => new Date());
      if (refreshed.migrated) {
        store.loadState(refreshed.state);
        await adapter.save(JSON.parse(JSON.stringify(store.getState())));
      } else {
        store.loadState(saved);
      }
    } else {
      await adapter.save(JSON.parse(JSON.stringify(store.getState())));
    }
  } catch (err) {
    console.warn('[PPLAN] IndexedDB load failed — 메모리 상태로 동작합니다.', err);
  }
  // Keep saved canvas membership intact. Items deliberately removed from the
  // canvas must not be recreated on every upgrade or first launch.
  const day=store.today(), freshDay=store.getState().settings.pcLastOpenDate!==day;
  if(freshDay){store.setSetting('activeFilter',null);store.setSetting('pcLastOpenDate',day);}
  renderAll();
  if(freshDay) canvas.fitView();

  // PC P0: 기존 코드 공유형 동기화는 자동 연결하지 않는다. 계정 기반 동기화는 후속 단계에서 검증한다.
  renderSync();
  // 초기 안내 (한 번만)
  try {
    if (!sessionStorage.getItem('lifeos-v3-welcomed')) {
      sessionStorage.setItem('lifeos-v3-welcomed', '1');
      const due = store.dueQuestions().length;
      toast(`PPLAN · 피플랜 — 제목을 클릭하면 완료 처리되고, 노드를 더블클릭하면 상세가 열립니다.${due ? ` AI 질문 ${due}개가 기다리고 있어요(🔔).` : ''}`, '', { duration: 6500 });
    }
  } catch (e) {
    /* sessionStorage 불가 시 무시 */
  }
  // 테스트/검증 훅 (브라우저 콘솔·자동 검증에서 사용)
  window.__lifeOS = {
    store,
    canvas,
    mobile,
    adapter,
    sync,
    seedInitialState,
    openInlineEditor,
    closeInlineEditor,
    applyInlinePatch,
    renderSummary,
    renderSync,
    renderToday,
    setPcView,
    setMobileTab,
    exportBackup,
    importBackupText,
    activateSync,
    deactivateSync,
    utf8: typeof TextEncoder !== 'undefined',
  };
}

boot();
