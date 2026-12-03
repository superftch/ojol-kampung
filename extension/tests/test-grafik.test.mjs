// Grafik: kebijakan murni diuji lewat import, pengatur render dunia halaman di vm dengan renderer,
// gerbang frame `irama`, dan fiber React tiruan.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { runModule } from "./helpers/bundle.mjs";

const g = await import("../src/features/grafik/engine.ts");
const rt = await import("../src/features/grafik/rtrw.ts");
const { GRAFIK_MODE_HINTS, POPUP_SWITCHES } = await import("../src/entrypoints/popup/popup.ts");

test("grafik: setelan tersimpan & detail event divalidasi", () => {
  assert.deepEqual(g.readStoredGrafikConfig(undefined), { mode: "asli", afk: false });
  assert.deepEqual(g.readStoredGrafikConfig({ ks_grafik_mode: "optimal", ks_grafik_afk: true }), { mode: "optimal", afk: true });
  assert.deepEqual(g.readStoredGrafikConfig({ ks_grafik_mode: "turbo", ks_grafik_afk: "ya" }), { mode: "asli", afk: false });
  assert.deepEqual(g.parseGrafikConfig({ mode: "ringan", afk: false, diag: true }), { mode: "ringan", afk: false });
  assert.equal(g.parseGrafikConfig({ mode: "ringan" }), null);
  assert.equal(g.parseGrafikConfig({ mode: "__proto__", afk: true }), null);
  assert.equal(g.parseGrafikConfig("optimal"), null);
  assert.ok(g.isActionPath("/berburu") && g.isActionPath("/airsoft/x"));
  assert.ok(!g.isActionPath("/mancing") && !g.isActionPath("/"));
  for (const mode of g.GRAFIK_MODES) assert.ok(GRAFIK_MODE_HINTS[mode], `keterangan popup untuk ${mode}`);
  assert.ok(POPUP_SWITCHES.some((s) => s.key === g.GRAFIK_AFK_KEY));
});

test("grafik: atribut WebGL mode ringan", () => {
  assert.deepEqual(g.webglAttributes("webgl2", { antialias: true, alpha: false }, true), { antialias: false, alpha: false });
  assert.deepEqual(g.webglAttributes("webgl", undefined, true), { antialias: false });
  const attrs = { antialias: true };
  assert.equal(g.webglAttributes("webgl2", attrs, false), attrs, "mode lain: atribut game apa adanya");
  assert.equal(g.webglAttributes("2d", attrs, true), attrs, "kanvas 2D tidak disentuh");
});

test("grafik: target FPS adegan santai", () => {
  const cfg = { mode: "optimal", afk: false };
  const base = { now: 100_000, lastInputAt: 0, urgentUntil: -Infinity, camSpeed: 0 };
  assert.equal(g.targetFps(cfg, base), 30, "diam");
  assert.equal(g.targetFps(cfg, { ...base, lastInputAt: 99_000 }), 60, "input baru");
  assert.equal(g.targetFps(cfg, { ...base, urgentUntil: 100_200 }), 60, "game minta frame penuh");
  assert.equal(g.targetFps(cfg, { ...base, camSpeed: 3 }), 60, "kamera bergerak");
  assert.equal(g.targetFps({ ...cfg, afk: true }, base), 20, "AFK");
  assert.equal(g.targetFps({ ...cfg, afk: true }, { ...base, lastInputAt: 50_000 }), 30, "belum 1 menit");
});

test("grafik: gerbang frame 30/20 fps di layar 60 dan 120 Hz", () => {
  const count = (fps, vsync, frames) => {
    const gate = g.createFrameGate();
    let n = 0;
    for (let i = 0; i < frames; i++) if (gate.allow(i * vsync, fps, vsync)) n++;
    return n;
  };
  assert.equal(count(60, 1000 / 60, 60), 60);
  assert.equal(count(30, 1000 / 60, 60), 30);
  assert.equal(count(20, 1000 / 60, 60), 20);
  assert.equal(count(30, 1000 / 120, 120), 30);
  assert.equal(count(60, 1000 / 120, 120), 60);
});

test("grafik: pemantau beban turun cepat, naik pelan, reset saat jeda panjang", () => {
  const m = g.createLoadMonitor();
  let t = 0;
  const feed = (pattern, ms) => {
    let i = 0;
    const steps = [];
    for (const end = t + ms; t < end; i++) {
      const dt = pattern[i % pattern.length];
      t += dt;
      m.sample(t, dt);
      const s = m.decide(t);
      if (s) steps.push(s);
    }
    return steps;
  };
  assert.deepEqual(feed([1000 / 60], 3000), [], "lancar: belum naik sebelum 8 dtk");
  assert.ok(Math.abs(m.vsync() - 1000 / 60) < 0.01);
  assert.deepEqual(feed([16.7, 16.7, 50], 1900), [], "tersendat < 2 dtk: tetap");
  assert.deepEqual(feed([16.7, 16.7, 50], 2000), [-1], "tersendat terus: turun satu langkah");
  assert.deepEqual(feed([1000 / 60], 11000), [1], "lancar ±8 dtk setelah jendela bersih: naik sekali");
  m.sample(t + 5000, 5000);
  assert.equal(m.decide(t + 5000), 0, "jeda panjang mengulang pengukuran");
  assert.equal(m.dropRatio(), 0);
});

test("grafik: batas beban & pixel ratio efektif", () => {
  assert.equal(g.nextLoadCap(Infinity, -1, 2, 2), 1.75);
  assert.equal(g.nextLoadCap(1.25, -1, 1.25, 2), 1);
  assert.equal(g.nextLoadCap(1, -1, 1, 2), 1, "tidak di bawah prMin");
  assert.equal(g.nextLoadCap(1.5, 1, 1.5, 2), 1.75);
  assert.equal(g.nextLoadCap(1.75, 1, 1.75, 2), Infinity, "kembali ikut game");
  assert.equal(g.nextLoadCap(Infinity, 1, 2, 2), Infinity);

  const opt = { mode: "optimal", afk: false };
  assert.equal(g.effectivePixelRatio(opt, 2, Infinity), 2);
  assert.equal(g.effectivePixelRatio(opt, 2, 1.5), 1.5);
  assert.equal(g.effectivePixelRatio(opt, 1, 1.5), 1, "permintaan game lebih rendah dihormati");
  assert.equal(g.effectivePixelRatio(opt, 0.5, 1), 0.5, "foto game dengan rasio < 1 tidak dinaikkan");
  assert.equal(g.effectivePixelRatio({ mode: "ringan", afk: false }, 2, Infinity), 1);
  assert.equal(g.effectivePixelRatio({ mode: "asli", afk: false }, 2, 1), 2);
});

function makeHarness(pathname = "/mancing") {
  const listeners = new Map();
  const target = () => ({
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; }
  });
  let seq = 0;
  let now = 1000;
  const timers = new Map();
  const rafs = new Map();
  const store = new Map();
  const dispatched = [];

  class Renderer {
    constructor(canvas) {
      this.domElement = canvas;
      this._pr = 2;
      this.calls = [];
      this.shadowMap = { enabled: true, autoUpdate: true };
      this.info = { render: { calls: 420, triangles: 260_000, frame: 0 }, memory: { geometries: 40, textures: 12 }, programs: [1, 2, 3] };
    }
    setPixelRatio(v) { this._pr = v; this.calls.push(v); }
    getPixelRatio() { return this._pr; }
  }
  class Irama {
    constructor() { this.cepatSampai = -Infinity; }
    boleh() { return true; }
  }
  const canvas = {
    isConnected: true, width: 1600, height: 1000, closest: () => null,
    getAttribute: (n) => (n === "aria-label" ? "Laut tempat mancing. Geser layar untuk memutar pandangan." : null)
  };
  const renderer = new Renderer(canvas);
  const material = { needsUpdate: false };
  const scene = { traverse(fn) { fn({ material }); fn({ material: [material, { needsUpdate: false }] }); } };
  const inst = { renderer, scene, material, irama: new Irama(), resized: 0, resize() { this.resized++; } };
  class HTMLCanvasElement {}
  const getContextCalls = [];
  const origGetContext = function (type, attrs) { getContextCalls.push({ type, attrs }); return null; };
  HTMLCanvasElement.prototype.getContext = origGetContext;
  canvas.parentElement = {
    "__reactFiber$test": { memoizedState: { memoizedState: { current: inst }, next: null }, return: null }
  };

  const win = {
    ...target(),
    console: { log() {}, warn() {}, error() {} },
    performance: { now: () => now },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; },
    clearInterval: (h) => timers.delete(h),
    setTimeout: (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; },
    clearTimeout: (h) => timers.delete(h),
    requestAnimationFrame: (fn) => { rafs.set(++seq, fn); return seq; },
    cancelAnimationFrame: (h) => rafs.delete(h),
    location: { pathname },
    HTMLCanvasElement,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k)
    }
  };
  win.document = { ...target(), hidden: false, querySelectorAll: (sel) => (sel === "canvas" ? [canvas] : []) };
  win.window = win;
  win.globalThis = win;
  const origDispatch = win.dispatchEvent;
  win.dispatchEvent = (ev) => { dispatched.push(ev.type); return origDispatch(ev); };

  const runRaf = (at) => {
    const entries = [...rafs.entries()];
    rafs.clear();
    for (const [, fn] of entries) fn(at);
  };
  const count = () => [...listeners.values()].reduce((n, s) => n + s.size, 0);
  const config = (mode, afk = false) => win.dispatchEvent(new win.CustomEvent("ks_grafik_config", { detail: { mode, afk } }));
  return {
    win, timers, rafs, store, dispatched, renderer, inst, canvas, count, config, runRaf,
    HTMLCanvasElement, getContextCalls, origGetContext,
    setNow: (v) => { now = v; }, ctx: vm.createContext(win)
  };
}

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

test("grafik runtime: mode Optimal menangkap adegan, membatasi FPS saat diam, asli memulihkan", () => {
  const h = makeHarness();
  const stop = runModule("features/grafik/page.ts", h.ctx).start();
  assert.ok(h.dispatched.includes("ks_grafik_request"), "minta setelan ke content script");
  assert.equal(own(h.renderer, "setPixelRatio"), false, "mode asli: belum disentuh");

  h.config("optimal");
  assert.ok(own(h.renderer, "setPixelRatio") && own(h.inst.irama, "boleh"), "adegan tertangkap & ditambal");
  assert.equal(h.renderer._pr, 2, "tampilan tetap selama lancar");
  assert.equal(h.rafs.size, 1, "pemantau beban jalan");

  // Diam (tanpa input, kamera diam): 30 fps.
  const cam = { matrixWorld: { elements: new Float64Array(16) } };
  let drawn = 0;
  for (let i = 0; i < 60; i++) if (h.inst.irama.boleh(10_000 + i * (1000 / 60), cam)) drawn++;
  assert.equal(drawn, 30);
  // Game minta frame penuh (adu tarik): 60 fps.
  h.inst.irama.cepatSampai = 20_000;
  drawn = 0;
  for (let i = 0; i < 30; i++) if (h.inst.irama.boleh(15_000 + i * (1000 / 60), cam)) drawn++;
  assert.equal(drawn, 30);

  // Permintaan rasio dari game (foto) dicatat; getPixelRatio memberi permintaan game.
  h.renderer.setPixelRatio(1);
  assert.equal(h.renderer.getPixelRatio(), 1);
  h.renderer.setPixelRatio(2);
  assert.equal(h.renderer._pr, 2);

  // Tersendat > 2 dtk: resolusi turun satu langkah dan adegan di-resize.
  let t = 30_000;
  for (let i = 0; i < 200 && h.renderer._pr === 2; i++) {
    t += i % 3 === 2 ? 50 : 16.7;
    h.runRaf(t);
  }
  assert.equal(h.renderer._pr, 1.75);
  assert.ok(h.inst.resized > 0);
  assert.equal(h.renderer.getPixelRatio(), 2, "permintaan game tetap 2");

  h.config("asli");
  assert.equal(own(h.renderer, "setPixelRatio"), false);
  assert.equal(own(h.renderer, "getPixelRatio"), false);
  assert.equal(own(h.inst.irama, "boleh"), false);
  assert.equal(h.renderer._pr, 2, "rasio game dipulihkan");
  assert.equal(h.rafs.size, 0, "pemantau beban berhenti");

  stop();
  assert.equal(h.count(), 0, "listener dilepas");
  assert.equal(h.timers.size, 0, "interval dilepas");
});

test("grafik runtime: Ringan memasang mode ringan game & rasio 1, dicabut lagi saat keluar", () => {
  const h = makeHarness();
  const stop = runModule("features/grafik/page.ts", h.ctx).start();
  h.config("ringan");
  assert.equal(h.store.get("ks-pasar-ringan"), "1");
  assert.equal(h.store.get("ks_grafik_mode_cache"), "ringan", "mode disalin untuk hook awal");
  assert.equal(h.renderer._pr, 1);
  assert.equal(h.renderer.shadowMap.enabled, false, "bayangan mati");
  assert.equal(h.inst.material.needsUpdate, true, "material dikompilasi ulang");
  new h.HTMLCanvasElement().getContext("webgl2", { antialias: true });
  assert.equal(h.getContextCalls.at(-1).attrs.antialias, false, "konteks baru tanpa antialias");

  h.renderer.shadowMap.enabled = true; // game menyalakan lagi (kualitas jalan-jalan)
  [...h.timers.values()].find((x) => x.ms === 1000).fn();
  assert.equal(h.renderer.shadowMap.enabled, false, "dimatikan lagi saat pindai");

  h.inst.material.needsUpdate = false;
  h.config("optimal");
  assert.equal(h.store.has("ks-pasar-ringan"), false, "dicabut karena dipasang extension");
  assert.equal(h.renderer._pr, 2);
  assert.equal(h.renderer.shadowMap.enabled, true, "bayangan dipulihkan");
  assert.equal(h.inst.material.needsUpdate, true);
  new h.HTMLCanvasElement().getContext("webgl2", { antialias: true });
  assert.equal(h.getContextCalls.at(-1).attrs.antialias, true, "di luar ringan atribut game apa adanya");
  stop();
  assert.equal(own(h.renderer, "setPixelRatio"), false, "stop() melepas tambalan");
  assert.equal(h.HTMLCanvasElement.prototype.getContext, h.origGetContext, "hook getContext dilepas");

  const mine = makeHarness();
  mine.store.set("ks-pasar-ringan", "1"); // pilihan pemain sendiri
  const stop2 = runModule("features/grafik/page.ts", mine.ctx).start();
  mine.config("ringan");
  mine.config("asli");
  assert.equal(mine.store.get("ks-pasar-ringan"), "1", "setelan pemain tidak dicabut");
  stop2();
});

test("grafik: bangun ulang peta ditahan sampai kamera diam (dengan batas)", () => {
  const due = (now, moved, since, held) => g.deferredWorkDue(now, moved, since, held, 400, 6000);
  assert.equal(due(1000, 900, 900, false), false, "kamera baru bergeser");
  assert.equal(due(1400, 1000, 1000, false), true, "kamera diam");
  assert.equal(due(3000, 1000, 1000, true), false, "peta masih ditahan jari/tombol");
  assert.equal(due(7000, 6990, 1000, true), true, "batas penundaan");
});

function rtrwWorld(extraPlots = []) {
  return {
    rtrw: {
      hias: [{ b: "A01", t: "payung-hias", r: [{ kind: "horizontal", x_start: 0, x_end: 6, y: 5 }] }],
      fitting: [], teladan: ["A01"], acara: [{ id: "x", b: "A01", judul: "Lomba" }]
    },
    blocks: [{ id: "A01", origin: [0, 0] }],
    plots: [{ id: "p1", x: 2, y: 4, e: "h1" }, { id: "p2", x: 40, y: 40 }, ...extraPlots]
  };
}

test("grafik: hiasan RT/RW — tanda tangan game & kunci tata letak", () => {
  const w = rtrwWorld();
  // Salinan rumus rtrwSig game.
  assert.equal(rt.rtrwSignature(w), JSON.stringify([[["A01", "payung-hias"]], [], ["A01"], [["x", "A01", "Lomba"]], 1]));
  assert.equal(rt.rtrwSignature({ ...w, rtrw: null }), "");
  assert.equal(rt.rtrwSignature({ rtrw: { hias: 1 } }), undefined, "bentuk tak dikenal");

  // Wilayah jauh termuat (petak berhalaman bertambah): tanda tangan game berubah, tata letak tidak.
  const far = rtrwWorld([{ id: "p3", x: 80, y: 80, e: "h9" }]);
  assert.notEqual(rt.rtrwSignature(far), rt.rtrwSignature(w));
  assert.equal(rt.rtrwLayoutKey(far), rt.rtrwLayoutKey(w));
  // Petak baru di sebelah jalan berhias: tata letak berubah.
  const near = rtrwWorld([{ id: "p4", x: 3, y: 6, e: "h1" }]);
  assert.notEqual(rt.rtrwLayoutKey(near), rt.rtrwLayoutKey(w));
  // Blok teladan/acara dipindah: berubah.
  assert.notEqual(rt.rtrwLayoutKey({ ...w, blocks: [{ id: "A01", origin: [1, 0] }] }), rt.rtrwLayoutKey(w));
  assert.equal(rt.rtrwLayoutKey({ ...w, rtrw: { ...w.rtrw, hias: [{ b: "A01", t: "x", r: [{ kind: "horizontal" }] }] } }), undefined);

  // Bangun dengan petak sebelah jalan saja; tanda tangan dunia lengkap ikut dikembalikan.
  const plan = rt.rtrwBuildWorld(far);
  assert.deepEqual(plan.world.plots.map((p) => p.id), ["p1"]);
  assert.equal(plan.sig, rt.rtrwSignature(far));
  assert.equal(plan.world.blocks, far.blocks, "blok teladan/acara tetap");
  // Tidak ada petak berhalaman di sebelah jalan: satu dipertahankan agar "ada/tidak" sama.
  const noYard = { ...far, plots: [{ id: "p2", x: 40, y: 40 }, { id: "p3", x: 80, y: 80, e: "h9" }] };
  assert.deepEqual(rt.rtrwBuildWorld(noYard).world.plots.map((p) => p.id), ["p3"]);
});

test("grafik runtime: hiasan RT/RW tidak dibangun ulang bila hanya wilayah jauh yang bertambah", () => {
  const h = makeHarness("/kampung");
  const built = [];
  Object.assign(h.inst, {
    kind: "three", world: null, irama: undefined, rtrwSig: "",
    setWorld(w) { this.world = w; this.updateRtrw(w); },
    syncCamera() {},
    updateRtrw(w) {
      const sig = rt.rtrwSignature(w);
      if (sig === this.rtrwSig) return;
      this.rtrwSig = sig;
      built.push(w);
    }
  });
  const shadowMap = h.renderer.shadowMap;
  shadowMap.autoUpdate = false;
  shadowMap.needsUpdate = false;
  const stop = runModule("features/grafik/page.ts", h.ctx).start();
  h.config("optimal");
  h.setNow(10_000);
  const w = rtrwWorld();
  h.inst.setWorld(w);
  assert.equal(built.length, 1, "pertama: dibangun");
  assert.deepEqual(built[0].plots.map((p) => p.id), ["p1"], "dibangun dengan petak sebelah jalan saja");
  assert.equal(h.inst.rtrwSig, rt.rtrwSignature(w), "tanda tangan = dunia lengkap");
  h.inst.setWorld(w);
  assert.equal(built.length, 1, "dunia sama: tidak dibangun");
  const far = rtrwWorld([{ id: "p3", x: 80, y: 80, e: "h9" }]);
  h.inst.setWorld(far);
  assert.equal(built.length, 1, "wilayah jauh: dilewati");
  assert.equal(h.inst.rtrwSig, rt.rtrwSignature(far), "tanda tangan game dimajukan");
  h.inst.setWorld(rtrwWorld([{ id: "p3", x: 80, y: 80, e: "h9" }, { id: "p4", x: 3, y: 6, e: "h1" }]));
  assert.equal(built.length, 2, "petak di sebelah jalan berhias: dibangun");
  // Tanda tangan diubah game sendiri (mis. hiasan dibeli): tidak dilewati.
  h.inst.rtrwSig = "lain";
  h.inst.setWorld(rtrwWorld([{ id: "p5", x: 90, y: 90, e: "h8" }, { id: "p4", x: 3, y: 6, e: "h1" }]));
  assert.equal(built.length, 3);

  // Bayangan: permintaan gambar ulang ditahan selama kamera bergerak, sekali setelah diam.
  h.inst.shadowDirty = false;
  h.inst.dirty = false;
  h.setNow(20_000);
  h.inst.syncCamera();
  shadowMap.needsUpdate = true;
  assert.equal(shadowMap.needsUpdate, false, "ditahan selama bergerak");
  h.setNow(20_000 + g.GRAFIK_TUNING.shadowSettleMs);
  const settle = [...h.timers.entries()].find(([, x]) => x.ms === g.GRAFIK_TUNING.worldPollMs);
  h.timers.delete(settle[0]);
  settle[1].fn();
  assert.equal(h.inst.shadowDirty, true, "diminta lagi setelah diam");
  shadowMap.needsUpdate = true;
  assert.equal(shadowMap.needsUpdate, true);
  stop();
  assert.equal(Object.getOwnPropertyDescriptor(shadowMap, "needsUpdate").value, true, "properti asli dipulihkan");
});

test("grafik runtime: peta desa menahan setWorld/flushLazy selama zoom, satu bangun ulang setelah diam", () => {
  const h = makeHarness("/kampung");
  const calls = [];
  Object.assign(h.inst, {
    kind: "three", world: null, irama: undefined,
    setWorld(w) { calls.push(["world", w]); this.world = w; },
    syncCamera() { calls.push(["cam"]); },
    flushLazy() { calls.push(["lazy", this.world]); this.buildBuildings(); },
    buildBuildings() { calls.push(["build"]); },
    camera3: { isCamera: true },
    updateRtrw(w) { calls.push(["rtrw", w]); },
    placeLabels() { calls.push(["labels"]); }
  });
  const orig = { setWorld: h.inst.setWorld, syncCamera: h.inst.syncCamera, flushLazy: h.inst.flushLazy, updateRtrw: h.inst.updateRtrw };
  const compiled = [];
  h.renderer.compileAsync = (scene, cam) => { compiled.push([scene, cam]); return Promise.resolve(); };
  const stop = runModule("features/grafik/page.ts", h.ctx).start();
  h.config("optimal");
  assert.ok(Object.keys(orig).every((k) => h.inst[k] !== orig[k]), "peta ditambal");

  h.inst.setWorld("w1");
  assert.deepEqual(calls.at(-1), ["world", "w1"], "dunia pertama langsung");

  // Zoom out: kamera bergerak, data wilayah & model baru berdatangan.
  h.setNow(2000);
  h.inst.syncCamera();
  h.inst.setWorld("w2");
  h.inst.flushLazy();
  h.setNow(2100);
  h.inst.syncCamera();
  h.inst.setWorld("w3");
  assert.equal(h.inst.world, "w1", "ditahan selama bergerak");
  const pollTimer = () => [...h.timers.entries()].find(([, x]) => x.ms === g.GRAFIK_TUNING.worldPollMs);
  let [id, timer] = pollTimer();
  h.timers.delete(id);
  timer.fn(); // 2100: masih bergerak
  assert.equal(h.inst.world, "w1");

  h.setNow(2100 + g.GRAFIK_TUNING.worldSettleMs);
  [id, timer] = pollTimer();
  h.timers.delete(id);
  timer.fn();
  assert.equal(h.inst.world, "w3", "hanya data terakhir");
  assert.deepEqual(calls.filter((c) => c[0] !== "cam"), [["world", "w1"], ["world", "w3"], ["lazy", "w3"]],
    "flushLazy tidak membangun ulang bangunan yang baru dibangun setWorld");
  assert.equal(typeof h.inst.buildBuildings, "function");
  h.inst.buildBuildings();
  assert.deepEqual(calls.at(-1), ["build"], "buildBuildings dipulihkan");
  assert.equal(pollTimer(), undefined, "tidak ada pemeriksaan tersisa");
  const warmTimer = [...h.timers.entries()].find(([, x]) => x.ms === g.GRAFIK_TUNING.warmDelayMs);
  h.timers.delete(warmTimer[0]);
  warmTimer[1].fn();
  assert.deepEqual(compiled.at(-1), [h.inst.scene, h.inst.camera3], "shader peta dikompilasi di muka");

  // Kamera diam: langsung.
  h.setNow(5000);
  h.inst.setWorld("w4");
  assert.equal(h.inst.world, "w4");

  // Peta ditahan tombol (geser pelan/berhenti sejenak): tetap ditahan walau kamera diam.
  h.win.dispatchEvent({ type: "pointerdown", pointerId: 1 });
  h.inst.syncCamera();
  h.inst.setWorld("w4b");
  h.setNow(6000);
  [id, timer] = pollTimer(); h.timers.delete(id); timer.fn();
  assert.equal(h.inst.world, "w4", "ditahan selama tombol ditekan");
  h.win.dispatchEvent({ type: "pointerup", pointerId: 1 });
  [id, timer] = pollTimer(); h.timers.delete(id); timer.fn();
  assert.equal(h.inst.world, "w4b", "dilepas: diterapkan");

  // Hiasan RT/RW menunggu kamera diam lebih lama, lalu label ditata ulang.
  h.setNow(7000);
  h.inst.syncCamera();
  h.inst.updateRtrw("r1");
  h.setNow(7000 + g.GRAFIK_TUNING.worldSettleMs);
  [id, timer] = pollTimer(); h.timers.delete(id); timer.fn();
  assert.equal(calls.some((c) => c[0] === "rtrw"), false, "belum cukup lama diam");
  h.setNow(7000 + g.GRAFIK_TUNING.rtrwSettleMs);
  [id, timer] = pollTimer(); h.timers.delete(id); timer.fn();
  assert.deepEqual(calls.slice(-2), [["rtrw", "r1"], ["labels"]]);

  // Ditahan lalu mode asli: data langsung diterapkan & tambalan dilepas.
  h.inst.syncCamera();
  h.inst.setWorld("w5");
  h.config("asli");
  assert.equal(h.inst.world, "w5");
  assert.ok(Object.keys(orig).every((k) => h.inst[k] === orig[k]), "fungsi game dipulihkan");
  stop();
});

test("grafik runtime: adegan aksi tidak dibatasi FPS", () => {
  const h = makeHarness("/berburu");
  const stop = runModule("features/grafik/page.ts", h.ctx).start();
  h.config("optimal", true);
  assert.ok(own(h.renderer, "setPixelRatio"), "resolusi dinamis tetap berlaku");
  assert.equal(own(h.inst.irama, "boleh"), false, "gerbang frame tidak ditambal");
  stop();
});

test("grafik runtime: mode Asli tidak menambal, beralih dari Optimal melepas tambalan", () => {
  const h = makeHarness();
  const stop = runModule("features/grafik/page.ts", h.ctx).start();
  h.config("asli");
  assert.equal(own(h.renderer, "setPixelRatio"), false, "tidak ditambal");
  assert.equal(own(h.inst.irama, "boleh"), false);
  h.config("optimal");
  assert.ok(own(h.renderer, "setPixelRatio"), "pindah ke Optimal: ditambal");
  h.config("asli");
  assert.equal(own(h.renderer, "setPixelRatio"), false);
  assert.equal(own(h.inst.irama, "boleh"), false);
  stop();
});
