// Fisika renang & tabrakan diving, disalin dari client game (temuan statis, bundle
// 3ij3dydvbaopj.js + config 37_hfanna0dbi.js, 3 Des 2026). Modul murni tanpa DOM.
//
// Config `gerak`: laju 3.4 m/dtk di permukaan; di kedalaman `dalam_penuh` (60 m) laju tinggal
// `laju_dalam` (0.55) kalinya; naik/turun = laju tegak di permukaan (2.4 / 2).
// gerakPemain (per frame, d = max(0, -p.y)):
//   h = 1 - (1 - laju_dalam) * clamp(d / dalam_penuh, 0, 1)
//   horizontal = laju * h  (tegak tidak mengurangi laju horizontal: keduanya berjalan bersamaan)
//   naik  = naik  * (0.55 + 0.45 * h)
//   turun = turun * h
//   tanpa tegak dan |vy| < 0.05: daya apung +0.1 (d < 5) atau -0.12 * smoothstep(30, 60, d) (d > 30)
// Tabrakan: hanya `dunia.batuBesar` {x, y, z, r}; pemain didorong keluar bila jarak < r + 0.45.
// Dasar laut: y >= tinggi(x, z) + 0.55; permukaan: y <= pen.apung (-0.15 saat diam).
// Buka kerang: jarak 3D ke (k.x, item.y + 0.3, k.z) < jangkau_m (3.2).
//
// batuBesar (bangunHiasan, seed tetap "diving:hiasan:1", sama untuk semua hari): hanya batu dari
// tiga hamparan pasir {(-205,-300) r70, (215,-395) r62, (30,-110) r34}. Reproduksi generator:
// 386 batu (171 di mode low), r 1.32-3.84, puncak (y + r) paling tinggi 5.72 m di atas dasar.

export const GERAK = { laju: 3.4, laju_dalam: 0.55, dalam_penuh: 60, naik: 2.4, turun: 2 } as const;
export const PLAYER_R = 0.45;
export const FLOOR_CLEAR = 0.55;
export const SURFACE_Y = -0.15;
export const JANGKAU_M = 3.2;
/** Puncak batuBesar tertinggi di atas dasar laut (reproduksi generator, lihat atas). */
export const ROCK_TOP_MAX = 5.72;
/** Hamparan pasir tempat semua batuBesar berada. */
export const ROCK_FIELDS = [
  { x: -205, z: -300, r: 70 },
  { x: 215, z: -395, r: 62 },
  { x: 30, z: -110, r: 34 }
] as const;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Faktor laju terhadap kedalaman (m, positif ke bawah); fungsi `j` di modul config game. */
export function depthFactor(depth: number): number {
  const d = Number.isFinite(depth) ? Math.max(0, depth) : 0;
  return 1 - (1 - GERAK.laju_dalam) * clamp01(d / GERAK.dalam_penuh);
}

export const horizSpeed = (depth: number): number => GERAK.laju * depthFactor(depth);
export const riseSpeed = (depth: number): number => GERAK.naik * (0.55 + 0.45 * depthFactor(depth));
export const sinkSpeed = (depth: number): number => GERAK.turun * depthFactor(depth);

/** Laju tegak / laju horizontal saat tegak = +1 (naik) atau -1 (turun). */
export function verticalRatio(depth: number, tegak: number): number {
  const h = horizSpeed(depth);
  if (tegak > 0) return riseSpeed(depth) / h;
  if (tegak < 0) return sinkSpeed(depth) / h;
  return 0;
}

/** Daya apung pasif (m/dtk) saat tidak menekan naik/turun dan laju tegak hampir nol. */
export function buoyancy(depth: number): number {
  if (depth < 5) return 0.1;
  if (depth > 30) {
    const t = clamp01((depth - 30) / 30);
    return -0.12 * t * t * (3 - 2 * t);
  }
  return 0;
}

/**
 * Waktu renang tercepat (detik) dari a ke b dengan kedalaman d (m): profil naik -> jelajah -> turun
 * dari diveProfile (laju horizontal mengikuti "Berat" di kedalaman pemain).
 */
export function swimTime(ax: number, az: number, ad: number, bx: number, bz: number, bd: number): number {
  return diveProfile(Math.hypot(ax - bx, az - bz), ad, bd).time;
}

// ---- Profil kedalaman tercepat ------------------------------------------------------------------
// "Berat" di HUD game = depthFactor(kedalaman pemain): laju horizontal ditentukan kedalaman pemain
// saat itu, sedangkan naik/turun berjalan bersamaan tanpa mengurangi laju horizontal. Jalur
// tercepat a -> b (kedalaman) sejauh D mendatar karena itu: naik secepatnya ke kedalaman jelajah c,
// meluncur di c, lalu turun secepatnya tepat waktu untuk tiba di b. Integral per kedalaman
// ditabelkan; c dicari di grid 0.5 m.

const TABLE_STEP = 0.25;
const TABLE_MAX = 120;
const TABLE_N = Math.round(TABLE_MAX / TABLE_STEP);
/** ∫ dz / laju naik, ∫ dz / laju turun, ∫ laju horizontal / laju naik dz, ∫ laju horizontal / laju turun dz. */
const T_RISE = new Float64Array(TABLE_N + 1);
const T_SINK = new Float64Array(TABLE_N + 1);
const X_RISE = new Float64Array(TABLE_N + 1);
const X_SINK = new Float64Array(TABLE_N + 1);
for (let i = 1; i <= TABLE_N; i++) {
  const z0 = (i - 1) * TABLE_STEP;
  const z1 = i * TABLE_STEP;
  const avg = (f: (z: number) => number): number => (f(z0) + f(z1)) * 0.5 * TABLE_STEP;
  T_RISE[i] = (T_RISE[i - 1] ?? 0) + avg((z) => 1 / riseSpeed(z));
  T_SINK[i] = (T_SINK[i - 1] ?? 0) + avg((z) => 1 / sinkSpeed(z));
  X_RISE[i] = (X_RISE[i - 1] ?? 0) + avg((z) => horizSpeed(z) / riseSpeed(z));
  X_SINK[i] = (X_SINK[i - 1] ?? 0) + avg((z) => horizSpeed(z) / sinkSpeed(z));
}
function lookup(table: Float64Array, depth: number): number {
  const f = Math.min(TABLE_N, Math.max(0, depth) / TABLE_STEP);
  const i = Math.min(TABLE_N - 1, Math.floor(f));
  const lo = table[i] ?? 0;
  const hi = table[i + 1] ?? lo;
  return lo + (hi - lo) * (f - i);
}

/** Kedalaman jelajah terdangkal: tetap di bawah air (status permukaan game mulai ~0.3 m). */
export const CRUISE_MIN_DEPTH = 1;

export interface DiveProfile {
  /** Waktu tempuh (detik, 1x). */
  time: number;
  /** Kedalaman jelajah terbaik (m). */
  cruise: number;
  /** Jarak mendatar yang tertempuh selama turun dari jelajah ke tujuan (m). */
  sinkRun: number;
}

/**
 * Waktu tercepat menempuh `horiz` meter mendatar dari kedalaman `from` ke `to` menurut fisika
 * gerakPemain (naik -> jelajah -> turun), dengan kedalaman jelajah terbaik.
 */
export function diveProfile(horiz: number, from: number, to: number, minDepth = CRUISE_MIN_DEPTH): DiveProfile {
  const D = Number.isFinite(horiz) ? Math.max(0, horiz) : 0;
  const a = Number.isFinite(from) ? Math.max(0, from) : 0;
  const b = Number.isFinite(to) ? Math.max(0, to) : 0;
  const hi = Math.min(a, b);
  const lo = Math.min(hi, Math.max(0, minDepth));
  const tRa = lookup(T_RISE, a), xRa = lookup(X_RISE, a);
  const tSb = lookup(T_SINK, b), xSb = lookup(X_SINK, b);
  let best: DiveProfile = { time: Infinity, cruise: hi, sinkRun: 0 };
  for (let c = hi; ; c = Math.max(lo, c - 0.5)) {
    const sinkRun = xSb - lookup(X_SINK, c);
    const covered = xRa - lookup(X_RISE, c) + sinkRun;
    const time = (tRa - lookup(T_RISE, c)) + (tSb - lookup(T_SINK, c)) + Math.max(0, D - covered) / horizSpeed(c);
    if (time < best.time - 1e-9) best = { time, cruise: c, sinkRun };
    if (c <= lo) break;
  }
  return best;
}

/**
 * Perintah tegak untuk mengikuti profil tercepat dari kedalaman sekarang `depth` ke `to` dengan
 * sisa `horiz` meter mendatar: 1 naik ke jelajah, 0 meluncur, null = fase turun/akhir (pakai
 * arahan biasa ke kedalaman tujuan).
 */
export function cruiseTegak(horiz: number, depth: number, to: number): 1 | 0 | null {
  // Dekat kerang (jarak pendekatan navigator) atau naik < 3 m: untungnya kecil, biarkan arahan
  // biasa supaya kedalaman tidak bolak-balik.
  if (!(horiz > 8)) return null;
  const plan = diveProfile(horiz, depth, to);
  if (plan.cruise < depth - 3) return 1;
  if (to > depth + 1 && horiz > plan.sinkRun + 2) return 0;
  return null;
}
