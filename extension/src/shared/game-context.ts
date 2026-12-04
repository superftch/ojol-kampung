// Konteks game bersama untuk content script (dunia terisolasi): rute saat ini dan aktivitas yang dikenali.
// Satu sumber berbasis event untuk semua fitur, menggantikan pemeriksaan rute sekali-saat-muat dan poller
// per fitur. Next.js memakai navigasi SPA (pushState/replaceState) yang tidak memicu popstate; Navigation API
// (Chrome 102+, manifest minimum 120) memancarkan `currententrychange` untuk push, replace, dan traverse
// (Back/Forward) ke semua dunia, termasuk dunia terisolasi. Tanpa Navigation API (lingkungan uji) dipakai
// popstate + polling 1 dtk, dan hanya selama ada pelanggan.
//
// Modul ini hanya MENDETEKSI konteks. Ia tidak memulai/menghentikan mesin; setiap fitur tetap memegang
// aturan ketersediaannya sendiri.
import type { Disposer, Lifecycle } from "./lifecycle.ts";

/** Aktivitas yang punya halaman sendiri dan aturan rute di extension. */
export type GameActivity = "mancing" | "diving" | "berburu" | "airsoft";

const ACTIVITY_PREFIXES: ReadonlyArray<readonly [GameActivity, string]> = [
  ["mancing", "/mancing"],
  ["diving", "/diving"],
  ["berburu", "/berburu"],
  ["airsoft", "/airsoft"]
];

export interface GameContext {
  /** Pathname saat ini; "" bila tidak diketahui. */
  readonly path: string;
  /** Aktivitas yang dikenali dari rute; null = dasbor/halaman lain atau konteks tidak diketahui. */
  readonly activity: GameActivity | null;
  /** false bila lokasi tidak bisa dibaca (konteks tidak diketahui, bukan "dasbor"). */
  readonly known: boolean;
}

/** Konteks dari pathname. Pencocokan awalan sama dengan pemeriksaan rute fitur yang sudah ada. */
export function contextForPath(path: unknown): GameContext {
  if (typeof path !== "string") return { path: "", activity: null, known: false };
  const found = ACTIVITY_PREFIXES.find(([, prefix]) => path.startsWith(prefix));
  return { path, activity: found ? found[0] : null, known: true };
}

/**
 * Peta kampung (dasbor game). `/kampung` terbukti dari bundle client: tombol "Pulang" setiap aktivitas (mancing,
 * berburu, diving, airsoft) menuju `/kampung`, dan markup SSR halaman itu memuat toolbar peta & navigasi bawah.
 * `/` dipertahankan sebagai beranda seperti sebelumnya.
 */
export function isKampungMapPath(path: string): boolean {
  const p = path.toLowerCase().replace(/\/+$/, "");
  return p === "" || p === "/kampung";
}

interface EventTargetLike {
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
}

export interface GameContextEnv {
  readPath(): unknown;
  /** `window.navigation` bila tersedia. */
  navigation?: EventTargetLike | null;
  /** Untuk popstate (cadangan bila Navigation API tidak ada). */
  window?: EventTargetLike | null;
  setInterval?(fn: () => void, ms: number): unknown;
  clearInterval?(handle: unknown): void;
}

export type GameContextListener = (next: GameContext, prev: GameContext) => void;

export interface GameContextSource {
  current(): GameContext;
  /** Dipanggil hanya saat pathname berubah. Mengembalikan pelepas. */
  subscribe(fn: GameContextListener): Disposer;
  /** Baca ulang lokasi sekarang (mis. setelah DOMContentLoaded); memberi tahu pelanggan bila berubah. */
  refresh(): void;
  readonly subscribers: number;
}

export const CONTEXT_FALLBACK_POLL_MS = 1000;

export function createGameContextSource(env: GameContextEnv): GameContextSource {
  const listeners = new Set<GameContextListener>();
  let ctx = contextForPath(env.readPath());
  let detach: Disposer | null = null;

  function refresh(): void {
    const next = contextForPath(env.readPath());
    if (next.path === ctx.path && next.known === ctx.known) return;
    const prev = ctx;
    ctx = next;
    for (const fn of Array.from(listeners)) {
      try { fn(next, prev); } catch { /* satu pelanggan gagal tidak menghalangi yang lain */ }
    }
  }

  function attach(): Disposer {
    const nav = env.navigation;
    if (nav) {
      nav.addEventListener("currententrychange", refresh);
      return () => nav.removeEventListener("currententrychange", refresh);
    }
    const win = env.window && typeof env.window.addEventListener === "function" ? env.window : null;
    win?.addEventListener("popstate", refresh);
    const handle = env.setInterval ? env.setInterval(refresh, CONTEXT_FALLBACK_POLL_MS) : null;
    return () => {
      win?.removeEventListener("popstate", refresh);
      if (handle !== null) env.clearInterval?.(handle);
    };
  }

  return {
    current: () => (detach ? ctx : (ctx = contextForPath(env.readPath()))),
    subscribe(fn) {
      listeners.add(fn);
      if (!detach) {
        ctx = contextForPath(env.readPath());
        detach = attach();
      }
      let done = false;
      return () => {
        if (done) return;
        done = true;
        listeners.delete(fn);
        if (listeners.size === 0 && detach) {
          detach();
          detach = null;
        }
      };
    },
    refresh,
    get subscribers() { return listeners.size; }
  };
}

let shared: GameContextSource | null = null;

/** Sumber konteks bersama untuk content script halaman ini (satu listener Navigation API untuk semua fitur). */
export function gameContext(): GameContextSource {
  if (!shared) {
    const g = globalThis as { navigation?: EventTargetLike; window?: EventTargetLike & { location?: { pathname?: unknown } } };
    const nav = g.navigation && typeof g.navigation.addEventListener === "function" ? g.navigation : null;
    const timers = typeof setInterval === "function" && typeof clearInterval === "function";
    shared = createGameContextSource({
      readPath: () => g.window?.location?.pathname,
      navigation: nav,
      window: g.window ?? null,
      ...(timers ? {
        setInterval: (fn: () => void, ms: number) => setInterval(fn, ms),
        clearInterval: (h: unknown) => clearInterval(h as ReturnType<typeof setInterval>)
      } : {})
    });
  }
  return shared;
}

/** Berlangganan perubahan konteks selama `life` hidup. Mengembalikan konteks saat ini. */
export function watchGameContext(life: Lifecycle, fn: GameContextListener, source: GameContextSource = gameContext()): GameContext {
  if (life.disposed) return source.current();
  life.add(source.subscribe(fn));
  return source.current();
}
