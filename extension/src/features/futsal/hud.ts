// KampungSebelah - Futsal: HUD radar (presentasi & adapter DOM). Semua teks dinamis lewat textContent.
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, minimizeStorageKey } from "../../shared/hud-shell.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { FIELD } from "./engine.ts";
import { findMe, formatScoreLine, staminaLevel, type FutsalLiveState, type FutsalMode } from "./snapshot.ts";

export const FUTSAL_HUD_ID = "ks-futsal-hud";
const HUD_POS_STORAGE_KEY = "ks_futsal_hud_pos";

export interface FutsalHudHandlers {
  onModeChange(mode: FutsalMode): void;
  onToggle(): void;
  /** Tombol unduh telemetri; `label` = teks bawaan tombol. */
  onDownload(button: HTMLButtonElement, label: string): void;
  /** Toggle unggah otomatis log laga ke server. */
  onUploadToggle(enabled: boolean): void;
}

export interface FutsalHud {
  readonly root: HTMLElement;
  setVisible(visible: boolean): void;
  setMode(mode: FutsalMode): void;
  setAutoEnabled(enabled: boolean): void;
  setStatus(text: string): void;
  /** Skor, waktu, dan stamina dari state. */
  renderState(state: FutsalLiveState): void;
  /** Kotak debug pasca-pertandingan; null menyembunyikannya. */
  renderDebug(lines: readonly string[] | null): void;
  setUploadEnabled(enabled: boolean): void;
  /** Status unggah log laga terakhir (teks pendek). */
  setUploadStatus(text: string): void;
  drawRadar(state: FutsalLiveState): void;
}

/** Posisi piksel radar untuk koordinat lapangan (x, z). */
export function radarPoint(x: number, z: number, width: number, height: number, pad = 6): { px: number; py: number } {
  const pw = width - pad * 2;
  const ph = height - pad * 2;
  return {
    px: pad + ((x + FIELD.halfLength) / FIELD.length) * pw,
    py: pad + ((z + FIELD.halfWidth) / FIELD.width) * ph
  };
}

function drawRadar(canvas: HTMLCanvasElement, state: FutsalLiveState): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const pad = 6;
  const pw = W - pad * 2;
  const ph = H - pad * 2;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#166534";
  ctx.fillRect(0, 0, W, H);

  // Garis lapangan
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 1;
  ctx.strokeRect(pad, pad, pw, ph);
  ctx.beginPath();
  ctx.moveTo(W / 2, pad);
  ctx.lineTo(W / 2, H - pad);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(W / 2, H / 2, 16, 0, Math.PI * 2);
  ctx.stroke();

  // Gawang kiri & kanan
  const gTop = pad + ((FIELD.halfWidth - FIELD.goalHalfWidth) / FIELD.width) * ph;
  const gH = ((FIELD.goalHalfWidth * 2) / FIELD.width) * ph;
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.fillRect(pad - 3, gTop, 3, gH);
  ctx.fillRect(W - pad, gTop, 3, gH);

  const me = findMe(state);
  const myTeam = me ? me.tim : 0;
  const myId = me ? me.id : state.myId;

  for (const p of state.pemain) {
    const { px, py } = radarPoint(p.x, p.z, W, H, pad);
    const isMe = p.id === myId;
    ctx.beginPath();
    ctx.arc(px, py, isMe ? 4.5 : 3.3, 0, Math.PI * 2);
    ctx.fillStyle = isMe ? "#facc15" : p.tim === myTeam ? "#38bdf8" : "#f87171";
    ctx.fill();
    if (isMe) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  if (state.bola) {
    const { px, py } = radarPoint(state.bola.x, state.bola.z, W, H, pad);
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

/** Bangun HUD (tersembunyi) dan pasang ke body. Dibongkar oleh lifecycle. */
export function createFutsalHud(mode: FutsalMode, handlers: FutsalHudHandlers, life: Lifecycle): FutsalHud {
  const hud = document.createElement("div");
  hud.id = FUTSAL_HUD_ID;
  // Di atas overlay game futsal (canvas & dialog bawaan memakai z-index tinggi).
  hud.className = "ks-hud ks-hud--top";
  hud.setAttribute("role", "region");
  hud.setAttribute("aria-labelledby", "ks-futsal-title");
  hud.style.cssText = "position:fixed;top:var(--hud-top,76px);right:var(--hud-gutter,16px);width:280px;display:none;";

  const header = document.createElement("header");
  header.className = "ks-hud__header";
  header.innerHTML = `
          <div class="ks-hud__heading">
            <h2 id="ks-futsal-title" class="ks-hud__title">Radar Futsal</h2>
          </div>
          <button type="button" class="ks-hud__icon" aria-label="Lipat atau buka panel" aria-controls="ks-futsal-body" aria-expanded="true"></button>
        `;
  const body = document.createElement("div");
  body.id = "ks-futsal-body";
  body.className = "ks-hud__body ks-hud__stack";
  bindMinimize({ button: header.querySelector("button"), body, storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY), mode: "hidden" });
  hud.append(header, body);

  const scoreEl = document.createElement("div");
  scoreEl.className = "ks-futsal-score";
  scoreEl.setAttribute("aria-live", "polite");
  scoreEl.textContent = "Skor 0 - 0 · 0:00";
  body.appendChild(scoreEl);

  const radarCanvas = document.createElement("canvas");
  radarCanvas.width = 220;
  radarCanvas.height = 114;
  radarCanvas.style.cssText = "width:100%;height:auto;border-radius:8px;border:1px solid rgba(255,255,255,0.18);display:block;background:#14532d;";
  body.appendChild(radarCanvas);

  const stamWrap = document.createElement("div");
  stamWrap.className = "ks-hud__meter";
  stamWrap.dataset.level = "ok";
  stamWrap.innerHTML = `<span class="ks-hud__meter-label">⚡ Stamina</span><span class="ks-hud__meter-value"></span><div class="ks-hud__meter-track"><div class="ks-hud__meter-fill" style="width:100%"></div></div>`;
  const staminaBarEl = stamWrap.querySelector<HTMLElement>(".ks-hud__meter-fill");
  const staminaValueEl = stamWrap.querySelector<HTMLElement>(".ks-hud__meter-value");
  body.appendChild(stamWrap);

  const statusEl = document.createElement("div");
  statusEl.className = "ks-hud__status";
  statusEl.setAttribute("role", "status");
  statusEl.textContent = "Siap bermain";
  body.appendChild(statusEl);

  const modeSelect = document.createElement("select");
  modeSelect.style.cssText = "width:100%;";
  modeSelect.setAttribute("aria-label", "Mode futsal");
  modeSelect.innerHTML = [
    `<option value="solo">⚡ Solo Gocek</option>`,
    `<option value="team">🤝 Tim (Oper & Tembak)</option>`,
    `<option value="radar">👁️ Radar Saja</option>`
  ].join("");
  modeSelect.value = mode;
  modeSelect.onchange = () => {
    const value = modeSelect.value;
    if (value === "solo" || value === "team" || value === "radar") handlers.onModeChange(value);
  };
  body.appendChild(modeSelect);

  const btnToggle = document.createElement("button");
  btnToggle.type = "button";
  btnToggle.className = "ks-hud__primary";
  btnToggle.style.width = "100%";
  btnToggle.textContent = "⚽ Mulai Main [F]";
  btnToggle.onclick = () => handlers.onToggle();
  body.appendChild(btnToggle);

  const liveLogLabel = "Unduh log debug";
  const btnCopyLiveLog = document.createElement("button");
  btnCopyLiveLog.type = "button";
  btnCopyLiveLog.style.cssText = "width:100%;min-height:28px;font-size:11px;color:var(--hud-muted);";
  btnCopyLiveLog.textContent = liveLogLabel;
  btnCopyLiveLog.onclick = () => handlers.onDownload(btnCopyLiveLog, liveLogLabel);
  body.appendChild(btnCopyLiveLog);

  const uploadRow = document.createElement("label");
  uploadRow.style.cssText = "display:flex;align-items:center;gap:6px;font-size:11px;color:var(--hud-muted);cursor:pointer;";
  const uploadCheck = document.createElement("input");
  uploadCheck.type = "checkbox";
  uploadCheck.checked = true;
  uploadCheck.onchange = () => handlers.onUploadToggle(uploadCheck.checked);
  const uploadText = document.createElement("span");
  uploadText.textContent = "Kirim log laga ke server";
  uploadRow.append(uploadCheck, uploadText);
  body.appendChild(uploadRow);
  const uploadStatusEl = document.createElement("div");
  uploadStatusEl.style.cssText = "display:none;font-size:11px;color:var(--hud-muted);";
  body.appendChild(uploadStatusEl);

  const debugBoxEl = document.createElement("div");
  debugBoxEl.style.cssText = "display:none;padding:7px;border-radius:8px;background:rgba(0,0,0,0.22);border:1px solid rgba(250,204,21,0.35);font-size:11px;line-height:1.45;color:#fef08a;";
  const debugTextEl = document.createElement("pre");
  debugTextEl.style.cssText = "margin:0 0 6px;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--hud-text);";
  const telemetryLabel = "Unduh telemetri JSON";
  const btnCopyDebug = document.createElement("button");
  btnCopyDebug.type = "button";
  btnCopyDebug.style.width = "100%";
  btnCopyDebug.textContent = telemetryLabel;
  btnCopyDebug.onclick = () => handlers.onDownload(btnCopyDebug, telemetryLabel);
  debugBoxEl.appendChild(debugTextEl);
  debugBoxEl.appendChild(btnCopyDebug);
  body.appendChild(debugBoxEl);

  document.body.appendChild(hud);
  life.add(() => hud.remove());
  // Geser & simpan posisi (kunci & format sama seperti sebelumnya) lewat util bersama.
  life.add(makeDraggable(hud, { handle: header, storageKey: HUD_POS_STORAGE_KEY, margin: 4, dock: { order: 5 } }));

  return {
    root: hud,
    setVisible(visible) {
      hud.style.display = visible ? "block" : "none";
      refreshDock();
    },
    setMode(next) {
      modeSelect.value = next;
    },
    setAutoEnabled(enabled) {
      btnToggle.textContent = enabled ? "⏹ Berhenti [F]" : "⚽ Mulai Main [F]";
      btnToggle.dataset.action = enabled ? "stop" : "";
    },
    setStatus(text) {
      statusEl.textContent = text;
    },
    renderState(state) {
      scoreEl.textContent = formatScoreLine(state);
      const me = findMe(state);
      if (me && staminaBarEl) {
        const pct = Math.round(Math.min(1, Math.max(0, me.stamina ?? 1)) * 100);
        staminaBarEl.style.width = `${pct}%`;
        stamWrap.dataset.level = staminaLevel(pct);
        if (staminaValueEl) staminaValueEl.textContent = `${pct}%`;
      }
    },
    renderDebug(lines) {
      if (!lines) {
        debugBoxEl.style.display = "none";
        return;
      }
      debugTextEl.textContent = lines.join("\n");
      debugBoxEl.style.display = "block";
    },
    setUploadEnabled(enabled) {
      uploadCheck.checked = enabled;
    },
    setUploadStatus(text) {
      uploadStatusEl.textContent = text;
      uploadStatusEl.style.display = text ? "block" : "none";
    },
    drawRadar(state) {
      drawRadar(radarCanvas, state);
    }
  };
}
