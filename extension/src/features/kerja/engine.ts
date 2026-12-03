// KampungSebelah - Auto-Kerja Engine (logika murni, tanpa DOM/chrome)
// Perencana aksi Kantor (/api/kantor) & Kerja Malam (/api/kerja-malam), solver urusan, jadwal WIB,
// dan keputusan mode UI 3D. Semua data server diterima sebagai `unknown` dan divalidasi saat dibaca.

export const MIN_STEP_MS = 1200;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const EXCLUDED_PATHS: readonly string[] = ["/mancing", "/diving", "/berburu", "/airsoft"];

export type UnknownRecord = Record<string, unknown>;

export const isRecord = (v: unknown): v is UnknownRecord => typeof v === "object" && v !== null;
const asRecord = (v: unknown): UnknownRecord => (isRecord(v) ? v : {});
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** String tak kosong, atau undefined (untuk pola `nilai || cadangan`). */
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

export function isKerjaPage(pathname: unknown = ""): boolean {
  const p = String(pathname || "/").toLowerCase();
  return !EXCLUDED_PATHS.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

/** Unsigned 32-bit FNV-1a hash matching KampungSebelah client module 860242. */
export function fnv1a32(text: unknown): number {
  let value = 0x811c9dc5;
  const s = String(text ?? "");
  for (let i = 0; i < s.length; i++) {
    value ^= s.charCodeAt(i);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

/** Resolve deterministic choice indices for each step of a /api/kantor urusan. */
export function solveUrusanAnswers(urusan: unknown): Array<number | null> {
  if (!isRecord(urusan)) return [];
  const uid = String(urusan.id ?? "");
  return asArray(urusan.langkah).map((step, stepIdx) => {
    if (!isRecord(step)) return null;
    const choices = step.pilihan;
    const target = step.kunci;
    if (Array.isArray(choices) && target !== null && target !== undefined) {
      const targetNum = Number(target) >>> 0;
      for (let idx = 0; idx < choices.length; idx++) {
        if (fnv1a32(`${uid}:${stepIdx}:${idx}`) === targetNum) return idx;
      }
      return 0;
    }
    return null;
  });
}

/**
 * Compute required wait duration in ms before submitting urusan-selesai.
 * Matches client module 860242 E(langkah) + 500ms safety buffer (server expects +400ms).
 */
export function computeUrusanWaitMs(urusan: unknown, nowMs: number = Date.now()): number {
  if (!isRecord(urusan)) return 0;
  let totalMs = 0;
  for (const step of asArray(urusan.langkah)) {
    if (!isRecord(step)) continue;
    if (step.aksi === "proses") {
      const detik = Number(step.detik);
      totalMs += (Number.isFinite(detik) && detik > 0 ? detik : 2) * 800;
    }
    totalMs += MIN_STEP_MS;
  }
  const requiredMs = totalMs + 500;
  if (typeof urusan.mulai === "string" && urusan.mulai) {
    const startedMs = Date.parse(urusan.mulai);
    if (Number.isFinite(startedMs)) {
      const elapsedMs = Math.max(0, nowMs - startedMs);
      return Math.max(0, Math.min(requiredMs - elapsedMs, 20000));
    }
  }
  return Math.max(0, Math.min(requiredMs, 20000));
}

export interface Hhmm {
  hour: number;
  minute: number;
  totalMinutes: number;
}

export function parseHhmm(raw: unknown): Hhmm | null {
  if (typeof raw !== "string" || !raw.includes(":")) return null;
  const parts = raw.trim().split(":");
  if (parts.length < 2) return null;
  const h = Number.parseInt(parts[0] ?? "", 10);
  const m = Number.parseInt(parts[1] ?? "", 10);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return { hour: h, minute: m, totalMinutes: h * 60 + m };
}

export interface WibParts {
  baseMs: number;
  dateIso: string;
  hour: number;
  minute: number;
  second: number;
  totalMinutes: number;
  secondsOfDay: number;
}

export function getWibParts(serverNowRaw: unknown, fallbackMs: number = Date.now()): WibParts {
  const parsed = typeof serverNowRaw === "string" ? Date.parse(serverNowRaw) : Number(serverNowRaw);
  const baseMs = Number.isFinite(parsed) ? parsed : fallbackMs;
  const d = new Date(baseMs + WIB_OFFSET_MS);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  const second = d.getUTCSeconds();
  const pad = (n: number): string => String(n).padStart(2, "0");
  return {
    baseMs,
    dateIso: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    hour,
    minute,
    second,
    totalMinutes: hour * 60 + minute,
    secondsOfDay: hour * 3600 + minute * 60 + second
  };
}

export interface NextOpenOptions {
  forceTomorrow?: boolean;
  libur?: boolean;
  nowMs?: number;
}

/** Compute seconds until next office opening time in WIB based on `jam`. */
export function computeSecondsUntilNextOpen(jam: unknown, serverNowRaw: unknown, options: NextOpenOptions = {}): number | null {
  const forceTomorrow = Boolean(options.forceTomorrow);
  const libur = Boolean(options.libur);
  const wib = getWibParts(serverNowRaw, options.nowMs ?? Date.now());
  const jamRec = asRecord(jam);
  const openHm = parseHhmm(jamRec.from);
  const closeHm = parseHhmm(jamRec.to);

  if (!openHm) {
    if (forceTomorrow || libur) return Math.max(60, 86400 - wib.secondsOfDay + 5);
    return null;
  }

  const openSec = openHm.totalMinutes * 60;
  const closeSec = closeHm ? closeHm.totalMinutes * 60 : null;
  const nowSec = wib.secondsOfDay;

  if (forceTomorrow || libur) return Math.max(60, 86400 - nowSec + openSec);

  if (closeSec !== null && openSec < closeSec) {
    if (nowSec < openSec) return Math.max(10, openSec - nowSec);
    const ist = asRecord(jamRec.istirahat);
    const istFrom = parseHhmm(ist.from);
    const istTo = parseHhmm(ist.to);
    if (istFrom && istTo) {
      const istStart = istFrom.totalMinutes * 60;
      const istEnd = istTo.totalMinutes * 60;
      if (nowSec >= istStart && nowSec < istEnd) return Math.max(10, istEnd - nowSec);
    }
    if (nowSec >= closeSec) return Math.max(60, 86400 - nowSec + openSec);
    return null;
  }

  if (closeSec !== null && openSec > closeSec) {
    if (nowSec >= closeSec && nowSec < openSec) return Math.max(10, openSec - nowSec);
    return null;
  }
  return null;
}

export function getCurrentSesiEntry(sesi: unknown): UnknownRecord | null {
  if (!isRecord(sesi)) return null;
  if (sesi.ke === null || sesi.ke === undefined) return null;
  return asArray(sesi.jadwal).filter(isRecord).find((entry) => entry.ke === sesi.ke) ?? null;
}

export interface SesiSummary {
  enabled: boolean;
  /** Nomor sesi dari server (apa adanya; hanya ditampilkan & dibandingkan). */
  ke: unknown;
  jumlah: number;
  urusanReq: number;
  absenEnabled: boolean;
  absenSetelah: unknown;
  absenDone: number;
  beresCount: number;
  current: UnknownRecord | null;
  allDone: boolean;
}

export function summarizeSesi(sesi: unknown): SesiSummary {
  if (!isRecord(sesi)) {
    return {
      enabled: false,
      ke: null,
      jumlah: 0,
      urusanReq: 0,
      absenEnabled: false,
      absenSetelah: null,
      absenDone: 0,
      beresCount: 0,
      current: null,
      allDone: true
    };
  }
  const jadwal = asArray(sesi.jadwal).filter(isRecord);
  const jumlah = Math.max(1, Number(sesi.jumlah) || jadwal.length || 6);
  const absenDone = Math.min(jumlah, jadwal.filter((e) => Boolean(e.absen)).length);
  const rawBeres = sesi.beres !== null && sesi.beres !== undefined ? Number(sesi.beres) : jadwal.filter((e) => Boolean(e.beres)).length;
  const beresCount = Math.min(jumlah, Number.isFinite(rawBeres) ? rawBeres : 0);
  const absenEnabled = Boolean(sesi.absen);
  return {
    enabled: true,
    ke: sesi.ke ?? null,
    jumlah,
    urusanReq: Math.max(1, Number(sesi.urusan) || 3),
    absenEnabled,
    absenSetelah: sesi.absenSetelah ?? null,
    absenDone,
    beresCount,
    current: getCurrentSesiEntry(sesi),
    allDone: beresCount >= jumlah && (!absenEnabled || absenDone >= jumlah)
  };
}

export function sesiNeedsAbsen(sesi: unknown, curSesi: unknown = null): boolean {
  if (!isRecord(sesi) || !sesi.absen) return false;
  const entry = curSesi || getCurrentSesiEntry(sesi);
  if (!isRecord(entry)) return false;
  if (entry.baru || entry.absen || entry.beres) return false;
  const urusanReq = Math.max(1, Number(sesi.urusan) || 3);
  const absenSetelah = Math.min(Math.max(1, Number(sesi.absenSetelah) || 1), urusanReq);
  return (Number(entry.u) || 0) >= absenSetelah;
}

export function isHumanVerificationError(status: unknown, message: unknown = "", body: unknown = null): boolean {
  if (Number(status) === 428) return true;
  const rec = asRecord(body);
  const code = String(rec.code || asRecord(rec.error).code || "").toLowerCase();
  if (code.includes("cek") || code.includes("captcha") || code.includes("turnstile")) return true;
  const msg = String(message || rec.message || rec.error || "").toLowerCase();
  return /\b(428|captcha|turnstile|verifikasi|cek manusia|pilih angka|ketuk angka)\b/i.test(msg);
}

// ==========================================
// Konfigurasi (localStorage `ks_auto_kerja_settings_v1`)
// ==========================================

export interface KerjaConfig {
  walkInUi: boolean;
  autoUrusan: boolean;
  autoKejadian: boolean;
  autoBersama: boolean;
  autoSesiAbsen: boolean;
  stopWhenDone: boolean;
  autoWaitSchedule: boolean;
  /** Teks input target poin; kosong = target bawaan kantor. */
  customTargetPoin: string;
}

export type KerjaToggleKey = Exclude<keyof KerjaConfig, "customTargetPoin">;

export const KERJA_TOGGLE_KEYS: readonly KerjaToggleKey[] = [
  "walkInUi",
  "autoUrusan",
  "autoKejadian",
  "autoBersama",
  "autoSesiAbsen",
  "stopWhenDone",
  "autoWaitSchedule"
];

export const DEFAULT_KERJA_CONFIG: Readonly<KerjaConfig> = {
  walkInUi: true,
  autoUrusan: true,
  autoKejadian: true,
  autoBersama: true,
  autoSesiAbsen: true,
  stopWhenDone: true,
  autoWaitSchedule: true,
  customTargetPoin: ""
};

/** Konfigurasi tersimpan (sudah di-JSON.parse) digabung ke default; field rusak diabaikan. */
export function parseKerjaConfig(raw: unknown): KerjaConfig {
  const cfg: KerjaConfig = { ...DEFAULT_KERJA_CONFIG };
  if (!isRecord(raw)) return cfg;
  for (const key of KERJA_TOGGLE_KEYS) {
    const v = raw[key];
    if (typeof v === "boolean") cfg[key] = v;
  }
  const target = raw.customTargetPoin;
  if (typeof target === "string") cfg.customTargetPoin = target;
  else if (typeof target === "number" && Number.isFinite(target)) cfg.customTargetPoin = String(target);
  return cfg;
}

// ==========================================
// Perencana Kantor
// ==========================================

export interface KantorPlanOptions {
  nowMs?: number;
  customTargetPoin?: unknown;
  autoSesiAbsen?: boolean;
  autoBersama?: boolean;
  autoKejadian?: boolean;
  autoUrusan?: boolean;
  stopWhenDone?: boolean;
}

export interface KantorSummary {
  facility: string;
  profession: string;
  fase: string;
  lunas: number;
  perHari: number;
  menuju: number;
  perPaket: number;
  poin: number;
  targetPoin: number;
  paketDone: boolean;
  poinDone: boolean;
  sesi: SesiSummary;
  allDone: boolean;
}

export type KantorPlan =
  | { type: "no_job"; reason: string }
  | { type: "closed"; libur: boolean; reason: string; waitSec: number }
  | { type: "sesi_absen"; ke: unknown; summary: KantorSummary }
  | { type: "done_today"; waitSec: number; summary: KantorSummary }
  | { type: "wait_next_sesi"; ke: unknown; waitSec: number; summary: KantorSummary }
  /** `id`/`idx` diteruskan apa adanya ke server asalnya. */
  | { type: "bersama"; id: unknown; nama: string; waitMs: number; summary: KantorSummary }
  | { type: "kejadian"; idx: unknown; judul: string; waitMs: number; summary: KantorSummary }
  | { type: "urusan_finish"; urusan: UnknownRecord; answers: Array<number | null>; waitMs: number; summary: KantorSummary }
  | { type: "urusan_start"; summary: KantorSummary }
  | { type: "idle"; reason: string; summary: KantorSummary };

const inWindow = (item: UnknownRecord, nowMin: number): boolean =>
  typeof item.dari === "number" && typeof item.sampai === "number" && nowMin >= item.dari && nowMin < item.sampai;

/** Summarize kantor status and plan the next automated action cleanly. */
export function planNextKantorAction(kantor: unknown, options: KantorPlanOptions = {}): KantorPlan {
  if (!isRecord(kantor)) return { type: "no_job", reason: "Kamu belum punya pekerjaan kantor." };

  const jam = isRecord(kantor.jam) ? kantor.jam : null;
  const serverNow = kantor.sekarang;
  const nowMs = options.nowMs ?? Date.now();

  if (kantor.libur || !kantor.buka) {
    const isLibur = Boolean(kantor.libur);
    const waitSec = computeSecondsUntilNextOpen(jam, serverNow, { libur: isLibur, nowMs }) ?? 300;
    return {
      type: "closed",
      libur: isLibur,
      reason: str(kantor.alasan) ?? (isLibur ? "Hari libur kantor" : "Kantor sedang tutup"),
      waitSec
    };
  }

  const kerja = asRecord(kantor.kerja);
  const paket = asRecord(kantor.paket);
  const sesiInfo = summarizeSesi(kantor.sesi);
  const perHari = Math.max(0, Number(paket.perHari) || 3);
  const perPaket = Math.max(1, Number(paket.perPaket) || 5);
  const rawLunas = Math.max(0, Number(paket.lunas) || 0);
  const serverTarget = Math.max(1, Number(kerja.target) || 30);
  const parsedCustom = Number.parseInt(String(options.customTargetPoin), 10);
  const customTarget = Number.isInteger(parsedCustom) && parsedCustom >= 1 ? parsedCustom : null;
  const targetPoin = customTarget ?? serverTarget;
  const rawPoin = Math.max(0, Number(kerja.poin) || 0);

  const paketDone = !paket.berbayar || rawLunas >= perHari;
  const poinDone = customTarget !== null ? rawPoin >= customTarget : kerja.status === "tercapai" || rawPoin >= serverTarget;
  const sesiDone = sesiInfo.allDone;
  const allDone = paketDone && poinDone && sesiDone;

  const summary: KantorSummary = {
    facility: str(kantor.nama) ?? "Kantor",
    profession: str(asRecord(kantor.saya).profesi) ?? "",
    fase: str(kantor.fase) ?? "",
    lunas: Math.min(rawLunas, perHari),
    perHari,
    menuju: paketDone ? 0 : Math.min(Math.max(0, Number(paket.menuju) || 0), perPaket),
    perPaket,
    poin: rawPoin,
    targetPoin,
    paketDone,
    poinDone,
    sesi: sesiInfo,
    allDone
  };

  const autoSesiAbsen = options.autoSesiAbsen !== false;
  const autoBersama = options.autoBersama !== false;
  const autoKejadian = options.autoKejadian !== false;
  const autoUrusan = options.autoUrusan !== false;
  const stopWhenDone = options.stopWhenDone !== false;

  // 1. Sesi absen priority
  if (autoSesiAbsen && sesiNeedsAbsen(kantor.sesi, sesiInfo.current)) {
    return { type: "sesi_absen", ke: sesiInfo.ke, summary };
  }

  // 2. All daily targets met
  if (allDone && stopWhenDone) {
    const waitSec = computeSecondsUntilNextOpen(jam, serverNow, { forceTomorrow: true, nowMs }) ?? 3600;
    return { type: "done_today", waitSec, summary };
  }

  // 3. Poin & paket done, current sesi done, waiting for next sesi slot
  if (stopWhenDone && paketDone && poinDone && sesiInfo.enabled && sesiInfo.current?.beres && !sesiDone) {
    return { type: "wait_next_sesi", ke: sesiInfo.ke, waitSec: 180, summary };
  }

  const nowMin = getWibParts(serverNow, nowMs).totalMinutes;

  // 4. Active group activity (bersama)
  if (autoBersama) {
    for (const item of asArray(kantor.bersama)) {
      if (!isRecord(item) || item.ikut) continue;
      if (inWindow(item, nowMin)) {
        const baseDetik = Math.min(Math.max(1, Number(kantor.bersamaDetik) || 15), 16);
        return { type: "bersama", id: item.id, nama: str(item.nama) ?? "Kegiatan bersama", waitMs: Math.round(baseDetik * 1000), summary };
      }
    }
  }

  // 5. Active office incident (kejadian)
  if (autoKejadian) {
    for (const item of asArray(kantor.kejadian)) {
      if (!isRecord(item) || (item.oleh !== null && item.oleh !== undefined)) continue;
      if (inWindow(item, nowMin)) {
        const baseDetik = Math.min(Math.max(1, Number(item.detik) || 3), 6);
        return { type: "kejadian", idx: item.idx, judul: str(item.judul) ?? "Kejadian kantor", waitMs: Math.round(baseDetik * 1000), summary };
      }
    }
  }

  // 6. Active or new urusan
  if (autoUrusan) {
    const urusan = kantor.urusan;
    if (isRecord(urusan) && urusan.id) {
      return {
        type: "urusan_finish",
        urusan,
        answers: solveUrusanAnswers(urusan),
        waitMs: computeUrusanWaitMs(urusan, nowMs),
        summary
      };
    }
    return { type: "urusan_start", summary };
  }

  return { type: "idle", reason: "Semua aksi kerja dinonaktifkan.", summary };
}

// ==========================================
// Kerja Malam
// ==========================================

export type KerjaMalamPlan =
  | { type: "none"; reason: string }
  | { type: "bersih_selesai"; plotId: unknown; tangkap: number }
  | { type: "wait_bersih"; waitMs: number }
  | { type: "lampu"; key: unknown; remaining: number };

/** Plan next action for /api/kerja-malam (night shift lamps & ready cleaning chore). */
export function planNextKerjaMalamAction(status: unknown, nowMs: number = Date.now()): KerjaMalamPlan {
  if (!isRecord(status)) return { type: "none", reason: "Status kerja malam tidak tersedia." };
  const bersihku = status.bersihku;
  if (isRecord(bersihku) && bersihku.selesaiAt) {
    const doneMs = Date.parse(String(bersihku.selesaiAt));
    if (Number.isFinite(doneMs)) {
      if (doneMs <= nowMs) return { type: "bersih_selesai", plotId: bersihku.plotId || null, tangkap: 5 };
      return { type: "wait_bersih", waitMs: Math.max(2000, Math.min(doneMs - nowMs, 60000)) };
    }
  }
  if (status.enabled && status.buka && Array.isArray(status.lampuMati) && status.lampuMati.length > 0) {
    return { type: "lampu", key: status.lampuMati[0], remaining: status.lampuMati.length };
  }
  return { type: "none", reason: "Tidak ada tugas kerja malam aktif." };
}

/** Status kerja malam dianggap aktif (cabang cadangan saat bukan pekerja kantor). */
export function isKerjaMalamActive(data: unknown): data is UnknownRecord {
  return isRecord(data) && Boolean(data.enabled || asRecord(data.siang).enabled || data.bersihku);
}

export const countLampuMati = (malam: unknown): number => {
  const lampu = asRecord(malam).lampuMati;
  return Array.isArray(lampu) ? lampu.length : 0;
};

export function formatDurationShort(totalSeconds: unknown): string {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec} dtk`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins} mnt`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}j ${remMins}m` : `${hours}j`;
}

// ==========================================
// Mode UI 3D kantor
// ==========================================

/** Parse 0-based step index from kantor card text like "Tinjau berkas · langkah 3/4". */
export function parseKantorStepIndex(cardText: unknown): number | null {
  const match = String(cardText || "").match(/langkah\s+(\d+)\s*\/\s*(\d+)/i);
  if (!match) return null;
  const stepOneBased = Number.parseInt(match[1] ?? "", 10);
  if (!Number.isInteger(stepOneBased) || stepOneBased < 1) return null;
  return stepOneBased - 1;
}

/**
 * Resolve exact 0-based choice index for [data-testid="kantor-pilih"] buttons using live urusan kunci.
 * Returns null if liveUrusan doesn't match (caller should sync via detak before clicking — never guess).
 */
export function resolveUiChoiceIndex(liveUrusan: unknown, stepIdxHint: unknown, buttonLabels: unknown = []): number | null {
  if (!isRecord(liveUrusan) || !Array.isArray(liveUrusan.langkah)) return null;
  const labels = Array.isArray(buttonLabels) ? buttonLabels.map((s) => String(s ?? "").trim()) : [];
  const answers = solveUrusanAnswers(liveUrusan);
  const langkah: unknown[] = liveUrusan.langkah;

  const matchesLabels = (step: unknown): boolean => {
    if (!isRecord(step) || !Array.isArray(step.pilihan)) return false;
    if (labels.length === 0) return true;
    if (step.pilihan.length !== labels.length) return false;
    return step.pilihan.every((opt: unknown, i: number) => String(opt ?? "").trim() === labels[i]);
  };

  if (typeof stepIdxHint === "number" && Number.isInteger(stepIdxHint) && stepIdxHint >= 0 && stepIdxHint < langkah.length) {
    const ans = answers[stepIdxHint];
    if (matchesLabels(langkah[stepIdxHint]) && typeof ans === "number") return ans;
  }

  if (labels.length > 0) {
    for (let i = 0; i < langkah.length; i++) {
      const ans = answers[i];
      if (matchesLabels(langkah[i]) && typeof ans === "number") return ans;
    }
  }
  return null;
}

/**
 * Compute human-like randomized delay (ms) before clicking a 3D Kantor UI button.
 * Uses a two-sample (triangular-ish) distribution + occasional natural thinking pause.
 */
export const UI_CLICK_DELAY_RANGES: Readonly<Record<string, readonly [number, number]>> = {
  dismiss_tutorial: [900, 1600],
  click_kesana: [850, 1800],
  click_bersama: [1000, 2100],
  click_kejadian: [1000, 2100],
  click_aksi: [1100, 2300],
  click_tangani: [1100, 2200],
  click_pilih: [1600, 3200],
  click_absen: [1300, 2600],
  click_layani: [1500, 3400]
};

export function computeUiClickDelayMs(actionType: string, rng: () => number = Math.random): number {
  const [minMs, maxMs] = Object.prototype.hasOwnProperty.call(UI_CLICK_DELAY_RANGES, actionType)
    ? UI_CLICK_DELAY_RANGES[actionType] ?? [1000, 2000]
    : [1000, 2000];
  // Average of two uniforms feels more organic (clustered toward middle with smooth tails)
  const u = ((Number(rng()) || 0) + (Number(rng()) || 0)) / 2;
  const clampedU = Math.max(0, Math.min(1, u));
  let delay = Math.round(minMs + clampedU * (maxMs - minMs));
  // Occasional (~15%) slightly longer human "reading/hesitation" pause
  const pauseRoll = Number(rng()) || 0;
  if (pauseRoll < 0.15) delay += Math.round(600 + (Number(rng()) || 0) * 900);
  return delay;
}

/** Snapshot tombol UI kantor yang dibaca dari DOM game (lihat readKantorUiDom di content.ts). */
export interface KantorUiSnapshot {
  kantorOpen: boolean;
  hasTutorial?: boolean;
  hasProgressBar?: boolean;
  progressText?: string;
  isSaving?: boolean;
  stepIdx?: number | null;
  hasAbsenBtn?: boolean;
  hasTanganiBtn?: boolean;
  tanganiDisabled?: boolean;
  tanganiLabel?: string;
  hasKesanaBtn?: boolean;
  kesanaLabel?: string;
  hasAksiBtn?: boolean;
  aksiLabel?: string;
  pilihLabels?: string[];
  hasBersamaBtn?: boolean;
  bersamaLabel?: string;
  hasKejadianBtn?: boolean;
  kejadianLabel?: string;
  hasLayaniBtn?: boolean;
  layaniDisabled?: boolean;
  layaniLabel?: string;
}

export type KantorUiDecision =
  | { type: "not_open" }
  | { type: "dismiss_tutorial" }
  | { type: "wait_busy"; label: string }
  | { type: "click_absen" }
  | { type: "done_today"; waitSec: number; summary: KantorSummary }
  | { type: "wait_next_sesi"; ke: unknown; waitSec: number; summary: KantorSummary }
  | { type: "closed"; libur: boolean; reason: string; waitSec: number }
  | { type: "click_tangani"; label: string }
  | { type: "click_kesana"; stepKey: string; label: string }
  | { type: "click_aksi"; stepKey: string; label: string }
  | { type: "sync_urusan" }
  | { type: "click_pilih"; choiceIdx: number; choiceLabel: string; stepKey: string }
  | { type: "click_bersama"; stepKey: string; label: string }
  | { type: "click_kejadian"; stepKey: string; label: string }
  | { type: "click_layani"; label: string }
  | { type: "wait_idle"; label: string };

/**
 * Pure decision function for 3D Kantor UI mode ([data-testid="kantor"]).
 * Drives the game's real buttons so the 3D character visibly walks around the office.
 */
export function decideKantorUiAction(
  ui: KantorUiSnapshot | null,
  liveUrusan: unknown = null,
  config: KantorPlanOptions = {},
  lastKantor: unknown = null
): KantorUiDecision {
  if (!ui || !ui.kantorOpen) return { type: "not_open" };
  if (ui.hasTutorial) return { type: "dismiss_tutorial" };
  if (ui.hasProgressBar || ui.isSaving) return { type: "wait_busy", label: ui.progressText || "Memproses..." };

  const autoSesiAbsen = config.autoSesiAbsen !== false;
  const autoKejadian = config.autoKejadian !== false;
  const autoBersama = config.autoBersama !== false;
  const autoUrusan = config.autoUrusan !== false;
  const stopWhenDone = config.stopWhenDone !== false;

  if (autoSesiAbsen && ui.hasAbsenBtn) return { type: "click_absen" };

  // Check daily completion only when not mid-urusan / mid-kejadian
  const pilihLabels = ui.pilihLabels ?? [];
  const inActiveTask = Boolean(ui.hasTanganiBtn || ui.hasKesanaBtn || ui.hasAksiBtn || pilihLabels.length > 0);
  if (!inActiveTask && lastKantor && stopWhenDone) {
    const apiPlan = planNextKantorAction(lastKantor, config);
    if (apiPlan.type === "done_today") return { type: "done_today", waitSec: apiPlan.waitSec, summary: apiPlan.summary };
    if (apiPlan.type === "wait_next_sesi") {
      return { type: "wait_next_sesi", ke: apiPlan.ke, waitSec: apiPlan.waitSec, summary: apiPlan.summary };
    }
    if (apiPlan.type === "closed") return { type: "closed", libur: apiPlan.libur, reason: apiPlan.reason, waitSec: apiPlan.waitSec };
  }

  if (autoKejadian && ui.hasTanganiBtn && !ui.tanganiDisabled) {
    return { type: "click_tangani", label: ui.tanganiLabel || "Tangani kejadian" };
  }

  const stepTag = ui.stepIdx ?? "?";
  if (autoUrusan) {
    if (ui.hasKesanaBtn) {
      return { type: "click_kesana", stepKey: `${stepTag}:${ui.kesanaLabel || ""}`, label: ui.kesanaLabel || "Berjalan ke tujuan" };
    }
    if (ui.hasAksiBtn) {
      return { type: "click_aksi", stepKey: `${stepTag}:${ui.aksiLabel || ""}`, label: ui.aksiLabel || "Lakukan aksi" };
    }
    if (pilihLabels.length > 0) {
      const choiceIdx = resolveUiChoiceIndex(liveUrusan, ui.stepIdx, pilihLabels);
      if (choiceIdx === null) return { type: "sync_urusan" };
      return {
        type: "click_pilih",
        choiceIdx,
        choiceLabel: pilihLabels[choiceIdx] || `#${choiceIdx + 1}`,
        stepKey: `${stepTag}:pilih:${choiceIdx}`
      };
    }
  }

  if (autoBersama && ui.hasBersamaBtn) {
    return { type: "click_bersama", stepKey: `bersama:${ui.bersamaLabel || ""}`, label: ui.bersamaLabel || "Kegiatan bersama" };
  }
  if (autoKejadian && ui.hasKejadianBtn) {
    return { type: "click_kejadian", stepKey: `kejadian:${ui.kejadianLabel || ""}`, label: ui.kejadianLabel || "Kejadian kantor" };
  }
  if (autoUrusan && ui.hasLayaniBtn && !ui.layaniDisabled) {
    return { type: "click_layani", label: ui.layaniLabel || "Layani urusan" };
  }
  return { type: "wait_idle", label: ui.layaniDisabled ? ui.layaniLabel || "Menunggu jeda..." : "Menunggu UI kantor..." };
}

// ==========================================
// Event pasif `ks_kantor_api_event` (dari game-bridge/page.ts)
// ==========================================

export interface KantorApiEvent {
  action: string;
  status: number;
  ok: boolean;
  /** Body JSON respons /api/kantor; objek tetapi isinya tetap tidak tepercaya. */
  data: UnknownRecord | null;
}

/** Validasi `detail` CustomEvent (bisa dipalsukan skrip halaman) menjadi bentuk yang dikenal. */
export function parseKantorApiEvent(detail: unknown): KantorApiEvent | null {
  if (!isRecord(detail)) return null;
  return {
    action: typeof detail.action === "string" ? detail.action : "",
    status: typeof detail.status === "number" ? detail.status : 0,
    ok: detail.ok === true,
    data: isRecord(detail.data) ? detail.data : null
  };
}

/** Teks log hasil urusan-selesai dari respons server (paket lunas / poin / sesi baru). */
export interface UrusanResultLog {
  urusanDone: boolean;
  poin: number;
  paketRewardMilli: number | null;
  paketNomor: unknown;
  sesiBaru: { ke: unknown; bonusMilli: number } | null;
}

export function readUrusanResult(data: unknown): UrusanResultLog {
  const rec = asRecord(data);
  const paket = isRecord(rec.paket) ? rec.paket : null;
  const sesi = asRecord(rec.sesi);
  return {
    urusanDone: Boolean(rec.ok),
    poin: Number(rec.poin) || 0,
    paketRewardMilli: paket ? Number(paket.rewardMilli) || 0 : null,
    paketNomor: paket?.nomor,
    sesiBaru: sesi.baru ? { ke: sesi.ke, bonusMilli: Number(sesi.bonusMilli) || 0 } : null
  };
}

export const formatKoin = (milli: number): string => (milli / 1000).toFixed(2);
export const bonusText = (bonusMilli: number): string => (bonusMilli > 0 ? ` (+${formatKoin(bonusMilli)} koin ditabung)` : "");

// ==========================================
// Posisi HUD tersimpan (`ks_auto_kerja_hud_pos`)
// ==========================================

export interface HudViewport {
  width: number;
  height: number;
}

/** Posisi tersimpan dipulihkan: kiri ke [8, lebar-60], atas ke [8, tinggi-60]. */
export function clampRestoredHudPos(left: number, top: number, view: HudViewport): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(view.width - 60, left)),
    top: Math.max(8, Math.min(view.height - 60, top))
  };
}

/** Posisi saat digeser: kiri ke [8, lebar-60], atas ke [8, tinggi-40] (sebagian header tetap terlihat). */
export function clampDraggedHudPos(left: number, top: number, view: HudViewport): { left: number; top: number } {
  return {
    left: Math.max(8, Math.min(view.width - 60, left)),
    top: Math.max(8, Math.min(view.height - 40, top))
  };
}

// =========================================================================
// Pemecah SVG Polyline Captcha (428 CEK_MANUSIA) memakai Bank Angka server
// =========================================================================

export type Point2D = [number, number];
export type GlyphStroke = Point2D[];
export type GlyphShape = GlyphStroke[];
export type BankTemplates = Record<string, GlyphShape[]>;

const SHAPE_MATCH_THRESHOLD = 0.16;

/** Ambil kunci verifikasi CEK_MANUSIA dari payload error 428, atau null bila bukan / Turnstile-only. */
export function extractCekManusiaKunci(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const err = isRecord(body.error) ? body.error : null;
  if (!err || err.code !== "CEK_MANUSIA") return null;
  const cek = isRecord(err.cek) ? err.cek : null;
  const kunci = typeof cek?.kunci === "string" ? cek.kunci.trim() : "";
  return kunci ? kunci : null;
}

function resampleStroke(points: Point2D[], count = 24): Point2D[] {
  if (points.length < 2) {
    const pt: Point2D = points[0] ?? [0, 0];
    return Array.from({ length: count }, () => [pt[0], pt[1]] as Point2D);
  }
  const lengths: number[] = [0];
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const prev = lengths[lengths.length - 1] ?? 0;
    if (p1 && p2) lengths.push(prev + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]));
  }
  const total = lengths[lengths.length - 1] || 1;
  const out: Point2D[] = [];
  for (let step = 0; step < count; step++) {
    const target = (total * step) / (count - 1);
    let idx = points.length - 2;
    for (let i = 0; i < lengths.length - 1; i++) {
      const l0 = lengths[i] ?? 0;
      const l1 = lengths[i + 1] ?? 0;
      if (l0 <= target && target <= l1) {
        idx = i;
        break;
      }
    }
    const lIdx = lengths[idx] ?? 0;
    const lNext = lengths[idx + 1] ?? lIdx;
    const span = lNext - lIdx || 1;
    const ratio = Math.min(1, Math.max(0, (target - lIdx) / span));
    const p1 = points[idx] ?? [0, 0];
    const p2 = points[idx + 1] ?? p1;
    out.push([p1[0] + (p2[0] - p1[0]) * ratio, p1[1] + (p2[1] - p1[1]) * ratio]);
  }
  return out;
}

/** Normalisasi glyph ke kotak [0..1] dan resample tiap stroke. */
export function normalizeGlyph(glyph: GlyphShape): GlyphShape {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const stroke of glyph) {
    for (const [x, y] of stroke) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) return [];
  const width = maxX - minX || 1;
  const height = maxY - minY || 1;
  return glyph.map((stroke) =>
    resampleStroke(stroke.map(([x, y]) => [(x - minX) / width, (y - minY) / height] as Point2D))
  );
}

function strokeDistance(a: Point2D[], b: Point2D[]): number {
  const count = a.length;
  if (b.length !== count || count === 0) return 1;
  let best = 1;
  const b0 = b[0];
  const bLast = b[count - 1];
  const isClosed = Boolean(b0 && bLast && Math.hypot(b0[0] - bLast[0], b0[1] - bLast[1]) < 0.15);
  const reversed = [...b].reverse();
  const candidates = [b, reversed];
  if (isClosed) {
    for (const cand of candidates) {
      for (let shift = 0; shift < count; shift++) {
        let sum = 0;
        for (let i = 0; i < count; i++) {
          const p1 = a[i];
          const p2 = cand[(i + shift) % count];
          if (p1 && p2) sum += Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
        }
        const cost = sum / count;
        if (cost < best) best = cost;
      }
    }
  } else {
    for (const cand of candidates) {
      let sum = 0;
      for (let i = 0; i < count; i++) {
        const p1 = a[i];
        const p2 = cand[i];
        if (p1 && p2) sum += Math.hypot(p1[0] - p2[0], p1[1] - p2[1]);
      }
      const cost = sum / count;
      if (cost < best) best = cost;
    }
  }
  return best;
}

/** Hitung jarak bentuk antara dua glyph ternormalisasi (greedy minimum stroke matching). */
export function shapeDistance(a: GlyphShape, b: GlyphShape): number {
  if (a.length !== b.length || a.length === 0) return 1;
  const remaining = [...b];
  let total = 0;
  for (const stroke of a) {
    let bestCost = Infinity;
    let bestIdx = 0;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      if (!cand) continue;
      const cost = Math.min(strokeDistance(stroke, cand), strokeDistance(cand, stroke));
      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }
    total += bestCost / 2;
    remaining.splice(bestIdx, 1);
  }
  return total / a.length;
}

/** Ekstrak daftar glyph (tiap glyph = array stroke) dari SVG polyline captcha. */
export function extractPolylineGlyphs(svgText: string): GlyphShape[] {
  const polys: GlyphStroke[] = [];
  const polyRe = /<polyline\b[^>]*\bpoints="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = polyRe.exec(svgText)) !== null) {
    const rawPoints = m[1] ?? "";
    const pts: Point2D[] = [];
    const ptRe = /(-?[\d.]+),(-?[\d.]+)/g;
    let pm: RegExpExecArray | null;
    while ((pm = ptRe.exec(rawPoints)) !== null) {
      const x = Number(pm[1]);
      const y = Number(pm[2]);
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
    }
    if (pts.length > 0) polys.push(pts);
  }
  if (polys.length === 0) return [];
  const minXOf = (pts: GlyphStroke): number => Math.min(...pts.map(([x]) => x));
  polys.sort((a, b) => minXOf(a) - minXOf(b));
  const glyphs: GlyphShape[] = [];
  let maxXSoFar = -Infinity;
  for (const pts of polys) {
    const left = minXOf(pts);
    const lastGlyph = glyphs[glyphs.length - 1];
    if (lastGlyph && left - maxXSoFar <= 14) {
      lastGlyph.push(pts);
    } else {
      glyphs.push([pts]);
    }
    for (const [x] of pts) {
      if (x > maxXSoFar) maxXSoFar = x;
    }
  }
  return glyphs;
}

function isClosedGlyph(normGlyph: GlyphShape): boolean {
  const firstStroke = normGlyph[0];
  if (!firstStroke || firstStroke.length === 0) return true;
  const first = firstStroke[0];
  const last = firstStroke[firstStroke.length - 1];
  if (!first || !last) return true;
  return Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.15;
}

/** Pecahkan captcha polyline SVG memakai bank angka dari server. Null bila gagal / tidak dikenali. */
export function solvePolylineCaptcha(svgText: string, templates: BankTemplates | null | undefined): string | null {
  if (!templates) return null;
  const glyphs = extractPolylineGlyphs(svgText);
  if (glyphs.length === 0) return null;

  let result = "";
  for (const glyph of glyphs) {
    const norm = normalizeGlyph(glyph);
    const closed = isClosedGlyph(norm);
    let bestDigit: string | null = null;
    let bestCost = SHAPE_MATCH_THRESHOLD;

    for (const [digit, variants] of Object.entries(templates)) {
      if (digit === "0" && !closed) continue;
      for (const variant of variants) {
        const cost = shapeDistance(norm, normalizeGlyph(variant));
        if (cost < bestCost) {
          bestCost = cost;
          bestDigit = digit;
        }
      }
    }

    const onlyStroke = glyph.length === 1 ? glyph[0] : undefined;
    if (bestDigit === null && onlyStroke) {
      const xs = onlyStroke.map(([x]) => x);
      const ys = onlyStroke.map(([, y]) => y);
      const width = Math.max(...xs) - Math.min(...xs);
      const height = Math.max(...ys) - Math.min(...ys) || 1;
      if (width / height < 0.5) bestDigit = "1";
    }

    if (bestDigit === null) return null;
    result += bestDigit;
  }
  return /^\d{2}$/.test(result) ? result : null;
}
