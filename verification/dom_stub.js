/* Life OS v3.0 — 가짜 DOM 스텁 스모크 테스트용 (실제 브라우저 아님!)
 * 목적: app.js·canvas.js·mobile.js 의 모듈 초기화와 렌더 함수들이
 *       ReferenceError/TypeError 없이 끝까지 실행되는지 확인한다.
 * 실제 레이아웃·이벤트·IndexedDB 를 검증하지 못한다 → 브라우저 수동 확인 필요.
 */
(function () {
  var errors = [];
  function noop() {}

  function makeClassList() {
    var set = {};
    return {
      add: function () {
        for (var i = 0; i < arguments.length; i++) set[arguments[i]] = true;
      },
      remove: function () {
        for (var i = 0; i < arguments.length; i++) delete set[arguments[i]];
      },
      toggle: function (k, f) {
        if (f === undefined) f = !set[k];
        if (f) set[k] = true;
        else delete set[k];
        return !!set[k];
      },
      contains: function (k) {
        return !!set[k];
      },
    };
  }

  function makeStyle() {
    var s = {};
    return new Proxy(s, {
      get: function (t, k) {
        if (k === 'setProperty') return function (a, b) { t[a] = b; };
        return t[k] === undefined ? '' : t[k];
      },
      set: function (t, k, v) {
        t[k] = v;
        return true;
      },
    });
  }

  function makeCtx() {
    return {
      clearRect: noop, fillRect: noop, strokeRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop, fill: noop, arc: noop, closePath: noop,
      fillStyle: '', strokeStyle: '', globalAlpha: 1, lineWidth: 1,
    };
  }

  function makeEl(tag) {
    var el = {
      tagName: String(tag || 'div').toUpperCase(),
      nodeName: String(tag || 'div').toUpperCase(),
      style: makeStyle(),
      classList: makeClassList(),
      dataset: {},
      children: [],
      childNodes: [],
      innerHTML: '',
      textContent: '',
      value: '',
      checked: false,
      hidden: false,
      disabled: false,
      selected: false,
      offsetWidth: 300,
      offsetHeight: 120,
      clientWidth: 1440,
      clientHeight: 860,
      scrollTop: 0,
      scrollHeight: 0,
      parentElement: null,
      nextSibling: null,
      firstElementChild: null,
      _attrs: {},
      setAttribute: function (k, v) {
        this._attrs[k] = String(v);
      },
      removeAttribute: function (k) {
        delete this._attrs[k];
      },
      getAttribute: function (k) {
        return this._attrs[k] === undefined ? null : this._attrs[k];
      },
      appendChild: function (c) {
        this.children.push(c);
        if (c) c.parentElement = this;
        return c;
      },
      insertBefore: function (c) {
        this.children.unshift(c);
        return c;
      },
      prepend: function (c) {
        this.children.unshift(c);
        if (c) c.parentElement = this;
        return c;
      },
      append: function () {
        for (var i = 0; i < arguments.length; i++) this.appendChild(arguments[i]);
      },
      remove: function () {
        if (this.parentElement && this.parentElement.children) {
          var i = this.parentElement.children.indexOf(this);
          if (i >= 0) this.parentElement.children.splice(i, 1);
        }
        this.parentElement = null;
      },
      contains: function () {
        return false;
      },
      addEventListener: noop,
      removeEventListener: noop,
      dispatchEvent: function () {
        return true;
      },
      querySelector: function (sel) {
        if (typeof sel === 'string' && sel.charAt(0) === '#' && globalThis.document && globalThis.document.querySelector) {
          // id 셀렉터는 문서 전역에서 같은 요소를 돌려준다(스텁)
          return globalThis.document.querySelector(sel);
        }
        if (!this._qcache) this._qcache = {};
        if (!this._qcache[sel]) this._qcache[sel] = makeEl(sel);
        return this._qcache[sel];
      },
      querySelectorAll: function () {
        return [];
      },
      closest: function () {
        return null;
      },
      matches: function () {
        return false;
      },
      focus: noop,
      blur: noop,
      select: noop,
      click: noop,
      scrollIntoView: noop,
      setPointerCapture: noop,
      releasePointerCapture: noop,
      getBoundingClientRect: function () {
        return { left: 0, top: 0, right: 1440, bottom: 860, width: 1440, height: 860, x: 0, y: 0 };
      },
      getContext: function () {
        return makeCtx();
      },
    };
    Object.defineProperty(el, 'firstElementChild', {
      get: function () {
        return this.children.length ? this.children[0] : null;
      },
    });
    Object.defineProperty(el, 'lastElementChild', {
      get: function () {
        return this.children.length ? this.children[this.children.length - 1] : null;
      },
    });
    return el;
  }

  var doc = {
    body: makeEl('body'),
    documentElement: makeEl('html'),
    activeElement: null,
    querySelector: function (sel) {
      if (sel === 'body') return doc.body;
      if (!doc._qcache) doc._qcache = {};
      if (!doc._qcache[sel]) doc._qcache[sel] = makeEl(sel);
      return doc._qcache[sel];
    },
    querySelectorAll: function () {
      return [];
    },
    createElement: function (tag) {
      return makeEl(tag);
    },
    createElementNS: function (ns, tag) {
      return makeEl(tag);
    },
    createTextNode: function (t) {
      return makeEl('#text');
    },
    addEventListener: noop,
    removeEventListener: noop,
    elementFromPoint: function () {
      return null;
    },
    getElementById: function (id) {
      return makeEl('#' + id);
    },
  };

  var storeMap = {};
  var sessionStorage = {
    getItem: function (k) {
      return storeMap[k] === undefined ? null : storeMap[k];
    },
    setItem: function (k, v) {
      storeMap[k] = String(v);
    },
    removeItem: function (k) {
      delete storeMap[k];
    },
  };

  var win = {
    innerWidth: 1440,
    innerHeight: 900,
    document: doc,
    sessionStorage: sessionStorage,
    localStorage: sessionStorage,
    addEventListener: noop,
    removeEventListener: noop,
    requestAnimationFrame: function (fn) { return setTimeout(fn, 0); },
    setTimeout: function () { return 0; },
    clearTimeout: noop,
    Event: function (type) { this.type = type; },
    KeyboardEvent: function (type, init) { this.type = type; this.key = (init || {}).key; },
  };

  globalThis.window = win;
  globalThis.document = doc;
  globalThis.sessionStorage = sessionStorage;
  globalThis.addEventListener = noop;
  globalThis.removeEventListener = noop;
  globalThis.setTimeout = function () { return 0; };
  globalThis.clearTimeout = noop;
  globalThis.requestAnimationFrame = function () { return 0; };
  globalThis.console = { log: noop, warn: noop, error: function () {} };
  globalThis.TextEncoder = function () {};
  globalThis._smoke = { makeEl: makeEl, errors: errors, noop: noop };
})();
