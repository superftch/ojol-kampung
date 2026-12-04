// Sandbox vm content script Mancing (R6.0 MAN-X04, R6.2D workspace): DOM tiruan (id dari innerHTML), timer
// manual, localStorage, dan window dengan listener terhitung. Tanpa jaringan: fetch selalu 503 kecuali diganti.

export function fakeTimers() {
  let seq = 0;
  const live = new Map();
  return {
    live,
    setInterval: (fn, ms) => { live.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => live.delete(h),
    setTimeout: (fn, ms) => { live.set(++seq, { fn, ms, kind: "timeout" }); return seq; },
    clearTimeout: (h) => live.delete(h),
    fire(h) { const t = live.get(h); if (!t) return; if (t.kind === "timeout") live.delete(h); t.fn(); }
  };
}

export function fakeDom() {
  const byId = new Map();
  const allListeners = new Set();
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(), nodeType: 1, id: "", className: "", title: "", style: {}, dataset: {}, attrs: {}, textContent: "", _html: "",
      checked: false, value: "", disabled: false, hidden: false, isConnected: false, offsetWidth: 320, offsetHeight: 300, children: [],
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      _listeners: listeners,
      set innerHTML(v) {
        this._html = v;
        for (const m of String(v).matchAll(/id="([^"]+)"/g)) {
          const child = makeEl("div");
          child.id = m[1];
          child.isConnected = this.isConnected;
          child.owner = this;
          byId.set(m[1], child);
        }
      },
      get innerHTML() { return this._html; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      hasAttribute(k) { return k in this.attrs; },
      appendChild(child) { child.isConnected = true; if (child.id) byId.set(child.id, child); for (const c of byId.values()) if (c.owner === child) c.isConnected = true; return child; },
      append() {},
      insertAdjacentHTML() {},
      querySelector(sel) { const m = /^#(.+)$/.exec(sel); return m ? byId.get(m[1]) ?? null : null; },
      querySelectorAll: () => [],
      closest() { return null; },
      contains() { return false; },
      focus() {}, blur() {}, click() {},
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); allListeners.add(listeners); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300 }),
      remove() {
        this.isConnected = false;
        if (byId.get(this.id) === this) byId.delete(this.id);
        for (const [id, c] of [...byId]) if (c.owner === this) { c.isConnected = false; byId.delete(id); }
      }
    };
    return el;
  };
  const head = makeEl("head");
  const document = {
    readyState: "complete", hidden: false, visibilityState: "visible",
    body: makeEl("body"), head, documentElement: Object.assign(makeEl("html"), { clientWidth: 1280, clientHeight: 720 }),
    getElementById: (id) => byId.get(id) ?? null,
    createElement: makeEl,
    createTextNode: (t) => ({ textContent: t }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {},
    get activeElement() { return null; }
  };
  document.body.isConnected = true;
  return { byId, document };
}

export function mancingSandbox() {
  const dom = fakeDom();
  const timers = fakeTimers();
  const store = new Map();
  const winListeners = new Map();
  const fetches = [];
  const location = { pathname: "/", href: "https://www.kampungsebelah.com/", origin: "https://www.kampungsebelah.com", search: "", hash: "" };
  const window = {
    innerWidth: 1280, innerHeight: 720, location,
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev); return true; },
    open: () => null,
    getComputedStyle: () => ({ getPropertyValue: () => "" })
  };
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window, location, document: dom.document, navigator: { userAgent: "test", language: "en" },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    chrome: {
      runtime: { id: "test", sendMessage() {}, connect: () => ({ onMessage: { addListener() {} }, onDisconnect: { addListener() {} }, postMessage() {}, disconnect() {} }), onMessage: { addListener() {}, removeListener() {} }, lastError: null },
      storage: { local: { get(_k, cb) { cb?.({}); return Promise.resolve({}); }, set(_v, cb) { cb?.(); return Promise.resolve(); } }, onChanged: { addListener() {}, removeListener() {} } }
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    PopStateEvent: class { constructor(type) { this.type = type; } },
    HTMLElement: class {}, HTMLInputElement: class {}, HTMLButtonElement: class {}, Element: class {},
    MutationObserver: class { observe() {} disconnect() {} },
    WebSocket: class { constructor() { this.readyState = 0; } send() {} close() {} addEventListener() {} },
    performance: { now: () => Date.now() },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    setInterval: timers.setInterval, clearInterval: timers.clearInterval,
    setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout,
    fetch: async (url, opts) => { fetches.push({ url: String(url), method: opts?.method || "GET" }); return { ok: false, status: 503, json: async () => ({}), text: async () => "" }; }
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  window.document = dom.document;
  return { sandbox, dom, timers, winListeners, location, fetches, store };
}
