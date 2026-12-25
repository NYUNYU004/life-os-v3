# Life OS v3.0 — 실제 구현 vs 규칙 기반 시뮬레이션

> 이 문서는 "무엇이 **정말로** 구현되어 동작하는가"와 "무엇이 **규칙 기반 시뮬레이션**인가(실제 LLM·발송·클라우드 아님)"를 구분한다.
> 검증 근거: `verification/logic_test_report.json`(QuickJS 140검사) · `verification/static_check_report.json`(정적 84검사) · `verification/contrast_report.json`(대비 29쌍) · `prototype/tests/browser-selftest.html`(브라우저 수동).

---

## 1. 분류 요약

| 분류 | 의미 | 개수(대표 기능) |
|---|---|---|
| **A. 실제 구현** | 브라우저에서 실행되고 상태·DOM·IndexedDB 에 실제로 반영됨 | 저장·복원, 단일 itemId 모델, 3종 엣지 검증, leaf 진행률·자동 완료, 캔버스 노드/엣지/그룹/줌/팬/미니맵/자동 정렬, DnD 배치, 포트 연결(노드/빈 공간), Undo/Redo, 리스트 렌더/체크/★/rename/필터, 통합 검색, 확인 모달, 토스트, 질문 도래·보류·질문함 UI·상태 머신, 모바일 390px 뷰, 프리셋 50/100·초기화, 대비 토큰 |
| **B. 규칙 기반 시뮬레이션** | 정규식·사전·휴리스틱·템플릿으로 **같은 모양의 결과**를 만들지만 진짜 AI/외부 시스템이 아님 | 한국어 자연어 해석(분리·의도·날짜·카테고리·대상 매칭), 중복 감지, AI 질문 **내용**(시드 템플릿 + 로컬 규칙 생성), 알림 방식(푸시/이메일) **발송**, 알림 시점 도래 판정(로컬 시계 기준) |
| **C. 미구현 / 범위 밖** | 약속하지 않았거나 이번 프로토타입에 없음 | 실제 LLM 해석, 클라우드 DB·계정·동기화, 실시간 협업, 외부 캘린더 연동, 반복 작업, 파일 첨부, 백그라운드 알림 스케줄러, JSON import/export, 노드 간 작업 이동(작업 행을 다른 노드 하위로), 엣지 끝점 재연결 드래그 |

> **UI 내 고지 위치**: 상단 `?` 도움말 모달 제목 태그 `규칙 기반 시뮬레이션`, 설정 팝업 하단 문구, 질문 팝업 하단 문구("알림 발송 자체는 시뮬레이션입니다"), `src/nlp.js` 헤더 주석·`NLP_ENGINE='rule-based-simulation'`.

---

## 2. 기능별 구분표

| 기능 | 분류 | 구현 위치 | 자동 검증 | 한계·비고 |
|---|---|---|---|---|
| IndexedDB 영구 저장·복원 | **A** | `store.js createIndexedDbAdapter`, `app.js boot()` | 로직: 시나리오 8(직렬화 라운드트립 9검사) / 수동: selftest(12) | 실제 IndexedDB 읽기/쓰기는 브라우저 수동 확인 항목 |
| 시드 데이터 / 50·100 프리셋 / 초기화 | **A** | `seedInitialState`, `seedPresetState`, `resetTo`, `replaceState` | 로직: 시나리오 9(8검사) | 프리셋 캔버스 노드는 24개 이하로 제한 |
| 단일 itemId(노드가 item 참조, 복제 없음) | **A** | `placeOnCanvas`, `canvas.renderNodes` | 로직: 시나리오 1(7검사) | 노드 1 itemId 당 1개 |
| 3종 엣지·중복/자기/순환 차단·유형 전환·삭제 | **A** | `canAddEdge`, `hasPath`, `tryAddEdge`, `trySetEdgeType`, `removeEdges` | 로직: 시나리오 2(22검사) | 순환 검사는 **같은 엣지 유형 그래프** 기준 |
| leaf 진행률·제외 상태·자동 완료 캐스케이드 | **A** | `collectLeafIds`, `getProgress`, `toggleDone`, `recomputeAncestorsFrom` | 로직: 시나리오 3(14검사) | 다중 상위 공유 leaf 는 각 상위가 독립 계산 |
| 캔버스 노드 이동·잠금·접기·다중 선택·그룹·자동 정렬 | **A** | `canvas.js` 포인터/그룹/`computeAutoLayout` | 로직: 시나리오 4(8검사, 데이터 측) / 수동: 포인터 제스처 | 실제 드래그·그룹 박스 렌더는 브라우저 수동 |
| 포트 드래그 연결(다른 노드 / 빈 공간→새 노드) | **A** | `canvas.js beginConnect/finishConnect` | 수동(browser-selftest 에 미포함 → 수동 체크리스트) | 드래그 제스처는 자동화 불가 |
| 왼쪽 리스트 → 캔버스 드래그 드롭 | **A** | `app.js dragstart`, `canvas.js drop` | 수동 체크리스트 | HTML5 DnD |
| 진행률 UI(진행 바·칩)·하위 작업 인라인 추가 | **A** | `canvas.js renderNodes`, `app.js rowHtml` | 로직(진행률) / 수동(연속 Enter) | — |
| 리스트 렌더·체크·★·rename·섹션 접기·필터 배너 | **A** | `app.js renderLeft` | 정적(DOM id·구조) / 수동 | 100개 행 가상 스크롤 없음(일반 스크롤) |
| 캔버스 제거 vs 데이터 영구 삭제(확인 모달) | **A** | `removeNodesFromCanvas`, `deleteItems`, `selectionActions` | 로직(삭제 시 정리) / 수동(모달) | — |
| Undo/Redo(스냅샷 60, batch, checkpoint) | **A** | `store.js pushHistory/beginBatch/endBatch/undo/redo` | 로직: 시나리오 7(12검사) | rawCaptures·설정·뷰는 Undo 대상 아님 |
| 통합 검색(Ctrl+K) | **A** | `store.search`, `app.js renderSearchResults` | 로직(검색 결과) / 수동(오버레이) | 최근 원문 5건 노출 |
| 확인 모달·토스트·설정 팝업 | **A** | `app.js openConfirm/toast` | 정적 / 수동 | 순차 대기 모달 지원 |
| 질문 도래 판정·보류 6옵션·알림 3종 저장·질문함·배지 | **A** (상태·UI) | `store.js dueQuestions/snoozeQuestion/restoreQuestion/setRemindMode`, `app.js renderQuestionPopup` | 로직: 시나리오 6(17검사) | **도래 판정은 로컬 시계 기준**(서버 스케줄러 없음) |
| 모바일 390px 뷰(카드·하단 탭·하위 작업 노출) | **A** | `mobile.js`, CSS `.mobile-*` | 정적(390px 프레임·768 분기) / 수동 | 캔버스 미제공 |
| 차콜+보라 다크 테마·WCAG 대비 | **A** | `styles.css :root` | 정적: 대비 29쌍 실측 | 장식용 구분선 `--line`/`--top` 1.31:1 은 3:1 대상 아님 |
| **한국어 자연어 해석** | **B** | `nlp.js parseKoreanInput/parseClause/parseWhen` | 로직: 시나리오 5(34검사) | **정규식·사전·휴리스틱**. 실제 LLM 아님. 3장 참고 |
| 자연어 대상 매칭(완료/일정 변경/삭제 후보 찾기) | **B** | `matchItems` (정확→포함→토큰 포함 점수) | 로직: 시나리오 5 | 여러 후보면 확인 모달 |
| 중복 감지 | **B** | `findSimilarItems`(제목 정규화 포함 관계) | 로직: 시나리오 5(재입력 확인 대기) | 동의어·의미 유사도 없음 |
| 카테고리 자동 분류 | **B** | `guessCategory` 키워드 사전 | 로직 간접 | 틀리면 사용자가 직접 바꿔야 함(프로토타입 UI 에 카테고리 편집 버튼 없음) |
| **AI 질문 내용** | **B** | 시드 템플릿 + `question-generator.js` 로컬 규칙 생성 | 로직: 시나리오 6·18 | 실제 LLM은 아님. 기기 내 마감·날짜·수정 시각·진행 상태를 분석해 질문을 만들고, 선택을 항목에 반영함 |
| **푸시/이메일 알림 발송** | **B (저장만)** | `remindMode` 필드 저장 | 로직: 시나리오 6(3종 변경) | **실제 발송 없음** — 선택값만 남음 |
| 질문 보류 후 "다시 도래" | **B (시계 기반)** | `dueQuestions(now)` | 로직: 시나리오 6(+61분 도래) | 앱이 열려 있을 때 렌더/액션 시점에만 판정(타이머 팝업 없음) |
| 실제 LLM 어댑터 | **C** | `createLLMAdapterStub()` (호출 시 오류) | 정적(인터페이스) | 교체 지점만 마련 |
| 클라우드 DB·계정·다중 기기 동기화 | **C** | `DATA-MODEL-SYNC.md` 9장 인터페이스 | — | IndexedDB 로컬만 |
| 실시간 협업·공유·댓글 | **C** | — | — | 1인 사용자 전제 |
| 외부 캘린더·메일 연동 | **C** | — | — | — |
| 반복 작업·파일 첨부·JSON 내보내기 | **C** | — | — | 후속 과제 |
| 브라우저 백그라운드 알림/스케줄 | **C** | — | — | — |

---

## 3. 한국어 자연어 엔진 상세 (규칙 기반 시뮬레이션)

파일: `prototype/src/nlp.js` · 엔진 표기 `NLP_ENGINE = 'rule-based-simulation'` · 고지 `NLP_NOTICE`

### 3.1 파이프라인

```
원문 text
 ├─ splitSentences   : . ! ? 。 ！ ？ 개행 으로 문장 분리
 ├─ stripInterjection: 문장 앞 "아 / 아 맞다 / 아 참 / 참 / 저기 / 일단 …" 제거 (단어 중간의 '아'(아까) 보호)
 ├─ splitClauses     : " 하고 ", ",", " 그리고 ", " · ", " 및 ", " 또 ", " / " 로 절 분리
 └─ parseClause(절)  : 아래 의도 우선순위로 분류
       1) isWeekQuery   → {kind:'query', range}
       2) isNoteSearch  → {kind:'searchNotes', terms}
       3) isComplete    → {kind:'complete', target}
       4) isReschedule  → {kind:'reschedule', target, field, scheduledAt}
       5) isDelete      → {kind:'delete', target, needsConfirm:true}
       6) add           → {kind:'add', itemType, title, category, important, scheduledAt|dueAt|remindAt, memo, needsConfirm}
```

### 3.2 규칙 요약

| 규칙 | 내용 | 예 |
|---|---|---|
| **조회** `isWeekQuery` | (이번 주/이번주/금주/다음 주/담주) + (뭐/무엇/할 일/일정/있어/어때/보여줘/알려줘), 또는 (오늘/내일/모레) 뭐…해야, `뭐 해야 하지`, `할 일 뭐/알려/보여` | “이번 주에 뭐 해야 하지?” → 월~일 범위 필터 |
| **메모 검색** `isNoteSearch` | (아까/방금/전에/어제/메모/적은/적어둔/기록) + (보여/찾아/검색/알려) | “아까 적은 디자인 아이디어 보여줘” → terms `디자인 아이디어` (토큰 단위 불용어 제거) |
| **완료** `isComplete` | 문장 끝이 샀어/샀다/완료(했어|했다)/끝냈어/끝났어/다 했어/했어/했다/체크(해줘|했어). `해야/할 거/아직/안/못` 이 있으면 제외 | “쌀 샀어” → `쌀` 후보 매칭 → `쌀 사기` 완료 |
| **일정 변경** `isReschedule` | 끝이 미뤄(줘)/미루/옮겨/변경/바꿔/당겨 + 날짜 표현 존재. `마감` → dueAt, `알림·알려·리마인드` → remindAt, 기본 → scheduledAt | “지도 오류 내일로 미뤄줘” → `온누리맵 지도 오류` scheduledAt=내일 |
| **삭제** `isDelete` | 지워(줘)/지우/삭제(해|해줘)/빼줘/없애(줘) (미래 표현 제외) — 항상 확인 모달 | “홈택스 확인 지워줘” → 후보 확인 모달 |
| **장보기** `dropMatch` | `X (이/가/은/는/도)? (다) 떨어짐/떨어졌어/없어/부족해/다 썼어` → 제목 `X 사기`, category shopping | “쌀 떨어짐” → `쌀 사기` |
| **비급함** `NON_URGENT_RE` | `(은/는/이/가)? 급한 거 아니야/급하지 않아/천천히 해/나중에 해` → important=false, memo `급하지 않음(사용자 언급)` | “온누리맵 지도 오류는 급한 거 아니야” |
| **급함** `URGENT_RE` | 꼭/중요해/중요한/급해/급한데/빨리 → important=true | — |
| **메모** | `메모(해|해줘|해둬)/적어둬/적어놔/기록해둬/기록해놔` 포함 또는 `메모:` 로 시작 → type=note, category=idea | “디자인 아이디어 메모해둬” |
| **제목 정리** `cleanTaskTitle` | 끝의 `해야 (돼|해|함|지|겠어)/해야지/할 거야/할게/하기/하자/예정/필요해/해줘/해` 제거, 앞의 `에/에서/으로/로/은/는/이/가` 제거, 끝의 조사(은/는/이/가/도/만/까지/부터/에서/에게) 제거 | “담주에 홈택스 확인해야” → `홈택스 확인` |
| **카테고리** `guessCategory` | shopping(사기/장보기/떨어짐/쌀/계란…), admin(홈택스/신청/서류/납부/예약/전입신고/정산…), health(병원/약/운동…), work(회의/보고/발표/기획/출시/개발/버그/디자인/문서/작성…), study, life | “홈택스 확인” → admin |
| **날짜** `parseWhen` | 글피(+3) → 모레(+2) → 내일/낼(+1) → 오늘 → 다음 주/담주(다음 주 월요일) → 이번 주(오늘) → 월말(이번 달 말일) → 주말(이번 주 토요일, 지났으면 다음 주) → N일 뒤/후 → N주 뒤/후 → N월 N일 → N/M → (월~일)요일(오늘 포함 다음 도래). 시간 `(오전/오후/아침/점심/저녁/밤)? N시 (N분/반)` | “담주” → 2026-12-28 |
| **필드 분리** | 날짜가 있고 절에 `까지/마감/기한` → dueAt · `알려줘/알림/리마인드/깨워줘/알려` → remindAt(시간 없으면 09:00) · 그 외 → scheduledAt | 8.4 표 참고 |
| **중복/모호** | `findSimilarItems`(제목 정규화 후 동일/포함) → `needsConfirm:'duplicate'`, 제목 2자 미만 → `'ambiguous'` → 확인 모달 | 같은 문장 재입력 → 3건 확인 대기 |
| **대상 매칭** `matchItems` | 정규화: 소문자·공백/문장부호 제거. 점수: 동일 100 · 포함 80−(길이차) · 역포함 60− · 모든 토큰 포함 55. 점수순 → 제목 짧은 순 | `지도 오류` → `온누리맵 지도 오류` |
| **확인 대기** | `pendingConfirm` 의 `add/complete/reschedule/delete` 를 확인 모달에서 승인/취소. `confirmPending(store, pending, {accept, itemId})` | 삭제·중복·후보 다수 |

### 3.3 자연어 → 저장 결과 검증 (자동 검사 발췌)

| 입력 | 검증 결과 (`logic_test_report.json` 시나리오 5) |
|---|---|
| `아 맞다 담주에 홈택스 확인해야 하고 쌀 떨어짐. 온누리맵 지도 오류는 급한 거 아니야.` | 3건 분리 저장 · 확인 대기 0 · `홈택스 확인`(scheduledAt 2026-12-28, dueAt null) · `쌀 사기`(shopping) · `온누리맵 지도 오류`(important false, memo) · rawText/rawCaptures 보존 · Undo 1회로 0개 → Redo 3개 |
| `쌀 샀어` | `쌀 사기` status=done |
| `지도 오류 내일로 미뤄줘` | `온누리맵 지도 오류` scheduledAt=2026-12-25, dueAt/remindAt/important 불변 |
| `이번 주에 뭐 해야 하지?` | filter range 2026-12-21~2026-12-27, settings.activeFilter 적용, 결과에 지도 오류 포함 |
| `아까 적은 디자인 아이디어 보여줘` | terms `디자인 아이디어`, 메모 검색 결과 포함 |
| `세금 신고 내일까지 해야 해` | dueAt=2026-12-25, scheduledAt=null |
| `치과 예약 모레 오전 9시에 알려줘` | remindAt=2026-12-26 09:00(local), scheduledAt=null |
| 같은 문장 재입력 | pendingConfirm(duplicate) ≥1, 취소 시 항목 수 불변 |
| `홈택스 확인 지워줘` | pendingConfirm(delete) 1건, 확인 전 삭제 안 됨 → 확인 후 삭제 |
| `없는일 내일로 미뤄줘` | `ok:false`, “찾지 못했어요” (자동 변경 없음) |

### 3.4 한계 (정직)

- 조사 변형·어순 도치·복합 의도(“A 하고 나서 B”)·대명사(“그거”)·동의어를 이해하지 못한다.
- “이번 주”는 월~일(한국식) 고정. 공휴일·음력·업무시간 개념 없음.
- 대상 매칭은 글자 부분 포함 기반이라 이름이 겹치면 확인 모달이 뜬다(안전하지만 번거로움).
- 카테고리 자동 추측은 키워드 사전. 프로토타입 UI 에 카테고리 수동 변경 버튼은 없다(후속).
- 실제 LLM(의미 해석·요약·질문 생성)은 **연결되지 않았다**. `createLLMAdapterStub()` 자리에 어댑터를 꽂으면 `applyParsedInput` 이 같은 스키마로 그대로 처리한다.

---

## 4. AI 알림센터 — 무엇이 구현이고 무엇이 시뮬레이션인가

| 요소 | 분류 | 설명 |
|---|---|---|
| 배지(도래 질문 수), 팝업, 한 번에 1개, 질문함, 상태 배지 | **A 실제 구현** | `dueQuestions(now)`·`openQuestionCount(now)`·`renderQuestionPopup()` |
| 보류 6옵션(1h/3h/내일 09:00/직접 지정/보관/다시 묻지 않기) | **A** | `snoozeQuestion(id, mode, customUntil)` — `snoozeUntil` 저장 |
| 알림 방식 3종 선택(앱 내/푸시/이메일) | **A(저장)** / **B(발송)** | `setRemindMode(id, mode)` 로 저장만. 실제 푸시·이메일 발송 코드 없음 |
| 질문 내용 생성 | **B 시뮬레이션** | 시드 3개 + 프리셋 템플릿 1개. 사용자 입력을 분석해 새 질문을 만드는 생성기는 없음 |
| 보류 후 재도래 | **B(시계)** | 앱이 렌더/액션될 때 `now` 와 `snoozeUntil` 비교. 백그라운드 타이머는 없음 |
| 질문 ↔ 할 일 기한 독립 | **A** | 보류/답변/방식 변경이 item 날짜를 건드리지 않음(자동 검사로 확인) |
| 모바일 AI 카드 | **A** | `mobile.js` 도래 질문 1개 + 선택지/1시간/내일/보관 |

### 향후 교체 지점

```ts
// nlp.js 에 정의된 인터페이스 (문서·런타임 스텁)
interface LLMAdapter {
  name: string;
  parse(text: string, ctx: { today: string; now: Date; state: LifeOSState }): Promise<{ intents: Intent[] }>;
}
// 알림 어댑터(설계)
interface NotifyAdapter {
  send(mode: 'inapp'|'push'|'email', question: Question, item?: Item): Promise<void>;
  schedule(questionId: string, at: Date): void;   // snoozeUntil 도래 시 깨움
}
```

- LLM: `parseKoreanInput`(동기) 대신 `await llm.parse(...)` 결과를 같은 반영 함수에 전달. 실패 시 규칙 엔진으로 폴백.
- 알림: `snoozeQuestion`/`setRemindMode` 뒤 `NotifyAdapter.schedule` 호출, 도래 시 `send`.
- 클라우드 DB: `createIndexedDbAdapter` 와 동일한 `{load, save, clear}` 계약으로 교체(`DATA-MODEL-SYNC.md` 9장).

---

## 5. 정직성 표기 규칙 (프로젝트 관례)

1. 문서·UI 어디서든 "AI"라고 쓸 때 **실제 LLM 이 아닌 것을 쓰지 않는다**. 규칙 엔진은 "규칙 기반 시뮬레이션"으로 표기한다.
2. 확인하지 못한 경쟁사 기능은 `미확인`. 확인 날짜와 URL 을 함께 남긴다(`COMPETITIVE-BENCHMARK.md`).
3. 자동으로 실행하지 못한 검증(로컬호스트 렌더링, 포인터 드래그)은 "수동 확인 필요"로 분리 기록한다(`USABILITY-VERIFICATION.md`).
4. 시뮬레이션 기능은 "무엇을 저장하는지 / 무엇을 실제로 보내지 않는지"를 함께 적는다(예: `remindMode` 저장, 발송 없음).
