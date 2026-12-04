// R7A.2 (Architecture B): popup minimal (remote lintas tab), permintaan "Open workspace", status harian di workspace
// Overview (data basi dipertahankan, sesi berakhir dinyatakan), dan setelan laga Futsal di tampilan Futsal.
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";

const remote = await import("../src/entrypoints/popup/remote.ts");
const openReq = await import("../src/shared/workspace/open-request.ts");
const status = await import("../src/features/today/status.ts");
const registry = await import("../src/shared/hud-registry.ts");

const settle = async () => { for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r)); };
const json = (st, data) => ({ ok: st < 400, status: st, json: async () => data, text: async () => "" });

// --- Popup minimal --------------------------------------------------------------------------------

test("R7A.2 remote: tempat tab dari URL, bukan judul halaman", () => {
  assert.equal(remote.tabPlaceLabel("https://www.kampungsebelah.com/"), "Kampung map");
  assert.equal(remote.tabPlaceLabel("https://www.kampungsebelah.com/?narik=1"), "Kampung map");
  assert.equal(remote.tabPlaceLabel("https://www.kampungsebelah.com/kampung"), "Kampung map");
  assert.equal(remote.tabPlaceLabel("https://kampungsebelah.com/mancing"), "Mancing");
  assert.equal(remote.tabPlaceLabel("https://www.kampungsebelah.com/diving/"), "Diving");
  assert.equal(remote.tabPlaceLabel("https://www.kampungsebelah.com/profil"), "Game page");
  assert.equal(remote.tabPlaceLabel("bukan url"), "Game page");
});

const tab = (id, url, states, extra = {}) => ({ id, windowId: 1, url: `https://www.kampungsebelah.com${url}`, states, loading: false, ...extra });

test("R7A.2 remote: status dikelompokkan per tab; tab ini dulu; tombol utama memakai tab yang ada", () => {
  const view = remote.describeRemote({
    tabs: [tab(1, "/", { ojol: "ready" }), tab(2, "/mancing", { mancing: "running", kerja: "waiting" }), tab(3, "/diving", {})],
    currentTabId: 3,
    auth: "ok"
  });
  assert.deepEqual(view.groups.map((g) => g.tabId), [3, 2, 1], "tab ini, lalu tab dengan aktivitas, lalu sisanya");
  assert.equal(view.groups[0].current, true);
  assert.deepEqual(view.groups[1].activities.map((a) => [a.label, a.state]), [["Mancing", "running"], ["Kerja", "waiting"]]);
  assert.deepEqual(view.groups[2].activities, [], "Ready tidak ditampilkan");
  assert.deepEqual(view.primary, { kind: "open", tabId: 3 }, "tab game aktif menjawab: buka workspace di sana");
  assert.equal(view.primaryLabel, "Open workspace");
  assert.equal(view.connection.text, "Connected to 3 game tabs.");
});

test("R7A.2 remote: kosong, tidak menjawab, dan sesi berakhir dibedakan", () => {
  const none = remote.describeRemote({ tabs: [], currentTabId: null, auth: "unknown" });
  assert.equal(none.connection.text, "No KampungSebelah tab is open.");
  assert.deepEqual(none.primary, { kind: "create" });
  assert.equal(none.primaryLabel, "Open KampungSebelah");

  const stale = remote.describeRemote({ tabs: [tab(5, "/mancing", null)], currentTabId: 9, auth: "unknown" });
  assert.equal(stale.groups[0].status, "stale");
  assert.equal(stale.connection.tone, "warn");
  assert.deepEqual(stale.primary, { kind: "reload", tabId: 5 }, "tab basi dimuat ulang, bukan tab duplikat");

  const loading = remote.describeRemote({ tabs: [tab(5, "/", null, { loading: true })], currentTabId: null, auth: "unknown" });
  assert.equal(loading.groups[0].status, "loading");
  assert.equal(loading.connection.text, "Checking game tabs…");

  const out = remote.describeRemote({ tabs: [tab(1, "/", {})], currentTabId: 1, auth: "signedOut" });
  assert.match(out.connection.text, /signed out/);
  assert.equal(out.connection.tone, "warn");
});

function navApi(reply) {
  const calls = [];
  return {
    calls,
    api: {
      focusTab: async (id, win) => { calls.push(["focus", id, win]); },
      sendMessage: async (id, msg) => { calls.push(["send", id, msg.type]); if (reply instanceof Error) throw reply; return reply; },
      reload: async (id) => { calls.push(["reload", id]); },
      create: async (url) => { calls.push(["create", url]); },
      storeOpenRequest: async (v) => { calls.push(["store", v.at]); },
      close: () => { calls.push(["close"]); },
      now: () => 1000
    }
  };
}

test("R7A.2 remote: Open workspace memfokuskan tab yang ada dan meminta workspace dibentangkan", async () => {
  const view = remote.describeRemote({ tabs: [tab(2, "/mancing", {})], currentTabId: 1, auth: "ok" });
  const { api, calls } = navApi({ opened: true });
  await remote.runPrimary(view, api);
  assert.deepEqual(calls, [["focus", 2, 1], ["send", 2, "KS_OPEN_WORKSPACE"], ["close"]]);
});

test("R7A.2 remote: content script hilang → permintaan tersimpan + muat ulang; tanpa tab → satu tab baru", async () => {
  const view = remote.describeRemote({ tabs: [tab(2, "/", {})], currentTabId: 2, auth: "ok" });
  const lost = navApi(new Error("Receiving end does not exist"));
  await remote.runPrimary(view, lost.api);
  assert.deepEqual(lost.calls, [["focus", 2, 1], ["send", 2, "KS_OPEN_WORKSPACE"], ["store", 1000], ["reload", 2], ["close"]]);

  const none = navApi({ opened: true });
  await remote.runPrimary(remote.describeRemote({ tabs: [], currentTabId: null, auth: "unknown" }), none.api);
  assert.deepEqual(none.calls, [["store", 1000], ["create", "https://www.kampungsebelah.com/"], ["close"]]);
});

test("R7A.2 remote: collectRemote mencantumkan tab yang tidak menjawab (bisa dimuat ulang)", async () => {
  const r = await remote.collectRemote({
    query: async (info) => (info.active ? [{ id: 2 }] : [{ id: 1, windowId: 4, url: "https://www.kampungsebelah.com/", status: "complete" }, { id: 2, windowId: 4, url: "https://www.kampungsebelah.com/mancing", status: "complete" }]),
    sendMessage: async (id) => { if (id === 1) throw new Error("no receiver"); return { mancing: "running", bogus: "x" }; }
  });
  assert.equal(r.currentTabId, 2);
  assert.equal(r.tabs.find((t) => t.id === 1).states, null);
  assert.deepEqual(r.tabs.find((t) => t.id === 2).states, { mancing: "running" }, "jawaban divalidasi");
});

// --- Permintaan buka workspace --------------------------------------------------------------------

test("R7A.2 open request: pesan & nilai tersimpan divalidasi; pengirim lain diabaikan", () => {
  assert.deepEqual(openReq.parseOpenWorkspaceRequest({ type: "KS_OPEN_WORKSPACE" }), { activity: null });
  assert.deepEqual(openReq.parseOpenWorkspaceRequest({ type: "KS_OPEN_WORKSPACE", activity: "tpu" }), { activity: "tpu" });
  assert.deepEqual(openReq.parseOpenWorkspaceRequest({ type: "KS_OPEN_WORKSPACE", activity: "<img>" }), { activity: null });
  assert.equal(openReq.parseOpenWorkspaceRequest({ type: "OTHER" }), null);
  assert.equal(openReq.parseOpenWorkspaceRequest(null), null);

  assert.deepEqual(openReq.parseStoredOpenRequest({ at: 1000 }, 1500), { activity: null });
  assert.equal(openReq.parseStoredOpenRequest({ at: 1000 }, 1000 + openReq.OPEN_REQUEST_MAX_AGE_MS + 1), null, "basi");
  assert.equal(openReq.parseStoredOpenRequest({ at: 5000 }, 1000), null, "dari masa depan");
  assert.equal(openReq.parseStoredOpenRequest(null, 1000), null, "sudah diambil (null)");

  let listener = null;
  const opened = [];
  const runtime = { id: "me", onMessage: { addListener: (fn) => { listener = fn; }, removeListener: () => { listener = null; } } };
  const stop = openReq.startOpenRequestResponder((req) => { opened.push(req); return true; }, runtime);
  const replies = [];
  listener({ type: "KS_OPEN_WORKSPACE" }, { id: "evil" }, (r) => replies.push(r));
  listener({ type: "KS_GET_RUN_STATES" }, { id: "me" }, (r) => replies.push(r));
  listener({ type: "KS_OPEN_WORKSPACE" }, { id: "me" }, (r) => replies.push(r));
  assert.deepEqual(opened, [{ activity: null }]);
  assert.deepEqual(replies, [{ opened: true }]);
  stop();
  assert.equal(listener, null);
});

// --- Today di workspace Overview ------------------------------------------------------------------

const ok = (data) => ({ ok: true, status: 200, authError: false, data });
const auth = { ok: false, status: 401, authError: true, data: null };

test("R7A.2 today: penyegaran gagal mempertahankan data terakhir (basi), sesi berakhir dinyatakan", () => {
  const prev = { mancingRes: ok({ jual: { hariIni: 1, maks: 30 }, tas: { ikan: 2, maks: 20 } }), fetchedAt: 100 };
  const signedOut = status.mergeDailyStatus(prev, { mancingRes: auth, ojolRes: auth, fetchedAt: 200 });
  assert.equal(signedOut.payload.mancingRes.ok, true, "data Mancing terakhir tetap");
  assert.equal(signedOut.stale, true);
  assert.equal(signedOut.signedOut, true);
  assert.equal(signedOut.shownFrom, 100);
  const fresh = status.mergeDailyStatus(prev, { mancingRes: ok({ jual: { hariIni: 2, maks: 30 } }), fetchedAt: 300 });
  assert.equal(fresh.stale, false);
  assert.equal(fresh.signedOut, false);
  assert.equal(fresh.shownFrom, 300);

  const load = (o) => status.describeTodayLoad({ loading: false, failed: false, signedOut: false, stale: false, hasData: false, shownFrom: null, ...o });
  assert.equal(load({ loading: true }).text, "Loading today's status…");
  assert.equal(load({ failed: true }).tone, "fail");
  assert.equal(load({ signedOut: true }).text, "You're signed out of KampungSebelah. Sign in, then press Refresh.");
  assert.match(load({ signedOut: true, hasData: true, shownFrom: 0 }).text, /Showing data from/);
  assert.match(load({ stale: true, hasData: true, shownFrom: 0 }).text, /^Couldn't refresh everything/);
  assert.equal(load({ hasData: true }).text, "", "data segar: tanpa pemberitahuan");
});

function startToday(env, now) {
  env.win.location.origin = "https://www.kampungsebelah.com";
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule("features/today/content.ts", env.sandbox).start({ host, now: () => now.t });
  const container = env.dom.document.createElement("div");
  let life = null;
  return {
    host, container,
    mount() { life?.dispose(); life = createLifecycle(); host.sections()[0].mount(container, life); },
    unmount() { life?.dispose(); life = null; },
    el: (id) => env.dom.byId.get(id),
    stop() { life?.dispose(); stop(); }
  };
}

test("R7A.2 today: bagian Overview milik fitur; GET same-origin saat dibuka, cooldown, Refresh manual, data basi dipertahankan", async () => {
  let signedIn = true;
  const env = sandboxFor("/", {
    fetch: async (url) => (signedIn ? (String(url).endsWith("/api/pancing") ? json(200, { jual: { hariIni: 3, maks: 30 }, tas: { ikan: 1, maks: 20 } }) : json(500, null)) : json(401, { error: "UNAUTHENTICATED" }))
  });
  const now = { t: 1_700_000_000_000 };
  const rt = startToday(env, now);
  assert.deepEqual(JSON.parse(JSON.stringify(rt.host.sections().map((s) => s.id))), ["today"]);
  assert.equal(env.fetches.length, 0, "tanpa GET sebelum Overview dibuka");

  rt.mount();
  await settle();
  assert.equal(env.fetches.length, 7, "satu GET per sumber status");
  assert.ok(env.fetches.every((f) => f.url.startsWith("https://www.kampungsebelah.com/api/") && f.method === "GET"), "same-origin, baca-saja");
  assert.match(rt.el("ks-today-list").innerHTML, /Sales left: 27\/30/);
  assert.equal(rt.el("ks-today-notice").hidden, true, "data segar: tanpa pemberitahuan");
  assert.ok(env.sandbox.chrome.storage.local, "cache");

  rt.unmount();
  now.t += 5_000;
  rt.mount();
  await settle();
  assert.equal(env.fetches.length, 7, "dibuka lagi < 60 dtk: memakai data yang ada");

  signedIn = false;
  for (const fn of rt.el("ks-today-refresh")._listeners.get("click")) fn({});
  await settle();
  assert.equal(env.fetches.length, 14, "Refresh manual tidak terkena cooldown");
  assert.match(rt.el("ks-today-list").innerHTML, /Sales left: 27\/30/, "data terakhir tetap tampil");
  assert.match(rt.el("ks-today-notice").textContent, /signed out of KampungSebelah\. Showing data from/);
  assert.doesNotMatch(rt.el("ks-today-notice").textContent, /UNAUTHENTICATED|401/);
  const intervals = [...env.timers.values()].filter((t) => t.kind === "interval").map((t) => t.ms);
  assert.deepEqual(intervals, [30000], "hanya label waktu selama Overview terbuka");
  rt.unmount();
  assert.equal([...env.timers.values()].filter((t) => t.kind === "interval").length, 0, "timer berhenti saat Overview ditutup");
  rt.stop();
  assert.equal(rt.host.sections().length, 0);
});

test("R7A.2 today: cache tersimpan tampil seketika (kunci lama ks_popup_daily_status tetap kompatibel)", async () => {
  const cached = { mancingRes: ok({ jual: { hariIni: 10, maks: 30 }, tas: { ikan: 0, maks: 20 } }), fetchedAt: Date.now() };
  const env = sandboxFor("/", { stored: { ks_popup_daily_status: cached }, fetch: async () => json(500, null) });
  const now = { t: Date.now() + 1000 };
  const rt = startToday(env, now);
  rt.mount();
  await settle();
  assert.match(rt.el("ks-today-list").innerHTML, /Sales left: 20\/30/);
  assert.equal(env.fetches.length, 0, "cache masih segar: tanpa GET");
  rt.stop();
});

// --- Futsal: setelan laga di tampilan Futsal ------------------------------------------------------

test("R7A.2 futsal workspace: Match settings terlihat di luar laga, label terlihat, kunci & bawaan sama", async () => {
  const env = sandboxFor("/futsal", { stored: { ks_futsal_settings: { mode: "team", autoStart: true, perTim: 3, tingkat: "sulit" } } });
  const make = env.dom.document.createElement;
  env.dom.document.createElement = (tag) => { const el = make(tag); el.append = function (...n) { for (const c of n) this.appendChild(c); }; el.getContext = () => null; return el; };
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule("features/futsal/content.ts", env.sandbox).start({ presentation: "workspace", host });
  await settle();
  // Kolom Bot Practice usang dibersihkan sekali oleh fitur (dulu oleh popup); mode & Auto-play tetap.
  const stored = () => env.sandbox.chrome.storage.local.get(["ks_futsal_settings"]).then((r) => JSON.parse(JSON.stringify(r.ks_futsal_settings)));
  assert.deepEqual(await stored(), { mode: "team", autoStart: true });

  const container = env.dom.document.createElement("div");
  const life = createLifecycle();
  host.get("futsal").activity.mount(container, life);
  const byId = (id) => env.dom.byId.get(id);
  assert.equal(byId("ks-futsal-body").hidden, true, "di luar laga: kontrol bermain tersembunyi");
  assert.match(container.innerHTML, /Match settings/);
  assert.match(container.innerHTML, /<label class="ks-hud__field"><span>Mode<\/span><select id="ks-futsal-mode-setting"/, "Mode berlabel terlihat");
  assert.match(container.innerHTML, /Auto-play \[F\]/);
  assert.equal(byId("ks-futsal-mode-setting").value, "team");
  assert.match(container.innerHTML, /id="ks-futsal-autoplay" checked>/, "Auto-play tersimpan (bawaan aktif)");

  const fire = (el, type) => { for (const fn of [...(el._listeners.get(type) || [])]) fn({}); };
  byId("ks-futsal-autoplay").checked = false;
  fire(byId("ks-futsal-autoplay"), "change");
  assert.deepEqual(await stored(), { mode: "team", autoStart: false }, "Auto-play ditulis ke kunci yang sama");
  byId("ks-futsal-mode-setting").value = "radar";
  fire(byId("ks-futsal-mode-setting"), "change");
  assert.deepEqual(await stored(), { mode: "radar", autoStart: false });

  // Perubahan dari tab lain tersinkron ke tampilan.
  env.setStored("ks_futsal_settings", { mode: "solo", autoStart: true });
  assert.equal(byId("ks-futsal-autoplay").checked, true);
  assert.equal(byId("ks-futsal-mode-setting").value, "solo");
  life.dispose();
  stop();
});

// --- Registri & kunci bersama ---------------------------------------------------------------------

test("R7A.2 registri: setiap aktivitas punya area (grup Other areas); Stay online memakai kunci presence", async () => {
  for (const p of registry.HUD_PANELS.filter((x) => x.kind !== "workspace")) assert.ok(p.area, p.id);
  const shell = await import("../src/shared/workspace/shell.ts");
  const presence = await import("../src/features/presence/content.ts");
  assert.equal(shell.STAY_ONLINE_KEY, presence.STORAGE_ENABLED);
  const entries = registry.positionEntries();
  assert.ok(entries.length >= 1);
  for (const e of entries) assert.ok(e.keys.every((k) => registry.HUD_POSITION_KEYS.includes(k)), e.id);
});

test("R7B: tautan kontekstual 'Go to <area>' hanya untuk rute halaman terdaftar, dan tidak di rute itu sendiri", async () => {
  const D = await import("../src/shared/workspace/deferred.ts");
  const o = "https://www.kampungsebelah.com";
  assert.deepEqual({ ...D.noticeLinkFor("mancing", o, "/kampung") }, { label: "Go to Mancing page", href: `${o}/mancing` });
  assert.deepEqual({ ...D.noticeLinkFor("diving", o, "/") }, { label: "Go to Diving page", href: `${o}/diving` });
  assert.equal(D.noticeLinkFor("berburu", o, "/kampung").href, `${o}/berburu`);
  assert.equal(D.noticeLinkFor("airsoft", o, "/mancing").href, `${o}/airsoft`);
  assert.equal(D.noticeLinkFor("mancing", o, "/mancing"), null, "sudah di rutenya");
  assert.equal(D.noticeLinkFor("diving", o, "/diving/x"), null);
  assert.equal(D.noticeLinkFor("futsal", o, "/kampung"), null, "laga, bukan rute");
  assert.equal(D.noticeLinkFor("tpu", o, "/kampung"), null, "area di peta, bukan rute");
  const html = D.noticeHtml("mancing", "Open Mancing in the game.", { label: "Open Mancing mini window", icon: "miniWindow" }, D.noticeLinkFor("mancing", o, "/kampung"));
  assert.match(html, /<a id="ks-ws-notice-link-mancing" class="kp-btn kp-btn--sm" href="https:\/\/www\.kampungsebelah\.com\/mancing">/);
  assert.match(html, /id="ks-ws-notice-action-mancing"/, "mini window tetap ada");
  assert.doesNotMatch(D.noticeHtml("futsal", "x", undefined, null), /<a |<button/);
});
