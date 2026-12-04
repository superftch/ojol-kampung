// KampungSebelah - Futsal: statistik pertandingan & telemetri debug (murni, tanpa DOM/chrome).
// Waktu (Date.now / performance.now) disuntikkan pemanggil agar bisa diuji.
import {
  DEFAULT_RELEASE_LATENCY_SEC, FIELD, GK_REACTION_LEVELS, TACKLE_MODEL, tackleRiskFromTerms, type Player, type ShotPlan
} from "./engine.ts";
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
  /**
   * charging → (lost_in_charge | gk_grab | no_release | superseded | pending) → goal | gk_save | blocked | miss.
   * no_release = tombol tidak pernah dilepas (fase berganti); superseded = tembakan baru dimulai sebelum
   * bola tembakan ini tampak lepas. Keduanya bukan tendangan nyata dan tidak dipakai menilai model.
   */
  outcome: string;
  tickMs: number;
  staleMs: number;
  /** Rencana planShot saat tombol mulai ditahan. */
  plan: ShotPlanTelemetry | null;
  /** Situasi saat mulai charge: stamina, bola, kiper, dan bek terdekat. */
  start: ShotStartTelemetry | null;
  /** Berapa kali titik target diganti saat charge, serta target & peluang terakhir sebelum lepas. */
  reaims: number;
  finalTargetZ: number;
  finalGoalProb: number | null;
  /** Data bola nyata saat lepas (dari snapshot game) untuk kalibrasi model. */
  release: ShotReleaseTelemetry | null;
  /** Id pemain yang merebut bola sebelum lepas (lost_in_charge / gk_grab). */
  lostTo: number | null;
  /** z bola saat melintasi garis gawang (null bila tidak sampai). */
  goalLineZ: number | null;
  /** Waktu dari mulai charge sampai outcome diketahui (ms). */
  resolveMs: number | null;
}

export interface ShotPlanTelemetry {
  holdMs: number;
  keeperProb: number;
  onTargetProb: number;
  tackleRisk: number;
  laneClear: boolean;
  speed: number;
  spreadDeg: number;
  predReleaseX: number;
  predReleaseZ: number;
  predGkX: number;
  predGkZ: number;
  /** Parameter model yang dipakai saat rencana dibuat (hasil kalibrasi saat itu). */
  gkReactionSec: number;
  tackleSuccessProb: number;
  /** Faktor jangkau per bek [kontak, kejar] saat rencana dibuat (untuk kalibrasi peluang rebut). */
  tackleTerms: Array<[number, number]> | null;
  releaseLatencyMs: number;
  /** Peluang lolos kiper bila level kiper sulit/sedang/mudah (untuk kalibrasi level). */
  kpByLevel: Record<GkLevel, number> | null;
}

export type GkLevel = keyof typeof GK_REACTION_LEVELS;
const GK_LEVELS = Object.keys(GK_REACTION_LEVELS) as GkLevel[];
/** Batas waktu tekel dinilai: kontak penekel harus tampak dalam jeda ini. */
const TACKLE_RESOLVE_MS = 1200;

/** Kandidat peluang rebut bek pengejar (bek yang sudah menempel memakai TACKLE_MODEL.contactProb). */
const TACKLE_CANDIDATES = [0.05, 0.1, 0.15, 0.2, 0.3, 0.45] as const;
/** Laju minimum agar bola dianggap benar-benar ditendang (bukan dicolong saat lepas). */
const CLEAN_RELEASE_SPEED = 8;

/** Parameter model hasil kalibrasi dari tembakan laga ini (dipakai ulang oleh mesin keputusan). */
export interface ShotCalibration {
  gkLevel: GkLevel;
  gkReactionSec: number;
  tackleSuccessProb: number;
  releaseLatencySec: number;
  keeperSamples: number;
  tackleSamples: number;
  latencySamples: number;
}

export interface ShotStartTelemetry {
  stam: number;
  meSpeed: number;
  ballX: number;
  ballZ: number;
  gkX: number | null;
  gkZ: number | null;
  gkVz: number | null;
  nearestOpp: Array<{ id: number; d: number; x: number; z: number; vx: number; vz: number }>;
}

export interface ShotReleaseTelemetry {
  holdActualMs: number;
  /** Perintah lepas → bola tampak lepas di snapshot (ms); null bila waktu perintah lepas tidak tercatat. */
  latencyMs: number | null;
  ballX: number;
  ballZ: number;
  /** Laju tertinggi 0.4 s pertama (sampel pertama sering masih interpolasi). */
  ballSpeed: number;
  projGoalZ: number | null;
  /** projGoalZ − finalTargetZ: galat bidik nyata (sebaran + model). */
  aimErrZ: number | null;
  gkX: number | null;
  gkZ: number | null;
  nearestOppDist: number | null;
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
  /** Saat bola benar-benar lepas dari kaki (tembakan sendiri); null selama charge. */
  releasedAtMs: number | null;
  /** Saat perintah lepas tombol dikirim (tembakan sendiri); null selama tombol ditahan. */
  releaseSentAtMs: number | null;
}

/** Outcome tembakan sendiri yang bukan tendangan nyata (tidak dipakai menilai model). */
const NOT_A_KICK = new Set(["no_release", "superseded"]);
/** Batas tunggu bola tampak lepas setelah perintah lepas sebelum dianggap tidak menendang. */
const RELEASE_SEEN_TIMEOUT_MS = 1200;
/** Jeda lepas terukur di atas ini dianggap salah atribusi, bukan sampel latensi. */
const MAX_LATENCY_SAMPLE_MS = 700;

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
  lastTackleAt: number;
  /** Tekel terakhir sudah selesai dinilai (menang, terhuyung, atau lewat batas waktu). */
  lastTackleCredited: boolean;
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
  /** Waktu dinding fase main sejak patokan drift terakhir (ms). */
  mainWallMs: number;
  /** Sisa waktu game di patokan drift; dipatok ulang saat babak baru atau tick terputus lama. */
  mainStartSisa: number | null;
  prevSisa: number | null;
  lastSisaDriftMs: number;
  lastTickGapMs: number;
  lastStaleMs: number;
  /** Frame keputusan tendang yang ditahan: alasan → jumlah frame (stale / no_ball / in_flight). */
  kicksSkipped: Record<string, number>;
  /** Charge yang dihentikan karena bola sudah direbut. */
  chargeAborts: number;
  shotReaims: number;
  /** Log-likelihood level kiper dari hasil tembakan (gol vs tepis). */
  gkLevelLL: Record<GkLevel, number>;
  keeperSamples: number;
  /** Log-likelihood kandidat peluang rebut dari tembakan (direbut vs lepas). */
  tackleLL: number[];
  tackleSamples: number;
  /** Rata-rata bergerak jeda perintah tendang → bola lepas (ms). */
  releaseLatencyMs: number;
  latencySamples: number;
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
    lastTackleAt: 0,
    lastTackleCredited: true,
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
    prevSisa: null,
    lastSisaDriftMs: 0,
    lastTickGapMs: 0,
    lastStaleMs: 0,
    kicksSkipped: {},
    chargeAborts: 0,
    shotReaims: 0,
    gkLevelLL: { sulit: 0, sedang: 0, mudah: 0 },
    keeperSamples: 0,
    tackleLL: TACKLE_CANDIDATES.map(() => 0),
    tackleSamples: 0,
    releaseLatencyMs: DEFAULT_RELEASE_LATENCY_SEC * 1000,
    latencySamples: 0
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
  shooting: ShootingSummary;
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

/**
 * Kalibrasi model dari tembakan laga ini: level kiper (MAP dari gol vs tepis, butuh ≥ 3 sampel;
 * default sulit = paling hati-hati), peluang rebut (MLE kandidat, butuh ≥ 4), dan jeda lepas (EMA).
 */
export function shotCalibration(s: MatchStats): ShotCalibration {
  let gkLevel: GkLevel = "sulit";
  if (s.keeperSamples >= 3) {
    for (const lv of GK_LEVELS) if (s.gkLevelLL[lv] > s.gkLevelLL[gkLevel] + 0.5) gkLevel = lv;
  }
  let tackle: number = TACKLE_MODEL.successProb;
  if (s.tackleSamples >= 4) {
    let best = -Infinity;
    TACKLE_CANDIDATES.forEach((k, i) => {
      const ll = s.tackleLL[i] ?? -Infinity;
      if (ll > best) { best = ll; tackle = k; }
    });
  }
  return {
    gkLevel,
    gkReactionSec: GK_REACTION_LEVELS[gkLevel],
    tackleSuccessProb: tackle,
    releaseLatencySec: Math.round(s.releaseLatencyMs) / 1000,
    keeperSamples: s.keeperSamples,
    tackleSamples: s.tackleSamples,
    latencySamples: s.latencySamples
  };
}

const safeLog = (p: number): number => Math.log(Math.min(0.99, Math.max(0.01, p)));

/**
 * Jeda perintah lepas → bola tampak lepas (ms) satu tembakan, atau null bila tidak layak jadi sampel.
 * Diukur dari waktu perintah lepas bila tercatat; telemetri lama memakai selisih tahan nyata − rencana.
 */
function releaseLatencySample(d: ShotDetail): number | null {
  const rel = d.release;
  if (!rel) return null;
  const lat = rel.latencyMs ?? (d.plan ? rel.holdActualMs - d.plan.holdMs : null);
  return lat !== null && lat > 0 && lat < MAX_LATENCY_SAMPLE_MS ? lat : null;
}

/** Perbarui kalibrasi dari satu tembakan sendiri yang sudah punya outcome final. */
function learnFromShot(s: MatchStats, d: ShotDetail): void {
  const plan = d.plan;
  if (!plan) return;
  const rel = d.release;
  const cleanRelease = rel !== null && rel.ballSpeed >= CLEAN_RELEASE_SPEED;
  if (cleanRelease) {
    const lat = releaseLatencySample(d);
    if (lat !== null) {
      s.releaseLatencyMs = s.latencySamples === 0 ? lat : s.releaseLatencyMs * 0.75 + lat * 0.25;
      s.latencySamples++;
    }
  }
  if (plan.kpByLevel && (d.outcome === "goal" || d.outcome === "gk_save")) {
    for (const lv of GK_LEVELS) {
      const kp = plan.kpByLevel[lv];
      s.gkLevelLL[lv] += safeLog(d.outcome === "goal" ? kp : 1 - kp);
    }
    s.keeperSamples++;
  }
  // Direbut = lost_in_charge (termasuk bola dicolong saat lepas, lihat resolveBlocked).
  const stolen = d.outcome === "lost_in_charge" || (d.outcome === "blocked" && !cleanRelease);
  if (stolen || cleanRelease) {
    const base = Math.max(0.05, plan.tackleSuccessProb);
    const terms = plan.tackleTerms ? plan.tackleTerms.map(([contact, chase]) => ({ contact, chase })) : null;
    TACKLE_CANDIDATES.forEach((k, i) => {
      // Telemetri lama tanpa faktor per bek: skala linear dari risiko yang tercatat.
      const tr = terms ? tackleRiskFromTerms(terms, k) : plan.tackleRisk * (k / base);
      s.tackleLL[i] = (s.tackleLL[i] ?? 0) + safeLog(stolen ? tr : 1 - tr);
    });
    s.tackleSamples++;
  }
}

export interface ShootingSummary {
  outcomes: Record<string, number>;
  /** Jumlah peluang model untuk tembakan yang sudah selesai vs gol nyata (kalibrasi). */
  predictedGoals: number;
  resolvedShots: number;
  resolvedGoals: number;
  /** Per kelompok peluang: [tembakan, gol]. */
  byGoalProb: Record<string, [number, number]>;
  avgPlannedHoldMs: number | null;
  avgActualHoldMs: number | null;
  avgAbsAimErrZ: number | null;
  avgBallSpeed: number | null;
  reaims: number;
  chargeAborts: number;
  kicksSkipped: Record<string, number>;
  avgReleaseLatencyMs: number | null;
  calibration: ShotCalibration;
}

const avg = (xs: number[], digits = 2): number | null => {
  if (xs.length === 0) return null;
  const f = 10 ** digits;
  return Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * f) / f;
};

export function shootingSummary(s: MatchStats): ShootingSummary {
  const outcomes: Record<string, number> = {};
  const byGoalProb: Record<string, [number, number]> = {};
  let predicted = 0;
  let resolved = 0;
  let resolvedGoals = 0;
  const planned: number[] = [];
  const actual: number[] = [];
  const aimErr: number[] = [];
  const speeds: number[] = [];
  const latency: number[] = [];
  for (const d of s.shotsDetail) {
    outcomes[d.outcome] = (outcomes[d.outcome] || 0) + 1;
    if (d.plan) planned.push(d.plan.holdMs);
    if (d.release && d.release.ballSpeed >= CLEAN_RELEASE_SPEED) {
      actual.push(d.release.holdActualMs);
      speeds.push(d.release.ballSpeed);
      const lat = releaseLatencySample(d);
      if (lat !== null) latency.push(lat);
      // Galat bidik hanya untuk bola yang benar-benar melaju (bukan dicolong saat lepas).
      if (d.release.aimErrZ !== null) aimErr.push(Math.abs(d.release.aimErrZ));
    }
    if (d.outcome === "pending" || d.outcome === "charging" || NOT_A_KICK.has(d.outcome) || d.goalProb === null) continue;
    resolved++;
    predicted += d.goalProb;
    const isGoal = d.outcome === "goal";
    if (isGoal) resolvedGoals++;
    const key = d.goalProb >= 0.9 ? ">=0.9" : d.goalProb >= 0.7 ? "0.7-0.9" : d.goalProb >= 0.45 ? "0.45-0.7" : "<0.45";
    const bucket = byGoalProb[key] ?? [0, 0];
    bucket[0]++;
    if (isGoal) bucket[1]++;
    byGoalProb[key] = bucket;
  }
  return {
    outcomes,
    predictedGoals: Math.round(predicted * 100) / 100,
    resolvedShots: resolved,
    resolvedGoals,
    byGoalProb,
    avgPlannedHoldMs: avg(planned, 0),
    avgActualHoldMs: avg(actual, 0),
    avgAbsAimErrZ: avg(aimErr),
    avgBallSpeed: avg(speeds, 1),
    reaims: s.shotReaims,
    chargeAborts: s.chargeAborts,
    kicksSkipped: s.kicksSkipped,
    avgReleaseLatencyMs: avg(latency, 0),
    calibration: shotCalibration(s)
  };
}

export function formatDebugSummary(s: MatchStats): DebugSummary {
  const avgDist = s.shots > 0 ? (s.shotDistSum / s.shots).toFixed(1) : "–";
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
    shooting: shootingSummary(s),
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
    `Score: ${sum.skor} | Possession: ${sum.possessionPct}%`,
    `Shots: ${sum.shots} (goals: ${sum.goals} / ${sum.conversionPct}%, saves: ${sum.gkSaves})`,
    `Shot distance: avg ${sum.avgShotDistM ?? "–"}m (${sum.shotRangeM ?? "–"})`,
    `Model: predicted ${sum.shooting.predictedGoals} goals vs actual ${sum.shooting.resolvedGoals}/${sum.shooting.resolvedShots} | Lost while charging: ${sum.shooting.outcomes["lost_in_charge"] ?? 0} | Keeper: ${sum.shooting.calibration.gkLevel}, delay ${Math.round(sum.shooting.calibration.releaseLatencySec * 1000)}ms`,
    `Tackles: ${sum.tacklesWon}/${sum.tackles} (${sum.tackleWinPct}%) | Stuns: ${sum.stuns} | Jukes: ${sum.jukes}`,
    `Lag: avg ${sum.serverLag.avgTickMs}ms (p95 ${sum.serverLag.p95TickMs}ms, max ${sum.serverLag.maxTickMs}ms) | Spike: ${sum.serverLag.lagSpikes75ms} | Stale: ${sum.serverLag.staleTicks}`
  ];
}

function pendingEntry(s: MatchStats, pending: PendingShot): ShotDetail | TeammateShotDetail | undefined {
  return pending.list === "shotsDetail" ? s.shotsDetail[pending.index] : s.teammateShotsDetail[pending.index];
}

/** Tutup pending shot dengan outcome final (+ waktu resolve untuk tembakan sendiri). */
function resolvePending(s: MatchStats, outcome: string, nowMs: number): void {
  const p = s.pendingShot;
  if (!p) return;
  const entry = pendingEntry(s, p);
  if (entry) {
    entry.outcome = outcome;
    if (p.shooter === "me") {
      const mine = entry as ShotDetail;
      mine.resolveMs = Math.round(nowMs - p.firedAtMs);
      learnFromShot(s, mine);
    }
  }
  s.pendingShot = null;
}

/** Tembakan baru menggantikan yang masih terbuka: tutup dulu agar tidak tertinggal "pending". */
function supersedePending(s: MatchStats, nowMs: number): void {
  const p = s.pendingShot;
  if (!p) return;
  if (p.releasedAtMs !== null) resolvePending(s, "team_recovered", nowMs);
  // Tombol sudah dilepas tapi bola belum tampak pergi: tendangan mungkin sudah terjadi di server.
  else resolvePending(s, p.releaseSentAtMs !== null ? "superseded" : "no_release", nowMs);
}

/**
 * Perintah lepas tembakan sendiri baru dikirim. Jeda lepas diukur dari sini (bukan dari mulai charge)
 * dan batas tunggu no_release dihitung ulang dari waktu ini.
 */
export function noteShotReleaseSent(s: MatchStats, nowMs: number): void {
  const p = s.pendingShot;
  if (!p || p.shooter !== "me" || p.releasedAtMs !== null || p.releaseSentAtMs !== null) return;
  p.releaseSentAtMs = nowMs;
}

/**
 * Lacak tembakan sendiri dari snapshot: bola lepas (release), direbut saat charge, laju & arah bola nyata,
 * dan titik lintasan di garis gawang.
 */
function trackMyShot(s: MatchStats, state: FutsalLiveState, me: Player, nowMs: number): void {
  const p = s.pendingShot;
  const bola = state.bola;
  if (!p || p.shooter !== "me" || !bola) return;
  const d = s.shotsDetail[p.index];
  if (!d) return;
  const owner = bola.pemilik >= 0 ? state.pemain.find((q) => q.id === bola.pemilik) : undefined;
  const goalX = me.tim === 0 ? FIELD.halfLength : -FIELD.halfLength;
  const elapsed = nowMs - p.firedAtMs;

  if (d.outcome === "charging") {
    if (owner && owner.tim !== me.tim) {
      d.lostTo = owner.id;
      resolvePending(s, owner.kiper ? "gk_grab" : "lost_in_charge", nowMs);
      return;
    }
    if (s.prevPemilik === me.id && bola.pemilik !== me.id) {
      const gk = state.pemain.find((q) => q.tim !== me.tim && q.kiper);
      const opp = nearestOpponents(state, me, bola.x, bola.z, 1)[0];
      p.releasedAtMs = nowMs;
      d.outcome = "pending";
      d.release = {
        holdActualMs: Math.round(elapsed),
        latencyMs: p.releaseSentAtMs !== null ? Math.round(nowMs - p.releaseSentAtMs) : null,
        ballX: round2(bola.x),
        ballZ: round2(bola.z),
        ballSpeed: 0,
        projGoalZ: null,
        aimErrZ: null,
        gkX: gk ? round2(gk.x) : null,
        gkZ: gk ? round2(gk.z) : null,
        nearestOppDist: opp ? opp.d : null
      };
    } else if (p.releaseSentAtMs !== null ? nowMs - p.releaseSentAtMs > RELEASE_SEEN_TIMEOUT_MS
      : elapsed > (d.plan ? d.plan.holdMs : d.chargeMs) + 1500) {
      resolvePending(s, "no_release", nowMs);
      return;
    }
  }

  if (d.release && p.releasedAtMs !== null && bola.pemilik === -1) {
    const vx = bola.vx || 0;
    const vz = bola.vz || 0;
    const speed = Math.hypot(vx, vz);
    if (nowMs - p.releasedAtMs <= 400 && speed > d.release.ballSpeed) {
      d.release.ballSpeed = round1(speed);
      if ((goalX - bola.x) * vx > 0 && Math.abs(vx) > 0.5) {
        const projZ = bola.z + ((goalX - bola.x) / vx) * vz;
        d.release.projGoalZ = round2(projZ);
        d.release.aimErrZ = round2(projZ - d.finalTargetZ);
      }
    }
    if (d.goalLineZ === null && Math.abs(bola.x) >= FIELD.halfLength - 0.25 && Math.sign(bola.x) === Math.sign(goalX)) {
      d.goalLineZ = round2(bola.z);
    }
  }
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
      // Tick terputus lama (tab di latar, freeze): waktu dinding tak tercatat, patok ulang drift.
      else s.mainStartSisa = null;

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
      // Babak baru: sisa waktu kembali penuh, patok ulang drift.
      if (s.prevSisa !== null && state.sisa > s.prevSisa + 0.5) s.mainStartSisa = null;
      s.prevSisa = state.sisa;
      if (s.mainStartSisa === null) {
        s.mainStartSisa = state.sisa;
        s.mainWallMs = 0;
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
    // Hanya gol dari tembakan sendiri; gol rekan dicatat di teammateGoals.
    if (s.pendingShot && s.pendingShot.shooter === "me") s.goals++;
    if (s.pendingShot) {
      if (s.pendingShot.shooter === "teammate" && nowMs - s.pendingShot.firedAtMs < 4500) s.teammateGoals++;
      resolvePending(s, "goal", nowMs);
    }
  }
  s.prevSkor = [...s.skor];

  const owner = bola.pemilik >= 0 ? state.pemain.find((p) => p.id === bola.pemilik) : undefined;
  const gkHold = Boolean(owner && owner.kiper && owner.tim !== me.tim);
  if (gkHold && !s.prevGkHold) {
    if (s.pendingShot && s.pendingShot.shooter === "me" && s.pendingShot.releasedAtMs !== null) s.gkSaves++;
    if (s.pendingShot) {
      const pending = s.pendingShot;
      const charging = pending.shooter === "me" && pending.releasedAtMs === null;
      if (pending.shooter === "teammate" && nowMs - pending.firedAtMs < 3500) s.teammateGkSaves++;
      if (charging) {
        const entry = s.shotsDetail[pending.index];
        if (entry && owner) entry.lostTo = owner.id;
      }
      resolvePending(s, charging ? "gk_grab" : "gk_save", nowMs);
    }
  }
  s.prevGkHold = gkHold;

  const prevPemilik = s.prevPemilik;
  const prevOwnerObj = prevPemilik >= 0 ? state.pemain.find((p) => p.id === prevPemilik) : undefined;
  // Tekel menang hanya bila server mencatat kontak penekel tepat setelah lawan memegang bola: bola
  // lepas dengan `sentuh` = kita (rebut sukses), atau langsung pindah ke kaki kita. Bola lepas karena
  // lawan mengoper, lalu memantul ke kita, tidak dihitung (telemetri 3–4 Des). Bukti dinilai sebelum
  // fase, agar tekel yang langsung membuat bola keluar tetap terhitung; terhuyung, lewat batas waktu,
  // atau keluar fase main (restart) menutup percobaan tanpa kemenangan.
  if (!s.lastTackleCredited) {
    const fromOpp = Boolean(prevOwnerObj && prevOwnerObj.tim !== me.tim);
    const dislodged = fromOpp && bola.pemilik === -1 && bola.sentuh === me.id;
    const tookDirect = fromOpp && bola.pemilik === me.id;
    if (stunned) {
      s.lastTackleCredited = true;
    } else if ((dislodged || tookDirect) && nowMs - s.lastTackleAt <= TACKLE_RESOLVE_MS) {
      s.tacklesWon++;
      s.lastTackleCredited = true;
    } else if (nowMs - s.lastTackleAt > TACKLE_RESOLVE_MS || (typeof state.fase === "string" && state.fase !== "main")) {
      s.lastTackleCredited = true;
    }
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
      supersedePending(s, nowMs);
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
      s.pendingShot = {
        list: "teammateShotsDetail", index: s.teammateShotsDetail.length - 1, shooter: "teammate", firedAtMs: nowMs, releasedAtMs: nowMs, releaseSentAtMs: null
      };
    }
  }

  if (state.fase === "main") trackMyShot(s, state, me, nowMs);

  if (s.pendingShot && s.pendingShot.releasedAtMs !== null) {
    const sinceRelease = nowMs - s.pendingShot.releasedAtMs;
    if (owner && owner.tim !== me.tim && !owner.kiper && sinceRelease > 60) {
      const mine = myPendingShot(s);
      if (mine && !(mine.release && mine.release.ballSpeed >= CLEAN_RELEASE_SPEED)) {
        // Bola tak pernah melaju: dicolong saat lepas, bukan tembakan yang diblok.
        mine.lostTo = owner.id;
        resolvePending(s, "lost_in_charge", nowMs);
      } else {
        resolvePending(s, "blocked", nowMs);
      }
    } else if (owner && owner.tim === me.tim && sinceRelease > 60) {
      // Bola kembali ke tim sendiri (pantulan/rebound) — tembakan ini selesai tanpa gol.
      resolvePending(s, "team_recovered", nowMs);
    } else if (sinceRelease > 3200 || state.fase !== "main") {
      resolvePending(s, "miss", nowMs);
    }
  } else if (s.pendingShot && state.fase !== "main") {
    resolvePending(s, "no_release", nowMs);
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
  plan?: ShotPlan | undefined;
  model?: ShotModelContext | undefined;
  jx: number;
  jy: number;
}

function nearestOpponents(state: FutsalLiveState, me: Player, fromX: number, fromZ: number, n: number) {
  return state.pemain
    .filter((p) => p.tim !== me.tim && !p.kiper)
    .map((p) => ({ id: p.id, d: round2(Math.hypot(p.x - fromX, p.z - fromZ)), x: round2(p.x), z: round2(p.z), vx: round2(p.vx), vz: round2(p.vz) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
}

/** Parameter model & peluang per level kiper saat rencana dibuat (diisi content dari kalibrasi). */
export interface ShotModelContext {
  gkReactionSec: number;
  tackleSuccessProb: number;
  releaseLatencySec: number;
  kpByLevel: Record<GkLevel, number> | null;
}

function planTelemetry(plan: ShotPlan | undefined, ctx: ShotModelContext | undefined): ShotPlanTelemetry | null {
  if (!plan) return null;
  const cal = ctx ?? {
    gkReactionSec: GK_REACTION_LEVELS.sulit,
    tackleSuccessProb: TACKLE_MODEL.successProb,
    releaseLatencySec: DEFAULT_RELEASE_LATENCY_SEC,
    kpByLevel: null
  };
  return {
    holdMs: plan.chargeMs,
    keeperProb: round2(plan.keeperProb),
    onTargetProb: round2(plan.onTargetProb),
    tackleRisk: round2(plan.tackleRisk),
    laneClear: plan.laneClear,
    speed: round1(plan.speed),
    spreadDeg: round1(plan.spreadDeg),
    predReleaseX: round2(plan.releaseX),
    predReleaseZ: round2(plan.releaseZ),
    predGkX: round2(plan.gkX),
    predGkZ: round2(plan.gkZ),
    gkReactionSec: cal.gkReactionSec,
    tackleSuccessProb: cal.tackleSuccessProb,
    tackleTerms: plan.tackleTerms ? plan.tackleTerms.map((t) => [round2(t.contact), round2(t.chase)]) : null,
    releaseLatencyMs: Math.round(cal.releaseLatencySec * 1000),
    kpByLevel: cal.kpByLevel
      ? { sulit: round2(cal.kpByLevel.sulit), sedang: round2(cal.kpByLevel.sedang), mudah: round2(cal.kpByLevel.mudah) }
      : null
  };
}

function myPendingShot(s: MatchStats): ShotDetail | undefined {
  const p = s.pendingShot;
  return p && p.shooter === "me" ? s.shotsDetail[p.index] : undefined;
}

/** Catat bidik ulang di tengah charge (target & peluang terbaru dari reaimShot). */
export function noteShotReaim(s: MatchStats, targetZ: number, goalProb: number): void {
  const d = myPendingShot(s);
  if (!d || d.outcome !== "charging") return;
  if (Math.abs(targetZ - d.finalTargetZ) > 1e-6) {
    d.reaims++;
    s.shotReaims++;
  }
  d.finalTargetZ = round2(targetZ);
  d.finalGoalProb = round2(goalProb);
}

/** Tendangan batal dimulai (snapshot macet / bola tidak dikuasai). */
export function noteKickSkipped(s: MatchStats, reason: string): void {
  s.kicksSkipped[reason] = (s.kicksSkipped[reason] || 0) + 1;
}

/** Charge dihentikan karena bola sudah dikuasai pemain lain. */
export function noteChargeAbort(s: MatchStats): void {
  s.chargeAborts++;
}

/** Catat awal tendangan (tembak/oper/rebut) yang baru dilepas HUD. */
export function recordKick(s: MatchStats, state: FutsalLiveState, me: Player | undefined, kick: KickRecord, nowMs: number): void {
  if (kick.role === "shoot") {
    supersedePending(s, nowMs);
    s.shots++;
    const d = kick.distToGoal || 0;
    s.shotDistSum += d;
    s.shotMinDist = s.shotMinDist === null ? d : Math.min(s.shotMinDist, d);
    s.shotMaxDist = s.shotMaxDist === null ? d : Math.max(s.shotMaxDist, d);
    const st = kick.shotType || "Unknown";
    s.shotTypes[st] = (s.shotTypes[st] || 0) + 1;
    const oppGk = me ? state.pemain.find((p) => p.tim !== me.tim && p.kiper) : undefined;
    const bola = state.bola;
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
      outcome: "charging",
      tickMs: s.lastTickGapMs,
      staleMs: s.lastStaleMs,
      plan: planTelemetry(kick.plan, kick.model),
      start: me
        ? {
            stam: round2(me.stamina ?? 1),
            meSpeed: round2(Math.hypot(me.vx || 0, me.vz || 0)),
            ballX: round2(bola ? bola.x : me.x),
            ballZ: round2(bola ? bola.z : me.z),
            gkX: oppGk ? round2(oppGk.x) : null,
            gkZ: oppGk ? round2(oppGk.z) : null,
            gkVz: oppGk ? round2(oppGk.vz) : null,
            nearestOpp: nearestOpponents(state, me, me.x, me.z, 3)
          }
        : null,
      reaims: 0,
      finalTargetZ: round2(kick.targetZ),
      finalGoalProb: typeof kick.goalProb === "number" ? kick.goalProb : null,
      release: null,
      lostTo: null,
      goalLineZ: null,
      resolveMs: null
    });
    if (s.shotsDetail.length > 60) s.shotsDetail.shift();
    s.pendingShot = { list: "shotsDetail", index: s.shotsDetail.length - 1, shooter: "me", firedAtMs: nowMs, releasedAtMs: null, releaseSentAtMs: null };
  } else if (kick.role === "pass") {
    s.passes++;
  } else if (kick.role === "tackle") {
    s.tackles++;
    s.lastTackleAt = nowMs;
    s.lastTackleCredited = false;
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
