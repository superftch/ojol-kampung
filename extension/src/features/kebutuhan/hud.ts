// KampungSebelah - Kebutuhan HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey, setToneText, switchRow, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
import {
  ALL_NEEDS,
  CHARACTER_NEEDS,
  NEED_META,
  OJOL_NEEDS,
  VEHICLE_DISPLAY_THRESHOLDS,
  isOjolNeed,
  meterLevel,
  type CharacterNeed,
  type NeedKey,
  type OjolNeed,
  type AutoToggle,
  type KeepRunningTarget
} from "./engine.ts";

/** Teks khusus panel Kebutuhan (CONTENT-GUIDELINES). Nama kebutuhan tetap dari NEED_META. */
export const KEBUTUHAN_TEXT = {
  title: "Kebutuhan",
  /** Bar Bensin/Mesin/Kuota: diisi Auto Ojol di server, hanya ditampilkan. */
  vehicleNeeds: "Ojol needs",
  vehicleNote: "Auto Ojol (web or extension) always refills these. Turn them on to refill without Auto Ojol.",
  vehicleForced: (label: string): string => `${label} is always refilled while Auto Ojol runs`,
  characterNeeds: "Character needs",
  listrik: "Electricity token",
  listrikHint: "Buy a PLN token for your house when electricity runs low",
  refillNeed: (label: string, threshold: number): string => `Refill ${label} automatically below ${threshold}%`,
  activityLog: "Activity log",
  startButton: "Start",
  stopButton: "Stop",
  connectButton: "Connect",
  /** Setelan per fitur web: OFF = server menjeda fitur selama tidak ada tab game terbuka. */
  keepRunning: "Keep running when the game is closed",
  keepRunningHint: "When off, it pauses while no game tab is open and resumes when you open the game.",
  webOjol: "Auto Ojol (web)",
  webOjolSwitch: "Run Auto Ojol on the server",
  webOjolHint: "Takes orders in Otomatis mode, same as Run Ojol on the web dashboard.",
  webOjolBlocked: "Stop Ojol in this browser first.",
  unavailable: "Kebutuhan isn't available on this page. It works everywhere except Diving, Mancing and Berburu, or while it's running."
} as const;

export const KEBUTUHAN_HUD_ID = "ks-kebutuhan-hud";
export const HUD_POS_STORAGE_KEY = "ks_hud_pos_kebutuhan";

export interface KebutuhanHudHandlers {
  onToggleNeed(key: AutoToggle, enabled: boolean): void;
  onToggleKeepRunning(target: KeepRunningTarget, enabled: boolean): void;
  onToggleWebOjol(enabled: boolean): void;
  onStartStop(): void;
  onClose(): void;
}

/** Setelan akun dari server (sama dengan dashboard web). Bukan penyimpanan lokal. */
export interface KebutuhanHudConfig {
  /** Auto kebutuhan berjalan (setidaknya satu kebutuhan ON dan worker tidak berhenti). */
  readonly enabled: boolean;
  readonly enabledNeeds: Readonly<Partial<Record<AutoToggle, boolean>>>;
  /** Auto Ojol web menyala: toggle kebutuhan Ojol terkunci ON. */
  readonly vehicleForced: boolean;
  readonly thresholds: Readonly<Partial<Record<CharacterNeed, number>>>;
  /** Setelan "tetap jalan saat game ditutup" per fitur web (default true). */
  readonly keepRunning: Readonly<Record<KeepRunningTarget, boolean>>;
}

/** View model presentasi Kebutuhan (R6.2A): ditulis mesin, dibaca HUD lama ATAU tampilan workspace. */
export interface KebutuhanViewModel {
  /** Kontrol tampil di sini: rute Kebutuhan, atau di mana pun selama berjalan (aturan lama panel). */
  available: boolean;
  state: KebutuhanHudState;
  logs: readonly LogItem[];
}

export interface KebutuhanHudState {
  readonly config: KebutuhanHudConfig;
  /** Status eksekusi yang sama dengan yang dilaporkan ke popup (trackRunState). */
  readonly runState: ExecutionState;
  readonly statusMessage: string;
  readonly statusTone?: Tone;
  readonly needs: Readonly<Partial<Record<CharacterNeed, number>>>;
  readonly ojolBars: Readonly<Record<OjolNeed, number | null>>;
  /** Kontrol server dapat dipakai (akun web tertaut & akun game tersinkron, tidak sedang mengirim). */
  readonly canControl: boolean;
  /** Belum tertaut ke akun web: tombol utama memulai Connect (auto kebutuhan wajib tertaut). */
  readonly needsConnect: boolean;
  /** Ojol extension sedang berjalan di tab ini: Auto Ojol web tidak boleh dinyalakan bersamaan. */
  readonly webOjolBlocked: boolean;
}

export interface KebutuhanHudController {
  readonly element: HTMLElement;
  setVisible(visible: boolean): void;
  update(state: KebutuhanHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

function renderMeterRows(keys: readonly NeedKey[]): string {
  return keys
    .map((k) => {
      const meta = NEED_META[k];
      const label = `<label class="ks-hud__meter-label"><input type="checkbox" class="kp-check" id="ks-keb-chk-${k}" /> ${meta.label}</label>`;
      return `
          <div class="ks-hud__meter ks-keb-meter" data-level="none">
            ${label}
            <span id="ks-keb-val-${k}" class="ks-hud__meter-value">–</span>
            <div class="ks-hud__meter-track"><div id="ks-keb-bar-${k}" class="ks-hud__meter-fill"></div></div>
          </div>
        `;
    })
    .join("");
}

/** Isi kontrol (sama untuk HUD lama & workspace; id sama, hanya satu presentasi yang aktif). */
function bodyMarkup(): string {
  return `
          <div id="ks-keb-status" class="ks-hud__status" role="status" data-idle="true">${MESSAGE.readyPressStart}</div>
          <section class="ks-hud__section ks-hud__meters" aria-labelledby="ks-keb-sec-char">
            <h4 id="ks-keb-sec-char" class="kp-t-section kp-group__title">${KEBUTUHAN_TEXT.characterNeeds}</h4>
            ${renderMeterRows(CHARACTER_NEEDS)}
            <label class="ks-hud__meter-label" title="${KEBUTUHAN_TEXT.listrikHint}"><input type="checkbox" class="kp-check" id="ks-keb-chk-listrik" /> ${KEBUTUHAN_TEXT.listrik}</label>
          </section>
          <section class="ks-hud__section ks-hud__meters" aria-labelledby="ks-keb-sec-vehicle">
            <h4 id="ks-keb-sec-vehicle" class="kp-t-section kp-group__title">${KEBUTUHAN_TEXT.vehicleNeeds}</h4>
            ${renderMeterRows(OJOL_NEEDS)}
            <p class="kp-t-desc">${KEBUTUHAN_TEXT.vehicleNote}</p>
          </section>
          <div class="ks-hud__actions">
            <button type="button" id="ks-keb-btn-start" class="ks-hud__primary">${KEBUTUHAN_TEXT.startButton}</button>
          </div>
          ${switchRow("ks-keb-keep-kebutuhan", KEBUTUHAN_TEXT.keepRunning, true, { desc: KEBUTUHAN_TEXT.keepRunningHint })}
          <section class="ks-hud__section" aria-labelledby="ks-keb-sec-ojol">
            <h4 id="ks-keb-sec-ojol" class="kp-t-section kp-group__title">${KEBUTUHAN_TEXT.webOjol}</h4>
            ${switchRow("ks-keb-ojol-web", KEBUTUHAN_TEXT.webOjolSwitch, false, { desc: KEBUTUHAN_TEXT.webOjolHint })}
            ${switchRow("ks-keb-keep-ojol", KEBUTUHAN_TEXT.keepRunning, true, { desc: KEBUTUHAN_TEXT.keepRunningHint })}
          </section>
          <details class="ks-hud__section ks-hud__logs">
            <summary>${KEBUTUHAN_TEXT.activityLog}</summary>
            <div id="ks-keb-log-list" class="ks-hud__log" aria-label="${KEBUTUHAN_TEXT.activityLog}" aria-live="polite">
            <span>${MESSAGE.noActivityYet}</span>
          </div>
          </details>`;
}

interface KebutuhanControls {
  update(state: KebutuhanHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

/**
 * Ikat kontrol di dalam `scope`. `runRoot` menerima data-run (aksen status); `closeBtn` hanya ada di HUD lama.
 */
function bindControls(scope: HTMLElement, handlers: KebutuhanHudHandlers, runRoot: HTMLElement, closeBtn: HTMLElement | null): KebutuhanControls {
  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null => scope.querySelector<T>(`#${id}`);
  for (const k of [...CHARACTER_NEEDS, "listrik", ...OJOL_NEEDS] as const) {
    const chk = q<HTMLInputElement>(`ks-keb-chk-${k}`);
    if (chk) chk.onchange = () => handlers.onToggleNeed(k, chk.checked);
  }
  const btnStart = q<HTMLButtonElement>("ks-keb-btn-start");
  if (btnStart) btnStart.onclick = () => handlers.onStartStop();
  const keepSwitches: Record<KeepRunningTarget, HTMLInputElement | null> = {
    kebutuhan: q<HTMLInputElement>("ks-keb-keep-kebutuhan"),
    ojol: q<HTMLInputElement>("ks-keb-keep-ojol")
  };
  for (const target of ["kebutuhan", "ojol"] as const) {
    const sw = keepSwitches[target];
    if (sw) sw.onchange = () => handlers.onToggleKeepRunning(target, sw.checked);
  }
  const webOjol = q<HTMLInputElement>("ks-keb-ojol-web");
  if (webOjol) webOjol.onchange = () => handlers.onToggleWebOjol(webOjol.checked);

  const badge = q("ks-keb-badge");
  const statusText = q("ks-keb-status");
  // Log memuat teks dari server (pesan error): renderer selalu meng-escape.
  const renderLogs = createLogRenderer(q("ks-keb-log-list"), { emptyText: MESSAGE.noActivityYet });

  return {
    update(state) {
      syncHideButton(closeBtn, state.config.enabled);
      const on = state.config.enabled;
      if (badge) {
        badge.textContent = EXECUTION_LABEL[state.runState];
        badge.dataset.live = String(on);
      }
      if (btnStart) {
        btnStart.textContent = state.needsConnect ? KEBUTUHAN_TEXT.connectButton : on ? KEBUTUHAN_TEXT.stopButton : KEBUTUHAN_TEXT.startButton;
        btnStart.dataset.action = state.needsConnect ? "connect" : on ? "stop" : "";
        btnStart.disabled = !state.needsConnect && !state.canControl;
      }
      runRoot.dataset.run = on ? "on" : "off";
      setToneText(statusText, state.statusMessage, state.statusTone);

      for (const target of ["kebutuhan", "ojol"] as const) {
        const sw = keepSwitches[target];
        if (!sw) continue;
        sw.checked = state.config.keepRunning[target];
        sw.disabled = !state.canControl;
      }
      if (webOjol) {
        webOjol.checked = state.config.vehicleForced;
        // Mematikan selalu boleh; menyalakan diblok selama Ojol extension berjalan di tab ini.
        webOjol.disabled = !state.canControl || (state.webOjolBlocked && !state.config.vehicleForced);
        webOjol.title = webOjol.disabled && state.webOjolBlocked ? KEBUTUHAN_TEXT.webOjolBlocked : "";
      }

      const listrik = q<HTMLInputElement>("ks-keb-chk-listrik");
      if (listrik) {
        listrik.checked = state.config.enabledNeeds.listrik === true;
        listrik.disabled = !state.canControl;
      }
      for (const k of ALL_NEEDS) {
        const threshold = isOjolNeed(k) ? VEHICLE_DISPLAY_THRESHOLDS[k] : state.config.thresholds[k] ?? 50;
        const chk = q<HTMLInputElement>(`ks-keb-chk-${k}`);
        if (chk) {
          const forced = isOjolNeed(k) && state.config.vehicleForced;
          chk.checked = forced || state.config.enabledNeeds[k] === true;
          chk.disabled = forced || !state.canControl;
          chk.title = forced ? KEBUTUHAN_TEXT.vehicleForced(NEED_META[k].label) : KEBUTUHAN_TEXT.refillNeed(NEED_META[k].label, threshold);
        }
        const val = isOjolNeed(k) ? state.ojolBars[k] : state.needs[k];
        const valEl = q(`ks-keb-val-${k}`);
        const barEl = q(`ks-keb-bar-${k}`);
        if (!valEl || !barEl) continue;
        const meter = barEl.closest<HTMLElement>(".ks-hud__meter");
        if (typeof val !== "number") {
          valEl.textContent = "–";
          barEl.style.width = "0%";
          if (meter) meter.dataset.level = "none";
          continue;
        }
        const clamped = Math.max(0, Math.min(100, Math.round(val)));
        valEl.textContent = `${clamped}%`;
        barEl.style.width = `${clamped}%`;
        if (meter) meter.dataset.level = meterLevel(clamped, threshold);
      }
    },
    renderLogs
  };
}

export function createKebutuhanHud(
  handlers: KebutuhanHudHandlers,
  life: Lifecycle
): KebutuhanHudController | null {
  if (document.getElementById(KEBUTUHAN_HUD_ID)) return null;

  const hud = document.createElement("div");
  hud.id = KEBUTUHAN_HUD_ID;
  hud.className = "ks-hud";
  hud.dataset.activity = "kebutuhan";
  hud.setAttribute("aria-labelledby", "ks-kebutuhan-hud-title");
  hud.setAttribute("role", "region");
  Object.assign(hud.style, { position: "fixed", top: "var(--hud-top, 76px)", right: "var(--hud-gutter, 16px)", width: "288px", display: "none" });

  hud.innerHTML = `
        <header id="ks-keb-header" class="ks-hud__header">
          <div class="ks-hud__heading">
            <h2 id="ks-kebutuhan-hud-title" class="ks-hud__title kp-with-icon">${icon("kebutuhan", { size: "lg" })}${KEBUTUHAN_TEXT.title}</h2>
            <span id="ks-keb-badge" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-keb-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-keb-body" aria-expanded="true"></button>
            <button id="ks-keb-close" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.hidePanel}" title="${UI_TEXT.hidePanel}">${icon("close")}</button>
          </div>
        </header>
        <div id="ks-keb-body" class="ks-hud__body ks-hud__stack">${bodyMarkup()}
        </div>
      `;

  document.body.appendChild(hud);
  life.add(() => hud.remove());

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null => hud.querySelector<T>(`#${id}`);
  const header = q("ks-keb-header");
  // Cukup header (60px) yang wajib terlihat; badan panel boleh melewati tepi bawah.
  if (header) life.add(makeDraggable(hud, { handle: header, storageKey: HUD_POS_STORAGE_KEY, margin: 8, keepVisible: 60, dock: { order: 30 } }));

  bindMinimize({ button: q("ks-keb-min"), body: q("ks-keb-body"), storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY) });
  const closeBtn = q("ks-keb-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();
  const controls = bindControls(hud, handlers, hud, closeBtn);

  return {
    element: hud,
    setVisible(visible) {
      hud.style.display = visible ? "block" : "none";
      refreshDock();
    },
    update: controls.update,
    renderLogs: controls.renderLogs
  };
}

/**
 * Tampilan Kebutuhan di Unified Workspace (R6.2A). Sumber daya tampilan terdaftar di `life` per-mount; melepas
 * tampilan tidak menyentuh mesin. Di luar ketersediaan (rute pengecualian saat tidak berjalan) kontrol diganti
 * pemberitahuan, sama seperti panel lama yang disembunyikan di sana.
 */
export function mountKebutuhanWorkspaceView(
  container: HTMLElement,
  handlers: KebutuhanHudHandlers,
  store: { get(): KebutuhanViewModel; subscribe(fn: (m: KebutuhanViewModel) => void): () => void },
  life: Lifecycle
): void {
  container.innerHTML = `
      <div class="ks-hud__stack" data-activity="kebutuhan">
        <div class="ks-hud__row">
          <h3 id="ks-kebutuhan-hud-title" class="ks-hud__title kp-with-icon">${icon("kebutuhan", { size: "lg" })}${KEBUTUHAN_TEXT.title}</h3>
          <span id="ks-keb-badge" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
        </div>
        <div id="ks-keb-unavailable" class="ks-hud__status" role="status" hidden>${escapeHtml(KEBUTUHAN_TEXT.unavailable)}</div>
        <div id="ks-keb-body" class="ks-hud__stack">${bodyMarkup()}
        </div>
      </div>`;
  const wrap = container.querySelector<HTMLElement>('[data-activity="kebutuhan"]') ?? container;
  const controls = bindControls(container, handlers, wrap, null);
  const notice = container.querySelector<HTMLElement>("#ks-keb-unavailable");
  const body = container.querySelector<HTMLElement>("#ks-keb-body");
  const render = (m: KebutuhanViewModel): void => {
    if (notice && notice.hidden !== m.available) notice.hidden = m.available;
    if (body && body.hidden === m.available) body.hidden = !m.available;
    controls.update(m.state);
    controls.renderLogs(m.logs);
  };
  render(store.get());
  life.add(store.subscribe(render));
  life.add(() => { container.innerHTML = ""; });
}
