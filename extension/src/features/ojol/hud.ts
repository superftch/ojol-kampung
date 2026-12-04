// Ojol HUD: markup statis, render state, dan adapter DOM. Listener dan penutup didaftarkan
// ke lifecycle pemilik sehingga stop() mencabut HUD dan seluruh listenernya.
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey, setToneText, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { formatMilliKoinDelta } from "../../shared/format.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
import type { OjolBars } from "./engine.ts";

/** Teks khusus panel Ojol (CONTENT-GUIDELINES). Bensin/Mesin/Kuota = istilah game. */
export const OJOL_TEXT = {
  title: "Ojol",
  orders: "Orders",
  earned: "Earned",
  /** ojolConfig.autoKebutuhan: isi Bensin/Mesin/Kuota saat tidak ada perjalanan aktif. */
  refillBetweenOrders: "Refill between orders",
  lastOrder: "Last order:",
  startButton: "Start",
  stopButton: "Stop",
  openSheet: "Open Ojol sheet",
  devDashboard: "Dev dashboard",
  activityLog: "Activity log"
} as const;

/**
 * Omzet sesi untuk statistik sempit: "+12.5 koin". `totalEarnedMilli` adalah jumlah `fareMilli`
 * order (milli-koin, walau kunci storage lamanya `totalEarnedKoin`).
 */
export const formatOjolEarned = (totalEarnedMilli: number): string => formatMilliKoinDelta(totalEarnedMilli, 1);

export const OJOL_HUD_ID = "ks-ojol-hud";
export const OJOL_HUD_POS_KEY = "ks_hud_pos_ojol";

export interface OjolHudHandlers {
  onToggleRun(): void;
  onOpenSheet(): void;
  onToggleAutoKebutuhan(enabled: boolean): void;
  onClose(): void;
}

export interface OjolHudState {
  readonly autoOjol: boolean;
  /** Status eksekusi yang sama dengan yang dilaporkan ke popup (trackRunState). */
  readonly runState: ExecutionState;
  readonly autoKebutuhan: boolean;
  readonly statusMessage: string;
  readonly statusTone?: Tone;
  readonly ordersCompleted: number;
  /** Milli-koin (jumlah fareMilli); lihat formatOjolEarned. */
  readonly totalEarnedKoin: number;
  readonly lastRoute: string;
  readonly bars: OjolBars;
  readonly minBensin: number;
  readonly minKondisi: number;
  readonly minKuota: number;
}

export interface OjolHudController {
  setVisible(visible: boolean): void;
  update(state: OjolHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

export type MeterLevel = "none" | "crit" | "warn" | "ok";

/** Nilai meter (persen bulat 0..100) dan tingkatnya; null bila nilai bukan angka. */
export function meterReading(val: number, critical: number, warning: number): { percent: number; level: MeterLevel } | null {
  if (typeof val !== "number" || isNaN(val)) return null;
  const percent = Math.max(0, Math.min(100, Math.round(val)));
  const level: MeterLevel = percent <= critical ? "crit" : percent <= warning ? "warn" : "ok";
  return { percent, level };
}

function hudTemplate(openPanelClass: string, devLinks: string): string {
  return `
  <header id="ks-ojol-header" class="ks-hud__header">
    <div class="ks-hud__heading">
      <h2 id="ks-ojol-hud-title" class="ks-hud__title kp-with-icon">${icon("ojol", { size: "lg" })}${OJOL_TEXT.title}</h2>
      <span id="ks-ojol-badge-status" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
    </div>
    <div class="ks-hud__tools">
      <button id="ks-ojol-toggle-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-ojol-body" aria-expanded="true"></button>
      <button id="ks-ojol-close-hud" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.hidePanel}" title="${UI_TEXT.hidePanel}">${icon("close")}</button>
    </div>
  </header>
  <div id="ks-ojol-body" class="ks-hud__body ks-hud__stack">
    <div id="ks-ojol-status-text" class="ks-hud__status" role="status">${MESSAGE.readyPressStart}</div>

    <div class="ks-hud__stats">
      <div class="ks-hud__stat">
        <span class="ks-hud__stat-label">${OJOL_TEXT.orders}</span>
        <span id="ks-ojol-stat-count" class="ks-hud__stat-value">0</span>
      </div>
      <div class="ks-hud__stat">
        <span class="ks-hud__stat-label">${OJOL_TEXT.earned}</span>
        <span id="ks-ojol-stat-koin" class="ks-hud__stat-value" data-tone="coin">${formatOjolEarned(0)}</span>
      </div>
    </div>

    <div class="ks-hud__section ks-hud__meters">
        <div class="ks-hud__meter" id="ks-ojol-meter-bensin" data-level="none">
          <span class="ks-hud__meter-label">Bensin</span>
          <span id="ks-ojol-val-bensin" class="ks-hud__meter-value">–</span>
          <div class="ks-hud__meter-track"><div id="ks-ojol-bar-bensin" class="ks-hud__meter-fill"></div></div>
        </div>
        <div class="ks-hud__meter" id="ks-ojol-meter-kondisi" data-level="none">
          <span class="ks-hud__meter-label">Mesin</span>
          <span id="ks-ojol-val-kondisi" class="ks-hud__meter-value">–</span>
          <div class="ks-hud__meter-track"><div id="ks-ojol-bar-kondisi" class="ks-hud__meter-fill"></div></div>
        </div>
        <div class="ks-hud__meter" id="ks-ojol-meter-kuota" data-level="none">
          <span class="ks-hud__meter-label">Kuota</span>
          <span id="ks-ojol-val-kuota" class="ks-hud__meter-value">–</span>
          <div class="ks-hud__meter-track"><div id="ks-ojol-bar-kuota" class="ks-hud__meter-fill"></div></div>
        </div>
      <label class="ks-hud__row ks-hud__row--start">
        <input type="checkbox" id="ks-ojol-chk-auto-kebutuhan" />
        <span>${OJOL_TEXT.refillBetweenOrders}</span>
      </label>
    </div>

    <div class="ks-hud__meta">${OJOL_TEXT.lastOrder} <span id="ks-ojol-last-route" class="ks-hud__strong">–</span></div>

    <div class="ks-hud__actions">
      <button type="button" id="ks-ojol-btn-start" class="ks-hud__primary">${OJOL_TEXT.startButton}</button>
      <button type="button" id="ks-ojol-btn-open-panel"${openPanelClass}>${OJOL_TEXT.openSheet}</button>
      ${devLinks}
    </div>

    <div id="ks-ojol-log-list" class="ks-hud__log" aria-label="${OJOL_TEXT.activityLog}" aria-live="polite">
      <span>${MESSAGE.noActivityYet}</span>
    </div>
  </div>
`;
}

/** Dashboard lokal hanya ada di mesin developer; tidak ditampilkan di build produksi/rilis. */
export const OJOL_DEV_DASHBOARD_URL = "http://localhost:6080";

export interface OjolHudOptions {
  /** Tampilkan tautan khusus developer (dashboard lokal). Bawaan: false. */
  devLinks?: boolean;
}

/** Markup awal HUD Ojol. */
export function ojolHudHtml(options: OjolHudOptions = {}): string {
  const devLinks = options.devLinks === true;
  return hudTemplate(
    devLinks ? "" : ' class="ks-hud__wide"',
    devLinks
      ? `<a href="${OJOL_DEV_DASHBOARD_URL}" target="_blank" id="ks-ojol-btn-web-dashboard" class="ks-hud__link" rel="noopener">${OJOL_TEXT.devDashboard}</a>`
      : ""
  );
}

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

/** Pasang HUD (sekali); null bila sudah ada di dokumen. */
export function createOjolHud(handlers: OjolHudHandlers, life: Lifecycle, options: OjolHudOptions = {}): OjolHudController | null {
  if (document.getElementById(OJOL_HUD_ID)) return null;

  const hud = document.createElement("div");
  hud.id = OJOL_HUD_ID;
  hud.className = "ks-hud";
  hud.dataset.activity = "ojol";
  hud.setAttribute?.("aria-labelledby", "ks-ojol-hud-title");
  hud.setAttribute?.("role", "region");
  Object.assign(hud.style, { position: "fixed", display: "none", top: "var(--hud-top, 76px)", right: "var(--hud-gutter, 16px)", width: "334px" });
  hud.innerHTML = ojolHudHtml(options);
  document.body.appendChild(hud);
  life.add(() => hud.remove());

  const header = byId("ks-ojol-header");
  if (header) life.add(makeDraggable(hud, { handle: header, storageKey: OJOL_HUD_POS_KEY, dock: { order: 10 } }));

  const btnStart = byId<HTMLButtonElement>("ks-ojol-btn-start");
  if (btnStart) btnStart.onclick = () => handlers.onToggleRun();
  const btnOpenPanel = byId<HTMLButtonElement>("ks-ojol-btn-open-panel");
  if (btnOpenPanel) btnOpenPanel.onclick = () => handlers.onOpenSheet();

  const chkAutoKebutuhan = byId<HTMLInputElement>("ks-ojol-chk-auto-kebutuhan");
  if (chkAutoKebutuhan) chkAutoKebutuhan.onchange = () => handlers.onToggleAutoKebutuhan(!!chkAutoKebutuhan.checked);

  bindMinimize({ button: byId("ks-ojol-toggle-min"), body: byId("ks-ojol-body"), storageKey: minimizeStorageKey(OJOL_HUD_POS_KEY) });
  const renderLogs = createLogRenderer(byId("ks-ojol-log-list"), { emptyText: MESSAGE.noActivityYet });
  const closeHudBtn = byId<HTMLButtonElement>("ks-ojol-close-hud");
  if (closeHudBtn) closeHudBtn.onclick = () => handlers.onClose();

  function updateMeter(key: "bensin" | "kondisi" | "kuota", val: number, critical: number, warning: number): void {
    const valElem = byId(`ks-ojol-val-${key}`);
    const barElem = byId(`ks-ojol-bar-${key}`);
    if (!valElem || !barElem) return;
    const reading = meterReading(val, critical, warning);
    valElem.textContent = reading ? `${reading.percent}%` : "–";
    barElem.style.width = `${reading ? reading.percent : 0}%`;
    const meter = barElem.closest?.<HTMLElement>(".ks-hud__meter");
    if (meter) meter.dataset.level = reading ? reading.level : "none";
  }

  return {
    setVisible(visible) {
      hud.style.display = visible ? "block" : "none";
      refreshDock();
    },
    update(state) {
      syncHideButton(closeHudBtn, state.autoOjol);
      const badge = byId("ks-ojol-badge-status");
      const start = byId("ks-ojol-btn-start");
      if (!badge || !start) return;

      const chk = byId<HTMLInputElement>("ks-ojol-chk-auto-kebutuhan");
      if (chk) chk.checked = state.autoKebutuhan;

      updateMeter("bensin", state.bars.bensin, state.minBensin || 20, 35);
      updateMeter("kondisi", state.bars.kondisi, state.minKondisi || 25, 40);
      updateMeter("kuota", state.bars.kuota, state.minKuota || 16, 30);

      badge.textContent = EXECUTION_LABEL[state.runState];
      badge.dataset.live = String(state.autoOjol);
      start.textContent = state.autoOjol ? OJOL_TEXT.stopButton : OJOL_TEXT.startButton;
      start.dataset.action = state.autoOjol ? "stop" : "";
      hud.dataset.run = state.autoOjol ? "on" : "off";

      const statusText = byId("ks-ojol-status-text");
      const statCount = byId("ks-ojol-stat-count");
      const statKoin = byId("ks-ojol-stat-koin");
      const lastRoute = byId("ks-ojol-last-route");
      setToneText(statusText, state.statusMessage, state.statusTone);
      if (statCount) statCount.textContent = `${state.ordersCompleted}`;
      if (statKoin) statKoin.textContent = formatOjolEarned(state.totalEarnedKoin);
      if (lastRoute) lastRoute.textContent = state.lastRoute || "–";
    },
    renderLogs
  };
}
