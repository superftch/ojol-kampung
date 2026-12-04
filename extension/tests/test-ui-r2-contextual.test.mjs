// R2 (docs/CONTENT-GUIDELINES.md): teks UI kontekstual Futsal, Airsoft, TPU, dan Berburu dalam
// bahasa Inggris. Diuji lewat fungsi render/format/pesan yang diekspor dan DOM palsu yang
// disuntikkan, tanpa membaca teks sumber.
import test from "node:test";
import assert from "node:assert/strict";

const futsalHud = await import("../src/features/futsal/hud.ts");
const futsalEngine = await import("../src/features/futsal/engine.ts");
const futsalStats = await import("../src/features/futsal/stats.ts");
const futsalRecorder = await import("../src/features/futsal/recorder.ts");
const futsalSnapshot = await import("../src/features/futsal/snapshot.ts");
const airsoftHud = await import("../src/features/airsoft/hud.ts");
const airsoftEngine = await import("../src/features/airsoft/engine.ts");
const tpuHud = await import("../src/features/tpu/hud.ts");
const tpuEngine = await import("../src/features/tpu/engine.ts");
const berburuHud = await import("../src/features/berburu/hud.ts");
const berburuEngine = await import("../src/features/berburu/engine.ts");
const { createLifecycle } = await import("../src/shared/lifecycle.ts");

// Kata Indonesia umum yang tidak boleh lagi muncul di teks UI permukaan ini (nama game dikecualikan).
const INDONESIAN = /\b(Mulai|Berhenti|Menunggu|Siap|Belum|Sudah|Tidak|Gagal|Kirim|Unduh|Hapus|Riwayat|Skor|Tiket|Peluru|Sisa|menit|detik|dtk|ekor|benda|Rencana|Estimasi|Semua|Nyala|Mati)\b/;
const assertEnglish = (text, label) => assert.doesNotMatch(String(text), INDONESIAN, `${label}: ${text}`);

// --- DOM palsu permisif untuk createFutsalHud -----------------------------------------------------

function fakeElement(tag = "div") {
  const children = [];
  const attrs = {};
  const el = {
    tagName: tag.toUpperCase(), children, attrs, style: {}, dataset: {}, textContent: "", innerHTML: "",
    value: "", checked: false, className: "", id: "", isConnected: true, offsetWidth: 280, offsetHeight: 200,
    onclick: null, onchange: null,
    append(...nodes) { children.push(...nodes); },
    appendChild(node) { children.push(node); return node; },
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) { return attrs[name] ?? null; },
    addEventListener() {}, removeEventListener() {},
    querySelector() { return fakeElement(); },
    querySelectorAll() { return []; },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 280, bottom: 200, width: 280, height: 200 }),
    contains: () => false,
    remove() { el.isConnected = false; }
  };
  return el;
}

function withFakeDom(fn) {
  const created = [];
  const store = new Map();
  const saved = { document: globalThis.document, window: globalThis.window, localStorage: globalThis.localStorage };
  globalThis.document = {
    body: fakeElement("body"),
    documentElement: { clientWidth: 1280, clientHeight: 800 },
    createElement(tag) { const el = fakeElement(tag); created.push(el); return el; },
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}
  };
  globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  try {
    return fn(created);
  } finally {
    Object.assign(globalThis, saved);
  }
}

// --- Futsal ---------------------------------------------------------------------------------------

test("Futsal HUD: title, ready/running labels, Diagnostics exports, upload status", () => {
  withFakeDom((created) => {
    const life = createLifecycle();
    const hud = futsalHud.createFutsalHud("solo", {
      onModeChange() {}, onToggle() {}, onDownload() {}, onUploadToggle() {}
    }, life);
    const header = created.find((el) => el.tagName === "HEADER");
    assert.match(header.innerHTML, />Futsal</, "title is the activity name only");
    assert.match(header.innerHTML, /aria-label="Collapse panel"/);
    const buttons = created.filter((el) => el.tagName === "BUTTON");
    const toggle = buttons.find((b) => b.className === "ks-hud__primary");
    assert.equal(toggle.textContent, "Start [F]");
    hud.setAutoEnabled(true);
    assert.equal(toggle.textContent, "Stop [F]");
    assert.equal(toggle.dataset.action, "stop");
    hud.setAutoEnabled(false);
    assert.equal(toggle.textContent, "Start [F]");
    assert.match(header.innerHTML, /data-icon="futsal"/, "activity icon in header");
    assert.equal(hud.root.dataset.activity, "futsal");

    const labels = buttons.map((b) => b.textContent);
    assert.ok(labels.includes("Export debug log"));
    assert.ok(labels.includes("Export telemetry (JSON)"));
    const status = created.find((el) => el.className === "ks-hud__status");
    assert.equal(status.textContent, "Press Start to begin.");
    const score = created.find((el) => el.className === "ks-futsal-score");
    assert.equal(score.textContent, "Score 0 - 0 · 0:00");
    const select = created.find((el) => el.tagName === "SELECT");
    assert.match(select.innerHTML, /Solo dribble/);
    assert.match(select.innerHTML, /Team \(pass &amp; shoot\)/);
    assert.match(select.innerHTML, /Radar only/);

    hud.setUploadStatus(futsalHud.FUTSAL_TEXT.uploadSent, "ok");
    const upload = created.find((el) => el.className === "ks-futsal-upload-status");
    assert.match(upload.innerHTML, /data-icon="success"[\s\S]*<span>Match log uploaded<\/span>/, "tone icon + plain text");
    assert.equal(upload.dataset.tone, "ok");
    assert.equal(upload.hidden, false);
    hud.setUploadStatus("");
    assert.equal(upload.hidden, true);
    life.dispose?.();
  });
});

test("Futsal messages: status lines, upload retries, debug summary in English", () => {
  const T = futsalHud.FUTSAL_TEXT;
  assert.equal(T.uploadSending(0), "Uploading match log…");
  assert.equal(T.uploadSending(2), "Retrying match log upload (2)…");
  assert.equal(T.uploadFailed("HTTP 503", true), "Couldn't upload match log: HTTP 503. Retrying…");
  assert.equal(T.uploadFailed(T.noResponse, false), "Couldn't upload match log: no response");
  assert.equal(T.suggestion("Chase the ball"), "Suggestion: Chase the ball");
  assert.equal(futsalRecorder.uploadRetryDelayMs(futsalRecorder.UPLOAD_ERROR_TOO_LARGE, 0), null, "too-large log is not retried");

  assert.equal(futsalEngine.computeFutsalDecision(null, 1, {}).actionLabel, "Waiting for the ball");
  assert.equal(futsalSnapshot.formatScoreLine({ skor: [3, 1], sisa: 65 }), "Score 3 - 1 · 1:05");

  const lines = futsalStats.debugSummaryLines(futsalStats.formatDebugSummary(futsalStats.createMatchStats(0)));
  assert.equal(lines.length, 6);
  for (const line of lines) assertEnglish(line, "debug summary");
  assert.match(lines[0], /^Score: .* \| Possession: /);
});

// --- Airsoft --------------------------------------------------------------------------------------

test("Airsoft: ticket price uses koin from tiketMilli, countdowns and history are English", () => {
  const T = airsoftHud.AIRSOFT_TEXT;
  const now = Date.parse("2026-12-04T10:00:00Z");
  const sum = airsoftEngine.summarizeLoket({ harga: { tiketMilli: 5000, menit: 60 }, tiket: null, ruang: null }, now);
  assert.equal(sum.hargaKoin, 5, "tiketMilli is milli-koin: 5000 → 5 koin");
  assert.equal(T.noTicket(sum.hargaKoin, sum.menit), "No ticket (5.00 koin / 60 min)");
  assert.equal(sum.ruangText, "Field not connected");
  assert.equal(T.ticketActive(750_000), "Ticket active · 12m 30s left");
  assert.equal(T.startsIn(5), "Match starts in 5s");
  assert.equal(T.stage("laga", "main", "siap"), "Stage: match · in play/ready");
  assert.equal(T.stage("unknown-id", null, null), "Stage: unknown-id", "unknown game ids pass through");
  assert.equal(T.ammo(3, 30, true), "Ammo: 3/30 · Reload (R)");
  assert.equal(T.ping(300), "Ping: 300 ms (poor)");
  assert.equal(T.history(3, 2, 1, 60) + T.lastMatch("menang", "3:2"), "History: 3W 2L 1D (60% win rate) · last: win 3:2");
  assert.equal(T.historyEmpty, "History: no matches recorded yet");
  assert.equal(T.practiceStatus(1), "Practice (1 target)");
  assert.equal(T.matchStatus("main", 2), "Match · in play (2 enemies)");
  assert.equal(T.refresh, "Refresh");
  assert.equal(T.confirmDeleteHistory(3), "Confirm: delete 3 matches");
  assert.equal(T.confirmDeleteHistory(1), "Confirm: delete 1 match");
  assert.equal(T.deleteHistory, "Delete history");
  assert.equal(T.loketLoadFailed, "Couldn't load Loket. Try Refresh.");
  assert.doesNotMatch(T.loketLoadFailed, /HTTP|\/api\//);
  assert.deepEqual([...airsoftEngine.TEAM_NAMES], ["Red", "Blue"]);
  for (const [key, value] of Object.entries(T)) {
    if (typeof value === "string") assertEnglish(value, `AIRSOFT_TEXT.${key}`);
  }
});

// --- TPU ------------------------------------------------------------------------------------------

const ANGKER = Date.parse("2026-12-03T16:30:00Z"); // 23:30 WIB
function tpuGame(overrides = {}) {
  return tpuEngine.parseTpuGame({
    found: true, alasan: null, sesiId: "s1", hangus: "2026-12-03T18:00:00Z", pusakaAktif: true, tempat: "tpu",
    serverNow: ANGKER, dekat: null, jedaSampai: null, sudah: [], hasil: null, ...overrides
  }).game;
}

test("TPU status: ready, waiting (cooldown), completed, outside Jam Angker", () => {
  assert.equal(tpuEngine.tpuStatus(tpuGame()).teks, "Ready to search · 12 items left");
  assert.equal(tpuEngine.tpuStatus(tpuGame({ jedaSampai: ANGKER + 125_000 })).teks, "Can search again in 2m 05s");
  const all = tpuEngine.BENDA_TPU.map((b) => b.id);
  assert.equal(tpuEngine.tpuStatus(tpuGame({ sudah: all })).teks, "All items searched. Leave TPU and search again in 10m 00s.");
  assert.equal(tpuEngine.tpuStatus(tpuGame({ serverNow: Date.parse("2026-12-03T07:00:00Z") })).teks, "Outside Jam Angker (23:00–03:00 WIB)");
  assert.equal(tpuEngine.tpuStatus(tpuGame({ pusakaAktif: false })).teks, "Heirloom search isn't active right now");
  assert.deepEqual(tpuEngine.parseTpuGame(null), { alasan: "no data" });
});

test("TPU HUD text: fixed toggle label with Enabled/Disabled, counts, logs", () => {
  const T = tpuHud.TPU_TEXT;
  assert.equal(T.lines, "Lines", "R6.3C: fixed label; state lives in the switch (aria-pressed)");
  assert.equal(T.itemsLeftValue(10), "10/12");
  assert.equal(T.itemsLeftValue(null), "–/12");
  assert.equal(T.start, "Start");
  assert.equal(T.stop, "Stop");
  assert.equal(T.emptyLog, "No activity yet.");
  assert.equal(T.autoStopped(T.reasonLeftTpu), "Auto-search stopped: you left TPU");
  assert.equal(T.cantStart(T.reasonUnreadable("no data")), "Can't start: couldn't read the game state (no data)");
  assert.equal(T.linesDrawn(1, ""), "1 line drawn to unsearched items");
  assert.equal(T.recorded("Sumur tua", 3), "Recorded by the game: Sumur tua (3/12)");
  for (const [key, value] of Object.entries(T)) {
    if (typeof value === "string") assertEnglish(value, `TPU_TEXT.${key}`);
  }
});

// --- Berburu --------------------------------------------------------------------------------------

test("Berburu controls (R6.3C): Auto-hunt is a Start/Stop action, assists are switch rows", () => {
  assert.equal(berburuHud.autoHuntText(false), "Start Auto-hunt");
  assert.equal(berburuHud.autoHuntText(true), "Stop Auto-hunt");
  const html = berburuHud.hudMarkup(berburuEngine.parseSavedPlan(null), {
    autoHunt: false, autoAim: true, autoShoot: false, autoAmbil: false, esp2d: false, chams3d: false
  });
  assert.match(html, /id="ks-bb-autohunt" class="ks-hud__primary" aria-pressed="false">Start Auto-hunt</);
  assert.match(html, /id="ks-bb-autoaim" class="kp-row kp-row--switch" aria-pressed="true">.*>Auto-aim<\/span>.*class="kp-switch"/);
  assert.doesNotMatch(html, /· (Enabled|Disabled)/, "no doubled Enabled/Disabled text");
  assert.match(html, />Berburu</);
  assert.match(html, />Celeng \(13 koin\) <small id="ks-bb-plan-max-celeng"/, "price from game data in koin, Celeng kept; live max filled at render");
  assert.match(html, /data-icon="berburu"/, "activity icon in header");
  assert.doesNotMatch(html, /ks-bb-plan-izin|Forest permit/, "permit cost is automatic, no checkbox");
  assert.doesNotMatch(html, /ks-bb-plan-tupai|ks-bb-preset/, "Custom only plans Celeng, Babi and Ayam; no presets");
  assert.doesNotMatch(html, /ks-bb-plan-peluru|Ammo per animal/, "one bullet per animal: no ammo multiplier setting");
  assert.doesNotMatch(html, /\d+k\)/, "no ambiguous 'k' suffix");
  assertEnglish(html.replace(/Celeng|Babi hutan|Ayam hutan|Tupai kelapa|Tikus sawah|Babi|Ayam/g, ""), "Berburu markup");
});

test("Berburu currency: prices are koin (jual_milli ÷ 1000), not thousands", () => {
  assert.equal(berburuHud.profitBadge(44.5), "+44.5 koin");
  assert.equal(berburuHud.profitBadge(-2.1), "−2.1 koin");
  assert.equal(berburuHud.profitBadge(0), "0 koin");
  const plan = berburuEngine.planHunting(berburuEngine.HUNTING_PLAN_PRESETS["max-cuan"]);
  const html = berburuHud.planSummaryHtml(plan);
  assert.match(html, /<dt>Sell value · 5 animals<\/dt><dd>50 koin<\/dd>/);
  assert.match(html, /<dt>Permit<\/dt><dd>5 koin<\/dd>/);
  assert.match(html, /<dt>Ammo · 5 bullets<\/dt><dd>0.5 koin<\/dd>/);
  assert.match(html, /Estimated profit<\/dt><dd[^>]*>\+44.5 koin<\/dd>/);
  const loss = berburuHud.planSummaryHtml(berburuEngine.planHunting({ babi: 0, ayam: 0, tupai: 2, tikus: 3, pakaiIzin: true }));
  assert.match(loss, /Estimated loss<\/dt><dd class="[^"]*ks-hud__tone-danger">−/);
});

test("Berburu rows, stats, alerts, and auto-hunt reasons are English with accessible icon buttons", () => {
  const row = berburuHud.animalListHtml([
    { i: 7, jenis: "celeng", nama: "Celeng", x: 1, z: 2, dist: 20, hidup: true, los: true, energiSampai: 0.9, energiKepala: 0.5, keadaan: "waspada", waspada: 0.5 }
  ]);
  assert.match(row, /\(13 koin\)/);
  assert.match(row, /Alert 50%/);
  assert.match(row, /data-icon="target"/, "aim button uses the shared target icon");
  assert.match(row, /aria-label="Aim at Celeng"/);
  assert.match(row, /aria-label="Walk to Celeng"/);
  assert.match(berburuHud.animalListHtml([]), /No animals match this filter\./);

  const snap = { ready: true, state: { peluru: 0, suara: 0, sikap: "jongkok" }, wind: { laju: 1 }, animals: [] };
  const stats = berburuHud.statsHtml(snap);
  assert.match(stats, /Empty/);
  assert.match(stats, /Silent/);
  assert.match(stats, /jongkok/, "game stance value shown as received");

  assert.equal(berburuHud.alertText({ animals: [{ nama: "Celeng", dist: 9, keadaan: "seruduk" }], state: {} }), "Celeng is charging (9m). Dodge sideways!");
  assert.equal(berburuHud.alertText({ animals: [], state: { jatuh: true } }), "You fell. Waiting to recover…");

  const T = berburuHud.BERBURU_TEXT;
  assert.equal(T.statusReady, "Ready · manual control");
  assert.equal(T.statusRunning, "Running");
  assert.equal(T.stoppedEsc, "Stopped manually (Esc)");
  assert.equal(T.takeCooldown(45), "Take cooldown (45s)…");

  const waiting = berburuEngine.decideAutoHuntAction({ ready: false }, "all", null, {});
  assert.equal(waiting.reason, "Waiting for the forest…");
  assert.equal(berburuEngine.computeRelativeDirection(0), "Ahead");
});

test("Berburu workspace view: Radar overlay sits right above the assist switches", () => {
  const html = berburuHud.berburuViewMarkup(berburuEngine.parseSavedPlan(null), {
    autoHunt: false, autoAim: true, autoShoot: false, autoAmbil: false, esp2d: false, chams3d: false
  });
  const radar = html.indexOf('id="ks-berburu-ov-title"');
  assert.ok(radar > html.indexOf('id="ks-bb-autohunt"'), "after Start Auto-hunt");
  assert.ok(radar < html.indexOf('id="ks-bb-autoaim"'), "before Auto-aim");
  assert.ok(radar > html.indexOf('class="ks-bb-card"'), "below the hunt planner");
});

test("Berburu outside the forest shows one waiting message, not four", () => {
  const html = berburuHud.berburuViewMarkup(berburuEngine.parseSavedPlan(null), {
    autoHunt: false, autoAim: true, autoShoot: false, autoAmbil: false, esp2d: false, chams3d: false
  });
  assert.match(html, /id="ks-berburu-stats" hidden>/);
  assert.match(html, /id="ks-berburu-compass" class="[^"]*" hidden>/);
  assert.equal(html.match(/[Ww]aiting for the/g)?.length, 1, "single waiting line");
  assert.match(html, /Waiting for the forest · enter it or start practice/);
  assert.equal("enterForest" in berburuHud.BERBURU_TEXT || "compassWaiting" in berburuHud.BERBURU_TEXT, false);
});
