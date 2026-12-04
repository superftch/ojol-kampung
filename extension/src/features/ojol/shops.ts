// Auto-Ojol: pembelian kebutuhan (SPBU, bengkel, konter) lewat API same-origin game.
// Tanpa DOM/chrome; `fetch` global dibaca saat dipanggil (tes menggantinya). Semua JSON respons
// divalidasi lewat parser di bawah sebelum dipakai.
import { isObject, type KebutuhanResource } from "./engine.ts";
import {
  findMenuItemPriceMilli,
  probeAndBuyCheapestShop,
  type DirectoryShopCandidate,
  type ShopHttpClient
} from "../../shared/shop-selection.ts";

export interface ShopEntry {
  readonly id: string;
  readonly name: string;
  readonly item: string;
  readonly plotId?: string | null;
}

export type ShopList = Readonly<Partial<Record<KebutuhanResource, readonly ShopEntry[]>>>;

export const DEFAULT_SHOPS: ShopList = {};

export type BuyResult =
  | { readonly success: true; readonly shop: string; readonly item: string }
  | { readonly success: false; readonly error: string };

export interface VehicleEntry {
  readonly family: string | null;
  readonly kode: string | null;
}

export interface UsahaEntry {
  readonly item: string;
  readonly plotId: string | null;
  readonly businessId: string | null;
  readonly name: string | null;
  readonly x: number;
  readonly y: number;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Daftar kendaraan dari GET /api/kendaraan (`items`). */
export function parseVehicles(data: unknown): VehicleEntry[] {
  if (!isObject(data) || !Array.isArray(data.items)) return [];
  return data.items.filter(isObject).map((v) => ({ family: str(v.family), kode: str(v.kode) }));
}

/** Daftar usaha dari GET /api/tujuan (`usaha`); entri tanpa `item` atau koordinat numerik dibuang. */
export function parseUsaha(data: unknown): UsahaEntry[] {
  if (!isObject(data) || !Array.isArray(data.usaha)) return [];
  const out: UsahaEntry[] = [];
  for (const u of data.usaha) {
    if (!isObject(u) || typeof u.item !== "string" || !finite(u.x) || !finite(u.y)) continue;
    out.push({ item: u.item, plotId: str(u.plotId), businessId: str(u.businessId), name: str(u.name), x: u.x, y: u.y });
  }
  return out;
}

/** Posisi rumah dari GET /api/game/me (referensi urutan jarak); 0,0 bila tidak ada. */
export function parseHome(data: unknown): { x: number; y: number } {
  const home = isObject(data) && isObject(data.home) ? data.home : null;
  return { x: finite(home?.x) ? home.x : 0, y: finite(home?.y) ? home.y : 0 };
}

/** Pesan galat string dari respons server, atau null. */
export function errorMessage(data: unknown): string | null {
  return isObject(data) && typeof data.error === "string" && data.error ? data.error : null;
}

/** Galat tanpa pesan server: teks ramah untuk HUD, kode HTTP hanya ke console. */
function failed(error: string, status: number): { success: false; error: string } {
  console.warn(`[AutoOjol] ${error} (HTTP ${status})`);
  return { success: false, error };
}

function requestId(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `req_${Date.now()}`;
}

async function readJson(res: Response): Promise<unknown> {
  try { return (await res.json()) as unknown; } catch { return {}; }
}

function postJson(url: string, body: Record<string, unknown>): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body)
  });
}

async function fetchHomeInfo(): Promise<{ x: number; y: number; desa: string | null }> {
  try {
    const meRes = await fetch("/api/game/me", { credentials: "same-origin" });
    if (meRes.ok) {
      const data = await meRes.json();
      const home = isObject(data) && isObject(data.home) ? data.home : null;
      return {
        ...parseHome(data),
        desa: str(home?.desa)
      };
    }
  } catch { /* referensi 0,0 */ }
  return { x: 0, y: 0, desa: null };
}

async function fetchHome(): Promise<{ x: number; y: number }> {
  const info = await fetchHomeInfo();
  return { x: info.x, y: info.y };
}

const byDistanceFrom = (ref: { x: number; y: number }) => (a: UsahaEntry, b: UsahaEntry): number =>
  ((a.x - ref.x) ** 2 + (a.y - ref.y) ** 2) - ((b.x - ref.x) ** 2 + (b.y - ref.y) ** 2);

export async function refillSpbuViaApi(activeVehicle = "motor"): Promise<BuyResult> {
  try {
    // 1. Ambil data kendaraan aktif
    const kendRes = await fetch("/api/kendaraan", { credentials: "same-origin" });
    if (!kendRes.ok) return failed("Couldn't read your vehicle.", kendRes.status);
    const vehicles = parseVehicles(await kendRes.json());
    const family = activeVehicle === "mobil" ? "mobil" : "motor";
    const vehicle = vehicles.find((v) => v.family === family) ?? vehicles[0];
    if (!vehicle?.kode) return { success: false, error: "No Ojol vehicle registered." };

    // 2. Dapatkan daftar SPBU terdekat via /api/tujuan
    const destRes = await fetch("/api/tujuan", { credentials: "same-origin" });
    if (!destRes.ok) return failed("Couldn't find SPBU locations.", destRes.status);
    const spbus = parseUsaha(await destRes.json()).filter((u) => u.item === "spbu-pertamina");
    if (spbus.length === 0) return { success: false, error: "No SPBU found on the map." };

    spbus.sort(byDistanceFrom(await fetchHome()));
    const spbu = spbus[0];
    if (!spbu?.plotId) return { success: false, error: "No SPBU found on the map." };
    // ui-text-allow: API URL, not UI text
    const url = `/api/spbu/${encodeURIComponent(spbu.plotId)}`;

    // 3. POST datang ke SPBU
    const datangRes = await postJson(url, { aksi: "datang", kode: vehicle.kode, dorong: false, x: spbu.x, y: spbu.y });
    if (!datangRes.ok) {
      const err = errorMessage(await readJson(datangRes));
      return err ? { success: false, error: err } : failed("Couldn't check in at the SPBU.", datangRes.status);
    }

    // 4. POST isi bensin penuh
    const isiRes = await postJson(url, { aksi: "isi", jumlah: "penuh", x: spbu.x, y: spbu.y, requestId: requestId() });
    const isiData = await readJson(isiRes);

    // 5. POST pamit dari SPBU
    try { await postJson(url, { aksi: "pamit" }); } catch { /* abaikan */ }

    if (isiRes.ok) {
      const item = isObject(isiData) && typeof isiData.item === "string" && isiData.item ? isiData.item : "isi-bensin";
      return { success: true, shop: spbu.name || "SPBU", item };
    }
    const refuelError = errorMessage(isiData);
    return refuelError ? { success: false, error: refuelError } : failed("Couldn't refuel.", isiRes.status);
  } catch (err) {
    console.warn("[AutoOjol] SPBU refill failed:", err);
    return { success: false, error: "Couldn't reach the SPBU. Try again." };
  }
}

export async function buyShopItem(
  resource: KebutuhanResource,
  shopList: ShopList = DEFAULT_SHOPS,
  activeVehicle = "motor",
  rng: () => number = Math.random
): Promise<BuyResult> {
  if (resource === "fuel") return await refillSpbuViaApi(activeVehicle);

  const categoryItem = resource === "condition" ? "bengkel-motor" : "konter-pulsa";
  const buyItem = resource === "condition" ? "servis-motor" : "pulsa";

  const [homeInfo, destRes] = await Promise.all([
    fetchHomeInfo(),
    fetch("/api/tujuan", { credentials: "same-origin" }).catch(() => null)
  ]);

  const combined: DirectoryShopCandidate[] = [];
  const seenIds = new Set<string>();
  const itemById = new Map<string, string>();
  if (destRes?.ok) {
    const usaha = parseUsaha(await readJson(destRes));
    for (const u of usaha) {
      if (u.item !== categoryItem) continue;
      const shopId = u.businessId || u.plotId;
      if (!shopId || seenIds.has(shopId)) continue;
      seenIds.add(shopId);
      combined.push({ id: shopId, name: u.name || shopId, plotId: u.plotId });
      itemById.set(shopId, buyItem);
    }
  }
  for (const s of shopList[resource] ?? []) {
    if (!s.id || seenIds.has(s.id)) continue;
    seenIds.add(s.id);
    combined.push({ id: s.id, name: s.name, plotId: s.plotId });
    itemById.set(s.id, s.item);
  }

  const client: ShopHttpClient = {
    async get(url) {
      const res = await fetch(url, { credentials: "same-origin" });
      return { ok: res.ok, status: res.status, data: await readJson(res) };
    },
    async post(url, body) {
      const res = await postJson(url, body);
      return { ok: res.ok, status: res.status, data: await readJson(res) };
    },
    requestId
  };

  const result = await probeAndBuyCheapestShop(
    combined,
    homeInfo.desa ?? undefined,
    client,
    (shopData, candidate) => {
      const targetItem = itemById.get(candidate.id) ?? buyItem;
      const menu = shopData.menu ?? shopData.items;
      const priceMilli = findMenuItemPriceMilli(menu, targetItem);
      return priceMilli === null
        ? null
        : { itemId: targetItem, itemName: targetItem, costPerPoint: priceMilli, priceMilli };
    },
    rng
  );
  if (result.ok) return { success: true, shop: result.shop, item: result.itemId };
  if (result.error && !/^HTTP \d{3}$/.test(result.error)) return { success: false, error: result.error }; // pesan server
  if (result.error) console.warn(`[AutoOjol] shop purchase: ${result.error}`);
  return { success: false, error: "No shop available." };
}
