const protectionKey = "ks_mancing_protected_tabs";
let pendingUpdate = Promise.resolve();

const DIVING_CONFIG_KEY = "ks_diving_ota_config";
const DIVING_CONFIG_URL = "https://ojol.jnck.pl/api/extension/config/diving";
const DIVING_TRACK_OPEN_URL = "https://ojol.jnck.pl/api/extension/diving/shell-open";
const DIVING_TRACK_STATS_URL = "https://ojol.jnck.pl/api/extension/diving/stats";
const DIVING_CONFIG_TTL = 5 * 60 * 1000;
let divingConfigRequest = null;

function validDivingConfig(config) {
  return config?.schemaVersion === 1 && Number.isInteger(config.shellCount)
    && config.shellCount > 0 && config.shellCount <= 256
    && (config.skipShells === undefined || (Array.isArray(config.skipShells)
      && config.skipShells.length <= 256 && config.skipShells.every(k => k
        && typeof k.hari === "string" && /^\d{4}-\d{2}-\d{2}$/.test(k.hari)
        && Number.isInteger(k.i) && k.i >= 0 && [k.x, k.z, k.d].every(Number.isFinite))));
}

async function refreshDivingConfig() {
  let cached;
  try {
    ({ [DIVING_CONFIG_KEY]: cached } = await chrome.storage.local.get(DIVING_CONFIG_KEY));
  } catch (_) {}
  const fallback = validDivingConfig(cached?.config) ? cached.config : null;
  const age = Date.now() - cached?.fetchedAt;
  if (fallback && age >= 0 && age < DIVING_CONFIG_TTL) return fallback;

  try {
    const response = await fetch(DIVING_CONFIG_URL, {
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(4000)
    });
    if (!response.ok) return fallback;
    const data = await response.json();
    if (!validDivingConfig(data)) return fallback;
    const config = { schemaVersion: 1, shellCount: data.shellCount };
    if (data.skipShells) config.skipShells = data.skipShells.map(({ hari, i, x, z, d }) => ({ hari, i, x, z, d }));
    await chrome.storage.local.set({ [DIVING_CONFIG_KEY]: { config, fetchedAt: Date.now() } }).catch(() => {});
    return config;
  } catch (_) {
    return fallback;
  }
}

function setMancingProtection(tabId, active, restoreTab = true) {
  // Serialize changes so stopping one tab cannot release another tab's wake lock.
  const update = pendingUpdate.then(async () => {
    const { [protectionKey]: protectedTabs = {} } = await chrome.storage.session.get(protectionKey);
    const hasProtection = Object.hasOwn(protectedTabs, tabId);

    if (active) {
      if (typeof protectedTabs[tabId] !== "boolean") {
        const tab = await chrome.tabs.get(tabId).catch((error) => {
          console.warn("[AutoMancing] Gagal membaca pengaturan tab:", error);
        });
        protectedTabs[tabId] = tab?.autoDiscardable ?? null;
        await chrome.storage.session.set({ [protectionKey]: protectedTabs });
      }

      const status = { antiSleep: false, antiReload: false };
      try {
        // Chrome exposes no way to confirm the operating system's wake lock.
        chrome.power.requestKeepAwake("display");
        status.antiSleep = true;
      } catch (error) {
        console.warn("[AutoMancing] Gagal meminta Anti Sleep:", error);
      }

      if (typeof protectedTabs[tabId] === "boolean") {
        const tab = await chrome.tabs.update(tabId, { autoDiscardable: false }).catch((error) => {
          console.warn("[AutoMancing] Gagal mengaktifkan Anti Reload:", error);
        });
        status.antiReload = tab?.autoDiscardable === false;
      }
      return status;
    } else if (hasProtection) {
      if (restoreTab && typeof protectedTabs[tabId] === "boolean") {
        await chrome.tabs.update(tabId, { autoDiscardable: protectedTabs[tabId] }).catch((error) => {
          console.warn("[AutoMancing] Tidak bisa memulihkan pengaturan tab:", error);
        });
      }
      delete protectedTabs[tabId];
      await chrome.storage.session.set({ [protectionKey]: protectedTabs });
      if (Object.keys(protectedTabs).length === 0) chrome.power.releaseKeepAwake();
    }
  });
  pendingUpdate = update.catch((error) => console.warn("[AutoMancing] Gagal mengatur proteksi tab:", error));
  return update;
}

// Server lobby yang diizinkan (sama dengan host_permissions): alamat dari halaman tidak bisa diarahkan ke server lain.
function isAllowedLobbyUrl(raw, protocols) {
  let u;
  try { u = new URL(String(raw || "")); } catch (_) { return false; }
  if (!protocols.includes(u.protocol) || !u.pathname.startsWith("/api/mancing-lobby")) return false;
  if (u.hostname === "ojol.jnck.pl") return u.protocol === "https:" || u.protocol === "wss:";
  return u.hostname === "localhost" || u.hostname === "127.0.0.1";
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "ks_diving_get_config") {
    if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
        !/^https:\/\/(?:www\.)?kampungsebelah\.com\/diving\/?(?:[?#]|$)/.test(sender.url || "")) return;
    if (!divingConfigRequest) {
      divingConfigRequest = refreshDivingConfig().finally(() => { divingConfigRequest = null; });
    }
    divingConfigRequest.then(sendResponse, () => sendResponse(null));
    return true;
  }

  if (message?.type === "ks_diving_track_open") {
    if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
        !/^https:\/\/(?:www\.)?kampungsebelah\.com\/diving\/?(?:[?#]|$)/.test(sender.url || "")) return;
    fetch(DIVING_TRACK_OPEN_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "omit",
      cache: "no-store",
      body: JSON.stringify(message.payload || {}),
      signal: AbortSignal.timeout(4000)
    })
      .then(async (res) => sendResponse(res.ok ? await res.json().catch(() => null) : null))
      .catch(() => sendResponse(null));
    return true;
  }

  if (message?.type === "ks_diving_get_stats") {
    if (sender.id !== chrome.runtime.id || sender.frameId !== 0 ||
        !/^https:\/\/(?:www\.)?kampungsebelah\.com\/diving\/?(?:[?#]|$)/.test(sender.url || "")) return;
    const hari = typeof message.hari === "string" && /^\d{4}-\d{2}-\d{2}$/.test(message.hari)
      ? `?hari=${encodeURIComponent(message.hari)}`
      : "";
    fetch(`${DIVING_TRACK_STATS_URL}${hari}`, {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(4000)
    })
      .then(async (res) => sendResponse(res.ok ? await res.json().catch(() => null) : null))
      .catch(() => sendResponse(null));
    return true;
  }

  if (message?.type === "ks_mancing_lobby_req") {
    const url = String(message.url || "");
    if (sender.id !== chrome.runtime.id || !isAllowedLobbyUrl(url, ["https:", "http:"])) {
      sendResponse({ ok: false, status: 400, error: "URL lobby tidak valid" });
      return false;
    }
    const init = {
      method: message.method === "POST" ? "POST" : "GET",
      headers: { "content-type": "application/json" }
    };
    if (init.method === "POST" && message.body !== undefined) {
      init.body = typeof message.body === "string" ? message.body : JSON.stringify(message.body);
    }
    fetch(url, init)
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        sendResponse({ ok: res.ok, status: res.status, data });
      })
      .catch((err) => {
        sendResponse({ ok: false, status: 0, error: err?.message || "Gagal terhubung ke server" });
      });
    return true;
  }

  const tabId = sender.tab?.id;
  if (message?.type !== "ks_mancing_protection" || typeof message.active !== "boolean" ||
      !Number.isInteger(tabId) || sender.frameId !== 0) return;
  if (message.active && !/^https:\/\/(?:www\.)?kampungsebelah\.com\/mancing/.test(sender.url || "")) return;

  setMancingProtection(tabId, message.active).then(sendResponse, () => sendResponse(null));
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => setMancingProtection(tabId, false, false));
chrome.tabs.onReplaced.addListener((_newTabId, oldTabId) => setMancingProtection(oldTabId, false, false));
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading" || change.discarded) return setMancingProtection(tabId, false);
});

// Realtime lobby mancing: content script membuka Port, background memegang WebSocket ke server lobby
// (halaman game bisa memblokir koneksi lintas origin lewat CSP). Port putus => WebSocket ditutup, dan
// content script kembali ke polling REST. Aktivitas WebSocket/Port menjaga service worker tetap hidup (Chrome 116+).
const LOBBY_WS_PORT = "ks_mancing_lobby_ws";
const LOBBY_WS_PATH_RE = /^\/api\/mancing-lobby\/ws\/[A-Z0-9]{1,16}$/;
const LOBBY_WS_KEEPALIVE_MS = 20000;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== LOBBY_WS_PORT) return;
  if (port.sender?.frameId !== 0) {
    port.disconnect();
    return;
  }
  let ws = null;
  let keepalive = null;
  const post = (msg) => {
    try { port.postMessage(msg); } catch (_) {}
  };
  const closeWs = () => {
    if (keepalive) { clearInterval(keepalive); keepalive = null; }
    if (!ws) return;
    const old = ws;
    ws = null;
    try { old.close(); } catch (_) {}
  };

  port.onMessage.addListener((msg) => {
    if (msg?.type === "open") {
      const url = String(msg.url || "");
      let pathOk = false;
      try { pathOk = LOBBY_WS_PATH_RE.test(new URL(url).pathname); } catch (_) {}
      if (!pathOk || !isAllowedLobbyUrl(url, ["wss:", "ws:"])) {
        post({ type: "ws_close", code: 4400, reason: "URL WebSocket lobby tidak valid" });
        return;
      }
      closeWs();
      let sock;
      try {
        sock = new WebSocket(url);
      } catch (err) {
        post({ type: "ws_close", code: 4000, reason: err?.message || "Gagal membuka WebSocket" });
        return;
      }
      ws = sock;
      sock.onopen = () => {
        if (ws !== sock) return;
        post({ type: "ws_open" });
        // Ping dari background (tidak ikut di-throttle seperti timer tab tersembunyi): menjaga service worker
        // tetap hidup & server menganggap peserta masih tersambung.
        if (keepalive) clearInterval(keepalive);
        keepalive = setInterval(() => {
          if (ws === sock && sock.readyState === WebSocket.OPEN) {
            try { sock.send(JSON.stringify({ type: "ping", reqId: "bg" })); } catch (_) {}
          }
        }, LOBBY_WS_KEEPALIVE_MS);
      };
      sock.onmessage = (ev) => {
        if (ws !== sock) return;
        let data = null;
        try { data = JSON.parse(ev.data); } catch (_) { return; }
        post({ type: "ws_message", data });
      };
      sock.onclose = (ev) => {
        if (ws === sock) {
          ws = null;
          if (keepalive) { clearInterval(keepalive); keepalive = null; }
        }
        post({ type: "ws_close", code: ev.code, reason: ev.reason || "" });
      };
      sock.onerror = () => {};
      return;
    }
    if (msg?.type === "send") {
      if (ws && ws.readyState === WebSocket.OPEN) {
        try { ws.send(JSON.stringify(msg.data ?? {})); } catch (_) {}
      }
      return;
    }
    if (msg?.type === "close") closeWs();
  });
  port.onDisconnect.addListener(closeWs);
});
