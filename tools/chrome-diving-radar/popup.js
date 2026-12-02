// Tetap Online: presence.js polling GET /api/chat?toa=0 di semua fitur (default aktif; kunci belum ada = aktif).
const btnTogglePresence = document.getElementById("btn-toggle-presence");
function renderPresenceToggle(enabled) {
  if (!btnTogglePresence) return;
  btnTogglePresence.textContent = enabled
    ? "🟢 Tetap Online (toa): Aktif (Klik untuk Matikan)"
    : "⚪ Tetap Online (toa): Mati (Klik untuk Aktifkan)";
  btnTogglePresence.style.background = enabled ? "#16a34a" : "#334155";
}

if (chrome.storage?.local) {
  chrome.storage.local.get(["ks_presence_toa_enabled"], (res) => {
    renderPresenceToggle(res?.ks_presence_toa_enabled !== false);
  });
}

if (btnTogglePresence) {
  btnTogglePresence.onclick = () => {
    chrome.storage.local.get(["ks_presence_toa_enabled"], (res) => {
      const next = res?.ks_presence_toa_enabled === false;
      chrome.storage.local.set({ ks_presence_toa_enabled: next }, () => {
        renderPresenceToggle(next);
      });
    });
  };
}

const btnToggleKerja = document.getElementById("btn-toggle-kerja-hud");
function renderKerjaToggle(visible) {
  if (!btnToggleKerja) return;
  btnToggleKerja.textContent = visible
    ? "🏢 Panel Auto-Kerja: Tampil (Klik untuk Hide)"
    : "🏢 Panel Auto-Kerja: Tersembunyi (Klik untuk Open)";
  btnToggleKerja.style.background = visible ? "#16a34a" : "#334155";
}

if (chrome.storage?.local) {
  chrome.storage.local.get(["ks_kerja_hud_visible"], (res) => {
    renderKerjaToggle(Boolean(res?.ks_kerja_hud_visible));
  });
}

if (btnToggleKerja) {
  btnToggleKerja.onclick = () => {
    chrome.storage.local.get(["ks_kerja_hud_visible"], (res) => {
      const next = !res?.ks_kerja_hud_visible;
      chrome.storage.local.set({ ks_kerja_hud_visible: next }, () => {
        renderKerjaToggle(next);
      });
    });
  };
}

const btnToggleMg = document.getElementById("btn-toggle-minigame-hud");
function renderMgToggle(visible) {
  if (!btnToggleMg) return;
  btnToggleMg.textContent = visible
    ? "🎮 Panel Auto-Farm Minigame: Tampil (Klik untuk Hide)"
    : "🎮 Panel Auto-Farm Minigame: Tersembunyi (Klik untuk Open)";
  btnToggleMg.style.background = visible ? "#0284c7" : "#334155";
}

if (chrome.storage?.local) {
  chrome.storage.local.get(["ks_minigame_hud_visible"], (res) => {
    renderMgToggle(Boolean(res?.ks_minigame_hud_visible));
  });
}

if (btnToggleMg) {
  btnToggleMg.onclick = () => {
    chrome.storage.local.get(["ks_minigame_hud_visible"], (res) => {
      const next = !res?.ks_minigame_hud_visible;
      chrome.storage.local.set({ ks_minigame_hud_visible: next }, () => {
        renderMgToggle(next);
      });
    });
  };
}

const btnToggleKeb = document.getElementById("btn-toggle-kebutuhan-hud");
function renderKebToggle(visible) {
  if (!btnToggleKeb) return;
  btnToggleKeb.textContent = visible
    ? "🧼 Panel Auto-Kebutuhan: Tampil (Klik untuk Hide)"
    : "🧼 Panel Auto-Kebutuhan: Tersembunyi (Klik untuk Open)";
  btnToggleKeb.style.background = visible ? "#059669" : "#334155";
}

if (chrome.storage?.local) {
  chrome.storage.local.get(["ks_kebutuhan_hud_visible"], (res) => {
    renderKebToggle(Boolean(res?.ks_kebutuhan_hud_visible));
  });
}

if (btnToggleKeb) {
  btnToggleKeb.onclick = () => {
    chrome.storage.local.get(["ks_kebutuhan_hud_visible"], (res) => {
      const next = !res?.ks_kebutuhan_hud_visible;
      chrome.storage.local.set({ ks_kebutuhan_hud_visible: next }, () => {
        renderKebToggle(next);
      });
    });
  };
}

const btnToggleOjol = document.getElementById("btn-toggle-ojol-hud");
function renderOjolToggle(visible) {
  if (!btnToggleOjol) return;
  btnToggleOjol.textContent = visible
    ? "🚗 Panel Auto-Ojol: Tampil (Klik untuk Hide)"
    : "🚗 Panel Auto-Ojol: Tersembunyi (Klik untuk Open)";
  btnToggleOjol.style.background = visible ? "#0284c7" : "#334155";
}

if (chrome.storage?.local) {
  chrome.storage.local.get(["ks_ojol_hud_visible"], (res) => {
    renderOjolToggle(Boolean(res?.ks_ojol_hud_visible));
  });
}

if (btnToggleOjol) {
  btnToggleOjol.onclick = () => {
    chrome.storage.local.get(["ks_ojol_hud_visible"], (res) => {
      const next = !res?.ks_ojol_hud_visible;
      chrome.storage.local.set({ ks_ojol_hud_visible: next }, () => {
        renderOjolToggle(next);
      });
    });
  };
}

document.getElementById("btn-open-ojol").onclick = () => {
  if (chrome.storage?.local) {
    chrome.storage.local.set({ ks_ojol_hud_visible: true });
  }
  chrome.tabs.create({ url: "https://www.kampungsebelah.com/?narik=1" });
};

document.getElementById("btn-open-diving").onclick = () => {
  chrome.tabs.create({ url: "https://www.kampungsebelah.com/diving" });
};

document.getElementById("btn-open-mancing").onclick = () => {
  chrome.tabs.create({ url: "https://www.kampungsebelah.com/mancing" });
};

const btnOpenMancingMini = document.getElementById("btn-open-mancing-mini");
if (btnOpenMancingMini) {
  btnOpenMancingMini.onclick = async () => {
    const [existing] = await chrome.tabs.query({
      windowType: "popup",
      url: ["https://www.kampungsebelah.com/mancing*", "https://kampungsebelah.com/mancing*"]
    });
    if (existing) {
      const miniWindow = await chrome.windows.get(existing.windowId);
      await chrome.tabs.update(existing.id, { active: true });
      await chrome.windows.update(miniWindow.id, miniWindow.state === "minimized"
        ? { state: "normal", focused: true }
        : { focused: true });
      return;
    }
    await chrome.windows.create({
      url: "https://www.kampungsebelah.com/mancing",
      type: "popup",
      width: 460,
      height: 680,
      focused: true
    });
  };
}

document.getElementById("btn-open-tpu").onclick = () => {
  chrome.tabs.create({ url: "https://www.kampungsebelah.com/?tpu=1" });
};

document.getElementById("btn-open-berburu").onclick = () => {
  chrome.tabs.create({ url: "https://www.kampungsebelah.com/berburu" });
};

const DEFAULT_FUTSAL_SETTINGS = {
  mode: "solo",
  perTim: 4,
  tingkat: "sulit",
  autoStart: true
};

const futsalModeEl = document.getElementById("futsal-mode");
const futsalPerTimEl = document.getElementById("futsal-pertim");
const futsalTingkatEl = document.getElementById("futsal-tingkat");
const futsalAutoStartEl = document.getElementById("futsal-autostart");

function readFutsalSettingsFromUi() {
  return {
    mode: futsalModeEl?.value || DEFAULT_FUTSAL_SETTINGS.mode,
    perTim: Number(futsalPerTimEl?.value || DEFAULT_FUTSAL_SETTINGS.perTim),
    tingkat: futsalTingkatEl?.value || DEFAULT_FUTSAL_SETTINGS.tingkat,
    autoStart: futsalAutoStartEl ? Boolean(futsalAutoStartEl.checked) : DEFAULT_FUTSAL_SETTINGS.autoStart
  };
}

function saveFutsalSettings(cb) {
  const next = readFutsalSettingsFromUi();
  if (chrome.storage?.local) {
    chrome.storage.local.set({ ks_futsal_settings: next }, () => cb && cb(next));
  } else if (cb) {
    cb(next);
  }
}

if (chrome.storage?.local) {
  chrome.storage.local.get(["ks_futsal_settings"], (res) => {
    const s = { ...DEFAULT_FUTSAL_SETTINGS, ...(res?.ks_futsal_settings || {}) };
    if (futsalModeEl) futsalModeEl.value = s.mode;
    if (futsalPerTimEl) futsalPerTimEl.value = String(s.perTim);
    if (futsalTingkatEl) futsalTingkatEl.value = s.tingkat;
    if (futsalAutoStartEl) futsalAutoStartEl.checked = Boolean(s.autoStart);
  });
}

[futsalModeEl, futsalPerTimEl, futsalTingkatEl, futsalAutoStartEl].forEach((el) => {
  if (el) el.addEventListener("change", () => saveFutsalSettings());
});

const btnOpenFutsal = document.getElementById("btn-open-futsal");
if (btnOpenFutsal) {
  btnOpenFutsal.onclick = () => {
    saveFutsalSettings(() => {
      chrome.tabs.create({ url: "https://www.kampungsebelah.com/" });
    });
  };
}

const btnOpenFutsalLatihan = document.getElementById("btn-open-futsal-latihan");
if (btnOpenFutsalLatihan) {
  btnOpenFutsalLatihan.onclick = () => {
    saveFutsalSettings((settings) => {
      const patterns = ["https://www.kampungsebelah.com/*", "https://kampungsebelah.com/*"];
      chrome.tabs.query({ url: patterns }, (tabs) => {
        const list = Array.isArray(tabs) ? tabs : [];
        const target = list.find((t) => t.active) || list[0];
        if (target && target.id != null) {
          chrome.tabs.update(target.id, { active: true }, () => {
            chrome.tabs.sendMessage(target.id, { type: "KS_OPEN_FUTSAL_LATIHAN", settings }, () => {
              void chrome.runtime?.lastError;
              window.close();
            });
          });
        } else {
          chrome.tabs.create({ url: "https://www.kampungsebelah.com/?futsal_latihan=1" });
        }
      });
    });
  };
}

// Asisten Airsoft: HUD tampil secara default di /airsoft (kunci belum ada = tampil).
const btnToggleAirsoft = document.getElementById("btn-toggle-airsoft-hud");
function renderAirsoftToggle(visible) {
  if (!btnToggleAirsoft) return;
  btnToggleAirsoft.textContent = visible
    ? "🥽 Panel Asisten Airsoft: Tampil (Klik untuk Hide)"
    : "🥽 Panel Asisten Airsoft: Tersembunyi (Klik untuk Open)";
  btnToggleAirsoft.style.background = visible ? "#b91c1c" : "#334155";
}

if (chrome.storage?.local) {
  chrome.storage.local.get(["ks_airsoft_hud_visible"], (res) => {
    renderAirsoftToggle(res?.ks_airsoft_hud_visible !== false);
  });
}

if (btnToggleAirsoft) {
  btnToggleAirsoft.onclick = () => {
    chrome.storage.local.get(["ks_airsoft_hud_visible"], (res) => {
      const next = res?.ks_airsoft_hud_visible === false;
      chrome.storage.local.set({ ks_airsoft_hud_visible: next }, () => {
        renderAirsoftToggle(next);
      });
    });
  };
}

const btnOpenAirsoft = document.getElementById("btn-open-airsoft");
if (btnOpenAirsoft) {
  btnOpenAirsoft.onclick = () => {
    chrome.tabs.create({ url: "https://www.kampungsebelah.com/airsoft" });
  };
}

const POPUP_TABS = ["quick", "panels", "info"];
function switchPopupTab(tabId) {
  if (!POPUP_TABS.includes(tabId)) return;
  try { localStorage.setItem("ks_popup_active_tab", tabId); } catch (_) {}
  for (const id of POPUP_TABS) {
    const btn = document.getElementById(`popup-tab-${id}`);
    const panel = document.getElementById(`popup-panel-${id}`);
    const active = id === tabId;
    if (btn) btn.setAttribute("aria-selected", String(active));
    if (panel) panel.style.display = active ? "block" : "none";
  }
}
for (const id of POPUP_TABS) {
  const btn = document.getElementById(`popup-tab-${id}`);
  if (btn) btn.onclick = () => switchPopupTab(id);
}
try {
  const savedPopupTab = localStorage.getItem("ks_popup_active_tab");
  if (savedPopupTab && POPUP_TABS.includes(savedPopupTab)) switchPopupTab(savedPopupTab);
} catch (_) {}
