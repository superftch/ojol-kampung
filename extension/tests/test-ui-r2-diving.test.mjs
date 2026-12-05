import test from "node:test";
import assert from "node:assert/strict";

// R2 Diving: teks UI English-first (CONTENT-GUIDELINES). Menguji fungsi render/format/pesan yang
// diekspor (bukan teks sumber): tab, label state, pesan dinamis, aksesibilitas, dan satuan koin.
const hud = await import("../src/features/diving/hud.ts");
const model = await import("../src/features/diving/hud-model.ts");
const scene = await import("../src/features/game-bridge/diving-scene.ts");
const { describeShell } = await import("../src/features/diving/seabed.ts");
const route = (await import("../src/features/diving/route.ts")).default;

const INITIAL = { fishHunt: true, fishMode: "near_route", fishForce: false, antiRugi: false, humanize: true, randomTargets: true, route3D: true, teleport: false };
const radar = hud.radarHudHtml(INITIAL);
const textOf = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const tabLabel = (id) => radar.match(new RegExp(`id="ks-diving-tab-${id}"[^>]*>([^<]*)<`))?.[1];

test("radar Diving: judul, tab kontekstual, dan label aksesibilitas berbahasa Inggris", () => {
  assert.match(radar, /<h2 id="ks-diving-radar-hud-title" class="ks-hud__title kp-with-icon"><svg class="kp-icon[^"]*"[^>]*>[\s\S]*?<\/svg>Diving<\/h2>/);
  assert.deepEqual(["main", "fish", "shells", "tracker", "settings"].map(tabLabel), ["Overview", "Fish", "Kerang", "History", "Setup"]);
  assert.match(radar, /role="tablist" aria-label="Diving sections"/);
  assert.match(radar, /id="ks-radar-toggle"[^>]*aria-label="Collapse panel"/);
  assert.match(hud.COMPASS_HUD_HTML, /id="ks-compass-info"[^>]*aria-label="Open Diving panel"/);
  assert.equal(hud.DIVING_TEXT.compassLabel, "Diving compass");
  // Disclosure R1 tetap.
  assert.match(radar, /<details class="[^"]*" id="ks-diving-advanced">\s*<summary>Advanced<\/summary>/);
  assert.match(radar, /<details class="[^"]*" id="ks-diving-diagnostics">\s*<summary>Diagnostics<\/summary>/);
});

test("radar Diving: status awal Ready, grup Setup, dan petunjuk ESP menunjuk Setup › Advanced", () => {
  assert.match(radar, /id="ks-diving-live-action"[^>]*>Press Start to begin\.<\/div>/);
  assert.match(radar, /id="ks-diving-live-pill"[^>]*data-live="false">Ready<\/span>/);
  assert.equal(scene.LIVE_ACTION_READY, "Press Start to begin.", "status runtime sama dengan teks awal (tidak kembali ke Indonesia)");
  const text = textOf(radar);
  for (const title of ["Autopilot", "Movement", "Visual", "Fish hunting", "Kerang route"]) assert.ok(text.includes(title), title);
  assert.ok(text.includes("Fish ESP and Chams are in Setup › Advanced."));
  assert.ok(text.includes("Copy diagnostic log"));
  for (const banned of [/\bON\b/, /\bOFF\b/, /\bIDLE\b/, /\bLIVE\b/, /Setelan|Utama|Semua|Hanya|Prioritas|Salin|Lewati|Buru|Muat|Belum|Peluang|sisa/]) {
    assert.doesNotMatch(text, banned);
  }
});

test("filter rute: label pendek sesuai perilaku filter", () => {
  assert.deepEqual(model.ROUTE_MODE_LABELS, { langka: "300 only", prioritas_300: "300 first", potensial: "Nearest 100/300", all: "All Kerang" });
  const stats = { langkaAvailable: 2, availablePotensi: 7, totalAvailable: 20 };
  assert.deepEqual(hud.filterButtonHtml(stats), {
    "ks-filter-rare": "300 only (<b>2</b>)",
    "ks-filter-priority": "300 first (<b>7</b>)",
    "ks-filter-potensial": "Nearest 100/300 (<b>7</b>)",
    "ks-filter-all": "All Kerang (<b>20</b>)"
  });
  // Perilaku yang menamai label: "300 first" jatuh ke 100 bila 300 habis; "300 only" tidak.
  const biasa = { kategori: "biasa", x: 0, z: 0, d: 20 };
  assert.equal(model.nearestFallbackShell("prioritas_300", [biasa], { x: 0, z: 0, d: 0 }), biasa);
  assert.equal(model.nearestFallbackShell("langka", [biasa], { x: 0, z: 0, d: 0 }), null);
});

test("ringkasan rute & ETA memakai satuan durasi Inggris", () => {
  const html = hud.routeSummaryHtml({ mode: "all", activeCount: 3, totalDist: 120.4, eta: { text: "2m 05s", effectiveSpeedMps: 1.5 }, teleport: false });
  // Jarak, ETA, dan kecepatan diberi label terpisah agar "2m" (menit) tidak terbaca sebagai meter.
  assert.match(html, /All Kerang: <b>3<\/b> Kerang/);
  assert.match(html, /metric__label">Distance<\/span><span class="ks-diving-metric__value">~120 m</);
  assert.match(html, /metric__label">ETA<\/span><span class="ks-diving-metric__value">~2m 05s</);
  assert.match(html, /metric__label">Speed<\/span><span class="ks-diving-metric__value">1.5 m\/s</);
  const tp = hud.routeSummaryHtml({ mode: "all", activeCount: 3, totalDist: 120.4, eta: { text: "2m 05s", effectiveSpeedMps: 1.5 }, teleport: true });
  assert.doesNotMatch(tp, /Speed/);
  assert.doesNotMatch(hud.routeSummaryHtml({ mode: "all", activeCount: 0, totalDist: 0, eta: null, teleport: false }), /ETA/);
  assert.equal(route.estimateRouteEtaSeconds({ totalDist: 0, shellCount: 0 }).text, "0s");
  const eta = route.estimateRouteEtaSeconds({ totalDist: 0, shellCount: 30, teleport: true });
  assert.equal(eta.seconds, 159);
  assert.equal(eta.text, "2m 39s");
});

test("lencana eksekusi radar: Ready / Running / Waiting", () => {
  assert.equal(hud.liveBadgeText(hud.liveBadge(false, false)), "Ready");
  assert.equal(hud.liveBadgeText(hud.liveBadge(true, false)), "Running");
  assert.equal(hud.liveBadgeText(hud.liveBadge(false, true)), "Waiting");
  assert.equal(hud.liveBadge(true, true), "running");
  assert.deepEqual(hud.AP_LABELS, {
    idle: { compass: "Start", radar: "Start autopilot to this Kerang" },
    run: { compass: "Stop", radar: "Stop autopilot" },
    wait: { compass: "Stop (waiting)", radar: "Cancel next Kerang" }
  });
  // Ikon start/stop dipasang di presentasi; label tetap teks polos.
  assert.match(hud.autopilotButtonHtml("idle", "radar"), /^<svg class="kp-icon[^"]*"[^>]*aria-hidden="true"[\s\S]*<\/svg><span>Start autopilot to this Kerang<\/span>$/);
  assert.match(hud.autopilotButtonHtml("run", "compass"), /<span>Stop<\/span>$/);
});

test("tombol ESP/Chams (R6.3C): baris switch dengan label tetap, state di aria-pressed", () => {
  assert.match(radar, /id="ks-shell-esp2d" class="kp-row kp-row--switch" aria-pressed="false">.*Kerang ESP<\/span>.*class="kp-switch" aria-hidden="true"/);
  assert.match(radar, /id="ks-fish-chams3d" class="kp-row kp-row--switch" aria-pressed="false">.*Fish Chams</);
  assert.doesNotMatch(radar, /· (Enabled|Disabled)</, "tanpa teks Enabled/Disabled ganda");
  assert.match(radar, /<input type="checkbox" role="switch" class="kp-switch" id="ks-humanize-check"/, "preferensi checkbox menjadi switch");
});

test("daftar spawn: harga jualMilli adalah milli-koin (÷1000) dengan satuan koin", () => {
  const html = hud.fishSpawnListHtml([
    { nama: "Barakuda", jenis: "barakuda", jualMilli: 2500, sisa: 1, total: 2 },
    { nama: "Udang", jenis: "udang", jualMilli: 1400, sisa: 0, total: 3 },
    { nama: "Mahal", jenis: "x", jualMilli: 1234567, sisa: 1, total: 1 }
  ]);
  assert.match(html, /Barakuda <span class="ks-hud__tone-warn">\(2\.50 koin\)<\/span>/);
  assert.match(html, /Udang <span class="ks-hud__tone-warn">\(1\.40 koin\)<\/span>/);
  assert.match(html, /\(1,234\.57 koin\)/);
  assert.doesNotMatch(html, /2,500|1,400\.00/, "tidak tampil sebagai koin mentah");
  assert.match(html, /^<div class="ks-diving-spawn__total">Fish left: 2\/6<\/div>/);
});

test("target, kompas, dan baris kerang", () => {
  const langka = describeShell({ i: 4, x: 1.5, z: -2, d: 41 });
  const biasa = describeShell({ i: 5, x: 0, z: 0, d: 20 });
  const cetek = describeShell({ i: 6, x: 0, z: 0, d: 5 });
  assert.equal(hud.targetTitleText(langka), "Target: Kerang #4 (rare, 300 koin)");
  assert.equal(hud.targetTitleText(biasa), "Target: Kerang #5 (100 koin)");
  assert.equal(hud.targetTitleText(cetek), "Target: Kerang #6 (shallow, empty)");
  assert.equal(langka.labelKategori, "Trench (≥40 m) · rare Mutiara, 300 koin");
  assert.equal(biasa.labelKategori, "Deep (≥18 m) · Mutiara, 100 koin");
  assert.match(hud.targetCoordsHtml(langka), /X: <b>1\.5<\/b>, Z: <b>-2<\/b> · Depth: <b>41 m<\/b>/);
  assert.equal(hud.compassDistHtml(12.34), "Distance: <b>12.3 m</b>");
  assert.deepEqual(hud.compassDepth(3, 40), { html: "Down <b>3.0 m</b> (target 40 m)", tone: "info" });
  assert.deepEqual(hud.compassDepth(-3, 10), { html: "Up <b>3.0 m</b> (target 10 m)", tone: "warn" });
  assert.deepEqual(hud.compassDepth(0, 10), { html: "Depth OK (<b>10 m</b>)", tone: "ok" });
  const stats = { availablePotensi: 5, langkaAvailable: 1, biasaAvailable: 4 };
  assert.equal(hud.compassIdleDistHtml(stats), "Pearl Kerang left: <b>5</b>");
  assert.equal(hud.compassIdleDepthHtml(stats), "300 koin: <b>1</b> · 100 koin: <b>4</b>");
  assert.match(hud.kerangItemHtml({ k: biasa, opened: false, skipped: false, available: true, selected: false, rank: null, dist: "3.0" }), /\(depth 20 m\)/);
});

test("pesan dinamis HUD: alasan berhenti, rantai, kuota, tracker", () => {
  const T = hud.DIVING_TEXT;
  assert.equal(`Kerang #3 ${model.stopReasonText("no_progress")}`, "Kerang #3 can't be reached");
  assert.equal(`Kerang #3 ${model.stopReasonText("open_failed")}`, "Kerang #3 couldn't be opened");
  assert.equal(T.stopped(model.stopReasonText("layout_changed")), "Stopped: Kerang map changed");
  assert.equal(model.stopReasonText("weird_reason"), "weird_reason");
  assert.equal(T.chainCountdown(T.opened(7), "4s"), "Kerang #7 opened · next in 4s (press Stop to cancel)");
  assert.equal(T.fishQuotaFull("12/12", "3/12"), "Fish quota full (12/12, Tas 3/12). Continuing with Kerang.");
  assert.equal(T.catchStatus("2/12", "1/12"), "Caught: 2/12 · Tas: 1/12");
  assert.equal(T.potentialLeft(3, 10), "3/10 left");
  assert.equal(T.openedCount(2, 40), "Opened: 2/40 Kerang");
  assert.equal(T.chance(25), "Chance: ~25%");
  assert.equal(T.historySummary(4, 1, 2), "Kerang opened: 4 · 300 koin: 1/2 · 100 koin: 2/5");
  assert.equal(T.openingRow("Ani", "12", T.contents("kosong")), "Ani opened #12 (empty)");
  assert.equal(T.openingRow("Ani", "12", T.openedContents("mutiara", true)), "Ani opened #12 (Mutiara, 300 koin)");
  assert.equal(T.pearlRow(false, "Budi", "3"), "100 koin · Budi (#3)");
  assert.equal(T.pearlLogRow("Budi", true, "41"), "Budi · 300 koin (Kerang #41)");
  assert.equal(T.windowRow(false, 6, 10), "100 koin · 06:00–10:00");
  assert.equal(T.windowState("active", 60), "Open · 60% spawned");
  assert.equal(T.resetIn(Date.UTC(2026, 11, 5, 1, 25)), "Resets 00:00 WIB (15h 35m)");
  assert.match(T.trackerMismatch(18, 1), /server counts 1/);
  assert.equal(T.contents("mutiara"), "Mutiara");
  assert.equal(T.contents("<lain>"), "<lain>", "nilai server tak dikenal tampil apa adanya (textContent)");
  assert.equal(T.resetOpened, "Reset Kerang");
  assert.equal(T.resetOpenedArmed(4), "Confirm: clear 4 opened Kerang");
  assert.equal(hud.copiedLogText("a\nb\nc"), "3 lines copied", "umpan balik salin log teks polos");
});

test("banner hiu kompas", () => {
  assert.deepEqual(model.sharkBanner({ mode: "flee", dist: 42.3, depth: 31 }), { text: "Shark! Swimming up · shark 42 m away · depth 31 m", tone: "fail" });
  assert.equal(model.sharkBanner({ mode: "hide", dist: null, depth: null }).text, "Safe zone: waiting for the shark to leave");
  assert.equal(model.sharkBanner({ mode: "clear", dist: null, depth: null }), null);
});

test("teks aksi live autopilot (diving-scene) per state", () => {
  const base = { pos: { x: 0, y: -5, z: 0 }, tertangkap: false, kunci: false, sharkMode: "clear", active: true, phase: "swim",
    target: null, opener: null, now: 1000, fishTarget: null, antiRugiActive: false, teleport: false, swimSpeedMult: 1 };
  const target = scene.parseAutopilotTarget({ i: 3, x: 0, z: 10, d: 5 });
  assert.equal(scene.computeLiveAction({ ...base, active: false }), "Press Start to begin.");
  assert.equal(scene.computeLiveAction({ ...base, pos: null }), "Waiting for the Diving scene…");
  assert.equal(scene.computeLiveAction({ ...base, tertangkap: true }), "Caught by a shark!");
  assert.equal(scene.computeLiveAction({ ...base, kunci: true }), "Controls locked by the game");
  assert.equal(scene.computeLiveAction({ ...base, sharkMode: "hide" }), "Hiding from the shark in the safe zone");
  assert.equal(scene.computeLiveAction({ ...base, target }), "Swimming to Kerang #3 (10.0 m)");
  assert.equal(scene.computeLiveAction({ ...base, target, teleport: true }), "Teleport to Kerang #3 (10.0 m)");
  assert.equal(scene.computeLiveAction({ ...base, target, phase: "open" }), "Opening Kerang #3…");
  assert.equal(scene.computeLiveAction({ ...base, fishTarget: { x: 0, y: -5, z: 3, cara: "tombak", nama: "Selar" } }), "Hunting Selar (3.0 m)");
  assert.equal(scene.computeLiveAction(base), "Looking for the next target…");
  assert.equal(scene.computeLiveAction({ ...base, target, manual: { paused: true, held: false, resumeInMs: 1200 } }), "Manual control. Autopilot resumes in 1.2s");
});
