// KampungSebelah - Kebutuhan HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey, setToneText, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
import {
  ALL_NEEDS,
  CHARACTER_NEEDS,
  NEED_META,
  OJOL_NEEDS,
  getThresholdForNeed,
  isOjolNeed,
  meterLevel,
  type KebutuhanConfig,
  type NeedKey,
  type NeedValues,
  type OjolBars
} from "./engine.ts";

/** Teks khusus panel Kebutuhan (CONTENT-GUIDELINES). Nama kebutuhan tetap dari NEED_META. */
export const KEBUTUHAN_TEXT = {
  title: "Kebutuhan",
  /** Kelompok Bensin/Mesin/Kuota (enabledNeeds), terpisah dari opsi Ojol "Refill between orders". */
  vehicleNeeds: "Vehicle needs",
  characterNeeds: "Character needs",
  refillBelow: "Refill below (%)",
  refillNeed: (label: string): string => `Refill ${label} automatically`,
  runNow: "Check and refill now",
  activityLog: "Activity log",
  startButton: "Start",
  stopButton: "Stop"
} as const;

export const KEBUTUHAN_HUD_ID = "ks-kebutuhan-hud";
export const HUD_POS_STORAGE_KEY = "ks_hud_pos_kebutuhan";

export interface KebutuhanHudHandlers {
  onToggleNeed(key: NeedKey, enabled: boolean): void;
  onThresholdInput(raw: string): number;
  onStartStop(): void;
  onRunNow(): void;
  onClose(): void;
}

export interface KebutuhanHudState {
  readonly config: KebutuhanConfig;
  /** Status eksekusi yang sama dengan yang dilaporkan ke popup (trackRunState). */
  readonly runState: ExecutionState;
  readonly statusMessage: string;
  readonly statusTone?: Tone;
  readonly needs: NeedValues;
  readonly ojolBars: OjolBars;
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
      return `
          <div class="ks-hud__meter ks-keb-meter" data-level="none">
            <label class="ks-hud__meter-label"><input type="checkbox" id="ks-keb-chk-${k}" title="${escapeHtml(KEBUTUHAN_TEXT.refillNeed(meta.label))}" /> ${meta.label}</label>
            <span id="ks-keb-val-${k}" class="ks-hud__meter-value">–</span>
            <div class="ks-hud__meter-track"><div id="ks-keb-bar-${k}" class="ks-hud__meter-fill"></div></div>
          </div>
        `;
    })
    .join("");
}

export function createKebutuhanHud(
  config: KebutuhanConfig,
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
        <div id="ks-keb-body" class="ks-hud__body ks-hud__stack">
          <div id="ks-keb-status" class="ks-hud__status" role="status">${MESSAGE.readyPressStart}</div>
          <div class="ks-hud__section ks-hud__meters" aria-label="${KEBUTUHAN_TEXT.vehicleNeeds}">
            ${renderMeterRows(OJOL_NEEDS)}
          </div>
          <div class="ks-hud__section ks-hud__meters" aria-label="${KEBUTUHAN_TEXT.characterNeeds}">
            ${renderMeterRows(CHARACTER_NEEDS)}
            <label class="ks-hud__field" for="ks-keb-thr">${KEBUTUHAN_TEXT.refillBelow}
              <input id="ks-keb-thr" type="number" min="10" max="95" value="${escapeHtml(config.defaultCharThreshold)}" class="ks-hud__num" />
            </label>
          </div>
          <div class="ks-hud__actions ks-hud__actions--tools ks-hud__actions--pair">
            <button type="button" id="ks-keb-btn-start" class="ks-hud__primary">${KEBUTUHAN_TEXT.startButton}</button>
            <button type="button" id="ks-keb-btn-now" class="ks-hud__icon-btn" title="${KEBUTUHAN_TEXT.runNow}" aria-label="${KEBUTUHAN_TEXT.runNow}">${icon("refresh")}</button>
          </div>
          <div id="ks-keb-log-list" class="ks-hud__log" aria-label="${KEBUTUHAN_TEXT.activityLog}" aria-live="polite">
            <span>${MESSAGE.noActivityYet}</span>
          </div>
        </div>
      `;

  document.body.appendChild(hud);
  life.add(() => hud.remove());

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null => hud.querySelector<T>(`#${id}`);
  const header = q("ks-keb-header");
  // Cukup header (60px) yang wajib terlihat; badan panel boleh melewati tepi bawah.
  if (header) life.add(makeDraggable(hud, { handle: header, storageKey: HUD_POS_STORAGE_KEY, margin: 8, keepVisible: 60, dock: { order: 30 } }));

  for (const k of ALL_NEEDS) {
    const chk = q<HTMLInputElement>(`ks-keb-chk-${k}`);
    if (chk) chk.onchange = () => handlers.onToggleNeed(k, chk.checked);
  }

  const thrInput = q<HTMLInputElement>("ks-keb-thr");
  if (thrInput) {
    thrInput.onchange = () => {
      thrInput.value = String(handlers.onThresholdInput(thrInput.value));
    };
  }

  const btnStart = q("ks-keb-btn-start");
  if (btnStart) btnStart.onclick = () => handlers.onStartStop();
  const btnNow = q("ks-keb-btn-now");
  if (btnNow) btnNow.onclick = () => handlers.onRunNow();

  bindMinimize({ button: q("ks-keb-min"), body: q("ks-keb-body"), storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY) });
  const closeBtn = q("ks-keb-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();

  const badge = q("ks-keb-badge");
  const statusText = q("ks-keb-status");
  // Log memuat teks dari server (nama toko, pesan error): renderer selalu meng-escape.
  const renderLogs = createLogRenderer(q("ks-keb-log-list"), { emptyText: MESSAGE.noActivityYet });

  return {
    element: hud,
    setVisible(visible) {
      hud.style.display = visible ? "block" : "none";
      refreshDock();
    },
    update(state) {
      syncHideButton(closeBtn, state.config.enabled);
      const on = state.config.enabled;
      if (badge) {
        badge.textContent = EXECUTION_LABEL[state.runState];
        badge.dataset.live = String(on);
      }
      if (btnStart) {
        btnStart.textContent = on ? KEBUTUHAN_TEXT.stopButton : KEBUTUHAN_TEXT.startButton;
        btnStart.dataset.action = on ? "stop" : "";
      }
      hud.dataset.run = on ? "on" : "off";
      setToneText(statusText, state.statusMessage, state.statusTone);

      for (const k of ALL_NEEDS) {
        const chk = q<HTMLInputElement>(`ks-keb-chk-${k}`);
        if (chk) chk.checked = state.config.enabledNeeds[k] !== false;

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
        if (meter) meter.dataset.level = meterLevel(clamped, getThresholdForNeed(k, state.config));
      }
    },
    renderLogs
  };
}
