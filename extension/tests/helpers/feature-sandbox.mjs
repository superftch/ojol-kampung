// Sandbox content script untuk tes R6.0: DOM tiruan (id dari innerHTML), Navigation API tiruan,
// chrome.storage dengan onChanged, dan timer manual. Navigasi = ganti pathname + `currententrychange`.

export function fakeDom() {
  const byId = new Map();
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      _listeners: listeners,
      click() { this.onclick?.({}); for (const fn of [...(listeners.get("click") || [])]) fn({ preventDefault() {}, stopPropagation() {} }); },
      tagName: String(tag).toUpperCase(), id: "", className: "", title: "", dataset: {}, attrs: {}, textContent: "", _html: "",
      style: { setProperty() {} }, checked: false, value: "", disabled: false, hidden: false, isConnected: false, offsetWidth: 320, offsetHeight: 300,
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      set innerHTML(v) {
        this._html = v;
        for (const m of String(v).matchAll(/id="([^"]+)"/g)) { const c = makeEl("div"); c.id = m[1]; c.owner = this; byId.set(m[1], c); }
      },
      get innerHTML() { return this._html; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(child) { child.isConnected = true; if (child.id) byId.set(child.id, child); return child; },
      querySelector(sel) { const m = /^#([\w-]+)$/.exec(sel); return m ? byId.get(m[1]) ?? null : null; },
      querySelectorAll: () => [],
      closest() { return null; },
      contains: (c) => c?.isConnected === true,
      focus() {}, blur() {},
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300 }),
      remove() { this.isConnected = false; if (byId.get(this.id) === this) byId.delete(this.id); }
    };
    return el;
  };
  const document = {
    readyState: "complete", hidden: false, visibilityState: "visible",
    body: makeEl("body"), head: makeEl("head"), documentElement: { clientWidth: 1280, clientHeight: 720 },
    getElementById: (id) => byId.get(id) ?? null,
    createElement: makeEl,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}
  };
  document.body.isConnected = true;
  return { byId, document };
}

export function fakeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  };
}

/** Sandbox content script: Navigation API tiruan, chrome.storage dengan onChanged, timer manual. */
export function sandboxFor(pathname, { stored = {}, fetch } = {}) {
  const dom = fakeDom();
  const nav = fakeTarget();
  const win = Object.assign(fakeTarget(), { innerWidth: 1280, innerHeight: 720, location: { pathname }, open: () => null });
  const timers = new Map();
  let seq = 0;
  const store = new Map();
  const storage = { ...stored };
  const storageListeners = new Set();
  const fetches = [];
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: win, navigation: nav, document: dom.document,
    get location() { return win.location; },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    chrome: {
      runtime: { id: "t", sendMessage: async () => null, onMessage: { addListener() {}, removeListener() {} } },
      storage: {
        local: {
          get(keys, cb) { const out = {}; for (const k of [].concat(keys)) if (k in storage) out[k] = storage[k]; cb?.(out); return Promise.resolve(out); },
          set(v, cb) {
            const changes = {};
            for (const [k, nv] of Object.entries(v)) { changes[k] = { oldValue: storage[k], newValue: nv }; storage[k] = nv; }
            for (const fn of [...storageListeners]) fn(changes, "local");
            cb?.(); return Promise.resolve();
          }
        },
        onChanged: { addListener: (fn) => storageListeners.add(fn), removeListener: (fn) => storageListeners.delete(fn) }
      }
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    Event: class { constructor(type) { this.type = type; } },
    HTMLElement: class {},
    MutationObserver: class { constructor() { this.active = false; observers.push(this); } observe() { this.active = true; } disconnect() { this.active = false; } },
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => timers.delete(h),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms, kind: "timeout" }); return seq; },
    clearTimeout: (h) => timers.delete(h),
    performance: { now: () => Date.now() },
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    fetch: async (url, opts) => { fetches.push({ url: String(url), method: opts?.method || "GET" }); return fetch ? fetch(url, opts) : { ok: false, status: 503, json: async () => null, text: async () => "" }; }
  };
  const observers = [];
  sandbox.globalThis = sandbox;
  const go = (path) => { win.location.pathname = path; nav.dispatchEvent({ type: "currententrychange" }); };
  const setStored = (k, v) => sandbox.chrome.storage.local.set({ [k]: v });
  return { sandbox, dom, win, nav, timers, go, setStored, observers, fetches };
}

