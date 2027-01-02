/*
 * PPLAN (피플랜) — 한국어 자연어 입력 엔진 (규칙 기반 시뮬레이션)
 * (Life OS v3.0 프로토타입의 규칙 기반 엔진 계승)
 * ---------------------------------------------------------------------------
 * ⚠️ 실제 LLM 이 아니다. 정규식·사전·규칙만으로 동작하는 "시뮬레이션"이며,
 *    LLM 어댑터(LLMAdapter)를 끼워 넣을 수 있는 경계를 남겨 두었다.
 *    - parseKoreanInput(text, ctx)  → 의도(intent) 목록으로 구조화 (순수 함수)
 *    - applyParsedInput(store, text, now) → store 에 반영 (부수효과)
 *    - LLMAdapter 인터페이스: parse(text, ctx) → 같은 형태의 결과를 반환하면 교체 가능
 */

import {
  toDateStr,
  addDaysStr,
  mondayOf,
  weekRange,
  monthEnd,
  parseDateStr,
  uid,
  EDGE_TYPES,
  getProgress,
  duePeriodLabel,
} from './store.js?v=r17-20270102b';

export const NLP_ENGINE = 'rule-based-simulation';
export const NLP_NOTICE = '규칙 기반 시뮬레이션(실제 LLM 아님) — 정규식·사전으로만 해석합니다.';

/* --------------------------------- helpers -------------------------------- */

function squeeze(s) {
  return String(s || '').replace(/\s+/g, ' ').trim();
}

const INTERJECTION_RE = /^(?:(?:아{1,3}|어{1,3}|음{1,3}|참|아\s*맞다|아\s*맞네|맞다|저기|그러니까|그건\s*그렇고|일단)(?=[\s,!.~…]|$)[\s,!.~…]*)+/;

function stripInterjection(s) {
  return squeeze(String(s || '').replace(INTERJECTION_RE, ''));
}

export function splitSentences(text) {
  return String(text || '')
    .split(/[.!?。！？\n]+/)
    .map((s) => squeeze(s))
    .filter(Boolean);
}

export function splitClauses(sentence) {
  // "하고 / 그리고 / , / · / 및 / 또" 로 절 분리 (공백 있는 '하고' 만: 단어 내부 '하고' 보호)
  const parts = String(sentence || '')
    .split(/\s+하고\s+|\s*,\s*|\s+그리고\s+|\s+·\s+|\s+및\s+|\s+또\s+|\s+\/\s+/)
    .map((s) => squeeze(s))
    .filter(Boolean);
  return parts.length ? parts : [squeeze(sentence)];
}

const WEEKDAYS = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6, 일: 0 };

function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

function upcomingWeekday(today, target) {
  const base = parseDateStr(today) || new Date();
  const diff = (target - base.getDay() + 7) % 7;
  return addDaysStr(today, diff);
}

function weekdayInWeek(today, weekOffset, target) {
  const mon = addDaysStr(mondayOf(today), weekOffset * 7);
  const off = target === 0 ? 6 : target - 1; // 월요일=0 … 일요일=6
  return addDaysStr(mon, off);
}

function dateInMonth(today, monthOffset, day) {
  const base = parseDateStr(today) || new Date();
  const d = new Date(base.getFullYear(), base.getMonth() + monthOffset, 1);
  const dd = Math.min(Math.max(1, day), daysInMonth(d.getFullYear(), d.getMonth() + 1));
  d.setDate(dd);
  return toDateStr(d);
}

function nextMonthlyDay(today, day) {
  const thisMonth = dateInMonth(today, 0, day);
  if (thisMonth >= today) return thisMonth;
  return dateInMonth(today, 1, day);
}

function monthDayWithRollover(today, m, d) {
  const base = parseDateStr(today) || new Date();
  const y = base.getFullYear();
  const mk = (yy) => `${yy}-${String(m).padStart(2, '0')}-${String(Math.min(d, daysInMonth(yy, m))).padStart(2, '0')}`;
  let out = mk(y);
  if (out < today) out = mk(y + 1);
  return out;
}

/**
 * 날짜 표현 파싱 (한국어, 로컬 규칙 기반 — AI 토큰 없음).
 * 반환: { dateStr, matched, time, hasDate, bound: 'due'|'start'|null, recurrence: 'daily'|'weekly'|'monthly'|null }
 *  - 구체적·긴 표현을 먼저 해석한다(매주 월요일 → 다음 주 월요일 → 이번 주 → 오늘 순).
 *  - '오늘의집'·'연말정산'처럼 다른 단어의 일부인 경우 날짜로 오인하지 않는다.
 *  - '~부터'는 시작일(bound='start'), '~까지/내로/안에/중으로'는 마감일(bound='due')로 구분한다.
 */
export function parseWhen(text, todayStr) {
  const today = todayStr || toDateStr(new Date());
  const src = String(text || '');
  let dateStr = null;
  let matched = '';
  let recurrence = null;
  let bound = null;
  let period = null; // 'week' | 'month' | 'year' — 특정일이 아니라 '그 기간 안에' 끝낼 일

  const rules = [
    // 반복 일정 (가장 먼저 — '매주 월요일'을 일반 월요일로 오인하지 않는다)
    { re: /(?:매주|매\s*주)\s*(월|화|수|목|금|토|일)\s*(?:요일|욜)/, fn: (m) => { recurrence = 'weekly'; return upcomingWeekday(today, WEEKDAYS[m[1]]); } },
    { re: /(?:매월|매\s*달|매달)\s*(\d{1,2})\s*일/, fn: (m) => { recurrence = 'monthly'; return nextMonthlyDay(today, Number(m[1])); } },
    { re: /매일/, fn: () => { recurrence = 'daily'; return today; } },
    // 명시적 연도
    { re: /(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/, fn: (m) => `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}` },
    // 이번 주 내로/안에/까지 → 이번 주 마지막 날(일요일)
    { re: /(?:이번\s*주\s*(?:내로|안에|내|까지|중으로)|이번주\s*(?:내로|안에|내|까지)|금주\s*(?:내로|안에|까지))/, fn: () => weekRange(today).end, bound: 'due', period: 'week' },
    // 다음 주 안에/까지 → 다음 주 일요일(단독 '다음 주' 월요일 규칙보다 먼저)
    { re: /(?:다음\s*주|다음주|담\s*주|담주|차주)\s*(?:내로|안에|내(?!일)|까지|중으로|중(?=$|[\s,.]))/, fn: () => addDaysStr(weekRange(today).end, 7), bound: 'due', period: 'week' },
    // 다음 주 + 요일 → 다음 주의 그 요일
    { re: /(?:다음\s*주|다음주|담\s*주|담주|차주)\s*(?:에\s*)?(월|화|수|목|금|토|일)\s*(?:요일|욜)?/, fn: (m) => weekdayInWeek(today, 1, WEEKDAYS[m[1]]) },
    { re: /(?:다음\s*주|다음주|담\s*주|담주|차주)/, fn: () => addDaysStr(mondayOf(today), 7) },
    // 이번 주 + 요일 → 이번 주의 그 요일
    { re: /(?:이번\s*주|이번주|금주)\s*(?:에\s*)?(월|화|수|목|금|토|일)\s*(?:요일|욜)?/, fn: (m) => weekdayInWeek(today, 0, WEEKDAYS[m[1]]) },
    // 다음 달 / 이번 달
    { re: /(?:다음\s*달|다음달|담\s*달|담달)\s*(\d{1,2})\s*일/, fn: (m) => dateInMonth(today, 1, Number(m[1])) },
    { re: /(?:다음\s*달|다음달|담\s*달|담달)/, fn: () => dateInMonth(today, 1, 1) },
    { re: /(?:이번\s*달|이번달|이번\s*월)\s*(\d{1,2})\s*일/, fn: (m) => dateInMonth(today, 0, Number(m[1])) },
    // 이번 달 안에/까지 · 월말
    { re: /(?:이번\s*달\s*(?:안에|내로|까지|중으로)|이번달\s*(?:안에|내로|까지)|이번\s*달까지|월말|월\s*말)/, fn: () => monthEnd(today), bound: 'due', period: 'month' },
    // 올해 안에/까지 · 연말까지 ('연말정산'은 '연말까지'가 아니므로 매칭되지 않는다)
    { re: /(?:올해\s*(?:안에|내로|까지)|올해까지|연말까지)/, fn: () => `${today.slice(0, 4)}-12-31`, bound: 'due', period: 'year' },
    // 상대 날짜
    { re: /(\d{1,2})\s*일\s*(?:뒤|후)/, fn: (m) => addDaysStr(today, Number(m[1])) },
    { re: /(\d{1,2})\s*주\s*(?:뒤|후)/, fn: (m) => addDaysStr(today, Number(m[1]) * 7) },
    { re: /(\d{1,2})\s*개월\s*(?:뒤|후)/, fn: (m) => dateInMonth(today, Number(m[1]), (parseDateStr(today) || new Date()).getDate()) },
    // M월 D일 · M/D (연도 넘김 보정)
    { re: /(\d{1,2})\s*월\s*(\d{1,2})\s*일/, fn: (m) => monthDayWithRollover(today, Number(m[1]), Number(m[2])) },
    { re: /(?<!\d)(\d{1,2})\s*\/\s*(\d{1,2})(?!\d)/, fn: (m) => monthDayWithRollover(today, Number(m[1]), Number(m[2])) },
    // 오늘/내일/모레/글피 — '오늘의집' 같은 단어 일부는 제외
    { re: /글피/, fn: () => addDaysStr(today, 3) },
    { re: /모레/, fn: () => addDaysStr(today, 2) },
    { re: /내일/, fn: () => addDaysStr(today, 1) },
    { re: /낼(?=$|[\s,.]|까지|은|는|에|도|부터)/, fn: () => addDaysStr(today, 1) },
    { re: /오늘(?!의|날)/, fn: () => today },
    // 주말
    {
      re: /주말/,
      fn: () => {
        const w = weekRange(today);
        const thisSat = addDaysStr(w.start, 5);
        return thisSat >= today ? thisSat : addDaysStr(thisSat, 7);
      },
    },
    // 일반 요일(요일/욜) — 오늘 포함 가장 가까운 해당 요일
    { re: /(월|화|수|목|금|토|일)\s*(?:요일|욜)/, fn: (m) => upcomingWeekday(today, WEEKDAYS[m[1]]) },
    // 이번 주(단독) → 이번 주 마지막 날 (오늘로 임의 지정하지 않는다)
    { re: /(?:이번\s*주|이번주|금주)/, fn: () => weekRange(today).end, period: 'week' },
  ];

  for (const p of rules) {
    const m = p.re.exec(src);
    if (!m) continue;
    dateStr = p.fn(m);
    matched = m[0];
    if (p.bound && !recurrence) bound = p.bound;
    if (p.period && !recurrence) period = p.period;
    if (!recurrence) {
      // 날짜 표현 뒤의 '까지/부터/중으로/내로/안에'를 같은 표현으로 묶는다
      const restAfter = src.slice(m.index + m[0].length);
      const after = /^(\s*)(까지(?:는|도)?|부터(?:는|도)?|중으로|내로|안에)/.exec(restAfter);
      if (after) {
        bound = /^부터/.test(after[2]) ? 'start' : 'due';
        matched = src.slice(m.index, m.index + m[0].length + after[0].length);
      }
    }
    break;
  }
  if (dateStr && !recurrence && !bound) bound = 'due';

  // 시간 표현 (알림 시점 등에 사용)
  let time = null;
  const tm = /(오전|오후|아침|점심|저녁|밤)?\s*(\d{1,2})\s*시(?:\s*(반|\d{1,2})\s*분)?/.exec(src);
  if (tm) {
    let hh = Number(tm[2]);
    const period = tm[1];
    if ((period === '오후' || period === '저녁' || period === '밤') && hh < 12) hh += 12;
    if (period === '점심' && hh < 12) hh = hh === 12 ? 12 : hh + 12;
    let mm = 0;
    if (tm[3] === '반') mm = 30;
    else if (tm[3]) mm = Number(tm[3]);
    if (hh >= 0 && hh < 24 && mm >= 0 && mm < 60) time = { hh, mm, matched: tm[0] };
  }

  return { dateStr, matched, time, hasDate: !!dateStr, bound: recurrence ? null : bound, period: recurrence || bound === 'start' ? null : period, recurrence };
}

function isoWithTime(dateStr, hh, mm) {
  const d = parseDateStr(dateStr) || new Date();
  d.setHours(hh || 9, mm || 0, 0, 0);
  return d.toISOString();
}

/* ------------------------------- intent rules ----------------------------- */

export function isWeekQuery(clause) {
  const s = squeeze(clause);
  // 주의: "담주에 홈택스 확인해야" 같은 일반 할 일 입력을 조회로 오인하지 않도록 질문 형태만 잡는다.
  if (/(이번\s*주|이번주|금주|다음\s*주|다음주|담주).*(뭐|무엇|뭐야|할\s*일|일정|있어|있나|있나요|어때|보여줘|알려줘)/.test(s)) return true;
  if (/^(오늘|내일|낼|모레)\s*(은|는)?\s*(뭐|무엇).*(해야|할|있어|일정)/.test(s)) return true;
  if (/뭐\s*해야\s*(하지|돼|됨|해|할까)/.test(s)) return true;
  if (/할\s*일\s*(뭐|알려|보여|있어)/.test(s)) return true;
  return false;
}

export function isNoteSearch(clause) {
  const s = squeeze(clause);
  if (/(아까|방금|전에|조금\s*전에|어제|메모|적어둔|적은|기록).*(보여|찾아|검색|알려)/.test(s)) return true;
  if (/(메모|아이디어|기록|적어둔).*(보여줘|찾아줘|검색해|검색|알려줘)/.test(s)) return true;
  return false;
}

const NOTE_STOP_WORDS = new Set([
  '아까', '방금', '전에', '조금', '어제', '적은', '적어둔', '적어놓은', '메모', '보여줘', '보여', '찾아줘', '찾아',
  '검색해줘', '검색', '알려줘', '알려', '해줘', '줘', '좀', '그', '내가', '관련', '것', '거', '내용', '으로', '에서',
  '을', '를', '이', '가', '은', '는', '도', '만', '와', '과', '때', '메모한', '적어둔거', '보기',
]);

// 단어 토큰 단위로만 불용어를 제거한다 ('디자인' 안의 '이' 같은 글자가 지워지지 않도록)
export function extractNoteTerms(clause) {
  const toks = squeeze(clause)
    .split(/\s+/)
    .map((t) => t.replace(/^[.~,!?]+|[.~,!?]+$/g, ''))
    .filter(Boolean);
  const kept = toks.filter((t) => !NOTE_STOP_WORDS.has(t));
  return squeeze(kept.join(' '));
}

const COMPLETE_SUFFIX = /(샀어|샀다|샀어요|샀습니다|샀음|완료했어요|완료했어|완료했다|완료|끝냈어요|끝냈어|끝났어|다\s*했어요|다\s*했어|했어요|했어|했다|체크해줘|체크했어|체크)\s*[.!~]*$/;

export function isComplete(clause) {
  const s = squeeze(clause);
  if (/(해야|할\s*거|하려|할\s*예정|할게|할래)/.test(s)) return false;
  if (/(안\s|아직|못\s|안\s*했|안\s*샀)/.test(s)) return false;
  return COMPLETE_SUFFIX.test(s);
}

const RESCHEDULE_VERB = /(미뤄줘|미뤄|미루|옮겨줘|옮겨|변경해줘|변경|바꿔줘|바꿔|당겨줘|당겨)\s*[.!~]*$/;
export function isReschedule(clause) {
  const s = squeeze(clause);
  if (!RESCHEDULE_VERB.test(s)) return false;
  const w = parseWhen(s);
  return w.hasDate;
}

export function isDelete(clause) {
  const s = squeeze(clause);
  if (/(지워줘|지워|지우|삭제해줘|삭제해|삭제|빼줘|없애줘|없애)/.test(s) && !/(해야|할\s*거)/.test(s)) return true;
  return false;
}

const NON_URGENT_RE = /(?:은|는|이|가)?\s*(?:급한\s*거\s*아니야|급한\s*거\s*아니에요|급하지\s*않아|급하지\s*않아요|천천히\s*해|나중에\s*해|급한\s*건\s*아니야)/;
const URGENT_RE = /(?:꼭|중요해|중요한|급해|급한데|빨리)/;

function stripTopicParticle(s) {
  return squeeze(s).replace(/(은|는|이|가|도|만|까지|부터|에서|에게)\s*$/, '').trim();
}

function cleanTaskTitle(s) {
  let t = squeeze(s);
  t = t.replace(/^[-–•·]\s*/, '');
  t = t.replace(/^(에|에서|부터|으로|로|은|는|이|가)\s+/, '');
  t = t.replace(/(해야\s*(?:돼|해|함|지|겠어|겠다|요)?|해야지|해야\s*해|해야\s*돼|할\s*거야|할\s*것|할게|할래|하기|하자|하기로|예정|필요해|있어야\s*해|있음|해줘|해주세요|해)\s*$/, '');
  t = stripTopicParticle(t);
  t = t.replace(/[\s,.:;~!?]+$/, '').trim();
  return t;
}

export function guessCategory(text) {
  const s = String(text || '');
  if (/(사기|사야|사줘|장보기|장봐|떨어짐|다\s*떨어|없어|부족|쌀|계란|우유|김치|두부|마트|장바구니)/.test(s)) return 'shopping';
  if (/(홈택스|신청|서류|납부|예약|전입신고|정산|행정|비자|여권|보험|세금)/.test(s)) return 'admin';
  if (/(병원|약(?!속)|운동(?!화)|건강|치과|검진|산책|잠|수면)/.test(s)) return 'health';
  if (/(회의|보고|발표|기획|출시|개발|코드|버그|디자인|프로토타입|문서|작성|배포|마감)/.test(s)) return 'work';
  if (/(공부|책|강의|시험|과제|복습)/.test(s)) return 'study';
  if (/(생일|약속|모임|파티|여행)/.test(s)) return 'life';
  return 'life';
}

export function normalizeTitle(s) {
  return squeeze(String(s || '').toLowerCase().replace(/[\s,.:;~!?'"()[\]]/g, ''));
}

export function findSimilarItems(state, title) {
  const nt = normalizeTitle(title);
  if (!nt) return [];
  const out = [];
  for (const it of Object.values(state.items)) {
    if (it.status === 'cancelled') continue;
    const t = normalizeTitle(it.title);
    if (!t) continue;
    if (t === nt || t.includes(nt) || nt.includes(t)) out.push(it);
  }
  return out;
}

const COMPLETE_STOP = /(샀어|샀다|샀어요|샀습니다|샀음|완료했어요|완료했어|완료했다|완료|끝냈어요|끝냈어|끝났어|다\s*했어요|다\s*했어|했어요|했어|했다|체크해줘|체크했어|체크|을|를|이|가|은|는|도|만)\s*/g;

export function extractTarget(clause, verbRe) {
  let s = squeeze(clause);
  s = s.replace(verbRe, '');
  const w = parseWhen(s);
  if (w.matched) s = s.replace(w.matched, ' ');
  if (w.time) s = s.replace(w.time.matched, ' ');
  s = s.replace(/(으로|로|에|까지|부터)\s*$/g, '');
  s = squeeze(s.replace(COMPLETE_STOP, ' '));
  s = stripTopicParticle(s);
  return squeeze(s);
}

/* ------------------------------- parse main ------------------------------- */

/**
 * @param {string} text
 * @param {{today?: string, now?: Date, state?: object}} ctx
 */
export function parseKoreanInput(text, ctx) {
  const c = ctx || {};
  const now = c.now || new Date();
  const today = c.today || toDateStr(now);
  const state = c.state || { items: {}, edges: [], questions: [] };
  const original = String(text || '');
  const intents = [];

  const sentences = splitSentences(original);
  for (const sentence of sentences) {
    const s0 = stripInterjection(sentence);
    if (!s0) continue;
    const clauses = splitClauses(s0);
    for (const clause of clauses) {
      intents.push(parseClause(clause, { today, now, state, original }));
    }
  }
  if (!intents.length) intents.push({ kind: 'unknown', raw: original });
  return { engine: NLP_ENGINE, original, today, intents };
}

function parseClause(clause, ctx) {
  const { today, state } = ctx;

  // 1) 이번 주 / 오늘 뭐 해야 하지? → 조회
  if (isWeekQuery(clause)) {
    const w = parseWhen(clause, today);
    let range;
    if (/^(오늘|내일|낼|모레)/.test(clause) || (/오늘/.test(clause) && !/이번\s*주|이번주|다음\s*주|담주/.test(clause))) {
      range = { kind: 'day', start: w.dateStr || today, end: w.dateStr || today };
    } else if (/다음\s*주|다음주|담주/.test(clause)) {
      const r = weekRange(addDaysStr(mondayOf(today), 7));
      range = { kind: 'week', start: r.start, end: r.end };
    } else {
      const r = weekRange(today);
      range = { kind: 'week', start: r.start, end: r.end };
    }
    return { kind: 'query', range, raw: clause, label: `${range.start} ~ ${range.end} 할 일` };
  }

  // 2) 아까 적은 디자인 아이디어 보여줘 → 메모 검색
  if (isNoteSearch(clause) && !isComplete(clause)) {
    const terms = extractNoteTerms(clause);
    return { kind: 'searchNotes', terms, raw: clause };
  }

  // 3) 쌀 샀어 → 완료
  if (isComplete(clause)) {
    const target = extractTarget(clause, COMPLETE_SUFFIX);
    return { kind: 'complete', target, raw: clause };
  }

  // 4) 지도 오류 내일로 미뤄줘 → 실행 예정일 변경
  if (isReschedule(clause)) {
    const w = parseWhen(clause, today);
    const target = extractTarget(clause, RESCHEDULE_VERB);
    let field = 'scheduledAt';
    if (/마감/.test(clause)) field = 'dueAt';
    else if (/알림|알려|리마인드/.test(clause)) field = 'remindAt';
    return {
      kind: 'reschedule',
      target: squeeze(target.replace(/날짜|일정|예정일|기한/g, '')).trim(),
      field,
      scheduledAt: w.dateStr,
      time: w.time,
      raw: clause,
    };
  }

  // 5) 삭제 (확인 모달 필수)
  if (isDelete(clause)) {
    const target = extractTarget(clause, /(지워줘|지워|지우|삭제해줘|삭제해|삭제|빼줘|없애줘|없애)\s*[.!~]*$/);
    return { kind: 'delete', target, raw: clause, needsConfirm: true, confirmReason: 'delete' };
  }

  // 6) 추가 (할 일 / 장보기 / 메모)
  const w = parseWhen(clause, today);

  // 메모?
  if (/(메모(?!\s*보여)|적어둬|적어놔|기록해둬|기록해놔)/.test(clause) || /^메모[:\-]/.test(clause)) {
    let title = cleanTaskTitle(
      clause
        .replace(/(메모해줘|메모해|메모해둬|적어둬|적어놔|기록해둬|기록해놔|메모)\s*[.!~]*$/g, '')
        .replace(/^메모[:\-]\s*/g, '')
        .replace(w.matched || '____', '')
    );
    if (!title) title = squeeze(clause);
    return { kind: 'add', itemType: 'note', title, category: 'idea', important: false, status: 'todo', scheduledAt: null, dueAt: null, remindAt: null, raw: clause };
  }

  let working = clause;
  let important = false;
  const memoBits = [];
  let status = 'todo';

  if (NON_URGENT_RE.test(working)) {
    working = working.replace(NON_URGENT_RE, ' ');
    important = false;
    memoBits.push('급하지 않음(사용자 언급)');
  }
  if (URGENT_RE.test(working) && !NON_URGENT_RE.test(clause)) {
    important = true;
    working = working.replace(URGENT_RE, ' ');
  }

  // 장보기: "쌀 떨어짐" → "쌀 사기"
  let category = guessCategory(clause);
  let title = '';
  const dropMatch = /^(.+?)\s*(?:이|가|은|는|도)?\s*(?:다\s*)?(떨어짐|떨어졌어|떨어졌다|떨어져|없어|없어요|부족해|부족함|다\s*썼어)\s*[.!~]*$/.exec(squeeze(working));
  if (dropMatch) {
    let noun = stripTopicParticle(squeeze(dropMatch[1]).replace(w.matched || '____', ''));
    title = `${noun} 사기`;
    category = 'shopping';
    memoBits.push(`자연어 입력: "${clause}"`);
  } else {
    title = cleanTaskTitle(working.replace(w.matched || '____', ' ').replace(w.time ? w.time.matched : '____', ' '));
    if (!title) title = cleanTaskTitle(clause.replace(w.matched || '____', ' '));
  }
  title = title.replace(/^[-–•·:]\s*/, '').trim();

  // 날짜 필드 분리: 시작일('~부터') / 마감일('~까지'·기본) / 알림 시점
  let scheduledAt = null;
  let dueAt = null;
  let remindAt = null;
  let recurrence = null;
  if (w.hasDate) {
    if (/알려줘|알림|리마인드|깨워줘|알려/.test(clause)) {
      remindAt = isoWithTime(w.dateStr, w.time ? w.time.hh : 9, w.time ? w.time.mm : 0);
      title = title.replace(/(알려줘|알림|리마인드|깨워줘|알려)(?:은|는|을|를)?/g, '').trim();
    } else if (w.bound === 'start' && !w.recurrence) {
      // '금요일부터' → 시작일(마감일로 바꾸지 않는다)
      scheduledAt = w.dateStr;
      title = title.replace(/(부터)(?:는|도)?\s*$/g, '').trim();
    } else {
      dueAt = w.dateStr;
      if (/까지|마감|기한/.test(clause) && !w.matched.includes('까지')) {
        title = title.replace(/(까지|마감|기한)(?:은|는|이|을|를)?/g, '').trim();
      }
      title = title.replace(/^까지(?:는|도)?\s*/, '').replace(/\s*부터(?:는|도)?\s*$/, '').trim();
    }
    if (w.recurrence) recurrence = w.recurrence;
  }
  title = squeeze(stripTopicParticle(title.replace(/[\s,.:;~!?]+$/, '')));

  const similar = findSimilarItems(state, title);
  let needsConfirm = false;
  let confirmReason = null;
  if (similar.length) {
    needsConfirm = true;
    confirmReason = 'duplicate';
  } else if (title.length < 2) {
    needsConfirm = true;
    confirmReason = 'ambiguous';
  }

  return {
    kind: 'add',
    itemType: 'task',
    title: title || squeeze(clause),
    category,
    important,
    status,
    scheduledAt,
    dueAt,
    remindAt,
    recurrence,
    duePeriod: dueAt ? w.period || null : null,
    dateBound: w.hasDate ? (w.recurrence ? 'repeat' : w.bound || 'due') : null,
    memo: memoBits.join(' '),
    raw: clause,
    needsConfirm,
    confirmReason,
    similar: similar.map((it) => ({ id: it.id, title: it.title, status: it.status })),
  };
}

/* ------------------------------ matching ---------------------------------- */

function norm(s) {
  return normalizeTitle(s);
}

/**
 * 대상 문자열로 기존 항목 찾기 (정확→포함→토큰 겹침 순)
 */
export function matchItems(state, target, opts) {
  const o = opts || {};
  const nt = norm(target);
  if (!nt) return [];
  const pool = Object.values(state.items).filter((it) => {
    if (o.excludeDone && it.status === 'done') return false;
    if (o.onlyType && it.type !== o.onlyType) return false;
    if (it.status === 'cancelled') return false;
    return true;
  });
  const scored = [];
  for (const it of pool) {
    const t = norm(it.title);
    if (!t) continue;
    let score = 0;
    if (t === nt) score = 100;
    else if (t.includes(nt)) score = 80 - Math.min(20, t.length - nt.length);
    else if (nt.includes(t) && t.length >= 1) score = 60 - Math.min(20, nt.length - t.length);
    else {
      // "지도 오류" ↔ "온누리맵 지도 오류": 모든 토큰 포함
      const toks = squeeze(target).split(/\s+/).map(norm).filter((x) => x.length >= 1);
      if (toks.length && toks.every((tk) => t.includes(tk))) score = 55;
    }
    if (score > 0) scored.push({ it, score });
  }
  scored.sort((a, b) => b.score - a.score || (a.it.title.length - b.it.title.length));
  return scored.map((x) => x.it);
}

/* ------------------------------ apply main -------------------------------- */

/**
 * 파싱 결과를 store 에 반영한다.
 * 확인이 필요한 항목(중복/삭제/모호)은 자동 적용하지 않고 pendingConfirm 에 남긴다.
 */
export function applyParsedInput(store, text, nowDate) {
  const now = nowDate || store.now();
  const today = toDateStr(now);
  const state = store.getState();
  const parsed = parseKoreanInput(text, { today, now, state });

  const result = {
    original: text,
    parsed,
    actions: [],
    pendingConfirm: [],
    filter: null,
    noteSearch: null,
    summary: '',
  };

  // 한 번의 자연어 입력에서 나온 여러 변경(예: 3건 분리 저장)은 Undo 1단계로 묶는다
  const batching = typeof store.beginBatch === 'function';
  if (batching) store.beginBatch('자연어 입력');

  for (const intent of parsed.intents) {
    if (intent.kind === 'add') {
      if (intent.needsConfirm) {
        result.pendingConfirm.push({ type: 'add', intent });
        continue;
      }
      const item = store.addItem(
        {
          title: intent.title,
          type: intent.itemType,
          category: intent.category,
          important: intent.important,
          status: intent.status,
          scheduledAt: intent.scheduledAt,
          dueAt: intent.dueAt,
          remindAt: intent.remindAt,
          recurrence: intent.recurrence || null,
          duePeriod: intent.duePeriod || null,
          memo: intent.memo || '',
          source: 'nlp',
          rawText: intent.raw,
        },
        { source: 'nlp', label: '자연어 입력' }
      );
      result.actions.push({ type: 'add', ok: true, itemId: item.id, title: item.title, intent });
    } else if (intent.kind === 'complete') {
      const cands = matchItems(state, intent.target, { excludeDone: false });
      if (cands.length === 0) {
        result.actions.push({ type: 'complete', ok: false, target: intent.target, message: `‘${intent.target}’에 해당하는 항목을 찾지 못했어요.` });
      } else if (cands.length > 1) {
        const exact = cands.filter((c) => norm(c.title) === norm(intent.target));
        if (exact.length === 1) {
          const wasDone = exact[0].status === 'done';
          if (!wasDone) store.toggleDone(exact[0].id);
          result.actions.push({ type: 'complete', ok: true, itemId: exact[0].id, title: exact[0].title, alreadyDone: wasDone });
        } else {
          result.pendingConfirm.push({ type: 'complete', intent, candidates: cands.slice(0, 5).map((c) => ({ id: c.id, title: c.title, status: c.status })) });
        }
      } else {
        const it = cands[0];
        const wasDone = it.status === 'done';
        if (!wasDone) store.toggleDone(it.id);
        result.actions.push({ type: 'complete', ok: true, itemId: it.id, title: it.title, alreadyDone: wasDone });
      }
    } else if (intent.kind === 'reschedule') {
      const cands = matchItems(state, intent.target);
      if (cands.length === 0) {
        result.actions.push({ type: 'reschedule', ok: false, target: intent.target, message: `‘${intent.target}’에 해당하는 항목을 찾지 못했어요.` });
      } else if (cands.length > 1 && norm(cands[0].title) !== norm(intent.target)) {
        result.pendingConfirm.push({ type: 'reschedule', intent, candidates: cands.slice(0, 6).map((c) => ({ id: c.id, title: c.title, status: c.status })) });
      } else {
        const it = cands[0];
        const patch = {};
        const fieldLabel = intent.field === 'remindAt' ? '알림 시점' : '마감일';
        if (intent.field === 'remindAt') {
          patch.remindAt = isoWithTime(intent.scheduledAt, intent.time ? intent.time.hh : 9, intent.time ? intent.time.mm : 0);
        } else {
          patch[intent.field] = intent.scheduledAt;
          // 단일 마감일 기준: 기존 scheduledAt 변경 의도도 마감일(dueAt)에 함께 반영해 둔다.
          if (intent.field === 'scheduledAt') patch.dueAt = intent.scheduledAt;
        }
        store.updateItem(it.id, patch, { label: '자연어 일정 변경' });
        result.actions.push({ type: 'reschedule', ok: true, itemId: it.id, title: it.title, field: intent.field, fieldLabel, value: patch[intent.field] });
      }
    } else if (intent.kind === 'delete') {
      const cands = matchItems(state, intent.target);
      if (cands.length === 0) {
        result.actions.push({ type: 'delete', ok: false, target: intent.target, message: `‘${intent.target}’에 해당하는 항목을 찾지 못했어요.` });
      } else {
        result.pendingConfirm.push({ type: 'delete', intent, candidates: cands.slice(0, 6).map((c) => ({ id: c.id, title: c.title, status: c.status })) });
      }
    } else if (intent.kind === 'query') {
      result.filter = { kind: 'range', range: intent.range, label: intent.label, source: 'nlp', query: text };
      store.setSetting('activeFilter', result.filter);
      result.actions.push({ type: 'query', ok: true, range: intent.range, label: intent.label });
    } else if (intent.kind === 'searchNotes') {
      result.noteSearch = { terms: intent.terms };
      result.filter = { kind: 'notes', terms: intent.terms, label: `메모 검색: ${intent.terms || '(전체)'}`, source: 'nlp', query: text };
      store.setSetting('activeFilter', result.filter);
      result.actions.push({ type: 'searchNotes', ok: true, terms: intent.terms });
    } else {
      result.actions.push({ type: 'unknown', ok: false, message: '입력을 이해하지 못했어요.' });
    }
  }

  // 요약 문구
  const parts = [];
  for (const a of result.actions) {
    if (a.type === 'add' && a.ok) {
      const it = store.getState().items[a.itemId];
      const when = duePeriodLabel(it, today) ? ` · ${duePeriodLabel(it, today)}에 완료` : it.dueAt ? ` · ${it.dueAt} 마감` : it.scheduledAt ? ` · ${it.scheduledAt} 시작` : ' · 날짜 미정';
      parts.push(`‘${a.title}’${when}`);
    } else if (a.type === 'complete' && a.ok) parts.push(`‘${a.title}’ 완료`);
    else if (a.type === 'reschedule' && a.ok) parts.push(`‘${a.title}’ ${a.fieldLabel} → ${a.value}`);
    else if (a.type === 'query' && a.ok) parts.push(`${a.label} 필터 적용`);
    else if (a.type === 'searchNotes' && a.ok) parts.push(`메모 검색: “${a.terms}”`);
    else if (a.message) parts.push(a.message);
  }
  for (const p of result.pendingConfirm) {
    if (p.type === 'add') parts.push(`‘${p.intent.title}’ 확인 필요(중복/모호)`);
    else parts.push(`‘${p.intent.target}’ 확인 필요(${p.type === 'delete' ? '삭제' : '여러 후보'})`);
  }
  result.summary = parts.join(' · ');

  if (batching) store.endBatch();
  store.recordRawCapture(text, result);
  return result;
}

/** 확인 모달에서 승인된 pendingConfirm 항목 적용 */
export function confirmPending(store, pending, choice) {
  // choice: { accept:boolean, itemId? }
  if (!pending || !choice || !choice.accept) return { ok: false };
  if (pending.type === 'add') {
    const it = pending.intent;
    const item = store.addItem(
      {
        title: it.title,
        type: it.itemType,
        category: it.category,
        important: it.important,
        status: it.status,
        scheduledAt: it.scheduledAt,
        dueAt: it.dueAt,
        remindAt: it.remindAt,
        recurrence: it.recurrence || null,
        duePeriod: it.duePeriod || null,
        memo: it.memo || '',
        source: 'nlp',
        rawText: it.raw,
      },
      { source: 'nlp', label: '자연어 입력(확인 후)' }
    );
    return { ok: true, item };
  }
  if (pending.type === 'complete') {
    const id = choice.itemId || (pending.candidates && pending.candidates[0] && pending.candidates[0].id);
    if (!id) return { ok: false };
    store.toggleDone(id);
    return { ok: true, itemId: id };
  }
  if (pending.type === 'reschedule') {
    const id = choice.itemId || (pending.candidates && pending.candidates[0] && pending.candidates[0].id);
    if (!id) return { ok: false };
    const it = pending.intent;
    const patch = {};
    if (it.field === 'remindAt') patch.remindAt = isoWithTime(it.scheduledAt, it.time ? it.time.hh : 9, it.time ? it.time.mm : 0);
    else {
      patch[it.field] = it.scheduledAt;
      if (it.field === 'scheduledAt') patch.dueAt = it.scheduledAt;
    }
    store.updateItem(id, patch, { label: '자연어 일정 변경(확인 후)' });
    return { ok: true, itemId: id };
  }
  if (pending.type === 'delete') {
    const id = choice.itemId || (pending.candidates && pending.candidates[0] && pending.candidates[0].id);
    if (!id) return { ok: false };
    store.deleteItem(id, { label: '자연어 삭제(확인 후)' });
    return { ok: true, itemId: id };
  }
  return { ok: false };
}

/* ------------------------------ 빠른 추가 (카드별 + 추가) ------------------------------ */

export const QUICK_ADD_CARDS = ['focus', 'projects', 'upcoming', 'undated'];

/**
 * 카드별 빠른 추가 기본값 — 자연어로 해석된 add intent 에 카드 성격을 입힌다.
 *  - focus: 날짜 표현이 없으면 마감일(dueAt) = 오늘. 자연어 날짜가 있으면 그 해석을 우선한다.
 *  - projects: category 'project' 로 생성.
 *  - upcoming: 날짜가 없으면 category 'shopping' 으로 장보기 목록에 바로 표시(날짜가 있으면 자연어 해석 그대로).
 */
export function applyQuickAddDefaults(intent, cardKey, todayStr) {
  const out = Object.assign({}, intent);
  const hasDate = !!(out.scheduledAt || out.dueAt || out.remindAt);
  if (cardKey === 'focus') {
    if (!hasDate) out.dueAt = todayStr;
  } else if (cardKey === 'projects') {
    out.category = 'project';
  } else if (cardKey === 'upcoming') {
    if (!hasDate) out.category = 'shopping';
  } else if (cardKey === 'undated') {
    // 미정 카드: 날짜를 붙이지 않고 그대로 둔다(자연어에 날짜가 있으면 그 해석을 존중).
    if (!hasDate) out.category = out.category === 'shopping' ? 'life' : out.category;
  }
  return out;
}

/**
 * 카드별 인라인 입력에서 받은 문장을 기존 NLP 규칙으로 해석해 store.addItem(commit/Undo/sync)으로 추가한다.
 * 한 번의 입력에서 나온 여러 항목은 beginBatch/endBatch 로 Undo 1단계에 묶는다.
 */
export function applyQuickAddInput(store, cardKey, text, nowDate) {
  const card = QUICK_ADD_CARDS.indexOf(cardKey) !== -1 ? cardKey : 'focus';
  const raw = String(text || '').trim();
  const result = { card, original: raw, actions: [], pendingConfirm: [], summary: '', items: [] };
  if (!raw) return result;
  const now = nowDate || store.now();
  const today = toDateStr(now);
  const state = store.getState();
  const parsed = parseKoreanInput(raw, { today, now, state });
  const batching = typeof store.beginBatch === 'function';
  if (batching) store.beginBatch('빠른 추가');
  for (const intent0 of parsed.intents) {
    if (intent0.kind !== 'add') {
      result.actions.push({ type: intent0.kind, ok: false, message: '추가할 항목 문장을 입력해 주세요.' });
      continue;
    }
    const intent = applyQuickAddDefaults(intent0, card, today);
    if (intent.needsConfirm) {
      result.pendingConfirm.push({ type: 'add', intent });
      continue;
    }
    const item = store.addItem(
      {
        title: intent.title,
        type: intent.itemType,
        category: intent.category,
        important: intent.important,
        status: intent.status,
        scheduledAt: intent.scheduledAt,
        dueAt: intent.dueAt,
        remindAt: intent.remindAt,
        recurrence: intent.recurrence || null,
        duePeriod: intent.duePeriod || null,
        memo: intent.memo || '',
        source: 'nlp',
        rawText: intent.raw,
      },
      { source: 'nlp', label: '빠른 추가' }
    );
    result.actions.push({ type: 'add', ok: true, itemId: item.id, title: item.title, intent });
    result.items.push(item);
  }
  if (batching) store.endBatch();
  const parts = [];
  for (const a of result.actions) {
    if (a.type === 'add' && a.ok) {
      const it = store.getState().items[a.itemId];
      const when = it.category === 'shopping' ? '장보기' : it.dueAt ? `마감 ${it.dueAt}` : it.scheduledAt ? `${it.scheduledAt} 예정` : '';
      parts.push(`‘${a.title}’${when ? ` (${when})` : ''}`);
    } else if (a.message) parts.push(a.message);
  }
  for (const p of result.pendingConfirm) {
    if (p.type === 'add') parts.push(`‘${p.intent.title}’ 확인 필요(중복/모호)`);
  }
  result.summary = parts.join(' · ');
  if (result.items.length && typeof store.recordRawCapture === 'function') {
    store.recordRawCapture(raw, { summary: result.summary });
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* 21-3 외부 텍스트 붙여넣기 — 줄 단위 분리 + 규칙 기반 날짜·카테고리 인식   */
/* ------------------------------------------------------------------ */

/**
 * 여러 줄의 외부 텍스트를 붙여넣었을 때 빈 줄을 제외하고 개별 항목으로 분리한다.
 * 기존 규칙 기반 날짜 해석(parseWhen)·카테고리 추측(guessCategory)을 그대로 활용한다.
 *  - '12월 30일 출시 일정 확인' → { title: '출시 일정 확인', dueAt: 'YYYY-12-30', category }
 *  - 줄머리 글머리표/체크박스(- • * · □ ☐ [ ] [x]) 는 제거
 * 반환: [{ raw, title, dueAt, category }]
 */
export function parseExternalTextLines(text, opts) {
  const o = opts || {};
  const today = o.today || toDateStr(new Date());
  const rawLines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (const raw0 of rawLines) {
    let line = raw0.trim();
    if (!line) continue;
    line = line.replace(/^(?:[-•*·□☐]+|\[[ xX]?\])\s*/, '').trim();
    if (!line) continue;
    const when = parseWhen(line, today);
    let title = line;
    if (when.matched) {
      const rest = line.replace(when.matched, '').replace(/^[\s,.:~\-]+|[\s,.:~\-]+$/g, '').replace(/\s{2,}/g, ' ').trim();
      if (rest) title = rest;
    }
    out.push({
      raw: raw0,
      title: title || line,
      dueAt: when.dateStr || null,
      category: guessCategory(line),
    });
  }
  return out;
}

/* --------------------------- adapter interface ----------------------------- */

/**
 * 향후 실제 LLM 으로 교체할 때 구현할 인터페이스 (문서용 + 런타임 검증용)
 *  - name: string
 *  - parse(text, ctx) → Promise<{ intents: Intent[] }>  (parseKoreanInput 과 동일 스키마)
 */
export function createLLMAdapterStub(endpoint) {
  return {
    name: 'llm-adapter-stub',
    endpoint: endpoint || null,
    async parse(text, ctx) {
      throw new Error('LLM 어댑터는 아직 연결되지 않았습니다(프로토타입은 규칙 기반 시뮬레이션만 사용).');
    },
  };
}

/* ------------------------------ demo examples ------------------------------ */

export const NLP_EXAMPLES = [
  '아 맞다 담주에 홈택스 확인해야 하고 쌀 떨어짐. 온누리맵 지도 오류는 급한 거 아니야.',
  '쌀 샀어',
  '지도 오류 내일로 미뤄줘',
  '이번 주에 뭐 해야 하지?',
  '아까 적은 디자인 아이디어 보여줘',
];
