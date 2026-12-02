// KampungSebelah - Presence Online (polling toa) untuk semua fitur extension
// GET /api/chat?toa=0 adalah endpoint yang memperbarui lastOnlineAt akun (verifikasi live 26 Nov 2026,
// docs/http-endpoints.md "Bukti status dan presence online"); jendela online server 120 dtk.
// Aktif secara default di semua halaman KampungSebelah; bisa dimatikan dari popup (ks_presence_toa_enabled=false).
// Fetch dijalankan dari halaman game (same-origin, cookie sesi), jadi header browser asli ikut terkirim.

export function start() {
  if (window.__ksPresenceToa) return;
  window.__ksPresenceToa = true;

  const STORAGE_ENABLED = "ks_presence_toa_enabled";
  const STORAGE_LAST = "ks_presence_toa_last";
  const PING_MS = 45000;            // < 120 dtk jendela online, sisakan ruang bila tab di-throttle
  const JITTER_MS = 8000;
  const SHARED_SKIP_MS = 35000;     // tab lain baru ping -> tab ini tidak perlu ikut
  const BACKOFF_MS = 5 * 60 * 1000; // belum login / ditolak -> jeda

  const state = { enabled: true, backoffUntil: 0, timer: null };

  function storageGet(keys) {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(keys, (res) => resolve(res || {}));
      } catch (_) {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    try {
      chrome.storage.local.set(obj);
    } catch (_) { /* extension di-reload */ }
  }

  async function ping() {
    if (!state.enabled || Date.now() < state.backoffUntil) return;
    const res = await storageGet([STORAGE_LAST]);
    const now = Date.now();
    if (now - (Number(res[STORAGE_LAST]) || 0) < SHARED_SKIP_MS) return;
    storageSet({ [STORAGE_LAST]: now });
    try {
      const r = await fetch("/api/chat?toa=0", { credentials: "same-origin", cache: "no-store" });
      if (r.status === 401 || r.status === 403) state.backoffUntil = Date.now() + BACKOFF_MS;
    } catch (_) { /* jaringan putus: coba lagi siklus berikutnya */ }
  }

  function schedule() {
    clearTimeout(state.timer);
    state.timer = setTimeout(async () => {
      await ping();
      schedule();
    }, PING_MS + Math.floor(Math.random() * JITTER_MS));
  }

  storageGet([STORAGE_ENABLED]).then((res) => {
    state.enabled = res[STORAGE_ENABLED] !== false;
    setTimeout(ping, 3000 + Math.floor(Math.random() * 3000));
    schedule();
  });

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[STORAGE_ENABLED]) return;
      state.enabled = changes[STORAGE_ENABLED].newValue !== false;
      if (state.enabled) {
        state.backoffUntil = 0;
        ping();
      }
    });
  } catch (_) { /* tidak ada storage API */ }
}
