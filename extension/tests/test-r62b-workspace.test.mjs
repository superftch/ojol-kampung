// R6.2B: Ojol & Kerja di Unified Workspace. Content script fitur dijalankan sungguhan di vm (DOM tiruan, Navigation
// API tiruan, chrome.storage dengan onChanged, timer manual). Tampilan dipasang ke wadah dengan lifecycle per-mount
// seperti shell workspace. Rollback (`presentation: "legacy"`) tetap diuji di tes panel lama masing-masing.
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";

const settle = async () => { for (let i = 0; i < 100; i++) await new Promise((r) => setImmediate(r)); };
const json = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => "" });
const intervals = (env) => [...env.timers.values()].filter((t) => t.kind === "interval").map((t) => t.ms);
const toneText = (el) => {
  const key = el?.dataset?.toneText;
  return key === undefined ? el?.textContent ?? "" : key.slice(key.indexOf("|") + 1);
};

/** Jalankan fitur dengan presentasi workspace dan host workspace asli; `mount()` meniru shell (lifecycle per-mount). */
function startWorkspaceFeature(rel, activityId, env) {
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  let notifications = 0;
  host.subscribe(() => { notifications++; });
  const stop = runModule(rel, env.sandbox).start({ presentation: "workspace", host });
  const container = env.dom.document.createElement("div");
  const viewDisposers = [];
  const unmount = () => { for (const fn of viewDisposers.splice(0).reverse()) fn(); };
  const mount = () => {
    unmount();
    host.get(activityId).activity.mount(container, { add(fn) { viewDisposers.push(fn); return fn; } });
  };
  const el = (id) => env.dom.byId.get(id);
  return {
    host, container, mount, unmount, el, viewDisposers,
    notifications: () => notifications,
    entry: () => host.get(activityId),
    stop: () => { unmount(); stop(); }
  };
}

// --- Ojol --------------------------------------------------------------------------------------

test("R6.2B ojol workspace: satu presentasi, satu mesin; tidak mengikuti konteks; tanpa listener visibilitas panel", async () => {
  const env = sandboxFor("/", { stored: { ks_ojol_hud_visible: true }, fetch: async () => json(200, { bars: { bensin: 42, kendaraan: 80, kuota: 12 } }) });
  const rt = startWorkspaceFeature("features/ojol/content.ts", "ojol", env);
  assert.equal(rt.el("ks-ojol-hud"), undefined, "tanpa panel Ojol lama");
  assert.equal(rt.entry().activity.followsContext, false, "aktivitas persisten: tidak pernah membuka tampilannya sendiri");
  assert.equal(rt.entry().available, true, "dasbor memenuhi aturan rute Ojol");
  assert.deepEqual(intervals(env), [550], "satu loop Ojol 550 ms (tidak ada inisialisasi ganda)");
  const fetchesAtBoot = env.fetches.length;
  assert.equal(fetchesAtBoot, 1, "satu GET meter saat boot, sama dengan panel lama");

  env.setStored("ks_ojol_hud_visible", false);
  env.setStored("ks_ojol_hud_visible", true);
  assert.equal(rt.el("ks-ojol-hud"), undefined, "switch visibilitas lama tidak memunculkan panel kedua");

  await settle();
  rt.mount();
  assert.match(rt.container.innerHTML, /data-activity="ojol"/);
  assert.doesNotMatch(rt.container.innerHTML, /Hide panel|Collapse panel/, "workspace yang melipat; tanpa Hide/Collapse sendiri");
  assert.equal(rt.el("ks-ojol-unavailable").hidden, true);
  assert.equal(rt.el("ks-ojol-val-bensin").textContent, "42%", "meter dari server dirender di tampilan workspace");
  assert.equal(rt.el("ks-ojol-meter-kuota").dataset.level, "crit");
  assert.equal(rt.el("ks-ojol-badge-status").textContent, "Ready");
  assert.equal(env.fetches.length, fetchesAtBoot, "memasang tampilan tidak memicu request (sama dengan panel lama yang ditampilkan)");
  rt.stop();
  assert.equal(rt.entry(), undefined, "stop() melepas pendaftaran workspace");
  assert.equal(env.timers.size, 0, "loop dihentikan");
  assert.equal(env.win.count(), 0, "listener window dilepas");
});

test("R6.2B ojol workspace: Start/Stop, pengaturan & log tetap; lepas/pasang ulang tidak menyentuh eksekusi dan tidak menumpuk", async () => {
  const env = sandboxFor("/", { fetch: async () => json(500, null) });
  const rt = startWorkspaceFeature("features/ojol/content.ts", "ojol", env);
  rt.mount();
  rt.el("ks-ojol-btn-start").onclick();
  assert.equal(rt.el("ks-ojol-badge-status").textContent, "Running");
  assert.equal(rt.el("ks-ojol-btn-start").textContent, "Stop");
  assert.equal(JSON.parse(env.sandbox.localStorage.getItem("ks_ojol_config")).autoOjol, true, "config disimpan di kunci yang sama");
  const chk = rt.el("ks-ojol-chk-auto-kebutuhan");
  chk.checked = false;
  chk.onchange();
  assert.equal(chk.disabled, true, "isi ulang dipaksa selama Auto Ojol");
  assert.equal(JSON.parse(env.sandbox.localStorage.getItem("ks_ojol_config")).autoKebutuhan, true);

  const staleBadge = rt.el("ks-ojol-badge-status");
  rt.unmount();
  assert.equal(rt.container.innerHTML, "");
  assert.equal(rt.viewDisposers.length, 0);
  // Pembaruan mesin saat tampilan dilepas tidak menulis ke tampilan lama.
  assert.ok(rt.entry(), "tetap terdaftar saat tampilan dilepas");
  const disposersPerMount = (() => { rt.mount(); const n = rt.viewDisposers.length; rt.unmount(); return n; })();
  for (let i = 0; i < 25; i++) { rt.mount(); rt.unmount(); }
  rt.mount();
  assert.equal(rt.viewDisposers.length, disposersPerMount, "pasang ulang berulang tidak menumpuk sumber daya");
  assert.deepEqual(intervals(env), [550], "tetap satu loop mesin");
  assert.equal(staleBadge.textContent, "Running", "tampilan lama tidak lagi ditulis");
  assert.equal(rt.el("ks-ojol-badge-status").textContent, "Running", "eksekusi tetap berjalan lintas pasang ulang");
  assert.equal(rt.el("ks-ojol-chk-auto-kebutuhan").checked, true, "pengaturan tampil dari mesin (dipaksa)");
  const log = rt.el("ks-ojol-log-list").innerHTML;
  assert.match(log, /Started\./);
  assert.match(log, /Refill between orders: Enabled/);

  rt.el("ks-ojol-btn-start").onclick();
  assert.equal(rt.el("ks-ojol-badge-status").textContent, "Ready");
  rt.stop();
});

test("R6.2B ojol workspace: aturan rute = ketersediaan; dimuat di /mancing → boot saat SPA ke dasbor; auto-resume dipertahankan", async () => {
  const env = sandboxFor("/mancing", { fetch: async () => json(500, null) });
  env.sandbox.localStorage.setItem("ks_ojol_config", JSON.stringify({ autoOjol: true }));
  const rt = startWorkspaceFeature("features/ojol/content.ts", "ojol", env);
  assert.equal(rt.entry().available, false, "rute pengecualian saat dimuat: belum tersedia");
  assert.deepEqual(intervals(env), [], "mesin belum boot di rute pengecualian");
  rt.mount();
  assert.equal(rt.el("ks-ojol-unavailable").hidden, false, "pemberitahuan, bukan kontrol");
  assert.equal(rt.el("ks-ojol-body").hidden, true);

  env.go("/");
  assert.deepEqual(intervals(env), [550], "SPA ke dasbor membangunkan mesin sekali");
  assert.equal(rt.entry().available, true);
  assert.equal(rt.el("ks-ojol-body").hidden, false);
  assert.equal(rt.el("ks-ojol-badge-status").textContent, "Running", "autoOjol tersimpan melanjutkan run (perilaku lama)");

  env.go("/mancing");
  assert.equal(rt.entry().available, true, "berjalan: status & Stop tetap tersedia di rute pengecualian");
  rt.el("ks-ojol-btn-start").onclick();
  assert.equal(rt.entry().available, false, "setelah Stop di rute pengecualian: tidak tersedia");
  env.go("/");
  env.go("/mancing");
  env.go("/");
  assert.deepEqual(intervals(env), [550], "navigasi berulang tidak menggandakan mesin");
  rt.stop();
  assert.equal(env.nav.count(), 0, "langganan konteks dilepas");
});

// --- Kerja -------------------------------------------------------------------------------------

function kerjaEnv(pathname, fetch, settings = { walkInUi: false, autoWaitSchedule: false }) {
  const env = sandboxFor(pathname, { fetch });
  env.sandbox.localStorage.setItem("ks_auto_kerja_settings_v1", JSON.stringify(settings));
  env.sandbox.Element = class {};
  // Jeda selesai seketika (seperti tes runtime Kerja lama); interval tetap tercatat.
  env.sandbox.setTimeout = (fn) => { queueMicrotask(fn); return 0; };
  return env;
}
const posts = (env) => env.fetches.filter((f) => f.method === "POST").length;

test("R6.2B kerja workspace: tanpa panel lama & tanpa MutationObserver; status diperiksa saat dipasang dengan cooldown C-01", async () => {
  let fail = true;
  const env = kerjaEnv("/kampung", async () => {
    if (fail) throw new Error("NetworkError");
    return json(200, { kantor: { nama: "Bank", buka: true, jam: { from: "08:00", to: "16:00" }, kerja: { poin: 3, target: 30 }, paket: {}, sesi: null } });
  });
  const rt = startWorkspaceFeature("features/kerja/content.ts", "kerja", env);
  assert.equal(rt.el("ks-kerja-hud"), undefined, "tanpa panel Kerja lama");
  assert.equal(env.observers.length, 0, "tanpa pengamat body 'muncul otomatis' (tidak ada pergantian tampilan otomatis)");
  assert.equal(rt.entry().activity.followsContext, false);
  assert.equal(rt.entry().available, true);
  assert.equal(posts(env), 0, "tidak ada aksi server sebelum tampilan dibuka");
  assert.deepEqual(intervals(env), [], "tanpa polling tambahan");

  rt.mount();
  await settle();
  assert.equal(posts(env), 1, "dipasang = satu pemeriksaan status (setara panel lama yang ditampilkan)");
  assert.equal(rt.el("ks-kerja-badge").textContent, "Failed");
  rt.unmount(); rt.mount(); await settle();
  assert.equal(posts(env), 2, "pemeriksaan gagal tidak memulai cooldown");
  fail = false;
  rt.unmount(); rt.mount(); await settle();
  assert.equal(posts(env), 3);
  assert.match(toneText(rt.el("ks-kerja-status")), /Bank/);
  for (let i = 0; i < 10; i++) { rt.unmount(); rt.mount(); }
  await settle();
  assert.equal(posts(env), 3, "cooldown 15 dtk setelah pemeriksaan berhasil");
  rt.el("ks-kerja-btn-refresh").onclick();
  await settle();
  assert.equal(posts(env), 4, "Refresh manual selalu memeriksa");
  rt.stop();
  assert.equal(rt.entry(), undefined);
  assert.equal(env.nav.count(), 0);
});

test("R6.2B kerja workspace: run berlanjut saat tampilan dilepas; pasang ulang menampilkan hasil, pengaturan & log", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const env = kerjaEnv("/", async (_url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (body?.action === "detak") { await gate; return json(200, { kantor: { buka: false, jam: { from: "08:00", to: "16:00" } } }); }
    return json(404, null);
  });
  const rt = startWorkspaceFeature("features/kerja/content.ts", "kerja", env);
  rt.mount();
  const wait = rt.el("ks-kerja-opt-wait");
  wait.checked = false;
  wait.onchange();
  rt.el("ks-kerja-btn-start").onclick();
  assert.equal(rt.el("ks-kerja-badge").textContent, "Running");
  assert.equal(rt.el("ks-kerja-btn-start").textContent, "Stop");
  rt.unmount();
  release();
  await settle();
  assert.equal(rt.container.innerHTML, "", "tampilan yang dilepas tidak ditulis ulang");
  rt.mount();
  assert.equal(rt.el("ks-kerja-badge").textContent, "Stopped", "mesin menyelesaikan run tanpa tampilan");
  assert.equal(rt.el("ks-kerja-btn-start").textContent, "Start");
  assert.match(rt.el("ks-kerja-logs").innerHTML, /Kantor is closed\. Kerja stopped\./);
  assert.equal(JSON.parse(env.sandbox.localStorage.getItem("ks_auto_kerja_settings_v1")).autoWaitSchedule, false, "kunci setelan sama");
  assert.match(rt.container.innerHTML, /id="ks-kerja-opt-wait">/, "markup dipasang ulang dari setelan mesin (tidak dicentang)");
  rt.stop();
});

test("R6.2B kerja workspace: rute pengecualian = tidak tersedia, tanpa aksi server saat dipasang; kembali = tersedia", async () => {
  const env = kerjaEnv("/mancing", async () => json(404, null));
  const rt = startWorkspaceFeature("features/kerja/content.ts", "kerja", env);
  assert.equal(rt.entry().available, false);
  rt.mount();
  await settle();
  assert.equal(posts(env), 0, "tidak ada aksi server di rute pengecualian (KRJ-X04)");
  assert.equal(rt.el("ks-kerja-unavailable").hidden, false);
  assert.equal(rt.el("ks-kerja-body").hidden, true);
  const notified = rt.notifications();
  env.go("/");
  assert.equal(rt.entry().available, true);
  assert.equal(rt.el("ks-kerja-body").hidden, false);
  assert.equal(rt.notifications(), notified + 1, "host diberi tahu sekali saat ketersediaan berubah");
  env.go("/diving");
  assert.equal(rt.entry().available, false);
  rt.stop();
});

test("R6.2B registri: Ojol & Kerja di dalam workspace tanpa switch visibilitas; kunci posisi lama tetap untuk rollback", async () => {
  const { HUD_PANELS } = await import("../src/shared/hud-registry.ts");
  for (const id of ["ojol", "kerja"]) {
    const p = HUD_PANELS.find((x) => x.id === id);
    assert.equal(p.inWorkspace, true, id);
    assert.equal(p.visibilityKey, undefined, id);
    assert.equal(p.runFeature, id, "status eksekusi tetap dilaporkan (badge dock)");
  }
  assert.deepEqual(HUD_PANELS.find((x) => x.id === "ojol").posKeys, ["ks_hud_pos_ojol"]);
  assert.deepEqual(HUD_PANELS.find((x) => x.id === "kerja").posKeys, ["ks_auto_kerja_hud_pos"]);
});

test("Ojol tab Otomatis: Start/Stop worker web, Connect saat belum tertaut, satu pengemudi per akun", async () => {
  const env = sandboxFor("/", { fetch: async () => json(200, { bars: { bensin: 42, kendaraan: 80, kuota: 12 } }) });
  const sent = [];
  const last = () => JSON.parse(JSON.stringify(sent.at(-1)));
  let server = { ojol: false, keep: true, session: false };
  let linked = true;
  env.sandbox.chrome.runtime.sendMessage = (message, cb) => {
    sent.push(message);
    if (message.type !== "ks_kebutuhan_remote") { cb?.({ state: { mode: "pairing" } }); return; }
    // Server: Start extension dengan keep-running OFF = sesi game; Stop melepas sesi; keep ON melepas sesi.
    if (message.action === "ojol") server = { ...server, ojol: message.enabled, session: message.enabled && !server.keep };
    if (message.action === "keep") server = { ...server, keep: message.enabled, session: message.enabled ? false : server.session };
    cb?.(linked
      ? { ok: true, issue: null, state: { account: { name: "T" }, worker: server.ojol ? "running" : "stopped", flags: { ojol: server.ojol },
        keep_running: { ojol: server.keep }, session: { ojol: server.session }, bars: { bensin: 70, kendaraan: 50, kuota: 30 } } }
      : { ok: false, issue: "unlinked" });
  };
  const rt = startWorkspaceFeature("features/ojol/content.ts", "ojol", env);
  rt.mount();
  await settle();
  assert.deepEqual(intervals(env), [550], "polling server ikut loop mesin, tanpa interval kedua");
  assert.equal(rt.el("ks-ojol-panel-kendarai").hidden, false, "tab bawaan: Kendarai");
  assert.equal(rt.el("ks-ojol-panel-otomatis").hidden, true);

  rt.el("ks-ojol-tab-otomatis").onclick();
  await settle();
  assert.equal(rt.el("ks-ojol-panel-otomatis").hidden, false);
  assert.equal(rt.el("ks-ojol-panel-kendarai").hidden, true);
  assert.equal(rt.el("ks-ojol-web-btn").textContent, "Start");
  assert.equal(rt.el("ks-ojol-web-val-bensin").textContent, "70%", "meter dari server");

  rt.el("ks-ojol-web-btn").onclick();
  await settle();
  assert.deepEqual(last(), { type: "ks_kebutuhan_remote", action: "ojol", enabled: true });
  assert.equal(rt.el("ks-ojol-web-btn").textContent, "Stop");
  assert.equal(rt.el("ks-ojol-btn-start").disabled, true, "Kendarai terkunci selama Otomatis berjalan");

  rt.el("ks-ojol-web-keep").checked = false;
  rt.el("ks-ojol-web-keep").onchange();
  await settle();
  assert.deepEqual(last(), { type: "ks_kebutuhan_remote", action: "keep", target: "ojol", enabled: false });
  assert.equal(rt.el("ks-ojol-web-keep").checked, false);

  rt.el("ks-ojol-web-btn").onclick();
  await settle();
  assert.deepEqual(last(), { type: "ks_kebutuhan_remote", action: "ojol", enabled: false }, "Stop di sini = stop di web");
  assert.equal(rt.el("ks-ojol-btn-start").disabled, false);

  rt.el("ks-ojol-web-btn").onclick(); // keep-running OFF -> sesi game
  await settle();
  assert.equal(toneText(rt.el("ks-ojol-web-status")), "Running while the game is open. Closing the game stops it.");
  rt.el("ks-ojol-web-btn").onclick();
  await settle();

  linked = false;
  env.setStored("ks_web_state", { mode: "unset" }); // Disconnect di tab lain -> baca ulang
  await settle();
  assert.equal(rt.el("ks-ojol-web-btn").textContent, "Connect", "belum tertaut: Connect dulu");
  rt.el("ks-ojol-web-btn").onclick();
  assert.deepEqual(last(), { type: "ks_web_account", action: "pairStart" });
  rt.stop();
});
