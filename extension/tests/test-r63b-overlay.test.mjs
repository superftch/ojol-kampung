// R6.3B: overlay gameplay Berburu & Futsal (visibilitas sendiri, posisi sendiri, cleanup lifecycle) dan penempatan
// murni. Overlay dijalankan sungguhan di vm (DOM tiruan dari feature-sandbox); fitur dijalankan dengan host workspace
// asli seperti di test-r62d-workspace.
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";
import { placeOverlay, snapOverlay } from "../src/shared/workspace/placement.ts";

const VIEW = { width: 1280, height: 860 };
const SIZE = { width: 160, height: 220 };
const hits = (p, o) => p.left < o.left + o.width && p.left + SIZE.width > o.left && p.top < o.top + o.height && p.top + SIZE.height > o.top;

test("placeOverlay: pojok pilihan bila bebas; menghindari penghalang; tetap di viewport", () => {
  const free = placeOverlay(SIZE, VIEW, [], 60, "bottom-left");
  assert.deepEqual(free, { left: 12, top: VIEW.height - 12 - SIZE.height, clear: true });
  const top = placeOverlay(SIZE, VIEW, [], 60, "top-left");
  assert.equal(top.top, 72, "di bawah area aman atas (safeTop + margin)");

  // Minimap bawaan di kiri bawah: overlay naik di atasnya, tidak menimpa.
  const minimap = { left: 0, top: 540, width: 220, height: 320 };
  const p = placeOverlay(SIZE, VIEW, [minimap], 60, "bottom-left");
  assert.equal(p.clear, true);
  assert.equal(hits(p, minimap), false);
  assert.ok(p.left >= 12 && p.top >= 12 && p.left + SIZE.width <= VIEW.width - 12 && p.top + SIZE.height <= VIEW.height - 12);

  // Semua tertutup: jatuh ke pojok pilihan, ditandai tidak bersih.
  const wall = { left: 0, top: 0, width: VIEW.width, height: VIEW.height };
  assert.equal(placeOverlay(SIZE, VIEW, [wall], 60, "top-left").clear, false);
});

test("snapOverlay: posisi bebas dipertahankan; di atas penghalang digeser keluar; dijepit ke viewport", () => {
  const sheet = { left: 800, top: 0, width: 380, height: VIEW.height };
  assert.deepEqual(snapOverlay({ left: 300, top: 200 }, SIZE, VIEW, [sheet]), { left: 300, top: 200 });
  const snapped = snapOverlay({ left: 900, top: 200 }, SIZE, VIEW, [sheet]);
  assert.equal(hits(snapped, sheet), false);
  assert.deepEqual(snapOverlay({ left: -500, top: 5000 }, SIZE, VIEW, []), { left: 12, top: VIEW.height - 12 - SIZE.height });
});

function overlayEnv() {
  const env = sandboxFor("/berburu");
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const ov = runModule("shared/workspace/overlay.ts", env.sandbox);
  return { env, createLifecycle, ov };
}
const OPTS = {
  id: "t-ov", activity: "berburu", title: "Radar", icon: "berburu", label: "Test radar", posKey: "ks_hud_pos_t", visibleKey: "ks_t_visible",
  canvas: { id: "t-ov-canvas", width: 100, height: 100, label: "radar" }, corner: "bottom-left", readout: true
};

test("overlay: tampil hanya bila konteks berlaku DAN preferensi Visible; Hide dan sakelar workspace tersinkron", () => {
  const { env, createLifecycle, ov } = overlayEnv();
  const life = createLifecycle(env.timers);
  const o = ov.createGameOverlay(life, OPTS);
  assert.equal(o.root.isConnected, true);
  assert.equal(o.root.hidden, true, "belum berlaku: tersembunyi");
  assert.equal(o.isPreferred(), true, "bawaan Visible");

  o.setEligible(true);
  assert.equal(o.root.hidden, false);
  assert.match(o.root.style.left, /px$/, "ditempatkan otomatis saat tampil");

  // Sakelar workspace (pemilik visibilitas).
  const view = env.dom.document.createElement("div");
  view.innerHTML = ov.overlayControlMarkup("t");
  const viewLife = createLifecycle(env.timers);
  ov.bindOverlayControl(view, "t", o, viewLife, (shown, pref) => (shown ? "Visible" : pref ? "Context" : "Hidden"));
  const sw = env.dom.byId.get("t-ov-switch");
  const reset = env.dom.byId.get("t-ov-reset");
  const hint = env.dom.byId.get("t-ov-hint");
  assert.equal(sw.checked, true);
  assert.equal(reset.hidden, false);
  assert.equal(hint.textContent, "Visible");

  // Hide di overlay → sakelar ikut mati, preferensi dipersist.
  env.dom.byId.get("t-ov-hide").click();
  assert.equal(o.root.hidden, true);
  assert.equal(sw.checked, false);
  assert.equal(sw.getAttribute("aria-checked"), "false");
  assert.equal(reset.hidden, true, "reset posisi hanya saat overlay tampil");
  assert.equal(hint.textContent, "Hidden");
  assert.equal(env.sandbox.localStorage.getItem("ks_t_visible"), "0");

  // Sakelar → overlay tampil lagi.
  sw.checked = true;
  for (const fn of sw._listeners.get("change")) fn({});
  assert.equal(o.root.hidden, false);
  assert.equal(env.sandbox.localStorage.getItem("ks_t_visible"), "1");

  // Konteks berakhir: tersembunyi, preferensi tidak berubah.
  o.setEligible(false);
  assert.equal(o.root.hidden, true);
  assert.equal(o.isPreferred(), true);
  assert.equal(hint.textContent, "Context");

  // Preferensi dibaca ulang dari storage pada overlay baru (mis. setelah reload).
  o.setPreferred(false);
  life.dispose();
  const life2 = createLifecycle(env.timers);
  assert.equal(ov.createGameOverlay(life2, OPTS).isPreferred(), false);
  life2.dispose();
  viewLife.dispose();
});

test("overlay: posisi tersimpan dihormati; reset menghapus kunci posisi dan menempatkan ulang", () => {
  const { env, createLifecycle, ov } = overlayEnv();
  env.sandbox.localStorage.setItem("ks_hud_pos_t", JSON.stringify({ left: 333, top: 222 }));
  const life = createLifecycle(env.timers);
  const o = ov.createGameOverlay(life, OPTS);
  o.setEligible(true);
  assert.notEqual(o.root.style.left, "12px", "posisi tersimpan tidak ditimpa penempatan otomatis");
  o.resetPosition();
  assert.equal(env.sandbox.localStorage.getItem("ks_hud_pos_t"), null);
  assert.equal(o.root.style.left, "12px");
  life.dispose();
});

test("overlay: dispose melepas elemen dan semua listener (window, tombol)", () => {
  const { env, createLifecycle, ov } = overlayEnv();
  const before = env.win.count();
  const life = createLifecycle(env.timers);
  const o = ov.createGameOverlay(life, OPTS);
  o.setEligible(true);
  assert.ok(env.win.count() > before, "listener resize terpasang");
  const hide = env.dom.byId.get("t-ov-hide");
  assert.ok(hide._listeners.get("click").size > 0);
  life.dispose();
  assert.equal(o.root.isConnected, false);
  assert.equal(env.win.count(), before, "tanpa listener window tersisa");
  assert.equal(hide._listeners.get("click").size, 0);
});

test("overlay: fitur mulai sebelum <body> ada → dipasang saat DOMContentLoaded", () => {
  const { env, createLifecycle, ov } = overlayEnv();
  const body = env.dom.document.body;
  env.dom.document.body = null;
  const docListeners = new Map();
  env.dom.document.addEventListener = (t, fn) => docListeners.set(t, fn);
  env.dom.document.removeEventListener = (t) => docListeners.delete(t);
  const life = createLifecycle(env.timers);
  const o = ov.createGameOverlay(life, OPTS);
  assert.equal(o.root.isConnected, false);
  env.dom.document.body = body;
  docListeners.get("DOMContentLoaded")();
  assert.equal(o.root.isConnected, true);
  life.dispose();
});

function startFeature(path, rel) {
  const env = sandboxFor(path);
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule(rel, env.sandbox).start({ presentation: "workspace", host });
  return { env, host, createLifecycle, stop };
}

test("Berburu workspace: radar overlay terpisah, berlaku hanya di /berburu, sakelar di tampilan, bersih saat stop", () => {
  const { env, host, createLifecycle, stop } = startFeature("/berburu", "features/berburu/content.ts");
  const root = env.dom.byId.get("ks-berburu-radar-overlay");
  assert.ok(root?.isConnected, "overlay dipasang");
  assert.equal(root.hidden, false, "tampil di rute Berburu (bawaan Visible)");
  assert.ok(env.dom.byId.get("ks-berburu-radar"), "kanvas radar milik overlay");

  const container = env.dom.document.createElement("div");
  const viewLife = createLifecycle(env.timers);
  host.get("berburu").activity.mount(container, viewLife);
  assert.doesNotMatch(container.innerHTML, /<canvas/, "tampilan workspace tidak menggandakan radar");
  const sw = env.dom.byId.get("ks-berburu-ov-switch");
  assert.equal(sw.checked, true);
  env.dom.byId.get("ks-berburu-radar-overlay-hide").click();
  assert.equal(root.hidden, true);
  assert.equal(sw.checked, false);
  assert.equal(env.sandbox.localStorage.getItem("ks_berburu_radar_visible"), "0");
  sw.checked = true;
  for (const fn of sw._listeners.get("change")) fn({});
  assert.equal(root.hidden, false);

  env.go("/kampung");
  assert.equal(root.hidden, true, "di luar Berburu: tersembunyi");
  env.go("/berburu");
  assert.equal(root.hidden, false);

  viewLife.dispose();
  stop();
  assert.equal(root.isConnected, false, "stop melepas overlay");
});

test("Futsal workspace: radar lapangan terpisah, tersembunyi tanpa laga, bersih saat stop; legacy tanpa overlay", () => {
  const { env, stop } = startFeature("/futsal", "features/futsal/content.ts");
  const root = env.dom.byId.get("ks-futsal-radar-overlay");
  assert.ok(root?.isConnected);
  assert.equal(root.hidden, true, "tanpa laga aktif: tersembunyi");
  assert.ok(env.dom.byId.get("ks-futsal-pitch-radar"));
  stop();
  assert.equal(root.isConnected, false);

  const legacy = sandboxFor("/futsal");
  const stopLegacy = runModule("features/futsal/content.ts", legacy.sandbox).start({ presentation: "legacy" });
  assert.equal(legacy.dom.byId.get("ks-futsal-radar-overlay"), undefined, "rollback memakai panel lama, tanpa overlay");
  stopLegacy();
});

test("markIdle: baris 'Ready, press Start' disembunyikan; status lain tetap tampil", () => {
  const env = sandboxFor("/kampung");
  const shell = runModule("shared/hud-shell.ts", env.sandbox);
  const { MESSAGE } = runModule("shared/ui-text.ts", env.sandbox);
  const el = env.dom.document.createElement("div");
  shell.markIdle(el, MESSAGE.readyPressStart);
  assert.equal(el.dataset.idle, "true");
  shell.markIdle(el, "Running");
  assert.equal(el.dataset.idle, undefined);
});
