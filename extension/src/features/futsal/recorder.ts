// KampungSebelah - Futsal: rekaman satu laga penuh (semua event keputusan + frame posisi 10 Hz)
// untuk diunggah ke backend. Logika murni tanpa DOM/chrome.
import type { FutsalLiveState } from "./snapshot.ts";
import { buildTelemetryPayload, type DebugLogEntry, type MatchStats } from "./stats.ts";

export const MATCH_LOG_SCHEMA_VERSION = 2;
export const FRAME_INTERVAL_MS = 100;
/** Laga ±4 menit ≈ 2.400 frame; batas memberi ruang laga panjang tanpa memori tak terbatas. */
export const MAX_FRAMES = 6000;
export const MAX_EVENTS = 12000;
/** Minimal frame agar laga dianggap layak diunggah (±5 detik bermain). */
export const MIN_FRAMES_TO_UPLOAD = 50;

export const FRAME_FIELDS = ["dtMs", "sisa", "skor0", "skor1", "bx", "bz", "bvx", "bvz", "pemilik", "pemain"] as const;
export const PLAYER_FIELDS = ["id", "tim", "kiper", "x", "z", "vx", "vz", "stamina", "huyungT", "jedaRebut"] as const;

type PlayerRow = [number, number, 0 | 1, number, number, number, number, number, number, number];
export type MatchFrame = [number, number | null, number, number, number, number, number, number, number, PlayerRow[]];

export interface MatchRecording {
  startedAt: number;
  events: DebugLogEntry[];
  frames: MatchFrame[];
  lastFrameAt: number;
  lastFase: string | null;
  droppedEvents: number;
  droppedFrames: number;
  /** Sudah dikirim (atau sedang dikirim) agar satu laga tidak terunggah dua kali. */
  uploaded: boolean;
}

export function createMatchRecording(nowMs: number): MatchRecording {
  return {
    startedAt: nowMs,
    events: [],
    frames: [],
    lastFrameAt: -Infinity,
    lastFase: null,
    droppedEvents: 0,
    droppedFrames: 0,
    uploaded: false
  };
}

const r2 = (v: number | undefined): number => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);

export function recordEvent(rec: MatchRecording, entry: DebugLogEntry): void {
  if (rec.events.length >= MAX_EVENTS) {
    rec.droppedEvents++;
    return;
  }
  rec.events.push(entry);
}

/** Catat pergantian fase (event) dan frame posisi tiap 100 ms selama fase "main". */
export function recordFrame(rec: MatchRecording, state: FutsalLiveState, nowMs: number): void {
  const fase = state.fase ?? null;
  if (fase !== rec.lastFase) {
    rec.lastFase = fase;
    recordEvent(rec, { t: nowMs, event: "fase", fase, sisa: state.sisa, skor: [...state.skor] });
  }
  if (fase !== "main" || nowMs - rec.lastFrameAt < FRAME_INTERVAL_MS) return;
  if (rec.frames.length >= MAX_FRAMES) {
    rec.droppedFrames++;
    return;
  }
  rec.lastFrameAt = nowMs;
  const b = state.bola;
  rec.frames.push([
    Math.round(nowMs - rec.startedAt),
    state.sisa !== null ? Math.round(state.sisa * 10) / 10 : null,
    state.skor[0],
    state.skor[1],
    r2(b?.x), r2(b?.z), r2(b?.vx), r2(b?.vz),
    b ? b.pemilik : -1,
    state.pemain.map((p): PlayerRow => [
      p.id, p.tim, p.kiper ? 1 : 0, r2(p.x), r2(p.z), r2(p.vx), r2(p.vz), r2(p.stamina), r2(p.huyungT), r2(p.jedaRebut)
    ])
  ]);
}

export interface MatchLogMeta {
  extensionVersion: string;
  tingkat: string;
  perTim: number;
  myId: number | null;
}

/** Payload log lengkap (schemaVersion 2): ringkasan telemetri + semua event + frame. */
export function buildMatchLogPayload(mode: string, stats: MatchStats, rec: MatchRecording, state: FutsalLiveState | null,
  meta: MatchLogMeta, nowMs: number) {
  const { recentLogs: _recent, ...telemetry } = buildTelemetryPayload(mode, stats, rec.events, state);
  return {
    schemaVersion: MATCH_LOG_SCHEMA_VERSION,
    meta: {
      ...meta,
      startedAt: new Date(rec.startedAt).toISOString(),
      builtAt: new Date(nowMs).toISOString(),
      frameIntervalMs: FRAME_INTERVAL_MS,
      playerFields: [...PLAYER_FIELDS],
      droppedEvents: rec.droppedEvents,
      droppedFrames: rec.droppedFrames
    },
    ...telemetry,
    events: rec.events.slice(),
    frameFields: [...FRAME_FIELDS],
    frames: rec.frames.slice()
  };
}

export type MatchLogPayload = ReturnType<typeof buildMatchLogPayload>;

/** Laga layak diunggah: belum terkirim dan cukup lama bermain. */
export function shouldUploadMatch(rec: MatchRecording): boolean {
  return !rec.uploaded && rec.frames.length >= MIN_FRAMES_TO_UPLOAD;
}
