// Satu-satunya pemilik global window.__KS_* game-bridge (dunia halaman). Instance game ditaruh di
// window agar bisa diperiksa dari konsol dan agar tes bisa menyuntik scene palsu; nilainya tetap
// tidak tepercaya dan dibaca ulang tiap kali (game bisa mengganti instance kapan saja).
// Tidak ada efek samping saat import: window hanya disentuh saat fungsi dipanggil.

export interface DivingData {
  x: number;
  z: number;
  kedalaman: number;
  arah: number;
  yaw: number;
  pitch: number;
  valid: boolean;
  source: string;
  tangkapan?: {
    hariIni: number;
    perHari: number;
    tasCount: number;
    tasMaks: number;
    total: number;
    spawns: unknown[];
  };
  liveAction?: string;
}

declare global {
  interface Window {
    __KS_KRU_LOG?: unknown;
    __KS_KRU_LOG_PUSH?: (type: string, data?: Record<string, unknown>) => void;
    __KS_PANCING_FETCH_HOOKED?: boolean;
    __KS_DIVING_DATA?: DivingData;
    __KS_DIVING_DUMP?: () => string;
    __KS_SHELL_REACHABLE?: Map<unknown, boolean>;
    __KS_REAL_KERANG?: unknown[];
    __KS_SCENE_INSTANCE?: unknown;
    __KS_MANCING_INSTANCE?: unknown;
    __KS_MANCING_DATA?: unknown;
    __KS_TPU_INSTANCE?: unknown;
    __KS_TPU_DATA?: unknown;
    __KS_VILLAGE_INSTANCE?: unknown;
  }
}

export type InstanceKind = "scene" | "mancing" | "tpu" | "village";

export function getInstance(kind: InstanceKind): unknown {
  switch (kind) {
    case "scene": return window.__KS_SCENE_INSTANCE;
    case "mancing": return window.__KS_MANCING_INSTANCE;
    case "tpu": return window.__KS_TPU_INSTANCE;
    case "village": return window.__KS_VILLAGE_INSTANCE;
  }
}

export function setInstance(kind: InstanceKind, inst: unknown): void {
  switch (kind) {
    case "scene": window.__KS_SCENE_INSTANCE = inst; break;
    case "mancing": window.__KS_MANCING_INSTANCE = inst; break;
    case "tpu": window.__KS_TPU_INSTANCE = inst; break;
    case "village": window.__KS_VILLAGE_INSTANCE = inst; break;
  }
}

export const INSTANCE_KINDS: readonly InstanceKind[] = ["scene", "mancing", "tpu", "village"];

/**
 * Lepas semua instance tersimpan. Dipanggil saat rute SPA berganti: scene yang sudah di-unmount
 * tidak boleh terus dipoll dan tidak boleh menahan renderer/geometri 3D lamanya dari GC. Instance
 * yang masih hidup terpasang lagi pada panggilan metode game berikutnya (hook) atau lewat fiber.
 */
export function clearInstances(): void {
  for (const kind of INSTANCE_KINDS) setInstance(kind, undefined);
}

/** Ring buffer log kru Naik bareng, dibagi antar start() lewat window (bertahan selama halaman). */
export function kruLogBuffer(): unknown[] {
  const cur = window.__KS_KRU_LOG;
  if (Array.isArray(cur)) return cur;
  const fresh: unknown[] = [];
  window.__KS_KRU_LOG = fresh;
  return fresh;
}

export function exposeKruLogPush(fn: ((type: string, data?: Record<string, unknown>) => void) | undefined): void {
  window.__KS_KRU_LOG_PUSH = fn;
}

export const fetchHookFlag = {
  get: (): boolean => Boolean(window.__KS_PANCING_FETCH_HOOKED),
  set: (v: boolean): void => { window.__KS_PANCING_FETCH_HOOKED = v; }
};

export function initDivingData(): DivingData {
  const data: DivingData = { x: 0, z: -26, kedalaman: 0.9, arah: 0, yaw: Math.PI, pitch: 0, valid: false, source: "none" };
  window.__KS_DIVING_DATA = data;
  return data;
}

export function setShellReachable(map: Map<unknown, boolean>): void { window.__KS_SHELL_REACHABLE = map; }
export function setRealKerang(list: unknown[]): void { window.__KS_REAL_KERANG = list; }
export function setMancingData(d: unknown): void { window.__KS_MANCING_DATA = d; }
export function getMancingData(): unknown { return window.__KS_MANCING_DATA; }
export function setTpuData(d: unknown): void { window.__KS_TPU_DATA = d; }
export function exposeDivingDump(fn: (() => string) | undefined): void { window.__KS_DIVING_DUMP = fn; }
