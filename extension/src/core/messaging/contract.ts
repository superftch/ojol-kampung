import { WEB_ACCOUNT_ACTIONS, type WebAccountAction, type WebAccountResult } from "../../shared/web-account.ts";

// Kontrak pesan runtime (content script -> service worker). Satu-satunya definisi tipe pesan;
// background memvalidasi payload saat runtime karena pengirim bisa saja skrip lama/rusak.

export const LOBBY_WS_PORT = "ks_mancing_lobby_ws";
/** Port tab game -> service worker: selama terbuka, tab ini menjalankan request relay auto kebutuhan. */
export const KEBUTUHAN_RELAY_PORT = "ks_kebutuhan_relay";

/** Kenapa tab ini tidak sedang menjalankan relay: belum login web, akun game belum tersinkron, atau putus. */
export type KebutuhanLinkIssue = "unlinked" | "unverified" | "account" | "offline" | null;

export interface KebutuhanRemoteResult {
  ok: boolean;
  /** Body JSON server (tidak tepercaya) bila ok. */
  state?: unknown;
  issue: KebutuhanLinkIssue;
  /** Pesan galat server (dipotong) untuk log. */
  message?: string;
}

/** Pesan service worker -> tab game lewat Port relay. */
export type RelayPortEvent =
  | { type: "relay_status"; online: boolean; issue: KebutuhanLinkIssue }
  | { type: "relay_exec"; id: string; method: "GET" | "POST"; path: string; body?: string };

/** Balasan tab game -> service worker. */
export interface RelayPortResult {
  type: "relay_result";
  id: string;
  code?: number;
  contentType?: string;
  body?: string;
  error?: string;
}

/** Aksi Kebutuhan ke server (setelan akun yang sama dengan dashboard web). */
export type KebutuhanRemoteAction =
  | { action: "state" }
  | { action: "start" }
  | { action: "stop" }
  | { action: "need"; need: string; enabled: boolean }
  /** Auto Ojol worker web (mode Otomatis). */
  | { action: "ojol"; enabled: boolean }
  /** "Tetap jalan saat game ditutup" untuk fitur web. */
  | { action: "keep"; target: KeepRunningTarget; enabled: boolean };

export type KeepRunningTarget = "kebutuhan" | "ojol";

export interface DivingConfig {
  schemaVersion: 1;
  shellCount: number;
  skipShells?: SkipShell[];
}

/**
 * Config OTA berburu: hanya angka. Kunci yang dikenal dan batas nilainya diterapkan di
 * features/berburu/engine.ts (applyBerburuConfig); di sini hanya bentuknya yang divalidasi.
 */
export interface BerburuConfig {
  schemaVersion: 1;
  tuning?: Record<string, number>;
  economy?: Record<string, number>;
  jual?: Record<string, number>;
}

export type BankGlyph = [number, number][][];

/** Bank angka OTA untuk Auto-Kerja (template polyline per digit "0"-"9"). */
export interface BankAngkaConfig {
  schemaVersion: 1;
  templates: Record<string, BankGlyph[]>;
}

export interface SkipShell {
  hari: string;
  i: number;
  x: number;
  z: number;
  d: number;
}

/** Laporan kerang dibuka (diteruskan ke backend tracker). Bentuknya sama dengan validasi server. */
export interface ShellOpenPayload {
  username: string;
  hari: string;
  shellIndex: number;
  kategori: "langka" | "biasa" | "kosong";
  isi: "mutiara" | "kosong";
  langka: boolean;
}

export interface LobbyResponse {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
}

/** Hasil unggah log laga futsal ke backend. */
export interface FutsalUploadResult {
  ok: boolean;
  id?: string;
  error?: string;
}

/** Log laga futsal (schemaVersion 2). Isi detail hanya diteruskan; server memvalidasi ulang & membatasi ukuran. */
export interface FutsalMatchLog {
  schemaVersion: 2;
  mode: string;
  meta: Record<string, unknown>;
  summary: Record<string, unknown>;
  events: unknown[];
  frames: unknown[];
  frameFields: string[];
  [key: string]: unknown;
}

export interface ProtectionStatus {
  antiSleep: boolean;
  antiReload: boolean;
}

export type RuntimeRequest =
  | { type: "ks_diving_get_config" }
  | { type: "ks_diving_track_open"; payload: ShellOpenPayload }
  | { type: "ks_diving_get_stats"; hari?: string }
  | { type: "ks_berburu_get_config" }
  | { type: "ks_kerja_get_bank_angka" }
  | { type: "ks_futsal_upload_log"; payload: FutsalMatchLog }
  | { type: "ks_mancing_lobby_req"; url: string; method?: "GET" | "POST"; body?: unknown }
  | { type: "ks_mancing_protection"; active: boolean }
  | { type: "ks_extension_latest" }
  | { type: "ks_web_account"; action: WebAccountAction }
  | ({ type: "ks_kebutuhan_remote" } & KebutuhanRemoteAction);

export type RuntimeRequestType = RuntimeRequest["type"];

export interface RuntimeResponseMap {
  ks_diving_get_config: DivingConfig | null;
  ks_diving_track_open: unknown;
  ks_diving_get_stats: unknown;
  ks_berburu_get_config: BerburuConfig | null;
  ks_kerja_get_bank_angka: BankAngkaConfig | null;
  ks_futsal_upload_log: FutsalUploadResult;
  ks_mancing_lobby_req: LobbyResponse;
  ks_mancing_protection: ProtectionStatus | null;
  /** Versi build terbaru di server + waktu cek (null bila belum pernah berhasil). */
  ks_extension_latest: { latest: string; checkedAt: number } | null;
  ks_web_account: WebAccountResult;
  ks_kebutuhan_remote: KebutuhanRemoteResult;
}

export type RequestOf<T extends RuntimeRequestType> = Extract<RuntimeRequest, { type: T }>;

export const REQUEST_TYPES: ReadonlySet<string> = new Set<RuntimeRequestType>([
  "ks_diving_get_config",
  "ks_diving_track_open",
  "ks_diving_get_stats",
  "ks_berburu_get_config",
  "ks_kerja_get_bank_angka",
  "ks_futsal_upload_log",
  "ks_mancing_lobby_req",
  "ks_mancing_protection",
  "ks_extension_latest",
  "ks_web_account",
  "ks_kebutuhan_remote"
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validasi bentuk pesan masuk. Field opsional yang salah tipe dibuang oleh handler, bukan di sini. */
export function parseRuntimeRequest(message: unknown): RuntimeRequest | null {
  if (!isRecord(message) || typeof message.type !== "string" || !REQUEST_TYPES.has(message.type)) return null;
  switch (message.type) {
    case "ks_diving_get_config":
      return { type: "ks_diving_get_config" };
    case "ks_diving_track_open": {
      // Isi laporan berasal dari data scene game (dunia halaman), jadi diperlakukan tak tepercaya.
      const payload = parseShellOpenPayload(message.payload);
      return payload ? { type: "ks_diving_track_open", payload } : null;
    }
    case "ks_diving_get_stats":
      return isHari(message.hari)
        ? { type: "ks_diving_get_stats", hari: message.hari }
        : { type: "ks_diving_get_stats" };
    case "ks_berburu_get_config":
      return { type: "ks_berburu_get_config" };
    case "ks_kerja_get_bank_angka":
      return { type: "ks_kerja_get_bank_angka" };
    case "ks_futsal_upload_log": {
      const payload = parseFutsalMatchLog(message.payload);
      return payload ? { type: "ks_futsal_upload_log", payload } : null;
    }
    case "ks_mancing_lobby_req":
      return {
        type: "ks_mancing_lobby_req",
        url: typeof message.url === "string" ? message.url : "",
        method: message.method === "POST" ? "POST" : "GET",
        body: message.body
      };
    case "ks_mancing_protection":
      return typeof message.active === "boolean" ? { type: "ks_mancing_protection", active: message.active } : null;
    case "ks_extension_latest":
      return { type: "ks_extension_latest" };
    case "ks_web_account":
      return typeof message.action === "string" && (WEB_ACCOUNT_ACTIONS as readonly string[]).includes(message.action)
        ? { type: "ks_web_account", action: message.action as WebAccountAction }
        : null;
    case "ks_kebutuhan_remote":
      return parseKebutuhanRemote(message);
    default:
      return null;
  }
}

function parseKebutuhanRemote(message: Record<string, unknown>): RuntimeRequest | null {
  switch (message.action) {
    case "state":
    case "start":
    case "stop":
      return { type: "ks_kebutuhan_remote", action: message.action };
    case "need":
      return typeof message.need === "string" && message.need.length <= 16 && typeof message.enabled === "boolean"
        ? { type: "ks_kebutuhan_remote", action: "need", need: message.need, enabled: message.enabled }
        : null;
    case "ojol":
      return typeof message.enabled === "boolean" ? { type: "ks_kebutuhan_remote", action: "ojol", enabled: message.enabled } : null;
    case "keep":
      return (message.target === "kebutuhan" || message.target === "ojol") && typeof message.enabled === "boolean"
        ? { type: "ks_kebutuhan_remote", action: "keep", target: message.target, enabled: message.enabled }
        : null;
    default:
      return null;
  }
}

const isHari = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function parseShellOpenPayload(value: unknown): ShellOpenPayload | null {
  if (!isRecord(value) || !isHari(value.hari)) return null;
  const { shellIndex } = value;
  if (typeof shellIndex !== "number" || !Number.isInteger(shellIndex) || shellIndex < 0 || shellIndex > 255) return null;
  const isi = value.isi === "mutiara" ? "mutiara" : "kosong";
  const kategori = value.kategori === "langka" || value.kategori === "biasa" ? value.kategori : "kosong";
  const username = typeof value.username === "string" ? value.username.trim().slice(0, 64) : "";
  return { username: username || "Anonim", hari: value.hari, shellIndex, kategori, isi, langka: value.langka === true && isi === "mutiara" };
}

const FUTSAL_MODES = new Set(["solo", "team", "radar"]);

/** Bentuk dasar log laga futsal (batas jumlah sama dengan server). */
export function parseFutsalMatchLog(value: unknown): FutsalMatchLog | null {
  if (!isRecord(value) || Array.isArray(value) || value.schemaVersion !== 2) return null;
  if (typeof value.mode !== "string" || !FUTSAL_MODES.has(value.mode)) return null;
  if (!isRecord(value.meta) || !isRecord(value.summary)) return null;
  const { events, frames, frameFields } = value;
  if (!Array.isArray(events) || events.length > 20000) return null;
  if (!Array.isArray(frames) || frames.length > 9000) return null;
  if (!Array.isArray(frameFields) || frameFields.length > 64 || !frameFields.every((f) => typeof f === "string")) return null;
  return value as FutsalMatchLog;
}

export function isValidDivingConfig(config: unknown): config is DivingConfig {
  if (!isRecord(config) || config.schemaVersion !== 1) return false;
  const { shellCount, skipShells } = config;
  if (!Number.isInteger(shellCount) || (shellCount as number) <= 0 || (shellCount as number) > 256) return false;
  if (skipShells === undefined) return true;
  return Array.isArray(skipShells) && skipShells.length <= 256 && skipShells.every(isSkipShell);
}

const CONFIG_KEY_RE = /^[A-Za-z][A-Za-z0-9-]{0,39}$/;

function isNumberTable(value: unknown): value is Record<string, number> {
  if (!isRecord(value) || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  return entries.length <= 64 && entries.every(([k, v]) => CONFIG_KEY_RE.test(k) && typeof v === "number" && Number.isFinite(v));
}

export function isValidBerburuConfig(config: unknown): config is BerburuConfig {
  if (!isRecord(config) || config.schemaVersion !== 1) return false;
  return [config.tuning, config.economy, config.jual].every((t) => t === undefined || isNumberTable(t));
}

function isBankPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length >= 2 && typeof value[0] === "number" && Number.isFinite(value[0])
    && typeof value[1] === "number" && Number.isFinite(value[1]);
}

function isBankGlyph(value: unknown): value is BankGlyph {
  return Array.isArray(value) && value.length > 0 && value.length <= 16
    && value.every((stroke) => Array.isArray(stroke) && stroke.length > 0 && stroke.length <= 256 && stroke.every(isBankPoint));
}

export function isValidBankAngkaConfig(config: unknown): config is BankAngkaConfig {
  if (!isRecord(config) || config.schemaVersion !== 1) return false;
  const { templates } = config;
  if (!isRecord(templates) || Array.isArray(templates)) return false;
  const entries = Object.entries(templates);
  return entries.length <= 10 && entries.every(([digit, variants]) =>
    /^[0-9]$/.test(digit) && Array.isArray(variants) && variants.length <= 256 && variants.every(isBankGlyph)
  );
}

function isSkipShell(value: unknown): value is SkipShell {
  return isRecord(value)
    && isHari(value.hari)
    && Number.isInteger(value.i) && (value.i as number) >= 0
    && [value.x, value.z, value.d].every(Number.isFinite);
}

// Pesan Port lobby (content script <-> background).
export type LobbyPortRequest =
  | { type: "open"; url: string }
  | { type: "send"; data: unknown }
  | { type: "close" };

export type LobbyPortEvent =
  | { type: "ws_open" }
  | { type: "ws_message"; data: unknown }
  | { type: "ws_close"; code: number; reason: string };

export function parseLobbyPortRequest(message: unknown): LobbyPortRequest | null {
  if (!isRecord(message)) return null;
  if (message.type === "open") return { type: "open", url: typeof message.url === "string" ? message.url : "" };
  if (message.type === "send") return { type: "send", data: message.data ?? {} };
  if (message.type === "close") return { type: "close" };
  return null;
}
