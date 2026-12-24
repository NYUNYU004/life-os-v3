# PPLAN(피플랜) P0 고도화 — 핸드오버 로그

> 작성: 2026-12-25 · 기준 브랜치: `feat/pplan-p0-inline-dashboard` (base `origin/main` = `5eb3839`)
> 담당: 우나(배경 실행) → 다음 작업자: **Codex**
> 기존 **Life OS v3.0** 설계·검증 문서(`LIFE-OS-V3-SPEC.md`, `DATA-MODEL-SYNC.md`, `COMPETITIVE-BENCHMARK.md`, `USABILITY-VERIFICATION.md`, `IMPLEMENTATION-VS-SIMULATION.md`, `v2-TO-v3-CHANGES.md`, `BROWSER-REVIEW.md`)는 이력으로 보존했다. 이 문서는 **PPLAN 전환 이후의 결정·변경·PR·테스트 결과**를 이어서 기록한다.

---

## 1. 맥락과 경계

- 이 저장소는 리스트 + 무한 캔버스 개인 작업 도구 **Life OS v3.0** 프로토타입을 **피플랜(PPLAN)**으로 전환하는 작업이다.
- `5eb3839` 에서 Codex 가 수정한 `BROWSER-REVIEW.md`, `prototype/tests/browser-selftest.html`, `prototype/src/canvas.js` 의 휠·방향키 조작은 **되돌리거나 덮어쓰지 않았다**. (canvas.js 는 노드 헤더 `✎` 버튼과 그 클릭 처리만 추가.)
- `main` 직접 커밋/병합 금지. 작업은 새 브랜치에서 하고 `main` 대상 PR 만 만든다(병합 안 함).
- 외부 API 키·비밀 정보 없음. 신규 외부 네트워크 요청 없음(IndexedDB 로컬 저장만).

## 2. P0 설계 결정

### 2.1 피플랜(PPLAN) 브랜딩 통일

| 위치 | 변경 |
|---|---|
| `prototype/index.html` | `<title>PPLAN · 피플랜 — 리스트 + 무한 캔버스</title>`, 상단 브랜드 `◆ PPLAN · 피플랜`(`.brand-name` PPLAN + `.brand-sep` · + `.brand-ver` 피플랜), 설정 고지에 Life OS v3.0 호환 키 안내 |
| `prototype/src/mobile.js` | 모바일 헤더 `PPLAN` + `피플랜` 배지 |
| `prototype/src/app.js` | 환영 토스트·콘솔 경고 문구를 PPLAN 으로, 헤더 주석 갱신 |
| `prototype/src/{store,nlp,canvas}.js`, `styles.css` | 헤더 주석에 "PPLAN(피플랜) — Life OS v3.0 계승" 표기 |
| `README.md`, `prototype/README.md`, `docs/LIFE-OS-V3-SPEC.md` | 제목·요약·구성 요소를 PPLAN(피플랜)으로 통일하고, Life OS v3.0 설계 이력과 PPLAN 전환 맥락을 함께 유지 |

**호환을 위해 유지한 것**
- IndexedDB: DB `life-os-v3-db` / store `kv` / key `life-os-v3`, `VERSION = 3` — 기존 사용자의 저장 데이터가 그대로 복원되도록 변경하지 않았다.
- 데모 시드의 예시 프로젝트명(`Life OS v3 출시 준비`, `운동 30분` 등)과 `lifeos-v3-welcomed` 세션 키 — 기존 테스트 계약·데모 흐름 보존.
- `BROWSER-REVIEW.md`·`browser-selftest.html` 의 제목/내용 — Codex 기록으로 유지(자가 검증은 여전히 `life-os-v3-db`/`life-os-v3` 키를 읽으므로 호환).

### 2.2 요약 대시보드 (PC 좌측 상단 + 모바일 첫 화면)

**단일 출처**: `store.js` 의 `getSummaryCounts(state, today)` · `filterItemsBySummary(state, kind, today)` · `SUMMARY_LABEL`.
별도 저장 없이 `items`/`questions`/`edges` 에서 매 렌더마다 파생한다.

| 칩 | PC 스트립 | 모바일 첫 화면 | 정의 |
|---|---|---|---|
| 오늘 | `오늘 N` | `오늘 N` | 오늘(`scheduledAt === today` 또는 `dueAt === today`)인 미완료 task·event (보관/취소 제외) |
| 마감 임박 / 마감 | `마감 임박 N` | `마감 N` | 마감일이 지났거나 **3일 이내**로 남은 `todo` task (`SUMMARY_DUE_SOON_DAYS = 3`) |
| 진행 프로젝트 | `진행 프로젝트 N` | `프로젝트 N` | `parent_child` 자식이 있는 진행 중 task (보관/취소 제외) |
| 미완료/보류 | `미완료/보류 N` | — | 프로젝트(상위)를 제외한 말단 task 중 상태 `todo`(예정) 또는 `optional`(선택) |
| 보류·질문 | — | `보류·질문 N` | `optional`(선택) 말단 task 수 + `open`/`snoozed` 질문 수 (`holdQuestions`) |

- **PC 동작**: `#summary-strip` (좌측 패널 헤더 바로 아래, 컴팩트 칩 1~2줄, 큰 카드 없음). 칩 클릭 → `settings.activeFilter = { kind: 'summary', summary, label }` 로 목록 필터 집중(목록 상단 배너·활성 칩 보라 표시). 같은 칩 재클릭 또는 ✕/Esc 로 해제.
- **모바일 동작**: `.m-summary` (빠른 자연어 입력 `#m-nlp-form` 바로 아래). `오늘`→오늘 섹션, `마감`→다가오는 마감 섹션, `프로젝트`→프로젝트 섹션으로 스크롤. `보류·질문`→질문 팝업 열기.
- `renderSummary()` 는 `renderAll()` 에서 호출되어 목록·캔버스·모바일과 같은 emit 주기로 갱신된다.

### 2.3 항목 속성 인라인 편집 (P0 최우선)

**저장소 API**: `store.updateItemProperties(itemId, patch, meta)` (`prototype/src/store.js`)
- 허용 필드: `category`(8종: 장보기/업무/생활/건강/행정/공부/일정/아이디어) · `status`(5종: 예정/완료/선택/보관/취소) · `scheduledAt` · `dueAt` · `important`.
- 검증: 알 수 없는 카테고리/상태 거부, 날짜는 `YYYY-MM-DD` 만 허용(공백·null 이면 `null` 로 지움), 없는 항목 거부. 실패 시 상태 불변.
- 변경이 있을 때만 `commit()` → `pushHistory(label)`(Undo 1단계) + `persist()`(IndexedDB 120ms 디바운스) + `emit()`(전체 렌더). 같은 값이면 히스토리를 쌓지 않는다.
- `status === 'done'` 은 체크박스(`toggleDone`)와 동일하게 하위 leaf 까지 완료 처리(선택/보관/취소 제외). 그 외 상태는 `setStatus` 와 동일하게 `completedAt`·`autoDone`·`recomputeAncestorsFrom` 으로 상위 진행률을 갱신.
- 진행률: `optional/archived/cancelled` 는 `getProgress` 분모에서 제외, 모두 제외면 `pct=null(제외)`. 단일 `itemId` 를 참조하는 캔버스 노드는 별도 복사 없이 즉시 같은 값을 본다.

**UI**: `prototype/index.html` 의 `#inline-editor` (공용 경량 패널, `role="dialog"`)
- 필드: `#ie-category`(select) · `#ie-status`(select) · `#ie-scheduled`(date) + `#ie-scheduled-clear` · `#ie-due`(date) + `#ie-due-clear` · `#ie-important`(checkbox) · `#ie-title` · `#ie-close`.
- 여는 곳(1~2클릭):
  1. PC 리스트 행 `✎` — `data-row-edit="${itemId}"` (`.row-edit`)
  2. 캔버스 노드 헤더 `✎` — `data-action="edit"` (`canvas.js`)
  3. 모바일 행 `✎` — `data-m-edit="${itemId}"` (`.m-edit`)
- 동작: `openInlineEditor(itemId, source, nodeId)` → 선택한 요소 근처(PC: `position:fixed` popover, 모바일: `.mobile-sheet` 하단 시트)에 표시. `change` 즉시 `store.updateItemProperties` 적용 + `실행 취소` 토스트. 패널은 열린 상태에서 `refreshInlineEditor()` 로 최신 값을 다시 읽는다. `✕`/Esc/바깥 클릭으로 닫힘. `renderAll()` 에서 `refreshInlineEditor()` 를 호출해 리스트 재렌더 뒤에도 패널이 살아 있다.
- 캔버스 노드는 헤더에 `✎` 추가 외 구조 변경 없음(그룹·연결·휠·방향키 등 `5eb3839` 동작 보존).

### 2.4 요약·인라인 편집과 기존 규칙의 관계

- 모든 변경은 기존 단일 `itemId` 모델을 통한다 — 리스트·캔버스·모바일·요약 카운트·진행률이 별도 동기화 코드 없이 함께 갱신된다.
- `activeFilter` 는 `settings` 에만 저장되고 히스토리를 쌓지 않는다(기존 `setSetting` 동작 유지).
- 데모 프리셋(50/100)·초기화·Undo/Redo·IndexedDB 복원은 새 필드를 따로 마이그레이션하지 않아도 기존 `items` 스키마 그대로 동작한다.

---

## 3. 변경 파일 목록

| 파일 | 변경 |
|---|---|
| `prototype/index.html` | PPLAN `<title>`·브랜드, `#summary-strip` 4칩, `#inline-editor` 패널 마크업, 설정 고지 |
| `prototype/styles.css` | PPLAN 헤더 주석, `.brand-sep`, `.summary-strip/.sum-chip`, `.row-edit`, `.inline-editor` 및 `.ie-*`, `.m-summary`, `.m-edit` |
| `prototype/src/store.js` | PPLAN 주석, `CATEGORY_KEYS`/`STATUS_KEYS`/`SUMMARY_LABEL`, `getSummaryCounts()`, `filterItemsBySummary()`, `store.updateItemProperties()` |
| `prototype/src/app.js` | PPLAN 문구, `renderSummary()`+요약 칩 필터, `openInlineEditor/refreshInlineEditor/closeInlineEditor/applyInlinePatch`, 행 `✎`, `renderAll` 연동, Esc/바깥 클릭 닫기, `window.__lifeOS` 훅 확장 |
| `prototype/src/canvas.js` | PPLAN 주석, 노드 헤더 `✎`(`data-action="edit"`) → `ui.openInlineEditor` |
| `prototype/src/mobile.js` | PPLAN 헤더, `.m-summary` 스트립(빠른 입력 아래) + 클릭 스크롤/질문 팝업, 행 `✎` |
| `prototype/src/nlp.js` | PPLAN 헤더 주석만 |
| `verification/logic_tests.js` | [12] 요약 카운트·필터, [13] 인라인 편집·진행률 제외·Undo/Redo·저장 검증 추가 |
| `verification/run_static_checks.py` | P0 브랜딩·요약 스트립·인라인 편집·문서 정적 검사 16개 추가 |
| `verification/run_dom_smoke.py` | P0 요약 스트립·인라인 편집 스모크 5스텝 추가 |
| `verification/*_report.json` | 3종 자동 검증 재실행 결과로 갱신 |
| `README.md`, `prototype/README.md`, `docs/LIFE-OS-V3-SPEC.md` | PPLAN 브랜딩·P0 기능·검증 수치 반영 |
| `docs/PPLAN-HANDOVER-LOG.md` | 이 문서(신규) |

---

## 4. 자동 검증 결과 (2026-12-25, 이 브랜치에서 실행)

```bash
python3 verification/run_logic_tests.py
python3 verification/run_static_checks.py
python3 verification/run_dom_smoke.py
```

| 검증 | 결과 | 비고 |
|---|---|---|
| 로직 (`run_logic_tests.py`, QuickJS) | **199 / 199 통과, 실패 0** | 기존 140 + [12] 요약 28검사 + [13] 인라인 편집 31검사 |
| 정적 (`run_static_checks.py`) | **100 / 100 통과, 실패 0** | 기존 84 + P0 검사 16 (브랜딩·summary-strip·inline-editor·store API·문서) |
| WCAG 대비 (`contrast_report.json`) | **29 / 29 통과** | 기존 토큰 쌍 그대로 |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **30 / 30 통과, 실패 0** | 기존 25 + P0 5스텝(요약 렌더·인라인 패널 열기/적용/필터/닫기) |

**새로 검증한 내용**
- `getSummaryCounts` 시드 기준값: 오늘 5 · 마감 임박 1 · 진행 프로젝트 3 · 미완료/보류 11 · 질문 3 · 보류·질문 4. `filterItemsBySummary` 결과 길이가 각 카운트와 일치.
- 속성 변경(카테고리·상태·예정일·마감일·중요)이 요약 카운트와 필터에 즉시 반영됨(보관/취소 제외 확인 포함).
- `updateItemProperties`: 항목 수 불변·캔버스 노드 동일 itemId, 잘못된 날짜/카테고리/상태 거부, 같은 값은 히스토리 미추가, 마감일 null 지우기.
- Undo/Redo: 인라인 편집 1회 = Undo 1단계, 라벨 기록, Redo 복원.
- 진행률: `optional/archived/cancelled` 제외 및 모두 제외 시 `pct=null`, 상위 상태 `done` 시 하위 leaf 연동(선택 제외).
- IndexedDB(메모리 어댑터) 저장본에 속성 변경이 포함되고 `loadState` 복원 후에도 유지됨.

> 주의: 스모크는 **가짜 DOM 스텁**이다. 실제 브라우저 레이아웃·실제 IndexedDB·클릭/포커스·날짜 input 동작은 이 컨테이너에서 확인하지 못했다(수동 필요).

---

## 5. PR 요약

- 브랜치: `feat/pplan-p0-inline-dashboard` → base `main`
- PR: https://github.com/NYUNYU004/life-os-v3/pull/1 (base `main` ← head `feat/pplan-p0-inline-dashboard`, 병합 안 함)
- 요약: 피플랜(PPLAN) 브랜딩 통일 + PC/모바일 요약 스트립 + 항목 속성 인라인 편집(카테고리·상태·예정일·마감일·중요) + 문서/검증 3종·테스트 추가. `main` 병합 없음.

---

## 6. Codex 인수인계

### 6.1 유지한 것 (건드리지 말 것)
- `BROWSER-REVIEW.md`, `prototype/tests/browser-selftest.html` — `5eb3839` 기록 그대로. (자가 검증은 `life-os-v3-db`/`life-os-v3` 키와 기존 셀렉터 `#left-panel`, `#node-layer .node`, `#m-nlp-input`, `.mobile-frame` 등에 의존 → 바꾸지 말 것.)
- `canvas.js` 의 휠·방향키·팬·연결·그룹 로직 — 이번 변경은 노드 헤더 `✎` 버튼과 `onNodeClick` 의 `edit` 분기뿐.
- IndexedDB 키·데이터 버전(3)·시드 제목 — 바꾸면 기존 사용자 데이터와 테스트가 깨진다.

### 6.2 이번에 새로 생긴 계약
- `store.updateItemProperties(itemId, patch, meta)` → `{ ok, item, changed } | { ok:false, reason }`. 속성 편집은 반드시 이 경로를 쓴다(`updateItem` 직접 호출로 상태를 바꾸면 `completedAt/autoDone/상위 진행률`이 갱신되지 않음).
- `getSummaryCounts(state, today)` 반환 키: `{ today, dueSoon, projects, pending, questions, holdQuestions }`.
- `filterItemsBySummary(state, kind, today)` 은 `kind ∈ today|dueSoon|projects|pending` 만 지원. `activeFilter` 는 `{ kind:'summary', summary, label }`.
- 인라인 편집 패널 ID: `#inline-editor`, `#ie-title`, `#ie-category`, `#ie-status`, `#ie-scheduled`, `#ie-scheduled-clear`, `#ie-due`, `#ie-due-clear`, `#ie-important`, `#ie-close`. `window.__lifeOS` 에 `openInlineEditor/closeInlineEditor/renderSummary` 추가.
- 정적 검사(`run_static_checks.py`)는 `app.js/canvas.js/mobile.js` 의 `$('#id')`·`querySelector('#id')` 가 `index.html` 에 있는지 확인한다. JS 가 런타임에 만드는 ID 는 `DYNAMIC_IDS` 에 등록해야 한다(현재 `q-custom-until`, `m-nlp-input`).

### 6.3 아직 확인하지 못한 것 (수동 체크리스트 — 390px 포함)
1. 실제 Chromium 에서 PC 1440×900: 좌측 상단 4칩 스트립이 1~2줄로 컴팩트하게 들어가는지, 칩 클릭 → 필터 배너·행 표시·활성 칩 표시.
2. 리스트 행 `✎` 클릭 → 패널 위치(행 아래/위 클램프), 카테고리 select 8옵션·상태 select 5옵션, date input 선택 → 즉시 행 이동/상태 스타일 변화, 중요 체크, ✕ 지우기.
3. 캔버스 노드 `✎` → 같은 패널, 카테고리/상태 변경 후 노드 클래스(`is-done`, `is-optional`, `is-important`)·날짜 칩 즉시 반영. 노드 드래그/연결 제스처와 충돌 없는지.
4. 모바일 390px(미리보기 또는 ≤768px): 빠른 입력 바로 아래 4칩, 첫 화면 노출, `오늘/마감/프로젝트` 스크롤·`보류·질문` 팝업, 모바일 행 `✎` → 하단 시트, 시트에서 변경 후 카드 즉시 갱신.
5. 새로고침 후 인라인 편집 값 유지(실제 IndexedDB), Undo/Redo(`Ctrl+Z`/`Ctrl+Y`)와 토스트 `실행 취소`.
6. `browser-selftest.html` 29개 검사 + 기존 회귀(드래그·그룹·검색·질문 보류·모바일 전환).

### 6.4 다음 후보 (P1 제안)
- 인라인 편집에 `제목`·`메모`도 넣을지(현재 제목은 기존 더블클릭 rename 유지).
- 요약 스트립 `마감 임박` 기간 설정(현재 3일 고정) 또는 지난 마감 별도 칩.
- 캔버스 노드 본문에 카테고리 배지 표시(현재 색/클래스만 상태 반영).
- 모바일 요약 칩에도 현재 섹션 활성 표시 추가.
