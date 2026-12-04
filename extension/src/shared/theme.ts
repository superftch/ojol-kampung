// Tema tampilan Kampung Pocket Lite (docs/DESIGN-SYSTEM.md §2.3): preferensi global extension.
// Sumber kanonik = chrome.storage.local[THEME_STORAGE_KEY]. Tema diterapkan sebagai satu atribut
// `data-kp-theme` pada elemen dokumen; semua token di public/hud.css dicakup ke akar UI extension
// (`.ks-hud`, `.kp-popup`), jadi atribut ini tidak mengubah gaya halaman game.
//
// Modul ini murni (tanpa `chrome.*`): penyimpanan disuntikkan, sehingga dipakai popup dan
// content script serta diuji dengan storage tiruan. Sinkronisasi berbasis event
// (`storage.onChanged`), tanpa polling, reload, atau membangun ulang HUD.

export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_STORAGE_KEY = "ks_ui_theme";
export const DEFAULT_THEME: Theme = "light";
/** Atribut tema pada elemen dokumen (popup `<html>`, halaman game `<html>`). */
export const THEME_ATTR = "data-kp-theme";
/**
 * Atribut sementara selama transisi warna antartema (hanya saat pengguna mengganti tema, tidak
 * saat start). CSS memakai ini untuk transisi warna singkat pada permukaan & kontrol.
 */
export const THEME_SWITCHING_ATTR = "data-kp-theme-switching";
export const THEME_TRANSITION_MS = 180;

export const isTheme = (value: unknown): value is Theme =>
  typeof value === "string" && (THEMES as readonly string[]).includes(value);

/** Nilai tersimpan → tema valid; kosong, rusak, atau tidak dikenal = Light. */
export function parseTheme(value: unknown): Theme {
  return isTheme(value) ? value : DEFAULT_THEME;
}

export interface ThemeTarget {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

export interface ThemeTimers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface ApplyThemeOptions {
  /** Transisi warna singkat (perubahan oleh pengguna). Bawaan: tanpa transisi (start). */
  animate?: boolean;
  timers?: ThemeTimers;
}

const switchTimers = new WeakMap<object, unknown>();

/**
 * Terapkan tema ke target. Mengembalikan false bila tema sudah aktif (tanpa tulis DOM, tanpa
 * transisi). Hanya atribut yang berubah: DOM HUD, state otomasi, posisi, tab, log, dan scroll
 * tidak disentuh.
 */
export function applyTheme(target: ThemeTarget, theme: Theme, options: ApplyThemeOptions = {}): boolean {
  if (target.getAttribute(THEME_ATTR) === theme) return false;
  const timers = options.timers;
  if (options.animate && timers) {
    const previous = switchTimers.get(target);
    if (previous !== undefined) timers.clearTimeout(previous);
    target.setAttribute(THEME_SWITCHING_ATTR, "");
    switchTimers.set(target, timers.setTimeout(() => {
      target.removeAttribute(THEME_SWITCHING_ATTR);
      switchTimers.delete(target);
    }, THEME_TRANSITION_MS + 40));
  }
  target.setAttribute(THEME_ATTR, theme);
  return true;
}

/** Bagian chrome.storage yang dipakai (disuntikkan; tiruan di tes). */
export interface ThemeStorageArea {
  get(keys: string[], callback: (items: Record<string, unknown> | undefined) => void): void;
  set(items: Record<string, unknown>, callback?: () => void): void;
}
export interface ThemeStorageChange { newValue?: unknown; oldValue?: unknown }
export interface ThemeChangeEvent {
  addListener(fn: (changes: Record<string, ThemeStorageChange>, area: string) => void): void;
  removeListener(fn: (changes: Record<string, ThemeStorageChange>, area: string) => void): void;
}

/** Baca tema tersimpan. Storage tidak ada atau galat = Light (UI tidak boleh rusak). */
export function readTheme(storage: ThemeStorageArea | null | undefined): Promise<Theme> {
  return new Promise((resolve) => {
    if (!storage) return resolve(DEFAULT_THEME);
    try {
      storage.get([THEME_STORAGE_KEY], (items) => resolve(parseTheme(items?.[THEME_STORAGE_KEY])));
    } catch {
      resolve(DEFAULT_THEME);
    }
  });
}

/**
 * Simpan tema. `lastError` dibaca lewat fungsi (chrome.runtime.lastError hanya valid di dalam
 * callback). Resolve true hanya bila penyimpanan berhasil; UI tidak boleh mengklaim tersimpan
 * bila false.
 */
export function saveTheme(
  storage: ThemeStorageArea | null | undefined,
  theme: Theme,
  lastError: () => unknown = () => undefined
): Promise<boolean> {
  return new Promise((resolve) => {
    if (!storage || !isTheme(theme)) return resolve(false);
    try {
      storage.set({ [THEME_STORAGE_KEY]: theme }, () => resolve(!lastError()));
    } catch {
      resolve(false);
    }
  });
}

export interface ThemeSyncDeps {
  target: ThemeTarget;
  storage: ThemeStorageArea | null | undefined;
  onChanged?: ThemeChangeEvent | null;
  timers?: ThemeTimers;
  /**
   * Halaman terlihat? Tab latar belakang tidak memajukan transisi CSS, jadi di sana tema diganti
   * seketika (tanpa transisi yang tertahan sampai tab dibuka lagi). Bawaan: terlihat.
   */
  isVisible?(): boolean;
  /** Dipanggil setiap tema diterapkan (mis. popup memperbarui pemilih Appearance). */
  onApply?(theme: Theme): void;
}

/**
 * Terapkan tema tersimpan lalu ikuti perubahannya dari konteks lain (popup → semua tab game,
 * termasuk jendela mini Mancing). Tema awal diterapkan tanpa transisi; perubahan berikutnya
 * dengan transisi warna singkat. Mengembalikan fungsi pelepas listener.
 */
export function startThemeSync(deps: ThemeSyncDeps): () => void {
  let disposed = false;
  let changedSinceStart = false;
  const listener = (changes: Record<string, ThemeStorageChange>, area: string): void => {
    if (disposed || area !== "local" || !changes || !(THEME_STORAGE_KEY in changes)) return;
    changedSinceStart = true;
    const theme = parseTheme(changes[THEME_STORAGE_KEY]?.newValue);
    const animate = deps.isVisible ? deps.isVisible() : true;
    if (applyTheme(deps.target, theme, { animate, timers: deps.timers })) deps.onApply?.(theme);
  };
  try { deps.onChanged?.addListener(listener); } catch { /* konteks extension tidak valid */ }
  void readTheme(deps.storage).then((theme) => {
    // Perubahan yang tiba lebih dulu lewat onChanged lebih baru daripada hasil baca awal.
    if (disposed || changedSinceStart) return;
    applyTheme(deps.target, theme);
    deps.onApply?.(theme);
  });
  return () => {
    disposed = true;
    try { deps.onChanged?.removeListener(listener); } catch { /* konteks hilang */ }
  };
}
