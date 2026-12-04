// R7A.2: popup → workspace. Popup minimal hanya memantau; aplikasi utama adalah workspace di tab game. Tombol
// "Open workspace" meminta tab game membentangkan workspace (opsional: membuka satu aktivitas). Dua jalur:
//  - tab game yang sudah ada: chrome.tabs.sendMessage({ type: OPEN_WORKSPACE_REQUEST }) dijawab content script;
//  - tab game baru (belum ada content script): permintaan bertanda waktu di chrome.storage.local, diambil sekali
//    oleh workspace pertama yang terpasang dalam OPEN_REQUEST_MAX_AGE_MS.
// Murni presentasi: tidak pernah memulai/menghentikan mesin dan tidak mengubah kepemilikan lintas tab.
import type { RuntimeLike } from "../run-state.ts";

export const OPEN_WORKSPACE_REQUEST = "KS_OPEN_WORKSPACE";
export const WORKSPACE_OPEN_REQUEST_KEY = "ks_workspace_open_request";
/** Permintaan tersimpan lebih tua dari ini diabaikan (tab baru yang lambat dimuat tetap terlayani). */
export const OPEN_REQUEST_MAX_AGE_MS = 60_000;

export interface OpenWorkspaceRequest { activity: string | null }

const ACTIVITY_ID = /^[a-z]{1,20}$/;
const parseActivity = (v: unknown): string | null => (typeof v === "string" && ACTIVITY_ID.test(v) ? v : null);

/** Pesan dari popup (tidak tepercaya sampai divalidasi). */
export function parseOpenWorkspaceRequest(msg: unknown): OpenWorkspaceRequest | null {
  if (typeof msg !== "object" || msg === null) return null;
  const { type, activity } = msg as { type?: unknown; activity?: unknown };
  if (type !== OPEN_WORKSPACE_REQUEST) return null;
  return { activity: parseActivity(activity) };
}

/** Nilai tersimpan `{ at, activity? }`; null bila rusak, basi, atau dari masa depan. */
export function parseStoredOpenRequest(raw: unknown, nowMs: number, maxAgeMs = OPEN_REQUEST_MAX_AGE_MS): OpenWorkspaceRequest | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { at, activity } = raw as { at?: unknown; activity?: unknown };
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  const age = nowMs - at;
  if (age < 0 || age > maxAgeMs) return null;
  return { activity: parseActivity(activity) };
}

/** Jawab permintaan buka dari popup extension ini; pengirim lain diabaikan. Mengembalikan pelepas. */
export function startOpenRequestResponder(
  onOpen: (req: OpenWorkspaceRequest) => boolean,
  runtime: RuntimeLike | undefined = typeof chrome !== "undefined" ? chrome.runtime : undefined
): () => void {
  const onMessage = runtime?.onMessage;
  if (!onMessage) return () => {};
  const listener = (msg: unknown, sender: { id?: string }, respond: (res: unknown) => void): void => {
    if (sender?.id !== runtime.id) return;
    const req = parseOpenWorkspaceRequest(msg);
    if (!req) return;
    respond({ opened: onOpen(req) });
  };
  onMessage.addListener(listener);
  return () => onMessage.removeListener(listener);
}
