import test from "node:test";
import assert from "node:assert/strict";

// Parser data tak tepercaya & keputusan murni HUD diving (tanpa DOM), plus markup HUD.
const model = await import("../src/features/diving/hud-model.ts");
const hud = await import("../src/features/diving/hud.ts");
const { describeShell } = await import("../src/features/diving/seabed.ts");

const storage = (entries) => (key) => (key in entries ? entries[key] : null);

test("setelan: bawaan, nilai tersimpan, dan nilai asing jatuh ke bawaan", () => {
  const empty = model.readDivingSettings(storage({}));
  assert.deepEqual(empty.settings, {
    routeMode: "langka", humanize: true, randomTargets: true, fishHunt: false, fishMode: "near_route",
    fishForce: false, antiRugi: false, route3D: true, swimSpeed: 1, teleport: false
  });
  assert.deepEqual(empty.writes, [["ks_diving_random_targets", "1"]], "Acak Target mewarisi Mode Manusia sekali");

  const saved = model.readDivingSettings(storage({
    ks_diving_route_mode: "potensial", ks_diving_humanize: "0", ks_diving_random_targets: "1",
    ks_diving_fish_hunt: "1", ks_diving_fish_mode: "all", ks_diving_fish_force: "1", ks_diving_anti_rugi: "1",
    ks_diving_route_3d: "0", ks_diving_swim_speed: "1.5", ks_diving_teleport: "1"
  }));
  assert.deepEqual(saved.writes, []);
  assert.deepEqual(saved.settings, {
    routeMode: "potensial", humanize: false, randomTargets: true, fishHunt: true, fishMode: "all",
    fishForce: true, antiRugi: true, route3D: false, swimSpeed: 1.5, teleport: true
  });

  const junk = model.readDivingSettings(storage({
    ks_diving_route_mode: "__proto__", ks_diving_fish_mode: "<b>", ks_diving_swim_speed: "9", ks_diving_humanize: "0"
  }));
  assert.equal(junk.settings.routeMode, "langka");
  assert.equal(junk.settings.fishMode, "near_route");
  assert.equal(junk.settings.swimSpeed, 1);
  assert.deepEqual(junk.writes, [["ks_diving_random_targets", "0"]]);
});

test("riwayat kerang dibuka: hanya bilangan bulat >= 0 dari JSON yang valid", () => {
  assert.deepEqual([...model.parseOpenedList(JSON.stringify([1, 1, 2, "3", -1, 1.5, null, 70]))], [1, 2, 70]);
  assert.equal(model.parseOpenedList("{rusak").size, 0);
  assert.equal(model.parseOpenedList(JSON.stringify({ 0: 1 })).size, 0);
  assert.equal(model.parseOpenedList(null).size, 0);
});

test("ks_real_kerang_loaded: entri rusak dibuang, ID ganda diambil sekali, hari divalidasi", () => {
  assert.equal(model.parseKerangLoaded(null), null);
  assert.equal(model.parseKerangLoaded({ kerang: [] }), null);
  assert.equal(model.parseKerangLoaded({ kerang: [{ i: -1, x: 1, z: 1, d: 1 }, { i: 2, x: "1", z: 1, d: 1 }] }), null);

  const layout = model.parseKerangLoaded({
    hari: ["2026-12-02"],
    pearlShellIndex: 5,
    kerang: [
      { i: 5, x: 1, z: -50, d: 45, dibuka: "yes", extra: "<img>" },
      { i: 5, x: 9, z: -9, d: 9 },
      { i: 6, x: 2, z: -60, d: 10, dibuka: true, unreachable: true },
      { i: 7, x: Infinity, z: 0, d: 0 },
      null
    ]
  });
  assert.equal(layout.hari, null, "hari bukan string ditolak");
  assert.equal(layout.pearlShellIndex, 5);
  assert.deepEqual(layout.shells.map((k) => [k.i, k.x, k.kategori, k.dibuka, k.unreachable]),
    [[5, 1, "langka", false, false], [6, 2, "kosong", true, true]]);
  assert.equal("extra" in layout.shells[0], false, "field asing tidak ikut");
  assert.equal(model.parseKerangLoaded({ hari: "2026-12-02", kerang: [{ i: 0, x: 0, z: 0, d: 0 }] }).hari, "2026-12-02");
});

test("ks_diving_tick: posisi butuh x/z angka, tangkapan & spawn dinormalisasi", () => {
  assert.deepEqual(model.parseTickDetail(null), { position: null, tangkapan: null, liveAction: null });
  assert.equal(model.parseTickDetail({ x: 1 }).position, null, "tanpa z posisi diabaikan");
  assert.deepEqual(model.parseTickDetail({ x: 1, z: 2, kedalaman: "3", arah: 0.5 }).position,
    { x: 1, z: 2, kedalaman: 0, arah: 0.5, yaw: 0.5, source: "injected" });
  assert.equal(model.parseTickDetail({ x: 1, z: 2, yaw: 1.2, source: "scene" }).position.yaw, 1.2);

  const tick = model.parseTickDetail({
    tangkapan: { hariIni: 3, perHari: "12", spawns: [{ nama: "<b>Kakap</b>", jenis: "udang", jualMilli: 2500, sisa: "x", total: 4 }, 7] },
    liveAction: "Berenang"
  });
  assert.deepEqual(tick.tangkapan, {
    hariIni: 3, spawns: [{ nama: "<b>Kakap</b>", jenis: "udang", jualMilli: 2500, sisa: 0, total: 4 }]
  });
  assert.equal(tick.liveAction, "Berenang");
  assert.equal(model.parseTickDetail({ tangkapan: "banyak" }).tangkapan, null);
});

test("status autopilot, kerang dibuka, hiu, dan mode hindar", () => {
  assert.equal(model.parseAutopilotStatus(undefined), null);
  assert.deepEqual(model.parseAutopilotStatus({ active: 1, target: { i: 2, x: 1, z: 2, d: 3, hari: "2026-12-02" }, reason: "arrived", autoChain: "ya" }),
    { active: true, target: { i: 2, x: 1, z: 2, d: 3, hari: "2026-12-02" }, reason: "arrived", autoChain: null });
  assert.equal(model.parseAutopilotStatus({ target: { i: "2", x: 1, z: 2, d: 3 } }).target, null);

  assert.deepEqual(model.parseShellOpened({ kerang: { i: 1, x: 1, z: 1, d: 1 }, autoChain: 1 }),
    { kerang: { i: 1, x: 1, z: 1, d: 1 }, autoChain: true, ok: true });
  assert.equal(model.parseShellOpened({ ok: false }).ok, false);
  assert.equal(model.parseShellOpened("x"), null);

  assert.equal(model.stopReasonText("no_progress"), "can't be reached");
  assert.equal(model.stopReasonText("fish_done"), "fish hunt finished");
  assert.equal(model.stopReasonText("constructor"), "constructor", "properti prototipe bukan teks alasan");
  assert.equal(model.isDailySkipReason("manual_skip"), true);
  assert.equal(model.isDailySkipReason("open_failed"), false);

  assert.equal(model.parseAvoidMode({ mode: "recover" }), "recover");
  assert.equal(model.parseAvoidMode({ mode: "manual" }), "manual");
  assert.equal(model.parseAvoidMode({ mode: "<script>" }), "none");
  assert.equal(model.parseAvoidMode(null), "none");

  const flee = model.parseSharkState({ mode: "flee", dist: 42.3, depth: 31 });
  assert.deepEqual(model.sharkBanner(flee), { text: "Shark! Swimming up · shark 42 m away · depth 31 m", tone: "fail" });
  assert.match(model.sharkBanner(model.parseSharkState({ mode: "hide", dist: "x" })).text, /waiting for the shark to leave$/);
  assert.equal(model.sharkBanner(model.parseSharkState({ mode: "panic" })), null);
});

test("statistik tracker, respons track_open, dan /api/diving divalidasi", () => {
  assert.equal(model.parseTrackerStats(null), null);
  assert.deepEqual(model.parseTrackerStats({
    totalOpened: 4, langkaFound: "1",
    pearlsFound: [{ langka: 1, username: "Ani", shellIndex: 3, jamWib: "10:11:12.5", x: 1 }, null],
    recentOpenings: [{ isi: "mutiara", username: null, shellIndex: 2 }]
  }), {
    totalOpened: 4, langkaFound: 0, biasaFound: 0,
    pearlsFound: [{ langka: true, username: "Ani", shellIndex: "3", jamWib: "10:11:12.5" }],
    recentOpenings: [{ isi: "mutiara", langka: false, username: "", shellIndex: "2", jamWib: "" }]
  });
  assert.equal(model.parseTrackOpenResponse({ ok: true }), null);
  assert.equal(model.parseTrackOpenResponse({ stats: { totalOpened: 2 } }).totalOpened, 2);

  assert.deepEqual(model.parseDivingApi({ nama: "  Budi ", mutiara: { perHari: 7 } }), { nama: "Budi", mutiara: { perHari: 7 }, serverTimeMs: null });
  assert.deepEqual(model.parseDivingApi({ nama: "   ", mutiara: 5 }), { nama: null, mutiara: null, serverTimeMs: null });
  assert.deepEqual(model.parseDivingApi("x"), { nama: null, mutiara: null, serverTimeMs: null });
  assert.equal(model.parseDivingApi({ serverTime: "2026-12-05T01:25:00.000Z" }).serverTimeMs, Date.UTC(2026, 11, 5, 1, 25));
  assert.equal(model.parseDivingApi({ serverTime: 1234 }).serverTimeMs, 1234);
  assert.equal(model.parseDivingApi({ serverTime: "bukan tanggal" }).serverTimeMs, null);
  // Nama pemain dari /api/game/me (profile.nickname), bukan `nama` tempat diving.
  assert.equal(model.parseGameMeNickname({ profile: { nickname: "  Sari " } }), "Sari");
  assert.equal(model.parseGameMeNickname({ profile: { nickname: " " } }), null);
  assert.equal(model.parseGameMeNickname({ nickname: "x" }), null);
  // Satu kerang = satu mutiara: catatan ganda per kerang digabung, urutan pertama dipertahankan.
  const finds = model.uniquePearlFinds([
    { langka: false, username: "A", shellIndex: "3", jamWib: "08:17:00" },
    { langka: false, username: "A", shellIndex: "3", jamWib: "08:18:00" },
    { langka: true, username: "B", shellIndex: "40", jamWib: "08:24:00" }
  ]);
  assert.deepEqual(finds.map((p) => p.shellIndex), ["3", "40"]);
  assert.equal(model.parseDumpText({ text: "LOG" }), "LOG");
  assert.equal(model.parseDumpText({ text: 5 }), "");
});

const shells = [
  describeShell({ i: 0, x: 0, z: -10, d: 45 }),
  describeShell({ i: 1, x: 0, z: -50, d: 20 }),
  describeShell({ i: 2, x: 0, z: -20, d: 5 }),
  describeShell({ i: 3, x: 0, z: -90, d: 41 })
];

test("statistik potensi, kandidat rute, dan urutan daftar", () => {
  const opened = new Set([3]);
  const status = {
    isOpened: (k) => opened.has(k.i),
    isSkipped: (k) => k.i === 1,
    isAvailable: (k) => !opened.has(k.i) && k.i !== 1
  };
  assert.deepEqual(model.potensiStats(shells, status), {
    langkaTotal: 2, biasaTotal: 1, langkaAvailable: 1, biasaAvailable: 0, totalOpened: 1, totalSkipped: 1,
    totalAvailable: 2, totalPotensi: 3, availablePotensi: 1
  });

  const player = { x: 0, z: 0, d: 0 };
  // Pembanding lama memakai a.z untuk kedua sisi, jadi antar-kandidat hanya x & kedalaman yang
  // membedakan: #3 (41 m) mengalahkan #0 (45 m) walau lebih jauh. Dipertahankan apa adanya.
  assert.equal(model.nearestFallbackShell("langka", shells, player).i, 3);
  assert.equal(model.nearestFallbackShell("prioritas_300", shells.filter((k) => k.kategori !== "langka"), player).i, 1);
  assert.equal(model.nearestFallbackShell("all", shells, player).i, 2);
  assert.equal(model.nearestFallbackShell("langka", [], player), null);

  const open = (k) => k.i !== 3;
  assert.deepEqual(model.chainCandidates("langka", shells, open), { primary: [shells[0]], shallow: [shells[2]] });
  assert.deepEqual(model.chainCandidates("potensial", shells, open).primary.map((k) => k.i), [0, 1]);
  assert.deepEqual(model.chainCandidates("all", shells, open), { primary: shells.slice(0, 3), shallow: [] });

  assert.deepEqual(shells.filter((k) => model.matchesListFilter("prioritas_300", k.kategori)).map((k) => k.i), [0, 1, 3]);
  const ranks = new Map([[0, 2], [2, 1]]);
  const sorted = shells.slice().sort((a, b) => model.compareListOrder(a, b, status, ranks, player));
  assert.deepEqual(sorted.map((k) => k.i), [2, 0, 1, 3], "tersedia (per peringkat), dilewati, lalu dibuka");
});

test("kompas: panah menunjuk target relatif terhadap yaw kamera", () => {
  const ahead = model.compassReading({ x: 0, z: 0, kedalaman: 1, yaw: 0 }, { x: 0, z: 10, d: 4 });
  assert.equal(ahead.deg === 0, true);
  assert.equal(ahead.dd, 3);
  assert.ok(Math.abs(ahead.dist3D - Math.hypot(10, 3)) < 1e-9);
  const right = model.compassReading({ x: 0, z: 0, kedalaman: 0, yaw: 0 }, { x: 10, z: 0, d: 0 });
  assert.ok(Math.abs(right.deg + 90) < 1e-9);
  const wrap = model.compassReading({ x: 0, z: 0, kedalaman: 0, yaw: 3 }, { x: 0, z: -10, d: 0 });
  assert.ok(Math.abs(wrap.deg) <= 180);
});

test("kecepatan renang terukur: hanya sampel 250-2000 ms dan 0,4-18 m/d", () => {
  const a = { x: 0, z: 0, d: 0, t: 0 };
  assert.equal(model.nextSwimSpeed(null, a, null), null);
  assert.equal(model.nextSwimSpeed(a, { x: 1, z: 0, d: 0, t: 100 }, null), null, "terlalu rapat");
  assert.equal(model.nextSwimSpeed(a, { x: 2, z: 0, d: 0, t: 1000 }, null), 2);
  assert.equal(model.nextSwimSpeed(a, { x: 2, z: 0, d: 0, t: 1000 }, 4), 3.5);
  assert.equal(model.nextSwimSpeed(a, { x: 50, z: 0, d: 0, t: 1000 }, 4), 4, "lonjakan teleport diabaikan");
});

test("markup HUD: data dunia halaman di-escape", () => {
  const html = hud.fishSpawnListHtml([
    { nama: "<img src=x onerror=alert(1)>", jenis: "toString", jualMilli: 2500, sisa: 2, total: 5 },
    { nama: "Udang", jenis: "udang", jualMilli: 1000, sisa: 0, total: 3 }
  ]);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
  assert.match(html, /Fish left: 2\/8/);
  assert.doesNotMatch(html, /[\p{Extended_Pictographic}]/u, "daftar spawn tanpa ikon emoji per jenis");
  assert.match(html, /\(2\.50 koin\)/);
  assert.match(html, /<span>Udang <span/);

  const k = describeShell({ i: 4, x: 1.5, z: -2, d: 41 });
  assert.match(hud.targetTitleText(k), /Kerang #4 \(rare, 300 koin\)/);
  assert.match(hud.kerangItemHtml({ k, opened: false, skipped: false, available: true, selected: false, rank: 2, dist: "3.0" }), /#2<\/span>Kerang #4/);

  const summary = hud.routeSummaryHtml({ mode: "prioritas_300", activeCount: 1, totalDist: 10.4, eta: { text: "<1m>", effectiveSpeedMps: 2 }, teleport: false });
  assert.match(summary, /300 first: <b>1<\/b> Kerang/);
  assert.match(summary, />~10 m</);
  assert.match(summary, />~&lt;1m&gt;</);
  assert.match(summary, />2 m\/s</);

  const radar = hud.radarHudHtml({ fishHunt: true, fishMode: "all", fishForce: false, antiRugi: false, humanize: true,
    randomTargets: false, route3D: true, teleport: false });
  assert.match(radar, /id="ks-fish-mode-all" value="all" checked/);
  assert.match(radar, /id="ks-random-targets-check" >/);
  // Setelan autopilot dikumpulkan di tab Setup, bukan di kartu target.
  const settings = radar.slice(radar.indexOf('id="ks-diving-panel-settings"'));
  for (const id of ["ks-auto-open-check", "ks-auto-chain-check", "ks-random-targets-check", "ks-humanize-check",
    "ks-teleport-check", "ks-route-3d-check", "ks-shell-esp2d", "ks-fish-esp2d", "ks-fish-chams3d", "ks-swim-speed-2"]) {
    assert.ok(settings.includes(`id="${id}"`), `${id} ada di tab Setup`);
  }
  assert.equal((radar.match(/id="ks-auto-open-check"/g) || []).length, 1);
  assert.match(hud.COMPASS_HUD_HTML, /id="ks-hud-autopilot-btn"/);
});

test("kompas: sudut panah dihaluskan antar tick 20 Hz lewat jalur terpendek", () => {
  assert.equal(model.smoothAngleDeg(null, 90, 16), 90, "belum ada sudut: langsung ke target");
  assert.equal(model.smoothAngleDeg(0, 90, 1000), 90, "jeda frame panjang: lompat");
  const step = model.smoothAngleDeg(0, 90, 16);
  assert.ok(step > 0 && step < 90, "satu frame bergerak sebagian");
  let a = 0;
  for (let i = 0; i < 30; i++) a = model.smoothAngleDeg(a, 90, 16);
  assert.ok(Math.abs(a - 90) < 0.5, "setengah detik: sudah sampai");
  const wrapped = model.smoothAngleDeg(170, -170, 16);
  assert.ok(wrapped > 170 || wrapped < -170, "170 -> -170 lewat 180, bukan memutar 340");
  assert.equal(model.smoothAngleDeg(10, Number.NaN, 16), 10);
});
