// KampungSebelah - Auto-Farm Minigame Koin Engine (logika murni, tanpa DOM/chrome)
// Solver & pemilih aksi untuk semua minigame berhadiah koin di /api/minigame.
import { formatMilliKoin, formatNumber } from "../../shared/format.ts";

export type MinigameId = "mancing" | "penalti" | "badminton" | "lari" | "renang" | "gym" | "basket";

export interface MinigameMetaEntry {
  readonly name: string;
  readonly mode: "finish_taps" | "step_kick" | "step_hit" | "finish_holds" | "finish_shots";
}

// Nama minigame = judul dari game (server juga mengirim `name` yang sama); dipertahankan apa adanya.
export const MINIGAME_META: Record<MinigameId, MinigameMetaEntry> = {
  mancing: { name: "Lomba mancing", mode: "finish_taps" },
  penalti: { name: "Adu penalti", mode: "step_kick" },
  badminton: { name: "Smash badminton", mode: "step_hit" },
  // ui-text-allow: game minigame names (same as server `name`)
  lari: { name: "Lari 400 m", mode: "finish_taps" },
  renang: { name: "Renang 50 m", mode: "finish_taps" },
  gym: { name: "Angkat beban", mode: "finish_holds" },
  basket: { name: "Tembakan basket", mode: "finish_shots" }
};

export const ALL_MINIGAMES: readonly MinigameId[] = Object.keys(MINIGAME_META) as MinigameId[];

export interface MinigameConfig {
  enabled: boolean;
  stopAtDailyCap: boolean;
  autoClaimPrize: boolean;
  enabledGames: Record<MinigameId, boolean>;
}

export interface MinigamePrize {
  readonly rank?: number;
  readonly amountMilli: number;
  readonly claimed: boolean;
}

export interface MinigameOverviewItem {
  readonly game: MinigameId;
  readonly name: string;
  readonly icon?: string;
  readonly projectId: string;
  readonly playsLeft: number;
  readonly playsPerDay: number;
  readonly maxRewardMilli: number;
  readonly prize?: MinigamePrize;
}

export interface MinigameOverview {
  readonly rewardTodayMilli: number;
  readonly rewardCapMilli: number;
  readonly games: MinigameOverviewItem[];
}

export interface MancingCastPlan {
  readonly windowMs?: unknown;
  readonly biteMs?: unknown;
}

export interface RenangStrokePlan {
  readonly t?: unknown;
  readonly k?: unknown;
}

export interface GymRepPlan {
  readonly fill?: unknown;
  readonly center?: unknown;
}

export interface BasketThrowPlan {
  readonly aimMs?: unknown;
  readonly powerMs?: unknown;
  readonly target?: unknown;
}

export interface MinigamePlan {
  readonly casts?: readonly MancingCastPlan[];
  readonly beats?: readonly unknown[];
  readonly strokes?: readonly RenangStrokePlan[];
  readonly reps?: readonly GymRepPlan[];
  readonly throws?: readonly BasketThrowPlan[];
  readonly shots?: unknown;
  readonly rallies?: unknown;
  readonly leans?: readonly unknown[];
}

export interface StrokeTap {
  readonly t: number;
  readonly k: "L" | "R" | "N";
}

export interface BasketShot {
  readonly a: number;
  readonly p: number;
}

export interface KickParams {
  readonly x: number;
  readonly y: number;
  readonly power: number;
}

export interface HitParams {
  readonly x: number;
  readonly y: number;
  readonly power: number;
}

export type MinigameSelection =
  | { readonly type: "prize"; readonly game: MinigameId; readonly amountMilli: number; readonly name: string }
  | { readonly type: "play"; readonly gameInfo: MinigameOverviewItem }
  | { readonly type: "done"; readonly reason: string };

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";

export function isMinigameId(v: unknown): v is MinigameId {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(MINIGAME_META, v);
}

export function createDefaultMinigameConfig(): MinigameConfig {
  return {
    enabled: false,
    stopAtDailyCap: true,
    autoClaimPrize: true,
    enabledGames: {
      mancing: true,
      penalti: true,
      badminton: true,
      lari: true,
      renang: true,
      gym: true,
      basket: true
    }
  };
}

/** Validasi konfigurasi tersimpan dari localStorage; selalu mulai dalam keadaan berhenti. */
export function parseMinigameConfig(raw: unknown): MinigameConfig {
  const cfg = createDefaultMinigameConfig();
  if (!isObject(raw)) return cfg;
  if (typeof raw.stopAtDailyCap === "boolean") cfg.stopAtDailyCap = raw.stopAtDailyCap;
  if (typeof raw.autoClaimPrize === "boolean") cfg.autoClaimPrize = raw.autoClaimPrize;
  if (isObject(raw.enabledGames)) {
    for (const key of ALL_MINIGAMES) {
      const val = raw.enabledGames[key];
      if (typeof val === "boolean") cfg.enabledGames[key] = val;
    }
  }
  cfg.enabled = false;
  return cfg;
}

/** Validasi respons GET /api/minigame sebelum dipakai runtime atau HUD. */
export function parseMinigameOverview(raw: unknown): MinigameOverview | null {
  if (!isObject(raw) || !Array.isArray(raw.games)) return null;
  const games: MinigameOverviewItem[] = [];
  for (const item of raw.games) {
    if (!isObject(item) || !isMinigameId(item.game)) continue;
    const prize = isObject(item.prize)
      ? {
          rank: typeof item.prize.rank === "number" ? item.prize.rank : undefined,
          amountMilli: Number(item.prize.amountMilli) || 0,
          claimed: Boolean(item.prize.claimed)
        }
      : undefined;
    games.push({
      game: item.game,
      name: typeof item.name === "string" && item.name ? item.name : MINIGAME_META[item.game].name,
      icon: typeof item.icon === "string" ? item.icon : undefined,
      projectId: typeof item.projectId === "string" ? item.projectId : "",
      playsLeft: Number(item.playsLeft) || 0,
      playsPerDay: Number(item.playsPerDay) || 0,
      maxRewardMilli: Number(item.maxRewardMilli) || 0,
      prize
    });
  }
  return {
    rewardTodayMilli: Number(raw.rewardTodayMilli) || 0,
    rewardCapMilli: Number(raw.rewardCapMilli) || 3000,
    games
  };
}

/**
 * Lomba Mancing: tap reaction ms within [0, windowMs * 0.4] for "sempurna".
 */
export function solveMancingTaps(casts: readonly MancingCastPlan[] | unknown): number[] {
  if (!Array.isArray(casts)) return [];
  return casts.map((c, idx) => {
    const windowMs = Math.max(200, Number(isObject(c) ? c.windowMs : undefined) || 600);
    const ratio = 0.2 + (idx % 3) * 0.04;
    return Math.max(25, Math.round(windowMs * ratio));
  });
}

/**
 * Lari 400m: tap timestamps matching plan.beats within perfect_ms (70ms).
 */
export function solveLariTaps(beats: readonly unknown[] | unknown): number[] {
  if (!Array.isArray(beats)) return [];
  return beats.map((b) => Math.round(Number(b) || 0));
}

/**
 * Renang 50m: stroke objects { t, k } matching plan.strokes within perfect_ms (80ms).
 */
export function solveRenangTaps(strokes: readonly RenangStrokePlan[] | unknown): StrokeTap[] {
  if (!Array.isArray(strokes)) return [];
  return strokes.map((s) => {
    const obj = isObject(s) ? s : null;
    const k = obj?.k === "L" || obj?.k === "R" || obj?.k === "N" ? obj.k : "L";
    return {
      t: Math.round(Number(obj?.t) || 0),
      k
    };
  });
}

/**
 * Angkat Beban (Gym): hold ms = round(fill * center) for "sempurna".
 */
export function solveGymHolds(reps: readonly GymRepPlan[] | unknown): number[] {
  if (!Array.isArray(reps)) return [];
  return reps.map((r) => {
    const obj = isObject(r) ? r : null;
    const fill = Number(obj?.fill) || 1400;
    const center = Number(obj?.center) || 0.7;
    return Math.round(fill * center);
  });
}

/**
 * Tembakan Basket: triangle wave f(period, ms) = 0.5 at 0.25 * aimMs,
 * and f(powerMs, p) = target at (target / 2) * powerMs for "swish" (3 pts).
 */
export function solveBasketShots(throwsList: readonly BasketThrowPlan[] | unknown): BasketShot[] {
  if (!Array.isArray(throwsList)) return [];
  return throwsList.map((t) => {
    const obj = isObject(t) ? t : null;
    const aimMs = Number(obj?.aimMs) || 1100;
    const powerMs = Number(obj?.powerMs) || 1000;
    const target = Math.max(0.1, Math.min(0.95, Number(obj?.target) || 0.65));
    return {
      a: Math.round(aimMs * 0.25),
      p: Math.round(powerMs * (target / 2))
    };
  });
}

const PENALTI_CORNERS: readonly KickParams[] = [
  { x: -0.82, y: 0.80, power: 0.86 },
  { x: 0.82, y: 0.80, power: 0.84 },
  { x: -0.78, y: 0.22, power: 0.88 },
  { x: 0.78, y: 0.22, power: 0.85 },
  { x: 0.84, y: 0.82, power: 0.83 }
];

/**
 * Adu Penalti: aim at top corners with power inside green zone [0.75, 0.94].
 */
export function choosePenaltiKick(index: number): KickParams {
  const idx = Math.abs(Number(index) || 0) % PENALTI_CORNERS.length;
  return PENALTI_CORNERS[idx]!;
}

/**
 * Smash Badminton: aim opposite to Pak Putra's lean ("L" -> right, "R" -> left).
 */
export function chooseBadmintonHit(leans: readonly unknown[] | unknown, index: number): HitParams {
  const lean = Array.isArray(leans) ? leans[index] : "L";
  const x = lean === "L" ? 0.82 : -0.82;
  const y = index % 2 === 0 ? 0.86 : 0.82;
  const power = 0.85 + (index % 3) * 0.02;
  return { x, y, power };
}

/**
 * Compute realistic server-safe wait duration in ms so backend does not reject as "terlalu cepat".
 */
export function computeWaitMs(
  game: MinigameId | string,
  plan: MinigamePlan | Record<string, unknown> | null | undefined,
  solved: readonly number[] | unknown
): number {
  if (game === "gym") {
    const holds = Array.isArray(solved) ? solved.map((n) => Number(n) || 0) : [];
    return holds.reduce((a, b) => a + b, 0) + Math.max(0, holds.length - 1) * 1100;
  }
  if (game === "lari") {
    const beats = Array.isArray(plan?.beats) ? plan.beats : [];
    const maxBeat = beats.length ? Math.max(...beats.map((b) => Number(b) || 0)) : 20000;
    return Math.min(Math.max(4000, maxBeat + 600), 28000);
  }
  if (game === "renang") {
    const strokes = Array.isArray(plan?.strokes) ? plan.strokes : [];
    const maxT = strokes.length
      ? Math.max(...strokes.map((s) => Number(isObject(s) ? s.t : undefined) || 0))
      : 20000;
    return Math.min(Math.max(4000, maxT + 600), 28000);
  }
  if (game === "mancing") {
    const casts = Array.isArray(plan?.casts) ? plan.casts : [];
    const totalBite = casts.reduce<number>(
      (acc, c) => acc + (Number(isObject(c) ? c.biteMs : undefined) || 2500) + 600,
      0
    );
    return Math.min(Math.max(5000, totalBite), 25000);
  }
  if (game === "basket") {
    const throwsList = Array.isArray(plan?.throws) ? plan.throws : [];
    const totalShot = throwsList.reduce<number>((acc, t) => {
      const obj = isObject(t) ? t : null;
      return acc + Math.round((Number(obj?.aimMs) || 1000) * 0.25 + (Number(obj?.powerMs) || 1000) * 0.35 + 450);
    }, 0);
    return Math.min(Math.max(4000, totalShot), 18000);
  }
  return 1200;
}

/**
 * Select next action from GET /api/minigame overview response.
 */
export function selectNextMinigame(
  overview: MinigameOverview | null | undefined,
  enabledGames: Partial<Record<MinigameId, boolean>> = {},
  options: { autoClaimPrize?: boolean; stopAtDailyCap?: boolean } = {}
): MinigameSelection {
  if (!overview || !Array.isArray(overview.games)) {
    return { type: "done", reason: "Minigame data isn't available." };
  }

  const autoClaimPrize = options.autoClaimPrize !== false;
  const stopAtDailyCap = options.stopAtDailyCap !== false;
  const rewardToday = Number(overview.rewardTodayMilli) || 0;
  const rewardCap = Number(overview.rewardCapMilli) || 3000;

  if (autoClaimPrize) {
    const prizeGame = overview.games.find(
      (g) => g && g.prize && !g.prize.claimed && enabledGames[g.game] !== false
    );
    if (prizeGame && prizeGame.prize) {
      return {
        type: "prize",
        game: prizeGame.game,
        amountMilli: prizeGame.prize.amountMilli || 0,
        name: prizeGame.name
      };
    }
  }

  if (stopAtDailyCap && rewardCap > 0 && rewardToday >= rewardCap) {
    return {
      type: "done",
      reason: `Daily koin cap reached (${formatNumber(rewardToday / 1000, 2)}/${formatMilliKoin(rewardCap)}).`
    };
  }

  const playable = overview.games.filter(
    (g) => g && g.game && g.projectId && (Number(g.playsLeft) || 0) > 0 && enabledGames[g.game] !== false
  );

  if (playable.length === 0) {
    return { type: "done", reason: "No plays left today for the selected minigames." };
  }

  playable.sort((a, b) => {
    const rDiff = (Number(b.maxRewardMilli) || 0) - (Number(a.maxRewardMilli) || 0);
    if (rDiff !== 0) return rDiff;
    return (Number(b.playsLeft) || 0) - (Number(a.playsLeft) || 0);
  });

  return { type: "play", gameInfo: playable[0]! };
}

/**
 * Respons yang berarti platform menolak/menahan otomasi (sesi tidak sah, dilarang, perlu
 * verifikasi manusia, atau dibatasi laju). Auto-farm berhenti dan tidak mencoba ulang.
 */
export const PLATFORM_HALT_STATUSES: ReadonlySet<number> = new Set([401, 403, 428, 429]);

export function isPlatformHalt(status: number): boolean {
  return PLATFORM_HALT_STATUSES.has(status);
}
