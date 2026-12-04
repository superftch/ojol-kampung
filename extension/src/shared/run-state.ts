// Status eksekusi otomasi per fitur di tab game, agar popup bisa menampilkan "Running" walau
// panel HUD-nya disembunyikan (visibilitas ≠ eksekusi, docs/UX-GUIDELINES.md §4.2).
//
// Hanya di memori tab (tanpa chrome.storage): status ikut hilang saat tab ditutup sehingga popup
// tidak pernah menampilkan status basi. Popup bertanya lewat chrome.tabs.sendMessage; content
// script menjawab dengan snapshot. Fitur hanya melapor; mereka tidak membaca status fitur lain.
import type { ExecutionState } from "./ui-text.ts";

export const RUN_STATE_REQUEST = "KS_GET_RUN_STATES";

/** Fitur yang punya satu run otomasi dan panel yang bisa disembunyikan. */
export const RUN_FEATURES = ["ojol", "kerja", "kebutuhan", "minigame"] as const;
export type RunFeature = (typeof RUN_FEATURES)[number];

export type RunStates = Partial<Record<RunFeature, ExecutionState>>;

const EXECUTION_STATES: readonly ExecutionState[] = ["ready", "running", "waiting", "paused", "stopped", "completed", "failed"];

const isRunFeature = (v: unknown): v is RunFeature => typeof v === "string" && (RUN_FEATURES as readonly string[]).includes(v);
const isExecutionState = (v: unknown): v is ExecutionState => typeof v === "string" && (EXECUTION_STATES as readonly string[]).includes(v);

/** Registri status di satu tab. Dibuat sekali oleh content script (lihat startRunStateResponder). */
export interface RunStateRegistry {
  report(feature: RunFeature, state: ExecutionState): void;
  /** Lupakan status fitur (fitur dihentikan): popup lalu menganggapnya tidak tersedia, bukan Stopped. */
  clear(feature: RunFeature): void;
  snapshot(): RunStates;
}

export function createRunStateRegistry(): RunStateRegistry {
  const states = new Map<RunFeature, ExecutionState>();
  return {
    report(feature, state) { states.set(feature, state); },
    clear(feature) { states.delete(feature); },
    snapshot() { return Object.fromEntries(states) as RunStates; }
  };
}

/** Registri bersama content script. Fitur memanggil reportRunState saat statusnya berubah. */
const shared = createRunStateRegistry();

export function reportRunState(feature: RunFeature, state: ExecutionState): void {
  shared.report(feature, state);
}

/**
 * Laporkan status dan daftarkan pembersihannya ke lifecycle fitur, sehingga status tidak tertinggal
 * setelah fitur dihentikan (SPA pindah rute, extension dimuat ulang). Mengembalikan fungsi lapor.
 */
export function trackRunState(
  life: { add(fn: () => void): unknown },
  feature: RunFeature,
  registry: RunStateRegistry = shared
): (state: ExecutionState) => void {
  life.add(() => registry.clear(feature));
  return (state) => registry.report(feature, state);
}

export const isRunStateRequest = (msg: unknown): boolean =>
  typeof msg === "object" && msg !== null && (msg as { type?: unknown }).type === RUN_STATE_REQUEST;

/** Validasi jawaban tab (tidak tepercaya: bisa dari content script lama atau rusak). */
export function parseRunStates(raw: unknown): RunStates {
  const out: RunStates = {};
  if (typeof raw !== "object" || raw === null) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (isRunFeature(key) && isExecutionState(value)) out[key] = value;
  }
  return out;
}

/** Urutan prioritas saat beberapa tab game melapor fitur yang sama: yang paling perlu terlihat menang. */
const PRIORITY: Readonly<Record<ExecutionState, number>> = {
  running: 6, waiting: 5, paused: 4, failed: 3, stopped: 2, completed: 1, ready: 0
};

export function mergeRunStates(list: readonly RunStates[]): RunStates {
  const out: RunStates = {};
  for (const states of list) {
    for (const feature of RUN_FEATURES) {
      const next = states[feature];
      if (!next) continue;
      const cur = out[feature];
      if (!cur || PRIORITY[next] > PRIORITY[cur]) out[feature] = next;
    }
  }
  return out;
}

/** Bagian chrome.runtime yang dipakai responder pesan popup → tab (bisa dipalsukan di tes). */
export interface RuntimeLike {
  id?: string;
  onMessage?: {
    addListener(fn: (msg: unknown, sender: { id?: string }, respond: (res: unknown) => void) => boolean | void): void;
    removeListener(fn: (msg: unknown, sender: { id?: string }, respond: (res: unknown) => void) => boolean | void): void;
  };
}

/**
 * Jawab permintaan status dari popup extension ini. Pesan dari pengirim lain diabaikan.
 * Mengembalikan pelepas listener.
 */
export function startRunStateResponder(
  runtime: RuntimeLike | undefined = typeof chrome !== "undefined" ? chrome.runtime : undefined,
  registry: RunStateRegistry = shared
): () => void {
  const onMessage = runtime?.onMessage;
  if (!onMessage) return () => {};
  const listener = (msg: unknown, sender: { id?: string }, respond: (res: unknown) => void): void => {
    if (!isRunStateRequest(msg) || sender?.id !== runtime.id) return;
    respond(registry.snapshot());
  };
  onMessage.addListener(listener);
  return () => onMessage.removeListener(listener);
}
