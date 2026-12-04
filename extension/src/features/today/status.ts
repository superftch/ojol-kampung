// Status harian ("Today"): pembaca respons API game (tak tepercaya, divalidasi per kolom), jam reset WIB, Jam
// Angker TPU, dan teks/tone baris status. Tanpa DOM/chrome. R7A.2: dipindah dari popup ke workspace Overview
// (./view.ts menulis hasilnya ke elemen). Teks English-first (docs/CONTENT-GUIDELINES.md); nama game dipertahankan.
import { AUTH_LABEL, MESSAGE } from "../../shared/ui-text.ts";
import { formatLogTime, UNKNOWN } from "../../shared/format.ts";
import { NEED_META } from "../kebutuhan/engine.ts";

/** Label status singkat bersama untuk kartu "Today". */
export const STATUS_TEXT = {
  signInRequired: AUTH_LABEL.signInRequired,
  couldntLoad: "Couldn't load"
} as const;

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
  return { totalMinutes, remainText: hours > 0 ? `${hours}h ${mins}m` : `${mins}m` };
}

const msIntoWibDay = (nowMs: number): number => {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return (((safeNow + WIB_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS;
};

export function formatWibResetCountdown(nowMs: number = Date.now()) {
  const { totalMinutes, remainText } = formatDurationHm(DAY_MS - msIntoWibDay(nowMs));
  return { resetLabel: "00:00 WIB", remainText, totalMinutes, text: `Resets 00:00 WIB (${remainText})` };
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
    label: active ? `Active · ${remainText} left` : `Starts in ${remainText}`,
    sub: active ? "Jam Angker in progress · 23:00–03:00 WIB" : "Jam Angker: 23:00–03:00 WIB"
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

/** Kolom lama tingkat atas (respons lama) yang masih dibaca bila `needs[]` tidak ada. */
const KEBUTUHAN_LABELS: Record<string, string> = { energi: "Energi", lapar: "Lapar", haus: "Haus", kebersihan: "Kebersihan" };
/** Nama kebutuhan = label game yang sama dengan HUD Kebutuhan (`NEED_META`), lalu kolom lama. */
const needLabel = (key: string): string =>
  (Object.hasOwn(NEED_META, key) ? NEED_META[key as keyof typeof NEED_META].label : undefined) ?? KEBUTUHAN_LABELS[key] ?? key;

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
    minLabel: minKey ? needLabel(minKey) : null,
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

/**
 * GET JSON dari origin www lalu tanpa www; 401/403 ditandai authError. R7A.2: `origins` = origin halaman game saat
 * dipanggil dari content script (permintaan same-origin dengan sesi browser yang sama).
 */
export async function fetchKampungJson(
  path: string,
  fetchFn: FetchFn | null = typeof fetch === "function" ? fetch.bind(globalThis) : null,
  origins: readonly string[] = KAMPUNG_ORIGINS
): Promise<FetchResult> {
  if (!fetchFn) return { ok: false, status: 0, authError: false, data: null };
  let lastResult: FetchResult = { ok: false, status: 0, authError: false, data: null };
  for (const origin of origins) {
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
  if (!parsed) return UNKNOWN;
  // ui-text-allow: nama hewan game
  return `Babi hutan ${parsed.babiHutan !== null ? parsed.babiHutan : UNKNOWN} · Celeng ${parsed.celeng !== null ? parsed.celeng : UNKNOWN}`;
}

/** Satu baris kartu "Today": nilai bertone + keterangan. */
export interface StatusRow { line: StatusLine; sub: string }

/** Baris saat sumbernya gagal dimuat: bedakan sign-in vs gagal muat. */
const unavailableRow = (res: Partial<FetchResult> | null | undefined, what: string): StatusRow =>
  res?.authError
    ? { line: { text: STATUS_TEXT.signInRequired, tone: "empty" }, sub: "Open KampungSebelah and sign in." }
    : { line: { text: STATUS_TEXT.couldntLoad, tone: "empty" }, sub: `${what} status unavailable. Try again.` };

/** Ojol: perlu perhatian bila bensin atau kondisi kendaraan ≤ 25%. */
export function describeOjol(p: DailyStatusPayload): StatusRow {
  const ojol = parseOjolStatus(okData(p.ojolRes));
  if (!ojol) return unavailableRow(p.ojolRes, "Ojol");
  if (!ojol.mitra) return { line: { text: "Not a partner yet", tone: "empty" }, sub: "Join as a driver in Ojol." };
  const bits: string[] = [];
  if (ojol.bensin !== null) bits.push(`Fuel ${Math.round(ojol.bensin)}%`);
  if (ojol.kendaraan !== null) bits.push(`Vehicle ${Math.round(ojol.kendaraan)}%`);
  if (ojol.narikMenit !== null && ojol.narikMaksMenit) bits.push(`Driving ${Math.round(ojol.narikMenit)}/${Math.round(ojol.narikMaksMenit)}m`);
  const lowFuel = ojol.bensin !== null && ojol.bensin <= 25;
  const lowVehicle = ojol.kendaraan !== null && ojol.kendaraan <= 25;
  const line: StatusLine = lowFuel || lowVehicle
    ? { text: lowFuel && lowVehicle ? "Needs fuel and service" : lowFuel ? "Needs fuel" : "Needs service", tone: "warn" }
    : { text: ojol.trip ? "On a trip" : "Ready", tone: "ok" };
  return { line, sub: bits.join(" · ") };
}

/** Kebutuhan: perlu perhatian bila kebutuhan terendah ≤ 30% atau bau. */
export function describeKebutuhan(p: DailyStatusPayload): StatusRow {
  const keb = parseKebutuhanStatus(okData(p.kebutuhanRes));
  if (!keb) return unavailableRow(p.kebutuhanRes, "Kebutuhan");
  if (keb.asleep) return { line: { text: "Asleep", tone: "empty" }, sub: "" };
  if (keb.minVal === null) return { line: { text: "No data", tone: "empty" }, sub: "" };
  const label = keb.minLabel || "Kebutuhan";
  const low = keb.minVal <= 30 || keb.bau;
  return low
    ? { line: { text: `${label} ${keb.minVal}%`, tone: "warn" }, sub: keb.bau ? "Smelly · Shower soon." : `Lowest need: ${label}` }
    : { line: { text: `Lowest ${keb.minVal}%`, tone: "ok" }, sub: `Lowest need: ${label}` };
}

/** Kerja Malam: buka/tutup dan lampu mati. Tidak tampil bila fitur tidak aktif di server. */
export function describeKerjaMalam(p: DailyStatusPayload): StatusRow | null {
  const malam = parseKerjaMalamStatus(okData(p.kerjaMalamRes));
  // Respons OK tanpa data Kerja Malam = fitur tidak aktif (baris disembunyikan), bukan galat.
  if (!malam) return p.kerjaMalamRes && !p.kerjaMalamRes.ok ? unavailableRow(p.kerjaMalamRes, "Kerja Malam") : null;
  if (!malam.enabled) return null;
  if (!malam.buka) return { line: { text: "Closed", tone: "empty" }, sub: "Kerja Malam is closed now." };
  const out = malam.lampuMati;
  return {
    line: { text: "Open", tone: "ok" },
    sub: out > 0 ? `${out} ${out === 1 ? "light" : "lights"} out` : "All lights on"
  };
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
  ojol: StatusRow;
  kebutuhan: StatusRow;
  /** null = Kerja Malam tidak aktif; baris disembunyikan. */
  kerja: StatusRow | null;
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
    berburuJatah = { text: `Hunted today: ${sample.hariIni}/${sample.perHari}`, tone: sisa > 0 ? "ok" : "empty" };
  } else {
    const authOnlyFail = Boolean(p.curugRes?.authError || p.seberangRes?.authError) && !curug && !seberang;
    berburuJatah = { text: authOnlyFail ? STATUS_TEXT.signInRequired : STATUS_TEXT.couldntLoad, tone: "empty" };
  }

  const reset = formatWibResetCountdown(nowMs + offset);
  let mutiaraSub = `Daily sea quota · Resets ${reset.resetLabel}`;
  if (diving) {
    const parts: string[] = [];
    if (diving.langkaPerHari > 0) parts.push(`${diving.langkaPerHari} rare/day`);
    if (diving.dipegang > 0) parts.push(`Held: ${diving.dipegang}`);
    parts.push(`Resets ${reset.resetLabel}`);
    mutiaraSub = parts.join(" · ");
  }

  return {
    serverClockOffsetMs,
    berburuJatah,
    berburuCurug: formatForestCounts(curug),
    berburuSeberang: formatForestCounts(seberang),
    mutiara: diving
      ? { text: `${diving.tersedia}/${diving.perHari} available`, tone: diving.tersedia > 0 ? "ok" : "empty" }
      : { text: p.divingRes?.authError ? STATUS_TEXT.signInRequired : STATUS_TEXT.couldntLoad, tone: "empty" },
    mutiaraSub,
    mancing: mancing
      ? { text: `Sales left: ${mancing.sisaJual}/${mancing.jualMaks}`, tone: mancing.sisaJual > 0 ? "ok" : "empty" }
      : { text: p.mancingRes?.authError ? STATUS_TEXT.signInRequired : STATUS_TEXT.couldntLoad, tone: "empty" },
    mancingSub: mancing ? `Tas: ${mancing.tasIkan}/${mancing.tasMaks} · ${mancing.sisaTas} slots free` : `Tas: ${UNKNOWN}`,
    ojol: describeOjol(p),
    kebutuhan: describeKebutuhan(p),
    kerja: describeKerjaMalam(p)
  };
}

/** Cache tersimpan dipakai bila berbentuk objek (isi tiap hasil tetap divalidasi parser). */
export const isDailyStatusPayload = (v: unknown): v is DailyStatusPayload => isObject(v);

/** Simpan ke cache hanya bila minimal satu sumber utama berhasil. */
export const shouldCacheDailyStatus = (p: DailyStatusPayload): boolean =>
  Boolean(p.curugRes?.ok || p.seberangRes?.ok || p.divingRes?.ok || p.mancingRes?.ok || p.ojolRes?.ok || p.kebutuhanRes?.ok);

// ---- R7A.2: status muat (workspace Overview) ----

/** Waktu segar status harian: Overview yang dibuka lagi dalam rentang ini memakai cache tanpa GET baru. */
export const DAILY_STATUS_FRESH_MS = 60_000;

const STATUS_KEYS = Object.keys(DAILY_STATUS_PATHS) as Array<keyof typeof DAILY_STATUS_PATHS>;

/** Ada minimal satu sumber yang berhasil (data layak tampil). */
export const hasDailyData = (p: DailyStatusPayload | null | undefined): boolean => Boolean(p) && STATUS_KEYS.some((k) => p![k]?.ok);

export interface MergedDailyStatus {
  payload: DailyStatusPayload;
  /** Sebagian/semua nilai berasal dari muatan sebelumnya karena penyegaran gagal. */
  stale: boolean;
  /** Penyegaran ditolak (401/403) dan tidak ada sumber yang berhasil. */
  signedOut: boolean;
  /** Waktu data tertua yang masih tampil (untuk "Showing data from …"). */
  shownFrom: number | null;
}

/**
 * Gabungkan hasil penyegaran dengan muatan sebelumnya per sumber: sumber yang gagal mempertahankan data terakhir
 * yang berhasil (ditandai basi), bukan menghapusnya. Tidak pernah mengarang data.
 */
export function mergeDailyStatus(prev: DailyStatusPayload | null | undefined, next: DailyStatusPayload): MergedDailyStatus {
  const out: DailyStatusPayload = { fetchedAt: next.fetchedAt };
  let stale = false;
  for (const key of STATUS_KEYS) {
    const n = next[key];
    const p = prev?.[key];
    if (n?.ok) out[key] = n;
    else if (p?.ok) { out[key] = p; stale = true; }
    else out[key] = n ?? null;
  }
  const anyOk = STATUS_KEYS.some((k) => next[k]?.ok);
  const anyAuth = STATUS_KEYS.some((k) => next[k]?.authError);
  const shownFrom = stale ? prev?.fetchedAt ?? null : next.fetchedAt ?? null;
  return { payload: out, stale, signedOut: anyAuth && !anyOk, shownFrom };
}

export interface TodayLoadState {
  loading: boolean;
  /** Penyegaran terakhir gagal total dan tidak ada data. */
  failed: boolean;
  signedOut: boolean;
  stale: boolean;
  hasData: boolean;
  shownFrom: number | null;
}

export const TODAY_TEXT = {
  title: "Today",
  refresh: "Refresh today's status",
  loading: "Loading today's status…",
  failed: "Couldn't load today's status. Press Refresh to try again.",
  signedOutWithData: (time: string): string => `You're signed out of KampungSebelah. Showing data from ${time}. Sign in, then press Refresh.`,
  stale: (time: string): string => `Couldn't refresh everything. Showing data from ${time}.`
} as const;

/** Pemberitahuan status muat (loading / signed out / basi / gagal); "" = data segar. */
export function describeTodayLoad(s: TodayLoadState): { text: string; tone: "" | "warn" | "fail" } {
  const time = s.shownFrom !== null ? formatLogTime(s.shownFrom).slice(0, 5) : UNKNOWN;
  if (s.signedOut) return s.hasData ? { text: TODAY_TEXT.signedOutWithData(time), tone: "warn" } : { text: MESSAGE.signedOut, tone: "warn" };
  if (!s.hasData) {
    if (s.loading) return { text: TODAY_TEXT.loading, tone: "" };
    if (s.failed) return { text: TODAY_TEXT.failed, tone: "fail" };
    return { text: TODAY_TEXT.loading, tone: "" };
  }
  if (s.stale) return { text: TODAY_TEXT.stale(time), tone: "warn" };
  return { text: "", tone: "" };
}

export const STATUS_ITEMS = ["berburu", "mutiara", "mancing", "tpu", "ojol", "kebutuhan", "kerja"] as const;
export type StatusItem = (typeof STATUS_ITEMS)[number];

/**
 * Urutan baris "Today": yang perlu perhatian dulu (tone "warn": bensin/kebutuhan rendah), lalu yang masih bisa
 * dikerjakan hari ini (tone "ok": jatah tersisa, Jam Angker aktif), lalu sisanya dalam urutan bawaan. Stabil.
 */
export function orderStatusItems(tones: Partial<Record<StatusItem, StatusLine["tone"]>>): StatusItem[] {
  const rank = (id: StatusItem): number => (tones[id] === "warn" ? 0 : tones[id] === "ok" ? 1 : 2);
  return [...STATUS_ITEMS].sort((a, b) => rank(a) - rank(b));
}
