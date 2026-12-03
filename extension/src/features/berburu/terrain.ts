// KampungSebelah - Berburu: medan hutan buru (sungai, kubangan, ketinggian, kerapatan) dan biaya
// berjalan per meter. Modul murni: tanpa DOM, tanpa chrome, tanpa efek samping saat import.
//
// Sumber (temuan statis bundle client, 3 Des 2026, .local/all-chunks-20261203):
//  - 03jganljhkjrv.js (modul aturan berburu): basah `o`, tinggi `m`, dalam `p`, kerapatan `g`,
//    batas jalan `d` (= export G), konstanta T = -0.5 (muka air), Y = 0.36 (ambang hutan lebat),
//    j = 6 (tepi hutan), gerak {jongkok 1.1, jalan 2.3, lari 5.2}, suara {jalan 16, semak 1.45, ranting 32}.
//  - 3wjg3bemos-la.js (kelas layar berburu):
//      bebas(x,z)      = G(H,x,z) && !kenaBatang(x,z,0.28)           (warga)
//      bebasSatwa(x,z) = G(H,x,z) && dalam(H,x,z) <= 0.3 && !kenaBatang(x,z,0.2)
//      diAir = dalam > 0.05 → laju ×0.6, suara langkah ×semak (1.45), bunyi "langkah-air"
//      ranting patah per langkah: 0.04 (jalan) × (kerapatan > Y ? 1 : 0.15)
// Fakta penting: inti sungai (dalam ≥ 0.75 m, |x − garisSungai(z)| ≤ 0.45·lebar) TIDAK bisa
// diseberangi warga maupun satwa. Di Hutan Buru Seberang sungai itu memanjang dari z=0 sampai ujung
// hutan, jadi hutan terbelah dua dan satwa di seberang tidak terjangkau dengan berjalan.

export interface HutanTerrainConfig {
  luas_m: { w: number; h: number };
  masuk: { x: number; z: number };
  benih: number;
  sungai: { tengah: number; ayun: number; panjang: number; lebar: number } | null;
  kubangan: ReadonlyArray<{ x: number; z: number; r: number }>;
}

/** Konstanta game (lihat header). */
export const MUKA_AIR_Y = -0.5;
export const TEPI_HUTAN_M = 6;
export const DALAM_BLOKIR_M = 0.75;
export const DALAM_BASAH_M = 0.05;
export const DALAM_SATWA_MAKS_M = 0.3;
export const AMBANG_HUTAN_LEBAT = 0.36;
export const LAJU_AIR_KALI = 0.6;
export const SUARA_LANGKAH = 16;
export const SUARA_SEMAK_KALI = 1.45;
export const SUARA_RANTING = 32;
export const PELUANG_RANTING_JALAN = 0.04;
export const PELUANG_RANTING_TERBUKA_KALI = 0.15;

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Validasi bentuk `H` (konfigurasi hutan) dari instance game; null bila tidak lengkap. */
export function parseHutanTerrain(raw: unknown): HutanTerrainConfig | null {
  if (!isRec(raw)) return null;
  const luas = raw.luas_m;
  const masuk = raw.masuk;
  if (!isRec(luas) || !isNum(luas.w) || !isNum(luas.h) || !isNum(raw.benih)) return null;
  if (!isRec(masuk) || !isNum(masuk.x) || !isNum(masuk.z)) return null;
  let sungai: HutanTerrainConfig["sungai"] = null;
  const s = raw.sungai;
  if (s != null) {
    if (!isRec(s) || !isNum(s.tengah) || !isNum(s.ayun) || !isNum(s.panjang) || !isNum(s.lebar) || s.panjang === 0) return null;
    sungai = { tengah: s.tengah, ayun: s.ayun, panjang: s.panjang, lebar: s.lebar };
  }
  const kubangan: Array<{ x: number; z: number; r: number }> = [];
  if (Array.isArray(raw.kubangan)) {
    for (const k of raw.kubangan) {
      if (isRec(k) && isNum(k.x) && isNum(k.z) && isNum(k.r) && k.r > 0) kubangan.push({ x: k.x, z: k.z, r: k.r });
    }
  }
  return { luas_m: { w: luas.w, h: luas.h }, masuk: { x: masuk.x, z: masuk.z }, benih: raw.benih, sungai, kubangan };
}

function hash(a: number, e: number, n = 0): number {
  const t = 43758.5453 * Math.sin(127.1 * a + 311.7 * e + 74.7 * n);
  return t - Math.floor(t);
}

function smoothstep(a: number, e: number, n: number): number {
  const t = Math.max(0, Math.min(1, (n - a) / (e - a)));
  return t * t * (3 - 2 * t);
}

function valueNoise(a: number, e: number, n: number): number {
  const t = Math.floor(a);
  const i = Math.floor(e);
  const r = a - t;
  const l = e - i;
  const k = r * r * (3 - 2 * r);
  const s = l * l * (3 - 2 * l);
  const o = hash(t, i, n);
  const m = hash(t + 1, i, n);
  const p = hash(t, i + 1, n);
  return o + (m - o) * k + (p - o) * s + (o - m - p + hash(t + 1, i + 1, n)) * k * s;
}

/** x garis tengah sungai pada z ("garis x menurut z"). */
export function riverCenterX(H: HutanTerrainConfig, z: number): number {
  const s = H.sungai;
  return s ? s.tengah + s.ayun * Math.sin((z / s.panjang) * Math.PI * 2) : 0;
}

/** Tingkat basah 0..1 (1 = inti sungai/kubangan). */
export function wetness(H: HutanTerrainConfig, x: number, z: number): number {
  let t = 0;
  const s = H.sungai;
  if (s) t = 1 - smoothstep(0.45 * s.lebar, 1.7 * s.lebar, Math.abs(x - riverCenterX(H, z)));
  for (const k of H.kubangan) {
    t = Math.max(t, 1 - smoothstep(0.45 * k.r, 1.35 * k.r, Math.hypot(x - k.x, z - k.z)));
  }
  return t;
}

/** Tinggi tanah (dasar air ikut turun ke −1.25). */
export function groundHeight(H: HutanTerrainConfig, x: number, z: number): number {
  const t = 0.001 * H.benih;
  const i = Math.max(
    0.15,
    2.6 +
      2.1 * Math.sin(x / 41 + t) * Math.cos(z / 47 - t) +
      1.1 * Math.sin((x + z) / 21 + 3 * t) +
      0.35 * Math.sin(x / 7.3) * Math.sin(z / 8.1)
  );
  const r = wetness(H, x, z);
  return i * (1 - r) + -1.25 * r;
}

/** Kedalaman air (m) di atas tanah. */
export function waterDepth(H: HutanTerrainConfig, x: number, z: number): number {
  return Math.max(0, MUKA_AIR_Y - groundHeight(H, x, z));
}

/** Kerapatan hutan 0..1 (> AMBANG_HUTAN_LEBAT = lantai hutan lebat, ranting sering patah). */
export function forestDensity(H: HutanTerrainConfig, x: number, z: number): number {
  let t = 0.68 * valueNoise(x / 62, z / 62, H.benih) + 0.32 * valueNoise(x / 23, z / 23, H.benih + 7);
  t = 0.5 + (t - 0.5) * 1.5;
  const i = wetness(H, x, z);
  if (i > 0) t = Math.min(t, 0.36 * (1 - i) + 0.1);
  const r = Math.hypot(x - H.masuk.x, z - H.masuk.z);
  if (r < 16) t = Math.min(t, 0.26 + (r / 16) * 0.3);
  return Math.max(0, Math.min(1, t));
}

/** Batas jalan medan (export G game): di dalam tepi hutan dan tidak di air dalam. Tanpa batang pohon. */
export function terrainWalkable(H: HutanTerrainConfig, x: number, z: number): boolean {
  return (
    x >= TEPI_HUTAN_M &&
    z >= TEPI_HUTAN_M &&
    x <= H.luas_m.w - TEPI_HUTAN_M &&
    z <= H.luas_m.h - TEPI_HUTAN_M &&
    DALAM_BLOKIR_M > waterDepth(H, x, z)
  );
}

/** Biaya "langkah berdiri" di tanah kering terbuka: suara langkah + harapan ranting patah. */
const BASE_NOISE_PER_STEP = SUARA_LANGKAH + PELUANG_RANTING_JALAN * PELUANG_RANTING_TERBUKA_KALI * SUARA_RANTING;

/**
 * Biaya relatif per meter berjalan (1 = tanah kering terbuka), dari aturan game:
 * waktu tempuh (1/laju: air ×0.6) × suara yang dipancarkan per langkah (air ×1.45 + ranting patah
 * di hutan lebat). Makin tinggi = makin lama dan makin berisik (satwa mendengar → kabur).
 */
export function walkCostPerMeter(H: HutanTerrainConfig, x: number, z: number): number {
  const wet = waterDepth(H, x, z) > DALAM_BASAH_M;
  const dense = forestDensity(H, x, z) > AMBANG_HUTAN_LEBAT;
  const speedMul = wet ? LAJU_AIR_KALI : 1;
  const twig = PELUANG_RANTING_JALAN * (dense ? 1 : PELUANG_RANTING_TERBUKA_KALI) * SUARA_RANTING;
  const noisePerStep = SUARA_LANGKAH * (wet ? SUARA_SEMAK_KALI : 1) + twig;
  return (1 / speedMul) * (noisePerStep / BASE_NOISE_PER_STEP);
}
