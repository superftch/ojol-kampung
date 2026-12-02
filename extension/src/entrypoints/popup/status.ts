// Status harian di popup: pembaca respons API game (tak tepercaya, divalidasi per kolom), jam
// reset WIB, Jam Angker TPU, dan teks/tone kartu status. Tanpa DOM/chrome; popup.ts yang
// menulis hasilnya ke elemen.

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const TPU_ANGKER_START_MS = 23 * HOUR_MS;
const TPU_ANGKER_END_MS = 3 * HOUR_MS;

export const KAMPUNG_ORIGINS = ["https://www.kampungsebelah.com", "https://kampungsebelah.com"] as const;
export const DAILY_STATUS_CACHE_KEY = "ks_popup_daily_status";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => Boolean(v) && typeof v === "object";
/** Angka >= 0 atau null bila tidak bisa dibaca. */
const nonNeg = (v: unknown): number | null => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : null);

function formatDurationHm(remainMs: number) {
  const totalMinutes = Math.max(1, Math.ceil(remainMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return { totalMinutes, remainText: hours > 0 ? `${hours}j ${mins}m` : `${mins}m` };
}

const msIntoWibDay = (nowMs: number): number => {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return (((safeNow + WIB_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS;
};

export function formatWibResetCountdown(nowMs: number = Date.now()) {
  const { totalMinutes, remainText } = formatDurationHm(DAY_MS - msIntoWibDay(nowMs));
  return { resetLabel: "00:00 WIB", remainText, totalMinutes, text: `Reset 00:00 WIB (${remainText})` };
}

export function formatTpuAngkerStatus(nowMs: number = Date.now()) {
  const ms = msIntoWibDay(nowMs);
  const active = ms >= TPU_ANGKER_START_MS || ms < TPU_ANGKER_END_MS;
  const remainMs = active
    ? (ms >= TPU_ANGKER_START_MS ? DAY_MS - ms + TPU_ANGKER_END_MS : TPU_ANGKER_END_MS - ms)
    : TPU_ANGKER_START_MS - ms;
  const { totalMinutes, remainText } = formatDurationHm(remainMs);
  return {
    active,
    remainText,
    totalMinutes,
    label: active ? `Aktif · sisa ${remainText}` : `Mulai ${remainText}`,
    sub: active ? "Jam Angker 23:00–03:00 WIB sedang berlangsung" : "Jam Angker: 23:00–03:00 WIB"
  };
}

export interface BerburuStatus { hariIni: number | null; perHari: number | null; babiHutan: number | null; celeng: number | null }

export function parseBerburuStatus(data: unknown): BerburuStatus | null {
  if (!isObject(data) || !isObject(data.kuota)) return null;
  return {
    hariIni: nonNeg(data.hariIni),
    perHari: nonNeg(data.perHari),
    babiHutan: nonNeg(data.kuota["babi-hutan"]),
    celeng: nonNeg(data.kuota.celeng)
  };
}

export interface MutiaraStatus { tersedia: number; perHari: number; ketemu: number; dipegang: number; langkaPerHari: number; serverTimeMs: number | null }

export function parseMutiaraStatus(data: unknown): MutiaraStatus | null {
  if (!isObject(data) || !isObject(data.mutiara)) return null;
  const m = data.mutiara;
  const perHari = nonNeg(m.perHari);
  if (perHari === null) return null;
  const ketemu = nonNeg(m.ketemu) ?? 0;
  const parsedServer = data.serverTime ? Date.parse(String(data.serverTime)) : Number.NaN;
  return {
    tersedia: Math.max(0, perHari - ketemu),
    perHari,
    ketemu,
    dipegang: nonNeg(m.dipegang) ?? 0,
    langkaPerHari: nonNeg(isObject(m.langka) ? m.langka.perHari : undefined) ?? 0,
    serverTimeMs: Number.isFinite(parsedServer) ? parsedServer : null
  };
}

export interface MancingStatus { jualHariIni: number; jualMaks: number; sisaJual: number; tasIkan: number; tasMaks: number; sisaTas: number }

export function parseMancingStatus(data: unknown): MancingStatus | null {
  if (!isObject(data) || (!data.jual && !data.tas)) return null;
  const jual = isObject(data.jual) ? data.jual : {};
  const tas = isObject(data.tas) ? data.tas : {};
  const jualHariIni = nonNeg(jual.hariIni) ?? 0;
  const jualMaks = nonNeg(jual.maks) ?? 30;
  const tasIkan = nonNeg(tas.ikan) ?? 0;
  const tasMaks = nonNeg(tas.maks) ?? 20;
  return { jualHariIni, jualMaks, sisaJual: Math.max(0, jualMaks - jualHariIni), tasIkan, tasMaks, sisaTas: Math.max(0, tasMaks - tasIkan) };
}

export interface OjolStatus {
  mitra: boolean; enabled: boolean; trip: boolean;
  bensin: number | null; kendaraan: number | null; kuota: number | null; narikMenit: number | null; narikMaksMenit: number | null;
}

export function parseOjolStatus(data: unknown): OjolStatus | null {
  if (!isObject(data) || (!data.bars && typeof data.mitra !== "boolean" && typeof data.enabled !== "boolean")) return null;
  const bars = isObject(data.bars) ? data.bars : {};
  return {
    mitra: data.mitra === true,
    enabled: data.enabled === true,
    trip: Boolean(data.trip),
    bensin: nonNeg(bars.bensin),
    kendaraan: nonNeg(bars.kendaraan),
    kuota: nonNeg(bars.kuota),
    narikMenit: nonNeg(data.narikMenit),
    narikMaksMenit: nonNeg(data.narikMaksMenit)
  };
}

const KEBUTUHAN_LABELS: Record<string, string> = { energi: "Energi", lapar: "Lapar", haus: "Haus", kebersihan: "Kebersihan" };

export interface KebutuhanStatus {
  asleep: boolean; bau: boolean; needs: Record<string, number>;
  minKey: string | null; minLabel: string | null; minVal: number | null;
}

export function parseKebutuhanStatus(data: unknown): KebutuhanStatus | null {
  if (!isObject(data) || (!Array.isArray(data.needs) && typeof data.asleep !== "boolean" && typeof data.energi !== "number")) return null;
  const needs: Record<string, number> = {};
  if (Array.isArray(data.needs)) {
    for (const row of data.needs) {
      if (isObject(row) && typeof row.id === "string" && Number.isFinite(Number(row.value))) needs[row.id] = Number(row.value);
    }
  }
  for (const key of Object.keys(KEBUTUHAN_LABELS)) {
    if (typeof needs[key] !== "number" && Number.isFinite(Number(data[key]))) needs[key] = Number(data[key]);
  }
  let minKey: string | null = null;
  let minVal: number | null = null;
  for (const [key, val] of Object.entries(needs)) {
    if (minVal === null || val < minVal) {
      minKey = key;
      minVal = val;
    }
  }
  return {
    asleep: Boolean(data.asleep),
    bau: Boolean(isObject(data.kondisi) && data.kondisi.bau),
    needs,
    minKey,
    minLabel: minKey ? (KEBUTUHAN_LABELS[minKey] || minKey) : null,
    minVal: minVal !== null ? Math.round(minVal) : null
  };
}

export interface KerjaMalamStatus { enabled: boolean; buka: boolean; lampuMati: number }

export function parseKerjaMalamStatus(data: unknown): KerjaMalamStatus | null {
  if (!isObject(data)) return null;
  const enabled = Boolean(data.enabled || (isObject(data.siang) && data.siang.enabled) || data.bersihku);
  if (!enabled && typeof data.buka !== "boolean") return null;
  return { enabled, buka: Boolean(data.buka), lampuMati: Array.isArray(data.lampuMati) ? data.lampuMati.length : 0 };
}

export interface FetchResult { ok: boolean; status: number; authError: boolean; data: unknown }

type FetchFn = (url: string, init: { credentials: "include"; cache: "no-store" }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** GET JSON dari origin www lalu tanpa www; 401/403 ditandai authError. */
export async function fetchKampungJson(
  path: string,
  fetchFn: FetchFn | null = typeof fetch === "function" ? fetch.bind(globalThis) : null
): Promise<FetchResult> {
  if (!fetchFn) return { ok: false, status: 0, authError: false, data: null };
  let lastResult: FetchResult = { ok: false, status: 0, authError: false, data: null };
  for (const origin of KAMPUNG_ORIGINS) {
    try {
      const res = await fetchFn(`${origin}${path}`, { credentials: "include", cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        lastResult = { ok: false, status: res.status, authError: true, data: null };
        continue;
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data) return { ok: true, status: res.status, authError: false, data };
      lastResult = { ok: false, status: res.status, authError: false, data };
    } catch {
      lastResult = { ok: false, status: 0, authError: false, data: null };
    }
  }
  return lastResult;
}

// ---- Teks kartu status ----

export type Tone = "" | "ok" | "empty" | "warn";
export interface StatusLine { text: string; tone: Tone }

export const DAILY_STATUS_PATHS = {
  curugRes: "/api/berburu?hutan=buru-curug",
  seberangRes: "/api/berburu?hutan=buru-seberang",
  divingRes: "/api/diving",
  mancingRes: "/api/pancing",
  ojolRes: "/api/ojol",
  kebutuhanRes: "/api/kebutuhan",
  kerjaMalamRes: "/api/kerja-malam"
} as const;

export type DailyStatusPayload = { -readonly [K in keyof typeof DAILY_STATUS_PATHS]?: Partial<FetchResult> | null } & { fetchedAt?: number };

const okData = (res: Partial<FetchResult> | null | undefined): unknown => (res?.ok ? res.data : undefined);

export function formatForestCounts(parsed: BerburuStatus | null): string {
  if (!parsed) return "-";
  return `🐖 ${parsed.babiHutan !== null ? parsed.babiHutan : "-"} · 🐗 ${parsed.celeng !== null ? parsed.celeng : "-"}`;
}

/** Ringkasan Ojol, Kebutuhan, dan Kerja Malam. */
export function describeAktivitas(p: DailyStatusPayload): { summary: StatusLine; sub: string } {
  const ojol = parseOjolStatus(okData(p.ojolRes));
  const keb = parseKebutuhanStatus(okData(p.kebutuhanRes));
  const malam = parseKerjaMalamStatus(okData(p.kerjaMalamRes));
  if (!ojol && !keb && !malam) {
    const allAuthFail = Boolean(p.ojolRes?.authError || p.kebutuhanRes?.authError);
    return { summary: { text: allAuthFail ? "Perlu login" : "Gagal memuat", tone: "empty" }, sub: "Ojol, Kebutuhan & Kerja belum terbaca" };
  }

  let badgeText = "Aman";
  let badgeTone: Tone = "ok";
  const parts: string[] = [];
  if (ojol) {
    if (!ojol.mitra) {
      parts.push("Ojol: Belum mitra");
    } else {
      const bits: string[] = [];
      if (ojol.bensin !== null) bits.push(`⛽${Math.round(ojol.bensin)}%`);
      if (ojol.kendaraan !== null) bits.push(`🔧${Math.round(ojol.kendaraan)}%`);
      if (ojol.narikMenit !== null && ojol.narikMaksMenit) bits.push(`${Math.round(ojol.narikMenit)}/${Math.round(ojol.narikMaksMenit)}m`);
      parts.push(`Ojol: ${bits.length ? bits.join(" ") : (ojol.trip ? "Sedang narik" : "Siap")}`);
      if ((ojol.bensin !== null && ojol.bensin <= 25) || (ojol.kendaraan !== null && ojol.kendaraan <= 25)) {
        badgeText = "Perlu isi/servis";
        badgeTone = "warn";
      }
    }
  }
  if (keb) {
    if (keb.asleep) {
      parts.push("Kebutuhan: 😴 Tidur");
      if (badgeTone === "ok") badgeText = "Sedang tidur";
    } else if (keb.minVal !== null) {
      const low = keb.minVal <= 30 || keb.bau;
      const label = keb.minLabel || "Kebutuhan";
      parts.push(low ? `⚠️ ${label} ${keb.minVal}%${keb.bau ? " · Bau" : ""}` : `Kebutuhan: Min ${keb.minVal}%`);
      if (low) {
        badgeText = `⚠️ ${label} ${keb.minVal}%`;
        badgeTone = "warn";
      }
    }
  }
  if (malam?.enabled) {
    parts.push(malam.buka ? `Kerja Malam: Buka${malam.lampuMati > 0 ? ` (${malam.lampuMati} lampu)` : ""}` : "Kerja Malam: Tutup");
  }
  return { summary: { text: badgeText, tone: badgeTone }, sub: parts.join(" · ") };
}

export interface DailyStatusView {
  /** Selisih jam server - jam lokal bila /api/diving membawa serverTime. */
  serverClockOffsetMs: number | null;
  berburuJatah: StatusLine;
  berburuCurug: string;
  berburuSeberang: string;
  mutiara: StatusLine;
  mutiaraSub: string;
  mancing: StatusLine;
  mancingSub: string;
  aktivitas: StatusLine;
  aktivitasSub: string;
}

/** Semua teks kartu status harian dari hasil fetch (atau cache). */
export function describeDailyStatus(p: DailyStatusPayload, nowMs: number, previousOffsetMs: number): DailyStatusView {
  const curug = parseBerburuStatus(okData(p.curugRes));
  const seberang = parseBerburuStatus(okData(p.seberangRes));
  const diving = parseMutiaraStatus(okData(p.divingRes));
  const mancing = parseMancingStatus(okData(p.mancingRes));
  const serverClockOffsetMs = diving?.serverTimeMs ? diving.serverTimeMs - nowMs : null;
  const offset = serverClockOffsetMs ?? previousOffsetMs;

  const sample = curug || seberang;
  let berburuJatah: StatusLine;
  if (sample && sample.hariIni !== null && sample.perHari !== null) {
    const sisa = Math.max(0, sample.perHari - sample.hariIni);
    berburuJatah = { text: `Jatah: ${sample.hariIni}/${sample.perHari} ekor`, tone: sisa > 0 ? "ok" : "empty" };
  } else {
    const authOnlyFail = Boolean(p.curugRes?.authError || p.seberangRes?.authError) && !curug && !seberang;
    berburuJatah = { text: authOnlyFail ? "Perlu login" : "Gagal memuat", tone: "empty" };
  }

  const reset = formatWibResetCountdown(nowMs + offset);
  let mutiaraSub = `Kuota laut harian · Reset ${reset.resetLabel}`;
  if (diving) {
    const parts: string[] = [];
    if (diving.langkaPerHari > 0) parts.push(`${diving.langkaPerHari} langka/hari`);
    if (diving.dipegang > 0) parts.push(`Dipegang: ${diving.dipegang}`);
    parts.push(`Reset ${reset.resetLabel}`);
    mutiaraSub = parts.join(" · ");
  }

  const aktivitas = describeAktivitas(p);
  return {
    serverClockOffsetMs,
    berburuJatah,
    berburuCurug: formatForestCounts(curug),
    berburuSeberang: formatForestCounts(seberang),
    mutiara: diving
      ? { text: `${diving.tersedia}/${diving.perHari} tersedia`, tone: diving.tersedia > 0 ? "ok" : "empty" }
      : { text: p.divingRes?.authError ? "Perlu login" : "Gagal memuat", tone: "empty" },
    mutiaraSub,
    mancing: mancing
      ? { text: `Sisa jual: ${mancing.sisaJual}/${mancing.jualMaks}`, tone: mancing.sisaJual > 0 ? "ok" : "empty" }
      : { text: p.mancingRes?.authError ? "Perlu login" : "Gagal memuat", tone: "empty" },
    mancingSub: mancing ? `Tas: ${mancing.tasIkan}/${mancing.tasMaks} · Sisa slot: ${mancing.sisaTas}` : "Tas: -",
    aktivitas: aktivitas.summary,
    aktivitasSub: aktivitas.sub
  };
}

/** Cache tersimpan dipakai bila berbentuk objek (isi tiap hasil tetap divalidasi parser). */
export const isDailyStatusPayload = (v: unknown): v is DailyStatusPayload => isObject(v);

/** Simpan ke cache hanya bila minimal satu sumber utama berhasil. */
export const shouldCacheDailyStatus = (p: DailyStatusPayload): boolean =>
  Boolean(p.curugRes?.ok || p.seberangRes?.ok || p.divingRes?.ok || p.mancingRes?.ok || p.ojolRes?.ok || p.kebutuhanRes?.ok);
