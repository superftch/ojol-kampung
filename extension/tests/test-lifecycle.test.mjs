import test from "node:test";
import assert from "node:assert/strict";
import { createLifecycle, startAll, startFeature } from "../src/shared/lifecycle.ts";
import { runModule } from "./helpers/bundle.mjs";

function fakeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  };
}

function fakeTimers() {
  let seq = 0;
  const live = new Map();
  return {
    live,
    setInterval: (fn, ms) => { live.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => live.delete(h),
    setTimeout: (fn, ms) => { live.set(++seq, { fn, ms, kind: "timeout" }); return seq; },
    clearTimeout: (h) => live.delete(h),
    fire(h) { const t = live.get(h); if (t.kind === "timeout") live.delete(h); t.fn(); }
  };
}

test("lifecycle: dispose melepas listener, interval, timeout, dan penutup lain sekali saja", () => {
  const timers = fakeTimers();
  const target = fakeTarget();
  const life = createLifecycle(timers);
  const seen = [];
  life.listen(target, "ping", (e) => seen.push(e.type));
  life.interval(() => seen.push("tick"), 40);
  life.timeout(() => seen.push("later"), 100);
  let closed = 0;
  life.add(() => { closed++; });
  life.add(() => { throw new Error("penutup rusak"); });
  assert.equal(life.size, 5);

  target.dispatchEvent({ type: "ping" });
  timers.fire(1);
  assert.deepEqual(seen, ["ping", "tick"]);

  // Timeout yang sudah jalan lepas dari daftar sendiri.
  timers.fire(2);
  assert.equal(life.size, 4);

  life.dispose();
  assert.equal(life.disposed, true);
  assert.equal(target.count(), 0);
  assert.equal(timers.live.size, 0);
  assert.equal(closed, 1, "penutup yang melempar tidak menghalangi yang lain");
  life.dispose();
  assert.equal(closed, 1, "dispose idempoten");

  // Setelah dispose: pendaftaran baru tidak menempel, penutup langsung dijalankan.
  life.listen(target, "ping", () => {});
  life.interval(() => {}, 10);
  life.add(() => { closed++; });
  assert.equal(target.count(), 0);
  assert.equal(timers.live.size, 0);
  assert.equal(closed, 2);
});

test("lifecycle: pelepas individual mencabut satu sumber daya lebih awal", () => {
  const timers = fakeTimers();
  const target = fakeTarget();
  const life = createLifecycle(timers);
  const off = life.listen(target, "x", () => {});
  const stopTick = life.interval(() => {}, 5);
  off();
  stopTick();
  off();
  assert.equal(target.count(), 0);
  assert.equal(timers.live.size, 0);
  assert.equal(life.size, 0);
});

test("mancing runtime: stop() dari start() melepas semua listener global, loop, dan HUD", () => {
  const timers = fakeTimers();
  const win = fakeTarget();
  const doc = fakeTarget();
  const removed = [];
  const store = new Map();
  const sent = [];
  doc.hidden = false;
  doc.getElementById = (id) => (id === "ks-mancing-hud" ? { remove: () => removed.push(id) } : null);
  doc.querySelector = () => null;
  doc.querySelectorAll = () => [];
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: win,
    document: doc,
    location: { pathname: "/kota" },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    chrome: {
      runtime: { id: "test", sendMessage: (msg, cb) => { sent.push(msg); cb?.({ ok: true }); }, getManifest: () => ({ version: "3.0.0" }), lastError: undefined },
      storage: { local: { get: (_k, cb) => cb?.({}), set: (_v, cb) => cb?.() }, onChanged: { addListener() {} } }
    },
    performance: { now: () => 0 },
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    KeyboardEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init); } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    fetch: async () => ({ ok: false, status: 0, json: async () => null })
  };
  sandbox.window.location = sandbox.location;
  const ns = runModule("features/mancing/content.ts", sandbox);
  const stop = ns.start({ presentation: "legacy" });
  assert.equal(typeof stop, "function", "start() mengembalikan stop()");

  const windowEvents = [...win.listeners].filter(([, s]) => s.size).map(([t]) => t).sort();
  assert.deepEqual(windowEvents, ["keydown", "ks_mancing_bait_lost", "ks_mancing_cast_started", "ks_mancing_data_update", "pagehide", "popstate"]);
  assert.equal(doc.count(), 1, "visibilitychange");
  const intervals = () => [...timers.live.values()].filter((t) => t.kind === "interval");
  // Di luar /mancing hanya penjaga halaman 1 dtk; loop 40ms tidak berjalan.
  assert.deepEqual(intervals().map((t) => t.ms), [1000], "hanya penjaga halaman di luar /mancing");
  const watcher = intervals()[0];

  // Masuk /mancing: loop 40ms menyala; keluar lagi: loop berhenti & HUD dicabut.
  sandbox.location.pathname = "/mancing";
  watcher.fn();
  assert.deepEqual(intervals().map((t) => t.ms).sort((a, b) => a - b), [40, 1000], "loop utama 40ms di /mancing");
  sandbox.location.pathname = "/kota";
  watcher.fn();
  assert.deepEqual(intervals().map((t) => t.ms), [1000], "loop 40ms berhenti di luar /mancing");
  assert.deepEqual(removed, ["ks-mancing-hud"]);

  stop();
  assert.equal(win.count(), 0, "semua listener window dilepas");
  assert.equal(doc.count(), 0, "listener document dilepas");
  assert.equal([...timers.live.values()].filter((t) => t.kind === "interval").length, 0, "loop & heartbeat berhenti");
  assert.equal(timers.live.size, 0, "timeout tertunda (jeda aksi, pulsa kemudi) ikut dibatalkan");
  assert.deepEqual(removed, ["ks-mancing-hud", "ks-mancing-hud"]);
  stop();
});

test("startAll: kegagalan satu fitur tidak menghentikan fitur lain; stop gabungan terbalik & sekali", () => {
  const log = [];
  const errors = [];
  const stop = startAll([
    ["a", () => { log.push("start a"); return () => log.push("stop a"); }],
    ["rusak", () => { throw new Error("boom"); }],
    ["void", () => { log.push("start void"); }],
    ["c", () => { log.push("start c"); return () => log.push("stop c"); }]
  ], (name, error) => errors.push([name, error.message]));
  assert.deepEqual(log, ["start a", "start void", "start c"]);
  assert.deepEqual(errors, [["rusak", "boom"]]);
  stop();
  stop();
  assert.deepEqual(log.slice(3), ["stop c", "stop a"]);
});

test("startFeature: badan yang melempar melepas sumber daya yang sudah terdaftar", () => {
  const removed = [];
  const target = { addEventListener() {}, removeEventListener: (type) => removed.push(type) };
  let cleared = 0;
  const timers = { setInterval: () => 1, clearInterval: () => { cleared++; }, setTimeout: () => 2, clearTimeout() {} };
  assert.throws(() => startFeature((life) => {
    life.listen(target, "ks_a", () => {});
    life.interval(() => {}, 10);
    throw new Error("gagal di tengah");
  }, timers), /gagal di tengah/);
  assert.deepEqual(removed, ["ks_a"]);
  assert.equal(cleared, 1);

  const stop = startFeature((life) => { life.listen(target, "ks_b", () => {}); }, timers);
  stop();
  assert.deepEqual(removed, ["ks_a", "ks_b"]);
});
