// KampungSebelah - Berburu: logika murni (ekonomi, rencana buru, pemilihan target, keputusan auto-buru)
// dan validasi snapshot ks_berburu_state. Tanpa DOM, tanpa chrome, tanpa efek samping saat import.
//
// Field satwa/snapshot sengaja opsional: logika lama toleran terhadap field yang hilang (mis. tes dan
// snapshot parsial), dan perilakunya dipertahankan apa adanya.

export interface SatwaEconomy {
  readonly nama: string;
  readonly jualKoin: number;
  readonly porsi: number;
  readonly kategori: string;
  readonly prioritas: number;
}

export type JenisSatwa = "celeng" | "babi-hutan" | "ayam-hutan" | "tupai-kelapa" | "tikus-sawah";

export const SATWA_ECONOMY: Readonly<Record<JenisSatwa, SatwaEconomy>> = {
  "celeng": { nama: "Celeng", jualKoin: 13.0, porsi: 5, kategori: "besar", prioritas: 1 },
  "babi-hutan": { nama: "Babi hutan", jualKoin: 8.0, porsi: 3, kategori: "besar", prioritas: 2 },
  "ayam-hutan": { nama: "Ayam hutan", jualKoin: 2.5, porsi: 2, kategori: "sedang", prioritas: 3 },
  "tupai-kelapa": { nama: "Tupai kelapa", jualKoin: 0.8, porsi: 0, kategori: "hama", prioritas: 4 },
  "tikus-sawah": { nama: "Tikus sawah", jualKoin: 0.6, porsi: 0, kategori: "hama", prioritas: 5 }
};

export const BERBURU_ECONOMY = {
  senapanKoin: 50,
  izinKoin: 5,
  izinMenit: 60,
  peluruIsi: 10,
  peluruKoin: 1,
  kuotaHarianWarga: 5,
  kuotaBabiPerHutan: 5,
  kuotaCelengPerHutan: 2
} as const;

export type BerburuEconomy = { -readonly [K in keyof typeof BERBURU_ECONOMY]: number };

/**
 * Angka taktik auto-buru. Nilai bawaan di sini; config OTA (`ks_berburu_get_config`) boleh
 * menimpa sebagian lewat applyBerburuConfig tanpa rilis ulang extension.
 */
export const DEFAULT_BERBURU_TUNING = {
  /** Jarak tembak maksimum per jenis (m). */
  shootDistCeleng: 35,
  shootDistBabi: 32,
  shootDistDefault: 25,
  /** Jarak berhenti saat mendekat (m). */
  approachDangerous: 22,
  approachDefault: 18,
  /** Jarak satwa bisa mendengar langkah lari (m), biasa / di semak-air. */
  hearRange: 44,
  hearRangeCover: 58,
  /** Satwa kabur hanya ditembak bila lebih dekat dari ini (m). */
  fleeShootMaxDist: 14,
  /** Laju satwa (m/s) yang dianggap terlalu cepat untuk ditembak dari jauh. */
  fastMoverLaju: 3.2,
  /** Babi menyeruduk lebih dekat dari ini memicu reaksi (m). */
  chargeReactDist: 16,
  /** Babi menyeruduk ditembak (bukan dihindari) bila sejauh minimal ini (m). */
  chargeShootMinDist: 8,
  /** Satwa berbahaya yang waspada lebih dekat dari ini membuat kita mundur (m). */
  dangerRetreatDist: 14,
  /** Jarak titik mundur dari satwa berbahaya (m). */
  safeRetreatDist: 22,
  /** Target yang lebih jauh dari ini boleh didekati sambil lari (m). */
  runApproachMinDist: 36,
  /** Batas galat bidik (rad) dan kesiapan teropong untuk auto-tembak. */
  maxAimErr: 0.008,
  minBidik: 0.95
};

export type BerburuTuning = { -readonly [K in keyof typeof DEFAULT_BERBURU_TUNING]: number };

const TUNING_LIMITS: Readonly<Record<keyof BerburuTuning, readonly [number, number]>> = {
  shootDistCeleng: [5, 120],
  shootDistBabi: [5, 120],
  shootDistDefault: [5, 120],
  approachDangerous: [4, 80],
  approachDefault: [4, 80],
  hearRange: [5, 200],
  hearRangeCover: [5, 200],
  fleeShootMaxDist: [0, 80],
  fastMoverLaju: [0, 30],
  chargeReactDist: [2, 60],
  chargeShootMinDist: [0, 60],
  dangerRetreatDist: [2, 60],
  safeRetreatDist: [4, 80],
  runApproachMinDist: [0, 200],
  maxAimErr: [0.0005, 0.1],
  minBidik: [0.5, 1]
};

const ECONOMY_LIMITS: Readonly<Record<keyof BerburuEconomy, readonly [number, number]>> = {
  senapanKoin: [0, 100000],
  izinKoin: [0, 100000],
  izinMenit: [1, 1440],
  peluruIsi: [1, 1000],
  peluruKoin: [0, 100000],
  kuotaHarianWarga: [0, 1000],
  kuotaBabiPerHutan: [0, 1000],
  kuotaCelengPerHutan: [0, 1000]
};

let activeTuning: BerburuTuning = { ...DEFAULT_BERBURU_TUNING };
let activeEconomy: BerburuEconomy = { ...BERBURU_ECONOMY };
let activeJual: Partial<Record<JenisSatwa, number>> = {};

/** Tuning taktik yang sedang aktif (bawaan + override OTA). */
export function berburuTuning(): Readonly<BerburuTuning> {
  return activeTuning;
}

/** Angka ekonomi yang sedang aktif (bawaan + override OTA). */
export function berburuEconomy(): Readonly<BerburuEconomy> {
  return activeEconomy;
}

/** Override OTA (sudah lolos validasi bentuk di kontrak pesan; di sini dipilih kunci dikenal & di-clamp). */
export interface BerburuConfigOverrides {
  tuning?: Readonly<Record<string, number>>;
  economy?: Readonly<Record<string, number>>;
  jual?: Readonly<Record<string, number>>;
}

function pickClamped<T extends Record<string, number>>(
  base: T,
  limits: Readonly<Record<keyof T, readonly [number, number]>>,
  overrides: Readonly<Record<string, number>> | undefined
): T {
  const out = { ...base };
  if (!overrides) return out;
  for (const key of Object.keys(limits) as Array<keyof T & string>) {
    if (!Object.prototype.hasOwnProperty.call(overrides, key)) continue;
    const v = overrides[key];
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const [lo, hi] = limits[key];
    (out as Record<string, number>)[key] = Math.min(hi, Math.max(lo, v));
  }
  return out;
}

/** Terapkan config OTA di atas nilai bawaan. Kunci tak dikenal diabaikan, angka di-clamp ke batas wajar. */
export function applyBerburuConfig(config: BerburuConfigOverrides | null | undefined): void {
  activeTuning = pickClamped({ ...DEFAULT_BERBURU_TUNING }, TUNING_LIMITS, config?.tuning);
  activeEconomy = pickClamped({ ...BERBURU_ECONOMY }, ECONOMY_LIMITS, config?.economy);
  const jual: Partial<Record<JenisSatwa, number>> = {};
  if (config?.jual) {
    for (const jenis of Object.keys(SATWA_ECONOMY) as JenisSatwa[]) {
      const v = Object.prototype.hasOwnProperty.call(config.jual, jenis) ? config.jual[jenis] : undefined;
      if (typeof v === "number" && Number.isFinite(v)) jual[jenis] = Math.min(100000, Math.max(0, v));
    }
  }
  activeJual = jual;
}

/** Kembalikan tuning & ekonomi ke nilai bawaan. */
export function resetBerburuConfig(): void {
  applyBerburuConfig(null);
}

/** Data ekonomi satwa, atau undefined untuk jenis tak dikenal (termasuk kunci prototipe). */
export function satwaEconomy(jenis: unknown): SatwaEconomy | undefined {
  if (typeof jenis !== "string" || !Object.prototype.hasOwnProperty.call(SATWA_ECONOMY, jenis)) return undefined;
  const base = SATWA_ECONOMY[jenis as JenisSatwa];
  const jualKoin = activeJual[jenis as JenisSatwa];
  return jualKoin === undefined ? base : { ...base, jualKoin };
}

export interface PlanDraft {
  celeng: number;
  babi: number;
  ayam: number;
  tupai: number;
  tikus: number;
  pakaiIzin: boolean;
  peluruPerSatwa: number;
  beliSenapan: boolean;
}

export interface PlanPreset extends PlanDraft {
  readonly id: PresetId;
  readonly label: string;
}

export type PresetId = "max-cuan" | "babi-only" | "ayam-only" | "latihan";

export const HUNTING_PLAN_PRESETS: Readonly<Record<PresetId, PlanPreset>> = {
  "max-cuan": {
    id: "max-cuan",
    label: "Max profit",
    celeng: 2,
    babi: 3,
    ayam: 0,
    tupai: 0,
    tikus: 0,
    pakaiIzin: true,
    peluruPerSatwa: 1,
    beliSenapan: false
  },
  "babi-only": {
    id: "babi-only",
    label: "5 Babi",
    celeng: 0,
    babi: 5,
    ayam: 0,
    tupai: 0,
    tikus: 0,
    pakaiIzin: true,
    peluruPerSatwa: 1,
    beliSenapan: false
  },
  "ayam-only": {
    id: "ayam-only",
    label: "5 Ayam",
    celeng: 0,
    babi: 0,
    ayam: 5,
    tupai: 0,
    tikus: 0,
    pakaiIzin: true,
    peluruPerSatwa: 1,
    beliSenapan: false
  },
  "latihan": {
    id: "latihan",
    label: "Practice",
    celeng: 2,
    babi: 3,
    ayam: 0,
    tupai: 0,
    tikus: 0,
    pakaiIzin: false,
    peluruPerSatwa: 1,
    beliSenapan: false
  }
};

/** Preset rencana untuk id (dari atribut data HUD), atau null. */
export function planPreset(id: unknown): PlanPreset | null {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(HUNTING_PLAN_PRESETS, id)
    ? HUNTING_PLAN_PRESETS[id as PresetId]
    : null;
}

export const FILTER_MODES = ["celeng", "babi", "high-roi", "ayam", "all", "hama"] as const;
export type FilterMode = (typeof FILTER_MODES)[number];

export function isFilterMode(value: unknown): value is FilterMode {
  return typeof value === "string" && (FILTER_MODES as readonly string[]).includes(value);
}

export function toNonNegInt(val: unknown): number {
  const n = Math.floor(Number(val));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function roundKoin(val: number): number {
  return Math.round(val * 100) / 100;
}

export interface BagProfit {
  jumlah: number;
  omzetKoin: number;
  biayaIzin: number;
  biayaPeluru: number;
  netProfit: number;
  totalPorsi: number;
  counts: Record<JenisSatwa, number>;
}

export function evaluateBagProfit(
  buruanList: ReadonlyArray<string | { jenis?: unknown } | null | undefined> = [],
  peluruDipakai = 0,
  pakaiIzin = true
): BagProfit {
  let omzetKoin = 0;
  let totalPorsi = 0;
  const counts: Record<JenisSatwa, number> = { "celeng": 0, "babi-hutan": 0, "ayam-hutan": 0, "tupai-kelapa": 0, "tikus-sawah": 0 };

  for (const item of buruanList) {
    const jenis = typeof item === "string" ? item : item?.jenis;
    const eco = satwaEconomy(jenis);
    if (!eco) continue;
    omzetKoin += eco.jualKoin;
    totalPorsi += eco.porsi;
    const key = jenis as JenisSatwa;
    counts[key] = (counts[key] || 0) + 1;
  }

  const economy = activeEconomy;
  const biayaIzin = pakaiIzin ? economy.izinKoin : 0;
  const biayaPeluru = (peluruDipakai / economy.peluruIsi) * economy.peluruKoin;
  const netProfit = roundKoin(omzetKoin - biayaIzin - biayaPeluru);

  return {
    jumlah: buruanList.length,
    omzetKoin: roundKoin(omzetKoin),
    biayaIzin,
    biayaPeluru: roundKoin(biayaPeluru),
    netProfit,
    totalPorsi,
    counts
  };
}

export interface PlanInput {
  celeng?: unknown;
  babi?: unknown;
  ayam?: unknown;
  tupai?: unknown;
  tikus?: unknown;
  pakaiIzin?: unknown;
  beliSenapan?: unknown;
  peluruPerSatwa?: unknown;
  peluruDipakai?: unknown;
}

export interface HuntingPlan {
  targets: { celeng: number; babi: number; ayam: number; tupai: number; tikus: number };
  totalTarget: number;
  pakaiIzin: boolean;
  beliSenapan: boolean;
  peluruPerSatwa: number;
  estimasiPeluru: number;
  packPeluru: number;
  omzetKoin: number;
  biayaIzin: number;
  biayaPeluru: number;
  biayaSenapan: number;
  totalBiaya: number;
  netProfit: number;
  roiPersen: number;
  totalPorsi: number;
  recommendedFilter: FilterMode;
  melebihiKuotaCeleng: boolean;
  melebihiKuotaBabi: boolean;
  melebihiKuotaHarian: boolean;
  warnings: string[];
  statusLabel: "UNTUNG" | "RUGI" | "IMPAS";
}

export function planHunting(planInput: PlanInput = {}): HuntingPlan {
  const celeng = toNonNegInt(planInput.celeng);
  const babi = toNonNegInt(planInput.babi);
  const ayam = toNonNegInt(planInput.ayam);
  const tupai = toNonNegInt(planInput.tupai);
  const tikus = toNonNegInt(planInput.tikus);
  const pakaiIzin = planInput.pakaiIzin !== false;
  const beliSenapan = Boolean(planInput.beliSenapan);
  const rawPeluruPerSatwa = Number(planInput.peluruPerSatwa);
  const peluruPerSatwa = Number.isFinite(rawPeluruPerSatwa) && rawPeluruPerSatwa > 0 ? rawPeluruPerSatwa : 1;

  const buruanList: JenisSatwa[] = [
    ...Array<JenisSatwa>(celeng).fill("celeng"),
    ...Array<JenisSatwa>(babi).fill("babi-hutan"),
    ...Array<JenisSatwa>(ayam).fill("ayam-hutan"),
    ...Array<JenisSatwa>(tupai).fill("tupai-kelapa"),
    ...Array<JenisSatwa>(tikus).fill("tikus-sawah")
  ];

  const totalTarget = buruanList.length;
  const estimasiPeluru = planInput.peluruDipakai != null
    ? toNonNegInt(planInput.peluruDipakai)
    : Math.ceil(totalTarget * peluruPerSatwa);

  const bagEval = evaluateBagProfit(buruanList, estimasiPeluru, pakaiIzin);
  const economy = activeEconomy;
  const biayaSenapan = beliSenapan ? economy.senapanKoin : 0;
  const totalBiaya = roundKoin(bagEval.biayaIzin + bagEval.biayaPeluru + biayaSenapan);
  const netProfit = roundKoin(bagEval.omzetKoin - totalBiaya);
  const roiPersen = totalBiaya > 0
    ? Math.round((netProfit / totalBiaya) * 100)
    : (bagEval.omzetKoin > 0 ? 100 : 0);
  const packPeluru = estimasiPeluru > 0 ? Math.ceil(estimasiPeluru / economy.peluruIsi) : 0;

  let recommendedFilter: FilterMode = "high-roi";
  if (celeng > 0 && babi === 0 && ayam === 0 && tupai === 0 && tikus === 0) {
    recommendedFilter = "celeng";
  } else if (babi > 0 && celeng === 0 && ayam === 0 && tupai === 0 && tikus === 0) {
    recommendedFilter = "babi";
  } else if (ayam > 0 && celeng === 0 && babi === 0 && tupai === 0 && tikus === 0) {
    recommendedFilter = "ayam";
  } else if ((celeng > 0 || babi > 0 || ayam > 0) && tupai === 0 && tikus === 0) {
    recommendedFilter = "high-roi";
  } else if ((tupai > 0 || tikus > 0) && celeng === 0 && babi === 0 && ayam === 0) {
    recommendedFilter = "hama";
  } else if (totalTarget > 0) {
    recommendedFilter = "all";
  }

  const warnings: string[] = [];
  const melebihiKuotaCeleng = celeng > economy.kuotaCelengPerHutan;
  const melebihiKuotaBabi = babi > economy.kuotaBabiPerHutan;
  const melebihiKuotaHarian = totalTarget > economy.kuotaHarianWarga;
  if (totalTarget === 0) {
    warnings.push("Choose at least 1 target animal.");
  }
  if (melebihiKuotaCeleng) {
    warnings.push(`At most ${economy.kuotaCelengPerHutan} Celeng per forest.`);
  }
  if (melebihiKuotaBabi) {
    warnings.push(`At most ${economy.kuotaBabiPerHutan} Babi hutan per forest.`);
  }
  if (melebihiKuotaHarian) {
    warnings.push(`Total ${totalTarget} exceeds the daily quota (${economy.kuotaHarianWarga}).`);
  }
  if (totalTarget > 0 && netProfit < 0) {
    warnings.push("Estimated loss. Add Celeng, Babi hutan or Ayam hutan, or skip the permit for practice.");
  }

  const statusLabel = netProfit > 0 ? "UNTUNG" : netProfit < 0 ? "RUGI" : "IMPAS";

  return {
    targets: { celeng, babi, ayam, tupai, tikus },
    totalTarget,
    pakaiIzin,
    beliSenapan,
    peluruPerSatwa,
    estimasiPeluru,
    packPeluru,
    omzetKoin: bagEval.omzetKoin,
    biayaIzin: bagEval.biayaIzin,
    biayaPeluru: bagEval.biayaPeluru,
    biayaSenapan,
    totalBiaya,
    netProfit,
    roiPersen,
    totalPorsi: bagEval.totalPorsi,
    recommendedFilter,
    melebihiKuotaCeleng,
    melebihiKuotaBabi,
    melebihiKuotaHarian,
    warnings,
    statusLabel
  };
}

/** Rencana tersimpan (`ks_berburu_plan`, JSON tak tepercaya) dinormalisasi; default preset Max Cuan. */
export function parseSavedPlan(raw: string | null): PlanDraft {
  try {
    const parsed: unknown = JSON.parse(raw || "null");
    if (parsed && typeof parsed === "object") {
      const r = parsed as Record<string, unknown>;
      return {
        celeng: toNonNegInt(r.celeng ?? 2),
        babi: toNonNegInt(r.babi ?? 3),
        ayam: toNonNegInt(r.ayam ?? 0),
        tupai: toNonNegInt(r.tupai ?? 0),
        tikus: toNonNegInt(r.tikus ?? 0),
        pakaiIzin: r.pakaiIzin !== false,
        peluruPerSatwa: Number(r.peluruPerSatwa) > 0 ? Number(r.peluruPerSatwa) : 1,
        beliSenapan: Boolean(r.beliSenapan)
      };
    }
  } catch { /* JSON rusak: pakai default */ }
  const { id: _id, label: _label, ...draft } = HUNTING_PLAN_PRESETS["max-cuan"];
  return draft;
}

export function computeRelativeDirection(relAngleRad: number): string {
  const deg = Math.round((relAngleRad * 180) / Math.PI);
  const absDeg = Math.abs(deg);
  if (absDeg <= 12) return "Ahead";
  if (absDeg >= 165) return "Behind";
  if (deg > 0) return `Left ${absDeg}°`;
  return `Right ${absDeg}°`;
}

// --- Snapshot dunia halaman (ks_berburu_state) ---

/** Satwa dalam snapshot. Field yang tidak valid dihilangkan oleh parser. */
export interface BerburuAnimal {
  i?: number;
  jenis?: string;
  nama?: string;
  x?: number;
  z?: number;
  dist?: number;
  relAngle?: number;
  keadaan?: string;
  waspada?: number;
  laju?: number;
  hidup?: boolean;
  sekarat?: boolean;
  seruduk?: boolean;
  energiKepala?: number;
  energiSampai?: number;
  aimErr?: number;
  los?: boolean;
  /**
   * false = terpisah dari warga oleh rintangan yang tidak bisa dilewati (inti sungai, dalam ≥ 0,75 m).
   * Satwa pun tidak bisa menyeberang (bebasSatwa: dalam ≤ 0,3 m). undefined = tidak diketahui.
   */
  reachable?: boolean;
  /** Jarak (m) terdekat yang bisa dicapai warga ke satwa ini (0 bila terjangkau). */
  reachDist?: number;
}

/** Prompt "ambil buruan" dari state game. */
export interface AmbilPrompt {
  i?: number;
  nama?: string;
}

export interface BerburuPlayerState {
  jatuh?: boolean;
  ambil?: AmbilPrompt | null;
  peluru?: number;
  /** Non-null = sedang mengokang. */
  kokang?: number | null;
  teropong?: boolean;
  bidik?: number;
  suara?: number;
  sikap?: string;
  diSemak?: boolean;
  diAir?: boolean;
}

export interface BerburuMe {
  x?: number;
  z?: number;
  v?: number;
  /** null = tidak ada kunci bidik; undefined = tidak dilaporkan. */
  aimLockedId?: number | null;
}

export interface BerburuSnapshot {
  ready?: boolean;
  state?: BerburuPlayerState | null;
  me?: BerburuMe | null;
  hutan?: { luas_m?: number } | null;
  wind?: { laju?: number } | null;
  animals?: BerburuAnimal[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function pickNumber<K extends string>(out: Partial<Record<K, number>>, key: K, v: unknown): void {
  if (finite(v)) out[key] = v;
}

export function parseAnimal(raw: unknown): BerburuAnimal | null {
  if (!isRecord(raw)) return null;
  const a: BerburuAnimal = {};
  pickNumber(a, "i", raw.i);
  if (typeof raw.jenis === "string") a.jenis = raw.jenis;
  if (typeof raw.nama === "string") a.nama = raw.nama;
  pickNumber(a, "x", raw.x);
  pickNumber(a, "z", raw.z);
  pickNumber(a, "dist", raw.dist);
  pickNumber(a, "relAngle", raw.relAngle);
  if (typeof raw.keadaan === "string") a.keadaan = raw.keadaan;
  pickNumber(a, "waspada", raw.waspada);
  pickNumber(a, "laju", raw.laju);
  if (typeof raw.hidup === "boolean") a.hidup = raw.hidup;
  if (typeof raw.sekarat === "boolean") a.sekarat = raw.sekarat;
  if (typeof raw.seruduk === "boolean") a.seruduk = raw.seruduk;
  pickNumber(a, "energiKepala", raw.energiKepala);
  pickNumber(a, "energiSampai", raw.energiSampai);
  pickNumber(a, "aimErr", raw.aimErr);
  if (typeof raw.los === "boolean") a.los = raw.los;
  if (typeof raw.reachable === "boolean") a.reachable = raw.reachable;
  pickNumber(a, "reachDist", raw.reachDist);
  return a;
}

function parsePlayerState(raw: unknown): BerburuPlayerState | null {
  if (!isRecord(raw)) return null;
  const st: BerburuPlayerState = {
    jatuh: Boolean(raw.jatuh),
    teropong: Boolean(raw.teropong),
    diSemak: Boolean(raw.diSemak),
    diAir: Boolean(raw.diAir),
    kokang: raw.kokang == null ? null : finite(raw.kokang) ? raw.kokang : 1
  };
  if (isRecord(raw.ambil)) {
    const ambil: AmbilPrompt = {};
    if (finite(raw.ambil.i)) ambil.i = raw.ambil.i;
    if (typeof raw.ambil.nama === "string") ambil.nama = raw.ambil.nama;
    st.ambil = ambil;
  } else {
    st.ambil = raw.ambil ? {} : null;
  }
  pickNumber(st, "peluru", raw.peluru);
  pickNumber(st, "bidik", raw.bidik);
  pickNumber(st, "suara", raw.suara);
  if (typeof raw.sikap === "string") st.sikap = raw.sikap;
  return st;
}

function parseMe(raw: unknown): BerburuMe | null {
  if (!isRecord(raw)) return null;
  const me: BerburuMe = {};
  pickNumber(me, "x", raw.x);
  pickNumber(me, "z", raw.z);
  pickNumber(me, "v", raw.v);
  // Ada tetapi bukan angka = tidak terkunci pada target mana pun (tetap memblokir auto-tembak).
  if ("aimLockedId" in raw && raw.aimLockedId !== undefined) me.aimLockedId = finite(raw.aimLockedId) ? raw.aimLockedId : null;
  return me;
}

/**
 * Validasi detail ks_berburu_state (dikirim dunia halaman, bisa dipalsukan). Mengembalikan null untuk
 * detail yang bukan objek. Entri satwa yang bukan objek dibuang; field bertipe salah dihilangkan.
 */
export function parseBerburuSnapshot(raw: unknown): BerburuSnapshot | null {
  if (!isRecord(raw)) return null;
  const snap: BerburuSnapshot = {
    ready: Boolean(raw.ready),
    state: parsePlayerState(raw.state),
    me: parseMe(raw.me),
    animals: Array.isArray(raw.animals)
      ? raw.animals.map(parseAnimal).filter((a): a is BerburuAnimal => a !== null)
      : []
  };
  if (isRecord(raw.hutan)) snap.hutan = finite(raw.hutan.luas_m) ? { luas_m: raw.hutan.luas_m } : {};
  else snap.hutan = null;
  if (isRecord(raw.wind)) snap.wind = finite(raw.wind.laju) ? { laju: raw.wind.laju } : {};
  else snap.wind = null;
  return snap;
}

// --- Seleksi & keputusan ---

/** Jarak, atau NaN bila tidak ada (perbandingan dengan NaN selalu false, seperti undefined). */
const distOf = (a: BerburuAnimal): number => a.dist ?? NaN;

export function filterAnimals(animals: ReadonlyArray<BerburuAnimal | null | undefined> = [], filterMode: string = "high-roi"): BerburuAnimal[] {
  return animals.filter((a): a is BerburuAnimal => {
    if (!a) return false;
    if (filterMode === "all") return true;
    if (filterMode === "high-roi") return a.jenis === "celeng" || a.jenis === "babi-hutan" || a.jenis === "ayam-hutan";
    if (filterMode === "celeng") return a.jenis === "celeng";
    if (filterMode === "babi") return a.jenis === "babi-hutan";
    if (filterMode === "ayam") return a.jenis === "ayam-hutan";
    if (filterMode === "hama") return a.jenis === "tupai-kelapa" || a.jenis === "tikus-sawah";
    return true;
  });
}

export type SoundLevel = "Senyap" | "Pelan" | "Terdengar" | "Berisik";

/** Label tampilan untuk SoundLevel (nilai enum dipertahankan untuk logika/tone). */
export const SOUND_LEVEL_LABEL: Readonly<Record<SoundLevel, string>> = {
  Senyap: "Silent",
  Pelan: "Quiet",
  Terdengar: "Audible",
  Berisik: "Loud"
};

export function getSoundLevel(suara: unknown = 0): SoundLevel {
  const val = Number(suara) || 0;
  if (val < 1) return "Senyap";
  if (val <= 7.5) return "Pelan";
  if (val <= 24) return "Terdengar";
  return "Berisik";
}

export interface StatusSummary { tenang: number; waspada: number; kabur: number; seruduk: number; mati: number }

export function summarizeAnimalStatuses(animals: ReadonlyArray<BerburuAnimal | null | undefined> = []): StatusSummary {
  const counts: StatusSummary = { tenang: 0, waspada: 0, kabur: 0, seruduk: 0, mati: 0 };
  for (const a of animals) {
    if (!a) continue;
    if (!a.hidup || a.keadaan === "mati") counts.mati++;
    else if (a.keadaan === "seruduk") counts.seruduk++;
    else if (a.keadaan === "kabur") counts.kabur++;
    else if (a.keadaan === "waspada") counts.waspada++;
    else counts.tenang++;
  }
  return counts;
}

export function shouldCrouchForStealth(snap: BerburuSnapshot | null | undefined, _target: BerburuAnimal | null, filterMode: string = "high-roi"): boolean {
  const st = snap?.state || {};
  const inCoverNoise = !!(st.diSemak || st.diAir);
  const livingTargets = filterAnimals(snap?.animals || [], filterMode).filter((a) => a.hidup);

  // 1. Valid crouch if any nearby target is already alert (waspada) so it doesn't spook into kabur
  const waspadaNear = livingTargets.some(
    (a) => (a.dist ?? 999) <= 34 && (a.keadaan === "waspada" || (a.waspada || 0) > 0)
  );
  if (waspadaNear) return true;

  // 2. Valid crouch if moving in bush/water (1.45x noise multiplier) near living targets
  if (inCoverNoise && livingTargets.some((a) => (a.dist ?? 999) <= 42)) return true;

  // 3. Valid crouch if a living target is within 28m (standing walk emits 16m noise, crouch emits 5m)
  // Checked purely by distance (not current suara) so crouching doesn't oscillate stand/crouch every tick.
  if (livingTargets.some((a) => (a.dist ?? 999) <= 28)) return true;

  return false;
}

function getAnimalCalmnessRank(a: BerburuAnimal | null | undefined): number {
  if (!a) return 9;
  if (a.keadaan === "tenang") return 0;
  if (a.keadaan === "waspada") return 1;
  if (a.keadaan === "kabur") return 2;
  return 1;
}

function getSafeApproachRadius(animal: BerburuAnimal | null | undefined): number {
  const t = activeTuning;
  if (!animal) return (t.approachDangerous + t.approachDefault) / 2;
  if (animal.seruduk || animal.jenis === "celeng" || animal.jenis === "babi-hutan") return t.approachDangerous;
  return t.approachDefault;
}

function getMaxShootDist(animal: BerburuAnimal | null | undefined): number {
  const t = activeTuning;
  if (animal?.jenis === "celeng") return t.shootDistCeleng;
  if (animal?.jenis === "babi-hutan") return t.shootDistBabi;
  return t.shootDistDefault;
}

function isShootableNow(animal: BerburuAnimal | null | undefined): boolean {
  if (!animal || !animal.hidup || animal.sekarat || !animal.los) return false;
  if ((animal.energiSampai || 0) < (animal.energiKepala || 0.3)) return false;
  if ((animal.dist ?? 999) > getMaxShootDist(animal)) return false;
  if (animal.keadaan === "kabur" && (animal.dist ?? 999) > activeTuning.fleeShootMaxDist) return false;
  return true;
}

function clampMapCoord(val: number, mapSize: number | null): number {
  if (!mapSize || mapSize <= 12) return val;
  return Math.max(6, Math.min(mapSize - 6, val));
}

interface XZ { x?: number; z?: number }

function computeSafeRetreatPoint(me: XZ | null | undefined, threat: XZ | null | undefined, safeDist = 22, mapSize: number | null = null): { x: number; z: number } {
  const mx = me?.x ?? 0;
  const mz = me?.z ?? 0;
  const tx = threat?.x ?? 0;
  const tz = threat?.z ?? 0;
  let dx = mx - tx;
  let dz = mz - tz;
  let len = Math.hypot(dx, dz);
  if (len < 0.1) {
    dx = 0;
    dz = 1;
    len = 1;
  }
  const nx = tx + (dx / len) * safeDist;
  const nz = tz + (dz / len) * safeDist;
  return {
    x: Math.round(clampMapCoord(nx, mapSize) * 100) / 100,
    z: Math.round(clampMapCoord(nz, mapSize) * 100) / 100
  };
}

function computeFlankPoint(me: XZ | null | undefined, target: XZ | null | undefined, safeDist = 22, mapSize: number | null = null, side = 1): { x: number; z: number } {
  const mx = me?.x ?? 0;
  const mz = me?.z ?? 0;
  const tx = target?.x ?? 0;
  const tz = target?.z ?? 0;
  const angleToMe = Math.atan2(mx - tx, mz - tz);
  const flankAngle = angleToMe + (side >= 0 ? 0.55 : -0.55);
  const nx = tx + Math.sin(flankAngle) * safeDist;
  const nz = tz + Math.cos(flankAngle) * safeDist;
  return {
    x: Math.round(clampMapCoord(nx, mapSize) * 100) / 100,
    z: Math.round(clampMapCoord(nz, mapSize) * 100) / 100
  };
}

/** Terpisah sungai/rintangan dari warga (diketahui pasti). */
export function isUnreachable(a: BerburuAnimal | null | undefined): boolean {
  return a?.reachable === false;
}

/**
 * Satwa hidup yang layak dikejar: terjangkau, atau di seberang tetapi tepi terdekat masih dalam jarak
 * tembak (tembak dari tepi), atau sudah bisa ditembak sekarang.
 */
export function canEngage(a: BerburuAnimal): boolean {
  if (!isUnreachable(a)) return true;
  if (isShootableNow(a)) return true;
  return (a.reachDist ?? Infinity) <= getMaxShootDist(a);
}

export function selectBestTarget(
  animals: ReadonlyArray<BerburuAnimal | null | undefined> = [],
  filterMode: string = "high-roi",
  lockedId: number | null = null
): BerburuAnimal | null {
  const filtered = filterAnimals(animals, filterMode).filter((a) => a.hidup && canEngage(a));
  if (filtered.length === 0) return null;

  const sorted = [...filtered].sort((a, b) => {
    // 1. Prioritize charging boar immediately for safety
    if (a.keadaan === "seruduk" && b.keadaan !== "seruduk") return -1;
    if (b.keadaan === "seruduk" && a.keadaan !== "seruduk") return 1;

    // 2. Prioritize clear line-of-sight, lethal energy, and non-fleeing target
    const aReady = a.los && (a.energiSampai ?? NaN) >= (a.energiKepala || 0.3) && a.keadaan !== "kabur" ? 1 : 0;
    const bReady = b.los && (b.energiSampai ?? NaN) >= (b.energiKepala || 0.3) && b.keadaan !== "kabur" ? 1 : 0;
    if (aReady !== bReady) return bReady - aReady;

    // 3. Prefer calmer, slower animals (easier guaranteed hit)
    const aCalm = getAnimalCalmnessRank(a);
    const bCalm = getAnimalCalmnessRank(b);
    if (aCalm !== bCalm) return aCalm - bCalm;

    // 4. Prioritize higher value (celeng > babi > ayam > tupai > tikus), then closer distance
    const aEco = satwaEconomy(a.jenis)?.prioritas ?? 9;
    const bEco = satwaEconomy(b.jenis)?.prioritas ?? 9;
    if (aEco !== bEco) return aEco - bEco;

    return (a.dist ?? 999) - (b.dist ?? 999);
  });

  const best = sorted[0] ?? null;
  if (lockedId != null) {
    const locked = filtered.find((a) => a.i === lockedId);
    if (locked && best && best.i !== locked.i) {
      const bestCharging = best.keadaan === "seruduk" && locked.keadaan !== "seruduk";
      const bestShootableSwitch = isShootableNow(best) && !isShootableNow(locked);
      const bestEco = satwaEconomy(best.jenis)?.prioritas ?? 9;
      const lockedEco = satwaEconomy(locked.jenis)?.prioritas ?? 9;
      const bestDist = best.dist ?? 999;
      const lockedDist = locked.dist ?? 999;
      const lockedFleeing = locked.keadaan === "kabur" && best.keadaan !== "kabur" && best.los;
      const muchCloserAndEfficient =
        bestEco <= lockedEco &&
        bestDist <= lockedDist * 0.55 &&
        (lockedDist - bestDist) >= 12 &&
        (best.los || !locked.los);
      if (!bestCharging && !bestShootableSwitch && !muchCloserAndEfficient && !lockedFleeing) {
        return locked;
      }
    } else if (locked) {
      return locked;
    }
  }

  return best;
}

export function canAutoShoot(snapshot: BerburuSnapshot | null | undefined, target: BerburuAnimal | null | undefined): boolean {
  if (!snapshot?.ready || !snapshot.state || !target || !target.hidup) return false;
  const st = snapshot.state;
  if (st.jatuh || st.kokang != null || (st.peluru || 0) <= 0) return false;
  const t = activeTuning;
  if (!st.teropong || (st.bidik || 0) < t.minBidik || (snapshot.me?.v || 0) > 0.05) return false;
  if (!target.los) return false;
  if (target.keadaan === "kabur" && (target.dist || 999) > t.fleeShootMaxDist) return false;
  if (typeof target.laju === "number" && target.laju > t.fastMoverLaju && (target.dist || 999) > t.fleeShootMaxDist) return false;
  if ((target.energiSampai || 0) < (target.energiKepala || 0.3)) return false;
  if (snapshot.me && snapshot.me.aimLockedId !== undefined && snapshot.me.aimLockedId !== target.i) return false;
  if (typeof target.aimErr === "number" && target.aimErr > t.maxAimErr) return false;
  return true;
}

export interface WalkOpts {
  x?: number;
  z?: number;
  stopRadius: number;
  crouch: boolean;
  run: boolean;
}

/**
 * Tujuan langkah jalan. "approach"/"flank"/"retreat" masih mengejar target yang sama sehingga kunci
 * target dipertahankan; "danger" (menjauhi satwa berbahaya) dan "corpse" (menuju bangkai) tidak
 * boleh mengganti kunci target.
 */
export type WalkIntent = "approach" | "flank" | "retreat" | "danger" | "corpse";

/** Tone status keputusan (subset Tone shared/hud-shell); dipilih di sini, bukan dari isi teks. */
export type DecisionTone = "ok" | "warn" | "wait";

export type HuntDecision =
  | { type: "idle"; reason: string; target?: undefined; tone?: DecisionTone }
  | { type: "stop"; reason: string; target?: undefined; tone?: DecisionTone }
  | { type: "dodge"; target: BerburuAnimal; reason: string; tone?: DecisionTone }
  | { type: "ambil"; target: AmbilPrompt; reason: string; tone?: DecisionTone }
  | { type: "aim_shoot"; target: BerburuAnimal; reason: string; tone?: DecisionTone }
  | { type: "walk"; target: BerburuAnimal; walkOpts: WalkOpts; intent: WalkIntent; reason: string; tone?: DecisionTone };

/** Keputusan yang mengunci target (lockedId) di content script. */
export function decisionLocksTarget(decision: HuntDecision): boolean {
  if (decision.type === "aim_shoot") return true;
  return decision.type === "walk" && (decision.intent === "approach" || decision.intent === "flank" || decision.intent === "retreat");
}

/** Jatah buruan harian yang terbaca dari HUD game (`hariIni` dari `perHari`). */
export interface DailyQuota {
  hariIni: number;
  perHari: number;
}

/**
 * Teks chip `berburu-buku` di HUD game saat mode buru: `${hariIni}/${perHari}`. Mode latihan
 * menampilkan satu angka saja, sehingga null (tidak ada kuota).
 */
export function parseDailyQuota(text: unknown): DailyQuota | null {
  if (typeof text !== "string") return null;
  const m = /(\d{1,4})\s*\/\s*(\d{1,4})/.exec(text);
  if (!m) return null;
  const hariIni = Number(m[1]);
  const perHari = Number(m[2]);
  return perHari > 0 ? { hariIni, perHari } : null;
}

export interface HuntContext {
  /** Jatah harian dari HUD game; null/undefined = tidak diketahui (tidak membatasi). */
  quota?: DailyQuota | null;
}

export function decideAutoHuntAction(
  snap: BerburuSnapshot | null | undefined,
  filterMode: string = "high-roi",
  lockedId: number | null = null,
  ctx: HuntContext = {}
): HuntDecision {
  if (!snap?.ready || !snap.state) {
    return { type: "idle", reason: "Waiting for the 3D forest…", tone: "wait" };
  }
  const st = snap.state;
  if (st.jatuh) {
    return { type: "idle", reason: "Fell down. Waiting to recover…", tone: "wait" };
  }

  // 0. Jatah harian penuh: buruan berikutnya tidak bisa diambil, jadi berhenti (hemat peluru).
  const quota = ctx.quota;
  if (quota && quota.hariIni >= quota.perHari) {
    return { type: "stop", reason: `Daily quota reached (${quota.hariIni}/${quota.perHari}). Auto-hunt stopped.`, tone: "ok" };
  }

  const t = activeTuning;
  const mapSize = snap.hutan?.luas_m || null;
  const animals = snap.animals || [];
  const peluru = st.peluru;
  const hasAmmo = (peluru || 0) > 0;
  const living = filterAnimals(animals, filterMode).filter((a) => a.hidup);
  const hearRange = (st.diSemak || st.diAir) ? t.hearRangeCover : t.hearRange;
  const anyTargetCanHearSprint = living.some((a) => (a.dist ?? 999) <= hearRange);

  // 1. Babi menyeruduk dekat: tembak kepalanya bila masih sempat dibidik, kalau tidak menghindar.
  // Satwa di seberang sungai tidak bisa menyeruduk sampai ke warga (tidak bisa menyeberang).
  const charging = animals.find((a) => a.hidup && !isUnreachable(a) && a.keadaan === "seruduk" && distOf(a) < t.chargeReactDist);
  if (charging) {
    if (hasAmmo && isShootableNow(charging) && distOf(charging) >= t.chargeShootMinDist) {
      return { type: "aim_shoot", target: charging, reason: `Headshot on charging ${charging.nama} (${charging.dist}m)` };
    }
    return { type: "dodge", target: charging, reason: `Dodging a charge (${charging.dist}m)`, tone: "warn" };
  }

  // 2. Loot immediately if prompt is active
  if (st.ambil) {
    return { type: "ambil", target: st.ambil, reason: `Taking ${st.ambil.nama || "the catch"}…` };
  }

  // 3. Select best living target; shoot immediately if within lethal range & clear LOS (flick across multiple targets)
  const shootableCount = living.filter(isShootableNow).length;
  const target = selectBestTarget(animals, filterMode, lockedId);
  if (target && hasAmmo && isShootableNow(target)) {
    const aligning = typeof target.aimErr === "number" && target.aimErr > t.maxAimErr;
    const flickPrefix = shootableCount > 1 ? `Flick (${shootableCount} targets) · ` : "";
    return {
      type: "aim_shoot",
      target,
      reason: aligning
        ? `${flickPrefix}Locking onto ${target.nama}'s head (${target.dist}m)`
        : `${flickPrefix}Shooting ${target.nama} (${target.dist}m)`
    };
  }

  // 4. Jaga jarak dari satwa berbahaya yang waspada. Lari hanya saat benar-benar menyeruduk;
  // mundur sambil lari dari satwa yang baru waspada malah membuatnya (dan satwa lain) kabur.
  const dangerNear = animals.find(
    (a) =>
      a.hidup &&
      !isUnreachable(a) &&
      (a.seruduk || a.jenis === "celeng" || a.jenis === "babi-hutan") &&
      distOf(a) < t.dangerRetreatDist &&
      (a.keadaan === "waspada" || a.keadaan === "seruduk")
  );
  if (dangerNear && snap.me) {
    const safePt = computeSafeRetreatPoint(snap.me, dangerNear, t.safeRetreatDist, mapSize);
    const run = dangerNear.keadaan === "seruduk";
    return {
      type: "walk",
      target: dangerNear,
      intent: "danger",
      walkOpts: { x: safePt.x, z: safePt.z, stopRadius: 2.0, crouch: false, run },
      reason: `Keeping a safe distance from ${dangerNear.nama} (${dangerNear.dist}m)`
    };
  }

  // 5. Menuju bangkai terdekat. Lari hanya bila tidak ada target hidup yang bisa mendengar.
  // Bangkai di seberang sungai tidak bisa didatangi (ambil butuh berdiri di dekatnya).
  const corpses = animals.filter((a) => !a.hidup && !isUnreachable(a)).sort((a, b) => distOf(a) - distOf(b));
  const c = corpses[0];
  if (c) {
    const run = !anyTargetCanHearSprint;
    return {
      type: "walk",
      target: c,
      intent: "corpse",
      walkOpts: { x: c.x, z: c.z, stopRadius: 1.6, crouch: false, run },
      reason: `${run ? "Running" : "Walking"} to ${c.nama} carcass (${c.dist}m)`
    };
  }

  // 5b. Peluru habis (dan tidak ada bangkai tersisa): berhenti, jangan mengejar tanpa akhir.
  if (typeof peluru === "number" && peluru <= 0) {
    return { type: "stop", reason: "Out of ammo. Restock at the lodge, then turn Auto-hunt back on.", tone: "warn" };
  }

  if (!target) {
    return { type: "idle", reason: "No animals match this filter" };
  }

  // 6. Position at safe shooting distance with clear LOS (crouch only when validly needed for noise/waspada)
  const safeRadius = getSafeApproachRadius(target);
  const maxShootDist = getMaxShootDist(target);
  const needCrouch = shouldCrouchForStealth(snap, target, filterMode);
  const soundLevel = SOUND_LEVEL_LABEL[getSoundLevel(st.suara)];

  if (distOf(target) <= maxShootDist && !target.los && snap.me) {
    const side = ((target.i ?? NaN) % 2 === 0) ? 1 : -1;
    const flankPt = computeFlankPoint(snap.me, target, safeRadius, mapSize, side);
    return {
      type: "walk",
      target,
      intent: "flank",
      walkOpts: { x: flankPt.x, z: flankPt.z, stopRadius: 2.0, crouch: needCrouch, run: false },
      reason: `${needCrouch ? "Sneaking" : "Finding a safe angle"} toward ${target.nama} (${target.dist}m · ${soundLevel})`
    };
  }

  if (distOf(target) < safeRadius - 3 && snap.me) {
    // Mundur pelan sambil jongkok: target masih dalam jangkauan dengar langkah berdiri.
    const safePt = computeSafeRetreatPoint(snap.me, target, safeRadius, mapSize);
    return {
      type: "walk",
      target,
      intent: "retreat",
      walkOpts: { x: safePt.x, z: safePt.z, stopRadius: 2.0, crouch: true, run: false },
      reason: `Backing off slowly to a safe ${safeRadius}m from ${target.nama}`
    };
  }

  const canRun = !needCrouch && !anyTargetCanHearSprint && distOf(target) > t.runApproachMinDist;
  return {
    type: "walk",
    target,
    intent: "approach",
    walkOpts: {
      x: target.x,
      z: target.z,
      stopRadius: safeRadius,
      crouch: needCrouch,
      run: canRun
    },
    reason: `${canRun ? "Running to" : needCrouch ? "Sneaking toward" : "Approaching"} ${target.nama} (${target.dist}m · ${soundLevel})`
  };
}

// --- Gerbang perintah otomatis ---

/** Saluran perintah dunia halaman: perintah sejenis saling menggantikan. */
export type CommandChannel = "move" | "aim";

/**
 * Menyaring perintah otomatis yang identik dengan perintah terakhir di salurannya. Loop auto-buru
 * berjalan 10Hz; tanpa ini perintah yang sama (setJongkok/setLari/stopAim) dikirim terus.
 * Perintah identik tetap dikirim ulang setelah `refreshMs` agar dunia halaman yang menghentikan
 * jalan sendiri (sampai tujuan, terjatuh) mendapat perintah lagi.
 */
export function createCommandGate(refreshMs = 1000): {
  allow(channel: CommandChannel, key: string, now: number): boolean;
  reset(channel?: CommandChannel): void;
} {
  const last = new Map<CommandChannel, { key: string; at: number }>();
  return {
    allow(channel, key, now) {
      const prev = last.get(channel);
      if (prev && prev.key === key && now - prev.at < refreshMs) return false;
      last.set(channel, { key, at: now });
      return true;
    },
    reset(channel) {
      if (channel) last.delete(channel);
      else last.clear();
    }
  };
}

// --- Kendali manual (WASD) ---

export const MANUAL_MOVE_KEYS: ReadonlySet<string> = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"]);

/**
 * Jeda Auto-Buru selama tombol gerak ditahan, lalu lanjut `resumeMs` setelah semua dilepas.
 * `press` mengembalikan true pada tekanan pertama (saat jalan/bidik otomatis harus dilepas).
 */
export function createManualOverride(resumeMs = 1500): {
  press(key: string): boolean;
  release(key: string, now: number): void;
  releaseAll(now: number): void;
  isHeld(): boolean;
  isPaused(now: number): boolean;
} {
  const held = new Set<string>();
  let resumeAt = 0;
  return {
    press(key) {
      const k = key.toLowerCase();
      if (!MANUAL_MOVE_KEYS.has(k)) return false;
      const first = held.size === 0;
      held.add(k);
      return first;
    },
    release(key, now) {
      if (held.delete(key.toLowerCase()) && held.size === 0) resumeAt = now + resumeMs;
    },
    releaseAll(now) {
      if (held.size === 0) return;
      held.clear();
      resumeAt = now + resumeMs;
    },
    isHeld: () => held.size > 0,
    isPaused: (now) => held.size > 0 || now < resumeAt
  };
}
