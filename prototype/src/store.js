/*
 * PPLAN (피플랜) — prototype store (single source of truth)
 * (Life OS v3.0 프로토타입의 단일 itemId 모델·저장 키를 그대로 계승)
 * ---------------------------------------------------------------------------
 * 순수 데이터 계층. DOM / IndexedDB 에 직접 의존하지 않는다.
 *  - 영구 저장은 adapter(load/save/clear)로 주입 (브라우저: IndexedDB, 테스트: 메모리)
 *  - 단일 itemId 모델: 리스트·캔버스 노드·하위 작업·질문이 모두 같은 item 을 참조
 *  - 3종 엣지: related(관련 정보) / parent_child(상위·하위) / sequence(선행·후속)
 *  - 진행률은 parent_child 로 이어진 "말단(leaf) 작업"만으로 계산
 *  - Undo/Redo: 스냅샷 스택(최대 60단계)
 */

import { generateLocalQuestionCandidates } from './question-generator.js';

export { generateLocalQuestionCandidates };
export const VERSION = 3;
export const STORAGE_KEY = 'life-os-v3';
export const DB_NAME = 'life-os-v3-db';

export const EDGE_TYPES = {
  related: '관련 정보',
  parent_child: '상위·하위',
  sequence: '선행·후속',
};

export const STATUS_LABEL = {
  todo: '시작 전',
  progress: '진행 중',
  hold: '보류',
  done: '완료',
  optional: '선택',
  archived: '보관',
  cancelled: '취소',
};

export const CATEGORY_LABEL = {
  shopping: '장보기',
  work: '업무',
  life: '생활',
  health: '건강',
  admin: '행정',
  study: '공부',
  event: '일정',
  idea: '아이디어',
  project: '프로젝트',
};

export const EXCLUDED_STATUSES = ['optional', 'archived', 'cancelled'];

export const CATEGORY_KEYS = Object.keys(CATEGORY_LABEL);
export const STATUS_KEYS = Object.keys(STATUS_LABEL);

/* ------------------------------------------------------------------ */
/* 유틸                                                                */
/* ------------------------------------------------------------------ */

let _seq = 0;
export function uid(prefix = 'id') {
  _seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}${_seq.toString(36)}`;
}

export function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

/** 로컬 날짜 기준 YYYY-MM-DD */
export function toDateStr(d) {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

/** 'YYYY-MM-DD' → 로컬 자정 Date */
export function parseDateStr(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

export function addDaysStr(dateStr, days) {
  const d = parseDateStr(dateStr) || new Date();
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

export function diffDays(fromStr, toStr) {
  const a = parseDateStr(fromStr);
  const b = parseDateStr(toStr);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** 그 주의 월요일 (한국식 주: 월~일) */
export function mondayOf(dateStr) {
  const d = parseDateStr(dateStr) || new Date();
  const dow = d.getDay(); // 0=일
  const diff = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + diff);
  return toDateStr(d);
}

export function weekRange(dateStr) {
  const mon = mondayOf(dateStr);
  return { start: mon, end: addDaysStr(mon, 6) };
}

export function monthEnd(dateStr) {
  const d = parseDateStr(dateStr) || new Date();
  const e = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return toDateStr(e);
}

export function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function isExcludedStatus(status) {
  return EXCLUDED_STATUSES.indexOf(status) !== -1;
}

/* ------------------------------------------------------------------ */
/* 기본 상태 생성                                                      */
/* ------------------------------------------------------------------ */

export function createEmptyState() {
  return {
    version: VERSION,
    items: {},
    edges: [],
    canvas: {
      nodes: {},
      groups: [],
      view: { zoom: 1, panX: 24, panY: 16 },
      connectType: 'related',
      showMinimap: false, // P2 미니멀: 미니맵은 기본 숨김(툴바 토글/M 키)
      showDone: true,
    },
    questions: [],
    rawCaptures: [], // 자연어 원문 보존
    settings: {
      leftWidthPct: 19,
      pcListMode: 'time',
      pcShowDone: true,
      leftCollapsed: false,
      mobilePreview: false,
      activeFilter: null, // {kind:'week'|'today'|'search'|'notes', label, ...}
      leftOrder: [], // 좌측 목록에서 드래그로 정한 수동 순서(항목 id 배열) — 없으면 기본 정렬
      notifyMode: 'inapp', // 알림 수신 방식: inapp | push (이메일은 초기 버전 제외)
    },
    meta: { createdAt: new Date().toISOString(), updatedAt: null, seed: null }, // updatedAt: 마지막 로컬 편집 시각(동기화 LWW 기준)
  };
}

function blankItem(partial, clock) {
  const nowIso = (clock ? clock() : new Date()).toISOString();
  return {
    id: partial.id || uid('itm'),
    type: partial.type || 'task', // task | note | event
    title: partial.title || '제목 없음',
    memo: partial.memo || '',
    status: partial.status || 'todo', // todo | done | optional | archived | cancelled
    important: partial.priority === 'high' || !!partial.important,
    priority: ['low','normal','high'].includes(partial.priority) ? partial.priority : partial.important ? 'high' : 'normal',
    category: partial.category || 'life',
    scheduledAt: partial.scheduledAt || null, // 실행 예정일 YYYY-MM-DD
    dueAt: partial.dueAt || null, // 마감일 YYYY-MM-DD
    remindAt: partial.remindAt || null, // 알림 시점 ISO datetime (독립)
    createdAt: partial.createdAt || nowIso,
    updatedAt: partial.updatedAt || nowIso,
    completedAt: partial.completedAt || null,
    source: partial.source || 'manual', // manual | nlp | demo | subtask | note
    rawText: partial.rawText || null,
    autoDone: !!partial.autoDone,
  };
}

function addRawItem(state, partial, clock) {
  const it = blankItem(partial, clock);
  state.items[it.id] = it;
  return it;
}

function rawEdge(state, from, to, type) {
  const e = { id: uid('edg'), from, to, type, createdAt: new Date().toISOString() };
  state.edges.push(e);
  return e;
}

function addQuestion(state, q) {
  const item = Object.assign(
    {
      id: uid('q'),
      text: '',
      hint: '',
      choices: [],
      linkedItemId: null,
      createdAt: new Date().toISOString(),
      remindAt: null,
      remindMode: 'inapp', // inapp | push | email
      status: 'open', // open | snoozed | archived | dismissed | answered
      snoozeUntil: null,
      answer: null,
      answeredAt: null,
      dismissedPermanently: false,
      source: null, // local-ai = 기기 안에서 생성한 질문
      dedupeKey: null,
      reason: null,
      priority: null,
      choiceActions: {},
    },
    q
  );
  state.questions.push(item);
  return item;
}

/* ------------------------------------------------------------------ */
/* 진행률 (leaf 기반)                                                  */
/* ------------------------------------------------------------------ */

export function getChildrenIds(state, itemId) {
  const out = [];
  for (const e of state.edges) {
    if (e.type === 'parent_child' && e.from === itemId && state.items[e.to]) out.push(e.to);
  }
  return out;
}

export function getParentIds(state, itemId) {
  const out = [];
  for (const e of state.edges) {
    if (e.type === 'parent_child' && e.to === itemId && state.items[e.from]) out.push(e.from);
  }
  return out;
}

/**
 * itemId 아래의 "말단 작업(leaf)" itemId 집합.
 *  - parent_child 자식이 없으면 자기 자신이 leaf
 *  - 자식이 모두 제외 상태(선택/보관/취소)면 빈 배열
 *  - cycle 방어: visited
 */
export function collectLeafIds(state, itemId, visited) {
  const seen = visited || new Set();
  if (seen.has(itemId)) return [];
  seen.add(itemId);
  const item = state.items[itemId];
  if (!item) return [];
  const rawChildren = getChildrenIds(state, itemId).filter((cid) => !!state.items[cid]);
  if (rawChildren.length === 0) return [itemId];
  // 자식이 모두 제외 상태(선택/보관/취소)면 이 항목은 집계에서 빠진다(빈 배열)
  const children = rawChildren.filter((cid) => !isExcludedStatus(state.items[cid].status));
  if (children.length === 0) return [];
  const leaves = [];
  for (const c of children) {
    for (const l of collectLeafIds(state, c, seen)) {
      if (leaves.indexOf(l) === -1) leaves.push(l);
    }
  }
  return leaves;
}

/**
 * 진행률: 말단 작업 기준. 중간 단계(parent)의 status 는 분모/분자에 직접 들어가지 않는다.
 * 반환: { done, total, pct, excluded, allExcluded, hasChildren, leafIds }
 */
export function getProgress(state, itemId) {
  const item = state.items[itemId];
  if (!item) return null;
  const children = getChildrenIds(state, itemId);
  if (children.length === 0) {
    if (isExcludedStatus(item.status)) {
      return { done: 0, total: 0, pct: null, excluded: true, allExcluded: true, hasChildren: false, leafIds: [] };
    }
    const done = item.status === 'done' ? 1 : 0;
    return { done, total: 1, pct: done * 100, excluded: false, allExcluded: false, hasChildren: false, leafIds: [itemId] };
  }
  const leafIds = collectLeafIds(state, itemId);
  const total = leafIds.length;
  const done = leafIds.filter((id) => state.items[id] && state.items[id].status === 'done').length;
  return {
    done,
    total,
    pct: total === 0 ? null : Math.round((done / total) * 100),
    excluded: false,
    allExcluded: total === 0,
    hasChildren: true,
    leafIds,
  };
}

/**
 * 단일 날짜 기준 — 마감일(dueAt)이 우선이고, 기존 데이터에 실행 예정일(scheduledAt)만 있으면
 * 그 날짜를 마감일처럼 안전하게 폴백한다(데이터는 지우지 않음).
 */
export function effectiveDueAt(item) {
  if (!item) return null;
  return item.dueAt || item.scheduledAt || null;
}

/** 좌측 목록 수동 순서(leftOrder)를 먼저 적용하고, 없으면 기존 정렬 순서를 유지한다. */
export function sortByLeftOrder(items, order) {
  const list = Array.isArray(items) ? items : [];
  const idx = new Map();
  if (Array.isArray(order)) order.forEach((id, i) => { if (!idx.has(id)) idx.set(id, i); });
  return list
    .map((it, i) => ({ it, i, o: idx.has(it.id) ? idx.get(it.id) : Infinity }))
    .sort((a, b) => (a.o !== b.o ? a.o - b.o : a.i - b.i))
    .map((x) => x.it);
}

/**
 * 이번 주/오늘 같은 날짜 범위에 걸리는 작업(마감일 기준) — 목록 필터용
 */
export function filterItemsByRange(state, range) {
  const start = range.start;
  const end = range.end;
  return Object.values(state.items)
    .filter((i) => {
      if (i.type === 'note' || i.status === 'cancelled' || i.status === 'archived') return false;
      const d = effectiveDueAt(i);
      return !!d && d >= start && d <= end;
    })
    .sort((a, b) => String(effectiveDueAt(a)).localeCompare(String(effectiveDueAt(b))));
}

/* ------------------------------------------------------------------ */
/* P0 요약 대시보드 카운트 (PC 스트립 · 모바일 첫 화면)                 */
/* ------------------------------------------------------------------ */

const SUMMARY_DUE_SOON_DAYS = 3;

export const SUMMARY_LABEL = {
  today: '오늘',
  overdue: '지난 마감',
  dueSoon: '마감 임박',
  projects: '진행 프로젝트',
  pending: '미완료/보류',
  holdQuestions: '보류·질문',
};

/**
 * 요약 스트립 카운트 — 모두 단일 itemId 상태에서 파생(별도 저장 없음).
 *  - today: 오늘(예정일 또는 마감일 = 오늘)인 미완료 task·event (보관/취소 제외)
 *  - overdue: 마감일이 오늘보다 이전으로 지난 예정(todo) task  (P1: 별도 칩)
 *  - dueSoon: 마감일이 오늘부터 3일 이내로 남은 예정(todo) task (지난 마감은 overdue 로 분리)
 *  - projects: 하위 작업이 있는 진행 중 프로젝트(task)
 *  - pending: 프로젝트(상위 항목)를 제외한, 상태가 예정(todo) 또는 선택(optional)인 말단 task
 *  - questions: 대기(open) 또는 보류(snoozed) 질문 수
 *  - holdQuestions: 선택(optional) task + questions  (모바일 '보류·질문' 칩)
 */
export function getSummaryCounts(state, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const items = Object.values(state.items);
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';
  const tasks = items.filter((i) => i.type === 'task');
  const hasChildren = (i) => getChildrenIds(state, i.id).length > 0;

  const todayCount = items.filter(
    (i) =>
      (i.type === 'task' || i.type === 'event') &&
      active(i) &&
      i.status !== 'done' &&
      effectiveDueAt(i) === today
  ).length;
  const overdue = tasks.filter(
    (i) => active(i) && i.status === 'todo' && effectiveDueAt(i) && diffDays(today, effectiveDueAt(i)) !== null && diffDays(today, effectiveDueAt(i)) < 0
  ).length;
  const dueSoon = tasks.filter((i) => {
    if (!(active(i) && i.status === 'todo' && effectiveDueAt(i))) return false;
    const dd = diffDays(today, effectiveDueAt(i));
    return dd !== null && dd >= 0 && dd <= SUMMARY_DUE_SOON_DAYS;
  }).length;
  const projects = tasks.filter((i) => active(i) && (hasChildren(i) || i.category === 'project')).length;
  const leafActive = tasks.filter((i) => !hasChildren(i) && i.category !== 'project' && (i.status === 'todo' || i.status === 'optional'));
  const pending = leafActive.length;
  const optionalTasks = leafActive.filter((i) => i.status === 'optional').length;
  const questions = (state.questions || []).filter((q) => q.status === 'open' || q.status === 'snoozed').length;

  return { today: todayCount, overdue, dueSoon, projects, pending, questions, holdQuestions: optionalTasks + questions };
}

/** 요약 칩 클릭 시 목록에 적용할 필터 결과 (getSummaryCounts 와 같은 규칙) */
export function filterItemsBySummary(state, kind, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const items = Object.values(state.items);
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';
  const hasChildren = (i) => getChildrenIds(state, i.id).length > 0;
  let rows = [];
  if (kind === 'today') {
    rows = items.filter(
      (i) =>
        (i.type === 'task' || i.type === 'event') &&
        active(i) &&
        i.status !== 'done' &&
        effectiveDueAt(i) === today
    );
  } else if (kind === 'overdue') {
    rows = items.filter(
      (i) => i.type === 'task' && active(i) && i.status === 'todo' && effectiveDueAt(i) && diffDays(today, effectiveDueAt(i)) !== null && diffDays(today, effectiveDueAt(i)) < 0
    );
  } else if (kind === 'dueSoon') {
    rows = items.filter((i) => {
      if (!(i.type === 'task' && active(i) && i.status === 'todo' && effectiveDueAt(i))) return false;
      const dd = diffDays(today, effectiveDueAt(i));
      return dd !== null && dd >= 0 && dd <= SUMMARY_DUE_SOON_DAYS;
    });
  } else if (kind === 'projects') {
    rows = items.filter((i) => i.type === 'task' && active(i) && (hasChildren(i) || i.category === 'project'));
  } else if (kind === 'pending') {
    rows = items.filter((i) => i.type === 'task' && !hasChildren(i) && i.category !== 'project' && (i.status === 'todo' || i.status === 'optional'));
  } else {
    return [];
  }
  return rows.sort((a, b) => {
    const da = effectiveDueAt(a) || '9999-99-99';
    const db = effectiveDueAt(b) || '9999-99-99';
    if (da !== db) return String(da).localeCompare(String(db));
    return (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.title).localeCompare(String(b.title));
  });
}

/**
 * PC 좌측 '시간순' 목록 모델 — 단일 마감일(effectiveDueAt) 기준으로 분류한다.
 * P5(2A): 완료(done) 항목도 목록에서 사라지지 않고 원래 섹션 제자리에 남는다(상태는 정렬에 쓰지 않음).
 *  - overdue: 마감일 < 오늘 / today: 마감일 = 오늘 / upcoming: 마감일 > 오늘 / undated: 날짜 없음
 *  - projects: 진행 중 프로젝트(완료되지 않은 것)
 */
export function pcExecutionModel(state, today) {
  const items = Object.values(state.items).filter(i => !['archived','cancelled'].includes(i.status));
  const leaf = items.filter(i => i.type !== 'note' && i.category !== 'project' && !getChildrenIds(state,i.id).length);
  const overdue = leaf.filter(i => { const d = effectiveDueAt(i); return !!d && d < today; });
  const todays = leaf.filter(i => effectiveDueAt(i) === today);
  const overdueSet = new Set(overdue.map(i=>i.id)), todaySet = new Set(todays.map(i=>i.id));
  const projects = items.filter(i => i.type !== 'note' && i.status !== 'done' && (getChildrenIds(state,i.id).length || i.category === 'project') && !getParentIds(state,i.id).length);
  const upcoming = leaf.filter(i => { const d = effectiveDueAt(i); return !!d && d > today && !overdueSet.has(i.id) && !todaySet.has(i.id); });
  const undated = leaf.filter(i => !effectiveDueAt(i) && !overdueSet.has(i.id) && !todaySet.has(i.id));
  return {overdue, today:todays, projects, upcoming, undated, done:todays.filter(i=>i.status==='done').length};
}
export function pcFilterItems(state, today) {
  const f=state.settings.activeFilter;
  if(!f) return null;
  if(f.kind==='summary') {
    const m=pcExecutionModel(state,today);
    if(f.summary==='today') return m.today;
    if(f.summary==='overdue') return m.overdue.filter(i=>i.status!=='done');
    if(f.summary==='projects') return m.projects;
  }
  if(f.kind==='range') return filterItemsByRange(state,f.range);
  if(f.kind==='item') return state.items[f.itemId]?[state.items[f.itemId]]:[];
  return null;
}

/* ------------------------------------------------------------------ */
/* P2 v2 좌측 '내 목록' 3블록 모델 (1A · 2A · 3B)                      */
/* ------------------------------------------------------------------ */

export const LEFT_LIST_BLOCKS = {
  tasks: '할 일',
  projects: '프로젝트',
  notes: '메모 · 장보기',
};

/** 'YYYY-MM-DD' → '12/27' */
export function shortMonthDay(dateStr) {
  if (!dateStr) return '';
  const p = String(dateStr).split('-');
  if (p.length < 3) return String(dateStr);
  return `${Number(p[1])}/${Number(p[2])}`;
}

/**
 * 좌측 목록 날짜 배지 — 단일 마감일 기준(마감일이 없으면 기존 scheduledAt 을 폴백).
 *  - 지남 12/01 · 오늘 · D-2(7일 이내) · 12/27(그 이후)
 */
export function leftDateBadge(item, todayStr) {
  const today = todayStr || toDateStr(new Date());
  if (!item) return null;
  const due = effectiveDueAt(item);
  if (!due) return null;
  const dd = diffDays(today, due);
  if (dd === null) return null;
  if (dd < 0) return { text: `지남 ${shortMonthDay(due)}`, cls: 'overdue', kind: 'due', title: `마감일 ${due} · ${-dd}일 지남` };
  if (dd === 0) return { text: '오늘', cls: 'today', kind: 'due', title: `마감일 ${due}` };
  if (dd <= 7) return { text: `D-${dd}`, cls: 'soon', kind: 'due', title: `마감일 ${due}` };
  return { text: shortMonthDay(due), cls: '', kind: 'due', title: `마감일 ${due}` };
}

function leftListDateKey(item) {
  return effectiveDueAt(item) || '9999-99-99';
}

/**
 * 좌측 '내 목록' 3블록 모델 (1A · 2A · 3B).
 *  ① tasks(할 일): 일반 할 일 + 일정(event) 통합. 프로젝트(하위 작업 보유)와 그 하위 작업은 중복 표시하지 않는다.
 *  ② projects(프로젝트): 하위 작업이 있는 task + 말단 기준 진행률 + 하위 작업 트리(depth 1~2).
 *  ③ notes(메모 · 장보기): memo(type note) · shopping(category shopping) 항목.
 *
 * 2A(제자리 취소선): 완료(done) 항목도 제외하지 않고 원래 있던 자리 그대로 남긴다.
 * 정렬은 상태(status)와 무관하므로 완료 체크만으로는 항목이 이동하지 않는다.
 */
export function buildLeftListModel(state, todayStr) {
  const today = todayStr || toDateStr(new Date());
  void today;
  const all = Object.values((state && state.items) || {});
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';

  const parents = all.filter((i) => i.type === 'task' && active(i) && (getChildrenIds(state, i.id).length > 0 || i.category === 'project'));
  const parentIds = new Set(parents.map((p) => p.id));
  const childIds = new Set();
  const walkChildren = (pid) => {
    for (const cid of getChildrenIds(state, pid)) {
      if (childIds.has(cid)) continue;
      childIds.add(cid);
      walkChildren(cid);
    }
  };
  for (const p of parents) walkChildren(p.id);
  // 보관/취소된 상위 항목에 속한 하위 작업도 일반 '할 일'에 중복 노출하지 않는다
  for (const i of all) {
    if (i.type === 'task' && !active(i) && getChildrenIds(state, i.id).length > 0) walkChildren(i.id);
  }

  const order = state.settings && Array.isArray(state.settings.leftOrder) ? state.settings.leftOrder : [];
  const tasks = sortByLeftOrder(all
    .filter((i) => {
      if (!active(i)) return false;
      if (i.type === 'event') return !childIds.has(i.id);
      if (i.type !== 'task') return false;
      if (i.category === 'shopping') return false;
      if (parentIds.has(i.id) || childIds.has(i.id)) return false;
      return true;
    })
    .sort((a, b) => {
      const da = leftListDateKey(a);
      const db = leftListDateKey(b);
      if (da !== db) return String(da).localeCompare(String(db));
      return (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    }), order);

  const projectsRaw = parents.map((p) => {
    const progress = getProgress(state, p.id);
    const children = [];
    const collect = (pid, depth) => {
      for (const cid of getChildrenIds(state, pid)) {
        const c = state.items[cid];
        if (!c || !active(c)) continue;
        children.push({ item: c, depth: Math.min(depth, 2) });
        collect(cid, depth + 1);
      }
    };
    collect(p.id, 1);
    return { item: p, progress, children };
  });
  const projects = sortByLeftOrder(projectsRaw.map((p, i) => ({ id: p.item.id, p, i })), order).map((x) => x.p);

  const notes = sortByLeftOrder(all
    .filter((i) => active(i) && (i.type === 'note' || (i.type === 'task' && i.category === 'shopping')))
    .sort((a, b) => {
      const d = (b.important ? 1 : 0) - (a.important ? 1 : 0);
      if (d !== 0) return d;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    }), order);

  return { tasks, projects, notes };
}

/* ------------------------------------------------------------------ */
/* P4 벤토 '오늘 보기' 대시보드 (PC 오늘 보기 · 모바일 홈 공용 모델)      */
/* ------------------------------------------------------------------ */

/** 벤토 카드 4종 — 기본 순서(로컬 순서 저장이 없을 때) */
export const BENTO_CARD_KEYS = ['focus', 'questions', 'projects', 'upcoming'];
export const BENTO_CARD_LABEL = {
  focus: '긴급 · 오늘 할 일',
  questions: '확인 필요',
  projects: '진행 중 프로젝트',
  upcoming: '다가오는 일정 · 장보기',
};

/** 로컬에 저장된 카드 순서를 4개 키의 유효한 순열로 정규화한다(누락·중복·모르는 키 보정). */
export function normalizeBentoOrder(order) {
  const out = [];
  if (Array.isArray(order)) {
    for (const k of order) {
      if (BENTO_CARD_KEYS.indexOf(k) !== -1 && out.indexOf(k) === -1) out.push(k);
    }
  }
  for (const k of BENTO_CARD_KEYS) {
    if (out.indexOf(k) === -1) out.push(k);
  }
  return out;
}

/** 카드 키 하나를 한 칸 앞(-1) 또는 뒤(+1)로 옮긴 새 순서(키보드 접근성용). 경계면 그대로. */
export function moveBentoKey(order, key, delta) {
  const arr = normalizeBentoOrder(order);
  const i = arr.indexOf(key);
  const j = i + (Number(delta) < 0 ? -1 : Number(delta) > 0 ? 1 : 0);
  if (i === -1 || j < 0 || j >= arr.length || i === j) return arr;
  const tmp = arr[i];
  arr[i] = arr[j];
  arr[j] = tmp;
  return arr;
}

/**
 * '미루기' 패치 — 단일 마감일(dueAt)이 오늘이거나 그 이전이면 내일로 옮긴다.
 *  - 내일 이후로 남아 있는 마감일(예: 프로토타입 버그 수정 dueAt = 오늘+2)은 건드리지 않는다.
 *  - 기존 데이터에 scheduledAt 만 있는 경우에도 dueAt 을 내일로 써서 단일 마감일을 옮긴다(원본 scheduledAt 은 보존).
 */
export function bentoPostponePatch(item, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const tomorrow = addDaysStr(today, 1);
  const patch = {};
  const due = effectiveDueAt(item);
  if (due && due <= today) patch.dueAt = tomorrow;
  if (!patch.dueAt && !due) patch.dueAt = tomorrow;
  return patch;
}

/**
 * '오늘로' 패치(밀린 항목 되돌리기) — 오늘보다 이전으로 지난 마감일을 오늘로 당긴다.
 *  - 이미 오늘 이후로 잡힌 날짜는 그대로 둔다.
 */
export function bentoTodayPatch(item, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const patch = {};
  const due = effectiveDueAt(item);
  if (due && due < today) patch.dueAt = today;
  if (!patch.dueAt && !due) patch.dueAt = today;
  return patch;
}

/**
 * 알림 질문의 원클릭 대표 선택지 — 주요 선택지는 최대 3개로 제한한다.
 *  - 선택지에 ‘오늘’이 들어간 것이 있으면 그것을 ‘오늘로 확정’ 으로 쓴다.
 *  - 없으면 첫 번째 선택지, 선택지가 없으면 ‘확인’.
 */
export function bentoQuestionPrimary(q) {
  const choices = Array.isArray(q && q.choices) ? q.choices.map((c) => String(c)).filter(Boolean).slice(0, 3) : [];
  const todayChoice = choices.filter((c) => c.indexOf('오늘') !== -1)[0];
  if (todayChoice) return { answer: todayChoice, label: '오늘로 확정', isToday: true, choices: choices };
  if (choices.length) return { answer: choices[0], label: choices[0], isToday: false, choices: choices };
  return { answer: '확인', label: '확인', isToday: false, choices: choices };
}

/** 알림함 상태 라벨(전체 알림 탭) */
export const NOTIF_STATUS_LABEL = {
  open: '확인 필요',
  snoozed: '나중에',
  answered: '답변함',
  archived: '보관함',
  dismissed: '숨김',
};

/** 알림 카드의 주요 답변 선택지 — 최대 3개 */
export function notificationChoices(q) {
  if (!q || !Array.isArray(q.choices)) return [];
  return q.choices.map((c) => String(c)).filter(Boolean).slice(0, 3);
}

function isQuestionDueAt(q, nowMs) {
  if (!q) return false;
  if (q.status === 'open') return !q.remindAt || new Date(q.remindAt).getTime() <= nowMs;
  if (q.status === 'snoozed') return !!q.snoozeUntil && new Date(q.snoozeUntil).getTime() <= nowMs;
  return false;
}

/**
 * 통합 알림함 모델 — 상단 알림 팝오버와 '오늘 보기' 확인 필요 카드가 함께 쓰는 단일 출처.
 *  - due: 지금 확인이 필요한 알림(open 또는 보류 시각이 도래) — 우선순위순
 *  - all: 전체 알림(확인 필요 → 나중에 → 답변함 → 보관함 → 숨김)
 *  - 각 항목: { id, question, itemId, itemTitle, text, choices(≤3), primary, due, status, answer, snoozeUntil }
 */
export function buildNotificationModel(state, todayStr, nowDate) {
  void todayStr;
  const nowMs = nowDate ? new Date(nowDate).getTime() : Date.now();
  const items = (state && state.items) || {};
  const all = ((state && state.questions) || []).map((q) => {
    const linked = q.linkedItemId && items[q.linkedItemId] ? items[q.linkedItemId] : null;
    const choices = notificationChoices(q);
    const primary = bentoQuestionPrimary({ choices });
    return {
      id: q.id,
      question: q,
      itemId: linked ? linked.id : null,
      itemTitle: linked ? linked.title : null,
      text: String(q.text || '').trim(),
      choices,
      primary,
      due: isQuestionDueAt(q, nowMs),
      status: q.status || 'open',
      answer: q.answer || null,
      snoozeUntil: q.snoozeUntil || null,
    };
  });
  const due = all
    .filter((x) => x.due)
    .sort((a, b) => (b.question.priority || 0) - (a.question.priority || 0) || String(a.question.createdAt || '').localeCompare(String(b.question.createdAt || '')));
  const statusOrder = { open: 0, snoozed: 1, answered: 2, archived: 3, dismissed: 4 };
  const list = all.slice().sort((a, b) => {
    if (a.due !== b.due) return a.due ? -1 : 1;
    const so = (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9);
    if (so) return so;
    return (b.question.priority || 0) - (a.question.priority || 0) || String(a.question.createdAt || '').localeCompare(String(b.question.createdAt || ''));
  });
  return { due, all: list, counts: { due: due.length, total: all.length } };
}

/**
 * 벤토 '오늘 보기' 모델 — 단일 itemId 상태에서 파생(별도 저장 없음).
 *  kpi: { today(남은 오늘 할 일), todayTotal, todayDone, overdue, projects, completionPct }
 *  focus: 밀린 일(긴급) + 오늘 할 일 행 — { id, item, kind:'overdue'|'today', badge, when, actions }
 *  questions: 지금 확인 대기(due) 질문 — { question, primary, linkedTitle }
 *  projects: 진행 중 프로젝트 + 말단 작업 기준 진행률 — { item, done, total, pct, dueDays }
 *  upcoming / shopping / notes: 다가오는 일정 · 장보기 · 메모 행
 */
export function buildBentoModel(state, todayStr, nowDate) {
  const today = todayStr || toDateStr(new Date());
  const nowMs = nowDate ? new Date(nowDate).getTime() : Date.now();
  const m = pcExecutionModel(state, today);
  const all = Object.values((state && state.items) || {});
  const active = (i) => i.status !== 'archived' && i.status !== 'cancelled';

  const todayItems = m.today || [];
  const todayDone = todayItems.filter((i) => i.status === 'done').length;
  const todayTotal = todayItems.length;
  const kpi = {
    today: todayTotal - todayDone,
    todayTotal,
    todayDone,
    overdue: (m.overdue || []).filter((i) => i.status !== 'done').length,
    projects: (m.projects || []).length,
    completionPct: todayTotal ? Math.round((todayDone / todayTotal) * 100) : 0,
  };

  const dateKey = (it) => effectiveDueAt(it) || '9999-99-99';
  function whenLabel(it) {
    const d = effectiveDueAt(it);
    if (!d) return '';
    const dh = diffDays(today, d);
    if (dh === null) return '';
    if (dh < 0) return `${-dh}일 지남`;
    if (dh === 0) return '오늘';
    if (dh <= 7) return `D-${dh}`;
    return shortMonthDay(d);
  }

  // P5: 완료한 행도 제자리에 남는다(긴급·오늘 할 일 카드) — 상태는 정렬에 쓰지 않는다.
  const overdueRows = (m.overdue || [])
    .slice()
    .sort((a, b) => String(dateKey(a)).localeCompare(String(dateKey(b))) || (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.title).localeCompare(String(b.title)))
    .map((it) => ({
      id: it.id,
      item: it,
      kind: 'overdue',
      badge: '긴급',
      when: whenLabel(it),
      actions: ['complete', 'today', 'postpone'],
    }));
  const overdueIds = new Set(overdueRows.map((r) => r.id));
  const todayRows = todayItems
    .filter((i) => !overdueIds.has(i.id))
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(dateKey(a)).localeCompare(String(dateKey(b))) || String(a.title).localeCompare(String(b.title)))
    .map((it) => ({
      id: it.id,
      item: it,
      kind: 'today',
      badge: CATEGORY_LABEL[it.category] || '할 일',
      when: whenLabel(it) || '오늘',
      actions: ['complete', 'postpone'],
    }));
  const focus = overdueRows.concat(todayRows);

  // 통합 알림함 모델과 같은 규칙·같은 선택지(최대 3개)를 쓴다.
  const notif = buildNotificationModel(state, today, nowDate);
  const questions = notif.due.map((e) => ({
    id: e.id,
    question: e.question,
    primary: e.primary,
    linkedTitle: e.itemTitle,
    itemTitle: e.itemTitle,
    text: e.text,
    choices: e.choices,
  }));

  const projects = (m.projects || [])
    .map((p) => {
      const pr = getProgress(state, p.id) || { done: 0, total: 0, pct: null };
      const hasCh = getChildrenIds(state, p.id).length > 0;
      const due = effectiveDueAt(p);
      const dueDays = due ? diffDays(today, due) : null;
      return { item: p, done: hasCh ? pr.done : 0, total: hasCh ? pr.total : 0, pct: hasCh && pr.pct != null ? pr.pct : 0, dueDays };
    })
    .sort((a, b) => (b.item.important ? 1 : 0) - (a.item.important ? 1 : 0) || (a.dueDays == null ? 999 : a.dueDays) - (b.dueDays == null ? 999 : b.dueDays) || String(a.item.title).localeCompare(String(b.item.title)));

  const isLeaf = (i) => getChildrenIds(state, i.id).length === 0;
  const todayIds = new Set(todayItems.map((i) => i.id));
  const upcoming = all
    .filter((i) => {
      if (i.type === 'note' || !active(i) || i.category === 'project' || !isLeaf(i)) return false;
      if (['done', 'optional'].indexOf(i.status) !== -1) return false;
      if (todayIds.has(i.id) || overdueIds.has(i.id)) return false;
      const d = effectiveDueAt(i);
      return !!d && d > today;
    })
    .sort((a, b) => String(effectiveDueAt(a)).localeCompare(String(effectiveDueAt(b))) || (b.important ? 1 : 0) - (a.important ? 1 : 0))
    .map((it) => ({ id: it.id, item: it, kind: 'upcoming', badge: CATEGORY_LABEL[it.category] || '일정', when: whenLabel(it) }));

  const shopping = all
    .filter((i) => i.type === 'task' && i.category === 'shopping' && active(i) && i.status !== 'done' && isLeaf(i))
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map((it) => ({ id: it.id, item: it, kind: 'shopping', badge: '장보기', when: '' }));

  const notes = all
    .filter((i) => i.type === 'note' && active(i))
    .sort((a, b) => (b.important ? 1 : 0) - (a.important ? 1 : 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
    .map((it) => ({ id: it.id, item: it, kind: 'note', badge: '메모', when: '' }));

  return {
    kpi,
    focus,
    questions,
    projects,
    upcoming,
    shopping,
    notes,
    counts: {
      focus: focus.length,
      questions: questions.length,
      projects: projects.length,
      upcoming: upcoming.length + shopping.length + notes.length,
    },
  };
}

/* ------------------------------------------------------------------ */
/* P1 JSON 백업/복원 (로컬 파일 Export/Import — 외부 전송 없음)          */
/* ------------------------------------------------------------------ */

export const BACKUP_APP = 'pplan';
export const BACKUP_FORMAT = 1;

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 현재 상태를 JSON 문자열로 직렬화한다(P1 내보내기).
 * 포함: app/format/version/exportedAt + items · edges · questions · settings · canvas · rawCaptures · meta
 */
export function exportStateToJson(state, opts) {
  const o = opts || {};
  const now = o.now ? new Date(o.now) : new Date();
  const payload = {
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    version: VERSION,
    exportedAt: now.toISOString(),
    items: clone((state && state.items) || {}),
    edges: clone((state && state.edges) || []),
    questions: clone((state && state.questions) || []),
    settings: clone((state && state.settings) || {}),
    canvas: clone((state && state.canvas) || createEmptyState().canvas),
    rawCaptures: clone((state && state.rawCaptures) || []),
    meta: clone((state && state.meta) || {}),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 가져온 객체 검증(스키마 · 버전 · 필수 배열 · 항목/연결 참조).
 * 통과 시 정규화된 상태를 돌려준다. 실패 시 { ok:false, reason } — 기존 데이터는 건드리지 않는다.
 */
export function validateImportedState(raw) {
  const obj = raw;
  if (!isPlainObject(obj)) return { ok: false, reason: 'JSON 최상위가 객체가 아닙니다.' };
  if (obj.app !== undefined && obj.app !== BACKUP_APP) return { ok: false, reason: 'PPLAN 백업 파일이 아닙니다.' };
  if (obj.version !== VERSION) return { ok: false, reason: `지원하지 않는 버전입니다(현재 버전 ${VERSION} 필요).` };
  if (!isPlainObject(obj.items)) return { ok: false, reason: 'items 객체가 없습니다.' };
  if (!Array.isArray(obj.edges)) return { ok: false, reason: 'edges 배열이 없습니다.' };
  if (!Array.isArray(obj.questions)) return { ok: false, reason: 'questions 배열이 없습니다.' };
  if (obj.settings !== undefined && !isPlainObject(obj.settings)) return { ok: false, reason: 'settings 형식이 잘못되었습니다.' };
  if (obj.canvas !== undefined && !isPlainObject(obj.canvas)) return { ok: false, reason: 'canvas 형식이 잘못되었습니다.' };
  if (obj.canvas && obj.canvas.nodes !== undefined && !isPlainObject(obj.canvas.nodes)) return { ok: false, reason: 'canvas.nodes 형식이 잘못되었습니다.' };
  if (obj.canvas && obj.canvas.groups !== undefined && !Array.isArray(obj.canvas.groups)) return { ok: false, reason: 'canvas.groups 배열이 아닙니다.' };
  if (obj.rawCaptures !== undefined && !Array.isArray(obj.rawCaptures)) return { ok: false, reason: 'rawCaptures 배열이 아닙니다.' };
  if (obj.meta !== undefined && !isPlainObject(obj.meta)) return { ok: false, reason: 'meta 형식이 잘못되었습니다.' };

  const items = {};
  for (const key of Object.keys(obj.items)) {
    const it = obj.items[key];
    if (!isPlainObject(it)) return { ok: false, reason: `items['${key}'] 항목 형식이 잘못되었습니다.` };
    if (typeof it.id !== 'string' || !it.id) return { ok: false, reason: `항목 id 누락('${key}').` };
    if (it.id !== key) return { ok: false, reason: `항목 키와 id 불일치('${key}').` };
    if (typeof it.title !== 'string' || !it.title.trim()) return { ok: false, reason: `항목 제목 누락('${key}').` };
    if (it.category !== undefined && !CATEGORY_LABEL[it.category]) return { ok: false, reason: `알 수 없는 카테고리('${key}': ${it.category}).` };
    if (it.status !== undefined && !STATUS_LABEL[it.status]) return { ok: false, reason: `알 수 없는 상태('${key}': ${it.status}).` };
    for (const dk of ['scheduledAt', 'dueAt']) {
      const dv = it[dk];
      if (dv != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(dv))) return { ok: false, reason: `날짜 형식 오류('${key}'.${dk}).` };
    }
    if (it.memo !== undefined && typeof it.memo !== 'string') return { ok: false, reason: `메모 형식 오류('${key}').` };
    items[key] = clone(it);
  }

  const edges = [];
  for (let i = 0; i < obj.edges.length; i += 1) {
    const e = obj.edges[i];
    if (!isPlainObject(e) || typeof e.id !== 'string' || typeof e.from !== 'string' || typeof e.to !== 'string') {
      return { ok: false, reason: `edges[${i}] 형식이 잘못되었습니다.` };
    }
    if (!EDGE_TYPES[e.type]) return { ok: false, reason: `edges[${i}] 알 수 없는 연결 유형(${e.type}).` };
    if (!items[e.from] || !items[e.to]) return { ok: false, reason: `edges[${i}] 존재하지 않는 항목을 참조합니다.` };
    edges.push(clone(e));
  }

  const questions = [];
  for (let i = 0; i < obj.questions.length; i += 1) {
    const q = obj.questions[i];
    if (!isPlainObject(q) || typeof q.id !== 'string' || typeof q.text !== 'string') {
      return { ok: false, reason: `questions[${i}] 형식이 잘못되었습니다.` };
    }
    questions.push(clone(q));
  }

  const base = createEmptyState();
  const normalized = {
    version: VERSION,
    items,
    edges,
    canvas: Object.assign({}, base.canvas, clone(obj.canvas || {})),
    questions,
    rawCaptures: clone(obj.rawCaptures || []),
    settings: Object.assign({}, base.settings, clone(obj.settings || {})),
    meta: clone(obj.meta || base.meta),
  };
  if (!isPlainObject(normalized.canvas.nodes)) normalized.canvas.nodes = {};
  if (!Array.isArray(normalized.canvas.groups)) normalized.canvas.groups = [];
  if (!isPlainObject(normalized.canvas.view)) normalized.canvas.view = clone(base.canvas.view);
  return { ok: true, state: normalized };
}

/** JSON 문자열 파싱 + 검증 */
export function parseImportedJson(text) {
  let obj;
  try {
    obj = JSON.parse(String(text));
  } catch (e) {
    return { ok: false, reason: 'JSON 문법이 올바르지 않습니다.' };
  }
  return validateImportedState(obj);
}

/* ------------------------------------------------------------------ */
/* 엣지 검증                                                           */
/* ------------------------------------------------------------------ */

export function hasPath(state, src, dst, type, ignoreEdgeId) {
  if (src === dst) return true;
  const adj = new Map();
  for (const e of state.edges) {
    if (e.type !== type) continue;
    if (ignoreEdgeId && e.id === ignoreEdgeId) continue;
    if (!adj.has(e.from)) adj.set(e.from, []);
    adj.get(e.from).push(e.to);
  }
  const q = [src];
  const seen = new Set([src]);
  while (q.length) {
    const cur = q.shift();
    if (cur === dst) return true;
    const next = adj.get(cur) || [];
    for (const n of next) {
      if (!seen.has(n)) {
        seen.add(n);
        q.push(n);
      }
    }
  }
  return false;
}

export function canAddEdge(state, from, to, type, ignoreEdgeId) {
  if (!state.items[from] || !state.items[to]) return { ok: false, reason: '존재하지 않는 항목에는 연결할 수 없습니다.' };
  if (from === to) return { ok: false, reason: '같은 항목에는 연결할 수 없습니다.' };
  if (!EDGE_TYPES[type]) return { ok: false, reason: '알 수 없는 연결 유형입니다.' };
  const dup = state.edges.find(
    (e) =>
      e.id !== ignoreEdgeId &&
      e.type === type &&
      (type === 'sequence'
        ? e.from === from && e.to === to
        : (e.from === from && e.to === to) || (e.from === to && e.to === from))
  );
  if (dup) return { ok: false, reason: '이미 같은 유형으로 연결되어 있어 중복 연결을 막았습니다.' };
  if (type === 'parent_child' || type === 'sequence') {
    if (hasPath(state, to, from, type, ignoreEdgeId)) {
      return {
        ok: false,
        reason:
          type === 'parent_child'
            ? '순환 상위·하위가 되어 연결할 수 없습니다(이미 내 하위/상위로 이어져 있음).'
            : '순환 의존성이 생겨 연결할 수 없습니다(후속 작업이 이미 선행으로 이어져 있음).',
      };
    }
  }
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/* 자동 배치 (수동 위치·잠금 존중)                                       */
/* ------------------------------------------------------------------ */

// P2 미니멀: 노드 사이 간격을 넓혀 캔버스에 여백을 둔다.
export const LAYOUT = { nodeW: 300, nodeH: 140, gapX: 168, gapY: 56, originX: 72, originY: 72 };

/**
 * 프로젝트별 좌→우 트리와 독립 항목을 별도 세로 구역에 놓는다.
 * 잠금만 위치를 보존한다. opts.sizes 는 화면에서 측정한 실제 카드 크기다.
 * 반환: { moved: {nodeId:{x,y}}, skipped: [nodeId], columns }
 */
export function computeAutoLayout(state, layout) {
  const L = Object.assign({}, LAYOUT, layout || {});
  const nodes = Object.values(state.canvas.nodes);
  const sizes = L.sizes || {};
  const size = (n) => ({ w: Math.max(1, Number(sizes[n.id]?.w) || L.nodeW), h: Math.max(1, Number(sizes[n.id]?.h) || L.nodeH) });
  const byItem = new Map(nodes.map((n) => [n.itemId, n]));
  const parent = new Map();
  const children = new Map(nodes.map((n) => [n.id, []]));
  // A node has one visual parent even when the data has multiple references.
  for (const e of state.edges) {
    if (e.type !== 'parent_child') continue;
    const p = byItem.get(e.from), c = byItem.get(e.to);
    if (p && c && p !== c && !parent.has(c.id)) { parent.set(c.id, p.id); children.get(p.id).push(c); }
  }
  const roots = nodes.filter((n) => !parent.has(n.id));
  // Guard against corrupt/cyclic imported data without dropping any node.
  const seen = new Set();
  const groups = [];
  function collect(n, group) {
    if (seen.has(n.id)) return;
    seen.add(n.id); group.push(n);
    for (const c of children.get(n.id)) collect(c, group);
  }
  for (const root of roots.concat(nodes)) {
    if (seen.has(root.id)) continue;
    const group = []; collect(root, group);
    groups.push({ root, nodes: group, project: group.length > 1 || getChildrenIds(state, root.itemId).length > 0 });
  }
  // A group holding a locked card is anchored to that card's fixed position. Place those
  // first so free groups are stacked around the anchored boxes instead of being split by
  // them (which used to scatter children across other projects).
  const isAnchored = (g) => g.nodes.some((n) => n.locked);
  groups.sort((a, b) => Number(isAnchored(b)) - Number(isAnchored(a)) || Number(b.project) - Number(a.project) || a.root.y - b.root.y || a.root.x - b.root.x || a.root.id.localeCompare(b.root.id));
  const moved = {}, skipped = nodes.filter((n) => n.locked).map((n) => n.id);
  const fixedRects = nodes.filter((n) => n.locked).map((n) => ({ ...size(n), x: n.x, y: n.y, id: n.id }));
  const placed = fixedRects.slice();
  const groupBoxes = [];
  let nextY = L.originY;
  let maxDepth = 0;
  const gapX = Math.max(160, L.gapX), gapY = Math.max(80, L.gapY);
  const conflicts = (r, other, gap) => r.x < other.x + other.w + gap && r.x + r.w + gap > other.x && r.y < other.y + other.h + gap && r.y + r.h + gap > other.y;

  for (const group of groups) {
    const groupIds = new Set(group.nodes.map((n) => n.id));
    const levels = new Map(), visiting = new Set();
    function depth(n) {
      if (levels.has(n.id)) return levels.get(n.id);
      if (visiting.has(n.id)) return 0;
      visiting.add(n.id);
      const p = parent.get(n.id);
      const d = p && groupIds.has(p) ? depth(nodes.find((v) => v.id === p)) + 1 : 0;
      visiting.delete(n.id); levels.set(n.id, d); return d;
    }
    const widths = [];
    for (const n of group.nodes) { const d = depth(n); widths[d] = Math.max(widths[d] || 0, size(n).w); maxDepth = Math.max(maxDepth, d); }
    const xs = [0];
    for (let d = 1; d < widths.length; d++) xs[d] = xs[d - 1] + widths[d - 1] + gapX;
    let rowY = 0;
    const local = new Map(), layingOut = new Set();
    function placeTree(n) {
      if (local.has(n.id)) return local.get(n.id);
      if (layingOut.has(n.id)) return { x: 0, y: rowY };
      layingOut.add(n.id);
      const kids = children.get(n.id).filter((c) => groupIds.has(c.id) && !layingOut.has(c.id));
      let y;
      if (kids.length) {
        const first = placeTree(kids[0]);
        for (const c of kids.slice(1)) placeTree(c);
        const last = local.get(kids[kids.length - 1].id);
        y = (first.y + size(kids[0]).h / 2 + last.y + size(kids[kids.length - 1]).h / 2) / 2 - size(n).h / 2;
      } else { y = rowY; rowY += size(n).h + gapY; }
      const pos = { x: xs[levels.get(n.id)], y };
      local.set(n.id, pos); layingOut.delete(n.id); return pos;
    }
    placeTree(group.root);
    for (const n of group.nodes) placeTree(n);
    const minLocalY = Math.min(...Array.from(local.values(), (p) => p.y));
    const anchor = group.nodes.find((n) => n.locked);
    let dx = anchor ? anchor.x - local.get(anchor.id).x : L.originX;
    let dy = anchor ? anchor.y - local.get(anchor.id).y : nextY - minLocalY;
    const movable = group.nodes.filter((n) => !n.locked);
    // Move an entire free group past existing project boxes and locked obstacles.
    if (!anchor) {
      for (let tries = 0; tries < nodes.length + 2; tries++) {
        const rects = movable.map((n) => ({ ...size(n), x: local.get(n.id).x + dx, y: local.get(n.id).y + dy }));
        const hit = rects.find((r) => fixedRects.some((f) => conflicts(r, f, Math.max(gapX, gapY))) || groupBoxes.some((b) => conflicts(r, b, 200)));
        if (!hit) break;
        dy += Math.max(200, hit.h + gapY);
      }
    }
    for (const n of movable) {
      const p = local.get(n.id), s = size(n);
      let x = Math.round(p.x + dx), y = Math.round(p.y + dy);
      // Locked cards may sit inside the ideal tree. Keep the column and seek a free row.
      for (let tries = 0; tries < nodes.length + 2; tries++) {
        const hit = placed.find((r) => r.id !== n.id && conflicts({ x, y, ...s }, r, x === r.x ? gapY : Math.min(gapX, gapY)));
        if (!hit) break;
        y = Math.round(hit.y + hit.h + gapY);
      }
      moved[n.id] = { x, y };
      placed.push({ x, y, ...s, id: n.id });
    }
    const rects = group.nodes.map((n) => ({ x: n.locked ? n.x : moved[n.id].x, y: n.locked ? n.y : moved[n.id].y, ...size(n) }));
    const box = { x: Math.min(...rects.map((r) => r.x)), y: Math.min(...rects.map((r) => r.y)) };
    box.w = Math.max(...rects.map((r) => r.x + r.w)) - box.x;
    box.h = Math.max(...rects.map((r) => r.y + r.h)) - box.y;
    groupBoxes.push(box);
    // Anchored boxes are obstacles for free groups; only free groups advance the cursor.
    if (!anchor) nextY = Math.max(nextY, box.y + box.h + 200);
  }
  return { moved, skipped, columns: maxDepth + 1 };
}

/* ------------------------------------------------------------------ */
/* P3 트리 투두 UX — 순수 배치·핀치 계산                                */
/* ------------------------------------------------------------------ */

/**
 * P3: 두 손가락 핀치 줌 + 두 손가락 팬 뷰 계산 (순수 함수).
 *  - startMid/curMid: 화면 좌표(clientX, clientY)
 *  - startDist/curDist: 두 손가락 사이 거리(px)
 *  - rect: viewport.getBoundingClientRect() 의 {left, top}
 *  - 시작 시 중점 아래의 월드 좌표가 현재 중점 아래에 머물도록 pan 을 맞춘다 → 핀치 줌과 두 손가락 팬이 동시에 동작한다.
 */
export function computePinchView(baseView, startMid, startDist, curMid, curDist, rect, opts) {
  const o = opts || {};
  const minZ = Number.isFinite(o.zoomMin) ? o.zoomMin : 0.25;
  const maxZ = Number.isFinite(o.zoomMax) ? o.zoomMax : 2.0;
  const bz = baseView && Number.isFinite(baseView.zoom) ? baseView.zoom : 1;
  const bpanX = baseView && Number.isFinite(baseView.panX) ? baseView.panX : 0;
  const bpanY = baseView && Number.isFinite(baseView.panY) ? baseView.panY : 0;
  const left = rect && Number.isFinite(rect.left) ? rect.left : 0;
  const top = rect && Number.isFinite(rect.top) ? rect.top : 0;
  const ratio = startDist > 0 && curDist > 0 ? curDist / startDist : 1;
  const zoom = Math.max(minZ, Math.min(maxZ, bz * ratio));
  const sx = (startMid ? startMid.x : 0) - left;
  const sy = (startMid ? startMid.y : 0) - top;
  const wx = (sx - bpanX) / bz;
  const wy = (sy - bpanY) / bz;
  const cx = (curMid ? curMid.x : 0) - left;
  const cy = (curMid ? curMid.y : 0) - top;
  return { zoom, panX: cx - wx * zoom, panY: cy - wy * zoom };
}

function nodeRectsOverlap(a, b, margin) {
  const m = margin || 0;
  return a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
}

/**
 * P3: 캔버스에 노드를 놓을 빈 자리를 찾는다 — 겹치면 아래 행으로 내려가며 빈 슬롯을 찾는다.
 * opts: { w, h, sizes:{nodeId:{w,h}}, gap, margin, layout }
 */
export function findOpenNodePosition(state, x, y, opts) {
  const o = opts || {};
  const L = Object.assign({}, LAYOUT, o.layout || {});
  const w = Number.isFinite(o.w) ? o.w : L.nodeW;
  const h = Number.isFinite(o.h) ? o.h : L.nodeH;
  const gap = Number.isFinite(o.gap) ? o.gap : L.gapY;
  const margin = Number.isFinite(o.margin) ? o.margin : 16;
  const sizes = o.sizes || {};
  const nodes = Object.values((state && state.canvas && state.canvas.nodes) || {});
  const rects = nodes.map((n) => {
    const sz = sizes[n.id] || { w: L.nodeW, h: L.nodeH };
    return { x: n.x, y: n.y, w: sz.w, h: sz.h };
  });
  let px = Math.round(x);
  let py = Math.round(y);
  let guard = 0;
  while (guard < 200) {
    const cand = { x: px, y: py, w, h };
    if (!rects.some((r) => nodeRectsOverlap(cand, r, margin))) break;
    py = Math.round(py + h + gap);
    guard += 1;
  }
  return { x: px, y: py };
}

/**
 * P3: 하위 작업을 '자식 노드로 펼치기' 할 때의 위치 — 부모 노드 오른쪽(다음 열) 빈 자리.
 *  - x = 부모 오른쪽 + gapX (자동 정렬과 같은 열 간격)
 *  - y = 부모 y 에 맞추려 시도하고, 겹치면 아래로 내려 빈 자리를 찾는다.
 */
export function computeBranchNodePosition(state, parentNodeId, opts) {
  const o = opts || {};
  const L = Object.assign({}, LAYOUT, o.layout || {});
  const parent = state && state.canvas && state.canvas.nodes ? state.canvas.nodes[parentNodeId] : null;
  if (!parent) return null;
  const sz = (o.sizes && o.sizes[parentNodeId]) || { w: L.nodeW, h: L.nodeH };
  const gapX = Number.isFinite(o.gapX) ? o.gapX : L.gapX;
  return findOpenNodePosition(state, parent.x + sz.w + gapX, parent.y, {
    w: L.nodeW,
    h: L.nodeH,
    sizes: o.sizes,
    gap: L.gapY,
    margin: 16,
  });
}

/* ------------------------------------------------------------------ */
/* 초기 시드 / 데모 데이터                                              */
/* ------------------------------------------------------------------ */

function seededRandom(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * P2 미니멀 기본 시드 — 처음 열었을 때 부담 없이 한눈에 들어오는 핵심 항목 6개.
 *  - 프로젝트 1개(`PPLAN 출시 준비`) + 하위 2개(완료 1 · 진행 1)
 *  - 오늘 일정 2개(`오전 팀 회의` · `치과 예약`)
 *  - 생활/운동 1개(`운동 30분` — 캔버스에는 아직 올리지 않은 항목)
 *  - 캔버스 노드는 프로젝트 트리 3개만, 간격을 넓게 배치한다.
 */
export function seedInitialState(clock) {
  const now = clock ? clock() : new Date();
  const today = toDateStr(now);
  const state = createEmptyState();
  state.meta.createdAt = now.toISOString();
  state.meta.seed = 'default';

  // --- 프로젝트 1: PPLAN 출시 준비 (하위 2개) ---
  const p1 = addRawItem(state, { title: 'PPLAN 출시 준비', type: 'task', category: 'work', important: true, source: 'demo' }, clock);
  const p1c1 = addRawItem(
    state,
    {
      title: '미니멀 UI 시안 검토',
      category: 'work',
      status: 'done',
      memo: '디자인 시스템 정리 — 카드 모서리 12px, 여백·간격을 넓게',
      source: 'subtask',
      completedAt: now.toISOString(),
    },
    clock
  );
  const p1c2 = addRawItem(
    state,
    { title: '프로토타입 버그 수정', category: 'work', scheduledAt: today, dueAt: addDaysStr(today, 2), important: true, memo: '디자인 QA 와 함께 점검', source: 'subtask' },
    clock
  );
  rawEdge(state, p1.id, p1c1.id, 'parent_child');
  rawEdge(state, p1.id, p1c2.id, 'parent_child');

  // --- 오늘 일정 2개 ---
  const ev1 = addRawItem(state, { title: '오전 팀 회의', type: 'event', category: 'event', scheduledAt: today, source: 'demo' }, clock);
  const ev2 = addRawItem(state, { title: '치과 예약', type: 'event', category: 'health', scheduledAt: today, source: 'demo' }, clock);

  // --- 생활/운동 1개 (캔버스에 아직 없는 항목) ---
  addRawItem(state, { title: '운동 30분', category: 'health', scheduledAt: today, source: 'demo' }, clock);

  // --- 캔버스 배치 (manual=false → 자동 정렬 대상): 프로젝트 노드 3개만 ---
  function node(item, x, y, extra) {
    const id = uid('nod');
    state.canvas.nodes[id] = Object.assign({ id, itemId: item.id, x, y, locked: false, manual: false, collapsed: false, groupId: null }, extra || {});
    return state.canvas.nodes[id];
  }
  node(p1, LAYOUT.originX, LAYOUT.originY);
  node(p1c1, LAYOUT.originX + LAYOUT.nodeW + LAYOUT.gapX, LAYOUT.originY);
  node(p1c2, LAYOUT.originX + LAYOUT.nodeW + LAYOUT.gapX, LAYOUT.originY + LAYOUT.nodeH + LAYOUT.gapY);

  // --- 확인 필요 알림 시드 2개 (짧은 한 문장 · 선택지 최대 3개 · 결정이 필요한 것만) ---
  addQuestion(state, {
    text: '‘프로토타입 버그 수정’, 오늘 할까요 내일 할까요?',
    hint: `마감일은 ${addDaysStr(today, 2)} 이에요.`,
    choices: ['오늘', '내일', '이번 주말'],
    linkedItemId: p1c2.id,
    remindMode: 'inapp',
  });
  addQuestion(state, {
    text: '‘PPLAN 출시 준비’에 ‘배포 체크리스트’를 추가할까요?',
    hint: '하위 작업으로 추가하면 진행률에 반영됩니다.',
    choices: ['추가', '아니요'],
    linkedItemId: p1.id,
    remindMode: 'inapp',
  });

  // 초기 자동 배치 적용(manual=false 노드만 이동)
  const layout = computeAutoLayout(state);
  for (const [nid, pos] of Object.entries(layout.moved)) {
    state.canvas.nodes[nid].x = pos.x;
    state.canvas.nodes[nid].y = pos.y;
  }

  return state;
}

/* ------------------------------------------------------------------ */
/* 구버전 데모 시드 자동 갱신 (P2 v3)                                    */
/* ------------------------------------------------------------------ */

export const LEGACY_DEMO_SEED_MARKER = '가전 구매 견적';
export const LEGACY_DEMO_SEED_ITEM_COUNT = 21;

/**
 * 구버전(21개 항목) 기본 데모 시드가 사용자 편집 없이 그대로 남아 있는지 판별한다.
 *  - 정확히 21개 항목 + 구 시드에만 있던 '가전 구매 견적' 포함
 *  - 모든 항목 source 가 demo/subtask (사용자가 추가·자연어 입력한 항목 없음)
 *  - 모든 항목의 updatedAt === createdAt (체크·수정·이동 등 편집 흔적 없음)
 *  - rawCaptures 비어 있음, 질문은 모두 미답변(open) 상태
 *  - 캔버스 노드는 자동 배치 그대로(manual/locked 없음)
 *  - meta.seed 가 기본(default/null) — 프리셋·가져오기·동기화 상태 제외
 * 하나라도 어긋나면 false → 사용자 데이터로 보고 절대 덮어쓰지 않는다.
 */
export function isLegacyDemoSeed(state) {
  if (!state || typeof state !== 'object') return false;
  if (state.version !== VERSION) return false;
  if (!state.items || typeof state.items !== 'object') return false;
  const items = Object.values(state.items);
  if (items.length !== LEGACY_DEMO_SEED_ITEM_COUNT) return false;
  if (!items.some((i) => i && i.title === LEGACY_DEMO_SEED_MARKER)) return false;
  if (!items.every((i) => i && (i.source === 'demo' || i.source === 'subtask'))) return false;
  if (!items.every((i) => !i.updatedAt || i.updatedAt === i.createdAt)) return false;
  if ((state.rawCaptures || []).length > 0) return false;
  const seed = state.meta && state.meta.seed ? state.meta.seed : 'default';
  if (seed !== 'default') return false;
  const questions = Array.isArray(state.questions) ? state.questions : [];
  if (!questions.every((q) => q && q.status === 'open' && !q.answer)) return false;
  const nodes = Object.values((state.canvas && state.canvas.nodes) || {});
  if (!nodes.every((n) => n && !n.manual && !n.locked)) return false;
  return true;
}

/**
 * 구버전 데모 시드가 사용자 편집 없이 남아 있으면 새 P2 미니멀 시드(6항목)로 교체한다.
 * 반환: { state, migrated } — migrated 가 false 면 입력 상태를 그대로 돌려준다(사용자 데이터 보존).
 */
export function migrateLegacyDemoSeed(loaded, clock) {
  if (!isLegacyDemoSeed(loaded)) return { state: loaded, migrated: false };
  return { state: seedInitialState(clock), migrated: true };
}

/**
 * 부하 테스트용 프리셋: 총 count 개 아이템(프로젝트+하위+장보기+메모+일정)을 결정적으로 생성.
 */
export function seedPresetState(count, clock) {
  const now = clock ? clock() : new Date();
  const today = toDateStr(now);
  const rnd = seededRandom(count * 7919 + 13);
  const state = createEmptyState();
  state.meta.createdAt = now.toISOString();
  state.meta.seed = 'preset-' + count;

  const topics = ['출시', '마케팅', '디자인', '개발', '재무', '여행', '건강', '공부', '집안일', '행사'];
  const verbs = ['기획', '검토', '정리', '작성', '확인', '예약', '구매', '점검', '공유', '업로드', '테스트', '회의'];
  const groceries = ['쌀', '계란', '우유', '김치', '두부', '양파', '사과', '생수', '휴지', '세제', '커피', '빵', '고기', '채소', '과일'];
  const cats = ['work', 'life', 'admin', 'health', 'study'];

  let made = 0;
  const canvasItems = [];
  const projects = Math.max(3, Math.round(count / 9));
  for (let p = 0; p < projects && made < count; p++) {
    const topic = topics[p % topics.length];
    const parent = addRawItem(
      state,
      {
        title: `${topic} 프로젝트 ${p + 1}`,
        category: 'work',
        important: rnd() < 0.3,
        scheduledAt: rnd() < 0.4 ? today : null,
        dueAt: addDaysStr(today, 3 + Math.floor(rnd() * 20)),
        source: 'demo',
      },
      clock
    );
    made += 1;
    canvasItems.push(parent);
    const kids = 3 + Math.floor(rnd() * 4);
    for (let k = 0; k < kids && made < count; k++) {
      const verb = verbs[Math.floor(rnd() * verbs.length)];
      const doneRoll = rnd();
      const child = addRawItem(
        state,
        {
          title: `${topic} ${verb} ${k + 1}`,
          category: cats[Math.floor(rnd() * cats.length)],
          status: doneRoll < 0.35 ? 'done' : doneRoll < 0.42 ? 'optional' : 'todo',
          important: rnd() < 0.25,
          scheduledAt: rnd() < 0.35 ? addDaysStr(today, Math.floor(rnd() * 7)) : null,
          dueAt: rnd() < 0.45 ? addDaysStr(today, 1 + Math.floor(rnd() * 14)) : null,
          source: 'subtask',
        },
        clock
      );
      rawEdge(state, parent.id, child.id, 'parent_child');
      made += 1;
      if (k === 0) canvasItems.push(child);
    }
  }

  // 장보기
  let gi = 0;
  while (made < count && gi < groceries.length * 3) {
    const name = groceries[gi % groceries.length];
    addRawItem(
      state,
      {
        title: gi < groceries.length ? name : `${name} (재구매 ${Math.floor(gi / groceries.length)})`,
        category: 'shopping',
        status: rnd() < 0.25 ? 'done' : 'todo',
        important: rnd() < 0.2,
        source: 'demo',
      },
      clock
    );
    made += 1;
    gi += 1;
  }

  // 나머지: 할 일 / 메모 / 일정
  let guard = 0;
  while (made < count && guard < count * 4) {
    guard += 1;
    const topic = topics[Math.floor(rnd() * topics.length)];
    const verb = verbs[Math.floor(rnd() * verbs.length)];
    const roll = rnd();
    if (roll < 0.12) {
      addRawItem(state, { title: `메모 — ${topic} 아이디어 ${made + 1}`, type: 'note', category: 'idea', memo: `${topic} 관련 아이디어 메모`, source: 'demo' }, clock);
    } else if (roll < 0.22) {
      addRawItem(state, { title: `${topic} 일정 ${made + 1}`, type: 'event', category: 'event', scheduledAt: addDaysStr(today, Math.floor(rnd() * 10)), source: 'demo' }, clock);
    } else {
      addRawItem(
        state,
        {
          title: `${topic} ${verb} (일반) ${made + 1}`,
          category: cats[Math.floor(rnd() * cats.length)],
          status: rnd() < 0.3 ? 'done' : 'todo',
          important: rnd() < 0.2,
          scheduledAt: rnd() < 0.3 ? addDaysStr(today, Math.floor(rnd() * 7)) : null,
          dueAt: rnd() < 0.35 ? addDaysStr(today, 1 + Math.floor(rnd() * 20)) : null,
          source: 'demo',
        },
        clock
      );
    }
    made += 1;
  }

  // 캔버스: 프로젝트/첫 하위 + 장보기 일부
  let col = 0;
  const placed = canvasItems.slice(0, 24);
  for (let i = 0; i < placed.length; i++) {
    const item = placed[i];
    const depth = getParentIds(state, item.id).length > 0 ? 1 : 0;
    const id = uid('nod');
    state.canvas.nodes[id] = {
      id,
      itemId: item.id,
      x: 48 + depth * 396 + (col % 3) * 0,
      y: 48 + Math.floor(i / (depth === 0 ? 1 : 1)) * 0 + i * 0,
      locked: false,
      manual: false,
      collapsed: false,
      groupId: null,
    };
    col += 1;
  }
  const layout = computeAutoLayout(state);
  for (const [nid, pos] of Object.entries(layout.moved)) {
    state.canvas.nodes[nid].x = pos.x;
    state.canvas.nodes[nid].y = pos.y;
  }

  addQuestion(state, {
    text: `‘${Object.values(state.items).find((i) => i.title.includes('프로젝트'))?.title || '프로젝트'}’을 이번 주에 어디까지 진행할까요?`,
    hint: '프리셋 데모 질문입니다.',
    choices: ['계획까지', '절반까지', '전부'],
    remindMode: 'inapp',
  });

  return state;
}

/* ------------------------------------------------------------------ */
/* Store                                                               */
/* ------------------------------------------------------------------ */

export function createStore(options) {
  const opts = options || {};
  const clock = opts.now || (() => new Date());
  const adapter = opts.adapter || null;

  let state = opts.initial ? clone(opts.initial) : seedInitialState(clock);
  const listeners = new Set();
  const history = { past: [], future: [] };
  const MAX_HISTORY = 60;
  let batch = null; // beginBatch ~ endBatch 사이의 여러 커밋을 Undo 1단계로 묶는다

  function currentStateSnapshot() {
    return clone({ items: state.items, edges: state.edges, canvas: state.canvas, questions: state.questions });
  }
  function applySnapshot(snap) {
    state.items = snap.items;
    state.edges = snap.edges;
    state.canvas = snap.canvas;
    state.questions = snap.questions;
  }
  function pushHistory(label) {
    if (batch) {
      batch.dirty = true;
      return;
    }
    history.past.push({ snap: currentStateSnapshot(), label: label || '' });
    if (history.past.length > MAX_HISTORY) history.past.shift();
    history.future = [];
  }
  /** 여러 커밋(예: 자연어 입력 1문장 → 3건 추가)을 Undo 1단계로 묶는다 */
  function beginBatch(label) {
    if (batch) return;
    batch = { snap: currentStateSnapshot(), label: label || '', dirty: false };
  }
  function endBatch() {
    if (!batch) return;
    const b = batch;
    batch = null;
    if (b.dirty) {
      history.past.push({ snap: b.snap, label: b.label });
      if (history.past.length > MAX_HISTORY) history.past.shift();
      history.future = [];
    }
  }

  let saveTimer = null;
  function persistNow() {
    if (!adapter) return;
    try {
      const p = adapter.save(clone(state));
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) {
      /* 저장 실패는 화면 상태를 막지 않는다 */
    }
  }
  function persist() {
    if (!adapter) return;
    if (saveTimer) clearTimeout(saveTimer);
    if (typeof setTimeout === 'function') {
      saveTimer = setTimeout(persistNow, 120);
    } else {
      persistNow();
    }
  }
  function emit() {
    for (const fn of Array.from(listeners)) {
      try {
        fn(state);
      } catch (e) {
        // 리스너 오류가 다른 리스너를 막지 않게
        if (typeof console !== 'undefined') console.error(e);
      }
    }
  }
  function markEdited() {
    if (!state.meta) state.meta = {};
    state.meta.updatedAt = clock().toISOString();
    state.meta.editSeq = (Number(state.meta.editSeq) || 0) + 1;
  }
  function commit(mutator, meta) {
    const m = meta || {};
    if (m.history !== false) pushHistory(m.label);
    const result = mutator(state);
    markEdited();
    if (m.silent !== true) emit();
    persist();
    return result;
  }
  /** 드래그처럼 연속 변경 전에 한 번만 스냅샷을 쌓는다 */
  function checkpoint(label) {
    pushHistory(label || '');
  }
  function touch(meta) {
    if (!meta || meta.history !== false) pushHistory(meta && meta.label);
    markEdited();
    emit();
    persist();
  }

  function recomputeAncestorsFrom(itemId) {
    let queue = getParentIds(state, itemId);
    const seen = new Set();
    while (queue.length) {
      const pid = queue.shift();
      if (seen.has(pid)) continue;
      seen.add(pid);
      const p = state.items[pid];
      if (!p) continue;
      const prog = getProgress(state, pid);
      if (prog && prog.hasChildren && prog.total > 0) {
        if (prog.done === prog.total && p.status !== 'done') {
          p.status = 'done';
          p.autoDone = true;
          p.completedAt = clock().toISOString();
          p.updatedAt = p.completedAt;
        } else if (prog.done < prog.total && p.status === 'done' && p.autoDone) {
          p.status = 'todo';
          p.autoDone = false;
          p.completedAt = null;
          p.updatedAt = clock().toISOString();
        }
      }
      queue = queue.concat(getParentIds(state, pid));
    }
  }

  const store = {
    /* ---------- 조회 ---------- */
    getState() {
      return state;
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    now() {
      return clock();
    },
    today() {
      return toDateStr(clock());
    },
    beginBatch(label) {
      beginBatch(label);
    },
    endBatch() {
      endBatch();
    },
    canUndo() {
      return history.past.length > 0;
    },
    canRedo() {
      return history.future.length > 0;
    },
    historyLabels() {
      return { past: history.past.map((h) => h.label), future: history.future.map((h) => h.label) };
    },

    /* ---------- Undo / Redo ---------- */
    undo() {
      if (!history.past.length) return false;
      history.future.push({ snap: currentStateSnapshot(), label: '' });
      const prev = history.past.pop();
      applySnapshot(prev.snap);
      markEdited();
      emit();
      persist();
      return true;
    },
    redo() {
      if (!history.future.length) return false;
      history.past.push({ snap: currentStateSnapshot(), label: '' });
      const next = history.future.pop();
      applySnapshot(next.snap);
      markEdited();
      emit();
      persist();
      return true;
    },

    /* ---------- 전체 교체/로드 ---------- */
    replaceState(nextState, meta) {
      pushHistory((meta && meta.label) || '전체 교체');
      applySnapshot(clone({ items: nextState.items, edges: nextState.edges, canvas: nextState.canvas, questions: nextState.questions }));
      state.rawCaptures = clone(nextState.rawCaptures || []);
      state.settings = Object.assign({}, state.settings, nextState.settings || {});
      state.meta = clone(nextState.meta || state.meta);
      markEdited();
      emit();
      persist();
    },
    /**
     * P1: JSON 백업 가져오기 전용 — 검증을 통과한 상태를 한 번의 Undo 단계로 적용하고
     * 즉시 IndexedDB 에 저장(persistNow) + 전체 렌더(emit)한다.
     */
    importState(nextState, meta) {
      pushHistory((meta && meta.label) || 'JSON 가져오기');
      applySnapshot(clone({ items: nextState.items || {}, edges: nextState.edges || [], canvas: nextState.canvas || createEmptyState().canvas, questions: nextState.questions || [] }));
      state.rawCaptures = clone(nextState.rawCaptures || []);
      state.settings = Object.assign({}, createEmptyState().settings, clone(nextState.settings || {}));
      state.meta = clone(nextState.meta || { createdAt: clock().toISOString(), seed: null });
      state.version = VERSION;
      markEdited();
      persistNow();
      emit();
      return state;
    },
    /**
     * P1 실시간 동기화: 다른 기기에서 온 상태를 히스토리 없이 반영한다.
     *  - 항목·연결·캔버스·질문·원문·메타는 원격 것을 쓰고, 기기별 UI 설정(mobilePreview 등)은 로컬을 유지한다.
     *  - 즉시 IndexedDB 저장 + emit(전체 렌더).
     */
    applyRemoteState(nextState, meta) {
      const localSettings = state.settings;
      applySnapshot(clone({ items: nextState.items || {}, edges: nextState.edges || [], canvas: nextState.canvas || createEmptyState().canvas, questions: nextState.questions || [] }));
      state.rawCaptures = clone(nextState.rawCaptures || []);
      state.meta = clone(nextState.meta || state.meta);
      state.settings = localSettings; // PC/모바일 보기 등 기기별 UI 설정은 덮어쓰지 않는다
      state.version = VERSION;
      if (meta && typeof meta.rev === 'number' && state.meta) state.meta.remoteRev = meta.rev;
      persistNow();
      emit();
      return state;
    },
    loadState(loaded) {
      // 저장본 복원: history 초기화
      const merged = Object.assign(createEmptyState(), loaded || {});
      if (!merged.items) merged.items = {};
      if (!Array.isArray(merged.edges)) merged.edges = [];
      if (!merged.canvas) merged.canvas = createEmptyState().canvas;
      if (!merged.canvas.nodes) merged.canvas.nodes = {};
      if (!Array.isArray(merged.canvas.groups)) merged.canvas.groups = [];
      if (!merged.canvas.view) merged.canvas.view = { zoom: 1, panX: 24, panY: 16 };
      if (!merged.canvas.connectType) merged.canvas.connectType = 'related';
      if (!Array.isArray(merged.questions)) merged.questions = [];
      if (!Array.isArray(merged.rawCaptures)) merged.rawCaptures = [];
      if (!merged.settings) merged.settings = createEmptyState().settings;
      state = merged;
      history.past = [];
      history.future = [];
      emit();
      return state;
    },
    resetTo(seedFn) {
      pushHistory('초기화');
      const fresh = typeof seedFn === 'function' ? seedFn(clock) : createEmptyState();
      applySnapshot(clone({ items: fresh.items, edges: fresh.edges, canvas: fresh.canvas, questions: fresh.questions }));
      state.rawCaptures = [];
      state.meta = clone(fresh.meta);
      state.settings.activeFilter = null;
      state.settings.leftCollapsed = false;
      markEdited();
      emit();
      persistNow();
      return state;
    },

    ensureOverviewNodes() {
      const existing=new Set(Object.values(state.canvas.nodes).map(n=>n.itemId));
      const missing=Object.values(state.items).filter(i=>!existing.has(i.id)&&!['archived','cancelled'].includes(i.status));
      if(!missing.length) return 0;
      return commit(s=>{
        for(const it of missing) {
          const pid=getParentIds(s,it.id)[0];
          const pn=pid&&Object.values(s.canvas.nodes).find(n=>n.itemId===pid);
          const pos=pn?computeBranchNodePosition(s,pn.id):findOpenNodePosition(s,72,72);
          const id=uid('nod');
          s.canvas.nodes[id]={id,itemId:it.id,x:pos.x,y:pos.y,locked:false,manual:false,collapsed:false,groupId:null};
        }
        return missing.length;
      },{label:'전체 캔버스 표시'});
    },

    /* ---------- item ---------- */
    addItem(partial, meta) {
      const m = meta || {};
      return commit(
        (s) => {
          const it = blankItem(Object.assign({ source: m.source || 'manual' }, partial), clock);
          s.items[it.id] = it;
          if (m.source === 'nlp') {
            const roots=Object.values(s.items).filter(i=>i.id!==it.id && i.type==='task' && getChildrenIds(s,i.id).length && !getParentIds(s,i.id).length && i.status!=='archived');
            const explicit=roots.filter(i=>it.title.includes(i.title));
            const active=explicit.length===1?explicit[0]:s.items[s.settings.pcActiveProject];
            const parent=active && active.type==='task' && active.status!=='archived' && active.id!==it.id ? active : null;
            if(parent) rawEdge(s,parent.id,it.id,'parent_child');
            const pn=parent && Object.values(s.canvas.nodes).find(n=>n.itemId===parent.id);
            const pos=pn ? computeBranchNodePosition(s,pn.id) : findOpenNodePosition(s,72,72);
            const id=uid('nod');
            s.canvas.nodes[id]={id,itemId:it.id,x:pos.x,y:pos.y,locked:false,manual:false,collapsed:false,groupId:null};
            if(parent) recomputeAncestorsFrom(it.id);
          }
          return it;
        },
        { label: m.label || '항목 추가' }
      );
    },
    updateItem(id, patch, meta) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          Object.assign(it, patch, { updatedAt: clock().toISOString() });
          return it;
        },
        { label: (meta && meta.label) || '항목 수정' }
      );
    },
    toggleImportant(id) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return;
          it.important = !it.important;
          it.priority = it.important ? 'high' : 'normal';
          it.updatedAt = clock().toISOString();
        },
        { label: '중요 표시' }
      );
    },
    /**
     * 인라인 속성 편집 전용: category / status / scheduledAt / dueAt / important / title / note 를
     * 한 번의 Undo 단계로 검증·적용한다.
     *  - title: 문자열만 허용, trim 후 공백이면 거부
     *  - note: 문자열만 허용(빈 문자열로 지우기 가능). 기존 데이터 모델의 memo 필드에 저장한다.
     *    (`memo` 키로도 같은 필드를 받는다 — 하위 호환)
     *  - status 가 done 이면 체크박스(toggleDone)와 동일하게 하위 leaf 까지 완료(선택/보관/취소 제외)
     *  - 그 외 상태는 setStatus 와 동일하게 completedAt·autoDone·상위 진행률을 재계산
     * 반환: { ok, item, changed } 또는 { ok:false, reason }
     */
    updateItemProperties(id, patch, meta) {
      const p = patch || {};
      const it0 = state.items[id];
      if (!it0) return { ok: false, reason: '항목을 찾을 수 없습니다.' };
      const clean = {};
      if ('category' in p) {
        if (!CATEGORY_LABEL[p.category]) return { ok: false, reason: '알 수 없는 카테고리입니다.' };
        clean.category = p.category;
      }
      if ('status' in p) {
        if (!STATUS_LABEL[p.status]) return { ok: false, reason: '알 수 없는 상태입니다.' };
        clean.status = p.status;
      }
      if ('title' in p) {
        if (typeof p.title !== 'string') return { ok: false, reason: '제목은 문자열이어야 합니다.' };
        const t = p.title.trim();
        if (!t) return { ok: false, reason: '제목은 비워 둘 수 없습니다.' };
        clean.title = t;
      }
      if ('note' in p || 'memo' in p) {
        const rawNote = 'note' in p ? p.note : p.memo;
        if (typeof rawNote !== 'string') return { ok: false, reason: '메모는 문자열이어야 합니다.' };
        clean.memo = rawNote;
      }
      for (const key of ['scheduledAt', 'dueAt']) {
        if (!(key in p)) continue;
        const raw = p[key];
        if (raw === null || raw === undefined || raw === '') {
          clean[key] = null;
          continue;
        }
        const s = String(raw).trim();
        const d = parseDateStr(s);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !d || toDateStr(d) !== s) {
          return { ok: false, reason: '날짜는 YYYY-MM-DD 형식이어야 합니다.' };
        }
        clean[key] = s;
      }
      if ('priority' in p) {
        if (!['low','normal','high'].includes(p.priority)) return { ok:false, reason:'알 수 없는 중요도입니다.' };
        clean.priority = p.priority;
        clean.important = p.priority === 'high';
      } else if ('important' in p) { clean.important = !!p.important; clean.priority = clean.important ? 'high' : 'normal'; }

      const keys = Object.keys(clean);
      if (!keys.length) return { ok: true, item: it0, changed: false };
      if (!keys.some((k) => it0[k] !== clean[k])) return { ok: true, item: it0, changed: false };

      const item = commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          const nowIso = clock().toISOString();
          if ('title' in clean) it.title = clean.title;
          if ('memo' in clean) it.memo = clean.memo;
          if ('category' in clean) it.category = clean.category;
          if ('important' in clean) it.important = clean.important;
          if ('priority' in clean) it.priority = clean.priority;
          if ('scheduledAt' in clean) it.scheduledAt = clean.scheduledAt;
          if ('dueAt' in clean) it.dueAt = clean.dueAt;
          if ('status' in clean && clean.status !== it.status) {
            const next = clean.status;
            if (next === 'done') {
              it.status = 'done';
              it.autoDone = false;
              it.completedAt = nowIso;
              const stack = getChildrenIds(s, id).slice();
              const seen = new Set([id]);
              while (stack.length) {
                const cur = stack.pop();
                if (seen.has(cur)) continue;
                seen.add(cur);
                const ci = s.items[cur];
                if (!ci) continue;
                if (ci.status !== 'archived' && ci.status !== 'cancelled' && ci.status !== 'optional') {
                  ci.status = 'done';
                  ci.completedAt = nowIso;
                  ci.updatedAt = nowIso;
                }
                for (const c of getChildrenIds(s, cur)) stack.push(c);
              }
            } else {
              it.status = next;
              it.autoDone = false;
              it.completedAt = null;
            }
            recomputeAncestorsFrom(id);
          }
          it.updatedAt = nowIso;
          return it;
        },
        { label: (meta && meta.label) || '항목 속성 편집' }
      );
      return { ok: true, item, changed: true };
    },
    setStatus(id, status, meta) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return;
          it.status = status;
          it.autoDone = false;
          it.completedAt = status === 'done' ? clock().toISOString() : null;
          it.updatedAt = clock().toISOString();
          if (status === 'done') {
            // 상위는 leaf 완료 시 자동 동기화
            recomputeAncestorsFrom(id);
          } else {
            recomputeAncestorsFrom(id);
          }
        },
        { label: (meta && meta.label) || '상태 변경' }
      );
    },
    /**
     * 체크 토글: 하위가 있으면 모든 하위 leaf 까지 완료 처리(상위→하위 연동).
     *  - 클릭한 항목 자체는 선택(optional) 상태여도 완료로 전환한다(다시 클릭하면 복원).
     *  - 하위 작업 중 선택(optional)·보관·취소 작업은 건드리지 않는다(진행률에서도 제외).
     */
    toggleDone(id) {
      return commit(
        (s) => {
          const it = s.items[id];
          if (!it) return null;
          if (it.status === 'archived' || it.status === 'cancelled') return it;
          const nowIso = clock().toISOString();
          if (it.status !== 'done') {
            // 클릭한 항목 자체는 선택(optional) 상태여도 완료로 전환한다.
            it.status = 'done';
            it.autoDone = false;
            it.completedAt = nowIso;
            it.updatedAt = nowIso;
            // 하위 전체 완료 (선택·보관·취소 하위는 제외)
            const stack = getChildrenIds(s, id).slice();
            const seen = new Set([id]);
            while (stack.length) {
              const cur = stack.pop();
              if (seen.has(cur)) continue;
              seen.add(cur);
              const ci = s.items[cur];
              if (!ci) continue;
              // 선택(optional)·보관·취소 작업은 건드리지 않는다 (진행률에서도 제외되므로 부모 완료에 방해되지 않음)
              if (ci.status !== 'archived' && ci.status !== 'cancelled' && ci.status !== 'optional') {
                ci.status = 'done';
                ci.completedAt = nowIso;
                ci.updatedAt = nowIso;
              }
              for (const c of getChildrenIds(s, cur)) stack.push(c);
            }
            recomputeAncestorsFrom(id);
          } else {
            it.status = 'todo';
            it.autoDone = false;
            it.completedAt = null;
            it.updatedAt = nowIso;
            recomputeAncestorsFrom(id);
          }
          return it;
        },
        { label: '완료 체크' }
      );
    },
    deleteItem(id, meta) {
      return store.deleteItems([id], meta);
    },
    deleteItems(ids, meta) {
      return commit(
        (s) => {
          let n0 = 0;
          for (const id of ids) {
            if (!s.items[id]) continue;
            delete s.items[id];
            n0 += 1;
          }
          if (!n0) return 0;
          const set = new Set(ids);
          s.edges = s.edges.filter((e) => !set.has(e.from) && !set.has(e.to));
          for (const n of Object.values(s.canvas.nodes)) {
            if (set.has(n.itemId)) {
              delete s.canvas.nodes[n.id];
              for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== n.id);
            }
          }
          s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
          for (const q of s.questions) {
            if (q.linkedItemId && set.has(q.linkedItemId)) q.linkedItemId = null;
          }
          return n0;
        },
        { label: (meta && meta.label) || '데이터 영구 삭제' }
      );
    },

    /* ---------- 엣지 ---------- */
    tryAddEdge(from, to, type, meta) {
      const check = canAddEdge(state, from, to, type);
      if (!check.ok) return { ok: false, reason: check.reason, edge: null };
      const edge = commit(
        (s) => {
          const e = rawEdge(s, from, to, type);
          return e;
        },
        { label: (meta && meta.label) || '연결 추가' }
      );
      if (type === 'parent_child') {
        commit(
          (s) => {
            recomputeAncestorsFrom(to);
            recomputeAncestorsFrom(from);
          },
          { history: false, silent: false }
        );
      }
      return { ok: true, edge, reason: null };
    },
    trySetEdgeType(edgeId, type) {
      const e = state.edges.find((x) => x.id === edgeId);
      if (!e) return { ok: false, reason: '연결을 찾을 수 없습니다.' };
      const check = canAddEdge(state, e.from, e.to, type, edgeId);
      if (!check.ok) return { ok: false, reason: check.reason };
      commit(
        (s) => {
          const t = s.edges.find((x) => x.id === edgeId);
          if (t) t.type = type;
          if (type === 'parent_child') {
            recomputeAncestorsFrom(e.to);
            recomputeAncestorsFrom(e.from);
          }
        },
        { label: '연결 유형 변경' }
      );
      return { ok: true, reason: null };
    },
    removeEdge(edgeId) {
      return store.removeEdges([edgeId]);
    },
    removeEdges(edgeIds) {
      return commit(
        (s) => {
          const set = new Set(edgeIds);
          const removed = s.edges.filter((x) => set.has(x.id));
          s.edges = s.edges.filter((x) => !set.has(x.id));
          for (const e of removed) {
            if (e.type === 'parent_child') {
              recomputeAncestorsFrom(e.to);
              recomputeAncestorsFrom(e.from);
            }
          }
        },
        { label: '연결 삭제' }
      );
    },

    /* ---------- 캔버스 노드 ---------- */
    placeOnCanvas(itemId, x, y, meta) {
      if (!state.items[itemId]) return null;
      const dup = Object.values(state.canvas.nodes).find((n) => n.itemId === itemId);
      if (dup) {
        // 이미 올라와 있으면 새 노드를 만들지 않고 그 노드를 돌려준다(동일 itemId 참조).
        return dup;
      }
      return commit(
        (s) => {
          const id = uid('nod');
          const n = { id, itemId, x: Math.round(x), y: Math.round(y), locked: false, manual: true, collapsed: false, groupId: null };
          s.canvas.nodes[id] = n;
          return n;
        },
        { label: (meta && meta.label) || '캔버스에 노드 배치' }
      );
    },
    moveNode(nodeId, x, y, opts) {
      const o = opts || {};
      if (o.checkpoint) checkpoint('노드 이동');
      const n = state.canvas.nodes[nodeId];
      if (!n || n.locked) return false;
      n.x = Math.round(x);
      n.y = Math.round(y);
      if (o.manual !== false) n.manual = true;
      if (o.defer !== true) {
        markEdited();
        emit();
        persist();
      }
      return true;
    },
    moveNodes(moves, opts) {
      // moves: [{nodeId,x,y}] — 드래그용, checkpoint 는 한 번만
      const o = opts || {};
      if (o.checkpoint) checkpoint('노드 이동');
      for (const mv of moves) {
        const n = state.canvas.nodes[mv.nodeId];
        if (!n || n.locked) continue;
        n.x = Math.round(mv.x);
        n.y = Math.round(mv.y);
        if (o.manual !== false) n.manual = true;
      }
      if (o.defer !== true) {
        markEdited();
        emit();
        persist();
      }
    },
    setNodeLocked(nodeId, locked) {
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          if (!n) return;
          n.locked = !!locked;
        },
        { label: locked ? '위치 고정' : '위치 고정 해제' }
      );
    },
    setNodesLocked(nodeIds, locked) {
      return commit(
        (s) => {
          let n0 = 0;
          for (const id of nodeIds) {
            const n = s.canvas.nodes[id];
            if (!n) continue;
            n.locked = !!locked;
            n0 += 1;
          }
          return n0;
        },
        { label: locked ? '위치 고정' : '위치 고정 해제' }
      );
    },
    toggleNodeCollapsed(nodeId) {
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          if (!n) return;
          n.collapsed = !n.collapsed;
        },
        { label: '노드 접기/펼치기' }
      );
    },
    setNodeCollapsed(nodeId, collapsed) {
      return commit(
        (s) => {
          const n = s.canvas.nodes[nodeId];
          if (!n) return;
          n.collapsed = !!collapsed;
        },
        { label: collapsed ? '노드 접기' : '노드 펼치기' }
      );
    },
    setNodesCollapsed(nodeIds, collapsed) {
      return commit(
        (s) => {
          for (const id of nodeIds) {
            const n = s.canvas.nodes[id];
            if (n) n.collapsed = !!collapsed;
          }
        },
        { label: collapsed ? '노드 접기' : '노드 펼치기' }
      );
    },
    removeNodeFromCanvas(nodeId) {
      return this.removeNodesFromCanvas([nodeId]);
    },
    removeNodesFromCanvas(nodeIds) {
      return commit(
        (s) => {
          let n0 = 0;
          for (const nodeId of nodeIds) {
            if (!s.canvas.nodes[nodeId]) continue;
            delete s.canvas.nodes[nodeId];
            for (const g of s.canvas.groups) g.nodeIds = g.nodeIds.filter((nid) => nid !== nodeId);
            n0 += 1;
          }
          s.canvas.groups = s.canvas.groups.filter((g) => g.nodeIds.length > 0);
          return n0;
        },
        { label: '캔버스에서 노드 제거' }
      );
    },
    groupNodes(nodeIds, title) {
      const ids = nodeIds.filter((id) => state.canvas.nodes[id]);
      if (ids.length < 2) return { ok: false, reason: '그룹은 노드 2개 이상을 선택해야 만들 수 있습니다.' };
      // 이미 다른 그룹에 속한 노드는 빼고
      const fresh = ids.filter((id) => !state.canvas.nodes[id].groupId);
      if (fresh.length < 2) return { ok: false, reason: '이미 그룹에 속한 노드입니다.' };
      const g = commit(
        (s) => {
          const grp = { id: uid('grp'), title: title || `그룹 ${s.canvas.groups.length + 1}`, nodeIds: fresh.slice(), collapsed: false };
          s.canvas.groups.push(grp);
          for (const nid of fresh) s.canvas.nodes[nid].groupId = grp.id;
          return grp;
        },
        { label: '그룹화' }
      );
      return { ok: true, group: g };
    },
    ungroup(groupId) {
      return commit(
        (s) => {
          const g = s.canvas.groups.find((x) => x.id === groupId);
          if (!g) return;
          for (const nid of g.nodeIds) {
            if (s.canvas.nodes[nid]) s.canvas.nodes[nid].groupId = null;
          }
          s.canvas.groups = s.canvas.groups.filter((x) => x.id !== groupId);
        },
        { label: '그룹 해제' }
      );
    },
    toggleGroupCollapsed(groupId) {
      return commit(
        (s) => {
          const g = s.canvas.groups.find((x) => x.id === groupId);
          if (!g) return;
          g.collapsed = !g.collapsed;
        },
        { label: '그룹 접기/펼치기' }
      );
    },
    autoArrange(layout) {
      return commit(
        (s) => {
          const res = computeAutoLayout(s, layout);
          for (const [nid, pos] of Object.entries(res.moved)) {
            s.canvas.nodes[nid].x = pos.x;
            s.canvas.nodes[nid].y = pos.y;
            s.canvas.nodes[nid].manual = false;
          }
          return res;
        },
        { label: '자동 정렬' }
      );
    },
    setView(view) {
      Object.assign(state.canvas.view, view);
      emit();
      persist();
    },
    setConnectType(type) {
      if (!EDGE_TYPES[type]) return;
      state.canvas.connectType = type;
      emit();
      persist();
    },
    setSetting(key, value) {
      state.settings[key] = value;
      emit();
      persist();
    },

    /* ---------- 하위 작업 / 메모→할 일 ---------- */
    addSubtask(parentId, title, extra) {
      const t = String(title || '').trim();
      if (!t) return { ok: false, reason: '제목이 비어 있습니다.' };
      if (!state.items[parentId]) return { ok: false, reason: '상위 항목이 없습니다.' };
      return commit(
        (s) => {
          const child = blankItem(Object.assign({ title: t, source: 'subtask', category: s.items[parentId].category }, extra || {}), clock);
          s.items[child.id] = child;
          rawEdge(s, parentId, child.id, 'parent_child');
          recomputeAncestorsFrom(child.id);
          return { ok: true, item: child };
        },
        { label: '하위 작업 추가' }
      );
    },
    /**
     * P3: 하위 작업(자식 항목)을 같은 노드 안에서 순서 변경하거나 다른 노드(상위 항목)로 옮긴다.
     *  - 순서의 단일 출처는 `state.edges` 의 parent_child 엣지 순서(getChildrenIds 와 동일).
     *  - targetParentId 로 옮기고, beforeItemId 가 있으면 그 형제 바로 앞에, 없으면 맨 뒤에 둔다.
     *  - 다른 상위로 옮길 때는 원래 상위(fromParentId, 없으면 첫 상위)의 parent_child 엣지를 제거한다(다중 상위 중 나머지는 유지).
     *  - 순환(자기 자신/자기 하위로 옮기기)은 canAddEdge 가 거부한다.
     * 반환: { ok, changed, reason?, parentId }
     */
    moveSubtask(itemId, targetParentId, opts) {
      const o = opts || {};
      if (!state.items[itemId] || !state.items[targetParentId]) return { ok: false, changed: false, reason: '항목을 찾을 수 없습니다.' };
      if (itemId === targetParentId) return { ok: false, changed: false, reason: '같은 항목으로는 옮길 수 없습니다.' };
      const parents = getParentIds(state, itemId);
      const sameParent = parents.indexOf(targetParentId) !== -1;
      if (!sameParent) {
        const check = canAddEdge(state, targetParentId, itemId, 'parent_child');
        if (!check.ok) return { ok: false, changed: false, reason: check.reason };
      }
      const fromParentId = o.fromParentId && parents.indexOf(o.fromParentId) !== -1 ? o.fromParentId : sameParent ? targetParentId : parents[0] || null;
      if (o.beforeItemId === itemId) return { ok: true, changed: false, parentId: targetParentId };
      const curChildren = getChildrenIds(state, targetParentId);
      const without = curChildren.filter((cid) => cid !== itemId);
      let nextChildren;
      if (o.beforeItemId && without.indexOf(o.beforeItemId) !== -1) {
        nextChildren = [];
        for (const cid of without) {
          if (cid === o.beforeItemId) nextChildren.push(itemId);
          nextChildren.push(cid);
        }
      } else {
        nextChildren = without.concat([itemId]);
      }
      if (sameParent && nextChildren.join('|') === curChildren.join('|')) return { ok: true, changed: false, parentId: targetParentId };
      commit(
        (s) => {
          let edge = s.edges.find((e) => e.type === 'parent_child' && e.from === targetParentId && e.to === itemId) || null;
          if (!sameParent) {
            s.edges = s.edges.filter((e) => !(e.type === 'parent_child' && e.to === itemId && e.from === fromParentId && e.from !== targetParentId));
          }
          if (edge) {
            s.edges = s.edges.filter((e) => e !== edge);
          } else {
            edge = { id: uid('edg'), from: targetParentId, to: itemId, type: 'parent_child', createdAt: clock().toISOString() };
          }
          edge.from = targetParentId;
          let anchor = null;
          if (o.beforeItemId) {
            anchor = s.edges.find((e) => e.type === 'parent_child' && e.from === targetParentId && e.to === o.beforeItemId) || null;
          }
          if (anchor) {
            s.edges.splice(s.edges.indexOf(anchor), 0, edge);
          } else {
            s.edges.push(edge);
          }
          recomputeAncestorsFrom(itemId);
          recomputeAncestorsFrom(targetParentId);
          if (fromParentId && fromParentId !== targetParentId) recomputeAncestorsFrom(fromParentId);
        },
        { label: o.label || (sameParent ? '하위 작업 순서 변경' : '하위 작업 이동') }
      );
      return { ok: true, changed: true, parentId: targetParentId };
    },
    convertNoteToTask(noteId) {
      return commit(
        (s) => {
          const it = s.items[noteId];
          if (!it) return null;
          it.type = 'task';
          if (it.status === 'archived') it.status = 'todo';
          it.category = it.category === 'idea' ? 'life' : it.category;
          it.updatedAt = clock().toISOString();
          return it;
        },
        { label: '메모를 할 일로 전환' }
      );
    },

    /* ---------- 질문 / AI 알림센터 ---------- */
    addQuestion(q) {
      return commit(
        (s) => {
          return addQuestion(s, q);
        },
        { label: '질문 추가' }
      );
    },
    answerQuestion(id, answer) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.answer = answer;
          q.status = 'answered';
          q.answeredAt = clock().toISOString();
          const action = q.choiceActions && q.choiceActions[answer];
          const item = q.linkedItemId ? s.items[q.linkedItemId] : null;
          if (action && item) {
            if (action.type === 'schedule' && action.date) {
              item.dueAt = action.date;
              item.scheduledAt = action.date;
            }
            if (action.type === 'reschedule-due' && action.date) {
              item.scheduledAt = action.date;
              item.dueAt = action.date;
            }
            if (action.type === 'status' && action.status) {
              item.status = action.status;
              item.completedAt = action.status === 'done' ? clock().toISOString() : null;
              if (action.status !== 'done') item.autoDone = false;
            }
            if (action.type !== 'none') {
              item.updatedAt = clock().toISOString();
              recomputeAncestorsFrom(item.id);
            }
          }
          return q;
        },
        { label: '질문 답변' }
      );
    },
    /**
     * P4 벤토 'AI 확인 대기' 원클릭 — ‘오늘로 확정’.
     *  - bentoQuestionPrimary 로 대표 선택지(‘오늘’ 포함 선택지 → 없으면 첫 선택지)를 골라 답변 처리한다.
     *  - choiceActions 는 answerQuestion 과 같은 규칙으로 적용한다.
     *  - ‘오늘’ 선택지이고 연결된 활성 task/event 가 있으면 실행 예정일을 오늘로 당긴다.
     * 반환: { ok, answer, question } | { ok:false, reason }
     */
    confirmQuestionToday(id) {
      const q0 = state.questions.find((x) => x.id === id);
      if (!q0) return { ok: false, reason: '질문을 찾을 수 없습니다.' };
      if (q0.status !== 'open' && q0.status !== 'snoozed') return { ok: false, reason: '이미 처리된 질문입니다.' };
      const primary = bentoQuestionPrimary(q0);
      const todayStr = toDateStr(clock());
      const nowIso = clock().toISOString();
      commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.answer = primary.answer;
          q.status = 'answered';
          q.answeredAt = nowIso;
          const action = q.choiceActions && q.choiceActions[primary.answer];
          const item = q.linkedItemId ? s.items[q.linkedItemId] : null;
          if (item) {
            const allowed = item.status !== 'archived' && item.status !== 'cancelled' && item.status !== 'done';
            if (allowed && action) {
              if (action.type === 'schedule' && action.date) {
                item.dueAt = action.date;
                item.scheduledAt = action.date;
              }
              if (action.type === 'reschedule-due' && action.date) {
                item.scheduledAt = action.date;
                item.dueAt = action.date;
              }
              if (action.type === 'status' && action.status) {
                item.status = action.status;
                item.completedAt = action.status === 'done' ? nowIso : null;
                if (action.status !== 'done') item.autoDone = false;
              }
              if (action.type !== 'none') item.updatedAt = nowIso;
            }
            if (allowed && primary.isToday && (item.type === 'task' || item.type === 'event') && effectiveDueAt(item) !== todayStr) {
              item.dueAt = todayStr;
              item.scheduledAt = todayStr;
              item.updatedAt = nowIso;
            }
            if (allowed) recomputeAncestorsFrom(item.id);
          }
          return q;
        },
        { label: '질문 오늘로 확정' }
      );
      return { ok: true, answer: primary.answer, question: state.questions.find((x) => x.id === id) };
    },
    /**
     * 기기 안의 데이터만 읽어 새 질문을 만든다.
     * 이미 답했거나 다시 묻지 않기로 한 같은 조건은 반복 생성하지 않고,
     * 대기 중인 로컬 AI 질문은 최대 3개까지만 유지한다.
     */
    generateLocalQuestions(options) {
      const opts = options || {};
      const maxActive = Number.isFinite(opts.maxActive) ? opts.maxActive : 3;
      const maxNew = Number.isFinite(opts.maxNew) ? opts.maxNew : maxActive;
      const existingKeys = new Set(state.questions.map((q) => q.dedupeKey).filter(Boolean));
      const activeGenerated = state.questions.filter(
        (q) => q.source === 'local-ai' && (q.status === 'open' || q.status === 'snoozed')
      ).length;
      const capacity = Math.max(0, Math.min(maxNew, maxActive - activeGenerated));
      if (!capacity) return [];
      const selected = generateLocalQuestionCandidates(state, clock())
        .filter((q) => !existingKeys.has(q.dedupeKey))
        .slice(0, capacity);
      if (!selected.length) return [];
      return commit(
        (s) => selected.map((q) => addQuestion(s, { ...q, createdAt: clock().toISOString() })),
        { label: '로컬 AI 질문 생성' }
      );
    },
    /** mode: 1h | 3h | tomorrow | custom | archive | dismiss */
    snoozeQuestion(id, mode, customUntil) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          const now = clock();
          if (mode === '1h' || mode === '3h') {
            const mins = mode === '1h' ? 60 : 180;
            q.status = 'snoozed';
            q.snoozeUntil = new Date(now.getTime() + mins * 60000).toISOString();
          } else if (mode === 'tomorrow') {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0, 0);
            q.status = 'snoozed';
            q.snoozeUntil = d.toISOString();
          } else if (mode === 'custom') {
            q.status = 'snoozed';
            q.snoozeUntil = customUntil || new Date(now.getTime() + 3600000).toISOString();
          } else if (mode === 'archive') {
            q.status = 'archived';
            q.snoozeUntil = null;
          } else if (mode === 'dismiss') {
            q.status = 'dismissed';
            q.dismissedPermanently = true;
            q.snoozeUntil = null;
          }
        },
        { label: '질문 보류' }
      );
    },
    restoreQuestion(id) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.status = 'open';
          q.snoozeUntil = null;
        },
        { label: '질문 복원' }
      );
    },
    setRemindMode(id, mode) {
      return commit(
        (s) => {
          const q = s.questions.find((x) => x.id === id);
          if (!q) return;
          q.remindMode = mode;
        },
        { label: '알림 방식 변경' }
      );
    },
    /** 지금 울려야 하는 질문(open 이거나 snoozed 인데 snoozeUntil <= now) */
    dueQuestions(nowDate) {
      const now = nowDate || clock();
      return state.questions
        .filter((q) => {
          if (q.status === 'open') return !q.remindAt || new Date(q.remindAt).getTime() <= now.getTime();
          if (q.status === 'snoozed') return q.snoozeUntil && new Date(q.snoozeUntil).getTime() <= now.getTime();
          return false;
        })
        .sort((a, b) => (b.priority || 0) - (a.priority || 0) || String(a.createdAt).localeCompare(String(b.createdAt)));
    },
    openQuestionCount(nowDate) {
      const now = nowDate || clock();
      return state.questions.filter((q) => q.status === 'open' || q.status === 'snoozed').filter((q) => {
        if (q.status === 'open') return !q.remindAt || new Date(q.remindAt).getTime() <= now.getTime();
        return q.snoozeUntil && new Date(q.snoozeUntil).getTime() <= now.getTime();
      }).length;
    },

    /* ---------- 검색 ---------- */
    search(query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return { items: [], questions: [], notes: [] };
      const terms = q.split(/\s+/).filter(Boolean);
      const match = (it) => {
        const hay = `${it.title} ${it.memo || ''} ${CATEGORY_LABEL[it.category] || ''} ${it.rawText || ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      };
      const items = Object.values(state.items).filter(match);
      const notes = items.filter((i) => i.type === 'note');
      const questions = state.questions.filter((x) => {
        const hay = `${x.text} ${x.hint || ''} ${x.answer || ''}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      });
      return { items, notes, questions };
    },

    /* ---------- 원문 보존 ---------- */
    recordRawCapture(text, result) {
      state.rawCaptures.unshift({
        id: uid('raw'),
        text,
        at: clock().toISOString(),
        summary: result && result.summary ? result.summary : '',
      });
      if (state.rawCaptures.length > 200) state.rawCaptures.length = 200;
      persist();
    },
  };

  return store;
}

/* ------------------------------------------------------------------ */
/* IndexedDB 어댑터 (브라우저 전용; 테스트에서는 사용 안 함)            */
/* ------------------------------------------------------------------ */

export function createIndexedDbAdapter(dbName, storeName) {
  const DB = dbName || DB_NAME;
  const STORE = storeName || 'kv';
  const KEY = STORAGE_KEY;

  function open() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function tx(mode, fn) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const t = db.transaction(STORE, mode);
          const os = t.objectStore(STORE);
          const r = fn(os);
          t.oncomplete = () => {
            db.close();
            resolve(r && r.result !== undefined ? r.result : undefined);
          };
          t.onerror = () => {
            db.close();
            reject(t.error);
          };
          t.onabort = () => {
            db.close();
            reject(t.error || new Error('aborted'));
          };
        })
    );
  }

  return {
    load() {
      return tx('readonly', (os) => os.get(KEY)).catch(() => null);
    },
    save(state) {
      return tx('readwrite', (os) => os.put(state, KEY)).catch(() => null);
    },
    clear() {
      return tx('readwrite', (os) => os.delete(KEY)).catch(() => null);
    },
  };
}

export function createMemoryAdapter(initial) {
  let saved = initial || null;
  return {
    load() {
      return Promise.resolve(saved ? clone(saved) : null);
    },
    save(state) {
      saved = clone(state);
      return Promise.resolve(true);
    },
    clear() {
      saved = null;
      return Promise.resolve(true);
    },
    _peek() {
      return saved;
    },
  };
}
