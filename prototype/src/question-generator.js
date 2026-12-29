/*
 * PPLAN — 확인 알림질문 생성기
 * ---------------------------------------------------------------------------
 * 외부 API나 서버를 호출하지 않는다. 브라우저에 저장된 항목의 마감일·
 * 중요도·최근 수정 시각·프로젝트 진행 상태만 읽어, 실제 결정이 필요한
 * 작업에 대해서만 질문을 만든다. 날짜가 이미 있는 항목에는 미리 답을 정해 둘
 * 필요 없이, 부가적인 조언 질문은 생성하지 않는다.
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

function dueOf(item) {
  return item && (item.dueAt || item.scheduledAt || null);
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
export const Q_CATEGORY = { required: '필수 확인', decision: '결정 필요', suggestion: '제안' };

export function questionCategoryOf(q) {
  if (!q) return 'decision';
  if (q.category && Q_CATEGORY[q.category]) return q.category;
  const key = String(q.dedupeKey || '');
  if (key.startsWith('overdue:') || key.startsWith('due-soon:')) return 'required';
  if (key.startsWith('stale-')) return 'suggestion';
  return 'decision';
}

/**
 * 현재 상태에서 만들 수 있는 질문 후보를 우선순위순으로 반환한다.
 *  - A. 필수 확인(required · 앰버): 마감이 지났거나(missed) 곧 닥치는 중요한 미해결 작업
 *  - B. 결정 필요(decision · 라임): 사용자 판단이 있어야 진행되는 경우(중요한데 날짜가 없는 작업)
 *  - C. 제안(suggestion · 스틸블루): 멈춘 프로젝트·오래 방치된 작업 등 — 확인 필요 개수에 포함하지 않는다
 * 날짜 없음·중요도 미설정·하위 작업 없음·단순 추천만으로는 확인 필요 알림을 만들지 않는다.
 * 삭제·보관·취소·완료된 작업/프로젝트에는 질문을 만들지 않는다.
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
    if (!item || item.type !== 'task') continue;
    // 삭제·보관·취소·완료 항목은 질문하지 않는다
    if (item.status !== 'todo') continue;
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

    // A) 지난 마감(필수 확인)
    if (item.dueAt && item.dueAt < today) {
      const overdueDays = diffDays(item.dueAt, today);
      candidates.push(candidate({
        category: 'required',
        text: `마감이 ${overdueDays}일 지났는데, 오늘 처리할까요?`,
        hint: `마감일 ${item.dueAt}`,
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

    // 하위 작업으로 소속된 항목(프로젝트 하위)은 개별 질문을 만들지 않는다
    if (parentChildIds.has(item.id)) continue;

    // A) 마감 임박 — 중요한 작업이 오늘·내일 마감인 경우
    if (item.important && item.dueAt && (item.dueAt === today || item.dueAt === tomorrow)) {
      candidates.push(candidate({
        category: 'required',
        text: item.dueAt === today ? '오늘 마감인 중요한 작업이에요. 지금 처리할까요?' : '내일 마감인 중요한 작업이에요. 준비할까요?',
        hint: `마감일 ${item.dueAt}`,
        choices: ['오늘 하기로 옮기기', '내일로 마감 미루기'],
        choiceActions: {
          '오늘 하기로 옮기기': { type: 'schedule', date: today },
          '내일로 마감 미루기': { type: 'reschedule-due', date: tomorrow },
        },
        linkedItemId: item.id,
        dedupeKey: `due-soon:${item.id}:${item.dueAt}`,
        reason: '마감 임박',
        priority: 90,
      }));
      continue;
    }

    // B) 중요한데 날짜가 없는 항목 — 날짜를 반드시 정해야 진행된다
    if (item.important && !dueOf(item) && !isProject) {
      const monday = nextMondayStr(today);
      candidates.push(candidate({
        category: 'decision',
        text: '중요한 할 일인데 날짜가 없어요. 언제 할까요?',
        hint: '날짜를 정하면 오늘·예정에 자동으로 들어가요.',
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

    // C) 오랫동안 움직임이 없는 프로젝트 — 제안(확인 필요 개수에 미포함)
    if (isProject && staleDays !== null && staleDays >= 7) {
      const leaves = descendants.filter((id) => !(children[id] || []).length);
      const countable = leaves.filter((id) => !['optional', 'archived', 'cancelled'].includes(state.items[id].status));
      const done = countable.filter((id) => state.items[id].status === 'done').length;
      if (countable.length && done < countable.length) {
        candidates.push(candidate({
          category: 'suggestion',
          text: `프로젝트가 ${staleDays}일째 멈춰 있어요. 다음 단계를 정해볼까요?`,
          hint: `진행률 ${done}/${countable.length}`,
          choices: ['오늘 다음 단계 정하기', '선택으로 보류하기', '그대로 두기'],
          choiceActions: {
            '오늘 다음 단계 정하기': { type: 'schedule', date: today },
            '선택으로 보류하기': { type: 'status', status: 'optional' },
            '그대로 두기': { type: 'none' },
          },
          linkedItemId: item.id,
          dedupeKey: `stale-project:${item.id}:${lastTouched}`,
          reason: '멈춘 프로젝트 제안',
          priority: 35 + Math.min(staleDays, 15),
        }));
        continue;
      }
    }

    // C) 날짜 없이 오래 방치된 일반 할 일 — 제안(확인 필요 개수에 미포함)
    if (!isProject && !dueOf(item) && staleDays !== null && staleDays >= 14) {
      candidates.push(candidate({
        category: 'suggestion',
        text: `${staleDays}일째 날짜 없이 남아 있어요. 정리해볼까요?`,
        hint: '',
        choices: ['오늘 하기', '선택으로 보류하기', '보관하기'],
        choiceActions: {
          '오늘 하기': { type: 'schedule', date: today },
          '선택으로 보류하기': { type: 'status', status: 'optional' },
          '보관하기': { type: 'status', status: 'archived' },
        },
        linkedItemId: item.id,
        dedupeKey: `stale-undated:${item.id}:${lastTouched}`,
        reason: '오래된 미정 항목 제안',
        priority: 30 + Math.min(staleDays, 10),
      }));
    }
  }

  return candidates.sort((a, b) => b.priority - a.priority || a.text.localeCompare(b.text, 'ko'));
}
