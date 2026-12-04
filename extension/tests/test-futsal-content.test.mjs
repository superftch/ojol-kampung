// Content script futsal: validasi data tak tepercaya, statistik, penghalusan/tendangan, dan siklus hidup
// start()/stop() di vm dengan DOM tiruan.
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import {
  DEFAULT_SETTINGS, findMe, formatScoreLine, mergeSyncedSettings, parseFutsalMode, parseFutsalState, staminaLevel
} from "../src/features/futsal/snapshot.ts";
import {
  createMatchStats, debugSummaryLines, formatDebugSummary, recordJoystick, recordKick, recordMatchTick, buildTelemetryPayload,
  noteChargeAbort, noteKickSkipped, noteShotReaim, shotCalibration
} from "../src/features/futsal/stats.ts";
import {
  beginKick, createKickState, createSmoothState, smoothDecisionMove, stepActiveKick, tackleCooldownSec
} from "../src/features/futsal/control.ts";
import { radarPoint } from "../src/features/futsal/hud.ts";
import {
  buildMatchLogPayload, createMatchRecording, FRAME_FIELDS, MAX_EVENTS, MIN_FRAMES_TO_UPLOAD, recordEvent, recordFrame,
  shouldUploadMatch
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
    { id: 1, tim: 0, kiper: false, x: -2, z: 0, vx: 0, vz: 0, stamina: 0.9, huyungT: 0, jedaRebut: 0 },
    { id: 2, tim: 0, kiper: false, x: -6, z: 3, vx: 0, vz: 0, stamina: 1 },
    { id: 6, tim: 1, kiper: true, x: 19, z: 0, vx: 0, vz: 0, stamina: 1 }
  ],
  ...over
});

test("futsal snapshot: detail ks_futsal_state divalidasi sebelum dipakai", () => {
  assert.deepEqual(parseFutsalState(null), { active: false });
  assert.deepEqual(parseFutsalState("x"), { active: false });
  assert.deepEqual(parseFutsalState({ active: "yes" }), { active: false });

  const s = parseFutsalState(rawState());
  assert.equal(s.active, true);
  assert.equal(findMe(s).id, 1);
  assert.deepEqual(s.skor, [0, 0]);

  const bad = parseFutsalState({
    active: true, myId: "1", arahLayar: { kananX: "1" }, skor: ["<b>", 3, 9], sisa: Infinity, fase: 7,
    bola: { x: "0", z: 0 },
    pemain: [null, { id: 1, tim: 0, x: NaN, z: 0 }, { id: 3, tim: 1, x: 1, z: 2, vx: "fast", kiper: 1, extra: {} }]
  });
  assert.equal(bad.myId, -1, "myId tidak valid = menonton");
  assert.equal(bad.arahLayar, null);
  assert.deepEqual(bad.skor, [0, 3]);
  assert.equal(bad.sisa, null);
  assert.equal(bad.fase, undefined);
  assert.equal(bad.bola, null);
  assert.deepEqual(bad.pemain, [{ id: 3, tim: 1, x: 1, z: 2, kiper: true }]);
  assert.equal(parseFutsalState({ active: true, bola: { x: 1, z: 2 } }).bola.pemilik, -1);
});

test("futsal snapshot: mode & setelan sinkron divalidasi per kolom", () => {
  assert.equal(parseFutsalMode("team"), "team");
  assert.equal(parseFutsalMode("tim"), "solo");
  assert.equal(parseFutsalMode(null), "solo");

  const base = { ...DEFAULT_SETTINGS };
  assert.equal(mergeSyncedSettings(base, null), base);
  assert.deepEqual(mergeSyncedSettings(base, { mode: "radar", autoStart: 0, junk: 1 }), { mode: "radar", autoStart: false });
  assert.deepEqual(mergeSyncedSettings(base, { mode: "x" }), base);
  // R6.2A: kolom Bot Practice (perTim/tingkat) usang dan tidak pernah masuk setelan lagi.
  assert.deepEqual(mergeSyncedSettings(base, { perTim: 3, tingkat: "mudah" }), base);
});

test("futsal snapshot: baris skor & level stamina", () => {
  assert.equal(formatScoreLine({ skor: [2, 1], sisa: 125.7 }), "Score 2 - 1 · 2:05");
  assert.equal(formatScoreLine({ skor: [0, 0], sisa: null }), "Score 0 - 0 · 0:00");
  assert.deepEqual([10, 30, 49, 50].map(staminaLevel), ["crit", "warn", "warn", "ok"]);
});

test("futsal stats: tembakan, gol, stun, jitter, dan ringkasan lag", () => {
  const s = createMatchStats(0);
  const state = parseFutsalState(rawState());
  const me = findMe(state);
  assert.equal(recordMatchTick(s, state, me, { nowMs: 1000, perfNow: 0 }), false);
  recordMatchTick(s, state, me, { nowMs: 1016, perfNow: 100 });
  assert.equal(s.lagSpikes, 1);
  assert.equal(s.totalTicks, 2);

  recordKick(s, state, me, { role: "shoot", distToGoal: 8, shotType: "Lob", chargeMs: 300, targetZ: 1.234, jx: 0.5, jy: 0 }, 2000);
  assert.equal(s.shots, 1);
  assert.deepEqual(s.pendingShot, { list: "shotsDetail", index: 0, shooter: "me", firedAtMs: 2000, releasedAtMs: null, releaseSentAtMs: null });
  assert.equal(s.shotsDetail[0].outcome, "charging");
  assert.equal(s.shotsDetail[0].oppGkZ, 0);
  assert.equal(s.shotsDetail[0].targetZ, 1.23);

  const goal = parseFutsalState(rawState({ skor: [1, 0], pemain: rawState().pemain.map((p) => (p.id === 1 ? { ...p, huyungT: 0.5 } : p)) }));
  assert.equal(recordMatchTick(s, goal, findMe(goal), { nowMs: 3000, perfNow: 116 }), true, "stun baru");
  assert.equal(s.goals, 1);
  assert.equal(s.shotsDetail[0].outcome, "goal");
  assert.equal(s.pendingShot, null);

  recordKick(s, state, me, { role: "tackle", chargeMs: 0, targetZ: 0, jx: 0, jy: 0 }, 4000);
  recordKick(s, state, me, { role: "pass", chargeMs: 0, targetZ: 0, jx: 0, jy: 0 }, 4000);
  assert.deepEqual([s.tackles, s.passes, s.lastTackleAt], [1, 1, 4000]);

  recordJoystick(s, 0.9, 0);
  recordJoystick(s, -0.9, 0);
  assert.equal(s.jitterFlips, 1);

  const sum = formatDebugSummary(s);
  assert.equal(sum.skor, "1-0");
  assert.equal(sum.conversionPct, 100);
  assert.equal(sum.serverLag.maxTickMs, 100);
  assert.equal(debugSummaryLines(sum).length, 6);

  const payload = buildTelemetryPayload("solo", s, [{ t: 1, event: "x" }], goal);
  assert.equal(payload.latestState.pemain.length, 3);
  assert.equal(buildTelemetryPayload("solo", s, [], null).latestState, null);
});

test("futsal stats: tembakan sendiri dilacak dari charge, lepas, sampai outcome", () => {
  const withBall = (bola, extra = []) => parseFutsalState(rawState({
    bola: { lindungT: 0, ...bola },
    pemain: [...rawState().pemain.map((p) => (p.id === 1 ? { ...p, x: 14.5, z: 0.4 } : p)), ...extra]
  }));
  const opp = { id: 7, tim: 1, kiper: false, x: 16, z: 1.2, vx: -3, vz: 0, stamina: 1 };
  const plan = {
    holdSec: 0.44, chargeMs: 440, targetZ: -1.1, speed: 19.7, spreadDeg: 2.2, goalProb: 0.8, keeperProb: 0.95,
    onTargetProb: 0.97, tackleRisk: 0.15, laneClear: true, guaranteed: false, releaseX: 16.3, releaseZ: 0.1,
    gkX: 19, gkZ: 0.05, distToGoal: 5.5
  };

  // 1) Lepas normal → laju & arah bola nyata tercatat, lalu kiper menangkap.
  const s = createMatchStats(0);
  const owned = withBall({ x: 15, z: 0.4, vx: 3, vz: 0, pemilik: 1 }, [opp]);
  const me = findMe(owned);
  recordMatchTick(s, owned, me, { nowMs: 1000, perfNow: 0 });
  recordKick(s, owned, me, { role: "shoot", distToGoal: 5.5, shotType: "Top Corner", chargeMs: 440, targetZ: -1.1, goalProb: 0.8, plan, jx: 0.9, jy: 0 }, 1000);
  assert.equal(s.shotsDetail[0].plan.tackleRisk, 0.15);
  assert.equal(s.shotsDetail[0].start.nearestOpp[0].id, 7);
  noteShotReaim(s, -1.2, 0.83);
  assert.deepEqual([s.shotsDetail[0].reaims, s.shotsDetail[0].finalTargetZ, s.shotReaims], [1, -1.2, 1]);
  const released = withBall({ x: 16.4, z: 0.1, vx: 12, vz: -3, pemilik: -1 }, [opp]);
  recordMatchTick(s, released, findMe(released), { nowMs: 1460, perfNow: 16 });
  const flying = withBall({ x: 17.5, z: -0.2, vx: 18.5, vz: -4.2, pemilik: -1 }, [opp]);
  recordMatchTick(s, flying, findMe(flying), { nowMs: 1520, perfNow: 32 });
  const rel = s.shotsDetail[0].release;
  assert.equal(rel.holdActualMs, 460);
  assert.equal(rel.ballSpeed, 19);
  assert.ok(Math.abs(rel.projGoalZ - (-0.2 + (2.5 / 18.5) * -4.2)) < 0.01);
  assert.ok(Math.abs(rel.aimErrZ - (rel.projGoalZ + 1.2)) < 0.011);
  const saved = withBall({ x: 19, z: 0, vx: 0, vz: 0, pemilik: 6 }, [opp]);
  recordMatchTick(s, saved, findMe(saved), { nowMs: 1700, perfNow: 48 });
  assert.equal(s.shotsDetail[0].outcome, "gk_save");
  assert.equal(s.shotsDetail[0].resolveMs, 700);

  // 2) Bola direbut bek sebelum lepas → lost_in_charge (bukan "blocked").
  const s2 = createMatchStats(0);
  recordMatchTick(s2, owned, me, { nowMs: 1000, perfNow: 0 });
  recordKick(s2, owned, me, { role: "shoot", distToGoal: 5.5, shotType: "Top Corner", chargeMs: 440, targetZ: -1.1, goalProb: 0.8, plan, jx: 0.9, jy: 0 }, 1000);
  const stolen = withBall({ x: 15.6, z: 0.8, vx: -2, vz: 0, pemilik: 7 }, [opp]);
  recordMatchTick(s2, stolen, findMe(stolen), { nowMs: 1250, perfNow: 16 });
  assert.equal(s2.shotsDetail[0].outcome, "lost_in_charge");
  assert.equal(s2.shotsDetail[0].lostTo, 7);
  assert.equal(s2.shotsDetail[0].release, null);
  noteChargeAbort(s2);
  noteKickSkipped(s2, "stale");
  const sum = formatDebugSummary(s2);
  assert.deepEqual(sum.shooting.outcomes, { lost_in_charge: 1 });
  assert.deepEqual([sum.shooting.chargeAborts, sum.shooting.kicksSkipped.stale, sum.shooting.predictedGoals], [1, 1, 0.8]);
});

test("futsal stats: rebound ke rekan menutup tembakan sendiri, gol rekan tidak dihitung milik sendiri", () => {
  const at = (bola, mates = {}) => parseFutsalState(rawState({
    skor: mates.skor ?? [0, 0],
    bola: { lindungT: 0, ...bola },
    pemain: rawState().pemain.map((p) => (p.id === 1 ? { ...p, x: 14.5, z: 0.4 } : p.id === 2 ? { ...p, x: 16, z: -1 } : p))
  }));
  const s = createMatchStats(0);
  const owned = at({ x: 15, z: 0.4, vx: 0, vz: 0, pemilik: 1 });
  const me = findMe(owned);
  recordMatchTick(s, owned, me, { nowMs: 1000, perfNow: 0 });
  recordKick(s, owned, me, { role: "shoot", distToGoal: 5, shotType: "Quick Tap", chargeMs: 170, targetZ: 1, goalProb: 0.8, jx: 1, jy: 0 }, 1000);
  const released = at({ x: 16, z: 0.4, vx: 16, vz: 0.5, pemilik: -1 });
  recordMatchTick(s, released, findMe(released), { nowMs: 1340, perfNow: 16 });
  // Kiper menepis tanpa menangkap, rekan (id 2) menguasai bola lalu menembak dan gol.
  const mate = at({ x: 16, z: -1, vx: 0, vz: 0, pemilik: 2 });
  recordMatchTick(s, mate, findMe(mate), { nowMs: 1900, perfNow: 32 });
  assert.equal(s.shotsDetail[0].outcome, "team_recovered");
  assert.equal(s.pendingShot, null);
  const mateShot = at({ x: 16.3, z: -1, vx: 15, vz: 0.3, pemilik: -1 });
  recordMatchTick(s, mateShot, findMe(mateShot), { nowMs: 1950, perfNow: 48 });
  assert.equal(s.teammateShots, 1);
  const goal = at({ x: 20.3, z: -0.9, vx: 0, vz: 0, pemilik: -1 }, { skor: [1, 0] });
  recordMatchTick(s, goal, findMe(goal), { nowMs: 2200, perfNow: 64 });
  assert.deepEqual([s.goals, s.teammateGoals, s.teammateShotsDetail[0].outcome], [0, 1, "goal"]);
  assert.equal(formatDebugSummary(s).conversionPct, 0);

  // Tembakan baru saat tembakan lama belum selesai → yang lama ditutup, bukan tertinggal "pending".
  const s2 = createMatchStats(0);
  recordMatchTick(s2, owned, me, { nowMs: 1000, perfNow: 0 });
  recordKick(s2, owned, me, { role: "shoot", distToGoal: 5, shotType: "x", chargeMs: 170, targetZ: 1, goalProb: 0.5, jx: 1, jy: 0 }, 1000);
  recordMatchTick(s2, released, findMe(released), { nowMs: 1340, perfNow: 16 });
  recordKick(s2, owned, me, { role: "shoot", distToGoal: 5, shotType: "x", chargeMs: 170, targetZ: 1, goalProb: 0.5, jx: 1, jy: 0 }, 1500);
  assert.equal(s2.shotsDetail[0].outcome, "team_recovered");
  assert.equal(s2.shotsDetail[1].outcome, "charging");
});

test("futsal stats: bola dicolong saat lepas dicatat lost_in_charge, bukan blocked", () => {
  const opp = { id: 7, tim: 1, kiper: false, x: 15.8, z: 0.6, vx: 0, vz: 0, stamina: 1 };
  const at = (bola) => parseFutsalState(rawState({
    bola: { lindungT: 0, ...bola },
    pemain: [...rawState().pemain.map((p) => (p.id === 1 ? { ...p, x: 14.5, z: 0.4 } : p)), opp]
  }));
  const s = createMatchStats(0);
  const owned = at({ x: 15, z: 0.4, vx: 0, vz: 0, pemilik: 1 });
  const me = findMe(owned);
  recordMatchTick(s, owned, me, { nowMs: 1000, perfNow: 0 });
  recordKick(s, owned, me, { role: "shoot", distToGoal: 5, shotType: "Top Corner", chargeMs: 550, targetZ: -1, goalProb: 0.7, jx: 1, jy: 0 }, 1000);
  const loose = at({ x: 15.3, z: 0.5, vx: 2.5, vz: 0, pemilik: -1 });
  recordMatchTick(s, loose, findMe(loose), { nowMs: 1240, perfNow: 16 });
  const taken = at({ x: 15.6, z: 0.6, vx: 0, vz: 0, pemilik: 7 });
  recordMatchTick(s, taken, findMe(taken), { nowMs: 1400, perfNow: 32 });
  assert.deepEqual([s.shotsDetail[0].outcome, s.shotsDetail[0].lostTo], ["lost_in_charge", 7]);
});

test("futsal stats: kalibrasi online level kiper, peluang rebut, dan jeda lepas", () => {
  const s = createMatchStats(0);
  assert.deepEqual(shotCalibration(s).gkLevel, "sulit", "tanpa data: anggap kiper tersulit");
  const owned = parseFutsalState(rawState({ bola: { x: 15, z: 0, vx: 0, vz: 0, pemilik: 1, lindungT: 0 } }));
  const me = findMe(owned);
  const plan = {
    holdSec: 0.26, chargeMs: 260, targetZ: 1, speed: 16, spreadDeg: 2, goalProb: 0.5, keeperProb: 0.5,
    onTargetProb: 0.95, tackleRisk: 0.6, laneClear: true, guaranteed: false, releaseX: 16, releaseZ: 0.2,
    gkX: 19, gkZ: 0, distToGoal: 5
  };
  const model = { gkReactionSec: 0.25, tackleSuccessProb: 0.35, releaseLatencySec: 0.17, kpByLevel: { sulit: 0.3, sedang: 0.6, mudah: 0.95 } };
  let t = 1000;
  for (let i = 0; i < 4; i++) {
    recordMatchTick(s, owned, me, { nowMs: t, perfNow: t });
    recordKick(s, owned, me, { role: "shoot", distToGoal: 5, shotType: "x", chargeMs: 260, targetZ: 1, goalProb: 0.5, plan, model, jx: 1, jy: 0 }, t);
    const rel = parseFutsalState(rawState({ bola: { x: 16, z: 0.2, vx: 16, vz: 0.6, pemilik: -1, lindungT: 0 } }));
    recordMatchTick(s, rel, findMe(rel), { nowMs: t + 420, perfNow: t + 420 });
    const goal = parseFutsalState(rawState({ skor: [i + 1, 0], bola: { x: 20.3, z: 0.4, vx: 0, vz: 0, pemilik: -1, lindungT: 0 } }));
    recordMatchTick(s, goal, findMe(goal), { nowMs: t + 700, perfNow: t + 700 });
    owned.skor = [i + 1, 0];
    t += 5000;
  }
  const cal = shotCalibration(s);
  assert.equal(cal.gkLevel, "mudah", "gol beruntun pada tembakan yang hanya lolos dari kiper mudah");
  assert.equal(cal.releaseLatencySec, 0.16, "jeda lepas = waktu lepas nyata − rencana tahan");
  assert.ok(cal.tackleSuccessProb < 0.35, "tak pernah direbut walau risiko tinggi → peluang rebut diturunkan");
  assert.equal(formatDebugSummary(s).shooting.calibration.gkLevel, "mudah");
});

test("futsal recorder: frame 10 Hz saat main, event fase, batas, dan payload log laga", () => {
  const rec = createMatchRecording(1000);
  const siap = parseFutsalState(rawState({ fase: "siap" }));
  recordFrame(rec, siap, 1000);
  assert.equal(rec.frames.length, 0, "tidak ada frame di luar fase main");
  const main = parseFutsalState(rawState({ bola: { x: 1.234, z: -2, vx: 3, vz: 0, pemilik: 2, lindungT: 0 } }));
  recordFrame(rec, main, 1100);
  recordFrame(rec, main, 1150);
  recordFrame(rec, main, 1200);
  assert.equal(rec.frames.length, 2, "maksimal satu frame tiap 100 ms");
  const [frame] = rec.frames;
  assert.equal(frame.length, FRAME_FIELDS.length);
  assert.deepEqual(frame.slice(0, 9), [100, 120, 0, 0, 1.23, -2, 3, 0, 2]);
  assert.deepEqual(frame[9][0], [1, 0, 0, -2, 0, 0, 0, 0.9, 0, 0]);
  assert.deepEqual(rec.events.map((e) => [e.event, e.fase]), [["fase", "siap"], ["fase", "main"]]);

  for (let i = 0; i < MAX_EVENTS; i++) recordEvent(rec, { t: i, event: "x" });
  assert.equal(rec.events.length, MAX_EVENTS);
  assert.equal(rec.droppedEvents, 2);

  const stats = createMatchStats(1000);
  const payload = buildMatchLogPayload("solo", stats, rec, main, { extensionVersion: "9.9.9", tingkat: "sulit", perTim: 4, myId: 1 }, 5000);
  assert.equal(payload.schemaVersion, 2);
  assert.equal(payload.recentLogs, undefined, "event lengkap menggantikan recentLogs");
  assert.equal(payload.events.length, MAX_EVENTS);
  assert.equal(payload.frames.length, 2);
  assert.deepEqual(payload.frameFields, [...FRAME_FIELDS]);
  assert.equal(payload.meta.droppedEvents, 2);
  assert.equal(payload.meta.extensionVersion, "9.9.9");
  assert.equal(payload.summary.skor, "0-0");

  assert.equal(shouldUploadMatch(rec), false, "laga terlalu pendek");
  for (let i = 0; i < MIN_FRAMES_TO_UPLOAD; i++) recordFrame(rec, main, 2000 + i * 100);
  assert.equal(shouldUploadMatch(rec), true);
  rec.uploaded = true;
  assert.equal(shouldUploadMatch(rec), false, "satu laga satu kali unggah");
});

test("futsal control: penghalusan arah dan fase tahan/lepas tendangan", () => {
  const smooth = createSmoothState();
  const d = (over) => ({ role: "dribble", actionLabel: "", moveX: 1, moveZ: 0, kencang: false, kick: null, chargeMs: 0, targetX: 0, targetZ: 0, ...over });
  assert.deepEqual(smoothDecisionMove(smooth, d({})), { moveX: 1, moveZ: 0 });
  const blended = smoothDecisionMove(smooth, d({ role: "juke", moveX: 0, moveZ: 1 }));
  assert.deepEqual([blended.moveX, blended.moveZ].map((v) => Math.round(v * 10) / 10), [0.3, 0.7]);
  smoothDecisionMove(smooth, d({ role: "support", targetX: 4, targetZ: 2, sideSign: -1 }));
  assert.deepEqual([smooth.targetX, smooth.targetZ, smooth.lastSideSign], [4, 2, -1]);

  const kick = createKickState();
  const start = beginKick(kick, d({ role: "tackle", kick: "oper", chargeMs: 0 }), { jx: 0.2, jy: 0.1 }, 1000);
  assert.deepEqual(start, { action: "input", jx: 0.2, jy: 0.1, kencang: false, tendang: true, jenis: "oper" });
  assert.equal(kick.releaseAt, 1140, "charge bawaan 140 ms");
  assert.equal(stepActiveKick(kick, null, null, 1100).tendang, true);
  assert.deepEqual(stepActiveKick(kick, null, null, 1140), { action: "input", jx: 0.2, jy: 0.1, kencang: false, tendang: false, jenis: "oper" });
  assert.equal(kick.active, false);
  assert.equal(kick.cooldownUntil, 2090, "cooldown rebut 950 ms");
  assert.equal(tackleCooldownSec(kick, 1590), 0.5);
});

test("futsal hud: koordinat radar memetakan lapangan ke kanvas", () => {
  assert.deepEqual(radarPoint(-20, -10, 220, 114), { px: 6, py: 6 });
  assert.deepEqual(radarPoint(0, 0, 220, 114), { px: 110, py: 57 });
});

function fakeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  };
}

function fakeDom() {
  const removed = [];
  const appended = [];
  const ctx2d = new Proxy({}, { get: (t, p) => (p in t ? t[p] : () => {}), set: (t, p, v) => { t[p] = v; return true; } });
  const make = (tag) => {
    const sub = new Map();
    const el = {
      ...fakeTarget(),
      tagName: tag.toUpperCase(), id: "", className: "", style: {}, dataset: {}, attrs: {}, children: [], hidden: false,
      textContent: "", innerHTML: "", value: "", isConnected: true, offsetWidth: 280, offsetHeight: 200,
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      append(...c) { this.children.push(...c); },
      appendChild(c) { this.children.push(c); return c; },
      querySelector(sel) { if (!sub.has(sel)) sub.set(sel, make("span")); return sub.get(sel); },
      remove() { removed.push(this.id); },
      getContext: () => ctx2d,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 280, height: 200 })
    };
    return el;
  };
  const document = {
    ...fakeTarget(),
    body: { appendChild(c) { appended.push(c); return c; }, style: {} },
    documentElement: {},
    createElement: make,
    querySelector: () => null
  };
  return { document, removed, appended };
}

function fakeTimers() {
  let seq = 0;
  const live = new Map();
  return {
    live,
    setInterval: (fn, ms) => { live.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => live.delete(h),
    setTimeout: (fn, ms) => { live.set(++seq, { fn, ms, kind: "timeout" }); return seq; },
    clearTimeout: (h) => live.delete(h)
  };
}

function bootFutsal({ search = "" } = {}) {
  const timers = fakeTimers();
  const win = fakeTarget();
  const { document, removed, appended } = fakeDom();
  const cmds = [];
  const syncs = [];
  win.location = { search };
  win.dispatchEvent = (ev) => {
    if (ev.type === "ks_futsal_cmd") cmds.push(ev.detail);
    if (ev.type === "ks_futsal_debug_sync") syncs.push(ev.detail);
    for (const fn of [...(win.listeners.get(ev.type) ?? [])]) fn(ev);
    return true;
  };
  const chromeListeners = { message: new Set(), storage: new Set() };
  const stored = [];
  const store = new Map();
  let perf = 0;
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: win,
    document,
    URLSearchParams,
    HTMLElement: class {},
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    performance: { now: () => (perf += 16) },
    chrome: {
      runtime: {
        id: "ext",
        onMessage: { addListener: (fn) => chromeListeners.message.add(fn), removeListener: (fn) => chromeListeners.message.delete(fn) }
      },
      storage: {
        local: { get: (_k, cb) => cb({ ks_futsal_settings: { mode: "team", tingkat: "<x>" } }), set: (v) => { stored.push(v); } },
        onChanged: { addListener: (fn) => chromeListeners.storage.add(fn), removeListener: (fn) => chromeListeners.storage.delete(fn) }
      }
    },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    ...timers
  };
  const ns = runModule("features/futsal/content.ts", sandbox);
  const stop = ns.start({ presentation: "legacy" });
  const emit = (detail) => win.dispatchEvent({ type: "ks_futsal_state", detail });
  return { stop, ns, win, timers, removed, appended, cmds, syncs, chromeListeners, stored, store, emit };
}

test("futsal runtime: start() memasang listener, auto main dari state valid, stop() melepas semuanya", () => {
  // R6.2A: ?futsal_latihan=1 (pembuka Bot Practice yang dihapus) tidak lagi memulai bot apa pun.
  const h = bootFutsal({ search: "?futsal_latihan=1" });
  assert.equal(typeof h.stop, "function");
  assert.deepEqual([...h.win.listeners].filter(([, s]) => s.size).map(([t]) => t).sort(), ["keydown", "ks_futsal_state"]);
  assert.equal(h.chromeListeners.message.size, 0, "tanpa listener pesan KS_OPEN_FUTSAL_LATIHAN");
  assert.equal(h.chromeListeners.storage.size, 1);
  assert.deepEqual([...h.timers.live.values()].map((t) => t.ms), [], "tanpa loop pembuka Bot Practice");
  assert.equal(typeof h.win.__KS_FUTSAL_DEBUG?.getTelemetry, "function");
  assert.equal(h.store.get("ks_futsal_mode"), "team", "mode dari setelan tersinkron");

  // Detail rusak/palsu tidak melempar dan tidak menggerakkan pemain.
  h.emit("bukan objek");
  h.emit({ active: true, myId: 1, pemain: "x", bola: { x: "1" } });
  assert.equal(h.appended.length, 1, "HUD dibuat sekali");
  assert.ok(h.cmds.every((c) => c.action === "release"));

  h.emit(rawState());
  const input = h.cmds.filter((c) => c.action === "input");
  assert.ok(input.length >= 1, "auto start mengirim input");
  for (const c of input) assert.ok(Number.isFinite(c.jx) && Number.isFinite(c.jy));
  assert.ok(h.syncs.length >= 1, "log debug disinkronkan ke dunia halaman");
  // R6.2A: log laga tetap diunggah dengan skema sama; konfigurasi Bot Practice yang dihapus = null (tidak diketahui).
  const meta = h.win.__KS_FUTSAL_DEBUG.getMatchLog().meta;
  assert.deepEqual([meta.tingkat, meta.perTim], [null, null]);

  // Ganti mode lewat HUD menyimpan setelan (alur ks_futsal_state -> chrome.storage.local.set).
  const select = h.appended[0].children[1].children.find((c) => c.tagName === "SELECT");
  select.value = "radar";
  select.onchange();
  assert.deepEqual(JSON.parse(JSON.stringify(h.stored.at(-1))), { ks_futsal_settings: { mode: "radar", autoStart: true } });
  assert.equal(h.cmds.at(-1).action, "release", "mode radar mematikan auto");

  h.stop();
  assert.equal(h.win.count(), 0, "listener window dilepas");
  assert.equal(h.chromeListeners.message.size + h.chromeListeners.storage.size, 0, "listener chrome dilepas");
  assert.equal(h.timers.live.size, 0, "interval & timeout dilepas");
  assert.deepEqual(h.removed, ["ks-futsal-hud"], "HUD dicabut");
  assert.equal(h.win.__KS_FUTSAL_DEBUG, undefined);
  assert.equal(h.win.__KS_FUTSAL_CONTENT_INIT, undefined);
  h.stop();
});

test("futsal runtime: stop() saat auto aktif melepas joystick; start ganda diabaikan", () => {
  const h = bootFutsal();
  h.emit(rawState());
  assert.equal(h.cmds.at(-1).action, "input");
  assert.equal(typeof h.ns.start({ presentation: "legacy" }), "function", "start kedua no-op");
  assert.equal(h.win.listeners.get("ks_futsal_state").size, 1);
  h.stop();
  assert.equal(h.cmds.at(-1).action, "release");
});
