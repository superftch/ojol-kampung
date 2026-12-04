// KampungSebelah - Auto-Kebutuhan: eksekutor aksi lewat API same-origin.
// Tanpa DOM/chrome: klien HTTP, penunda, dan pembuat requestId disuntikkan, sehingga alur
// pemenuhan kebutuhan bisa diuji dengan klien tiruan. Body respons divalidasi sebelum dipakai.
import {
  BPJS_KANTOR_BY_VILLAGE,
  GYM_FACILITIES_BY_VILLAGE,
  HEALTH_FACILITIES_BY_VILLAGE,
  NEED_META,
  NEED_SHOPS_BY_VILLAGE,
  NEED_SHOP_CATEGORIES,
  OJOL_SHOPS,
  RECREATION_FACILITIES_BY_VILLAGE,
  SPPG_FACILITIES_BY_VILLAGE,
  asArray,
  asRecord,
  errorMessage,
  gymWaitMs,
  isRecord,
  isShopNeed,
  isVillage,
  numOr,
  optStr,
  parseHome,
  parseUsahaList,
  pickBestShopItem,
  solveDetakTaps,
  solveFotoShots,
  solveGymHolds,
  solveNampanPicks,
  solveTensiStops,
  sortByDistanceFromHome,
  type CharacterNeed,
  type HomeInfo,
  type OjolNeed,
  type ParsedCharacter,
  type ShopNeed,
  type UsahaEntry,
  type Village
} from "./engine.ts";
import {
  findMenuItemPriceMilli,
  probeAndBuyCheapestShop,
  type DirectoryShopCandidate
} from "../../shared/shop-selection.ts";

export interface ApiResult {
  ok: boolean;
  status: number;
  /** Body JSON mentah (tidak tepercaya), atau null bila bukan JSON. */
  data: unknown;
}

export interface KebutuhanDeps {
  get(url: string): Promise<ApiResult>;
  post(url: string, body: Record<string, unknown>): Promise<ApiResult>;
  sleep(ms: number): Promise<void>;
  requestId(): string;
}

/** Galat generik dari helper bersama ("HTTP 500") diganti pesan ramah; kodenya ke console. */
function friendlyShopError(error: string | null | undefined, fallback: string): string {
  if (!error) return fallback;
  if (/^HTTP \d{3}$/.test(error)) {
    console.warn(`[AutoKebutuhan] shop purchase: ${error}`);
    return fallback;
  }
  return error; // pesan dari server (data game) apa adanya
}

/** Galat aksi tanpa pesan server: kode HTTP hanya ke console. */
function failed(error: string, status?: number): { success: false; error: string } {
  if (status !== undefined) console.warn(`[AutoKebutuhan] ${error} (HTTP ${status})`);
  return { success: false, error };
}

/** Aksi kamar mandi (nilai enum server) → frasa UI. */
const BATHROOM_ACTION_TEXT: Readonly<Record<string, string>> = {
  mandi: "shower",
  sikat: "brush teeth",
  cuci: "wash up"
};

export type ActionResult = { success: true; detail: string } | { success: false; error: string };

interface Directory {
  home: HomeInfo;
  balanceMilli: number;
  usaha: UsahaEntry[];
}

async function getHomeAndDirectory(deps: KebutuhanDeps): Promise<Directory> {
  const [meRes, destRes] = await Promise.all([deps.get("/api/game/me"), deps.get("/api/tujuan")]);
  const me = meRes.ok ? asRecord(meRes.data) : {};
  return {
    home: parseHome(me.home),
    balanceMilli: numOr(me.balanceMilli, 0),
    usaha: destRes.ok ? parseUsahaList(asRecord(destRes.data).usaha) : []
  };
}

async function refillSpbuViaApi(deps: KebutuhanDeps, activeVehicle: string): Promise<ActionResult> {
  const kendRes = await deps.get("/api/kendaraan");
  if (!kendRes.ok) return failed("Couldn't read your vehicle.", kendRes.status);
  const vehicles = asArray(asRecord(kendRes.data).items).filter(isRecord);
  const family = activeVehicle === "mobil" ? "mobil" : "motor";
  const vehicle = vehicles.find((v) => v.family === family) ?? vehicles[0];
  const kode = vehicle?.kode;
  if (!kode) return { success: false, error: "No Ojol vehicle registered." };

  const { home, usaha } = await getHomeAndDirectory(deps);
  const spbu = sortByDistanceFromHome(usaha.filter((u) => u.item === "spbu-pertamina" && u.plotId), home)[0];
  if (!spbu?.plotId) return { success: false, error: "No SPBU found on the map." };
  // ui-text-allow: API URL, not UI text
  const url = `/api/spbu/${encodeURIComponent(spbu.plotId)}`;

  const datangRes = await deps.post(url, { aksi: "datang", kode, dorong: false, x: spbu.x, y: spbu.y });
  if (!datangRes.ok) {
    const serverError = errorMessage(datangRes.data);
    return serverError ? { success: false, error: serverError } : failed("Couldn't check in at the SPBU.", datangRes.status);
  }

  const isiRes = await deps.post(url, { aksi: "isi", jumlah: "penuh", x: spbu.x, y: spbu.y, requestId: deps.requestId() });
  try {
    await deps.post(url, { aksi: "pamit" });
  } catch { /* pamit gagal tidak membatalkan hasil isi */ }

  if (isiRes.ok) {
    return { success: true, detail: `${spbu.name || "SPBU"} (${optStr(asRecord(isiRes.data).item) || "isi-bensin"})` };
  }
  const refuelError = errorMessage(isiRes.data);
  return refuelError ? { success: false, error: refuelError } : failed("Couldn't refuel.", isiRes.status);
}

export async function fulfillOjolNeed(
  deps: KebutuhanDeps,
  resource: OjolNeed,
  activeVehicle = "motor",
  rng: () => number = Math.random
): Promise<ActionResult> {
  if (resource === "bensin") return await refillSpbuViaApi(deps, activeVehicle);

  const { home, usaha } = await getHomeAndDirectory(deps);
  const categoryItem = resource === "kendaraan" ? "bengkel-motor" : "konter-pulsa";
  const buyItem = resource === "kendaraan" ? "servis-motor" : "pulsa";

  const candidates: DirectoryShopCandidate[] = [];
  const seenIds = new Set<string>();
  for (const u of usaha) {
    if (u.item !== categoryItem) continue;
    const id = u.businessId || u.plotId;
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    candidates.push({ id, plotId: u.plotId, name: u.name || u.plotId || id });
  }
  for (const s of OJOL_SHOPS[resource] ?? []) {
    if (!s.id || seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    candidates.push({ id: s.id, name: s.name });
  }

  const result = await probeAndBuyCheapestShop(
    candidates,
    home.desa,
    deps,
    (shopData) => {
      const priceMilli = findMenuItemPriceMilli(shopData.menu || shopData.items, buyItem);
      return priceMilli === null
        ? null
        : { itemId: buyItem, itemName: buyItem, costPerPoint: priceMilli, priceMilli };
    },
    rng
  );
  if (result.ok) return { success: true, detail: `${result.shop} (${result.itemId})` };
  return { success: false, error: friendlyShopError(result.error, `No ${NEED_META[resource].label} shop available.`) };
}

async function completeFacilityKegiatan(deps: KebutuhanDeps, facilityId: string): Promise<ApiResult | null> {
  // ui-text-allow: API URL, not UI text
  const url = `/api/facilities/${encodeURIComponent(facilityId)}/kegiatan`;
  const keg = await deps.get(url);
  const data = asRecord(keg.data);
  if (!keg.ok || !data.available) return null;
  const visitId = data.visitId;
  const plan = asRecord(data.plan);
  switch (data.kind) {
    case "tensi":
      return await deps.post(url, { visitId, stops: solveTensiStops(plan.periods) });
    case "detak":
      return await deps.post(url, { visitId, taps: solveDetakTaps(plan.beats) });
    case "nampan":
      return await deps.post(url, { visitId, picks: solveNampanPicks(plan.items) });
    case "foto":
      return await deps.post(url, { visitId, shots: solveFotoShots(plan.periods) });
    default:
      return null;
  }
}

async function tryCooldownFacility(deps: KebutuhanDeps, facilityIds: readonly string[], label: string): Promise<ActionResult | null> {
  for (const id of facilityIds) {
    const det = await deps.get(`/api/facilities/${encodeURIComponent(id)}`);
    if (!det.ok || !isRecord(det.data)) continue;
    const d = det.data;
    if (d.state !== "DONE" || !asRecord(d.service).open || d.nextAt || d.myVisitUntil) continue;
    const useRes = await deps.post(`/api/facilities/${encodeURIComponent(id)}/use`, { requestId: deps.requestId() });
    if (useRes.ok) {
      await completeFacilityKegiatan(deps, id).catch(() => null);
      return { success: true, detail: optStr(d.title) || label };
    }
  }
  return null;
}

async function buyFromNeedShops(
  deps: KebutuhanDeps,
  needKey: ShopNeed,
  currentValue: number,
  village: string,
  dir: Directory,
  maxPriceMilli: number,
  rng: () => number = Math.random
): Promise<ActionResult | null> {
  const fixedShops = isVillage(village) ? NEED_SHOPS_BY_VILLAGE[village]?.[needKey] ?? [] : [];
  const allowed = new Set(NEED_SHOP_CATEGORIES[needKey]);
  const candidates: DirectoryShopCandidate[] = [];
  const seenIds = new Set<string>();

  for (const u of dir.usaha) {
    if (!allowed.has(u.item)) continue;
    const id = u.businessId || u.plotId;
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    candidates.push({ id, plotId: u.plotId, name: u.name || u.plotId || id });
  }
  for (const s of fixedShops) {
    if (!s.id || seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    candidates.push({ id: s.id, name: s.name });
  }

  const result = await probeAndBuyCheapestShop(
    candidates,
    dir.home.desa,
    deps,
    (shopData) => {
      const menu = shopData.menu || shopData.items || [];
      const best = pickBestShopItem(menu, needKey, currentValue, { maxPriceMilli, rng });
      if (!best) return null;
      return {
        itemId: best.id,
        itemName: best.name,
        costPerPoint: best.costPerPoint,
        priceMilli: best.priceMilli
      };
    },
    rng
  );
  if (result.ok) return { success: true, detail: `${result.shop} (${result.itemName})` };
  return null;
}

const villageList = (byVillage: Readonly<Record<Village, readonly string[]>>, village: string): readonly string[] =>
  isVillage(village) ? byVillage[village] : [];

export async function fulfillCharacterNeed(
  deps: KebutuhanDeps,
  needKey: CharacterNeed,
  currentValue: number,
  charData: ParsedCharacter | null,
  config: { minBalanceKoin?: number } = {}
): Promise<ActionResult> {
  // 1. WC & Kebersihan (Kamar mandi rumah - gratis)
  if (needKey === "wc") {
    const res = await deps.post("/api/rumah/kamar-mandi", { aksi: "wc" });
    if (res.ok) return { success: true, detail: "Bathroom (WC)" };
    return { success: false, error: errorMessage(res.data) ?? "Couldn't use the WC." };
  }

  if (needKey === "kebersihan") {
    const bersih = charData?.bersih ?? {};
    let aksi = "cuci";
    if ((bersih.mandi ?? 0) < (bersih.mandiMaks ?? 2)) aksi = "mandi";
    else if ((bersih.sikat ?? 0) < (bersih.sikatMaks ?? 3)) aksi = "sikat";

    let res = await deps.post("/api/rumah/kamar-mandi", { aksi });
    const err = errorMessage(res.data);
    if (!res.ok && err && /sabun|pasta/i.test(err)) {
      await deps.post("/api/rumah/kamar-mandi", { beli: aksi === "mandi" ? "sabun" : "pasta", requestId: deps.requestId() });
      res = await deps.post("/api/rumah/kamar-mandi", { aksi });
    }
    const actionText = BATHROOM_ACTION_TEXT[aksi] ?? aksi;
    if (res.ok) return { success: true, detail: `Bathroom (${actionText})` };
    return { success: false, error: errorMessage(res.data) ?? `Couldn't ${actionText}.` };
  }

  const dir = await getHomeAndDirectory(deps);
  const village = dir.home.desa || "desa-utara";
  const minBalanceMilli = (config.minBalanceKoin ?? 5) * 1000;
  const maxPriceMilli = Math.max(0, dir.balanceMilli - minBalanceMilli);

  // 2. Fisik: Prioritas Minigame Angkat Beban gratis -> Gym desa berbayar
  if (needKey === "fisik") {
    const gymIds = [...villageList(GYM_FACILITIES_BY_VILLAGE, village)];
    if (gymIds.length === 0) {
      const tempatRes = await deps.get("/api/kebutuhan?tempat=fisik");
      if (tempatRes.ok) {
        for (const p of asArray(asRecord(tempatRes.data).places)) {
          const place = asRecord(p);
          if (place.kind === "fasum" && typeof place.id === "string" && place.id && !gymIds.includes(place.id)) gymIds.push(place.id);
        }
      }
    }

    for (const gid of gymIds) {
      const mg = await deps.get(`/api/minigame?projectId=${encodeURIComponent(gid)}&game=gym`);
      if (!mg.ok || !(numOr(asRecord(mg.data).playsLeft, 0) > 0)) continue;
      const startRes = await deps.post("/api/minigame", { action: "start", projectId: gid, requestId: deps.requestId(), game: "gym" });
      const started = asRecord(startRes.data);
      if (!startRes.ok || !started.playId) continue;
      const plan = started.plan;
      const holds = solveGymHolds(asRecord(plan).reps || plan || []);
      const waitMs = gymWaitMs(holds);
      if (waitMs > 0) await deps.sleep(waitMs);
      const finRes = await deps.post("/api/minigame", { action: "finish", playId: started.playId, holds });
      if (finRes.ok && !asRecord(asRecord(finRes.data).detail).invalid) {
        return { success: true, detail: "Angkat beban minigame" };
      }
    }

    if (maxPriceMilli >= 2000) {
      const gymPaid = await tryCooldownFacility(deps, gymIds, "Village gym");
      if (gymPaid) return gymPaid;
    }
    return { success: false, error: "The gym is on cooldown and no free gym plays are left." };
  }

  // 3. Kesehatan: Prioritas BPJS Gratis -> Toko Obat
  if (needKey === "kesehatan") {
    const bpjsRes = await deps.get("/api/bpjs");
    if (bpjsRes.ok && isRecord(bpjsRes.data)) {
      const bpjs = bpjsRes.data;
      let gratisSisa = numOr(bpjs.gratisSisa, 0);
      const kartu = isRecord(bpjs.kartu) ? bpjs.kartu : null;
      const iuranMilli = numOr(asRecord(bpjs.rules).iuranMilli, 5000);
      const kantor = isVillage(village) ? BPJS_KANTOR_BY_VILLAGE[village] : undefined;
      const kartuMati = !kartu || !kartu.aktif || numOr(kartu.sisaHari, 0) <= 0;
      if (kartuMati && kantor && maxPriceMilli >= iuranMilli) {
        await deps.post("/api/bpjs/bayar", { projectId: kantor, requestId: deps.requestId() });
        const recheck = await deps.get("/api/bpjs");
        if (recheck.ok) gratisSisa = numOr(asRecord(recheck.data).gratisSisa, 0);
      }
      if (gratisSisa > 0) {
        const healthRes = await tryCooldownFacility(deps, villageList(HEALTH_FACILITIES_BY_VILLAGE, village), "Puskesmas or hospital (BPJS)");
        if (healthRes) return healthRes;
      }
    }
  }

  // 4. Makan: Prioritas SPPG Gratis
  if (needKey === "makan") {
    const sppgRes = await tryCooldownFacility(deps, villageList(SPPG_FACILITIES_BY_VILLAGE, village), "SPPG free meals");
    if (sppgRes) return sppgRes;
  }

  // 5. Rekreasi: Prioritas Alun-alun / Taman Desa Gratis
  if (needKey === "rekreasi") {
    const recRes = await tryCooldownFacility(deps, villageList(RECREATION_FACILITIES_BY_VILLAGE, village), "Park or town square");
    if (recRes) return recRes;
  }

  // 6. Fallback ke Toko (Makan, Kesehatan, Rekreasi, Penampilan, Rumah)
  if (isShopNeed(needKey)) {
    const shopRes = await buyFromNeedShops(deps, needKey, currentValue, village, dir, maxPriceMilli);
    if (shopRes) return shopRes;
  }

  return { success: false, error: `No service or shop available for ${NEED_META[needKey].label}.` };
}
