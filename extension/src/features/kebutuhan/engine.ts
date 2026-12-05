// KampungSebelah - Kebutuhan (logika murni, tanpa DOM/chrome)
// Auto kebutuhan hanya punya satu otak: worker server (ojol.jnck.pl). Extension menampilkan state server,
// mengubah setelan yang sama dengan dashboard web, dan, selama tab game terbuka, menjadi jalur request
// game worker (relay). Modul ini: metadata kebutuhan dan parser state server (tidak tepercaya).

export type CharacterNeed = "makan" | "kesehatan" | "fisik" | "rekreasi" | "kebersihan" | "wc" | "penampilan" | "rumah";
export type OjolNeed = "bensin" | "kendaraan" | "kuota";
export type NeedKey = CharacterNeed | OjolNeed;

/** Toggle Auto di panel: kebutuhan karakter + Auto Listrik (token PLN rumah), kunci sama dengan auto-settings server. */
export type AutoToggle = CharacterNeed | "listrik" | OjolNeed;

/** Fitur web yang punya setelan "tetap jalan saat game ditutup" (kunci sama dengan keep-running.json server). */
export type KeepRunningTarget = "kebutuhan" | "ojol";

export const CHARACTER_NEEDS: readonly CharacterNeed[] = [
  "makan",
  "kesehatan",
  "fisik",
  "rekreasi",
  "kebersihan",
  "wc",
  "penampilan",
  "rumah"
];
export const OJOL_NEEDS: readonly OjolNeed[] = ["bensin", "kendaraan", "kuota"];
export const ALL_NEEDS: readonly NeedKey[] = [...CHARACTER_NEEDS, ...OJOL_NEEDS];

export interface NeedMeta {
  readonly label: string;
  readonly group: "karakter" | "ojol";
}

export const NEED_META: Readonly<Record<NeedKey, NeedMeta>> = {
  makan: { label: "Makan", group: "karakter" },
  kesehatan: { label: "Kesehatan", group: "karakter" },
  fisik: { label: "Fisik", group: "karakter" },
  rekreasi: { label: "Rekreasi", group: "karakter" },
  kebersihan: { label: "Kebersihan", group: "karakter" },
  wc: { label: "WC", group: "karakter" },
  penampilan: { label: "Penampilan", group: "karakter" },
  rumah: { label: "Rumah", group: "karakter" },
  bensin: { label: "Bensin", group: "ojol" },
  kendaraan: { label: "Mesin", group: "ojol" },
  kuota: { label: "Kuota HP", group: "ojol" }
};

/** Ambang tampilan bar kendaraan (diisi Auto Ojol server, bukan Kebutuhan). */
export const VEHICLE_DISPLAY_THRESHOLDS: Readonly<Record<OjolNeed, number>> = { bensin: 30, kendaraan: 40, kuota: 40 };

const hasOwn = (obj: object, key: string): boolean => Object.prototype.hasOwnProperty.call(obj, key);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const percent = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null);

export const isOjolNeed = (v: unknown): v is OjolNeed => typeof v === "string" && (OJOL_NEEDS as readonly string[]).includes(v);
export const isCharacterNeed = (v: unknown): v is CharacterNeed =>
  typeof v === "string" && (CHARACTER_NEEDS as readonly string[]).includes(v);

/** Tingkat meter HUD untuk nilai (sudah dijepit 0..100) terhadap ambang. */
export function meterLevel(clamped: number, threshold: number): "crit" | "warn" | "ok" {
  return clamped <= threshold ? "crit" : clamped <= threshold + 15 ? "warn" : "ok";
}

// ==========================================
// State server (`POST /api/extension/kebutuhan/state|control`)
// ==========================================

/** Di mana auto kebutuhan sedang dijalankan: tab game browser ini (relay), server, atau tidak berjalan. */
export type KebutuhanExecutor = "browser" | "server" | "off";
export type KebutuhanWorker = "running" | "starting" | "stopped";

export interface KebutuhanRemoteState {
  accountName: string;
  worker: KebutuhanWorker;
  executor: KebutuhanExecutor;
  /** Setidaknya satu kebutuhan karakter ON (setelan akun yang sama dengan dashboard web). */
  enabled: boolean;
  flags: Record<CharacterNeed, boolean>;
  /** Auto Listrik (beli token PLN rumah); tidak memengaruhi `enabled`. */
  listrik: boolean;
  /** Toggle kebutuhan Ojol sendiri (Bensin/Mesin/Kuota), kunci sama dengan web. */
  vehicleFlags: Record<OjolNeed, boolean>;
  /** Auto Ojol web menyala: kebutuhan Ojol dipaksa. Diubah lewat aksi `ojol`. */
  ojolForced: boolean;
  /** "Tetap jalan saat game ditutup" per fitur web; default true (server tetap berjalan tanpa tab game). */
  keepRunning: Record<KeepRunningTarget, boolean>;
  /** Berjalan sebagai sesi game (Start extension dengan keep-running OFF): berhenti saat game ditutup. */
  session: Record<KeepRunningTarget, boolean>;
  thresholds: Record<CharacterNeed, number>;
  needs: Partial<Record<CharacterNeed, number>>;
  bars: Record<OjolNeed, number | null>;
  asleep: boolean;
  observedAt: number | null;
}

export function parseRemoteState(raw: unknown): KebutuhanRemoteState | null {
  if (!isRecord(raw)) return null;
  const account = isRecord(raw.account) ? raw.account : {};
  const flagsRaw = isRecord(raw.flags) ? raw.flags : null;
  if (!flagsRaw) return null;
  const thresholdsRaw = isRecord(raw.thresholds) ? raw.thresholds : {};
  const needsRaw = isRecord(raw.needs) ? raw.needs : {};
  const barsRaw = isRecord(raw.bars) ? raw.bars : {};
  const keepRaw = isRecord(raw.keep_running) ? raw.keep_running : {};
  const sessionRaw = isRecord(raw.session) ? raw.session : {};
  const flags = {} as Record<CharacterNeed, boolean>;
  const thresholds = {} as Record<CharacterNeed, number>;
  const needs: Partial<Record<CharacterNeed, number>> = {};
  for (const k of CHARACTER_NEEDS) {
    flags[k] = flagsRaw[k] === true;
    thresholds[k] = percent(hasOwn(thresholdsRaw, k) ? thresholdsRaw[k] : null) ?? 50;
    const v = percent(hasOwn(needsRaw, k) ? needsRaw[k] : null);
    if (v !== null) needs[k] = v;
  }
  const bars = {} as Record<OjolNeed, number | null>;
  for (const k of OJOL_NEEDS) bars[k] = percent(hasOwn(barsRaw, k) ? barsRaw[k] : null);
  const worker: KebutuhanWorker = raw.worker === "running" || raw.worker === "starting" ? raw.worker : "stopped";
  const executor: KebutuhanExecutor = raw.executor === "browser" || raw.executor === "server" ? raw.executor : "off";
  const observed = typeof raw.observed_at === "string" ? Date.parse(raw.observed_at) : NaN;
  return {
    accountName: typeof account.name === "string" ? account.name.slice(0, 64) : "",
    worker,
    executor,
    enabled: CHARACTER_NEEDS.some((k) => flags[k]),
    flags,
    listrik: flagsRaw.listrik === true,
    vehicleFlags: { bensin: flagsRaw.bensin === true, kendaraan: flagsRaw.kendaraan === true, kuota: flagsRaw.kuota === true },
    ojolForced: flagsRaw.ojol === true,
    keepRunning: { kebutuhan: keepRaw.kebutuhan !== false, ojol: keepRaw.ojol !== false },
    session: { kebutuhan: sessionRaw.kebutuhan === true, ojol: sessionRaw.ojol === true },
    thresholds,
    needs,
    bars,
    asleep: raw.asleep === true,
    observedAt: Number.isFinite(observed) ? observed : null
  };
}
