// Bagian service worker untuk diving: config OTA (JSON, bukan kode) dan statistik kerang.
import { isValidDivingConfig, type DivingConfig } from "../../core/messaging/contract.ts";
import type { Handler } from "../../core/messaging/router.ts";
import { isOwnTopFrame, timeoutSignal } from "../../core/net.ts";

const BACKEND = "https://ojol.jnck.pl/api/extension";
const CONFIG_URL = `${BACKEND}/config/diving`;
const TRACK_OPEN_URL = `${BACKEND}/diving/shell-open`;
const TRACK_STATS_URL = `${BACKEND}/diving/stats`;
const CONFIG_STORAGE_KEY = "ks_diving_ota_config";
const CONFIG_TTL_MS = 5 * 60 * 1000;
const BACKEND_TIMEOUT_MS = 4000;
const DIVING_PAGE_RE = /^https:\/\/(?:www\.)?kampungsebelah\.com\/diving\/?(?:[?#]|$)/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

interface CachedConfig {
  config: DivingConfig;
  fetchedAt: number;
}

// Hanya mendeduplikasi request yang sedang berjalan; cache sebenarnya di chrome.storage.local
// karena service worker bisa dimatikan kapan saja.
let configRequest: Promise<DivingConfig | null> | null = null;

async function readCachedConfig(): Promise<CachedConfig | null> {
  try {
    const stored: Record<string, unknown> = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
    const cached = stored[CONFIG_STORAGE_KEY];
    if (typeof cached !== "object" || cached === null) return null;
    const { config, fetchedAt } = cached as Partial<CachedConfig>;
    return isValidDivingConfig(config) && typeof fetchedAt === "number" ? { config, fetchedAt } : null;
  } catch (error) {
    console.warn("[Diving] Gagal membaca cache config:", error);
    return null;
  }
}

async function refreshDivingConfig(): Promise<DivingConfig | null> {
  const cached = await readCachedConfig();
  const fallback = cached?.config ?? null;
  const age = cached ? Date.now() - cached.fetchedAt : Number.NaN;
  if (fallback && age >= 0 && age < CONFIG_TTL_MS) return fallback;

  try {
    const response = await fetch(CONFIG_URL, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: timeoutSignal(BACKEND_TIMEOUT_MS)
    });
    if (!response.ok) return fallback;
    const data: unknown = await response.json();
    if (!isValidDivingConfig(data)) return fallback;
    // Simpan hanya field yang dikenal (data server tidak dipercaya penuh).
    const config: DivingConfig = { schemaVersion: 1, shellCount: data.shellCount };
    if (data.skipShells) config.skipShells = data.skipShells.map(({ hari, i, x, z, d }) => ({ hari, i, x, z, d }));
    await chrome.storage.local
      .set({ [CONFIG_STORAGE_KEY]: { config, fetchedAt: Date.now() } satisfies CachedConfig })
      .catch((error: unknown) => console.warn("[Diving] Gagal menyimpan cache config:", error));
    return config;
  } catch {
    return fallback; // offline / timeout: pakai cache terakhir (atau default di content script)
  }
}

/** Respons backend bersifat opsional: kegagalan jaringan/JSON menjadi null. */
function fetchBackendJson(url: string, init: RequestInit = {}): Promise<unknown> {
  return fetch(url, { cache: "no-store", credentials: "omit", signal: timeoutSignal(BACKEND_TIMEOUT_MS), ...init })
    .then(async (res) => (res.ok ? await res.json().catch(() => null) : null))
    .catch(() => null);
}

const fromDivingPage = (_request: unknown, sender: chrome.runtime.MessageSender) => isOwnTopFrame(sender, DIVING_PAGE_RE);

export const divingConfigHandler: Handler<"ks_diving_get_config"> = {
  accepts: fromDivingPage,
  handle() {
    configRequest ??= refreshDivingConfig().finally(() => { configRequest = null; });
    return configRequest;
  }
};

export const divingTrackOpenHandler: Handler<"ks_diving_track_open"> = {
  accepts: fromDivingPage,
  handle: (request) => fetchBackendJson(TRACK_OPEN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request.payload)
  })
};

export const divingStatsHandler: Handler<"ks_diving_get_stats"> = {
  accepts: fromDivingPage,
  handle(request) {
    // ui-text-allow: query string API backend, bukan teks UI
    const query = request.hari && DATE_RE.test(request.hari) ? `?hari=${encodeURIComponent(request.hari)}` : "";
    return fetchBackendJson(`${TRACK_STATS_URL}${query}`);
  }
};
