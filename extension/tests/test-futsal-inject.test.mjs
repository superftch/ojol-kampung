import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
import { runModule } from "./helpers/bundle.mjs";

function makeStadium(sayaId = 1) {
  return {
    opts: { sayaId },
    scene: {},
    camera: {},
    disposed: false,
    arahLayar() {
      return { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 };
    },
    render() {}
  };
}

function makeInput(SetCtor = Set) {
  return { jx: 0, jy: 0, tendang: false, jenis: null, kencang: false, kunci: new SetCtor() };
}

function makeFiberElement(stadiumRef, inputRef) {
  return {
    __reactFiber$test: {
      memoizedState: null,
      return: {
        memoizedState: {
          memoizedState: stadiumRef,
          next: {
            memoizedState: inputRef,
            next: null
          }
        },
        return: null
      }
    }
  };
}

function createHarness() {
  let intervalFn = null;
  let intervalMs = 0;
  let elapsedInPeriod = 0;
  const listeners = {};
  const snapshots = [];
  let activeSelectors = new Map();

  const win = {
    Set,
    console: { log() {}, warn() {}, error() {} },
    CustomEvent: class {
      constructor(type, init) {
        this.type = type;
        this.detail = init && init.detail;
      }
    },
    setInterval(fn, ms) {
      intervalFn = fn;
      intervalMs = ms;
      elapsedInPeriod = 0;
      return 1;
    },
    clearInterval() {
      intervalFn = null;
    },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    removeEventListener(type, fn) {
      listeners[type] = (listeners[type] || []).filter((f) => f !== fn);
    },
    dispatchEvent(ev) {
      for (const fn of (listeners[ev.type] || []).slice()) fn(ev);
      return true;
    },
    document: {
      queries: 0,
      querySelector(sel) {
        this.queries++;
        for (const part of sel.split(",").map((s) => s.trim())) {
          if (activeSelectors.has(part)) return activeSelectors.get(part);
        }
        return null;
      }
    }
  };
  win.window = win;
  win.globalThis = win;

  win.addEventListener("ks_futsal_state", (e) => snapshots.push(e.detail));

  const ctx = vm.createContext(win);
  const stop = runModule("features/futsal/page.ts", ctx).start();

  const sampleState = (pemilik = -1) => ({
    skor: [2, 1],
    sisa: 147,
    fase: "main",
    faseT: 0,
    bola: { x: 1, y: 0.11, z: -2, vx: 0, vz: 0, pemilik, sentuh: -1, lindungT: 0.25 },
    pemain: [
      { id: 1, tim: 0, kiper: false, manusia: true, x: 0, z: 0, vx: 0, vz: 0, arah: 0, stamina: 0.9, jedaRebut: 0.4, lepasT: 0 },
      { id: 6, tim: 1, kiper: false, manusia: true, x: 3, z: 1, vx: 0, vz: 0, arah: Math.PI, stamina: 0.85, jedaRebut: 0, lepasT: 0.1 }
    ]
  });

  return {
    win,
    stop,
    listeners,
    get running() { return intervalFn !== null; },
    get intervalMs() { return intervalMs; },
    get queries() { return win.document.queries; },
    makeInput: () => makeInput(ctx.Set),
    snapshots,
    setDom(selector, el) {
      activeSelectors = new Map();
      if (selector && el) activeSelectors.set(selector, el);
    },
    tick() {
      intervalFn();
    },
    /** Majukan jam tiruan: interval yang terpasang saat itu berbunyi sesuai periodenya. */
    elapse(ms) {
      for (let t = 0; t < ms; t++) {
        if (!intervalFn) return;
        if (++elapsedInPeriod >= intervalMs) { elapsedInPeriod = 0; intervalFn(); }
      }
    },
    sendCmd(detail) {
      win.dispatchEvent(new win.CustomEvent("ks_futsal_cmd", { detail }));
    },
    sampleState
  };
}

test("futsal-inject attaches to FutsalLatihan ([data-testid=futsal-layar])", () => {
  const h = createHarness();
  const stadium = makeStadium(1);
  const input = h.makeInput();
  h.setDom('[data-testid="futsal-layar"]', makeFiberElement({ current: stadium }, { current: input }));

  h.tick(); // wraps stadium.render, waiting for first render frame
  assert.equal(h.snapshots.length, 0);

  stadium.render(h.sampleState(1), 0.016);
  h.tick();

  assert.equal(h.snapshots.length, 1);
  assert.equal(h.snapshots[0].active, true);
  assert.equal(h.snapshots[0].myId, 1);
  assert.equal(h.snapshots[0].hasInput, true);
  assert.equal(h.snapshots[0].bola.lindungT, 0.25);
  assert.equal(h.snapshots[0].pemain[0].jedaRebut, 0.4);
  assert.equal(h.snapshots[0].pemain[1].lepasT, 0.1);
  assert.deepEqual([...h.snapshots[0].skor], [2, 1]);

  h.sendCmd({ action: "input", jx: 0.5, jy: -0.7, kencang: true, tendang: true, jenis: "tembak" });
  assert.equal(input.jx, 0.5);
  assert.equal(input.jy, -0.7);
  assert.equal(input.kencang, true);
  assert.equal(input.tendang, true);
  assert.equal(input.jenis, "tembak");

  h.sendCmd({ action: "release" });
  assert.equal(input.jx, 0);
  assert.equal(input.tendang, false);
  assert.equal(input.jenis, null);
});

test("futsal-inject attaches to FutsalLive ([data-testid=futsal-live]), handles lobby delay, disposed stadium replacement, and exit", () => {
  const h = createHarness();
  const stadiumRef = { current: null };
  const input = h.makeInput();
  h.setDom('[data-testid="futsal-live"]', makeFiberElement(stadiumRef, { current: input }));

  // Lobby / connecting before Stadium is constructed
  h.tick();
  assert.equal(h.snapshots.length, 0);

  // Stadium mounts as spectator/cadangan (sayaId = -1)
  const specStadium = makeStadium(-1);
  stadiumRef.current = specStadium;
  h.tick(); // wraps specStadium
  specStadium.render(h.sampleState(-1), 0.016);
  h.tick();

  assert.equal(h.snapshots.at(-1).active, true);
  assert.equal(h.snapshots.at(-1).myId, -1);

  // User promoted to player slot on team 1 (sayaId = 6): old Stadium disposed, new Stadium created
  specStadium.disposed = true;
  const playStadium = makeStadium(6);
  stadiumRef.current = playStadium;
  h.tick(); // detects disposed, re-scans, wraps playStadium; lastState reset -> active: false transition
  assert.equal(h.snapshots.at(-1).active, false);

  playStadium.render(h.sampleState(6), 0.016);
  h.tick();
  assert.equal(h.snapshots.at(-1).active, true);
  assert.equal(h.snapshots.at(-1).myId, 6);
  assert.equal(h.snapshots.at(-1).hasInput, true);

  h.sendCmd({ action: "input", jx: -0.8, jy: 0.2, kencang: false, tendang: false, jenis: null });
  assert.equal(input.jx, -0.8);
  assert.equal(input.jy, 0.2);

  // User exits FutsalLive
  h.setDom(null, null);
  h.tick();
  assert.equal(h.snapshots.at(-1).active, false);
});

test("futsal-inject: perintah tak valid tidak menulis nilai rusak ke input game", async () => {
  const { applyFutsalCommand, buildFutsalSnapshot, isInputRef } = await import("../src/features/futsal/page.ts");
  const input = makeInput();
  applyFutsalCommand(input, { action: "input", jx: Number.NaN, jy: Infinity, kencang: 1, tendang: "", jenis: 42 });
  assert.deepEqual({ jx: input.jx, jy: input.jy, kencang: input.kencang, tendang: input.tendang, jenis: input.jenis },
    { jx: 0, jy: 0, kencang: true, tendang: false, jenis: null });
  applyFutsalCommand(input, null);
  applyFutsalCommand(input, { action: "hapus-semua" });
  assert.equal(input.jx, 0);
  assert.equal(isInputRef({ jx: 0, jy: 0, kunci: [] }), false);

  // Entri pemain null dari state game dilewati, bukan melempar.
  const snap = buildFutsalSnapshot(makeStadium(3), false, { bola: null, pemain: [null, { id: 3, stamina: "x" }] });
  assert.equal(snap.myId, 3);
  assert.equal(snap.bola, null);
  assert.deepEqual(snap.pemain.map((p) => [p.id, p.stamina]), [[3, 1]]);
  assert.deepEqual(snap.skor, [0, 0]);
});

test("futsal-inject: stop() melepas listener, loop 16 ms, dan global debug", () => {
  const h = createHarness();
  assert.equal(typeof h.win.__KS_FUTSAL_DEBUG?.getLogs, "function");
  assert.equal(h.running, true);
  h.stop();
  assert.equal(h.running, false);
  assert.equal((h.listeners.ks_futsal_cmd || []).length, 0);
  assert.equal((h.listeners.ks_futsal_debug_sync || []).length, 0);
  assert.equal(h.win.__KS_FUTSAL_DEBUG, undefined);
});

test("futsal-inject: tanpa elemen futsal hanya memindai DOM tiap 30 tick; saat elemen ada, tiap tick", () => {
  // R6.0: laju pemindaian sama dengan sebelumnya (diam: 1 per 30 x 16 ms; ada elemen/laga: tiap 16 ms),
  // tetapi saat diam timer sendiri berjalan tiap 480 ms, bukan 16 ms yang 29 dari 30 tick-nya kosong.
  const h = createHarness();
  assert.equal(h.intervalMs, 16 * 30, "diam: satu callback per periode pindai");
  h.elapse(90 * 16);
  assert.equal(h.queries, 3, "90 tick di halaman lain = 3 pemindaian (bukan 90)");
  assert.equal(h.snapshots.length, 0);

  const stadium = makeStadium(1);
  h.setDom('[data-testid="futsal-layar"]', makeFiberElement({ current: stadium }, { current: h.makeInput() }));
  h.elapse(30 * 16);
  assert.equal(h.intervalMs, 16, "elemen futsal ditemukan dalam <= 30 tick: kembali ke 16 ms");
  const found = h.queries;
  stadium.render(h.sampleState(1), 0.016);
  h.elapse(16);
  assert.equal(h.snapshots.at(-1).active, true, "Stadion ditemukan dalam <= 30 tick");
  h.elapse(5 * 16);
  assert.ok(h.queries - found >= 6, "selama elemen futsal ada, setiap tick memindai");

  // Elemen hilang dan laga selesai: snapshot nonaktif dikirim sekali, lalu kembali ke laju diam.
  h.setDom(null, null);
  h.elapse(16);
  assert.equal(h.snapshots.at(-1).active, false);
  h.elapse(16);
  assert.equal(h.intervalMs, 16 * 30);
});
