// Cek versi extension terhadap build terbaru di server (GET /api/extension/info → { version }).
// Modul murni: tanpa chrome.* atau DOM. Service worker (core/update-check.ts) mengambil & menyimpan cache;
// workspace dan popup hanya membaca hasilnya.

/** Cache hasil cek terakhir di chrome.storage.local (ditulis service worker, dibaca popup/workspace). */
export const UPDATE_CACHE_KEY = "ks_extension_update";
/** Unduhan build terbaru (dilayani backend yang sama). */
export const UPDATE_DOWNLOAD_URL = "https://ojol.jnck.pl/download/extension.zip";

export interface UpdateCache {
  latest: string;
  checkedAt: number;
}

export type UpdateState = "current" | "outdated" | "unknown";

export const UPDATE_TEXT = {
  latest: "Latest",
  checking: "Checking…",
  unavailable: "Couldn't check",
  upToDate: "Up to date",
  outdated: "Update available",
  noticeTitle: "Update available",
  noticeBody: (current: string, latest: string): string => `You're on v${current}. Version v${latest} is ready.`,
  download: "Download update"
} as const;

const SEMVER_RE = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

/** Versi `MAJOR.MINOR.PATCH` yang valid (format manifest Chrome dan package.json). */
export function parseVersion(value: unknown): [number, number, number] | null {
  if (typeof value !== "string") return null;
  const m = SEMVER_RE.exec(value.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** Negatif bila a < b, 0 bila sama, positif bila a > b. null bila salah satu tidak valid. */
export function compareVersions(a: unknown, b: unknown): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
}

/** Outdated hanya bila versi server lebih besar; versi lokal yang lebih baru (build dev) = current. */
export function updateState(current: unknown, latest: unknown): UpdateState {
  const cmp = compareVersions(current, latest);
  if (cmp === null) return "unknown";
  return cmp < 0 ? "outdated" : "current";
}

/** Ambil versi dari respons server yang tidak tepercaya. */
export function parseServerInfo(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const version = (data as Record<string, unknown>).version;
  return parseVersion(version) ? (version as string).trim() : null;
}

export function parseUpdateCache(value: unknown): UpdateCache | null {
  if (typeof value !== "object" || value === null) return null;
  const { latest, checkedAt } = value as Record<string, unknown>;
  if (!parseVersion(latest) || typeof checkedAt !== "number" || !Number.isFinite(checkedAt)) return null;
  return { latest: latest as string, checkedAt };
}
