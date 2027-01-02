/*
 * PPLAN (피플랜) — app wiring
 *  (Life OS v3.0 프로토타입의 리스트+캔버스 구조를 계승)
 *  상단바(자연어 입력·검색·AI 알림센터·설정) + 좌측 요약 스트립/고정 리스트 + 우측 무한 캔버스 + 모바일 390px 뷰
 *  + 항목 속성 인라인 편집 패널(리스트 행·캔버스 노드·모바일 공용)
 */

import {
  createStore,
  createEmptyState,
  pcExecutionModel,
  pcFilterItems,
  pcTimeGroups,
  buildFilteredProjectModel,
  computeBranchNodePosition,
  createIndexedDbAdapter,
  seedInitialState,
  getChildrenIds,
  getParentIds,
  getProgress,
  findOpenNodePosition,
  addDaysStr,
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
  migrateDefaultSeedProjectType,
  buildUnifiedLeftModel,
  canvasAreaItems,
  projectRootOfItem,
  projectAncestorTitle,
  isProjectItem,
  canvasAreaOfItem,
  CANVAS_AREA_LABEL,
  buildBentoModel,
  bentoPostponePatch,
  bentoTodayPatch,
  bentoQuestionPrimary,
  BENTO_CARD_LABEL,
  shortMonthDay,
  effectiveDueAt,
  sortByLeftOrder,
  buildNotificationModel,
  NOTIF_STATUS_LABEL,
  notificationChoices,
  diffDays,
  normalizeUiFontScale,
  normalizeTheme,
  normalizeCanvasFilter,
  normalizeTodayLayout,
  DEFAULT_CANVAS_FILTER,
  UI_FONT_SCALES,
  getProjectProgress,
  keepVisibleByDoneFilter,
  isDoneHiddenByFilter,
  RECURRENCE_LABEL,
  isNoteSticky,
  duePeriodLabel,
} from './store.js?v=r17-20270102b';
import { attachBentoDrag, readBentoOrder, writeBentoOrder, readBentoLayout, writeBentoLayout, normalizeBentoLayout } from './bento.js?v=r17-20270102b';
import {
  createSyncController,
  createSupabaseBackend,
  loadSupabaseUmd,
  extractSyncCode,
  generateSyncCode,
  buildSyncLink,
} from './sync.js?v=r17-20270102b';
import { applyParsedInput, confirmPending, NLP_EXAMPLES, applyQuickAddInput, parseExternalTextLines, parseKoreanInput } from './nlp.js?v=r17-20270102b';
import { createCanvasController, SKIP_DELETE_CONFIRM_KEY } from './canvas.js?v=r17-20270102b';
import { createMobileView } from './mobile.js?v=r17-20270102b';
import { createHome41 } from './home41.js?v=r17-20270102b';
import { createMemoPanel } from './memo-panel.js?v=r17-20270102b';
import { twSyncMiniAnchor } from './timewidgets.js?v=r17-20270102b';

const $ = (sel) => document.querySelector(sel);
let homeController = null;
const esc = (s) =>
  String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* r47: 셀프테스트(?isolated=1|?selftest=1)는 격리된 로컬 상태에서만 실행한다 —
   실제 동기화 문서(jenyu_il5EkdWuucIH)로 픽스처가 올라가거나 사용자의 로컬 IndexedDB 를 건드리지 않도록
   별도 DB 이름 + 자동 동기화 연결 없음 + activateSync 차단. */
const AI_POC = new URLSearchParams(window.location.search || '').get('ai-poc') === '1';
const ISOLATED_TEST = AI_POC || (() => {
  try {
    const q = new URLSearchParams(window.location.search || '');
    return q.get('isolated') === '1' || q.get('selftest') === '1';
  } catch (e) {
    return false;
  }
})();
const adapter = createIndexedDbAdapter(AI_POC ? 'life-os-v3-db-ai-poc' : ISOLATED_TEST ? 'life-os-v3-db-selftest' : undefined);
const store = createStore({ adapter, now: () => new Date(), ...(AI_POC ? { initial: createEmptyState() } : {}) });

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
const TOAST_MS_DEFAULT = 1800;
let toastTimer = null;

function toast(message, type, opts) {
  const o = opts || {};
  // P5: 토스트는 최신 1개만 교체 표시(여러 개가 쌓여 하단을 가리지 않음) · 기본 표시 시간 단축(~1.8초)
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  toastContainer.innerHTML = '';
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
  const ms = o.duration || (o.actionLabel ? TOAST_MS_DEFAULT : 2000);
  toastTimer = setTimeout(() => {
    if (el.parentElement === toastContainer) el.remove();
    if (toastContainer.children.length === 0) toastTimer = null;
  }, ms);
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
  const st=store.getState();
  const result=projectRootOfItem(st,id)?.id || null;
  if(st.settings.pcActiveProject!==result) store.setSetting('pcActiveProject',result);
}
function requestToggle(id) {
  // P5: 완료 확인 모달 없이 즉시 완료(하위 작업 포함) — 실수했을 땐 Undo 토스트/Ctrl+Z 로 되돌린다.
  const st = store.getState(), item = st.items[id];
  if (!item || item.type === 'note') return;
  store.toggleDone(id);
}
const uiBridge = {
  toast,
  confirm: openConfirm,
  openInlineEditor: (itemId, source, nodeId) => openInlineEditor(itemId, source, nodeId),
  toggleDone: requestToggle,
  selectItem: selectActiveProject,
  onSelectItem: (itemId) => {
    if (!listState) return;
    const changed = listState.selectedItemId !== (itemId || null);
    listState.selectedItemId = itemId || null;
    if (!itemId) {
      if (changed && typeof renderLeft === 'function' && leftScroll) renderLeft();
      return;
    }
    const st = store.getState();
    if (!st.items[itemId]) return;
    // 4차 13절: 캔버스 노드 클릭 → 좌측 동일 항목 강조 + 화면 밖이면 스크롤 + 접힌 계층/영역 펼침
    const collapsedMap = Object.assign({}, st.settings.leftCollapsedProjects || {});
    let cur = itemId;
    const seen = new Set([cur]);
    let expandedMap = false;
    for (let g = 0; g < 32; g += 1) {
      const ps = getParentIds(st, cur);
      if (!ps.length) break;
      const p = ps[0];
      if (seen.has(p)) break;
      seen.add(p);
      if (collapsedMap[p]) { delete collapsedMap[p]; expandedMap = true; }
      cur = p;
    }
    if (expandedMap) store.setSetting('leftCollapsedProjects', collapsedMap);
    const mode = st.settings.pcListMode || 'project';
    if (mode === 'time' && isProjectItem(st.items[itemId])) {
      store.setSetting('pcListMode', 'project');
      return;
    }
    const areaKey = canvasAreaOfItem(st, itemId, store.today());
    const areaSecMap = { overdue: 'pc-overdue', today: 'pc-today', upcoming: 'pc-upcoming', undated: 'pc-undated' };
    const secKey = areaKey && areaSecMap[areaKey];
    if (secKey && listState.collapsedSections.has(secKey)) listState.collapsedSections.delete(secKey);
    if (changed || (secKey && areaSecMap[areaKey])) renderLeft();
    const doScroll = () => {
      const row = leftScroll && leftScroll.querySelector ? leftScroll.querySelector(`.row[data-item-id="${itemId}"]`) : null;
      if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
      return row;
    };
    let row = doScroll();
    if (!row && (st.settings.pcListMode || 'project') === 'time') {
      // 시간순 보기에 없는 항목(프로젝트 등)은 구조 탭으로 전환해 강조한다
      store.setSetting('pcListMode', 'project');
      return;
    }
    if (!row) {
      // 같은 탭인데 접힌 섹션에 있을 수 있어 한 번 더 펼쳐 시도
      if (secKey) listState.collapsedSections.delete(secKey);
      renderLeft();
      doScroll();
    }
  },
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
    quickAdd: (card, text) => quickAddFromCard(card, text),
  },
});

/* r15: 홈 화면 자유 배치 워크스페이스 — 고정 topbar/좌측 내비/요약/확인 필요 + 자유 위젯 7개 */
homeController = createHome41({
  store,
  ui: {
    toast,
    confirm: openConfirm,
    openInlineEditor,
    openItemOnCanvas,
    setPcView: (v) => setPcView(v),
    createStickyFromNote,
    openBell: (anchorEl) => openQuestionPopup(anchorEl || null),
    openSettings: (anchorEl) => toggleSettingsPopup(anchorEl || null),
    canvasDropTarget: null,
    onMemoDrop: () => {},
    onLocateMemo: locateMemoOnCanvas,
    organizeUnscheduledOnCanvas,
    getNodeSizes: () => (canvas && typeof canvas.getNodeSizes === 'function' ? canvas.getNodeSizes() : {}),
  },
});

/* r16: 캔버스 메모 패널 — 스틸블루 포스트잇, 캔버스로 끌어 포스트잇 배치·체크리스트 항목 작업 전환·노드 소속 */
const cvMemoPanelEl = $('#cv-memo-panel');
const cvMemoBodyEl = $('#cv-memo-body');
const cvMemoCloseBtn = $('#cv-memo-close');

function noteLines(memo) {
  return String(memo || '').split('\n');
}
function removeNoteChecklistLine(noteId, lineIdx) {
  const n = store.getState().items[noteId];
  if (!n) return;
  const lines = noteLines(n.memo);
  if (lineIdx < 0 || lineIdx >= lines.length) return;
  lines.splice(lineIdx, 1);
  store.updateItem(noteId, { memo: lines.join('\n') }, { label: '메모 항목을 작업으로 전환' });
}
function noteDropWorldRect(clientX, clientY) {
  // 화면 좌표 → 캔버스 월드 좌표 (캔버스 컨트롤러의 화면 변환 헬퍼가 있으면 사용)
  if (canvas.screenToWorld) return canvas.screenToWorld(clientX, clientY);
  return null;
}
function handleMemoDropToCanvas(info) {
  if (!info || !info.target) return;
  const t = info.target;
  if (info.kind === 'note') {
    const n = info.note || store.getState().items[info.noteId];
    if (!n || n.type !== 'note') return;
    const existing = store.getState().stickies[info.noteId];
    const w = typeof canvas.screenToWorld === 'function' ? canvas.screenToWorld(info.clientX, info.clientY) : null;
    if (existing && isNoteSticky(store.getState(), info.noteId)) {
      // r17 P0.1: 이미 캔버스에 배치된 메모 → 새 포스트잇을 만들지 않고 기존 포스트잇을 그 자리로 이동
      const patch = {};
      if (w) { patch.x = Math.round(w.x - (existing.w || 240) / 2); patch.y = Math.round(w.y - 24); }
      if (t.kind === 'node' && t.nodeId) patch.attachedNodeId = t.nodeId;
      store.placeNoteOnCanvas(info.noteId, patch, { label: '메모 포스트잇 이동' });
      canvas.render();
      if (canvasMemoPanel) canvasMemoPanel.render();
      if (homeController && homeController.memoPanel) homeController.memoPanel.render();
      if (canvas.focusSticky) canvas.focusSticky(info.noteId);
      if (toast) toast(`이미 배치된 메모예요 — 포스트잇을 새 위치로 옮겼어요${t.kind === 'node' ? ' · 노드에 소속' : ''}. (중복 생성 없음)`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); canvas.render(); } });
      return;
    }
    // 처음 배치: 같은 메모 항목(id)을 그대로 포스트잇으로 배치(내용 사본 없음)
    const patch = {};
    if (w) {
      const sz = { w: 240, h: 180 };
      patch.x = Math.round(w.x - sz.w / 2); patch.y = Math.round(w.y - 24);
      patch.w = sz.w; patch.h = sz.h;
    }
    if (t.kind === 'node' && t.nodeId) patch.attachedNodeId = t.nodeId;
    const st = store.placeNoteOnCanvas(info.noteId, patch, { label: '메모를 캔버스에 배치' });
    if (!st) return;
    canvas.render();
    if (canvasMemoPanel) canvasMemoPanel.render();
    if (homeController && homeController.memoPanel) homeController.memoPanel.render();
    if (canvas.focusSticky) canvas.focusSticky(st.id);
    if (toast) toast(`‘${n.title || '메모'}’을(를) 캔버스 포스트잇으로 배치했어요 — 메모 목록과 같은 원본이에요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); canvas.render(); } });
    return;
  }
  if (info.kind === 'item') {
    const text = String(info.text || '').trim();
    if (!text) return;
    store.beginBatch('메모 항목을 작업으로 전환');
    const created = store.addItem({ title: text, type: 'task', category: 'life', source: 'memo', memo: '', important: false }, { source: 'memo', label: '메모 항목을 작업으로 전환' });
    if (!created) { store.cancelBatch(); return; }
    // 드롭한 화면 좌표에 작업 노드 배치
    if (canvas.placeItemAtScreen) canvas.placeItemAtScreen(created.id, info.clientX, info.clientY);
    else if (canvas.createNodeAt) canvas.createNodeAt(info.clientX, info.clientY, { title: text, chain: false, label: '메모 항목을 작업으로' });
    removeNoteChecklistLine(info.noteId, info.lineIdx);
    store.endBatch();
    canvas.render();
    if (toast) toast(`체크리스트 항목을 작업 노드로 전환했어요${t.kind === 'node' ? ' · 노드 옆에 배치' : ''} — 체크리스트에서는 제거했어요.`, 'success', { actionLabel: '되돌리기', onAction: () => { store.undo(); canvas.render(); } });
  }
}

/**
 * r26: 홈 미정 위젯 '캔버스에서 정리 →' — 노드 캔버스로 전환하고 미정 위젯이 화면에 보이도록
 * 포커스·하이라이트만 한다. 작업(items·edges·nodes·stickies)이나 위젯 배치(homeWorkspace·canvas.workspace)는
 * 이동·복제·수정하지 않는다.
 */
function organizeUnscheduledOnCanvas() {
  if (pcView() !== 'canvas') store.setSetting('pcView', 'canvas');
  else applyLayout();
  const go = () => {
    canvas.render();
    if (canvas.focusUnscheduledWidget) canvas.focusUnscheduledWidget();
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(go));
  else go();
}

/** r17 P0.1: 메모 위치 아이콘 → 캔버스로 전환해 해당 포스트잇으로 이동 + 짧은 하이라이트 */
function locateMemoOnCanvas(noteId) {
  if (!isNoteSticky(store.getState(), noteId)) return;
  if (pcView() !== 'canvas') store.setSetting('pcView', 'canvas');
  const go = () => {
    canvas.render();
    if (canvas.focusSticky) canvas.focusSticky(noteId);
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(go));
  else go();
}

const canvasMemoPanel = cvMemoBodyEl ? createMemoPanel(cvMemoBodyEl, {
  store,
  surface: 'canvas',
  ui: {
    toast,
    canvasDropTarget: { visible: () => document.body.classList.contains('canvas-mode') },
    onMemoDrop: handleMemoDropToCanvas,
    onLocateMemo: locateMemoOnCanvas,
  },
}) : null;

if (cvMemoCloseBtn) cvMemoCloseBtn.addEventListener('click', () => {
  if (store.getState().settings.canvasMemoOpen) store.setSetting('canvasMemoOpen', false);
  else applyLayout();
});

function setCanvasPanel(which) {
  // 목록·메모 보조 패널은 서로 전환된다(캔버스 배율·좌표는 그대로 유지)
  const cur = store.getState().settings;
  if (which === 'list') {
    const next = !(cur.canvasListOpen && !cur.canvasMemoOpen);
    store.setSetting('canvasListOpen', next);
    if (next) store.setSetting('canvasMemoOpen', false);
  } else if (which === 'memo') {
    const next = !(cur.canvasMemoOpen && !cur.canvasListOpen);
    store.setSetting('canvasMemoOpen', next);
    if (next) store.setSetting('canvasListOpen', false);
  }
  applyLayout();
  if (which === 'memo' && store.getState().settings.canvasMemoOpen && canvasMemoPanel) canvasMemoPanel.render(true);
  // r17 P4.13: 패널 열기·닫기 직후 캔버스 가용 공간 재계산(배율·좌표는 유지)
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.render());
  else canvas.render();
}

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

const nlpResultEl = $('#nlp-result');
let nlpResultTimer = null;
function hideNlpResult() {
  if (nlpResultEl) nlpResultEl.hidden = true;
  if (nlpResultTimer) { clearTimeout(nlpResultTimer); nlpResultTimer = null; }
}
function showNlpResult(res) {
  if (!nlpResultEl) return;
  const add = (res.actions || []).find((a) => a.type === 'add' && a.ok && a.itemId);
  if (!add) { hideNlpResult(); return; }
  const it = store.getState().items[add.itemId];
  if (!it) { hideNlpResult(); return; }
  const today = store.today();
  let when;
  let cls;
  if (it.type === 'note') { when = '메모'; cls = 'note'; }
  else if (it.dueAt) {
    const d = it.dueAt;
    when = d === today ? `오늘 · ${d}` : `${d} 마감`;
    cls = d < today ? 'overdue' : d === today ? 'today' : 'scheduled';
  } else if (it.scheduledAt) { when = `${it.scheduledAt} 시작`; cls = 'scheduled'; }
  else { when = '날짜 미정'; cls = 'unscheduled'; }
  const rec = it.recurrence ? ` · ${it.recurrence === 'weekly' ? '매주' : it.recurrence === 'monthly' ? '매월' : '매일'} 반복` : '';
  nlpResultEl.innerHTML = `<span class="nlp-res-tag">방금 등록</span>
    <b class="nlp-res-title">${esc(it.title)}</b>
    <span class="nlp-res-when is-${cls}">${esc(when)}${esc(rec)}</span>
    <span class="nlp-res-actions">
      <button type="button" class="nlp-res-btn" data-nlp-res="edit" data-id="${esc(it.id)}">수정</button>
      <button type="button" class="nlp-res-btn" data-nlp-res="undo" data-id="${esc(it.id)}">되돌리기</button>
      <button type="button" class="nlp-res-close" data-nlp-res="close" aria-label="닫기">✕</button>
    </span>`;
  nlpResultEl.hidden = false;
  if (nlpResultTimer) clearTimeout(nlpResultTimer);
  nlpResultTimer = setTimeout(() => { nlpResultEl.hidden = true; }, 12000);
}
if (nlpResultEl) {
  nlpResultEl.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('[data-nlp-res]') : null;
    if (!btn) return;
    const kind = btn.dataset.nlpRes;
    if (kind === 'close') { hideNlpResult(); return; }
    if (kind === 'edit') {
      hideNlpResult();
      openInlineEditor(btn.dataset.id, 'today');
      return;
    }
    if (kind === 'undo') {
      hideNlpResult();
      store.undo();
      toast('방금 등록을 되돌렸어요.', 'success');
    }
  });
}

function handleNlpText(text) {
  const t = String(text || '').trim();
  if (!t) return;
  const pastBefore = store.historyLabels().past.length;
  const res = applyParsedInput(store, t, new Date());
  const pastAfter = store.historyLabels().past.length;
  const didMutate = pastAfter > pastBefore;
  nlpInput.value = '';
  if (!res.pendingConfirm.length && didMutate) showNlpResult(res);
  else hideNlpResult();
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
        (intent.dueAt ? ` (마감 ${intent.dueAt})` : intent.scheduledAt ? ` (마감 ${intent.scheduledAt})` : '') +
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
      ? `‘${intent.target}’ → ${intent.field === 'remindAt' ? '알림 시점' : '마감일'} ${intent.scheduledAt} (${intent.field === 'remindAt' ? '알림 시점만 변경' : '마감일 변경'})`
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
        `<div class="sr-group-title">알림 (${qs.length})</div>` +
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
  const due = effectiveDueAt(it);
  const meta = [CATEGORY_LABEL[it.category], STATUS_LABEL[it.status], due ? `마감 ${due}` : '']
    .filter(Boolean)
    .join(' · ');
  const icon = it.type === 'note' ? '✎' : it.status === 'done' ? '✓' : '○';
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
  renderLeft();
  const row = $(`#left-scroll .row[data-item-id="${itemId}"]`);
  if (row) row.scrollIntoView({ block: 'nearest' });
  // 15절 공통 Focus Navigation — 오늘 보기·검색·사이드바·알림 모두 같은 동작
  if (document.body.classList.contains('today-mode')) store.setSetting('pcView', 'canvas');
  const go = () => {
    const stNow = store.getState();
    if (canvasAreaOfItem(stNow, itemId, store.today()) !== 'projects') { canvas.focusItem(itemId); return; }
    const node = Object.values(stNow.canvas.nodes).find((n) => n.itemId === itemId);
    if (node) canvas.focusItem(itemId);
    else {
      placeItemOnCanvas(itemId);
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.focusItem(itemId));
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
  else go();
}

$('#search-open').addEventListener('click', () => openSearch(''));

/* ----------------------------------------------------------------------------
   r23: 어디서든 자연어 빠른 입력 모달 (Ctrl+F / Cmd+F)
   - 브라우저 기본 찾기(Ctrl+F)를 막고 홈·캔버스·도킹·입력칸 안에서도 즉시 뜬다.
   - 저장은 상단 #nlp-form 과 같은 handleNlpText(applyParsedInput → store.addItem) 경로.
   - 입력 중에는 parseKoreanInput(부수효과 없음)으로 날짜·프로젝트·분류 배지를 미리 보여 준다.
   -------------------------------------------------------------------------- */

const qiOverlay = $('#quick-input-overlay');
const qiForm = $('#quick-input-form');
const qiInput = $('#quick-input');
const qiPreview = $('#quick-input-preview');
let qiOpen = false;
let qiPrevFocus = null;

function qiBadge(text, cls) {
  return `<span class="qi-badge${cls ? ' ' + cls : ''}">${esc(text)}</span>`;
}

function qiDateLabel(dateStr, field, period) {
  const periodText = period && duePeriodLabel({ dueAt: dateStr, duePeriod: period }, store.today());
  if (periodText) return `${periodText}에 완료`;
  const diff = diffDays(store.today(), dateStr);
  const md = shortMonthDay(dateStr);
  let rel = '';
  if (diff === 0) rel = '오늘 ';
  else if (diff === 1) rel = '내일 ';
  else if (diff === -1) rel = '어제 ';
  else if (diff > 1 && diff <= 7) rel = `${diff}일 뒤 `;
  const suffix = field === 'start' ? '시작' : '마감';
  return `${rel}${suffix} · ${md}`;
}

// store.addItem 의 NLP 프로젝트 매칭과 같은 규칙: 하위가 있는 루트 작업(=프로젝트) 이름이 제목에 정확히 하나 명시될 때만
function qiProjectFor(title) {
  const state = store.getState();
  const roots = Object.values(state.items).filter(
    (i) => i && i.type === 'task' && i.status !== 'archived' && getParentIds(state, i.id).length === 0 && getChildrenIds(state, i.id).length > 0
  );
  const explicit = roots.filter((r) => title.includes(r.title));
  return explicit.length === 1 ? explicit[0] : null;
}

function qiPreviewHtml(text) {
  const state = store.getState();
  const parsed = parseKoreanInput(text, { today: store.today(), now: new Date(), state });
  const intents = (parsed && parsed.intents) || [];
  return intents
    .map((intent) => {
      if (intent.kind === 'add') {
        const badges = [];
        const typeLabel = intent.itemType === 'note' ? '메모' : intent.category === 'shopping' ? '장보기' : '할 일';
        badges.push(qiBadge(typeLabel, 'is-accent'));
        if (intent.itemType !== 'note') {
          const proj = qiProjectFor(String(intent.title || ''));
          if (proj) badges.push(qiBadge(`프로젝트 · ${proj.title}`, 'is-project'));
          else if (intent.category && intent.category !== 'life' && intent.category !== 'shopping' && CATEGORY_LABEL[intent.category]) badges.push(qiBadge(CATEGORY_LABEL[intent.category], ''));
        }
        if (intent.dueAt) badges.push(qiBadge(qiDateLabel(intent.dueAt, 'due', intent.duePeriod), 'is-date'));
        if (intent.scheduledAt) badges.push(qiBadge(qiDateLabel(intent.scheduledAt, 'start'), 'is-date'));
        if (intent.remindAt) badges.push(qiBadge(`${shortMonthDay(String(intent.remindAt).slice(0, 10))} 알림`, 'is-date'));
        if (intent.recurrence) badges.push(qiBadge(intent.recurrence === 'weekly' ? '매주 반복' : intent.recurrence === 'monthly' ? '매월 반복' : '매일 반복', ''));
        if (intent.important) badges.push(qiBadge('중요', 'is-important'));
        if (intent.needsConfirm) badges.push(qiBadge(intent.confirmReason === 'duplicate' ? '비슷한 항목 있음 · 확인 후 추가' : '확인 후 추가', 'is-warn'));
        if (!intent.dueAt && !intent.scheduledAt && !intent.remindAt && !intent.recurrence && intent.itemType !== 'note' && intent.category !== 'shopping') badges.push(qiBadge('날짜 미정', 'is-muted'));
        return `<div class="qi-row" data-qi-kind="add"><span class="qi-title">${esc(intent.title || intent.raw || '')}</span>${badges.join('')}</div>`;
      }
      if (intent.kind === 'complete') {
        return `<div class="qi-row" data-qi-kind="complete">${qiBadge('완료 처리', 'is-accent')}<span class="qi-title">${esc(intent.target || intent.raw || '')}</span></div>`;
      }
      if (intent.kind === 'reschedule') {
        const when = intent.scheduledAt ? qiBadge(`${shortMonthDay(intent.scheduledAt)} ${intent.field === 'remindAt' ? '알림' : intent.field === 'dueAt' ? '마감' : '시작'}`, 'is-date') : '';
        return `<div class="qi-row" data-qi-kind="reschedule">${qiBadge('일정 변경', 'is-accent')}<span class="qi-title">${esc(intent.target || '')}</span>${when}</div>`;
      }
      if (intent.kind === 'delete') {
        return `<div class="qi-row" data-qi-kind="delete">${qiBadge('삭제 · 확인 후', 'is-warn')}<span class="qi-title">${esc(intent.target || intent.raw || '')}</span></div>`;
      }
      if (intent.kind === 'query') {
        return `<div class="qi-row" data-qi-kind="query">${qiBadge('조회', 'is-accent')}<span class="qi-title">${esc(intent.label || intent.raw || '')}</span></div>`;
      }
      if (intent.kind === 'searchNotes') {
        return `<div class="qi-row" data-qi-kind="searchNotes">${qiBadge('메모 검색', 'is-accent')}<span class="qi-title">${esc(intent.terms || intent.raw || '')}</span></div>`;
      }
      return `<div class="qi-row" data-qi-kind="unknown">${qiBadge('해석 안 됨', 'is-warn')}<span class="qi-title">${esc(intent.raw || '')}</span></div>`;
    })
    .join('');
}

function renderQuickPreview() {
  if (!qiPreview || !qiInput) return;
  const text = String(qiInput.value || '').trim();
  if (!text) {
    qiPreview.hidden = true;
    qiPreview.innerHTML = '';
    return;
  }
  qiPreview.innerHTML = qiPreviewHtml(text);
  qiPreview.hidden = !qiPreview.innerHTML;
  if (qiOpen) positionQuickInput();
}

// r39: 마지막 마우스 커서 좌표 추적 (터치/미이동 시 null → 기존처럼 중앙 상단)
let qiPointerX = null;
let qiPointerY = null;
if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('pointermove', (e) => {
    if (!e || e.pointerType === 'touch') return;
    qiPointerX = e.clientX;
    qiPointerY = e.clientY;
  }, { passive: true });
}
function positionQuickInput() {
  const panel = qiForm;
  if (!qiOverlay || !panel) return;
  if (qiPointerX == null || qiPointerY == null) {
    // 기본값: 화면 중앙 상단 (qi-overlay 기본 CSS)
    qiOverlay.style.padding = '';
    qiOverlay.style.alignItems = '';
    qiOverlay.style.justifyContent = '';
    panel.style.position = '';
    panel.style.left = '';
    panel.style.top = '';
    panel.style.margin = '';
    return;
  }
  const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
  const vh = window.innerHeight || document.documentElement.clientHeight || 800;
  const pw = panel.offsetWidth || 640;
  const ph = panel.offsetHeight || 120;
  const margin = 14;
  let left = qiPointerX - pw / 2;
  let top = qiPointerY + 16;
  left = Math.max(margin, Math.min(vw - pw - margin, left));
  top = Math.max(margin, Math.min(vh - ph - margin, top));
  qiOverlay.style.padding = '0';
  qiOverlay.style.alignItems = 'flex-start';
  qiOverlay.style.justifyContent = 'flex-start';
  panel.style.position = 'absolute';
  panel.style.left = Math.round(left) + 'px';
  panel.style.top = Math.round(top) + 'px';
  panel.style.margin = '0';
}

function openQuickInput() {
  if (!qiOverlay || !qiInput) return;
  if (searchOverlay && !searchOverlay.hidden) closeSearch();
  if (!qiOpen) {
    const ae = document.activeElement;
    qiPrevFocus = ae && ae !== document.body && ae !== qiInput ? ae : null;
  }
  qiOpen = true;
  qiOverlay.hidden = false;
  document.body.classList.add('qi-open');
  renderQuickPreview();
  positionQuickInput();
  try { qiInput.focus({ preventScroll: true }); } catch (e) { qiInput.focus(); }
  if (qiInput.value) qiInput.select();
  setTimeout(() => {
    if (qiOpen && document.activeElement !== qiInput) {
      try { qiInput.focus({ preventScroll: true }); } catch (e) { qiInput.focus(); }
    }
  }, 0);
}

function closeQuickInput(opts) {
  if (!qiOverlay) return;
  const o = opts || {};
  const wasOpen = qiOpen;
  qiOpen = false;
  qiOverlay.hidden = true;
  document.body.classList.remove('qi-open');
  if (qiInput) qiInput.value = '';
  if (qiPreview) { qiPreview.hidden = true; qiPreview.innerHTML = ''; }
  const prev = qiPrevFocus;
  qiPrevFocus = null;
  if (wasOpen && !o.noRestore && prev && prev.isConnected && typeof prev.focus === 'function') {
    try { prev.focus({ preventScroll: true }); } catch (e) { try { prev.focus(); } catch (e2) { /* 무시 */ } }
  }
}

function submitQuickInput() {
  if (!qiInput) return;
  const text = String(qiInput.value || '').trim();
  if (!text) { closeQuickInput(); return; }
  // 중복 등 확인 모달이 이 위에 뜨도록 먼저 닫고, 상단 자연어 입력과 같은 경로로 저장한다.
  closeQuickInput({ noRestore: true });
  handleNlpText(text);
}

if (qiForm && qiInput) {
  qiForm.addEventListener('submit', (e) => {
    e.preventDefault();
    submitQuickInput();
  });
  qiInput.addEventListener('input', () => renderQuickPreview());
  qiInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeQuickInput();
    }
  });
}
if (qiOverlay) {
  qiOverlay.addEventListener('click', (e) => {
    if (e.target === qiOverlay) closeQuickInput();
    const closeBtn = e.target && e.target.closest ? e.target.closest('[data-qi-close]') : null;
    if (closeBtn) closeQuickInput();
  });
}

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
let rowTitleClickTimer = null;
let sidebarQuickAdd = null; // { target: 'pc-today' | 'pc-upcoming' | 'pc-undated' | 'tasks' | 'projects' | 'notes' | 'project:<id>' }
const SEC_QUICK_PLACEHOLDER = {
  'pc-overdue': '기한 초과 작업 추가 후 Enter (지난 날짜)',
  'pc-today': '오늘 작업 추가 후 Enter',
  'pc-upcoming': '예정 작업 추가 후 Enter (날짜 없으면 내일)',
  'pc-undated': '미정 작업 추가 후 Enter',
  tasks: '미정 작업 추가 후 Enter',
  projects: '새 프로젝트 이름 입력 후 Enter',
  notes: '메모 · 장보기 추가 후 Enter',
};
function secAddBtnHtml(target, label) {
  return `<button type="button" class="sec-add-btn" data-sec-add="${esc(target)}" title="${esc(label)} 추가" aria-label="${esc(label)} 추가">＋</button>`;
}
function secQuickFormHtml(target) {
  if (!sidebarQuickAdd || sidebarQuickAdd.target !== target) return '';
  const targetLabel = target.indexOf('project:') === 0 ? '하위 작업' : target;
  const ph = target.indexOf('project:') === 0 ? '하위 작업 추가 후 Enter' : (SEC_QUICK_PLACEHOLDER[target] || '추가할 내용 입력 후 Enter');
  return `<form class="sec-quick-form" data-sec-quick-form="${esc(target)}" autocomplete="off">
    <input type="text" class="sec-quick-input" data-sec-quick-input="${esc(target)}" placeholder="${esc(ph)}" aria-label="${esc(ph)}" />
    <button type="submit" class="sec-quick-submit" title="추가 (Enter)">추가</button>
    <button type="button" class="sec-quick-cancel" data-sec-quick-cancel="1" title="취소 (Esc)" aria-label="취소">✕</button>
  </form>`;
}
function startRowRename(itemId) {
  const st = store.getState();
  if (!st.items[itemId]) return;
  if (rowTitleClickTimer) { clearTimeout(rowTitleClickTimer); rowTitleClickTimer = null; }
  sidebarQuickAdd = null;
  listState.renamingId = itemId;
  listState.selectedItemId = itemId;
  renderLeft();
  const inp = leftScroll.querySelector(`[data-rename-input="${itemId}"]`);
  if (inp) {
    inp.focus();
    inp.select();
  }
}
/** r18: 목록 행 휴지통 → 삭제(하위가 있으면 함께) · 되돌리기 토스트 */
function deleteItemFromList(itemId) {
  const st = store.getState();
  const it = st.items[itemId];
  if (!it) return;
  if (listState.renamingId === itemId) listState.renamingId = null;
  if (listState.selectedItemId === itemId) listState.selectedItemId = null;
  const kids = getChildrenIds(st, itemId);
  const n = store.deleteItems([itemId], { label: '삭제', withDescendants: kids.length > 0 });
  if (!n) return;
  renderLeft();
  toast(kids.length ? `‘${it.title}’ 및 하위 ${kids.length}개를 삭제했어요.` : `‘${it.title}’을(를) 삭제했어요.`, 'success', {
    actionLabel: '되돌리기',
    onAction: () => { store.undo(); renderLeft(); },
  });
}
function canvasOpenWorldStart() {
  const v = store.getState().canvas.view;
  const vp = $('#canvas-viewport').getBoundingClientRect();
  return {
    x: Math.round((vp.width / 2 - v.panX) / v.zoom - 166),
    y: Math.round((vp.height / 2 - v.panY) / v.zoom - 60),
  };
}
function sidebarPlaceNewNode(itemId) {
  const s2 = store.getState();
  if (Object.values(s2.canvas.nodes).some((n) => n.itemId === itemId)) return;
  const p0 = canvasOpenWorldStart();
  const pos = findOpenNodePosition(s2, p0.x, p0.y);
  store.placeOnCanvas(itemId, pos.x, pos.y, { label: '빠른 추가' });
}
function sidebarQuickAddSubmit(target, rawValue) {
  const raw = String(rawValue == null ? '' : rawValue).replace(/\r\n?/g, '\n').trim();
  if (!raw) return { ok: false };
  const st0 = store.getState();
  const today = store.today();
  const tomorrow = addDaysStr(today, 1);
  const created = [];
  let projectId = null;
  let kind = target;
  if (String(target).indexOf('project:') === 0) {
    kind = 'project-child';
    projectId = String(target).slice(8);
  }
  store.beginBatch('빠른 추가');
  try {
    if (kind === 'project-child') {
      if (!st0.items[projectId]) return { ok: false, created };
      const parentNode = Object.values(st0.canvas.nodes).find((n) => n.itemId === projectId);
      for (const line of raw.split('\n').map((x) => x.trim()).filter(Boolean)) {
        const r = store.addSubtask(projectId, line);
        if (!r || !r.ok || !r.item) continue;
        const s2 = store.getState();
        const pos = parentNode ? computeBranchNodePosition(s2, parentNode.id) : findOpenNodePosition(s2, canvasOpenWorldStart().x, canvasOpenWorldStart().y);
        if (pos) store.placeOnCanvas(r.item.id, pos.x, pos.y, { label: '하위 작업 추가' });
        created.push(r.item);
      }
      if (created.length && typeof store.reflowArea === 'function') store.reflowArea('projects', { sizes: typeof canvas !== 'undefined' && canvas.getNodeSizes ? canvas.getNodeSizes() : {} });
      return { ok: created.length > 0, created };
    }
    if (kind === 'projects') {
      const it = store.addItem({ title: raw, type: 'task', category: 'project', source: 'manual' }, { label: '프로젝트 추가' });
      sidebarPlaceNewNode(it.id);
      if (typeof store.reflowArea === 'function') store.reflowArea('projects', { sizes: typeof canvas !== 'undefined' && canvas.getNodeSizes ? canvas.getNodeSizes() : {} });
      created.push(it);
      return { ok: true, created };
    }
    if (kind === 'notes') {
      const it = store.addItem({ title: raw, type: 'note', category: 'shopping', source: 'manual' }, { label: '메모 추가' });
      sidebarPlaceNewNode(it.id);
      created.push(it);
      return { ok: true, created };
    }
    if (kind === 'tasks') kind = 'undated';
    const lines = parseExternalTextLines(raw, { today });
    for (const line of lines) {
      const title = String(line.title || '').trim();
      if (!title) continue;
      let dueAt = null;
      if (kind === 'pc-today') dueAt = line.dueAt || today;
      else if (kind === 'pc-upcoming') dueAt = line.dueAt || tomorrow;
      else if (kind === 'pc-overdue') dueAt = line.dueAt && line.dueAt < today ? line.dueAt : addDaysStr(today, -1);
      else dueAt = null;
      const cat = line.category && CATEGORY_LABEL[line.category] ? line.category : 'life';
      const it = store.addItem(
        { title, type: 'task', category: cat, dueAt, scheduledAt: null, source: 'manual' },
        { label: '빠른 추가' }
      );
      if (it) {
        sidebarPlaceNewNode(it.id);
        created.push(it);
        if (typeof store.reflowArea === 'function') {
          const ak = canvasAreaOfItem(store.getState(), it.id, today);
          if (ak) store.reflowArea(ak, { sizes: typeof canvas !== 'undefined' && canvas.getNodeSizes ? canvas.getNodeSizes() : {} });
        }
      }
    }
    return { ok: created.length > 0, created };
  } finally {
    store.endBatch();
  }
}
function focusSidebarQuickInput() {
  if (!sidebarQuickAdd || !leftScroll || !leftScroll.querySelector) return;
  const qi = leftScroll.querySelector(`[data-sec-quick-input="${sidebarQuickAdd.target}"]`);
  if (qi && qi.focus) qi.focus();
}
/** renderLeft 로 목록이 다시 그려진 직후에도 인라인 입력칸(제목 수정·섹션 ＋) 포커스를 유지 */
function restoreLeftInputFocus() {
  if (!leftScroll || typeof leftScroll.querySelector !== 'function') return;
  const active = typeof document !== 'undefined' ? document.activeElement : null;
  if (listState.renamingId) {
    const inp = leftScroll.querySelector(`[data-rename-input="${listState.renamingId}"]`);
    if (inp && typeof inp.focus === 'function' && active !== inp) {
      inp.focus();
      if (inp.setSelectionRange) {
        try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (err) { /* 무시 */ }
      }
    }
    return;
  }
  if (sidebarQuickAdd) {
    const qi = leftScroll.querySelector(`[data-sec-quick-input="${sidebarQuickAdd.target}"]`);
    if (qi && typeof qi.focus === 'function' && active !== qi) qi.focus();
  }
}
function submitSidebarQuickForm(form) {
  if (!form) return;
  const target = form.dataset.secQuickForm || (sidebarQuickAdd && sidebarQuickAdd.target);
  const inp = form.querySelector('[data-sec-quick-input]');
  const val = inp ? inp.value : '';
  const res = sidebarQuickAddSubmit(target, val);
  sidebarQuickAdd = null;
  renderLeft();
  if (res && res.ok && res.created && res.created.length) {
    const names = res.created.map((it) => `‘${it.title}’`).join(', ');
    toast(`${names} 추가했어요.`, 'success', {
      actionLabel: '되돌리기',
      onAction: () => {
        store.undo();
        toast('방금 추가를 되돌렸어요.');
      },
    });
  }
}

function rowHtml(item, opts) {
  const o = opts || {};
  const st = store.getState();
  const today = store.today();
  const kids = Array.isArray(o.nestedKids) ? o.nestedKids : getChildrenIds(st, item.id);
  const isParent = kids.length > 0;
  const isNote = item.type === 'note';
  const isEvent = item.type === 'event';
  const done = item.status === 'done';
  const collapsed = isParent && (listState.collapsedParents.has(item.id) || !!(st.settings.leftCollapsedProjects || {})[item.id]);
  const progress = isParent ? getProgress(st, item.id) : null;
  const di = leftDateBadge(item, today);
  const depthCls = o.depth === 1 ? ' row-sub' : o.depth === 2 ? ' row-sub2' : '';
  const compact = !!o.compact;
  const cls = ['row', depthCls, done ? 'is-done' : '', item.status === 'optional' ? 'is-optional' : item.status === 'archived' ? 'is-archived' : '', listState.selectedItemId === item.id ? 'selected' : '']
    .filter(Boolean)
    .join(' ');

  let caret;
  if (isParent) {
    caret = `<button type="button" class="row-caret" data-row-caret="${item.id}" title="${collapsed ? '펼치기' : '접기'}" aria-label="하위 작업 ${collapsed ? '펼치기' : '접기'}">${collapsed ? '▸' : '▾'}</button>`;
  } else if (compact) {
    caret = '';
  } else {
    caret = `<span class="row-caret-spacer"></span>`;
  }

  let check;
  if (isNote) check = `<span class="row-check" style="visibility:hidden" aria-hidden="true"></span>`;
  // P5: 일정(event)도 할 일과 같은 동그라미 완료 체크 버튼으로 통일 — 클릭해 완료/해제할 수 있다.
  else check = `<button type="button" class="row-check${done ? ' on' : ''}" data-row-check="${item.id}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : (isEvent ? '일정 완료 처리' : '완료 처리')}">${done ? '✓' : ''}</button>`;

  let title;
  if (listState.renamingId === item.id) {
    title = `<input class="row-rename-input" data-rename-input="${item.id}" type="text" value="${esc(item.title)}" aria-label="제목 수정" />`;
  } else {
    title = `<span class="row-title" data-row-title="${item.id}" title="${esc(item.title)}${o.parentTitle ? ' — ' + esc(o.parentTitle) : ''}">${esc(item.title)}</span>`;
  }

  const progressPill = progress && !o.hideProgress ? `<span class="row-progress" title="말단 작업 기준 진행률 ${progress.pct == null ? '집계 제외' : progress.pct + '%'}">${progress.total ? `${progress.done}/${progress.total}` : '제외'}</span>` : '';
  const star = item.important || !compact ? `<button type="button" class="row-star${item.important ? ' on' : ''}" data-row-star="${item.id}" title="중요 ${item.important ? '해제' : '표시'}" aria-label="중요 표시">★</button>` : '';
  const date = di ? `<span class="row-date ${di.cls}" title="${esc(di.title)}">${esc(di.text)}</span>` : '';
  // r18: 모든 행(프로젝트별 보기의 압축 행 포함)에 연필·휴지통을 나란히 — 평소 숨김, 행 호버·포커스 시 표시
  const editBtn = `<button type="button" class="row-edit" data-row-edit="${item.id}" title="제목 수정" aria-label="제목 수정">✎</button>`;
  const delBtn = `<button type="button" class="row-del" data-row-del="${item.id}" title="삭제" aria-label="삭제"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 7h14M9 7V4.8h6V7M7 7l1 13h8l1-13M10.5 10.5v6M13.5 10.5v6"/></svg></button>`;
  const openBtn = compact ? '' : `<button type="button" class="row-canvas-btn" data-row-open="${item.id}" title="캔버스에 노드로 올리기">⤢</button>`;

  return `<div class="${cls}" data-item-id="${item.id}" data-status="${item.status}" draggable="false" role="listitem">${caret}${check}${title}${progressPill}${o.parentTitle ? `<span class="row-tag">${esc(o.parentTitle)}</span>` : ''}${star}${date}<span class="row-acts">${editBtn}${delBtn}</span>${openBtn}${o.extraBtn || ''}</div>`;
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
      ${o.noAdd ? '' : secAddBtnHtml(key, LEFT_LIST_BLOCKS[key])}
    </div>
    ${o.noAdd ? '' : secQuickFormHtml(key)}
    ${collapsed ? '' : `<div class="lblock-body" role="list">${rowsHtml}</div>`}
  </section>`;
}

function projectHtml(proj, opts) {
  const o = opts || {};
  const p = proj.item;
  const collapsed = !!((store.getState().settings.leftCollapsedProjects || {})[p.id]);
  const pr = proj.progress || { done: 0, total: 0, pct: null };
  const pct = pr.pct == null ? 0 : pr.pct;
  const hasKids = proj.children && proj.children.length > 0;
  const label = pr.total > 0 ? `${pr.done}/${pr.total} · ${pr.pct || 0}%` : '0/0 · 0%';
  let html = `<div class="proj-item${p.status === 'done' ? ' is-done' : ''}" data-proj-id="${p.id}">`;  html += rowHtml(p, { hideProgress: true, compact: true, extraBtn: o.noAdd ? '' : secAddBtnHtml('project:' + p.id, '하위 작업') });
  html += o.noAdd ? '' : secQuickFormHtml('project:' + p.id);
  html += `<div class="proj-progress">
    <span class="proj-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(p.title)} 진행률 ${pr.pct == null ? '집계 제외' : pct + '%'}"><span class="proj-bar-fill" style="width:${pct}%"></span></span>
    <span class="proj-pct" title="말단 작업 기준 진행률">${esc(label)}</span>
  </div>`;
  if (!collapsed && proj.children.length) {
    html += `<div class="proj-kids" role="group" aria-label="${esc(p.title)} 하위 작업">` + proj.children.map((c) => rowHtml(c.item, { depth: c.depth, hideProgress: c.depth > 1, compact: true })).join('') + `</div>`;
  }
  html += '</div>';
  return html;
}

function areaRowHtml(item) {
  const st = store.getState();
  const nodeIds = new Set(Object.values(st.canvas.nodes).map((n) => n.itemId));
  const nestedKids = getChildrenIds(st, item.id)
    .map((id) => st.items[id])
    .filter((c) => c && c.status !== 'archived' && c.status !== 'cancelled' && !nodeIds.has(c.id));
  let html = rowHtml(item, { nestedKids, compact: true });
  const collapsed = nestedKids.length > 0 && listState.collapsedParents.has(item.id);
  if (nestedKids.length && !collapsed) html += nestedKids.map((c) => rowHtml(c, { depth: 1, compact: true })).join('');
  return html;
}

const LEFT_AREA_LABEL = { overdue: '기한 초과', today: '오늘', upcoming: '예정', undated: '미정' };
const LEFT_AREA_KEY = { overdue: 'pc-overdue', today: 'pc-today', upcoming: 'pc-upcoming', undated: 'pc-undated' };

function leftAreaSection(areaKey, label, count, bodyHtml, opts) {
  const o = opts || {};
  const secKey = LEFT_AREA_KEY[areaKey];
  const collapsed = listState.collapsedSections.has(secKey);
  return `<section class="lblock lblock-area lblock-area-${areaKey}" data-list-block="${areaKey}">
    <div class="lblock-head area-head">
      <button type="button" class="time-heading lblock-title" data-sec-toggle="${secKey}" aria-expanded="${!collapsed}"><span class="time-chevron">${collapsed ? '▸' : '▾'}</span><span class="area-head-label">${esc(label)}</span><span class="time-count">${count}</span></button>
      ${o.noAdd ? '' : secAddBtnHtml(secKey, label)}
    </div>
    ${o.noAdd ? '' : secQuickFormHtml(secKey)}
    ${collapsed ? '' : `<div class="lblock-body" role="list">${bodyHtml}</div>`}
  </section>`;
}

function projectSectionHtml(model, opts) {
  const o = opts || {};
  const collapsed = listState.collapsedSections.has('projects');
  const projectsHtml = model.projects.map((proj) => projectHtml(proj, { noAdd: o.noAdd })).join('');
  return `<section class="lblock lblock-area lblock-area-projects lblock-projects" data-list-block="projects">
    <div class="lblock-head area-head">
      <button type="button" class="time-heading lblock-title" data-sec-toggle="projects" aria-expanded="${!collapsed}"><span class="time-chevron">${collapsed ? '▸' : '▾'}</span><span class="area-head-label">프로젝트</span><span class="time-count">${model.projects.length}</span></button>
      ${o.noAdd ? '' : secAddBtnHtml('projects', '프로젝트')}
    </div>
    ${o.noAdd ? '' : secQuickFormHtml('projects')}
    ${collapsed ? '' : `<div class="lblock-body" role="list">${projectsHtml}</div>`}
  </section>`;
}

function renderUnifiedLeft(st, today, rows, bannerHtml) {
  const filtered = Array.isArray(rows);
  const model = buildUnifiedLeftModel(st, today, filtered ? rows : null);
  const noAdd = filtered;
  const parts = [];
  if (bannerHtml) parts.push(bannerHtml);
  parts.push(projectSectionHtml(model, { noAdd }));
  const prior = model.overdue.length ? '<div class="area-prior-label">이전 미완료 ' + model.overdue.length + '</div>' + model.overdue.map(areaRowHtml).join('') : '';
  parts.push(leftAreaSection('today', LEFT_AREA_LABEL.today, canvasAreaItems(model, 'today').length, model.today.map(areaRowHtml).join('') + prior, { noAdd }));
  parts.push(leftAreaSection('upcoming', LEFT_AREA_LABEL.upcoming, model.upcoming.length, model.upcoming.map(areaRowHtml).join(''), { noAdd }));
  parts.push(leftAreaSection('undated', LEFT_AREA_LABEL.undated, model.undated.length, model.undated.map(areaRowHtml).join(''), { noAdd }));
  if (filtered && !model.projects.length && !model.overdue.length && !model.today.length && !model.upcoming.length && !model.undated.length) {
    parts.push('<div class="sec-empty">조건에 맞는 항목이 없어요.</div>');
  }
  return parts.join('');
}

function renderLeft() {
  const st = store.getState();
  const today = store.today();
  const all = Object.values(st.items);
  const filter = st.settings.activeFilter;
  const isTimeTab = (st.settings.pcListMode || 'project') === 'time';
  $('#list-time').setAttribute('aria-pressed', String(isTimeTab));
  $('#list-project').setAttribute('aria-pressed', String(!isTimeTab));
  const timeSection = (key, label, list, opts) => {
    const o = opts || {};
    const collapsed = listState.collapsedSections.has(key);
    return `<section class="lblock lblock-time lblock-area-${key.replace('pc-', '')}"><div class="sec-head-row"><button type="button" class="time-heading" data-sec-toggle="${key}" aria-expanded="${!collapsed}"><span class="time-chevron">${collapsed ? '▸' : '▾'}</span>${label}<span class="time-count">${list.length}</span></button>${o.noAdd ? '' : secAddBtnHtml(key, label)}</div>${o.noAdd ? '' : secQuickFormHtml(key)}${collapsed ? '' : `<div role="list">${list.map((it) => rowHtml(it, { hideProgress: true, parentTitle: projectAncestorTitle(st, it.id) || undefined })).join('') || '<p class="time-empty">없음</p>'}</div>`}</section>`;
  };

  // ---- 필터가 적용된 경우 (필터 유지 + 현재 탭 구조) ----
  if (filter) {
    let rows = [];
    let label = filter.label || '필터';
    const pcRows = pcFilterItems(st, today);
    if (pcRows !== null) rows = pcRows;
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
    rows = sortByLeftOrder(rows, st.settings.leftOrder);
    const banner = `<div class="filter-banner"><span title="${esc(label)}">${esc(label)} · ${rows.length}개</span><button type="button" data-filter-clear="1" title="필터 해제 (Esc)" aria-label="필터 해제">✕</button></div>`;
    if (isTimeTab) {
      const groups = pcTimeGroups(rows, today);
      const vis = (list) => list.filter((it) => keepVisibleByDoneFilter(st, it));
      const sections = [
        ['pc-overdue', LEFT_AREA_LABEL.overdue, vis(groups.overdue)],
        ['pc-today', LEFT_AREA_LABEL.today, vis(groups.today)],
        ['pc-upcoming', LEFT_AREA_LABEL.upcoming, vis(groups.upcoming)],
        ['pc-undated', LEFT_AREA_LABEL.undated, vis(groups.undated)],
      ]
        .filter(([, , list]) => list.length > 0)
        .map(([key, secLabel, list]) => timeSection(key, secLabel, list, { noAdd: true }))
        .join('');
      leftScroll.innerHTML = banner + (sections || `<div class="sec-empty">조건에 맞는 항목이 없어요.</div>`);
    } else {
      leftScroll.innerHTML = renderUnifiedLeft(st, today, rows, banner);
    }
    $('#left-count').textContent = `${rows.length}개`;
    restoreLeftInputFocus();
    return;
  }

  // ---- 일반 뷰: 시간순(기존 유지) / 구조(기본 · 캔버스와 동일) ----
  if (isTimeTab) {
    const m = pcExecutionModel(st, today);
    const lo = st.settings.leftOrder;
    // 5차: 완료 작업 숨기기 필터를 사용자가 고른 경우에만 완료 항목을 뺀다(기본은 제자리 유지)
    const vis = (list) => list.filter((it) => keepVisibleByDoneFilter(st, it));
    leftScroll.innerHTML =
      timeSection('pc-overdue', LEFT_AREA_LABEL.overdue, sortByLeftOrder(vis(m.overdue), lo)) +
      timeSection('pc-today', LEFT_AREA_LABEL.today, sortByLeftOrder(vis(m.today.filter((i) => !m.overdue.some((o) => o.id === i.id))), lo)) +
      timeSection('pc-upcoming', LEFT_AREA_LABEL.upcoming, sortByLeftOrder(vis(m.upcoming), lo)) +
      timeSection('pc-undated', LEFT_AREA_LABEL.undated, sortByLeftOrder(vis(m.undated), lo));
    $('#left-count').textContent = `${all.filter((i) => i.status !== 'archived' && i.status !== 'cancelled').length}항목`;
    restoreLeftInputFocus();
    return;
  }
  // 기본 목록 구조: 프로젝트 → 기한 초과 → 오늘 → 예정 → 미정 (캔버스 영역과 1:1)
  leftScroll.innerHTML = renderUnifiedLeft(st, today, null, '');
  $('#left-count').textContent = `${all.filter((i) => i.status !== 'archived' && i.status !== 'cancelled').length}항목`;
  restoreLeftInputFocus();
}

/* left list events ---------------------------------------------------------- */
// 탭을 누르면 '오늘' 같은 필터가 걸려 있어도 필터는 그대로 유지하고 시간순/프로젝트별 뷰만 전환한다.
function switchLeftTab(mode) {
  const cur = store.getState().settings;
  if ((cur.pcListMode || 'time') !== mode) store.setSetting('pcListMode', mode);
}
$('#list-time').addEventListener('click',()=>switchLeftTab('time'));
$('#list-project').addEventListener('click',()=>switchLeftTab('project'));
$('#scope-all').addEventListener('click',()=>{store.setSetting('activeFilter',null);});
$('#scope-today').addEventListener('click',()=>{store.setSetting('activeFilter',{kind:'summary',summary:'today',label:'오늘'});});
const scopeCompletedBtn = $('#scope-completed');
if (scopeCompletedBtn) scopeCompletedBtn.addEventListener('click',()=>store.setSetting('pcShowDone',store.getState().settings.pcShowDone===false));


let suppressLeftClick = false;
leftScroll.addEventListener('click', (e) => {
  if (suppressLeftClick) {
    suppressLeftClick = false;
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  // 인라인 입력칸(제목 수정·섹션 빠른 추가) 안 클릭은 행 선택/재렌더를 유발하지 않게 통과시킨다
  if (e.target.closest && e.target.closest('input, textarea, select')) return;
  const st = store.getState();
  const filterClear = e.target.closest('[data-filter-clear]');
  if (filterClear) {
    store.setSetting('activeFilter', null);
    return;
  }
  const secAdd = e.target.closest('[data-sec-add]');
  if (secAdd) {
    e.preventDefault();
    e.stopPropagation();
    const target = secAdd.dataset.secAdd;
    sidebarQuickAdd = sidebarQuickAdd && sidebarQuickAdd.target === target ? null : { target };
    listState.renamingId = null;
    if (target.indexOf('project:') === 0) {
      const pid = target.slice(8);
      listState.collapsedParents.delete(pid);
      const cur = Object.assign({}, st.settings.leftCollapsedProjects || {});
      if (cur[pid]) { delete cur[pid]; store.setSetting('leftCollapsedProjects', cur); }
    }
    renderLeft();
    focusSidebarQuickInput();
    return;
  }
  const secCancel = e.target.closest('[data-sec-quick-cancel]');
  if (secCancel) {
    e.preventDefault();
    sidebarQuickAdd = null;
    renderLeft();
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
    const projEl = caret.closest('.proj-item');
    if (projEl && projEl.dataset.projId) {
      // 18-1절: 프로젝트 접기 상태 자동 저장
      const cur = Object.assign({}, st.settings.leftCollapsedProjects || {});
      if (cur[id]) delete cur[id];
      else cur[id] = true;
      store.setSetting('leftCollapsedProjects', cur);
      return;
    }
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
  if(title) {
    const tid = title.dataset.rowTitle;
    if (st.items[tid]?.type === 'task') {
      if (e.detail >= 2) return;
      if (rowTitleClickTimer) clearTimeout(rowTitleClickTimer);
      rowTitleClickTimer = setTimeout(() => { rowTitleClickTimer = null; requestToggle(tid); }, 230);
      return;
    }
  }
  const star = e.target.closest('[data-row-star]');
  if (star) {
    store.toggleImportant(star.dataset.rowStar);
    return;
  }
  const editBtn = e.target.closest('[data-row-edit]');
  if (editBtn) {
    // 연필(✎)은 오른쪽 상세 패널 대신 이 자리에서 인라인 제목 수정
    startRowRename(editBtn.dataset.rowEdit);
    return;
  }
  const delBtn = e.target.closest('[data-row-del]');
  if (delBtn) {
    e.preventDefault();
    e.stopPropagation();
    deleteItemFromList(delBtn.dataset.rowDel);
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
    if (document.body.classList.contains('today-mode')) store.setSetting('pcView', 'canvas');
    // 4차 13절: 좌측 클릭 → 캔버스 이동·일시 강조 (내부 체크리스트면 부모 노드로 이동 후 항목 강조)
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.focusItem(id));
    else canvas.focusItem(id);
    renderLeft();
  }
});

leftScroll.addEventListener('dblclick', (e) => {
  const title = e.target.closest('[data-row-title]');
  if (title) {
    e.preventDefault();
    startRowRename(title.dataset.rowTitle);
    return;
  }
  const row=e.target.closest('.row');
  if(!row || e.target.closest('button,input'))return;
  openInlineEditor(row.dataset.itemId,'row');
});

leftScroll.addEventListener('submit', (e) => {
  const form = e.target.closest && e.target.closest('[data-sec-quick-form]');
  if (!form) return;
  e.preventDefault();
  submitSidebarQuickForm(form);
});

leftScroll.addEventListener('keydown', (e) => {
  const qinp = e.target.closest('[data-sec-quick-input]');
  if (qinp) {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitSidebarQuickForm(qinp.closest('form'));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      sidebarQuickAdd = null;
      renderLeft();
    }
    return;
  }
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

/* P5: 좌측 목록 행 어디든 누르거나 꾹 눌러 드래그해 순서 변경 · 캔버스에 올리기 (포인터 이벤트 — 마우스·터치 공용) ---- */
let leftDrag = null;

function isLeftRowControl(el) {
  return !!(
    el &&
    el.closest &&
    el.closest('button, input, textarea, select, a, [contenteditable="true"], [data-row-check], [data-row-caret]')
  );
}

function clearLeftDropMarks() {
  leftScroll.querySelectorAll('.row.drop-before, .row.drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
}

function startLeftDrag() {
  const d = leftDrag;
  if (!d) return;
  if (d.timer) {
    clearTimeout(d.timer);
    d.timer = null;
  }
  d.phase = 'active';
  d.row.classList.add('is-reordering');
  document.body.classList.add('left-row-dragging');
  const ghost = document.createElement('div');
  ghost.className = 'row-drag-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  const tt = d.row.querySelector('.row-title');
  ghost.textContent = tt ? tt.textContent : '';
  document.body.appendChild(ghost);
  d.ghost = ghost;
  d.touchBlocker = (ev) => {
    if (ev.cancelable) ev.preventDefault();
  };
  document.addEventListener('touchmove', d.touchBlocker, { passive: false });
  updateLeftDrag({ clientX: d.lastX, clientY: d.lastY });
}

function updateLeftDrag(e) {
  const d = leftDrag;
  if (!d || d.phase !== 'active') return;
  if (d.ghost) {
    d.ghost.style.left = e.clientX + 14 + 'px';
    d.ghost.style.top = e.clientY - 14 + 'px';
  }
  clearLeftDropMarks();
  d.target = null;
  d.dropAfter = false;
  const lr = leftScroll.getBoundingClientRect();
  if (e.clientX > lr.right + 6) return; // 왼쪽 목록 밖(캔버스 위) → 캔버스 드롭 후보
  const sib = Array.from(d.parentEl.children).filter((el) => el.classList && el.classList.contains('row') && el !== d.row);
  let beforeEl = null;
  for (const el of sib) {
    const r = el.getBoundingClientRect();
    if (e.clientY < r.top + r.height / 2) {
      beforeEl = el;
      break;
    }
  }
  if (beforeEl) {
    d.target = beforeEl;
    d.dropAfter = false;
    beforeEl.classList.add('drop-before');
  } else if (sib.length) {
    d.target = sib[sib.length - 1];
    d.dropAfter = true;
    d.target.classList.add('drop-after');
  }
}

function finishLeftDrag(e, cancelled) {
  const d = leftDrag;
  if (!d) return;
  if (e && e.pointerId !== undefined && d.pointerId !== undefined && e.pointerId !== d.pointerId) return;
  leftDrag = null;
  if (d.timer) clearTimeout(d.timer);
  if (d.touchBlocker) document.removeEventListener('touchmove', d.touchBlocker);
  if (d.phase !== 'active') return;
  d.row.classList.remove('is-reordering');
  document.body.classList.remove('left-row-dragging');
  if (d.ghost && d.ghost.parentElement) d.ghost.parentElement.removeChild(d.ghost);
  clearLeftDropMarks();
  suppressLeftClick = true;
  setTimeout(() => {
    suppressLeftClick = false;
  }, 80);
  if (cancelled || !e) return;
  const x = e.clientX;
  const y = e.clientY;
  const vp = $('#canvas-viewport');
  const vpRect = vp ? vp.getBoundingClientRect() : null;
  const inCanvas =
    vpRect &&
    x >= vpRect.left &&
    x <= vpRect.right &&
    y >= vpRect.top &&
    y <= vpRect.bottom &&
    !document.body.classList.contains('today-mode');
  if (inCanvas) {
    canvas.placeItemAtScreen(d.itemId, x, y);
    return;
  }
  if (!d.target) return;
  const projItem = d.parentEl.closest ? d.parentEl.closest('.proj-item') : null;
  if (projItem && d.parentEl.classList.contains('proj-kids')) {
    const projId = projItem.dataset.projId;
    const sib = Array.from(d.parentEl.children).filter((el) => el.classList && el.classList.contains('row'));
    const ti = sib.indexOf(d.target);
    let beforeItemId = null;
    if (!d.dropAfter) beforeItemId = d.target.dataset.itemId;
    else {
      const next = sib[ti + 1];
      beforeItemId = next ? next.dataset.itemId : null;
    }
    if (beforeItemId !== d.itemId) {
      const res = store.moveSubtask(d.itemId, projId, { beforeItemId });
      if (res && res.ok && res.changed) {
        const it = store.getState().items[d.itemId];
        toast(`‘${it ? it.title : ''}’ 순서를 바꿨어요.`);
      }
    }
    return;
  }
  const order = Array.from(leftScroll.querySelectorAll('.row[data-item-id]'))
    .map((el) => el.dataset.itemId)
    .filter(Boolean);
  const without = order.filter((id) => id !== d.itemId);
  const ti = without.indexOf(d.target.dataset.itemId);
  if (ti === -1) return;
  without.splice(d.dropAfter ? ti + 1 : ti, 0, d.itemId);
  store.setSetting('leftOrder', without);
  toast('목록 순서를 저장했어요.');
}

leftScroll.addEventListener('pointerdown', (e) => {
  if (leftDrag) return;
  if (e.pointerType === 'mouse' && e.button !== undefined && e.button !== 0) return;
  const row = e.target && e.target.closest ? e.target.closest('.row') : null;
  if (!row || !leftScroll.contains(row)) return;
  if (isLeftRowControl(e.target)) return; // 버튼·체크박스·입력창 등 상호작용 요소는 제외
  const id = row.dataset.itemId;
  if (!id) return;
  const isTouch = e.pointerType === 'touch' || e.pointerType === 'pen';
  leftDrag = {
    phase: 'pending',
    row,
    itemId: id,
    pointerId: e.pointerId,
    isTouch,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    parentEl: row.parentElement,
    timer: null,
    ghost: null,
    target: null,
    dropAfter: false,
  };
  if (isTouch) {
    leftDrag.timer = setTimeout(() => {
      if (leftDrag && leftDrag.phase === 'pending') startLeftDrag();
    }, 280);
  }
});

window.addEventListener('pointermove', (e) => {
  if (!leftDrag) return;
  if (e.pointerId !== undefined && leftDrag.pointerId !== undefined && e.pointerId !== leftDrag.pointerId) return;
  leftDrag.lastX = e.clientX;
  leftDrag.lastY = e.clientY;
  if (leftDrag.phase === 'pending') {
    const dist = Math.hypot(e.clientX - leftDrag.startX, e.clientY - leftDrag.startY);
    if (leftDrag.isTouch) {
      if (dist > 8) {
        if (leftDrag.timer) clearTimeout(leftDrag.timer);
        leftDrag = null; // 스크롤에 맡긴다
      }
      return;
    }
    if (dist < 5) return;
    startLeftDrag();
  }
  if (leftDrag && leftDrag.phase === 'active') {
    if (e.cancelable && e.preventDefault) e.preventDefault();
    updateLeftDrag(e);
  }
});
window.addEventListener('pointerup', (e) => finishLeftDrag(e, false));
window.addEventListener('pointercancel', (e) => finishLeftDrag(e, true));

function placeItemOnCanvas(itemId) {
  const st = store.getState();
  const item = st.items[itemId];
  if (!item) return;
  // r12: 프로젝트 미소속 독립 작업은 캔버스 노드가 아니라 오늘·예정·미정 위젯에서 확인한다
  if (canvasAreaOfItem(st, itemId, store.today()) !== 'projects') {
    canvas.focusItem(itemId);
    toast(`‘${item.title}’은(는) 오늘·예정·미정 위젯에서 확인할 수 있어요.`);
    return;
  }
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


/* ----------------------------------------------------------------------------
   2-2 사용자별 글자 크기 · 13절 캔버스 보기 필터 UI · 24절 저장/동기화 상태
   -------------------------------------------------------------------------- */

let lastAppliedFontScale = null;
function applyUiFontScale() {
  const scale = normalizeUiFontScale(store.getState().settings.uiFontScale);
  document.documentElement.style.setProperty('--ui-scale', String(scale));
  document.documentElement.dataset.uiScale = String(scale);
  lastAppliedFontScale = scale;
  applyUiFontScaleButtons();
}
function applyUiFontScaleButtons() {
  const scale = normalizeUiFontScale(store.getState().settings.uiFontScale);
  document.querySelectorAll('button[data-ui-scale]').forEach((b) => {
    const on = Number(b.dataset.uiScale) === scale;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}
function setUiFontScaleFromUi(scale) {
  const next = store.setUiFontScale(scale);
  applyUiFontScale();
  toast(`글자 크기 → ${next === 0.9 ? '작게(90%)' : next === 1.15 ? '크게(115%)' : next === 1.3 ? '매우 크게(130%)' : '기본(100%)'}`);
  // 글자 크기 변경으로 노드·위젯 크기가 달라지므로 다시 측정·렌더
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { canvas.render(); if (pcView() === 'today') renderToday(); });
  else { canvas.render(); if (pcView() === 'today') renderToday(); }
}

/* r19: 화면 테마(다크 기본 / 라이트 '쿨 미스트 & 라임 슬레이트') — settings.theme 에 저장하고 새로고침 유지 */
function applyUiThemeButtons(themeArg) {
  const theme = normalizeTheme(themeArg !== undefined ? themeArg : store.getState().settings.theme);
  document.querySelectorAll('button[data-theme-opt]').forEach((b) => {
    const on = b.dataset.themeOpt === theme;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  // r27: 좌측 내비 테마 3단 순환(다크 → 라이트 → 혼합 → 다크) — '다음 모드' 라벨·툴팁·아이콘 갱신
  const nextTheme = THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];
  const nextLabel = nextTheme === 'light' ? '라이트 모드' : nextTheme === 'hybrid' ? '혼합 모드' : '다크 모드';
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
    b.setAttribute('title', `${nextLabel}로 전환`);
    b.setAttribute('aria-label', `${nextLabel}로 전환`);
    b.setAttribute('aria-pressed', theme === 'dark' ? 'false' : 'true');
    b.dataset.themeCurrent = theme;
    const lab = b.querySelector('.nav-theme-label');
    if (lab) lab.textContent = nextLabel;
  });
}
function applyUiTheme() {
  const theme = normalizeTheme(store.getState().settings.theme);
  const root = document.documentElement;
  if (theme === 'dark') delete root.dataset.theme;
  else root.dataset.theme = theme;
  if (root.style && root.style.setProperty) root.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
  try { if (window.localStorage) window.localStorage.setItem('pplan:theme', theme); } catch (e) { /* 저장 접근 불가 무시 */ }
  applyUiThemeButtons(theme);
}
const THEME_CYCLE = ['dark', 'light', 'hybrid'];
const THEME_LABEL = { dark: '다크 (Boltshift 애저 블루)', light: '라이트 (에어리 블루)', hybrid: '혼합 (라이트 + 다크 카드)' };
function setThemeFromUi(theme) {
  const next = store.setTheme(theme);
  applyUiTheme();
  toast(`화면 테마 → ${THEME_LABEL[next] || THEME_LABEL.dark}`);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { canvas.render(); if (pcView() === 'today') renderToday(); });
  else { canvas.render(); if (pcView() === 'today') renderToday(); }
}
{
  const themeGroup = document.getElementById('setting-theme');
  if (themeGroup) {
    themeGroup.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-theme-opt]') : null;
      if (!btn) return;
      e.preventDefault();
      setThemeFromUi(btn.dataset.themeOpt);
    });
  }
}
// r24: 좌측 내비 다크↔라이트 원클릭 전환(홈 내비 · 캔버스 64px 레일 공통) — r48부터 레일 테마 버튼은 상단바 3단 아이콘으로 이동(구 버튼 호환용으로만 남긴다)
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
  if (!btn) return;
  e.preventDefault();
  const cur = normalizeTheme(store.getState().settings.theme);
  setThemeFromUi(THEME_CYCLE[(THEME_CYCLE.indexOf(cur) + 1) % THEME_CYCLE.length]);
});
// r48: 상단바 화면 테마 3단 아이콘 선택(☀️ 라이트 · ◐ 혼합 · 🌙 다크) — 지금 모드가 바로 보이고 클릭하면 그 모드로 바로 전환
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('#topbar-theme-switch [data-theme-opt]') : null;
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  setThemeFromUi(btn.dataset.themeOpt);
});

/* r48: 왼쪽 내비 고정(📌) — 홈 레일과 캔버스 레일이 같은 상태(pplan:h41-nav-pin)를 공유한다.
 *  핀 고정(.is-pinned)이면 레일이 200px 로 본문을 밀어낸다(가리지 않음) · 호버는 그대로 오버레이. */
const NAV_PIN_KEY = 'pplan:h41-nav-pin';
function getNavPinned() { try { return !!(window.localStorage && localStorage.getItem(NAV_PIN_KEY) === '1'); } catch (e) { return false; } }
function applyNavPinned(pinnedArg) {
  const pinned = pinnedArg !== undefined ? !!pinnedArg : getNavPinned();
  document.querySelectorAll('#home-nav').forEach((nav) => nav.classList.toggle('is-pinned', pinned));
  if (document.body) document.body.classList.toggle('rail-pinned', pinned);
  document.querySelectorAll('#h41-pin').forEach((btn) => {
    btn.setAttribute('aria-pressed', pinned ? 'true' : 'false');
    btn.title = pinned ? '내비게이션 고정 해제' : '내비게이션 고정';
    btn.setAttribute('aria-label', pinned ? '내비게이션 고정 해제' : '내비게이션 고정');
  });
}
function setNavPinned(pinned) {
  const next = !!pinned;
  try { if (window.localStorage) localStorage.setItem(NAV_PIN_KEY, next ? '1' : '0'); } catch (e) { /* 저장 접근 불가 무시 */ }
  applyNavPinned(next);
  try { if (typeof window.CustomEvent === 'function') document.dispatchEvent(new window.CustomEvent('pplan:nav-pin-change', { detail: { pinned: next } })); } catch (e) { /* 무시 */ }
  toast(next ? '내비게이션을 고정했어요 — 본문이 오른쪽으로 밀려요.' : '내비게이션 고정을 풀었어요.');
}
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('#h41-pin') : null;
  if (!btn) return;
  e.preventDefault();
  e.stopPropagation();
  setNavPinned(!getNavPinned());
});
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('button[data-ui-scale]') : null;
  if (!btn) return;
  e.preventDefault();
  setUiFontScaleFromUi(Number(btn.dataset.uiScale));
});

const canvasFilterPop = $('#canvas-filter-popover');
const canvasFilterBtn = $('#btn-canvas-filter');
const activeFilterChips = $('#active-filter-chips');

function renderCanvasFilterUi() {
  const st = store.getState();
  const f = normalizeCanvasFilter(st.settings.canvasFilter);
  const done = st.settings.doneDisplay || 'dim';
  if (canvasFilterPop) {
    canvasFilterPop.querySelectorAll('[data-cf-key]').forEach((inp) => {
      inp.checked = !!f[inp.dataset.cfKey];
    });
    canvasFilterPop.querySelectorAll('input[name="cfp-done"]').forEach((inp) => {
      inp.checked = inp.value === done;
    });
  }
  if (canvasFilterBtn) {
    const activeCount = ['projects', 'tasks', 'stickies'].filter((k) => !f[k]).length + ['todayOnly', 'importantOnly', 'overdueOnly'].filter((k) => f[k]).length + (done !== 'dim' ? 1 : 0);
    canvasFilterBtn.classList.toggle('is-active', activeCount > 0);
    canvasFilterBtn.textContent = activeCount > 0 ? `▽ 보기 설정 (${activeCount})` : '▽ 보기 설정';
  }
  if (activeFilterChips) {
    const chips = [];
    if (!f.projects) chips.push(['projects', '프로젝트 숨김']);
    if (!f.tasks) chips.push(['tasks', '일반 작업 숨김']);
    if (!f.stickies) chips.push(['stickies', '포스트잇 숨김']);
    if (done === 'hide') chips.push(['doneDisplay', '완료 숨기기']);
    else if (done === 'show') chips.push(['doneDisplay', '완료 모두 표시']);
    if (f.todayOnly) chips.push(['todayOnly', '오늘만']);
    if (f.importantOnly) chips.push(['importantOnly', '중요 작업만']);
    if (f.overdueOnly) chips.push(['overdueOnly', '기한 초과만']);
    activeFilterChips.innerHTML = chips.length
      ? chips.map(([k, label]) => `<button type="button" class="af-chip" data-af-clear="${k}" title="필터 해제">${esc(label)} <span aria-hidden="true">✕</span></button>`).join('') +
        `<button type="button" class="af-chip af-clear-all" data-af-clear="all" title="보기 필터 초기화">필터 해제</button>`
      : '';
    activeFilterChips.hidden = !chips.length;
  }
}
function toggleCanvasFilterKey(key) {
  const st = store.getState();
  const f = normalizeCanvasFilter(st.settings.canvasFilter);
  f[key] = !f[key];
  store.updateCanvasFilter(f);
}
/* r50: 보기 설정 팝오버는 버튼 아래에 버튼 오른쪽 끝을 맞춰 붙는다(화면 안으로 클램프) */
function positionCanvasFilterPop() {
  if (!canvasFilterPop || !canvasFilterBtn || canvasFilterPop.hidden) return;
  const host = canvasFilterPop.offsetParent || canvasFilterPop.parentElement;
  if (!host) return;
  const hr = host.getBoundingClientRect();
  const br = canvasFilterBtn.getBoundingClientRect();
  const pw = canvasFilterPop.offsetWidth || 240;
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 1280;
  let left = br.right - hr.left - pw;
  left = Math.max(8, Math.min(left, Math.max(8, Math.min(hr.width, vw - hr.left) - pw - 8)));
  const top = br.bottom - hr.top + 6;
  canvasFilterPop.style.left = Math.round(left) + 'px';
  canvasFilterPop.style.top = Math.round(top) + 'px';
}
if (typeof window !== 'undefined') window.addEventListener('resize', () => positionCanvasFilterPop());
if (canvasFilterBtn && canvasFilterPop) {
  canvasFilterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    canvasFilterPop.hidden = !canvasFilterPop.hidden;
    canvasFilterBtn.setAttribute('aria-expanded', canvasFilterPop.hidden ? 'false' : 'true');
    renderCanvasFilterUi();
    if (!canvasFilterPop.hidden) {
      positionCanvasFilterPop();
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(positionCanvasFilterPop);
      if (typeof setTimeout === 'function') setTimeout(positionCanvasFilterPop, 120);
    }
  });
  canvasFilterPop.addEventListener('click', (e) => e.stopPropagation());
  canvasFilterPop.addEventListener('change', (e) => {
    const t = e.target;
    if (!t) return;
    if (t.dataset && t.dataset.cfKey) {
      toggleCanvasFilterKey(t.dataset.cfKey);
    } else if (t.name === 'cfp-done') {
      const mode = store.setDoneDisplay(t.value);
      toast(`완료 작업 표시 → ${mode === 'show' ? '모두 표시' : mode === 'hide' ? '숨기기' : '흐리게 표시'}`);
    }
    renderCanvasFilterUi();
  });
  const resetBtn = $('#canvas-filter-reset');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      const st = store.getState();
      // 조건 필터 + 완료 표시를 기본값으로
      store.resetCanvasFilter();
      if (canvasFilterPop) canvasFilterPop.hidden = true;
      if (canvasFilterBtn) canvasFilterBtn.setAttribute('aria-expanded', 'false');
      toast('캔버스 보기 필터를 모두 초기화했어요.');
    });
  }
}
if (activeFilterChips) {
  activeFilterChips.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-af-clear]');
    if (!chip) return;
    const key = chip.dataset.afClear;
    if (key === 'all') store.resetCanvasFilter();
    else if (key === 'doneDisplay') store.setDoneDisplay('dim');
    else {
      const f = normalizeCanvasFilter(store.getState().settings.canvasFilter);
      f[key] = true;
      store.updateCanvasFilter(f);
    }
    renderCanvasFilterUi();
  });
}
document.addEventListener('click', (e) => {
  if (!canvasFilterPop || canvasFilterPop.hidden) return;
  if (e.target && e.target.closest && (e.target.closest('#canvas-filter-popover') || e.target.closest('#btn-canvas-filter'))) return;
  canvasFilterPop.hidden = true;
  if (canvasFilterBtn) canvasFilterBtn.setAttribute('aria-expanded', 'false');
});

/* ---- 24절 저장 및 동기화 상태 표시 ---- */
const saveStatusEl = $('#save-status');
function renderSaveStatus() {
  if (!saveStatusEl) return;
  const local = typeof store.getSaveStatus === 'function' ? store.getSaveStatus() : 'saved';
  const syncSt = sync.getStatus();
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  let text = '모든 변경사항 저장됨';
  let cls = 'is-saved';
  if (local === 'saving') {
    text = '저장 중...';
    cls = 'is-saving';
  } else if (local === 'failed') {
    text = '저장 실패 · 다시 시도';
    cls = 'is-failed';
  } else if (syncSt && syncSt.code) {
    if (!online) {
      text = '오프라인 · 연결되면 동기화';
      cls = 'is-offline';
    } else if (syncSt.status === 'syncing' || syncSt.status === 'connecting') {
      text = '동기화 중...';
      cls = 'is-syncing';
    } else if (syncSt.status === 'offline') {
      text = '동기화 대기 · 다시 시도';
      cls = 'is-failed';
    }
  }
  saveStatusEl.textContent = text;
  saveStatusEl.className = 'save-status ' + cls;
  saveStatusEl.title = cls === 'is-failed' ? '클릭해서 다시 저장/동기화' : '저장 상태 — 클릭하면 동기화 설정';
}
if (saveStatusEl) {
  saveStatusEl.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (typeof store.getSaveStatus === 'function' && store.getSaveStatus() === 'failed') {
      const ok = await store.retrySave();
      toast(ok ? '다시 저장했어요.' : '저장에 다시 실패했어요.', ok ? 'success' : 'warn');
      renderSaveStatus();
      return;
    }
    const st = sync.getStatus();
    if (st && st.code && st.status === 'offline' && typeof sync.pullNow === 'function') {
      try { await sync.pullNow(); } catch (err) { /* 무시 */ }
    }
    openSyncPopup();
  });
}
if (typeof store.subscribeSaveStatus === 'function') {
  store.subscribeSaveStatus(() => renderSaveStatus());
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => renderSaveStatus());
  window.addEventListener('offline', () => renderSaveStatus());
}


const summaryStrip = $('#summary-strip');

function renderSummary() {
  if (!summaryStrip) return;
  const st = store.getState();
  const m=pcExecutionModel(st,store.today());
  $('#sum-today').textContent=String(m.today.length);
  $('#sum-overdue').textContent=String(m.overdue.length);
  $('#sum-projects').textContent=String((m.activeProjects || m.projects).length);
  const sumAllEl = $('#sum-all');
  if (sumAllEl) sumAllEl.textContent = String(Object.values(st.items).filter((i) => i && i.status !== 'archived' && i.status !== 'cancelled').length);
  $('#sum-completion').textContent=`${m.done}/${m.today.length} 완료`;
  $('#sum-progress-fill').style.width=(m.today.length?m.done/m.today.length*100:0)+'%';
  const scopeAll = $('#scope-all'); if (scopeAll) scopeAll.setAttribute('aria-pressed', String(!st.settings.activeFilter));
  const scopeToday = $('#scope-today'); if (scopeToday) scopeToday.setAttribute('aria-pressed', String(st.settings.activeFilter && st.settings.activeFilter.summary === 'today'));
  const scopeDone = $('#scope-completed'); if (scopeDone) { scopeDone.setAttribute('aria-pressed', String(st.settings.doneDisplay !== 'hide')); scopeDone.textContent = st.settings.doneDisplay === 'hide' ? '완료 숨김' : '완료 표시'; }
  const af = st.settings.activeFilter;
  const current = af && af.kind === 'summary' ? af.summary : 'all';
  summaryStrip.querySelectorAll('[data-summary]').forEach((b) => {
    const on = b.dataset.summary === current;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

if (summaryStrip) summaryStrip.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-summary]');
  if (!btn) return;
  const kind = btn.dataset.summary;
  const cur = store.getState().settings.activeFilter;
  if (kind === 'all' || (cur && cur.kind === 'summary' && cur.summary === kind)) {
    // 4차: '전체'는 필터 해제 — 모든 작업 보기
    store.setSetting('activeFilter', null);
    leftScroll.scrollTop = 0;
  } else {
    store.setSetting('activeFilter', { kind: 'summary', summary: kind, label: SUMMARY_LABEL[kind] || '요약' });
    leftScroll.scrollTop = 0;
  }
});

/* ----------------------------------------------------------------------------
   PLAN.P 2차 '오늘 보기' — 날짜 헤더 · 가로형 요약 스트립 · 자유 배치 위젯
   (3절 리뉴얼 · 4절 위젯 가로/세로/모서리 리사이즈 + 헤더 이동 + 겹침 재배치 + 자동 저장/동기화)
   -------------------------------------------------------------------------- */

const appShellEl = $('#app-shell');
const todayViewEl = $('#today-view');
// r51: 홈(#today-view)이 #app-shell 밖(body 직속, z 5)에 있어서 앱 셸(고정 스태킹 컨텍스트) 안의 통합 레일(#home-nav z 385)·상단바(z 75)·드로어(z 380)가 홈 화면에서 모두 가려졌다.
//      홈을 #app-shell 안으로 넣어 레일·상단바·드로어가 홈에서도 정상적으로 위에 뜨게 한다(캔버스·테마 무관).
if (appShellEl && todayViewEl && todayViewEl.parentElement !== appShellEl) appShellEl.appendChild(todayViewEl);
const todayKpisEl = $('#today-kpis');
const todayCardsEl = $('#today-cards');
const todayDateEl = $('#today-date');
const todayAlertEl = $('#today-alert');
const topbarDateEl = $('#topbar-date');
const todayScreenBtn = $('#today-screen-settings-btn');
const todayScreenPop = $('#today-screen-settings');
const todayBento = $('#today-bento');
const T_WIDGET_KEYS = ['today', 'upcoming', 'undated', 'projects'];
const T_WIDGET_LABEL = { today: '오늘', upcoming: '예정', undated: '미정', projects: '진행 중 프로젝트', questions: '확인 필요' };
const T_WIDGET_MIN_W = 280;
// 오늘 위젯 2열 컬럼 판별 — xPct 0(왼쪽 열) / 약 50(오른쪽 열)
function isTodayRightColumn(l) {
  return (Number.isFinite(l && l.xPct) ? l.xPct : 0) >= 25;
}
const T_WIDGET_MIN_H = 120;
const T_WIDGET_GAP = 14;

let todayQuickAdd = null; // { card: 'today' | 'upcoming' | 'undated' | 'projects', draft }
let todayUndatedExpanded = false; // (레거시) 미정 더보기 토글
const TODAY_QUICK_PLACEHOLDER = {
  today: '오늘 작업 입력 후 Enter (예: 치과 예약 · 내일 병원)',
  projects: '새 프로젝트 이름 입력 후 Enter',
  upcoming: '예정 작업 입력 후 Enter (예: 12월 30일 보고서 마감)',
  undated: '미정 작업 입력 후 Enter (예: 자료 조사)',
};
const TODAY_QUICK_KEYMAP = { today: 'focus', projects: 'projects', upcoming: 'upcoming', undated: 'undated' };
let todayQuestionIndex = 0; // 확인 필요 배너: 한 번에 1개 질문
let todayPrevRing = null; // 진행률 링 애니메이션용 이전 값
let todayQuestionCustomOpen = false;
let todayQuestionSnoozeOpen = false;
let todayAlertOpen = false; // r11: 확인 필요 1줄 공지 — 클릭하면 질문·답변 펼침
let todayPrevOpen = true; // r11: 오늘 카드 '이전 미완료' 펼침 상태
let tvCalView = null; // r11 미니 캘린더 표시 월 { y, m }
let tvCalSelected = null; // r11 미니 캘린더 선택 날짜 'YYYY-MM-DD'
let tvNoteAdding = false; // r11 오늘의 메모 추가 입력 열림
let focusSettingsOpen = false; // r11 포커스 타이머 설정 열림
let tvQuickAddOpen = false; // r11 헤더 빠른 추가 입력 열림
let todayEffectiveLayout = null;

function quickAddFromCard(card, text) {
  const t = String(text || '').trim();
  if (!t) return { ok: false };
  const res = applyQuickAddInput(store, TODAY_QUICK_KEYMAP[card] || card, t, new Date());
  if (res.pendingConfirm.length) {
    toast(`확인 필요: ${res.summary || '입력을 확인해 주세요'}`, 'warn');
    pendingQueue = res.pendingConfirm.slice();
    showNextPending();
    return res;
  }
  const ok = res.actions.some((a) => a.ok);
  if (res.summary) {
    toast(res.summary, ok ? 'success' : 'warn', {
      actionLabel: ok && store.canUndo() ? '되돌리기' : null,
      onAction: () => {
        store.undo();
        toast('방금 추가를 되돌렸어요.');
      },
    });
  }
  return res;
}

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

function bentoUndoToast(message) {
  toast(message, 'success', {
    actionLabel: '되돌리기',
    onAction: () => {
      store.undo();
      toast('방금 변경을 되돌렸어요.');
    },
  });
}

/** 오늘 보기에서 프로젝트/작업 클릭 → 캔버스로 전환 후 15절 Focus Navigation */
function openItemOnCanvas(itemId) {
  const st = store.getState();
  const item = st.items[itemId];
  if (!item) return;
  store.setSetting('pcView', 'canvas');
  const go = () => {
    const stNow = store.getState();
    if (canvasAreaOfItem(stNow, itemId, store.today()) !== 'projects') {
      canvas.focusItem(itemId);
      return;
    }
    const node = Object.values(stNow.canvas.nodes).find((n) => n.itemId === itemId);
    if (node) {
      canvas.focusItem(itemId);
      canvas.render();
    } else {
      placeItemOnCanvas(itemId);
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.focusItem(itemId));
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
  else go();
}

function createStickyFromNote(note) {
  if (!note || !note.id) return null;
  store.setSetting('pcView', 'canvas');
  const existing = store.getState().stickies[note.id];
  const go = () => {
    if (existing && isNoteSticky(store.getState(), note.id)) {
      if (canvas.focusSticky) canvas.focusSticky(note.id);
      if (typeof toast === 'function') toast(`‘${note.title || '메모'}’은(는) 이미 캔버스에 있어요 — 기존 포스트잇으로 이동했어요.`);
      return;
    }
    const r = canvas.getViewportRect ? canvas.getViewportRect() : null;
    const cx = r ? r.left + r.width / 2 : (window.innerWidth || 1200) / 2;
    const cy = r ? r.top + r.height / 2 : (window.innerHeight || 800) / 2;
    const w = typeof canvas.screenToWorld === 'function' ? canvas.screenToWorld(cx, cy) : null;
    const patch = w ? { x: Math.round(w.x - 120), y: Math.round(w.y - 90), w: 240, h: 180 } : {};
    const st = store.placeNoteOnCanvas(note.id, patch, { label: '메모를 캔버스에 배치' });
    if (!st) return;
    canvas.render();
    if (canvas.focusSticky) canvas.focusSticky(note.id);
    if (typeof toast === 'function') toast(`메모 ‘${note.title || '메모'}’을(를) 캔버스 포스트잇으로 배치했어요.`, 'success');
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go);
  else go();
  return true;
}

function bentoComplete(id) {
  const st = store.getState();
  const it = st.items[id];
  if (!it) return;
  if (it.status === 'done') {
    store.toggleDone(id);
    bentoUndoToast(`‘${it.title}’ 완료를 해제했어요.`);
    return;
  }
  store.toggleDone(id);
  bentoUndoToast(`‘${it.title}’ 완료했어요.`);
}

function bentoPostpone(id) {
  const it = store.getState().items[id];
  if (!it) return;
  const patch = bentoPostponePatch(it, store.today());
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

/* ---- 통합 알림함 — 상단 알림 팝오버 + '오늘 보기' 확인 필요 위젯이 함께 쓰는 카드 렌더러 ---- */
let notifSnoozeOpen = new Set();
let notifCustomOpen = null;

function notifCardHtml(entry, opts) {
  const o = opts || {};
  const q = entry.question || {};
  const qid = entry.id || q.id;
  const itemTitle = entry.itemTitle || (entry.linkedTitle != null ? entry.linkedTitle : null);
  const text = entry.text || q.text || '';
  const choices = (entry.choices || notificationChoices(q)).slice(0, 3);
  const primary = entry.primary || bentoQuestionPrimary({ choices });
  const cat = entry.category || (q.dedupeKey && String(q.dedupeKey).startsWith('stale-') ? 'suggestion' : q.dedupeKey && String(q.dedupeKey).startsWith('overdue:') ? 'required' : 'decision');
  const catLabel = entry.categoryLabel || (cat === 'required' ? '필수 확인' : cat === 'suggestion' ? '제안' : '결정 필요');
  const catTag = `<span class="notif-cat is-${cat}">${esc(catLabel)}</span>`;
  if (o.history) {
    const statusLabel = NOTIF_STATUS_LABEL[entry.status] || entry.status || '';
    const when = entry.snoozeUntil ? ` · ${fmtDateTime(entry.snoozeUntil)}` : '';
    return `<div class="notif-card notif-card-history is-${cat}" data-nq-id="${esc(qid)}" data-status="${esc(entry.status || '')}" data-cat="${cat}">
      <div class="notif-task-row">${catTag}<span class="notif-task">${esc(itemTitle || '알림')}</span><span class="notif-status ${esc(entry.status || '')}">${esc(statusLabel)}${esc(when)}</span></div>
      <p class="notif-question">${esc(text)}</p>
      ${entry.answer ? `<p class="notif-answer">답변: ${esc(entry.answer)}</p>` : ''}
      <div class="notif-foot">
        ${entry.status !== 'open' && entry.status !== 'answered' ? `<button type="button" class="notif-btn notif-ghost" data-nq-act="restore" data-qid="${esc(qid)}">다시 열기</button>` : ''}
        ${entry.status !== 'open' && entry.status !== 'answered' ? `<button type="button" class="notif-btn notif-ghost" data-nq-act="opennow" data-qid="${esc(qid)}">지금 답하기</button>` : ''}
      </div>
    </div>`;
  }
  const open = notifSnoozeOpen.has(qid);
  const customOpen = notifCustomOpen === qid;
  const btns = choices
    .map((c, i) => {
      if (i === 0 && primary.isToday) {
        return `<button type="button" class="notif-btn notif-primary" data-nq-act="confirm" data-qid="${esc(qid)}" title="${esc(c)}">오늘로 확정</button>`;
      }
      return `<button type="button" class="notif-btn${i === 0 ? ' notif-primary' : ''}" data-nq-act="answer" data-qid="${esc(qid)}" data-choice="${esc(c)}">${esc(String(c) === '내일' ? '내일로 마감 미루기' : c)}</button>`;
    })
    .join('');
  const taskHtml = entry.itemId
    ? `<button type="button" class="notif-task notif-task-link" data-notif-item="${esc(entry.itemId)}" title="노드 캔버스에서 ‘${esc(itemTitle || '')}’ 찾아가기">${esc(itemTitle || '알림')}</button>`
    : `<span class="notif-task">${esc(itemTitle || '알림')}</span>`;
  // r24: 알림창 카드 = 2안 좌우 2단 분할 카드 (좌: 상태 태그·제목·질문 / 우: 주요 액션 + 하단 나중에)
  const hint = entry.hint || q.hint || '';
  const linked = entry.itemId ? (store.getState().items || {})[entry.itemId] : null;
  const dueDate = linked ? (linked.dueAt || linked.scheduledAt || null) : null;
  const isDday = !!(dueDate && String(dueDate) <= store.today() && (cat === 'required' || q.priority === 'high'));
  const catTag2 = `<span class="notif-cat is-${cat}"><span class="hm-alert-dot" aria-hidden="true">●</span> ${esc((isDday ? 'D-DAY · ' : '') + catLabel)}</span>`;
  return `<div class="notif-card notif-split is-${cat}${entry.due === false ? ' is-notdue' : ''}" data-nq-id="${esc(qid)}" data-status="${esc(entry.status || 'open')}" data-cat="${cat}">
    <div class="notif-col notif-left">
      <div class="notif-task-row">${catTag2}</div>
      ${taskHtml}
      <p class="notif-question">${esc(text)}</p>
      ${hint ? `<p class="notif-hint">${esc(hint)}</p>` : ''}
    </div>
    <div class="notif-col notif-right">
      ${choices.length === 0 ? `<form class="notif-free" data-nq-free="${esc(qid)}"><input type="text" class="notif-free-input" data-nq-free-input placeholder="답변을 입력하세요" aria-label="직접 답변" /><button type="submit" class="notif-btn">답변</button></form>` : `<div class="notif-choices">${btns}</div>`}
      <div class="notif-foot">
        <button type="button" class="notif-btn notif-ghost" data-nq-act="snooze-toggle" data-qid="${esc(qid)}" aria-expanded="${open ? 'true' : 'false'}">나중에</button>
      </div>
      ${open ? `<div class="notif-snooze" role="group" aria-label="나중에 답하기">
        <button type="button" class="notif-btn notif-ghost" data-nq-act="snooze" data-qid="${esc(qid)}" data-mode="1h">1시간 뒤</button>
        <button type="button" class="notif-btn notif-ghost" data-nq-act="snooze" data-qid="${esc(qid)}" data-mode="3h">3시간 뒤</button>
        <button type="button" class="notif-btn notif-ghost" data-nq-act="snooze" data-qid="${esc(qid)}" data-mode="tomorrow">내일 오전 9시</button>
        <button type="button" class="notif-btn notif-ghost" data-nq-act="snooze-custom" data-qid="${esc(qid)}">직접 지정</button>
        ${customOpen ? `<div class="notif-custom-row"><input type="datetime-local" data-nq-custom-input="${esc(qid)}" aria-label="다시 알림 시각" /><button type="button" class="notif-btn notif-primary" data-nq-act="snooze-custom-apply" data-qid="${esc(qid)}">이 시각에</button></div>` : ''}
      </div>` : ''}
    </div>
  </div>`;
}

function rerenderNotifications() {
  if (!questionPopup.hidden) renderQuestionPopup();
  if (pcView() === 'today' && !document.body.classList.contains('mobile-mode')) renderToday();
  if (document.body.classList.contains('mobile-mode') && mobile && typeof mobile.render === 'function') mobile.render();
}

function handleNotificationAction(actEl) {
  if (!actEl) return;
  const kind = actEl.dataset.nqAct;
  const qid = actEl.dataset.qid;
  if (kind === 'snooze-toggle') {
    if (notifSnoozeOpen.has(qid)) notifSnoozeOpen.delete(qid);
    else notifSnoozeOpen.add(qid);
    if (notifCustomOpen === qid) notifCustomOpen = null;
    rerenderNotifications();
    return;
  }
  if (kind === 'snooze-custom') {
    notifCustomOpen = qid;
    rerenderNotifications();
    return;
  }
  if (kind === 'snooze-custom-apply') {
    const inp = document.querySelector(`[data-nq-custom-input="${qid}"]`);
    const until = inp && inp.value ? new Date(inp.value) : null;
    if (!until || isNaN(until.getTime())) {
      toast('다시 알릴 날짜와 시각을 선택해 주세요.', 'warn');
      return;
    }
    notifSnoozeOpen.delete(qid);
    notifCustomOpen = null;
    store.snoozeQuestion(qid, 'custom', until.toISOString());
    toast(`나중에 다시 알려드릴게요 — ${fmtDateTime(until.toISOString())}`);
    rerenderNotifications();
    return;
  }
  if (kind === 'snooze') {
    const mode = actEl.dataset.mode;
    notifSnoozeOpen.delete(qid);
    notifCustomOpen = null;
    store.snoozeQuestion(qid, mode);
    const label = { '1h': '1시간 뒤', '3h': '3시간 뒤', tomorrow: '내일 오전 9시' }[mode] || mode;
    toast(`나중에 다시 알려드릴게요 — ${label}`);
    rerenderNotifications();
    return;
  }
  if (kind === 'answer' || kind === 'confirm') {
    const q0 = store.getState().questions.find((x) => x.id === qid);
    const choice = kind === 'confirm' ? null : actEl.dataset.choice;
    const res = choice == null ? store.confirmQuestionToday(qid) : (store.answerQuestion(qid, choice), { ok: true });
    notifSnoozeOpen.delete(qid);
    if (notifCustomOpen === qid) notifCustomOpen = null;
    if (res && res.ok === false) toast(res.reason || '반영하지 못했어요.', 'warn');
    else {
      const linked = q0 && q0.linkedItemId && store.getState().items[q0.linkedItemId];
      toast(linked ? `‘${linked.title}’에 반영했어요.` : '답변을 저장했어요.', 'success', {
        actionLabel: '되돌리기',
        onAction: () => {
          store.undo();
          rerenderNotifications();
        },
      });
    }
    rerenderNotifications();
    return;
  }
  if (kind === 'restore') {
    store.restoreQuestion(qid);
    toast('다시 열었어요.');
    rerenderNotifications();
    return;
  }
  if (kind === 'opennow') {
    const q = store.getState().questions.find((x) => x.id === qid);
    if (q && q.status !== 'open') store.restoreQuestion(q.id);
    questionTab = 'now';
    rerenderNotifications();
  }
}

/* ---- 날짜 · D-day 포맷 ---- */
function tvDateHeading(todayStr) {
  const p = String(todayStr || '').split('-').map(Number);
  if (p.length < 3) return '';
  const d = new Date(p[0], p[1] - 1, p[2]);
  return `${p[1]}월 ${p[2]}일 ${'일월화수목금토'[d.getDay()]}요일`;
}
function tvDayMonth(dateStr) {
  const p = String(dateStr || '').split('-').map(Number);
  if (p.length < 3) return String(dateStr || '');
  const d = new Date(p[0], p[1] - 1, p[2]);
  return `${p[1]}월 ${p[2]}일 ${'일월화수목금토'[d.getDay()]}요일`;
}
function tvDday(dateStr, todayStr) {
  const dd = diffDays(todayStr, dateStr);
  if (dd == null) return '';
  if (dd === 0) return 'D-day';
  return dd < 0 ? `D+${-dd}` : `D-${dd}`;
}

function tvTodayRow(r) {
  const it = r.item;
  const isDone = it.status === 'done';
  const due = effectiveDueAt(it);
  const dd = due ? diffDays(store.today(), due) : null;
  const overdue = r.kind === 'overdue' || (dd != null && dd < 0 && !isDone);
  const dateTxt = due ? `${overdue ? tvDday(due, store.today()) : tvDday(due, store.today()) || ''}` : '';
  return `<div class="tv-row${isDone ? ' is-done' : ''}" data-tv-row="${it.id}">
    <button type="button" class="tv-check${isDone ? ' is-on' : ''}" data-tv-act="complete" data-id="${it.id}" aria-label="${isDone ? '완료 취소' : '완료 처리'}" title="${isDone ? '완료 취소' : '완료 처리'}">${isDone ? '✓' : ''}</button>
    <button type="button" class="tv-row-title" data-tv-act="edit" data-id="${it.id}" title="${esc(it.title)} — 상세 보기">${esc(it.title)}</button>
    ${it.important ? '<span class="tv-star" title="중요 작업" aria-label="중요">★</span>' : ''}
    ${dateTxt ? `<span class="tv-row-date${overdue ? ' is-overdue' : dd === 0 ? ' is-today' : ''}" title="마감일 ${esc(due || '')}">${esc(dateTxt)}</span>` : ''}
  </div>`;
}

function tvProjectRow(p, prevPct) {
  const dueTxt = p.dueDays == null ? '' : p.dueDays < 0 ? `D+${-p.dueDays}` : p.dueDays === 0 ? 'D-day' : `D-${p.dueDays}`;
  return `<button type="button" class="tv-proj${p.item.status === 'done' ? ' is-done' : ''}" data-tv-act="project" data-id="${p.item.id}" title="노드 캔버스에서 ‘${esc(p.item.title)}’ 프로젝트로 이동">
    <span class="tv-proj-top">
      <span class="tv-proj-name">${esc(p.item.title)}</span>
      <span class="tv-proj-meta">${dueTxt ? `<span class="tv-proj-due${p.dueDays < 0 ? ' is-overdue' : ''}">${dueTxt}</span>` : ''}<span class="tv-proj-pct">${p.pct}%</span></span>
    </span>
    <span class="tv-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.pct}" aria-label="${esc(p.item.title)} 진행률 ${p.pct}%"><i data-tv-bar="p:${p.item.id}" data-pct="${p.pct}" style="width:${prevPct || 0}%"></i></span>
    <span class="tv-proj-count">${p.total ? `${p.done} / ${p.total} 작업 완료` : '하위 작업 없음'}</span>
  </button>`;
}

/** `2026-12-29` → { num: '29', wk: '화' } — 예정 카드의 작은 날짜 블록 */
function tvDayBlock(dateStr) {
  const p = String(dateStr || '').split('-').map(Number);
  if (p.length < 3) return { num: String(dateStr || ''), wk: '' };
  const d = new Date(p[0], p[1] - 1, p[2]);
  return { num: String(p[2]).padStart(2, '0'), wk: '일월화수목금토'[d.getDay()] };
}

function tvUpcomingSection(model) {
  const groups = new Map(); // dateStr → rows
  for (const r of model.upcoming) {
    const d = effectiveDueAt(r.item);
    if (!d) continue;
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d).push(r);
  }
  const dates = Array.from(groups.keys()).sort();
  let html = '';
  for (const d of dates) {
    const rows = groups.get(d).slice().sort((a, b) => (b.item.important ? 1 : 0) - (a.item.important ? 1 : 0) || String(a.item.title).localeCompare(String(b.item.title)));
    const db = tvDayBlock(d);
    html += `<div class="tv-up-group">
      <div class="tv-up-datebox" title="${esc(tvDayMonth(d))} · ${esc(tvDday(d, store.today()))}" aria-label="${esc(tvDayMonth(d))} ${esc(tvDday(d, store.today()))}">
        <span class="tv-up-daynum">${esc(db.num)}</span>
        <span class="tv-up-daywk">${esc(db.wk)}</span>
      </div>
      <div class="tv-up-rows">${rows.map((r) => tvUpcomingRow(r)).join('')}</div>
    </div>`;
  }
  return html || '<div class="tv-empty">예정 작업이 없어요.</div>';
}

/** 10절 미정 열 — 프로젝트에 속하지 않고 날짜도 없는 독립 작업(좌측 목록과 같은 모델). */
function tvUndatedSection(st, today) {
  const lm = buildUnifiedLeftModel(st, today);
  const rows = (lm.undated || []).filter((it) => keepVisibleByDoneFilter(st, it));
  if (!rows.length) return '<div class="tv-empty">날짜 미정 작업이 없어요.</div>';
  return rows.map((it) => tvTodayRow({ item: it, kind: 'undated' })).join('');
}

function tvUpcomingRow(r) {
  const it = r.item;
  const isNote = it.type === 'note';
  const isDone = it.status === 'done';
  return `<div class="tv-row tv-up-row${isDone ? ' is-done' : ''}" data-tv-row="${it.id}">
    ${isNote
      ? `<span class="tv-note-dot" aria-hidden="true">✎</span>`
      : `<button type="button" class="tv-check${isDone ? ' is-on' : ''}" data-tv-act="complete" data-id="${it.id}" aria-label="${isDone ? '완료 취소' : '완료 처리'}" title="${isDone ? '완료 취소' : '완료 처리'}">${isDone ? '✓' : ''}</button>`}
    <button type="button" class="tv-row-title" data-tv-act="edit" data-id="${it.id}" title="${esc(it.title)} — 상세 보기">${esc(it.title)}</button>
    ${it.important ? '<span class="tv-star" title="중요 작업" aria-label="중요">★</span>' : ''}
  </div>`;
}

function tvQuestionWidget(notifModel) {
  const due = notifModel.due;
  if (!due.length) return '<div class="tv-empty">확인할 알림이 없어요</div>';
  if (todayQuestionIndex >= due.length) todayQuestionIndex = 0;
  if (todayQuestionIndex < 0) todayQuestionIndex = 0;
  const entry = due[todayQuestionIndex];
  const qid = entry.id;
  const choices = (entry.choices || []).slice(0, 3);
  const primary = entry.primary || bentoQuestionPrimary({ choices });
  const btns = choices
    .map((c, i) => {
      if (i === 0 && primary.isToday) return `<button type="button" class="tv-q-choice tv-q-primary" data-tq-act="confirm" data-qid="${esc(qid)}" title="${esc(c)}">오늘로 확정</button>`;
      return `<button type="button" class="tv-q-choice${i === 0 ? ' tv-q-primary' : ''}" data-tq-act="answer" data-qid="${esc(qid)}" data-choice="${esc(c)}">${esc(c)}</button>`;
    })
    .join('');
  const taskHtml = entry.itemId
    ? `<button type="button" class="tv-q-task tv-q-task-link" data-notif-item="${esc(entry.itemId)}" title="노드 캔버스에서 찾아가기">${esc(entry.itemTitle || '알림')}</button>`
    : `<span class="tv-q-task">${esc(entry.itemTitle || '알림')}</span>`;
  return `<div class="tv-q" data-tq-id="${esc(qid)}">
    <div class="tv-q-top">${taskHtml}<span class="tv-q-count" aria-label="질문 ${todayQuestionIndex + 1} / ${due.length}">${todayQuestionIndex + 1} / ${due.length}</span></div>
    <p class="tv-q-text">${esc(entry.text || '')}</p>
    ${choices.length ? `<div class="tv-q-choices">${btns}</div>` : ''}
    <div class="tv-q-custom-row">
      <button type="button" class="tv-q-link" data-tq-act="custom-toggle" data-qid="${esc(qid)}" aria-expanded="${todayQuestionCustomOpen ? 'true' : 'false'}">직접 입력</button>
      <span class="tv-q-dot" aria-hidden="true">·</span>
      <button type="button" class="tv-q-link" data-tq-act="snooze-toggle" data-qid="${esc(qid)}" aria-expanded="${todayQuestionSnoozeOpen ? 'true' : 'false'}">나중에 답하기</button>
    </div>
    ${todayQuestionCustomOpen || !choices.length
      ? `<form class="tv-q-form" data-tq-free="${esc(qid)}"><input type="text" class="tv-q-input" data-tq-input placeholder="답변을 입력하세요" aria-label="직접 답변" autocomplete="off" /><button type="submit" class="tv-q-choice tv-q-primary">답변</button></form>`
      : ''}
    ${todayQuestionSnoozeOpen
      ? `<div class="tv-q-snooze" role="group" aria-label="나중에 답하기">
          <button type="button" class="tv-q-choice" data-tq-act="snooze" data-qid="${esc(qid)}" data-mode="1h">1시간 뒤</button>
          <button type="button" class="tv-q-choice" data-tq-act="snooze" data-qid="${esc(qid)}" data-mode="3h">3시간 뒤</button>
          <button type="button" class="tv-q-choice" data-tq-act="snooze" data-qid="${esc(qid)}" data-mode="tomorrow">내일 오전 9시</button>
        </div>`
      : ''}
  </div>`;
}

/* ---- 4절 위젯 컴팩트 2열 배치(추가/삭제 없는 고정 4위젯) ---- */
function defaultTodayLayout() {
  return {
    today: { xPct: 0, y: 0, wPct: 49.5, autoH: true },
    projects: { xPct: 50.5, y: 0, wPct: 49.5, autoH: true },
    upcoming: { xPct: 0, wPct: 49.5, autoH: true },
    questions: { xPct: 50.5, wPct: 49.5, autoH: true },
  };
}
function getEffectiveTodayLayout() {
  const stored = normalizeTodayLayout(store.getState().settings.todayLayout || {});
  const def = defaultTodayLayout();
  const out = {};
  for (const k of T_WIDGET_KEYS) {
    const b = def[k];
    const s = stored[k] || {};
    // 사용자가 직접 세로 리사이즈(manualHeight=true)한 경우에만 저장된 높이(h)를 쓴다.
    // 그 밖의 저장값(구버전의 autoH:false+h, 스왑으로 넘어온 h 등)은 콘텐츠 높이에 딱 맞게 그린다(빈 여백 방지).
    const manual = s.manualHeight === true && Number.isFinite(s.h);
    out[k] = {
      xPct: Number.isFinite(s.xPct) ? s.xPct : b.xPct,
      y: Number.isFinite(s.y) ? s.y : Number.isFinite(b.y) ? b.y : null,
      wPct: Number.isFinite(s.wPct) ? s.wPct : b.wPct,
      h: manual ? s.h : null,
      contentH: manual && Number.isFinite(s.contentH) ? s.contentH : null,
      autoH: !manual,
      manualHeight: manual,
      manualWidth: s.manualWidth === true,
    };
  }
  return out;
}
/**
 * 컴팩트 2열 패킹: 위젯 4개는 고정이므로 항상 y=0 부터 빈틈없이 쌓는다.
 *  - 가로 범위가 겹치는 위젯은 바로 위 위젯 아래(T_WIDGET_GAP)에 밀착 → 위젯을 줄이면 아래 위젯이 자동으로 올라온다
 *  - order(키 배열)가 있으면 그 위→아래 순서를, 없으면 저장된 y → x 순서를 따른다
 */
function resolveWidgetOverlaps(list, order) {
  const rankOf = (it) => {
    if (Array.isArray(order)) {
      const i = order.indexOf(it.key);
      if (i !== -1) return i;
    }
    const ry = Number.isFinite(it.rawY) ? it.rawY : 1e9;
    return 1e6 + ry * 1000 + it.x * 0.01 + T_WIDGET_KEYS.indexOf(it.key) * 0.0001;
  };
  const ordered = list.slice().sort((a, b) => rankOf(a) - rankOf(b));
  const placed = [];
  for (const it of ordered) {
    let floor = null;
    for (const p of placed) {
      const xOverlap = it.x < p.x + p.w - 1 && it.x + it.w > p.x + 1;
      if (xOverlap) floor = floor == null ? p.y + p.h : Math.max(floor, p.y + p.h);
    }
    it.y = floor == null ? 0 : Math.round(floor + T_WIDGET_GAP);
    placed.push(it);
  }
  return placed;
}
function todayWidgetOrder(layout, override) {
  const eff = Object.assign({}, layout || {}, override || {});
  return T_WIDGET_KEYS.slice().sort((a, b) => {
    const ea = eff[a] || {}, eb = eff[b] || {};
    const ya = Number.isFinite(ea.y) ? ea.y : 1e9, yb = Number.isFinite(eb.y) ? eb.y : 1e9;
    return (ya - yb) || ((ea.xPct || 0) - (eb.xPct || 0)) || (T_WIDGET_KEYS.indexOf(a) - T_WIDGET_KEYS.indexOf(b));
  });
}
/**
 * 현재 DOM 의 위젯 크기를 측정해 겹치지 않게 재배치한다.
 *  - autoH 위젯은 콘텐츠 높이로 자동 조절, 사용자가 지정한 높이는 유지
 *  - save=true 이면 사용자 조작 결과를 settings.todayLayout 에 저장(1커밋 = Undo 1단계)
 */
function layoutTodayWidgets(opts) {
  const o = opts || {};
  if (!todayCardsEl || !todayCardsEl.querySelectorAll) return;
  const els = Array.from(todayCardsEl.querySelectorAll('.tv-widget'));
  if (!els.length) return;
  const containerW = Math.max(560, todayCardsEl.clientWidth || 1200);
  const layout = Object.assign({}, getEffectiveTodayLayout(), o.override || {});
  const minW = Math.max(240, Math.round(T_WIDGET_MIN_W * (Number(store.getState().settings.uiFontScale) || 1)));
  // 좌/우 2열의 X 좌표·너비는 컬럼 단위로 계산한다 — 열 사이 가로 간격은 항상 T_WIDGET_GAP(14px).
  // 사용자가 가로 너비를 직접 조절(manualWidth)하지 않은 기본 상태에서는 (W - 14) / 2 로 정확히 반반을 나눈다.
  const isRightColumn = isTodayRightColumn;
  let leftManualW = null;
  let rightManualW = null;
  for (const el of els) {
    const l = layout[el.dataset.widget] || {};
    if (l.manualWidth !== true || !Number.isFinite(l.wPct)) continue;
    const wpx = Math.round((l.wPct / 100) * containerW);
    if (isRightColumn(l)) { if (rightManualW == null) rightManualW = wpx; }
    else if (leftManualW == null) leftManualW = wpx;
  }
  const maxCol1W = Math.max(minW, containerW - T_WIDGET_GAP - minW);
  const col1X = 0;
  const col1W = leftManualW != null ? Math.max(minW, Math.min(maxCol1W, leftManualW)) : Math.max(minW, Math.round((containerW - T_WIDGET_GAP) / 2));
  const col2X = col1W + T_WIDGET_GAP;
  const col2W = Math.max(minW, rightManualW != null ? Math.min(Math.max(minW, containerW - col2X), rightManualW) : containerW - col2X);
  const items = [];
  for (const el of els) {
    const key = el.dataset.widget;
    const l = layout[key] || {};
    const rightCol = isRightColumn(l);
    const x = rightCol ? col2X : col1X;
    const w = rightCol ? col2W : col1W;
    let h;
    let autoH = true;
    let contentH = null;
    const manual = l.manualHeight === true && Number.isFinite(l.h);
    if (o.dragState && o.dragState.key === key) {
      h = o.dragState.h;
      autoH = false;
    } else {
      // 자연 높이 측정: 높이 제한 해제 후 측정
      el.style.height = 'auto';
      el.classList.add('is-autoh');
      const body = el.querySelector('.tv-w-body');
      const head = el.querySelector('.tv-w-head');
      const extra = el.querySelector('.tv-quick-form');
      const rawNaturalH = Math.round((body ? body.scrollHeight : 0) + (head ? head.offsetHeight : 44) + (extra ? extra.offsetHeight : 0) + 2);
      const naturalH = Math.max(T_WIDGET_MIN_H, rawNaturalH);
      contentH = naturalH;
      if (manual) {
        // 직접 리사이즈한 높이 유지. 단 콘텐츠가 그때보다 줄었으면 빈 여백이 남지 않게 콘텐츠에 맞춘다.
        const ch = Number.isFinite(l.contentH) ? l.contentH : null;
        if (ch != null && naturalH < ch - 2) {
          h = rawNaturalH;
          autoH = true;
        } else {
          h = Math.max(T_WIDGET_MIN_H, Math.round(Number(l.h)));
          autoH = false;
        }
      } else {
        h = rawNaturalH;
        autoH = true;
      }
    }
    items.push({ key, x, rawY: Number.isFinite(l.y) ? Math.round(l.y) : null, y: Number.isFinite(l.y) ? Math.round(l.y) : null, w, h, autoH, contentH, el, manualWidth: l.manualWidth === true });
  }
  // 1차: 열 위치·너비를 먼저 적용한다(줄바꿈 폭이 정해져야 실제 렌더 높이를 잴 수 있다)
  for (const it of items) {
    it.el.style.left = it.x + 'px';
    it.el.style.width = it.w + 'px';
    if (o.dragState && o.dragState.key === it.key) continue;
    if (it.autoH) {
      it.el.classList.add('is-autoh');
      it.el.style.height = 'auto';
    } else {
      it.el.classList.remove('is-autoh');
      it.el.style.height = it.h + 'px';
    }
  }
  // 2차: autoH 위젯은 T_WIDGET_MIN_H(120px)로 부풀리지 않고 실제 렌더 높이를 측정한다.
  //      그래야 짧은 위젯 아래 세로 간격이 정확히 T_WIDGET_GAP(14px) 이 된다(기존에는 120px 와 실제 높이 차이만큼 간격이 벌어졌다).
  for (const it of items) {
    if (!it.autoH) continue;
    if (o.dragState && o.dragState.key === it.key) continue;
    const rect = typeof it.el.getBoundingClientRect === 'function' ? it.el.getBoundingClientRect() : null;
    const measured = Math.ceil((rect && rect.height) || it.el.offsetHeight || 0);
    if (measured > 0) it.h = measured;
  }
  const resolved = resolveWidgetOverlaps(items, o.order);
  let maxBottom = 0;
  for (const it of resolved) {
    it.el.style.left = it.x + 'px';
    it.el.style.top = it.y + 'px';
    it.el.style.width = it.w + 'px';
    if (it.autoH) {
      it.el.classList.add('is-autoh');
      it.el.style.height = 'auto';
      // 높이는 CSS min-height/콘텐츠에 맡기고 겹침 계산은 측정값(it.h) 사용
    } else {
      it.el.classList.remove('is-autoh');
      it.el.style.height = it.h + 'px';
    }
    maxBottom = Math.max(maxBottom, it.y + it.h);
  }
  todayCardsEl.style.minHeight = Math.max(200, maxBottom + 8) + 'px';
  const effective = {};
  const override = o.override || {};
  for (const it of resolved) {
    effective[it.key] = {
      xPct: Math.round((it.x / containerW) * 10000) / 100,
      y: it.y,
      wPct: Math.round((it.w / containerW) * 10000) / 100,
      h: it.autoH ? null : it.h,
      contentH: it.autoH ? null : it.contentH,
      autoH: it.autoH,
      manualHeight: !it.autoH,
      manualWidth: it.manualWidth === true,
    };
  }
  // 저장 시 autoH 위젯은 h=null 로 둔다(다음 렌더에서 콘텐츠에 맞춰 자동)
  todayEffectiveLayout = effective;
  if (o.save) {
    const toSave = {};
    for (const it of resolved) {
      const e = effective[it.key];
      const base = Object.assign({}, override[it.key] || {}, { xPct: e.xPct, y: e.y, wPct: e.wPct, autoH: e.autoH, manualHeight: e.manualHeight });
      if (e.manualWidth === true) base.manualWidth = true;
      else delete base.manualWidth;
      if (!e.autoH && e.h != null) base.h = e.h;
      else delete base.h;
      if (!e.autoH && e.contentH != null) base.contentH = e.contentH;
      else delete base.contentH;
      toSave[it.key] = base;
    }
    store.setTodayLayout(toSave, { label: o.label || '위젯 배치 변경' });
  }
}

const TV_ICON = {
  sun: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.3 4.3l1.6 1.6M18.1 18.1l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.3 19.7l1.6-1.6M18.1 5.9l1.6-1.6"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  inbox: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 13.5 6.2 5h11.6L20 13.5V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18v-4.5Z"/><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20"/></svg>',
  folder: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 4 1.6 5.6 2 6H4c.4-.4 2-2 2-6Z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>',
  flame: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3c.6 3.2-2.2 4.6-2.2 7.4a2.4 2.4 0 0 0 4.8 0c0-1-.3-1.8-.8-2.6 2.6 1.2 4.6 3.8 4.6 6.7A6.4 6.4 0 0 1 5.6 14.5C5.6 9.7 9.6 6.9 12 3Z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  calendarSm: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  layers: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3.5 12.5 8.5 4.7 8.5-4.7"/><path d="m3.5 16.5 8.5 4.7 8.5-4.7"/></svg>',
  timer: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6M9.5 3h5"/></svg>',
  note: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 8.5h8M8 12h8M8 15.5h5"/></svg>',
};

/** 13절 상단 공지형 확인 필요 배너 — 한 번에 1개 질문 · 좌우 화살표(이전/다음) · 1/N · 바로 누르는 선택지 · 나중에 답하기. */
function tvAlertBanner(notifModel) {
  const due = (notifModel && notifModel.due) || [];
  const count = due.length;
  if (!count) {
    return `<div class="tv-alert-inner is-empty" data-widget="questions"><span class="tv-alert-tag">${TV_ICON.bell} 확인 필요</span><span class="tv-alert-none">확인할 알림이 없어요</span></div>`;
  }
  if (todayQuestionIndex >= count) todayQuestionIndex = 0;
  if (todayQuestionIndex < 0) todayQuestionIndex = 0;
  const entry = due[todayQuestionIndex];
  const qid = entry.id;
  const choices = (entry.choices || []).slice(0, 3);
  const primary = entry.primary || bentoQuestionPrimary({ choices });
  const btns = choices
    .map((c, i) => {
      if (i === 0 && primary.isToday) {
        return `<button type="button" class="tv-q-choice tv-q-primary" data-tq-act="confirm" data-qid="${esc(qid)}" title="${esc(c)}">오늘로 확정</button>`;
      }
      return `<button type="button" class="tv-q-choice${i === 0 ? ' tv-q-primary' : ''}" data-tq-act="answer" data-qid="${esc(qid)}" data-choice="${esc(c)}">${esc(c)}</button>`;
    })
    .join('');
  const taskHtml = entry.itemId
    ? `<button type="button" class="tv-q-task tv-q-task-link" data-notif-item="${esc(entry.itemId)}" title="노드 캔버스에서 찾아가기">${esc(entry.itemTitle || '알림')}</button>`
    : `<span class="tv-q-task">${esc(entry.itemTitle || '알림')}</span>`;
  const isOpen = !!todayAlertOpen;
  return `<div class="tv-alert-inner${isOpen ? ' is-open' : ''}" data-widget="questions" data-tq-id="${esc(qid)}">
    <span class="tv-alert-tag">${TV_ICON.bell} 확인 필요</span>
    <div class="tv-alert-main">
      <div class="tv-alert-line" data-tq-act="toggle" role="button" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}" title="${isOpen ? '접기' : '눌러서 질문과 답변 보기'}">
        ${taskHtml}
        <p class="tv-q-text">${esc(entry.text || '')}</p>
        <span class="tv-alert-open-hint" aria-hidden="true">${isOpen ? '접기' : '답하기'}</span>
      </div>
      <div class="tv-alert-detail"${isOpen ? '' : ' hidden'}>
        ${choices.length ? `<div class="tv-q-choices">${btns}</div>` : ''}
        <div class="tv-q-custom-row">
          <button type="button" class="tv-q-link" data-tq-act="custom-toggle" data-qid="${esc(qid)}" aria-expanded="${todayQuestionCustomOpen ? 'true' : 'false'}">직접 입력</button>
          <span class="tv-q-dot" aria-hidden="true">·</span>
          <button type="button" class="tv-q-link" data-tq-act="snooze-toggle" data-qid="${esc(qid)}" aria-expanded="${todayQuestionSnoozeOpen ? 'true' : 'false'}">나중에 답하기</button>
        </div>
        ${todayQuestionCustomOpen || !choices.length
          ? `<form class="tv-q-form" data-tq-free="${esc(qid)}"><input type="text" class="tv-q-input" data-tq-input placeholder="답변을 입력하세요" aria-label="직접 답변" autocomplete="off" /><button type="submit" class="tv-q-choice tv-q-primary">답변</button></form>`
          : ''}
        ${todayQuestionSnoozeOpen
          ? `<div class="tv-q-snooze" role="group" aria-label="나중에 답하기">
              <button type="button" class="tv-q-choice" data-tq-act="snooze" data-qid="${esc(qid)}" data-mode="1h">1시간 뒤</button>
              <button type="button" class="tv-q-choice" data-tq-act="snooze" data-qid="${esc(qid)}" data-mode="3h">3시간 뒤</button>
              <button type="button" class="tv-q-choice" data-tq-act="snooze" data-qid="${esc(qid)}" data-mode="tomorrow">내일 오전 9시</button>
            </div>`
          : ''}
      </div>
    </div>
    <div class="tv-alert-nav" role="group" aria-label="질문 이동">
      <button type="button" class="tv-alert-arrow" data-tq-act="prev" aria-label="이전 질문" title="이전 질문"${todayQuestionIndex <= 0 ? ' disabled' : ''}>‹</button>
      <span class="tv-alert-pos" aria-label="질문 ${todayQuestionIndex + 1} / ${count}">${todayQuestionIndex + 1} / ${count}</span>
      <button type="button" class="tv-alert-arrow" data-tq-act="next" aria-label="다음 질문" title="다음 질문"${todayQuestionIndex >= count - 1 ? ' disabled' : ''}>›</button>
    </div>
    <button type="button" class="tv-alert-chev" data-tq-act="toggle" aria-label="${isOpen ? '질문 접기' : '질문 펼치기'}" aria-expanded="${isOpen ? 'true' : 'false'}" title="${isOpen ? '접기' : '펼치기'}">${isOpen ? '⌃' : '⌄'}</button>
  </div>`;
}

function renderToday() {
  // r15: 홈 화면은 자유 배치 워크스페이스(home.js)가 그린다. 레거시 r11 렌더는 사용하지 않는다.
  if (homeController) return homeController.render();
  if (!todayKpisEl || !todayCardsEl) return;
  if (widgetDrag && widgetDrag.active) return;
  const st = store.getState();
  const today = store.today();
  const model = buildBentoModel(st, today, store.now());
  const notifModel = buildNotificationModel(st, today, store.now());
  const k = model.kpi;

  // ---- 날짜 (14절 — PC·모바일 공통, 자정 지나면 자동 갱신) ----
  const dateTxt = tvDateHeading(today);
  if (todayDateEl) todayDateEl.textContent = dateTxt;
  setTopbarDateText(dateTxt);

  // ---- ① 확인 필요 알림(한 줄 공지형 — 클릭하면 질문과 답변 버튼 펼침) ----
  if (todayAlertEl) todayAlertEl.innerHTML = tvAlertBanner(notifModel);

  // ---- ② 가로 요약 바(진행률 링 + 핵심 통계) ----
  const prevRing = todayPrevRing == null ? 0 : todayPrevRing;
  const ringPct = k.completionPct;
  const remainTxt = k.todayTotal === 0 ? '할 일 없음' : k.today > 0 ? `남은 ${k.today}개` : '모두 완료';
  todayKpisEl.innerHTML = `
    <div class="tv-sum-item tv-sum-static tv-sum-progress-cell" data-kpi="completion" title="오늘 진행률 ${ringPct}% · ${k.todayDone}/${k.todayTotal} 완료">
      <span class="tv-ring" role="img" aria-label="오늘 진행률 ${ringPct}%">
        <svg viewBox="0 0 64 64" aria-hidden="true"><circle class="tv-ring-bg" cx="32" cy="32" r="26"></circle><circle class="tv-ring-fg" data-tv-ring data-pct="${ringPct}" cx="32" cy="32" r="26" pathLength="100" style="stroke-dasharray:100;stroke-dashoffset:${100 - prevRing}"></circle></svg>
        <b class="tv-ring-num">${ringPct}%</b>
      </span>
      <span class="tv-sum-col tv-sum-label">오늘 진행률<small>${k.todayDone} / ${k.todayTotal} 완료</small></span>
    </div>
    <button type="button" class="tv-sum-item" data-kpi="today" title="오늘 작업만 보기 필터 — 오늘 할 일 전체 ${k.todayTotal}개 · ${remainTxt}">
      <span class="tv-sum-ico" aria-hidden="true">${TV_ICON.sun}</span>
      <span class="tv-sum-col"><span class="tv-sum-label">오늘 할 일</span><span class="tv-sum-num">${k.todayTotal}</span><span class="tv-sum-sub">${remainTxt}</span></span>
    </button>
    <div class="tv-sum-item tv-sum-static" title="다가오는 일정 ${model.upcoming.length}개">
      <span class="tv-sum-ico" aria-hidden="true">${TV_ICON.calendar}</span>
      <span class="tv-sum-col"><span class="tv-sum-label">다가오는 일정</span><span class="tv-sum-num">${model.upcoming.length}</span></span>
    </div>
    <button type="button" class="tv-sum-item" data-kpi="projects" title="진행 중 프로젝트 보기">
      <span class="tv-sum-ico" aria-hidden="true">${TV_ICON.layers}</span>
      <span class="tv-sum-col"><span class="tv-sum-label">진행 중 프로젝트</span><span class="tv-sum-num">${model.counts.projects}</span></span>
    </button>
    <button type="button" class="tv-sum-item" data-kpi="overdue" title="기한 초과 작업만 보기 필터">
      <span class="tv-sum-ico" aria-hidden="true">${TV_ICON.flame}</span>
      <span class="tv-sum-col"><span class="tv-sum-label">기한 초과</span><span class="tv-sum-num${k.overdue ? ' is-overdue' : ''}">${k.overdue}</span></span>
    </button>`;

  // ---- ③④⑤ 3열 보드(오늘 / 예정 / 미정) + 진행 중 프로젝트 ----
  const quickPlaceholder = (key) => TODAY_QUICK_PLACEHOLDER[key] || '';
  const headTools = (key) => {
    const quickable = key === 'today' || key === 'projects' || key === 'upcoming' || key === 'undated';
    return `${quickable ? `<button type="button" class="tv-w-add" data-tv-quick-add="${key}" aria-label="${esc(T_WIDGET_LABEL[key])}에 추가" title="추가" aria-expanded="${todayQuickAdd && todayQuickAdd.card === key ? 'true' : 'false'}">＋</button>` : ''}`;
  };
  const quickForm = (key) =>
    todayQuickAdd && todayQuickAdd.card === key
      ? `<form class="tv-quick-form" data-tv-quick-form="${key}" autocomplete="off">
          <input type="text" class="tv-quick-input" data-tv-quick-input="${key}" value="${esc(todayQuickAdd.draft || '')}" placeholder="${esc(quickPlaceholder(key))}" aria-label="${esc(T_WIDGET_LABEL[key])} 빠른 추가 입력" />
          <button type="submit" class="tv-quick-submit" title="추가 (Enter)">추가</button>
          <button type="button" class="tv-quick-cancel" data-tv-quick-cancel="${key}" title="취소 (Esc)" aria-label="취소">✕</button>
        </form>`
      : '';
  const colHead = (key, icon, label, count) => `<header class="tv-w-head">
      <span class="tv-w-ico" aria-hidden="true">${icon}</span>
      <h2 class="tv-w-title">${label}</h2>
      <span class="tv-w-count">${count}</span>
      <span class="tv-w-tools">${headTools(key)}</span>
    </header>`;

  // ③ 오늘 — 얇은 라임 진행률 바 + 오늘 할 일 + 접을 수 있는 '이전 미완료'(기한 초과)
  const overdueFocus = model.focus.filter((r) => r.kind === 'overdue');
  const todayOnlyFocus = model.focus.filter((r) => r.kind !== 'overdue');
  const todayRowsHtml = todayOnlyFocus.map((r) => tvTodayRow(r)).join('');
  const overdueRowsHtml = overdueFocus.map((r) => tvTodayRow(r)).join('');
  const emptyTodayHtml = todayOnlyFocus.length || overdueFocus.length ? '' : '<div class="tv-empty">오늘 할 일이 없어요. 여유로운 하루네요.</div>';
  const todayPrevBlock = overdueFocus.length
    ? `<div class="tv-prev-block">
        <button type="button" class="tv-prev-toggle" data-tv-act="toggle-overdue" aria-expanded="${todayPrevOpen ? 'true' : 'false'}" title="이전 미완료 작업 펼치기/접기">
          <span class="tv-prev-ico" aria-hidden="true">${TV_ICON.clock}</span>
          <span>이전 미완료 ${overdueFocus.length}</span>
          <span class="tv-prev-chev" aria-hidden="true">${todayPrevOpen ? '⌃' : '⌄'}</span>
        </button>
        ${todayPrevOpen ? `<div class="tv-prev-list">${overdueRowsHtml}</div>` : ''}
      </div>`
    : '';
  const todayHtml = `<article class="tv-widget tv-w-today" data-widget="today" aria-label="오늘">
    ${colHead('today', TV_ICON.sun, '오늘', model.counts.focus)}
    <div class="tv-today-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${ringPct}" aria-label="오늘 진행률 ${ringPct}%"><i data-tv-bar="today" data-pct="${ringPct}" style="width:${prevRing}%"></i></div>
    ${quickForm('today')}
    <div class="tv-w-body">${todayRowsHtml}${emptyTodayHtml}${todayPrevBlock}</div>
  </article>`;

  // ⑤-1 예정 — 날짜 블록(숫자+요일) + 해당 날짜 할 일 목록 2컬럼
  const upcomingHtml = `<article class="tv-widget tv-w-upcoming" data-widget="upcoming" aria-label="예정">
    ${colHead('upcoming', TV_ICON.calendar, '예정', model.upcoming.length)}
    ${quickForm('upcoming')}
    <div class="tv-w-body tv-up-body">${tvUpcomingSection(model)}</div>
  </article>`;

  // ⑤-2 미정 — 하단 점선 '+ 빠른 추가'
  const lm = buildUnifiedLeftModel(st, today);
  const undatedCount = (lm.undated || []).filter((it) => keepVisibleByDoneFilter(st, it)).length;
  const undatedHtml = `<article class="tv-widget tv-w-undated" data-widget="undated" aria-label="미정">
    ${colHead('undated', TV_ICON.inbox, '미정', undatedCount)}
    ${quickForm('undated')}
    <div class="tv-w-body tv-undated-body">${tvUndatedSection(st, today)}
      <button type="button" class="tv-undated-add" data-tv-quick-add="undated" aria-expanded="${todayQuickAdd && todayQuickAdd.card === 'undated' ? 'true' : 'false'}" title="미정 할 일 추가">＋ 빠른 추가</button>
    </div>
  </article>`;

  // ④ 진행 중 프로젝트
  const projectRows = model.projects.map((p) => {
    const key = 'p:' + p.item.id;
    const prev = bentoPrevPct.has(key) ? bentoPrevPct.get(key) : 0;
    return tvProjectRow(p, prev);
  });
  const projectsHtml = `<article class="tv-widget tv-w-projects" data-widget="projects" aria-label="진행 중 프로젝트">
    ${colHead('projects', TV_ICON.folder, '진행 중 프로젝트', model.counts.projects)}
    ${quickForm('projects')}
    <div class="tv-w-body tv-projects-grid">${projectRows.length ? projectRows.join('') : '<div class="tv-empty">진행 중인 프로젝트가 없어요.</div>'}</div>
  </article>`;

  todayCardsEl.innerHTML = todayHtml + upcomingHtml + undatedHtml + projectsHtml;
  // ---- 우측 레일(미니 캘린더 · 포커스 타이머 · 오늘의 메모) + 좌측 내비 알림 배지 ----
  renderTvRail(notifModel);
  const applyLayoutNow = () => {
    if (todayQuickAdd && todayCardsEl.querySelector) {
      const qinp = todayCardsEl.querySelector('[data-tv-quick-input]');
      if (qinp && qinp.focus) qinp.focus();
    }
    const bars = todayCardsEl.querySelectorAll ? todayCardsEl.querySelectorAll('[data-tv-bar]') : [];
    for (let i = 0; i < bars.length; i += 1) {
      const b = bars[i];
      const pct = Number(b.dataset.pct != null ? b.dataset.pct : b.style.width.replace('%', '') || 0);
      b.style.width = pct + '%';
    }
    const ring = todayKpisEl.querySelector ? todayKpisEl.querySelector('[data-tv-ring]') : null;
    if (ring && ring.style) {
      const pct = Number(ring.dataset.pct || 0);
      ring.style.strokeDashoffset = String(100 - pct);
      todayPrevRing = pct;
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(applyLayoutNow);
  else applyLayoutNow();
}

/* ----------------------------------------------------------------------------
   r11 — 우측 위젯: 미니 캘린더 · 포커스 타이머 · 오늘의 메모 (모두 실제 데이터·동작)
   -------------------------------------------------------------------------- */
function renderTvRail(notifModel) {
  renderTvCalendar();
  renderFocusTimerCard();
  renderTvNotes();
  const badge = document.getElementById('tv-nav-alert-count');
  if (badge) {
    const n = (notifModel && notifModel.due ? notifModel.due.length : ((getNotificationModel && getNotificationModel().due) || []).length) || 0;
    badge.textContent = String(n);
    badge.hidden = !n;
  }
}

/* ---- 미니 캘린더 ---- */
function renderTvCalendar() {
  const el = document.getElementById('tv-cal');
  if (!el) return;
  const today = store.today();
  const tp = today.split('-').map(Number);
  if (!tvCalView) tvCalView = { y: tp[0], m: tp[1] };
  if (!tvCalSelected) tvCalSelected = today;
  const y = tvCalView.y, m = tvCalView.m;
  const first = new Date(y, m - 1, 1);
  const startWd = first.getDay();
  const days = new Date(y, m, 0).getDate();
  const st = store.getState();
  const byDate = new Map();
  for (const it of Object.values(st.items || {})) {
    if (!it || it.type === 'note' || it.status === 'archived' || it.status === 'cancelled' || it.category === 'project') continue;
    const d = effectiveDueAt(it);
    if (!d) continue;
    if (!byDate.has(d)) byDate.set(d, []);
    byDate.get(d).push(it);
  }
  const fmt = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const total = Math.ceil((startWd + days) / 7) * 7;
  let cells = '';
  for (let i = 0; i < total; i += 1) {
    const dt = new Date(y, m - 1, 1 - startWd + i);
    const ds = fmt(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    const inMonth = dt.getMonth() === m - 1;
    const list = byDate.get(ds) || [];
    const openCount = list.filter((x) => x.status !== 'done').length;
    const n = list.length;
    const cls = ['tv-cal-day', inMonth ? '' : 'is-out', ds === today ? 'is-today' : '', ds === tvCalSelected ? 'is-selected' : '', n ? 'has-due' : '', n && openCount ? 'has-open' : ''].filter(Boolean).join(' ');
    const aria = `${dt.getMonth() + 1}월 ${dt.getDate()}일${ds === today ? ' (오늘)' : ''}${n ? `, 일정 ${n}개` : ''}`;
    cells += `<button type="button" class="${cls}" data-tvc-act="pick" data-date="${ds}" aria-label="${aria}" aria-pressed="${ds === tvCalSelected}" title="${aria}">${dt.getDate()}${n ? '<i class="tv-cal-dot" aria-hidden="true"></i>' : ''}</button>`;
  }
  const selItems = (byDate.get(tvCalSelected) || []).slice().sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.title).localeCompare(String(b.title)));
  const sp = String(tvCalSelected || today).split('-').map(Number);
  const selWd = '일월화수목금토'[new Date(sp[0], sp[1] - 1, sp[2]).getDay()];
  const listHtml = selItems.length
    ? selItems.slice(0, 4).map((it) => {
        const done = it.status === 'done';
        return `<div class="tv-cal-row${done ? ' is-done' : ''}">
          <button type="button" class="tv-check${done ? ' is-on' : ''}" data-tv-act="complete" data-id="${it.id}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>
          <button type="button" class="tv-cal-row-title" data-tv-act="edit" data-id="${it.id}" title="${esc(it.title)} — 상세 보기">${esc(it.title)}</button>
        </div>`;
      }).join('') + (selItems.length > 4 ? `<div class="tv-cal-more">외 ${selItems.length - 4}개</div>` : '')
    : `<div class="tv-cal-empty">${tvCalSelected === today ? '오늘 예정된 할 일이 없어요.' : '이 날 예정된 할 일이 없어요.'}</div>`;
  const wds = ['일', '월', '화', '수', '목', '금', '토'];
  el.innerHTML = `<header class="tv-rail-head">
      <h2 class="tv-rail-title tv-cal-title">${y}년 ${m}월</h2>
      <div class="tv-cal-nav">
        <button type="button" class="tv-rail-icon" data-tvc-act="prev" aria-label="이전 달" title="이전 달">‹</button>
        <button type="button" class="tv-rail-icon" data-tvc-act="next" aria-label="다음 달" title="다음 달">›</button>
      </div>
    </header>
    <div class="tv-cal-grid">
      ${wds.map((w) => `<span class="tv-cal-wd" aria-hidden="true">${w}</span>`).join('')}
      ${cells}
    </div>
    <div class="tv-cal-sel">
      <div class="tv-cal-sel-head"><span>${sp[1]}월 ${sp[2]}일 ${selWd}요일</span>${tvCalSelected === today ? '<em class="tv-cal-today-tag">오늘</em>' : ''}</div>
      ${listHtml}
      <form class="tv-cal-add" data-tvc-form="${tvCalSelected}" autocomplete="off">
        <input type="text" class="tv-cal-add-input" data-tvc-input placeholder="이 날 할 일 추가" aria-label="${sp[1]}월 ${sp[2]}일 할 일 추가" autocomplete="off" />
        <button type="submit" class="tv-cal-add-btn" aria-label="추가" title="추가">＋</button>
      </form>
    </div>`;
}

/* ---- 포커스 타이머 (localStorage 로 새로고침 후에도 남은 시간·실행 상태 이어감) ---- */
const FOCUS_STORAGE_KEY = 'pplan:focus-timer';
const FOCUS_PRESETS = [15, 25, 45, 50];
let focusAudioCtx = null;
let focusTickTimer = null;
function focusDefaultState() { return { minutes: 25, remainingMs: 25 * 60000, endAt: null, running: false, completedAt: null }; }
function loadFocusTimerState() {
  try {
    const raw = window.localStorage.getItem(FOCUS_STORAGE_KEY);
    if (!raw) return focusDefaultState();
    const p = JSON.parse(raw);
    const minutes = Math.min(180, Math.max(1, Math.round(Number(p.minutes) || 25)));
    const durationMs = minutes * 60000;
    let remainingMs = Number.isFinite(Number(p.remainingMs)) ? Math.min(durationMs, Math.max(0, Number(p.remainingMs))) : durationMs;
    const running = !!p.running && Number.isFinite(Number(p.endAt));
    const endAt = running ? Number(p.endAt) : null;
    return { minutes, remainingMs, endAt, running, completedAt: p.completedAt || null };
  } catch (e) { return focusDefaultState(); }
}
let focusTimer = loadFocusTimerState();
function saveFocusTimerState() {
  try {
    window.localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify({ minutes: focusTimer.minutes, remainingMs: focusTimer.remainingMs, endAt: focusTimer.endAt, running: focusTimer.running, completedAt: focusTimer.completedAt }));
  } catch (e) { /* 저장 불가 무시 */ }
}
function focusRemainingMs() {
  if (focusTimer.running && focusTimer.endAt != null) return Math.max(0, focusTimer.endAt - Date.now());
  return Math.max(0, focusTimer.remainingMs);
}
function fmtFocusTime(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const mm = Math.floor(total / 60), ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
function focusAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!focusAudioCtx) focusAudioCtx = new Ctx();
    if (focusAudioCtx.state === 'suspended' && focusAudioCtx.resume) focusAudioCtx.resume();
    return focusAudioCtx;
  } catch (e) { return null; }
}
function focusBeep() {
  const ctx = focusAudio();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    [0, 0.22, 0.44].forEach((off, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.exponentialRampToValueAtTime(0.18, now + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.16);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now + off);
      o.stop(now + off + 0.18);
    });
  } catch (e) { /* 오디오 불가 무시 */ }
}
function stopFocusTick() {
  if (focusTickTimer) { clearInterval(focusTickTimer); focusTickTimer = null; }
}
function startFocusTick() {
  if (focusTickTimer) return;
  focusTickTimer = setInterval(() => {
    if (!focusTimer.running) { stopFocusTick(); return; }
    if (focusRemainingMs() <= 0) { completeFocusTimer(); return; }
    updateFocusTimerDom();
  }, 250);
}
function completeFocusTimer() {
  const wasRunning = focusTimer.running;
  focusTimer.running = false;
  focusTimer.endAt = null;
  focusTimer.remainingMs = 0;
  focusTimer.completedAt = Date.now();
  saveFocusTimerState();
  stopFocusTick();
  updateFocusTimerDom();
  if (wasRunning) {
    focusBeep();
    if (typeof toast === 'function') toast(`집중 타이머 완료 — ${focusTimer.minutes}분을 채웠어요!`, 'success');
    const card = document.getElementById('tv-focus');
    if (card) {
      card.classList.add('is-complete');
      setTimeout(() => card.classList.remove('is-complete'), 2200);
    }
  }
}
function toggleFocusTimer() {
  if (focusTimer.running) {
    focusTimer.remainingMs = focusRemainingMs();
    focusTimer.running = false;
    focusTimer.endAt = null;
    saveFocusTimerState();
    updateFocusTimerDom();
  } else {
    let rem = focusRemainingMs();
    if (rem <= 0) rem = focusTimer.minutes * 60000;
    focusTimer.remainingMs = rem;
    focusTimer.endAt = Date.now() + rem;
    focusTimer.running = true;
    focusTimer.completedAt = null;
    focusAudio(); // 사용자 클릭(제스처) 시점에 오디오 컨텍스트 잠금 해제
    saveFocusTimerState();
    updateFocusTimerDom();
  }
}
function resetFocusTimer() {
  focusTimer.running = false;
  focusTimer.endAt = null;
  focusTimer.remainingMs = focusTimer.minutes * 60000;
  focusTimer.completedAt = null;
  stopFocusTick();
  saveFocusTimerState();
  updateFocusTimerDom();
}
function setFocusMinutes(min) {
  const m = Math.min(180, Math.max(1, Math.round(Number(min) || 25)));
  focusTimer.minutes = m;
  resetFocusTimer();
}
function updateFocusTimerDom() {
  const el = document.getElementById('tv-focus');
  if (!el) return;
  const timeEl = el.querySelector('#tv-focus-time');
  if (!timeEl) return;
  const rem = focusRemainingMs();
  if (focusTimer.running && rem <= 0) { completeFocusTimer(); return; }
  const done = !focusTimer.running && rem <= 0;
  timeEl.textContent = fmtFocusTime(rem);
  const play = el.querySelector('#tv-focus-play');
  if (play) {
    play.textContent = focusTimer.running ? '❚❚' : '▶';
    play.setAttribute('aria-label', focusTimer.running ? '일시정지' : '시작');
    play.setAttribute('aria-pressed', focusTimer.running ? 'true' : 'false');
  }
  el.classList.toggle('is-running', !!focusTimer.running);
  el.classList.toggle('is-done', done);
  el.classList.toggle('is-paused', !focusTimer.running && rem > 0 && rem < focusTimer.minutes * 60000);
  const status = el.querySelector('#tv-focus-status');
  if (status) status.textContent = done ? `${focusTimer.minutes}분 집중 완료!` : focusTimer.running ? '집중 중…' : rem < focusTimer.minutes * 60000 ? '일시정지됨' : `준비됨 · ${focusTimer.minutes}분`;
  const set = el.querySelector('#tv-focus-settings');
  if (set) set.hidden = !focusSettingsOpen;
  const gear = el.querySelector('[data-tvf-act="settings"]');
  if (gear) gear.setAttribute('aria-expanded', focusSettingsOpen ? 'true' : 'false');
  el.querySelectorAll('.tv-focus-preset').forEach((b) => {
    const on = Number(b.dataset.min) === focusTimer.minutes;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const inp = el.querySelector('[data-tvf-input]');
  if (inp && document.activeElement !== inp) inp.value = String(focusTimer.minutes);
  if (focusTimer.running) startFocusTick(); else stopFocusTick();
}
function renderFocusTimerCard() {
  const el = document.getElementById('tv-focus');
  if (!el) return;
  const presets = FOCUS_PRESETS.map((m) => `<button type="button" class="tv-focus-preset${focusTimer.minutes === m ? ' is-active' : ''}" data-tvf-act="preset" data-min="${m}" aria-pressed="${focusTimer.minutes === m}">${m}분</button>`).join('');
  el.innerHTML = `<header class="tv-rail-head">
      <h2 class="tv-rail-title"><span class="tv-rail-ico" aria-hidden="true">${TV_ICON.timer}</span>포커스 타이머</h2>
      <button type="button" class="tv-rail-icon" data-tvf-act="settings" aria-label="타이머 시간 설정" aria-expanded="${focusSettingsOpen ? 'true' : 'false'}" title="시간 설정">⚙</button>
    </header>
    <div class="tv-focus-body">
      <div class="tv-focus-time" id="tv-focus-time" role="timer" aria-label="남은 집중 시간">--:--</div>
      <div class="tv-focus-controls">
        <button type="button" class="tv-focus-btn tv-focus-reset" data-tvf-act="reset" aria-label="초기화" title="초기화 (처음부터)">↺</button>
        <button type="button" class="tv-focus-btn tv-focus-play" id="tv-focus-play" data-tvf-act="toggle" aria-label="시작" title="시작 / 일시정지">▶</button>
      </div>
    </div>
    <div class="tv-focus-status" id="tv-focus-status" aria-live="polite"></div>
    <div class="tv-focus-settings" id="tv-focus-settings"${focusSettingsOpen ? '' : ' hidden'}>
      <div class="tv-focus-settings-label">집중 시간 (분)</div>
      <div class="tv-focus-presets" role="group" aria-label="프리셋">${presets}</div>
      <form class="tv-focus-custom" data-tvf-form autocomplete="off">
        <input type="number" min="1" max="180" step="1" class="tv-focus-input" data-tvf-input value="${focusTimer.minutes}" aria-label="직접 분 입력" />
        <button type="submit" class="tv-focus-apply">적용</button>
      </form>
    </div>`;
  if (focusTimer.running && focusRemainingMs() <= 0) {
    // 앱을 닫아둔 사이 타이머가 끝난 경우: 재실행하자마자 완료 알림
    focusTimer.running = true;
    completeFocusTimer();
  } else {
    updateFocusTimerDom();
  }
}

/* ---- 오늘의 메모 (실제 note 항목) ---- */
function renderTvNotes() {
  const el = document.getElementById('tv-notes');
  if (!el) return;
  const st = store.getState();
  const notes = Object.values(st.items || {})
    .filter((i) => i && i.type === 'note' && i.status !== 'archived' && i.status !== 'cancelled')
    .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')) || String(a.title).localeCompare(String(b.title)));
  const rows = notes.length
    ? notes.map((n) => `<li class="tv-note-row"><span class="tv-note-bullet" aria-hidden="true"></span><button type="button" class="tv-note-title" data-tv-act="note" data-id="${n.id}" title="${esc(n.title)} — 메모 열기">${esc(n.title)}</button></li>`).join('')
    : '<li class="tv-note-empty">적어둔 메모가 없어요. ＋로 바로 추가해 보세요.</li>';
  el.innerHTML = `<header class="tv-rail-head">
      <h2 class="tv-rail-title"><span class="tv-rail-ico" aria-hidden="true">${TV_ICON.note}</span>오늘의 메모</h2>
      <button type="button" class="tv-rail-icon" data-tvn-act="toggle" aria-label="메모 추가" title="메모 추가" aria-expanded="${tvNoteAdding ? 'true' : 'false'}">＋</button>
    </header>
    ${tvNoteAdding ? `<form class="tv-note-form" data-tvn-form autocomplete="off"><input type="text" class="tv-note-input" data-tvn-input placeholder="메모를 입력하고 Enter" aria-label="메모 추가" autocomplete="off" /><button type="submit" class="tv-cal-add-btn" aria-label="추가" title="추가">＋</button></form>` : ''}
    <ul class="tv-note-list">${rows}</ul>`;
}

function handleTvNav(kind, trigger) {
  if (kind === 'home') { setPcView('today'); return; }
  if (kind === 'canvas') { setPcView('canvas'); return; }
  if (kind === 'list' || kind === 'memo') { setCanvasPanel(kind); return; }
  if (kind === 'projects') {
    if (pcView() !== 'canvas') store.setSetting('pcView', 'canvas');
    store.setSetting('activeFilter', null);
    if (store.getState().settings.leftCollapsed) store.setSetting('leftCollapsed', false);
    switchLeftTab('project');
    store.setSetting('canvasListOpen', true);
    store.setSetting('canvasMemoOpen', false);
    return;
  }
  if (kind === 'tasks') {
    if (pcView() !== 'canvas') store.setSetting('pcView', 'canvas');
    store.setSetting('activeFilter', null);
    if (store.getState().settings.leftCollapsed) store.setSetting('leftCollapsed', false);
    switchLeftTab('time');
    store.setSetting('canvasListOpen', true);
    store.setSetting('canvasMemoOpen', false);
    return;
  }
  if (kind === 'notes') {
    // r50: 하나뿐인 공통 레일(#home-nav)의 메모는 홈·캔버스 어디서든 같은 드로어를 연다(레일과 함께 미끄러짐)
    if (homeController && homeController.openNav) homeController.openNav('notes');
    else if (pcView() === 'canvas') setCanvasPanel('memo');
    return;
  }
  if (kind === 'archive') {
    if (homeController && homeController.openNav) homeController.openNav('archive');
    return;
  }
  if (kind === 'alerts') {
    const navBtn = trigger || document.querySelector('#home-nav [data-h41-nav="alerts"]');
    if (qPopupOpen) closeQuestionPopup();
    else { questionTab = 'now'; openQuestionPopup(navBtn || null); }
    return;
  }
  if (kind === 'settings') { toggleSettingsPopup(trigger || (arguments.length > 1 ? arguments[1] : null)); return; }
}

// 부팅 직후 타이머 초기화는 boot() 에서 처리한다(토스트·DOM 준비 후).

/* ---- 4절 위젯 헤더 드래그 이동 · 측면/하단/모서리 리사이즈 · 하단 핸들 더블클릭 자동 맞춤 ---- */
let widgetDrag = null;
const bentoPrevPct = new Map();

function tvWidgetFromEvent(e, sel) {
  const t = e.target;
  if (!t || !t.closest) return null;
  const el = t.closest(sel);
  if (!el) return null;
  return el.closest('.tv-widget');
}
function clearWidgetDropTargets() {
  if (!todayCardsEl || !todayCardsEl.querySelectorAll) return;
  todayCardsEl.querySelectorAll('.tv-widget.is-drop-target').forEach((el) => el.classList.remove('is-drop-target'));
}
function widgetDropTargetAt(d, clientX, clientY) {
  if (!d || !d.dropRects) return null;
  for (const dr of d.dropRects) {
    const r = dr.rect;
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) return dr.key;
  }
  return null;
}
/** 리사이즈 중 실시간 컴팩트: 드래그 중인 위젯의 현재 크기로 아래/겹치는 위젯을 빈틈없이 밀착시킨다(저장 없음) */
function previewWidgetCompact(d) {
  if (!d || d.dir === 'move') return;
  const curEff = getEffectiveTodayLayout()[d.key] || {};
  const override = {};
  override[d.key] = {
    xPct: Math.round((d.cur.x / d.containerW) * 10000) / 100,
    y: Math.round(d.startTop),
    wPct: Math.round((d.cur.w / d.containerW) * 10000) / 100,
    manualWidth: d.dir === 'e' || d.dir === 'se' ? true : curEff.manualWidth === true,
    h: Math.round(d.cur.h),
    autoH: false,
    manualHeight: true,
    contentH: null,
  };
  layoutTodayWidgets({ override });
}
todayCardsEl.addEventListener('pointerdown', (e) => {
  if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
  const handleEl = e.target && e.target.closest ? e.target.closest('[data-tv-resize]') : null;
  const headEl = !handleEl && e.target && e.target.closest ? e.target.closest('[data-tv-drag]') : null;
  if (!handleEl && !headEl) return;
  if (headEl && e.target.closest('button, input, select, textarea, a, form')) return;
  const card = (handleEl || headEl).closest('.tv-widget');
  if (!card) return;
  const key = card.dataset.widget;
  const dir = handleEl ? handleEl.dataset.dir : 'move';
  const containerW = Math.max(560, todayCardsEl.clientWidth || 1200);
  const rect = card.getBoundingClientRect();
  const parentRect = todayCardsEl.getBoundingClientRect();
  const left = rect.left - parentRect.left;
  const top = rect.top - parentRect.top;
  const dropRects = Array.from(todayCardsEl.querySelectorAll('.tv-widget'))
    .filter((el) => el !== card)
    .map((el) => ({ key: el.dataset.widget, rect: el.getBoundingClientRect(), top: el.getBoundingClientRect().top - parentRect.top, height: el.getBoundingClientRect().height }));
  e.preventDefault();
  e.stopPropagation();
  widgetDrag = {
    key,
    dir,
    card,
    pointerId: e.pointerId,
    active: false,
    moved: false,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    startLeft: left,
    startTop: top,
    startW: rect.width,
    startH: rect.height,
    containerW,
    containerRect: parentRect,
    dropRects,
    hoverTarget: null,
    cur: { x: left, y: top, w: rect.width, h: rect.height, autoH: false },
  };
  document.body.classList.add('tv-widget-dragging');
  try {
    if (handleEl && handleEl.setPointerCapture && e.pointerId !== undefined) handleEl.setPointerCapture(e.pointerId);
    else if (headEl && headEl.setPointerCapture && e.pointerId !== undefined) headEl.setPointerCapture(e.pointerId);
  } catch (err) {
    /* 무시 */
  }
});
window.addEventListener('pointermove', (e) => {
  const d = widgetDrag;
  if (!d) return;
  if (e.pointerId !== undefined && d.pointerId !== undefined && e.pointerId !== d.pointerId) return;
  const dx = e.clientX - d.startX;
  const dy = e.clientY - d.startY;
  if (!d.active) {
    if (Math.hypot(dx, dy) < 3) return;
    d.active = true;
    d.moved = true;
    d.card.classList.add('is-dragging-widget');
  }
  d.lastX = e.clientX;
  d.lastY = e.clientY;
  const minW = Math.max(240, Math.round(T_WIDGET_MIN_W * (Number(store.getState().settings.uiFontScale) || 1)));
  let { x, y, w, h } = d.cur;
  if (d.dir === 'move') {
    // 시각적 드래그 고스트만 따라오게 하고, 실제 배치는 드롭 위치에 스왑·재정렬로 스냅한다.
    x = Math.max(0, Math.min(d.containerW - d.startW, Math.round(d.startLeft + dx)));
    y = Math.max(0, Math.round(d.startTop + dy));
    w = d.startW;
    h = d.startH;
    d.card.style.left = x + 'px';
    d.card.style.top = y + 'px';
    const target = widgetDropTargetAt(d, e.clientX, e.clientY);
    if (d.hoverTarget !== target) {
      d.hoverTarget = target;
      clearWidgetDropTargets();
      if (target) {
        const el = todayCardsEl.querySelector(`.tv-widget[data-widget="${target}"]`);
        if (el) el.classList.add('is-drop-target');
      }
    }
  } else {
    if (d.dir === 'e' || d.dir === 'se') w = Math.max(minW, Math.min(d.containerW - d.startLeft, Math.round(d.startW + dx)));
    if (d.dir === 's' || d.dir === 'se') h = Math.max(T_WIDGET_MIN_H, Math.round(d.startH + dy));
    x = d.startLeft;
    y = d.startTop;
    d.card.style.width = w + 'px';
    if (d.dir === 's' || d.dir === 'se') {
      d.card.classList.remove('is-autoh');
      d.card.style.height = h + 'px';
    }
  }
  d.cur = { x, y, w, h, autoH: false };
  // 리사이즈 중에도 같은/겹치는 열의 아래 위젯이 빈 공간 없이 위쪽부터 밀착한다.
  previewWidgetCompact(d);
});
function finishWidgetDrag(cancelled) {
  const d = widgetDrag;
  if (!d) return;
  widgetDrag = null;
  document.body.classList.remove('tv-widget-dragging');
  if (d.card) d.card.classList.remove('is-dragging-widget');
  clearWidgetDropTargets();
  if (!d.active || cancelled) {
    renderToday();
    return;
  }
  const containerW = d.containerW;
  const eff = getEffectiveTodayLayout();
  const liveEff = todayEffectiveLayout || eff;
  const order = todayWidgetOrder(liveEff);
  const override = {};
  if (d.dir === 'move') {
    // 고정 4위젯 컴팩트 그리드: 임의 좌표에 붕 띄우지 않고 다른 위젯/열에 놓으면 자리(열·순서)를 스왑·재정렬한다.
    const key = d.key;
    const targetKey = widgetDropTargetAt(d, d.lastX, d.lastY);
    if (targetKey && targetKey !== key) {
      const ka = eff[key] || {}, kb = eff[targetKey] || {};
      const def = defaultTodayLayout();
      override[key] = Object.assign({}, ka, {
        xPct: Number.isFinite(kb.xPct) ? kb.xPct : def[targetKey].xPct,
        wPct: Number.isFinite(kb.wPct) ? kb.wPct : def[targetKey].wPct,
        manualWidth: kb.manualWidth === true,
        autoH: true,
        manualHeight: false,
      });
      override[targetKey] = Object.assign({}, kb, {
        xPct: Number.isFinite(ka.xPct) ? ka.xPct : def[key].xPct,
        wPct: Number.isFinite(ka.wPct) ? ka.wPct : def[key].wPct,
        manualWidth: ka.manualWidth === true,
        autoH: true,
        manualHeight: false,
      });
      delete override[key].y;
      delete override[targetKey].y;
      delete override[key].h;
      delete override[targetKey].h;
      delete override[key].contentH;
      delete override[targetKey].contentH;
      const ia = order.indexOf(key), ib = order.indexOf(targetKey);
      if (ia !== -1 && ib !== -1) { order[ia] = targetKey; order[ib] = key; }
      layoutTodayWidgets({ save: true, override, order, label: '위젯 순서 변경' });
      toast('위젯 위치를 바꿨어요.');
      return;
    }
    // 위젯 밖(빈 영역·반대편 열)에 드롭 → 포인터가 놓인 열로 옮기고 세로 위치에 맞춰 끼워 넣는다.
    const cr = d.containerRect || todayCardsEl.getBoundingClientRect();
    const relX = d.lastX - cr.left;
    const relY = d.lastY - cr.top;
    // 왼쪽/오른쪽 열 xPct 기준: 모든 위젯이 한 열에 모여 있어도 반대 열로 옮길 수 있어야 한다
    // (기존에는 xVals 최소·최대를 써서 전부 왼쪽 열(xPct 0)이면 rightX 도 0 → 오른쪽 열 이동 불가).
    const defNow = defaultTodayLayout();
    const xVals = T_WIDGET_KEYS.map((k) => (Number.isFinite(eff[k] && eff[k].xPct) ? eff[k].xPct : 0));
    const leftVals = xVals.filter((x) => x < 25);
    const rightVals = xVals.filter((x) => x >= 25);
    const leftX = leftVals.length ? Math.min.apply(null, leftVals) : 0;
    const rightX = rightVals.length ? Math.max.apply(null, rightVals) : ((defNow.projects && Number.isFinite(defNow.projects.xPct)) ? defNow.projects.xPct : 50.5);
    const colX = relX < containerW / 2 ? leftX : rightX;
    const insertY = Math.max(0, relY - d.startH / 2);
    const others = order.filter((k) => k !== key);
    const nextOrder = [];
    let inserted = false;
    for (const k of others) {
      const dr = (d.dropRects || []).find((x) => x.key === k);
      const cy = dr ? dr.top + dr.height / 2 : 0;
      if (!inserted && insertY < cy) { nextOrder.push(key); inserted = true; }
      nextOrder.push(k);
    }
    if (!inserted) nextOrder.push(key);
    const curX = Number.isFinite(eff[key] && eff[key].xPct) ? eff[key].xPct : 0;
    const changed = Math.abs(curX - colX) > 0.5 || nextOrder.join(',') !== order.join(',');
    if (!changed) { renderToday(); return; }
    override[key] = Object.assign({}, eff[key], { xPct: colX, autoH: true, manualHeight: false });
    // 다른 열로 옮길 때는 새 열의 너비 규칙을 따르고, 옛 열의 수동 너비는 남은 위젯이 이어받는다
    if (isTodayRightColumn(eff[key]) !== colX >= 25) {
      override[key].manualWidth = false;
      if (eff[key].manualWidth === true) {
        const sib = others.find((k) => isTodayRightColumn(eff[k]) === isTodayRightColumn(eff[key]));
        if (sib) override[sib] = Object.assign({}, eff[sib], { manualWidth: true, wPct: eff[key].wPct });
      }
    }
    delete override[key].y;
    delete override[key].h;
    delete override[key].contentH;
    layoutTodayWidgets({ save: true, override, order: nextOrder, label: '위젯 순서 변경' });
    toast('위젯 위치를 바꿨어요.');
    return;
  }
  // 리사이즈(e/s/se): 크기 저장 + 같은/겹치는 열의 아래 위젯은 컴팩트 배치로 자동 밀착(빈 공간 없음)
  const card = d.card;
  // 콘텐츠 자연 높이는 높이 제한을 풀고 측정해야 한다(늘어난 카드의 scrollHeight 는 clientHeight 까지 포함되므로)
  const wasAuto = card.classList.contains('is-autoh');
  card.style.height = 'auto';
  card.classList.add('is-autoh');
  const bodyEl = card.querySelector ? card.querySelector('.tv-w-body') : null;
  const headEl = card.querySelector ? card.querySelector('.tv-w-head') : null;
  const extraEl = card.querySelector ? card.querySelector('.tv-quick-form') : null;
  const naturalH = Math.max(T_WIDGET_MIN_H, Math.round((bodyEl ? bodyEl.scrollHeight : 0) + (headEl ? headEl.offsetHeight : 44) + (extraEl ? extraEl.offsetHeight : 0) + 2));
  void wasAuto;
  override[d.key] = {
    xPct: Math.round((d.cur.x / containerW) * 10000) / 100,
    y: Math.round(d.cur.y),
    wPct: Math.round((d.cur.w / containerW) * 10000) / 100,
    manualWidth: d.dir === 'e' || d.dir === 'se' ? true : eff[d.key] && eff[d.key].manualWidth === true,
    h: Math.round(d.cur.h),
    autoH: false,
    manualHeight: true,
    contentH: naturalH,
  };
  card.style.left = d.cur.x + 'px';
  card.style.top = d.cur.y + 'px';
  card.style.width = d.cur.w + 'px';
  card.classList.remove('is-autoh');
  card.style.height = override[d.key].h + 'px';
  layoutTodayWidgets({ save: true, override, label: '위젯 크기 변경' });
  toast('위젯 크기를 저장했어요.');
}
window.addEventListener('pointerup', (e) => {
  if (!widgetDrag) return;
  if (e.pointerId !== undefined && widgetDrag.pointerId !== undefined && e.pointerId !== widgetDrag.pointerId) return;
  finishWidgetDrag(false);
});
window.addEventListener('pointercancel', () => {
  if (widgetDrag) finishWidgetDrag(true);
});
todayCardsEl.addEventListener('dblclick', (e) => {
  const sHandle = e.target && e.target.closest ? e.target.closest('.tv-w-resize-s') : null;
  if (!sHandle) return;
  e.preventDefault();
  e.stopPropagation();
  const card = sHandle.closest('.tv-widget');
  const key = card.dataset.widget;
  const override = {};
  override[key] = Object.assign({}, getEffectiveTodayLayout()[key], { autoH: true, manualHeight: false, h: null });
  delete override[key].h;
  delete override[key].contentH;
  card.classList.add('is-autoh');
  card.style.height = 'auto';
  layoutTodayWidgets({ save: true, override, label: '위젯 높이 자동 맞춤' });
  toast('위젯 높이를 내용에 맞췄어요.');
});

todayViewEl.addEventListener('click', (e) => {
  // ---- r11 좌측 내비게이션 / 헤더 액션 / 우측 위젯 ----
  const tvnav = e.target.closest('[data-tvnav]');
  if (tvnav) { e.stopPropagation(); handleTvNav(tvnav.dataset.tvnav, tvnav); return; }
  if (e.target.closest('#tv-search-btn')) {
    const sb = document.getElementById('search-open');
    if (sb) sb.click();
    return;
  }
  if (e.target.closest('#tv-quickadd-btn')) {
    tvQuickAddOpen = !tvQuickAddOpen;
    const pop = document.getElementById('tv-quickadd-pop');
    const qb = document.getElementById('tv-quickadd-btn');
    if (pop) pop.hidden = !tvQuickAddOpen;
    if (qb) qb.setAttribute('aria-expanded', tvQuickAddOpen ? 'true' : 'false');
    if (tvQuickAddOpen) { const qi = document.getElementById('tv-quickadd-input'); if (qi) { qi.value = ''; if (qi.focus) qi.focus(); } }
    return;
  }
  if (e.target.closest('#tv-quickadd-cancel')) {
    tvQuickAddOpen = false;
    const pop = document.getElementById('tv-quickadd-pop');
    const qb = document.getElementById('tv-quickadd-btn');
    if (pop) pop.hidden = true;
    if (qb) qb.setAttribute('aria-expanded', 'false');
    return;
  }
  const tvc = e.target.closest('[data-tvc-act]');
  if (tvc) {
    const act = tvc.dataset.tvcAct;
    if (act === 'prev' || act === 'next') {
      const base = new Date(tvCalView.y, tvCalView.m - 1 + (act === 'next' ? 1 : -1), 1);
      tvCalView = { y: base.getFullYear(), m: base.getMonth() + 1 };
      renderTvCalendar();
      return;
    }
    if (act === 'pick') {
      tvCalSelected = tvc.dataset.date || tvCalSelected;
      // 선택한 날짜가 다른 달이면 그 달로 달력 이동
      const p = String(tvCalSelected).split('-').map(Number);
      if (p.length === 3 && tvCalView && (p[0] !== tvCalView.y || p[1] !== tvCalView.m)) tvCalView = { y: p[0], m: p[1] };
      renderTvCalendar();
      return;
    }
  }
  const tvf = e.target.closest('[data-tvf-act]');
  if (tvf) {
    const act = tvf.dataset.tvfAct;
    if (act === 'toggle') toggleFocusTimer();
    else if (act === 'reset') resetFocusTimer();
    else if (act === 'settings') { focusSettingsOpen = !focusSettingsOpen; updateFocusTimerDom(); }
    else if (act === 'preset') { setFocusMinutes(Number(tvf.dataset.min)); }
    return;
  }
  const tvn = e.target.closest('[data-tvn-act]');
  if (tvn) {
    tvNoteAdding = !tvNoteAdding;
    renderTvNotes();
    if (tvNoteAdding) { const ni = document.querySelector('#tv-notes [data-tvn-input]'); if (ni && ni.focus) ni.focus(); }
    return;
  }
  const undatedToggle = e.target.closest('[data-tv-act="toggle-undated"]');
  if (undatedToggle) {
    todayUndatedExpanded = !todayUndatedExpanded;
    renderToday();
    return;
  }
  const quickAddBtn = e.target.closest('[data-tv-quick-add]');
  if (quickAddBtn) {
    const key = quickAddBtn.dataset.tvQuickAdd;
    todayQuickAdd = todayQuickAdd && todayQuickAdd.card === key ? null : { card: key, draft: '' };
    renderToday();
    return;
  }
  const quickCancel = e.target.closest('[data-tv-quick-cancel]');
  if (quickCancel) {
    todayQuickAdd = null;
    renderToday();
    return;
  }
  // 알림 관련 작업 클릭 → Focus Navigation
  const notifItem = e.target.closest('[data-notif-item]');
  if (notifItem) {
    openItemOnCanvas(notifItem.dataset.notifItem);
    return;
  }
  // 확인 필요 위젯 동작
  const tq = e.target.closest('[data-tq-act]');
  if (tq) {
    const act = tq.dataset.tqAct;
    const qid = tq.dataset.qid;
    if (act === 'toggle') {
      todayAlertOpen = !todayAlertOpen;
      renderToday();
      return;
    }
    if (act === 'prev' || act === 'next') {
      const dueLen = (getNotificationModel().due || []).length;
      if (dueLen > 0) {
        todayQuestionIndex = ((todayQuestionIndex + (act === 'next' ? 1 : -1)) % dueLen + dueLen) % dueLen;
        todayQuestionCustomOpen = false;
        todayQuestionSnoozeOpen = false;
        renderToday();
      }
      return;
    }
    if (act === 'custom-toggle') {
      todayQuestionCustomOpen = !todayQuestionCustomOpen;
      renderToday();
      const inp = todayCardsEl.querySelector('[data-tq-input]');
      if (inp && inp.focus) inp.focus();
      return;
    }
    if (act === 'snooze-toggle') {
      todayQuestionSnoozeOpen = !todayQuestionSnoozeOpen;
      renderToday();
      return;
    }
    if (act === 'snooze') {
      const mode = tq.dataset.mode;
      todayQuestionSnoozeOpen = false;
      store.snoozeQuestion(qid, mode);
      todayAlertOpen = false;
      const label = { '1h': '1시간 뒤', '3h': '3시간 뒤', tomorrow: '내일 오전 9시' }[mode] || mode;
      toast(`나중에 다시 알려드릴게요 — ${label}`);
      renderToday();
      return;
    }
    if (act === 'answer' || act === 'confirm') {
      const q0 = store.getState().questions.find((x) => x.id === qid);
      const choice = act === 'confirm' ? null : tq.dataset.choice;
      const res = choice == null ? store.confirmQuestionToday(qid) : (store.answerQuestion(qid, choice), { ok: true });
      todayQuestionCustomOpen = false;
      todayQuestionSnoozeOpen = false;
      todayAlertOpen = false;
      todayQuestionIndex = 0;
      if (res && res.ok === false) toast(res.reason || '반영하지 못했어요.', 'warn');
      else {
        const linked = q0 && q0.linkedItemId && store.getState().items[q0.linkedItemId];
        toast(linked ? `‘${linked.title}’에 반영했어요.` : '답변을 저장했어요.', 'success', {
          actionLabel: '되돌리기',
          onAction: () => {
            store.undo();
            renderToday();
          },
        });
      }
      return;
    }
  }
  const kpi = e.target.closest('[data-kpi]');
  if (kpi) {
    const kind = kpi.dataset.kpi;
    if (kind === 'completion') return;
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
  const act = e.target.closest('[data-tv-act]');
  if (!act) return;
  const kind = act.dataset.tvAct;
  const id = act.dataset.id;
  if (kind === 'complete') bentoComplete(id);
  else if (kind === 'project') openItemOnCanvas(id);
  else if (kind === 'edit' || kind === 'note') openInlineEditor(id, 'today');
  else if (kind === 'toggle-overdue') { todayPrevOpen = !todayPrevOpen; renderToday(); }
});

const viewTodayBtn = $('#view-today');
if (viewTodayBtn) viewTodayBtn.addEventListener('click', () => setPcView('today'));
const viewCanvasBtn = $('#view-canvas');
if (viewCanvasBtn) viewCanvasBtn.addEventListener('click', () => setPcView('canvas'));

todayViewEl.addEventListener('submit', (e) => {
  // ---- r11 헤더 빠른 추가 / 미니 캘린더 날짜 추가 / 오늘의 메모 추가 / 포커스 타이머 시간 설정 ----
  if (e.target && e.target.id === 'tv-quickadd-pop') {
    e.preventDefault();
    const qi = document.getElementById('tv-quickadd-input');
    const val = qi ? qi.value.trim() : '';
    if (!val) { if (qi) qi.focus(); return; }
    tvQuickAddOpen = false;
    const pop = document.getElementById('tv-quickadd-pop');
    const qb = document.getElementById('tv-quickadd-btn');
    if (pop) pop.hidden = true;
    if (qb) qb.setAttribute('aria-expanded', 'false');
    quickAddFromCard('today', val);
    return;
  }
  const calForm = e.target && e.target.closest ? e.target.closest('[data-tvc-form]') : null;
  if (calForm) {
    e.preventDefault();
    const date = calForm.dataset.tvcForm;
    const inp = calForm.querySelector('[data-tvc-input]');
    const val = inp ? inp.value.trim() : '';
    if (!val) { if (inp) inp.focus(); return; }
    store.addItem({ title: val, dueAt: date, category: 'life', source: 'manual' }, { label: '날짜에 할 일 추가' });
    toast(`‘${val}’을(를) ${date.slice(5).replace('-', '/')}에 추가했어요.`, 'success', {
      actionLabel: '되돌리기',
      onAction: () => { store.undo(); },
    });
    renderToday();
    return;
  }
  const noteForm = e.target && e.target.closest ? e.target.closest('[data-tvn-form]') : null;
  if (noteForm) {
    e.preventDefault();
    const inp = noteForm.querySelector('[data-tvn-input]');
    const val = inp ? inp.value.trim() : '';
    if (!val) { if (inp) inp.focus(); return; }
    tvNoteAdding = false;
    store.addItem({ title: val, type: 'note', category: 'idea', source: 'manual' }, { label: '메모 추가' });
    renderToday();
    return;
  }
  const focusForm = e.target && e.target.closest ? e.target.closest('[data-tvf-form]') : null;
  if (focusForm) {
    e.preventDefault();
    const inp = focusForm.querySelector('[data-tvf-input]');
    const val = Number(inp ? inp.value : 25);
    if (!Number.isFinite(val) || val < 1 || val > 180) { toast('1분에서 180분 사이로 입력해 주세요.', 'warn'); return; }
    setFocusMinutes(val);
    focusSettingsOpen = false;
    updateFocusTimerDom();
    toast(`포커스 타이머를 ${focusTimer.minutes}분으로 설정했어요.`);
    return;
  }
  const form = e.target && e.target.closest ? e.target.closest('[data-tq-free]') : null;
  if (form) {
    e.preventDefault();
    const qid = form.dataset.tqFree;
    const inp = form.querySelector('[data-tq-input]');
    const val = inp ? inp.value.trim() : '';
    if (!val) return;
    store.answerQuestion(qid, val);
    todayQuestionCustomOpen = false;
    toast('답변을 저장했어요.', 'success', {
      actionLabel: '되돌리기',
      onAction: () => {
        store.undo();
        renderToday();
      },
    });
    renderToday();
    return;
  }
  const qform = e.target && e.target.closest ? e.target.closest('[data-tv-quick-form]') : null;
  if (!qform) return;
  e.preventDefault();
  const key = qform.dataset.tvQuickForm;
  const inp = qform.querySelector('[data-tv-quick-input]');
  const val = inp ? inp.value.trim() : '';
  if (!val) {
    if (inp) inp.focus();
    return;
  }
  // r34: 제출 성공 시 입력칸에 방금 쓴 글이 남지 않도록 DOM 값을 즉시 비운다(폼은 닫힘)
  if (inp) inp.value = '';
  todayQuickAdd = null;
  quickAddFromCard(key, val);
  renderToday();
});
todayViewEl.addEventListener('input', (e) => {
  const inp = e.target && e.target.closest ? e.target.closest('[data-tv-quick-input]') : null;
  if (inp && todayQuickAdd) todayQuickAdd.draft = inp.value;
});
todayViewEl.addEventListener('keydown', (e) => {
  const line = e.target && e.target.closest ? e.target.closest('.tv-alert-line') : null;
  if (line && (e.key === 'Enter' || e.key === ' ')) {
    e.preventDefault();
    todayAlertOpen = !todayAlertOpen;
    renderToday();
    const l2 = todayAlertEl && todayAlertEl.querySelector('.tv-alert-line');
    if (l2 && l2.focus) l2.focus();
    return;
  }
  if (e.key !== 'Escape') return;
  if (tvQuickAddOpen) {
    tvQuickAddOpen = false;
    const pop = document.getElementById('tv-quickadd-pop');
    const qb = document.getElementById('tv-quickadd-btn');
    if (pop) pop.hidden = true;
    if (qb) { qb.setAttribute('aria-expanded', 'false'); if (qb.focus) qb.focus(); }
    return;
  }
  if (focusSettingsOpen) { focusSettingsOpen = false; updateFocusTimerDom(); return; }
  const form = e.target && e.target.closest ? e.target.closest('[data-tv-quick-form]') : null;
  if (form) {
    e.preventDefault();
    e.stopPropagation();
    todayQuickAdd = null;
    renderToday();
    return;
  }
  if (todayScreenPop && !todayScreenPop.hidden) {
    todayScreenPop.hidden = true;
    if (todayScreenBtn) todayScreenBtn.setAttribute('aria-expanded', 'false');
  }
});

// 화면 설정 팝오버 (글자 크기 · 위젯 배치 초기화)
if (todayScreenBtn && todayScreenPop) {
  todayScreenBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    todayScreenPop.hidden = !todayScreenPop.hidden;
    todayScreenBtn.setAttribute('aria-expanded', todayScreenPop.hidden ? 'false' : 'true');
    applyUiFontScaleButtons();
  });
  todayScreenPop.addEventListener('click', (e) => e.stopPropagation());
}
document.addEventListener('click', (e) => {
  if (!todayScreenPop || todayScreenPop.hidden) return;
  if (e.target && e.target.closest && (e.target.closest('#today-screen-settings') || e.target.closest('#today-screen-settings-btn'))) return;
  todayScreenPop.hidden = true;
  if (todayScreenBtn) todayScreenBtn.setAttribute('aria-expanded', 'false');
});
/* ----------------------------------------------------------------------------
   P0 항목 속성 인라인 편집 (리스트 행 · 캔버스 노드 · 모바일 공용)
   카테고리 / 상태 / 마감일(dueAt, 단일 날짜) / 중요(important)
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
  if (ed.source === 'widget') {
    const wrow = document.querySelector(`.ws-item[data-ws-item="${ed.itemId}"]`);
    const lrow = document.querySelector(`#left-scroll .row[data-item-id="${ed.itemId}"]`);
    return wrow || lrow;
  }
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
  if (!inlineEditor) return;
  const mobileMode = document.body.classList.contains('mobile-mode');
  const todayMode = document.body.classList.contains('today-mode');
  const floating = mobileMode || todayMode;
  // 오늘 보기·모바일은 기존 시트 유지, PC 캔버스는 노드에 인접한 팝오버(4차 21절)
  if (inlineEditorEl.parentElement !== document.body) document.body.appendChild(inlineEditorEl);
  inlineEditorEl.classList.toggle('mobile-sheet', mobileMode);
  inlineEditorEl.classList.toggle('today-sheet', todayMode);
  inlineEditorEl.classList.toggle('is-popover', !floating);
  inlineEditorEl.classList.toggle('is-docked', false);
  // 팝오버를 열어도 캔버스 크기·위치가 강제로 바뀌지 않는다(우측 도킹/도킹 여백 제거)
  document.documentElement.classList.remove('detail-open');
  if (floating) {
    inlineEditorEl.style.width = '';
    inlineEditorEl.style.left = '';
    inlineEditorEl.style.top = '';
    return;
  }
  const vw = (typeof window !== 'undefined' && window.innerWidth) || 1440;
  const vh = (typeof window !== 'undefined' && window.innerHeight) || 900;
  const w = Math.max(360, Math.min(380, vw - 24));
  inlineEditorEl.style.width = w + 'px';
  const rect = captureAnchorRect(inlineEditor) || inlineEditor.rect;
  if (!rect || !Number.isFinite(rect.left)) {
    inlineEditorEl.style.left = Math.max(8, Math.round((vw - w) / 2)) + 'px';
    inlineEditorEl.style.top = '84px';
    return;
  }
  const gap = 12;
  let left = rect.right + gap;
  if (left + w > vw - 8) left = rect.left - gap - w;
  if (left < 8) left = Math.max(8, Math.min(vw - w - 8, (rect.left + rect.right) / 2 - w / 2));
  const h = inlineEditorEl.offsetHeight || 420;
  let top = rect.top - 4;
  if (top + h > vh - 8) top = vh - 8 - h;
  if (top < 8) top = 8;
  inlineEditorEl.style.left = Math.round(left) + 'px';
  inlineEditorEl.style.top = Math.round(top) + 'px';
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
  due.value = effectiveDueAt(it) || '';
  important.checked = !!it.important;
  const recSel = $('#ie-recurrence');
  if (recSel) recSel.value = it.recurrence || '';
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
  // 120~180ms Fade-up 모션 재시작
  try {
    inlineEditorEl.classList.remove('pop-in');
    void inlineEditorEl.offsetWidth;
    inlineEditorEl.classList.add('pop-in');
  } catch (e) { /* 무시 */ }
  canvas.render();
}

function closeInlineEditor() {
  inlineEditor = null;
  inlineEditorEl.hidden = true;
  inlineEditorEl.classList.remove('pop-in');
  document.documentElement.classList.remove('detail-open');
  canvas.render();
}

function applyInlinePatch(patch, label, toastMessage) {
  if (!inlineEditor) return;
  const id = inlineEditor.itemId;
  const needsReflow = 'dueAt' in patch || 'scheduledAt' in patch || 'category' in patch;
  let res;
  store.beginBatch(label || '항목 속성 편집');
  try {
    res = store.updateItemProperties(id, patch, { label });
    if (res && res.ok && res.changed && needsReflow && typeof store.reflowArea === 'function') {
      const s2 = store.getState();
      const node2 = Object.values(s2.canvas.nodes).find((n) => n.itemId === id);
      const ak = canvasAreaOfItem(s2, id, store.today());
      // r12: 독립 작업은 위젯이 직접 분류하므로 숨은 노드 좌표 재배치(reflowArea)를 하지 않는다
      if (node2 && ak === 'projects') store.reflowArea(ak, { sizes: canvas.getNodeSizes ? canvas.getNodeSizes() : {} });
    }
  } finally {
    store.endBatch();
  }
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
  if(r.ok){const pn=Object.values(store.getState().canvas.nodes).find(n=>n.itemId===parentId);if(pn){const pos=computeBranchNodePosition(store.getState(),pn.id);store.placeOnCanvas(r.item.id,pos.x,pos.y);} const ak=canvasAreaOfItem(store.getState(), r.item.id, store.today()); if(ak==='projects' && typeof store.reflowArea==='function') store.reflowArea(ak,{sizes: canvas.getNodeSizes?canvas.getNodeSizes():{}});}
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
  if (e.target.closest('#ie-due-clear')) {
    applyInlinePatch({ dueAt: null, scheduledAt: null }, '마감일 변경', '마감일을 지웠어요.');
    return;
  }
  if (e.target.closest('#ie-quick-today')) {
    applyInlinePatch({ dueAt: store.today(), scheduledAt: null }, '날짜 변경', '오늘로 옮겼어요.');
    return;
  }
  if (e.target.closest('#ie-quick-tomorrow')) {
    applyInlinePatch({ dueAt: addDaysStr(store.today(), 1), scheduledAt: null }, '날짜 변경', '내일로 미뤘어요.');
    return;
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
  } else if (t.id === 'ie-due') {
    if (t.value) applyInlinePatch({ dueAt: t.value }, '마감일 변경', `마감일 → ${t.value}`);
    else applyInlinePatch({ dueAt: null, scheduledAt: null }, '마감일 변경', '마감일을 지웠어요.');
  } else if (t.id === 'ie-recurrence') {
    const rv = t.value || null;
    applyInlinePatch({ recurrence: rv }, '반복 설정', rv ? `반복 → ${RECURRENCE_LABEL[rv] || rv} · 완료하면 다음 날짜에 새로 생성돼요` : '반복을 껐어요.');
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
  const t = e.target;
  if (!t || !t.closest) return;
  if (t.closest('#inline-editor') || t.closest('[data-row-edit]') || t.closest('[data-m-edit]') || t.closest('[data-action="edit"]') || t.closest('[data-bento-act="edit"]') || t.closest('[data-bento-act="note"]') || t.closest('[data-hm-act="edit"]') || t.closest('[data-hm-act="rename"]') || t.closest('[data-hm-act="delete"]') || (t.closest('.ws-item') && t.closest('[data-ws-act]')) ||
    // r32: 노드·행 우클릭 메뉴의 '상세 편집' 클릭은 메뉴가 닫힌 뒤에도 편집 패널을 유지한다
    t.closest('[data-node-menu="detail"]') || t.closest('[data-row-menu="detail"]') || t.closest('[data-hm-row-menu="detail"]')) return;
  if (floating) {
    closeInlineEditor();
    return;
  }
  // PC 팝오버: 외부 클릭(앵커 노드·행 자체 클릭 제외) 시 닫기
  const anchor = findInlineAnchorEl(inlineEditor);
  if (anchor && anchor.contains && anchor.contains(t)) return;
  closeInlineEditor();
});

/* 18-2절 상세 패널 너비 드래그 조절 */
const detailResizer = $('#detail-resizer');
let detailResizeState = null;
if (detailResizer) {
  detailResizer.addEventListener('pointerdown', (e) => {
    if (inlineEditorEl.hidden) return;
    e.preventDefault();
    e.stopPropagation();
    const startW = inlineEditorEl.getBoundingClientRect().width || 380;
    detailResizeState = { pointerId: e.pointerId, startX: e.clientX, startW, w: startW };
    detailResizer.classList.add('active');
    document.body.classList.add('detail-resizing');
    try {
      detailResizer.setPointerCapture && detailResizer.setPointerCapture(e.pointerId);
    } catch (err) {
      /* 무시 */
    }
  });
  detailResizer.addEventListener('dblclick', () => {
    store.setDetailPanelWidth(380);
    positionInlineEditor();
    toast('상세 패널 너비를 기본값으로 되돌렸어요.');
  });
}
window.addEventListener('pointermove', (e) => {
  if (!detailResizeState) return;
  if (e.pointerId !== undefined && detailResizeState.pointerId !== undefined && e.pointerId !== detailResizeState.pointerId) return;
  const dx = detailResizeState.startX - e.clientX;
  const w = Math.max(300, Math.min(640, Math.round(detailResizeState.startW + dx)));
  detailResizeState.w = w;
  inlineEditorEl.style.width = w + 'px';
  document.documentElement.style.setProperty('--detail-w', w + 'px');
});
window.addEventListener('pointerup', () => {
  if (!detailResizeState) return;
  const w = detailResizeState.w;
  detailResizeState = null;
  if (detailResizer) detailResizer.classList.remove('active');
  document.body.classList.remove('detail-resizing');
  if (w != null) store.setDetailPanelWidth(w);
});
window.addEventListener('pointercancel', () => {
  if (!detailResizeState) return;
  detailResizeState = null;
  if (detailResizer) detailResizer.classList.remove('active');
  document.body.classList.remove('detail-resizing');
});

fillInlineEditorOptions();

/* left collapse / resize ---------------------------------------------------- */

/* P5: 좌우 너비 — 경계선 드래그로 조절하고 localStorage 에도 저장한다 */
const LEFT_WIDTH_STORAGE_KEY = 'pplan:left-width-pct';
const LEFT_WIDTH_DEFAULT = 19;
/* r17 P4.13: 캔버스 왼쪽 목록·메모 패널 기본 너비 280~300px · 경계선 드래그로 240~520px 조절 */
const CV_LIST_WIDTH_DEFAULT = 296;
const CV_MEMO_WIDTH_DEFAULT = 296;
function clampCvPanelW(v, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(240, Math.min(520, Math.round(n)));
}
function readStoredLeftWidth(fallback) {
  try {
    const raw = window.localStorage.getItem(LEFT_WIDTH_STORAGE_KEY);
    const n = raw == null ? NaN : Number(raw);
    if (Number.isFinite(n) && n >= 16 && n <= 42) return Math.round(n * 10) / 10;
  } catch (e) {
    /* 저장 접근 불가 무시 */
  }
  const f = Number(fallback);
  return Number.isFinite(f) ? f : LEFT_WIDTH_DEFAULT;
}
function writeStoredLeftWidth(pct) {
  try {
    window.localStorage.setItem(LEFT_WIDTH_STORAGE_KEY, String(pct));
  } catch (e) {
    /* 저장 접근 불가 무시 */
  }
}

/** r29: 좁은 화면/휴대폰 판별 — 모바일 브라우저가 데스크톱 레이아웃(980px)으로 열려도 터치 휴대폰이면 모바일 뷰로 들어간다. */
function isNarrowViewport() {
  try {
    if (typeof window === 'undefined') return false;
    if ((window.innerWidth || 0) <= 768) return true;
    const de = typeof document !== 'undefined' ? document.documentElement : null;
    if (de && de.clientWidth && de.clientWidth <= 768) return true;
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (coarse && /Android|iPhone|iPod/i.test(ua)) return true;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches) return true;
    return false;
  } catch (e) {
    return false;
  }
}

function applyLayout() {
  const st = store.getState();
  const isNarrow = isNarrowViewport();
  const mobileMode = !!st.settings.mobilePreview || isNarrow;
  const view0 = st.settings.pcView === 'today' ? 'today' : 'canvas';
  const canvasActive = view0 === 'canvas' && !mobileMode;
  // r12: 캔버스에서는 전체 작업 목록이 기본 숨김 — 상단 목록 버튼으로 열고 닫으면 캔버스 공간을 되찾는다
  const listOpen = canvasActive ? !!st.settings.canvasListOpen : !st.settings.leftCollapsed;
  const collapsed = !listOpen;
  leftPanel.classList.toggle('collapsed', collapsed);
  const cvListW = clampCvPanelW(st.settings.canvasListWidth, CV_LIST_WIDTH_DEFAULT);
  const cvMemoW = clampCvPanelW(st.settings.canvasMemoWidth, CV_MEMO_WIDTH_DEFAULT);
  if (canvasActive) leftPanel.style.width = collapsed ? '0px' : `${cvListW}px`;
  else leftPanel.style.width = collapsed ? '0px' : `${readStoredLeftWidth(st.settings.leftWidthPct)}%`;
  // r17 P4.13: 캔버스 목록·메모 패널도 경계선 드래그로 너비 조절(열려 있을 때만 리사이저 표시)
  const cvMemoOpenNow = canvasActive && !!st.settings.canvasMemoOpen;
  leftResizer.hidden = canvasActive ? !(cvMemoOpenNow || !collapsed) : collapsed;

  document.body.classList.toggle('mobile-mode', mobileMode);
  document.body.classList.toggle('mobile-real', isNarrow);
  $('#mobile-view').hidden = !mobileMode;
  $('#app-shell').setAttribute('aria-hidden', mobileMode ? 'true' : 'false');

  // P4: PC '오늘 보기' ↔ '노드 캔버스' 전환 (기본은 기존 노드 캔버스)
  const view = view0;
  const todayActive = view === 'today' && !mobileMode;
  document.body.classList.toggle('today-mode', todayActive);
  document.body.classList.toggle('canvas-mode', canvasActive);
  if (workspaceEl) workspaceEl.classList.toggle('has-list-open', canvasActive && !!st.settings.canvasListOpen);
  if (workspaceEl) workspaceEl.classList.toggle('has-memo-open', canvasActive && !!st.settings.canvasMemoOpen);
  if (cvMemoPanelEl) {
    cvMemoPanelEl.hidden = !cvMemoOpenNow;
    if (canvasActive) cvMemoPanelEl.style.width = `${cvMemoW}px`;
  }
  const listBtn = $('#btn-canvas-list');
  if (listBtn) {
    listBtn.classList.toggle('active', !!(canvasActive && st.settings.canvasListOpen));
    listBtn.setAttribute('aria-expanded', String(!!(canvasActive && st.settings.canvasListOpen)));
  }
  // r48: 캔버스 레일도 홈 레일과 같은 4항목(홈·캔버스·메모·보관함) — 캔버스 메모 패널이 열려 있으면 '메모' 항목을 활성으로 표시
  updateRailActive(view, canvasActive);
  if (canvasActive && st.settings.canvasMemoOpen && canvasMemoPanel) canvasMemoPanel.render();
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
  // r51: 화면(홈↔캔버스)을 바꾸며 미니 플로팅 링이 켜져 있으면 새 화면의 집중 도구 위젯 자리로 다시 맞춘다(사용자가 끌었으면 유지)
  if (typeof twSyncMiniAnchor === 'function') {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => twSyncMiniAnchor());
    if (typeof setTimeout === 'function') setTimeout(() => twSyncMiniAnchor(), 140);
  }
}

leftCollapseBtn.addEventListener('click', () => {
  if (document.body.classList.contains('canvas-mode')) store.setSetting('canvasListOpen', false);
  else store.setSetting('leftCollapsed', true);
});
leftExpandBtn.addEventListener('click', () => store.setSetting('leftCollapsed', false));
const canvasListBtn = $('#btn-canvas-list');
if (canvasListBtn) {
  canvasListBtn.addEventListener('click', () => setCanvasPanel('list'));
}
/* r50: 하나뿐인 공통 레일(#home-nav) — 홈·캔버스·메모·보관함 어디서든 같은 레일이 남는다.
 *  레일 클릭은 app.js 의 전역 위임(handleTvNav)이 처리한다. */
function updateRailActive(viewArg, canvasArg) {
  const view = viewArg || pcView();
  const canvasActive = canvasArg != null ? canvasArg : view === 'canvas' && !document.body.classList.contains('mobile-mode');
  const drawerEl = document.getElementById('h41-drawer');
  const drawerTitle = document.getElementById('h41-drawer-title');
  const drawerKind = drawerEl && !drawerEl.hidden ? (drawerTitle && /보관/.test(drawerTitle.textContent) ? 'archive' : 'notes') : null;
  document.querySelectorAll('#home-nav [data-h41-nav]').forEach((b) => {
    const k = b.dataset.h41Nav;
    const on = drawerKind ? k === drawerKind : k === 'canvas' ? canvasActive : k === 'home' ? !canvasActive : false;
    b.classList.toggle('is-active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
}
document.addEventListener('click', (e) => {
  const nav = e.target && e.target.closest ? e.target.closest('#home-nav [data-h41-nav]') : null;
  if (!nav) return;
  e.preventDefault();
  e.stopPropagation();
  handleTvNav(nav.dataset.h41Nav, nav);
});
document.addEventListener('pplan:drawer-change', () => updateRailActive());
{
  const rail = document.getElementById('home-nav');
  if (rail) {
    rail.addEventListener('mouseenter', () => document.body.classList.add('rail-open'));
    rail.addEventListener('mouseleave', () => document.body.classList.remove('rail-open'));
    rail.addEventListener('focusin', () => document.body.classList.add('rail-open'));
    rail.addEventListener('focusout', () => { if (!rail.matches || !rail.matches(':hover')) document.body.classList.remove('rail-open'); });
  }
}

let resizing = null;
leftResizer.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const stR = store.getState();
  const canvasModeR = document.body.classList.contains('canvas-mode');
  if (canvasModeR) {
    // r17 P4.13: 캔버스 왼쪽 패널(목록 또는 메모) 너비(px) 조절
    const which = stR.settings.canvasMemoOpen ? 'memo' : 'list';
    const curW = which === 'memo' ? clampCvPanelW(stR.settings.canvasMemoWidth, CV_MEMO_WIDTH_DEFAULT) : clampCvPanelW(stR.settings.canvasListWidth, CV_LIST_WIDTH_DEFAULT);
    resizing = { mode: 'canvas', which, startX: e.clientX, startW: curW };
  } else {
    resizing = { mode: 'pct', startX: e.clientX, startPct: readStoredLeftWidth(stR.settings.leftWidthPct), wsWidth: workspaceEl.clientWidth };
  }
  leftResizer.classList.add('active');
  try {
    leftResizer.setPointerCapture && leftResizer.setPointerCapture(e.pointerId);
  } catch (err) {
    /* 합성 이벤트 등 활성 포인터가 없을 때 무시 */
  }
});
window.addEventListener('pointermove', (e) => {
  if (!resizing) return;
  const dx = e.clientX - resizing.startX;
  if (resizing.mode === 'canvas') {
    const w = Math.max(240, Math.min(520, Math.round(resizing.startW + dx)));
    if (resizing.which === 'memo' && cvMemoPanelEl) cvMemoPanelEl.style.width = `${w}px`;
    else leftPanel.style.width = `${w}px`;
    resizing.currentW = w;
    return;
  }
  const pct = Math.max(16, Math.min(42, resizing.startPct + (dx / resizing.wsWidth) * 100));
  leftPanel.style.width = pct + '%';
  resizing.currentPct = Math.round(pct * 10) / 10;
});
window.addEventListener('pointerup', () => {
  if (!resizing) return;
  leftResizer.classList.remove('active');
  const cur = resizing;
  resizing = null;
  if (cur.mode === 'canvas') {
    if (cur.currentW != null) {
      store.setSetting(cur.which === 'memo' ? 'canvasMemoWidth' : 'canvasListWidth', cur.currentW);
      // 캔버스 가용 공간이 바뀌었으므로 화면 고정 위젯·배경 그리드를 다시 계산(배율·좌표는 유지)
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.render());
      else canvas.render();
    }
    return;
  }
  const pct = cur.currentPct;
  if (pct != null) {
    writeStoredLeftWidth(pct);
    store.setSetting('leftWidthPct', pct);
  }
});
leftResizer.addEventListener('dblclick', () => {
  if (document.body.classList.contains('canvas-mode')) {
    const which = store.getState().settings.canvasMemoOpen ? 'memo' : 'list';
    store.setSetting(which === 'memo' ? 'canvasMemoWidth' : 'canvasListWidth', CV_LIST_WIDTH_DEFAULT);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => canvas.render());
    toast('패널 너비를 기본값(296px)으로 되돌렸어요.');
    return;
  }
  writeStoredLeftWidth(LEFT_WIDTH_DEFAULT);
  store.setSetting('leftWidthPct', LEFT_WIDTH_DEFAULT);
  toast('좌우 너비를 기본값으로 되돌렸어요.');
});

/* ----------------------------------------------------------------------------
   P5 통합 알림함 (상단 알림 팝오버 · 확인 필요 / 전체 알림)
   -------------------------------------------------------------------------- */

/* r17 P2.8: P.Plan 로고(심볼+워드마크) = 홈 이동 버튼 — 캔버스 상태(좌표·배율·도킹·위젯)는 그대로 유지 */
const brandHomeBtn = $('#brand-home');
if (brandHomeBtn) {
  brandHomeBtn.addEventListener('click', () => {
    if (document.body.classList.contains('mobile-mode')) {
      if (typeof setMobileTab === 'function') setMobileTab('today');
      return;
    }
    if (pcView() === 'today') {
      const sc = document.getElementById('today-scroll');
      if (sc && sc.scrollTo) sc.scrollTo({ top: 0, behavior: 'smooth' });
      else if (sc) sc.scrollTop = 0;
      return;
    }
    setPcView('today');
  });
}

const bellBtn = $('#bell-btn');
const bellBadge = $('#bell-badge');
const questionPopup = $('#question-popup');
const questionNow = $('#question-now');
const questionBox = $('#question-box');
const qboxCount = $('#qbox-count');
const qdueCount = $('#qdue-count');

let qPopupOpen = false;
let questionTab = 'now'; // now(확인 필요) | box(전체 알림)
let qPopupAnchor = null; // r17: 왼쪽 알림 메뉴 등 클릭한 앵커 옆에 팝업 표시

function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}

function getNotificationModel() {
  return buildNotificationModel(store.getState(), store.today(), store.now());
}

function updateBell() {
  const notif = getNotificationModel();
  const n = notif.counts.due;
  if (bellBadge) {
    bellBadge.hidden = n === 0;
    bellBadge.textContent = String(n);
  }
  if (qdueCount) qdueCount.textContent = String(n);
  if (qboxCount) qboxCount.textContent = String(notif.counts.total);

  // r17 P3.10: 확인하지 않은 중요 알림(필수 확인=앰버 · 결정 필요=라임)에만 Breathing 글로우
  //  - 알림함을 열어보는 것만으로는 해제되지 않는다(답변·확인·해결 시 due 에서 빠지며 해제)
  const hasReq = notif.due.some((d) => d.category === 'required');
  const hasDec = notif.due.some((d) => d.category === 'decision');
  const glow = hasReq ? 'required' : hasDec ? 'decision' : '';
  document.querySelectorAll('#home-nav [data-h41-nav="alerts"]').forEach((b) => {
    b.classList.toggle('is-glow-required', glow === 'required');
    b.classList.toggle('is-glow-decision', glow === 'decision');
    b.dataset.glow = glow;
  });
  if (document.body) {
    document.body.classList.toggle('has-alert-required', glow === 'required');
    document.body.classList.toggle('has-alert-decision', glow === 'decision');
  }
}

/* P5: 통합 알림함 — 확인 필요 / 전체 알림 두 탭 · 카드는 아닐함 공용 모델(notifCardHtml)로 그린다 */
function renderQuestionPopup() {
  const model = getNotificationModel();
  questionPopup.querySelectorAll('.popup-tab').forEach((t) => t.classList.toggle('active', t.dataset.qtab === questionTab));
  const dueCards = model.due.map((entry) => notifCardHtml(entry, {})).join('');
  const sugCards = (model.suggestions || []).map((entry) => notifCardHtml(entry, {})).join('');
  questionNow.innerHTML = (model.due.length || (model.suggestions || []).length)
    ? `${dueCards}${model.suggestions && model.suggestions.length ? `<div class="notif-sec-label">제안 <small>· 확인 필요 개수에 포함되지 않아요</small></div>${sugCards}` : ''}`
    : '<div class="notif-empty">확인할 알림이 없어요</div>';
  questionBox.innerHTML = model.all.length
    ? model.all.map((entry) => notifCardHtml(entry, { history: true })).join('')
    : '<div class="notif-empty">확인할 알림이 없어요</div>';
  questionNow.hidden = questionTab !== 'now';
  questionBox.hidden = questionTab !== 'box';
  updateBell();
}

const bellWrap = bellBtn.closest('.bell-wrap');
function ensureMobileMode() {
  // 모바일 뷰에서 알림함을 열 때: 팝업을 body 로 옮겨 fixed 시트로 표시
  if (document.body.classList.contains('mobile-mode')) {
    if (questionPopup.parentElement !== document.body) document.body.appendChild(questionPopup);
    questionPopup.classList.add('mobile-sheet');
  }
}
/* r46: 왼쪽 레일(홈 .h41-rail · 캔버스 #canvas-nav)은 호버/핀 시 200px 오버레이로 펼쳐진다.
   알림·설정 팝업은 클릭한 버튼이 아니라 '펼쳐진 레일의 오른쪽 끝'을 기준으로 띄워
   전환 도중이나 접힌 상태에서 열어도 펼쳐진 레일과 겹치지 않게 한다(실제 위치는 라이브 getBoundingClientRect). */
const RAIL_EXPANDED_W = 200;
function anchorEdgeRight(anchor) {
  const r = anchor.getBoundingClientRect();
  let right = r.right;
  const rail = anchor.closest ? anchor.closest('#home-nav') : null;
  if (rail) {
    const rr = rail.getBoundingClientRect();
    right = Math.max(right, rr.left + RAIL_EXPANDED_W);
  }
  return right;
}
/* r47: 레일에서 알림·설정 팝업을 열면 그 팝업이 닫힐 때까지 레일을 펼친 상태로 고정한다.
   (마우스가 팝업으로 옮겨가도 레일이 접혀 팝업만 허공에 남거나 위젯 뒤에 묻히던 문제)
   팝업 자체는 document.body 로 옮겨(포털) 캔버스 위젯·도크(z 45)보다 위(z 900~950)에 그린다. */
let popupLockedRail = null;
function lockRailForPopup(anchor) {
  const rail = anchor && anchor.closest ? anchor.closest('#home-nav') : null;
  if (popupLockedRail && popupLockedRail !== rail) popupLockedRail.classList.remove('is-popover-locked');
  popupLockedRail = rail || null;
  if (popupLockedRail) popupLockedRail.classList.add('is-popover-locked');
}
function unlockRailIfPopupsClosed() {
  if (popupLockedRail && questionPopup.hidden && settingsPopup.hidden) {
    popupLockedRail.classList.remove('is-popover-locked');
    popupLockedRail = null;
  }
}
function ensurePopupInBody(popup) {
  if (typeof document !== 'undefined' && document.body && popup.parentElement !== document.body) document.body.appendChild(popup);
  popup.classList.remove('mobile-sheet');
}
function positionQuestionPopup() {
  if (document.body.classList.contains('mobile-mode')) return;
  if (questionPopup.style.removeProperty) {
    questionPopup.style.removeProperty('left');
    questionPopup.style.removeProperty('top');
    questionPopup.style.removeProperty('right');
    questionPopup.style.removeProperty('position');
  }
  const anchor = qPopupAnchor;
  if (!anchor || !anchor.getBoundingClientRect) return;
  const r0 = anchor.getBoundingClientRect();
  if (!r0.width && !r0.height) return;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  const apply = () => {
    if (questionPopup.hidden) return;
    const r = anchor.getBoundingClientRect();
    const w = questionPopup.offsetWidth || 420;
    const h = questionPopup.offsetHeight || 460;
    const left = Math.round(Math.min(vw - w - 8, Math.max(8, anchorEdgeRight(anchor) + 10)));
    const top = Math.round(Math.max(8, Math.min(vh - h - 8, r.top - 8)));
    questionPopup.style.setProperty('position', 'fixed', 'important');
    questionPopup.style.setProperty('left', `${left}px`, 'important');
    questionPopup.style.setProperty('top', `${top}px`, 'important');
    questionPopup.style.setProperty('right', 'auto', 'important');
  };
  apply();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(apply);
  // 레일 펼침 전환(.18s)이 끝난 뒤 한 번 더 — 전환 도중 클릭해도 최종 자리로 맞춘다
  if (typeof setTimeout === 'function') setTimeout(apply, 240);
}
function openQuestionPopup(anchorEl) {
  store.generateLocalQuestions();
  qPopupOpen = true;
  qPopupAnchor = anchorEl || null;
  if (document.body.classList.contains('mobile-mode')) {
    if (questionPopup.parentElement !== document.body) document.body.appendChild(questionPopup);
    questionPopup.classList.add('mobile-sheet');
  } else {
    ensurePopupInBody(questionPopup);
  }
  questionPopup.hidden = false;
  if (settingsPopup) settingsPopup.hidden = true;
  lockRailForPopup(anchorEl || null);
  renderQuestionPopup();
  updateBell();
  positionQuestionPopup();
}
function closeQuestionPopup() {
  qPopupOpen = false;
  qPopupAnchor = null;
  questionPopup.hidden = true;
  unlockRailIfPopupsClosed();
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
    openQuestionPopup(null);
  }
});
questionPopup.addEventListener('click', (e) => {
  e.stopPropagation();
  const notifItem = e.target.closest('[data-notif-item]');
  if (notifItem) {
    const id = notifItem.dataset.notifItem;
    closeQuestionPopup();
    openItemOnCanvas(id);
    return;
  }
  const tab = e.target.closest('[data-qtab]');
  if (tab) {
    questionTab = tab.dataset.qtab === 'box' ? 'box' : 'now';
    renderQuestionPopup();
    return;
  }
  if (e.target.closest('#question-popup-close')) {
    closeQuestionPopup();
    return;
  }
  const act = e.target.closest('[data-nq-act]');
  if (act) {
    if (act.classList) {
      act.classList.add('is-pop');
      setTimeout(() => act.classList.remove('is-pop'), 420);
    }
    handleNotificationAction(act);
  }
});
document.addEventListener('submit', (e) => {
  const form = e.target && e.target.closest ? e.target.closest('[data-nq-free]') : null;
  if (!form) return;
  e.preventDefault();
  const inp = form.querySelector('[data-nq-free-input]');
  const val = inp ? inp.value.trim() : '';
  if (!val) return;
  const qid = form.dataset.nqFree;
  store.answerQuestion(qid, val);
  toast('답변을 저장했어요.', 'success', {
    actionLabel: '되돌리기',
    onAction: () => {
      store.undo();
      rerenderNotifications();
    },
  });
  rerenderNotifications();
});

/* r18: 설정 팝업 — 홈·캠버스 왼쪽 내비의 설정 버튼 옆에 띄우고, 바깥 클릭·ESC로 닫는다.
 * (CSS의 !important top/right 를 이기기 위해 is-anchored 클래스와 CSS 변수를 쓴다) */
let settingsAnchor = null;
function positionSettingsPopup(anchorEl) {
  if (anchorEl && anchorEl.getBoundingClientRect) {
    const r = anchorEl.getBoundingClientRect();
    const pw = settingsPopup.offsetWidth || 380;
    const ph = settingsPopup.offsetHeight || 420;
    const vw = window.innerWidth || 1440;
    const vh = window.innerHeight || 900;
    let left = anchorEdgeRight(anchorEl) + 10;
    if (left + pw > vw - 8) left = Math.max(8, r.left - pw - 10);
    let top = Math.min(vh - ph - 8, Math.max(8, r.bottom - ph));
    settingsPopup.style.setProperty('--settings-left', `${Math.round(left)}px`);
    settingsPopup.style.setProperty('--settings-top', `${Math.round(top)}px`);
    settingsPopup.classList.add('is-anchored');
  } else {
    settingsPopup.classList.remove('is-anchored');
    settingsPopup.style.removeProperty('--settings-left');
    settingsPopup.style.removeProperty('--settings-top');
  }
}
function hideSettingsPopup() {
  if (settingsPopup) settingsPopup.hidden = true;
  settingsAnchor = null;
  unlockRailIfPopupsClosed();
}
function openSettingsPopup(anchorEl) {
  syncSettingsControls();
  if (typeof document !== 'undefined' && document.body) {
    if (settingsPopup.parentElement !== document.body) document.body.appendChild(settingsPopup);
    settingsPopup.classList.remove('mobile-sheet');
  }
  settingsPopup.hidden = false;
  closeQuestionPopup();
  if (syncPopupOpen) closeSyncPopup();
  settingsAnchor = anchorEl && anchorEl.getBoundingClientRect ? anchorEl : null;
  lockRailForPopup(anchorEl || null);
  positionSettingsPopup(settingsAnchor);
}
function toggleSettingsPopup(anchorEl) {
  if (!settingsPopup.hidden) { hideSettingsPopup(); return; }
  openSettingsPopup(anchorEl || null);
}

document.addEventListener('click', (e) => {
  if (!e.target || !e.target.closest) return;
  // 모바일 뷰에서 연 팝업/시트는 헤더 버튼 클릭 직후 같은 이벤트로 닫히지 않도록 제외한다.
  const fromMobile = !!e.target.closest('#mobile-view');
  // r17 P0.4: 왼쪽 내비 알림/확인 필요 영역을 눌러 연 경우, 같은 클릭 이벤트로 즉시 닫히지 않게 한다
  const fromAlertTrigger = !!(e.target.closest && (e.target.closest('[data-hm-nav="alerts"]') || e.target.closest('[data-tvnav="alerts"]') || e.target.closest('[data-h41-nav="alerts"]') || e.target.closest('[data-hm-qact="open-inbox"]')));
  // r18: 내비의 설정 버튼으로 연 설정 팝업도 같은 클릭에 닫히지 않는다
  const fromSettingsTrigger = !!(e.target.closest && (e.target.closest('.settings-wrap') || e.target.closest('[data-hm-nav="settings"]') || e.target.closest('[data-tvnav="settings"]') || e.target.closest('[data-h41-nav="settings"]')));
  if (qPopupOpen && !fromMobile && !fromAlertTrigger && !e.target.closest('.bell-wrap') && !e.target.closest('#question-popup')) closeQuestionPopup();
  if (!settingsPopup.hidden && !fromMobile && !fromSettingsTrigger && !e.target.closest('#settings-popup')) hideSettingsPopup();
  if (syncPopupOpen && !fromMobile && !e.target.closest('.sync-wrap') && !e.target.closest('#sync-popup')) closeSyncPopup();
});

/* ----------------------------------------------------------------------------
   Settings (presets, reset, mobile preview)
   -------------------------------------------------------------------------- */

const settingsBtn = $('#settings-btn');
const settingsPopup = $('#settings-popup');
/* r47: 팝업이 어떤 경로로 닫히든(hidden=true 직접 대입 포함) 레일 펼침 고정을 함께 해제 */
if (typeof MutationObserver !== 'undefined' && typeof window !== 'undefined') {
  try {
    const railLockObs = new MutationObserver(() => unlockRailIfPopupsClosed());
    railLockObs.observe(questionPopup, { attributes: true, attributeFilter: ['hidden'] });
    railLockObs.observe(settingsPopup, { attributes: true, attributeFilter: ['hidden'] });
  } catch (e) { /* 무시 */ }
  window.addEventListener('resize', () => {
    if (qPopupOpen) positionQuestionPopup();
    if (settingsPopup && !settingsPopup.hidden && settingsAnchor) positionSettingsPopup(settingsAnchor);
  });
}
const toggleDeleteConfirm = $('#toggle-delete-confirm');
const settingNotifyMode = $('#setting-notify-mode');

function deleteConfirmEnabled() {
  try {
    return window.localStorage.getItem(SKIP_DELETE_CONFIRM_KEY) !== '1';
  } catch (e) {
    return true;
  }
}
function setDeleteConfirmEnabled(on) {
  try {
    if (on) window.localStorage.removeItem(SKIP_DELETE_CONFIRM_KEY);
    else window.localStorage.setItem(SKIP_DELETE_CONFIRM_KEY, '1');
  } catch (e) {
    /* 저장 접근 불가 무시 */
  }
}
function syncSettingsControls() {
  if (toggleDeleteConfirm) toggleDeleteConfirm.checked = deleteConfirmEnabled();
  if (settingNotifyMode) settingNotifyMode.value = store.getState().settings.notifyMode === 'push' ? 'push' : 'inapp';
  applyUiFontScaleButtons();
  applyUiThemeButtons();
}

settingsBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (settingsPopup.hidden) openSettingsPopup(null);
  else settingsPopup.hidden = true;
});
settingsPopup.addEventListener('click', (e) => e.stopPropagation());

if (toggleDeleteConfirm) {
  toggleDeleteConfirm.addEventListener('change', () => {
    setDeleteConfirmEnabled(toggleDeleteConfirm.checked);
    toast(toggleDeleteConfirm.checked ? '삭제 전 확인 모달을 켰어요.' : '삭제 전 확인 모달을 껐어요 — 삭제 후에도 Ctrl+Z 로 되돌릴 수 있어요.');
  });
}
if (settingNotifyMode) {
  settingNotifyMode.addEventListener('change', () => {
    const v = settingNotifyMode.value === 'push' ? 'push' : 'inapp';
    store.setSetting('notifyMode', v);
    toast(`알림 수신 방식을 바꿨어요: ${v === 'push' ? '푸시 알림' : '앱 내 알림'}`);
  });
}

/* r22: 설정 팝업 슬림화 — 개발용 부하 테스트 프리셋·모바일 390px 미리보기 토글·기본 예시 데이터 복원은
   실사용자 화면에서 제거했다(핵심 설정만 유지). */

/* r24: 설정 → 초기화 3버튼 — 할 일 초기화 / 데이터 초기화 / 전체 초기화 (모두 확인 모달 + Undo 1단계) */
function resetSummaryCounts() {
  const s = store.getState();
  const items = Object.values(s.items || {}).filter(Boolean);
  const projects = items.filter(isProjectItem).length;
  const tasks = items.filter((i) => i.type === 'task' && i.category !== 'project').length;
  const notes = items.filter((i) => i.type === 'note').length;
  const stickies = Object.keys(s.stickies || {}).length;
  const edges = (s.edges || []).length;
  return { projects, tasks, notes, stickies, edges };
}

const resetTasksBtn = $('#btn-reset-tasks');
if (resetTasksBtn) {
  resetTasksBtn.addEventListener('click', () => {
    const c = resetSummaryCounts();
    if (!c.tasks) {
      toast('초기화할 일반 할 일이 없어요.');
      return;
    }
    openConfirm({
      title: '할 일을 모두 초기화할까요?',
      message: `일반 할 일 ${c.tasks}개를 모두 삭제합니다.\n프로젝트 ${c.projects}개 · 메모 ${c.notes}개(포스트잇 ${c.stickies}개 포함)와 홈·캔버스 위젯 배치는 그대로 유지됩니다.\n\n실행 취소(Ctrl+Z)로 되돌릴 수 있습니다.`,
      confirmLabel: '할 일 초기화',
      onConfirm: () => {
        settingsPopup.hidden = true;
        const n = store.resetTasksOnly({ label: '할 일 초기화' });
        renderAll();
        canvas.render();
        toast(`할 일 ${n}개를 초기화했어요. 프로젝트·메모는 그대로예요.`, 'success', {
          actionLabel: '실행 취소 (Ctrl+Z)',
          duration: 6000,
          onAction: () => { if (store.undo()) { renderAll(); canvas.render(); } },
        });
      },
    });
  });
}

const resetDataBtn = $('#btn-reset-data');
if (resetDataBtn) {
  resetDataBtn.addEventListener('click', () => {
    const c = resetSummaryCounts();
    const empty = !Object.keys(store.getState().items || {}).length && !Object.keys(store.getState().stickies || {}).length && !(store.getState().edges || []).length;
    if (empty) {
      toast('이미 데이터가 비어 있어요.');
      return;
    }
    openConfirm({
      title: '데이터를 모두 초기화할까요?',
      message: `할 일·프로젝트·메모(포스트잇)·연결선 등 모든 데이터가 삭제되고 빈 상태가 됩니다.\n· 프로젝트 ${c.projects}개 · 할 일 ${c.tasks}개 · 메모 ${c.notes}개 · 연결 ${c.edges}개 · 포스트잇 ${c.stickies}개\n홈·캔버스 위젯 배치와 사용자 설정(테마·글자 크기 등)은 그대로 유지됩니다.\n\n실행 취소(Ctrl+Z)로 되돌릴 수 있습니다.`,
      confirmLabel: '데이터 초기화',
      danger: true,
      onConfirm: () => {
        settingsPopup.hidden = true;
        store.resetDataKeepLayout({ label: '데이터 초기화' });
        renderAll();
        canvas.render();
        toast('데이터를 초기화했어요. 위젯 배치는 그대로예요.', 'success', {
          actionLabel: '실행 취소 (Ctrl+Z)',
          duration: 6000,
          onAction: () => { if (store.undo()) { renderAll(); canvas.render(); } },
        });
      },
    });
  });
}

const resetAllBtn = $('#btn-reset-all');
if (resetAllBtn) {
  resetAllBtn.addEventListener('click', () => {
    const c = resetSummaryCounts();
    openConfirm({
      title: '전체 초기화할까요?',
      message: `모든 데이터(프로젝트·할 일·메모·연결선)와 홈·캔버스 위젯 배치·줌이 처음 상태로 되돌아갑니다.\n· 프로젝트 ${c.projects}개 · 할 일 ${c.tasks}개 · 메모 ${c.notes}개 · 연결 ${c.edges}개 · 포스트잇 ${c.stickies}개\n테마·글자 크기·알림 방식 같은 사용자 설정은 유지됩니다.\n\n실행 취소(Ctrl+Z)로 되돌릴 수 있습니다.`,
      confirmLabel: '전체 초기화',
      danger: true,
      onConfirm: () => {
        settingsPopup.hidden = true;
        store.resetAll({ label: '전체 초기화' });
        renderAll();
        canvas.render();
        renderToday();
        toast('전체 초기화했어요. 처음 상태로 되돌렸어요.', 'success', {
          actionLabel: '실행 취소 (Ctrl+Z)',
          duration: 6000,
          onAction: () => { if (store.undo()) { renderAll(); canvas.render(); renderToday(); } },
        });
      },
    });
  });
}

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
  if (typeof renderSaveStatus === 'function') renderSaveStatus();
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
  if (ISOLATED_TEST) return false; // r47: 격리(셀프테스트) 모드에서는 원격 동기화에 절대 연결하지 않는다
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
  if (ISOLATED_TEST) return; // never change saved production sync settings in a test mode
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
// r29: 주소가 #sync=<code> 로 바뀌면 그 코드로 바로 연결한다.
window.addEventListener('hashchange', () => {
  try {
    const c = currentSyncHashFromLocation();
    if (c && c !== sync.getCode()) activateSync(c, { silent: true });
  } catch (e) {
    /* 무시 */
  }
});

/* ----------------------------------------------------------------------------
   Canvas toolbar buttons
   -------------------------------------------------------------------------- */

$('#connect-type').addEventListener('change', (e) => {
  store.setConnectType(e.target.value);
  toast(`새 연결선 유형: ${EDGE_TYPES[e.target.value] || '자동 · 프로젝트는 하위 작업'} — 노드 오른쪽 점을 드래그해 연결하세요.`);
});
$('#btn-minimap').addEventListener('click', () => {
  // r48: 토글 판정은 settings · canvas.showMinimap 를 모두 보고 — 둘 다 showMinimap 으로 동기화된다
  const st0 = store.getState();
  const cur = st0.settings.showMinimap !== false && st0.canvas.showMinimap !== false;
  store.setSetting('showMinimap', !cur);
});
$('#btn-add-node').addEventListener('click', () => canvas.createNodeAtCenter());
$('#btn-add-sticky').addEventListener('click', () => {
  const st = canvas.createStickyAtCenter();
  if (st) toast('새 포스트잇을 만들었어요. 항목을 입력하고 Enter 로 연속 추가하세요.');
});
// r33: 내부 정렬 — 루트(큰 틀) 위치는 그대로 두고 하위 노드·연결선만 정리
$('#btn-align-inner').addEventListener('click', () => {
  canvas.alignSubtreesInPlace();
});
$('#btn-auto-arrange').addEventListener('click', () => {
  // 6-6절: 전체 정렬은 현재 줌 배율을 변경하지 않는다(전체 보기와 분리)
  canvas.runAutoArrange();
});
// r49: 빈 항목 정리 — 제목·내용이 없는 빈 프로젝트·목록·포스트잇을 한 번에 삭제(Undo 1단계 = Ctrl+Z 한 번)
const cleanEmptyBtn = $('#btn-clean-empty');
if (cleanEmptyBtn) {
  cleanEmptyBtn.addEventListener('click', () => {
    const res = store.cleanEmptyItems({ label: '빈 항목 정리' });
    if (!res || !res.count) {
      toast('정리할 빈 항목이 없어요.');
      return;
    }
    renderAll();
    canvas.render();
    toast(`빈 항목 ${res.count}개를 정리했어요 (프로젝트 ${res.projects} · 목록 ${res.lists} · 포스트잇 ${res.stickies})`, 'success', {
      actionLabel: '되돌리기 (Ctrl+Z)',
      duration: 6000,
      onAction: () => {
        if (store.undo()) {
          renderAll();
          canvas.render();
          toast('빈 항목 정리를 되돌렸어요.');
        }
      },
    });
  });
}
$('#btn-undo').addEventListener('click', () => {
  if (store.undo()) toast('실행 취소했어요.');
});
$('#btn-redo').addEventListener('click', () => {
  if (store.redo()) toast('다시 실행했어요.');
});
// r22 → r25: 상단 [ ✓ 완료 비우기 ] — 체크된 할 일·완료 프로젝트·빈 메모/빈 포스트잇을 한 번에 정리(진행 중 프로젝트·작성된 메모·미완료 유지). Undo 1단계 + 되돌리기 토스트
const clearDoneBtn = $('#btn-clear-done');
if (clearDoneBtn) {
  clearDoneBtn.addEventListener('click', () => {
    const res = store.archiveCompletedTasks({ label: '완료 항목 비우기' });
    if (!res || !res.count) {
      toast('비울 완료 항목이 없어요.');
      return;
    }
    renderAll();
    canvas.render();
    toast(`완료 항목 ${res.count}개를 비웠어요.`, 'success', {
      actionLabel: '되돌리기 (Ctrl+Z)',
      duration: 6000,
      onAction: () => {
        if (store.undo()) {
          renderAll();
          canvas.render();
          toast('완료 항목 비우기를 되돌렸어요.');
        }
      },
    });
  });
}
$('#zoom-out').addEventListener('click', () => canvas.zoomBy(1 / 1.15));
$('#zoom-in').addEventListener('click', () => canvas.zoomBy(1.15));
$('#zoom-fit').addEventListener('click', () => canvas.fitView());
$('#zoom-label').addEventListener('click', () => canvas.setZoom(1));

const SEL_ACTION_MAP = {
  lock: 'lockSelected',
  collapse: 'collapseSelected',
  group: 'groupSelected',
  detach: 'detachSelected',
  'arrange-selected': 'arrangeSelected',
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

  // r23: Ctrl+F / Cmd+F — 어디서든 자연어 빠른 입력 모달(브라우저 찾기 막음 · 입력칸 안에서도 동작)
  if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key || '').toLowerCase() === 'f') {
    e.preventDefault();
    openQuickInput();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (searchOverlay.hidden) openSearch('');
    else closeSearch();
    return;
  }
  if (e.key === 'Escape') {
    if (qiOpen) { closeQuickInput(); return; } // r23: 빠른 입력 모달이 열려 있으면 그것부터 닫는다
    if (qPopupOpen) { closeQuestionPopup(); return; } // r17 P0.4: ESC 로 알림함 닫기
    if (settingsPopup && !settingsPopup.hidden) { settingsPopup.hidden = true; return; }
    if (todayScreenPop && !todayScreenPop.hidden) {
      todayScreenPop.hidden = true;
      if (todayScreenBtn) todayScreenBtn.setAttribute('aria-expanded', 'false');
      return;
    }
    if (canvasFilterPop && !canvasFilterPop.hidden) {
      canvasFilterPop.hidden = true;
      if (canvasFilterBtn) canvasFilterBtn.setAttribute('aria-expanded', 'false');
      return;
    }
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

function updateVisibleAppHeight() {
  const vv=window.visualViewport;
  if(vv && Math.abs(vv.scale-1)>.01)return;
  const h=Math.floor(vv?.height || window.innerHeight);
  document.documentElement.style.setProperty('--app-visible-height',h+'px');
}
updateVisibleAppHeight();
window.visualViewport?.addEventListener('resize',updateVisibleAppHeight);
window.addEventListener('resize', () => {
  updateVisibleAppHeight();
  const saved = { ...store.getState().canvas.view };
  applyLayout();
  canvas.render();
  // 리사이즈 시 뷰포트 크기 변경 → 미니맵만 갱신
  void saved;
});
// r29: 회전·모바일 주소창 변화·미디어쿼리 전환·로드 직후에도 좁은 화면 판별을 다시 확인한다(모바일에서 PC 셸이 남지 않도록)
try {
  if (typeof window.matchMedia === 'function') {
    const narrowMq = window.matchMedia('(max-width: 768px)');
    const onNarrowChange = () => { try { applyLayout(); canvas.render(); } catch (e) { /* 무시 */ } };
    if (narrowMq && typeof narrowMq.addEventListener === 'function') narrowMq.addEventListener('change', onNarrowChange);
    else if (narrowMq && typeof narrowMq.addListener === 'function') narrowMq.addListener(onNarrowChange);
  }
  window.addEventListener('orientationchange', () => setTimeout(() => { try { applyLayout(); canvas.render(); } catch (e) { /* 무시 */ } }, 80));
  if (document.readyState !== 'complete') {
    window.addEventListener('load', () => setTimeout(() => { try { applyLayout(); canvas.render(); } catch (e) { /* 무시 */ } }, 120));
  }
} catch (e) {
  /* 리스너 등록 불가 환경 무시 */
}

/* ----------------------------------------------------------------------------
   Render root & boot
   -------------------------------------------------------------------------- */

function setTopbarDateText(txt) {
  if (!topbarDateEl) return;
  const span = document.getElementById('topbar-date-text');
  if (span) span.textContent = txt;
  else topbarDateEl.textContent = txt;
}
function updateDateLabels() {
  const txt = tvDateHeading(store.today());
  setTopbarDateText(txt);
  if (todayDateEl) todayDateEl.textContent = txt;
}

let lastRenderedDay = null;
function refreshForNewDay() {
  const day = store.today();
  if (lastRenderedDay === day) return;
  lastRenderedDay = day;
  store.archiveStaleDone();
  if (store.getState().settings.pcLastOpenDate && store.getState().settings.pcLastOpenDate !== day) store.setSetting('pcLastOpenDate', day);
  renderAll();
  if (pcView() === 'today') renderToday();
}
function scheduleMidnightRefresh() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2, 0);
  const ms = Math.max(1000, Math.min(2147483000, next.getTime() - now.getTime()));
  setTimeout(() => {
    refreshForNewDay();
    scheduleMidnightRefresh();
  }, ms);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) store.flush();
  else refreshForNewDay();
});
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('pagehide', () => { store.flush(); });

function renderAll() {
  $('#btn-undo').disabled = !store.canUndo();
  $('#btn-redo').disabled = !store.canRedo();
  applyUiFontScale();
  applyUiTheme();
  applyNavPinned();
  applyLayout();
  renderSummary();
  renderCanvasFilterUi();
  updateDateLabels();
  canvas.render();
  renderLeft();
  updateBell();
  if (inlineEditor) refreshInlineEditor();
  if (settingsPopup && !settingsPopup.hidden) syncSettingsControls();
  if (qPopupOpen) renderQuestionPopup();
  renderSync();
  renderSaveStatus();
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
      let loadedState = refreshed.state;
      let needSave = refreshed.migrated;
      if (!refreshed.migrated) {
        const migProj = migrateDefaultSeedProjectType(loadedState);
        if (migProj.migrated) {
          loadedState = migProj.state;
          needSave = true;
        }
      }
      store.loadState(loadedState);
      if (needSave) await adapter.save(JSON.parse(JSON.stringify(store.getState())));
    } else {
      await adapter.save(JSON.parse(JSON.stringify(store.getState())));
    }
  } catch (err) {
    console.warn('[PPLAN] IndexedDB load failed — 메모리 상태로 동작합니다.', err);
  }
  // Keep saved canvas membership intact. Items deliberately removed from the
  // canvas must not be recreated on every upgrade or first launch.
  // 22-4절: 마지막 작업 화면(캔버스 위치·줌·화면·사이드바·패널 너비·위젯 배치·필터)을 그대로 복원한다
  const day = store.today(), freshDay = store.getState().settings.pcLastOpenDate !== day;
  if (freshDay) store.setSetting('pcLastOpenDate', day);
  store.archiveStaleDone(); // 어제 이전에 완료한 독립 작업 자동 보관
  lastRenderedDay = day;
  scheduleMidnightRefresh();
  // 4차 12절: 좌측 목록의 모든 독립 작업이 캔버스의 실제 노드로 확인 가능하도록 누락 노드만 생성·배치(비파괴)
  // 먼저 한 번 렌더해 실제 카드 크기를 측정한 뒤 배치한다(세로 간격 12~16px 정확히 유지)
  renderAll();
  try {
    if (typeof store.ensureIndependentNodes === 'function') {
      const created = store.ensureIndependentNodes({ sizes: canvas.getNodeSizes ? canvas.getNodeSizes() : {} });
      if (created) canvas.render();
    }
  } catch (err) {
    console.warn('[PPLAN] ensureIndependentNodes skipped', err);
  }
  renderSync();
  // r29: #sync=<code> 링크나 이전에 연결했던 저장 코드가 있으면 자동으로 다시 연결한다(코드가 없으면 로컬 전용 유지)
  try {
    const initialSync = ISOLATED_TEST ? '' : (currentSyncHashFromLocation() || loadSavedSyncCode());
    if (initialSync && extractSyncCode(initialSync)) activateSync(initialSync, { silent: true });
  } catch (e) {
    /* 동기화 초기화 실패가 앱을 막지 않는다 */
  }
  // r11: 앱을 닫아둔 사이 포커스 타이머가 끝났거나 실행 중이면 이어서 처리
  // r15: 포커스 타이머/스톱워치는 timewidgets.js 가 단일 상태로 관리한다(레거시 focusTimer 초기화 생략)
  // 초기 안내 (한 번만)
  try {
    if (!sessionStorage.getItem('lifeos-v3-welcomed')) {
      sessionStorage.setItem('lifeos-v3-welcomed', '1');
      const due = getNotificationModel().counts.due;
      toast(`PPLAN · 피플랜 — 제목을 클릭하면 완료 처리되고, 노드를 더블클릭하면 상세가 열립니다.${due ? ` 확인할 알림 ${due}개가 기다리고 있어요(🔔).` : ''}`, '', { duration: 6500 });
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
    getNotificationModel,
    renderQuestionPopup,
    openQuestionPopup,
    closeQuestionPopup,
    handleNotificationAction,
    quickAddFromCard,
    layoutTodayWidgets,
    getTodayLayout: () => getEffectiveTodayLayout(),
    getTodayEffectiveLayout: () => JSON.parse(JSON.stringify(todayEffectiveLayout || {})),
    setUiFontScaleFromUi,
    renderToday,
    openItemOnCanvas,
    home: homeController,
    getLeftWidthPct: () => readStoredLeftWidth(store.getState().settings.leftWidthPct),
    exportBackup,
    importBackupText,
    activateSync,
    deactivateSync,
    utf8: typeof TextEncoder !== 'undefined',
    // r11: 포커스 타이머 검증용 훅
    focusTimer: {
      getState: () => ({ minutes: focusTimer.minutes, remainingMs: focusRemainingMs(), running: focusTimer.running, endAt: focusTimer.endAt, completedAt: focusTimer.completedAt }),
      toggle: toggleFocusTimer,
      reset: resetFocusTimer,
      setMinutes: setFocusMinutes,
    },
  };
  if (AI_POC) {
    try {
      const { startAiPoc } = await import('./ai-bridge-poc.js?v=1');
      await startAiPoc({store, toast});
    } catch (err) { toast('AI 테스트 모드를 열 수 없습니다.', 'warn'); }
  }
}

boot();
