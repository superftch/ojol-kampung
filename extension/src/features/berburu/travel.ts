// KampungSebelah - Berburu: data hutan buru dan status pondok (GET /api/berburu). Logika murni (tanpa DOM/chrome);
// dipakai pemberitahuan workspace dan runtime Berburu. Perjalanan kapal/pesawat ada di shared/island-travel.ts.
//
// Bukti (statis, snapshot bundle `.local/all-chunks-20261203b/`, 5 Des 2026):
// - config/berburu.json: hutan `buru-curug` (desa kampung-sebelah) dan `buru-seberang` (desa pulau-seberang);
//   halaman `/berburu?hutan=<id>`.
// - GET /api/berburu dengan `?hutan=<id>`: `hariIni`/`perHari` (jatah harian akun ini), `kuota` (sisa `babi-hutan` /
//   `celeng` di hutan ini hari ini, BERSAMA untuk semua warga: config `kuota_hutan`), `diTempat`.
import type { Desa, TravelDestination } from "../../shared/island-travel.ts";

export {
  DEFAULT_TARIF, TRAVEL_SECONDS, parseTarif, travelPath, travelRoute, type TravelMode
} from "../../shared/island-travel.ts";

export type ForestId = "buru-curug" | "buru-seberang";

export interface ForestInfo {
  readonly id: ForestId;
  /** Nama game (dipertahankan). */
  readonly nama: string;
  readonly desa: Desa;
}

export const FORESTS: readonly ForestInfo[] = [
  // ui-text-allow: nama hutan game
  { id: "buru-curug", nama: "Hutan Buru Curug", desa: "kampung-sebelah" },
  // ui-text-allow: nama hutan game
  { id: "buru-seberang", nama: "Hutan Buru Seberang", desa: "pulau-seberang" }
];

export function forestById(id: unknown): ForestInfo | null {
  return FORESTS.find((f) => f.id === id) ?? null;
}

/** Hutan dari URL halaman berburu (`?hutan=`); null bila tidak dikenal. */
export function forestFromSearch(search: string): ForestInfo | null {
  try {
    return forestById(new URLSearchParams(search).get("hutan"));
  } catch {
    return null;
  }
}

export const forestPath = (id: ForestId): string => `/berburu?hutan=${id}`;

/** Hutan sebagai tujuan perjalanan: "sudah di sana" = `diTempat` eksplisit dari pondok hutan itu. */
export const FOREST_DESTINATIONS: readonly TravelDestination[] = FORESTS.map((f) => ({
  ...f,
  path: forestPath(f.id),
  statusPath: `/api/berburu?hutan=${f.id}`, // ui-text-allow: path API, bukan teks UI
  isHere: (data: unknown) => parseForestStatus(data)?.diTempat ?? null
}));

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";
const nonNegInt = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;

export interface ForestStatus {
  hariIni: number | null;
  perHari: number | null;
  /** Sisa Celeng / Babi hutan di hutan ini hari ini, dibagi semua warga (bukan buruan akun ini). */
  sisaCeleng: number | null;
  sisaBabi: number | null;
  /** true = sudah di desa hutan; false = hutan di pulau lain (naik kapal/pesawat); null = tidak dilaporkan. */
  diTempat: boolean | null;
  /** Izin berburu yang tercatat server: hutan dan waktu hangus (ms). */
  sesi: { hutan: string; hangus: number } | null;
}

/** Validasi respons GET /api/berburu?hutan= (data server tidak tepercaya). */
export function parseForestStatus(data: unknown): ForestStatus | null {
  if (!isRecord(data)) return null;
  const kuota = isRecord(data.kuota) ? data.kuota : {};
  return {
    hariIni: nonNegInt(data.hariIni),
    perHari: nonNegInt(data.perHari),
    sisaCeleng: nonNegInt(kuota.celeng),
    sisaBabi: nonNegInt(kuota["babi-hutan"]),
    diTempat: typeof data.diTempat === "boolean" ? data.diTempat : null,
    sesi: parseSesi(data.sesi)
  };
}

function parseSesi(raw: unknown): ForestStatus["sesi"] {
  if (!isRecord(raw) || typeof raw.hutan !== "string" || typeof raw.hangus !== "string") return null;
  const hangus = Date.parse(raw.hangus);
  return Number.isFinite(hangus) ? { hutan: raw.hutan.slice(0, 80), hangus } : null;
}

/** Izin untuk hutan ini masih berlaku (masuk lagi tanpa bayar izin), seperti pemeriksaan pondok game. */
export function permitActive(status: ForestStatus | null, forest: ForestId | null, now: number): boolean {
  return Boolean(status?.sesi && forest && status.sesi.hutan === forest && status.sesi.hangus > now);
}
