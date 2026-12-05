// Katalog statis usaha, tier upgrade, dan label bahan baku (sumber: bundle 41v1a--ekilbh.js & 3hk6r8c0vunqp.js).
// Modul murni tanpa DOM/chrome.*: harga & ketersediaan live dari /api/game/me selalu diutamakan bila tersedia.
import { formatMilliKoin } from "../../shared/format.ts";

export type BusinessGroup = "jasa" | "bahan";
export type SpecialPlotZone = "dermaga" | "tepi-air";

export interface BusinessCatalogMeta {
  id: string;
  name: string;
  group: BusinessGroup;
  footprint: { w: number; h: number };
  upgradeable: boolean;
  basePriceMilli: number;
  buildHours: number;
  employeeSlots: number;
  zone?: SpecialPlotZone;
  skillReq?: { bidang: string; level: number };
  produces?: Readonly<Record<string, number>>;
}

export interface CatalogItemLike {
  id: string;
  price_milli?: number;
  available?: boolean;
  reason?: string | null;
}

export interface NextUpgradeInfo {
  currentLevel: number;
  maxLevel: number;
  nextLevel: number;
  nextCatalogId: string;
  nextName: string;
  priceMilli: number;
  buildHours: number;
  revenuePct: number;
  upgrading: { id: string; catalogId: string; finishAt: string } | null;
  blockedReason: string | null;
}

export const DEFAULT_LAND_PRICE_MILLI = 10_000;
export const DERMAGA_LAND_PRICE_MILLI = 20_000;
export const MAX_BUSINESS_TAHAP = 4;

const TIER_SPEC: readonly { level: number; label: string; factor: number; buildHours: number; revenuePct: number }[] = [
  { level: 1, label: "Rapi", factor: 0.25, buildHours: 12, revenuePct: 10 },
  { level: 2, label: "Bata", factor: 0.5, buildHours: 24, revenuePct: 20 },
  { level: 3, label: "Semi-modern", factor: 0.75, buildHours: 36, revenuePct: 35 },
  { level: 4, label: "Modern", factor: 1.0, buildHours: 48, revenuePct: 50 }
];

export const INGREDIENT_LABEL: Readonly<Record<string, string>> = {
  beras: "Beras",
  ayam: "Ayam",
  bebek: "Bebek",
  telur: "Telur",
  ikan: "Ikan",
  lele: "Lele",
  sayur: "Sayur",
  bumbu: "Bumbu",
  kopi: "Biji kopi",
  susu: "Susu",
  gula: "Gula",
  minyak: "Minyak goreng",
  mi: "Mi",
  tepung: "Tepung",
  "tahu-tempe": "Tahu tempe",
  pakan: "Pakan ternak",
  es: "Es balok",
  pasir: "Pasir",
  batu: "Batu",
  batako: "Batako",
  kayu: "Kayu"
};

export const PRODUCER_YIELD: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "peternakan-ayam": { ayam: 2000, telur: 2000, bebek: 1000 },
  "peternakan-lele": { lele: 2500, ikan: 500 },
  "kapal-nelayan": { ikan: 2500 },
  sawah: { beras: 3500 },
  "kebun-kopi": { kopi: 3500 },
  "ladang-sayur": { sayur: 3000 },
  "kebun-rempah": { bumbu: 2500 },
  "kebun-tebu": { gula: 3000 },
  "kebun-kelapa": { minyak: 3000 },
  "sapi-perah": { susu: 3500 },
  "pabrik-tepung": { tepung: 2500, mi: 2500 },
  "pabrik-tahu": { "tahu-tempe": 3000 },
  "pabrik-pakan": { pakan: 4000 },
  "pabrik-es": { es: 3000 },
  "pabrik-batako": { batako: 3000 },
  "tambang-pasir": { pasir: 2500, batu: 2000 },
  "hutan-produksi": { kayu: 3500 }
};

type RawCatalogTuple = [
  id: string,
  name: string,
  basePriceMilli: number,
  buildHours: number,
  w: number,
  h: number,
  employeeSlots: number,
  upgradeable: boolean,
  zone?: SpecialPlotZone,
  skillReq?: { bidang: string; level: number }
];

const RAW_BUSINESSES: readonly RawCatalogTuple[] = [
  ["kios", "Kios makanan", 20000, 24, 1, 1, 0, true],
  ["warung", "Warung", 60000, 48, 1, 1, 1, true],
  ["restoran", "Restoran", 160000, 36, 2, 1, 4, true],
  ["minimarket", "Minimarket", 300000, 48, 4, 2, 5, true],
  ["barbershop", "Barbershop", 30000, 12, 1, 1, 2, true],
  ["warung-sembako", "Warung sembako", 50000, 24, 1, 1, 1, true],
  ["kedai-kopi", "Kedai kopi", 60000, 48, 1, 1, 1, true],
  ["toko-pakaian", "Toko pakaian", 120000, 36, 2, 1, 2, true],
  ["toko-perabot", "Toko perabot", 200000, 24, 2, 1, 0, true],
  ["konter-pulsa", "Konter pulsa", 25000, 12, 1, 1, 1, true],
  ["bengkel-motor", "Bengkel motor", 45000, 24, 1, 1, 2, true],
  ["toko-obat", "Toko obat", 55000, 24, 1, 1, 1, true],
  ["pet-shop", "Pet shop", 75000, 12, 1, 1, 1, true],
  ["gift-shop", "Gift shop", 75000, 12, 1, 1, 0, true],
  ["toko-pancing", "Toko pancing", 250000, 48, 1, 1, 0, false, "tepi-air"],
  ["praktik-bidan", "Praktik bidan", 70000, 24, 1, 1, 1, true],
  ["klinik-dokter", "Klinik dokter", 110000, 24, 2, 1, 2, true, undefined, { bidang: "kesehatan", level: 2 }],
  ["salon", "Salon kecantikan", 30000, 12, 1, 1, 2, true],
  ["percetakan", "Percetakan", 80000, 24, 1, 1, 2, true],
  ["lamongan", "Lamongan ayam & lele", 60000, 12, 2, 1, 2, true],
  ["rumah-makan", "Rumah makan tradisional", 100000, 36, 2, 1, 3, true],
  ["rumah-makan-padang", "Rumah makan Padang", 120000, 36, 2, 1, 3, true],
  ["coffee-shop", "Coffee shop", 110000, 36, 2, 1, 3, true],
  ["spa", "Spa", 120000, 36, 2, 1, 3, true],
  ["toko-bangunan", "Toko bangunan", 130000, 36, 2, 1, 3, true],
  ["warnet", "Warnet", 90000, 24, 2, 1, 2, true],
  ["spbu-pertamina", "SPBU Pertamina", 150000, 24, 2, 1, 0, false],
  ["peternakan-ayam", "Peternakan ayam", 180000, 48, 3, 2, 4, true],
  ["peternakan-lele", "Peternakan lele", 150000, 48, 3, 2, 3, true],
  ["kapal-nelayan", "Kapal nelayan", 80000, 24, 1, 1, 3, true, "dermaga"],
  ["sawah", "Sawah", 100000, 36, 3, 2, 2, true],
  ["kebun-kopi", "Kebun kopi", 100000, 36, 3, 2, 2, true],
  ["ladang-sayur", "Kebun sayur", 100000, 36, 3, 2, 2, true],
  ["kebun-rempah", "Kebun rempah", 100000, 36, 3, 2, 2, true],
  ["kebun-tebu", "Kebun tebu", 100000, 36, 3, 2, 2, true],
  ["kebun-kelapa", "Kebun kelapa", 100000, 36, 3, 2, 2, true],
  ["sapi-perah", "Sapi perah", 100000, 36, 3, 2, 2, true],
  ["tambang-pasir", "Tambang pasir & batu", 100000, 36, 3, 2, 2, true],
  ["hutan-produksi", "Hutan produksi", 100000, 36, 3, 2, 2, true],
  ["pabrik-tepung", "Pabrik tepung & mi", 80000, 24, 2, 1, 2, true],
  ["pabrik-tahu", "Pabrik tahu tempe", 80000, 24, 2, 1, 2, true],
  ["pabrik-pakan", "Pabrik pakan ternak", 80000, 24, 2, 1, 2, true],
  ["pabrik-es", "Pabrik es", 80000, 24, 2, 1, 2, true],
  ["pabrik-batako", "Pabrik batako", 80000, 24, 2, 1, 2, true]
];

export const BUSINESS_CATALOG: readonly BusinessCatalogMeta[] = RAW_BUSINESSES.map(
  ([id, name, basePriceMilli, buildHours, w, h, employeeSlots, upgradeable, zone, skillReq]) => {
    const produces = PRODUCER_YIELD[id];
    const meta: BusinessCatalogMeta = {
      id,
      name,
      group: produces ? "bahan" : "jasa",
      footprint: { w, h },
      upgradeable,
      basePriceMilli,
      buildHours,
      employeeSlots
    };
    if (zone) meta.zone = zone;
    if (skillReq) meta.skillReq = skillReq;
    if (produces) meta.produces = produces;
    return meta;
  }
);

const CATALOG_BY_ID = new Map<string, BusinessCatalogMeta>(BUSINESS_CATALOG.map((item) => [item.id, item]));

export function getBusinessMeta(catalogId: string): BusinessCatalogMeta | null {
  return CATALOG_BY_ID.get(catalogId) ?? null;
}

/** Bersihkan prefiks emoji dari nama server tanpa memotong huruf/angka normal. */
export function stripLeadingEmoji(raw: string): string {
  return raw.replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

export function formatIngredientLabel(bahanId: string, serverName?: string | null): string {
  if (typeof serverName === "string" && serverName.trim()) {
    const clean = stripLeadingEmoji(serverName);
    if (clean) return clean;
  }
  return INGREDIENT_LABEL[bahanId] ?? bahanId;
}

export function parseVisualTier(
  visual: string | null | undefined,
  catalogId?: string | null
): { base: string; level: number } {
  const raw = typeof visual === "string" && visual.trim() ? visual.trim() : (typeof catalogId === "string" ? catalogId.trim() : "");
  const match = raw.match(/^(.*)-t([1-9]\d*)$/);
  if (match && match[1]) {
    return { base: match[1], level: Number(match[2]) };
  }
  return { base: raw || (catalogId ?? ""), level: 0 };
}

export function resolveNextUpgrade(params: {
  visual: string | null | undefined;
  catalogId?: string | null;
  catalogHouse?: readonly CatalogItemLike[];
  upgrading?: { id?: unknown; catalogId?: unknown; finishAt?: unknown } | null;
  balanceMilli?: number;
}): NextUpgradeInfo | null {
  const parsed = parseVisualTier(params.visual, params.catalogId);
  const base = params.catalogId && CATALOG_BY_ID.has(params.catalogId) ? params.catalogId : parsed.base;
  if (!base) return null;
  const meta = CATALOG_BY_ID.get(base);
  if (meta && !meta.upgradeable) return null;

  const currentLevel = parsed.level;
  const spec = TIER_SPEC[currentLevel];
  if (!spec) return null;

  const nextCatalogId = `${base}-t${spec.level}`;
  const houseEntry = params.catalogHouse?.find((item) => item.id === nextCatalogId);
  const priceMilli =
    typeof houseEntry?.price_milli === "number" && Number.isFinite(houseEntry.price_milli)
      ? houseEntry.price_milli
      : meta
        ? Math.round(meta.basePriceMilli * spec.factor)
        : 0;

  let upgrading: NextUpgradeInfo["upgrading"] = null;
  if (params.upgrading && typeof params.upgrading.catalogId === "string" && typeof params.upgrading.finishAt === "string") {
    const upParsed = parseVisualTier(params.upgrading.catalogId);
    if (upParsed.base === base) {
      upgrading = {
        id: typeof params.upgrading.id === "string" ? params.upgrading.id : "",
        catalogId: params.upgrading.catalogId,
        finishAt: params.upgrading.finishAt
      };
    }
  }

  let blockedReason: string | null = null;
  if (upgrading) {
    blockedReason = "Upgrade already in progress";
  } else if (houseEntry && houseEntry.available === false) {
    blockedReason = houseEntry.reason?.trim() || "Unavailable";
  } else if (typeof params.balanceMilli === "number" && Number.isFinite(params.balanceMilli) && params.balanceMilli < priceMilli) {
    const shortMilli = priceMilli - params.balanceMilli;
    const text = formatMilliKoin(shortMilli, shortMilli % 1000 === 0 ? 0 : 2).replace(/ koin$/, "");
    blockedReason = `Need ${text} more koin`;
  }

  return {
    currentLevel,
    maxLevel: MAX_BUSINESS_TAHAP,
    nextLevel: spec.level,
    nextCatalogId,
    nextName: `Tahap ${spec.level} (${spec.label})`,
    priceMilli,
    buildHours: spec.buildHours,
    revenuePct: spec.revenuePct,
    upgrading,
    blockedReason
  };
}

export function computeSpeedupCostMilli(
  untilIso: string,
  speedup: { minMilli: number; milliPerHour: number } | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (!speedup) return null;
  const remainingMs = Date.parse(untilIso) - nowMs;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return null;
  return Math.max(speedup.minMilli, Math.ceil(remainingMs / 3_600_000) * speedup.milliPerHour);
}
