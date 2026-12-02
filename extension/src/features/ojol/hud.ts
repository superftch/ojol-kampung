// Auto-Ojol HUD: markup statis, render state, dan adapter DOM. Listener dan penutup didaftarkan
// ke lifecycle pemilik sehingga stop() mencabut HUD dan seluruh listenernya.
import { makeDraggable, NO_DRAG_SELECTOR } from "../../shared/draggable.ts";
import { escapeHtml } from "../../shared/html.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import type { OjolBars } from "./engine.ts";

export const OJOL_HUD_ID = "ks-ojol-hud";
export const OJOL_HUD_POS_KEY = "ks_hud_pos_ojol";
/** Posisi bawaan HUD (dipulihkan saat dobel-klik header). */
const DEFAULT_GUTTER = "24px";

export interface OjolHudHandlers {
  onToggleRun(): void;
  onOpenSheet(): void;
  onToggleAutoKebutuhan(enabled: boolean): void;
  onClose(): void;
}

export interface OjolHudState {
  readonly autoOjol: boolean;
  readonly autoKebutuhan: boolean;
  readonly statusMessage: string;
  readonly ordersCompleted: number;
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
  renderLogs(logs: readonly string[]): void;
}

export type MeterLevel = "none" | "crit" | "warn" | "ok";

/** Nilai meter (persen bulat 0..100) dan tingkatnya; null bila nilai bukan angka. */
export function meterReading(val: number, critical: number, warning: number): { percent: number; level: MeterLevel } | null {
  if (typeof val !== "number" || isNaN(val)) return null;
  const percent = Math.max(0, Math.min(100, Math.round(val)));
  const level: MeterLevel = percent <= critical ? "crit" : percent <= warning ? "warn" : "ok";
  return { percent, level };
}

const HUD_HTML = `
  <header id="ks-ojol-header" class="ks-hud__header">
    <div class="ks-hud__heading">
      <h2 id="ks-ojol-hud-title" class="ks-hud__title">Auto Ojol</h2>
      <span id="ks-ojol-badge-status" class="ks-hud__badge">Nonaktif</span>
    </div>
    <div class="ks-hud__tools">
      <button id="ks-ojol-toggle-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-ojol-body" aria-expanded="true"></button>
      <button id="ks-ojol-close-hud" class="ks-hud__icon" type="button" aria-label="Sembunyikan panel">×</button>
    </div>
  </header>
  <div id="ks-ojol-body" class="ks-hud__body ks-hud__stack">
    <div id="ks-ojol-status-text" class="ks-hud__status" role="status">Siap narik ojol</div>

    <div class="ks-hud__stats">
      <div class="ks-hud__stat">
        <span class="ks-hud__stat-label">Order</span>
        <span id="ks-ojol-stat-count" class="ks-hud__stat-value">0</span>
      </div>
      <div class="ks-hud__stat">
        <span class="ks-hud__stat-label">Omzet</span>
        <span id="ks-ojol-stat-koin" class="ks-hud__stat-value" data-tone="coin">+0.0 🪙</span>
      </div>
    </div>

    <div class="ks-hud__section ks-hud__meters">
        <div class="ks-hud__meter" id="ks-ojol-meter-bensin" data-level="none">
          <span class="ks-hud__meter-label">⛽ Bensin</span>
          <span id="ks-ojol-val-bensin" class="ks-hud__meter-value">--%</span>
          <div class="ks-hud__meter-track"><div id="ks-ojol-bar-bensin" class="ks-hud__meter-fill"></div></div>
        </div>
        <div class="ks-hud__meter" id="ks-ojol-meter-kondisi" data-level="none">
          <span class="ks-hud__meter-label">🔧 Mesin</span>
          <span id="ks-ojol-val-kondisi" class="ks-hud__meter-value">--%</span>
          <div class="ks-hud__meter-track"><div id="ks-ojol-bar-kondisi" class="ks-hud__meter-fill"></div></div>
        </div>
        <div class="ks-hud__meter" id="ks-ojol-meter-kuota" data-level="none">
          <span class="ks-hud__meter-label">📶 Kuota</span>
          <span id="ks-ojol-val-kuota" class="ks-hud__meter-value">--%</span>
          <div class="ks-hud__meter-track"><div id="ks-ojol-bar-kuota" class="ks-hud__meter-fill"></div></div>
        </div>
      <label class="ks-hud__row" style="justify-content:flex-start;gap:6px;">
        <input type="checkbox" id="ks-ojol-chk-auto-kebutuhan" style="margin:0;" />
        <span>Isi otomatis saat menipis</span>
      </label>
    </div>

    <div class="ks-hud__meta">Rute: <span id="ks-ojol-last-route" style="color:var(--hud-text);">-</span></div>

    <div class="ks-hud__actions">
      <button type="button" id="ks-ojol-btn-start" class="ks-hud__primary">▶ Mulai Narik</button>
      <button type="button" id="ks-ojol-btn-open-panel">🛵 Lembar Ojol</button>
      <a href="http://localhost:6080" target="_blank" id="ks-ojol-btn-web-dashboard" class="ks-hud__link" rel="noopener">⚙️ Dashboard</a>
    </div>

    <div id="ks-ojol-log-list" class="ks-hud__log" aria-label="Log aktivitas" aria-live="polite">
      <div>[Sistem] Auto-Ojol siap.</div>
    </div>
  </div>
`;

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

/** Pasang HUD (sekali); null bila sudah ada di dokumen. */
export function createOjolHud(handlers: OjolHudHandlers, life: Lifecycle): OjolHudController | null {
  if (document.getElementById(OJOL_HUD_ID)) return null;

  const hud = document.createElement("div");
  hud.id = OJOL_HUD_ID;
  hud.className = "ks-hud";
  hud.setAttribute?.("aria-labelledby", "ks-ojol-hud-title");
  hud.setAttribute?.("role", "region");
  hud.style.cssText = "position:fixed;display:none;bottom:var(--hud-gutter, 24px);right:var(--hud-gutter, 24px);width:334px;z-index:999999;";
  hud.innerHTML = HUD_HTML;
  document.body.appendChild(hud);
  life.add(() => hud.remove());

  const header = byId("ks-ojol-header");
  if (header) {
    life.add(makeDraggable(hud, { handle: header, storageKey: OJOL_HUD_POS_KEY }));
    // makeDraggable mengosongkan posisi saat dobel-klik; HUD ini kembali ke pojok kanan-bawah.
    life.listen<MouseEvent>(header, "dblclick", (e) => {
      if (e.target instanceof Element && e.target.closest(NO_DRAG_SELECTOR)) return;
      hud.style.right = DEFAULT_GUTTER;
      hud.style.bottom = DEFAULT_GUTTER;
    });
  }

  const btnStart = byId<HTMLButtonElement>("ks-ojol-btn-start");
  if (btnStart) btnStart.onclick = () => handlers.onToggleRun();
  const btnOpenPanel = byId<HTMLButtonElement>("ks-ojol-btn-open-panel");
  if (btnOpenPanel) btnOpenPanel.onclick = () => handlers.onOpenSheet();

  const chkAutoKebutuhan = byId<HTMLInputElement>("ks-ojol-chk-auto-kebutuhan");
  if (chkAutoKebutuhan) chkAutoKebutuhan.onchange = () => handlers.onToggleAutoKebutuhan(!!chkAutoKebutuhan.checked);

  let minimized = false;
  const toggleMin = byId<HTMLButtonElement>("ks-ojol-toggle-min");
  if (toggleMin) {
    toggleMin.onclick = () => {
      minimized = !minimized;
      const body = byId("ks-ojol-body");
      if (body) body.style.display = minimized ? "none" : "";
      toggleMin.ariaExpanded = String(!minimized);
    };
  }
  const closeHudBtn = byId<HTMLButtonElement>("ks-ojol-close-hud");
  if (closeHudBtn) closeHudBtn.onclick = () => handlers.onClose();

  function updateMeter(key: "bensin" | "kondisi" | "kuota", val: number, critical: number, warning: number): void {
    const valElem = byId(`ks-ojol-val-${key}`);
    const barElem = byId(`ks-ojol-bar-${key}`);
    if (!valElem || !barElem) return;
    const reading = meterReading(val, critical, warning);
    valElem.textContent = reading ? `${reading.percent}%` : "--%";
    barElem.style.width = `${reading ? reading.percent : 0}%`;
    const meter = barElem.closest?.<HTMLElement>(".ks-hud__meter");
    if (meter) meter.dataset.level = reading ? reading.level : "none";
  }

  return {
    setVisible(visible) {
      hud.style.display = visible ? "block" : "none";
    },
    update(state) {
      const badge = byId("ks-ojol-badge-status");
      const start = byId("ks-ojol-btn-start");
      if (!badge || !start) return;

      const chk = byId<HTMLInputElement>("ks-ojol-chk-auto-kebutuhan");
      if (chk) chk.checked = state.autoKebutuhan;

      updateMeter("bensin", state.bars.bensin, state.minBensin || 20, 35);
      updateMeter("kondisi", state.bars.kondisi, state.minKondisi || 25, 40);
      updateMeter("kuota", state.bars.kuota, state.minKuota || 16, 30);

      badge.textContent = state.autoOjol ? "Narik" : "Nonaktif";
      badge.dataset.live = String(state.autoOjol);
      start.textContent = state.autoOjol ? "⏹ Berhenti" : "▶ Mulai Narik";
      start.dataset.action = state.autoOjol ? "stop" : "";
      hud.dataset.run = state.autoOjol ? "on" : "off";

      const statusText = byId("ks-ojol-status-text");
      const statCount = byId("ks-ojol-stat-count");
      const statKoin = byId("ks-ojol-stat-koin");
      const lastRoute = byId("ks-ojol-last-route");
      if (statusText) statusText.textContent = state.statusMessage;
      if (statCount) statCount.textContent = `${state.ordersCompleted}`;
      if (statKoin) statKoin.textContent = `+${(state.totalEarnedKoin / 1000).toFixed(1)} 🪙`;
      if (lastRoute) lastRoute.textContent = state.lastRoute || "-";
    },
    // Log memuat teks dari server (nama toko, pesan error): selalu di-escape sebelum masuk innerHTML.
    renderLogs(logs) {
      const logList = byId("ks-ojol-log-list");
      if (logList) logList.innerHTML = logs.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
    }
  };
}
