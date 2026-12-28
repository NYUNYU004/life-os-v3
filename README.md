# PPLAN(피플랜) — 벤치마킹 · UX/UI 재설계 · 인터랙티브 프로토타입

> 최신 브라우저 검증 결과와 확인 범위는 [BROWSER-REVIEW.md](BROWSER-REVIEW.md)를 참고하세요. 기존 문서의 2026-12-24 검증 결과는 ZIP 제작 당시 기록입니다.
>
> **PPLAN 전환 맥락**: 이 저장소는 리스트 + 무한 캔버스 개인 작업 도구 **Life OS v3.0** 설계·프로토타입을 **피플랜(PPLAN)**으로 전환한 결과입니다(**P0 고도화** + **P1 고도화** + **P2 미니멀 UI 개편** + **P2 v2 좌측 3블록 개편** + **P3 Tree Todo식 조작·터치 드래그 개편**). 기존 Life OS v3.0 설계·벤치마킹·검증 이력(`docs/` 각 문서)은 보존하고, P0/P1/P2 결정·변경·PR·테스트 결과는 [`docs/PPLAN-HANDOVER-LOG.md`](docs/PPLAN-HANDOVER-LOG.md)에 이어서 기록합니다. 최상위 기획 기준은 [`docs/PPLAN-CORE-PRINCIPLES.md`](docs/PPLAN-CORE-PRINCIPLES.md)(사용자 원문 01~15)입니다. IndexedDB `life-os-v3-db`/`life-os-v3` 와 데이터 버전(3)은 기존 사용자 데이터 호환을 위해 유지합니다.

한국 사용자·1인 기획자를 위한 **리스트 + 무한 캔버스** 개인 작업 도구 **PPLAN(피플랜)**(v3.0 프로토타입 기반) 산출물입니다.
v1.0(`/workspace/life-os-design/`)과 v2.0(`/workspace/life-os-v2/`)은 비교 기준으로 **수정·삭제하지 않고 그대로 보존**했습니다.
운영 배포, GitHub 저장소 변경(브랜치·PR 범위 밖), 유료 외부 API 연결은 하지 않았습니다.

## 한눈에

| 항목 | 내용 |
|---|---|
| 경쟁 벤치마킹 | Tree Todo List(최우선·데모 직접 조작) + PerspecTask · Ayoa · Tiimo · todo mate · TimeTree — `docs/COMPETITIVE-BENCHMARK.md` |
| UX/UI 설계 | 상단바 + 좌측 22% 고정 리스트 + 우측 78~100% 무한 캔버스, 차콜·그래파이트+보라 다크모드, 390px 모바일 전용 — `docs/LIFE-OS-V3-SPEC.md` |
| **P0 고도화 (PPLAN)** | ① 피플랜(PPLAN) 브랜딩 통일 ② PC 좌측 상단·모바일 첫 화면 **요약 스트립**(오늘/마감 임박/프로젝트/보류·질문) ③ **항목 속성 인라인 편집**(카테고리 8종·상태 5종·실행 예정일·마감일·중요 — 리스트 행 ✎ / 캔버스 노드 ✎ / 모바일 행 ✎) — `docs/PPLAN-HANDOVER-LOG.md` |
| **P1 고도화 (PPLAN)** | ① 인라인 편집에 **제목·메모** 추가 ② 캔버스 **카테고리 배지** + **연결 UX**(시작/대상 하이라이트·안내바·Esc/버튼/시작 노드 재클릭 취소) ③ 요약 스트립 **지난 마감(overdue)** 칩 + 모바일 활성 상태 ④ **JSON 내보내기/가져오기**(로컬 백업·검증·Undo 1단계) ⑤ **PC↔모바일 실시간 동기화**(기존 Supabase `memos` 테이블 재사용, 공개 anon 키 + 동기화 코드 `#sync=`, 오프라인 우선·에코 방지·LWW) — `docs/PPLAN-HANDOVER-LOG.md` 7~11장 |
| 로컬 AI 질문 | 지난 마감·가까운 마감·날짜 없는 중요 항목·멈춘 프로젝트·오래된 미정 항목을 기기 안에서 감지해 최대 3개 질문 생성, 선택 시 항목에 실제 반영 — `docs/LOCAL-AI-QUESTIONS.md` |
| **P2 미니멀 UI 개편 (PPLAN)** | ① 상단바 단일화(`◆ PPLAN` + 중앙 둥근 입력 + 우측 4아이콘) ② 캔버스 툴바 → 우상단 컴팩트 플로팅 필(선택 도구는 선택 시에만, 미니맵 기본 숨김) ③ 경량 기본 시드(6항목·3노드·넓은 간격) + 1.5px 은은한 연결선 ④ 요약 스트립 3칩 + 지난 마감은 1건 이상일 때만 ⑤ 모바일 첫 화면 정리(AI 카드 제거 → 🔔 시트, 둥근 입력·3칩·여유 있는 2줄 카드) — `docs/PPLAN-HANDOVER-LOG.md` 13장 |
| **P2 v2 좌측 3블록 개편 (PPLAN)** | ① 연결선 **화살표 제거**(마커 없는 1.5px 은은한 곡선) ② 좌측 `내 목록`을 **3블록**(`1A·2A·3B`): ① `할 일`(일반 할 일 + 일정 통합, 날짜 배지 `오늘`·`D-2`·`12/27` 로만 강조) ② `프로젝트`(구분선 + 카드 컨테이너 · 진행률 바 · 하위 작업 트리) ③ `메모 · 장보기`(맨 아래 별도 블록) ③ **완료 항목 제자리 취소선**(`2A` — 사라지거나 `완료` 섹션으로 이동하지 않음) ④ 0건 블록 숨김·행 36px/13.5px 여유 위계 ⑤ `docs/PPLAN-CORE-PRINCIPLES.md`(기획 원칙 01~15 원문) — `docs/PPLAN-HANDOVER-LOG.md` 14장 |
| **P3 Tree Todo식 조작·터치 드래그 개편 (PPLAN)** | ① 모바일(PC모드 포함) **터치 드래그·패닝·핀치줌** — `touch-action: none`·활성 포인터(`pointerId`) 추적·`setPointerCapture`·`pointercancel` 원복·두 손가락 핀치 줌/팬·`.port-out::after` 36px 히트박스 ② 빈 캔버스 더블클릭(또는 `N`/`＋ 새 노드`) → 제목 → Enter → **첫 하위 작업 → Enter 연속 추가** ③ 하위 작업 행 **`＋` 분기 버튼** → 오른쪽 빈 자리에 이미 연결된 독립 자식 노드 ④ 하위 작업 행 **왼쪽 그립 드래그**(마우스·터치) → 같은 노드 순서 변경·다른 노드로 이동(`store.moveSubtask`) ⑤ 다크모드 유지 + 노드 카드/둥근 하위 작업 행/보조 아이콘 hover·선택 노출 — `docs/PPLAN-HANDOVER-LOG.md` 16장 |
| **P4 벤토 오늘 보기 · 모션 (PPLAN)** | ① PC 상단 `오늘 보기` ↔ `노드 캔버스` 전환 + **벤토 대시보드**(KPI 4카드 · 긴급·오늘 할 일 · AI 확인 대기 · 진행 중 프로젝트 · 다가오는 일정·장보기, 원클릭 완료/내일로/오늘로/확정/보류 → 실제 `store`·Undo·`sync.js` 반영) ② **벤토 카드 드래그 재배치 모션** — 기울어진 카드(`rotate(-1.5deg)`·깊은 그림자) + 점선 슬롯(`.bento-slot`) + 스왑 + 키보드 + `localStorage pplan:bento-order` ③ 원클릭 탄성 피드백(`cubic-bezier(.3,1.5,.5,1)`) · 완료 행 전환(`is-leaving`) · 진행률 바 width/완료율 링 dashoffset/뷰 전환 transition ④ 모바일 390px 홈 벤토(2×2 KPI · 지금 처리할 일 · AI 확인 대기 · 프로젝트 진행률 · 다가오는 일정) + 하단 탭 `오늘/목록/캔버스` — `docs/PPLAN-HANDOVER-LOG.md` 17장 |
| **P5 피드백 12건 · 통합 알림함 (PPLAN)** | ① 삭제 모달 문구(`삭제하시겠습니까?`/`삭제`)·`다음부터 묻지 않기`(설정에서 재켜기) ② 캔버스·노드 **우클릭 → 새 목록 생성** ③ **좌측 목록 행 어디든 꾹 눌러 이동**(버튼 등 제외·`leftOrder` 저장) ④ 완료 확인 모달 제거(즉시 완료+Undo) ⑤ **실행 예정일 제거 → 단일 마감일**(`effectiveDueAt` 폴백) ⑥ 토스트 1개 교체·약 1.8초 ⑦⑫ 노드 완료·긴급 오늘 할 일 카드 **제자리 유지**(체크+취소선·완료 취소) ⑧ 일정(event)도 클릭 가능한 동그라미 체크 ⑨ `미루기`·`이동` 제거 ⑩ 벤토 카드 본체 꾹 눌러 이동 ⑪ 좌우 너비·카드 너비(1/2칸)·높이 리사이즈+localStorage — **통합 알림함**(상단 400px 팝오버·오늘 보기 '확인 필요' 카드·모바일 공용 모델, `확인 필요/전체 알림` 2탭, 13/16/14px·20px/16px, 선택지 최대 3개·`나중에 답하기` 하나·답변 즉시 제거+반영·빈 상태 `확인할 알림이 없어요`, 알림 수신 방식 설정 이동, 기술 문구 제거) — `docs/PPLAN-HANDOVER-LOG.md` 18장 |
| **P7 Graphite & Olive 리뉴얼 · 포스트잇 · 체크리스트 변환 (PPLAN)** | ① **Graphite & Olive** 디자인 시스템(캔버스 `#111111`·노드 `#262626`·테두리 `#686868`·연결선 `#9EAD54`·강조 `#C4D86B`·본문 `#F1F1F1`·보조 `#A0A0A0`, 보라·글로우·그라데이션·회전 제거) ② Semantic Zoom · 호버/선택 부양 · 선택 연결 경로 강조 · 직각 라운드 연결선 ③ 자동 정렬 재작성(실제 크기·160/80/240/100 최소 간격·잠금 고정·장애물 회피·결정적·FLIP 애니메이션·선택 정렬·Undo) ④ 체크리스트↔작업 노드 변환 오류 수정(삭제=데이터 삭제, 연결 해제 분리, 같은 ID 보존) ⑤ **포스트잇 메모 노드**(5색 팔레트·더보기 색상 변경·8방향 리사이즈+줌 보정+자동 맞춤·내부 체크리스트·노드 부착/독립·양방향 변환·집계 제외, IndexedDB/JSON/Supabase 호환) — `docs/PPLAN-HANDOVER-LOG.md` 20장 |
| 데이터 모델 | 단일 `itemId`, 3종 엣지, leaf 진행률, 노드 제거 vs 데이터 삭제 — `docs/DATA-MODEL-SYNC.md` |
| 인터랙티브 프로토타입 | 빌드 없이 실행되는 ES 모듈 웹앱 + IndexedDB 영구 저장 — [`prototype/`](./prototype/README.md) |
| 자동 검증 | QuickJS 로직 550검사(전수 통과) · 정적 259검사(실패 0) · 대비 49쌍(전수 통과) · 가짜 DOM 스텁 스모크 53스텝(실패 0) · 실브라우저 검증 — `verification/` (P7에서 기존 기준선 실패도 정리) |
| 정직성 구분 | 실제 구현 vs 규칙 기반 시뮬레이션 — `docs/IMPLEMENTATION-VS-SIMULATION.md` · 검증 결과/수동 체크리스트 — `docs/USABILITY-VERIFICATION.md` |

## 폴더 구조

```
life-os-v3/
├── README.md                          (이 문서)
├── BROWSER-REVIEW.md                  Codex 브라우저 검증 기록 (5eb3839 — 수정하지 않고 유지)
├── docs/
│   ├── PPLAN-CORE-PRINCIPLES.md      최상위 기획 의도·핵심 설계 원칙 01~15 (사용자 원문, 모든 판단의 최우선 기준)
│   ├── PPLAN-HANDOVER-LOG.md          P0 설계 결정·변경·PR·테스트 결과·Codex 인수인계 (PPLAN)
│   ├── COMPETITIVE-BENCHMARK.md       경쟁 6개 서비스 분석 (직접 확인/공식 문서/미확인 3단 구분, 2026-12-24)
│   ├── LIFE-OS-V3-SPEC.md             최종 UX/UI 설계서 (PPLAN P0 반영, Life OS v3.0 이력 보존)
│   ├── v2-TO-v3-CHANGES.md            v2.0 대비 변경 사항
│   ├── DATA-MODEL-SYNC.md             데이터 모델·동기화·진행률·엣지·Undo·질문 상태 머신
│   ├── IMPLEMENTATION-VS-SIMULATION.md 실제 구현 vs 규칙 기반 시뮬레이션 구분표
│   └── USABILITY-VERIFICATION.md      11개 검증 시나리오 결과 + 수동 체크리스트 + 한계
├── prototype/
│   ├── index.html · styles.css        PC 앱 셸 + 요약 스트립 + 인라인 편집 패널 + 모바일 뷰 + 오버레이, 차콜+보라 다크 테마
│   ├── src/store.js                   상태 저장소(모델·진행률·요약 카운트·속성 편집·엣지·자동배치·Undo·시드/프리셋·IndexedDB)
│   ├── src/nlp.js                     한국어 자연어 입력 (규칙 기반 시뮬레이션)
│   ├── src/question-generator.js      로컬 AI 질문 생성 (기기 내 규칙 분석, 외부 API 없음)
│   ├── src/canvas.js                  무한 캔버스 (노드/엣지/그룹/미니맵/줌·팬/드래그/연결)
│   ├── src/mobile.js                  390px 전용 뷰 (첫 화면 요약 스트립 포함)
│   ├── src/app.js                     상단바·리스트·검색·AI 알림센터·설정·요약 스트립·인라인 편집·JSON 백업·동기화 배지 배선
│   ├── src/sync.js                    PC↔모바일 실시간 동기화 (선택형·로컬 우선 — 기존 Supabase memos 재사용, 코드/충돌/에코 규칙) (P1)
│   ├── src/bento.js                   벤토 카드 순서 저장(localStorage pplan:bento-order) · 드래그 재배치 모션(기울기·점선 슬롯·키보드) (P4)
│   ├── tests/browser-selftest.html    브라우저 자가 검증 (수동 1회 실행)
│   ├── tests/bento-selftest.html      P4 벤토 오늘 보기 · 모션 실브라우저 자가 검증 (54검사)
│   ├── tests/preview-frame.html       QA·스크린샷용 크기 지정 iframe 미리보기 (?w=1440&h=900&view=today)
│   ├── assets/fonts/                  Pretendard 4종 (로컬)
│   └── README.md                      실행 방법 + React+TS+Vite+React Flow 전환 가이드
└── verification/
    ├── run_logic_tests.py + logic_tests.js   QuickJS 자동 검증 (454검사 — P0/P1/P2 v2 좌측 3블록·인라인 편집·JSON 백업·동기화·로컬 AI 질문·미니멀 시드·P3 moveSubtask/분기 위치/핀치 계산·P4 벤토 모델/카드 순서/원클릭 패치 포함)
    ├── run_static_checks.py                  구조·문법·DOM id·대비·P0/P1/P2 v2·P3 터치/분기/드래그·P4 벤토/모션 요소 실측 (233검사 + 67쌍)
    ├── run_dom_smoke.py + dom_stub.js        가짜 DOM 스텁 스모크 (51스텝, 실제 브라우저 아님)
    ├── logic_test_report.json · static_check_report.json · contrast_report.json · dom_smoke_report.json
    └── .pylib/                               quickjs 1.19.4 (테스트 전용 소형 의존성)
```

## 3분 실행

```bash
# 1) 프로토타입
cd /workspace/life-os-v3/prototype && python3 -m http.server 8080
#    → 브라우저 http://localhost:8080/  (반드시 http, file:// 금지)
#    → http://localhost:8080/tests/browser-selftest.html 에서 [검증 실행] 권장

# 2) 자동 검증 재현
cd /workspace/life-os-v3
python3 verification/run_logic_tests.py
python3 verification/run_static_checks.py
python3 verification/run_dom_smoke.py
```

## 검증 결과 요약 (P4 실행 — 2026-12-27; 아래 P3 표는 이력, 최신 수치는 `docs/PPLAN-HANDOVER-LOG.md` 17.5 참고)

| 구분 | 결과 |
|---|---|
| 로직 자동 검증 (`run_logic_tests.py`, QuickJS) | **398 / 398 통과** (기존 361 + P3 `moveSubtask`·분기 위치·`computePinchView` 37) |
| 정적 검사 (`run_static_checks.py`) | **201 / 201 통과** (파일·참조, JS 문법 파싱, import/export 대조, DOM id 대조, v3 요구사항, P0/P1/P2/P2 v2·P3 요소, 로컬 AI 요소) |
| WCAG 2.1 대비 실측 | **54 / 54 통과** (본문 16.14:1, 노드 경계/캔버스 3.53:1, P2 연결선 3종 + P2 v2 날짜 배지·진행률 바·완료 취소선 + P3 하위 작업 행·분기 버튼·삽입선 쌍 포함) |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **51 / 51 통과** — 실제 브라우저가 아니라 querySelector·이벤트를 가짜 객체로 바꿔 모듈 초기화·렌더 함수·P0/P1/P2/P2 v2/P3 경로에 예외가 없는지만 확인 |
| 실제 Supabase `memos` 쓰기/읽기/삭제(테스트 행 1건, 즉시 삭제) | 확인됨 — 별도 SQL 없이 기존 테이블 재사용 가능. Realtime 2기기 수신은 수동 확인 필요 |
| 브라우저 자가 검증 (`browser-selftest.html`) | P3 는 `NYUNYU004/daily-memo` Pages 미리보기에서 원격 브라우저로 실행(16.7 참고) — 결과는 핸드오버 로그에 기록 |
| 렌더 스크린샷 검수(1920×1080·1440×900·1280×800·390px) · PC↔모바일 2기기 실시간 동기화 | **미실행(수동 필요)** — 수동 체크리스트는 `docs/USABILITY-VERIFICATION.md` 4장 + `docs/PPLAN-HANDOVER-LOG.md` 6장·10장 |

> 자동 검증(로직 398·정적 201·대비 54·스텁 스모크 51)은 **실제 DOM 레이아웃·실제 IndexedDB·포인터 제스처·시각 렌더링·실제 Supabase Realtime**을 다루지 못합니다(스텁 스모크는 가짜 DOM, 동기화 단위 테스트는 모의 백엔드). 그 항목들은 "확인됨"으로 적지 않고 수동 필요로 분리했습니다.

## 최신: PLAN.P 2차 디자인·UX 디벨롭 (2026-12-28, `docs/PPLAN-HANDOVER-LOG.md` 21장)

| 구분 | 결과 |
|---|---|
| 로직 자동 검증 (`run_logic_tests.py`) | **583 / 583 통과** (기존 550 + 2차 순수 로직 33) |
| 정적 검사 (`run_static_checks.py`) | **287 / 287 통과** (2차 정적 19개 추가, 기존 9개 2차 기준 갱신) |
| WCAG 2.1 대비 실측 | **56 / 56 통과** |
| DOM 스텁 스모크 (`run_dom_smoke.py`) | **53 / 53 통과** |
| 실브라우저 자가검증 (`prototype/tests/v2-selftest.html`, 원격 Chrome) | **152 / 152 통과** — 27절 필수 시나리오 전체 |

주요 변경: 전체 타이포그래피 확대 + 사용자 글자 크기 4단계, 자동 정렬 계층·격자 재작성(줌 유지), Shared Trunk 연결선, 오늘 보기 리뉴얼(가로형 요약 스트립·자유 배치 위젯 가로/세로/모서리 리사이즈·한 번에 1개 질문), 노드 외부 `+` 버튼·빈 캔버스 우클릭 메뉴, 프로젝트 접기·펼치기, 완료 표시 3단계, 제목 즉시 편집, Focus Navigation + 순간 글로우, 복사·붙여넣기·외부 텍스트 붙여넣기, 드래그 연결 변경, 캔버스 보기 필터, Semantic Zoom, 빠른 편집 메뉴, 스냅 가이드, 표준 PC 단축키, 마지막 화면 복원, 저장·동기화 상태 표시. DB 변경 없음(설정 필드 추가만, 기존 데이터·동기화 비파괴 호환).
