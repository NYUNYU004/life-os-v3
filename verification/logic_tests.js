/* eslint-disable */
/* Life OS v3.0 — 순수 로직 자동 검증 (QuickJS, DOM/IndexedDB 없음)
 * store.js + nlp.js 를 그대로 로드해 실행한다. (run_logic_tests.py 가 import/export 를 strip)
 */
(function () {
  var NOW = new Date(2026, 11, 24, 15, 43, 0); // 2026-12-24 15:43 (로컬)
  function nowFn() {
    return NOW;
  }
  var results = [];
  var failed = 0;
  function check(name, cond, detail) {
    results.push({ name: name, ok: !!cond, detail: detail == null ? '' : String(detail) });
    if (!cond) failed++;
  }
  function eq(name, a, b) {
    check(name, JSON.stringify(a) === JSON.stringify(b), 'got=' + JSON.stringify(a) + ' expected=' + JSON.stringify(b));
  }
  function section(id, title) {
    results.push({ section: true, id: id, title: title });
  }
  function freshEmpty() {
    return createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: createEmptyState() });
  }
  function freshSeed() {
    return createStore({ now: nowFn, adapter: createMemoryAdapter() });
  }

  /* ====================================================================== */
  section('1', '[1] 드래그 노드 생성 — 동일 itemId 참조, 데이터 복제 없음');
  try {
    var s1 = freshSeed();
    var st = s1.getState();
    var itemCount0 = Object.keys(st.items).length;
    var target = Object.values(st.items).filter(function (i) {
      return i.title === '운동 30분';
    })[0];
    var ex0 = Object.values(st.items).filter(function (i) { return i.title === '오전 팀 회의'; })[0];
    check('4차 시드: 모든 독립 작업이 캔버스 노드로 존재(운동 30분·오전 팀 회의)', !!ex0 && Object.values(st.canvas.nodes).some(function (n) { return n.itemId === ex0.id; }) && Object.values(st.canvas.nodes).some(function (n) { return n.itemId === target.id; }));
    var freshItem = s1.addItem({ title: '캔버스에 아직 없는 새 항목', category: 'life' });
    target = freshItem;
    check('시드 밖 새 항목은 캔버스에 아직 없는 항목', !!target && !Object.values(st.canvas.nodes).some(function (n) { return n.itemId === (target && target.id); }));
    itemCount0 = Object.keys(s1.getState().items).length;
    var node = s1.placeOnCanvas(target.id, 500, 300);
    check('placeOnCanvas → 노드 생성', !!node && !!s1.getState().canvas.nodes[node.id]);
    check('노드가 같은 itemId 를 참조', s1.getState().canvas.nodes[node.id].itemId === target.id);
    check('항목 데이터 복제 없음(항목 수 불변)', Object.keys(s1.getState().items).length === itemCount0, 'items=' + Object.keys(s1.getState().items).length);
    check('노드 좌표 = 드롭 위치', node.x === 500 && node.y === 300);
    var nodeAgain = s1.placeOnCanvas(target.id, 10, 10);
    check('같은 itemId 재배치 → 노드 중복 생성 없이 기존 노드 반환', nodeAgain.id === node.id && Object.keys(s1.getState().canvas.nodes).filter(function (k) { return s1.getState().canvas.nodes[k].itemId === target.id; }).length === 1);
    s1.updateItem(target.id, { title: '운동 30분 (수정)' });
    check('리스트↔캔버스 즉시 동기화(단일 itemId)', s1.getState().items[target.id].title === '운동 30분 (수정)' && s1.getState().canvas.nodes[node.id].itemId === target.id);
  } catch (e) {
    check('시나리오 1 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('2', '[2] 연결·하위 작업 — 3종 엣지, 중복/순환 차단, 상위·하위만 진행률 반영');
  try {
    var s2 = freshEmpty();
    var P = s2.addItem({ title: '프로젝트 P' });
    var rA = s2.addSubtask(P.id, '하위 A');
    var rB = s2.addSubtask(P.id, '하위 B');
    check('하위 작업 추가 → item 생성', rA.ok && !!s2.getState().items[rA.item.id] && rB.ok);
    var pcEdges = s2.getState().edges.filter(function (e) { return e.type === 'parent_child'; });
    check('하위 작업은 parent_child 엣지로 연결', pcEdges.length === 2);
    var pr0 = getProgress(s2.getState(), P.id);
    eq('진행률 분모 = 말단 2개', pr0.total, 2);
    eq('초기 진행률 0%', pr0.pct, 0);

    var N = s2.addItem({ title: '관련 메모' });
    var rr = s2.tryAddEdge(N.id, P.id, 'related');
    check('related 엣지 추가 가능', rr.ok);
    eq('related 는 진행률에 영향 없음', getProgress(s2.getState(), P.id).total, 2);

    var sq = s2.tryAddEdge(rA.item.id, rB.item.id, 'sequence');
    check('sequence 엣지 추가 가능', sq.ok);
    eq('sequence 도 진행률에 영향 없음', getProgress(s2.getState(), P.id).total, 2);

    var dup = s2.tryAddEdge(P.id, rA.item.id, 'parent_child');
    check('같은 parent_child 중복 연결 차단', !dup.ok && /중복/.test(dup.reason), dup.reason);
    var dupRev = s2.tryAddEdge(rA.item.id, P.id, 'parent_child');
    check('역방향(자식→부모) parent_child 도 차단(중복/순환)', !dupRev.ok, dupRev.reason);
    var selfEdge = s2.tryAddEdge(P.id, P.id, 'related');
    check('자기 자신 연결 차단', !selfEdge.ok, selfEdge.reason);
    var dupSeq = s2.tryAddEdge(rA.item.id, rB.item.id, 'sequence');
    check('sequence 중복 차단', !dupSeq.ok, dupSeq.reason);
    var dupRel = s2.tryAddEdge(N.id, P.id, 'related'); // N→P 는 이미 rr 로 연결됨
    var dupRelRev = s2.tryAddEdge(P.id, N.id, 'related');
    check('related 양방향 중복 차단', !dupRel.ok && !dupRelRev.ok, dupRel.reason + ' / ' + dupRelRev.reason);

    // 순환: P → A → C (parent_child) 후 C → P 시도
    var C = s2.addSubtask(rA.item.id, '손자 C');
    check('3단계 하위 추가', C.ok);
    var cyc = s2.tryAddEdge(C.item.id, P.id, 'parent_child');
    check('parent_child 순환(손자→조부모) 차단', !cyc.ok && /순환/.test(cyc.reason), cyc.reason);
    eq('3단계 계층: 말단은 B, C (2개) — 중간 단계 A 는 분모에서 제외', getProgress(s2.getState(), P.id).total, 2);

    // sequence 순환: A→B 있음, B→C 추가 후 C→A 시도
    var s1b = s2.tryAddEdge(rB.item.id, C.item.id, 'sequence');
    var seqCyc = s2.tryAddEdge(C.item.id, rA.item.id, 'sequence');
    check('sequence 순환(A→B→C→A) 차단', s1b.ok && !seqCyc.ok && /순환/.test(seqCyc.reason), seqCyc.reason);

    // 엣지 유형 전환 + 삭제 (방향: from=P → to=N 인 related 를 parent_child 로)
    s2.removeEdge(rr.edge.id);
    var relPN = s2.tryAddEdge(P.id, N.id, 'related');
    check('엣지 삭제 후 related 재연결 가능(P→N)', relPN.ok, relPN.reason);
    var toPc = s2.trySetEdgeType(relPN.edge.id, 'parent_child');
    check('엣지 유형 전환(related→parent_child)로 N 이 P 의 하위가 됨', toPc.ok && getProgress(s2.getState(), P.id).leafIds.indexOf(N.id) !== -1, toPc.reason);
    eq('전환 후 말단 = B, C, N (3개)', getProgress(s2.getState(), P.id).total, 3);
    s2.removeEdge(relPN.edge.id);
    eq('엣지 삭제 후 말단 = B, C (2개)', getProgress(s2.getState(), P.id).total, 2);
    var backToRel = s2.tryAddEdge(P.id, N.id, 'related');
    check('엣지 삭제 후 같은 related 재연결 가능', backToRel.ok);
  } catch (e) {
    check('시나리오 2 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('3', '[3] 완료·진행률 연동 — 하위↔상위, 제외 상태 처리');
  try {
    var s3 = freshEmpty();
    var P3 = s3.addItem({ title: 'P3' });
    var c1 = s3.addSubtask(P3.id, 'c1');
    var c2 = s3.addSubtask(P3.id, 'c2');
    var c3 = s3.addSubtask(P3.id, 'c3', { status: 'optional' });
    eq('선택(optional) 하위는 분모에서 제외 → total 2', getProgress(s3.getState(), P3.id).total, 2);

    s3.toggleDone(c1.item.id);
    eq('하나 완료 → 1/2 (50%)', getProgress(s3.getState(), P3.id).pct, 50);
    eq('아직 다 안 끝났으므로 상위는 todo', s3.getState().items[P3.id].status, 'todo');
    s3.toggleDone(c2.item.id);
    check('말단 2개 모두 완료 → 상위 자동 완료', s3.getState().items[P3.id].status === 'done' && s3.getState().items[P3.id].autoDone === true);
    eq('진행률 100%', getProgress(s3.getState(), P3.id).pct, 100);

    s3.toggleDone(c2.item.id); // 완료 취소
    check('하위 완료 취소 → 상위 자동 완료도 해제', s3.getState().items[P3.id].status === 'todo' && s3.getState().items[P3.id].autoDone === false);
    eq('진행률 50% 로 복귀', getProgress(s3.getState(), P3.id).pct, 50);

    s3.toggleDone(P3.id); // 상위에서 체크 → 하위 전체 완료
    check('상위 체크 → 하위 leaf 전체 완료', s3.getState().items[c1.item.id].status === 'done' && s3.getState().items[c2.item.id].status === 'done' && s3.getState().items[P3.id].status === 'done');
    check('상위 체크 시 선택(optional) 하위는 그대로 유지', s3.getState().items[c3.item.id].status === 'optional');
    eq('진행률 100%', getProgress(s3.getState(), P3.id).pct, 100);

    // 보관/취소/선택 제외
    s3.setStatus(c1.item.id, 'archived');
    eq('보관 상태 leaf 제외 → total 1 (c2)', getProgress(s3.getState(), P3.id).total, 1);
    s3.setStatus(c2.item.id, 'cancelled');
    var pr3 = getProgress(s3.getState(), P3.id);
    check('모든 leaf 가 보관/취소/선택 → pct null(집계 제외)', pr3.total === 0 && pr3.pct === null && pr3.allExcluded === true, JSON.stringify(pr3));

    // 중간 단계(parent) status 는 분모/분자에 직접 들어가지 않음
    var s3b = freshEmpty();
    var Q = s3b.addItem({ title: 'Q' });
    var q1 = s3b.addSubtask(Q.id, 'q1');
    s3b.updateItem(Q.id, { status: 'done' }); // 강제로 parent 만 done
    eq('상위 status 만 done 이어도 진행률은 leaf 기준 0%', getProgress(s3b.getState(), Q.id).pct, 0);
    s3b.addSubtask(Q.id, 'q1b');
    var deep = s3b.addSubtask(q1.item.id, 'q1-1');
    eq('중간 노드는 분모에서 빠짐(말단 q1-1, q1b = 2)', getProgress(s3b.getState(), Q.id).total, 2);
  } catch (e) {
    check('시나리오 3 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('4', '[4] 자동배치 — 잠금만 위치 보존');
  try {
    var s4 = freshSeed();
    var st4 = s4.getState();
    var nodes4 = Object.values(st4.canvas.nodes);
    var nManual = nodes4[0];
    var nLocked = nodes4[1];
    var nAuto = nodes4[2];
    s4.moveNode(nManual.id, 1234, 777, { checkpoint: true });
    check('드래그 이동 → manual=true 로 저장', s4.getState().canvas.nodes[nManual.id].manual === true);
    s4.setNodeLocked(nLocked.id, true);
    var lockPos = { x: s4.getState().canvas.nodes[nLocked.id].x, y: s4.getState().canvas.nodes[nLocked.id].y };
    var res4 = s4.autoArrange();
    var after4 = s4.getState().canvas.nodes;
    check('수동 배치 노드도 자동 정렬', !!res4.moved[nManual.id] && (after4[nManual.id].x !== 1234 || after4[nManual.id].y !== 777), after4[nManual.id].x + ',' + after4[nManual.id].y);
    check('잠금 노드 위치 보존', after4[nLocked.id].x === lockPos.x && after4[nLocked.id].y === lockPos.y);
    check('자동(manual=false) 노드는 재배치 대상', !!res4.moved[nAuto.id] && res4.skipped.indexOf(nAuto.id) === -1);
    check('잠금 노드만 skipped', res4.skipped.indexOf(nManual.id) === -1 && res4.skipped.indexOf(nLocked.id) !== -1);

    // 잠금 노드로 이동 시도 무시
    s4.moveNode(nLocked.id, 5, 5, { checkpoint: true });
    check('잠금 노드는 moveNode 무시', s4.getState().canvas.nodes[nLocked.id].x === lockPos.x);

    // 자동 배치 결과가 서로 겹치지 않는지(단순 겹침 검사: 같은 열 간격 ≥ nodeH)
    var movedNodes = Object.keys(res4.moved).map(function (id) { return res4.moved[id]; });
    var overlap = false;
    for (var i = 0; i < movedNodes.length; i++) {
      for (var j = i + 1; j < movedNodes.length; j++) {
        var a = movedNodes[i];
        var b = movedNodes[j];
        if (Math.abs(a.x - b.x) < 50 && Math.abs(a.y - b.y) < 100) overlap = true;
      }
    }
    check('자동 정렬 결과 노드 겹침 없음', !overlap);
    check('자동 정렬 후 manual=false 로 되돌림', after4[nAuto.id].manual === false);
  } catch (e) {
    check('시나리오 4 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('5', '[5] 한국어 자연어 입력 (규칙 기반 시뮬레이션)');
  try {
    var s5 = freshEmpty();
    var ex1 = '아 맞다 담주에 홈택스 확인해야 하고 쌀 떨어짐. 온누리맵 지도 오류는 급한 거 아니야.';
    var res1 = applyParsedInput(s5, ex1, NOW);
    var adds = res1.actions.filter(function (a) { return a.type === 'add' && a.ok; });
    eq('예시 1 → 3건 자동 분리 저장', adds.length, 3);
    eq('예시 1 → 확인 모달 대기 없음', res1.pendingConfirm.length, 0);
    var items5 = Object.values(s5.getState().items);
    var home = items5.filter(function (i) { return i.title === '홈택스 확인'; })[0];
    var rice = items5.filter(function (i) { return i.title === '쌀 사기'; })[0];
    var map = items5.filter(function (i) { return i.title === '온누리맵 지도 오류'; })[0];
    check('홈택스 확인 생성 + 담주 → 마감일 2026-12-28(단일 마감일 · 시작일 아님)', !!home && home.dueAt === '2026-12-28' && home.scheduledAt === null, home ? JSON.stringify(home) : 'missing');
    check('쌀 떨어짐 → 장보기 "쌀 사기"', !!rice && rice.category === 'shopping', rice ? JSON.stringify(rice) : 'missing');
    check('온누리맵 지도 오류 → 비급함(important=false) + 메모', !!map && map.important === false && /급하지 않음/.test(map.memo), map ? JSON.stringify(map) : 'missing');
    check('원문 보존(rawText)', home && home.rawText && home.rawText.indexOf('홈택스') !== -1 && rice.rawText.indexOf('쌀 떨어짐') !== -1);
    check('원문 캡처(rawCaptures)에 전체 문장 보존', s5.getState().rawCaptures.length === 1 && s5.getState().rawCaptures[0].text === ex1);
    check('Undo 가능', s5.canUndo());

    // Undo → 3건 제거
    s5.undo();
    eq('Undo → 항목 0개', Object.keys(s5.getState().items).length, 0);
    s5.redo();
    eq('Redo → 3개 복원', Object.keys(s5.getState().items).length, 3);

    var res2 = applyParsedInput(s5, '쌀 샀어', NOW);
    var riceNow = Object.values(s5.getState().items).filter(function (i) { return i.title === '쌀 사기'; })[0];
    check('“쌀 샀어” → 장보기 쌀 완료', res2.actions[0].type === 'complete' && res2.actions[0].ok === true && riceNow.status === 'done', JSON.stringify(res2.actions[0]));

    var mapBefore = JSON.parse(JSON.stringify(Object.values(s5.getState().items).filter(function (i) { return i.title === '온누리맵 지도 오류'; })[0]));
    var res3 = applyParsedInput(s5, '지도 오류 내일로 미뤄줘', NOW);
    var mapAfter = Object.values(s5.getState().items).filter(function (i) { return i.title === '온누리맵 지도 오류'; })[0];
    check('“지도 오류 내일로 미뤄줘” → 마감일 내일(2026-12-25)로 변경', res3.actions[0].type === 'reschedule' && res3.actions[0].ok && mapAfter.scheduledAt === '2026-12-25' && mapAfter.dueAt === '2026-12-25' && res3.actions[0].field === 'scheduledAt', JSON.stringify(res3.actions[0]));
    check('일정 변경 시 remindAt·important 등 다른 필드는 유지', mapAfter.remindAt === mapBefore.remindAt && mapAfter.important === mapBefore.important);

    var res4 = applyParsedInput(s5, '이번 주에 뭐 해야 하지?', NOW);
    check('“이번 주에 뭐 해야 하지?” → 이번 주 필터(12/21–12/27)', res4.filter && res4.filter.kind === 'range' && res4.filter.range.start === '2026-12-21' && res4.filter.range.end === '2026-12-27', JSON.stringify(res4.filter));
    check('필터가 store.settings.activeFilter 에 적용', s5.getState().settings.activeFilter && s5.getState().settings.activeFilter.kind === 'range');
    var weekItems = filterItemsByRange(s5.getState(), res4.filter.range);
    check('이번 주 필터 결과: 내일로 미룬 지도 오류 포함', weekItems.some(function (i) { return i.title === '온누리맵 지도 오류'; }), JSON.stringify(weekItems.map(function (i) { return i.title; })));
    s5.setSetting('activeFilter', null);

    var noteItem = s5.addItem({ title: '디자인 아이디어 — 좌측 리스트는 얇게, 캔버스는 여백', type: 'note', category: 'idea', memo: '아까 적은 디자인 아이디어: 얇은 행, 큰 카드 금지.' });
    var res5 = applyParsedInput(s5, '아까 적은 디자인 아이디어 보여줘', NOW);
    check('“아까 적은 디자인 아이디어 보여줘” → 메모 검색 의도', res5.noteSearch && res5.noteSearch.terms === '디자인 아이디어', JSON.stringify(res5.noteSearch));
    var notesFound = s5.search(res5.noteSearch.terms).notes;
    check('메모 검색 결과에 해당 메모 포함', notesFound.length >= 1 && notesFound.some(function (n) { return n.id === noteItem.id; }), JSON.stringify(notesFound.map(function (n) { return n.title; })));

    // 날짜 표현
    eq('오늘', parseWhen('오늘 해야 해', '2026-12-24').dateStr, '2026-12-24');
    eq('내일', parseWhen('내일 할 일', '2026-12-24').dateStr, '2026-12-25');
    eq('낼', parseWhen('낼 볼게', '2026-12-24').dateStr, '2026-12-25');
    eq('모레', parseWhen('모레 예약', '2026-12-24').dateStr, '2026-12-26');
    eq('다음 주', parseWhen('다음 주에 확인', '2026-12-24').dateStr, '2026-12-28');
    eq('담주', parseWhen('담주에 홈택스', '2026-12-24').dateStr, '2026-12-28');
    eq('월말', parseWhen('월말까지 정산', '2026-12-24').dateStr, '2026-12-31');

    // 날짜 필드 분리: dueAt / remindAt / scheduledAt
    var resD = applyParsedInput(s5, '세금 신고 내일까지 해야 해', NOW);
    var dueItem = s5.getState().items[resD.actions[0].itemId];
    check('“~까지” → 마감일(dueAt)로 분리, scheduledAt 없음', dueItem.dueAt === '2026-12-25' && dueItem.scheduledAt === null, JSON.stringify({ dueAt: dueItem.dueAt, sched: dueItem.scheduledAt, title: dueItem.title }));
    var resR = applyParsedInput(s5, '치과 예약 모레 오전 9시에 알려줘', NOW);
    var remItem = s5.getState().items[resR.actions[0].itemId];
    var remDate = remItem && remItem.remindAt ? new Date(remItem.remindAt) : null;
    check('“알려줘” → 알림 시점(remindAt)으로 분리(2026-12-26 09:00)', !!remDate && remDate.getFullYear() === 2026 && remDate.getMonth() === 11 && remDate.getDate() === 26 && remDate.getHours() === 9 && remItem.scheduledAt === null, remItem ? remItem.remindAt + ' / ' + remItem.title : 'missing');

    // 중복 → 확인 모달
    var resDup = applyParsedInput(s5, ex1, NOW);
    check('중복(같은 문장 재입력) → 자동 저장 안 하고 확인 대기', resDup.pendingConfirm.length >= 1 && resDup.pendingConfirm.every(function (p) { return p.type === 'add' && p.intent.confirmReason === 'duplicate'; }), JSON.stringify(resDup.pendingConfirm.map(function (p) { return p.intent.title; })));
    var countBefore = Object.keys(s5.getState().items).length;
    confirmPending(s5, resDup.pendingConfirm[0], { accept: false });
    check('확인 모달 “취소” → 항목 수 불변', Object.keys(s5.getState().items).length === countBefore);

    // 삭제 → 확인 모달 필수
    var resDel = applyParsedInput(s5, '홈택스 확인 지워줘', NOW);
    check('삭제는 확인 모달 필수(pendingConfirm type=delete)', resDel.pendingConfirm.length === 1 && resDel.pendingConfirm[0].type === 'delete');
    check('확인 전에는 삭제되지 않음', Object.values(s5.getState().items).some(function (i) { return i.title === '홈택스 확인'; }));
    confirmPending(s5, resDel.pendingConfirm[0], { accept: true });
    check('확인 후 삭제됨', !Object.values(s5.getState().items).some(function (i) { return i.title === '홈택스 확인'; }));

    // 모호한 변경: 대상 없음
    var resMiss = applyParsedInput(s5, '없는일 내일로 미뤄줘', NOW);
    check('대상 없는 일정 변경 → 실패 안내(자동 변경 없음)', resMiss.actions[0].type === 'reschedule' && resMiss.actions[0].ok === false && /찾지 못했/.test(resMiss.actions[0].message));
    check('NLP_ENGINE 표기 = rule-based-simulation', NLP_ENGINE === 'rule-based-simulation');
  } catch (e) {
    check('시나리오 5 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('6', '[6] AI 알림센터·보류 — 6옵션, 알림 방식 3종, 기한 독립');
  try {
    var s6 = freshSeed();
    var due0 = s6.dueQuestions(NOW);
    eq('시드 알림 질문 2개 모두 지금 도래', due0.length, 2);
    check('openQuestionCount = 2', s6.openQuestionCount(NOW) === 2);
    var q = due0[0];
    check('질문에 선택지가 있다', Array.isArray(q.choices) && q.choices.length > 0);

    s6.snoozeQuestion(q.id, '1h');
    var qq = s6.getState().questions.filter(function (x) { return x.id === q.id; })[0];
    check('1시간 뒤 보류 → snoozed + snoozeUntil = +60분', qq.status === 'snoozed' && new Date(qq.snoozeUntil).getTime() === NOW.getTime() + 3600000);
    eq('보류 직후 도래 질문 2 → 1', s6.dueQuestions(NOW).length, 1);
    eq('61분 뒤 다시 도래', s6.dueQuestions(new Date(NOW.getTime() + 61 * 60000)).length, 2);

    s6.restoreQuestion(q.id);
    eq('다시 열기 → open 복원', s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].status, 'open');

    s6.snoozeQuestion(q.id, '3h');
    check('3시간 뒤 보류', new Date(s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].snoozeUntil).getTime() === NOW.getTime() + 3 * 3600000);
    s6.snoozeQuestion(q.id, 'tomorrow');
    var tm = new Date(s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].snoozeUntil);
    check('내일 보류 → 다음날 09:00', tm.getDate() === 25 && tm.getHours() === 9 && tm.getMonth() === 11, tm.toString());
    var customIso = new Date(2026, 11, 28, 14, 30).toISOString();
    s6.snoozeQuestion(q.id, 'custom', customIso);
    eq('직접 지정 보류 → 지정 시각', s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].snoozeUntil, customIso);
    s6.snoozeQuestion(q.id, 'archive');
    check('알림 없이 보관 → archived, 도래 아님', s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].status === 'archived' && s6.dueQuestions(NOW).every(function (x) { return x.id !== q.id; }));
    check('보관된 질문도 질문함에 남아 있음', s6.getState().questions.some(function (x) { return x.id === q.id && x.status === 'archived'; }));

    s6.restoreQuestion(q.id);
    s6.snoozeQuestion(q.id, 'dismiss');
    check('다시 묻지 않기 → dismissed + dismissedPermanently', s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].status === 'dismissed' && s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].dismissedPermanently === true);

    s6.restoreQuestion(q.id);
    s6.setRemindMode(q.id, 'push');
    eq('알림 방식 3종 중 push 로 변경', s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].remindMode, 'push');
    s6.setRemindMode(q.id, 'email');
    eq('알림 방식 email 로 변경', s6.getState().questions.filter(function (x) { return x.id === q.id; })[0].remindMode, 'email');

    // 질문 보류가 할 일 기한과 독립적인지
    var linkedId = q.linkedItemId;
    var linkedBefore = linkedId ? JSON.parse(JSON.stringify(s6.getState().items[linkedId])) : null;
    s6.snoozeQuestion(q.id, 'tomorrow');
    var linkedAfter = linkedId ? s6.getState().items[linkedId] : null;
    check('질문 보류가 연결된 할 일의 기한(dueAt/scheduledAt)을 바꾸지 않음(독립 관리)', !!linkedBefore && linkedBefore.dueAt === linkedAfter.dueAt && linkedBefore.scheduledAt === linkedAfter.scheduledAt);

    s6.answerQuestion(q.id, '내일');
    var ansQ = s6.getState().questions.filter(function (x) { return x.id === q.id; })[0];
    check('답변 → answered + answer 저장', ansQ.status === 'answered' && ansQ.answer === '내일' && !!ansQ.answeredAt);
  } catch (e) {
    check('시나리오 6 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('7', '[7] Undo / Redo');
  try {
    var s7 = freshEmpty();
    var it7 = s7.addItem({ title: 'A' });
    s7.addSubtask(it7.id, 'a1');
    s7.addSubtask(it7.id, 'a2');
    eq('항목 3개', Object.keys(s7.getState().items).length, 3);
    s7.undo();
    eq('Undo 1회 → 항목 2개', Object.keys(s7.getState().items).length, 2);
    s7.undo();
    eq('Undo 2회 → 항목 1개', Object.keys(s7.getState().items).length, 1);
    s7.undo();
    eq('Undo 3회 → 항목 0개', Object.keys(s7.getState().items).length, 0);
    check('더 이상 Undo 없음', s7.canUndo() === false);
    s7.redo();
    s7.redo();
    s7.redo();
    eq('Redo 3회 → 항목 3개 복원', Object.keys(s7.getState().items).length, 3);
    check('Redo 소진', s7.canRedo() === false);

    var nd7 = s7.placeOnCanvas(it7.id, 10, 10);
    s7.moveNode(nd7.id, 300, 400, { checkpoint: true });
    eq('드래그 이동(체크포인트) 반영', s7.getState().canvas.nodes[nd7.id].x, 300);
    s7.undo();
    eq('Undo → 드래그 이전 위치', s7.getState().canvas.nodes[nd7.id].x, 10);
    s7.redo();
    eq('Redo → 이동 후 위치', s7.getState().canvas.nodes[nd7.id].x, 300);

    var labels = s7.historyLabels();
    check('히스토리 라벨 유지', Array.isArray(labels.past) && labels.past.length >= 1);
    check('Undo 후 새 작업 → Redo 스택 비움', (function () { s7.undo(); s7.addItem({ title: 'B' }); return s7.canRedo() === false; })());
  } catch (e) {
    check('시나리오 7 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('8', '[8] 새로고침 유지 — IndexedDB 어댑터 라운드트립(직렬화)');
  try {
    var mem8 = createMemoryAdapter();
    var s8 = createStore({ now: nowFn, adapter: mem8 });
    var note8 = s8.addItem({ title: '새로고침 테스트 메모', type: 'note', memo: '메모 내용 유지 확인' });
    var nid8 = Object.keys(s8.getState().canvas.nodes)[0];
    s8.moveNode(nid8, 999, 888, { checkpoint: true });
    var doneTarget = Object.values(s8.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0];
    s8.toggleDone(doneTarget.id);
    var q8 = s8.addQuestion({ text: '새로고침 후에도 남아 있나요?', choices: ['예', '아니요'], remindMode: 'email' });
    s8.snoozeQuestion(q8.id, '1h');
    s8.recordRawCapture('원문 보존 테스트', { summary: 'x' });
    var saved8 = JSON.parse(JSON.stringify(mem8._peek())); // 구조화 복제 시뮬레이션

    var s8b = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: createEmptyState() });
    s8b.loadState(saved8);
    var st8b = s8b.getState();
    check('복원: 항목 수 동일', Object.keys(st8b.items).length === Object.keys(s8.getState().items).length);
    check('복원: 노트·메모 유지', st8b.items[note8.id] && st8b.items[note8.id].memo === '메모 내용 유지 확인');
    check('복원: 노드 위치 유지(999,888)', st8b.canvas.nodes[nid8].x === 999 && st8b.canvas.nodes[nid8].y === 888);
    check('복원: 체크 상태 유지', st8b.items[doneTarget.id].status === 'done');
    check('복원: 질문(보류 상태·알림 방식) 유지', st8b.questions.filter(function (x) { return x.id === q8.id; })[0].status === 'snoozed' && st8b.questions.filter(function (x) { return x.id === q8.id; })[0].remindMode === 'email');
    check('복원: 원문 캡처 유지', st8b.rawCaptures.length >= 1 && st8b.rawCaptures[0].text === '원문 보존 테스트');
    check('복원: 엣지 유지', st8b.edges.length === s8.getState().edges.length && st8b.edges.length > 0);
    check('복원: 진행률 재계산 동일', JSON.stringify(getProgress(st8b, doneTarget.id)) === JSON.stringify(getProgress(s8.getState(), doneTarget.id)));
    // 새로고침 직후 질문 도래 수 동일
    eq('복원 후 도래 질문 수 동일', s8b.dueQuestions(NOW).length, s8.dueQuestions(NOW).length);
  } catch (e) {
    check('시나리오 8 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('9', '[9] 부하 테스트 프리셋 50 / 100개');
  try {
    var st50 = seedPresetState(50, nowFn);
    var st100 = seedPresetState(100, nowFn);
    eq('50개 프리셋: 정확히 50항목', Object.keys(st50.items).length, 50);
    eq('100개 프리셋: 정확히 100항목', Object.keys(st100.items).length, 100);
    var titles50a = Object.values(seedPresetState(50, nowFn).items).map(function (i) { return i.title; });
    var titles50b = Object.values(seedPresetState(50, nowFn).items).map(function (i) { return i.title; });
    eq('프리셋은 결정적(같은 50개 제목)', titles50a, titles50b);
    var parents100 = Object.values(st100.items).filter(function (i) { return getChildrenIds(st100, i.id).length > 0; });
    check('100개: 프로젝트(부모) 존재', parents100.length >= 5, 'parents=' + parents100.length);
    var progOk = parents100.every(function (p) { var pr = getProgress(st100, p.id); return pr && pr.total > 0; });
    check('100개: 모든 프로젝트 진행률 계산 가능', progOk);
    var nodes100 = Object.values(st100.canvas.nodes);
    check('100개: 캔버스 노드 24개 이하로 제한(가독성)', nodes100.length <= 24 && nodes100.length > 0, 'nodes=' + nodes100.length);
    var orphan = nodes100.filter(function (n) { return !st100.items[n.itemId]; });
    eq('100개: 캔버스 노드의 itemId 모두 존재', orphan.length, 0);
    var leafCount = Object.values(st100.items).filter(function (i) { return getChildrenIds(st100, i.id).length === 0 && i.type === 'task'; }).length;
    check('100개: 말단 작업 다수', leafCount >= 50, 'leaf=' + leafCount);
  } catch (e) {
    check('시나리오 9 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('10', '[10] 프로젝트 확인 클릭 수(데이터 관점)');
  try {
    var s10 = freshSeed();
    var st10 = s10.getState();
    var proj = Object.values(st10.items).filter(function (i) { return i.title === 'PPLAN 출시 준비'; })[0];
    var kids = getChildrenIds(st10, proj.id);
    check('프로젝트 → 하위 작업이 데이터에 직접 연결(하위 2개)', kids.length === 2, 'kids=' + kids.length);
    var pr10 = getProgress(st10, proj.id);
    check('프로젝트 진행률(1/2=50%) 즉시 계산', pr10.done === 1 && pr10.total === 2 && pr10.pct === 50, JSON.stringify(pr10));
    check('하위 작업 제목/완료 여부 직접 조회 가능', kids.every(function (k) { return !!st10.items[k].title; }));
  } catch (e) {
    check('시나리오 10 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('11', '[11] 기본 시드에서 대표 자연어 5문장 연속 흐름 (중복 확인 없이)');
  try {
    var s11 = freshSeed();
    var r1 = applyParsedInput(s11, '아 맞다 담주에 홈택스 확인해야 하고 쌀 떨어짐. 온누리맵 지도 오류는 급한 거 아니야.', NOW);
    check('기본 시드에서 예시 1 → 확인 모달 없이 3건 저장(시드와 제목 충돌 없음)', r1.actions.filter(function (a) { return a.type === 'add' && a.ok; }).length === 3 && r1.pendingConfirm.length === 0, JSON.stringify(r1.pendingConfirm.map(function (p) { return p.intent && p.intent.title; })));
    var r2 = applyParsedInput(s11, '쌀 샀어', NOW);
    var rice11 = Object.values(s11.getState().items).filter(function (i) { return i.title === '쌀 사기'; })[0];
    check('연속 2: “쌀 샀어” → 방금 만든 쌀 사기 완료', r2.actions[0].ok === true && !!rice11 && rice11.status === 'done');
    var r3 = applyParsedInput(s11, '지도 오류 내일로 미뤄줘', NOW);
    var map11 = Object.values(s11.getState().items).filter(function (i) { return i.title === '온누리맵 지도 오류'; })[0];
    check('연속 3: “지도 오류 내일로 미뤄줘” → 온누리맵 지도 오류 scheduledAt=2026-12-25', r3.actions[0].ok === true && !!map11 && map11.scheduledAt === '2026-12-25');
    var r4 = applyParsedInput(s11, '이번 주에 뭐 해야 하지?', NOW);
    var wk11 = filterItemsByRange(s11.getState(), r4.filter.range);
    check('연속 4: 이번 주 필터에 온누리맵 지도 오류 포함', r4.filter && wk11.some(function (i) { return i.title === '온누리맵 지도 오류'; }));
    var r5 = applyParsedInput(s11, '아까 적은 디자인 아이디어 보여줘', NOW);
    var notes11 = s11.search(r5.noteSearch.terms).notes;
    check('연속 5: 메모 검색 의도 인식(미니멀 시드에는 메모 없음)', r5.noteSearch.terms === '디자인 아이디어' && notes11.length === 0, JSON.stringify(notes11.map(function (n) { return n.title; })));
    var cnt11 = Object.keys(s11.getState().items).length;
    check('연속 흐름 후에도 항목 수 = 시드 + 3 (중복 생성 없음)', cnt11 === Object.keys(seedInitialState(nowFn).items).length + 3, 'items=' + cnt11);
    var note11 = s11.addItem({ title: '디자인 아이디어 — 캔버스는 여백을 넓게', type: 'note', category: 'idea', memo: '디자인 아이디어 메모' });
    check('연속 5b: 메모를 추가하면 메모 검색으로 찾음', s11.search('디자인 아이디어').notes.some(function (n) { return n.id === note11.id; }));
  } catch (e) {
    check('시나리오 11 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('12', '[12] P0 요약 대시보드 — getSummaryCounts 카운트 · filterItemsBySummary 필터');
  try {
    var s12 = freshSeed();
    var today12 = toDateStr(NOW);
    eq('기준일 = 2026-12-24', today12, '2026-12-24');
    var c12 = getSummaryCounts(s12.getState(), today12);
    eq('시드: 오늘 3 (단일 마감일 오늘 task 1 + 일정 2)', c12.today, 3);
    eq('시드: 마감 임박(오늘~3일 내) 2 (운동 30분 오늘 + 프로토타입 버그 수정 D-2)', c12.dueSoon, 2);
    eq('시드: 진행 프로젝트 1', c12.projects, 1);
    eq('시드: 미완료/보류(말단 todo/optional) 2', c12.pending, 2);
    eq('시드: 질문(open/snoozed) 2', c12.questions, 2);
    eq('시드: 보류·질문 = 선택 task 0 + 질문 2 = 2', c12.holdQuestions, 2);

    ['today', 'dueSoon', 'projects', 'pending'].forEach(function (kind) {
      eq('필터 결과 길이 = 카운트 (' + kind + ')', filterItemsBySummary(s12.getState(), kind, today12).length, c12[kind]);
    });
    var rowsToday12 = filterItemsBySummary(s12.getState(), 'today', today12);
    check(
      '오늘 필터에 운동 30분·오전 팀 회의 포함',
      rowsToday12.some(function (i) { return i.title === '운동 30분'; }) && rowsToday12.some(function (i) { return i.title === '오전 팀 회의'; })
    );
    var rowsSoon12 = filterItemsBySummary(s12.getState(), 'dueSoon', today12);
    check('마감 임박 필터 = 운동 30분(오늘) + 프로토타입 버그 수정(D-2) 2건', rowsSoon12.length === 2 && rowsSoon12.some(function (i) { return i.title === '프로토타입 버그 수정'; }) && rowsSoon12.some(function (i) { return i.title === '운동 30분'; }));
    check('진행 프로젝트 필터는 하위가 있는 task 만', filterItemsBySummary(s12.getState(), 'projects', today12).every(function (i) { return getChildrenIds(s12.getState(), i.id).length > 0; }));
    check('미완료/보류 필터는 프로젝트(상위) 제외', filterItemsBySummary(s12.getState(), 'pending', today12).every(function (i) { return getChildrenIds(s12.getState(), i.id).length === 0; }));
    eq('알 수 없는 요약 종류는 빈 배열', filterItemsBySummary(s12.getState(), 'nope', today12).length, 0);

    // 속성 변경 → 요약 카운트 즉시 반영 (단일 itemId 상태에서 파생)
    var exercise12 = Object.values(s12.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0];
    s12.updateItemProperties(exercise12.id, { scheduledAt: null, dueAt: '2026-12-25' }, { label: '날짜 변경' });
    eq('마감일을 내일로 옮김 → 오늘 3→2', getSummaryCounts(s12.getState(), today12).today, 2);
    eq('마감 임박 2 유지 (내일 마감 + D-2)', getSummaryCounts(s12.getState(), today12).dueSoon, 2);
    s12.updateItemProperties(exercise12.id, { status: 'optional' }, { label: '상태 변경' });
    eq('선택(optional) 은 마감 임박(todo 한정)에서 빠짐 → 1', getSummaryCounts(s12.getState(), today12).dueSoon, 1);
    eq('미완료/보류는 optional 포함이므로 2 유지', getSummaryCounts(s12.getState(), today12).pending, 2);
    eq('보류·질문 = 선택 task 1 + 질문 2 = 3', getSummaryCounts(s12.getState(), today12).holdQuestions, 3);
    s12.updateItemProperties(exercise12.id, { status: 'archived' }, { label: '상태 변경' });
    eq('보관(archived) 제외 → pending 1', getSummaryCounts(s12.getState(), today12).pending, 1);
    eq('보관 후 보류·질문 2 (선택 task 0 + 질문 2)', getSummaryCounts(s12.getState(), today12).holdQuestions, 2);
    s12.updateItemProperties(exercise12.id, { status: 'cancelled' }, { label: '상태 변경' });
    eq('취소(cancelled) 제외 → pending 1 유지', getSummaryCounts(s12.getState(), today12).pending, 1);
    check('취소 상태는 오늘 필터에서도 제외', filterItemsBySummary(s12.getState(), 'today', today12).every(function (i) { return i.id !== exercise12.id; }));

    var q12 = s12.getState().questions[0];
    s12.answerQuestion(q12.id, '오늘');
    eq('질문 답변 → questions 2→1', getSummaryCounts(s12.getState(), today12).questions, 1);
    eq('holdQuestions 도 1 감소 → 1', getSummaryCounts(s12.getState(), today12).holdQuestions, 1);

    var c12e = getSummaryCounts(freshEmpty().getState(), today12);
    eq('빈 상태 카운트 모두 0', JSON.stringify(c12e), JSON.stringify({ today: 0, overdue: 0, dueSoon: 0, projects: 0, pending: 0, questions: 0, holdQuestions: 0 }));
  } catch (e) {
    check('시나리오 12 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('13', '[13] P0 인라인 편집 — updateItemProperties · 진행률 제외 규칙 · Undo/Redo · 저장');
  try {
    var mem13 = createMemoryAdapter();
    var s13 = createStore({ now: nowFn, adapter: mem13 });
    var st13 = s13.getState();
    var tofu13 = Object.values(st13.items).filter(function (i) { return i.title === '프로토타입 버그 수정'; })[0];
    var tofuNode13 = Object.values(st13.canvas.nodes).filter(function (n) { return n.itemId === tofu13.id; })[0];
    check('프로토타입 버그 수정은 캔버스 노드와 같은 itemId 로 연결', !!tofuNode13 && tofuNode13.itemId === tofu13.id);
    var itemCount13 = Object.keys(st13.items).length;

    // 카테고리 변경 → 같은 itemId 를 참조하는 캔버스 노드도 같은 데이터를 본다
    var r13a = s13.updateItemProperties(tofu13.id, { category: 'health' }, { label: '카테고리 변경' });
    check('카테고리 변경 ok', r13a.ok && r13a.changed === true);
    eq('항목 카테고리 = health', s13.getState().items[tofu13.id].category, 'health');
    check('항목 수 불변(복제 없음) · 캔버스 노드 itemId 동일', Object.keys(s13.getState().items).length === itemCount13 && s13.getState().canvas.nodes[tofuNode13.id].itemId === tofu13.id);
    check('캔버스 렌더가 읽는 상태 = 변경된 카테고리', s13.getState().items[s13.getState().canvas.nodes[tofuNode13.id].itemId].category === 'health');

    // 예정일·마감일·중요 한 번에
    var r13b = s13.updateItemProperties(tofu13.id, { scheduledAt: '2026-12-25', dueAt: '2026-12-27', important: false }, { label: '속성 편집' });
    var t13 = s13.getState().items[tofu13.id];
    check('예정일·마감일·중요 반영', r13b.ok && t13.scheduledAt === '2026-12-25' && t13.dueAt === '2026-12-27' && t13.important === false);
    check('updatedAt 갱신', typeof t13.updatedAt === 'string' && t13.updatedAt.length > 0);

    // 검증 실패는 상태를 바꾸지 않는다
    var r13bad = s13.updateItemProperties(tofu13.id, { scheduledAt: '2026-13-40' });
    check('잘못된 날짜 거부(상태 불변)', !r13bad.ok && s13.getState().items[tofu13.id].scheduledAt === '2026-12-25');
    var r13bad2 = s13.updateItemProperties(tofu13.id, { category: 'nope' });
    check('알 수 없는 카테고리 거부', !r13bad2.ok && s13.getState().items[tofu13.id].category === 'health');
    var r13bad3 = s13.updateItemProperties(tofu13.id, { status: 'nope' });
    check('알 수 없는 상태 거부', !r13bad3.ok && s13.getState().items[tofu13.id].status === 'todo');
    var r13missing = s13.updateItemProperties('itm_missing', { category: 'work' });
    check('없는 항목은 거부', !r13missing.ok);
    var historyLen13 = s13.historyLabels().past.length;
    var r13same = s13.updateItemProperties(tofu13.id, { category: 'health' });
    check('같은 값은 변경 없음(히스토리 미추가)', r13same.ok && r13same.changed === false && s13.historyLabels().past.length === historyLen13);
    s13.updateItemProperties(tofu13.id, { dueAt: null }, { label: '마감일 변경' });
    check('마감일 지우기(null) 가능', s13.getState().items[tofu13.id].dueAt === null);
    s13.updateItemProperties(tofu13.id, { dueAt: '2026-12-27' }, { label: '마감일 변경' });

    // Undo / Redo (인라인 편집 1회 = Undo 1단계)
    var s13u = freshEmpty();
    var u13 = s13u.addItem({ title: 'U13', category: 'life' });
    s13u.updateItemProperties(u13.id, { category: 'work' }, { label: '카테고리 변경' });
    s13u.updateItemProperties(u13.id, { dueAt: '2026-12-30' }, { label: '마감일 변경' });
    check('히스토리 라벨에 편집 라벨 기록', s13u.historyLabels().past.indexOf('카테고리 변경') !== -1 && s13u.historyLabels().past.indexOf('마감일 변경') !== -1);
    s13u.undo();
    check('Undo 1회 → 마감일만 되돌림, 카테고리는 유지', s13u.getState().items[u13.id].dueAt === null && s13u.getState().items[u13.id].category === 'work');
    s13u.redo();
    eq('Redo → 마감일 재적용', s13u.getState().items[u13.id].dueAt, '2026-12-30');
    s13u.undo();
    s13u.undo();
    eq('Undo 2회 더 → 카테고리 life 로 복원', s13u.getState().items[u13.id].category, 'life');
    s13u.redo();
    eq('Redo → 카테고리 work 재적용', s13u.getState().items[u13.id].category, 'work');

    // 진행률 제외 규칙 (optional/archived/cancelled) + 상위 완료 연동
    var P13 = s13.addItem({ title: 'P13' });
    var c13a = s13.addSubtask(P13.id, 'c13a');
    var c13b = s13.addSubtask(P13.id, 'c13b');
    eq('초기 진행률 분모 2', getProgress(s13.getState(), P13.id).total, 2);
    s13.updateItemProperties(c13a.item.id, { status: 'done' }, { label: '상태 변경' });
    eq('c13a 완료 → 1/2', getProgress(s13.getState(), P13.id).done, 1);
    s13.updateItemProperties(c13a.item.id, { status: 'optional' }, { label: '상태 변경' });
    var pr13a = getProgress(s13.getState(), P13.id);
    check('선택(optional) 제외 → total 1 · done 0', pr13a.total === 1 && pr13a.done === 0 && pr13a.leafIds.indexOf(c13b.item.id) !== -1);
    s13.updateItemProperties(c13b.item.id, { status: 'archived' }, { label: '상태 변경' });
    var pr13b = getProgress(s13.getState(), P13.id);
    check('모든 leaf 제외(optional/archived) → 집계 제외(pct=null)', pr13b.total === 0 && pr13b.pct === null && pr13b.allExcluded === true);
    s13.updateItemProperties(c13b.item.id, { status: 'cancelled' }, { label: '상태 변경' });
    eq('취소(cancelled) 도 분모 제외', getProgress(s13.getState(), P13.id).total, 0);
    s13.updateItemProperties(c13a.item.id, { status: 'todo' }, { label: '상태 변경' });
    s13.updateItemProperties(c13b.item.id, { status: 'todo' }, { label: '상태 변경' });
    eq('예정(todo) 로 되돌리면 다시 0/2', getProgress(s13.getState(), P13.id).total, 2);
    s13.updateItemProperties(c13b.item.id, { status: 'optional' }, { label: '상태 변경' });
    var rDone13 = s13.updateItemProperties(P13.id, { status: 'done' }, { label: '상태 변경' });
    check(
      '상위 상태 done → 상위·말단(c13a) 완료, 선택(c13b)은 유지',
      rDone13.ok && s13.getState().items[P13.id].status === 'done' && s13.getState().items[c13a.item.id].status === 'done' && s13.getState().items[c13b.item.id].status === 'optional'
    );
    eq('진행률 1/1 = 100%', getProgress(s13.getState(), P13.id).pct, 100);
    s13.updateItemProperties(c13a.item.id, { status: 'todo' }, { label: '상태 변경' });
    eq('완료였던 말단을 todo 로 → 진행률 0%', getProgress(s13.getState(), P13.id).pct, 0);
    eq('선택(c13b) 제외 · todo(c13a) 만 남이 말단 1개', getProgress(s13.getState(), P13.id).total, 1);

    // IndexedDB(메모리 어댑터) 저장 라운드트립에 속성 변경 포함
    var saved13 = JSON.parse(JSON.stringify(mem13._peek()));
    check('저장본에 카테고리·예정일·마감일·중요 반영', !!saved13 && !!saved13.items[tofu13.id] && saved13.items[tofu13.id].category === 'health' && saved13.items[tofu13.id].scheduledAt === '2026-12-25' && saved13.items[tofu13.id].dueAt === '2026-12-27' && saved13.items[tofu13.id].important === false);
    check('저장본에 상태 변경 반영', saved13.items[P13.id].status === 'done' && saved13.items[c13a.item.id].status === 'todo' && saved13.items[c13b.item.id].status === 'optional');
    var s13b = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: createEmptyState() });
    s13b.loadState(saved13);
    check('복원 후에도 인라인 편집 값 유지', s13b.getState().items[tofu13.id].category === 'health' && s13b.getState().items[tofu13.id].dueAt === '2026-12-27' && getProgress(s13b.getState(), P13.id).total === 1 && getProgress(s13b.getState(), P13.id).done === 0);
  } catch (e) {
    check('시나리오 13 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('14', '[14] P1 인라인 편집 확장 — 제목(title)·메모(note) 검증·trim·Undo·저장');
  try {
    var mem14 = createMemoryAdapter();
    var s14 = createStore({ now: nowFn, adapter: mem14 });
    var tofu14 = Object.values(s14.getState().items).filter(function (i) { return i.title === '프로토타입 버그 수정'; })[0];
    var r14a = s14.updateItemProperties(tofu14.id, { title: '  프로토타입 버그 수정 (수정)  ' }, { label: '제목 변경' });
    check('제목 변경 ok + trim', r14a.ok && r14a.changed === true && s14.getState().items[tofu14.id].title === '프로토타입 버그 수정 (수정)');
    var hist14 = s14.historyLabels().past.length;
    var r14blank = s14.updateItemProperties(tofu14.id, { title: '   ' });
    check('공백만 있는 제목 거부(상태 불변)', !r14blank.ok && s14.getState().items[tofu14.id].title === '프로토타입 버그 수정 (수정)' && s14.historyLabels().past.length === hist14);
    var r14num = s14.updateItemProperties(tofu14.id, { title: 123 });
    check('문자열이 아닌 제목 거부', !r14num.ok);
    var r14same = s14.updateItemProperties(tofu14.id, { title: '프로토타입 버그 수정 (수정)' });
    check('같은 제목은 changed=false (히스토리 미추가)', r14same.ok && r14same.changed === false && s14.historyLabels().past.length === hist14);

    var r14note = s14.updateItemProperties(tofu14.id, { note: '연두부로 사기\n2개' }, { label: '메모 변경' });
    check('메모(note) 저장 → 기존 memo 필드에 반영', r14note.ok && r14note.changed === true && s14.getState().items[tofu14.id].memo === '연두부로 사기\n2개');
    var r14memoAlias = s14.updateItemProperties(tofu14.id, { memo: 'memo 키도 허용' }, { label: '메모 변경' });
    check('memo 키 별칭도 같은 필드에 저장', r14memoAlias.ok && s14.getState().items[tofu14.id].memo === 'memo 키도 허용');
    var r14badNote = s14.updateItemProperties(tofu14.id, { note: 42 });
    check('문자열이 아닌 메모 거부', !r14badNote.ok && s14.getState().items[tofu14.id].memo === 'memo 키도 허용');
    var r14empty = s14.updateItemProperties(tofu14.id, { note: '' }, { label: '메모 변경' });
    check('빈 메모 허용(지우기)', r14empty.ok && s14.getState().items[tofu14.id].memo === '');
    var saved14 = JSON.parse(JSON.stringify(mem14._peek()));
    check('저장본에 제목·메모 반영', saved14.items[tofu14.id].title === '프로토타입 버그 수정 (수정)' && saved14.items[tofu14.id].memo === '');

    // Undo 1단계 = 제목·메모 변경 1회씩
    var s14u = freshEmpty();
    var u14 = s14u.addItem({ title: 'U14', memo: '원래 메모' });
    s14u.updateItemProperties(u14.id, { title: '바뀐 제목' }, { label: '제목 변경' });
    s14u.updateItemProperties(u14.id, { note: '바뀐 메모' }, { label: '메모 변경' });
    s14u.undo();
    check('Undo 1회 → 메모만 되돌림', s14u.getState().items[u14.id].memo === '원래 메모' && s14u.getState().items[u14.id].title === '바뀐 제목');
    s14u.undo();
    check('Undo 2회 → 제목 복원', s14u.getState().items[u14.id].title === 'U14');
    s14u.redo();
    check('Redo → 제목 재적용', s14u.getState().items[u14.id].title === '바뀐 제목');
    check('검색이 바뀐 제목/메모를 찾음', s14u.search('바뀐 제목').items.length === 1 && s14u.search('원래 메모').items.length === 1);
  } catch (e) {
    check('시나리오 14 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('15', '[15] P1 지난 마감(overdue) 요약 — getSummaryCounts · filterItemsBySummary');
  try {
    var s15 = freshSeed();
    var today15 = toDateStr(NOW);
    var c15a = getSummaryCounts(s15.getState(), today15);
    eq('시드: 지난 마감 0', c15a.overdue, 0);
    eq('시드: 마감 임박(오늘~3일 내) 2 유지', c15a.dueSoon, 2);
    var ex15 = Object.values(s15.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0];
    s15.updateItemProperties(ex15.id, { scheduledAt: null, dueAt: '2026-12-22' }, { label: '마감일 변경' });
    var c15b = getSummaryCounts(s15.getState(), today15);
    eq('지난 마감(2일 지남) → overdue 1', c15b.overdue, 1);
    eq('지난 마감으로 옮긴 항목은 dueSoon 에서 빠짐(1 유지: 프로토타입 버그 수정)', c15b.dueSoon, 1);
    var rows15 = filterItemsBySummary(s15.getState(), 'overdue', today15);
    check('overdue 필터 = 지난 마감 항목만', rows15.length === 1 && rows15[0].id === ex15.id);
    eq('overdue 필터 길이 = 카운트', rows15.length, c15b.overdue);
    s15.updateItemProperties(ex15.id, { dueAt: today15 }, { label: '마감일 변경' });
    check('오늘 마감은 지난 마감이 아님', getSummaryCounts(s15.getState(), today15).overdue === 0);
    s15.updateItemProperties(ex15.id, { dueAt: '2026-12-20' }, { label: '마감일 변경' });
    s15.updateItemProperties(ex15.id, { status: 'optional' }, { label: '상태 변경' });
    check('선택(optional) 은 지난 마감에서 제외', getSummaryCounts(s15.getState(), today15).overdue === 0 && filterItemsBySummary(s15.getState(), 'overdue', today15).length === 0);
    s15.updateItemProperties(ex15.id, { status: 'todo' }, { label: '상태 변경' });
    s15.updateItemProperties(ex15.id, { status: 'archived' }, { label: '상태 변경' });
    check('보관(archived) 은 지난 마감에서 제외', getSummaryCounts(s15.getState(), today15).overdue === 0);
    s15.updateItemProperties(ex15.id, { status: 'todo' }, { label: '상태 변경' });
    s15.updateItemProperties(ex15.id, { status: 'done' }, { label: '상태 변경' });
    check('완료(done) 는 지난 마감에서 제외', getSummaryCounts(s15.getState(), today15).overdue === 0);
    var c15e = getSummaryCounts(freshEmpty().getState(), today15);
    eq('빈 상태 key 셋(overdue 포함)', Object.keys(c15e).sort().join(','), ['dueSoon', 'holdQuestions', 'overdue', 'pending', 'projects', 'questions', 'today'].join(','));
  } catch (e) {
    check('시나리오 15 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('16', '[16] P1 JSON 내보내기/가져오기 — 스키마·버전 검증 · Undo 1단계 · 저장');
  try {
    var s16 = freshSeed();
    var st16 = s16.getState();
    var json16 = exportStateToJson(st16, { now: Date.parse('2026-12-25T01:00:00Z') });
    var obj16 = JSON.parse(json16);
    check(
      '내보내기 JSON: app/version/필수 필드',
      obj16.app === 'pplan' && obj16.version === 3 && !!obj16.items && Array.isArray(obj16.edges) && Array.isArray(obj16.questions) && !!obj16.settings && !!obj16.canvas
    );
    check('내보내기: 현재 항목 수 일치', Object.keys(obj16.items).length === Object.keys(st16.items).length);
    var parsed16 = parseImportedJson(json16);
    check('유효한 백업 → 검증 통과', parsed16.ok && Object.keys(parsed16.state.items).length === Object.keys(st16.items).length);

    check('JSON 문법 오류 거부', parseImportedJson('{oops').ok === false);
    check('버전 불일치 거부', validateImportedState(Object.assign({}, obj16, { version: 2 })).ok === false);
    check('app 불일치 거부', validateImportedState(Object.assign({}, obj16, { app: 'other' })).ok === false);
    check('items 누락 거부', validateImportedState(Object.assign({}, obj16, { items: undefined })).ok === false);
    check('items 배열 거부', validateImportedState(Object.assign({}, obj16, { items: [] })).ok === false);
    check('edges 누락 거부', validateImportedState(Object.assign({}, obj16, { edges: undefined })).ok === false);
    check('questions 누락 거부', validateImportedState(Object.assign({}, obj16, { questions: undefined })).ok === false);
    var badItem16 = JSON.parse(json16);
    badItem16.items[Object.keys(badItem16.items)[0]].status = 'nope';
    check('알 수 없는 상태 항목 거부', validateImportedState(badItem16).ok === false);
    var badEdge16 = JSON.parse(json16);
    badEdge16.edges.push({ id: 'e_bad', from: 'missing_a', to: 'missing_b', type: 'related' });
    check('없는 항목을 참조하는 연결 거부', validateImportedState(badEdge16).ok === false);
    var badTitle16 = JSON.parse(json16);
    badTitle16.items[Object.keys(badTitle16.items)[0]].title = '   ';
    check('빈 제목 항목 거부', validateImportedState(badTitle16).ok === false);

    var mem16 = createMemoryAdapter();
    var s16b = createStore({ now: nowFn, adapter: mem16, initial: createEmptyState() });
    var before16 = s16b.addItem({ title: '가져오기 전 항목' });
    s16b.addItem({ title: '가져오기 전 둘' });
    var countsBefore = Object.keys(s16b.getState().items).length;
    var labelsBefore = s16b.historyLabels().past.length;
    s16b.importState(parsed16.state, { label: 'JSON 가져오기' });
    check('가져오기 적용: 항목 수 = 백업 항목 수', Object.keys(s16b.getState().items).length === Object.keys(obj16.items).length && !s16b.getState().items[before16.id]);
    check('가져오기 1회 = Undo 1단계(라벨 기록)', s16b.historyLabels().past.length === labelsBefore + 1 && s16b.historyLabels().past[s16b.historyLabels().past.length - 1] === 'JSON 가져오기');
    var saved16 = JSON.parse(JSON.stringify(mem16._peek()));
    check('가져오기 직후 IndexedDB(메모리 어댑터) 저장됨', !!saved16 && Object.keys(saved16.items).length === Object.keys(obj16.items).length);
    check('가져온 캔버스 포함', !!s16b.getState().canvas && !!s16b.getState().canvas.nodes && Object.keys(s16b.getState().canvas.nodes).length === Object.keys(obj16.canvas.nodes).length);
    s16b.undo();
    check('Undo → 가져오기 직전 상태로 복원', Object.keys(s16b.getState().items).length === countsBefore && !!s16b.getState().items[before16.id]);
    s16b.redo();
    check('Redo → 백업 상태 재적용', Object.keys(s16b.getState().items).length === Object.keys(obj16.items).length);

    var s16c = freshEmpty();
    var it16 = s16c.addItem({ title: '라운드트립', memo: '메모', dueAt: '2026-12-30' });
    s16c.updateItemProperties(it16.id, { title: '라운드트립 수정', note: '수정 메모', category: 'study', important: true });
    var parsed16c = parseImportedJson(exportStateToJson(s16c.getState()));
    check(
      '편집 내용 포함 라운드트립',
      parsed16c.ok && parsed16c.state.items[it16.id].title === '라운드트립 수정' && parsed16c.state.items[it16.id].memo === '수정 메모' && parsed16c.state.items[it16.id].category === 'study' && parsed16c.state.items[it16.id].important === true
    );
  } catch (e) {
    check('시나리오 16 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('17', '[17] P1 PC↔모바일 실시간 동기화 — 코드·직렬화·에코 방지·충돌·비활성 no-op');
  try {
    check('유효한 동기화 코드', isValidSyncCode('AbCd2345xy') && isValidSyncCode('a'.repeat(8)) && isValidSyncCode('a'.repeat(64)));
    check('잘못된 동기화 코드 거부', !isValidSyncCode('short') && !isValidSyncCode('has space 1234') && !isValidSyncCode('a'.repeat(65)) && !isValidSyncCode(''));
    eq('extractSyncCode: 순수 코드', extractSyncCode('  AbCd2345xy  '), 'AbCd2345xy');
    eq('extractSyncCode: 링크 #sync=', extractSyncCode('https://nyunyu004.github.io/life-os-v3/#sync=AbCd2345xy'), 'AbCd2345xy');
    eq('extractSyncCode: 링크 ?sync=', extractSyncCode('https://example.com/?sync=AbCd2345xy&x=1'), 'AbCd2345xy');
    eq('extractSyncCode: #key= 별칭', extractSyncCode('https://example.com/#key=AbCd2345xy'), 'AbCd2345xy');
    eq('extractSyncCode: 잘못된 값은 빈 문자열', extractSyncCode('https://example.com/#sync=bad code'), '');
    eq('parseSyncHash: 해시에서 추출', parseSyncHash('#sync=ZyXw9876ab'), 'ZyXw9876ab');
    var g17a = generateSyncCode();
    var g17b = generateSyncCode();
    check('generateSyncCode: 16자 + 허용 문자 + 매번 다름', isValidSyncCode(g17a) && g17a.length === 16 && isValidSyncCode(g17b) && g17a !== g17b);
    eq('buildSyncLink', buildSyncLink('AbCd2345xy', 'https://x.test/app/?a=1#old'), 'https://x.test/app/?a=1#sync=AbCd2345xy');
    eq('buildSyncLink: 잘못된 코드는 빈 문자열', buildSyncLink('bad', 'https://x.test/'), '');
    eq('docIdForCode / workspaceForCode 접두사 분리', docIdForCode('AbCd2345xy') + '|' + workspaceForCode('AbCd2345xy'), 'pplan_doc:AbCd2345xy|pplan:AbCd2345xy');

    var s17 = freshSeed();
    s17.updateItemProperties(Object.values(s17.getState().items)[0].id, { title: '동기화 테스트 제목' }, { label: '제목 변경' });
    var payload17 = buildSyncPayload(s17.getState(), { clientId: 'C1', rev: 1798160000000, updatedAt: '2026-12-25T01:00:00.000Z' });
    check('페이로드 메타(app/schema/version/clientId/rev)', payload17.app === 'pplan' && payload17.schema === 1 && payload17.version === 3 && payload17.clientId === 'C1' && payload17.rev === 1798160000000);
    var round17 = parseSyncPayload(JSON.stringify(payload17));
    check(
      '직렬화→역직렬화 라운드트립(항목 내용 유지)',
      round17.ok && Object.keys(round17.payload.state.items).length === Object.keys(s17.getState().items).length && JSON.stringify(round17.payload.state.items) === JSON.stringify(s17.getState().items)
    );
    check('페이로드 버전 불일치 거부', parseSyncPayload(JSON.stringify(Object.assign({}, payload17, { version: 2 }))).ok === false);
    check('페이로드 app 불일치 거부', parseSyncPayload(JSON.stringify(Object.assign({}, payload17, { app: 'x' }))).ok === false);
    check('페이로드 JSON 오류 거부', parseSyncPayload('{oops').ok === false);

    var row17 = buildDocRow('AbCd2345xy', payload17, 1798160000000);
    check(
      '행 매핑: 기존 memos 테이블 컬럼 + 격리 접두사',
      row17.id === 'pplan_doc:AbCd2345xy' && row17.workspace_id === 'pplan:AbCd2345xy' && typeof row17.text === 'string' && row17.pinned === false && row17.date_label === 'pplan-doc' && row17.updated_at === 1798160000000
    );
    check('행 → 페이로드 복원', rowToSyncPayload(row17).ok && rowToSyncPayload(row17).payload.clientId === 'C1');
    check('빈 행은 거부', rowToSyncPayload(null).ok === false);

    eq('내가 보낸 페이로드(같은 clientId) 무시(에코 방지)', decideRemote(payload17, { clientId: 'C1', lastRev: 0 }).action + ':' + decideRemote(payload17, { clientId: 'C1', lastRev: 0 }).reason, 'ignore:echo');
    eq('이미 반영한 rev 이하 무시', decideRemote(Object.assign({}, payload17, { clientId: 'C2', rev: 1798160000000 }), { clientId: 'C1', lastRev: 1798160000000 }).reason, 'stale');
    eq('다른 기기의 새 rev 적용', decideRemote(Object.assign({}, payload17, { clientId: 'C2', rev: 1798160000001 }), { clientId: 'C1', lastRev: 1798160000000 }).action, 'apply');

    eq('원격 없음 → 내 상태 업로드', resolveInitialJoin({ localUpdatedAtMs: 0, remote: null }), 'push');
    eq('로컬이 더 최근 → 업로드', resolveInitialJoin({ localUpdatedAtMs: 2000, remote: { rev: 1000 } }), 'push');
    eq('원격이 더 최근 → 원격 적용', resolveInitialJoin({ localUpdatedAtMs: 1000, remote: { rev: 2000 } }), 'apply');
    eq('같은 시각 → 원격 적용', resolveInitialJoin({ localUpdatedAtMs: 1000, remote: { rev: 1000 } }), 'apply');
    eq('nextRev: 단조 증가', nextRev(1000, 1000), 1001);
    eq('nextRev: 현재 시각이 더 크면 현재 시각', nextRev(5000, 1000), 5000);

    var s17b = freshSeed();
    s17b.setSetting('mobilePreview', true);
    s17b.setSetting('leftWidthPct', 31);
    var hist17 = s17b.historyLabels().past.length;
    s17b.applyRemoteState(round17.payload.state, { rev: round17.payload.rev });
    var st17b = s17b.getState();
    check('원격 상태의 항목이 반영됨', Object.values(st17b.items).some(function (i) { return i.title === '동기화 테스트 제목'; }));
    check('원격 항목 수 = 페이로드 항목 수', Object.keys(st17b.items).length === Object.keys(round17.payload.state.items).length);
    check('기기별 UI 설정(mobilePreview/leftWidthPct)은 로컬 유지', st17b.settings.mobilePreview === true && st17b.settings.leftWidthPct === 31);
    check('원격 적용은 히스토리를 쌓지 않음', s17b.historyLabels().past.length === hist17);

    var calls17 = 0;
    var guardBackend17 = {
      pull: function () { calls17++; return Promise.resolve(null); },
      push: function () { calls17++; return Promise.resolve(true); },
      subscribe: function () { calls17++; return null; },
    };
    var ctrl17 = createSyncController({ store: s17b, backend: guardBackend17, clientId: 'C9', pollMs: 0 });
    check('동기화 비활성: 상태 off', ctrl17.getStatus().status === 'off' && ctrl17.isActive() === false);
    var badAct17 = ctrl17.activate('bad');
    check('잘못된 코드 활성화 거부', badAct17.ok === false && ctrl17.getStatus().status === 'off');
    check('비활성 상태에서 백엔드 호출 없음', calls17 === 0);
    s17b.addItem({ title: '오프라인 편집' });
    check('비활성 상태에서 로컬 편집은 그대로 동작 + 네트워크 없음', calls17 === 0 && Object.values(s17b.getState().items).some(function (i) { return i.title === '오프라인 편집'; }));
    ctrl17.unsubscribeStore();
  } catch (e) {
    check('시나리오 17 예외 없음', false, e && e.stack ? e.stack : e);
  }

  section('18', '[18] 로컬 AI 질문 생성 — 감지·우선순위·상한·중복 방지·답변 반영');
  try {
    var s18 = freshEmpty();
    var overdue18 = s18.addItem({ title: '지난 마감 작업', dueAt: '2026-12-20', updatedAt: '2026-12-20T00:00:00.000Z' });
    var dueSoon18 = s18.addItem({ title: '가까운 마감 작업', dueAt: '2026-12-26' });
    var important18 = s18.addItem({ title: '날짜 없는 중요 작업', important: true });
    var project18 = s18.addItem({ title: '멈춘 프로젝트', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' });
    var child18 = s18.addSubtask(project18.id, '다음 단계', { createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' }).item;
    var stale18 = s18.addItem({ title: '오래된 미정 작업', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-20T00:00:00.000Z' });
    var candidates18 = generateLocalQuestionCandidates(s18.getState(), NOW);
    eq('후보 4종 감지 (날짜 있는 가까운 마감은 제외)', candidates18.length, 4);
    eq('지난 마감이 최우선', candidates18[0].linkedItemId, overdue18.id);
    check('날짜 없는 중요·멈춘 프로젝트·오래된 미정 감지',
      [important18.id, project18.id, stale18.id].every(function (id) {
        return candidates18.some(function (q) { return q.linkedItemId === id; });
      }));
    check('날짜가 있는 가까운 마감·일반 준비물 질문은 생성하지 않음', !candidates18.some(function (q) { return q.linkedItemId === dueSoon18.id; }) && candidates18.every(function (q) { return !/준비물|챙길|보험증/.test(q.text); }));
    var created18 = s18.generateLocalQuestions();
    eq('대기 질문은 최대 3개까지 생성', created18.length, 3);
    eq('상한 도달 시 추가 생성 없음', s18.generateLocalQuestions().length, 0);
    check('생성 질문에 로컬 AI 출처·이유·중복 키 저장',
      created18.every(function (q) { return q.source === 'local-ai' && !!q.reason && !!q.dedupeKey; }));
    eq('도래 질문은 우선순위순', s18.dueQuestions(NOW)[0].linkedItemId, overdue18.id);
    var overdueQ18 = created18.filter(function (q) { return q.linkedItemId === overdue18.id; })[0];
    s18.answerQuestion(overdueQ18.id, '내일로 마감 미루기');
    eq('답변 선택이 마감일·예정일에 반영', s18.getState().items[overdue18.id].dueAt + '/' + s18.getState().items[overdue18.id].scheduledAt, '2026-12-25/2026-12-25');
    var next18 = s18.generateLocalQuestions();
    eq('답변 후 빈자리만큼 다음 질문 생성', next18.length, 1);
    var dismissQ18 = s18.getState().questions.filter(function (q) { return q.source === 'local-ai' && q.status === 'open'; })[0];
    var dismissKey18 = dismissQ18.dedupeKey;
    s18.snoozeQuestion(dismissQ18.id, 'dismiss');
    s18.generateLocalQuestions();
    eq('다시 묻지 않기로 한 같은 조건은 재생성하지 않음',
      s18.getState().questions.filter(function (q) { return q.dedupeKey === dismissKey18; }).length, 1);
    check('자식 항목 자체는 프로젝트 질문으로 중복 생성되지 않음',
      !candidates18.some(function (q) { return q.linkedItemId === child18.id; }));
  } catch (e) {
    check('시나리오 18 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('19', '[19] P2 미니멀 UI — 경량 기본 시드(6항목·3노드) · 넓은 간격 · 미니맵 기본 숨김');
  try {
    var s19 = freshSeed();
    var st19 = s19.getState();
    var items19 = Object.values(st19.items);
    eq('기본 시드 항목 6개', items19.length, 6);
    var titles19 = items19.map(function (i) { return i.title; }).sort();
    eq('새 시드 6개 제목', titles19.join(','), ['PPLAN 출시 준비', '미니멀 UI 시안 검토', '프로토타입 버그 수정', '오전 팀 회의', '치과 예약', '운동 30분'].sort().join(','));
    check('프로젝트 1개(PPLAN 출시 준비) + 하위 2개', (function () {
      var p = items19.filter(function (i) { return i.title === 'PPLAN 출시 준비'; })[0];
      return !!p && getChildrenIds(st19, p.id).length === 2;
    })());
    eq('오늘 일정 이벤트 2개(오전 팀 회의·치과 예약)', items19.filter(function (i) { return i.type === 'event'; }).length, 2);
    check('4차: 운동 30분이 독립 작업 노드로 캔버스에 배치됨', items19.some(function (i) { return i.title === '운동 30분'; }) && Object.values(st19.canvas.nodes).some(function (n) { return st19.items[n.itemId] && st19.items[n.itemId].title === '운동 30분'; }));
    eq('기본 캔버스 노드 6개(프로젝트 1 + 하위 2 + 오늘 독립 3)', Object.keys(st19.canvas.nodes).length, 6);
    eq('기본 엣지 2개(parent_child만)', st19.edges.length + ':' + st19.edges.every(function (e) { return e.type === 'parent_child'; }), '2:true');
    check('r17 노드 기본값(작업 240~280 · 가로 60~80 · 세로 24~32)', LAYOUT.nodeW >= 240 && LAYOUT.nodeW <= 280 && LAYOUT.gapX >= 60 && LAYOUT.gapX <= 80 && LAYOUT.gapY >= 24 && LAYOUT.gapY <= 32 && LAYOUT.indepW === LAYOUT.nodeW, JSON.stringify(LAYOUT));
    var nodes19 = Object.values(st19.canvas.nodes);
    var ys19 = nodes19.map(function (n) { return n.y; }).sort(function (a, b) { return a - b; });
    check('세로로 쌓인 하위 노드 간격 ≥ 48', ys19[2] - ys19[1] >= 48, ys19.join(','));
    var xs19 = nodes19.map(function (n) { return n.x; }).sort(function (a, b) { return a - b; });
    check('부모→하위 가로 간격 ≥ nodeW + 140', xs19[xs19.length - 1] - xs19[0] >= LAYOUT.nodeW + 140, xs19.join(','));
    check('미니맵 기본 숨김(showMinimap === false)', st19.canvas.showMinimap === false && createEmptyState().canvas.showMinimap === false);
    eq('연결 유형 기본값 auto', st19.canvas.connectType, 'auto');
    var c19 = getSummaryCounts(st19, toDateStr(NOW));
    eq('요약 카운트(오늘 3 · 지난 마감 0 · 마감 임박 2 · 프로젝트 1 · 미완료/보류 2 · 질문 2)', JSON.stringify(c19), JSON.stringify({ today: 3, overdue: 0, dueSoon: 2, projects: 1, pending: 2, questions: 2, holdQuestions: 2 }));
    check('지난 마감 0건 → PC 칩 숨김 조건(overdue === 0)', c19.overdue === 0);
    check('시드 알림 질문 2개 모두 실제 항목 연결', st19.questions.length === 2 && st19.questions.every(function (q) { return !!st19.items[q.linkedItemId]; }));
    check('장보기·메모 시드 없음(첫 화면 가볍게)', !items19.some(function (i) { return i.category === 'shopping' || i.type === 'note'; }));
    check('운동 30분은 오늘 필터에 포함', filterItemsBySummary(st19, 'today', toDateStr(NOW)).some(function (i) { return i.title === '운동 30분'; }));
  } catch (e) {
    check('시나리오 19 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('20', '[20] P2 v2 좌측 내 목록 3블록(1A · 2A · 3B) — 할 일·프로젝트·메모·장보기 · 제자리 취소선 · 날짜 배지');
  try {
    var s20 = freshSeed();
    var today20 = toDateStr(NOW);
    var m20 = buildLeftListModel(s20.getState(), today20);
    eq('블록 키는 tasks·projects·notes 3개(별도 완료 블록 없음)', Object.keys(m20).join(','), 'tasks,projects,notes');
    eq('기본 시드 할 일 3개(일정 2 + 운동 30분)', m20.tasks.map(function (i) { return i.title; }).sort().join(','), ['오전 팀 회의', '치과 예약', '운동 30분'].sort().join(','));
    check('프로젝트 하위 작업은 할 일에 중복 표시하지 않음', !m20.tasks.some(function (i) { return i.title === '미니멀 UI 시안 검토' || i.title === '프로토타입 버그 수정'; }));
    eq('프로젝트 1개(PPLAN 출시 준비)', m20.projects.length + ':' + m20.projects[0].item.title, '1:PPLAN 출시 준비');
    eq('프로젝트 진행률 1/2 · 50%', m20.projects[0].progress.done + '/' + m20.projects[0].progress.total + ' · ' + m20.projects[0].progress.pct + '%', '1/2 · 50%');
    eq('프로젝트 하위 작업 트리 2개(depth 1)', m20.projects[0].children.map(function (c) { return c.item.title + ':' + c.depth; }).join(','), '미니멀 UI 시안 검토:1,프로토타입 버그 수정:1');
    check('완료된 하위 작업도 트리 제자리(첫 번째)에 유지', m20.projects[0].children[0].item.status === 'done');
    eq('기본 시드 메모·장보기 0개', m20.notes.length, 0);

    // 날짜 배지 — 별도 '다가오는 마감' 섹션 없이 배지로만 강조
    var bug20 = Object.values(s20.getState().items).filter(function (i) { return i.title === '프로토타입 버그 수정'; })[0];
    var ev20 = Object.values(s20.getState().items).filter(function (i) { return i.title === '오전 팀 회의'; })[0];
    eq('배지: 마감 D+2 → D-2', leftDateBadge(bug20, today20).text + ':' + leftDateBadge(bug20, today20).cls, 'D-2:soon');
    eq('배지: 예정일 오늘 → 오늘', leftDateBadge(ev20, today20).text + ':' + leftDateBadge(ev20, today20).cls, '오늘:today');
    var far20 = s20.addItem({ title: '먼 마감', dueAt: '2027-01-04' });
    var past20 = s20.addItem({ title: '지난 마감', dueAt: '2026-12-20' });
    var sched20 = s20.addItem({ title: '모레 예정', scheduledAt: '2026-12-26' });
    eq('배지: 7일 밖 마감 → 1/4', leftDateBadge(far20, today20).text, '1/4');
    eq('배지: 지난 마감 → 지남 12/20', leftDateBadge(past20, today20).text + ':' + leftDateBadge(past20, today20).cls, '지남 12/20:overdue');
    eq('배지: 기존 scheduledAt 만 있는 항목도 마감일처럼 D-2(soon) 로 폴백', leftDateBadge(sched20, today20).text + ':' + leftDateBadge(sched20, today20).cls, 'D-2:soon');

    // 2A — 완료 항목은 사라지거나 이동하지 않고 제자리 취소선
    var ex20 = Object.values(s20.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0];
    var order20 = buildLeftListModel(s20.getState(), today20).tasks.map(function (i) { return i.id; });
    var idxBefore20 = order20.indexOf(ex20.id);
    s20.toggleDone(ex20.id);
    var m20b = buildLeftListModel(s20.getState(), today20);
    eq('할 일 완료 체크 후에도 목록 수 그대로(사라지지 않음)', m20b.tasks.length, order20.length);
    check('완료 항목이 같은 자리(같은 인덱스)에 유지', m20b.tasks[idxBefore20].id === ex20.id && s20.getState().items[ex20.id].status === 'done');
    eq('상태 무관 정렬 — 할 일 순서 불변', m20b.tasks.map(function (i) { return i.id; }).join(','), order20.join(','));
    check('모델에 별도 완료 블록 없음', m20b.done === undefined && Object.keys(m20b).length === 3);

    // 프로젝트 하위 작업 완료 → 트리 제자리 + 진행률 갱신
    var kidsBefore20 = buildLeftListModel(s20.getState(), today20).projects[0].children.map(function (c) { return c.item.id; });
    s20.toggleDone(bug20.id);
    var m20c = buildLeftListModel(s20.getState(), today20);
    eq('프로젝트 하위 작업 완료 → 트리에서 사라지지 않고 같은 자리', m20c.projects[0].children.map(function (c) { return c.item.id; }).join(','), kidsBefore20.join(','));
    check('하위 작업 완료 상태 + 진행률 2/2 · 100%', s20.getState().items[bug20.id].status === 'done' && m20c.projects[0].progress.done === 2 && m20c.projects[0].progress.total === 2 && m20c.projects[0].progress.pct === 100);
    check('하위가 모두 완료된 프로젝트도 프로젝트 블록에 유지(별도 완료 섹션 없음)', m20c.projects.length === 1 && m20c.projects[0].item.status === 'done');

    // 새 하위 작업 → 트리에 추가, 할 일에는 중복 없음, 진행률 재계산
    var p20 = m20c.projects[0].item;
    var sub20 = s20.addSubtask(p20.id, '배포 체크리스트');
    var m20d = buildLeftListModel(s20.getState(), today20);
    check('새 하위 작업 → 프로젝트 트리에 추가 + 할 일에는 미중복', sub20.ok && m20d.projects[0].children.some(function (c) { return c.item.title === '배포 체크리스트'; }) && !m20d.tasks.some(function (i) { return i.title === '배포 체크리스트'; }));
    eq('진행률 재계산 2/3 · 67%', m20d.projects[0].progress.done + '/' + m20d.projects[0].progress.total + ' · ' + m20d.projects[0].progress.pct + '%', '2/3 · 67%');

    // ③ 메모 · 장보기 블록 + 완료 제자리
    var memo20 = s20.addItem({ title: '아이디어 메모', type: 'note', category: 'idea' });
    var milk20 = s20.addItem({ title: '우유', category: 'shopping' });
    var m20e = buildLeftListModel(s20.getState(), today20);
    eq('메모·장보기 블록 2개(note + shopping)', m20e.notes.length, 2);
    check('메모·장보기 항목에 note·shopping 포함', m20e.notes.some(function (i) { return i.id === memo20.id; }) && m20e.notes.some(function (i) { return i.id === milk20.id && i.category === 'shopping'; }));
    var notesOrder20 = m20e.notes.map(function (i) { return i.id; });
    s20.toggleDone(milk20.id);
    var m20f = buildLeftListModel(s20.getState(), today20);
    eq('장보기 완료 체크 → 메모·장보기 블록 제자리 유지(순서 불변)', m20f.notes.map(function (i) { return i.id; }).join(','), notesOrder20.join(','));
    check('완료된 장보기 항목 상태 done', s20.getState().items[milk20.id].status === 'done');
    eq('쇼핑 항목은 할 일 블록에 중복 없음', m20f.tasks.filter(function (i) { return i.category === 'shopping'; }).length, 0);
    s20.updateItem(memo20.id, { status: 'archived' });
    check('보관(archived) 항목은 블록에서 제외', !buildLeftListModel(s20.getState(), today20).notes.some(function (i) { return i.id === memo20.id; }));
  } catch (e) {
    check('시나리오 20 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('21', '[21] P2 v3 — 모바일 체크 순서 고정(2A) · 선택(optional) 체크 · 구버전 데모 시드 자동 갱신');
  try {
    var s21 = freshSeed();
    var today21 = toDateStr(NOW);
    var ex21 = Object.values(s21.getState().items).filter(function (i) { return i.title === '운동 30분'; })[0];
    var p21 = Object.values(s21.getState().items).filter(function (i) { return i.title === 'PPLAN 출시 준비'; })[0];

    // --- 선택(optional) 항목도 체크 가능: 클릭 → 완료, 재클릭 → 복원 ---
    s21.updateItemProperties(ex21.id, { status: 'optional' }, { label: '상태 변경' });
    var m21a = buildLeftListModel(s21.getState(), today21);
    check('선택(optional) 항목도 목록에 그대로 표시', m21a.tasks.some(function (i) { return i.id === ex21.id && i.status === 'optional'; }));
    var idx21 = m21a.tasks.map(function (i) { return i.id; }).indexOf(ex21.id);
    s21.toggleDone(ex21.id);
    eq('선택(optional) 항목 체크 → 완료(done)', s21.getState().items[ex21.id].status, 'done');
    check('완료 처리 시 completedAt 기록', !!s21.getState().items[ex21.id].completedAt);
    var m21b = buildLeftListModel(s21.getState(), today21);
    check('선택 항목 완료 후에도 같은 자리(같은 인덱스) 유지', m21b.tasks[idx21] && m21b.tasks[idx21].id === ex21.id && m21b.tasks.length === m21a.tasks.length);
    eq('할 일 순서 불변(상태 무관 정렬)', m21b.tasks.map(function (i) { return i.id; }).join(','), m21a.tasks.map(function (i) { return i.id; }).join(','));
    s21.toggleDone(ex21.id);
    eq('완료된 항목 재클릭 → 복원(todo)', s21.getState().items[ex21.id].status, 'todo');
    eq('복원 후에도 같은 자리', buildLeftListModel(s21.getState(), today21).tasks.map(function (i) { return i.id; }).join(','), m21a.tasks.map(function (i) { return i.id; }).join(','));

    // 프로젝트 하위의 선택(optional) 항목도 직접 체크 가능, 상위 체크는 선택 하위를 건드리지 않음
    var opt21 = s21.addSubtask(p21.id, '선택 견적', { status: 'optional' });
    var prog21before = getProgress(s21.getState(), p21.id);
    s21.toggleDone(opt21.item.id);
    eq('프로젝트 하위 선택 항목 직접 체크 → 완료', s21.getState().items[opt21.item.id].status, 'done');
    var prog21after = getProgress(s21.getState(), p21.id);
    check('하위 선택 항목 완료 → 진행률 분모·분자 함께 증가', prog21after.total === prog21before.total + 1 && prog21after.done === prog21before.done + 1, JSON.stringify(prog21before) + ' → ' + JSON.stringify(prog21after));
    var opt21b = s21.addSubtask(p21.id, '선택 항목 2', { status: 'optional' });
    s21.toggleDone(p21.id); // 상위 체크 → 하위 전체 완료(선택 하위는 유지)
    check('상위 체크 시 선택(optional) 하위는 그대로 유지', s21.getState().items[opt21b.item.id].status === 'optional' && s21.getState().items[opt21.item.id].status === 'done');
    s21.toggleDone(p21.id); // 상위 완료 취소

    // 보관·취소 항목은 체크해도 상태가 바뀌지 않는다
    s21.setStatus(ex21.id, 'archived');
    s21.toggleDone(ex21.id);
    eq('보관(archived) 항목은 toggleDone 으로 바뀌지 않음', s21.getState().items[ex21.id].status, 'archived');
    s21.setStatus(ex21.id, 'cancelled');
    s21.toggleDone(ex21.id);
    eq('취소(cancelled) 항목은 toggleDone 으로 바뀌지 않음', s21.getState().items[ex21.id].status, 'cancelled');

    // 장보기 완료 체크 → 메모·장보기 블록 제자리(사라지지 않음)
    var shop21a = s21.addItem({ title: '두부', category: 'shopping' });
    var shop21b = s21.addItem({ title: '계란', category: 'shopping' });
    var n21 = buildLeftListModel(s21.getState(), today21).notes.map(function (i) { return i.id; });
    s21.toggleDone(shop21a.id);
    var n21b = buildLeftListModel(s21.getState(), today21).notes;
    eq('장보기 완료 후에도 메모·장보기 목록 수·순서 그대로', n21b.map(function (i) { return i.id; }).join(','), n21.join(','));
    check('완료된 장보기 항목이 같은 자리에서 done 상태', s21.getState().items[shop21a.id].status === 'done' && n21b.some(function (i) { return i.id === shop21b.id; }));

    // --- 구버전(21개) 기본 데모 시드 판별 · 자동 갱신 ---
    function makeLegacySeed21() {
      var st = createEmptyState();
      st.meta.seed = 'default';
      var iso = NOW.toISOString();
      var legacyTitles = ['Life OS v3 출시 준비', '벤치마킹 문서 정리', '프로토타입 버그 수정', '사용성 검증 리포트 작성', 'README 작성', '이사 준비', '전입신고', '인터넷 설치 예약', '가전 구매 견적', '연말 정산', '연말 정산 서류 모으기', '카드 사용 내역 정리', '두부', '계란', '우유', '김치', '오전 팀 회의', '치과 예약', '운동 30분', '디자인 아이디어 — 좌측 리스트는 얇게, 캔버스는 여백을 넓게', '벤치마킹 메모 — Tree Todo 의 분기 작업'];
      legacyTitles.forEach(function (t, idx) {
        var id = 'legacy_' + idx;
        st.items[id] = { id: id, type: idx >= 19 ? 'note' : 'task', title: t, memo: '', status: t === '가전 구매 견적' ? 'optional' : t === '우유' ? 'done' : 'todo', important: false, category: t === '가전 구매 견적' ? 'shopping' : 'life', scheduledAt: null, dueAt: null, remindAt: null, createdAt: iso, updatedAt: iso, completedAt: null, source: t === '가전 구매 견적' || idx === 1 || idx === 6 ? 'subtask' : 'demo', rawText: null, autoDone: false };
      });
      st.questions = [{ id: 'q_legacy_1', text: '이사 준비 질문', status: 'open', answer: null }];
      st.canvas.nodes.n_legacy_1 = { id: 'n_legacy_1', itemId: 'legacy_0', x: 72, y: 72, locked: false, manual: false, collapsed: false, groupId: null };
      return st;
    }
    var legacy21 = makeLegacySeed21();
    check('구버전 21개 데모 시드 판별(isLegacyDemoSeed)', isLegacyDemoSeed(legacy21) === true);
    var mig21 = migrateLegacyDemoSeed(legacy21, nowFn);
    var migItems21 = Object.values(mig21.state.items);
    check('구버전 데모 시드 → 새 P2 시드(6항목)로 자동 갱신', mig21.migrated === true && migItems21.length === 6 && migItems21.some(function (i) { return i.title === 'PPLAN 출시 준비'; }) && !migItems21.some(function (i) { return i.title === '가전 구매 견적'; }));
    check('갱신된 시드는 캔버스 노드 6개·기본 시드 meta.seed=default', Object.keys(mig21.state.canvas.nodes).length === 6 && mig21.state.meta.seed === 'default');
    check('새 P2 미니멀 시드(6항목)는 마이그레이션 대상 아님', isLegacyDemoSeed(freshSeed().getState()) === false && migrateLegacyDemoSeed(freshSeed().getState(), nowFn).migrated === false);
    var legacyRC = makeLegacySeed21();
    legacyRC.rawCaptures.push({ id: 'raw1', text: '쌀 샀어', at: NOW.toISOString(), summary: '' });
    check('사용자 원문(rawCaptures)이 있으면 덮어쓰지 않음', isLegacyDemoSeed(legacyRC) === false && migrateLegacyDemoSeed(legacyRC, nowFn).migrated === false);
    var legacyAdd = makeLegacySeed21();
    legacyAdd.items.user_item = { id: 'user_item', type: 'task', title: '내가 추가한 일', memo: '', status: 'todo', important: false, category: 'life', scheduledAt: null, dueAt: null, remindAt: null, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), completedAt: null, source: 'manual', rawText: null, autoDone: false };
    check('사용자 생성 항목(source manual)이 있으면 덮어쓰지 않음', isLegacyDemoSeed(legacyAdd) === false);
    var legacyEdit = makeLegacySeed21();
    legacyEdit.items.legacy_18.updatedAt = new Date(NOW.getTime() + 60000).toISOString();
    check('항목을 편집(updatedAt 변경)했으면 덮어쓰지 않음', isLegacyDemoSeed(legacyEdit) === false);
    var legacyAns = makeLegacySeed21();
    legacyAns.questions[0].status = 'answered';
    legacyAns.questions[0].answer = '오늘';
    check('질문에 답한 흔적이 있으면 덮어쓰지 않음', isLegacyDemoSeed(legacyAns) === false);
    var legacyMoved = makeLegacySeed21();
    legacyMoved.canvas.nodes.n_legacy_1.manual = true;
    legacyMoved.canvas.nodes.n_legacy_1.x = 777;
    check('노드를 직접 옮겼으면(manual) 덮어쓰지 않음', isLegacyDemoSeed(legacyMoved) === false);
    var legacyPreset = makeLegacySeed21();
    legacyPreset.meta.seed = 'preset-21';
    check('프리셋 시드는 마이그레이션 대상 아님', isLegacyDemoSeed(legacyPreset) === false);
  } catch (e) {
    check('시나리오 21 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('22', '[22] P3 — 하위 작업 순서 변경·다른 노드로 이동 · 자식 노드 분기 위치 · 핀치 줌 계산');
  try {
    var s22 = freshEmpty();
    var P22 = s22.addItem({ title: '프로젝트 22' });
    var A22 = s22.addSubtask(P22.id, 'A');
    var B22 = s22.addSubtask(P22.id, 'B');
    var C22 = s22.addSubtask(P22.id, 'C');
    var Q22 = s22.addItem({ title: '다른 프로젝트 22' });
    var D22 = s22.addSubtask(Q22.id, 'D');
    function childTitles22(pid) {
      return getChildrenIds(s22.getState(), pid).map(function (id) {
        return s22.getState().items[id].title;
      });
    }
    eq('초기 하위 작업 순서 A,B,C', childTitles22(P22.id), ['A', 'B', 'C']);

    // 1) 같은 노드 안 순서 변경: C → A 앞
    var r22a = s22.moveSubtask(C22.item.id, P22.id, { fromParentId: P22.id, beforeItemId: A22.item.id });
    check('같은 노드 안 순서 변경 성공', r22a.ok && r22a.changed);
    eq('C 를 A 앞으로 이동 → C,A,B', childTitles22(P22.id), ['C', 'A', 'B']);
    eq('parent_child 엣지 수 불변(중복·누락 없음)', s22.getState().edges.filter(function (e) { return e.type === 'parent_child'; }).length, 4);
    var r22b = s22.moveSubtask(A22.item.id, P22.id, { beforeItemId: C22.item.id });
    check('A 를 C 앞으로 이동 성공', r22b.ok && r22b.changed);
    eq('A 를 C 앞으로 → A,C,B', childTitles22(P22.id), ['A', 'C', 'B']);

    // 2) no-op: 같은 자리면 changed=false
    var r22c = s22.moveSubtask(A22.item.id, P22.id, { beforeItemId: A22.item.id });
    check('자기 앞으로 이동은 no-op(changed=false)', r22c.ok && r22c.changed === false);
    var r22d = s22.moveSubtask(A22.item.id, P22.id, { beforeItemId: C22.item.id });
    check('이미 C 앞에 있는 A 를 다시 C 앞으로 → changed=false', r22d.ok && r22d.changed === false);
    eq('no-op 후 순서 불변', childTitles22(P22.id), ['A', 'C', 'B']);
    var r22d2 = s22.moveSubtask(B22.item.id, P22.id);
    check('이미 맨 뒤인 B 를 맨 뒤로 → changed=false', r22d2.ok && r22d2.changed === false);

    // 3) 다른 노드로 이동: B → Q22 맨 뒤
    var r22e = s22.moveSubtask(B22.item.id, Q22.id, { fromParentId: P22.id });
    check('다른 노드로 이동 성공', r22e.ok && r22e.changed);
    eq('P22 자식에서 B 제거 → A,C', childTitles22(P22.id), ['A', 'C']);
    eq('Q22 자식 맨 뒤에 B 추가 → D,B', childTitles22(Q22.id), ['D', 'B']);
    check('원래 상위(P22)의 parent_child 엣지 제거', !s22.getState().edges.some(function (e) { return e.type === 'parent_child' && e.from === P22.id && e.to === B22.item.id; }));
    check('새 상위(Q22)의 parent_child 엣지 존재', s22.getState().edges.some(function (e) { return e.type === 'parent_child' && e.from === Q22.id && e.to === B22.item.id; }));

    // 4) 다른 노드의 특정 형제 앞으로: B → Q22 의 D 앞
    var r22f = s22.moveSubtask(B22.item.id, Q22.id, { beforeItemId: D22.item.id });
    check('다른 노드 안에서 특정 형제 앞으로 이동', r22f.ok && r22f.changed);
    eq('Q22 → B,D', childTitles22(Q22.id), ['B', 'D']);

    // 5) 진행률 재계산
    s22.toggleDone(B22.item.id);
    s22.toggleDone(D22.item.id);
    var pr22 = getProgress(s22.getState(), Q22.id);
    eq('이동 후 진행률 재계산(2/2 · 100%)', pr22.done + '/' + pr22.total + ' · ' + pr22.pct + '%', '2/2 · 100%');

    // 6) 거부 규칙
    var r22g = s22.moveSubtask(P22.id, A22.item.id, { fromParentId: P22.id });
    check('자기 하위로 이동(순환) 거부', r22g.ok === false && !!r22g.reason, r22g.reason);
    check('같은 항목으로 이동 거부', s22.moveSubtask(A22.item.id, A22.item.id).ok === false);
    check('없는 항목으로 이동 거부', s22.moveSubtask('nope', Q22.id).ok === false && s22.moveSubtask(A22.item.id, 'nope').ok === false);
    eq('거부 후 데이터 불변', childTitles22(P22.id), ['A', 'C']);

    // 7) Undo 1단계로 되돌림
    var beforeUndoQ = childTitles22(Q22.id);
    var beforeUndoP = childTitles22(P22.id);
    var r22h = s22.moveSubtask(A22.item.id, Q22.id, { fromParentId: P22.id });
    check('A → Q22 끝으로 이동', r22h.ok && r22h.changed);
    eq('A → Q22 끝', childTitles22(Q22.id), ['B', 'D', 'A']);
    s22.undo();
    eq('Undo 로 이동 되돌림(Q22)', childTitles22(Q22.id), beforeUndoQ);
    eq('Undo 로 이동 되돌림(P22)', childTitles22(P22.id), beforeUndoP);

    // 8) 자식 노드 분기 위치
    var s22b = freshSeed();
    var st22b = s22b.getState();
    var pNode22 = Object.values(st22b.canvas.nodes).filter(function (n) { return st22b.items[n.itemId].title === 'PPLAN 출시 준비'; })[0];
    var pos22 = computeBranchNodePosition(st22b, pNode22.id);
    check('분기 위치: 부모 오른쪽 열(x = 부모 x + 너비 + gapX)', !!pos22 && pos22.x === pNode22.x + LAYOUT.nodeW + LAYOUT.gapX, JSON.stringify(pos22));
    var overlap22 = Object.values(st22b.canvas.nodes).some(function (n) {
      return pos22.x < n.x + LAYOUT.nodeW + 16 && pos22.x + LAYOUT.nodeW + 16 > n.x && pos22.y < n.y + LAYOUT.nodeH + 16 && pos22.y + LAYOUT.nodeH + 16 > n.y;
    });
    check('분기 위치가 기존 노드와 겹치지 않는 빈 자리', overlap22 === false, JSON.stringify(pos22));
    check('분기 위치는 부모보다 아래(오른쪽 열의 첫 빈 슬롯)', pos22.y > pNode22.y);
    check('없는 부모 노드 → null', computeBranchNodePosition(st22b, 'nope') === null);

    // 9) findOpenNodePosition
    var empty22 = createEmptyState();
    eq('빈 캔버스 위치는 그대로', findOpenNodePosition(empty22, 100.4, 200.6), { x: 100, y: 201 });
    var s22c = freshSeed();
    var n0_22 = Object.values(s22c.getState().canvas.nodes)[0];
    var blocked22 = findOpenNodePosition(s22c.getState(), n0_22.x, n0_22.y);
    check('겹치는 위치 → 아래 행으로 이동', blocked22.y >= n0_22.y + LAYOUT.nodeH, JSON.stringify(blocked22));

    // 10) 핀치 줌 + 두 손가락 팬 (순수 계산)
    var baseView22 = { zoom: 1, panX: 0, panY: 0 };
    var rect0_22 = { left: 0, top: 0 };
    var pz1 = computePinchView(baseView22, { x: 200, y: 100 }, 100, { x: 200, y: 100 }, 200, rect0_22, { zoomMin: 0.25, zoomMax: 2 });
    check('핀치: 거리 2배 → 줌 2배(중점 고정)', pz1.zoom === 2 && Math.abs(pz1.panX - -200) < 0.001 && Math.abs(pz1.panY - -100) < 0.001, JSON.stringify(pz1));
    var pz2 = computePinchView(baseView22, { x: 200, y: 100 }, 100, { x: 300, y: 150 }, 100, rect0_22, { zoomMin: 0.25, zoomMax: 2 });
    check('두 손가락 팬: 거리 같으면 줌 유지 + 중점 이동량만큼 pan', pz2.zoom === 1 && Math.abs(pz2.panX - 100) < 0.001 && Math.abs(pz2.panY - 50) < 0.001, JSON.stringify(pz2));
    var pz3 = computePinchView(baseView22, { x: 0, y: 0 }, 10, { x: 0, y: 0 }, 1000, rect0_22, { zoomMin: 0.25, zoomMax: 2 });
    check('핀치 줌 상한 2.0 clamp', pz3.zoom === 2);
    var pz4 = computePinchView(baseView22, { x: 0, y: 0 }, 1000, { x: 0, y: 0 }, 10, rect0_22, { zoomMin: 0.25, zoomMax: 2 });
    check('핀치 줌 하한 0.25 clamp', pz4.zoom === 0.25);
    var pz5 = computePinchView({ zoom: 0.5, panX: 40, panY: 20 }, { x: 120, y: 70 }, 100, { x: 120, y: 70 }, 200, { left: 20, top: 10 }, {});
    check(
      '시작 줌 0.5 · rect offset 반영해 중점 고정',
      Math.abs(pz5.zoom - 1) < 0.001 && Math.abs((120 - 20 - pz5.panX) / pz5.zoom - (120 - 20 - 40) / 0.5) < 0.001 && Math.abs((70 - 10 - pz5.panY) / pz5.zoom - (70 - 10 - 20) / 0.5) < 0.001,
      JSON.stringify(pz5)
    );
  } catch (e) {
    check('시나리오 22 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('23', '[23] 자동 정렬 — 다중 프로젝트·잠금(고정) 노드·측정 카드 크기');
  try {
    var s23 = freshEmpty();
    var A23 = s23.addItem({ title: 'A 프로젝트', category: 'project' }).id;
    var a1_23 = s23.addSubtask(A23, 'A-1').item.id;
    var a2_23 = s23.addSubtask(A23, 'A-2 (잠금)').item.id;
    var a3_23 = s23.addSubtask(A23, 'A-3').item.id;
    var B23 = s23.addItem({ title: 'B 프로젝트', category: 'project' }).id;
    var b1_23 = s23.addSubtask(B23, 'B-1').item.id;
    var b2_23 = s23.addSubtask(B23, 'B-2').item.id;
    var C23 = s23.addItem({ title: 'C 프로젝트', category: 'project' }).id;
    var c1_23 = s23.addSubtask(C23, 'C-1').item.id;
    var S23 = s23.addItem({ title: '독립 할 일' }).id;
    var nA23 = s23.placeOnCanvas(A23, 100, 100).id;
    var na1_23 = s23.placeOnCanvas(a1_23, 900, 900).id;
    var na2_23 = s23.placeOnCanvas(a2_23, 480, 240).id;
    var na3_23 = s23.placeOnCanvas(a3_23, 1300, 100).id;
    var nB23 = s23.placeOnCanvas(B23, 700, 700).id;
    var nb1_23 = s23.placeOnCanvas(b1_23, 200, 500).id;
    var nb2_23 = s23.placeOnCanvas(b2_23, 1500, 800).id;
    var nC23 = s23.placeOnCanvas(C23, 1200, 400).id;
    var nc1_23 = s23.placeOnCanvas(c1_23, 60, 900).id;
    var nS23 = s23.placeOnCanvas(S23, 300, 300).id;
    s23.setNodeLocked(na2_23, true);
    var sizes23 = {};
    sizes23[nA23] = { w: 300, h: 190 }; sizes23[na1_23] = { w: 300, h: 78 }; sizes23[na2_23] = { w: 300, h: 52 }; sizes23[na3_23] = { w: 300, h: 120 };
    sizes23[nB23] = { w: 300, h: 110 }; sizes23[nb1_23] = { w: 300, h: 60 }; sizes23[nb2_23] = { w: 300, h: 90 };
    sizes23[nC23] = { w: 300, h: 70 }; sizes23[nc1_23] = { w: 300, h: 56 }; sizes23[nS23] = { w: 300, h: 70 };
    var before23 = JSON.parse(JSON.stringify(s23.getState().canvas.nodes));
    var res23 = s23.autoArrange({ sizes: sizes23 });
    var after23 = s23.getState().canvas.nodes;
    function rect23(id) { return { id: id, x: after23[id].x, y: after23[id].y, w: sizes23[id].w, h: sizes23[id].h, locked: !!after23[id].locked }; }
    function hit23(a, b, gap) { var g = gap || 0; return a.x < b.x + b.w + g && a.x + a.w + g > b.x && a.y < b.y + b.h + g && a.y + a.h + g > b.y; }
    function box23(ids) {
      var rs = ids.map(rect23);
      var x = Math.min.apply(null, rs.map(function (r) { return r.x; })), y = Math.min.apply(null, rs.map(function (r) { return r.y; }));
      return { x: x, y: y, w: Math.max.apply(null, rs.map(function (r) { return r.x + r.w; })) - x, h: Math.max.apply(null, rs.map(function (r) { return r.y + r.h; })) - y };
    }
    var all23 = Object.keys(after23).map(rect23);
    check('23-1 잠금(고정) 노드 위치 보존 + skipped', after23[na2_23].x === before23[na2_23].x && after23[na2_23].y === before23[na2_23].y && res23.skipped.indexOf(na2_23) !== -1, after23[na2_23].x + ',' + after23[na2_23].y);
    check('23-2 잠금 해제(수동 배치 manual=true) 노드도 정렬 대상 + manual=false', [nA23, na1_23, na3_23, nB23, nb1_23, nb2_23, nC23, nc1_23, nS23].every(function (id) { return !!res23.moved[id] && after23[id].manual === false; }));
    var overlaps23 = [];
    for (var i23 = 0; i23 < all23.length; i23++) for (var j23 = i23 + 1; j23 < all23.length; j23++) if (hit23(all23[i23], all23[j23], 0)) overlaps23.push(all23[i23].id + '×' + all23[j23].id);
    check('23-3 실제 카드 크기 기준 노드 겹침 없음', overlaps23.length === 0, overlaps23.join(','));
    check('23-4 A 프로젝트 좌→우: 자식들이 같은 열 · 루트 오른쪽 열', after23[na1_23].x === after23[na2_23].x && after23[na2_23].x === after23[na3_23].x && after23[na1_23].x >= after23[nA23].x + 300 + 60, after23[nA23].x + ' → ' + after23[na1_23].x);
    var kidsA23 = [na1_23, na2_23, na3_23].map(rect23).sort(function (p, q) { return p.y - q.y; });
    var gapA23 = true;
    for (var k23 = 1; k23 < kidsA23.length; k23++) if (kidsA23[k23].y < kidsA23[k23 - 1].y + kidsA23[k23 - 1].h + LAYOUT.gapY - 0.01) gapA23 = false;
    check('23-5 A 하위 카드 세로 간격 ≥ gapY', gapA23, JSON.stringify(kidsA23.map(function (r) { return [r.x, r.y, r.h]; })));
    var boxA23 = box23([nA23, na1_23, na2_23, na3_23]);
    var intruders23 = [nB23, nb1_23, nb2_23, nC23, nc1_23, nS23].map(rect23).filter(function (r) { return hit23(r, boxA23, 0); });
    check('23-6 잠금 앵커 프로젝트(A) 구역 안에 다른 프로젝트·독립 노드가 끼어들지 않음', intruders23.length === 0, intruders23.map(function (r) { return r.id + '@' + r.x + ',' + r.y; }).join(' '));
    var boxB23 = box23([nB23, nb1_23, nb2_23]), boxC23 = box23([nC23, nc1_23]), boxS23 = box23([nS23]);
    check('23-7 자유 프로젝트 B 는 앵커 프로젝트 A 구역 아래로 120 이상 떨어져 배치', boxB23.y >= boxA23.y + boxA23.h + 120 - 0.01, 'A bottom=' + (boxA23.y + boxA23.h) + ' B top=' + boxB23.y);
    check('23-8 독립 할 일은 프로젝트 영역과 80px 이상 아래로 분리', boxS23.y >= boxC23.y + boxC23.h + 80 - 0.01 && boxS23.y >= boxB23.y + boxB23.h + 80 - 0.01, 'S top=' + boxS23.y + ' C bottom=' + (boxC23.y + boxC23.h));
    var interBC23 = [nB23, nb1_23, nb2_23].map(rect23).some(function (r1) { return [nC23, nc1_23, nS23].map(rect23).some(function (r2) { return hit23(r1, r2, 0); }); });
    check('23-9 프로젝트 B·C·독립 구역 상호 겹침 없음', interBC23 === false);
    check('23-10 프로젝트 좌→우 흐름: B·C 루트도 자식 왼쪽', after23[nb1_23].x > after23[nB23].x && after23[nc1_23].x > after23[nC23].x);
    s23.undo();
    var undone23 = s23.getState().canvas.nodes;
    check('23-11 Undo 로 정렬 전 노드 위치·manual 상태 정확히 복원', Object.keys(before23).every(function (id) { return undone23[id].x === before23[id].x && undone23[id].y === before23[id].y && !!undone23[id].manual === !!before23[id].manual && !!undone23[id].locked === !!before23[id].locked; }));
  } catch (e) {
    check('시나리오 23 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('24', '[24] 연결선 라우팅(edgePath) — 다른 카드(잠금 포함) 관통 없이 우회');
  try {
    function segs24(d) { var out = []; var pts = []; var re = /[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g, m; while ((m = re.exec(String(d || '')))) pts.push({ x: Number(m[1]), y: Number(m[2]) }); for (var i = 1; i < pts.length; i++) out.push([pts[i - 1], pts[i]]); return out; }
    function segHits24(p, q, r, inset) { var left = r.x + inset, right = r.x + r.w - inset, top = r.y + inset, bottom = r.y + r.h - inset; var x1 = Math.min(p.x, q.x), x2 = Math.max(p.x, q.x), y1 = Math.min(p.y, q.y), y2 = Math.max(p.y, q.y); if (x1 === x2) return x1 > left && x1 < right && y2 > top && y1 < bottom; if (y1 === y2) return y1 > top && y1 < bottom && x2 > left && x1 < right; return true; }
    function crosses24(d, r, inset) { return segs24(d).some(function (s) { return segHits24(s[0], s[1], r, inset); }); }
    // 24-1: 직선 경로 중간을 막는 잠금 카드 → 관통 없이 우회 (카드 간 80px 이상 통로: 자동 정렬 결과와 같은 여유)
    var a24 = { x: 100, y: 100, w: 300, h: 100 }, b24 = { x: 700, y: 100, w: 300, h: 100 }, mid24 = { x: 480, y: 120, w: 100, h: 120, locked: true };
    var g24 = edgePath(a24, b24, [mid24]);
    check('24-1 경로 문자열 생성(출발점 = 오른쪽 포트, 도착점 = 왼쪽 포트)', typeof g24.d === 'string' && g24.d.indexOf('M 400 150') === 0 && /L 700 150$/.test(g24.d), g24.d);
    check('24-2 중간 잠금 카드를 관통하지 않음', crosses24(g24.d, mid24, 0.5) === false, g24.d);
    check('24-3 중간 카드 가장자리를 스치지 않음(16px 여유)', crosses24(g24.d, mid24, -15.5) === false, g24.d);
    // 24-2: 같은 열(위→아래) 사이 카드
    var a24b = { x: 100, y: 100, w: 300, h: 80 }, b24b = { x: 100, y: 500, w: 300, h: 80 }, mid24b = { x: 100, y: 260, w: 300, h: 120 };
    var g24b = edgePath(a24b, b24b, [mid24b]);
    check('24-4 세로 연결 사이 카드도 관통하지 않음', crosses24(g24b.d, mid24b, 0.5) === false, g24b.d);
    // 24-3: 여러 장애물(잠금 카드 2개 + 다른 카드 1개)이 계단식으로 막는 경우
    var a24c = { x: 100, y: 100, w: 300, h: 90 }, b24c = { x: 820, y: 480, w: 300, h: 90 };
    var obs24c = [{ x: 480, y: 40, w: 160, h: 120 }, { x: 480, y: 240, w: 160, h: 120, locked: true }, { x: 720, y: 240, w: 160, h: 120, locked: true }];
    var g24c = edgePath(a24c, b24c, obs24c);
    check('24-5 다중 장애물 경로 관통 없음', obs24c.every(function (r) { return crosses24(g24c.d, r, 0.5) === false; }), g24c.d);
    check('24-5b 다중 장애물 경로도 16px 여유 유지', obs24c.every(function (r) { return crosses24(g24c.d, r, -15.5) === false; }), g24c.d);
    // 24-4: 장애물이 없으면 최단 직선 두절(불필요한 우회 없음)
    var g24d = edgePath({ x: 0, y: 0, w: 300, h: 60 }, { x: 500, y: 0, w: 300, h: 60 }, []);
    check('24-6 장애물 없으면 직선 경로', g24d.d === 'M 300 30 L 324 30 L 476 30 L 500 30', g24d.d);
    // 24-5: 자동 정렬된 다중 프로젝트+잠금 노드 배치와 같은 구조(부모 열 72, 자식 열 540, 잠금 카드가 통로 중간)
    var pa24 = { x: 72, y: 200, w: 300, h: 160 }, ca24 = { x: 540, y: 120, w: 300, h: 60 };
    var lock24 = { x: 520, y: 210, w: 340, h: 70, locked: true };
    var g24e = edgePath(pa24, ca24, [lock24]);
    check('24-7 좌→우 부모·자식 사이 잠금 카드 우회(관통·근접 없음)', crosses24(g24e.d, lock24, 0.5) === false && crosses24(g24e.d, lock24, -15.5) === false, g24e.d);
  } catch (e) {
    check('시나리오 24 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('25', '[25] P4 벤토 오늘 보기 — 모델·원클릭 패치·카드 순서 저장');
  try {
    // 25-1 카드 순서 정규화 · 이동 · 저장
    eq('25-1 normalizeBentoOrder(null) → 기본 4키', normalizeBentoOrder(null), ['focus', 'questions', 'projects', 'upcoming']);
    eq('25-2 중복·모르는 키·누락 보정', normalizeBentoOrder(['upcoming', 'upcoming', 'bogus', 'focus']), ['upcoming', 'focus', 'questions', 'projects']);
    eq('25-3 moveBentoKey +1', moveBentoKey(['focus', 'questions', 'projects', 'upcoming'], 'focus', 1), ['questions', 'focus', 'projects', 'upcoming']);
    eq('25-4 moveBentoKey 경계면 유지', moveBentoKey(['focus', 'questions', 'projects', 'upcoming'], 'focus', -1), ['focus', 'questions', 'projects', 'upcoming']);
    eq('25-5 moveBentoKey 마지막 -1', moveBentoKey(['focus', 'questions', 'projects', 'upcoming'], 'upcoming', -1), ['focus', 'questions', 'upcoming', 'projects']);
    eq('25-6 parseBentoOrder(잘못된 JSON) → 기본', parseBentoOrder('{oops'), ['focus', 'questions', 'projects', 'upcoming']);
    eq('25-7 parseBentoOrder(부분 순서) → 누락 키 덧붙임', parseBentoOrder('["projects","focus"]'), ['projects', 'focus', 'questions', 'upcoming']);
    check('25-8 serializeBentoOrder → parse 왕복', JSON.stringify(parseBentoOrder(serializeBentoOrder(['upcoming', 'projects', 'questions', 'focus']))) === JSON.stringify(['upcoming', 'projects', 'questions', 'focus']));
    var fakeStore25 = { _v: {}, getItem: function (k) { return this._v[k] === undefined ? null : this._v[k]; }, setItem: function (k, v) { this._v[k] = String(v); } };
    eq('25-9 readBentoOrder(빈 저장) → 기본 순서', readBentoOrder(fakeStore25), ['focus', 'questions', 'projects', 'upcoming']);
    check('25-10 writeBentoOrder 저장 후 readBentoOrder 복원', writeBentoOrder(fakeStore25, ['questions', 'focus', 'upcoming', 'projects']) === true && JSON.stringify(readBentoOrder(fakeStore25)) === JSON.stringify(['questions', 'focus', 'upcoming', 'projects']) && fakeStore25._v[BENTO_ORDER_STORAGE_KEY] === '["questions","focus","upcoming","projects"]');
    eq('25-11 storage 접근 불가 시 기본 순서', readBentoOrder(null), ['focus', 'questions', 'projects', 'upcoming']);

    // 25-2 원클릭 패치(미루기 · 오늘로)
    var t25 = toDateStr(NOW); // 2026-12-24
    eq('25-12 단일 마감일이 미래면(12/26) 미루기 없음', bentoPostponePatch({ scheduledAt: t25, dueAt: '2026-12-26' }, t25), {});
    eq('25-13 밀린 마감 → 마감일 내일로', bentoPostponePatch({ dueAt: '2026-12-22', scheduledAt: null }, t25), { dueAt: '2026-12-25' });
    eq('25-14 날짜 없음 → 마감일 내일로', bentoPostponePatch({}, t25), { dueAt: '2026-12-25' });
    eq('25-15 밀린 날짜 오늘로 당기기(단일 마감일)', bentoTodayPatch({ scheduledAt: '2026-12-20', dueAt: '2026-12-22' }, t25), { dueAt: t25 });
    eq('25-16 이미 미래인 마감일은 그대로', bentoTodayPatch({ scheduledAt: '2026-12-20', dueAt: '2026-12-30' }, t25), {});

    // 25-3 질문 대표 선택지
    var pToday25 = bentoQuestionPrimary({ choices: ['오늘', '내일', '이번 주말'] });
    check('25-17 오늘 선택지 → 오늘로 확정', pToday25.isToday === true && pToday25.label === '오늘로 확정' && pToday25.answer === '오늘');
    var pFirst25 = bentoQuestionPrimary({ choices: ['없음', '보험증 챙기기'] });
    check('25-18 오늘 선택지 없음 → 첫 선택지', pFirst25.isToday === false && pFirst25.answer === '없음' && pFirst25.label === '없음');
    var pNone25 = bentoQuestionPrimary({ choices: [] });
    check('25-19 선택지 없음 → 확인', pNone25.answer === '확인' && pNone25.label === '확인');

    // 25-4 시드 모델
    var s25 = freshSeed();
    var st25 = s25.getState();
    var m25 = buildBentoModel(st25, t25, NOW);
    check('25-20 시드 KPI: 오늘 3 · 밀린 0 · 프로젝트 1 · 완료율 0%', m25.kpi.today === 3 && m25.kpi.overdue === 0 && m25.kpi.projects === 1 && m25.kpi.completionPct === 0 && m25.kpi.todayTotal === 3, JSON.stringify(m25.kpi));
    check('25-21 focus 3행(오늘) — 완료+미루기 액션', m25.focus.length === 3 && m25.focus.every(function (r) { return r.kind === 'today' && r.actions.indexOf('complete') !== -1 && r.actions.indexOf('postpone') !== -1; }));
    check('25-22 확인 필요 2건 + 첫 질문 오늘로 확정', m25.questions.length === 2 && m25.questions[0].primary.isToday === true && m25.counts.questions === 2);
    check('25-23 프로젝트 진행률 50% (1/2)', m25.projects.length === 1 && m25.projects[0].pct === 50 && m25.projects[0].done === 1 && m25.projects[0].total === 2);
    check('25-24 오늘 항목은 다가오는 일정에 중복 없음 · 프로토타입 버그 수정은 D-2 로 다가오는 카드', m25.upcoming.length === 1 && m25.upcoming[0].item.title === '프로토타입 버그 수정' && m25.upcoming[0].when === 'D-2' && m25.shopping.length === 0 && m25.notes.length === 0 && m25.counts.upcoming === 1);

    // 25-5 원클릭 완료 · 미루기 → 모델 갱신 + Undo
    var todayRow25 = m25.focus.filter(function (r) { return r.item.title === '운동 30분'; })[0];
    s25.toggleDone(todayRow25.id);
    var m25b = buildBentoModel(s25.getState(), t25, NOW);
    var m25bRow = m25b.focus.filter(function (r) { return r.id === todayRow25.id; })[0];
    check('25-25 완료 → 오늘 2 · 완료율 33% · focus 행은 제자리에 is-done 유지', m25b.kpi.today === 2 && m25b.kpi.completionPct === 33 && m25b.focus.length === 3 && !!m25bRow && m25bRow.item.status === 'done' && m25b.focus.indexOf(m25bRow) === m25.focus.findIndex(function (r) { return r.id === todayRow25.id; }), JSON.stringify(m25b.kpi));
    s25.undo();
    check('25-26 Undo → 상태·모델 원복', s25.getState().items[todayRow25.id].status === 'todo' && buildBentoModel(s25.getState(), t25, NOW).kpi.today === 3);

    var ev25 = m25.focus.filter(function (r) { return r.item.title === '오전 팀 회의'; })[0];
    s25.updateItem(ev25.id, bentoPostponePatch(ev25.item, t25), { label: '내일로 미루기' });
    var m25c = buildBentoModel(s25.getState(), t25, NOW);
    check('25-27 미루기 → 오늘 목록에서 빠지고 마감일 내일', m25c.kpi.today === 2 && s25.getState().items[ev25.id].dueAt === '2026-12-25' && m25c.focus.every(function (r) { return r.id !== ev25.id; }));
    check('25-28 내일로 미룬 항목은 다가오는 일정에 D-1로 나타남', m25c.upcoming.some(function (r) { return r.id === ev25.id && r.when === 'D-1'; }));
    s25.undo();
    check('25-29 Undo → 오늘 3행 원복', buildBentoModel(s25.getState(), t25, NOW).kpi.today === 3);

    // 25-6 AI 질문 원클릭 확정 · 보류
    var qToday25 = m25.questions[0].question;
    var res25 = s25.confirmQuestionToday(qToday25.id);
    var qAfter25 = s25.getState().questions.filter(function (q) { return q.id === qToday25.id; })[0];
    check('25-30 오늘로 확정 → answered + answer 오늘', res25.ok && qAfter25.status === 'answered' && qAfter25.answer === '오늘');
    check('25-31 확정 후 확인 필요 1건', buildBentoModel(s25.getState(), t25, NOW).questions.length === 1);
    s25.undo();
    check('25-32 Undo → 질문 open 원복', s25.getState().questions.filter(function (q) { return q.id === qToday25.id; })[0].status === 'open');
    s25.confirmQuestionToday(qToday25.id);
    s25.snoozeQuestion(qToday25.id, 'tomorrow');
    check('25-33 보류(내일) → snoozed + 확인 필요 목록에서 빠짐', s25.getState().questions.filter(function (q) { return q.id === qToday25.id; })[0].status === 'snoozed' && buildBentoModel(s25.getState(), t25, NOW).questions.length === 1);

    // 25-7 밀린 항목(긴급) + 오늘로 + 장보기 · 메모 행
    var s25d = freshSeed();
    var overdueItem25 = s25d.addItem({ title: '밀린 보고서', dueAt: '2026-12-20' });
    var shop25 = s25d.addItem({ title: '우유 사기', category: 'shopping' });
    var memo25 = s25d.addItem({ title: '아이디어 메모', type: 'note', category: 'idea' });
    var m25d = buildBentoModel(s25d.getState(), t25, NOW);
    var od25 = m25d.focus.filter(function (r) { return r.id === overdueItem25.id; })[0];
    check('25-34 기한 초과 → 기한 초과 행(오늘로·내일로·완료) + KPI', !!od25 && od25.kind === 'overdue' && od25.badge === '기한 초과' && od25.actions.indexOf('today') !== -1 && od25.actions.indexOf('postpone') !== -1 && m25d.kpi.overdue === 1 && od25.when === '4일 지남', JSON.stringify(od25 && { badge: od25.badge, when: od25.when, actions: od25.actions }));
    check('25-35 장보기·메모 → 다가오는 카드 행', m25d.shopping.length === 1 && m25d.shopping[0].id === shop25.id && m25d.notes.length === 1 && m25d.notes[0].id === memo25.id && m25d.counts.upcoming === 3);
    s25d.updateItem(overdueItem25.id, bentoTodayPatch(overdueItem25, t25), { label: '오늘로 당기기' });
    var m25e = buildBentoModel(s25d.getState(), t25, NOW);
    check('25-36 밀린 항목 오늘로 → overdue 0 · 오늘 4 · focus는 오늘 행', m25e.kpi.overdue === 0 && m25e.kpi.today === 4 && m25e.focus.some(function (r) { return r.id === overdueItem25.id && r.kind === 'today'; }));

    // 25-8 마감 지난 항목 질문 → 오늘로 확정 시 choiceActions + 마감일 오늘
    var s25f = freshSeed();
    var odItem25 = s25f.addItem({ title: '지난 마감 과제', dueAt: '2026-12-22' });
    var qg25 = generateLocalQuestionCandidates(s25f.getState(), NOW).filter(function (c) { return c.linkedItemId === odItem25.id; })[0];
    var q25f = s25f.addQuestion(qg25);
    var r25f = s25f.confirmQuestionToday(q25f.id);
    var it25f = s25f.getState().items[odItem25.id];
    check('25-37 마감 지난 질문 오늘로 확정 → 답변 + 마감일 오늘', r25f.ok && r25f.answer === '오늘 하기로 옮기기' && it25f.dueAt === t25 && s25f.getState().questions.filter(function (q) { return q.id === q25f.id; })[0].status === 'answered');
  } catch (e) {
    check('시나리오 25 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('26', '[26] P5 — 단일 마감일 · 제자리 완료 유지 · 통합 알림함 모델 · 카드 레이아웃 저장');
  try {
    // 26-1 단일 마감일 폴백
    var t26 = toDateStr(NOW);
    eq('26-1 effectiveDueAt: dueAt 우선', effectiveDueAt({ dueAt: '2026-12-30', scheduledAt: '2026-12-24' }), '2026-12-30');
    eq('26-2 effectiveDueAt: dueAt 비면 scheduledAt 폴백', effectiveDueAt({ dueAt: null, scheduledAt: '2026-12-24' }), '2026-12-24');
    eq('26-3 effectiveDueAt: 둘 다 없으면 null', effectiveDueAt({}), null);

    // 26-2 좌측 수동 순서
    var ord26 = sortByLeftOrder([{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['c', 'a']);
    eq('26-4 sortByLeftOrder: 지정 순서 우선 + 나머지는 원래 순서', ord26.map(function (x) { return x.id; }).join(','), 'c,a,b');

    // 26-3 시간순 모델 — 완료해도 제자리 유지 · scheduledAt 폴백 · dueAt 우선
    var s26 = freshSeed();
    var m26a = pcExecutionModel(s26.getState(), t26);
    eq('26-5 시드 시간순: 오늘 3 (dueAt 우선으로 프로토타입 버그 수정은 D-2 upcoming)', m26a.today.length + '/' + m26a.upcoming.length, '3/1');
    var ev26 = m26a.today.filter(function (i) { return i.title === '오전 팀 회의'; })[0];
    var todayIds26 = m26a.today.map(function (i) { return i.id; });
    s26.toggleDone(ev26.id);
    var m26b = pcExecutionModel(s26.getState(), t26);
    check('26-6 일정(event) 완료해도 오늘 섹션 제자리 유지(사라지지 않음)', m26b.today.some(function (i) { return i.id === ev26.id && i.status === 'done'; }) && m26b.today.map(function (i) { return i.id; }).join(',') === todayIds26.join(','));
    s26.toggleDone(ev26.id);
    check('26-7 완료 해제(재클릭) → todo 복원', s26.getState().items[ev26.id].status === 'todo');
    var oldSched26 = s26.addItem({ title: '구 예정일만', scheduledAt: t26 });
    var m26c = pcExecutionModel(s26.getState(), t26);
    check('26-8 scheduledAt 만 있는 기존 항목도 오늘 보기 판정에 포함(폴백)', m26c.today.some(function (i) { return i.id === oldSched26.id; }));

    // 26-4 통합 알림함 모델 — 두 탭 · 최대 3개 선택지 · 반응 즉시 제거
    var s26n = freshSeed();
    var notif26 = buildNotificationModel(s26n.getState(), t26, NOW);
    eq('26-9 시드 확인 필요 2건 · 전체 2건', notif26.counts.due + '/' + notif26.counts.total, '2/2');
    check('26-10 알림 항목에 작업명(itemTitle) · 짧은 질문 · 선택지 최대 3개', notif26.due.every(function (e) { return !!e.itemTitle && typeof e.text === 'string' && e.text.length > 0 && e.choices.length >= 1 && e.choices.length <= 3; }));
    var qLink26 = s26n.addItem({ title: '선택지 연결 작업', dueAt: t26 });
    var longQ26 = s26n.addQuestion({ text: '선택지가 많은 질문?', choices: ['첫째', '둘째', '셋째', '넷째', '다섯째'], linkedItemId: qLink26.id });
    var notif26b = buildNotificationModel(s26n.getState(), t26, NOW);
    var longE26 = notif26b.due.filter(function (e) { return e.id === longQ26.id; })[0];
    check('26-11 주요 답변 선택지는 최대 3개로 제한', !!longE26 && longE26.choices.length === 3 && longE26.choices.join(',') === '첫째,둘째,셋째');
    var firstQ26 = notif26.due[0];
    s26n.answerQuestion(firstQ26.id, firstQ26.choices[0]);
    var notif26c = buildNotificationModel(s26n.getState(), t26, NOW);
    check('26-12 답변하면 확인 필요에서 즉시 사라지고 전체 알림에는 답변함으로 남음', notif26c.due.every(function (e) { return e.id !== firstQ26.id; }) && notif26c.all.some(function (e) { return e.id === firstQ26.id && e.status === 'answered'; }));
    var snoozeQ26 = notif26c.due[0];
    s26n.snoozeQuestion(snoozeQ26.id, 'tomorrow');
    var notif26d = buildNotificationModel(s26n.getState(), t26, NOW);
    check('26-13 나중에 답하기 보류 → 확인 필요에서 빠지고 전체에 나중에로 남음', notif26d.due.every(function (e) { return e.id !== snoozeQ26.id; }) && notif26d.all.some(function (e) { return e.id === snoozeQ26.id && e.status === 'snoozed'; }));
    var seedQ26 = s26n.getState().questions.filter(function (q) { return q.id === notif26.due[0].id; })[0];
    check('26-14 시드 질문은 짧은 한 문장 · 준비물/기술 문구 없음', !!seedQ26 && !/[\n]/.test(seedQ26.text) && !/AI|로컬|규칙|준비물|챙길/.test(seedQ26.text));

    // 26-5 벤토 카드 레이아웃 localStorage 저장/복원
    var layStore26 = { _v: {}, getItem: function (k) { return this._v[k] === undefined ? null : this._v[k]; }, setItem: function (k, v) { this._v[k] = String(v); } };
    eq('26-15 readBentoLayout(빈 저장) → 빈 객체', JSON.stringify(readBentoLayout(layStore26)), '{}');
    check('26-16 writeBentoLayout 저장 후 복원(span 2 · height)', writeBentoLayout(layStore26, { focus: { span: 2, height: 420 }, questions: { span: 1, height: 99999 } }) === true && readBentoLayout(layStore26).focus.span === 2 && readBentoLayout(layStore26).focus.height === 420 && readBentoLayout(layStore26).questions.height === 1200);
    eq('26-17 normalizeBentoLayout: 모르는 키·잘못된 값 제거', JSON.stringify(normalizeBentoLayout({ bogus: { span: 2 }, focus: { span: 3, height: 10 } })), '{}');
  } catch (e) {
    check('시나리오 26 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('27', '[27] P6 — 벤토 카드별 빠른 추가(+추가) · 상단바 sticky 정적 확인 준비');
  try {
    var t27 = toDateStr(NOW);
    var s27 = freshSeed();
    var before27 = Object.keys(s27.getState().items).length;
    var qFocus27 = applyQuickAddInput(s27, 'focus', '은행 잔고 확인', NOW);
    var itFocus27 = qFocus27.items[0];
    check('27-1 긴급·오늘 할 일 빠른 추가: 날짜 없으면 dueAt = 오늘', !!itFocus27 && itFocus27.dueAt === t27 && itFocus27.scheduledAt === null, itFocus27 ? JSON.stringify({ dueAt: itFocus27.dueAt, cat: itFocus27.category }) : 'none');
    check('27-2 빠른 추가도 NLP 규칙대로 캔버스 노드 자동 배치', !!itFocus27 && Object.values(s27.getState().canvas.nodes).some(function (n) { return n.itemId === itFocus27.id; }));
    var qDate27 = applyQuickAddInput(s27, 'focus', '내일 병원 예약', NOW);
    var itDate27 = qDate27.items[0];
    check('27-3 자연어로 다른 날짜를 적으면 그 해석 우선(마감일 내일 · 시작일 없음)', !!itDate27 && itDate27.dueAt === '2026-12-25' && itDate27.scheduledAt === null, itDate27 ? JSON.stringify({ s: itDate27.scheduledAt, d: itDate27.dueAt }) : 'none');
    var qProj27 = applyQuickAddInput(s27, 'projects', '마케팅 캠페인 기획', NOW);
    var itProj27 = qProj27.items[0];
    var bm27 = buildBentoModel(s27.getState(), t27, NOW);
    check('27-4 진행 중 프로젝트 빠른 추가: category project + 카드·KPI 프로젝트 목록에 즉시 반영', !!itProj27 && itProj27.category === 'project' && bm27.projects.some(function (p) { return p.item.id === itProj27.id; }) && pcExecutionModel(s27.getState(), t27).projects.some(function (p) { return p.id === itProj27.id; }));
    var qShop27 = applyQuickAddInput(s27, 'upcoming', '우유 떨어짐', NOW);
    var itShop27 = qShop27.items[0];
    var bm27b = buildBentoModel(s27.getState(), t27, NOW);
    check('27-5 다가오는 일정·장보기 빠른 추가: 날짜 없으면 장보기로 들어가 카드에 즉시 표시', !!itShop27 && itShop27.category === 'shopping' && itShop27.title === '우유 사기' && bm27b.shopping.some(function (r) { return r.id === itShop27.id; }));
    var qUp27 = applyQuickAddInput(s27, 'upcoming', '12월 30일 보고서 마감', NOW);
    var itUp27 = qUp27.items[0];
    var bm27c = buildBentoModel(s27.getState(), t27, NOW);
    check('27-6 자연어 날짜가 있으면 일정으로 해석되어 다가오는 일정 카드에 표시', !!itUp27 && itUp27.dueAt === '2026-12-30' && bm27c.upcoming.some(function (r) { return r.id === itUp27.id; }), itUp27 ? JSON.stringify({ dueAt: itUp27.dueAt, cat: itUp27.category }) : 'none');
    var after27 = Object.keys(s27.getState().items).length;
    var s27u = freshSeed();
    var b27u = Object.keys(s27u.getState().items).length;
    applyQuickAddInput(s27u, 'focus', '새 할 일 하나 추가', NOW);
    var mid27u = Object.keys(s27u.getState().items).length;
    s27u.undo();
    check('27-7 빠른 추가 1회 = Undo 1단계로 되돌림', after27 === before27 + 5 && mid27u === b27u + 1 && Object.keys(s27u.getState().items).length === b27u);
    eq('27-8 짧은 제목 중복은 확인 대기(pendingConfirm)', applyQuickAddInput(freshSeed(), 'focus', '운동 30분', NOW).pendingConfirm.length, 1);
  } catch (e) {
    check('시나리오 27 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('28', '[28] PLAN.P Graphite & Olive — 포스트잇 모델·색상·크기·부착 / 체크리스트↔작업 변환 / 자동 정렬 최소 간격·결정성');
  try {
    // ---- 28-1 포스트잇 기본값·팔레트 ----
    var s28 = freshEmpty();
    var st28 = s28.addSticky({ x: 100, y: 120 });
    check('28-1 새 포스트잇: 기본 연한 라임·240×180·고유 id·빈 체크리스트', st28.color === 'lime' && st28.w === 240 && st28.h === 180 && !!st28.id && Array.isArray(st28.items) && st28.items.length === 0);
    eq('28-2 5색 팔레트 키(lime/amber/rose/sage/charcoal)', Object.keys(STICKY_COLORS).join(','), 'lime,amber,rose,sage,charcoal');
    check('28-3 팔레트 색상값(배경·테두리·텍스트)', STICKY_COLORS.lime.bg === '#F5FFC7' && STICKY_COLORS.lime.border === '#6E8F24' && STICKY_COLORS.lime.text === '#1A2E05' && STICKY_COLORS.amber.bg === '#383126' && STICKY_COLORS.rose.bg === '#382C32' && STICKY_COLORS.sage.bg === '#29362F' && STICKY_COLORS.charcoal.bg === '#292929');
    s28.setStickyColor(st28.id, 'amber');
    eq('28-4 색상 변경 즉시 반영·자동 저장(state)', s28.getState().stickies[st28.id].color, 'amber');
    s28.setStickyColor(st28.id, 'not-a-color');
    eq('28-5 알 수 없는 색상은 무시', s28.getState().stickies[st28.id].color, 'amber');
    s28.undo();
    eq('28-6 색상 변경 Undo 복원', s28.getState().stickies[st28.id].color, 'lime');

    // ---- 28-7 체크리스트 항목: 빈 값 금지·연속 추가·완료·순서·삭제 ----
    var addEmpty = s28.addStickyItem(st28.id, '   ');
    check('28-7 빈 항목은 저장하지 않음', addEmpty.ok === false && s28.getState().stickies[st28.id].items.length === 0);
    var si1 = s28.addStickyItem(st28.id, '아이디어 A').item;
    var si2 = s28.addStickyItem(st28.id, '아이디어 B').item;
    var si3 = s28.addStickyItem(st28.id, '아이디어 C').item;
    check('28-8 항목 추가·순서 보존', s28.getState().stickies[st28.id].items.map(function (x) { return x.title; }).join(',') === '아이디어 A,아이디어 B,아이디어 C');
    s28.toggleStickyItem(st28.id, si2.id);
    check('28-9 항목 완료 체크', s28.getState().stickies[st28.id].items.filter(function (x) { return x.id === si2.id; })[0].done === true);
    var reo = s28.reorderStickyItem(st28.id, si3.id, si1.id);
    check('28-10 항목 드래그 순서 변경(C를 A 앞으로)', reo.ok && reo.changed && s28.getState().stickies[st28.id].items.map(function (x) { return x.title; }).join(',') === '아이디어 C,아이디어 A,아이디어 B');
    s28.updateStickyItem(st28.id, si1.id, { title: '아이디어 A (수정)' });
    eq('28-11 항목 제목 편집', s28.getState().stickies[st28.id].items.filter(function (x) { return x.id === si1.id; })[0].title, '아이디어 A (수정)');
    s28.removeStickyItem(st28.id, si2.id);
    check('28-12 항목 삭제', s28.getState().stickies[st28.id].items.length === 2 && !s28.getState().stickies[st28.id].items.some(function (x) { return x.id === si2.id; }));
    s28.undo();
    check('28-13 항목 삭제 Undo 복원', s28.getState().stickies[st28.id].items.length === 3);

    // ---- 28-14 포스트잇 항목은 진행률·오늘 할 일·기한 초과·알림 집계에서 제외 ----
    var p28 = s28.addItem({ title: '프로젝트 P', category: 'work' });
    var c28a = s28.addSubtask(p28.id, '하위 1').item;
    var c28b = s28.addSubtask(p28.id, '하위 2').item;
    var progBefore = getProgress(s28.getState(), p28.id);
    var countsBefore = getSummaryCounts(s28.getState(), '2026-12-24');
    var stInput = s28.addStickyItem(st28.id, '오늘 할 일 같지만 메모');
    s28.updateStickyItem(st28.id, stInput.item.id, { done: true });
    var progAfterMemo = getProgress(s28.getState(), p28.id);
    var countsAfterMemo = getSummaryCounts(s28.getState(), '2026-12-24');
    check('28-14 포스트잇 항목은 프로젝트 진행률·오늘/마감 집계에 영향 없음', progAfterMemo.total === progBefore.total && progAfterMemo.done === progBefore.done && JSON.stringify(countsAfterMemo) === JSON.stringify(countsBefore));
    eq('28-15 getProgress 는 leaf 2개 기준(1/2 아님)', progBefore.total + '/' + progBefore.done, '2/0');

    // ---- 28-16 포스트잇 항목 → 작업 노드 (같은 id 보존, 색상 비상속) ----
    var sconv = freshEmpty();
    var stc = sconv.addSticky({ x: 0, y: 0 });
    var memoItem = sconv.addStickyItem(stc.id, '디자인 검토').item;
    var conv = sconv.stickyItemToTask(stc.id, memoItem.id, 640, 320);
    check('28-16 포스트잇 항목 → 작업 노드: 같은 id·작업 생성·노드 배치·포스트잇에서 제거', conv.ok && conv.item.id === memoItem.id && !!sconv.getState().items[memoItem.id] && Object.values(sconv.getState().canvas.nodes).some(function (n) { return n.itemId === memoItem.id && n.x === 640 && n.y === 320; }) && sconv.getState().stickies[stc.id].items.length === 0);
    check('28-17 일반 작업 노드로 전환(색상 속성 없음·기본 차콜은 CSS)', sconv.getState().items[memoItem.id].type === 'task' && sconv.getState().items[memoItem.id].color === undefined && sconv.getState().items[memoItem.id].category === 'life');
    var dupConv = sconv.stickyItemToTask(stc.id, memoItem.id, 0, 0);
    check('28-18 같은 항목 중복 변환 차단', dupConv.ok === false);
    sconv.undo();
    check('28-19 변환 Undo → 포스트잇 항목 복원·작업/노드 제거', !sconv.getState().items[memoItem.id] && sconv.getState().stickies[stc.id].items.some(function (x) { return x.id === memoItem.id; }) && Object.values(sconv.getState().canvas.nodes).length === 0);
    sconv.redo();
    check('28-20 변환 Redo', !!sconv.getState().items[memoItem.id]);

    // ---- 28-21 포스트잇 항목 → 프로젝트 내부 체크리스트 (노드 없음·진행률 반영) ----
    var sconv2 = freshEmpty();
    var pc = sconv2.addItem({ title: '출시 프로젝트', category: 'work' });
    var pc1 = sconv2.addSubtask(pc.id, '기존 하위').item;
    var st2 = sconv2.addSticky({ x: 0, y: 0 });
    var sItem = sconv2.addStickyItem(st2.id, '공지 작성').item;
    var toProj = sconv2.stickyItemToTask(st2.id, sItem.id, 0, 0, { parentItemId: pc.id });
    check('28-21 포스트잇 → 프로젝트 체크리스트: 같은 id·parent_child 엣지·캔버스 노드 없음', toProj.ok && sconv2.getState().items[sItem.id] && getChildrenIds(sconv2.getState(), pc.id).indexOf(sItem.id) !== -1 && !Object.values(sconv2.getState().canvas.nodes).some(function (n) { return n.itemId === sItem.id; }));
    eq('28-22 프로젝트 진행률 0/2', getProgress(sconv2.getState(), pc.id).total + '/' + getProgress(sconv2.getState(), pc.id).done, '2/0');

    // ---- 28-23 작업 노드 → 포스트잇 항목 (데이터 보존·집계 제외·복원) ----
    var sconv3 = freshEmpty();
    var p3 = sconv3.addItem({ title: '프로젝트 Q', category: 'work' });
    var kid = sconv3.addSubtask(p3.id, '상세 작업', { memo: '중요 메모', dueAt: '2026-12-30', important: true, category: 'work' }).item;
    var kidOther = sconv3.addSubtask(p3.id, '남는 작업').item;
    sconv3.placeOnCanvas(kid.id, 500, 200);
    var st3 = sconv3.addSticky({ x: 900, y: 100 });
    var before3 = getProgress(sconv3.getState(), p3.id);
    var putRes = sconv3.taskToSticky(kid.id, st3.id);
    var after3 = getProgress(sconv3.getState(), p3.id);
    check('28-23 작업 → 포스트잇: itemData 보관·작업/노드/연결 정리·포스트잇 항목 추가', putRes.ok && !sconv3.getState().items[kid.id] && !Object.values(sconv3.getState().canvas.nodes).some(function (n) { return n.itemId === kid.id; }) && sconv3.getState().stickies[st3.id].items[0].id === kid.id && sconv3.getState().stickies[st3.id].items[0].itemData.memo === '중요 메모' && sconv3.getState().stickies[st3.id].items[0].itemData.important === true && sconv3.getState().stickies[st3.id].items[0].itemData.dueAt === '2026-12-30');
    check('28-24 작업 → 포스트잇 후 프로젝트 진행률에서 제외(2→1개)', before3.total === 2 && after3.total === 1 && !!sconv3.getState().items[kidOther.id]);
    var back3 = sconv3.stickyItemToTask(st3.id, kid.id, 500, 200, { parentItemId: p3.id });
    var it3 = sconv3.getState().items[kid.id];
    check('28-25 포스트잇 → 다시 작업: 기존 정보 복원(메모·마감·중요·같은 id·상위 연결)', back3.ok && it3.memo === '중요 메모' && it3.dueAt === '2026-12-30' && it3.important === true && it3.id === kid.id && getChildrenIds(sconv3.getState(), p3.id).indexOf(kid.id) !== -1);
    // 완료 상태 보존
    var kid2 = sconv3.addSubtask(p3.id, '완료된 작업').item;
    sconv3.toggleDone(kid2.id);
    sconv3.taskToSticky(kid2.id, st3.id);
    check('28-26 완료된 작업 → 포스트잇 항목 done=true', sconv3.getState().stickies[st3.id].items.filter(function (x) { return x.id === kid2.id; })[0].done === true);
    sconv3.stickyItemToTask(st3.id, kid2.id, 100, 100, { parentItemId: p3.id });
    eq('28-27 포스트잇 → 작업 복원 시 완료 상태 유지', sconv3.getState().items[kid2.id].status, 'done');
    // 하위 작업 있는 프로젝트는 이동 금지
    var st3b = sconv3.addSticky({ x: 10, y: 10 });
    var forbid = sconv3.taskToSticky(p3.id, st3b.id);
    check('28-28 하위 작업이 있는 프로젝트는 포스트잇으로 옮길 수 없음', forbid.ok === false && !!sconv3.getState().items[p3.id] && sconv3.getState().stickies[st3b.id].items.length === 0);

    // ---- 28-29 노드 → 프로젝트 체크리스트 / 연결 해제 / 삭제 구분 ----
    var s5 = freshEmpty();
    var P5 = s5.addItem({ title: '프로젝트 R', category: 'work' });
    var ch1 = s5.addSubtask(P5.id, '하위 A').item;
    var ch2 = s5.addSubtask(P5.id, '하위 B').item;
    var nP5 = s5.placeOnCanvas(P5.id, 72, 72);
    var n1 = s5.placeOnCanvas(ch1.id, 560, 72);
    var n2 = s5.placeOnCanvas(ch2.id, 560, 300);
    var prog5 = getProgress(s5.getState(), P5.id);
    var toCl = s5.nodeToChecklist(n1.id, P5.id);
    check('28-29 작업 노드 → 프로젝트 내부 체크리스트: 노드만 제거·같은 id 유지·연결 유지·진행률 불변', toCl.ok && !s5.getState().canvas.nodes[n1.id] && !!s5.getState().items[ch1.id] && getChildrenIds(s5.getState(), P5.id).indexOf(ch1.id) !== -1 && getProgress(s5.getState(), P5.id).total === prog5.total && getProgress(s5.getState(), P5.id).done === prog5.done);
    var n1again = s5.placeOnCanvas(ch1.id, 800, 500);
    check('28-30 내부 체크리스트 → 다시 노드(placeOnCanvas): 같은 item·엣지 유지·새 노드', !!n1again && n1again.itemId === ch1.id && getParentIds(s5.getState(), ch1.id).indexOf(P5.id) !== -1);
    var det = s5.detachItems([ch2.id]);
    check('28-31 연결 해제: 상위 엣지만 제거·작업/노드 유지', det.ok && det.changed && !!s5.getState().items[ch2.id] && !!s5.getState().canvas.nodes[n2.id] && getParentIds(s5.getState(), ch2.id).length === 0);
    eq('28-32 연결 해제 후 프로젝트 진행률 1개만 집계', getProgress(s5.getState(), P5.id).total, 1);
    s5.undo();
    check('28-33 연결 해제 Undo', getParentIds(s5.getState(), ch2.id).indexOf(P5.id) !== -1);
    // 삭제한 하위 작업 노드가 체크리스트로 되살아나지 않는다
    s5.deleteItems([ch2.id], { label: '삭제' });
    var stillChecklist = getChildrenIds(s5.getState(), P5.id).some(function (cid) { return cid === ch2.id; }) || !!s5.getState().items[ch2.id];
    check('28-34 삭제한 작업은 데이터·엣지·노드 모두 제거 → 체크리스트로 되살아나지 않음', !stillChecklist && !s5.getState().canvas.nodes[n2.id] && !s5.getState().edges.some(function (e) { return e.from === ch2.id || e.to === ch2.id; }));
    s5.undo();
    check('28-35 삭제 Undo 복원', !!s5.getState().items[ch2.id] && !!s5.getState().canvas.nodes[n2.id]);
    // 프로젝트 삭제(withDescendants) → 하위까지 함께 삭제, Undo 복원
    s5.deleteItems([P5.id], { withDescendants: true });
    check('28-36 프로젝트 노드 삭제(withDescendants): 하위 작업·노드까지 정리', !s5.getState().items[P5.id] && !s5.getState().items[ch1.id] && Object.keys(s5.getState().canvas.nodes).length === 0);
    s5.undo();
    check('28-37 프로젝트 삭제 Undo → 전체 복원', !!s5.getState().items[P5.id] && !!s5.getState().items[ch1.id] && Object.keys(s5.getState().canvas.nodes).length === 3);

    // ---- 28-38 포스트잇 부착·이동·보존·크기 ----
    var s6 = freshEmpty();
    var P6 = s6.addItem({ title: '프로젝트 S', category: 'work' });
    var nP6 = s6.placeOnCanvas(P6.id, 200, 150);
    var sA = s6.addSticky({ x: 600, y: 150 });
    var sB = s6.addSticky({ x: 40, y: 40 });
    s6.attachSticky(sA.id, nP6.id);
    check('28-38 부착: attachedNodeId·상대 위치(relX/relY) 저장', s6.getState().stickies[sA.id].attachedNodeId === nP6.id && s6.getState().stickies[sA.id].relX === 400 && s6.getState().stickies[sA.id].relY === 0);
    s6.moveNode(nP6.id, 260, 190);
    check('28-39 부모 노드 이동 → 부착 포스트잇 같은 델타로 함께 이동·상대 위치 유지', s6.getState().stickies[sA.id].x === 660 && s6.getState().stickies[sA.id].y === 190 && s6.getState().stickies[sA.id].relX === 400 && s6.getState().stickies[sA.id].relY === 0);
    s6.moveNodes([{ nodeId: nP6.id, x: 210, y: 160 }]);
    check('28-40 moveNodes(다중 드래그)도 부착 포스트잇 이동', s6.getState().stickies[sA.id].x === 610 && s6.getState().stickies[sA.id].y === 160);
    s6.removeNodesFromCanvas([nP6.id]);
    check('28-41 부모 노드 제거/삭제 시 포스트잇은 삭제하지 않고 독립 포스트잇으로 보존', !!s6.getState().stickies[sA.id] && s6.getState().stickies[sA.id].attachedNodeId === null);
    check('28-42 독립 포스트잇도 자동 정렬로 빈 공간에 정렬된다(r16)', (function () { s6.autoArrange(); var q = s6.getState().stickies[sB.id]; return (q.x + ',' + q.y) !== '40,40'; })());
    s6.resizeSticky(sA.id, { w: 50, h: 20 });
    check('28-43 리사이즈 최소 크기 보장(180×120)', s6.getState().stickies[sA.id].w === 180 && s6.getState().stickies[sA.id].h === 120);
    s6.resizeSticky(sA.id, { w: 360, h: 280, x: 100, y: 80 });
    check('28-44 리사이즈 적용(위치·크기)', s6.getState().stickies[sA.id].w === 360 && s6.getState().stickies[sA.id].h === 280 && s6.getState().stickies[sA.id].x === 100);
    s6.undo();
    check('28-45 리사이즈 Undo 지원', s6.getState().stickies[sA.id].w === 180 && s6.getState().stickies[sA.id].h === 120);
    s6.deleteSticky(sB.id);
    check('28-46 포스트잇 삭제', !s6.getState().stickies[sB.id]);
    s6.undo();
    check('28-47 포스트잇 삭제 Undo', !!s6.getState().stickies[sB.id]);
    // 부착된 노드 삭제(deleteItems) → 포스트잇 보존
    var s6b = freshEmpty();
    var T6 = s6b.addItem({ title: '작업 T' });
    var nT6 = s6b.placeOnCanvas(T6.id, 100, 100);
    var sC = s6b.addSticky({ x: 420, y: 100 });
    s6b.attachSticky(sC.id, nT6.id);
    s6b.deleteItems([T6.id]);
    check('28-48 부모 작업 데이터 삭제 시에도 포스트잇은 독립 보존(메모 손실 방지)', !!s6b.getState().stickies[sC.id] && s6b.getState().stickies[sC.id].attachedNodeId === null);

    // ---- 28-49 자동 정렬: 최소 간격(160/80/240/100) · 실제 크기 · 잠금 · 결정적 · 포스트잇 충돌 ----
    var sL = freshEmpty();
    var PA = sL.addItem({ title: 'LA', category: 'project' });
    var la1 = sL.addSubtask(PA.id, 'LA-1').item;
    var la2 = sL.addSubtask(PA.id, 'LA-2').item;
    var PB = sL.addItem({ title: 'LB', category: 'project' });
    var lb1 = sL.addSubtask(PB.id, 'LB-1').item;
    var IND = sL.addItem({ title: '독립 1' });
    var IND2 = sL.addItem({ title: '독립 2' });
    var nA = sL.placeOnCanvas(PA.id, 10, 10).id;
    var na1 = sL.placeOnCanvas(la1.id, 900, 900).id;
    var na2 = sL.placeOnCanvas(la2.id, 1300, 100).id;
    var nB = sL.placeOnCanvas(PB.id, 700, 700).id;
    var nb1 = sL.placeOnCanvas(lb1.id, 200, 500).id;
    var nI = sL.placeOnCanvas(IND.id, 300, 300).id;
    var nI2 = sL.placeOnCanvas(IND2.id, 500, 500).id;
    var sizesL = {}; sizesL[nA] = { w: 336, h: 90 }; sizesL[na1] = { w: 300, h: 120 }; sizesL[na2] = { w: 300, h: 80 };
    sizesL[nB] = { w: 336, h: 70 }; sizesL[nb1] = { w: 300, h: 60 }; sizesL[nI] = { w: 300, h: 60 }; sizesL[nI2] = { w: 300, h: 100 };
    // 부착 포스트잇(노드 A에 오른쪽 360/0), 독립 포스트잇
    var stAtt = sL.addSticky({ x: 346, y: 10, w: 240, h: 180 });
    sL.attachSticky(stAtt.id, nA);
    var stInd = sL.addSticky({ x: 60, y: 500, w: 240, h: 150 });
    var stickySizesL = {}; stickySizesL[stAtt.id] = { w: 240, h: 180 }; stickySizesL[stInd.id] = { w: 240, h: 150 };
    var resL = sL.autoArrange({ sizes: sizesL, stickySizes: stickySizesL });
    var nodesL = sL.getState().canvas.nodes;
    function rectL(id) { return { id: id, x: nodesL[id].x, y: nodesL[id].y, w: sizesL[id].w, h: sizesL[id].h }; }
    function hitL(a, b, gap) { var g = gap || 0; return a.x < b.x + b.w + g && a.x + a.w + g > b.x && a.y < b.y + b.h + g && a.y + a.h + g > b.y; }
    var rA = rectL(nA), rA1 = rectL(na1), rA2 = rectL(na2), rB = rectL(nB), rB1 = rectL(nb1), rI = rectL(nI), rI2 = rectL(nI2);
    check('28-49 부모→하위 가로 간격 ≥ 60px(실제 카드 너비 기준)', rA1.x >= rA.x + rA.w + 60 && rA2.x >= rA.x + rA.w + 60, 'A right=' + (rA.x + rA.w) + ' child x=' + rA1.x);
    var kids = [rA1, rA2].sort(function (a, b) { return a.y - b.y; });
    check('28-50 같은 프로젝트 형제 세로 간격 ≥ gapY(24px)', kids[1].y >= kids[0].y + kids[0].h + 24 - 0.01, JSON.stringify(kids));
    check('28-51 모든 노드 겹침 없음(실제 크기)', [rA, rA1, rA2, rB, rB1, rI, rI2].every(function (a, i, arr) { return arr.every(function (b, j) { return i === j || !hitL(a, b, 0); }); }));
    var boxGroup = function (rs) { var x = Math.min.apply(null, rs.map(function (r) { return r.x; })); var y = Math.min.apply(null, rs.map(function (r) { return r.y; })); return { x: x, y: y, w: Math.max.apply(null, rs.map(function (r) { return r.x + r.w; })) - x, h: Math.max.apply(null, rs.map(function (r) { return r.y + r.h; })) - y }; };
    var boxA = boxGroup([rA, rA1, rA2]);
    var boxB = boxGroup([rB, rB1]);
    check('28-52 서로 다른 프로젝트 간격 ≥ 120px', !hitL(boxA, boxB, 119.99), JSON.stringify({ A: boxA, B: boxB }));
    // 2차 명세 6절: 독립 작업은 프로젝트 영역과 분리된 격자 배치(가로·세로 최소 100px, 같은 줄 배치 허용)
    var dxI = Math.max(rI2.x - (rI.x + rI.w), rI.x - (rI2.x + rI2.w));
    var dyI = Math.max(rI2.y - (rI.y + rI.h), rI.y - (rI2.y + rI2.h));
    check('28-53 4차: 독립 작업은 하단 같은 영역(미정) 세로 스택 — 노드 간 12~16px 간격 · 프로젝트와 80px+ 분리', rI.x === rI2.x && Math.abs(rI2.y - (rI.y + rI.h)) >= 12 - 0.01 && Math.abs(rI2.y - (rI.y + rI.h)) <= 16 + 0.01 && !hitL(rI, boxA, 0) && !hitL(rI2, boxB, 0) && Math.min(rI.y, rI2.y) >= Math.max(boxA.y + boxA.h, boxB.y + boxB.h) + 80 - 0.01, JSON.stringify({ I: rI, I2: rI2, A: boxA, B: boxB }));
    // 부착 포스트잇은 부모와 상대 위치 유지 + 함께 이동 / 독립 포스트잇은 제자리
    var stAfterAtt = sL.getState().stickies[stAtt.id], stAfterInd = sL.getState().stickies[stInd.id];
    check('28-54 부착 포스트잇: 부모 노드와 상대 위치 유지하며 함께 이동', stAfterAtt.x === nodesL[nA].x + 336 && stAfterAtt.y === nodesL[nA].y + 0, JSON.stringify({ sticky: [stAfterAtt.x, stAfterAtt.y], node: [nodesL[nA].x, nodesL[nA].y] }));
    var indBoxL = { x: Math.min(rA.x, rB.x, rI.x, rI2.x), y: Math.min(rA.y, rB.y, rI.y, rI2.y), w: 0, h: 0 };
    indBoxL.w = Math.max(rA.x + rA.w, rA1.x + rA1.w, rA2.x + rA2.w, rB.x + rB.w, rB1.x + rB1.w, rI.x + rI.w, rI2.x + rI2.w) - indBoxL.x;
    indBoxL.h = Math.max(rA.y + rA.h, rA1.y + rA1.h, rA2.y + rA2.h, rB.y + rB.h, rB1.y + rB1.h, rI.y + rI.h, rI2.y + rI2.h) - indBoxL.y;
    var indStRectL = { x: stAfterInd.x, y: stAfterInd.y, w: 240, h: 150 };
    check('28-55 r17 독립 포스트잇은 프로젝트 주변의 가까운 빈 공간에 정렬(하단 일괄 나열 아님 · 겹침 없음)', !(stAfterInd.x === 60 && stAfterInd.y === 500) && !hitL(indStRectL, { x: rA.x, y: rA.y, w: rA.w, h: rA.h }, 8) && [rA, rA1, rA2, rB, rB1, rI, rI2].every(function (r) { return !hitL(r, indStRectL, 0); }) && (Math.max(0, indStRectL.x - (indBoxL.x + indBoxL.w), indBoxL.x - (indStRectL.x + indStRectL.w)) <= 480) && (Math.max(0, indStRectL.y - (indBoxL.y + indBoxL.h)) <= 480), JSON.stringify({ sticky: [stAfterInd.x, stAfterInd.y], box: indBoxL }));
    var attRect = { x: stAfterAtt.x, y: stAfterAtt.y, w: 240, h: 180 };
    check('28-56 자동 정렬 결과 일반 노드가 부착 포스트잇 외곽과 겹치지 않음', [rA, rA1, rA2, rB, rB1, rI, rI2].every(function (r) { return !hitL(r, attRect, 0); }), JSON.stringify(attRect));
    check('28-57 독립 포스트잇 외곽과도 일반 노드 겹침 없음', [rA, rA1, rA2, rB, rB1, rI, rI2].every(function (r) { return !hitL(r, { x: stAfterInd.x, y: stAfterInd.y, w: 240, h: 150 }, 0); }));
    // 결정적: 반복 클릭해도 배치 동일
    var snap1 = JSON.stringify(Object.keys(nodesL).sort().map(function (id) { return [id, nodesL[id].x, nodesL[id].y]; }));
    sL.autoArrange({ sizes: sizesL, stickySizes: stickySizesL });
    var snap2 = JSON.stringify(Object.keys(sL.getState().canvas.nodes).sort().map(function (id) { var n = sL.getState().canvas.nodes[id]; return [id, n.x, n.y]; }));
    check('28-58 자동 정렬 반복 실행 시 배치 결정적(동일 좌표)', snap1 === snap2);
    // 잠금 노드는 이동하지 않고 장애물로 회피
    var sL2 = freshEmpty();
    var P = sL2.addItem({ title: 'LP', category: 'project' });
    var a = sL2.addSubtask(P.id, 'LP-a').item;
    var b = sL2.addSubtask(P.id, 'LP-b').item;
    var nP2 = sL2.placeOnCanvas(P.id, 100, 100).id;
    var na2b = sL2.placeOnCanvas(a.id, 600, 100).id;
    var nb2 = sL2.placeOnCanvas(b.id, 600, 400).id;
    sL2.setNodeLocked(na2b, true);
    var indP = sL2.addItem({ title: '독립 L' });
    var nInd = sL2.placeOnCanvas(indP.id, 160, 700).id;
    var rLock = sL2.autoArrange({ sizes: {} });
    var afterL2 = sL2.getState().canvas.nodes;
    check('28-59 잠금 노드 위치 보존 + skipped', afterL2[na2b].x === 600 && afterL2[na2b].y === 100 && rLock.skipped.indexOf(na2b) !== -1);
    check('28-60 잠금 노드를 장애물로 피해 겹침 없음', !hitL({ x: afterL2[nP2].x, y: afterL2[nP2].y, w: 300, h: 140 }, { x: 600, y: 100, w: 300, h: 140 }, 0) && !hitL({ x: afterL2[nInd].x, y: afterL2[nInd].y, w: 300, h: 140 }, { x: 600, y: 100, w: 300, h: 140 }, 0));
    // 선택 노드만 자동 정렬
    var sL3 = freshEmpty();
    var X = sL3.addItem({ title: 'LX', category: 'work' });
    var Y = sL3.addItem({ title: 'LY' });
    var Z = sL3.addItem({ title: 'LZ' });
    var nX = sL3.placeOnCanvas(X.id, 10, 10).id;
    var nY = sL3.placeOnCanvas(Y.id, 800, 800).id;
    var nZ = sL3.placeOnCanvas(Z.id, 20, 400).id;
    var only = sL3.autoArrange({ sizes: {}, onlyNodeIds: [nX, nZ] });
    var ns3 = sL3.getState().canvas.nodes;
    check('28-61 선택 노드만 자동 정렬: 선택 밖 노드는 이동하지 않음', ns3[nY].x === 800 && ns3[nY].y === 800 && !!only.moved[nX] && !!only.moved[nZ] && only.moved[nY] === undefined);
    check('28-62 선택 정렬 결과 서로 겹치지 않음+선택 밖 노드와도 겹침 없음', !hitL({ x: ns3[nX].x, y: ns3[nX].y, w: 300, h: 140 }, { x: ns3[nZ].x, y: ns3[nZ].y, w: 300, h: 140 }, 0) && [nX, nZ].every(function (id) { return !hitL({ x: ns3[id].x, y: ns3[id].y, w: 300, h: 140 }, { x: 800, y: 800, w: 300, h: 140 }, 0); }));
    sL3.undo();
    check('28-63 자동 정렬 Undo 복원', sL3.getState().canvas.nodes[nX].x === 10 && sL3.getState().canvas.nodes[nZ].y === 400);

    // ---- 28-64 직각 라운드 연결선(표시용) · 저장/백업/동기화 호환 ----
    check('28-64 roundedPathD: 직각 2회 굴절 경로에 Q 라운딩 · 직선 경로는 그대로', (function () { var d1 = roundedPathD('M 0 0 L 100 0 L 100 100'); var d2 = roundedPathD('M 0 0 L 100 0'); return d1.indexOf('Q 100 0') !== -1 && d2 === 'M 0 0 L 100 0'; })(), roundedPathD('M 0 0 L 100 0 L 100 100'));
    var sExp = freshEmpty();
    var eP = sExp.addItem({ title: '백업 프로젝트', category: 'work' });
    var eC = sExp.addSubtask(eP.id, '백업 하위').item;
    var eNode = sExp.placeOnCanvas(eP.id, 72, 72);
    var eSt = sExp.addSticky({ x: 333, y: 222, w: 300, h: 260, color: 'sage', title: '메모 제목' });
    var eItem = sExp.addStickyItem(eSt.id, '체크 항목').item;
    sExp.toggleStickyItem(eSt.id, eItem.id);
    var expJson = exportStateToJson(sExp.getState(), { now: NOW });
    var parsedExp = parseImportedJson(expJson);
    check('28-65 JSON 내보내기/가져오기에 포스트잇(위치·크기·색상·체크리스트·완료) 보존', parsedExp.ok && parsedExp.state.stickies[eSt.id] && parsedExp.state.stickies[eSt.id].color === 'sage' && parsedExp.state.stickies[eSt.id].w === 300 && parsedExp.state.stickies[eSt.id].h === 260 && parsedExp.state.stickies[eSt.id].title === '메모 제목' && parsedExp.state.stickies[eSt.id].items[0].done === true && parsedExp.state.stickies[eSt.id].items[0].title === '체크 항목');
    var sImp = freshEmpty();
    sImp.importState(parsedExp.state);
    check('28-66 가져오기 후 포스트잇 복원 + Undo 가능', !!sImp.getState().stickies[eSt.id] && sImp.getState().stickies[eSt.id].x === 333);
    var payload = buildSyncPayload(sExp.getState(), { clientId: 'c1', rev: 12345 });
    var roundSync = parseSyncPayload(JSON.stringify(payload));
    check('28-67 sync 페이로드에 stickies 포함·왕복 복원(위치·크기·색상·부착)', roundSync.ok && roundSync.payload.state.stickies[eSt.id].color === 'sage' && roundSync.payload.state.stickies[eSt.id].items.length === 1);
    var sRemote = freshEmpty();
    sRemote.applyRemoteState(roundSync.payload.state, { rev: 12345 });
    check('28-68 원격 동기화 적용 후 포스트잇 복원', !!sRemote.getState().stickies[eSt.id] && sRemote.getState().stickies[eSt.id].h === 260);
    // 구버전 저장본(stickies 없음) 비파괴 호환
    var legacy = createEmptyState();
    delete legacy.stickies;
    var sLegacy = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: legacy });
    sLegacy.loadState(legacy);
    check('28-69 stickies 없는 기존 데이터도 비파괴 호환(빈 객체로 보정)', sLegacy.getState().stickies && Object.keys(sLegacy.getState().stickies).length === 0);
    // 부착 상태 동기화 왕복
    sExp.attachSticky(eSt.id, eNode.id);
    var payload2 = buildSyncPayload(sExp.getState(), { clientId: 'c1', rev: 12346 });
    var round2 = parseSyncPayload(JSON.stringify(payload2));
    check('28-70 부착 관계(attachedNodeId·relX/relY) 동기화 왕복 보존', round2.ok && !!round2.payload.state.stickies[eSt.id].attachedNodeId && round2.payload.state.stickies[eSt.id].relX === 333 - 72, JSON.stringify({ relX: round2.ok ? round2.payload.state.stickies[eSt.id].relX : null }));
  } catch (e) {
    check('시나리오 28 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('29', '[29] 2차 디자인·UX — 글자 크기·보기 필터·접기·복사/붙여넣기·연결 변경·외부 텍스트·자동 정렬');
  try {
    // 29-1 글자 크기 4단계 정규화
    check('29-1 글자 크기 4단계(0.9/1/1.15/1.3)만 허용 · 그 외 기본 1', normalizeUiFontScale(1.15) === 1.15 && normalizeUiFontScale(1.3) === 1.3 && normalizeUiFontScale(2) === 1 && normalizeUiFontScale('x') === 1);
    var sF = freshEmpty();
    check('29-2 setUiFontScale 저장', sF.setUiFontScale(1.3) === 1.3 && sF.getState().settings.uiFontScale === 1.3);

    // 29-3 완료 표시 설정: 기본 dim ↔ pcShowDone 동기화
    check('29-3 완료 표시 기본값 흐리게(dim)', sF.getState().settings.doneDisplay === 'dim');
    sF.setDoneDisplay('hide');
    check('29-4 완료 표시 숨기기 → pcShowDone=false 로 동기화', sF.getState().settings.doneDisplay === 'hide' && sF.getState().settings.pcShowDone === false);
    sF.setDoneDisplay('show');
    check('29-5 완료 표시 모두 표시 → pcShowDone=true', sF.getState().settings.pcShowDone === true);
    sF.setDoneDisplay('dim');

    // 29-6 캔버스 필터 정규화·토글·초기화
    var fDef = normalizeCanvasFilter(null);
    check('29-6 캔버스 필터 기본값(모두 표시 · 조건 필터 꺼짐)', fDef.projects === true && fDef.tasks === true && fDef.stickies === true && fDef.todayOnly === false && fDef.importantOnly === false && fDef.overdueOnly === false);
    sF.updateCanvasFilter({ todayOnly: true, importantOnly: true });
    check('29-7 updateCanvasFilter 부분 갱신 유지', sF.getState().settings.canvasFilter.todayOnly === true && sF.getState().settings.canvasFilter.importantOnly === true && sF.getState().settings.canvasFilter.tasks === true);
    sF.resetCanvasFilter();
    check('29-8 resetCanvasFilter → 기본값 복원 + 완료 표시 dim', sF.getState().settings.canvasFilter.todayOnly === false && sF.getState().settings.doneDisplay === 'dim');

    // 29-9 위젯 배치 저장 · Undo 1단계
    sF.setTodayLayout({ today: { xPct: 5, y: 0, wPct: 40, autoH: true } });
    check('29-9 오늘 보기 위젯 배치(todayLayout) 저장', sF.getState().settings.todayLayout.today.xPct === 5 && sF.getState().settings.todayLayout.today.wPct === 40);
    sF.setTodayLayout({ today: { xPct: 10, y: 20, wPct: 45, h: 300, autoH: false } });
    sF.undo();
    check('29-10 위젯 배치 변경 Undo 1회 복원', sF.getState().settings.todayLayout.today.xPct === 5);

    // 29-11 외부 텍스트 규칙 기반 날짜 인식 (nlp.js)
    var parsed = parseExternalTextLines('- 앱 아이콘 수정\n\n[ ] 모바일 화면 검수\n12월 30일 출시 일정 확인\n내일 치과 예약', { today: '2026-12-28' });
    check('29-11 외부 여러 줄 텍스트: 빈 줄 제외 + 불릿/체크박스 제거', parsed.length === 4 && parsed[0].title === '앱 아이콘 수정' && parsed[1].title === '모바일 화면 검수');
    var dated = parsed[2];
    check('29-12 "12월 30일 출시 일정 확인" → dueAt 2026-12-30 · 제목에서 날짜 문구 제거', dated.dueAt === '2026-12-30' && dated.title === '출시 일정 확인', JSON.stringify(dated));
    check('29-13 "내일 치과 예약" → 2026-12-29 상대 날짜 인식', parsed[3].dueAt === '2026-12-29' && parsed[3].title.indexOf('치과') !== -1, JSON.stringify(parsed[3]));

    // 29-14 복사 페이로드 — 하위 트리·내부 연결 포함, 붙여넣기 새 ID·상대 위치·비겹침·Undo 1번
    var sC = freshEmpty();
    var cP = sC.addItem({ title: '복사 프로젝트', category: 'work' });
    var c1 = sC.addSubtask(cP.id, '자식 1').item;
    var c2 = sC.addSubtask(cP.id, '자식 2').item;
    var nCP = sC.placeOnCanvas(cP.id, 100, 100);
    var nC1 = sC.placeOnCanvas(c1.id, 560, 60);
    var nC2 = sC.placeOnCanvas(c2.id, 560, 300);
    var nOther = sC.placeOnCanvas(sC.addItem({ title: '무관 작업' }).id, 900, 700);
    sC.tryAddEdge(cP.id, sC.getState().items[nOther.itemId].id, 'related');
    var pay = sC.copyPayload([nCP.id], []);
    check('29-14 copyPayload: 선택 노드의 하위 트리 포함 + 내부 parent_child 만 포함', pay.nodes.length === 3 && pay.edges.length === 2, JSON.stringify({ n: pay.nodes.length, e: pay.edges.length }));
    var beforeCount = Object.keys(sC.getState().items).length;
    var pr = sC.pastePayload(pay, { sizes: {} });
    var stC = sC.getState();
    var newRootNode = stC.canvas.nodes[pr.nodeIds[0]];
    check('29-15 pastePayload: 새 ID 복제 + 상대 위치 유지', pr.ok && pr.nodeIds.length === 3 && newRootNode.id !== nCP.id && pr.itemIds.indexOf(cP.id) === -1 && stC.canvas.nodes[pr.nodeIds[1]].x - newRootNode.x === 460 && stC.canvas.nodes[pr.nodeIds[1]].y - newRootNode.y === -40);
    check('29-16 pastePayload: 원본과 겹치지 않게 위치 보정(48px 단계)', newRootNode.x !== 100 || newRootNode.y !== 100);
    check('29-17 pastePayload: 항목 +3 · 연결 +2 (외부 related 연결은 복사되지 않음)', Object.keys(stC.items).length === beforeCount + 3 && stC.edges.length === 1 + 2 + 2, JSON.stringify({ items: Object.keys(stC.items).length, edges: stC.edges.length }));
    sC.undo();
    check('29-18 붙여넣기 Ctrl+Z 1회로 전체 취소', Object.keys(sC.getState().items).length === beforeCount && Object.keys(sC.getState().canvas.nodes).length === 4);

    // 29-19 연결 변경(reparentNodes) — 정상 변경 · 자기 자신/중복/순환 차단
    var sR = freshEmpty();
    var rp = sR.addItem({ title: '상위 P' });
    var rc = sR.addSubtask(rp.id, '자식 C').item;
    var rp2 = sR.addItem({ title: '상위 Q' });
    var nP = sR.placeOnCanvas(rp.id, 100, 100);
    var nC = sR.placeOnCanvas(rc.id, 560, 100);
    var nQ = sR.placeOnCanvas(rp2.id, 100, 500);
    var rr = sR.reparentNodes([nC.id], nQ.id, { label: '연결 변경' });
    var parC = sR.getState().edges.filter(function (e) { return e.type === 'parent_child' && e.to === rc.id; }).map(function (e) { return e.from; });
    check('29-19 reparentNodes: 기존 상위 연결을 새 상위로 변경', rr.ok && parC.length === 1 && parC[0] === rp2.id);
    check('29-20 reparentNodes: 자기 자신/중복/순환(하위로 상위 연결) 차단', sR.reparentNodes([nQ.id], nQ.id).ok === false && sR.reparentNodes([nC.id], nQ.id).ok === false && sR.reparentNodes([nQ.id], nC.id).ok === false);
    sR.undo();
    check('29-21 연결 변경 Undo 1회 복원', sR.getState().edges.filter(function (e) { return e.type === 'parent_child' && e.to === rc.id; }).map(function (e) { return e.from; })[0] === rp.id);

    // 29-22 외부 텍스트 붙여넣기 — 캔버스(독립 노드 2열 격자) · 프로젝트(하위 체크리스트) · 포스트잇(메모 항목) · Undo 1회
    var sP = freshEmpty();
    var pl = sP.pasteLines(parsed, { target: 'canvas', nodeW: 320, nodeH: 110, at: { x: 72, y: 72 } });
    check('29-22 pasteLines canvas: 작업 노드 4개 생성 · 날짜 인식 마감일 반영', pl.ok && pl.count === 4 && pl.nodeIds.length === 4 && sP.getState().items[pl.items[2].id].dueAt === '2026-12-30');
    var posA = sP.getState().canvas.nodes[pl.nodeIds[0]], posB = sP.getState().canvas.nodes[pl.nodeIds[1]], posC = sP.getState().canvas.nodes[pl.nodeIds[2]];
    check('29-23 pasteLines canvas: 2열 격자 배치(가로 ≥ 320+100 · 다음 행 세로 ≥ 100) · 겹침 없음', posB.x >= posA.x + 320 + 100 && posC.y >= posA.y + 110 + 100);
    sP.undo();
    check('29-24 pasteLines 여러 줄 Ctrl+Z 1회로 전체 취소', Object.keys(sP.getState().items).length === 0 && Object.keys(sP.getState().canvas.nodes).length === 0);
    var pj = sP.addItem({ title: '붙여넣기 대상 프로젝트' });
    var rpj = sP.pasteLines(parsed.slice(0, 2), { target: 'project', parentItemId: pj.id });
    check('29-25 pasteLines project: 새 노드 없이 하위 체크리스트 2개', rpj.ok && rpj.count === 2 && rpj.nodeIds.length === 0 && sP.getState().edges.filter(function (e) { return e.type === 'parent_child' && e.from === pj.id; }).length === 2);
    var stk = sP.addSticky({ x: 300, y: 300, title: '붙여넣기 메모' });
    var rst = sP.pasteLines(parsed.slice(0, 3), { target: 'sticky', stickyId: stk.id });
    check('29-26 pasteLines sticky: 메모 체크리스트 3개 추가', rst.ok && rst.count === 3 && sP.getState().stickies[stk.id].items.length === 3);

    // 29-27 프로젝트 접기 — 숨겨진 작업 수 + 자동 정렬 배치 제외 + 펼치기 상대 위치 복원
    var sK = freshEmpty();
    var kp = sK.addItem({ title: '접기 프로젝트' });
    var k1 = sK.addSubtask(kp.id, '숨김 작업 1').item;
    var k2 = sK.addSubtask(k1.id, '숨김 작업 2').item;
    var nKP = sK.placeOnCanvas(kp.id, 100, 100);
    var nK1 = sK.placeOnCanvas(k1.id, 600, 100);
    var nK2 = sK.placeOnCanvas(k2.id, 1100, 100);
    var kInd = sK.addItem({ title: '독립 격자' });
    var nKInd = sK.placeOnCanvas(kInd.id, 200, 800);
    check('29-27 hiddenDescendantCount: 접기 전 하위 수 2', hiddenDescendantCount(sK.getState(), sK.getState().canvas.nodes[nKP.id]) === 2);
    sK.setNodeCollapsed(nKP.id, true);
    var nCmp = sK.getState().canvas.nodes[nKP.id];
    check('29-28 접힌 프로젝트에 숨겨진 하위 작업 수(+2) · 상태 저장', hiddenDescendantCount(sK.getState(), nCmp) === 2 && nCmp.collapsed === true && !!nCmp.collapseRel && !!nCmp.collapseRel[nK1.id]);
    var lr = sK.autoArrange({ sizes: {} });
    var afterK = sK.getState().canvas.nodes;
    check('29-29 자동 정렬: 접힌 프로젝트의 숨겨진 하위 노드는 배치 제외(좌표 유지)', afterK[nK1.id].x === 600 && afterK[nK2.id].x === 1100 && lr.moved[nK1.id] === undefined && lr.moved[nK2.id] === undefined);
    // 접힌 동안 프로젝트를 옮기고 펼치면 상대 위치 복원
    sK.moveNodes([{ nodeId: nKP.id, x: nCmp.x + 90, y: nCmp.y + 40 }], { checkpoint: true });
    var movedP = sK.getState().canvas.nodes[nKP.id];
    sK.setNodeCollapsed(nKP.id, false);
    var exp = sK.getState().canvas.nodes;
    check('29-30 펼치기: 이동한 프로젝트 기준 상대 위치 그대로 복원(충돌 시 아래로만 최소 보정)', exp[nK1.id].x - movedP.x === 500 && (exp[nK1.id].y - movedP.y === 0 || exp[nK1.id].y - movedP.y >= 120) && exp[nK2.id].x - movedP.x === 1000 && exp[nK2.id].y - movedP.y === 0, JSON.stringify({ p: [movedP.x, movedP.y], c1: [exp[nK1.id].x, exp[nK1.id].y], c2: [exp[nK2.id].x, exp[nK2.id].y], ind: [afterK[nKInd.id].x, afterK[nKInd.id].y], kpAfter: [afterK[nKP.id].x, afterK[nKP.id].y] }));

    // 29-31 원격 동기화: 2차 설정(글자 크기·완료 표시·필터·위젯 배치·상세 패널 너비)은 동기화, 기기별 설정은 로컬 유지
    var sL = freshEmpty();
    sL.setSetting('leftWidthPct', 24);
    sL.setSetting('mobilePreview', true);
    sL.applyRemoteState({
      items: {}, edges: [], questions: [], canvas: { nodes: {}, view: { zoom: 1, panX: 0, panY: 0 }, connectType: 'related' }, stickies: {},
      settings: { uiFontScale: 1.15, doneDisplay: 'hide', canvasFilter: { projects: true, tasks: true, stickies: true, todayOnly: true, importantOnly: false, overdueOnly: false }, todayLayout: { today: { xPct: 1, y: 2, wPct: 40, autoH: true } }, detailPanelWidth: 460, leftWidthPct: 40, mobilePreview: false },
    }, { rev: 999 });
    var rs = sL.getState().settings;
    check('29-31 원격 2차 설정(글자 크기·완료 표시·필터·위젯 배치·패널 너비) 병합', rs.uiFontScale === 1.15 && rs.doneDisplay === 'hide' && rs.canvasFilter.todayOnly === true && rs.todayLayout.today.wPct === 40 && rs.detailPanelWidth === 460, JSON.stringify({ u: rs.uiFontScale, d: rs.doneDisplay, t: rs.canvasFilter.todayOnly, w: rs.todayLayout.today, p: rs.detailPanelWidth }));
    check('29-32 기기별 설정(leftWidthPct·mobilePreview)은 로컬 유지(비파괴)', rs.leftWidthPct === 24 && rs.mobilePreview === true, JSON.stringify({ l: rs.leftWidthPct, m: rs.mobilePreview }));

    // 29-33 저장 상태: 변경 즉시 saving → 저장 완료 후 saved, 실패 시 failed
    (function () {
      var mem = createMemoryAdapter();
      var sS = createStore({ now: nowFn, adapter: mem });
      var seq = [];
      sS.subscribeSaveStatus(function (v) { seq.push(v); });
      sS.addItem({ title: '저장 상태 테스트' });
      var during = sS.getSaveStatus();
      return; // 비동기 타이머는 QuickJS 러너에서 검증하지 않고 브라우저 자가검증(J2)에서 확인
    })();
    check('29-33 getSaveStatus 훅 제공 + subscribeSaveStatus 동작', typeof freshEmpty().getSaveStatus === 'function' && typeof freshEmpty().subscribeSaveStatus === 'function');
  } catch (e) {
    check('시나리오 29 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('30', '[30] 자동 정렬 related·sequence 포함 · 연결선 포트(상하·좌우·같은 열) 경로');
  try {
    // 30-1~7: related 로 이어진 프로젝트·작업을 좌→우 열로 배치(같은 x 열 위아래로 쌓이지 않음)
    var s30 = freshEmpty();
    var P1 = s30.addItem({ title: 'PPLAN 출시 준비', category: 'project' }).id;
    var P1c = s30.addSubtask(P1, '프로토타입 버그 수정').item.id;
    var P2 = s30.addItem({ title: '프로젝트', category: 'project' }).id;
    var P3 = s30.addItem({ title: '프로제그', category: 'project' }).id;
    var T1 = s30.addItem({ title: '미니멀 UI 시안 검토', category: 'work' }).id;
    var IND = s30.addItem({ title: '치과 예약', category: 'health' }).id;
    var nP1 = s30.placeOnCanvas(P1, 72, 72).id;
    var nP1c = s30.placeOnCanvas(P1c, 200, 72).id;
    var nP2 = s30.placeOnCanvas(P2, 72, 400).id;
    var nP3 = s30.placeOnCanvas(P3, 72, 600).id;
    var nT1 = s30.placeOnCanvas(T1, 72, 900).id;
    var nIND = s30.placeOnCanvas(IND, 500, 900).id;
    var rA30 = s30.tryAddEdge(P2, P3, 'related'); // 프로젝트 ↔ 프로제그
    var rB30 = s30.tryAddEdge(T1, P1, 'related'); // 미니멀 → PPLAN (related, 역방향)
    s30.setNodeLocked(nP1, true);
    var edgesBefore30 = JSON.stringify(s30.getState().edges);
    s30.autoArrange({ sizes: {} });
    var n30 = s30.getState().canvas.nodes;
    // 4차 명세: 독립 작업(related/sequence 포함)은 프로젝트 계층을 강제로 합치지 않고
    // 프로젝트 영역 아래 날짜별 4영역(기한 초과→오늘→예정→미정)에 배치한다.
    check('30-1 4차: related 로 이어진 두 프로젝트는 합치지 않고 세로로 쌓음(프로젝트 간 104px+)', rA30.ok && n30[nP3].x === n30[nP2].x && n30[nP3].y >= n30[nP2].y + 150 + 104 - 0.01, 'P2=' + n30[nP2].x + ',' + n30[nP2].y + ' P3=' + n30[nP3].x + ',' + n30[nP3].y);
    check('30-2 4차: 프로젝트에 related 로만 이어진 일반 작업은독립 영역(미정)으로 배치', rB30.ok && n30[nT1].y > Math.max(n30[nP1].y + 150, n30[nP2].y + 150, n30[nP3].y + 150) + 80 - 0.01, 'T1=' + n30[nT1].x + ',' + n30[nT1].y);
    function rect30(id) { return { x: n30[id].x, y: n30[id].y, w: 332, h: 150 }; }
    function hit30(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
    var all30 = [nP1, nP1c, nP2, nP3, nT1, nIND].map(rect30);
    var ov30 = 0;
    for (var i30 = 0; i30 < all30.length; i30++) for (var j30 = i30 + 1; j30 < all30.length; j30++) if (hit30(all30[i30], all30[j30])) ov30++;
    check('30-4 자동 정렬 후에도 노드 겹침 없음', ov30 === 0, 'overlaps=' + ov30);
    check('30-5 자동 정렬이 state.edges 와 진행률을 변경하지 않음', JSON.stringify(s30.getState().edges) === edgesBefore30 && getProgress(s30.getState(), P1).total === 1);
    var projBottom30 = Math.max(n30[nP1].y + 150, n30[nP1c].y + 150, n30[nP2].y + 150, n30[nP3].y + 150);
    check('30-6 독립 작업(치과 예약·미니멀)은 프로젝트 영역 아래로 분리(80px+)', n30[nIND].y >= projBottom30 + 80 - 0.01 && n30[nT1].y >= projBottom30 + 80 - 0.01, 'IND y=' + n30[nIND].y + ' bottom=' + projBottom30);
    var snap30 = JSON.stringify(Object.keys(n30).sort().map(function (id) { return [id, n30[id].x, n30[id].y]; }));
    s30.autoArrange({ sizes: {} });
    var n30b = s30.getState().canvas.nodes;
    check('30-7 자동 정렬 반복 실행 결정적', snap30 === JSON.stringify(Object.keys(n30b).sort().map(function (id) { return [id, n30b[id].x, n30b[id].y]; })));
    // 30-8: sequence 도 4차 명세에서는 독립 영역 배치에 영향을 주지 않고(자동 정렬이 연결을 임의로 합치지 않음) 겹치지 않게 쌓인다
    var sQ30 = freshEmpty();
    var Q1 = sQ30.addItem({ title: '선행 작업' }).id;
    var Q2 = sQ30.addItem({ title: '후속 작업' }).id;
    var nQ1 = sQ30.placeOnCanvas(Q1, 72, 600).id;
    var nQ2 = sQ30.placeOnCanvas(Q2, 72, 100).id;
    sQ30.tryAddEdge(Q1, Q2, 'sequence');
    sQ30.autoArrange({ sizes: {} });
    var q30 = sQ30.getState().canvas.nodes;
    check('30-8 sequence: 독립 작업 둘은 같은 미정 영역 세로 스택(중복·겹침 없음) · 프로젝트로 합치지 않음', q30[nQ1].x === q30[nQ2].x && Math.abs(q30[nQ2].y - q30[nQ1].y) >= 150 + 12, JSON.stringify({ q1: [q30[nQ1].x, q30[nQ1].y], q2: [q30[nQ2].x, q30[nQ2].y] }));

    // 30-9~: edgePath 포트 선택 — 상하 / 좌우 / 같은 열
    var topA30 = { x: 100, y: 100, w: 332, h: 140 };
    var botB30 = { x: 100, y: 400, w: 332, h: 180 };
    var vp30 = edgePath(topA30, botB30, []);
    check('30-9 가로 겹침 + 세로 분리 → 하단 중앙 → 상단 중앙 직결(bottom-top)', vp30.dir === 'bottom-top' && vp30.d.indexOf('M 266 240 L 266 264') === 0 && /L 266 400$/.test(vp30.d), vp30.d);
    var vp30b = edgePath(botB30, topA30, []);
    check('30-10 반대 방향 → 상단 중앙 → 하단 중앙(top-bottom)', vp30b.dir === 'top-bottom' && vp30b.d.indexOf('M 266 400 L 266 376') === 0 && /L 266 240$/.test(vp30b.d), vp30b.d);
    var sideA30 = { x: 100, y: 100, w: 332, h: 140 };
    var sideB30 = { x: 600, y: 300, w: 332, h: 140 };
    var hp30 = edgePath(sideA30, sideB30, []);
    check('30-11 오른쪽으로 충분히 떨어짐 → 우측→좌측(right-left)', hp30.dir === 'right-left' && hp30.d.indexOf('M 432 ') === 0 && /L 600 /.test(hp30.d), hp30.d);
    var hp30b = edgePath(sideB30, sideA30, []);
    check('30-12 왼쪽으로 충분히 떨어짐 → 좌측→우측(left-right)', hp30b.dir === 'left-right' && hp30b.d.indexOf('M 600 ') === 0 && /L 432 /.test(hp30b.d), hp30b.d);
    var hp30c = edgePath(sideB30, sideA30, [], { side: 'right-left' });
    check('30-12b left-right 상태에서 side=right-left 를 강제해도 기하학대로 좌측→우측(짧은 경로)', hp30c.dir === 'left-right', hp30c.dir + ' ' + hp30c.d);
    // 가로로 겹치고 세로로도 가까운(위아래 어긋난) 두 카드 → 같은 쪽 포트 2회 꺾임, 카드 관통 없음
    var ovA30 = { x: 10, y: 66, w: 268, h: 40 };
    var ovB30 = { x: 120, y: 140, w: 310, h: 120 }; // 위 카드 bottom=106, 아래 카드 top=140 (34px — 상하 직결 여유보다 작음)
    var sp30 = edgePath(ovA30, ovB30, []);
    var sp30pts = pathPoints(sp30.d);
    var sp30hit = false;
    for (var s30i = 1; s30i < sp30pts.length; s30i++) if (segHitsRect(sp30pts[s30i - 1], sp30pts[s30i], ovA30, -0.5) || segHitsRect(sp30pts[s30i - 1], sp30pts[s30i], ovB30, -0.5)) sp30hit = true;
    check('30-13 가로 겹침(위아래 어긋남) → 좌→좌/우→우 같은 쪽 포트 · 2회 꺾임 · 카드 관통 없음', (sp30.dir === 'left-left' || sp30.dir === 'right-right') && sp30pts.length <= 5 && !sp30hit, sp30.dir + ' pts=' + sp30pts.length + ' ' + sp30.d);
    check('30-14 같은 쪽 포트는 시작점이 그 쪽 모서리(좌→좌면 a.x, 우→우면 a.x+a.w)', sp30.dir === 'left-left' ? sp30.d.indexOf('M 10 86') === 0 : sp30.d.indexOf('M 278 86') === 0, sp30.d);
    // 세로 간격이 48px 미만이면 상하 직결 불가 → 같은 쪽 포트로 안전하게
    var nearA30 = { x: 100, y: 100, w: 332, h: 140 };
    var nearB30 = { x: 100, y: 260, w: 332, h: 140 }; // 위 카드 bottom=240, 아래 카드 top=260 (20px)
    var np30 = edgePath(nearA30, nearB30, []);
    check('30-15 세로 간격 48px 미만이면 상하 직결 대신 같은 쪽 포트', np30.dir === 'right-right' || np30.dir === 'left-left', np30.dir + ' ' + np30.d);
    // 상하 직결 시 장애물 카드가 사이에 있으면 관통하지 않고 우회
    var mid30 = { x: 100, y: 330, w: 332, h: 60 };
    var vpOb30 = edgePath({ x: 100, y: 100, w: 332, h: 140 }, { x: 100, y: 460, w: 332, h: 140 }, [mid30]);
    var vpObPts = pathPoints(vpOb30.d);
    var vpObHit = false;
    for (var v30i = 1; v30i < vpObPts.length; v30i++) if (segHitsRect(vpObPts[v30i - 1], vpObPts[v30i], mid30, 0.5)) vpObHit = true;
    check('30-16 상하 직결 경로 사이 장애물 카드 관통 없음(우회)', vpOb30.dir === 'bottom-top' && !vpObHit, vpOb30.d);

    // 30-17: 부모-자식 포트 높이 정렬 — 자식(체크리스트로 키가 큰 프로젝트)의 세로 중심에 부모를 정확히 맞춤
    var sA30 = freshEmpty();
    var PA = sA30.addItem({ title: '프로젝트', category: 'project' }).id;
    var PC = sA30.addItem({ title: '프로제그', category: 'project' }).id;
    sA30.addSubtask(PC, '하오');
    sA30.addSubtask(PC, '요로로');
    var nPA = sA30.placeOnCanvas(PA, 72, 72).id;
    var nPC = sA30.placeOnCanvas(PC, 600, 72).id;
    sA30.tryAddEdge(PA, PC, 'parent_child');
    var sizesA30 = {};
    sizesA30[nPA] = { w: 420, h: 88 };
    sizesA30[nPC] = { w: 420, h: 236 };
    sA30.autoArrange({ sizes: sizesA30 });
    var a30 = sA30.getState().canvas.nodes;
    var cyPA = a30[nPA].y + sizesA30[nPA].h / 2, cyPC = a30[nPC].y + sizesA30[nPC].h / 2;
    check('30-17 부모 포트 중심 = 큰 자식 포트 중심(자동 정렬 세로 정렬)', Math.abs(cyPA - cyPC) <= 1 && a30[nPC].x >= a30[nPA].x + sizesA30[nPA].w + 60, 'cy ' + cyPA + ' vs ' + cyPC + ' y=' + JSON.stringify([a30[nPA].y, a30[nPC].y]));

    // 30-18: 부모-자식 포트 높이 차가 미세(≤14px)면 Z자 꺾임 없이 직선
    var tinyA30 = { x: 100, y: 200, w: 420, h: 88 }; // 중심 y 244
    var tinyB30 = { x: 680, y: 188, w: 420, h: 100 }; // 중심 y 238 (차이 6px)
    var tz30 = edgePath(tinyA30, tinyB30, []);
    var tzPts30 = pathPoints(tz30.d);
    check('30-18 포트 높이 차 ≤14px → 짧은 Z자 없이 직선(2점)', tz30.dir === 'right-left' && tzPts30.length === 2 && Math.abs(tzPts30[0].y - 244) <= 1 && Math.abs(tzPts30[1].y - 238) <= 1, tz30.d);
    var bigA30 = { x: 100, y: 200, w: 420, h: 88 };
    var bigB30 = { x: 680, y: 280, w: 420, h: 100 }; // 차이 56px → 일반 직각 경로
    var bg30 = edgePath(bigA30, bigB30, []);
    check('30-19 포트 높이 차가 크면(>14px) 기존 직각 경로 유지', pathPoints(bg30.d).length > 2, bg30.d);

    // 30-20: normalizeTodayLayout — manualHeight 플래그 보존(h 없이 autoH:false 만 있는 구버전 값은 수동 높이로 취급하지 않음)
    var nt30 = normalizeTodayLayout({ projects: { xPct: 0, y: 0, wPct: 49.5, h: 600, autoH: false }, today: { xPct: 50, y: 0, wPct: 49.5, h: 333, autoH: false, manualHeight: true, contentH: 280 } });
    check('30-20 normalizeTodayLayout — manualHeight·contentH 보존', nt30.today.manualHeight === true && nt30.today.contentH === 280 && nt30.projects.manualHeight === undefined, JSON.stringify(nt30));

    // 30-21~23: 모든 오른쪽 연결선(related·sequence 포함) 단일 Shared Trunk · 오늘 위젯 manualWidth 보존
    var trunkParent30 = { x: 100, y: 400, w: 420, h: 150 };
    var trunkTargets30 = [];
    for (var ti30 = 0; ti30 < 6; ti30++) trunkTargets30.push({ id: 't' + ti30, x: 700, y: 100 + ti30 * 130, w: 332, h: 100 });
    var trunkDs30 = sharedTrunkPaths(trunkParent30, trunkTargets30, [], {});
    function busX30(d) { var m = String(d || '').split('Q'); return m.length > 1 ? m[1].trim().split(/\s+/)[0] : ''; }
    var busXs30 = trunkDs30.map(busX30);
    check('30-21 같은 노드에서 오른쪽으로 나가는 6개 연결선이 모두 공통 버스(busX) 하나를 공유', trunkDs30.every(function (d) { return !!d && /Q/.test(d); }) && busXs30.every(function (bx) { return bx && bx === busXs30[0]; }), busXs30.join(','));
    var mixed30 = trunkTargets30.slice(0, 2).concat([{ id: 'below', x: 100, y: 700, w: 420, h: 150 }]);
    var mixedDs30 = sharedTrunkPaths(trunkParent30, mixed30, [], {});
    check('30-22 오른쪽 대상 2개는 같은 busX · 아래 방향 대상도 별도 경로 반환', /Q/.test(mixedDs30[0] || '') && busX30(mixedDs30[0]) === busX30(mixedDs30[1]) && !!mixedDs30[2], JSON.stringify(mixedDs30));
    var mw30 = normalizeTodayLayout({ projects: { xPct: 0, wPct: 40, manualWidth: true }, upcoming: { xPct: 50.5, wPct: 49.5 } });
    check('30-23 normalizeTodayLayout — manualWidth 보존', mw30.projects.manualWidth === true && mw30.upcoming.manualWidth === undefined, JSON.stringify(mw30));

    // 30-24~28: 필터 유지 상태에서 시간순/프로젝트별 탭 전환 모델(pcTimeGroups · buildFilteredProjectModel)
    var sF30 = freshEmpty();
    var TF = sF30.today();
    var FProj = sF30.addItem({ title: '필터 프로젝트', category: 'project' }).id;
    var cOver = sF30.addSubtask(FProj, '지난 하위', { dueAt: addDaysStr(TF, -1) }).item.id;
    var cToday = sF30.addSubtask(FProj, '오늘 하위', { dueAt: TF }).item.id;
    var cOther = sF30.addSubtask(FProj, '다른 하위', { dueAt: addDaysStr(TF, 5) }).item.id;
    var soloOver = sF30.addItem({ title: '혼자 지난 일', dueAt: addDaysStr(TF, -2) }).id;
    var soloToday = sF30.addItem({ title: '혼자 오늘 일', dueAt: TF }).id;
    var soloUp = sF30.addItem({ title: '혼자 다음 일', dueAt: addDaysStr(TF, 3) }).id;
    var soloUndated = sF30.addItem({ title: '혼자 미정 일' }).id;
    var noteF30 = sF30.addItem({ title: '필터 메모', type: 'note' }).id;

    var split30 = pcTimeGroups([
      sF30.getState().items[soloOver], sF30.getState().items[soloToday],
      sF30.getState().items[soloUp], sF30.getState().items[soloUndated],
    ], TF);
    check('30-24 pcTimeGroups — 필터된 항목을 밀린/오늘/다가오는/날짜 미정 4구역으로 분류',
      split30.overdue.length === 1 && split30.overdue[0].id === soloOver &&
      split30.today.length === 1 && split30.today[0].id === soloToday &&
      split30.upcoming.length === 1 && split30.upcoming[0].id === soloUp &&
      split30.undated.length === 1 && split30.undated[0].id === soloUndated,
      JSON.stringify({ o: split30.overdue.length, t: split30.today.length, u: split30.upcoming.length, n: split30.undated.length }));

    sF30.setSetting('activeFilter', { kind: 'summary', summary: 'today', label: '오늘' });
    var todayRows30 = pcFilterItems(sF30.getState(), TF);
    var todayIds30 = todayRows30.map(function (i) { return i.id; });
    check('30-25 오늘 필터 항목 = 오늘 마감 2개(프로젝트 하위 포함) · 다른 날짜 제외',
      todayIds30.length === 2 && todayIds30.indexOf(cToday) !== -1 && todayIds30.indexOf(soloToday) !== -1 && todayIds30.indexOf(cOther) === -1,
      JSON.stringify(todayIds30));

    var fm30 = buildFilteredProjectModel(sF30.getState(), todayRows30);
    check('30-26 buildFilteredProjectModel — 오늘 필터 항목 + 소속 프로젝트 맥락(필터된 하위만)으로 트리 구성',
      fm30.tasks.length === 1 && fm30.tasks[0].id === soloToday &&
      fm30.projects.length === 1 && fm30.projects[0].item.id === FProj &&
      fm30.projects[0].children.length === 1 && fm30.projects[0].children[0].item.id === cToday && fm30.projects[0].children[0].depth === 1 &&
      fm30.notes.length === 0,
      JSON.stringify({ tasks: fm30.tasks.map(function (i) { return i.title; }), projects: fm30.projects.map(function (p) { return { t: p.item.title, kids: p.children.map(function (c) { return c.item.title; }) }; }) }));

    var fm30b = buildFilteredProjectModel(sF30.getState(), [sF30.getState().items[noteF30], sF30.getState().items[cToday], sF30.getState().items[soloUndated]]);
    check('30-27 buildFilteredProjectModel — 메모는 메모·장보기 블록, 프로젝트 하위는 중복 없이 프로젝트 트리로',
      fm30b.notes.length === 1 && fm30b.notes[0].id === noteF30 &&
      fm30b.tasks.length === 1 && fm30b.tasks[0].id === soloUndated &&
      fm30b.projects.length === 1 && fm30b.projects[0].children.length === 1 && fm30b.projects[0].children[0].item.id === cToday,
      JSON.stringify({ tasks: fm30b.tasks.length, projects: fm30b.projects.length, notes: fm30b.notes.length }));

    sF30.setSetting('activeFilter', { kind: 'summary', summary: 'projects', label: '진행 프로젝트' });
    var projRows30 = pcFilterItems(sF30.getState(), TF);
    var fm30c = buildFilteredProjectModel(sF30.getState(), projRows30);
    check('30-28 진행 프로젝트 필터(프로젝트 자체가 일치) → 프로젝트 블록에 표시 · 일반 할 일과 중복 없음',
      projRows30.length === 1 && projRows30[0].id === FProj &&
      fm30c.projects.length === 1 && fm30c.projects[0].item.id === FProj && fm30c.tasks.length === 0 && fm30c.notes.length === 0,
      JSON.stringify({ rows: projRows30.length, tasks: fm30c.tasks.length, projects: fm30c.projects.length }));
    sF30.setSetting('activeFilter', null);
  } catch (e) {
    check('시나리오 30 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('31', '[31] 4차 — 프로젝트 상단 + 독립 작업 4영역(기한 초과/오늘/예정/미정) · 영역 모델·정렬·접기·이동');
  try {
    var s31 = freshEmpty();
    var T31 = toDateStr(NOW);
    var P31 = s31.addItem({ title: '프로젝트 1', category: 'project' }).id;
    var P31a = s31.addSubtask(P31, '하위 1').item.id;
    var P31b = s31.addSubtask(P31, '하위 2').item.id;
    var P31c = s31.addSubtask(P31a, '깊은 하위').item.id;
    var P32 = s31.addItem({ title: '프로젝트 2', category: 'project' }).id;
    var P32a = s31.addSubtask(P32, '둘째 하위').item.id;
    var GENERIC = s31.addItem({ title: '체크리스트 있는 일반 작업', category: 'life', dueAt: T31 }).id;
    var GENERIC_KID = s31.addSubtask(GENERIC, '일반 작업 체크리스트 항목').item.id;
    var OV = s31.addItem({ title: '기한 초과 오래된', category: 'life', dueAt: addDaysStr(T31, -5) }).id;
    var OV2 = s31.addItem({ title: '기한 초과 최근', category: 'life', dueAt: addDaysStr(T31, -1) }).id;
    var TD1 = s31.addItem({ title: '오늘 하나', category: 'life', dueAt: T31 }).id;
    var TD2 = s31.addItem({ title: '오늘 둘', category: 'life', dueAt: T31 }).id;
    var UP1 = s31.addItem({ title: '예정 가까움', category: 'life', dueAt: addDaysStr(T31, 2) }).id;
    var UP2 = s31.addItem({ title: '예정 멂', category: 'life', dueAt: addDaysStr(T31, 9) }).id;
    var UN = s31.addItem({ title: '미정 하나', category: 'life' }).id;
    check('31-1 isProjectItem: category === project 만 프로젝트(하위·체크리스트 있는 일반 작업은 아님)', isProjectItem(s31.getState().items[P31]) && !isProjectItem(s31.getState().items[GENERIC]) && !isProjectItem(s31.getState().items[P31a]));
    check('31-2 canvasAreaOfItem: 프로젝트·하위 → projects · 날짜별 → today(이전 미완료 포함)/upcoming/undated',
      canvasAreaOfItem(s31.getState(), P31, T31) === 'projects' && canvasAreaOfItem(s31.getState(), P31c, T31) === 'projects' &&
      canvasAreaOfItem(s31.getState(), OV, T31) === 'today' && canvasAreaOfItem(s31.getState(), TD1, T31) === 'today' &&
      canvasAreaOfItem(s31.getState(), UP2, T31) === 'upcoming' && canvasAreaOfItem(s31.getState(), UN, T31) === 'undated',
      JSON.stringify({ p: canvasAreaOfItem(s31.getState(), P31c, T31), ov: canvasAreaOfItem(s31.getState(), OV, T31) }));
    var nodes31 = {};
    nodes31[P31] = s31.placeOnCanvas(P31, 72, 72).id;
    nodes31[P31a] = s31.placeOnCanvas(P31a, 600, 72).id;
    nodes31[P31b] = s31.placeOnCanvas(P31b, 600, 300).id;
    nodes31[P31c] = s31.placeOnCanvas(P31c, 1100, 72).id;
    nodes31[P32] = s31.placeOnCanvas(P32, 72, 600).id;
    nodes31[P32a] = s31.placeOnCanvas(P32a, 600, 600).id;
    nodes31[GENERIC] = s31.placeOnCanvas(GENERIC, 100, 900).id;
    nodes31[OV] = s31.placeOnCanvas(OV, 100, 900).id;
    nodes31[OV2] = s31.placeOnCanvas(OV2, 100, 900).id;
    nodes31[TD1] = s31.placeOnCanvas(TD1, 100, 900).id;
    nodes31[TD2] = s31.placeOnCanvas(TD2, 100, 900).id;
    nodes31[UP1] = s31.placeOnCanvas(UP1, 100, 900).id;
    nodes31[UP2] = s31.placeOnCanvas(UP2, 100, 900).id;
    nodes31[UN] = s31.placeOnCanvas(UN, 100, 900).id;
    // 일반 작업의 내부 체크리스트 항목은 캔버스 노드 없음
    var sizes31 = {};
    sizes31[nodes31[P31]] = { w: 420, h: 150 }; sizes31[nodes31[P31a]] = { w: 360, h: 90 }; sizes31[nodes31[P31b]] = { w: 360, h: 200 }; sizes31[nodes31[P31c]] = { w: 360, h: 80 };
    sizes31[nodes31[P32]] = { w: 420, h: 120 }; sizes31[nodes31[P32a]] = { w: 360, h: 70 };
    sizes31[nodes31[GENERIC]] = { w: 332, h: 160 }; sizes31[nodes31[OV]] = { w: 332, h: 90 }; sizes31[nodes31[OV2]] = { w: 332, h: 95 };
    sizes31[nodes31[TD1]] = { w: 332, h: 100 }; sizes31[nodes31[TD2]] = { w: 332, h: 110 }; sizes31[nodes31[UP1]] = { w: 332, h: 80 }; sizes31[nodes31[UP2]] = { w: 332, h: 85 }; sizes31[nodes31[UN]] = { w: 332, h: 70 };
    var res31 = s31.autoArrange({ sizes: sizes31 });
    var ns31 = s31.getState().canvas.nodes;
    function r31(id) { var n = ns31[id]; return { x: n.x, y: n.y, w: sizes31[id].w, h: sizes31[id].h }; }
    // 프로젝트 계층
    check('31-3 프로젝트 루트 좌측 + 부모→자식 가로 60px 이상(r17)', r31(nodes31[P31a]).x >= r31(nodes31[P31]).x + r31(nodes31[P31]).w + 60 && r31(nodes31[P31c]).x >= r31(nodes31[P31a]).x + r31(nodes31[P31a]).w + 60, [r31(nodes31[P31]).x, r31(nodes31[P31a]).x, r31(nodes31[P31c]).x].join(','));
    var sib31 = [r31(nodes31[P31a]), r31(nodes31[P31b])].sort(function (a, b) { return a.y - b.y; });
    check('31-4 같은 부모 형제 세로 간격 24px 이상(r17)', sib31[1].y >= sib31[0].y + sib31[0].h + 24 - 0.01, JSON.stringify(sib31));
    var p1Bottom31 = Math.max(r31(nodes31[P31]).y + r31(nodes31[P31]).h, r31(nodes31[P31a]).y + r31(nodes31[P31a]).h, r31(nodes31[P31b]).y + r31(nodes31[P31b]).h, r31(nodes31[P31c]).y + r31(nodes31[P31c]).h);
    var p2Top31 = Math.min(r31(nodes31[P32]).y, r31(nodes31[P32a]).y);
    check('31-5 프로젝트 간 세로 간격 104px 이상', p2Top31 >= p1Bottom31 + 104 - 0.01, 'p1 bottom=' + p1Bottom31 + ' p2 top=' + p2Top31);
    // 독립 4영역 가로 열 순서
    var ovX = r31(nodes31[OV]).x, tdX = r31(nodes31[TD1]).x, upX = r31(nodes31[UP1]).x, unX = r31(nodes31[UN]).x;
    check('31-6 독립 작업 3블록 순서 · 이전 미완료는 오늘 아래 · 블록 간격 40px', ovX === tdX && tdX < upX && upX < unX && res31.areas.upcoming.x - (res31.areas.today.x + res31.areas.today.w) === 40 && res31.areas.undated.x - (res31.areas.upcoming.x + res31.areas.upcoming.w) === 40, [ovX, tdX, upX, unX].join(','));
    check('31-7 같은 영역 노드는 같은 x · 세로 간격 12~16px · 동일 너비', r31(nodes31[TD1]).x === r31(nodes31[TD2]).x && r31(nodes31[UP1]).x === r31(nodes31[UP2]).x && r31(nodes31[OV]).x === r31(nodes31[OV2]).x
      && r31(nodes31[OV2]).y - (r31(nodes31[OV]).y + r31(nodes31[OV]).h) >= 12 - 0.01 && r31(nodes31[OV2]).y - (r31(nodes31[OV]).y + r31(nodes31[OV]).h) <= 16 + 0.01
      && r31(nodes31[TD2]).y - (r31(nodes31[TD1]).y + r31(nodes31[TD1]).h) >= 12 - 0.01
      && sizes31[nodes31[OV]].w === sizes31[nodes31[OV2]].w && sizes31[nodes31[TD1]].w === sizes31[nodes31[TD2]].w, '');
    // 기한 초과 오래 밀린 순(오래된 → 최근)
    check('31-8 기한 초과는 오래 밀린 순(오래된 항목이 위)', r31(nodes31[OV]).y < r31(nodes31[OV2]).y, [r31(nodes31[OV]).y, r31(nodes31[OV2]).y].join(','));
    // 예정 날짜순
    check('31-9 예정은 날짜순', r31(nodes31[UP1]).y < r31(nodes31[UP2]).y, [r31(nodes31[UP1]).y, r31(nodes31[UP2]).y].join(','));
    // 프로젝트 영역과 독립 영역 사이 80px+
    var projBottomAll31 = Math.max(p1Bottom31, r31(nodes31[P32]).y + r31(nodes31[P32]).h, r31(nodes31[P32a]).y + r31(nodes31[P32a]).h);
    var indepMinY31 = Math.min(r31(nodes31[OV]).y, r31(nodes31[TD1]).y, r31(nodes31[UP1]).y, r31(nodes31[UN]).y, r31(nodes31[GENERIC]).y);
    check('31-10 프로젝트 영역 아래 80px+ 후 독립 작업 영역 배치(영역 헤더 y ≥ 프로젝트 하단 + 80)', res31.areas && res31.areas.today.y >= projBottomAll31 + 80 - 0.01 && indepMinY31 >= res31.areas.today.y + 28 + 16 + 0.01 - 1, JSON.stringify({ pb: projBottomAll31, indep: indepMinY31, a: res31.areas && res31.areas.today }));
    // 독립 작업이 프로젝트와 겹치지 않음
    check('31-11 독립 작업 노드가 프로젝트 영역과 겹치지 않음', indepMinY31 >= projBottomAll31, indepMinY31 + ' vs ' + projBottomAll31);
    // buildUnifiedLeftModel 카운트·구분
    var um31 = buildUnifiedLeftModel(s31.getState(), T31);
    check('31-12 buildUnifiedLeftModel: 프로젝트 2(하위 트리 4) · 기한 초과 2 · 오늘 3(일반 체크리스트 부모 포함) · 예정 2 · 미정 1',
      um31.projects.length === 2 && um31.projects[0].children.length === 3 && um31.overdue.length === 2 && um31.today.length === 3 && um31.upcoming.length === 2 && um31.undated.length === 1,
      JSON.stringify({ p: um31.projects.length, c: um31.projects[0].children.length, o: um31.overdue.length, t: um31.today.length, u: um31.upcoming.length, n: um31.undated.length }));
    check('31-13 일반 작업의 내부 체크리스트 항목은 독립 영역 목록에서 제외(부모 아래 표시) · 프로젝트 하위는 프로젝트 트리에만', !um31.today.some(function (i) { return i.id === GENERIC_KID; }) && !um31.overdue.concat(um31.today, um31.upcoming, um31.undated).some(function (i) { return i.id === P31a; }));
    check('31-14 프로젝트 소속 작업은 날짜가 있어도 하단 독립 영역으로 이동·복제하지 않음(예정/오늘에 없음)', !um31.upcoming.some(function (i) { return i.id === P31c; }) && !um31.today.some(function (i) { return i.id === P31; }));
    // computeAreaGeometry
    var geo31 = computeAreaGeometry(s31.getState(), { sizes: sizes31, today: T31 });
    check('31-15 computeAreaGeometry: 영역 라벨·개수(좌측 모델과 동일) · 미정 헤더 포함 · 이전 미완료 포함',
      geo31.areas.projects.label === '프로젝트' && geo31.areas.today.label === '오늘' && geo31.areas.upcoming.label === '예정' && geo31.areas.undated.label === '미정' && !geo31.areas.overdue
      && geo31.areas.projects.count === 2 && geo31.areas.today.count === 5 && geo31.areas.upcoming.count === 2 && geo31.areas.undated.count === 1,
      JSON.stringify(geo31.areas));
    // 기한 초과 없으면 영역 숨김
    var s31b = freshEmpty();
    var B1 = s31b.addItem({ title: '오늘만', dueAt: T31 }).id;
    s31b.placeOnCanvas(B1, 72, 72);
    var res31b = s31b.autoArrange({ sizes: {} });
    check('31-16 기한 초과 작업이 없으면 해당 영역은 숨김(show:false) · 오늘 열이 맨 왼쪽(originX)에서 시작', !res31b.areas.overdue && res31b.areas.today.x === LAYOUT.originX, JSON.stringify(res31b.areas));
    // reflowArea: 날짜 변경 후 해당 영역만 최소 재배치
    function xy31(id) { return { x: ns31[id].x, y: ns31[id].y }; }
    var beforeOther31 = JSON.stringify([xy31(nodes31[P31]), xy31(nodes31[TD1]), xy31(nodes31[OV])]);
    s31.updateItem(UP2, { dueAt: addDaysStr(T31, 1) });
    var resRF31 = s31.reflowArea('upcoming', { sizes: sizes31, today: T31 });
    var ns31b = s31.getState().canvas.nodes;
    check('31-17 reflowArea: 예정 영역만 재배치(다른 영역·프로젝트 위치 불변)', resRF31 && resRF31.moved && resRF31.moved[nodes31[UP1]] && resRF31.moved[nodes31[UP2]] && JSON.stringify([ns31b[nodes31[P31]], ns31b[nodes31[TD1]], ns31b[nodes31[OV]]].map(function (n) { return { x: n.x, y: n.y }; })) === beforeOther31, beforeOther31 + ' vs ' + JSON.stringify([ns31b[nodes31[P31]], ns31b[nodes31[TD1]], ns31b[nodes31[OV]]].map(function (n) { return { x: n.x, y: n.y }; })));
    // 영역 접기 상태 저장 + Undo
    s31.setAreaCollapsed('upcoming', true);
    check('31-18 setAreaCollapsed: 영역 접기 상태 저장', s31.getState().canvas.areas.collapsed.upcoming === true);
    s31.undo();
    check('31-19 영역 접기 Undo 복원', !s31.getState().canvas.areas.collapsed.upcoming);
    // 영역 이동(소속 노드 일괄 이동)
    var preMoveTD = ns31b[nodes31[TD1]].y, preMoveOV = ns31b[nodes31[OV]].y, preMoveP = ns31b[nodes31[P31]].y;
    var moved31 = s31.moveAreaNodes('today', 0, 60, { today: T31 });
    var ns31c = s31.getState().canvas.nodes;
    check('31-20 moveAreaNodes: 영역 소속 노드만 일괄 이동(다른 영역·프로젝트 불변)', moved31 === 5 && ns31c[nodes31[TD1]].y === preMoveTD + 60 && ns31c[nodes31[TD2]].y !== preMoveTD && ns31c[nodes31[GENERIC]].y !== preMoveTD && ns31c[nodes31[OV]].y === preMoveOV + 60 && ns31c[nodes31[P31]].y === preMoveP, JSON.stringify({ m: moved31, td: [preMoveTD, ns31c[nodes31[TD1]].y], ov: [preMoveOV, ns31c[nodes31[OV]].y] }));
    s31.undo();
    check('31-21 영역 이동 Undo 복원', s31.getState().canvas.nodes[nodes31[TD1]].y === preMoveTD);
    // ensureIndependentNodes: 좌측 목록의 모든 독립 작업이 실제 노드로 표시
    var missingItem31 = s31.addItem({ title: '노드 없는 미정 작업', category: 'life' });
    var created31 = s31.ensureIndependentNodes({ today: T31, sizes: sizes31 });
    var st31e = s31.getState();
    var n31e = Object.values(st31e.canvas.nodes).find(function (n) { return n.itemId === missingItem31.id; });
    check('31-22 ensureIndependentNodes: 누락된 독립 작업에만 노드 생성 + 해당 영역 열 배치', created31 === 1 && !!n31e && n31e.x === s31.getState().canvas.nodes[nodes31[UN]].x, JSON.stringify({ c: created31, n: n31e && [n31e.x, n31e.y] }));
    // 요약 전체 필터 · 진행 프로젝트 필터
    check('31-23 요약 전체 필터 = 활성 항목 전부 · 프로젝트 필터 = category project 만', filterItemsBySummary(s31.getState(), 'all', T31).length === Object.values(s31.getState().items).filter(function (i) { return i.status !== 'archived' && i.status !== 'cancelled'; }).length && filterItemsBySummary(s31.getState(), 'projects', T31).every(function (i) { return isProjectItem(i); }) && filterItemsBySummary(s31.getState(), 'projects', T31).length === 2);
    check('31-24 기본 시드: 프로젝트 1(하위 2는 날짜와 무관하게 프로젝트 안) · 오늘 3 · 예정/미정/기한 초과 0 · 모든 항목 노드 6개', (function () { var s31s = freshSeed(); var m = buildUnifiedLeftModel(s31s.getState(), T31); return m.projects.length === 1 && m.projects[0].children.length === 2 && m.today.length === 3 && m.upcoming.length === 0 && m.undated.length === 0 && m.overdue.length === 0 && Object.keys(s31s.getState().canvas.nodes).length === 6; })());
  } catch (e) {
    check('시나리오 31 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('32', '[32] 5차 보완 — 공통 소속·고정 그리드 배치(프로젝트 없음/삭제) · 빈 영역 positions 잔재 정리');
  try {
    var T32 = toDateStr(NOW);
    function hit32(a, b, m) { m = m || 0; return a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y; }
    function headRectOf(a) { return { key: a.key, x: a.x, y: a.y, w: a.w, h: LAYOUT.headH }; }
    function nodeRects32(st, sizes) {
      return Object.keys(st.canvas.nodes).map(function (id) {
        var n = st.canvas.nodes[id];
        var sz = sizes[id] || { w: 332, h: 150 };
        return { x: n.x, y: n.y, w: sz.w, h: sz.h };
      });
    }
    // 프로젝트 0개 + 독립 작업 3개 — 사용자 제보 화면 재현
    var s32 = freshEmpty();
    var UP32a = s32.addItem({ title: '오전 팀 회의', category: 'work', dueAt: addDaysStr(T32, 1) }).id;
    var UP32b = s32.addItem({ title: '운동 30분', category: 'health', dueAt: addDaysStr(T32, 1) }).id;
    var UN32 = s32.addItem({ title: '새 작업', category: 'life' }).id;
    var nUP32a = s32.placeOnCanvas(UP32a, 72, 120).id;
    var nUP32b = s32.placeOnCanvas(UP32b, 816, 120).id;
    var nUN32 = s32.placeOnCanvas(UN32, 444, 252).id;
    var sizes32 = {};
    sizes32[nUP32a] = { w: 332, h: 150 }; sizes32[nUP32b] = { w: 332, h: 150 }; sizes32[nUN32] = { w: 332, h: 150 };
    s32.autoArrange({ sizes: sizes32 });
    var st32 = s32.getState();
    var geo32 = computeAreaGeometry(st32, { sizes: sizes32, today: T32 });
    var topIndep32 = LAYOUT.originY + LAYOUT.headH + LAYOUT.emptyProjGap;
    check('32-1 프로젝트 0개: projects 헤더는 originY, 하단 독립 영역은 그 바로 아래(불필요한 상단 빈 공간 없음)',
      geo32.areas.projects.y === LAYOUT.originY && geo32.areas.today.y === topIndep32 && geo32.areas.upcoming.y === topIndep32 && geo32.areas.undated.y === topIndep32 && LAYOUT.emptyProjGap <= 24,
      JSON.stringify({ proj: headRectOf(geo32.areas.projects), today: headRectOf(geo32.areas.today) }));
    check('32-2 기한 초과 0건 숨김 · 오늘/예정/미정 3열 고정 그리드(상단 240 · 열 간격 40 · 헤더 높이 동일)',
      (!geo32.areas.overdue)
      && geo32.areas.today.x === LAYOUT.originX && geo32.areas.today.w === Math.max(LAYOUT.indepW, 332) + 32
      && geo32.areas.upcoming.x === LAYOUT.originX + geo32.areas.today.w + LAYOUT.colGap
      && geo32.areas.undated.x === geo32.areas.upcoming.x + geo32.areas.upcoming.w + LAYOUT.colGap
      && [geo32.areas.today, geo32.areas.upcoming, geo32.areas.undated].every(function (a) { return a.y === topIndep32 && headRectOf(a).h === LAYOUT.headH; }),
      JSON.stringify({ t: headRectOf(geo32.areas.today), u: headRectOf(geo32.areas.upcoming), d: headRectOf(geo32.areas.undated) }));
    var nodes32 = nodeRects32(st32, sizes32);
    var headRects32 = Object.keys(geo32.areas).map(function (k) { return geo32.areas[k]; }).filter(function (a) { return a.show && Number.isFinite(a.x) && Number.isFinite(a.y); }).map(headRectOf);
    var ov32 = 0;
    for (var i32 = 0; i32 < headRects32.length; i32++) {
      for (var j32 = i32 + 1; j32 < headRects32.length; j32++) if (hit32(headRects32[i32], headRects32[j32], 15.99)) ov32++;
      for (var k32 = 0; k32 < nodes32.length; k32++) if (hit32(headRects32[i32], nodes32[k32], 15.99)) ov32++;
    }
    check('32-3 자동 정렬 후 모든 영역 헤더가 노드·다른 헤더와 최소 16px 여유로 비겹침', ov32 === 0, 'overlaps=' + ov32 + ' heads=' + JSON.stringify(headRects32) + ' nodes=' + JSON.stringify(nodes32));
    // 32-4 computeAutoLayout: 빈 영역은 낡은 좌표를 저장하지 않는다(x:null)
    var s32b = freshEmpty();
    var P32b = s32b.addItem({ title: '프로젝트', category: 'project' }).id;
    var T32b = s32b.addItem({ title: '오늘 작업', dueAt: T32 }).id;
    s32b.placeOnCanvas(P32b, 72, 72);
    s32b.placeOnCanvas(T32b, 500, 500);
    s32b.autoArrange({ sizes: {} });
    var pos32b = s32b.getState().canvas.areas.positions;
    check('32-4 computeAutoLayout: 빈 블록(예정·미정)도 고정 좌표 및 제목 유지',
      pos32b.today && pos32b.today.x === LAYOUT.originX && pos32b.upcoming && Number.isFinite(pos32b.upcoming.x) && pos32b.undated && Number.isFinite(pos32b.undated.x) && !pos32b.overdue,
      JSON.stringify(pos32b));
    // 32-5 프로젝트를 지우고 자동 정렬하면 독립 영역이 상단으로 올라온다
    var s32c = freshEmpty();
    var P32c = s32c.addItem({ title: '프로젝트', category: 'project' }).id;
    var U32c = s32c.addItem({ title: '예정 작업', dueAt: addDaysStr(T32, 1) }).id;
    s32c.placeOnCanvas(P32c, 72, 72);
    var nU32c = s32c.placeOnCanvas(U32c, 72, 72).id;
    s32c.autoArrange({ sizes: {} });
    s32c.deleteItems([P32c], { withDescendants: true });
    var sz32c = {}; sz32c[nU32c] = { w: 332, h: 150 };
    s32c.autoArrange({ sizes: sz32c });
    var st32c = s32c.getState();
    var geo32c = computeAreaGeometry(st32c, { sizes: sz32c, today: T32 });
    var heads32c = Object.keys(geo32c.areas).map(function (k) { return geo32c.areas[k]; }).filter(function (a) { return a.show && Number.isFinite(a.x) && Number.isFinite(a.y); }).map(headRectOf);
    var nodes32c = nodeRects32(st32c, sz32c);
    var ov32c = 0;
    for (var i32c = 0; i32c < heads32c.length; i32c++) {
      for (var j32c = i32c + 1; j32c < heads32c.length; j32c++) if (hit32(heads32c[i32c], heads32c[j32c], 15.99)) ov32c++;
      for (var k32c = 0; k32c < nodes32c.length; k32c++) if (hit32(heads32c[i32c], nodes32c[k32c], 15.99)) ov32c++;
    }
    check('32-5 프로젝트 삭제 후 재정렬: 프로젝트 헤더 originY · 독립 영역이 바로 아래로 올라오고 노드와 비겹침',
      ov32c === 0 && geo32c.areas.projects.y === LAYOUT.originY && geo32c.areas.upcoming.y === topIndep32 && nodes32c[0].y > topIndep32 + LAYOUT.headH + 15.99,
      'overlaps=' + ov32c + ' heads=' + JSON.stringify(heads32c) + ' nodes=' + JSON.stringify(nodes32c));
    // 32-6 프로젝트 소속 판별(공통 로직): 날짜가 없거나 손자인 작업도 projects 영역, 하단은 최하단 + 120px
    var s32d = freshEmpty();
    var P32d = s32d.addItem({ title: '프로젝트', category: 'project' }).id;
    var C32d = s32d.addItem({ title: '날짜 없는 하위', category: 'work' }).id;
    var G32d = s32d.addItem({ title: '손자 작업', category: 'life', dueAt: T32 }).id;
    var I32d = s32d.addItem({ title: '독립 오늘', category: 'life', dueAt: T32 }).id;
    s32d.addEdge ? s32d.addEdge(P32d, C32d, 'parent_child') : s32d.tryAddEdge(P32d, C32d, 'parent_child');
    s32d.tryAddEdge(C32d, G32d, 'parent_child');
    s32d.tryAddEdge(P32d, I32d, 'related');
    s32d.placeOnCanvas(P32d, 72, 72);
    s32d.placeOnCanvas(C32d, 600, 72);
    s32d.placeOnCanvas(G32d, 1100, 72);
    s32d.placeOnCanvas(I32d, 72, 600);
    s32d.autoArrange({ sizes: {} });
    var geo32d = computeAreaGeometry(s32d.getState(), { today: T32 });
    var model32d = buildUnifiedLeftModel(s32d.getState(), T32);
    check('32-6 공통 소속 판별: 날짜 없는 하위·손자·오늘 날짜 하위는 모두 projects, related만 있는 작업은 오늘 독립',
      canvasAreaOfItem(s32d.getState(), C32d, T32) === 'projects' && canvasAreaOfItem(s32d.getState(), G32d, T32) === 'projects' && canvasAreaOfItem(s32d.getState(), I32d, T32) === 'today'
      && model32d.today.length === 1 && model32d.undated.length === 0 && model32d.overdue.length === 0
      && geo32d.areas.today.y >= geo32d.areas.projects.y + LAYOUT.headH + LAYOUT.areaGap,
      JSON.stringify({ c: canvasAreaOfItem(s32d.getState(), C32d, T32), g: canvasAreaOfItem(s32d.getState(), G32d, T32), i: canvasAreaOfItem(s32d.getState(), I32d, T32), today: model32d.today.length, undated: model32d.undated.length, geoTodayY: geo32d.areas.today.y }));
  } catch (e) {
    check('시나리오 32 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('33', '[33] r10 — 반복 일정 완료 시 다음 회차 생성 · 캔버스 전체 초기화(설정 보존) · 진행률 중복 금지');
  try {
    // 33-1 반복 날짜 계산
    check('33-1 nextRecurrenceDate: daily +1 · weekly +7 · monthly 말일 보정',
      nextRecurrenceDate('2026-12-28', 'daily') === '2026-12-29' && nextRecurrenceDate('2026-12-28', 'weekly') === '2027-01-04' && nextRecurrenceDate('2026-01-31', 'monthly') === '2026-02-28' && nextRecurrenceDate('2026-12-28', null) === null);

    // 33-2 반복 작업 완료 → 원본은 완료 기록 유지, 다음 날짜의 새 작업 생성
    var s33 = freshEmpty();
    var R33 = s33.addItem({ title: '약 먹기', category: 'life', dueAt: T32, recurrence: 'daily' }).id;
    s33.placeOnCanvas(R33, 100, 100);
    s33.toggleDone(R33);
    var st33 = s33.getState();
    var orig33 = st33.items[R33];
    var next33 = Object.values(st33.items).filter(function (i) { return i.id !== R33 && i.seriesId === R33; })[0];
    check('33-2 반복 완료: 원본 완료 유지 + 다음 날짜(D+1) 새 작업 생성',
      orig33.status === 'done' && !!next33 && next33.status === 'todo' && next33.dueAt === addDaysStr(T32, 1) && next33.recurrence === 'daily' && next33.title === '약 먹기',
      JSON.stringify({ o: orig33.status, n: next33 && [next33.dueAt, next33.status] }));
    check('33-2 다음 회차도 캔버스 노드로 배치된다', !!Object.values(st33.canvas.nodes).filter(function (n) { return n.itemId === next33.id; })[0]);
    // 원본을 완료 취소 후 다시 완료해도 같은 날짜 회차가 중복 생성되지 않는다
    s33.toggleDone(R33);
    s33.toggleDone(R33);
    check('33-2 같은 회차 중복 생성 없음', Object.values(s33.getState().items).filter(function (i) { return i.id !== R33 && i.seriesId === R33; }).length === 1);

    // 33-3 프로젝트 하위 반복 작업: 상위 연결을 유지하며 다음 회차 생성
    var s33b = freshEmpty();
    var P33b = s33b.addItem({ title: '프로젝트', category: 'project' }).id;
    s33b.placeOnCanvas(P33b, 72, 72);
    var C33b = s33b.addSubtask(P33b, '주간 회의록', { dueAt: T32 }).item.id;
    s33b.updateItemProperties(C33b, { recurrence: 'weekly' });
    s33b.toggleDone(C33b);
    var st33b = s33b.getState();
    var nx33b = Object.values(st33b.items).filter(function (i) { return i.id !== C33b && i.seriesId === C33b; })[0];
    check('33-3 반복 설정·완료: 다음 주 회차가 같은 프로젝트 하위로 생성',
      !!nx33b && nx33b.dueAt === addDaysStr(T32, 7) && getParentIds(st33b, nx33b.id).indexOf(P33b) !== -1 && getProjectProgress(st33b, P33b).total === 2);

    // 33-4 캔버스 전체 초기화 — 작업/연결/메모/질문/노드 삭제, 사용자 설정은 유지, Undo 가능
    var s33c = freshSeed();
    s33c.setSetting('uiFontScale', 1.15);
    s33c.setSetting('doneDisplay', 'hide');
    s33c.setSetting('notifyMode', 'push');
    s33c.addSticky({ x: 10, y: 10, title: '메모', color: 'steel' });
    var before33c = s33c.getState();
    var keepPcView = before33c.settings.pcView;
    var itemCnt33c = Object.keys(before33c.items).length;
    s33c.clearAllData();
    var st33c = s33c.getState();
    check('33-4 전체 초기화: 항목·연결·포스트잇·질문·노드 모두 비움',
      Object.keys(st33c.items).length === 0 && st33c.edges.length === 0 && Object.keys(st33c.stickies).length === 0 && st33c.questions.length === 0 && Object.keys(st33c.canvas.nodes).length === 0);
    check('33-4 사용자 설정 유지(글자 크기·완료 표시·알림 방식·화면)',
      st33c.settings.uiFontScale === 1.15 && st33c.settings.doneDisplay === 'hide' && st33c.settings.notifyMode === 'push' && st33c.settings.pcView === keepPcView);
    s33c.undo();
    check('33-4 실행 취소로 이전 데이터 복원', Object.keys(s33c.getState().items).length === itemCnt33c);
    s33c.clearAllData();
    check('33-4 빈 캔버스에서 새 작업 생성 가능', (function () { var ni = s33c.addItem({ title: '새 작업', category: 'life', source: 'manual' }); var nn = s33c.placeOnCanvas(ni.id, 72, 72); return !!ni && !!nn && Object.keys(s33c.getState().items).length === 1; })());

    // 33-5 진행률 중복 집계 금지: 프로젝트 → 중간 작업 → 하위 작업 구조에서 말단만 집계
    var s33d = freshEmpty();
    var P33d = s33d.addItem({ title: '프로젝트', category: 'project' }).id;
    var A33d = s33d.addSubtask(P33d, '중간 A').item.id;
    var B33d = s33d.addSubtask(P33d, '일반 B').item.id;
    var A1 = s33d.addSubtask(A33d, 'A 하위 1').item.id;
    var A2 = s33d.addSubtask(A33d, 'A 하위 2').item.id;
    s33d.toggleDone(A1);
    s33d.toggleDone(A33d); // 상위 완료 → 하위 전체 완료
    s33d.toggleDone(B33d);
    check('33-5 진행률: 말단만 집계(중간·상위 중복 없음) 3/3 = 100%', getProjectProgress(s33d.getState(), P33d).total === 3 && getProjectProgress(s33d.getState(), P33d).done === 3 && getProjectProgress(s33d.getState(), P33d).pct === 100, JSON.stringify(getProjectProgress(s33d.getState(), P33d)));
  } catch (e) {
    check('시나리오 33 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('34', '[34] r12 PC 캔버스 커스텀 워크스페이스 — 위젯 3종·스냅·자유요소 정리·도킹 상태·레이아웃 초기화');
  try {
    // 34-1 기본 워크스페이스 상태
    var ws0 = defaultWorkspaceState();
    check('34-1 기본 상태: 위젯 3개(today·scheduled·unscheduled) · placed=false · 기본 너비 340 · 최소 240',
      WS_WIDGET_KEYS.length === 3 && ['today', 'scheduled', 'unscheduled'].every(function (k) { return ws0.widgets[k] && ws0.widgets[k].w === 340 && WS_WIDGET_DEFAULT.minW === 240 && ws0.widgets[k].docked === false && ws0.widgets[k].locked === false; }) && ws0.placed === false,
      JSON.stringify(ws0));
    check('34-1 도킹 기본값: 오른쪽 300 · 하단 220 · 순서 빈 배열',
      ws0.dock.right.size === 300 && ws0.dock.bottom.size === 220 && Array.isArray(ws0.dock.right.order) && ws0.dock.right.order.length === 0 && ws0.dock.bottom.order.length === 0);
    // 34-2 레거시/손상 데이터 정규화
    var wsn = normalizeWorkspace({ widgets: { today: { x: 'abc', y: 40, w: 50, h: -10, collapsed: 'yes' }, bogus: { x: 1 } }, dock: { right: { size: 1 }, bottom: null }, placed: 1 });
    check('34-2 정규화: 잘못된 값은 안전한 기본값으로(최소 너비 240 유지 · 알 수 없는 위젯 제거 · 도크 최소 크기 보장)',
      wsn.widgets.today.x === 72 && wsn.widgets.today.w === 240 && wsn.widgets.today.h >= 96 && wsn.widgets.today.collapsed === false && !wsn.widgets.bogus && wsn.dock.right.size >= 200 && wsn.fixedVersion === 2 && wsn.placed === false,
      JSON.stringify(wsn.widgets.today));
    check('34-2 정규화: null/undefined → 기본 상태', normalizeWorkspace(null).placed === false && normalizeWorkspace(undefined).widgets.scheduled.w === 340);

    // 34-3 마그네틱 스냅 — 왼쪽 모서리·중심선·16px 간격
    var others = [{ x: 400, y: 100, w: 300, h: 200 }];
    var sn1 = computeRectSnap({ x: 405, y: 500, w: 300, h: 120 }, others, { threshold: 10, gap: 16 });
    check('34-3 왼쪽 모서리 정렬 스냅(5px 이내 → dx=-5 · 세로 가이드)', sn1.dx === -5 && sn1.vx.length === 2, JSON.stringify(sn1));
    var sn2 = computeRectSnap({ x: 80, y: 500, w: 300, h: 120 }, others, { threshold: 10, gap: 16 });
    check('34-3 인접 16px 간격 스냅(오른쪽이 400-16=384 → x=84)', sn2.dx === 4 && 80 + 300 + sn2.dx + 16 === 400, JSON.stringify(sn2));
    var sn3 = computeRectSnap({ x: 1000, y: 500, w: 300, h: 120 }, others, { threshold: 10, gap: 16 });
    check('34-3 감지 범위 밖이면 스냅 없음(dx=0, guides 없음)', sn3.dx === 0 && sn3.dy === 0 && sn3.vx.length === 0 && sn3.hy.length === 0, JSON.stringify(sn3));
    var sn4 = computeRectSnap({ x: 2000, y: 105, w: 300, h: 120 }, others, { threshold: 10, gap: 16 });
    check('34-3 상단 모서리 스냅(5px → dy=-5 · 가로 가이드)', sn4.dy === -5 && sn4.hy.length === 2, JSON.stringify(sn4));
    var sn5 = computeRectSnap({ x: 400 + 150 - 150 + 3, y: 800, w: 300, h: 100 }, others, { threshold: 10, gap: 16 });
    check('34-3 중심선 정렬 스냅(중심 550, 3px 차이 → dx=-3)', sn5.dx === -3, JSON.stringify(sn5));
    // 34-4 리사이즈 스냅 — 이웃과 같은 너비/모서리
    var rs1 = computeResizeSnap({ x: 100, y: 100, w: 297, h: 200 }, 'e', [{ x: 600, y: 100, w: 300, h: 200 }], { threshold: 10, gap: 16 });
    check('34-4 오른쪽 변 리사이즈: 이웃과 같은 너비(300)로 스냅', rs1.dw === 3, JSON.stringify(rs1));
    var rs2 = computeResizeSnap({ x: 100, y: 100, w: 300, h: 197 }, 's', [{ x: 600, y: 100, w: 300, h: 200 }], { threshold: 10, gap: 16 });
    check('34-4 하단 변 리사이즈: 이웃과 같은 높이(200)로 스냅', rs2.dh === 3, JSON.stringify(rs2));

    // 34-5 자유 요소 충돌 정리 — 잠긴 요소 유지 · 잠금 해제 요소 최소 이동 · 최종 충돌 없음(16px)
    var freeItems = [
      { kind: 'widget', id: 'today', x: 72, y: 72, w: 300, h: 150, locked: false },
      { kind: 'widget', id: 'scheduled', x: 100, y: 90, w: 300, h: 150, locked: false },
      { kind: 'widget', id: 'unscheduled', x: 1200, y: 40, w: 300, h: 150, locked: true },
      { kind: 'sticky', id: 'st1', x: 72, y: 72, w: 200, h: 120, locked: false }
    ];
    var proj = [{ x: 72, y: 200, w: 420, h: 200 }];
    var res5 = arrangeFreeElements(proj, freeItems, { gap: 16 });
    var placed5 = proj.concat([freeItems[2]]).concat(Object.keys(res5.widgets).map(function (k) { var it = freeItems.filter(function (f) { return f.id === k; })[0]; return { x: res5.widgets[k].x, y: res5.widgets[k].y, w: it.w, h: it.h }; })).concat(Object.keys(res5.stickies).map(function (k) { var it = freeItems.filter(function (f) { return f.id === k; })[0]; return { x: res5.stickies[k].x, y: res5.stickies[k].y, w: it.w, h: it.h }; }));
    var anyCollide5 = false;
    for (var i5 = 0; i5 < placed5.length; i5 += 1) for (var j5 = i5 + 1; j5 < placed5.length; j5 += 1) {
      var a5 = placed5[i5], b5 = placed5[j5];
      if (a5.x < b5.x + b5.w + 16 && a5.x + a5.w + 16 > b5.x && a5.y < b5.y + b5.h + 16 && a5.y + a5.h + 16 > b5.y) anyCollide5 = true;
    }
    check('34-5 충돌 정리: 겹친 자유 위젯·메모가 16px 간격으로 비켜남 · 잠긴 위젯(1200,40) 위치 유지 · 최종 충돌 없음',
      !anyCollide5 && !res5.widgets.unscheduled && res5.widgets.today && res5.widgets.scheduled && res5.stickies.st1 && freeItems[2].x === 1200 && freeItems[2].y === 40,
      JSON.stringify(res5));
    // 34-6 도킹 순서 삽입 인덱스
    var rects6 = { today: { x: 0, y: 0, w: 300, h: 200 }, scheduled: { x: 0, y: 220, w: 300, h: 200 } };
    check('34-6 도킹 순서 삽입: 위=0 · 사이=1 · 아래=2',
      dockInsertIndex(['today', 'scheduled'], rects6, 50, 'y') === 0 && dockInsertIndex(['today', 'scheduled'], rects6, 210, 'y') === 1 && dockInsertIndex(['today', 'scheduled'], rects6, 500, 'y') === 2);
    var dc = defaultWidgetCoords(300);
    check('34-7 기본 위젯 좌표: 프로젝트 하단+56 · 가로 3개 일정 간격(16px)',
      dc.today.y === 356 && dc.scheduled.y === 356 && dc.unscheduled.y === 356 && dc.today.x === 72 && dc.scheduled.x === 72 + 356 && dc.unscheduled.x === 72 + 712, JSON.stringify(dc));

    // 34-8 store: 위젯 상태·도킹·초기화 — 데이터 보존 · Undo 동작
    var s34 = freshEmpty();
    var P34 = s34.addItem({ title: '출시', category: 'project' }).id;
    s34.placeOnCanvas(P34, 72, 72);
    var C34 = s34.addSubtask(P34, '하위', { dueAt: '2026-12-24' }).item.id;
    s34.toggleDone(C34);
    var w1 = s34.setWidgetState('today', { x: 222, y: 333, w: 340, collapsed: true }, { label: 'test' });
    var st34 = s34.getState();
    check('34-8 setWidgetState: 위젯별 독립 상태 저장 · placed=true · 다른 위젯 무변경',
      w1.x === 222 && w1.y === 333 && w1.w === 340 && w1.collapsed === true && st34.canvas.workspace.placed === true && st34.canvas.workspace.widgets.scheduled.x === 428 && st34.canvas.workspace.widgets.unscheduled.x === 784);
    s34.setWidgetState('today', { docked: true, dockSide: 'right', dockOrder: 0 });
    s34.setWidgetState('scheduled', { docked: true, dockSide: 'bottom', dockOrder: 0 });
    var st34b = s34.getState();
    check('34-8 오른쪽+하단 동시 도킹: dock.order 갱신 · dockSide 기록',
      st34b.canvas.workspace.widgets.today.docked && st34b.canvas.workspace.widgets.today.dockSide === 'right' && st34b.canvas.workspace.widgets.scheduled.dockSide === 'bottom' &&
      JSON.stringify(st34b.canvas.workspace.dock.right.order) === JSON.stringify(['today']) && JSON.stringify(st34b.canvas.workspace.dock.bottom.order) === JSON.stringify(['scheduled']));
    s34.setDockState('right', { size: 380 });
    check('34-8 setDockState: 도킹 영역 크기 저장', s34.getState().canvas.workspace.dock.right.size === 380);
    s34.setWidgetState('today', { docked: false, dockSide: null, x: 500, y: 600 });
    var st34c = s34.getState();
    check('34-8 도킹 해제: dock.order 에서 제거 · 자유 좌표 복귀 · 위젯 ID 유지',
      st34c.canvas.workspace.widgets.today.docked === false && st34c.canvas.view && st34c.canvas.workspace.dock.right.order.length === 0 && st34c.canvas.workspace.widgets.today.x === 500 && WS_WIDGET_KEYS.indexOf('today') !== -1);
    s34.resetWorkspaceLayout();
    var st34d = s34.getState();
    check('34-8 레이아웃 초기화: 위젯·도크·뷰만 기본값 · 작업·완료·계층 데이터 보존',
      st34d.canvas.workspace.placed === false && st34d.canvas.workspace.widgets.today.x === 72 && st34d.canvas.workspace.dock.right.size === 300 && st34d.canvas.view.zoom === 1 &&
      Object.keys(st34d.items).length === 2 && st34d.items[C34].status === 'done' && getParentIds(st34d, C34).indexOf(P34) !== -1);
    s34.undo();
    check('34-8 실행 취소: 레이아웃 초기화 되돌림(직전 배치 복원)', s34.getState().canvas.workspace.widgets.today.x === 500);
    // 34-9 레거시 상태 정규화(워크스페이스 필드 없음) → 기본 레이아웃 + 데이터 보존
    var legacy34 = JSON.parse(JSON.stringify(s34.getState()));
    delete legacy34.canvas.workspace;
    s34.loadState(legacy34);
    var st34e = s34.getState();
    check('34-9 레거시 로드: 워크스페이스 상태 없어도 기본 레이아웃 적용 · 작업 데이터 보존',
      st34e.canvas.workspace.placed === false && st34e.canvas.workspace.widgets.today.docked === false && Object.keys(st34e.items).length === 2 && st34e.edges.length === s34.getState().edges.length);
  } catch (e) {
    check('시나리오 34 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('35', '[35] r16 홈 벤토 그리드 · 집중 도구 통합 · 3종 알림 · NLP 날짜 정확도 · 완료 집계');
  try {
    var hw0 = normalizeHomeWorkspace(null);
    check('35-1 홈 기본 상태: 6개 위젯(오늘·예정·미정·프로젝트·캘린더·집중 도구) · 12열 벤토 · placed=false',
      HOME_WIDGET_KEYS.length === 6 && HOME_WIDGET_KEYS.join(',') === 'today,scheduled,unscheduled,projects,calendar,focus' &&
      HOME_WIDGET_KEYS.every(function (k) { return !!hw0.widgets[k] && hw0.widgets[k].present === true; }) && hw0.placed === false &&
      hw0.widgets.today.col === 0 && hw0.widgets.today.span === 3 && hw0.widgets.calendar.col === 9 && hw0.widgets.calendar.span === 3 && hw0.widgets.focus.col === 9,
      JSON.stringify(Object.keys(hw0.widgets)));
    var hwBad = normalizeHomeWorkspace({ gridVersion: 2, widgets: { calendar: { span: 0, col: 11 }, today: { span: 99 }, projects: { order: -5 } } });
    check('35-2 홈 벤토 정규화: 최소 span·열 경계 보정 · 레거시(r15)는 기본 벤토로 1회 이전(도킹 유지)',
      hwBad.widgets.calendar.span >= 2 && hwBad.widgets.calendar.col <= 12 - hwBad.widgets.calendar.span && hwBad.widgets.today.span <= 12 && hwBad.widgets.projects.order >= 0 &&
      normalizeHomeWorkspace({ widgets: { today: { x: 120, y: 400, w: 400 }, calendar: { docked: true, dockSide: 'right' } } }).widgets.today.col === 0 &&
      normalizeHomeWorkspace({ widgets: { calendar: { docked: true, dockSide: 'right' } } }).widgets.calendar.docked === true);

    var s35 = freshEmpty();
    var st35a = s35.getState();
    check('35-3 새 상태: 홈 워크스페이스 6개 · 캔버스 워크스페이스 3개(서로 독립) · 캔버스 추가 위젯(캘린더·집중 도구)',
      Object.keys(st35a.settings.homeWorkspace.widgets).length === 6 && Object.keys(st35a.canvas.workspace.widgets).length === 3 && WS_EXTRA_WIDGET_KEYS.join(',') === 'calendar,focus');
    var canvasBefore = JSON.stringify(st35a.canvas.workspace);
    s35.setHomeWidgetState('today', { col: 2, span: 4, order: 1, locked: true }, { label: '홈 이동' });
    var st35b = s35.getState();
    check('35-4 setHomeWidgetState: 홈 위젯만 저장 · 잠금 · placed=true · 캔버스 워크스페이스 불변',
      st35b.settings.homeWorkspace.widgets.today.col === 2 && st35b.settings.homeWorkspace.widgets.today.span === 4 && st35b.settings.homeWorkspace.widgets.today.order <= 2 &&
      st35b.settings.homeWorkspace.widgets.today.locked === true && st35b.settings.homeWorkspace.placed === true && JSON.stringify(st35b.canvas.workspace) === canvasBefore);
    s35.setHomeWidgetPositions({ today: { col: 1, span: 5, order: 0 }, calendar: { col: 8, span: 4, order: 2 } }, { label: '홈 여러 위젯 이동' });
    var st35c = s35.getState();
    check('35-5 setHomeWidgetPositions: 여러 위젯 한 커밋 · Undo 1단계로 복원',
      st35c.settings.homeWorkspace.widgets.today.col === 1 && st35c.settings.homeWorkspace.widgets.today.span === 5 && st35c.settings.homeWorkspace.widgets.calendar.col === 8 && s35.undo() && s35.getState().settings.homeWorkspace.widgets.today.col === 2);
    s35.setHomeWidgetState('focus', { docked: true, dockSide: 'right' }, { dockTarget: { side: 'right', anchor: null, edge: 'bottom' } });
    s35.setHomeWidgetState('calendar', { docked: true, dockSide: 'right' }, { dockTarget: { side: 'right', anchor: 'focus', edge: 'bottom' } });
    var st35d = s35.getState();
    check('35-6 홈 도킹: 오른쪽 패널 2개 · 순서 · 분할 트리(경계선 크기 조절 기반) 저장',
      JSON.stringify(st35d.settings.homeWorkspace.dock.right.order) === JSON.stringify(['focus', 'calendar']) && !!st35d.settings.homeWorkspace.dock.right.tree);
    s35.setHomeDockState('right', { tree: { axis: 'y', ratio: 0.4, a: 'focus', b: 'calendar' } });
    check('35-7 setHomeDockState: 분할 비율 저장', s35.getState().settings.homeWorkspace.dock.right.tree.ratio === 0.4);
    s35.setHomeDockState('bottom', { size: 260 });
    check('35-8 setHomeDockState: 하단 도크 크기 저장', s35.getState().settings.homeWorkspace.dock.bottom.size === 260);

    // 캔버스 추가 위젯(캘린더·집중 도구)
    s35.showWidgetOnCanvas('calendar');
    var st35e = s35.getState();
    check('35-9 showWidgetOnCanvas: 캔버스 워크스페이스에 캘린더 추가(present) · 화면 고정 기본 · 홈 배치는 그대로',
      !!st35e.canvas.workspace.widgets.calendar && st35e.canvas.workspace.widgets.calendar.present === true && st35e.canvas.workspace.widgets.calendar.zoomLinked === false &&
      st35e.settings.homeWorkspace.widgets.calendar.docked === true && Object.keys(st35e.settings.homeWorkspace.widgets).length === 6);
    s35.showWidgetOnCanvas('focus');
    s35.setWidgetState('calendar', { x: 500, y: 600, locked: true, zoomLinked: true });
    check('35-10 캔버스 추가 위젯도 setWidgetState(이동·잠금·배율 연동 토글)로 관리',
      s35.getState().canvas.workspace.widgets.calendar.x === 500 && s35.getState().canvas.workspace.widgets.calendar.locked === true && s35.getState().canvas.workspace.widgets.calendar.zoomLinked === true && s35.getState().canvas.workspace.widgets.focus.present === true);
    s35.hideWidgetFromCanvas('focus');
    check('35-11 hideWidgetFromCanvas: 캔버스에서 숨김(present=false) · 홈에는 유지 · 데이터 무관',
      s35.getState().canvas.workspace.widgets.focus.present === false && Object.keys(s35.getState().settings.homeWorkspace.widgets).length === 6);
    s35.resetWorkspaceLayout();
    check('35-12 캔버스 레이아웃 초기화: 추가된 위젯(캘린더 등)은 유지 · 자유 배치로 복귀 · 홈 배치는 불변',
      s35.getState().canvas.workspace.placed === false && s35.getState().canvas.workspace.widgets.calendar.present === true && s35.getState().canvas.workspace.widgets.calendar.docked === false &&
      s35.getState().settings.homeWorkspace.dock.right.tree.ratio === 0.4);

    // 벤토 패킹 — 12열 · 잠금 고정 · 겹침 없음 · 빈 공간 압축
    var pack = packHomeBento([
      { key: 'today', col: 0, span: 3, order: 2, measuredH: 180 },
      { key: 'scheduled', col: 3, span: 3, order: 3, measuredH: 220 },
      { key: 'unscheduled', col: 6, span: 3, order: 4, measuredH: 140 },
      { key: 'calendar', col: 9, span: 3, order: 5, measuredH: 300 },
      { key: 'focus', col: 9, span: 3, order: 6, measuredH: 200 },
      { key: 'projects', col: 0, span: 9, order: 7, measuredH: 160 },
    ], { cols: 12, width: 1216, gap: 16, fixed: [{ key: 'kpi', col: 0, span: 9, h: 80, y: 0 }, { key: 'alert', col: 0, span: 9, h: 46, y: 0 }] });
    var pk = pack.positions;
    check('35-13 벤토 기본 배치: 요약·알림(cols 0~8) 오른쪽 끝 = 미정 카드 오른쪽 끝 · 캘린더 오른쪽 상단 · 집중 도구는 캘린더 아래',
      pk.kpi.x === 0 && pk.alert.x === 0 && (pk.kpi.x + pk.kpi.w) === (pk.unscheduled.x + pk.unscheduled.w) && pk.calendar.x > pk.unscheduled.x && pk.calendar.y === 0 && pk.focus.x === pk.calendar.x && pk.focus.y >= pk.calendar.y + pk.calendar.h + 16);
    check('35-14 벤토 압축: 오늘·예정·미정 같은 줄 · 프로젝트는 그 아래 · 겹침 없음(간격 16px)',
      pk.today.y === pk.scheduled.y && pk.scheduled.y === pk.unscheduled.y && pk.projects.y >= Math.max(pk.today.y + pk.today.h, pk.scheduled.y + pk.scheduled.h, pk.unscheduled.y + pk.unscheduled.h) + 16 &&
      Object.keys(pk).every(function (a, i, arr) { return arr.every(function (b, j) { if (i === j) return true; var A = pk[a], B = pk[b]; return !(A.x < B.x + B.w + 16 && A.x + A.w + 16 > B.x && A.y < B.y + B.h + 16 && A.y + A.h + 16 > B.y); }); }));
    var packLocked = packHomeBento([
      { key: 'today', col: 0, span: 3, order: 0, measuredH: 200, locked: true, x: 10, y: 500 },
      { key: 'scheduled', col: 0, span: 3, order: 1, measuredH: 200 },
    ], { cols: 12, width: 1216, gap: 16, fixed: [] });
    check('35-15 벤토 잠금 위젯 위치 유지 · 다른 카드는 잠긴 위젯과 겹치지 않게 재배치', packLocked.positions.today.x === 10 && packLocked.positions.today.y === 500 && (packLocked.positions.scheduled.y + 200 <= 500 || packLocked.positions.scheduled.y >= 500 + 200 + 16));

    // NLP 날짜 해석 — 이번주내로(일요일) · 다음 주 금요일 · 연도 넘김 · 미정 · 단어 오인 금지 · 반복
    var T35 = '2026-12-29';
    var pA = parseKoreanInput('이번주내로 연말정산 알아보기', { today: T35 }).intents[0];
    check('35-16 자연어: "이번주내로 연말정산 알아보기" → 제목 보존 · 마감 2027-01-03(일) · 예정 분류(오늘 아님)',
      pA.title === '연말정산 알아보기' && pA.dueAt === '2027-01-03' && pA.scheduledAt === null && pA.dueAt !== T35);
    var pB = parseKoreanInput('이번 주 금요일까지 디자인 수정', { today: T35 }).intents[0];
    check('35-17 자연어: "이번 주 금요일까지" → 2027-01-01 마감 · 제목 "디자인 수정"', pB.dueAt === '2027-01-01' && pB.title === '디자인 수정');
    var pC = parseKoreanInput('금요일부터 운동', { today: T35 }).intents[0];
    check('35-18 자연어: "금요일부터"는 시작일(마감일 아님)', pC.scheduledAt === '2027-01-01' && pC.dueAt === null && pC.title === '운동');
    var pD = parseKoreanInput('오늘의집 쿠폰 확인', { today: T35 }).intents[0];
    var pE = parseKoreanInput('연말정산 서류 챙기기', { today: T35 }).intents[0];
    check('35-19 자연어: 오늘의집·연말정산은 날짜로 오인하지 않고 날짜가 없으면 미정', pD.dueAt === null && pD.scheduledAt === null && pD.title === '오늘의집 쿠폰 확인' && pE.dueAt === null && pE.title === '연말정산 서류 챙기기');
    var pF = parseKoreanInput('담주 월요일 회의', { today: T35 }).intents[0];
    var pG = parseKoreanInput('1월 3일 여행 준비', { today: T35 }).intents[0];
    var pH = parseKoreanInput('이번 달 안에 정리', { today: T35 }).intents[0];
    check('35-20 자연어: 다음 주 월요일(2027-01-04) · 1월 3일(연도 넘김 2027-01-03) · 이번 달 안에(2026-12-31)',
      pF.dueAt === '2027-01-04' && pG.dueAt === '2027-01-03' && pH.dueAt === '2026-12-31');
    var pI = parseKoreanInput('매주 월요일 청소', { today: T35 }).intents[0];
    var pJ = parseKoreanInput('매월 15일 카드값', { today: T35 }).intents[0];
    check('35-21 자연어: 반복 일정(매주 월요일·매월 15일) 반복 주기와 다음 날짜 해석', pI.recurrence === 'weekly' && pI.dueAt === '2027-01-04' && pI.title === '청소' && pJ.recurrence === 'monthly' && pJ.dueAt === '2027-01-15' && pJ.title === '카드값');

    // 반복 일정 중복 생성 금지 + 완료된 지난 작업 기한 초과 제외(전날 2개 중 1개 완료)
    var s35r = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: createEmptyState() });
    var repRes = applyQuickAddInput(s35r, 'undated', '매주 월요일 청소', new Date('2026-12-29T09:00:00'));
    var repId = repRes.items[0].id;
    s35r.toggleDone(repId);
    var next1 = Object.values(s35r.getState().items).filter(function (i) { return i.seriesId === repId && i.id !== repId; });
    s35r.toggleDone(repId); // 완료 취소 후 다시 완료해도 다음 회차 중복 생성 금지
    var next2 = Object.values(s35r.getState().items).filter(function (i) { return i.seriesId === repId && i.id !== repId; });
    check('35-22 반복 일정 완료 시 다음 회차 1개만 생성(중복 없음)', next1.length === 1 && next2.length === 1, 'n=' + next1.length + '/' + next2.length);

    var s35c2 = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: createEmptyState() });
    var dPrev = '2026-12-28';
    var prevA = s35c2.addItem({ title: '전날 작업 A', dueAt: dPrev });
    var prevB = s35c2.addItem({ title: '전날 작업 B', dueAt: dPrev });
    s35c2.toggleDone(prevA.id);
    var lmPrev = buildUnifiedLeftModel(s35c2.getState(), '2026-12-29');
    var mBentoPrev = buildBentoModel(s35c2.getState(), '2026-12-29', '2026-12-29T09:00:00');
    check('35-23 전날 작업 2개 중 1개 완료 → 이전 미완료 1 · 기한 초과 1 · 완료된 작업은 기한 초과 제외',
      lmPrev.overdue.length === 2 && lmPrev.overdue.filter(function (i) { return i.status !== 'done'; }).length === 1 &&
      mBentoPrev.kpi.overdue === 1 && mBentoPrev.focus.filter(function (r) { return r.kind === 'overdue' && r.item.status !== 'done'; }).length === 1);

    // 알림 3종 — 필수 확인(앰버) · 결정 필요(라임) · 제안(스틸블루, 확인 필요 개수 제외)
    var s35n = createStore({ now: function () { return new Date('2026-12-29T09:00:00'); }, adapter: createMemoryAdapter(), initial: createEmptyState() });
    var overN = s35n.addItem({ title: '지난 마감 작업', dueAt: '2026-12-27' });
    var impN = s35n.addItem({ title: '중요 미정 작업', important: true });
    var plainN = s35n.addItem({ title: '그냥 날짜 없는 작업' });
    var noChN = s35n.addItem({ title: '하위 없는 프로젝트', category: 'project' });
    s35n.generateLocalQuestions({ maxActive: 8 });
    var notifN = buildNotificationModel(s35n.getState(), '2026-12-29', '2026-12-29T09:00:00');
    var catsN = notifN.due.map(function (e) { return e.category; });
    check('35-24 알림 3종 구분: 지난 마감=필수 확인 · 중요한 미정=결정 필요 · 날짜 없음/하위 없음만으로는 확인 필요 없음',
      catsN.indexOf('required') !== -1 && catsN.indexOf('decision') !== -1 && notifN.due.every(function (e) { return e.category === 'required' || e.category === 'decision'; }) &&
      notifN.due.every(function (e) { return e.itemId !== plainN.id && e.itemId !== noChN.id; }));
    var suggQ = s35n.addQuestion({ text: '제안입니다', category: 'suggestion', linkedItemId: impN.id, status: 'open' });
    var notifN2 = buildNotificationModel(s35n.getState(), '2026-12-29', '2026-12-29T09:00:00');
    check('35-25 제안(C)은 확인 필요 개수에서 제외되고 suggestions 에만 포함', notifN2.counts.due === notifN.due.length && notifN2.suggestions.some(function (e) { return e.id === suggQ.id; }) && notifN2.due.every(function (e) { return e.id !== suggQ.id; }));
    s35n.archiveItem(overN.id);
    var notifN3 = buildNotificationModel(s35n.getState(), '2026-12-29', '2026-12-29T09:00:00');
    check('35-26 보관·삭제된 항목의 알림은 제거', notifN3.due.every(function (e) { return e.itemId !== overN.id; }));

    // 홈 위젯 배치 초기화 + 데이터 보존 + Undo
    var P35 = s35.addItem({ title: '홈프로젝트', category: 'project' }).id;
    var C35a = s35.addSubtask(P35, '하위A', { dueAt: '2026-12-29' }).item.id;
    var C35b = s35.addSubtask(P35, '하위B', {}).item.id;
    s35.toggleDone(C35a); s35.toggleDone(C35b);
    check('35-27 프로젝트 자동 완료(100%) · 외부 채점 가중치 없음(말단 done/total)', s35.getState().items[P35].status === 'done' && getProjectProgress(s35.getState(), P35).pct === 100);
    s35.markProjectCelebrated(P35);
    check('35-28 markProjectCelebrated: 1회 연출 기록(celebrated) 저장', s35.getState().items[P35].celebrated === true);
    s35.archiveItem(P35);
    check('35-29 archiveItem: 보관 상태(archived) · archivedAt 기록', s35.getState().items[P35].status === 'archived' && !!s35.getState().items[P35].archivedAt);
    check('35-30 보관된 프로젝트는 활성 프로젝트 목록에서 제외(보관함에서만)', buildUnifiedLeftModel(s35.getState(), '2026-12-29').projects.every(function (p) { return p.item.id !== P35; }));
    s35.restoreArchivedItem(P35);
    check('35-31 restoreArchivedItem: 100% 완료 프로젝트는 완료 상태로 복원 · autoDone · archivedAt 제거',
      s35.getState().items[P35].status === 'done' && s35.getState().items[P35].autoDone === true && s35.getState().items[P35].archivedAt === null);
    s35.resetHomeLayout();
    var st35f = s35.getState();
    check('35-32 resetHomeLayout: 홈 6위젯 기본 벤토 복원(placed=false) · 작업·캔버스 배치·캘린더 추가 위젯 보존',
      st35f.settings.homeWorkspace.placed === false && Object.keys(st35f.settings.homeWorkspace.widgets).length === 6 && st35f.settings.homeWorkspace.widgets.today.docked === false && st35f.settings.homeWorkspace.widgets.today.col === 0 &&
      Object.keys(st35f.items).length === 3 && st35f.canvas.workspace.widgets.calendar.present === true);

    // 저장본 복원(홈 배치 유지) · 레거시(홈 워크스페이스 없음) → 기본값 + 데이터 보존
    s35.setHomeWidgetState('today', { col: 1, span: 4, order: 0 });
    var mem35 = createMemoryAdapter();
    var s35p = createStore({ now: nowFn, adapter: mem35, initial: clone(s35.getState()) });
    var saved35 = JSON.parse(JSON.stringify(s35p.getState()));
    var s35q = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: createEmptyState() });
    s35q.loadState(saved35);
    check('35-33 저장·복원: 홈 벤토 위치·도킹/추가 위젯 상태 유지', s35q.getState().settings.homeWorkspace.widgets.today.col === 1 && s35q.getState().settings.homeWorkspace.widgets.today.span === 4 && s35q.getState().canvas.workspace.widgets.calendar.present === true);
    var legacy35 = JSON.parse(JSON.stringify(saved35));
    delete legacy35.settings.homeWorkspace;
    s35q.loadState(legacy35);
    check('35-34 레거시(홈 워크스페이스 없음) 로드: 6위젯 기본 배치 자동 생성 · 기존 작업 데이터 보존',
      Object.keys(s35q.getState().settings.homeWorkspace.widgets).length === 6 && s35q.getState().settings.homeWorkspace.placed === false && Object.keys(s35q.getState().items).length === 3);

    // 홈·캔버스 완료 데이터 동기화 — 단일 itemId (+ 메모는 집계 제외)
    s35q.toggleDone(C35b);
    s35q.addItem({ title: '메모 집계 제외', type: 'note', memo: '- [ ] 메모 체크' });
    var pmNote = pcExecutionModel(s35q.getState(), '2026-12-29');
    var notifNote = buildNotificationModel(s35q.getState(), '2026-12-29', '2026-12-29T09:00:00');
    var sumNote = getSummaryCounts(s35q.getState(), '2026-12-29');
    check('35-35 홈·캔버스 공용 데이터: 완료 전환 즉시 같은 itemId 상태 반영 · 메모(체크리스트)는 진행률·할 일·알림 집계 제외',
      s35q.getState().items[C35b].status !== 'done' && s35q.getState().items[C35a].status === 'done' &&
      [].concat(pmNote.today, pmNote.overdue, pmNote.upcoming, pmNote.undated).every(function (i) { return i.type !== 'note'; }) &&
      notifNote.all.every(function (e) { return e.itemTitle !== '메모 집계 제외'; }) && sumNote.today === 0 && sumNote.overdue === 0);
  } catch (e) {
    check('시나리오 35 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('36', '[36] r17b 메모 삭제 vs 캔버스에서 빼기 — 삭제 경로가 원본·포스트잇을 함께 제거(사이드바 목록 즉시 반영)');
  try {
    var s36 = freshEmpty();
    var n36 = s36.addItem({ title: '삭제 검증 메모', memo: '내용', type: 'note', category: 'idea', noteColor: 'steel' }).id;
    var st36 = s36.placeNoteOnCanvas(n36, { x: 120, y: 160 });
    check('36-1 메모를 캔버스에 배치: 같은 id 포스트잇(fromNote=true) · 원본 메모 유지', !!st36 && st36.id === n36 && st36.fromNote === true && !!s36.getState().items[n36] && isNoteSticky(s36.getState(), n36));
    s36.deleteSticky(n36);
    check('36-2 캔버스에서 빼기(deleteSticky): 포스트잇만 제거 · 사이드바 원본 메모는 그대로 유지', !s36.getState().stickies[n36] && !!s36.getState().items[n36] && s36.getState().items[n36].type === 'note');
    s36.placeNoteOnCanvas(n36, { x: 140, y: 180 });
    s36.deleteItem(n36, { label: '메모 삭제' });
    check('36-3 메모 삭제(deleteItem): 원본 메모와 캔버스 포스트잇 모두 제거 → 사이드바 목록에서도 사라짐', !s36.getState().items[n36] && !s36.getState().stickies[n36]);
    s36.undo();
    check('36-4 메모 삭제 되돌리기(Undo): 원본 메모와 포스트잇 함께 복구', !!s36.getState().items[n36] && !!s36.getState().stickies[n36] && isNoteSticky(s36.getState(), n36));

    // 여러 메모 일괄 삭제(선택 후 Delete 키 경로 = deleteItems)
    var n36b = s36.addItem({ title: '메모 B', type: 'note', memo: 'b' }).id;
    var n36c = s36.addItem({ title: '메모 C', type: 'note', memo: 'c' }).id;
    s36.placeNoteOnCanvas(n36b, { x: 300, y: 200 });
    s36.placeNoteOnCanvas(n36c, { x: 340, y: 240 });
    s36.beginBatch('메모 삭제');
    s36.deleteItems([n36b, n36c], { label: '메모 삭제' });
    s36.endBatch();
    check('36-5 선택 후 Delete(deleteItems): 선택한 메모의 원본·포스트잇 모두 제거 · 다른 메모는 유지', !s36.getState().items[n36b] && !s36.getState().items[n36c] && !s36.getState().stickies[n36b] && !s36.getState().stickies[n36c] && !!s36.getState().items[n36] && !!s36.getState().stickies[n36]);

    // 노드에 부착된 메모 삭제 — 작업 노드는 남고 메모만 제거
    var task36 = s36.addItem({ title: '작업 노드', category: 'life' }).id;
    var node36 = s36.placeOnCanvas(task36, 500, 300);
    var n36d = s36.addItem({ title: '부착 메모', type: 'note', memo: 'd' }).id;
    s36.placeNoteOnCanvas(n36d, { x: 520, y: 320, attachedNodeId: node36.id });
    s36.deleteItem(n36d, { label: '메모 삭제' });
    check('36-6 노드에 부착된 메모 삭제: 메모 원본·포스트잇만 제거 · 작업 노드는 유지', !s36.getState().items[n36d] && !s36.getState().stickies[n36d] && !!s36.getState().items[task36] && !!s36.getState().canvas.nodes[node36.id]);

    // 레거시 포스트잇(메모 항목 아님)은 캔버스에서만 제거되고 메모 원본과 무관
    var legacy36 = s36.addSticky({ x: 600, y: 100, title: '일반 포스트잇' });
    s36.deleteSticky(legacy36.id);
    check('36-7 레거시 포스트잇 삭제: 포스트잇만 제거 · 메모 원본에 영향 없음', !s36.getState().stickies[legacy36.id] && !!s36.getState().items[n36]);
  } catch (e) {
    check('시나리오 36 예외 없음', false, e && e.stack ? e.stack : e);
  }

  section('37', '[37] r18 홈 오른쪽 레일 너비 조절 · 왼쪽 내비 너비 · 고정폭 레일 벤토 패킹');
  try {
    check('37-1 레일 상수: 기본 300 · 최소 240 · 최대 480 · clampHomeRailWidth 보정',
      HOME_RAIL_DEFAULT === 300 && HOME_RAIL_MIN === 240 && HOME_RAIL_MAX === 480 &&
      clampHomeRailWidth(100) === 240 && clampHomeRailWidth(999) === 480 && clampHomeRailWidth(333) === 333 && clampHomeRailWidth('abc') === 300);
    check('37-2 내비 상수: 기본 232 · 최소 200 · 최대 480 · clampHomeNavWidth 보정',
      HOME_NAV_DEFAULT === 232 && HOME_NAV_MIN === 200 && HOME_NAV_MAX === 480 &&
      clampHomeNavWidth(120) === 200 && clampHomeNavWidth(900) === 480 && clampHomeNavWidth(360) === 360 && clampHomeNavWidth(undefined) === 232);
    var hwRail0 = normalizeHomeWorkspace(null);
    check('37-3 홈 워크스페이스 기본 railWidth 300 · 저장값 보정/유지',
      hwRail0.railWidth === 300 &&
      normalizeHomeWorkspace({ gridVersion: 2, railWidth: 100 }).railWidth === 240 &&
      normalizeHomeWorkspace({ gridVersion: 2, railWidth: 900 }).railWidth === 480 &&
      normalizeHomeWorkspace({ gridVersion: 2, railWidth: 360 }).railWidth === 360);

    var items36 = [
      { key: 'today', col: 0, span: 3, order: 2, measuredH: 180 },
      { key: 'scheduled', col: 3, span: 3, order: 3, measuredH: 220 },
      { key: 'unscheduled', col: 6, span: 3, order: 4, measuredH: 140 },
      { key: 'calendar', col: 9, span: 3, order: 5, measuredH: 300 },
      { key: 'focus', col: 9, span: 3, order: 6, measuredH: 200 },
      { key: 'projects', col: 0, span: 9, order: 7, measuredH: 160 },
    ];
    var fixed36 = [{ key: 'kpi', col: 0, span: 9, h: 112, y: 0 }, { key: 'alert', col: 0, span: 9, h: 46, y: 0 }];
    var p36a = packHomeBento(items36, { cols: 12, width: 1648, gap: 16, fixed: fixed36, railWidth: 300 });
    var a36 = p36a.positions;
    var left36 = 1648 - 16 - 300;
    check('37-4 레일 300px: 캘린더·집중 도구 폭 정확히 300 · 오른쪽 끝 = 캔버스 끝 · 메인 9열 끝 = 진행률 끝',
      a36.calendar.w === 300 && a36.focus.w === 300 && a36.calendar.x === left36 + 16 && (a36.calendar.x + a36.calendar.w) === 1648 &&
      a36.kpi.x === 0 && a36.kpi.w === left36 && (a36.kpi.x + a36.kpi.w) === (a36.unscheduled.x + a36.unscheduled.w) &&
      a36.today.x === 0 && a36.projects.w === left36, JSON.stringify({ cal: [a36.calendar.x, a36.calendar.w], kpi: [a36.kpi.x, a36.kpi.w], left: left36 }));
    check('37-5 레일 300px: 캘린더 아래 집중 도구(간격 16) · 메인 3카드 같은 줄 · 겹침 없음',
      a36.focus.x === a36.calendar.x && a36.focus.y >= a36.calendar.y + a36.calendar.h + 16 &&
      a36.today.y === a36.scheduled.y && a36.scheduled.y === a36.unscheduled.y && a36.projects.y >= a36.today.y + a36.today.h + 16 &&
      Object.keys(a36).every(function (k, i, arr) { return arr.every(function (k2) { if (k === k2) return true; var A = a36[k], B = a36[k2]; return !(A.x < B.x + B.w + 16 && A.x + A.w + 16 > B.x && A.y < B.y + B.h + 16 && A.y + A.h + 16 > B.y); }); }));
    var p36b = packHomeBento(items36, { cols: 12, width: 1648, gap: 16, fixed: fixed36, railWidth: 460 });
    var b36 = p36b.positions;
    check('37-6 레일 460px: 레일 폭 460 · 왼쪽 메인 그리드 즉시 축소(kpi 끝 = 1648-16-460) · 겹침 없음',
      b36.calendar.w === 460 && b36.focus.w === 460 && b36.kpi.w === 1648 - 16 - 460 && b36.today.w < a36.today.w &&
      b36.calendar.x === b36.kpi.w + 16 && (b36.calendar.x + 460) === 1648);
    var p36c = packHomeBento(items36, { cols: 12, width: 1648, gap: 16, fixed: fixed36, railWidth: 240 });
    check('37-7 레일 240px(최소): 캘린더 240 · 메인 확장',
      p36c.positions.calendar.w === 240 && p36c.positions.today.w > a36.today.w && p36c.positions.kpi.w === 1648 - 16 - 240);
    var p36d = packHomeBento(items36, { cols: 12, width: 1648, gap: 16, fixed: fixed36 });
    check('37-8 railWidth 미지정(좁은 화면 비례 배치)은 기존 12열 균등 분배 유지', p36d.positions.calendar.w === Math.round(3 * ((1648 - 16 * 11) / 12) + 2 * 16));

    var s37 = freshEmpty();
    s37.setHomeRailWidth(360);
    check('37-9 setHomeRailWidth(360): 저장 · 240~480 보정', s37.getState().settings.homeWorkspace.railWidth === 360 && s37.setHomeRailWidth(999) === 480 && s37.getState().settings.homeWorkspace.railWidth === 480);
    s37.undo();
    check('37-10 setHomeRailWidth Undo 1단계로 이전 너비 복원', s37.getState().settings.homeWorkspace.railWidth === 360);
    s37.resetHomeLayout();
    check('37-11 resetHomeLayout: 레일 너비도 기본 300으로 초기화', s37.getState().settings.homeWorkspace.railWidth === 300);

    s37.setSetting('homeNavWidth', 300);
    var s37p = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: clone(s37.getState()) });
    s37p.loadState(JSON.parse(JSON.stringify(s37p.getState())));
    check('37-12 homeNavWidth 설정 저장·복원 유지(300)', s37.getState().settings.homeNavWidth === 300 && s37p.getState().settings.homeNavWidth === 300);
  } catch (e) {
    check('시나리오 37 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('38', '[38] r19 라이트 테마 설정 · 제목 없는 메모(본문 첫 줄 = 제목 파생 · 단일 원본 유지)');
  try {
    check('38-1 normalizeTheme: 기본/미지정 dark · light 허용 · 기타 값은 dark', normalizeTheme(undefined) === 'dark' && normalizeTheme('') === 'dark' && normalizeTheme('light') === 'light' && normalizeTheme('dark') === 'dark' && normalizeTheme('blue') === 'dark');
    check('38-2 createEmptyState().settings.theme 기본값 dark', createEmptyState().settings.theme === 'dark');
    var s38 = freshEmpty();
    var t38a = s38.setTheme('light');
    check('38-3 setTheme(light): 반환·저장 · 상태 settings.theme light', t38a === 'light' && s38.getState().settings.theme === 'light');
    var s38b = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: clone(s38.getState()) });
    s38b.loadState(JSON.parse(JSON.stringify(s38.getState())));
    check('38-4 loadState: 저장된 theme light 복원 유지', s38b.getState().settings.theme === 'light');
    var old38 = JSON.parse(JSON.stringify(s38.getState()));
    delete old38.settings.theme;
    var s38c = createStore({ now: nowFn, adapter: createMemoryAdapter(), initial: old38 });
    s38c.loadState(old38);
    check('38-5 theme 없는 이전 저장본 → 기본 dark 로 보정', s38c.getState().settings.theme === 'dark');
    s38.setTheme('nonsense');
    check('38-6 알 수 없는 테마 값 → dark 로 보정', s38.getState().settings.theme === 'dark');

    check('38-7 noteTitleFromMemo: 첫 줄 · 체크리스트 기호 제거 · 빈 본문 폴백',
      noteTitleFromMemo('  첫 줄 제목  \n둘째 줄', '') === '첫 줄 제목' &&
      noteTitleFromMemo('- [ ] 장보기\n- [x] 청소', '') === '장보기' &&
      noteTitleFromMemo('\n  \n- [x] 완료 항목', '') === '완료 항목' &&
      noteTitleFromMemo('', '레거시 제목') === '레거시 제목' &&
      noteTitleFromMemo('', '메모') === '제목 없는 메모' &&
      noteTitleFromMemo('   ', '제목 없음') === '제목 없는 메모');

    var n38 = s38.addItem({ title: '메모', type: 'note', memo: '', category: 'idea' }).id;
    s38.updateItem(n38, { memo: '사과 사기\n우유 사기' }, { label: '메모 편집' });
    check('38-8 본문 입력 → 메모 title 이 첫 줄로 자동 파생(사이드바/홈/검색 제목 일치)', s38.getState().items[n38].title === '사과 사기');
    s38.updateItem(n38, { memo: '- [ ] 장보기\n- [ ] 청소' }, { label: '메모 편집' });
    check('38-9 체크리스트 본문 → title 자동 파생(체크리스트 기호 제거)', s38.getState().items[n38].title === '장보기');
    s38.updateItem(n38, { title: '직접 제목', memo: '- [ ] 장보기' }, { label: '메모 편집' });
    check('38-10 title 을 함께 넘긴 패치는 덮어쓰지 않음', s38.getState().items[n38].title === '직접 제목');

    var n38b = s38.addItem({ title: '메모', type: 'note', memo: '', category: 'idea' }).id;
    s38.placeNoteOnCanvas(n38b, { x: 100, y: 120 });
    var add38 = s38.addStickyItem(n38b, '첫 체크 항목');
    check('38-11 포스트잇 체크리스트 항목 추가 → 원본 메모 memo·title 동기화', add38.ok && s38.getState().items[n38b].memo === '- [ ] 첫 체크 항목' && s38.getState().items[n38b].title === '첫 체크 항목');
    s38.updateStickyItem(n38b, 'ln-0', { done: true });
    check('38-12 체크 완료 후에도 title 은 첫 줄 유지', s38.getState().items[n38b].title === '첫 체크 항목' && s38.getState().items[n38b].memo === '- [x] 첫 체크 항목');
    var view38 = stickyNoteView(s38.getState(), n38b);
    check('38-13 stickyNoteView: fromNote 단일 원본(본문·체크리스트·색은 메모 항목에서 읽음)', view38 && view38.fromNote === true && view38.isChecklist === true && view38.items.length === 1 && view38.items[0].title === '첫 체크 항목' && view38.items[0].done === true && view38.textMemo === '');
    s38.removeStickyItem(n38b, 'ln-0');
    check('38-14 마지막 항목 삭제 → 원본 memo 비고 title 은 빈 값으로 남지 않음(문자열 유지)', s38.getState().items[n38b].memo === '' && typeof s38.getState().items[n38b].title === 'string' && s38.getState().items[n38b].title.length > 0);
    var s38d = freshEmpty();
    var n38d = s38d.addItem({ title: '레거시 제목', type: 'note', memo: '', category: 'idea' }).id;
    s38d.placeNoteOnCanvas(n38d, { x: 40, y: 40 });
    s38d.addStickyItem(n38d, '항목 하나');
    check('38-15 빈 본문 + 레거시 제목이 있으면 항목 추가 시 title 은 첫 항목으로 파생', s38d.getState().items[n38d].title === '항목 하나');
  } catch (e) {
    check('시나리오 38 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('39', '[39] r22 완료 비우기(archiveCompletedTasks) · 자연어 임의 텍스트 → 홈 미정 누락 수정');
  try {
    // 39-1~3: 프로젝트 선택 상태에서도 알 수 없는 자연어는 프로젝트에 붙지 않고 일반 '미정' 할 일로 저장
    var s39 = freshEmpty();
    var P39 = s39.addItem({ title: '프로젝트 알파', category: 'project' });
    var P39c = s39.addSubtask(P39.id, '기존 하위');
    s39.setSetting('pcActiveProject', P39.id);
    var res39 = applyParsedInput(s39, 'ㅁㄴㅇㄹ', NOW);
    var add39 = (res39.actions || []).filter(function (a) { return a.type === 'add' && a.ok; })[0];
    var item39 = add39 ? s39.getState().items[add39.itemId] : null;
    check('39-1 프로젝트 선택 중 알 수 없는 자연어 → task · 날짜 없음 · 프로젝트에 붙지 않음', !!item39 && item39.type === 'task' && !item39.dueAt && !item39.scheduledAt && !s39.getState().edges.some(function (e) { return e.type === 'parent_child' && e.to === item39.id; }), item39 ? JSON.stringify({ type: item39.type, due: item39.dueAt, edges: s39.getState().edges.length }) : 'no item');
    var model39 = buildUnifiedLeftModel(s39.getState(), '2026-12-24');
    check('39-2 알 수 없는 자연어 항목이 홈 미정(undated) 목록에 즉시 포함', !!item39 && model39.undated.some(function (i) { return i.id === item39.id; }) && !model39.projects.some(function (p) { return p.children.some(function (c) { return c.item.id === item39.id; }); }));
    check('39-3 캔버스 노드도 함께 생성(캔버스 위젯·홈 미정 양쪽 표시 기반)', !!item39 && Object.values(s39.getState().canvas.nodes).some(function (n) { return n.itemId === item39.id; }));
    // 39-4: 프로젝트 이름을 명시한 자연어는 기존처럼 프로젝트 하위로 연결
    var ni39 = s39.addItem({ title: '프로젝트 알파 보고서', type: 'task' }, { source: 'nlp' });
    check('39-4 프로젝트 이름을 제목에 명시하면 기존처럼 해당 프로젝트 하위로 연결', !!ni39 && s39.getState().edges.some(function (e) { return e.type === 'parent_child' && e.from === P39.id && e.to === ni39.id; }));

    // 39-5~: archiveCompletedTasks — r25: 완료 할 일 + 완료 프로젝트 + 빈 메모/빈 포스트잇을 보관·정리, 진행 중 프로젝트·작성된 메모 유지, Undo 1단계
    var s39c = freshEmpty();
    var proj = s39c.addItem({ title: '프로젝트 베타', category: 'project' });
    var doneChild = s39c.addSubtask(proj.id, '완료된 하위').item;
    var todoChild = s39c.addSubtask(proj.id, '남은 하위').item;
    var doneIndep = s39c.addItem({ title: '완료된 독립 작업', category: 'life', dueAt: '2026-12-25' });
    var todoIndep = s39c.addItem({ title: '미완료 독립 작업', category: 'life' });
    var doneParent = s39c.addItem({ title: '완료 부모', category: 'life' });
    var parentChild = s39c.addSubtask(doneParent.id, '살아있는 자식').item;
    var noteItem = s39c.addItem({ title: '메모 항목', type: 'note', category: 'idea' });
    var doneProj = s39c.addItem({ title: '완료 프로젝트', category: 'project' });
    var doneProjChild = s39c.addSubtask(doneProj.id, '프로젝트 작업').item;
    s39c.toggleDone(doneChild.id);
    s39c.toggleDone(doneIndep.id);
    s39c.toggleDone(doneParent.id);
    s39c.toggleDone(doneProj.id);
    s39c.toggleDone(parentChild.id); // 부모는 done, 자식은 todo 상태로 남김
    s39c.updateItem(noteItem.id, { status: 'done' });
    // 완료 상태가 아닌 항목을 하나 더: 프로젝트 내 완료 하위도 정리 대상
    var before39 = s39c.getState();
    var doneIds = Object.values(before39.items).filter(function (i) { return i.type === 'task' && i.status === 'done' && i.category !== 'project'; }).map(function (i) { return i.id; });
    var doneProjectIds39 = Object.values(before39.items).filter(function (i) { return i.type === 'task' && i.status === 'done' && i.category === 'project'; }).map(function (i) { return i.id; });
    check('39-4b 준비: 완료 프로젝트(doneProj) 1개·완료 일반 작업 ' + doneIds.length + '개', doneProjectIds39.length === 1 && doneProjectIds39[0] === doneProj.id && doneIds.length >= 3);
    var histBefore39 = s39c.historyLabels().past.length;
    var r39 = s39c.archiveCompletedTasks({ label: '완료 항목 비우기' });
    var st39 = s39c.getState();
    check('39-5 archiveCompletedTasks: 완료 일반 작업 + 완료 프로젝트 개수만큼 보관(count) · Undo 1단계 추가', r39.changed === true && r39.count === doneIds.length + doneProjectIds39.length && s39c.historyLabels().past.length === histBefore39 + 1 && s39c.historyLabels().past[s39c.historyLabels().past.length - 1] === '완료 항목 비우기', JSON.stringify({ count: r39.count, doneIds: doneIds.length, projects: doneProjectIds39.length, hist: s39c.historyLabels().past.slice(-2) }));
    check('39-6 체크된 작업·완료 프로젝트는 모두 archived — 진행 중 프로젝트·작성된 메모·미완료는 그대로', doneIds.every(function (id) { return st39.items[id].status === 'archived' && !!st39.items[id].archivedAt; }) && st39.items[doneProj.id].status === 'archived' && !!st39.items[doneProj.id].archivedAt && st39.items[proj.id].status !== 'archived' && st39.items[todoChild.id].status === 'todo' && st39.items[todoIndep.id].status === 'todo' && st39.items[noteItem.id].status === 'done');
    var model39c = buildUnifiedLeftModel(st39, '2026-12-24');
    check('39-7 보관된 완료 작업·완료 프로젝트는 홈 목록(미정·예정·프로젝트)에서 사라짐 · 진행 중 프로젝트는 유지', !model39c.undated.some(function (i) { return i.id === doneIndep.id; }) && !model39c.upcoming.some(function (i) { return i.id === doneIndep.id; }) && model39c.projects.some(function (p) { return p.item.id === proj.id; }) && !model39c.projects.some(function (p) { return p.item.id === doneProj.id; }) && model39c.undated.some(function (i) { return i.id === todoIndep.id; }));
    check('39-8 보관된 완료 상위 아래 살아있는 자식은 parent_child 연결이 끊겨 고립되지 않음', !st39.edges.some(function (e) { return e.type === 'parent_child' && e.from === doneParent.id && e.to === parentChild.id; }));
    var undone39 = s39c.undo();
    var st39u = s39c.getState();
    check('39-9 Undo 1단계로 완료 작업 상태·연결 전부 복원', undone39 === true && doneIds.every(function (id) { return st39u.items[id].status === 'done'; }) && st39u.edges.some(function (e) { return e.type === 'parent_child' && e.from === doneParent.id && e.to === parentChild.id; }));
    s39c.redo();
    check('39-10 Redo 로 다시 보관 상태', doneIds.every(function (id) { return s39c.getState().items[id].status === 'archived'; }));
    var empty39 = freshEmpty();
    var h39 = empty39.historyLabels().past.length;
    var r39e = empty39.archiveCompletedTasks();
    check('39-11 완료 항목이 없으면 변경·Undo 기록 없음', r39e.count === 0 && r39e.changed === false && empty39.historyLabels().past.length === h39);
  } catch (e) {
    check('시나리오 39 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('40', '[40] r25 완료 비우기 — 완료 프로젝트·빈 메모·빈 포스트잇 동시 정리 + 단일 Undo 복구');
  try {
    // 제뉴님 화면과 같은 조건: 완료 프로젝트 Ewrr(하위 완료 1/1) + 진행 중 프로젝트 PPLAN + 빈 메모 + 내용 있는 메모 + 완료 할 일 + 미완료 할 일 + 빈 포스트잇
    var s40 = freshEmpty();
    var ewrr = s40.addItem({ title: 'Ewrr', category: 'project' }).id;
    s40.placeOnCanvas(ewrr, 100, 100);
    var ewrrChild = s40.addSubtask(ewrr, '완료 하위').item.id;
    s40.placeOnCanvas(ewrrChild, 460, 100);
    var pplan = s40.addItem({ title: 'PPLAN', category: 'project' }).id;
    var pplanChild = s40.addSubtask(pplan, '진행 중 하위').item.id;
    var doneTask = s40.addItem({ title: '완료 할 일', category: 'life' }).id;
    var todoTask = s40.addItem({ title: '미완료 할 일', category: 'life' }).id;
    var emptyNote = s40.addItem({ title: '제목 없는 메모', memo: '', type: 'note', category: 'idea' }).id;
    var emptyNote2 = s40.addItem({ title: '빈 메모', memo: '여기에 바로 적어보세요', type: 'note', category: 'idea' }).id;
    var emptyNote3 = s40.addItem({ title: '새 메모', memo: '', type: 'note', category: 'idea' }).id;
    var blankCheck = s40.addItem({ title: '체크리스트', memo: '- [ ] ', type: 'note', category: 'idea' }).id;
    var realNote = s40.addItem({ title: '남길 메모', memo: '실제 내용이 있어요', type: 'note', category: 'idea' }).id;
    var realTitleNote = s40.addItem({ title: '회의 메모', memo: '', type: 'note', category: 'idea' }).id;
    s40.placeNoteOnCanvas(emptyNote, { x: 700, y: 100 });
    s40.placeNoteOnCanvas(realNote, { x: 700, y: 320 });
    s40.toggleDone(ewrrChild);
    s40.toggleDone(doneTask);
    check('40-0a 준비: Ewrr 는 toggleDone 으로 100% 완료(done) 상태', s40.getState().items[ewrr].status === 'done' && getProjectProgress(s40.getState(), ewrr).done === 1 && getProjectProgress(s40.getState(), ewrr).total === 1);
    check('40-0b 준비: 진행 중 PPLAN 은 todo · 완료 할 일 done · 미완료 할 일 todo', s40.getState().items[pplan].status === 'todo' && s40.getState().items[doneTask].status === 'done' && s40.getState().items[todoTask].status === 'todo');
    check('40-0c 준비: 빈 메모 판별 — 제목 없는 메모/빈 메모/새 메모/빈 체크리스트는 빈 메모, 내용·제목 있는 메모는 아님', isEmptyNoteItem(s40.getState().items[emptyNote]) && isEmptyNoteItem(s40.getState().items[emptyNote2]) && isEmptyNoteItem(s40.getState().items[emptyNote3]) && isEmptyNoteItem(s40.getState().items[blankCheck]) && !isEmptyNoteItem(s40.getState().items[realNote]) && !isEmptyNoteItem(s40.getState().items[realTitleNote]));
    // 내용 있는 레거시 포스트잇·빈 레거시 포스트잇(제목/텍스트 없음)
    var legacyEmpty = s40.addSticky({ title: '', items: [{ title: '', done: false }], x: 800, y: 500 }).id;
    var legacyReal = s40.addSticky({ title: '참고 포스트잇', items: [{ title: '', done: false }], x: 900, y: 600 }).id;
    var legacyTextNote = s40.addSticky({ title: '', x: 950, y: 700 }).id;
    s40.getState().stickies[legacyTextNote].text = '실제 메모 내용';
    var historyBefore40 = s40.historyLabels().past.length;
    var res40 = s40.archiveCompletedTasks({ label: '완료 항목 비우기' });
    var st40 = s40.getState();
    check('40-1 완료 프로젝트 Ewrr·완료 하위·완료 할 일·빈 메모 4개·빈 포스트잇 1개가 한 번에 정리(count 8) · Undo 1단계', res40.changed === true && res40.count === 8 && s40.historyLabels().past.length === historyBefore40 + 1, JSON.stringify({ count: res40.count, hist: s40.historyLabels().past.length - historyBefore40 }));
    check('40-2 완료 프로젝트(Ewrr)와 완료 하위·완료 할 일은 archived (archivedAt 기록)', st40.items[ewrr].status === 'archived' && !!st40.items[ewrr].archivedAt && st40.items[ewrrChild].status === 'archived' && st40.items[doneTask].status === 'archived');
    check('40-3 진행 중 프로젝트 PPLAN·그 하위·미완료 할 일은 todo 로 유지', st40.items[pplan].status === 'todo' && st40.items[pplanChild].status === 'todo' && st40.items[todoTask].status === 'todo');
    check('40-4 빈 메모 4개와 빈 포스트잇은 항목·배치 모두 제거 — 내용 있는 메모(제목만 있는 메모 포함)·포스트잇은 유지', !st40.items[emptyNote] && !st40.items[emptyNote2] && !st40.items[emptyNote3] && !st40.items[blankCheck] && !st40.stickies[emptyNote] && !st40.stickies[legacyEmpty] && !!st40.items[realNote] && !!st40.items[realTitleNote] && !!st40.stickies[realNote] && !!st40.stickies[legacyReal] && !!st40.stickies[legacyTextNote]);
    var model40 = buildUnifiedLeftModel(st40, '2026-12-24');
    check('40-5 홈 목록: 완료 프로젝트 Ewrr·완료 할 일·빈 메모는 사라지고 PPLAN·미완료 할 일·내용 있는 메모만 남음', !model40.projects.some(function (p) { return p.item.id === ewrr; }) && model40.projects.some(function (p) { return p.item.id === pplan; }) && !model40.undated.some(function (i) { return i.id === doneTask; }) && model40.undated.some(function (i) { return i.id === todoTask; }) && !model40.undated.some(function (n) { return n.id === emptyNote || n.id === emptyNote2 || n.id === emptyNote3 || n.id === blankCheck; }) && model40.undated.some(function (n) { return n.id === realNote; }) && model40.undated.some(function (n) { return n.id === realTitleNote; }));
    s40.undo();
    var st40u = s40.getState();
    check('40-6 Ctrl+Z(Ctrl+Z 한 번 = undo 1회)로 완료 프로젝트·할 일·빈 메모·빈 포스트잇 전부 원래대로 복구', st40u.items[ewrr].status === 'done' && st40u.items[ewrrChild].status === 'done' && st40u.items[doneTask].status === 'done' && st40u.items[emptyNote].title === '제목 없는 메모' && st40u.stickies[emptyNote] && st40u.items[emptyNote2] && st40u.items[emptyNote3] && st40u.items[blankCheck] && st40u.stickies[legacyEmpty] && !st40u.items[ewrr].archivedAt);

    // 완료 프로젝트에 미완료 하위가 남아 있으면: 프로젝트는 archived 유지, 하위는 연결만 끊고 독립
    var s40b = freshEmpty();
    var weirdProj = s40b.addItem({ title: '수동 완료 프로젝트', category: 'project' }).id;
    var remainChild = s40b.addSubtask(weirdProj, '아직 남은 하위').item.id;
    s40b.updateItem(weirdProj, { status: 'done' });
    var res40b = s40b.archiveCompletedTasks();
    var st40b = s40b.getState();
    check('40-7 완료 프로젝트에 남은 미완료 하위 → parent_child 연결 해제(고립 방지), 프로젝트는 archived 로 유지(todo 로 되살아나지 않음)', res40b.count === 1 && st40b.items[weirdProj].status === 'archived' && st40b.items[remainChild].status === 'todo' && !st40b.edges.some(function (e) { return e.type === 'parent_child' && e.from === weirdProj && e.to === remainChild; }));
    s40b.undo();
    check('40-8 위 경우도 Undo 1단계로 프로젝트 done·연결 복원', s40b.getState().items[weirdProj].status === 'done' && s40b.getState().edges.some(function (e) { return e.type === 'parent_child' && e.from === weirdProj && e.to === remainChild; }));

    // 빈 메모·완료 항목이 없으면 히스토리·변경 없음 (내용 있는 메모만 있는 상태)
    var s40c = freshEmpty();
    s40c.addItem({ title: '내용 있는 메모', memo: '내용', type: 'note', category: 'idea' });
    var h40c = s40c.historyLabels().past.length;
    var res40c = s40c.archiveCompletedTasks();
    check('40-9 내용 있는 메모만 있으면 완료 비우기는 변경·Undo 기록 없음', res40c.count === 0 && res40c.changed === false && s40c.historyLabels().past.length === h40c && Object.keys(s40c.getState().items).length === 1);
  } catch (e) {
    check('시나리오 40 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('41', '[41] r29 동기화 최초 연결 안전 병합 — id 기준 합집합·수정 시각 우선·삭제 비부활·최초 1회');
  try {
    var mk = function (id, title, updatedAt) { return { id: id, title: title, type: 'task', status: 'todo', updatedAt: updatedAt || '2026-12-29T10:00:00.000Z' }; };
    var loc41 = { items: { a1: mk('a1', '연말정산 체크'), a2: mk('a2', '오늘 남은 작업') }, stickies: { s1: { id: 's1', updatedAt: '2026-12-29T09:00:00.000Z' } }, edges: [{ id: 'e1', from: 'a1', to: 'a2', type: 'related' }], questions: [], rawCaptures: [], canvas: { nodes: { n1: { id: 'n1', itemId: 'a1' } }, groups: [] }, settings: {}, meta: { updatedAt: '2026-12-29T10:00:00.000Z', editSeq: 3 } };
    var rem41 = { items: { b1: mk('b1', '온누리 컨펌'), b2: mk('b2', '키보드 주문') }, stickies: { s2: { id: 's2', updatedAt: '2026-12-29T09:30:00.000Z' } }, edges: [{ id: 'e2', from: 'b1', to: 'b2', type: 'related' }], questions: [{ id: 'q1' }], rawCaptures: [], canvas: { nodes: { n2: { id: 'n2', itemId: 'b1' } }, groups: [] }, settings: { theme: 'dark' }, meta: { updatedAt: '2026-12-29T09:30:00.000Z', editSeq: 1 } };
    var m41 = mergeSyncStates(loc41, rem41);
    var ids41 = Object.keys(m41.state.items).sort().join(',');
    check('41-1 최초 연결 병합: 로컬(a1,a2) + 원격(b1,b2) 항목 합집합 = 4개', ids41 === 'a1,a2,b1,b2' && m41.changed === true && m41.stats.addedLocal >= 2 && m41.stats.addedRemote >= 2, ids41 + ' ' + JSON.stringify(m41.stats));
    check('41-2 포스트잇·연결·알림·캔버스 노드도 합집합으로 유지', Object.keys(m41.state.stickies).length === 2 && m41.state.edges.length === 2 && m41.state.questions.length === 1 && Object.keys(m41.state.canvas.nodes).length === 2);
    var loc41b = { items: { a1: mk('a1', '로컬이 더 최신', '2026-12-29T12:00:00.000Z') }, stickies: {}, edges: [], questions: [], rawCaptures: [], canvas: { nodes: {}, groups: [] }, settings: {}, meta: {} };
    var rem41b = { items: { a1: mk('a1', '원격이 오래됨', '2026-12-29T08:00:00.000Z') }, stickies: {}, edges: [], questions: [], rawCaptures: [], canvas: { nodes: {}, groups: [] }, settings: {}, meta: {} };
    eq('41-3 같은 id 충돌 → 수정 시각이 더 최신인 로컬 항목 유지', mergeSyncStates(loc41b, rem41b).state.items.a1.title, '로컬이 더 최신');
    eq('41-4 같은 id 충돌 → 원격이 더 최신이면 원격 항목 유지', mergeSyncStates(rem41b, loc41b).state.items.a1.title, '로컬이 더 최신');
    var sub41 = mergeSyncStates({ items: { a1: mk('a1', 'x') }, stickies: {}, edges: [], questions: [], rawCaptures: [], canvas: { nodes: {}, groups: [] }, settings: {}, meta: {} }, { items: { a1: mk('a1', 'x') }, stickies: {}, edges: [], questions: [], rawCaptures: [], canvas: { nodes: {}, groups: [] }, settings: {}, meta: {} });
    check('41-5 양쪽이 같은 항목만 있으면 changed=false (불필요한 업로드 없음)', sub41.changed === false && Object.keys(sub41.state.items).length === 1);

    var remote41 = { clientId: 'PC', rev: 1798160000000, updatedAt: '2026-12-29T10:00:00.000Z', state: rem41 };
    var planMerge41 = planInitialJoin({ firstJoin: true, localState: loc41, localUpdatedAtMs: 0, remote: remote41 });
    check('41-6 최초 연결(firstJoin=true) + 로컬 항목 있음 → merge (원격 rev 가 더 커도 덮어쓰지 않음)', planMerge41.action === 'merge' && Object.keys(planMerge41.merged.state.items).length === 4 && planMerge41.merged.changed === true);
    var planAgain41 = planInitialJoin({ firstJoin: false, localState: loc41, localUpdatedAtMs: 0, remote: remote41 });
    check('41-7 이미 연결했던 기기(firstJoin=false)는 기존 rev 비교 → 원격 적용(apply) · 병합 안 함', planAgain41.action === 'apply');
    var planPush41 = planInitialJoin({ firstJoin: false, localState: loc41, localUpdatedAtMs: 1798160005000, remote: remote41 });
    check('41-8 firstJoin=false + 로컬이 더 최근 → 기존처럼 push', planPush41.action === 'push');
    var planEmpty41 = planInitialJoin({ firstJoin: true, localState: loc41, localUpdatedAtMs: 0, remote: null });
    check('41-9 원격 문서 없음 → 내 상태 업로드(push)', planEmpty41.action === 'push');
    eq('41-10 연결 플래그 키 형식(코드별)', syncJoinKey('AbCd2345xy'), 'pplan-sync-joined:AbCd2345xy');

    // 실제 스토어 상태로: PC(로컬) · 모바일(원격) 각각 다른 항목 → 병합 → 한쪽 삭제 후 재연결 시 삭제가 되살아나지 않음
    var s41a = freshEmpty();
    var a1 = s41a.addItem({ title: '연말정산 체크' }).id;
    var s41b = freshEmpty();
    var b1 = s41b.addItem({ title: '온누리 컨펌' }).id;
    var b2 = s41b.addItem({ title: '키보드 주문' }).id;
    var payload41a = buildSyncPayload(s41a.getState(), { clientId: 'PC', rev: 1798160000000 });
    var merged41 = mergeSyncStates(s41b.getState(), payload41a.state);
    check('41-11 실제 스토어: 모바일(온누리 컨펌·키보드 주문) + PC(연말정산 체크) 병합 → 3개 모두 생존', Object.keys(merged41.state.items).length === 3 && !!merged41.state.items[a1] && !!merged41.state.items[b1] && !!merged41.state.items[b2]);
    var s41c = freshEmpty();
    s41c.applyRemoteState(merged41.state, { rev: 1798160000001 });
    s41c.deleteItem(a1, { label: '삭제' });
    var payload41c = buildSyncPayload(s41c.getState(), { clientId: 'PC', rev: 1798160005000 });
    var planAfterDel41 = planInitialJoin({ firstJoin: false, localState: merged41.state, localUpdatedAtMs: Date.parse('2026-12-01T00:00:00.000Z'), remote: { clientId: 'PC', rev: payload41c.rev, state: payload41c.state } });
    check('41-12 병합 후 명시적 삭제가 있는 원격 → 다시 병합하지 않고 원격 적용(apply) → 삭제 유지(부활 없음)', planAfterDel41.action === 'apply' && !payload41c.state.items[a1]);
  } catch (e) {
    check('시나리오 41 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('42', '[42] r32 독립 노드 자유 이동/변환·캔버스 카드 목록 공존·프로젝트 순서·동기화 기본 시드 보호');
  try {
    // 42-1: 캔버스로 꺼낸(canvasCard) 일반 작업도 오늘·예정·미정 목록에 그대로 남는다
    var s42 = freshEmpty();
    var t42 = s42.addItem({ title: '공존 작업', type: 'task', category: 'life', dueAt: '2026-12-30' });
    s42.placeOnCanvas(t42.id, 300, 120, { canvasCard: true });
    var m42 = buildUnifiedLeftModel(s42.getState(), '2026-12-30');
    check('42-1 캔버스로 꺼낸 일반 작업(canvasCard)도 오늘 목록에 그대로 공존(같은 itemId)', s42.getState().canvas.nodes[Object.keys(s42.getState().canvas.nodes).find(function (k) { return s42.getState().canvas.nodes[k].itemId === t42.id; })].canvasCard === true && m42.today.some(function (i) { return i.id === t42.id; }));
    // 42-2: 독립 노드 이동 → manual:true · Undo 직전 위치 복원
    var n42 = Object.keys(s42.getState().canvas.nodes).find(function (k) { return s42.getState().canvas.nodes[k].itemId === t42.id; });
    s42.moveNodes([{ nodeId: n42, x: 420, y: 60 }], { checkpoint: true, label: '노드 이동' });
    check('42-2 독립 노드 이동 → 원하는 좌표 저장 · manual:true', s42.getState().canvas.nodes[n42].x === 420 && s42.getState().canvas.nodes[n42].y === 60 && s42.getState().canvas.nodes[n42].manual === true);
    check('42-2b reflowIndependentAreas 는 수동(manual) 독립 노드를 끌고 가지 않는다', s42.reflowIndependentAreas({ today: '2026-12-30' }).moved === 0 && s42.getState().canvas.nodes[n42].x === 420);
    s42.undo();
    check('42-2c 이동 Undo → 직전 위치 복원', s42.getState().canvas.nodes[n42].x === 300 && s42.getState().canvas.nodes[n42].y === 120);
    s42.undo(); // placeOnCanvas 되돌리기
    // 42-3: 프로젝트로 변환 · 일반 작업으로 변환 · 포스트잇 변환 + Undo
    var s43 = freshEmpty();
    var t43 = s43.addItem({ title: '변환 테스트', type: 'task', category: 'life', dueAt: '2026-12-30' });
    var n43 = s43.placeOnCanvas(t43.id, 320, 140, { canvasCard: true });
    var rp43 = s43.convertNodeToProject(n43.id);
    check('42-3 노드 → 프로젝트 변환: category=project · 같은 itemId · canvasCard 정리 · isProjectItem 참', rp43.ok === true && s43.getState().items[t43.id].category === 'project' && isProjectItem(s43.getState().items[t43.id]) && !s43.getState().canvas.nodes[n43.id].canvasCard);
    s43.undo();
    check('42-3b 프로젝트 변환 Undo → 일반 작업(canvasCard) 복원', s43.getState().items[t43.id].category === 'life' && s43.getState().canvas.nodes[n43.id].canvasCard === true);
    var rp43b = s43.convertNodeToProject(n43.id);
    var rp43c = s43.convertProjectToTask(n43.id);
    check('42-4 프로젝트 → 일반 작업 변환(하위 없음): category=life · canvasCard 노드로 유지', rp43b.ok === true && rp43c.ok === true && s43.getState().items[t43.id].category === 'life' && s43.getState().canvas.nodes[n43.id].canvasCard === true);
    s43.undo();
    var sub43 = s43.addSubtask(t43.id, '하위 하나');
    var rp43d = s43.convertProjectToTask(n43.id);
    check('42-5 하위 작업이 있는 프로젝트는 일반 작업으로 변환 거부(안내)', rp43d.ok === false && String(rp43d.reason || '').indexOf('하위 작업') >= 0 && s43.getState().items[t43.id].category === 'project');
    s43.undo(); // 하위 추가 되돌리기
    var st43 = s43.convertNodeToSticky(n43.id);
    var stk43 = st43.ok ? s43.getState().stickies[st43.noteId] : null;
    check('42-6 노드 → 포스트잇 변환: 그 자리(320,140)에 연한 라임 포스트잇 · 제목/메모 담김 · 작업·노드 정리', st43.ok === true && !!stk43 && stk43.x === 320 && stk43.y === 140 && stk43.color === 'lime' && stk43.fromNote === true && !s43.getState().items[t43.id] && !s43.getState().canvas.nodes[n43.id] && String(s43.getState().items[st43.noteId].memo || '').indexOf('변환 테스트') >= 0);
    s43.undo();
    check('42-6b 포스트잇 변환 Undo 1회 → 작업·노드·위치 복원', s43.getState().items[t43.id].type === 'task' && s43.getState().canvas.nodes[n43.id].x === 320 && !s43.getState().stickies[st43.noteId]);
    // 42-7: 프로젝트 순서(leftOrder) 저장 · Undo
    var s44 = freshEmpty();
    var pa44 = s44.addItem({ title: '프로젝트 가', type: 'task', category: 'project' });
    var pb44 = s44.addItem({ title: '프로젝트 나', type: 'task', category: 'project' });
    s44.reorderProjects([pb44.id, pa44.id], { label: '프로젝트 순서 변경' });
    var lo44 = s44.getState().settings.leftOrder || [];
    check('42-7 홈 프로젝트 순서 변경 → settings.leftOrder 저장', lo44[0] === pb44.id && lo44[1] === pa44.id);
    s44.undo();
    var lo44u = s44.getState().settings.leftOrder || [];
    check('42-7b 프로젝트 순서 Undo 1회 → 원래 순서 복원', lo44u[0] !== pb44.id);
    // 42-8: 동기화 최초 연결에서 미수정 기본 시드(demo)는 원격에 합치지 않고 원격 채택
    var demo42 = { items: { a: { id: 'a', title: '치과 예약', source: 'demo', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }, b: { id: 'b', title: '운동 30분', source: 'demo', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' } }, stickies: {}, edges: [], questions: [], rawCaptures: [], canvas: { nodes: {}, groups: [] }, settings: {}, meta: { updatedAt: '2026-12-30T00:00:00.000Z' } };
    var remote42 = { rev: 100, state: { items: { u: { id: 'u', title: '사용자 작업', source: 'manual', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z' } }, stickies: {}, edges: [], questions: [], rawCaptures: [], canvas: { nodes: {}, groups: [] }, settings: {}, meta: { updatedAt: '2026-12-20T00:00:00.000Z' } } };
    var p42a = planInitialJoin({ firstJoin: true, localState: demo42, localUpdatedAtMs: Date.parse('2026-12-30T00:00:00.000Z'), remote: remote42 });
    check('42-8 새 기기 기본 시드(치과 예약·운동 30분)가 원격 방에 붙어도 demo 를 합치지 않고 원격 채택(apply)', p42a.action === 'apply' && p42a.reason === 'local-default-seed' && !p42a.merged);
    var edited42 = JSON.parse(JSON.stringify(demo42)); edited42.items.b.updatedAt = '2026-12-29T00:00:00.000Z';
    var p42b = planInitialJoin({ firstJoin: true, localState: edited42, localUpdatedAtMs: Date.parse('2026-12-29T00:00:00.000Z'), remote: remote42 });
    check('42-8b 사용자가 수정한 로컬이 있으면 기존처럼 최초 연결 병합(merge)', p42b.action === 'merge' && !!p42b.merged.state.items.u);
  } catch (e) {
    check('시나리오 42 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('43', '[43] r33 제자리 내부 정렬(루트 고정·하위 트리만) · 핀치 줌 하한 10%');
  try {
    var s43b = freshEmpty();
    var p43 = s43b.addItem({ title: 'P.Plan(피플랜)', type: 'task', category: 'project' }).id;
    var a43 = s43b.addSubtask(p43, '자연어', {}).item.id;
    var b43 = s43b.addSubtask(p43, '디자인', {}).item.id;
    var c43 = s43b.addSubtask(p43, '모바일 ui', {}).item.id;
    var d43 = s43b.addSubtask(a43, '자연어 인식', {}).item.id; // 손자(체크리스트로는 안 올리고 노드로)
    var nP = s43b.placeOnCanvas(p43, 700, 480);
    var nA = s43b.placeOnCanvas(a43, 1050, 100);
    var nB = s43b.placeOnCanvas(b43, 1000, 560);
    var nC = s43b.placeOnCanvas(c43, 1250, 300);
    var nD = s43b.placeOnCanvas(d43, 1300, 120);
    var sizes43 = {};
    sizes43[nP.id] = { w: 340, h: 124 }; sizes43[nA.id] = { w: 240, h: 206 }; sizes43[nB.id] = { w: 240, h: 206 };
    sizes43[nC.id] = { w: 240, h: 88 }; sizes43[nD.id] = { w: 240, h: 90 };
    var res43 = computeInPlaceLayout(s43b.getState(), { sizes: sizes43 });
    var mA = res43.moved[nA.id], mB = res43.moved[nB.id], mC = res43.moved[nC.id], mD = res43.moved[nD.id];
    check('43-1 제자리 내부 정렬: 루트는 moved 에 없음(좌표 불변)', !res43.moved[nP.id] && !!mA && !!mB && !!mC && !!mD, JSON.stringify(res43.moved));
    check('43-2 하위 3개가 루트 오른쪽 같은 열(x 동일 · 루트 오른쪽+gapX)에 정렬', mA.x === mB.x && mB.x === mC.x && mA.x === 700 + 340 + 72, JSON.stringify([mA, mB, mC]));
    var ys43 = [mA.y, mB.y, mC.y].sort(function (x, y) { return x - y; });
    check('43-3 형제 세로 간격 ≥ gapY(28) — 겹침 0', ys43[1] - (ys43[0] + 206) >= 28 && ys43[2] - (ys43[1] + 206) >= 28, JSON.stringify(ys43));
    check('43-4 손자(자연어 인식)는 오른쪽 다음 열 + 부모 세로 중앙', mD.x > mA.x + 240 && Math.abs((mD.y + 45) - (mA.y + 103)) <= 2, JSON.stringify(mD) + ' A=' + JSON.stringify(mA));
    check('43-5 하위들은 루트(700,480)와 겹치지 않음', mA.x >= 700 + 340 && mC.x >= 700 + 340, JSON.stringify([mA, mC]));
    // store.alignSubtreesInPlace: manual:false · changed · Undo 복원
    var st43r = s43b.alignSubtreesInPlace({ sizes: sizes43 });
    check('43-6 store.alignSubtreesInPlace: changed 4 · 하위 manual:false · 루트 좌표 불변', st43r.changed === 4 && s43b.getState().canvas.nodes[nA.id].manual === false && s43b.getState().canvas.nodes[nB.id].manual === false && s43b.getState().canvas.nodes[nP.id].x === 700 && s43b.getState().canvas.nodes[nP.id].y === 480, JSON.stringify({ changed: st43r.changed, manual: s43b.getState().canvas.nodes[nA.id].manual }));
    s43b.undo();
    check('43-7 Undo 1회 → 흩어진 원래 좌표로 복원', s43b.getState().canvas.nodes[nA.id].x === 1050 && s43b.getState().canvas.nodes[nB.id].y === 560 && s43b.getState().canvas.nodes[nC.id].x === 1250 && s43b.getState().canvas.nodes[nD.id].x === 1300);
    // 잠긴 하위는 움직이지 않음
    s43b.setNodeLocked(nC.id, true);
    var res43b = s43b.alignSubtreesInPlace({ sizes: sizes43 });
    check('43-8 잠긴 하위 노드는 이동하지 않음(제자리 · 다른 하위는 정렬)', s43b.getState().canvas.nodes[nC.id].x === 1250 && s43b.getState().canvas.nodes[nC.id].y === 300 && !res43b.moved[nC.id] && !!res43b.moved[nA.id]);
    // 핀치 줌 하한 10%
    var pv43 = computePinchView({ zoom: 0.5, panX: 0, panY: 0 }, { x: 100, y: 100 }, 400, { x: 100, y: 100 }, 20, { left: 0, top: 0 });
    var pv43b = computePinchView({ zoom: 2.0, panX: 0, panY: 0 }, { x: 100, y: 100 }, 400, { x: 100, y: 100 }, 20, { left: 0, top: 0 }, { zoomMin: 0.10, zoomMax: 2.0 });
    var pv43c = computePinchView({ zoom: 1, panX: 0, panY: 0 }, { x: 100, y: 100 }, 200, { x: 100, y: 100 }, 400, { left: 0, top: 0 });
    check('43-9 핀치 줌 하한 10% (기본 zoomMin = 0.10) · 상한 2.0 유지', Math.abs(pv43.zoom - 0.10) < 1e-9 && Math.abs(pv43b.zoom - 0.10) < 1e-9 && pv43c.zoom === 2, JSON.stringify([pv43.zoom, pv43b.zoom, pv43c.zoom]));
  } catch (e) {
    check('시나리오 43 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ====================================================================== */
  section('44', '[44] r37 내부 정렬 v2 — 포스트잇 전용 열 · 클러스터 바운딩 박스 겹침 0 · 클러스터 최소 이동');
  try {
    var s44 = freshEmpty();
    var p44a = s44.addItem({ title: 'Ewrr', type: 'task', category: 'project' }).id;
    var p44b = s44.addItem({ title: '연말정산 체크', type: 'task', category: 'project' }).id;
    var k44a = s44.addSubtask(p44b, '월세 세액 공제', {}).item.id;
    var k44b = s44.addSubtask(p44b, '병원 보험금', {}).item.id;
    var n44a = s44.placeOnCanvas(p44a, 100, 100);
    var n44b = s44.placeOnCanvas(p44b, 140, 260);
    var n44k1 = s44.placeOnCanvas(k44a, 800, 40);
    var n44k2 = s44.placeOnCanvas(k44b, 420, 500);
    var sizes44 = {};
    sizes44[n44a.id] = { w: 340, h: 124 }; sizes44[n44b.id] = { w: 340, h: 124 };
    sizes44[n44k1.id] = { w: 240, h: 56 }; sizes44[n44k2.id] = { w: 240, h: 56 };
    var st44a = s44.addSticky({ title: '', x: 60, y: 80, w: 220, h: 140, attachedNodeId: n44a.id, autoH: false });
    var st44b = s44.addSticky({ title: 'long1', x: 500, y: 200, w: 240, h: 320, attachedNodeId: n44b.id, autoH: false });
    var st44c = s44.addSticky({ title: 'long2', x: 600, y: 400, w: 240, h: 300, attachedNodeId: n44b.id, autoH: false });
    var st44f = s44.addSticky({ title: 'free', x: 120, y: 480, w: 220, h: 140 });
    var stickySizes44 = {};
    stickySizes44[st44a.id] = { w: 220, h: 140 }; stickySizes44[st44b.id] = { w: 240, h: 320 };
    stickySizes44[st44c.id] = { w: 240, h: 300 }; stickySizes44[st44f.id] = { w: 220, h: 140 };
    var snap44 = s44.getState();
    var res44 = computeInPlaceLayout(snap44, { sizes: sizes44, stickySizes: stickySizes44 });
    var pos44 = {};
    Object.values(snap44.canvas.nodes).forEach(function (n) {
      var m = res44.moved[n.id];
      pos44[n.id] = m ? { x: m.x, y: m.y, w: sizes44[n.id].w, h: sizes44[n.id].h } : { x: n.x, y: n.y, w: sizes44[n.id].w, h: sizes44[n.id].h };
    });
    var sp44 = {};
    Object.values(snap44.stickies).forEach(function (t) {
      var m = res44.movedStickies[t.id];
      sp44[t.id] = m ? { x: m.x, y: m.y, w: stickySizes44[t.id].w, h: stickySizes44[t.id].h } : { x: t.x, y: t.y, w: stickySizes44[t.id].w, h: stickySizes44[t.id].h };
    });
    var all44 = Object.keys(pos44).map(function (k) { return pos44[k]; }).concat(Object.keys(sp44).map(function (k) { return sp44[k]; }));
    var ov44 = [];
    for (var i44 = 0; i44 < all44.length; i44++) for (var j44 = i44 + 1; j44 < all44.length; j44++) {
      var a44 = all44[i44], b44 = all44[j44];
      var ox44 = Math.min(a44.x + a44.w, b44.x + b44.w) - Math.max(a44.x, b44.x);
      var oy44 = Math.min(a44.y + a44.h, b44.y + b44.h) - Math.max(a44.y, b44.y);
      if (ox44 > 0.5 && oy44 > 0.5) ov44.push([i44, j44]);
    }
    check('44-1 모든 노드·포스트잇(긴 글 2장·빈 것·독립 1장) 정렬 후 겹침 0', ov44.length === 0, JSON.stringify({ ov: ov44, pos: pos44, sp: sp44 }));
    check('44-2 첫 클러스터(Ewrr) 루트는 제자리(100,100) · 부착 포스트잇은 루트 오른쪽 전용 열(x ≥ 루트 오른쪽+8)',
      pos44[n44a.id].x === 100 && pos44[n44a.id].y === 100 && sp44[st44a.id].x >= pos44[n44a.id].x + 340 + 8,
      JSON.stringify({ n: pos44[n44a.id], st: sp44[st44a.id] }));
    check('44-3 연말정산 체크 하위 2개는 루트 오른쪽 같은 열 · 세로 간격 ≥ 28 · 긴 포스트잇 2장은 루트 오른쪽 전용 열에 세로로 쌓임',
      pos44[n44k1.id].x === pos44[n44k2.id].x && pos44[n44k1.id].x > pos44[n44b.id].x + 340 &&
      Math.abs(pos44[n44k1.id].y - pos44[n44k2.id].y) >= 56 + 28 &&
      sp44[st44b.id].x >= pos44[n44b.id].x + 340 + 8 && sp44[st44b.id].x === sp44[st44c.id].x && Math.abs(sp44[st44b.id].y - sp44[st44c.id].y) >= 300 + 28,
      JSON.stringify({ root: pos44[n44b.id], k1: pos44[n44k1.id], k2: pos44[n44k2.id], s1: sp44[st44b.id], s2: sp44[st44c.id] }));
    var bb44 = function (idsN, idsS) {
      var xs = [], ys = [];
      idsN.forEach(function (id) { var r = pos44[id]; xs.push(r.x, r.x + r.w); ys.push(r.y, r.y + r.h); });
      idsS.forEach(function (id) { var r = sp44[id]; xs.push(r.x, r.x + r.w); ys.push(r.y, r.y + r.h); });
      return { x: Math.min.apply(null, xs), y: Math.min.apply(null, ys), w: Math.max.apply(null, xs) - Math.min.apply(null, xs), h: Math.max.apply(null, ys) - Math.min.apply(null, ys) };
    };
    var boxA44 = bb44([n44a.id], [st44a.id]);
    var boxB44 = bb44([n44b.id, n44k1.id, n44k2.id], [st44b.id, st44c.id]);
    var boxF44 = bb44([], [st44f.id]);
    var hitB44 = function (a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; };
    check('44-4 클러스터 바운딩 박스(A: 루트+포스트잇 · B: 루트+하위+긴 포스트잇 · 독립 포스트잇) 서로 겹침 0 · 클러스터 B는 최소 이동으로 분리',
      !hitB44(boxA44, boxB44) && !hitB44(boxA44, boxF44) && !hitB44(boxB44, boxF44) && res44.shiftedRoots.indexOf(n44b.id) >= 0,
      JSON.stringify({ boxA: boxA44, boxB: boxB44, boxF: boxF44, shifted: res44.shiftedRoots }));
    var ap44 = s44.alignSubtreesInPlace({ sizes: sizes44, stickySizes: stickySizes44 });
    var after44 = s44.getState();
    check('44-5 store.alignSubtreesInPlace: 포스트잇 좌표·relX/relY 반영 · changed 3(밀린 루트+하위2) · stickiesChanged 4 · Undo 1회 복원',
      ap44.changed === 3 && after44.stickies[st44b.id].x === sp44[st44b.id].x && after44.stickies[st44b.id].y === sp44[st44b.id].y &&
      after44.stickies[st44a.id].x === sp44[st44a.id].x && after44.stickies[st44b.id].relX === after44.stickies[st44b.id].x - after44.canvas.nodes[n44b.id].x && ap44.stickiesChanged === 4,
      JSON.stringify({ changed: ap44.changed, sc: ap44.stickiesChanged, stB: after44.stickies[st44b.id], expect: sp44[st44b.id] }));
    s44.undo();
    var undo44 = s44.getState();
    check('44-6 Undo 1회 → 흩어져 있던 원래 노드·포스트잇 좌표로 복원',
      undo44.stickies[st44b.id].x === 500 && undo44.stickies[st44b.id].y === 200 && undo44.stickies[st44a.id].x === 60 && undo44.canvas.nodes[n44k1.id].x === 800,
      JSON.stringify({ sb: undo44.stickies[st44b.id], sa: undo44.stickies[st44a.id], k1: undo44.canvas.nodes[n44k1.id] }));
    // 잠긴 포스트잇은 이동하지 않음
    var s44b = freshEmpty();
    var p44c = s44b.addItem({ title: 'P', type: 'task', category: 'project' }).id;
    var k44c = s44b.addSubtask(p44c, 'child', {}).item.id;
    var n44c = s44b.placeOnCanvas(p44c, 200, 200); var n44d = s44b.placeOnCanvas(k44c, 900, 100);
    var s44lock = s44b.addSticky({ title: 'locked', x: 250, y: 220, w: 240, h: 200, attachedNodeId: n44c.id, autoH: false });
    s44b.getState().stickies[s44lock.id].locked = true;
    var res44b = computeInPlaceLayout(s44b.getState(), { sizes: (function () { var o = {}; o[n44c.id] = { w: 300, h: 120 }; o[n44d.id] = { w: 240, h: 56 }; return o; })(), stickySizes: (function () { var o = {}; o[s44lock.id] = { w: 240, h: 200 }; return o; })() });
    check('44-7 잠긴 포스트잇은 movedStickies 에 없음(제자리 유지) · 하위 노드는 겹치지 않는 자리로 이동',
      !res44b.movedStickies[s44lock.id] && !!res44b.moved[n44d.id] && res44b.moved[n44d.id].x > 200,
      JSON.stringify({ ms: res44b.movedStickies, m: res44b.moved }));
  } catch (e) {
    check('시나리오 44 예외 없음', false, e && e.stack ? e.stack : e);
  }

  /* ====================================================================== */
  section('49', '[49] r49 빈 항목 정리(1커밋 Undo) · r50 내부 정렬: 촘촘한 형제 노드 + 부채꼴 포스트잇');
  try {
    var s49 = freshEmpty();
    var p49e = s49.addItem({ title: '새 프로젝트', type: 'task', category: 'project' }).id;
    var t49e = s49.addItem({ title: '새 작업', type: 'task', category: 'life' }).id;
    var n49e = s49.addItem({ title: '메모', memo: '', type: 'note', category: 'idea' }).id;
    var p49k = s49.addItem({ title: '온누리랩', type: 'task', category: 'project' }).id;
    var t49k = s49.addItem({ title: '회의 준비', type: 'task', category: 'life' }).id;
    var p49b = s49.addItem({ title: '', type: 'task', category: 'project' }).id;
    var t49b = s49.addSubtask(p49b, '감면 신청서', {}).item.id;
    var p49s = s49.addItem({ title: '   ', type: 'task', category: 'project' }).id;
    var n49ok = s49.addItem({ title: '감면 신청서 준비', memo: '', type: 'note', category: 'idea' }).id;
    var n49pe = s49.placeOnCanvas(p49e, 80, 80);
    var n49te = s49.placeOnCanvas(t49e, 80, 240);
    var n49ne = s49.placeNoteOnCanvas(n49e, { x: 80, y: 400, w: 240, h: 180, autoH: false });
    s49.placeOnCanvas(p49k, 500, 80);
    s49.placeOnCanvas(t49k, 500, 240);
    s49.placeOnCanvas(p49b, 500, 400);
    s49.placeOnCanvas(t49b, 900, 400);
    var n49ps = s49.placeOnCanvas(p49s, 500, 640);
    s49.placeNoteOnCanvas(n49ok, { x: 900, y: 640, w: 240, h: 120, autoH: false, attachedNodeId: n49ps.id });
    var found49 = findEmptyItems(s49.getState());
    check('49-1 findEmptyItems: 빈 프로젝트 1 · 빈 목록 1 · 빈 포스트잇 1 만 찾는다 — 실제 제목 있는 프로젝트/작업·하위 있는 빈 제목 프로젝트·내용 있는 부착 포스트잇 프로젝트는 유지',
      found49.counts.projects === 1 && found49.counts.lists === 1 && found49.counts.stickies === 1 && found49.total === 3 &&
      found49.projectIds.indexOf(p49e) >= 0 && found49.listIds.indexOf(t49e) >= 0 && found49.noteIds.indexOf(n49e) >= 0 &&
      found49.projectIds.indexOf(p49k) === -1 && found49.listIds.indexOf(t49k) === -1 && found49.projectIds.indexOf(p49b) === -1 && found49.projectIds.indexOf(p49s) === -1,
      JSON.stringify({ counts: found49.counts, projects: found49.projectIds, lists: found49.listIds, notes: found49.noteIds }));
    var before49 = JSON.parse(JSON.stringify(s49.getState()));
    var res49 = s49.cleanEmptyItems();
    var after49 = s49.getState();
    check('49-2 cleanEmptyItems: 빈 항목 3개 삭제(항목·노드·포스트잇) · 유지 대상 그대로',
      res49.count === 3 && res49.projects === 1 && res49.lists === 1 && res49.stickies === 1 &&
      !after49.items[p49e] && !after49.items[t49e] && !after49.items[n49e] &&
      !Object.values(after49.canvas.nodes).some(function (n) { return n.itemId === p49e || n.itemId === t49e || n.itemId === n49e; }) &&
      !after49.stickies[n49e] && !!after49.items[p49k] && !!after49.items[t49k] && !!after49.items[p49b] && !!after49.items[t49b] && !!after49.items[p49s] && !!after49.stickies[n49ok],
      JSON.stringify({ res: res49, items: Object.keys(after49.items).length, nodes: Object.keys(after49.canvas.nodes).length }));
    var res49b = s49.cleanEmptyItems();
    check('49-3 빈 항목이 더 없으면 count 0(변경 없음)', res49b.count === 0 && res49b.changed === false, JSON.stringify(res49b));
    s49.undo();
    var undo49 = s49.getState();
    check('49-4 Undo 1회 → 빈 항목·노드·포스트잇 전부 원상 복구',
      Object.keys(undo49.items).length === Object.keys(before49.items).length &&
      Object.keys(undo49.canvas.nodes).length === Object.keys(before49.canvas.nodes).length &&
      Object.keys(undo49.stickies).length === Object.keys(before49.stickies).length &&
      !!undo49.items[p49e] && !!undo49.items[t49e] && !!undo49.stickies[n49e] && !!undo49.canvas.nodes[n49pe.id],
      JSON.stringify({ items: Object.keys(undo49.items).length, nodes: Object.keys(undo49.canvas.nodes).length, stickies: Object.keys(undo49.stickies).length }));

    // r49-5~7: 내부 정렬 — 포스트잇을 소유 노드와 같은 top 에 수평으로, 다음 행은 포스트잇 높이만큼 아래에서 시작
    var s49b = freshEmpty();
    var r49 = s49b.addItem({ title: '연말정산 체크', type: 'task', category: 'project' }).id;
    var c49a = s49b.addSubtask(r49, '중소기업 취업자 소득세 감면', {}).item.id;
    var c49b = s49b.addSubtask(r49, '월세 세액 공제', {}).item.id;
    var c49c = s49b.addSubtask(r49, '병원 보험금', {}).item.id;
    var nr49 = s49b.placeOnCanvas(r49, 60, 320);
    var nca = s49b.placeOnCanvas(c49a, 700, 100);
    var ncb = s49b.placeOnCanvas(c49b, 700, 300);
    var ncc = s49b.placeOnCanvas(c49c, 700, 500);
    var ta49 = s49b.addItem({ title: '중소기업 감면 서류', memo: '- [ ] 서류 챙기기', type: 'note', category: 'idea' }).id;
    var tb49 = s49b.addItem({ title: '월세 서류', memo: '- [ ] 계약서', type: 'note', category: 'idea' }).id;
    var tc49 = s49b.addItem({ title: '병원 보험금 서류', memo: '- [ ] 진단서', type: 'note', category: 'idea' }).id;
    s49b.placeNoteOnCanvas(ta49, { x: 1200, y: 100, w: 260, h: 300, autoH: false, attachedNodeId: nca.id });
    s49b.placeNoteOnCanvas(tb49, { x: 1200, y: 300, w: 260, h: 280, autoH: false, attachedNodeId: ncb.id });
    s49b.placeNoteOnCanvas(tc49, { x: 1200, y: 500, w: 260, h: 240, autoH: false, attachedNodeId: ncc.id });
    var sizes49 = {}; sizes49[nr49.id] = { w: 300, h: 120 }; sizes49[nca.id] = { w: 280, h: 56 };
    sizes49[ncb.id] = { w: 280, h: 56 }; sizes49[ncc.id] = { w: 300, h: 130 };
    var ss49 = {}; ss49[ta49] = { w: 260, h: 300 }; ss49[tb49] = { w: 260, h: 280 }; ss49[tc49] = { w: 260, h: 240 };
    var snap49 = s49b.getState();
    var res49c = computeInPlaceLayout(snap49, { sizes: sizes49, stickySizes: ss49 });
    var nPos = function (nid) { var m = res49c.moved[nid]; var n = snap49.canvas.nodes[nid]; return m ? { x: m.x, y: m.y } : { x: n.x, y: n.y }; };
    var sPos = function (sid) { var m = res49c.movedStickies[sid]; var st = snap49.stickies[sid]; return m ? { x: m.x, y: m.y } : { x: st.x, y: st.y }; };
    var pairs49 = [[nca.id, ta49], [ncb.id, tb49], [ncc.id, tc49]];
    // r50: 첫 포스트잇은 소유 노드와 같은 top(일직선 연결), 나머지는 겹치지 않는 가장 가까운 위/아래 빈자리로 부채꼴 배치
    var aligned49 = sPos(ta49).y === nPos(nca.id).y && pairs49.every(function (p) { var np = nPos(p[0]), sp = sPos(p[1]); return sp.x >= np.x + sizes49[p[0]].w + 8; });
    check('49-5 내부 정렬: 부착 포스트잇 3장 모두 각 소유 노드 오른쪽 전용 열 · 첫 포스트잇은 노드와 같은 top(수평 일직선 연결)', aligned49, JSON.stringify(pairs49.map(function (p) { return { n: nPos(p[0]), s: sPos(p[1]) }; })));
    // r50: 형제 노드는 포스트잇 높이와 무관하게 노드 높이 + GAP_Y(28) 로 촘촘히 — 빈 검은 칸을 벌리지 않는다
    var gapOk49 = nPos(ncb.id).y === nPos(nca.id).y + sizes49[nca.id].h + 28 && nPos(ncc.id).y === nPos(ncb.id).y + sizes49[ncb.id].h + 28 && nPos(nca.id).x === nPos(ncb.id).x && nPos(ncb.id).x === nPos(ncc.id).x;
    // 세로 포스트잇(300/280/240)이 노드 간격(84)보다 길어 2·3번째는 일직선 자리가 막혀 위/아래 빈자리로 밀린다 — 서로 겹침 0
    var noOvS = function (y1, h1, y2, h2) { return y1 + h1 <= y2 - 8 || y2 + h2 <= y1 - 8; };
    var fanOk49 = sPos(tb49).y !== nPos(ncb.id).y && sPos(tc49).y !== nPos(ncc.id).y && noOvS(sPos(ta49).y, 300, sPos(tb49).y, 280) && noOvS(sPos(tb49).y, 280, sPos(tc49).y, 240) && noOvS(sPos(ta49).y, 300, sPos(tc49).y, 240);
    check('49-6 내부 정렬: 형제 노드가 노드 높이 + GAP_Y(28) 로 촘촘히 쌓이고(포스트잇 때문에 안 벌어짐) · 긴 포스트잇은 겹치지 않는 위/아래 빈자리로 부채꼴 배치', gapOk49 && fanOk49, JSON.stringify({ c1: nPos(nca.id), c2: nPos(ncb.id), c3: nPos(ncc.id), s1: sPos(ta49), s2: sPos(tb49), s3: sPos(tc49) }));
    var all49 = [];
    Object.keys(snap49.canvas.nodes).forEach(function (nid) { var p = nPos(nid); all49.push({ x: p.x, y: p.y, w: sizes49[nid].w, h: sizes49[nid].h, k: 'n:' + nid }); });
    Object.keys(snap49.stickies).forEach(function (sid) { var p = sPos(sid); all49.push({ x: p.x, y: p.y, w: ss49[sid].w, h: ss49[sid].h, k: 's:' + sid }); });
    var ov49 = [];
    for (var i49 = 0; i49 < all49.length; i49++) for (var j49 = i49 + 1; j49 < all49.length; j49++) {
      var a49 = all49[i49], b49 = all49[j49];
      if (Math.min(a49.x + a49.w, b49.x + b49.w) - Math.max(a49.x, b49.x) > 0.5 && Math.min(a49.y + a49.h, b49.y + b49.h) - Math.max(a49.y, b49.y) > 0.5) ov49.push([a49.k, b49.k]);
    }
    check('49-7 정렬 후 노드·포스트잇 전체 겹침 0 · 루트는 제자리(60,320)', ov49.length === 0 && nPos(nr49.id).x === 60 && nPos(nr49.id).y === 320, JSON.stringify({ ov: ov49, root: nPos(nr49.id) }));
  } catch (e) {
    check('시나리오 49 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ===== r56: 기간형 마감 · 완료 보관 · 진행률 ===== */
  results.push({ section: true, id: '56', title: 'r56 이번 주 안 · 자동 보관 · 보관 후 진행률' });
  try {
    var now56 = new Date(2027, 0, 2, 20, 0, 0); // 토요일
    var clk56 = now56;
    var s56 = createStore({ adapter: createMemoryAdapter(), now: function () { return clk56; } });
    var r56 = applyParsedInput(s56, '이번 주 안에 연말정산 알아보기', now56);
    var it56 = s56.getState().items[r56.actions[0].itemId];
    check('56-1 이번 주 안에 → 작업 · 마감=일요일 · duePeriod=week', it56.type === 'task' && it56.dueAt === '2027-01-03' && it56.duePeriod === 'week', JSON.stringify(it56));
    eq('56-2 표시는 D-day 가 아니라 기간 문구', leftDateBadge(it56, '2027-01-02').text, '이번 주 안');
    eq('56-3 다음 주 안에 → 다음 주 일요일', parseWhen('다음 주 안에 자료 정리', '2027-01-02').dateStr, '2027-01-10');
    eq('56-4 다음 주 내일 같은 표현은 기간으로 오인하지 않음', parseWhen('다음주 내일 확인', '2027-01-02').period, null);
    s56.updateItemProperties(it56.id, { dueAt: '2027-01-08' });
    check('56-5 날짜를 직접 정하면 기간 표시 해제', s56.getState().items[it56.id].duePeriod === null);

    var p56 = s56.addItem({ title: '프로젝트', category: 'project' });
    var a56 = s56.addSubtask(p56.id, '하위 A').item;
    s56.addSubtask(p56.id, '하위 B');
    var solo56 = s56.addItem({ title: '독립 작업' });
    s56.toggleDone(a56.id);
    s56.toggleDone(solo56.id);
    eq('56-6 완료한 당일에는 보관하지 않음', s56.archiveStaleDone(), 0);
    clk56 = new Date(2027, 0, 3, 9, 0, 0);
    var stamp56 = s56.getState().meta.updatedAt;
    eq('56-7 다음 날: 독립 작업만 보관', s56.archiveStaleDone(), 1);
    check('56-8 완료 기록 보존 · 프로젝트 하위는 유지', s56.getState().items[solo56.id].status === 'archived' && !!s56.getState().items[solo56.id].completedAt && s56.getState().items[a56.id].status === 'done');
    eq('56-9 자동 보관은 동기화용 편집 시각을 바꾸지 않음', s56.getState().meta.updatedAt, stamp56);
    s56.archiveCompletedTasks();
    eq('56-10 완료 비우기 후에도 프로젝트 진행률 유지', getProjectProgress(s56.getState(), p56.id).pct, 50);
    s56.restoreArchivedItem(solo56.id);
    check('56-11 복원 → 할 일', s56.getState().items[solo56.id].status === 'todo');
  } catch (e) {
    check('시나리오 56 예외 없음', false, e && e.stack ? e.stack : e);
  }


  /* ===== r57: 동기화 덮어쓰기 방지 ===== */
  results.push({ section: true, id: '57', title: 'r57 자동 정리는 편집이 아님 · 양쪽 수정은 병합' });
  try {
    var c57 = new Date(2027, 0, 1, 9, 0, 0);
    var s57 = createStore({ adapter: createMemoryAdapter(), now: function () { return c57; } });
    s57.clearAllData();
    s57.addItem({ title: 'A' });
    var old57 = s57.getState().meta.updatedAt;
    c57 = new Date(2027, 0, 2, 23, 0, 0);
    s57.ensureIndependentNodes({ sizes: {} });
    eq('57-1 누락 노드 자동 배치는 편집 시각을 바꾸지 않음', s57.getState().meta.updatedAt, old57);
    var rs57 = { items: { b: { id: 'b', title: 'B' } } };
    var p57 = planInitialJoin({ firstJoin: false, localState: s57.getState(), localUpdatedAtMs: 300, lastSeenRev: 100, remote: { rev: 200, state: rs57 } });
    check('57-2 마지막 동기화 뒤 양쪽이 바뀌면 병합(원격 B 보존)', p57.action === 'merge' && !!p57.merged.state.items.b && Object.keys(p57.merged.state.items).length === 2, p57.action);
    eq('57-3 원격만 바뀌면 원격 적용', planInitialJoin({ firstJoin: false, localState: s57.getState(), localUpdatedAtMs: 100, lastSeenRev: 100, remote: { rev: 200, state: rs57 } }).action, 'apply');
    eq('57-4 로컬만 바뀌면 업로드', planInitialJoin({ firstJoin: false, localState: s57.getState(), localUpdatedAtMs: 300, lastSeenRev: 200, remote: { rev: 200, state: rs57 } }).action, 'push');
  } catch (e) {
    check('시나리오 57 예외 없음', false, e && e.stack ? e.stack : e);
  }

  return JSON.stringify({ generatedAt: new Date().toISOString(), total: results.filter(function (r) { return !r.section; }).length, failed: failed, results: results });
})();
