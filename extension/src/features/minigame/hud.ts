// KampungSebelah - Auto-Farm Minigame HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { escapeHtml } from "../../shared/html.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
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
  readonly currentActionText: string;
  readonly sessionPlays: number;
  readonly sessionCoinsMilli: number;
  readonly lastOverview: MinigameOverview | null;
}

export interface MinigameHudController {
  setVisible(visible: boolean): void;
  update(state: MinigameHudState): void;
  renderLogs(logs: readonly string[]): void;
}

export const MINIGAME_HUD_ID = "ks-minigame-hud";
const HUD_POS_STORAGE_KEY = "ks_hud_pos_minigame";

export function createMinigameHud(
  config: MinigameConfig,
  handlers: MinigameHudHandlers,
  life: Lifecycle
): MinigameHudController | null {
  if (document.getElementById(MINIGAME_HUD_ID)) return null;

  const hud = document.createElement("div");
  hud.id = MINIGAME_HUD_ID;
  hud.className = "ks-hud";
  hud.setAttribute?.("aria-labelledby", "ks-minigame-hud-title");
  hud.setAttribute?.("role", "region");
  hud.style.cssText =
    "position:fixed;--hud-top:min(90px, 18dvh);top:var(--hud-top);right:var(--hud-gutter, 18px);width:320px;z-index:999998;display:none;";

  const rowsHtml = ALL_MINIGAMES.map((key) => {
    const m = MINIGAME_META[key];
    const checked = config.enabledGames[key] !== false ? "checked" : "";
    return `
      <label class="ks-hud__row">
        <span style="display:flex;align-items:center;gap:6px;">
          <input type="checkbox" id="ks-mg-chk-${key}" ${checked} style="margin:0;" />
          <span>${m.icon} ${m.name}</span>
        </span>
        <span id="ks-mg-quota-${key}" class="ks-mg-quota" title="Sisa main hari ini">-/-</span>
      </label>
    `;
  }).join("");

  hud.innerHTML = `
    <header id="ks-mg-header" class="ks-hud__header">
      <div class="ks-hud__heading">
        <h2 id="ks-minigame-hud-title" class="ks-hud__title">Auto Minigame</h2>
        <span id="ks-mg-badge" class="ks-hud__badge">Nonaktif</span>
      </div>
      <div class="ks-hud__tools">
        <button id="ks-mg-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-mg-body" aria-expanded="true"></button>
        <button id="ks-mg-close" class="ks-hud__icon" type="button" aria-label="Sembunyikan panel">×</button>
      </div>
    </header>
    <div id="ks-mg-body" class="ks-hud__body ks-hud__stack">
      <div id="ks-mg-status" class="ks-hud__status" role="status">Siap auto-farm minigame</div>
      <div class="ks-hud__stats">
        <div class="ks-hud__stat">
          <span class="ks-hud__stat-label">Koin hari ini</span>
          <span id="ks-mg-cap" class="ks-hud__stat-value" data-tone="coin">0.00 / 3.00</span>
        </div>
        <div class="ks-hud__stat">
          <span class="ks-hud__stat-label">Sesi</span>
          <span id="ks-mg-session" class="ks-hud__stat-value">0x · +0.00</span>
        </div>
      </div>
      <div class="ks-hud__section" style="display:grid;gap:2px;">
        ${rowsHtml}
      </div>
      <div class="ks-hud__options" style="grid-template-columns:1fr;">
        <label><input type="checkbox" id="ks-mg-stop-cap" ${config.stopAtDailyCap ? "checked" : ""} style="margin:0;" /><span>Stop saat batas koin harian penuh</span></label>
        <label><input type="checkbox" id="ks-mg-claim-prize" ${config.autoClaimPrize ? "checked" : ""} style="margin:0;" /><span>Klaim hadiah juara mingguan</span></label>
      </div>
      <div class="ks-hud__actions ks-hud__actions--tools" style="grid-template-columns:1fr auto;">
        <button type="button" id="ks-mg-btn-start" class="ks-hud__primary">▶ Mulai Farm</button>
        <button type="button" id="ks-mg-btn-refresh" class="ks-hud__icon-btn" title="Perbarui kuota" aria-label="Perbarui kuota">🔄</button>
      </div>
      <div id="ks-mg-log-list" class="ks-hud__log" aria-label="Log aktivitas" aria-live="polite">
        <div>[Sistem] Auto-Farm Minigame siap.</div>
      </div>
    </div>
  `;

  document.body.appendChild(hud);
  life.add(() => {
    if (typeof hud.remove === "function") hud.remove();
  });

  const header = document.getElementById("ks-mg-header") ?? undefined;
  life.add(makeDraggable(hud, { handle: header, storageKey: HUD_POS_STORAGE_KEY, margin: 8 }));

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

  let minimized = false;
  const minBtn = document.getElementById("ks-mg-min");
  if (minBtn) {
    minBtn.onclick = () => {
      minimized = !minimized;
      const body = document.getElementById("ks-mg-body");
      if (body) body.style.display = minimized ? "none" : "";
      minBtn.ariaExpanded = String(!minimized);
    };
  }

  const closeBtn = document.getElementById("ks-mg-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();

  return {
    setVisible(visible: boolean): void {
      hud.style.display = visible ? "block" : "none";
    },

    update(state: MinigameHudState): void {
      const badge = document.getElementById("ks-mg-badge");
      if (badge) {
        badge.textContent = state.isRunning ? "Farming" : "Nonaktif";
        badge.dataset.live = String(state.isRunning);
      }

      const btnStart = document.getElementById("ks-mg-btn-start");
      if (btnStart) {
        btnStart.textContent = state.isRunning ? "⏹ Berhenti" : "▶ Mulai Farm";
        btnStart.dataset.action = state.isRunning ? "stop" : "";
      }

      const hudEl = document.getElementById(MINIGAME_HUD_ID);
      if (hudEl) {
        hudEl.dataset.run = state.isRunning ? "on" : "off";
      }

      const capEl = document.getElementById("ks-mg-cap");
      if (capEl && state.lastOverview) {
        const today = (Number(state.lastOverview.rewardTodayMilli) || 0) / 1000;
        const cap = (Number(state.lastOverview.rewardCapMilli) || 3000) / 1000;
        capEl.textContent = `${today.toFixed(2)} / ${cap.toFixed(2)}`;
      }

      const sessEl = document.getElementById("ks-mg-session");
      if (sessEl) {
        sessEl.textContent = `${state.sessionPlays}x · +${(state.sessionCoinsMilli / 1000).toFixed(2)}`;
      }

      const statusEl = document.getElementById("ks-mg-status");
      if (statusEl) {
        statusEl.textContent = state.currentActionText;
      }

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
            quotaEl.textContent = "-/-";
            quotaEl.dataset.left = "no";
          }
        }
      }
    },

    renderLogs(logs: readonly string[]): void {
      const list = document.getElementById("ks-mg-log-list");
      if (list) {
        list.innerHTML = logs.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
      }
    }
  };
}
