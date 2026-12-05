// KampungSebelah - Kerja HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { bindMinimize, createLogRenderer, markPrerequisite, minimizeStorageKey, setToneText, switchRow, syncHideButton, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { formatMilliKoinDelta, formatRatio, formatTimeRangeWib } from "../../shared/format.ts";
import { AUTH_LABEL, EXECUTION_LABEL, MESSAGE, UI_TEXT, type ExecutionState } from "../../shared/ui-text.ts";
import {
  countLampuMati,
  formatDurationShort,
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
  noJob: "No active Kantor or Kerja Malam job",
  jobSignedOut: "Job status is unavailable while signed out",
  open: "Open",
  closedShort: "Closed",
  opensIn: (duration: string): string => `Opens in ~${duration}`,
  unavailable: "Kerja isn't available on this page. It works everywhere except Mancing, Diving, Berburu and Airsoft, or while it's running."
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
  /** R7A.2: sesi game berakhir (401/403). Lencana tidak boleh menyatakan Ready. */
  readonly signedOut?: boolean;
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

/** Isi kontrol (sama untuk panel lama & workspace; id sama, hanya satu presentasi yang aktif). */
function bodyMarkup(config: KerjaConfig): string {
  return `
          <div class="ks-hud__section ks-hud__list">
            <div id="ks-kerja-job">${MESSAGE.loading}</div>
            <div id="ks-kerja-progress" class="ks-hud__meta">–</div>
            <div id="ks-kerja-session" class="ks-hud__meta">${kerjaSessionText("kantor", EMPTY_STATS)}</div>
          </div>

          <div id="ks-kerja-status" class="ks-hud__status" role="status" data-idle="true">${MESSAGE.readyPressStart}</div>

          <div class="ks-hud__actions ks-hud__actions--tools">
            <button type="button" id="ks-kerja-btn-start" class="ks-hud__primary">${KERJA_TEXT.startButton}</button>
            <button type="button" id="ks-kerja-btn-refresh" class="ks-hud__icon-btn" title="${KERJA_TEXT.refreshStatus}" aria-label="${KERJA_TEXT.refreshStatus}">${icon("refresh")}</button>
            <button type="button" id="ks-kerja-btn-open" class="ks-hud__icon-btn" title="${KERJA_TEXT.openKantor}" aria-label="${KERJA_TEXT.openKantor}">${icon("open")}</button>
          </div>

          <details class="ks-hud__section">
            <summary>Advanced</summary>
            <div class="kp-group">
              ${switchRow("ks-kerja-opt-walk", KERJA_TEXT.walkInUi, config.walkInUi, { title: KERJA_TEXT.walkInUiTitle })}
              ${switchRow("ks-kerja-opt-urusan", KERJA_TEXT.autoUrusan, config.autoUrusan)}
              ${switchRow("ks-kerja-opt-kejadian", KERJA_TEXT.autoKejadian, config.autoKejadian)}
              ${switchRow("ks-kerja-opt-bersama", KERJA_TEXT.autoBersama, config.autoBersama)}
              ${switchRow("ks-kerja-opt-absen", KERJA_TEXT.autoSesiAbsen, config.autoSesiAbsen)}
              ${switchRow("ks-kerja-opt-stop", KERJA_TEXT.stopWhenDone, config.stopWhenDone)}
              ${switchRow("ks-kerja-opt-wait", KERJA_TEXT.autoWaitSchedule, config.autoWaitSchedule)}
            </div>
            <label class="ks-hud__field" for="ks-kerja-target-poin">${KERJA_TEXT.targetPoints}
              <input type="number" id="ks-kerja-target-poin" min="1" max="999" placeholder="${KERJA_TEXT.targetPointsPlaceholder}" value="${escapeHtml(config.customTargetPoin)}">
            </label>
          </details>

          <details class="ks-hud__section ks-hud__logs">
            <summary>${KERJA_TEXT.activityLog}</summary>
            <div id="ks-kerja-logs" class="ks-hud__log" aria-label="${KERJA_TEXT.activityLog}" aria-live="polite"><span>${MESSAGE.noActivityYet}</span></div>
          </details>
        `;
}

/** Markup HUD (statis kecuali nilai opsi tersimpan; nilai teks di-escape). */
export function renderKerjaHudHtml(config: KerjaConfig): string {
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
        <div id="ks-kerja-body" class="ks-hud__body ks-hud__stack">${bodyMarkup(config)}</div>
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
export function describeJob(state: Pick<KerjaHudState, "activeJobMode" | "lastKantor" | "lastMalam" | "config" | "stats" | "signedOut">): JobView {
  const sessionText = kerjaSessionText(state.activeJobMode, state.stats);

  const kantor = state.lastKantor;
  if (state.activeJobMode === "kantor" && isRecord(kantor)) {
    const plan = planNextKantorAction(kantor, state.config);
    const fac = typeof kantor.nama === "string" && kantor.nama ? kantor.nama : "Kantor";
    const saya = isRecord(kantor.saya) ? kantor.saya : {};
    const prof = typeof saya.profesi === "string" ? saya.profesi : "";
    const jam = isRecord(kantor.jam) ? kantor.jam : {};
    const jamTxt = jam.from && jam.to ? formatTimeRangeWib(String(jam.from), String(jam.to)) : "";
    // Nama Kantor di baris sendiri; profesi & jam kerja satu baris meta di bawahnya.
    const metaTxt = [prof, jamTxt].filter(Boolean).join(" · ");
    const jobHtml =
      `<b>${escapeHtml(fac)}</b>` +
      (metaTxt ? `<span class="ks-hud__meta">${escapeHtml(metaTxt)}</span>` : "");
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
    // R6.3D: availability (closed/holiday + opening time), apart from the execution status line.
    const alasan = typeof kantor.alasan === "string" && kantor.alasan ? kantor.alasan : null;
    const label = alasan ?? (kantor.libur ? KERJA_TEXT.holiday : KERJA_TEXT.closed);
    const opens = plan.type === "closed" ? `<span class="ks-kerja-opens">${KERJA_TEXT.opensIn(formatDurationShort(plan.waitSec))}</span>` : "";
    const progressHtml = `<span class="ks-kerja-avail" data-state="closed">${icon("locked", { size: "sm" })}${escapeHtml(label)}</span>${opens}`;
    return { jobHtml, jobText: null, progressHtml, progressText: null, sessionText };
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
    // R7B: tanpa sesi, server tidak bisa ditanya; "tidak ada pekerjaan" tidak terbukti.
    jobText: state.signedOut ? KERJA_TEXT.jobSignedOut : KERJA_TEXT.noJob,
    progressHtml: null,
    // R6.3C: langkah berikutnya ada di baris status (satu pesan, bukan dua kartu).
    progressText: "",
    sessionText
  };
}

interface KerjaControls {
  update(state: KerjaHudState): void;
  renderLogs(logs: readonly LogItem[]): void;
}

/** Ikat kontrol lewat `find(id)`. `runRoot` menerima data-run; `closeBtn` hanya ada di panel lama. */
function bindControls(
  find: <T extends HTMLElement = HTMLElement>(id: string) => T | null,
  handlers: KerjaHudHandlers,
  runRoot: () => HTMLElement | null,
  closeBtn: HTMLElement | null
): KerjaControls {
  for (const [id, key] of TOGGLE_INPUTS) {
    const input = find<HTMLInputElement>(id);
    if (input) input.onchange = () => handlers.onToggle(key, Boolean(input.checked));
  }
  const targetInput = find<HTMLInputElement>("ks-kerja-target-poin");
  if (targetInput) targetInput.onchange = () => handlers.onTargetPoin(String(targetInput.value || "").trim());

  const btnStart = find("ks-kerja-btn-start");
  if (btnStart) btnStart.onclick = () => handlers.onStartStop();
  const btnRefresh = find("ks-kerja-btn-refresh");
  if (btnRefresh) btnRefresh.onclick = () => handlers.onRefresh();
  const btnOpen = find("ks-kerja-btn-open");
  if (btnOpen) btnOpen.onclick = () => handlers.onOpenKantor();

  const badge = find("ks-kerja-badge");
  const jobEl = find("ks-kerja-job");
  const progressEl = find("ks-kerja-progress");
  const sessEl = find("ks-kerja-session");
  const statusEl = find("ks-kerja-status");
  const renderLogs = createLogRenderer(find("ks-kerja-logs"), { emptyText: MESSAGE.noActivityYet });

  return {
    update(state) {
      syncHideButton(closeBtn, state.isRunning || state.pausedForVerify);
      if (badge) {
        // R7A.2: "Ready" saat sesi berakhir menyesatkan; lencana menyatakan Signed out (status eksekusi tetap dilaporkan apa adanya).
        const signedOutIdle = Boolean(state.signedOut) && state.runState === "ready";
        badge.textContent = signedOutIdle ? AUTH_LABEL.signedOut : EXECUTION_LABEL[state.runState];
        badge.dataset.live = String(state.runState === "running");
        badge.dataset.state = signedOutIdle || state.runState === "waiting" || state.runState === "paused" ? "waiting" : "";
      }
      if (btnStart) {
        btnStart.textContent = state.isRunning ? KERJA_TEXT.stopButton : state.pausedForVerify ? KERJA_TEXT.resumeButton : KERJA_TEXT.startButton;
        btnStart.dataset.action = state.isRunning ? "stop" : state.pausedForVerify ? "wait" : "";
        markPrerequisite(btnStart, Boolean(state.signedOut) && !state.isRunning && !state.pausedForVerify, "ks-kerja-status");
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
      const root = runRoot();
      if (root) root.dataset.run = state.isRunning ? "on" : "off";
    },
    renderLogs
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

  const btnClose = q("ks-kerja-close");
  if (btnClose) btnClose.onclick = () => handlers.onClose();
  bindMinimize({ button: q("ks-kerja-min"), body: q("ks-kerja-body"), storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY) });
  const controls = bindControls(q, handlers, () => hud, btnClose);

  return { element: hud, update: controls.update, renderLogs: controls.renderLogs };
}

/** View model presentasi Kerja (R6.2B): ditulis mesin, dibaca panel lama ATAU tampilan workspace. */
export interface KerjaViewModel {
  /** Kontrol tersedia di rute ini (aturan rute lama: KRJ-X04) atau Kerja sedang berjalan. */
  available: boolean;
  state: KerjaHudState;
  logs: readonly LogItem[];
}

/**
 * Tampilan Kerja di Unified Workspace (R6.2B). Kontrol tampil di rute Kerja (semua kecuali Mancing/Diving/Berburu/
 * Airsoft) atau selama berjalan; selain itu pemberitahuan. Sumber daya tampilan terdaftar di `life` per-mount;
 * melepas tampilan tidak menyentuh mesin.
 */
export function mountKerjaWorkspaceView(
  container: HTMLElement,
  handlers: KerjaHudHandlers,
  store: { get(): KerjaViewModel; subscribe(fn: (m: KerjaViewModel) => void): () => void },
  life: Lifecycle
): void {
  container.innerHTML = `
      <div class="ks-hud__stack" data-activity="kerja" id="ks-kerja-view">
        <div class="ks-hud__row">
          <h3 id="ks-kerja-hud-title" class="ks-hud__title kp-with-icon">${icon("kerja", { size: "lg" })}${KERJA_TEXT.title}</h3>
          <span id="ks-kerja-badge" class="ks-hud__badge">${EXECUTION_LABEL.ready}</span>
        </div>
        <div id="ks-kerja-unavailable" class="ks-hud__status" role="status" hidden>${escapeHtml(KERJA_TEXT.unavailable)}</div>
        <div id="ks-kerja-body" class="ks-hud__stack">${bodyMarkup(store.get().state.config)}</div>
      </div>`;
  const find = <T extends HTMLElement = HTMLElement>(id: string): T | null => container.querySelector<T>(`#${id}`);
  const controls = bindControls(find, handlers, () => find("ks-kerja-view"), null);
  const notice = find("ks-kerja-unavailable");
  const body = find("ks-kerja-body");
  const render = (m: KerjaViewModel): void => {
    if (notice && notice.hidden !== m.available) notice.hidden = m.available;
    if (body && body.hidden === m.available) body.hidden = !m.available;
    controls.update(m.state);
    controls.renderLogs(m.logs);
  };
  render(store.get());
  life.add(store.subscribe(render));
  life.add(() => { container.innerHTML = ""; });
}
