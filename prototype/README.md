# PPLAN(피플랜) — 인터랙티브 프로토타입 (빌드 없이 바로 실행)

> **무엇인가**: 리스트 + 무한 캔버스 구조의 개인용 **PPLAN(피플랜)** 프로토타입(Life OS v3.0 기반, P0 요약 스트립·인라인 편집 + P1 제목·메모·지난 마감·JSON 백업·실시간 동기화 반영).
> 브라우저 네이티브 ES 모듈·IndexedDB 만 사용하며 **빌드 도구가 필요 없습니다** (Node.js/npm/Vite 불필요).
> 이 컨테이너에 Node.js 가 없어서 이렇게 만들었고, 향후 운영 이관을 위한 React+TS+Vite+React Flow 전환 가이드는 아래 8장에 있습니다.
> P0/P1 변경·결정 이력은 [`../docs/PPLAN-HANDOVER-LOG.md`](../docs/PPLAN-HANDOVER-LOG.md) 참고.

---

## 1. 실행 방법

```bash
cd /workspace/life-os-v3/prototype
python3 -m http.server 8080
# 브라우저에서 http://localhost:8080/ 열기
```

- **반드시 `http://localhost` 로 여세요.** `file://` 은 Chrome 이 IndexedDB 를 막아 새로고침 유지가 동작하지 않습니다.
- 외부 CDN·유료 API·네트워크 요청은 동기화 코드를 연결할 때만 사용합니다(Supabase REST/Realtime + supabase-js CDN). **동기화 코드가 없으면** IndexedDB·로컬 JSON Export/Import 만 쓰고 외부 요청은 전혀 없습니다(폰트 Pretendard 4종도 로컬 파일).
- 원격(서버) 브라우저에서 렌더링을 자동 캡처하지 못했으므로, 첫 실행 후 **`tests/browser-selftest.html`** 을 한 번 열어 `[검증 실행]` 을 권장합니다.

### 브라우저 자가 검증 (수동 1회)

```
http://localhost:8080/tests/browser-selftest.html
```

iframe 으로 실제 앱을 띄워 DOM·IndexedDB·자연어 폼·질문 팝업·모바일 전환·새로고침 유지를 실제 브라우저에서 실행해 PASS/FAIL 을 표시합니다.
(원격 브라우저가 localhost 에 못 붙어 이 자가 검증 페이지 자체는 자동화로 실행하지 못했습니다 — `docs/USABILITY-VERIFICATION.md` 에 미실행 항목으로 기록)

### 순수 로직 자동 검증 (터미널에서 실행 가능)

```bash
cd /workspace/life-os-v3
python3 verification/run_logic_tests.py     # store.js + nlp.js + sync.js (QuickJS, 398개 검사)
python3 verification/run_static_checks.py   # 구조·문법·DOM id·WCAG 대비·P0/P1/P2/P3 요소 실측 (201개 + 54쌍)
python3 verification/run_dom_smoke.py       # 가짜 DOM 스텁 스모크 51스텝 (실제 브라우저 아님 — 초기화·렌더 경로 예외 확인용)
```

- `verification/run_logic_tests.py` 는 처음 실행 시 `verification/.pylib` 에 `quickjs==1.19.4`(수MB)만 자동 설치합니다. 네트워크가 없으면 이미 프로젝트 안에 설치된 `.pylib` 를 그대로 씁니다.
- 결과: `verification/logic_test_report.json`, `verification/static_check_report.json`, `verification/contrast_report.json`, `verification/dom_smoke_report.json`
- `run_dom_smoke.py` 는 querySelector·이벤트·canvas ctx 를 가짜 객체로 바꿔 `app.js`·`canvas.js`·`mobile.js` 가 예외 없이 렌더되는지만 확인합니다. **레이아웃·실제 이벤트·IndexedDB 는 검증하지 못하므로** `tests/browser-selftest.html` 수동 실행이 필요합니다.

---

## 2. 파일 구조

```
prototype/
├── index.html                  PC 앱 셸 (상단바·좌측 리스트·캔버스·모바일 뷰·오버레이 마크업)
├── styles.css                  차콜/그래파이트 + 보라 다크 테마 (WCAG AA 실측 통과, contrast_report.json)
├── src/
│   ├── store.js                단일 상태 저장소: 데이터 모델·진행률(leaf)·요약 카운트·속성 편집·엣지 검증·자동배치·Undo/Redo·시드/프리셋·IndexedDB 어댑터
│   ├── nlp.js                  한국어 자연어 입력 (규칙 기반 시뮬레이션) + Intent 적용/확인 대기
│   ├── canvas.js               무한 캔버스: 노드/엣지(SVG)·그룹·미니맵·줌/팬·드래그·연결 드래그·키보드
│   ├── mobile.js               390px 전용 뷰 (캔버스 축소 없음, 첫 화면 요약 스트립 + 활성 섹션 표시)
│   ├── app.js                  배선: 상단바·NLP 입력·통합 검색·AI 알림센터·질문함·설정·요약 스트립·인라인 편집·JSON 백업·동기화 배지·좌측 리스트·키보드
│   └── sync.js                 PC↔모바일 실시간 동기화 (선택형·로컬 우선 — 기존 Supabase memos 테이블 재사용, 코드/직렬화/에코·충돌 규칙) (P1)
├── assets/fonts/               Pretendard Regular/Medium/SemiBold/Bold (OFL, v2 빌드에서 복사)
└── tests/browser-selftest.html 브라우저 자가 검증 (수동 실행)
```

---

## 3. 구현된 기능 (실제 동작)

| 영역 | 내용 |
|---|---|
| **저장** | IndexedDB `life-os-v3-db` / object store `kv` / key `life-os-v3` (버전 3, Life OS v3.0 호환 키 유지). 변경 후 120ms 디바운스 저장. 새로고침 시 노드·위치(뷰 포함)·체크·메모·질문·원문·**인라인 속성 변경** 모두 복원. 설정 ⚙ 에 **50개 / 100개 데모 프리셋**, **초기화(기본 데이터)**, **PC/모바일 390px 전환** |
| **P0 요약 스트립** | PC 좌측 상단 컴팩트 칩 4개(`오늘`·`마감 임박`·`진행 프로젝트`·`미완료/보류`) — 클릭 시 해당 필터로 집중. 모바일 390px 첫 화면 빠른 입력 바로 아래 `오늘`·`마감`·`프로젝트`·`보류·질문` 스트립 |
| **P0 인라인 속성 편집** | 리스트 행 `✎` · 캔버스 노드 `✎` · 모바일 행 `✎` → 공용 경량 패널에서 **카테고리(8종)·상태(5종)·실행 예정일·마감일·중요**를 1~2클릭 수정. `updateItemProperties` 단일 경로로 Undo/Redo·IndexedDB 저장·목록/캔버스/모바일/진행률(선택/보관/취소 제외) 즉시 동기화 |
| **P1 인라인 제목·메모** | 같은 패널에서 **제목**(Enter/blur, 공백 거부·trim) 과 **메모**(textarea, 기존 `memo` 필드) 도 수정. 더블클릭 rename 은 그대로 유지 |
| **P1 캔버스 배지·연결 UX** | 노드 본문에 **카테고리 배지**(8종, WCAG 통과 토큰). 연결 드래그 시 시작 노드(`connect-source`)·대상 노드(`connect-target`) 하이라이트 + 하단 안내바(취소 버튼). `Esc` / 취소 버튼 / 시작 노드에 놓기로 취소 |
| **P1 지난 마감·모바일 활성** | 요약 스트립에 `지난 마감`(overdue) 칩 추가(`getSummaryCounts`/`filterItemsBySummary` 단일 출처, `dueSoon` 은 오늘~3일 내로 분리). 모바일 `.m-summary` 칩에 현재 활성 섹션 표시(`active`/`aria-pressed`) |
| **P1 JSON 백업·복원** | 설정 ⚙ → **JSON 내보내기**(`pplan-backup-YYYYMMDD-HHmm.json`, items·edges·questions·settings·canvas 포함) / **JSON 가져오기**(스키마·버전·필수 배열·항목/연결 검증 통과 시에만 확인 모달 후 적용, 실패는 오류 토스트·기존 데이터 보존, Undo 1단계·즉시 저장) |
| **P1 실시간 동기화** | 상단 우측 상태 배지(`오프라인`/`연결 중…`/`연결됨`/`동기화 중…`) → `새 동기화 코드 생성`·`동기화 링크 복사`(`#sync=<code>`)·코드 입력 연결. 동기화 코드가 있을 때만 Supabase `memos` 테이블 재사용(공개 anon 키, `pplan_doc:<code>`/`pplan:<code>` 격리)으로 upsert + `postgres_changes` Realtime + 4초 폴링 폴백. IndexedDB 가 1차 저장소이며 에코 무시·문서 단위 LWW |
| **상단바** | 자연어 통합 입력(Enter) + `?` 예시 모달 · 통합 검색(`Ctrl+K`, 검색 결과 클릭 시 리스트/캔버스 선택, 결과 없으면 Enter 로 자연어 처리) · AI 알림 벨(배지=지금 도래하는 질문 수, 팝업: 지금 질문 1개 + 질문함) · 설정 ⚙ |
| **좌측 리스트 (P2 v2 3블록)** | 기본 **22%**, 드래그 리사이저(16–42%), `«`/`»` 접기·펼치기(접으면 캔버스 100%). **① `할 일`**(일반 할 일 + 일정 통합, 날짜 배지 `오늘`·`D-2`·`12/27`·`지남 12/20` 로만 강조) · **② `프로젝트`**(구분선 + 카드 컨테이너 · 진행률 바 · 하위 작업 트리) · **③ `메모 · 장보기`**(맨 아래 별도 블록). **0건 블록은 숨김**. **완료 항목은 제자리 취소선(2A)** — 사라지거나 `완료` 섹션으로 이동하지 않음. **36px 행**: 체크박스·제목(더블클릭 수정)·중요 ★·날짜 배지·`✎`(속성 편집)·`⤢`(캔버스에 올리기). 행 자체를 캔버스로 드래그 |
| **무한 캔버스** | 노드 자유 이동, 🔒 위치 고정, `▾` 접기, Shift/Ctrl+클릭 다중 선택, 드래그로 함께 이동, `▣ 그룹`(그룹 접기/해제), **자동 정렬**(manual/locked 노드 존중), Undo/Redo(`Ctrl+Z` / `Ctrl+Y`), 줌(휠 커서 기준, `+`/`-`/`0`), 팬(빈 곳 드래그, 방향키), 화면 맞춤(`1`/⤢), **미니맵**(클릭 이동, `M` 토글) |
| **노드 ↔ 데이터** | 노드는 `itemId` 참조(복제 없음). 같은 항목을 다시 끌어오면 새 노드 대신 기존 노드 선택. 노드에서 **하위 작업 추가**(Enter 연속), 하위 체크 즉시 진행률 재계산·상위 자동 완료, 메모 → `↗ 할 일로 전환` |
| **P3 트리 투두 조작·터치** | 모바일(PC모드 포함) **터치 드래그·패닝·핀치줌**: `touch-action: none`, 활성 포인터(`pointerId`) 추적, `setPointerCapture`, `pointercancel` 시 되돌림, 두 손가락 핀치줌+팬, `.port-out::after` 36px 히트박스. **빈 캔버스 더블클릭 / `N` / `＋ 새 노드`** → 제목 → Enter → 첫 하위 작업 → Enter 연속 추가. 하위 작업 행 **`＋` 분기**(부모 오른쪽 빈 자리에 연결 유지된 독립 자식 노드) · **왼쪽 그립 드래그**(같은 노드 순서 변경·다른 노드로 이동). 다크모드 유지 + 둥근 하위 작업 행·여백·보조 아이콘 hover/선택 노출 |
| **연결선** | 노드 오른쪽 점(`port-out`)을 드래그 → 다른 노드에 드롭하면 현재 선택된 유형으로 연결, **빈 공간에 드롭하면 새 노드 생성 + 연결**. 노드 클릭 → 엣지 메뉴에서 유형 전환(`관련 정보`/`상위·하위`/`선행·후속`)·삭제. 중복·자기연결·순환(상위·하위/선행·후속) 차단. **진행률은 `상위·하위`만 반영**. **화살표(마커) 없음** — 1.5px 은은한 곡선만(P2 v2) |
| **캔버스 제거 vs 데이터 삭제** | `Delete` / `⊖ 캔버스에서 제거` = 캔버스 노드만 제거(항목·엣지 데이터 유지, 리스트에 남음). `Shift+Delete` / `🗑 데이터 삭제` = 확인 모달 후 item·엣지·노드 영구 삭제(Undo 가능) |
| **한국어 자연어** | 6장 표 참고. 중복/삭제/모호한 변경은 **확인 모달**을 거치며, 한 번의 입력에서 생긴 여러 변경은 **Undo 1단계**로 묶임. 원문은 `rawCaptures` 와 각 항목 `rawText` 에 보존 |
| **AI 알림센터** | 벨 클릭 → **한 번에 1개 질문** + 질문함. 보류 6옵션(1시간/3시간/내일 09:00/직접 지정/알림 없이 보관/다시 묻지 않기), 알림 방식 3종(앱 내/푸시/이메일 요약 — 발송은 시뮬레이션). 질문 보류는 할 일 `dueAt` 과 독립 |
| **모바일 390px** | `⚙ → 모바일 390px 보기` 또는 창 폭 ≤768px 에서 자동. 상단 자연어 입력, AI 질문 카드(선택지·1시간/내일/보관), 오늘 일정·할 일, 다가오는 마감, 프로젝트(실제 하위 작업 바로 노출+진행률), 장보기, 기타 할 일, 메모, 하단 탭(오늘/프로젝트/장보기/알림/검색) |

### 단축키 요약

| 키 | 동작 |
|---|---|
| `Ctrl/⌘+K` | 통합 검색 |
| `Ctrl/⌘+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | 실행 취소 / 다시 실행 |
| `N` | 새 노드(화면 가운데) |
| `Delete` / `Shift+Delete` | 캔버스에서 노드 제거 / 데이터 영구 삭제(확인) |
| `L` / `C`(또는 `E`) / `Ctrl+G` | 선택 노드 고정 / 접기·펼치기 / 그룹화 |
| `0` / `1` / `2` / `+` / `-` | 100% / 화면 맞춤 / 선택으로 / 확대 / 축소 |
| `M` / `G` / `Space`+드래그 | 미니맵 / 그리드 / 임시 팬 |
| 방향키 | 캔버스 화면을 해당 방향으로 80px 이동 |
| `?` | 자연어 입력 예시 |
| `Esc` | 선택 해제 · 필터 해제 · 모달 닫기 |

> 참고: `G` 는 캔버스에서 그리드(배경 점) 표시를 끄는 키로만 연결되어 있습니다(배경은 CSS 그리드).

---

## 4. 할 일 50 / 100개 부하 테스트 방법

1. 상단 ⚙ → **50개 데모 불러오기** 또는 **100개 데모 불러오기** → 확인 모달 → 교체(Undo 가능).
2. 좌측 리스트 스크롤(얇은 행·섹션 접기), 프로젝트 펼침, 캔버스 자동 정렬(▦)·화면 맞춤(⤢)·미니맵, 통합 검색을 확인합니다.
3. **초기화 (기본 데이터로)** → 기본 시드로 복귀.

프리셋은 결정적(같은 항목 제목)으로 생성되며, 100개 프리셋에서도 캔버스 노드는 24개 이하로 제한해 캔버스 가독성을 지킵니다.

---

## 5. 자연어 입력 예시 (규칙 기반 시뮬레이션 ⚠️ 실제 LLM 아님)

| 입력 | 결과 |
|---|---|
| `아 맞다 담주에 홈택스 확인해야 하고 쌀 떨어짐. 온누리맵 지도 오류는 급한 거 아니야.` | 3건으로 분리 저장: `홈택스 확인`(실행 예정 2026-12-28) / `쌀 사기`(장보기) / `온누리맵 지도 오류`(비급함·메모). 원문 보존. `실행 취소` 1번으로 3건 모두 되돌림 |
| `쌀 샀어` | 기존 장보기 `쌀` 항목 완료 |
| `지도 오류 내일로 미뤄줘` | 기존 `온누리맵 지도 오류` 의 **실행 예정일만** 내일로 변경(마감일·알림 시점 유지) |
| `이번 주에 뭐 해야 하지?` | 이번 주(월~일) 작업 필터 적용(목록 상단 배너, ✕ 로 해제) |
| `아까 적은 디자인 아이디어 보여줘` | 메모 검색 필터(제목·메모에서 `디자인 아이디어`) |
| `내일까지 세금 신고해야 해` | 마감일(`dueAt`)=내일, 실행 예정일 없음 |
| `치과 예약 모레 오전 9시에 알려줘` | 알림 시점(`remindAt`)=모레 09:00, 실행 예정일 없음 |
| 같은 문장 재입력 / `홈택스 확인 지워줘` | 자동 적용하지 않고 확인 모달(중복 / 삭제 / 후보 선택) |

날짜: `오늘 · 내일/낼 · 모레 · 글피 · 다음 주/담주 · 이번 주 · 월말 · 주말 · N일 뒤 · N주 뒤 · N월 N일 · N/M · 요일`

---

## 6. 데이터 모델 요약 (자세한 내용: `docs/DATA-MODEL-SYNC.md`)

```
items[itemId]  = { id, type: task|note|event, title, memo, status: todo|done|optional|archived|cancelled,
                   important, category, scheduledAt(YYYY-MM-DD), dueAt(YYYY-MM-DD), remindAt(ISO),
                   createdAt, updatedAt, completedAt, source, rawText, autoDone }
edges[]        = { id, from, to, type: related|parent_child|sequence }     // parent_child: from=상위 → to=하위
canvas.nodes[nodeId] = { id, itemId, x, y, locked, manual, collapsed, groupId }
canvas.groups[] = { id, title, nodeIds[], collapsed }
questions[]    = { id, text, hint, choices[], linkedItemId, status: open|snoozed|archived|dismissed|answered,
                   snoozeUntil, remindMode: inapp|push|email, answer, remindAt }
rawCaptures[]  = { id, text, at, summary }
settings       = { leftWidthPct: 22, leftCollapsed, mobilePreview, activeFilter }
```

- **진행률**: `parent_child` 로 이어진 말단(leaf) 작업만 분모/분자에 포함. `optional/archived/cancelled` 는 분모에서 제외, 모두 제외면 `집계 제외(pct=null)`. 중간 단계의 상태는 직접 집계하지 않음. 모든 leaf 가 완료되면 상위는 `autoDone` 으로 자동 완료(하나라도 풀리면 자동 해제).
- **캔버스 노드 제거 ≠ 데이터 삭제**: `removeNodeFromCanvas` 는 배치만 제거, `deleteItems` 는 데이터·엣지·노드 영구 삭제.

---

## 7. 알려진 한계 (정직 고지)

- 자연어 해석은 **정규식·사전 기반 규칙 시뮬레이션**입니다. 조사·어순 변형이나 복합 의도에는 약합니다.
- P1에서 추가된 인라인 제목·메모, 캔버스 배지·연결 취소 UX, 지난 마감 칩, JSON 백업/복원, 실시간 동기화는 자동 검증(로직 398·정적 201·대비 54·스텁 스모크 51)을 통과했지만, 실제 브라우저 렌더·실제 Supabase Realtime 2기기 수신·파일 다운로드/업로드 대화상자는 이 컨테이너에서 확인하지 못했습니다(수동 체크리스트: `../docs/PPLAN-HANDOVER-LOG.md` 10장).
- AI 질문 생성은 시드 3개 + 규칙(템플릿)이며 실제 인터뷰 엔진이 아닙니다. 푸시·이메일 알림 발송은 **일어나지 않습니다**(선택값만 저장).
- 노드의 `port-out` 드래그는 포인터 이벤트 기반이며, 터치 기기에서는 길게 누르기 없이 바로 드래그됩니다(모바일 뷰에서는 캔버스 미제공).
- IndexedDB 가 1차 저장소입니다. 다른 기기와의 실시간 동기화는 **동기화 코드를 연결했을 때만** 동작하며, 충돌 해결은 문서 단위 last-write-wins 입니다(필드 병합 아님, 기기 간 시계 오차 영향 가능). 공개 anon 키 + 동기화 코드 방식이라 **코드를 아는 사람은 그 방을 읽고 쓸 수 있으므로** 민감 정보 저장에 쓰지 마세요. `file://` 에서는 IndexedDB 가 막힐 수 있습니다.
- **원격 브라우저가 localhost 에 접근할 수 없어** 실제 렌더링 스크린샷·드래그 제스처 자동 검증은 수행하지 못했습니다. 대신 순수 로직(QuickJS 398검사)·정적 검사(문법/ID/대비)·가짜 DOM 스모크(51스텝)를 자동화했고, 나머지는 `tests/browser-selftest.html` 로 수동 확인하도록 남겨 두었습니다.

---

## 8. Codex용 전환 가이드 — React + TypeScript + Vite + React Flow

현재 프로토타입의 구조를 그대로 옮길 수 있게 모듈별로 대응시켜 두었습니다.

### 8.1 프로젝트 세팅

```bash
npm create vite@latest life-os-v3-app -- --template react-ts
cd life-os-v3-app
npm i @xyflow/react zustand idb nanoid
npm i -D tailwindcss @tailwindcss/vite vitest @testing-library/react
```

```
src/
├── app/App.tsx                      ← app.js (Topbar / Workspace / MobileShell / Overlays)
├── features/
│   ├── store/
│   │   ├── model.ts                 ← store.js 의 타입·순수 함수 (progress, edges, layout, seed)
│   │   ├── useLifeOS.ts             ← zustand store (state + actions + undo/redo)
│   │   └── persistence.ts           ← idb (life-os-v3-db / kv / life-os-v3) 구독 저장
│   ├── nlp/
│   │   ├── parse.ts                 ← nlp.js (parseKoreanInput / parseWhen / intent)
│   │   ├── apply.ts                 ← applyParsedInput / confirmPending
│   │   └── llmAdapter.ts            ← createLLMAdapterStub 자리에 실제 LLM 어댑터
│   ├── list/ListPanel.tsx           ← renderLeft (가상 스크롤: @tanstack/react-virtual 권장)
│   ├── canvas/
│   │   ├── CanvasWorkspace.tsx      ← @xyflow/react <ReactFlow>
│   │   ├── TaskNode.tsx             ← 노드 카드 (data: itemId → useLifeOS selector)
│   │   ├── GroupNode.tsx            ← 그룹(subflow 또는 parentId 자식 노드)
│   │   └── edges.ts                 ← related/parent_child/sequence 스타일
│   ├── questions/QuestionCenter.tsx ← AI 알림센터·질문함
│   ├── search/CommandPalette.tsx    ← Ctrl+K
│   └── mobile/MobileShell.tsx       ← mobile.js
└── tests/                           ← vitest (model/nlp/apply는 이식 그대로 단위 테스트)
```

### 8.2 매핑 규칙

| 프로토타입 | React/TS |
|---|---|
| `store.js createStore` + `subscribe` | `zustand` store(`useLifeOS`) — 같은 액션 이름 유지(`toggleDone`, `tryAddEdge`, `placeOnCanvas`, `autoArrange`, `snoozeQuestion`…) |
| Undo/Redo 스냅샷(`items/edges/canvas/questions` JSON clone, `beginBatch/endBatch`) | `zundo` temporal 미들웨어 또는 기존 `history` 로직 그대로 reducer에 이식 |
| `canvas.nodes` (x,y) | React Flow `node.position`; `manual:true`/`locked:true` 는 `node.data` 로 보존하고 자동 정렬 시 `node.draggable=false` |
| `edges` 3종 | React Flow custom edge(`data.type`) — `parent_child` `#4FD1C5`, `sequence` `#FBBF24` dashed, `related` `#8B7CF6`; `connectionMode` + `onConnect` 에서 `canAddEdge` 로 중복/순환 차단 |
| 노드 오른쪽 port → 빈 공간 드롭 | React Flow `<Handle type="source" position={Position.Right}>` + `onConnectEnd` 에서 `event.target` 이 `.react-flow__pane` 이면 화면 좌표를 `screenToFlowPosition` 으로 변환해 새 item+node 생성 후 연결 |
| 왼쪽 리스트 → 캔버스 드래그 | HTML5 `dataTransfer.setData('application/x-lifeos-item')` 유지 + `<ReactFlow onDrop onDragOver>` 에서 `screenToFlowPosition` 로 `placeOnCanvas` |
| 그룹 접기 | **Group node(sub-flow)** 로 렌더: 접으면 자식 노드를 `hidden:true` 로 만들고 그룹 노드만 표시하거나, 단순히 bounding box overlay(현재 프로토타입 방식)를 유지 |
| 미니맵 / 줌 / 화면 맞춤 | `<MiniMap pannable/>`, `<Controls/>`, `useReactFlow().fitView()` — 단축키는 `useKeyPress` |
| IndexedDB | `idb` 의 `openDB('life-os-v3-db', 1, { upgrade(db){ db.createObjectStore('kv') } })`, 스토어 구독에서 120ms 디바운스로 `put(state, 'life-os-v3')` |
| 모바일 390px | `@media (max-width:768px)` + `mobilePreview` 상태; 같은 store selector 구독, 캔버스는 렌더하지 않음 |
| 테마 | `styles.css` 의 CSS 변수(`--bg`, `--panel`, `--accent` …)를 `styles/tokens.css` 로 그대로 이동 |

### 8.3 이식 순서 (권장)

1. `model.ts` + 단위 테스트(vitest) — `verification/logic_tests.js` 의 140개 검사를 그대로 `.test.ts` 로 변환(가장 안전한 회귀선).
2. `useLifeOS` + `persistence.ts` — 새로고침 유지, 프리셋 50/100, 초기화.
3. `ListPanel` + `Topbar` + `CommandPalette` (NLP/검색/질문센터).
4. `CanvasWorkspace` (React Flow) — 노드/엣지/연결/그룹/자동 정렬/미니맵/단축키.
5. `MobileShell` — 같은 store 로.
6. 이후 `llmAdapter.ts` 에서 `parseKoreanInput` 대신 실제 LLM 호출(같은 `Intent[]` 스키마 반환)로 교체. 클라우드 DB 전환도 `persistence.ts` 어댑터만 교체하면 됩니다(`DATA-MODEL-SYNC.md` 6장 인터페이스).
