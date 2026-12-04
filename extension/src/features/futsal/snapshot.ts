// KampungSebelah - Futsal: validasi data tak tepercaya untuk content script (murni, tanpa DOM/chrome).
// Detail event ks_futsal_state berasal dari dunia halaman (page.ts) dan bisa dipalsukan skrip halaman;
// setelan berasal dari chrome.storage / pesan popup; mode dari localStorage.
import type { Ball, FutsalState, Player, ScreenAxes } from "./engine.ts";

export const FUTSAL_MODES = ["solo", "team", "radar"] as const;
export type FutsalMode = (typeof FUTSAL_MODES)[number];

export const isFutsalMode = (v: unknown): v is FutsalMode =>
  typeof v === "string" && (FUTSAL_MODES as readonly string[]).includes(v);

/** Mode tersimpan (localStorage ks_futsal_mode); nilai lain jatuh ke "solo". */
export const parseFutsalMode = (raw: unknown): FutsalMode => (isFutsalMode(raw) ? raw : "solo");

export interface FutsalSettings {
  mode: FutsalMode;
  perTim: number;
  tingkat: string;
  autoStart: boolean;
}

export const DEFAULT_SETTINGS: Readonly<FutsalSettings> = { mode: "solo", perTim: 4, tingkat: "sulit", autoStart: true };

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";
const finite = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/**
 * Gabungkan setelan dari storage/popup ke setelan saat ini, per kolom. Kolom bertipe salah diabaikan.
 * perTim dan tingkat dipakai di selektor data-testid, jadi dibatasi ke bilangan bulat kecil dan slug.
 */
export function mergeSyncedSettings(current: FutsalSettings, raw: unknown): FutsalSettings {
  if (!isObject(raw)) return current;
  const next = { ...current };
  if (isFutsalMode(raw.mode)) next.mode = raw.mode;
  const perTim = Number(raw.perTim);
  if (raw.perTim !== null && raw.perTim !== "" && raw.perTim !== undefined && Number.isInteger(perTim) && perTim >= 1 && perTim <= 11) {
    next.perTim = perTim;
  }
  if (typeof raw.tingkat === "string" && /^[a-z0-9-]{1,24}$/.test(raw.tingkat)) next.tingkat = raw.tingkat;
  if ("autoStart" in raw) next.autoStart = Boolean(raw.autoStart);
  return next;
}

/** State pertandingan dari page.ts setelah divalidasi. */
export interface FutsalLiveState extends FutsalState {
  active: true;
  /** -1 = menonton/cadangan (juga dipakai bila myId tidak valid). */
  myId: number;
  arahLayar: ScreenAxes | null;
  skor: [number, number];
  sisa: number | null;
  fase?: string;
  bola: Ball | null;
  pemain: Player[];
}

export type FutsalEventState = FutsalLiveState | { active: false };

function parseAxes(v: unknown): ScreenAxes | null {
  if (!isObject(v)) return null;
  const kananX = finite(v.kananX);
  const kananZ = finite(v.kananZ);
  const atasX = finite(v.atasX);
  const atasZ = finite(v.atasZ);
  if (kananX === undefined || kananZ === undefined || atasX === undefined || atasZ === undefined) return null;
  return { kananX, kananZ, atasX, atasZ };
}

function parseBall(v: unknown): Ball | null {
  if (!isObject(v)) return null;
  const x = finite(v.x);
  const z = finite(v.z);
  if (x === undefined || z === undefined) return null;
  const ball: Ball = { x, z, pemilik: finite(v.pemilik) ?? -1 };
  const vx = finite(v.vx);
  const vz = finite(v.vz);
  const lindungT = finite(v.lindungT);
  if (vx !== undefined) ball.vx = vx;
  if (vz !== undefined) ball.vz = vz;
  if (lindungT !== undefined) ball.lindungT = lindungT;
  return ball;
}

const OPTIONAL_PLAYER_NUMBERS = ["vx", "vz", "huyungT", "jedaRebut", "rebutT", "stamina", "arah"] as const;

function parsePlayer(v: unknown): Player | null {
  if (!isObject(v)) return null;
  const id = finite(v.id);
  const tim = finite(v.tim);
  const x = finite(v.x);
  const z = finite(v.z);
  if (id === undefined || tim === undefined || x === undefined || z === undefined) return null;
  const player: Player = { id, tim, x, z, kiper: Boolean(v.kiper) };
  for (const key of OPTIONAL_PLAYER_NUMBERS) {
    const n = finite(v[key]);
    if (n !== undefined) player[key] = n;
  }
  return player;
}

/**
 * Detail ks_futsal_state yang valid. Selain objek aktif dianggap tidak aktif; pemain/bola rusak dibuang.
 */
export function parseFutsalState(detail: unknown): FutsalEventState {
  if (!isObject(detail) || detail.active !== true) return { active: false };
  const skor = Array.isArray(detail.skor) ? detail.skor : [];
  const state: FutsalLiveState = {
    active: true,
    myId: finite(detail.myId) ?? -1,
    arahLayar: parseAxes(detail.arahLayar),
    skor: [finite(skor[0]) ?? 0, finite(skor[1]) ?? 0],
    sisa: finite(detail.sisa) ?? null,
    bola: parseBall(detail.bola),
    pemain: Array.isArray(detail.pemain)
      ? detail.pemain.map(parsePlayer).filter((p): p is Player => p !== null)
      : []
  };
  if (typeof detail.fase === "string") state.fase = detail.fase;
  return state;
}

/** Pemain milik pengguna: dicari lewat id, lalu (seperti versi lama) lewat indeks. */
export function findMe(state: FutsalLiveState): Player | undefined {
  return state.pemain.find((p) => p.id === state.myId) ?? state.pemain[state.myId];
}

/** "Score a - b · m:ss" untuk HUD. */
export function formatScoreLine(state: Pick<FutsalLiveState, "skor" | "sisa">): string {
  const sisa = state.sisa ?? 0;
  const mins = Math.floor(sisa / 60);
  const secs = String(Math.floor(sisa % 60)).padStart(2, "0");
  return `Score ${state.skor[0]} - ${state.skor[1]} · ${mins}:${secs}`;
}

/** Level meter stamina dari persen. */
export const staminaLevel = (pct: number): "crit" | "warn" | "ok" => (pct < 30 ? "crit" : pct < 50 ? "warn" : "ok");
