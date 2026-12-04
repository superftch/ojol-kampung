// KampungSebelah - Minigame HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey, setToneText, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { formatMilliKoin, formatMilliKoinDelta, formatNumber } from "../../shared/format.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
import {
  ALL_MINIGAMES,
  MINIGAME_META,
  type MinigameConfig,
  type MinigameId,
  type MinigameOverview,
  type MinigameOverviewItem
} from "./engine.ts";

export interface MinigameHudHandlers {
  onToggleGame(key: MinigameId, enabled: boolean): void;
  onToggleStopAtCap(enabled: boolean): void;
  onToggleAutoClaim(enabled: boolean): void;
  onStartStop(): void;
  onRefresh(): void;
  onClose(): void;
}

export interface MinigameHudState {
  readonly isRunning: boolean;
  /** Status eksekusi yang sama dengan yang dilaporkan ke popup (trackRunState). */
  readonly runState: ExecutionState;
  readonly currentActionText: string;
  readonly currentActionTone?: Tone;
  readonly sessionPlays: number;
  readonly sessionCoinsMilli: number;
  readonly lastOverview: MinigameOverview | null;
}

export interface MinigameHudController {
  setVisible(visible: boolean): void;
  update(state: MinigameHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

/** Teks khusus panel Minigame (CONTENT-GUIDELINES). Nama minigame tetap dari game. */
export const MINIGAME_TEXT = {
  title: "Minigame",
  playsLeftTitle: "Plays left today",
  earnedToday: "Earned today",
  session: "This session",
  stopAtCap: "Stop at the daily koin cap",
  claimPrize: "Claim weekly champion prizes",
  refreshQuota: "Refresh quota",
  activityLog: "Activity log",
  startButton: "Start",
  stopButton: "Stop"
} as const;

/** "0.50 / 3.00 koin" — nilai overview adalah milli-koin server. */
export function formatMinigameCap(overview: Pick<MinigameOverview, "rewardTodayMilli" | "rewardCapMilli">): string {
  const today = Number(overview.rewardTodayMilli) || 0;
  const cap = Number(overview.rewardCapMilli) || 3000;
  return `${formatNumber(today / 1000, 2)} / ${formatMilliKoin(cap)}`;
}

/** "3 plays · +2.88 koin" — sessionCoinsMilli dalam milli-koin. */
export function formatMinigameSession(plays: number, coinsMilli: number): string {
  return `${plays} ${plays === 1 ? "play" : "plays"} · ${formatMilliKoinDelta(coinsMilli)}`;
}

export const MINIGAME_HUD_ID = "ks-minigame-hud";
export const HUD_POS_STORAGE_KEY = "ks_hud_pos_minigame";

export function createMinigameHud(
  config: MinigameConfig,
  handlers: MinigameHudHandlers,
  life: Lifecycle
): MinigameHudController | null {
  if (document.getElementById(MINIGAME_HUD_ID)) return null;

  const hud = document.createElement("div");
  hud.id = MINIGAME_HUD_ID;
  hud.className = "ks-hud";
  hud.dataset.activity = "minigame";
  hud.setAttribute?.("aria-labelledby", "ks-minigame-hud-title");
  hud.setAttribute?.("role", "region");
  Object.assign(hud.style, { position: "fixed", top: "var(--hud-top, 76px)", right: "var(--hud-gutter, 16px)", width: "320px", display: "none" });

  const rowsHtml = ALL_MINIGAMES.map((key) => {
    const m = MINIGAME_META[key];
    const checked = config.enabledGames[key] !== false ? "checked" : "";
    return `
      <label class="ks-hud__row">
        <span class="ks-hud__inline">
          <input type="checkbox" id="ks-mg-chk-${key}" ${checked} />
          <span>${m.name}</span>
        </span>
        <span id="ks-mg-quota-${key}" class="ks-mg-quota" title="${MINIGAME_TEXT.playsLeftTitle}">–</span>
      </label>
    `;
  }).join("");

  hud.innerHTML = `
    <header id="ks-mg-header" class="ks-hud__header">
      <div class="ks-hud__heading">
        <h2 id="ks-minigame-hud-title" class="ks-hud__title kp-with-icon">${icon("minigame", { size: "lg" })}${MINIGAME_TEXT.title}</h2>
        <span id="ks-mg-badge" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
      </div>
      <div class="ks-hud__tools">
        <button id="ks-mg-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-mg-body" aria-expanded="true"></button>
        <button id="ks-mg-close" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.hidePanel}" title="${UI_TEXT.hidePanel}">${icon("close")}</button>
      </div>
    </header>
    <div id="ks-mg-body" class="ks-hud__body ks-hud__stack">
      <div id="ks-mg-status" class="ks-hud__status" role="status">${MESSAGE.readyPressStart}</div>
      <div class="ks-hud__stats">
        <div class="ks-hud__stat">
          <span class="ks-hud__stat-label">${MINIGAME_TEXT.earnedToday}</span>
          <span id="ks-mg-cap" class="ks-hud__stat-value" data-tone="coin">${formatMinigameCap({ rewardTodayMilli: 0, rewardCapMilli: 3000 })}</span>
        </div>
        <div class="ks-hud__stat">
          <span class="ks-hud__stat-label">${MINIGAME_TEXT.session}</span>
          <span id="ks-mg-session" class="ks-hud__stat-value">${formatMinigameSession(0, 0)}</span>
        </div>
      </div>
      <div class="ks-hud__section ks-hud__list">
        ${rowsHtml}
      </div>
      <div class="ks-hud__options ks-hud__options--single">
        <label><input type="checkbox" id="ks-mg-stop-cap" ${config.stopAtDailyCap ? "checked" : ""} /><span>${MINIGAME_TEXT.stopAtCap}</span></label>
        <label><input type="checkbox" id="ks-mg-claim-prize" ${config.autoClaimPrize ? "checked" : ""} /><span>${MINIGAME_TEXT.claimPrize}</span></label>
      </div>
      <div class="ks-hud__actions ks-hud__actions--tools ks-hud__actions--pair">
        <button type="button" id="ks-mg-btn-start" class="ks-hud__primary">${MINIGAME_TEXT.startButton}</button>
        <button type="button" id="ks-mg-btn-refresh" class="ks-hud__icon-btn" title="${MINIGAME_TEXT.refreshQuota}" aria-label="${MINIGAME_TEXT.refreshQuota}">${icon("refresh")}</button>
      </div>
      <div id="ks-mg-log-list" class="ks-hud__log" aria-label="${MINIGAME_TEXT.activityLog}" aria-live="polite">
        <span>${MESSAGE.noActivityYet}</span>
      </div>
    </div>
  `;

  document.body.appendChild(hud);
  life.add(() => {
    if (typeof hud.remove === "function") hud.remove();
  });

  const header = document.getElementById("ks-mg-header") ?? undefined;
  life.add(makeDraggable(hud, { handle: header, storageKey: HUD_POS_STORAGE_KEY, margin: 8, dock: { order: 40 } }));

  for (const key of ALL_MINIGAMES) {
    const chk = document.getElementById(`ks-mg-chk-${key}`) as HTMLInputElement | null;
    if (chk) {
      chk.onchange = () => handlers.onToggleGame(key, Boolean(chk.checked));
    }
  }

  const stopCapChk = document.getElementById("ks-mg-stop-cap") as HTMLInputElement | null;
  if (stopCapChk) {
    stopCapChk.onchange = () => handlers.onToggleStopAtCap(Boolean(stopCapChk.checked));
  }

  const claimPrizeChk = document.getElementById("ks-mg-claim-prize") as HTMLInputElement | null;
  if (claimPrizeChk) {
    claimPrizeChk.onchange = () => handlers.onToggleAutoClaim(Boolean(claimPrizeChk.checked));
  }

  const startBtn = document.getElementById("ks-mg-btn-start");
  if (startBtn) startBtn.onclick = () => handlers.onStartStop();

  const refreshBtn = document.getElementById("ks-mg-btn-refresh");
  if (refreshBtn) refreshBtn.onclick = () => handlers.onRefresh();

  bindMinimize({
    button: document.getElementById("ks-mg-min"),
    body: document.getElementById("ks-mg-body"),
    storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY)
  });
  const renderLogs = createLogRenderer(document.getElementById("ks-mg-log-list"), { emptyText: MESSAGE.noActivityYet });

  const closeBtn = document.getElementById("ks-mg-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();

  return {
    setVisible(visible: boolean): void {
      hud.style.display = visible ? "block" : "none";
      refreshDock();
    },

    update(state: MinigameHudState): void {
      syncHideButton(closeBtn, state.isRunning);
      const badge = document.getElementById("ks-mg-badge");
      if (badge) {
        badge.textContent = EXECUTION_LABEL[state.runState];
        badge.dataset.live = String(state.isRunning);
      }

      const btnStart = document.getElementById("ks-mg-btn-start");
      if (btnStart) {
        btnStart.textContent = state.isRunning ? MINIGAME_TEXT.stopButton : MINIGAME_TEXT.startButton;
        btnStart.dataset.action = state.isRunning ? "stop" : "";
      }

      const hudEl = document.getElementById(MINIGAME_HUD_ID);
      if (hudEl) {
        hudEl.dataset.run = state.isRunning ? "on" : "off";
      }

      const capEl = document.getElementById("ks-mg-cap");
      if (capEl && state.lastOverview) {
        capEl.textContent = formatMinigameCap(state.lastOverview);
      }

      const sessEl = document.getElementById("ks-mg-session");
      if (sessEl) {
        sessEl.textContent = formatMinigameSession(state.sessionPlays, state.sessionCoinsMilli);
      }

      const statusEl = document.getElementById("ks-mg-status");
      setToneText(statusEl, state.currentActionText, state.currentActionTone);

      const gamesMap: Partial<Record<MinigameId, MinigameOverviewItem>> = {};
      if (Array.isArray(state.lastOverview?.games)) {
        for (const g of state.lastOverview.games) gamesMap[g.game] = g;
      }

      for (const key of ALL_MINIGAMES) {
        const quotaEl = document.getElementById(`ks-mg-quota-${key}`);
        if (quotaEl) {
          const info = gamesMap[key];
          if (info) {
            quotaEl.textContent = `${info.playsLeft}/${info.playsPerDay}`;
            quotaEl.dataset.left = info.playsLeft > 0 ? "yes" : "no";
          } else {
            quotaEl.textContent = "–";
            quotaEl.dataset.left = "no";
          }
        }
      }
    },

    renderLogs
  };
}
