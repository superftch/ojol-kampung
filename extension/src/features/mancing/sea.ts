// Geometri laut mancing: batas area, rintangan dermaga, kedalaman, dan kepadatan spot.
// Rumus mengikuti bundle game (1218nyygvbivb.js module 40572/816407, 1pdmk46o3mrj6.js module 122624).
// Murni: tanpa DOM, chrome.*, atau state. Jarak lepas pantai kapal (`lepasM`) selalu dioper pemanggil.

export interface SafeBounds {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  safeX0: number;
  safeX1: number;
  safeZ0: number;
  safeZ1: number;
}

export interface Box {
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
}

/** Spot ikan dari /api/pancing (data server, diperiksa saat runtime). */
export interface SeaSpot {
  id?: string;
  x: number;
  z: number;
  r?: number;
  kaya?: number;
  [key: string]: unknown;
}

export interface DepthTarget {
  minDepth?: number;
  maxDepth?: number | null;
  optimalDepth?: number;
}

// Batas resmi area laut & dermaga game.
export const LAUT_BOUNDS = { x0: -320, x1: 320, z0: -640, z1: -14, margin: 18 } as const;

// Kolisi dermaga asli game: |x| < 4.4 && z > -50 (diberi buffer aman 11m / -58m untuk radius belok kapal)
export const PIER_OBSTACLE = { xMin: -11, xMax: 11, zMin: -58, zMax: -14, clearZ: -64 } as const;

export const RAMAI_MIN_KAYA = 0.45;
export const FIVE_BAR_MIN_KAYA = 0.78;

const isSpot = (o: unknown): o is SeaSpot =>
  !!o && typeof (o as SeaSpot).x === "number" && typeof (o as SeaSpot).z === "number";

export function getBoatSafeBounds(lepasM = 0): SafeBounds {
  const northWall = LAUT_BOUNDS.z0 - Math.max(0, lepasM || 0);
  const m = LAUT_BOUNDS.margin;
  return {
    x0: LAUT_BOUNDS.x0,
    x1: LAUT_BOUNDS.x1,
    z0: northWall,
    z1: LAUT_BOUNDS.z1,
    safeX0: LAUT_BOUNDS.x0 + m,
    safeX1: LAUT_BOUNDS.x1 - m,
    safeZ0: northWall + m,
    safeZ1: LAUT_BOUNDS.z1 - m
  };
}

export function clampPointToSafeBounds(x: number, z: number, lepasM = 0): { x: number; z: number } {
  const b = getBoatSafeBounds(lepasM);
  return {
    x: Math.max(b.safeX0, Math.min(b.safeX1, x)),
    z: Math.max(b.safeZ0, Math.min(b.safeZ1, z))
  };
}

/** Apakah segmen (x1,z1)->(x2,z2) memotong kotak rintangan (algoritma slab 2D). */
export function segmentIntersectsBox(x1: number, z1: number, x2: number, z2: number, box: Box): boolean {
  const dx = x2 - x1;
  const dz = z2 - z1;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < 1e-6) {
    if (x1 < box.xMin || x1 > box.xMax) return false;
  } else {
    let tx1 = (box.xMin - x1) / dx;
    let tx2 = (box.xMax - x1) / dx;
    if (tx1 > tx2) [tx1, tx2] = [tx2, tx1];
    tMin = Math.max(tMin, tx1);
    tMax = Math.min(tMax, tx2);
    if (tMin > tMax) return false;
  }

  if (Math.abs(dz) < 1e-6) {
    if (z1 < box.zMin || z1 > box.zMax) return false;
  } else {
    let tz1 = (box.zMin - z1) / dz;
    let tz2 = (box.zMax - z1) / dz;
    if (tz1 > tz2) [tz1, tz2] = [tz2, tz1];
    tMin = Math.max(tMin, tz1);
    tMax = Math.min(tMax, tz2);
    if (tMin > tMax) return false;
  }

  return tMax >= 0 && tMin <= 1;
}

/** Waypoint belok aman di utara dermaga bila jalur lurus memotong dermaga. */
export function planPierSafeWaypoint(shipX: number, shipZ: number, targetX: number, targetZ: number, bounds: SafeBounds) {
  const inPierZone = shipX > PIER_OBSTACLE.xMin && shipX < PIER_OBSTACLE.xMax && shipZ > PIER_OBSTACLE.zMin;
  const crossesPier = segmentIntersectsBox(shipX, shipZ, targetX, targetZ, PIER_OBSTACLE);
  if (!inPierZone && !crossesPier) return { x: targetX, z: targetZ, detouringPier: false };
  const sideX = shipX < 0 ? PIER_OBSTACLE.xMin - 4 : PIER_OBSTACLE.xMax + 4;
  const safeClearZ = Math.max(bounds.safeZ0, PIER_OBSTACLE.clearZ);
  // Jika masih di sisi kiri/kanan dermaga (z > zMin), keluar dulu ke utara dermaga di sisi yang sama
  if (shipZ > PIER_OBSTACLE.zMin + 2) {
    return { x: Math.max(bounds.safeX0, Math.min(bounds.safeX1, sideX)), z: safeClearZ, detouringPier: true };
  }
  const targetSideX = targetX < 0 ? PIER_OBSTACLE.xMin - 4 : PIER_OBSTACLE.xMax + 4;
  return { x: Math.max(bounds.safeX0, Math.min(bounds.safeX1, targetSideX)), z: safeClearZ, detouringPier: true };
}

/** Prediksi lintasan dari laju & haluan untuk mendeteksi keluar batas lebih awal. */
export function predictPathOutOfBounds(shipX: number, shipZ: number, shipH: number, shipLaju: unknown, bounds: SafeBounds) {
  const speed = Math.max(0, Number(shipLaju) || 0);
  const lookaheadSec = Math.max(1.2, Math.min(3.0, 1.0 + speed * 0.22));
  const projSpeed = Math.max(speed, 1.4);
  const vx = Math.sin(shipH) * projSpeed;
  const vz = Math.cos(shipH) * projSpeed;

  let willExit = false;
  let exitWall = "";
  let timeToExit = Infinity;
  const steps = 6;
  for (let s = 1; s <= steps; s++) {
    const t = (lookaheadSec * s) / steps;
    const px = shipX + vx * t;
    const pz = shipZ + vz * t;
    if (px < bounds.safeX0) { willExit = true; exitWall = "west"; timeToExit = t; break; }
    if (px > bounds.safeX1) { willExit = true; exitWall = "east"; timeToExit = t; break; }
    if (pz < bounds.safeZ0) { willExit = true; exitWall = "north"; timeToExit = t; break; }
    if (pz > bounds.safeZ1) { willExit = true; exitWall = "south"; timeToExit = t; break; }
  }
  return { willExit, exitWall, timeToExit, lookaheadSec };
}

export function calcDepth(x: number, z: number): number {
  const n = Math.min(1, Math.max(0, (-z - 10) / 630));
  return Math.max(
    1.5,
    2 + n * n * 18 + 20 * n +
      Math.sin(0.021 * x + 1.3) * Math.cos(0.017 * z) * 3 * n +
      Math.max(0, -640 - z) * 0.05
  );
}

/** Kedalaman & kepadatan (rame) di sebuah titik, persis rumus game (module 816407). */
export function calcSpotRameAt(px: number, pz: number, spots: unknown): { depth: number; rame: number } {
  const depth = calcDepth(px, pz);
  let rame = 0.35 * (0.7 + 0.6 * Math.min(1, depth / 30));
  if (Array.isArray(spots)) {
    for (const o of spots) {
      if (!isSpot(o)) continue;
      const ratio = Math.hypot(o.x - px, o.z - pz) / (o.r || 30);
      if (ratio >= 1) continue;
      rame += (o.kaya || 0) * (1 - ratio * ratio);
    }
  }
  return { depth, rame: Math.min(1, rame) };
}

/** Titik sintetis di kolom x kapal yang kedalamannya paling dekat dengan target. */
export function findSafeWaypointForDepth(target: DepthTarget, shipX: number, lepasM = 0) {
  const b = getBoatSafeBounds(lepasM);
  const desiredDepth = target.optimalDepth || target.minDepth || 12;
  const safeX = Math.max(b.safeX0 + 12, Math.min(b.safeX1 - 12, Number.isFinite(shipX) ? shipX : 0));
  let bestZ = b.safeZ0;
  let bestErr = Infinity;
  for (let z = b.safeZ1; z >= b.safeZ0; z -= 5) {
    const d = calcDepth(safeX, z);
    const inRange = d >= (target.minDepth || 0) && (target.maxDepth == null || d <= target.maxDepth);
    const err = Math.abs(d - desiredDepth) + (inRange ? 0 : 100);
    if (err < bestErr) {
      bestErr = err;
      bestZ = z;
    }
  }
  const depth = calcDepth(safeX, bestZ);
  return {
    id: "synthetic-depth-waypoint",
    x: safeX,
    z: bestZ,
    r: 20,
    kaya: 0.45,
    depth,
    isRamai: false,
    isFiveBar: false,
    meetsDepth: depth >= (target.minDepth || 0) && (target.maxDepth == null || depth <= target.maxDepth),
    isSyntheticDepthPoint: true
  };
}

/** Spot Ramai yang bisa dijangkau kapal, urut dari terdalam ke terdangkal. */
export function getReachableRamaiSpots(spots: unknown, lepasM = 0) {
  if (!Array.isArray(spots) || spots.length === 0) return [];
  const bounds = getBoatSafeBounds(lepasM);
  const list = spots
    .filter((s): s is SeaSpot => isSpot(s) && s.z >= bounds.z0 && s.z <= bounds.z1 && s.x >= bounds.x0 && s.x <= bounds.x1)
    .map((s) => {
      const { depth, rame } = calcSpotRameAt(s.x, s.z, spots);
      const kaya = s.kaya || 0;
      const isRamai = kaya >= RAMAI_MIN_KAYA || rame >= 0.65;
      const isFiveBar = kaya >= FIVE_BAR_MIN_KAYA || rame >= 0.85;
      const bars = isFiveBar ? 5 : Math.max(1, Math.min(5, Math.round(rame * 5)));
      return { ...s, depth, depthM: Math.round(depth), kaya, rame, bars, isRamai, isFiveBar };
    })
    .filter((s) => s.isRamai);

  list.sort((a, b) => (b.depth - a.depth) || (b.rame - a.rame));
  return list;
}
