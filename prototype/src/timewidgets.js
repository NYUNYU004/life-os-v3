/*
 * PPLAN (피플랜) r15 — 홈·캔버스 공용 시간·달력 위젯
 *  - 포커스 타이머(15/30/45/60 프리셋 + 직접 입력) · 스톱워치: 실제 시각(Date.now) 기준 계산
 *    → 백그라운드 탭·홈↔캔버스 이동·새로고침 후에도 측정 시간이 이어진다(localStorage 저장).
 *  - 캘린더: 날짜 중심 탐색(월 이동 · 일정 있는 날 점/개수 · 날짜 선택 시 그 날 일정 표시 · 날짜에 할 일 추가)
 *  - 두 화면(홈 자유 위젯 · 캔버스 위젯)이 같은 상태를 공유한다. 위치만 각 화면 워크스페이스가 따로 관리.
 */
import { buildUnifiedLeftModel, effectiveDueAt } from './store.js?v=r16-20261229d';

export const TIMER_PRESETS = [15, 25, 45, 50];
export const TIMER_KEY = 'pplan:focus-timer';
export const STOPWATCH_KEY = 'pplan:stopwatch';

let storeRef = null;
let uiRef = null;
let bound = false;
let calView = null; // { y, m }
let calSelected = null; // null = 날짜 미선택(기본: 상세 목록 접힘)
let tickHandle = null;
let focusTab = 'timer'; // 집중 도구 기본 탭: 타이머
let audioCtx = null;
let layoutCb = null; // 콘텐츠 높이가 바뀐 직후 호출할 재배치 콜백(홈 벤토 등)

function notifyLayoutChange() {
  if (typeof layoutCb !== 'function') return;
  try { layoutCb(); } catch (e) { /* 무시 */ }
}

/* ---------------------------- 아이콘(선형 통일) ---------------------------- */
const IC = {
  play: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5.5v13l11-6.5-11-6.5Z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
  reset: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11a8 8 0 1 1 2.4 5.7"/><path d="M4 5v6h6"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M5.5 18.5 7 17M17 7l1.5-1.5"/></svg>',
  chevL: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>',
  chevR: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4l11-11a2.1 2.1 0 0 0-3-3L5 17v3Z"/></svg>',
};

/* ------------------------------- 타이머 상태 ------------------------------- */
function timerDefault() {
  return { minutes: 25, remainingMs: 25 * 60000, endAt: null, running: false, completedAt: null };
}
function loadTimer() {
  try {
    const raw = window.localStorage.getItem(TIMER_KEY);
    if (!raw) return timerDefault();
    const p = JSON.parse(raw);
    const minutes = Math.min(180, Math.max(1, Math.round(Number(p.minutes) || 25)));
    const duration = minutes * 60000;
    const remainingMs = Number.isFinite(Number(p.remainingMs)) ? Math.min(duration, Math.max(0, Number(p.remainingMs))) : duration;
    const running = !!p.running && Number.isFinite(Number(p.endAt));
    return { minutes, remainingMs, endAt: running ? Number(p.endAt) : null, running, completedAt: p.completedAt || null };
  } catch (e) { return timerDefault(); }
}
let timer = loadTimer();
function saveTimer() {
  try {
    window.localStorage.setItem(TIMER_KEY, JSON.stringify({
      minutes: timer.minutes, remainingMs: timer.remainingMs, endAt: timer.endAt, running: timer.running, completedAt: timer.completedAt,
    }));
  } catch (e) { /* 저장 불가 무시 */ }
}
export function twTimerRemainingMs() {
  if (timer.running && timer.endAt != null) return Math.max(0, timer.endAt - Date.now());
  return Math.max(0, timer.remainingMs);
}
export function twTimerState() { return Object.assign({}, timer); }
export function twSetTimerMinutes(min) {
  const m = Math.min(180, Math.max(1, Math.round(Number(min) || 25)));
  timer.minutes = m;
  twResetTimer();
}
export function twToggleTimer() {
  if (timer.running) {
    timer.remainingMs = twTimerRemainingMs();
    timer.running = false;
    timer.endAt = null;
    saveTimer();
  } else {
    let rem = twTimerRemainingMs();
    if (rem <= 0) rem = timer.minutes * 60000;
    timer.remainingMs = rem;
    timer.endAt = Date.now() + rem;
    timer.running = true;
    timer.completedAt = null;
    unlockAudio();
    saveTimer();
    ensureTicker();
  }
  updateAll();
}
export function twResetTimer() {
  timer.running = false;
  timer.endAt = null;
  timer.remainingMs = timer.minutes * 60000;
  timer.completedAt = null;
  saveTimer();
  updateAll();
}
function completeTimer() {
  const wasRunning = timer.running;
  timer.running = false;
  timer.endAt = null;
  timer.remainingMs = 0;
  timer.completedAt = Date.now();
  saveTimer();
  updateAll();
  if (wasRunning) {
    beep();
    if (uiRef && uiRef.toast) uiRef.toast(`집중 도구 타이머 완료 — ${timer.minutes}분을 채웠어요!`, 'success');
    if (typeof document !== 'undefined' && document.querySelectorAll) {
      document.querySelectorAll('.tw-timer').forEach((el) => {
        const host = el.closest('.hm-widget, .ws-widget') || el;
        host.classList.add('is-complete');
        setTimeout(() => host.classList.remove('is-complete'), 2200);
      });
    }
  }
}

/* ------------------------------ 스톱워치 상태 ------------------------------ */
function swDefault() { return { accumulatedMs: 0, startAt: null, running: false }; }
function loadSw() {
  try {
    const raw = window.localStorage.getItem(STOPWATCH_KEY);
    if (!raw) return swDefault();
    const p = JSON.parse(raw);
    const running = !!p.running && Number.isFinite(Number(p.startAt));
    return {
      accumulatedMs: Number.isFinite(Number(p.accumulatedMs)) ? Math.max(0, Number(p.accumulatedMs)) : 0,
      startAt: running ? Number(p.startAt) : null,
      running,
    };
  } catch (e) { return swDefault(); }
}
let stopwatch = loadSw();
function saveSw() {
  try { window.localStorage.setItem(STOPWATCH_KEY, JSON.stringify(stopwatch)); } catch (e) { /* 무시 */ }
}
export function twStopwatchElapsedMs() {
  if (stopwatch.running && stopwatch.startAt != null) return Math.max(0, stopwatch.accumulatedMs + (Date.now() - stopwatch.startAt));
  return Math.max(0, stopwatch.accumulatedMs);
}
export function twStopwatchState() { return Object.assign({}, stopwatch); }
export function twToggleStopwatch() {
  if (stopwatch.running) {
    stopwatch.accumulatedMs = twStopwatchElapsedMs();
    stopwatch.startAt = null;
    stopwatch.running = false;
  } else {
    stopwatch.startAt = Date.now();
    stopwatch.running = true;
  }
  saveSw();
  ensureTicker();
  updateAll();
}
export function twResetStopwatch() {
  stopwatch = swDefault();
  saveSw();
  updateAll();
}

/* ------------------------------- 표시·타이머 ------------------------------- */
export function twFmtTimer(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const mm = Math.floor(total / 60), ss = total % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}
export function twFmtStopwatch(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hh = Math.floor(total / 3600), mm = Math.floor((total % 3600) / 60), ss = total % 60;
  if (hh > 0) return `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();
  } catch (e) { /* 무시 */ }
}
function beep() {
  unlockAudio();
  if (!audioCtx) return;
  try {
    const now = audioCtx.currentTime;
    [0, 0.22, 0.44].forEach((off, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = i === 2 ? 1175 : 880;
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.exponentialRampToValueAtTime(0.18, now + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.16);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start(now + off);
      o.stop(now + off + 0.18);
    });
  } catch (e) { /* 무시 */ }
}

function tick() {
  if (timer.running && twTimerRemainingMs() <= 0) { completeTimer(); return; }
  updateAll();
  if (!timer.running && !stopwatch.running) {
    if (tickHandle) { clearInterval(tickHandle); tickHandle = null; }
  }
}
function ensureTicker() {
  if (tickHandle) return;
  if (typeof setInterval !== 'function') return;
  tickHandle = setInterval(tick, 200);
}
function updateAll() {
  if (typeof document === 'undefined') return;
  const tRem = twTimerRemainingMs();
  const tDone = !timer.running && tRem <= 0;
  document.querySelectorAll('[data-tw-time="timer"]').forEach((el) => {
    el.textContent = twFmtTimer(tRem);
  });
  document.querySelectorAll('.tw-timer').forEach((root) => {
    root.classList.toggle('is-running', !!timer.running);
    root.classList.toggle('is-done', tDone);
    root.classList.toggle('is-paused', !timer.running && tRem > 0 && tRem < timer.minutes * 60000);
    const toggle = root.querySelector('[data-tw-act="toggle"]');
    if (toggle) {
      toggle.innerHTML = timer.running ? IC.pause : IC.play;
      toggle.setAttribute('aria-label', timer.running ? '일시정지' : '시작');
      toggle.setAttribute('aria-pressed', timer.running ? 'true' : 'false');
    }
    const state = root.querySelector('[data-tw-state]');
    if (state) {
      state.textContent = tDone ? `${timer.minutes}분 완료!` : timer.running ? '집중 중…' : tRem < timer.minutes * 60000 ? '일시정지됨' : `준비됨 · ${timer.minutes}분`;
    }
    root.querySelectorAll('.tw-preset').forEach((b) => {
      const on = Number(b.dataset.min) === timer.minutes;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const inp = root.querySelector('[data-tw-custom-input]');
    if (inp && document.activeElement !== inp) inp.value = String(timer.minutes);
  });

  const elapsed = twStopwatchElapsedMs();
  document.querySelectorAll('[data-tw-time="stopwatch"]').forEach((el) => { el.textContent = twFmtStopwatch(elapsed); });
  document.querySelectorAll('.tw-focus').forEach((root) => {
    root.dataset.tab = focusTab;
    root.querySelectorAll('.tw-tab').forEach((b) => {
      const on = b.dataset.tab === focusTab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    root.querySelectorAll('[data-tw-pane]').forEach((pane) => { pane.hidden = pane.dataset.twPane !== focusTab; });
    const tToggle = root.querySelector('[data-tw-pane="timer"] [data-tw-act="toggle"]');
    if (tToggle) {
      tToggle.innerHTML = timer.running ? IC.pause : IC.play;
      tToggle.setAttribute('aria-label', timer.running ? '일시정지' : '시작');
      tToggle.setAttribute('aria-pressed', timer.running ? 'true' : 'false');
    }
    const tState = root.querySelector('[data-tw-pane="timer"] [data-tw-state]');
    if (tState) tState.textContent = tDone ? `${timer.minutes}분 완료!` : timer.running ? '집중 중…' : tRem < timer.minutes * 60000 ? '일시정지됨' : `준비됨 · ${timer.minutes}분`;
    root.querySelectorAll('.tw-preset').forEach((b) => {
      const on = Number(b.dataset.min) === timer.minutes;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    const inp = root.querySelector('[data-tw-custom-input]');
    if (inp && document.activeElement !== inp) inp.value = String(timer.minutes);
    const sToggle = root.querySelector('[data-tw-pane="stopwatch"] [data-tw-act="toggle"]');
    if (sToggle) {
      sToggle.innerHTML = stopwatch.running ? IC.pause : IC.play;
      sToggle.setAttribute('aria-label', stopwatch.running ? '일시정지' : '시작');
      sToggle.setAttribute('aria-pressed', stopwatch.running ? 'true' : 'false');
    }
    const sState = root.querySelector('[data-tw-pane="stopwatch"] [data-tw-state]');
    if (sState) sState.textContent = stopwatch.running ? '측정 중…' : elapsed > 0 ? '일시정지됨' : '준비됨';
    root.classList.toggle('is-timer-running', !!timer.running);
    root.classList.toggle('is-stopwatch-running', !!stopwatch.running);
  });
  document.querySelectorAll('.tw-stopwatch').forEach((root) => {
    root.classList.toggle('is-running', !!stopwatch.running);
    root.classList.toggle('is-paused', !stopwatch.running && elapsed > 0);
    const toggle = root.querySelector('[data-tw-act="toggle"]');
    if (toggle) {
      toggle.innerHTML = stopwatch.running ? IC.pause : IC.play;
      toggle.setAttribute('aria-label', stopwatch.running ? '일시정지' : '시작');
      toggle.setAttribute('aria-pressed', stopwatch.running ? 'true' : 'false');
    }
    const state = root.querySelector('[data-tw-state]');
    if (state) state.textContent = stopwatch.running ? '측정 중…' : elapsed > 0 ? '일시정지됨' : '준비됨';
  });
}

/* ------------------------------- HTML 빌더 ------------------------------- */
export function twTimerHtml() {
  const presets = TIMER_PRESETS.map((m) => `<button type="button" class="tw-preset${timer.minutes === m ? ' is-active' : ''}" data-tw-act="preset" data-min="${m}" aria-pressed="${timer.minutes === m}">${m}분</button>`).join('');
  return `<div class="tw tw-timer" data-tw="timer">
    <div class="tw-display">
      <span class="tw-time" data-tw-time="timer" role="timer" aria-label="남은 집중 시간">${twFmtTimer(twTimerRemainingMs())}</span>
      <span class="tw-state" data-tw-state aria-live="polite"></span>
    </div>
    <div class="tw-controls">
      <button type="button" class="tw-btn tw-btn-ghost" data-tw-act="reset" aria-label="초기화" title="초기화">${IC.reset}</button>
      <button type="button" class="tw-btn tw-btn-main" data-tw-act="toggle" aria-label="시작" title="시작 / 일시정지" aria-pressed="false">${IC.play}</button>
      <button type="button" class="tw-btn tw-btn-ghost" data-tw-act="timer-settings" aria-label="시간 설정" title="시간 설정" aria-expanded="false">${IC.gear}</button>
    </div>
    <div class="tw-settings" data-tw-settings hidden>
      <div class="tw-settings-label">집중 시간</div>
      <div class="tw-presets" role="group" aria-label="프리셋">${presets}</div>
      <form class="tw-custom" data-tw-form="timer" autocomplete="off">
        <input type="number" min="1" max="180" step="1" class="tw-custom-input" data-tw-custom-input value="${timer.minutes}" aria-label="직접 분 입력" />
        <span class="tw-custom-unit">분</span>
        <button type="submit" class="tw-custom-apply">적용</button>
      </form>
    </div>
  </div>`;
}

export function twStopwatchHtml() {
  return `<div class="tw tw-stopwatch" data-tw="stopwatch">
    <div class="tw-display">
      <span class="tw-time" data-tw-time="stopwatch" role="timer" aria-label="경과 시간">${twFmtStopwatch(twStopwatchElapsedMs())}</span>
      <span class="tw-state" data-tw-state aria-live="polite"></span>
    </div>
    <div class="tw-controls">
      <button type="button" class="tw-btn tw-btn-ghost" data-tw-act="reset" aria-label="초기화" title="초기화">${IC.reset}</button>
      <button type="button" class="tw-btn tw-btn-main" data-tw-act="toggle" aria-label="시작" title="시작 / 일시정지" aria-pressed="false">${IC.play}</button>
    </div>
  </div>`;
}

/** r16: 집중 도구 — 타이머·스톱워치를 하나의 위젯으로 통합(기본 탭: 타이머, 톱니바퀴 메뉴에서 15·25·45·50분/직접 입력) */
export function twFocusHtml() {
  const presets = TIMER_PRESETS.map((m) => `<button type="button" class="tw-preset${timer.minutes === m ? ' is-active' : ''}" data-tw-act="preset" data-min="${m}" aria-pressed="${timer.minutes === m}">${m}분</button>`).join('');
  return `<div class="tw tw-focus" data-tw="focus" data-tab="${focusTab}">
    <div class="tw-focus-top">
      <div class="tw-tabs" role="tablist" aria-label="집중 도구 모드">
        <button type="button" class="tw-tab${focusTab === 'timer' ? ' is-active' : ''}" data-tw-act="tab" data-tab="timer" role="tab" aria-selected="${focusTab === 'timer'}">타이머</button>
        <button type="button" class="tw-tab${focusTab === 'stopwatch' ? ' is-active' : ''}" data-tw-act="tab" data-tab="stopwatch" role="tab" aria-selected="${focusTab === 'stopwatch'}">스톱워치</button>
      </div>
      <button type="button" class="tw-gear" data-tw-act="focus-settings" aria-label="타이머 설정" title="타이머 설정" aria-expanded="false">${IC.gear}</button>
    </div>
    <div class="tw-settings tw-focus-settings" data-tw-settings hidden>
      <div class="tw-settings-label">집중 시간</div>
      <div class="tw-presets" role="group" aria-label="프리셋">${presets}</div>
      <form class="tw-custom" data-tw-form="timer" autocomplete="off">
        <input type="number" min="1" max="180" step="1" class="tw-custom-input" data-tw-custom-input value="${timer.minutes}" aria-label="직접 분 입력" />
        <span class="tw-custom-unit">분</span>
        <button type="submit" class="tw-custom-apply">적용</button>
      </form>
    </div>
    <div class="tw-pane" data-tw-pane="timer">
      <span class="tw-time tw-time-lg" data-tw-time="timer" role="timer" aria-label="남은 집중 시간">${twFmtTimer(twTimerRemainingMs())}</span>
      <div class="tw-controls">
        <button type="button" class="tw-btn tw-btn-ghost" data-tw-act="reset" aria-label="초기화" title="초기화">${IC.reset}</button>
        <button type="button" class="tw-btn tw-btn-main" data-tw-act="toggle" aria-label="${timer.running ? '일시정지' : '시작'}" title="시작 / 일시정지" aria-pressed="${timer.running ? 'true' : 'false'}">${timer.running ? IC.pause : IC.play}</button>
      </div>
      <span class="tw-state" data-tw-state aria-live="polite"></span>
    </div>
    <div class="tw-pane" data-tw-pane="stopwatch" hidden>
      <span class="tw-time tw-time-lg" data-tw-time="stopwatch" role="timer" aria-label="경과 시간">${twFmtStopwatch(twStopwatchElapsedMs())}</span>
      <div class="tw-controls">
        <button type="button" class="tw-btn tw-btn-ghost" data-tw-act="reset" aria-label="초기화" title="초기화">${IC.reset}</button>
        <button type="button" class="tw-btn tw-btn-main" data-tw-act="toggle" aria-label="${stopwatch.running ? '일시정지' : '시작'}" title="시작 / 일시정지" aria-pressed="${stopwatch.running ? 'true' : 'false'}">${stopwatch.running ? IC.pause : IC.play}</button>
      </div>
      <span class="tw-state" data-tw-state aria-live="polite"></span>
    </div>
  </div>`;
}

/** 캘린더에 표시할 날짜별 작업 — 오늘·예정·이전 미완료와 같은 독립 작업 모델(프로젝트 소속 제외) */
function calendarByDate(st, today) {
  const lm = buildUnifiedLeftModel(st, today);
  const byDate = new Map();
  const add = (it) => {
    if (!it || it.type === 'note') return;
    const d = effectiveDueAt(it);
    if (!d) return;
    if (!byDate.has(d)) byDate.set(d, []);
    if (!byDate.get(d).some((x) => x.id === it.id)) byDate.get(d).push(it);
  };
  (lm.overdue || []).forEach(add);
  (lm.today || []).forEach(add);
  (lm.upcoming || []).forEach(add);
  return byDate;
}

export function twCalendarHtml() {
  if (!storeRef) return '';
  const st = storeRef.getState();
  const today = storeRef.today();
  const tp = today.split('-').map(Number);
  if (!calView) calView = { y: tp[0], m: tp[1] };
  const y = calView.y, m = calView.m;
  const first = new Date(y, m - 1, 1);
  const startWd = first.getDay();
  const days = new Date(y, m, 0).getDate();
  const byDate = calendarByDate(st, today);
  const fmt = (yy, mm, dd) => `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  const total = Math.ceil((startWd + days) / 7) * 7;
  let cells = '';
  for (let i = 0; i < total; i += 1) {
    const dt = new Date(y, m - 1, 1 - startWd + i);
    const ds = fmt(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    const inMonth = dt.getMonth() === m - 1;
    const n = (byDate.get(ds) || []).length;
    const cls = ['tw-cal-day', inMonth ? '' : 'is-out', ds === today ? 'is-today' : '', ds === calSelected ? 'is-selected' : '', n ? 'has-due' : ''].filter(Boolean).join(' ');
    const aria = `${dt.getMonth() + 1}월 ${dt.getDate()}일${ds === today ? ' (오늘)' : ''}${n ? `, 일정 ${n}개` : ''}`;
    cells += `<button type="button" class="${cls}" data-tw-act="cal-pick" data-date="${ds}" aria-label="${aria}" aria-pressed="${ds === calSelected}" title="${aria}">${dt.getDate()}${n ? `<span class="tw-cal-badge" aria-hidden="true">${n}</span>` : ''}</button>`;
  }
  let selHtml = '';
  if (calSelected) {
    const sp = calSelected.split('-').map(Number);
    const selWd = '일월화수목금토'[new Date(sp[0], sp[1] - 1, sp[2]).getDay()];
    const items = (byDate.get(calSelected) || []).slice().sort((a, b) => (a.status === 'done' ? 1 : 0) - (b.status === 'done' ? 1 : 0) || String(a.title).localeCompare(String(b.title)));
    const rows = items.length
      ? items.map((it) => {
          const done = it.status === 'done';
          return `<li class="tw-cal-row${done ? ' is-done' : ''}">
            <button type="button" class="tw-cal-check${done ? ' is-on' : ''}" data-tw-act="cal-check" data-id="${it.id}" aria-label="${done ? '완료 취소' : '완료 처리'}" title="${done ? '완료 취소' : '완료 처리'}">${done ? '✓' : ''}</button>
            <button type="button" class="tw-cal-title" data-tw-act="cal-edit" data-id="${it.id}" title="${String(it.title).replace(/"/g, '&quot;')} — 상세 편집">${String(it.title).replace(/</g, '&lt;')}</button>
          </li>`;
        }).join('')
      : `<li class="tw-cal-empty">이 날 예정된 할 일이 없어요.</li>`;
    selHtml = `<div class="tw-cal-sel">
      <div class="tw-cal-sel-head"><span>${sp[1]}월 ${sp[2]}일 ${selWd}요일</span>${calSelected === today ? '<em class="tw-cal-today">오늘</em>' : ''}</div>
      <ul class="tw-cal-list">${rows}</ul>
      <form class="tw-cal-add" data-tw-cal-add="${calSelected}" autocomplete="off">
        <input type="text" class="tw-cal-add-input" data-tw-cal-input placeholder="이 날 할 일 추가" aria-label="${sp[1]}월 ${sp[2]}일 할 일 추가" autocomplete="off" />
        <button type="submit" class="tw-cal-add-btn" aria-label="추가" title="추가">＋</button>
      </form>
    </div>`;
  }
  const wds = ['일', '월', '화', '수', '목', '금', '토'];
  return `<header class="tw-cal-head">
      <b class="tw-cal-month">${y}년 ${m}월</b>
      <span class="tw-cal-nav">
        <button type="button" class="tw-icon-btn" data-tw-act="cal-prev" aria-label="이전 달" title="이전 달">${IC.chevL}</button>
        <button type="button" class="tw-icon-btn" data-tw-act="cal-today" aria-label="오늘로" title="오늘로">오늘</button>
        <button type="button" class="tw-icon-btn" data-tw-act="cal-next" aria-label="다음 달" title="다음 달">${IC.chevR}</button>
      </span>
    </header>
    <div class="tw-cal-grid">
      ${wds.map((w) => `<span class="tw-cal-wd" aria-hidden="true">${w}</span>`).join('')}
      ${cells}
    </div>
    ${selHtml}`;
}

/** 모든 캘린더 위젯(홈·캔버스) 내용을 현재 상태로 다시 그린다 */
export function twRefreshCalendars() {
  if (typeof document === 'undefined' || !document.querySelectorAll) return;
  document.querySelectorAll('[data-tw-cal]').forEach((el) => { el.innerHTML = twCalendarHtml(); });
  updateAll();
  notifyLayoutChange();
}

/* ------------------------------- 이벤트 연결 ------------------------------- */
function findTw(el, sel) {
  return el && el.closest ? el.closest(sel) : null;
}

export function initTimeWidgets(opts) {
  storeRef = opts.store;
  uiRef = opts.ui || null;
  if (opts && typeof opts.onLayoutChange === 'function') layoutCb = opts.onLayoutChange;
  if (bound || typeof document === 'undefined') return;
  bound = true;

  document.addEventListener('click', (e) => {
    const actEl = e.target && e.target.closest ? e.target.closest('[data-tw-act]') : null;
    if (!actEl) return;
    const act = actEl.dataset.twAct;
    const twRoot = actEl.closest('.tw');
    e.preventDefault();
    e.stopPropagation();
    if (act === 'toggle') {
      if (actEl.closest('[data-tw-pane="stopwatch"]') || (twRoot && twRoot.classList.contains('tw-stopwatch'))) twToggleStopwatch();
      else twToggleTimer();
      return;
    }
    if (act === 'reset') {
      if (actEl.closest('[data-tw-pane="stopwatch"]') || (twRoot && twRoot.classList.contains('tw-stopwatch'))) twResetStopwatch();
      else twResetTimer();
      return;
    }
    if (act === 'tab') {
      focusTab = actEl.dataset.tab === 'stopwatch' ? 'stopwatch' : 'timer';
      updateAll();
      notifyLayoutChange();
      return;
    }
    if (act === 'timer-settings' || act === 'focus-settings') {
      const root = actEl.closest('.tw-timer, .tw-focus');
      const panel = root && root.querySelector('[data-tw-settings]');
      if (!panel) return;
      panel.hidden = !panel.hidden;
      actEl.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
      if (!panel.hidden) {
        const inp = panel.querySelector('[data-tw-custom-input]');
        if (inp && inp.focus) inp.focus();
      }
      notifyLayoutChange();
      return;
    }
    if (act === 'preset') {
      twSetTimerMinutes(Number(actEl.dataset.min));
      const root = actEl.closest('.tw-timer, .tw-focus');
      const panel = root && root.querySelector('[data-tw-settings]');
      if (panel) panel.hidden = true;
      const btn = root && root.querySelector('[data-tw-act="timer-settings"], [data-tw-act="focus-settings"]');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      notifyLayoutChange();
      return;
    }
    if (act === 'cal-prev' || act === 'cal-next') {
      const base = new Date(calView.y, calView.m - 1 + (act === 'cal-next' ? 1 : -1), 1);
      calView = { y: base.getFullYear(), m: base.getMonth() + 1 };
      twRefreshCalendars();
      return;
    }
    if (act === 'cal-today') {
      const t = storeRef.today().split('-').map(Number);
      calView = { y: t[0], m: t[1] };
      calSelected = storeRef.today();
      twRefreshCalendars();
      return;
    }
    if (act === 'cal-pick') {
      const ds = actEl.dataset.date || '';
      calSelected = calSelected === ds ? null : ds;
      if (calSelected) {
        const p = calSelected.split('-').map(Number);
        if (p.length === 3) calView = { y: p[0], m: p[1] };
      }
      twRefreshCalendars();
      return;
    }
    if (act === 'cal-check') {
      const id = actEl.dataset.id;
      if (id) storeRef.toggleDone(id);
      return;
    }
    if (act === 'cal-edit') {
      const id = actEl.dataset.id;
      if (id && uiRef && uiRef.openInlineEditor) uiRef.openInlineEditor(id, 'today');
      return;
    }
  });

  document.addEventListener('submit', (e) => {
    const form = e.target && e.target.closest ? e.target.closest('[data-tw-form], [data-tw-cal-add]') : null;
    if (!form) return;
    e.preventDefault();
    if (form.dataset.twForm === 'timer') {
      const inp = form.querySelector('[data-tw-custom-input]');
      const val = Number(inp ? inp.value : 0);
      if (!Number.isFinite(val) || val < 1 || val > 180) {
        if (uiRef && uiRef.toast) uiRef.toast('1분에서 180분 사이로 입력해 주세요.', 'warn');
        return;
      }
      twSetTimerMinutes(val);
      const root = form.closest('.tw-timer, .tw-focus');
      const panel = root && root.querySelector('[data-tw-settings]');
      if (panel) panel.hidden = true;
      const btn = root && root.querySelector('[data-tw-act="timer-settings"], [data-tw-act="focus-settings"]');
      if (btn) btn.setAttribute('aria-expanded', 'false');
      if (uiRef && uiRef.toast) uiRef.toast(`집중 도구 타이머를 ${timer.minutes}분으로 설정했어요.`);
      notifyLayoutChange();
      return;
    }
    if (form.dataset.twCalAdd) {
      const date = form.dataset.twCalAdd;
      const inp = form.querySelector('[data-tw-cal-input]');
      const val = inp ? inp.value.trim() : '';
      if (!val) { if (inp && inp.focus) inp.focus(); return; }
      const created = storeRef.addItem({ title: val, type: 'task', category: 'life', dueAt: date, scheduledAt: null, source: 'manual' }, { label: '날짜에 할 일 추가' });
      if (created && uiRef && uiRef.toast) {
        uiRef.toast(`‘${val}’을(를) ${date.slice(5).replace('-', '/')}에 추가했어요.`, 'success', {
          actionLabel: '되돌리기',
          onAction: () => { storeRef.undo(); },
        });
      }
      twRefreshCalendars();
      return;
    }
  });

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) tick();
    });
    window.addEventListener('focus', () => tick());
    window.addEventListener('storage', (e) => {
      if (e.key === TIMER_KEY) { timer = loadTimer(); updateAll(); }
      if (e.key === STOPWATCH_KEY) { stopwatch = loadSw(); updateAll(); }
    });
  }
  if (timer.running && twTimerRemainingMs() <= 0) {
    timer.running = true;
    completeTimer();
  } else {
    updateAll();
  }
  if (timer.running || stopwatch.running) ensureTicker();
}

/** 테스트·초기화용 — 현재 타이머/스톱워치 상태를 저장본에서 다시 읽는다 */
export function twReloadFromStorage() {
  timer = loadTimer();
  stopwatch = loadSw();
  updateAll();
  if (timer.running || stopwatch.running) ensureTicker();
}
