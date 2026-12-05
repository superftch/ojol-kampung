// R6.2A.1 Floating Dock: penempatan murni (dock & panel), pengukuran kontrol bawaan, hook makeDraggable untuk
// dock, dan label konteks peta kampung.
//
// Kode extension TIDAK memakai angka tetap: saat berjalan, posisi kontrol bawaan diukur langsung dari DOM game di
// PC pemain (getBoundingClientRect pada [data-tour="zoom"], header, kompas, …). Angka di bawah hanya MASUKAN contoh
// untuk fungsi murni. Satu tata letak contoh (VIEW/RAIL/…) dipakai untuk kasus yang mudah dibaca; tes properti di
// akhir memeriksa aturan yang sama pada banyak tata letak acak (viewport, zoom, posisi & ukuran toolbar).
// Tata letak DOM nyata diverifikasi di browser (audit/r6.2a.1/tools/r62a1-dock.mjs).
import test from "node:test";
import assert from "node:assert/strict";

const P = await import("../src/shared/workspace/placement.ts");
const native = await import("../src/shared/workspace/native.ts");
const draggable = await import("../src/shared/draggable.ts");
const { contextLabel } = await import("../src/shared/workspace/shell.ts");
const { contextForPath, isKampungMapPath } = await import("../src/shared/game-context.ts");

const VIEW = { width: 1712, height: 992 };
const RAIL = { left: 1653, top: 223, width: 47, height: 552 };
const HEADER = { left: 12, top: 15, width: 1686, height: 45 };
const KOMPAS = { left: 1647, top: 88, width: 52, height: 50 };
const LEFT_NAV = [
  { left: 12, top: 74, width: 123, height: 45 },
  { left: 12, top: 123, width: 132, height: 41 },
  { left: 12, top: 170, width: 94, height: 41 },
  { left: 12, top: 216, width: 159, height: 41 },
  { left: 12, top: 262, width: 228, height: 34 }
];
const MINIMAP = { left: 12, top: 632, width: 356, height: 270 };
const BOTTOM_NAV = { left: 575, top: 920, width: 561, height: 63 };
const TOA = { left: 633, top: 121, width: 371, height: 34 };
const railButtons = Array.from({ length: 10 }, (_, i) => ({ left: 1653, top: 223 + i * 56, width: 46, height: 46 }));
const OBSTACLES = [HEADER, KOMPAS, ...LEFT_NAV, MINIMAP, BOTTOM_NAV, TOA, ...railButtons];

const env = (over = {}) => ({ view: VIEW, size: 46, gap: 10, rail: RAIL, obstacles: OBSTACLES, safeTop: 60, ...over });
const rect = (p, size = 46, width = size) => ({ left: p.left, top: p.top, width, height: size });
const overlaps = (a, b) => a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;

test("dock bawaan: tepat di bawah toolbar kanan (setelah chat), sejajar kolomnya, tanpa menimpa kontrol bawaan", () => {
  const p = P.placeDock(env(), null);
  assert.equal(p.side, "right");
  assert.equal(p.top, RAIL.top + RAIL.height + 10, "di bawah tombol chat dengan jarak toolbar");
  assert.equal(p.left, Math.round(RAIL.left + (RAIL.width - 46) / 2), "sejajar tengah kolom toolbar");
  assert.equal(p.clear, true);
  for (const o of OBSTACLES) assert.equal(overlaps(rect(p), o), false);
});

test("dock tanpa toolbar bawaan: cadangan aman di kanan, di bawah bar atas dan kompas", () => {
  const p = P.placeDock(env({ rail: null, obstacles: [HEADER, KOMPAS, BOTTOM_NAV] }), null);
  assert.equal(p.side, "right");
  assert.equal(p.left, VIEW.width - P.DOCK_MARGIN - 46);
  assert.ok(p.top >= KOMPAS.top + KOMPAS.height, "tidak menimpa kompas");
  assert.equal(p.clear, true);
});

test("dock: toolbar dilipat (lebih pendek) → dock naik mengikuti; ruang bawah habis → cari celah terdekat", () => {
  const short = { ...RAIL, height: 46 };
  const p = P.placeDock(env({ rail: short, obstacles: [HEADER, KOMPAS, railButtons[0]] }), null);
  assert.equal(p.top, short.top + 46 + 10);
  // Viewport pendek: tidak ada ruang di bawah toolbar penuh → posisi bebas terdekat di kolom yang sama (di atasnya).
  const small = P.placeDock(env({ view: { width: 1712, height: 800 } }), null);
  assert.equal(small.clear, true);
  for (const o of OBSTACLES) assert.equal(overlaps(rect(small), o), false);
  assert.ok(small.top + 46 <= 800 - P.DOCK_MARGIN, "tetap di dalam viewport");
});

test("posisi tersimpan dihormati (sisi & tinggi), hanya digeser bila menimpa kontrol bawaan", () => {
  const left = P.placeDock(env(), { left: 12, top: 400, side: "left" });
  assert.deepEqual([left.side, left.left, left.top], ["left", P.DOCK_MARGIN, 400], "celah bebas di kolom kiri dipakai apa adanya");
  // Tanpa `side` (nilai {left, top} yang ditulis makeDraggable sebelum hook): sisi ditebak dari posisi; menimpa
  // "Hari ini" → turun ke celah terdekat di kolom kiri.
  const noSide = P.placeDock(env(), { left: 16, top: 76 });
  assert.equal(noSide.side, "left");
  for (const o of OBSTACLES) assert.equal(overlaps(rect(noSide), o), false);
  // Sisi kanan tetap kanan saat viewport melebar (tidak ditebak ulang dari `left`).
  const wide = P.placeDock(env({ view: { width: 2400, height: 992 }, rail: null, obstacles: [] }), { left: 900, top: 300, side: "right" });
  assert.deepEqual([wide.side, wide.left, wide.top], ["right", 2400 - P.DOCK_MARGIN - 46, 300]);
});

test("kolom penuh → sisi lain; kedua sisi penuh → dijepit ke viewport dan ditandai tidak bersih", () => {
  const wall = (x) => ({ left: x, top: 0, width: 60, height: VIEW.height });
  const other = P.placeDock(env({ rail: null, obstacles: [wall(VIEW.width - 70)] }), null);
  assert.equal(other.side, "left");
  const none = P.placeDock(env({ rail: null, obstacles: [wall(VIEW.width - 70), wall(0)] }), { left: 1600, top: 5000, side: "right" });
  assert.equal(none.clear, false);
  assert.ok(none.top + 46 <= VIEW.height && none.top >= 0);
});

test("seret: dilepas menempel ke tepi terdekat pada tinggi tempat dilepas", () => {
  assert.equal(P.snapDock({ left: 300, top: 450 }, env()).side, "left");
  const r = P.snapDock({ left: 1200, top: 450 }, env());
  assert.deepEqual([r.side, r.left], ["right", P.dockColumn("right", env())]);
  // Dilepas di atas toolbar bawaan → digeser keluar dari toolbar.
  const onRail = P.snapDock({ left: 1655, top: 300 }, env());
  for (const o of OBSTACLES) assert.equal(overlaps(rect(onRail), o), false);
});

test("workspace dibuka = lembar setinggi layar di samping toolbar (seperti Profil); posisinya tidak ikut tinggi dock", () => {
  const low = { left: 1653, top: 785, width: 46, height: 46 };
  const high = { left: 1653, top: 167, width: 46, height: 46 };
  const a = P.anchorPanel(low, "right", 380, VIEW, 70, 10, RAIL);
  assert.deepEqual(a, { left: RAIL.left - 10 - 380, width: 380, top: 70, height: VIEW.height - P.DOCK_MARGIN - 70 });
  assert.deepEqual(P.anchorPanel(high, "right", 380, VIEW, 70, 10, RAIL), a, "dock naik/turun → panel tidak berpindah");
  const left = P.anchorPanel({ left: 12, top: 418, width: 46, height: 46 }, "left", 380, VIEW, 70, 10, RAIL);
  assert.deepEqual([left.left, left.top, left.height], [12 + 46 + 10, 70, a.height], "dock kiri → lembar di kanan dock");
  for (const o of [RAIL, ...railButtons]) assert.equal(overlaps({ left: a.left, top: a.top, width: a.width, height: a.height }, o), false, "tidak menutup toolbar");
});

test("R7B: navigasi bawah bawaan membatasi tinggi lembar; penghalang atas/kolom lain diabaikan; minimum tetap", () => {
  const dock = { left: 700, top: 300, width: 46, height: 46 };
  for (const [w, h] of [[900, 700], [768, 600], [1280, 720]]) {
    const view = { width: w, height: h };
    const rail = { left: w - 59, top: 223, width: 46, height: Math.min(552, h - 240) };
    const free = P.anchorPanel({ ...dock, left: w - 59 }, "right", 380, view, 70, 10, rail);
    const nav = { left: Math.round(w * 0.3), top: h - 66, width: Math.round(w * 0.4), height: 56 };
    const pl = P.anchorPanel({ ...dock, left: w - 59 }, "right", 380, view, 70, 10, rail, [nav, rail]);
    const overlapsNav = pl.left < nav.left + nav.width && pl.left + pl.width > nav.left;
    if (overlapsNav) assert.equal(pl.top + pl.height, nav.top - 10, `${w}x${h}: tepi bawah tepat di atas nav`);
    else assert.equal(pl.height, free.height, `${w}x${h}: nav di kolom lain → tinggi penuh`);
    assert.deepEqual([pl.left, pl.top, pl.width], [free.left, free.top, free.width], "posisi & lebar tidak berubah");
  }
  const view = { width: 900, height: 700 };
  const banner = { left: 300, top: 80, width: 300, height: 30 };
  assert.equal(P.anchorPanel(dock, "right", 380, view, 70, 10, null, [banner]).height, 700 - P.DOCK_MARGIN - 70, "banner atas tidak memendekkan lembar");
  const tight = { left: 0, top: 120, width: 900, height: 40 };
  assert.equal(P.anchorPanel(dock, "right", 380, view, 70, 10, null, [{ ...tight, top: 70 + P.PANEL_MIN_HEIGHT + 5 }]).height, P.PANEL_MIN_HEIGHT, "tidak pernah di bawah tinggi minimum");
});

test("lembar workspace selalu di dalam viewport (resize/zoom): lebar & tinggi dijepit", () => {
  for (const [w, h] of [[1712, 992], [1280, 720], [1024, 640], [800, 600], [420, 700], [1600, 360], [720, 300]]) {
    const view = { width: w, height: h };
    for (const side of ["left", "right"]) {
      const left = side === "left" ? P.DOCK_MARGIN : w - P.DOCK_MARGIN - 46;
      const pl = P.anchorPanel({ left, top: Math.round(h / 2), width: 46, height: 46 }, side, 380, view, 60, 10, null);
      const label = `${w}x${h} ${side}`;
      assert.ok(pl.left >= P.DOCK_MARGIN && pl.left + pl.width <= w - P.DOCK_MARGIN, `horizontal ${label}`);
      assert.ok(pl.top >= P.DOCK_MARGIN && pl.top + pl.height <= h - P.DOCK_MARGIN, `vertikal ${label}`);
      assert.ok(pl.height > 0, `tinggi ${label}`);
    }
  }
});

test("ukuran & jarak dock mengikuti toolbar bawaan, dijepit 40–48 px; posisi tersimpan rusak diabaikan", () => {
  assert.equal(P.dockSize(46), 46);
  assert.equal(P.dockSize(30), 40);
  assert.equal(P.dockSize(60), 48);
  assert.equal(P.dockSize(null), P.DOCK_SIZE.fallback);
  assert.equal(P.dockGap(10), 10);
  assert.equal(P.dockGap(40), P.DOCK_GAP.max);
  assert.equal(P.dockGap(undefined), P.DOCK_GAP.fallback);
  assert.equal(P.parseSavedDock("{bad"), null);
  assert.equal(P.parseSavedDock(JSON.stringify({ left: "1", top: 2 })), null);
  assert.deepEqual(P.parseSavedDock(JSON.stringify({ left: 1, top: 2, side: "up" })), { left: 1, top: 2 });
  assert.deepEqual(P.parseSavedDock(JSON.stringify({ left: 1, top: 2, side: "left" })), { left: 1, top: 2, side: "left" });
});

test("ukur kontrol bawaan: toolbar = gabungan tombolnya; kanvas peta layar penuh bukan penghalang", () => {
  const el = (r, extra = {}) => ({ getBoundingClientRect: () => r, parentElement: null, children: [], closest: () => null, querySelectorAll: () => [], ...extra });
  const buttons = railButtons.map((r) => el(r));
  const rail = el(RAIL, { querySelectorAll: (s) => (s === "button" ? buttons : []) });
  const map = el({ left: 0, top: 0, width: VIEW.width, height: VIEW.height });
  const navCol = { children: [] };
  const navItems = LEFT_NAV.map((r) => el(r, { parentElement: navCol }));
  navCol.children = navItems;
  const doc = {
    querySelector: (s) => (s === native.NATIVE_RAIL_SELECTOR ? rail : null),
    querySelectorAll: (s) => ({ header: [el(HEADER), map], '[data-testid="kompas"]': [el(KOMPAS)], '[data-testid="tujuan-btn"]': [navItems[1]] })[s] ?? []
  };
  // R7B: header UI extension (lembar workspace) yang cukup lebar tidak pernah dihitung sebagai bilah atas game.
  const ownHeader = el({ left: 400, top: 80, width: VIEW.width * 0.5, height: 40 }, { closest: (sel) => (sel === ".ks-hud" ? {} : null) });
  const withOwn = native.measureNativeLayout({ ...doc, querySelectorAll: (s) => (s === "header" ? [el(HEADER), ownHeader] : doc.querySelectorAll(s)) }, VIEW);
  assert.equal(withOwn.safeTop, HEADER.top + HEADER.height, "header lembar workspace bukan bilah atas game");
  const m = native.measureNativeLayout(doc, VIEW);
  assert.deepEqual(m.rail, { left: 1653, top: 223, width: 46, height: 550 });
  assert.equal(m.button, 46);
  assert.equal(m.gap, 10);
  assert.equal(m.safeTop, HEADER.top + HEADER.height);
  assert.equal(m.railElement, rail);
  assert.equal(m.obstacles.some((o) => o.width === VIEW.width), false, "peta layar penuh diabaikan");
  assert.equal(m.obstacles.length, 1 + 1 + LEFT_NAV.length + railButtons.length);
  const empty = native.measureNativeLayout({ querySelector: () => null, querySelectorAll: () => [] }, VIEW);
  assert.deepEqual([empty.rail, empty.button, empty.railElement, empty.safeTop], [null, null, null, 0]);
});

test("makeDraggable: handle berupa tombol (dock) bisa digeser; hook pindah/lepas/reset; dobel-klik bisa dimatikan", async () => {
  const saved = new Map();
  const prev = { window: globalThis.window, localStorage: globalThis.localStorage, Element: globalThis.Element, document: globalThis.document };
  const winListeners = new Map();
  globalThis.window = {
    innerWidth: 1280, innerHeight: 800,
    addEventListener: (t, fn) => winListeners.set(t, fn), removeEventListener: (t) => winListeners.delete(t)
  };
  globalThis.document = { body: { style: {} } };
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  class FakeElement {
    constructor() { this.style = { left: "auto", top: "auto", right: "", bottom: "", transform: "" }; this.dataset = {}; this.listeners = new Map(); this.isConnected = true; this.offsetWidth = 46; this.offsetHeight = 46; }
    addEventListener(t, fn) { this.listeners.set(t, fn); }
    removeEventListener(t) { this.listeners.delete(t); }
    closest() { return this; } // tombol: cocok dengan NO_DRAG_SELECTOR
    setPointerCapture() {}
    releasePointerCapture() {}
    getBoundingClientRect() { const l = parseInt(this.style.left, 10) || 0; const t = parseInt(this.style.top, 10) || 0; return { left: l, top: t, width: 46, height: 46 }; }
  }
  globalThis.Element = FakeElement;
  try {
    const dock = new FakeElement();
    dock.style.left = "1200px";
    dock.style.top = "600px";
    const moves = [];
    const ends = [];
    let resets = 0;
    const release = draggable.makeDraggable(dock, {
      handle: dock, storageKey: "ks_hud_pos_workspace_dock", resetOnDoubleClick: false,
      onMove: (p) => moves.push(p), onDragEnd: (p) => ends.push(p), onReset: () => { resets++; }
    });
    const fire = (t, e) => dock.listeners.get(t)?.({ target: dock, button: 0, pointerId: 1, ...e });
    fire("pointerdown", { clientX: 1220, clientY: 620 });
    fire("pointermove", { clientX: 1100, clientY: 500 });
    assert.equal(moves.length, 1, "tombol yang menjadi handle sendiri memulai drag");
    assert.deepEqual(moves[0], { left: 1080, top: 480 });
    fire("pointerup", {});
    assert.deepEqual(ends, [{ left: 1080, top: 480 }]);
    assert.deepEqual(JSON.parse(saved.get("ks_hud_pos_workspace_dock")), { left: 1080, top: 480 }, "disimpan sebelum hook (pemilik boleh menimpa)");
    winListeners.get("click")?.({ stopPropagation() {}, preventDefault() {} }); // klik susulan diredam

    fire("dblclick", {});
    assert.equal(resets, 0, "dobel-klik dimatikan untuk dock");
    assert.equal(saved.has("ks_hud_pos_workspace_dock"), true);
    assert.equal(draggable.resetHudPositions(["ks_hud_pos_workspace_dock"]), 1, "reset popup tetap lewat jalur makeDraggable");
    assert.equal(resets, 1);
    assert.equal(saved.has("ks_hud_pos_workspace_dock"), false);
    release();

    // Handle biasa (header): tombol di dalamnya tetap tidak memulai drag (perilaku lama).
    const header = new FakeElement();
    const inner = new FakeElement();
    inner.closest = () => inner;
    const panel = new FakeElement();
    const moved = [];
    const r2 = draggable.makeDraggable(panel, { handle: header, onMove: (p) => moved.push(p) });
    header.listeners.get("pointerdown")({ target: inner, button: 0, pointerId: 2, clientX: 0, clientY: 0 });
    header.listeners.get("pointermove")({ target: inner, clientX: 50, clientY: 50 });
    assert.equal(moved.length, 0);
    r2();
    await new Promise((r) => setTimeout(r, 120)); // peredam klik susulan (80 ms) selesai sebelum window dipulihkan
  } finally {
    Object.assign(globalThis, prev);
  }
});

test("label konteks: /kampung adalah peta kampung (bukan \"Other page\"); rute lain tetap jujur", () => {
  assert.equal(isKampungMapPath("/kampung"), true);
  assert.equal(isKampungMapPath("/kampung/"), true);
  assert.equal(isKampungMapPath("/Kampung"), true);
  assert.equal(isKampungMapPath("/"), true);
  assert.equal(isKampungMapPath("/kampungan"), false);
  assert.equal(isKampungMapPath("/kampung/rumah"), false);
  assert.equal(contextLabel(contextForPath("/kampung"), null), "Kampung map");
  assert.equal(contextLabel(contextForPath("/"), null), "Kampung map");
  assert.equal(contextLabel(contextForPath("/toko"), null), "Other page");
  assert.equal(contextLabel(contextForPath("/mancing"), null), "Mancing");
  assert.equal(contextLabel(contextForPath(undefined), null), "Unknown page");
  assert.equal(contextLabel(contextForPath("/kampung"), "tpu"), "TPU area", "area aktivitas tetap diutamakan");
});

test("properti: pada banyak tata letak acak, dock tidak pernah menimpa kontrol bawaan bila ada tempat, dan selalu di viewport", () => {
  let seed = 20261204;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const between = (lo, hi) => Math.round(lo + rnd() * (hi - lo));
  for (let i = 0; i < 500; i++) {
    const view = { width: between(360, 2560), height: between(360, 1440) };
    const button = between(32, 56);
    const gap = between(4, 14);
    const count = between(1, 10);
    const railTop = between(40, Math.max(41, Math.round(view.height * 0.4)));
    const railRight = between(4, 24);
    const buttons = Array.from({ length: count }, (_, k) => ({ left: view.width - railRight - button, top: railTop + k * (button + gap), width: button, height: button }))
      .filter((r) => r.top + r.height <= view.height);
    const header = { left: 8, top: between(0, 20), width: view.width - 16, height: between(30, 60) };
    const obstacles = [header, ...buttons];
    if (rnd() < 0.5) obstacles.push({ left: Math.round(view.width / 2 - 200), top: view.height - 70, width: 400, height: 60 });
    const size = P.dockSize(button);
    const width = size;
    const e = { view, size, width, gap: P.dockGap(gap), rail: P.unionRect(buttons), obstacles, safeTop: header.top + header.height };
    const saved = rnd() < 0.3 ? { left: between(0, view.width), top: between(0, view.height), side: rnd() < 0.5 ? "left" : "right" } : null;
    const p = P.placeDock(e, saved);
    const r = rect(p, e.size, width);
    const label = JSON.stringify({ i, view, button, count, saved });
    assert.ok(r.left >= 0 && r.top >= 0 && r.left + r.width <= view.width && r.top + r.height <= view.height, `di viewport ${label}`);
    if (p.clear) for (const o of obstacles) assert.equal(overlaps(r, o), false, `menimpa ${label}`);
    if (!saved && e.rail && p.clear && p.top === e.rail.top + e.rail.height + e.gap) {
      assert.equal(p.left, P.dockColumn("right", e), `sejajar toolbar ${label}`);
    }
    const pl = P.anchorPanel(r, p.side, 380, view, e.safeTop + e.gap, e.gap, e.rail);
    assert.ok(pl.left >= 0 && pl.left + pl.width <= view.width, `panel horizontal ${label}`);
    assert.ok(pl.top >= 0 && pl.top + pl.height <= view.height, `panel vertikal ${label}`);
  }
});


test("posisi dock punya kunci sendiri; reset hanya menghapus kunci dock, posisi panel lama tetap untuk rollback", async () => {
  const flags = await import("../src/shared/workspace/flags.ts");
  const registry = await import("../src/shared/hud-registry.ts");
  assert.equal(flags.WORKSPACE_DOCK_POS_KEY, "ks_hud_pos_workspace_dock");
  assert.notEqual(flags.WORKSPACE_DOCK_POS_KEY, flags.WORKSPACE_POS_KEY);
  const ws = registry.HUD_PANELS.find((p) => p.id === "workspace");
  assert.deepEqual([...ws.posKeys], [flags.WORKSPACE_DOCK_POS_KEY], "popup Reset positions → penempatan otomatis");
  assert.equal(ws.posKeys.includes(flags.WORKSPACE_POS_KEY), false, "kunci panel lama tidak dihapus reset");
});

test("workspace mengalah ke panel samping game hanya bila benar-benar bertumpuk", () => {
  const sheet = { left: 360, top: 60, width: 380, height: 700 };
  assert.equal(P.shouldYieldToNativePanel({ left: 40, top: 50, width: 380, height: 760 }, sheet), true, "panel Ojol desa di bawah lembar");
  assert.equal(P.shouldYieldToNativePanel({ left: 0, top: 50, width: 370, height: 760 }, sheet), false, "hanya bersinggungan < 24 px");
  assert.equal(P.shouldYieldToNativePanel(null, sheet), false, "panel game tertutup");
  assert.equal(P.shouldYieldToNativePanel({ left: 40, top: 50, width: 0, height: 0 }, sheet), false, "panel tersembunyi");
  assert.equal(P.shouldYieldToNativePanel({ left: 40, top: 50, width: 380, height: 760 }, null), false, "lembar belum pernah terukur");
});
