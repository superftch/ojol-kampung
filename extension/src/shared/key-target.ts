// Apakah sebuah event keyboard ditujukan ke UI extension (panel HUD) atau kolom ketik, bukan ke
// game. Pendengar kendali manual (WASD/panah/Space) memakai ini agar navigasi tab HUD dengan panah
// atau menekan tombol HUD dengan Space tidak dianggap kemudi manual. Pendengar capture di window
// berjalan sebelum handler tab bisa menghentikan event, jadi pemfilteran harus di sisi pendengar.
//
// Tanpa import: dipakai juga di dunia halaman (game-bridge).

/** Selektor akar UI extension; semua HUD memakai `.ks-hud` (Mancing juga `#ks-mancing-hud`). */
export const EXTENSION_UI_SELECTOR = ".ks-hud, #ks-mancing-hud";
const TYPING_SELECTOR = "input, textarea, select, [contenteditable]";

interface ClosestTarget { closest(selector: string): unknown }

const hasClosest = (target: unknown): target is ClosestTarget =>
  typeof target === "object" && target !== null && typeof (target as { closest?: unknown }).closest === "function";

/** True bila target event ada di dalam panel extension atau berupa kolom ketik. */
export function isExtensionUiKeyTarget(target: unknown): boolean {
  if (!hasClosest(target)) return false;
  return Boolean(target.closest(EXTENSION_UI_SELECTOR) || target.closest(TYPING_SELECTOR));
}
