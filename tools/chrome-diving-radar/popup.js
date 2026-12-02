const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const KAMPUNG_ORIGINS = ["https://www.kampungsebelah.com", "https://kampungsebelah.com"];
const DAILY_STATUS_CACHE_KEY = "ks_popup_daily_status";

const HOUR_MS = 60 * 60 * 1000;
const TPU_ANGKER_START_MS = 23 * HOUR_MS;
const TPU_ANGKER_END_MS = 3 * HOUR_MS;

function formatDurationHm(remainMs) {
  const totalMinutes = Math.max(1, Math.ceil(remainMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return {
    totalMinutes,
    remainText: hours > 0 ? `${hours}j ${mins}m` : `${mins}m`
  };
}

function formatWibResetCountdown(nowMs = Date.now()) {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const wibMs = safeNow + WIB_OFFSET_MS;
  const msIntoDay = ((wibMs % DAY_MS) + DAY_MS) % DAY_MS;
  const remainMs = DAY_MS - msIntoDay;
  const { totalMinutes, remainText } = formatDurationHm(remainMs);
  return {
    resetLabel: "00:00 WIB",
    remainText,
    totalMinutes,
    text: `Reset 00:00 WIB (${remainText})`
  };
}

function formatTpuAngkerStatus(nowMs = Date.now()) {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const wibMs = safeNow + WIB_OFFSET_MS;
  const msIntoDay = ((wibMs % DAY_MS) + DAY_MS) % DAY_MS;
  const active = msIntoDay >= TPU_ANGKER_START_MS || msIntoDay < TPU_ANGKER_END_MS;
  const remainMs = active
    ? (msIntoDay >= TPU_ANGKER_START_MS ? DAY_MS - msIntoDay + TPU_ANGKER_END_MS : TPU_ANGKER_END_MS - msIntoDay)
    : (TPU_ANGKER_START_MS - msIntoDay);
  const { totalMinutes, remainText } = formatDurationHm(remainMs);
  return {
    active,
    remainText,
    totalMinutes,
    label: active ? `Aktif · sisa ${remainText}` : `Mulai ${remainText}`,
    sub: active
      ? "Jam Angker 23:00–03:00 WIB sedang berlangsung"
      : "Jam Angker: 23:00–03:00 WIB"
  };
}

function parseBerburuStatus(data) {
  if (!data || typeof data !== "object" || !data.kuota || typeof data.kuota !== "object") {
    return null;
  }
  const babiRaw = data.kuota["babi-hutan"];
  const celengRaw = data.kuota.celeng;
  const babiHutan = Number.isFinite(Number(babiRaw)) ? Math.max(0, Number(babiRaw)) : null;
  const celeng = Number.isFinite(Number(celengRaw)) ? Math.max(0, Number(celengRaw)) : null;
  const hariIni = Number.isFinite(Number(data.hariIni)) ? Math.max(0, Number(data.hariIni)) : null;
  const perHari = Number.isFinite(Number(data.perHari)) ? Math.max(0, Number(data.perHari)) : null;
  return { hariIni, perHari, babiHutan, celeng };
}

function parseMutiaraStatus(data) {
  if (!data || typeof data !== "object" || !data.mutiara || typeof data.mutiara !== "object") {
    return null;
  }
  const m = data.mutiara;
  const perHari = Number.isFinite(Number(m.perHari)) ? Math.max(0, Number(m.perHari)) : null;
  const ketemu = Number.isFinite(Number(m.ketemu)) ? Math.max(0, Number(m.ketemu)) : 0;
  if (perHari === null) return null;
  const tersedia = Math.max(0, perHari - ketemu);
  const dipegang = Number.isFinite(Number(m.dipegang)) ? Math.max(0, Number(m.dipegang)) : 0;
  const langkaPerHari = Number.isFinite(Number(m.langka?.perHari)) ? Math.max(0, Number(m.langka.perHari)) : 0;
  const parsedServer = data.serverTime ? Date.parse(data.serverTime) : NaN;
  const serverTimeMs = Number.isFinite(parsedServer) ? parsedServer : null;
  return { tersedia, perHari, ketemu, dipegang, langkaPerHari, serverTimeMs };
}

async function fetchKampungJson(path, fetchFn = typeof fetch === "function" ? fetch.bind(globalThis) : null) {
  if (!fetchFn) return { ok: false, status: 0, authError: false, data: null };
  let lastResult = { ok: false, status: 0, authError: false, data: null };
  for (const origin of KAMPUNG_ORIGINS) {
    try {
      const res = await fetchFn(`${origin}${path}`, { credentials: "include", cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        lastResult = { ok: false, status: res.status, authError: true, data: null };
        continue;
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        return { ok: true, status: res.status, authError: false, data };
      }
      lastResult = { ok: false, status: res.status, authError: false, data };
    } catch (_) {
      lastResult = { ok: false, status: 0, authError: false, data: null };
    }
  }
  return lastResult;
}

function parseMancingStatus(data) {
  if (!data || typeof data !== "object" || (!data.jual && !data.tas)) {
    return null;
  }
  const jualHariIni = Number.isFinite(Number(data.jual?.hariIni)) ? Math.max(0, Number(data.jual.hariIni)) : 0;
  const jualMaks = Number.isFinite(Number(data.jual?.maks)) ? Math.max(0, Number(data.jual.maks)) : 30;
  const tasIkan = Number.isFinite(Number(data.tas?.ikan)) ? Math.max(0, Number(data.tas.ikan)) : 0;
  const tasMaks = Number.isFinite(Number(data.tas?.maks)) ? Math.max(0, Number(data.tas.maks)) : 20;
  return {
    jualHariIni,
    jualMaks,
    sisaJual: Math.max(0, jualMaks - jualHariIni),
    tasIkan,
    tasMaks,
    sisaTas: Math.max(0, tasMaks - tasIkan)
  };
}

function parseOjolStatus(data) {
  if (!data || typeof data !== "object" || (!data.bars && typeof data.mitra !== "boolean" && typeof data.enabled !== "boolean")) {
    return null;
  }
  const bars = data.bars && typeof data.bars === "object" ? data.bars : {};
  const toNum = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : null);
  return {
    mitra: data.mitra === true,
    enabled: data.enabled === true,
    trip: Boolean(data.trip),
    bensin: toNum(bars.bensin),
    kendaraan: toNum(bars.kendaraan),
    kuota: toNum(bars.kuota),
    narikMenit: toNum(data.narikMenit),
    narikMaksMenit: toNum(data.narikMaksMenit)
  };
}

const KEBUTUHAN_LABELS = {
  energi: "Energi",
  lapar: "Lapar",
  haus: "Haus",
  kebersihan: "Kebersihan"
};

function parseKebutuhanStatus(data) {
  if (!data || typeof data !== "object" || (!Array.isArray(data.needs) && typeof data.asleep !== "boolean" && typeof data.energi !== "number")) {
    return null;
  }
  const needs = {};
  if (Array.isArray(data.needs)) {
    for (const row of data.needs) {
      if (row && typeof row.id === "string" && Number.isFinite(Number(row.value))) {
        needs[row.id] = Number(row.value);
      }
    }
  }
  for (const key of Object.keys(KEBUTUHAN_LABELS)) {
    if (typeof needs[key] !== "number" && Number.isFinite(Number(data[key]))) {
      needs[key] = Number(data[key]);
    }
  }
  let minKey = null;
  let minVal = null;
  for (const [key, val] of Object.entries(needs)) {
    if (minVal === null || val < minVal) {
      minKey = key;
      minVal = val;
    }
  }
  return {
    asleep: Boolean(data.asleep),
    bau: Boolean(data.kondisi?.bau),
    needs,
    minKey,
    minLabel: minKey ? (KEBUTUHAN_LABELS[minKey] || minKey) : null,
    minVal: minVal !== null ? Math.round(minVal) : null
  };
}

function parseKerjaMalamStatus(data) {
  if (!data || typeof data !== "object") return null;
  const enabled = Boolean(data.enabled || data.siang?.enabled || data.bersihku);
  if (!enabled && typeof data.buka !== "boolean") return null;
  return {
    enabled,
    buka: Boolean(data.buka),
    lampuMati: Array.isArray(data.lampuMati) ? data.lampuMati.length : 0
  };
}

const popupStatusApi = {
  formatWibResetCountdown,
  formatTpuAngkerStatus,
  parseBerburuStatus,
  parseMutiaraStatus,
  parseMancingStatus,
  parseOjolStatus,
  parseKebutuhanStatus,
  parseKerjaMalamStatus,
  fetchKampungJson
};

if (typeof globalThis !== "undefined") {
  globalThis.__KS_POPUP_STATUS__ = popupStatusApi;
}

if (typeof module === "object" && module.exports) {
  module.exports = popupStatusApi;
}

if (typeof document !== "undefined") {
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

const statusResetEl = document.getElementById("status-reset-time");
const statusBerburuJatahEl = document.getElementById("status-berburu-jatah");
const statusBerburuCurugEl = document.getElementById("status-berburu-curug");
const statusBerburuSeberangEl = document.getElementById("status-berburu-seberang");
const statusMutiaraCountEl = document.getElementById("status-mutiara-count");
const statusMutiaraSubEl = document.getElementById("status-mutiara-sub");
const statusMancingJualEl = document.getElementById("status-mancing-jual");
const statusMancingSubEl = document.getElementById("status-mancing-sub");
const statusTpuAngkerEl = document.getElementById("status-tpu-angker");
const statusTpuSubEl = document.getElementById("status-tpu-sub");
const statusAktivitasSummaryEl = document.getElementById("status-aktivitas-summary");
const statusAktivitasSubEl = document.getElementById("status-aktivitas-sub");
const btnRefreshDailyStatus = document.getElementById("btn-refresh-daily-status");

let lastServerClockOffsetMs = 0;

function formatForestCounts(parsed) {
  if (!parsed) return "-";
  const babi = parsed.babiHutan !== null ? `${parsed.babiHutan}` : "-";
  const celeng = parsed.celeng !== null ? `${parsed.celeng}` : "-";
  return `🐖 ${babi} · 🐗 ${celeng}`;
}

function setStatusVal(el, text, tone = "") {
  if (!el) return;
  el.className = tone ? `status-val ${tone}` : "status-val";
  el.textContent = text;
}

function setSubText(el, text) {
  if (!el) return;
  el.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = text;
  el.appendChild(span);
}

function updateTimeBasedLabels() {
  const effectiveNow = Date.now() + lastServerClockOffsetMs;
  if (statusResetEl) {
    statusResetEl.textContent = formatWibResetCountdown(effectiveNow).text;
  }
  if (statusTpuAngkerEl || statusTpuSubEl) {
    const tpu = formatTpuAngkerStatus(effectiveNow);
    setStatusVal(statusTpuAngkerEl, tpu.label, tpu.active ? "ok" : "empty");
    setSubText(statusTpuSubEl, tpu.sub);
  }
}

function renderAktivitasStatus({ ojolRes, kebutuhanRes, kerjaMalamRes }) {
  const ojol = ojolRes?.ok ? parseOjolStatus(ojolRes.data) : null;
  const keb = kebutuhanRes?.ok ? parseKebutuhanStatus(kebutuhanRes.data) : null;
  const malam = kerjaMalamRes?.ok ? parseKerjaMalamStatus(kerjaMalamRes.data) : null;

  const allAuthFail =
    (ojolRes?.authError || kebutuhanRes?.authError) && !ojol && !keb && !malam;

  if (!ojol && !keb && !malam) {
    setStatusVal(statusAktivitasSummaryEl, allAuthFail ? "Perlu login" : "Gagal memuat", "empty");
    setSubText(statusAktivitasSubEl, "Ojol, Kebutuhan & Kerja belum terbaca");
    return;
  }

  let badgeText = "Aman";
  let badgeTone = "ok";
  const parts = [];

  if (ojol) {
    if (!ojol.mitra) {
      parts.push("Ojol: Belum mitra");
    } else {
      const ojolBits = [];
      if (ojol.bensin !== null) ojolBits.push(`⛽${Math.round(ojol.bensin)}%`);
      if (ojol.kendaraan !== null) ojolBits.push(`🔧${Math.round(ojol.kendaraan)}%`);
      if (ojol.narikMenit !== null && ojol.narikMaksMenit) {
        ojolBits.push(`${Math.round(ojol.narikMenit)}/${Math.round(ojol.narikMaksMenit)}m`);
      }
      parts.push(`Ojol: ${ojolBits.length ? ojolBits.join(" ") : (ojol.trip ? "Sedang narik" : "Siap")}`);
      if ((ojol.bensin !== null && ojol.bensin <= 25) || (ojol.kendaraan !== null && ojol.kendaraan <= 25)) {
        badgeText = "Perlu isi/servis";
        badgeTone = "warn";
      }
    }
  }

  if (keb) {
    if (keb.asleep) {
      parts.push("Kebutuhan: 😴 Tidur");
      if (badgeTone === "ok") badgeText = "Sedang tidur";
    } else if (keb.minVal !== null) {
      const low = keb.minVal <= 30 || keb.bau;
      parts.push(
        low
          ? `⚠️ ${keb.minLabel || "Kebutuhan"} ${keb.minVal}%${keb.bau ? " · Bau" : ""}`
          : `Kebutuhan: Min ${keb.minVal}%`
      );
      if (low) {
        badgeText = `⚠️ ${keb.minLabel || "Kebutuhan"} ${keb.minVal}%`;
        badgeTone = "warn";
      }
    }
  }

  if (malam && malam.enabled) {
    parts.push(
      malam.buka
        ? `Kerja Malam: Buka${malam.lampuMati > 0 ? ` (${malam.lampuMati} lampu)` : ""}`
        : "Kerja Malam: Tutup"
    );
  }

  setStatusVal(statusAktivitasSummaryEl, badgeText, badgeTone);
  setSubText(statusAktivitasSubEl, parts.join(" · "));
}

function renderDailyStatus({ curugRes, seberangRes, divingRes, mancingRes, ojolRes, kebutuhanRes, kerjaMalamRes }) {
  const curug = curugRes?.ok ? parseBerburuStatus(curugRes.data) : null;
  const seberang = seberangRes?.ok ? parseBerburuStatus(seberangRes.data) : null;
  const diving = divingRes?.ok ? parseMutiaraStatus(divingRes.data) : null;
  const mancing = mancingRes?.ok ? parseMancingStatus(mancingRes.data) : null;

  if (diving?.serverTimeMs) {
    lastServerClockOffsetMs = diving.serverTimeMs - Date.now();
  }
  updateTimeBasedLabels();

  const authOnlyFail =
    (curugRes?.authError || seberangRes?.authError) && !curug && !seberang;
  const sampleBerburu = curug || seberang;
  if (sampleBerburu && sampleBerburu.hariIni !== null && sampleBerburu.perHari !== null) {
    const sisaJatah = Math.max(0, sampleBerburu.perHari - sampleBerburu.hariIni);
    setStatusVal(statusBerburuJatahEl, `Jatah: ${sampleBerburu.hariIni}/${sampleBerburu.perHari} ekor`, sisaJatah > 0 ? "ok" : "empty");
  } else {
    setStatusVal(statusBerburuJatahEl, authOnlyFail ? "Perlu login" : "Gagal memuat", "empty");
  }
  if (statusBerburuCurugEl) statusBerburuCurugEl.textContent = formatForestCounts(curug);
  if (statusBerburuSeberangEl) statusBerburuSeberangEl.textContent = formatForestCounts(seberang);

  if (diving) {
    setStatusVal(statusMutiaraCountEl, `${diving.tersedia}/${diving.perHari} tersedia`, diving.tersedia > 0 ? "ok" : "empty");
  } else {
    setStatusVal(statusMutiaraCountEl, divingRes?.authError ? "Perlu login" : "Gagal memuat", "empty");
  }
  const reset = formatWibResetCountdown(Date.now() + lastServerClockOffsetMs);
  if (diving) {
    const parts = [];
    if (diving.langkaPerHari > 0) parts.push(`${diving.langkaPerHari} langka/hari`);
    if (diving.dipegang > 0) parts.push(`Dipegang: ${diving.dipegang}`);
    parts.push(`Reset ${reset.resetLabel}`);
    setSubText(statusMutiaraSubEl, parts.join(" · "));
  } else {
    setSubText(statusMutiaraSubEl, `Kuota laut harian · Reset ${reset.resetLabel}`);
  }

  if (mancing) {
    setStatusVal(
      statusMancingJualEl,
      `Sisa jual: ${mancing.sisaJual}/${mancing.jualMaks}`,
      mancing.sisaJual > 0 ? "ok" : "empty"
    );
    setSubText(statusMancingSubEl, `Tas: ${mancing.tasIkan}/${mancing.tasMaks} · Sisa slot: ${mancing.sisaTas}`);
  } else {
    setStatusVal(statusMancingJualEl, mancingRes?.authError ? "Perlu login" : "Gagal memuat", "empty");
    setSubText(statusMancingSubEl, "Tas: -");
  }

  renderAktivitasStatus({ ojolRes, kebutuhanRes, kerjaMalamRes });
}

async function refreshDailyStatus() {
  if (btnRefreshDailyStatus) btnRefreshDailyStatus.disabled = true;
  try {
    const [curugRes, seberangRes, divingRes, mancingRes, ojolRes, kebutuhanRes, kerjaMalamRes] = await Promise.all([
      fetchKampungJson("/api/berburu?hutan=buru-curug"),
      fetchKampungJson("/api/berburu?hutan=buru-seberang"),
      fetchKampungJson("/api/diving"),
      fetchKampungJson("/api/pancing"),
      fetchKampungJson("/api/ojol"),
      fetchKampungJson("/api/kebutuhan"),
      fetchKampungJson("/api/kerja-malam")
    ]);
    const payload = {
      curugRes,
      seberangRes,
      divingRes,
      mancingRes,
      ojolRes,
      kebutuhanRes,
      kerjaMalamRes,
      fetchedAt: Date.now()
    };
    renderDailyStatus(payload);
    if (chrome.storage?.local && (curugRes.ok || seberangRes.ok || divingRes.ok || mancingRes.ok || ojolRes.ok || kebutuhanRes.ok)) {
      chrome.storage.local.set({ [DAILY_STATUS_CACHE_KEY]: payload });
    }
  } finally {
    if (btnRefreshDailyStatus) btnRefreshDailyStatus.disabled = false;
  }
}

if (statusResetEl) {
  updateTimeBasedLabels();
  if (chrome.storage?.local) {
    chrome.storage.local.get([DAILY_STATUS_CACHE_KEY], (res) => {
      const cached = res?.[DAILY_STATUS_CACHE_KEY];
      if (cached && typeof cached === "object") {
        renderDailyStatus(cached);
      }
    });
  }
  if (btnRefreshDailyStatus) btnRefreshDailyStatus.onclick = () => void refreshDailyStatus();
  void refreshDailyStatus();
  setInterval(updateTimeBasedLabels, 30000);
}
}
