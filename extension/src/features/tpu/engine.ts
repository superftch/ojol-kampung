// KampungSebelah - TPU & Pusaka Mbah Rukmi: data perabot, jam angker, rute, dan pathfinder A*
// (murni, tanpa DOM/chrome). Dipindah apa adanya dari content script lama.

export interface Kotak { x0: number; y0: number; x1: number; y1: number }

export interface BendaTpu {
  id: string;
  nama: string;
  luar: boolean;
  x: number;
  y: number;
  kotak: Kotak;
  /** Titik berdiri aman (jarak <= 1.1 m, jarak_geledah resmi game). */
  standX: number;
  standY: number;
  icon: string;
}

export interface Point { x: number; y: number }

// Definisi 12 Perabot Resmi KampungSebelah di TPU & Rumah Mbah Rukmi
// Koordinat kotak & center diambil langsung dari modul game tpu-rules (id: 437156)
// standX & standY: titik berdiri aman dengan jarak <= 1.1m (jarak_geledah resmi game)
export const BENDA_TPU: readonly BendaTpu[] = [
  // --- 7 Perabot di Dalam Rumah Mbah Rukmi ---
  { id: "dipan", nama: "Dipan kayu", luar: false, x: 44.3, y: 13.15, kotak: { x0: 43.75, y0: 12.1, x1: 44.85, y1: 14.2 }, standX: 45.3, standY: 13.15, icon: "🛏️" },
  { id: "lemari", nama: "Lemari tua", luar: false, x: 49.92, y: 13.15, kotak: { x0: 49.55, y0: 12.4, x1: 50.3, y1: 13.9 }, standX: 49.0, standY: 13.15, icon: "🚪" },
  { id: "peti", nama: "Peti kayu", luar: false, x: 44.35, y: 15.75, kotak: { x0: 43.8, y0: 15.3, x1: 44.9, y1: 16.2 }, standX: 45.2, standY: 15.75, icon: "📦" },
  { id: "tungku", nama: "Tungku dapur", luar: false, x: 44.52, y: 8.8, kotak: { x0: 43.75, y0: 8.3, x1: 45.3, y1: 9.3 }, standX: 45.8, standY: 8.8, icon: "🔥" },
  { id: "gentong", nama: "Gentong air", luar: false, x: 49.8, y: 8.7, kotak: { x0: 49.4, y0: 8.3, x1: 50.2, y1: 9.1 }, standX: 48.8, standY: 8.7, icon: "🏺" },
  { id: "meja", nama: "Meja kecil", luar: false, x: 49.2, y: 15.6, kotak: { x0: 48.8, y0: 15.32, x1: 49.6, y1: 15.88 }, standX: 48.2, standY: 15.6, icon: "🪵" },
  { id: "bale", nama: "Bale bambu", luar: false, x: 49.0, y: 17.25, kotak: { x0: 48.05, y0: 16.85, x1: 49.95, y1: 17.65 }, standX: 47.5, standY: 17.25, icon: "🛖" },
  // --- 5 Benda di Pekarangan Luar Rumah Mbah Rukmi ---
  { id: "tong", nama: "Tong kayu", luar: true, x: 44.7, y: 7.45, kotak: { x0: 44.3, y0: 7.05, x1: 45.1, y1: 7.85 }, standX: 44.7, standY: 6.5, icon: "🪣" },
  { id: "kayu", nama: "Kayu bakar", luar: true, x: 48.55, y: 7.47, kotak: { x0: 47.5, y0: 7.1, x1: 49.6, y1: 7.85 }, standX: 48.55, standY: 6.5, icon: "🪵" },
  { id: "kandang", nama: "Kandang ayam", luar: true, x: 53.85, y: 10.4, kotak: { x0: 53.0, y0: 9.8, x1: 54.7, y1: 11.0 }, standX: 52.3, standY: 10.4, icon: "🐔" },
  { id: "lesung", nama: "Lesung batu", luar: true, x: 52.9, y: 15.62, kotak: { x0: 52.2, y0: 15.3, x1: 53.6, y1: 15.95 }, standX: 51.5, standY: 15.62, icon: "🪨" },
  { id: "sumur", nama: "Sumur tua", luar: true, x: 39.5, y: 21.5, kotak: { x0: 38.55, y0: 20.55, x1: 40.45, y1: 22.45 }, standX: 39.5, standY: 20.0, icon: "🪣" }
];

export const findBenda = (id: string | null): BendaTpu | undefined =>
  id === null ? undefined : BENDA_TPU.find((b) => b.id === id);

// Hitung jarak ke kotak interaksi benda (mengikuti rumus jarak_geledah game di modul 265409)
export function distanceToBox(px: number, py: number, kotak: Kotak): number {
  const dx = Math.max(kotak.x0 - px, 0, px - kotak.x1);
  const dy = Math.max(kotak.y0 - py, 0, py - kotak.y1);
  return Math.hypot(dx, dy);
}

/** jarak_geledah resmi (config 348361, pusaka.jarak_geledah). */
export const JARAK_GELEDAH = 1.1;

// --- State game JelajahTpu (dibaca bridge dari React; bundle live 3 Des 2026, chunk 3vnvj5vtantkf.js) ---

/** jam_angker resmi (config 348361): 23:00 sampai 03:00 WIB, dalam menit. */
export const TPU_JAM_ANGKER = { dari: 23 * 60, sampai: 3 * 60 } as const;
/** pusaka.jeda_menit (config 348361): jeda sesudah keluar sebelum bisa mencari lagi. */
export const TPU_JEDA_MENIT = 10;

/** Jam WIB pecahan dari jam server (port `tA`: ((serverNow / 36e5 + 7) % 24 + 24) % 24). */
export function jamWib(serverNow: number): number {
  return ((serverNow / 36e5 + 7) % 24 + 24) % 24;
}

/** Port `b.o` modul 437156: apakah jam WIB (pecahan) masuk jam_angker. */
export function isJamAngker(jam: number): boolean {
  const t = ((jam % 24) + 24) % 24 * 60;
  const { dari, sampai } = TPU_JAM_ANGKER;
  return dari <= sampai ? t >= dari && t < sampai : t >= dari || t < sampai;
}

export interface JamAngker { isAngker: boolean; timeStr: string }

/** Jam angker & teks "HH:MM WIB" dari jam server game (`B`). */
export function jamAngkerDari(serverNow: number): JamAngker {
  const jam = jamWib(serverNow);
  const total = Math.floor(jam * 60);
  const hh = Math.floor(total / 60) % 24;
  const mm = total % 60;
  return { isAngker: isJamAngker(jam), timeStr: `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} WIB` };
}

/** Port `tv.z` modul 265409: sisa waktu seperti teks game ("6 menit" / "45 detik"). */
export function formatSisaWaktu(sampai: number, sekarang: number): string {
  const t = Math.max(0, Math.ceil((sampai - sekarang) / 1e3));
  return t >= 60 ? `${Math.ceil(t / 60)} menit` : `${t} detik`;
}

export interface TpuHasil { tahap: "geledah" | "hasil"; perabot: string | null; pusaka: string | null; kecil: boolean; galat: string | null }

/** State JelajahTpu yang sudah divalidasi (detail ks_tpu_game_state). */
export interface TpuGame {
  sesiId: string | null;
  /** props.sesi.hangus (ms) atau null. */
  hangus: number | null;
  pusakaAktif: boolean;
  tempat: string;
  serverNow: number;
  dekat: string | null;
  jedaSampai: number | null;
  sudah: ReadonlySet<string>;
  hasil: TpuHasil | null;
}

const VALID_IDS = new Set(BENDA_TPU.map((b) => b.id));
const SESI_RE = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * Validasi detail ks_tpu_game_state (data tidak tepercaya). Mengembalikan `{game}` bila semua bagian
 * sesuai pola bundle, atau `{alasan}`; tidak ada nilai pengganti/tebakan.
 */
export function parseTpuGame(detail: unknown): { game: TpuGame } | { alasan: string } {
  if (!detail || typeof detail !== "object") return { alasan: "tidak ada data" };
  const d = detail as Record<string, unknown>;
  if (d.found !== true) return { alasan: "komponen TPU game belum ditemukan" };
  if (typeof d.alasan === "string" && d.alasan) return { alasan: d.alasan.slice(0, 80) };
  const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!fin(d.serverNow)) return { alasan: "jam server tidak terbaca" };
  if (typeof d.tempat !== "string") return { alasan: "tempat tidak terbaca" };
  if (!Array.isArray(d.sudah) || d.sudah.length > BENDA_TPU.length || !d.sudah.every((id) => typeof id === "string" && VALID_IDS.has(id))) {
    return { alasan: "daftar sudah digeledah tidak sesuai" };
  }
  if (d.dekat !== null && !(typeof d.dekat === "string" && VALID_IDS.has(d.dekat))) return { alasan: "benda terdekat tidak dikenal" };
  if (d.jedaSampai !== null && !fin(d.jedaSampai)) return { alasan: "jeda tidak terbaca" };
  const hangusMs = typeof d.hangus === "string" ? Date.parse(d.hangus) : NaN;
  let hasil: TpuHasil | null = null;
  const h = d.hasil;
  if (h && typeof h === "object") {
    const r = h as Record<string, unknown>;
    if (r.tahap === "geledah" || r.tahap === "hasil") {
      const txt = (v: unknown, max: number): string | null => (typeof v === "string" ? v.slice(0, max) : null);
      const perabot = typeof r.perabot === "string" && VALID_IDS.has(r.perabot) ? r.perabot : null;
      hasil = { tahap: r.tahap, perabot, pusaka: txt(r.pusaka, 80), kecil: r.kecil === true, galat: txt(r.galat, 160) };
    }
  }
  return {
    game: {
      sesiId: typeof d.sesiId === "string" && SESI_RE.test(d.sesiId) ? d.sesiId : null,
      hangus: Number.isFinite(hangusMs) ? hangusMs : null,
      pusakaAktif: d.pusakaAktif === true,
      tempat: d.tempat.slice(0, 32),
      serverNow: d.serverNow,
      dekat: d.dekat as string | null,
      jedaSampai: d.jedaSampai as number | null,
      sudah: new Set(d.sudah as string[]),
      hasil
    }
  };
}

/** Status pencarian persis seperti cabang render tombol Geledah game. */
export type TpuStatusKode = "selesai-kunjungan" | "nonaktif" | "bukan-jam" | "jeda" | "semua" | "siap";

export interface TpuStatus { kode: TpuStatusKode; teks: string; bisaCari: boolean }

/**
 * Status dari state game: X = B >= hangus (kunjungan selesai), U = pusaka aktif, H = jam angker,
 * Q = L != null && L > B (jeda), Z = 12 - sudah. Teks jeda memakai format `tv.z`.
 */
export function tpuStatus(game: TpuGame): TpuStatus {
  const B = game.serverNow;
  if (game.hangus !== null && B >= game.hangus) return { kode: "selesai-kunjungan", teks: "Kunjungan di pemakaman selesai", bisaCari: false };
  if (!game.pusakaAktif) return { kode: "nonaktif", teks: "Pencarian pusaka sedang tidak aktif", bisaCari: false };
  const jam = jamAngkerDari(B);
  if (!jam.isAngker) return { kode: "bukan-jam", teks: "Di luar jam angker (23.00 sampai 03.00 WIB)", bisaCari: false };
  const Q = game.jedaSampai !== null && game.jedaSampai > B ? game.jedaSampai : null;
  if (Q !== null) return { kode: "jeda", teks: `Bisa cari lagi dalam ${formatSisaWaktu(Q, B)}`, bisaCari: false };
  const sisa = BENDA_TPU.length - game.sudah.size;
  if (sisa === 0) return { kode: "semua", teks: `Semua sudah digeledah. Keluar dulu, ${TPU_JEDA_MENIT} menit lagi bisa cari lagi.`, bisaCari: false };
  return { kode: "siap", teks: `Siap cari · ${sisa} benda tersisa`, bisaCari: true };
}

const ORDER_PREFERENCE = [
  "sumur", "lesung", "kandang", "tong", "kayu",
  "bale", "meja", "peti", "dipan", "lemari", "tungku", "gentong"
];

// Rute optimal penggeledahan (urutkan dari luar pekarangan hingga dalam rumah). Mengurutkan di tempat.
export function getOptimalSearchRoute(unsearchedIds: string[] = []): string[] {
  return unsearchedIds.sort((a, b) => {
    const idxA = ORDER_PREFERENCE.indexOf(a);
    const idxB = ORDER_PREFERENCE.indexOf(b);
    return (idxA === -1 ? 99 : idxA) - (idxB === -1 ? 99 : idxB);
  });
}

// Hitung input virtual joystick (sx, sy) relative terhadap kamera (yaw) pemain
// Game 3D third-person: e.h = yaw - atan2(sx, sy) -> sx = sin(yaw - targetAngle), sy = cos(yaw - targetAngle)
export function calculateStick(targetX: number, targetY: number, px: number, py: number, playerYaw: number) {
  const dx = targetX - px;
  const dy = targetY - py;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.1) return { sx: 0, sy: 0, dist };
  const targetAngle = Math.atan2(dx, dy);
  const relAngle = playerYaw - targetAngle;
  return { sx: Math.sin(relAngle), sy: Math.cos(relAngle), dist, targetAngle };
}

/** Posisi live dari game-bridge (ks_tpu_data_update), atau null bila tidak valid. */
export function parseTpuPosition(detail: unknown): { x: number; y: number; yaw: number } | null {
  if (!detail || typeof detail !== "object") return null;
  const { x, y, yaw } = detail as Record<string, unknown>;
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y, yaw: typeof yaw === "number" && Number.isFinite(yaw) ? yaw : 0 };
}

// --- Deterministic TPU World & A* Pathfinder (exact port of game module 437156) ---
// Diverifikasi terhadap bundle live 2026-12-03 (chunk 2vgzsn_f0d-qc.js, modul 437156 + config 348361;
// gerak pemain di scene 3vnvj5vtantkf.js: step() memakai E(dunia, x, y) margin default 0.3, 1.85 m/s).

/** Config TPU resmi (modul 348361): rect & gerbang dalam petak, meter_per_petak. */
const TPU_CONFIG = { rect: { x: -8, y: -47, w: 9, h: 22 }, gerbangX: -4, meterPerPetak: 7 } as const;

interface Circle { x: number; y: number; r: number }
interface RoadSegment { pts: Point[]; lebar: number }

export interface TpuWorld {
  w: number;
  h: number;
  gerbang: { x: number; y: number; lebar: number };
  kisi: Map<string, Kotak[]>;
  bulat: Circle[];
  /** Tembok rumah, sekat dapur, dan tembok teras (kotak tipis 0,24 m). */
  tembok: Kotak[];
}

const TPU_NAV_CELL = 0.25;
const TPU_NAV_MARGIN = 0.32;
/** Sel yang lolos margin keras tapi tidak lolos margin ini dianggap "mepet" rintangan. */
const TPU_NAV_COMFORT_MARGIN = 0.65;
/** Pengali biaya langkah di sel mepet: A* lebih memilih jalan setapak & lorong lebar. */
const TPU_NAV_TIGHT_COST = 2.5;
/** Margin badan pemain resmi di step() scene: E(dunia, x, y) tanpa argumen margin = 0.3. */
const TPU_BODY_MARGIN = 0.3;
let cachedTpuWorld: TpuWorld | null = null;

function tpuRoadDist(jalan: readonly RoadSegment[], bundaran: Circle, x: number, y: number): number {
  let minD = Math.hypot(x - bundaran.x, y - bundaran.y) - bundaran.r;
  for (const seg of jalan) {
    for (let i = 1; i < seg.pts.length; i++) {
      const a = seg.pts[i - 1];
      const b = seg.pts[i];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      const d = Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t)) - seg.lebar / 2;
      if (d < minD) minD = d;
    }
  }
  return minD;
}

export function buildTpuWorld(): TpuWorld {
  if (cachedTpuWorld) return cachedTpuWorld;
  const { rect, gerbangX, meterPerPetak } = TPU_CONFIG;
  const w = rect.w * meterPerPetak; // 63
  const h = rect.h * meterPerPetak; // 154
  const gx = (gerbangX - rect.x + 0.5) * meterPerPetak; // 31.5

  let seed = 0x128cced;
  const rand = (): number => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t ^ (t + Math.imul(t ^ (t >>> 7), 61 | t))) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };

  const bundaran: Circle = { x: gx, y: 96, r: 5.2 };
  const jalan: RoadSegment[] = [
    { pts: [{ x: gx, y: h + 6 }, { x: gx, y: 36 }], lebar: 2.6 },
    { pts: [{ x: 5, y: 96 }, { x: w - 5, y: 96 }], lebar: 2 },
    { pts: [{ x: 5, y: 52 }, { x: w - 5, y: 52 }], lebar: 2 },
    { pts: [{ x: gx, y: 36 }, { x: 36.5, y: 31 }, { x: 42, y: 26.5 }, { x: 46.2, y: 22 }, { x: 47, y: 18.7 }], lebar: 1.3 },
    { pts: [{ x: gx, y: 36 }, { x: 24, y: 31 }, { x: 16.5, y: 28.5 }], lebar: 1.1 }
  ];

  const rumah = {
    x0: 43.5, y0: 8, x1: 50.5, y1: 16.5,
    teras: 18.7,
    pintu: { x0: 46.4, x1: 47.6 },
    sekat: { y: 11.4, x0: 48.1, x1: 49.3 }
  };
  const sumur: Circle = { x: 39.5, y: 21.5, r: 0.95 };
  const pos: Kotak = { x0: 38, y0: 146.2, x1: 42.6, y1: 150.2 };
  const cungkup: Kotak[] = [
    { x0: 10.2, y0: 115.9, x1: 13.8, y1: 120.1 },
    { x0: 49.2, y0: 71.9, x1: 52.8, y1: 76.1 }
  ];
  const pohon: Array<Circle & { jenis: string }> = [
    { x: gx, y: 96, jenis: "beringin", r: 1.7 },
    { x: 13, y: 24, jenis: "beringin", r: 1.5 },
    { x: 55.5, y: 28, jenis: "randu", r: 0.7 },
    { x: 57.5, y: 6, jenis: "bambu", r: 1.5 },
    { x: 59, y: 20.5, jenis: "bambu", r: 1.3 },
    { x: 38, y: 5.5, jenis: "bambu", r: 1.4 },
    { x: 5.5, y: 70, jenis: "randu", r: 0.6 }
  ];

  const blockedArea = (x: number, y: number, pad: number): boolean =>
    (x > 34.5 && y < 33) ||
    Math.hypot(x - sumur.x, y - sumur.y) < sumur.r + pad ||
    [pos, ...cungkup].some((b) => x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad) ||
    (Math.abs(x - gx) < 5.5 && y > h - 9);

  for (const ay of [43, 61, 74, 86, 106, 119, 132, 145]) {
    for (const ex of [7.5, 20.5, 42.5, 55.5]) {
      if (rand() < 0.3) continue;
      const tx = ex + (rand() - 0.5) * 4;
      const ty = ay + (rand() - 0.5) * 4;
      if (blockedArea(tx, ty, 2.5) || tpuRoadDist(jalan, bundaran, tx, ty) < 1.6) continue;
      if (!pohon.some((p) => Math.hypot(p.x - tx, p.y - ty) < 7)) {
        // Game: {s: .8 + .45 * p(), rot: 6.28 * p()} -> dua angka acak ikut terpakai. Tanpa ini
        // urutan RNG bergeser dan seluruh posisi makam sesudahnya meleset dari peta game.
        rand(); // s
        rand(); // rot
        pohon.push({ x: tx, y: ty, jenis: "kamboja", r: 0.35 });
      }
    }
  }

  const makam: Array<{ x: number; y: number; s: number }> = [];
  for (let ay = 5; ay < h - 4; ay += 3.9) {
    for (let ex = 3.6; ex < w - 3; ex += 2.4) {
      const isOld = ay < 48;
      const n = rand();
      rand(); // i
      const rx = (rand() - 0.5) * (isOld ? 0.7 : 0.35);
      const ry = (rand() - 0.5) * (isOld ? 0.8 : 0.4);
      rand(); // rot
      const o = rand();
      if (n < (isOld ? 0.26 : 0.13)) continue;
      const mx = ex + rx;
      const my = ay + ry;
      if (
        blockedArea(mx, my, 1.6) ||
        tpuRoadDist(jalan, bundaran, mx, my) < 1.45 ||
        pohon.some((p) => Math.hypot(p.x - mx, p.y - my) < p.r + (p.jenis === "beringin" ? 3.2 : 1.5))
      ) continue;
      // s = 0.92 + 0.16 * o
      makam.push({ x: mx, y: my, s: 0.92 + 0.16 * o });
    }
  }

  const kisi = new Map<string, Kotak[]>();
  const cellIdx = (v: number): number => Math.floor(v / 4);
  const addBox = (box: Kotak): void => {
    for (let cx = cellIdx(box.x0 - 0.5); cx <= cellIdx(box.x1 + 0.5); cx++) {
      for (let cy = cellIdx(box.y0 - 0.5); cy <= cellIdx(box.y1 + 0.5); cy++) {
        const key = `${cx},${cy}`;
        const arr = kisi.get(key) || [];
        arr.push(box);
        kisi.set(key, arr);
      }
    }
  };

  for (const m of makam) {
    addBox({ x0: m.x - 0.5 * m.s, x1: m.x + 0.5 * m.s, y0: m.y - 1.02 * m.s, y1: m.y + 1.02 * m.s });
  }
  // Game: `for (let a of (_(k), x))` -> pos jaga utuh, hanya cungkup yang menyusut 0.9 m.
  addBox(pos);
  for (const b of cungkup) {
    addBox({ x0: b.x0 + 0.9, x1: b.x1 - 0.9, y0: b.y0 + 0.9, y1: b.y1 - 0.9 });
  }
  // House walls & sekat partition
  const houseWalls: Kotak[] = [
    { x0: rumah.x0 - 0.12, x1: rumah.x0 + 0.12, y0: rumah.y0, y1: rumah.y1 },
    { x0: rumah.x1 - 0.12, x1: rumah.x1 + 0.12, y0: rumah.y0, y1: rumah.y1 },
    { x0: rumah.x0, x1: rumah.x1, y0: rumah.y0 - 0.12, y1: rumah.y0 + 0.12 },
    { x0: rumah.x0, x1: rumah.pintu.x0, y0: rumah.y1 - 0.12, y1: rumah.y1 + 0.12 },
    { x0: rumah.pintu.x1, x1: rumah.x1, y0: rumah.y1 - 0.12, y1: rumah.y1 + 0.12 },
    { x0: rumah.x0, x1: rumah.sekat.x0, y0: rumah.sekat.y - 0.12, y1: rumah.sekat.y + 0.12 },
    { x0: rumah.sekat.x1, x1: rumah.x1, y0: rumah.sekat.y - 0.12, y1: rumah.sekat.y + 0.12 },
    // Terrace walls
    { x0: rumah.x0 - 0.12, x1: rumah.x0 + 0.12, y0: rumah.y1, y1: rumah.teras },
    { x0: rumah.x1 - 0.12, x1: rumah.x1 + 0.12, y0: rumah.y1, y1: rumah.teras },
    { x0: rumah.x0, x1: rumah.pintu.x0 - 0.25, y0: rumah.teras - 0.12, y1: rumah.teras + 0.12 },
    { x0: rumah.pintu.x1 + 0.25, x1: rumah.x1, y0: rumah.teras - 0.12, y1: rumah.teras + 0.12 }
  ];
  for (const wall of houseWalls) addBox(wall);
  for (const b of BENDA_TPU) {
    if (b.id !== "sumur") addBox(b.kotak);
  }

  const bulat: Circle[] = [...pohon.map((p) => ({ x: p.x, y: p.y, r: p.r })), sumur];
  cachedTpuWorld = { w, h, gerbang: { x: gx, y: h, lebar: 3.4 }, kisi, bulat, tembok: houseWalls };
  return cachedTpuWorld;
}

export function isTpuPassable(world: TpuWorld | null, x: number, y: number, margin = 0.3): boolean {
  const w = world || buildTpuWorld();
  const g = w.gerbang;
  if (y > w.h - 0.7) {
    if (Math.abs(x - g.x) > g.lebar / 2 - margin || y > w.h + 5.5) return false;
  } else if (x < 0.7 || x > w.w - 0.7 || y < 0.7) {
    return false;
  }
  for (const c of w.bulat) {
    if (Math.hypot(x - c.x, y - c.y) < c.r + margin) return false;
  }
  const list = w.kisi.get(`${Math.floor(x / 4)},${Math.floor(y / 4)}`);
  if (list) {
    for (const a of list) {
      if (x > a.x0 - margin && x < a.x1 + margin && y > a.y0 - margin && y < a.y1 + margin) return false;
    }
  }
  return true;
}

/** grid: 0 = bebas, 1 = terhalang, 2 = bebas tapi mepet rintangan. */
interface NavGrid { cols: number; rows: number; cellSize: number; grid: Uint8Array }
const navGrids = new WeakMap<TpuWorld, NavGrid>();

function ensureTpuNavGrid(world: TpuWorld): NavGrid {
  const cached = navGrids.get(world);
  if (cached) return cached;
  const cols = Math.ceil(world.w / TPU_NAV_CELL);
  const rows = Math.ceil((world.h + 6) / TPU_NAV_CELL);
  const grid = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    const wy = (r + 0.5) * TPU_NAV_CELL;
    for (let c = 0; c < cols; c++) {
      const wx = (c + 0.5) * TPU_NAV_CELL;
      grid[r * cols + c] = !isTpuPassable(world, wx, wy, TPU_NAV_MARGIN)
        ? 1
        : isTpuPassable(world, wx, wy, TPU_NAV_COMFORT_MARGIN) ? 0 : 2;
    }
  }
  const nav = { cols, rows, cellSize: TPU_NAV_CELL, grid };
  navGrids.set(world, nav);
  return nav;
}

/** Garis lurus tengah (tanpa koridor samping) bebas rintangan: jalur badan pemain saat berjalan lurus. */
export function hasTpuClearLine(world: TpuWorld | null, ax: number, ay: number, bx: number, by: number, margin = TPU_BODY_MARGIN): boolean {
  const steps = Math.max(2, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.1));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (!isTpuPassable(world, ax + (bx - ax) * t, ay + (by - ay) * t, margin)) return false;
  }
  return true;
}

/** Jarak samping (m) koridor cek garis pandang, mengikuti smoothing click-to-walk game (±0.2). */
const TPU_LOS_HALF_WIDTH = 0.2;

/**
 * Garis pandang "gemuk": sampel tiap 0,2 m di garis tengah dan dua sisi (±0.2 m), seperti smoothing
 * jalur kaki di game. Mencegah potongan rute menyerempet sudut nisan/tembok sampai pemain tersangkut.
 */
export function hasTpuLineOfSight(world: TpuWorld | null, ax: number, ay: number, bx: number, by: number, margin = TPU_NAV_MARGIN): boolean {
  const dist = Math.hypot(bx - ax, by - ay);
  const steps = Math.max(2, Math.ceil(dist / 0.2));
  const ox = dist ? (-(by - ay) / dist) * TPU_LOS_HALF_WIDTH : 0;
  const oy = dist ? ((bx - ax) / dist) * TPU_LOS_HALF_WIDTH : 0;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t;
    const y = ay + (by - ay) * t;
    if (!isTpuPassable(world, x, y, margin)) return false;
    const side = Math.min(margin, TPU_BODY_MARGIN);
    if (!isTpuPassable(world, x + ox, y + oy, side) || !isTpuPassable(world, x - ox, y - oy, side)) return false;
  }
  return true;
}

/** Sel di luar grid dianggap terhalang. */
const isFree = (nav: NavGrid, idx: number): boolean => nav.grid[idx] === 0 || nav.grid[idx] === 2;

function findNearestPassableTpuCell(nav: NavGrid, cx: number, cz: number, maxRadius = 8): { c: number; r: number } | null {
  const { cols, rows } = nav;
  const clampC = Math.max(0, Math.min(cols - 1, cx));
  const clampR = Math.max(0, Math.min(rows - 1, cz));
  if (isFree(nav, clampR * cols + clampC)) return { c: clampC, r: clampR };
  for (let rad = 1; rad <= maxRadius; rad++) {
    for (let dr = -rad; dr <= rad; dr++) {
      for (let dc = -rad; dc <= rad; dc++) {
        if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
        const nc = clampC + dc;
        const nr = clampR + dr;
        if (nc >= 0 && nc < cols && nr >= 0 && nr < rows && isFree(nav, nr * cols + nc)) return { c: nc, r: nr };
      }
    }
  }
  return null;
}

/** Binary min-heap atas (f, idx). */
function createMinHeap() {
  const fs: number[] = [];
  const ids: number[] = [];
  const swap = (a: number, b: number): void => {
    const f = fs[a] ?? 0;
    const id = ids[a] ?? 0;
    fs[a] = fs[b] ?? 0;
    ids[a] = ids[b] ?? 0;
    fs[b] = f;
    ids[b] = id;
  };
  const fAt = (i: number): number => fs[i] ?? Infinity;
  return {
    get size(): number { return fs.length; },
    push(f: number, idx: number): void {
      fs.push(f);
      ids.push(idx);
      let i = fs.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (fAt(p) <= fAt(i)) break;
        swap(p, i);
        i = p;
      }
    },
    /** idx dengan f terkecil (heap tidak boleh kosong). */
    pop(): number {
      const top = ids[0] ?? -1;
      const lastF = fs.pop() ?? 0;
      const lastId = ids.pop() ?? -1;
      if (fs.length > 0) {
        fs[0] = lastF;
        ids[0] = lastId;
        let i = 0;
        const n = fs.length;
        while (true) {
          let best = i;
          const l = 2 * i + 1;
          const r = 2 * i + 2;
          if (l < n && fAt(l) < fAt(best)) best = l;
          if (r < n && fAt(r) < fAt(best)) best = r;
          if (best === i) break;
          swap(i, best);
          i = best;
        }
      }
      return top;
    }
  };
}

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]
];

export interface TpuPath { points: Point[]; reachable: boolean }

export function findTpuPath(startX: number, startY: number, goalX: number, goalY: number, world: TpuWorld = buildTpuWorld()): TpuPath {
  const direct: Point[] = [{ x: startX, y: startY }, { x: goalX, y: goalY }];
  if (hasTpuLineOfSight(world, startX, startY, goalX, goalY, TPU_NAV_MARGIN)) return { points: direct, reachable: true };

  const nav = ensureTpuNavGrid(world);
  const { cols, rows, cellSize } = nav;
  const sCell = findNearestPassableTpuCell(nav, Math.floor(startX / cellSize), Math.floor(startY / cellSize));
  const gCell = findNearestPassableTpuCell(nav, Math.floor(goalX / cellSize), Math.floor(goalY / cellSize));
  if (!sCell || !gCell) return { points: direct, reachable: false };

  const startIdx = sCell.r * cols + sCell.c;
  const goalIdx = gCell.r * cols + gCell.c;
  const total = cols * rows;
  const gScore = new Float32Array(total).fill(Infinity);
  const parent = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);
  gScore[startIdx] = 0;

  const heap = createMinHeap();
  // Heuristik octile (sama dengan A* click-to-walk game): tepat untuk grid 8 arah.
  const hEst = (c: number, r: number): number => {
    const dx = Math.abs(c - gCell.c);
    const dy = Math.abs(r - gCell.r);
    return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
  };
  heap.push(hEst(sCell.c, sCell.r), startIdx);

  let found = false;
  while (heap.size > 0) {
    const cur = heap.pop();
    if (cur === goalIdx) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;

    const cc = cur % cols;
    const cr = Math.floor(cur / cols);
    for (const [dc, dr, cost] of DIRS) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nIdx = nr * cols + nc;
      if (closed[nIdx] || !isFree(nav, nIdx)) continue;
      // Prevent diagonal corner cutting
      if (dc !== 0 && dr !== 0 && (!isFree(nav, cr * cols + nc) || !isFree(nav, nr * cols + cc))) continue;
      const tentG = (gScore[cur] ?? Infinity) + (nav.grid[nIdx] === 2 ? cost * TPU_NAV_TIGHT_COST : cost);
      if (tentG < (gScore[nIdx] ?? Infinity)) {
        gScore[nIdx] = tentG;
        parent[nIdx] = cur;
        heap.push(tentG + hEst(nc, nr), nIdx);
      }
    }
  }

  if (!found) return { points: direct, reachable: false };

  const raw: Point[] = [];
  let cur = goalIdx;
  while (cur !== -1) {
    const cc = cur % cols;
    const cr = Math.floor(cur / cols);
    raw.push({ x: (cc + 0.5) * cellSize, y: (cr + 0.5) * cellSize });
    cur = parent[cur] ?? -1;
  }
  raw.reverse();
  raw[0] = { x: startX, y: startY };
  raw[raw.length - 1] = { x: goalX, y: goalY };

  // Line-of-sight path smoothing (string pulling)
  const at = (i: number): Point => raw[i] ?? { x: goalX, y: goalY };
  const smooth: Point[] = [at(0)];
  let anchor = 0;
  while (anchor < raw.length - 1) {
    let far = raw.length - 1;
    while (far > anchor + 1) {
      if (hasTpuLineOfSight(world, at(anchor).x, at(anchor).y, at(far).x, at(far).y, TPU_NAV_MARGIN)) break;
      far--;
    }
    smooth.push(at(far));
    anchor = far;
  }

  return { points: smooth, reachable: true };
}

interface ActivePath { points: Point[]; idx: number; goalX: number; goalY: number; reachable: boolean }

/** Jarak titik ke ruas a-b. */
function distToSegment(px: number, py: number, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
}

/** Pemain dianggap keluar rute bila > 2,5 m dari ruas aktif (didorong benda, teleport, dsb.). */
const TPU_OFF_ROUTE_M = 2.5;

/** Ambang tiba: sedikit di bawah jarak_geledah 1.1 agar tombol Geledah pasti muncul. */
export const TPU_ARRIVE_M = 1.0;

/**
 * Sudah tiba di target? Game memilih benda TERDEKAT dalam jarak_geledah (modul 13w2ouetkqx1i), jadi
 * selain dekat, target harus juga benda terdekat; kalau tidak, teruskan ke titik berdirinya.
 */
export function arrivedAt(px: number, py: number, target: BendaTpu, world: TpuWorld = buildTpuWorld()): boolean {
  const own = distanceToBox(px, py, target.kotak);
  if (own > TPU_ARRIVE_M) return false;
  if (!BENDA_TPU.every((b) => b.id === target.id || distanceToBox(px, py, b.kotak) > own)) return false;
  return sameSideOfWalls(world, px, py, target);
}

/** Apakah ruas a-b memotong kotak (slab test). */
function segmentHitsBox(ax: number, ay: number, bx: number, by: number, k: Kotak): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  for (const [p, q] of [[-dx, ax - k.x0], [dx, k.x1 - ax], [-dy, ay - k.y0], [dy, k.y1 - ay]] as const) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
      else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
  }
  return true;
}

/**
 * Game memilih benda hanya dari jarak (modul 13w2ouetkqx1i, fungsi w: terdekat <= jarak_geledah), tanpa
 * peduli tembok, jadi lemari/meja/tong bisa "tergeledah" dari balik dinding. Extension mewajibkan pemain
 * berada di sisi yang sama: garis dari pemain ke titik terdekat kotak benda tidak memotong tembok rumah,
 * sekat dapur, atau tembok teras.
 */
export function sameSideOfWalls(world: TpuWorld, px: number, py: number, target: Pick<BendaTpu, "kotak">): boolean {
  const k = target.kotak;
  const cx = Math.max(k.x0, Math.min(px, k.x1));
  const cy = Math.max(k.y0, Math.min(py, k.y1));
  return !world.tembok.some((w) => segmentHitsBox(px, py, cx, cy, w));
}

/** Waypoint dianggap tercapai dalam radius ini. */
const TPU_WAYPOINT_REACHED_M = 0.4;
/** Jeda minimal (jumlah panggilan next(), ~100 ms) antar hitung ulang rute karena terhalang. */
const TPU_REPLAN_MIN_CALLS = 5;

/**
 * Waypoint navigator TPU berbasis A* (hindari nisan, pohon, tembok, & sekat rumah). Waypoint aktif selalu
 * terlihat lurus dari posisi pemain; rute dihitung ulang bila target berpindah, waypoint terhalang, atau
 * pemain > 2,5 m keluar dari ruas rute aktif.
 */
export function createWaypointNavigator(findPath: typeof findTpuPath = findTpuPath, world: () => TpuWorld = buildTpuWorld) {
  let active: ActivePath | null = null;
  let sinceReplan = TPU_REPLAN_MIN_CALLS;
  return {
    reset(): void {
      active = null;
      sinceReplan = TPU_REPLAN_MIN_CALLS;
    },
    get hasPath(): boolean {
      return active !== null;
    },
    next(px: number, py: number, target: Pick<BendaTpu, "standX" | "standY">): Point {
      const goalX = target.standX;
      const goalY = target.standY;
      sinceReplan++;
      const currentWp = active ? active.points[active.idx] : undefined;
      const goalMoved = !active || Math.hypot(goalX - active.goalX, goalY - active.goalY) > 0.5;
      // Waypoint aktif harus selalu terlihat dari posisi pemain (tanpa tembok/nisan di antaranya).
      // Kalau terhalang (terdorong, terpeleset di sudut, teleport), hitung ulang rute dari sini.
      const blocked = !currentWp || !hasTpuClearLine(world(), px, py, currentWp.x, currentWp.y);
      const offRoute = currentWp !== undefined && active !== null &&
        distToSegment(px, py, active.points[Math.max(0, active.idx - 1)] ?? currentWp, currentWp) > TPU_OFF_ROUTE_M;
      if (goalMoved || ((blocked || offRoute) && sinceReplan >= TPU_REPLAN_MIN_CALLS)) {
        const res = findPath(px, py, goalX, goalY);
        active = { points: res.points, idx: res.points.length > 1 ? 1 : 0, goalX, goalY, reachable: res.reachable };
        sinceReplan = 0;
      }
      const path = active;
      if (!path) return { x: goalX, y: goalY };
      // Maju ke waypoint berikutnya hanya bila sudah sampai, atau bila waypoint berikutnya sudah
      // terlihat lurus (koridor gemuk) dari posisi sekarang. Tidak pernah memotong sudut tembok.
      while (path.idx < path.points.length - 1) {
        const wp = path.points[path.idx];
        const nextWp = path.points[path.idx + 1];
        if (!wp || !nextWp) break;
        if (Math.hypot(wp.x - px, wp.y - py) < TPU_WAYPOINT_REACHED_M ||
          hasTpuLineOfSight(world(), px, py, nextWp.x, nextWp.y)) path.idx++;
        else break;
      }
      return path.points[Math.min(path.idx, path.points.length - 1)] ?? { x: goalX, y: goalY };
    }
  };
}

/** Target berikutnya menurut rute optimal, atau null bila semua sudah digeledah. */
export function nextTargetId(sudah: ReadonlySet<string>): string | null {
  return getOptimalSearchRoute(BENDA_TPU.filter((b) => !sudah.has(b.id)).map((b) => b.id))[0] ?? null;
}

/**
 * Proteksi anti-stuck mode jalan: diam (< 0.15 m) > 3,5 dtk -> nudge (mundur sebentar lalu rute
 * baru; mode jalan tidak pernah teleport menembus tembok), > 1,5 dtk dengan rute aktif -> hitung ulang
 * rute A*.
 */
export function evaluateStuck(movedDist: number, stuckMs: number, hasPath: boolean): "moved" | "nudge" | "replan" | "wait" {
  if (movedDist >= 0.15) return "moved";
  if (stuckMs > 3500) return "nudge";
  if (stuckMs > 1500 && hasPath) return "replan";
  return "wait";
}

// --- Checklist per sesi & penanda garis ---

/**
 * Tinggi tanah TPU (port fungsi `S`/`f` modul 437156): .075 * clamp(x, -78, 88) + sin(.11x + 1.3) * sin(.07y) * .16.
 * Lantai rumah sedikit lebih tinggi (+0.35); ujung garis dinaikkan 0,6 m sehingga tetap terlihat.
 */
export function tpuGroundHeight(x: number, y: number): number {
  return 0.075 * Math.max(-78, Math.min(88, x)) + Math.sin(0.11 * x + 1.3) * Math.sin(0.07 * y) * 0.16;
}

export interface GarisItem { id: string; x: number; y: number; h: number; color: number }

export const GARIS_WARNA = { belum: 0xffd24a, target: 0x4ade80 } as const;

/** Ujung garis penanda untuk setiap benda yang masih bisa digeledah (belum ada di checklist). */
export function garisItems(sudah: ReadonlySet<string>, targetId: string | null): GarisItem[] {
  return BENDA_TPU.filter((b) => !sudah.has(b.id)).map((b) => {
    const x = (b.kotak.x0 + b.kotak.x1) / 2;
    const y = (b.kotak.y0 + b.kotak.y1) / 2;
    return { id: b.id, x, y, h: tpuGroundHeight(x, y), color: b.id === targetId ? GARIS_WARNA.target : GARIS_WARNA.belum };
  });
}
