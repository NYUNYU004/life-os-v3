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

---

# P1 고도화 — 인라인 편집 확장 · 캔버스 UX · 지난 마감 · JSON 백업 · PC↔모바일 실시간 동기화

> 작성: 2026-12-25 · 브랜치: `feat/pplan-p1-ux-backup` (base `origin/main` = `fa73cff`, P0 PR #1 병합 후)
> P0 계약(`store.updateItemProperties`, `getSummaryCounts`, `DYNAMIC_IDS`, `life-os-v3-db`/`life-os-v3`/`VERSION = 3`)은 그대로 유지했다.
> `BROWSER-REVIEW.md`, `prototype/tests/browser-selftest.html` 은 `origin/main` 대비 diff 없이 100% 보존했다.

## 7. P1 설계 · 계약

### 7.1 인라인 편집 확장 — 제목(`title`) · 메모(`note`)

- `store.updateItemProperties(itemId, patch, meta)` 허용 필드에 `title`·`note` 추가
  - `title`: 문자열만 허용. `trim()` 후 공백이면 거부(`제목은 비워 둘 수 없습니다.`), trim 한 값을 저장.
  - `note`: 문자열만 허용(빈 문자열로 지우기 가능). 기존 데이터 모델의 **`memo` 필드에 저장**한다(스키마 변경·마이그레이션 없음). `memo` 키도 같은 필드의 별칭으로 허용.
  - 변경이 있을 때만 `pushHistory`(Undo 1단계) + IndexedDB 저장 + `emit()`(전체 렌더). 같은 값이면 `changed:false`, 히스토리 미추가.
- UI `#inline-editor`: `#ie-title-input`(text, Enter/blur 시 적용) 과 `#ie-note`(textarea, change 시 적용) 추가.
  - `refreshInlineEditor()` 는 현재 포커스가 있는 입력 필드는 덮어쓰지 않는다(타이핑 중 값 보존).
  - 공백 제목은 경고 토스트 후 기존 값으로 되돌림.
- 기존 리스트/캔버스 더블클릭 rename(`updateItem` 직접 호출)은 그대로 유지.

### 7.2 캔버스 시각 · 연결 UX

- **카테고리 배지**: 노드 본문 상단 `.node-cat-row > .node-cat` 에 `CATEGORY_LABEL[item.category]` 8종 라벨을 컴팩트하게 표시. 색은 기존 WCAG 통과 토큰 쌍(`--accent-text` / `--accent-soft`, `--accent-line`)만 사용.
- **연결선 생성 UX**:
  - `beginConnect()`: 시작 노드에 `.connect-source` 하이라이트, `#connect-guide` 안내 상태바 표시(`#connect-guide-text` 에 연결 유형 안내, `#connect-cancel` 취소 버튼).
  - 드래그 중 대상 노드에 `.connect-target` 하이라이트(기존 `elementFromPoint` 로직 유지).
  - 취소 3경로: `Esc` → `cancelConnect('esc')`, `취소 (Esc)` 버튼 → `cancelConnect('button')`, 시작 노드에 놓기(재클릭) → 토스트와 함께 취소.
  - `cancelConnect` 는 임시선·하이라이트·안내바·`drag` 상태를 모두 정리한다(`canvas` API 로 노출).
  - 기존 휠·방향키·팬·노드 드래그·그룹·엣지 메뉴 로직은 변경하지 않았다.

### 7.3 요약 스트립 보강

- `getSummaryCounts(state, today)` 반환 키: `{ today, overdue, dueSoon, projects, pending, questions, holdQuestions }`.
  - **`overdue`(신규)**: `status === 'todo'`, `dueAt < today` 인 task (보관/취소/선택/완료 제외).
  - **`dueSoon`(재정의)**: `0 ≤ D-day ≤ 3` 인 예정(todo) task — P0 의 `dueSoon`(지남 포함) 에서 지난 마감을 `overdue` 로 분리했다. 두 칩의 합이 기존 `dueSoon` 과 같다.
- `filterItemsBySummary(state, kind, today)`: `kind ∈ today|overdue|dueSoon|projects|pending` 모두 같은 규칙을 공유(단일 출처).
- PC `#summary-strip`: `지난 마감 N`(`data-summary="overdue"`, `#sum-overdue`) 칩을 오늘과 마감 임박 사이에 추가(컴팩트 1~2줄 유지). 클릭 → 목록 필터, 재클릭/✕/Esc 해제.
- 모바일 `.m-summary`: 현재 활성 섹션을 `class="active"` + `aria-pressed="true"` 로 표시. 칩 클릭·스크롤(`.m-scroll`)·하단 탭 이동에 따라 갱신(모듈 상태로 렌더 사이 유지).

### 7.4 JSON 내보내기 / 가져오기 (로컬 백업·복원)

- `store.js` 순수 함수(외부 전송 없음):
  - `exportStateToJson(state, {now})` → `{ app:'pplan', format:1, version:3, exportedAt, items, edges, questions, settings, canvas, rawCaptures, meta }` (pretty JSON).
  - `parseImportedJson(text)` → `JSON.parse` + `validateImportedState(obj)`.
  - `validateImportedState(obj)`: `app`(있으면 pplan), `version === 3`, `items` plain object, `edges`/`questions` 배열, 필수 필드·id/키 일치·title 비어있지 않음·category 8종·status 5종·날짜 `YYYY-MM-DD`·연결 참조 항목 존재·연결 유형 3종 검증. 통과 시 정규화 상태, 실패 시 `{ok:false, reason}` (기존 데이터 불변).
  - `store.importState(state, meta)`: `pushHistory('JSON 가져오기')`(Undo 1단계) → 스냅샷 교체 → `persistNow()`(IndexedDB 즉시 저장) → `emit()`(전체 렌더).
- UI: 설정 팝업의 `백업 · 복원 (JSON 파일 · 로컬)` — `#btn-export-json`(Blob 다운로드, 파일명 `pplan-backup-YYYYMMDD-HHmm.json`), `#btn-import-json` → 숨김 `#import-file` → 읽기 → 검증 실패 시 오류 토스트(기존 데이터 유지), 성공 시 개요 확인 모달 → `store.importState` + `실행 취소` 토스트.

### 7.5 PC↔모바일 실시간 동기화 (`prototype/src/sync.js`)

**구조 (로컬 우선 · 선택형)**
- IndexedDB(`life-os-v3-db` / `life-os-v3` / `VERSION=3`) 가 항상 1차 저장소. 동기화 코드가 없으면 `getStatus().status === 'off'` 로 아무 네트워크 요청도 하지 않는다(no-op).
- **기존 Supabase 인프라 재사용**: daily-memo 프로젝트(`kircwomsiuqncxdrnvcs`, ap-northeast-2 Seoul)의 공개 `SUPABASE_URL` + 공개 `anon` 키만 클라이언트에 포함(관리자 비밀 키 없음).
- **별도 SQL/테이블 생성 불필요** — 기존 `public.memos` 테이블을 문서 저장소로 재사용한다(daily-memo 앱과의 격리):
  - `id = 'pplan_doc:<syncCode>'` (문서 1개 = 행 1개, `on_conflict=id` upsert)
  - `workspace_id = 'pplan:<syncCode>'` → daily-memo(`workspace_id = <자체 key>`) 목록에는 보이지 않음
  - `text = JSON(payload)`, `pinned = false`, `date_label = 'pplan-doc'`, `created_at/updated_at = epoch ms`
  - 확인: anon 키로 `memos` INSERT/UPSERT/SELECT/DELETE 가 실제로 동작함을 확인함(테스트 행은 즉시 삭제). `memos` 는 RLS on·anon policy·replica identity full·`supabase_realtime` publication 에 포함(DEPLOY.md)이므로 `postgres_changes` 실시간 수신도 그대로 동작한다.
  - 향후 전용 테이블을 원하면(불필요) 같은 컬럼 구성의 `public.pplan_docs` 를 만들어 `createSupabaseBackend({ table: 'pplan_docs' })` 로 교체하면 된다.
- **payload**: `{ app:'pplan', schema:1, version:3, clientId, rev(epoch ms, 단조 증가), updatedAt, state:{version,items,edges,canvas,questions,rawCaptures,settings,meta} }`.
- **동기화 코드**: 16자 `[A-Za-z0-9_-]`. URL 해시 `#sync=<code>`(별칭 `#key=`/`?sync=`) 또는 설정의 ‘동기화 코드’ 입력으로 연결. `localStorage['pplan-sync-code']` 에 저장해 새로고침 후에도 유지하며, ‘연결 해제’ 시 localStorage·해시 모두 제거.
- **흐름**: 로컬 변경(`store.subscribe`) → 600ms 디바운스 → upsert(rev 단조 증가) → 성공 시 상태 `live`. 다른 기기 변경은 (1) `postgres_changes`(memos, `workspace_id=eq.pplan:<code>`) → 120ms 뒤 pull, (2) 4초 간격 REST 폴링 폴백. 수신 시 `decideRemote` 로 판정해 `store.applyRemoteState()`(히스토리 없이 반영, 즉시 IndexedDB 저장, `emit()` → 리스트·캔버스·모바일·요약 전체 렌더).
- **에코 루프 방지**: `payload.clientId === 내 clientId` → 무시(`echo`), `payload.rev <= lastRev` → 무시(`stale`). 원격 적용 중에는 `applyingRemote` 플래그로 store 구독에서 재업로드를 막는다.
- **충돌 처리(LWW)**: 최초 연결 시 로컬 마지막 편집 시각(`meta.updatedAt`, 모든 로컬 편집·Undo/Redo 에서 갱신)과 원격 `rev` 를 비교해 로컬이 더 최근이면 업로드, 아니면 원격 적용. 원격이 없으면 로컬 업로드. 원격 적용 시 기기별 UI 설정(`mobilePreview`, `leftWidthPct`, `leftCollapsed`, `activeFilter`)은 로컬 값을 유지한다.
- **한계(정직하게 기록)**: 충돌 해결은 문서 단위 LWW 이며 필드 병합이 아니다. 두 기기가 오프라인에서 동시에 편집하면 나중에 연결된 쪽이 이긴다. 기기 간 시계 오차가 있으면 LWW 판정에 영향을 줄 수 있다. 공개 anon 키 환경이므로 **동기화 코드를 아는 사람은 그 방의 데이터를 읽고 쓸 수 있다**(개인용 방 코드는 무작위 16자이며, 민감 정보 저장 용도가 아니다). Supabase Realtime CDN 스크립트가 차단되면 폴링(4초)으로만 동작한다.
- **UI**: 상단 우측 `#sync-badge`(dot + `오프라인`/`연결 중…`/`연결됨`/`동기화 중…`) → `#sync-popup`(상태, `#sync-code-input` + `#sync-connect`, `#sync-copy-link` 동기화 링크 복사, `#sync-new-code` 새 코드 생성, `#sync-disconnect` 연결 해제). 설정 팝업에서도 `동기화 설정…` 으로 열 수 있다. 모바일 헤더의 `⇅` 버튼 → 같은 팝업(모바일 시트).
- **신규 외부 요청**: Supabase REST/Realtime(`kircwomsiuqncxdrnvcs.supabase.co`) 및 supabase-js CDN(`cdn.jsdelivr.net`) — **동기화 코드가 활성일 때만**. 코드가 없으면 로컬 IndexedDB·파일 Export/Import 만 사용한다.

---

## 8. P1 변경 파일

| 파일 | 변경 |
|---|---|
| `prototype/index.html` | `#ie-title-input`·`#ie-note`, 5번째 요약 칩(지난 마감 `#sum-overdue`), `#connect-guide`/`#connect-cancel`/`#connect-guide-text`, 설정 팝업 JSON `#btn-export-json`/`#btn-import-json`/`#import-file`/`#settings-open-sync`, 상단 `#sync-badge`/`#sync-dot`/`#sync-label`, `#sync-popup` 전체 |
| `prototype/styles.css` | `.node-cat-row/.node-cat`, `.node.connect-source`, `.connect-guide*`, `.sum-chip-overdue`, `.m-summary button.active`, `.ie-note`, `.sync-*`, `.popup-head-row` |
| `prototype/src/store.js` | `updateItemProperties` title/note(별칭 memo) 검증, `getSummaryCounts`/`filterItemsBySummary` overdue 분리, `meta.updatedAt` 갱신, `applyRemoteState`, `importState`, `exportStateToJson`, `validateImportedState`, `parseImportedJson` |
| `prototype/src/canvas.js` | 노드 카테고리 배지, 연결 시작/대상 하이라이트, `#connect-guide` 안내바, 취소 3경로(`cancelConnect`), CATEGORY_LABEL import |
| `prototype/src/mobile.js` | 요약 칩 활성 상태(`active`/`aria-pressed`) + 스크롤/탭 연동, 모바일 헤더 동기화 버튼 |
| `prototype/src/app.js` | 인라인 제목·메모 배선, `#sum-overdue` 렌더, JSON Export/Import, 동기화 컨트롤러·상태 배지·팝업·해시 연결, `window.__lifeOS` 확장 |
| `prototype/src/sync.js` | **(신규)** 동기화 코드/직렬화/충돌·에코 규칙, Supabase REST+Realtime 백엔드, 동기화 컨트롤러 |
| `verification/logic_tests.js` | [12] 빈 상태 키 갱신, [14] 제목·메모, [15] overdue, [16] JSON 백업, [17] 동기화 단위 검사 추가 |
| `verification/run_logic_tests.py` | sync.js 로드 추가 |
| `verification/run_static_checks.py` | sync.js 문법/import/DOM id 대조, P1 정적 검사 16개, P1 대비 쌍 5개 추가 |
| `verification/run_dom_smoke.py` | sync.js 로드 + P1 스모크 5스텝 추가 |
| `verification/*_report.json` | 3종 자동 검증 재실행 결과로 갱신 |
| `README.md` | P1 기능·검증 수치 반영 |
| `docs/PPLAN-HANDOVER-LOG.md` | 이 P1 기록(7~10장) |

---

## 9. P1 자동 검증 결과 (2026-12-25, 이 브랜치에서 실행)

```bash
python3 verification/run_logic_tests.py
python3 verification/run_static_checks.py
python3 verification/run_dom_smoke.py
```

| 검증 | 결과 | 비고 |
|---|---|---|
| 로직 (`run_logic_tests.py`, QuickJS) | **280 / 280 통과, 실패 0** | 기존 199 + [14] 제목·메모 13 + [15] overdue 11 + [16] JSON 백업 20 + [17] 동기화 37 |
| 정적 (`run_static_checks.py`) | **128 / 128 통과, 실패 0** | 기존 101 + sync.js 대조·P1 검사 16 + P1 대비 쌍 5 포함 |
| WCAG 대비 (`contrast_report.json`) | **34 / 34 통과** | 기존 29 + P1 토큰 쌍 5(카테고리 배지·안내바·지난 마감 칩·모바일 활성·동기화 배지) |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **35 / 35 통과, 실패 0** | 기존 30 + P1 5스텝(제목·메모/overdue 필터/JSON 라운드트립/카테고리·연결 취소/동기화 UI·비활성 no-op) |

**새로 검증한 내용**
- 제목 trim·공백 거부·비문자열 거부·같은 값 변경 없음, 메모(별칭 memo) 저장/지우기, 검색 반영, Undo 1단계, IndexedDB 저장본 반영.
- `overdue` 카운트·필터 일치, `dueSoon` 제외 규칙(지남·오늘·선택/보관/완료 제외), 빈 상태 키 집합.
- JSON 내보내기 구조, 문법/버전/app/필수 배열/항목 상태/연결 참조 검증, 가져오기 1회 = Undo 1단계, 즉시 저장, Undo/Redo 복원.
- 동기화: 코드 검증·해시/쿼리/별칭 추출·생성·링크, payload 직렬화 라운드트립·버전 거부, `memos` 행 매핑(`pplan_doc:`/`pplan:` 격리), 같은 clientId 에코 무시·stale rev 무시·새 rev 적용, 최초 연결 LWW(`push`/`apply`), `nextRev` 단조 증가, 원격 적용 시 로컬 UI 설정 유지·히스토리 미추가, 비활성 컨트롤러 무호출 no-op.
- **실제 Supabase 연동(읽기 전용 확인 + 테스트 행 1건 INSERT/UPSERT/SELECT/DELETE 후 삭제)**: `memos` 테이블 anon 쓰기/upsert/삭제가 201/200/204 로 동작함을 확인. Realtime `postgres_changes` 수신과 실제 PC↔모바일 2기기 동작은 브라우저 수동 확인 항목.

> 주의: 스모크는 **가짜 DOM 스텁**이고, 동기화 단위 테스트는 **모의 백엔드**다. 실제 브라우저 레이아웃·IndexedDB·포인터 제스처·Supabase Realtime 2기기 실시간 수신·파일 다운로드/업로드 대화상자는 이 컨테이너에서 확인하지 못했다(수동 필요).

---

## 10. P1 수동 체크리스트 (미검증 — 실제 브라우저)

1. PC 1440×900: 요약 스트립 5칩(오늘·지난 마감·마감 임박·진행 프로젝트·미완료/보류)이 1~2줄로 들어가고, `지난 마감` 클릭 필터·활성 표시·해제.
2. 리스트 행/캔버스 노드/모바일 행 `✎` → 제목 입력(Enter/blur 적용, 공백이면 경고·복원), 메모 textarea(blur 시 저장), 타이핑 중 값이 갱신으로 덮이지 않는지.
3. 캔버스: 노드 본문 카테고리 배지 8종 표시(대비·줄바꿈), 포트 드래그 시 시작 노드 하이라이트·안내바·대상 하이라이트, `Esc`/취소 버튼/시작 노드에 놓기 세 경로 모두 취소되고 임시선이 남지 않는지. 기존 휠·방향키·팬·드래그·그룹 회귀 없음.
4. 모바일 390px: `.m-summary` 활성 칩 표시가 칩 클릭·스크롤·하단 탭과 함께 바뀌는지, 모바일 헤더 `⇅` → 동기화 시트, 모바일에서도 요약·인라인 편집 정상.
5. 설정 → JSON 내보내기(파일 다운로드) → JSON 가져오기(파일 선택, 잘못된 파일 거부 토스트, 정상 파일 확인 모달 → 복원 → `실행 취소`).
6. 동기화: PC에서 `새 동기화 코드 생성` → `동기화 링크 복사` → 모바일에서 링크 열기(`#sync=...`) → 양쪽 배지 `연결됨`, 한쪽에서 항목 추가/체크/제목·메모 수정/캔버스 이동 → 다른 쪽 1~2초 내 반영, 같은 기기에서 자기 변경이 되돌아오지 않음(에코 없음), 새로고침 후 유지(localStorage 코드).
7. 동기화: Supabase 대시보드에서 `memos` 의 `pplan_doc:<code>` 행 확인, Realtime 채널 오류 시에도 폴링(4초)으로 반영되는지, 네트워크 끊김 → 배지 `오프라인` → 복구 시 자동 재연결.
8. `browser-selftest.html` 기존 검사 + P0/P1 회귀(드래그·그룹·검색·질문 보류·모바일 전환).

---

## 11. P1 PR 요약

- 브랜치: `feat/pplan-p1-ux-backup` → base `main` (병합 안 함 — OPEN PR)
- PR: https://github.com/NYUNYU004/life-os-v3/pull/2 (base `main` ← head `feat/pplan-p1-ux-backup`, OPEN, 병합 안 함)
- 요약: 제목·메모 인라인 편집 확장 + 캔버스 카테고리 배지·연결 UX + 지난 마감 칩·모바일 활성 표시 + JSON 백업/복원 + PC↔모바일 실시간 동기화(기존 Supabase `memos` 테이블 재사용, 별도 SQL 불필요). 자동 검증 3종·대비 100% 통과. `BROWSER-REVIEW.md`·`browser-selftest.html` diff 없음.


---

## 12. 로컬 AI 질문 생성 (2026-12-25)

- `prototype/src/question-generator.js` 추가: 외부 API 없이 기기 내 항목만 분석한다.
- 감지: 지난 마감, 3일 이내 마감·예정일 없음, 날짜 없는 중요 항목, 7일 이상 멈춘 프로젝트, 14일 이상 오래된 미정 항목.
- 앱 시작·알림센터 열기·답변 후 자동 생성하고, 알림센터에 `새 질문 찾기` 버튼을 추가했다.
- 대기 중인 로컬 AI 질문은 최대 3개이며, `dedupeKey`로 같은 조건의 반복 생성을 막는다.
- 선택지는 `choiceActions`를 통해 예정일·마감일·상태에 실제 반영된다.
- 검증: 로직 291/291, 정적 136/136, 대비 34/34, DOM 스텁 스모크 35/35 통과.


---

## 13. P2 미니멀 UI 개편 (2026-12-25)

> 작성: 2026-12-25 · 브랜치: `feat/pplan-p2-minimal-ui` (base `origin/main` = `2ad337a`, 로컬 AI 질문 생성 반영 후)
> 시안: `downloads/pplan-minimal-pc.png` · `downloads/pplan-minimal-mobile.png`
> P0/P1 계약(`store.updateItemProperties`, `exportStateToJson`, `importState`, `getSummaryCounts`, `sync.js` Supabase 동기화, IndexedDB `life-os-v3-db`/`life-os-v3`/`VERSION = 3`)은 그대로 유지했다.
> `BROWSER-REVIEW.md` 는 diff 없이 보존했고, `prototype/tests/browser-selftest.html` 의 핵심 셀렉터(`#left-panel`, `#node-layer .node`, `#m-nlp-input`, `.mobile-frame`, `#toggle-mobile` 등)도 유지했다(새 시드에 맞춘 2개 문자열만 교체).

### 13.1 상단바 단일화 · 캔버스 툴바 경량화

- **상단바**: `◆ PPLAN`(로고) + **중앙 둥근 자연어 입력**(`.nlp-form` — `margin: 0 auto`, `border-radius: 999px`, 최대 560px) + **우측 핵심 아이콘**(동기화 배지 `#sync-badge`, 검색 `#search-open`(아이콘 전용), 알림 `#bell-btn`, 설정 `#settings-btn`).
- **캔버스 툴바**: 전체 너비 2단 바(`--toolbar-h`) → **캔버스 우상단 컴팩트 플로팅 필**(`#canvas-toolbar`, `position: absolute; top:12px; right:14px; border-radius:999px`).
  - 필 구성(핵심만): `＋ 새 노드`(`#btn-add-node`), `정렬`(`#btn-auto-arrange`), `연결`(`#connect-type`) + `↶`(`#btn-undo`) / `↷`(`#btn-redo`) / `◫` 미니맵(`#btn-minimap`).
  - 선택 도구(고정·접기·그룹·제거·삭제·연결 삭제 + `#selection-info`)는 **선택했을 때만 나타나는 플로팅 필**(`#selection-bar`, 하단 중앙)로 분리 — 평소 캔버스는 비어 있다. `canvas.js` `updateToolbarState()` 가 `selBar.hidden = !(hasNodes || hasEdges)` 로 토글.
  - **미니맵은 기본 숨김**: `createEmptyState().canvas.showMinimap = false`(툴바 `◫` 또는 `M` 키로 표시).
  - `--topbar-h: 56px` / `--toolbar-h: 44px` 토큰은 그대로 유지.

### 13.2 초기 시드 경량화 · 캔버스 여백

- **기본 시드 6개 항목**(기존 21개 항목·17노드 → 6개 항목·3노드):
  | 항목 | 유형 | 상태·날짜 |
  |---|---|---|
  | `PPLAN 출시 준비` (프로젝트) | task · 업무 · 중요 | 오늘(예정일 없음) |
  | └ `미니멀 UI 시안 검토` | subtask · 업무 | 완료 (메모: 디자인 시스템 정리 — 카드 모서리 12px, 여백·간격을 넓게) |
  | └ `프로토타입 버그 수정` | subtask · 업무 · 중요 | 예정일 오늘 · 마감일 D+2 (메모: 디자인 QA 와 함께 점검) |
  | `오전 팀 회의` | event · 일정 | 오늘 |
  | `치과 예약` | event · 건강 | 오늘 |
  | `운동 30분` | task · 건강 (생활/운동) | 오늘 — 캔버스에 아직 없는 항목 |
- **AI 질문 시드 3개**는 새 항목(`프로토타입 버그 수정`·`치과 예약`·`PPLAN 출시 준비`)에 연결해 유지한다. 앱 시작 시 로컬 AI 질문 생성기(2ad337a)가 ‘중요·날짜 없음’ 조건으로 `PPLAN 출시 준비`에 대한 질문 1개를 추가할 수 있다(알림 배지 4).
- **캔버스 간격 확대**: `LAYOUT = { nodeW: 300, nodeH: 140, gapX: 168, gapY: 56, originX: 72, originY: 72 }` (기존 gapX 96 · gapY 28 · origin 48).
- **연결선**: `.edge-line` 공통 `stroke-width: 1.5`, `opacity: .82` — related `#8b7cf6`, parent_child `#9aa0ad`, sequence `#b8a06a`(점선 `stroke-dasharray` 제거). `canvas.js` 화살표 마커 색도 같은 계열로 맞춤(기존 형광 틸·앰버 제거).
- **카드 여백**: 노드 모서리 `12px` 유지, `.node-head` 여백 `11px 8px 9px 14px`·min-height 46px, `.node-body` `0 12px 12px`, `.node-sub` 높이 32px, 카테고리 배지 아래 여백 확대.
- **보조 버튼**: 노드 `✎`·`🔒` 등 `.node-icon` 기본 `opacity .45` → hover/focus/selected 시 1. 리스트 `.row-edit`(✎)도 기본 `.35` → hover/focus 시 1. (`.row { height: 30px }` 얇은 행 구조는 유지, `[role=list]` 에 2px 간격 추가)
- 좌측 리스트 `.summary-strip`·`.panel-scroll` 여백 확대, `.sum-chip` 은 배경 투명의 얇은 칩으로 가볍게.

### 13.3 요약 스트립 컴팩트화

- PC `#summary-strip`: **`오늘` · `마감 임박` · `진행 프로젝트`** 3개 핵심 칩 + **`지난 마감`(`#chip-overdue`)은 1건 이상일 때만 표시**(`renderSummary()` 에서 `overdueChip.hidden = (counts.overdue || 0) === 0`). 0건이면 숨김.
- `미완료/보류` 칩은 스트립에서 제거(데이터 API `getSummaryCounts().pending`·`filterItemsBySummary(…, 'pending')` 는 그대로 유지).
- 모바일 `.m-summary`: **`오늘` · `마감` · `프로젝트`** 3칩. `보류·질문` 칩 제거(질문은 상단 🔔 시트에서 확인).

### 13.4 모바일(390px) 첫 화면 정리

- **큰 보라색 AI 질문 카드(`#m-sec-ai`) 제거** — AI 질문은 상단 알림 종 `🔔` 배지를 눌렀을 때 기존 질문 팝업(모바일에서는 `.mobile-sheet`)으로 확인한다.
  - 함께 고친 버그: 모바일에서 🔔/⇅/⚙ 시트를 연 직후 같은 클릭 이벤트가 document 핸들러에서 즉시 닫아 버리던 문제 → `#mobile-view` 내부 클릭은 닫힘 판정에서 제외.
- **첫 화면 순서**: `헤더(PPLAN, ⇅, 🔔 배지, ⌕, PC)` → **둥근 빠른 입력**(`#m-nlp-form`, `border-radius: 14px`, `＋` 아이콘 + `↵` 버튼) → **3개 요약 칩** → **여유 있는 할 일 카드**(`.m-row` min-height 56px, 제목/메타 2줄, 카테고리 칩 `.m-cat` + 날짜 칩, `.m-edit` 은 평소 은은하게) → **하단 탭**.
- 오늘 할 일 카드에서 상위 프로젝트(하위가 있는 항목)는 제외해 중복 노출 방지. 비어 있는 섹션(다가오는 마감·장보기·기타·메모)은 카드 자체를 그리지 않아 첫 화면이 짧고 깔끔하다.
- `mobile._internal.frame` 을 추가해 스텁 스모크에서 모바일 첫 화면 마크업을 검사할 수 있게 했다(외부 API 아님).

### 13.5 변경 파일

| 파일 | 변경 |
|---|---|
| `prototype/index.html` | 상단바 단일화(중앙 둥근 입력·아이콘 검색), `#canvas-toolbar` 플로팅 필 + `#selection-bar` 분리, `#summary-strip` 3칩 + 조건부 `#chip-overdue` |
| `prototype/styles.css` | P2 미니멀 섹션 추가(플로팅 필·선택 필·1.5px 은은한 연결선·여백 있는 노드/행·모바일 둥근 입력·3칩·2줄 카드 행·카테고리 칩·보조 버튼 hover 강조) |
| `prototype/src/store.js` | 기본 시드 6항목·3노드로 경량화(`PPLAN 출시 준비`+하위 2+오늘 일정 2+`운동 30분`), `LAYOUT` 간격 확대, `showMinimap: false` 기본값 |
| `prototype/src/mobile.js` | AI 질문 카드 제거, 3개 요약 칩, 둥근 빠른 입력, 여유 있는 2줄 행 + 카테고리 칩, 빈 섹션 숨김, 오늘 카드 상위 프로젝트 제외, `_internal.frame` |
| `prototype/src/app.js` | `renderSummary()` 조건부 지난 마감 칩(+`sum-pending` 제거), 모바일 시트 즉시 닫힘 버그 수정 |
| `prototype/src/canvas.js` | 선택 필 표시 토글(`selBar.hidden`), 연결선 마커 색을 은은한 계열로 |
| `prototype/tests/browser-selftest.html` | 시드 의존 문자열 2곳만 교체(“두부 샀어” → “운동 30분 했어”, 검색어 “디자인” → “PPLAN”). 셀렉터·검사 구조는 그대로 |
| `verification/logic_tests.js` | 기존 [10]~[15] 새 시드 기준으로 갱신 + [19] P2 미니멀 시드·간격·미니맵·요약 카운트 20검사 추가 |
| `verification/run_static_checks.py` | P0 요약 칩 검사 3개를 P2 기준으로 갱신 + P2 정적 검사 14개·대비 쌍 5개 추가 |
| `verification/run_dom_smoke.py` + `dom_stub.js` | P2 스모크 4스텝 추가, 스텁이 id 셀렉터에 같은 요소를 돌려주도록 보강 |
| `verification/*_report.json`, `_combined_*.js` | 3종 자동 검증 재실행 결과 |
| `README.md` | P2 요약·검증 수치 반영 |
| `docs/PPLAN-HANDOVER-LOG.md` | 이 P2 기록(13장) |

### 13.6 자동 검증 결과 (2026-12-25, 이 브랜치에서 실행)

```bash
python3 verification/run_logic_tests.py
python3 verification/run_static_checks.py
python3 verification/run_dom_smoke.py
```

| 검증 | 결과 | 비고 |
|---|---|---|
| 로직 (`run_logic_tests.py`, QuickJS) | **309 / 309 통과, 실패 0** | 기존 291(시드 기준 갱신 포함) + [19] P2 18검사 |
| 정적 (`run_static_checks.py`) | **153 / 153 통과, 실패 0** | 기존 136(요약 칩 3개 P2 기준 갱신) + P2 12 + 대비 쌍 5 |
| WCAG 대비 (`contrast_report.json`) | **39 / 39 통과** | 기존 34 + P2 토큰 쌍 5(연결선 3종·모바일 카테고리 칩·플로팅 툴바) |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **39 / 39 통과, 실패 0** | 기존 35 + P2 4스텝(시드/조건부 칩/선택 필/모바일 첫 화면) |

**새로 검증한 내용**
- 기본 시드 = 6항목(제목 집합 일치)·3노드·엣지 2개(parent_child만)·프로젝트 하위 2개·진행률 1/2=50%.
- 간격: gapX 168·gapY 56, 하위 노드 y 간격 196px, 부모→하위 x 간격 468px(≥ nodeW+140), `showMinimap === false`.
- 요약 카운트: 오늘 4 · 지난 마감 0 · 마감 임박 1 · 진행 프로젝트 1 · 미완료/보류 2 · 질문 3 · 보류·질문 3.
- PC: 지난 마감 0건일 때 `#chip-overdue` 숨김 → 1건 만들면 표시·카운트 1 → Undo 후 다시 숨김.
- 선택 필: 선택 전 숨김 → 노드 선택 시 표시 → `clearSelection()` 후 숨김.
- 모바일 첫 화면 마크업: `m-sec-ai` 없음 · `data-m-summary` 3개 · `m-nlp` → `m-summary` → `m-sec-today` → `m-tabs` 순서 · `m-row-main`/`m-cat` 존재.
- 기존 P0/P1/P1b(요약·인라인 편집·JSON 백업·동기화·로컬 AI 질문) 검사 전부 유지 통과.

> 주의: 스모크는 **가짜 DOM 스텁**이다. 실제 브라우저 레이아웃·시각 렌더링·실제 IndexedDB·포인터 제스처·모바일 시트 실동작은 이 컨테이너에서 확인하지 못했다(수동 필요).

### 13.7 P2 수동 체크리스트 (미검증 — 실제 브라우저)

1. PC 1440×900: 상단바가 `◆ PPLAN` + 중앙 둥근 입력 + 우측 4아이콘으로 한 줄에 들어오고, 캔버스 우상단 플로팅 필이 캔버스를 가리지 않는지(노드와 겹침 없는지).
2. 첫 열기: 항목 6개·노드 3개가 넓은 간격으로 배치되고 연결선 2개가 1.5px 은은한 곡선으로 보이는지, 미니맵이 숨겨져 있는지(◫ 또는 M 으로 표시).
3. 노드 선택 시 하단 선택 필이 나타나고 해제 시 사라지는지, 그룹·고정·접기 동작 회귀 없는지.
4. 좌측 요약 칩: 3칩만 보이고 지난 마감 0건이면 숨김 → 항목 마감일을 과거로 바꾸면 `지난 마감` 칩이 나타나는지.
5. 모바일 390px: 헤더 → 둥근 빠른 입력 → 3칩 → 2줄 카드(카테고리 칩) → 하단 탭 순서가 첫 화면에 들어오고, 큰 보라 AI 카드가 없는지. 🔔 클릭 → 질문 시트가 바로 열리고 답변·보류가 동작하는지. ⇅ 동기화 시트·검색·PC 전환도 같은 클릭으로 닫히지 않는지.
6. `browser-selftest.html` 실행(새 시드 문자열 반영) + 기존 회귀(드래그·그룹·검색·질문 보류·모바일 전환).

### 13.8 P2 PR 요약

- 브랜치: `feat/pplan-p2-minimal-ui` → base `main` (병합 안 함 — OPEN PR)
- 요약: 상단바 단일화·캔버스 툴바 플로팅 필·미니맵 기본 숨김·경량 기본 시드(6항목·3노드·넓은 간격)·얇은 연결선·여백 있는 카드·요약 스트립 3칩+조건부 지난 마감·모바일 첫 화면 정리(AI 카드 제거, 3칩, 2줄 카드). 자동 검증 3종·대비 100% 통과.

---

## 14. P2 v2 좌측 목록 3블록 개편 · 연결선 화살표 제거 · 기획 원칙 문서 (2026-12-25)

> 작성: 2026-12-25 · 브랜치: `feat/pplan-p2-minimal-ui` (PR #3, base `main` — 병합 안 함)
> 피드백: 사용자 인터뷰 답변 **1A · 2A · 3B** + “노드부분 저 연결끝에 화살표 모양없애고. 좌측 내목록 구성을 싹 수정해야겠다. 아예 눈에 안들어오네” / “완료했다고 사라지는게 아니라 밑줄그었음 좋겠고, 할일과 다가오는마감이 뭐가 다른지 모르겠고, 프로젝트는 더 분리됐음좋겠고”
> 최상위 기준: [`docs/PPLAN-CORE-PRINCIPLES.md`](./PPLAN-CORE-PRINCIPLES.md) (사용자 전달 원문 01~15)
> P0/P1/P2 계약(`store.updateItemProperties`, `exportStateToJson`, `importState`, `getSummaryCounts`, `sync.js`, IndexedDB `life-os-v3-db`/`life-os-v3`/`VERSION = 3`)은 그대로 유지했다.

### 14.1 캔버스 연결선 화살표 제거

- `prototype/src/canvas.js` `renderEdges()`: SVG `<defs>` + `<marker id="arrow-*">` 세 화살촉과 `marker-end` 속성을 제거했다. 이제 모든 연결선(`관련 정보` · `상위·하위` · `선행·후속`)은 화살표 없는 곡선 하나(`.edge-line`, 1.5px · opacity .82 · 은은한 색 `#8b7cf6` / `#9aa0ad` / `#b8a06a`)로만 렌더링된다. `edge-hit`(16px 투명 히트 영역)와 선택·호버 강조는 유지.
- `prototype/index.html` · `prototype/styles.css` 에는 `<marker>` / `marker-end` 가 없음을 정적 검사로 고정했다.

### 14.2 좌측 '내 목록' 3단 구성 개편 (`1A · 2A · 3B`)

기존 7개 쪼개진 섹션(`오늘 일정`, `다가오는 마감`, `프로젝트 · 하위 작업`, `할 일`, `장보기`, `완료`, `메모`)을 폐기하고 **3개 블록**으로 재구성했다.

| 블록 | 내용 | 규칙 |
|---|---|---|
| **① `할 일`** (`data-list-block="tasks"`) | 일반 할 일 + 일정(`event`) 통합 | 예정·마감 임박은 별도 섹션 없이 **날짜 배지**로만 강조(`오늘` · `D-2` · `12/27` · `지남 12/20`). 프로젝트 및 하위 작업은 여기에 중복 표시하지 않음. 날짜 → 중요 → 생성순 정렬(상태 무관) |
| **② `프로젝트`** (`data-list-block="projects"`) | 하위 작업이 있는 프로젝트 | 윗 `할 일` 과 **구분선**(`.lblock + .lblock` border-top) + **카드 컨테이너**(`.lblock-projects .lblock-body`, `--panel-2`·1px 테두리·12px 라운드)로 분리. 각 프로젝트마다 **진행률 바**(`.proj-bar`/`.proj-bar-fill`, 말단 작업 기준, `role="progressbar"`) + 라벨(`1/2 · 50%`) + **하위 작업 트리**(`.proj-kids` 왼쪽 가이드선, depth 1~2 = `.row-sub`/`.row-sub2`) |
| **③ `메모 · 장보기`** (`data-list-block="notes"`) | `note`(메모) + `category: 'shopping'`(장보기) 항목 | 맨 아래 별도 블록. 완료한 장보기 항목도 제자리 취소선으로 유지 |

- **2A 완료 항목 제자리 취소선**: 완료(`done`) 항목을 목록에서 제외하거나 `완료` 섹션으로 옮기지 않는다. 원래 자리 그대로 `text-decoration: line-through`(1.5px, `--faint`) + 제목·날짜 배지·보조 아이콘 muted 처리(별도 `완료` 블록 없음). 정렬 키에 `status` 가 없어 체크만으로 위치가 바뀌지 않는다. 프로젝트 하위 작업·장보기 항목도 동일.
- **0건 블록 숨김**: `blockHtml()` 이 `count === 0` 이면 빈 문자열을 반환한다(기본 시드는 `할 일`·`프로젝트` 2블록만 표시, 메모·장보기 항목을 추가하면 3번째 블록이 나타남). 세 블록이 모두 비면 안내 문구 한 줄.
- **시각적 위계**: 행 높이 30px → **36px**, 본문 12.5px → **13.5px**, 체크 원 16 → 18px, 블록 제목 14px + 왼쪽 색 막대(`할 일` 보라 · `프로젝트` 틸 · `메모 · 장보기` 회색) + 개수 필, 블록 사이 16px 여백·구분선. 날짜 배지는 999px 라운드 배지(`오늘` 노랑 · `D-N` 보라 · `지남 N/NN` 빨강 · `12/27` 회색).
- **데이터 계층**: `store.js` 에 순수 모델 `buildLeftListModel(state, today)` · `leftDateBadge(item, today)` · `LEFT_LIST_BLOCKS` 를 추가하고 `app.js` 가 이를 그대로 렌더링한다(요약 스트립 `getSummaryCounts`/`filterItemsBySummary` 는 기존 그대로).
- 블록 제목을 누르면 블록별 접기(`data-sec-toggle`), 프로젝트 행의 `▾/▸` 로 하위 작업 트리 접기(`collapsedParents`)는 기존 동작 유지. 요약 칩 필터 뷰(`activeFilter`)도 기존 그대로 동작한다.

### 14.3 기획 원칙 문서

- **`docs/PPLAN-CORE-PRINCIPLES.md`** 신규: 사용자가 2026-12-25 전달한 **「피플랜(PPLAN) — 서비스 기획 의도 및 핵심 설계 원칙 (01~15)」** 원문을 01~15 전체 절로 정리해 저장했다. 앞으로의 기획·디자인·UX/UI·기능·AI 연동 판단의 최우선 기준으로 이 저장소에 둔다.

### 14.4 변경 파일

| 파일 | 변경 |
|---|---|
| `prototype/src/canvas.js` | `renderEdges()` 에서 `<defs>`/`<marker>`/`marker-end` 제거 (화살표 없는 곡선만) |
| `prototype/src/store.js` | `LEFT_LIST_BLOCKS` · `shortMonthDay` · `leftDateBadge` · `buildLeftListModel` 추가 (3블록 모델·완료 제자리·날짜 배지) |
| `prototype/src/app.js` | 좌측 일반 뷰를 3블록 렌더로 교체(`blockHtml` · `projectHtml` · 진행률 바 · 트리), `rowHtml` 날짜 배지·`hideProgress`·`data-status`, `listState.collapsedSections` 기본 접힘 제거, 구 `sectionHtml`/`dateInfo` 제거 |
| `prototype/styles.css` | 행 36px·13.5px 확대, 날짜 배지(999px), P2 v2 블록 CSS(`.lblock`·구분선·프로젝트 카드·`.proj-bar`·`.proj-kids`), 2A `is-done` 취소선·muted |
| `prototype/index.html` | 변경 없음(좌측 셸·`#left-scroll` 그대로) — 화살표 마커는 원래 없음 |
| `prototype/tests/browser-selftest.html` | P2 v2 검사 추가: 3블록(기본 2블록만·빈 메모 숨김), 진행률 바·트리, 완료 항목 제자리 `is-done` 유지, `edge-layer` marker 없음 |
| `docs/PPLAN-CORE-PRINCIPLES.md` | **신규** — 기획 의도·핵심 설계 원칙 01~15 원문 |
| `docs/PPLAN-HANDOVER-LOG.md` | 이 기록(14장) |
| `verification/logic_tests.js` | [20] P2 v2 3블록 모델·날짜 배지·제자리 취소선·진행률·메모/장보기 28검사 추가 |
| `verification/run_static_checks.py` | 구 30px 행 검사 → 36px 여유 행으로 갱신 + P2 v2 정적 검사 14개·대비 쌍 9개 추가 |
| `verification/run_dom_smoke.py` | P2 v2 스모크 4스텝 추가(3블록·제자리 취소선·메모/장보기·화살표 제거) |
| `verification/*_report.json`, `_combined_*.js` | 3종 자동 검증 재실행 결과 |
| `README.md` | 좌측 리스트·검증 수치를 P2 v2 기준으로 갱신 |

### 14.5 자동 검증 결과 (2026-12-25, 이 브랜치에서 실행)

```bash
python3 verification/run_logic_tests.py
python3 verification/run_static_checks.py
python3 verification/run_dom_smoke.py
```

| 검증 | 결과 | 비고 |
|---|---|---|
| 로직 (`run_logic_tests.py`, QuickJS) | **337 / 337 통과, 실패 0** | 기존 309 + [20] P2 v2 28검사 |
| 정적 (`run_static_checks.py`) | **176 / 176 통과, 실패 0** | 기존 153(행 구조 검사 1개 갱신) + P2 v2 정적 14 + 대비 9쌍 |
| WCAG 대비 (`contrast_report.json`) | **48 / 48 통과** | 기존 39 + P2 v2 날짜 배지·진행률 바·완료 취소선 등 9쌍 |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **43 / 43 통과, 실패 0** | 기존 39 + P2 v2 4스텝 |

**새로 검증한 내용**
- 3블록 모델: 기본 시드 → `할 일` 3(일정 2 + 운동 30분) / `프로젝트` 1(진행률 1/2 · 50%, 하위 트리 2) / `메모 · 장보기` 0. 하위 작업은 `할 일` 에 중복 없음.
- 날짜 배지: 마감 D+2 → `D-2`, 예정 오늘 → `오늘`, 7일 밖 마감 → `1/4`, 지난 마감 → `지남 12/20`, 예정 D+2 → `D-2`(예정).
- 2A 제자리 취소선: `운동 30분` 완료 체크 후에도 같은 인덱스·같은 순서, 모델 키는 `tasks/projects/notes` 3개뿐(별도 완료 블록 없음). 하위 작업 완료 → 트리 제자리 + 진행률 2/2 · 100%, 프로젝트도 유지. 장보기 완료 → 메모·장보기 블록 순서 불변.
- 진행률 재계산: 새 하위 작업 추가 시 2/3 · 67%, `할 일` 에는 미중복.
- 보관(`archived`) 항목은 블록에서 제외.
- DOM 스텁: 기본 시드에서 `data-list-block="tasks"/"projects"` 만 렌더(빈 `notes` 숨김), 구 섹션 문자열 없음, `proj-bar-fill width:50%`·`proj-kids`·`row-sub`·`row-date soon/today` 존재. 완료 체크 후 같은 순서·`is-done` 행 유지. 메모·장보기 추가 시 3번째 블록 표시. `edge-layer` 에 `marker`/`defs`/`marker-end` 없음, `edge-line` 2개.
- 정적: `marker-end`/`svgEl('marker'`/`arrow-` 부재, 3블록 렌더·0건 숨김·프로젝트 진행률 바·트리·구분선·카드 CSS, `is-done` line-through+`--faint`, 날짜 배지 CSS, 기획 원칙 01~15 문서 수록.

> 주의: 스모크는 **가짜 DOM 스텁**이다. 실제 브라우저 레이아웃·시각 렌더링·IndexedDB·모바일 실동작은 `NYUNYU004/daily-memo` Pages 미리보기에서 원격 브라우저로 직접 확인했다(14.6).

### 14.6 미리보기 재배포·브라우저 확인

- `NYUNYU004/daily-memo` `main` 에 `prototype/` 전체를 반영해 재배포하고 `pages build and deployment` 성공을 확인했다(아래 “미리보기 확인” 참고).
- 라이브 URL: https://nyunyu004.github.io/daily-memo/ — 기본 시드로 초기화 후 PC(1920px)·모바일 390px 캡처, `tests/browser-selftest.html` 통과 확인.
- 캡처: `downloads/pplan-p2-v2-pc.png` · `downloads/pplan-p2-v2-mobile.png`

### 14.7 P2 v2 PR 요약

- 브랜치: `feat/pplan-p2-minimal-ui` → base `main` (병합 안 함 — OPEN PR #3)
- 요약: 연결선 화살표 제거(화살표 없는 1.5px 은은한 곡선) · 좌측 `내 목록` 3블록 개편(`할 일` / `프로젝트` 진행률 바+트리 / `메모 · 장보기`, 1A·2A·3B) · 완료 항목 제자리 취소선(2A) · 날짜 배지 · 0건 블록 숨김 · `docs/PPLAN-CORE-PRINCIPLES.md`(01~15) 추가 · 자동 검증 3종·대비 100% 통과.

---

## 15. P2 v3 — 모바일 체크 순서 고정 · 선택(optional) 체크 · 구버전 데모 시드 자동 갱신 (2026-12-25)

> 작성: 2026-12-25 · 브랜치: `fix/pplan-mobile-checklist-parity` (base `origin/main` = `e0bc22b`, P2 v2 PR #3 병합 후)
> 사용자 제보(모바일/구시드 실사용 테스트): ① “장보기는 순서이동되는데?” ② “다가오는마감은 누르면사라짐” ③ “가전구매견적?저건왜 체크안돼?”
> P0/P1/P2 계약(`store.updateItemProperties`, `exportStateToJson`, `importState`, `getSummaryCounts`, `sync.js`, IndexedDB `life-os-v3-db`/`life-os-v3`/`VERSION = 3`)은 그대로 유지했다. `main` 병합 없음(OPEN PR).

### 15.1 모바일 목록을 PC 와 같은 3블록(1A · 2A · 3B)으로 통일 — `prototype/src/mobile.js`

- 모바일 뷰가 자체 필터링(`status === 'todo'`, `shopping.sort((a,b) => done…)`, 별도 마감 섹션)을 하던 것을 버리고, PC 좌측 `내 목록`과 같은 **`store.js` 의 `buildLeftListModel(s, today)` · `leftDateBadge(item, today)`** 를 그대로 쓴다(단일 출처).
  - ① **`할 일`** (`#m-sec-today`, 기존 ID 유지) — 일반 할 일 + 일정 통합, 날짜 배지(`오늘` · `D-2` · `12/27` · `지남 12/20`)로만 강조. **별도 `다가오는 마감` 섹션(`#m-sec-upcoming`) 제거.**
  - ② **`프로젝트`** (`#m-sec-projects` 항상 렌더) — 프로젝트별 `.m-card.m-proj[data-m-project]` + 진행률 바(`role="progressbar"`) + 하위 작업 직접 노출(`.m-subrow`, depth 2 `.m-subrow2`). 하위 작업은 완료돼도 트리 제자리 유지.
  - ③ **`메모 · 장보기`** (`#m-sec-notes`) — `note` + `category:'shopping'` 항목. 0건이면 블록 자체를 숨긴다(PC 와 동일). 메모 행은 체크박스 없음(PC 와 동일).
- **2A 제자리 취소선**: 완료(`done`) 항목을 제외·재정렬하지 않는다. 체크하면 같은 자리에서 `is-done` 취소선(1.5px · `--faint`) + 메타/편집 버튼 muted. 장보기 완료도 `메모 · 장보기` 블록 제자리. 위치 이동 버그의 원인이던 `shopping.sort(...)` 및 `status === 'todo'` 필터를 삭제했다.
- **선택(optional) 표시**: `is-optional` 행은 이탤릭 제목 + 점선 체크 원. 체크 버튼(`data-m-check`)은 모든 task 행(선택 포함)에 렌더된다.
- **요약 칩 3개 유지**(`오늘` · `마감` · `프로젝트`, 정적 검사 계약 유지): `오늘` → `#m-sec-today`, `마감` → 할 일 블록의 첫 날짜 배지(`.m-chip.soon` / `.overdue`, 없으면 `#m-sec-today`), `프로젝트` → `#m-sec-projects`. 하단 `장보기` 탭은 `#m-sec-notes` 로 스크롤한다.
- **호환**: `.mobile-frame` · `#m-nlp-input` · `#m-sec-today` · `#m-sec-projects` · `.m-card[data-m-project] .m-row` · `m-row-main` · `m-cat` · `m-summary`(3칩) · `m-tabs` 순서 등 `browser-selftest.html`·스모크가 의존하는 셀렉터/마크업을 유지했다. 구 `dueLabel()` 은 `leftDateBadge()` 로 대체.

### 15.2 `selected`/`optional` 상태 항목 체크 — `prototype/src/store.js`

- **`store.toggleDone(id)`**: 클릭한 항목 자체가 `status === 'optional'` 이어도 `done` 으로 완료 처리하고, 다시 클릭하면 `todo` 로 복원한다.
  - 이전에는 `toggleDone` 내부 스택 루프가 `optional` 을 건너뛰어 **선택 항목을 눌러도 아무 일도 일어나지 않았다**(사용자 제보 “가전구매견적? 저건 왜 체크 안 돼?” — 구 21개 시드의 `가전 구매 견적` 이 `status: 'optional'`, `category: 'shopping'`).
  - 하위 작업을 함께 완료할 때 **선택(optional)·보관·취소 하위 작업은 그대로 둔다**(기존 규칙 유지 — 진행률 분모에서도 제외).
  - `archived` · `cancelled` 항목은 `toggleDone` 으로 상태가 바뀌지 않는다.
  - 선택 하위 항목을 직접 완료하면 진행률 분모·분자가 함께 1 증가한다(완료된 leaf 는 집계 대상).
- `updateItemProperties(status:'done')` 의 기존 규칙(하위 선택 항목 유지)은 바꾸지 않았다.

### 15.3 구버전 21개 데모 시드 자동 갱신 — `prototype/src/store.js` · `prototype/src/app.js`

- **`isLegacyDemoSeed(state)`** (store.js, 순수 함수): 구 21항목 기본 데모 시드가 **사용자 편집 없이 그대로** 남아 있는지 판별한다.
  - `items` 가 정확히 21개 + 구 시드 전용 항목 `가전 구매 견적`(`LEGACY_DEMO_SEED_MARKER`) 포함
  - 모든 항목 `source` 가 `demo`/`subtask` (사용자 추가·자연어 입력 항목 없음)
  - 모든 항목 `updatedAt === createdAt` (체크·수정 등 편집 흔적 없음)
  - `rawCaptures` 비어 있음 · 질문은 모두 `open`(미답변) · 캔버스 노드 `manual`/`locked` 없음
  - `meta.seed` 가 `default`(또는 없음) — 프리셋(`preset-*`)·가져오기·동기화 상태 제외
  - 하나라도 어긋나면 `false` → 사용자 데이터로 간주하고 **절대 덮어쓰지 않는다.**
- **`migrateLegacyDemoSeed(loaded, clock)`** (store.js): 판별이 참일 때만 `seedInitialState(clock)` 의 새 P2 미니멀 시드(6항목·3노드)로 교체한 `{ state, migrated: true }` 를 돌려준다. 아니면 입력 상태 그대로 `{ state: loaded, migrated: false }`.
- **`app.js` 부팅(`boot`)**: IndexedDB 저장본을 불러온 뒤 `migrateLegacyDemoSeed` 가 참이면 배너·토스트 없이 새 시드로 `loadState` + 즉시 `adapter.save`(다음 실행부터는 새 시드로 열림). 아니면 기존처럼 저장본을 그대로 연다.

### 15.4 변경 파일

| 파일 | 변경 |
|---|---|
| `prototype/src/mobile.js` | 3블록(`할 일`/`프로젝트`/`메모 · 장보기`) 통일 — `buildLeftListModel`·`leftDateBadge` 사용, `#m-sec-upcoming`·완료 필터/재정렬 제거, `is-done`/`is-optional` 행, 날짜 배지, 마감 칩 스크롤 대상 변경, 메모 행 체크박스 제거 |
| `prototype/src/store.js` | `toggleDone` 선택(optional) 항목 직접 체크 허용(+보관·취소 가드, 하위 선택 유지), `LEGACY_DEMO_SEED_MARKER`·`isLegacyDemoSeed`·`migrateLegacyDemoSeed` 추가 |
| `prototype/src/app.js` | `boot()` 에서 구버전 데모 시드 자동 갱신(배너 없음, 사용자 데이터 보존), import 추가 |
| `prototype/styles.css` | P2 v3 모바일 CSS — `.m-row.is-done .m-title`(1.5px 취소선 · `--faint`), `.is-optional` 이탤릭/점선 체크, `.m-chip.soon`, `.m-proj.is-done`, `.m-subrow2`, 진행률 여백 |
| `prototype/tests/browser-selftest.html` | P2 v3 모바일 검사 추가(3블록·제자리 취소선·선택 항목 체크) |
| `verification/logic_tests.js` | [21] P2 v3 검사 24개 추가 |
| `verification/run_dom_smoke.py` | P2 v3 스모크 4스텝 추가 |
| `verification/run_static_checks.py` | P2 v3 정적 검사 7개 + 대비 쌍 2개 추가, 동적 id(`m-sec-*`) 등록 |
| `verification/*_report.json`, `_combined_*.js` | 3종 자동 검증 재실행 결과로 갱신 |
| `docs/PPLAN-HANDOVER-LOG.md` | 이 기록(15장) |

### 15.5 자동 검증 결과 (2026-12-25, 이 브랜치에서 실행)

```bash
python3 verification/run_logic_tests.py
python3 verification/run_static_checks.py
python3 verification/run_dom_smoke.py
```

| 검증 | 결과 | 비고 |
|---|---|---|
| 로직 (`run_logic_tests.py`, QuickJS) | **361 / 361 통과, 실패 0** | 기존 337 + [21] P2 v3 24검사 |
| 정적 (`run_static_checks.py`) | **185 / 185 통과, 실패 0** | 기존 176 + P2 v3 7 + 대비 쌍 2 |
| WCAG 대비 (`contrast_report.json`) | **50 / 50 통과** | 기존 48 + P2 v3 모바일 취소선·날짜 배지 2쌍 |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **47 / 47 통과, 실패 0** | 기존 43 + P2 v3 4스텝 |

**새로 검증한 내용**
- 모바일 3블록(스텁): 기본 시드에서 `#m-sec-today`(할 일, `m-chip today`) → `#m-sec-projects`(`m-progress-bar` · `data-m-project`) 순서, `#m-sec-upcoming`/`다가오는 마감` 없음, 빈 `메모 · 장보기` 블록 숨김.
- 모바일 체크(스텁): 할 일(`운동 30분`)·장보기(`우유 사기`) 완료 후 `data-m-item` 순서 불변 + 같은 자리 `is-done`, 메모 행에는 체크 버튼 없음.
- 모바일 선택 항목(스텁): `is-optional` + 체크 버튼 존재 → `toggleDone` 시 `done` 으로 제자리 `is-done` → 재클릭 시 `todo` 복원, 순서 불변.
- 로직: 선택 항목 직접 체크 → 완료/복원, 하위 선택 항목 직접 체크 시 진행률 +1/+1, 상위 체크 시 선택 하위 유지, 보관·취소 항목은 불변, 장보기 완료 순서 불변.
- 마이그레이션: 구 21개 시드 판별 true → 새 6항목·3노드 시드로 교체, 새 시드는 대상 아님, 그리고 `rawCaptures`·사용자 항목(`manual`)·항목 편집(`updatedAt` 변경)·답변한 질문·노드 수동 이동·프리셋(`preset-*`) 중 하나라도 있으면 false(사용자 데이터 미덮어쓰기). 스텁에서 `store.loadState` 후 6항목 렌더까지 확인.

> 주의: 스모크는 **가짜 DOM 스텁**이다. 실제 브라우저 레이아웃·IndexedDB 자동 갱신·모바일 390px 실동작은 `NYUNYU004/daily-memo` Pages 미리보기에서 원격 브라우저로 확인했다(15.7).

### 15.6 수동 체크리스트 (실제 브라우저 — 미리보기에서 확인)

1. 모바일 390px: `할 일` → `프로젝트` → (`메모 · 장보기`) 3블록만 보이고 `다가오는 마감` 섹션이 없는지.
2. 모바일에서 할 일·하위 작업·장보기 체크 → **사라지거나 순서가 바뀌지 않고 제자리 취소선**이 그어지는지, 재클릭 시 복원되는지.
3. 선택(`선택` 상태) 항목 체크 → 완료/복원 동작.
4. 구 21개 시드가 저장된 브라우저(IndexedDB)로 새로 열면 배너 없이 새 6항목 시드로 열리는지, 편집한 적 있는 저장본은 그대로 유지되는지.
5. `tests/browser-selftest.html` 통과 후 기본 시드로 초기화.

### 15.7 미리보기 재배포·브라우저 확인

- `NYUNYU004/daily-memo` `main` 에 `prototype/` 전체를 반영해 재배포하고 Pages `success` 확인.
- 라이브 URL: https://nyunyu004.github.io/daily-memo/ — 모바일 390px에서 장보기/할 일 체크 시 순서 이동·사라짐 없이 제자리 취소선 확인, `tests/browser-selftest.html` 통과 확인 후 기본 시드 초기화.

### 15.8 P2 v3 PR 요약

- 브랜치: `fix/pplan-mobile-checklist-parity` → base `main` (병합 안 함 — OPEN PR)
- PR: https://github.com/NYUNYU004/life-os-v3/pull/4 (base `main` ← head `fix/pplan-mobile-checklist-parity`, OPEN, 병합 안 함)
- 요약: 모바일 목록 3블록(1A·2A·3B) 통일·제자리 취소선(장보기 포함)·`다가오는 마감` 섹션 제거 · `optional`(선택) 항목 체크 가능 · 구 21개 데모 시드 자동 갱신(사용자 데이터 보존) · 자동 검증 3종·대비 100% 통과.

---

## 16. P3 — Tree Todo List식 노드·작업 조작감 + 모바일(PC모드 포함) 터치 드래그·패닝·핀치줌 (2026-12-26)

> 작성: 2026-12-26 · 브랜치: `feat/pplan-tree-todo-ux` (base `origin/main` = `664afe6`, P2 v3 PR #4 병합 후)
> 피드백: “Tree Todo List 기능처럼 잘 구현해 봐. 지금은 모바일 PC버전으로 해도 잘 안 옮겨지고 그럼” (다크모드 유지)
> P0/P1/P2 계약(`store.updateItemProperties`, `exportStateToJson`, `importState`, `getSummaryCounts`, `sync.js`, IndexedDB `life-os-v3-db`/`life-os-v3`/`VERSION = 3`, 좌측 3블록 `buildLeftListModel`, 모바일 뷰 `mobile.js`, 3종 엣지 `related`/`parent_child`/`sequence`)은 그대로 유지했다.
> `docs/PPLAN-CORE-PRINCIPLES.md` 01~15 를 최우선 기준으로 지켰다. `main` 병합 없음(OPEN PR).

### 16.1 모바일/터치 드래그·이동·줌 수정 (`prototype/src/canvas.js` · `prototype/styles.css`)

- **`touch-action: none`**: `#canvas-viewport` · `.canvas-viewport` · `.node` · `.node-port` · `.port-out` · `.sub-drag-handle` · `.sub-drag-ghost` 에 적용해 브라우저 기본 스크롤/핀치줌이 터치 포인터 드래그를 가로채지 않는다(모바일 PC모드 포함). `.canvas-viewport` 는 `user-select: none`·탭 하이라이트 제거.
- **활성 포인터 추적(`pointerId`)**: `pointers = new Map()` 에 `pointerId → {x, y, type}` 를 추적하고, 모든 단일 포인터 드래그(`pan` · `nodes` · `connect` · `subDrag`)는 시작한 `pointerId` 의 이벤트만 처리한다.
- **`setPointerCapture` / 해제**: 실제 이동이 시작될 때만(`drag.moved`) viewport 에 캡처한다 — 클릭·더블클릭 표적(node 제목 이름 변경 등)을 깨지 않기 위해서다. 연결 포트(`port-out`)와 하위 작업 드래그 핸들은 포인터다운 시 해당 요소에 캡처한다(`capturePointer` / `releasePointer`, 합성·미지원 환경은 try/catch 무시).
- **`pointercancel` 처리**: 노드 드래그 중 `pointercancel` → 시각 위치를 원래대로 되돌리고 저장하지 않음(`revertNodeDragVisual`). 연결 드래그 중 취소 → `cancelConnect(null)`. 팬은 현재 위치만 저장. 하위 작업 드래그는 표시만 정리하고 저장하지 않음.
- **두 손가락 핀치 줌 + 두 손가락 팬**: 두 번째 손가락 `pointerdown`(`pointers.size === 2`) 시 진행 중 단일 제스처를 되돌리고 `startPinch()`. `updatePinch()` 가 `store.js` 순수 함수 **`computePinchView(baseView, startMid, startDist, curMid, curDist, rect, opts)`** 로 줌(0.25~2.0 clamp)과 pan 을 계산한다 — 시작 중점 아래 월드 좌표가 현재 중점 아래에 머물므로 핀치 줌과 두 손가락 팬이 동시에 동작한다. 손가락 하나를 떼면 `endPinch(true)` 로 `store.setView` 저장하고 남은 손가락으로 노드가 튀지 않게 `ignoreUntilPointersClear` 로 무시한다.
- **연결 포트 터치 히트박스 확대**: `.port-out` 시각 원은 12px 그대로 두고, `.port-out::after` 36px 투명 히트박스(터치 권장 ≥32px; coarse 포인터 40px)를 추가했다. `.port-out` `touch-action: none`.
- **터치 기기 보조 크기**: `@media (hover: none), (pointer: coarse)` 에서 `.node-icon` 32px · `.node-check` 24px · `.sub-check` 20px · `.node-sub` 40px · `.sub-drag-handle`/`.sub-branch` 30px · `.port-out::after` 40px, 보조 아이콘은 기본 0.7 노출·선택/포커스 시 1.

### 16.2 Tree Todo List 핵심 워크플로우 (`canvas.js` · `store.js` · `styles.css`)

1. **빈 캔버스 더블클릭(또는 터치 두 번 탭) / `N` / `＋ 새 노드` → 제목 → Enter → 첫 하위 작업 → Enter 연속 추가**
   - `canvas.createNodeAt(clientX, clientY)` (빈 배경 `dblclick`, 터치 두 번 탭) / `createNodeAtCenter()` (`N`·`＋ 새 노드`). 새 노드는 `findOpenNodePosition` 으로 기존 노드와 겹치지 않는 빈 자리에 놓는다.
   - `startQuickCreate(nodeId)` → `editing = { nodeId, kind: 'title', chain: true }`. 제목 입력에서 Enter(`submitEditValue(..., { chain: true })`) → 제목 저장 후 **자동으로 같은 노드의 첫 하위 작업 입력(`node-sub-input`)으로 이어짐**. 하위 작업 입력에서 Enter/Tab → 추가 후 `editing = { kind: 'subtask', chain: true }` 유지(연속 추가), 빈 값 Enter·Esc·blur 로 종료. placeholder: `하위 작업 제목 — Enter 로 계속 추가 (Esc 종료)`.
   - DOM 교체 중복 blur 를 막기 위해 `suppressEditBlur` 플래그 + `inp.isConnected === false` 가드를 추가했다.
2. **하위 작업 → 독립 자식 노드로 바로 분기 (`＋` 분기 버튼)**
   - 노드의 각 하위 작업 행 오른쪽에 `.sub-branch` 버튼(`data-action="sub-branch"`, `title="자식 노드로 펼치기"`, 이미 캔버스에 있으면 `◈`).
   - `branchSubtaskToNode(parentNodeId, childItemId)` → 이미 노드가 있으면 새로 만들지 않고 `selectAndFocusNode` 로 포커스/연결 유지. 없으면 **`computeBranchNodePosition(state, parentNodeId, { sizes })`** 로 부모 오른쪽 열(`x = parent.x + 부모 너비 + gapX`)의 **빈 자리**(겹치면 아래 행으로)를 찾아 `store.placeOnCanvas(childItemId, x, y)` → 이미 있는 `parent_child` 엣지를 그대로 유지한 독립 노드가 된다(`findOpenNodePosition` 공용).
3. **노드 내 하위 작업 드래그 이동 (같은 노드 순서 변경 + 다른 노드로 이동)**
   - 하위 작업 행 왼쪽에 6점 그립 `.sub-drag-handle` 버튼(`data-action="sub-drag"`). 포인터 이벤트 기반이라 마우스·터치 모두 동작한다(`startSubtaskDrag` → `updateSubtaskDrag` → `finishSubtaskDrag`, Esc/`pointercancel` 취소).
   - 드래그 중 `.sub-drag-ghost` 고스트, 같은 노드 안에서는 행 위/아래 2px 삽입선(`.drop-before`/`.drop-after`), 다른 노드 위에서는 `.node.sub-drop-target` 점선 하이라이트.
   - 데이터 API **`store.moveSubtask(itemId, targetParentId, { fromParentId, beforeItemId })`**: 순서의 단일 출처인 `state.edges` 의 `parent_child` 엣지 순서를 바꿔 같은 노드 안 순서 변경(순서가 같으면 `changed:false`, 히스토리 미추가), 다른 노드로 옮기면 원래 상위의 `parent_child` 엣지를 제거하고 목표 상위의 `beforeItemId` 앞(없으면 맨 뒤)에 삽입한다. 순환(자기 자신/자기 하위)은 기존 `canAddEdge` 가 거부하고, `recomputeAncestorsFrom` 으로 양쪽 진행률·autoDone 을 다시 계산하며 Undo 1단계로 되돌릴 수 있다.
4. **다크모드 유지 + 노드 카드 시인성/여백 정돈**
   - 기존 다크 토큰(`--bg: #101114`, `--panel: #1a1b20`, `--canvas: #0d0e11`, `--node: #1d1f25`, `--node-2: #23252c`)은 변경하지 않았다.
   - `.node-head` min-height 50px · padding `13px 10px 10px 16px`, 제목 14px, 상태 체크 20px, 진행 카운트(`1/3`) pill 여백 확대.
   - `.node-sub` 는 `--node-2` 배경의 둥근 10px 행(34px, gap 4px, `1px` 테두리 — hover 시 `--fill` + `--line`), `.node-add-sub`(`＋ 하위 작업`) 32px·margin-top 8px·radius 9px, `.node-body` padding `0 14px 14px`.
   - 보조 아이콘(`✎`·`🔒/🔓`·`▾`)은 hover 가능한 데스크톱에서 평소 숨김 → 노드 hover/focus/selected 시 노출(잠금 아이콘은 고정 시 항상 표시), 터치에서는 0.7 기본 노출 + 선택 시 1 로 바로 누를 수 있다.

### 16.3 기존 PPLAN 기능 보존 확인

- `store.js` 단일 상태·`autoDone` 하위→상위 완료 연동·3종 엣지·좌측 3블록(`buildLeftListModel`)·`sync.js` 실시간 동기화·`mobile.js` 모바일 전용 뷰는 로직/스모크/브라우저 자가 검증에서 기존 검사 전부 통과했다.
- 기존 셀렉터(`#left-panel`, `#node-layer .node`, `#m-nlp-input`, `.mobile-frame`, `.node-sub` 등)와 IndexedDB 키·버전(3)·시드(6항목·3노드)는 바꾸지 않았다.

### 16.4 변경 파일

| 파일 | 변경 |
|---|---|
| `prototype/src/canvas.js` | 터치 포인터 추적(`pointers`/`pointerId`)·`setPointerCapture`·`pointercancel` 되돌림·핀치줌/두손가락팬(`startPinch`/`updatePinch`/`endPinch`)·빈 배경 더블클릭/두 번 탭(`createNodeAt`/`onViewportDblClick`)·`startQuickCreate`+`submitEditValue` 연속 입력 체인·`.sub-drag-handle` 포인터 드래그(고스트·삽입선·다른 노드 드롭)·`.sub-branch` 분기(`branchSubtaskToNode`)·하위 작업 행 핸들/분기 버튼 렌더·`_internal` 테스트 훅 확장 |
| `prototype/src/store.js` | `computePinchView` · `findOpenNodePosition` · `computeBranchNodePosition` 순수 함수 추가, `store.moveSubtask(itemId, targetParentId, opts)` 추가 |
| `prototype/styles.css` | P3 섹션 추가 — `touch-action: none`·`.port-out::after` 36px 히트박스·핀치/드래그 커서·노드 카드 여백/둥근 하위 작업 행/진행 카운트·`.sub-drag-handle`(6점 그립)·`.sub-branch`·드롭 삽입선/하이라이트/고스트·보조 아이콘 hover/선택 노출·터치(coarse) 확대 |
| `prototype/index.html` | 빈 캔버스 안내 문구(더블클릭·Enter 연속 추가) |
| `prototype/src/app.js` | `window.__lifeOS.seedInitialState` 노출(브라우저 자가 검증용) |
| `prototype/tests/browser-selftest.html` | P3 실브라우저 검사 15개 추가(더블클릭 생성 체인·분기·터치 포인터 드래그 순서/이동·핀치줌/두손가락팬/단일팬·pointercancel 원복·touch-action/히트박스/다크모드) |
| `verification/logic_tests.js` | [22] P3 37검사 추가(순서 변경·다른 노드 이동·거부 규칙·Undo·분기 위치·빈 자리 찾기·핀치 계산) |
| `verification/run_static_checks.py` | P3 정적 검사 12개 + 대비 쌍 4개 추가 |
| `verification/run_dom_smoke.py` | P3 스모크 4스텝 추가(연속 생성 체인·분기·이동 결과 경로·터치 제스처 상태 API) |
| `verification/*_report.json`, `_combined_*.js` | 3종 자동 검증 재실행 결과 갱신 |
| `README.md` | P3 요약·검증 수치 반영 |
| `docs/PPLAN-HANDOVER-LOG.md` | 이 기록(16장) |

### 16.5 자동 검증 결과 (2026-12-26, 이 브랜치에서 실행)

```bash
python3 verification/run_logic_tests.py
python3 verification/run_static_checks.py
python3 verification/run_dom_smoke.py
```

| 검증 | 결과 | 비고 |
|---|---|---|
| 로직 (`run_logic_tests.py`, QuickJS) | **398 / 398 통과, 실패 0** | 기존 361 + [22] P3 37검사 |
| 정적 (`run_static_checks.py`) | **201 / 201 통과, 실패 0** | 기존 185 + P3 정적 12 + 대비 쌍 4 |
| WCAG 대비 (`contrast_report.json`) | **54 / 54 통과** | 기존 50 + P3 4쌍(하위 작업 행 text-2/node-2 9.24:1 · hover 8.41:1 · 분기 버튼 7.55:1 · 삽입선 5.94:1) |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **51 / 51 통과, 실패 0** | 기존 47 + P3 4스텝 |

**새로 검증한 내용**
- `store.moveSubtask`: 같은 노드 안 순서 변경(C→A 앞 → `C,A,B`), no-op(`changed:false`), 다른 노드 맨 뒤/특정 형제 앞 이동, 원래 상위 `parent_child` 엣지 제거·새 상위 엣지 추가, 엣지 수 불변, 진행률 재계산(2/2·100%), 순환/자기 자신/없는 항목 거부, Undo 1단계 되돌림.
- `computeBranchNodePosition` · `findOpenNodePosition`: 부모 오른쪽 열(`x = parent.x + nodeW + gapX`)에서 겹치지 않는 첫 빈 슬롯(아래로 이동), 빈 캔버스는 입력 위치 그대로, 없는 부모 `null`.
- `computePinchView`: 거리 2배 → 줌 2배(중점 고정), 거리 유지 + 중점 이동 → 두 손가락 팬, 줌 상한 2.0/하한 0.25 clamp, 시작 줌 0.5·viewport rect offset 반영.
- DOM 스텁: `createNodeAtCenter` → 제목 체인 편집 → 제목 Enter 후 하위 작업 입력 → Enter 2회 연속 추가 → 빈 Enter 종료 → 하위 작업 행·드래그 핸들·분기 버튼 렌더, `branchSubtask` 노드 +1·오른쪽 배치·`parent_child` 유지·중복 호출 시 기존 노드 선택, 이동 결과 경로 재렌더 예외 없음, 활성 포인터 0/pinch null.
- 정적: `touch-action: none` 7선택자·`.port-out::after` 36px·`pointers` Map/`setPointerCapture`/`pointercancel`/되돌림·핀치·더블클릭/두 번 탭·chain/keepOpen·`sub-branch`/`computeBranchNodePosition`·`sub-drag-handle`/`moveSubtask`·노드 여백/둥근 행/다크 토큰·보조 아이콘 미디어쿼리.

> 주의: 스모크는 **가짜 DOM 스텁**이다. 실제 브라우저의 포인터 제스처·터치·핀치·레이아웃은 16.7 미리보기 브라우저 확인에서 검증했다.

### 16.6 수동 체크리스트 (PC + 모바일 PC모드)

1. PC: 빈 캔버스 더블클릭 → 제목 입력 → Enter → 하위 작업 입력이 바로 뜨고 Enter 로 줄줄이 추가, Esc/빈 Enter 로 종료.
2. PC/터치: 하위 작업 행 왼쪽 그립을 끌어 같은 노드 안 순서 변경(삽입선 표시), 다른 노드 위에 놓아 상위 이동(점선 하이라이트), Esc/취소 시 변화 없음.
3. 하위 작업 행 오른쪽 `＋` 분기 → 부모 오른쪽 빈 자리에 독립 자식 노드 + `parent_child` 곡선 유지, 다시 누르면 기존 노드로 포커스.
4. 모바일(PC모드 포함): 한 손가락 팬, 노드 드래그, 연결 포트 드래그(넓은 히트박스), 두 손가락 핀치줌·두 손가락 팬, 스크롤이 드래그를 가로채지 않음, `pointercancel` 시 노드 원위치.
5. 다크모드 색 유지 · 노드 헤더/둥근 하위 작업 행/`＋ 하위 작업`/`1/3` 카운트 여백 · 보조 아이콘 hover/선택 노출.
6. `tests/browser-selftest.html` 전체 통과 후 기본 시드로 초기화.

### 16.7 미리보기 재배포 · 실브라우저 확인

- `NYUNYU004/daily-memo` `main` 에 `prototype/` 전체(`index.html` · `styles.css` · `src/*` · `tests/browser-selftest.html` · `README.md`)를 반영하고 GitHub Pages `pages build and deployment` 성공을 확인했다(최종 미리보기 커밋 `9899423`(JS 수정 `c43b7f7`, 노드 헤더 여백 `9899423`)).
- 라이브 URL: https://nyunyu004.github.io/daily-memo/ — 서빙 중인 `index.html` · `styles.css` · `src/store.js` · `src/canvas.js` · `tests/browser-selftest.html` 이 이 브랜치 파일과 바이트 단위로 동일함을 확인했다.
- **`tests/browser-selftest.html` 실제 Chromium(원격 브라우저, 1920×945) 실행 결과: 통과 55 · 실패 0** (기존 40 + P3 15).
  - 빈 캔버스 더블클릭 → 새 노드 + 제목 입력 포커스 → 제목 Enter → 첫 하위 작업 입력으로 자동 이동 → Enter 연속 추가(2개) → Esc 종료·순서 저장.
  - 하위 작업 `＋` 분기 → 부모 오른쪽 빈 자리(`1120,500`)에 독립 자식 노드 + `parent_child` 유지 · 노드 1개만 증가, 재클릭 시 기존 노드로 포커스.
  - `pointerType: 'touch'` 합성 포인터 드래그: 같은 노드 안 순서 변경(둘째 → 첫 자리), 다른 노드 위로 드롭 → 상위 항목 이동(`parent_child` 재연결) + 토스트.
  - 두 손가락 핀치 줌(거리 100→200px → zoom 1→2, 중점 고정 · 상한 2.0), 두 손가락 팬(pan `-202,-268` → `-162,-238`, +40/+30), 단일 손가락 팬(+40/+20), `pointercancel` → 노드 위치 원복·저장 안 함.
  - 계산 스타일: `touch-action: none` (#canvas-viewport · .node · .port-out · .sub-drag-handle 모두 `none`), `.port-out::after` 36×36px, 다크모드 유지(노드 `rgb(29,31,37)` = `#1d1f25`, 캔버스 `rgb(13,14,17)` = `#0d0e11`).
- **실브라우저 검증에서 발견해 이 브랜치에서 고친 것**
  1. 하위 작업 Enter 연속 추가가 DOM 교체 시 발생하는 `focusout` 중복 처리로 입력이 닫히던 문제 → `submitEditValue` 전환·재렌더 전체를 `suppressEditBlur` 로 감쌈 (`cb2ca29`).
  2. P3 포인터 변수 정리 중 `let edgeMenuEdgeId = null;` 선언이 빠져 ES 모듈 strict 모드에서 `hideEdgeMenu`/`clearSelection`/배경 클릭 팬이 `ReferenceError` 로 중단되던 문제 → 선언 복구 + 정적 검사 가드 (`0dd116f`). (가짜 DOM 스텁은 비-strict 라 잡지 못함 — 실브라우저 단일 손가락 터치 팬 실패로 드러남.)
  3. 노드 헤더 제목이 `PPLAN 출시 준…` 로 잘리던 문제 → 보조 아이콘 20px · 헤더 gap 6px · 진행 pill 여백으로 조정, 제목 전체 표시 확인.
- 스크린샷: `downloads/pplan-tree-ux-pc.png` — PC 다크모드(1920×945), 기본 시드(6항목·3노드). 둥근 하위 작업 행 · `1/2` 카운트 · `＋ 하위 작업` · 보조 아이콘 숨김(호버 시 노출) 확인.
- 테스트 후 설정 ⚙ → **초기화 (기본 데이터로)** 로 기본 시드 복원: 항목 6 · 노드 3 · 엣지 2 · view `{zoom:1, panX:24, panY:16}` 확인(IndexedDB에 즉시 저장됨).

### 16.8 P3 PR 요약

- 브랜치: `feat/pplan-tree-todo-ux` → base `main` (병합 안 함 — OPEN PR)
- PR: https://github.com/NYUNYU004/life-os-v3/pull/5 (base `main` ← head `feat/pplan-tree-todo-ux`, OPEN, 병합 안 함)
- 요약: 모바일(PC모드 포함) 터치 드래그·패닝·핀치줌(`touch-action: none` · `pointerId` 추적 · `setPointerCapture` · `pointercancel` 원복 · `computePinchView` · `.port-out::after` 36px 히트박스) + 빈 캔버스 더블클릭/두 번 탭 → 제목 Enter → 첫 하위 작업 → Enter 연속 추가 + 하위 작업 `＋` 분기(`computeBranchNodePosition`) + 왼쪽 그립 포인터 드래그 순서 변경·다른 노드로 이동(`store.moveSubtask`) + 다크모드 유지·노드 카드 여백/둥근 하위 작업 행/보조 아이콘 hover·선택 노출. 자동 검증 3종(398/201/51)·대비 54 통과, 실브라우저 `browser-selftest.html` **55/55 통과**, 미리보기 `https://nyunyu004.github.io/daily-memo/` 반영·기본 시드 초기화 완료.

---

## 17. P4 — PC '오늘 보기' 벤토 대시보드 · 모바일 홈 벤토 · 드래그 재배치/원클릭/전환 모션 (2026-12-27)

> 작성: 2026-12-27 · 브랜치: `feat/pplan-bento-today-view` (base `origin/main` = `56442ea`, PR #7 자동 정렬 병합 후)
> 요청: 사용자가 확인한 시안(`downloads/pplan-bento-pc.png`, `downloads/pplan-bento-mobile.png`) 방향대로 PC '오늘 보기' + 모바일 홈 벤토 대시보드를 구현하고, "모션도 저런 식으로 구현 가능해야 해" — 벤토 카드 드래그 재배치(기울기·점선 슬롯·스왑·localStorage) · 원클릭 탄성 피드백 · 완료 행 전환 · 진행률 바/링/뷰 전환 transition.
> 기존 계약 보존: IndexedDB `life-os-v3-db`/`life-os-v3`, `VERSION = 3`, `items`/`edges`/`questions`/`canvas`, `sync.js` 실시간 동기화, 노드 캔버스(자동 정렬·연결선 우회 라우팅·터치 드래그·핀치·Undo), 좌측 목록(시간순/프로젝트별), `buildLeftListModel` 3블록. `main` 병합 없음(OPEN PR).

### 17.1 PC '오늘 보기' 벤토 대시보드 (`store.js` · `app.js` · `index.html` · `styles.css`)

- **보기 전환**: 상단바에 `오늘 보기` ↔ `노드 캔버스` 세그먼트 스위치(`#view-today` · `#view-canvas`, `aria-pressed`). 기본 진입은 기존 노드 캔버스(`settings.pcView` 없음/`canvas`) 그대로. 전환은 `#today-view.is-active` / `.workspace.is-behind` + opacity·transform transition(.22~.38s, `cubic-bezier(.3,1.5,.5,1)`). 오늘 보기에서 캔버스 단축키는 비활성.
- **상단 KPI 4카드** (`#today-kpis`): 오늘 할 일(남은 수 + 완료 수/전체) · 밀린 일 · 진행 중 프로젝트 · 완료율 %(SVG 링, `stroke-dashoffset` transition). 클릭 → 해당 `summary` 필터를 노드 캔버스 좌측 목록에 적용하고 캔버스로 이동.
- **벤토 카드 4종** (`#today-cards`, 2열 그리드): ① `긴급 · 오늘 할 일` — 밀린 일(긴급 배지, [완료][오늘로][이동]) + 오늘 할 일([완료][내일로][이동]) ② `AI 확인 대기` — 지금 대기(due) 질문 + 선택지 원클릭(`오늘로 확정` = `store.confirmQuestionToday`, 나머지 선택지, `보류` = 내일 오전 9시) ③ `진행 중 프로젝트` — 말단 작업 기준 진행률 바(`width` transition) + `D-N` + 클릭 시 캔버스의 프로젝트 노드로 포커스 ④ `다가오는 일정 · 장보기` — 다가오는 마감(`D-N`)·장보기([완료])·메모([확인] → 속성 편집 시트) · 빈 상태 안내.
- **원클릭 → 즉시 store 반영**: 완료 `store.toggleDone` / 내일로·오늘로 `store.updateItem` / 질문 `confirmQuestionToday`·`answerQuestion`·`snoozeQuestion` — 모두 기존 `commit` 경로라 Undo(히스토리)와 `sync.js` 의 `meta.updatedAt/editSeq` 동기화 트리거를 그대로 탄다. 토스트에 `되돌리기` 액션.
- **속성 편집 시트**: 오늘 보기에서 행 제목·메모 [확인] 을 누르면 기존 인라인 편집기를 `#inline-editor.today-sheet`(우측 플로팅)로 띄운다(캔버스/모바일의 기존 편집기 그대로).
- **행 모션**: 완료/미루기 클릭 시 해당 행을 `bentoLeaving` 에 잠시 남겨 `.bento-row.is-leaving`(취소선 + 초록빛 → 오른쪽으로 사라짐, `bentoRowOut`)을 보여 준 뒤 목록에서 제거. 질문도 `.bento-q.is-answered` 로 빠지는 모션.

### 17.2 벤토 카드 드래그 재배치 모션 (`prototype/src/bento.js` 신규)

- 카드 머리의 그립(`[data-bento-grip]` ⠿)을 포인터로 끌면(마우스·터치 공용):
  - 끌고 있는 카드는 `position: fixed` + `transform: translate(...) rotate(-1.5deg) scale(1.02)` + `z-index: 200` + 깊은 그림자(`0 36px 72px rgba(0,0,0,.66)`).
  - 원래 자리에는 점선 슬롯 `.bento-slot`(`border: 2px dashed rgba(139,124,246,.75)`)이 남고, 다른 카드 위로 지나가면 앞/뒤 자리로 이동한다(2열 그리드 = 좌우 절반, 1열 = 위아래 절반 판정).
  - 놓으면 슬롯 자리로 `cubic-bezier(.3,1.5,.5,1)` 220ms 로 돌아가 DOM 순서 확정 + `is-settling` 팝. `pointercancel`/이동 없음 = 원래 자리 복원. 키보드: 그립 포커스에서 ←/↑ 이전, →/↓ 다음.
  - 순서는 `localStorage['pplan:bento-order']` 에 4키 순열로 저장(PC·모바일 공용, `normalizeBentoOrder` 로 누락·중복 보정). PC `#today-cards` 와 모바일 `.m-bento` 모두 같은 `attachBentoDrag` 사용.

### 17.3 모바일 홈 벤토 + 하단 탭(`mobile.js`)

- 첫 화면(`오늘` 탭)을 벤토로: 2×2 KPI(오늘·밀린·프로젝트·완료율 링) → `.m-bento` 카드 4종(지금 처리할 일 [완료][내일로·오늘로] · AI 확인 대기 [`오늘로 확정`/첫 선택지][보류][+N개] · 프로젝트 진행률 · 다가오는 일정·장보기) — PC 와 같은 `buildBentoModel`/`bentoPostponePatch`/`bentoTodayPatch`/`confirmQuestionToday` 사용, 같은 leaving 모션·진행률 transition.
- 하단 탭을 `오늘` · `목록` · `캔버스` 3개로: `목록` 은 기존 3블록 목록(할 일/프로젝트/메모·장보기 + 요약 칩 3개)을 DOM 에 유지한 채 패널 전환(탭 전환 시에만 `mPanelIn`). `캔버스` 는 `body.m-canvas` 로 PC 노드 캔버스를 모바일 화면에 띄우고(390px 폼 미리보기에서는 390px 컬럼), 하단 탭은 그대로 유지해 되돌아온다. 프로젝트 카드 탭 → 캔버스 탭 + 해당 노드 포커스.
- 기존 모바일 셀렉터(`m-summary`, `m-sec-today`, `m-sec-projects`, `m-sec-notes`, `data-m-item`, `data-m-check`, `data-m-edit`, `m-progress-bar` 등)는 그대로 유지.

### 17.4 변경 파일

| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | `BENTO_CARD_KEYS/LABEL` · `normalizeBentoOrder` · `moveBentoKey` · `bentoPostponePatch` · `bentoTodayPatch` · `bentoQuestionPrimary` · `buildBentoModel` · `store.confirmQuestionToday(id)` 추가 |
| `prototype/src/bento.js` (신규) | `BENTO_ORDER_STORAGE_KEY('pplan:bento-order')` · `parseBentoOrder` · `serializeBentoOrder` · `readBentoOrder` · `writeBentoOrder` · `attachBentoDrag`(포인터/터치 드래그·점선 슬롯·기울기·키보드) |
| `prototype/src/app.js` | `renderToday` · KPI/벤토 카드/질문 렌더 · 원클릭 액션(완료/내일로/오늘로/이동/프로젝트/질문) · leaving 모션 관리 · 진행률 바/링 애니메이션 · `setPcView` · `openItemOnCanvas` · `setMobileTab`/`openMobileCanvasItem` · `applyLayout` 의 뷰 전환·`today-mode` · 인라인 편집기 `today-sheet` · 캔버스 단축키 가드 · `__lifeOS.renderToday/setPcView/setMobileTab` 노출 |
| `prototype/src/mobile.js` | 탭 구조(오늘/목록/캔버스) · 오늘 탭 벤토(KPI·지금 처리할 일·AI 확인 대기·프로젝트 진행률·다가오는 일정) · 목록 탭 기존 3블록 유지 · 원클릭 액션/leaving/드래그/진행률 애니메이션 · `setTab/getTab` 노출 |
| `prototype/index.html` | 상단 보기 전환 스위치 · `#today-view`(`#today-kpis`, `#today-cards`) |
| `prototype/styles.css` | P4 섹션(약 640줄): 벤토 토큰(#0f1115/#161a23/#8b7cf6) · view-switch · today-view/workspace 전환 transition · KPI·벤토 카드·행·버튼·질문·프로젝트 바·`.bento-slot`·is-dragging/is-settling/is-leaving/is-answered/bentoPop/bentoRowOut · 진행률 width/링 dashoffset transition · today-sheet · 모바일 KPI/벤토/탭/캔버스 모드(390px 미리보기 정렬 포함) |
| `prototype/tests/bento-selftest.html` (신규) | 실브라우저 자가 검증 54검사(뷰 전환·KPI·드래그 기울기/점선 슬롯/스왑/저장/취소/키보드·원클릭 완료 모션·링/바 transition·내일로·AI 확정/보류·KPI 필터·모바일 벤토/탭/캔버스/모바일 드래그) |
| `prototype/tests/preview-frame.html` (신규) | QA·스크린샷용 크기 지정 iframe 미리보기(`?w=1440&h=900&view=today`, `?w=390&h=844&view=today`) |
| `verification/logic_tests.js` · `run_logic_tests.py` | [25] P4 37검사 추가, `bento.js` 로드 |
| `verification/run_static_checks.py` | P4 정적 12검사 + 대비 쌍 13개 추가, `bento.js` 문법/import 대조 포함 |
| `verification/run_dom_smoke.py` | `bento.js` 로드 추가 |
| `verification/*_report.json` | 3종 자동 검증 재실행 결과 갱신 |
| `README.md` | P4 행·검증 수치 반영 |

### 17.5 자동 검증 결과 (2026-12-27, 이 브랜치)

| 검증 | 결과 | 비고 |
|---|---|---|
| 로직 (`run_logic_tests.py`, QuickJS) | **454 / 454 통과, 실패 0** | 기존 417 + [25] P4 37 (카드 순서 정규화/이동/저장 · postpone/today 패치 · 질문 대표 선택지 · 시드 모델 KPI/focus/질문/프로젝트/다가오는 · 완료·미루기·Undo · 확정/보류 · 긴급/장보기/메모 · 로컬 AI 질문 확정) |
| 정적 (`run_static_checks.py`) | **233검사 · 실패 11** | P4 정적 12검사 **모두 통과**. 실패 11건은 `main`(`56442ea`) 기준선과 동일한 기존 실패(PR #6 PLAN.P P0 의 PLAN.P 브랜딩·요약 스트립·화살표 제거·노드 경계 대비 — 17.9 참고) |
| WCAG 대비 (`contrast_report.json`) | **65 / 67 통과** | P4 13쌍 모두 통과(본문 15.29 · muted 6.86 · faint 5.96 · 확인 버튼 5.68 · 긴급 배지 7.38 등). 미통과 2건은 위 기존 노드 경계 쌍 |
| 가짜 DOM 스텁 스모크 (`run_dom_smoke.py`, QuickJS) | **51스텝 · 실패 5** | `main` 기준선과 동일한 기존 5실패(요약 칩 숨김·좌측 3블록 시간순 기본·화살표·P3 체인 — PR #6/#7 이후). 신규 예외 없음 |
| **실브라우저 자가 검증** (`tests/bento-selftest.html`, Chromium 원격 브라우저, `daily-memo` Pages) | **54 / 54 통과, 실패 0** | 17.7 참고 |

### 17.6 수동 체크리스트

1. PC: 상단 `오늘 보기` → KPI 4카드 · 벤토 카드 4개. `노드 캔버스` → 기존 캔버스·좌측 목록 그대로.
2. 벤토 카드 그립(⠿)을 끌어 다른 카드 위로 → 카드가 -1.5° 기울어 떠 있고 빈 자리에 점선 슬롯, 놓으면 자리 스왑 + "카드 순서를 저장했어요" → 새로고침 후에도 순서 유지(다른 기기와는 별도 — localStorage).
3. `완료` 클릭 → 행이 취소선과 함께 사라지고 KPI·완료율 링·프로젝트 진행률 바·상단 요약·좌측 목록·캔버스 노드가 함께 갱신. 토스트 `되돌리기` → 원복.
4. `내일로` → 다가오는 일정에 D-1 로 등장. `이동`/프로젝트 카드 → 노드 캔버스로 전환 + 해당 노드 포커스. KPI 클릭 → 해당 필터 + 캔버스.
5. AI 확인 대기: `오늘로 확정`/선택지/`보류` → 질문이 빠지고 차례가 넘어온다. 연결 항목이 있으면 실행 예정일이 오늘로 반영.
6. 모바일 390px: 첫 화면 벤토 → 하단 `목록`(기존 3블록) · `캔버스`(노드 캔버스, 하단 탭 유지) → `오늘` 복귀. 모바일 카드 그립 드래그로 순서 변경.

### 17.7 미리보기 배포 · 실브라우저 검증

- `NYUNYU004/daily-memo` `main` 배포(최종 `7848f97`): `prototype/` 전체 + 신규 `src/bento.js` · `tests/bento-selftest.html` · `tests/preview-frame.html`. GitHub Pages `pages build and deployment` 성공 확인. 라이브: https://nyunyu004.github.io/daily-memo/
- **`tests/bento-selftest.html` 실제 Chromium(원격 브라우저) 실행: 통과 54 · 실패 0**
  - 뷰 전환: 기본 캔버스 → `오늘 보기` 클릭 시 `data-pc-view=today`·`#today-view.is-active`·`.workspace.is-behind`, transition opacity/transform 확인.
  - KPI(오늘 4·밀린 0·프로젝트 1·0%)/카드 4개 순서/행 버튼/AI 3질문/프로젝트 50% 바.
  - 드래그: `is-dragging` position fixed·z-index 200·그림자, transform matrix b≈-0.026(-1.5°), `.bento-slot` 2px dashed + 높이, 다른 카드 앞으로 슬롯 이동 → 드롭 후 순서 `questions,focus,projects,upcoming` · `pplan:bento-order` 저장 → 키보드 ← 원복 → `pointercancel` 원복. 모바일 `.m-bento` 터치 포인터 드래그도 동일하게 기울기/슬롯/순서 변경/저장 확인.
  - 원클릭: 완료 즉시 `store` done + `.bento-row.is-leaving` + KPI 3·25%·링 목표 dashoffset 75·상단 요약 `1/4 완료`·좌측 목록 `is-done` → 0.7s 후 leaving 정리·링 실제 75 → Undo 원복(4·0%·100). 하위 작업 추가 → 진행률 33% 바 data-pct/width/실제 폭. 내일로 → D-1 행 등장. AI `오늘로 확정`/`보류` → answered/snoozed. 프로젝트 카드 → 캔버스 + 노드 선택. KPI 밀린 일 → 캔버스 + `filter-banner`.
  - 모바일: 390px 프레임·KPI 4·벤토 카드 4·하단 탭 3개·완료 모션·목록 탭(3블록 패널)·캔버스 탭(`body.m-canvas`, app-shell 390px 폭, 하단 탭 유지)·오늘 탭 복귀·AI 확정.
- **스크린샷**: `downloads/pplan-bento-live-pc.png` (1440×900, `preview-frame.html?w=1440&h=900&view=today` 프레임 — 자연어로 원격 추가한 `우유 떨어짐`→`우유 사기`, `12월 30일 보고서 마감`, `내일 병원 예약 확인`, `메모: 대청소 계획 정리` 가 다가오는 카드에 반영된 실제 화면), `downloads/pplan-bento-live-mobile.png` (390×844, 같은 데이터).
  - 참고: 원격 브라우저의 실제 뷰포트는 1920×945 이고, 위 두 장은 지정 크기 iframe 안에서 앱을 실제 레이아웃한 뒤 그 영역을 캡처한 것이다.
- 검증 후 `daily-memo-site` 상태를 설정 ⚙ → 초기화(기본 시드 6항목·3질문·노드 3) + 노드 캔버스 보기 + 카드 순서 기본값으로 되돌렸다.

### 17.8 기준선(`main` `56442ea`)에서 이미 실패 중인 자동 검사

이번 브랜치 이전부터 `main` 에서 아래 자동 검사가 실패해 있었으며 이번 변경으로 새로 실패하게 된 검사는 없다(실행 결과 수치 동일: 정적 11 · 스모크 5 · 대비 2).

- 정적 11: `P0 브랜딩 <title>`·`상단바 ◆ PPLAN · 피플랜`·`요약 스트립 3핵심칩`·`요약 카운트 요소`·`요약 스토어 API`·`카테고리 8종·상태 5종 라벨`·`로컬 AI UI`·`P2 요약 스트립 컴팩트화`·`P2v2 화살표 제거`·`WCAG node border/canvas 2.35:1`·`node border/node 2.06:1` — PR #6 (PLAN.P PC P0, Codex) 이후 `index.html`/`store.js`/`canvas.js`/토큰이 바뀐 뒤 갱신되지 않은 검사와 토큰 경계값.
- 스모크 5: `요약 스트립 지난 마감 숨김`·`좌측 3블록 기본(할 일·프로젝트만)`·`메모·장보기 블록`·`연결선 화살표 제거`·`P3 빠른 생성 체인` — 가짜 DOM 스텁과 PR #6/#7 이후 화면 구조 차이.
- `prototype/tests/browser-selftest.html`(기존)도 같은 이유로 전부 통과하지 않는다(PR #6 검토 문서 `verification/PLANP_P0_HANDOFF_REVIEW.md` 참고 — 48 통과 후 중단). 이번 브랜치는 기존 자가 검증 파일을 건드리지 않고 P4 전용 `tests/bento-selftest.html` 을 따로 두었다.

### 17.9 P4 PR 요약

- 브랜치: `feat/pplan-bento-today-view` → base `main` (병합 안 함 — OPEN PR)
- 요약: PC '오늘 보기' 벤토 대시보드(KPI 4 · 긴급/오늘 할 일 · AI 확인 대기 · 진행 중 프로젝트 · 다가오는 일정/장보기, 원클릭 완료/내일로/오늘로/확정/보류 → 실제 store·Undo·sync 반영) + 상단 `오늘 보기 ↔ 노드 캔버스` 전환 + 벤토 카드 드래그 재배치 모션(기울기·점선 슬롯·스왑·키보드·localStorage `pplan:bento-order`) + 원클릭 탄성 피드백/완료 행 전환/진행률 바·링·뷰 전환 transition + 모바일 390px 홈 벤토(2×2 KPI·지금 처리할 일·AI 확인 대기·프로젝트 진행률·다가오는 일정)와 하단 탭 `오늘/목록/캔버스`. 로직 454/454 · P4 정적 12/12 · P4 대비 13/13 · 실브라우저 자가검증 54/54 통과, 미리보기 `https://nyunyu004.github.io/daily-memo/` 배포.

---

## 18. P5 — 사용자 피드백 12건 일괄 반영 · 통합 알림함 UX 간소화 (2026-12-28)

### 18.1 요약

사용자가 테스트 중 모아 둔 **PPLAN 피드백 12건**과 **알림·질문함 UI/UX 전면 간소화** 요구를 한 브랜치(`feat/pplan-p5-ux-polish`)에 반영하고 `main` 병합·운영 배포까지 진행한 변경이다. 기존 데이터(IndexedDB `life-os-v3-db`/`life-os-v3`, `VERSION=3`, `items`/`edges`/`questions`/`canvas`)·`sync.js`·Undo 히스토리는 그대로 보존한다.

### 18.2 피드백 12건

| # | 항목 | 반영 내용 |
|---|---|---|
| 1 | 삭제 확인 모달 문구·반복 확인 끄기 | 제목 `삭제하시겠습니까?` / 버튼 `삭제` 로 변경(영구 삭제 문구 제거) · 모달에 `다음부터 묻지 않기` 체크박스(`localStorage pplan:skip-delete-confirm`) · 설정 ⚙ `삭제 전 확인 모달` 토글로 다시 켜기 |
| 2 | 캔버스·노드 우클릭 → 새 목록 생성 | `#canvas-viewport` `contextmenu` → `#canvas-context-menu`(`＋ 새 목록 생성`). 빈 공간·노드 모두 즉시 새 작업/노드 생성 + 제목 편집(`createNodeAt`) |
| 3 | 좌측 목록 행 어디든 꾹 눌러 이동 | 행의 버튼·체크박스·입력창 등 상호작용 요소를 제외한 박스 어디든 포인터 드래그(마우스 5px 이동 / 터치 260ms 롱프레스)로 순서 변경 · `settings.leftOrder` 저장 · 프로젝트 하위 작업은 `store.moveSubtask`(엣지 순서=캔버스 동기) · 캔버스 위 드롭은 `canvas.placeItemAtScreen` |
| 4 | 완료 확인 모달 제거 | `requestToggle` 즉시 `store.toggleDone(id)`(하위 포함) · Undo 토스트/Ctrl+Z 유지 |
| 5 | 실행 예정일 제거 → 단일 마감일 | 노드 `예정` 배지·인라인 편집기 `실행 예정일` 입력/버튼 삭제 · `effectiveDueAt(item) = dueAt || scheduledAt` 폴백을 표시·오늘 보기·요약·시간순 목록·벤토·노드 칩 전반에 적용(기존 scheduledAt 데이터 보존) · NLP 일정 변경 시 dueAt 도 함께 갱신 |
| 6 | 토스트 단축·1개 교체 | 기본 1.8초(Undo)/2초, 새 토스트가 기존 토스트를 즉시 교체(최신 1개만) |
| 7 | 노드 완료 시 좌측 목록 제자리 유지 | 시간순 모델(`pcExecutionModel`)이 완료(done) 항목을 제외하지 않고 날짜 기준 섹션 제자리에 유지(체크+취소선) |
| 8 | 네모(일정) vs 동그라미(할 일) 통일 | 일정(event) 행도 `button.row-check[data-row-check]` 동그라미 완료 체크로 통일(모바일 `m-check` 포함) — 클릭해 완료/해제 |
| 9 | 오늘 보기 버튼 정리 | `긴급 · 오늘 할 일` 행: `내일로`→`미루기`, `이동` 버튼 제거(오늘 행 `[완료][미루기]`, 밀린 행 `[완료][오늘로]`) · 행 제목 클릭으로 편집 |
| 10 | 벤토 카드 본체 꾹 눌러 이동 | 그립(⠿) 외에 버튼·링크·입력창·스크롤바를 제외한 카드 본체 어디든 마우스 드래그/터치 롱프레스(260ms, 이동 시 스크롤로 취소)로 재배치 · 기존 -1.5° 기울기·점선 슬롯·키보드 유지 |
| 11 | 좌우 너비·높이 영역 조절 | 좌측 경계선 리사이저 드래그(16~42%) → `localStorage pplan:left-width-pct` + `settings.leftWidthPct` · 더블클릭 기본값(19%) · 벤토 카드별 너비 1칸↔2칸 토글(`is-wide`)·아래 핸들 드래그 높이 조절 → `localStorage pplan:bento-layout`(`normalizeBentoLayout`) |
| 12 | 긴급·오늘 할 일 카드 완료 제자리 유지 | 완료해도 행이 슬라이드아웃하지 않고 같은 자리 `is-done`(✓ + 취소선 + `완료 취소`) 유지 · 다시 누르면 완료 해제 · KPI 남은 수/완료율만 갱신 (모바일 `지금 처리할 일` 동일) |

### 18.3 통합 알림함 UI/UX 간소화

- **하나의 알림함으로 통합**: 상단 🔔 팝오버(`#question-popup`, 400px)와 `오늘 보기`의 `확인 필요` 벤토 카드가 `buildNotificationModel(state, today, now)` · `notifCardHtml` 렌더러 · `handleNotificationAction` 액션을 공유한다. 모바일도 같은 모델·문구를 쓴다.
- **두 탭만**: `확인 필요`(지금 답할 알림) / `전체 알림`(보관·답변·나중에 포함 전체, 상태 라벨).
- **위계·가독성**: 작업명 13px(`.notif-task`) · 핵심 질문 16px(`.notif-question`) · 버튼 14px 이상·높이 40px(`.notif-btn`) · 카드 내부 여백 20px(`.notif-card`) · 카드 간격 16px(`.notif-list`/`.bento-notif-body`).
- **규칙**: 한 문장 짧은 질문 · 주요 답변 선택지 최대 3개(`notificationChoices`/`bentoQuestionPrimary`) · 답변 시 해당 카드 즉시 제거 + 연결 항목 반영(`answerQuestion`/`confirmQuestionToday`) + Undo 토스트 · `나중에 답하기` 버튼 하나로 통합하고 클릭 시 `1시간 뒤 / 3시간 뒤 / 내일 오전 9시 / 직접 지정` 표시 · 직접 답변 입력은 선택지가 없을 때만 노출 · 빈 상태 `확인할 알림이 없어요`.
- **설정 이동**: 알림 수신 방식(`#setting-notify-mode`: 앱 내 알림 / 푸시 알림, 이메일은 초기 버전 제외)을 설정 ⚙ 로 이동. 질문별 알림 방식 라디오 제거.
- **문구 정리**: `AI 확인 대기` → `확인 필요`, `지금 질문/질문함` → `확인 필요/전체 알림`, `로컬 AI · 규칙 기반 · 시뮬레이션` 등 기술 문구·`새 질문 찾기` 버튼 제거.
- **질문 생성 규칙**(`question-generator.js`): 날짜가 있는 '가까운 마감' 항목 질문 제거 · 지난 마감·날짜 없는 중요 항목·멈춘 프로젝트·오래된 날짜 없는 항목만 생성 · 준비물 추천/일반 조언 질문 제거 · 시드 질문도 짧은 한 문장 2개(치과 예약 준비물 질문 삭제)로 교체.

### 18.4 변경 파일

| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | `effectiveDueAt` · `sortByLeftOrder` · `buildNotificationModel` · `NOTIF_STATUS_LABEL` · `notificationChoices` · `settings.leftOrder/notifyMode` · 시간순 모델 제자리 완료 유지 · 단일 마감일 패치(`bentoPostponePatch`/`bentoTodayPatch`) · `bentoQuestionPrimary` 3개 제한 · 시드 질문 2개 · 질문 답변 마감일 반영 |
| `prototype/src/question-generator.js` | 생성 규칙 4종으로 축소(가까운 마감 제거) · 짧은 한 문장 질문 · 준비물·조언 제거 · `dueOf` 폴백 |
| `prototype/src/canvas.js` | 우클릭 컨텍스트 메뉴(`새 목록 생성`) · 삭제 모달 문구/건너뛰기 · `SKIP_DELETE_CONFIRM_KEY` · `placeItemAtScreen` · 날짜 칩 단일 마감일 |
| `prototype/src/bento.js` | 카드 본체 꾹 눌러 드래그(마우스/터치 롱프레스·스크롤바/버튼 제외) · 카드 레이아웃 저장(`pplan:bento-layout` · `normalizeBentoLayout`/`readBentoLayout`/`writeBentoLayout`) · 드래그 후 사용자 높이 유지 |
| `prototype/src/app.js` | 토스트 1개/1.8초 · 완료 모달 제거 · 행 어디든 드래그 재정렬/캔버스 드롭 · 마감일 단일 편집 · 벤토 좌/우 너비 localStorage · 벤토 너비/높이 리사이즈 · 카드 완료 제자리 · 통합 알림함 팝오버/카드 렌더러/액션 · 설정 토글/알림 수신 방식 |
| `prototype/src/mobile.js` | 일정 체크 버튼 통일 · 확인 필요 카드(통합 모델·같은 규칙) · 지금 처리할 일 제자리 완료 · `미루기` 라벨 |
| `prototype/index.html` | `#ie-scheduled` 제거 · 설정 `삭제 전 확인 모달`/`알림 수신 방식` · 알림함 마크업(알림함 헤더, 확인 필요/전체 알림 탭, 카운트) |
| `prototype/styles.css` | P5 섹션: 컨텍스트 메뉴 · 행 드래그 고스트/삽입선 · 벤토 is-wide/resize/span/done · 설정 select · 통합 알림함(400px 팝오버·카드 20px/16px·13/16/14px 위계) · 모바일 알림 카드 |
| `prototype/tests/p5-selftest.html` (신규) | 실브라우저 자가 검증(12건 + 통합 알림함 + 제자리 완료 + 드래그/리사이즈/삭제 모달/토스트) |
| `verification/logic_tests.js` · `run_logic_tests.py` | 기존 기대값을 단일 마감일·시드 2질문에 맞게 갱신 + [26] P5 17검사 추가 |
| `verification/run_static_checks.py` | P5 정적 검사 추가 · 제거된 UI(실행 예정일·로컬 AI 생성 버튼) 검사 갱신 |
| `verification/*_report.json` | 자동 검증 재실행 결과 |

### 18.5 검증

- 로직 `run_logic_tests.py`: **472 / 472 통과, 실패 0** (기존 454 + P5 17, 기대값 갱신 포함).
- 정적 `run_static_checks.py`: **250검사 · 실패 10** — P5 정적 검사 전부 통과, 실패 10건은 `main` 기준선부터 있던 기존 실패(PLAN.P 브랜딩·요약 스트립·화살표·노드 경계 대비).
- 대비 `contrast_report.json`: **65 / 67** (기존과 동일, 미통과 2건은 노드 경계 기존 쌍).
- 가짜 DOM 스텁 스모크: **51스텝 · 실패 5** (기준선과 동일).
- 실브라우저 자가검증 `prototype/tests/p5-selftest.html` (원격 Chromium, `daily-memo` Pages 미리보기): **53 / 53 통과, 실패 0** — 알림함 팝오버 400px·두 탭·타이포 위계(13/16/14px)·여백(20/16px)·선택지 3개 제한·나중에 답하기 확장·보류/답변 즉시 제거·관련 노드 반영·빈 상태 문구 · 긴급·오늘 할 일 제자리 완료/KPI/완료 취소 · 카드 본체 마우스 드래그·터치 롱프레스 스왑·저장 · 카드 너비 2칸/높이 리사이즈/초기화 · 좌우 너비 드래그·저장·초기화 · 좌측 목록 행 어디든 드래그 순서 변경·버튼 제외 · 우클릭 새 목록(빈 공간·노드) · 삭제 모달 문구/건너뛰기/설정 토글/Undo · 상위 완료 모달 제거 · 단일 마감일/기존 scheduledAt 폴백 · 일정 체크 · 토스트 1개·1.8초 소멸.
- 라이브 페이지(`https://nyunyu004.github.io/life-os-v3/prototype/`) PC 1440×900 수동 검증 및 스크린샷: `downloads/pplan-p5-today.png`, `downloads/pplan-p5-canvas.png` (검증 후 기본 시드로 초기화).
- 검증 후 라이브/미리보기 상태는 기본 시드로 초기화(공유 데이터 아님 — 브라우저 로컬 IndexedDB/localStorage).

---

## 19. P6 — 상단바 고정(sticky) · 벤토 카드별 `＋ 추가` · 카드 드래그 기울기 제거

### 19.1 반영 내용
- **상단바 고정**: PC `오늘 보기`에서 `.topbar`를 `position: sticky; top: 0`(z-index 70)으로 고정하고, `body.today-mode .topbar`에 그림자를 줘서 스크롤해도 자연어 입력창(`할 일을 적어보세요…`)·뷰 스위치·알림함이 항상 화면 상단에 남는다.
- **벤토 카드별 `＋ 추가`**(PC `오늘 보기` + 모바일 `오늘` 탭, 대상 3카드: `긴급 · 오늘 할 일` / `진행 중 프로젝트` / `다가오는 일정 · 장보기`):
  - 헤더 우측(`↔`·그립 옆)에 `＋ 추가` 버튼 → 카드 상단에 컴팩트한 인라인 입력칸(Enter 추가 / Esc·✕ 취소).
  - `긴급 · 오늘 할 일`: 날짜 표현이 없으면 `dueAt = 오늘`(자연어로 다른 날짜를 적으면 그 해석 우선).
  - `진행 중 프로젝트`: `category: 'project'`로 생성. `CATEGORY_LABEL`에 `project: '프로젝트'` 추가, 하위 작업이 없어도 프로젝트 카드·좌측 프로젝트 블록·KPI에 집계되도록 프로젝트 판정에 `category === 'project'` 포함(진행률 0%, ‘하위 작업 없음’).
  - `다가오는 일정 · 장보기`: 날짜가 없으면 `category: 'shopping'`으로 장보기 목록에 즉시 표시, 날짜가 있으면 NLP 해석 그대로 일정으로 표시.
  - 기존 `applyParsedInput`과 같은 NLP 엔진(`nlp.js` `applyQuickAddInput`) → `store.addItem(source:'nlp')` → `commit`·Undo·`sync.js` 경로 그대로. 캔버스 노드 자동 배치도 기존 NLP 규칙과 동일.
  - 카드 드래그(`bento.js` `isInteractiveTarget`)가 `[data-bento-quick-add]`·`[data-bento-quick-form]`·`[data-bento-quick-input]`(및 모바일 대응 셀렉터)·`form`을 제외해 입력칸 클릭/포커스가 드래그를 가로채지 않는다.
- **카드 드래그 기울기 제거**: `rotate(-1.5deg) scale(1.02)` → `rotate(0deg) scale(1.015)`(기울기 0°, 살짝 뜨는 확대·깊은 그림자·점선 슬롯은 유지).

### 19.2 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/nlp.js` | `applyQuickAddDefaults` · `applyQuickAddInput` (카드별 빠른 추가 — NLP 해석 + store.addItem·beginBatch) |
| `prototype/src/store.js` | `CATEGORY_LABEL.project` · `category === 'project'` 프로젝트 판정(getSummaryCounts/filterItemsBySummary/pcExecutionModel/buildLeftListModel/buildBentoModel) · leaf 프로젝트 진행률 0/‘하위 작업 없음’ |
| `prototype/src/bento.js` | 드래그 transform `rotate(0deg) scale(1.015)` · 상호작용 요소 예외에 빠른 추가 버튼/폼/입력 추가 |
| `prototype/src/app.js` | PC 오늘 보기 3카드 `＋ 추가` 버튼·인라인 입력(Enter/Esc)·`quickAddFromCard`·Undo 토스트 · `__lifeOS.quickAddFromCard` |
| `prototype/src/mobile.js` | 모바일 오늘 탭 3카드 `＋ 추가`·인라인 입력(Enter/Esc)·`ui.quickAdd` 연결 |
| `prototype/styles.css` | P6 섹션: sticky topbar · `.bento-quick-add/form/input` · `.m-bento-quick-add/form/input` |
| `prototype/tests/p5-selftest.html` | C1 기대값(rotate 0deg·scale 1.015) 갱신 + [L] 11검사 추가(sticky·3카드 버튼·인라인 입력·드래그 비충돌·focus/projects/upcoming 빠른 추가·Undo·Esc·모바일) |
| `prototype/tests/bento-selftest.html` | 드래그 기울기 기대값 갱신(rotate 0deg·scale 1.015) |
| `verification/logic_tests.js` | [27] P6 빠른 추가 8검사 추가 |
| `verification/run_static_checks.py` | P4/P5 기울기 기대값 갱신 + P6 정적 3검사 추가 |

### 19.3 검증
- 로직 `run_logic_tests.py`: **480 / 480 통과, 실패 0** (기존 472 + P6 8).
- 정적 `run_static_checks.py`: **253검사 · 실패 10** — P6 정적 3검사 포함 신규 검사 전부 통과, 실패 10건은 `main` 기준선부터 있던 기존 실패(PLAN.P 브랜딩·요약 스트립·화살표·노드 경계 대비).
- 대비 `contrast_report.json`: **65 / 67** (기준선과 동일).
- 가짜 DOM 스텁 스모크: **51스텝 · 실패 5** (기준선과 동일).
- 실브라우저 자가검증 `prototype/tests/p5-selftest.html` (원격 Chromium): **64 / 64 통과, 실패 0** (기존 53 + P6 11).
- `bento-selftest.html`의 드래그 기울기 검사는 `a=1.015 b=0`으로 통과. (같은 파일의 P5 이전 기대값 9건은 P5에서 시드·버튼이 바뀌어 기존부터 실패하던 항목으로 이번 변경과 무관.)


## 20. P7 — PLAN.P Graphite & Olive 리뉴얼 · 포스트잇 메모 노드 · 체크리스트↔작업 변환 · 자동 정렬 개선 (2026-12-28)

사용자 통합 명세서(`PLAN.P 통합 UI/UX 및 기능 개선 요청`, 0~15절)를 반영했다.

### 20.1 구현
- **디자인 시스템 Graphite & Olive**: 캔버스 `#111111` · 노드 `#262626` · 기본 테두리 `#686868` · 기본 연결선 `#9EAD54` · 강조/선택 `#C4D86B` · 본문 `#F1F1F1` · 보조 `#A0A0A0` · 화이트 계열 포트 · 기한 초과 저채도 레드(`--urgent #E08A8A`, 날짜/배지 텍스트만) · 포스트잇 기본 `#283440`. 기존 보라색 중심 UI·글로우·그라데이션·회전 장식 제거. 프로젝트/일반 작업 노드는 색이 아니라 크기(.project-node 336px)·타이포·진행률 필(`33% · 1/3`)로 구분, 중요 작업은 올리브 라임 테두리+★. Pretendard + Lucide 스타일 인라인 SVG(`LU`/`lu`) 아이콘. WCAG AA 대비 49쌍 통과.
- **무한 캔버스 · Semantic Zoom**: `.zoom-far`(<0.6) 축소 시 제목·완료·진행률만, `.zoom-near`(>1.15) 확대 시 일정·상세 메모 표시. 호버 -2px·선택 -5px+올리브 테두리·연결 포트 가시성, 회전·바운스·주변 밀림 없음. 직각 라운드 연결선(`roundedPathD`, 표시 전용) · 선택 노드의 상위 경로/프로젝트 하위 연결선 강조(`highlightedEdgeIds`, `.edge-emphasis`). 상세 패널 기본 닫힘(더블클릭/✎).
- **자동 정렬 재작성**: `computeAutoLayout(state, {sizes, stickySizes, onlyNodeIds})` — 좌→우 트리 · 실제 렌더 크기 기준 충돌 계산 · 최소 간격 상위·하위 가로 160px / 같은 프로젝트 세로 80px / 서로 다른 프로젝트 240px / 독립 작업 100px · 잠금 노드 고정+장애물 회피 · 반복 실행 결정적. `canvas.animateArrange` FLIP 220ms 애니메이션 + 전체/선택 정렬 + 실행 취소. 독립 포스트잇은 제자리, 부착 포스트잇은 부모와 상대 위치 유지하며 함께 이동, 실제 크기로 충돌 계산.
- **체크리스트 ↔ 작업 노드 변환 오류 수정**: 삭제가 데이터를 실제로 지워 체크리스트로 되살아나지 않음(`deleteItems`, 프로젝트 노드 삭제 시 하위까지 `withDescendants`, Undo 1단계). 체크리스트→캔버스 드래그(빈 캔버스 드롭 `to-canvas`, 같은 item ID), 작업 노드→프로젝트 카드 드롭(`project-checklist`, `nodeToChecklist`), 연결 해제(`detachItems`, 상위 엣지만 제거)를 명확히 분리. 보라색 플로팅 라벨·드래그 잔상 제거, 드래그 중 `pointer-events:none`으로 아래 대상 감지 정확화, 제목에서도 노드 드래그 허용(이동 없으면 클릭=완료).
- **포스트잇형 메모 노드**: `state.stickies` 별도 저장(진행률·오늘 할 일·기한 초과·완료율·알림 집계에서 자동 제외) — IndexedDB/JSON 백업/`sync.js` Supabase 페이로드 비파괴 호환. 5색 팔레트(스틸 블루 `#283440/#7895B3/#CAD9E8` 기본, 뮤트 앰버, 더스티 로즈, 세이지 그린, 차콜) · 더보기 메뉴에서 즉시 변경·자동 저장 · 8방향 리사이즈(4모서리+4변, 줌 보정, 최소 180×120·최대 960×1200, 핸들 더블클릭 자동 맞춤, 드래그 중 매 프레임 저장 금지·놓을 때 1커밋 Undo) · 내부 체크리스트(Enter 연속 입력, 더블클릭 편집, 드래그 순서 변경, 체크, 삭제, 빈 값 미저장) · 노드에 부착(겹치지 않는 첫 자리 우선 오른쪽→아래→왼쪽→위) · 부모 삭제 시 독립 포스트잇으로 보존 · 포스트잇 항목↔작업 노드/프로젝트 체크리스트 양방향 변환(`stickyItemToTask`/`taskToSticky`, 같은 ID·`itemData` 복원·색상 비상속).
- **통합 알림함**: 기존 400px 팝오버·2탭·1문장 질문·최대 3선택지·나중에 답하기 접힘 구조 유지 + Graphite & Olive 스타일(패딩 20px·간격 16px·질문 16px·버튼 14px).

### 20.2 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | 포스트잇 상수/정규화/부착 이동/부착 해제 · `addSticky`·`updateSticky`·`setStickyColor`·`attachSticky`·`detachSticky`·`resizeSticky`·`deleteSticky`·항목 CRUD/재정렬 · `stickyItemToTask`·`taskToSticky`·`nodeToChecklist`·`detachItems` · `deleteItems(withDescendants)` · `computeAutoLayout` 재작성 · 스냅샷/백업/동기화 반영 |
| `prototype/src/canvas.js` | 포스트잇 렌더/드래그/부착/리사이즈/자동 맞춤/색상 메뉴/항목 드래그 변환 · 노드 드롭 변환 · Semantic Zoom 클래스 · `roundedPathD`·`highlightedEdgeIds` · Lucide 아이콘 · `animateArrange` · 삭제/연결 해제/선택 정렬 |
| `prototype/src/app.js` | `＋ 포스트잇` 버튼 · 자동 정렬 → `canvas.animateArrange`+측정 크기+Undo 토스트 · 선택 액션 `detach`/`arrange-selected` |
| `prototype/src/sync.js` | `buildSyncPayload` 에 `stickies` 포함 |
| `prototype/index.html` | `＋ 포스트잇` 툴바 버튼 · `#sticky-layer` · 선택 도구 `선택 정렬`·`연결 해제`·`⊖ 숨기기` |
| `prototype/styles.css` | Graphite & Olive 토큰 전면 교체(구 보라·그라데이션·회전 제거) · 노드/에지/포트/벤토/알림 팝오버/포스트잇/드래그 표시/`prefers-reduced-motion` |
| `verification/logic_tests.js` | [28] 포스트잇·변환·자동 정렬·동기화 호환 70검사 추가 |
| `verification/run_static_checks.py` | Graphite & Olive 정적 검사 19개 추가·구 기준 갱신 · 대비 쌍 49개 갱신 |
| `verification/run_dom_smoke.py` | 기준선 실패 4건 현행화 + 포스트잇/변환 스모크 2스텝 추가 |
| `verification/run_logic_tests.py` 등 | (실행 스크립트 변경 없음) |
| `README.md` · `docs/PPLAN-HANDOVER-LOG.md` | P7 기록 |

### 20.3 검증
- 로직 `run_logic_tests.py`: **550 / 550 통과, 실패 0**.
- 정적 `run_static_checks.py`: **259검사 · 실패 0**, 대비 **49 / 49 통과**.
- 가짜 DOM 스텁 스모크: **53스텝 · 실패 0**.
- 실브라우저(Chrome, Pages 미리보기 동일 바이트): 포스트잇 생성·연속 입력·체크·편집·순서 변경·색상(스틸→앰버)·리사이즈(핸들 드래그, 최대/최소 클램프, Undo, 자동 맞춤)·노드 부착·함께 이동·부모 삭제 시 독립 보존 · 포스트잇 항목→프로젝트 체크리스트/작업 노드 · 작업 노드→포스트잇/프로젝트 체크리스트 · 프로젝트 체크리스트→캔버스 노드 · 삭제(체크리스트로 되살아나지 않음) · 자동 정렬/선택 정렬 · Semantic Zoom · 오늘 보기·알림함 확인.
# 21. PLAN.P 2차 디자인·UX 디벨롭 — P0·P1·P2 전체 구현 (2026-12-28)

사용자 통합 명세서 `PLAN.P 2차 디자인·UX 디벨롭 및 기능 개선`(0~31절)을 P0·P1·P2 전 항목 구현·검수·`main` 병합·GitHub Pages 운영 배포까지 완료했다. 이전 명세와 충돌하는 항목은 이번 명세를 우선 적용했고, 기존 데이터(IndexedDB `life-os-v3-db`/`life-os-v3`, `sync.js` Supabase 페이로드)는 필드 추가만으로 비파괴 호환을 유지했다. DB 스키마 변경·기술 스택 변경·전체 리팩터링은 없다.

## 21.1 구현 완료 항목
### P0 — 핵심 기능·가독성
- **2-1 타이포그래피 확대**: 페이지 제목 26/700 · 위젯 제목 18/600 · 요약 숫자 32/700 · 프로젝트 노드 제목 18/600 · 작업 노드 제목 16/500 · 사이드바 작업 제목 15/500 · 포스트잇 제목 16/600 · 체크리스트 15/400 · 알림 질문 16/500 · 버튼/툴바 14/500 · 날짜/D-day 13/500. 10~11px 핵심 텍스트 제거, 글자 크기에 따라 노드·카드 폭/높이·패딩이 함께 커짐(`--ui-scale`).
- **6절 자동 정렬 재작성**: 실제 `parent_child` 관계로 프로젝트(좌)→1단계→2단계+ 열 배치(tidy tree), 프로젝트 영역과 분리된 독립 작업 격자(가로·세로 100px), 최소 간격(가로 160 / 형제 세로 80 / 프로젝트 간 240 / 독립 100px, 실제 카드·체크리스트·포스트잇 외곽 기준), 잠금 노드 고정·회피, 접힌 프로젝트 하위 노드 배치 제외, **자동 정렬 시 현재 줌 배율 강제 변경 금지**, FLIP 애니메이션, `Ctrl+Z` 1회 복원.
- **7절 Shared Trunk 연결선**: 같은 부모에서 오른쪽으로 나가는 `parent_child` 연결선 2개 이상은 공통 가로→공통 세로 버스→각 하위 작업 T자 분기, 2px `#9EAD54`(강조 `#C4D86B`), 모서리 10px 라운딩, 분기점 원형 장식 없음, 공통 구간은 동일 좌표로 한 번만 그려 겹침으로 두께·밝기 증가 없음, 노드·포스트잇 우회, 개별 연결 선택·해제·프로젝트 선택 시 전체 경로 강조 유지.
- **4절 오늘 보기 위젯 리사이즈**: 4개 위젯(`오늘 할 일`·`진행 중 프로젝트`·`다가오는 일정`·`확인 필요`) 가로(측면)·세로(하단)·동시(모서리) 실시간 드래그 리사이즈, 하단 핸들 더블클릭 콘텐츠 맞춤, 헤더 드래그 이동, 호버/편집 시에만 핸들, 겹침 방지 재배치, `settings.todayLayout` 자동 저장·계정 동기화·Undo 1커밋.
- **9절 포스트잇 리사이즈 재검수**: 기존 8방향 리사이즈·줌 보정·더블클릭 자동 맞춤·호버/선택 시 핸들·드래그 중 충돌 방지 유지, 크기/위치/색상 저장·동기화 회귀 통과.
- **8-2~8-6 생성 UX**: 노드 호버/선택 시 우측 포트 근처 외부 `+` 버튼 1개(드래그/리사이즈 중 숨김, 포트 클릭 영역과 비충돌), 클릭 시 비겹침 위치에 하위 작업 생성·자동 연결·즉시 제목 입력(`Enter` 완료, `Esc`/빈 입력 취소 시 임시 노드·연결 제거). 빈 캔버스 우클릭 메뉴 5종(`새 작업`·`새 프로젝트`·`새 포스트잇`·`붙여넣기`·`자동 정렬`), 연결 포트 드래그 빈 캔버스 새 작업 생성.
- **26절 체크리스트 변환 회귀**: 내부 체크리스트→캔버스 드래그(같은 ID 노드), 작업 노드→프로젝트 체크리스트 드롭(같은 ID 변환), 삭제 후 부활 없음, 연결 해제≠삭제, 진행률 중복 집계 없음 확인.

### P1 — 디자인·핵심 UX
- **3절 오늘 보기 리뉴얼**: 날짜·요일 헤더 + `오늘 보기` 제목(26px) + `화면 설정`, 요약 4종을 하나의 가로형 스트립으로 통합(`오늘 할 일`·`기한 초과 작업`·`진행 중 프로젝트`·`오늘 완료율`), 중첩 카드 제거, `긴급·오늘 할 일`→`오늘 할 일`, 간결한 체크박스, 추가는 위젯 헤더 `+` 아이콘, `다가오는 일정` 날짜별 그룹(`12월 30일 · 수요일`, `날짜 미정`), `확인 필요`는 한 번에 질문 1개 + 순서/전체 수(`1 / 2`) + 답변 시 다음 질문 + 최대 3선택지 + 직접 입력 + 나중에 답하기(1시간/3시간/내일 오전 9시).
- **5·10절 노드 디자인·접기**: 프로젝트/작업 노드 타이포·여백·높이 재조정(납작한 카드 해소), 프로젝트 아이콘, 헤더 편집/잠금 아이콘은 호버 시 노출, 접으면 대표 노드+진행률+숨겨진 작업 수(`+2`), 펼치면 이동한 프로젝트 기준 상대 위치 복원 + 최소 충돌 보정, 상태 저장.
- **11절 완료 작업 표시**: `모두 표시`/`흐리게 표시`(기본)/`숨기기`, 미완료 하위 작업이 있는 프로젝트는 유지.
- **12절 제목 즉시 편집**: 제목 더블클릭=제목 편집(완료 토글과 비충돌, 단일 클릭은 230ms 지연 토글), 제목 외 노드 영역 더블클릭=상세 패널, `F2`, `Enter`/`Esc`.
- **15절 Focus Navigation + 순간 글로우**: 오늘 보기 프로젝트/작업·사이드바·검색·알림 관련 작업 클릭 시 캔버스로 전환해 부드러운 카메라 이동 + 대상·하위 노드·연결선·부착 포스트잇 올리브 라임 글로우 후 약 1.1초 유지→0.5초 페이드 복귀. 접힘/필터로 숨겨진 항목은 임시 표시 후 원복, `prefers-reduced-motion` 지원.
- **21절 복사·붙여넣기**: 단일/다중 노드(하위 트리·내부 연결·상대 위치 유지, 새 ID, 겹침 회피), 포스트잇 복제, 외부 여러 줄 텍스트 붙여넣기(빈 캔버스→독립 작업 노드 2열 격자 + 규칙 기반 날짜/카테고리 인식, 프로젝트 내부→하위 체크리스트, 포스트잇 내부→메모 체크리스트, 입력창 내부→기본 붙여넣기, 1회 `Ctrl+Z` 전체 취소, 30줄 초과 확인).
- **14절 드래그 연결 변경**: 드래그 중 연결 가능 대상 올리브 라임 강조(`연결` 라벨), 체크리스트 변환 영역(`체크리스트로 넣기`)과 구분, 드롭 시 `연결하기`/`위치만 이동`/`취소` 메뉴, 자기 자신·중복·순환 차단, 프로젝트 소속 변경 안내, 1커밋 Undo.
- **25·18·19절**: 실행 취소/다시 실행 일관 적용, 사이드바 계층·프로젝트 접기 저장(`leftCollapsedProjects`)·너비 드래그, 우측 상세 패널 도킹·기본 닫힘·너비 드래그 저장(`detailPanelWidth`, 더블클릭 380), 상하단 툴바 그룹화·14px·툴팁.

### P2 — 조작감·완성도
- **16절 Semantic Zoom**: 축소(제목/완료/진행률)·일반·확대(상세 메모) 3단계, 줌 변경으로 위치·데이터 불변.
- **17절 노드 주변 빠른 편집 메뉴**: 단일 선택 시 노드 밖 근처 플로팅 메뉴(일정·중요도·연결·잠금·상세·삭제·더보기 → 복제/연결 해제/숨기기), 다중 선택 공통 기능(고정·복제·삭제·더보기), 가장자리 자동 보정, 드래그/리사이즈 중 숨김, 노드 제목·체크박스 비가림.
- **2-2 글자 크기 설정**: 설정·오늘 보기 화면 설정에 `작게 90%`/`기본 100%`/`크게 115%`/`매우 크게 130%`, 저장·동기화, 캔버스·위젯·사이드바·패널·알림 대응.
- **13절 캔버스 보기 필터**: 프로젝트/일반 작업/포스트잇 표시, 완료 작업 표시(11절 연동), 오늘 할 일만/중요 작업만/기한 초과만, 적용 필터 칩·개별 해제·전체 초기화, 저장·동기화.
- **22-1 스냅·정렬 가이드**: 드래그 중 수평/수직/등간격 정렬 가이드(평상시 숨김), 근접 시 스냅.
- **20절 표준 PC 단축키**: Ctrl/Cmd + C·V·X·D·A·Z·Y·Shift+Z, Delete, F2, Esc, Shift+클릭, Space+드래그(입력창에서는 텍스트 편집 우선).
- **22-4 마지막 작업 화면 복원**: 캔버스 위치·줌, 화면(오늘 보기/노드 캔버스), 사이드바 접힘, 상세 패널 너비, 위젯 배치, 필터, 글자 크기, 완료 표시를 새로고침 후 복원(매일 첫 실행 시 화면 초기화 제거).
- **24절 저장·동기화 상태**: 상단 상태 표시 `모든 변경사항 저장됨`/`저장 중...`/`동기화 중...`/`저장 실패 · 다시 시도`/`오프라인 · 연결되면 동기화`. 저장은 디바운스 후 실제 IndexedDB 저장이 끝나야 완료로 바뀌며, 드래그 중 프레임별 저장 요청 없음.
- **23절 빈 상태·신규 생성 UX**: 모든 생성 경로(빈 캔버스 더블클릭·우클릭·`+` 버튼·연결 드래그·`＋ 새 노드`/포스트잇) 즉시 제목 입력, 취소 시 잔여물 없음, 빈 캔버스 안내 문구 갱신.

## 21.2 기존 오류 수정
- 자동 정렬이 실제 부모 관계를 무시하고 단순 배치하던 문제 → 계층 기반 재작성(접힌 프로젝트 하위 제외, 독립 격자, 잠금 회피).
- 자동 정렬 버튼이 `fitView()` 로 줌을 강제 변경하던 문제 제거.
- 연결선이 각각 곡선으로 그려져 겹치고 두께/밝기가 가중되던 문제 → Shared Trunk.
- 체크리스트↔노드 변환 회귀(데이터 부활·중복 집계·연결 해제=삭제 혼동) 재검수 통과.
- 포스트잇 입력 중 새 노드 제목 입력이 포커스를 뺏어 임시 노드가 취소되던 문제 수정(포스트잇 입력 먼저 커밋).
- 내부 클립보드 페이로드 래핑 오류로 복사·붙여넣기가 동작하지 않던 문제 수정.
- 연결 선택 메뉴에서 `위치만 이동`/`연결하기` 시 드래그 이동량이 지워져 위치가 유지되지 않던 문제 수정.
- 빈 캔버스 붙여넣기 시 선택 중인 포스트잇으로 내용이 흘러가던 문제 수정(빈 캔버스 우선).
- 노드 클릭 후 플로팅 편집 메뉴가 드래그 시작 시 숨겨진 채 복원되지 않던 문제 수정.
- 저장 시작 전에 `모든 변경사항 저장됨`으로 보이던 타이밍 문제 수정(저장 예약 즉시 `저장 중...`).
- 상세 패널이 기존 `#inline-editor` 플로우 규칙에 눌려 우측 도킹·너비 조절이 먹지 않던 CSS 우선순위 문제 수정.
- 사이드바 작업 텍스트가 흐리게 보이던 색상 문제, 프로젝트 제목이 과도하게 줄바꿈되던 폭 문제 수정.

## 21.3 주요 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | `UI_FONT_SCALES`·`DONE_DISPLAY_MODES`·`DEFAULT_CANVAS_FILTER`·`SYNCED_SETTING_KEYS`, `normalize*`, 글자 크기/완료 표시/필터/위젯 배치/패널 너비 설정 메서드, 저장 상태(`getSaveStatus`/`subscribeSaveStatus`/`retrySave`), `cancelBatch`, 접기/펼치기(`collapseNodeInState`/`expandNodeInState`/`hiddenDescendantCount`), `computeAutoLayout` 재작성, 복사 페이로드(`buildCopyPayload`/`pastePayload`), `reparentNodes`, `pasteLines`, 원격 동기화 시 2차 설정 병합(기기별 설정 로컬 유지), `LAYOUT` 기본 크기 갱신 |
| `prototype/src/nlp.js` | `parseExternalTextLines`(불릿/체크박스 제거·규칙 기반 날짜/카테고리 인식) |
| `prototype/src/canvas.js` | Shared Trunk(`sharedTrunkPaths`), 필터/완료 표시, 외부 `+` 버튼(`createChildAt`), 우클릭 메뉴, 제목 더블클릭/F2, 빠른 편집 메뉴, 스냅 가이드, Focus Navigation·글로우·카메라 애니메이션, 클립보드/외부 텍스트, 드래그 연결 변경 메뉴, 단축키, Semantic Zoom |
| `prototype/src/app.js` | 오늘 보기 리뉴얼·위젯 자유 배치/리사이즈, 글자 크기 적용, 캔버스 필터 UI, 저장 상태 표시, 상세 패널 도킹·리사이저, 사이드바 접기 저장·Focus 연결, 마지막 화면 복원 |
| `prototype/index.html` | 오늘 보기 구조, 화면 설정/설정 글자 크기 4단계, 보기 설정 팝오버·필터 칩, 툴바 그룹, 스냅 가이드·빠른 편집 메뉴 컨테이너, 상세 패널 리사이저, 저장 상태 표시 |
| `prototype/styles.css` | 2차 타이포그래피·`--ui-scale`(0.9/1/1.15/1.3), 오늘 보기·위젯·핸들, 노드·외부 `+`·링크 대상, 트렁크 연결선, Focus 글로우, 빠른 편집 메뉴, 스냅 가이드, 필터/저장 상태, 상세 패널 도킹, Semantic Zoom 보정 |
| `prototype/tests/v2-selftest.html` | 신규: 실브라우저 27절 시나리오 자가검증 152검사(타이포·글자크기 4단계·오늘 보기·위젯 리사이즈·필터·자동 정렬/트렁크·생성/편집/+·상세 패널·복사/외부 텍스트/단축키·접기/포커스·빠른 편집/스냅/연결 변경·저장 상태·Semantic Zoom·새로고침 복원·변환 회귀) |
| `verification/logic_tests.js` | 28-53 격자 의미로 갱신 + 시나리오 29(2차 순수 로직 33검사) 추가 |
| `verification/run_static_checks.py` | 기존 9검사 2차 기준 갱신 + 2차 정적 검사 19개 추가, 대비 쌍 7개 추가(56쌍) |
| `README.md` · `docs/PPLAN-HANDOVER-LOG.md` | 2차 기록 |

## 21.4 DB 변경 여부
- **없음(비파괴적 추가 필드만)**. IndexedDB DB/스토어 이름·구조 유지, `settings` 에 `uiFontScale`·`doneDisplay`·`canvasFilter`·`todayLayout`·`detailPanelWidth`·`leftCollapsedProjects`·`pcView` 추가(없으면 기본값 보정). 기존 저장본·JSON 가져오기·`sync.js` Supabase 페이로드와 호환.

## 21.5 검증 · 빌드 결과
- 로직 `python3 verification/run_logic_tests.py`: **583 / 583 통과, 실패 0**.
- 정적 `python3 verification/run_static_checks.py`: **287검사 · 실패 0**, WCAG 대비 **56 / 56 통과**.
- DOM 스텁 스모크 `python3 verification/run_dom_smoke.py`: **53스텝 · 실패 0**.
- 실브라우저(원격 Chrome, `prototype/tests/v2-selftest.html`): **152 / 152 통과, 실패 0** — 1920 뷰포트 + 1440×900 `preview-frame.html` 레이아웃 확인. 별도 빌드 단계 없는 정적 사이트(모듈 직접 로드).
- 실제 Chrome 수동 확인: 노드 호버 `+` 버튼 클릭 → 즉시 제목 입력 노드 생성·진행률/사이드바 즉시 갱신 확인.

## 21.6 GitHub · 운영 배포
- 브랜치 `feat/planp-v2-polish-all` (커밋 12개) → PR **#13** (`https://github.com/NYUNYU004/life-os-v3/pull/13`) → `main` 병합 커밋 `277caff` → `pages build and deployment` (run `52224506969`, head `277caff`) **completed success**.
- 운영 URL: `https://nyunyu004.github.io/life-os-v3/prototype/` — 라이브 파일 SHA-256 로컬 `main` 과 10개 파일 모두 일치 확인:
  `index.html 8f609411…`, `styles.css cfb684b8…`, `src/store.js 8f584362…`, `src/canvas.js 9962b864…`, `src/app.js 38b4bab0…`, `src/nlp.js e39db1a6…`, `src/sync.js 0c48afd9…`, `src/bento.js d8d75cab…`, `src/mobile.js 188762f5…`, `tests/v2-selftest.html 26d6a0cd…`.
- 라이브(실브라우저 Chrome 1920×945)에서 오늘 보기·노드 캔버스 렌더 확인 후 `downloads/planp-v2-today.png`(오늘 보기)·`downloads/planp-v2-canvas.png`(노드 캔버스) 저장. 이후 설정 → `초기화 (기본 데이터로)` 로 기본 시드 복원 완료(“기본 데이터로 초기화했어요.”).
- 1440×900 레이아웃은 동일 바이트 미리보기(`prototype/tests/preview-frame.html?w=1440&h=900&view=today`, 커밋 `2d03bb7`)에서 실브라우저 확인.

## 21.7 미구현 · 남은 문제
- 모바일(`mobile.js`) 화면은 이번 2차 PC 명세의 대상이 아니어서 기존 구조를 유지했고, 2차 설정(글자 크기·완료 표시·필터)은 모바일 홈에는 아직 반영되지 않는다.
- 실제 Supabase 2기기 실시간 동기화(2차 설정 병합 포함)는 코드·단위 테스트로만 검증했고 실기기 2대 수동 확인은 남아 있다.
- `v2-selftest.html` 은 30줄 초과 외부 텍스트 붙여넣기 확인 모달과 `prefers-reduced-motion` 미디어 에뮬레이션은 자동 검사하지 않는다(코드 경로 존재 확인만).

## 21.8 자체 결정 사항
- 요약 4종은 별도 카드 대신 하나의 스트립으로 구현(명세 3-2), `오늘 완료율`은 트랙터로 표시.
- 다가오는 일정의 `날짜 미정` 그룹은 날짜 없는 장바구니·메모·미분류 작업이 있을 때만 표시(완료 항목 제외).
- 위젯 기본 배치는 2열(왼쪽: 오늘 할 일→다가오는 일정, 오른쪽: 진행 중 프로젝트→확인 필요), 저장된 배치가 없으면 각 열의 이전 위젯 아래에 자동으로 쌓는다.
- 상세 패널은 기존 `#inline-editor` 를 재사용해 캔버스에서는 우측 도킹(절대 위치, 캔버스 위 오버레이)으로, 오늘 보기/모바일에서는 기존 시트로 표시한다.
- 단일 클릭 제목 완료 토글은 230ms 지연 후 실행해 더블클릭(제목 편집)과 충돌하지 않게 했다.
- Shared Trunk 는 오른쪽으로 진행하는 같은 부모의 `parent_child` 연결선이 2개 이상일 때 적용하고, 그 외 방향/유형은 기존 라우팅을 유지한다.
- 자동 정렬에서 접힌 프로젝트와 `category: 'project'` 단일 노드는 하위가 숨겨져 있어도 프로젝트 영역으로 취급한다.
- `LAYOUT.nodeW/nodeH` 를 332/150 으로 올려 새 타이포 카드 크기와 기본 생성 위치가 맞도록 했다.


# 22. PLAN.P 자동 정렬 related/sequence 포함 · 포트 정중앙·상하 포트·좌/상/하 드래그 연결 · 프로젝트 제목 폭 (2026-12-28)

사용자가 보낸 캔버스 스크린샷 제보(자동 정렬 후 `related` 로 이어진 프로젝트·작업이 같은 열에 쌓이고 연결선이 크게 돌아 꼬임 / 선택 시 프로젝트 제목 `PPLAN\n출시 ...` 잘림 / 위아래 카드 사이 S자 연결선 / 포트 원과 선 끝점 불일치 / 왼쪽 포트 드래그 불가)를 한 번에 수정·검증·`main` 병합·GitHub Pages 배포했다.

## 22.1 수정 내용
- **`computeAutoLayout` (`prototype/src/store.js`)**: 레이아웃 트리를 1순위 `parent_child` → 2순위 `sequence` → 3순위 `related` 로 구성. 아직 다른 트리에 속한 두 노드를 한 트리로 병합하고(이미 같은 트리면 건너뛰어 사이클 없음), `related` 는 프로젝트(또는 자식을 가진) 트리를 왼쪽 뿌리로 둔다. 실제 `state.edges`·진행률 계산은 건드리지 않는다(화면 배치 계산만).
- **`edgePath` / `portAnchors` (`prototype/src/canvas.js`)**: 노드 포트 4곳(좌·우·상·하) 중 기하학적으로 가장 짧은 쌍을 고른다 — 좌우로 16px↑ 떨어지면 우→좌/좌→우(기존 규칙·Shared Trunk 유지), 가로로 겹치고 세로로 48px↑ 떨어지면 하단 중앙→상단 중앙(위→아래) 직결, 가로로 겹치는 같은 열(위아래 어긋남)이면 좌→좌/우→우 중 더 짧고 깨끗한 2회 꺾임 경로. 명시적인 `side` 보다 기하학을 우선하므로 왼쪽으로 끌어놓은 `parent_child` 도 짧게 그린다. 반환에 `dir` 추가.
- **상·하단 포트 (`canvas.js` / `styles.css`)**: 모든 노드에 `.port-top`·`.port-bottom`(가로 정중앙) 추가. 평상시 숨김, 호버·선택·연결 중이거나 세로 직결선이 닿는 노드(`port-on-top/bottom`)에서 표시. 좌/우 포트 원을 카드 세로 정중앙(`top: calc(50% - 6px)`)으로 옮겨 연결선 끝점(`y + h/2`)과 일치시켰다.
- **드래그 연결 (`canvas.js`)**: `.port-out`(우)뿐 아니라 `.port-in`(좌)·`.port-top`·`.port-bottom` 에서도 연결 드래그 시작. 왼쪽·상단 포트에서 당기면 '상대 → 이 노드' 방향, 빈 캔버스에 놓으면 시작한 포트 방향(왼쪽·위·아래·오른쪽)에 새 노드를 만들어 연결한다.
- **프로젝트 제목 폭 (`styles.css`)**: 프로젝트 노드 폭 384→420px, 헤더 간격 6px, 아이콘 24px — 선택/호버 시 ✎ 🔒 ▾ 아이콘과 진행률 배지가 떠도 `PPLAN 출시 준비` 제목이 잘리지 않는다.
- **테스트**: `logic_tests.js` 시나리오 30(17검사: related/sequence 자동 정렬·결정성·`state.edges` 불변 + edgePath 포트 선택 8종), `v2-selftest.html` 그룹 L(10검사: related 자동 정렬, 포트 정중앙/상하 포트, 위아래 직결 + 포트 표시, 좌측 포트 드래그, 하단 포트 → 빈 캔버스 새 노드).

## 22.2 자체 결정
- 세로 직결 최소 간격은 48px(24px 스텁 두 개가 겹치지 않는 최소값)로 두고, 16~48px 사이는 같은 쪽 포트 우회로 처리해 카드 테두리 침범을 막았다.
- `related` 는 방향이 없으므로 프로젝트/자식을 가진 트리를 왼쪽에 두고, `sequence` 는 진행 방향(from→to)대로 왼쪽→오른쪽으로 배치했다.
- 왼쪽·상단 포트에서 시작한 연결은 '들어오는 연결'로 보고 엣지 방향을 상대→이 노드로 저장한다(related 는 무방향이라 영향 없음).
- 기존 프로젝트 노드 폭 규칙(`width: 336px`, `--ui-scale` 384px)은 유지하고 마지막 보정 규칙만 420px로 올려 정적 검사의 기존 문자열 검사를 깨지 않았다.

## 22.3 검증 (로컬)
- `python3 verification/run_logic_tests.py`: **600 / 600 통과, 실패 0**.
- `python3 verification/run_static_checks.py`: **287검사 · 실패 0**, WCAG 대비 **56 / 56**.
- `python3 verification/run_dom_smoke.py`: **53스텝 · 실패 0**.
- 실브라우저 `prototype/tests/v2-selftest.html` (미리보기 `https://nyunyu004.github.io/daily-memo/p8/tests/v2-selftest.html`, 원격 Chrome): **163 / 163 통과, 실패 0**.
- 실브라우저 시나리오: 잠금 프로젝트 `PPLAN 출시 준비` + `related` 로 이어진 `프로젝트`↔`프로제그`·`PPLAN`↔`미니멀 UI 시안 검토` + 독립 `치과 예약` → `자동 정렬` 실행 후 좌→우 열 정렬·겹침 없음·연결선 꼬임 없음 확인, `downloads/planp-autolayout-fix.png` 저장.

## 22.4 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | `computeAutoLayout` 레이아웃 트리에 sequence/related 병합 추가 |
| `prototype/src/canvas.js` | `edgePath`/`portAnchors` 4방향 포트·같은 쪽 포트 선택, `applyPortMarks`, 상/하단 포트 DOM, `.port-in`/`.port-top`/`.port-bottom` 드래그 연결·방향별 빈 캔버스 생성 |
| `prototype/styles.css` | 포트 정중앙 정렬, 상/하단 포트 스타일, 좌측 포트 포인터 허용, 프로젝트 노드 폭 420px·헤더 간격 |
| `prototype/tests/v2-selftest.html` | 그룹 L 10검사 추가 |
| `verification/logic_tests.js` | 시나리오 30 (17검사) 추가 |

## 22.5 GitHub · 운영 배포
- 브랜치 `fix/planp-autolayout-related-edges` (커밋 `e499e28`) → PR **#15** (`https://github.com/NYUNYU004/life-os-v3/pull/15`) → `main` 병합 커밋 `259f625` → `pages build and deployment` (head `259f625`) **completed success**.
- 운영 URL: `https://nyunyu004.github.io/life-os-v3/prototype/` — 라이브 파일 SHA-256 로컬 `main` 과 11개 파일 모두 일치 확인:
  `index.html 8f6094110a…`, `styles.css 724b7a0577…`, `src/store.js 3bae9e3a84…`, `src/canvas.js bcd01f5c17…`, `src/app.js f314381304…`, `src/nlp.js e39db1a6d4…`, `src/sync.js 0c48afd9d4…`, `src/bento.js d8d75cab10…`, `src/mobile.js 188762f51c…`, `src/question-generator.js 11cbecb26c…`, `tests/v2-selftest.html a5162eedf2…`.
- 라이브 `prototype/tests/v2-selftest.html`: **163 / 163 통과, 실패 0** (원격 Chrome). 라이브 앱에서 포트 4종·정렬 결과 렌더 확인 후 설정 → `초기화 (기본 데이터로)` 로 기본 시드(6항목·노드 3개) 복원 완료(“기본 데이터로 초기화했어요.”).
- 미리보기: `https://nyunyu004.github.io/daily-memo/p8/tests/v2-selftest.html` (동일 바이트 검증용, daily-memo `main` 커밋 `ad1ed28`).

## 23. 부모-자식 포트 높이 정렬 · 미세 꺾임 직선화 · 오늘 보기 카드 높이 · 축소 UX 보정 (2026-12-28)

### 23.1 원인
- `computeAutoLayout` 의 `layoutGroupLocal` 이 부모 y 를 자식의 '첨부 포스트잇 포함 외곽 중심'으로 계산해, 체크리스트로 키가 큰 자식(`프로젝트 → 프로제그`)과 카드 포트(y + h/2) 중심이 어긋나 짧은 Z자 꺾임이 생겼다.
- `edgePath` / `sharedTrunkPaths` 는 포트 y 차이가 작아도(≤14px) 24px 스텁 + 짧은 세로 꺾임을 그렸다.
- 오늘 보기 위젯은 저장된 `h` 를 `autoH` 플래그 없이도 고정 높이로 해석해, 이전 버전/스왑에서 넘어온 큰 `h`(예: `projects`)가 카드를 오른쪽 열 전체 높이까지 늘리고 빈 여백을 남겼다.
- 축소(`--zoom-comp` 최대 2.0)에서 글자만 커져 카드 제목이 2줄로 접히고, 포스트잇 리사이즈 핸들은 8~12px 가 줌 배율만큼 작아졌으며 `.zoom-far` 에선 숨겨졌다.
- 신규 노드 제목 입력에서 빈 값으로 `blur`/`Enter` 가 오면 `store.cancelBatch()` 로 **방금 만든 노드가 통째로 사라졌다**(우클릭 새 작업·포트 드래그 빈 공간 생성·`+ 하위 작업` 직후 클릭 시 증상). 이제 Esc 로만 취소하고, 빈 값 Enter/blur 는 기본 제목 그대로 확정한다.

### 23.2 수정
- `store.js` `layoutGroupLocal`: 부모 y = 자식 카드(포트) 세로 중심 평균 − 부모 높이/2 (정수 반올림), 음수 y 가 나오면 그룹 전체를 아래로 시프트.
- `canvas.js` `edgePath`: 좌우 포트이고 y 차이가 0.5~14px 이면 포트를 그대로 잇는 2점 직선(중복점 제거). `sharedTrunkPaths`: 같은 조건의 가지를 직선으로.
- `app.js` 오늘 보기: `manualHeight: true` 인 사용자 세로 리사이즈만 고정 `h` 를 유지. 나머지(구버전 `autoH:false+h`, 스왑으로 넘어온 `h`)는 항상 콘텐츠 자연 높이로 렌더. 직접 리사이즈는 `contentH` 를 함께 저장해 콘텐츠가 줄면 빈 여백 없이 자동 축소, 스왑 시 `h`/`contentH` 초기화. `store.js normalizeTodayLayout` 이 `manualHeight`·`contentH` 보존. 위젯 헤더/본문/행 하단 패딩 컴팩트화.
- `canvas.js`/`styles.css` 축소: `--zoom-comp` 상한 2.0 → 1.3, `.zoom-far` 에서 제목 한 줄 유지(nowrap/ellipsis)+진행률 `flex-shrink:0`. `--zoom-hit = clamp(1/zoom, 1, 2.2)` 로 포스트잇 리사이즈 변 핸들 `calc(10px * var(--zoom-hit))`, 모서리 `calc(16px * var(--zoom-hit))` 로 확대하고 `.zoom-far` 에서도 표시.

### 23.3 검증
- `python3 verification/run_logic_tests.py`: **604 / 604 통과** (30-17 부모·자식 포트 중심 정렬, 30-18 미세 단차 직선, 30-19 큰 단차 직각 유지, 30-20 normalizeTodayLayout manualHeight 보존 추가).
- `python3 verification/run_static_checks.py`: 실패 0. `python3 verification/run_dom_smoke.py`: **53 / 53 통과**.
- 실브라우저 `v2-selftest.html` (미리보기 p8, 원격 Chrome): **163 / 163 통과** — C4/C6/C6b(세로·모서리 리사이즈 → 사용자 높이 유지 → 자동 맞춤 복귀), F3~F11(우클릭 새 작업/새 프로젝트, + 버튼), L9(하단 포트 드래그 → 빈 캔버스 새 노드) 포함.

### 23.4 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | 부모 y 를 자식 포트 중심 평균에 정렬, 음수 y 시프트, `normalizeTodayLayout` manualHeight/contentH |
| `prototype/src/canvas.js` | `edgePath`/`sharedTrunkPaths` 미세 단차 직선, `--zoom-comp` 1.3 상한·`--zoom-hit`, 신규 노드 빈 값 blur/Enter 확정(Esc 만 취소) |
| `prototype/src/app.js` | 오늘 보기 위젯 manualHeight/contentH 높이 로직·스왑 초기화·리사이즈 자연 높이 측정 |
| `prototype/styles.css` | 축소 제목 한 줄, 포스트잇 리사이즈 핸들 줌 역보정 히트 영역(.zoom-far 포함), 오늘 위젯 컴팩트 패딩 |
| `verification/logic_tests.js` | 시나리오 30-17~30-20 추가 |

## 24. 좌측 오늘 필터 후 탭 전환 · 모든 우측 연결선 단일 Shared Trunk · Ctrl/Cmd+드래그 박스 선택 · 오늘 보기 14px 간격·날짜 미정 접기 (2026-12-28)

### 24.1 원인
- `renderLeft()` 의 `activeFilter` 분기가 `return` 으로 끝나 `#list-time`/`#list-project` 클릭 시 `pcListMode` 만 바뀌고 화면·`aria-pressed` 가 그대로였다(오늘 필터 후 시간순/프로젝트별이 안 눌림).
- `renderEdges()` 의 `byParent` 가 `parent_child` 만 모아, 같은 노드에서 오른쪽으로 나가는 `related`·`sequence` 가지가 각자 `edgePath` 로 서로 회피하며 세로 줄기가 여러 개로 갈라지고 교차했다(치과 예약 + 새 작업 6개 거미줄).
- 빈 캔버스 드래그는 팬만 있어 Ctrl/Cmd+드래그 사각형 다중 선택이 없었다.
- 오늘 위젯은 위젯별 `xPct/wPct` 백분율을 그대로 써서 한쪽 가로 너비를 줄이면 반대 열과의 간격이 70~100px 로 벌어졌고, `날짜 미정` 그룹은 제한 없이 모든 미정 작업을 나열해 다가오는 일정 카드가 화면 밖까지 길어졌다.

### 24.2 수정
- `app.js` 좌측 탭: `switchLeftTab()` 이 필터(`activeFilter`)를 함께 해제하고 `pcListMode` 를 전환(25절에서 필터를 유지하도록 변경). `renderLeft()` 진입 시 필터 분기와 무관하게 `#list-time/#list-project` `aria-pressed` 를 갱신.
- `canvas.js` `renderEdges()`: 같은 `fromNode` 에서 오른쪽(`b.x >= a.x + a.w + 16`, 자기 자신 제외)으로 나가는 **모든 유형**(`parent_child`·`related`·`sequence`)을 한 그룹으로 묶어 단일 공통 `busX` T자 트렁크(`sharedTrunkPaths`)로 라우팅. 엣지별 `<path>`·`edge-${type}`·선택은 그대로 유지.
- `canvas.js` 마키 선택: 빈 캔버스에서 `Ctrl/Meta`(또는 `Shift`)를 누르고 드래그하면 `#marquee-box` 사각형이 그려지며 안에 걸치는 노드·포스트잇을 실시간 다중 선택. 종료 시 박스 숨김, `contextmenu` 는 드래그 중/직후 차단. `styles.css` 에 `.marquee-box`·`.marquee-selecting` 추가.
- 오늘 보기 위젯(`app.js` `layoutTodayWidgets`): 좌/우 2열 컬럼 기준으로 X·너비 계산 — 기본은 `col1W = (W - 14) / 2`, `col2X = col1W + 14`, `col2W = W - col2X`. 가로 리사이즈(`dir e/se`)만 `manualWidth: true` 로 저장(`store.js normalizeTodayLayout` 보존)하고, 한쪽 열 너비를 바꿔도 반대 열이 14px 간격으로 따라 붙는다. 세로 리사이즈·스왑·열 이동 시 `manualWidth` 를 열 단위로 승계. 카드 내부 헤더/본문/행 패딩을 소폭 축소.
- `다가오는 일정`(`tvUpcomingSection`): `날짜 미정` 은 장보기·메모를 우선 정렬해 상위 4개만 기본 표시, `날짜 미정 N개 더보기 ▾` / `접기 ▴` 토글 추가(`todayUndatedExpanded`). 날짜 있는 그룹은 그대로 모두 표시.
- 테스트: `logic_tests.js` 30-21~23(혼합 6개 단일 busX, 아래 대상 분리, `manualWidth` 보존), `v2-selftest.html` 그룹 M 13검사 + iframe 캐시버스터. C7 드래그 거리를 동적 오른쪽 열에 맞게 보정.

### 24.3 검증
- `python3 verification/run_logic_tests.py`: **607 / 607 통과, 실패 0**.
- `python3 verification/run_static_checks.py`: **287검사 실패 0**, WCAG 대비 **56 / 56**.
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**.
- 실브라우저 `prototype/tests/v2-selftest.html` (미리보기 p8, 원격 Chrome): **176 / 176 통과, 실패 0** — M1~M3 오늘 필터 후 탭 전환, M4~M5 혼합 6개 동일 busX(524/544 혼재 → 단일), M6~M7 Ctrl+드래그 마키 박스, M8~M9 14px 간격·반반/조절 추종, M10~M12 날짜 미정 4개+더보기/접기.
- 오늘 보기 실브라우저 캡처: `downloads/pplan-today-14px-20261228.png` (좌우 열 14px 간격·균등 너비·날짜 미정 4개 접힘 확인).

### 24.4 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/app.js` | `switchLeftTab`, 필터 분기 aria 갱신, 오늘 위젯 컬럼 14px 레이아웃·`manualWidth`, 날짜 미정 접기/더보기 |
| `prototype/src/canvas.js` | `renderEdges` 모든 우측 엣지 단일 트렁크 그룹, Ctrl/Cmd/Shift+드래그 마키 선택 |
| `prototype/src/store.js` | `normalizeTodayLayout` `manualWidth` 보존 |
| `prototype/styles.css` | `.marquee-box`, `.tv-up-more`/`.tv-up-count`, 위젯 내부 패딩 축소 |
| `prototype/tests/v2-selftest.html` | 그룹 M(13검사), iframe 캐시버스터, C7 거리 보정 |
| `verification/logic_tests.js` | 30-21~23 추가 |


## 25. 오늘 필터 유지 상태에서 시간순 ↔ 프로젝트별 탭 전환 (2026-12-28)

### 25.1 원인
- 24.2 의 `switchLeftTab()` 이 탭 클릭 시 `activeFilter` 를 함께 해제해, `오늘` 필터 상태에서 `프로젝트별`/`시간순` 을 누르면 필터가 풀린 전체 목록으로 갔다가 다시 `오늘` 을 눌러야 했다.

### 25.2 수정
- `store.js`: `pcTimeGroups(items, todayStr)`(필터 항목을 밀린/오늘/다가오는/날짜 미정 4구역으로 분류), `buildFilteredProjectModel(state, rows)`(필터 항목 + 소속 프로젝트 맥락을 프로젝트별 3블록으로 구성, 걸러진 하위만 트리로 표시).
- `app.js`: `switchLeftTab()` 은 `pcListMode` 만 전환하고 `activeFilter` 유지. `renderLeft()` 필터 분기에서 현재 탭에 맞춰 렌더 — 시간순이면 필터된 항목만 4구역(0개 구역 숨김), 프로젝트별이면 `filter-banner` + 할 일/프로젝트/메모 · 장보기 블록(필터 뷰에서는 추가 버튼 숨김).
- 테스트: `logic_tests.js` 30-24~28 추가, `v2-selftest.html` M1~M3 를 필터 유지 + 구조 전환 검증으로 갱신.

### 25.3 검증
- `python3 verification/run_logic_tests.py`: **612 / 612 통과, 실패 0**.
- `python3 verification/run_static_checks.py`: **287검사 실패 0**, WCAG 대비 **56 / 56**.
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**.
- 실브라우저 `prototype/tests/v2-selftest.html` (미리보기 p8, 원격 Chrome): **176 / 176 통과, 실패 0** — M1 오늘 필터(시간순) 오늘 할 일 4개, M2 프로젝트별 전환 시 PPLAN 출시 준비 맥락 아래 프로토타입 버그 수정만 표시 + 필터 배너 오늘 · 4개 유지, M3 시간순 복귀.

### 25.4 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | `pcTimeGroups` · `buildFilteredProjectModel` 추가 |
| `prototype/src/app.js` | `switchLeftTab` 필터 유지, `renderLeft` 필터 탭별 렌더, 필터 뷰 추가 버튼 숨김 |
| `prototype/tests/v2-selftest.html` | M1~M3 갱신, iframe 캐시버스터 |
| `verification/logic_tests.js` | 30-24~28 추가 |


## 26. 4차 — 프로젝트 중심 캔버스 · 하단 독립 작업 4영역 · 노드 위계 · 노드 인접 팝오버 (2026-12-28)

### 26.1 범위
- 사용자 전달 통합 명세서(1~27절) 전체를 `NYUNYU004/life-os-v3` 한 작업으로 구현·검증·`main` 병합·GitHub Pages 배포.
- 1~3차 및 PR #14~#18 내용 중 이번 명세와 충돌하는 부분은 명세를 우선.

### 26.2 반영 내용
- **명칭 통일(3절)**: `프로젝트` / `기한 초과`(기존 밀린 할 일) / `오늘` / `예정` / `미정`. 좌측 목록·캔버스 영역·요약 스트립·오늘 보기·모바일 KPI/카드에 모두 적용.
- **프로젝트 판단 단일 규칙(7절)**: `isProjectItem(item)` = `item.type === 'task' && item.category === 'project'` 만. 하위 작업·체크리스트가 있어도 일반 작업은 프로젝트로 표시하지 않음(`addSubtask` 가 `'project'` 카테고리를 상속하던 버그 수정, 기본 시드 마이그레이션 `migrateDefaultSeedProjectType` 추가).
- **캔버스 영역(2·4·5·9·10·14·15·16절)**: `#area-layer` 헤더 — 상단 `프로젝트`(여러 프로젝트 세로, 프로젝트 간 240px+, 부모·자식 가로 160px+, 형제 세로 80px+), 하단 80px+ 아래 독립 작업 `기한 초과 → 오늘 → 예정 → 미정` 가로 4영역(열 간격 40px, 행 간격 14px, 동일 너비 332px, 빈 기한 초과 영역 숨김). 영역 제목 20px/600 + 개수 13px + 색(F1F1F1 / E07A7A / C4D86B / D0D0D0 / AAAAAA), 접기/펼치기(영역명+개수), `+` 영역별 추가(즉시 제목 입력), `↕` 영역 정렬, **영역 제목 드래그로 소속 노드 일괄 이동**, 전체 자동 정렬, 영역 접기·위치 저장(`canvas.areas`).
- **영역 간 드래그(14절)**: 독립 작업을 다른 일정 영역으로 드롭하면 날짜 변경 확인 모달(오늘=오늘 설정, 예정=미래 날짜 입력, 미정=날짜 제거, 기한 초과=과거 날짜 직접 선택 안내) 후 적용·해당 영역만 최소 재배치, 1단계 Undo.
- **노드 디자인 위계(6·7·8절)**: 프로젝트 노드 `#272C22` / `#87974E` 1.5px / 16px+ 패딩 / 제목 19px Bold / PROJECT 라벨+폴더 아이콘 `#414B2D` / 포인트 `#C4D86B` / 진행률 26px / 바 6px `#41463A` / 보조 `#B7B9B0` / 완료·전체 수(0개여도 정상 표시). 일반 작업 노드 `#262626` / `#686868` 1px / 12px+ 패딩 / 제목 16px 600 / 체크박스+제목 / 날짜·D-day 하단 행(기한 초과는 날짜 텍스트만 레드) / 중요 라임 테두리 / 완료 톤 다운 / 내부 체크리스트 완료 수 + 3px 바(`#9EAD54`/`#454545`) + 접기 + 추가 버튼.
- **좌측 전체 작업 목록(11·12절)**: 기본 `프로젝트`(계층 트리, 올리브 포인트 제목, 진행률) → `기한 초과` → `오늘` → `예정` → `미정` (캔버스와 1:1, `buildUnifiedLeftModel` 단일 출처). 행 높이 38px, 15px 본문, 20px 들여쓰기 + 가이드라인, 구역 간 22px, 테두리·카드 배경 제거, 선택 행만 은은한 올리브. 시간순 보기·포스트잇 탐색·사이드바 너비/숨기기 유지, 시간순 보기에는 프로젝트 소속 작업의 프로젝트명 태그 표시.
- **양방향 포커스(13절)**: 좌측 클릭 → 캔버스 카메라 이동(420ms)+일시 강조(600ms 유지+500ms 페이드), 접힌 영역·계층 펼침, 내부 체크리스트는 부모 노드로 이동 후 해당 항목 강조. 캔버스 클릭 → 좌측 행 강조·스크롤·펼침, 프로젝트 클릭 시 하위·연결선·부착 포스트잇 순간 강조.
- **노드 상세 팝오버(21절)**: 우측 도킹 패널 대신 `#inline-editor.is-popover`(360~400px, 380px), 앵커 오른쪽/왼쪽 자동 배치 + 화면 경계 보정, 캔버스 줌과 독립 크기, 150ms Fade-up, 외부 클릭/Esc/닫기, 자동 저장, 동시 1개, 캔버스 크기·위치·여백 변화 없음(`detail-open` 미사용). 오늘 보기·모바일은 기존 시트 유지.
- **요약/필터/기타(17~24절)**: 요약 스트립 `전체 / 기한 초과 / 오늘 / 진행 중 프로젝트 / 오늘 완료율` 클릭 필터(좌측·캔버스 동일), 프로젝트 상위 문맥 유지, 연결선 Shared Trunk 2px `#9EAD54`·포트 중심 일치(호버 리프트 반영), `fitView` 툴바 여백, 생성 Fade-in, reduced-motion, 기존 기능·저장 데이터 보존.

### 26.3 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | `isProjectItem`·`canvasAreaOfItem`·`buildUnifiedLeftModel`·`computeAreaGeometry`·`CANVAS_AREA_LABEL`·`reflowArea`·`moveAreaNodes`·`setAreaCollapsed`·`ensureIndependentNodes`·`migrateDefaultSeedProjectType`, `computeAutoLayout` 4차 재작성(영역·계층·간격), `autoArrange` store 시계 기준 오늘, 시드 6노드, `addSubtask` 카테고리 상속 제거, 요약/필터 명칭 |
| `prototype/src/canvas.js` | `#area-layer` 헤더 렌더·접기·추가 폼·정렬·영역 드래그·영역 간 드롭 날짜 제안, 노드 렌더 4차 디자인, 접힌 영역/프로젝트 처리, `focusOnItems`(접힘 펼침·내부 체크리스트 부모+강조·`glowOnly`), `pulseProject`, 호버 리프트 연결선 반영, `fitView` 보정 |
| `prototype/src/app.js` | `renderLeft` 통합 구조(프로젝트→기한 초과→오늘→예정→미정)·필터 뷰, 구조 행 compact, 요약 `전체`, `onSelectItem` 좌측 강조·스크롤·펼침, 인라인 편집 팝오버, 날짜/카테고리 변경 시 영역 재배치, 오늘 보기·모바일 명칭, 부팅 시 누락 독립 노드 배치 |
| `prototype/src/mobile.js` | KPI/카드 명칭(기한 초과·예정·오늘) |
| `prototype/index.html` | `#area-layer`, 요약 `전체`·`기한 초과`, 명칭 정리 |
| `prototype/styles.css` | 4차 섹션: 영역 헤더, 프로젝트/일반 노드, 체크리스트 바, 좌측 구조 목록, 팝오버·Fade-up, 모션·reduced-motion |
| `verification/logic_tests.js` | 기존 시드/명칭 갱신 + 시나리오 31(24검사) 추가 — 총 636검사 |
| `verification/run_static_checks.py` | 4차 정적 검사 13개 + WCAG 대비 16쌍 추가 — 314검사 / 대비 72쌍 |
| `verification/run_dom_smoke.py` | 4차 좌측 구조·미정 영역 스텝 갱신 — 53스텝 |

### 26.4 검증
- `python3 verification/run_logic_tests.py`: **636 / 636 통과, 실패 0**.
- `python3 verification/run_static_checks.py`: **314 검사 실패 0**, WCAG 대비 **72 / 72**.
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**.
- 실브라우저(원격 Chrome, GitHub Pages 미리보기) 1280×800 / 1440×900 / 1920×1080 및 25절 시나리오 검수 — 결과는 27절 보고 참조.

### 26.5 실브라우저 검수 요약 (원격 Chrome · GitHub Pages 미리보기 p9~p14)
- 해상도: **1280×800 / 1440×900 / 1920×1080** — `fitView`가 영역 헤더를 포함하고 상단 툴바(약 76px)를 피해 배치, 세 해상도 모두 헤더·노드가 화면 안에 들어오고 겹치지 않음. 좌측 패널 오버플로 없음.
- 시드(프로젝트 1 + 오늘 3 + 예정/미정 0): 좌측 `프로젝트 1 / 오늘 3 / 예정 0 / 미정 0`, 캔버스 영역 헤더 `프로젝트 1 / 오늘 3 / 예정 0 / 미정 0`(기한 초과 0건 숨김) 1:1 일치, 오늘 노드 실측 세로 간격 14px.
- 다단계 프로젝트 3개: 루트→하위 가로 580px(≥160), 프로젝트 간 세로 ≥240px, 확장 후 하단 독립 영역 헤더가 프로젝트 하단+80px 아래로 밀려 겹침 없음, 좌측 프로젝트 트리 3개 = 캔버스 프로젝트 3.
- 오늘 0 / 기한 초과 0 / 예정 12건: 좌측·캔버스 개수 일치, 예정 열 세로 간격 14px.
- 영역 조작: 영역 헤더 드래그로 소속 노드 3개 일괄 이동(헤더도 함께 이동) + 토스트 실행 취소로 원복, 영역 접기 상태 새로고침 후 유지, 영역별 `+` 추가(즉시 입력·생성 후 선택, 빈 프로젝트 0%/완료 0/0·NaN 없음).
- 영역 간 드래그: 독립 노드를 예정 영역으로 드롭 → 날짜 선택 확인 모달 → 적용 시 예정 열로 이동·좌측 목록 갱신·1회 실행 취소(배치 포함).
- 노드 상세 팝오버: 380px, 노드 오른쪽 12px 인접 배치, 화면 경계 보정, 캔버스 뷰포트 폭 1166px 불변(`detail-open`·`--detail-w` 미사용), Esc 닫기, 팝오버 밖 클릭으로 닫힘.
- 양방향 포커스: 좌측 행 클릭 → 캔버스 100% 확대·노드 선택·접힌 오늘 영역 자동 펼침, 캔버스 노드 클릭 → 좌측 행 선택 표시·스크롤.
- 요약 필터: `오늘` → 좌측·캔버스 모두 프로젝트 0·오늘 3·나머지 0 + 필터 배너 `오늘 · 3개`, `진행 중 프로젝트` → 프로젝트 1 + 하위 2 문맥, `전체` → 필터 해제.
- 모바일(390×844 오늘 보기): KPI `오늘 / 기한 초과 / 프로젝트 / 완료%`, 카드 `기한 초과 · 오늘 / 확인 필요 / 프로젝트 진행률 / 예정 · 장보기` 정상 렌더.
- 미리보기 파일: `https://nyunyu004.github.io/daily-memo/p14/` (feat 브랜치 빌드).

## 27. P.Plan 최종 로고·파비콘 적용 · 빈 영역 헤더 비겹침 · 오늘 위젯 이동/간격 수정 (2026-12-28)

### 27.1 범위
- 사용자가 최종 컨펌한 **P.Plan 로고**(`downloads/pplan-logo-final-icon.png` · `downloads/pplan-logo-final-lockup.png`)를 SVG로 제작해 웹 상단 로고·브라우저 파비콘으로 적용.
- 사용자 제보 버그 3건 동시 수정: ① 프로젝트 삭제·날짜 변경 뒤 빈 `프로젝트 0`/`오늘 0` 영역 헤더가 노드와 겹침, ② 오늘 보기 위젯이 전부 왼쪽 열일 때 오른쪽 열로 드래그 이동 불가, ③ 오늘 보기 위젯 세로 간격이 위젯 높이에 따라 14px보다 크게 벌어짐.

### 27.2 반영 내용
- **로고·파비콘**: `prototype/assets/pplan-icon.svg`(투명 배경 P. 심볼 — 오픈 D-구멍 P + 단색 다크 눈 2개 + 아래 라임 ●, `#D4F354`, 모서리 곡률 70/70 통일) + `prototype/favicon.svg`(다크 라운드 스퀘어 `#111111`, rx 13/64). `index.html`에 `<link rel="icon" type="image/svg+xml" href="./favicon.svg">`, 상단 `.brand`를 `P.` SVG 심볼 + `P.Plan` 워드마크(점 `.` `#D4F354`)로 교체, `<title>`도 `P.Plan · 피플랜`.
- **빈 영역 헤더 비겹침(`store.js` → `computeAreaGeometry`)**: 헤더 rect(높이 `headH`)와 모든 가시 노드 외곽(첨부 포스트잇 포함)·이미 배치된 헤더를 최소 16px 여유로 비교. `projectNodes.length === 0`이면 `projHead.y = Math.min(originY, minVisibleNodeY - (headH + headGap + areaGap))`, `x = Math.min(originX, minVisibleNodeX)`로 상단 분리. 빈 독립 영역(`catNodes.length === 0`)은 `saved[cat]`/기본 `(colX, indepTop)`이 겹치면 `indepTop` 기준 빈 열(`x += colW + colGap`) → 저장 y 기준 빈 열 → 모든 노드·헤더 아래 순으로 이동.
- **낡은 positions 정리(`store.js` → `computeAutoLayout`)**: 노드가 없는 영역은 `areas[cat].x = null`로 저장해 예전 좌표 잔재가 헤더를 노드 위로 끌어오지 않게 함.
- **오늘 위젯 오른쪽 열 이동(`app.js` → `finishWidgetDrag`)**: 열 기준 `xPct`를 `< 25`(왼쪽)/`>= 25`(오른쪽)로 나눠 최소/최대를 쓰고, 한쪽에 위젯이 없으면 `0` / `50.5` 폴백.
- **오늘 위젯 세로 간격 14px(`app.js` → `layoutTodayWidgets`)**: 위젯 너비를 먼저 적용한 뒤 `autoH` 위젯의 실제 렌더 높이(`Math.ceil(getBoundingClientRect().height)`)를 측정해 `it.h`로 사용. `T_WIDGET_MIN_H(120)`로 부풀리지 않아 모든 위젯 간 세로 간격이 `T_WIDGET_GAP(14px)`로 일치.

### 27.3 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/assets/pplan-icon.svg` · `prototype/favicon.svg` | 신규 — P. 심볼 / 파비콘 SVG |
| `prototype/index.html` | 파비콘 link, `<title>`, 상단 `.brand` 마크업 |
| `prototype/styles.css` | P.Plan 브랜드 최종 오버라이드(`.brand-logo`/`.brand-dot`) |
| `prototype/src/store.js` | `computeAreaGeometry` 헤더 비겹침 보장, `computeAutoLayout` 빈 영역 `x:null` |
| `prototype/src/app.js` | 오늘 위젯 열 판정 폴백, autoH 실측 높이 반영 |
| `prototype/tests/v2-selftest.html` | 실브라우저 N그룹(로고·파비콘·헤더 비겹침·오른쪽 열 이동·14px 간격) 6검사 추가 |
| `verification/logic_tests.js` | 시나리오 32(빈 영역 헤더 비겹침·positions 정리) 5검사 추가 |
| `verification/run_static_checks.py` | `<title>`/상단 로고·파비콘 정적 검사 갱신 |

### 27.4 검증
- `python3 verification/run_logic_tests.py`: **641 / 641 통과, 실패 0**.
- `python3 verification/run_static_checks.py`: **316 검사 실패 0**, WCAG 대비 **72 / 72**.
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**.
- 실브라우저(원격 Chrome, `daily-memo` Pages p15): `v2-selftest.html` **N 그룹 6/6 통과**(N1 로고 SVG 로드·점 `rgb(212,243,84)`, N2 파비콘 link, N3 projects/today 헤더 비겹침 `ov=0`, N4 전부 왼쪽 열에서 오른쪽 열 이동 `xPct=50.53`, N5 세로 간격 `gapL=14.0 / gapR=14.8`, 빈 프로젝트 카드 높이 93.3px). 기존 C그룹(위젯 리사이즈·자동 맞춤) 11/11 유지.
- 라이브 `https://nyunyu004.github.io/life-os-v3/prototype/` 배포 후 SHA-256 일치 확인 및 상단 로고 스크린샷 저장(`downloads/planp-v4-with-logo.png`).

## 28. PLAN.P 캔버스·메모 시스템 통합 개선 (5차 · P0~P2) + PC·모바일 완료 상태 통일 (2026-12-28)

### 28.1 실제 오류 원인
- **영역 분류가 날짜 중심**: 기존 `canvasAreaOfItem`/`computeAutoLayout`이 프로젝트 소속을 날짜(`effectiveDueAt`)로 재분류해, 날짜 없는 하위 작업·손자 작업·오늘 날짜 하위 작업이 하단 `미정/오늘/예정/기한 초과` 영역으로 빠지거나 진행률 분모가 어긋났다.
- **영역 헤더·배치가 저장 좌표(`positions`) 의존**: 프로젝트가 없거나 삭제되면 상단 빈 공간이 남고, 빈 영역 헤더가 노드와 겹칠 수 있었다. 하단 독립 작업에 임의 좌표 저장이 허용되어 자동 재배치가 없었다.
- **메모가 부모와 무관한 절대 좌표**: 부착만 `attachedNodeId`로 두고 위치는 절대 좌표라 부모 이동 시 동반 이동·복원이 보장되지 않았고, 메모 드래그 중 소속 변경/유지 규칙이 없었다.
- **모바일 완료 버튼·카테고리 태그 파편화**: 모바일만 `[완료]/[미루기]/[오늘로]` 버튼과 카테고리 태그를 따로 두고 `buildLeftListModel`(3블록)을 써 PC·캔버스와 분류·명칭이 달랐다. 완료 시 `markLeaving` 애니메이션으로 사라지는 동작도 있었다.
- **소속 판별 중복**: 캔버스·좌측·모바일·진행률이 각자 부모 관계를 계산해 서로 다른 결과를 낼 수 있었다.

### 28.2 P0~P2 완료 여부
| 구분 | 항목 | 상태 |
|---|---|---|
| P0-1 | 공통 소속 판별(`projectRootOfItem`/`isProjectOwnedItem`)·진행률(`getProjectProgress`)·영역 개수·좌측·모바일·캔버스 일원화 (02절) | 완료 |
| P0-2 | 상단 프로젝트 자유 배치 / 하단 독립 작업 고정 그리드(120px 여백·기한 초과 숨김·열 40·행 14·헤더 28) (03절) | 완료 |
| P0-3 | 독립 작업 드래그: 같은 카테고리 순서 변경, 다른 카테고리 날짜 확인 모달, 빈 캔버스 복귀, 프로젝트 편입 메뉴(하위 노드/내부 체크리스트/취소), 소속 해제(하위 보존·확인), 1회 Undo (04절) | 완료 |
| P0-4 | 메모 소속(`attachedNodeId`)+상대 좌표(`relX/relY`), 부착 가이드·점선 미리보기·대상 강조, 동반 이동, 소속 변경 제안, 해제, 부모 삭제 보존 (05절) | 완료 |
| P1-5 | 자동 정렬 7단계(소속→계층→부착 메모 포함 외곽→프로젝트 충돌→+120px 하단→카테고리→충돌 검수), 프로젝트 없으면 상단 빈 공간 없음, 독립 메모는 장애물로만 (06절) | 완료 |
| P1-6 | D안 컴팩트 탭형 메모(탭 `↳ 부모명`/`메모`, 접기·더보기 같은 높이, 패딩 12·간격 8·본문 15px·탭 12.5px/500·6px·1px·너비 240, 5색 팔레트, 접힘 미리보기·개수·크기 보존) (07절) | 완료 |
| P1-7 | 생성 직후 본문 포커스, 직접 편집, 8방향 리사이즈(줌 보정·더블클릭 내용 맞춤·수동 높이 스크롤), 더보기(색·소속 변경·소속 해제·삭제), 메모↔작업 양방향 전환 (08절) | 완료 |
| P1-8 | 좌측 목록(프로젝트별/시간순)·상단 요약·모바일 목록 일치, 프로젝트 소속 작업 하단 중복 금지, 메모 집계 제외 (09절) | 완료 |
| P2-9 | 하단 카테고리 제목 20px Semibold·열 여백 40·세로 14·120px, 부모↔메모 짧은 점선(팔레트 연동 1.25px·화살표 없음·접어도 유지), 120~180ms 모션 (10절) | 완료 |
| P0 추가 | PC·모바일 완료 상태 통일: 모바일 완료 버튼 제거·작업명 왼쪽 체크박스, 완료 시 자동 숨김/이동 금지(제자리 체크·취소선·강조 감소·재해제 가능), `doneDisplay==='hide'`일 때만 숨김, 모바일 공통 모델·명칭 통일(기한 초과/오늘/예정/미정) | 완료 |

### 28.3 주요 수정 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | 공통 소속 판별(`projectRootOfItem`/`isProjectOwnedItem`), `getProjectProgress`, `isDoneHiddenByFilter`/`keepVisibleByDoneFilter`, `canvasAreaOfItem` 소속 우선, `LAYOUT.areaGap:120`·`emptyProjGap:24`, `computeAreaGeometry`/`computeAutoLayout` 고정 그리드 재작성, `updateSticky`(autoH/collapsed/rel), `toggleStickyCollapsed`, `reflowIndependentAreas`, `reorderInArea`, `addSticky` rel 계산, `pcExecutionModel`(activeProjects), `buildUnifiedLeftModel`·`buildBentoModel` 완료 필터 통일 |
| `prototype/src/canvas.js` | D안 탭형 메모 렌더, 접기/펼치기, 더보기(5색·소속 변경·해제·삭제), 부착 가이드·점선 미리보기·대상 강조, 상대 좌표 저장/갱신, 소속 점선(`#sticky-link-layer`), 8방향 리사이즈·자동 맞춤, 독립 작업 드래그(순서·영역·편입 메뉴·소속 해제), 프로젝트 영역만 일괄 이동, rAF 자동 재배치, 메모↔작업 양방향 전환 |
| `prototype/src/app.js` | 요약 `activeProjects`, 시간순 목록 완료 필터, 좌측/캔버스 완료 필터 일치, 오늘 보기 완료 제자리, 인라인 편집 [오늘]/[내일로 미루기] |
| `prototype/src/mobile.js` | `buildUnifiedLeftModel` 전환(프로젝트→기한 초과→오늘→예정→미정), 카테고리 태그·완료/미루기/오늘로 버튼 제거, 작업명 왼쪽 체크박스 + 제자리 완료, KPI/영역 명칭 통일 |
| `prototype/styles.css` | 5차 블록 추가(탭형 메모 D안, 점선·가이드, 편입 강조, 빠른 날짜 버튼, 모바일·PC 체크 공통 스타일) |
| `prototype/index.html` | `#sticky-link-layer` SVG, 인라인 편집 빠른 날짜 버튼 |
| `prototype/tests/r5-selftest.html` | 실브라우저 5차 검수 88검사(A~E + 모바일·완료 상태) 신규 |
| `prototype/tests/r5-viewports.html` | 실브라우저 반응형 검수(1280×800·1440×900·1920×1080) 31검사 신규 |
| `verification/logic_tests.js` · `run_static_checks.py` · `run_dom_smoke.py` | 시나리오 32(5차 고정 그리드·공통 소속) 및 모바일·완료 상태·자동 정렬 정적/DOM 검사 갱신 |
| `docs/DATA-MODEL-SYNC.md` | §10 메모 소속·상대 좌표·완료 표시 정책 추가 |

### 28.4 통합 검수 결과
- `python3 verification/run_logic_tests.py`: **642 / 642 통과, 실패 0**.
- `python3 verification/run_static_checks.py`: **316 검사 실패 0**, WCAG 대비 **72 / 72**.
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**.
- 실브라우저(원격 Chrome, `daily-memo` Pages p21): `r5-selftest.html` **88 / 88 통과, 실패 0** — A 프로젝트 데이터·배치(다단계·날짜 무시 소속·진행률·120px·체크리스트 확장·related 제외·프로젝트 0), B 작업 이동(순서·날짜 확인 모달·편입 메뉴 2종·소속 해제+1회 Undo·데이터 보존), C 메모(생성 포커스·부착 가이드/점선 미리보기·rel 저장·탭 자동 갱신·동반 이동·소속 유지·소속 변경·색 연동 점선·접기/펼치기·부모 삭제 보존), D 메모(디자인 수치·줌 0.8 리사이즈 정확·수동 높이·더블클릭 자동 맞춤·메모↔작업 양방향 전환·기존 제목 보존), E(좌측·캔버스 개수 일치·요약·Undo/Redo·숨기기 필터·새로고침 복원·줌 단축키·오류 없음), M(PC 캔버스·좌측·오늘 보기와 모바일 목록·오늘 보기에서 완료 제자리 유지·라임 체크·취소선·해제·KPI 정확·필터·새로고침 유지·390px 프레임).
- 실브라우저 `r5-viewports.html`: **31 / 31 통과** — 1280×800·1440×900·1920×1080 각각 앱 셸 넘침 없음, 하단 4영역 고정 그리드·헤더 동일 높이, 프로젝트 최하단 +120px, D안 탭형 메모 한 줄 헤더, 소속 점선, 접기·펼치기.
- 실브라우저 `v2-selftest.html`: C그룹(위젯 리사이즈·자동 맞춤) 11/11 · N그룹(로고·파비콘·헤더 비겹침) 6/6 통과. 구 P2 시절 타이포그래피(A1·A2 등 19px/700·16px/600) 등 일부 그룹은 P5 이후 바뀐 화면과 기대값이 어긋나 본 회차 이전부터 실패 상태이며 이번 회차에서 손대지 않았다.
- 라이브 `https://nyunyu004.github.io/life-os-v3/prototype/` 배포 후 `index.html`·`src/store.js`·`src/canvas.js`·`src/app.js`·`src/mobile.js`·`styles.css` SHA-256 일치 확인.
- 스크린샷: `downloads/planp-v5-autolayout.png`(자동 정렬 결과) · `downloads/planp-v5-memo-attached.png`(부착 메모·점선) · `downloads/planp-v5-memo-collapsed.png`(접힌 메모) · 기본 시드 복원 전/후 구분 `downloads/planp-v5-before-restore.png` / `downloads/planp-v5-after-restore.png`.

### 28.5 미해결·남은 참고
- 구 `v2-selftest.html`의 P2 시절 기대값(A/B/D/F/H/I/J/L/M 일부)은 이번 회차 범위 밖의 오래된 기준이라 갱신하지 않았다(5차 이후 동작은 `r5-selftest.html`·`r5-viewports.html`로 검증).
- 모바일 실제 기기(390×844) 대신 앱의 `모바일 390px 뷰` 프레임 및 반응형 하네스로 검증했다.


## 29. r10 — 안정화 · B안 다크 대시보드 · P0~P2 통합 개선 (2026-12-28)

### 29.1 실제 수정 원인
- **드래그 중 비정상 줌(60%→3%)**: 터치로 노드를 끄는 도중 두 번째 손가락이 닿으면 `cancelSingleGestureForPinch()`가 드래그를 취소하고 핀치로 전환했고, `ZOOM_MIN`이 0.02(2%)까지 허용해 두 손가락 거리가 좁아질 때 배율이 3%까지 떨어졌다. 드래그 중 휠/트랙패드 확대도 막지 않았다.
- **하단 영역 드롭 실패**: `areaAtWorldPoint`의 세로 밴드가 `a.h + 24`로 짧아, 카드가 1개뿐인 열의 아래쪽 여백에 놓으면 소속 해제(프로젝트→하단)·영역 이동 드롭이 인식되지 않았다.
- **내부 체크리스트를 밖으로 꺼낼 때 소속 유지**: `finishSubtaskDrag`의 `to-canvas` 경로가 parent_child 연결을 남겨, 브리프의 “외부 노드(독립 노드 전환) → 프로젝트 재편입” 흐름과 어긋났다.
- **오늘 보기**: 자유 배치 2열 위젯(확인 필요가 가장 아래)이라 B안의 정보 우선순위(알림→날짜/진행→오늘→프로젝트→예정·미정)와 다르고, 미정 작업이 예정 카드 안에 섞여 있었다.
- **상단바 1280px 넘침**: 1440 기준으로 맞춘 폭 때문에 1280×800에서 우측 설정 버튼이 20px 잘렸다(태블릿 가로 1180·1024에서도 넘침).
- **기존 정적 검사 6건 실패**: r9 변경(카테고리 배지 제거·Graphite 색) 이후 갱신되지 않은 검사·대비 기준이 남아 있었다.

### 29.2 반영 내용
| 구분 | 내용 |
|---|---|
| P0-1 소속·진행률 | 공통 판별(`projectRootOfItem`/`isProjectOwnedItem`)·`getProjectProgress`(말단만 집계) 유지 + 로직 검증 추가(33-5 중첩 중복 금지). 프로젝트 소속 작업은 날짜와 무관하게 `projects` |
| P0-2 드래그 5방향 | ① 내부 체크리스트→독립 노드(같은 itemId·데이터, 소속 해제) ② 소속 작업→하단 영역(확인 모달→소속 해제+날짜) ③ 하단→프로젝트 편입 ④ 프로젝트 A→B 연결 변경 ⑤ 외부→내부 체크리스트. 하단 영역 드롭 밴드 확장(`max(a.h,200)+180`)으로 미정 포함 어느 영역에서도 빠져나올 수 있음 |
| P0-3 줌·터치 | `ZOOM_MIN 0.02→0.25`, 드래그 중 두 번째 손가락 무시(`hasActiveItemGesture`), 드래그 중 휠 줌 차단, `pointercancel`·`lostpointercapture`·`blur`·`pagehide`·`visibilitychange`에서 `cancelAllPointerGestures()`로 임시 요소·포인터 캡처 정리 |
| P0-4 연결선 | 프로젝트 계층(parent_child)만 표시(하단 영역↔프로젝트 연결선 없음) 유지, 전환 시 잔여 연결선 정리 확인 |
| P0-5 자동 정렬 | 5회 연속 동일 좌표, 수동 이동 노드도 다시 포함, 잠금 유지, 실제 카드/메모 크기 반영, 줌 유지 확인(로직·실브라우저) |
| P0-6 배지 | r9 제거 유지(마크업·공간 없음, `.node-cat-row{display:none!important}` 방어, 분류 데이터 CATEGORY_LABEL 보존) |
| P1-7·8 디자인 | 노드 메타 텍스트(상태·'중요 작업') 제거, 프로젝트/작업 노드 톤 유지, 테두리 대비 상향(`--node-border #5C6675` → canvas 3.25:1, node 2.64:1). 하단 영역 헤더 카테고리 아이콘 복원 |
| P1-9·10 캔버스 구조 | 상단 프로젝트(자유 계층, 박스 없음) + 하단 오늘·예정·미정 3열(큰 테두리 박스 없음, 얇은 구분선, 오늘만 라임), 프로젝트 확장 시 하단 시작 자동 재계산 |
| P1-12 오늘 보기(B안) | 상단 **확인 필요 공지 배너** → **진행률 링 + 지표 4종** → **오늘/예정/미정 3열 보드(CSS Grid)** → **진행 중 프로젝트** 카드 그리드. 1440·1280·1180 3열, 1024 이하 2열, 720 이하 1열 반응형. 상단바는 1400/1240/1100 브레이크포인트로 1440·1280·1180·1024 모두 넘침 없음(날짜 항상 표시). 자유 위젯 배치(절대 좌표·리사이즈 핸들)는 CSS Grid로 대체 |
| P2-13 알림 | 한 번에 1개 질문 · `1 / N` · 좌우 화살표(이전/다음, 첫/끝 비활성) · 바로 누르는 선택지 · 직접 입력 · 나중에 답하기 · 답변 즉시 작업 반영 · 모두 처리 시 “확인할 알림이 없어요” 한 줄 · 답변 이력(`dedupeKey`)으로 동일 질문 반복 방지. 모바일도 1개씩 + ‹ › 이동 |
| P2-14 날짜 | PC 상단바(`#topbar-date`)·오늘 보기 헤더·모바일 헤더에 `12월 28일 월요일` 표시, 자정 타이머(`scheduleMidnightRefresh`)와 `visibilitychange`로 날짜 변경 시 자동 갱신 |
| P2-15 완료·날짜 | 당일 완료 제자리 유지(PC·캔버스·모바일), 100% 링 표시, 날짜 경과 작업은 오늘 열에 날짜/D-day로 구분(과도한 빨간색 없이). **반복 일정**(`recurrence`: 매일/매주/매월, 인라인 편집 반복 선택) 완료 시 완료 기록 유지 + 다음 날짜 새 작업 생성(같은 프로젝트 상위 유지, 중복 회차 방지) |
| P2-16 캔버스 초기화 | 설정에 **위치만 정렬**(데이터 유지, 잠금 유지) / **기본 예시 데이터로 되돌리기** / **캔버스 전체 비우기**(삭제 범위 안내 + 명시적 확인 모달, 사용자 설정·동기화 코드 유지, Undo 1단계, 빈 캔버스에서 새 노드 생성 확인) |
| P2-17 기존 조작 | 14종 유지(더블클릭 생성·＋·우클릭 프로젝트·복사/붙여넣기·Undo/Redo·체크·잠금·메모 부착·접기·색·크기·체크리스트 변환·파일·상태/중요도) |

### 29.3 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/store.js` | `RECURRENCE_LABEL`·`nextRecurrenceDate`·`spawnNextRecurrence`(toggleDone/updateItemProperties/setStatus 연동)·`clearAllData` |
| `prototype/src/canvas.js` | `ZOOM_MIN 0.25`·`hasActiveItemGesture`·`cancelAllPointerGestures`·드래그 중 핀치/휠 차단·드래그 이벤트 정리, 체크리스트 꺼내기 시 소속 해제, `areaAtWorldPoint` 밴드 확장, 노드 메타 텍스트 제거 |
| `prototype/src/app.js` | B안 오늘 보기(`tvAlertBanner`·새 `renderToday`·CSS Grid 3열·진행률 링), 확인 필요 이전/다음, `updateDateLabels`·`scheduleMidnightRefresh`, 설정 초기화 버튼 핸들러, 인라인 편집 반복 선택 |
| `prototype/src/mobile.js` | 날짜 표시, 확인 필요 1개+이동, 기본 카드 순서(확인 필요→오늘→프로젝트→예정) |
| `prototype/src/nlp.js` | 빠른 추가 카드 `undated` 추가 |
| `prototype/index.html` | `#topbar-date`, `#today-alert`, 설정 초기화 섹션, 인라인 편집 반복 행, 모듈 버전 태그 |
| `prototype/styles.css` | B안 대시보드·알림 배너·진행률 링·3열 보드·반응형·모바일 날짜/질문 이동, 상단바 1280 대응, 영역 아이콘, 배지 방어 |
| `prototype/tests/r10-drag-selftest.html` | 드래그 5방향·줌/터치/취소 정리·자동 정렬 5회·겹침 검증 63검사 |
| `prototype/tests/r10-scenarios.html` | 실제 앱 iframe 시나리오 40검사(진행률·자동정렬·메모 확대·알림 이동/답변·모바일 완료 유지·새로고침 유지·프로젝트 삭제·설정 초기화) |
| `verification/logic_tests.js` | 시나리오 33(반복·전체 초기화·진행률 중복 금지) 10검사 추가 → 652검사 |
| `verification/run_static_checks.py` | 참조 존재 검사 쿼리 제거, 카테고리 배지 제거·3영역 자동 정렬 검사 갱신 |

### 29.4 검증
- `python3 verification/run_logic_tests.py`: **652 / 652 통과**
- `python3 verification/run_static_checks.py`: **302 / 302 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**
- 실브라우저 `r10-drag-selftest.html`: **63 / 63 통과**
- 실브라우저 `r10-scenarios.html`: **40 / 40 통과**
- PC 1440×900 · 1280×800, iPad 가로(1180×820·1024×768), 모바일 390×844 레이아웃·스크린샷 검수.

## 30. r11 — 오늘 보기 3단 대시보드 재구성 · 축소 연결선 안정화 · 포커스 타이머/미니 캘린더/오늘의 메모 (2026-12-28)

### 30.1 실제 원인
- **축소 시 연결선 어긋남·끊김**: ① `renderEdges()`가 `sizes` 캐시(렌더 시점 1회 측정)만 사용해, 웹폰트 늦은 적용·호버/선택으로 카드 높이가 바뀌거나 semantic zoom 클래스(`zoom-far`) 전환 시 높이가 달라져도 포트 중심(`y + h/2`)이 낡은 값으로 계산됐다. ② 연결선 `stroke-width: 2`가 world 단위라 줌 50~60%에서 화면 1.0~1.2px로 얇아지고 세로줄이 서브픽셀에 걸려 절반 밝기로 끊겨 보였다. ③ `getNodeRect()`의 선택(-5px)/호버(-2px) 리프트는 CSS `transform` 트랜지션(150ms)과 어긋난 순간이 있었다.
- **오늘 보기 시안 불일치**: 상단 확인 필요 배너가 3줄(≈160px) 박스, 진행률 링이 작고, `오늘 할 일` KPI가 남은 개수(`kpi.today`)라 `오늘` 카드 개수(전체)와 혼동, 3열 카드 `align-items: start`로 미정 카드만 낮음, 진행 중 프로젝트 진행률 바가 `data-pct` 없이 이전 값(첫 렌더 0%)에 머무름, 완료 100% 프로젝트도 '진행 중 프로젝트'에 노출.

### 30.2 반영 내용
| 구분 | 내용 |
|---|---|
| 연결선 | `getNodeRect()`/`measureSizesFromDom()`이 매번 DOM 의 실제 레이아웃 크기(offsetWidth/Height, scale 무관)를 읽어 캐시를 즉시 갱신. semantic zoom 단계 전환 직후 재측정. `ResizeObserver`로 노드 크기 변화(폰트 로드·호버 추가버튼·편집) 감지 → rAF 로 `renderEdges`. `document.fonts.ready` 후 1회 재정렬. `.edge-line/.edge-hit/.temp-edge/.sticky-link`에 `vector-effect: non-scaling-stroke` + `shape-rendering: geometricPrecision` → 모든 배율에서 화면 2px 유지. 노드 리프트 transform 트랜지션 제거(즉시 적용) |
| 3단 셸 | 좌 200px 고정 아이콘 내비(홈/캔버스/프로젝트/할 일/메모 + 하단 알림/설정 — 모두 실제 화면·기능 연결, 가짜 메뉴 없음) · 중앙(헤더 → 가로 요약 바 → 확인 필요 → 3열 보드 → 진행 중 프로젝트) · 우 240px(미니 캘린더 · 포커스 타이머 · 오늘의 메모). 오늘 보기에서 전역 상단바는 0높이로 접어 날짜를 헤더 한 곳에만 표시(알림·설정 팝업은 유지) |
| 색·밀도 | 배경 `#111419` · 카드 `#1C2128` · 내부 카드 `#242A32` · 테두리 `#2D343E` · 주요 `#F2F4F6` · 보조 `#A0A8B4` · 포인트 `#D4F875`. 외곽 24px · 카드 간격 16px · 내부 여백 16px · 모서리 12px · 행 38~44px · 본문 14~15px · 제목 18px |
| 요약 바 | 52px 링(stroke 6, `#D4F875`) + 오늘 진행률 + `오늘 할 일`=오늘 전체 개수(보조 `남은 N개`) + 다가오는 일정 + 진행 중 프로젝트(실제 진행 중만) + 기한 초과 |
| 확인 필요 | 한 줄 공지형(접힘 54px, 클릭·Enter 로 질문+선택지+직접 입력·나중에 답하기 펼침, `1 / N` 이전/다음, 답변 즉시 반영 후 접힘) |
| 3열 카드 | `align-items: stretch` 동등 높이 · 오늘: 헤더 아래 4px 라임 진행률 바 + 접을 수 있는 `이전 미완료 N` · 예정: `30 수` 날짜 블록 + 목록 2컬럼 · 미정: 하단 점선 `+ 빠른 추가` |
| 진행 중 프로젝트 | 완료 상태·100% 완료·아카이브 제외, 8px 라임 바 채움 = 실제 진행률(`data-pct` 수정으로 첫 렌더부터 정확) |
| 미니 캘린더 | 실제 월 이동, 오늘 강조, 마감 있는 날 점 표시, 날짜 클릭 시 그 날 할 일 목록 + `이 날 할 일 추가`(dueAt 저장) |
| 포커스 타이머 | 기본 25:00, 재생/일시정지·리셋, 설정(15/25/45/50 프리셋 + 1~180분 직접 입력), `localStorage('pplan:focus-timer')`로 새로고침 후 남은 시간·실행 상태 이어짐, 종료 시 Web Audio 3음 비프 + 토스트 + 카드 강조 |
| 오늘의 메모 | 실제 `type:'note'` 항목 목록·클릭 시 상세 편집·`＋`로 메모 추가 |
| 헤더 액션 | 통합 검색, `+ 빠른 추가`(오늘 할 일), 화면 설정(글자 크기·배치 초기화) |
| 삭제·유지 | 카테고리 배지 재추가 없음(기존 `display:none` 유지), 노드 캔버스 데이터·드래그·자동 정렬·소속 판별 로직 무변경(연결선 크기 측정만 수정) |

### 30.3 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/index.html` | 오늘 보기 3단 셸(좌 nav·중앙·우 레일) 마크업, 헤더 검색/빠른 추가 |
| `prototype/src/app.js` | 요약 바·1줄 알림(펼침)·3열 카드·프로젝트 필터 반영·진행률 바 `data-pct`, 미니 캘린더·포커스 타이머·오늘의 메모 렌더/이벤트, 내비게이션 핸들러, `__lifeOS.focusTimer` 훅 |
| `prototype/src/canvas.js` | 실시간 DOM 크기 측정(`getNodeRect`/`measureSizesFromDom`), semantic zoom 전환 재측정, `ResizeObserver`·`fonts.ready` 재정렬, `vector-effect: non-scaling-stroke` |
| `prototype/src/store.js` | `buildBentoModel` 진행 중 프로젝트에서 완료·100% 제외 |
| `prototype/styles.css` | r11 블록: 연결선 렌더링 보정 + 오늘 보기 블루 차콜 3단 대시보드·레일 위젯·반응형(1024 3단 유지, 좁으면 아이콘 레일/레일 하단 재배치) |
| `prototype/tests/r11-selftest.html` | 신규 실브라우저 50검사(레이아웃·색·링·알림 펼침·카드 디테일·프로젝트·캘린더·타이머 시작/일시정지/리셋/프리셋/직접입력/새로고침 유지/완료 알림·메모·내비·줌 4단계 연결선) |
| `prototype/tests/r10-scenarios.html` | 7b 순서 기대값을 새 순서(요약 바 → 확인 필요 → 보드)로 갱신 |
| `verification/run_static_checks.py` | 런타임 생성 타이머 id 4개를 DYNAMIC_IDS 에 추가 |

### 30.4 검증
- `python3 verification/run_logic_tests.py`: **652 / 652 통과**
- `python3 verification/run_static_checks.py`: **303 / 303 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**
- 실브라우저 `r11-selftest.html`: **50 / 50 통과** — 3단 200/920/240, 색·여백·모서리 토큰, 1줄 알림 펼침/접힘·즉시 반영, 카드 동등 높이(240/240/240), 진행률 바, 이전 미완료, 날짜 블록, 미정 빠른 추가, 100% 프로젝트 제외·바 채움, 캘린더 월 이동·날짜 추가, 타이머 시작/일시정지/리셋/50분/12분/새로고침 유지/완료 00:00·토스트, 메모 추가, 내비 5종, 줌 100/70/50/35% 연결선 끝점-포트 오차 **0.35 / 0.26 / 0.25 / 0.25px**, 선 두께 2px 유지, 선택 리프트 상태 0.11px.
- 실브라우저 `r10-drag-selftest.html`: **63 / 63 통과** (기존 유지)
- 실브라우저 `r10-scenarios.html`: **41 / 41 통과** (기존 유지)

---

## 31. r12 — PC 캔버스 커스텀 워크스페이스 (오늘·예정·미정 위젯 · 마그네틱 스냅 · 도킹 · 다중 선택 · 레이아웃 저장/초기화) (2026-12-29)

### 31.1 반영 내용 (사용자 원문 1~15절)
| 절 | 반영 |
|---|---|
| 1~2 레이아웃 | 캔버스 좌측에 홈과 동일한 7항목(홈·캔버스·프로젝트·할 일·메모·알림·설정) 64px **아이콘 레일**(`#canvas-nav`, 현재 메뉴만 `#D4F875`). 전체 작업 목록(`#left-panel`) 기본 숨김, 상단 `목록`(`#btn-canvas-list`)으로만 320px 패널 열기·닫기(시간순/프로젝트별 유지, 항목 선택 시 해당 위젯 이동+순간 강조 `ws-focus-glow`/`ws-row-glow`). 상단 도구 영역은 날짜·자연어 입력·새 노드·포스트잇·자동 정렬·목록·보기 설정·다중 선택·실행 취소/다시 실행으로 정리(중복 통계·보기 전환 스위치 숨김). |
| 3~4 독립 위젯 | 하단 고정 영역(`오늘·예정·미정` area 헤더·열) 폐지. `#widget-layer`의 **오늘/예정/미정 3개 독립 위젯**으로 전환(최초 프로젝트 영역 아래 가로 배치, `x·y·w·h·autoH·collapsed·locked·docked·dockSide·dockOrder·dockSize`). 오늘: 라임 아이콘/제목·진행률 바·완료 N/M·`이전 미완료` 접이식·당일 완료 체크+취소선(행에 D-day 반복 없음). 예정: 날짜 블록(`12/30 수`)·같은 날짜 묶음·가까운 날짜순. 미정: 날짜 없는 독립 작업·하단 점선 `+ 빠른 추가`. **프로젝트 미소속 독립 작업만** 표시(홈·캔버스 동일 `items` 데이터, 날짜/소속 변경 시 자동 재분류). |
| 5 자유 이동·크기 | 제목 영역 드래그로 이동(체크박스·제목 클릭=완료, ✎=편집, 행 핸들 `.ws-item-grip`=작업 이동으로 분리). 좌우(`w/e`)·하단(`s`)·모서리(`se`) 리사이즈(호버/선택 시 노출), 기본 300px·최소 240px, 내용 기반 `autoH` + 수동 높이 시 내부 스크롤(하단 핸들 더블클릭=autoH 복귀). |
| 6 마그네틱 스냅 | `workspace.js`의 `computeRectSnap`/`computeResizeSnap` — 좌/우·상/하 모서리, 가로/세로 중심선, 16px 인접 간격, 리사이즈 시 이웃 너비/높이 맞춤. 화면 10px/줌 감지, 드래그·리사이즈 중 라임 가이드(`#snap-guides` 4선)만 표시, 놓으면 해제(영구 그룹 없음). |
| 7 도킹 | 오른쪽(`#dock-right`)·하단(`#dock-bottom`)만 지원. 가장자리 72px 접근 시 반투명 미리보기(`#dock-preview`) → 드롭 시 화면 고정 패널로 전환되고 `#canvas-main` flex 축소로 실 가용 영역 재계산(자동 줌 변경 없음). 세로/가로 배치·순서 삽입(`dockInsertIndex`)·패널 간 구분선(`.ws-dock-sep`)·도크 전체 크기(`#dock-right-resizer`/`#dock-bottom-resizer`)·개별 패널 크기(`dockSize`)·오른쪽+하단 동시 도킹. 제목을 캔버스 안으로 끌면 자유 위젯 복귀(동일 ID·자유 크기 복원·중복 없음). |
| 8 다중 선택 | PC: 클릭 단일 선택·Shift+클릭 토글·Shift+빈 캔버스 영역 선택·Shift+선택 요소 드래그 함께 이동(상대 좌표 유지·잠긴 요소 제외·전체 바운딩 박스 스냅·부착 메모 동반)·Esc/빈 곳 해제. iPad·터치: 상단 **`다중 선택`**(`#btn-multi-select`) 모드 토글(Shift 없이 탭 선택/해제·함께 이동·종료/ Esc 로 일반 복귀). |
| 9 위젯 내부 드래그 | 위젯 작업 → 프로젝트 노드 드롭 = `moveSubtask`+노드 배치(기존 ID·완료·날짜·메모 유지, 위젯에서 제거, 진행률·목록 즉시 갱신, 계층 연결선 생성). 위젯 → 다른 위젯 드롭 = 날짜 변경(오늘/미정 즉시, 예정은 날짜 선택 모달). 프로젝트 작업 → 위젯 드롭 = 확인 모달 후 `detachItems`·계층 연결선 제거·날짜 분류(오늘/미정 즉시, 예정 날짜 선택). 같은 위젯 내 드래그 = `reorderInArea`. 고스트·`.dragging`·드래그 상태 정리. |
| 10 자동 정렬 | `runAutoArrange` → `store.autoArrange({widgets, extraObstacles, skipIndependent})`. 도킹 제외·잠긴 요소 유지·자유 위젯 위치 존중(`arrangeFreeElements`, 16px 간격 충돌 회피, 하단 강제 복귀 없음)·줌 유지. 프로젝트/자유 요소가 서로의 자리를 바꾸므로 **변화가 없을 때까지 최대 4패스 수렴**(기본 배치 `placed=false`일 때는 위젯 기본 y를 프로젝트 하단+56으로 재계산) → 첫 실행에도 결정적. |
| 11~13 디자인·저장·초기화 | 토큰 통일, 카테고리 배지 미재생성, 포트/편집/잠금 아이콘 호버·선택 시 노출, 3D 기울기·글로우 없음. `canvas.workspace` 전체 자동 저장(새로고침 복원), 레거시 데이터는 `normalizeWorkspace`로 기본 레이아웃+데이터 보존. 설정에 `레이아웃 초기화 (위젯·캔버스 배치만)`(`#btn-workspace-reset`, 데이터·완료·계층 보존)과 `전체 데이터 초기화 (모든 작업 삭제)`(`#btn-clear-canvas`, 범위 확인 모달) 분리. |

### 31.2 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/workspace.js` | **신규** — 위젯 키/기본값, `defaultWorkspaceState`·`normalizeWorkspace`·`workspaceOf`, `computeRectSnap`·`computeResizeSnap`, `arrangeFreeElements`, `dockInsertIndex`, `defaultWidgetCoords` |
| `prototype/index.html` | `#canvas-nav` 레일, 상단 도구 영역 재배치(`#btn-canvas-list`·`#btn-multi-select` 추가, 레거시 요소 `.tb-legacy`), `#canvas-main`+`#dock-right`·`#dock-bottom`·`#dock-preview`·`#widget-layer`, 설정에 `#btn-workspace-reset`·초기화 라벨 구분 |
| `prototype/src/canvas.js` | 위젯 렌더(`renderWidgets`·`buildWidgetEl`), 위젯 이동/리사이즈/스냅/도킹/도킹 해제, 항목 드래그(`startWsItemDrag`·`proposeDetachToWidget`), 다중 선택(노드·포스트잇·위젯, `toggleMultiSelect`), `isRenderedNode`(독립 작업은 `canvasCard` 노드만 렌더), `runAutoArrange` 자유 요소 반영, API(`getWorkspaceState`·`getWidgetScreenRect`·`selectWidget`·`focusWidgetItem` 등) |
| `prototype/src/store.js` | `createEmptyState`/`loadState` workspace 정규화, `setWidgetState`·`setDockState`·`resetWorkspaceLayout`, `autoArrange` 수렴 패스·자유 요소 정리, `computeAutoLayout` `extraObstacles`/`skipIndependent`, `settings.canvasListOpen`, `placeOnCanvas({canvasCard})` |
| `prototype/src/app.js` | `canvas-mode` 레이아웃·목록 패널 토글, `#canvas-nav` 내비 매핑, 위젯 인라인 편집 앵커(`source==='widget'`), 레이아웃 초기화 핸들러 |
| `prototype/styles.css` | r12 블록: 레일·상단 도구·목록 패널·캔버스 스테이지/도킹 레이아웃·위젯 전 스타일·가이드·다중 선택 모드 (총 ~700줄) |
| `prototype/tests/r12-selftest.html` | **신규** 실브라우저 통합 69검사(PC 1440×900 · iPad 1024×768 터치 · 모바일 390×844) |
| `prototype/tests/r10-scenarios.html` | r12에 맞춘 기대값 2건(독립 작업 위젯 표시·초기화 버튼 라벨) 갱신 |
| `verification/logic_tests.js` | 시나리오 34(워크스페이스 정규화·스냅·충돌 정리·도킹·초기화·레거시) 21검사 추가 |
| `verification/run_static_checks.py` | r12 정적 검사 33개(파일·요소·토큰·3D 금지·기능 심볼·버전 일치) 추가 |
| `verification/run_logic_tests.py`·`run_dom_smoke.py` | workspace.js 로더 반영 |
| `docs/DATA-MODEL-SYNC.md` | §11 `canvas.workspace` 스키마·저장·레거시 정규화 기록 |

### 31.3 검증 (r12-20261228m)
- `python3 verification/run_logic_tests.py`: **673 / 673 통과** (기존 652 + r12 21)
- `python3 verification/run_static_checks.py`: **338 / 338 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**
- 실브라우저 `r12-selftest.html` (원격 Chrome): **69 / 69 통과** — 레이아웃·레일·목록 토글·토큰, 위젯 3종 표시/완료/이전 미완료/날짜 묶음/빠른 추가/홈 완료 일치/날짜 변경 재분류, 자유 이동·최소 240·수동 높이+스크롤·autoH 복귀, 모서리·16px 간격 스냅·가이드, 오른쪽+하단 도킹·미리보기·가용 영역 재계산(1376→1050, 줌 불변)·도킹 확대 크기 고정·도크/패널 크기·도킹 해제 복귀·중복 없음, Shift 다중 선택·잠금 제외·영역 선택·다중 이동·해제 후 개별 이동, 위젯→프로젝트 편입·위젯 간 날짜 변경·프로젝트→위젯 분리(확인 모달)·고스트 정리·순서 변경, 자동 정렬(충돌 없음·잠금 유지·도킹 제외·하단 강제 복귀 없음·반복 결정적), 새로고침 복원·레거시·레이아웃 초기화(데이터 보존)·전체 초기화 범위 모달·Undo/Redo, iPad 터치 드래그·다중 선택 모드 탭/함께 이동/종료, 모바일 390×844 홈·완료·캔버스 탭
- 실브라우저 `r11-selftest.html`: **50 / 50 통과**, `r10-scenarios.html`: **41 / 41 통과** (기존 유지)

---

## 32. r15 — 홈 화면 UX/UI 개선 (자유 배치 워크스페이스 · 메모 내비 통합 · 타이머/스톱워치 · 캘린더 역할 분리 · 프로젝트 100% 연출) (2026-12-29)

### 32.1 반영 내용 (사용자 원문 0~13절)
| 절 | 반영 |
|---|---|
| 0 원칙 | `170b106`(r14) 기준. R14 캔버스 도킹·자유 배치·리사이즈·스냅·공통 상단바·Undo/Redo 유지, 홈은 새 워크스페이스로 분리해 기존 데이터·`canvas.workspace` 보존. |
| 1 자유 배치 ★ | 상단 공통바·좌측 내비·요약 통계(`#today-kpis`)·확인 필요(`#today-alert`) 고정. 자유 위젯 7종(오늘·예정·미정·진행 중 프로젝트·캘린더·포커스 타이머·스톱워치). 제목 드래그 이동, `w/e/s/se` 리사이즈(최소 크기 키별), 하단 핸들 더블클릭 자동 높이, 위치 잠금, `workspace.js`의 `computeRectSnap`/`computeResizeSnap` 재사용(모서리·중심선·16px 간격·동일 크기), 라임 가이드 4선, 오른쪽/하단 다중 도킹(`#hm-dock-right`/`#hm-dock-bottom`, `.hm-dock-split/.hm-dock-sep` 경계선·도크 크기 리사이저), Shift 다중 선택+선택 모드 버튼(iPad 터치), 영구 그룹 없음, 저장, 화면 설정 `홈 위젯 배치 초기화`. 홈 배치는 `settings.homeWorkspace`에 독립 저장. |
| 2 메모 | 우측 하단 ‘오늘의 메모’ 위젯 제거. 좌측 내비 `메모` 클릭 시 화면 이동 없이 `#hn-notes` 펼침/접힘 — 빠른 추가, 텍스트/체크리스트 모드, 펼쳐 편집·700ms 자동 저장, 체크리스트 항목 토글, 삭제(+Undo), `할 일로 전환`, `포스트잇으로`(캔버스 중앙 생성). 메모는 오늘·예정·미정·캘린더에 자동 포함하지 않음. |
| 3 타이머/스톱워치 | `timewidgets.js` 독립 위젯 2종. 프리셋 **15/30/45/60분** + 직접 입력(1~180분), 시작·일시정지·재개·초기화, WebAudio 비프+토스트 완료 알림. 스톱워치 00:00 경과·일시정지·재개·초기화. 설정은 기본 접힘. `Date.now()` 기준 계산 + `visibilitychange`/`focus`/`storage` 동기화로 홈↔캔버스·새로고침·백그라운드 탭에서 시간 유지(localStorage `pplan:focus-timer`·`pplan:stopwatch`). |
| 4 캔버스에도 표시 | 캘린더·타이머·스톱워치 우클릭(데스크톱)·길게 누르기 560ms·더보기 메뉴 → `캔버스에도 표시`(`showWidgetOnCanvas`). 캔버스에서 자유 이동·리사이즈·잠금·스냅·도킹(R14 로직) + 헤더 `×` 숨기기(`hideWidgetFromCanvas`). 홈과 측정·캘린더 데이터 공유, 위치만 별도. 프로젝트 노드·연결선·진행률과 무관. |
| 5 캘린더/예정 분리 | 캘린더: 월 이동, 일정 있는 날 개수 배지, 날짜 선택 시에만 해당 날짜 목록(재클릭 접힘), 날짜에 할 일 추가. 기본 상태 목록 없음. 예정: 가까운 날짜순 그룹(간결한 날짜/요일 블록), 긴 제목 줄바꿈, 체크·상세 편집. 두 위젯 모두 동일 `items` 즉시 반영. |
| 6 오늘·예정·미정 | 오늘: 전체 개수·완료 진행률(`.hm-progress`+상단 링)·체크리스트·이전 미완료 접기/펼치기. 제목/체크박스 클릭 완료 토글, 완료 행 제자리 유지(취소선·저채도), 완료 작업을 이전 미완료·기한 초과에서 제외하도록 수정, 날짜 자동 변경/삭제 없음, 분류 배지 제거. 상단 통계=위젯 개수 일치. |
| 7 프로젝트 축소 | 카드: 아이콘·이름·진행률·완료/전체·D-day(마감일 있을 때). `auto-fill minmax(210px,1fr)`로 넓으면 2~3열, 좁으면 1열. 빈 공간 최소화. 카드 클릭 → `openItemOnCanvas`로 프로젝트+하위 노드로 카메라 이동·`focus-glow` 짧은 글로우. 가중치 없는 완료/전체 진행률. |
| 8 100% 완료 연출 | 미완료→100% 첫 전환 감지 → 컴페티 42조각 + 팝업 “프로젝트를 완료했어요! / 완료한 프로젝트를 보관할까요?”(보관하기/그대로 두기). `item.celebrated`로 1회만(새로고침·이동 반복 없음), 자동 보관 없음. 좌측 `보관함`에서 완료 프로젝트 보관·보관 프로젝트 복원. |
| 9 좌측 내비 | 홈/캔버스/프로젝트(목록 펼침)/할 일(홈 오늘 목록으로 이동·강조)/메모(목록 펼침)/보관함(펼침)/알림(알림함)/설정. 캔버스 이동은 메뉴 선택 또는 프로젝트 카드·상세 위치 확인 시에만. |
| 10 자연어/상단바 | R14 공통 상단바 유지(로고 1개·중앙 자연어 입력·날짜·Undo/Redo·통합 검색). 기존 NLP 파이프라인 그대로 사용, 판단 어려운 항목만 `questions` → 확인 필요. |
| 11 확인 필요 | 홈 상단 고정. 질문 1개씩 표시(‹ ›·1/N)·답변 버튼·직접 입력·나중에 답하기(1시간/3시간/내일)·답변 후 다음 질문 자동 표시·모두 완료 시 빈 상태 메시지·없을 때 컴팩트. 일반 알림과 구분. |
| 12 디자인 | `#111419/#1C2128/#242A32/#D4F875/스틸블루 #F2F4F6` 유지, 선형 아이콘, 과도한 빈 공간·기울기·이모지 설정 아이콘 없음, 글자 크기 설정 유지, hover `translateY(-1px)`. |

### 32.2 변경 파일
| 파일 | 변경 |
|---|---|
| `prototype/src/home.js` | **신규** — 홈 컨트롤러(모델·고정 KPI/알림·좌측 내비/메모·보관함·자유 위젯 7종·이동/리사이즈/스냅/도킹 트리·다중 선택·메뉴/길게 누르기·100% 연출/컴페티·기본 배치 packDefaults) |
| `prototype/src/timewidgets.js` | **신규** — 타이머·스톱워치·캘린더 위젯 HTML/틱/저장/완료 알림/위임 이벤트 |
| `prototype/src/workspace.js` | `HOME_WIDGET_KEYS`(7)·`HOME_WIDGET_DEFAULT`·`WS_EXTRA_WIDGET_KEYS`·`normalizeWorkspace(options)`·`normalizeHomeWorkspace`·`defaultWidget`·`homeWorkspaceOf` 확장 |
| `prototype/src/store.js` | `settings.homeWorkspace` 정규화·동기화, `setHomeWidgetState/Positions`·`setHomeDockState`·`resetHomeLayout`·`showWidgetOnCanvas`·`hideWidgetFromCanvas`·`archiveItem`·`restoreArchivedItem`·`markProjectCelebrated`, 확장 위젯 setWidgetState/setDockState/reset 대응, import 버전 `r15-20261229` |
| `prototype/src/canvas.js` | 캔버스 추가 위젯(캘린더/타이머/스톱워치) 렌더·`×` 숨기기·공유 시간 갱신·자동 정렬/`present` 필터 |
| `prototype/src/app.js` | `createHome` 연결(`renderToday` 위임), 홈 배치 초기화 버튼, 내비 메모, `createStickyFromNote`, `__lifeOS.home` 훅 |
| `prototype/index.html` | 오늘 보기 마크업을 홈 워크스페이스 셸(내비·고정 영역·스테이지·도크·위젯 메뉴·컴페티/완료 팝업)로 교체, 버전 문자열 `r15-20261229` |
| `prototype/styles.css` | r15 블록(~440줄): 홈 워크스페이스·위젯·도크·가이드·메뉴·타이머/스톱워치/캘린더·컴페티·모달, 1180/980 미디어쿼리 |
| `prototype/tests/r15-selftest.html` | **신규** 실브라우저 통합 97검사(PC 1440×900·iPad 1024×768 터치·모바일 390×844) |
| `verification/logic_tests.js` | 레이아웃 간격 기대값을 현행(110/48/104)으로 갱신 + 시나리오 35(r15 홈 워크스페이스 21검사) 추가 |
| `verification/run_static_checks.py` | 현행 간격·`r15` 버전 검사 갱신 + r15 정적 검사 35개 추가 |
| `verification/dom_stub.js`·`run_dom_smoke.py` | DOM 스텁 `prepend/append` 추가, home.js/timewidgets.js 로더 반영(단일 스코프 이름 충돌 분리) |
| `docs/DATA-MODEL-SYNC.md` | §12 `settings.homeWorkspace`·확장 위젯·보관함 스키마 |

### 32.3 검증 (r15-20261229)
- `python3 verification/run_logic_tests.py`: **694 / 694 통과** (673 → 694, r15 21검사 추가)
- `python3 verification/run_static_checks.py`: **372 / 372 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**
- 실브라우저 `r15-selftest.html`: **97 / 97 통과 (+총계 98)** — PC 1440×900·iPad 1024×768(터치 드래그·다중 선택 모드·길게 누르기)·모바일 390×844(모바일 뷰·가로 오버플로 없음). 항목별: 자유 이동·스냅(4px 오차→정확 정렬)·가이드·리사이즈/자동 높이·잠금·오른쪽+하단 도킹·경계선/도크 크기·다중 선택 동시 이동, 메모 펼침/추가/체크리스트/자동 저장/할 일 전환/포스트잇, 타이머 15·30·45·60 프리셋/직접 입력/일시정지·재개·초기화/새로고침 복원, 스톱워치, 캘린더 선택 목록·날짜 추가·예정 동기화, 캔버스 추가(우클릭·더보기·길게 누르기)·숨기기·홈↔캔버스 시간 동일, R14 캔버스 위젯·도킹 유지, 프로젝트 카드/D-day/3열/클릭 글로우, 100% 컴페티·팝업·반복 없음·보관/복원, NLP, 확인 필요 1/N·다음 질문·완료 상태, 새로고침 배치·데이터 유지, 홈 배치 초기화.
- 기존 검증 갱신: r14에서 바뀐 레이아웃 간격(160/80/240 → 110/48/104)·기본 위젯 크기(340·도크 300/220) 기대값과 r15 버전 정규식으로 갱신(구 r12/r14 기대값 stale 19건 해소). DOM 스모크 stub `prepend` 누락 해소.

### 32.4 배포
- GitHub Pages 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인·스크린샷 `read_file` 확인)

## 33. r16 — PC·태블릿 통합 UX/UI 개선 및 기능 안정화 (2026-12-29)

명세: `P.Plan PC·태블릿 통합 UX/UI 개선 및 기능 안정화` (P0~P5, 0~18절). 기준 `origin/main` `90a5899`(R15) 위에서 구현, 기존 데이터·설정 보존 마이그레이션 포함.

### 33.1 구현 요약
| 절 | 구현 |
|---|---|
| 1 자연어 | `nlp.js` `parseWhen` 재작성 — 이번 주 내로/안에/까지→이번 주 일요일, `까지`=마감·`부터`=시작, 명시 연도·M월 D일 연도 넘김 보정, 다음/이번 주 요일, 다음 달/이번 달/월말/올해 안에, N일·N주·N개월 뒤, 반복(매주/매월/매일 → `recurrence`), `오늘(?!의|날)`·`연말정산` 오인 금지. 날짜 없는 입력은 미정. 등록 직후 `#nlp-result` 스트립(제목·날짜/분류·수정·되돌리기, 12초) |
| 2 분류·완료 | 프로젝트 소속과 날짜 독립(기존 단일 마감일 유지). 완료된 지난 작업은 이전 미완료·기한 초과 집계 제외, 이전 미완료에 원래 마감일 작게 표시. 진행률은 말단 작업만 집계(중복 없음) |
| 3 자동 정렬 | `store.computeAutoLayout` 프로젝트 없이 독립 작업·독립 포스트잇 정렬, 잠금 요소 회피, 프로젝트 그룹 간격 ≥240px. `canvas.runAutoArrange` 화면 고정 위젯도 뷰포트 아래 줄 맞춤, 잠금/도킹 유지, `fitView` 이상치 제외·최소 55% |
| 4 캔버스 위젯 | `#widget-layer`(뷰포트 고정)와 `#widget-world-layer`(배율 연동) 분리. 위젯 우클릭으로 `zoomLinked` 전환. 위젯 내부 작업 드래그(기존 로직) 유지 |
| 5 도킹 | R14/R15 다중 도킹(오른쪽·하단, 분할 트리, 경계선·크기 리사이저, 도킹 해제 크기 유지) 유지, 홈·캔버스 공용 |
| 6 공통 내비·상단 | 상단 중복 보기 스위치·요약 스트립·캔버스 레일 중복 로고 제거. 캔버스 레일에 작업 목록/메모 보조 패널 아이콘 추가(캔버스 아이콘과 동시 활성, 전환 시 배율·좌표 유지) |
| 7~9 홈 벤토 | 12열(좁은 폭 6열) 동적 벤토 그리드(`workspace.packHomeBento`·`home.js`) — 16px 간격, 이동/크기 조절 시 주변 카드 자동 재배치·드롭 미리보기(`#hm-placeholder`)·빈 공간 압축·잠금 유지·겹침/이탈 방지·자동 저장·`홈 위젯 배치 초기화(기본 벤토)`. 기본 레이아웃: 요약/확인 필요 9열(오른쪽 끝=미정 끝), 캘린더 우상단 3열·집중 도구 그 아래, 진행 중 프로젝트 9열 아래. 카테고리 배지 제거·중요 별·제목 줄바꿈 |
| 10 캘린더 | 기본 접힘, 일정 있는 날 개수(칸 아래 숫자 배지), 선택 시 목록·추가, 우클릭/더보기 캔버스 표시. 예정 위젯과 역할 분리 |
| 11 집중 도구 | 타이머·스톱워치를 `집중 도구` 단일 위젯으로 통합. 탭 전환에도 각각의 실행 상태·시간 유지, 프리셋 15·25·45·50분+직접 입력(톱니바퀴 설정), localStorage로 홈↔캔버스·새로고침 공유, 우클릭 캔버스 표시 |
| 12 프로젝트 | 소형 카드 flex 가로 배치+줄바꿈, 클릭 시 캔버스 이동+약 1초 하이라이트, 100% 완료 컨페티+보관 팝업 1회(celebrated), 보관함 복구 |
| 13~15 알림 | `question-generator.js` `category`(required=필수 확인 앰버 `#FFB77A` / decision=결정 필요 라임 `#D5F878` / suggestion=제안 스틸블루). 날짜 없음·중요도 미설정·하위 없음·단순 추천만으로 확인 필요 생성 금지, 삭제·보관 항목 알림 제거, dedupe로 반복 방지. `store.buildNotificationModel` `suggestions` 분리(확인 필요 개수 제외, 알림함 아래 섹션). 홈 확인 필요 얇은 고정 영역 |
| 16 메모 | `memo-panel.js` 신규 — 스틸블루 `#263847` 디지털 포스트잇, 카드 내부 직접 입력·자동 저장(500ms), 아이콘 텍스트/체크리스트 모드·색상·접기·삭제(Undo), 캔버스 드래그(전체→포스트잇, 체크리스트 항목→작업 노드, 노드 위 드롭→소속). 메모는 진행률·할 일·기한 초과·알림 집계 제외 |
| 17~18 디자인·모션 | 다크 팔레트 `#12161C/#1B2028/#232A33/#303945/#F1F3F5/#A6AFBD/#D5F878/#263847/#FFB77A`, 선형 아이콘, 내비 150~200ms·본문 150ms 페이드·벤토 200ms·hover 2px 상승, 3D 회전/지속 글로우 없음 |

### 33.2 변경 파일
- 신규: `prototype/src/memo-panel.js`, `prototype/tests/r16-selftest.html`
- 수정: `prototype/src/{nlp,question-generator,store,workspace,timewidgets,home,canvas,app}.js`, `prototype/index.html`, `prototype/styles.css`(r16 블록), `verification/{logic_tests.js,run_static_checks.py,run_dom_smoke.py}`, r11~r12 import/버전 문자열 `r16-20261229`
- 데이터: `settings.homeWorkspace` `gridVersion:2`(레거시 r15 자유좌표는 도킹/접기/잠금 승계 후 기본 벤토로 1회 이전), 캔버스 `fixedVersion:2`(기존 배치는 1회 기본 화면좌표로), `canvas.workspace.widgets.focus`(timer/stopwatch 저장본 승계), `items.noteColor`, `questions.category`

### 33.3 검증
- `python3 verification/run_logic_tests.py`: **708 / 708 통과** (694 → 708, r16 시나리오 35 확장)
- `python3 verification/run_static_checks.py`: **381 / 381 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**
- 실브라우저 `r16-selftest.html` (프리뷰 `daily-memo/p34`): **82 / 82 통과** — PC 1440×900 · iPad 1024×768(터치 드래그) · 모바일 390×844, 콘솔 오류 0. 항목별: 벤토 정렬/드래그/리사이즈/잠금/Undo, 위젯 내용(오늘·이전 미완료·예정·미정·캘린더·집중 도구), NLP 날짜·반복·오인 금지·확인 스트립, 캔버스 화면 고정/배율 연동/도킹/자동 정렬, 내비 보조 패널, 메모 포스트잇·드래그 전환, 알림 3종·제안 제외·반복 방지, 100% 연출 1회·보관함 복원, 새로고침 유지.
- 미검증(수동): 캔버스 위젯 행에서 프로젝트 노드로의 실제 포인터 드래그(`wsItemDrag` 코드 경로는 미변경, 로직 테스트 `moveSubtask` 등만 검증), 위젯 다중 선택 Shift 드래그는 r16에서 기능 제거.

### 33.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치·PC/iPad/모바일 스크린샷 확인)

## 34. r16 fix — 홈 벤토 동적 높이 재배치 (캘린더 펼침 시 집중 도구 겹침 수정) (2026-12-29)

### 34.1 문제
- 홈 벤토 그리드에서 캘린더 날짜를 클릭해 상세 목록을 펼치면(또는 접으면) 캘린더 위젯 내용 높이만 즉시 바뀌고 `home.js`의 `doLayout()`/`packHomeBento` 재패킹이 실행되지 않아, 아래에 있던 `집중 도구` 위젯이 제자리에 남아 캘린더 하단과 겹쳤다.
- 같은 계열로 스토어 렌더 없이 DOM만 바뀌는 높이 변화(집중 도구 설정 열기/닫기·탭 전환, 캘린더 월 이동, 위젯 내 할 일 추가 등)도 동일하게 겹칠 수 있었다.

### 34.2 수정
- `prototype/src/home.js`
  - `scheduleRelayout()`: rAF로 한 프레임에 1회만 `doLayout()` 실행. 드래그·도크 리사이즈 중에는 건너뛰고, 실제 DOM 높이(`offsetHeight`)가 직전 레이아웃 측정값과 1px 이상 다를 때만 재패킹한다.
  - `ResizeObserver`: 홈 벤토의 모든 카드(고정 카드 `요약`·`확인 필요` + 자유 위젯 6개)를 관찰해 콘텐츠 높이가 바뀌면 재배치를 예약. 위젯 재렌더 시 `syncLayoutObserver()`로 대상을 다시 연결한다.
  - `applyPositions()`/`doLayout()`: 값이 같은 스타일(left/top/width/height)은 다시 쓰지 않도록 `setPxStyle()`로 비교 후 적용(불필요한 트랜지션 재시작·ResizeObserver 연쇄 방지). 레이아웃 후 `measuredHeights`에 실제 측정 높이를 저장한다.
- `prototype/src/timewidgets.js`
  - `initTimeWidgets({ onLayoutChange })` 콜백 추가. `twRefreshCalendars()`(날짜 선택·월 이동·오늘로·날짜에 할 일 추가)와 집중 도구 설정 토글·탭 전환·프리셋/직접 입력 적용 직후 호출해 DOM 변경과 같은 프레임에 재배치를 예약한다.
- `prototype/tests/r16-selftest.html`: B11-1~B11-6 실브라우저 검사 6개 추가 — 캘린더 접힘 기본 16px 간격, 날짜 클릭 펼침 시 캘린더 하단 ↔ 집중 도구 상단 ≥16px 밀림·겹침 없음(고정 카드 포함), 접힘 시 원위치 복원, 오늘 `이전 미완료` 펼침 시 `진행 중 프로젝트` 밀림, 집중 도구 설정 열기 시 위젯·벤토 높이 증가·잘림 없음.
- 자산 버전 문자열 `r16-20261229d`(캐시 즉시 갱신).

### 34.3 검증
- `python3 verification/run_logic_tests.py`: **708 / 708 통과**
- `python3 verification/run_static_checks.py`: **381 / 381 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**
- 실브라우저 `r16-selftest.html` (프리뷰 `daily-memo/p34`): **통과 87 · 실패 0** (PC 1440×900·iPad 1024×768·모바일 390×844, 콘솔 오류 0)
  - B11-2: `calH 311→466`, `focusTop 399→554`, `gap 16.3px`, 겹침 없음
  - B11-4: `focusTop 554→399`(기본 399), `gap 16.3px`
  - B11-5: `todayH 211→247`, `projTop 704→740`, `gap 16.0px`

### 34.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인, 운영 URL에서 29일 클릭 펼침 스크린샷 확인)

## 35. r17 — P.Plan 추가 개선 P0~P5 (명세 1~14절 + 최종 검증 기준) (2026-12-29)

### 35.1 수정 파일
- `prototype/src/store.js` — P0.1 메모↔포스트잇 단일 원본(`noteMemoLines`/`stickyNoteView`/`isNoteSticky`, 레거시 포스트잇→메모 1회 이전), `placeNoteOnCanvas`·`duplicateNoteSticky`·`setDockCollapsed`, 복사/붙여넣기(`fromNote`/`note`), P0.2 자동 배치(Layout 기본값 작업 264px·가로 72·세로 28·프로젝트 간 120, 소속 포스트잇 근접 재배치 `attachedMoved`, 독립 포스트잇 주변 빈 공간 우선 배치)
- `prototype/src/canvas.js` — P0.2 자동 줌(읽을 수 있는 ≥80% 배율, 극단 축소 금지), P0.3 위젯 재렌더 가드(`lastWsRenderSig`)·도트 그리드 간격 14~44px 클램프, P0.1 포스트잇 메뉴(복제/캔버스에서 빼기/메모 삭제)·위치 강조(`focusSticky`), P4.12 헤더 ⋯ 더보기 메뉴(`ws-w-menu`)·잠금 표시(비버튼)·도킹 영역 접기 바(`ws-dock-bar`)·드롭다운 제거
- `prototype/src/home.js` — P2.9 진행률 대시보드(원형+4통계), P0.4 확인 필요 클릭/선택지/답변 후 다음 질문·확인 완료(pendingAllDone), P3.10 글로우 클래스 토글, P1.6/P1.5 공통 헤더(접기·더보기), P5.14 빈 보관함 문구 `보관된 프로젝트 없음`
- `prototype/src/app.js` — P0.4 알림 팝업 고정 위치(메뉴 옆)·바깥 클릭/ESC·홈 내비 클릭 전파 차단(fromAlertTrigger), P2.8 `#brand-home` 홈 이동/최상단 스크롤, P2.7 날짜 텍스트·아이콘, P4.13 캔버스 목록·메모 패널 폭(기본 296px, 드래그 240~520px, `canvasListWidth`/`canvasMemoWidth`, 배율 유지·가용 공간 재계산), P0.1 메모-포스트잇 중복 생성 방지·위치 찾기(`locateMemoOnCanvas`)
- `prototype/src/timewidgets.js` — P1.5 타이머/스톱워치 UI 완전 분리(프리셋·직접 입력 상시, 스톱워치는 시간+초기화/시작만, gear/설정 패널 제거), P1.6 캘린더 숫자 뱃지→도트·오늘(라임 배경)/선택(테두리)/오늘+선택 구분·`일정 N개`
- `prototype/src/memo-panel.js` — P0.1 배치 상태 배지·위치 아이콘(`memo-locate`), 배치 변화 시 포커스 중에도 재렌더
- `prototype/index.html`, `prototype/styles.css` — r17 CSS 블록(상단바 NLP 42px·폰트 15px, 노드 264/340px·제목 15.5/17.5px, 도트 그리드 0.085, 위젯 메뉴·도킹 셀 내용 높이·접힘, 왼쪽 패널 리사이저, 오버플로 방지), 버전 문자열 `r17-20261229d`
- `prototype/tests/r17-selftest.html`(신규), `verification/{logic_tests.js,run_static_checks.py,run_dom_smoke.py}` — r17 명세 기준으로 기존 간격·UI 기대값 갱신 + 실브라우저 80항목

### 35.2 근본 원인 → 수정 결과
- P0.1: 메모/포스트잇이 별도 객체(items vs stickies 복사본)→ 같은 ID(`fromNote`)를 쓰는 단일 원본으로 통합, 드래그 재배치는 기존 포스트잇 이동, 삭제만 원본 제거.
- P0.2: 독립 포스트잇이 항상 최하단에 줄 서던 배치 → 프로젝트 오른쪽·전체 오른쪽·왼쪽·하단 순 빈 공간 탐색(24px 격자, 겹침 검사), 부착 포스트잇은 멀면 부모 아래→오른쪽→위→왼쪽 근접 재배치, 프로젝트 간격 240→120px, 자동 줌 80% 하한.
- P0.3: 캔버스 배율 변경이 위젯 DOM을 매번 재생성하고 fixed 위젯까지 transform 영향 → 렌더 시그니처 가드로 DOM 유지, `#widget-layer`(화면 고정)와 `#widget-world-layer`(월드) 분리, 숫자 tabular-nums, 도트 14~44px 클램프.
- P0.4: 홈 확인 필요 영역이 질문을 펼치지 못하고 알림팝업이 같은 클릭 이벤트로 즉시 닫히던 문제 → 홈 내비 `stopPropagation`, 클릭 시 선택지 표시·답변 후 다음 질문·완료 시 `확인 완료`(비동기 커밋 이후 렌더 보정).
- P1.5/P1.6: 설정 패널 안에 숨은 프리셋/입력 → 타이머 화면에 상시 노출, 스톱워치에서 제거; 캘린더 뱃지 → 도트 + 오늘/선택/겹침 상태 구분.
- P2.7~P2.9: 상단 NLP 42px·15px·최대 1000px 확대·수직 정렬, 로고=홈 버튼(캔버스 상태 유지), KPI 대시보드(원형 76px + 4열 통계·세로 구분선).
- P3.10: 미확인 알림(필수=앰버·결정=라임) 3초 Breathing 글로우, 알림함을 열어보기만 해서는 해제되지 않고 답변 시 종료, 0건이면 얇은 완료/빈 상태로 축소.
- P4.11/P4.12/P4.13/P5.14: 노드 크기·간격·제목 가독성, 도킹 위젯 내용 높이·헤더만 접힘·영역 전체 접기·잠금 표시, 왼쪽 목록/메모 패널 296px·드래그 리사이즈·배율 유지·재계산, 가로 오버플로 0·보관함 문구.

### 35.3 검증
- `python3 verification/run_logic_tests.py`: **708 / 708 통과**
- `python3 verification/run_static_checks.py`: **381 / 381 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **53 / 53 통과**
- 실브라우저 `r17-selftest.html` (프리뷰 `daily-memo/p34`): **통과 79 · 실패 0** (PC 1440×900 · iPad 1024×768 · 모바일 390×844, 콘솔 오류 0)
- 스크린샷(프리뷰 실브라우저): `browser/r17-pc-1440-home-*.png`, `browser/r17-pc-1440-canvas-autolayout-*.png`, `browser/r17-ipad-1024-home-*.png`, `browser/r17-mobile-390-home-*.png`

### 35.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인)

## 36. r17b — 캔버스 메모 삭제 = 원본·사이드바 목록 즉시 제거 · 배치 해제와 명확히 구분 (2026-12-29)

### 36.1 제보와 원인
- 제보: "캔버스에서 메모 삭제했는데 목록에서 안사라지네" (라이브 `361590c` 기준).
- 원인: 포스트잇 더보기 메뉴의 `캔버스에서 빼기 (메모 유지)` 와 `메모 삭제` 가 한 줄 라벨이라 헷갈렸고, 포스트잇에는 삭제 버튼이 메뉴 안에만 있었다. 또 포스트잇 우클릭으로는 메뉴가 열리지 않았고, 노드+메모를 함께 선택해 `Delete` 를 누르면 메모 포스트잇은 삭제되지 않고 선택만 풀리는 경로가 있었다. 삭제 직후 사이드바 갱신은 `store.subscribe → renderAll → applyLayout → canvasMemoPanel.render()` 에 의존하고 있어, 삭제 처리기가 직접 재렌더를 보장하지 않았다. 추가로 사이드바 메모 제목 입력을 누르면 상위 드래그 핸들러(`data-memo-drag`)가 `preventDefault` 로 포커스를 가로채 제목을 편집할 수 없던 문제, 그리고 타이핑 중 500ms 자동 저장으로 상태가 바뀔 때 사이드바 메모 패널이 전체 재렌더되며 입력 포커스를 빼앗기던 문제도 함께 고쳤다.

### 36.2 수정 파일
- `prototype/src/canvas.js` — 포스트잇 우상단 휴지통 버튼(`.sticky-del-btn`, `data-sticky-del`) 추가 = **메모 삭제**(원본 메모+캔버스 포스트잇 제거, 사이드바 목록 즉시 반영). 더보기 메뉴 라벨을 `캔버스에서 빼기 · 메모 목록에는 그대로 유지` / `메모 삭제 · 메모 목록에서도 함께 삭제` 두 줄로 분리. 포스트잇 우클릭(`contextmenu`) → 같은 더보기 메뉴 열기. 동작 처리를 `runStickyAction(stickyId, act)` 로 통합(삭제 후 `renderStickies()` 명시). 노드+메모 동시 선택 삭제(`deleteNodesData`) 시 선택된 메모 포스트잇도 함께 제거.
- `prototype/styles.css` — `.sticky-del-btn`(호버 시 붉은 톤) · `.sm-text`/`.sm-text small` 두 줄 메뉴 설명 · 메뉴 폭 204px · 탭 max-width 보정.
- `prototype/src/memo-panel.js` — 사이드바 메모 제목 입력을 누를 때 상위 드래그 핸들러(`data-memo-drag`)가 `preventDefault` 로 포커스를 가로채던 문제 수정(입력 요소·버튼은 드래그 시작 제외). 타이핑 중 자동 저장 재렌더에도 포커스·커서를 유지하도록 구조 시그니처(`shapeSigOf`: 메모 추가/삭제·배치·색상·체크리스트 전환·접기·추가 모드)가 바뀔 때만 재렌더.
- `prototype/index.html`, `prototype/src/*.js` — 정적 자산 버전 문자열 `r17-20261229g` (브라우저 캐시 즉시 갱신).
- `prototype/tests/r17-selftest.html` — E2b(제목 입력 포커스 가로채기 방지) · E2c(타이핑 중 자동 저장에도 포커스 유지) · E13a~E13e: 헤더 휴지통·우클릭 메뉴·Delete 키 삭제 → 원본·포스트잇·사이드바 목록 즉시 제거, 배치 해제와 라벨 구분 검증. 테스트 iframe URL 에 cb 파라미터를 붙여 라이브 index.html HTTP 캐시(최대 10분)로 옛 자산을 불러오던 문제 방지, E구간 시작 시 메모 패널을 저장 상태와 무관하게 항상 열림으로 초기화.
- `verification/run_logic_tests.py`(시나리오 36, 7항목) · `verification/run_static_checks.py`(r17b 정적 11항목) · `verification/run_dom_smoke.py`(r17b 스모크 1스텝: 헤더 휴지통·더보기·Delete 키·혼합 선택 삭제 → 사이드바 목록 즉시 제거).

### 36.3 검증
- `python3 verification/run_logic_tests.py`: **715 / 715 통과**
- `python3 verification/run_static_checks.py`: **392 / 392 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- 실브라우저 `r17-selftest.html` (운영): **통과 86 · 실패 0** (PC 1440×900 · iPad 1024×768 · 모바일 390×844, 콘솔 오류 0)

### 36.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인)

## 37. r18 — 홈 오른쪽 레일/왼쪽 내비 너비 조절 · 집중 도구·캘린더 정돈 · 목록 연필+휴지통 · 메모 보기 2모드 · 상단 날짜 정렬 · 글로우 3초 · 설정 팝업 (2026-12-29)

### 37.1 제보와 원인
- **"배치 너무 넓고 디자인도 구리고 이상한데. 집중도구랑 캘린더 좌우 넓이 조절할수있게해"**: 홈 벤토는 12열 균등 분배만 있어 와이드 모니터에서 오른쪽 `캘린더`·`집중 도구`가 450~550px 까지 퍼졌고 조절 수단이 없었다. 고정폭 레일을 마지막 3열에 두고 경계선 드래그(240~480px, 기본 300px)로 조절하도록 변경.
- **집중 도구 "타이머" 탭 글자 안쪽 사각형 겹침**: 활성 탭 라벨 일부가 드래그로 1글자 선택된 상태로 남아 전역 `::selection { background: rgba(196,216,107,.3) }` 이 그려진 것. `.tw-focus` 에 `user-select:none` + 투명 `::selection` 적용.
- **직접 입력 `25` 막대 · 프리셋/버튼/여백**: `.tw-custom-input` 이 `flex:1` 로 가로를 다 먹고 있었다. 58px 컴팩트 입력 + `분` + `적용` 중앙 정렬, 프리셋 4열 그리드(30px), 버튼 높이 38px, 컨테이너 쿼리(`@container`)로 240~480px 폭에 맞춰 배율 조정. 스톱워치 모드의 빈 하단 여백도 함께 정리.
- **"상단 날짜 배치 이상하잖아"**: `body:is(.canvas-mode,.today-mode) .topbar > #topbar-date { display:block !important; height:42px }` 가 r17 의 `inline-flex` 정렬을 덮어 내부 글자·아이콘이 위쪽에 붙었다. r18 에서 `display:inline-flex !important; align-items:center` 로 복원(글자·아이콘 중심 = 입력창 중심, ±0px).
- **"할일 목록에 연필 아이콘 눌러도 수정이 안되네" / "연필 수정과 휴지통 삭제 아이콘 같이 넣어서 그 근처 커서 다가가면 보이게하자"**: 프로젝트별 기본 보기의 압축 행(`compact:true`)에는 `.row-edit` 자체가 렌더되지 않았고, 홈 목록 연필(`data-hm-act="edit"`)은 `openInlineEditor` 로 상세 패널을 열었지만 문서 클릭 핸들러가 `[data-hm-act="edit"]` 를 예외에 두지 않아 같은 클릭에 즉시 닫혔다. 목록 모든 행과 홈 목록 행에 연필+휴지통을 나란히 두고(평소 `opacity:0`, 행 호버·포커스 시 표시, 터치 기기에선 상시), 연필 → 그 자리 인라인 제목 수정, 휴지통 → 삭제(하위 있으면 함께) + 되돌리기 토스트.
- **"홈에 네비게이션 창 가로 넓이 조절이 안되네. 조절 되게. 메모기능 있으니까"**: 홈 왼쪽 내비(`#home-nav`)는 고정 `flex:0 0 232px` 였다. 내비 오른쪽 경계에 드래그 핸들(`#hm-nav-resizer`, 200~480px, 기본 232, `settings.homeNavWidth` 저장)을 추가. 1180px 이하(태블릿·좁은 창)에서는 기존 CSS 반응형 폭(198/188/64px)을 유지.
- **"메모 보기 기능이 두가지 있는데 둘다 똑같이 보여서 의미 없는듯"**: 메모 패널에는 보기 전환이 아예 없었고 홈 사이드바와 캔버스 패널이 같은 포스트잇 카드만 그렸다. 보기 토글(목록형/카드형) 추가 — 홈 기본=목록형(색 점+제목+배치됨 뱃지+1줄 요약, 38~40px 행, 클릭 시 그 메모만 펼쳐 편집), 캔버스 기본=카드형(본문·체크리스트 전체, 색상 강조). surface 별 `localStorage pplan:memo-view:*` 로 유지.
- **"이전 미완료 누르면 미완료 내역 펼치기만 할게 아니라 거기도 글로우 표시해줘" / "글로우 표시들이 너무 빠르게 끝남"**: 이전 미완료 통계 클릭 시 `.hm-prev-block.is-glow` 앰버 글로우(3초) 추가. 통계 클릭 위젯 하이라이트(`hm-flash`) 1.1s→3s, 메모 위치 찾기(`sticky-locate-flash`) 1.3s→3s, Focus Navigation 글로우(노드·포스트잇·연결선·하위 항목, `focusState` 유지 시간 1020ms→3000ms, 프로젝트 펄스 800ms→3000ms), 캔버스 위젯 아이템 글로우(`ws-focus-glow` 1.3s→3s, 해제 타이머 1400→3000ms, `ws-row-glow`).
- **"근데 설정도 눌러도 아무것도 안뜨는데 저건 뭔기능이야"**: 홈 내비 설정 버튼은 클릭 핸들러가 `#settings-btn`(숨김)을 클릭했지만 이벤트가 document 까지 올라가 `document` 클릭 핸들러(`.settings-wrap` 바깥 클릭 시 닫기)가 바로 닫아버렸다. `openSettingsPopup(anchor)`/`toggleSettingsPopup(anchor)` 로 통합 — 홈·캔버스 내비 설정 버튼 옆에 설정 팝업(모바일 390px 보기·삭제 전 확인 모달·글자 크기·알림 수신 방식·데모/초기화·JSON·동기화 설정)을 앵커해 열고(`is-anchored` + CSS 변수), 바깥 클릭·ESC 로 닫힘.

### 37.2 수정 파일
- `prototype/src/workspace.js` — `HOME_RAIL_SPAN/DEFAULT(300)/MIN(240)/MAX(480)`, `HOME_NAV_DEFAULT(232)/MIN(200)/MAX(480)`, `clampHomeRailWidth/clampHomeNavWidth`, `defaultHomeWorkspace().railWidth`, `normalizeHomeWorkspace` 보정, `packHomeBento(items, { railWidth })` — 고정폭 레일(마지막 3열 px 고정, 왼쪽 열 균등 분배, 비균등 `xs` 반환). `railWidth` 미지정 시 기존 균등 배치 그대로.
- `prototype/src/store.js` — `setHomeRailWidth(width, {label,history})` (240~480 보정, Undo 가능). `setSetting('homeNavWidth')`.
- `prototype/src/home.js` — `gridMetrics(ws, railOverride)` (`railActive`: 12열 & 캔버스 ≥900px, 동적 `railMax` 로 왼쪽 최소 560px 보호), `spanWidth(span, metrics, col)`, `colAtX`, `updateRailHandle`(리사이저 위치·aria, `col+span>9` 인 위젯이 있으면 표시), `doLayout(ws, railOverride)`, 드래그 이동/리사이즈의 열 계산을 `xs` 기반으로 변경, 레일 드래그(`onRailPointerDown/Move/Finish`, `#hm-rail-resizer`, 너비 배지, 키보드 ←/→ ±16·Home/End, 더블클릭 300), 내비 드래그(`onNavPointerDown/Move/Finish`, `#hm-nav-resizer`, `applyNavWidth` — `.hm-nav` 200ms transition 중 옛 폭을 읽지 않도록 순간적으로 transition off 후 강제 레이아웃, 1180px 이하 반응형 유지, 더블클릭 232), 홈 행 연필 인라인 수정(`startHomeRename`/`hm-item-rename`, Enter 저장·Esc 취소·blur 저장)과 휴지통(`deleteHomeItem`, 되돌리기 토스트), 이전 미완료 글로우(`glowPrevBlock`), `flashWidget` 유지 3000ms(`GLOW_MS`).
- `prototype/src/app.js` — 왼쪽 목록 모든 행에 연필+휴지통(`.row-acts`, `data-row-del`), `deleteItemFromList`(하위 포함 삭제+되돌리기), 문서 클릭 예외에 홈 연필/휴지통 추가, `openSettingsPopup/toggleSettingsPopup` + `handleTvNav(kind, anchor)`, 캔버스/홈 메모 패널에 `surface` 전달.
- `prototype/src/memo-panel.js` — 보기 토글(`data-memo-act="view"`, `state.view`, `state.openId`), `rowHtml`(목록형), 카드형 `postitHtml` 유지(목록형에서 펼친 카드는 접기 시 행으로 복귀), shapeSig 에 view/openId/expanded 포함.
- `prototype/src/canvas.js` — 글로우 유지 시간 3초(`stickyHighlightTimer`, `focusWidgetItems`, `scheduleFade` 3000ms / reduced-motion 1500ms).
- `prototype/styles.css` — r18 블록 추가(약 460줄): 상단 날짜 `inline-flex !important`, `.hm-nav-resizer`/`.hm-rail-resizer`/`.hm-rail-badge`, 집중 도구 컴팩트 CSS + `@container (min-width:380px)/(max-width:268px)` 캘린더·집중 도구 배율, `.row-edit/.row-del`·`.hm-item-edit/.hm-item-del` 호버 표시, `.hm-item-rename`, 메모 보기 토글·`.memo-row`(38px), 글로우 3초 keyframes, `.hm-prev-block.is-glow` 앰버 글로우, `.settings-popup.is-anchored`.
- `prototype/index.html` — `#hm-nav-resizer`, `#hm-rail-resizer`(+`#hm-rail-badge`).
- 자산 버전 `r17-20261229j` (index.html·src/*.js 전부).
- 테스트: `verification/logic_tests.js` 시나리오 37(12항목 — 상수·clamp·normalize·packHomeBento 300/460/240/no-rail·setHomeRailWidth 저장/Undo/reset·homeNavWidth), `verification/run_static_checks.py` r18 16항목, `prototype/tests/r17-selftest.html` A2b + K1~K16 (레일 폭/드래그/클램프/240·480 fit/키보드·더블클릭, 집중 도구 탭 user-select·입력 58px·스톱워치 여백, 홈 연필/휴지통/되돌리기, 내비 드래그·복원, 메모 보기 2모드, 이전 미완료 앰버 글로우 유지, hm-flash 3s, 설정 팝업 홈/캔버스 앵커·바깥 클릭·ESC, 캔버스 목록 연필/휴지통).

### 37.3 검증
- `python3 verification/run_logic_tests.py`: **727 / 727 통과**
- `python3 verification/run_static_checks.py`: **406 / 406 통과**, WCAG 대비 **72 / 72**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- 실브라우저 `r17-selftest.html` (프리뷰 `daily-memo/p35`): **통과 103 · 실패 0** (PC 1440×900 · iPad 1024×768 · 모바일 390×844, 콘솔 오류 0)
- 스크린샷(실브라우저 1920×945): `browser/r18-home-1920-fixed-*.png`(오른쪽 레일 300px 정렬·집중 도구 컴팩트), `browser/r18-stopwatch-1920-*.png`(스톱워치 여백 제거), `browser/r18-settings-popup-*.png`(내비 설정 옆 설정 팝업)

### 37.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인)

## 38. r19 — 라이트 모드(쿨 미스트 & 라임 슬레이트 + 도트 그리드) · 제목 없는 포스트잇 · 집중 도구 링 프로그레스형 (2026-12-29)

### 38.1 요청과 확정 사항
- **라이트 모드**: 사용자가 시안 5종 중 **2안 '쿨 미스트 & 라임 슬레이트'**를 최종 선택하고 **5안의 은은한 도트 그리드**를 조합, 포인트 색은 "그냥 연두가 낫다"로 확정. `⚙️ 설정` 팝업에 `다크 / 라이트` 전환을 추가하고 `settings.theme`(기본 `dark`)에 저장·새로고침 유지.
- **제목 없는 포스트잇**: "포스트잇은 제목 없이 갈거야. 그냥 바로바로 적을 수 있게" — 캔버스 포스트잇의 별도 제목 입력칸을 없애고 생성/클릭 즉시 본문(텍스트/체크리스트) 입력. P0.1 단일 원본(사이드바 메모 ↔ 캔버스 포스트잇) 유지, 사이드바 목록 요약 제목은 본문 첫 줄(비어 있으면 `제목 없는 메모`), 헤더는 `↳ 부모노드` 표시 + 접기/더보기/삭제만 유지.
- **집중 도구 리디자인(추가 지시)**: 1안 '링 프로그레스형'(원형 남은 시간 링 + 차분한 적용 버튼) + 2안 '통합 컨트롤 바' 조합. 프리셋은 **`10분 · 30분 · 60분`** + 직접 입력(분)을 **한 줄 통합 바**에, 하단은 50:50 `초기화 | 시작/일시정지`. 스톱워치는 **원형 링 없이** 큰 숫자 + 상태 라벨 + 타이머와 같은 50:50 버튼만 둔 컴팩트 높이로 확정("스톱워치는 원형 링 필요 없잖아").

### 38.2 수정 파일과 구현
- `prototype/index.html` — `<meta name="color-scheme" content="dark light">`, 페인트 전 깜빡임 방지용 초기 테마 스크립트(`localStorage pplan:theme`), 설정 팝업에 `#setting-theme`(다크/라이트 버튼 `data-theme-opt`). 자산 버전 `r17-20261229n`.
- `prototype/src/store.js` — `normalizeTheme`(dark|light), `settings.theme: 'dark'` 기본값, `ensureUiSettings`/`loadState` 보정, `store.setTheme(theme)`(emit·persist). `noteTitleFromMemo(memo, fallback)`(줄 앞 체크리스트 기호 제거·첫 줄 80자·빈 본문은 레거시 제목 또는 `제목 없는 메모`) + `applyNoteTitleFromMemo` 를 메모 수정 경로(updateItem·updateItemProperties·포스트잇 항목 추가/수정/삭제/재정렬/작업 전환)에 연결 → 메모 본문 첫 줄이 항상 title 로 파생되어 사이드바·홈 내비·검색·모바일 제목이 일치.
- `prototype/src/app.js` — `applyUiTheme()`(html[data-theme=light] 설정·`pplan:theme` 미러·colorScheme·버튼 aria-pressed), `setThemeFromUi(theme)`(토스트 + 캔버스/홈 재렌더), `#setting-theme` 클릭 처리, `renderAll`/`syncSettingsControls` 반영.
- `prototype/src/canvas.js` — `stickyTitleEdit`·`.sticky-title-input`·제목 편집 경로 제거. 본문은 텍스트 textarea(`.sticky-note-text`) 또는 체크리스트 항목만, 레거시(승격 전) 제목은 읽기 전용 캡션. `focusStickyBody(stickyId)` 추가 — 포스트잇 본체 클릭 시 텍스트는 textarea 끝으로 포커스, 체크리스트는 빈 항목 입력칸을 열고, 접힌 메모는 펼친 뒤 포커스(드래그 직후 300ms 는 제외). 새 포스트잇 `createStickyAt` 는 textarea 캐럿 끝으로 즉시 포커스.
- `prototype/src/memo-panel.js` — 메모 카드 제목 입력 제거(`.memo-card-title` 요약 표시), `noteTitle`/`noteHeading` 이 본문 첫 줄을 요약 제목으로 파생(빈 본문 → `제목 없는 메모`), 새 메모/열기 포커스는 본문 입력칸, `data-memo-field="title"` 저장 경로 제거.
- `prototype/src/timewidgets.js` — `TIMER_PRESETS = [10, 30, 60]`, 기본 30분. 타이머: 원형 SVG 링(r=52, dasharray/dashoffset 은 남은 비율) + 링 중앙 `MM:SS`·`남은 시간/집중 중…/일시정지/완료` + 통합 바(`.tw-bar`: 프리셋 3개+직접 입력+`적용`) + 50:50 버튼. 스톱워치: 링 없이 큰 숫자(`tabular-nums`)+상태+50:50 버튼. `updateAll` 에서 링 아크·`is-long`(1시간 이상 폰트 축소)·라벨 갱신(버튼 텍스트만), `twFocusHtml` 재구성.
- `prototype/styles.css` — ① r19 라이트 오버라이드 블록(약 6천 줄): 다크 CSS 리터럴 색상을 속성별로 변환한 `html[data-theme="light"] …` 규칙 + 라이트 토큰(`--bg #F1F5F9`, `--canvas #EEF2F6`, 카드 `#FFFFFF`, 본문 `#0F172A`, 보조 `#475569/#64748B`, `--accent #65A30D`, `--on-accent #10200A`, `--accent-soft #ECFCCB`, `--accent-text #3F6212`, 모바일 `--bento-*`), 캔버스 도트 그리드 `#CBD5E1`, 포스트잇 5색/메모 5색 라이트 팔레트, 위젯 헤더(오늘 `#ECFCCB`·예정 `#E0F2FE`·미정 `#F1F5F9`), 연결선 `#65A30D`, 캘린더 오늘 잉크 `#14260A`, 주요 라임 버튼 잉크 `#14260A`, 설정 팝업 `#0F172A`, 스크롤바. ② r19 집중 도구 링/통합 바/50:50 버튼 CSS + 컨테이너 쿼리(240/380px) + 라이트 모드 링(`#E2E8F0` 트랙·`#65A30D` 아크) 규칙.
- `prototype/tests/r17-selftest.html` — E2b/E2c 를 제목 입력칸 없음·본문 포커스 기준으로 갱신, D1/D1b/D1c/D2/D3/D3b/D4/D5(링·통합 바·차분한 적용 버튼·50:50·아크 감소·스톱워치 링 없음/비율), K4/K6/K7(레일 240/480 통합 바 3프리셋·50:50·스톱워치 링 없음), **L1~L15**(테마 컨트롤·라이트 토큰·도트 그리드·설정 팝업·제목 없는 포스트잇 생성/즉시 입력/목록 요약/빈 메모 `제목 없는 메모`/클릭 포커스/체크리스트 새 항목/헤더 ↳+버튼/라이트 포스트잇/다크 복귀), H2(새로고침 후 라이트 유지), M3(모바일 라이트 가독성).
- `verification/logic_tests.js` 시나리오 38(15항목: 테마 기본/정규화/저장·복원/이전 저장본 보정, noteTitleFromMemo, 메모 수정 title 파생, 체크리스트 동기화, stickyNoteView 단일 원본), `verification/run_static_checks.py` r19 12항목 + 라이트 대비 18쌍(총 대비 90쌍), 기존 r17b/r18 검사 문구 갱신.

### 38.3 검증
- `python3 verification/run_logic_tests.py`: **742 / 742 통과**
- `python3 verification/run_static_checks.py`: **438 / 438 통과**, WCAG 대비 **90 / 90**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- 실브라우저 `r17-selftest.html` (프리뷰 `daily-memo/p36`): **통과 124 · 실패 0** (PC 1440×900 · iPad 1024×768 · 모바일 390×844, 콘솔 오류 0)
- 라이트 실브라우저 DOM 대비 감사(홈·캔버스·설정 팝업): 가독성 위반 0 · 어두운 면 0
- 스크린샷: `browser/r19-home-light-timer-*.png`, `browser/r19-home-light-stopwatch-*.png`, `browser/r19-home-dark-timer-*.png`, `browser/r19-canvas-light-sticky-*.png`, `browser/r19-mobile-light-*.png`, `browser/r19-settings-light-*.png`

### 38.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인)

## 39. r20 — 집중 도구 숫자 클릭 간단히(미니) 보기 · 스톱워치 높이 자동 축소 · 캔버스 리사이즈/컴팩트 · 드래그 잔상 제거 · 도킹 행 들여쓰기 · 레일 리사이저 정리 (2026-12-29)

### 39.1 요청과 확정 사항
- **스톱워치 전환 시 카드 높이 자동 축소**: 타이머 → 스톱워치로 바꾸면 카드가 타이머 높이만큼 남아 아래가 비던 문제(홈 오른쪽 레일 · 캔버스 자유/도킹 공통). 사용자가 높이를 직접 키운 게 아닌 수동 높이도 탭 전환 시 자동 높이로 풀어 내용에 맞춘다.
- **캔버스 집중 도구 크기 조절**: 자유/화면 고정 위젯은 좌우·하단·모서리 핸들, 도킹 상태는 도킹 경계선으로 조절(동작 확인 + 테스트 추가). 최소 너비를 200px까지 허용.
- **간단히(미니) 보기 — 숫자 클릭 토글**: 헤더 버튼 없이 타이머 링 가운데 숫자/스톱워치 큰 숫자를 클릭하면 전환(저장 `pplan:focus-mini`). 미니 모드에서는 카드 배경·테두리·그림자·헤더를 모두 투명/숨김 처리하고 타이머는 원형 SVG 링 + 숫자만, 스톱워치는 큰 숫자만 표시. 미니 상태에서도 숫자 영역을 끌어 위치 이동 가능(호버 시 은은한 점선·grab 커서), 이동 없는 클릭은 전체 UI 복귀.
- **작게 리사이즈하면 숫자 위주 컴팩트 자동 보기**: 컨테이너 폭 232px 이하(`@container`) 또는 수동 높이 212px 이하(`.is-compact`)에서 탭·바·상태줄을 숨기고 작은 링/숫자 + 초기화/시작 버튼만 표시(헤더는 한 줄 슬림).
- **드래그 이동 잔상 제거**: 캔버스 자유 위젯을 끌 때 고스트 복제본을 쓰지 않고 원본이 직접 따라오게 변경(고스트는 도킹 위젯 꺼내기에만 사용). 홈·캔버스 드래그/리사이즈/미리보기 요소에 `transition: none !important`, 놓은 뒤 미리보기·드래그 클래스 정리.
- **캔버스 도킹 위젯 작업 행 들여쓰기**: 작업 행 그립을 절대 배치 슬림 핸들로 바꿔 체크박스를 헤더 아이콘 시작선(좌측 패딩 14px)에 맞춤(기존 38px → 15px).
- **홈 레일 리사이저**: 평소에는 선·손잡이 투명(opacity 0), 호버/포커스/드래그 중에만 표시. 높이를 오른쪽 레일 위젯(캘린더·집중 도구) 범위로 제한해 아래 전체 폭 카드 위를 가로지르지 않게 함.

### 39.2 수정 파일과 구현
- `prototype/src/timewidgets.js` — `pplan:focus-mini` 저장·`twFocusMini/twToggleFocusMini/syncFocusModeDom`, 탭 전환 직전 `pplan:focus-tab-before` 이벤트, 숫자 영역 `data-tw-act="mini-toggle"`(타이머 `.tw-ring-center`, 스톱워치 `.tw-time`, Enter/Space 키 지원).
- `prototype/src/home.js` — 탭 전환 직전 수동 높이가 내용보다 크지 않으면 `autoH`로 되돌리는 `unfreezeFocusHomeHeight`, 너비(열)만 바꾼 리사이즈가 높이를 수동 고정하던 버그 수정, 미니 모드 드래그(헤더 대신 숫자 영역·지연 포인터 캡처), `hm-layout-dragging` 전환 정지, `updateRailHandle` 높이 제한.
- `prototype/src/canvas.js` — `unfreezeFocusCanvasHeight`, 위젯 드래그 고스트를 도킹 전용으로 축소(자유 위젯은 원본 이동), 미니 모드 드래그+클릭 구분(`deferCapture/fromMiniClick`), `widgetMinWidth` 적용, `syncFocusModeDom` 호출.
- `prototype/src/workspace.js` — `WIDGET_MIN_W_OVERRIDE = { focus: 200 }` 를 `normalizeWorkspace`·`widgetMinWidth` 에 반영.
- `prototype/styles.css` — r20 블록(드래그 transition 정지, 리사이저 은닉·표시, 도킹 행 그립 절대배치·본문 좌측패딩 14px, `.ws-widget` 컨테이너 쿼리 232px 컴팩트, `.is-compact`, 투명 미니 모드 + 라이트 모드 보정).
- `prototype/tests/r20-selftest.html` — N1~N24(탭 축소·수동 높이 해제·미니 토글/투명/드래그/복귀·레일 리사이저·캔버스 리사이즈/컴팩트/드래그/도킹/행 들여쓰기). 자산 버전 `r17-20261229o`.

### 39.3 검증 (로컬 Headless Chromium 1920×945 실브라우저 + 수치·캡처)
- `python3 verification/run_logic_tests.py`: **742 / 742 통과** · `run_static_checks.py`: **438 / 438 통과**(WCAG 90/90) · `run_dom_smoke.py`: **54 / 54 통과**
- `r20-selftest.html` 실브라우저: **25 / 25 통과**, 콘솔 오류 0 · `r17-selftest.html` 회귀: **124 / 124 통과**, 콘솔 오류 0
- 실클릭 실측: 홈 타이머 405px → 스톱워치 **250.6px**(-154.4, 하단 여백 16px) · 타이머 미니 154px · 스톱워치 미니 66.7px(투명 배경·헤더 숨김) · 캔버스 자유 위젯 리사이즈 280→340(너비, autoH 유지)·높이 410→477 · 미니 154px · 컴팩트(210px) 헤더 52px 한 줄 · 도킹 행 체크박스 인셋 15px(헤더 패딩 14px) · 드래그 중 `.ws-dock-ghost` 0개·opacity 1·transition 0s · 레일 리사이저 rest `::before` transparent·`::after` opacity 0.
- 캡처: `browser/r20-home-timer-full.png`, `r20-home-stopwatch-shrunk.png`, `r20-home-timer-mini.png`, `r20-home-stopwatch-mini.png`, `r20-home-timer-mini-hover.png`, `r20-canvas-focus-timer.png`, `r20-canvas-focus-resized.png`, `r20-canvas-focus-mini.png`, `r20-canvas-focus-compact.png`, `r20-canvas-dock-rows.png`, `r20-canvas-drag-mid.png`, `r20-home-rail-resizer-rest.png`

### 39.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인)

## 40. r21 — 집중 도구 저장 높이 무시 · 무조건 자동 축소 (2026-12-29)

### 40.1 요청과 원인
- 사용자 제보: 홈 "집중 도구"를 스톱워치(00:02 · 일시정지 · 초기화 | 재개)로 바꿨는데 카드 아래 빈 공간이 그대로 남음("스톱워치 홈에서 사이즈 안바뀐다니까/?? 아래 빈공간 잇짢아").
- 원인: r20의 `pplan:focus-tab-before` 해제 로직이 `w.h <= natural + 6`(저장 높이가 현재 내용 높이보다 크지 않을 때만) 조건이라, 기존 기기에 저장된 수동 높이(`h > 0`, `autoH:false`)가 타이머 내용 높이(≈405px)보다 큰 경우(예: 520px) 조건에 걸리지 않아 그대로 고정됐다. 카드가 405px에 머문 채 스톱워치 내용(251px)과의 차이 170px가 아래 빈 공간으로 남았다. (로컬 실브라우저에서 `h=520 → 스톱워치 전환 후 h=405, gap=170.4px` 로 재현)
- 또한 미니 모드(숫자 클릭) 전환에도 같은 해제가 없어 수동 높이가 남았다.

### 40.2 수정 파일과 구현
- `prototype/src/timewidgets.js` — `dispatchFocusHeightReset(reason)` 추가(`pplan:focus-height-reset` CustomEvent). 탭 전환 시 기존 `pplan:focus-tab-before`와 함께, `twToggleFocusMini()`(숫자 클릭/Enter·Space) 전환 직전에도 발행.
- `prototype/src/home.js` — `unfreezeFocusHomeHeight`에서 높이 비교 조건 제거: `focus` 위젯에 `h > 0 || autoH === false`가 있으면 **무조건** `{ h: 0, autoH: true }`로 저장하고, 현재 DOM의 인라인 `height`·`is-manualh` 클래스도 즉시 해제 후 `scheduleRelayout()`. `pplan:focus-tab-before`·`pplan:focus-height-reset` 둘 다 수신.
- `prototype/src/canvas.js` — `unfreezeFocusCanvasHeight`도 조건 없이 `autoH === false`면 `{ h: 0, autoH: true }`로 저장하고 DOM 고정 높이(`style.height`·`is-manualh`) 즉시 해제. 두 이벤트 모두 수신(자유 위젯·도킹 모두).
- `prototype/index.html`·`src/*.js` — 자산 버전 `r17-20261229o` → `r17-20261229p`.
- `prototype/tests/r21-selftest.html` — R1~R9(저장 수동 높이 520px에서 스톱워치 탭 축소·하단 여백, 시작→일시정지 유지, 타이머 복귀, 수동 높이에서 미니 토글, 미니 복귀, 캔버스 자유·미니·도킹).

### 40.3 검증 (로컬 Headless Chromium 1920×945 실브라우저 + 수치·캡처)
- `python3 verification/run_logic_tests.py`: **742 / 742 통과** · `run_static_checks.py`: **438 / 438 통과**(WCAG 90/90) · `run_dom_smoke.py`: **54 / 54 통과**
- `r21-selftest.html` 실브라우저: **9 / 9 통과**(총계 포함 10/10), 콘솔 오류 0
  - 홈: 저장 수동 높이 520px·autoH:false → 스톱워치 탭 클릭 후 **405px → 250.6px**(하단 여백 **16.0px**), `autoH:true`, `h:0`
  - 스톱워치 시작 → 일시정지(00:01, "일시정지") 후에도 250.6px 유지 · 하단 여백 16.0px
  - 타이머 복귀 405px · 수동 높이 520px에서 미니 토글 → **66.7px** · 미니 복귀 250.6px
  - 캔버스 자유 위젯 520px → 스톱워치 255.6px(여백 15px) · 수동 높이에서 미니 66.7px · 도킹 403px → 249px
- `r20-selftest.html` 회귀 **25 / 25** · `r17-selftest.html` 회귀 **124 / 124** 통과, 콘솔 오류 0
- 실마우스 실측(`verification/r21_browser_measure.json`): 수동 높이 520px 저장 상태 → 스톱워치 탭 250.6px(여백 16px) → 시작 2초 뒤 일시정지(00:02 · 일시정지 · 초기화 | 재개) 250.6px(여백 16px) → 미니 66.7px → 타이머 복귀 405px
- 캡처: `browser/r21-home-stopwatch-shrunk.png`, `r21-home-stopwatch-paused.png`, `r21-home-stopwatch-mini.png`, `r21-home-timer-restored.png`
- 운영 라이브 직접 실브라우저(`verification/r21_live_measure.json`, `browser/r21-LIVE-home-stopwatch-paused.png`): 저장 수동 높이 520px → 스톱워치 탭 250.6px(여백 16px) → 00:02 일시정지 상태 250.6px(여백 16px), 콘솔 오류 0, 라이브 자산 `r17-20261229p`

### 40.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — main `01d4089` 푸시 후 라이브 SHA-256 일치 확인(index.html·styles.css·src/*.js 14개 전부 MATCH), 라이브 버전 `r17-20261229p`

## 41. r22 — 상단 [ ✓ 완료 비우기 ] · 설정 팝업 슬림화 · 자연어 알 수 없는 텍스트 → 홈 미정 누락 수정 (2026-12-29)

### 41.1 요청과 원인
- **상단 [ ✓ 완료 비우기 ]**: 상단 바 우측 `[ ↶ ] [ ↷ ] [ 🔍 ]` 옆에 얇은 세로 구분선(1px)을 두고 같은 높이·모서리·테두리의 차분한 필 버튼을 추가. 누르면 현재 체크(완료)된 할 일만 한 번에 정리(목록·캔버스에서 사라짐, 미완료·프로젝트 노드는 유지), 실수 대비 `되돌리기(Ctrl+Z)` 토스트 + store Undo 스택 1단계.
- **설정(⚙) 팝업 슬림화**: 실사용자에게 불필요한 개발·디버그 항목 제거 — 부하 테스트 프리셋(50/100개 데모), 모바일 390px 보기 토글, 기본 예시 데이터로 되돌리기, 위치만 정렬 버튼, 하단 IndexedDB·규칙 기반 시뮬레이션 기술 문구. 핵심 항목(삭제 전 확인 모달·화면 테마·글자 크기·알림 수신 방식·초기화 3버튼·백업/복원·동기화 설정)만 유지.
- **홈 자연어 → 미정 누락 (#7417)**: `store.addItem` 의 NLP 경로가 제목에 프로젝트 이름이 없을 때 `settings.pcActiveProject`(마지막으로 클릭/선택한 프로젝트)로 임의 소속시켰다. 캔버스에는 프로젝트 하위 노드로 보이지만, 홈 `미정` 카드·좌측 목록은 프로젝트 소속 항목을 제외하므로 홈 `미정`에만 안 보였다(로컬 실브라우저에서 프로젝트 클릭 후 `ㅁㄴㅇㄹ` 입력 → 부모 엣지 `PPLAN 출시 준비 → ㅁㄴㅇㄹ` 생성, 홈 미정 0건으로 재현).

### 41.2 수정 파일과 구현
- `prototype/index.html` — `.topbar-right` 의 `#search-open` 오른쪽에 `.topbar-done-sep` + `#btn-clear-done`(`✓ 완료 비우기`, 툴팁 `체크된 완료 할 일을 한 번에 비웁니다 · 프로젝트·미완료는 유지`) 추가. 설정 팝업을 핵심 항목만 남긴 슬림 구성으로 교체(제거: `#toggle-mobile`·`#load-50`·`#load-100`·`#reset-default`·`#btn-layout-reset`·하단 기술 문구).
- `prototype/src/store.js` — `archiveCompletedTasks(meta)`: `status==='done'` 인 일반 작업(`type==='task'`, 프로젝트 `category==='project'` 제외)을 보관(`archived`) 처리하는 커밋 1회(=Undo 1단계). 보관되는 상위 아래의 살아있는 하위는 `parent_child` 연결을 끊어 고립 방지, 상위 진행률 재계산. `addItem` NLP 경로에서 `pcActiveProject` 폴백 제거 — 제목에 프로젝트 이름을 **명시한** 경우(`explicit.length === 1`)만 프로젝트 하위로 연결하고, 그 외에는 날짜 없는 일반 `task`(`dueDate/scheduledAt: null`)로 저장.
- `prototype/src/app.js` — `#btn-clear-done` 클릭 → `store.archiveCompletedTasks({label:'완료 항목 비우기'})` → 결과 토스트(`완료 항목 N개를 비웠어요.`, `되돌리기 (Ctrl+Z)` 버튼, 6초 표시, 클릭 시 `store.undo()` + 재렌더). 설정 팝업 제거 항목의 이벤트·참조 정리(`toggleMobile`·`loadPreset`·`reset-default`·`btn-layout-reset`·미사용 `seedPresetState` import).
- `prototype/src/canvas.js` — `isRenderedNode` 에서 보관·취소된 일반 작업 노드를 숨김, `renderEdges` 표시 루프에 `isRenderedNode` 검사 추가(보관된 노드로 이어지던 연결선도 미표시 · Undo 시 함께 복원).
- `prototype/styles.css` — r22 블록: `.topbar-done-sep`(1px×22px, #2D343E), `.done-clear-btn`(38px·radius 8px·#242A32/#2D343E/#C9D1DC, 호버 라임), 라이트 테마(흰 배경·#E2E8F0·#475569) 대응, 1200px 이하 여백 보정.
- `prototype/index.html`·`src/*.js` — 자산 버전 `r17-20261229q`.
- `prototype/tests/r22-selftest.html`(신규) — A~J 20검사: 버튼 배치/구분선/높이·모서리·테두리·툴팁, 라이트 대응, 완료만 archived·프로젝트/미완료/메모 유지, Undo 1단계 라벨, 되돌리기 토스트, 홈·캔버스 즉시 제거, 캔버스 노드·연결선 숨김, 토스트 되돌리기·Ctrl+Z 복원, 설정 팝업 슬림 내용·제거 항목 부재, 프로젝트 선택 상태에서 자연어 `테스트아무말` → 프로젝트 미소속 일반 task + 캔버스 미정 위젯·홈 미정 카드 동시 표시.
- `prototype/tests/r10-scenarios.html` — 제거된 `#btn-layout-reset`·`#reset-default` 기대값을 새 슬림 설정(홈/캔버스 배치 초기화 + 전체 데이터 초기화) 기준으로 갱신. `bento-selftest.html`·`browser-selftest.html`·`p5-selftest.html` 의 `#toggle-mobile` 클릭을 `store.setSetting('mobilePreview', …)` 로 대체.
- `verification/logic_tests.js` — 시나리오 39 (11항목): 프로젝트 선택 중 알 수 없는 자연어 미소속·홈 undated 포함·캔버스 노드 생성, 프로젝트 이름 명시 시 하위 연결 유지, `archiveCompletedTasks` 개수/상태/진행률/연결 정리·Undo·Redo·빈 동작 검증.
- `verification/run_static_checks.py` — 설정 프리셋·모바일 토글 등 제거 검사를 r22 슬림·완료 비우기·자연어 수정 검사로 교체.

### 41.3 검증
- `python3 verification/run_logic_tests.py`: **753 / 753 통과**
- `python3 verification/run_static_checks.py`: **440 / 440 통과**, WCAG 대비 **90 / 90**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- 실브라우저 `prototype/tests/r22-selftest.html` (로컬 Headless Chromium 1920×1000): **20 / 20 통과**(총계 포함 21/21), 콘솔 오류 0
  - 완료된 일반 할 일 4개(d1 미정·d2 오늘·c1 프로젝트 하위·p2c 완료 프로젝트 작업)만 archived. 미완료 작업·프로젝트(진행 중/완료)·메모는 유지. Undo 스택 1단계 라벨 `완료 항목 비우기`.
  - 토스트 `완료 항목 4개를 비웠어요. · 되돌리기 (Ctrl+Z)` 클릭 복구, 다시 비운 뒤 Ctrl+Z 복구 모두 통과. 캔버스에서 보관된 하위 노드·연결선 미표시, 프로젝트 노드·미완료 하위 노드 유지.
  - 설정 팝업: 유지 항목 10개 존재, 제거 항목·기술 문구 0건, 팝업 높이 **621px**(1440×900 기준 화면 안에 온전히 표시).
  - 프로젝트 노드 클릭(`pcActiveProject` 설정) 후 자연어 `테스트아무말` → 부모 엣지 0 · `task` · `dueAt/scheduledAt: null`, 캔버스 미정 위젯과 홈 미정 카드 양쪽에 즉시 표시.
- 회귀: `r21-selftest.html` **10 / 10**, `r20-selftest.html` **25 / 25**, `r17-selftest.html` **124 / 124** 통과, 콘솔 오류 0
- 상단바 실측(`verification/r22_browser_measure.json`, 1920×945): 버튼 108×38px, 안쪽 여백 포함 우측 정렬, 구분선 1px, 다크 `bg rgb(36,42,50) / border rgb(45,52,62) / color rgb(201,209,220)`. 1440·1280·1100·1024px 모두 가로 넘침 없음.
- 캡처(`read_file` 확인): `browser/r22-topbar-dark.png`·`r22-topbar-dark-crop.png`(구분선·같은 톤 확인), `r22-topbar-light.png`·`r22-topbar-light-crop.png`, `r22-settings-slim.png`, `r22-home-before-clear.png`, `r22-home-after-clear-toast.png`, `r22-canvas-after-clear.png`, `r22-canvas-nlp-unscheduled.png`, `r22-home-nlp-unscheduled.png`, `r22-home-nlp-unscheduled-card.png`.

### 41.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` (main 푸시 후 라이브 SHA-256 일치 확인)
- 배포 커밋: **`1ab2b88`** (`r22: 상단 [완료 비우기] 버튼 · 설정 팝업 슬림화 · 자연어 알 수 없는 텍스트 홈 미정 누락 수정 · 자산 버전 r17-20261229q`) — `main` 푸시 완료, Pages 빌드 `built`.
- 라이브 버전 `r17-20261229q` 확인. **SHA-256 로컬=라이브 일치 17 / 17**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r22-selftest.html` (해시 목록 `/workspace/downloads/r22-live-sha256.txt`).
- 운영 라이브 실브라우저(`verification/r22_live_report.json`): `tests/r22-selftest.html` **21 / 21 통과**, 콘솔 오류 0 · 버튼 108×38px 라이브 표시 · 설정 슬림 확인 · 프로젝트 선택 후 자연어 `테스트아무말` → 홈 미정·캔버스 미정 동시 표시 `true`. 라이브 캡처 `browser/r22-LIVE-topbar.png`, `r22-LIVE-home-nlp.png`.

## 42. r23 — Ctrl+F / Cmd+F 어디서든 자연어 빠른 입력 모달 (2026-12-29)

### 42.1 요청과 확정 사항
- 사용자 요청: **"컨트롤 F 누르면 자연어 입력 창 바로 떠서 어디서든 적을수있게하자"**.
- 기존에는 `Ctrl+F` 가 통합 검색(`openSearch('')`)에 매핑되어 있었고, `input`/`textarea`/`contenteditable` 안에서는 핸들러가 조기 반환(`if (inField) return`)해 동작하지 않았다.
- 변경: **`Ctrl+F` / `Cmd+F`** 는 브라우저 기본 찾기를 막고(`e.preventDefault()`) **어디서든 즉시 뜨는 중앙 상단 자연어 빠른 입력 모달**을 연다. 기존 검색(`#search-overlay`)은 버튼(`#search-open`)과 `Ctrl+K` 로 그대로 유지. 입력칸 안에서도 `Ctrl+F` 로 모달이 뜨며, 열린 검색 위에서 `Ctrl+F` 를 누르면 검색을 닫고 빠른 입력창을 연다.
- 저장은 상단 `#nlp-form` 과 같은 `handleNlpText → applyParsedInput → store.addItem` 경로. r22 규칙대로 날짜·프로젝트가 없으면 홈 `미정`·캔버스 `미정` 양쪽에, 파싱되면 해당 위치에 즉시 반영.
- `Enter`(또는 추가 버튼) → 즉시 추가 후 모달 닫힘(토스트 + `실행 취소` + 방금 등록 스트립), `Esc` · 바깥 클릭 · `✕` → 닫힘(입력값 비움, 이전 포커스 복원).

### 42.2 수정 파일과 구현
- `prototype/index.html` — 검색 오버레이 앞에 `#quick-input-overlay` > `form#quick-input-form.qi-panel` (`#quick-input`, `.qi-submit`, `[data-qi-close]`, `#quick-input-preview`, `.qi-foot` 안내: Enter/Ctrl+F/Esc) 추가. `#nlp-input` 툴팁에 `Ctrl+F` 안내. 자산 버전 `r17-20261229r`.
- `prototype/src/app.js` — `parseKoreanInput` import, r23 빠른 입력 섹션(`openQuickInput`/`closeQuickInput`/`submitQuickInput`/`renderQuickPreview`/`qiPreviewHtml`/`qiProjectFor`/`qiDateLabel`). 전역 `keydown` 최상단(입력칸 가드보다 먼저)에 `Ctrl+F`/`Cmd+F` → `openQuickInput()`, Escape 캐스케이드 최우선에 `qiOpen` 닫기, 기존 `Ctrl+F → openSearch` 제거. 미리보기는 부수효과 없는 `parseKoreanInput` 으로 종류(할 일/장보기/메모)·프로젝트(`store.addItem` NLP 프로젝트 매칭과 동일 규칙)·날짜(오늘/내일/N일 뒤 · 마감/시작 · M/D)·반복·중요·확인 필요·날짜 미정 배지 표시, HTML 이스케이프.
- `prototype/styles.css` — r23 블록: `.qi-overlay`(fixed, z-index 140, 14vh 중앙 상단, `[hidden]` 숨김) · `.qi-panel`(#1C2128, 640px, radius 16px) · `.qi-input`(#242A32, 포커스 #D4F875 테두리+링) · `.qi-submit`(#D4F875/#151A0C) · 미리보기 `.qi-row`/`.qi-badge` 변형(accent/project/date/important/warn/muted) · `.qi-foot`/`kbd` · 라이트 테마 덮어쓰기(흰 패널·#F8FAFC 입력·#65A30D 포인트, 버튼 잉크 #14260A — 대비 5.18:1) · 640px 이하 보정.
- `prototype/tests/r23-selftest.html`(신규) — A~N 42검사(구조·기존 검색 유지 / 홈 Ctrl+F preventDefault·자동 포커스·중앙 상단 126px·다크 톤 / 미리보기 배지·부수효과 없음·이스케이프 / Enter 추가·Undo 1단계·홈 예정 반영 / 날짜 없는 항목 홈·캔버스 미정 / 프로젝트 배지+확인 후 하위 연결 / Esc·포커스 복원 / 바깥 클릭·✕ / nlp-input·textarea·contenteditable 안 Ctrl+F·Cmd+F / 캔버스 Ctrl+F / Ctrl+K 검색 회귀 / 라이트 테마 / 토스트 실행 취소 / 콘솔 오류 0).
- `docs/LIFE-OS-V3-SPEC.md` — 4.1.1 빠른 입력 모달 절 추가, 4.2 제목을 `Ctrl+K / ⌕` 로 수정.
- `verification/run_static_checks.py` — r23 정적 검사 6개 + r23 대비 쌍 16개 추가.

### 42.3 검증 (로컬 Headless Chromium 1440×900 실브라우저 + 수치·캡처)
- `python3 verification/run_logic_tests.py`: **753 / 753 통과**
- `python3 verification/run_static_checks.py`: **462 / 462 통과**, WCAG 대비 **106 / 106**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- `prototype/tests/r23-selftest.html`: **42 / 42 통과**(총계 포함), 콘솔 오류 0
  - 홈 Ctrl+F → `preventDefault` true, `#quick-input-overlay` 표시, `activeElement=quick-input`, 패널 640×111 @ top 126px(14vh) 가로 중앙, 검색 오버레이 숨김.
  - 다크 실측 `panel rgb(28,33,40)` · `input rgb(36,42,50)` · `submit rgb(212,248,117)` · 포커스 테두리 `rgb(212,248,117)` · z-index 140 > 검색 120.
  - "금요일까지 디자인 수정" 미리보기 → `디자인 수정` · `할 일` · `업무` · `3일 뒤 마감 · 1/1`(오늘 2026-12-29 기준 dueAt 2027-01-01). "우유 떨어짐" → `우유 사기`·`장보기`. "프로젝트 감마 새 작업" → `프로젝트 · 프로젝트 감마` + `비슷한 항목 있음 · 확인 후 추가` + `날짜 미정`. "메모: 아이디어 스케치" → `메모`. `<b>굵게</b>` 는 글자 그대로만 표시.
  - Enter 제출 → 모달 닫힘·입력값 초기화, 항목 `디자인 수정`(task · dueAt 2027-01-01 · source nlp · category work), Undo 라벨 `자연어 입력`, `#nlp-result` "방금 등록", 토스트 `‘디자인 수정’ · 2027-01-01 마감` + `실행 취소`, 홈 `예정` 카드 표시 · `미정` 카드 미표시.
  - 날짜 없는 `빠른입력 미정테스트` → task(dueAt/scheduledAt null), 홈 `미정` 카드 + 캔버스 `미정` 위젯 동시 표시, 캔버스 노드 레코드 생성.
  - `프로젝트 감마 새 작업` → 확인 모달("이미 비슷한 항목이 있어요") 위에 뜸 → 확인 시 `parent_child` 연결 + 캔버스 노드 표시.
  - Esc → 닫힘·입력값 비움·미추가·이전 포커스(`#nlp-input`) 복원. 바깥 클릭 닫힘·패널 내부 클릭 유지·✕ 닫힘. `#nlp-input`·`textarea`·`contenteditable` 안 Ctrl+F 및 `Cmd+F`(metaKey) 모두 열림. 캔버스 Ctrl+F 열림·추가 즉시 캔버스 `미정` 위젯 반영. `Ctrl+K` 검색 열기/닫기 유지. 라이트 테마 `panel rgb(255,255,255)` · `input rgb(248,250,252)` · `submit rgb(101,163,13)` · 보조 글씨 대비 4.5:1 이상.
- 실키보드 실측(`verification/r23_browser_measure.json`, Playwright `keyboard.press('Control+f')`): 홈 열림·포커스 `quick-input`, Enter 추가 후 `예정` 카드 `디자인 수정` · `미정` 0건, 라이트 테마 미리보기, Esc 닫힘, 캔버스 Ctrl+F → `canvas-mode qi-open` → 추가 후 캔버스 `미정 1 빠른입력 미정테스트`, `#nlp-input` 입력 중 Ctrl+F, 바깥 클릭 닫힘 후 포커스 `nlp-input` 복원, 추가 버튼 클릭 추가, Ctrl+K 검색 열림, 콘솔 오류 0.
- 회귀: `r22-selftest.html` **21 / 21**, `r21-selftest.html` **10 / 10**, `r20-selftest.html` **25 / 25**, `r17-selftest.html` **124 / 124** 통과, 콘솔 오류 0(`verification/r*_browser_report_r23.json`).
- 캡처(`read_file` 확인): `browser/r23-home-dark-modal.png`·`r23-home-dark-modal-crop.png`, `r23-home-light-modal.png`·`r23-home-light-modal-crop.png`, `r23-home-dark-after-add.png`, `r23-canvas-dark-modal.png`, `r23-canvas-after-add.png`.
- 대비 실측(신규 색): 다크 제목 14.55:1 · 입력 13.00 · 플레이스홀더 5.79 · 배지 10.51 · 포인트 #D4F875 13.47 · 날짜 9.20 · 확인필요 10.05 · 버튼 잉크 14.75 · footer 6.71 / 라이트 제목 17.85 · 프로젝트 배지 6.52 · 날짜 배지 6.16 · 확인필요 4.51 · 버튼 잉크 #14260A on #65A30D 5.18 · footer 4.55.

### 42.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — main 푸시 후 Pages 빌드 `built`.
- 배포 커밋: **`05ca04e`** (`r23: Ctrl+F/Cmd+F 어디서든 자연어 빠른 입력 모달 · 날짜/프로젝트 미리보기 배지 · 자산 버전 r17-20261229r`) — `main` 푸시 완료.
- 라이브 버전 `r17-20261229r` 확인. **SHA-256 로컬=라이브 일치 17 / 17**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r23-selftest.html` (해시 목록 `/workspace/downloads/r23-live-sha256.txt`).
- 운영 라이브 실브라우저(`verification/r23_live_report.json`): `tests/r23-selftest.html` **42 / 42 통과**, 콘솔 오류 0 · 실키보드 `Control+f` → 모달 표시(640×111 @ 400,126) · 포커스 `quick-input` · 검색 숨김 · 미리보기 `디자인 수정 | 할 일 | 업무 | 3일 뒤 마감 · 1/1` → Enter → `예정 1 01 금 디자인 수정` · 라이트 패널 `rgb(255,255,255)`·버튼 `rgb(101,163,13)`·잉크 `rgb(20,38,10)` · 캔버스 Ctrl+F `빠른입력 미정테스트` → 캔버스 `미정 1 빠른입력 미정테스트` · Ctrl+K 검색 열림 유지 · 콘솔 오류 0. 라이브 캡처 `browser/r23-LIVE-home-dark-modal.png`, `r23-LIVE-home-dark-after-add.png`, `r23-LIVE-home-light-modal.png`, `r23-LIVE-canvas-after-add.png`.

## 43. r24 — 초기화 3종 개편 · 레이아웃 초기화 데이터 보존 · 내비 다크/라이트 토글 · 확인 필요 배너 1안/2안 (2026-12-29)

### 43.1 요청과 확정 사항
- 사용자 제보: 설정 → `캔버스 레이아웃 초기화` 확인 모달(`레이아웃을 초기화할까요? … 작업 22개의 데이터 … 그대로 유지`) 실행 후 **프로젝트·할 일이 사라져 보임**. 요청: *"프로젝트 빼고 할일만 삭제하는 항목도 넣기로 했잖아"*.
- 사용자 확정(seq 7616): 설정 ⚙ `초기화` 섹션은 **딱 3버튼** — **`할 일 초기화`** (일반 할 일 `type==='task' && category!=='project'`만 삭제, 프로젝트·메모·포스트잇·위젯 배치 유지) / **`데이터 초기화`** (모든 데이터 삭제, 홈·캔버스 위젯 배치 유지) / **`전체 초기화`** (데이터 + 홈·캔버스 위젯 배치·줌까지 초기 상태). 셋 다 확인 모달 + **Undo(Ctrl+Z) 1단계 복구**.
- 사용자 요청(seq 7627): *"목록에 다크랑 라이트 버전 밖에 네비게이션에 빼 바로 바로 변경할 수 있게"* → 설정 팝업의 `화면 테마` 블록 제거, **홈·캔버스 좌측 내비 하단에 다크↔라이트 원클릭 전환 버튼** 추가(64px 레일에서는 아이콘+툴팁).
- 사용자 확정(seq 7681·7684): 알림 배너/알림창 — **기본(접힘)=1안 컴팩트 1줄 액션 바**, **누르거나 알림창에서 열면 2안 좌우 2단 분할 카드**.

### 43.2 원인과 구현
- **레이아웃 초기화 데이터 소실 원인·보완**: `resetWorkspaceLayout`/`resetHomeLayout` 자체는 `items`/`edges`를 건드리지 않으나, 이전 `캔버스 레이아웃 초기화` 흐름은 `pcView='canvas'`로 전환하며 **캔버스 영역·노드·그룹의 접기(`canvas.areas.collapsed`·`node.collapsed`·`group.collapsed`)와 숨겨진 목록(`canvasListOpen=false`)은 초기화하지 않고 뷰만 원점으로 되돌려** 프로젝트·할 일이 화면에서 사라진 것처럼 보일 수 있었다. `resetWorkspaceLayout`이 접기 상태까지 초기화하도록 보강했고, 설정의 배치 초기화 버튼과 레거시 `#today-layout-reset` 핸들러를 제거해 **배치만 지우는 경로가 데이터에 닿지 않음**을 회귀 테스트로 고정. `resetHomeLayout`도 홈 배치만 만진다.
- `prototype/src/store.js` — `resetTasksOnly`(대상 삭제·연결/노드 정리·노드에 붙은 포스트잇은 `detachStickiesFromNodeInState`로 떼어 보존·`recomputeAncestorsFrom`로 프로젝트 진행률 0% 재계산) · `resetDataKeepLayout`(데이터/스틱키/질문/노드/그룹/영역 초기화, `canvas.workspace`·`canvas.view`·`settings.homeWorkspace` 유지) · `resetAll`(데이터 + `defaultWorkspaceState()` + `defaultHomeWorkspace()` + view 초기화) — 모두 `commit` 1단계 Undo. `currentStateSnapshot`/`applySnapshot`에 `rawCaptures` 포함. `resetWorkspaceLayout` 접기 초기화 보강.
- `prototype/index.html` — 설정 팝업 `화면 테마` 블록 제거, 초기화 3버튼(`#btn-reset-tasks`·`#btn-reset-data`·`#btn-reset-all`)과 한 줄 안내 문구. `#home-nav .tv-nav-foot`·`#canvas-nav .tv-nav-foot`에 `[data-theme-toggle]`(해/달 SVG + 라벨) 추가. 자산 버전 `r17-20261229s`.
- `prototype/src/app.js` — r24 초기화 3버튼 핸들러(요약 개수 안내 모달, 실행 후 `renderAll`+`canvas.render`, `실행 취소 (Ctrl+Z)` 토스트) · 레거시 `#today-layout-reset`·`#btn-workspace-reset`·`#btn-clear-canvas` 핸들러 제거 · `applyUiThemeButtons`가 `[data-theme-toggle]`의 다음 모드 라벨·툴팁·아이콘을 갱신, 클릭 위임 → `setThemeFromUi`. `notifCardHtml`을 2안 좌우 2단(`.notif-split`)으로 재구성(기존 `data-nq-act`·`.notif-questions`·`.notif-snooze` 훅 유지).
- `prototype/src/home.js` — `renderAlert` 기본(접힘)=1안 `.hm-alert-compact`(태그·제목·요약 + `[오늘로 확정]`·`[내일로 마감 미루기]`·`나중에`·`1/N`·`⌄`), 펼침=2안 `.hm-alert-split`(좌: `● D-DAY · 필수 확인` 배지·전체 제목·질문·힌트 / 우: 주요 액션 세로 스택 + `직접 입력 · 나중에 · < 1/N > · ⌃`). 배너 빈 영역 클릭도 펼침.
- `prototype/styles.css` — r24 블록: 내비 테마 토글 아이콘 전환·라이트 색, 1안 컴팩트(48~54px·좌측 3px 포인트 바·빠른 액션 버튼), 2안 분할 카드(가운데 1px 구분선·45px 주요 버튼), 알림창 600px·`.notif-split` 2단, 라이트 테마 대체 색. 760px 이하에서 상하 2단.
- `prototype/tests/r24-selftest.html`(신규) — A~H 23검사. `r10-scenarios.html`(16)·`r12-selftest.html`(I3/I4)·`r17-selftest.html`(L1/L15/L16 테마)·`r22-selftest.html`(H1) 새 버튼/내비 기준으로 갱신. `verification/run_static_checks.py` r24 검사 8개 추가·버전 `s`.

### 43.3 검증 (로컬 Headless Chromium 1440×900 실브라우저)
- `python3 verification/run_logic_tests.py`: **753 / 753 통과**
- `python3 verification/run_static_checks.py`: **471 / 471 통과**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- `prototype/tests/r24-selftest.html`: **23 / 23 통과**, 콘솔 오류 0 (`verification/r24_browser_report.json`)
  - A1 설정 초기화 = `btn-reset-tasks,btn-reset-data,btn-reset-all` 3버튼만, 테마 블록·이전 버튼 없음 / A2 홈·캔버스 내비 `[data-theme-toggle]` + 해/달 아이콘.
  - B1~B3 `resetWorkspaceLayout`·`resetHomeLayout` 전후 items 8(프로젝트 2·할 일 4·메모 1·일정 1)·edges 2·nodes 6·stickies 3 ID 100% 동일, 위젯 위치/접기/줌만 초기화.
  - C1~C4 할 일 초기화 모달 → 일반 할 일 4개만 삭제(프로젝트 2·메모 1·일정 1·포스트잇 3 유지, edges 2→0, nodes 6→2, 프로젝트 0%·붙은 포스트잇 분리 보존) → 실제 `Ctrl+Z`로 4개·연결·노드 복구.
  - D1~D3 데이터 초기화 → items 8→0·edges/nodes/stickies 0, `canvas.workspace`·`homeWorkspace`·view 그대로 → `Ctrl+Z` 복구.
  - E1~E2 전체 초기화 → 데이터 0 + `homeWorkspace` 기본(col 0·span 3)·`canvas.workspace` 기본(x 72)·zoom 1, 글자 크기 1.15 유지 → `Ctrl+Z`로 배치·zoom 1.25 복구.
  - F1~F2 홈 내비 클릭 → 라이트(`theme=light`, `html[data-theme=light]`, 배경 rgb(238,242,246), 라벨 `다크 모드`, 달 아이콘·해 숨김) → 재클릭 다크 / 캔버스 64px 레일 버튼 44×44·라벨 숨김·아이콘만, 클릭 라이트 전환.
  - G1~G5 접힘=1안(높이 54px·3px 바·`오늘로 확정`·`내일로 마감 미루기`·나중에·1/1·⌄·말줄임) / 펼침=2안(grid `425px 425px`·1px 구분선·`● D-DAY · 필수 확인`·전체 질문·버튼 3개·`직접 입력,나중에`·⌃) / 아래 위젯 4개 최소 간격 **16px**·겹침 0 / 라이트 2안(흰 카드·제목 rgb(15,23,42)·버튼 rgb(101,163,13)/rgb(20,38,10)) / 알림창 `.notif-split`(grid `281px 281px`·1px 구분선·`오늘로 확정`·`내일로 마감 미루기`·`이번 주말`·`나중에`).
- 회귀: `r17-selftest` **124 / 124**, `r22-selftest` **21 / 21**, `r23-selftest` **42 / 42**, `r21` **10 / 10**, `r20` **25 / 25** 통과, 콘솔 오류 0 (`verification/*_browser_report_r24.json`). `r12`·`r15`·`r16` 셀프테스트는 r12/r15/r16 이후 개편으로 이미 존재하던 오래된 셀렉터 불일치(예: r16 `[data-hm-act="lock"]` 메뉴 이동, r15 7위젯 기대)로 실패하며 이번 변경과 무관.
- 캡처(`read_file` 확인, `downloads/r24-preview/`): `01-home-alert-compact-dark`·`02-home-alert-split-dark`·`03-home-alert-split-light`·`04-home-alert-compact-light`·`05-notif-popup-light`·`06-notif-popup-dark`·`07-settings-reset-3buttons`·`08-confirm-reset-tasks`·`09-after-reset-tasks`·`10-canvas-rail-dark`·`11-canvas-rail-light`·`12-confirm-reset-data`.

### 43.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — main 푸시 후 Pages 빌드 `built`.
- 배포 커밋: **`d2fa1c3`** (`r24: 설정 초기화 3종(할 일/데이터/전체) · 레이아웃 초기화 데이터 보존·접기 초기화 · 좌측 내비 다크↔라이트 토글 · 확인 필요 배너 1안/2안·알림창 2단 카드 · 자산 버전 r17-20261229s`) — `main` 푸시 완료.
- 라이브 버전 `r17-20261229s` 확인. **SHA-256 로컬=라이브 일치 17 / 17**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r24-selftest.html` (기록 `/workspace/downloads/r24-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r24_live_report.json`): `tests/r24-selftest.html` **23 / 23 통과**, 콘솔 오류 0 · 1안 접힘 `h 54px` `오늘로 확정`·`내일로 마감 미루기`·`1 / 1` · 클릭 후 2안 `grid 425px 425px` `● D-DAY · 필수 확인`·`프로토타입 버그 수정`·전체 질문·버튼 3개·`직접 입력,나중에`·아래 위젯 최소 간격 **16px**·겹침 0 · 라이트 2안 `rgb(255,255,255)`/`rgb(15,23,42)`/`rgb(101,163,13)`/`rgb(20,38,10)` · 알림창 라이트 `.notif-split` `282px 282px` `● D-DAY · 필수 확인` · 설정 초기화 3버튼 + 테마 블록 없음 · 할 일 초기화 실행 `projects 2·tasks 0·notes 1·stickies 2·edges 0·items 3` → `Ctrl+Z` 복구 `projects 2·tasks 5·notes 1·stickies 2·edges 3·items 8` · 홈 내비 토글 `theme=light`·`html[data-theme=light]`·라벨 `다크 모드`·달 표시 · 캔버스 레일 44×44·라벨 숨김·클릭 라이트 전환 · 콘솔 오류 0. 라이브 캡처 `browser/r24-LIVE-home-alert-compact-dark.png`, `r24-LIVE-home-alert-split-dark.png`, `r24-LIVE-home-alert-split-light.png`, `r24-LIVE-home-alert-compact-light.png`, `r24-LIVE-notif-popup-light.png`, `r24-LIVE-notif-popup-dark.png`, `r24-LIVE-settings-3buttons.png`, `r24-LIVE-confirm-reset-tasks.png`, `r24-LIVE-after-reset-tasks.png`, `r24-LIVE-home-light-toggle.png`, `r24-LIVE-canvas-rail-dark.png`, `r24-LIVE-canvas-rail-light.png`.

## 44. r25 — 완료 비우기 확장(완료 프로젝트·빈 메모/빈 포스트잇) · 좌측 내비 메모 카드 헤더 2행 수정 (2026-12-29)

### 44.1 요청과 원인
- **완료 비우기 제보(#7752, `IMG_2464`→`IMG_2465`)**: *"완료비우기하니까 완료된프로젝트와 빈메모는 안사라지?"*
  - `store.archiveCompletedTasks()` 가 일반 완료 할 일(`type==='task' && category!=='project'`)만 `archived` 처리해, 체크(완료)된 프로젝트(`Ewrr`, 100% 완료 1/1)는 하위 완료 항목만 사라진 뒤 `0% 완료 0/0` 미완료처럼 남았고, 내용 없는 메모·포스트잇도 목록·캔버스에 그대로 남았다.
- **좌측 내비 메모 카드 제보(#7764, `IMG_2466`)**: *"그리고 네비게이션 포스트잇 왜이렇게 나와"*
  - 홈 좌측 내비 `#hn-notes`(약 200~232px)에서 펼친 메모 카드 헤더가 한 줄 flex 로 압축돼 제목(`제목 없는 메모`)이 글자당 1줄씩 세로로 찌그러지고(실측 폭 15px·높이 126px), `.memo-card-title` 스타일 자체가 없었으며, `캔버스 배치됨 · 위치 보기 →` 줄이 카드 오른쪽 밖으로 넘쳤다(카드 scrollWidth 187 > clientWidth 179).

### 44.2 수정 파일과 구현
- `prototype/src/store.js`
  - 빈 메모·빈 포스트잇 판별 `isEmptyNoteItem(item)` · `isEmptySticky(st, stateObj)` · `hasMeaningfulNoteText(raw)` 추가: 제목이 비었거나 플레이스홀더(`제목 없음`·`제목 없는 메모`·`메모`·`새 메모`·`빈 메모`·`체크리스트`·`내용 없음`)이고 본문에도 실제 내용이 없을 때만 빈 메모로 판별(본문의 입력 안내문 `여기에 바로 적어보세요`·빈 체크리스트 줄 `- [ ] `만 있으면 실제 내용 없음). 실제 내용이 있는 메모·포스트잇은 유지.
  - `archiveCompletedTasks()` 확장 — 커밋 1회(=Undo 1스냅샷)로 ① 체크된 일반 할 일 ② 완료 프로젝트(`category==='project' && status==='done'`, 진행 중 프로젝트는 유지) → `archived`(+`archivedAt`), ③ 빈 메모 → 항목·캔버스 포스트잇 배치 함께 제거, ④ 빈 레거시 포스트잇 → 제거. 보관되는 상위(완료 프로젝트 포함) 아래 남은 미완료 하위는 `parent_child` 연결만 끊어 고립 방지, 삭제된 빈 메모를 가리키는 엣지·노드·질문 연결 정리. `count` 는 정리된 단위(보관 작업·프로젝트 + 제거된 빈 메모·빈 포스트잇) 합계.
  - `recomputeAncestorsFrom()` 이 `archived`/`cancelled` 상위의 상태를 되돌리지 않도록 가드 — 보관한 완료 프로젝트(`autoDone`)가 진행률 재계산으로 `todo` 로 살아나는 것을 방지(상위 조상 재계산은 계속 진행).
- `prototype/index.html` — `#btn-clear-done` 툴팁·aria-label 을 `체크된 할 일·완료 프로젝트·빈 메모를 한 번에 비웁니다 · 진행 중 프로젝트·작성된 메모는 유지` 로 갱신. 자산 버전 `r17-20261229t`.
- `prototype/src/app.js` — 완료 비우기 핸들러 주석 갱신(동작·토스트 `완료 항목 N개를 비웠어요.` + `되돌리기 (Ctrl+Z)` 유지). `src/*.js` 자산 버전 `r17-20261229t`.
- `prototype/styles.css` — r25 블록: `.memo-card-title` 신규(한 줄 `nowrap`·`text-overflow: ellipsis`·`min-width: 0`·`flex: 1 1 auto`, 다크 #F1F3F5 / 라이트 #0F172A), `.memo-postit { box-sizing: border-box; max-width: 100%; overflow: hidden; }`, `.memo-placed-row { flex-wrap: wrap; max-width: 100%; box-sizing: border-box; }`, `#hn-notes .memo-postit-top { flex-wrap: wrap; row-gap: 4px; }`, `#hn-notes .memo-ics { flex: 0 0 100%; width: 100%; justify-content: flex-end; gap: 2px; }` — 1행(드래그 핸들 + 제목), 2행(액션 아이콘 5개) 구조. `#hn-notes .memo-placed-row { padding-left: 2px; }` 로 좁은 폭에서 배지·`위치 보기 →` 가 카드 안에서 줄바꿈되게 정리.
- `prototype/tests/r25-selftest.html`(신규) — A~I 23검사(총계 24): 제뉴님 화면과 같은 조건(완료 프로젝트 `Ewrr` 1/1 + 진행 중 `PPLAN` + 완료/미완료 할 일 + 빈 메모 3종(`제목 없는 메모`·`빈 메모`·`여기에 바로 적어보세요`) + 내용 있는 메모 2종 + 빈/내용 있는 포스트잇)에서 완료 비우기 → Ewrr·Ewrr 하위·완료 할 일 archived, 빈 메모·빈 포스트잇 제거, PPLAN·미완료 할 일·내용 있는 메모 유지 / Undo 1단계 라벨 `완료 항목 비우기` / 토스트 `완료 항목 7개를 비웠어요.` / 홈·캔버스 반영 / `Ctrl+Z`·토스트 되돌리기로 전부 복구 / `#hn-notes` 메모 카드 232px·200px 실측(제목 한 줄 높이 24px·폭 143/111px, 아이콘 5개 2행, 배지 줄 카드 안 줄바꿈, scrollWidth=clientWidth) / 라이트 테마 / 캔버스 메모 패널 300px 회귀 / 콘솔 오류 0.
- `prototype/tests/r22-selftest.html` — 바뀐 사양(완료 프로젝트도 archived·새 툴팁·토스트 개수)에 맞게 갱신.
- `verification/logic_tests.js` — 시나리오 39 갱신 + 시나리오 40(r25) 신규 12검사(완료 프로젝트·빈 메모·빈 포스트잇 동시 정리·단일 Undo 복구·미완료 하위 연결 해제·프로젝트 archived 유지·내용 있는 메모만 있을 때 무변경).
- `verification/run_static_checks.py` — 새 툴팁·자산 버전 `r17-20261229t` 일관성·r25 store/CSS/셀프테스트 검사 4개 갱신·추가.

### 44.3 검증 (로컬 Headless Chromium 1920×1000 · 화면 실측 1440×900)
- `python3 verification/run_logic_tests.py`: **766 / 766 통과**
- `python3 verification/run_static_checks.py`: **475 / 475 통과**, WCAG 대비 **106 / 106**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- 실브라우저 `prototype/tests/r25-selftest.html`: **24 / 24 통과**(23검사+총계), 콘솔 오류 0 (`verification/r25_browser_report.json`)
  - 완료 비우기 전: Ewrr done(1/1)·PPLAN todo·완료/미완료 할 일·빈 메모 3종·내용 메모 2종·빈/내용 포스트잇.
  - 클릭 후: Ewrr·Ewrr 하위·완료 할 일 archived, 빈 메모 3개(항목+포스트잇 배치)와 빈 포스트잇 제거, PPLAN·하위·미완료 할 일 todo 유지, 내용 있는 메모·포스트잇 유지. Undo +1(`완료 항목 비우기`), 토스트 `완료 항목 7개를 비웠어요.`+`되돌리기 (Ctrl+Z)`. 홈 진행 중 프로젝트에 Ewrr 없음·PPLAN 유지, 캔버스 Ewrr 노드 숨김·PPLAN 표시.
  - 두 번째 클릭은 `비울 완료 항목이 없어요.`+히스토리 무변경, `Ctrl+Z` 1회로 Ewrr(done)·하위·완료 할 일·빈 메모 3개·빈 포스트잇 전부 복구, 다시 비운 뒤 토스트 되돌리기 클릭도 복구.
  - `#hn-notes` 실측(다크): **232px** 카드 181×168 · 제목 143×24px(`white-space: nowrap`, `ellipsis`, `제목 없는 메모`) · 아이콘 5개 `ics.top 402 ≥ title.bottom 398`·우측 209 ≤ 카드 219 · 배지 줄 right 209 ≤ 219·자식 right 146/106 · scrollWidth 179 = clientWidth 179. **200px** 카드 149px · 제목 111×24px · 아이콘 우측 177 ≤ 187 · scrollWidth 147 = clientWidth 147.
  - 라이트 테마 제목 `rgb(15, 23, 42)`·높이 24px, 캔버스 메모 패널(300px) 제목 109×24px·scrollWidth 273 = clientWidth 273.
- 회귀: `r17` **124/124**, `r20` **25/25**, `r21` **10/10**, `r22` **21/21**, `r23` **42/42**, `r24` **23/23** 통과, 콘솔 오류 0 (`verification/*_browser_report_r25.json`).
- 캡처(`read_file` 확인): `browser/r25-repro-nav-notes-before-crop.png`(수정 전 세로 찌그러짐·배지 넘침), `browser/r25-nav-notes-dark-232.png`/`-crop.png`, `browser/r25-nav-notes-dark-200-crop.png`, `browser/r25-nav-notes-light-232-crop.png`, `browser/r25-home-after-clear.png`, `browser/r25-home-after-clear-nav-crop.png`, `browser/r25-canvas-after-clear.png`.

### 44.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — main 푸시 후 Pages 빌드 `built`.
- 배포 커밋: **`f98438b`** (`r25: 완료 비우기 확장(완료 프로젝트·빈 메모·빈 포스트잇) · 좌측 내비 메모 카드 2행 헤더 수정 · 자산 버전 r17-20261229t`) — `main` 푸시 완료.
- 라이브 버전 `r17-20261229t` 확인. **SHA-256 로컬=라이브 일치 18 / 18**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r25-selftest.html`·`tests/r22-selftest.html` (기록 `/workspace/downloads/r25-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r25_live_report.json`): `tests/r25-selftest.html` **24 / 24 통과**, 콘솔 오류 0 · 툴팁 `체크된 할 일·완료 프로젝트·빈 메모를 한 번에 비웁니다 · 진행 중 프로젝트·작성된 메모는 유지` · `#hn-notes` 제목 `제목 없는 메모` 143×24px(232px)/111×24px(200px)、아이콘 5개 2행、배지 줄 `flex-wrap: wrap`·카드 안(232px 한 줄·200px 두 줄)、`scrollWidth=clientWidth`(179/179·147/147)、`overflow: hidden`·`box-sizing: border-box` · 완료 비우기 클릭 → `Ewrr`·하위·완료 할 일 `archived`, `PPLAN`·미완료 할 일 `todo`, 빈 메모 2개 제거(`gone`)·빈 메모 포스트잇 제거, 토스트 `완료 항목 5개를 비웠어요.`+`되돌리기 (Ctrl+Z)`, 진행 중 프로젝트 위젯 `PPLAN 0% 0/1`만 표시 · `Ctrl+Z` 1회로 `Ewrr` done·빈 메모·포스트잇 복구 · 콘솔 오류 0.
- 라이브 캡처(`read_file` 확인): `browser/r25-LIVE-nav-notes-dark-232-crop.png`, `browser/r25-LIVE-nav-notes-dark-200-crop.png`, `browser/r25-LIVE-home-after-clear.png`, `browser/r25-LIVE-home-after-clear-nav-crop.png`.

## 45. r26 — 홈 '미정' 위젯 하단 '캔버스에서 정리 →' 교체 · 긴 목록 스크롤(버튼 카드 하단 고정) (2026-12-29)

### 45.1 요청 (`#7821`)
- 홈 `미정` 위젯 하단의 `+ 빠른 추가` 버튼만 `캔버스에서 정리 →` 버튼으로 교체.
  - 클릭 시 노드 캔버스로 이동하고 미정 작업을 찾기 쉽게 보여준다(포커스·일시 하이라이트만).
  - **버튼 클릭만으로 작업(items·edges·nodes·stickies)을 이동·복제·수정하거나 프로젝트에 연결하지 않는다** — 기존 데이터와 사용자가 저장한 위젯 배치(`settings.homeWorkspace`, `canvas.workspace`)도 그대로 유지.
  - 상단 자연어 입력창, `Ctrl+F` 빠른 입력 모달, 미정 카드 헤더 `+` 버튼, 다른 위젯의 기능은 유지.
  - 미정 목록이 길어져도 버튼을 사용할 수 있게 배치(목록만 스크롤, 버튼은 카드 하단 고정).
- PC(1440×900)와 iPad(1024×768)에서 동작 확인 후 `main` 푸시·운영 배포까지.

### 45.2 수정 파일과 구현
- `prototype/src/home.js`
  - 홈 `미정` 위젯 본문: 목록·빈 안내를 `.hm-unsched-scroll` 로 감싸고, 하단 버튼을 `.hm-quick-add`(`＋ 빠른 추가`) → `.hm-unsched-goto`(`data-hm-act="canvas-organize"`, 문구 **`캔버스에서 정리 →`**)로 교체. 헤더 `+`(`data-hm-act="quick-add"`) 와 `quickFormHtml('unscheduled')`·다른 위젯은 그대로.
  - `handleAct` 에 `canvas-organize` 분기 추가 → `ui.organizeUnscheduledOnCanvas()` 호출(없으면 `setPcView('canvas')`).
- `prototype/src/app.js`
  - `organizeUnscheduledOnCanvas()` 신규: `pcView` 를 `canvas` 로 전환(이미 캔버스면 `applyLayout()`) 후 다음 프레임에 `canvas.render()` → `canvas.focusUnscheduledWidget()`. 저장 데이터는 건드리지 않음(설정 `pcView` 외 변경 없음, Undo 기록 추가 없음). `createHome` ui props 에 연결.
- `prototype/src/canvas.js`
  - `focusUnscheduledWidget()` 신규 (+ api export):
    - 접힌 미정 위젯(또는 접힌 도킹 영역)은 `wsPeekKey` 로 이번 렌더에서만 일시 펼침(8초 뒤 자동 원복, 저장된 `collapsed`/`dock.collapsed` 는 그대로). `renderWidgets` 시그니처에 `wsPeekKey` 포함.
    - 배율 연동 위젯이 화면 밖이면 카메라를 위젯 쪽으로 팬(`store.setView`, `canvas.view` 만 변경).
    - 화면 고정 위젯이 화면 밖으로 나가 있으면 일시 `transform` 으로 화면 안에 당겨 보여줌(저장 안 함, 3초 후 원복).
    - 위젯에 `ws-focus-glow`, 미정 작업 행 전체에 `ws-row-glow`(약 3초) + `.ws-unsched-scroll` scrollTop 0. 선택(빠른 편집 바)은 띄우지 않아 목록을 가리지 않음.
  - 캔버스 `미정` 위젯 본문도 목록을 `.ws-unsched-scroll` 로 감쌈(하단 `＋ 빠른 추가` 버튼은 그대로, `.ws-quick-add` 유지).
- `prototype/styles.css` — 끝에 r26 블록 추가:
  - 홈: `.hm-w-unscheduled .hm-w-body { overflow: hidden }` + `.hm-unsched-scroll { overflow-y: auto; max-height: 220px }`(자동 높이) · `.hm-unsched-goto { flex: 0 0 auto; min-height: 36px; 라임 아웃라인 버튼 }` · 라이트 테마 색(`#3F6212`/`#65A30D`).
  - 캔버스: `.ws-widget.ws-w-unscheduled .ws-unsched-scroll { overflow-y: auto; max-height: 228px }` · `.ws-quick-add { flex: 0 0 auto }`.
  - 자산 버전 `r17-20261229t` → **`r17-20261229u`** (`index.html` + `src/*.js`).
- `prototype/tests/r26-selftest.html`(신규) — PC 1440×900 + iPad 1024×768 iframe 2개로 A~F 15검사 × 2 + 총계 = 31검사: 버튼 교체/헤더 `+`/자연어 입력 유지, 미정 14개에서 목록 스크롤·버튼 hit-test, 홈 목록 스크롤 중 버튼 고정, 클릭 → 캔버스 이동·미정 위젯 화면 안·14행 하이라이트·목록 맨 위, 클릭 전후 데이터(items·edges·nodes·stickies·homeWorkspace·canvas.workspace) 완전 불변·Undo 무변화, 캔버스 `＋ 빠른 추가` 유지, 스크롤 되돌림 후 재클릭 시 맨 위, 헤더 `+`/상단 자연어 입력, 접힘 일시 펼침·저장 상태 유지, 라이트 테마.
- `prototype/tests/r15-selftest.html` — 홈 미정 하단 셀렉터를 `.hm-unsched-goto`(문구 `캔버스에서 정리`) 기준으로 갱신.
- `verification/run_static_checks.py` — 자산 버전 `r17-20261229u` 검사 + r26 정적 검사 4개 추가.

### 45.3 검증 (로컬 Headless Chromium · PC 1440×900 · iPad 1024×768)
- `python3 verification/run_logic_tests.py`: **766 / 766 통과**
- `python3 verification/run_static_checks.py`: **479 / 479 통과**, WCAG 대비 **106 / 106**
- `python3 verification/run_dom_smoke.py`: **54 / 54 통과**
- 실브라우저 `prototype/tests/r26-selftest.html`: **31 / 31 통과**(PC 15 + iPad 15 + 총계), 콘솔 오류 0 (`verification/r26_browser_report.json`)
  - PC 1440×900: 홈 미정 14개 → 목록 스크롤 `clientH 220 / scrollH 530 (max-height 220px)` · 버튼 245×36 `top 545 bottom 581 ≤ widgetBottom 595` · hit-test `hm-unsched-goto` · 목록 스크롤해도 버튼 bottom 581 고정. 클릭 → `pcView=canvas`·`canvas-mode` · 캔버스 미정 위젯 `L796 T548 R1136 B891 (340×343)` 화면 안 · 14행 `ws-row-glow` · `ws-focus-glow` · 빠른 편집 바 숨김 · 목록 스크롤 `228/573` · 데이터 완전 불변·히스토리 `21→21`. 접힘 상태에서도 일시 펼침(행 16·저장 `collapsed=true` 유지·데이터 불변). 라이트 테마 버튼 `rgb(63, 98, 18)` / `rgb(101, 163, 13)`.
  - iPad 1024×768: 홈 미정 14개 → 목록 `220 / 567` · 버튼 166×36 `top 527 bottom 563 ≤ widgetBottom 575` · hit-test OK. 클릭 → 캔버스 미정 위젯 `L84 T420 R424 B763` 화면 안 · 14행 하이라이트 · 데이터 불변·히스토리 `22→22`. 라이트 테마 동일.
  - 헤더 `+` 클릭 → 인라인 입력 → 미정 작업 생성·홈 반영 OK, 상단 자연어 입력 `자연어로 추가한 미정 항목` → 홈 미정 반영 OK (PC·iPad 모두).
- 회귀: `r17` **124/124**, `r20` **25/25**, `r21` **10/10**, `r22` **21/21**, `r23` **42/42**, `r24` **23/23**, `r25` **24/24** 통과, 콘솔 오류 0 (`verification/*_browser_report_r26.json`).
- 캡처(`read_file` 확인): `browser/r26-pc-home-14items.png`, `browser/r26-pc-home-unsched-card.png`, `browser/r26-pc-canvas-after-click.png`, `browser/r26-pc-canvas-unsched-scrolled.png`, `browser/r26-pc-home-light.png`, `browser/r26-ipad-home-14items.png`, `browser/r26-ipad-home-unsched-card.png`, `browser/r26-ipad-canvas-after-click.png`, `browser/r26-ipad-canvas-unsched-scrolled.png`, `browser/r26-ipad-home-light.png`.

### 45.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — `main` 푸시 후 Pages 빌드 `built`.
- 배포 커밋: **`59a5383`** (`r26: 홈 미정 위젯 하단 '캔버스에서 정리 →' 교체 · 긴 목록 스크롤(버튼 하단 고정) · 캔버스 미정 위젯 포커스 · 자산 버전 r17-20261229u`) — `main` 푸시 완료.
- 라이브 버전 `r17-20261229u` 확인. **SHA-256 로컬=라이브 일치 19 / 19**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r26-selftest.html`·`tests/r22-selftest.html`·`tests/r15-selftest.html` (기록 `/workspace/downloads/r26-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r26_live_report.json`):
  - `tests/r26-selftest.html` **31 / 31 통과**, 콘솔·페이지 오류 0.
  - PC 1440×900: 홈 미정 14개 → 버튼 `캔버스에서 정리 →` 245×36 `top 545 bottom 581`(위젯 `bottom 595`) · hit-test `hm-unsched-goto` · 목록 스크롤 `220/530 (max-height 220px)` · 헤더 `+`·상단 자연어 입력 유지 · 기존 `.hm-quick-add` 없음 → 클릭 → `pcView=canvas`·`canvas-mode` · 캔버스 미정 위젯 `L796 T549 R1136 B892 (340×343)` 화면 안 · `ws-focus-glow`·`ws-row-glow 14`·빠른 편집 바 숨김·목록 `228/573`·`scrollTop 0` · 하단 `＋ 빠른 추가` 유지 · 데이터(items/edges/nodes/stickies/homeWorkspace/canvas.workspace) 불변·히스토리 `21→21` · 콘솔 오류 0.
  - iPad 1024×768: 홈 미정 14개 → 버튼 166×36 `top 527 bottom 563`(위젯 `bottom 575`) · hit-test `hm-unsched-goto` · 목록 스크롤 `220/567` → 클릭 → 캔버스 미정 위젯 `L84 T420 R424 B763 (340×343)` 화면 안 · `ws-focus-glow`·`ws-row-glow 14`·목록 `228/573`·`scrollTop 0` · 데이터 불변·히스토리 `21→21` · 콘솔 오류 0.
- 라이브 캡처(`read_file` 확인): `browser/r26-LIVE-pc-home-14items.png`, `browser/r26-LIVE-pc-canvas-after-click.png`, `browser/r26-LIVE-ipad-home-14items.png`, `browser/r26-LIVE-ipad-canvas-after-click.png`.

---

### 46. r27 — Boltshift 애저 블루 다크·라이트 + 혼합(hybrid) 3테마 + 연한 라임 포스트잇 + 소프트 연노랑 알림 배너

#### 46.1 요청 (제뉴님 확정)
- 확정 컬러 세트: `downloads/pplan-ref-set-3-boltshift.png` — 애저 블루 다크(`#0D1117`/`#161B24`/`#1C2330`/`#262F3F`/`#F3F6FA`/`#94A3B8`/`#3B82F6`/`#60A5FA`/`#2563EB`+`#FFFFFF`) · 라이트(`#F7F8FA`/`#FFFFFF`/`#E2E8F0`/`#0F172A`/`#2563EB`/`#1D4ED8`/`#4F8DFD`).
- 포스트잇 기본 색상 → **연한 라임**(`#F5FFC7`/`#6E8F24`/`#1A2E05`) (`downloads/pplan-hybrid-2ab-combined.png`).
- **혼합 모드(`hybrid`)** 3번째 테마: 에어리 라이트 바탕(상단 바 전체·요약 KPI·오늘/예정/미정 카드·캔버스 배경) + **좌측 내비게이션 사이드바(홈·캔버스 64px 레일)** · **진행 중 프로젝트 카드** · **캘린더 카드** · **집중 도구 카드**만 딥 다크(`#111622`/`#161B24`, `#3B82F6` 포인트). 카드 자체 클래스 기반(`.hm-w-projects/.hm-w-calendar/.hm-w-focus`, `.ws-w-calendar/.ws-w-focus`)이라 홈·캔버스 어디로 옮겨도 유지.
- 좌측 내비 테마 버튼 **3단 순환 `다크 → 라이트 → 혼합 → 다크`** (`store.setTheme('dark'|'light'|'hybrid')`, `data-theme="hybrid"`), 라벨·툴팁은 "다음 모드" 표시(다크→"라이트 모드"+해, 라이트→"혼합 모드"+반원, 혼합→"다크 모드"+달).
- 확인 필요 알림 배너(`#today-alert`, 1안/2안) → **소프트 연노랑**(`#FFF8EB`/`#F5DFB0`/`#0F172A`, 필수 태그 `#FDE68A`/`#713F12`) (라이트·혼합), 다크는 웜 앰버 다크 틴트(`#241E14`/`#5E4A2A`/`#FCD34D`).

#### 46.2 변경 파일
- `prototype/styles.css` — 다크/라이트 CSS 변수·수천 개 라임 hex를 애저 블루로 전수 매핑(생성 라이트 블록 재생성), 라이트 선택자를 `html:is([data-theme="light"], [data-theme="hybrid"])`로 공유, 말미에 hybrid 전용 딥 다크 오버라이드(내비·프로젝트·캘린더·집중 도구·캔버스 위젯) + 소프트 연노랑 알림 배너(라이트·혼합 / 다크 웜 앰버) 블록 추가.
- `prototype/src/store.js` — `normalizeTheme` `'light'|'hybrid'` 지원 · `STICKY_COLORS` 첫 키 `lime`(연한 라임 기본)·`STICKY_DEFAULT_COLOR='lime'`·`steel` 제거(기존 저장 `steel`→기본 lime 폴백).
- `prototype/src/app.js` — `THEME_CYCLE = ['dark','light','hybrid']` 3단 순환 클릭 핸들러 · `applyUiTheme` hybrid는 `data-theme="hybrid"` · 다음 모드 라벨/툴팁/`data-theme-current` · 토스트 문구.
- `prototype/index.html` — 좌측 내비(홈·캔버스) 테마 버튼에 `nav-theme-hybrid` 반원 아이콘 2개 · 초기 스크립트 `light|hybrid` 복원 · 자산 버전 `r17-20261229v`.
- `prototype/src/{bento,canvas,home,memo-panel,mobile,nlp,sync,timewidgets}.js` — 자산 버전 v · `canvas.js` 미니맵 `#60A5FA/#1D4ED8/#5B6B85`, `memo-panel.js` `COLORS=['lime',...]`·`NOTE_COLOR.lime`, `home.js` 컨페티 애저 블루.
- `prototype/tests/r27-selftest.html`(신규) — 다크·라이트·혼합 홈/캔버스 색·대비(≥4.5)·알림 배너·포스트잇 lime·3단 순환·빠른 입력 모달 = **29/29**.
- `prototype/tests/{r17,r22,r23,r24,r26}-selftest.html` — 색 기대값 새 팔레트/3단 순환/연노랑 배너 기준 갱신.
- `verification/run_static_checks.py` — 라이트 선택자 `:is()` 호환(`css_l`) · r27 정적 검사 14개(다크/라이트/hybrid 토큰·lime 포스트잇·알림 배너·3단 순환·잔재 0) · 대비 쌍 118개(hybrid 포함) · `logic_tests.js` 시나리오 28 lime 기준 갱신.

#### 46.3 검증 (로컬 Headless Chromium · PC 1440×900)
- `run_logic_tests.py`: **766 / 766** · `run_static_checks.py`: **507 / 507**, WCAG 대비 **118 / 118** · `run_dom_smoke.py`: **54 / 54**.
- 실브라우저 `tests/r27-selftest.html`: **29 / 29** (페이지 오류 0, `verification/r27_browser_report.json`).
- 회귀: `r17` 124/124 · `r20` 25/25 · `r21` 10/10 · `r22` 21/21 · `r23` 42/42 · `r24` 23/23 · `r25` 24/24 · `r26` 31/31 (오류 0).
- 실브라우저 WCAG 텍스트 대비 자동 감사: 다크·라이트 홈/캔버스/설정/알림함/빠른 입력 = **0건**, hybrid 홈/알림 2안/캔버스 = **0건**.
- 캡처(`read_file` 확인): `browser/r27-home-dark.png`, `r27-home-light.png`, `r27-canvas-dark.png`, `r27-canvas-light.png`, `r27-hybrid-home.png`, `r27-hybrid-alert-open.png`, `r27-hybrid-canvas.png`, `r27-sticky-dark/light.png`, `r27-quickmodal-dark/light.png`, `r27-settings-dark.png`, `r27-bell-dark/light.png`.

#### 46.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — `main` 푸시 후 Pages 빌드 확인, 라이브 버전 `r17-20261229v`, SHA-256 로컬=라이브 일치(`verification/r27_live_report.json`).

---

### 47. r28 — v29 블루 히어로 · 2축 블루/모노톤 · 로고/파비콘 통일 · 다크 메모 포스트잇 통일 · 화이트·혼합 그림자 제거 · 라이트/혼합 캔버스 시인성 · 혼합 B안(상단 블루 배너)

#### 47.1 요청 (제뉴님 확정 — `#8234` `#8219` `#8224` `#8278` `#8229` + `#8370` `#8381` `#8392` `#8409`)
- 기준 시안: `downloads/pplan-v29-boltshift-hero.png` (블루 히어로 · 2축 블루/모노톤 · 딥 네이비 프로젝트).
- **`오늘 진행률` 블루 히어로**: 홈 상단 KPI 왼쪽 블록을 애저 블루 서피스 + 흰 글씨 + 흰 진행률 링으로(3모드 공통). `#8409` 피드백("그라데이션 좀 촌스러운데")으로 **그라데이션 없이 플랫 `#2563EB`**.
- **잡색 정리**: 알림 배너 → 소프트 아이스 블루(라이트·혼합 `#EFF6FF`/`#BFDBFE`/`#0F172A`/태그 `#DBEAFE`·`#1E40AF`), 다크 `#141D2E`/`#2B4066`/태그 `#93C5FD`. KPI `이전 미완료`·알림 글로우 등 주황/갈색 → 애저 블루(`#2563EB`/`#60A5FA`).
- **진행 중 프로젝트**: 라이트·혼합 모두 딥 네이비 앵커(`#0F172A` 본체 · `#161B24` 헤드 · `#1C2330` 카드 · 흰 글씨 · `#60A5FA` 포인트).
- **로고·파비콘 `#8234`**: `assets/pplan-icon.svg` · `favicon.svg` → 애저 블루 `#2563EB` + 흰 눈 두 개(라임 `#D4F354` 제거).
- **다크 메모 `#8219`**: 다크 좌측 `메모` 목록(`.memo-postit`·`.memo-row`)을 캔버스 포스트잇과 같은 연한 라임(`#F5FFC7`/`#1A2E05`/`#6E8F24`). 캔버스 포스트잇 플레이스홀더 `#4D5E2A`(opacity 1).
- **그림자 제거 `#8224` `#8278`**: 화이트·혼합 상단 바·카드의 두꺼운 그림자 제거 → `1px #DCE4F0` + `0 1px 2px rgba(15,23,42,0.04)`. 라이트 배경 `#EDF2F7`, 내비 `#F8FAFC`, 활성 탭 솔리드 `#2563EB` + 흰 글씨. (`#8392`로 아이스블루/라벤더/민트 파스텔 헤더는 **제외** — 깔끔한 화이트 카드 헤더 `#F8FAFC`.)
- **캔버스 시인성 `#8229`**: 라이트·혼합 바탕 `#E9EEF5` + 도트 `#CBD5E1`, 할 일 노드 `#FFFFFF` + `1.5px #CBD5E1`, 라이트 프로젝트 노드 `#EFF6FF` + `1.5px #60A5FA`, 혼합 프로젝트 노드 딥 다크(`#161B24` · `1.5px #3B82F6`), 연결선 `#475569`/`#3B82F6` 2px, 캔버스 `예정` 위젯의 올리브 테두리(`#6E8F24`) 잔재 제거.
- **혼합 모드 = B안(`downloads/pplan-v30-b-gojob.png`, `#8381`)**: 상단 바 전체 **플랫 `#1D4ED8` 배너**(`#8409`로 그라데이션 제거) + 흰 자연어 입력창 `#FFFFFF` + 흰색 날짜/버튼. 로고는 흰 라운드 칩 위에 올려 가독성 확보. 좌측 내비 딥 네이비 `#0F172A` + 솔리드 `#2563EB` 활성 탭. 메인 카드(오늘·예정·미정·캘린더·집중 도구)는 쿨 슬레이트 `#F1F5F9` 위 **화이트 카드**(기존 r27 혼합 딥 다크 카드 오버라이드 제거) + 딥 네이비 프로젝트 카드. 캔버스도 상단 블루 배너 + 64px 딥 네이비 레일 + 딥 다크 프로젝트 노드.

#### 47.2 변경 파일
- `prototype/assets/pplan-icon.svg` · `prototype/favicon.svg` — P·점 `#2563EB`, 눈 두 개(183/318, 85.5, r27) `#FFFFFF` 원 추가. `#D4F354` 제거.
- `prototype/styles.css`
  - 라이트 토큰(`html:is(light, hybrid)`): `--bg #EDF2F7` · `--canvas #E9EEF5` · `--line #DCE4F0` · `--node-border #CBD5E1` · `--cv-bg #E9EEF5` · `--cv-border #DCE4F0` · `--bento-bg #EDF2F7` · `--bento-line #DCE4F0`; body/canvas-viewport 배경 수정.
  - r27 혼합 블록 재작성(내비 `#0F172A` + 활성 `#2563EB/#FFFFFF`, 캘린더·집중 도구 딥 다크 오버라이드 제거) + r27 소프트 연노랑 알림 배너 블록을 **아이스 블루(라이트·혼합) / 딥 네이비 틴트(다크)** 블록으로 교체.
  - 글우우 색 정리: `notifBreathAmber`·`notifIconAmber`·`navBreathAmber` 키프레임, `.hm-alert-card.is-glow-required`, 네비 알림 배지·글로우를 애저 블루로. `.hm-alert-tag.is-required` 기본값도 `#1B2C47/#93C5FD`.
  - 캔버스 위젯 라이트 헤더 규칙의 `.ws-w-scheduled` `border-color: #6E8F24` → `#DCE4F0`(올리브 잔재 제거).
  - 파일 끝 **r28 블록** 추가: 히어로 플랫 `#2563EB`(공통 + `:is(light,hybrid)`), KPI `is-amber` `#60A5FA/#2563EB`, 라이트 내비(`#F8FAFC` + 활성 솔리드 `#2563EB/#FFFFFF` + 비활성 `#475569`), 혼합 상단 `#1D4ED8` 배너(브랜드 흰 글씨·로고 흰 칩·흰 자연어 입력창·흰 날짜/버튼·`body.canvas-mode` 보정), 혼합 바탕 `#F1F5F9`, 화이트·혼합 카드 플랫(그림자 0 1px 2px · 테두리 `#DCE4F0` · 헤더 `#F8FAFC`), 라이트·혼합 딥 네이비 프로젝트 카드, 캔버스(`#E9EEF5`·도트 `#CBD5E1`·노드·엣지·위젯 화이트/헤더 `#F8FAFC`·올리브 0), 혼합 캔버스 프로젝트 노드 딥 다크(`body.canvas-mode` 포함), 다크 메모 `.memo-postit`/`.memo-row` 연한 라임 + 내부 잉크색, 포스트잇 플레이스홀더 `#4D5E2A`.
  - 자산 버전 `r17-20261229v` → **`r17-20261229w`** (`index.html` + `src/*.js`).
- `prototype/tests/r28-selftest.html`(신규) — A~H 29검사: 히어로 플랫/흰 글씨·링, KPI 이전 미완료 블루, 알림 배너 아이스 블루/딥 네이비 틴트, 라이트 배경·내비·프로젝트·그림자·헤더, 혼합 B안(배너·로고 칩·흰 입력창·내비·화이트 카드), 캔버스(라이트/혼합 노드·엣지·위젯·올리브 0), 로고/파비콘 SVG, 다크 메모 포스트잇·플레이스홀더, 3모드 대비 전수(48조합 ≥4.5), 3단 테마 값.
- `prototype/tests/{r17,r24,r27}-selftest.html` — 바뀐 색·배경 기대값 갱신(r17 L2/L3, r24 F1/G4, r27 A3/B1/B3/C1~C6/D1/D2/I1).
- `verification/run_static_checks.py` — 자산 버전 w·라이트 토큰 갱신, r27 혼합·알림 기대값 r28 기준으로 교체, **r28 정적 검사 14개** 추가(히어로·KPI·그림자·라이트 내비·프로젝트 카드·캔버스·연결선/올리브 0·메모 포스트잇/플레이스홀더·로고/파비콘·r28 selftest), 대비 쌍 118 → **154**.

#### 47.3 검증 (로컬 Headless Chromium · PC 1440×900)
- `run_logic_tests.py`: **766 / 766** · `run_static_checks.py`: **552 / 552**, WCAG 대비 **154 / 154** · `run_dom_smoke.py`: **54 / 54**.
- 실브라우저 `tests/r28-selftest.html`: **29 / 29** (페이지 오류 0, `verification/r28_browser_report.json`).
- `tests/r27-selftest.html`: **29 / 29**. 회귀: `r17` 124/124 · `r20` 25/25 · `r21` 10/10 · `r22` 21/21 · `r23` 42/42 · `r24` 23/23 · `r25` 24/24 · `r26` 31/31 (오류 0).
- 실브라우저 WCAG 텍스트 대비 자동 감사(다크·라이트·혼합 × 홈/알림 펼침 2안/설정/캔버스 = 12화면): **위반 0건**.
- 캡처(`read_file` 확인): `browser/r28-dark-home.png`, `r28-light-home.png`, `r28-hybrid-home.png`, `r28-dark-canvas.png`, `r28-light-canvas.png`, `r28-hybrid-canvas.png`, `r28-dark-canvas-nodes.png`, `r28-light-canvas-nodes.png`, `r28-hybrid-canvas-nodes.png`, `r28-dark-home-navnotes.png`, `r28-light-home-navnotes.png`, `r28-dark-canvas-memo.png`, `r28-light-canvas-memo.png`.

#### 47.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — `main` 푸시 후 Pages 빌드 `built` (`87334f4`).
- 배포 커밋: **`87334f4`** (`r28: v29 블루 히어로(플랫 #2563EB) · 2축 블루/모노톤 · 로고/파비콘 애저 블루 통일 · 다크 메모 포스트잇 연한 라임 · 화이트·혼합 그림자 제거 · 라이트/혼합 캔버스 시인성 · 혼합 B안(상단 #1D4ED8 배너 + 딥 네이비 내비/프로젝트 + 화이트 카드) · 자산 버전 r17-20261229w`) — `main` 푸시 완료.
- 라이브 버전 `r17-20261229w` 확인. **SHA-256 로컬=라이브 일치 23 / 23**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r28-selftest.html`·`r27-selftest.html`·`r26-selftest.html`·`r22-selftest.html`·`r15-selftest.html`·`r17-selftest.html`·`r24-selftest.html` (기록 `/workspace/downloads/r28-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r28_live_report.json`): `tests/r28-selftest.html` **29 / 29 통과**, 페이지 오류 0.
  - 버전 `['r17-20261229w']` · 3단 순환 hybrid→dark→light→hybrid 정상.
  - 다크: body `rgb(13,17,23)` · 히어로 `rgb(37,99,235)`(backgroundImage none) · 알림 배너 `rgb(20,29,46)`/테두리 `rgb(43,64,102)`.
  - 라이트: body `rgb(237,242,247)` · 내비 `rgb(248,250,252)` · 활성 탭 `rgb(37,99,235)`/흰 글씨 · 히어로 `rgb(37,99,235)` · 프로젝트 `rgb(15,23,42)` · 알림 `rgb(239,246,255)`/테두리 `rgb(191,219,254)` · 카드 그림자 `rgba(15,23,42,0.04) 0px 1px 2px 0px`.
  - 혼합: 상단 `rgb(29,78,216)` · 내비 `rgb(15,23,42)` · 활성 `rgb(37,99,235)` · body `rgb(241,245,249)` · 오늘·캘린더·집중 도구 `rgb(255,255,255)` · 프로젝트 `rgb(15,23,42)` · 캔버스 레일 `rgb(15,23,42)` · 캔버스 `rgb(233,238,245)`.
- 라이브 캡처(`read_file` 확인): `browser/r28-LIVE-dark-home.png`, `r28-LIVE-light-home.png`, `r28-LIVE-hybrid-home.png`, `r28-LIVE-light-canvas.png`, `r28-LIVE-hybrid-canvas.png`, `r28-LIVE-dark-canvas.png`.

---

### 48. r29 — 다크모드 시인성·밝기 개선(3단 표면 계층) · 모바일 390 레이아웃 · 프로젝트 빈 상태 · 동기화 최초 연결 안전 병합

#### 48.1 요청 (제뉴님 제보)
- 다크 라이브 스크린샷(`attachments/2026-12-30/스크린샷 2026-12-30 094219-….jpg`) + `"다크모드가 생각보다 어두워서 잘 안보여"` → 3단 표면 계층 상향, 테두리·글씨·블루 포인트 명도 상향(라이트·혼합은 유지).
- 모바일 스크린샷(`attachments/2026-12-30/60782-302ef400….jpg`) — 안드로이드 크롬 약 390~412px 폭에서 PC 레이아웃이 그대로 축소·오버플로(상단 바 잘림, 좌측 내비 삐져나옴, 오늘·예정·미정 3열로 끼어 `"피플랜 모바일버전 구상"` 두 글자씩 줄바꿈) + `진행 중 프로젝트` 빈 상태 문구(`진행 중인 프로젝트가 없어요.`)가 딥 네이비 카드에서 어두운 회색으로 거의 안 보임 → 모바일 390 레이아웃 복구 + 빈 상태 문구 명암(혼합·다크 공통).
- 동기화: `"당근 모바일이랑 pc 랑 동기화 되야 하는거 아니야? 기기에서는?"` → 처음엔 고정 기본 코드 자동 연결을 요청했으나 `"아 이거 다른사람들도 주면 내가 입력한게 보여?"` 로 **취소** — 공개 URL 에 고정 기본 동기화 코드는 넣지 않는다. 기본은 로컬 전용(off) 유지, `#sync=<code>` 링크·설정으로 **최초 연결할 때 한쪽 항목을 통째로 덮어쓰지 않고 id 기준 합집합 병합**만 보강.

#### 48.2 변경 파일과 구현
- `prototype/styles.css`
  - 다크 기본 팔레트(라이트·혼합 선택자 블록 1,649개는 미변경) 전수 상향: 페이지/캔버스 `#121A29` · 상단바/내비 `#1C2638` · 카드/노드 `#1E293B` · 내부 카드/입력/버튼/칩 `#263349` · 선 `rgba(148,163,184,.24)`(카드)·`rgba(148,163,184,.34)`(입력·버튼) · 글씨 `#F8FAFC`/`#CBD5E1`/`#94A3B8`(흐림도 `#94A3B8` 이상) · 블루 포인트 `#60A5FA`→`#93C5FD` · 노드 경계 `#6B7F9E` · 히어로/채움 버튼 `#2563EB`+`#FFFFFF` 유지 · 트랙 `#2E3A50`(진행률 바 `#3B82F6` 대비 3.11:1) · 프로젝트 라벨 배경 `#223A61` · 알림 다크 틴트 `#1C2D4C`/`#3A5A8D`.
  - 파일 끝 **r29 블록**: ① 다크 캔버스 도트 `rgba(226,232,240,.16)` ② `진행 중 프로젝트` 빈 상태 문구 `#CBD5E1`(다크·혼합·라이트 공통) ③ `@media (max-width: 768px)` PC 셸 안전 레이아웃(상단 바 줄바꿈 1·2행, 좌측 내비·리사이저 숨김, `#today-cards` 카드 세로 1열 스택, 캔버스 레일 숨김) ④ 혼합 상단 검색 버튼 흰 아이콘+반투명 흰 배경 ⑤ 다크 캔버스 노드 경계(할 일 `#6B7F9E`, 프로젝트 `#1F3558`/`#3B82F6`) ⑥ 혼합 캔버스 프로젝트 노드 하위 작업 행(`rgba(255,255,255,.06)`/`#CBD5E1`)·추가 버튼 `#93C5FD`.
  - 자산 버전 `r17-20261229w` → **`r17-20261229x`** (`index.html` + `src/*.js` 10개).
- `prototype/src/app.js`
  - `isNarrowViewport()` 신설: `innerWidth ≤ 768` · `documentElement.clientWidth ≤ 768` · `matchMedia('(pointer: coarse)')` + Android/iPhone/iPod UA · `matchMedia('(max-width: 768px)')` → 휴대폰이 데스크톱 레이아웃(980px)으로 열려도 모바일 뷰로 들어간다(제보 스크린샷의 PC 셸 원인 차단).
  - 회전(`orientationchange`)·미디어쿼리 `change`·`load` 직후에도 `applyLayout()` 재확인.
  - `#sync=<code>` 링크/저장 코드(`pplan-sync-code`)가 있으면 부팅 시 자동 재연결(`initialSync`), `hashchange` 로도 연결. 코드가 없으면 기존대로 `off`(로컬 전용).
- `prototype/src/sync.js`
  - `mergeSyncStates(local, remote)` — 항목·포스트잇·연결·알림·원문·캔버스 노드/그룹을 `id` 기준 합집합, 같은 id 는 `updatedAt/createdAt` 최신 우선.
  - `planInitialJoin()` — 코드당 기기당 **최초 1회 연결**(`pplan-sync-joined:<code>` 플래그, 메모리 Set 폴백)에서만 `merge` → 병합본 적용 후 업로드. 이후·재연결은 기존 `resolveInitialJoin`/`decideRemote` LWW·rev 규칙 → `완료 비우기`·`초기화`·삭제가 되살아나지 않음.
- `verification/logic_tests.js` — 시나리오 41(12검사): 합집합 병합·최신 우선·최초 1회·삭제 비부활.
- `prototype/tests/r29-selftest.html`(신규 25검사) — 다크 3단 표면·테두리·포인트·캔버스·빈 상태(3테마)·라이트/혼합 회귀·혼합 검색 버튼·모바일 390(모바일 뷰·가로 오버플로 0·상단 바·카드 1열)·≤768 CSS 규칙·모바일 다크 가독성·동기화 실제 컨트롤러+목 백엔드 병합/삭제/기본 off.
- `prototype/tests/{r17,r22,r23,r27,r28}-selftest.html` — 다크 기대값 r29 팔레트로 갱신.
- `verification/run_static_checks.py` — r29 토큰·CSS·JS·보안(고정 기본 코드 없음)·셀프테스트 검사 10개 추가, 대비 쌍 154 → **186**(r29 32쌍, 채움 버튼 경계는 테두리 `#3B82F6` 기준), 토큰·셀프테스트 기대값 갱신.

#### 48.3 검증 (로컬 Headless Chromium · PC 1440×900 · 모바일 390×844)
- `run_logic_tests.py`: **778 / 778** · `run_static_checks.py`: **594 / 594**, WCAG 대비 **186 / 186** · `run_dom_smoke.py`: **54 / 54**.
- 실브라우저 `tests/r29-selftest.html`: **25 / 25** (페이지 오류 0).
- 회귀: `r17` 124/124 · `r20` 25/25 · `r21` 10/10 · `r22` 21/21 · `r23` 42/42 · `r24` 23/23 · `r25` 24/24 · `r26` 31/31 · `r27` 29/29 · `r28` 29/29.
- 실브라우저 WCAG 텍스트 대비 자동 감사(다크·라이트·혼합 × 홈/알림 2안/설정/캔버스 = 12화면): **위반 0건**.
- 휴대폰(Android UA·터치) 390×844 → 모바일 뷰(`scrollWidth 390 = innerWidth`), 980(데스크톱 사이트 레이아웃) → 모바일 뷰(430px 중앙), 데스크톱 1440 → PC 셸 유지 확인.
- PC 셸 안전 CSS(390): `scrollWidth 390` · 상단 바 3행(로고·날짜·↶↷ / 🔍·완료 비우기 / 자연어 입력) 모두 0~390 안 · 카드 세로 1열(전 폭 370px).

#### 48.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — `main` 푸시 후 Pages 라이브 버전 `r17-20261229x` 확인.
- 배포 커밋: **`6023275`** (`r29: 다크모드 시인성·밝기 개선(3단 표면 #121A29/#1E293B/#263349) · 모바일 390 레이아웃 복구 · 프로젝트 빈 상태 #CBD5E1 · 동기화 최초 연결 안전 병합 · 자산 버전 r17-20261229x`) — `main` 푸시 완료.
- **SHA-256 로컬=라이브 일치 25 / 25**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r29/r28/r27/r26/r22/r15/r17/r24/r23-selftest.html` (기록 `/workspace/downloads/r29-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r29_live_report.json`): `tests/r29-selftest.html` **25 / 25 통과**, 페이지 오류 0 · 버전 `['r17-20261229x']`.
  - 다크: body `rgb(18,26,41)` · 카드 `rgb(30,41,59)` · 내부 `rgb(38,51,73)` · 카드 테두리 `rgba(148,163,184,0.24)` · 상단바/내비 `rgb(28,38,56)` · 포인트 `rgb(147,197,253)` · 흐림 `rgb(148,163,184)` · 히어로 `rgb(37,99,235)`/흰 글씨 · 알림 `rgb(28,45,76)`.
  - 다크 캔버스: 바탕 `rgb(18,26,41)` · 도트 `rgba(226,232,240,0.16)` · 할 일 노드 `rgb(30,41,59)`/경계 `rgb(107,127,158)` · 프로젝트 노드 `rgb(31,53,88)`/경계 `rgb(59,130,246)`.
  - 라이트: body `rgb(237,242,247)` · 카드 `rgb(255,255,255)`/테두리 `rgb(220,228,240)` · 내비 `rgb(248,250,252)` · 프로젝트 `rgb(15,23,42)` · 캔버스 `rgb(233,238,245)` (회귀 없음).
  - 혼합: 상단 `rgb(29,78,216)` · 내비 `rgb(15,23,42)` · 카드 `rgb(255,255,255)` · 프로젝트 `rgb(15,23,42)` · 캔버스 `rgb(233,238,245)` · 프로젝트 노드 `rgb(22,27,36)`/`rgb(59,130,246)` · 상단 검색 버튼 흰 아이콘 `rgb(255,255,255)` + `rgba(255,255,255,0.16)` (회귀 없음).
  - 모바일 390×844 (Android UA·터치): `mobile-mode`, `scrollWidth 390 = innerWidth 390`, 카드 4장 세로 1열(x 14 · 폭 362), 상단 바 요소 화면 밖 0개, 프레임 `rgb(18,26,41)` · 카드 `rgb(30,41,59)`.
  - Android UA 980(데스크톱 사이트 레이아웃) → 모바일 뷰 전환 확인.
- 라이브 캡처(`read_file` 확인): `browser/r29-LIVE-dark-home.png`, `r29-LIVE-dark-canvas.png`, `r29-LIVE-hybrid-home.png`, `r29-LIVE-hybrid-canvas.png`, `r29-LIVE-light-home.png`, `r29-LIVE-light-canvas.png`, `r29-LIVE-mobile-home.png`, `r29-LIVE-mobile-hybrid.png`.

---

### 49. r30 — 홈 '진행 중 프로젝트' + 추가 수정 · 캔버스 위젯 목록 → 빈 캔버스로 드래그해 노드로 꺼내기

#### 49.1 요청 (제뉴님 제보)
- 홈 화면 `진행 중 프로젝트` 위젯에서 `+` 버튼을 눌러 프로젝트를 추가해도 추가되지 않음 → 원인: `home.js` `quickSubmit(key)` 가 `key === 'projects'` 일 때도 `category: 'life'` 일반 할 일로 생성해 `미정` 위젯으로 들어가고, `quickFormHtml(key)` 의 placeholder 도 `날짜 없는 할 일 추가` 였음.
- `"그리고 캔버스에서 할일 목록에서 캔버스로 빼지게 하기로 했는데 그거 안되네."` → 캔버스 위젯(`오늘`·`예정`·`미정`)의 `.ws-item` 을 빈 캔버스 공간에 드롭해도 `targetKind` 가 없어 아무 일도 일어나지 않았음.

#### 49.2 변경 파일과 구현
- `prototype/src/home.js`
  - `quickSubmit(key)`: `key === 'projects'` 는 `store.addItem({ title, type: 'task', category: 'project', source: 'manual' }, { label: '프로젝트 추가' })` 로 생성(일반 할 일 `category: 'life'` 는 오늘·예정·미정만 유지). 제출 시 폼이 남던 문제도 함께 수정 — `addItem` 이 동기로 render 를 부르기 전에 `hmQuick = null` 로 닫고(`!created` 시 복원), 토스트 `실행 취소` 그대로.
  - `quickFormHtml(key)`: `projects` 위젯 입력 placeholder `새 프로젝트 이름 입력 후 Enter`, aria-label `새 프로젝트 이름 입력` (오늘/예정/미정 placeholder 유지).
- `prototype/src/canvas.js`
  - `startWsItemDrag`: `pointerType` 저장 · 핸들 툴팁 `드래그해서 캔버스로 꺼내기 · 프로젝트 편입 · 다른 위젯으로 옮기기`.
  - `updateWsItemDrag`: 기존 우선순위(프로젝트 노드 `node` → 다른 위젯 `widget` / 같은 위젯 `reorder`) 유지 후, `!wEl && !nodeEl && isEmptyCanvasTarget(over)` + 캔버스 뷰포트 내부이면 `targetKind = 'canvas'` · `viewport.classList.add('ws-canvas-drop')`(`clearWidgetMarks` 에서 해제).
  - `finishWsItemDrag`: `targetKind === 'canvas'` 처리 — 기존 노드가 있으면 `moveNode`(체크포인트 · 잠긴 노드 안내), 없으면 `store.placeOnCanvas(itemId, wx-110, wy-28, { label: '캔버스에 배치', canvasCard })` → 독립 작업 노드는 5차 03절 고정 그리드 규칙대로 `store.reflowIndependentAreas({ silent: true })` 로 오늘/예정/미정 영역에 최종 배치한 뒤 `render()` · `selectAndFocusNode(node.id)`(선택·화면 안으로 포커스) · 안내 토스트(`실행 취소` → `store.undo()` 로 위젯 목록 복귀).
  - `renderWidgets` 갱신 서명(sig)에 캔버스 노드 요약(`id·itemId·canvasCard·collapsed·locked`)과 `settings.leftOrder` 추가 — 위젯→캔버스로 꺼낸 작업이 위젯 목록에서 즉시 빠지고, 위젯 내 순서 변경 드롭 결과가 바로 반영됨.
- `prototype/styles.css`: `r30` 블록 — `.canvas-viewport.ws-canvas-drop` 점선 드롭 표시(다크 `#93C5FD` · 라이트/혼합 `#2563EB`).
- 자산 버전 `r17-20261229x` → **`r17-20261230a`** (`index.html` + `src/*.js` 10개 · `tests/r29-selftest.html` 동적 import).
- `prototype/tests/r30-selftest.html`(신규 21검사) — A1~A7 홈 프로젝트 `+`(폼·placeholder·제출→`category: 'project'`·카드/KPI 카운트 1→2·미정/오늘/예정 미포함·닫힘/빈 값/Esc·Undo), B1~B3 오늘/미정/예정 위젯 빠른 추가 회귀, D1 새 프로젝트 카드→캔버스 열림, E1 빈 상태에서 `+` 추가, F1~F3 `.ws-item` → 빈 캔버스 드래그(`targetKind='canvas'`·`ws-canvas-drop` → canvasCard 노드 생성·선택/화면 안 포커스·위젯 목록 제거 → Undo 원복), F4~F6 우선순위 회귀(위젯 위 드롭=날짜 이동 · 프로젝트 노드 위=편입 · 같은 위젯=순서 변경), C1 모바일 390 `진행 중 프로젝트 ＋ 추가`.
- `verification/run_static_checks.py` — r30 정적 검사 7개 추가(총 594 → **601**): 자산 버전 `a`·`x` 잔존 0(검사명 r30 으로 갱신), home.js 프로젝트 분기·placeholder, 다른 프로젝트 추가 경로(좌측 내비·모바일 NLP·캔버스) 회귀, 셀프테스트 파일, canvas.js `canvas` 타깃·finish 처리·우선순위 순서, CSS `ws-canvas-drop`·툴팁.

#### 49.3 검증 (로컬 Headless Chromium · PC 1440×900)
- `run_logic_tests.py`: **778 / 778** · `run_static_checks.py`: **601 / 601**, WCAG 대비 **186 / 186** · `run_dom_smoke.py`: **54 / 54**.
- 실브라우저 `tests/r30-selftest.html`: **21 / 21** (페이지 오류 0, `verification/r30_browser_report.json`).
- 회귀: `r17` 124/124 · `r20` 25/25 · `r21` 10/10 · `r22` 21/21 · `r23` 42/42 · `r24` 23/23 · `r25` 24/24 · `r26` 31/31 · `r27` 29/29 · `r28` 29/29 · `r29` 25/25 (오류 0).
- 좌측 목록(사이드바) → 캔버스 드래그 기존 경로(`canvas.placeItemAtScreen`) 별도 프로브 확인: canvasCard 노드 생성·자동 영역 배치·선택 정상(변경 없음).
- (참고: 구 `r12-selftest.html`·`r16-selftest.html` 는 r28~r29 팔레트·UI 변경으로 기존부터 기대값 미갱신 상태 — r29 회귀 목록과 동일하게 대상 외.)

#### 49.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — `main` 푸시 후 Pages 라이브 버전 `r17-20261230a` 확인.
- 배포 커밋: **`70ca7f7`** (`r30: 홈 '진행 중 프로젝트' + 추가 → 실제 프로젝트(category 'project') 생성 · 캔버스 위젯 목록 작업을 빈 캔버스로 드래그해 노드로 꺼내기 · 위젯 목록 갱신(노드·순서) · 자산 버전 r17-20261230a`).
- **SHA-256 로컬=라이브 일치 26 / 26**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r30/r29/r28/r27/r26/r22/r15/r17/r24/r23-selftest.html` (기록 `/workspace/downloads/r30-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r30_live_report.json`): `tests/r30-selftest.html` **21 / 21 통과**, 페이지 오류 0 · 버전 `['r17-20261230a']`.
  - 홈 `진행 중 프로젝트` `+` → placeholder `새 프로젝트 이름 입력 후 Enter` → `라이브 프로젝트` 제출 → `type=task · category=project · status=todo · dueAt=null` · 프로젝트 카드·카운트 1→2·KPI 1→2 · 미정 카운트 1 유지.
  - 캔버스 위젯 → 빈 캔버스 드래그(다크·라이트): 드래그 중 `targetKind=canvas`·`ws-canvas-drop` → canvasCard 노드 `(88,172)` 생성·`selected`·화면 안 표시·`오늘` 위젯 0(목록에서 제거)·토스트 `캔버스로 꺼냈어요` 확인.
- 라이브 캡처(`read_file` 확인): `browser/r30-LIVE-home-project-add.png`, `browser/r30-LIVE-canvas-dragged-node-dark.png`, `browser/r30-LIVE-canvas-dragged-node-light.png`.

---

### 50. r31 — 홈 프로젝트 추가 시 캔버스 노드 동시 생성 · 위젯(오늘·예정·미정) 행/제목 드래그 → 드롭 위치에 노드 · 노드/위젯 행 휴지통 삭제

#### 50.1 요청 (제뉴님 제보)
- `"홈에는 생기는데 그게 캔버스에는 안생기네? 프로젝트가?"` — 홈 `진행 중 프로젝트` `+`로 만든 프로젝트가 캔버스에 노드로 없음.
- `"그리고 빈캔버스에 옮기면 안나오는데"` / `"노드 어디에 생성되는거야 끌어다 옮기면 안보이는데?"` — 위젯 목록 작업을 빈 캔버스로 끌어도 노드가 안 나오거나 놓은 자리에 없음. `"왜 오늘 목록만 그게 있어? 미정이랑 예정은?"` — `⠿` 핸들과 드래그가 오늘 위젯에만 보이는 것처럼 동작(미정은 스크롤 상자에 잘림).
- `"노드에는 휴지통 삭제 버튼이 없어? 그것도 넣어"` — 캔버스 노드 인라인 도구 줄에 삭제 버튼 없음.
- `"노드만이 아니라 오늘 할일 말하는거임. 오늘 할일이나 예정 미정 목록에 연필 아이콘만 있음"` — 캔버스 위젯(`오늘`·`예정`·`미정`) `.ws-item` 행에 `✎`만 있고 휴지통 없음.

#### 50.2 변경 파일과 구현
- `prototype/src/home.js`
  - `quickSubmit('projects')`: `store.beginBatch('프로젝트 추가')` ~ `endBatch()` 안에서 `addItem(category:'project')` → `findOpenNodePosition(LAYOUT.originX, LAYOUT.originY + LAYOUT.headH + LAYOUT.headGap, { gap:16, sizes })` → `store.placeOnCanvas(created.id, pos.x, pos.y, { label:'프로젝트 추가' })` → `store.reflowArea('projects', { sizes })` (기존 프로젝트 배치 규칙). Undo 1단계 = 프로젝트 + 캔버스 노드 + 영역 정렬 함께 원복.
  - `findOpenNodePosition`·`LAYOUT` import 추가. `ui.getNodeSizes()`(app.js home ui 연결)로 실제 노드 크기 전달.
- `prototype/src/app.js`: `createHome` ui 에 `getNodeSizes: () => canvas.getNodeSizes()` 추가. 다른 프로젝트 생성 경로(좌측 내비 `sidebarQuickAddSubmit('projects')` → placeOnCanvas+reflowArea, NLP `applyQuickAddInput('projects')`(모바일 `+ 추가`·카드 빠른 추가 공용) → `addItem(source:'nlp')` 가 자동 노드 생성)는 기존대로 캔버스 노드 동시 생성 확인.
- `prototype/src/store.js`
  - `reflowIndependentAreas`: 자동 재배치 대상에서 `manual:true` 노드(사용자가 캔버스에 직접 놓은 노드 — 드롭한 노드·새 노드·목록에서 끌어 놓은 노드) 제외 — `render()` 마다 도는 자동 재정렬이 드롭한 노드를 하단 그리드로 끌고 가지 않는다.
  - `setNodeCanvasCard(nodeId, on, meta)` 추가 — NLP 등으로 추가돼 숨김 노드만 있던 위젯 작업을 빈 캔버스로 꺼낼 때 표시 노드(canvasCard)로 승격.
- `prototype/src/canvas.js`
  - `finishWsItemDrag`(`targetKind === 'canvas'`): r30의 `reflowIndependentAreas` 호출 제거 — 드롭한 월드 좌표 `(tx, ty)` = `(w.x-110, w.y-28)` 그 자리에 노드 생성/이동(`manual:true`) · `render()` → `selectAndFocusNode()` 로 선택 + `#node-quickbar` 즉시 표시. 기존 노드 이동은 `beginBatch('캔버스로 이동')` 안에서 `moveNode(checkpoint)` + 숨김 노드면 `setNodeCanvasCard(id, true)`.
  - 위젯 행/제목 드래그: `onPointerDown` 에서 `.ws-item-grip` 뿐 아니라 `.ws-item` 행(`.ws-item-title` 포함) 어디를 잡고 끌어도 `startWsItemDrag({ deferCapture })`. `.ws-check`, 그 외 `button`, `input`, `textarea`, `select`, `[data-ws-act]`, `.ws-prev-toggle`, `.ws-quick-add` 는 제외. 임계값 **6px** 을 넘어 `d.active = true` 가 될 때만 포인터 캡처 + `wsClickSuppressUntil` 설정 → 일반 클릭(제목 클릭=완료 토글)·더블클릭(상세 편집)은 그대로.
  - `.ws-item` 행에 `🗑` 삭제 버튼(`.ws-item-del[data-ws-act="delete"]`, `wsTrashIcon()` — 홈 할 일 행과 같은 아이콘)을 `✎` 옆에 추가. `onWorkspaceClick('delete')` → `deleteWidgetItem(id)`(하위 있으면 함께 삭제 · 즉시 삭제 + `되돌리기` 토스트 — 홈 할 일 행과 같은 규칙).
  - 노드 헤더 인라인 도구 줄에 `🗑` 삭제 버튼(`.node-icon.node-del[data-action="delete"]`)을 `🔒` 옆에 추가. `onNodeClick('delete')` → 이 노드만 선택 후 기존 `selectionActions().deleteNodesData()` (삭제 확인 모달 설정 `pplan:skip-delete-confirm` 존중 · 확인 모달 · Undo). `deleteNodesData` 토스트에 `실행 취소` 버튼 추가.
- `prototype/styles.css`: `.ws-item-grip` 기본 `opacity: 0.55`(호버·선택·포커스 1 — 세 위젯 공통), 미정 위젯 `.ws-unsched-scroll` 에 `padding-left:12px; margin-left:-12px` 로 `left:-12px` 핸들 잘림 해소(절대 위치·공간 차지 없음 유지 — r20 N23 들여쓰기 유지), 행/제목 grab 커서·`user-select:none`, `.ws-item-del`(다크 hover `#FF9A9A` · 라이트/혼합 `#DC2626`), 노드 휴지통 hover 색, `.node-head .node-icon[data-action="delete"]` 평소 숨김(호버·선택·포커스 시 표시), 라이트/혼합 핸들 hover `#1D4ED8`.
- 자산 버전 `r17-20261230a` → **`r17-20261230b`** (`index.html` + `src/*.js` 10개 · `tests/r29-selftest.html`).
- `prototype/tests/r31-selftest.html`(신규 24검사) — A1~A4 홈 프로젝트 `+` → 캔버스 노드 동시 생성·카드/카운트/KPI · 캔버스 렌더·비겹침 · Undo(과거·토스트) · NLP 빠른 추가 경로 / B0~B7b 3위젯 핸들 표시(0.55·잘림 없음)·`🗑` 버튼 · 제목 드래그 3위젯(오늘·예정·미정) 드롭 좌표 일치·화면 안·선택·퀵바 · render/재정렬 후 유지 · 행 빈 영역 드래그 · 토스트 실행 취소 · 제목 클릭 완료 토글/더블클릭 편집 회귀 / C1~C3 노드 인라인 `🗑`(프로젝트·작업 노드) 표시·확인 모달 삭제·토스트 Undo·확인 끔 즉시 삭제+Ctrl+Z / D1~D4 3위젯 행 `🗑` 표시·hover/선택 노출·삭제+되돌리기/Undo / E1 모바일 390 프로젝트 `+` → 노드 생성.
- `verification/run_static_checks.py` — r31 정적 검사 9개 추가(610개): 버전 일관성(a 잔존 0), store(`!n.manual`·`setNodeCanvasCard`), home(batch·placeOnCanvas·reflowArea·getNodeSizes), 위젯 행 휴지통, 노드 인라인 휴지통, 행/제목 드래그+6px+deferCapture, finishWsItemDrag(canvas) reflow 호출 없음·승격·드롭 좌표, CSS(r31 블록·절대 위치 유지·색), 셀프테스트. r30 기대값 2건·버전 체크 갱신.

#### 50.3 검증 (로컬 Headless Chromium · PC 1440×900)
- `run_logic_tests.py`: **778 / 778** · `run_static_checks.py`: **610 / 610**, WCAG 대비 **186 / 186** · `run_dom_smoke.py`: **54 / 54**.
- 실브라우저 `tests/r31-selftest.html`: **24 / 24** (페이지 오류 0, `verification/r31_browser_report.json`).
- 회귀: `r17` 124/124 · `r20` 25/25 · `r21` 10/10 · `r22` 21/21 · `r23` 42/42 · `r24` 23/23 · `r25` 24/24 · `r26` 31/31 · `r27` 29/29 · `r28` 29/29 · `r29` 25/25 · `r30` 21/21 (오류 0).
- 실제 마우스(Playwright mouse) 드래그 확인: 오늘/예정/미정 제목 → (600,300)·(850,260)·(1100,260) 드롭 → 노드 `(402,149)`·`(652,109)`·`(902,109)` (드롭 좌표 그대로) · `manual:true`.
- 참고: 1차 구현에서 핸들을 `position:static` 으로 바꿨다가 r20 N23(도킹 위젯 체크박스 들여쓰기 ≤20px) 실패 → 절대 위치 유지 + 미정 위젯 스크롤 상자 패딩 보정으로 수정 후 전 회귀 통과.

#### 50.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — `main` 푸시 후 Pages 라이브 버전 `r17-20261230b` 확인.
- 배포 커밋: **`24f5472`** (`r31: 홈 프로젝트 추가 시 캔버스 노드 동시 생성 · 위젯(오늘·예정·미정) 행/제목 드래그 → 드롭 위치에 노드 · 노드/위젯 행 휴지통 삭제 · 자산 버전 r17-20261230b`).
- **SHA-256 로컬=라이브 일치 27 / 27**: `index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r31/r30/r29/r28/r27/r26/r22/r15/r17/r24/r23-selftest.html` (기록 `/workspace/downloads/r31-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r31_live_report.json`): `tests/r31-selftest.html` **24 / 24 통과**, 페이지 오류 0 · 버전 `['r17-20261230b']`.
  - 홈 `진행 중 프로젝트` `+` → `라이브 프로젝트` 제출 → `type=task · category=project` · 캔버스 노드 `(72,120)` · 카드·카운트 1·KPI 1 · 캔버스 전환 시 프로젝트 노드 DOM `(160,243) 340×124` 렌더 확인.
  - 실제 마우스로 오늘·예정·미정 위젯 제목 드래그 → 빈 캔버스 `(520,250)`·`(830,250)`·`(1130,250)` 드롭 → 노드 `(322,99)`·`(632,99)`·`(932,99)` (드롭 좌표 그대로) · 선택·퀵바 표시·위젯에서 제거 · `canvas.render()` 후에도 위치 유지.
  - 노드 인라인 `🗑` → `삭제하시겠습니까?` 모달 → 삭제 → 토스트 `실행 취소` → 항목·노드·DOM 복원 확인.
  - 위젯 행 hover 시 `✎`·`🗑` opacity 1 → `🗑` 클릭 → 즉시 삭제 + 토스트 `되돌리기` → 복원 확인.
- 라이브 캡처(`read_file` 확인): `browser/r31-LIVE-home-project-add.png`, `browser/r31-LIVE-canvas-project-node-dark.png`, `browser/r31-LIVE-canvas-drag-node-dark.png`, `browser/r31-LIVE-canvas-drag-3widgets-dark.png`, `browser/r31-LIVE-canvas-drag-3widgets-light.png`, `browser/r31-LIVE-node-delete-confirm.png`, `browser/r31-LIVE-node-deleted.png`, `browser/r31-LIVE-widget-row-hover-del.png`.

---

### 51. r32 — 독립 노드 자유 이동 · 제목 줄바꿈/auto-fit/축소 배율 · 노드·행 우클릭 메뉴(프로젝트/포스트잇 변환) · 연필 인라인 수정 · 예정 날짜 변경 · 캔버스 카드 목록 공존 · 홈 프로젝트 그리드/순서 · 기본 시드 보호

#### 51.1 요청 (제뉴님 제보·지시)
- `"왜 한번 놓은자리에서 못움직여"` — 캔버스에 꺼낸 독립 작업 노드를 다시 끌면 5차 03절 규칙으로 제자리로 튕겨 돌아감 → 자유 이동 허용.
- `"이렇게 잘려보이는 글을 어떢할거야"` — 한글 단어 중간 줄바꿈(`연/결해보기`, `감/마`), 좁은 노드 폭, 날짜 배지·도구 아이콘이 제목 폭을 깎음.
- `"그리고 배율 축소하니까 이따위로 보인다"` — 축소 배율에서 `계란이랑 김 (와마트)` 제목이 세로 1글자로 붕괴해 박스 밖으로 넘침.
- `"빼내왔어도 그 할일 목록에서 사라지는게 아니야"` — 위젯에서 캔버스로 꺼낸 작업이 목록에서 사라짐 → 목록·캔버스 양쪽 공존 + 상태 동기화.
- `"오른쪽 버튼 눌러서 얘를 프로젝트로 변경할건지도 기능 넣고"`, `"프로젝트 변환 포스트잇 변환 이런거 넣어"` — 노드 우클릭 컨텍스트 메뉴 + 프로젝트/일반 작업/포스트잇 변환.
- `"연필 누르면 뭐 이런게 떠? 걍 문구 수정인데?"` — ✎ 클릭 시 상세 패널 대신 그 자리 인라인 제목 수정.
- `"예정에서는 날짜눌러서 바꿀수 있게 하고"` — 예정 위젯 날짜 박스 클릭 → 날짜 변경.
- `"목록은 우클릭 눌러서 디데이설정? 마감일 설정 이런거 넣기"`, `"캔버스에서 할일들 우클릭 누르며 왜 작아져"` — 할 일 행 우클릭 메뉴(마감일 설정 등) + `.ws-item` 우클릭 시 위젯 배율 전환 차단.
- `"긜고 홈 진행중인 프로젝트 내부에서 프로젝트 순서 변경할수 잇게도 만들고. 그리고 3개만 넣을거면 저 넓이도 맞아야지"` — 홈 프로젝트 그리드 3개 가로 꽉 채우기 + 드래그 순서 변경.
- `"캔버스에서 정리 버튼도 바꿔"` — 미정 위젯 `캔버스에서 정리 →` 버튼 시인성 CTA 개선.
- `"갑자기 치과예약 운동 30분 이딴거 왜생김"` — 새 기기 기본 시드(demo)가 `#sync=` 원격 방에 합쳐짐.

#### 51.2 변경 파일과 구현
- `prototype/src/canvas.js`
  - 독립 노드 자유 이동: `onPointerUp` 의 `anyIndependent` 제자리 복귀 차단 블록 삭제 — 모든 이동 노드를 `store.moveNodes` 로 저장(`manual:true`). 다중 선택 이동에도 독립 노드 포함. 제목 글씨(`data-action="title"`)도 Shift/Ctrl 다중 선택에 참여.
  - 노드 렌더: 날짜 배지(`.compact-due`)를 head 에서 빼 제목 아래 메타 줄로, 도구 아이콘을 `.node-tools` 절대 위치 오버레이로 묶음, 편집 중 `.is-editing` 클래스(도구 숨김).
  - 노드 우클릭 메뉴(`#node-context-menu`): 프로젝트로 변환 / 일반 작업으로 변환 / 포스트잇으로 변환 / 할 일로 변환(메모) / 상세 편집 / 하위 작업 추가 / 위치 잠금·해제 / 삭제. 바깥 클릭·Esc 닫기.
  - 캔버스 위젯 행 우클릭 메뉴(`#ws-row-menu`): 마감일(D-day) 설정(오늘·내일·날짜 선택 input·날짜 지우기(미정)) · 이름 수정 · 중요 표시/해제 · 상세 편집 · 삭제. `.ws-item` contextmenu 는 `preventDefault+stopPropagation` 으로 위젯 배율 전환/위젯 메뉴 차단, `.ws-w-body` 우클릭 무시, root contextmenu 가드.
  - 연필 = 인라인: 노드 `data-action="edit"`·퀵바 `data-nqb="detail"` → `startTitleEdit`; 퀵바 `⋯` 에 `상세 편집`(`data-nqb="detail-full"`) 추가; 위젯 행 `edit` → `startWsRowRename`(인라인 입력 `.ws-item-rename`).
  - 예정 날짜 박스 `button[data-ws-date-box]` 클릭 → `#ws-date-pop` 팝오버 → 그룹 일괄 `dueAt` 변경(`beginBatch('예정 날짜 변경')`·Undo 토스트).
- `prototype/src/store.js`
  - `buildUnifiedLeftModel` 의 `cardItemIds` 제외 규칙 제거(캔버스 카드 작업이 오늘·예정·미정·홈 목록에 공존, 프로젝트 소속 제외 규칙 유지).
  - `convertNodeToProject` / `convertProjectToTask`(하위 있으면 안내 거부) / `convertNodeToSticky`(그 자리 연한 라임 포스트잇·제목/메모/체크리스트 → memo) / `reorderProjects`(settings.leftOrder).
  - Undo 스냅샷에 `settings.leftOrder` 포함.
- `prototype/src/home.js`
  - 홈 할 일 행 우클릭 메뉴(`#hm-row-menu`), 예정 날짜 박스 `button[data-hm-date-box]` → `.hm-date-pop`, 진행 중 프로젝트 카드 드래그 순서 변경(6px 임계·클릭 억제·Undo), 홈 프로젝트 정렬에 leftOrder 우선 적용.
- `prototype/src/sync.js`: `isUntouchedDemoSeedState` 추가 — 원격에 사용자 데이터가 있고 로컬이 미수정 기본 시드(demo/subtask·편집 없음·수동 배치 없음)면 합치지 않고 원격 채택(`apply`, `local-default-seed`).
- `prototype/src/app.js`: 우클릭 메뉴 `상세 편집` 클릭 직후 패널이 닫히지 않도록 문서 click 예외 추가.
- `prototype/styles.css` (r32 블록): `.node-title` keep-all/break-word, `.node` auto-fit(min 240~max 344 · 프로젝트 340~404), `.node-tools` 절대 오버레이(테마별 배경), `.compact-due` 메타 줄, zoom-far 도구/배지 숨김+한 줄 말줄임, `.is-editing` 도구 숨김, 컨텍스트 메뉴 추가 요소(칩·날짜 input·위험 색), `.date-edit-pop`, `.ws-item-rename`, 날짜 박스 hover, `.hm-proj-grid` auto-fit 1fr, `캔버스에서 정리 →` 3모드 CTA.
- 자산 버전 `r17-20261230b` → **`r17-20261230c`**.
- `prototype/tests/r32-selftest.html`(신규 61검사): A 자유 이동·Undo·잠금·다중(Shift)·편입 / B 한글 keep-all·auto-fit 폭·날짜 메타 줄·도구 오버레이·zoom 0.45/0.6 안정·자동 정렬 / C 노드·퀵바·위젯 행·홈 행 인라인 ✏️·상세 편집 / D 노드 우클릭 변환(프로젝트·일반 작업·포스트잇·하위 있는 프로젝트 거부)·Undo·닫기 / E 행 우클릭 마감일·이름·중요·상세·삭제·배율 차단 / F 예정 날짜 박스(캔버스·홈) 일괄 변경·Undo / G 홈 행 우클릭 / H 프로젝트 3개 가로 채움·드래그 순서·Undo·클릭 회귀 / I 3모드 대비·메뉴 화면 안 / J 동기화 시드 보호 / K 모바일 390px.
- `verification/run_static_checks.py` r32 검사 12개 추가(622개) · `verification/logic_tests.js` 시나리오 42(r32) 12검사 추가(792개) · r29/r30/r31 셀프테스트 기대값 갱신.

#### 51.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **792 / 792** · `run_static_checks.py` **622 / 622**(WCAG 대비 186/186) · `run_dom_smoke.py` **54 / 54**.
- 실브라우저 `tests/r32-selftest.html` **61 / 61** (페이지 오류 0) → `verification/r32_browser_report.json`.
- 회귀: `r17` 124 · `r20` 25 · `r21` 10 · `r22` 21 · `r23` 42 · `r24` 23 · `r25` 24 · `r26` 31 · `r27` 29 · `r28` 29 · `r29` 25 · `r30` 21 · `r31` 24 — 전부 통과(오류 0).
- 전수 QA(로컬): 다크·라이트·혼합 × 캔버스·홈·모바일 390 스크린샷 캡처, 노드/행/홈행 메뉴·날짜 팝오버·인라인 입력 모두 화면 안(inVp true), `.ws-item` 우클릭 시 위젯 폭·zoomLinked 불변, 페이지·콘솔·네트워크 오류 0.

#### 51.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — 라이브 자산 버전 `r17-20261230c` 확인.
- 배포 커밋: **`a213ec3`** (r32 코드·테스트) · **`d8b19a8`** (r32 셀프테스트 J1 import 경로 수정).
- **SHA-256 로컬=라이브 일치 28 / 28** (`index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r32·r31·r30·r29·r28·r27·r26·r22·r15·r17·r24·r23-selftest.html`, 기록 `/workspace/downloads/r32-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r32_live_report.json`): `tests/r32-selftest.html` **61 / 61**, 페이지 오류 0 · 실제 마우스 확인:
  - 독립 노드 드래그 `(360,380)→(500,310)` 유지(render 후 동일) · Undo `(360,380)` 복원.
  - 노드 우클릭 메뉴 → 프로젝트로 변환(category project · `.project-node`) → Undo(life) / 포스트잇 변환(`(360,80)` lime fromNote 메모=`뉴모토 뮤즈로 인스타 연결해보기`) → Undo.
  - 행 우클릭 메뉴 → 내일(`2026-12-31`) · 위젯 `zoomLinked=false`·폭 340 불변 / 예정 날짜 박스 → 그룹 2건 `2026-12-06` 일괄 변경 → Undo.
  - 노드 ✏️ 인라인 입력(상세 패널 닫힘) → Enter 저장.
  - 홈 프로젝트 3개 `268px×3` = 그리드 824 가로 채움 · 카드 드래그 순서 변경·leftOrder 저장 → Undo 복원 · `캔버스에서 정리 →` CTA 다크 #DBEAFE / 라이트·혼합 #EFF6FF·#1D4ED8 확인.
- 라이브 캡처: `browser/r32-LIVE-canvas-dark.png`, `r32-LIVE-node-freemove.png`, `r32-LIVE-zoom-045.png`, `r32-LIVE-node-menu-dark.png`, `r32-LIVE-converted-project.png`, `r32-LIVE-converted-sticky.png`, `r32-LIVE-row-menu-dark.png`, `r32-LIVE-date-pop-dark.png`, `r32-LIVE-inline-edit-dark.png`, `r32-LIVE-home-dark.png`, `r32-LIVE-home-after-project-drag.png`, `r32-LIVE-home-light.png`, `r32-LIVE-home-hybrid.png`, `r32-LIVE-hm-row-menu-dark.png` (QA: `r32-QA-*`).

---

### 52. r33 — 포스트잇 크기 조절 시 본문 영역 채움 · 입력 시 세로 자동 확장 · 축소 배율 하위 노드 겹침 0 · 최소 배율 10% · 제자리 `내부 정렬`(루트 고정)

#### 52.1 요청 (제뉴님 제보·지시)
- `"포스트잇 넓이 조절 왜이래/?"` — 카드(`.sticky`)를 세로로 키워도 안쪽 `<textarea class="sticky-note-text">` 는 4줄(`rows="4"`) 높이에 멈춰 아래 절반이 텅 비고, textarea 자체의 네이티브 `resize: vertical` 핸들이 카드 중간에 떠 있음.
- `"기본 포스트잇 글 쓴만큼 넓이는 알아서 늘어나게 해줘 세로로"` — 글을 입력해 현재 카드 높이를 넘치면 스크롤바 없이 쓴 만큼 세로로 자동 확장(수동으로 키운 높이는 유지) · 포커스/커서 유지 · 새로고침 후에도 유지.
- `"이거 축소하면 왜 겹쳐 보이지?"` — 체크리스트를 펼친 프로젝트 하위 노드 3개(`자연어`·`디자인`·`모바일 ui`)가 45%/25% 축소에서 위아래로 겹침. 원인: `zoom-far`(배율 < 60%) CSS 가 `.node-detail`(메모)·`.node-add-sub`(＋ 하위 작업)을 다시 노출해 노드 DOM 높이가 커지는데(예: 137→206px, 48→88px), 자동 정렬이 100%(`mid`, `.node-detail: none`)에서 잰 작은 `sizes` 로 좌표를 잡아 두었기 때문.
- `"그리고 제일 줄인게 이거야..? 프로젝트 많으면 어떡해? 다 안보일듯"` — 최소 축소 배율이 25% 에 묶여 있어 프로젝트가 많으면 한 화면에 들어오지 않음 → 하한 10%.
- `"자동정렬이랑. 내가 배치한 그 위치에서 내부 선들만 잘 정렬하는 정렬도 만들고픈데… 자동정렬하면 내가 큰 틀 위치 배치한것도 옮겨져서 그럼"` — 루트(큰 틀) 위치는 그대로 두고 하위 트리·연결선만 정리하는 **`내부 정렬`** 신규.
- `"내부 정렬을 왼쪽에"` / 버튼 이름 확정: 기존 전체 재배치 = **`전체 정렬`**, 신규 = **`내부 정렬`**.

#### 52.2 변경 파일과 구현
- `prototype/styles.css`
  - `.sticky-body` 두 규칙 모두 `flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column;` — 카드의 남은 높이를 전부 채움(체크리스트 `.sticky-list` 도 동일).
  - `.sticky-note-text`: `flex: 1 1 auto; width: 100%; height: 100%; box-sizing: border-box; min-height: 72px; max-height: none; resize: none; overflow-y: auto; overflow-x: hidden;` — 카드 높이를 끝까지 채우고 네이티브 리사이즈 핸들 제거(포스트잇 자체 8방향 `.sticky-resize` 핸들만).
- `prototype/src/canvas.js`
  - r33 포스트잇: `stickyTextOverflowPx` · `growStickyTextToFit(elSt, stickyId)` — `scrollHeight > clientHeight` 면 넘치는 만큼(ceil) 카드 높이를 늘리고 `style.height` 즉시 반영·`is-auto-h` 제거·`stickySizes` 갱신·상태에는 `store.resizeSticky(..., { defer: true, checkpoint: false, label: '메모 높이 자동 확장' })` 로 조용히 반영(줄이지 않음 · 수동 높이 유지). `input` 핸들러에서 즉시 호출, `renderStickies` 에서 초기/재렌더 시에도 호출하고 렌더 뒤 `setTimeout 0` 으로 한 번만 저장(emit → 재렌더되어도 이제 넘침이 없어 멈춤).
  - `renderStickies`: 입력 중 디바운스 저장으로 재렌더되어도 textarea 포커스·커서(`selectionStart/End/Direction`)·`scrollTop` 을 복원(`keepFocus`). (기존에는 450ms 디바운스 저장 때 포커스가 body 로 날아갔음 — r33 에서 수정.)
  - `autoFitSticky`: textarea 는 `offsetHeight`(늘어난 flex 영역) 대신 `stickyTextNaturalHeight`(복제 textarea 로 잰 내용 자연 높이, `rows="4"` 4줄 기본 높이 보장)로 계산하고 텍스트 포스트잇은 `autoH:false` 로 고정. 체크리스트는 기존 `autoH:true` 유지.
  - 겹침 근본 해결: `layoutSizes`(노드별 `far`·`mid`·현재 표시 중 최대 크기) + `midSizes` 를 `renderNodes` 끝 `measureLayoutSizes()` 에서 측정(클래스만 잠시 토글해 3회 측정, 페인트 없음) → 자동 정렬·리플로우·붙여넣기 등 **모든 레이아웃 호출의 `sizes` 를 `layoutSizesObj()` 로 교체**(`sizes` 는 포트·연결선용 live 크기 유지). `applyViewTransform`·`measureSizesFromDom` 은 그대로.
  - 축소 배율 겹침 자동 정리: `scheduleSiblingOverlapFix()` → rAF `fixSiblingOverlapsAtFar()` — `zoom < 0.6`(far)일 때 `parent_child` 형제 노드가 live 높이로 세로 겹침(가로 겹침 포함)이면, `midSizes` 기준으로는 안 겹치는(즉 배율 때문에 새로 생긴) 쌍만 아래 형제+하위 트리를 최소 `GAP = 16px` 만큼 아래로 밀어 `store.moveNodes(..., { manual:false, label: '축소 배율 겹침 정리' })`. 100% 에서도 겹치는(사용자가 일부러 겹쳐 둔) 쌍·잠긴 노드는 건드리지 않음.
  - 최소 배율: `ZOOM_MIN = 0.10`(줌 버튼·휠·핀치 공통), `fitView` 하한을 `ZOOM_MIN` 으로(기존 `Math.max(ZOOM_MIN, 0.55)` 제거).
  - 신규 `api.alignSubtreesInPlace(opts)` — `store.alignSubtreesInPlace` 호출 후 변화 있으면 `render()`, 토스트 `내부 정렬: 하위 노드 N개 정돈 — 루트 위치는 그대로`(실행 취소 1회 = Undo).
  - 빈 캔버스 우클릭 메뉴: `▤ 내부 정렬`(align-inner, title `루트 위치는 그대로 두고 하위 노드·선만 정리`) → `▦ 전체 정렬`(auto-arrange, title `큰 틀 위치까지 캔버스 전체 정리`) 순서. 전체 정렬 토스트 문구 `전체 정렬: …` / `전체 정렬을 되돌렸어요.` 로 통일.
- `prototype/src/store.js`
  - `computePinchView` 기본 `zoomMin` 0.10.
  - 신규 `computeInPlaceLayout(state, layout)` — `parent_child` 트리의 루트(부모 없는 노드 중 자식 보유) 좌표는 그대로 두고, 하위·손자(잠긴 노드·잠긴 조상 아래는 제외)만 ① 깊이별 오른쪽 열(`colX[d] = 이전 열 최대 오른쪽 + gapX(72)`) ② 세로 티디 트리(잎은 위→아래 `gapY=28`, 부모는 자식 중앙) ③ 루트 세로 중앙 맞춤 ④ 루트·잠금·트리 밖 노드 장애물/같은 열 겹침 회피(최소 16~28px, 10패스). `archived/cancelled`·접힌 조상 아래 노드는 제외.
  - 신규 `store.alignSubtreesInPlace(layout)` — 1커밋(`{ label: '제자리 내부 정렬' }`, Undo 1회), 이동 노드 `manual:false`, 부착 포스트잇 함께 이동. `autoArrange` 커밋 라벨 `자동 정렬` → `전체 정렬`.
- `prototype/index.html`: 캔버스 툴바 `정리` 그룹에 `#btn-align-inner` **`내부 정렬`**(title `내부 정렬 — 루트 위치는 그대로 두고 하위 노드·선만 정리`) → `#btn-auto-arrange` **`전체 정렬`**(title `전체 정렬 — 큰 틀 위치까지 캔버스 전체 정리 (계층 관계 유지 · 잠금 요소 보존 · 줌 유지)`) 순서. 선택 바 `선택 정렬` title 문구 정리.
- `prototype/src/app.js`: `#btn-align-inner` 클릭 → `canvas.alignSubtreesInPlace()`.
- 자산 버전 `r17-20261230c` → **`r17-20261230d`**(index.html + src 10개 + r29 셀프테스트 import).
- `prototype/tests/r33-selftest.html`(신규 41검사): A 본문 채움·resize none·8방향 핸들·가로/세로 리사이즈·실제 남쪽 핸들 드래그 / B 다크·라이트·혼합 3모드 + 축소 0.45·0.6·1 / C 체크리스트 호환 / D autoFit 더블클릭(긴 글·짧은 글) / E 입력 시 세로 자동 확장·포커스/커서 유지·수동 높이 유지·초기 렌더 확장·체크리스트 불변 / G 새로고침 후 높이 유지 / H 축소 배율(100·70·60·55·45·25·10%) world·screen 겹침 0 + 예전 배치 자동 정리 / I 10% 하한(setZoom·zoomBy·휠·핀치·fit 16 프로젝트) / J 툴바·우클릭 메뉴 순서/문구 + 내부 정렬(루트 불변·열 정렬·겹침 0·Undo·잠금 유지).
- `verification/logic_tests.js` 시나리오 43(r33, 9검사: computeInPlaceLayout·alignSubtreesInPlace·Undo·잠금·핀치 10%) · `verification/run_static_checks.py` r33 검사 10개 추가(631개) · fitView 최소 55% 검사 갱신 · `r10-drag-selftest.html` 핀치 하한 10% · `v2-selftest.html` F3 우클릭 메뉴 6종(내부 정렬이 전체 정렬보다 먼저).

#### 52.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **801 / 801** · `run_static_checks.py` **631 / 631**(WCAG 대비 186/186) · `run_dom_smoke.py` **54 / 54**.
- 실브라우저 `tests/r33-selftest.html` **41 / 41** (페이지 오류 0) → `verification/r33_browser_report.json`.
- 회귀: `r17` 124 · `r20` 25 · `r21` 10 · `r22` 21 · `r23` 42 · `r24` 23 · `r25` 24 · `r26` 31 · `r27` 29 · `r28` 29 · `r29` 25 · `r30` 21 · `r31` 24 · `r32` 61 — 전부 통과(오류 0).
- 로컬 QA 캡처: `browser/r33-QA-sticky-340-dark.png`·`-light`·`-hybrid`, `r33-QA-sticky-autogrow.png`(417px·scroll=client=371), `r33-QA-overlap-100/55/25.png`, `r33-QA-zoom-10.png`, `r33-QA-inner-align-after.png`, `r33-QA-context-menu.png`, `r33-QA-fit-many-projects.png`.

#### 52.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — 라이브 자산 버전 `r17-20261230d` 확인.
- 배포 커밋: **`0d7079a`** (r33 코드·테스트·리포트) · 본 문서 커밋(문서·라이브 기록).
- **SHA-256 로컬=라이브 일치 29 / 29** (`index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`src/*.js` 12개·`tests/r33·r32·r31·r30·r29·r28·r27·r26·r22·r15·r17·r24·r23-selftest.html`, 기록 `/workspace/downloads/r33-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r33_live_report.json`): `tests/r33-selftest.html` **41 / 41**, 페이지 오류 0 · 실제 조작 확인:
  - 텍스트 포스트잇 `height 340` → `.sticky-note-text` **294px** · 아래 빈틈 13px · `resize: none` · `max-height: none`.
  - 실제 키보드 입력(8줄) → 카드 기본 높이(133px)에서 **234px** 로 자동 확장 · **scrollHeight 188 = clientHeight 188**(스크롤 잘림 0) · 포커스·커서(104) 유지 · 디바운스 저장 후 `st.h 234 · autoH false · memo 104자` · 재렌더 뒤에도 포커스 유지.
  - 프로젝트 하위 3노드(`자연어`·`디자인`·`모바일 ui`, 체크리스트 펼침) — 전체 정렬 후 70%·55%·45%·25%·10% 모두 **겹침 0**.
  - `#btn-align-inner` 클릭 → 루트 `(640,430)` 불변 · 하위 3개 `x=1052` 같은 열 `y=192/426/660` · 겹침 0 → Undo 시 원래 흩어진 좌표 복원.
  - 툴바 `내부 정렬` → `전체 정렬` 순서 · 우클릭 메뉴 `새 작업·새 프로젝트·새 포스트잇·붙여넣기·내부 정렬·전체 정렬` 순서 · 툴팁 문구 확인.
  - `setZoom(0.05)` → **10%** 고정 · 16개 프로젝트 `fitView()` → **29%** 한 화면 · 페이지·콘솔 오류 0.
- 라이브 캡처: `browser/r33-LIVE-sticky-340-dark.png`·`-light`·`-hybrid`, `r33-LIVE-sticky-autogrow.png`, `r33-LIVE-sticky-autogrow-saved.png`, `r33-LIVE-overlap-100.png`, `r33-LIVE-overlap-045.png`, `r33-LIVE-overlap-010.png`, `r33-LIVE-inner-align.png`, `r33-LIVE-inner-align-clear.png`, `r33-LIVE-context-menu.png`, `r33-LIVE-fit-many-projects.png`.

---

### 53. r34 — 홈 프로젝트 카드 호버·우클릭 이름 수정/삭제 · 다크 확인 필요 배너·로고 밝기 · 접힌 포스트잇 첫 줄 요약 · 빠른 추가 폼 정렬/입력칸 비움 · 예정 날짜 박스 네이티브 픽커 · 캔버스 미정 하단 빠른 추가 제거

#### 53.1 요청 (제뉴님 제보·지시)
- `"홈화면에 진행중이 프로젝트에 이거 프로젝트 삭제하는 기능이 없네"`, `"이거 누르면 바로 노드 넘어가서 삭제할수도 없음"` — 홈 `진행 중 프로젝트` 카드에 이름 수정·삭제 액션이 없고 카드를 누르면 곧장 캔버스 노드로 이동해 삭제할 수 없음.
- `"확인필요 알림 너무 어두워서 안ㅂ노이고"` — 다크모드 `확인 필요` 알림 배너(`#today-alert`)가 배경과 비슷해 묻힘.
- `"피플랜 로고 색 너무 어두워서 안보여 더 밝은 팔아으로"` — 다크 상단 바 `P.Plan` 로고 심볼이 어둡게 묻힘.
- `"포스트잇 접으면 왜 빈메모라고 떠?"` — 본문이 있는 텍스트 메모 포스트잇을 접으면 `빈 메모`로 표시.
- `"노드에서 이거 추가 누르면 이따위로 할거야?"` — 캔버스 `예정` 위젯 `+` 빠른 추가 폼에서 `✕` 닫기 버튼만 다음 줄로 떨어짐(홈 예정 폼도 동일 위험).
- `"날짜버튼 두번이나 나와야해?"` — 예정 날짜 박스 클릭 → `예정 날짜 변경` 팝오버 → 그 안의 날짜 입력을 다시 눌러야 달력이 열려 두 번 클릭.
- `"추가하면 이런식으로 되네?수정해"` — 빠른 추가 제출 후에도 입력칸에 방금 쓴 글자가 남음.
- `"그리고 미정만 왜 빠른추가가 있어?"` — 캔버스 `미정` 위젯에만 하단 점선 `＋ 빠른 추가` 버튼이 남아 있음.

#### 53.2 변경 파일과 구현
- `prototype/src/home.js`
  - 진행 중 프로젝트 카드: `<button>` → `<div class="hm-proj-card" role="button" tabindex="0" data-hm-act="project-open">` + `.hm-proj-row`(좌측 `.hm-proj-main`: 아이콘·이름·0%·진행바·메타 / 우측 `.hm-proj-acts`: `✏️ .hm-proj-edit[data-hm-proj-act="rename"]` · `🗑️ .hm-proj-del[data-hm-proj-act="delete"]`).
  - `startHomeProjRename(id)` / `attachProjRename(inp,id)` — `.hm-proj-name`을 `.hm-proj-rename` 입력칸으로 교체, Enter 저장(제목 수정 + 되돌리기 토스트)·Escape 취소·blur 저장. `e.stopPropagation()`으로 카드 클릭(캔버스 이동) 차단.
  - `deleteHomeProject(id)` — 하위 작업 없으면 즉시 삭제 + `되돌리기` 토스트(Undo 1회). 하위 작업 있으면 `ui.confirm` 모달(`프로젝트를 삭제할까요?` · `‘X’ 프로젝트와 하위 N개를 함께 삭제… 되돌리기/Ctrl+Z 복원`) 후 `withDescendants` 삭제 + Undo. `app.js` createHome ui에 `confirm: openConfirm` 전달.
  - `showHomeProjMenu(projId,x,y)` / `hideHmProjMenu()` — 카드 우클릭 메뉴(`#hm-proj-menu`): `캔버스에서 보기` · `이름 수정` · `삭제`(바깥 클릭·Esc 닫기, 행 메뉴와 상호 배타). 키보드 Enter/Space로 카드 열기.
  - 홈 `예정` 등 빠른 추가 제출: 초안(`hmQuick.draft=''`)·DOM `.value=''` 즉시 비우고 빈 입력칸 유지(실패 시 복원).
  - 홈 예정 날짜 박스 클릭 → `openHomeDatePicker(boxEl,dateStr)`: 중간 팝오버 없이 `.hm-date-native`(`<input type=date>`)를 날짜 박스 아래 앵커하고 `showPicker()` 즉시 호출, `change` 즉시 그룹 일괄 변경 + Undo 토스트. `showPicker` 미지원/차단 시 기존 `openHomeDatePop` 팝오버 폴백.
- `prototype/src/canvas.js`
  - `stickyCollapsedSummary(view, items)` — 접힌 포스트잇 요약: 체크리스트는 첫 번째 비어 있지 않은 항목 + `N개 항목`, 텍스트 메모는 `textMemo(it.memo)` → `view.text` → `noteTitle` → `title` 순으로 첫 번째 비어 있지 않은 줄(공백 trim, 앞 빈 줄 건너뜀, 자리표시자·기본 제목 제외). 정말 비었을 때만 `빈 메모`. 텍스트 메모에 잘못 붙던 `0개 항목` 배지 제거.
  - `openWsDatePicker(boxEl,dateStr)` / `hideWsDatePick()` — 캔버스 예정 날짜 박스도 `.ws-date-native` + `showPicker()` 즉시 호출, `change` 즉시 `applyWsDateGroupChange`(실행 취소 토스트), 미지원/차단 시 `openWsDatePop` 폴백. `wsDatePickEl` 바깥 포인터다운·Esc 정리.
  - `wsQuickSubmit`: 제출 직후 `wsForm.draft=''`·DOM `.value=''` 즉시 비우고 빈 입력칸 유지(실패 시 복원).
  - 캔버스 `미정` 위젯 하단 `＋ 빠른 추가`(`addMore` 버튼) 제거 — 오늘·예정·미정 모두 헤더 `+` 버튼으로 통일(홈 미정 `캔버스에서 정리 →` 유지).
- `prototype/src/app.js`: 홈 ui에 `confirm: openConfirm` · 레거시 tv 빠른 추가 제출 시 `inp.value=''`.
- `prototype/assets/pplan-icon-bright.svg`(신규): 다크모드용 밝은 로고 — 심볼 `#60A5FA`, 눈 `#0B1220`(대비 8.0:1). 다크 `.topbar .brand-logo`에만 `content: url("./assets/pplan-icon-bright.svg")` 교체, 라이트·혼합은 기존 `#2563EB`(혼합은 흰 칩) 유지.
- `prototype/styles.css` (r34 블록): `.hm-proj-row/.hm-proj-main/.hm-proj-acts` 우측 열(이름·0%·진행바·메타와 겹침 0) · 호버/`:focus-within`/터치 노출 · `.hm-proj-rename` · `.date-native-pick` · 다크 `#today-alert` 배경 `#223047`·테두리 `rgba(96,165,250,0.4)`·태그 `#DBEAFE`/`#2B4166`·안내문 `#E2E8F0`·알림함 `#93C5FD`·본문 `#F1F5F9` · 빠른 추가 폼 `flex-wrap: nowrap` + 예정 2행 그리드(`"input input cancel" / "date date submit"`) + `✕` 우측 정렬(`justify-self: end`).
- 자산 버전 `r17-20261230d` → **`r17-20261230e`**(index.html + src 10개 + r29/r33 셀프테스트 import).
- `prototype/tests/r34-selftest.html`(신규 66검사): A 프로젝트 카드 호버/포커스 액션·겹침 0·인라인 수정/저장/취소/Undo·즉시 삭제/확인 모달/Undo·본체 클릭 회귀·3모드 대비 / B 우클릭 메뉴 3종·Esc/바깥 클릭·보기·삭제 안전 규칙 / C 다크 알림 배너(빈 상태·알림 있음·펼침)·라이트·혼합 회귀 / D 다크 로고 교체·밝은 SVG 대비·라이트/혼합 원본 유지 / E 접힌 포스트잇(앞 빈 줄·체크리스트·빈 메모·들여쓰기·펼침/접힘) / F 캔버스·홈 빠른 추가 폼 한 줄·2행 정렬·좁은 폭·미정 하단 제거·3모드 대비 / G 날짜 박스 클릭 즉시 네이티브 date+showPicker·위치·change/Undo·Esc·폴백 팝오버·홈 / H 오늘·예정·미정 캔버스·홈 제출 후 입력칸 `value=""`·연속 추가.
- 기존 테스트 갱신: `r26` B5(캔버스 미정 하단 빠른 추가 제거·헤더 + 유지) · `r32` F2/F3/F5(날짜 박스 즉시 네이티브 date 픽커 흐름) · `r27` A3/I1·`r28` A3(다크 알림 배너 #223047/#DBEAFE) · `r30` A5/A5b(제출 후 빈 입력칸 유지) · `r12` B7/B8(미정 헤더 + 경로).
- `verification/run_static_checks.py` r34 검사 11개 + WCAG 대비 8쌍 추가(650개 · 대비 194/194) · r29 기존 테스트 기대값 검사 갱신.

#### 53.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **801 / 801** · `run_static_checks.py` **650 / 650**(WCAG 대비 194/194) · `run_dom_smoke.py` **54 / 54**.
- 실브라우저 `tests/r34-selftest.html` **66 / 66** (페이지 오류 0) → `verification/r34_browser_report.json`.
- 회귀: `r17` 124 · `r20` 25 · `r21` 10 · `r22` 21 · `r23` 42 · `r24` 23 · `r25` 24 · `r26` 31 · `r27` 29 · `r28` 29 · `r29` 25 · `r30` 22 · `r31` 24 · `r32` 61 · `r33` 41 — 전부 통과(오류 0).
- 로컬 QA 캡처(`browser/r34-QA-*`): `home-dark`, `home-dark-hover-project`, `home-dark-project-menu`, `home-dark-sched-form`, `home-light`, `home-hybrid`, `canvas-dark-collapsed-sticky`, `canvas-dark-sched-form`, `canvas-dark-date-native`.

#### 53.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — Pages `built` · 라이브 자산 버전 `r17-20261230e` 확인.
- 배포 커밋: **`53be008`** (r34 코드·테스트·리포트) · 본 문서 커밋(문서·라이브 기록).
- **SHA-256 로컬=라이브 일치 31 / 31** (`index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon.svg`·`assets/pplan-icon-bright.svg`·`src/*.js` 12개·`tests/r34·r33·r32·r31·r30·r29·r28·r27·r26·r22·r15·r17·r24·r23-selftest.html`, 기록 `/workspace/downloads/r34-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r34_live_report.json`): `tests/r34-selftest.html` **66 / 66**, 페이지 오류 0 · 실제 마우스 확인:
  - 프로젝트 카드 hover → ✏️·🗑️ `opacity 1` → ✏️ 클릭 인라인 입력 포커스 → `온누리랩 리뉴얼` Enter 저장(`view=today` 유지) → 토스트 되돌리기 원복.
  - 카드 우클릭 → `캔버스에서 보기 / 이름 수정 / 삭제` · 하위 3개 프로젝트 삭제 → 확인 모달 `‘연말정산 체크’ 프로젝트와 하위 작업 3개를 함께 삭제…` → 취소 유지 · 혼자 프로젝트 🗑️ 즉시 삭제 + 토스트 되돌리기 복원.
  - 다크 `#today-alert` `rgb(34,48,71)` · `is-glow-required` 테두리 `rgba(59,130,246,0.83)` · 배지 `#DBEAFE`/`#1F3A63` · 본문 `#F1F5F9`(대비 12.1) · 로고 `content=pplan-icon-bright.svg`(라이트/혼합은 원본).
  - 예정 날짜 박스 실제 클릭 → `.ws-date-native`(`type=date` · 값 `2026-12-31` · 포커스 · `.ws-date-pop` 없음) · 날짜 `2027-01-08` 선택 → 같은 날짜 2건만 변경 + `실행 취소` 토스트 → Undo 원복 · 홈도 동일(`2027-01-09` → 2건 변경).
  - 캔버스 미정 `bottomQuickAdd=false`·`headPlus=true` · 빠른 추가 제출(홈 예정/캔버스 오늘/예정) 후 입력칸 `""` · 생성 확인 · 접힌 포스트잇 `preview="중소기업 취업자 소득세 감면"`(`빈 메모` 아님).
- 라이브 캡처: `browser/r34-LIVE-home-dark.png`, `r34-LIVE-home-dark-hover-project.png`, `r34-LIVE-home-dark-project-menu.png`, `r34-LIVE-home-renamed.png`, `r34-LIVE-home-project-delete-confirm.png`, `r34-LIVE-home-dark-sched-form.png`, `r34-LIVE-home-light.png`, `r34-LIVE-home-hybrid.png`, `r34-LIVE-canvas-dark-collapsed-sticky.png`, `r34-LIVE-canvas-dark-sched-form.png`, `r34-LIVE-canvas-dark-date-native.png`, `r34-LIVE-canvas-date-changed.png`, `r34-LIVE-home-date-changed.png`.

---

### 54. r35 — 위젯 빠른 추가 제출 즉시 닫힘 · 슬림 인라인 입력창 · 하단 잘림 자동 보정 · 오늘 위젯 내부 진행률/완료 제거

#### 54.1 요청 (제뉴님 스크린샷 + 지시)
- 캔버스 `오늘` 위젯 스크린샷과 함께 `"추가 후 입력창이 계속 열려 있지 않고 즉시 닫히기"`, `"추가된 항목(ㅇㄱㅇㄱ)이 위젯 아래에서 잘리지 않고 위젯 높이가 자동 맞춤"`, `"+ 입력창 디자인 자체도 더 깔끔한 스타일로 개선"` — `"둘다 그렇게 바꿔"`.
- `"그리고 오늘만 위에 공간이 너무 남는듯"`, `"이런건 좀 알아서 바꾸자"` → 이어서 `"ㅇㅇ 오늘 목록 안에 진행률이랑 완료는 따로 안보여줘도 될듯"`.
  - 홈·캔버스 `오늘` 위젯 내부의 `완료 N/M` 줄과 진행 바 제거, `예정`·`미정`처럼 헤더 바로 아래에서 첫 할 일 줄 시작(홈 최상단 `오늘 진행률` 히어로 카드는 유지).

#### 54.2 변경 파일과 구현
- `prototype/src/canvas.js`
  - `wsQuickSubmit`: 항목 추가 성공 시 `wsForm = null; renderWidgets();` — 입력창 즉시 닫힘(실패 시 초안 복원 유지). `add/quick-add` 핸들러에서 `wsGrowKey = key`.
  - `오늘` 위젯: `.ws-today-progress`(완료 N/M + 진행 바) 생성 제거 — 헤더 아래 첫 자식이 `.ws-list`.
  - `fitWsWidgetsInViewport()` (renderWidgets 끝 rAF): 화면 고정 위젯이 레이어 밖으로 넘치면 `style.top`을 올려 화면 안에 맞추고, 뷰포트보다 길면 `maxHeight`+`is-vscroll`로 본문만 스크롤. 상태 저장은 **항목 수가 늘어난 위젯·빠른 추가 폼이 열린 위젯·`wsGrowKey`** 일 때만 `setWidgetState({x,y},{history:false, silent:true})` (재렌더 없음 → `ws-focus-glow`·`캔버스에서 정리 →` 배치 불변 유지). 수동 높이(`autoH:false`) 위젯은 폼 열기/항목 추가 시 내용 높이까지 자동 확장(`h`, silent).
- `prototype/src/home.js`
  - `quickSubmit`: 성공 시 `hmQuick = null; render();` — 입력창 즉시 닫힘.
  - `오늘` 위젯: `.hm-progress-row`(진행 바 + `완료 N/M`) 제거.
- `prototype/styles.css` (r35 블록): 슬림 인라인 입력 바 — 입력칸 32px·radius 10px·`rgba(15,23,42,0.34)` 배경·은은한 포커스 보더+링(`rgba(96,165,250,.6)` / `0 0 0 2px rgba(96,165,250,.14)`), `추가` 칩 28px `#2A4266`/`#DBEAFE`(라이트 `#E4EEFD`/`#1D4ED8`), `✕` 고스트 26×28, 예정 2행 그리드 유지. `is-vscroll` 본문 스크롤.
- 자산 버전 `r17-20261230e` → **`r17-20261230f`** (index.html + src 10개 + r29/r33 셀프테스트 import).
- `prototype/tests/r35-selftest.html`(신규 21검사): A 캔버스(오늘 내부 진행/완료 없음·첫 줄 오프셋·슬림 바·포커스 링·Enter 즉시 닫힘·4번째 줄 잘림 없음·예정 2행·좁은 폭·예정/미정 닫힘·1440×700 짧은 화면 자동 이동·수동 높이 자동 확장) / B 홈(오늘 상단 정리·첫 줄 오프셋·히어로 유지·슬림 바·제출 닫힘·예정/미정/프로젝트 닫힘·3모드 대비 ≥4.5).
- 기존 테스트 갱신: `r34` F12(칩 실제 글자 대비 `ratioOf`), H7(닫힌 폼을 + 로 다시 열어 연속 추가) · `r30` A5(제출 후 폼 닫힘) · `r12` B2/B3 · `r15` 6-5 · `r16` B4(오늘 위젯 내부 진행/완료 없음).
- `verification/run_static_checks.py`: r35 검사 6개 + WCAG 대비 9쌍 추가(664개 · 대비 203/203), 버전 검사 `r17-20261230f`.

#### 54.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **801 / 801** · `run_static_checks.py` **664 / 664**(대비 203/203) · `run_dom_smoke.py` **54 / 54**.
- `tests/r35-selftest.html` **21 / 21**(오류 0) · `r34` 66 · `r30` 22 · `r26` 31 · `r17` 124 · `r20` 25 · `r22` 21 · `r23` 42 · `r24` 23 · `r25` 24 · `r27` 29 · `r28` 29 · `r29` 25 · `r31` 24 · `r32` 61 · `r33` 41 — 통과.
- 로컬 QA 캡처(`browser/r35-QA-*`): canvas·home × dark/light/hybrid `-form`/`-after`, canvas `-sched-form`.

#### 54.4 배포
- 운영: `https://nyunyu004.github.io/life-os-v3/prototype/` — Pages `built` · 라이브 자산 버전 `r17-20261230f` 확인.
- 배포 커밋: **`e0e8fa5`** (r35 코드·테스트) · 후속 커밋(리포트·문서).
- **SHA-256 로컬=라이브 일치 25 / 25** (`index.html`·`styles.css`·`favicon.svg`·`assets/pplan-icon*.svg`·`src/*.js` 12개·`tests/r35·r34·r33·r32·r31·r30·r29·r26-selftest.html`, 기록 `/workspace/downloads/r35-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r35_live_report.json`): `tests/r35-selftest.html` **21 / 21** · `r34-selftest.html` **66 / 66** · 페이지 오류 0.
  - 캔버스 오늘 `+` → `ㅇㄱㅇㄱ` Enter → 입력창 닫힘(`form=false`) · 4줄 표시 · `bodyScroll 184 = bodyClient 184` · 마지막 줄 bottom 785 ≤ 위젯 bottom 798 ≤ 레이어 bottom 900.
  - 홈 오늘: 헤더 `오늘 5`(내부 진행/완료 요소 없음) · 첫 줄 오프셋 10px = 예정 10px · 최상단 히어로 `0% 오늘 진행률 0 / 5 완료` 유지 · 제출 후 입력창 닫힘.
- 라이브 캡처: `browser/r35-LIVE-canvas-dark-form.png`, `r35-LIVE-canvas-dark-after.png`, `r35-LIVE-canvas-light-form.png`, `r35-LIVE-canvas-hybrid-form.png`, `r35-LIVE-home-dark-form.png`, `r35-LIVE-home-dark-after.png`, `r35-LIVE-home-light-form.png`, `r35-LIVE-home-hybrid-form.png`.

---

### 55. r36 — 집중 도구 타이머: 숫자 직접 입력 · 링 안 재생/일시정지 · 링 밖 초기화 (PR #24 통합)

#### 55.1 요청
- 외부(Codex) PR #24(`codex/timer-inline-edit-r36`, `39c4edf`)를 이어받아 검증·병합·운영 배포. 숫자 직접 입력, 링 안 재생·일시정지, 링 밖 초기화.

#### 55.2 변경
- PR #24 병합(`a47d3c8`) 후 보정 커밋(`9262605`):
  - `prototype/src/timewidgets.js`: `twParseTimerInput`(숫자=분 · 분:초) · `twSetTimerSeconds`(1초~180분) · `twTimerDurationLabel`(45초/1분 30초/30분 완료 안내) · 입력칸 `inputmode=numeric`·`enterkeyhint=done`.
  - `prototype/src/canvas.js`·`home.js`: PR이 넣은 `unfreezeFocus*` 조기 반환 제거 — r21/r35 수동 높이 자동 맞춤 유지. 캔버스 위젯 타이머 버튼·입력칸에서 드래그 시작 차단.
  - `prototype/styles.css` r36 블록: 링 164·스트로크 6 · 입력/재생/초기화 44px · 미니/컴팩트 136 · 라이트·혼합 대비 보정(#2563EB/#60A5FA) · 좁은 폭(≤268/≤228)에서 초기화 버튼 카드 밖 넘침 방지 · `tabular-nums` 유지. 별도 `timer-r36.css`는 styles.css로 통합·삭제.
  - 자산 버전 `r17-20261230g` (index.html + src 10개 + r29/r33 셀프테스트 import).
- 테스트 갱신: `r17`(D1·D1b~D1d·D5·K4·K6), `r20`(N4·N6·N15·N16), `r21`(R3 높이 ≈292), 신규 `tests/r36-selftest.html`(32검사), `verification/timer_logic_r36.mjs` 확장, `run_static_checks.py` r36 검사·대비 9쌍.

#### 55.3 검증
- `run_logic_tests.py` 801/801 · `run_dom_smoke.py` 54/54 · `run_static_checks.py` 679/679(대비 212/212) · `timer_logic_r36.mjs` PASS.
- 실브라우저(로컬 Headless Chromium): `r36` **33/33** · 회귀 `r35` 21 · `r34` 66 · `r33` 41 · `r32` 61 · `r31` 24 · `r30` 22 · `r29` 25 · `r28` 29 · `r27` 29 · `r26` 31 · `r25` 24 · `r24` 23 · `r23` 42 · `r22` 21 · `r21` 10 · `r20` 25 · `r17` 125 — 전부 통과(오류 0). (`verification/r36_browser_report.json`)
- PC 1440×900 + iPad 1024×768(홈 레일 188px → 컨테이너 쿼리로 링 136 컴팩트) + iPad 768×1024(모바일 뷰) · 다크/라이트/혼합 3모드 대비 확인.

#### 55.4 배포
- PR #24 **MERGED** (`a47d3c8`), `main` `9262605` 푸시 · Pages `built` · 라이브 자산 버전 `r17-20261230g`.
- **SHA-256 로컬=라이브 일치 35 / 35** (`/workspace/downloads/r36-live-sha256.txt`·`.json`).
- 운영 라이브 실브라우저(`verification/r36_live_report.json`): `r36-selftest` **33/33** · `r35-selftest` 21/21 · 페이지 오류 0.
  - 실마우스: 숫자 클릭 → 입력칸 `30:00` → `15` Enter → `15:00` → 재생 → `14:59`·aria "일시정지" → 링 밖 초기화 → `15:00`.
- 라이브 캡처: `browser/r36-LIVE-home-dark.png`, `r36-LIVE-home-dark-input.png`, `r36-LIVE-home-dark-running.png`, `r36-LIVE-home-light.png`, `r36-LIVE-home-hybrid.png`, `r36-LIVE-canvas-dark.png`.

---

### 56. r37 — 내부 정렬 v2(클러스터·포스트잇 겹침 0) · 하단 도킹 꽉 채움/내부 스크롤 · 타이머 링 광학 중앙

#### 56.1 사용자 제보
- iPad 45% 배율 `내부 정렬` 후: `Ewrr`·`연말정산 체크` 프로젝트가 붙고, `연말정산 체크`에 연결된 긴 포스트잇 2장이 하위 작업(`월세 세액 공제`·`병원 보험금`)을 덮음. `Ewrr` 빈 포스트잇 연결선도 어색.
- 34% 배율: 프로젝트끼리 겹치면 `연말정산 체크`의 `병원 보험금`이 `PPLAN 출시 준비` 아래로 밀려 들어가 연결선이 프로젝트를 가로지름.
- "그래도 겹치지 않게는 해야되는거 아닌가?" → 겹침 0건(클러스터 바운딩 박스 포함)이 최우선.
- iPad 하단 도킹 `미정 6` 5번째 줄이 뷰포트 하단에서 반쯤 잘림 · 3개 카드가 왼쪽에 몰리고 오른쪽 큰 빈 공간 + 제목 말줄임 → "아래 도킹 했으면 알아서 넓이 맞춰져야하는거 아닌가 그 틀에 맞게".
- 집중 도구 타이머 링: `25:00`+`▷`가 링 정중앙 대비 위로 치우쳐 보임 → "좀더 중앙 위치해야 할거 같은데".

#### 56.2 변경
- `prototype/src/store.js` — `computeInPlaceLayout` r37 v2(프로젝트 클러스터 단위):
  - 클러스터(루트 + 하위·손자 + 연결된 포스트잇)를 루트 앵커 기준으로 내부 정렬: 하위 노드는 깊이별 오른쪽 열 + 실제 렌더 높이 티디 트리, **연결 포스트잇은 부모 노드 오른쪽 전용 열**에 실제 렌더 크기(`stickySizes`)로 세로 스택.
  - `settleY` 겹침 시 아래로 최소 밀기 → 내부 겹침 0. 잠긴 노드·잠긴 포스트잇·잠긴 클러스터는 고정 장애물.
  - 클러스터(및 독립 노드·독립 포스트잇) **바운딩 박스 단위**로 충돌 해소: 위→아래 순으로 겹치면 클러스터 전체를 최소 이동량(상·하·좌·우 중 최소)으로 밀어냄(간격 28). 첫 클러스터(최상단) 루트는 그대로 유지.
  - 반환에 `movedStickies`·`shiftedRoots`·`clusters` 추가. `alignSubtreesInPlace`가 포스트잇 좌표·`relX/relY` 반영, `stickiesChanged` 집계(1커밋 Undo 유지).
- `prototype/src/canvas.js`:
  - `alignSubtreesInPlace` 토스트: `하위 노드 N개 · 포스트잇 M개 · 클러스터 K개 이동 정돈`(이동한 포스트잇만 있어도 render).
  - `dockLeafCount`·`dockNodeManual`·`dockSingleEvenAxis`: 사용자가 구분선을 조절하지 않은 기본 도킹 트리는 **평평한 단일 축 트리(flex 1 1 0)**로 렌더 → 1·2·3·4개 위젯 모두 구분선 폭까지 공유해 정확히 같은 폭으로 도크 끝까지 채움. 수동 조절한 노드는 기존 비율 유지.
- `prototype/src/workspace.js`: `resizeDockTree`가 ratio 변경 시 `manual:true` 기록.
- `prototype/styles.css`:
  - r37 도킹 블록(하단 도킹 한정): `.cv-dock-bottom` 카드 flex 1 1 0·100% 폭·stretch, `padding-bottom: calc(5px + env(safe-area-inset-bottom, 0px))`, 카드 `max-height:100%` + `overflow:hidden`, 본문 `.ws-w-body` flex 1 1 auto/min-height 0/overflow-y auto, 미정 `.ws-unsched-scroll` `max-height:none !important` 내부 스크롤. (우측 도킹은 내용 높이 자동 유지 — r20/r21 회귀 보존.)
  - r37 타이머 링: `.tw-ring-center { padding-top:12px; gap:0; }` · `.tw-ring-play { margin-top:-4px; }` → 44px 터치 영역 유지하면서 [숫자/입력칸 + ▷/‖] 묶음을 링 정중앙에 광학 균형(위·아래 여백 동일, 숫자-아이콘 간격 8px).
- 자산 버전 `r17-20261230h` (index.html + src 10개 + r29/r33/r36 셀프테스트 import).
- 테스트: 신규 `prototype/tests/r37-selftest.html`(26검사) · `verification/logic_tests.js` 44절(7검사) · `run_static_checks.py` r37 검사 8개 · `verification/r37_browser_report.json` · `verification/r37_live_report.json`.

#### 56.3 검증 (로컬 Headless Chromium + 운영 라이브)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **687 / 687**(대비 212/212) · `run_dom_smoke.py` **54 / 54**.
- `tests/r37-selftest.html` **26 / 26**(오류 0) · 회귀 `r33` 41/41 · `r36` 33/33 · `r21` 10/10 · `r20` 25/25 — 통과. (`r16`은 기존 실패 1건 유지: 홈 잠금 버튼 selector 미존재 — 변경 전 baseline과 동일.)
- r37 셀프테스트가 확인한 수치(로컬·운영 라이브 동일):
  - PC 1440×900·iPad 1024×768: 45%에서 `내부 정렬` 클릭 → **45%·34%·100% 모든 배율에서 노드 9·포스트잇 5 바운딩 박스 교차 0(월드·화면)** · 클러스터 4개(+독립 포스트잇) **바운딩 박스 교차 0(월드·화면)**.
  - 하위 노드 같은 열(x 동일)·세로 간격 ≥28 · 연결 포스트잇 4장 모두 부모 오른쪽 전용 열 · 긴 포스트잇 2장 실제 글 높이(315px·295px) 반영.
  - Undo 1회 복원 · 잠긴 하위 노드 제자리 유지 + 겹침 0.
  - iPad 하단 도킹 3개(오늘·예정·미정): 폭 동일(292.7px × 3, ±0.1) · 도크 오른쪽 끝까지 채움 · 카드 하단 뷰포트 안(vh 768 → bottom 763 / vh 660 → bottom 655). 미정 6개 `scrollHeight 245 > clientHeight 175~181` → 끝까지 스크롤 시 `미정 작업 6` 마지막 줄이 카드 안에 온전히 보임. 1·2·4개 위젯 모두 균등·꽉 채움.
  - 타이머 링: PC 164px·iPad 136px 모두 위·아래 여백 49/49·39/39, 숫자-아이콘 간격 8px, 재생 버튼 44×44 · 실행 중 ‖·입력 모드·다크/라이트/혼합·캔버스 200px 컴팩트 모두 균형.

#### 56.4 배포
- `main` **`8cedf2c`** 푸시 · Pages `built` · 라이브 자산 버전 `r17-20261230h`.
- **SHA-256 로컬=라이브 일치 36 / 36** (`/workspace/downloads/r37-live-sha256.txt`·`.json` · index.html/styles.css/src 12개/assets/tests(r17·r20~r37) 18개).
- 운영 라이브 실브라우저(`verification/r37_live_report.json`): `tests/r37-selftest.html` **26 / 26** · 페이지 오류 0 · PC/iPad 정렬 45/34/100% 겹침 0/클러스터 0 · 하단 도킹 3개 균등·스크롤 확인 · 타이머 링 균형(PC 3테마·iPad 136px).
- 라이브 캡처: `browser/r37-LIVE-pc-align-fit.png`·`-45`·`-34`·`-100`, `r37-LIVE-ipad-align-fit.png`·`-45`·`-34`·`-100`, `r37-LIVE-dock-ipad768.png`·`-scroll`, `r37-LIVE-dock-ipad660.png`·`-scroll`, `r37-LIVE-dock-pc900.png`·`-scroll`, `r37-LIVE-timer-pc-dark.png`·`-light`·`-hybrid`, `r37-LIVE-timer-ipad-compact.png`.
- 로컬 QA 캡처: `browser/r37-QA-*.png`.

---

### 57. r38 — 완료 노드 완료감 개선(2px 취소선·가라앉은 카드) · 프로젝트 완료 방사형 폭죽(burst)

#### 57.1 사용자 제보·추가 요청
- 캔버스에서 완료 체크한 노드(`☑ 새 작업`) 캡처와 함께: "이거 노드에서 체크표시할때 밑줄이 잘 안보여서 별로 완료 표시 느낌이 안나" — 취소선이 1px(auto)에 제목과 같은 색(다크 #F8FAFC, 라이트 #0F172A)이라 배경 대비 없이 흐릿했고, `is-done-show` 모드에서는 제목 색·카드 배경·테두리가 미완료 노드(`Wwww`)와 완전히 같았다.
- 실행 중 추가 요청(스티어링): "그리고 프로젝트 완료됐을때 컴페티가 위에서 아래로 내려오는거 별로 폭죽처럼 터졌다 사라지는 느낌으로 가자" — 기존 낙하형(hmConfettiFall, 화면 위 → 96vh)을 방사형 폭죽으로 교체.

#### 57.2 변경
- `prototype/styles.css` (r38 블록 추가 + 기존 토이 CSS 교체):
  - 완료 노드 3모드 — **다크**: 작업 카드 `#1C2433`/테두리 `#44556F`(미완료 `#263349`/`#6B7F9E`와 구분) · 프로젝트 `#16212F`/`#3B5E9B` · 제목 `#B6C4D6` · 취소선 `line-through 2px #93C5FD` · `text-decoration-skip-ink: none` · 체크박스 연블루 링(`0 0 0 2px rgba(59,130,246,.28)`).
  - **라이트**: 작업 `#EDF1F6`/`#A9B8CC` · 프로젝트 `#E4EBF5`/`#94A3B8` · 제목 `#475569` · 취소선 `2px #334155`. **혼합**: 일반 작업은 라이트 카드, 프로젝트는 딥 다크 `#141B26`/`#3B5E9B` · 제목 `#B6C4D6` · 취소선 `2px #93C5FD`.
  - dim 모드 투명도 .58/.62 → **.86(다크) · .90(라이트·혼합)**로 올려 가독성 확보(실효 대비: 다크 6.88 / 라이트 5.26 / 혼합 9.76 이상), show 모드는 1 유지. `.node.is-done .node-title:hover`도 취소선 유지.
  - 일관성: 체크리스트 `.node-sub.done .sub-title`(다크 `#A9B7C9`, 라이트 `#475569`, 혼합 프로젝트 `#93C5FD`)과 위젯/목록·모바일·홈 완료 행 취소선을 **1.8px · skip-ink none**으로 보강.
  - 폭죽 CSS: `.hm-confetti-bit` → `@keyframes hmConfettiBurst` (0% scale .3 → 62% scale 1 + 전방 이동 → 100% `--cf-dx*1.08, --cf-dy+34px` scale .42 · opacity 0, `cubic-bezier(.14,.68,.28,1)`), `@media (prefers-reduced-motion: reduce)` 비활성. 컨테이너 `pointer-events:none` 유지.
- `prototype/src/home.js`:
  - `fireConfetti(itemId)` — `confettiOrigin(itemId)`가 완료된 프로젝트의 `.node[data-item-id]` / `.hm-proj-card[data-id]` / `.hm-item` / `.ws-item` / `.tv-row` / 모바일 카드 중 화면에 보이는 것의 **중앙**을 시작점으로 잡고, 없으면 뷰포트 중앙. 2발(30개 0ms + 22개 120ms 시차, 총 52개)을 360도(황금각 분포 + 지터)로 발사, 도달거리 90~220px(세로 0.86 배율 + 아래쪽 18px 중력 편향), 720~1195ms, 회전 220~640°, 라운드/사각 혼합. 테마별 색상(다크 애저·스카이·화이트·라임 `#D4F875`, 라이트 `#2563EB/#3B82F6/#60A5FA/#93C5FD/#A3C93A/#1D4ED8`).
  - `prefers-reduced-motion: reduce` → 입자 생성 없이 완료 팝업만 표시. 정리 타이머 1개만 유지(`clearTimeout`) 후 `maxEnd+120ms`에 `hidden=true` · `innerHTML=''` (잔여 DOM 0).
- 자산 버전 `r17-20261230i` (index.html + src 10개 + r29/r33/r36 셀프테스트 import).
- 테스트: 신규 `prototype/tests/r38-selftest.html` **28검사** · `verification/run_static_checks.py` r38 정적 4검사 + WCAG 대비 15쌍(227쌍) · `verification/r38_browser_report.json` · `verification/r38_live_report.json`. (기존 r27/r28 검사 문구의 구버전 버전·컴페티 색상 상수 갱신)

#### 57.3 검증 (로컬 Headless Chromium + 운영 라이브)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **706 / 706**(대비 227/227) · `run_dom_smoke.py` **54 / 54**.
- `tests/r38-selftest.html` **28 / 28**(오류 0) · 회귀 `r37` 26/26 · `r36` 33/33 · `r33` 41/41 · `r20` 25/25 — 통과. (`r16`은 기존 실패 1건 그대로 — 홈 잠금 버튼 selector 미존재, `r15`는 구 UI selector로 중단되는 기존 상태)
- r38 실측:
  - 다크 완료 노드: bg `#1C2433` vs 미완료 `#263349` · 테두리 `#44556F` vs `#6B7F9E` · 제목 `#B6C4D6`(미완료 `#F8FAFC`) · 취소선 `2px #93C5FD` · skip none · 체크박스 ✓+링. 대비 show 8.79/8.63 · dim(0.86) 6.88/6.77.
  - 라이트: `#EDF1F6/#A9B8CC · #475569 · 2px #334155`, 대비 show 6.68/9.13 · dim(0.9) 5.26/6.95. 혼합 프로젝트 `#141B26/#3B5E9B · #B6C4D6 · 2px #93C5FD` 대비 9.76.
  - 위젯 완료 행·캔버스 체크리스트 완료 행: `1.8px · skip none`.
  - 방사형 폭죽(PC 1440×900): 체크박스 클릭 → 52개 · 시작점 = 프로젝트 노드 중앙 `(562, 511.25)` 정확히 일치 · 4사분면 `[14,16,11,11]` · 범위 x `-206..206`, y `-163..203` · 140ms/290ms/460ms 중간 프레임 퍼짐(최대 이동 193px) · 종료 후 hidden·0개 · 화면 밖 노드는 화면 중앙 `(720, 450)` · 반복 완료에도 52개 유지 · reduced-motion 입자 0 + 팝업 정상 · 라이트 색상 `#2563EB/#3B82F6/#60A5FA/#A3C93A`.
  - iPad 1024×768: 완료 스타일(다크/라이트) 동일 · 폭죽 시작점 = 프로젝트 노드 중앙 · 4사분면 분포 · 종료 후 0개.
- 로컬 QA 캡처: `browser/r38-QA-dark/light/hybrid.png`, `r38-QA-burst-140ms/280ms/460ms.png`.

#### 57.4 배포
- `main` **`8452772`** 푸시 · Pages `built` · 라이브 자산 버전 `r17-20261230i`.
- **SHA-256 로컬=라이브 일치 36 / 36** (`/workspace/downloads/r38-live-sha256.txt`·`.json` · index.html/styles.css/favicon/assets/src 12개/tests r17·r20~r38 18개).
- 운영 라이브 실브라우저(`verification/r38_live_report.json`): `r38-selftest` **28 / 28** · `r37-selftest` **26 / 26** · 페이지 오류 0 · 캔버스 다크·라이트·혼합 & iPad 완료/미완료 실측 스타일 일치 · 폭죽 라이브 시작점 `(562,511.25)`=노드 중앙·52개·4사분면·종료 후 0개 · reduced-motion 0개 · 홈(오늘 보기) 완료 시 카드 중앙에서 발사.
- 라이브 캡처: `browser/r38-LIVE-pc-dark-done.png`, `r38-LIVE-pc-light-done.png`, `r38-LIVE-pc-hybrid-done.png`, `r38-LIVE-ipad-dark-done.png`, `r38-LIVE-ipad-light-done.png`, `r38-LIVE-pc-dark-project-done.png`, `r38-LIVE-pc-light-project-done.png`, `r38-LIVE-pc-hybrid-project-done.png`, `r38-LIVE-ipad-hybrid-project-done.png`, `r38-LIVE-burst-dark-1.png`, `r38-LIVE-burst-dark-2.png`, `r38-LIVE-burst-dark-3.png`, `r38-LIVE-burst-light.png`, `r38-LIVE-home-burst.png`.

---

### 58. r39 — 완료 2단계 디자인(2안 초록 진행 중 / 3안 무채색 수평바 100% 완료·모든 목록) · 폭죽 재발사·팝업 정중앙 · 대표 체크박스 전체 토글 · Ctrl+F 커서 위치

#### 58.1 사용자 확정 요구
- 완료 디자인 최종안: "진행중인 작업은 2번으로하고 프로젝트가 완료됐다는 팝업과 함께 프로젝트가 끝나고 나서는 3으로 바뀌기 하자" + "할일 목록들은 3번 디자인으로 하자".
  - 캔버스 노드: 진행 중(<100%) 프로젝트의 완료 하위 작업/체크리스트 = **2안**(초록 체크 `#10B981`/`#062E20`, 카드 `#111827`/`#1F2D3F`, 글자·1.5px 취소선 `#8090A8`, `완료` 뱃지 `#34D399`).
  - 100% 완료된 프로젝트 노드 + 그 하위 전체, 프로젝트 미소속 단독 완료 작업 노드 = **3안**(무채색 체크 `#334155`/`#475569`/`#E2E8F0`, 카드 `#131B28`/`#2A3649`, 글자 `#8293AB`, 1.8px 중앙 수평바 `#D6D8DC`, 뱃지 없음). 다시 <100%가 되면 남은 완료 항목 자동 2안 복귀.
  - 홈(오늘·예정·미정)·사이드바 목록·캔버스 위젯·모바일 등 모든 할 일 목록 완료 행 = **3안**(라이트 `#52627A`·1.8px `#475569`, 체크 `#94A3B8`/`#64748B`).
- 체크 해제 후 다시 100% 완료 시 폭죽 매번 재발사 · 폭죽 시작점 = 완료 팝업 정중앙 · 하위 목록 있는 대표 체크박스로 전체 체크/해제 · `Ctrl+F` 자연어 입력창 마우스 커서 위치 표시(+경계 clamp).

#### 58.2 변경
- `prototype/src/store.js`: `toggleDone` — 완료 상태에서 대표 체크박스를 누르면 대표+하위(완료 상태였던 항목) 모두 해제(1 Undo), 진행 중 프로젝트 하위면 전체 완료(기존). <100% 전이 시 `celebrated` 초기화. `isProjectFullyDone`(하위 있으면 pct 100 기준) · `isDoneStyle2` 헬퍼 export.
- `prototype/src/canvas.js`: 완료 스타일 클래스 `is-done-2`(2안) 부여, 2안 전용 `.node-done-badge`("완료") 렌더, 프로젝트 노드는 진행률 100%일 때만 완료 표시.
- `prototype/src/home.js`: `checkCelebrations` 1회 제한(`celebrated`) 제거 → `<100% → 100%` 전이마다 재발사. `confettiOrigin()` = 완료 팝업 `.hm-modal` 정중앙(없으면 뷰포트 중앙).
- `prototype/src/app.js`: `pointermove`로 마지막 커서 추적 → `openQuickInput` 시 `positionQuickInput()`이 커서 아래 16px·수평 중앙 정렬 + 14px 여백 clamp(터치/미이동 시 기존 중앙 상단).
- `prototype/styles.css`: r39 완료 2단계 블록(다크/라이트/혼합) + 위젯·목록 체크박스·취소선 3안 통일 + `qi-overlay` overflow hidden.
- 자산 버전 **`r17-20261230j`**. 신규 `prototype/tests/r39-selftest.html` 23검사.

#### 58.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` 실패 0(대비 227/227) · `tests/r39-selftest.html` **23 / 23**(오류 0) — `verification/r39_browser_report.json`.
- 실측: 다크 2안/3안·라이트·혼합 스타일 일치 · 대비 2안 제목 5.06/3안 5.52 · 폭죽 시작점 = 팝업 중심(오차 0px) · 대표 체크 해제→전체 todo→재체크 전체 done + 2회차 폭죽 52개 · 하위 하나 해제→2안 복귀→재완료 3회차 폭죽 · Ctrl+F 커서 위치/경계 clamp.

#### 58.4 배포·라이브 검증
- `main` **`29225e5`** 푸시 · Pages `built` · 라이브 자산 버전 `r17-20261230j` · **SHA-256 로컬=라이브 37 / 37 일치**(`/workspace/downloads/r39-live-sha256.txt`·`.json`).
- 운영 라이브(`verification/r39_live_report.json`): `tests/r39-selftest.html` **23 / 23** · 오류 0 · 2안(진행 중 초록 체크+완료 뱃지)/3안(100% 완료 프로젝트·하위 전체·단독 작업=무채색+수평바) 실측 일치 · 팝업·폭죽 52개 시작점 `(720,450)` = 팝업 중심 · Ctrl+F 창 `left 660 / top 436`(커서 980,420 기준) · 페이지 오류 0.
- 라이브 캡처: `browser/r39-LIVE-dark-progress-2an.png`, `r39-LIVE-dark-complete-3an-popup.png`, `r39-LIVE-dark-complete-3an.png`, `r39-LIVE-light-complete-3an.png`, `r39-LIVE-light-progress-2an.png`, `r39-LIVE-ctrlf-cursor.png`.

---

### 59. r40 — 프로젝트로 변환 시 자동 전체 정렬 방지 (변환 노드·모든 노드 좌표 변화 0px)

#### 59.1 제보
- "ㄴㅏ 지금 목록 하나 프로젝트로 변환했는데 자동 전체 정렬됐는데" — 캔버스에서 작업 노드를 우클릭 → `프로젝트로 변환` 시 프로젝트 영역 전체가 자동 재정렬되어 다른 프로젝트·노드 배치가 흩어지는 버그.

#### 59.2 원인과 변경
- 원인: `canvas.js` `handleNodeMenuAction('convert-project')` 가 변환 직후 `store.reflowArea('projects', …)` 를 호출하고, `store.js` `convertNodeToProject` 가 `n.manual = false` 로 바꿔 변환 노드를 자동 정렬 대상에 넣었음. `reflowArea('projects')` 는 프로젝트 영역의 잠금 아닌 모든 노드(수동 배치 포함)를 `computeAutoLayout` 으로 다시 배치해 전체가 흩어졌다.
- `prototype/src/canvas.js`: `convert-project` 처리에서 `reflowArea` 호출 제거(변환만 수행). 다른 우클릭 변환(`convert-task` · `convert-sticky` · `convert-task-note`)에는 원래 전체 재정렬 호출이 없음을 함께 확인.
- `prototype/src/store.js`: `convertNodeToProject` — 변환 노드의 좌표는 그대로 두고 `n.manual = true` 로 고정(이후 자동 재정렬 대상에서도 제외). 하위 노드·부착 포스트잇도 이동 없음.
- 자산 버전 **`r17-20261230k`**. 신규 `prototype/tests/r40-selftest.html` 15검사.

#### 59.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` 실패 0(대비 227/227) · `tests/r40-selftest.html` **15 / 15**(오류 0) — `verification/r40_browser_report.json` · `tests/r32-selftest.html` 회귀 **61 / 61**.
- 실측: 임의 위치에 프로젝트 알파(160,130)+하위(520,180) · 베타(150,430)+하위(540,480) · 프로젝트 감마(140,720) · 독립 작업 변환 대상(850,290)+하위 노드(1300,360)+부착 포스트잇(1180,282) · 구경꾼 작업(880,650) 배치 후 우클릭 → `프로젝트로 변환` → 변환 노드 상태·DOM 좌표 변화 **0px** · 다른 모든 노드·포스트잇 변화 **0px** · 1.2초 뒤에도 **0px** · Undo 1회 원복 · 포스트잇 변환도 동일(850,290) · 일반 작업으로 변환도 제자리.
- 수정 전 코드로 같은 셀프테스트 실행 시 9 / 15(변환 노드 (-778,108), 다른 노드들 -88,-10 등 이동)로 재현 실패 확인.

#### 59.4 배포·라이브 검증
- `main` **`01c8e2f`** 푸시 · Pages `built` · 라이브 자산 버전 `r17-20261230k` · **SHA-256 로컬=라이브 38 / 38 일치**(`/workspace/downloads/r40-live-sha256.txt`·`.json`).
- 운영 라이브(`verification/r40_live_report.json`): `tests/r40-selftest.html` **15 / 15** · 오류 0 · 라이브 앱에서 `변환 대상 작업` 우클릭 → `프로젝트로 변환` 실측: 변환 노드 상태·DOM 변화 `0px` · 다른 모든 노드·부착 포스트잇 변화 `0px`(0개) · 1.2초 뒤에도 0개 · `manual:true` · 포스트잇 변환도 그 자리(850,290) 연한 라임 생성 · 다른 노드 이동 0개.
- 라이브 캡처: `browser/r40-LIVE-before-convert.png`, `r40-LIVE-after-convert.png`, `r40-LIVE-after-sticky.png`.


---

### 60. r41 — 홈 리디자인 (56px 아이콘 레일 → 호버 200px 오버레이 · 3열 히어로 · 알약 글로우 모달 · 3방향 드래그 · 프로젝트 캐러셀)

#### 60.1 확정 요구(2026-12-31 대화)
- 내비: `56px` 아이콘 레일 기본 → 커서를 올리면 `200px` 표준 좌측형으로 **오버레이 확장**(본문 밀림 0px) + 핀 고정 토글.
- 라이트 `1안 · 에어리 스카이·라벤더`(캔버스 `#F5F7FA`, 카드 `#FFFFFF`/`#E6EAF0`, `오늘 할 일`만 `#E7EEFF` + 내부 흰 카드, 기본 버튼/활성 아이콘/오늘 날짜 `#11131A`).
- 다크 `2안 · 트루 블랙 + 코발트 엣지 라인`(캔버스·레일 `#040507`, 카드 `#0C0E12`/`#1C2029`, `오늘 할 일`만 `#10141C` + `#2E5CC5` 테두리, 링 `#3B82F6`, 기본 버튼 `#FFFFFF`/잉크 `#0A0C10`).
- 헤더(`12월 31일 목요일` + 요약) 아래 **전체 폭 자연어 입력 바**. 3열: `오늘 할 일`(히어로: 내부 진행률 링·`N/M 완료`·`D-0` 칩·이번 주 7일 막대) | `미정`(+`캔버스에서 정리 →`) | `캘린더` + `다가오는 일정`(`00.00` 점 표기·체크박스·날짜 선택 시 목록 갱신).
- 하단 `진행 중 프로젝트` **가로 슬라이드 캐러셀**(3개 + 4번째 피크 · `‹ ›`).
- `필수 확인`은 홈 고정 줄 없이 **상단 중앙 가로 알약 글로우 모달**(뒷화면 딤·블러 차단), 닫아도 `🔔 알림` 종에서 재확인. `남은 할 일`·`이전 미완료` 중복 제거.
- `+` 빠른 추가: 평소 숨김 → 클릭 시 슬림 입력 → 추가 후 자동 닫힘. 카드 넘치면 **카드 안에서만 스크롤**.
- 홈 3방향 드래그(오늘 ↔ 미정 ↔ 다가오는 일정): 오늘·미정을 다가오는 일정에 놓으면 맨 위 `00.00` + **날짜 선택 입력 즉시 오픈**.
- 타이머·스톱워치는 홈 카드에서 빼고 `⏱` 모달로. 상단 유틸리티 바: `↶ ↷` · `🔍`(⌘K 문구 없음) · `완료 비우기` · `🔔`.

#### 60.2 변경
- `prototype/src/home41.js`(신규) — r41 홈 컨트롤러. `createHome41({store, ui})`: 레일(호버 `is-open`/핀 `is-pinned`·localStorage `pplan:h41-nav-pin`), 진행률 카드(링·D-day·주간 막대), 3개 목록·`+` 빠른 추가·인라인 이름수정·삭제·체크, 미니 캘린더(월 이동·날짜 선택→목록), 프로젝트 캐러셀(스크롤·드래그 순서 `reorderProjects`·우클릭 메뉴), 알약 모달(`오늘로`=`confirmQuestionToday`, `내일로`·`미정`=`answerQuestion`+날짜 해제, 우선순위 1건씩), 타이머 모달(`twFocusHtml`), 메모/보관함 드로어(`createMemoPanel`), HTML5 3방향 드래그·드롭(00.00 대기 + 날짜 입력), r39 완료 연출(팝업 정중앙 방사형 폭죽 52개·`<100%→100%` 전이마다 재발사)·보관 팝업, 홈 재진입 시 알약 모달 재표시(진입 1회). 상단 `#nlp-form`을 `#h41-nlp-slot`으로 이동해 기존 자연어 입력 핸들러를 그대로 재사용.
- `prototype/index.html`: `#today-view`를 r41 마크업(`#home-nav.h41-rail`·`#h41-main`·`#h41-today/#h41-unsched/#h41-side/#h41-projects`·`#h41-pill-modal`·`#h41-timer-modal`·`#h41-drawer`)으로 교체. 기존 r15 벤토 홈 마크업은 `#today-legacy`(hidden)로 보존해 이전 스크립트 참조(`#today-cards` 등) 호환. 자연어 입력 placeholder 갱신. `#today-scroll`은 새 셸 컨테이너 id로 유지.
- `prototype/src/app.js`: `createHome` → `createHome41` 연결(나머지 앱 로직·캔버스·위젯 도킹·동기화·모바일 뷰 무변경).
- `prototype/styles.css`: r41 블록 추가 — `:root`/`html[data-theme=light]`/`html[data-theme=hybrid]` `--h41-*` 토큰, today-mode 상단바 우측 고정 유틸 바(투명), 레일 56→200 오버레이, 3열 그리드(`2.05fr 1fr 300px` · rows `1fr 170px`), 히어로·진행 카드, 목록/빠른 추가, 캘린더/다가오는 일정, 캐러셀, 알약 글로우 모달(`backdrop-filter: blur(4px)`·`z-index 95`로 상단바까지 차단), 타이머 모달, 드로어, `≤1180px` iPad 축소 규칙. 그라데이션 없음(플랫).
- 자산 버전 **`r17-20261231a`**.

#### 60.3 검증 (로컬 Headless Chromium + 운영 라이브)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **774 / 774**(WCAG 대비 264 / 264 · r41 대비 38쌍 추가) · `run_dom_smoke.py` **54 / 54**(home41 포함).
- `tests/r41-selftest.html` **45 / 45**(오류 0) — `verification/r41_browser_report.json`.
- 실측: 레일 56px → 호버 200px(본문 `#h41-today` 좌표·폭 변화 0px) · 핀 고정 200px/해제 56px · 상단바 버튼 5종 표시(brand·날짜·자연어는 상단바에서 숨김) · 자연어 바 전체 폭(그리드 폭 동일) · 3열 배치·캘린더+일정 우측 세로 전체·프로젝트 좌+가운데 폭 · 히어로 내부 카드(링·D-0·7일 막대 월~일)·완료 2건 아래 정렬(r39 3안 1.8px 취소선) · 미정 5 · 캘린더 `2026년 12월`·오늘 강조·다른 날짜 선택 시 목록 갱신 · 다가오는 일정 `01.01`~`01.15` 점 표기+체크박스 · 캐러셀 5장+4번째 피크+`‹ ›` 스크롤(0→305→0) · `+` 빠른 추가 오늘/미정 · 26건 추가 시 카드 높이 유지·내부 스크롤 · 다크 `#040507/#0C0E12/#1C2029/#10141C/#2E5CC5/#3B82F6/#FFFFFF` · 라이트 `#F5F7FA/#FFFFFF/#E6EAF0/#E7EEFF/#11131A` · 혼합 · 테마 3순환(light→hybrid→dark) · 알약 모달 진입 표시(714×48, 중앙 정렬, blur 4px, 상단바 bell 클릭 차단) · 닫기 후 🔔 알림함 재확인 · 오늘로/내일로/미정 처리 · 재진입 시 재표시 · 3방향 드래그(오늘→미정·미정→다가오는 일정 00.00+날짜 입력 포커스·날짜 선택·Esc 취소·다가오는 일정→오늘·오늘→다가오는 일정) · r39 폭죽 52개 팝업 정중앙 시작 · 프로젝트 호버 이름수정·우클릭 메뉴·순서 변경 · Ctrl+F · 홈↔캔버스 · ⏱ 모달.

#### 60.4 배포·라이브 검증
- `main` **`35e027e`** → 라이트 헤더 글씨 수정 **`e3ba55c`** 푸시 · Pages `success` · 라이브 자산 버전 `r17-20261231a`.
- **SHA-256 로컬=라이브 20 / 20 일치**(`/workspace/downloads/r41-live-sha256.txt`·`.json`).
- 운영 라이브(`verification/r41_live_report.json`): `tests/r41-selftest.html` **45 / 45** · 페이지 오류 0 · 다크/라이트 실측 색 일치 · 레일 호버 200px · 알약 모달 714×48 blur 4px · 캐러셀 스크롤 305 · iPad 1024 가로 넘침 0 · 모바일 390(mobile-mode 하단 탭 3개) 가로 넘침 0.
- 라이브 캡처: `browser/r41-LIVE-light-home.png`, `r41-LIVE-dark-home.png`, `r41-LIVE-rail-hover.png`, `r41-LIVE-pill-modal.png`, `r41-LIVE-pill-modal-light.png`, `r41-LIVE-hybrid-home.png`, `r41-LIVE-ipad-light.png`, `r41-LIVE-mobile.png`, `r41-LIVE-mobile-dark.png`.

#### 60.5 참고·한계
- 이전 r15 벤토 홈(자유 배치·도킹·리사이즈)은 r41 고정 3열 리디자인으로 대체되어 홈에서는 더 이상 동작하지 않는다(마크업은 hidden 호환용). 캔버스 위젯·도킹·`내부 정렬`/`전체 정렬`·`convert-project`·`#sync=` 로컬 우선 규칙은 그대로.
- 홈 알약 모달은 진입(홈 활성) 시 1회 표시, 닫으면 그 진입 동안 다시 뜨지 않고 홈을 벗어났다 돌아오면 다시 표시된다. 미룬/보관한 질문은 🔔 알림함에서 확인.
- r15~r21 등 구 벤토 홈 전용 셀프테스트는 이 리디자인으로 대체됨(r41 셀프테스트 45검사가 홈 기준).


---

### 61. r42 — 와이드 레이아웃·진행률 카드·우측 집중 도구·미니 달력 날짜선택·스마트 드롭·공식 P. 로고·캔버스 팔레트 통일

#### 61.1 제보·추가 요청 (2026-12-31)
- 실사용 `1920×1080` 모니터(항목 1~4건)에서 "이게 맞아?" — ① 카드가 화면 높이만큼 늘어나 거대한 빈 상자, ② `오늘 진행률` 내부 요소가 세로로 뚝뚝 떨어짐, ③ `다가오는 일정`이 프로젝트 옆까지 늘어나 빈칸, ④ 레일 하단 `설정` 아이콘이 해(`☀️`)처럼 보임.
- "타이머도 아래 만들었던거 두면 되겠다 캘린더 아래" — 우측 캘린더·다가오는 일정 아래에 컴팩트 집중 도구(타이머·스톱워치) 복원.
- "선택한날은 굳이 안보여줘도 될듯 겹치니까" — 미니 달력 아래 `선택한 날 · MM.DD` 줄 제거.
- "눌러서 일정 추가할수가 없네" — `MM.DD 일정`·`다가오는 일정` 헤더에 `+` 빠른 추가.
- "할일이나 미정일 날짜선택하고 거기 넣으면 그 날짜 일로 가는거야" — 선택 날짜로 드롭 직행 + 달력 칸 직접 드롭.
- "이건 보기 불편함 … 목록 이름은 그대로 보이고 날짜 캘린더 아이콘과 눌린 상태로 … 캘린더 펼친 상태에서 날짜 정하게" — 네이티브 `<input type="date">` 제거, 미니 달력 팝오버.
- "다가오는 일정 아래 점 표시 너무 안보여" — 달력 점 5px 고대비.
- "로고 이거임 이걸 다크모드에선 흰색으로 보이게 하고 글자는 파란색으로 적어서 보이게해" — 공식 P. 캐릭터 로고.
- "그리고 캔버스 색감은 안맞출거임?" — 캔버스 뷰를 r41/r42 라이트 1안·다크 2안 팔레트로 통일.

#### 61.2 변경
- `prototype/styles.css`:
  - `.h41-main` `max-width: 1440px; margin: 0 auto`(초광폭 중앙 정렬), 상단 유틸 바 right 정렬 보정.
  - `.h41-grid` rows `clamp(440px, calc(100vh - 580px), 520px) auto` · `#h41-side { grid-row: 1 / span 2 }` · `#h41-projects { grid-column: 1 / span 2 }`(우측 열이 프로젝트 행과 같은 바닥선).
  - `.h41-progress-card` `240px` · `align-self: flex-start` · `gap: 18px`(제목→링·D-day→이번 주 완료 묶음, ≈214px).
  - `.h41-focus-widget` 컴팩트 링(116px)·탭·테마 토큰, `.h41-date-btn`·`.h41-date-pop`·`.h41-dp-*`(미니 달력), `.h41-side-acts`, `.h41-cal-day.has-items::after` 5px(다크 `#60A5FA`·라이트 `#4B49D6`·오늘 원 안 `#040507`/`#FFFFFF`), `.h41-cal-day.is-drop-target`. `.h41-cal-sel` 제거.
  - r42 캔버스 팔레트 블록: 다크 2안(배경 `#040507`·상단/레일 `#07090D`·도트 `#181D26`·카드/노드 `#0C0E12`·오늘 위젯/프로젝트 `#10141C`·보더 `#1C2029`·코발트 `#2E5CC5`/`#3B82F6`·기본 버튼 `#FFFFFF/#0A0C10`·스티키 `#F5FFC7` 유지), 라이트 1안(`#F5F7FA`·도트 `#E3E8F0`·패널/노드 `#FFFFFF`·보더 `#E6EAF0`·오늘/프로젝트 `#E7EEFF`·잉크 `#11131A`/`#111827`/`#5B6675`·기본 버튼 `#11131A`·강조 `#5552E9`), 혼합 캔버스 레일 다크 처리. 캔버스 로직·노드 좌표·r39 완료 2단계·r40 변환 무변경.
  - 레일 로고 `.h41-brand-glyph`(20×26, 다크 흰색·라이트 `#11131A`, 눈 `--h41-rail-bg` 컷아웃)·`.h41-brand-word`(펼침 시 페이드 인, 다크 `#3B82F6`·라이트 `#2563EB`).
- `prototype/index.html`: 레일 로고를 공식 P. 캐릭터 인라인 SVG(눈 2·카운터·아래 점)로 교체, 상단바 브랜드도 인라인 SVG `brand-glyph`로 교체. r41 설정 아이콘을 기어 SVG로 교체. 자산 버전 **`r17-20261231b`**.
- `prototype/src/home41.js`: `initTimeWidgets` 연결(우측 컴팩트 집중 도구 + ⏱ 모달 단일 상태), `renderSide`에 `+` 빠른 추가(`quick key 'side'`·선택일이면 그 날짜·다가오는 일정이면 내일)·집중 도구 위젯·`h41-cal-sel` 제거, `moveToDate`(선택 날짜 드롭 직행·달력 셀 드롭), 미니 달력 팝오버(`openDatePopover`/`syncDatePopover`·Esc/바깥 클릭 캡처 취소), 네이티브 `input[type=date]` 제거.
- `prototype/tests/r41-selftest.html`: D2·D3·D5·D6을 미니 달력 팝오버 기준으로 갱신 + F1~F7(로고·+ 빠른 추가·날짜 선택 드롭·달력 셀 드롭·집중 도구·레이아웃·달력 점) 추가 → **52검사**.
- `verification/run_static_checks.py`: 버전 b·브랜딩 갱신 + r42 검사 5개 추가 → **778검사**.

#### 61.3 검증 (로컬 Headless Chromium + 운영 라이브)
- `run_logic_tests.py` **808 / 808** · `run_dom_smoke.py` **54 / 54** · `run_static_checks.py` **778 / 778**(WCAG 대비 264 / 264) · `tests/r41-selftest.html` **52 / 52**(오류 0) — `verification/r42_browser_report.json`.
- 실측 `1920×1080`(1/4/1/3건 sparse): 본문 1440px 중앙(`left 268`) · 1행 카드 500px · 2행 프로젝트 145px · 우측 열 661px(프로젝트 바닥 820과 일치) · 진행률 카드 240×214 · 집중 도구 171px. `1440×900` dense 라이트/다크: 1행 440px · 우측 601px(바닥 760 일치)·다가오는 일정 4건 스크롤 없음(140/140) · 가로 넘침 0. iPad 1024·모바일 390 넘침 0·오류 0.
- 로고: 라이트 잉크 `rgb(17,19,26)`·눈 흰색 / 다크 흰색·눈 `rgb(4,5,7)` · 펼침 `P.Plan` 라이트 `rgb(37,99,235)`·다크 `rgb(59,130,246)` · 56px 레일 안 (18,15,20×26) 잘림 없음.
- 미니 달력: 미정 → 다가오는 일정 드롭 시 `00.00`·📅 눌림·제목 그대로·팝오버(31칸) 즉시 열림 · 날짜 클릭 → 확정·달력 점 · Esc → 미정 복귀 · 선택 날짜 드롭 → 즉시 그 날짜(팝오버 없음) · 달력 셀 드롭 → 그 날짜 · `+` 빠른 추가(다가오는 일정 → 내일 / 선택일 → 그 날짜). 집중 도구 재생 30:00→29:59·⏱ 모달과 같은 상태.
- 캔버스: 다크 배경 `rgb(4,5,7)`·도트 `rgb(24,29,38)`·상단/레일 `rgb(7,9,13)`·오늘 `rgb(16,20,28)`·예정/미정 `rgb(12,14,18)`·프로젝트 테두리 `rgb(46,92,197)`·기본 버튼 `rgb(255,255,255)`·스티키 `rgb(245,255,199)`. 라이트 배경 `rgb(245,247,250)`·패널/노드 흰색·오늘/프로젝트 `rgb(231,238,255)`·기본 버튼 `rgb(17,19,26)`·스티키 동일.

#### 61.4 배포·라이브 검증
- `main` **`0b1298b`** → 팝오버 바깥 클릭 캡처 보완 **`4582b30`** 푸시 · Pages 배포 · 라이브 자산 버전 `r17-20261231b`.
- **SHA-256 로컬=라이브 20 / 20 일치** · 운영 라이브(`verification/r42_live_report.json`): 셀프테스트 **52 / 52** · 페이지 오류 0 · 위 실측값 전부 라이브 일치.
- 라이브 캡처: `browser/r42-LIVE-1920-sparse-light.png`, `r42-LIVE-1920-sparse-dark.png`, `r42-LIVE-1440-light.png`, `r42-LIVE-1440-dark.png`, `r42-LIVE-canvas-dark.png`, `r42-LIVE-canvas-light.png`, `r42-LIVE-date-popover.png`, `r42-LIVE-brand-expanded-light.png`.

#### 61.5 참고·한계
- 다가오는 일정 헤더 `+`는 날짜를 콕 선택하지 않은 상태에선 내일 날짜로 추가한다(달력에서 날짜를 먼저 고르면 그 날짜).
- 캔버스 다크에서 프로젝트 노드는 `#10141C`+`#2E5CC5` 테두리, 라이트에선 `#E7EEFF`+`#C7D4F5`(r39 2단계 완료 체크·취소선, r40 프로젝트 변환 제자리 동작은 그대로).


---

### 62. r43 — 홈 C안(큰 숫자 100% + 세로 캡슐 주간 스펙트럼)·독립 집중 도구·목록 아래 + 빠른 추가·파란 달력 점

#### 62.1 요청 (2026-12-31)
- "레이아웃을 반영하란 소리임" · "오늘 진행률 카드가 상단에 붙어 비어 보인다" — `오늘 할 일` 안 좌측 진행률 카드를 **C안 · 큰 숫자 100% + 세로 캡슐 주간 스펙트럼**으로 교체(원형 링·가로 바·`D-0` 중복 칩 제거). `downloads/r43-optC-editorial.png` 시안 확정.
- 집중 도구(타이머·스톱워치)를 캘린더 카드에서 떼어내 우측 하단 독립 카드로 · 타이머 링 안 `50:00`+`▷` 광학 정중앙 보정.
- `+` 버튼과 슬림 입력줄을 카드 헤더가 아니라 **각 목록 바로 아래**(오늘 할 일 · 미정 · 다가오는 일정)에 둔다.
- 달력 이벤트 점을 파랑으로 통일하고 원 안쪽으로 넣어 테두리를 물지 않게 5px.

#### 62.2 변경
- `prototype/src/home41.js`:
  - `progressCardHtml` C안: `h41-prog-top`(큰 숫자 `h41-prog-pct` + `h41-prog-sub` `N/M 완료`) + `weekBarsHtml` 7일 세로 캡슐(`h41-week-track` 안 절대 배치 `h41-week-bar`, `capsuleH` = 최대일 100% · 0건 20% 스텁). 원형 링 SVG·D-day 칩 제거.
  - 집중 도구 독립 카드 `#h41-focus`(renderFocus · 1회 렌더 후 timewidgets updateAll 제자리 갱신 · ⏱ 모달과 단일 상태).
  - `quickAreaHtml` 로 `+`·입력줄을 목록 아래로 내림, 열 때 목록 맨 아래로 `scrollTop`.
- `prototype/styles.css`:
  - `.h41-progress-card`: `flex: 0 0 232px; align-self: stretch; height: 100%; justify-content: space-between` · `.h41-prog-pct` 40px/800/tabular-nums/letter-spacing -0.045em · `.h41-prog-sub` 12px muted.
  - `.h41-week-bar` 폭 12px · `border-radius: 999px` · 오늘 캡슐 `--h41-week-today`(다크 `#3B82F6`+글로우 · 라이트/혼합 `#4B49D6`) · 다른 날 `--h41-week-dim`(다크 `#1C2433` · 라이트/혼합 `#D6DEEC`). iPad(≤1180) 카드 132px·숫자 30px·캡슐 8px.
  - `#h41-focus` 2행(프로젝트와 같은 바닥선·16px gap) · `.h41-card-head .h41-add-btn` 제거 · `.h41-add-row/.h41-add-below` · 달력 점 5px `bottom: 4px`(오늘 원 위 `#3B82F6`/`#93C5FD`, 다른 날 `#60A5FA`/`#4B49D6`) · `.h41-focus-widget .tw-ring-center` padding-top 8px·링 116px·숫자 26px.
- `prototype/index.html`·`src/*.js`·테스트 import: 자산 버전 **`r17-20261231c`**.
- `prototype/tests/r41-selftest.html`: A13(큰 숫자·N/M 완료·링/D-0 없음·7 캡슐·오늘 하나 강조) · B1(다크 캡슐 `#3B82F6`/`#1C2433`) · B3(라이트 `#4B49D6`/`#D6DEEC`) · F7(C안 카드 히어로 높이 전체·숫자 38~42px/800/tabular-nums·캡슐 7개 폭 10~14px 둥근 알약·링/D-0 없음) 갱신 + F8~F10 유지 → **55검사**.
- `verification/run_static_checks.py`: r43 C안 검사 2개 추가 · 대비 쌍 라벨 갱신 → **786검사**(대비 264쌍).

#### 62.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **786 / 786**(WCAG 대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **55 / 55**(페이지 오류 0).
- 실측 `1440×900`: 진행률 카드 373.5px = `h41-today-body` 373.5px(상·하단 일치) · 숫자 `100%` 40px/800/tabular-nums · 캡슐 폭 12px(오늘 `목` 248px `rgb(59,130,246)` · 나머지 49.6px `rgb(28,36,51)`) · 링·D-0 없음 · 가로 넘침 0. `1920×1080`: 카드 433.5px · 오늘 캡슐 308px · 스텁 61.6px. `1024×768` 라이트: 카드 132px·숫자 30px·캡슐 8px·오늘 `rgb(75,73,214)`·넘침 0. 모바일 390은 기존 `mobile-mode`(하단 탭) 그대로·넘침 0.
- 집중 도구 `#h41-focus`는 2행(프로젝트)과 바닥선 일치(0px)·간격 16px · 달력 점 5px `bottom: 4px`.

#### 62.4 배포·라이브 검증
- `main` **`119880d8ca73cdcff472094420ebce8a90e69ec2`** 푸시 · Pages 배포 완료 · 라이브 자산 버전 `r17-20261231c`.
- **SHA-256 로컬=라이브 20 / 20 일치**(`verification/r43_live_report.json`).
- 운영 라이브 셀프테스트 **55 / 55** · 페이지 오류 0 · 라이브 실측: 카드 373.5px = 바디 373.5px · `100%` 40px/800/tabular-nums · 캡슐 12px/오늘 `rgb(59,130,246)`(다크)·`rgb(75,73,214)`(라이트) · 다른 날 `rgb(28,36,51)`/`rgb(214,222,236)` · 링·D-0 없음 · 집중 도구 간격 16px·바닥선 일치 · 달력 점 5px bottom 4px · 넘침 0.
- 라이브 캡처: `browser/r43-LIVE-dark-home.png`, `browser/r43-LIVE-light-home.png`, `browser/r43-LIVE-1920-dark.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 62.5 참고·한계
- 주간 캡슐은 이번 주(월~일) 완료 항목 수 기준이며 `completedAt` 날짜로 집계한다. 0건인 날은 20% 스텁으로 바닥 리듬만 유지한다.
- 진행률 카드에서 가장 가까운 마감 `D-0` 칩은 제거됐다(마감 정보는 항목 날짜 라벨·다가오는 일정에서 확인).
- iPad 폭(≤1180)에서는 진행률 카드가 132px로 좁아지고 숫자 30px·캡슐 8px로 축소된다.

---

### 63. r44 — 오른쪽 정렬 무테두리 `+` · 주간 캡슐 완료 기록 보기 · 홈 카드 5개 자유 이동·크기 조절 레이아웃 엔진

#### 63.1 요청 (2026-12-31)
- 목록 아래 `+` 버튼을 오른쪽 정렬·무테두리로(호버/포커스에만 은은한 알약 틴트).
- 주간 캡슐(월~일)을 날짜 버튼으로: **지난 날(<오늘) 클릭 → `MM.DD (요일) 완료 기록` 읽기 전용**(그 날 완료된 항목만 · `+` 없음), **오늘은 오늘 할 일**, **미래(>오늘)는 비활성**(예정은 우측 `캘린더 · 다가오는 일정` 소관). 지난 날 기록은 10분(600000ms) 뒤 자동으로 오늘로 복귀, 다른 지난 날을 고르면 재시작, 오늘/같은 캡슐 클릭 시 해지. `"오늘로"` 칩은 두지 않는다.
- `"타이머랑 시계는 서로 위치 바꿀수있게 이동할수있게 맏늘어줘"` → 1회성 교체 버튼이 아니라 **홈 카드 5개 전부 자유 드래그 이동 + 가로(열 span)·세로(px) 크기 조절**(r43 스킨과 분리된 독립 엔진 · `localStorage` 저장 · 초기화 버튼 · ≤900px 세로 스택 폴백). 기본 상태는 r43과 픽셀 동일.

#### 63.2 변경
- `prototype/src/home41-layout.js` (신규 · 레이아웃 엔진 분리 모듈, 색·테마 토큰 없음):
  - `H41_LAYOUT_KEY = 'pplan.h41.layout.v1'` · `H41_DEFAULT_LAYOUT`(today 1,1,1 · unsched 2,1,1 · side 3,1,1 · projects 1,2,2 · focus 3,2,1) · `normalizeLayout` · `isDefaultLayout` · `moveCardInLayout`(빈 자리 이동 · 1카드 충돌 시 자리 교환 · 다중 충돌 시 가까운 빈 자리로) · `resizeCardInLayout`(열 span 1~3 · 높이 px · 카드별 최소 높이).
  - `createHome41Layout`: Pointer Events(`pointerdown/move/up/cancel`) · 헤더 그립 `[data-h41-grip]` 이동 · 오른쪽 아래 `[data-h41-resize]`(가로 눈금 스냅 `snapSpan` · 세로 연속 px) · 첫 드래그 시 DOM 높이 스냅샷으로 커스텀 진입(화면 튐 없음) · 제자리 드롭이면 커스텀 취소 · `decorate()`가 매 렌더 후 핸들 재부착 + 레이아웃 재적용 · `reset()`/`setLayout()` · ≤900px에서는 인라인 스타일 해제(폴백).
  - 커스텀일 때만 `.h41-grid`에 `grid-template-rows: none; grid-auto-rows: auto;` 인라인 적용, 기본(저장 없음)은 인라인 0 → r43 CSS 그대로.
- `prototype/src/home41.js`:
  - `progressCardHtml`/`weekBarsHtml(pct, doneN, totalN, st, today, viewDay, pastView)`: 캡슐 7일 `<button data-h41-act="week-pick">` + `aria-label`(`YYYY년 M월 D일 X요일 …`) · 미래 `disabled aria-disabled="true" .is-future` · 지난 날 `.is-sel`.
  - `pastDayHistory(st, dayKey)`(그 날 `completedAt`인 완료 항목만 · 노트/프로젝트 루트/프로젝트 하위 제외) + `historyRow(it)`(읽기 전용 행: 체크·제목·중요 별·완료 시각 `HH:MM` · 버튼/드래그 없음).
  - `renderToday`: 지난 날 보기면 제목 `MM.DD (요일) 완료 기록` · 목록 `is-history` · `+` 빠른 추가 숨김 · 큰 %/N/M 완료 갱신 · 빈 날 `"이 날은 기록된 할 일이 없어요."`.
  - `VIEW_DAY_AUTO_RETURN_MS = 600000` · `armViewDayTimer`/`clearViewDayTimer`(같은/다른 지난 날 클릭 시 재시작 · 오늘 복귀·pagehide·beforeunload 시 해지) · `getState()`에 `viewDayKey/viewDayTimerScheduled/viewDayAutoReturnMs/layoutCustom/layout` 노출.
  - 카드 헤더 그립 `gripHtml(key)`(today·unsched·side·projects + focus는 절대 위치 `.h41-grip-abs`) · `render()` 끝에 `layoutEngine.decorate()` · `act === 'layout-reset'`(되돌리기 토스트) · `renderSide` 달력에 `.is-view`로 보는 지난 날 표시(선택/다가오는 일정 로직 불변).
- `prototype/styles.css`:
  - `.h41-add-row { … justify-content: flex-end; }` · `.h41-add-btn.h41-add-below { 28×28; border: none; background: transparent; }` · 호버/포커스 틴트(다크 `rgba(255,255,255,0.08)` / 라이트 `rgba(15,23,42,0.06)`).
  - `.h41-week-col` 버튼 리셋(appearance none·border 0·transparent·cursor pointer) · `.is-sel:not(.is-today)` 링 · `.is-future, :disabled` cursor default·opacity .72 · `.h41-cal-day.is-view` 은은한 링 · `.h41-list.is-history/.h41-item.is-readonly/.h41-done-time`.
  - r44 스킨 블록: `.h41-layout-reset`(헤드 우측 · 높이 보정으로 레이아웃 흔들림 0) · `.h41-grip`(평소 opacity 0 · 카드 호버/포커스 1 · `@media (hover:none)` .8) · `.h41-resize`(오른쪽 아래 16px · nwse-resize) · `.is-moving/.is-resizing/.is-swap-target` · `.h41-grid.is-custom` · `.h41-main.is-layout-custom`(overflow-y auto) · `@media (max-width:900px)` 세로 스택 폴백.
- `prototype/index.html`: `#h41-layout-reset`(`data-h41-act="layout-reset"`, 기본 hidden) · 자산 버전 **`r17-20261231d`** (index.html + src 12개 + r29/r33/r36 셀프테스트 import).
- `prototype/tests/r41-selftest.html`: **F11~F16** 추가 — 무테두리 오른쪽 `+`(3곳) · 주간 캡슐(미래 비활성 · 지난 날 완료 기록 읽기 전용 · 토글/오늘 캡슐 복귀 · 600000ms 타이머) · 자유 이동 교환(그립 → 타이머 카드) · 높이/폭 리사이즈 · 새로고침 유지 · 초기화 복원 → **61검사**.
- `verification/run_static_checks.py`(r44 검사 7개 · 버전 d + home41-layout.js 일관성) · `verification/run_dom_smoke.py`(home41-layout.js 합치기) → **794검사**.

#### 63.3 검증 (로컬 Headless Chromium)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **794 / 794**(WCAG 대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **61 / 61**(페이지 오류 0).
- 기본 상태 r43과 픽셀 동일: `1440×900` 오늘 `(82, 158.8, 672.1×440)` · 미정 `(770.1, 158.8, 327.9×440)` · 캘린더 `(1114, 158.8, 300×440)` · 프로젝트 `(82, 614.8, 1016×186)` · 타이머 `(1114, 614.8, 300×186)` (r43 실측과 완전 일치) · `1920×1080` `(294, 158.8, 709.8×500)` / `(1382, 158.8, 300×500)` / 2행 186 · `1024×768` r43 일치 · 가로 넘침 0.
- `+` 3곳: border `none 0px` · 배경 `rgba(0,0,0,0)` · 28×28 · 오른끝 = 목록 오른끝(735 / 1079 / 1397) · `.h41-add-row` justify-content `flex-end`.
- 캡슐: 7일 모두 BUTTON + aria-label · 미래(01.01~01.03) disabled·cursor default · 지난 날(12.30) 클릭 → `12.30 (수) 완료 기록` · 100% 2/2 완료 · 읽기 전용 완료 행만(버튼 0 · `+` 없음) · 달력 `.is-view` · 타이머 예약/해지/재예약 확인.
- 자유 배치: 그립 드래그로 타이머↔캘린더 교환(타이머 1행 3열 · 캘린더 2행 3열) · 오늘 카드 높이 440→504(+64) · 프로젝트 폭 1016→672.1(2칸→1칸) · 새로고침 후 그대로 복원 · `레이아웃 초기화`로 r43 기본 픽셀 복원·저장 제거.
- ≤900px(800): 세로 스택 폴백(오늘 → 미정 → 캘린더 → 타이머 → 프로젝트), 넘침 0, 오류 0 · 1024px 커스텀: 인라인 배치 + `h41-main` 스크롤, 넘침 0.

#### 63.4 배포·라이브 검증
- `main` **`82fbe1702f7239538eed5a49314eed9c02ec3353`** 푸시 · Pages 배포 완료 · 라이브 자산 버전 `r17-20261231d`.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r44_live_report.json`).
- 운영 라이브 셀프테스트 **61 / 61** · 페이지 오류 0 · 라이브 실측: 기본 1440 다크/라이트 r43 동일 좌표 · `+` 무테두리 28×28 3곳 · 미래 캡슐 3개 disabled · 라이브 드래그(캘린더→타이머) + 오늘 카드 높이 504 리사이즈 → 새로고침 유지 → 초기화 복원 확인.
- 라이브 캡처: `browser/r44-LIVE-dark-home.png`, `browser/r44-LIVE-dark-custom.png`(이동+크기 조절), `browser/r44-LIVE-light-home.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 63.5 참고·한계
- 커스텀 배치는 px 높이와 열 span(1~3)으로 저장한다 — 창 폭이 바뀌면 열 폭은 비율대로 따라가고 높이는 저장값 유지. 900px 이하에서는 저장값을 무시하고 세로 스택으로 폴백(초기화 버튼은 표시).
- 그립·리사이즈 핸들은 마우스에선 카드 호버/포커스에만 보이고, 터치(`hover: none`)에서는 항상 보인다.
- 지난 날 완료 기록은 `completedAt`이 그 날인 항목만 보여준다(그 날 마감이던 미완료 항목은 기록에 넣지 않는다). 캡슐 막대 높이는 r43과 동일하게 그 날 완료 수 기준.
- 완료 프로젝트 루트는 완료 기록 목록에서 제외한다(읽기 전용 목록에서 프로젝트 완료 토글이 일어나지 않게).

---

### 64. r45 — 주간 캡슐 과거/미래 색 위계·실제 완료 기록 반영·선택 알약 · 달력 비연동 · 그립 제거 카드 표면 꾹 누르기 이동·크기 보존 스왑(12열 엔진) · 설정 팝업/초기화 복구 · 타이머 간단히 보기/입력칸 · 메모 툴바 정리

#### 64.1 요청 (2026-12-31)
- 주간 캡슐 차트: 오늘은 선명한 코발트, **과거는 더 밝은 회색**으로 미래(어두운 스텁)와 확실히 구분 · 차트 높이는 **실제 완료 기록**에 맞게 · 선택한 과거 요일의 큰 빈 테두리 박스 제거(“기록 뭔말인지 알지?”) · `"이 날은 기록된 할 일이 없어요."` 줄바꿈/잘림 없음.
- `"할일 차트 기록이랑 캘린더 연동하지마 보기 복잡해지니까"` — 차트 캡슐 선택과 달력 `.is-view` 링 연동 제거.
- `"점 여섯개 표시 없애고 그냥 어디든 꾹 누르면 이동할 수 있게"` · `"만들어진 기본 위젯 크기 설정 변경하지말고"` · `"직접 조정했을때만 가로세로 길이 조절"` · `"타이머는 원래 자리에 들어가지도 못하네"` — 그립 삭제, 카드 표면 꾹 누르기/끌기 이동, 이동·스왑 시 각 카드 고유 크기 보존, 타이머 원래 자리 복귀, 손상 저장값 정리.
- `"타이머는 크기 조절도 안되고 누르면 배경 제거되는것도 기능 왜 안되냐"` + `"50:00 왼쪽 5 잘림"` + `"클릭하면 간단히 보기/전체 보기 전환" 툴팁 제거 — 타이머 카드 리사이즈(링 중앙), 링 클릭 간단히 보기(투명), 입력칸 클리핑 수정, 툴팁 삭제.
- `"설정도 안열리고 초기화 기능도 없어지고"` — 홈에서 설정(⚙) 팝업이 안 열리던 문제 수정(원인: today-mode에서 `.settings-wrap` 통째 `display:none` + 중복 `id="home-nav"`), 초기화 버튼(할 일·데이터·전체·레이아웃) 복구.
- `"메모 상단 왼쪽꺼 필요없잖아 지워"` — 메모 패널 상단 왼쪽 [≡|체크] 새 메모 종류 토글 제거.
- 레일 정리(1안): 중복 `프로젝트`·`할 일` 제거 → **홈·캔버스·메모·보관함** 4개.

#### 64.2 변경
- `prototype/src/home41.js`
  - `dayDoneCount(st, dayKey)` = `pastDayHistory(st, dayKey).length` — 캡슐 높이와 ‘완료 기록’ 목록이 **같은 필터**(노트·스티키·프로젝트 루트 제외 · 프로젝트 하위 작업은 그날 실제 완료 기록이므로 포함+프로젝트 이름 뱃지 · `localDateKeyOf(completedAt)` 로컬 날짜 일치)를 쓴다.
  - 캡슐 높이 공식: `c>0 → 30 + (c/max)×70 (%)`, `c=0 → 20% 스텁`, `max = max(1, 이번 주 7일 c)`. 오늘도 같은 공식. `data-done`·제목/aria에 `N개 완료`.
  - 캡슐 클래스 `is-past` / `is-today` / `is-future` / `is-sel` / `is-zero`(과거 0건).
  - `localDateKeyOf(iso)` — UTC ISO 완료 시각을 로컬 날짜 키로 변환(자정 경계 오차 방지).
  - `renderSide`: 달력 `.is-view`·`viewDay` 결합 제거(달력은 `.is-sel`·`.is-today`만).
  - 카드 그립(`gripHtml`·`GRIP_SVG`·`data-h41-grip`) 전면 삭제(5카드) · r42의 우측 컴팩트 위젯 미니 전환 가로막기 제거 · `focusEl.classList.toggle('is-mini', twFocusMini())` · 설정 `#btn-reset-layout` 연결(Undo 1단계).
  - 버전 `r17-20261231e`.
- `prototype/src/home41-layout.js` (r45 재작성)
  - **12열 같은-폭 그리드**(`H41_COLS=12`, `H41_LAYOUT_VER=2`, `pplan.h41.layout.v1`): 기본 `today 1,1,6 · unsched 7,1,3 · side 10,1,3 · projects 1,2,9 · focus 10,2,3`(h 0). 첫 이동 시 DOM 높이 스냅샷.
  - 이동: 그립 없음. 카드 비상호작용 표면을 **200ms 꾹 누르기**(`H41_HOLD_MS=200`) 또는 **6px 끌기**로 시작. `NO_DRAG_SEL`(버튼·입력·체크·할 일 행·달력·캡슐·프로젝트 카드·리사이즈 핸들 등) 위에서는 시작 안 함. `.is-drag-pending`/`.is-layout-dragging` grabbing 커서, 드래그 뒤 click 1회 삼킴.
  - `moveCardInLayout`: 각 카드의 `w`·`h` **불변**. 포인터가 가리키는 열·행으로 목표 계산 → 겹치면 밀려난 카드는 A의 원래 자리(자기 폭) → 안 되면 가까운 빈 자리. `isDefaultGeometry`면 `layout=null`(r43 CSS 픽셀 그대로 복귀).
  - `resizeCardInLayout`: 사용자가 핸들을 끌 때만 — 가로는 12열 칸 스냅(`H41_MIN_W`), 세로 px(`H41_MIN_H`: focus 150 등).
  - `normalizeLayout`: v2만 인정 · 범위 이탈/겹침이면 null → 저장값 제거(손상된 r44 v1·늘어난 카드 탈출).
- `prototype/src/timewidgets.js`: `syncFocusModeDom` 호스트에 `.h41-focus-card` 포함 · `title="클릭하면 간단히 보기 / 전체 보기 전환"`(링·중앙·스톱워치) 제거 · aria에서 문구 제거.
- `prototype/src/memo-panel.js`: 패널 상단 왼쪽 `.memo-add-modes`(텍스트/체크리스트 새 메모 종류 토글) 제거 · 보기 방식 토글·`+ 새 메모` 유지.
- `prototype/index.html`: 레거시 aside `id="home-nav-legacy"`(중복 id 제거) · 레일 내비 4항목(프로젝트·할 일 제거) · 설정에 `#btn-reset-layout` + 안내 문구 · 버전 `r17-20261231e`.
- `prototype/styles.css`: 주간 캡슐 색 토큰·규칙(다크 과거 `#52627A`/hover `#6B7E9B`/0건 `#334155` · 미래 `#151B26` · 선택 `#93C5FD` 막대 + 요일 알약, 큰 박스 제거 · 라이트 `#94A3B8`/`#64748B`/`#CBD5E1`/`#E5EAF2`/선택 `#4B49D6`) · `.h41-empty` keep-all/anywhere · 달력 `.is-view` 제거 · today-mode `.settings-wrap` 0크기+overflow visible(팝업 표시, #settings-btn만 숨김) · `.h41-card.is-drag-pending`/`.is-layout-dragging` grabbing · `.h41-resize` 18px·평소 opacity .38 · `.h41-circular` mini 스킨(`.h41-focus-card.is-mini` 투명·테두리·패딩 제거·탭 숨김·링 148px) · 타이머 입력칸 92px/21px · `.h41-focus-widget .tw-focus` 가로 중앙 정렬.
- `prototype/tests/r41-selftest.html`: A1(레일 4항목) · B1/B3(과거 0건·미래 캡슐 색) · F7 · **F12 r45 주간 캡슐**(데이터=행 수=높이·선택 알약·달력 비연동·색) · **F13 r45 카드 이동**(그립 0·꾹 누르기·크기 보존 스왑·타이머 원래 자리 복원) · **F14 r45 크기 조절**(타이머 포함) · **F17 설정/초기화** · **F18 타이머 간단히 보기/입력칸/툴팁** · **F19 메모 툴바** · **F20 빈 상태** → **65검사**.
- `verification/run_static_checks.py`: r45 검사로 갱신·추가 → **797검사**(대비 264쌍).

#### 64.3 검증 (로컬 Headless Chromium 1440×900)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **797 / 797**(WCAG 대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **65 / 65**(페이지 오류 0).
- 실데이터 대조(동기화 문서 `pplan_doc:jenyu_il5EkdWuucIH`, 라이브 실측): 완료 항목 2개 — `터미널 마취통증의학과`(프로젝트 하위 작업) 2026-12-30T05:14Z→12-30 KST, `계란이랑 김(와마트)` 2026-12-31T02:18Z→12-31 KST. 주간 캡슐 집계 수 = 월0 화0 수1 목1 금0 토0 일0 → max 1 → 수 100%·목 100%·나머지 20% 스텁(사용자 스크린샷의 `수` 막대 100%·`월/화` 20%와 일치). 라이브에서 12.30(수) 캡슐 클릭 → `12.30 (수) 완료 기록`에 `터미널 마취통증의학과` 1행 표시(수 100% 막대와 일치).
- 실측: 다크 과거 0건 `rgb(51,65,85)`(20%) · 오늘 `rgb(59,130,246)` · 미래 `rgb(21,27,38)`(20%) · 라이트 과거 0건 `rgb(203,213,225)` · 미래 `rgb(229,234,242)` · 선택 과거 요일 라벨 알약 box-shadow + 막대 `rgb(147,197,253)` · 선택 캡슐 배경 투명·그림자 none · 달력 `.is-view` 0.
- 이동: 포커스→프로젝트 왼쪽 = 타이머 3칸(321px)·프로젝트 9칸(995px) 각자 크기 유지 · 프로젝트 오른쪽으로 다시 끌면 기본 배치(r43 300px/1016px) 복원 · 리사이즈: 오늘 +64px(504) · 프로젝트 9→4칸 · 타이머 +96/-160(최소 150) 저장 일치.
- 타이머 간단히 보기: 링 클릭 → 카드 배경/테두리 투명·탭 숨김·링 148px, 다시 클릭 복귀 · 숫자 클릭은 입력칸(92×21px, `50:00` 잘림 0) · ▷/↻ 클릭은 미니 전환 아님.
- 설정: ⚙ 클릭 → `#settings-popup` 380px 폭 화면 안에 표시 · 초기화 4버튼(할 일·데이터·전체·레이아웃) 보임 · 레이아웃 초기화 → 기본 배치 복귀.

#### 64.4 배포·라이브 검증
- `main` **`8764ce1fea53ac60b67cbbc0bb8060d981bac41c`**(기능 `bce8c77` + 완료 기록 하위 작업 포함 수정 `8764ce1`) 푸시 · Pages 배포 완료 · 라이브 자산 버전 `r17-20261231e`.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r45_live_report.json`).
- 운영 라이브 셀프테스트 **65 / 65** · 페이지 오류 0 · 라이브 실측: 다크 홈 `overflow 0` · 캡슐 과거 0건 `rgb(51,65,85)`/과거 1건 `rgb(82,98,122)`(65%)/오늘 `rgb(59,130,246)`(100%)/미래 `rgb(21,27,38)` · 라이트 `rgb(203,213,225)`/`rgb(148,163,184)`/`rgb(75,73,214)`/`rgb(229,234,242)` · 그립 0 · 레일 `home/canvas/notes/archive` · `월` 클릭 → 선택 캡슐 배경 투명·그림자 none·요일 알약·막대 `rgb(147,197,253)`·달력 `.is-view` 0 · 타이머 입력칸 92×30.1px(링 116px, `50:00` 넘침 0) · 간단히 보기 배경/테두리 투명·탭 none·링 148px · 설정 팝업 380×530.6 표시·초기화 4버튼.
- 라이브 캡처: `browser/r45-LIVE-dark-past.png`(월 선택) · `browser/r45-LIVE-dark-home.png` · `browser/r45-LIVE-light-home.png` · `browser/r45-LIVE-dark-input.png` · `browser/r45-LIVE-dark-mini.png` · `browser/r45-LIVE-dark-settings.png` · `browser/r45-LIVE-real-sync-click30.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 64.5 참고·한계
- 캡슐 높이는 ‘그날 완료한 단독 할 일 수’(완료 기록 목록과 동일)를 주간 최대값으로 정규화한 상대 높이다 — 그날 예정이던 미완료 항목은 집계하지 않는다(과거의 분모는 기록에 남지 않으므로). 최대값이 1건이면 그 한 날이 100%가 된다.
- 커스텀 배치는 12열 같은-폭 그리드 기반으로 r44 v1 저장값과 섞이지 않는다(v2만 로드, v1은 자동 폐기). 첫 이동 시 기본 r43 배치에서 12열 폭으로 미세하게 바뀐다(≤7%).
- 모바일 하단 탭(오늘·목록·캔버스)은 중복 항목이 없어 그대로 두었다.

---

### 65. r46 — 과거 완료 기록 편집·체크해제·삭제(Undo) · 레일 팝오버 앵커(알림·설정) · 캔버스 레일 호버 확장 · 레일 타이머 제거 · 울트라와이드 · 타이머 카드 여백/초기화/빈칸 클릭 · 선택 도구 필 상단 · 빈 상태 숨김 — 자산 버전 `r17-20261231f`

#### 65.1 요청 (2026-12-31)
- `"오늘할일 목록에서 과거 기록도 지우고 없애고 편집할 수 잇게 해줘 ㅡㅡ"` — `오늘 할 일` 카드의 지난 날 `MM.DD (요일) 완료 기록`(그동안 읽기 전용 `is-readonly`)을 **완료 취소(체크해제)·인라인 제목 편집·삭제(Undo)** 가능하게.
- 같은 실행에 반영된 추가 지시: 레일 알림/설정 팝오버가 레일과 겹치지 않게 · 캔버스 레일도 호버 시 라벨 펼침(오버레이, 본문 이동 0) · 홈 레일 타이머 버튼 제거 · 접힌 레일의 라벨·워드마크 글자 잔상 제거 · 초광폭(≥1800px)에서 홈 카드 폭 확장 · 타이머 카드 여백 축소·링 확대·초기화(↻) 링 바깥으로·카드 빈 표면 클릭으로 간단히 보기(꾹 누르기는 이동) · 캔버스 선택 도구 필을 하단 독 대신 상단으로 · 빠른 추가 열면 빈 상태 문구 숨김.

#### 65.2 변경
- `prototype/src/home41.js`
  - `historyRow(it, projTitle)`: `<li class="h41-item is-done is-history" data-h41-item data-h41-zone="history">` — `<button class="h41-check is-on" data-h41-act="check" aria-label="완료 취소">` · `<button class="h41-item-title" data-h41-act="rename">` · 프로젝트 뱃지 `.h41-done-proj` · `.h41-star` · `.h41-done-time`(14:14) · `.h41-item-acts`(연필 `제목 수정` · 휴지통 `삭제`). 편집 입력은 기존 `hmRename`/`startRename` 패턴 재사용(Enter·blur 저장, Escape 취소).
  - `handleAct('check')`: 과거 기록이면 `store.toggleDone(id)` 후 토스트 `'X' 완료를 취소했어요.` + `되돌리기`(`store.undo`) → `completedAt` 해제·프로젝트 진행률 재계산·주간 캡슐 높이/개수 즉시 갱신.
  - `handleAct('delete')`: 기존 삭제 액션(`deleteItems`) 그대로 사용, 토스트 `되돌리기` — 오늘 목록 행(`itemRow`)과 같은 즉시 삭제+Undo 방식.
  - `zoneOf`는 `history`에 null 반환(레이아웃 드래그 제외 유지). `viewDayTimerResets` 카운터 — 과거 기록 목록 클릭·편집 시작/종료 시 `armViewDayTimer()` 재시작(10분 자동 오늘 복귀 타이머 리셋), `getState()`에 노출.
  - `handleNav`: 알림→`ui.openBell(trigger)`(토글), 설정→`ui.openSettings(trigger)`, 타이머→`openTimerModal`; `openNav('timer')` 지원.
  - 타이머 카드 빈 표면 클릭 → `twToggleFocusMini()` (루트 캡처 pointerdown으로 이동 거리·시간 기록, 200ms/6px 미만의 짧은 클릭만; `[data-tw-act]·.tw-tabs·.tw-tab·.tw-time-input·.tw-time-edit·button·a·input·textarea·select·[data-h41-resize]` 제외).
  - 빈 상태 문구: 오늘/미정/사이드 카드에서 빠른 추가 입력이 열리면(`quickOpen`) 숨김.
  - 모든 import 버전 `?v=r17-20261231f`.
- `prototype/src/app.js`
  - `RAIL_EXPANDED_W=200` · `anchorEdgeRight(anchor)`(=`max(anchor.right, rail.left+200)` for `#home-nav, #canvas-nav`) — `positionQuestionPopup`·`openSettingsPopup` 팝업 `left = anchorEdgeRight + 10` (rAF+240ms 재적용).
  - `handleTvNav`가 트리거 요소를 전달; `fromAlertTrigger`/`fromSettingsTrigger`에 `[data-h41-nav="alerts"|"settings"]` 포함. 버전 f.
- `prototype/src/canvas.js`: `#selection-bar` 안으로 들어온 뒤 발생하는 이벤트가 캔버스 팬/선택/더블클릭/컨텍스트메뉴를 일으키지 않도록 가드(`e.target.closest('#selection-bar')`). 버전 f.
- `prototype/index.html`: 홈 레일 타이머 버튼 제거 · `#canvas-nav` 내부를 `.cv-nav-inner`로 감쌈 · `#selection-bar`를 `#canvas-viewport` 첫 자식으로 이동(absolute, `top:10px`) · 버전 f.
- `prototype/styles.css`
  - `.h41-item.is-readonly` 규칙 제거 → `.h41-list.is-history .h41-item-title:hover`·`.h41-check:hover`, `hover: none` 기기에서 `.h41-item-acts{opacity:.85}` (데스크톱은 호버/포커스 시 표시 — 터치·키보드 접근 가능).
  - r46 추가 블록: `@media (min-width:1181px){ .h41-main{max-width:none;padding:0 28px 20px} }` · `@media (min-width:1800px){ .h41-grid{grid-template-columns:minmax(0,2.05fr) minmax(0,1fr) minmax(300px,.62fr)} .h41-progress-card{flex-basis:260px} .h41-prog-pct{font-size:46px} .h41-week{max-height:360px} }` · `@media (min-width:1800px) and (min-height:1000px){ .h41-grid{grid-template-rows:clamp(520px,calc(100vh - 560px),640px) auto} }`.
  - 캔버스 레일: `.cv-nav-inner`(64px, absolute, hover/is-open 시 200px + 그림자, 라벨 표시, 본문 이동 0) · `.tv-nav-badge` relative.
  - 접힌 레일 라벨/워드마크: `.h41-nav-label`, `.h41-brand-word`, `.canvas-mode .cv-nav .cv-nav-label` `opacity:0; visibility:hidden; pointer-events:none` → 호버/is-open/is-pinned에서 표시, `.canvas-mode .cv-nav .tv-nav-item{font-size:0}`.
  - `body.canvas-mode #selection-bar.selection-bar{top:10px;bottom:auto;cursor:default}`.
  - 타이머 카드: `.h41-focus-card{padding:9px 12px 7px;cursor:pointer}` `.tw-focus` gap 4px · `.tw-tab` 23px · `.tw-pane` min-height 134px · `.tw-ring-wrap` 132px · `.tw-ring-center` padding 8px 8px 0 · `.tw-time-lg` 30px(is-long 20px) · `.tw-time-input` 23px/100px · `.tw-ring-play` 32px · `.tw-ring-reset` 30px, `right:-36px;bottom:0` · 미니 링 148px 유지.
- `prototype/tests/r41-selftest.html` (65 → **76 검사**)
  - A1(레일 홈 = 홈·캔버스·메모·보관함 + 알림/테마/설정 3항목, 타이머 없음, 접힘 라벨 hidden/opacity 0) · E6·F6 `openNav('timer')` · F12 과거 기록 대화형(읽기 전용 아님) · F18 입력칸 23px · F9 r46 타이머 기하(링 132·30px·32px·초기화 바깥) · F11 `justify-content` `flex-end|flow-end` 허용 · F30 카드 높이 180~192(실측 187) · F22/F27/F30/F31 새로고침 뒤 `D(pc)/W(pc)` 현재 문서 참조 · F21 픽스처는 `ST(pc)` 현재 스토어.
  - **F21–F31**: 과거 기록 체크해제+캡슐 `data-done` 감소+Undo · 인라인 편집 저장/Undo/Escape · 삭제+캡슐 감소+Undo · 프로젝트 하위 작업 `.h41-done-proj` 뱃지·프로젝트 진행률 갱신·Undo · 타이머 리셋 카운터 증가 · 홈 레일 팝오버 앵커 · 캔버스 레일 확장(64→200, 콘텐츠 시프트 0)과 팝오버 · 캔버스 레일 타이머 없음 · 빠른 추가 시 빈 상태 숨김 · 타이머 카드(132px·30px·초기화 위치·빈칸 클릭 미니 전환·꾹 누르기 미전환) · 선택 도구 필 `#canvas-viewport` 내부·상단 규칙.
- `verification/run_static_checks.py`: `ver_r='r17-20261231f'`(+이전 e 허용), `is-readonly` 부재, r46 마커(F21–F31), 레일·타이머·울트라와이드·선택 필·캔버스 레일 규칙 검사 → **804검사**.

#### 65.3 검증
- `run_static_checks.py` **804 / 804** · `run_logic_tests.py` **808 / 808** · `run_dom_smoke.py` **54 / 54** · 라이브 `tests/r41-selftest.html` **76 / 76**(`PASS 0 76`).
- 라이브 실측(1920×945, `#sync=jenyu_il5EkdWuucIH`, 다크): `overflow 0` · 카드 today 992·unsched 484·side 300·projects 1492·focus 300×187 (≥1800px 규칙 적용) · 주간 캡슐 완료 [월0 화0 수1 목12 금0 토0 일0].
- 과거 기록(12.30 수): `12.30 (수) 완료 기록` 100% 1/1 · 행 `터미널 마취통증의학과` + 뱃지 `연말정산 체크` + `14:14` + `완료 취소`/`제목 편집`/`제목 수정`/`삭제` 버튼 · 호버 시 연필·삭제 아이콘 표시 · 제목 클릭 → 인라인 입력칸(active) → **Escape로 취소, 저장 안 함**(원래 제목 유지). 실데이터는 바꾸지 않음.
- 타이머 카드: 카드 300×187 · 링 132×132 · 시간 30px · 초기화 30×30 `right:-36px, bottom:0`(링과 6px, 리사이즈 핸들과 27px).
- 레일: 호버 시 200px 오버레이 · 알림 팝오버 left 210 · 설정 팝오버 left 210(레일과 겹침 없음).
- 캔버스: 레일 호버 시 64→200px 오버레이, 라벨 표시, 본문 이동 0 · 위젯 선택 시 선택 도구 필이 상단 중앙에 표시(하단 줌 컨트롤 가림 없음).
- 검증 중 실수로 `계란 1판 사 오기 (와마트)` 완료 체크가 눌렸으나 즉시 `되돌리기`로 원복(완료 처리 상태 복귀 확인). 캔버스 줌 200%→100% 복원, 저장된 캔버스 보기 팬이 (24,16)→(40,42.5)로 약 16/26px 이동(데이터 무관).

#### 65.4 배포·라이브 검증
- `main` **`d97d8676e36fb2f2b686f1b71ca0e0f44b08c1f4`** — 기능 `5f9ebaa` · 라벨 숨김 `2cd0992` · 셀프테스트 수정 `b0977c6`→`de65a47`→`b052913`→`d97d867` 푸시 · Pages 배포 완료 · 자산 버전 `r17-20261231f`.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r46_live_report.json`).
- 라이브 캡처: `browser/r46-LIVE-past-edit-dark.png` · `browser/r46-LIVE-past-edit-active.png` · `browser/r46-LIVE-rail-alerts.png` · `browser/r46-LIVE-rail-settings.png` · `browser/r46-LIVE-canvas-rail-hover.png` · `browser/r46-LIVE-canvas-selbar-top.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 65.5 참고·한계
- 과거 기록 삭제는 `confirmDelete` 모달 없이 즉시 삭제 + `되돌리기` 토스트(오늘 목록 행과 동일). `confirmDelete` 설정은 기존대로 캔버스에만 연결.
- 셀프테스트는 같은 origin의 localStorage를 `clearAllData()`로 초기화하고 픽스처를 넣으며 같은 동기화 코드로 재연결된다 — 라이브에서 셀프테스트를 돌린 뒤 `#sync`로 앱을 열면 당시 픽스처(`셀프테스트 오늘 추가`, `r43 아래추가 …`, `r42 …`)가 실제 동기화 문서에 함께 보인다(이미 이전 라운드부터 있던 항목). 실제 사용자 항목과 섞여 있으니, 정리하려면 사용자 확인 후 `셀프테스트`/`r42`/`r43 아래추가` 제목 항목만 골라 삭제하는 편이 안전하다.
- 울트라와이드(≥1800px)는 원격 브라우저 뷰포트가 1920×945라 그 폭에서만 실측했다(2560×1360 캡처는 미수행, 높이 ≥1000px 행 확장 규칙은 셀프테스트 CSS 검사로만 확인).

---

### 66. r47 — 간단히 보기(미니) 타이머·스톱워치 전역 플로팅 · 캔버스 레일/팝업 z-order · 툴바 오른쪽 정렬 · 홈 카드 1/3 높이 상한 · 리사이즈 스마트 가이드 · 집중 도구 우클릭 '캔버스에 올리기' 복원 · 프로젝트 가로 스크롤 · 셀프테스트 격리 — 자산 버전 `r17-20261231g`

#### 66.1 요청 (2026-12-31)
- `"아 그리고 타이머 나 스톱워치 간단모드로 해두면 어디든 겹쳐서 위로 보일수 있게 하자"` — 간단히 보기(미니)를 홈 카드 안이 아니라 화면 전체 위에 뜨는 플로팅 링으로.
- `"아니 모바일화면은 일단 하지마 나중에 한번에 하게"` — 모바일 화면은 손대지 않음(`mobile.js` 변경 0).
- `"알림이나 설정 목록 가려진다 그리고 이렇게 닫아도 보이네"` — 캔버스에서 레일 알림·설정 팝업이 `오늘` 위젯 뒤에 묻히고, 레일이 접혀도 팝업이 210px 자리에 남아 떠 보이던 문제.
- `"위에 새노드 포스트잇 이것도 오른쪽으로 옮겨야할듯"` — 캔버스 상단 툴바를 오른쪽 정렬.
- `"할일이랑 예정, 미정은 화면크기에 따라 조절할 수 있나? 화면의 1/3 이상 넘어가서는 절대 안됨. 그때부터는 사용자가 직접 크기 늘리지 않는한 스크롤로 표시"` — 기본 카드 높이를 화면 높이 1/3 이하로 상한, 내부 스크롤.
- `"그리고 전체적으로 넓이조절할때 그 안내선도 표시해줘 옆 목록이랑 자석?기능도 넣어주면 좋고"` · `"길이 자석 일직선되게"` — 리사이즈 스마트 가이드 + 자석 정렬.
- `"홈에서 타이머 오른쪽버튼누르면 캔버스에 올리기하는 기능 어디갔어?"` — r41 에서 빠진 집중 도구 카드 우클릭 메뉴 복원.
- `"좌우 화살표 뿐만 아니라 가로이동 스크롤도 넣어줘"` — 진행 중 프로젝트 가로 스크롤바 + 세로 휠→가로 스크롤.
- 테스트 안전: 셀프테스트가 실제 동기화 문서(`jenyu_il5EkdWuucIH`)로 픽스처를 올리지 않도록 격리.

#### 66.2 변경
- `prototype/src/timewidgets.js`
  - **전역 플로팅 링**: `MINI_POS_KEY='pplan:focus-mini-pos'` · `FLOAT_DRAG_DIST=6` · `FLOAT_CLICK_MS=200` · `syncFocusFloat()` 가 `#tw-mini-float`(body 자식, `position: fixed`)를 만들고 `html/body.tw-float-on` 토글. `focusMini && !body.mobile-mode` 일 때만 표시.
  - 드래그: `pointerdown`(토글/리셋/시간편집/입력/탭 버튼 제외) → window capture `pointermove` 6px 이상 = 이동(viewport 안으로 clamp, `miniPos` 갱신) → `pointerup` 에서 저장 + 350ms click 억제. 200ms 미만·6px 미만 짧은 클릭(미니토글 영역)만 `twToggleFocusMini()`.
  - 미니 해제 시 `maybeExpandToHome()` — 비-홈 화면이거나 `#h41-drawer`(메모/보관함)가 열려 있으면 `onExpandToHome` 콜백.
  - `twFocusFloatState()`(테스트 훅) · `storage`/`resize` 동기화 · `initTimeWidgets({ onExpandToHome })`.
- `prototype/src/home41.js`
  - `initTimeWidgets` 에 `onExpandToHome: () => { closeDrawer(); ui.setPcView('today'); }` · 컨트롤러에 `closeDrawer` 노출.
  - 집중 도구 카드(`#h41-focus`) **우클릭 메뉴**(`.h41-focus-menu`, z 470): `캔버스에 올리기`(`store.showWidgetOnCanvas('focus')` + `캔버스로 가기` 토스트) · `간단히 보기/전체 보기` 토글 · 바깥 클릭/Escape 닫기. 우클릭 pointerdown 은 카드 토글에서 제외.
  - 진행 중 프로젝트 트랙 wheel(비-passive): `deltaY` → `scrollLeft`(Shift+휠·가로 deltaX 는 그대로).
  - `ResizeObserver` 로 `#h41-today/#h41-unsched`(356px 미만)·`#h41-side`(372px 미만)에 `.is-compact-h` — 달력·여백 촘촘 + 목록 내부 스크롤.
- `prototype/src/home41-layout.js`
  - `H41_SNAP_PX=10` · 리사이즈 중 다른 카드의 `left/right/top/bottom` 가장자리 ±10px 안이면 일직선 스냅(높이는 px, 폭은 그 가장자리에 맞는 열 칸) · `[data-h41-guide="v|h"]` 1px `#3B82F6` 가이드(body fixed, z 460) · `startDrag`/`endDrag` 에서 `hideGuides()`.
- `prototype/src/app.js`
  - `ISOLATED_TEST`(`?isolated=1|?selftest=1`): 별도 IndexedDB `life-os-v3-db-selftest` · 자동 동기화 연결 없음 · `activateSync` 즉시 `false`.
  - 알림·설정 팝업을 `document.body` 로 포털(`ensurePopupInBody`). 레일에서 열면 그 레일(캔버스/홈)에 `is-popover-locked` 를 붙여 닫힐 때까지 펼침 고정 · `MutationObserver` 로 어떤 경로로 닫혀도 해제 · resize 시 재배치 · `hideSettingsPopup()` · 바깥 클릭 예외에 `#settings-popup` 포함.
- `prototype/styles.css` (r47 블록 추가)
  - `.tw-mini-float { position: fixed; z-index: 390 }`(드로어 380 위 · 모달 400 아래) · 유리 원판(`.tw-ring-wrap::before`) · 스톱워치 미니 컨트롤 표시 · `html.tw-float-on` 이면 각 화면 안 미니 링 숨김.
  - `.canvas-mode .cv-nav { z-index: 70; }`(고정 위젯 레이어 45 · 툴스트립 35 위) · `.is-popover-locked` 펼침/라벨 규칙(캔버스·홈 레일).
  - `.canvas-toolstrip { justify-content: flex-end; padding: 7px 22px 7px 12px }` · `#active-filter-chips { order:-1; margin-left:auto }` — 툴바는 오른쪽 끝, 필터 칩은 툴바 왼쪽.
  - `.h41-grid { grid-template-rows: min(clamp(440px, calc(100vh - 580px), 520px), calc(100vh / 3)) auto }`(+1800px·1000px 규칙도 `min(..., calc(100vh / 3))`) · `.h41-grid:not(.is-custom) > #h41-today/#h41-unsched/#h41-side { max-height: calc(100vh / 3) }` · 커스텀(수동 리사이즈)은 상한 없음 · `.is-compact-h` 달력 축소 규칙.
  - `.h41-proj-track` 가로 스크롤바(`scrollbar-width: thin` · `::-webkit-scrollbar 6px` · 썸 알약) · `.h41-smart-guide` · `.h41-focus-menu`.
- `prototype/tests/r41-selftest.html` (76 → **86검사**): iframe 주소에 `isolated=1` · F16 초기화 기대값을 1/3 상한으로 갱신 · **F32–F41** 추가(1/3 상한+내부 스크롤 · 수동 리사이즈 초과 허용/초기화 · 스마트 가이드 자석 정렬 · 전역 플로팅(홈·캔버스·메모·보관함) · 드래그 저장/컨트롤/짧은 클릭 종료/캔버스→홈 복귀 · 캔버스 레일 z·툴바 오른쪽 · 캔버스 알림·설정 팝업 최상단 · 우클릭 캔버스에 올리기 · 프로젝트 가로 스크롤 · 격리 검사).
- 자산 버전 **`r17-20261231g`** (index.html + src 12개 + r29/r33/r36 셀프테스트 import) · `verification/run_static_checks.py` **815검사**(r29 initialSync 표현 갱신 · r47 검사 11개 추가).

#### 66.3 검증 (로컬 Headless Chromium 1440×900)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **815 / 815**(대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **86 / 86**(페이지 오류 0).
- 높이 상한: 1440×900(100vh/3=300)에서 오늘·미정·캘린더 카드 **300px**(이전 440) · 달력 147px(축소) · 다가오는 일정 132px·목록 내부 스크롤 · 오늘 목록 16건 추가해도 카드 300 유지·내부 스크롤 · 수동 리사이즈 ↓70px → 372px 저장(상한 초과 허용) · 레이아웃 초기화 → 300px·저장 제거.
- 스마트 가이드: ↓4px → 형제 바닥선 459px 에 자석 정렬(300 유지) + 가로 1px `rgb(59,130,246)` 가이드 · 가로 리사이즈 → 미정 카드 오른쪽 선과 일직선 정렬 + 세로 가이드 · pointerup 즉시 `[hidden]`.
- 전역 플로팅: 홈 링 클릭 → `#tw-mini-float` fixed · z 390 · 172×168(링 148) · 카드 안 링 `visibility:hidden` · 캔버스/메모 드로어(z 380)/보관함 드로어 위에서 elementFromPoint 가 플로팅 링 · 링 드래그(-260,-150) → 위치 저장 `{left,top}` · 재생/초기화 동작 · 짧은 클릭 → 미니 해제·홈 카드 복귀 · 캔버스에서 짧은 클릭 → 홈으로 전환 후 카드 복귀.
- 캔버스: 레일 z 70 > 고정 레이어 45 · 호버 확장 200px 이 위젯 위(`elementFromPoint` = rail) · 툴바 right 1418(strip right 1440, 여백 22px) · 알림 팝업 body 포털 z 900(좌 210, 레일 200px 고정 유지, 안쪽 `elementFromPoint` = 팝업) · Esc 닫힘 → 잠금 해제 · 설정 팝업 z 950 동일.
- 우클릭 메뉴: `캔버스에 올리기` → `canvas.workspace.widgets.focus.present=true` + 토스트 · `간단히 보기` → 미니 ON · Esc 닫기.
- 가로 스크롤: 트랙 978px 에 1,206px 넘침 · `scrollbar-width: thin` · 휠 deltaY 120 → `scrollLeft 120`·`defaultPrevented` · 화살표 유지.

#### 66.4 배포·라이브 검증
- `main` **`a87aa912773fa38812f26c37ef35b9d107a1eaac`** 푸시 · Pages 배포 완료 · 라이브 자산 버전 `r17-20261231g`.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r47_live_report.json`).
- 운영 라이브 셀프테스트 **86 / 86** · 페이지 오류 0 (새 브라우저 컨텍스트 · iframe `isolated=1`).
- 라이브 실측(라이브 배포 페이지 · `?isolated=1` 격리 컨텍스트에서 픽스처 주입 — **실제 동기화 문서에 쓰기 없음**): 다크 홈 카드 today/unsched/side 300px(100vh/3) · 라이트 동일 · 프로젝트 트랙 978→1,206px · 미니 플로팅 메모 드로어 위(z 390>380) · 캔버스 오늘 위젯 위(z 390) · 캔버스 레일 z 70·호버 200px 이 위젯 위 · 툴바 오른쪽 1418/1440 · 알림 팝업 body·z 900·팝업 히트·레일 고정 200px · 설정 팝업 body·z 950.
- 라이브 캡처: `browser/r47-LIVE-mini-float-canvas.png` · `browser/r47-LIVE-mini-float-memo.png` · `browser/r47-LIVE-canvas-rail-hover-z.png` · `browser/r47-LIVE-canvas-alerts-top.png` · `browser/r47-LIVE-canvas-settings-top.png` · `browser/r47-LIVE-home-cap.png` · `browser/r47-LIVE-light-home.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 66.5 참고·한계
- **셀프테스트 격리**: `r41-selftest.html` 의 iframe 은 `?r41test=1&isolated=1` 로 열린다 — `ISOLATED_TEST` 이면 자동 동기화 연결 없음·`activateSync` 차단·IndexedDB 도 `life-os-v3-db-selftest` 를 써서 사용자의 실제 로컬 데이터와 동기화 문서를 건드리지 않는다. 이전 라운드에서 실제 동기화 문서에 섞인 셀프테스트 픽스처(`셀프테스트 …`, `r42 …`, `r43 아래추가 …`)는 이번에도 삭제하지 않았다(사용자 확인 필요).
- 홈 카드 1/3 높이 상한은 기본 배치(`.h41-grid:not(.is-custom)`)에만 적용된다. 카드를 한 번이라도 옮기면 12열 커스텀 배치가 되며 그 시점 DOM 높이(≤1/3)를 px 로 스냅샷한다 — 수동으로 크기를 늘린 카드는 그대로 1/3 을 넘길 수 있고, 초기화하면 상한으로 돌아온다.
- 다가오는 일정(캘린더 카드)은 1/3 상한에 맞춰 `.is-compact-h` 로 달력 칸(21px)·여백을 줄이고 목록만 내부 스크롤한다. 6행 달(시작 요일이 늦은 달)에서는 목록 영역이 더 좁아질 수 있다.
- 플로팅 링은 데스크톱 전용이다(`body.mobile-mode` 에서는 숨김) — 모바일 화면은 이번에 손대지 않았다.
- 플로팅 링의 시간 숫자를 클릭하면 시간 직접 입력, 링 가장자리(빈 부분)를 짧게 클릭하면 전체 카드로 복귀한다(홈 미니 모드와 같은 규칙).

### 67. r48 — 미니 해제 시 홈 강제 이동 제거 · 캔버스 집중 도구 통일 · 내비 통일/고정 밀기 · 상단바 테마 스위치 · 캔버스 1/3 높이 상한 · 툴바 클리핑 · 미니맵 · 도킹 접힘 · 커스텀 홈 세로 분리 — 자산 버전 `r17-20261231h`

#### 67.1 요청 (2026-12-31)
- `"집중도구 노드에서 한번 더 누르면 홈으로 돌아가서 배치되는데? 배경생길때"` — 캔버스(또는 메모/보관함 드로어)에서 플로팅 미니 링을 짧게 눌러 미니를 풀면 홈으로 강제 이동하던 r47 회귀.
- `"집중도그 캔버스로 올리면 타이머랑 스톱워치 변경 사라지네. 집중도구 카테고리는 노드에서만 보이고?디자인 통일시켜라"` — 캔버스 집중 도구 위젯을 홈 `#h41-focus` 카드와 같은 모양(타이머|스톱워치 탭 · 제목줄 없음 · 132px 링 · 30px 숫자 · ↻ 위치).
- `"그리고 할일 사라지고 아래 이지랄됐는데 원인이 뭐냐"`(스크린샷) — 하단 도킹 영역에 위젯이 접혀 들어가면 빈 검은 구역(약 220px)이 남고 오늘 위젯이 2px 슬리버로 사라지던 문제.
- 같은 날 이어진 r48 범위: 홈 1행 높이를 화면 절반(`clamp(300px, 50vh, 580px)`)으로 되돌리고 캘린더는 r46 원래 크기(28px 칸 · row-gap 2px · 점 5px bottom 4px)로 원복(r47 1/3 상한·`is-compact-h` 축소 제거) · 캔버스 `오늘·예정·미정` 위젯은 화면 높이 1/3 상한 + 내부 스크롤(수동 리사이즈 예외) · 캔버스 상단 툴바가 화면 오른쪽 밖으로 잘리던 문제 · 레일 고정(📌) 시 본문을 200px 로 밀어내기(홈·캔버스) · 레일 테마 순환 버튼 → 상단바 3단 아이콘 스위치(☀ 라이트 · ◐ 혼합 · 🌙 다크) · 캔버스 내비를 홈 내비와 같은 구성(로고 · 홈·캔버스·메모·보관함 · 알림·설정 · 핀) · 미니맵 토글이 안 보이던 문제 · 커스텀 홈 배치에서 오른쪽 캘린더만 늘려도 왼쪽 아래 '진행 중 프로젝트'가 밀려 내려가던 문제 · 라이트 테마 그림자만 완화 · Undo/Redo 가 확대·팬(카메라)까지 되돌리던 문제 · 홈 목록 얇은 스크롤바.

#### 67.2 변경
- `prototype/src/timewidgets.js`
  - `expandCb` · `maybeExpandToHome()` · `twFocusMini(args, cb)` 콜백을 제거. 짧은 클릭(200ms 미만)으로 미니를 풀면 **어떤 화면에서도 홈으로 이동하지 않는다**(현재 뷰·드로어 유지, 캔버스는 그 자리에서 집중 도구 위젯이 펼쳐짐).
- `prototype/src/canvas.js`
  - **하단 도킹 접힘 회귀 원인·수정**: 도크 높이는 `Math.max(ws.dock[side].size, dockSpan*120)` 인라인 px 로 고정되어 위젯이 다 접혀도 220px 검은 구역이 남았다. 또 도크 위젯은 `container-type: inline-size` 라 `is-collapsed`(width:auto + flex 0 0 auto) 가 되면 내재 폭이 0 → 폭 2px 슬리버로 사라졌다(오늘 위젯이 사라져 보인 원인). → `allCollapsedHome`(도크 전체 접힘 또는 도킹 위젯이 모두 접힘)이면 `is-strip-collapsed` 클래스를 붙이고 인라인 높이/폭을 비운다. CSS 로 접힌 도크는 탭 한 줄(약 53px), 접힘 위젯은 최소 폭 180px·44px 가로 탭으로 보이고 ⌃ 클릭으로 즉시 펼쳐진다.
  - 가로로 이어지는 미니 토글: 미니 상태의 캔버스 집중 도구 위젯(호스트 본체)을 짧게 누르면 `hostMiniClick` → `twToggleFocusMini()` (드래그/클릭 판정은 기존 `fromMiniClick` 경로 재사용, 중복 이벤트 없음).
  - `fitWsWidgetsInViewport`: 자동 높이(`is-autoh`) 화면 고정 위젯의 최대 높이 `autoCap = Math.floor(innerHeight/3)` (수동 리사이즈 `is-manualh` 는 예외).
  - `buildWidgetEl`: 집중 도구 위젯에 `ws-w-focus-clean` 클래스를 붙이고 본문을 `<div class="h41-focus-widget" data-h41-focus-widget="1">${twFocusHtml()}</div>` 로 감싼다 — 홈 카드의 탭·링·숫자·↻ 규칙을 그대로 공유.
  - 미니맵 표시를 `state().settings.showMinimap !== false && state().canvas.showMinimap !== false` 로 통일(토글 버튼 활성·M 단축키 포함).
- `prototype/src/store.js`
  - `setSetting('showMinimap')` 가 `settings.showMinimap` 과 `canvas.showMinimap` 을 함께 저장(미니맵이 안 보이던 실제 원인: 설정은 `settings.showMinimap` 에 쓰고 canvas 는 `canvas.showMinimap` 만 읽었다).
  - `undo()`/`redo()` 는 `canvas.view`(zoom·pan)를 먼저 복사해 두고 작업 내역만 되돌린 뒤 그대로 복원한다. `setView()` 는 히스토리를 쌓지 않는다.
- `prototype/src/home41.js`
  - `onExpandToHome` 옵션 · `is-compact-h` ResizeObserver · 로컬 `pinned` 변수 제거. 내비 고정은 `PIN_KEY = 'pplan:h41-nav-pin'` 를 읽는 `isNavPinned()` 로 앱 전역과 공유.
- `prototype/src/app.js`
  - 상단바 테마 스위치: `#topbar-theme-switch [data-theme-opt]` 클릭 → `setThemeFromUi(...)`.
  - 내비 고정 공유: `NAV_PIN_KEY` · `getNavPinned/applyNavPinned/setNavPinned` · `pplan:nav-pin-change` · `#h41-pin, #cv-pin` 클릭 핸들러 · `renderAll()` 에서 `applyNavPinned()`.
  - `#btn-minimap` → `store.setSetting('showMinimap', !cur)`.
  - 캔버스 내비 '메모' 활성 표시(`#canvas-nav [data-tvnav="notes"]`)로 정리하고 옛 `#cv-nav-list/#cv-nav-memo` 참조 제거.
- `prototype/src/home41-layout.js`
  - 커스텀 배치를 12열 그리드 인라인 배치 대신 **절대 위치 + 앵커드 세로 쌓기**로: `colLeft/colSpanWidth` 로 x·폭, 카드 순서(행→열)로 y = 가로로 겹치는 위쪽 카드 바닥+16px. `rowAtYInCols` 로 드롭 행 판정도 가로로 겹치는 카드만 본다. `clearInline()` 이 position/left/top/width/height/그리드 height·position 초기화. → 오른쪽 `#h41-side` 를 길게 늘여도 왼쪽 `#h41-today/#h41-unsched` 아래 `#h41-projects` 는 제자리.
- `prototype/index.html`
  - `#canvas-nav`: `cv-nav-brand`(P.Plan 로고) + `홈·캔버스·메모·보관함`(data-tvnav home/canvas/notes/archive) + 하단 `알림·설정` + `#cv-pin`. 옛 `목록/캔버스메모` 항목 제거.
  - 레일 테마 순환 버튼 2개 제거 → `.topbar-right` 맨 앞에 `#topbar-theme-switch.theme-switch` (☀ light · ◐ hybrid · 🌙 dark, `data-theme-opt`).
  - 자산 버전 `r17-20261231h`.
- `prototype/styles.css` (r48 블록 8개 추가)
  - 홈 1행 `clamp(300px, 50vh, 580px)` · r47 1/3 상한·`is-compact-h` 제거 · 캔버스 `is-autoh.is-screen-fixed`(미도킹·미접힘·미니 아님) 위젯 `max-height: calc(100vh / 3)` + 본문 내부 스크롤.
  - 툴스트립 `max-width:100%; min-width:0; flex-wrap:nowrap; overflow-x:auto` · 툴바 `flex:0 1 auto; min-width:0; overflow-x:auto` · 버튼 `flex-shrink:0` · 칩 `order:-1; margin-left:auto; flex:0 1 auto; min-width:0`.
  - 내비 고정: `.h41-rail.is-pinned { flex: 0 0 200px; width: 200px }` · `.canvas-mode .cv-nav.is-pinned { width: 200px; flex: 0 0 200px }` + 내부 200px(호버는 오버레이 그대로).
  - 캔버스 내비 통일 스타일(브랜드·리스트·하단·핀) · 테마 스위치 알약(`.theme-switch`/`.theme-switch-btn.is-active`).
  - 캔버스 집중 도구: `.ws-w-focus-clean` 제목·아이콘 숨김, `.ws-w-head` 를 오른쪽 위 26px 호버 도구로만(평소 opacity 0) · `.h41-focus-widget` 래퍼.
  - 미니맵 z 55(위젯 레이어 45 위, 툴스트립·레일 아래).
  - 도킹 접힘 `.cv-dock.is-strip-collapsed`(padding 4px 6px, height auto) · 접힘 도킹 위젯 `min-width:180px !important; height:44px !important` 탭.
  - `.h41-grid.is-custom > .h41-card { grid-column:auto !important; grid-row:auto !important }` (절대 위치 좌표를 그리드 컨테이너 기준으로).
  - `html[data-theme="light"]` 한정 그림자 완화(플로팅 링·레일·토스트·카드·팝오버·드로어) · 홈 목록(`.h41-list-today/.h41-list-upcoming`) 얇은 스크롤바.
- `prototype/tests/r41-selftest.html` (86 → **95검사**): A1·B4(상단바 테마 3단 아이콘)·F16·F27·F28·F32–F34·F36 갱신 + **F42–F50** 추가(캔버스 위젯 1/3 상한/수동 예외 · 툴바 클리핑 · 내비 고정 밀기 · 내비 통일 · 집중 도구 위젯 통일 · 미니맵 · 도킹 접힘 · 커스텀 세로 분리 · Undo 카메라 보존).
- `verification/run_static_checks.py` **815 → 825검사** (자산 버전 h · r48 표기 갱신 21건 · r48 검사 10건 추가). `mobile.js` 는 자산 버전 문자열 외 기능 변경 없음.

#### 67.3 검증 (로컬 Headless Chromium 1440×900)
- `run_logic_tests.py` **808 / 808** · `run_static_checks.py` **825 / 825** · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **95 / 95**(페이지 오류 0).
- 미니 해제: 홈 미니 ON → 캔버스(집중 도구 위젯 `is-mini`) → 플로팅 링 짧은 클릭 → `body.canvas-mode` 유지(`today-mode` 아님)·`#tw-mini-float` 숨김·캔버스 위젯 `is-mini` 해제·`tw-focus` visible·세로 위치 그대로(752) → 캔버스 위젯 본체 짧은 클릭으로도 미니 ON/OFF. 메모 드로어 연 상태에서 미니 토글·해제 모두 드로어 유지.
- 홈: 기본 배치 1행 today/unsched/side **450px**(=50vh, vh 900) · 목록 내부 스크롤 · 달력 칸 28px·row-gap 2px·점 5px bottom 4px · 캘린더 축소 없음. 수동 리사이즈 ↓70px → 520px 저장(상한 초과 허용) → 초기화 → 450px.
- 캔버스: today/scheduled 300px(=floor(900/3))·본문 스크롤(512>246 · 700>246) · 수동 ↓120px → 300 초과 허용·`is-manualh` → 자동 높이 복귀 시 다시 ≤300 · 툴스트립 scrollWidth=clientWidth=1376·툴바 right 1418(≤1440) · 핀: 레일 0→200px·본문 left 200·뷰포트 left 200·해제 시 64/56px 복귀 · 캔버스 내비 라벨 홈·캔버스·메모·보관함·알림·설정.
- 집중 도구 위젯(캔버스): `.h41-focus-widget` 래퍼·탭 [타이머, 스톱워치]·제목 display none·링 132px·숫자 30px·가운데 정렬·탭 전환 홈 카드와 동기화.
- 미니맵: `#btn-minimap` 클릭 → hidden 해제·180×120·z 55·elementFromPoint 가 미니맵 · 다시 클릭 → 숨김 · `settings.showMinimap === canvas.showMinimap` 동기화.
- 도킹 하단: 3개 도킹 펼침 220px → 모두 접힘 **53px**(탭 3개 180×44, 제목 보임) → 오늘 ⌃ 클릭 즉시 펼침(높이 110px+) → 자유 위젯 복귀 시 도크 hidden.
- 커스텀 홈: 캘린더(h 450→610) ↓160px 늘려도 today/unsched(450) 와 projects(top 625) 불변 · focus 만 캘린더 아래(785)로 · 그리드 높이 813px.
- Undo/Redo: setView 는 히스토리 미적재 · zoom 80% pan(300,-70) 에서 항목 추가 → Undo(항목 사라짐)·Redo(복귀) 뒤에도 카메라 유지.
- 테마: 상단바 스위치 light/hybrid/dark 클릭 → `data-theme` 즉시 전환 + 해당 버튼만 `is-active`.

#### 67.4 배포·라이브 검증
- `main` **`514ab2f`** 푸시 · Pages 배포 완료(폴링 35초) · 라이브 자산 버전 `r17-20261231h`.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r48_live_report.json`).
- 운영 라이브 셀프테스트 **95 / 95** · 페이지 오류 0 (새 브라우저 컨텍스트 · iframe `isolated=1`).
- 라이브 실측(라이브 배포 페이지 · `?isolated=1` 격리 컨텍스트에서 픽스처 주입 — **실제 동기화 문서에 쓰기 없음**):
  - 홈 다크 1440×900: today·unsched·side **450px**(50vh) · 캘린더 칸 28×28 · 점 5px bottom 4px · row-gap 2px · 레일 하단 알림·설정(테마 버튼 0) · 상단바 테마 스위치 ☀◐🌙 활성 dark.
  - 상단바 테마 스위치: light→hybrid→dark 클릭마다 `data-theme` 즉시 전환·해당 버튼만 is-active.
  - 미니 해제(캔버스): 미니 ON 홈→캔버스(focus 위젯 `is-mini` 280×142, top 231) → 플로팅 링 짧은 클릭 → `canvas-mode` 유지·`today-mode` 아님 · 위젯 `is-mini` 해제(**280×187**, top 231 그대로) · `tw-focus` visible · `.h41-focus-widget` 래퍼 · 탭 [타이머, 스톱워치] · 제목 display none · 링 132px · 숫자 30px.
  - 캔버스 1/3 상한: today·scheduled·unscheduled **300px**(=floor(900/3)) · today 본문 512>246·scheduled 700>246 내부 스크롤(overflow-y auto) · 툴스트립 scrollWidth=clientWidth=1376 · 툴바 right 1418(≤1440) · 내비 라벨 [홈, 캔버스, 메모, 보관함, 알림, 설정]·로고·핀.
  - 미니맵: `#btn-minimap` 클릭 → hidden 해제 · 180×120 · z 55 · elementFromPoint = minimap · settings/canvas.showMinimap 모두 true.
  - 레일 고정: 홈 #h41-pin → 레일 200px · 본문 left 200(폭 1240) · 날짜 left 228(레일 오른쪽) · 캔버스도 같은 고정 상태.
  - 도킹 하단: 3개 도킹 펼침 **220px** → 모두 접힘 **53px** · 탭 미정/예정/오늘 180×44(제목 보임) · `접기 ⌄` 버튼 top 862(탭 줄 안) · 오늘 탭 ⌃ 클릭 → 도크 220px·오늘 209px 즉시 펼침.
  - 라이트 테마: 플로팅 링 필터 `drop-shadow(rgba(15,23,42,0.08) 0 4px 14px)` 완화 · 홈 카드 450px 유지.
- 라이브 캡처: `browser/r48-LIVE-canvas-focus-expanded.png` · `browser/r48-LIVE-home-focus-expanded.png` · `browser/r48-LIVE-home-restored.png` · `browser/r48-LIVE-canvas-cap.png` · `browser/r48-LIVE-home-pinned-rail.png` · `browser/r48-LIVE-dock-collapsed.png` · `browser/r48-LIVE-light-soft-shadow.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 67.5 참고·한계
- **"할일 사라지고 아래 이지랄" 의 원인**: 하단 도크 높이는 `Math.max(dock.size, dockSpan×120)` 인라인 px(기본 220px)라서 도킹된 위젯(오늘·예정·미정)을 모두 개별 접어도 도크 검은 구역이 220px 그대로 남았다. 그리고 도킹 위젯은 `container-type: inline-size` 인데 r37 규칙의 `min-width: 0 !important` 가 접힘 규칙의 `min-width: 180px` 를 덮어 `flex: 0 0 auto; width: auto` 상태의 위젯 내재 폭이 0 → 폭 2px 슬리버(테두리만)로 주저앉아 **오늘 위젯이 사라진 것처럼** 보였다. r48 은 모두 접힘/도크 접힘 상태를 `is-strip-collapsed` 로 표시해 인라인 높이를 비우고, 접힌 위젯은 최소 폭 180px·44px 탭으로 보이게 했다.
- 미니 해제 시 캔버스: 위젯은 "제자리에서 펼쳐짐" — 캔버스 집중 도구 위젯의 위치·폭은 그대로이고 높이만 142→187px 로 늘어난다. 다른 화면(드로어 포함)에서는 현재 뷰를 유지한다.
- 커스텀 홈 배치(절대 위치)에서 카드 세로 좌표는 "가로로 겹치는 위쪽 카드들의 바닥 + 16px" 로 계산된다. 왼쪽 열을 비워 놓고 오른쪽 캘린더가 길면 그 오른쪽 아래 카드만 따라 내려간다. 기본 배치(정렬된 그리드)는 그대로다.
- 상단바 테마 스위치와 캔버스 내비는 `mobile.js` 모바일 화면에는 적용하지 않았다(데스크톱 전용, `mobile.js` 기능 변경 0).
- 라이트 그림자 완화는 `html[data-theme="light"]` 한정이며 혼합(hybrid)·다크 규칙은 손대지 않았다.

### 68. r49 — 캔버스 빈 항목 정리 버튼 · 내부 정렬 포스트잇 수평 정렬 · 포스트잇 연결선 시인성 · 소속 헤더 연하게 — 자산 버전 `r17-20261231i`

#### 68.1 요청 (2026-12-31)
- `"그리고 노드에 그것도 추가하자 빈항목 제거. 빈 프로젝트나 빈목록이나 빈포스트잇은 다 삭제하는거야"` — 캔버스 툴바에 빈 항목 정리 버튼.
- `"그리고 내부정렬 기준이 뭐야 포스트잇은 이러면 안되지 않나?"`(스크린샷: `attachments/2026-12-31/photo-62cf00914fb84863aa05ab997e7eec9f.jpg`) — 내부 정렬 후 두 번째 자식의 포스트잇이 앞 포스트잇에 밀려 대각선 아래로 어긋나던 문제.
- `"그리고 포스트잇 연결선 너무 약해서 안보여"` — 부모 노드 ↔ 포스트잇 점선 시인성.
- `"포스트잇 어디 카테고리꺼인지 쓴거 그거 제목?좀 연해도 될듯 . 내용이랑 너무 겹친다"` — 포스트잇 상단 `↳ …` 소속 헤더를 연하게.

#### 68.2 변경
- `prototype/src/store.js`
  - **`findEmptyItems(state)` / `isEmptyNodeTitle(raw)` / `cleanEmptyItems(meta)`** 추가.
    - 빈 프로젝트·빈 목록(할 일 노드): 제목이 비었거나 기본 플레이스홀더(`''`, `제목 없음`, `새 작업`, `새 노드`, `새 프로젝트`, `새 할 일`, `새 목록`, `메모`, `체크리스트` 등)이고 메모·내용 있는 부착 포스트잇·내용 있는 하위 작업이 하나도 없을 때만. 제목이 실제로 적힌 프로젝트(`온누리랩` 등)는 하위가 없어도 유지하고, 빈 제목이어도 내용 있는 하위 작업·부착 포스트잇이 있으면 유지한다(하위 빈 작업은 재귀 판정).
    - 빈 포스트잇: `isEmptyNoteItem`(메모 원본)·`isEmptySticky`(레거시 포스트잇)로 내용이 없는 것만.
    - 삭제는 `commit` 1회(= Undo 1단계)로 항목·노드·포스트잇·연결·그룹·질문 링크를 함께 정리하고 상위 진행률을 재계산한다.
  - **`computeInPlaceLayout`**: 노드 행 높이 `rowH(id) = max(노드 높이, 자기 부착 포스트잇 더미 높이 stickyStackH)` 도입. 티디 트리 세로 배치와 각 깊이 열 배치에서 앞 행 바닥(`prevRowBottom = y + rowH`) + `GAP_Y(28)` 아래에서 다음 형제 노드가 시작하도록 변경 → 포스트잇이 소유 노드와 같은 top 에 수평 정렬되고(대각선 드리프트 0), 포스트잇이 노드보다 길어도 다음 노드·포스트잇과 겹치지 않는다.
- `prototype/src/canvas.js`
  - `renderStickyLinks()`: 포스트잇이 노드 오른쪽에 있으면 노드 오른쪽 중앙 → 포스트잇 왼쪽 중앙을 잇는 엘보 `path`(`M x1 y1 H midX V y2 H x2`, 같은 높이면 `H x2`), 그 외에는 기존 직선 `line`. 인라인 `stroke: c.border` 제거(테마별 색·굵기·점선은 CSS).
- `prototype/styles.css` (r49 블록 추가)
  - `.sticky-link-layer .sticky-link`: 다크 = `rgba(250, 204, 21, 0.78)` · `1.8px` · `stroke-dasharray: 6 4` · `opacity: 1`. `html:is([data-theme="light"], [data-theme="hybrid"])` = `rgba(180, 130, 10, 0.65)` · `1.8px`.
  - `.sticky .sticky-head .sticky-tab`: `font-size: calc(11px * var(--ui-scale) * var(--zoom-comp, 1))` · `font-weight: 400` · `letter-spacing: 0.01em` · `opacity: 0.55`.
- `prototype/index.html`
  - 캔버스 툴바 정리 그룹(전체 정렬 옆)에 `<button id="btn-clean-empty">빈 항목 정리</button>` 추가. 자산 버전 `r17-20261231i`.
- `prototype/src/app.js`
  - `#btn-clean-empty` 클릭 → `store.cleanEmptyItems({ label: '빈 항목 정리' })` → 성공 토스트 `빈 항목 N개를 정리했어요 (프로젝트 X · 목록 Y · 포스트잇 Z)` + `되돌리기 (Ctrl+Z)` 액션, 정리할 것이 없으면 `정리할 빈 항목이 없어요.`
- `prototype/tests/r41-selftest.html` (95 → **99검사**): **F51**(빈 항목 정리 버튼·일괄 삭제·유지 대상·토스트·Undo 1회·빈 항목 없음), **F52**(내부 정렬 포스트잇 수평 정렬 · DOM top 차이 ≤1.5px · 겹침 0), **F53**(연결선 엘보 path · 다크/라이트 stroke·1.8px·dash 6 4), **F54**(소속 헤더 11px·400·0.55 다크/라이트) 추가.
- `verification/run_static_checks.py` **825 → 832검사** · `verification/logic_tests.js` **808 → 815검사**(섹션 49: findEmptyItems/cleanEmptyItems/Undo · 내부 정렬 수평 정렬 7건).
- `mobile.js` 는 자산 버전 문자열 외 기능 변경 없음.

#### 68.3 검증 (로컬 순수 로직 + 라이브 브라우저 1920×945 · 1440×900 iframe)
- `run_logic_tests.py` **815 / 815** · `run_static_checks.py` **832 / 832**(대비 264 / 264) · `run_dom_smoke.py` **54 / 54**.
- `tests/r41-selftest.html`(라이브 Pages · iframe `isolated=1`) **99행 중 97 PASS · 1 FAIL(F34) + 총계 FAIL** — r49 신규 **F51·F52·F53·F54 모두 PASS**.
  - **F34 실패는 r49 변경과 무관한 기존 환경 플레이크**: 같은 브라우저에서 r48 기준(`a783b25` · raw.githack)을 실행해도 F34(`vGuideOn:false`, `aligned:true`, `tRight 1070 = uR 1070`)가 동일하게 실패하고 F30 도 간헐 실패했다. r49 3차 실행에서 F30 은 통과.
- 라이브 실측(`?isolated=1`, 실제 동기화 문서에 쓰기 없음 · 1920×945):
  - 내부 정렬 후 3개 자식 노드·포스트잇 **top 차이 0px**(163/163 · 441/441 · 702/702) · 상태 y 동일(-59 · 269 · 577) · 포스트잇 left 1175 > 노드 right 1141 · 노드 간격 300+28 · 280+28.
  - 연결선: `path` 3개 · `d="M 712 -35 H 732 V 91 H 752"` 엘보 · 다크 `rgba(250, 204, 21, 0.78)` / 라이트 `rgba(180, 130, 10, 0.65)` · `1.8px` · `6px, 4px` · opacity 1.
  - 소속 헤더 `↳ 중소기업 취업자 소득세 감면`: 다크·라이트 모두 `11px` · `400` · opacity `0.55`.
  - 툴바: 툴스트립 `scrollWidth = clientWidth = 1856` · 툴바 639px · `빈 항목 정리` 82×36 · 화면 안(1583..1665) · 1280px 환산 필요 폭 **934px**(필터 칩 포함) · 743px(칩 없음) ≤ 1280 → 잘림 없음.
  - 빈 항목 정리 UI 실동작: `+ 새 노드`(새 작업) · `+ 포스트잇`(제목 없는 메모) 생성 → 클릭 → 토스트 `빈 항목 2개를 정리했어요 (프로젝트 0 · 목록 1 · 포스트잇 1)` + 되돌리기 → 빈 항목만 사라지고 클러스터 유지 → 상단바 되돌리기 1회로 둘 다 복원(`실행 취소했어요.`).

#### 68.4 배포·라이브 검증
- `main` **`6d331cd`** 푸시 · Pages 배포 완료 · 라이브 자산 버전 `r17-20261231i`.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r49_live_report.json`).
- 라이브 캡처: `browser/r49-LIVE-sticky-aligned-2026-12-31-175159.png` · `browser/r49-LIVE-cleanup-toolbar-2026-12-31-175220.png` · `browser/r49-LIVE-sticky-aligned-light-2026-12-31-175252.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 68.5 참고·한계
- 빈 항목 판별은 내용 기준이다 — 제목이 실제로 적힌 항목(예: `온누리랩` 프로젝트, 하위 0개)과 메모·내용 있는 부착 포스트잇·내용 있는 하위 작업이 있는 항목은 제목이 비어 있어도 지우지 않는다. 날짜만 있고 제목·내용이 없는 항목은 빈 항목으로 본다.
- 내부 정렬에서 잠긴 포스트잇·잠긴 노드는 장애물로 남으므로, 이들과 겹치는 자리에서는 예외적으로 포스트잇이 아래로 밀릴 수 있다(겹침 방지 우선).
- 연결선 엘보는 포스트잇이 노드 오른쪽에 있을 때 적용되고, 왼쪽·위·아래에 있으면 기존 직선(rectEdgePoints)을 쓴다.
- 혼합(hybrid) 테마는 캔버스가 라이트 배경이라 라이트 색(`rgba(180,130,10,0.65)`)을 쓴다.

### 69. r50 — 통합 레일·미니맵·상단 토스트·스냅·일정 팝오버 · 촘촘한 내부 정렬/일직선 포스트잇 연결선 — 자산 버전 `r17-20261231j`

#### 69.1 요청 (2026-12-31)
- `"걍 홈네비 그대로 캔버스에 적용하면 되잖아"` · `"피플랜 로고는 그냥도 보여야하지 않을까?"` — 캔버스에서 P. 로고가 두 개(레일+상단바)로 보이고 레일 높이·모양도 달랐다.
- `"같이 밀렸다가 네비 들어가면 왼쪽에 안착"` — 메모·보관함 드로어가 펼친 레일과 함께 미끄러지게.
- `"이거 이렇게 중복해서 보여줄 필요 있어? 저 맨 위에 공통으로 보이는거 삭제해"` — 노드 1개 선택 시 상단 `#selection-bar` 와 `#node-quickbar` 중복.
- 달력 일정 점이 숫자 아래에 겹침(`1·2·3·7·9·15`).
- 미니맵이 `"회색 레고 블록만 떠 있어 불편함"` — 색 구분·뷰포트 상자·드래그 팬.
- `"그리고 팝업 알림들 상단 위에 오게 만들어 아래있으니까 안보여"`.
- `"보기설정 누르면 왼쪽에 나온다 누른쪽에 나오게해"`.
- 새 포스트잇이 `예정` 위젯 뒤에 생겨 파란 점만 보임 · 선택 핸들이 위젯 위로 뚫고 보임.
- `"그리고 새노드나 새 프로젝트 만들때 그쪽으로 조금 줌인해줘 어디에 뭐가 생긴건질 알아야지"`.
- `"그리고 노드에서 오늘 예정 미정 목록들 이거 위에서 아래로 줄이는거 안되네"`.
- `"아래 꼭 도킹안해도 아랫면끼리 자석처럼 스냅되게 하고 싶은데"` · `"아래랑 옆에 오른쪽"` · `"오른쪽은 도킹 안되네"`.
- `"📅 일정"` 을 누르면 상세 패널이 아니라 날짜만 고르는 콤팩트 달력이 열리게.
- `"그리고 다가오는 일정항목 체크할때마다 왜 진행중인 프로젝트가 움직이지?"`.
- (진행 중 추가 지시) 포스트잇 연결선: `"누구맘대로 이렇게 진하고 구린 노란색을"` · `"그리고 누가맘대로 선 꺾으래"` · `"최대한 선들은 일직선을 이용해야해 정렬은"` · 참고 시안 `attachments/2026-12-31/photo-c57b370748e04238a518d057ae94dec2.jpg` — `"이렇게가 좋은 시안임"`.

#### 69.2 변경
- `prototype/index.html`
  - `#home-nav`(h41-rail)를 `#app-shell` 바로 아래(상단바 다음, `#today-view` 밖)로 옮겨 **홈·캔버스·메모·보관함 공용 단일 레일**로. 레일 안 `.h41-rail-brand`(P. 로고) 삭제, `#h41-pin` 은 레일 하단(`.h41-rail-foot`)으로 이동.
  - 중복 `#canvas-nav`(cv-nav) 완전 제거.
  - `#h41-drawer`(메모·보관함 드로어)를 `#today-view` 밖, `#today-view` 앞(중복 id `#hn-notes` 보다 먼저)으로 옮겨 홈·캔버스 공용.
  - 자산 버전 `r17-20261231j`.
- `prototype/src/app.js`
  - 공통 레일 전역 위임: `#home-nav [data-h41-nav]` → `handleTvNav(kind, trigger)` · `updateRailActive()` (현재 보기·드로어로 활성 탭) · `pplan:drawer-change` 수신.
  - `handleTvNav('notes'/'archive')` → 홈·캔버스 모두 같은 드로어(`homeController.openNav`).
  - 고정: `applyNavPinned` 가 `#home-nav.is-pinned` + `body.rail-pinned`(CSS 변수 `--pplan-rail-w` 56↔200) · `#h41-pin` 만.
  - 레일 hover/focus → `body.rail-open`(드로어 왼쪽 56→200 글라이드).
  - `positionCanvasFilterPop()`: `#canvas-filter-popover` 를 `#btn-canvas-filter` 아래·오른쪽 끝 정렬(화면 안 클램프 · resize 재배치).
  - `updateBell`·`anchorEdgeRight`·`lockRailForPopup` 의 `#canvas-nav` 참조 제거.
- `prototype/src/home41.js`
  - `openDrawer/closeDrawer` → `body.rail-drawer-open` + `pplan:drawer-change` 이벤트.
  - 드로어 클릭(닫기·바깥·`data-h41-act` 보관함 버튼)·Esc 를 document 위임으로.
  - `restoreScroll`: 진행 중 프로젝트 가로 스크롤을 복원하는 동안만 `scroll-behavior:auto` → 체크할 때마다 0으로 튀었다 smooth 로 되돌아오던 흔들림 제거(+rAF 재확인).
- `prototype/src/canvas.js`
  - `updateToolbarState`: 노드 1개만 선택(`singleNodeOnly`)이면 `#selection-bar` 숨김(2개 이상 다중 선택·연결선·포스트잇·위젯 선택 때만).
  - `openNodeDatePop/closeNodeDatePop`: 퀵바 `📅 일정` → `#node-date-pop`(h41-date-pop 스킨) 콤팩트 미니 달력 + `오늘 · 내일 · 날짜 해제` 칩. 상세 편집은 `✎`/`⋯`/더블클릭 그대로.
  - `renderMinimap` 전면 개편: 깊은 배경(다크 `#0A0D12` / 라이트 `#F8FAFC`) + 도트 그리드 · 프로젝트 `#3B82F6` · 작업 `#CBD5E1` · 포스트잇 `#FACC15` · 뷰포트 상자(옅은 파란 채움 + 밝은 흰/잉크 테두리 + 파란 외곽) · `minimapPanTo` 로 클릭+드래그 팬.
  - `widgetObstaclesWorld()`·`avoidWidgetsForNode()`·`nudgeRectAwayFromWidgets()`: 새 포스트잇/노드가 화면 고정·도킹 위젯과 겹치지 않는 빈 곳에 생긴다(카메라 이동 후에도 화면 기준 재확인).
  - `gentleRevealRect()`·`revealCreated()`·`pulseCreated()`: 새 노드/포스트잇/프로젝트 생성 시 zoom<0.75 → 0.85 로 살짝 줌인(줌아웃 없음)하며 화면 위쪽 중앙으로 부드럽게 이동 + 파란 펄스(`node-created-pulse` 1.4s).
  - 위젯 리사이즈: 위쪽 핸들 `data-ws-resize="n"` 추가 · `widgetResizeMinH()` (오늘·예정·미정 120px) · 위/아래 모두 `is-manualh` 저장.
  - 자유 위젯 드래그 중에도 `dockZoneAt` → `showDockPreview`(우측·하단 미리보기).
  - `renderStickyLinks`: 엘보 path 제거 → 항상 곧은 `<line>` · 노드 오른쪽 위쪽(offset `min(28, nodeH/2, stickyH/2)`)에서 포스트잇 왼쪽 같은 높이로 수평(y1≈y2).
- `prototype/src/store.js` `computeInPlaceLayout`
  - r49 의 `stickyStackH` 제거: 형제 노드 행 높이 = 노드 높이만(`rowH = size.h`, `prevRowBottom = y + s.h`) → 포스트잇이 길어도 노드 사이 빈칸이 벌어지지 않는다.
  - `placeFannedStickies()`: 부착 포스트잇을 소유 노드 옆 전용 열에서 같은 top(일직선) 우선 → 막히면 가장 가까운 위/아래 빈자리(24px 스캔, 12px 여백으로 겹침 0)에 부채꼴 배치.
- `prototype/src/workspace.js` `computeResizeSnap`: 위쪽 변(`edge 'n'`) 스냅 추가.
- `prototype/styles.css` (r50 블록)
  - `--pplan-rail-w`/`--pplan-drawer-left`: `#home-nav.h41-rail` absolute(상단바 아래, z 385) · `.h41-shell`/`.workspace` padding-left 56↔200 · 드로어 overlay `left` transition .18s.
  - 홈(today-mode)에서도 상단바 `.brand` 를 왼쪽 위(레일+20px)에 표시(P.Plan 아이콘+블루 워드마크 1개).
  - 상단 중앙 토스트: 기본 top 10px · 캔버스 top 112px(툴스트립 아래) · 홈 top 8px · `toast-in-top`.
  - 캘린더 점 `4px` · `bottom:1px` · 칸 `padding-bottom:2px`.
  - 미니맵 다크/라이트 배경, 보기 설정 팝오버 z 320, 위젯 고정 레이어 z 45, 위쪽 핸들 `.ws-rz-top`, `nodeCreatedPulse`, `.ndp-chip`.
  - 포스트잇 연결선 r50 오버라이드: 다크 `rgba(254,240,138,0.42)` · 라이트 `rgba(161,136,70,0.42)` · `1.2px` · `dasharray 4 4`.
- 테스트: `verification/logic_tests.js` 49-5/49-6 r50 반영(**815**) · `verification/run_static_checks.py` r50 검사 10건 추가·기존 마커 갱신(**842**) · `verification/run_dom_smoke.py` 단일 선택 퀵바만(**54**) · `prototype/tests/r41-selftest.html` F1·A10·F7·F10·F27·F37·F38·F44·F45·F52·F53 갱신 + **F55~F63** 추가(**108검사**).
- `mobile.js` 는 자산 버전 문자열 외 기능 변경 없음.

#### 69.3 검증 (로컬 Headless Chromium · 1440×900 iframe)
- `run_logic_tests.py` **815 / 815** · `run_static_checks.py` **842 / 842** · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **108 / 108**(페이지 오류 0).
- 실측: 홈 `#home-nav` 56px(left 0, top 58) · 중복 `#canvas-nav` 0 · 레일 안 로고 0 · 상단바 `#brand-home` 1개(홈 왼쪽 위·캔버스 왼쪽 위) · `.h41-main` left 56 / 고정 시 200.
- 드로어: 캔버스에서 메모 → overlay·drawer left 56 → 레일 hover(200px) → overlay·drawer left 200(레일과 안 겹침) → leave → 56.
- 토스트: 상단 중앙(1440 기준 container 635..805, 상단바 아래) · 캔버스 top 112(툴스트립 107 아래).
- 보기 설정: pop right 1292 = 버튼 right 1292 · top 105 = 버튼 bottom 99 + 6.
- 미니맵: 180×120, 배경 `#0A0D12`, 파랑/노랑/흰 픽셀 확인, 드래그 팬 동작.
- 퀵바: 단일 노드 선택 → `#selection-bar` hidden · `#node-quickbar` 표시 · 📅 → `#node-date-pop`(252×299, 칩 오늘·내일·날짜 해제) · 내일 → dueAt 내일 · `#inline-editor` hidden.
- 새 포스트잇/노드: zoom 0.6 → 0.85 · 위젯 겹침 0 · 화면 안 · 펄스 · 새 노드 world (963,1338)/(629..833, 396..444).
- 리사이즈: 아래 핸들 위로 → 120px · 위 핸들 위로 → 210px(바닥 고정) · 위 핸들 아래로 → 축소.
- 우측 도킹: 미정 위젯을 오른쪽 가장자리로 → `#dock-preview`(1140..1440) → 도킹 right · `#dock-right` 1140..1440.
- 스냅: today → scheduled 근처 ±6px 끌면 제자리 · 가이드 sg-v 2 + sg-h 1 · `#3B82F6`.
- 내부 정렬(F52): 노드 y 239/355/471(Δ116 · DOM 간격 68px 동일) · 포스트잇 239(같은 top) · 567 · -13(부채꼴 · 겹침 0) · 연결선 line 3개 수평(y1=y2=124).
- 캘린더 점: 칸 28px · 글자 356..371 · 점 375..379 → 4px 간격.

#### 69.4 배포·라이브 검증
- `main` 커밋 후 Pages `built` 확인 · SHA-256 로컬=라이브 21/21 일치(`verification/r50_live_report.json`) · 라이브 셀프테스트 108/108.
- 라이브 캡처: `browser/r50-LIVE-unified-nav-canvas.png` · `browser/r50-LIVE-minimap-toptoast.png` · `browser/r50-LIVE-cal-dot-gap.png` · `browser/r50-LIVE-quickbar-datepop.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 69.5 참고·한계
- `#canvas-nav` 를 없애면서 캔버스 메모 패널(`#cv-memo-panel`, `canvasMemoOpen`)은 레일에서 직접 열리지 않는다 — 레일의 메모는 홈·캔버스 공용 드로어를 연다. `setCanvasPanel('memo')` 경로와 패널 DOM 은 호환용으로 남아 있다.
- 캔버스 모드에서 토스트는 툴스트립(상단 56px 바 + 51px 툴스트립) 바로 아래(top 112px)에 뜬다 — 상단바 바로 아래에 두면 툴바 버튼을 가리기 때문이다.
- 자동 줌인은 zoom<0.75 일 때만 0.85 로 올리고, 이미 0.75 이상이면 줌은 그대로 두고 화면 밖일 때만 팬한다(줌아웃 없음). 위젯 회피는 카메라 이동이 끝난 뒤 화면 기준으로 한 번 더 확인해 밀어낸다.
- 포스트잇 부채꼴 배치는 같은 top(수평 일직선) 자리가 이미 다른 포스트잇에 막혔을 때만 위/아래 빈자리로 밀린다. 잠긴 노드·포스트잇은 장애물로 남는다.
- 드로어 레일 글라이드는 마우스 hover(`mouseenter/leave`)와 고정(`rail-pinned`)에 연동된다. 레일이 `z 385` 로 드로어 오버레이(380)보다 위에 있어 드로어가 열려 있어도 레일로 들어갈 수 있다.

### 70. r51 — 캔버스 집중 도구 탭 클릭 수정 · 미니 플로팅 링 제자리 고정 · 혼합 모드 홈에서 사라지던 레일/상단바 스태킹 수정 · 달력 점 위치 — 자산 버전 `r17-20261231k`

#### 70.1 요청 (2026-12-31)
- `"아니 캔버스에서는 왜 눌러도 스톱워치랑 바꾸는거 안나오냐고"` — 캔버스 집중 도구 위젯의 `타이머 | 스톱워치` 탭이 눌리지 않음.
- `"그리고 누르면 왜 그 자리에서 배경 없어지는게 아니라 저 멀리 위치함?"` — 미니(간단히 보기) 진입 시 플로팅 링이 제자리가 아니라 기본 구석에 뜸.
- `"뭐야? 나지금 캔버스에서 혼합모드하고 홈눌렀는데"` · `"네비랑 다 사라짐"` · `"지금 네비 사라져서 아무것도 못하고잇음 빨리 고쳐"` — 캔버스에서 혼합(hybrid) 모드로 바꾼 뒤 홈으로 오면 통합 레일·상단바 컨트롤이 사라지고 바탕이 검게 찢어져 보임.
- `"점위치 또 너무 멀어짐 하"` — r50 달력 일정 점(bottom 1px)이 너무 아래로 처짐.

#### 70.2 변경
- `prototype/src/app.js`
  - 초기화 시 `#today-view` 를 `#app-shell` 안으로 이동(`appShellEl.appendChild(todayViewEl)`) — 실제 DOM 에서 `#today-view` 가 `#app-shell` 밖(body 직속, z 5)에 있어, `position: fixed` 인 `#app-shell`(자체 스태킹 컨텍스트, z auto=0) 안의 통합 레일(`#home-nav` z 385)·상단바(z 75)·드로어(z 380)가 홈 화면에서 **전부 가려지던** 것이 사라짐의 원인이었다.
  - `applyLayout` 끝에서 `twSyncMiniAnchor()` 호출(rAF + 140ms) — 홈↔캔버스 전환 시 미니 플로팅 링을 새 화면의 집중 도구 위젯 자리로 다시 맞춤.
- `prototype/src/timewidgets.js`
  - `twFocusHtml()`: pane 의 `hidden` 속성을 현재 `focusTab` 에 맞춰 출력(타이머/스톱워치) — 캔버스 `renderWidgets` 가 위젯을 다시 그릴 때마다 타이머 화면으로 되돌아가던(탭은 스톱워치인데 화면은 타이머) 문제 수정.
  - 미니 플로팅 링 제자리 고정: `focusAnchorHost()`/`anchorPosFromHost()` 로 지금 화면의 집중 도구 위젯(`.ws-wf-focus-clean` 또는 `#h41-focus`) 중심에 링을 배치(화면 안 clamp). 미니 진입 순간의 카드 중심을 `miniAnchor` 로 캡처, 사용자가 6px 이상 끌면 `miniUserDragged` 를 세워 드래그 위치를 탭/화면 이동에도 유지. `twSyncMiniAnchor()`(340ms·+500ms 재확인) 추가, 미니 종료 시 앵커 해제. 미니 진입 시 이전 저장 좌표는 버림.
- `prototype/src/canvas.js`
  - 위젯 pointerdown 가드에 `[data-tw-act="tab"], .tw-tabs, .tw-tab` 추가.
  - `fitWsWidgetsInViewport` 끝에서 `syncFocusModeDom()` — 위젯 자동 자리 맞춤 뒤 미니 링 재정렬.
- `prototype/styles.css` (r51 블록 + 기존 1줄)
  - `.ws-widget { isolation: isolate; }` — 위젯의 리사이즈 핸들(z 3)이 겹친 **다른 위젯 위로 새어 나와** 포인터를 가로채던 문제(캔버스 집중 도구 탭 클릭이 안 되던 실제 원인: 예정 위젯 아래 핸들이 탭 중심을 덮음) 수정.
  - 혼합(hybrid) 홈: `--h41-bg: #F1F5F9`(라이트 바탕) · `--h41-rail-bg: #0F172A` · `--h41-canvas-text: #111827` · 홈 상단바 브랜드/테마 스위치/아이콘 버튼 라이트 가독 보정.
  - 미니 호스트 투명: `html.tw-float-on .ws-widget.ws-w-focus-clean.is-mini { background/border transparent; box-shadow none }` + 헤드/핸들 숨김.
  - `.h41-cal-day.has-items::after { bottom: 3px; }` (4px 유지, bottom 1px → 3px).
- 자산 버전 `r17-20261231k` (`index.html`·모든 `src/*.js` import).
- 테스트: `prototype/tests/r41-selftest.html` F10·F7 달력 점 bottom 3px 반영 + **F64~F67** 추가(**112검사**) · `verification/run_static_checks.py` 버전·마커 갱신 + r51 검사 5건(**847검사**).

#### 70.3 검증 (로컬)
- `run_logic_tests.py` **815 / 815** · `run_static_checks.py` **847 / 847**(대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **112 / 112**(페이지 오류 0).
- 실브라우저(1440×900 · `?isolated=1`): 캔버스→혼합→홈 `#today-view` 부모 `app-shell` · 홈 바탕 `rgb(241,245,249)` · `elementFromPoint` 레일/상단바 적중 · 미니 진입 시 플로팅 링 중심 = 캔버스 위젯 중심(Δ0px) · 홈 전환 후 홈 카드 중심(Δ0~1px) · 드래그 후 화면 이동에도 드래그 위치 유지 · 짧은 클릭으로 홈 이동 없이 제자리 복귀.
- 실브라우저 탭 클릭: 다른 위젯 핸들이 탭을 덮은 겹침 상태에서도 `elementFromPoint` = `.tw-tab`, 실제 마우스 클릭으로 `data-tab="stopwatch"` + 스톱워치 화면 표시, `canvas.render()` 재렌더 후에도 유지, 타이머 탭 복귀 확인.

#### 70.4 배포·라이브 검증
- `main` **`f475877`** 푸시 · Pages `built` 확인 · 라이브 자산 버전 **`r17-20261231k`**.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r51_live_report.json`) · 운영 라이브 셀프테스트 **112 / 112** · 페이지 오류 0. 모든 브라우저 검증은 `?isolated=1`(실제 동기화 문서 `jenyu_il5EkdWuucIH` 쓰기 0).
- 라이브 실측(1440×900 · `?isolated=1`):
  - 캔버스 → 혼합(hybrid) → 홈: `data-theme="hybrid"` · `body.today-mode` · `#today-view` 부모 `app-shell` · 홈 바탕 `rgb(241,245,249)` · `#home-nav` 좌표 (0,58) 56×842 · `elementFromPoint(27,300)` = `h41-rail-inner@NAV` · 상단바 테마 스위치 적중 = `@TOPBAR` · P.Plan 로고 [76,10,84,34] 글씨 `rgb(29,78,216)`.
  - 캔버스 집중 도구 탭: 스톱워치 탭 중심 `elementFromPoint` = `tw-tab` → 실제 마우스 클릭 → `data-tab="stopwatch"` · 스톱워치 pane `display:flex`(표시) · 타이머 pane 숨김 · `00:00` 표시.
  - 미니 제자리: 미니 전 캔버스 위젯 [424,708,280,187] 중심 (564,802) → 플로팅 링 `position:fixed` z 390 [478,718,172,168] 중심 (564,802) → **Δ (0,0)px** · 위젯 배경 `rgba(0,0,0,0)`.
  - 달력 점: `4px` · `bottom: 3px` · 숫자와 gap 1.4px · 오늘 원 안쪽.
- 라이브 캡처: `browser/r51-LIVE-hybrid-canvas-to-home.png` · `browser/r51-LIVE-canvas-stopwatch.png` · `browser/r51-LIVE-canvas-mini-inplace.png` · `browser/r51-LIVE-calendar-dot.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 70.5 참고·한계
- 혼합(hybrid) 테마는 원래 라이트 바탕(#F1F5F9) + 화이트 카드 + 딥 네이비 레일 + 플랫 블루 상단 배너 설계(r27/r28)인데, r41 홈 변수 블록이 `--h41-bg` 를 어두운 #0B0F17 로 덮고 있었고 r50 에서 `#today-view` 가 `#app-shell` 밖으로 밀려나면서 홈에서 레일·상단바가 가려진 것이 겹친 회귀였다. r51 에서 둘 다 바로잡았다(홈의 상단바는 r41 홈 설계대로 우측 컨트롤 오버레이).
- 캔버스 위젯 리사이즈 핸들(z 3)은 이제 각 위젯의 독립 스태킹 컨텍스트 안에서만 쌓인다 — 위젯끼리 겹쳐도 나중에 그려진(위에 보이는) 위젯이 클릭을 받는다.
- 미니 플로팅 링은 미니 진입 때 위젯 카드 중심, 홈↔캔버스 전환 때 새 화면 위젯 중심으로 다시 맞춘다. 사용자가 링을 6px 이상 끌면 그 세션 동안은 드래그 위치를 유지하며, 미니를 껐다 다시 켜면 다시 위젯 자리에서 시작한다.
- 달력 점 bottom 3px 에서 숫자와 간격은 약 1.4px(겹침 없음, 맞닿지 않음). 더 올리면 숫자와 붙는다.

### 71. r52 — 자율 QA 전수 점검 & 폴리싱: 캔버스 집중 도구 호버 도구줄·탭 겹침 제거 · 접힘 슬림 바 복원 · 새 위젯 빈자리 자동 배치 · 혼합 홈 P.Plan 점/미니맵/포스트잇 라벨 대비 — 자산 버전 `r17-20270101a`

#### 71.1 요청 (2027-01-01)
- `"이 외 너가 알아서 컨펌해서 아닌부분 고치고있어"` — `r51` 라이브(`?isolated=1`만 사용, 실제 동기화 문서 `jenyu_il5EkdWuucIH` 쓰기 0)를 데스크톱 1440×900 · 와이드 1920×1080에서 자율 UX/UI QA 전수 점검하고, 발견한 결함을 승인 없이 고쳐 운영 배포.
- 알려진 결함: `browser/r51-LIVE-canvas-stopwatch.png`에서 캔버스 집중 도구 위젯 호버 도구(`× ⌄ ⋯`)가 `타이머 | 스톱워치` 탭 위에 붙어 겹침.
- `mobile.js`는 기능 변경 금지(자산 버전 문자열만 갱신). 확정된 `r41~r51` 디자인은 유지하고 실제 버그·겹침·대비·정렬 결함만 수정.

#### 71.2 전수 점검 결과 (라이브 r51 실측 · 1440×900 / 1920×1080 · `?isolated=1`)
- **테마 × 보기 매트릭스**: dark/light/hybrid × 홈/캔버스/메모 드로어/보관함 — 상단바·통합 레일(`#home-nav` 56px, top 58) 항상 표시, 로고 1개, 텍스트 잘림 0, 페이지 오류 0, 콘솔 error/warning 0. hybrid 홈 바탕 `#F1F5F9`·카드 화이트·레일 `#0F172A` 일관.
- **레일**: hover 56→200(본문 미밀림) · 고정 시 홈 `main left 200` / 캔버스 위젯 left +144(56→200) 밀림, 드로어 열고 레일 hover 시 `left 200`(레일과 겹침 0).
- **집중 도구**: 캔버스 탭 전환·재렌더 유지·미니 제자리(Δ 0~0.5px)·복귀 정상. **단, (1) 호버 도구줄이 탭과 8px(280px 폭)~28px(240px) 겹침**, **(2) 접기(`⌄`)를 누르면 위젯이 2px 껍데기로 사라져 복구 불가**, **(3) 캔버스에 새로 올린 위젯이 기존 오늘·예정·미정 위젯과 겹치고 화면 아래로 잘림** 발견.
- **캘린더·팝오버·홈 카드**: 달력 점 4px·bottom 3px·숫자 간격 1.4px(3테마) · 행 날짜 팝오버(`.h41-date-pop`) 256×295 화면 안 · `보기 설정` 팝오버 버튼 오른쪽 정렬(right 1292 = 버튼 right)·top 105 · 상단 중앙 토스트 centerDelta 0. 홈 `오늘 할 일`(40% 주간 캡슐)·`미정`·`다가오는 일정`·`진행 중 프로젝트` 캐러셀 정상. 1920×1080 홈 좌우 여백·카드 배치 정상(docW = vw, 가로 넘침 0).
- **캔버스**: 내부 정렬 후 형제 노드 116px 간격·포스트잇 부채꼴 겹침 0·연결선 곧은 `line`(첫 줄 수평)·점선 1.2px · 미니맵 색 구분(다크 `#0A0D12` / 라이트 `#F8FAFC`) 정상. **혼합(hybrid) 홈 상단바 P.Plan 점(`.brand-dot`)이 `#BFDBFE`(대비 1.34:1)로 사라져 "P Plan"으로 보임** · **미니맵 라벨 라이트 대비 ≈3.7:1** · **포스트잇 소속 라벨 opacity .55(11px, ≈3.45:1)** 로 흐림 — 보정 대상.
- **셀프테스트 결함**: A17 이 `-01-03` 날짜를 하드코딩해 월말(12-31)→월초(01-01)에 캘린더가 다음 달로 안 넘어가면 실패하던 날짜 의존 테스트(A18의 `cal-prev` 가 달력을 한 달 뒤로 밀어 B3까지 연쇄 실패).

#### 71.3 변경
- `prototype/styles.css` (r52 블록)
  - `@container (min-width: 233px)` 에서 캔버스 집중 도구 본문 위쪽 `padding-top: 36px`(아래 10px) — 호버 도구줄(× ⌄ ⋯, 상단 4~30px)은 전용 띠에, `타이머 | 스톱워치` 탭은 그 아래 중앙에 놓여 **겹침 0 · 간격 6px**(280px·240px 폭, 3테마 공통). 232px 이하 컴팩트(탭 숨김)는 기존 여백 유지.
  - `.ws-widget.ws-w-focus-clean.is-collapsed > .ws-w-head`: `position: relative` 로 흐름 복귀 + 아이콘·제목("집중 도구")·도구줄 표시, `background: var(--panel-head…)` (라이트/혼합 `#F8FAFC`) → 접힘 상태 높이 50px 슬림 바로 복원(펼치기 버튼 `aria-expanded="false"`).
  - `html[data-theme="hybrid"] body.today-mode .topbar .brand-dot { color: #1D4ED8; }` — 옅은 하늘색(`#BFDBFE`)은 파란 상단바(캔버스)에서만 쓰도록 홈에서 워드마크와 같은 혼합 블루.
  - `.minimap-label` 다크 `#A7B0BF` / 라이트·혼합 `#344054`(≈8:1) · `.sticky .sticky-head .sticky-tab { opacity: 0.68; }`(≈5:1).
  - 자산 버전 `r17-20270101a` (`index.html`·모든 `src/*.js` import·r29/r33/r36 셀프테스트). `mobile.js` 는 버전 문자열 2곳 외 변경 없음.
- `prototype/src/canvas.js`
  - `placeNewlyShownExtraWidgets()` · `nudgeExtraWidgetIntoFreeSpot(key, ws)`: 캔버스에서 `present` 가 새로 늘어난 집중 도구·캘린더 위젯을 `fitWsWidgetsInViewport` 다음 rAF에서 실제 DOM 사각형 기준으로 검사해, 다른 화면 고정 위젯·빈 캔버스 안내 문구(`#canvas-empty` 글줄)와 겹치거나 화면 밖이면 빈자리(기본: 위젯 줄 바로 위 → 안내 문구 위 → 16px 격자 스캔)로 한 번만 조용히 이동(`setWidgetState … history:false, silent:true`). 생성 시점 present 스냅샷으로 기존 사용자 배치·수동 드래그는 건드리지 않는다.
- `prototype/tests/r41-selftest.html`
  - A17 날짜를 `today+3` 동적 계산 · A18 달력이 항상 오늘 달로 돌아오도록 수정.
  - F54 기대 opacity 0.68 반영 · **F68~F71** 추가(호버 도구줄·탭 겹침 0/간격 4px 이상/탭 elementFromPoint=탭 · 접힘 슬림 바 40~70px+펼치기 복귀 · 새 위젯 자동 배치 겹침 0·화면 안·상태 저장 · hybrid 홈 P.Plan 점 #1D4ED8) → **116검사**.
- `verification/run_static_checks.py`: 버전 문자열 갱신 + r52 검사 3건 추가 → **850검사**.

#### 71.4 검증 (로컬 · Headless Chromium)
- `run_logic_tests.py` **815 / 815** · `run_static_checks.py` **850 / 850**(대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **116 / 116**(페이지 오류 0).

#### 71.5 배포·라이브 검증
- `main` **`67dcd74`** 푸시 · Pages `built` 확인 · 자산 버전 **`r17-20270101a`**.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r52_live_report.json`) · 라이브 셀프테스트 **116 / 116** · 페이지 오류 0 · 콘솔 error/warning 0. 모든 브라우저 검증은 `?isolated=1`(실제 동기화 문서 쓰기 0).
- 라이브 실측(1440×900 · `?isolated=1`):
  - 집중 도구 배치: 신규 위젯 `[424,249,280,217]` · 오늘 `[128,627..865]`·예정 `[484,627..873]`·미정 `[840,627..865]`와 **겹침 false** · 화면 안 · 빈 캔버스 안내 문구 전체 보임.
  - 호버 도구줄 ↔ 탭: dark/light/hybrid 모두 `overlap false` · `gap 6px` · `headOpacity 1` · 두 탭 `elementFromPoint` = `.tw-tab` (280px) · 라이트 240px `gap 6px` · 위젯 280×217.
  - 탭 클릭(실제 마우스): 스톱워치 `data-tab="stopwatch"` · 스톱워치 pane 표시 · 타이머 pane 숨김.
  - 접기: `[424,249,280,50]` · 텍스트 "집중 도구" · `position relative` · `opacity 1` · 제목 표시(다크·하이브리드) → 펼치면 전체 카드 복귀(셀프테스트 F69).
  - 미니: 진입 전 중심 (564,357.5) → 플로팅 링 중심 (564,358) **Δ(0,0.5)px** · 위젯 배경 `rgba(0,0,0,0)` · 링 위(`mini-toggle`) 클릭 → `floatHidden true` · `is-mini false` · `canvas-mode` 유지(홈 이동 없음).
  - 레일: 홈 hover innerW 200/mainLeft 56 → 고정 innerW 200/mainLeft 200/grid 228..1412 · 캔버스 고정 위젯 left +144(424→568).
  - 달력 점 dark/light/hybrid: 4px · bottom 3px · 숫자 간격 1.4px · 오늘 원 안.
  - 혼합 홈 브랜드 점: dot = name = `rgb(29, 78, 216)`.
  - 포스트잇 소속 라벨 opacity `0.68`(3테마) · 미니맵 라벨 dark `rgb(167,176,191)` / light·hybrid `rgb(52,64,84)`.
  - 보기 설정 팝오버 right 1292 = 버튼 right · top 105 = 버튼 bottom 99 + 6 · 상단 토스트 centerDelta 0 · top 112.
  - 1920×1080: 홈 grid 84..1892(docW 1920=vw) · 캔버스 집중 도구 `[424,249,280,142]` 겹침 0.
- 라이브 캡처(`browser/`):
  - 고치기 전: `r51-LIVE-canvas-stopwatch.png`(도구줄·탭 겹침)
  - 고친 뒤: `r52-LIVE-focus-hover-dark.png` · `r52-LIVE-focus-hover-light.png` · `r52-LIVE-focus-hover-hybrid.png` · `r52-LIVE-canvas-focus-placed.png` · `r52-LIVE-focus-collapsed-dark.png` · `r52-LIVE-focus-collapsed-hybrid.png` · `r52-LIVE-focus-mini.png` · `r52-LIVE-canvas-stopwatch.png`
  - 테마·매트릭스: `r52-LIVE-home-dark/light/hybrid.png` · `r52-LIVE-canvas-dark/light/hybrid.png` · `r52-LIVE-canvas-nodes-dark/light/hybrid.png` · `r52-LIVE-wide1920-home.png` · `r52-LIVE-wide1920-canvas.png` · `r52-LIVE-hybrid-home-brand.png` · `r52-LIVE-canvas-rail-pinned.png` · `r52-LIVE-home-rail-pinned.png` · `r52-LIVE-filter-popover.png` · `r52-LIVE-toast-arrange.png`
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 71.6 참고·한계
- 캔버스 집중 도구 카드는 도구줄 전용 띠(상단 36px) 때문에 기본 높이가 187→217px로 30px 커졌다. 232px 이하 컴팩트 폭(탭 숨김)은 기존 크기 유지.
- 새 위젯 자동 배치는 위젯이 캔버스에 새로 표시(present false→true)되는 순간 한 번만 실행된다. 이후 사용자가 끌어 옮긴 위치는 다시 건드리지 않는다(겹쳐 둔 상태도 유지).
- 빈 캔버스 안내 문구(`#canvas-empty`)는 장애물로만 쓰고, 문구가 있는 화면에서는 그 위로, 노드가 있어 문구가 사라지면 위젯 줄 바로 위로 놓인다.
- A17 셀프테스트는 이제 `today+3`을 동적으로 계산해 어느 날짜에 돌려도 통과한다(월초·월말 무관).
- 와이드 1920 캔버스 스크린샷에 보이는 포스트잇·노드는 점검용 임시 데이터 배치이며 실제 동기화 문서에는 쓰지 않았다.

### 72. r53 — TRUE 단일 통합 상단바(홈·캔버스·드로어 0px 동일) · 파란 P. + 화이트/잉크 P.Plan 로고 · 상단바 🔔 제거 · 홈 중복 날짜 제거 · 진행 중 프로젝트 가로 스크롤바 가시성 — 자산 버전 `r17-20270101c`(r53 `b` → r53.1 `c`)

#### 72.1 요청 (2027-01-01)
- 사용자가 승인한 통합 상단바 시안(`downloads/topbar-logo-compare-blue-white.png` RECOMMENDED 스트립 + `1안`을 더 왼쪽 `16px`로 당김)을 그대로 구현.
  - 높이 `56px` · 좌측 그룹 `padding-left: 16px`(좌측 아이콘 레일 위 정렬): 공식 `P.Plan` 로고 → 얇은 세로 구분선 → 날짜 라벨(`1월 1일 금요일`).
  - 우측 그룹(오른쪽 끝 정렬 · 테두리 없는 담백한 버튼): `↶` 되돌리기 · `↷` 다시 실행 · 3단 테마 알약 · `🔍` 검색 · `✓ 완료 비우기`.
  - 홈·캔버스·메모/보관함 드로어에서 **모든 요소가 정확히 같은 픽셀 좌표**(3테마 모두) — `body.today-mode .topbar` vs `body.canvas-mode .topbar` 레이아웃 오버라이드 제거.
  - 로고 색: 다크(및 혼합 캔버스) 밝은 파랑 `P.`(`#4C8DF6`) + 화이트 `P.Plan`(`#F8FAFC`) / 라이트(및 혼합 홈) 블루 `P.`(`#2563EB`) + 딥 잉크 `P.Plan`(`#0F172A`) + 블루 점(투명 점 없음).
  - 상단바 우측 중복 `🔔` 벨 제거(알림은 통합 레일 하단 `🔔` 하나) · 홈 본문의 중복 `1월 1일 금요일` 헤딩 제거(요약 카운트만 자연어 바 위).
- `"그리고 프로젝트 가로슬라이드 왜 사라졌음?"` — 진행 중 프로젝트 가로 스크롤바가 다크에서 `var(--h41-border)`(#1C2029)로 배경과 거의 같아 안 보이던 문제. 썸을 또렷하게(다크 `rgba(148,163,184,.35)` hover `.55` / 라이트·혼합 `rgba(15,23,42,.22)` hover `.38`) + 4개 이상에서 썸·`‹ ›` 화살표 동작 확인.
- `mobile.js` 기능 변경 금지(자산 버전 문자열 2곳만). 자산 버전 `r17-20270101b`(브리프) — r53.1 회귀 수정 때 `r17-20270101c`로 올림(아래 72.6).

#### 72.2 변경
- `prototype/index.html`
  - 상단바 로고 바로 뒤에 `<span class="topbar-divider" aria-hidden="true"></span>` 추가. 자산 버전 `r17-20270101b` → (r53.1) `r17-20270101c`.
- `prototype/styles.css`
  - **충돌하던 today-mode 전용 상단바 오버라이드 3블록 삭제**: r10 `body.today-mode .topbar { height: 0; … }`, r41 `body.today-mode .topbar { position: fixed !important; right: … }`(+bell 표시·`today-view r41-home top:0`), r50 `body.today-mode .topbar > .brand { position: fixed; left: calc(rail + 20px); }`.
  - **r53 블록 추가**: `html:root { --topbar-h: 56px !important; }`(레일 top·today-view top 도 56 으로 통일) · `body:not(.mobile-mode) .topbar` 공통 56px/padding 0 16px/플렉스 · `body.today-mode #today-view.r41-home { top: var(--topbar-h) !important; }` · 로고/구분선/날짜/되돌리기·다시 실행/테마 알약/검색/완료 비우기 공통 규칙(3테마 색) · 상단바 `#bell-btn` 숨김 · 필수 확인 알약 모달이 뜰 때 상단바 `z 90`(모달 오버레이가 상단바까지 딤) · 홈 `.h41-head` `padding-top: 10px` + `#h41-date` 숨김 · 홈 토스트 `top: 64px`.
  - 테마별 상단바 배경: 다크 `#07090D`/보더 `#1C2029` · 라이트·혼합 홈 `#FFFFFF`/`#E2E8F0` · 혼합 캔버스 `#1D4ED8`. 로고: 다크 글리프 `#4C8DF6`·눈 `#07090D`·워드마크 `#F8FAFC` / 라이트·혼합 홈 글리프 `#2563EB`·눈 `#FFFFFF`·워드마크 `#0F172A`·점 `#2563EB` / 혼합 캔버스 글리프 `#4C8DF6`·눈 `#1D4ED8`·워드마크 `#F8FAFC`.
  - `.h41-proj-track` 네이티브 스크롤바 숨김 + **항상 보이는 6px 커스텀 가로 스크롤바**(`.h41-proj-sb` / `.h41-proj-sb-thumb`, 다크 `rgba(148,163,184,.35)`→hover `.55`, 라이트·혼합 `rgba(15,23,42,.22)`→`.38`, 넘침 없으면 `is-idle` 로 숨김).
- `prototype/src/home41.js`
  - `renderProjects`: 트랙 아래 `<div class="h41-proj-sb"><div class="h41-proj-sb-thumb">` 추가.
  - `updateProjScrollbar(track)` — 썸 폭(`barW * clientW / scrollW`, 최소 28px)·위치를 스크롤에 맞춰 갱신(`updateProjArrows` 에서 매번 호출, 스크롤·리사이즈 반영).
  - `projEl` pointerdown: 썸 드래그로 `scrollLeft` 이동(포인터 캡처) · 트랙 빈 곳 클릭으로 부드럽게 이동.
- `prototype/src/home41-layout.js` (r53.1)
  - `NO_DRAG_SEL` 에 `.h41-proj-sb` 추가 — 썸을 끌 때 진행 중 프로젝트 카드가 함께 끌려가던 문제 수정.
- 버전 문자열 `r17-20270101b` → (r53.1) `r17-20270101c` (`index.html`·모든 `src/*.js` import·r29/r33/r36 셀프테스트). `mobile.js` 는 버전 문자열 2곳 외 변경 없음.
- `prototype/tests/r41-selftest.html`
  - 기존 기대값 갱신: A10(상단바 🔔 없음·날짜 표시·브랜드 left<40) · A11(상단바 날짜 + `#h41-date` 숨김) · F26(상단바 🔔 숨김, 레일 알림 하나) · F40(커스텀 6px 썸 가시성) · F44(핀 고정 시 상단바 로고/날짜 좌표 기준) · F71(혼합 홈 점 `#2563EB`·워드마크 `#0F172A`).
  - **F72~F75 추가(116 → 120검사)**: F72 홈·캔버스·메모 드로어에서 8개 요소 좌표 Δ≤1px(3테마, 높이 56px) · F73 상단바 🔔 제거(홈·캔버스) · F74 승인 로고 색(다크/라이트/혼합 홈·캔버스) · F75 프로젝트 4개+ 가로 넘침·썸 표시·`›`/`‹` 화살표·썸 드래그(카드 이동 0).
- `verification/run_static_checks.py`: 버전 문자열 갱신 + r53 검사 4건 추가(**850 → 854검사**). r31/r41/r42/r45/r46 토큰을 r53 구조에 맞게 갱신.

#### 72.3 검증 (로컬 · Headless Chromium)
- `run_logic_tests.py` **815 / 815** · `run_static_checks.py` **854 / 854**(대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **120 / 120**(페이지 오류 0).
- 로컬 실측: 홈·캔버스 상단바 rect 완전 일치 · 다크 글리프 `rgb(76,141,246)`·워드마크 `rgb(248,250,252)`·눈 `rgb(7,9,13)` · 라이트·혼합 홈 글리프 `rgb(37,99,235)`·워드마크 `rgb(15,23,42)` · 프로젝트 6개 `scrollWidth 1815 > clientWidth 978`, 썸 527×6px, 드래그 sl 600·화살표 sl 304·휠 240.

#### 72.4 배포·라이브 검증
- `main` **`1f101c8`**(r53 · 자산 `r17-20270101b`) → `main` **`a92630b`**(r53.1 썸 드래그 수정 · 자산 `r17-20270101c`) · Pages `built` 확인.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r53_live_report.json`) · 라이브 셀프테스트 **120 / 120** · 페이지 오류 0 · 콘솔 error/warning 0. 모든 브라우저 검증은 `?isolated=1`(실제 동기화 문서 `jenyu_il5EkdWuucIH` 쓰기 0).
- **상단바 픽셀 차이 표 (홈 vs 캔버스 vs 메모 드로어 · 1440×900 · 3테마, Δ = max(|Δx, Δy, Δw, Δh|))**

| 요소 | 홈 (x,y,w,h) | 캔버스 | 드로어 | Δ |
|---|---|---|---|---|
| P.Plan 로고 | 16,8,86,40 | 16,8,86,40 | 16,8,86,40 | 0px |
| P. 글리프 | 16,15,20,26 | 16,15,20,26 | 16,15,20,26 | 0px |
| 구분선 | 112,17,1,22 | 112,17,1,22 | 112,17,1,22 | 0px |
| 날짜 | 125,10,106,36 | 125,10,106,36 | 125,10,106,36 | 0px |
| ↶ 되돌리기 | 1068,10,36,36 | 1068,10,36,36 | 1068,10,36,36 | 0px |
| ↷ 다시 실행 | 1106,10,36,36 | 1106,10,36,36 | 1106,10,36,36 | 0px |
| 테마 알약 | 1156,11,96,34 | 1156,11,96,34 | 1156,11,96,34 | 0px |
| 🔍 검색 | 1260,10,36,36 | 1260,10,36,36 | 1260,10,36,36 | 0px |
| ✓ 완료 비우기 | 1302,10,110,36 | 1302,10,110,36 | 1302,10,110,36 | 0px |
| 상단바 높이 | 56px | 56px | 56px | 0px |

- 라이브 실측:
  - 로고 색 — 다크: 글리프/패스 `rgb(76,141,246)`·눈 `rgb(7,9,13)`·워드마크·점 `rgb(248,250,252)` / 라이트(홈·캔버스): `rgb(37,99,235)`·눈 `rgb(255,255,255)`·워드마크 `rgb(15,23,42)`·점 `rgb(37,99,235)` / 혼합 홈: 글리프 `rgb(37,99,235)`·워드마크 `rgb(15,23,42)` / 혼합 캔버스(파란 바): 글리프 `rgb(76,141,246)`·눈 `rgb(29,78,216)`·워드마크 `rgb(248,250,252)`.
  - 상단바 배경: 다크 `rgb(7,9,13)`(홈·캔버스 동일) · 라이트 `rgb(255,255,255)` · 혼합 홈 `rgb(255,255,255)` / 혼합 캔버스 `rgb(29,78,216)`.
  - 되돌리기·검색 배경 `rgba(0,0,0,0)`·보더 `0px`(테두리 없는 담백한 버튼) · 완료 비우기 다크 `rgb(18,21,28)`/라이트·혼합 `rgb(17,19,26)`·글씨 `rgb(230,234,240)`/`rgb(255,255,255)`.
  - 상단바 🔔: `#bell-btn` display `none`·rect 0×0(홈·캔버스) · 레일 하단 알림 버튼 클릭 → 알림함 열림 `true`.
  - 홈 헤더: 상단바 날짜 `1월 1일 금요일` · `#h41-date` 미표시 · 요약 `오늘 2/4 · 미정 4 · 예정 3 · 프로젝트 6` (84,66,201,20).
  - 프로젝트 6개 가로 스크롤: `scrollWidth 1815 > clientWidth 978` · 썸 `[101,790,527,6]` `rgba(148,163,184,0.35)` · `›` 클릭 `scrollLeft 304`(썸 left 265) · 썸 드래그 `600`(썸 left 424, hover `.55`) · 휠 `400` · `‹` 두 번 → `0`(썸 left 101).
- 라이브 캡처(`browser/`): `r53-LIVE-home-dark.png` · `r53-LIVE-canvas-dark.png` · `r53-LIVE-topbar-compare.png`(홈·캔버스 상단바 스트립 비교, 기준선 x·Δ 0px 주석) · `r53-LIVE-home-light.png` · `r53-LIVE-home-hybrid.png` · `r53-LIVE-canvas-light.png` · `r53-LIVE-canvas-hybrid.png` · `r53-LIVE-drawer-notes-dark.png` · `r53-LIVE-rail-alerts.png` · `r53-LIVE-projects-scroll.png` · `r53-LIVE-projects-scroll-crop.png` · `r53-LIVE-projects-scrolled.png`.
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 72.5 참고·한계
- 헤드리스 Chromium 은 오버레이 스크롤바를 써서 `::-webkit-scrollbar` 가 아예 그려지지 않는다(맥의 "스크롤할 때만 보기"도 동일). 그래서 진행 중 프로젝트 가로 스크롤바는 **직접 그리는 6px 썸(`.h41-proj-sb`)** 으로 바꿔 모든 플랫폼에서 항상 보이게 했다 — 네이티브 `overflow-x: auto` 스크롤·휠 가로 스크롤·`‹ ›` 화살표는 그대로.
- 상단바가 이제 56px 실제 흐름(flex column)이라 `#today-view` 가 `top: var(--topbar-h)`(56px) 아래에서 시작한다. 홈 헤더 `padding-top` 을 62→10px 로 줄여 카드 위치를 거의 그대로 유지했다(그리드 +4px).
- 필수 확인 알약·타이머 모달이 열릴 때는 `body.h41-modal-open` 일 때만 상단바 z 를 90 으로 낮춰 모달 딤이 상단바까지 덮는다. 평소에는 상단바 z 390 이라 메모/보관함 드로어(380)·레일(385) 위에 머문다.
- 혼합(hybrid) 테마는 보기별로 상단바 배경이 다르다: 홈은 흰 바(라이트 로고), 캔버스는 기존 `#1D4ED8` 파란 배너(파란 P. + 화이트 워드마크). 좌표는 두 보기에서 동일하다.
- 홈의 `#h41-date` 요소는 호환을 위해 DOM 에 남기고 CSS 로만 숨겼다(셀프테스트의 바깥 클릭 대상으로 사용).
- r53(1f101c8, `r17-20270101b`) 배포 직후 진행한 썸 드래그 실측에서, 썸을 끄는 동안 홈 카드 드래그(꾹 누르기 이동)가 같이 시작되어 카드가 80~112px 밀리는 회귀를 발견해 r53.1(a92630b)에서 `.h41-proj-sb` 를 카드 드래그 제외 목록에 넣어 고쳤고, 자산 버전을 `r17-20270101c` 로 올려 재배포·재검증했다(F75 에 썸 드래그 시 카드 이동 0 검사 추가).

### 73. r54 — 미니(배경 제거) 플로팅 링 우클릭 메뉴 · 간단히 보기 전환에도 홈 집중 도구 자리 고정 — 자산 버전 `r17-20270101d`

#### 73.1 요청 (2027-01-01)
- 사용자 제보: **"이거 한번눌러서 배경제거한 상태면은 그 우클릭 기능사라지네. 그리고 그거 배경제거하고 안하고 일때 옆에 프로젝트는 왜 움직임?"**
- **Bug 1** — 간단히 보기(배경 제거 · `.tw-mini-float`) 상태에서 집중 도구 우클릭 메뉴(`캔버스에 올리기` · `전체 보기/간단히 보기`)가 사라짐. 원인: `home41.js` 의 `contextmenu` 가 `#today-view` 안 `#h41-focus` 에만 붙어 있었고, 미니 플로팅 링은 `document.body` 포털(`#tw-mini-float`)이라 이벤트가 닿지 않았음.
- **Bug 2** — 배경 제거를 켜고 끌 때 옆 `진행 중 프로젝트` 카드가 움직임. 원인: 기본 그리드의 2행이 `auto` 라 미니가 되면 `#h41-focus` 내용 높이(187px → 159.25px)만큼 행이 줄고 `#h41-projects` 높이·`.h41-proj-track` 높이가 따라 줄었음. 커스텀 배치(`home41-layout.js`)에서는 자동 높이(`h:0`) 집중 도구 아래 카드의 y 좌표까지 밀렸음.
- `mobile.js` 기능 변경 금지(자산 버전 문자열만). 라이브 검증은 `?isolated=1` ONLY — 실제 동기화 문서 `jenyu_il5EkdWuucIH` 쓰기 0.

#### 73.2 변경
- `prototype/src/home41.js`
  - 우클릭: `root` 의 contextmenu 는 프로젝트 카드만 처리. **document 위임 `contextmenu` 추가** — `t.closest('#h41-focus, .tw-mini-float, [data-tw-mini-float]')` 이면 `preventDefault()` 후 같은 `showFocusMenu(e.clientX, e.clientY)` 호출(`.h41-focus-menu`, `z-index 470`).
  - 자리 잠금: `syncFocusSlotLock()` · `unlockFocusSlot()` · `FOCUS_SLOT_LOCK_ATTR='data-h41-slot-lock'`. 미니 중에는 `is-mini`·`minHeight` 를 잠시 걷고 **`offsetHeight`(CSS transform 영향 없음)** 로 전체 높이를 재 `#h41-focus { min-height: Hpx }` 로 잠근다. 기본 그리드 2행 auto 높이와 커스텀 절대 배치 높이가 미니 전후 동일하게 유지됨.
  - `render()` 에서 `renderFocus()` 직후 `syncFocusSlotLock()` · `document` `pplan:focus-mini-change` 수신 시 잠금 후 `layoutEngine.apply()` · `updateProjArrows()` · `resize` 시 재측정 · 미니 중 집중 도구 카드 리사이즈 핸들을 잡으면 잠금 해제.
- `prototype/src/timewidgets.js`
  - `twToggleFocusMini()` 끝에서 `document.dispatchEvent(new CustomEvent('pplan:focus-mini-change', { detail: { mini, prev } }))` (기존 `dispatchFocusHeightReset` 처럼 방어적 가드).
- 버전 문자열 `r17-20270101c` → `r17-20270101d` (`index.html`·모든 `src/*.js` import·r29/r33/r36 셀프테스트). `mobile.js` 는 버전 문자열만 변경.
- `prototype/tests/r41-selftest.html` **F76~F77 추가(120 → 122검사)**
  - F76: 홈에서 미니 진입 → `#tw-mini-float` 우클릭 → `.h41-focus-menu`(`캔버스에 올리기`·`전체 보기`, z 470, elementFromPoint 메뉴) · 우클릭만으로 미니 유지 · `캔버스에 올리기` → `canvas.workspace.widgets.focus.present=true`+메뉴 닫힘 · `전체 보기` → 미니 해제.
  - F77: 홈에서 미니 ON/OFF 반복 → `#h41-projects` rect `{x,y,w,h}` · `.h41-proj-track` `{clientWidth,scrollWidth,scrollLeft}` Δ 0px — 기본 그리드 + 커스텀 배치(`focus h:0` 왼쪽·`projects` 아래 행) 모두 · 잠금·해제 확인.
- `verification/run_static_checks.py`: 버전 d 갱신 + 이전 버전 잔존 목록(`r17-20261231j/k`, `r17-20270101a/b/c`) · **r54 검사 3건 추가(854 → 857검사)**.

#### 73.3 검증 (로컬 · Headless Chromium)
- `run_logic_tests.py` **815 / 815** · `run_static_checks.py` **857 / 857**(대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **122 / 122**(페이지 오류 0).
- 로컬 실측: 기본 그리드 미니 ON/OFF `#h41-projects` `(84, 623.5, 1012, 187)` 고정 · 트랙 `cw 978 sw 1815 sl 400` 유지 · 커스텀 자동 높이 배치 `(84, 796.5, 992, 159.25)` 고정 · 캔버스 왕복·새로고침(미니 저장) 후에도 `187px` 잠금 유지.

#### 73.4 배포·라이브 검증
- `main` **`390b6ae`**(자산 `r17-20270101d`) · Pages `built` 확인.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r54_live_report.json`) · 라이브 셀프테스트 **122 / 122** · 페이지 오류 0 · 콘솔 error/warning 0.
- 라이브 실측(1440×900 · dark · `?isolated=1`):

| 상태 | #h41-projects (x, y, w, h) | 트랙 (clientW, scrollW, scrollLeft) | Δ |
|---|---|---|---|
| 미니 OFF | 84, 623.5, 1012, 187 | 978, 1815, 300 | — |
| 미니 ON | 84, 623.5, 1012, 187 | 978, 1815, 300 | **0px** |
| 미니 OFF 복귀 | 84, 623.5, 1012, 187 | 978, 1815, 300 | **0px** |

- 라이브 우클릭: 플로팅 링(`#tw-mini-float` 1176,633,172,168 · z 390) 우클릭 → `.h41-focus-menu` `1260,717,172,80` · z `470` · 메뉴 중심 `elementFromPoint` = 메뉴 · 항목 `캔버스에 올리기 / 전체 보기` · 우클릭 뒤에도 `is-mini true`·플로팅 링 표시·잠금 `187`. `캔버스에 올리기` 클릭 → `widgets.focus.present true` · 메뉴 닫힘 · 토스트 · 미니 유지. `전체 보기` 클릭 → 미니 OFF·플로팅 숨김·잠금 해제.
- 라이브 캡처(`browser/`): `r54-LIVE-mini-ctxmenu.png`(배경 제거 플로팅 링 위로 우클릭 메뉴 열림) · `r54-LIVE-projects-stable.png`(미니 상태에서도 `진행 중 프로젝트` 카드 그대로) · `r54-LIVE-mini-ctxmenu-crop.png`(확대 크롭).
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 73.5 참고·한계
- 잠금은 미니 중 `#h41-focus` 에 인라인 `min-height`(잠금 높이 `data-h41-slot-lock`)를 걸고, 미니가 풀리거나 홈이 아닌 보기·리사이즈 시작 시 해제한다. 잠금 높이는 `offsetHeight`(정수 레이아웃 높이)라 화면 전환 페이드·스케일(`scale(.985)`) 중에도 정확하고, 캔버스 보기에서 미니를 켠 경우 홈으로 돌아올 때 `render()` 에서 다시 잰다.
- 플로팅 링 우클릭은 왼쪽 버튼 전용인 드래그·미니 토글 핸들러에 잡히지 않으며, 메뉴 항목 클릭은 기존 document 클릭 위임(`data-h41-focus-menu-act`)을 그대로 탄다.

### 74. r55 — 캔버스 집중 도구 드래그 이동 · 미니(배경 제거) 진입 제자리 고정(Δ0px) · 홈 요약 카운트 줄 제거 + 자연어 입력 바 60px 확장 — 자산 버전 `r17-20270101e`

#### 74.1 요청 (2027-01-01)
- 사용자 제보: **"하 노드에서 타이머랑 스톱워치 이동안됨. 그리고 한번눌러서 배경제거할때 그 위치가 아니라 딴데로 이동한다니까??"**
- **Bug 1** — 캔버스의 집중 도구(`focus`) 위젯이 드래그로 이동되지 않음. 원인: `canvas.js` `onPointerDown` 의 위젯 분기가 헤더(`.ws-w-head`)에서만 `startWidgetDrag` 를 시작했고, 본체는 `e.stopPropagation(); return;` 으로 끝났다. `.ws-w-focus-clean .ws-w-head` 는 우상단 24px 버튼 3개(× ⌄ ⋯)뿐이라 잡을 곳이 없어 사실상 이동 불가.
- **Bug 2** — 미니(배경 제거 · `.tw-mini-float`)로 들어갈 때 링이 다른 자리로 튐. 원인 2가지:
  1. `twToggleFocusMini` 는 전환 직전 앵커를 **위젯 상자 중심**으로 잡았고(링 중심이 아님), `applyFloatPos` 는 float 상자 중심을 앵커에 맞췄다.
  2. `app.js` `applyLayout()` 끝의 `twSyncMiniAnchor()` 가 `miniAnchor = null` 로 앵커를 지우고 **미니로 이미 줄어든 뒤의 위젯 중심**을 다시 쟀다. `applyLayout` 은 모든 스토어 변경(renderAll)마다 불리므로 진입 직후에도 앵커가 지워져 링이 축소된 카드 중심으로 이동(캔버스 −68~103px, 홈 −18.5px).
- (스티어링 추가 1) **"그리고 홈에 자연어 위에 할일 미정 프로젝트 뭐 개수센서 없애"** — 홈 자연어 입력 바 위 요약 줄(`오늘 1/3 · 미정 3 · 예정 2 · 프로젝트 6`, `#h41-summary`) 제거.
- (스티어링 추가 2) **"자연어 높이를 늘려 차라리"** — 요약 줄이 쓰던 만큼 자연어 입력 바를 46px → 60px 로 확장(추가 버튼·스파크 아이콘·플레이스홀더 세로 가운데 정렬).
- `mobile.js` 기능 변경 금지(자산 버전 문자열만). 라이브 검증은 `?isolated=1` ONLY — 실제 동기화 문서 `jenyu_il5EkdWuucIH` 쓰기 0.

#### 74.2 변경
- `prototype/src/canvas.js`
  - `onPointerDown` 위젯 분기: `focus` 위젯(비미니)의 버튼 아닌 표면(링 둘레·링 밖 여백·스톱워치 빈 표면·탭 바깥 여백)을 잡으면 `startWidgetDrag(e, wId0, wsEl0, { deferCapture: true, focusBodyClick: true, focusMiniClick })` — 5px 이상 움직여야 이동(그 전까지 포인터 캡처 미룸). 탭(`.tw-tab`)·버튼(`▷ ↻` 등 `data-tw-act`)은 기존대로 클릭 전용.
  - `finishWidgetDrag`: 이동 없는 클릭은 재렌더 없이 click 이벤트로 넘겨 `data-tw-act="mini-toggle"` 은 timewidgets 클릭 핸들러가 미니 토글, 빈 여백(`!focusMiniClick`)은 홈 카드처럼 `twToggleFocusMini()` 로 토글. 이동 뒤에는 기존 `wsClickSuppressUntil` 로 따라오는 click 차단.
- `prototype/src/timewidgets.js`
  - `focusViewKey()` · `focusAnchorInner(host, tab)` (타이머=`.tw-pane-timer .tw-ring-wrap`, 스톱워치=`.tw-pane-stopwatch`) · `measureFocusAnchor(host)` — **전환 직전 눈에 보이던 링/스톱워치 표시의 실제 화면 중심**(`getBoundingClientRect` 중심)을 앵커로.
  - `twToggleFocusMini`: 미니 진입 시 저장 `miniPos` 삭제 후 `miniAnchorView = focusViewKey(); miniAnchor = measureFocusAnchor();` (이전에는 위젯 상자 중심).
  - `applyFloatPos`: 플로팅 요소 안의 **보이는 링/스톱워치 표시 중심**이 `miniAnchor` 와 같아지도록 현재 float 위치에서 차이만큼 보정 후 최소 clamp → 렌더된 링 중심 Δ≤1px. 수동 드래그(`miniUserDragged && miniPos`)는 그대로 유지.
  - `twSyncMiniAnchor`: 같은 화면에서 `applyLayout` 이 다시 불려도 앵커를 지우지 않고, **실제로 화면(홈↔캔버스)을 옮겼거나 앵커가 없을 때만** 재측정. 340/500ms 재적용 타이머도 앵커 유지(같은 화면에서는 같은 자리 재적용만).
- `prototype/index.html` · `prototype/src/home41.js` · `prototype/styles.css`
  - `<p id="h41-summary">` 삭제, `renderHead` 에서 요약 카운트 렌더 제거(날짜 텍스트만 갱신).
  - `.h41-head` 기본 `display:none` — 커스텀 배치일 때만 `.has-reset`(레이아웃 초기화 버튼) 이 보이며, 흐름에서 빠지도록 `position:fixed; right:24px; bottom:18px; z-index:58` (커스텀 배치로 바꿔도 카드가 밀리지 않음 — F49 회귀 없음).
  - `.h41-nlp-slot` `margin: 14px 0 16px` · `#nlp-form` `height: 60px; padding: 0 10px 0 18px; gap: 12px; border-radius: 14px` · `.nlp-icon svg` 20px · `#nlp-input` 15px · `.nlp-submit` `height: 42px; padding: 0 22px` — 모두 세로 가운데 정렬.
- 버전 문자열 `r17-20270101d` → `r17-20270101e` (`index.html`·`src/*.js`·r29/r33/r36 셀프테스트). `mobile.js` 는 버전 문자열 2곳만 변경.
- `prototype/tests/r41-selftest.html` **F78~F81 추가(122 → 126검사)**, A11 갱신(#h41-summary 없음·자연어 바 60px), F65 를 r55 기준(전환 직전 링 중심 Δ≤2px)으로 갱신.
  - F78: 캔버스 집중 도구 드래그 — 타이머 탭 +90,+70 · 스톱워치 탭 클릭 전환 후 −80,+60 (Δ>60) · 탭 클릭 정상 · 이동 없는 클릭은 미니 토글.
  - F79: 이동한 캔버스 위젯 + 팬/줌(0.84 · −130,74) + 낡은 `miniPos(32,32)` → 미니 진입 Δ0px(950ms 유지) · 수동 드래그 유지 · 끄고 다시 켜면 위젯 링 자리 재고정.
  - F80: 홈 `#h41-focus` 링 → 미니 진입 Δ0px(700ms 유지) · 끄면 홈 그대로 링 자리 복귀.
  - F81: `#h41-summary` 제거 · 기본 배치 헤더 높이 0(상단바~자연어 바 간격 14px) · 입력 바 60px · 추가/아이콘/입력칸 세로 중심 Δ≤1.5px · 카드 5개 유지 · 커스텀 배치에서 초기화 버튼 헤더 표시.
- `verification/run_static_checks.py`: 버전 e 갱신 + 이전 d 잔존 가드 + r51 검사 2건을 r55 구현/테스트명에 맞게 갱신 + **r55 검사 4건 추가(857 → 861검사)**.

#### 74.3 검증 (로컬 · Headless Chromium)
- `run_logic_tests.py` **815 / 815** · `run_static_checks.py` **861 / 861**(대비 264 / 264) · `run_dom_smoke.py` **54 / 54** · `tests/r41-selftest.html` **126 / 126**(페이지 오류 0).
- 로컬 실측: 타이머 탭 드래그 +90,+69 ~ +90,+70 · 스톱워치 탭 −80,+70 · 캔버스 미니 Δ 0/0px(950ms 뒤 0/0 · 드래그 후 재진입 0/0) · 홈 미니 Δ 0/0px · 홈 상단바 bottom 56 → 자연어 바 top 70(간격 14px), 높이 60px, 추가/아이콘/입력칸 cy 모두 100.

#### 74.4 배포·라이브 검증
- `main` **`b3583d1`**(자산 `r17-20270101e`) · Pages `built` 확인.
- **SHA-256 로컬=라이브 21 / 21 일치**(`verification/r55_live_report.json`) · 라이브 셀프테스트 **126 / 126** · 페이지 오류 0 · 콘솔 error/warning 0 (모든 브라우저 검증 `?isolated=1`).
- 라이브 실측(1440×900 · dark · `?isolated=1`):

| 항목 | 실측 | Δ / 판정 |
|---|---|---|
| 홈 요약 줄 | `#h41-summary` 없음 · `.h41-head` display none(높이 0) | 제거 확인 |
| 홈 자연어 바 | (84, 70, 1328, **60**) · 상단바 bottom 56(간격 14px) · 추가/아이콘/입력칸 cy = 100 | 높이 46→60px, 중심 Δ0 |
| 홈 미니 제자리 | 링 중심 (1262, 724) → 플로팅 링 중심 (1262, 724) · 900ms 뒤도 동일 | **Δx 0px · Δy 0px** |
| 캔버스 타이머 탭 드래그 | 위젯 (424, 249) → (514, 317) · 저장 x 458 y 210 · 탭 timer 유지 | **Δx +90 · Δy +68px** |
| 캔버스 스톱워치 탭 | 탭 클릭 전환 ✓ · 드래그 위젯 → (−84, +58) (이웃 위젯 스냅 2px 보정) | **Δx −84 · Δy +58px** |
| 캔버스 미니 제자리 | 이동한 위젯 · 줌 84% · 팬(−130,74) · 낡은 miniPos(32,32) → 링 중심 (570, 514) → 플로팅 링 중심 (570, 514) · 950ms 뒤 동일 | **Δx 0px · Δy 0px** |

- 라이브 캡처(`browser/`): `r55-LIVE-canvas-drag-moved.png`(캔버스 집중 도구를 타이머 +90/+68 · 스톱워치 −84/+58 로 옮긴 상태) · `r55-LIVE-canvas-mini-exact.png`(전환 직전 링 자리 점선 원 위에 플로팅 링이 정확히 겹침 · Δ0px 배지) · `r55-LIVE-home-mini-exact.png`(홈 요약 줄 없는 화면 + 확장된 자연어 바 + 제자리 플로팅 링 · Δ0px 배지).
- 라이브 URL: `https://nyunyu004.github.io/life-os-v3/prototype/#sync=jenyu_il5EkdWuucIH`.

#### 74.5 참고·한계
- 미니 앵커는 "위젯 상자 중심"이 아니라 **지금 눈에 보이는 링(스톱워치 탭은 스톱워치 표시 영역)의 중심**이다 — 배경만 사라지고 링은 그 자리에 그대로 남는다. 화면(홈↔캔버스)을 실제로 옮기면 새 화면의 링 자리로 다시 잡고, 사용자가 플로팅 링을 끌어 옮긴 위치는 끄기 전까지 유지한다.
- 캔버스 집중 도구 카드 본체는 5px 이상 움직이면 이동, 그 미만의 짧은 클릭은 링·숫자 위면 `data-tw-act=mini-toggle`(미니 토글), 빈 옆 여백이면 `twToggleFocusMini()` 로 미니 토글 — 탭·재생·초기화·시간 입력 버튼은 기존 클릭 동작 그대로.
- 홈의 '레이아웃 초기화' 버튼(커스텀 배치일 때만)은 흐름을 밀지 않도록 화면 오른쪽 아래 고정 배치로 옮겼다.
- 라이브 스톱워치 탭 드래그 실측 Δy +58px 은 요청 −84,+58 이 이웃 위젯과의 마그네틱 스냅으로 그대로 맞은 값(셀프테스트 F78 은 +70/70 조건으로 통과).
