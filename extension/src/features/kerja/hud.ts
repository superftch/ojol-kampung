// KampungSebelah - Kerja HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey, setToneText, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { formatMilliKoinDelta, formatRatio, formatTimeRangeWib } from "../../shared/format.ts";
import { EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
import {
  countLampuMati,
  isRecord,
  planNextKantorAction,
  type KerjaConfig,
  type KerjaToggleKey
} from "./engine.ts";

/** Teks khusus panel Kerja (CONTENT-GUIDELINES). Urusan/Kejadian/Absen/Kantor = istilah game. */
export const KERJA_TEXT = {
  title: "Kerja",
  startButton: "Start",
  stopButton: "Stop",
  /** Melanjutkan run yang dijeda verifikasi manusia (bukan run baru). */
  resumeButton: "Resume",
  refreshStatus: "Refresh Kantor status",
  openKantor: "Open the Kantor room in the game",
  walkInUi: "Walk in 3D at the Kantor",
  walkInUiTitle: "Presses the game's own Kantor buttons so your character walks to each desk.",
  autoUrusan: "Urusan",
  autoKejadian: "Kejadian",
  autoBersama: "Group activities",
  autoSesiAbsen: "Absen each session",
  stopWhenDone: "Stop when targets are met",
  autoWaitSchedule: "Wait for office hours",
  targetPoints: "Points target",
  targetPointsPlaceholder: "Kantor default",
  activityLog: "Activity log",
  holiday: "Kantor holiday",
  closed: "Kantor closed",
  noJob: "No active job found yet",
  noJobHint: "Press Refresh to check again.",
  open: "Open",
  closedShort: "Closed"
} as const;

export const KERJA_HUD_ID = "ks-kerja-hud";
export const HUD_POS_STORAGE_KEY = "ks_auto_kerja_hud_pos";

export type JobMode = "kantor" | "malam" | "none";

export interface SessionStats {
  urusan: number;
  poin: number;
  paket: number;
  koinMilli: number;
  lampu: number;
}

export interface KerjaHudState {
  readonly config: KerjaConfig;
  readonly isRunning: boolean;
  readonly pausedForVerify: boolean;
  /** Status eksekusi (badge & popup lewat trackRunState). */
  readonly runState: ExecutionState;
  readonly statusText: string;
  readonly statusTone?: Tone;
  readonly activeJobMode: JobMode;
  /** Status kantor terakhir dari server (tidak tepercaya). */
  readonly lastKantor: unknown;
  /** Status kerja malam terakhir dari server (tidak tepercaya). */
  readonly lastMalam: unknown;
  readonly stats: SessionStats;
}

export interface KerjaHudHandlers {
  onToggle(key: KerjaToggleKey, enabled: boolean): void;
  onTargetPoin(value: string): void;
  onStartStop(): void;
  onRefresh(): void;
  onOpenKantor(): void;
  onClose(): void;
}

export interface KerjaHudController {
  readonly element: HTMLElement;
  update(state: KerjaHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

const TOGGLE_INPUTS: ReadonlyArray<readonly [id: string, key: KerjaToggleKey]> = [
  ["ks-kerja-opt-walk", "walkInUi"],
  ["ks-kerja-opt-urusan", "autoUrusan"],
  ["ks-kerja-opt-kejadian", "autoKejadian"],
  ["ks-kerja-opt-bersama", "autoBersama"],
  ["ks-kerja-opt-absen", "autoSesiAbsen"],
  ["ks-kerja-opt-stop", "stopWhenDone"],
  ["ks-kerja-opt-wait", "autoWaitSchedule"]
];

/** Markup HUD (statis kecuali nilai opsi tersimpan; nilai teks di-escape). */
export function renderKerjaHudHtml(config: KerjaConfig): string {
  const checked = (on: boolean): string => (on ? "checked" : "");
  return `
        <header id="ks-kerja-header" class="ks-hud__header">
          <div class="ks-hud__heading">
            <h2 id="ks-kerja-hud-title" class="ks-hud__title kp-with-icon">${icon("kerja", { size: "lg" })}${KERJA_TEXT.title}</h2>
            <span id="ks-kerja-badge" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-kerja-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-kerja-body" aria-expanded="true"></button>
            <button id="ks-kerja-close" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.hidePanel}" title="${UI_TEXT.hidePanel}">${icon("close")}</button>
          </div>
        </header>
        <div id="ks-kerja-body" class="ks-hud__body ks-hud__stack">
          <div class="ks-hud__section ks-hud__list">
            <div id="ks-kerja-job">${MESSAGE.loading}</div>
            <div id="ks-kerja-progress" class="ks-hud__meta">–</div>
            <div id="ks-kerja-session" class="ks-hud__meta">${kerjaSessionText("kantor", EMPTY_STATS)}</div>
          </div>

          <div id="ks-kerja-status" class="ks-hud__status" role="status">${MESSAGE.readyPressStart}</div>

          <div class="ks-hud__actions ks-hud__actions--tools">
            <button type="button" id="ks-kerja-btn-start" class="ks-hud__primary">${KERJA_TEXT.startButton}</button>
            <button type="button" id="ks-kerja-btn-refresh" class="ks-hud__icon-btn" title="${KERJA_TEXT.refreshStatus}" aria-label="${KERJA_TEXT.refreshStatus}">${icon("refresh")}</button>
            <button type="button" id="ks-kerja-btn-open" class="ks-hud__icon-btn" title="${KERJA_TEXT.openKantor}" aria-label="${KERJA_TEXT.openKantor}">${icon("open")}</button>
          </div>

          <details class="ks-hud__section">
            <summary>Advanced</summary>
            <div class="ks-hud__options">
              <label class="ks-hud__wide" title="${KERJA_TEXT.walkInUiTitle}"><input type="checkbox" id="ks-kerja-opt-walk" ${checked(config.walkInUi)}><span>${KERJA_TEXT.walkInUi}</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-urusan" ${checked(config.autoUrusan)}><span>${KERJA_TEXT.autoUrusan}</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-kejadian" ${checked(config.autoKejadian)}><span>${KERJA_TEXT.autoKejadian}</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-bersama" ${checked(config.autoBersama)}><span>${KERJA_TEXT.autoBersama}</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-absen" ${checked(config.autoSesiAbsen)}><span>${KERJA_TEXT.autoSesiAbsen}</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-stop" ${checked(config.stopWhenDone)}><span>${KERJA_TEXT.stopWhenDone}</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-wait" ${checked(config.autoWaitSchedule)}><span>${KERJA_TEXT.autoWaitSchedule}</span></label>
            </div>
            <label class="ks-hud__field" for="ks-kerja-target-poin">${KERJA_TEXT.targetPoints}
              <input type="number" id="ks-kerja-target-poin" min="1" max="999" placeholder="${KERJA_TEXT.targetPointsPlaceholder}" value="${escapeHtml(config.customTargetPoin)}">
            </label>
          </details>

          <div id="ks-kerja-logs" class="ks-hud__log" aria-label="${KERJA_TEXT.activityLog}" aria-live="polite"><span>${MESSAGE.noActivityYet}</span></div>
        </div>
      `;
}

export interface JobView {
  /** HTML (sudah di-escape) atau teks polos untuk baris pekerjaan & progres. */
  jobHtml: string | null;
  jobText: string | null;
  progressHtml: string | null;
  progressText: string | null;
  sessionText: string;
}

const EMPTY_STATS: SessionStats = { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 };

/** "This session: 1 Urusan · +5 points · +2.50 koin" (koinMilli = milli-koin server). */
export function kerjaSessionText(mode: JobMode, stats: SessionStats): string {
  const koin = formatMilliKoinDelta(stats.koinMilli);
  return mode === "malam"
    ? `This session: ${stats.lampu} ${stats.lampu === 1 ? "lamp" : "lamps"} · ${koin}`
    : `This session: ${stats.urusan} Urusan · +${stats.poin} points · ${koin}`;
}

/** Ringkasan pekerjaan untuk HUD; semua teks dari server di-escape sebelum jadi HTML. */
export function describeJob(state: Pick<KerjaHudState, "activeJobMode" | "lastKantor" | "lastMalam" | "config" | "stats">): JobView {
  const sessionText = kerjaSessionText(state.activeJobMode, state.stats);

  const kantor = state.lastKantor;
  if (state.activeJobMode === "kantor" && isRecord(kantor)) {
    const plan = planNextKantorAction(kantor, state.config);
    const fac = typeof kantor.nama === "string" && kantor.nama ? kantor.nama : "Kantor";
    const saya = isRecord(kantor.saya) ? kantor.saya : {};
    const prof = typeof saya.profesi === "string" ? saya.profesi : "";
    const jam = isRecord(kantor.jam) ? kantor.jam : {};
    const jamTxt = jam.from && jam.to ? formatTimeRangeWib(String(jam.from), String(jam.to)) : "";
    const jobHtml =
      `<b>${escapeHtml(fac)}</b>` +
      (prof ? ` · <span class="ks-hud__meta">${escapeHtml(prof)}</span>` : "") +
      (jamTxt ? ` <span class="ks-hud__meta">${escapeHtml(jamTxt)}</span>` : "");
    if ("summary" in plan) {
      const s = plan.summary;
      const sesiTxt = s.sesi.enabled
        ? ` · Sessions <b>${formatRatio(s.sesi.beresCount, s.sesi.jumlah)}</b>${s.sesi.absenEnabled ? ` (Absen ${formatRatio(s.sesi.absenDone, s.sesi.jumlah)})` : ""}`
        : "";
      return {
        jobHtml,
        jobText: null,
        progressHtml: `Packages: <b>${formatRatio(s.lunas, s.perHari)}</b> (${formatRatio(s.menuju, s.perPaket)}) · Points: <b>${formatRatio(s.poin, s.targetPoin)}</b>${sesiTxt}`,
        progressText: null,
        sessionText
      };
    }
    const alasan = typeof kantor.alasan === "string" && kantor.alasan ? kantor.alasan : null;
    return { jobHtml, jobText: null, progressHtml: null, progressText: alasan ?? (kantor.libur ? KERJA_TEXT.holiday : KERJA_TEXT.closed), sessionText };
  }
  if (state.activeJobMode === "malam" && isRecord(state.lastMalam)) {
    return {
      jobHtml: "<b>Kerja Malam</b>",
      jobText: null,
      progressHtml: `Lamps off: <b>${countLampuMati(state.lastMalam)}</b> · Status: <b>${state.lastMalam.buka ? KERJA_TEXT.open : KERJA_TEXT.closedShort}</b>`,
      progressText: null,
      sessionText
    };
  }
  return {
    jobHtml: null,
    jobText: KERJA_TEXT.noJob,
    progressHtml: null,
    progressText: KERJA_TEXT.noJobHint,
    sessionText
  };
}

export function createKerjaHud(config: KerjaConfig, handlers: KerjaHudHandlers, life: Lifecycle): KerjaHudController | null {
  if (document.getElementById(KERJA_HUD_ID)) return null;

  const hud = document.createElement("div");
  hud.id = KERJA_HUD_ID;
  hud.className = "ks-hud";
  hud.dataset.activity = "kerja";
  hud.setAttribute("aria-labelledby", "ks-kerja-hud-title");
  hud.setAttribute("role", "region");
  Object.assign(hud.style, { position: "fixed", top: "var(--hud-top, 76px)", right: "var(--hud-gutter, 16px)", width: "336px", display: "none" });
  hud.innerHTML = renderKerjaHudHtml(config);
  document.body.appendChild(hud);
  life.add(() => hud.remove());

  const q = <T extends HTMLElement = HTMLElement>(id: string): T | null => hud.querySelector<T>(`#${id}`);
  const header = q("ks-kerja-header");
  // Cukup header (60px) yang wajib terlihat; badan panel boleh melewati tepi bawah.
  if (header) life.add(makeDraggable(hud, { handle: header, storageKey: HUD_POS_STORAGE_KEY, margin: 8, keepVisible: 60, dock: { order: 20 } }));

  for (const [id, key] of TOGGLE_INPUTS) {
    const input = q<HTMLInputElement>(id);
    if (input) input.onchange = () => handlers.onToggle(key, Boolean(input.checked));
  }
  const targetInput = q<HTMLInputElement>("ks-kerja-target-poin");
  if (targetInput) targetInput.onchange = () => handlers.onTargetPoin(String(targetInput.value || "").trim());

  const btnStart = q("ks-kerja-btn-start");
  if (btnStart) btnStart.onclick = () => handlers.onStartStop();
  const btnRefresh = q("ks-kerja-btn-refresh");
  if (btnRefresh) btnRefresh.onclick = () => handlers.onRefresh();
  const btnOpen = q("ks-kerja-btn-open");
  if (btnOpen) btnOpen.onclick = () => handlers.onOpenKantor();
  const btnClose = q("ks-kerja-close");
  if (btnClose) btnClose.onclick = () => handlers.onClose();

  bindMinimize({ button: q("ks-kerja-min"), body: q("ks-kerja-body"), storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY) });

  const badge = q("ks-kerja-badge");
  const jobEl = q("ks-kerja-job");
  const progressEl = q("ks-kerja-progress");
  const sessEl = q("ks-kerja-session");
  const statusEl = q("ks-kerja-status");
  const renderLogs = createLogRenderer(q("ks-kerja-logs"), { emptyText: MESSAGE.noActivityYet });

  return {
    element: hud,
    update(state) {
      syncHideButton(btnClose, state.isRunning || state.pausedForVerify);
      if (badge) {
        badge.textContent = EXECUTION_LABEL[state.runState];
        badge.dataset.live = String(state.runState === "running");
        badge.dataset.state = state.runState === "waiting" || state.runState === "paused" ? "waiting" : "";
      }
      if (btnStart) {
        btnStart.textContent = state.isRunning ? KERJA_TEXT.stopButton : state.pausedForVerify ? KERJA_TEXT.resumeButton : KERJA_TEXT.startButton;
        btnStart.dataset.action = state.isRunning ? "stop" : state.pausedForVerify ? "wait" : "";
      }
      if (jobEl && progressEl) {
        const view = describeJob(state);
        if (view.jobHtml !== null) jobEl.innerHTML = view.jobHtml;
        else jobEl.textContent = view.jobText ?? "";
        if (view.progressHtml !== null) progressEl.innerHTML = view.progressHtml;
        else progressEl.textContent = view.progressText ?? "";
        if (sessEl) sessEl.textContent = view.sessionText;
      } else if (sessEl) {
        sessEl.textContent = describeJob(state).sessionText;
      }
      // Jeda verifikasi manusia selalu bertanda peringatan (ikon + warna), apa pun teks terakhirnya.
      setToneText(statusEl, state.statusText, state.statusTone ?? (state.pausedForVerify ? "warn" : undefined));
      hud.dataset.run = state.isRunning ? "on" : "off";
    },
    renderLogs
  };
}
