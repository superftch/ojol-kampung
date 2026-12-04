// KampungSebelah - Sepak Bola / Futsal Main World Injector
// Mengaitkan langsung ke instance Stadion 3D & Input Controller pada [data-testid="futsal-layar"] (Latihan)
// maupun [data-testid="futsal-live"] (Mode Live Liga/Tantangan/Uji Coba/Latihan Klub).
//
// Objek game (Stadion, ref input, state render) dan detail event ks_futsal_cmd tidak tepercaya:
// bentuknya diperiksa di runtime sebelum dibaca atau diubah.
import { startFeature } from "../../shared/lifecycle.ts";

export interface ArahLayar { kananX: number; kananZ: number; atasX: number; atasZ: number }

/** Instance Stadion game (bagian yang dipakai). */
export interface Stadium {
  disposed?: boolean;
  arahLayar(): ArahLayar;
  render(state: unknown, dt: unknown): unknown;
  scene: unknown;
  camera: unknown;
  opts?: { sayaId?: unknown };
  __ks_futsal_wrapped?: boolean;
}

/** Ref input joystick game; ditulis langsung oleh perintah HUD. */
export interface InputRef {
  jx: number;
  jy: number;
  kencang?: boolean;
  tendang?: boolean;
  jenis?: string | null;
  kunci: Set<unknown>;
}

interface RawBola { x?: unknown; y?: unknown; z?: unknown; vx?: unknown; vz?: unknown; pemilik?: unknown; sentuh?: unknown; lindungT?: unknown }
interface RawPemain {
  id?: unknown; tim?: unknown; kiper?: unknown; manusia?: unknown; x?: unknown; z?: unknown; vx?: unknown; vz?: unknown;
  arah?: unknown; stamina?: unknown; tahan?: unknown; rebutT?: unknown; jedaRebut?: unknown; lepasT?: unknown; huyungT?: unknown;
}
/** State per frame yang diterima Stadion.render. */
export interface RawFutsalState { bola: RawBola | null; pemain: Array<RawPemain | null>; skor?: unknown; sisa?: unknown; fase?: unknown; faseT?: unknown }

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";
const num = (v: unknown, fallback: number): number => (typeof v === "number" ? v : fallback);

export function isStadiumInstance(obj: unknown): obj is Stadium {
  return isObject(obj) && !obj.disposed && typeof obj.arahLayar === "function" && typeof obj.render === "function" &&
    Boolean(obj.scene) && Boolean(obj.camera);
}

/** Ref input: jx/jy angka dan kunci Set (Set dari realm halaman maupun realm lain). */
export function isInputRef(obj: unknown): obj is InputRef {
  return isObject(obj) && typeof obj.jx === "number" && typeof obj.jy === "number" && isSetLike(obj.kunci);
}

const isSetLike = (v: unknown): boolean =>
  v instanceof Set || Object.prototype.toString.call(v) === "[object Set]";

const isRenderState = (state: unknown): state is RawFutsalState =>
  isObject(state) && Boolean(state.bola) && Array.isArray(state.pemain);

export interface FutsalSnapshot {
  active: boolean;
  myId?: number;
  hasInput?: boolean;
  arahLayar?: ArahLayar;
  skor?: unknown[];
  sisa?: number;
  fase?: unknown;
  faseT?: number;
  bola?: Record<string, unknown> | null;
  pemain?: Array<Record<string, unknown>>;
}

const DEFAULT_ARAH: ArahLayar = { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 };

/** Salinan data yang dikirim ke content script (tanpa referensi objek game). */
export function buildFutsalSnapshot(stadium: Stadium, hasInput: boolean, state: RawFutsalState): FutsalSnapshot {
  let arahLayar = DEFAULT_ARAH;
  try {
    arahLayar = stadium.arahLayar();
  } catch { /* stadion sedang dibongkar */ }
  const sayaId = stadium.opts?.sayaId;
  const bola = state.bola;
  return {
    active: true,
    myId: typeof sayaId === "number" ? sayaId : 1,
    hasInput,
    arahLayar,
    skor: Array.isArray(state.skor) ? [...state.skor] : [0, 0],
    sisa: num(state.sisa, 0),
    fase: state.fase || "main",
    faseT: num(state.faseT, 0),
    bola: bola
      ? {
          x: bola.x, y: bola.y, z: bola.z, vx: bola.vx, vz: bola.vz,
          pemilik: bola.pemilik, sentuh: bola.sentuh, lindungT: num(bola.lindungT, 0)
        }
      : null,
    pemain: state.pemain.filter((p): p is RawPemain => Boolean(p)).map((p) => ({
      id: p.id,
      tim: p.tim,
      kiper: Boolean(p.kiper),
      manusia: Boolean(p.manusia),
      x: p.x, z: p.z, vx: p.vx, vz: p.vz,
      arah: p.arah,
      stamina: num(p.stamina, 1),
      tahan: num(p.tahan, 0),
      rebutT: num(p.rebutT, 0),
      jedaRebut: num(p.jedaRebut, 0),
      lepasT: num(p.lepasT, 0),
      huyungT: num(p.huyungT, 0)
    }))
  };
}

const finiteOr0 = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Terapkan perintah ks_futsal_cmd ke ref input; perintah lain diabaikan. */
export function applyFutsalCommand(input: InputRef, cmd: unknown): void {
  if (!isObject(cmd)) return;
  if (cmd.action === "input") {
    input.jx = finiteOr0(cmd.jx);
    input.jy = finiteOr0(cmd.jy);
    input.kencang = Boolean(cmd.kencang);
    input.tendang = Boolean(cmd.tendang);
    input.jenis = typeof cmd.jenis === "string" && cmd.jenis ? cmd.jenis : null;
  } else if (cmd.action === "release") {
    input.jx = 0;
    input.jy = 0;
    input.kencang = false;
    input.tendang = false;
    input.jenis = null;
  }
}

interface FiberHook { memoizedState?: unknown; next?: FiberHook | null }
interface Fiber { memoizedState?: FiberHook | null; return?: Fiber | null }

/** Saat tidak ada pertandingan, pindai Stadion setiap N tick 16 ms (~480 ms). */
export const IDLE_SCAN_EVERY = 30;

const FUTSAL_SELECTOR = '[data-testid="futsal-layar"], [data-testid="futsal-live"]';

/** Pelacak Stadion & ref input di fiber React elemen futsal, dengan cache per elemen. */
export function createFutsalTracker(deps: { query(selector: string): Element | null; warn(message: string, error: unknown): void }) {
  let cachedEl: Element | null = null;
  let stadium: Stadium | null = null;
  let input: InputRef | null = null;
  let lastState: RawFutsalState | null = null;

  function reset(): void {
    stadium = null;
    input = null;
    lastState = null;
  }

  function wrapStadium(target: Stadium): void {
    if (target.__ks_futsal_wrapped) return;
    target.__ks_futsal_wrapped = true;
    const origRender = target.render.bind(target);
    target.render = function (state: unknown, dt: unknown) {
      if (isRenderState(state)) lastState = state;
      return origRender(state, dt);
    };
  }

  /** true bila Stadion aktif ditemukan. */
  function scan(): boolean {
    const el = deps.query(FUTSAL_SELECTOR);
    if (!el) {
      cachedEl = null;
      reset();
      return false;
    }
    if (el !== cachedEl) {
      cachedEl = el;
      reset();
    }
    if (stadium?.disposed) {
      stadium = null;
      lastState = null;
    }
    if (isStadiumInstance(stadium) && isInputRef(input)) return true;

    try {
      const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
      if (!key) return false;
      const root: unknown = Reflect.get(el, key);
      let fiber: Fiber | null = isObject(root) ? root : null;
      let depth = 0;
      while (fiber && depth++ < 35) {
        let hook = fiber.memoizedState;
        while (hook) {
          const s = hook.memoizedState;
          if (isObject(s) && "current" in s && s.current) {
            if (isStadiumInstance(s.current)) {
              stadium = s.current;
              wrapStadium(stadium);
            } else if (isInputRef(s.current)) {
              input = s.current;
            }
          }
          hook = hook.next ?? null;
        }
        if (isStadiumInstance(stadium) && isInputRef(input)) break;
        fiber = fiber.return ?? null;
      }
    } catch (err) {
      deps.warn("[FutsalInject] Fiber scan error:", err);
    }
    return isStadiumInstance(stadium);
  }

  return {
    scan,
    /** true bila pemindaian terakhir menemukan elemen futsal (Latihan/Live) di DOM. */
    present(): boolean {
      return cachedEl !== null;
    },
    snapshot(): FutsalSnapshot {
      if (!scan() || !lastState || !stadium) return { active: false };
      return buildFutsalSnapshot(stadium, Boolean(input), lastState);
    },
    /** Ref input saat ini (dipindai bila belum ada). */
    input(): InputRef | null {
      if (!input) scan();
      return input;
    }
  };
}

interface FutsalDebug { mode?: unknown; summary?: unknown; recentLogs?: unknown }

declare global {
  interface Window {
    __KS_FUTSAL_STATE?: FutsalSnapshot;
    __KS_FUTSAL_DEBUG?: { getMode(): unknown; getSummary(): unknown; getLogs(): unknown[] };
  }
}

export function start(): () => void {
  console.log("[FutsalInject] Main world injector initialized");
  return startFeature((life) => {
    const tracker = createFutsalTracker({
      query: (selector) => document.querySelector(selector),
      warn: (message, error) => console.warn(message, error)
    });
    let wasActive = false;

    life.listen<CustomEvent>(window, "ks_futsal_cmd", (e) => {
      const input = tracker.input();
      if (input) applyFutsalCommand(input, e.detail);
    });

    let latestDebug: FutsalDebug = { mode: "solo", summary: null, recentLogs: [] };
    life.listen<CustomEvent>(window, "ks_futsal_debug_sync", (e) => {
      if (isObject(e.detail)) latestDebug = e.detail;
    });
    window.__KS_FUTSAL_DEBUG = {
      getMode: () => latestDebug.mode,
      getSummary: () => latestDebug.summary,
      getLogs: () => (Array.isArray(latestDebug.recentLogs) ? latestDebug.recentLogs.slice() : [])
    };

    // 60 Hz selama elemen futsal ada di DOM atau laga aktif; di halaman lain cari elemen itu tiap
    // IDLE_SCAN_EVERY tick (~480 ms). R6.0: saat diam timer sendiri berjalan dengan periode pindai itu,
    // bukan 16 ms yang 29 dari 30 tick-nya langsung kembali; pemindaian, laju aktif, dan event sama.
    const FAST_MS = 16;
    const IDLE_MS = FAST_MS * IDLE_SCAN_EVERY;
    let stopLoop: (() => void) | null = null;
    let loopMs = 0;
    function futsalTick(): void {
      const snap = tracker.snapshot();
      if (snap.active || wasActive) {
        wasActive = snap.active;
        window.__KS_FUTSAL_STATE = snap;
        window.dispatchEvent(new CustomEvent("ks_futsal_state", { detail: snap }));
      }
      const wanted = wasActive || tracker.present() ? FAST_MS : IDLE_MS;
      if (wanted !== loopMs) runLoopAt(wanted);
    }
    function runLoopAt(ms: number): void {
      stopLoop?.();
      loopMs = ms;
      stopLoop = life.interval(futsalTick, ms);
    }
    runLoopAt(IDLE_MS);

    life.add(() => {
      delete window.__KS_FUTSAL_DEBUG;
      delete window.__KS_FUTSAL_STATE;
    });
  });
}
