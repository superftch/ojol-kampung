// Ojol HUD: markup statis, render state, dan adapter DOM. Listener dan penutup didaftarkan
// ke lifecycle pemilik sehingga stop() mencabut HUD dan seluruh listenernya.
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey, setToneText, switchRow, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { applyTabSelection, bindTabKeyboard, type TabElement } from "../../shared/tabs.ts";
import { formatMilliKoinDelta } from "../../shared/format.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
import type { OjolDisplayBars } from "./engine.ts";

/** Teks khusus panel Ojol (CONTENT-GUIDELINES). Bensin/Mesin/Kuota = istilah game. */
export const OJOL_TEXT = {
  title: "Ojol",
  orders: "Orders",
  earned: "Earned",
  /** ojolConfig.autoKebutuhan: isi Bensin/Mesin/Kuota saat tidak ada perjalanan aktif. */
  refillBetweenOrders: "Refill between orders",
  refillForced: "Always on while Auto Ojol runs, same as the web.",
  lastOrder: "Last order:",
  startButton: "Start",
  stopButton: "Stop",
  openSheet: "Open Ojol sheet",
  devDashboard: "Dev dashboard",
  activityLog: "Activity log",
  unavailable: "Ojol isn't available on this page. It works everywhere except Diving, Mancing and Berburu, or while it's running.",
  /** Tab mode: Kendarai = mesin di tab game ini; Otomatis = Auto Ojol worker server (sama dengan dashboard web). */
  modeTabs: "Ojol mode",
  tabKendarai: "Kendarai",
  tabOtomatis: "Otomatis",
  otomatisNote: "Same as Run Ojol on the web. Stop here stops it on the web too.",
  connectButton: "Connect",
  keepRunning: "Keep running when the game is closed",
  keepRunningHint: "When off, Start here runs it only while the game is open and closing the game stops it. Start and Stop on the web always win.",
  stopOtherFirst: "Stop the other Ojol mode first."
} as const;

export type OjolTab = "kendarai" | "otomatis";
export const OJOL_TABS: readonly OjolTab[] = ["kendarai", "otomatis"];

/** Tab Otomatis: state Auto Ojol worker server (dibaca lewat jalur akun web extension). */
export interface OjolWebView {
  readonly running: boolean;
  readonly runState: ExecutionState;
  readonly statusMessage: string;
  readonly statusTone?: Tone;
  readonly bars: Readonly<Record<"bensin" | "kondisi" | "kuota", number | null>>;
  readonly keepRunning: boolean;
  /** Kontrol server dapat dipakai (akun web tertaut & cookie tersinkron, tidak sedang mengirim). */
  readonly canControl: boolean;
  /** Belum tertaut ke akun web: tombol utama memulai Connect. */
  readonly needsConnect: boolean;
}

export function initialOjolWebView(statusMessage: string): OjolWebView {
  return {
    running: false, runState: "ready", statusMessage, bars: { bensin: null, kondisi: null, kuota: null },
    keepRunning: true, canControl: false, needsConnect: false
  };
}

/**
 * Omzet sesi untuk statistik sempit: "+12.5 koin". `totalEarnedMilli` adalah jumlah `fareMilli`
 * order (milli-koin, walau kunci storage lamanya `totalEarnedKoin`).
 */
export const formatOjolEarned = (totalEarnedMilli: number): string => formatMilliKoinDelta(totalEarnedMilli, 1);

export const OJOL_HUD_ID = "ks-ojol-hud";
export const OJOL_HUD_POS_KEY = "ks_hud_pos_ojol";

export interface OjolHudHandlers {
  onToggleRun(): void;
  onSelectTab(tab: OjolTab): void;
  onWebStartStop(): void;
  onToggleKeepRunning(enabled: boolean): void;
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
  /** Meter yang benar-benar terbaca dari server; null = belum dimuat / tidak diketahui (OJL-X03). */
  readonly bars: OjolDisplayBars;
  readonly minBensin: number;
  readonly minKondisi: number;
  readonly minKuota: number;
  readonly tab: OjolTab;
  readonly web: OjolWebView;
}

/** View model presentasi Ojol (R6.2B): ditulis mesin, dibaca panel lama ATAU tampilan workspace. */
export interface OjolViewModel {
  /** Kontrol tersedia di rute ini (aturan rute lama) atau Ojol sedang berjalan. */
  available: boolean;
  state: OjolHudState;
  logs: readonly LogItem[];
}

export interface OjolHudController {
  setVisible(visible: boolean): void;
  update(state: OjolHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

export type MeterLevel = "none" | "crit" | "warn" | "ok";

/** Nilai meter (persen bulat 0..100) dan tingkatnya; null bila nilai tidak diketahui / bukan angka. */
export function meterReading(val: number | null, critical: number, warning: number): { percent: number; level: MeterLevel } | null {
  if (typeof val !== "number" || isNaN(val)) return null;
  const percent = Math.max(0, Math.min(100, Math.round(val)));
  const level: MeterLevel = percent <= critical ? "crit" : percent <= warning ? "warn" : "ok";
  return { percent, level };
}

function headerMarkup(): string {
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
  </header>`;
}

/** Isi kontrol (sama untuk panel lama & workspace; id sama, hanya satu presentasi yang aktif). */
function meterMarkup(prefix: string, key: string, label: string): string {
  return `
        <div class="ks-hud__meter" id="${prefix}-meter-${key}" data-level="none">
          <span class="ks-hud__meter-label">${label}</span>
          <span id="${prefix}-val-${key}" class="ks-hud__meter-value">–</span>
          <div class="ks-hud__meter-track"><div id="${prefix}-bar-${key}" class="ks-hud__meter-fill"></div></div>
        </div>`;
}

function bodyMarkup(openPanelClass: string, devLinks: string): string {
  return `
    <div class="ks-hud__tabs" role="tablist" aria-label="${OJOL_TEXT.modeTabs}">
      <button type="button" id="ks-ojol-tab-kendarai" class="ks-hud__tab" role="tab" aria-selected="true">${OJOL_TEXT.tabKendarai}</button>
      <button type="button" id="ks-ojol-tab-otomatis" class="ks-hud__tab" role="tab" aria-selected="false" tabindex="-1">${OJOL_TEXT.tabOtomatis}</button>
    </div>
    <div id="ks-ojol-panel-otomatis" class="ks-hud__stack" role="tabpanel" aria-labelledby="ks-ojol-tab-otomatis" hidden>
      <div id="ks-ojol-web-status" class="ks-hud__status" role="status" data-idle="true">${MESSAGE.readyPressStart}</div>
      <div class="ks-hud__section ks-hud__meters">${meterMarkup("ks-ojol-web", "bensin", "Bensin")}${meterMarkup("ks-ojol-web", "kondisi", "Mesin")}${meterMarkup("ks-ojol-web", "kuota", "Kuota")}
      </div>
      <p class="kp-t-desc">${OJOL_TEXT.otomatisNote}</p>
      ${switchRow("ks-ojol-web-keep", OJOL_TEXT.keepRunning, true, { desc: OJOL_TEXT.keepRunningHint })}
      <div class="ks-hud__actions">
        <button type="button" id="ks-ojol-web-btn" class="ks-hud__primary ks-hud__wide">${OJOL_TEXT.startButton}</button>
      </div>
    </div>
    <div id="ks-ojol-panel-kendarai" class="ks-hud__stack" role="tabpanel" aria-labelledby="ks-ojol-tab-kendarai">
    <div id="ks-ojol-status-text" class="ks-hud__status" role="status" data-idle="true">${MESSAGE.readyPressStart}</div>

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
      ${switchRow("ks-ojol-chk-auto-kebutuhan", OJOL_TEXT.refillBetweenOrders, true, { desc: OJOL_TEXT.refillForced })}
    </div>

    <div class="ks-hud__meta">${OJOL_TEXT.lastOrder} <span id="ks-ojol-last-route" class="ks-hud__strong">–</span></div>

    <div class="ks-hud__actions">
      <button type="button" id="ks-ojol-btn-start" class="ks-hud__primary">${OJOL_TEXT.startButton}</button>
      <button type="button" id="ks-ojol-btn-open-panel"${openPanelClass}>${OJOL_TEXT.openSheet}</button>
      ${devLinks}
    </div>
    </div>

    <details class="ks-hud__section ks-hud__logs">
      <summary>${OJOL_TEXT.activityLog}</summary>
      <div id="ks-ojol-log-list" class="ks-hud__log" aria-label="${OJOL_TEXT.activityLog}" aria-live="polite">
      <span>${MESSAGE.noActivityYet}</span>
    </div>
    </details>`;
}

/** Dashboard lokal hanya ada di mesin developer; tidak ditampilkan di build produksi/rilis. */
export const OJOL_DEV_DASHBOARD_URL = "http://localhost:6080";

export interface OjolHudOptions {
  /** Tampilkan tautan khusus developer (dashboard lokal). Bawaan: false. */
  devLinks?: boolean;
}

function ojolBodyHtml(options: OjolHudOptions = {}): string {
  const devLinks = options.devLinks === true;
  return bodyMarkup(
    devLinks ? "" : ' class="ks-hud__wide"',
    devLinks
      ? `<a href="${OJOL_DEV_DASHBOARD_URL}" target="_blank" id="ks-ojol-btn-web-dashboard" class="ks-hud__link" rel="noopener">${OJOL_TEXT.devDashboard}</a>`
      : ""
  );
}

/** Markup awal HUD Ojol (panel lama). */
export function ojolHudHtml(options: OjolHudOptions = {}): string {
  return `${headerMarkup()}
  <div id="ks-ojol-body" class="ks-hud__body ks-hud__stack">${ojolBodyHtml(options)}
  </div>
`;
}

interface OjolControls {
  update(state: OjolHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

/** Ikat kontrol lewat `find(id)`. `runRoot` menerima data-run; `closeBtn` hanya ada di panel lama. */
function bindControls(
  find: (id: string) => HTMLElement | null,
  handlers: OjolHudHandlers,
  runRoot: () => HTMLElement | null,
  closeBtn: HTMLElement | null,
  life: Lifecycle
): OjolControls {
  const tabEl = (id: OjolTab): TabElement | null => find(`ks-ojol-tab-${id}`) as TabElement | null;
  for (const id of OJOL_TABS) {
    const el = find(`ks-ojol-tab-${id}`);
    if (el) el.onclick = () => handlers.onSelectTab(id);
  }
  life.add(bindTabKeyboard({ ids: OJOL_TABS, tab: tabEl, panelId: (id) => `ks-ojol-panel-${id}`, select: (id) => handlers.onSelectTab(id) }));
  const webBtn = find("ks-ojol-web-btn") as HTMLButtonElement | null;
  if (webBtn) webBtn.onclick = () => handlers.onWebStartStop();
  const webKeep = find("ks-ojol-web-keep") as HTMLInputElement | null;
  if (webKeep) webKeep.onchange = () => handlers.onToggleKeepRunning(webKeep.checked);
  const btnStart = find("ks-ojol-btn-start");
  if (btnStart) btnStart.onclick = () => handlers.onToggleRun();
  const btnOpenPanel = find("ks-ojol-btn-open-panel");
  if (btnOpenPanel) btnOpenPanel.onclick = () => handlers.onOpenSheet();
  const chkAutoKebutuhan = find("ks-ojol-chk-auto-kebutuhan") as HTMLInputElement | null;
  if (chkAutoKebutuhan) chkAutoKebutuhan.onchange = () => handlers.onToggleAutoKebutuhan(!!chkAutoKebutuhan.checked);
  const renderLogs = createLogRenderer(find("ks-ojol-log-list"), { emptyText: MESSAGE.noActivityYet });

  function updateMeter(key: "bensin" | "kondisi" | "kuota", val: number | null, critical: number, warning: number, prefix = "ks-ojol"): void {
    const valElem = find(`${prefix}-val-${key}`);
    const barElem = find(`${prefix}-bar-${key}`);
    if (!valElem || !barElem) return;
    const reading = meterReading(val, critical, warning);
    valElem.textContent = reading ? `${reading.percent}%` : "–";
    barElem.style.width = `${reading ? reading.percent : 0}%`;
    const meter = find(`${prefix}-meter-${key}`);
    if (meter) meter.dataset.level = reading ? reading.level : "none";
  }

  return {
    update(state) {
      syncHideButton(closeBtn, state.autoOjol);
      const badge = find("ks-ojol-badge-status");
      const start = find("ks-ojol-btn-start");
      if (!badge || !start) return;

      const chk = find("ks-ojol-chk-auto-kebutuhan") as HTMLInputElement | null;
      if (chk) {
        chk.checked = state.autoKebutuhan;
        chk.disabled = true;
      }

      updateMeter("bensin", state.bars.bensin, state.minBensin || 20, 35);
      updateMeter("kondisi", state.bars.kondisi, state.minKondisi || 25, 40);
      updateMeter("kuota", state.bars.kuota, state.minKuota || 16, 30);

      // Tab & panel aktif.
      const otomatis = state.tab === "otomatis";
      applyTabSelection(OJOL_TABS, state.tab, tabEl);
      for (const id of OJOL_TABS) {
        const panel = find(`ks-ojol-panel-${id}`);
        if (panel) panel.hidden = id !== state.tab;
      }
      const web = state.web;
      const live = otomatis ? web.running : state.autoOjol;
      badge.textContent = EXECUTION_LABEL[otomatis ? web.runState : state.runState];
      badge.dataset.live = String(live);
      start.textContent = state.autoOjol ? OJOL_TEXT.stopButton : OJOL_TEXT.startButton;
      start.dataset.action = state.autoOjol ? "stop" : "";
      // Satu pengemudi per akun: Start Kendarai terkunci selama Otomatis berjalan di server (Stop selalu boleh).
      const kendaraiBlocked = !state.autoOjol && web.running;
      (start as HTMLButtonElement).disabled = kendaraiBlocked;
      start.title = kendaraiBlocked ? OJOL_TEXT.stopOtherFirst : "";
      const root = runRoot();
      if (root) root.dataset.run = live ? "on" : "off";

      setToneText(find("ks-ojol-web-status"), web.statusMessage, web.statusTone);
      updateMeter("bensin", web.bars.bensin, state.minBensin || 20, 35, "ks-ojol-web");
      updateMeter("kondisi", web.bars.kondisi, state.minKondisi || 25, 40, "ks-ojol-web");
      updateMeter("kuota", web.bars.kuota, state.minKuota || 16, 30, "ks-ojol-web");
      if (webKeep) {
        webKeep.checked = web.keepRunning;
        webKeep.disabled = !web.canControl;
      }
      if (webBtn) {
        const otomatisBlocked = !web.running && state.autoOjol;
        webBtn.textContent = web.needsConnect ? OJOL_TEXT.connectButton : web.running ? OJOL_TEXT.stopButton : OJOL_TEXT.startButton;
        webBtn.dataset.action = web.needsConnect ? "connect" : web.running ? "stop" : "";
        webBtn.disabled = !web.needsConnect && (!web.canControl || otomatisBlocked);
        webBtn.title = otomatisBlocked ? OJOL_TEXT.stopOtherFirst : "";
      }

      setToneText(find("ks-ojol-status-text"), state.statusMessage, state.statusTone);
      const statCount = find("ks-ojol-stat-count");
      const statKoin = find("ks-ojol-stat-koin");
      const lastRoute = find("ks-ojol-last-route");
      if (statCount) statCount.textContent = `${state.ordersCompleted}`;
      if (statKoin) statKoin.textContent = formatOjolEarned(state.totalEarnedKoin);
      if (lastRoute) lastRoute.textContent = state.lastRoute || "–";
    },
    renderLogs
  };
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

  bindMinimize({ button: byId("ks-ojol-toggle-min"), body: byId("ks-ojol-body"), storageKey: minimizeStorageKey(OJOL_HUD_POS_KEY) });
  const closeHudBtn = byId<HTMLButtonElement>("ks-ojol-close-hud");
  if (closeHudBtn) closeHudBtn.onclick = () => handlers.onClose();
  const controls = bindControls((id) => byId(id), handlers, () => hud, closeHudBtn, life);

  return {
    setVisible(visible) {
      hud.style.display = visible ? "block" : "none";
      refreshDock();
    },
    update: controls.update,
    renderLogs: controls.renderLogs
  };
}

/**
 * Tampilan Ojol di Unified Workspace (R6.2B). Kontrol tampil bila Ojol tersedia (aturan rute lama panel: semua
 * rute kecuali Diving/Mancing/Berburu, atau di mana pun selama berjalan); selain itu pemberitahuan. Sumber daya
 * tampilan terdaftar di `life` per-mount; melepas tampilan tidak menyentuh mesin.
 */
export function mountOjolWorkspaceView(
  container: HTMLElement,
  handlers: OjolHudHandlers,
  store: { get(): OjolViewModel; subscribe(fn: (m: OjolViewModel) => void): () => void },
  life: Lifecycle,
  options: OjolHudOptions = {}
): void {
  container.innerHTML = `
      <div class="ks-hud__stack" data-activity="ojol" id="ks-ojol-view">
        <div class="ks-hud__row">
          <h3 id="ks-ojol-hud-title" class="ks-hud__title kp-with-icon">${icon("ojol", { size: "lg" })}${OJOL_TEXT.title}</h3>
          <span id="ks-ojol-badge-status" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
        </div>
        <div id="ks-ojol-unavailable" class="ks-hud__status" role="status" hidden>${escapeHtml(OJOL_TEXT.unavailable)}</div>
        <div id="ks-ojol-body" class="ks-hud__stack">${ojolBodyHtml(options)}
        </div>
      </div>`;
  const find = (id: string): HTMLElement | null => container.querySelector<HTMLElement>(`#${id}`);
  const controls = bindControls(find, handlers, () => find("ks-ojol-view"), null, life);
  const notice = find("ks-ojol-unavailable");
  const body = find("ks-ojol-body");
  const render = (m: OjolViewModel): void => {
    if (notice && notice.hidden !== m.available) notice.hidden = m.available;
    if (body && body.hidden === m.available) body.hidden = !m.available;
    controls.update(m.state);
    controls.renderLogs(m.logs);
  };
  render(store.get());
  life.add(store.subscribe(render));
  life.add(() => { container.innerHTML = ""; });
}
