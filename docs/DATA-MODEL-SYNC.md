# Life OS v3.0 — 데이터 모델 & 동기화 규칙

> 구현 원천: `prototype/src/store.js` (순수 데이터 계층) · `prototype/src/nlp.js` (입력 → 데이터 반영)
> 상태 버전: `VERSION = 3` · IndexedDB: DB `life-os-v3-db` / store `kv` / key `life-os-v3`

---

## 1. 전체 상태 스키마

```jsonc
{
  "version": 3,
  "items": {
    "itm_xxx": {
      "id": "itm_xxx",
      "type": "task",                 // task | note | event
      "title": "홈택스 확인",
      "memo": "",                     // 자유 메모(메모 아이템 본문 포함)
      "status": "todo",               // todo | done | optional | archived | cancelled
      "important": false,
      "category": "admin",            // shopping | work | life | health | admin | study | event | idea
      "scheduledAt": "2026-12-28",    // 실행 예정일 (YYYY-MM-DD, 로컬 날짜)
      "dueAt": null,                  // 마감일 (YYYY-MM-DD)
      "remindAt": null,               // 알림 시점 (ISO datetime, UTC 저장 → 로컬 표시)
      "createdAt": "2026-12-24T06:50:00.000Z",
      "updatedAt": "2026-12-24T06:50:00.000Z",
      "completedAt": null,
      "source": "nlp",                // manual | nlp | demo | subtask | note | canvas
      "rawText": "담주에 홈택스 확인해야", // 자연어 원문 절(문장 조각)
      "autoDone": false               // 상위 자동 완료 여부(하위가 모두 완료되어 자동으로 done 이 됨)
    }
  },
  "edges": [
    { "id": "edg_xxx", "from": "itm_parent", "to": "itm_child", "type": "parent_child", "createdAt": "..." }
  ],
  "canvas": {
    "nodes": {
      "nod_xxx": { "id": "nod_xxx", "itemId": "itm_xxx", "x": 444, "y": 220,
                   "locked": false, "manual": true, "collapsed": false, "groupId": null }
    },
    "groups": [ { "id": "grp_xxx", "title": "그룹 1", "nodeIds": ["nod_a", "nod_b"], "collapsed": false } ],
    "view": { "zoom": 1, "panX": 24, "panY": 16 },
    "connectType": "related",        // 새 연결선의 기본 유형
    "showMinimap": true,
    "showDone": true
  },
  "questions": [
    { "id": "q_xxx", "text": "‘전입신고’는 어느 날 하면 좋을까요?", "hint": "...", "choices": ["오늘", "내일"],
      "linkedItemId": "itm_xxx", "createdAt": "...", "remindAt": null,
      "remindMode": "inapp",          // inapp | push | email
      "status": "open",               // open | snoozed | archived | dismissed | answered
      "snoozeUntil": null, "answer": null, "answeredAt": null, "dismissedPermanently": false }
  ],
  "rawCaptures": [ { "id": "raw_xxx", "text": "아 맞다 담주에 …", "at": "...", "summary": "…" } ],
  "settings": { "leftWidthPct": 22, "leftCollapsed": false, "mobilePreview": false, "activeFilter": null },
  "meta": { "createdAt": "...", "seed": "default" }   // default | preset-50 | preset-100
}
```

### 1.1 필드 규칙

| 필드 | 규칙 |
|---|---|
| `items[].status` | `todo`(예정) · `done`(완료) · `optional`(선택) · `archived`(보관) · `cancelled`(취소). **`optional`/`archived`/`cancelled` 는 진행률에서 제외**(2.3). `cancelled` 는 중복 감지·목록에서 제외 |
| `scheduledAt` / `dueAt` | 로컬 날짜 문자열 `YYYY-MM-DD` 만. 시간은 두지 않는다(날짜 단위 계획). 비교는 문자열 사전순(ISO 날짜) |
| `remindAt` / `snoozeUntil` | ISO datetime(UTC). 표시 시 로컬 변환. **할 일의 `remindAt` 과 질문의 `snoozeUntil` 은 서로 무관** |
| `autoDone` | `true` 인 `done` 상위는 leaf 가 하나라도 미완료가 되면 자동으로 `todo` 로 되돌아간다. 사용자가 직접 체크한 `done`(`autoDone=false`)은 하위 상태 때문에 자동 해제되지 않는다 |
| `rawText` | 자연어에서 생성된 항목에만. 원문 전체는 `rawCaptures` 에 최대 200건 |
| `type` | `task` 할 일 · `note` 메모(체크 없음, `↗ 할 일로 전환` 시 `type='task'`, `archived` 였다면 `todo`) · `event` 일정(오늘 일정 섹션, 체크 없음) |

---

## 2. 단일 `itemId` 모델

**원칙: "항목(item)은 하나, 보이는 곳은 여러 곳."**

- 리스트 행, 캔버스 노드, 노드 안 하위 작업 행, 질문의 `linkedItemId` 는 모두 같은 `itemId` 를 참조한다.
- `canvas.nodes` 에는 **itemId 당 최대 1개 노드**만 허용한다(`placeOnCanvas` 가 중복 배치 시 기존 노드를 반환). 데이터 복제 없음.
  - 왼쪽 리스트의 `쌀 사기` 를 캔버스로 끌어다 놓아도 `items` 수는 늘지 않고, `nodes[n].itemId === 쌀사기.id`.
  - 제목 변경·체크·진행률은 같은 item 을 읽으므로 즉시 양쪽에 반영된다.
- 노드가 없는 item(캔버스에 올리지 않은 것)도 데이터는 온전하다. 노드만 제거해도 item·edge 는 유지된다.
- `deleteItems` 는 item 을 지우고 그 item 을 가리키는 엣지·노드·그룹 멤버십·질문 링크를 함께 정리한다.

### 2.1 같은 항목을 여러 곳에 표현하는 규칙

| 표현 | 조건 |
|---|---|
| 리스트 "프로젝트 · 하위 작업" 행 | `parent_child` 자식이 있는 task(부모) + 그 자식들(재귀, 최대 2단계 들여쓰기) |
| 리스트 "할 일" | 부모도 자식도 아닌 task, `category ≠ shopping`, 미완료 |
| 리스트 "장보기" | `category = shopping` task, 미완료, 부모/자식 아님 |
| 리스트 "오늘 일정" | `type=event` && `scheduledAt = today` |
| 리스트 "다가오는 마감" | task, `status=todo`, `0 ≤ dueAt − today ≤ 7` |
| 노드 "하위 작업 목록" | 그 item 의 **직접** `parent_child` 자식 |
| 노드 진행률 | 아래 2.3 |

---

## 3. 엣지 (3종)

```
related      : 관련 정보 — 무방향 의미(시각상 from→to 곡선), 진행률 미반영, 기본 유형
parent_child : 상위·하위 — from = 상위(부모), to = 하위(자식), 진행률 반영, 순환 금지
sequence     : 선행·후속 — from = 먼저 하는 일, to = 나중 할 일, 의존 관계, 순환 금지, 진행률 미반영
```

| 규칙 | related | parent_child | sequence |
|---|---|---|---|
| 자기 연결(from=to) | 금지 | 금지 | 금지 |
| 중복 판정 | 무방향 쌍 `{from,to}` 동일 시 중복 | 무방향 쌍 동일 시 중복(역방향도 중복) | **방향 쌍** `(from,to)` 동일 시 중복 |
| 순환 검증 | 해당 없음 | 같은 유형 그래프에서 `to → … → from` 경로가 있으면 거부 | 동일 |
| 소유 제한 | 없음 | 다중 상위 허용(DAG) | 다중 선행/후속 허용(DAG) |
| 진행률 반영 | ✗ | **✓** | ✗ |

- 구현: `canAddEdge(state, from, to, type, ignoreEdgeId?)`, 경로 탐색 `hasPath(state, src, dst, type, ignoreEdgeId)` — 해당 유형의 엣지만 사용하는 BFS.
- 거부 사유 문자열 예: `이미 같은 유형으로 연결되어 있어 중복 연결을 막았습니다.`, `순환 의존성이 생겨 연결할 수 없습니다(후속 작업이 이미 선행으로 이어져 있음).`, `순환 상위·하위가 되어 연결할 수 없습니다(이미 내 하위/상위로 이어져 있음).`
- 엣지 유형 전환 `trySetEdgeType(edgeId, type)`: 자기 자신을 제외(`ignoreEdgeId`)하고 `canAddEdge` 재검증 후 반영. `parent_child` 로 바뀌면 관련 항목의 상위 완료 상태를 재계산.
- 엣지 삭제 `removeEdge/removeEdges`: `parent_child` 삭제 시 영향받는 상위·하위의 자동 완료 재계산.
- 캔버스 표시: 두 item 이 모두 캔버스에 노드로 있을 때만 선을 그린다(데이터 엣지는 유지). 유형별 색/굵기/점선은 `LIFE-OS-V3-SPEC.md` 6.3.

---

## 4. 진행률 (leaf 기준)

### 4.1 정의

```
children(X)  = { c | ∃ e ∈ edges : e.type = parent_child ∧ e.from = X ∧ e.to = c ∧ c ∈ items }
rawLeaf(X)   = if children(X) = ∅ then {X}
               else ⋃_{c ∈ children(X), status(c) ∉ {optional, archived, cancelled}} rawLeaf(c)   // 중복 제거(Set)
               // children(X) ≠ ∅ 인데 모든 자식이 제외 상태이면 ∅

P(X): done  = |{ l ∈ rawLeaf(X) | status(l) = done }|
      total = |rawLeaf(X)|
      pct   = total = 0 ? null(집계 제외) : round(done / total × 100)
```

- **말단(leaf)만** 분모·분자에 들어간다. 중간 단계(부모)가 `done` 이든 아니든 진행률에는 직접 영향이 없다.
- **제외 상태**: `optional`(선택) · `archived`(보관) · `cancelled`(취소). 자식이 제외 상태면 그 자식과 그 아래 전체가 계산에서 빠진다.
- **모두 제외** → `total=0, pct=null, allExcluded=true` → UI 표시 `제외`.
- **계층 중복 집계 방지**: `rawLeaf` 는 `Set` 기반으로 같은 leaf 를 한 번만 센다. 중간 단계의 상태나 수는 더하지 않는다.
- **다중 상위(공유 leaf)**: 한 leaf 가 두 상위에 `parent_child` 로 붙을 수 있다. 각 상위는 자기 reachable leaf 집합으로 독립 계산하며, **상위 간 합산은 하지 않는다**(전체 합계 개념 없음).
- **사이클 방어**: `visited` 로 순회 중 재방문을 차단(정상적으로는 `canAddEdge` 가 사이클을 막음).

구현: `collectLeafIds(state, itemId, visited?)`, `getProgress(state, itemId)` → `{done, total, pct, excluded, allExcluded, hasChildren, leafIds}`.

### 4.2 시드 데이터 계산 예

| 프로젝트 | 하위(상태) | 계산 | 결과 |
|---|---|---|---|
| Life OS v3 출시 준비 | 벤치마킹 문서 정리(done), 프로토타입 버그 수정(todo), 사용성 검증 리포트 작성(todo), README 작성(todo) | 1 / 4 | **25%** |
| 이사 준비 | 전입신고(todo), 인터넷 설치 예약(done), 가전 구매 견적(**optional**) | 제외 후 1 / 2 | **50%** |
| 연말 정산 | 연말 정산 서류 모으기(todo, 실행 예정 12/28), 카드 사용 내역 정리(todo) | 0 / 2 | **0%** |
| 이사 준비(가전 견적이 유일한 자식이라면) | 가전 구매 견적(optional) | children≠∅ & 제외 자식만 → ∅ | **집계 제외(null)** |

### 4.3 완료 전파 (`toggleDone(itemId)`)

```
if status(item) ≠ done:
    DFS 하위 전체: status ∈ {todo, done} 인 자손만 done 으로 (optional/archived/cancelled 는 건드리지 않음)
    item.autoDone = false
    recomputeAncestors(item)
else:  // 완료 취소
    item.status = todo, item.autoDone = false, completedAt = null
    recomputeAncestors(item)

recomputeAncestors(x):   // parent_child 상위로 거슬러 올라가며
    for p ∈ parents(x):
        pr = getProgress(p)
        if pr.total > 0:
            if pr.done == pr.total and status(p) ≠ done:  status(p)=done, autoDone=true
            else if pr.done < pr.total and status(p)=done and autoDone(p):  status(p)=todo, autoDone=false
        계속 상위로
```

- `setStatus(id, status)` (직접 상태 변경: 선택/보관/취소 등): `autoDone=false`, `completedAt` 갱신 후 상위 재계산.
- 신규 `parent_child` 추가·유형 전환·삭제 시에도 영향받는 상위 재계산.
- 리스트·노드·진행 칩·진행 바는 모두 `getProgress` 를 즉시 다시 읽는다(별도 캐시 없음).

---

## 5. 캔버스 노드 제거 vs 데이터 영구 삭제

| 구분 | 트리거 | 하는 일 | 하지 않는 일 | 확인 모달 | Undo |
|---|---|---|---|---|---|
| **캔버스에서 노드 제거** | `Delete`/`Backspace`(엣지 미선택), 툴바 `⊖ 캔버스에서 제거`, `removeNodeFromCanvas(nodeIds)` | `canvas.nodes[id]` 삭제, 그룹 `nodeIds` 에서 제거, 빈 그룹 정리 | `items`·`edges`·질문 링크는 **그대로**. 목록에 그대로 남음 | 없음(토스트로 "데이터는 목록에 남아 있음" 안내) | ✓ (1단계) |
| **데이터 영구 삭제** | `Shift+Delete`, 툴바 `🗑 데이터 삭제`, `deleteItems(itemIds)` | `items[id]` 삭제, 그 item 이 `from` 또는 `to` 인 **모든 엣지** 삭제, 그 item 의 **모든 노드**·그룹 멤버십 정리, 질문 `linkedItemId` 해제 | 하위 item 자체는 삭제하지 않음(연결만 사라져 독립 항목이 됨) | **필수**(위험 스타일, 대상 제목 나열) | ✓ (토스트 "Undo 가능") |

- 자연어 삭제(“…지워줘”)는 후보를 찾아 **확인 모달**(후보 선택) 후에만 `deleteItems` 실행. 후보가 없으면 아무 것도 하지 않고 안내.
- 프리셋 교체(`replaceState`)와 초기화(`resetTo`)는 캔버스 노드·엣지·items·questions·rawCaptures 를 전부 교체한다(Undo 1단계).

---

## 6. 캔버스 상태·자동 정렬

```js
canvas.nodes[nodeId] = { id, itemId, x, y, locked, manual, collapsed, groupId }
```

| 필드 | 의미 |
|---|---|
| `x,y` | 월드 좌표(px). 노드 왼쪽 위 기준 |
| `locked` | 사용자가 🔒 고정. 이동 불가, 자동 정렬 제외 |
| `manual` | 사용자가 드래그했거나 드롭 배치한 노드 = 수동 위치. 자동 정렬 제외. 자동 정렬로 이동된 노드는 `false` 로 되돌림 |
| `collapsed` | 노드 접힘(본문 숨김) |
| `groupId` | 그룹 멤버십(그룹 접힘 시 숨김) |

### 6.1 자동 정렬 알고리즘 (`computeAutoLayout`)

1. `parent_child` 그래프에서 각 item 의 깊이(루트=0)를 계산(캐시, 사이클 방어).
2. `locked || manual` 노드는 **고정 집합(fixed)** — 좌표 유지, 점유 사각형(300×140)으로 등록. `skipped` 에 노드 id.
3. 나머지(movable)를 깊이별 열로 묶고, 열 안 정렬 키: 부모 노드의 y → item.createdAt 문자열 → id.
4. `x = 48 + depth × (300 + 96)`. `y` 는 열 커서(시작 48)와 부모 노드 y 중 선호값 → **점유 사각형과 겹치면 24px 씩 아래로** 내려 빈자리 확보 → 점유 등록 → 커서 갱신.
5. 결과: `{ moved: {nodeId:{x,y}}, skipped: [locked|manual], columns }`.

- **수동 위치 보존**: 드래그 종료 시 `moveNodes(moves, {checkpoint:true})` 가 `manual=true` 로 저장하므로, 이후 자동 정렬은 그 노드를 건드리지 않는다.
- **잠금 해제 후**에도 `manual=true` 가 남아 있으면 자동 정렬 대상이 아니다(자동 대상으로 되돌리려면 자동 정렬이 아닌 재배치가 필요 — 현 프로토타입은 `manual` 을 자동으로 끄지 않는다. 수동 위치의 의도를 존중).
- 그룹 `collapsed` 는 자동 정렬에 영향을 주지 않는다(숨겨진 노드도 좌표 유지).

### 6.2 뷰

`canvas.view = {zoom(0.25–2), panX, panY}` — 팬/줌 종료 시 저장(IndexedDB). 새로고침 후 유지.

---

## 7. 질문(AI 알림센터) 상태 머신

```
            answer / 선택지            ┌─ answered (answer, answeredAt)
   ┌──────────────────────────────────┤
   │                                  └─ (질문함에서 확인, 되돌리기 없음)
 open ──snooze(1h|3h|tomorrow|custom)──▶ snoozed (snoozeUntil) ──(now ≥ snoozeUntil)──▶ [도래: 지금 질문에 표시]
   │                                  │
   │                                  ├─ archive   ─▶ archived  ──restore──▶ open
   │                                  └─ dismiss   ─▶ dismissed(dismissedPermanently) ──restore──▶ open
   │
   └─ remindMode 변경: inapp | push | email  (상태 유지, 선택값만 저장)
```

- **도래 판정** `dueQuestions(now)`: `status=open` 이고 (`remindAt` 없음 또는 `≤ now`) → 도래. `status=snoozed` 이고 `snoozeUntil ≤ now` → 도래.
- **배지** `openQuestionCount(now)` = 도래한 질문 수.
- **보류 옵션 6**: `1h`(+60분) · `3h`(+180분) · `tomorrow`(다음 날 09:00 로컬) · `custom`(지정 ISO) · `archive`(알림 없이 보관 = `archived`) · `dismiss`(다시 묻지 않기 = `dismissed`, `dismissedPermanently=true`).
- **알림 방식 3**: `inapp`(앱 내) · `push`(푸시) · `email`(이메일 요약) — **발송은 시뮬레이션**(저장만).
- **기한 독립**: 보류·답변·알림 방식 변경은 어떤 item 의 `dueAt`/`scheduledAt`/`remindAt` 도 바꾸지 않는다(연결은 `linkedItemId` 표시용).
- 질문함 정렬: `open → snoozed → archived → answered → dismissed`.

---

## 8. 저장·복원·동기화

### 8.1 IndexedDB

| 항목 | 값 |
|---|---|
| DB | `life-os-v3-db` (version 1) |
| object store | `kv` (out-of-line key) |
| key | `life-os-v3` |
| value | 상태 전체(위 1장) — JSON 직렬화 가능한 plain object |
| 저장 시점 | 상태 변경마다 `persist()` → **120ms 디바운스** 후 `put`. 드래그 이동은 종료 시 1회, 팬/줌은 종료 시 1회, 프리셋/초기화는 즉시 |
| 복원 | 부팅 시 `load()` → `version === 3 && items` 이면 `loadState()`(history 초기화, 누락 필드 기본값 보정). 없으면 시드(`seedInitialState`)를 저장 |
| 실패 시 | IndexedDB 불가/오류 → 콘솔 경고 후 **메모리 상태로 계속 동작**(화면 차단 없음) |
| 초기화 | `resetTo(seedInitialState)` → 시드로 교체 + 즉시 저장(Undo 가능) |
| 부하 프리셋 | `seedPresetState(50|100)` → 결정적 생성 → `replaceState` (필터 해제, 모바일/좌측 설정 유지) |

### 8.2 충돌·순서

- 단일 사용자·단일 탭 로컬 앱이므로 충돌 해결이 없다(마지막 저장이 이김). 여러 탭이 동시에 열리면 마지막에 저장한 탭의 상태가 남는다(문서화된 한계).
- 스냅샷은 `JSON.parse(JSON.stringify())` 깊은 복사. IndexedDB 저장 value 도 plain object.

### 8.3 Undo/Redo

| 항목 | 규칙 |
|---|---|
| 범위 | `{items, edges, canvas, questions}` 스냅샷 (rawCaptures·settings·view 는 대상 아님) |
| 스택 | past 최대 **60**, future는 새 커밋 시 비움 |
| 단위 | 액션 1개 = 1단계. 예외: 드래그(`checkpoint` 1회), 자연어 1입력(`beginBatch/endBatch`)은 여러 변경을 **1단계**로 묶음 |
| 위치 | `undo()` → future 로 현재 push, past pop 복원 → `emit()`(전체 렌더) → persist. `redo()` 대칭 |
| 라벨 | `historyLabels()` 로 디버깅·검증용 라벨 노출 |

### 8.4 날짜 필드 분리 매핑 (자연어 → 데이터)

| 표현 | 필드 | 예 |
|---|---|---|
| `~까지`, `마감`, `기한` | `dueAt` | “세금 신고 내일까지” → `dueAt=2026-12-25` |
| `알려줘`, `알림`, `리마인드`, `깨워줘` (+ 시간) | `remindAt`(시간 없으면 09:00) | “치과 예약 모레 오전 9시에 알려줘” → `remindAt=2026-12-26T09:00(local)` |
| 그 외 날짜 (일정 변경 포함) | `scheduledAt` | “담주에 홈택스 확인” → `2026-12-28` · “지도 오류 내일로 미뤄줘” → `2026-12-25` |
| 질문 보류 | `questions[].snoozeUntil` | 할 일 날짜와 무관 |

날짜 파서(`parseWhen`) 우선순위: 글피 → 모레 → 내일/낼 → 오늘 → 다음 주/담주 → 이번 주 → 월말 → 주말 → N일 뒤 → N주 뒤 → N월 N일 → N/M → (월~일)요일. “다음 주/담주” = **다음 주 월요일**, “이번 주(조회)” = **월~일 범위**, “월말” = 이번 달 마지막 날, “주말” = 이번 주 토요일(지났으면 다음 주 토요일).

### 8.5 필터 스펙

| kind | 정의 | 사용처 |
|---|---|---|
| `range` `{range:{kind:'week'|'day', start, end}}` | `type≠note`, `status∉{cancelled,archived}`, (`scheduledAt` 또는 `dueAt` ∈ [start,end]) — `filterItemsByRange` | “이번 주에 뭐 해야 하지?” 등 |
| `notes` `{terms}` | `type=note` 이고 제목+memo에 모든 토큰 포함 | “아까 적은 디자인 아이디어 보여줘” |
| `search` `{query}` | `store.search(query)` 결과 items | 검색 오버레이 → 필터 적용 시 |
| `item` `{itemId}` | 단일 항목 | (확장용) |

필터는 `settings.activeFilter` 에 저장되며 **목록에만** 적용된다(캔버스·모바일 영향 없음). ✕/Esc 로 해제.

---

## 9. 향후 어댑터 인터페이스 (클라우드 DB / LLM)

### 9.1 저장 어댑터 (`createIndexedDbAdapter` 와 동일 형태)

```ts
interface PersistenceAdapter {
  load(): Promise<LifeOSState | null>;
  save(state: LifeOSState): Promise<void>;   // 전체 스냅샷 저장(프로토타입)
  clear(): Promise<void>;
}
// v3 프로토타입: createIndexedDbAdapter('life-os-v3-db','kv') · 테스트: createMemoryAdapter()
```

클라우드 DB 로 갈 때의 권장 계약(프로토타입 범위 밖, 설계만):

```ts
interface RemoteSyncAdapter extends PersistenceAdapter {
  // 델타 동기화: 마지막 동기화 이후 변경된 item/edge/node/question 단위
  push(changes: ChangeSet, baseRev: number): Promise<{ rev: number; conflicts: Conflict[] }>;
  pull(sinceRev: number): Promise<{ changes: ChangeSet; rev: number }>;
  // 충돌 정책 제안: item 단위 last-writer-wins(updatedAt 비교) + canvas.nodes 는 필드 단위 병합(x/y 는 updatedAt 최신)
}
```

- `version` 필드로 스키마 마이그레이션(현재 3). `loadState()` 에서 누락 필드를 기본값으로 보정하는 방식이므로 v3→v4 도 마이그레이션 함수 추가로 확장.

### 9.2 LLM 어댑터

```ts
interface LLMAdapter {
  name: string;
  parse(text: string, ctx: { today: string; now: Date; state: LifeOSState }): Promise<{ intents: Intent[] }>;
}
// 현재: createLLMAdapterStub() (호출 시 오류) · 기본 경로: parseKoreanInput() 규칙 엔진
// Intent[] 스키마(add / complete / reschedule / delete / query / searchNotes)는 nlp.js parseClause 반환과 동일
```

`applyParsedInput` 은 규칙 엔진과 같은 `Intent[]` 를 소비하므로, LLM 이 같은 스키마를 반환하면 **반영·확인 모달·Undo·원문 보존 로직을 그대로 재사용**한다.

---

## 10. 5차 — 메모(포스트잇) 소속·상대 좌표 · 완료 표시 정책 (2026-12-28)

### 10.1 `stickies[id]` 추가/정식 필드
| 필드 | 의미 |
|---|---|
| `attachedNodeId` | 소속 부모 노드 id (없으면 독립 메모). 프로젝트 소속 메모·개별 작업 소속 메모 모두 이 필드를 쓴다. 한 부모에 여러 메모 부착 가능. |
| `relX`, `relY` | 부모 노드 기준 상대 좌표(`x - node.x`, `y - node.y`). 부모를 옮기면 `x = node.x + relX`로 동반 이동하고, 메모만 옮기면 `relX/relY`를 다시 계산한다(소속은 유지). |
| `collapsed` | 접기 상태. 접힌 동안에도 `attachedNodeId/relX/relY`와 소속 점선을 유지. |
| `autoH` | 내용 높이 자동 맞춤(기본 `true`). 세로 리사이즈 시 `false`로 전환되고 `h`를 수동 높이로 저장. 핸들 더블클릭 시 다시 `true`. |
| `expandedW`, `expandedH`, `expandedAutoH` | 접기 직전 크기 보존(펼칠 때 복원). |
| `title` | 과거 메모 제목 데이터 — 삭제하지 않고 본문 첫 줄(`.sticky-legacy-title`)에 보존. |

- 소속 판별·해제: 부모 노드 삭제 시 메모는 삭제하지 않고 `attachedNodeId: null`로 독립 전환.
- 다른 부모 위 드롭 → 확인 후 `attachedNodeId` 변경 + 상대 좌표 재계산(항목·색·크기·접기 상태 보존).
- 소속 점선은 `attachedNodeId`와 메모 팔레트 색으로 파생(별도 저장 없음).

### 10.2 공통 소속 판별 로직 (`store.js`)
- `projectRootOfItem(state, itemId)` — `parent_child` 엣지만 따라 위로 올라가 프로젝트(category `project`) 루트를 찾는다(다단계·순환 안전). `related`/`sequence`는 소속 판별에 쓰지 않는다.
- `isProjectOwnedItem(state, itemId)` — 프로젝트 노드 자신이거나 `projectRootOfItem`이 있으면 `true`.
- `canvasAreaOfItem(state, itemId, today)` — 소속이 우선: 프로젝트 소속이면 날짜와 무관하게 `'projects'`, 아니면 `overdue/today/upcoming/undated`.
- `computeAreaGeometry`, `computeAutoLayout`, `reflowIndependentAreas`, `buildUnifiedLeftModel`, `buildBentoModel`, 프로젝트 진행률(`getProjectProgress`), 좌측 목록, 모바일 목록이 모두 같은 판별을 쓴다.

### 10.3 배치 상수 (`LAYOUT`)
- `areaGap: 120` (프로젝트 영역 최하단 + 120px 뒤 하단 독립 영역 시작), `emptyProjGap: 24` (프로젝트가 없을 때 헤더 바로 아래), `colGap: 40`, `rowGap: 14`, `headH: 28`, `headGap: 20`, `indepW: 332`.
- 하단 4영역은 고정 그리드(기한 초과 0건이면 숨김). 독립 작업의 임의 좌표 저장은 하지 않으며, 추가/삭제/확장/이동 뒤 `reflowIndependentAreas`(rAF, silent)가 자동 재배치한다.
- 같은 카테고리 순서는 `settings.leftOrder`에 저장(`reorderInArea`).

### 10.4 완료 표시 정책 (PC·모바일 공통)
- `settings.doneDisplay`: `'show' | 'dim'(기본) | 'hide'`. 완료 작업은 기본적으로 제자리 유지(체크·취소선·강조도 감소)하고, 사용자가 `'hide'`(완료 작업 숨기기)를 명시적으로 고른 경우에만 목록·오늘 보기·모바일·캔버스에서 숨긴다. `isDoneHiddenByFilter(state)` / `keepVisibleByDoneFilter(state, item)`가 단일 판정.
- 완료/해제는 PC·모바일 모두 같은 `store.toggleDone(id)`를 호출한다(같은 `status`, `completedAt`).
- `doneDisplay`는 `SYNCED_SETTING_KEYS`에 포함되어 동기화·새로고침 후에도 유지된다.

## 11. r12 — `canvas.workspace` (PC 캔버스 커스텀 워크스페이스)

```js
canvas.workspace = {
  widgets: {
    today:       { x, y, w(≥240, 기본 300), h, autoH, collapsed, locked, docked, dockSide: 'right'|'bottom'|null, dockOrder, dockSize },
    scheduled:   { ...동일 },
    unscheduled: { ...동일 }
  },
  dock: { right: { size(≥200, 기본 320), order: ['today', ...] }, bottom: { size(기본 260), order: [...] } },
  placed: false            // 사용자가 한 번이라도 이동·크기조절·도킹하면 true (그 전에는 프로젝트 하단+56 기본 배치)
}
```

- **단일 데이터 원본**: 위젯은 `items` + `canvasAreaOfItem` 분류(오늘/예정/미정)를 그대로 보여주는 뷰다. 별도 목록·복제 없음 → 홈(오늘 보기)·캔버스 위젯·모바일 완료 상태가 자동 일치. 프로젝트 소속 작업(`projects`)은 위젯에 나오지 않는다.
- **독립 작업 노드(`canvasCard`)**: 캔버스에 직접 만든 작업 노드(새 노드·좌측에서 드래그)만 `node.canvasCard = true`로 표시해 노드로 렌더한다. 프로젝트 편입/분리 시 `canvasCard` 제거.
- **저장·복원**: `store.setWidgetState(id, patch, {label})` · `setDockState(side, {size, order})` · `resetWorkspaceLayout()`. workspace 전체가 state 일부라 IndexedDB 자동 저장·JSON 백업·Undo/Redo·동기화 대상에 함께 포함된다.
- **레거시 정규화**: `normalizeWorkspace()` — 누락/손상 필드는 기본값(최소 너비 240·최소 높이 96·도크 최소 200), `canvas.workspace` 없는 기존 저장본은 기본 레이아웃으로 열리며 `items`·`edges`·`canvas.nodes`·진행률은 그대로 보존.
- **자동 정렬**: 도킹 위젯 제외, 잠긴 요소·자유 위젯의 현재 위치 존중(`arrangeFreeElements`, 16px 간격), 프로젝트 배치와의 상호 영향은 최대 4패스 수렴으로 결정적. `settings.canvasListOpen`(기본 false)은 캔버스 좌측 목록 패널 표시 상태.

## 12. r15 — `settings.homeWorkspace` (홈 화면 자유 배치 워크스페이스) · 캔버스 추가 위젯 · 보관함

```js
settings.homeWorkspace = {
  widgets: {
    today, scheduled, unscheduled, projects, calendar, timer, stopwatch   // 7개 고정 키
    // 각각 { x, y, w, h, autoH, collapsed, locked, docked, dockSide, dockOrder, dockSize, present: true }
  },
  dock: { right: { size(기본 320), order, tree: {axis, ratio, a, b} | null }, bottom: { size(기본 240), order, tree } },
  placed: false
}
```

- **캔버스와 독립 저장**: 캔버스는 기존 `canvas.workspace`(오늘·예정·미정 3종 + `present`가 정의된 확장 위젯 `calendar`·`timer`·`stopwatch`), 홈은 `settings.homeWorkspace`(7종)로 분리. 한쪽 배치 저장이 다른 쪽을 바꾸지 않는다.
- **위젯 기본값(`HOME_WIDGET_DEFAULT`)**: today 375×auto(min 300), scheduled 375×auto(min 300), unscheduled 375×auto(min 300), projects 750×auto(min 300), calendar 360×300(min 280), timer 280×190(min 220), stopwatch 280×190(min 220). 간격 16·스냅 10·도킹 존 72·오른쪽 도크 320·하단 도크 240.
- **호출**: `store.setHomeWidgetState(key, patch, opts)` · `setHomeWidgetPositions(map, {label, history})` · `setHomeDockState(side, {size, tree, order})` · `resetHomeLayout()` — 모두 `commit()` 기반 Undo/Redo 대상. `normalizeHomeWorkspace()`가 누락/손상 값을 기본값으로 보정하고 구버전 저장본에는 기본 7위젯을 자동 생성한다(`SYNCED_SETTING_KEYS`에 `homeWorkspace` 포함).
- **캔버스 확장 위젯**: `store.showWidgetOnCanvas(key)`/`hideWidgetFromCanvas(key)` → `canvas.workspace.widgets[key].present` true/false. R14의 `setWidgetState`/`setDockState`/`resetWorkspaceLayout`이 확장 키도 처리. 추가 위젯은 프로젝트 노드·연결선·진행률 계산에 포함되지 않는다.
- **공유 데이터**: 캘린더·타이머·스톱워치의 데이터는 `timewidgets.js` 단일 상태(localStorage `pplan:focus-timer`·`pplan:stopwatch`, `Date.now()` 기준 남은 시간/경과 계산)로 홈·캔버스·새로고침·백그라운드 탭에서 동일. 캘린더는 `buildUnifiedLeftModel`의 기한 초과·오늘·예정 작업(메모 제외)을 날짜별로 집계한다.
- **완료 연출·보관함**: `item.celebrated`(1회 영구 플래그) · `item.archivedAt` · `status: 'archived'` — `markProjectCelebrated(id)` · `archiveItem(id)` · `restoreArchivedItem(id)`(100% 완료 프로젝트는 `done`/`autoDone`으로 복원). 사용자가 선택하기 전에는 자동 보관·삭제하지 않는다.
- **메모와 미정의 구분**: `type: 'note'` 항목은 오늘·예정·미정·캘린더 목록에서 제외. ‘할 일로 전환’(`convertNoteToTask`) 시에만 `type: 'task'` 작업이 생성된다. 메모→포스트잇은 `canvas.createStickyAtCenter()` 결과에 제목·체크리스트 항목을 기록한다.
