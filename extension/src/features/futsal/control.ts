// KampungSebelah - Futsal: penghalusan gerak & fase tahan/lepas tendangan (murni, tanpa DOM/chrome).
// Dipindah apa adanya dari content script; waktu (performance.now) disuntikkan pemanggil.
import { computeAssistAimDir, worldDirToJoystick, type FutsalDecision, type ScreenAxes } from "./engine.ts";

export interface SmoothState {
  role: string | null;
  moveX: number;
  moveZ: number;
  repositionActive: boolean;
  lastSideSign: number;
  targetX: number | null;
  targetZ: number | null;
}

export interface KickState {
  active: boolean;
  role: string | null;
  kind: string | null;
  releaseAt: number;
  cooldownUntil: number;
  jx: number;
  jy: number;
  targetX?: number;
  targetZ?: number;
  /** Lama tahan rencana (detik) — power terkunci untuk bidik ulang. */
  holdSec: number;
  /**
   * performance.now() saat tembakan terakhir dilepas; null bila tidak ada tembakan yang ditunggu.
   * Snapshot baru menunjukkan bola lepas 200–500 ms setelah perintah lepas (kirim → server → snapshot
   * → interpolasi), jadi selama itu bola masih tampak di kaki dan tendangan baru harus ditahan.
   */
  shotReleasedAt: number | null;
}

/** Batas tunggu bola tampak lepas setelah perintah lepas tembakan (jeda terukur 210–490 ms di log 3 Des 2026). */
export const SHOT_IN_FLIGHT_MAX_MS = 650;

export function createSmoothState(): SmoothState {
  return { role: null, moveX: 0, moveZ: 0, repositionActive: false, lastSideSign: 1, targetX: null, targetZ: null };
}

export function createKickState(): KickState {
  return { active: false, role: null, kind: null, releaseAt: 0, cooldownUntil: 0, jx: 0, jy: 0, holdSec: 0, shotReleasedAt: null };
}

/** Lupakan arah/target sebelumnya (auto dimatikan). */
export function resetSmoothState(s: SmoothState): void {
  s.role = null;
  s.moveX = 0;
  s.moveZ = 0;
  s.repositionActive = false;
  s.targetX = null;
  s.targetZ = null;
}

/** Peran "idle": berhenti bergerak. */
export function idleSmoothState(s: SmoothState): void {
  s.role = "idle";
  s.moveX = 0;
  s.moveZ = 0;
  s.repositionActive = false;
}

/**
 * Haluskan arah gerak keputusan dengan arah sebelumnya (70/30) bila perannya berlanjut, lalu simpan
 * ke state. Mengembalikan arah dunia yang dipakai untuk joystick.
 */
export function smoothDecisionMove(s: SmoothState, decision: FutsalDecision): { moveX: number; moveZ: number } {
  const rawMoveLen = Math.hypot(decision.moveX, decision.moveZ);
  let smoothMoveX = decision.moveX;
  let smoothMoveZ = decision.moveZ;
  const canSmooth =
    !decision.kick &&
    rawMoveLen > 1e-4 &&
    Math.hypot(s.moveX, s.moveZ) > 1e-4 &&
    (s.role === decision.role ||
      ((s.role === "dribble" || s.role === "juke") && (decision.role === "dribble" || decision.role === "juke")));
  if (canSmooth) {
    const rUx = decision.moveX / rawMoveLen;
    const rUz = decision.moveZ / rawMoveLen;
    const pLen = Math.hypot(s.moveX, s.moveZ);
    const pUx = s.moveX / pLen;
    const pUz = s.moveZ / pLen;
    if (rUx * pUx + rUz * pUz > -0.25) {
      smoothMoveX = rUx * 0.7 + pUx * 0.3;
      smoothMoveZ = rUz * 0.7 + pUz * 0.3;
    }
  }
  s.role = decision.role;
  s.moveX = rawMoveLen > 1e-4 ? smoothMoveX : 0;
  s.moveZ = rawMoveLen > 1e-4 ? smoothMoveZ : 0;
  s.repositionActive = Boolean(decision.repositionActive);
  if (typeof decision.sideSign === "number") s.lastSideSign = decision.sideSign;
  if (decision.role === "support") {
    s.targetX = decision.targetX;
    s.targetZ = decision.targetZ;
  } else {
    s.targetX = null;
    s.targetZ = null;
  }
  return { moveX: smoothMoveX, moveZ: smoothMoveZ };
}

/** Perintah input ke page.ts (ks_futsal_cmd). */
export type FutsalCommand =
  | { action: "release" }
  | { action: "input"; jx: number; jy: number; kencang: boolean; tendang: boolean; jenis: string | null };

/**
 * Satu langkah tendangan yang sedang ditahan: arah tembakan diikuti ke sudut gawang, lalu dilepas
 * saat releaseAt (cooldown 950 ms setelah rebut, 180 ms lainnya).
 */
export function stepActiveKick(k: KickState, ball: { x: number; z: number } | null, arahLayar: ScreenAxes | null, now: number): FutsalCommand {
  if (k.role === "shoot" && ball && typeof k.targetX === "number" && typeof k.targetZ === "number") {
    const liveAim = computeAssistAimDir(ball.x, ball.z, k.targetX, k.targetZ);
    const liveJoy = worldDirToJoystick(liveAim.dx, liveAim.dz, arahLayar, 0.91);
    k.jx = liveJoy.jx;
    k.jy = liveJoy.jy;
  }
  if (now >= k.releaseAt) {
    const wasTackle = k.role === "tackle";
    const releaseKind = k.kind;
    k.active = false;
    k.cooldownUntil = now + (wasTackle ? 950 : 180);
    if (k.role === "shoot") k.shotReleasedAt = now;
    return { action: "input", jx: k.jx, jy: k.jy, kencang: false, tendang: false, jenis: releaseKind };
  }
  return { action: "input", jx: k.jx, jy: k.jy, kencang: false, tendang: true, jenis: k.kind };
}

/**
 * true selama tembakan yang sudah dilepas belum tampak meninggalkan kaki di snapshot. Menekan tendang
 * lagi di jeda ini tidak menendang apa-apa di server (bola sudah pergi) dan merusak atribusi telemetri.
 * Kunci lepas begitu bola tidak lagi dikuasai sendiri atau batas tunggu habis.
 */
export function shotInFlight(k: KickState, ballOwner: number | null, myId: number, now: number): boolean {
  if (k.shotReleasedAt === null) return false;
  if (ballOwner !== myId || now - k.shotReleasedAt > SHOT_IN_FLIGHT_MAX_MS) {
    k.shotReleasedAt = null;
    return false;
  }
  return true;
}

/** Mulai menahan tendangan dari keputusan (decision.kick wajib ada). */
export function beginKick(k: KickState, decision: FutsalDecision, joy: { jx: number; jy: number }, now: number): FutsalCommand {
  k.active = true;
  k.role = decision.role;
  k.kind = decision.kick;
  k.releaseAt = now + (decision.chargeMs || 140);
  k.holdSec = (decision.chargeMs || 140) / 1000;
  k.targetX = decision.targetX;
  k.targetZ = decision.targetZ;
  k.jx = joy.jx;
  k.jy = joy.jy;
  return { action: "input", jx: k.jx, jy: k.jy, kencang: false, tendang: true, jenis: decision.kick };
}

/** Sisa waktu tahan tendangan aktif (detik). */
export function kickRemainingSec(k: KickState, now: number): number {
  return k.active ? Math.max(0, (k.releaseAt - now) / 1000) : 0;
}

/** Hentikan tendangan aktif tanpa melepas tembakan (bola sudah hilang). */
export function abortKick(k: KickState, now: number): FutsalCommand {
  k.active = false;
  k.cooldownUntil = now + 180;
  return { action: "release" };
}

/** Sisa cooldown rebut (detik) untuk mesin keputusan. */
export function tackleCooldownSec(k: KickState, now: number): number {
  return k.role === "tackle" && now < k.cooldownUntil ? (k.cooldownUntil - now) / 1000 : 0;
}
