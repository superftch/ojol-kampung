// Bagian service worker untuk mancing: proteksi tab (Anti Sleep/Anti Reload), proxy REST lobby
// terbatas, dan WebSocket lobby lewat Port.
import {
  parseLobbyPortRequest,
  type LobbyPortEvent,
  type LobbyResponse,
  type ProtectionStatus
} from "../../core/messaging/contract.ts";
import type { Handler } from "../../core/messaging/router.ts";
import { GAME_ORIGIN_RE, serverFetch } from "../../core/net.ts";

const PROTECTED_TABS_KEY = "ks_mancing_protected_tabs";
const MANCING_PAGE_RE = /^https:\/\/(?:www\.)?kampungsebelah\.com\/mancing/;
const LOBBY_REQUEST_TIMEOUT_MS = 10000;
const LOBBY_RETRY_BUDGET_MS = 6000;
const LOBBY_WS_PATH_RE = /^\/api\/mancing-lobby\/ws\/[A-Z0-9]{1,16}$/;
const LOBBY_WS_KEEPALIVE_MS = 20000;

/** tabId -> nilai asli autoDiscardable (null bila tidak terbaca). */
type ProtectedTabs = Record<string, boolean | null>;

// ---------------------------------------------------------------------------
// Proteksi tab
// ---------------------------------------------------------------------------
// Status disimpan di chrome.storage.session agar bertahan saat service worker dimatikan.
// Perubahan diserialkan supaya menghentikan satu tab tidak melepas wake lock tab lain.
let pendingUpdate: Promise<unknown> = Promise.resolve();

async function readProtectedTabs(): Promise<ProtectedTabs> {
  const stored: Record<string, unknown> = await chrome.storage.session.get(PROTECTED_TABS_KEY);
  const value = stored[PROTECTED_TABS_KEY];
  const tabs: ProtectedTabs = {};
  if (typeof value !== "object" || value === null) return tabs;
  for (const [tabId, original] of Object.entries(value)) {
    if (/^\d+$/.test(tabId) && (typeof original === "boolean" || original === null)) tabs[tabId] = original;
  }
  return tabs;
}

export function setMancingProtection(tabId: number, active: boolean, restoreTab = true): Promise<ProtectionStatus | undefined> {
  const update = pendingUpdate.then(async (): Promise<ProtectionStatus | undefined> => {
    const protectedTabs = await readProtectedTabs();
    const key = String(tabId);
    const hasProtection = Object.hasOwn(protectedTabs, key);

    if (active) {
      if (typeof protectedTabs[key] !== "boolean") {
        const tab = await chrome.tabs.get(tabId).catch((error: unknown) => {
          console.warn("[AutoMancing] Gagal membaca pengaturan tab:", error);
          return undefined;
        });
        protectedTabs[key] = tab?.autoDiscardable ?? null;
        await chrome.storage.session.set({ [PROTECTED_TABS_KEY]: protectedTabs });
      }

      const status: ProtectionStatus = { antiSleep: false, antiReload: false };
      try {
        // Chrome tidak menyediakan cara memastikan wake lock sistem operasi benar-benar aktif.
        chrome.power.requestKeepAwake("display");
        status.antiSleep = true;
      } catch (error) {
        console.warn("[AutoMancing] Gagal meminta Anti Sleep:", error);
      }

      if (typeof protectedTabs[key] === "boolean") {
        const tab = await chrome.tabs.update(tabId, { autoDiscardable: false }).catch((error: unknown) => {
          console.warn("[AutoMancing] Gagal mengaktifkan Anti Reload:", error);
          return undefined;
        });
        status.antiReload = tab?.autoDiscardable === false;
      }
      return status;
    }

    if (!hasProtection) return undefined;
    const original = protectedTabs[key];
    if (restoreTab && typeof original === "boolean") {
      await chrome.tabs.update(tabId, { autoDiscardable: original }).catch((error: unknown) => {
        console.warn("[AutoMancing] Tidak bisa memulihkan pengaturan tab:", error);
      });
    }
    delete protectedTabs[key];
    await chrome.storage.session.set({ [PROTECTED_TABS_KEY]: protectedTabs });
    if (Object.keys(protectedTabs).length === 0) chrome.power.releaseKeepAwake();
    return undefined;
  });
  pendingUpdate = update.catch((error: unknown) => console.warn("[AutoMancing] Gagal mengatur proteksi tab:", error));
  return update;
}

export const mancingProtectionHandler: Handler<"ks_mancing_protection"> = {
  accepts(request, sender) {
    if (!Number.isInteger(sender.tab?.id) || sender.frameId !== 0) return false;
    // Mengaktifkan hanya dari /mancing; mematikan boleh dari halaman mana pun (mis. setelah pindah rute).
    return !request.active || MANCING_PAGE_RE.test(sender.url ?? "");
  },
  handle: (request, sender) =>
    setMancingProtection(sender.tab?.id ?? -1, request.active).then((status) => status ?? null)
};

/** Lepas proteksi saat tab ditutup, diganti, dimuat ulang, atau dibuang dari memori. */
// Listener mengembalikan promise (diabaikan Chrome) agar pemanggil/tes bisa menunggu selesai.
export function registerTabLifecycleListeners(): void {
  chrome.tabs.onRemoved.addListener((tabId) => setMancingProtection(tabId, false, false));
  chrome.tabs.onReplaced.addListener((_newTabId, oldTabId) => setMancingProtection(oldTabId, false, false));
  chrome.tabs.onUpdated.addListener((tabId, change) =>
    change.status === "loading" || change.discarded ? setMancingProtection(tabId, false) : undefined);
}

// ---------------------------------------------------------------------------
// Lobby
// ---------------------------------------------------------------------------
/** Server lobby yang diizinkan: halaman tidak bisa mengarahkan proxy ke host lain. */
export function isAllowedLobbyUrl(raw: string, protocols: readonly string[]): boolean {
  let url: URL;
  try { url = new URL(raw); } catch { return false; }
  if (!protocols.includes(url.protocol) || !url.pathname.startsWith("/api/mancing-lobby")) return false;
  if (url.hostname === "ojol.jnck.pl") return url.protocol === "https:" || url.protocol === "wss:";
  return url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

export const lobbyRequestHandler: Handler<"ks_mancing_lobby_req"> = {
  accepts: (_request, sender) => sender.id === chrome.runtime.id && GAME_ORIGIN_RE.test(sender.url ?? ""),
  rejected: { ok: false, status: 403, error: "Sender not allowed" },
  handle(request): LobbyResponse | Promise<LobbyResponse> {
    if (!isAllowedLobbyUrl(request.url, ["https:", "http:"])) {
      return { ok: false, status: 400, error: "Invalid lobby URL" };
    }
    const method = request.method === "POST" ? "POST" : "GET";
    const init: RequestInit = { method, headers: { "content-type": "application/json" } };
    if (method === "POST" && request.body !== undefined) {
      init.body = typeof request.body === "string" ? request.body : JSON.stringify(request.body);
    }
    // Budget pendek: controller lobby sudah polling ulang sendiri tiap beberapa detik.
    return serverFetch(request.url, init, { timeoutMs: LOBBY_REQUEST_TIMEOUT_MS, budgetMs: LOBBY_RETRY_BUDGET_MS })
      .then(async (res): Promise<LobbyResponse> => ({ ok: res.ok, status: res.status, data: await res.json().catch(() => null) }))
      .catch((error: unknown): LobbyResponse => ({
        ok: false,
        status: 0,
        error: error instanceof Error ? error.message : "Couldn't connect to the server"
      }));
  }
};

/**
 * Realtime lobby: content script membuka Port, background memegang WebSocket ke server lobby
 * (CSP halaman game bisa memblokir koneksi lintas origin). Port putus => WebSocket ditutup dan
 * content script kembali ke polling REST. Aktivitas WebSocket menjaga service worker tetap hidup
 * (Chrome 116+), jadi keep-alive hanya berlangsung selama lobby terbuka.
 */
export function handleLobbyPort(port: chrome.runtime.Port): void {
  if (port.sender?.frameId !== 0 || !GAME_ORIGIN_RE.test(port.sender.url ?? "")) {
    port.disconnect();
    return;
  }
  let ws: WebSocket | null = null;
  let keepalive: ReturnType<typeof setInterval> | null = null;
  const post = (event: LobbyPortEvent) => {
    try { port.postMessage(event); } catch { /* Port sudah putus */ }
  };
  const stopKeepalive = () => {
    if (keepalive) clearInterval(keepalive);
    keepalive = null;
  };
  const closeWs = () => {
    stopKeepalive();
    const old = ws;
    ws = null;
    try { old?.close(); } catch { /* sudah tertutup */ }
  };

  const open = (url: string) => {
    let pathOk = false;
    try { pathOk = LOBBY_WS_PATH_RE.test(new URL(url).pathname); } catch { /* URL rusak */ }
    if (!pathOk || !isAllowedLobbyUrl(url, ["wss:", "ws:"])) {
      post({ type: "ws_close", code: 4400, reason: "URL WebSocket lobby tidak valid" });
      return;
    }
    closeWs();
    let sock: WebSocket;
    try {
      sock = new WebSocket(url);
    } catch (error) {
      post({ type: "ws_close", code: 4000, reason: error instanceof Error ? error.message : "Gagal membuka WebSocket" });
      return;
    }
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      post({ type: "ws_open" });
      // Ping dari background tidak ikut di-throttle seperti timer tab tersembunyi.
      stopKeepalive();
      keepalive = setInterval(() => {
        if (ws !== sock || sock.readyState !== WebSocket.OPEN) return;
        try { sock.send(JSON.stringify({ type: "ping", reqId: "bg" })); } catch { /* ditangani onclose */ }
      }, LOBBY_WS_KEEPALIVE_MS);
    };
    sock.onmessage = (event: MessageEvent) => {
      if (ws !== sock) return;
      let data: unknown;
      try { data = JSON.parse(String(event.data)); } catch { return; }
      post({ type: "ws_message", data });
    };
    sock.onclose = (event: CloseEvent) => {
      if (ws === sock) {
        ws = null;
        stopKeepalive();
      }
      post({ type: "ws_close", code: event.code, reason: event.reason || "" });
    };
    sock.onerror = () => { /* detail ada di onclose */ };
  };

  port.onMessage.addListener((message: unknown) => {
    const request = parseLobbyPortRequest(message);
    if (!request) return;
    if (request.type === "open") open(request.url);
    else if (request.type === "send") {
      if (ws?.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(request.data)); } catch { /* ditangani onclose */ }
      }
    } else closeWs();
  });
  port.onDisconnect.addListener(closeWs);
}
