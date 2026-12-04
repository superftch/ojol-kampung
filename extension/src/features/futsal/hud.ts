// KampungSebelah - Futsal: HUD radar (presentasi & adapter DOM). Semua teks dinamis lewat textContent.
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, markIdle, minimizeStorageKey, setToneText, switchRow, type Tone } from "../../shared/hud-shell.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT } from "../../shared/ui-text.ts";
import { overlayControlMarkup } from "../../shared/workspace/overlay.ts";
import { FIELD } from "./engine.ts";
import { findMe, formatScoreLine, isFutsalMode, staminaLevel, type FutsalLiveState, type FutsalMode } from "./snapshot.ts";

/** Teks HUD Futsal (English, docs/CONTENT-GUIDELINES.md). Setelan laga hanya di tampilan Futsal (R7A.2). */
export const FUTSAL_TEXT = {
  title: "Futsal",
  initialStatus: MESSAGE.readyPressStart,
  start: "Start [F]",
  stop: "Stop [F]",
  modeLabel: "Futsal mode",
  exportDebugLog: "Export debug log",
  exportTelemetry: "Export telemetry (JSON)",
  uploadToggle: "Upload match logs to the server",
  spectating: "Spectating or on the bench",
  stamina: "Stamina",
  diagnostics: "Diagnostics",
  modeSolo: "Solo dribble",
  modeTeam: "Team (pass & shoot)",
  modeRadar: "Radar only",
  /** R7A.2: setelan laga di tampilan Futsal (satu-satunya lokasi; dulu "Futsal options" di popup). */
  matchSettings: "Match settings",
  modeField: "Mode",
  autoPlay: "Auto-play [F]",
  autoPlayHint: "Starts the autopilot when a match begins.",
  scoreAnnouncement: (home: number, away: number): string => `Score ${home} to ${away}`,
  suggestion: (action: string): string => `Suggestion: ${action}`,
  uploadSending: (attempt: number): string => (attempt === 0 ? "Uploading match log…" : `Retrying match log upload (${attempt})…`),
  uploadSent: "Match log uploaded",
  /** Diagnostics: `detail` boleh berisi kode HTTP (bagian ini memang Diagnostics). */
  uploadFailed: (detail: string, retrying: boolean): string => `Couldn't upload match log: ${detail}${retrying ? ". Retrying…" : ""}`,
  noResponse: "no response",
  radarLabel: "Futsal pitch radar",
  radarCanvasLabel: "Futsal pitch radar: you in yellow, teammates in blue, opponents in red, the ball in white.",
  radarHintShown: "Visible during a match · drag to move",
  radarHintContext: "Shows during a match",
  radarHintHidden: "Hidden",
  unavailable: "Futsal controls appear here during a match. The pitch radar shows the live match."
} as const;

export const FUTSAL_HUD_ID = "ks-futsal-hud";
export const HUD_POS_STORAGE_KEY = "ks_futsal_hud_pos";
/** Overlay radar lapangan (R6.3B): id DOM, kunci posisi (terdaftar di hud-registry) dan preferensi visibilitas. */
export const FUTSAL_RADAR_OVERLAY_ID = "ks-futsal-radar-overlay";
export const FUTSAL_RADAR_POS_KEY = "ks_hud_pos_futsal_radar";
export const FUTSAL_RADAR_VISIBLE_KEY = "ks_futsal_radar_visible";

export interface FutsalHudHandlers {
  onModeChange(mode: FutsalMode): void;
  /** R7A.2: Auto-play [F] (ks_futsal_settings.autoStart), dulu di popup. */
  onAutoStartChange?(enabled: boolean): void;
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
  /** R7A.2: setelan Auto-play tersimpan (hanya tampilan workspace yang menampilkannya). */
  setAutoStart?(enabled: boolean): void;
  setStatus(text: string): void;
  /** Skor, waktu, dan stamina dari state. */
  renderState(state: FutsalLiveState): void;
  /** Kotak debug pasca-pertandingan; null menyembunyikannya. */
  renderDebug(lines: readonly string[] | null): void;
  setUploadEnabled(enabled: boolean): void;
  /** Status unggah log laga terakhir (teks pendek). */
  setUploadStatus(text: string, tone?: Tone): void;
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

export function drawPitchRadar(canvas: HTMLCanvasElement, state: FutsalLiveState): void {
  const ctx = canvas.getContext?.("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const pad = 6;
  const pw = W - pad * 2;
  const ph = H - pad * 2;

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#166534"; // design-allow: functional pitch radar canvas (pitch background)
  ctx.fillRect(0, 0, W, H);

  // Garis lapangan
  ctx.strokeStyle = "rgba(255,255,255,0.55)"; // design-allow: functional pitch radar canvas (pitch lines)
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
  ctx.fillStyle = "rgba(255,255,255,0.75)"; // design-allow: functional pitch radar canvas (goal marks)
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
    ctx.fillStyle = isMe ? "#facc15" : p.tim === myTeam ? "#38bdf8" : "#f87171"; // design-allow: functional pitch radar canvas (player dots by team)
    ctx.fill();
    if (isMe) {
      ctx.strokeStyle = "#ffffff"; // design-allow: functional pitch radar canvas (own player ring)
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
  }

  if (state.bola) {
    const { px, py } = radarPoint(state.bola.x, state.bola.z, W, H, pad);
    ctx.beginPath();
    ctx.arc(px, py, 3, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff"; // design-allow: functional pitch radar canvas (ball)
    ctx.fill();
    ctx.strokeStyle = "#0f172a"; // design-allow: functional pitch radar canvas (ball outline)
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
  hud.dataset.activity = "futsal";
  hud.setAttribute("role", "region");
  hud.setAttribute("aria-labelledby", "ks-futsal-title");
  // Tata letak awal saja (posisi/lebar/tampil); warna & spasi di public/hud.css.
  hud.style.position = "fixed";
  hud.style.top = "var(--hud-top,76px)";
  hud.style.right = "var(--hud-gutter,16px)";
  hud.style.width = "280px";
  hud.style.display = "none";

  const header = document.createElement("header");
  header.className = "ks-hud__header";
  header.innerHTML = `
          <div class="ks-hud__heading">
            <h2 id="ks-futsal-title" class="ks-hud__title kp-with-icon">${icon("futsal", { size: "lg" })}${FUTSAL_TEXT.title}</h2>
          </div>
          <button type="button" class="ks-hud__icon" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-futsal-body" aria-expanded="true"></button>
        `;
  const body = document.createElement("div");
  body.id = "ks-futsal-body";
  body.className = "ks-hud__body ks-hud__stack";
  bindMinimize({ button: header.querySelector("button"), body, storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY), mode: "hidden" });
  hud.append(header, body);
  const controls = buildControls(body, mode, handlers);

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
    ...controls
  };
}

/** Tampilan workspace Futsal (R6.2C): kontrol yang sama; di luar laga hanya pemberitahuan. */
export function mountFutsalWorkspaceView(
  container: HTMLElement, mode: FutsalMode, handlers: FutsalHudHandlers, life: Lifecycle, autoStart = true
): FutsalHud {
  // R7A.2: setelan laga selalu terlihat (Auto-play harus bisa diatur SEBELUM laga), dengan label yang terlihat.
  // Kontrol bermain (Stop [F], skor, stamina) tetap hanya saat laga.
  container.innerHTML = `
      <div class="ks-hud__stack" data-activity="futsal" id="ks-futsal-view">
        <div class="ks-hud__row">
          <h3 id="ks-futsal-title" class="ks-hud__title kp-with-icon">${icon("futsal", { size: "lg" })}${FUTSAL_TEXT.title}</h3>
          <span id="ks-futsal-badge" class="ks-hud__badge" data-live="true" hidden>${EXECUTION_LABEL.running}</span>
        </div>
        <div id="ks-futsal-unavailable" class="ks-hud__status" role="status">${FUTSAL_TEXT.unavailable}</div>
        <div id="ks-futsal-body" class="ks-hud__stack" hidden></div>
        <div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="ks-futsal-settings-title">
          <div class="ks-hud__label" id="ks-futsal-settings-title">${FUTSAL_TEXT.matchSettings}</div>
          <label class="ks-hud__field"><span>${FUTSAL_TEXT.modeField}</span>${modeSelectMarkup("ks-futsal-mode-setting")}</label>
          ${switchRow("ks-futsal-autoplay", FUTSAL_TEXT.autoPlay, autoStart, { desc: FUTSAL_TEXT.autoPlayHint })}
        </div>${overlayControlMarkup("ks-futsal")}
      </div>`;
  life.add(() => { container.innerHTML = ""; });
  const root = container.querySelector<HTMLElement>("#ks-futsal-view") ?? container;
  const notice = container.querySelector<HTMLElement>("#ks-futsal-unavailable");
  const body = container.querySelector<HTMLElement>("#ks-futsal-body") ?? root;
  const badge = container.querySelector<HTMLElement>("#ks-futsal-badge");
  const modeSetting = container.querySelector<HTMLSelectElement>("#ks-futsal-mode-setting");
  const autoPlay = container.querySelector<HTMLInputElement>("#ks-futsal-autoplay");
  if (modeSetting) {
    modeSetting.value = mode;
    life.listen(modeSetting, "change", () => {
      const value = modeSetting.value;
      if (isFutsalMode(value)) handlers.onModeChange(value);
    });
  }
  if (autoPlay) life.listen(autoPlay, "change", () => handlers.onAutoStartChange?.(autoPlay.checked));
  // Radar lapangan tampil sebagai overlay terpisah (R6.3B); tampilan workspace tidak punya kanvas sendiri.
  const controls = buildControls(body, mode, handlers, { pitch: false, modeSelect: false });
  return {
    root,
    setVisible(visible) {
      if (notice && notice.hidden !== visible) notice.hidden = visible;
      if (body.hidden === visible) body.hidden = !visible;
    },
    ...controls,
    setMode(next) {
      if (modeSetting) modeSetting.value = next;
    },
    setAutoEnabled(enabled) {
      controls.setAutoEnabled(enabled);
      if (badge) badge.hidden = !enabled;
    },
    setAutoStart(enabled) {
      if (autoPlay) autoPlay.checked = enabled;
    }
  };
}

function modeSelectMarkup(id: string): string {
  return `<select id="${id}" class="ks-futsal-mode">` + [
    `<option value="solo">${FUTSAL_TEXT.modeSolo}</option>`,
    `<option value="team">${FUTSAL_TEXT.modeTeam.replace("&", "&amp;")}</option>`,
    `<option value="radar">${FUTSAL_TEXT.modeRadar}</option>`
  ].join("") + "</select>";
}

/** Bangun kontrol Futsal di dalam `body` (panel lama dan workspace). */
function buildControls(
  body: HTMLElement, mode: FutsalMode, handlers: FutsalHudHandlers, opts: { pitch: boolean; modeSelect?: boolean } = { pitch: true }
): Omit<FutsalHud, "root" | "setVisible"> {
  // R7A.2: baris skor memuat jam laga (berubah tiap detik), jadi bukan live region. Pembaca layar hanya
  // diberi tahu saat skor berubah.
  const scoreEl = document.createElement("div");
  scoreEl.className = "ks-futsal-score";
  scoreEl.textContent = formatScoreLine({ skor: [0, 0], sisa: 0 });
  body.appendChild(scoreEl);
  const scoreLive = document.createElement("span");
  scoreLive.className = "kp-sr-only";
  scoreLive.setAttribute("aria-live", "polite");
  body.appendChild(scoreLive);
  let lastScore = "";

  const radarCanvas = opts.pitch ? document.createElement("canvas") : null;
  if (radarCanvas) {
    radarCanvas.width = 220;
    radarCanvas.height = 114;
    radarCanvas.className = "ks-futsal-pitch";
    body.appendChild(radarCanvas);
  }

  const stamWrap = document.createElement("div");
  stamWrap.className = "ks-hud__meter";
  stamWrap.dataset.level = "ok";
  stamWrap.innerHTML = `<span class="ks-hud__meter-label">${FUTSAL_TEXT.stamina}</span><span class="ks-hud__meter-value"></span><div class="ks-hud__meter-track"><div class="ks-hud__meter-fill" style="width:100%"></div></div>`;
  const staminaBarEl = stamWrap.querySelector<HTMLElement>(".ks-hud__meter-fill");
  const staminaValueEl = stamWrap.querySelector<HTMLElement>(".ks-hud__meter-value");
  body.appendChild(stamWrap);

  const statusEl = document.createElement("div");
  statusEl.className = "ks-hud__status";
  statusEl.setAttribute("role", "status");
  statusEl.textContent = FUTSAL_TEXT.initialStatus;
  markIdle(statusEl, FUTSAL_TEXT.initialStatus);
  body.appendChild(statusEl);

  const modeSelect = document.createElement("select");
  modeSelect.className = "ks-futsal-mode";
  modeSelect.setAttribute("aria-label", FUTSAL_TEXT.modeLabel);
  // Satu kunci: ks_futsal_settings.mode (panel lama, tes mesin; workspace memakai "Match settings").
  modeSelect.innerHTML = [
    `<option value="solo">${FUTSAL_TEXT.modeSolo}</option>`,
    `<option value="team">${FUTSAL_TEXT.modeTeam.replace("&", "&amp;")}</option>`,
    `<option value="radar">${FUTSAL_TEXT.modeRadar}</option>`
  ].join("");
  modeSelect.value = mode;
  modeSelect.onchange = () => {
    const value = modeSelect.value;
    if (value === "solo" || value === "team" || value === "radar") handlers.onModeChange(value);
  };
  if (opts.modeSelect !== false) body.appendChild(modeSelect);

  const btnToggle = document.createElement("button");
  btnToggle.type = "button";
  btnToggle.className = "ks-hud__primary";
  btnToggle.style.width = "100%";
  btnToggle.textContent = FUTSAL_TEXT.start;
  btnToggle.onclick = () => handlers.onToggle();
  body.appendChild(btnToggle);

  // Diagnostics (terlipat): unduhan log/telemetri dan kiriman log laga bukan kontrol bermain.
  const diagnostics = document.createElement("details");
  diagnostics.className = "ks-hud__section";
  diagnostics.id = "ks-futsal-diagnostics";
  const diagnosticsSummary = document.createElement("summary");
  diagnosticsSummary.textContent = FUTSAL_TEXT.diagnostics;
  diagnostics.appendChild(diagnosticsSummary);
  const liveLogLabel = FUTSAL_TEXT.exportDebugLog;
  const btnCopyLiveLog = document.createElement("button");
  btnCopyLiveLog.type = "button";
  btnCopyLiveLog.className = "ks-futsal-diag-btn";
  btnCopyLiveLog.textContent = liveLogLabel;
  btnCopyLiveLog.onclick = () => handlers.onDownload(btnCopyLiveLog, liveLogLabel);
  diagnostics.appendChild(btnCopyLiveLog);

  const uploadRow = document.createElement("label");
  uploadRow.className = "ks-futsal-upload";
  const uploadCheck = document.createElement("input");
  uploadCheck.type = "checkbox";
  uploadCheck.checked = true;
  uploadCheck.onchange = () => handlers.onUploadToggle(uploadCheck.checked);
  const uploadText = document.createElement("span");
  uploadText.textContent = FUTSAL_TEXT.uploadToggle;
  uploadRow.append(uploadCheck, uploadText);
  diagnostics.appendChild(uploadRow);
  const uploadStatusEl = document.createElement("div");
  uploadStatusEl.className = "ks-futsal-upload-status";
  uploadStatusEl.setAttribute("role", "status");
  uploadStatusEl.hidden = true;
  diagnostics.appendChild(uploadStatusEl);

  const debugBoxEl = document.createElement("div");
  debugBoxEl.className = "ks-futsal-debug";
  debugBoxEl.hidden = true;
  const debugTextEl = document.createElement("pre");
  debugTextEl.className = "ks-futsal-debug__text";
  const telemetryLabel = FUTSAL_TEXT.exportTelemetry;
  const btnCopyDebug = document.createElement("button");
  btnCopyDebug.type = "button";
  btnCopyDebug.style.width = "100%";
  btnCopyDebug.textContent = telemetryLabel;
  btnCopyDebug.onclick = () => handlers.onDownload(btnCopyDebug, telemetryLabel);
  debugBoxEl.appendChild(debugTextEl);
  debugBoxEl.appendChild(btnCopyDebug);
  diagnostics.appendChild(debugBoxEl);

  body.appendChild(diagnostics);

  return {
    setMode(next) {
      modeSelect.value = next;
    },
    setAutoEnabled(enabled) {
      btnToggle.textContent = enabled ? FUTSAL_TEXT.stop : FUTSAL_TEXT.start;
      btnToggle.dataset.action = enabled ? "stop" : "";
    },
    setStatus(text) {
      statusEl.textContent = text;
      markIdle(statusEl, text);
    },
    renderState(state) {
      scoreEl.textContent = formatScoreLine(state);
      const score = FUTSAL_TEXT.scoreAnnouncement(state.skor[0], state.skor[1]);
      if (score !== lastScore) {
        // Laga baru (0–0) tidak diumumkan; perubahan skor berikutnya diumumkan sekali.
        if (lastScore) scoreLive.textContent = score;
        lastScore = score;
      }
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
        debugBoxEl.hidden = true;
        return;
      }
      debugTextEl.textContent = lines.join("\n");
      debugBoxEl.hidden = false;
    },
    setUploadEnabled(enabled) {
      uploadCheck.checked = enabled;
    },
    setUploadStatus(text, tone) {
      setToneText(uploadStatusEl, text, tone);
      uploadStatusEl.hidden = !text;
    },
    drawRadar(state) {
      if (radarCanvas) drawPitchRadar(radarCanvas, state);
    }
  };
}
