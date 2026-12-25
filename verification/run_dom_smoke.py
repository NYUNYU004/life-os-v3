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
  step('P2 미니멀 시드: 항목 6개·노드 3개·미니맵 기본 숨김', function () {
    store.resetTo(seedInitialState);
    renderAll();
    var st = store.getState();
    if (Object.keys(st.items).length !== 6) throw new Error('items=' + Object.keys(st.items).length);
    if (Object.keys(st.canvas.nodes).length !== 3) throw new Error('nodes=' + Object.keys(st.canvas.nodes).length);
    if (st.canvas.showMinimap !== false) throw new Error('minimap should be hidden by default');
  });
  step('P2 요약 스트립: 지난 마감 0건이면 chip-overdue 숨김 · 1건 이상이면 표시', function () {
    renderSummary();
    if ($('#chip-overdue').hidden !== true) throw new Error('overdue chip should be hidden when 0');
    if ($('#sum-today').textContent !== '4') throw new Error('today count=' + $('#sum-today').textContent);
    var id = Object.keys(store.getState().items)[0];
    store.updateItemProperties(id, { status: 'todo', dueAt: '2026-12-01' }, { label: 'smoke overdue' });
    renderSummary();
    if ($('#chip-overdue').hidden !== false) throw new Error('overdue chip should be shown when >=1');
    if ($('#sum-overdue').textContent !== '1') throw new Error('overdue count=' + $('#sum-overdue').textContent);
    store.undo();
    renderAll();
    if ($('#chip-overdue').hidden !== true) throw new Error('overdue chip should hide again after undo');
  });
  step('P2 플로팅 툴바·선택 도구 필: 선택 전에는 숨김, 선택 시 표시', function () {
    renderAll();
    var bar = document.querySelector('#selection-bar');
    if (bar.hidden !== true) throw new Error('selection bar should be hidden without selection');
    var nid = Object.keys(store.getState().canvas.nodes)[0];
    canvas.selectAndFocusNode(nid);
    canvas.render();
    if (bar.hidden !== false) throw new Error('selection bar should be shown with selection');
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
    var order = ['class="m-nlp"', 'class="m-summary"', 'id="m-sec-today"', 'class="m-tabs"'];
    var last = -1;
    for (var i = 0; i < order.length; i += 1) {
      var at = mh.indexOf(order[i]);
      if (at < 0 || at <= last) throw new Error('mobile order broken at ' + order[i]);
      last = at;
    }
    if (mh.indexOf('m-row-main') === -1 || mh.indexOf('m-cat') === -1) throw new Error('spacious mobile row markup missing');
  });

  // ---- P2 v2 — 좌측 목록 3블록(1A · 2A · 3B) · 화살표 제거 ----
  step('P2v2 좌측 3블록: 기본 시드는 할 일·프로젝트 2블록만(빈 메모·장보기 숨김) · 구 섹션 없음', function () {
    store.resetTo(seedInitialState);
    renderAll();
    var h = $('#left-scroll').innerHTML;
    if (h.indexOf('data-list-block="tasks"') === -1) throw new Error('tasks block missing');
    if (h.indexOf('data-list-block="projects"') === -1) throw new Error('projects block missing');
    if (h.indexOf('data-list-block="notes"') !== -1) throw new Error('empty notes block should be hidden');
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
  step('P2v2 메모·장보기 블록: 항목 추가 시 3번째 블록 표시 · 완료 항목 제자리', function () {
    var shop = store.addItem({ title: '우유 사기', category: 'shopping' });
    var memo = store.addItem({ title: '아이디어 메모', type: 'note', category: 'idea' });
    renderAll();
    var h = $('#left-scroll').innerHTML;
    if (h.indexOf('data-list-block="notes"') === -1) throw new Error('notes block missing');
    if (h.indexOf('메모 · 장보기') === -1) throw new Error('notes block title missing');
    var order = function (x) { return (x.match(/data-item-id="[^"]+"/g) || []).join(','); };
    var before = order(h);
    store.toggleDone(shop.id);
    renderAll();
    var h2 = $('#left-scroll').innerHTML;
    if (order(h2) !== before) throw new Error('notes/shopping order changed after completing');
    if (!new RegExp('class="[^"]*is-done[^"]*" data-item-id="' + shop.id + '"').test(h2)) throw new Error('done shopping row missing in place');
    if (h2.indexOf('data-item-id="' + memo.id + '"') === -1) throw new Error('memo row missing');
    store.resetTo(seedInitialState);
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

  return JSON.stringify({ total: results.length, failed: results.filter(function (r) { return !r.ok; }).length, steps: results });
})();
"""


def main():
    quickjs = ensure_quickjs()
    names = ["question-generator.js", "store.js", "nlp.js", "canvas.js", "mobile.js", "sync.js", "app.js"]
    parts = [open(os.path.join(HERE, "dom_stub.js"), encoding="utf-8").read()]
    for n in names:
        code = strip_module(open(os.path.join(SRC, n), encoding="utf-8").read())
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
