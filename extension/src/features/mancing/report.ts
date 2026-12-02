// Format laporan mancing untuk HUD: jam WIB, durasi, baris riwayat, statistik waktu, dan status
// autopilot. Murni: waktu sekarang dan state cast dioper pemanggil.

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
  return `${(mins < 0.05 ? 0 : mins).toFixed(1)} mnt`;
}

export function formatWaitMmSs(ms: unknown): string {
  if (!isFiniteNumber(ms) || ms < 0) return "--:--";
  const totalSec = Math.round(ms / 1000);
  return `${pad2(Math.floor(totalSec / 60))}:${pad2(totalSec % 60)}`;
}

export function formatDurationCompact(ms: unknown): string {
  if (!isFiniteNumber(ms) || ms < 0) return "-";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}d`;
  const totalMin = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  if (totalMin < 60) return sec > 0 ? `${totalMin}m ${sec}d` : `${totalMin}m`;
  const hrs = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  return remMin > 0 ? `${hrs}j ${remMin}m` : `${hrs}j`;
}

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
    (entry?.isLoss && entry?.weight ? String(entry.weight).trim() : "-");
  const nameText = String(entry?.name || "Ikan");
  const rawWeight = entry?.weight ? String(entry.weight).trim() : "";
  const weightText = rawWeight && !(entry?.isLoss && rawWeight === baitText) ? rawWeight : "-";
  const profitVal = typeof entry?.profit === "number" ? entry.profit : 0;
  const sellText = (typeof entry?.sellPrice === "number" ? entry.sellPrice : 0).toFixed(2);
  const profitText = `${profitVal > 0 ? "+" : ""}${profitVal.toFixed(2)}`;
  const actionText = entry?.action ? String(entry.action) : "-";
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
const ACTION_COLORS: Record<string, string> = { jual: "#4ade80", simpan: "#60a5fa", umpan: "#c084fc", makan: "#fbbf24" };

export function getHistoryActionColor(action: unknown, isLoss = false): string {
  const key = String(action || "").toLowerCase().trim();
  return ACTION_COLORS[key] ?? (LOSS_ACTIONS.has(key) || isLoss ? "#f87171" : "#9ca3af");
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
  const crowdLabel = spot?.isRamai ? "Ramai" : (spot?.rame || 0) >= 0.4 ? "Lumayan" : "Sepi";
  const targetSummary = spot?.isSyntheticDepthPoint ? `${depthM}m Air Terbuka` : `${depthM}m ${crowdLabel} ${bars}/5`;
  const title = detouringPier
    ? `⚓ Hindari Dermaga · Go to ${targetSummary}`
    : avoidingWall ? `↩️ Hindari Batas · Go to ${targetSummary}` : `🧭 Go to ${targetSummary}`;
  const detail = detouringPier
    ? `${distM}m to go · Memutar utara dermaga · Arah ${degOff}°`
    : spot?.isSyntheticDepthPoint ? `${distM}m to go · Arah ${degOff}° (aman batas)` : `${distM}m to go · Arah ${degOff}°`;
  return { title, detail, targetSummary, distM, depthM, bars, crowdLabel };
}
