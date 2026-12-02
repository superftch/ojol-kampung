// KampungSebelah - Auto-Kebutuhan HUD (presentasi & adapter DOM)
import { escapeHtml } from "../../shared/html.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import {
  ALL_NEEDS,
  CHARACTER_NEEDS,
  NEED_META,
  OJOL_NEEDS,
  clampDraggedHudPos,
  clampRestoredHudPos,
  getThresholdForNeed,
  isOjolNeed,
  meterLevel,
  type KebutuhanConfig,
  type NeedKey,
  type NeedValues,
  type OjolBars
} from "./engine.ts";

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
  readonly statusMessage: string;
  readonly needs: NeedValues;
  readonly ojolBars: OjolBars;
}

export interface KebutuhanHudController {
  readonly element: HTMLElement;
  setVisible(visible: boolean): void;
  update(state: KebutuhanHudState): void;
  renderLogs(logs: readonly string[]): void;
}

function renderMeterRows(keys: readonly NeedKey[]): string {
  return keys
    .map((k) => {
      const meta = NEED_META[k];
      return `
          <div class="ks-hud__meter ks-keb-meter" data-level="none">
            <label class="ks-hud__meter-label"><input type="checkbox" id="ks-keb-chk-${k}" title="Isi otomatis ${meta.label}" /> ${meta.icon} ${meta.label}</label>
            <span id="ks-keb-val-${k}" class="ks-hud__meter-value">--%</span>
            <div class="ks-hud__meter-track"><div id="ks-keb-bar-${k}" class="ks-hud__meter-fill"></div></div>
          </div>
        `;
    })
    .join("");
}

function viewport(): { width: number; height: number } {
  return { width: window.innerWidth, height: window.innerHeight };
}

/**
 * HUD bisa digeser lewat header. Posisi disimpan di `ks_hud_pos_kebutuhan`. Clamping sengaja
 * berbeda dari shared/draggable (header boleh di dekat tepi bawah walau badan panel melewati
 * viewport), jadi tetap lokal; semua listener didaftarkan lewat lifecycle.
 */
function attachDrag(elem: HTMLElement, handle: HTMLElement, life: Lifecycle): void {
  try {
    const raw = localStorage.getItem(HUD_POS_STORAGE_KEY);
    const pos: unknown = raw ? JSON.parse(raw) : null;
    if (pos && typeof pos === "object") {
      const { left, top } = pos as Record<string, unknown>;
      if (typeof left === "number" && typeof top === "number") {
        const p = clampRestoredHudPos(left, top, viewport());
        elem.style.left = `${p.left}px`;
        elem.style.top = `${p.top}px`;
        elem.style.right = "auto";
      }
    }
  } catch { /* posisi tersimpan rusak: pakai default */ }

  let dragging = false;
  let startX = 0;
  let startY = 0;
  let origLeft = 0;
  let origTop = 0;
  life.listen<MouseEvent>(handle, "mousedown", (e) => {
    if (e.target instanceof Element && e.target.closest("button, input, select")) return;
    dragging = true;
    const rect = elem.getBoundingClientRect();
    origLeft = rect.left;
    origTop = rect.top;
    startX = e.clientX;
    startY = e.clientY;
    elem.style.right = "auto";
    e.preventDefault();
  });
  life.listen<MouseEvent>(window, "mousemove", (e) => {
    if (!dragging) return;
    const p = clampDraggedHudPos(origLeft + (e.clientX - startX), origTop + (e.clientY - startY), elem.offsetWidth, viewport());
    elem.style.left = `${p.left}px`;
    elem.style.top = `${p.top}px`;
  });
  life.listen(window, "mouseup", () => {
    if (!dragging) return;
    dragging = false;
    const rect = elem.getBoundingClientRect();
    try {
      localStorage.setItem(HUD_POS_STORAGE_KEY, JSON.stringify({ left: rect.left, top: rect.top }));
    } catch { /* storage penuh/diblokir */ }
  });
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
  hud.setAttribute("aria-labelledby", "ks-kebutuhan-hud-title");
  hud.setAttribute("role", "region");
  hud.style.cssText =
    "position:fixed;--hud-top:min(80px, 18dvh);top:var(--hud-top);right:var(--hud-gutter, 290px);width:288px;z-index:999998;display:none;";

  hud.innerHTML = `
        <header id="ks-keb-header" class="ks-hud__header">
          <div class="ks-hud__heading">
            <h2 id="ks-kebutuhan-hud-title" class="ks-hud__title">Auto Kebutuhan</h2>
            <span id="ks-keb-badge" class="ks-hud__badge">Nonaktif</span>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-keb-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-keb-body" aria-expanded="true"></button>
            <button id="ks-keb-close" class="ks-hud__icon" type="button" aria-label="Sembunyikan panel">×</button>
          </div>
        </header>
        <div id="ks-keb-body" class="ks-hud__body ks-hud__stack">
          <div id="ks-keb-status" class="ks-hud__status" role="status">Siap pantau kebutuhan</div>
          <div class="ks-hud__section ks-hud__meters" aria-label="Kebutuhan ojol">
            ${renderMeterRows(OJOL_NEEDS)}
          </div>
          <div class="ks-hud__section ks-hud__meters" aria-label="Kebutuhan karakter">
            ${renderMeterRows(CHARACTER_NEEDS)}
            <label class="ks-hud__field" for="ks-keb-thr">Isi saat di bawah (%)
              <input id="ks-keb-thr" type="number" min="10" max="95" value="${escapeHtml(config.defaultCharThreshold)}" style="width:64px;" />
            </label>
          </div>
          <div class="ks-hud__actions ks-hud__actions--tools" style="grid-template-columns:1fr auto;">
            <button type="button" id="ks-keb-btn-start" class="ks-hud__primary">▶ Mulai Pantau</button>
            <button type="button" id="ks-keb-btn-now" class="ks-hud__icon-btn" title="Cek & penuhi sekarang" aria-label="Cek dan penuhi sekarang">🔄</button>
          </div>
          <div id="ks-keb-log-list" class="ks-hud__log" aria-label="Log aktivitas" aria-live="polite">
            <div>[Sistem] Auto-Kebutuhan siap.</div>
          </div>
        </div>
      `;

  document.body.appendChild(hud);
  life.add(() => hud.remove());

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null => hud.querySelector<T>(`#${id}`);
  const header = q("ks-keb-header");
  if (header) attachDrag(hud, header, life);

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

  let minimized = false;
  const minBtn = q("ks-keb-min");
  const body = q("ks-keb-body");
  if (minBtn) {
    minBtn.onclick = () => {
      minimized = !minimized;
      if (body) body.style.display = minimized ? "none" : "";
      minBtn.setAttribute("aria-expanded", String(!minimized));
    };
  }
  const closeBtn = q("ks-keb-close");
  if (closeBtn) closeBtn.onclick = () => handlers.onClose();

  const badge = q("ks-keb-badge");
  const statusText = q("ks-keb-status");
  const logList = q("ks-keb-log-list");

  return {
    element: hud,
    setVisible(visible) {
      hud.style.display = visible ? "block" : "none";
    },
    update(state) {
      const on = state.config.enabled;
      if (badge) {
        badge.textContent = on ? "Aktif" : "Nonaktif";
        badge.dataset.live = String(on);
      }
      if (btnStart) {
        btnStart.textContent = on ? "⏹ Berhenti" : "▶ Mulai Pantau";
        btnStart.dataset.action = on ? "stop" : "";
      }
      hud.dataset.run = on ? "on" : "off";
      if (statusText) statusText.textContent = state.statusMessage;

      for (const k of ALL_NEEDS) {
        const chk = q<HTMLInputElement>(`ks-keb-chk-${k}`);
        if (chk) chk.checked = state.config.enabledNeeds[k] !== false;

        const val = isOjolNeed(k) ? state.ojolBars[k] : state.needs[k];
        const valEl = q(`ks-keb-val-${k}`);
        const barEl = q(`ks-keb-bar-${k}`);
        if (!valEl || !barEl) continue;
        const meter = barEl.closest<HTMLElement>(".ks-hud__meter");
        if (typeof val !== "number") {
          valEl.textContent = "--%";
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
    renderLogs(logs) {
      // Log memuat teks dari server (nama toko, pesan error): selalu di-escape sebelum masuk innerHTML.
      if (logList) logList.innerHTML = logs.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
    }
  };
}
