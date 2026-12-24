# Life OS v3.0 — 벤치마킹 · UX/UI 재설계 · 인터랙티브 프로토타입

> 최신 브라우저 검증 결과와 확인 범위는 [BROWSER-REVIEW.md](BROWSER-REVIEW.md)를 참고하세요. 기존 문서의 2026-12-24 검증 결과는 ZIP 제작 당시 기록입니다.

한국 사용자·1인 기획자를 위한 **리스트 + 무한 캔버스** 개인 작업 도구(Life OS) v3.0 산출물입니다.
v1.0(`/workspace/life-os-design/`)과 v2.0(`/workspace/life-os-v2/`)은 비교 기준으로 **수정·삭제하지 않고 그대로 보존**했습니다.
운영 배포, GitHub 저장소 변경, 유료 외부 API 연결은 하지 않았습니다.

## 한눈에

| 항목 | 내용 |
|---|---|
| 경쟁 벤치마킹 | Tree Todo List(최우선·데모 직접 조작) + PerspecTask · Ayoa · Tiimo · todo mate · TimeTree — `docs/COMPETITIVE-BENCHMARK.md` |
| UX/UI 설계 | 상단바 + 좌측 22% 고정 리스트 + 우측 78~100% 무한 캔버스, 차콜·그래파이트+보라 다크모드, 390px 모바일 전용 — `docs/LIFE-OS-V3-SPEC.md` |
| 데이터 모델 | 단일 `itemId`, 3종 엣지, leaf 진행률, 노드 제거 vs 데이터 삭제 — `docs/DATA-MODEL-SYNC.md` |
| 인터랙티브 프로토타입 | 빌드 없이 실행되는 ES 모듈 웹앱 + IndexedDB 영구 저장 — [`prototype/`](./prototype/README.md) |
| 자동 검증 | QuickJS 로직 140검사 · 정적 84검사 · 대비 29쌍 · 가짜 DOM 스텁 스모크 25스텝 전부 통과 — `verification/` |
| 정직성 구분 | 실제 구현 vs 규칙 기반 시뮬레이션 — `docs/IMPLEMENTATION-VS-SIMULATION.md` · 검증 결과/수동 체크리스트 — `docs/USABILITY-VERIFICATION.md` |

## 폴더 구조

```
life-os-v3/
├── README.md                          (이 문서)
├── docs/
│   ├── COMPETITIVE-BENCHMARK.md       경쟁 6개 서비스 분석 (직접 확인/공식 문서/미확인 3단 구분, 2026-12-24)
│   ├── LIFE-OS-V3-SPEC.md             최종 UX/UI 설계서
│   ├── v2-TO-v3-CHANGES.md            v2.0 대비 변경 사항
│   ├── DATA-MODEL-SYNC.md             데이터 모델·동기화·진행률·엣지·Undo·질문 상태 머신
│   ├── IMPLEMENTATION-VS-SIMULATION.md 실제 구현 vs 규칙 기반 시뮬레이션 구분표
│   └── USABILITY-VERIFICATION.md      11개 검증 시나리오 결과 + 수동 체크리스트 + 한계
├── prototype/
│   ├── index.html · styles.css        PC 앱 셸 + 모바일 뷰 + 오버레이, 차콜+보라 다크 테마
│   ├── src/store.js                   상태 저장소(모델·진행률·엣지·자동배치·Undo·시드/프리셋·IndexedDB)
│   ├── src/nlp.js                     한국어 자연어 입력 (규칙 기반 시뮬레이션)
│   ├── src/canvas.js                  무한 캔버스 (노드/엣지/그룹/미니맵/줌·팬/드래그/연결)
│   ├── src/mobile.js                  390px 전용 뷰
│   ├── src/app.js                     상단바·리스트·검색·AI 알림센터·설정 배선
│   ├── tests/browser-selftest.html    브라우저 자가 검증 (수동 1회 실행)
│   ├── assets/fonts/                  Pretendard 4종 (로컬)
│   └── README.md                      실행 방법 + React+TS+Vite+React Flow 전환 가이드
└── verification/
    ├── run_logic_tests.py + logic_tests.js   QuickJS 자동 검증 (140검사)
    ├── run_static_checks.py                  구조·문법·DOM id·대비 실측 (84검사 + 29쌍)
    ├── run_dom_smoke.py + dom_stub.js        가짜 DOM 스텁 스모크 (25스텝, 실제 브라우저 아님)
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

## 검증 결과 요약 (2026-12-24 실행)

| 구분 | 결과 |
|---|---|
| 로직 자동 검증 (`run_logic_tests.py`, QuickJS) | **140 / 140 통과** (노드 참조·엣지 검증·진행률·자동배치·자연어 5문장+날짜·질문 보류·Undo/Redo·직렬화 라운드트립·50/100 프리셋) |
| 정적 검사 (`run_static_checks.py`) | **84 / 84 통과** (파일·참조, JS 문법 파싱, import/export 대조, DOM id 대조, v3 요구사항) |
| WCAG 2.1 대비 실측 | **29 / 29 통과** (본문 16.14:1, 노드 경계/캔버스 3.53:1 등) |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **25 / 25 통과** — 실제 브라우저가 아니라 querySelector·이벤트를 가짜 객체로 바꿔 모듈 초기화·렌더 함수·자연어 반영·프리셋 교체·Undo 경로에 예외가 없는지만 확인 |
| 브라우저 자가 검증 (`browser-selftest.html`) | **미실행(수동 필요)** — 이 컨테이너에는 Node/브라우저가 없고, 원격 Chrome 은 localhost 에 접근할 수 없음 |
| 렌더 스크린샷 검수(1920×1080·1440×900·1280×800·390px) | **미실행(수동 필요)** — 수동 체크리스트는 `docs/USABILITY-VERIFICATION.md` 4장 |

> 자동 검증(로직 140·정적 84·대비 29·스텁 스모크 25)은 **실제 DOM 레이아웃·실제 IndexedDB·포인터 제스처·시각 렌더링**을 다루지 못합니다(스텁 스모크는 가짜 DOM 입니다). 그 항목들은 "확인됨"으로 적지 않고 수동 필요로 분리했습니다.
