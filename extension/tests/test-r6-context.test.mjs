// R6.0 konteks game bersama (CTX-X01, BRB-X09, KRJ-X04/X05): rute yang sama menghasilkan panel yang sama,
// baik dicapai lewat pemuatan penuh maupun navigasi SPA (push/replace/Back/Forward). Content script fitur
// dijalankan sungguhan di vm dengan DOM tiruan; navigasi = mengganti pathname lalu memancarkan event
// Navigation API `currententrychange` (seperti Chrome) atau popstate (cadangan).
import test from "node:test";
import assert from "node:assert/strict";
import { contextForPath, createGameContextSource } from "../src/shared/game-context.ts";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";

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

// --- Sumber konteks ----------------------------------------------------------------------------

test("contextForPath: aktivitas dari awalan rute; dasbor = null; lokasi tak terbaca = unknown", () => {
  assert.deepEqual(contextForPath("/mancing"), { path: "/mancing", activity: "mancing", known: true });
  assert.deepEqual(contextForPath("/diving/laut"), { path: "/diving/laut", activity: "diving", known: true });
  assert.deepEqual(contextForPath("/berburu"), { path: "/berburu", activity: "berburu", known: true });
  assert.deepEqual(contextForPath("/airsoft"), { path: "/airsoft", activity: "airsoft", known: true });
  assert.deepEqual(contextForPath("/"), { path: "/", activity: null, known: true });
  assert.deepEqual(contextForPath("/kota"), { path: "/kota", activity: null, known: true });
  assert.deepEqual(contextForPath(undefined), { path: "", activity: null, known: false });
});

test("game context: Navigation API — satu listener untuk semua pelanggan, tanpa timer; beri tahu hanya saat path berubah", () => {
  let path = "/";
  const nav = fakeTarget();
  const win = fakeTarget();
  let intervals = 0;
  const src = createGameContextSource({ readPath: () => path, navigation: nav, window: win, setInterval: () => { intervals++; return 1; }, clearInterval() {} });
  const seen = [];
  const a = src.subscribe((next, prev) => seen.push(`a:${prev.path}->${next.path}`));
  const b = src.subscribe((next) => seen.push(`b:${next.activity}`));
  assert.equal(nav.count(), 1, "satu listener currententrychange");
  assert.equal(win.count(), 0, "tidak perlu popstate");
  assert.equal(intervals, 0, "tidak ada polling");

  path = "/mancing"; nav.dispatchEvent({ type: "currententrychange" }); // push
  path = "/mancing"; nav.dispatchEvent({ type: "currententrychange" }); // replace query: path sama
  path = "/"; nav.dispatchEvent({ type: "currententrychange" }); // Back
  assert.deepEqual(seen, ["a:/->/mancing", "b:mancing", "a:/mancing->/", "b:null"]);
  a(); a();
  assert.equal(nav.count(), 1);
  b();
  assert.equal(nav.count(), 0, "listener dilepas saat pelanggan terakhir pergi");
});

test("game context: cadangan tanpa Navigation API = popstate + polling 1 dtk hanya selama ada pelanggan", () => {
  let path = "/";
  const win = fakeTarget();
  const live = new Map();
  let seq = 0;
  const src = createGameContextSource({ readPath: () => path, window: win, setInterval: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; }, clearInterval: (h) => live.delete(h) });
  assert.equal(live.size, 0, "tanpa pelanggan tidak ada timer");
  const seen = [];
  const off = src.subscribe((next) => seen.push(next.path));
  assert.equal(live.size, 1);
  assert.equal([...live.values()][0].ms, 1000);
  path = "/diving"; [...live.values()][0].fn();
  path = "/"; win.dispatchEvent({ type: "popstate" });
  assert.deepEqual(seen, ["/diving", "/"]);
  off();
  assert.equal(live.size, 0);
  assert.equal(win.count(), 0);
});

test("game context: current() tanpa pelanggan membaca lokasi terbaru; pelanggan yang melempar tidak menghalangi yang lain", () => {
  let path = "/";
  const nav = fakeTarget();
  const src = createGameContextSource({ readPath: () => path, navigation: nav });
  path = "/berburu";
  assert.equal(src.current().activity, "berburu");
  const seen = [];
  src.subscribe(() => { throw new Error("boom"); });
  src.subscribe((next) => seen.push(next.path));
  path = "/"; nav.dispatchEvent({ type: "currententrychange" });
  assert.deepEqual(seen, ["/"]);
});

const shown = (el) => Boolean(el) && el.style.display !== "none";

test("Berburu (BRB-X09): masuk lewat SPA = pemuatan penuh; keluar menyembunyikan panel; Auto-hunt menyala tetap terlihat", () => {
  // Pemuatan penuh di /berburu (acuan).
  const full = sandboxFor("/berburu");
  const stopFull = runModule("features/berburu/content.ts", full.sandbox).start({ presentation: "legacy" });
  assert.ok(shown(full.dom.byId.get("ks-berburu-hud")), "pemuatan penuh: panel tampil");
  stopFull();

  // Dimuat di dasbor lalu SPA ke /berburu.
  const env = sandboxFor("/");
  const stop = runModule("features/berburu/content.ts", env.sandbox).start({ presentation: "legacy" });
  assert.equal(env.dom.byId.get("ks-berburu-hud"), undefined, "dasbor: tidak ada panel Berburu");
  env.go("/berburu");
  const hud = env.dom.byId.get("ks-berburu-hud");
  assert.ok(shown(hud), "SPA masuk: panel tampil seperti pemuatan penuh");
  assert.ok(env.win.listeners.get("ks_berburu_state")?.size === 1, "runtime aktif sekali");
  env.go("/");
  assert.equal(hud.style.display, "none", "SPA keluar: panel disembunyikan (sama dengan pemuatan penuh di dasbor)");
  env.go("/berburu");
  assert.ok(shown(env.dom.byId.get("ks-berburu-hud")), "kembali: panel tampil lagi");
  assert.equal(env.win.listeners.get("ks_berburu_state").size, 1, "tidak ada inisialisasi ganda");

  // Auto-hunt menyala lalu keluar: status & Stop tetap terlihat (mesin tidak dihentikan oleh R6.0).
  env.dom.byId.get("ks-bb-autohunt").click();
  env.go("/");
  assert.ok(shown(env.dom.byId.get("ks-berburu-hud")), "Auto-hunt menyala: panel tetap terlihat di luar rute");
  stop();
  assert.equal(env.nav.count(), 0, "langganan konteks dilepas");
});

test("Ojol (CTX-X01): dimuat di /mancing lalu SPA ke dasbor = pemuatan penuh di dasbor; panel ikut aturan rute", () => {
  const stored = { ks_ojol_hud_visible: true };
  const full = sandboxFor("/", { stored });
  const stopFull = runModule("features/ojol/content.ts", full.sandbox).start({ presentation: "legacy" });
  assert.ok(shown(full.dom.byId.get("ks-ojol-hud")), "acuan: pemuatan penuh di dasbor menampilkan panel");
  stopFull();

  const env = sandboxFor("/mancing", { stored });
  const stop = runModule("features/ojol/content.ts", env.sandbox).start({ presentation: "legacy" });
  assert.equal(env.dom.byId.get("ks-ojol-hud"), undefined, "rute pengecualian saat dimuat: Ojol belum aktif");
  const intervalsBefore = [...env.timers.values()].filter((t) => t.kind === "interval").length;
  env.go("/");
  const hud = env.dom.byId.get("ks-ojol-hud");
  assert.ok(shown(hud), "SPA ke dasbor: panel tampil");
  const loops = [...env.timers.values()].filter((t) => t.kind === "interval").length - intervalsBefore;
  env.go("/mancing");
  assert.equal(hud.style.display, "none", "SPA ke /mancing saat diam: disembunyikan (sama dengan pemuatan penuh)");
  env.go("/");
  assert.ok(shown(hud), "kembali ke dasbor: tampil lagi");
  assert.equal([...env.timers.values()].filter((t) => t.kind === "interval").length - intervalsBefore, loops, "tidak ada loop ganda");

  // Berjalan lalu pindah ke /mancing: tetap terlihat; Stop di sana menyembunyikannya.
  env.dom.byId.get("ks-ojol-btn-start").onclick();
  env.go("/mancing");
  assert.ok(shown(hud), "Ojol berjalan: panel (status & Stop) tetap terlihat");
  env.dom.byId.get("ks-ojol-btn-start").onclick();
  assert.equal(hud.style.display, "none", "setelah Stop di rute pengecualian: disembunyikan");
  // Pilihan pengguna tetap dihormati.
  env.go("/");
  env.setStored("ks_ojol_hud_visible", false);
  assert.equal(hud.style.display, "none");
  stop();
});

test("Kebutuhan (CTX-X01): SPA ke dasbor membangunkan fitur; panel ikut aturan rute; GET hanya saat benar-benar tampil", async () => {
  const env = sandboxFor("/diving", { stored: { ks_kebutuhan_hud_visible: true } });
  const stop = runModule("features/kebutuhan/content.ts", env.sandbox).start({ presentation: "legacy" });
  assert.equal(env.dom.byId.get("ks-kebutuhan-hud"), undefined);
  env.go("/");
  const hud = env.dom.byId.get("ks-kebutuhan-hud");
  assert.ok(shown(hud));
  const getsAfterShow = env.fetches.length;
  env.setStored("ks_kebutuhan_hud_visible", true); // sudah tampil: tidak ada GET tambahan
  assert.equal(env.fetches.length, getsAfterShow);
  env.go("/berburu");
  assert.equal(hud.style.display, "none");
  env.go("/");
  assert.ok(shown(hud));
  stop();
});

test("Kerja (KRJ-X04/X05): rute pengecualian menolak tampil dari storage; keluar menyembunyikan; observer hanya di rute Kerja", () => {
  const env = sandboxFor("/");
  const stop = runModule("features/kerja/content.ts", env.sandbox).start({ presentation: "legacy" });
  const hud = env.dom.byId.get("ks-kerja-hud");
  assert.ok(hud);
  assert.equal(env.observers.length, 1);
  assert.equal(env.observers[0].active, true, "dasbor: pengamat aktif");

  env.go("/mancing");
  assert.equal(env.observers[0].active, false, "rute aktivitas: pengamat body diputus");
  const postsBefore = env.fetches.filter((f) => f.method === "POST").length;
  env.setStored("ks_kerja_hud_visible", true);
  assert.equal(hud.style.display, "none", "popup menyalakan panel di /mancing: tidak tampil (sama dengan pemuatan penuh)");
  assert.equal(env.fetches.filter((f) => f.method === "POST").length, postsBefore, "tidak ada aksi server saat panel tidak tampil");

  env.go("/");
  assert.equal(env.observers[0].active, true);
  assert.ok(shown(hud), "kembali ke dasbor: pilihan pengguna diterapkan");
  env.go("/diving");
  assert.equal(hud.style.display, "none", "SPA keluar: disembunyikan");
  stop();
  assert.equal(env.observers[0].active, false);
  assert.equal(env.nav.count(), 0);
});

test("Mancing: loop & HUD mengikuti konteks berbasis event, tanpa timer penjaga di luar /mancing", () => {
  const env = sandboxFor("/");
  const stop = runModule("features/mancing/content.ts", env.sandbox).start({ presentation: "legacy" });
  const intervalsOff = [...env.timers.values()].filter((t) => t.kind === "interval");
  assert.equal(intervalsOff.some((t) => t.ms === 1000 || t.ms === 40), false, "dasbor: tidak ada penjaga 1 dtk / loop 40 ms");
  env.go("/mancing");
  const fast = [...env.timers.entries()].find(([, t]) => t.kind === "interval" && t.ms === 40);
  assert.ok(fast, "masuk /mancing: loop 40 ms menyala");
  fast[1].fn();
  assert.ok(env.dom.byId.get("ks-mancing-hud"), "HUD terpasang");
  env.go("/");
  assert.equal(env.dom.byId.get("ks-mancing-hud"), undefined, "keluar: HUD dilepas");
  assert.equal([...env.timers.values()].some((t) => t.kind === "interval" && t.ms === 40), false, "loop 40 ms berhenti");
  stop();
});
