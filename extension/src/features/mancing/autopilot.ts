// Kemudi autopilot mancing (menuju spot): perhitungan gas/belok per tick dengan state kemudi
// eksplisit (deteksi haluan macet, koreksi polaritas belok). Murni: tanpa DOM, chrome, atau timer.
// Content script menyimpan satu SteerState, memanggil planAutopilotStep() tiap tick loop 40 ms,
// lalu meneruskan hasilnya ke steerShip() (event ks_mancing_steer / fallback keyboard).
// Perhitungan dipindah apa adanya dari content script (tanpa penyetelan ulang angka).
import { clampPointToSafeBounds, getBoatSafeBounds, planPierSafeWaypoint, predictPathOutOfBounds } from "./sea.ts";

export interface SteerState {
  /** Haluan terakhir yang dicatat untuk deteksi haluan macet. */
  lastRecordedShipH: number | null;
  shipHStuckCount: number;
  /** Belok terakhir yang benar-benar dikirim ke kapal (diisi steerShip). */
  lastCommandedBelok: number;
  lastAbsHeadingDiff: number | null;
  wrongTurnStreak: number;
  /** Polaritas belok (1/-1); dibalik otomatis bila sudut konsisten menjauh. Tidak direset per pelayaran. */
  navTurnSign: number;
}

export function createSteerState(): SteerState {
  return {
    lastRecordedShipH: null,
    shipHStuckCount: 0,
    lastCommandedBelok: 0,
    lastAbsHeadingDiff: null,
    wrongTurnStreak: 0,
    navTurnSign: 1
  };
}

/** Awal pelayaran baru: catat haluan awal, lupakan riwayat macet. */
export function beginSteer(state: SteerState, shipH: number): void {
  state.lastRecordedShipH = shipH;
  state.shipHStuckCount = 0;
  state.lastCommandedBelok = 0;
  state.lastAbsHeadingDiff = null;
  state.wrongTurnStreak = 0;
}

/** Autopilot berhenti (haluan awal tetap, dicatat ulang saat pelayaran berikutnya). */
export function endSteer(state: SteerState): void {
  state.shipHStuckCount = 0;
  state.lastCommandedBelok = 0;
  state.lastAbsHeadingDiff = null;
  state.wrongTurnStreak = 0;
}

export const clampUnit = (v: number): number => Math.max(-1, Math.min(1, v || 0));

/** Lama tekan tombol belok (fallback keyboard) sebanding besar belok. */
export const turnPulseMs = (belok: number): number => Math.round(45 + Math.min(1, Math.abs(belok)) * 75);

export interface AutopilotInput {
  target: { x: number; z: number };
  shipX: number;
  shipZ: number;
  shipH: number;
  shipLaju: number;
  /** Jarak tambahan laut lepas kapal (m) di luar batas utara. */
  lepasM: number;
  /** Telemetri realtime sudah sinkron (kemudi proporsional hanya saat sinkron). */
  synced: boolean;
}

export interface AutopilotStep {
  gas: number;
  belok: number;
  /** Jarak ke target (sudah dijepit ke area aman). */
  dist: number;
  absDiff: number;
  detouringPier: boolean;
  avoidingWall: boolean;
}

export function planAutopilotStep(state: SteerState, input: AutopilotInput): AutopilotStep {
  const { shipX, shipZ, shipH, shipLaju } = input;
  const bounds = getBoatSafeBounds(input.lepasM || 0);
  const clampedTarget = clampPointToSafeBounds(input.target.x, input.target.z, input.lepasM || 0);
  const pierRoute = planPierSafeWaypoint(shipX, shipZ, clampedTarget.x, clampedTarget.z, bounds);
  const pathPred = predictPathOutOfBounds(shipX, shipZ, shipH, shipLaju, bounds);

  // Active Boundary Guard: cegah perahu menabrak batas x = ±320, z = -14, atau z = -640 - lepasM
  const nearWest = shipX <= bounds.x0 + 18 || pathPred.exitWall === "west";
  const nearEast = shipX >= bounds.x1 - 18 || pathPred.exitWall === "east";
  const nearNorth = shipZ <= bounds.z0 + 18 || pathPred.exitWall === "north";
  const nearSouth = shipZ >= bounds.z1 - 18 || pathPred.exitWall === "south";
  const nearAnyWall = nearWest || nearEast || nearNorth || nearSouth;

  let steerTargetX = pierRoute.x;
  let steerTargetZ = pierRoute.z;
  if (nearWest && steerTargetX < bounds.x0 + 38) steerTargetX = bounds.x0 + 38;
  if (nearEast && steerTargetX > bounds.x1 - 38) steerTargetX = bounds.x1 - 38;
  if (nearNorth && steerTargetZ < bounds.z0 + 38) steerTargetZ = bounds.z0 + 38;
  if (nearSouth && steerTargetZ > bounds.z1 - 38) steerTargetZ = bounds.z1 - 38;

  const dx = steerTargetX - shipX;
  const dz = steerTargetZ - shipZ;
  const dist = Math.hypot(clampedTarget.x - shipX, clampedTarget.z - shipZ);

  const targetHeading = Math.atan2(dx, dz);
  let diff = (targetHeading - shipH + Math.PI) % (2 * Math.PI);
  if (diff < 0) diff += 2 * Math.PI;
  diff -= Math.PI;
  const absDiff = Math.abs(diff);

  // Cek apakah haluan perahu sedang mengarah keluar ke dinding batas terdekat
  const vx = Math.sin(shipH);
  const vz = Math.cos(shipH);
  const headingOutward =
    (nearWest && vx < -0.12) ||
    (nearEast && vx > 0.12) ||
    (nearNorth && vz < -0.12) ||
    (nearSouth && vz > 0.12);
  const touchingWall =
    shipX <= bounds.x0 + 6 ||
    shipX >= bounds.x1 - 6 ||
    shipZ <= bounds.z0 + 6 ||
    shipZ >= bounds.z1 - 6;

  // Di fisika gerakPerahu() game: saat laju < -0.1, arah belok terbalik (* -1).
  // Jangan jalankan auto-flip polaritas saat mundur agar navTurnSign tidak korup.
  const isReversing = shipLaju < -0.1;
  const reverseSteerSign = isReversing ? -1 : 1;

  // Deteksi heading macet HANYA saat kita aktif memerintahkan belok maju/diam (bukan saat melaju lurus atau mundur)
  if (!isReversing && absDiff > 0.04 && (Math.abs(state.lastCommandedBelok) > 0.15 || state.shipHStuckCount > 25)) {
    if (state.lastRecordedShipH !== null && Math.abs(shipH - state.lastRecordedShipH) < 0.0008) {
      state.shipHStuckCount++;
    } else {
      state.shipHStuckCount = 0;
      state.lastRecordedShipH = shipH;
    }
    // Auto-koreksi arah belok jika sudut malah menjauh secara konsisten (polaritas terbalik)
    if (Math.abs(state.lastCommandedBelok) > 0.15 && state.lastAbsHeadingDiff !== null && absDiff > 0.35 && absDiff < 2.6) {
      if (absDiff > state.lastAbsHeadingDiff + 0.005) {
        state.wrongTurnStreak++;
        if (state.wrongTurnStreak >= 8) {
          state.navTurnSign *= -1;
          state.wrongTurnStreak = 0;
        }
      } else if (absDiff < state.lastAbsHeadingDiff - 0.003) {
        state.wrongTurnStreak = 0;
      }
    }
  } else {
    state.shipHStuckCount = 0;
    state.wrongTurnStreak = 0;
    state.lastRecordedShipH = shipH;
  }
  state.lastAbsHeadingDiff = absDiff;

  const turnSign = state.navTurnSign * reverseSteerSign;
  let belok = 0;
  if (input.synced && state.shipHStuckCount <= 25) {
    // Kemudi proporsional dengan deadband ketat 0.04 rad (~2.3 derajat) + kompensasi arah saat mundur
    if (absDiff > 0.04) {
      const rawTurn = Math.max(-1, Math.min(1, diff / 0.45));
      belok = rawTurn * turnSign;
    }
  }

  // Kontrol kecepatan + pengereman aktif berbasis fisika gerakPerahu():
  // - Rem aktif (gas < 0 saat laju > 0.35) jauh lebih cepat menghentikan laju kapal kencang (-3.2*lajuKali)
  // - Kapal bisa berputar di tempat saat gas = 0 (turn rate 0.21 rad/s) tanpa terbawa arus ke dinding batas
  let gas = 1.0;
  if (headingOutward && touchingWall) {
    gas = shipLaju > 0.25 ? -1.0 : -0.45;
    belok = (diff >= 0 ? 1 : -1) * turnSign;
  } else if ((pathPred.willExit && absDiff > 0.35) || (headingOutward && absDiff > 0.55)) {
    gas = shipLaju > 0.4 ? -0.85 : 0;
    belok = (diff >= 0 ? 1 : -1) * turnSign;
  } else if (nearAnyWall && absDiff > 1.05) {
    gas = shipLaju > 0.8 ? -0.5 : 0;
  } else if (absDiff > 1.05) {
    gas = shipLaju > 2.2 ? -0.35 : 0.15;
  } else if (absDiff > 0.45) {
    gas = 0.55;
  } else if (dist < 25) {
    gas = Math.max(0.25, Math.min(1, dist / 25));
  }

  return {
    gas,
    belok,
    dist,
    absDiff,
    detouringPier: pierRoute.detouringPier,
    avoidingWall: pathPred.willExit || (nearAnyWall && headingOutward)
  };
}
