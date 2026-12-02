// Bagian service worker untuk berburu: config OTA (JSON angka, bukan kode) dengan cache lokal.
import { isValidBerburuConfig, type BerburuConfig } from "../../core/messaging/contract.ts";
import type { Handler } from "../../core/messaging/router.ts";
import { isOwnTopFrame, timeoutSignal } from "../../core/net.ts";

const CONFIG_URL = "https://ojol.jnck.pl/api/extension/config/berburu";
const CONFIG_STORAGE_KEY = "ks_berburu_ota_config";
const CONFIG_TTL_MS = 5 * 60 * 1000;
const BACKEND_TIMEOUT_MS = 4000;
const BERBURU_PAGE_RE = /^https:\/\/(?:www\.)?kampungsebelah\.com\/berburu(?:[/?#]|$)/;

interface CachedConfig {
  config: BerburuConfig;
  fetchedAt: number;
}

// Hanya mendeduplikasi request yang sedang berjalan; cache sebenarnya di chrome.storage.local
// karena service worker bisa dimatikan kapan saja.
let configRequest: Promise<BerburuConfig | null> | null = null;

async function readCachedConfig(): Promise<CachedConfig | null> {
  try {
    const stored: Record<string, unknown> = await chrome.storage.local.get(CONFIG_STORAGE_KEY);
    const cached = stored[CONFIG_STORAGE_KEY];
    if (typeof cached !== "object" || cached === null) return null;
    const { config, fetchedAt } = cached as Partial<CachedConfig>;
    return isValidBerburuConfig(config) && typeof fetchedAt === "number" ? { config, fetchedAt } : null;
  } catch (error) {
    console.warn("[Berburu] Gagal membaca cache config:", error);
    return null;
  }
}

/** Salin hanya field yang dikenal (data server tidak dipercaya penuh). */
function sanitize(data: BerburuConfig): BerburuConfig {
  const config: BerburuConfig = { schemaVersion: 1 };
  if (data.tuning) config.tuning = { ...data.tuning };
  if (data.economy) config.economy = { ...data.economy };
  if (data.jual) config.jual = { ...data.jual };
  return config;
}

async function refreshBerburuConfig(): Promise<BerburuConfig | null> {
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
    if (!isValidBerburuConfig(data)) return fallback;
    const config = sanitize(data);
    await chrome.storage.local
      .set({ [CONFIG_STORAGE_KEY]: { config, fetchedAt: Date.now() } satisfies CachedConfig })
      .catch((error: unknown) => console.warn("[Berburu] Gagal menyimpan cache config:", error));
    return config;
  } catch {
    return fallback; // offline / timeout: pakai cache terakhir (atau nilai bawaan di engine)
  }
}

export const berburuConfigHandler: Handler<"ks_berburu_get_config"> = {
  accepts: (_request, sender) => isOwnTopFrame(sender, BERBURU_PAGE_RE),
  handle() {
    configRequest ??= refreshBerburuConfig().finally(() => { configRequest = null; });
    return configRequest;
  }
};
