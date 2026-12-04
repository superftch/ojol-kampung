// Mesin keputusan Futsal (murni, tanpa DOM/chrome): radar, giring, oper, tembak, rebut.
// Dipakai content script (HUD + auto-pilot) dan diuji langsung lewat import.

export const FIELD = {
  length: 40,
  width: 20,
  halfLength: 20,
  halfWidth: 10,
  goalHalfWidth: 1.5,
  redRingSeconds: 0.85,
  maxSafeChargeSeconds: 0.58
} as const;

/** Pemain dari snapshot `ks_futsal_state` (data halaman, tidak tepercaya). */
export interface Player {
  id: number;
  tim: number;
  x: number;
  z: number;
  vx?: number;
  vz?: number;
  kiper?: boolean;
  huyungT?: number;
  jedaRebut?: number;
  rebutT?: number;
  stamina?: number;
  arah?: number;
}

export interface Ball {
  x: number;
  z: number;
  vx?: number;
  vz?: number;
  pemilik: number;
  /** Pemain terakhir yang menyentuh bola (dari server; tekel sukses mengisinya dengan id penekel). */
  sentuh?: number;
  lindungT?: number;
}

export interface FutsalState {
  fase?: string;
  bola?: Ball | null;
  pemain?: Player[];
}

/** Arah kamera layar (vektor kanan & atas di bidang XZ). */
export interface ScreenAxes {
  kananX: number;
  kananZ: number;
  atasX: number;
  atasZ: number;
}

interface PointXZ {
  x: number;
  z: number;
}

interface Obstacle extends PointXZ {
  vx?: number;
  vz?: number;
}

export interface PassOption {
  mate: Player;
  score: number;
  forwardGain: number;
  minOppDist: number;
  distToMate: number;
  laneClear: boolean;
  leadX: number;
  leadZ: number;
}

export type FutsalRole =
  | "idle" | "reset" | "shoot" | "pass" | "juke" | "dribble"
  | "support" | "contain" | "intercept" | "tackle" | "chase";

export interface FutsalDecision {
  role: FutsalRole;
  actionLabel: string;
  moveX: number;
  moveZ: number;
  kencang: boolean;
  kick: "tembak" | "oper" | null;
  chargeMs: number;
  targetX: number;
  targetZ: number;
  shotType?: string;
  distToGoal?: number;
  goalProb?: number;
  /** Rencana tembakan lengkap (untuk bidik ulang & telemetri). */
  shotPlan?: ShotPlan;
  repositionActive?: boolean;
  sideSign?: number;
}

export interface FutsalDecisionOptions {
  style?: "solo" | "team" | string;
  lagMs?: number;
  /** Basis reaksi kiper lawan (detik) untuk model tembakan; default level sulit. */
  gkReactionSec?: number;
  /** Peluang gol minimum agar tembak tanpa tekanan. */
  guaranteeProb?: number;
  /** Jeda perintah tendang → bola lepas (detik), diukur telemetri. */
  releaseLatencySec?: number;
  /** Peluang rebut bek (kalibrasi). */
  tackleSuccessProb?: number;
  prevMoveX?: number | undefined;
  prevMoveZ?: number | undefined;
  repositionActive?: boolean;
  prevTargetX?: number | undefined;
  prevTargetZ?: number | undefined;
  prevRole?: string | null;
  lastSideSign?: number | null;
  effectiveLindungT?: number;
  tackleCooldownSec?: number;
}

export interface BallProtectionTracker {
  prevPemilik: number;
  lastRawLindungT: number | null;
  nativeLindungActive: boolean;
  protectionUntilMs: number;
}

// Perbandingan JS asli dengan nilai yang bisa hilang: `undefined > t` selalu false.
const above = (v: number | undefined, t: number): boolean => v !== undefined && v > t;
const isActive = (p: Player): boolean => (p.huyungT || 0) <= 0;

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/**
 * Mengonversi vektor arah dunia (wx, wz) ke koordinat joystick relatif kamera (jx, jy).
 * Invers dari: x = kananX * jx - atasX * jy, z = kananZ * jx - atasZ * jy
 */
export function worldDirToJoystick(wx: number, wz: number, arahLayar?: ScreenAxes | null, magnitude = 0.85) {
  const len = Math.hypot(wx, wz);
  if (len < 1e-6) return { jx: 0, jy: 0 };
  const nx = wx / len;
  const nz = wz / len;
  const cam = arahLayar || { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 };
  const rawJx = nx * cam.kananX + nz * cam.kananZ;
  const rawJy = -(nx * cam.atasX + nz * cam.atasZ);
  const jLen = Math.hypot(rawJx, rawJy) || 1;
  return {
    jx: Math.round(((rawJx / jLen) * magnitude) * 1000) / 1000 || 0,
    jy: Math.round(((rawJy / jLen) * magnitude) * 1000) / 1000 || 0
  };
}

function pointToSegmentDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const abx = bx - ax;
  const abz = bz - az;
  const abLenSq = abx * abx + abz * abz;
  if (abLenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / abLenSq, 0, 1);
  return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
}

export function pickBestGoalTarget(state: FutsalState, myTeam: number, me: Player | null = null): PointXZ {
  const targetGoalX = myTeam === 0 ? FIELD.halfLength : -FIELD.halfLength;
  const oppGk = (state.pemain || []).find((p) => p.tim !== myTeam && p.kiper);
  if (!oppGk) {
    return { x: targetGoalX, z: 0 };
  }
  // Evaluasi titik-titik di dalam mulut gawang (bukan kaku mepet tiang ±1.32m),
  // pilih ruang kosong paling terbuka dari jangkauan & arah gerak kiper (2D segmen) serta bebas halangan.
  const oppGkPredX = typeof oppGk.x === "number" ? oppGk.x + (oppGk.vx || 0) * 0.14 : targetGoalX - (myTeam === 0 ? 1.2 : -1.2);
  const oppGkEffZ = clamp(oppGk.z + (oppGk.vz || 0) * 0.18, -1.35, 1.35);
  const candidates = [-0.95, -0.65, -0.35, 0, 0.35, 0.65, 0.95];
  let bestZ = oppGkEffZ >= 0 ? -0.9 : 0.9;
  let bestScore = -Infinity;
  for (const cz of candidates) {
    const clear = !me || isShotLaneClear(state, me, targetGoalX, cz);
    const gkDist = me
      ? pointToSegmentDist(oppGkPredX, oppGkEffZ, me.x, me.z, targetGoalX, cz)
      : Math.abs(cz - oppGkEffZ);
    const postPenalty = Math.max(0, Math.abs(cz) - 0.95) * 0.45;
    const anglePenalty = me ? Math.abs(cz - me.z) * 0.04 : 0;
    const score = (clear ? 5.0 : -5.0) + gkDist * 1.4 - postPenalty - anglePenalty;
    if (score > bestScore) {
      bestScore = score;
      bestZ = cz;
    }
  }
  return { x: targetGoalX, z: bestZ };
}

/** Mengecek apakah segmen (ax, az) -> (bx, bz) bebas dari halangan daftar pemain. */
function isSegmentClear(obstacles: Obstacle[], ax: number, az: number, bx: number, bz: number,
  blockRadius: number, predictSec = 0, closeRadius = blockRadius): boolean {
  const sx = bx - ax;
  const sz = bz - az;
  const segLenSq = sx * sx + sz * sz;
  if (segLenSq < 1e-6) return true;

  for (const p of obstacles) {
    const ox = p.x + (p.vx || 0) * predictSec;
    const oz = p.z + (p.vz || 0) * predictSec;
    const px = ox - ax;
    const pz = oz - az;
    const t = (px * sx + pz * sz) / segLenSq;
    if (t <= 0.02 || t >= 1.02) continue;
    const projX = ax + t * sx;
    const projZ = az + t * sz;
    const radius = t < 0.22 ? closeRadius : blockRadius;
    if (Math.hypot(ox - projX, oz - projZ) < radius) {
      return false;
    }
  }
  return true;
}

/**
 * Mengecek apakah jalur tembakan dari pemain ke titik gawang (goalX, targetZ) bebas dari halangan
 * pemain lain (baik kawan maupun lawan, kecuali kiper).
 */
export function isShotLaneClear(state: FutsalState, me: Player, goalX: number, targetZ: number, blockRadius = 0.85): boolean {
  const obstacles = (state.pemain || []).filter((p) => p.id !== me.id && !p.kiper);
  return (
    isSegmentClear(obstacles, me.x, me.z, goalX, targetZ, blockRadius, 0, 0.95) &&
    isSegmentClear(obstacles, me.x, me.z, goalX, targetZ, blockRadius, 0.16, 0.95)
  );
}

export function isPassLaneClear(state: FutsalState, me: Player, targetX: number, targetZ: number, blockRadius = 0.78): boolean {
  const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && isActive(p));
  return (
    isSegmentClear(opponents, me.x, me.z, targetX, targetZ, blockRadius, 0, 0.55) &&
    isSegmentClear(opponents, me.x, me.z, targetX, targetZ, blockRadius, 0.2, 0.55)
  );
}

/**
 * Model tembakan dari sim game (`ak()` + config `tendang`/`kiper`, bundle 26 Nov 2026, dicocokkan
 * dengan telemetri 2 Des 2026: laju bola 16.0/16.6 m/s untuk charge 262/298 ms persis rumus).
 * - s = clamp(tahan / 0.85, 0.15, 1); laju = (12 + 13 s) × faktor stamina (<0.3 → 0.78..1).
 * - bantu_bidik 28°: selisih sudut d (joystick − arah bola→pusat gawang) dipetakan ke titik
 *   z = sign · (min(|d|/28°, 1) · 1.2 + 1.6 · max(0, |d| − 28°)/30°) di garis gawang.
 * - Sebaran acak: σ = 1.2 + 2.4 s² + 4.5 (1 − stamina) derajat (Irwin-Hall 4, |T| ≤ 3.46σ).
 * - Kiper: reaksi reaksi_kiper × (0.75..1.25) (sulit 0.25 → min 0.19 s), jangkau 0.48 + jari 0.11,
 *   terjun 4.8 m/s selama 0.55 s dengan jangkau 0.62 (+0.22 geser), sergap bola giring ≤ 1.09 m.
 */
export const SHOT_MODEL = {
  holdFullSec: 0.85,
  speedMin: 12,
  speedMax: 25,
  assistDeg: 28,
  assistOuterDeg: 30,
  assistInnerZ: 1.2,
  assistOuterZ: 1.6,
  spreadBase: 1.2,
  spreadPower: 2.4,
  spreadTired: 4.5,
  staminaWeak: 0.3,
  /** Pusat bola harus |z| < 1.5 − 0.11 (jari) − 0.045 (tiang) agar tidak membentur tiang. */
  postInnerZ: 1.345,
  gkReach: 0.59,
  gkDiveReach: 0.73,
  gkDiveShift: 0.22,
  gkDiveSpeed: 4.8,
  gkDiveSec: 0.55,
  /** Basis reaksi_kiper (dikali 0.8–1.2); 0.25 = level sulit. Lihat GK_REACTION_LEVELS. */
  gkReactionSec: 0.25,
  /** Kiper bot jalan penuh (≈4 m/s) bila target > 1.5 m, lalu joystick ∝ jarak (laju ≈ 2.65/s) dan diam < 0.25 m. */
  gkWalkSpeed: 4.0,
  gkApproachRate: 2.65,
  gkDeadZone: 0.25,
  gkSergap: 1.09,
  /** Laju bola terbawa selama charge, rata-rata nyata telemetri 2 Des 23:03 (3.8 m/s). */
  carrySpeed: 3.8
} as const;

const DEG = Math.PI / 180;

/** Jarak bola terbawa dalam `t` detik: dari laju awal v0 menuju carrySpeed dengan percepatan 20 m/s². */
export function carryDistance(v0: number, t: number): number {
  const vt = SHOT_MODEL.carrySpeed;
  const a = 20;
  if (t <= 0) return 0;
  const tAcc = Math.abs(vt - v0) / a;
  const sign = vt >= v0 ? 1 : -1;
  if (t <= tAcc) return v0 * t + (sign * a * t * t) / 2;
  return vt * t - (sign * (vt - v0) * (vt - v0)) / (2 * a);
}

/**
 * Sisa jarak kiper bot ke targetnya setelah `t` detik: lurus ~4 m/s sampai 1.5 m, lalu melambat
 * eksponensial (joystick = jarak/1.5) dan berhenti di zona mati 0.25 m (`k=p<.25?0:p<1.5?p/1.5:1`).
 */
export function gkRemainingDist(dist: number, t: number): number {
  const m = SHOT_MODEL;
  if (dist <= m.gkDeadZone || t <= 0) return dist;
  let d = dist;
  let tt = t;
  if (d > 1.5) {
    const tLinear = (d - 1.5) / m.gkWalkSpeed;
    if (tt <= tLinear) return d - m.gkWalkSpeed * tt;
    tt -= tLinear;
    d = 1.5;
  }
  return Math.max(d * Math.exp(-m.gkApproachRate * tt), m.gkDeadZone);
}

/**
 * Arah joystick dunia agar bantu_bidik game mengarahkan bola tepat ke titik `targetZ` di garis gawang.
 * Kebalikan rumus `ak()`: sudut relatif terhadap arah bola→pusat gawang, bukan arah ke titik target.
 */
export function computeAssistAimDir(ballX: number, ballZ: number, goalX: number, targetZ: number) {
  const g = goalX - ballX;
  const centerAng = Math.atan2(-ballZ, g);
  const az = Math.abs(targetZ);
  const m = SHOT_MODEL;
  const dDeg = az <= m.assistInnerZ
    ? (az / m.assistInnerZ) * m.assistDeg
    : m.assistDeg + Math.min((az - m.assistInnerZ) / m.assistOuterZ, 1) * m.assistOuterDeg;
  const sign = az < 1e-6 ? 0 : Math.sign(g || 1) * Math.sign(targetZ);
  const ang = centerAng + sign * dDeg * DEG;
  return { dx: Math.cos(ang), dz: Math.sin(ang) };
}

export interface ShotPlan {
  holdSec: number;
  chargeMs: number;
  targetZ: number;
  speed: number;
  spreadDeg: number;
  /** Perkiraan peluang gol 0..1 = kiperProb × faktor jalur × (1 − tackleRisk). */
  goalProb: number;
  /** Peluang lolos sebaran + kiper saja (tanpa bek). */
  keeperProb: number;
  /** Peluang bola tetap di dalam tiang (hanya sebaran). */
  onTargetProb: number;
  /** Peluang bola direbut bek sebelum dilepas (selama charge). */
  tackleRisk: number;
  /** Faktor jangkau per bek (kontak langsung & kejar) — untuk kalibrasi ulang peluang rebut per laga. */
  tackleTerms: TackleTerm[];
  laneClear: boolean;
  guaranteed: boolean;
  releaseX: number;
  releaseZ: number;
  gkX: number;
  gkZ: number;
  distToGoal: number;
}

export interface ShotPlanOptions {
  lagSec?: number;
  /** Basis reaksi_kiper lawan (mudah 0.52, sedang 0.32, sulit 0.25). Default sulit (terburuk). */
  gkReactionSec?: number;
  /**
   * Jeda dari perintah tendang sampai bola benar-benar lepas (telemetri 2 Des: ±168 ms, konstan).
   * Selama jeda ini pemain tetap membawa bola, kiper bergeser, dan bek mengejar.
   */
  releaseLatencySec?: number;
  /** Peluang rebut bek yang harus mengejar dulu (dikalibrasi dari hasil tembakan). */
  tackleSuccessProb?: number;
  /** Peluang minimum agar dianggap pasti gol. */
  guaranteeProb?: number;
  /** Daftar lama tahan (detik) yang dicoba; default semua. */
  holds?: readonly number[];
  /** Jarak antar titik target di mulut gawang (m); default 0.05. */
  zStep?: number;
  /** Anggap kiper sudah di posisi rumusnya (untuk menilai pocket tujuan giring). */
  gkSettled?: boolean;
}

/** Basis reaksi_kiper per level bot (config `bot.*.reaksi_kiper`). */
export const GK_REACTION_LEVELS = { sulit: 0.25, sedang: 0.32, mudah: 0.52 } as const;

const SHOT_HOLDS: readonly number[] = [0.17, 0.26, 0.34, 0.44, 0.55, 0.66, 0.78];
const POCKET_HOLDS: readonly number[] = [0.26, 0.44];

/** Titik kuadratur T = (U1+U2+U3+U4 − 2)·√3 (Irwin-Hall 4, σ = 1) dengan bobot pdf ternormalisasi. */
const SPREAD_QUAD: ReadonlyArray<{ t: number; w: number }> = (() => {
  const pdfS = (x: number): number => {
    const y = x > 2 ? 4 - x : x;
    if (y <= 0) return 0;
    if (y <= 1) return (y * y * y) / 6;
    return (-3 * y * y * y + 12 * y * y - 12 * y + 4) / 6;
  };
  const pts: { t: number; w: number }[] = [];
  const n = 15;
  for (let i = 0; i < n; i++) {
    const t = -3.3 + (6.6 * (i + 0.5)) / n;
    pts.push({ t, w: pdfS(t / Math.sqrt(3) + 2) });
  }
  const sum = pts.reduce((a, p) => a + p.w, 0);
  return pts.map((p) => ({ t: p.t, w: p.w / sum }));
})();
const REACTION_SCALES = [0.8, 0.9, 1.0, 1.1, 1.2];

/**
 * Rebut bot (config `rebut` + `pemain`): lari kencang 6.3 m/s × kecepatan bot, terjang 7.6 m/s
 * selama 0.26 s (≈ +0.6 m), jangkau 0.85 m, peluang berhasil 0.5–0.82. Bot berpikir tiap ~0.16 s.
 *
 * Dua jenis ancaman dipisah: bek yang sudah dalam jangkauan saat charge mulai (kontak) dan bek yang
 * harus mengejar dulu. Telemetri 2 Des 23:55: satu angka global turun ke batas bawah 0.15 karena
 * bek pengejar jarang benar-benar merebut, sehingga bek yang menempel (0.07 m) ikut dinilai 15%.
 */
export const TACKLE_MODEL = {
  reach: 0.85,
  lunge: 0.6,
  runSpeed: 6.2,
  thinkSec: 0.12,
  /** Bek sudah menempel bola: 2 dari 4 tembakan dengan bek < 1 m direbut (telemetri 2 Des), sesuai sim ≥ 0.5. */
  contactProb: 0.5,
  /** Bek yang harus mengejar dulu (MLE telemetri 2 Des ≤ 0.15 untuk model gabungan); dikalibrasi ulang per laga. */
  successProb: 0.2
} as const;

/** Faktor 0..1 satu bek: `contact` = sudah dalam jangkauan saat charge mulai, `chase` = sempat mengejar. */
export interface TackleTerm {
  contact: number;
  chase: number;
}

/**
 * Jeda awal perintah lepas → bola tampak lepas sebelum ada sampel laga ini. Log liga 3 Des 2026:
 * 17 tembakan berpasangan 214–487 ms (median ±265 ms); nilai lama 0,17 berasal dari atribusi yang salah.
 */
export const DEFAULT_RELEASE_LATENCY_SEC = 0.24;

interface ShotCtx {
  attackDir: number;
  goalX: number;
  lagSec: number;
  latencySec: number;
  tackleProb: number;
  reactBase: number;
  stam: number;
  stamFactor: number;
  /** Laju pemain sekarang (m/s) — awal akselerasi bawa bola selama charge. */
  meSpeed: number;
  gk: Player | undefined;
  blockers: Player[];
  tacklers: Player[];
  guaranteeProb: number;
}

function makeShotCtx(state: FutsalState, me: Player, options: ShotPlanOptions): ShotCtx {
  const attackDir = me.tim === 0 ? 1 : -1;
  const stam = clamp(me.stamina ?? 1, 0, 1);
  const players = state.pemain || [];
  return {
    attackDir,
    goalX: attackDir * FIELD.halfLength,
    lagSec: clamp(options.lagSec ?? 0.03, 0, 0.2),
    latencySec: clamp(options.releaseLatencySec ?? DEFAULT_RELEASE_LATENCY_SEC, 0, 0.4),
    tackleProb: clamp(options.tackleSuccessProb ?? TACKLE_MODEL.successProb, 0.05, 0.9),
    reactBase: options.gkReactionSec ?? SHOT_MODEL.gkReactionSec,
    stam,
    stamFactor: stam < SHOT_MODEL.staminaWeak ? 0.78 + 0.22 * (stam / SHOT_MODEL.staminaWeak) : 1,
    meSpeed: Math.hypot(me.vx || 0, me.vz || 0),
    gk: players.find((p) => p.tim !== me.tim && p.kiper),
    blockers: players.filter((p) => p.id !== me.id && !p.kiper && isActive(p)),
    tacklers: players.filter((p) => p.tim !== me.tim && !p.kiper && isActive(p)),
    guaranteeProb: options.guaranteeProb ?? 0.9
  };
}

/**
 * Faktor jangkau tiap bek selama bola dibawa dari (ax,az) ke (bx,bz) dalam `exposureSec` detik:
 * `contact` bila bek sudah dalam jangkau+terjang dari bola saat charge mulai, `chase` bila bek bisa
 * mencapai titik bola (awal/tengah/akhir) tepat waktu. Bek yang masih jeda rebut tidak mengancam.
 */
export function chargeTackleTerms(tacklers: readonly Player[], ax: number, az: number, bx: number, bz: number,
  exposureSec: number): TackleTerm[] {
  const t = TACKLE_MODEL;
  const terms: TackleTerm[] = [];
  for (const opp of tacklers) {
    const cooldown = Math.max(0, opp.jedaRebut || 0);
    const contact = cooldown > 0 ? 0 : clamp((t.reach + t.lunge - Math.hypot(opp.x - ax, opp.z - az)) / t.lunge, 0, 1);
    let chase = 0;
    for (const f of [0, 0.5, 1]) {
      const tAvail = f * exposureSec - cooldown;
      if (tAvail < 0) continue;
      const px = ax + (bx - ax) * f;
      const pz = az + (bz - az) * f;
      const reach = t.reach + t.lunge + t.runSpeed * Math.max(0, tAvail - t.thinkSec);
      const margin = reach - Math.hypot(opp.x - px, opp.z - pz);
      chase = Math.max(chase, clamp(margin / 1.2 + 0.5, 0, 1));
    }
    if (contact > 0 || chase > 0) terms.push({ contact, chase });
  }
  return terms;
}

/** Gabungkan faktor jangkau jadi peluang direbut: tiap bek ambil ancaman terbesar (kontak vs kejar). */
export function tackleRiskFromTerms(terms: readonly TackleTerm[], chaseProb: number = TACKLE_MODEL.successProb,
  contactProb: number = TACKLE_MODEL.contactProb): number {
  let survive = 1;
  for (const term of terms) survive *= 1 - Math.max(contactProb * term.contact, chaseProb * term.chase);
  return 1 - survive;
}

/** Peluang bola direbut selama charge (lihat `chargeTackleTerms`). */
export function chargeTackleRisk(tacklers: readonly Player[], ax: number, az: number, bx: number, bz: number,
  exposureSec: number, successProb: number = TACKLE_MODEL.successProb): number {
  return tackleRiskFromTerms(chargeTackleTerms(tacklers, ax, az, bx, bz, exposureSec), successProb);
}

/**
 * Menilai satu tembakan: power dari `hold`, bola dibawa `carrySec` detik ke arah bidik, kiper bergeser
 * selama `gkMoveSec`, bek mengejar selama `exposureSec`, lalu tiap kemungkinan sebaran dicek terhadap
 * tiang dan jangkauan kiper (berdiri sebelum reaksi, terjun sesudahnya).
 */
function evaluateShot(ctx: ShotCtx, ball: { x: number; z: number }, hold: number, carrySec: number,
  gkMoveSec: number, exposureSec: number, targetZ: number, gkSettled: boolean): ShotPlan | null {
  const m = SHOT_MODEL;
  const { attackDir, goalX, gk } = ctx;
  const s = clamp(hold / m.holdFullSec, 0.15, 1);
  const speed = (m.speedMin + (m.speedMax - m.speedMin) * s) * ctx.stamFactor;
  const spreadDeg = m.spreadBase + m.spreadPower * s * s + m.spreadTired * (1 - ctx.stam);
  const carry = carryDistance(ctx.meSpeed, carrySec);
  const aim = computeAssistAimDir(ball.x, ball.z, goalX, targetZ);
  const rx = ball.x + aim.dx * carry;
  const rz = ball.z + aim.dz * carry;
  const depth = (goalX - rx) * attackDir;
  if (depth < 0.4 || Math.abs(rz) > FIELD.halfWidth - 0.3) return null;
  // Lepas terlalu dekat garis gawang: sudut sempit & kiper menempel.
  let closePenalty = depth < 1.2 ? 0.3 : 1;

  // Posisi kiper saat bola lepas: rumus posisi kiper sim (maju o meter di garis bola→gawang).
  let gkX = goalX - attackDir * 0.6;
  let gkZ = 0;
  if (gk) {
    const l = Math.max(0.5, Math.hypot(rx - goalX, rz));
    const o = clamp(0.6 + 0.09 * l, 0.6, 2.4);
    const tx = goalX + ((rx - goalX) / l) * o;
    const tz = clamp((rz / l) * o * 1.2, -FIELD.goalHalfWidth + 0.25, FIELD.goalHalfWidth - 0.25);
    const dist = Math.hypot(tx - gk.x, tz - gk.z);
    const step = gkSettled || dist < 1e-6 ? 1 : 1 - gkRemainingDist(dist, gkMoveSec) / dist;
    gkX = gk.x + (tx - gk.x) * step;
    gkZ = gk.z + (tz - gk.z) * step;
    // Bola giring terlalu dekat kiper = disergap (tetap dinilai agar tembakan darurat masih ada).
    // Telemetri: tak pernah disergap saat jarak lepas ≥ 1.4 m (sergap sim 1.09 m).
    if (Math.hypot(rx - gkX, rz - gkZ) < m.gkSergap + 0.15) closePenalty *= 0.1;
  }

  const u0 = Math.atan2(targetZ - rz, goalX - rx);
  let onTarget = 0;
  let keeperProb = 0;
  for (const q of SPREAD_QUAD) {
    const u = u0 + q.t * spreadDeg * DEG;
    const c = Math.cos(u);
    if (c * attackDir <= 0.05) continue;
    const zGoal = rz + (goalX - rx) * Math.tan(u);
    if (Math.abs(zGoal) >= m.postInnerZ) continue;
    onTarget += q.w;
    if (!gk) { keeperProb += q.w; continue; }
    const dxGk = gkX - rx;
    const lateral = Math.abs(rz + dxGk * Math.tan(u) - gkZ) * Math.abs(c);
    const tGk = Math.max(0, dxGk / (speed * c));
    let beaten = 0;
    for (const rs of REACTION_SCALES) {
      const dive = tGk - ctx.reactBase * rs;
      const reach = dive <= 0
        ? m.gkReach
        : m.gkDiveShift + m.gkDiveReach + m.gkDiveSpeed * Math.max(0, Math.min(dive, m.gkDiveSec) - 0.04);
      if (lateral > reach) beaten++;
    }
    keeperProb += (q.w * beaten) / REACTION_SCALES.length;
  }

  const zLo = rz + (goalX - rx) * Math.tan(u0 - 2 * spreadDeg * DEG);
  const zHi = rz + (goalX - rx) * Math.tan(u0 + 2 * spreadDeg * DEG);
  const { blockers } = ctx;
  // Jalur bawa bola selama charge, lalu jalur tembak dari titik lepas maupun posisi bola sekarang.
  const laneClear = isSegmentClear(blockers, ball.x, ball.z, rx, rz, 0.75, 0, 0.75) &&
    [zLo, targetZ, zHi].every((zt) =>
      isSegmentClear(blockers, ball.x, ball.z, goalX, zt, 0.85, 0, 0.95) &&
      isSegmentClear(blockers, rx, rz, goalX, zt, 0.85, 0, 0.95) &&
      isSegmentClear(blockers, rx, rz, goalX, zt, 0.85, exposureSec + 0.12, 0.95));
  const tackleTerms = chargeTackleTerms(ctx.tacklers, ball.x, ball.z, rx, rz, exposureSec + ctx.lagSec);
  const tackleRisk = tackleRiskFromTerms(tackleTerms, ctx.tackleProb);
  const goalProb = keeperProb * (laneClear ? 1 : 0.15) * (1 - tackleRisk) * closePenalty;
  return {
    holdSec: hold,
    chargeMs: Math.round(hold * 1000),
    targetZ,
    speed,
    spreadDeg,
    goalProb,
    keeperProb,
    onTargetProb: onTarget,
    tackleRisk,
    tackleTerms,
    laneClear,
    guaranteed: laneClear && goalProb >= ctx.guaranteeProb,
    releaseX: rx,
    releaseZ: rz,
    gkX,
    gkZ,
    distToGoal: Math.hypot(goalX - ball.x, ball.z)
  };
}

function targetGrid(step: number): number[] {
  const n = Math.floor(1.3 / step + 1e-9);
  const out: number[] = [];
  for (let i = -n; i <= n; i++) out.push(Math.round(i * step * 1000) / 1000);
  return out;
}

/**
 * Menilai semua kombinasi lama tahan × titik target dan memilih tembakan dengan peluang gol tertinggi
 * (sebaran acak, reaksi & terjun kiper, tiang, jalur bek, dan risiko direbut selama charge).
 */
export function planShot(state: FutsalState, me: Player, ball: { x: number; z: number },
  options: ShotPlanOptions = {}): ShotPlan | null {
  const ctx = makeShotCtx(state, me, options);
  const grid = targetGrid(options.zStep ?? 0.05);
  let best: ShotPlan | null = null;
  let bestScore = -Infinity;
  for (const hold of options.holds ?? SHOT_HOLDS) {
    for (const targetZ of grid) {
      const win = hold + ctx.latencySec;
      const plan = evaluateShot(ctx, ball, hold, win + ctx.lagSec, win, win, targetZ, Boolean(options.gkSettled));
      if (!plan) continue;
      // Utamakan peluang, lalu charge tersingkat.
      const score = plan.goalProb - hold * 0.04;
      if (score > bestScore) {
        bestScore = score;
        best = plan;
      }
    }
  }
  return best;
}

/**
 * Bidik ulang di tengah charge: power sudah terkunci (`holdSec`), tetapi game hanya membaca arah
 * joystick saat tombol dilepas dan kiper baru bereaksi sesudahnya, jadi titik target dipilih ulang
 * dari posisi bola & kiper terbaru. Target lama dipertahankan kecuali yang baru jelas lebih baik.
 */
export function reaimShot(state: FutsalState, me: Player, ball: { x: number; z: number }, holdSec: number,
  remainingSec: number, currentTargetZ: number, options: ShotPlanOptions = {}): ShotPlan | null {
  const ctx = makeShotCtx(state, me, options);
  // Bola baru lepas setelah sisa tahan + jeda kirim perintah.
  const remain = clamp(remainingSec, 0, 1) + ctx.latencySec;
  const evalZ = (z: number): ShotPlan | null =>
    evaluateShot(ctx, ball, holdSec, remain + ctx.lagSec, remain, remain, z, false);
  const current = evalZ(currentTargetZ);
  const side = Math.sign(currentTargetZ);
  let best = current;
  let bestSame = current;
  for (const z of targetGrid(options.zStep ?? 0.05)) {
    const plan = evalZ(z);
    if (!plan) continue;
    if (!best || plan.goalProb > best.goalProb) best = plan;
    if (Math.sign(z) === side && (!bestSame || plan.goalProb > bestSame.goalProb)) bestSame = plan;
  }
  // Pindah sisi hanya bila jelas lebih baik; di sisi yang sama geser target kecil saja bila perlu.
  if (best && (!bestSame || best.goalProb > bestSame.goalProb + 0.06)) return best;
  if (current && bestSame && current.goalProb >= bestSame.goalProb - 0.02) return current;
  return bestSame;
}

/** Nilai satu tembakan tertentu (lama tahan & target tetap) — dipakai kalibrasi level kiper. */
export function evaluateShotAt(state: FutsalState, me: Player, ball: { x: number; z: number }, holdSec: number,
  targetZ: number, options: ShotPlanOptions = {}): ShotPlan | null {
  const ctx = makeShotCtx(state, me, options);
  const win = holdSec + ctx.latencySec;
  return evaluateShot(ctx, ball, holdSec, win + ctx.lagSec, win, win, targetZ, false);
}

/** Peluang gol cepat bila pemain sudah berdiri di pocket (px, pz) dan kiper sudah menyesuaikan posisi. */
export function pocketGoalProb(state: FutsalState, me: Player, px: number, pz: number,
  options: ShotPlanOptions = {}): number {
  const meAt: Player = { ...me, x: px, z: pz, vx: 0, vz: 0 };
  const plan = planShot(state, meAt, { x: px, z: pz }, { ...options, holds: POCKET_HOLDS, zStep: 0.1, gkSettled: true });
  return plan ? plan.goalProb : 0;
}

export function evaluateTeammates(state: FutsalState, me: Player, attackDir: number,
  options: { allowBackPass?: boolean } = {}): PassOption[] {
  const players = state.pemain || [];
  const teammates = players.filter((p) => p.tim === me.tim && p.id !== me.id && !p.kiper);
  const opponents = players.filter((p) => p.tim !== me.tim && isActive(p));
  const minForward = options.allowBackPass ? -4.0 : -2.0;

  const ranked: PassOption[] = [];
  for (const mate of teammates) {
    const forwardGain = (mate.x - me.x) * attackDir;
    if (forwardGain < minForward) continue;

    const distToMate = Math.hypot(mate.x - me.x, mate.z - me.z);
    if (distToMate < 2.0 || distToMate > 18.5) continue;

    const leadX = clamp(mate.x + (mate.vx || 0) * 0.22, -FIELD.halfLength + 1, FIELD.halfLength - 1);
    const leadZ = clamp(mate.z + (mate.vz || 0) * 0.22, -FIELD.halfWidth + 1, FIELD.halfWidth - 1);

    let minOppDist = Infinity;
    for (const opp of opponents) {
      const dNow = Math.hypot(opp.x - leadX, opp.z - leadZ);
      const dPred = Math.hypot(opp.x + (opp.vx || 0) * 0.22 - leadX, opp.z + (opp.vz || 0) * 0.22 - leadZ);
      const d = Math.min(dNow, dPred);
      if (d < minOppDist) minOppDist = d;
    }

    const laneClear = isPassLaneClear(state, me, leadX, leadZ, 0.78);
    const score =
      forwardGain * 1.35 +
      Math.min(minOppDist, 7.0) * 2.1 -
      distToMate * 0.22 +
      (laneClear ? 3.5 : -6.0);

    ranked.push({ mate, score, forwardGain, minOppDist, distToMate, laneClear, leadX, leadZ });
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}

function chooseHighPotentialShotPocket(state: FutsalState, me: Player, goalTarget: PointXZ, attackDir: number,
  oppGk: Player | undefined, shotOptions: ShotPlanOptions = {}): PointXZ {
  const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && !p.kiper && isActive(p));
  const oppGkPredZ = oppGk ? clamp(oppGk.z + (oppGk.vz || 0) * 0.2, -1.35, 1.35) : 0;
  const oppSideSign = me.z >= 0 ? -1 : 1;

  const first = { x: goalTarget.x - attackDir * 5.2, z: clamp(me.z * 0.2, -1.2, 1.2), bonus: 1.2 };
  const pockets = [
    first,
    { x: goalTarget.x - attackDir * 5.0, z: oppSideSign * 1.5, bonus: 1.0 },
    { x: goalTarget.x - attackDir * 4.8, z: oppSideSign * 2.8, bonus: -0.2 },
    { x: goalTarget.x - attackDir * 5.4, z: -oppSideSign * 1.8, bonus: -0.6 },
    // Busur 4.6 m dari gawang: posisi tembak dengan peluang model tertinggi.
    { x: goalTarget.x - attackDir * 4.6, z: 0.6, bonus: 0.4 },
    { x: goalTarget.x - attackDir * 4.6, z: -0.6, bonus: 0.4 },
    { x: goalTarget.x - attackDir * 4.2, z: oppSideSign * 1.9, bonus: 0.2 }
  ];

  let best: PointXZ = first;
  let bestScore = -Infinity;

  for (const p of pockets) {
    const px = clamp(p.x, -FIELD.halfLength + 2.0, FIELD.halfLength - 2.0);
    const pz = clamp(p.z, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);

    let minOppDist = Infinity;
    for (const opp of opponents) {
      const ox = opp.x + (opp.vx || 0) * 0.18;
      const oz = opp.z + (opp.vz || 0) * 0.18;
      const d = Math.hypot(ox - px, oz - pz);
      if (d < minOppDist) minOppDist = d;
    }

    const pathClear = isSegmentClear(opponents, me.x, me.z, px, pz, 0.78, 0);
    const gkPredX = oppGk ? oppGk.x + (oppGk.vx || 0) * 0.14 : goalTarget.x;
    const hasOpenCorner = [-0.95, 0.95].some((cz) => {
      const gkFree =
        !oppGk ||
        (Math.abs(cz - oppGkPredZ) >= 0.48 &&
          pointToSegmentDist(gkPredX, oppGkPredZ, px, pz, goalTarget.x, cz) >= 0.65);
      const laneOpen = isSegmentClear(opponents, px, pz, goalTarget.x, cz, 0.75, 0);
      return gkFree && laneOpen;
    });
    const gkDist = oppGk ? Math.hypot(oppGk.x - px, oppGk.z - pz) : Infinity;
    const gkSafePenalty = gkDist < 2.4 ? (2.4 - gkDist) * 8.0 : 0;
    const awayFromGkBonus = oppGk && Math.sign(pz || 1) !== Math.sign(oppGkPredZ || 1) ? 1.1 : 0;
    const travelDist = Math.hypot(px - me.x, pz - me.z);

    // Peluang gol model dari pocket (kiper sudah menyesuaikan) menjadi bobot utama.
    const pocketProb = pocketGoalProb(state, me, px, pz, shotOptions);
    const score =
      pocketProb * 9.0 +
      (hasOpenCorner ? 2.0 : -2.0) +
      (pathClear ? 3.2 : -3.5) +
      Math.min(minOppDist, 3.2) * 1.6 +
      awayFromGkBonus +
      p.bonus -
      travelDist * 0.35 -
      gkSafePenalty;

    if (score > bestScore) {
      bestScore = score;
      best = { x: px, z: pz };
    }
  }
  return best;
}

export function evaluateDribbleHeading(state: FutsalState, me: Player, goalTarget: PointXZ, attackDir: number,
  options: { isRepositioning?: boolean; prevMoveX?: number | undefined; prevMoveZ?: number | undefined } = {}) {
  const isRepositioning = Boolean(options.isRepositioning);
  const prevMoveX = typeof options.prevMoveX === "number" ? options.prevMoveX : 0;
  const prevMoveZ = typeof options.prevMoveZ === "number" ? options.prevMoveZ : 0;
  const hasPrevMove =
    typeof options.prevMoveX === "number" &&
    typeof options.prevMoveZ === "number" &&
    Math.hypot(prevMoveX, prevMoveZ) > 0.1;
  const prevLen = hasPrevMove ? Math.hypot(prevMoveX, prevMoveZ) : 1;
  const prevUx = hasPrevMove ? prevMoveX / prevLen : 0;
  const prevUz = hasPrevMove ? prevMoveZ / prevLen : 0;
  const dxGoal = goalTarget.x - me.x;
  const dzGoal = goalTarget.z - me.z;
  const distToGoal = Math.hypot(dxGoal, dzGoal) || 1;
  const goalDirX = dxGoal / distToGoal;
  const goalDirZ = dzGoal / distToGoal;
  const goalAngle = Math.atan2(goalDirZ, goalDirX);

  const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && isActive(p));
  const oppGk = opponents.find((p) => p.kiper);
  const fieldOpps = opponents.filter((p) => !p.kiper);
  const teammates = (state.pemain || []).filter((p) => p.tim === me.tim && p.id !== me.id && !p.kiper);
  const oppGoalX = me.tim === 0 ? FIELD.halfLength : -FIELD.halfLength;

  let nearestOppDist = Infinity;
  let hasFrontThreat = false;
  let frontThreatCount = 0;
  for (const opp of opponents) {
    const toOppX = opp.x - me.x;
    const toOppZ = opp.z - me.z;
    const d = Math.hypot(toOppX, toOppZ);
    if (d < nearestOppDist) nearestOppDist = d;
    if (d < 4.4 && ((toOppX / (d || 1)) * goalDirX + (toOppZ / (d || 1)) * goalDirZ) > -0.2) {
      hasFrontThreat = true;
      if (!opp.kiper) frontThreatCount++;
    }
  }

  const multiTrap = frontThreatCount >= 2;
  const candidateDegs =
    isRepositioning || multiTrap
      ? [0, 22, -22, 44, -44, 68, -68, 95, -95, 125, -125, 155, -155]
      : [0, 22, -22, 44, -44];
  let best: { moveX: number; moveZ: number; deg: number; score: number } | null = null;

  for (const deg of candidateDegs) {
    const ang = goalAngle + (deg * Math.PI) / 180;
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);

    const p0x = clamp(me.x + ux * 0.78, -FIELD.halfLength, FIELD.halfLength);
    const p0z = clamp(me.z + uz * 0.78, -FIELD.halfWidth, FIELD.halfWidth);
    const p1x = clamp(me.x + ux * 1.48, -FIELD.halfLength, FIELD.halfLength);
    const p1z = clamp(me.z + uz * 1.48, -FIELD.halfWidth, FIELD.halfWidth);
    const p2x = clamp(me.x + ux * 2.95, -FIELD.halfLength, FIELD.halfLength);
    const p2z = clamp(me.z + uz * 2.95, -FIELD.halfWidth, FIELD.halfWidth);

    let score = isRepositioning
      ? (ux * goalDirX + uz * goalDirZ) * 3.4 - ux * attackDir * 0.6
      : ux * attackDir * 3.4 + (ux * goalDirX + uz * goalDirZ) * 3.0;

    if (distToGoal < 14) {
      score -= Math.abs(p2z) * 0.08;
    }

    if (Math.abs(me.z + uz * 2.95) > FIELD.halfWidth - 1.15) {
      score -= 10 * (Math.abs(me.z + uz * 2.95) - (FIELD.halfWidth - 1.15));
    }
    if (p2x * attackDir < -FIELD.halfLength + 1.4) {
      score -= 7.0;
    }
    // Cegah menggiring ke garis belakang gawang lawan (out bola kiper) terutama di posisi sayap/sudut sempit
    const rawP1x = me.x + ux * 1.48;
    const rawP2x = me.x + ux * 2.95;
    if (rawP1x * attackDir > FIELD.halfLength - 1.35 && (isRepositioning || Math.abs(p1z) > FIELD.goalHalfWidth + 0.3)) {
      score -= 14;
    }
    if (rawP2x * attackDir > FIELD.halfLength - 0.8 && (isRepositioning || Math.abs(p2z) > FIELD.goalHalfWidth + 0.45)) {
      score -= 10;
    }

    let minOppD0 = Infinity;
    const d0Lim = multiTrap ? 1.24 : 1.16;
    const d1Lim = multiTrap ? 1.28 : 1.18;
    for (const opp of fieldOpps) {
      // Prediksi ketat saat duel 1v1; tambah p2 hanya saat dikepung 2+ lawan
      const ox0 = opp.x + (opp.vx || 0) * 0.12;
      const oz0 = opp.z + (opp.vz || 0) * 0.12;
      const ox1 = opp.x + (opp.vx || 0) * 0.22;
      const oz1 = opp.z + (opp.vz || 0) * 0.22;
      const ox2 = opp.x + (opp.vx || 0) * 0.42;
      const oz2 = opp.z + (opp.vz || 0) * 0.42;
      const d0 = Math.hypot(p0x - ox0, p0z - oz0);
      const d1 = Math.hypot(p1x - ox1, p1z - oz1);
      const d2 = Math.hypot(p2x - ox2, p2z - oz2);
      if (d0 < minOppD0) minOppD0 = d0;

      // Jika lawan sedang cooldown rebut (jedaRebut > 0.25s), berani terobos duel
      const riskScale = (opp.jedaRebut || 0) > 0.25 ? 0.3 : 1.0;

      if (d0 < d0Lim) score -= 26 * riskScale * (d0Lim - d0);
      if (d1 < d1Lim) score -= 14 * riskScale * (d1Lim - d1);
      if (multiTrap && d2 < 1.45) score -= 5.0 * riskScale * (1.45 - d2);

      if ((opp.rebutT || 0) > 0) {
        const dLunge = Math.hypot(p0x - ox0, p0z - oz0);
        if (dLunge < 1.48) score -= 18 * (1.48 - dLunge);
      }
    }

    // Hindari menabrak kawan sendiri di jalur dribble agar tidak terhalang saat mau menembak
    for (const tm of teammates) {
      const tx0 = tm.x + (tm.vx || 0) * 0.14;
      const tz0 = tm.z + (tm.vz || 0) * 0.14;
      const dt0 = Math.hypot(p0x - tx0, p0z - tz0);
      if (dt0 < 1.05) score -= 10 * (1.05 - dt0);
    }

    if (!isRepositioning && nearestOppDist < 3.0 && Math.abs(deg) >= 22 && Math.abs(deg) <= 44 && minOppD0 >= 1.2) {
      score += 1.6;
    }
    if (!isRepositioning && !multiTrap && Math.abs(deg) >= 68) {
      score -= Math.abs(deg) >= 95 ? 8.5 : 4.2;
    }

    if (oppGk) {
      const inBox0 = Math.hypot(p0x - oppGoalX, p0z) < 6.4;
      const inBox1 = Math.hypot(p1x - oppGoalX, p1z) < 6.4;
      const inBox2 = Math.hypot(p2x - oppGoalX, p2z) < 6.4;
      const gkPredX = oppGk.x + (oppGk.vx || 0) * 0.16;
      const gkPredZ = oppGk.z + (oppGk.vz || 0) * 0.16;
      if (inBox0) {
        const dGk0 = Math.hypot(p0x - gkPredX, p0z - gkPredZ);
        if (dGk0 < 2.15) score -= 32 * (2.15 - dGk0);
      }
      if (inBox1) {
        const dGk1 = Math.hypot(p1x - gkPredX, p1z - gkPredZ);
        if (dGk1 < 2.25) score -= 24 * (2.25 - dGk1);
      }
      if (inBox2) {
        const dGk2 = Math.hypot(p2x - gkPredX, p2z - gkPredZ);
        if (dGk2 < 1.85) score -= 12 * (1.85 - dGk2);
      }
    }

    if (typeof me.arah === "number") {
      score += 0.6 * (Math.cos(me.arah) * ux + Math.sin(me.arah) * uz);
    }
    if (hasPrevMove) {
      score += 2.2 * (prevUx * ux + prevUz * uz);
    }

    // Hindari memutar arah mundur saat duel (kecuali sedang sengaja mundur/tarik ke tengah cari posisi tembak)
    if (!isRepositioning && Math.abs(deg) > 95 && nearestOppDist < 3.5) {
      score -= 6.0;
    }

    if (!best || score > best.score) {
      best = { moveX: ux, moveZ: uz, deg, score };
    }
  }

  const chosen = best || { moveX: goalDirX, moveZ: goalDirZ, deg: 0, score: 0 };
  const isJuking =
    (hasFrontThreat && nearestOppDist < 4.4) ||
    (nearestOppDist < 2.6 && Math.abs(chosen.deg) >= 20);

  return {
    moveX: chosen.moveX,
    moveZ: chosen.moveZ,
    angleDiffDeg: chosen.deg,
    nearestOppDist,
    isJuking
  };
}

function getTeammateSlotInfo(state: FutsalState, me: Player, excludeIds: number[] = []) {
  const excludeSet = new Set(excludeIds);
  const active = (state.pemain || []).filter(
    (p) => p.tim === me.tim && !p.kiper && !excludeSet.has(p.id) && (isActive(p) || p.id === me.id)
  );
  active.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const slotIdx = Math.max(0, active.findIndex((p) => p.id === me.id));
  const others = (state.pemain || []).filter(
    (p) => p.tim === me.tim && p.id !== me.id && !p.kiper && !excludeSet.has(p.id)
  );
  return {
    slotIdx,
    slotCount: Math.max(1, active.length),
    others
  };
}

const OFFBALL_ROLES: ReadonlySet<string> = new Set(["support", "intercept", "chase", "contain", "reset"]);

function applyTeammateSeparation(state: FutsalState, me: Player, decision: FutsalDecision): FutsalDecision {
  if (!decision || !state || !me) return decision;
  if (!OFFBALL_ROLES.has(decision.role)) return decision;

  const teammates = (state.pemain || []).filter(
    (p) => p.tim === me.tim && p.id !== me.id && !p.kiper && isActive(p)
  );
  if (teammates.length === 0) return decision;

  const SEPARATION_RADIUS = 2.2;
  const HOLD_SEPARATION_RADIUS = 1.65;
  let repX = 0;
  let repZ = 0;
  let minTmDist = Infinity;
  let nearestTm: Player | null = null;

  for (const tm of teammates) {
    const tx = tm.x + (tm.vx || 0) * 0.12;
    const tz = tm.z + (tm.vz || 0) * 0.12;
    const dxPred = me.x - tx;
    const dzPred = me.z - tz;
    const dPred = Math.hypot(dxPred, dzPred);
    const dxCur = me.x - tm.x;
    const dzCur = me.z - tm.z;
    const dCur = Math.hypot(dxCur, dzCur);
    const effDist = Math.min(dPred, dCur);

    if (effDist < minTmDist) {
      minTmDist = effDist;
      nearestTm = tm;
    }

    if (effDist < SEPARATION_RADIUS) {
      let ux;
      let uz;
      if (effDist < 0.05) {
        const ang = ((me.id > tm.id ? 1 : -1) * Math.PI) / 4 + ((me.id || 0) % 4) * (Math.PI / 2);
        ux = Math.cos(ang);
        uz = Math.sin(ang);
      } else if (dCur <= dPred) {
        ux = dxCur / dCur;
        uz = dzCur / dCur;
      } else {
        ux = dxPred / dPred;
        uz = dzPred / dPred;
      }
      const weight =
        Math.pow((SEPARATION_RADIUS - effDist) / SEPARATION_RADIUS, 1.35) * (effDist < 1.25 ? 2.6 : 1.4);
      repX += ux * weight;
      repZ += uz * weight;
    }
  }

  if (repX === 0 && repZ === 0) return decision;

  const desLen = Math.hypot(decision.moveX, decision.moveZ);
  if (desLen < 1e-4) {
    if (minTmDist < HOLD_SEPARATION_RADIUS) {
      return {
        ...decision,
        moveX: repX,
        moveZ: repZ
      };
    }
    return decision;
  }

  const desX = decision.moveX / desLen;
  const desZ = decision.moveZ / desLen;
  let outX = desX + repX * 1.15;
  let outZ = desZ + repZ * 1.15;

  if (nearestTm && minTmDist < 1.25) {
    const toTmX = nearestTm.x - me.x;
    const toTmZ = nearestTm.z - me.z;
    if (desX * toTmX + desZ * toTmZ > 0) {
      const sideSign = (me.id || 0) % 2 === 0 ? 1 : -1;
      outX += -desZ * sideSign * 0.9;
      outZ += desX * sideSign * 0.9;
    }
  }

  const outLen = Math.hypot(outX, outZ) || 1;
  const scale = Math.max(1, desLen);
  return {
    ...decision,
    moveX: (outX / outLen) * scale,
    moveZ: (outZ / outLen) * scale
  };
}

function chooseSupportPosition(state: FutsalState, me: Player, owner: Player, attackDir: number,
  options: { prevTargetX?: number | undefined; prevTargetZ?: number | undefined } = {}): PointXZ {
  const primaryX = clamp(owner.x + attackDir * 6.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5);
  const primaryZ = owner.z >= 0 ? -4.5 : 4.5;
  const first = { x: primaryX, z: primaryZ, bonus: 0.4 };
  const candidates = [
    first,
    { x: clamp(owner.x + attackDir * 5.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? 5.2 : -5.2, bonus: 0 },
    { x: clamp(owner.x + attackDir * 10.0, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? -5.8 : 5.8, bonus: 0.1 },
    { x: clamp(owner.x + attackDir * 3.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: 0, bonus: -0.2 },
    { x: clamp(owner.x - attackDir * 3.2, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? -4.2 : 4.2, bonus: -0.8 },
    { x: clamp(owner.x + attackDir * 9.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? 4.8 : -4.8, bonus: -0.1 }
  ];

  const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && isActive(p));
  const slotInfo = getTeammateSlotInfo(state, me, [owner.id]);
  const otherTeammates = slotInfo.others;
  const hasMultiSupport = otherTeammates.length > 0;
  const preferredIdx = slotInfo.slotIdx % candidates.length;

  let bestSpot = first;
  let bestScore = -Infinity;
  const prevTargetX = options.prevTargetX;
  const prevTargetZ = options.prevTargetZ;
  const hasPrevTarget = typeof prevTargetX === "number" && typeof prevTargetZ === "number";

  for (const [idx, c] of candidates.entries()) {
    let minOpp = Infinity;
    for (const opp of opponents) {
      const d = Math.hypot(opp.x - c.x, opp.z - c.z);
      if (d < minOpp) minOpp = d;
    }
    const laneClear = isSegmentClear(opponents, owner.x, owner.z, c.x, c.z, 0.9, 0);
    if (!hasMultiSupport && idx === 0 && minOpp >= 2.8 && laneClear) {
      return c;
    }
    const distFromMe = Math.hypot(c.x - me.x, c.z - me.z);
    const prevBonus =
      hasPrevTarget && Math.hypot(c.x - prevTargetX, c.z - prevTargetZ) < 1.6 ? 1.2 : 0;

    let teammatePenalty = 0;
    if (hasMultiSupport) {
      let minTmDist = Infinity;
      let spotClaimed = false;
      for (const tm of otherTeammates) {
        const tx = tm.x + (tm.vx || 0) * 0.25;
        const tz = tm.z + (tm.vz || 0) * 0.25;
        const dCur = Math.hypot(tm.x - c.x, tm.z - c.z);
        const dPred = Math.hypot(tx - c.x, tz - c.z);
        const d = Math.min(dCur, dPred);
        if (d < minTmDist) minTmDist = d;

        const tmSpeed = Math.hypot(tm.vx || 0, tm.vz || 0);
        const tmApproachCos =
          tmSpeed > 0.4 && dCur > 0.1
            ? ((tm.vx || 0) / tmSpeed) * ((c.x - tm.x) / dCur) + ((tm.vz || 0) / tmSpeed) * ((c.z - tm.z) / dCur)
            : 0;
        const tmCloserOrPriority = dCur + 0.6 < distFromMe || (Math.abs(dCur - distFromMe) <= 0.6 && tm.id < me.id);
        if (tmCloserOrPriority && (dCur < 2.8 || tmApproachCos > 0.45)) {
          spotClaimed = true;
        }
      }
      if (minTmDist < 3.4) {
        teammatePenalty += (3.4 - minTmDist) * 5.5;
      }
      if (spotClaimed) {
        teammatePenalty += 7.5;
      }
    }

    const slotAffinity = hasMultiSupport
      ? idx === preferredIdx
        ? 2.4
        : idx === (preferredIdx + 1) % candidates.length
          ? 0.8
          : 0
      : 0;

    const score =
      Math.min(minOpp, 6.5) * 1.8 +
      (laneClear ? 3.0 : -4.0) -
      distFromMe * 0.15 +
      c.bonus +
      prevBonus +
      slotAffinity -
      teammatePenalty;
    if (score > bestScore) {
      bestScore = score;
      bestSpot = c;
    }
  }
  return bestSpot;
}

export function choosePassCutPosition(state: FutsalState, me: Player, owner: Player | null | undefined, bola: PointXZ,
  attackDir: number) {
  const srcX = bola.x;
  const srcZ = bola.z;
  const ownGoalX = me.tim === 0 ? -FIELD.halfLength : FIELD.halfLength;
  const receivers = (state.pemain || []).filter(
    (p) =>
      p.tim !== me.tim &&
      !p.kiper &&
      (!owner || p.id !== owner.id) &&
      isActive(p)
  );
  const slotInfo = getTeammateSlotInfo(state, me);
  const otherTeammates = slotInfo.others.filter(isActive);

  let bestTarget: Player | null = null;
  let bestScore = -Infinity;

  for (const r of receivers) {
    const distToOwnGoal = Math.hypot(r.x - ownGoalX, r.z);
    let nearestTmDist = Infinity;
    let receiverClaimed = false;
    const myDistToR = Math.hypot(me.x - r.x, me.z - r.z);
    for (const tm of otherTeammates) {
      const d = Math.hypot(tm.x - r.x, tm.z - r.z);
      if (d < nearestTmDist) nearestTmDist = d;
      if (d < 4.5 && (d + 0.8 < myDistToR || (Math.abs(d - myDistToR) <= 0.8 && tm.id < me.id))) {
        receiverClaimed = true;
      }
    }
    const laneOpen = isSegmentClear(otherTeammates, srcX, srcZ, r.x, r.z, 0.85, 0);
    const forwardThreat = Math.max(0, (ownGoalX - r.x) * -attackDir);
    const score =
      (laneOpen ? 4.5 : 0) -
      distToOwnGoal * 0.65 +
      Math.min(nearestTmDist, 6.0) * 0.7 +
      forwardThreat * 0.12 -
      (receiverClaimed ? 6.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestTarget = r;
    }
  }

  let cutX: number;
  let cutZ: number;
  let targetOppId: number | null = null;

  if (bestTarget) {
    const vx = bestTarget.x - srcX;
    const vz = bestTarget.z - srcZ;
    const segLenSq = vx * vx + vz * vz;
    let t = 0.44;
    if (segLenSq > 0.25) {
      const proj = ((me.x - srcX) * vx + (me.z - srcZ) * vz) / segLenSq;
      t = clamp(proj, 0.3, 0.65);
    }
    const goalNudgeX = ownGoalX > srcX ? 0.35 : -0.35;
    cutX = clamp(srcX + vx * t + goalNudgeX, -FIELD.halfLength + 1.8, FIELD.halfLength - 1.8);
    cutZ = clamp(srcZ + vz * t, -FIELD.halfWidth + 1.2, FIELD.halfWidth - 1.2);
    targetOppId = bestTarget.id;
  } else {
    // Fallback bila hanya ada 1 lawan lapangan: tutup koridor tengah menuju gawang sendiri
    cutX = clamp(srcX * 0.6 + ownGoalX * 0.4, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5);
    cutZ = clamp(srcZ * 0.55, -4.5, 4.5);
  }

  if (otherTeammates.length > 0) {
    // Tentukan peringkat interceptor di antara rekan yang tidak paling dekat dengan bola
    let nearestBallTm = me;
    let nearestBallDist = Math.hypot(bola.x - me.x, bola.z - me.z);
    for (const tm of otherTeammates) {
      const d = Math.hypot(bola.x - tm.x, bola.z - tm.z);
      if (d < nearestBallDist - 0.1 || (Math.abs(d - nearestBallDist) <= 0.1 && tm.id < nearestBallTm.id)) {
        nearestBallDist = d;
        nearestBallTm = tm;
      }
    }
    const interceptors = [me, ...otherTeammates]
      .filter((p) => p.id !== nearestBallTm.id)
      .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    const interceptorRank = Math.max(0, interceptors.findIndex((p) => p.id === me.id));

    if (interceptorRank === 1) {
      // Cover tengah di depan kotak penalti sendiri
      cutX = clamp(srcX * 0.45 + ownGoalX * 0.55, -FIELD.halfLength + 2.8, FIELD.halfLength - 2.8);
      cutZ = clamp(srcZ >= 0 ? -2.2 : 2.2, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
    } else if (interceptorRank >= 2) {
      // Jaga sisi lemah / koridor sayap berlawanan agar 4 pemain tidak menumpuk
      const wingSign = interceptorRank % 2 === 0 ? (srcZ >= 0 ? -1 : 1) : (srcZ >= 0 ? 1 : -1);
      cutX = clamp(srcX * 0.65 + ownGoalX * 0.35 + (interceptorRank - 2) * attackDir * 2.0, -FIELD.halfLength + 2.8, FIELD.halfLength - 2.8);
      cutZ = clamp(wingSign * 5.2, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
    }
  }

  return {
    x: cutX,
    z: cutZ,
    targetOppId
  };
}

/** Gerbang tekel dari telemetri (lihat `computeFutsalDecision`). */
export const TACKLE_GATE = {
  /** cos sudut minimum dari arah hadap pemilik bola; di bawah -0.5 game memotong peluang ×0.6. */
  minCos: -0.4,
  /** Dari jarak ini ke atas, tekel hanya bila mendekat cepat (adu depan). */
  farDist: 1.0,
  farMinClosing: 5
} as const;

/** Laju mendekat (m/s) pemain ke bola relatif terhadap pemilik bola, positif = jarak menyusut. */
export function tackleClosingSpeed(me: Player, owner: Player, ball: PointXZ): number {
  const dx = ball.x - me.x;
  const dz = ball.z - me.z;
  const dist = Math.hypot(dx, dz);
  if (dist < 1e-6) return 0;
  const relVx = (me.vx || 0) - (owner.vx || 0);
  const relVz = (me.vz || 0) - (owner.vz || 0);
  return (relVx * dx + relVz * dz) / dist;
}

export function angleCosToFacing(owner: { x: number; z: number; arah?: number } | null | undefined, me: PointXZ): number {
  if (!owner || typeof owner.arah !== "number") return 1;
  const angleFromOwnerToMe = Math.atan2(me.z - owner.z, me.x - owner.x);
  let diff = (angleFromOwnerToMe - owner.arah) % (2 * Math.PI);
  if (diff > Math.PI) diff -= 2 * Math.PI;
  if (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.cos(diff);
}

export function createBallProtectionTracker(): BallProtectionTracker {
  return {
    prevPemilik: -1,
    lastRawLindungT: null,
    nativeLindungActive: false,
    protectionUntilMs: 0
  };
}

/**
 * Snapshot server di client live tidak selalu menyinkronkan/mendekrementasikan bola.lindungT
 * sehingga nilainya bisa macet di 0.8 (inisialisasi kickoff). Fungsi ini melacak perubahan
 * pemilik bola di sisi client dan otomatis beralih ke nilai native jika lindungT berubah.
 */
export function updateBallProtectionTracker(tracker: BallProtectionTracker, state: FutsalState | null | undefined,
  nowMs: number): number {
  const rawLindung = typeof state?.bola?.lindungT === "number" ? state.bola.lindungT : 0;
  const pemilik = typeof state?.bola?.pemilik === "number" ? state.bola.pemilik : -1;
  const fase = state?.fase || "main";

  if (tracker.lastRawLindungT !== null && rawLindung !== tracker.lastRawLindungT) {
    tracker.nativeLindungActive = true;
  }
  tracker.lastRawLindungT = rawLindung;

  if (fase !== "main") {
    tracker.protectionUntilMs = nowMs + 800;
  } else if (pemilik !== tracker.prevPemilik) {
    tracker.protectionUntilMs = pemilik >= 0 ? nowMs + 650 : 0;
  }
  tracker.prevPemilik = pemilik;

  if (tracker.nativeLindungActive) {
    return Math.max(0, rawLindung);
  }
  if (rawLindung <= 0) {
    return 0;
  }
  return Math.max(0, (tracker.protectionUntilMs - nowMs) / 1000);
}

export function computeFutsalDecision(state: FutsalState | null | undefined, myId: number,
  options: FutsalDecisionOptions = {}): FutsalDecision {
  const idle: FutsalDecision = {
    role: "idle",
    actionLabel: "Waiting for the ball",
    moveX: 0,
    moveZ: 0,
    kencang: false,
    kick: null,
    chargeMs: 0,
    targetX: 0,
    targetZ: 0
  };

  if (!state || !state.bola || !Array.isArray(state.pemain) || myId < 0) {
    return idle;
  }
  const pemain = state.pemain;
  const bola = state.bola;

  const me = pemain.find((p) => p.id === myId) || pemain[myId];
  if (!me) return idle;

  if (state.fase === "gol") {
    const slotInfo = getTeammateSlotInfo(state, me);
    let resetTargetX = 0;
    let resetTargetZ = 0;
    if (slotInfo.slotCount > 1) {
      const ang = (slotInfo.slotIdx / slotInfo.slotCount) * Math.PI * 2;
      resetTargetX = Math.round(Math.cos(ang) * 1.8 * 100) / 100;
      resetTargetZ = Math.round(Math.sin(ang) * 1.8 * 100) / 100;
    }
    const dxCenter = resetTargetX - me.x;
    const dzCenter = resetTargetZ - me.z;
    const distCenter = Math.hypot(dxCenter, dzCenter);
    if (distCenter > 0.8) {
      return applyTeammateSeparation(state, me, {
        role: "reset",
        actionLabel: "Goal! Returning to centre",
        moveX: dxCenter,
        moveZ: dzCenter,
        kencang: false,
        kick: null,
        chargeMs: 0,
        targetX: resetTargetX,
        targetZ: resetTargetZ
      });
    }
    return { ...idle, actionLabel: "Goal! Ready for kickoff" };
  }

  if (state.fase !== "main") {
    return { ...idle, actionLabel: `Phase: ${state.fase || "–"}` };
  }

  const myTeam = me.tim;
  const attackDir = myTeam === 0 ? 1 : -1;
  const opponents = pemain.filter((p) => p.tim !== myTeam);

  let nearestOppDist = Infinity;
  for (const opp of opponents) {
    const d = Math.hypot(opp.x - me.x, opp.z - me.z);
    if (d < nearestOppDist) {
      nearestOppDist = d;
    }
  }

  const style = options.style ?? "solo"; // "solo" | "team"
  const lagCompSec = clamp(((options.lagMs ?? 16) - 16) / 1000, 0, 0.14);

  // 1. Saya sedang memegang bola
  if (bola.pemilik === me.id) {
    const goalTarget = pickBestGoalTarget(state, myTeam, me);
    const dxGoal = goalTarget.x - me.x;
    const dzGoal = goalTarget.z - me.z;
    const distToGoal = Math.hypot(dxGoal, dzGoal);
    const dxFromGoalLine = (goalTarget.x - me.x) * attackDir;
    const shotAngleRad = Math.atan2(Math.abs(me.z), Math.max(0.4, dxFromGoalLine));
    const maxAngleDeg = distToGoal > 4.2 ? 50 : 62;
    const goodShotAngle = dxFromGoalLine >= 1.4 && shotAngleRad <= (maxAngleDeg * Math.PI) / 180;

    const frontThreats = opponents.filter(
      (opp) => !opp.kiper && isActive(opp) && Math.hypot(opp.x - me.x, opp.z - me.z) < 2.6
    ).length;
    const isTrapped =
      (frontThreats >= 2 && nearestOppDist < 1.65) ||
      (dxFromGoalLine < 1.8 && nearestOppDist < 1.35);

    const oppGk = pemain.find((p) => p.tim !== myTeam && p.kiper);
    const distToGk = oppGk ? Math.hypot(oppGk.x - me.x, oppGk.z - me.z) : Infinity;

    // Rencana tembakan berbasis model sim game (bantu_bidik, sebaran, reaksi & terjun kiper).
    const shotOptions: ShotPlanOptions = {
      lagSec: lagCompSec + 0.03,
      gkReactionSec: options.gkReactionSec,
      releaseLatencySec: options.releaseLatencySec,
      tackleSuccessProb: options.tackleSuccessProb,
      guaranteeProb: options.guaranteeProb
    };
    const plan = planShot(state, me, bola, shotOptions);
    const goalProb = plan ? plan.goalProb : 0;
    const laneClear = plan ? plan.laneClear : false;
    // Belum pasti gol di zona tembak → cari pocket yang lebih terbuka alih-alih menggiring lurus ke kiper.
    const gkCoversTarget = !(plan && plan.guaranteed);
    const underPressure = isTrapped || nearestOppDist < 1.6 || distToGk <= 2.35;
    const canMentokShot = isTrapped && dxFromGoalLine >= 0.5 && shotAngleRad <= (72 * Math.PI) / 180 && distToGoal <= 5.5;
    const shootNow = plan !== null && (
      plan.guaranteed ||
      (underPressure && goalProb >= 0.45) ||
      (dxFromGoalLine < 3.6 && goalProb >= 0.6) ||
      // Terkepung di depan gawang: bola pasti hilang, tembakan terbaik apa pun lebih baik.
      canMentokShot
    );
    if (plan && shootNow) {
      const aim = computeAssistAimDir(bola.x, bola.z, goalTarget.x, plan.targetZ);
      const shotType = plan.holdSec <= 0.2 ? "Quick Tap" : plan.holdSec <= 0.36 ? "Placed" : plan.holdSec <= 0.6 ? "Top Corner" : "Power Rocket";
      return {
        role: "shoot",
        actionLabel: `${shotType} ${Math.round(goalProb * 100)}% (${distToGoal.toFixed(1)}m)`,
        shotType,
        distToGoal: Math.round(distToGoal * 10) / 10,
        goalProb: Math.round(goalProb * 100) / 100,
        moveX: aim.dx,
        moveZ: aim.dz,
        kencang: false,
        kick: "tembak",
        chargeMs: plan.chargeMs,
        targetX: goalTarget.x,
        targetZ: plan.targetZ,
        shotPlan: plan
      };
    }

    // Mode tim: baca rekan & oper jika ditekan rapat, terkepung, atau rekan terbuka jauh di depan
    if (style === "team") {
      const rankedPasses = evaluateTeammates(state, me, attackDir, {
        allowBackPass: frontThreats >= 2 && nearestOppDist < 2.1
      });
      const bestPass = rankedPasses[0];
      const shouldPass =
        bestPass &&
        ((nearestOppDist < 2.4 && (bestPass.laneClear || bestPass.minOppDist > 2.2)) ||
          (bestPass.laneClear && frontThreats >= 2 && bestPass.forwardGain > -1.0 && bestPass.minOppDist > 1.8) ||
          (bestPass.laneClear && bestPass.forwardGain > 4.2 && bestPass.minOppDist > 3.2 && distToGoal > 8.5));

      if (bestPass && shouldPass) {
        return {
          role: "pass",
          actionLabel: "Pass to teammate",
          moveX: bestPass.leadX - me.x,
          moveZ: bestPass.leadZ - me.z,
          kencang: false,
          kick: "oper",
          chargeMs: 120,
          targetX: bestPass.leadX,
          targetZ: bestPass.leadZ
        };
      }
    }

    // Jika sudut sempit, jalur tertutup, atau terhalang kiper -> gocek ke sisi lain / pocket berpotensi gol tinggi
    const blockedInRange = !goodShotAngle || !laneClear || gkCoversTarget;
    const rawReposition = dxFromGoalLine < 6.2 && blockedInRange;
    const keepReposition =
      Boolean(options.repositionActive) && dxFromGoalLine < 5.0 && blockedInRange;
    const needsReposition = rawReposition || keepReposition;
    const dribbleTarget = needsReposition
      ? !goodShotAngle && dxFromGoalLine < 2.5
        ? {
            x: goalTarget.x - attackDir * 5.2,
            z: clamp(me.z * 0.2, -1.2, 1.2)
          }
        : chooseHighPotentialShotPocket(state, me, goalTarget, attackDir, oppGk, shotOptions)
      : goalTarget;

    // Giring & gocek multi-lawan dengan sprint di ruang terbuka / saat menghindari tekanan
    const dribblePlan = evaluateDribbleHeading(state, me, dribbleTarget, attackDir, {
      isRepositioning: needsReposition,
      prevMoveX: options.prevMoveX,
      prevMoveZ: options.prevMoveZ
    });
    const isJuking =
      dribblePlan.isJuking || (needsReposition && Math.abs(dribbleTarget.z - me.z) > 0.8);
    const actionLabel = needsReposition
      ? isJuking
        ? `Dribble for an angle (${dribblePlan.nearestOppDist.toFixed(1)}m)`
        : "Find a shooting position"
      : isJuking
        ? `Dribble past opponent (${dribblePlan.nearestOppDist.toFixed(1)}m)`
        : "Dribble to goal";

    const oppClosing = dribblePlan.nearestOppDist < 4.5;
    const openRunway = dribblePlan.nearestOppDist > 2.8;
    const canSprintAttack =
      above(me.stamina, 0.18) &&
      (isJuking || oppClosing || (openRunway && above(me.stamina, 0.32)));

    return {
      role: isJuking ? "juke" : "dribble",
      actionLabel,
      repositionActive: needsReposition,
      moveX: dribblePlan.moveX,
      moveZ: dribblePlan.moveZ,
      kencang: canSprintAttack,
      kick: null,
      chargeMs: 0,
      targetX: dribbleTarget.x,
      targetZ: dribbleTarget.z
    };
  }

  // 2. Kawan sedang memegang bola -> cari ruang kosong dengan jalur umpan terbuka
  const owner =
    bola.pemilik >= 0
      ? pemain.find((p) => p.id === bola.pemilik) || pemain[bola.pemilik] || null
      : null;

  if (owner && owner.tim === myTeam) {
    const supportSpot = chooseSupportPosition(state, me, owner, attackDir, {
      prevTargetX: options.prevTargetX,
      prevTargetZ: options.prevTargetZ
    });
    const dx = supportSpot.x - me.x;
    const dz = supportSpot.z - me.z;
    const dist = Math.hypot(dx, dz);
    return applyTeammateSeparation(state, me, {
      role: "support",
      actionLabel: dist > 0.65 ? "Find open space" : "Ready for a pass",
      moveX: dist > 0.65 ? dx : 0,
      moveZ: dist > 0.65 ? dz : 0,
      kencang: dist > 4.5 && above(me.stamina, 0.4),
      kick: null,
      chargeMs: 0,
      targetX: supportSpot.x,
      targetZ: supportSpot.z
    });
  }

  // 3. Bola dipegang kiper lawan -> jangan rebut, jaga jarak & bersiap potong lemparan
  if (owner && owner.tim !== myTeam && owner.kiper) {
    const slotInfo = getTeammateSlotInfo(state, me);
    let waitX = clamp(owner.x - attackDir * 5.5, -FIELD.halfLength + 3, FIELD.halfLength - 3);
    let waitZ = owner.z >= 0 ? -2.0 : 2.0;
    if (slotInfo.slotCount > 1) {
      const firstZone = { x: owner.x - attackDir * 5.5, z: owner.z >= 0 ? -2.4 : 2.4 };
      const containZones = [
        firstZone,
        { x: owner.x - attackDir * 6.0, z: owner.z >= 0 ? 3.2 : -3.2 },
        { x: owner.x - attackDir * 9.5, z: -3.8 },
        { x: owner.x - attackDir * 10.5, z: 3.8 }
      ];
      const zone = containZones[slotInfo.slotIdx % containZones.length] ?? firstZone;
      waitX = clamp(zone.x, -FIELD.halfLength + 3, FIELD.halfLength - 3);
      waitZ = clamp(zone.z, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
    }
    const dxWait = waitX - me.x;
    const dzWait = waitZ - me.z;
    const distWait = Math.hypot(dxWait, dzWait);
    return applyTeammateSeparation(state, me, {
      role: "contain",
      actionLabel: "Keeper has the ball (ready to intercept)",
      moveX: distWait > 0.6 ? dxWait : 0,
      moveZ: distWait > 0.6 ? dzWait : 0,
      kencang: false,
      kick: null,
      chargeMs: 0,
      targetX: waitX,
      targetZ: waitZ
    });
  }

  // 4. Bola bebas atau dikuasai pemain lapangan lawan
  const distToBall = Math.hypot(bola.x - me.x, bola.z - me.z);
  const ownGoalX = myTeam === 0 ? -FIELD.halfLength : FIELD.halfLength;
  const inOwnBoxDanger = Math.abs(bola.x - ownGoalX) < 7.5 && distToBall < 4.5;
  const activeTeammates = pemain.filter(
    (p) => p.tim === myTeam && p.id !== me.id && !p.kiper && isActive(p)
  );
  const wasIntercept = options.prevRole === "intercept";
  const oppHasBall = Boolean(owner && owner.tim !== myTeam);
  const teammateChasing =
    !inOwnBoxDanger &&
    activeTeammates.some((tm) => {
      if ((tm.stamina ?? 1) <= 0.15) return false;
      const tmDist = Math.hypot(bola.x - tm.x, bola.z - tm.z);
      if (tmDist > 12.0) return false;
      const tmSpeed = Math.hypot(tm.vx || 0, tm.vz || 0);
      if ((tm.rebutT || 0) > 0) return true;

      const toBallX = (bola.x - tm.x) / (tmDist || 1);
      const toBallZ = (bola.z - tm.z) / (tmDist || 1);
      const approachCos =
        tmSpeed > 0.1
          ? ((tm.vx || 0) / tmSpeed) * toBallX + ((tm.vz || 0) / tmSpeed) * toBallZ
          : 0;

      if (!oppHasBall) {
        // Bola bebas: cegah semua pemain mengejar bola bersamaan
        if (distToBall <= 1.6) return false;
        if (tmDist <= 1.2) return true;
        const closerOrPriority = tmDist < distToBall - 0.7 || (Math.abs(tmDist - distToBall) <= 0.7 && tm.id < me.id);
        return closerOrPriority && tmSpeed > 0.8 && approachCos > 0.4;
      }

      const distMargin = wasIntercept ? 0.2 : 0.25;
      if (tmDist < distToBall - distMargin) {
        if (tmDist <= 0.65) return true;
        const minSpeed = wasIntercept ? 0.75 : tmDist <= 1.25 ? 0.5 : 1.5;
        if (tmSpeed <= minSpeed) return false;
        return approachCos > (wasIntercept ? 0.3 : tmDist <= 1.25 ? 0.35 : 0.55);
      }
      // Jika jarak hampir sama dan rekan ber-ID lebih kecil sudah aktif menekan dari dekat/sedang, pilih jaga jalur
      if (distToBall > 1.8 && Math.abs(tmDist - distToBall) <= distMargin && tm.id < me.id) {
        return tmSpeed > 1.2 && approachCos > 0.5;
      }
      return false;
    });

  if (teammateChasing && distToBall > 1.35) {
    const cutSpot = choosePassCutPosition(state, me, owner, bola, attackDir);
    const dxCut = cutSpot.x - me.x;
    const dzCut = cutSpot.z - me.z;
    const distCut = Math.hypot(dxCut, dzCut);
    return applyTeammateSeparation(state, me, {
      role: "intercept",
      actionLabel: "Cut the passing lane",
      moveX: distCut > 0.55 ? dxCut : 0,
      moveZ: distCut > 0.55 ? dzCut : 0,
      kencang: distCut > 2.8 && above(me.stamina, 0.3),
      kick: null,
      chargeMs: 0,
      targetX: cutSpot.x,
      targetZ: cutSpot.z
    });
  }

  // Potong ke depan/serong depan, rebut hanya dari kerucut depan
  const chaseLeadSec = 0.22 + lagCompSec;
  let targetX = clamp(bola.x + (bola.vx || 0) * chaseLeadSec, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5);
  let targetZ = clamp(bola.z + (bola.vz || 0) * chaseLeadSec, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);

  const oppOwner = owner && owner.tim !== myTeam ? owner : null;
  const cosToOwner = oppOwner ? angleCosToFacing(oppOwner, me) : 1;
  // Wajib sedikit dari depan atau serong depan (cos >= 0.35, ~69.5°), tolak belakang (<0) & pure samping (~0)
  const isInFrontOrDiagonal = cosToOwner >= 0.35;
  const needsFrontIntercept = Boolean(oppOwner && !isInFrontOrDiagonal);
  let usedSideSign = options.lastSideSign || ((me.id || 0) % 2 === 0 ? 1 : -1);

  if (oppOwner && needsFrontIntercept) {
    const ownerSpeed = Math.hypot(oppOwner.vx || 0, oppOwner.vz || 0);
    const ownerDirX = ownerSpeed > 0.8 ? (oppOwner.vx || 0) / ownerSpeed : Math.cos(oppOwner.arah || 0);
    const ownerDirZ = ownerSpeed > 0.8 ? (oppOwner.vz || 0) / ownerSpeed : Math.sin(oppOwner.arah || 0);
    const latOffset = (me.x - oppOwner.x) * -ownerDirZ + (me.z - oppOwner.z) * ownerDirX;
    usedSideSign =
      Math.abs(latOffset) < 0.65
        ? options.lastSideSign || ((me.id || 0) % 2 === 0 ? 1 : -1)
        : latOffset >= 0
          ? 1
          : -1;
    const perpX = -ownerDirZ * usedSideSign;
    const perpZ = ownerDirX * usedSideSign;
    const backFactor = clamp((0.35 - cosToOwner) / 0.55, 0, 1);
    const tightIntercept = distToBall < 2.2 && cosToOwner >= 0.0;
    const leadForward = (tightIntercept ? 0.45 + backFactor * 0.55 : 1.0 + backFactor * 1.4) + lagCompSec * 2.5;
    const sideOffset = tightIntercept ? backFactor * 0.45 : backFactor * 0.7;
    targetX = clamp(bola.x + ownerDirX * leadForward + perpX * sideOffset, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5);
    targetZ = clamp(bola.z + ownerDirZ * leadForward + perpZ * sideOffset, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);
  }

  const dxBall = targetX - me.x;
  const dzBall = targetZ - me.z;

  const effectiveLindungT =
    typeof options.effectiveLindungT === "number" ? options.effectiveLindungT : bola.lindungT || 0;
  const effectiveJedaRebut = Math.max(me.jedaRebut || 0, options.tackleCooldownSec || 0);

  // Telemetri 3–4 Des (49 tekel): dari samping hasilnya setara dari depan (game hanya menghukum
  // dari belakang, cos < -0.5), tetapi dari ≥ 1 m dengan laju mendekat < 5 m/s terjangan 0.26 s
  // jarang sampai (6 dari 8 berujung terhuyung).
  const tackleAngleOk = cosToOwner >= TACKLE_GATE.minCos;
  const tackleReachOk = distToBall < TACKLE_GATE.farDist ||
    (oppOwner ? tackleClosingSpeed(me, oppOwner, bola) >= TACKLE_GATE.farMinClosing : false);
  const canTackle =
    oppOwner &&
    !oppOwner.kiper &&
    distToBall <= 1.15 &&
    tackleAngleOk &&
    tackleReachOk &&
    effectiveLindungT <= 0 &&
    effectiveJedaRebut <= 0 &&
    (me.rebutT || 0) <= 0 &&
    isActive(me);

  if (oppOwner && canTackle) {
    const tackleLeadSec = 0.16 + lagCompSec;
    const leadBallX = bola.x + (oppOwner.vx || 0) * tackleLeadSec;
    const leadBallZ = bola.z + (oppOwner.vz || 0) * tackleLeadSec;
    return {
      role: "tackle",
      actionLabel: "Tackle!",
      moveX: leadBallX - me.x,
      moveZ: leadBallZ - me.z,
      kencang: true,
      kick: "oper",
      chargeMs: 120,
      targetX: leadBallX,
      targetZ: leadBallZ
    };
  }

  const dangerDefense = Math.abs(bola.x - ownGoalX) < 13.5;
  const inCloseTurn =
    needsFrontIntercept &&
    distToBall <= 0.75 &&
    cosToOwner < 0.25 &&
    effectiveLindungT <= 0;
  const canSprintChase =
    !inCloseTurn &&
    ((dangerDefense && above(me.stamina, 0.25)) ||
      (needsFrontIntercept && above(me.stamina, 0.28)) ||
      (!owner && above(me.stamina, 0.08)));

  return applyTeammateSeparation(state, me, {
    role: "chase",
    actionLabel: owner ? (needsFrontIntercept ? "Cut in front of opponent" : "Press from the front") : "Chase the ball",
    sideSign: usedSideSign,
    moveX: dxBall,
    moveZ: dzBall,
    kencang: canSprintChase,
    kick: null,
    chargeMs: 0,
    targetX,
    targetZ
  });
}
