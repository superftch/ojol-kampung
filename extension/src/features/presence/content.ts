// KampungSebelah - Presence Online (polling toa) untuk semua fitur extension
// GET /api/chat?toa=0 adalah endpoint yang memperbarui lastOnlineAt akun (verifikasi live 26 Nov 2026,
// docs/http-endpoints.md "Bukti status dan presence online"); jendela online server 120 dtk.
// Aktif secara default di semua halaman KampungSebelah; bisa dimatikan dari popup (ks_presence_toa_enabled=false).
// Fetch dijalankan dari halaman game (same-origin, cookie sesi), jadi header browser asli ikut terkirim.

export const STORAGE_ENABLED = "ks_presence_toa_enabled";
export const STORAGE_LAST = "ks_presence_toa_last";
export const PRESENCE_URL = "/api/chat?toa=0";
export const PING_MS = 45000; // < 120 dtk jendela online, sisakan ruang bila tab di-throttle
const JITTER_MS = 8000;
export const SHARED_SKIP_MS = 35000; // tab lain baru ping -> tab ini tidak perlu ikut
export const BACKOFF_MS = 5 * 60 * 1000; // belum login / ditolak -> jeda

type StorageChanges = Record<string, { newValue?: unknown } | undefined>;

export interface PresenceDeps {
  storageGet(keys: string[]): Promise<Record<string, unknown>>;
  storageSet(items: Record<string, unknown>): void;
  /** Daftarkan pendengar perubahan storage; mengembalikan pelepasnya. */
  onStorageChanged(fn: (changes: StorageChanges, area: string) => void): () => void;
  fetchStatus(url: string): Promise<number>;
  now(): number;
  random(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** Nilai tersimpan "aktif": hanya `false` eksplisit yang mematikan (bawaan aktif). */
export const isPresenceEnabled = (value: unknown): boolean => value !== false;

/**
 * Pinger presence: ping awal 3–6 dtk setelah mulai, lalu tiap 45–53 dtk. Tab lain yang baru ping
 * (< 35 dtk, lewat chrome.storage.local) membuat ping dilewati; 401/403 menjeda 5 menit.
 */
export function createPresence(deps: PresenceDeps) {
  let enabled = true;
  let backoffUntil = 0;
  let timer: unknown = null;
  let initialTimer: unknown = null;
  let stopped = false;
  let removeStorageListener: () => void = () => {};

  async function ping(): Promise<void> {
    if (stopped || !enabled || deps.now() < backoffUntil) return;
    const res = await deps.storageGet([STORAGE_LAST]);
    const now = deps.now();
    if (now - (Number(res[STORAGE_LAST]) || 0) < SHARED_SKIP_MS) return;
    deps.storageSet({ [STORAGE_LAST]: now });
    try {
      const status = await deps.fetchStatus(PRESENCE_URL);
      if (status === 401 || status === 403) backoffUntil = deps.now() + BACKOFF_MS;
    } catch { /* jaringan putus: coba lagi siklus berikutnya */ }
  }

  function schedule(): void {
    if (stopped) return;
    if (timer !== null) deps.clearTimeout(timer);
    timer = deps.setTimeout(async () => {
      await ping();
      schedule();
    }, PING_MS + Math.floor(deps.random() * JITTER_MS));
  }

  function start(): void {
    deps.storageGet([STORAGE_ENABLED]).then((res) => {
      if (stopped) return;
      enabled = isPresenceEnabled(res[STORAGE_ENABLED]);
      initialTimer = deps.setTimeout(() => { void ping(); }, 3000 + Math.floor(deps.random() * 3000));
      schedule();
    });
    removeStorageListener = deps.onStorageChanged((changes, area) => {
      const change = changes[STORAGE_ENABLED];
      if (area !== "local" || !change) return;
      enabled = isPresenceEnabled(change.newValue);
      if (enabled) {
        backoffUntil = 0;
        void ping();
      }
    });
  }

  function stop(): void {
    stopped = true;
    if (timer !== null) deps.clearTimeout(timer);
    if (initialTimer !== null) deps.clearTimeout(initialTimer);
    timer = initialTimer = null;
    removeStorageListener();
  }

  return { start, stop, ping, get enabled(): boolean { return enabled; } };
}

declare global {
  interface Window { __ksPresenceToa?: boolean }
}

/** Mulai presence sekali per halaman; stop() melepas timer & listener storage. */
export function start(): () => void {
  if (window.__ksPresenceToa) return () => {};
  window.__ksPresenceToa = true;
  const presence = createPresence({
    storageGet: (keys) => new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (res) => resolve(res || {}));
      } catch {
        resolve({});
      }
    }),
    storageSet: (items) => {
      try { void chrome.storage.local.set(items); } catch { /* extension di-reload */ }
    },
    onStorageChanged: (fn) => {
      try {
        chrome.storage.onChanged.addListener(fn);
        return () => { try { chrome.storage.onChanged.removeListener(fn); } catch { /* konteks hilang */ } };
      } catch {
        return () => {}; // tidak ada storage API
      }
    },
    fetchStatus: async (url) => (await fetch(url, { credentials: "same-origin", cache: "no-store" })).status,
    now: () => Date.now(),
    random: () => Math.random(),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
  });
  presence.start();
  return () => {
    presence.stop();
    window.__ksPresenceToa = false;
  };
}
