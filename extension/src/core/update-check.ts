// Service worker: versi build extension terbaru dari backend, dengan cache di chrome.storage.local
// (UPDATE_CACHE_KEY) agar popup bisa membacanya tanpa request sendiri.
import { parseServerInfo, parseUpdateCache, UPDATE_CACHE_KEY, type UpdateCache } from "../shared/update-check.ts";
import type { Handler } from "./messaging/router.ts";
import { GAME_ORIGIN_RE, isOwnTopFrame, timeoutSignal } from "./net.ts";

const INFO_URL = "https://ojol.jnck.pl/api/extension/info";
const CACHE_TTL_MS = 60 * 60 * 1000;
const BACKEND_TIMEOUT_MS = 4000;

let inflight: Promise<UpdateCache | null> | null = null;

async function readCache(): Promise<UpdateCache | null> {
  try {
    const stored: Record<string, unknown> = await chrome.storage.local.get(UPDATE_CACHE_KEY);
    return parseUpdateCache(stored[UPDATE_CACHE_KEY]);
  } catch {
    return null;
  }
}

async function refreshLatest(): Promise<UpdateCache | null> {
  const cached = await readCache();
  const age = cached ? Date.now() - cached.checkedAt : Number.NaN;
  if (cached && age >= 0 && age < CACHE_TTL_MS) return cached;
  try {
    const response = await fetch(INFO_URL, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: timeoutSignal(BACKEND_TIMEOUT_MS)
    });
    if (!response.ok) return cached;
    const latest = parseServerInfo(await response.json());
    if (!latest) return cached;
    const next: UpdateCache = { latest, checkedAt: Date.now() };
    await chrome.storage.local
      .set({ [UPDATE_CACHE_KEY]: next })
      .catch((error: unknown) => console.warn("[Update] Gagal menyimpan cache versi:", error));
    return next;
  } catch {
    return cached; // offline / timeout: pakai hasil terakhir
  }
}

export const latestVersionHandler: Handler<"ks_extension_latest"> = {
  accepts: (_request, sender) => isOwnTopFrame(sender, GAME_ORIGIN_RE),
  handle() {
    inflight ??= refreshLatest().finally(() => { inflight = null; });
    return inflight;
  }
};
