// Pembaca state mancing milik game di dunia halaman (MAIN), tanpa DOM/chrome: daftar perahu lain
// dan perbaikan kode kapal kapten saat Numpang. Dipakai game-bridge/mancing-engine.ts; diuji lewat import.

export interface OtherBoat {
  x: number;
  z: number;
  id: string;
  nama: string;
}

interface BoatEntry {
  x?: unknown;
  z?: unknown;
  g?: { position?: { x?: unknown; z?: unknown } };
  nama?: unknown;
  kode?: unknown;
  ikut?: unknown;
}

type BoatSource = Map<unknown, unknown> | unknown[] | Record<string, unknown> | null | undefined;

function sourceEntries(src: BoatSource): Array<[string, unknown]> {
  if (src instanceof Map) return Array.from(src.entries(), ([k, v]) => [String(k), v]);
  if (Array.isArray(src)) return src.map((v, i) => [String(i), v]);
  return src && typeof src === "object" ? Object.entries(src) : [];
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Perahu pemain lain dari instance mancing game (sumber pertama yang berisi). Penumpang Naik
 * bareng (`ikut` = {kode, kursi}) duduk di kapal kaptennya, jadi bukan perahu terpisah. Entri
 * penumpang hanya punya `ikut` bila update realtime membawa look; tanpa itu ia tampil sebagai
 * perahu biasa, jadi content script mancing juga menyaring lewat nama kru & deteksi "ikut terbawa".
 */
export function extractOtherMancingBoats(mInst: { teman?: BoatSource; warga?: BoatSource; lain?: BoatSource; pemain?: BoatSource } | null | undefined): OtherBoat[] {
  const out: OtherBoat[] = [];
  if (!mInst) return out;
  for (const src of [mInst.teman, mInst.warga, mInst.lain, mInst.pemain]) {
    if (!src) continue;
    for (const [key, raw] of sourceEntries(src)) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as BoatEntry;
      if (item.ikut) continue;
      const bx = typeof item.x === "number" ? item.x : item.g?.position?.x;
      const bz = typeof item.z === "number" ? item.z : item.g?.position?.z;
      if (finite(bx) && finite(bz)) out.push({ x: bx, z: bz, id: key, nama: typeof item.nama === "string" ? item.nama : "" });
    }
    if (out.length > 0) break;
  }
  return out;
}

export const normKruName = (n: unknown): string => String(n || "").trim().toLowerCase();

/**
 * Numpang: client game mengenali kapal kapten lewat teman.kode (dari look realtime, hanya diisi
 * saat entri dibuat). Bila entri kapten ada (kapalnya benar-benar terlihat) tapi kode kosong,
 * client menganggap kapten hilang & otomatis "turun" setelah 12 dtk. Kode diisi HANYA bila tepat
 * satu perahu non-penumpang bernama sama dengan kapten dari /api/pancing/kru. Tidak memalsukan
 * kehadiran: tanpa entri kapten, aturan 12 dtk tetap jalan. Mengembalikan entri yang diubah.
 */
export function repairNumpangCaptainCode(
  mInst: { numpang?: { kode?: unknown } | null; teman?: unknown } | null | undefined,
  kaptenNama: unknown
): BoatEntry | null {
  const kode = mInst?.numpang?.kode;
  if (!kode || !kaptenNama || !(mInst?.teman instanceof Map)) return null;
  const cands = Array.from((mInst.teman as Map<unknown, BoatEntry | null>).values())
    .filter((t): t is BoatEntry => Boolean(t && !t.ikut && normKruName(t.nama) === normKruName(kaptenNama)));
  if (cands.length !== 1) return null;
  const cap = cands[0]!;
  if (cap.kode === kode) return null;
  if (cap.kode && cap.kode !== kode) return null; // kode lain = perahu orang lain bernama sama
  cap.kode = kode;
  return cap;
}
