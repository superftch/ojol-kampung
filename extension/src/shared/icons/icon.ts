// Sistem ikon fungsional bersama (docs/DESIGN-SYSTEM.md §4). SVG statis lokal dari Lucide
// (icon-paths.generated.ts), stroke `currentColor`, tanpa font ikon, CDN, atau runtime pustaka.
// Teks tetap utama: ikon dipasang di batas presentasi lewat ID semantik, tidak pernah disimpan di
// konstanta teks, log tersimpan, atau storage.
import { ICON_MAP, type IconName } from "./icon-map.ts";
import { ICON_PATHS } from "./icon-paths.generated.ts";

export { ICON_MAP, type IconName } from "./icon-map.ts";

/** Ukuran token (--kp-icon-*): status inline 12/14, utilitas 16, navigasi 20, header 24, peluncur 32. */
export type IconSize = "xs" | "sm" | "md" | "lg" | "xl" | "launcher";

export const isIconName = (value: unknown): value is IconName =>
  typeof value === "string" && Object.hasOwn(ICON_MAP, value);

export interface IconOptions {
  size?: IconSize;
  /** Hanya untuk ikon bermakna tanpa teks pendamping; bawaan dekoratif (aria-hidden). */
  label?: string;
  className?: string;
}

const escapeAttr = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Markup `<svg>` statis. Nama tak dikenal → string kosong (tidak pernah melempar di jalur render).
 * Ikon dekoratif memakai aria-hidden; pointer-events dimatikan lewat CSS `.kp-icon` agar target
 * klik/seret tetap elemen induknya.
 */
export function icon(name: IconName, options: IconOptions = {}): string {
  if (!isIconName(name)) return "";
  const size = options.size ?? "md";
  const cls = `kp-icon kp-icon--${size}${options.className ? ` ${escapeAttr(options.className)}` : ""}`;
  const a11y = options.label
    ? `role="img" aria-label="${escapeAttr(options.label)}"`
    : `aria-hidden="true"`;
  return `<svg class="${cls}" data-icon="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${a11y} focusable="false">${ICON_PATHS[ICON_MAP[name]]}</svg>`;
}

/**
 * Mengisi setiap `[data-icon]` (bukan <svg>) di `root` dengan ikonnya. Dipakai markup statis
 * (popup) agar HTML tetap teks. Mengembalikan ID tak dikenal (untuk tes/diagnostik).
 */
export function hydrateIcons(root: ParentNode): string[] {
  const unknown: string[] = [];
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-icon]:not(svg)"))) {
    const name = el.dataset.icon;
    if (!isIconName(name)) {
      unknown.push(String(name));
      continue;
    }
    const size = el.dataset.iconSize;
    el.innerHTML = icon(name, { size: isIconSize(size) ? size : "md" });
    el.setAttribute("aria-hidden", "true");
  }
  return unknown;
}

const SIZES: readonly IconSize[] = ["xs", "sm", "md", "lg", "xl", "launcher"];
const isIconSize = (v: unknown): v is IconSize => typeof v === "string" && (SIZES as readonly string[]).includes(v);
