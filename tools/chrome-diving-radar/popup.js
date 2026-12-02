// Switch baris HUD/presence. defaultOn: kunci belum ada di storage dianggap aktif.
function bindSwitch(id, key, { defaultOn = false, on = "Tampil", off = "Sembunyi" } = {}) {
  const el = document.getElementById(id);
  if (!el || !chrome.storage?.local) return;
  const read = (res) => (defaultOn ? res?.[key] !== false : Boolean(res?.[key]));
  const render = (value) => {
    el.setAttribute("aria-checked", String(value));
    const state = el.querySelector(".state");
    if (state) state.textContent = value ? on : off;
  };
  chrome.storage.local.get([key], (res) => render(read(res)));
  el.onclick = () => {
    chrome.storage.local.get([key], (res) => {
      const next = !read(res);
      chrome.storage.local.set({ [key]: next }, () => render(next));
    });
  };
}

// Tetap Online: presence.js polling GET /api/chat?toa=0 di semua fitur (default aktif).
bindSwitch("btn-toggle-presence", "ks_presence_toa_enabled", { defaultOn: true, on: "Aktif", off: "Mati" });
bindSwitch("btn-toggle-kerja-hud", "ks_kerja_hud_visible");
bindSwitch("btn-toggle-minigame-hud", "ks_minigame_hud_visible");
bindSwitch("btn-toggle-kebutuhan-hud", "ks_kebutuhan_hud_visible");
bindSwitch("btn-toggle-ojol-hud", "ks_ojol_hud_visible");
// Asisten Airsoft: HUD tampil secara default di /airsoft.
bindSwitch("btn-toggle-airsoft-hud", "ks_airsoft_hud_visible", { defaultOn: true });

const versionEl = document.getElementById("popup-version");
if (versionEl && chrome.runtime?.getManifest) versionEl.textContent = `v${chrome.runtime.getManifest().version}`;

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

const btnOpenAirsoft = document.getElementById("btn-open-airsoft");
if (btnOpenAirsoft) {
  btnOpenAirsoft.onclick = () => {
    chrome.tabs.create({ url: "https://www.kampungsebelah.com/airsoft" });
  };
}

const POPUP_TABS = ["quick", "panels"];
function switchPopupTab(tabId) {
  if (!POPUP_TABS.includes(tabId)) return;
  try { localStorage.setItem("ks_popup_active_tab", tabId); } catch (_) {}
  for (const id of POPUP_TABS) {
    const btn = document.getElementById(`popup-tab-${id}`);
    const panel = document.getElementById(`popup-panel-${id}`);
    const active = id === tabId;
    if (btn) btn.setAttribute("aria-selected", String(active));
    if (btn) btn.tabIndex = active ? 0 : -1;
    if (panel) panel.hidden = !active;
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
