// KampungSebelah - TPU Radar: HUD (presentasi & adapter DOM). Struktur dibuat sekali; pembaruan
// memakai textContent/dataset. Log memuat teks dari halaman: di-escape sebelum masuk innerHTML.
import { makeDraggable } from "../../shared/draggable.ts";
import { refreshDock } from "../../shared/hud-dock.ts";
import { bindMinimize, createLogRenderer, minimizeStorageKey, setToneText, toneHtml, type LogItem, type Tone } from "../../shared/hud-shell.ts";
import { escapeHtml } from "../../shared/html.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { formatRatio, UNKNOWN } from "../../shared/format.ts";
import { ACTION, MESSAGE, UI_TEXT, configLabel } from "../../shared/ui-text.ts";
import { BENDA_TPU, type BendaTpu, type JamAngker, type TpuStatus, type TpuStatusKode } from "./engine.ts";

const TOTAL_BENDA = BENDA_TPU.length;

/** Teks HUD & log TPU (English, docs/CONTENT-GUIDELINES.md). Nama benda = data game (BENDA_TPU). */
export const TPU_TEXT = {
  title: "TPU",
  jamAngker: "Jam Angker",
  outsideJamAngker: "Outside Jam Angker",
  waitingServerClock: "Waiting for server clock",
  serverTime: "Server time",
  itemsLeft: "Items left",
  itemsLeftValue: (left: number | null): string => (left === null ? `${UNKNOWN}/${TOTAL_BENDA}` : formatRatio(left, TOTAL_BENDA)),
  readingState: "Reading game state…",
  stateUnreadable: (alasan: string | null): string => `Couldn't read the game state${alasan ? `: ${alasan}` : ""}`,
  inRange: (name: string | null): string => `In range: ${name ?? UNKNOWN}`,
  readyToSearch: "· ready to search",
  searched: "Searched",
  notSearched: "Not searched",
  start: ACTION.start,
  stop: ACTION.stop,
  startHint: `Search all ${TOTAL_BENDA} items automatically`,
  modeKilat: "Mode: Instant",
  modeJalan: "Mode: Walk",
  modeHint: "Instant: teleport to each item. Walk: walk there naturally.",
  refresh: ACTION.refresh,
  refreshHint: "Re-sync the checklist from the game. It's saved per session and can't be cleared.",
  lines: (on: boolean): string => `Lines · ${configLabel(on)}`,
  linesHint: "Draw lines from you to every item you can still search",
  checklistLabel: "Item checklist",
  logLabel: "Activity log",
  emptyLog: MESSAGE.noActivityYet,
  // Log (tanpa stempel waktu; content menambah [HH:MM:SS]).
  autoStopped: (reason: string): string => `Auto-search stopped: ${reason}`,
  reasonManual: "stopped by you",
  reasonLeftTpu: "you left TPU",
  reasonUnreadable: (alasan: string | null): string => `couldn't read the game state${alasan ? ` (${alasan})` : ""}`,
  cantStart: (reason: string): string => `Can't start: ${reason}`,
  autoStarted: (mode: TpuMode): string => `Auto-search started (${mode === "kilat" ? "Instant" : "Walk"} mode)`,
  modeSwitched: (mode: TpuMode): string => `Mode: ${mode === "kilat" ? "Instant (teleport)" : "Walk (natural pathing)"}`,
  refreshing: "Refreshing from game state…",
  linesOn: "Marker lines enabled",
  linesOff: "Marker lines disabled",
  linesDrawn: (count: number, material: string): string =>
    `${count} ${count === 1 ? "line" : "lines"} drawn to unsearched items${material ? ` (${material})` : ""}`,
  linesFailed: (alasan: string): string => `Couldn't draw lines: ${alasan || "unknown reason"}`,
  stateUnreadableLog: (alasan: string): string => `Couldn't read the game state: ${alasan}`,
  recorded: (names: string, done: number): string => `Recorded by the game: ${names} (${done}/${TOTAL_BENDA})`,
  sessionFound: (done: number): string => `Game session found: ${done}/${TOTAL_BENDA} searched`,
  refreshed: (done: number): string => `Refreshed: ${done}/${TOTAL_BENDA} searched (game state)`,
  itemFallback: "Item",
  found: (item: string, pusaka: string): string => `${item}: found ${pusaka}!`,
  empty: (item: string): string => `${item}: empty`,
  allDone: `All ${TOTAL_BENDA} items searched!`,
  buttonMissing: "Search button hasn't appeared yet. Moving closer…",
  nextTarget: (name: string): string => `Next target: ${name}`,
  arrived: (name: string): string => `Arrived at ${name}`,
  searching: (name: string): string => `Searching ${name}…`,
  stuck: (name: string): string => `Stuck on the way to ${name}. Backing up to find another route…`
} as const;

export const TPU_HUD_ID = "ks-tpu-hud-panel";
export const HUD_POS_STORAGE_KEY = "ks_tpu_hud_pos";

export type TpuMode = "kilat" | "jalan";

/**
 * Tone baris status cari dari kode state game (bukan dari teks): siap/semua = ok, jeda = menunggu,
 * di luar jam angker = info, kunjungan habis/nonaktif = peringatan, tidak terbaca = gagal.
 */
export function tpuStatusTone(kode: TpuStatusKode | "tak-terbaca"): Tone {
  switch (kode) {
    case "siap":
    case "semua":
      return "ok";
    case "jeda":
      return "wait";
    case "bukan-jam":
      return "info";
    case "tak-terbaca":
      return "fail";
    default:
      return "warn";
  }
}

export interface TpuHudHandlers {
  onToggleAuto(): void;
  onToggleMode(): void;
  /** Sinkron ulang checklist dari game (tidak pernah mengosongkan checklist sesi). */
  onRefresh(): void;
  onToggleGaris(): void;
}

/** Benda yang dipilih game untuk tombol Geledah (state `N`), dengan jarak ke kotaknya. */
export interface TpuTerdekat { benda: BendaTpu; dist: number; sudah: boolean }

export interface TpuHudView {
  /** null = state game tidak terbaca (HUD tidak menebak). */
  jam: JamAngker | null;
  /** Status cari dari state game (jeda, jam angker, dst.), atau null bila tidak terbaca. */
  status: TpuStatus | null;
  /** Alasan state game tidak terbaca, ditampilkan di baris status. */
  alasan: string | null;
  sisaCount: number | null;
  autoGeledah: boolean;
  mode: TpuMode;
  terdekat: TpuTerdekat | null;
  sudah: ReadonlySet<string>;
  currentTargetId: string | null;
  garis: boolean;
}

export interface TpuHud {
  readonly root: HTMLElement;
  setVisible(visible: boolean): void;
  render(view: TpuHudView): void;
  renderLogs(logs: readonly LogItem[]): void;
}

function hudMarkup(): string {
  return `
      <header id="ks-tpu-drag-handle" class="ks-hud__header">
        <div class="ks-hud__heading">
          <h2 id="ks-tpu-title" class="ks-hud__title kp-with-icon">${icon("tpu", { size: "lg" })}${TPU_TEXT.title}</h2>
          <span id="ks-tpu-jam-badge" class="ks-hud__badge">${TPU_TEXT.waitingServerClock}</span>
        </div>
        <button id="ks-tpu-min" class="ks-hud__icon" type="button" aria-label="${UI_TEXT.collapsePanel}" aria-controls="ks-tpu-body" aria-expanded="true"></button>
      </header>
      <div id="ks-tpu-body" class="ks-hud__body ks-hud__stack">
        <div class="ks-hud__stats">
          <div class="ks-hud__stat">
            <span class="ks-hud__stat-label">${TPU_TEXT.serverTime}</span>
            <span id="ks-tpu-waktu-server" class="ks-hud__stat-value">--:-- WIB</span>
          </div>
          <div class="ks-hud__stat">
            <span class="ks-hud__stat-label">${TPU_TEXT.itemsLeft}</span>
            <span id="ks-tpu-sisa-benda" class="ks-hud__stat-value">${TPU_TEXT.itemsLeftValue(null)}</span>
          </div>
        </div>

        <div id="ks-tpu-status-cari" class="ks-hud__status" role="status" data-kode="">${toneHtml(TPU_TEXT.readingState, "wait")}</div>

        <div class="ks-hud__status">
          <div id="ks-tpu-terdekat-nama">${escapeHtml(TPU_TEXT.inRange(null))}</div>
          <div class="ks-hud__row ks-hud__meta">
            <span><b id="ks-tpu-terdekat-jarak">${UNKNOWN}</b> <span id="ks-tpu-siap-geledah" class="ks-hud__tone-ok" hidden>${TPU_TEXT.readyToSearch}</span></span>
            <span id="ks-tpu-terdekat-status"></span>
          </div>
        </div>

        <div class="ks-hud__actions">
          <button type="button" id="ks-btn-auto-geledah" class="ks-hud__primary" title="${TPU_TEXT.startHint}">${TPU_TEXT.start}</button>
          <button type="button" id="ks-btn-mode-tpu" title="${TPU_TEXT.modeHint}">${TPU_TEXT.modeKilat}</button>
          <button type="button" id="ks-btn-refresh-tpu" title="${escapeHtml(TPU_TEXT.refreshHint)}">${TPU_TEXT.refresh}</button>
          <button type="button" id="ks-btn-garis-tpu" aria-pressed="false" title="${TPU_TEXT.linesHint}">${TPU_TEXT.lines(false)}</button>
        </div>

        <div id="ks-tpu-grid-benda" class="ks-tpu-grid" aria-label="${TPU_TEXT.checklistLabel}">
          ${BENDA_TPU.map((b) => `
            <div id="ks-item-${escapeHtml(b.id)}" class="ks-tpu-item">
              <span>${escapeHtml(b.nama)}</span>
              <span id="ks-check-${escapeHtml(b.id)}" class="ks-tpu-check" aria-hidden="true"></span>
            </div>
          `).join("")}
        </div>

        <div id="ks-tpu-log-list" class="ks-hud__log" aria-label="${TPU_TEXT.logLabel}" aria-live="polite">
          <span>${TPU_TEXT.emptyLog}</span>
        </div>
      </div>
    `;
}

/** Bangun HUD (tersembunyi) dan pasang ke body. Dibongkar oleh lifecycle. */
export function createTpuHud(handlers: TpuHudHandlers, life: Lifecycle): TpuHud {
  const root = document.createElement("div");
  root.id = TPU_HUD_ID;
  root.className = "ks-hud";
  root.dataset.activity = "tpu";
  root.setAttribute("role", "region");
  root.setAttribute("aria-labelledby", "ks-tpu-title");
  Object.assign(root.style, { position: "fixed", top: "var(--hud-top,76px)", left: "var(--hud-gutter,16px)", width: "350px", display: "none" });
  root.innerHTML = hudMarkup();

  const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null => root.querySelector<T>(sel);
  const onClick = (sel: string, fn: () => void): void => {
    const btn = q(sel);
    if (!btn) return;
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
    };
  };
  onClick("#ks-btn-auto-geledah", handlers.onToggleAuto);
  onClick("#ks-btn-mode-tpu", handlers.onToggleMode);
  onClick("#ks-btn-refresh-tpu", handlers.onRefresh);
  onClick("#ks-btn-garis-tpu", handlers.onToggleGaris);

  bindMinimize({ button: q("#ks-tpu-min"), body: q("#ks-tpu-body"), storageKey: minimizeStorageKey(HUD_POS_STORAGE_KEY), mode: "hidden" });
  // Log memuat teks dari halaman: renderer selalu meng-escape.
  const renderLogs = createLogRenderer(q("#ks-tpu-log-list"), { emptyText: TPU_TEXT.emptyLog });

  document.body.appendChild(root);
  life.add(() => root.remove());
  // Geser & simpan posisi (kunci & format {left, top} sama), jarak 10 px dari tepi seperti versi lama.
  life.add(makeDraggable(root, { handle: q("#ks-tpu-drag-handle") ?? root, storageKey: HUD_POS_STORAGE_KEY, margin: 10, dock: { side: "left", order: 10 } }));

  const setText = (sel: string, text: string): void => {
    const el = q(sel);
    if (el) el.textContent = text;
  };

  return {
    root,
    setVisible(visible) {
      const display = visible ? "block" : "none";
      if (root.style.display !== display) {
        root.style.display = display;
        refreshDock();
      }
    },
    render(view) {
      const jamBadge = q("#ks-tpu-jam-badge");
      if (jamBadge) {
        jamBadge.dataset.live = String(view.jam?.isAngker ?? false);
        jamBadge.textContent = view.jam ? (view.jam.isAngker ? TPU_TEXT.jamAngker : TPU_TEXT.outsideJamAngker) : TPU_TEXT.waitingServerClock;
      }
      setText("#ks-tpu-waktu-server", view.jam?.timeStr ?? "--:-- WIB");
      setText("#ks-tpu-sisa-benda", TPU_TEXT.itemsLeftValue(view.sisaCount));
      const statusCari = q("#ks-tpu-status-cari");
      if (statusCari) {
        const kode = view.status?.kode ?? "tak-terbaca";
        statusCari.dataset.kode = kode;
        setToneText(statusCari, view.status?.teks ?? TPU_TEXT.stateUnreadable(view.alasan), tpuStatusTone(kode));
      }

      const btnAuto = q("#ks-btn-auto-geledah");
      if (btnAuto) {
        btnAuto.dataset.action = view.autoGeledah ? "stop" : "";
        btnAuto.textContent = view.autoGeledah ? TPU_TEXT.stop : TPU_TEXT.start;
      }
      setText("#ks-btn-mode-tpu", view.mode === "kilat" ? TPU_TEXT.modeKilat : TPU_TEXT.modeJalan);
      const garis = q("#ks-btn-garis-tpu");
      if (garis) {
        garis.setAttribute("aria-pressed", String(view.garis));
        garis.textContent = TPU_TEXT.lines(view.garis);
      }

      const t = view.terdekat;
      setText("#ks-tpu-terdekat-nama", TPU_TEXT.inRange(t ? t.benda.nama : null));
      setText("#ks-tpu-terdekat-jarak", t ? `${t.dist.toFixed(1)}m` : UNKNOWN);
      const siap = q("#ks-tpu-siap-geledah");
      if (siap) siap.hidden = !(t && !t.sudah && view.status?.bisaCari);
      const status = q("#ks-tpu-terdekat-status");
      if (status) {
        if (t) setToneText(status, t.sudah ? TPU_TEXT.searched : TPU_TEXT.notSearched, t.sudah ? "ok" : "warn");
        else setToneText(status, "");
      }

      for (const b of BENDA_TPU) {
        const itemEl = q(`#ks-item-${b.id}`);
        const checkEl = q(`#ks-check-${b.id}`);
        if (!itemEl || !checkEl) continue;
        const sudah = view.sudah.has(b.id);
        itemEl.dataset.state = view.currentTargetId === b.id ? "target" : sudah ? "done" : "";
        // Tanda non-warna untuk benda yang sudah digeledah; ditulis hanya saat berubah.
        const mark = sudah ? "done" : "";
        if (checkEl.dataset.mark !== mark) {
          checkEl.dataset.mark = mark;
          checkEl.innerHTML = sudah ? icon("success", { size: "xs" }) : "";
        }
      }
    },
    renderLogs
  };
}
