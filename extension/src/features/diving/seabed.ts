// Model dasar laut diving tanpa DOM/chrome: batas area, kedalaman getDepth(x, z), aturan mutiara
// per kedalaman, dan tata letak kerang cadangan yang deterministik per hari (dipakai sebelum
// layout asli dari scene game tersedia lewat ks_real_kerang_loaded). Angka & algoritme sama
// dengan versi di content script sebelum dipisah: hasil untuk hari yang sama tidak berubah.

export const LAUT = { x0: -320, x1: 320, z0: -640, z1: -6, masuk: { x: 0, z: -26 } } as const;
export const KERANG_CONFIG = { jumlah: 72, jarak_min: 18, dalam_min: 4 } as const;
export const MUTIARA_RULES = { dalam_min_biasa: 18, dalam_min_langka: 40 } as const;

/** PRNG deterministik dari seed string (FNV-1a + mulberry32). */
export function makeRng(seed: string): () => number {
  let e = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    e ^= seed.charCodeAt(i);
    e = Math.imul(e, 0x1000193);
  }
  e = (e >>> 0) || 1;
  return () => {
    let a = Math.imul((e = (e + 0x6d2b79f5) | 0) ^ (e >>> 15), 1 | e);
    return (((a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a) ^ (a >>> 14)) >>> 0) / 0x100000000;
  };
}

const clamp = (val: number, min: number, max: number): number => Math.min(max, Math.max(min, val));

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

const BUMPS = [
  { x: -150, z: -170, r: 46, t: 7 },
  { x: 120, z: -235, r: 52, t: 11 },
  { x: -40, z: -345, r: 40, t: 13 },
  { x: 225, z: -120, r: 38, t: 5 }
] as const;

/** Kedalaman (m) dasar laut di (x, z), sama dengan rumus terrain game. */
export function getDepth(x: number, z: number): number {
  const t = clamp((-z - 4) / 620, 0, 1);
  let n = 1.2 + 5.5 * smoothstep(0, 0.2, t) + 28 * smoothstep(0.18, 0.74, t);
  n += Math.sin(0.031 * x + 1.7) * Math.cos(0.027 * z) * 1.5 * smoothstep(0.04, 0.3, t) +
       2.2 * Math.sin(0.011 * x - 0.013 * z) * t;
  for (const b of BUMPS) n -= b.t * Math.exp(-((x - b.x) ** 2 + (z - b.z) ** 2) / (b.r * b.r));
  const i = smoothstep(-305, -235, x) * (1 - smoothstep(235, 305, x));
  const s = (z - (-505 + 44 * Math.sin(0.0105 * x + 0.6))) / (34 + 9 * Math.sin(0.021 * x + 2));
  return Math.max(0.9, n + 31 * Math.exp(-s * s) * i);
}

/** Tanggal hari ini di WIB (YYYY-MM-DD): kunci layout & reset harian. */
export function getTodayWIB(now = Date.now()): string {
  return new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export interface ShellPosition {
  i: number;
  x: number;
  z: number;
  d: number;
  putar?: number;
  besar?: number;
  [key: string]: unknown;
}

export type ShellKategori = "langka" | "biasa" | "kosong";

export type DescribedShell<T extends ShellPosition = ShellPosition> = T & {
  kategori: ShellKategori;
  labelKategori: string;
  badgeColor: string;
};

/** Kategori mutiara dari kedalaman kerang (aturan game: >=40 m langka, >=18 m biasa). */
export function describeShell<T extends ShellPosition>(k: T): DescribedShell<T> {
  if (k.d >= MUTIARA_RULES.dalam_min_langka) {
    return { ...k, kategori: "langka", labelKategori: "Palung (≥40m) - Mutiara Langka 300 Koin!", badgeColor: "#b794f4" };
  }
  if (k.d >= MUTIARA_RULES.dalam_min_biasa) {
    return { ...k, kategori: "biasa", labelKategori: "Dalam (≥18m) - Mutiara Biasa 100 Koin", badgeColor: "#ecc94b" };
  }
  return { ...k, kategori: "kosong", labelKategori: "Cetek (<18m) - Pasti Kosong", badgeColor: "#718096" };
}

/** Tata letak kerang cadangan untuk `hari` (deterministik; sama untuk semua pemain). */
export function generateKerangFallback(hari: string, jumlah: number = KERANG_CONFIG.jumlah): DescribedShell[] {
  const rng = makeRng(`diving:kerang:${hari}`);
  const list: DescribedShell[] = [];
  let attempts = 0;
  while (list.length < jumlah && attempts++ < 6000) {
    const x = LAUT.x0 + 22 + rng() * (LAUT.x1 - LAUT.x0 - 44);
    const z = LAUT.z0 + 22 + rng() * (LAUT.z1 - LAUT.z0 - 60);
    const d = getDepth(x, z);
    const r = rng();
    if (d < KERANG_CONFIG.dalam_min) continue;
    if (r > 0.3 + 0.7 * Math.min(1, d / 36)) continue;
    if (Math.hypot(x - LAUT.masuk.x, z - LAUT.masuk.z) < 40) continue;
    if (list.some((k) => Math.hypot(k.x - x, k.z - z) < KERANG_CONFIG.jarak_min)) continue;
    list.push(describeShell({
      i: list.length,
      x: Math.round(10 * x) / 10,
      z: Math.round(10 * z) / 10,
      d: Math.round(10 * d) / 10,
      putar: Math.round(628 * rng()) / 100,
      besar: Math.round((0.85 + 0.5 * rng()) * 100) / 100
    }));
  }
  return list;
}
