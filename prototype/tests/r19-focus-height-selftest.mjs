import assert from 'node:assert/strict';

// 이벤트와 생성 직후 HTML을 확인한다. 실제 픽셀 높이는 브라우저 테스트가 별도로 필요하다.
const handlers = {};
let layoutChanges = 0;
globalThis.window = { localStorage: { getItem: () => null, setItem: () => {} }, addEventListener() {} };
globalThis.document = { querySelectorAll: () => [], addEventListener: (type, handler) => { handlers[type] = handler; } };
const { twFocusHtml, initTimeWidgets } = await import('../src/timewidgets.js');
initTimeWidgets({ store: {}, onLayoutChange: () => { layoutChanges += 1; } });

function visiblePanes() {
  const html = twFocusHtml();
  return {
    timer: !/data-tw-pane="timer" hidden/.test(html),
    stopwatch: !/data-tw-pane="stopwatch" hidden/.test(html),
  };
}
function clickTab(tab) {
  const control = { dataset: { twAct: 'tab', tab }, closest: () => null };
  handlers.click({ target: { closest: () => control }, preventDefault() {}, stopPropagation() {} });
}
assert.deepEqual(visiblePanes(), { timer: true, stopwatch: false });
clickTab('stopwatch');
assert.deepEqual(visiblePanes(), { timer: false, stopwatch: true });
clickTab('timer');
assert.deepEqual(visiblePanes(), { timer: true, stopwatch: false });
assert.equal(layoutChanges, 2);
console.log('집중 도구 모드 렌더 및 재배치 알림: 통과');
