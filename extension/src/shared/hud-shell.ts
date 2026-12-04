// Bagian HUD yang sebelumnya disalin di tiap fitur: tombol lipat (statusnya kini disimpan) dan
// daftar log yang diperbarui bertahap (scroll & seleksi teks tidak meloncat tiap update).
//
// planLogUpdate murni agar bisa diuji langsung.
import { refreshDock } from "./hud-dock.ts";
import { escapeHtml } from "./html.ts";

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
      button.setAttribute?.("aria-label", minimized ? "Buka panel" : "Lipat panel");
      button.title = minimized ? "Buka panel" : "Lipat panel";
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

// --- Log ----------------------------------------------------------------------------------------

export type LogPlan =
  | { kind: "same" }
  | { kind: "prepend"; added: number; removeTail: number }
  | { kind: "full" };

/**
 * Cara termurah mengubah daftar log `prev` menjadi `next` (log terbaru di depan, dipangkas di
 * belakang): sama persis, tambah `added` baris di depan lalu buang `removeTail` di belakang,
 * atau render ulang penuh.
 */
export function planLogUpdate(prev: readonly string[], next: readonly string[]): LogPlan {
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

/** HTML penuh daftar log (setiap baris di-escape); `emptyText` ditampilkan bila log kosong. */
export function logsHtml(logs: readonly string[], emptyText?: string): string {
  if (logs.length === 0 && emptyText) return `<span>${escapeHtml(emptyText)}</span>`;
  return logs.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
}

export interface LogRendererOptions {
  /** Teks saat log kosong; bawaan: kosong. */
  emptyText?: string;
}

/**
 * Renderer log untuk satu elemen daftar. Isi log selalu dipasang lewat textContent / escapeHtml
 * (teks dari server & halaman tidak tepercaya).
 */
export function createLogRenderer(list: HTMLElement | null, options: LogRendererOptions = {}): (logs: readonly string[]) => void {
  let rendered: string[] | null = null;
  const fullHtml = (logs: readonly string[]): string => logsHtml(logs, options.emptyText);

  return (logs) => {
    if (!list) return;
    const plan = rendered ? planLogUpdate(rendered, logs) : ({ kind: "full" } as const);
    if (plan.kind === "same") return;
    const canPatch = typeof list.prepend === "function" && typeof document.createElement === "function";
    if (plan.kind === "prepend" && canPatch && list.childElementCount === rendered?.length) {
      const nodes = logs.slice(0, plan.added).map((line) => {
        const row = document.createElement("div");
        row.textContent = line;
        return row;
      });
      list.prepend(...nodes);
      for (let i = 0; i < plan.removeTail; i++) list.lastElementChild?.remove();
    } else {
      list.innerHTML = fullHtml(logs);
    }
    rendered = [...logs];
  };
}
