import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const injectCode = fs.readFileSync(path.join(dir, "futsal-inject.js"), "utf-8");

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
    setInterval(fn) {
      intervalFn = fn;
      return 1;
    },
    addEventListener(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of (listeners[ev.type] || []).slice()) fn(ev);
      return true;
    },
    document: {
      querySelector(sel) {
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
  vm.runInContext(injectCode, ctx, { filename: "futsal-inject.js" });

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
    makeInput: () => makeInput(ctx.Set),
    snapshots,
    setDom(selector, el) {
      activeSelectors = new Map();
      if (selector && el) activeSelectors.set(selector, el);
    },
    tick() {
      intervalFn();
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
