const protectionKey = "ks_mancing_protected_tabs";
let pendingUpdate = Promise.resolve();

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

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "ks_mancing_lobby_req") {
    const url = String(message.url || "");
    if (!/^https?:\/\/[^/]+\/api\/mancing-lobby/.test(url)) {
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
