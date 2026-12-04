// Telemetri futsal: atribusi tembakan saat snapshot terlambat, kunci tendangan setelah lepas, kredit tekel,
// drift jam, penjarangan frame, metadata masuk di tengah laga, dan percobaan ulang upload.
// Skenario diambil dari log server 3 Des 2026 (jeda perintah lepas → bola tampak lepas 210–490 ms).
import test from "node:test";
import assert from "node:assert/strict";
import { findMe, parseFutsalState } from "../src/features/futsal/snapshot.ts";
import {
  createMatchStats, formatDebugSummary, noteShotReleaseSent, recordKick, recordMatchTick, shotCalibration
} from "../src/features/futsal/stats.ts";
import {
  beginKick, createKickState, SHOT_IN_FLIGHT_MAX_MS, shotInFlight, stepActiveKick
} from "../src/features/futsal/control.ts";
import {
  buildMatchLogPayload, createMatchRecording, MAX_FRAMES, recordFrame, uploadRetryDelayMs
} from "../src/features/futsal/recorder.ts";

const rawState = (over = {}) => ({
  active: true,
  myId: 1,
  arahLayar: { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 },
  skor: [0, 0],
  sisa: 120,
  fase: "main",
  bola: { x: 0, z: 0, vx: 0, vz: 0, pemilik: -1, lindungT: 0 },
  pemain: [
    { id: 1, tim: 0, kiper: false, x: 14.5, z: 0.4, vx: 0, vz: 0, stamina: 0.9, huyungT: 0, jedaRebut: 0 },
    { id: 2, tim: 0, kiper: false, x: -6, z: 3, vx: 0, vz: 0, stamina: 1 },
    { id: 6, tim: 1, kiper: true, x: 19, z: 0, vx: 0, vz: 0, stamina: 1 },
    { id: 7, tim: 1, kiper: false, x: 5, z: 4, vx: 0, vz: 0, stamina: 1 }
  ],
  ...over
});
const at = (bola, over = {}) => parseFutsalState(rawState({ bola: { lindungT: 0, ...bola }, ...over }));
const owned = () => at({ x: 15, z: 0.4, vx: 3, vz: 0, pemilik: 1 });
const shotPlan = (chargeMs) => ({
  holdSec: chargeMs / 1000, chargeMs, targetZ: 1, speed: 20.4, spreadDeg: 3, goalProb: 0.9, keeperProb: 0.92,
  onTargetProb: 0.98, tackleRisk: 0, laneClear: true, guaranteed: false, releaseX: 16.5, releaseZ: 0.5,
  gkX: 19, gkZ: 0, distToGoal: 5
});
const shoot = (s, state, nowMs, chargeMs = 550) => recordKick(s, state, findMe(state), {
  role: "shoot", distToGoal: 5, shotType: "Top Corner", chargeMs, targetZ: 1, goalProb: 0.9, plan: shotPlan(chargeMs), jx: 1, jy: 0
}, nowMs);
const tick = (s, state, nowMs) => recordMatchTick(s, state, findMe(state), { nowMs, perfNow: nowMs });

test("futsal telemetri: bola yang baru tampak lepas setelah jeda snapshot tetap milik tembakan itu", () => {
  const s = createMatchStats(0);
  tick(s, owned(), 1000);
  shoot(s, owned(), 1000, 550);
  noteShotReleaseSent(s, 1550);
  // Snapshot masih menampilkan bola di kaki 250 ms setelah perintah lepas.
  tick(s, owned(), 1700);
  tick(s, owned(), 1790);
  assert.equal(s.shotsDetail[0].outcome, "charging");
  const gone = at({ x: 16.6, z: 0.5, vx: 20, vz: 1, pemilik: -1 });
  tick(s, gone, 1800);
  const goal = at({ x: 20.3, z: 0.9, vx: 0, vz: 0, pemilik: -1 }, { skor: [1, 0] });
  tick(s, goal, 2100);
  const d = s.shotsDetail[0];
  assert.deepEqual([d.outcome, d.release.holdActualMs, d.release.latencyMs, d.release.ballSpeed], ["goal", 800, 250, 20]);
  assert.equal(s.goals, 1);
  assert.equal(shotCalibration(s).releaseLatencySec, 0.25, "jeda diukur dari perintah lepas");
  assert.equal(formatDebugSummary(s).shooting.avgReleaseLatencyMs, 250);
});

test("futsal telemetri: tembakan baru sebelum bola tampak lepas = superseded, tidak dipakai menilai model", () => {
  const s = createMatchStats(0);
  tick(s, owned(), 1000);
  shoot(s, owned(), 1000, 550);
  noteShotReleaseSent(s, 1550);
  tick(s, owned(), 1700);
  shoot(s, owned(), 1730, 170);
  // Tembakan yang tombolnya tidak pernah dilepas (fase berganti) tetap no_release.
  tick(s, owned(), 1740);
  tick(s, at({ x: 15, z: 0.4, vx: 0, vz: 0, pemilik: -1 }, { fase: "keluar" }), 1800);
  assert.deepEqual(s.shotsDetail.map((d) => d.outcome), ["superseded", "no_release"]);
  const sum = formatDebugSummary(s).shooting;
  assert.deepEqual([sum.resolvedShots, sum.predictedGoals], [0, 0], "bukan tendangan nyata");
});

test("futsal telemetri: batas tunggu no_release dihitung dari perintah lepas", () => {
  const s = createMatchStats(0);
  tick(s, owned(), 1000);
  shoot(s, owned(), 1000, 780);
  noteShotReleaseSent(s, 1780);
  tick(s, owned(), 2900);
  assert.equal(s.shotsDetail[0].outcome, "charging", "masih dalam 1,2 s setelah lepas");
  tick(s, owned(), 3000);
  assert.equal(s.shotsDetail[0].outcome, "no_release");
});

test("futsal control: tendangan baru ditahan sampai bola tembakan sebelumnya tampak lepas", () => {
  const k = createKickState();
  const decision = { role: "shoot", actionLabel: "", moveX: 1, moveZ: 0, kencang: false, kick: "tembak", chargeMs: 260, targetX: 20, targetZ: 1 };
  beginKick(k, decision, { jx: 1, jy: 0 }, 0);
  assert.equal(shotInFlight(k, 1, 1, 100), false, "belum dilepas");
  const release = stepActiveKick(k, { x: 15, z: 0 }, null, 260);
  assert.equal(release.tendang, false);
  assert.equal(shotInFlight(k, 1, 1, 500), true, "bola masih tampak di kaki");
  assert.equal(shotInFlight(k, -1, 1, 520), false, "bola sudah lepas → kunci dibuka");
  assert.equal(shotInFlight(k, 1, 1, 540), false, "tidak terkunci lagi walau bola kembali");

  beginKick(k, decision, { jx: 1, jy: 0 }, 1000);
  stepActiveKick(k, { x: 15, z: 0 }, null, 1260);
  assert.equal(shotInFlight(k, 1, 1, 1260 + SHOT_IN_FLIGHT_MAX_MS + 1), false, "batas tunggu habis");

  const tackle = createKickState();
  beginKick(tackle, { ...decision, role: "tackle", kick: "oper", chargeMs: 120 }, { jx: 1, jy: 0 }, 0);
  stepActiveKick(tackle, { x: 15, z: 0 }, null, 120);
  assert.equal(shotInFlight(tackle, 1, 1, 200), false, "hanya tembakan yang dikunci");
});

test("futsal stats: tekel menang hanya dengan bukti kontak server, satu tekel satu kemenangan", () => {
  const oppBall = at({ x: 5, z: 4, vx: 0, vz: 0, pemilik: 7, sentuh: 7 });
  const tackle = (s, nowMs) => recordKick(s, oppBall, findMe(oppBall), { role: "tackle", chargeMs: 120, targetZ: 0, jx: 0, jy: 0 }, nowMs);

  // Rebut sukses: server melepas bola dengan sentuh = penekel.
  const won = createMatchStats(0);
  tick(won, oppBall, 1000);
  tackle(won, 1000);
  tick(won, at({ x: 5, z: 4, vx: 2.6, vz: 0, pemilik: -1, sentuh: 1 }), 1100);
  tick(won, oppBall, 1200);
  tick(won, at({ x: 5, z: 4, vx: 2.6, vz: 0, pemilik: -1, sentuh: 1 }), 1300);
  const sum = formatDebugSummary(won);
  assert.deepEqual([sum.tackles, sum.tacklesWon, sum.tackleWinPct], [1, 1, 100]);

  // Snapshot melewatkan fase lepas: bola langsung dari lawan ke kaki kita.
  const direct = createMatchStats(0);
  tick(direct, oppBall, 1000);
  tackle(direct, 1000);
  tick(direct, at({ x: 5, z: 4, vx: 1, vz: 0, pemilik: 1, sentuh: 1 }), 1150);
  assert.equal(formatDebugSummary(direct).tacklesWon, 1);

  // Tekel sukses yang langsung membuat bola keluar: snapshot pertama sudah berfase keluar.
  const out = createMatchStats(0);
  tick(out, oppBall, 1000);
  tackle(out, 1000);
  tick(out, at({ x: 5, z: 10.2, vx: 2.6, vz: 0, pemilik: -1, sentuh: 1 }, { fase: "keluar" }), 1150);
  assert.equal(formatDebugSummary(out).tacklesWon, 1);
});

test("futsal stats: operan lawan, terhuyung, restart, atau lewat batas waktu bukan tekel menang", () => {
  const oppBall = at({ x: 5, z: 4, vx: 0, vz: 0, pemilik: 7, sentuh: 7 });
  const tackle = (s, nowMs) => recordKick(s, oppBall, findMe(oppBall), { role: "tackle", chargeMs: 120, targetZ: 0, jx: 0, jy: 0 }, nowMs);

  // Lawan mengoper tepat sebelum kontak, lalu rekan memotong operan itu.
  const passed = createMatchStats(0);
  tick(passed, oppBall, 1000);
  tackle(passed, 1000);
  tick(passed, at({ x: 5, z: 4, vx: 9, vz: 0, pemilik: -1, sentuh: 7 }), 1100);
  tick(passed, at({ x: 5, z: 4, vx: 0, vz: 0, pemilik: 2, sentuh: 2 }), 1400);
  tick(passed, at({ x: 5, z: 4, vx: 0, vz: 0, pemilik: 1, sentuh: 1 }), 1600);
  assert.equal(formatDebugSummary(passed).tacklesWon, 0);

  // Operan lawan memantul dari kita (sentuh berganti tanpa ada yang menguasai bola).
  const bounced = createMatchStats(0);
  tick(bounced, oppBall, 1000);
  tackle(bounced, 1000);
  tick(bounced, at({ x: 5, z: 4, vx: 9, vz: 0, pemilik: -1, sentuh: 7 }), 1100);
  tick(bounced, at({ x: 5, z: 4, vx: -4, vz: 0, pemilik: -1, sentuh: 1 }), 1200);
  assert.equal(formatDebugSummary(bounced).tacklesWon, 0);

  // Terhuyung pada snapshot yang sama dengan bukti kontak: terhuyung didahulukan.
  const stunned = createMatchStats(0);
  tick(stunned, oppBall, 1000);
  tackle(stunned, 1000);
  const dizzy = at({ x: 5, z: 4, vx: 2.6, vz: 0, pemilik: -1, sentuh: 1 });
  dizzy.pemain[0].huyungT = 0.6;
  tick(stunned, dizzy, 1200);
  assert.equal(formatDebugSummary(stunned).tacklesWon, 0);

  // Bola keluar lalu restart: percobaan ditutup saat meninggalkan fase main.
  const restart = createMatchStats(0);
  tick(restart, oppBall, 1000);
  tackle(restart, 1000);
  // Snapshot keluar masih menampilkan lawan sebagai pemilik; restart memberi bola ke kita.
  tick(restart, at({ x: 5, z: 10.2, vx: 0, vz: 0, pemilik: 7, sentuh: 7 }, { fase: "keluar" }), 1050);
  tick(restart, at({ x: 5, z: 10, vx: 0, vz: 0, pemilik: 1, sentuh: 1 }), 1130);
  assert.equal(formatDebugSummary(restart).tacklesWon, 0);

  // Lewat batas waktu.
  const late = createMatchStats(0);
  tick(late, oppBall, 1000);
  tackle(late, 1000);
  tick(late, at({ x: 5, z: 4, vx: 2.6, vz: 0, pemilik: -1, sentuh: 1 }), 2500);
  assert.equal(formatDebugSummary(late).tacklesWon, 0);
});

test("futsal rekaman: kolom pemain mencatat rebutT, bukan jedaRebut yang tidak dikirim server", () => {
  const rec = createMatchRecording(0);
  const charging = at({ x: 5, z: 4, vx: 0, vz: 0, pemilik: 7 });
  charging.pemain[0].rebutT = 0.18;
  recordFrame(rec, charging, 100);
  const payload = buildMatchLogPayload("solo", createMatchStats(0), rec, charging, { extensionVersion: "9.9.9", tingkat: null, perTim: null, myId: 1 }, 100);
  const col = payload.meta.playerFields.indexOf("rebutT");
  assert.ok(col >= 0);
  assert.equal(payload.meta.playerFields.includes("jedaRebut"), false);
  const row = payload.frames.at(-1)[payload.frameFields.indexOf("pemain")].find((p) => p[0] === 1);
  assert.equal(row[col], 0.18);
});

test("futsal stats: drift jam dipatok ulang saat babak baru dan tick terputus", () => {
  const s = createMatchStats(0);
  let perf = 0;
  const step = (sisa, dt = 100) => {
    perf += dt;
    const st = at({ x: 0, z: 0, vx: 1, vz: 0, pemilik: -1 }, { sisa });
    recordMatchTick(s, st, findMe(st), { nowMs: perf, perfNow: perf });
  };
  step(300);
  for (let i = 1; i <= 10; i++) step(300 - i * 0.1);
  assert.ok(Math.abs(s.lastSisaDriftMs) < 1);
  step(300); // babak 2: sisa penuh lagi
  for (let i = 1; i <= 10; i++) step(300 - i * 0.1);
  assert.ok(Math.abs(s.lastSisaDriftMs) < 1, `babak baru tidak menghasilkan drift raksasa (${s.lastSisaDriftMs})`);
  step(290, 9000); // tab di latar 9 s
  for (let i = 1; i <= 10; i++) step(290 - i * 0.1);
  assert.ok(Math.abs(s.lastSisaDriftMs) < 1, `jeda tick panjang tidak menghasilkan drift (${s.lastSisaDriftMs})`);
});

test("futsal recorder: laga panjang dijarangkan, bukan dipotong; metadata awal rekaman", () => {
  const rec = createMatchRecording(0);
  const mid = parseFutsalState(rawState({ skor: [67, 6], sisa: 252.24 }));
  let t = 0;
  for (let i = 0; i < MAX_FRAMES; i++) recordFrame(rec, mid, (t += 100));
  assert.equal(rec.frames.length, MAX_FRAMES);
  recordFrame(rec, mid, (t += 100));
  assert.deepEqual([rec.frames.length, rec.frameIntervalMs, rec.thinned, rec.droppedFrames], [MAX_FRAMES / 2 + 1, 200, 1, 0]);
  recordFrame(rec, mid, (t += 100));
  assert.equal(rec.frames.length, MAX_FRAMES / 2 + 1, "interval kini 200 ms");
  recordFrame(rec, mid, (t += 100));
  assert.equal(rec.frames.length, MAX_FRAMES / 2 + 2);
  const lastDt = rec.frames.at(-1)[0];
  assert.equal(lastDt, t, "frame terakhir laga tetap ada");

  const payload = buildMatchLogPayload("solo", createMatchStats(0), rec, mid, { extensionVersion: "9.9.9", tingkat: "sulit", perTim: 4, myId: 1 }, t);
  assert.deepEqual(
    [payload.meta.frameIntervalMs, payload.meta.thinned, payload.meta.startFase, payload.meta.sisaAwal, payload.meta.skorAwal],
    [200, 1, "main", 252.2, [67, 6]]
  );
});

test("futsal recorder: upload dicoba ulang hanya untuk gangguan sementara", () => {
  assert.equal(uploadRetryDelayMs("Failed to fetch", 0), 5000);
  assert.equal(uploadRetryDelayMs("HTTP 502", 1), 20000);
  assert.equal(uploadRetryDelayMs("HTTP 429: Terlalu banyak upload", 0), 5000);
  assert.equal(uploadRetryDelayMs("HTTP 400: schemaVersion harus 2", 0), null);
  assert.equal(uploadRetryDelayMs("HTTP 413", 0), null);
  assert.equal(uploadRetryDelayMs("Log too large", 0), null);
  assert.equal(uploadRetryDelayMs("HTTP 503", 2), null, "maksimal dua kali ulang");
});
