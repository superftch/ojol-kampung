// Popup extension: switch HUD/presence, tombol buka fitur, setelan Futsal, dan kartu status harian.
// Logika status (parser, teks) ada di ./status.ts; file ini hanya menyambungkan DOM & chrome.*.
import {
  DAILY_STATUS_CACHE_KEY, DAILY_STATUS_PATHS, describeDailyStatus, fetchKampungJson, formatTpuAngkerStatus,
  formatWibResetCountdown, isDailyStatusPayload, shouldCacheDailyStatus,
  type DailyStatusPayload, type StatusLine
} from "./status.ts";
import { GRAFIK_AFK_KEY, GRAFIK_MODE_KEY, isGrafikMode, readStoredGrafikConfig, type GrafikMode } from "../../features/grafik/engine.ts";

export const GAME_URL = "https://www.kampungsebelah.com";

export interface SwitchSpec { id: string; key: string; defaultOn?: boolean; on?: string; off?: string }

/** Switch popup ↔ kunci chrome.storage.local yang dibaca content script fitur. */
export const POPUP_SWITCHES: readonly SwitchSpec[] = [
  // Tetap Online: presence polling GET /api/chat?toa=0 di semua fitur (default aktif).
  { id: "btn-toggle-presence", key: "ks_presence_toa_enabled", defaultOn: true, on: "Aktif", off: "Mati" },
  { id: "btn-toggle-kerja-hud", key: "ks_kerja_hud_visible" },
  { id: "btn-toggle-minigame-hud", key: "ks_minigame_hud_visible" },
  { id: "btn-toggle-kebutuhan-hud", key: "ks_kebutuhan_hud_visible" },
  { id: "btn-toggle-ojol-hud", key: "ks_ojol_hud_visible" },
  // Asisten Airsoft: HUD tampil secara default di /airsoft.
  { id: "btn-toggle-airsoft-hud", key: "ks_airsoft_hud_visible", defaultOn: true },
  // Grafik: batasi adegan santai ke 20 fps setelah 1 menit tanpa input (berlaku di mode Optimal/Ringan).
  { id: "btn-toggle-grafik-afk", key: GRAFIK_AFK_KEY, on: "Aktif", off: "Mati" }
];

/** Keterangan singkat di bawah pilihan mode grafik popup. */
export const GRAFIK_MODE_HINTS: Readonly<Record<GrafikMode, string>> = {
  asli: "Extension tidak mengubah render game.",
  optimal: "Tampilan tetap. Adegan santai 30 fps saat diam, resolusi turun sendiri hanya saat game tersendat.",
  ringan: "Seperti Optimal + resolusi 1×, bayangan mati, antialias mati, dan mode ringan bawaan mancing/diving/berburu/airsoft. Muat ulang halaman agar antialias & detail ikut ringan."
};

/** Tombol yang membuka halaman game di tab baru. */
export const POPUP_LINKS: Readonly<Record<string, string>> = {
  "btn-open-diving": `${GAME_URL}/diving`,
  "btn-open-mancing": `${GAME_URL}/mancing`,
  "btn-open-tpu": `${GAME_URL}/?tpu=1`,
  "btn-open-berburu": `${GAME_URL}/berburu`,
  "btn-open-airsoft": `${GAME_URL}/airsoft`
};

export interface FutsalSettings { mode: string; perTim: number; tingkat: string; autoStart: boolean }
export const DEFAULT_FUTSAL_SETTINGS: FutsalSettings = { mode: "solo", perTim: 4, tingkat: "sulit", autoStart: true };

/** Setelan futsal tersimpan digabung dengan bawaan; kolom bertipe salah diabaikan. */
export function mergeFutsalSettings(saved: unknown): FutsalSettings {
  const s = saved && typeof saved === "object" ? (saved as Record<string, unknown>) : {};
  return {
    mode: typeof s.mode === "string" ? s.mode : DEFAULT_FUTSAL_SETTINGS.mode,
    perTim: Number.isFinite(Number(s.perTim)) && s.perTim !== null && s.perTim !== "" ? Number(s.perTim) : DEFAULT_FUTSAL_SETTINGS.perTim,
    tingkat: typeof s.tingkat === "string" ? s.tingkat : DEFAULT_FUTSAL_SETTINGS.tingkat,
    autoStart: "autoStart" in s ? Boolean(s.autoStart) : DEFAULT_FUTSAL_SETTINGS.autoStart
  };
}

const POPUP_TABS = ["quick", "panels"] as const;
type PopupTab = (typeof POPUP_TABS)[number];
const isPopupTab = (v: unknown): v is PopupTab => typeof v === "string" && (POPUP_TABS as readonly string[]).includes(v);

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

function bindSwitch({ id, key, defaultOn = false, on = "Tampil", off = "Sembunyi" }: SwitchSpec): void {
  const el = byId(id);
  if (!el || !chrome.storage?.local) return;
  const read = (res: Record<string, unknown> | undefined): boolean => (defaultOn ? res?.[key] !== false : Boolean(res?.[key]));
  const render = (value: boolean): void => {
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

function bindLinks(): void {
  for (const [id, url] of Object.entries(POPUP_LINKS)) {
    const btn = byId(id);
    if (btn) btn.onclick = () => { void chrome.tabs.create({ url }); };
  }
  const ojol = byId("btn-open-ojol");
  if (ojol) {
    ojol.onclick = () => {
      if (chrome.storage?.local) void chrome.storage.local.set({ ks_ojol_hud_visible: true });
      void chrome.tabs.create({ url: `${GAME_URL}/?narik=1` });
    };
  }
  const mini = byId("btn-open-mancing-mini");
  if (mini) {
    mini.onclick = async () => {
      const [existing] = await chrome.tabs.query({
        windowType: "popup",
        url: [`${GAME_URL}/mancing*`, "https://kampungsebelah.com/mancing*"]
      });
      if (existing?.id !== undefined) {
        const miniWindow = await chrome.windows.get(existing.windowId);
        await chrome.tabs.update(existing.id, { active: true });
        if (miniWindow.id !== undefined) {
          await chrome.windows.update(miniWindow.id, miniWindow.state === "minimized" ? { state: "normal", focused: true } : { focused: true });
        }
        return;
      }
      await chrome.windows.create({ url: `${GAME_URL}/mancing`, type: "popup", width: 460, height: 680, focused: true });
    };
  }
}

function bindFutsal(): void {
  const modeEl = byId<HTMLSelectElement>("futsal-mode");
  const perTimEl = byId<HTMLSelectElement>("futsal-pertim");
  const tingkatEl = byId<HTMLSelectElement>("futsal-tingkat");
  const autoStartEl = byId<HTMLInputElement>("futsal-autostart");

  const readUi = (): FutsalSettings => ({
    mode: modeEl?.value || DEFAULT_FUTSAL_SETTINGS.mode,
    perTim: Number(perTimEl?.value || DEFAULT_FUTSAL_SETTINGS.perTim),
    tingkat: tingkatEl?.value || DEFAULT_FUTSAL_SETTINGS.tingkat,
    autoStart: autoStartEl ? Boolean(autoStartEl.checked) : DEFAULT_FUTSAL_SETTINGS.autoStart
  });
  const save = (cb?: (s: FutsalSettings) => void): void => {
    const next = readUi();
    if (chrome.storage?.local) chrome.storage.local.set({ ks_futsal_settings: next }, () => cb?.(next));
    else cb?.(next);
  };

  if (chrome.storage?.local) {
    chrome.storage.local.get(["ks_futsal_settings"], (res) => {
      const s = mergeFutsalSettings(res?.ks_futsal_settings);
      if (modeEl) modeEl.value = s.mode;
      if (perTimEl) perTimEl.value = String(s.perTim);
      if (tingkatEl) tingkatEl.value = s.tingkat;
      if (autoStartEl) autoStartEl.checked = s.autoStart;
    });
  }
  for (const el of [modeEl, perTimEl, tingkatEl, autoStartEl]) el?.addEventListener("change", () => save());

  const open = byId("btn-open-futsal");
  if (open) open.onclick = () => save(() => { void chrome.tabs.create({ url: `${GAME_URL}/` }); });

  const latihan = byId("btn-open-futsal-latihan");
  if (latihan) {
    latihan.onclick = () => save((settings) => {
      chrome.tabs.query({ url: [`${GAME_URL}/*`, "https://kampungsebelah.com/*"] }, (tabs) => {
        const list = Array.isArray(tabs) ? tabs : [];
        const target = list.find((t) => t.active) || list[0];
        const tabId = target?.id;
        if (tabId !== undefined) {
          chrome.tabs.update(tabId, { active: true }, () => {
            chrome.tabs.sendMessage(tabId, { type: "KS_OPEN_FUTSAL_LATIHAN", settings }, () => {
              void chrome.runtime?.lastError;
              window.close();
            });
          });
        } else {
          void chrome.tabs.create({ url: `${GAME_URL}/?futsal_latihan=1` });
        }
      });
    });
  }
}

function bindGrafik(): void {
  const select = byId<HTMLSelectElement>("grafik-mode");
  const hint = byId("grafik-hint");
  if (!select || !chrome.storage?.local) return;
  const render = (mode: GrafikMode): void => {
    select.value = mode;
    if (hint) hint.textContent = GRAFIK_MODE_HINTS[mode];
  };
  chrome.storage.local.get([GRAFIK_MODE_KEY], (res) => render(readStoredGrafikConfig(res).mode));
  select.addEventListener("change", () => {
    const mode = isGrafikMode(select.value) ? select.value : "asli";
    chrome.storage.local.set({ [GRAFIK_MODE_KEY]: mode }, () => render(mode));
  });
}

function bindTabs(): void {
  const switchTab = (tabId: PopupTab): void => {
    try { localStorage.setItem("ks_popup_active_tab", tabId); } catch { /* storage diblokir */ }
    for (const id of POPUP_TABS) {
      const btn = byId(`popup-tab-${id}`);
      const panel = byId(`popup-panel-${id}`);
      const active = id === tabId;
      if (btn) {
        btn.setAttribute("aria-selected", String(active));
        btn.tabIndex = active ? 0 : -1;
      }
      if (panel) panel.hidden = !active;
    }
  };
  for (const id of POPUP_TABS) {
    const btn = byId(`popup-tab-${id}`);
    if (btn) btn.onclick = () => switchTab(id);
  }
  try {
    const saved = localStorage.getItem("ks_popup_active_tab");
    if (isPopupTab(saved)) switchTab(saved);
  } catch { /* storage diblokir */ }
}

function setStatusVal(el: HTMLElement | null, line: StatusLine): void {
  if (!el) return;
  el.className = line.tone ? `status-val ${line.tone}` : "status-val";
  el.textContent = line.text;
}

function setSubText(el: HTMLElement | null, text: string): void {
  if (!el) return;
  el.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = text;
  el.appendChild(span);
}

function bindDailyStatus(): void {
  const resetEl = byId("status-reset-time");
  if (!resetEl) return;
  const el = {
    berburuJatah: byId("status-berburu-jatah"),
    berburuCurug: byId("status-berburu-curug"),
    berburuSeberang: byId("status-berburu-seberang"),
    mutiara: byId("status-mutiara-count"),
    mutiaraSub: byId("status-mutiara-sub"),
    mancing: byId("status-mancing-jual"),
    mancingSub: byId("status-mancing-sub"),
    tpu: byId("status-tpu-angker"),
    tpuSub: byId("status-tpu-sub"),
    aktivitas: byId("status-aktivitas-summary"),
    aktivitasSub: byId("status-aktivitas-sub")
  };
  const refreshBtn = byId<HTMLButtonElement>("btn-refresh-daily-status");
  let clockOffsetMs = 0;

  const updateTimeBasedLabels = (): void => {
    const now = Date.now() + clockOffsetMs;
    resetEl.textContent = formatWibResetCountdown(now).text;
    const tpu = formatTpuAngkerStatus(now);
    setStatusVal(el.tpu, { text: tpu.label, tone: tpu.active ? "ok" : "empty" });
    setSubText(el.tpuSub, tpu.sub);
  };

  const render = (payload: DailyStatusPayload): void => {
    const view = describeDailyStatus(payload, Date.now(), clockOffsetMs);
    if (view.serverClockOffsetMs !== null) clockOffsetMs = view.serverClockOffsetMs;
    updateTimeBasedLabels();
    setStatusVal(el.berburuJatah, view.berburuJatah);
    if (el.berburuCurug) el.berburuCurug.textContent = view.berburuCurug;
    if (el.berburuSeberang) el.berburuSeberang.textContent = view.berburuSeberang;
    setStatusVal(el.mutiara, view.mutiara);
    setSubText(el.mutiaraSub, view.mutiaraSub);
    setStatusVal(el.mancing, view.mancing);
    setSubText(el.mancingSub, view.mancingSub);
    setStatusVal(el.aktivitas, view.aktivitas);
    setSubText(el.aktivitasSub, view.aktivitasSub);
  };

  const refresh = async (): Promise<void> => {
    if (refreshBtn) refreshBtn.disabled = true;
    try {
      const entries = await Promise.all(
        Object.entries(DAILY_STATUS_PATHS).map(async ([key, path]) => [key, await fetchKampungJson(path)] as const)
      );
      const payload: DailyStatusPayload = { ...Object.fromEntries(entries), fetchedAt: Date.now() };
      render(payload);
      if (chrome.storage?.local && shouldCacheDailyStatus(payload)) void chrome.storage.local.set({ [DAILY_STATUS_CACHE_KEY]: payload });
    } finally {
      if (refreshBtn) refreshBtn.disabled = false;
    }
  };

  updateTimeBasedLabels();
  if (chrome.storage?.local) {
    chrome.storage.local.get([DAILY_STATUS_CACHE_KEY], (res) => {
      const cached = res?.[DAILY_STATUS_CACHE_KEY];
      if (isDailyStatusPayload(cached)) render(cached);
    });
  }
  if (refreshBtn) refreshBtn.onclick = () => void refresh();
  void refresh();
  setInterval(updateTimeBasedLabels, 30000);
}

/** Pasang semua kontrol popup (dipanggil sekali saat popup.html dimuat). */
export function startPopup(): void {
  for (const spec of POPUP_SWITCHES) bindSwitch(spec);
  const versionEl = byId("popup-version");
  if (versionEl && chrome.runtime?.getManifest) versionEl.textContent = `v${chrome.runtime.getManifest().version}`;
  bindLinks();
  bindFutsal();
  bindGrafik();
  bindTabs();
  bindDailyStatus();
}

if (typeof document !== "undefined") startPopup();
