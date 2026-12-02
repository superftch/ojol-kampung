// KampungSebelah - Auto-Kebutuhan Engine (logika murni, tanpa DOM/chrome)
// Katalog fasilitas/toko, parser respons server, evaluator antrean kebutuhan, dan solver kegiatan
// untuk kebutuhan karakter (makan, kesehatan, ...) dan ojol (bensin, mesin, kuota).
// Semua input dari server/localStorage dianggap tidak tepercaya dan divalidasi di sini.

export type CharacterNeed = "makan" | "kesehatan" | "fisik" | "rekreasi" | "kebersihan" | "wc" | "penampilan" | "rumah";
export type OjolNeed = "bensin" | "kendaraan" | "kuota";
export type NeedKey = CharacterNeed | OjolNeed;
export type Village = "desa-utara" | "kampung-sebelah" | "pulau-seberang";

export const CHARACTER_NEEDS: readonly CharacterNeed[] = [
  "makan",
  "kesehatan",
  "fisik",
  "rekreasi",
  "kebersihan",
  "wc",
  "penampilan",
  "rumah"
];
export const OJOL_NEEDS: readonly OjolNeed[] = ["bensin", "kendaraan", "kuota"];
export const ALL_NEEDS: readonly NeedKey[] = [...CHARACTER_NEEDS, ...OJOL_NEEDS];

export interface NeedMeta {
  readonly label: string;
  readonly icon: string;
  readonly group: "karakter" | "ojol";
}

export const NEED_META: Readonly<Record<NeedKey, NeedMeta>> = {
  makan: { label: "Makan", icon: "🍚", group: "karakter" },
  kesehatan: { label: "Kesehatan", icon: "💊", group: "karakter" },
  fisik: { label: "Fisik", icon: "💪", group: "karakter" },
  rekreasi: { label: "Rekreasi", icon: "🎡", group: "karakter" },
  kebersihan: { label: "Kebersihan", icon: "🚿", group: "karakter" },
  wc: { label: "WC", icon: "🚽", group: "karakter" },
  penampilan: { label: "Penampilan", icon: "💇", group: "karakter" },
  rumah: { label: "Rumah", icon: "🏠", group: "karakter" },
  bensin: { label: "Bensin", icon: "⛽", group: "ojol" },
  kendaraan: { label: "Mesin", icon: "🔧", group: "ojol" },
  kuota: { label: "Kuota HP", icon: "📶", group: "ojol" }
};

export const DEFAULT_THRESHOLDS: Readonly<Record<NeedKey, number>> = {
  makan: 50,
  kesehatan: 50,
  fisik: 45,
  rekreasi: 50,
  kebersihan: 50,
  wc: 50,
  penampilan: 50,
  rumah: 50,
  bensin: 20,
  kendaraan: 25,
  kuota: 16
};

export interface FixedOjolShop {
  readonly id: string;
  readonly name: string;
  readonly item: string;
}

export const OJOL_SHOPS: Readonly<Partial<Record<OjolNeed, readonly FixedOjolShop[]>>> = {
  kendaraan: [{ id: "4f1f6929-8ea1-4209-ab30-523b314efe11", name: "Akademis.ai Motor", item: "servis-motor" }],
  kuota: [{ id: "a162273d-6832-4223-a2b9-409d6c291291", name: "Akademis.ai Konter", item: "pulsa" }]
};

type VillageIds = Readonly<Record<Village, readonly string[]>>;

export const SPPG_FACILITIES_BY_VILLAGE: VillageIds = {
  "desa-utara": ["04f36c8b-f2a6-4d24-945c-a0b62540cb56", "a8d496e4-9d2d-46b8-860a-a54ea73d253d"],
  "kampung-sebelah": [
    "c30281d2-de01-4fdc-a7a2-20aa039112a0",
    "e21259ea-3a4e-4d16-8287-dbb1d989e6bf",
    "f4b29614-e075-4af6-9962-f37853e71958"
  ],
  "pulau-seberang": ["a2c2d43b-d560-4a0d-a393-aa6ae71877b9"]
};

export const HEALTH_FACILITIES_BY_VILLAGE: VillageIds = {
  "desa-utara": [
    "2ff500f4-fe31-438b-be99-801eb4e6b363",
    "dbc8fb79-43d3-4b75-b3ab-dac2d0c17b10",
    "66c40451-aba1-4b58-92e3-e58a18e1e02a"
  ],
  "kampung-sebelah": [
    "c00b9433-b7a8-4ad9-874e-b4f50001723d",
    "c2b33dec-a385-4076-8733-5729a1ac3e5c",
    "0c04898c-20b1-434b-8c96-ebafef082aee"
  ],
  "pulau-seberang": ["48b978dd-c139-4ac6-a4d9-f178dd010882", "eaa4fb55-489c-4b81-9cbf-cd4b110d260f"]
};

export const BPJS_KANTOR_BY_VILLAGE: Readonly<Record<Village, string>> = {
  "desa-utara": "5149bd70-4b0b-4b4e-be2e-839b7099f8dc",
  "kampung-sebelah": "592934a3-27b0-44ab-bb00-5c2cf53bfcb6",
  "pulau-seberang": "c9d1635a-a08b-4c33-9e0f-27bd50b17fd6"
};

export const GYM_FACILITIES_BY_VILLAGE: VillageIds = {
  "desa-utara": ["296dc278-b765-4caf-9349-469385d6fc03", "d645f8b3-b82f-4172-ba39-7b5f116dd6ba"],
  "kampung-sebelah": [],
  "pulau-seberang": []
};

export const RECREATION_FACILITIES_BY_VILLAGE: VillageIds = {
  "desa-utara": [
    "763067a5-755d-4b76-8ce8-1049f895bbe7",
    "c7927aee-ef62-4552-8666-1f564c0300b4",
    "9ba191a6-5803-48b7-87a8-f0397b800ca7",
    "37e255ac-1c00-4755-9a27-1a9967a2534f",
    "2c7bcbc1-c55e-4e43-bbb5-ca1a5993f8b6"
  ],
  "kampung-sebelah": [
    "62106435-e70f-4ac2-9514-c3be0c0057e0",
    "a1fee99c-4812-49dd-b02a-8c4be0b3f855",
    "dc0d53d2-7b96-49cc-b174-6feadeee1cc7",
    "e16c7ea8-aabe-436e-b7cf-3c39fd3fd104",
    "975d3496-1e13-4413-b7e1-6033922f115c",
    "14d8dc53-f28a-466a-81ab-2e612f744917"
  ],
  "pulau-seberang": [
    "bd9cf9f9-2789-4e29-acc4-e7fb0e0e8ca3",
    "1919456a-3011-43df-8e5a-7242ef4bb2c3",
    "020e81d0-dcbb-46c3-ab5a-ef58c33c5942"
  ]
};

export interface NeedShop {
  readonly id: string;
  readonly name: string;
  readonly category: string;
}

export type ShopNeed = "makan" | "kesehatan" | "rekreasi" | "penampilan" | "rumah";

export const NEED_SHOPS_BY_VILLAGE: Readonly<Partial<Record<Village, Partial<Record<ShopNeed, readonly NeedShop[]>>>>> = {
  "desa-utara": {
    makan: [
      { id: "e42f8d13-2911-4d21-b499-e608f43dedaf", name: "Akademis.ai Warung Jajan", category: "kios" },
      { id: "88b0c25a-1297-4c41-88b1-4c7df5e887e0", name: "Akademis.ai Pecel Lele & Ayam", category: "lamongan" }
    ],
    kesehatan: [{ id: "cc73f5cd-2f05-4e9f-867e-19445c2065b3", name: "Akademis.ai Farma", category: "toko-obat" }],
    rekreasi: [
      { id: "e42f8d13-2911-4d21-b499-e608f43dedaf", name: "Akademis.ai Warung Jajan", category: "kios" },
      { id: "88b0c25a-1297-4c41-88b1-4c7df5e887e0", name: "Akademis.ai Pecel Lele & Ayam", category: "lamongan" }
    ],
    penampilan: [
      { id: "f55d08f3-b0dd-46b9-83bd-b8fb46be542f", name: "Akademis.ai Barbershop", category: "barbershop" },
      { id: "18fc7ea7-bf68-4eb5-a9e0-f3c434323e4d", name: "Akademis.ai - Barbershop", category: "barbershop" }
    ],
    rumah: [{ id: "7c4c0d5f-dab6-435b-a958-3a85354647c4", name: "Akademis.ai Bangunan", category: "toko-bangunan" }]
  },
  "kampung-sebelah": {
    penampilan: [{ id: "beca69c4-7bd2-4624-8a97-150654d28914", name: "Akademis.ai - Pangkas Rambut", category: "barbershop" }]
  }
};

const FOOD_SHOP_CATEGORIES: readonly string[] = [
  "coffee-shop",
  "kedai-kopi",
  "kios",
  "lamongan",
  "minimarket",
  "restoran",
  "rumah-makan",
  "warung",
  "warung-sembako",
  "warnet"
];

export const NEED_SHOP_CATEGORIES: Readonly<Record<ShopNeed, readonly string[]>> = {
  makan: FOOD_SHOP_CATEGORIES,
  kesehatan: [...FOOD_SHOP_CATEGORIES, "toko-obat"],
  rekreasi: FOOD_SHOP_CATEGORIES,
  penampilan: ["barbershop"],
  rumah: ["toko-bangunan"]
};

const FALLBACK_ITEM_EFFECTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "paku-semen": { rumah: 25 },
  "cat-tembok": { rumah: 40 },
  pasir: { rumah: 15 },
  bata: { rumah: 20 },
  pipa: { rumah: 20 },
  "pipa-paralon": { rumah: 20 }
};

const NAMPAN_TARGET_GROUPS: readonly string[] = ["pokok", "lauk", "sayur", "buah", "susu"];
const NAMPAN_ITEM_GROUPS: Readonly<Record<string, string | null>> = {
  nasi: "pokok", jagung: "pokok", kentang: "pokok", ubi: "pokok", singkong: "pokok",
  ikan: "lauk", telur: "lauk", tempe: "lauk", tahu: "lauk", ayam: "lauk", daging: "lauk",
  bayam: "sayur", brokoli: "sayur", wortel: "sayur", kangkung: "sayur", sawi: "sayur",
  pisang: "buah", jeruk: "buah", apel: "buah", pepaya: "buah", semangka: "buah",
  susu: "susu",
  gorengan: null, "es-sirup": null, permen: null, "mi-instan": null
};

// ==========================================
// Penjaga tipe kecil untuk data tak tepercaya
// ==========================================

export type UnknownRecord = Record<string, unknown>;

export const isRecord = (v: unknown): v is UnknownRecord => typeof v === "object" && v !== null && !Array.isArray(v);
export const asRecord = (v: unknown): UnknownRecord => (isRecord(v) ? v : {});
export const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const numOr = (v: unknown, fallback: number): number => (typeof v === "number" ? v : fallback);
export const optNum = (v: unknown): number | undefined => (typeof v === "number" ? v : undefined);
export const optStr = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);

export const isOjolNeed = (v: unknown): v is OjolNeed => typeof v === "string" && (OJOL_NEEDS as readonly string[]).includes(v);
export const isCharacterNeed = (v: unknown): v is CharacterNeed =>
  typeof v === "string" && (CHARACTER_NEEDS as readonly string[]).includes(v);
export const isShopNeed = (v: unknown): v is ShopNeed => typeof v === "string" && hasOwn(NEED_SHOP_CATEGORIES, v);
export const isVillage = (v: unknown): v is Village => typeof v === "string" && hasOwn(BPJS_KANTOR_BY_VILLAGE, v);

/** Pesan galat dari body respons server (`{ error: "..." }`), bila ada. */
export function errorMessage(data: unknown): string | undefined {
  return isRecord(data) && typeof data.error === "string" && data.error ? data.error : undefined;
}

// ==========================================
// Parser respons server
// ==========================================

export interface BersihInfo {
  mandi?: number;
  mandiMaks?: number;
  sikat?: number;
  sikatMaks?: number;
}

export interface KondisiInfo {
  bau?: boolean;
  kebelet?: boolean;
}

export type NeedValues = Partial<Record<NeedKey, number>>;

export interface CharacterSnapshot {
  asleep?: boolean;
  needs?: NeedValues;
  bersih?: BersihInfo;
  kondisi?: KondisiInfo;
}

export interface ParsedCharacter {
  asleep: boolean;
  needs: Partial<Record<CharacterNeed, number>>;
  bersih: BersihInfo;
  kondisi: KondisiInfo;
}

/** Respons `/api/kebutuhan` (karakter). Hanya kebutuhan karakter yang dikenal yang diambil. */
export function parseKebutuhanResponse(payload: unknown): ParsedCharacter {
  if (!isRecord(payload)) return { asleep: false, needs: {}, bersih: {}, kondisi: {} };
  const needs: Partial<Record<CharacterNeed, number>> = {};
  for (const row of asArray(payload.needs)) {
    if (isRecord(row) && isCharacterNeed(row.id) && typeof row.value === "number") needs[row.id] = row.value;
  }
  for (const key of CHARACTER_NEEDS) {
    const flat = payload[key];
    if (typeof needs[key] !== "number" && typeof flat === "number") needs[key] = flat;
  }
  const bersihRaw = asRecord(payload.bersih);
  const bersih: BersihInfo = {};
  for (const k of ["mandi", "mandiMaks", "sikat", "sikatMaks"] as const) {
    const v = bersihRaw[k];
    if (typeof v === "number") bersih[k] = v;
  }
  const kondisiRaw = asRecord(payload.kondisi);
  const kondisi: KondisiInfo = {};
  for (const k of ["bau", "kebelet"] as const) {
    const v = kondisiRaw[k];
    if (typeof v === "boolean") kondisi[k] = v;
  }
  return { asleep: Boolean(payload.asleep), needs, bersih, kondisi };
}

export interface OjolBars {
  bensin: number | null;
  kendaraan: number | null;
  kuota: number | null;
}

export interface OjolSnapshot {
  /** Hanya kebenarannya yang dipakai: trip aktif menunda kebutuhan ojol. */
  trip?: unknown;
  bars?: Partial<OjolBars>;
}

export interface ParsedOjol {
  enabled: boolean;
  mitra: boolean;
  vehicle: string;
  trip: unknown;
  bars: OjolBars;
}

/** Respons `/api/ojol` (bar bensin/mesin/kuota). */
export function parseOjolBarsResponse(payload: unknown): ParsedOjol {
  if (!isRecord(payload)) {
    return { enabled: false, mitra: false, vehicle: "motor", trip: null, bars: { bensin: null, kendaraan: null, kuota: null } };
  }
  const bars = asRecord(payload.bars);
  const bar = (v: unknown): number | null => (typeof v === "number" ? v : null);
  return {
    enabled: payload.enabled === true,
    mitra: payload.mitra === true,
    vehicle: typeof payload.vehicle === "string" && payload.vehicle ? payload.vehicle : "motor",
    trip: payload.trip || null,
    bars: { bensin: bar(bars.bensin), kendaraan: bar(bars.kendaraan), kuota: bar(bars.kuota) }
  };
}

// ==========================================
// Konfigurasi (localStorage `ks_kebutuhan_config`)
// ==========================================

export interface KebutuhanConfig {
  enabled: boolean;
  autoOjolNeeds: boolean;
  defaultCharThreshold: number;
  minBalanceKoin: number;
  enabledNeeds: Record<NeedKey, boolean>;
  /** Ambang per kebutuhan (opsional; tidak diubah HUD, dipertahankan bila tersimpan). */
  thresholds?: Partial<Record<NeedKey, number>>;
}

export function defaultKebutuhanConfig(): KebutuhanConfig {
  const enabledNeeds = {} as Record<NeedKey, boolean>;
  for (const k of ALL_NEEDS) enabledNeeds[k] = true;
  return { enabled: false, autoOjolNeeds: true, defaultCharThreshold: 50, minBalanceKoin: 5, enabledNeeds };
}

/** Konfigurasi tersimpan (sudah di-JSON.parse) digabung ke default; field rusak diabaikan. */
export function parseKebutuhanConfig(raw: unknown): KebutuhanConfig {
  const cfg = defaultKebutuhanConfig();
  if (!isRecord(raw)) return cfg;
  if (typeof raw.enabled === "boolean") cfg.enabled = raw.enabled;
  if (typeof raw.autoOjolNeeds === "boolean") cfg.autoOjolNeeds = raw.autoOjolNeeds;
  if (typeof raw.defaultCharThreshold === "number" && Number.isFinite(raw.defaultCharThreshold)) {
    cfg.defaultCharThreshold = raw.defaultCharThreshold;
  }
  if (typeof raw.minBalanceKoin === "number" && Number.isFinite(raw.minBalanceKoin)) cfg.minBalanceKoin = raw.minBalanceKoin;
  const enabledNeeds = asRecord(raw.enabledNeeds);
  for (const k of ALL_NEEDS) {
    const v = enabledNeeds[k];
    if (typeof v === "boolean") cfg.enabledNeeds[k] = v;
  }
  if (isRecord(raw.thresholds)) {
    const thresholds: Partial<Record<NeedKey, number>> = {};
    for (const k of ALL_NEEDS) {
      const v = raw.thresholds[k];
      if (typeof v === "number" && Number.isFinite(v)) thresholds[k] = v;
    }
    cfg.thresholds = thresholds;
  }
  return cfg;
}

/** Nilai input ambang HUD: angka dijepit ke [10, 95], selain itu 50. */
export function clampCharThreshold(raw: unknown): number {
  return Math.max(10, Math.min(95, Number(raw) || 50));
}

// ==========================================
// Evaluator kebutuhan
// ==========================================

export interface EvaluateConfig {
  thresholds?: Partial<Record<NeedKey, number>>;
  defaultCharThreshold?: number;
  enabledNeeds?: Partial<Record<NeedKey, boolean>>;
  autoOjolNeeds?: boolean;
}

export function getThresholdForNeed(needKey: NeedKey, config: EvaluateConfig = {}): number {
  const own = config.thresholds?.[needKey];
  if (typeof own === "number") return own;
  if (isOjolNeed(needKey)) return DEFAULT_THRESHOLDS[needKey];
  if (typeof config.defaultCharThreshold === "number") return config.defaultCharThreshold;
  return DEFAULT_THRESHOLDS[needKey];
}

export interface NeedCandidate {
  group: "ojol" | "karakter";
  resource: NeedKey;
  name: string;
  current: number;
  threshold: number;
  forcedByCondition?: boolean;
  priority: number;
}

const OJOL_WEIGHTS: Readonly<Record<OjolNeed, number>> = { kuota: 14, bensin: 12, kendaraan: 10 };
const CHAR_WEIGHTS: Readonly<Record<CharacterNeed, number>> = {
  wc: 9,
  kebersihan: 8,
  makan: 7,
  kesehatan: 7,
  fisik: 5,
  rekreasi: 4,
  penampilan: 3,
  rumah: 2
};

/** Antrean kebutuhan yang perlu dipenuhi, prioritas tertinggi dulu. Kosong saat karakter tidur. */
export function evaluateAllKebutuhan(
  charData: CharacterSnapshot | null,
  ojolData: OjolSnapshot | null,
  config: EvaluateConfig = {}
): NeedCandidate[] {
  if (charData?.asleep) return [];

  const candidates: NeedCandidate[] = [];
  const enabledNeeds = config.enabledNeeds ?? {};
  const autoOjolNeeds = config.autoOjolNeeds !== false;

  // 1. Kebutuhan Ojol (prioritas tinggi jika menjadi mitra & tidak sedang trip)
  if (autoOjolNeeds && ojolData && !ojolData.trip && ojolData.bars) {
    for (const key of OJOL_NEEDS) {
      if (enabledNeeds[key] === false) continue;
      const val = ojolData.bars[key];
      if (typeof val !== "number") continue;
      const threshold = getThresholdForNeed(key, config);
      if (val <= threshold) {
        candidates.push({
          group: "ojol",
          resource: key,
          name: NEED_META[key].label,
          current: val,
          threshold,
          priority: threshold - val + OJOL_WEIGHTS[key]
        });
      }
    }
  }

  // 2. Kebutuhan Karakter
  const charNeeds = charData?.needs ?? {};
  const kondisi = charData?.kondisi ?? {};
  for (const key of CHARACTER_NEEDS) {
    if (enabledNeeds[key] === false) continue;
    const val = charNeeds[key];
    const threshold = getThresholdForNeed(key, config);
    const forcedByCondition = (key === "wc" && kondisi.kebelet === true) || (key === "kebersihan" && kondisi.bau === true);
    if ((typeof val === "number" && val < threshold) || forcedByCondition) {
      const effectiveVal = typeof val === "number" ? val : 0;
      candidates.push({
        group: "karakter",
        resource: key,
        name: NEED_META[key].label,
        current: effectiveVal,
        threshold,
        forcedByCondition,
        priority: (forcedByCondition ? 20 : 0) + (threshold - effectiveVal) + CHAR_WEIGHTS[key]
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  return candidates;
}

/** Tingkat meter HUD untuk nilai (sudah dijepit 0..100) terhadap ambang. */
export function meterLevel(clamped: number, threshold: number): "crit" | "warn" | "ok" {
  return clamped <= threshold ? "crit" : clamped <= threshold + 15 ? "warn" : "ok";
}

// ==========================================
// Solver kegiatan fasilitas & minigame
// ==========================================

/** Pilih isi nampan: satu dari tiap golongan sehat, lalu sisa yang bergolongan, lalu apa saja. */
export function solveNampanPicks(items: unknown, pickCount = 5): string[] {
  const lookup = (id: string): string | null | undefined => (hasOwn(NAMPAN_ITEM_GROUPS, id) ? NAMPAN_ITEM_GROUPS[id] : undefined);
  const list = asArray(items).map((it) => {
    if (it && typeof it === "object") {
      const rec = it as UnknownRecord;
      const id = String(rec.id);
      const g = rec.group;
      const group = g === undefined ? lookup(id) : g === null ? null : String(g);
      return { id, group };
    }
    const id = String(it);
    return { id, group: lookup(id) };
  });

  const picks: string[] = [];
  for (const target of NAMPAN_TARGET_GROUPS) {
    if (picks.length >= pickCount) break;
    const found = list.find((x) => x.group === target && !picks.includes(x.id));
    if (found) picks.push(found.id);
  }
  for (const x of list) {
    if (picks.length >= pickCount) break;
    if (x.group !== null && x.group !== undefined && !picks.includes(x.id)) picks.push(x.id);
  }
  for (const x of list) {
    if (picks.length >= pickCount) break;
    if (!picks.includes(x.id)) picks.push(x.id);
  }
  return picks;
}

export function solveFotoShots(periods: unknown, leadMs = 600): number[] {
  return asArray(periods).map((p) => Math.round(leadMs + Number(p) * 0.25));
}

export function solveGymHolds(reps: unknown): number[] {
  return asArray(reps).map((r) => {
    const rec = asRecord(r);
    return Math.round(numOr(rec.fill, 1400) * numOr(rec.center, 0.7));
  });
}

/** Kegiatan tensi: berhenti di seperempat periode. */
export const solveTensiStops = (periods: unknown): number[] => asArray(periods).map((p) => Math.round(Number(p) * 0.25));
/** Kegiatan detak: ketuk tepat di tiap ketukan. */
export const solveDetakTaps = (beats: unknown): number[] => asArray(beats).map((b) => Math.round(Number(b)));

/** Lama menunggu sebelum mengirim hasil minigame gym (dibatasi 15 detik). */
export function gymWaitMs(holds: readonly number[]): number {
  const total = holds.reduce((a, b) => a + b, 0) + Math.max(0, holds.length - 1) * 1100;
  return Math.min(Math.max(0, total), 15000);
}

// ==========================================
// Pemilih barang toko
// ==========================================

function extractItemEffects(item: UnknownRecord, needKey: NeedKey): UnknownRecord {
  const rasa = asRecord(item.rasa);
  if (isRecord(rasa.isi)) return rasa.isi;
  if (isRecord(item.effects)) return item.effects;
  if (isRecord(item.kebutuhan)) return item.kebutuhan;
  const itemId = String(item.id || item.item || "").toLowerCase();
  const fallback = hasOwn(FALLBACK_ITEM_EFFECTS, itemId) ? FALLBACK_ITEM_EFFECTS[itemId] : undefined;
  if (fallback) return { ...fallback };
  if (typeof item.gain === "number") return { [needKey]: item.gain };
  return {};
}

export interface ShopPick {
  item: UnknownRecord;
  id: string;
  name: string;
  priceMilli: number;
  gain: number;
  costPerPoint: number;
}

/** Barang termurah per poin kebutuhan yang benar-benar terpakai (sisa ruang ke 100). */
export function pickBestShopItem(
  menu: unknown,
  needKey: NeedKey,
  currentValue = 0,
  options: { maxPriceMilli?: number } = {}
): ShopPick | null {
  if (!Array.isArray(menu) || menu.length === 0) return null;
  const maxPriceMilli = typeof options.maxPriceMilli === "number" ? options.maxPriceMilli : Infinity;
  const room = Math.max(1, 100 - currentValue);

  const valid: ShopPick[] = [];
  for (const raw of menu) {
    if (!isRecord(raw) || raw.enabled === false) continue;
    const item = raw;
    if (typeof item.stock === "number" && item.stock <= 0) continue;
    const priceMilli = typeof item.priceMilli === "number" ? item.priceMilli : null;
    if (priceMilli === null || priceMilli < 0 || priceMilli > maxPriceMilli) continue;

    // Untuk barang non-rumah, harus langsung dipakai (service / eaten / rasa)
    const isDirect = Boolean(item.service || item.eaten || asRecord(item.rasa).isi || needKey === "rumah");
    if (!isDirect) continue;

    const id = item.id || item.item;
    if (typeof id !== "string" || !id) continue;

    const effects = extractItemEffects(item, needKey);
    const gainRaw = effects[needKey];
    const gain = typeof gainRaw === "number" ? gainRaw : 0;
    if (gain <= 0) continue;

    const usableGain = Math.min(gain, room);
    valid.push({
      item,
      id,
      name: String(item.name || item.nama || item.id),
      priceMilli,
      gain,
      costPerPoint: priceMilli / usableGain
    });
  }

  valid.sort((a, b) => {
    if (Math.abs(a.costPerPoint - b.costPerPoint) > 0.001) return a.costPerPoint - b.costPerPoint;
    return a.priceMilli - b.priceMilli;
  });
  return valid[0] ?? null;
}

// ==========================================
// Direktori peta (`/api/tujuan`, `/api/game/me`)
// ==========================================

export interface Point2 {
  x?: number;
  y?: number;
}

export interface UsahaEntry extends Point2 {
  item: string;
  plotId?: string;
  businessId?: string;
  name?: string;
}

export interface HomeInfo extends Point2 {
  desa?: string;
}

export function parseUsahaList(raw: unknown): UsahaEntry[] {
  const out: UsahaEntry[] = [];
  for (const row of asArray(raw)) {
    if (!isRecord(row) || typeof row.item !== "string") continue;
    const entry: UsahaEntry = { item: row.item };
    const x = optNum(row.x);
    const y = optNum(row.y);
    const plotId = optStr(row.plotId);
    const businessId = optStr(row.businessId);
    const name = optStr(row.name);
    if (x !== undefined) entry.x = x;
    if (y !== undefined) entry.y = y;
    if (plotId) entry.plotId = plotId;
    if (businessId) entry.businessId = businessId;
    if (name) entry.name = name;
    out.push(entry);
  }
  return out;
}

export function parseHome(raw: unknown): HomeInfo {
  const rec = asRecord(raw);
  const home: HomeInfo = {};
  const x = optNum(rec.x);
  const y = optNum(rec.y);
  const desa = optStr(rec.desa);
  if (x !== undefined) home.x = x;
  if (y !== undefined) home.y = y;
  if (desa) home.desa = desa;
  return home;
}

export function sortByDistanceFromHome<T extends Point2>(list: readonly T[], home: Point2 | null | undefined): T[] {
  const refX = home?.x ?? 0;
  const refY = home?.y ?? 0;
  const dist = (p: Point2): number => ((p.x ?? 0) - refX) ** 2 + ((p.y ?? 0) - refY) ** 2;
  return [...list].sort((a, b) => dist(a) - dist(b));
}

// ==========================================
// Posisi HUD tersimpan (`ks_hud_pos_kebutuhan`)
// ==========================================

export interface HudViewport {
  width: number;
  height: number;
}

/** Posisi tersimpan dipulihkan: kiri ke [8, lebar-260], atas ke [8, tinggi-100]. */
export function clampRestoredHudPos(left: number, top: number, view: HudViewport): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(view.width - 260, left)),
    top: Math.max(8, Math.min(view.height - 100, top))
  };
}

/** Posisi saat digeser: kiri ke [8, lebar-lebarHUD-8], atas ke [8, tinggi-60] (header tetap terlihat). */
export function clampDraggedHudPos(left: number, top: number, hudWidth: number, view: HudViewport): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(view.width - hudWidth - 8, left)),
    top: Math.max(8, Math.min(view.height - 60, top))
  };
}
