# PPLAN(피플랜) — 벤치마킹 · UX/UI 재설계 · 인터랙티브 프로토타입

> 최신 브라우저 검증 결과와 확인 범위는 [BROWSER-REVIEW.md](BROWSER-REVIEW.md)를 참고하세요. 기존 문서의 2026-12-24 검증 결과는 ZIP 제작 당시 기록입니다.
>
> **PPLAN 전환 맥락**: 이 저장소는 리스트 + 무한 캔버스 개인 작업 도구 **Life OS v3.0** 설계·프로토타입을 **피플랜(PPLAN)**으로 전환한 결과입니다(**P0 고도화** + **P1 고도화** + **P2 미니멀 UI 개편** + **P2 v2 좌측 3블록 개편**). 기존 Life OS v3.0 설계·벤치마킹·검증 이력(`docs/` 각 문서)은 보존하고, P0/P1/P2 결정·변경·PR·테스트 결과는 [`docs/PPLAN-HANDOVER-LOG.md`](docs/PPLAN-HANDOVER-LOG.md)에 이어서 기록합니다. 최상위 기획 기준은 [`docs/PPLAN-CORE-PRINCIPLES.md`](docs/PPLAN-CORE-PRINCIPLES.md)(사용자 원문 01~15)입니다. IndexedDB `life-os-v3-db`/`life-os-v3` 와 데이터 버전(3)은 기존 사용자 데이터 호환을 위해 유지합니다.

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
| 데이터 모델 | 단일 `itemId`, 3종 엣지, leaf 진행률, 노드 제거 vs 데이터 삭제 — `docs/DATA-MODEL-SYNC.md` |
| 인터랙티브 프로토타입 | 빌드 없이 실행되는 ES 모듈 웹앱 + IndexedDB 영구 저장 — [`prototype/`](./prototype/README.md) |
| 자동 검증 | QuickJS 로직 337검사 · 정적 176검사 · 대비 48쌍 · 가짜 DOM 스텁 스모크 43스텝 전부 통과 — `verification/` |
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
│   ├── tests/browser-selftest.html    브라우저 자가 검증 (수동 1회 실행)
│   ├── assets/fonts/                  Pretendard 4종 (로컬)
│   └── README.md                      실행 방법 + React+TS+Vite+React Flow 전환 가이드
└── verification/
    ├── run_logic_tests.py + logic_tests.js   QuickJS 자동 검증 (337검사 — P0/P1/P2 v2 좌측 3블록·인라인 편집·JSON 백업·동기화·로컬 AI 질문·미니멀 시드 포함)
    ├── run_static_checks.py                  구조·문법·DOM id·대비·P0/P1/P2 v2·로컬 AI 요소 실측 (176검사 + 48쌍)
    ├── run_dom_smoke.py + dom_stub.js        가짜 DOM 스텁 스모크 (43스텝, 실제 브라우저 아님)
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

## 검증 결과 요약 (P2 v2 실행 — 2026-12-25)

| 구분 | 결과 |
|---|---|
| 로직 자동 검증 (`run_logic_tests.py`, QuickJS) | **337 / 337 통과** (기존 309 + P2 v2 3블록·날짜 배지·제자리 취소선 28) |
| 정적 검사 (`run_static_checks.py`) | **176 / 176 통과** (파일·참조, JS 문법 파싱, import/export 대조, DOM id 대조, v3 요구사항, P0/P1/P2/P2 v2 요소, 로컬 AI 요소) |
| WCAG 2.1 대비 실측 | **48 / 48 통과** (본문 16.14:1, 노드 경계/캔버스 3.53:1, P2 연결선 3종 + P2 v2 날짜 배지·진행률 바·완료 취소선 쌍 포함) |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **43 / 43 통과** — 실제 브라우저가 아니라 querySelector·이벤트를 가짜 객체로 바꿔 모듈 초기화·렌더 함수·P0/P1/P2/P2 v2 경로에 예외가 없는지만 확인 |
| 실제 Supabase `memos` 쓰기/읽기/삭제(테스트 행 1건, 즉시 삭제) | 확인됨 — 별도 SQL 없이 기존 테이블 재사용 가능. Realtime 2기기 수신은 수동 확인 필요 |
| 브라우저 자가 검증 (`browser-selftest.html`) | **미실행(수동 필요)** — 이 컨테이너에는 Node/브라우저가 없고, 원격 Chrome 은 localhost 에 접근할 수 없음 |
| 렌더 스크린샷 검수(1920×1080·1440×900·1280×800·390px) · PC↔모바일 2기기 실시간 동기화 | **미실행(수동 필요)** — 수동 체크리스트는 `docs/USABILITY-VERIFICATION.md` 4장 + `docs/PPLAN-HANDOVER-LOG.md` 6장·10장 |

> 자동 검증(로직 337·정적 176·대비 48·스텁 스모크 43)은 **실제 DOM 레이아웃·실제 IndexedDB·포인터 제스처·시각 렌더링·실제 Supabase Realtime**을 다루지 못합니다(스텁 스모크는 가짜 DOM, 동기화 단위 테스트는 모의 백엔드). 그 항목들은 "확인됨"으로 적지 않고 수동 필요로 분리했습니다.
