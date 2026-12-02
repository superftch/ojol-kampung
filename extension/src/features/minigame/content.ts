// KampungSebelah - Auto-Farm Minigame Koin Content Script (v1.0.0)
// Otomatisasi semua minigame berhadiah koin di /api/minigame:
// mancing, penalti, badminton, lari, renang, gym, basket (+ auto-klaim hadiah mingguan).
import { startFeature } from "../../shared/lifecycle.ts";
import {
  MINIGAME_META,
  chooseBadmintonHit,
  choosePenaltiKick,
  computeWaitMs,
  isPlatformHalt,
  parseMinigameConfig,
  parseMinigameOverview,
  selectNextMinigame,
  solveBasketShots,
  solveGymHolds,
  solveLariTaps,
  solveMancingTaps,
  solveRenangTaps,
  type BasketShot,
  type MinigameOverview,
  type MinigameOverviewItem,
  type MinigamePlan,
  type StrokeTap
} from "./engine.ts";
import { createMinigameHud, type MinigameHudController } from "./hud.ts";

const STORAGE_KEY = "ks_minigame_autofarm_v1";
const HUD_VISIBLE_KEY = "ks_minigame_hud_visible";

interface ApiResponse {
  ok: boolean;
  status: number;
  data: Record<string, unknown> | null;
}

type PlayResult =
  | { ok: true; score: number; rewardMilli: number }
  | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";

function extractErrorMessage(data: Record<string, unknown> | null, fallback: string): string {
  if (!data) return fallback;
  if (isObject(data.error) && typeof data.error.message === "string") return data.error.message;
  if (typeof data.error === "string") return data.error;
  return fallback;
}

function makeRequestId(): string {
  return `mg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function apiGet(path: string): Promise<ApiResponse> {
  const resp = await fetch(path, { credentials: "same-origin" });
  let data: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await resp.json();
    if (isObject(parsed)) data = parsed;
  } catch { /* respons bukan JSON */ }
  return { ok: resp.ok, status: resp.status, data };
}

async function apiPost(path: string, body: Record<string, unknown>): Promise<ApiResponse> {
  const resp = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  let data: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await resp.json();
    if (isObject(parsed)) data = parsed;
  } catch { /* respons bukan JSON */ }
  return { ok: resp.ok, status: resp.status, data };
}

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  console.log("[AutoMinigame] Content script v1.0.0 loaded");
  return startFeature((life) => {

    let savedRaw: unknown = null;
    try {
      savedRaw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    } catch { /* storage rusak: pakai default */ }
    const mgConfig = parseMinigameConfig(savedRaw);

    let isRunning = false;
    let stopRequested = false;
    let sessionCoinsMilli = 0;
    let sessionPlays = 0;
    let lastOverview: MinigameOverview | null = null;
    let currentActionText = "Siap auto-farm minigame";
    const logs: string[] = [];
    let hud: MinigameHudController | null = null;

    function saveSettings(): void {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            stopAtDailyCap: mgConfig.stopAtDailyCap,
            autoClaimPrize: mgConfig.autoClaimPrize,
            enabledGames: mgConfig.enabledGames
          })
        );
      } catch { /* storage penuh/diblokir */ }
    }

    function updateHUDView(): void {
      hud?.update({
        isRunning,
        currentActionText,
        sessionPlays,
        sessionCoinsMilli,
        lastOverview
      });
    }

    function addLog(msg: string): void {
      const t = new Date().toLocaleTimeString("id-ID", { hour12: false });
      logs.unshift(`[${t}] ${msg}`);
      if (logs.length > 30) logs.pop();
      hud?.renderLogs(logs);
    }

    async function sleepInterruptible(ms: number): Promise<boolean> {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (stopRequested || life.disposed) return false;
        const chunk = Math.min(250, Math.max(0, end - Date.now()));
        await new Promise<void>((resolve) => {
          life.timeout(resolve, chunk);
        });
      }
      return !stopRequested && !life.disposed;
    }

    // Penolakan/validasi platform menghentikan auto-farm (tidak dicoba ulang); pemain memutuskan lanjut.
    let haltReason: string | null = null;
    async function post(body: Record<string, unknown>): Promise<ApiResponse> {
      const res = await apiPost("/api/minigame", body);
      if (isPlatformHalt(res.status)) haltReason = `server menolak/menahan permintaan (HTTP ${res.status})`;
      return res;
    }

    async function playSingleMinigame(gameInfo: MinigameOverviewItem): Promise<PlayResult> {
      const { game, projectId, name } = gameInfo;
      currentActionText = `Memulai ${name}...`;
      updateHUDView();

      const startRes = await post({
        action: "start",
        projectId,
        requestId: makeRequestId(),
        game
      });

      if (!startRes.ok || typeof startRes.data?.playId !== "string") {
        return { ok: false, error: extractErrorMessage(startRes.data, `HTTP ${startRes.status}`) };
      }

      const playId = startRes.data.playId;
      const plan: MinigamePlan = isObject(startRes.data.plan) ? (startRes.data.plan as MinigamePlan) : {};

      // Step-by-step minigames: penalti & badminton
      if (game === "penalti") {
        const shots = Number(plan.shots) || 5;
        let finalResult: Record<string, unknown> | null = null;
        for (let i = 0; i < shots; i++) {
          if (stopRequested || life.disposed) return { ok: false, error: "Dihentikan" };
          currentActionText = `⚽ ${name} (${i + 1}/${shots})...`;
          updateHUDView();
          if (!(await sleepInterruptible(950))) return { ok: false, error: "Dihentikan" };

          const kick = choosePenaltiKick(i);
          const kRes = await post({
            action: "kick",
            playId,
            index: i,
            x: kick.x,
            y: kick.y,
            power: kick.power
          });
          if (!kRes.ok) {
            return { ok: false, error: extractErrorMessage(kRes.data, `Kick gagal (${kRes.status})`) };
          }
          if (isObject(kRes.data?.result)) finalResult = kRes.data.result;
        }
        return {
          ok: true,
          score: Number(finalResult?.score) || 0,
          rewardMilli: Number(finalResult?.rewardMilli) || 0
        };
      }

      if (game === "badminton") {
        const rallies = Number(plan.rallies) || 7;
        const leans = Array.isArray(plan.leans) ? plan.leans : [];
        let finalResult: Record<string, unknown> | null = null;
        for (let i = 0; i < rallies; i++) {
          if (stopRequested || life.disposed) return { ok: false, error: "Dihentikan" };
          currentActionText = `🏸 ${name} (${i + 1}/${rallies})...`;
          updateHUDView();
          if (!(await sleepInterruptible(950))) return { ok: false, error: "Dihentikan" };

          const hit = chooseBadmintonHit(leans, i);
          const hRes = await post({
            action: "hit",
            playId,
            index: i,
            x: hit.x,
            y: hit.y,
            power: hit.power
          });
          if (!hRes.ok) {
            return { ok: false, error: extractErrorMessage(hRes.data, `Hit gagal (${hRes.status})`) };
          }
          if (isObject(hRes.data?.result)) finalResult = hRes.data.result;
        }
        return {
          ok: true,
          score: Number(finalResult?.score) || 0,
          rewardMilli: Number(finalResult?.rewardMilli) || 0
        };
      }

      // Single-finish minigames: mancing, lari, renang, gym, basket
      const finishBody: Record<string, unknown> = { action: "finish", playId };
      let solvedData: number[] | StrokeTap[] | BasketShot[];

      if (game === "mancing") {
        solvedData = solveMancingTaps(plan.casts || []);
        finishBody.taps = solvedData;
      } else if (game === "lari") {
        solvedData = solveLariTaps(plan.beats || []);
        finishBody.taps = solvedData;
      } else if (game === "renang") {
        solvedData = solveRenangTaps(plan.strokes || []);
        finishBody.taps = solvedData;
      } else if (game === "gym") {
        solvedData = solveGymHolds(plan.reps || plan || []);
        finishBody.holds = solvedData;
      } else if (game === "basket") {
        solvedData = solveBasketShots(plan.throws || []);
        finishBody.shots = solvedData;
      } else {
        return { ok: false, error: `Game tidak dikenal: ${game}` };
      }

      const waitMs = computeWaitMs(game, plan, solvedData);
      const waitSec = Math.ceil(waitMs / 1000);
      currentActionText = `${MINIGAME_META[game]?.icon || "🎮"} Main ${name} (~${waitSec}d)...`;
      updateHUDView();

      if (!(await sleepInterruptible(waitMs))) return { ok: false, error: "Dihentikan" };

      const finRes = await post(finishBody);
      if (!finRes.ok) {
        return { ok: false, error: extractErrorMessage(finRes.data, `Finish gagal (${finRes.status})`) };
      }
      const detail = isObject(finRes.data?.detail) ? finRes.data.detail : null;
      if (detail?.invalid) {
        haltReason = "hasil ditolak validasi server";
        return { ok: false, error: "Ditolak server (terlalu cepat)" };
      }
      if (detail?.expired) return { ok: false, error: "Sesi permainan kedaluwarsa" };

      return {
        ok: true,
        score: Number(finRes.data?.score) || 0,
        rewardMilli: Number(finRes.data?.rewardMilli) || 0
      };
    }

    async function refreshOverview(): Promise<{ ok: boolean; status: number; data: MinigameOverview | null }> {
      const res = await apiGet("/api/minigame");
      const parsed = res.ok ? parseMinigameOverview(res.data) : null;
      if (parsed && !life.disposed) {
        lastOverview = parsed;
        updateHUDView();
      }
      return { ok: res.ok, status: res.status, data: parsed };
    }

    async function runAutoFarmLoop(): Promise<void> {
      if (isRunning || life.disposed) return;
      isRunning = true;
      haltReason = null;
      stopRequested = false;
      updateHUDView();

      try {
        while (!stopRequested && !life.disposed && mgConfig.enabled) {
          currentActionText = "Memeriksa daftar minigame...";
          updateHUDView();

          const ovRes = await refreshOverview();
          if (!ovRes.ok || !ovRes.data) {
            addLog(`⚠️ Gagal memuat /api/minigame (${ovRes.status})`);
            currentActionText = "Gagal memuat data minigame";
            break;
          }

          const next = selectNextMinigame(ovRes.data, mgConfig.enabledGames, {
            stopAtDailyCap: mgConfig.stopAtDailyCap,
            autoClaimPrize: mgConfig.autoClaimPrize
          });

          if (next.type === "done") {
            addLog(`✅ Selesai: ${next.reason}`);
            currentActionText = next.reason;
            mgConfig.enabled = false;
            break;
          }

          if (next.type === "prize") {
            currentActionText = `🏆 Klaim hadiah juara ${next.name}...`;
            updateHUDView();
            const pRes = await post({ action: "prize", game: next.game });
            if (pRes.ok) {
              sessionCoinsMilli += next.amountMilli;
              addLog(`🏆 Klaim hadiah ${next.name}: +${(next.amountMilli / 1000).toFixed(2)} koin`);
            } else {
              addLog(`⚠️ Gagal klaim hadiah ${next.name}`);
            }
            if (haltReason) {
              addLog(`⏸️ Auto-farm dihentikan: ${haltReason}. Periksa game, lalu mulai lagi secara manual.`);
              currentActionText = "Dihentikan: ditolak server";
              break;
            }
            await sleepInterruptible(800);
            continue;
          }

          const g = next.gameInfo;
          const res = await playSingleMinigame(g);
          if (res.ok) {
            sessionPlays += 1;
            sessionCoinsMilli += res.rewardMilli;
            addLog(`${g.icon || "🎮"} ${g.name}: skor ${res.score}, +${(res.rewardMilli / 1000).toFixed(2)} koin`);
          } else {
            addLog(`❌ ${g.name}: ${res.error}`);
            if (stopRequested || life.disposed) break;
            if (haltReason) {
              addLog(`⏸️ Auto-farm dihentikan: ${haltReason}. Periksa game, lalu mulai lagi secara manual.`);
              currentActionText = "Dihentikan: ditolak server";
              break;
            }
            await sleepInterruptible(1500);
          }
          await sleepInterruptible(900);
        }
      } finally {
        isRunning = false;
        mgConfig.enabled = false;
        if (!life.disposed) {
          await refreshOverview().catch(() => {});
          updateHUDView();
        }
      }
    }

    function applyVisibility(visible: boolean): void {
      hud?.setVisible(visible);
      if (visible) void refreshOverview();
    }

    function mountHUD(): void {
      if (life.disposed || hud) return;
      hud = createMinigameHud(
        mgConfig,
        {
          onToggleGame(key, enabled) {
            mgConfig.enabledGames[key] = enabled;
            saveSettings();
          },
          onToggleStopAtCap(enabled) {
            mgConfig.stopAtDailyCap = enabled;
            saveSettings();
          },
          onToggleAutoClaim(enabled) {
            mgConfig.autoClaimPrize = enabled;
            saveSettings();
          },
          onStartStop() {
            if (isRunning) {
              stopRequested = true;
              mgConfig.enabled = false;
              addLog("⏹ Menghentikan Auto-Farm...");
              updateHUDView();
            } else {
              mgConfig.enabled = true;
              addLog("▶ Memulai Auto-Farm semua minigame...");
              void runAutoFarmLoop();
            }
          },
          onRefresh() {
            void refreshOverview();
          },
          onClose() {
            applyVisibility(false);
            if (typeof chrome !== "undefined" && chrome.storage?.local) {
              chrome.storage.local.set({ [HUD_VISIBLE_KEY]: false });
            }
          }
        },
        life
      );

      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get([HUD_VISIBLE_KEY], (res) => {
          if (life.disposed) return;
          applyVisibility(Boolean(res?.[HUD_VISIBLE_KEY]));
        });
        if (chrome.storage?.onChanged) {
          const onStorageChanged = (
            changes: Record<string, chrome.storage.StorageChange>,
            area: string
          ): void => {
            if (area === "local" && changes[HUD_VISIBLE_KEY]) {
              applyVisibility(Boolean(changes[HUD_VISIBLE_KEY].newValue));
            }
          };
          chrome.storage.onChanged.addListener(onStorageChanged);
          life.add(() => chrome.storage.onChanged.removeListener(onStorageChanged));
        }
      }

      updateHUDView();
    }

    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", mountHUD);
    } else {
      mountHUD();
    }

    life.add(() => {
      stopRequested = true;
      mgConfig.enabled = false;
      hud = null;
    });
  });
}
