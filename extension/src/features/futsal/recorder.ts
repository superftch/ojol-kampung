// KampungSebelah - Futsal: rekaman satu laga penuh (semua event keputusan + frame posisi 10 Hz)
// untuk diunggah ke backend. Logika murni tanpa DOM/chrome.
import type { FutsalLiveState } from "./snapshot.ts";
import { buildTelemetryPayload, type DebugLogEntry, type MatchStats } from "./stats.ts";

export const MATCH_LOG_SCHEMA_VERSION = 2;
export const FRAME_INTERVAL_MS = 100;
/**
 * Batas frame dalam memori. Laga liga bisa lebih dari 25 menit (log 3 Des 2026 terpotong di menit
 * ke-10), jadi saat penuh frame dijarangkan (tiap frame kedua dibuang, interval digandakan) alih-alih
 * membuang sisa laga.
 */
export const MAX_FRAMES = 6000;
/** Di bawah batas server (MAX_EVENTS 20000). */
export const MAX_EVENTS = 18000;
/** Minimal frame agar laga dianggap layak diunggah (±5 detik bermain). */
export const MIN_FRAMES_TO_UPLOAD = 50;

export const FRAME_FIELDS = ["dtMs", "sisa", "skor0", "skor1", "bx", "bz", "bvx", "bvz", "pemilik", "pemain"] as const;
export const PLAYER_FIELDS = ["id", "tim", "kiper", "x", "z", "vx", "vz", "stamina", "huyungT", "rebutT"] as const;

type PlayerRow = [number, number, 0 | 1, number, number, number, number, number, number, number];
export type MatchFrame = [number, number | null, number, number, number, number, number, number, number, PlayerRow[]];

export interface MatchRecording {
  startedAt: number;
  events: DebugLogEntry[];
  frames: MatchFrame[];
  lastFrameAt: number;
  /** Interval frame saat ini (ms); berlipat dua tiap kali frame dijarangkan. */
  frameIntervalMs: number;
  /** Berapa kali frame dijarangkan karena MAX_FRAMES. */
  thinned: number;
  lastFase: string | null;
  /** Keadaan laga saat rekaman pertama kali melihat state (masuk di tengah laga bila skor ≠ 0-0). */
  start: { fase: string | null; sisa: number | null; skor: [number, number] } | null;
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
    frameIntervalMs: FRAME_INTERVAL_MS,
    thinned: 0,
    lastFase: null,
    start: null,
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
  if (rec.start === null) {
    rec.start = { fase, sisa: state.sisa !== null ? Math.round(state.sisa * 10) / 10 : null, skor: [state.skor[0] ?? 0, state.skor[1] ?? 0] };
  }
  if (fase !== rec.lastFase) {
    rec.lastFase = fase;
    recordEvent(rec, { t: nowMs, event: "fase", fase, sisa: state.sisa, skor: [...state.skor] });
  }
  if (fase !== "main" || nowMs - rec.lastFrameAt < rec.frameIntervalMs) return;
  if (rec.frames.length >= MAX_FRAMES) thinFrames(rec);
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
      p.id, p.tim, p.kiper ? 1 : 0, r2(p.x), r2(p.z), r2(p.vx), r2(p.vz), r2(p.stamina), r2(p.huyungT), r2(p.rebutT)
    ])
  ]);
}

/** Jarangkan frame: pertahankan frame ke-0, 2, 4, … dan gandakan interval frame berikutnya. */
function thinFrames(rec: MatchRecording): void {
  rec.frames = rec.frames.filter((_, i) => i % 2 === 0);
  rec.frameIntervalMs *= 2;
  rec.thinned++;
}

export interface MatchLogMeta {
  extensionVersion: string;
  /** Selalu null sejak Bot Practice dihapus (R6.2A); kolom dipertahankan agar skema log tetap sama. */
  tingkat: string | null;
  perTim: number | null;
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
      /** Interval frame terakhir; frame awal laga bisa lebih rapat bila thinned > 0 (pakai dtMs per frame). */
      frameIntervalMs: rec.frameIntervalMs,
      thinned: rec.thinned,
      startFase: rec.start ? rec.start.fase : null,
      sisaAwal: rec.start ? rec.start.sisa : null,
      skorAwal: rec.start ? [...rec.start.skor] : null,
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

/** Jeda sebelum percobaan ulang upload ke-1, ke-2 (ms). */
export const UPLOAD_RETRY_DELAYS_MS = [5000, 20000] as const;

/**
 * Upload gagal yang layak dicoba ulang: gangguan jaringan, timeout, 5xx, atau 429. Penolakan 4xx lain
 * (payload ditolak, terlalu besar) tidak akan berubah bila dikirim ulang.
 */
/** Pesan error unggahan (background → Diagnostics); juga penanda "jangan dicoba lagi". */
export const UPLOAD_ERROR_TOO_LARGE = "Log too large";

export function uploadRetryDelayMs(error: string, attempt: number): number | null {
  const delay = UPLOAD_RETRY_DELAYS_MS[attempt];
  if (delay === undefined) return null;
  const code = /^HTTP (\d{3})/.exec(error)?.[1];
  if (code && code !== "429" && code.startsWith("4")) return null;
  if (error === UPLOAD_ERROR_TOO_LARGE) return null;
  return delay;
}

/** Laga layak diunggah: belum terkirim dan cukup lama bermain. */
export function shouldUploadMatch(rec: MatchRecording): boolean {
  return !rec.uploaded && rec.frames.length >= MIN_FRAMES_TO_UPLOAD;
}
