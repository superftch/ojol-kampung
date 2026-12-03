// Bagian service worker untuk Auto-Kerja: bank angka OTA (JSON glyph, bukan kode) dengan cache lokal.
import { isValidBankAngkaConfig, type BankAngkaConfig, type BankGlyph } from "../../core/messaging/contract.ts";
import type { Handler } from "../../core/messaging/router.ts";
import { GAME_ORIGIN_RE, isOwnTopFrame, timeoutSignal } from "../../core/net.ts";

const BANK_ANGKA_URL = "https://ojol.jnck.pl/api/extension/config/bank-angka";
const BANK_STORAGE_KEY = "ks_kerja_bank_angka_ota";
const BANK_TTL_MS = 5 * 60 * 1000;
const BACKEND_TIMEOUT_MS = 4000;

interface CachedBank {
  config: BankAngkaConfig;
  fetchedAt: number;
}

// Hanya mendeduplikasi request yang sedang berjalan; cache sebenarnya di chrome.storage.local
// karena service worker bisa dimatikan kapan saja.
let bankRequest: Promise<BankAngkaConfig | null> | null = null;

async function readCachedBank(): Promise<CachedBank | null> {
  try {
    const stored: Record<string, unknown> = await chrome.storage.local.get(BANK_STORAGE_KEY);
    const cached = stored[BANK_STORAGE_KEY];
    if (typeof cached !== "object" || cached === null) return null;
    const { config, fetchedAt } = cached as Partial<CachedBank>;
    return isValidBankAngkaConfig(config) && typeof fetchedAt === "number" ? { config, fetchedAt } : null;
  } catch (error) {
    console.warn("[Kerja] Gagal membaca cache bank angka:", error);
    return null;
  }
}

/** Salin hanya field yang dikenal (data server tidak dipercaya penuh). */
function sanitize(data: BankAngkaConfig): BankAngkaConfig {
  const templates: Record<string, BankGlyph[]> = {};
  for (const [digit, variants] of Object.entries(data.templates)) {
    templates[digit] = variants.map((glyph) =>
      glyph.map((stroke) => stroke.map(([x, y]) => [x, y] as [number, number]))
    );
  }
  return { schemaVersion: 1, templates };
}

async function refreshBankAngka(): Promise<BankAngkaConfig | null> {
  const cached = await readCachedBank();
  const fallback = cached?.config ?? null;
  const age = cached ? Date.now() - cached.fetchedAt : Number.NaN;
  if (fallback && age >= 0 && age < BANK_TTL_MS) return fallback;

  try {
    const response = await fetch(BANK_ANGKA_URL, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: timeoutSignal(BACKEND_TIMEOUT_MS)
    });
    if (!response.ok) return fallback;
    const data: unknown = await response.json();
    if (!isValidBankAngkaConfig(data)) return fallback;
    const config = sanitize(data);
    await chrome.storage.local
      .set({ [BANK_STORAGE_KEY]: { config, fetchedAt: Date.now() } satisfies CachedBank })
      .catch((error: unknown) => console.warn("[Kerja] Gagal menyimpan cache bank angka:", error));
    return config;
  } catch {
    return fallback; // offline / timeout: pakai cache terakhir
  }
}

export const kerjaBankAngkaHandler: Handler<"ks_kerja_get_bank_angka"> = {
  accepts: (_request, sender) => isOwnTopFrame(sender, GAME_ORIGIN_RE),
  handle() {
    bankRequest ??= refreshBankAngka().finally(() => { bankRequest = null; });
    return bankRequest;
  }
};
