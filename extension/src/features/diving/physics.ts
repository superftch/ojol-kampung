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
 * Waktu renang (detik) dari a ke b dengan kedalaman d (m). Gerak horizontal dan tegak berjalan
 * bersamaan, jadi waktunya maksimum dari keduanya. Laju memakai rata-rata kedalaman kedua ujung.
 */
export function swimTime(ax: number, az: number, ad: number, bx: number, bz: number, bd: number): number {
  const avg = (Math.max(0, ad) + Math.max(0, bd)) / 2;
  const horiz = Math.hypot(ax - bx, az - bz) / horizSpeed(avg);
  const dv = bd - ad;
  const vert = dv > 0 ? dv / sinkSpeed(avg) : dv < 0 ? -dv / riseSpeed(avg) : 0;
  return Math.max(horiz, vert);
}
