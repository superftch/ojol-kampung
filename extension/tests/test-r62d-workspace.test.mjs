// R6.2D: presentasi kontrol Mancing di Unified Workspace. Content script Mancing dijalankan sungguhan di vm (DOM
// tiruan, timer manual, localStorage) dengan host workspace dan lifecycle per-mount asli, seperti shell. Rollback
// (`presentation: "legacy"`) tetap diuji di test-r6-lifecycle / test-r6-context / test-lifecycle.
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { mancingSandbox } from "./helpers/mancing-sandbox.mjs";

const SETTINGS_KEY = "ks_mancing_settings_v1";
const count = (map) => [...map.values()].reduce((n, s) => n + s.size, 0);
const intervals = (timers) => [...timers.live.values()].filter((t) => t.kind === "interval");
const ids = (html) => new Set([...String(html).matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

/** Pindah rute (popstate) lalu satu tick loop cepat 40 ms, seperti di test-r6-lifecycle. */
function navigate(env, pathname) {
  env.location.pathname = pathname;
  env.sandbox.window.dispatchEvent({ type: "popstate" });
  tick(env);
}
function tick(env) {
  for (const [h, t] of [...env.timers.live]) if (t.kind === "interval" && t.ms === 40) env.timers.fire(h);
}

/** Jalankan Mancing dengan presentasi workspace; `mount()` meniru shell (lifecycle anak per tampilan). */
function startMancingWorkspace(env) {
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule("features/mancing/content.ts", env.sandbox).start({ presentation: "workspace", host });
  const container = env.dom.document.createElement("div");
  env.dom.document.body.appendChild(container);
  let viewLife = null;
  const unmount = () => { viewLife?.dispose(); viewLife = null; };
  const mount = () => {
    unmount();
    viewLife = createLifecycle(env.timers);
    host.get("mancing").activity.mount(container, viewLife);
  };
  return {
    host, container, mount, unmount,
    el: (id) => env.dom.byId.get(id),
    entry: () => host.get("mancing"),
    viewSize: () => viewLife?.size ?? 0,
    stop: () => { unmount(); stop(); }
  };
}

test("R6.2D mancing workspace: terdaftar di semua rute; kontrol hanya di /mancing; satu presentasi kontrol", () => {
  const env = mancingSandbox();
  const rt = startMancingWorkspace(env);
  assert.equal(rt.entry().activity.followsContext, true, "aktivitas area: Follow game boleh membuka tampilannya");
  assert.equal(rt.entry().activity.label, "Mancing");
  assert.equal(rt.entry().available, false, "di luar /mancing");
  rt.mount();
  assert.match(rt.container.innerHTML, /id="ks-ws-notice-mancing"/, "di luar /mancing: pemberitahuan");

  navigate(env, "/mancing");
  assert.equal(rt.entry().available, true);
  assert.match(rt.container.innerHTML, /id="ks-mancing-view"/, "tampilan yang terbuka dipasang ulang dengan kontrol");
  assert.doesNotMatch(rt.container.innerHTML, /ks-mancing-toggle|ks-mancing-header|data-ks-resize/, "tanpa header seret, lipat, atau tepi ubah ukuran sendiri");
  assert.match(rt.container.innerHTML, /id="ks-mancing-mini-win"/, "jendela mini tetap ada");
  assert.equal(env.dom.byId.get("ks-mancing-hud"), undefined, "panel Mancing lama tidak dibuat");

  navigate(env, "/");
  assert.equal(rt.entry().available, false);
  assert.match(rt.container.innerHTML, /id="ks-ws-notice-mancing"/, "keluar /mancing: kontrol dilepas, kembali ke pemberitahuan");
  rt.stop();
  assert.equal(rt.entry(), undefined, "stop() mencabut aktivitas");
});

test("R6.2D mancing: paritas kontrol panel lama dan tampilan workspace (id, tab, setelan, konfirmasi)", () => {
  const env = mancingSandbox();
  const hud = runModule("features/mancing/hud.ts", env.sandbox);
  const legacy = ids(hud.renderMancingHudMarkup("wss://lobby.example"));
  const view = ids(hud.renderMancingViewMarkup("wss://lobby.example"));
  const shellOnly = new Set(["ks-mancing-header", "ks-mancing-toggle"]);
  const missing = [...legacy].filter((id) => !shellOnly.has(id) && !view.has(id));
  assert.deepEqual(missing, [], "setiap kontrol panel lama ada di workspace");
  const extra = [...view].filter((id) => !legacy.has(id));
  assert.deepEqual(extra, ["ks-mancing-view"], "workspace hanya menambah akar tampilan");
  for (const id of ["ks-mancing-start-btn", "ks-mancing-lastone-btn", "ks-plan-alert-confirm", "ks-plan-alert-cancel", "ks-tab-lobby", "ks-tab-settings", "ks-crew-log-copy", "ks-lobby-host-btn"]) {
    assert.ok(view.has(id), id);
  }
});

test("R6.2D mancing: buka-tutup tampilan berulang tidak menumpuk listener, interval, atau permintaan data", async () => {
  const env = mancingSandbox();
  const rt = startMancingWorkspace(env);
  const bootIntervals = intervals(env.timers).length; // interval mesin sejak boot (sama dengan panel lama)
  navigate(env, "/mancing");
  await new Promise((r) => setImmediate(r));
  const kru = () => env.fetches.filter((f) => f.url.includes("/api/pancing/kru")).length;
  const pancing = () => env.fetches.filter((f) => /\/api\/pancing$/.test(f.url)).length;
  const kruAtEntry = kru();
  assert.ok(kruAtEntry >= 1, "status kru dimuat saat masuk /mancing walau tampilan belum dibuka (mesin)");
  assert.ok(pancing() >= 1, "profil harian dimuat saat masuk /mancing (mesin)");

  const closed = { win: count(env.winListeners), intervals: intervals(env.timers).length, timers: env.timers.live.size };
  rt.mount();
  const open = { win: count(env.winListeners), intervals: intervals(env.timers).length, size: rt.viewSize() };
  assert.equal(open.intervals, closed.intervals + 1, "satu interval tampilan (auto-scan lobby) selama tampilan terbuka");
  for (let i = 0; i < 25; i++) {
    rt.unmount();
    assert.equal(rt.container.innerHTML, "", "tampilan dilepas");
    rt.mount();
    tick(env);
  }
  assert.equal(count(env.winListeners), open.win, "listener window tidak bertambah per pemasangan");
  assert.equal(intervals(env.timers).length, open.intervals, "interval tampilan tidak menumpuk");
  assert.equal(rt.viewSize(), open.size, "lingkup tampilan berukuran tetap");
  await new Promise((r) => setImmediate(r));
  assert.equal(kru(), kruAtEntry, "membuka ulang tampilan tidak memuat ulang status kru");
  rt.unmount();
  assert.equal(intervals(env.timers).length, closed.intervals, "tutup: kembali ke garis dasar");
  assert.equal(env.timers.live.size, closed.timers, "tidak ada timer tampilan yatim");

  // Kunjungan SPA berulang dengan tampilan terbuka (MAN-X04 di workspace).
  rt.mount();
  navigate(env, "/");
  const off = { win: count(env.winListeners), intervals: intervals(env.timers).length, timers: env.timers.live.size };
  assert.equal(off.intervals, bootIntervals, "di luar /mancing: tanpa loop 40 ms dan tanpa interval tampilan");
  for (let i = 0; i < 12; i++) {
    navigate(env, "/mancing");
    assert.match(rt.container.innerHTML, /id="ks-mancing-view"/);
    navigate(env, "/mancing");
    navigate(env, "/");
    assert.match(rt.container.innerHTML, /id="ks-ws-notice-mancing"/);
  }
  assert.equal(count(env.winListeners), off.win, "listener window kembali ke garis dasar");
  assert.equal(intervals(env.timers).length, bootIntervals, "tanpa interval yatim setelah 12 kunjungan");
  assert.equal(env.timers.live.size, off.timers, "tanpa timer yatim setelah 12 kunjungan");
  rt.stop();
});

test("R6.2D mancing: setelan & tab tersimpan bertahan saat tampilan dipasang ulang dan setelah muat ulang", () => {
  const env = mancingSandbox();
  const rt = startMancingWorkspace(env);
  navigate(env, "/mancing");
  rt.mount();
  assert.equal(rt.el("ks-opt-auto-kulkas").checked, false, "bawaan mati");
  rt.el("ks-opt-auto-kulkas").onchange({ target: { checked: true } });
  rt.el("ks-tab-settings").onclick();
  const saved = JSON.parse(env.store.get(SETTINGS_KEY));
  assert.equal(saved.autoPindahKulkas, true, "disimpan ke kunci setelan yang sama");
  assert.equal(saved.activeTab, "settings");

  rt.unmount();
  rt.mount();
  assert.equal(rt.el("ks-opt-auto-kulkas").checked, true, "pasang ulang: centang dipulihkan dari config");
  assert.equal(rt.el("ks-panel-settings").style.display, "block", "tab tersimpan dipulihkan");
  assert.equal(rt.el("ks-panel-main").style.display, "none");
  rt.stop();

  // Muat ulang tab: content script baru membaca kunci yang sama.
  const env2 = mancingSandbox();
  env2.store.set(SETTINGS_KEY, JSON.stringify(saved));
  const rt2 = startMancingWorkspace(env2);
  navigate(env2, "/mancing");
  rt2.mount();
  assert.equal(rt2.el("ks-opt-auto-kulkas").checked, true);
  assert.equal(rt2.el("ks-panel-settings").style.display, "block");
  rt2.stop();
});

test("R6.2D mancing: eksekusi terpisah dari presentasi; menutup tampilan tidak menghentikan loop atau ketersediaan", () => {
  const env = mancingSandbox();
  const rt = startMancingWorkspace(env);
  navigate(env, "/mancing");
  rt.mount();
  const loop = () => intervals(env.timers).filter((t) => t.ms === 40).length;
  assert.equal(loop(), 1, "loop 40 ms berjalan di /mancing");
  rt.unmount(); // pengguna beralih ke aktivitas lain di workspace
  tick(env);
  assert.equal(loop(), 1, "loop tetap berjalan tanpa tampilan");
  assert.equal(rt.entry().available, true, "konteks tetap /mancing");
  assert.equal(env.dom.byId.get("ks-mancing-hud"), undefined, "tidak jatuh kembali ke panel lama");
  rt.mount();
  assert.match(rt.container.innerHTML, /id="ks-mancing-view"/);
  rt.stop();
  assert.equal(loop(), 0, "stop() melepas loop");
});

test("R6.2D mancing rollback: presentasi legacy tidak mendaftar ke workspace dan memakai panel lama", () => {
  const env = mancingSandbox();
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const stop = runModule("features/mancing/content.ts", env.sandbox).start({ presentation: "legacy", host });
  assert.equal(host.get("mancing"), undefined);
  navigate(env, "/mancing");
  assert.ok(env.dom.byId.get("ks-mancing-hud"), "panel lama dipasang di /mancing");
  assert.equal(env.dom.byId.get("ks-mancing-view"), undefined);
  stop();
});

test("R6.2D mancing: tombol & modal di workspace tidak pernah dianggap kontrol game", () => {
  const env = mancingSandbox();
  const dom = runModule("features/mancing/game-dom.ts", env.sandbox);
  const cast = runModule("features/mancing/cast.ts", env.sandbox);
  const inRoot = (root) => ({ closest: (sel) => (sel === root ? {} : null) });
  assert.equal(dom.isMancingUiElement(inRoot("#ks-workspace")), true);
  assert.equal(dom.isMancingUiElement(inRoot("#ks-mancing-hud")), true);
  assert.equal(dom.isMancingUiElement(inRoot("#ks-game")), false);
  assert.equal(dom.isVisibleModalElement(inRoot("#ks-workspace")), false, "modal di workspace bukan modal game");

  const ours = { textContent: "Lempar", ...inRoot("#ks-workspace") };
  const game = { textContent: "Lempar", closest: () => null };
  const root = { querySelector: () => null, querySelectorAll: () => [ours, game] };
  assert.equal(cast.findCastButton("lempar", root), game, "tombol game, bukan tombol workspace");
});

test("R6.2D registri: Mancing berada di workspace; kunci posisi panel lama tetap (kompatibilitas storage)", () => {
  const env = mancingSandbox();
  const reg = runModule("shared/hud-registry.ts", env.sandbox);
  const mancing = reg.HUD_PANELS.find((p) => p.id === "mancing");
  assert.deepEqual([...mancing.posKeys], ["ks_hud_pos_mancing"]);
  assert.equal(mancing.inWorkspace, true);
});
