// R6.3D: polesan akhir. Ketersediaan Kantor terpisah dari status eksekusi, overlay menempatkan ulang diri saat dock
// berpindah (layar sempit), Stop Mancing di luar /mancing memakai jalur Stop yang sama, log rutin terlipat, dan tombol
// kembali "All activities" sebagai tombol navigasi sekunder. Semua dijalankan sungguhan di vm (DOM tiruan).
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";
import { mancingSandbox } from "./helpers/mancing-sandbox.mjs";

const kerjaHud = await import("../src/features/kerja/hud.ts");
const kerjaEngine = await import("../src/features/kerja/engine.ts");
const kerjaContent = await import("../src/features/kerja/content.ts");
const dock = await import("../src/shared/workspace/dock.ts");

const STATS = { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 };
const settle = async () => { for (let i = 0; i < 200; i++) await new Promise((r) => setImmediate(r)); };

// --- Kerja ----------------------------------------------------------------------------------------

test("Kerja: Kantor tutup = satu baris ketersediaan (alasan + jam buka), bukan diulang di status", () => {
  const view = kerjaHud.describeJob({
    activeJobMode: "kantor",
    lastKantor: { nama: "Bank", buka: false, alasan: "Kantor <tutup>", jam: { from: "08:00", to: "16:00" } },
    lastMalam: null, config: kerjaEngine.DEFAULT_KERJA_CONFIG, stats: STATS
  });
  assert.equal(view.progressText, null);
  assert.match(view.progressHtml, /class="ks-kerja-avail" data-state="closed"/);
  assert.match(view.progressHtml, /Kantor &lt;tutup&gt;<\/span><span class="ks-kerja-opens">Opens in ~[^<]+<\/span>/, "teks server di-escape; jam buka di baris sendiri di bawah alasan");
  assert.match(view.jobHtml, /<b>Bank<\/b>/, "baris pekerjaan tetap nama Kantor");

  // Status eksekusi saat diam menjelaskan perilaku Start yang sudah ada, tanpa mengulang alasan tutup.
  assert.equal(kerjaContent.KERJA_STATUS.closedIdle(true), "Start waits for office hours, then works.");
  assert.match(kerjaContent.KERJA_STATUS.closedIdle(false), /^Start stops right away while the Kantor is closed\. Turn on Wait for office hours in Advanced/);
  for (const s of [kerjaContent.KERJA_STATUS.closedIdle(true), kerjaContent.KERJA_STATUS.closedFor, kerjaContent.KERJA_STATUS.closedStopped]) {
    assert.doesNotMatch(s, /opens in/i, "jam buka hanya di baris ketersediaan");
  }
});

test("Log aktivitas rutin terlipat di disclosure 'Activity log' dengan id log lama", () => {
  const html = kerjaHud.renderKerjaHudHtml(kerjaEngine.DEFAULT_KERJA_CONFIG);
  assert.match(html, /<details class="ks-hud__section ks-hud__logs">\s*<summary>Activity log<\/summary>\s*<div id="ks-kerja-logs" class="ks-hud__log"/);
  assert.doesNotMatch(html, /<details class="ks-hud__section ks-hud__logs" open/, "tertutup secara bawaan");
});

// --- Overlay & dock -------------------------------------------------------------------------------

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
/** Dock di kiri bawah (layar sempit): kolom lembar workspace dicadangkan di kanannya. */
function addLeftDock(env) {
  const el = env.dom.document.createElement("div");
  el.id = dock.WORKSPACE_DOCK_ID;
  el.getBoundingClientRect = () => ({ left: 12, top: 600, right: 58, bottom: 646, width: 46, height: 46 });
  env.dom.document.body.appendChild(el);
}

test("overlay: dock dipasang/berpindah setelah overlay → penempatan otomatis diulang, kolom lembar dihindari", () => {
  const { env, createLifecycle, ov } = overlayEnv();
  const life = createLifecycle(env.timers);
  const o = ov.createGameOverlay(life, OPTS);
  o.setEligible(true);
  assert.equal(o.root.style.left, "12px", "tanpa dock: pojok kiri bawah");
  addLeftDock(env);
  env.win.dispatchEvent({ type: dock.DOCK_LAYOUT_EVENT });
  const left = parseInt(o.root.style.left, 10);
  assert.ok(left >= 12 + 46 + 12 + 380, `overlay keluar dari kolom lembar (left=${left})`);
  life.dispose();
  assert.equal(env.win.count(), 0, "listener event dock ikut dilepas");
});

test("overlay: posisi tersimpan tidak disentuh event dock", () => {
  const { env, createLifecycle, ov } = overlayEnv();
  env.sandbox.localStorage.setItem("ks_hud_pos_t", JSON.stringify({ left: 40, top: 200 }));
  const life = createLifecycle(env.timers);
  const o = ov.createGameOverlay(life, OPTS);
  o.setEligible(true);
  const before = [o.root.style.left, o.root.style.top];
  addLeftDock(env);
  env.win.dispatchEvent({ type: dock.DOCK_LAYOUT_EVENT });
  assert.deepEqual([o.root.style.left, o.root.style.top], before);
  life.dispose();
});

// --- Mancing off-route Stop -----------------------------------------------------------------------

const PANCING = {
  hariIni: { lempar: 14, dapat: 9 }, jual: { hariIni: 12, maks: 30 }, tas: { ikan: 7, maks: 20, isi: [] }, saldoMilli: 482500,
  kapal: { lepasM: 40, lampu: true, joran: 2, daftar: [{ id: "perahu", nama: "Perahu Kayu", dipakai: true, joran: 2 }] },
  jaring: { sisa: 1, harian: 1 }, umpan: [{ id: "cacing", nama: "Cacing Laut", stok: 18 }]
};
function navigate(env, pathname) {
  env.location.pathname = pathname;
  env.sandbox.window.dispatchEvent({ type: "popstate" });
  for (const [h, t] of [...env.timers.live]) if (t.kind === "interval" && t.ms === 40) env.timers.fire(h);
}

test("Mancing di luar /mancing: Waiting + Stop selama Auto-Mancing menyala; Stop = jalur Stop yang sama; lalu pemberitahuan", async () => {
  const env = mancingSandbox();
  env.store.set("ks_mancing_settings_v1", JSON.stringify({ strategiUmpan: "just-go" }));
  env.sandbox.fetch = async (url, opts) => {
    env.fetches.push({ url: String(url), method: opts?.method || "GET" });
    const body = String(url).endsWith("/api/pancing") ? PANCING : {};
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => "application/json" } };
  };
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule("features/mancing/content.ts", env.sandbox).start({ presentation: "workspace", host });
  const container = env.dom.document.createElement("div");
  env.dom.document.body.appendChild(container);
  const viewLife = createLifecycle(env.timers);
  host.get("mancing").activity.mount(container, viewLife);

  // Tanpa Auto-Mancing di luar rute: pemberitahuan lama (tanpa Stop).
  assert.match(container.innerHTML, /id="ks-ws-notice-mancing"/);

  navigate(env, "/mancing");
  await settle();
  env.dom.byId.get("ks-mancing-start-btn").onclick();
  await settle();
  assert.equal(env.dom.byId.get("ks-mancing-start-btn").dataset.action, "stop", "Start lewat tombol yang ada: berjalan");

  navigate(env, "/");
  await settle();
  assert.match(container.innerHTML, /id="ks-mancing-offroute"/, "status + Stop di luar rute");
  assert.doesNotMatch(container.innerHTML, /id="ks-mancing-view"/, "bukan kontrol penuh (tanpa pemuatan per kunjungan)");
  const stopBtn = env.dom.byId.get("ks-mancing-offroute-stop");
  assert.ok(stopBtn);
  for (const fn of [...(stopBtn._listeners.get("click") ?? [])]) fn({});
  await settle();
  assert.match(container.innerHTML, /id="ks-ws-notice-mancing"/, "setelah Stop: kembali ke pemberitahuan");
  assert.doesNotMatch(container.innerHTML, /ks-mancing-offroute/);

  navigate(env, "/mancing");
  await settle();
  assert.match(container.innerHTML, /id="ks-mancing-view"/, "kembali ke /mancing: kontrol penuh, tidak berjalan lagi");
  assert.notEqual(env.dom.byId.get("ks-mancing-start-btn").dataset.action, "stop", "Stop berlaku: tidak dilanjutkan");
  viewLife.dispose();
  stop();
});
