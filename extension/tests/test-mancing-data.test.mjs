// Penguraian data tak tepercaya untuk fitur mancing (respons API game, localStorage, detail event
// game-bridge): modul murni api/stats/catch-rules/profile & parseLobbyResponseData.
import test from "node:test";
import assert from "node:assert/strict";

const api = await import("../src/features/mancing/api.ts");
const stats = await import("../src/features/mancing/stats.ts");
const catchRules = await import("../src/features/mancing/catch-rules.ts");
const profile = await import("../src/features/mancing/profile.ts");
const lobbyRules = await import("../src/features/mancing/lobby-rules.ts");

test("api: helper dasar & pesan galat", () => {
  assert.equal(api.rec([1]), null);
  assert.equal(api.rec(null), null);
  assert.deepEqual(api.rec({ a: 1 }), { a: 1 });
  assert.equal(api.str(5), "5");
  assert.equal(api.str({}), "");
  assert.equal(api.num("12"), 12);
  assert.equal(api.num(" "), 0);
  assert.equal(api.num(Number.NaN, 7), 7);
  assert.equal(api.num(true, 3), 3);
  assert.equal(api.apiErrorMessage({ error: { message: "Kursi penuh" } }, 400), "Kursi penuh");
  assert.equal(api.apiErrorMessage({ message: "Ditolak" }, 403), "Ditolak");
  assert.equal(api.apiErrorMessage("<html>", 502), "HTTP 502");
  assert.equal(api.errorMessage(new Error("boom"), "x"), "boom");
  assert.equal(api.errorMessage({ message: "obj" }, "x"), "obj");
  assert.equal(api.errorMessage(42, "fallback"), "fallback");
});

test("api: nickname, daftar teman, data teman, cari teman, log kru", () => {
  assert.equal(api.parseMeNickname({ profile: { nickname: " Budi " } }), "Budi");
  assert.equal(api.parseMeNickname({ nama: "Ani" }), "Ani");
  assert.equal(api.parseMeNickname(null), "");

  assert.deepEqual(api.parseTemanList({ teman: [{ id: 1, nama: "Ani", online: 1 }, { nama: "tanpa id" }, null, "x"] }), [
    { id: "1", nama: "Ani", online: true, diLaut: false }
  ]);
  assert.deepEqual(api.parseTemanList({ teman: "bukan array" }), []);

  assert.deepEqual(api.parseTemanData({ incoming: [{ id: 3, nickname: "Cici" }, 5], outgoing: [{ nickname: "Dodi" }], friends: null }), {
    incoming: [{ id: "3", nickname: "Cici" }],
    outgoing: [{ nickname: "Dodi" }],
    friends: []
  });
  assert.equal(api.parseTemanData({ allowed: false }).allowed, false);
  assert.equal("allowed" in api.parseTemanData({ allowed: "no" }), false, "allowed hanya false bila eksplisit false");

  assert.deepEqual(api.parseFriendSearch({ results: [{ id: 9, nickname: "Eko", state: "none", plotId: 4 }, "x"] }), [
    { id: "9", nickname: "Eko", state: "none", plotId: 4 }
  ]);
  assert.deepEqual(api.parseKruLogEntries({ entries: [{ t: "1" }, "x", null] }), [{ t: "1" }]);
  assert.deepEqual(api.parseKruLogEntries(null), []);
});

test("stats: statistik harian tersimpan diurai per hari & migrasi Simpan", () => {
  assert.equal(stats.DAILY_STATS_KEY, "ks_mancing_daily_stats");
  assert.equal(stats.parseDailyStats(null, "2026-01-02"), null);
  assert.equal(stats.parseDailyStats("{rusak", "2026-01-02"), null);
  assert.equal(stats.parseDailyStats(JSON.stringify({ date: "2026-01-01", catches: 3 }), "2026-01-02"), null, "hari lain diabaikan");

  const parsed = stats.parseDailyStats(JSON.stringify({
    date: "2026-01-02", catches: 4, losses: "2", totalLoss: 1.234, totalProfit: 10, lastFish: "Kakap",
    history: [{ action: "Simpan", profit: 2.5, isLoss: true }, "rusak", { action: "Jual", profit: 3 }]
  }), "2026-01-02");
  assert.equal(parsed.migrated, true);
  assert.equal(parsed.stats.catches, 4);
  assert.equal("losses" in parsed.stats, false, "angka bertipe salah tidak ditimpa");
  assert.equal(parsed.stats.totalProfit, 7.5);
  assert.deepEqual(parsed.stats.history, [{ action: "Simpan", profit: 0, isLoss: false }, { action: "Jual", profit: 3 }]);

  const legacy = stats.parseDailyStats(JSON.stringify({ date: "2026-01-02", lastFish: "Tongkol" }), "2026-01-02");
  assert.equal(legacy.migrated, false);
  assert.deepEqual(legacy.stats.history, [{ text: "Tongkol" }]);
});

test("catch-rules: notifikasi game & klasifikasi kehilangan umpan", () => {
  assert.equal(catchRules.noticeHintFromText("Yah, TALINYA PUTUS!"), "putus");
  assert.equal(catchRules.noticeHintFromText("Tali terlalu kendur"), "kendur");
  assert.equal(catchRules.noticeHintFromText("Kamu terlambat menyentak"), "telat_sentak");
  assert.equal(catchRules.noticeHintFromText("ikannya sudah lepas"), "lepas_cek");
  assert.equal(catchRules.noticeHintFromText("lepas di saat terakhir"), "lepas_server");
  assert.equal(catchRules.noticeHintFromText("Umpan habis dimakan"), "dimakan");
  assert.equal(catchRules.noticeHintFromText("lainnya"), "");

  const base = { reason: "dimakan", noticeHint: "", source: "", berhasil: undefined, hiddenHint: false, message: "" };
  const cls = (over) => catchRules.classifyBaitLoss({ ...base, ...over });
  assert.deepEqual(cls({ reason: "putus" }), { name: "Line snapped", action: "Putus" });
  assert.deepEqual(cls({ noticeHint: "kendur" }), { name: "Fish escaped (slack line)", action: "Lepas" });
  assert.deepEqual(cls({ noticeHint: "telat_sentak", hiddenHint: true }), { name: "Fish escaped (tab asleep)", action: "Lepas" });
  assert.deepEqual(cls({ reason: "telat" }), { name: "Fish escaped (late Sentak)", action: "Lepas" });
  assert.deepEqual(cls({ source: "cek", reason: "lain" }), { name: "Fish escaped (late check)", action: "Lepas" });
  assert.deepEqual(cls({ source: "cek", reason: "dimakan" }), { name: "Umpan eaten", action: "Dimakan" }, "cek + dimakan tetap Dimakan");
  assert.deepEqual(cls({ source: "tarik", berhasil: true }), { name: "Fish escaped (server)", action: "Lepas" });
  assert.deepEqual(cls({ reason: "gagal" }), { name: "Fish escaped", action: "Lepas" });
  assert.deepEqual(cls({ reason: "batal" }), { name: "Hook pulled in", action: "Batal" });
  assert.deepEqual(cls({ message: "Umpan dicuri kepiting" }), { name: "Umpan dicuri kepiting", action: "Dimakan" });
  assert.deepEqual(cls({ message: "x".repeat(29) }), { name: "Umpan eaten", action: "Dimakan" });
  assert.deepEqual(cls({ reason: "" }), { name: "Umpan eaten", action: "Dimakan" }, "alasan kosong = dimakan");
});

test("catch-rules: detail event bait_lost & cast_started divalidasi", () => {
  assert.deepEqual(catchRules.parseBaitLostDetail(null), { id: "", reason: "dimakan", message: "", umpan: "", source: "", berhasil: undefined });
  assert.deepEqual(catchRules.parseBaitLostDetail({ id: 7, reason: "putus", message: { x: 1 }, umpan: "umpan-cumi", source: "tarik", berhasil: "ya" }), {
    id: "7", reason: "putus", message: "", umpan: "umpan-cumi", source: "tarik", berhasil: undefined
  });
  assert.deepEqual(catchRules.parseCastStartedDetail({ umpan: "cacing", kail: 2, lain: 1 }), { umpan: "cacing", kail: 2 });
  assert.deepEqual(catchRules.parseCastStartedDetail([1]), { umpan: undefined, kail: undefined });
});

test("profile: GET /api/pancing diurai ke profil bertipe", () => {
  const prev = profile.createPancingProfile();
  assert.equal(prev.tasMaks, 20);
  assert.equal(prev.joranId, "joran-bambu");
  assert.equal(profile.parsePancingResponse(null, prev, null), null);

  const snap = profile.parsePancingResponse({
    hariIni: { lempar: "12", dapat: 5 },
    jual: { hariIni: 3, maks: "bukan angka" },
    tas: { ikan: 2, maks: 25, isi: [{ lemparId: "L1", gram: 900, hargaMilli: 1200, nama: "Kakap" }, "x"] },
    saldoMilli: 12500,
    kapal: { daftar: [{ id: "jukung" }, { id: "nelayan", nama: "Kapal Nelayan", dipakai: true, joran: 2, lampu: true }], lepasM: 40 },
    jaring: { sisa: 2, harian: 3 },
    umpan: [{ id: "umpan-cumi", nama: "Potongan Cumi", stok: 4, hargaMilli: 300 }, { id: 5, stok: "9" }],
    joran: [{ id: "joran-tonda", nama: "Joran Tonda", punya: true }, { id: "joran-samudra", nama: "Joran Samudra", punya: true }],
    titik: [{ id: "a", x: 10, z: -100, kaya: 0.8 }, { x: "1", z: 2 }]
  }, prev, "joran-samudra");
  const p = snap.profile;
  assert.equal(p.lempar, 12);
  assert.equal(p.dapat, 5);
  assert.equal(p.jualMaks, 30, "maks tidak valid -> default 30");
  assert.equal(p.tasMaks, 25);
  assert.deepEqual(p.tasIsi, [{ lemparId: "L1", gram: 900, hargaMilli: 1200, nama: "Kakap" }]);
  assert.equal(p.saldoKoin, 12.5);
  assert.equal(p.kapalNama, "Kapal Nelayan");
  assert.equal(p.kapalId, "nelayan");
  assert.equal(p.lepasM, 40);
  assert.equal(p.hasLampu, true);
  assert.equal(p.joranMaks, 2);
  assert.equal(p.hasJaring, true);
  assert.equal(p.jaringSisa, 2);
  assert.deepEqual(p.umpanList, [{ id: "umpan-cumi", nama: "Potongan Cumi", hargaMilli: 300, stok: 4 }, {}]);
  assert.equal(p.joranId, "joran-samudra", "joran tersimpan dipakai bila dimiliki & server tidak menyebut joran aktif");
  assert.equal(p.joranNama, "Joran Samudra");
  assert.deepEqual(snap.titik, [{ id: "a", x: 10, z: -100, kaya: 0.8 }]);

  const dipakai = profile.parsePancingResponse({ joranDipakai: "joran-karang", joran: [{ id: "joran-karang", nama: "Joran Karang" }] }, prev, null);
  assert.equal(dipakai.profile.joranId, "joran-karang");
  assert.equal(dipakai.profile.joranNama, "Joran Karang");
  assert.equal(dipakai.titik, null);
  assert.equal(dipakai.profile.hasJaring, false);
});

test("profile: telemetri kapal realtime digabung tanpa menerima tipe salah", () => {
  const ship = profile.createLiveShip();
  assert.equal(profile.mergeShipUpdate(ship, "x", 1), null);

  const a = profile.mergeShipUpdate(ship, {
    x: 5, z: -80, h: 1, laju: 2, hasSetInput: true, hasIkanAnim: 1,
    titik: [{ x: 1, z: -50 }], others: [{ id: 2, name: "Ani", x: 3, z: -70 }, { nama: "rusak", x: "1", z: 0 }]
  }, 100);
  assert.equal(a.hasCoords, true);
  assert.equal(a.ship.synced, true);
  assert.equal(a.ship.lastUpdate, 100);
  assert.equal(a.ship.hasIkanAnim, true);
  assert.deepEqual(a.ship.others, [{ id: "2", nama: "Ani", x: 3, z: -70 }]);
  assert.deepEqual(a.ship.titik, [{ x: 1, z: -50 }]);

  const b = profile.mergeShipUpdate(a.ship, { x: "9", laju: null, hasSetInput: "ya" }, 200);
  assert.equal(b.hasCoords, false);
  assert.equal(b.ship.x, 5, "x bertipe salah mempertahankan nilai lama");
  assert.equal(b.ship.laju, 2);
  assert.equal(b.ship.hasSetInput, true);
  assert.equal(b.ship.synced, true, "sinkron tetap setelah pernah menerima koordinat");
  assert.equal(b.ship.titik, a.ship.titik, "titik tanpa field baru tidak diganti");
});

test("lobby-rules: data hasil WebSocket/REST lobby divalidasi per field", () => {
  assert.equal(lobbyRules.parseLobbyResponseData(null), null);
  assert.equal(lobbyRules.parseLobbyResponseData([1]), null);
  assert.deepEqual(lobbyRules.parseLobbyResponseData({ code: "A1", hostToken: 5, lobby: [1], detail: "ok", extra: 1 }), {
    code: "A1", detail: "ok", extra: 1
  });
  const withLobby = lobbyRules.parseLobbyResponseData({ lobby: { code: "B2" }, memberToken: "t" });
  assert.deepEqual(withLobby, { lobby: { code: "B2" }, memberToken: "t" });
});
