/*
 * PPLAN — 로컬 AI 질문 생성기
 * ---------------------------------------------------------------------------
 * 외부 API나 서버를 호출하지 않는다. 브라우저에 저장된 항목의 마감일·예정일·
 * 중요도·최근 수정 시각·프로젝트 진행 상태만 읽어, 지금 결정하면 좋은 질문을
 * 규칙 기반으로 만든다. 데이터는 기기 밖으로 나가지 않는다.
 */

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

function toDateStr(d) {
  const dt = d instanceof Date ? d : new Date(d);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function parseDateStr(s) {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

function addDaysStr(dateStr, days) {
  const d = parseDateStr(dateStr) || new Date();
  d.setDate(d.getDate() + days);
  return toDateStr(d);
}

function diffDays(fromStr, toStr) {
  const a = parseDateStr(fromStr);
  const b = parseDateStr(toStr);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function nextMondayStr(today) {
  const d = parseDateStr(today) || new Date();
  const dow = d.getDay();
  const diff = dow === 1 ? 7 : (8 - dow) % 7 || 7;
  return addDaysStr(today, diff);
}

function updatedDate(item) {
  const raw = item && (item.updatedAt || item.createdAt);
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : toDateStr(d);
}

function childrenMap(state) {
  const map = {};
  for (const edge of state.edges || []) {
    if (edge.type !== 'parent_child') continue;
    if (!state.items[edge.from] || !state.items[edge.to]) continue;
    if (!map[edge.from]) map[edge.from] = [];
    map[edge.from].push(edge.to);
  }
  return map;
}

function descendantIds(children, rootId) {
  const out = [];
  const seen = new Set();
  const queue = [...(children[rootId] || [])];
  while (queue.length) {
    const id = queue.shift();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    queue.push(...(children[id] || []));
  }
  return out;
}

function candidate(base) {
  return {
    source: 'local-ai',
    remindMode: 'inapp',
    ...base,
  };
}

/**
 * 현재 상태에서 만들 수 있는 질문 후보를 우선순위순으로 반환한다.
 * 같은 항목에는 가장 중요한 질문 하나만 만든다.
 */
export function generateLocalQuestionCandidates(state, nowDate) {
  if (!state || !state.items) return [];
  const now = nowDate instanceof Date ? nowDate : new Date(nowDate || Date.now());
  const today = toDateStr(now);
  const tomorrow = addDaysStr(today, 1);
  const children = childrenMap(state);
  const parentChildIds = new Set(Object.values(children).reduce((all, ids) => all.concat(ids), []));
  const candidates = [];

  for (const item of Object.values(state.items)) {
    if (!item || item.type !== 'task' || item.status !== 'todo') continue;
    const title = item.title || '제목 없음';
    const childIds = children[item.id] || [];
    const descendants = descendantIds(children, item.id);
    const isProject = childIds.length > 0;
    const lastTouched = [item, ...descendants.map((id) => state.items[id])]
      .map(updatedDate)
      .filter(Boolean)
      .sort()
      .pop();
    const staleDays = lastTouched ? diffDays(lastTouched, today) : null;

    // 1) 지난 마감: 가장 먼저 결정해야 한다.
    if (item.dueAt && item.dueAt < today) {
      const overdueDays = diffDays(item.dueAt, today);
      candidates.push(candidate({
        text: `‘${title}’의 마감이 ${overdueDays}일 지났어요. 어떻게 할까요?`,
        hint: `마감일은 ${item.dueAt}입니다. 선택하면 항목에 바로 반영돼요.`,
        choices: ['오늘 하기로 옮기기', '내일로 마감 미루기', '완료로 표시'],
        choiceActions: {
          '오늘 하기로 옮기기': { type: 'schedule', date: today },
          '내일로 마감 미루기': { type: 'reschedule-due', date: tomorrow },
          '완료로 표시': { type: 'status', status: 'done' },
        },
        linkedItemId: item.id,
        dedupeKey: `overdue:${item.id}:${item.dueAt}`,
        reason: '지난 마감 감지',
        priority: 100 + Math.min(overdueDays, 30) + (item.important ? 10 : 0),
      }));
      continue;
    }

    // 2) 마감이 가까운데 실행 예정일이 없거나 마감보다 늦다.
    if (item.dueAt) {
      const daysLeft = diffDays(today, item.dueAt);
      const needsSchedule = !item.scheduledAt || item.scheduledAt > item.dueAt;
      if (daysLeft >= 0 && daysLeft <= 3 && needsSchedule) {
        const choices = [];
        const choiceActions = {};
        const addChoice = (label, action) => {
          if (!choices.includes(label)) {
            choices.push(label);
            choiceActions[label] = action;
          }
        };
        addChoice('오늘 하기', { type: 'schedule', date: today });
        if (daysLeft > 0) addChoice('내일 하기', { type: 'schedule', date: tomorrow });
        if (daysLeft > 1) addChoice('마감 전날 하기', { type: 'schedule', date: addDaysStr(item.dueAt, -1) });
        if (daysLeft === 0) {
          addChoice('내일로 마감 미루기', { type: 'reschedule-due', date: tomorrow });
          addChoice('완료로 표시', { type: 'status', status: 'done' });
        }
        candidates.push(candidate({
          text: daysLeft === 0
            ? `‘${title}’은 오늘이 마감이에요. 언제 할까요?`
            : `‘${title}’의 마감이 ${daysLeft}일 남았어요. 언제 할까요?`,
          hint: `마감일은 ${item.dueAt}이고, 실행 예정일이 아직 정해지지 않았어요.`,
          choices,
          choiceActions,
          linkedItemId: item.id,
          dedupeKey: `due-soon:${item.id}:${item.dueAt}:${item.scheduledAt || 'none'}`,
          reason: '가까운 마감 감지',
          priority: 90 - daysLeft + (item.important ? 5 : 0),
        }));
        continue;
      }
    }

    // 하위 작업은 상위 프로젝트 질문과 중복되지 않도록 마감 관련 질문만 만든다.
    if (parentChildIds.has(item.id)) continue;

    // 3) 중요한데 날짜가 없는 항목.
    if (item.important && !item.scheduledAt && !item.dueAt) {
      const monday = nextMondayStr(today);
      candidates.push(candidate({
        text: `중요 표시한 ‘${title}’은 언제 시작할까요?`,
        hint: '중요 표시가 있지만 실행 예정일과 마감일이 모두 비어 있어요.',
        choices: ['오늘 시작', '내일 시작', '다음 주 월요일 시작'],
        choiceActions: {
          '오늘 시작': { type: 'schedule', date: today },
          '내일 시작': { type: 'schedule', date: tomorrow },
          '다음 주 월요일 시작': { type: 'schedule', date: monday },
        },
        linkedItemId: item.id,
        dedupeKey: `important-undated:${item.id}:${lastTouched || 'unknown'}`,
        reason: '날짜 없는 중요 항목 감지',
        priority: 70,
      }));
      continue;
    }

    // 4) 오랫동안 움직임이 없는 프로젝트.
    if (isProject && staleDays !== null && staleDays >= 7) {
      const leaves = descendants.filter((id) => !(children[id] || []).length);
      const countable = leaves.filter((id) => !['optional', 'archived', 'cancelled'].includes(state.items[id].status));
      const done = countable.filter((id) => state.items[id].status === 'done').length;
      if (countable.length && done < countable.length) {
        candidates.push(candidate({
          text: `‘${title}’ 프로젝트가 ${staleDays}일째 멈춰 있어요. 다음 단계를 정할까요?`,
          hint: `진행률은 ${done}/${countable.length}이고, 마지막 수정은 ${lastTouched}입니다.`,
          choices: ['오늘 다음 단계 정하기', '선택으로 보류하기', '그대로 두기'],
          choiceActions: {
            '오늘 다음 단계 정하기': { type: 'schedule', date: today },
            '선택으로 보류하기': { type: 'status', status: 'optional' },
            '그대로 두기': { type: 'none' },
          },
          linkedItemId: item.id,
          dedupeKey: `stale-project:${item.id}:${lastTouched}`,
          reason: '멈춘 프로젝트 감지',
          priority: 60 + Math.min(staleDays, 20),
        }));
        continue;
      }
    }

    // 5) 날짜 없이 오래 방치된 일반 할 일.
    if (!isProject && !item.scheduledAt && !item.dueAt && staleDays !== null && staleDays >= 14) {
      candidates.push(candidate({
        text: `‘${title}’은 ${staleDays}일째 날짜 없이 남아 있어요. 어떻게 할까요?`,
        hint: `마지막 수정은 ${lastTouched}입니다.`,
        choices: ['오늘 하기', '선택으로 보류하기', '보관하기'],
        choiceActions: {
          '오늘 하기': { type: 'schedule', date: today },
          '선택으로 보류하기': { type: 'status', status: 'optional' },
          '보관하기': { type: 'status', status: 'archived' },
        },
        linkedItemId: item.id,
        dedupeKey: `stale-undated:${item.id}:${lastTouched}`,
        reason: '오래된 미정 항목 감지',
        priority: 50 + Math.min(staleDays, 20),
      }));
    }
  }

  return candidates.sort((a, b) => b.priority - a.priority || a.text.localeCompare(b.text, 'ko'));
}
