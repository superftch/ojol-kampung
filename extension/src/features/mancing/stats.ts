// Statistik harian Auto Mancing yang disimpan di localStorage (`ks_mancing_daily_stats`). Murni:
// penguraian & migrasi data tersimpan (bisa versi lama/rusak/diubah halaman), tanpa akses storage.
import type { HistoryEntry } from "./report.ts";
import { roundCoin } from "./loot.ts";

export const DAILY_STATS_KEY = "ks_mancing_daily_stats";

/** Satu baris riwayat; versi lama bisa hanya berisi `text`. */
export type HistoryRecord = HistoryEntry & { text?: unknown; [key: string]: unknown };

export interface DailyStats {
  catches: number;
  losses: number;
  totalLoss: number;
  totalProfit: number;
  lastFish: string | null;
  history: HistoryRecord[];
}

export interface ParsedDailyStats {
  /** Field yang valid saja; yang tidak ada mempertahankan nilai berjalan. */
  stats: Partial<DailyStats>;
  /** Entri "Simpan" lama yang profitnya dinolkan (perlu disimpan ulang). */
  migrated: boolean;
}

const isRecord = (v: unknown): v is HistoryRecord => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Statistik tersimpan untuk hari `todayKey` (WIB), atau null bila kosong/rusak/hari lain.
 * Migrasi: entri "Simpan" dulu dihitung sebagai profit; sekarang profit 0 (dikurangi dari total).
 */
export function parseDailyStats(raw: string | null, todayKey: string): ParsedDailyStats | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.date !== todayKey) return null;
  const stats: Partial<DailyStats> = {};
  if (typeof parsed.catches === "number") stats.catches = parsed.catches;
  if (typeof parsed.losses === "number") stats.losses = parsed.losses;
  if (typeof parsed.totalLoss === "number") stats.totalLoss = roundCoin(parsed.totalLoss);
  let totalProfit = typeof parsed.totalProfit === "number" ? roundCoin(parsed.totalProfit) : null;
  if (typeof parsed.lastFish === "string") stats.lastFish = parsed.lastFish;
  let migrated = false;
  if (Array.isArray(parsed.history)) {
    const history = parsed.history.filter(isRecord);
    for (const entry of history) {
      if (entry.action === "Simpan" && typeof entry.profit === "number" && entry.profit !== 0) {
        totalProfit = roundCoin((totalProfit ?? 0) - entry.profit);
        entry.profit = 0;
        entry.isLoss = false;
        migrated = true;
      }
    }
    stats.history = history;
  } else if (typeof parsed.lastFish === "string" && parsed.lastFish) {
    stats.history = [{ text: parsed.lastFish }];
  }
  if (totalProfit !== null) stats.totalProfit = totalProfit;
  return { stats, migrated };
}
