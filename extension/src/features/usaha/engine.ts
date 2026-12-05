// Logika murni manajemen 30+ usaha: parser defensif (/api/businesses/semua, /api/game/me,
// /api/businesses/{id}/bahan), filter/sort, katalog belum dimiliki, dan perencana pemasok/harga.
// Tanpa DOM maupun chrome.*.
import { formatMilliKoin } from "../../shared/format.ts";
import {
  DEFAULT_LAND_PRICE_MILLI,
  DERMAGA_LAND_PRICE_MILLI,
  MAX_BUSINESS_TAHAP,
  formatIngredientLabel,
  getBusinessMeta,
  parseVisualTier,
  type BusinessGroup,
  type CatalogItemLike,
  type SpecialPlotZone
} from "./catalog.ts";

export interface UpgradingInfo {
  id: string;
  catalogId: string;
  finishAt: string;
}

export interface SpeedupRates {
  minMilli: number;
  milliPerHour: number;
}

export interface ActiveConstruction {
  kind: "upgrade" | "build";
  buildingId: string;
  catalogId: string;
  targetLevel: number;
  finishAt: string;
}

export interface SingleBusinessDetail {
  id: string | null;
  catalogId: string | null;
  visual: string | null;
  upgrading: UpgradingInfo | null;
  buildingId: string | null;
  openAt: string | null;
  withdrawableMilli: number;
  speedup: SpeedupRates | null;
}

export interface ManagedBusiness {
  id: string;
  plang: string;
  jenis: string;
  catalogId: string | null;
  visual: string | null;
  status: string;
  plotId: string | null;
  x: number | null;
  y: number | null;
  tahap: number;
  tahapMaks: number;
  upgradeable: boolean;
  upgrading: UpgradingInfo | null;
  buildingId?: string | null;
  openAt?: string | null;
  kasMilli: number | null;
  kas7NetMilli: number | null;
  bahanCukupHari: number | null;
  bahanHabisCount: number;
  bahanIsiMilli: number;
  fromSemua: boolean;
}

export interface BusinessOverviewSummary {
  totalCount: number;
  belowMaxCount: number;
  needsStockCount: number;
  kasMilli: number;
  bisaDipungutMilli: number;
  perluBahanCount: number;
  isiBahanMilli: number;
  sekaligus: boolean;
  bahanHari: number;
  balanceMilli: number;
  speedup?: SpeedupRates | null;
  fallbackFromMe: boolean;
}

export interface MeBusinessCatalogEntry {
  id: string;
  price_milli: number;
  build_hours: number;
  employee_slots: number;
}

export interface MeSkillTrack {
  id: string;
  name: string;
  level: number;
}

export interface UnownedBusinessItem {
  id: string;
  name: string;
  group: BusinessGroup;
  ownedCount: number;
  buildingMilli: number;
  landMilli: number;
  totalMilli: number;
  buildHours: number;
  footprint: { w: number; h: number };
  employeeSlots: number;
  zone?: SpecialPlotZone;
  skillOk: boolean;
  skillText: string | null;
  producesText: string | null;
}

export interface ProducerGudangItem {
  businessId: string;
  businessName: string;
  bahan: string;
  bahanName: string;
  stokMilli: number;
  maksMilli: number;
  produksiMilli: number;
  hargaBps: number;
  ubahHargaAt: string | null;
  pelanggan: number;
}

export interface SupplierOffer {
  id: string;
  plang: string;
  jarak: number;
  hargaBps: number;
  ongkosBps: number;
  efektifBps: number;
  stokMilli: number;
  stokHari: number | null;
  isOwn: boolean;
}

export interface BuyerIngredientItem {
  businessId: string;
  businessName: string;
  bahan: string;
  bahanName: string;
  hari: number | null;
  bisaDipasok: boolean;
  langganan: {
    id: string;
    plang: string;
    ada: boolean;
    hargaBps: number | null;
    isOwn: boolean;
  } | null;
  penawaran: SupplierOffer[];
  bestOwn: SupplierOffer | null;
  canSwitchToOwn: boolean;
  pilihanRestok: { hari: number; totalMilli: number; wargaMilli: number }[];
}

export type BusinessFilterMode = "all" | "below_max" | "needs_stock";
export type BusinessSortMode = "tahap_asc" | "stock_asc" | "cash_desc" | "name_asc";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const asStr = (v: unknown): string | null => (typeof v === "string" ? v : null);
const asNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function parseUpgrading(raw: unknown): UpgradingInfo | null {
  if (!isObj(raw)) return null;
  const catalogId = asStr(raw.catalogId);
  const finishAt = asStr(raw.finishAt);
  if (!catalogId || !finishAt) return null;
  return { id: asStr(raw.id) ?? "", catalogId, finishAt };
}

function parseSpeedupRates(raw: unknown): SpeedupRates | null {
  if (!isObj(raw)) return null;
  const minMilli = asNum(raw.minMilli);
  const milliPerHour = asNum(raw.milliPerHour);
  if (minMilli === null || milliPerHour === null) return null;
  return { minMilli, milliPerHour };
}

export function buildManagedBusinesses(
  semuaPayload: unknown,
  mePayload: unknown
): {
  businesses: ManagedBusiness[];
  summary: BusinessOverviewSummary;
  houseCatalog: CatalogItemLike[];
  businessCatalog: MeBusinessCatalogEntry[];
  skillTracks: MeSkillTrack[];
} | null {
  const me = isObj(mePayload) ? mePayload : null;
  const semua = isObj(semuaPayload) ? semuaPayload : null;
  if (!me && !semua) return null;

  const meBusinessesRaw = Array.isArray(me?.businesses) ? me.businesses : [];
  const meBizById = new Map<string, Obj>();
  for (const raw of meBusinessesRaw) {
    if (!isObj(raw)) continue;
    const id = asStr(raw.id);
    if (id) meBizById.set(id, raw);
  }
  // /api/game/me menaruh detail upgrading, buildingId, openAt di `me.business` (usaha terpilih), bukan di `me.businesses[]`.
  if (isObj(me?.business)) {
    const activeId = asStr(me.business.id);
    if (activeId) {
      meBizById.set(activeId, { ...(meBizById.get(activeId) ?? {}), ...me.business });
    }
  }

  const catalogObj = isObj(me?.catalog) ? me.catalog : null;
  const houseCatalog: CatalogItemLike[] = [];
  if (Array.isArray(catalogObj?.house)) {
    for (const item of catalogObj.house) {
      if (!isObj(item)) continue;
      const id = asStr(item.id);
      if (!id) continue;
      houseCatalog.push({
        id,
        price_milli: asNum(item.price_milli) ?? undefined,
        available: typeof item.available === "boolean" ? item.available : undefined,
        reason: asStr(item.reason)
      });
    }
  }

  const businessCatalog: MeBusinessCatalogEntry[] = [];
  if (Array.isArray(catalogObj?.business)) {
    for (const item of catalogObj.business) {
      if (!isObj(item)) continue;
      const id = asStr(item.id);
      if (!id) continue;
      businessCatalog.push({
        id,
        price_milli: asNum(item.price_milli) ?? getBusinessMeta(id)?.basePriceMilli ?? 0,
        build_hours: asNum(item.build_hours) ?? getBusinessMeta(id)?.buildHours ?? 24,
        employee_slots: asNum(item.employee_slots) ?? getBusinessMeta(id)?.employeeSlots ?? 0
      });
    }
  }

  const skillObj = isObj(me?.skill) ? me.skill : null;
  const skillTracks: MeSkillTrack[] = [];
  if (Array.isArray(skillObj?.tracks)) {
    for (const t of skillObj.tracks) {
      if (!isObj(t)) continue;
      const id = asStr(t.id);
      if (!id) continue;
      skillTracks.push({ id, name: asStr(t.name) ?? id, level: asNum(t.level) ?? 0 });
    }
  }

  const tahapMaks = asNum(semua?.tahapMaks) ?? MAX_BUSINESS_TAHAP;
  const semuaList = Array.isArray(semua?.usaha) ? semua.usaha : null;
  const businesses: ManagedBusiness[] = [];

  if (semuaList) {
    for (const raw of semuaList) {
      if (!isObj(raw)) continue;
      const id = asStr(raw.id);
      if (!id) continue;
      const meRow = meBizById.get(id);
      const catalogId = asStr(meRow?.catalogId) ?? asStr(raw.catalogId) ?? null;
      const visual = asStr(meRow?.visual) ?? null;
      const meta = catalogId ? getBusinessMeta(catalogId) : null;
      const upgradeable = meta ? meta.upgradeable : true;
      const parsedTier = visual ? parseVisualTier(visual, catalogId) : null;
      const tahap = asNum(raw.tahap) ?? parsedTier?.level ?? 0;
      const kas7 = isObj(raw.kas7) ? raw.kas7 : null;
      const kas7Net = kas7 ? (asNum(kas7.masukMilli) ?? 0) - (asNum(kas7.keluarMilli) ?? 0) : null;
      const bahan = isObj(raw.bahan) ? raw.bahan : null;

      businesses.push({
        id,
        plang: asStr(raw.plang) || asStr(meRow?.name) || meta?.name || id,
        jenis: asStr(raw.jenis) || meta?.name || catalogId || "Usaha",
        catalogId,
        visual,
        status: asStr(raw.status) ?? "open",
        plotId: asStr(raw.plotId),
        x: asNum(raw.x),
        y: asNum(raw.y),
        tahap,
        tahapMaks,
        upgradeable,
        upgrading: parseUpgrading(meRow?.upgrading),
        buildingId: asStr(meRow?.buildingId),
        openAt: asStr(meRow?.openAt) ?? asStr(raw.openAt),
        kasMilli: asNum(raw.kasMilli),
        kas7NetMilli: kas7Net,
        bahanCukupHari: bahan ? asNum(bahan.cukupHari) : null,
        bahanHabisCount: bahan ? asNum(bahan.habis) ?? 0 : 0,
        bahanIsiMilli: bahan ? asNum(bahan.isiMilli) ?? 0 : 0,
        fromSemua: true
      });
    }
  } else {
    for (const raw of meBizById.values()) {
      const id = asStr(raw.id);
      if (!id) continue;
      const catalogId = asStr(raw.catalogId);
      const visual = asStr(raw.visual);
      const meta = catalogId ? getBusinessMeta(catalogId) : null;
      const parsed = parseVisualTier(visual, catalogId);
      businesses.push({
        id,
        plang: asStr(raw.name)?.trim() || meta?.name || catalogId || id,
        jenis: meta?.name || catalogId || "Usaha",
        catalogId,
        visual,
        status: "open",
        plotId: null,
        x: null,
        y: null,
        tahap: parsed.level,
        tahapMaks,
        upgradeable: meta ? meta.upgradeable : true,
        upgrading: parseUpgrading(raw.upgrading),
        buildingId: asStr(raw.buildingId),
        openAt: asStr(raw.openAt),
        kasMilli: null,
        kas7NetMilli: null,
        bahanCukupHari: null,
        bahanHabisCount: 0,
        bahanIsiMilli: 0,
        fromSemua: false
      });
    }
  }

  const totalObj = isObj(semua?.total) ? semua.total : null;
  const belowMaxCount = businesses.filter((b) => b.upgradeable && b.tahap < b.tahapMaks).length;
  const needsStockCount = businesses.filter(
    (b) => b.bahanHabisCount > 0 || (b.bahanCukupHari !== null && b.bahanCukupHari < 3)
  ).length;
  const fallbackKas = businesses.reduce((acc, b) => acc + (b.kasMilli ?? 0), 0);

  return {
    businesses,
    summary: {
      totalCount: businesses.length,
      belowMaxCount,
      needsStockCount,
      kasMilli: asNum(totalObj?.kasMilli) ?? fallbackKas,
      bisaDipungutMilli: asNum(totalObj?.bisaDipungutMilli) ?? 0,
      perluBahanCount: asNum(totalObj?.perluBahan) ?? needsStockCount,
      isiBahanMilli: asNum(totalObj?.isiBahanMilli) ?? businesses.reduce((acc, b) => acc + b.bahanIsiMilli, 0),
      sekaligus: Boolean(semua?.sekaligus),
      bahanHari: asNum(semua?.bahanHari) ?? 3,
      balanceMilli: asNum(me?.balanceMilli) ?? 0,
      speedup: parseSpeedupRates(me?.speedup),
      fallbackFromMe: !semuaList
    },
    houseCatalog,
    businessCatalog,
    skillTracks
  };
}

export function isBusinessNeedsStock(b: ManagedBusiness): boolean {
  return b.bahanHabisCount > 0 || (b.bahanCukupHari !== null && b.bahanCukupHari < 3);
}

export function filterAndSortBusinesses(
  items: readonly ManagedBusiness[],
  opts: { filter: BusinessFilterMode; query: string; sort: BusinessSortMode }
): ManagedBusiness[] {
  const q = opts.query.trim().toLowerCase();
  const filtered = items.filter((b) => {
    if (opts.filter === "below_max" && (!b.upgradeable || b.tahap >= b.tahapMaks)) return false;
    if (opts.filter === "needs_stock" && !isBusinessNeedsStock(b)) return false;
    if (!q) return true;
    return (
      b.plang.toLowerCase().includes(q) ||
      b.jenis.toLowerCase().includes(q) ||
      (b.plotId?.toLowerCase().includes(q) ?? false) ||
      (b.catalogId?.toLowerCase().includes(q) ?? false)
    );
  });

  const out = [...filtered];
  out.sort((a, b) => {
    if (opts.sort === "tahap_asc") {
      const aRank = a.upgradeable ? a.tahap : a.tahapMaks + 1;
      const bRank = b.upgradeable ? b.tahap : b.tahapMaks + 1;
      return aRank - bRank || a.plang.localeCompare(b.plang);
    }
    if (opts.sort === "stock_asc") {
      const aDays = a.bahanHabisCount > 0 ? -1 : (a.bahanCukupHari ?? 999);
      const bDays = b.bahanHabisCount > 0 ? -1 : (b.bahanCukupHari ?? 999);
      return aDays - bDays || a.plang.localeCompare(b.plang);
    }
    if (opts.sort === "cash_desc") {
      return (b.kasMilli ?? -1) - (a.kasMilli ?? -1) || a.plang.localeCompare(b.plang);
    }
    return a.plang.localeCompare(b.plang);
  });
  return out;
}

export function computeUnownedBusinesses(params: {
  owned: readonly ManagedBusiness[];
  businessCatalog: readonly MeBusinessCatalogEntry[];
  skillTracks: readonly MeSkillTrack[];
  showAllTypes: boolean;
  group: "all" | BusinessGroup;
  landPriceMilli?: number;
}): UnownedBusinessItem[] {
  const counts = new Map<string, number>();
  for (const b of params.owned) {
    if (!b.catalogId) continue;
    counts.set(b.catalogId, (counts.get(b.catalogId) ?? 0) + 1);
  }
  const landPerPlot = params.landPriceMilli ?? DEFAULT_LAND_PRICE_MILLI;
  const tracks = new Map<string, MeSkillTrack>(params.skillTracks.map((t) => [t.id, t]));

  const list: UnownedBusinessItem[] = [];
  for (const entry of params.businessCatalog) {
    const ownedCount = counts.get(entry.id) ?? 0;
    if (!params.showAllTypes && ownedCount > 0) continue;
    const meta = getBusinessMeta(entry.id);
    const group: BusinessGroup = meta?.group ?? "jasa";
    if (params.group !== "all" && group !== params.group) continue;

    const footprint = meta?.footprint ?? { w: 1, h: 1 };
    const plots = footprint.w * footprint.h;
    const zone = meta?.zone;
    const landMilli = (zone === "dermaga" ? DERMAGA_LAND_PRICE_MILLI : landPerPlot) * plots;
    const buildingMilli = entry.price_milli;
    const totalMilli = buildingMilli + landMilli;

    let skillOk = true;
    let skillText: string | null = null;
    if (meta?.skillReq) {
      const track = tracks.get(meta.skillReq.bidang);
      const curLevel = track?.level ?? 0;
      skillOk = curLevel >= meta.skillReq.level;
      const trackName = track?.name ?? meta.skillReq.bidang;
      skillText = skillOk
        ? `${trackName} lvl ${meta.skillReq.level} (met)`
        : `Requires ${trackName} lvl ${meta.skillReq.level} (current ${curLevel})`;
    }

    let producesText: string | null = null;
    if (meta?.produces) {
      producesText = Object.entries(meta.produces)
        .map(([bahan, milli]) => `${formatIngredientLabel(bahan)} ${formatMilliKoin(milli, 1)}/d`)
        .join(", ");
    }

    list.push({
      id: entry.id,
      name: meta?.name ?? entry.id,
      group,
      ownedCount,
      buildingMilli,
      landMilli,
      totalMilli,
      buildHours: entry.build_hours,
      footprint,
      employeeSlots: entry.employee_slots,
      zone,
      skillOk,
      skillText,
      producesText
    });
  }

  list.sort((a, b) => a.ownedCount - b.ownedCount || a.totalMilli - b.totalMilli || a.name.localeCompare(b.name));
  return list;
}

export function pickBestOwnSupplier(offers: readonly SupplierOffer[]): SupplierOffer | null {
  const own = offers.filter((o) => o.isOwn);
  if (own.length === 0) return null;
  const sorted = [...own].sort((a, b) => {
    const aStocked = a.stokMilli > 0 ? 0 : 1;
    const bStocked = b.stokMilli > 0 ? 0 : 1;
    return aStocked - bStocked || a.efektifBps - b.efektifBps || a.jarak - b.jarak || b.stokMilli - a.stokMilli;
  });
  return sorted[0] ?? null;
}

export function parseBahanBusiness(
  businessId: string,
  businessName: string,
  payload: unknown,
  myBusinessIds: ReadonlySet<string>
): { producers: ProducerGudangItem[]; buyerIngredients: BuyerIngredientItem[]; peran: string } {
  if (!isObj(payload) || payload.aktif === false) {
    return { producers: [], buyerIngredients: [], peran: "" };
  }
  const peran = asStr(payload.peran) ?? "";
  const producers: ProducerGudangItem[] = [];
  if (Array.isArray(payload.gudang)) {
    for (const g of payload.gudang) {
      if (!isObj(g)) continue;
      const bahan = asStr(g.bahan);
      if (!bahan) continue;
      producers.push({
        businessId,
        businessName,
        bahan,
        bahanName: formatIngredientLabel(bahan, asStr(g.nama)),
        stokMilli: asNum(g.stokMilli) ?? 0,
        maksMilli: asNum(g.maksMilli) ?? 0,
        produksiMilli: asNum(g.produksiMilli) ?? 0,
        hargaBps: asNum(g.hargaBps) ?? 10000,
        ubahHargaAt: asStr(g.ubahHargaAt),
        pelanggan: asNum(g.pelanggan) ?? 0
      });
    }
  }

  const buyerIngredients: BuyerIngredientItem[] = [];
  const defaultPilihan: { hari: number; totalMilli: number; wargaMilli: number }[] = [];
  if (Array.isArray(payload.pilihan)) {
    for (const p of payload.pilihan) {
      if (!isObj(p)) continue;
      const hari = asNum(p.hari);
      if (hari === null) continue;
      defaultPilihan.push({
        hari,
        totalMilli: asNum(p.totalMilli) ?? 0,
        wargaMilli: asNum(p.wargaMilli) ?? 0
      });
    }
  }

  if (peran !== "produsen" && Array.isArray(payload.bahan)) {
    for (const b of payload.bahan) {
      if (!isObj(b)) continue;
      const bahan = asStr(b.bahan);
      if (!bahan) continue;
      const langRaw = isObj(b.langganan) ? b.langganan : null;
      const langId = langRaw ? asStr(langRaw.id) : null;
      const langganan =
        langRaw && langId
          ? {
              id: langId,
              plang: asStr(langRaw.plang) ?? langId,
              ada: langRaw.ada !== false,
              hargaBps: asNum(langRaw.hargaBps),
              isOwn: myBusinessIds.has(langId)
            }
          : null;

      const penawaran: SupplierOffer[] = [];
      if (Array.isArray(b.penawaran)) {
        for (const o of b.penawaran) {
          if (!isObj(o)) continue;
          const id = asStr(o.id);
          if (!id) continue;
          const hargaBps = asNum(o.hargaBps) ?? 10000;
          const ongkosBps = asNum(o.ongkosBps) ?? 0;
          penawaran.push({
            id,
            plang: asStr(o.plang) ?? id,
            jarak: asNum(o.jarak) ?? 0,
            hargaBps,
            ongkosBps,
            efektifBps: asNum(o.efektifBps) ?? hargaBps + ongkosBps,
            stokMilli: asNum(o.stokMilli) ?? 0,
            stokHari: asNum(o.stokHari),
            isOwn: myBusinessIds.has(id)
          });
        }
      }
      penawaran.sort((x, y) => {
        const xOwn = x.isOwn ? 0 : 1;
        const yOwn = y.isOwn ? 0 : 1;
        return xOwn - yOwn || x.efektifBps - y.efektifBps || x.jarak - y.jarak;
      });

      const bestOwn = pickBestOwnSupplier(penawaran);
      const canSwitchToOwn = Boolean(bestOwn && langganan?.id !== bestOwn.id);

      buyerIngredients.push({
        businessId,
        businessName,
        bahan,
        bahanName: formatIngredientLabel(bahan, asStr(b.nama)),
        hari: asNum(b.hari),
        bisaDipasok: Boolean(b.bisaDipasok),
        langganan,
        penawaran,
        bestOwn,
        canSwitchToOwn,
        pilihanRestok: defaultPilihan
      });
    }
  }

  return { producers, buyerIngredients, peran };
}

export function planOwnSupplierSwitches(items: readonly BuyerIngredientItem[]): {
  businessId: string;
  businessName: string;
  bahan: string;
  bahanName: string;
  pemasokId: string;
  pemasokName: string;
  stocked: boolean;
}[] {
  const out: {
    businessId: string;
    businessName: string;
    bahan: string;
    bahanName: string;
    pemasokId: string;
    pemasokName: string;
    stocked: boolean;
  }[] = [];
  for (const item of items) {
    if (!item.canSwitchToOwn || !item.bestOwn) continue;
    out.push({
      businessId: item.businessId,
      businessName: item.businessName,
      bahan: item.bahan,
      bahanName: item.bahanName,
      pemasokId: item.bestOwn.id,
      pemasokName: item.bestOwn.plang,
      stocked: item.bestOwn.stokMilli > 0
    });
  }
  return out;
}

export function planBulkPriceUpdates(
  items: readonly ProducerGudangItem[],
  targetBps: number
): {
  updates: {
    businessId: string;
    businessName: string;
    bahan: string;
    bahanName: string;
    currentBps: number;
    targetBps: number;
  }[];
  skippedCooldown: number;
} {
  const updates: {
    businessId: string;
    businessName: string;
    bahan: string;
    bahanName: string;
    currentBps: number;
    targetBps: number;
  }[] = [];
  let skippedCooldown = 0;

  for (const item of items) {
    if (item.ubahHargaAt) {
      skippedCooldown++;
      continue;
    }
    if (item.hargaBps === targetBps) continue;
    updates.push({
      businessId: item.businessId,
      businessName: item.businessName,
      bahan: item.bahan,
      bahanName: item.bahanName,
      currentBps: item.hargaBps,
      targetBps
    });
  }

  return { updates, skippedCooldown };
}

export function extractWithdrawableMilli(singleMePayload: unknown): number {
  if (!isObj(singleMePayload)) return 0;
  const biz = isObj(singleMePayload.business) ? singleMePayload.business : null;
  const v = asNum(biz?.withdrawableMilli);
  return v !== null && v > 0 ? v : 0;
}

export function extractBusinessStatusDetail(singleMePayload: unknown): SingleBusinessDetail | null {
  if (!isObj(singleMePayload)) return null;
  const biz = isObj(singleMePayload.business) ? singleMePayload.business : null;
  return {
    id: asStr(biz?.id),
    catalogId: asStr(biz?.catalogId),
    visual: asStr(biz?.visual),
    upgrading: parseUpgrading(biz?.upgrading),
    buildingId: asStr(biz?.buildingId),
    openAt: asStr(biz?.openAt),
    withdrawableMilli: extractWithdrawableMilli(singleMePayload),
    speedup: parseSpeedupRates(singleMePayload.speedup)
  };
}

export function resolveActiveConstruction(
  b: Pick<ManagedBusiness, "catalogId" | "tahap" | "upgrading" | "buildingId" | "openAt">,
  nowMs: number = Date.now()
): ActiveConstruction | null {
  if (b.upgrading) {
    const endMs = Date.parse(b.upgrading.finishAt);
    if (Number.isFinite(endMs) && endMs > nowMs) {
      const targetLevel = parseVisualTier(b.upgrading.catalogId).level || b.tahap + 1;
      return {
        kind: "upgrade",
        buildingId: b.upgrading.id,
        catalogId: b.upgrading.catalogId,
        targetLevel,
        finishAt: b.upgrading.finishAt
      };
    }
  }
  if (b.openAt && b.buildingId) {
    const openMs = Date.parse(b.openAt);
    if (Number.isFinite(openMs) && openMs > nowMs) {
      return {
        kind: "build",
        buildingId: b.buildingId,
        catalogId: b.catalogId ?? "",
        targetLevel: b.tahap,
        finishAt: b.openAt
      };
    }
  }
  return null;
}
