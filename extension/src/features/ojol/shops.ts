// Auto-Ojol: pembelian kebutuhan (SPBU, bengkel, konter) lewat API same-origin game.
// Tanpa DOM/chrome; `fetch` global dibaca saat dipanggil (tes menggantinya). Semua JSON respons
// divalidasi lewat parser di bawah sebelum dipakai.
import { isObject, type KebutuhanResource } from "./engine.ts";

export interface ShopEntry {
  readonly id: string;
  readonly name: string;
  readonly item: string;
}

export type ShopList = Readonly<Partial<Record<KebutuhanResource, readonly ShopEntry[]>>>;

export const DEFAULT_SHOPS: ShopList = {
  condition: [
    { id: "4f1f6929-8ea1-4209-ab30-523b314efe11", name: "Akademis.ai Motor", item: "servis-motor" }
  ],
  data: [
    { id: "a162273d-6832-4223-a2b9-409d6c291291", name: "Akademis.ai Konter", item: "pulsa" }
  ]
};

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

async function fetchHome(): Promise<{ x: number; y: number }> {
  try {
    const meRes = await fetch("/api/game/me", { credentials: "same-origin" });
    if (meRes.ok) return parseHome(await meRes.json());
  } catch { /* referensi 0,0 */ }
  return { x: 0, y: 0 };
}

const byDistanceFrom = (ref: { x: number; y: number }) => (a: UsahaEntry, b: UsahaEntry): number =>
  ((a.x - ref.x) ** 2 + (a.y - ref.y) ** 2) - ((b.x - ref.x) ** 2 + (b.y - ref.y) ** 2);

export async function refillSpbuViaApi(activeVehicle = "motor"): Promise<BuyResult> {
  try {
    // 1. Ambil data kendaraan aktif
    const kendRes = await fetch("/api/kendaraan", { credentials: "same-origin" });
    if (!kendRes.ok) return { success: false, error: "Gagal membaca kendaraan" };
    const vehicles = parseVehicles(await kendRes.json());
    const family = activeVehicle === "mobil" ? "mobil" : "motor";
    const vehicle = vehicles.find((v) => v.family === family) ?? vehicles[0];
    if (!vehicle?.kode) return { success: false, error: "Kendaraan Ojol belum terdaftar" };

    // 2. Dapatkan daftar SPBU terdekat via /api/tujuan
    const destRes = await fetch("/api/tujuan", { credentials: "same-origin" });
    if (!destRes.ok) return { success: false, error: "Gagal membaca lokasi SPBU" };
    const spbus = parseUsaha(await destRes.json()).filter((u) => u.item === "spbu-pertamina");
    if (spbus.length === 0) return { success: false, error: "Tidak ada SPBU terdaftar di peta" };

    spbus.sort(byDistanceFrom(await fetchHome()));
    const spbu = spbus[0];
    if (!spbu?.plotId) return { success: false, error: "Tidak ada SPBU terdaftar di peta" };
    const url = `/api/spbu/${encodeURIComponent(spbu.plotId)}`;

    // 3. POST datang ke SPBU
    const datangRes = await postJson(url, { aksi: "datang", kode: vehicle.kode, dorong: false, x: spbu.x, y: spbu.y });
    if (!datangRes.ok) {
      const err = errorMessage(await readJson(datangRes));
      return { success: false, error: err ?? `Gagal registrasi hadir di SPBU (${datangRes.status})` };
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
    return { success: false, error: errorMessage(isiData) ?? `Gagal pengisian tangki (${isiRes.status})` };
  } catch (err) {
    return { success: false, error: (err instanceof Error && err.message) || "Gagal menghubungi layanan SPBU" };
  }
}

const isAkademis = (name: string): boolean => name.toLowerCase().includes("akademis.ai");

export async function buyShopItem(resource: KebutuhanResource, shopList: ShopList = DEFAULT_SHOPS, activeVehicle = "motor"): Promise<BuyResult> {
  if (resource === "fuel") return await refillSpbuViaApi(activeVehicle);

  // Prioritaskan Akademis.ai terlebih dahulu, sisanya toko terdekat/cadangan
  const candidates = [...(shopList[resource] ?? [])].sort((a, b) => Number(isAkademis(b.name)) - Number(isAkademis(a.name)));
  for (const shop of candidates) {
    try {
      const res = await postJson(`/api/shops/${encodeURIComponent(shop.id)}/buy`, { item: shop.item, requestId: requestId() });
      if (res.ok) return { success: true, shop: shop.name, item: shop.item };
      const data = await readJson(res);
      if (res.status === 400 || res.status === 404) continue;
      return { success: false, error: errorMessage(data) ?? res.statusText };
    } catch {
      // Abaikan error jaringan antar toko, coba kandidat selanjutnya
    }
  }

  // Toko prioritas tidak tersedia / gagal: cari toko alternatif terdekat secara dinamis via /api/tujuan
  try {
    const destRes = await fetch("/api/tujuan", { credentials: "same-origin" });
    if (destRes.ok) {
      const usaha = parseUsaha(await destRes.json());
      const categoryItem = resource === "condition" ? "bengkel-motor" : "konter-pulsa";
      const buyItem = resource === "condition" ? "servis-motor" : "pulsa";
      const matching = usaha.filter((u) => u.item === categoryItem);
      matching.sort(byDistanceFrom(await fetchHome()));
      for (const shop of matching) {
        const shopId = shop.businessId || shop.plotId;
        if (!shopId) continue;
        try {
          const res = await postJson(`/api/shops/${encodeURIComponent(shopId)}/buy`, { item: buyItem, requestId: requestId() });
          if (res.ok) return { success: true, shop: shop.name || shopId, item: buyItem };
          const data = await readJson(res);
          if (res.status === 400 || res.status === 404) continue;
          return { success: false, error: errorMessage(data) ?? res.statusText };
        } catch { /* coba toko berikutnya */ }
      }
    }
  } catch { /* tidak ada alternatif */ }
  return { success: false, error: "Tidak ada toko yang tersedia" };
}
