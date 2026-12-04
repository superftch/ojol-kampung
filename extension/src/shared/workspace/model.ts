// Navigasi workspace (murni, diuji langsung). Tiga tampilan: Overview, Activities (daftar atau satu aktivitas
// yang dibuka), Settings. Navigasi sadar konteks hanya bertindak pada PERUBAHAN konteks: masuk ke area aktivitas
// yang ada di workspace membuka tampilannya; keluar mengembalikan tampilan sebelumnya bila tampilan itu dibuka
// otomatis. Pilihan manual pengguna selalu dihormati sampai perubahan konteks berikutnya, dan "Follow game"
// mati = navigasi sepenuhnya manual.
export const WORKSPACE_VIEWS = ["overview", "activities", "settings"] as const;
export type WorkspaceView = (typeof WORKSPACE_VIEWS)[number];

export interface NavState {
  view: WorkspaceView;
  /** Aktivitas yang dibuka di dalam Activities; null = daftar aktivitas. */
  activity: string | null;
  /** Tampilan sebelum pembukaan otomatis; null = tampilan saat ini dipilih pengguna. */
  autoFrom: { view: WorkspaceView; activity: string | null } | null;
}

export const DEFAULT_NAV: NavState = { view: "overview", activity: null, autoFrom: null };

export const isWorkspaceView = (v: unknown): v is WorkspaceView =>
  typeof v === "string" && (WORKSPACE_VIEWS as readonly string[]).includes(v);

/** Pilihan tab oleh pengguna. */
export const navSelect = (state: NavState, view: WorkspaceView): NavState => ({ view, activity: state.activity, autoFrom: null });

/** Buka (id) atau tutup (null) aktivitas oleh pengguna. */
export const navOpenActivity = (_state: NavState, activity: string | null): NavState => ({ view: "activities", activity, autoFrom: null });

/**
 * Konteks berubah dari `prev` ke `next` (id aktivitas workspace yang sedang tersedia, atau null).
 * `follow` = preferensi "Follow game".
 */
export function navOnContext(state: NavState, prev: string | null, next: string | null, follow: boolean): NavState {
  if (!follow || prev === next) return state;
  let s = state;
  if (prev && s.autoFrom && s.view === "activities" && s.activity === prev) s = { ...s.autoFrom, autoFrom: null };
  if (next) {
    if (s.view === "activities" && s.activity === next) return s;
    return { view: "activities", activity: next, autoFrom: { view: s.view, activity: s.activity } };
  }
  return s;
}

/** Bentuk tersimpan: hanya tampilan & aktivitas (status otomatis tidak dipulihkan setelah reload). */
export function serializeNav(state: NavState): string {
  return JSON.stringify({ view: state.view, activity: state.activity });
}

export function parseNav(raw: string | null): NavState {
  if (!raw) return DEFAULT_NAV;
  try {
    const v = JSON.parse(raw) as { view?: unknown; activity?: unknown };
    return {
      view: isWorkspaceView(v?.view) ? v.view : "overview",
      activity: typeof v?.activity === "string" && /^[a-z]{1,20}$/.test(v.activity) ? v.activity : null,
      autoFrom: null
    };
  } catch {
    return DEFAULT_NAV;
  }
}

/** "Follow game" tersimpan sebagai "0" (mati); selain itu menyala (bawaan). */
export const parseFollow = (raw: string | null): boolean => raw !== "0";
