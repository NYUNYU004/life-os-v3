# Life OS v3.0 — 경쟁 서비스 벤치마킹 리포트

- **조사일**: 2026-12-24 (모든 확인·스크린샷·스냅샷 시각 기준)
- **조사 방법**: 이 환경의 원격 Chrome 브라우저(`browser_navigate` / `browser_click` / `browser_type` / `browser_hover` / `browser_drag` / `browser_screenshot`, Windows Chrome · exit KR)와 공개 페이지 `web_fetch` 를 직접 사용. 로그인·설치·결제 없이 **공개 페이지와 게스트 데모에서 접근 가능한 범위만** 확인했다.
- **정직성 3단 구분** (모든 서비스에 동일 적용):

| 표기 | 의미 |
|---|---|
| **① 직접 확인** | 2026-12-24 에 공개 페이지·게스트 데모를 열어 화면·스냅샷·(클릭/입력 후) 변화를 직접 관찰했다. |
| **② 공식 문서 확인** | 공식 홈페이지 문구, 공식 도움말(help/support) 문서, 공식 `llms.txt`/FAQ/뉴스룸 등 **운영자가 쓴 문서**에서 확인했다(제품 화면을 직접 조작해 본 것은 아님). |
| **③ 미확인** | 위 두 방법으로 확인하지 못했다. 추측으로 채우지 않았고, 각 표에 `미확인`으로 남겼다. |

> **한계 고지**
> - Tree Todo List 데모의 **드래그 제스처**(작업 이동, 핸들에서 연결선 끌기)는 React Flow 포인터 핸들을 요구해 자동화 `browser_drag` 로는 재현되지 않았다(5·7항의 드래그 부분은 "직접 확인 시도 → 재현 실패"로 표기). 그 외 클릭·입력·새로고침은 실제로 재현했다.
> - 로그인 후 개인 워크스페이스, 모바일 앱, 유료 플랜 내부는 조사하지 않았다.
> - 가격·플랜은 조사일 공개 페이지 표기 기준이며 변경될 수 있다.
> - 스크린샷 원본은 `browser/` (48시간 후 정리되는 임시 폴더)에 있고, 이 문서에는 확인 시각·근거(스냅샷 요소 이름·관찰 결과)를 함께 기록했다.

---

## 1. 최우선 조사: Tree Todo List (`https://www.treetodolist.com/`)

### 1.1 확인 경로

| 단계 | URL / 행동 | 결과(관찰) |
|---|---|---|
| 1 | `https://www.treetodolist.com/` (web_fetch + browser_navigate) | 랜딩: "Map any project as a tree of to-do lists on an infinite canvas." 히어로 아래 **실제 데모 캔버스**가 바로 뜸. 쿠키 배너에서 "Reject non-essential" 클릭 |
| 2 | `https://www.treetodolist.com/llms.txt` (web_fetch) | 운영자 작성 기능 요약: Infinite Spatial Canvas, Hierarchical Task Node System, Visual Dependency Mapping, Dagre 기반 Algorithmic Auto-Layout, Automatic cascading completion metrics, JSON Import/Export, 동시편집/포크, 테마 |
| 3 | `https://www.treetodolist.com/demo` (browser_navigate) | "Interactive workflow canvas demo" — 데모 데이터(Phase 1 → Macro task 1·2·3 → Microtask 1~3) 로드 |
| 4 | 데모 조작 (2026-12-24 15:43~15:45 KST) | 아래 11항목 표에 상세 |
| 5 | 랜딩 FAQ (web_fetch) | "Every task in a branch is done → the task it came from checks itself off", 무료(현재 유료 플랜 없음), 커뮤니티 Discover/Fork, JSON 내보내기·가져오기, 네이티브 모바일 앱 없음(모바일 브라우저) |

`llms.txt` 는 SEO·AI 에이전트용으로 운영자가 제공한 문서라 마케팅 문구가 섞여 있음을 감안했다. 화면에서 직접 본 것과 문서만 있는 것을 구분해 아래에 적었다.

### 1.2 요청된 11개 항목 분석

| # | 항목 | 직접 관찰한 내용 (직접 확인 ①) | 공식 문서 (②) | 미확인 (③) | Life OS v3.0 적용 |
|---|---|---|---|---|---|
| 1 | **노드 생성/삭제** | 하단 툴바/단축키 `N` **"Add root node"** 클릭 → 캔버스에 `Untitled Node` 카드가 생기고 제목 텍스트박스에 바로 포커스. 제목을 입력하고 **Enter** 를 치면 곧바로 첫 작업 입력창(`Task` textarea)이 포커스됨. 노드 `⋯ Node options` 메뉴(확인): `Add task`, `Rename (Enter)`, `Collapse node (E)`, 구분선, `Copy (Ctrl+C)`, `Cut (Ctrl+X)`, `Duplicate (Ctrl+D)`, 구분선, `Copy all tasks`, `Paste tasks`(비활성), 구분선, **`Delete node`**. `S` = **"New sticky note"**(스티키 메모 노드). Delete/Backspace = 선택 삭제 (단축키 대화상자) | — | `Delete node` 클릭 후 확인 대화상자 유무는 메뉴 항목만 확인 | 노드 `＋ 새 노드 (N)`, 빈 캔버스 **우클릭/메뉴 없이** 툴바·단축키·연결 드롭으로 생성. 삭제는 **"캔버스에서 제거"와 "데이터 삭제"를 분리**해 실수로 데이터가 사라지지 않게 함(트리투두는 Delete node 하나) |
| 2 | **노드 내 하위 작업 생성** | 노드 하단 `+ Add task` 클릭 → 인라인 textarea 등장, 입력 후 **Enter 를 누를 때마다 다음 작업 입력창이 자동으로 이어짐**(연속 입력). 작업 행 `⋯ Task options` 메뉴(확인): `Rename`, `Mark complete`, **`Add subtask`**, `Copy`, `Cut`, `Duplicate`, `Delete`. 노드 하단에 **"Create and link child node"**(작업을 독립된 자식 노드로 분기, 이미 연결된 상태). 작업 옆 `+` 버튼: 마우스를 올리면 나타나며 같은 분기 동작 | 랜딩 5단계: "Hover a task to reveal the + on its right. Click it and the task becomes its own node, already linked." | 하위 작업의 깊이 제한(문서상 "infinite depth")을 실제로 몇 단계까지 눌러보지는 않음 | 노드에서 `＋ 하위 작업 추가`(Enter 연속), 하위 작업을 **별도 노드로 분기**하지 않고도 같은 itemId 를 노드로 올리면 자동으로 같은 항목을 참조. **하위 작업을 2단계 이상 중첩 가능**(표시는 2단계까지 들여쓰기) |
| 3 | **드래그앤드롭** | 자동화 `browser_drag` 로 (a) 작업 행 → 다른 노드, (b) 연결 핸들 → 다른 노드 모두 시도했으나 **화면 변화 없음**(React Flow 포인터 이벤트 기반이라 합성 드래그 미인식). 작업 행에 잡기 핸들이 hover 시 나타나는 것은 접근성 트리·스크린샷으로 확인 | 랜딩: "Grab a task by its handle and drop it into another node. Its sub-node comes along and stays linked." / "Drag and drop to rearrange" / `llms.txt`: Drag-and-drop mechanics | **실제 사람 손 드래그 동작은 미확인**(자동화로 재현 실패). 드래그 중 시각 피드백(고스트, 삽입선) 미확인 | **왼쪽 리스트 → 캔버스 드래그 드롭**을 실제 구현(HTML5 DnD). 캔버스 노드 자유 이동(포인터 이벤트). 작업 행을 노드 간 이동하는 기능은 미구현(노드는 itemId 참조이므로 같은 항목을 다른 노드 하위로 옮기는 것은 `상위·하위` 엣지로 표현) |
| 4 | **노드 연결·연결선 조작** | 연결 핸들(작업 행 왼쪽의 점)의 접근성 이름 `Connect this task to another node` 를 확인. 연결선은 **곡선(cubic)** 으로 렌더됨(스크린샷: Phase 1 → Macro task 1, Phase 1 → Macro task 2 두 갈래 곡선). 핸들 드래그로 새 연결 생성 시도 → 자동화 재현 실패. 연결선을 클릭해 선택/삭제/유형 변경하는 UI는 확인되지 않음 | `llms.txt`: "Connect individual task nodes with directional edges to clearly indicate blockers, prerequisites, and chronological workflow paths" / 랜딩 후기(법률): "hard dependencies… visual dependency lines" | **연결선 생성 드래그·연결선 편집·방향(화살표) 여부**는 미확인. 화면의 곡선 끝에 뚜렷한 화살촉은 보이지 않았음 | **3종 엣지** 도입: `관련 정보`(기본, 무방향)·`상위·하위`(진행률 반영)·`선행·후속`(의존, 화살표·점선). 노드 오른쪽 **포트 드래그 → 다른 노드에 연결**, **빈 공간에 드롭 → 새 노드 생성+연결**. 연결선 클릭 → 유형 전환/삭제 메뉴. **중복·자기연결·순환 차단** |
| 5 | **하위↔상위 완료 연동** | 새 노드 `벤치마크 테스트` 에 작업 `첫번째 하위 작업` 1개를 만들고 **완료 토글 1클릭** → 노드 헤더 아이콘이 `Not started` → **`Completed`** 로 바뀌고 카운트가 `0 of 1 tasks done` → `1 of 1 tasks done`(스냅샷 13→14 비교). 데모 초기 상태: `Macro task 2` 3/3 → Completed, `Phase 1` 1/3 → Not started(하위 노드 완료가 위로 반영되는 구조) | 랜딩: "Tick tasks as you finish them. When a branch is done, the task it came from checks itself." / FAQ 동일 / `llms.txt`: "Automatic cascading completion metrics… parent node progress visually reflects the true completion percentage" | 상위 노드에서 체크할 때 하위가 전부 완료되는지(위→아래 전파)는 미확인. 진행률 계산에 제외 상태가 있는지 미확인 | **말단(leaf) 작업 기준 진행률**(분모: leaf, 제외: 선택·보관·취소). 하위 모두 완료 → 상위 자동 완료(`autoDone`), 하나 풀리면 자동 해제. **상위 체크 → 하위 leaf 전체 완료**. 진행 바 + `2/4` 칩을 노드·리스트에 동시 표시 |
| 6 | **위치·데이터 저장** | 데모에서 노드 생성·제목·작업·완료를 한 뒤 **새로고침** → `벤치마크 테스트` 노드와 `1 of 1 tasks done`/Completed 상태가 그대로 유지됨(스냅샷 14→15, 2026-12-24 15:44 KST). 화면 상단에 "Like what you built? **Save changes**"(로그인 유도) 배너가 보였음 → 로그인 없는 데모도 어딘가에 저장됨 | FAQ: JSON 내보내기/가져오기, 휴지통 30일, 모든 워크플로 기본 비공개, `llms.txt`: JSON ID remapping on re-import | **저장 매체**(localStorage/server/IndexedDB)는 미확인(개발자도구로 스토리지 열람 안 함). 계정 워크스페이스 저장·동기화는 로그인 필요로 미확인. 계정 간 충돌 처리 미확인 | **IndexedDB 영구 저장**(`life-os-v3-db/kv/life-os-v3`): items·edges·노드 좌표·locked/manual·collapsed·groups·view(zoom/pan)·체크·메모·질문·원문. 새로고침 유지. 초기화·프리셋(50/100) 버튼. JSON 내보내기는 미구현(후속) |
| 7 | **그룹화·접기/펼치기** | **접기 직접 확인**: `Phase 1` 노드의 `Collapse` 클릭 → 작업 목록이 사라지고 제목·상태 아이콘만 남은 **한 줄 카드**로 축소(`Expand` 버튼 표시, 스냅샷 17·스크린샷). 단축키 `E` = "Expand / collapse selected node". **그룹화**: 데모 하단 툴바(`V P N S F H A T`)·노드 메뉴·작업 메뉴 어디에도 그룹/프레임 도구가 보이지 않음 | — | **그룹화 기능 존재 여부 미확인**(확인된 UI에 없음) | **그룹화 구현**: 노드 다중 선택(Shift/Ctrl+클릭) → `▣ 그룹`(Ctrl+G) → 점선 그룹 박스(제목·개수·접기·해제). **그룹 접기** 시 구성 노드 숨김. 노드/그룹 각각 접기 |
| 8 | **줌/팬** | 하단 오른쪽 `Zoom out` / **`Current zoom: 164%. Click to change`** / `Zoom in` 확인. 새로고침 직후 116% 로 표시(자동 맞춤으로 추정). 하단 왼쪽 줌 컨트롤과 별개로 우측 하단에도 `− 116% +`. 단축키 대화상자: `+`/`-` 확대·축소, `0` 100%, `1` Zoom to fit, `2` Zoom to selection, `P` Pan(hand) 모드, `Space` 홀드 팬, `G` 그리드 표시/숨김 | `llms.txt`: boundless 2D workspace panning/zooming | 팬 드래그 자동화 재현은 안 함(단축키 문서로 확인) | `Ctrl+휠` 커서 기준 줌(25–200%), `+`/`-`/`0`/`1`/`2`(선택으로 이동), 빈 곳 드래그·`Space`+드래그 팬, `Shift+휠` 수평 팬, `⤢` 화면 맞춤, **미니맵**(클릭 이동, M) |
| 9 | **다수 노드 시 정보 파악** | 노드 헤더에 상태 아이콘(시계=Not started / 체크=Completed), 진행 카운트 `1 of 3 tasks done`(리스트 우측 `/3`), 접기. 단축키 `H` = **"Hide / show completed tasks"**, `A` = **"Arrange workflow"**(클릭 후 노드가 열 기준으로 정리됨: Phase 1 왼쪽, Macro task 1·2 오른쪽 곡선 연결, 내 테스트 노드 아래 — 스크린샷 `browser/treetodo_demo_after_arrange-2026-12-24-154455.png`), `F` = **"Search nodes and tasks"**(입력창+결과 목록: 작업/노드, 소속 노드명, 매치 개수 표시). 미니맵은 확인된 UI에 없음 | `llms.txt`: Dagre 기반 auto-layout, 캔버스 테마(Dark/Light/Custom) | 100개 이상 노드에서의 실제 가독성은 계정 필요·데모 데이터 한계로 미확인 | 헤더 상태 아이콘+`2/4` 진행 칩+진행 바, 완료 노드 흐림, 중요 `★`, **미니맵**, 검색 결과 클릭 → 해당 노드로 이동·선택, 자동 정렬(수동/잠금 존중), 좌측 리스트와 동일 데이터라 **리스트에서도 진행률 파악** |
| 10 | **단축키/입력 편의성** | `?`/`/` **Keyboard shortcuts** 대화상자 전문 확인 — Tools: `V` 선택, `P` 팬, `Space` 임시 팬, `N` 새 노드, `S` 새 스티키 노트 / Edit: `Delete`·`Backspace` 삭제, `Ctrl+Z` Undo, `Ctrl+Shift+Z`·`Ctrl+Y` Redo, `Ctrl+C/X/V/D`, `Enter`·`F2` 이름 변경, `E` 접기·펼치기 / Selection: `Ctrl+A` 전체 선택, `Esc` 선택 해제, `Ctrl+Click` 선택 추가, 1px·Shift 10px 이동 / View: `+` `-` `0` `1` `2` `G` `H` `F` `T`(테마) `A`(정렬) `?`·`/`. 입력: 노드 제목 입력 후 Enter → 작업 입력창 자동 포커스, 작업 입력 후 Enter → 다음 작업 입력창(연속) | — | 단축키 대화상자 외 키 리매핑 설정은 미확인 | 툴바 버튼 + 단축키 병행: `N`, `Delete`/`Shift+Delete`, `L`, `C`/`E`, `Ctrl+G`, `0/1/2/+/-`, `M`, `Ctrl+K`, `Ctrl+Z`/`Ctrl+Y`, `?`, `Esc`. 하위 작업 입력 Enter 연속 추가, 제목 더블클릭 인라인 수정 |
| 11 | **작업 완료까지 클릭 수** | **이미 보이는 작업 완료 = 체크박스 1클릭**(`Toggle task completion`, 스냅샷 14에서 즉시 Completed·카운트 갱신). 새 노드에 작업 1개를 만들어 완료까지: `N`(또는 툴바 버튼) 1클릭 → 제목 타이핑 → Enter → 작업 타이핑 → Enter → 체크 1클릭 (노드 생성 클릭 1회 + 입력 중 Enter 2회 + 완료 클릭 1회) | — | — | 체크 1클릭 완료(리스트 행·노드 내 하위 행·캔버스 노드 헤더 모두). 새 노드 완료까지: `N` 1클릭 → 제목 → Enter(하위 입력) → 제목 → Enter → `＋ 하위 작업` 클릭 없이 Enter 로 연속 추가 → 체크 1클릭. **클릭 수를 늘리지 않고 단계 유지** |

### 1.3 Tree Todo List 종합 평가

- **강점**
  - "모든 노드가 할 일 목록"이라는 개념이 일관적이고, **작업을 자식 노드로 분기**하면 그 자체가 체크 가능한 노드가 된다.
  - **연속 Enter 입력**과 **1클릭 완료**, **접기**, **검색(F)**, **정렬(A)** 등 실사용에 필요한 동작이 키보드 중심으로 촘촘하다.
  - 완료 연동이 명확(하위 완료 → 상위 자동 완료 + 진행 카운트).
  - 실시간 협업·Discover/포크·공유 링크 등 팀/커뮤니티 기능이 제품의 큰 축.
- **약점 / 간극**
  - 노드·작업이 영문 중심 UI이고 **한국어 자연어 입력·날짜/마감 관리·장보기 같은 생활 영역**이 없다(날짜/기한 필드 자체가 확인되지 않음).
  - **삭제가 "Delete node" 하나**로, 캔버스에서 노드를 치우면 데이터까지 사라질 위험.
  - 노드 연결선에 **유형이 하나**뿐이고(의존/관계 구분 없음, 문서상 directional), 연결선 자체를 편집하는 UI는 확인되지 않음.
  - 그룹화(프레임)가 확인되지 않음.
  - 로그인 없이 오래 쓰기에는 "Save changes" 배너가 계속 뜬다.

### 1.4 Life OS v3.0 적용 / 비복제 원칙

**적용(개념·패턴만 차용)**
1. 노드 = 체크 가능한 작업 목록(하위 작업 인라인 + 진행 카운트) → v3 노드 카드.
2. Enter 연속 입력(노드 제목 → 하위 작업 → 다음 하위 작업) → v3 하위 작업 입력.
3. 하위 완료 → 상위 자동 완료 + 진행률 → v3 `autoDone` 캐스케이드 + leaf 기반 진행률.
4. 접기로 정보 밀도 제어, 검색으로 노드 찾기, 자동 정렬 → v3 그대로 구현(단, 수동/잠금 존중은 v3 고유 규칙).
5. 1클릭 완료, 키보드 우선.

**비복제(하지 않은 것)**
- 실시간 동시편집/커서 공유, Discover 공개 디렉터리·포크, 공유 링크·역할(Editor/Viewer), 이메일 초대 — v3 는 1인 사용자 로컬 우선.
- React Flow 라이브러리 자체와 데모의 브랜드·문구·아이콘·레이아웃(흰 배경, 상단 중앙 CTA 배너, 스티키 노트 구현 방식)을 복제하지 않음.
- 노드 삭제 = 데이터 삭제라는 단일 동작을 따르지 않고 **분리**.
- 스티키 노트(자유 메모)는 v3 에서 **메모 아이템(type=note)** 으로 대체(캔버스 노드로도 올릴 수 있고 `할 일로 전환` 가능).

---

## 2. 추가 5개 서비스

### 2.1 PerspecTask — `https://perspectask.com/`

| 확인 방법 | 결과 |
|---|---|
| `web_fetch https://perspectask.com/` (2026-12-24) | 공개 랜딩 전부 확인 (① 직접 확인: 공개 페이지의 텍스트·예시 UI) |

| 구분 | 내용 |
|---|---|
| ① 직접 확인 (홈페이지) | 헤드라인 "Put Your Tasks in Perspective!" · **E2E 암호화**(비밀번호가 키, 운영자도 못 봄) · **AI 에이전트 연동**(MCP, CLI, TypeScript SDK, REST API — Claude, Cursor, Kiro 등 MCP 클라이언트에서 `perspectask_create_task` 등 호출 예시) · **Graph View**(다수 task 를 그래프로: 완료 green, 진행 blue, 취소 red; "See the Forest and the Trees", "Bird's-eye view") · **Kanban**(Inbox / In Progress / Completed) · **Eisenhower matrix**(모든 미완료 작업을 점으로: priority=중요도, 남은 시간=긴급도, 점을 드래그해 둘 다 변경, 확대) · **Work Cycles** 타이머 데이터 시각화 · **Reflection Dashboard**(완료·스트릭·활동 그리드) · ⌘K 검색 · 무제한 하위 작업(유료) · "Progress counted through every level" · 24h clock · 가격: Free $0(2주 체험, perspective 당 5 tasks, task 당 5 subtasks), Pro $15/mo, 연 $9/mo |
| ② 공식 문서 확인 | (홈페이지가 곧 공식 설명) |
| ③ 미확인 | 실제 앱 그래프 조작(DnD·줌·연결선), E2E 구현 방식, MCP 서버 실제 동작 |

- **기능 원리**: "perspective(관점)" 단위로 목표를 묶고, 각 task 에 priority·deadline 을 부여해 **그래프(구조)/칸반(상태)/아이젠하워 매트릭스(우선순위)** 세 시각화로 같은 데이터를 보여준다. AI 에이전트가 API 로 task 를 대량 생성·수정하는 것을 1급 시민으로 둠.
- **장단점**: 장점 — 프라이버시(E2E), 시각화 3종, AI 에이전트 개방성, 진행률 다단계 집계. 단점 — 개인 개발자 부트스트랩 제품이라 생태계·검증 정보가 적고, 무료 플랜 제한이 큼(5 tasks/perspective), 한국어 미지원.
- **Life OS v3 적용 / 비복제**: **적용** — "같은 데이터(단일 itemId)를 여러 시각화로 본다"는 원칙(리스트+캔버스), 취소/완료/진행 상태 색 구분, 진행률의 다단계 집계 개념(단 v3 는 leaf 기준으로 단순화), ⌘K 통합 검색. **비복제** — AI 에이전트 MCP 서버·E2E 암호화·아이젠하워 매트릭스·타이머·워크사이클 차트는 v3 범위 밖(로컬 IndexedDB 프로토타입).

### 2.2 Ayoa — `https://www.ayoa.com/`

| 확인 방법 | 결과 |
|---|---|
| `web_fetch https://www.ayoa.com/` | 랜딩: organic mind map®, Auto Focus, Idea Bank, Ideas into Tasks, Whiteboards, Outline/Document View, Workflow(Kanban), Gantt, 신경다양성(ADHD/난독증) 접근성, 무료 최대 10개 마인드맵 |
| 웹 검색(공식 도메인 제한) → `ayoa.com/features/`, `help.ayoa.com` 문서 2건(2026-09-01 갱신) | ② 공식 문서 확인: Freehand/Auto-layout/Sketch/Organic mind map, Idea Bank 동작(좌상단에서 열고 Enter 로 목록 추가 → 드래그해 브랜치로), 브랜치→Task 전환(우클릭 Add→Task 또는 Task 사이드바), 인라인 표시, 태스크 보드 전환, Present mode(Ultimate 전용) |

| 구분 | 내용 |
|---|---|
| ① 직접 확인 | 랜딩 페이지만(앱 UI·데모 미접근) |
| ② 공식 문서 확인 | 위 기능 목록(마인드맵 유형, Idea Bank, Ideas into Tasks, Auto Focus, 문서/보드/Gantt 뷰, Present mode) |
| ③ 미확인 | 실제 앱 조작감, 단축키, 성능(대형 맵), 정확한 가격 |

- **기능 원리**: 방사형 마인드맵을 중심에 두고, 떠오른 생각은 **Idea Bank** 에 먼저 쌓아두었다가 나중에 브랜치로 드래그한다. 브랜치를 **Task 로 전환**하면 같은 프로젝트의 태스크 보드·Gantt·문서 뷰에서 관리되고, 마인드맵에서도 작은 체크로 인라인 표시할 수 있다. **Auto Focus** 는 맵이 커져도 핵심만 보이게 불필요한 정보를 숨긴다.
- **장단점**: 장점 — 사고(마인드맵)와 실행(태스크·Gantt)을 한 공간에서 연결, 접근성(폰트·색·툴바 커스터마이즈), 아이디어 캡처→구조화 흐름이 매끄러움. 단점 — 기능이 많아 초기 학습 부담, Present 등 고급 기능은 Ultimate 플랜, 한국어 지원·한국식 날짜/자연어 입력 없음.
- **Life OS v3 적용 / 비복제**: **적용** — "생각 → 할 일" 승격 흐름을 **메모 아이템 → `↗ 할 일로 전환`** 버튼(같은 itemId, 타입만 변경)으로 단순화해 도입. 접기/펼치기로 정보 밀도 조절(Auto Focus 의 취지를 노드·그룹 접기로 구현). **비복제** — 방사형 유기적 마인드맵, 프리핸드 드로잉, Idea Bank 전용 패널, 프레젠테이션 모드, Gantt·화이트보드는 v3 에 넣지 않음.

### 2.3 Tiimo — `https://www.tiimoapp.com/`

| 확인 방법 | 결과 |
|---|---|
| `web_fetch https://www.tiimoapp.com/` | 랜딩: visual timeline, focus timer, 위젯, AI Co-planner, mood check-in, 크로스 디바이스 동기화, iPhone App of the Year 2025, 무료 + Pro 7일 체험 |
| 웹 검색(공식 도메인) → `tiimoapp.com/product`, `/product/ai-planning`, `/product/visual-planning` | ② 공식 문서: 브레인덤프(텍스트/음성) → AI 가 단계 분해·**시간 예상**·일정 재배치, **하위 단계별 시각 타이머**(카운트다운), 루틴, 위젯·Live Activity·Dynamic Island, mood tracking·Review Today, 3,000+ 색/아이콘, 웹 주간 뷰+모바일 동기화, 할 일 탭에서 드래그해 오늘로 |

| 구분 | 내용 |
|---|---|
| ① 직접 확인 | 랜딩 페이지만(앱 내부 미접근) |
| ② 공식 문서 확인 | 위 기능(제품 페이지·AI 페이지·비주얼 플래닝 페이지) |
| ③ 미확인 | 실제 스케줄링 품질, 정확한 Pro 가격, 타이머 동작 세부 |

- **기능 원리**: 하루를 **시각적 타임라인**으로 보여주고 각 단계에 **시간 추정 + 카운트다운 타이머**를 붙인다. 실행 기능(집행 기능)이 약한 사용자를 위해 "다음 한 단계"만 보이게 하고, AI 가 두서없는 입력을 단계·시간으로 구조화한다. 기기 간 동기화(폰·태블릿·워치·웹).
- **장단점**: 장점 — 시작 장벽을 낮추는 시각화·타이머·위젯, 신경다양성 사용자 중심 설계, 루틴·감정 기록. 단점 — 프로젝트/의존관계·지식 구조화에는 부적합, AI 기능은 Pro, 무수한 색/아이콘은 취향에 따라 산만함.
- **Life OS v3 적용 / 비복제**: **적용** — 모바일 뷰에서 "오늘 일정·할 일"과 "다가오는 마감"을 **시간 순서로 얇게** 보여주고, AI 질문 카드를 **한 번에 1개·큰 선택지 버튼**으로 제시(행동 장벽 최소화). 프로젝트 진행률을 모바일 카드에서 바로 보여줌. **비복제** — 타임라인 시각 스케줄러, 카운트다운 타이머, 위젯/Live Activity, mood tracking, AI 시간 추정은 v3 범위 밖(LLM 어댑터 자리만 남김).

### 2.4 todo mate — `https://todomate.net/`

| 확인 방법 | 결과 |
|---|---|
| `web_fetch https://todomate.net/` | **실패**(`crawl_empty_content`, HTTP 500) — 서버가 봇/비브라우저 요청을 거부하는 것으로 보임 |
| `browser_navigate https://todomate.net/` + 스크린샷 + 클릭(좌표) | ① 직접 확인: 로그인 화면("Google 계정으로 시작 / Apple 계정으로 시작 / 이메일로 시작", **"게스트로 시작"**, "데스크톱 버전으로 더 편리하게 이용해 보세요 — 다운로드") → **게스트로 시작** 클릭 → Flutter 웹 앱 로드 |
| 게스트 홈 화면 (2026-12-24 15:46 KST 스크린샷 `browser/todomate_guest_home-2026-12-24-154625.png`) | **월 캘린더**(2026년 12월, 오늘 24일 검정 원 강조, 일·토 색 구분), 우측 **카테고리 1/2/3** 패널(자물쇠 아이콘 + `+` 추가), 상단 **`me` ↔ 친구(👥) 토글**, 좌측 아이콘 레일(홈 / 탐색(나침반) / 🔔 알림(빨간 점) / 회색 원 / 프로필), 상단 🔍 검색 · ☰ 메뉴, "**리스트 메뉴**", 첫 사용 툴팁 "처음이라면 여기부터! 카테고리, 루틴 등을 여기서 관리할 수 있어요. 오늘도 활기차게 계획해 봐요!" |

| 구분 | 내용 |
|---|---|
| ① 직접 확인 | 로그인 화면, 게스트 홈(캘린더·카테고리·me/친구 토글·탐색/알림 레일·검색·리스트 메뉴·툴팁 문구) |
| ② 공식 문서 확인 | — (공식 기능 문서 페이지를 찾지 못함) |
| ③ 미확인 | 할 일 추가·완료·루틴·친구 피드·알림의 실제 동작(Flutter 캔버스가 접근성 트리를 노출하지 않고, ☰ 클릭이 자동화 좌표 클릭으로 반영되지 않음), 모바일 앱 UI, 서버/web_fetch 500 원인 |

- **기능 원리**: **달력 중심**의 개인 할 일 앱. 날짜 칸마다 할 일을 붙이고 카테고리(색)로 분류하며, "me" 화면과 친구 화면을 전환해 친구의 달성 현황을 함께 본다. 루틴·탐색(공개 피드)·알림이 부가 기능. 감성적 미니멀 UI(큰 여백, 파스텔 카테고리).
- **장단점**: 장점 — 한국 사용자에게 익숙한 달력+할 일, 가볍고 귀여운 디자인, 친구와 동기부여. 단점 — 프로젝트/하위 작업/의존관계/캔버스 같은 구조화 기능이 없음, 웹은 Flutter 캔버스 렌더라 접근성·자동화가 어렵고 `web_fetch` 가 막힘, 공식 기능 문서 부족.
- **Life OS v3 적용 / 비복제**: **적용** — 명확한 **오늘 강조**와 카테고리 색 구분 감각(장보기 섹션 분리), "오늘/일정/마감"을 먼저 보여주는 정보 우선순위, 모바일 홈의 간결한 카드. **비복제** — 월 캘린더 그리드 뷰, 친구/탐색/소셜 기능, 루틴 기능, 파스텔 감성 UI(브리프가 요구한 차콜+보라 다크모드 유지). Flutter 접근성 문제는 참고만 하고 따라가지 않음.

### 2.5 TimeTree — `https://timetreeapp.com/`

| 확인 방법 | 결과 |
|---|---|
| `web_fetch https://timetreeapp.com/` | 랜딩: "All your plans, Together in one calendar" · 그룹 기반 공유 캘린더 · 필터로 캘린더 전환 · Premium $4.49/mo($44.99/yr): 파일 첨부·세로 보기·중요 이벤트 고정·광고 제거·전담 지원 |
| 웹 검색(공식 도메인: support.timetreeapp.com, timetreeapp.com) | ② 공식 문서: `How to use shared calendar (app)`(2026-12-10 갱신 — 캘린더 헤더의 검색·초대·커버·색·공휴일·이벤트·스티커·앨범·Activity·Memo·이벤트 생성), `I want to register and view memos`(2026-06-24 — 메모를 메모/장보기/갈 곳/ToDo 로, 길게 눌러 순서 변경, **날짜를 지정하면 메모→일정으로 이동**), `TimeTree is getting a refresh`(2026-01-13 뉴스룸 — 하단 4탭: Home Calendar / Calendar List / Activity / More, 이모지 반응, 외부·공개 캘린더), 지원 센터 목록(이벤트 스캔: 이미지로 일정 생성, 외부 캘린더 연동, 위젯 등) |

| 구분 | 내용 |
|---|---|
| ① 직접 확인 | 랜딩 페이지만 |
| ② 공식 문서 확인 | 위 도움말·뉴스룸 문서(탭 구조, 공유 캘린더, Activity, Memo→일정 전환, 이벤트 스캔, Premium) |
| ③ 미확인 | 앱 화면 직접 조작, 알림·위젯 동작 세부, 한국어 문서 문구 |

- **기능 원리**: **그룹 공유 캘린더**가 중심. 가족·모임·학교 등 그룹마다 캘린더를 만들어 일정을 공유하고, 변경 사항은 **Activity** 피드로 흐르며 이모지로 반응한다. 캘린더마다 **Memo**(간단 메모/장보기/ToDo)가 붙고, 날짜·시간을 정하면 일정으로 승격된다. 사진 앨범·이미지에서 일정 추출(Event Scan) 같은 부가 기능.
- **장단점**: 장점 — 공유·소통 중심으로 단순하고 빠름, 메모→일정 승격이 자연스러움, 캘린더별 메모·앨범으로 맥락 보존. 단점 — 작업 구조(하위 작업·의존관계·진행률)는 다루지 않음, 개인 프로젝트 관리에는 얕음, 고급 기능(첨부·세로 보기·고정)이 Premium.
- **Life OS v3 적용 / 비복제**: **적용** — "**메모가 날짜를 얻으면 일정/할 일이 된다**"는 아이디어를 `메모 → 할 일 전환` 과 NLP 날짜 파싱으로 반영. 변경 피드 대신 **토스트+Undo** 로 즉시 되돌리기. **비복제** — 그룹 공유 캘린더·초대·Activity·앨범·스티커·이미지 일정 스캔·외부 캘린더 연동은 v3 범위 밖.

---

## 3. 공통 인사이트 → Life OS v3.0 차별점

| 관찰 | Life OS v3.0 결정 |
|---|---|
| 구조화 도구(Tree Todo·PerspecTask·Ayoa)는 강력하지만 **영문·팀·계정 중심**이고, 생활 도구(Tiimo·todomate·TimeTree)는 **가볍지만 구조가 없다** | 한국어 1인 사용자를 위해 **리스트(생활) + 캔버스(구조)** 를 한 화면에 나란히: 좌측 22% 얇은 리스트, 우측 78% 무한 캔버스 |
| 트리투두는 노드 삭제가 곧 데이터 삭제 | **캔버스에서 제거 ≠ 데이터 삭제** 를 UI·문서·확인 모달로 분리 |
| 연결선이 1종류뿐이거나(트리투두) 아예 없음(생활 앱) | **관련 정보 / 상위·하위 / 선행·후속** 3종, **상위·하위만 진행률 반영**, 순환·중복 차단 |
| 트리투두의 진행률은 완료 수 기반이나 제외 상태 개념이 없음 | **말단(leaf) 작업 기준** 진행률 + 선택/보관/취소 제외 규칙, 상위 자동 완료 캐스케이드 |
| 대부분 자연어·한국식 날짜 입력이 없음 | **규칙 기반 한국어 NLP 시뮬레이션**(오늘/내일/낼/모레/담주/월말, 실행 예정일·마감일·알림 시점 분리, 완료·일정 변경·조회·메모 검색, 중복·삭제 확인 모달) |
| AI 질문이 홈 화면을 점령하거나(Tiimo AI) 아예 없음 | **상단 알림 벨 + 1개 질문 팝업 + 질문함**, 보류 6옵션·알림 3종, **할 일 기한과 독립** |
| 모바일은 캔버스를 축소해 보여줌(트리투두 미확인, 대부분 불가) | **390px 전용 뷰**(캔버스 미제공), 프로젝트의 실제 하위 작업을 카드에서 바로 노출 |
| 팀 협업·소셜·클라우드가 기본값 | **로컬 우선(IndexedDB)**, 계정·동시편집·유료 API 없음, 향후 어댑터로 교체 가능한 경계만 설계 |
