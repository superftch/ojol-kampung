// KampungSebelah - Minigame HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, createLogRenderer, markPrerequisite, minimizeStorageKey, setToneText, switchRow, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { formatMilliKoin, formatMilliKoinDelta, formatNumber } from "../../shared/format.ts";
import { AUTH_LABEL, EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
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
  /** R7A.2: sesi game berakhir (401/403). Lencana tidak boleh menyatakan Ready. */
  readonly signedOut?: boolean;
  readonly currentActionText: string;
  readonly currentActionTone?: Tone;
  readonly sessionPlays: number;
  readonly sessionCoinsMilli: number;
  readonly lastOverview: MinigameOverview | null;
}

/** View model presentasi Minigame (R6.2A): ditulis mesin, dibaca panel lama ATAU tampilan workspace. */
export interface MinigameViewModel {
  config: MinigameConfig;
  state: MinigameHudState;
  logs: readonly LogItem[];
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
  games: "Games",
  stopAtCap: "Stop at the daily koin cap",
  claimPrize: "Claim weekly champion prizes",
  refreshQuota: "Refresh quota",
  activityLog: "Activity log",
  startButton: "Start",
  stopButton: "Stop"
} as const;

/** Satuan koin ditulis sekali di samping angka statistik (R6.3C: angka tidak terpotong ke baris baru). */
const KOIN_SUFFIX = / koin$/;

/** "0.50 / 3.00" (satuan "koin" ditampilkan terpisah) — nilai overview adalah milli-koin server. */
export function formatMinigameCap(overview: Pick<MinigameOverview, "rewardTodayMilli" | "rewardCapMilli">): string {
  const today = Number(overview.rewardTodayMilli) || 0;
  const cap = Number(overview.rewardCapMilli) || 3000;
  return `${formatNumber(today / 1000, 2)} / ${formatMilliKoin(cap).replace(KOIN_SUFFIX, "")}`;
}

/** "+2.88" (satuan "koin" ditampilkan terpisah) — sessionCoinsMilli dalam milli-koin. */
export function formatMinigameSession(coinsMilli: number): string {
  return formatMilliKoinDelta(coinsMilli).replace(KOIN_SUFFIX, "");
}

/** "3 plays" / "1 play". */
export function formatMinigamePlays(plays: number): string {
  return `${plays} ${plays === 1 ? "play" : "plays"}`;
}

export const MINIGAME_HUD_ID = "ks-minigame-hud";
export const HUD_POS_STORAGE_KEY = "ks_hud_pos_minigame";

function gameRowsHtml(config: MinigameConfig): string {
  return ALL_MINIGAMES.map((key) => {
    const m = MINIGAME_META[key];
    const checked = config.enabledGames[key] !== false ? "checked" : "";
    return `
      <label class="ks-hud__row">
        <span class="ks-hud__inline">
          <input type="checkbox" class="kp-check" id="ks-mg-chk-${key}" ${checked} />
          <span>${m.name}</span>
        </span>
        <span id="ks-mg-quota-${key}" class="ks-mg-quota" title="${MINIGAME_TEXT.playsLeftTitle}">–</span>
      </label>
    `;
  }).join("");
}

/** Isi kontrol (sama untuk panel lama & workspace; id sama, hanya satu presentasi yang aktif). */
function bodyMarkup(config: MinigameConfig): string {
  return `
      <div id="ks-mg-status" class="ks-hud__status" role="status" data-idle="true">${MESSAGE.readyPressStart}</div>
      <div class="ks-hud__stats">
        <div class="ks-hud__stat">
          <span class="ks-hud__stat-label">${MINIGAME_TEXT.earnedToday}</span>
          <span class="ks-hud__stat-value" data-tone="coin"><span id="ks-mg-cap">${formatMinigameCap({ rewardTodayMilli: 0, rewardCapMilli: 3000 })}</span><span class="ks-hud__stat-unit">koin</span></span>
        </div>
        <div class="ks-hud__stat">
          <span class="ks-hud__stat-label">${MINIGAME_TEXT.session}</span>
          <span class="ks-hud__stat-value"><span id="ks-mg-session">${formatMinigameSession(0)}</span><span class="ks-hud__stat-unit">koin</span></span>
          <span id="ks-mg-plays" class="ks-hud__stat-label">${formatMinigamePlays(0)}</span>
        </div>
      </div>
      <section class="ks-hud__section ks-hud__list" aria-labelledby="ks-mg-sec-games">
        <div class="ks-hud__row kp-group__title">
          <h4 id="ks-mg-sec-games" class="kp-t-section">${MINIGAME_TEXT.games}</h4>
          <span class="kp-t-desc">${MINIGAME_TEXT.playsLeftTitle}</span>
        </div>
        ${gameRowsHtml(config)}
      </section>
      <div class="kp-group">
        ${switchRow("ks-mg-stop-cap", MINIGAME_TEXT.stopAtCap, config.stopAtDailyCap)}
        ${switchRow("ks-mg-claim-prize", MINIGAME_TEXT.claimPrize, config.autoClaimPrize)}
      </div>
      <div class="ks-hud__actions ks-hud__actions--tools ks-hud__actions--pair">
        <button type="button" id="ks-mg-btn-start" class="ks-hud__primary">${MINIGAME_TEXT.startButton}</button>
        <button type="button" id="ks-mg-btn-refresh" class="ks-hud__icon-btn" title="${MINIGAME_TEXT.refreshQuota}" aria-label="${MINIGAME_TEXT.refreshQuota}">${icon("refresh")}</button>
      </div>
      <details class="ks-hud__section ks-hud__logs">
        <summary>${MINIGAME_TEXT.activityLog}</summary>
        <div id="ks-mg-log-list" class="ks-hud__log" aria-label="${MINIGAME_TEXT.activityLog}" aria-live="polite">
        <span>${MESSAGE.noActivityYet}</span>
      </div>
      </details>`;
}

interface MinigameControls {
  update(state: MinigameHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

/** Ikat kontrol lewat `find(id)`. `runRoot` menerima data-run; `closeBtn` hanya ada di panel lama. */
function bindControls(
  find: (id: string) => HTMLElement | null,
  handlers: MinigameHudHandlers,
  runRoot: () => HTMLElement | null,
  closeBtn: HTMLElement | null
): MinigameControls {
  for (const key of ALL_MINIGAMES) {
    const chk = find(`ks-mg-chk-${key}`) as HTMLInputElement | null;
    if (chk) {
      chk.onchange = () => handlers.onToggleGame(key, Boolean(chk.checked));
    }
  }

  const stopCapChk = find("ks-mg-stop-cap") as HTMLInputElement | null;
  if (stopCapChk) {
    stopCapChk.onchange = () => handlers.onToggleStopAtCap(Boolean(stopCapChk.checked));
  }

  const claimPrizeChk = find("ks-mg-claim-prize") as HTMLInputElement | null;
  if (claimPrizeChk) {
    claimPrizeChk.onchange = () => handlers.onToggleAutoClaim(Boolean(claimPrizeChk.checked));
  }

  const startBtn = find("ks-mg-btn-start");
  if (startBtn) startBtn.onclick = () => handlers.onStartStop();

  const refreshBtn = find("ks-mg-btn-refresh");
  if (refreshBtn) refreshBtn.onclick = () => handlers.onRefresh();

  const renderLogs = createLogRenderer(find("ks-mg-log-list"), { emptyText: MESSAGE.noActivityYet });

  return {
    update(state: MinigameHudState): void {
      syncHideButton(closeBtn, state.isRunning);
      const badge = find("ks-mg-badge");
      if (badge) {
        const signedOutIdle = Boolean(state.signedOut) && state.runState === "ready";
        badge.textContent = signedOutIdle ? AUTH_LABEL.signedOut : EXECUTION_LABEL[state.runState];
        badge.dataset.live = String(state.isRunning);
        badge.dataset.state = signedOutIdle ? "waiting" : "";
      }

      const btnStart = find("ks-mg-btn-start");
      if (btnStart) {
        btnStart.textContent = state.isRunning ? MINIGAME_TEXT.stopButton : MINIGAME_TEXT.startButton;
        btnStart.dataset.action = state.isRunning ? "stop" : "";
        markPrerequisite(btnStart, Boolean(state.signedOut) && !state.isRunning, "ks-mg-status");
      }

      const hudEl = runRoot();
      if (hudEl) {
        hudEl.dataset.run = state.isRunning ? "on" : "off";
      }

      const capEl = find("ks-mg-cap");
      if (capEl && state.lastOverview) {
        capEl.textContent = formatMinigameCap(state.lastOverview);
      }

      const sessEl = find("ks-mg-session");
      if (sessEl) sessEl.textContent = formatMinigameSession(state.sessionCoinsMilli);
      const playsEl = find("ks-mg-plays");
      if (playsEl) playsEl.textContent = formatMinigamePlays(state.sessionPlays);

      const statusEl = find("ks-mg-status");
      setToneText(statusEl, state.currentActionText, state.currentActionTone);

      const gamesMap: Partial<Record<MinigameId, MinigameOverviewItem>> = {};
      if (Array.isArray(state.lastOverview?.games)) {
        for (const g of state.lastOverview.games) gamesMap[g.game] = g;
      }

      for (const key of ALL_MINIGAMES) {
        const quotaEl = find(`ks-mg-quota-${key}`);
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
    <div id="ks-mg-body" class="ks-hud__body ks-hud__stack">${bodyMarkup(config)}
    </div>
  `;

  document.body.appendChild(hud);
  life.add(() => {
    if (typeof hud.remove === "function") hud.remove();
  });

  const header = document.getElementById("ks-mg-header") ?? undefined;
  life.add(makeDraggable(hud, { handle: header, storageKey: HUD_POS_STORAGE_KEY, margin: 8, dock: { order: 40 } }));

  bindMinimize({
    button: document.getElementById("ks-mg-min"),
    body: document.getElementById("ks-mg-body"),
    storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY)
  });

  const closeBtn = document.getElementById("ks-mg-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();
  const controls = bindControls((id) => document.getElementById(id), handlers, () => document.getElementById(MINIGAME_HUD_ID), closeBtn);

  return {
    setVisible(visible: boolean): void {
      hud.style.display = visible ? "block" : "none";
      refreshDock();
    },
    update: controls.update,
    renderLogs: controls.renderLogs
  };
}

/**
 * Tampilan Minigame di Unified Workspace (R6.2A). Minigame tidak punya aturan rute, jadi kontrolnya selalu
 * tersedia. Sumber daya tampilan terdaftar di `life` per-mount; melepas tampilan tidak menyentuh mesin.
 */
export function mountMinigameWorkspaceView(
  container: HTMLElement,
  handlers: MinigameHudHandlers,
  store: { get(): MinigameViewModel; subscribe(fn: (m: MinigameViewModel) => void): () => void },
  life: Lifecycle
): void {
  container.innerHTML = `
      <div class="ks-hud__stack" data-activity="minigame" id="ks-mg-view">
        <div class="ks-hud__row">
          <h3 id="ks-minigame-hud-title" class="ks-hud__title kp-with-icon">${icon("minigame", { size: "lg" })}${MINIGAME_TEXT.title}</h3>
          <span id="ks-mg-badge" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
        </div>
        <div id="ks-mg-body" class="ks-hud__stack">${bodyMarkup(store.get().config)}
        </div>
      </div>`;
  const find = (id: string): HTMLElement | null => container.querySelector<HTMLElement>(`#${id}`);
  const controls = bindControls(find, handlers, () => find("ks-mg-view"), null);
  const render = (m: MinigameViewModel): void => {
    controls.update(m.state);
    controls.renderLogs(m.logs);
  };
  render(store.get());
  life.add(store.subscribe(render));
  life.add(() => { container.innerHTML = ""; });
}
