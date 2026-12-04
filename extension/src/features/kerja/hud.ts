// KampungSebelah - Auto-Kerja HUD (presentasi & adapter DOM)
import { makeDraggable } from "../../shared/draggable.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import {
  countLampuMati,
  formatKoin,
  isRecord,
  planNextKantorAction,
  type KerjaConfig,
  type KerjaToggleKey
} from "./engine.ts";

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
  readonly badge: string;
  readonly statusText: string;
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
  renderLogs(logs: readonly string[]): void;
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
            <h2 id="ks-kerja-hud-title" class="ks-hud__title">Auto Kerja</h2>
            <span id="ks-kerja-badge" class="ks-hud__badge">Nonaktif</span>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-kerja-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-kerja-body" aria-expanded="true"></button>
            <button id="ks-kerja-close" class="ks-hud__icon" type="button" aria-label="Sembunyikan panel">×</button>
          </div>
        </header>
        <div id="ks-kerja-body" class="ks-hud__body ks-hud__stack">
          <div class="ks-hud__section ks-hud__list">
            <div id="ks-kerja-job">Memuat pekerjaan...</div>
            <div id="ks-kerja-progress" class="ks-hud__meta">-</div>
            <div id="ks-kerja-session" class="ks-hud__meta">Sesi ini: 0 urusan · +0 poin · +0.00 koin</div>
          </div>

          <div id="ks-kerja-status" class="ks-hud__status" role="status">Siap — klik Refresh atau Mulai</div>

          <div class="ks-hud__actions ks-hud__actions--tools">
            <button type="button" id="ks-kerja-btn-start" class="ks-hud__primary">▶ Mulai Kerja</button>
            <button type="button" id="ks-kerja-btn-refresh" class="ks-hud__icon-btn" title="Perbarui status kantor" aria-label="Perbarui status kerja">🔄</button>
            <button type="button" id="ks-kerja-btn-open" class="ks-hud__icon-btn" title="Buka ruang Kantor di game" aria-label="Buka ruang kantor">🏢</button>
          </div>

          <details class="ks-hud__section">
            <summary>Opsi</summary>
            <div class="ks-hud__options">
              <label class="ks-hud__wide" title="Jalankan tombol UI kantor asli agar karakter 3D berjalan ke tiap meja/pos."><input type="checkbox" id="ks-kerja-opt-walk" ${checked(config.walkInUi)}><span>🚶 Jalan 3D di kantor</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-urusan" ${checked(config.autoUrusan)}><span>Urusan</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-kejadian" ${checked(config.autoKejadian)}><span>Kejadian</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-bersama" ${checked(config.autoBersama)}><span>Kerja bersama</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-absen" ${checked(config.autoSesiAbsen)}><span>Absen sesi</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-stop" ${checked(config.stopWhenDone)}><span>Stop saat selesai</span></label>
              <label><input type="checkbox" id="ks-kerja-opt-wait" ${checked(config.autoWaitSchedule)}><span>Tunggu jam buka</span></label>
            </div>
            <label class="ks-hud__field" for="ks-kerja-target-poin">Target poin
              <input type="number" id="ks-kerja-target-poin" min="1" max="999" placeholder="Bawaan kantor" value="${escapeHtml(config.customTargetPoin)}">
            </label>
          </details>

          <div id="ks-kerja-logs" class="ks-hud__log" aria-label="Log aktivitas" aria-live="polite"></div>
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

/** Ringkasan pekerjaan untuk HUD; semua teks dari server di-escape sebelum jadi HTML. */
export function describeJob(state: Pick<KerjaHudState, "activeJobMode" | "lastKantor" | "lastMalam" | "config" | "stats">): JobView {
  const { stats } = state;
  const koinStr = formatKoin(stats.koinMilli);
  const sessionText =
    state.activeJobMode === "malam"
      ? `Sesi ini: ${stats.lampu} lampu · +${koinStr} koin`
      : `Sesi ini: ${stats.urusan} urusan · +${stats.poin} poin · +${koinStr} koin`;

  const kantor = state.lastKantor;
  if (state.activeJobMode === "kantor" && isRecord(kantor)) {
    const plan = planNextKantorAction(kantor, state.config);
    const fac = typeof kantor.nama === "string" && kantor.nama ? kantor.nama : "Kantor";
    const saya = isRecord(kantor.saya) ? kantor.saya : {};
    const prof = typeof saya.profesi === "string" ? saya.profesi : "";
    const jam = isRecord(kantor.jam) ? kantor.jam : {};
    const jamTxt = jam.from && jam.to ? `${String(jam.from)}–${String(jam.to)} WIB` : "";
    const jobHtml =
      `<b>${escapeHtml(fac)}</b>` +
      (prof ? ` · <span class="ks-hud__meta">${escapeHtml(prof)}</span>` : "") +
      (jamTxt ? ` <span class="ks-hud__meta">${escapeHtml(jamTxt)}</span>` : "");
    if ("summary" in plan) {
      const s = plan.summary;
      const sesiTxt = s.sesi.enabled
        ? ` · Sesi <b>${s.sesi.beresCount}/${s.sesi.jumlah}</b>${s.sesi.absenEnabled ? ` (Absen ${s.sesi.absenDone}/${s.sesi.jumlah})` : ""}`
        : "";
      return {
        jobHtml,
        jobText: null,
        progressHtml: `📦 Paket: <b>${s.lunas}/${s.perHari}</b> (${s.menuju}/${s.perPaket}) · ⭐ Poin: <b>${s.poin}/${s.targetPoin}</b>${sesiTxt}`,
        progressText: null,
        sessionText
      };
    }
    const alasan = typeof kantor.alasan === "string" && kantor.alasan ? kantor.alasan : null;
    return { jobHtml, jobText: null, progressHtml: null, progressText: alasan ?? (kantor.libur ? "Hari libur" : "Kantor tutup"), sessionText };
  }
  if (state.activeJobMode === "malam" && isRecord(state.lastMalam)) {
    return {
      jobHtml: "<b>Kerja Malam</b>",
      jobText: null,
      progressHtml: `💡 Lampu mati: <b>${countLampuMati(state.lastMalam)}</b> · Status: <b>${state.lastMalam.buka ? "Buka" : "Tutup"}</b>`,
      progressText: null,
      sessionText
    };
  }
  return {
    jobHtml: null,
    jobText: "Belum terdeteksi pekerjaan aktif",
    progressHtml: null,
    progressText: "Klik Refresh untuk memeriksa /api/kantor",
    sessionText
  };
}

export function createKerjaHud(config: KerjaConfig, handlers: KerjaHudHandlers, life: Lifecycle): KerjaHudController | null {
  if (document.getElementById(KERJA_HUD_ID)) return null;

  const hud = document.createElement("div");
  hud.id = KERJA_HUD_ID;
  hud.className = "ks-hud";
  hud.setAttribute("aria-labelledby", "ks-kerja-hud-title");
  hud.setAttribute("role", "region");
  hud.style.cssText =
    "position:fixed;top:var(--hud-top, 76px);right:var(--hud-gutter, 16px);width:336px;display:none;";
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
  const renderLogs = createLogRenderer(q("ks-kerja-logs"));

  return {
    element: hud,
    update(state) {
      if (badge) {
        badge.textContent = state.badge;
        badge.dataset.live = String(state.badge === "RUNNING");
        badge.dataset.state = state.badge === "VERIFIKASI" || state.badge === "TUNGGU SESI" ? "waiting" : "";
      }
      if (btnStart) {
        btnStart.textContent = state.isRunning ? "⏹ Berhenti" : state.pausedForVerify ? "▶ Lanjut Kerja" : "▶ Mulai Kerja";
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
      if (statusEl) {
        statusEl.textContent = state.statusText;
        statusEl.style.color = state.pausedForVerify ? "var(--hud-warning)" : "";
      }
      hud.dataset.run = state.isRunning ? "on" : "off";
    },
    renderLogs
  };
}
