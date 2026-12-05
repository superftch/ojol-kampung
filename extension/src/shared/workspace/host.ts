// Unified Workspace (R6.1): registri aktivitas yang tampil DI DALAM workspace. Fitur mendaftarkan tampilan
// aktivitasnya (mount ke wadah dengan lifecycle per-mount) dan melaporkan ketersediaannya (mis. area TPU
// terbuka). Mesin tetap dimiliki fitur; workspace hanya memasang/melepas tampilan.
//
// Modul data murni tanpa efek samping saat import; satu host bersama per content script (per tab).
import type { IconName } from "../icons/icon.ts";
import type { Disposer, Lifecycle } from "../lifecycle.ts";

export interface WorkspaceActivity {
  /** Sama dengan id panel di HUD_PANELS (mis. "tpu") atau id fitur workspace-native (mis. "usaha"). */
  id: string;
  label: string;
  icon: IconName;
  /** Lokasi tempat aktivitas tersedia (untuk grup "Other areas" bagi fitur workspace-native di luar HUD_PANELS). */
  area?: string;
  /** Pasang tampilan ke wadah. Semua sumber daya tampilan didaftarkan ke `life` (dilepas saat unmount). */
  mount(container: HTMLElement, life: Lifecycle): void;
  /**
   * true (bawaan) = ketersediaan berarti "pemain masuk area aktivitas ini" dan menggerakkan Follow game (TPU).
   * false = aktivitas yang bisa dipakai di hampir semua halaman (Kebutuhan, Minigame): ketersediaan hanya
   * menentukan apakah kontrolnya tampil, tidak pernah membuka tampilan otomatis.
   */
  followsContext?: boolean;
  /**
   * R7A.2: "shell" = tampilan aktivitas tidak punya lencana eksekusi sendiri; workspace menampilkan lencana dari
   * laporan mesin (run-state tab ini) di baris kembali. Hanya status non-Ready, tidak pernah dikarang.
   */
  runBadge?: "shell";
}

/**
 * R7A.2: bagian Overview yang dimiliki fitur (mis. status harian "Today"). Shell hanya memasang/melepas; data dan
 * pengambilannya milik fitur. Dipasang hanya saat Overview terbuka.
 */
export interface OverviewSection {
  id: string;
  /** Urutan naik di Overview. */
  order: number;
  mount(container: HTMLElement, life: Lifecycle): void;
}

export interface WorkspaceActivityState {
  readonly activity: WorkspaceActivity;
  /** Area/aktivitas sedang terbuka di game (konteks), dilaporkan fitur dari buktinya sendiri. */
  readonly available: boolean;
}

export interface WorkspaceActivityHandle {
  setAvailable(available: boolean): void;
  dispose(): void;
}

export interface WorkspaceHost {
  register(activity: WorkspaceActivity): WorkspaceActivityHandle;
  get(id: string): WorkspaceActivityState | undefined;
  list(): readonly WorkspaceActivityState[];
  /** Dipanggil saat aktivitas didaftarkan/dilepas atau ketersediaannya berubah. */
  subscribe(fn: () => void): Disposer;
  /** Akar DOM workspace (untuk observer fitur yang harus mengabaikan mutasi presentasinya sendiri). */
  attachRoot(root: HTMLElement): Disposer;
  root(): HTMLElement | null;
  /**
   * R6.2C: tindakan pengguna di luar workspace (mis. klik kompas Diving) meminta tampilan aktivitas dibuka.
   * Hanya untuk klik pengguna, tidak pernah dari perubahan state game.
   */
  requestOpen(id: string): void;
  onOpenRequest(fn: (id: string) => void): Disposer;
  /** R7A.2: bagian Overview (urut `order`). */
  registerSection(section: OverviewSection): Disposer;
  sections(): readonly OverviewSection[];
  /** Mode panel lebar opsional (mis. Usaha 30+ baris); otomatis direset saat keluar aktivitas. */
  isPanelWide(): boolean;
  setPanelWide(wide: boolean): void;
  onPanelWideChange(fn: () => void): Disposer;
}

export function createWorkspaceHost(): WorkspaceHost {
  const entries = new Map<string, { activity: WorkspaceActivity; available: boolean }>();
  const listeners = new Set<() => void>();
  const openListeners = new Set<(id: string) => void>();
  const wideListeners = new Set<() => void>();
  const sectionMap = new Map<string, OverviewSection>();
  let rootEl: HTMLElement | null = null;
  let panelWide = false;
  const notify = (): void => {
    // Salinan + cek keanggotaan: pendengar yang dilepas di tengah notifikasi (tampilan dibongkar) tidak dipanggil lagi.
    for (const fn of [...listeners]) {
      if (!listeners.has(fn)) continue;
      try { fn(); } catch { /* pendengar rusak tidak menghentikan fitur */ }
    }
  };
  return {
    register(activity) {
      const entry = { activity, available: false };
      entries.set(activity.id, entry);
      notify();
      return {
        setAvailable(available) {
          if (entries.get(activity.id) !== entry || entry.available === available) return;
          entry.available = available;
          notify();
        },
        dispose() {
          if (entries.get(activity.id) !== entry) return;
          entries.delete(activity.id);
          notify();
        }
      };
    },
    get(id) {
      const e = entries.get(id);
      return e ? { activity: e.activity, available: e.available } : undefined;
    },
    list: () => [...entries.values()].map((e) => ({ activity: e.activity, available: e.available })),
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    attachRoot(root) {
      rootEl = root;
      return () => { if (rootEl === root) rootEl = null; };
    },
    root: () => rootEl,
    requestOpen(id) {
      if (!entries.has(id)) return;
      for (const fn of [...openListeners]) {
        try { fn(id); } catch { /* pendengar rusak tidak menghentikan fitur */ }
      }
    },
    onOpenRequest(fn) {
      openListeners.add(fn);
      return () => { openListeners.delete(fn); };
    },
    registerSection(section) {
      sectionMap.set(section.id, section);
      notify();
      return () => {
        if (sectionMap.get(section.id) !== section) return;
        sectionMap.delete(section.id);
        notify();
      };
    },
    sections: () => [...sectionMap.values()].sort((a, b) => a.order - b.order),
    isPanelWide: () => panelWide,
    setPanelWide(wide) {
      const next = Boolean(wide);
      if (next === panelWide) return;
      panelWide = next;
      for (const fn of [...wideListeners]) {
        try { fn(); } catch { /* pendengar rusak */ }
      }
    },
    onPanelWideChange(fn) {
      wideListeners.add(fn);
      return () => { wideListeners.delete(fn); };
    }
  };
}

/** Host bersama content script. */
export const workspaceHost: WorkspaceHost = createWorkspaceHost();
