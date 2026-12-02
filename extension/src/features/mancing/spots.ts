// Pemilihan spot memancing: peringkat area (kedalaman × kepadatan × jarak), titik acak di dalam
// spot yang menjauhi perahu pemain lain, dan penyaringan kru sendiri dari daftar "perahu lain".
// Murni: posisi kapal, jarak lepas pantai (`lepasM`), waktu, dan state kunci/jejak dioper pemanggil.
import {
  FIVE_BAR_MIN_KAYA, RAMAI_MIN_KAYA, calcSpotRameAt, clampPointToSafeBounds, getBoatSafeBounds,
  type DepthTarget, type SafeBounds, type SeaSpot
} from "./sea.ts";

export interface Boat {
  id?: string;
  nama?: string;
  x: number;
  z: number;
  [key: string]: unknown;
}

// ---- Kru sendiri vs perahu lain (anti-dempet) ----
// 1) nama cocok dengan kru sekapal, 2) perahu yang "ikut terbawa": tetap < COMPANION_NEAR_M dari
// kita sementara kapal kita melaju >= COMPANION_TRAVEL_M (penumpang yang tampil sebagai perahu biasa).
export const COMPANION_NEAR_M = 12;
export const COMPANION_TRAVEL_M = 25;
export const COMPANION_HOLD_MS = 60000;

export interface CompanionRecord {
  startX: number;
  startZ: number;
  startAt: number;
  companionUntil: number;
}
export type CompanionTrack = Map<string, CompanionRecord>;

/** Perbarui jejak perahu yang menempel pada kapal kita (dimutasi & dikembalikan). */
export function updateCompanionTrack(others: unknown, shipX: number, shipZ: number, now: number, track: CompanionTrack): CompanionTrack {
  const seen = new Set<string>();
  for (const o of Array.isArray(others) ? (others as Array<Boat | null>) : []) {
    if (!o || !o.id) continue;
    seen.add(o.id);
    const near = Math.hypot(o.x - shipX, o.z - shipZ) < COMPANION_NEAR_M;
    let rec = track.get(o.id);
    if (!near) {
      if (rec) rec.startAt = 0;
      continue;
    }
    if (!rec) {
      rec = { startX: shipX, startZ: shipZ, startAt: now, companionUntil: 0 };
      track.set(o.id, rec);
    }
    if (!rec.startAt) {
      rec.startX = shipX;
      rec.startZ = shipZ;
      rec.startAt = now;
    }
    if (Math.hypot(shipX - rec.startX, shipZ - rec.startZ) >= COMPANION_TRAVEL_M) {
      rec.companionUntil = now + COMPANION_HOLD_MS;
      rec.startX = shipX;
      rec.startZ = shipZ;
      rec.startAt = now;
    }
  }
  for (const id of [...track.keys()]) if (!seen.has(id)) track.delete(id);
  return track;
}

/** Perahu asing saja: tanpa kru sekapal (nama) dan tanpa penumpang yang ikut terbawa. */
export function filterCrewFromOthers<T extends Boat>(others: unknown, crewNames: unknown[], track: CompanionTrack, now: number): T[] {
  const names = new Set((crewNames || []).map((n) => String(n || "").trim().toLowerCase()).filter(Boolean));
  return (Array.isArray(others) ? (others as Array<T | null>) : []).filter((o): o is T => {
    if (!o) return false;
    if (o.nama && names.has(String(o.nama).trim().toLowerCase())) return false;
    const rec = o.id ? track.get(o.id) : undefined;
    return !(rec && rec.companionUntil > now);
  });
}

export function nearestOtherBoatDist(px: number, pz: number, others: unknown): number {
  if (!Array.isArray(others) || others.length === 0) return Infinity;
  let best = Infinity;
  for (const o of others as Array<Partial<Boat> | null>) {
    if (!o || typeof o.x !== "number" || typeof o.z !== "number") continue;
    best = Math.min(best, Math.hypot(o.x - px, o.z - pz));
  }
  return best;
}

// ---- Titik di dalam spot ----
/** Jarak < 9 m dianggap terlalu dempet dengan pemain lain. */
export const PLAYER_CROWD_DIST = 9;
/** Target jarak aman dari pemain lain saat geser posisi. */
export const PLAYER_SAFE_DIST = 15;
export const PLAYER_NUDGE_COOLDOWN_MS = 15000;

export interface SpotLock {
  key: string;
  x: number;
  z: number;
  pickedAt: number;
}

export interface PickSpot extends SeaSpot {
  isSyntheticDepthPoint?: boolean;
}

export function spotLockKey(spot: { id?: unknown; x: number; z: number } | null | undefined): string {
  if (!spot) return "";
  return spot.id !== undefined ? String(spot.id) : `${Math.round(spot.x)}:${Math.round(spot.z)}`;
}

export interface PickOffsetOptions {
  /** Titik yang dipilih sebelumnya; dipakai lagi selama spotnya sama dan tidak dempet. */
  lock: SpotLock | null;
  lepasM: number;
  now: number;
  forceRepick?: boolean;
  rng?: () => number;
}

export interface PickOffsetResult {
  x: number;
  z: number;
  movedForPlayer: boolean;
  /** Kunci baru yang harus disimpan pemanggil. */
  lock: SpotLock;
}

/**
 * Titik agak acak di dalam zona spot yang mempertahankan tier kedalaman & kepadatan (5/5 Ramai),
 * sekaligus menjauh dari perahu pemain lain. Titik terkunci dipakai ulang agar kapal tidak zig-zag.
 */
export function pickOffsetPointInSpot(
  spot: PickSpot | null | undefined,
  spots: unknown,
  otherBoats: unknown,
  target: DepthTarget | null | undefined,
  bounds: SafeBounds,
  { lock, lepasM, now, forceRepick = false, rng = Math.random }: PickOffsetOptions
): PickOffsetResult | null {
  if (!spot) return null;
  const key = spotLockKey(spot);
  const others = Array.isArray(otherBoats) ? otherBoats : [];

  if (!forceRepick && lock && lock.key === key && nearestOtherBoatDist(lock.x, lock.z, others) >= PLAYER_CROWD_DIST) {
    return { x: lock.x, z: lock.z, movedForPlayer: false, lock };
  }

  const basePt = clampPointToSafeBounds(spot.x, spot.z, lepasM);
  if (spot.isSyntheticDepthPoint) {
    const pt = clampPointToSafeBounds(basePt.x + (rng() - 0.5) * 40, basePt.z + (rng() - 0.5) * 16, lepasM);
    return { x: pt.x, z: pt.z, movedForPlayer: false, lock: { key, x: pt.x, z: pt.z, pickedAt: now } };
  }

  const centerEval = calcSpotRameAt(basePt.x, basePt.z, spots);
  const radius = Math.max(12, spot.r || 30);
  const wantsDeep30 = !!target && target.maxDepth == null && centerEval.depth >= 30;
  const reqMinDepth = wantsDeep30 ? Math.max(30, target?.minDepth || 0) : (target?.minDepth || 0);
  const effectiveMinDepth = wantsDeep30 ? Math.max(reqMinDepth, centerEval.depth - 1.5) : reqMinDepth;
  const reqMaxDepth = target?.maxDepth ?? null;
  // Pertahankan 5/5 Ramai bila pusat spot 5/5, atau tetap Ramai.
  const minRame = centerEval.rame >= 0.85 ? Math.min(0.85, centerEval.rame - 0.03) : Math.max(0.65, centerEval.rame - 0.05);

  const candidates = [{ x: basePt.x, z: basePt.z, rame: centerEval.rame, depth: centerEval.depth }];
  const sampleCount = 20;
  for (let i = 0; i < sampleCount; i++) {
    const angle = (i / sampleCount) * Math.PI * 2 + rng() * 0.35;
    const frac = 0.16 + rng() * 0.46; // 16%–62% dari radius spot
    const pt = clampPointToSafeBounds(spot.x + Math.cos(angle) * radius * frac, spot.z + Math.sin(angle) * radius * frac, lepasM);
    if (pt.x < bounds.safeX0 || pt.x > bounds.safeX1 || pt.z < bounds.safeZ0 || pt.z > bounds.safeZ1) continue;
    const ev = calcSpotRameAt(pt.x, pt.z, spots);
    if (ev.depth < effectiveMinDepth) continue;
    if (reqMaxDepth != null && ev.depth > reqMaxDepth) continue;
    if (ev.rame < minRame) continue;
    candidates.push({ x: pt.x, z: pt.z, rame: ev.rame, depth: ev.depth });
  }

  let best = candidates[0]!;
  let bestScore = -Infinity;
  for (const c of candidates) {
    const playerDist = nearestOtherBoatDist(c.x, c.z, others);
    const crowdPenalty = playerDist < PLAYER_CROWD_DIST ? -500 : (playerDist < PLAYER_SAFE_DIST ? -120 : 0);
    const spacingBonus = Math.min(28, Number.isFinite(playerDist) ? playerDist : 28) * 6;
    const score = crowdPenalty + spacingBonus + c.rame * 120 + rng() * 34; // variasi natural dalam tier sama
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return { x: best.x, z: best.z, movedForPlayer: forceRepick && others.length > 0, lock: { key, x: best.x, z: best.z, pickedAt: now } };
}

// ---- Peringkat area ----

export interface RankedSpot extends SeaSpot {
  depth: number;
  rame: number;
  bars: number;
  dist: number;
  tier: number;
  isRamai: boolean;
  isFiveBar: boolean;
  isDeep30: boolean;
  meetsDepth: boolean;
  score: number;
}

/**
 * Urutkan spot terjangkau dari terbaik. Untuk target laut dalam (tanpa maxDepth) spot dalam & Ramai
 * (≥30 m atau ≥minDepth profil) selalu menang, lalu yang terdalam; untuk target dangkal, yang paling
 * dekat ke kedalaman optimal dan paling ramai.
 */
export function rankFishingAreas(spots: SeaSpot[] | null | undefined, shipX: number, shipZ: number, target: DepthTarget, lepasM: number): RankedSpot[] {
  if (!spots || spots.length === 0) return [];
  const minDepth = target.minDepth || 0;
  const maxDepth = target.maxDepth ?? null;
  const bounds = getBoatSafeBounds(lepasM);
  const pool = spots.filter((s) => s.z >= bounds.z0 && s.z <= bounds.z1 && s.x >= bounds.x0 && s.x <= bounds.x1);
  if (pool.length === 0) return [];

  const ranked = pool.map((s): RankedSpot => {
    const { depth: d, rame } = calcSpotRameAt(s.x, s.z, spots);
    const kaya = s.kaya || 0;
    const dist = Math.hypot(s.x - shipX, s.z - shipZ);
    const meetsDepth = d >= minDepth && (maxDepth === null || d <= maxDepth);
    // Rumus rame resmi game (sama dengan Sonar & daftar Ramai).
    const isRamai = kaya >= RAMAI_MIN_KAYA || rame >= 0.65;
    const isFiveBar = kaya >= FIVE_BAR_MIN_KAYA || rame >= 0.85;
    const bars = isFiveBar ? 5 : Math.max(1, Math.min(5, Math.round(rame * 5)));
    const isDeep30 = maxDepth === null && d >= Math.max(30, minDepth);
    const tier = isDeep30 && isFiveBar ? 6
      : isDeep30 && isRamai ? 5
      : meetsDepth && isFiveBar ? 4
      : meetsDepth && isRamai ? 3
      : meetsDepth ? 2
      : isRamai ? 1
      : 0;
    const depthBonus = maxDepth !== null ? Math.max(0, 60 - Math.abs(d - (target.optimalDepth || 5)) * 8) : d * 100;
    const score = maxDepth !== null
      ? tier * 100000 + rame * 450 + kaya * 200 + depthBonus - dist * 0.08
      : tier * 100000 + depthBonus + rame * 45 + kaya * 20 + Math.max(0, -s.z) * 0.01;
    return { ...s, depth: d, rame, bars, dist, tier, isRamai, isFiveBar, isDeep30, meetsDepth, score };
  });
  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}

/**
 * Spot terbaik, dengan histeresis: spot yang sedang dituju dipertahankan selama tier-nya tidak
 * lebih rendah dan selisih skornya < 120 (kapal tidak zig-zag antar spot setara).
 */
export function pickBestCrowdedSpot(ranked: RankedSpot[], current: { id?: unknown; x: number; z: number } | null): RankedSpot | null {
  const best = ranked[0];
  if (!best) return null;
  if (current) {
    const locked = ranked.find((s) =>
      (current.id !== undefined && s.id === current.id) || Math.hypot(s.x - current.x, s.z - current.z) < 6);
    if (locked && locked.tier >= best.tier && best.score - locked.score < 120) return locked;
  }
  return best;
}
