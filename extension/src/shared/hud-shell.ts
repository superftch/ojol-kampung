// Bagian HUD yang sebelumnya disalin di tiap fitur: tombol lipat (statusnya kini disimpan) dan
// daftar log yang diperbarui bertahap (scroll & seleksi teks tidak meloncat tiap update).
//
// planLogUpdate murni agar bisa diuji langsung.
import { refreshDock } from "./hud-dock.ts";
import { formatLogTime } from "./format.ts";
import { escapeHtml } from "./html.ts";
import { icon, type IconName } from "./icons/icon.ts";
import { UI_TEXT } from "./ui-text.ts";

// --- Lipat / buka -------------------------------------------------------------------------------

export const minimizeStorageKey = (posStorageKey: string): string => `${posStorageKey}__min`;

/** Nilai tersimpan "1" = terlipat; selain itu (termasuk rusak/kosong) = terbuka. */
export const parseMinimized = (raw: string | null): boolean => raw === "1";

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function writeStorage(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage penuh/diblokir */ }
}

export interface MinimizeOptions {
  button: HTMLElement | null;
  body: HTMLElement | null;
  /** Kunci localStorage; null = tidak disimpan. */
  storageKey: string | null;
  /** "hidden" memakai atribut hidden; "display" memakai style.display (bawaan). */
  mode?: "hidden" | "display";
  /** Nilai display saat terbuka (mode "display"); bawaan "" (ikut CSS). */
  shownDisplay?: string;
  onChange?(minimized: boolean): void;
}

export interface MinimizeControl {
  isMinimized(): boolean;
  set(minimized: boolean): void;
}

/** Pasang tombol lipat: pulihkan status tersimpan, sinkronkan aria, simpan tiap perubahan. */
export function bindMinimize(options: MinimizeOptions): MinimizeControl {
  const { button, body, storageKey, mode = "display", shownDisplay = "" } = options;
  let minimized = storageKey ? parseMinimized(readStorage(storageKey)) : false;

  const apply = (): void => {
    if (body) {
      if (mode === "hidden") body.hidden = minimized;
      else body.style.display = minimized ? "none" : shownDisplay;
    }
    if (button) {
      button.setAttribute?.("aria-expanded", String(!minimized));
      const label = minimized ? UI_TEXT.expandPanel : UI_TEXT.collapsePanel;
      button.setAttribute?.("aria-label", label);
      button.title = label;
      // Ikon chevron (bukan glyph CSS); hanya ditulis bila berubah agar tidak membangun ulang DOM.
      const glyph = minimized ? "expand" : "collapse";
      if (button.dataset && button.dataset.glyph !== glyph) {
        button.dataset.glyph = glyph;
        button.innerHTML = icon(glyph);
      }
    }
    refreshDock();
  };

  const control: MinimizeControl = {
    isMinimized: () => minimized,
    set(next) {
      minimized = next;
      if (storageKey) writeStorage(storageKey, minimized ? "1" : "0");
      apply();
      options.onChange?.(minimized);
    }
  };
  if (button) button.onclick = () => control.set(!minimized);
  apply();
  return control;
}

// --- Sembunyikan ------------------------------------------------------------------------------

/** Label tombol × : beri tahu bahwa menyembunyikan panel tidak menghentikan otomasi yang berjalan. */
export const hidePanelLabel = (running: boolean): string => (running ? UI_TEXT.hidePanelWhileRunning : UI_TEXT.hidePanel);

/** Sinkronkan aria-label & title tombol × dengan status eksekusi. */
export function syncHideButton(button: Pick<HTMLElement, "title" | "setAttribute"> | null, running: boolean): void {
  if (!button) return;
  const label = hidePanelLabel(running);
  button.setAttribute("aria-label", label);
  button.title = label;
}

// --- Log ----------------------------------------------------------------------------------------

/** Tone baris log/status. Ikon dipilih di presentasi dari tone, tidak pernah dari isi teks. */
export type Tone = "info" | "ok" | "warn" | "fail" | "wait";

export const TONE_ICON: Readonly<Record<Tone, IconName>> = {
  info: "info",
  ok: "success",
  warn: "warning",
  fail: "failure",
  wait: "waiting"
};

/** Entri log bertipe. Objek dibuat sekali lalu dibandingkan per identitas (render bertahap). */
export interface LogEntry {
  readonly time: string;
  readonly text: string;
  readonly tone?: Tone;
}

/** String polos (format lama "[HH:MM:SS] pesan") tetap diterima. */
export type LogItem = string | LogEntry;

export const logEntry = (text: string, tone?: Tone, time: string = formatLogTime()): LogEntry =>
  tone ? { time, text, tone } : { time, text };

/** Teks polos satu baris (salin/ekspor/tes): "[HH:MM:SS] pesan". */
export const logText = (item: LogItem): string => (typeof item === "string" ? item : `[${item.time}] ${item.text}`);

/**
 * HTML status bertone: ikon tone (dekoratif) + teks ter-escape. Tanpa tone = teks saja. Teks
 * kosong = kosong (ikon tanpa teks hanyalah tanda yatim tanpa makna).
 */
export const toneHtml = (text: string, tone?: Tone): string =>
  text ? `${tone ? icon(TONE_ICON[tone], { size: "sm" }) : ""}<span>${escapeHtml(text)}</span>` : "";

/**
 * Tulis baris status bertone ke elemen: `data-tone` untuk warna, ikon untuk makna non-warna.
 * Tidak menyentuh DOM bila teks & tone sama (dipanggil dari loop update).
 */
export function setToneText(el: HTMLElement | null, text: string, tone?: Tone): void {
  if (!el) return;
  const key = `${tone ?? ""}|${text}`;
  if (el.dataset.toneText === key) return;
  el.dataset.toneText = key;
  if (tone && text) el.dataset.tone = tone;
  else delete el.dataset.tone;
  el.innerHTML = toneHtml(text, tone);
}

export type LogPlan =
  | { kind: "same" }
  | { kind: "prepend"; added: number; removeTail: number }
  | { kind: "full" };

/**
 * Cara termurah mengubah daftar log `prev` menjadi `next` (log terbaru di depan, dipangkas di
 * belakang): sama persis, tambah `added` baris di depan lalu buang `removeTail` di belakang,
 * atau render ulang penuh.
 */
export function planLogUpdate(prev: readonly LogItem[], next: readonly LogItem[]): LogPlan {
  if (prev.length === next.length && prev.every((v, i) => v === next[i])) return { kind: "same" };
  if (prev.length === 0) return { kind: "full" };
  for (let added = 1; added <= next.length; added++) {
    const kept = next.length - added;
    if (kept > prev.length) continue;
    if (kept === 0) break;
    let match = true;
    for (let i = 0; i < kept; i++) {
      if (next[added + i] !== prev[i]) { match = false; break; }
    }
    if (match) return { kind: "prepend", added, removeTail: prev.length - kept };
  }
  return { kind: "full" };
}

/** HTML satu baris log; semua teks di-escape, ikon statis dari tone. */
export function logRowHtml(item: LogItem): string {
  if (typeof item === "string") return `<div class="kp-log-row"><span>${escapeHtml(item)}</span></div>`;
  const tone = item.tone ? ` data-tone="${item.tone}"` : "";
  const mark = item.tone ? icon(TONE_ICON[item.tone], { size: "xs" }) : "";
  return `<div class="kp-log-row"${tone}><time>${escapeHtml(item.time)}</time>${mark}<span>${escapeHtml(item.text)}</span></div>`;
}

/** HTML penuh daftar log (setiap baris di-escape); `emptyText` ditampilkan bila log kosong. */
export function logsHtml(logs: readonly LogItem[], emptyText?: string): string {
  if (logs.length === 0 && emptyText) return `<span>${escapeHtml(emptyText)}</span>`;
  return logs.map(logRowHtml).join("");
}

export interface LogRendererOptions {
  /** Teks saat log kosong; bawaan: kosong. */
  emptyText?: string;
}

/**
 * Renderer log untuk satu elemen daftar. Isi log selalu di-escape (teks dari server & halaman
 * tidak tepercaya). Baris baru disisipkan di depan tanpa membangun ulang daftar, sehingga scroll
 * dan seleksi teks tidak meloncat.
 */
export function createLogRenderer(list: HTMLElement | null, options: LogRendererOptions = {}): (logs: readonly LogItem[]) => void {
  let rendered: LogItem[] | null = null;
  const fullHtml = (logs: readonly LogItem[]): string => logsHtml(logs, options.emptyText);

  return (logs) => {
    if (!list) return;
    const plan = rendered ? planLogUpdate(rendered, logs) : ({ kind: "full" } as const);
    if (plan.kind === "same") return;
    const canPatch = typeof list.prepend === "function" && typeof document.createElement === "function";
    if (plan.kind === "prepend" && canPatch && list.childElementCount === rendered?.length) {
      const tpl = document.createElement("template");
      tpl.innerHTML = logs.slice(0, plan.added).map(logRowHtml).join("");
      list.prepend(tpl.content);
      for (let i = 0; i < plan.removeTail; i++) list.lastElementChild?.remove();
    } else {
      list.innerHTML = fullHtml(logs);
    }
    rendered = [...logs];
  };
}
