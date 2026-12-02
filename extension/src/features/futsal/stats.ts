// KampungSebelah - Futsal: statistik pertandingan & telemetri debug (murni, tanpa DOM/chrome).
// Waktu (Date.now / performance.now) disuntikkan pemanggil agar bisa diuji.
import { FIELD, type Player } from "./engine.ts";
import type { FutsalLiveState } from "./snapshot.ts";

export const round1 = (v: unknown): number => Math.round((Number(v) || 0) * 10) / 10;
export const round2 = (v: unknown): number => Math.round((Number(v) || 0) * 100) / 100;

export interface ShotDetail {
  sisa: number | null;
  x: number | null;
  z: number | null;
  distToGoal: number;
  shotType: string;
  chargeMs: number;
  targetZ: number;
  /** Peluang gol perkiraan planShot saat menembak (null bila tidak ada). */
  goalProb: number | null;
  oppGkZ: number | null;
  jx: number;
  jy: number;
  outcome: string;
  tickMs: number;
  staleMs: number;
}

export interface TeammateShotDetail {
  sisa: number | null;
  shooterId: number;
  x: number;
  z: number;
  distToGoal: number;
  ballSpeed: number;
  projGoalZ: number;
  oppGkZ: number | null;
  oppGkVz: number | null;
  outcome: string;
  tickMs: number;
  staleMs: number;
}

export interface PendingShot {
  list: "shotsDetail" | "teammateShotsDetail";
  index: number;
  shooter: "me" | "teammate";
  firedAtMs: number;
}

export interface MatchStats {
  startedAt: number;
  myTeam: number;
  skor: number[];
  shots: number;
  goals: number;
  gkSaves: number;
  passes: number;
  shotDistSum: number;
  shotMinDist: number | null;
  shotMaxDist: number | null;
  shotTypes: Record<string, number>;
  shotsDetail: ShotDetail[];
  teammateShots: number;
  teammateGoals: number;
  teammateGkSaves: number;
  teammateShotsDetail: TeammateShotDetail[];
  pendingShot: PendingShot | null;
  roleCounts: Record<string, number>;
  jitterFlips: number;
  prevJoyX: number | null;
  prevJoyY: number | null;
  tackles: number;
  tacklesWon: number;
  stuns: number;
  jukes: number;
  possessionTicks: number;
  totalTicks: number;
  lastShotAt: number;
  lastTackleAt: number;
  prevHuyung: number;
  prevSkor: number[];
  prevGkHold: boolean;
  prevPemilik: number;
  shownAfterMatch: boolean;
  prevTickAt: number | null;
  tickGapSumMs: number;
  tickGapCount: number;
  tickGapMaxMs: number;
  tickGapSamples: number[];
  lagSpikes: number;
  severeLagSpikes: number;
  staleTicks: number;
  staleStreakMs: number;
  maxStaleMs: number;
  prevMeX: number | null;
  prevMeZ: number | null;
  prevBolaX: number | null;
  prevBolaZ: number | null;
  mainWallMs: number;
  mainStartSisa: number | null;
  lastSisaDriftMs: number;
  lastTickGapMs: number;
  lastStaleMs: number;
}

export function createMatchStats(nowMs: number): MatchStats {
  return {
    startedAt: nowMs,
    myTeam: 0,
    skor: [0, 0],
    shots: 0,
    goals: 0,
    gkSaves: 0,
    passes: 0,
    shotDistSum: 0,
    shotMinDist: null,
    shotMaxDist: null,
    shotTypes: {},
    shotsDetail: [],
    teammateShots: 0,
    teammateGoals: 0,
    teammateGkSaves: 0,
    teammateShotsDetail: [],
    pendingShot: null,
    roleCounts: {},
    jitterFlips: 0,
    prevJoyX: null,
    prevJoyY: null,
    tackles: 0,
    tacklesWon: 0,
    stuns: 0,
    jukes: 0,
    possessionTicks: 0,
    totalTicks: 0,
    lastShotAt: 0,
    lastTackleAt: 0,
    prevHuyung: 0,
    prevSkor: [0, 0],
    prevGkHold: false,
    prevPemilik: -1,
    shownAfterMatch: false,
    prevTickAt: null,
    tickGapSumMs: 0,
    tickGapCount: 0,
    tickGapMaxMs: 0,
    tickGapSamples: [],
    lagSpikes: 0,
    severeLagSpikes: 0,
    staleTicks: 0,
    staleStreakMs: 0,
    maxStaleMs: 0,
    prevMeX: null,
    prevMeZ: null,
    prevBolaX: null,
    prevBolaZ: null,
    mainWallMs: 0,
    mainStartSisa: null,
    lastSisaDriftMs: 0,
    lastTickGapMs: 0,
    lastStaleMs: 0
  };
}

export interface DebugSummary {
  skor: string;
  shots: number;
  goals: number;
  conversionPct: number;
  gkSaves: number;
  teammateShots: number;
  teammateGoals: number;
  teammateConversionPct: number;
  teammateGkSaves: number;
  passes: number;
  avgShotDistM: number | null;
  shotRangeM: string | null;
  shotTypes: Record<string, number>;
  tackles: number;
  tacklesWon: number;
  tackleWinPct: number;
  stuns: number;
  jukes: number;
  jitterFlips: number;
  roleCounts: Record<string, number>;
  possessionPct: number;
  serverLag: {
    avgTickMs: number;
    p95TickMs: number;
    maxTickMs: number;
    lagSpikes75ms: number;
    severeSpikes150ms: number;
    staleTicks: number;
    maxStaleMs: number;
    clockDriftMs: number;
  };
}

export function formatDebugSummary(s: MatchStats): DebugSummary {
  const avgDist = s.shots > 0 ? (s.shotDistSum / s.shots).toFixed(1) : "-";
  const possPct = s.totalTicks > 0 ? Math.round((s.possessionTicks / s.totalTicks) * 100) : 0;
  const convPct = s.shots > 0 ? Math.round((s.goals / s.shots) * 100) : 0;
  const tmConvPct = s.teammateShots > 0 ? Math.round((s.teammateGoals / s.teammateShots) * 100) : 0;
  const tacklePct = s.tackles > 0 ? Math.round((s.tacklesWon / s.tackles) * 100) : 0;
  let p95GapMs = 0;
  if (s.tickGapSamples.length > 0) {
    const sorted = s.tickGapSamples.slice().sort((a, b) => a - b);
    p95GapMs = Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0);
  }
  const avgGapMs = s.tickGapCount > 0 ? Math.round((s.tickGapSumMs / s.tickGapCount) * 10) / 10 : 0;
  return {
    skor: `${s.skor[0]}-${s.skor[1]}`,
    shots: s.shots,
    goals: s.goals,
    conversionPct: convPct,
    gkSaves: s.gkSaves,
    teammateShots: s.teammateShots,
    teammateGoals: s.teammateGoals,
    teammateConversionPct: tmConvPct,
    teammateGkSaves: s.teammateGkSaves,
    passes: s.passes,
    avgShotDistM: avgDist === "-" ? null : Number(avgDist),
    shotRangeM: s.shots > 0 ? `${s.shotMinDist}..${s.shotMaxDist}` : null,
    shotTypes: s.shotTypes,
    tackles: s.tackles,
    tacklesWon: s.tacklesWon,
    tackleWinPct: tacklePct,
    stuns: s.stuns,
    jukes: s.jukes,
    jitterFlips: s.jitterFlips,
    roleCounts: s.roleCounts,
    possessionPct: possPct,
    serverLag: {
      avgTickMs: avgGapMs,
      p95TickMs: p95GapMs,
      maxTickMs: Math.round(s.tickGapMaxMs),
      lagSpikes75ms: s.lagSpikes,
      severeSpikes150ms: s.severeLagSpikes,
      staleTicks: s.staleTicks,
      maxStaleMs: Math.round(s.maxStaleMs),
      clockDriftMs: Math.round(s.lastSisaDriftMs)
    }
  };
}

/** Baris teks kotak debug pasca-pertandingan di HUD. */
export function debugSummaryLines(sum: DebugSummary): string[] {
  return [
    `Skor: ${sum.skor} | Penguasaan: ${sum.possessionPct}%`,
    `Shoot: ${sum.shots} (Gol: ${sum.goals} / ${sum.conversionPct}%, Tepis: ${sum.gkSaves})`,
    `Jarak Shoot: rata2 ${sum.avgShotDistM ?? "-"}m (${sum.shotRangeM ?? "-"})`,
    `Tekel: ${sum.tacklesWon}/${sum.tackles} (${sum.tackleWinPct}%) | Stun: ${sum.stuns} | Gocek: ${sum.jukes}`,
    `Lag: avg ${sum.serverLag.avgTickMs}ms (p95 ${sum.serverLag.p95TickMs}ms, max ${sum.serverLag.maxTickMs}ms) | Spike: ${sum.serverLag.lagSpikes75ms} | Stale: ${sum.serverLag.staleTicks}`
  ];
}

function pendingEntry(s: MatchStats, pending: PendingShot): ShotDetail | TeammateShotDetail | undefined {
  return pending.list === "shotsDetail" ? s.shotsDetail[pending.index] : s.teammateShotsDetail[pending.index];
}

export interface StatsClock {
  /** Date.now() */
  nowMs: number;
  /** performance.now() */
  perfNow: number;
}

/**
 * Perbarui statistik dari satu state pertandingan (pemain sendiri dan bola ada).
 * Mengembalikan true bila pemain baru saja terkena stun (untuk log debug).
 */
export function recordMatchTick(s: MatchStats, state: FutsalLiveState, me: Player, clock: StatsClock): boolean {
  const bola = state.bola;
  if (!bola) return false;
  const { nowMs } = clock;
  s.myTeam = me.tim;
  s.skor = [...state.skor];

  if (state.fase === "main") {
    s.totalTicks++;
    if (bola.pemilik === me.id) s.possessionTicks++;

    const tickPerfNow = clock.perfNow;
    if (s.prevTickAt !== null) {
      const dtMs = tickPerfNow - s.prevTickAt;
      s.lastTickGapMs = Math.round(dtMs);
      s.tickGapSumMs += dtMs;
      s.tickGapCount++;
      if (dtMs > s.tickGapMaxMs) s.tickGapMaxMs = dtMs;
      s.tickGapSamples.push(dtMs);
      if (s.tickGapSamples.length > 600) s.tickGapSamples.shift();
      if (dtMs > 75) s.lagSpikes++;
      if (dtMs > 150) s.severeLagSpikes++;
      if (dtMs < 500) s.mainWallMs += dtMs;

      const moving = Math.hypot(me.vx || 0, me.vz || 0) > 0.5 || Math.hypot(bola.vx || 0, bola.vz || 0) > 0.5;
      const samePos =
        s.prevMeX !== null && s.prevMeZ !== null && s.prevBolaX !== null && s.prevBolaZ !== null &&
        Math.abs(me.x - s.prevMeX) < 1e-4 &&
        Math.abs(me.z - s.prevMeZ) < 1e-4 &&
        Math.abs(bola.x - s.prevBolaX) < 1e-4 &&
        Math.abs(bola.z - s.prevBolaZ) < 1e-4;
      if (moving && samePos) {
        s.staleTicks++;
        s.staleStreakMs += dtMs;
        if (s.staleStreakMs > s.maxStaleMs) s.maxStaleMs = s.staleStreakMs;
        s.lastStaleMs = Math.round(s.staleStreakMs);
      } else {
        s.staleStreakMs = 0;
        s.lastStaleMs = 0;
      }
    }
    s.prevTickAt = tickPerfNow;
    s.prevMeX = me.x;
    s.prevMeZ = me.z;
    s.prevBolaX = bola.x;
    s.prevBolaZ = bola.z;

    if (state.sisa !== null) {
      if (s.mainStartSisa === null) {
        s.mainStartSisa = state.sisa;
      } else {
        const gameElapsedMs = (s.mainStartSisa - state.sisa) * 1000;
        s.lastSisaDriftMs = s.mainWallMs - gameElapsedMs;
      }
    }
  } else {
    s.prevTickAt = null;
    s.staleStreakMs = 0;
  }

  let stunned = false;
  if ((me.huyungT || 0) > 0 && s.prevHuyung <= 0) {
    s.stuns++;
    stunned = true;
  }
  s.prevHuyung = me.huyungT || 0;

  if ((s.skor[me.tim] || 0) > (s.prevSkor[me.tim] || 0)) {
    if (nowMs - s.lastShotAt < 4500) s.goals++;
    if (s.pendingShot) {
      const pEntry = pendingEntry(s, s.pendingShot);
      if (pEntry) pEntry.outcome = "goal";
      if (s.pendingShot.shooter === "teammate" && nowMs - s.pendingShot.firedAtMs < 4500) s.teammateGoals++;
      s.pendingShot = null;
    }
  }
  s.prevSkor = [...s.skor];

  const owner = bola.pemilik >= 0 ? state.pemain.find((p) => p.id === bola.pemilik) : undefined;
  const gkHold = Boolean(owner && owner.kiper && owner.tim !== me.tim);
  if (gkHold && !s.prevGkHold) {
    if (nowMs - s.lastShotAt < 3500) s.gkSaves++;
    if (s.pendingShot) {
      const pEntry = pendingEntry(s, s.pendingShot);
      if (pEntry) pEntry.outcome = "gk_save";
      if (s.pendingShot.shooter === "teammate" && nowMs - s.pendingShot.firedAtMs < 3500) s.teammateGkSaves++;
      s.pendingShot = null;
    }
  }
  s.prevGkHold = gkHold;

  const prevPemilik = s.prevPemilik;
  const prevOwnerObj = prevPemilik >= 0 ? state.pemain.find((p) => p.id === prevPemilik) : undefined;
  const wasOppOwner = Boolean(prevOwnerObj && prevOwnerObj.tim !== me.tim);
  if (wasOppOwner && (bola.pemilik === -1 || bola.pemilik === me.id) && nowMs - s.lastTackleAt < 700) {
    s.tacklesWon++;
  }

  // Deteksi tembakan rekan setim & resolve outcome shot yang sedang terbang
  if (
    state.fase === "main" &&
    prevOwnerObj &&
    prevOwnerObj.tim === me.tim &&
    prevOwnerObj.id !== me.id &&
    !prevOwnerObj.kiper &&
    bola.pemilik === -1
  ) {
    const oppGoalX = me.tim === 0 ? FIELD.halfLength : -FIELD.halfLength;
    const bVx = bola.vx || 0;
    const bVz = bola.vz || 0;
    const ballSpeed = Math.hypot(bVx, bVz);
    const towardsGoal = (oppGoalX - bola.x) * bVx > 0;
    const distGoalTm = Math.hypot(oppGoalX - prevOwnerObj.x, 0 - prevOwnerObj.z);
    const projZ = Math.abs(bVx) > 0.5 ? bola.z + ((oppGoalX - bola.x) / bVx) * bVz : 99;
    if (towardsGoal && ballSpeed >= 9.5 && distGoalTm <= 14.5 && Math.abs(projZ) <= 3.2) {
      const oppGkTm = state.pemain.find((p) => p.tim !== me.tim && p.kiper);
      s.teammateShots++;
      s.teammateShotsDetail.push({
        sisa: state.sisa !== null ? round1(state.sisa) : null,
        shooterId: prevOwnerObj.id,
        x: round2(prevOwnerObj.x),
        z: round2(prevOwnerObj.z),
        distToGoal: round1(distGoalTm),
        ballSpeed: round1(ballSpeed),
        projGoalZ: round2(projZ),
        oppGkZ: oppGkTm ? round2(oppGkTm.z) : null,
        oppGkVz: oppGkTm ? round2(oppGkTm.vz) : null,
        outcome: "pending",
        tickMs: s.lastTickGapMs,
        staleMs: s.lastStaleMs
      });
      if (s.teammateShotsDetail.length > 60) s.teammateShotsDetail.shift();
      s.pendingShot = { list: "teammateShotsDetail", index: s.teammateShotsDetail.length - 1, shooter: "teammate", firedAtMs: nowMs };
    }
  }

  if (s.pendingShot) {
    const pEntry = pendingEntry(s, s.pendingShot);
    const elapsedShot = nowMs - s.pendingShot.firedAtMs;
    if (owner && owner.tim !== me.tim && !owner.kiper && elapsedShot > 180) {
      if (pEntry) pEntry.outcome = "blocked";
      s.pendingShot = null;
    } else if (elapsedShot > 3200 || state.fase !== "main") {
      if (pEntry && pEntry.outcome === "pending") pEntry.outcome = "miss";
      s.pendingShot = null;
    }
  }

  s.prevPemilik = bola.pemilik;
  return stunned;
}

export interface KickRecord {
  role: string;
  distToGoal: number | undefined;
  shotType: string | undefined;
  chargeMs: number;
  targetZ: number;
  goalProb?: number | undefined;
  jx: number;
  jy: number;
}

/** Catat awal tendangan (tembak/oper/rebut) yang baru dilepas HUD. */
export function recordKick(s: MatchStats, state: FutsalLiveState, me: Player | undefined, kick: KickRecord, nowMs: number): void {
  if (kick.role === "shoot") {
    s.shots++;
    s.lastShotAt = nowMs;
    const d = kick.distToGoal || 0;
    s.shotDistSum += d;
    s.shotMinDist = s.shotMinDist === null ? d : Math.min(s.shotMinDist, d);
    s.shotMaxDist = s.shotMaxDist === null ? d : Math.max(s.shotMaxDist, d);
    const st = kick.shotType || "Unknown";
    s.shotTypes[st] = (s.shotTypes[st] || 0) + 1;
    const oppGk = me ? state.pemain.find((p) => p.tim !== me.tim && p.kiper) : undefined;
    s.shotsDetail.push({
      sisa: state.sisa !== null ? round1(state.sisa) : null,
      x: me ? round2(me.x) : null,
      z: me ? round2(me.z) : null,
      distToGoal: d,
      shotType: st,
      chargeMs: kick.chargeMs || 0,
      targetZ: round2(kick.targetZ),
      goalProb: typeof kick.goalProb === "number" ? kick.goalProb : null,
      oppGkZ: oppGk ? round2(oppGk.z) : null,
      jx: kick.jx,
      jy: kick.jy,
      outcome: "pending",
      tickMs: s.lastTickGapMs,
      staleMs: s.lastStaleMs
    });
    if (s.shotsDetail.length > 60) s.shotsDetail.shift();
    s.pendingShot = { list: "shotsDetail", index: s.shotsDetail.length - 1, shooter: "me", firedAtMs: nowMs };
  } else if (kick.role === "pass") {
    s.passes++;
  } else if (kick.role === "tackle") {
    s.tackles++;
    s.lastTackleAt = nowMs;
  }
}

/** Hitung pembalikan arah joystick tajam (jitter) selama bergerak bebas. */
export function recordJoystick(s: MatchStats, jx: number, jy: number): void {
  if (s.prevJoyX !== null && s.prevJoyY !== null) {
    const pMag = Math.hypot(s.prevJoyX, s.prevJoyY);
    const cMag = Math.hypot(jx, jy);
    if (pMag > 0.2 && cMag > 0.2) {
      const dot = (s.prevJoyX * jx + s.prevJoyY * jy) / (pMag * cMag);
      if (dot < -0.15) s.jitterFlips++;
    }
  }
  s.prevJoyX = jx;
  s.prevJoyY = jy;
}

export type DebugLogEntry = { t: number; event: string } & Record<string, unknown>;

/** Ringkasan pemain/bola yang dibulatkan untuk telemetri. */
export function snapshotForTelemetry(state: FutsalLiveState | null) {
  if (!state) return null;
  return {
    fase: state.fase,
    sisa: state.sisa !== null ? round1(state.sisa) : null,
    skor: state.skor,
    myId: state.myId,
    bola: state.bola
      ? {
          x: round2(state.bola.x),
          z: round2(state.bola.z),
          vx: round2(state.bola.vx),
          vz: round2(state.bola.vz),
          pemilik: state.bola.pemilik,
          lindungT: round2(state.bola.lindungT)
        }
      : null,
    pemain: state.pemain.map((p) => ({
      id: p.id,
      tim: p.tim,
      kiper: Boolean(p.kiper),
      x: round2(p.x),
      z: round2(p.z),
      vx: round2(p.vx),
      vz: round2(p.vz),
      stamina: round2(p.stamina),
      huyungT: round2(p.huyungT)
    }))
  };
}

export function buildTelemetryPayload(mode: string, s: MatchStats, logs: readonly DebugLogEntry[], state: FutsalLiveState | null) {
  return {
    mode,
    summary: formatDebugSummary(s),
    shotsDetail: s.shotsDetail.slice(-60),
    teammateShotsDetail: s.teammateShotsDetail.slice(-60),
    recentLogs: logs.slice(-600),
    latestState: snapshotForTelemetry(state)
  };
}
