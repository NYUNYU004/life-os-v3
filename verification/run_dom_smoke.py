#!/usr/bin/env python3
"""
Life OS v3.0 — 가짜 DOM 스텁 스모크 테스트 (QuickJS)

⚠️ 실제 브라우저가 아니다. querySelector·이벤트·IndexedDB 를 가짜 객체로 바꿔
   app.js / canvas.js / mobile.js 의 모듈 초기화와 렌더 함수들이
   ReferenceError·TypeError 없이 끝까지 실행되는지만 확인한다.
   → 레이아웃·이벤트·IndexedDB·드래그 제스처는 여전히 브라우저 수동 확인 항목.

실행: python3 verification/run_dom_smoke.py
결과: verification/dom_smoke_report.json
"""
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(ROOT, "prototype", "src")
PYLIB = os.path.join(HERE, ".pylib")
if PYLIB not in sys.path:
    sys.path.insert(0, PYLIB)


def ensure_quickjs():
    try:
        import quickjs
        return quickjs
    except ImportError:
        import subprocess
        import importlib

        os.makedirs(PYLIB, exist_ok=True)
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "--no-cache-dir", "--target", PYLIB, "quickjs==1.19.4"], check=True)
        sys.path.insert(0, PYLIB)
        importlib.invalidate_caches()
        import quickjs
        return quickjs


def strip_module(src: str) -> str:
    src = re.sub(r"(?ms)^import\s+\{[^}]*\}\s+from\s+['\"][^'\"]+['\"];?[ \t]*$", "", src)
    src = re.sub(r"(?ms)^export\s+\{[^}]*\};?[ \t]*$", "", src)
    src = re.sub(r"(?m)^export\s+(?=(function|const|let|var|class|async))", "", src)
    return src


SMOKE_STEPS = r"""
(function () {
  var results = [];
  function step(name, fn) {
    try {
      fn();
      results.push({ name: name, ok: true });
    } catch (e) {
      results.push({ name: name, ok: false, error: String(e && e.stack ? e.stack : e) });
    }
  }

  // 모듈 초기화(createStore·createCanvasController 초기 render()·이벤트 바인딩·boot() 호출)는
  // 위 코드 평가 시점에 이미 실행됨. 여기서는 렌더 함수들을 순서대로 호출해 본다.
  step('모듈 초기화 후 상태 존재(items>0)', function () {
    var st = store.getState();
    if (!st || Object.keys(st.items).length === 0) throw new Error('빈 상태');
  });
  step('renderAll()', function () { renderAll(); });
  step('applyLayout()', function () { applyLayout(); });
  step('renderLeft()', function () { renderLeft(); });
  step('canvas.render()', function () { canvas.render(); });
  step('mobile.render() (390px 뷰 문자열 조립)', function () { mobile.render(); });
  step('P0 요약 스트립 렌더(renderSummary)', function () { renderSummary(); });
  step('P0 인라인 편집 패널 열기(openInlineEditor) + 값 반영', function () {
    var id = Object.keys(store.getState().items)[0];
    openInlineEditor(id, 'row');
    refreshInlineEditor();
  });
  step('P0 인라인 편집 적용(updateItemProperties) + 전체 렌더', function () {
    var id = Object.keys(store.getState().items)[0];
    var r = store.updateItemProperties(id, { category: 'work', scheduledAt: '2026-12-25', dueAt: '2026-12-27', important: true }, { label: 'smoke inline edit' });
    if (!r.ok) throw new Error((r && r.reason) || 'updateItemProperties failed');
    renderAll();
    canvas.render();
    mobile.render();
  });
  step('P0 요약 필터 적용 + 렌더', function () {
    store.setSetting('activeFilter', { kind: 'summary', summary: 'today', label: '오늘' });
    renderLeft();
    renderSummary();
    store.setSetting('activeFilter', null);
    renderLeft();
    renderSummary();
  });
  step('P0 인라인 편집 패널 닫기(closeInlineEditor)', function () { closeInlineEditor(); });
  step('canvas.createNodeAtCenter()', function () { canvas.createNodeAtCenter(); canvas.render(); });
  step('canvas.zoom/fit/setZoom', function () { canvas.fitView(); canvas.setZoom(0.8); canvas.zoomBy(1.2); canvas.render(); });
  step('자동 정렬 + 렌더', function () { store.autoArrange(); canvas.render(); });
  step('노드 선택·선택 액션(고정/접기)', function () {
    var ids = Object.keys(store.getState().canvas.nodes);
    canvas.selectAndFocusNode(ids[0]);
    canvas.selectionActions().lockSelected();
    canvas.selectionActions().collapseSelected();
    canvas.render();
  });
  step('다중 선택 그룹화', function () {
    var ids = Object.keys(store.getState().canvas.nodes);
    canvas.selectAndFocusNode(ids[1]);
    // 내부 선택 집합에 두 번째 노드 추가(Shift+클릭과 동일 상태)
    canvas._internal.selection.nodes.add(ids[2]);
    canvas.selectionActions().groupSelected();
    canvas.render();
  });
  step('NLP 3건 문장 (확인 대기 없음)', function () {
    handleNlpText('아 맞다 담주에 홈택스 확인해야 하고 쌀 떨어짐. 온누리맵 지도 오류는 급한 거 아니야.');
  });
  step('NLP “쌀 샀어”', function () { handleNlpText('쌀 샀어'); });
  step('NLP “지도 오류 내일로 미뤄줘”', function () { handleNlpText('지도 오류 내일로 미뤄줘'); });
  step('NLP “이번 주에 뭐 해야 하지?” (필터)', function () { handleNlpText('이번 주에 뭐 해야 하지?'); renderLeft(); });
  step('NLP 중복 입력 (확인 모달 열림)', function () {
    handleNlpText('쌀 떨어짐. 온누리맵 지도 오류는 급한 거 아니야.');
  });
  step('확인 모달 취소 처리', function () { confirmCancel.click(); });
  step('NLP “홈택스 확인 지워줘” (삭제 확인 모달) + 취소', function () { handleNlpText('홈택스 확인 지워줘'); confirmCancel.click(); });
  step('질문 팝업 렌더(지금 질문/질문함)', function () {
    openQuestionPopup();
    questionTab = 'box';
    renderQuestionPopup();
    questionTab = 'now';
    renderQuestionPopup();
    closeQuestionPopup();
  });
  step('검색 결과 렌더', function () { renderSearchResults('디자인'); renderSearchResults(''); });
  step('설정 프리셋 50개 교체 + 렌더', function () {
    var preset = seedPresetState(50, function () { return new Date(); });
    store.replaceState(preset, { label: 'smoke preset 50' });
    renderAll();
    canvas.render();
    mobile.render();
  });
  step('설정 프리셋 100개 교체 + 렌더', function () {
    var preset = seedPresetState(100, function () { return new Date(); });
    store.replaceState(preset, { label: 'smoke preset 100' });
    renderAll();
    canvas.render();
    mobile.render();
  });
  step('Undo로 100개 프리셋 되돌리기', function () { store.undo(); renderAll(); canvas.render(); });
  step('초기화(resetTo) + 렌더', function () { store.resetTo(seedInitialState); renderAll(); canvas.render(); });
  step('emit 후 리스너(renderAll) 예외 없음', function () { store.toggleDone(Object.keys(store.getState().items)[0]); canvas.render(); });

  // ---- P1 고도화 ----
  step('P1 인라인 편집: 제목·메모 적용(applyInlinePatch)', function () {
    var id = Object.keys(store.getState().items)[0];
    openInlineEditor(id, 'row');
    applyInlinePatch({ title: 'smoke 제목', note: 'smoke 메모' }, '제목/메모 변경', 'ok');
    var it = store.getState().items[id];
    if (it.title !== 'smoke 제목' || it.memo !== 'smoke 메모') throw new Error('title/note not applied');
    refreshInlineEditor();
  });
  step('P1 지난 마감 요약 렌더 + 필터', function () {
    var id = Object.keys(store.getState().items)[0];
    store.updateItemProperties(id, { status: 'todo', dueAt: '2026-12-01' }, { label: 'smoke overdue' });
    renderSummary();
    store.setSetting('activeFilter', { kind: 'summary', summary: 'overdue', label: '지난 마감' });
    renderLeft();
    store.setSetting('activeFilter', null);
    renderLeft();
    renderSummary();
  });
  step('P1 JSON 내보내기/가져오기(검증→적용→Undo)', function () {
    var json = exportStateToJson(store.getState(), { now: Date.now() });
    var parsed = parseImportedJson(json);
    if (!parsed.ok) throw new Error(parsed.reason);
    store.importState(parsed.state, { label: 'smoke JSON 가져오기' });
    renderAll();
    canvas.render();
    mobile.render();
    store.undo();
    renderAll();
    if (importBackupText('{oops') !== false) throw new Error('invalid json accepted');
  });
  step('P1 캔버스 카테고리 배지 + 연결 취소(cancelConnect)', function () {
    canvas.render();
    var was = canvas.cancelConnect('esc');
    if (was !== false) throw new Error('cancelConnect without connecting should return false');
  });
  step('P1 동기화 UI 렌더 + 비활성 no-op(코드 없음)', function () {
    renderSync();
    if (sync.getStatus().status !== 'off') throw new Error('sync should be off without code');
    var r = sync.activate('bad');
    if (r.ok !== false || sync.getStatus().status !== 'off') throw new Error('invalid code should be rejected');
    mobile.render();
  });

  // ---- P2 미니멀 UI 개편 ----
  step('P2 미니멀 시드: 항목 6개·노드 6개(4차 독립 작업 노드 포함)·미니맵 기본 숨김', function () {
    store.resetTo(seedInitialState);
    renderAll();
    var st = store.getState();
    if (Object.keys(st.items).length !== 6) throw new Error('items=' + Object.keys(st.items).length);
    if (Object.keys(st.canvas.nodes).length !== 6) throw new Error('nodes=' + Object.keys(st.canvas.nodes).length);
    if (st.canvas.showMinimap !== false) throw new Error('minimap should be hidden by default');
  });
  step('P2 요약 스트립: 밀린 일 0건 → 1건 → Undo 0건 · 오늘 카운트 표시', function () {
    renderSummary();
    if ($('#sum-overdue').textContent !== '0') throw new Error('overdue count(0)=' + $('#sum-overdue').textContent);
    if ($('#sum-today').textContent !== '3') throw new Error('today count=' + $('#sum-today').textContent);
    var id = Object.values(store.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0].id;
    store.updateItemProperties(id, { status: 'todo', dueAt: '2026-12-01' }, { label: 'smoke overdue' });
    renderSummary();
    if ($('#sum-overdue').textContent !== '1') throw new Error('overdue count(1)=' + $('#sum-overdue').textContent);
    store.undo();
    renderAll();
    if ($('#sum-overdue').textContent !== '0') throw new Error('overdue count after undo=' + $('#sum-overdue').textContent);
  });
  step('P2 플로팅 툴바·선택 도구 필: 선택 전 숨김 · 노드 1개 선택은 퀵바만(상단 중복 필 숨김) · 해제 시 숨김', function () {
    renderAll();
    var bar = document.querySelector('#selection-bar');
    if (bar.hidden !== true) throw new Error('selection bar should be hidden without selection');
    var ids = Object.keys(store.getState().canvas.nodes);
    canvas.selectAndFocusNode(ids[0]);
    canvas.render();
    var qb = document.querySelector('#node-quickbar');
    if (bar.hidden !== true) throw new Error('r50: single-node selection should keep only #node-quickbar (selection bar hidden)');
    if (!qb || qb.hidden) throw new Error('r50: quickbar should be shown for single-node selection');
    canvas.selectAndFocusNode(ids[1]);
    canvas.render();
    if (bar.hidden !== true) throw new Error('single selection again keeps selection bar hidden');
    canvas.clearSelection();
    canvas.render();
    if (bar.hidden !== true) throw new Error('selection bar should hide after clearSelection');
  });
  step('P2 모바일 첫 화면: AI 질문 카드 없음 · 요약 칩 3개 · 빠른 입력→요약→카드→탭', function () {
    mobile.render();
    var mh = mobile._internal.frame.innerHTML || '';
    if (mh.indexOf('m-sec-ai') !== -1) throw new Error('AI card should be gone from mobile first screen');
    var chips = mh.match(/data-m-summary=/g) || [];
    if (chips.length !== 3) throw new Error('summary chips=' + chips.length);
    var order = ['class="m-nlp"', 'class="m-summary"', 'id="m-sec-projects"', 'id="m-sec-today"', 'class="m-tabs"'];
    var last = -1;
    for (var i = 0; i < order.length; i += 1) {
      var at = mh.indexOf(order[i]);
      if (at < 0 || at <= last) throw new Error('mobile order broken at ' + order[i]);
      last = at;
    }
    if (mh.indexOf('m-row-main') === -1) throw new Error('spacious mobile row markup missing');
  });

  // ---- P2 v2 — 좌측 목록 3블록(1A · 2A · 3B) · 화살표 제거 ----
  step('4차 좌측 구조(프로젝트별 보기): 프로젝트 → 기한 초과(0건 숨김) → 오늘 → 예정 → 미정 · 구 3블록/구 섹션 없음', function () {
    store.resetTo(seedInitialState);
    store.setSetting('pcListMode', 'project');
    renderAll();
    var h = $('#left-scroll').innerHTML;
    if (h.indexOf('data-list-block="projects"') === -1) throw new Error('projects section missing');
    if (h.indexOf('data-list-block="today"') === -1) throw new Error('today section missing');
    if (h.indexOf('data-list-block="upcoming"') === -1) throw new Error('upcoming section missing');
    if (h.indexOf('data-list-block="undated"') === -1) throw new Error('undated section missing');
    if (h.indexOf('data-list-block="overdue"') !== -1) throw new Error('empty overdue section should be hidden');
    var banned = ['오늘 일정', '다가오는 마감', '프로젝트 · 하위 작업', '완료 ('];
    for (var i = 0; i < banned.length; i += 1) {
      if (h.indexOf(banned[i]) !== -1) throw new Error('old section still rendered: ' + banned[i]);
    }
    if (h.indexOf('proj-bar-fill') === -1 || h.indexOf('width:50%') === -1) throw new Error('project progress bar missing');
    if (h.indexOf('proj-kids') === -1 || h.indexOf('row-sub') === -1) throw new Error('project subtask tree missing');
    if (h.indexOf('row-date soon') === -1 || h.indexOf('row-date today') === -1) throw new Error('date badge missing (soon/today)');
  });
  step('P2v2 2A 제자리 취소선: 완료 체크해도 같은 블록·같은 순서, is-done 행 유지', function () {
    var st = store.getState();
    var ex = Object.values(st.items).filter(function (i) { return i.title === '운동 30분'; })[0];
    var order = function (h) { return (h.match(/data-item-id="[^"]+"/g) || []).join(','); };
    var before = order($('#left-scroll').innerHTML);
    store.toggleDone(ex.id);
    renderAll();
    var afterHtml = $('#left-scroll').innerHTML;
    if (order(afterHtml) !== before) throw new Error('row order changed after completing');
    if (!new RegExp('class="[^"]*is-done[^"]*" data-item-id="' + ex.id + '"').test(afterHtml)) throw new Error('is-done row missing in place');
    if (afterHtml.indexOf('data-list-block="notes"') !== -1) throw new Error('completed item leaked into another block');
    store.undo();
    renderAll();
  });
  step('4차 미정 영역: 메모·장보기 항목이 미정 영역에 표시되고 완료해도 제자리 유지', function () {
    store.setSetting('pcListMode', 'project');
    var shop = store.addItem({ title: '우유 사기', category: 'shopping' });
    var memo = store.addItem({ title: '아이디어 메모', type: 'note', category: 'idea' });
    renderAll();
    var h = $('#left-scroll').innerHTML;
    if (h.indexOf('우유 사기') === -1 || h.indexOf('아이디어 메모') === -1) throw new Error('undated rows missing');
    var order = function (x) { return (x.match(/data-item-id="[^"]+"/g) || []).join(','); };
    var before = order(h);
    store.toggleDone(shop.id);
    renderAll();
    var h2 = $('#left-scroll').innerHTML;
    if (order(h2) !== before) throw new Error('row order changed after completing');
    if (!new RegExp('class="[^"]*is-done[^"]*" data-item-id="' + shop.id + '"').test(h2)) throw new Error('done shopping row missing in place');
    store.resetTo(seedInitialState);
    store.setSetting('pcListMode', 'project');
    renderAll();
  });
  step('P2v2 연결선 화살표 제거: edge-layer 에 marker/marker-end 없음 · edge-line 2개', function () {
    var layer = $('#edge-layer');
    // 스텁은 innerHTML='' 이 자식 배열을 비우지 않으므로 테스트에서 직접 비운 뒤 한 번 렌더한다
    layer.children = [];
    layer.childNodes = [];
    canvas.render();
    var all = [];
    (function walk(n) {
      var ch = n.children || [];
      for (var i = 0; i < ch.length; i += 1) {
        all.push(ch[i]);
        walk(ch[i]);
      }
    })(layer);
    var tags = all.map(function (c) { return String(c.tagName || '').toLowerCase(); });
    if (tags.indexOf('marker') !== -1) throw new Error('marker element still rendered');
    if (tags.indexOf('defs') !== -1) throw new Error('marker defs still rendered');
    var markerEnd = all.filter(function (c) { return c.getAttribute && c.getAttribute('marker-end'); });
    if (markerEnd.length) throw new Error('marker-end attribute still present');
    var lines = all.filter(function (c) { return c.getAttribute && c.getAttribute('class') === 'edge-line'; });
    if (lines.length !== 2) throw new Error('edge-line count=' + lines.length);
  });

  // ---- P2 v3 — 모바일 3블록 통일(1A·2A·3B) · 제자리 취소선 · 선택(optional) 체크 · 구버전 시드 갱신 ----
  step('5차 모바일 목록: 공통 모델(프로젝트→기한 초과→오늘→예정→미정) · 카테고리 태그/완료 버튼 제거', function () {
    store.resetTo(seedInitialState);
    renderAll();
    mobile.render();
    var mh = mobile._internal.frame.innerHTML || '';
    if (mh.indexOf('다가오는 마감') !== -1) throw new Error('legacy upcoming section still rendered on mobile');
    var atP = mh.indexOf('id="m-sec-projects"');
    var atT = mh.indexOf('id="m-sec-today"');
    if (atP < 0 || atT < 0 || atT <= atP) throw new Error('unified order broken (projects→overdue→today)');
    if (mh.indexOf('id="m-sec-notes"') !== -1) throw new Error('legacy notes block should be gone');
    if (mh.indexOf('m-cat') !== -1) throw new Error('category tag (m-cat) should be removed on mobile');
    if (/<button[^>]*class="m-act[^"]*"[^>]*>완료<\/button>/.test(mh)) throw new Error('legacy 완료 button should be removed');
    var projectsBlock = mh.slice(0, atT);
    var todayBlock = mh.slice(atT);
    if (projectsBlock.indexOf('미니멀 UI 시안 검토') === -1) throw new Error('project child missing from projects block');
    if (todayBlock.indexOf('운동 30분') === -1) throw new Error('independent today task missing from today block');
    if (todayBlock.indexOf('미니멀 UI 시안 검토') !== -1) throw new Error('project child duplicated into today bottom area');
    if (mh.indexOf('m-progress-bar') === -1 || mh.indexOf('data-m-project="') === -1) throw new Error('project progress/card missing');
    var todaySec = mh.slice(atT, mh.indexOf('id="m-sec-undated"'));
    if (todaySec.indexOf('m-chip') === -1) throw new Error('date badge missing');
  });
  step('5차 모바일 체크: 완료해도 제자리 is-done·취소선·체크박스 유지 · 메모는 체크박스 없음', function () {
    store.resetTo(seedInitialState);
    var st = store.getState();
    var ex = Object.values(st.items).filter(function (i) { return i.title === '운동 30분'; })[0];
    var shop = store.addItem({ title: '우유 사기', category: 'shopping' });
    var memo = store.addItem({ title: '메모 확인', type: 'note', category: 'idea' });
    var orderOf = function (html) { return (html.match(/data-m-item="[^"]+"/g) || []).join(','); };
    mobile.render();
    var mh0 = mobile._internal.frame.innerHTML;
    var order0 = orderOf(mh0);
    if (mh0.indexOf('우유 사기') === -1 || mh0.indexOf('메모 확인') === -1) throw new Error('undated shopping/memo not rendered in unified list');
    store.toggleDone(ex.id);
    store.toggleDone(shop.id);
    mobile.render();
    var mh1 = mobile._internal.frame.innerHTML;
    if (orderOf(mh1) !== order0) throw new Error('mobile row order changed after completing (should stay in place)');
    if (!new RegExp('class="[^"]*is-done[^"]*" data-m-item="' + ex.id + '"').test(mh1)) throw new Error('task row not in-place is-done');
    if (!new RegExp('class="[^"]*is-done[^"]*" data-m-item="' + shop.id + '"').test(mh1)) throw new Error('shopping row not in-place is-done');
    if (!new RegExp('data-m-check="' + ex.id + '"[^>]*>[^<]*✓').test(mh1)) throw new Error('done row should still show lime check');
    if (new RegExp('data-m-check="' + memo.id + '"').test(mh1)) throw new Error('note row should not have a checkbox');
    store.setDoneDisplay('hide');
    mobile.render();
    var mh2 = mobile._internal.frame.innerHTML;
    if (mh2.indexOf('data-m-item="' + ex.id + '"') !== -1) throw new Error('hide filter should hide done row');
    store.setDoneDisplay('dim');
    store.resetTo(seedInitialState);
    renderAll();
  });
  step('P2v3 모바일 선택(optional) 항목 체크 가능: 체크 버튼 존재 → 완료 · 제자리 is-done', function () {
    store.resetTo(seedInitialState);
    var ex2 = Object.values(store.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0];
    store.updateItemProperties(ex2.id, { status: 'optional' });
    mobile.render();
    var h0 = mobile._internal.frame.innerHTML;
    if (h0.indexOf('data-m-check="' + ex2.id + '"') === -1) throw new Error('optional item has no check button');
    if (h0.indexOf('is-optional') === -1) throw new Error('is-optional class missing');
    var orderBefore = (h0.match(/data-m-item="[^"]+"/g) || []).join(',');
    store.toggleDone(ex2.id);
    mobile.render();
    var h1 = mobile._internal.frame.innerHTML;
    if (store.getState().items[ex2.id].status !== 'done') throw new Error('optional item not marked done');
    if (!new RegExp('class="[^"]*is-done[^"]*" data-m-item="' + ex2.id + '"').test(h1)) throw new Error('optional done row missing in place');
    if ((h1.match(/data-m-item="[^"]+"/g) || []).join(',') !== orderBefore) throw new Error('order changed after optional toggle');
    store.toggleDone(ex2.id);
    if (store.getState().items[ex2.id].status !== 'todo') throw new Error('toggle back failed');
    store.resetTo(seedInitialState);
    renderAll();
  });
  step('P2v3 구버전 21개 데모 시드: 사용자 편집 없으면 새 6항목 시드로 갱신 · 사용자 데이터는 보존', function () {
    var legacy = createEmptyState();
    legacy.meta.seed = 'default';
    var iso = '2026-12-20T00:00:00.000Z';
    var legacyTitles = ['Life OS v3 출시 준비', '벤치마킹 문서 정리', '프로토타입 버그 수정', '사용성 검증 리포트 작성', 'README 작성', '이사 준비', '전입신고', '인터넷 설치 예약', '가전 구매 견적', '연말 정산', '연말 정산 서류 모으기', '카드 사용 내역 정리', '두부', '계란', '우유', '김치', '오전 팀 회의', '치과 예약', '운동 30분', '디자인 아이디어 메모', '벤치마킹 메모'];
    legacyTitles.forEach(function (t, i) {
      var id = 'lg_' + i;
      legacy.items[id] = { id: id, type: i >= 19 ? 'note' : 'task', title: t, memo: '', status: t === '가전 구매 견적' ? 'optional' : 'todo', important: false, category: t === '가전 구매 견적' ? 'shopping' : 'life', scheduledAt: null, dueAt: null, remindAt: null, createdAt: iso, updatedAt: iso, completedAt: null, source: t === '가전 구매 견적' ? 'subtask' : 'demo', rawText: null, autoDone: false };
    });
    legacy.questions = [{ id: 'ql', text: '질문', status: 'open', answer: null }];
    legacy.canvas.nodes.n1 = { id: 'n1', itemId: 'lg_0', x: 72, y: 72, locked: false, manual: false, collapsed: false, groupId: null };
    var mig = migrateLegacyDemoSeed(legacy, function () { return new Date(); });
    if (!mig.migrated || Object.keys(mig.state.items).length !== 6) throw new Error('legacy demo seed not refreshed to 6 items');
    store.loadState(mig.state);
    renderAll();
    mobile.render();
    if (Object.keys(store.getState().items).length !== 6) throw new Error('store not loaded with new seed');
    legacy.rawCaptures.push({ id: 'raw', text: '쌀 샀어', at: iso, summary: '' });
    if (migrateLegacyDemoSeed(legacy, function () { return new Date(); }).migrated) throw new Error('user data must not be overwritten');
    store.resetTo(seedInitialState);
    renderAll();
    mobile.render();
  });

  // ---- P3 — Tree Todo식 조작감 + 터치 드래그·패닝·핀치줌 ----
  step('P3 빠른 생성 체인: 새 노드 → 제목 Enter → 첫 하위 작업 입력 → Enter 연속 추가 → 빈 Enter 종료', function () {
    store.resetTo(seedInitialState);
    renderAll();
    var node = canvas.createNodeAtCenter();
    if (!node) throw new Error('node not created');
    var ed = canvas._internal.getEditing();
    if (!ed || ed.kind !== 'title' || ed.nodeId !== node.id || ed.chain !== true) throw new Error('title chain editing not started: ' + JSON.stringify(ed));
    var layer = $('#node-layer');
    layer.children = [];
    layer.childNodes = [];
    canvas.render();
    var layer2 = $('#node-layer');
    var hasTitleInput = false;
    (function walk(n) { var ch = n.children || []; for (var i = 0; i < ch.length; i += 1) { var c = ch[i]; var cls = String(c.className || (c.getAttribute && c.getAttribute('class')) || ''); if (cls.indexOf('node-title-input') !== -1) hasTitleInput = true; walk(c); } })(layer2);
    if (!hasTitleInput) throw new Error('title input not rendered');
    // 제목 입력 후 Enter (chain) → 첫 하위 작업 입력으로 이어짐
    canvas._internal.submitEdit(node.id, 'title', '트리 투두 실험', { chain: true });
    if (store.getState().items[node.itemId].title !== '트리 투두 실험') throw new Error('title not applied');
    ed = canvas._internal.getEditing();
    if (!ed || ed.kind !== 'subtask' || ed.nodeId !== node.id) throw new Error('did not continue to first subtask input: ' + JSON.stringify(ed));
    // 하위 작업 1, 2 연속 추가 (Enter 마다 입력 유지)
    canvas._internal.submitEdit(node.id, 'subtask', '첫 번째 하위', { keepOpen: true });
    ed = canvas._internal.getEditing();
    if (!ed || ed.kind !== 'subtask' || ed.nodeId !== node.id) throw new Error('subtask input closed too early');
    canvas._internal.submitEdit(node.id, 'subtask', '두 번째 하위', { keepOpen: true });
    var kids = getChildrenIds(store.getState(), node.itemId).map(function (id) { return store.getState().items[id].title; });
    if (kids.join(',') !== '첫 번째 하위,두 번째 하위') throw new Error('subtasks=' + kids.join(','));
    // 빈 값 Enter → 입력 종료
    canvas._internal.submitEdit(node.id, 'subtask', '', { keepOpen: true });
    if (canvas._internal.getEditing() !== null) throw new Error('editing should end on empty enter');
    // 노드 DOM 에 하위 작업 행·드래그 핸들·분기 버튼 렌더 확인
    layer2.children = [];
    layer2.childNodes = [];
    canvas.render();
    var foundHandle = false;
    var foundBranch = false;
    var foundSub = 0;
    (function walk(n) {
      var ch = n.children || [];
      for (var i = 0; i < ch.length; i += 1) {
        var c = ch[i];
        var cls = String(c.className || (c.getAttribute && c.getAttribute('class')) || '');
        if (cls.indexOf('sub-drag-handle') !== -1) foundHandle = true;
        if (cls.indexOf('sub-branch') !== -1) foundBranch = true;
        if (cls === 'node-sub' || cls.indexOf('node-sub ') === 0) foundSub += 1;
        walk(c);
      }
    })(layer2);
    if (!foundHandle || !foundBranch) throw new Error('subtask handle/branch markup missing');
    if (foundSub < 2) throw new Error('subtask rows=' + foundSub);
  });
  step('P3 하위 작업 분기: ＋ 자식 노드로 펼치기 → 오른쪽 빈 자리에 독립 노드 + parent_child 유지 · 중복 없음', function () {
    store.resetTo(seedInitialState);
    renderAll();
    var st = store.getState();
    var parent = Object.values(st.items).filter(function (i) { return i.title === 'PPLAN 출시 준비'; })[0];
    var pNode = Object.values(st.canvas.nodes).filter(function (n) { return n.itemId === parent.id; })[0];
    var sub = store.addSubtask(parent.id, '분기할 새 작업');
    if (!sub.ok) throw new Error('addSubtask failed');
    var beforeNodes = Object.keys(store.getState().canvas.nodes).length;
    var beforeEdges = store.getState().edges.length;
    var newId = canvas.branchSubtask(pNode.id, sub.item.id);
    if (!newId) throw new Error('branch failed');
    var st2 = store.getState();
    if (Object.keys(st2.canvas.nodes).length !== beforeNodes + 1) throw new Error('node count not +1');
    var nn = st2.canvas.nodes[newId];
    if (!nn || nn.itemId !== sub.item.id) throw new Error('new node does not reference child itemId');
    if (nn.x <= pNode.x + 300) throw new Error('branch node not placed to the right: ' + JSON.stringify(nn));
    if (!st2.edges.some(function (e) { return e.type === 'parent_child' && e.from === parent.id && e.to === sub.item.id; })) throw new Error('parent_child edge lost');
    if (st2.edges.length !== beforeEdges) throw new Error('edge count changed');
    // 두 번째 호출: 이미 캔버스에 있으면 새 노드 없이 기존 노드로 포커스
    var again = canvas.branchSubtask(pNode.id, sub.item.id);
    if (again !== newId) throw new Error('existing node not focused');
    if (Object.keys(store.getState().canvas.nodes).length !== beforeNodes + 1) throw new Error('duplicate node created');
    if (!canvas._internal.selection.nodes.has(newId)) throw new Error('existing branch node not selected');
  });
  step('P3 하위 작업 드래그 결과 경로: store.moveSubtask 순서 변경·다른 노드로 이동 + 캔버스·모바일·좌측 재렌더', function () {
    store.resetTo(seedInitialState);
    renderAll();
    var parent = Object.values(store.getState().items).filter(function (i) { return i.title === 'PPLAN 출시 준비'; })[0];
    var sub3 = store.addSubtask(parent.id, '세 번째 작업');
    var kids0 = getChildrenIds(store.getState(), parent.id);
    var r = store.moveSubtask(kids0[kids0.length - 1], parent.id, { beforeItemId: kids0[0] });
    if (!r.ok || !r.changed) throw new Error('reorder failed');
    var kids1 = getChildrenIds(store.getState(), parent.id);
    if (kids1[0] !== sub3.item.id) throw new Error('reorder not applied: ' + kids1.join(','));
    var target = Object.values(store.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0];
    var r2 = store.moveSubtask(sub3.item.id, target.id, { fromParentId: parent.id });
    if (!r2.ok || !r2.changed) throw new Error('reparent failed: ' + (r2 && r2.reason));
    if (!getChildrenIds(store.getState(), target.id).includes(sub3.item.id)) throw new Error('subtask not moved to target');
    canvas.render();
    mobile.render();
    renderLeft();
    store.undo();
    store.undo();
    renderAll();
  });
  step('P3 터치 제스처 상태 API: 활성 포인터 0 · pinch null · 빈 배경 판정', function () {
    if (canvas._internal.getPointerCount() !== 0) throw new Error('pointers not zero');
    if (canvas._internal.getPinch() !== null) throw new Error('pinch not null');
    if (canvas._internal.pointerPair() !== null) throw new Error('pair not null');
    if (canvas._internal.isEmptyCanvasTarget($('#canvas-viewport')) !== true) throw new Error('viewport should count as empty canvas target');
  });

  // ---- PLAN.P Graphite & Olive · 포스트잇 · 체크리스트 변환 ----
  step('포스트잇 생성·항목·색상·크기·부착·자동 정렬·변환 스모크(예외 없음)', function () {
    store.resetTo(seedInitialState);
    store.setSetting('pcListMode', 'time');
    canvas.render();
    var st = canvas.createStickyAtCenter();
    if (!st || !store.getState().stickies[st.id]) throw new Error('sticky not created');
    var si = store.addStickyItem(st.id, '메모 항목').item;
    store.toggleStickyItem(st.id, si.id);
    store.setStickyColor(st.id, 'sage');
    store.resizeSticky(st.id, { w: 320, h: 240 });
    var nid = Object.keys(store.getState().canvas.nodes)[0];
    store.attachSticky(st.id, nid);
    store.autoArrange({ sizes: canvas.getNodeSizes(), stickySizes: canvas.getStickySizes() });
    canvas.render();
    var t = store.stickyItemToTask(st.id, si.id, 500, 300);
    if (!t.ok || !store.getState().items[t.item.id]) throw new Error('stickyItemToTask failed');
    var back = store.taskToSticky(t.item.id, st.id);
    if (!back.ok || store.getState().items[t.item.id]) throw new Error('taskToSticky failed');
    var ch = getChildrenIds(store.getState(), nid ? store.getState().canvas.nodes[nid].itemId : '').length;
    void ch;
    canvas.render();
    mobile.render();
    renderLeft();
    store.undo();
    store.undo();
    canvas.render();
  });
  step('체크리스트↔노드 변환·연결 해제·삭제 스모크(예외 없음)', function () {
    store.resetTo(seedInitialState);
    canvas.render();
    var s = store.getState();
    var proj = Object.values(s.items).filter(function (i) { return i.title === 'PPLAN 출시 준비'; })[0];
    var kidNode = Object.values(s.canvas.nodes).filter(function (n) { return store.getState().items[n.itemId] && store.getState().items[n.itemId].title === '프로토타입 버그 수정'; })[0];
    var cl = store.nodeToChecklist(kidNode.id, proj.id);
    if (!cl.ok) throw new Error('nodeToChecklist failed');
    canvas.render();
    var node2 = store.placeOnCanvas(kidNode.itemId, 700, 400);
    if (!node2) throw new Error('placeOnCanvas failed');
    store.detachItems([kidNode.itemId]);
    canvas.render();
    var st2 = canvas.createStickyAtCenter();
    store.stickyItemToTask(st2.id, store.addStickyItem(st2.id, '프로젝트로').item.id, 0, 0, { parentItemId: proj.id });
    canvas.render();
    store.undo(); store.undo(); store.undo();
    canvas.render();
  });

  // ---- r17b: 캔버스 메모 삭제 = 원본+포스트잇 제거 → 사이드바 목록 즉시 반영 · 배치 해제와 구분 ----
  step('r17b 캔버스 메모 삭제 → 사이드바 목록 즉시 제거(헤더 휴지통·더보기·Delete 키 삭제 경로)', function () {
    store.resetTo(seedInitialState);
    store.setSetting('pcView', 'canvas');
    store.setSetting('canvasMemoOpen', true);
    applyLayout();
    renderAll();
    var memoBody = document.querySelector('#cv-memo-body');
    if (!memoBody) throw new Error('memo panel body missing');
    var n = store.addItem({ title: '삭제검증 메모', memo: '내용', type: 'note', category: 'idea', noteColor: 'steel' }, { label: '메모 추가' });
    var pl = store.placeNoteOnCanvas(n.id, { x: 200, y: 200 });
    applyLayout(); renderAll();
    if (!pl || !store.getState().stickies[n.id]) throw new Error('placeNoteOnCanvas failed');
    if ((memoBody.innerHTML || '').indexOf('data-memo-id="' + n.id + '"') === -1) throw new Error('memo not in sidebar before delete');
    // 1) 헤더 휴지통 = runStickyAction delete → 원본·포스트잇 삭제 + 사이드바 목록 즉시 제거
    canvas._internal.runStickyAction(n.id, 'delete');
    if (store.getState().items[n.id] || store.getState().stickies[n.id]) throw new Error('note/sticky not removed by header delete');
    if ((memoBody.innerHTML || '').indexOf('data-memo-id="' + n.id + '"') !== -1) throw new Error('sidebar memo still shows deleted note');
    // Undo → 원본·포스트잇·사이드바 복구
    store.undo(); applyLayout(); renderAll();
    if (!store.getState().items[n.id] || !store.getState().stickies[n.id]) throw new Error('undo did not restore note+sticky');
    if ((memoBody.innerHTML || '').indexOf('data-memo-id="' + n.id + '"') === -1) throw new Error('sidebar memo not restored after undo');
    // 2) 캔버스에서 빼기(undock-canvas) = 배치 해제 → 포스트잇만 제거 · 사이드바 원본 유지
    canvas._internal.runStickyAction(n.id, 'undock-canvas');
    applyLayout(); renderAll();
    if (store.getState().stickies[n.id] || !store.getState().items[n.id]) throw new Error('undock should keep note item only');
    if ((memoBody.innerHTML || '').indexOf('data-memo-id="' + n.id + '"') === -1) throw new Error('sidebar note should remain after undock');
    // 3) 다시 배치 후 선택 + Delete 키 경로(deleteStickies) → 원본·포스트잇·사이드바 모두 제거
    store.placeNoteOnCanvas(n.id, { x: 220, y: 220 });
    canvas._internal.selection.stickies.add(n.id);
    canvas.selectionActions().deleteStickies();
    applyLayout(); renderAll();
    if (store.getState().items[n.id] || store.getState().stickies[n.id]) throw new Error('deleteStickies did not delete note');
    if ((memoBody.innerHTML || '').indexOf('data-memo-id="' + n.id + '"') !== -1) throw new Error('sidebar memo still shows after Delete key path');
    store.undo(); applyLayout(); renderAll();
    // 4) 노드 + 메모 동시 선택 삭제 → 둘 다 제거 · 사이드바에서도 제거
    var skipKey = SKIP_DELETE_CONFIRM_KEY;
    var hadLocal = typeof localStorage !== 'undefined';
    try { if (!hadLocal) globalThis.localStorage = window.localStorage; window.localStorage.setItem(skipKey, '1'); } catch (e0) { /* 무시 */ }
    var task = store.addItem({ title: '함께 삭제할 작업', category: 'life' });
    var node = store.placeOnCanvas(task.id, 400, 400);
    canvas._internal.selection.nodes.add(node.id);
    canvas._internal.selection.stickies.add(n.id);
    canvas.selectionActions().deleteNodesData();
    try { window.localStorage.removeItem(skipKey); } catch (e1) { /* 무시 */ }
    applyLayout(); renderAll();
    if (store.getState().items[task.id] || store.getState().canvas.nodes[node.id]) throw new Error('task/node not deleted');
    if (store.getState().items[n.id] || store.getState().stickies[n.id]) throw new Error('selected memo not deleted with node');
    if ((memoBody.innerHTML || '').indexOf('data-memo-id="' + n.id + '"') !== -1) throw new Error('sidebar memo still shows after mixed delete');
    store.resetTo(seedInitialState);
    store.setSetting('pcView', 'today');
    applyLayout(); renderAll();
  });

  return JSON.stringify({ total: results.length, failed: results.filter(function (r) { return !r.ok; }).length, steps: results });
})();
"""


def main():
    quickjs = ensure_quickjs()
    names = ["question-generator.js", "workspace.js", "store.js", "bento.js", "nlp.js", "canvas.js", "timewidgets.js", "memo-panel.js", "home41-layout.js", "home41.js", "mobile.js", "sync.js", "app.js"]
    parts = [open(os.path.join(HERE, "dom_stub.js"), encoding="utf-8").read()]
    for n in names:
        code = strip_module(open(os.path.join(SRC, n), encoding="utf-8").read())
        if n == "home41-layout.js":
            # 단일 스코프 합치기라 다른 모듈과 겹칠 수 있는 이름을 접두어로 분리
            code = re.sub(r"\b(clamp|num|collides|findFreeSlot|compactRows|conflictsFor|measureTracks|cloneLayout|moveCardInLayout|resizeCardInLayout|createHome41Layout|normalizeLayout|isDefaultLayout|H41_LAYOUT_KEY|H41_CARD_KEYS|H41_DEFAULT_LAYOUT|H41_MIN_H|H41_MAX_H|H41_COMPACT_W|CARD_SEL|COLS|GAP_DEFAULT)\b", r"hl_\1", code)
        if n == "timewidgets.js":
            # 단일 스코프 합치기라 home.js/app.js 와 겹치는 이름을 접두어로 분리
            code = re.sub(r"\bIC\b", "TW_IC", code)
        if n == "memo-panel.js":
            code = re.sub(r"\bIC\b", "MEMO_IC", code)
            code = re.sub(r"\besc\b", "escMemo", code)
        if n == "home41.js":
            code = re.sub(r"\bIC\b", "HM41_IC", code)
            code = re.sub(r"\besc\b", "escH41", code)
            code = re.sub(r"\bsvg\b", "svgH41", code)
            code = re.sub(r"\bPIN_KEY\b", "H41_PIN_KEY", code)
            code = re.sub(r"\bpad2\b", "pad2H41", code)
            code = re.sub(r"\bdotDate\b", "dotDateH41", code)
            code = re.sub(r"\bdayOfWeek\b", "dayOfWeekH41", code)
            code = re.sub(r"\bdateHeading\b", "dateHeadingH41", code)
            code = re.sub(r"\bcreateHome41Layout\b", "hl_createHome41Layout", code)
        if n == "mobile.js":
            # 단일 스코프로 합치기 때문에 app.js 의 `const esc` 와 충돌 → mobile 의 헬퍼만 이름 변경
            code = re.sub(r"\bfunction esc\(", "function escMobile(", code)
            code = re.sub(r"(?<![A-Za-z0-9_$.])esc\(", "escMobile(", code)
        parts.append(f"\n/* ===== {n} ===== */\n" + code)
    parts.append("\n/* ===== smoke steps ===== */\n" + SMOKE_STEPS)
    script = "\n".join(parts)
    with open(os.path.join(HERE, "_combined_dom_smoke.js"), "w", encoding="utf-8") as f:
        f.write(script)

    ctx = quickjs.Context()
    t0 = time.time()
    try:
        raw = ctx.eval(script)
    except Exception as e:  # noqa
        print("스크립트 평가 중 예외(모듈 초기화 단계):", e)
        sys.exit(1)
    elapsed = round((time.time() - t0) * 1000, 1)
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    report = json.loads(raw)
    report["elapsedMs"] = elapsed
    report["note"] = "가짜 DOM 스텁(QuickJS) 스모크 테스트 — 실제 브라우저 렌더/이벤트/IndexedDB 검증 아님"
    report["verifiedAt"] = time.strftime("%Y-%m-%d %H:%M:%S")
    with open(os.path.join(HERE, "dom_smoke_report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=2)

    for s in report["steps"]:
        print(("  [PASS] " if s["ok"] else "  [FAIL] ") + s["name"] + ("" if s["ok"] else "\n      " + s.get("error", "")[:600]))
    print(f"\n스모크 스텝 {report['total']}개 · 실패 {report['failed']}개 · {elapsed}ms")
    print("리포트:", os.path.join(HERE, "dom_smoke_report.json"))
    sys.exit(0 if report["failed"] == 0 else 2)


if __name__ == "__main__":
    main()
