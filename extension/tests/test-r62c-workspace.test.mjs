// R6.2C: presentasi kontrol Berburu, Airsoft & Futsal di Unified Workspace (Diving: test-diving-hud-ui). Content
// script fitur dijalankan sungguhan di vm (DOM tiruan, Navigation API tiruan, chrome.storage, timer manual) dengan
// host workspace dan lifecycle per-mount asli, seperti shell. Rollback (`presentation: "legacy"`) tetap diuji di tes
// panel lama masing-masing.
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";

const settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };
const json = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => "" });

/** Elemen tiruan memakai append & canvas tanpa konteks (presentasi Futsal membangun DOM lewat createElement). */
function richerElements(env) {
  const make = env.dom.document.createElement;
  env.dom.document.createElement = (tag) => {
    const el = make(tag);
    el.append = function append(...nodes) { for (const n of nodes) this.appendChild(n); };
    el.getContext = () => null;
    return el;
  };
}

/** Jalankan fitur dengan presentasi workspace; `mount()` meniru shell (lifecycle anak per tampilan). */
function startWorkspaceFeature(rel, activityId, env) {
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule(rel, env.sandbox).start({ presentation: "workspace", host });
  const container = env.dom.document.createElement("div");
  let viewLife = null;
  const unmount = () => { viewLife?.dispose(); viewLife = null; };
  const mount = () => {
    unmount();
    viewLife = createLifecycle();
    host.get(activityId).activity.mount(container, viewLife);
  };
  return {
    host, container, mount, unmount,
    el: (id) => env.dom.byId.get(id),
    entry: () => host.get(activityId),
    viewSize: () => viewLife?.size ?? 0,
    stop: () => { unmount(); stop(); }
  };
}

/** Hitung penulisan innerHTML pada elemen tiruan. */
function countHtmlWrites(el) {
  let writes = 0;
  const proto = Object.getOwnPropertyDescriptor(el, "innerHTML");
  Object.defineProperty(el, "innerHTML", {
    configurable: true,
    get: proto.get,
    set(v) { writes++; proto.set.call(this, v); }
  });
  return () => writes;
}

// --- Berburu -----------------------------------------------------------------------------------

const animal = (over = {}) => ({ i: 7, jenis: "ayam-hutan", nama: "Ayam Hutan", keadaan: "diam", hidup: true, dist: 30, x: 4, z: 9, relAngle: 0.2, ...over });
const berburuSnap = (animals = [animal()]) => ({ ready: true, state: { peluru: 5 }, me: { x: 0, z: 0 }, animals });
/** Sandbox Berburu: radar kanvas fungsional tidak digambar di DOM tiruan. */
const berburuEnv = (path) => {
  const env = sandboxFor(path);
  env.sandbox.HTMLCanvasElement = class {};
  return env;
};

test("R6.2C berburu workspace: terdaftar di semua rute; mesin boot malas di /berburu; satu presentasi kontrol", async () => {
  const env = berburuEnv("/");
  const rt = startWorkspaceFeature("features/berburu/content.ts", "berburu", env);
  assert.equal(rt.entry().activity.followsContext, true, "aktivitas area: Follow game boleh membuka tampilannya");
  assert.equal(rt.entry().available, false, "di luar /berburu");
  assert.equal(env.win.listeners.get("ks_berburu_state")?.size ?? 0, 0, "mesin belum boot (CTX-X01)");
  rt.mount();
  assert.match(rt.container.innerHTML, /id="ks-ws-notice-berburu"/, "sebelum boot: pemberitahuan");

  env.go("/berburu");
  assert.equal(env.win.listeners.get("ks_berburu_state").size, 1, "boot sekali saat masuk /berburu");
  assert.equal(rt.entry().available, true);
  assert.match(rt.container.innerHTML, /id="ks-berburu-view"/, "tampilan yang terbuka dipasang ulang dengan kontrol");
  assert.doesNotMatch(rt.container.innerHTML, /ks-berburu-min|ks-berburu-hdr/, "tanpa header/lipat sendiri");
  assert.doesNotMatch(rt.container.innerHTML, /ks-hud__scroll/, "tanpa gulir bersarang di workspace (L-01)");
  assert.equal(env.dom.byId.get("ks-berburu-hud"), undefined, "panel Berburu lama tidak dibuat");
  rt.stop();
  assert.equal(rt.entry(), undefined);
  assert.equal(env.win.listeners.get("ks_berburu_state").size, 0, "stop() melepas mesin");
});

test("R6.2C berburu workspace: kontrol & state bertahan saat pasang ulang; Auto-hunt di luar rute tetap terjangkau", () => {
  const env = berburuEnv("/berburu");
  const cmds = [];
  env.win.addEventListener("ks_berburu_cmd", (e) => cmds.push(e.detail));
  const rt = startWorkspaceFeature("features/berburu/content.ts", "berburu", env);
  rt.mount();
  rt.el("ks-bb-autohunt").click();
  assert.equal(rt.el("ks-bb-autohunt").ariaPressed, "true");
  rt.el("ks-bb-autoaim").click();
  rt.unmount();
  assert.equal(rt.container.innerHTML, "", "tampilan dilepas");
  rt.mount();
  assert.match(rt.container.innerHTML, /id="ks-bb-autohunt" class="ks-hud__primary" aria-pressed="true"/, "Auto-hunt tetap menyala setelah pasang ulang");
  assert.match(rt.container.innerHTML, /id="ks-bb-autoaim" class="kp-row kp-row--switch" aria-pressed="true"/);

  // Keluar rute dengan Auto-hunt menyala: ketersediaan = rute (Follow game), kontrol tetap tampil agar Stop terjangkau.
  env.go("/");
  assert.equal(rt.entry().available, false);
  assert.equal(rt.el("ks-berburu-unavailable").hidden, true);
  assert.equal(rt.el("ks-berburu-body").style.display, "flex");
  rt.el("ks-bb-autohunt").click();
  assert.equal(rt.el("ks-berburu-unavailable").hidden, false, "setelah Stop di luar rute: pemberitahuan");
  assert.equal(rt.el("ks-berburu-body").style.display, "none");
  assert.ok(cmds.some((c) => c.action === "stopWalk"), "Stop tetap menghentikan jalan otomatis");
  rt.stop();
});

test("R6.2C berburu workspace: daftar satwa ditulis hanya bila berubah; klik terdelegasi; pasang ulang tanpa menumpuk", () => {
  const env = berburuEnv("/berburu");
  const cmds = [];
  env.win.addEventListener("ks_berburu_cmd", (e) => cmds.push(e.detail));
  const rt = startWorkspaceFeature("features/berburu/content.ts", "berburu", env);
  rt.mount();
  const list = rt.el("ks-berburu-list");
  const writes = countHtmlWrites(list);
  const emit = (detail) => env.win.dispatchEvent({ type: "ks_berburu_state", detail });
  emit(berburuSnap());
  emit(berburuSnap());
  emit(berburuSnap());
  assert.equal(writes(), 1, "snapshot berulang dengan isi sama tidak membuat ulang tombol daftar");
  emit(berburuSnap([animal({ dist: 12 })]));
  assert.equal(writes(), 2, "isi berubah = ditulis ulang");
  assert.equal(list._listeners.get("click")?.size, 1, "satu listener terdelegasi, bukan per tombol per snapshot");

  // Klik tombol bidik di dalam daftar (delegasi lewat closest).
  const aimBtn = { isConnected: true, dataset: { id: "7" }, classList: { contains: (c) => c === "ks-bb-aim-one" } };
  for (const fn of list._listeners.get("click")) fn({ target: { closest: () => aimBtn } });
  assert.deepEqual({ ...cmds.at(-1) }, { action: "aim", satwaId: 7, zona: "kepala", scope: true, breath: true });

  const winListeners = env.win.count();
  const viewSize = (() => { rt.mount(); return rt.viewSize(); })();
  for (let i = 0; i < 25; i++) rt.mount();
  assert.equal(env.win.count(), winListeners, "pasang ulang tidak menambah listener window");
  assert.equal(rt.viewSize(), viewSize, "sumber daya per tampilan konstan");
  assert.equal(rt.el("ks-berburu-list")._listeners.get("click")?.size, 1);
  rt.stop();
});

// --- Airsoft -----------------------------------------------------------------------------------

test("R6.2C airsoft workspace: tanpa panel & kunci visibilitas lama; ketersediaan = /airsoft; kontrol hanya di /airsoft", async () => {
  const env = sandboxFor("/", { stored: { ks_airsoft_hud_visible: true }, fetch: async () => json(200, { aktif: true }) });
  const rt = startWorkspaceFeature("features/airsoft/content.ts", "airsoft", env);
  assert.equal(rt.el("ks-airsoft-hud"), undefined, "panel Airsoft lama tidak dibuat");
  env.setStored("ks_airsoft_hud_visible", false);
  env.setStored("ks_airsoft_hud_visible", true);
  assert.equal(rt.el("ks-airsoft-hud"), undefined, "switch visibilitas lama tidak memunculkan panel kedua");
  assert.equal(rt.entry().activity.followsContext, true);
  assert.equal(rt.entry().available, false);
  assert.equal(env.fetches.length, 0, "tanpa request loket saat boot (panel tidak terlihat)");

  env.win.location.origin = "https://www.kampungsebelah.com";
  rt.mount();
  assert.equal(rt.el("ks-airsoft-unavailable").hidden, false, "di luar /airsoft tanpa Auto-aim: pemberitahuan");
  assert.match(rt.container.innerHTML, /<a id="ks-ws-notice-link-airsoft" class="kp-btn kp-btn--sm" href="https:\/\/www\.kampungsebelah\.com\/airsoft">/, "R7B: tautan Go to Airsoft page");
  assert.equal(rt.el("ks-as-body").hidden, true);
  assert.equal(env.fetches.length, 0, "pemberitahuan tidak memicu request");

  env.go("/airsoft");
  assert.equal(rt.entry().available, true);
  assert.equal(rt.el("ks-airsoft-unavailable").hidden, true);
  assert.equal(rt.el("ks-as-body").hidden, false);

  // Auto-aim menyala lalu keluar rute: Auto-aim tidak bertindak di luar /airsoft, jadi pemberitahuan (bukan kontrol).
  const aim = rt.el("ks-as-autoaim");
  aim.checked = true;
  aim.onchange();
  assert.equal(rt.el("ks-as-body").hidden, false, "di arena: kontrol tetap tampil setelah toggle");
  env.go("/");
  assert.equal(rt.el("ks-as-body").hidden, true, "Auto-aim menyala: kontrol tetap tersembunyi di luar rute");
  assert.equal(rt.el("ks-airsoft-unavailable").hidden, false);
  assert.match(rt.container.innerHTML, /id="ks-ws-notice-link-airsoft"/, "tautan Go to Airsoft tetap ada setelah navigasi SPA dari /airsoft");
  env.go("/airsoft");
  aim.checked = false;
  aim.onchange();
  assert.equal(JSON.parse(env.sandbox.localStorage.getItem("ks_airsoft_helper_v1")).autoAim, false, "kunci setelan yang sama");
  rt.stop();
});

test("R6.2C airsoft workspace: buka tampilan menyegarkan loket paling cepat sekali per 15 dtk; gagal boleh langsung lagi (C-01)", async () => {
  let status = 200;
  const env = sandboxFor("/airsoft", { fetch: async () => json(status, { aktif: true }) });
  const rt = startWorkspaceFeature("features/airsoft/content.ts", "airsoft", env);
  const loket = () => env.fetches.filter((f) => f.url === "/api/airsoft").length;
  rt.mount();
  await settle();
  assert.equal(loket(), 1, "buka tampilan = satu penyegaran (sama dengan panel lama yang ditampilkan)");
  for (let i = 0; i < 5; i++) { rt.mount(); await settle(); }
  assert.equal(loket(), 1, "pasang ulang dalam 15 dtk tidak menambah request");

  rt.stop();
  status = 500;
  const env2 = sandboxFor("/airsoft", { fetch: async () => json(status, null) });
  const rt2 = startWorkspaceFeature("features/airsoft/content.ts", "airsoft", env2);
  const loket2 = () => env2.fetches.filter((f) => f.url === "/api/airsoft").length;
  rt2.mount();
  await settle();
  rt2.mount();
  await settle();
  assert.equal(loket2(), 2, "penyegaran gagal mengosongkan jeda, jadi membuka lagi mencoba lagi");
  rt2.stop();
});

// --- Futsal ------------------------------------------------------------------------------------

const futsalState = (over = {}) => ({
  active: true,
  myId: 1,
  arahLayar: { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 },
  skor: [2, 1],
  sisa: 120,
  fase: "main",
  bola: { x: 0, z: 0, vx: 0, vz: 0, pemilik: -1, lindungT: 0 },
  pemain: [
    { id: 1, tim: 0, kiper: false, x: -2, z: 0, vx: 0, vz: 0, stamina: 0.9, huyungT: 0, jedaRebut: 0 },
    { id: 6, tim: 1, kiper: true, x: 19, z: 0, vx: 0, vz: 0, stamina: 1 }
  ],
  ...over
});

test("R6.2C futsal workspace: tanpa panel lama; ketersediaan = laga aktif (bukan per frame); kontrol langsung tampil saat dipasang ulang", () => {
  const env = sandboxFor("/futsal");
  richerElements(env);
  const rt = startWorkspaceFeature("features/futsal/content.ts", "futsal", env);
  let notifications = 0;
  rt.host.subscribe(() => { notifications++; });
  assert.equal(rt.entry().activity.followsContext, true);
  assert.equal(rt.entry().available, false, "di luar laga");
  rt.mount();
  assert.equal(rt.el("ks-futsal-unavailable").hidden, false, "di luar laga: pemberitahuan");
  assert.equal(rt.el("ks-futsal-body").hidden, true);

  const emit = (detail) => env.win.dispatchEvent({ type: "ks_futsal_state", detail });
  emit(futsalState());
  for (let i = 0; i < 20; i++) emit(futsalState({ sisa: 120 - i, fase: i % 2 ? "main" : "siap" }));
  assert.equal(rt.entry().available, true);
  assert.equal(notifications, 1, "frame & fase laga tidak memicu notifikasi ketersediaan (tidak ada pindah tampilan)");
  assert.equal(env.dom.byId.get("ks-futsal-hud"), undefined, "panel Futsal lama tidak dibuat");
  assert.equal(rt.el("ks-futsal-unavailable").hidden, true);
  assert.equal(rt.el("ks-futsal-body").hidden, false);

  // Lepas lalu pasang lagi selama laga: presentasi memutar ulang state terakhir dari mesin.
  rt.unmount();
  rt.mount();
  assert.equal(rt.el("ks-futsal-body").hidden, false, "pasang ulang selama laga: kontrol langsung tampil");

  emit({ active: false });
  assert.equal(rt.entry().available, false, "laga selesai");
  assert.equal(rt.el("ks-futsal-unavailable").hidden, false);
  rt.stop();
  assert.equal(rt.entry(), undefined);
  assert.equal(env.win.listeners.get("ks_futsal_state").size, 0, "stop() melepas listener");
});
