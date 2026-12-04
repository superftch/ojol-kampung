// Tab bersama (pola WAI-ARIA "tabs" dengan aktivasi otomatis): roving tabindex, aria-selected,
// aria-controls, dan navigasi ←/→/Home/End. Dipakai popup dan HUD; Mancing masih memakai
// implementasinya sendiri (dimigrasi di R3).
//
// Elemen disuntikkan lewat `tab(id)` agar modul ini bisa diuji tanpa DOM asli. Metode DOM dipanggil
// opsional (`?.`) seperti modul HUD lain, karena beberapa tes HUD memakai DOM tiruan minimal.

export interface TabElement {
  tabIndex: number;
  setAttribute(name: string, value: string): void;
  addEventListener(type: "keydown", fn: (event: TabKeyEvent) => void): void;
  removeEventListener(type: "keydown", fn: (event: TabKeyEvent) => void): void;
  focus(): void;
}

export interface TabKeyEvent {
  key: string;
  preventDefault(): void;
  stopPropagation(): void;
}

/** Indeks tab tujuan untuk tombol keyboard; null bila tombol bukan navigasi tab. */
export function tabIndexForKey(key: string, index: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowRight": return (index + 1) % count;
    case "ArrowLeft": return (index - 1 + count) % count;
    case "Home": return 0;
    case "End": return count - 1;
    default: return null;
  }
}

/** Tandai tab aktif: hanya tab aktif yang masuk urutan Tab (roving tabindex). */
export function applyTabSelection<T extends string>(ids: readonly T[], active: T, tab: (id: T) => TabElement | null): void {
  for (const id of ids) {
    const el = tab(id);
    if (!el) continue;
    const selected = id === active;
    el.setAttribute?.("aria-selected", String(selected));
    el.tabIndex = selected ? 0 : -1;
  }
}

export interface TabKeyboardOptions<T extends string> {
  ids: readonly T[];
  tab(id: T): TabElement | null;
  /** Id elemen panel untuk aria-controls; null = tidak dipasang. */
  panelId?(id: T): string | null;
  /** Aktifkan tab (caller mengurus panel, penyimpanan, dan applyTabSelection). */
  select(id: T): void;
}

/**
 * Pasang navigasi keyboard pada tablist. Tombol navigasi tidak diteruskan ke halaman (game
 * memakai panah untuk bergerak). Mengembalikan fungsi pelepas listener.
 */
export function bindTabKeyboard<T extends string>(options: TabKeyboardOptions<T>): () => void {
  const { ids } = options;
  const cleanups: Array<() => void> = [];
  ids.forEach((id, index) => {
    const el = options.tab(id);
    if (!el) return;
    const panel = options.panelId?.(id);
    if (panel) el.setAttribute?.("aria-controls", panel);
    const onKey = (event: TabKeyEvent): void => {
      const next = tabIndexForKey(event.key, index, ids.length);
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      const nextId = ids[next]!;
      options.select(nextId);
      options.tab(nextId)?.focus?.();
    };
    if (typeof el.addEventListener !== "function") return;
    el.addEventListener("keydown", onKey);
    cleanups.push(() => el.removeEventListener?.("keydown", onKey));
  });
  return () => { for (const fn of cleanups.splice(0)) fn(); };
}
