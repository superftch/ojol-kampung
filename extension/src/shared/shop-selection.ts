// Pembantu murni pemilihan toko acak dengan prioritas harga termurah dan peluang kecil ke Akademis.ai.
// Tanpa DOM maupun chrome.*; dipakai bersama oleh Auto-Ojol dan Auto-Kebutuhan.

export const AKADEMIS_SHOP_CHANCE = 0.03;
export const DIRECTORY_SAMPLE_LIMIT = 15;
const COST_PER_POINT_EPSILON = 0.001;

export function isAkademisShopName(name: string | null | undefined): boolean {
  return typeof name === "string" && name.toLowerCase().includes("akademis.ai");
}

export function shuffleArray<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Pisahkan kandidat non-Akademis.ai dan Akademis.ai.
 * Non-Akademis.ai diacak; Akademis.ai hanya masuk kumpulan utama bila roll peluang kecil kena,
 * dan sisanya disimpan di fallback jika semua toko non-Akademis.ai gagal/habis.
 */
export function partitionAndSampleCandidates<T>(
  items: readonly T[],
  getName: (item: T) => string | null | undefined,
  rng: () => number = Math.random
): { primary: T[]; fallback: T[] } {
  const nonAkademis: T[] = [];
  const akademis: T[] = [];
  for (const item of items) {
    if (isAkademisShopName(getName(item))) akademis.push(item);
    else nonAkademis.push(item);
  }
  const shuffledNonAkademis = shuffleArray(nonAkademis, rng);
  const shuffledAkademis = shuffleArray(akademis, rng);
  if (shuffledAkademis.length > 0 && rng() < AKADEMIS_SHOP_CHANCE) {
    return {
      primary: shuffleArray([...shuffledNonAkademis, ...shuffledAkademis], rng),
      fallback: []
    };
  }
  return {
    primary: shuffledNonAkademis,
    fallback: shuffledAkademis
  };
}

export interface PriceScore {
  readonly costPerPoint: number;
  readonly priceMilli: number;
}

/**
 * Urutkan kandidat dari harga/poin termurah ke termahal, dengan pengacakan untuk nilai setara.
 */
export function sortCheapestWithRandomTies<T>(
  items: readonly T[],
  score: (item: T) => PriceScore,
  rng: () => number = Math.random
): T[] {
  let remaining = items.map((item) => ({ item, ...score(item) }));
  const ordered: T[] = [];
  while (remaining.length > 0) {
    let minCpp = Infinity;
    for (const entry of remaining) {
      if (entry.costPerPoint < minCpp) minCpp = entry.costPerPoint;
    }
    const nearMin = remaining.filter((entry) => entry.costPerPoint - minCpp <= COST_PER_POINT_EPSILON);
    let minPrice = Infinity;
    for (const entry of nearMin) {
      if (entry.priceMilli < minPrice) minPrice = entry.priceMilli;
    }
    const tied: T[] = [];
    const nextRemaining: typeof remaining = [];
    for (const entry of remaining) {
      if (entry.costPerPoint - minCpp <= COST_PER_POINT_EPSILON && entry.priceMilli === minPrice) {
        tied.push(entry.item);
      } else {
        nextRemaining.push(entry);
      }
    }
    ordered.push(...shuffleArray(tied, rng));
    remaining = nextRemaining;
  }
  return ordered;
}

export function pickRandomCheapest<T>(
  items: readonly T[],
  score: (item: T) => PriceScore,
  rng: () => number = Math.random
): T | null {
  return sortCheapestWithRandomTies(items, score, rng)[0] ?? null;
}

function asObj(v: unknown): Record<string, unknown> | null {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/**
 * Ambil harga (priceMilli) item spesifik dari menu toko jika tersedia dan tidak habis.
 */
export function findMenuItemPriceMilli(menu: unknown, itemId: string): number | null {
  if (!Array.isArray(menu)) return null;
  for (const raw of menu) {
    const row = asObj(raw);
    if (!row) continue;
    const id = row.item ?? row.id;
    if (id !== itemId) continue;
    if (row.enabled === false || Boolean(row.habis)) return null;
    if (typeof row.stock === "number" && row.stock <= 0) return null;
    if (typeof row.priceMilli === "number" && Number.isFinite(row.priceMilli) && row.priceMilli >= 0) {
      return row.priceMilli;
    }
    return 0;
  }
  return null;
}

export interface ShopHttpResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly data: unknown;
}

export interface ShopHttpClient {
  get(url: string): Promise<ShopHttpResponse>;
  post(url: string, body: Record<string, unknown>): Promise<ShopHttpResponse>;
  requestId(): string;
}

export interface DirectoryShopCandidate {
  readonly id: string;
  readonly plotId?: string | null;
  readonly name: string;
}

export interface ShopItemOffer extends PriceScore {
  readonly itemId: string;
  readonly itemName: string;
}

export type ProbeAndBuyResult =
  | { readonly ok: true; readonly shop: string; readonly itemId: string; readonly itemName: string }
  | { readonly ok: false; readonly error: string | null };

async function runShopPool(
  pool: readonly DirectoryShopCandidate[],
  homeDesa: string | undefined,
  client: ShopHttpClient,
  pickOffer: (shopData: Record<string, unknown>, candidate: DirectoryShopCandidate) => ShopItemOffer | null,
  rng: () => number
): Promise<ProbeAndBuyResult | null> {
  const offers: Array<{ readonly shopId: string; readonly name: string; readonly offer: ShopItemOffer }> = [];
  const seenIds = new Set<string>();

  for (const candidate of pool) {
    if (offers.length >= DIRECTORY_SAMPLE_LIMIT) break;
    let shopId = candidate.id;
    if (homeDesa && candidate.plotId) {
      try {
        const plotRes = await client.get(`/api/world/plots/${encodeURIComponent(candidate.plotId)}`);
        if (plotRes.ok) {
          const business = asObj(asObj(plotRes.data)?.business);
          if (business) {
            if (typeof business.desa === "string" && business.desa !== homeDesa) continue;
            if (typeof business.id === "string" && business.id) shopId = business.id;
          }
        }
      } catch {
        // Lanjutkan membaca katalog toko jika detail plot gagal
      }
    }
    if (!shopId || seenIds.has(shopId)) continue;
    seenIds.add(shopId);

    try {
      const shopRes = await client.get(`/api/shops/${encodeURIComponent(shopId)}`);
      if (!shopRes.ok) continue;
      const shopData = asObj(shopRes.data);
      if (!shopData || shopData.open === false || shopData.mine === true) continue;
      const offer = pickOffer(shopData, candidate);
      if (!offer) continue;
      offers.push({ shopId, name: candidate.name, offer });
    } catch {
      // Abaikan error jaringan antar toko, coba kandidat selanjutnya
    }
  }

  const ordered = sortCheapestWithRandomTies(
    offers,
    (entry) => ({ costPerPoint: entry.offer.costPerPoint, priceMilli: entry.offer.priceMilli }),
    rng
  );
  for (const entry of ordered) {
    try {
      const buyRes = await client.post(`/api/shops/${encodeURIComponent(entry.shopId)}/buy`, {
        item: entry.offer.itemId,
        requestId: client.requestId()
      });
      if (buyRes.ok) {
        return { ok: true, shop: entry.name, itemId: entry.offer.itemId, itemName: entry.offer.itemName };
      }
      if (buyRes.status === 400 || buyRes.status === 404 || buyRes.status === 409) continue;
      const errData = asObj(buyRes.data);
      const errMsg = typeof errData?.error === "string" && errData.error ? errData.error : null;
      return { ok: false, error: errMsg ?? `HTTP ${buyRes.status}` };
    } catch {
      // Coba toko termurah berikutnya
    }
  }
  return null;
}

/**
 * Acak kandidat toko non-Akademis.ai (dengan peluang kecil ke Akademis.ai), ambil sampel toko buka
 * di desa akun, pilih harga termurah (acak bila setara), lalu eksekusi pembelian.
 */
export async function probeAndBuyCheapestShop(
  candidates: readonly DirectoryShopCandidate[],
  homeDesa: string | undefined,
  client: ShopHttpClient,
  pickOffer: (shopData: Record<string, unknown>, candidate: DirectoryShopCandidate) => ShopItemOffer | null,
  rng: () => number = Math.random
): Promise<ProbeAndBuyResult> {
  const { primary, fallback } = partitionAndSampleCandidates(candidates, (c) => c.name, rng);
  const primaryResult = await runShopPool(primary, homeDesa, client, pickOffer, rng);
  if (primaryResult) return primaryResult;
  if (fallback.length > 0) {
    const fallbackResult = await runShopPool(fallback, homeDesa, client, pickOffer, rng);
    if (fallbackResult) return fallbackResult;
  }
  return { ok: false, error: null };
}
