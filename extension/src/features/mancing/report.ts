// Format laporan mancing untuk HUD: jam WIB, durasi, baris riwayat, statistik waktu, dan status
// autopilot. Murni: waktu sekarang dan state cast dioper pemanggil.

import { formatDuration, formatNumber, UNKNOWN } from "../../shared/format.ts";
import { crowdLabel, historyActionLabel } from "./hud.ts";

const WIB_OFFSET_MS = 7 * 3600 * 1000;
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Tanggal WIB (YYYY-MM-DD) untuk kunci statistik harian. */
export function getTodayWibKey(now = Date.now()): string {
  return new Date(now + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

export function formatCatchClock(tsMs: unknown): string {
  if (!isFiniteNumber(tsMs) || tsMs <= 0) return "";
  const wib = new Date(tsMs + WIB_OFFSET_MS);
  return `${pad2(wib.getUTCHours())}:${pad2(wib.getUTCMinutes())}`;
}

export function formatCatchClockFull(tsMs: unknown): string {
  if (!isFiniteNumber(tsMs) || tsMs <= 0) return "";
  const wib = new Date(tsMs + WIB_OFFSET_MS);
  return `${pad2(wib.getUTCHours())}:${pad2(wib.getUTCMinutes())}:${pad2(wib.getUTCSeconds())} WIB`;
}

export function formatWaitMinutes(ms: unknown): string {
  if (!isFiniteNumber(ms) || ms < 0) return "";
  const mins = ms / 60000;
  return `${formatNumber(mins < 0.05 ? 0 : mins, 1)} min`;
}

export function formatWaitMmSs(ms: unknown): string {
  if (!isFiniteNumber(ms) || ms < 0) return "--:--";
  const totalSec = Math.round(ms / 1000);
  return `${pad2(Math.floor(totalSec / 60))}:${pad2(totalSec % 60)}`;
}

/** Durasi ringkas ("45s", "2m 15s", "1h 2m"), dibulatkan ke detik terdekat. Tidak valid → "–". */
export function formatDurationCompact(ms: unknown): string {
  if (!isFiniteNumber(ms) || ms < 0) return UNKNOWN;
  return formatDuration(Math.round(ms / 1000) * 1000);
}

/** Nama kehilangan umpan lama (Indonesia, tersimpan sebelum R2) → label English. */
const LEGACY_LOSS_NAMES: Readonly<Record<string, string>> = {
  "Tali Putus": "Line snapped",
  "Ikan Lepas (Kendur)": "Fish escaped (slack line)",
  "Ikan Lepas (Tab Tidur)": "Fish escaped (tab asleep)",
  "Ikan Lepas (Telat Sentak)": "Fish escaped (late Sentak)",
  "Ikan Lepas (Cek Telat)": "Fish escaped (late check)",
  "Ikan Lepas (Server)": "Fish escaped (server)",
  "Ikan Lepas": "Fish escaped",
  "Tarik Kail": "Hook pulled in",
  "Umpan Dimakan": "Umpan eaten"
};

const MINUS = "−";
/** Angka koin bertanda tanpa sufiks satuan ("+1.50", "−0.20", "0.00") untuk kolom/statistik sempit. */
export const formatSignedKoinNumber = (v: number): string => `${v > 0 ? "+" : v < 0 && formatNumber(Math.abs(v), 2) !== "0.00" ? MINUS : ""}${formatNumber(Math.abs(v), 2)}`;

/** Entri riwayat dari localStorage (bisa versi lama/rusak; semua field opsional). */
export interface HistoryEntry {
  caughtAt?: unknown;
  waitMs?: unknown;
  durationMs?: unknown;
  bait?: unknown;
  isLoss?: unknown;
  weight?: unknown;
  name?: unknown;
  sellPrice?: unknown;
  profit?: unknown;
  action?: unknown;
}

export function formatHistoryRowData(entry: HistoryEntry | null | undefined) {
  const timeText = formatCatchClock(entry?.caughtAt) || "--:--";
  const waitText = formatWaitMmSs(entry?.waitMs);
  const baitText =
    (entry?.bait && String(entry.bait).trim()) ||
    (entry?.isLoss && entry?.weight ? String(entry.weight).trim() : "–");
  const rawName = String(entry?.name || "");
  const nameText = rawName ? (entry?.isLoss ? LEGACY_LOSS_NAMES[rawName] ?? rawName : rawName) : "Fish";
  const rawWeight = entry?.weight ? String(entry.weight).trim() : "";
  const weightText = rawWeight && !(entry?.isLoss && rawWeight === baitText) ? rawWeight : "–";
  const profitVal = typeof entry?.profit === "number" ? entry.profit : 0;
  // Satuan koin (sellPrice/profit sudah dalam koin); kolom sempit → tanpa sufiks, satuan di judul kolom.
  const sellText = formatNumber(typeof entry?.sellPrice === "number" ? entry.sellPrice : 0, 2);
  const profitText = formatSignedKoinNumber(profitVal);
  const actionText = entry?.action ? historyActionLabel(entry.action) : "–";
  return {
    timeText,
    waitText,
    baitText,
    nameText,
    weightText,
    subjectText: weightText !== "-" ? `${nameText} (${weightText})` : nameText,
    sellText,
    profitVal,
    profitText,
    actionText,
    lineText: `${timeText} | ${waitText} | ${baitText} | ${nameText} | ${weightText} | ${sellText} | ${profitText} | ${actionText}`
  };
}

const LOSS_ACTIONS = new Set(["dimakan", "putus", "lepas", "batal", "buang"]);

/** Jenis aksi riwayat untuk gaya kolom Action (`data-act`); warna dipetakan ke token di hud-styles. */
export type HistoryActionKind = "sold" | "kept" | "bait" | "eaten" | "loss" | "neutral";
const ACTION_KINDS: Record<string, HistoryActionKind> = { jual: "sold", simpan: "kept", umpan: "bait", makan: "eaten" };

export function getHistoryActionKind(action: unknown, isLoss = false): HistoryActionKind {
  const key = String(action || "").toLowerCase().trim();
  return ACTION_KINDS[key] ?? (LOSS_ACTIONS.has(key) || isLoss ? "loss" : "neutral");
}

export interface CastState {
  startedAt?: unknown;
  biteAt?: unknown;
  finishedAt?: unknown;
}

/** Waktu tangkap, lama menunggu sambaran, dan durasi total satu lemparan. */
export function extractCastTiming(castState: CastState | null | undefined, nowWall = Date.now()) {
  const caughtAt = isFiniteNumber(castState?.finishedAt) ? castState.finishedAt : nowWall;
  const startedAt = isFiniteNumber(castState?.startedAt) ? castState.startedAt : null;
  if (startedAt === null) return { caughtAt, waitMs: null, durationMs: null };
  const waitEnd = isFiniteNumber(castState?.biteAt) ? castState.biteAt : caughtAt;
  const waitMs = Math.max(0, waitEnd - startedAt);
  return { caughtAt, waitMs, durationMs: Math.max(waitMs, caughtAt - startedAt) };
}

export function computeMancingTimeStats(historyList: unknown) {
  let durationSum = 0;
  let durationCount = 0;
  let waitSum = 0;
  let waitCount = 0;
  const validMs = (v: unknown): v is number => isFiniteNumber(v) && v >= 0;
  for (const entry of Array.isArray(historyList) ? (historyList as unknown[]) : []) {
    if (!entry || typeof entry !== "object") continue;
    const { durationMs, waitMs } = entry as HistoryEntry;
    const dur = validMs(durationMs) ? durationMs : validMs(waitMs) ? waitMs : null;
    if (dur !== null) {
      durationSum += dur;
      durationCount++;
    }
    if (validMs(waitMs)) {
      waitSum += waitMs;
      waitCount++;
    }
  }
  return {
    sampleCount: durationCount,
    waitSampleCount: waitCount,
    avgDurationMs: durationCount > 0 ? durationSum / durationCount : null,
    avgWaitMs: waitCount > 0 ? waitSum / waitCount : null,
    totalDurationMs: durationSum
  };
}

export interface AutopilotSpot {
  depth?: number;
  bars?: number;
  isFiveBar?: boolean;
  isRamai?: boolean;
  isSyntheticDepthPoint?: boolean;
  rame?: number;
  kaya?: number;
}

export function formatAutopilotLiveStatus(spot: AutopilotSpot | null | undefined, dist: number, degOff = 0,
  { detouringPier = false, avoidingWall = false } = {}) {
  const depthM = Math.round(spot?.depth || 0);
  const distM = Math.max(0, Math.round(dist || 0));
  const bars = typeof spot?.bars === "number"
    ? spot.bars
    : spot?.isFiveBar ? 5 : Math.max(1, Math.min(5, Math.round((spot?.rame ?? spot?.kaya ?? 0) * 5)));
  const crowd = spot?.isRamai ? "Ramai" : (spot?.rame || 0) >= 0.4 ? "Lumayan" : "Sepi";
  const targetSummary = spot?.isSyntheticDepthPoint ? `${depthM}m open water` : `${depthM}m ${crowdLabel(crowd).toLowerCase()} ${bars}/5`;
  const title = detouringPier
    ? `Avoiding the pier · heading to ${targetSummary}`
    : avoidingWall ? `Avoiding the boundary · heading to ${targetSummary}` : `Heading to ${targetSummary}`;
  const detail = detouringPier
    ? `${distM}m to go · going around the north side of the pier · ${degOff}° off course`
    : spot?.isSyntheticDepthPoint ? `${distM}m to go · ${degOff}° off course (clear of limits)` : `${distM}m to go · ${degOff}° off course`;
  return { title, detail, targetSummary, distM, depthM, bars, crowdLabel: crowd };
}
