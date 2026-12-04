// KampungSebelah - Auto-Farm Minigame Koin Content Script (v1.0.0)
// Otomatisasi semua minigame berhadiah koin di /api/minigame:
// mancing, penalti, badminton, lari, renang, gym, basket (+ auto-klaim hadiah mingguan).
import { startFeature } from "../../shared/lifecycle.ts";
import { formatDuration, formatMilliKoinDelta } from "../../shared/format.ts";
import { logEntry, type LogEntry, type Tone } from "../../shared/hud-shell.ts";
import { trackRunState } from "../../shared/run-state.ts";
import { isAuthStatus, MESSAGE, type ExecutionState } from "../../shared/ui-text.ts";
import {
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
import {
  MINIGAME_TEXT, createMinigameHud, mountMinigameWorkspaceView,
  type MinigameHudController, type MinigameHudHandlers, type MinigameHudState, type MinigameViewModel
} from "./hud.ts";
import { createViewStore } from "../../shared/view-store.ts";
import { workspaceHost, type WorkspaceHost } from "../../shared/workspace/host.ts";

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

/** Pesan galat ramah pengguna; detail teknis (kode HTTP) hanya di console. */
export const MINIGAME_ERROR = {
  loadQuota: "Couldn't load Minigame quota. Try Refresh."
} as const;

/** "Stopped: the server refused the request." */
export const haltStatus = (reason: string): string => `Stopped: ${reason}.`;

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

export interface MinigameStartOptions {
  /** Presentasi: workspace (bawaan) atau panel lama (hanya dipakai tes perilaku mesin). Tidak pernah keduanya. */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

/** Penyegaran kuota (GET baca-saja) saat tampilan workspace dipasang paling sering sekali per 15 detik. */
export const SHOW_REFRESH_MIN_MS = 15000;

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(options: MinigameStartOptions = {}): () => void {
  const presentation = options.presentation ?? "workspace";
  const host = options.host ?? workspaceHost;
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  console.log("[AutoMinigame] Content script v1.0.0 loaded");
  return startFeature((life) => {
    const reportRun = trackRunState(life, "minigame");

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
    let currentActionText: string = MESSAGE.readyPressStart;
    let currentActionTone: Tone | undefined;
    /** Hasil run terakhir (null = belum pernah jalan): Completed/Stopped/Failed sampai Start lagi. */
    let lastOutcome: Exclude<ExecutionState, "running" | "ready" | "waiting" | "paused"> | null = null;
    const logs: LogEntry[] = [];
    let hud: MinigameHudController | null = null;
    let lastRefreshAt = 0;
    /** R7A.2: pemuatan kuota terakhir ditolak (401/403). Hanya presentasi. */
    let signedOut = false;
    const hudState = (): MinigameHudState => ({
      isRunning,
      runState: isRunning ? "running" : lastOutcome ?? "ready",
      signedOut,
      currentActionText,
      currentActionTone,
      sessionPlays,
      sessionCoinsMilli,
      lastOverview
    });
    /** View model (R6.2A): hanya dibuat untuk presentasi workspace. */
    const viewStore = presentation === "workspace"
      ? createViewStore<MinigameViewModel>({ config: mgConfig, state: hudState(), logs: [] })
      : null;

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
      const state = hudState();
      reportRun(state.runState);
      hud?.update(state);
      viewStore?.set({ config: mgConfig, state, logs: [...logs] });
    }

    function addLog(msg: string, tone?: Tone): void {
      logs.unshift(logEntry(msg, tone));
      if (logs.length > 30) logs.pop();
      hud?.renderLogs(logs);
      if (viewStore) viewStore.set({ ...viewStore.get(), logs: [...logs] });
    }

    function setStatus(text: string, tone?: Tone): void {
      currentActionText = text;
      currentActionTone = tone;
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
      if (isPlatformHalt(res.status)) {
        haltReason = "the server refused the request";
        console.warn(`[AutoMinigame] platform halt: HTTP ${res.status}`);
      }
      return res;
    }

    async function playSingleMinigame(gameInfo: MinigameOverviewItem): Promise<PlayResult> {
      const { game, projectId, name } = gameInfo;
      setStatus(`Starting ${name}…`);
      updateHUDView();

      const startRes = await post({
        action: "start",
        projectId,
        requestId: makeRequestId(),
        game
      });

      if (!startRes.ok || typeof startRes.data?.playId !== "string") {
        console.warn(`[AutoMinigame] start ${game}: HTTP ${startRes.status}`);
        return { ok: false, error: extractErrorMessage(startRes.data, "Couldn't start the game.") };
      }

      const playId = startRes.data.playId;
      const plan: MinigamePlan = isObject(startRes.data.plan) ? (startRes.data.plan as MinigamePlan) : {};

      // Step-by-step minigames: penalti & badminton
      if (game === "penalti") {
        const shots = Number(plan.shots) || 5;
        let finalResult: Record<string, unknown> | null = null;
        for (let i = 0; i < shots; i++) {
          if (stopRequested || life.disposed) return { ok: false, error: "Stopped." };
          setStatus(`${name} · kick ${i + 1}/${shots}…`);
          updateHUDView();
          if (!(await sleepInterruptible(950))) return { ok: false, error: "Stopped." };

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
            console.warn(`[AutoMinigame] kick: HTTP ${kRes.status}`);
            return { ok: false, error: extractErrorMessage(kRes.data, "Kick failed.") };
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
          if (stopRequested || life.disposed) return { ok: false, error: "Stopped." };
          setStatus(`${name} · rally ${i + 1}/${rallies}…`);
          updateHUDView();
          if (!(await sleepInterruptible(950))) return { ok: false, error: "Stopped." };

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
            console.warn(`[AutoMinigame] hit: HTTP ${hRes.status}`);
            return { ok: false, error: extractErrorMessage(hRes.data, "Hit failed.") };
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
        return { ok: false, error: `Unknown game: ${game}` };
      }

      const waitMs = computeWaitMs(game, plan, solvedData);
      const waitSec = Math.ceil(waitMs / 1000);
      setStatus(`Playing ${name} (~${formatDuration(waitSec * 1000)})…`);
      updateHUDView();

      if (!(await sleepInterruptible(waitMs))) return { ok: false, error: "Stopped." };

      const finRes = await post(finishBody);
      if (!finRes.ok) {
        console.warn(`[AutoMinigame] finish ${game}: HTTP ${finRes.status}`);
        return { ok: false, error: extractErrorMessage(finRes.data, "Couldn't submit the result.") };
      }
      const detail = isObject(finRes.data?.detail) ? finRes.data.detail : null;
      if (detail?.invalid) {
        haltReason = "the server rejected the result";
        return { ok: false, error: "The server rejected the result (too fast)." };
      }
      if (detail?.expired) return { ok: false, error: "The play session expired." };

      return {
        ok: true,
        score: Number(finRes.data?.score) || 0,
        rewardMilli: Number(finRes.data?.rewardMilli) || 0
      };
    }

    async function refreshOverview(): Promise<{ ok: boolean; status: number; data: MinigameOverview | null }> {
      lastRefreshAt = Date.now();
      const res = await apiGet("/api/minigame");
      const parsed = res.ok ? parseMinigameOverview(res.data) : null;
      // Cooldown tampilan (C-01) hanya berlaku setelah pemuatan berhasil: muat awal yang gagal dicoba lagi saat dibuka.
      if (!parsed) lastRefreshAt = 0;
      if (life.disposed) return { ok: res.ok, status: res.status, data: parsed };
      signedOut = !parsed && isAuthStatus(res.status);
      if (parsed) {
        lastOverview = parsed;
      } else if (!isRunning) {
        // R7A.2: gagal muat tidak lagi diam (tanda hubung tanpa penjelasan). Kuota terakhir tetap tampil.
        setStatus(signedOut ? MESSAGE.signedOut : MINIGAME_ERROR.loadQuota, signedOut ? "warn" : "fail");
      }
      updateHUDView();
      return { ok: res.ok, status: res.status, data: parsed };
    }

    async function runAutoFarmLoop(): Promise<void> {
      if (isRunning || life.disposed) return;
      isRunning = true;
      haltReason = null;
      stopRequested = false;
      lastOutcome = null;
      updateHUDView();

      try {
        while (!stopRequested && !life.disposed && mgConfig.enabled) {
          setStatus("Checking Minigame quota…");
          updateHUDView();

          const ovRes = await refreshOverview();
          if (!ovRes.ok || !ovRes.data) {
            console.warn(`[AutoMinigame] overview: HTTP ${ovRes.status}`);
            addLog(signedOut ? MESSAGE.signedOut : MINIGAME_ERROR.loadQuota, signedOut ? "warn" : "fail");
            setStatus(signedOut ? MESSAGE.signedOut : MINIGAME_ERROR.loadQuota, signedOut ? "warn" : "fail");
            lastOutcome = "failed";
            break;
          }

          const next = selectNextMinigame(ovRes.data, mgConfig.enabledGames, {
            stopAtDailyCap: mgConfig.stopAtDailyCap,
            autoClaimPrize: mgConfig.autoClaimPrize
          });

          if (next.type === "done") {
            addLog(next.reason, "ok");
            setStatus(next.reason, "ok");
            lastOutcome = "completed";
            mgConfig.enabled = false;
            break;
          }

          if (next.type === "prize") {
            setStatus(`Claiming the ${next.name} weekly prize…`);
            updateHUDView();
            const pRes = await post({ action: "prize", game: next.game });
            if (pRes.ok) {
              sessionCoinsMilli += next.amountMilli;
              addLog(`${next.name} weekly prize claimed: ${formatMilliKoinDelta(next.amountMilli)}`, "ok");
            } else {
              console.warn(`[AutoMinigame] prize ${next.game}: HTTP ${pRes.status}`);
              addLog(`Couldn't claim the ${next.name} weekly prize.`, "warn");
            }
            if (haltReason) {
              addLog(`${haltStatus(haltReason)} Check the game, then press Start again.`, "warn");
              setStatus(haltStatus(haltReason), "warn");
              lastOutcome = "stopped";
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
            addLog(`${g.name}: score ${res.score}, ${formatMilliKoinDelta(res.rewardMilli)}`, "ok");
          } else {
            addLog(`${g.name}: ${res.error}`, "fail");
            if (stopRequested || life.disposed) break;
            if (haltReason) {
              addLog(`${haltStatus(haltReason)} Check the game, then press Start again.`, "warn");
              setStatus(haltStatus(haltReason), "warn");
              lastOutcome = "stopped";
              break;
            }
            await sleepInterruptible(1500);
          }
          await sleepInterruptible(900);
        }
      } finally {
        isRunning = false;
        mgConfig.enabled = false;
        if (stopRequested && !lastOutcome) {
          lastOutcome = "stopped";
          setStatus("Stopped. Press Start to play again.", "info");
        }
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

    const handlers: MinigameHudHandlers = {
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
          addLog("Stopping…", "info");
          updateHUDView();
        } else {
          mgConfig.enabled = true;
          addLog("Started. Playing the selected minigames.", "info");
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
    };

    /**
     * Presentasi workspace (R6.2A): tampilan dipasang/dilepas oleh workspace dengan lifecycle per-mount.
     * Penyegaran kuota saat dipasang setara dengan "panel ditampilkan" di panel lama, tetapi dibatasi
     * sekali per SHOW_REFRESH_MIN_MS agar berpindah tampilan tidak memicu GET berulang.
     */
    function mountWorkspace(): void {
      if (life.disposed || !viewStore) return;
      const activity = host.register({
        id: "minigame",
        label: MINIGAME_TEXT.title,
        icon: "minigame",
        followsContext: false,
        mount(container, viewLife) {
          mountMinigameWorkspaceView(container, handlers, viewStore, viewLife);
          if (Date.now() - lastRefreshAt >= SHOW_REFRESH_MIN_MS) void refreshOverview();
        }
      });
      activity.setAvailable(true);
      life.add(() => activity.dispose());
      updateHUDView();
    }

    function mountHUD(): void {
      if (life.disposed || hud) return;
      hud = createMinigameHud(mgConfig, handlers, life);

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

    const mount = presentation === "workspace" ? mountWorkspace : mountHUD;
    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", mount);
    } else {
      mount();
    }

    life.add(() => {
      stopRequested = true;
      mgConfig.enabled = false;
      hud = null;
    });
  });
}
