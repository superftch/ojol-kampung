// R2: teks UI panel persisten (Ojol, Kerja, Kebutuhan, Minigame) dalam English kanonik.
// Menguji fungsi render/format yang diekspor dan binding DOM tiruan (tanpa membaca sumber .ts).
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";

const { EXECUTION_LABEL, MESSAGE } = await import("../src/shared/ui-text.ts");
const minigameEngine = await import("../src/features/minigame/engine.ts");
const minigameHud = await import("../src/features/minigame/hud.ts");
const kebutuhanHud = await import("../src/features/kebutuhan/hud.ts");
const kebutuhanContent = await import("../src/features/kebutuhan/content.ts");
const kebutuhanActions = await import("../src/features/kebutuhan/actions.ts");
const ojolHud = await import("../src/features/ojol/hud.ts");
const ojolEngine = await import("../src/features/ojol/engine.ts");
const ojolContent = await import("../src/features/ojol/content.ts");
const kerjaEngine = await import("../src/features/kerja/engine.ts");
const kerjaHud = await import("../src/features/kerja/hud.ts");

const LOG_LINE = /^\[\d{2}:\d{2}:\d{2}\] \S/;
const INDONESIAN_UI = /\b(Mulai|Berhenti|Nonaktif|Aktif|Siap|Gagal|Sedang|Menunggu|Lanjut|Sesi ini|Lipat|Sembunyikan|Perbarui|Narik|Omzet|Rute|Isi otomatis|dtk|tidak|sudah|belum)\b/;
const LEAKED = /\/api\/|HTTP \d{3}|\b(401|403|428|429|500)\b/;

// --- DOM tiruan --------------------------------------------------------------------------------

/** Dokumen tiruan: elemen didaftarkan per id saat innerHTML dipasang; `#id` dicari lewat querySelector. */
function fakeDom() {
  const byId = new Map();
  const makeEl = (tag) => {
    const listeners = new Map();
    const el = {
      tagName: String(tag).toUpperCase(), id: "", className: "", title: "", style: {}, dataset: {}, attrs: {}, textContent: "", _html: "",
      checked: false, value: "",
      set innerHTML(v) {
        this._html = v;
        for (const m of String(v).matchAll(/id="([^"]+)"/g)) if (!byId.has(m[1])) byId.set(m[1], makeEl("div"));
      },
      get innerHTML() { return this._html; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(child) { if (child.id) byId.set(child.id, child); return child; },
      querySelector(sel) { const m = /^#(.+)$/.exec(sel); return m ? byId.get(m[1]) ?? null : null; },
      closest() { return null; },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 300 }),
      remove() { byId.delete(this.id); }
    };
    return el;
  };
  const document = {
    readyState: "complete",
    body: makeEl("body"),
    documentElement: { clientWidth: 1280, clientHeight: 720 },
    getElementById: (id) => byId.get(id) ?? null,
    createElement: makeEl,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {}
  };
  return { byId, document, text: (id) => byId.get(id)?.textContent ?? "", html: (id) => byId.get(id)?.innerHTML ?? "" };
}

/** Teks status bertone (setToneText): "tone|teks" di dataset; fallback textContent sebelum update pertama. */
const toneText = (el) => {
  const key = el?.dataset?.toneText;
  return key === undefined ? el?.textContent ?? "" : key.slice(key.indexOf("|") + 1);
};
/** Baris log terstruktur dari HTML renderer: teks polos "[HH:MM:SS] pesan" + tone. */
const logRows = (html) =>
  [...String(html).matchAll(/<div class="kp-log-row"(?: data-tone="(\w+)")?><time>([^<]*)<\/time>(?:<svg[\s\S]*?<\/svg>)?<span>([^<]*)<\/span><\/div>/g)]
    .map(([, tone, time, text]) => ({ tone, line: `[${time}] ${text.replaceAll("&#39;", "'")}`, text: text.replaceAll("&#39;", "'") }));
const findLog = (html, re) => logRows(html).find((r) => re.test(r.text));
const EMOJI = /\p{Extended_Pictographic}/u;

const settle = async () => { for (let i = 0; i < 200; i++) await new Promise((r) => setImmediate(r)); };

function baseSandbox(dom, { pathname = "/", saved = {}, fetch, fastClock = false } = {}) {
  let clock = 1_000_000;
  const timers = new Map();
  let seq = 0;
  const store = new Map(Object.entries(saved));
  const winListeners = new Map();
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: {
      innerWidth: 1280, innerHeight: 720, location: { pathname },
      addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
      removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
      dispatchEvent() { return true; }
    },
    document: dom.document,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    chrome: { storage: { local: { get(_k, cb) { cb?.({}); }, set() {} }, onChanged: { addListener() {}, removeListener() {} } } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    setInterval: (fn, ms) => { timers.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => timers.delete(h),
    // Timeout langsung dijalankan sebagai microtask (jeda selesai seketika).
    setTimeout: (fn) => { queueMicrotask(fn); return ++seq; },
    clearTimeout() {},
    fetch
  };
  if (fastClock) sandbox.Date = class extends Date { static now() { clock += 250; return clock; } };
  sandbox.globalThis = sandbox;
  return { sandbox, timers, store };
}

const json = (status, data) => ({ ok: status < 400, status, json: async () => data, text: async () => "" });

/**
 * R6.2A: jalankan fitur dengan presentasi panel lama atau workspace. Untuk workspace, host workspace tiruan
 * (modul host asli) dipakai dan tampilan aktivitas dipasang ke wadah dengan lifecycle per-mount seperti shell.
 */
function startPresentation(rel, env, dom, presentation, activityId) {
  if (presentation === "legacy") {
    return { stop: runModule(rel, env.sandbox).start({ presentation }), host: null, mount() {}, unmount() {}, container: null };
  }
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const stop = runModule(rel, env.sandbox).start({ presentation, host });
  const container = dom.document.createElement("div");
  const viewDisposers = [];
  const unmount = () => { for (const fn of viewDisposers.splice(0).reverse()) fn(); };
  const mount = () => {
    unmount();
    host.get(activityId).activity.mount(container, { add(fn) { viewDisposers.push(fn); return fn; } });
  };
  mount();
  return { stop: () => { unmount(); stop(); }, host, mount, unmount, container };
}
const PRESENTATIONS = ["legacy", "workspace"];

// --- Minigame ----------------------------------------------------------------------------------

test("minigame: format koin dari milli-koin (cap & sesi) dan alasan selesai dalam English", () => {
  // R6.3C: satuan "koin" ditampilkan sekali di samping angka; jumlah main di baris sendiri (tanpa pemotongan baris).
  assert.equal(minigameHud.formatMinigameCap({ rewardTodayMilli: 500, rewardCapMilli: 3000 }), "0.50 / 3.00");
  assert.equal(minigameHud.formatMinigameCap({ rewardTodayMilli: 0, rewardCapMilli: 0 }), "0.00 / 3.00", "cap kosong = bawaan 3 koin");
  assert.equal(minigameHud.formatMinigameCap({ rewardTodayMilli: 1234500, rewardCapMilli: 3000000 }), "1,234.50 / 3,000.00");
  assert.equal(minigameHud.formatMinigameSession(0), "+0.00");
  assert.equal(minigameHud.formatMinigameSession(960), "+0.96");
  assert.equal(minigameHud.formatMinigamePlays(1), "1 play");
  assert.equal(minigameHud.formatMinigamePlays(3), "3 plays");

  const atCap = { rewardTodayMilli: 3000, rewardCapMilli: 3000, games: [{ game: "lari", name: "Lari", projectId: "p", playsLeft: 2, playsPerDay: 3 }] };
  assert.deepEqual(minigameEngine.selectNextMinigame(atCap, {}, { stopAtDailyCap: true }), { type: "done", reason: "Daily koin cap reached (3.00/3.00 koin)." });
  const empty = { ...atCap, rewardTodayMilli: 0, games: [{ ...atCap.games[0], playsLeft: 0 }] };
  assert.equal(minigameEngine.selectNextMinigame(empty).reason, "No plays left today for the selected minigames.");
  assert.equal(minigameEngine.selectNextMinigame(null).reason, "Minigame data isn't available.");
});

function minigameRuntime({ overview, onPost, getStatus = 200 }, presentation = "legacy") {
  const dom = fakeDom();
  const posts = [];
  let gets = 0;
  const env = baseSandbox(dom, {
    fastClock: true,
    fetch: async (_url, opts) => {
      if (!opts || opts.method !== "POST") gets += 1;
      if (!opts || opts.method !== "POST") return json(getStatus, getStatus < 400 ? overview() : { error: "Forbidden" });
      const body = JSON.parse(opts.body);
      posts.push(body.action);
      const [status, data] = onPost(body);
      return json(status, data);
    }
  });
  const p = startPresentation("features/minigame/content.ts", env, dom, presentation, "minigame");
  return {
    dom, posts, stop: p.stop, host: p.host, mount: p.mount, unmount: p.unmount, container: p.container,
    gets: () => gets,
    html: () => (presentation === "legacy" ? dom.html("ks-minigame-hud") : p.container.innerHTML),
    start: () => dom.byId.get("ks-mg-btn-start").onclick()
  };
}

for (const presentation of PRESENTATIONS) test(`minigame hud (${presentation}): keadaan awal Ready, judul & label aksesibilitas English`, () => {
  const rt = minigameRuntime({ overview: () => ({ rewardTodayMilli: 0, rewardCapMilli: 3000, games: [] }), onPost: () => [200, {}] }, presentation);
  const hud = rt.html();
  assert.match(hud, /class="ks-hud__title kp-with-icon"><svg[^>]*data-icon="minigame"[\s\S]*?<\/svg>Minigame</);
  if (presentation === "legacy") {
    assert.match(hud, /aria-label="Collapse panel"/);
    assert.match(hud, /aria-label="Hide panel" title="Hide panel"><svg[^>]*data-icon="close"/);
  } else {
    // Workspace: satu presentasi, tanpa panel lama dan tanpa Hide/Collapse sendiri (workspace yang melipat).
    assert.equal(rt.dom.byId.get("ks-minigame-hud"), undefined);
    assert.doesNotMatch(hud, /Hide panel|Collapse panel/);
    assert.equal(rt.host.get("minigame").available, true);
    assert.equal(rt.host.get("minigame").activity.followsContext, false);
  }
  assert.doesNotMatch(hud, EMOJI);
  assert.match(hud, /title="Refresh quota" aria-label="Refresh quota"/);
  assert.match(hud, /title="Plays left today"/);
  assert.match(hud, /Stop at the daily koin cap/);
  assert.match(hud, /aria-label="Activity log"/);
  assert.doesNotMatch(hud, INDONESIAN_UI);
  assert.equal(rt.dom.text("ks-mg-badge"), EXECUTION_LABEL.ready);
  assert.equal(toneText(rt.dom.byId.get("ks-mg-status")), MESSAGE.readyPressStart);
  assert.equal(rt.dom.text("ks-mg-btn-start"), "Start");
  assert.equal(rt.dom.text("ks-mg-session"), "+0.00");
  assert.equal(rt.dom.text("ks-mg-plays"), "0 plays");
  rt.stop();
});

for (const presentation of PRESENTATIONS) test(`minigame runtime: main sukses → Completed; log, sesi & cap dalam koin dari milli-koin (${presentation})`, async () => {
  let playsLeft = 1;
  let today = 0;
  const rt = minigameRuntime({
    overview: () => ({ rewardTodayMilli: today, rewardCapMilli: 3000, games: [{ game: "lari", name: "Lari 400 m", projectId: "p1", playsLeft, playsPerDay: 3 }] }),
    onPost: (body) => {
      if (body.action === "start") return [200, { playId: "x", plan: { beats: [1000] } }];
      playsLeft = 0;
      today += 960;
      return [200, { score: 16, rewardMilli: 960 }];
    }
  }, presentation);
  rt.start();
  assert.equal(rt.dom.text("ks-mg-btn-start"), "Stop");
  await settle();
  assert.deepEqual(rt.posts, ["start", "finish"]);
  assert.equal(rt.dom.text("ks-mg-badge"), "Completed");
  assert.equal(toneText(rt.dom.byId.get("ks-mg-status")), "No plays left today for the selected minigames.");
  assert.equal(rt.dom.byId.get("ks-mg-status").dataset.tone, "ok");
  assert.equal(rt.dom.text("ks-mg-session"), "+0.96");
  assert.equal(rt.dom.text("ks-mg-plays"), "1 play");
  assert.equal(rt.dom.text("ks-mg-cap"), "0.96 / 3.00");
  assert.equal(rt.dom.text("ks-mg-quota-lari"), "0/3");
  assert.equal(rt.dom.text("ks-mg-btn-start"), "Start");
  const log = rt.dom.html("ks-mg-log-list");
  assert.equal(findLog(log, /^Lari 400 m: score 16, \+0\.96 koin$/)?.tone, "ok", "hasil main bertone ok");
  assert.equal(findLog(log, /^Started\. Playing the selected minigames\.$/)?.tone, "info");
  const rows = logRows(log);
  assert.ok(rows.length >= 3);
  for (const { line } of rows) {
    assert.match(line, LOG_LINE, line);
    assert.doesNotMatch(line, EMOJI, line);
  }
  assert.doesNotMatch(log, INDONESIAN_UI);
  rt.stop();
});

for (const presentation of PRESENTATIONS) test(`minigame runtime: kuota gagal dimuat → Failed dengan pesan ramah tanpa path/kode HTTP (${presentation})`, async () => {
  const rt = minigameRuntime({ getStatus: 500, overview: () => null, onPost: () => [200, {}] }, presentation);
  rt.start();
  await settle();
  assert.equal(rt.dom.text("ks-mg-badge"), "Failed");
  assert.equal(toneText(rt.dom.byId.get("ks-mg-status")), "Couldn't load Minigame quota. Try Refresh.");
  assert.equal(rt.dom.byId.get("ks-mg-status").dataset.tone, "fail");
  const log = rt.dom.html("ks-mg-log-list");
  assert.equal(findLog(log, /^Couldn't load Minigame quota\. Try Refresh\.$/)?.tone, "fail");
  assert.doesNotMatch(log, LEAKED);
  assert.doesNotMatch(toneText(rt.dom.byId.get("ks-mg-status")), LEAKED);
  rt.stop();
});

// R7A.2: sesi berakhir (401/403) bukan "gagal muat": teks sign-in, tanpa kode server, dan bukan diam.
for (const presentation of PRESENTATIONS) test(`R7A.2 minigame runtime: kuota ditolak 403 → teks signed out (${presentation})`, async () => {
  const rt = minigameRuntime({ getStatus: 403, overview: () => null, onPost: () => [200, {}] }, presentation);
  rt.start();
  await settle();
  assert.equal(toneText(rt.dom.byId.get("ks-mg-status")), "You're signed out of KampungSebelah. Sign in, then press Refresh.");
  assert.equal(rt.dom.byId.get("ks-mg-status").dataset.tone, "warn");
  assert.doesNotMatch(rt.dom.html("ks-mg-log-list"), /UNAUTHENTICATED|403/);
  assert.equal(rt.dom.byId.get("ks-mg-btn-start").dataset.prereq, "unmet", "R7B: Start tidak tampil primer saat signed out");
  rt.stop();
});

for (const presentation of PRESENTATIONS) test(`minigame runtime: server menolak (429) → Stopped; kode HTTP hanya di console (${presentation})`, async () => {
  const rt = minigameRuntime({
    overview: () => ({ rewardTodayMilli: 0, rewardCapMilli: 3000, games: [{ game: "lari", name: "Lari", projectId: "p1", playsLeft: 2, playsPerDay: 3 }] }),
    onPost: () => [429, {}]
  }, presentation);
  rt.start();
  await settle();
  assert.deepEqual(rt.posts, ["start"]);
  assert.equal(rt.dom.text("ks-mg-badge"), "Stopped");
  assert.equal(toneText(rt.dom.byId.get("ks-mg-status")), "Stopped: the server refused the request.");
  assert.equal(rt.dom.byId.get("ks-mg-status").dataset.tone, "warn");
  const log = rt.dom.html("ks-mg-log-list");
  assert.equal(findLog(log, /^Lari: Couldn't start the game\.$/)?.tone, "fail");
  assert.equal(findLog(log, /^Stopped: the server refused the request\. Check the game, then press Start again\.$/)?.tone, "warn");
  assert.doesNotMatch(log, LEAKED);
  rt.stop();
});

// --- Kebutuhan ---------------------------------------------------------------------------------

test("kebutuhan: status eksekusi Ready/Running/Waiting (tidur) dan teks status English", () => {
  assert.equal(kebutuhanContent.kebutuhanRunState(false, false), "ready");
  assert.equal(kebutuhanContent.kebutuhanRunState(false, true), "ready");
  assert.equal(kebutuhanContent.kebutuhanRunState(true, false), "running");
  assert.equal(kebutuhanContent.kebutuhanRunState(true, true), "waiting");
  const S = kebutuhanContent.KEBUTUHAN_STATUS;
  assert.equal(S.refilling("Makan", 30), "Refilling Makan (30%)…");
  assert.equal(S.refillLog("Bensin", 12, 20), "Bensin is at 12% (threshold 20%). Refilling…");
  assert.equal(S.refilled("WC"), "WC refilled");
  assert.equal(S.started, "Started. Checking needs every 15s.");
  for (const v of Object.values(S)) assert.doesNotMatch(typeof v === "function" ? v("X", 1, 2) : v, EMOJI);
  assert.equal(kebutuhanHud.KEBUTUHAN_TEXT.refillNeed("Kuota HP"), "Refill Kuota HP automatically");
});

function kebutuhanRuntime(routes, presentation = "legacy") {
  const dom = fakeDom();
  const requests = [];
  const env = baseSandbox(dom, {
    fetch: async (url) => {
      requests.push(String(url));
      const r = routes[String(url)];
      return r ? json(r[0], r[1]) : json(404, null);
    }
  });
  const p = startPresentation("features/kebutuhan/content.ts", env, dom, presentation, "kebutuhan");
  return {
    dom, stop: p.stop, host: p.host, mount: p.mount, unmount: p.unmount, container: p.container, requests,
    html: () => (presentation === "legacy" ? dom.html("ks-kebutuhan-hud") : p.container.innerHTML)
  };
}

for (const presentation of PRESENTATIONS) test(`kebutuhan hud (${presentation}): awal Ready; grup kendaraan 'Vehicle needs'; karakter tidur → Waiting`, async () => {
  const rt = kebutuhanRuntime({
    "/api/kebutuhan": [200, { asleep: true, needs: [{ id: "makan", value: 10 }] }],
    "/api/ojol": [200, { bars: { bensin: 50, kendaraan: 60, kuota: 70 } }]
  }, presentation);
  const html = rt.html();
  if (presentation === "workspace") {
    assert.equal(rt.dom.byId.get("ks-kebutuhan-hud"), undefined, "tanpa panel lama");
    assert.equal(rt.host.get("kebutuhan").available, true, "rute / memenuhi syarat");
    assert.equal(rt.host.get("kebutuhan").activity.followsContext, false);
  }
  assert.match(html, /class="ks-hud__title kp-with-icon"><svg[^>]*data-icon="kebutuhan"[\s\S]*?<\/svg>Kebutuhan</);
  assert.match(html, /\/> Bensin<\/label>/, "nama kebutuhan game tanpa emoji");
  assert.doesNotMatch(html, EMOJI);
  // R6.3C: kelompok bernama dan terlihat (heading), bukan hanya aria-label.
  assert.match(html, /aria-labelledby="ks-keb-sec-vehicle"[\s\S]*?>Vehicle needs<\/h4>/);
  assert.match(html, /aria-labelledby="ks-keb-sec-char"[\s\S]*?>Character needs<\/h4>/);
  assert.match(html, /class="kp-check" id="ks-keb-chk-makan"/, "pilihan kebutuhan = daftar checkbox");
  assert.match(html, /title="Refill Bensin automatically"/);
  assert.match(html, /title="Check and refill now" aria-label="Check and refill now"/);
  assert.match(html, /Refill below \(%\)/);
  assert.doesNotMatch(html, INDONESIAN_UI);
  assert.equal(rt.dom.text("ks-keb-badge"), "Ready");
  assert.equal(toneText(rt.dom.byId.get("ks-keb-status")), MESSAGE.readyPressStart);

  rt.dom.byId.get("ks-keb-btn-start").onclick();
  await settle();
  assert.equal(rt.dom.text("ks-keb-badge"), "Waiting");
  assert.equal(toneText(rt.dom.byId.get("ks-keb-status")), "Character is asleep. Waiting until they wake up.");
  assert.equal(rt.dom.byId.get("ks-keb-status").dataset.tone, "wait");
  assert.equal(rt.dom.text("ks-keb-btn-start"), "Stop");
  assert.equal(findLog(rt.dom.html("ks-keb-log-list"), /^Started\. Checking needs every 15s\.$/)?.tone, "info");

  rt.dom.byId.get("ks-keb-btn-start").onclick();
  assert.equal(rt.dom.text("ks-keb-badge"), "Ready");
  assert.equal(rt.dom.text("ks-keb-btn-start"), "Start");
  const kebRows = logRows(rt.dom.html("ks-keb-log-list"));
  assert.deepEqual(kebRows.map((r) => r.text), ["Stopped.", "Started. Checking needs every 15s."], "terbaru di depan");
  rt.stop();
});

test("R6.2A kebutuhan workspace: lepas/pasang tampilan tidak menyentuh mesin; penyegaran saat dipasang dibatasi", async () => {
  const rt = kebutuhanRuntime({
    "/api/kebutuhan": [200, { asleep: true, needs: [{ id: "makan", value: 10 }] }],
    "/api/ojol": [200, { bars: { bensin: 50, kendaraan: 60, kuota: 70 } }]
  }, "workspace");
  await settle();
  const bootRequests = rt.requests.length;
  rt.dom.byId.get("ks-keb-btn-start").onclick();
  await settle();
  assert.equal(rt.dom.text("ks-keb-badge"), "Waiting");
  const afterStart = rt.requests.length;
  assert.ok(afterStart > bootRequests, "Start memeriksa kebutuhan seperti panel lama");

  // Tampilan dilepas: wadah kosong, pembaruan mesin tidak lagi menulis ke wadah.
  rt.unmount();
  assert.equal(rt.container.innerHTML, "");
  for (let i = 0; i < 10; i++) { rt.mount(); rt.unmount(); }
  rt.mount();
  await settle();
  assert.equal(rt.requests.length, afterStart, "berpindah tampilan dalam 15 dtk tidak memicu GET tambahan");
  assert.equal(rt.dom.text("ks-keb-badge"), "Waiting", "eksekusi tetap berjalan lintas pasang ulang");
  assert.equal(rt.dom.text("ks-keb-btn-start"), "Stop");
  assert.equal(findLog(rt.dom.html("ks-keb-log-list"), /^Started\. Checking needs every 15s\.$/)?.tone, "info", "log dipertahankan mesin");

  rt.dom.byId.get("ks-keb-btn-start").onclick();
  assert.equal(rt.dom.text("ks-keb-badge"), "Ready");
  rt.stop();
  assert.equal(rt.host.get("kebutuhan"), undefined, "stop() melepas pendaftaran workspace");
});

test("R6.2A minigame workspace: tampilan dilepas saat berjalan; mesin selesai; pasang ulang menampilkan hasil", async () => {
  let playsLeft = 1;
  const rt = minigameRuntime({
    overview: () => ({ rewardTodayMilli: 0, rewardCapMilli: 3000, games: [{ game: "lari", name: "Lari", projectId: "p1", playsLeft, playsPerDay: 3 }] }),
    onPost: (body) => {
      if (body.action === "start") return [200, { playId: "x", plan: { beats: [1000] } }];
      playsLeft = 0;
      return [200, { score: 3, rewardMilli: 500 }];
    }
  }, "workspace");
  rt.start();
  assert.equal(rt.dom.text("ks-mg-btn-start"), "Stop");
  rt.unmount();
  assert.equal(rt.container.innerHTML, "");
  await settle();
  assert.deepEqual(rt.posts, ["start", "finish"], "melepas tampilan tidak menghentikan otomasi");
  assert.equal(rt.container.innerHTML, "", "tampilan yang dilepas tidak ditulis ulang");
  rt.mount();
  assert.equal(rt.dom.text("ks-mg-badge"), "Completed");
  assert.equal(rt.dom.text("ks-mg-session"), "+0.50");
  assert.equal(rt.dom.text("ks-mg-plays"), "1 play");
  assert.equal(rt.dom.byId.get("ks-mg-chk-lari").onchange !== undefined, true, "kontrol terikat ulang");
  rt.stop();
  assert.equal(rt.host.get("minigame"), undefined);
});

test("R6.2A.1 (C-01) kebutuhan workspace: muat awal gagal dicoba lagi; Refresh manual tidak terkena cooldown", async () => {
  let up = false;
  const routes = {};
  const rt = kebutuhanRuntime(new Proxy(routes, { get: (_t, url) => (up
    ? { "/api/kebutuhan": [200, { asleep: false, needs: [{ id: "makan", value: 90 }] }], "/api/ojol": [200, { bars: { bensin: 90, kendaraan: 90, kuota: 90 } }] }[url]
    : [500, null]) }), "workspace");
  await settle();
  const count = (url) => rt.requests.filter((u) => u === url).length;
  const failedLoads = count("/api/kebutuhan");
  assert.ok(failedLoads >= 1, "muat awal saat tampilan dipasang");
  rt.unmount(); rt.mount(); await settle();
  assert.equal(count("/api/kebutuhan"), failedLoads + 1, "muat yang gagal tidak memulai cooldown");
  up = true;
  rt.unmount(); rt.mount(); await settle();
  const loaded = count("/api/kebutuhan");
  assert.equal(loaded, failedLoads + 2, "berhasil dimuat");
  rt.unmount(); rt.mount(); await settle();
  assert.equal(count("/api/kebutuhan"), loaded, "cooldown 15 dtk setelah muat berhasil");
  rt.dom.byId.get("ks-keb-btn-now").onclick();
  await settle();
  assert.equal(count("/api/kebutuhan"), loaded + 1, "Refresh manual selalu memuat");
  rt.stop();
});

test("R6.2A.1 (C-01) minigame workspace: muat awal gagal dicoba lagi; Refresh manual tidak terkena cooldown", async () => {
  let up = false;
  const rt = minigameRuntime({
    overview: () => (up ? { rewardTodayMilli: 0, rewardCapMilli: 3000, games: [{ game: "lari", name: "Lari", projectId: "p1", playsLeft: 2, playsPerDay: 3 }] } : null),
    onPost: () => [200, {}]
  }, "workspace");
  await settle();
  const first = rt.gets();
  assert.equal(first, 1, "muat awal saat tampilan dipasang");
  rt.unmount(); rt.mount(); await settle();
  assert.equal(rt.gets(), 2, "muat yang gagal tidak memulai cooldown");
  up = true;
  rt.unmount(); rt.mount(); await settle();
  assert.equal(rt.gets(), 3);
  assert.equal(rt.dom.text("ks-mg-quota-lari"), "2/3");
  rt.dom.byId.get("ks-mg-btn-refresh").onclick(); await settle();
  rt.dom.byId.get("ks-mg-btn-refresh").onclick(); await settle();
  assert.equal(rt.gets(), 5, "Refresh manual selalu memuat");
  rt.stop();
});

function fakeDeps(routes) {
  const respond = (method, url, body) => {
    const r = routes[`${method} ${url}`];
    return Promise.resolve((typeof r === "function" ? r(body) : r) ?? { ok: false, status: 404, data: null });
  };
  return { get: (url) => respond("GET", url), post: (url, body) => respond("POST", url, body), sleep: async () => {}, requestId: () => "rid" };
}

test("kebutuhan actions: galat tanpa pesan server ramah & tanpa kode HTTP; pesan server tetap apa adanya", async () => {
  const { fulfillOjolNeed, fulfillCharacterNeed } = kebutuhanActions;
  assert.deepEqual(await fulfillOjolNeed(fakeDeps({ "GET /api/kendaraan": { ok: false, status: 500, data: null } }), "bensin"),
    { success: false, error: "Couldn't read your vehicle." });
  assert.deepEqual(await fulfillCharacterNeed(fakeDeps({ "POST /api/rumah/kamar-mandi": { ok: false, status: 500, data: null } }), "wc", 10, null),
    { success: false, error: "Couldn't use the WC." });
  assert.deepEqual(await fulfillCharacterNeed(fakeDeps({ "POST /api/rumah/kamar-mandi": { ok: false, status: 400, data: { error: "Air mati" } } }), "wc", 10, null),
    { success: false, error: "Air mati" }, "pesan server = data game");
  assert.deepEqual(await fulfillOjolNeed(fakeDeps({}), "kuota", "motor", () => 0.5), { success: false, error: "No Kuota HP shop available." });
  const http500 = fakeDeps({
    "GET /api/game/me": { ok: true, status: 200, data: { home: { desa: "desa-utara" }, balanceMilli: 10000 } },
    "GET /api/tujuan": { ok: true, status: 200, data: { usaha: [{ item: "konter-pulsa", businessId: "k1", plotId: "P1", name: "Konter 1", x: 1, y: 1 }] } },
    "GET /api/shops/k1": { ok: true, status: 200, data: { open: true, mine: false, menu: [{ item: "pulsa", priceMilli: 500 }] } },
    "POST /api/shops/k1/buy": { ok: false, status: 500, data: null }
  });
  const res = await fulfillOjolNeed(http500, "kuota", "motor", () => 0.5);
  assert.equal(res.success, false);
  assert.doesNotMatch(res.error, LEAKED);
  assert.deepEqual(await fulfillCharacterNeed(fakeDeps({ "POST /api/rumah/kamar-mandi": { ok: true, status: 200, data: {} } }), "wc", 10, null),
    { success: true, detail: "Bathroom (WC)" });
});

// --- Ojol --------------------------------------------------------------------------------------

test("ojol: omzet = jumlah fareMilli (milli-koin) → koin 1 desimal; teks order & rute English", () => {
  assert.equal(ojolHud.formatOjolEarned(0), "+0.0 koin");
  assert.equal(ojolHud.formatOjolEarned(3000), "+3.0 koin");
  assert.equal(ojolHud.formatOjolEarned(1_234_560), "+1,234.6 koin");
  const S = ojolContent.OJOL_STATUS;
  assert.equal(S.lastOrder(3500, 12, false), "3.5 koin · 12 tiles");
  assert.equal(S.lastOrder(3500, 12, true), "3.5 koin · 12 tiles · resident");
  assert.equal(S.pickedOrder(4200, 7, true), "Picked the best fare: 4.2 koin (7 tiles) · resident order");
  assert.equal(S.passengerRetry(8000), "Passenger is getting off. Retrying in 8s…");
  assert.equal(S.driving(""), "Driving to the destination…");
  assert.equal(S.driving("(9 tiles left)"), "Driving to the destination (9 tiles left)…");
  assert.equal(S.refillOption(true), "Refill between orders: Enabled");
  assert.equal(S.refillOption(false), "Refill between orders: Disabled");
  assert.equal(S.turnLeft, "Turning left at the junction");
  for (const v of Object.values(S)) assert.doesNotMatch(typeof v === "function" ? v(1000, 1, true) : v, EMOJI);
  assert.equal(ojolEngine.describeRemaining(null, "Antar: Pasar · sisa 4 petak"), "(4 tiles left)");
});

test("ojol hud: markup English; opsi autoKebutuhan = 'Refill between orders'", () => {
  const html = ojolHud.ojolHudHtml();
  assert.match(html, /class="ks-hud__title kp-with-icon"><svg[^>]*data-icon="ojol"[\s\S]*?<\/svg>Ojol</);
  assert.match(html, />Refill between orders<\/span>.*role="switch" class="kp-switch" id="ks-ojol-chk-auto-kebutuhan"/, "R6.3C: preferensi = switch");
  assert.match(html, />Open Ojol sheet</);
  assert.match(html, /Last order:/);
  assert.match(html, /stat-label">Orders</);
  assert.match(html, /stat-label">Earned</);
  assert.match(html, /aria-label="Activity log"/);
  assert.match(html, />Bensin<.*>Mesin<.*>Kuota</s, "nama kebutuhan game dipertahankan");
  assert.doesNotMatch(html, EMOJI);
  assert.doesNotMatch(html, INDONESIAN_UI);
  assert.match(ojolHud.ojolHudHtml({ devLinks: true }), />Dev dashboard</);
});

test("ojol runtime: Ready → Running → Waiting (kode cek); omzet tersimpan tampil dalam koin", async () => {
  const dom = fakeDom();
  const cekInput = { value: "", dispatchEvent: () => true };
  let showCek = false;
  dom.document.querySelector = (sel) => (showCek && String(sel).includes('data-testid="ojol-cek"') ? cekInput : null);
  const env = baseSandbox(dom, {
    saved: { ks_ojol_stats: JSON.stringify({ ordersCompleted: 4, totalEarnedKoin: 12500 }) },
    fetch: async () => json(500, null)
  });
  const stop = runModule("features/ojol/content.ts", env.sandbox).start({ presentation: "legacy" });
  assert.equal(dom.text("ks-ojol-badge-status"), "Ready");
  assert.equal(toneText(dom.byId.get("ks-ojol-status-text")), MESSAGE.readyPressStart);
  assert.equal(dom.text("ks-ojol-stat-koin"), "+12.5 koin");
  assert.equal(dom.text("ks-ojol-stat-count"), "4");

  dom.byId.get("ks-ojol-btn-start").onclick();
  assert.equal(dom.text("ks-ojol-badge-status"), "Running");
  assert.equal(dom.text("ks-ojol-btn-start"), "Stop");
  assert.equal(toneText(dom.byId.get("ks-ojol-status-text")), "Looking for orders or checking the current trip…");

  showCek = true;
  const loop = [...env.timers.values()].find((t) => t.kind === "interval" && t.ms === 550);
  loop.fn();
  await settle();
  assert.equal(dom.text("ks-ojol-badge-status"), "Waiting");
  assert.equal(toneText(dom.byId.get("ks-ojol-status-text")), "Driver check code shown. Enter and submit it in the game. Ojol is waiting.");
  assert.equal(dom.byId.get("ks-ojol-status-text").dataset.tone, "warn");

  showCek = false;
  dom.byId.get("ks-ojol-chk-auto-kebutuhan").checked = true;
  dom.byId.get("ks-ojol-chk-auto-kebutuhan").onchange();
  const log = dom.html("ks-ojol-log-list");
  assert.equal(findLog(log, /^Refill between orders: Enabled$/)?.tone, "info");
  assert.equal(findLog(log, /^Started\.$/)?.tone, "info");
  assert.equal(findLog(log, /^Driver check code appeared/)?.tone, "warn");
  assert.ok(logRows(log).length <= 15, "retensi 15 baris");
  assert.doesNotMatch(log, INDONESIAN_UI);

  dom.byId.get("ks-ojol-btn-start").onclick();
  assert.equal(dom.text("ks-ojol-badge-status"), "Ready");
  stop();
});

// --- Kerja -------------------------------------------------------------------------------------

test("kerja: format durasi bersama, bonus & sesi dalam koin dari milli-koin, teks kosong tanpa path API", () => {
  assert.equal(kerjaEngine.formatDurationShort(45), "45s");
  assert.equal(kerjaEngine.formatDurationShort(125), "2m 05s");
  assert.equal(kerjaEngine.formatDurationShort(4800), "1h 20m");
  assert.equal(kerjaEngine.bonusText(0), "");
  assert.equal(kerjaEngine.bonusText(250), " (+0.25 koin saved)");
  assert.equal(kerjaHud.kerjaSessionText("malam", { urusan: 0, poin: 0, paket: 0, koinMilli: 250, lampu: 1 }), "This session: 1 lamp · +0.25 koin");
  assert.equal(kerjaHud.kerjaSessionText("kantor", { urusan: 2, poin: 6, paket: 1, koinMilli: 1500, lampu: 0 }), "This session: 2 Urusan · +6 points · +1.50 koin");
  assert.equal(kerjaEngine.planNextKerjaMalamAction({}).reason, "No Kerja Malam tasks right now.");
  const none = kerjaHud.describeJob({ activeJobMode: "none", lastKantor: null, lastMalam: null, config: kerjaEngine.DEFAULT_KERJA_CONFIG, stats: { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 } });
  assert.equal(none.jobText, "No active Kantor or Kerja Malam job");
  assert.equal(none.progressText, "", "R6.3C: tanpa petunjuk ganda; langkah berikutnya di baris status");
  const malam = kerjaHud.describeJob({ activeJobMode: "malam", lastKantor: null, lastMalam: { buka: true, lampuMati: ["a"] }, config: kerjaEngine.DEFAULT_KERJA_CONFIG, stats: { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 } });
  assert.equal(malam.progressHtml, "Lamps off: <b>1</b> · Status: <b>Open</b>");
  const kantor = kerjaHud.describeJob({ activeJobMode: "kantor", lastKantor: { nama: "Bank", buka: true, jam: { from: "08:00", to: "16:00" }, kerja: { poin: 5, target: 30 }, paket: { berbayar: true, perHari: 3, perPaket: 5, lunas: 1, menuju: 2 } }, lastMalam: null, config: kerjaEngine.DEFAULT_KERJA_CONFIG, stats: { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 } });
  assert.match(kantor.jobHtml, /08:00–16:00 WIB/);
  assert.equal(kantor.progressHtml, "Packages: <b>1/3</b> (2/5) · Points: <b>5/30</b>");
});

test("kerja hud: markup English; opsi Advanced dengan label tetap", () => {
  const html = kerjaHud.renderKerjaHudHtml(kerjaEngine.DEFAULT_KERJA_CONFIG);
  assert.match(html, /class="ks-hud__title kp-with-icon"><svg[^>]*data-icon="kerja"[\s\S]*?<\/svg>Kerja</);
  assert.match(html, />Walk in 3D at the Kantor<\/span>.*role="switch" class="kp-switch" id="ks-kerja-opt-walk"/, "R6.3C: preferensi = switch");
  assert.doesNotMatch(html, EMOJI);
  assert.match(html, />Wait for office hours<\/span>/);
  assert.match(html, />Stop when targets are met<\/span>/);
  assert.match(html, /placeholder="Kantor default"/);
  assert.match(html, /title="Refresh Kantor status" aria-label="Refresh Kantor status"/);
  assert.match(html, /aria-label="Open the Kantor room in the game"/);
  assert.match(html, /This session: 0 Urusan · \+0 points · \+0\.00 koin/);
  assert.doesNotMatch(html, INDONESIAN_UI);
  assert.doesNotMatch(html, LEAKED);
});

function kerjaRuntime(fetchImpl, settings = { walkInUi: false }) {
  const dom = fakeDom();
  const appended = [];
  dom.document.body.appendChild = (el) => { appended.push(el); return el; };
  dom.document.body.contains = (el) => appended.includes(el);
  const env = baseSandbox(dom, { pathname: "/kampung", saved: { ks_auto_kerja_settings_v1: JSON.stringify(settings) }, fetch: fetchImpl });
  env.sandbox.Element = class {};
  env.sandbox.MutationObserver = class { observe() {} disconnect() {} };
  const stop = runModule("features/kerja/content.ts", env.sandbox).start({ presentation: "legacy" });
  const hud = appended[0];
  const q = (id) => hud.querySelector(`#${id}`);
  return { stop, q };
}

// R7A.2 (R7A.1 F3): sesi berakhir → teks sign-in (bukan "UNAUTHENTICATED") dan lencana bukan Ready.
test("R7A.2 kerja runtime: 401 → Signed out, tanpa kode server mentah; sukses berikutnya memulihkan Ready", async () => {
  let signedIn = false;
  const rt = kerjaRuntime(async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (!signedIn) return json(401, { error: "UNAUTHENTICATED" });
    if (url === "/api/kantor" && body?.action === "detak") return json(200, { kantor: { buka: true, nama: "Kantor Pos", jam: { from: "00:00", to: "23:59" } } });
    return json(404, null);
  });
  rt.q("ks-kerja-btn-refresh").onclick();
  await settle();
  assert.equal(toneText(rt.q("ks-kerja-status")), "You're signed out of KampungSebelah. Sign in, then press Refresh.");
  assert.equal(rt.q("ks-kerja-status").dataset.tone, "warn");
  assert.equal(rt.q("ks-kerja-badge").textContent, "Signed out", "lencana tidak menyatakan Ready saat sesi berakhir");
  assert.doesNotMatch(rt.q("ks-kerja-logs").innerHTML + toneText(rt.q("ks-kerja-status")), /UNAUTHENTICATED/);
  // R7B: Start tetap bisa ditekan (kontrak tidak berubah) tetapi tidak tampil sebagai aksi utama, dan dijelaskan status.
  const start = rt.q("ks-kerja-btn-start");
  assert.equal(start.dataset.prereq, "unmet");
  assert.equal(start.getAttribute("aria-describedby"), "ks-kerja-status");
  assert.equal(start.disabled, undefined, "tidak dinonaktifkan");
  assert.equal(rt.q("ks-kerja-job").textContent, "Job status is unavailable while signed out", "tidak mengklaim 'tidak ada pekerjaan'");
  signedIn = true;
  rt.q("ks-kerja-btn-refresh").onclick();
  await settle();
  assert.notEqual(rt.q("ks-kerja-badge").textContent, "Signed out");
  assert.equal(start.dataset.prereq, undefined, "prasyarat terpenuhi → gaya primer kembali");
  assert.equal(start.getAttribute("aria-describedby"), null);
  rt.stop();
});

test("kerja runtime: kantor tutup tanpa 'Wait for office hours' → Stopped; refresh target tercapai → Completed", async () => {
  let kantor = { buka: false, jam: { from: "08:00", to: "16:00" } };
  const rt = kerjaRuntime(async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (url === "/api/kantor" && body?.action === "detak") return json(200, { kantor });
    return json(404, null);
  }, { walkInUi: false, autoWaitSchedule: false });
  assert.equal(rt.q("ks-kerja-badge").textContent, "Ready");
  assert.equal(toneText(rt.q("ks-kerja-status")), MESSAGE.readyPressStart);

  rt.q("ks-kerja-btn-start").onclick();
  await settle();
  assert.equal(rt.q("ks-kerja-badge").textContent, "Stopped");
  assert.equal(toneText(rt.q("ks-kerja-status")), "Kerja stopped because the Kantor is closed.");
  assert.equal(rt.q("ks-kerja-btn-start").textContent, "Start");
  assert.equal(findLog(rt.q("ks-kerja-logs").innerHTML, /^Kantor is closed\. Kerja stopped\.$/)?.tone, "info");

  kantor = { nama: "Bank", buka: true, kerja: { status: "tercapai", poin: 30, target: 30 }, paket: { berbayar: false }, sesi: null };
  rt.q("ks-kerja-btn-refresh").onclick();
  await settle();
  assert.equal(rt.q("ks-kerja-badge").textContent, "Completed");
  assert.equal(toneText(rt.q("ks-kerja-status")), "Today's Kerja targets are met.");
  assert.equal(rt.q("ks-kerja-status").dataset.tone, "ok");
  assert.doesNotMatch(rt.q("ks-kerja-logs").innerHTML, INDONESIAN_UI);
  rt.stop();
});

test("kerja runtime: tanpa pekerjaan → pesan bawaan tanpa kode HTTP; jaringan gagal → Failed", async () => {
  let fail = false;
  const rt = kerjaRuntime(async () => {
    if (fail) throw new Error("NetworkError when attempting to fetch resource");
    return json(404, null);
  });
  rt.q("ks-kerja-btn-refresh").onclick();
  await settle();
  assert.equal(toneText(rt.q("ks-kerja-status")), "Nothing to do yet. Press Refresh to check again.");
  assert.equal(rt.q("ks-kerja-badge").textContent, "Ready");

  fail = true;
  rt.q("ks-kerja-btn-refresh").onclick();
  await settle();
  assert.equal(rt.q("ks-kerja-badge").textContent, "Failed");
  assert.equal(toneText(rt.q("ks-kerja-status")), "Couldn't check Kerja status. Try Refresh.");
  assert.equal(rt.q("ks-kerja-status").dataset.tone, "fail");
  const log = rt.q("ks-kerja-logs").innerHTML;
  assert.ok(findLog(log, /^Refreshing Kerja status…$/), "log refresh tanpa emoji");
  assert.equal(findLog(log, /^Couldn't check Kerja status/)?.tone, "fail");
  assert.doesNotMatch(log, /NetworkError|HTTP/);
  rt.stop();
});

test("kerja runtime: verifikasi manusia → Paused, tombol Resume, badge bertanda menunggu", async () => {
  const kantor = { nama: "Bank", buka: true, jam: { from: "00:00", to: "23:59" }, kerja: { poin: 0, target: 30 }, paket: {}, sesi: null };
  const rt = kerjaRuntime(async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null;
    if (body?.action === "detak") return json(200, { kantor });
    if (body?.action === "urusan-mulai") return json(428, { message: "Perlu verifikasi" });
    return json(404, null);
  });
  rt.q("ks-kerja-btn-start").onclick();
  await settle();
  const badge = rt.q("ks-kerja-badge");
  assert.equal(badge.textContent, "Paused");
  assert.equal(badge.dataset.state, "waiting");
  assert.equal(rt.q("ks-kerja-btn-start").textContent, "Resume");
  assert.equal(toneText(rt.q("ks-kerja-status")), "Human check required (starting an Urusan). Complete it in the game, then press Resume.");
  assert.equal(rt.q("ks-kerja-status").dataset.tone, "warn", "jeda verifikasi bertanda peringatan, bukan hanya warna");
  assert.doesNotMatch(rt.q("ks-kerja-logs").innerHTML, /428|HTTP/);
  rt.stop();
});
