const protectionKey = "ks_mancing_protected_tabs";
let pendingUpdate = Promise.resolve();

function setMancingProtection(tabId, active, restoreTab = true) {
  // Serialize changes so stopping one tab cannot release another tab's wake lock.
  const update = pendingUpdate.then(async () => {
    const { [protectionKey]: protectedTabs = {} } = await chrome.storage.session.get(protectionKey);
    const hasProtection = Object.hasOwn(protectedTabs, tabId);

    if (active) {
      if (!hasProtection) {
        const tab = await chrome.tabs.get(tabId);
        protectedTabs[tabId] = tab.autoDiscardable;
        await chrome.storage.session.set({ [protectionKey]: protectedTabs });
      }
      chrome.power.requestKeepAwake("display");
      await chrome.tabs.update(tabId, { autoDiscardable: false });
    } else if (hasProtection) {
      if (restoreTab) {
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
  const tabId = sender.tab?.id;
  if (message?.type !== "ks_mancing_protection" || typeof message.active !== "boolean" ||
      !Number.isInteger(tabId) || sender.frameId !== 0) return;
  if (message.active && !/^https:\/\/(?:www\.)?kampungsebelah\.com\/mancing/.test(sender.url || "")) return;

  setMancingProtection(tabId, message.active).then(() => sendResponse(true), () => sendResponse(false));
  return true;
});

chrome.tabs.onRemoved.addListener((tabId) => setMancingProtection(tabId, false, false));
chrome.tabs.onReplaced.addListener((_newTabId, oldTabId) => setMancingProtection(oldTabId, false, false));
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status === "loading" || change.discarded) return setMancingProtection(tabId, false);
});
