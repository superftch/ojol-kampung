// Popup extension (Architecture B, R7A.2): satu halaman remote lintas tab (./remote.ts) — status koneksi, tab
// game dengan aktivitas yang berjalan/menunggu, pindah ke tab, dan "Open workspace". Aktivitas, setelan, dan
// progres harian ada di workspace halaman game. Popup lama Home / Monitor / Settings dihapus di R8 (v4.0.0).
import { DAILY_STATUS_PATHS, fetchKampungJson } from "./status.ts";
import { hydrateIcons } from "../../shared/icons/icon.ts";
import {
  collectRemote, describeRemote, REMOTE_TEXT, renderRemoteGroups, runPrimary, WORKSPACE_OPEN_REQUEST_KEY,
  type RemoteApi, type RemoteNavApi, type RemoteReport
} from "./remote.ts";
import { accountDisplayName, accountsNeedingSync, parseWebState, WEB_STATE_KEY, WEB_TEXT } from "../../shared/web-account.ts";
import { parseUpdateCache, UPDATE_CACHE_KEY, UPDATE_DOWNLOAD_URL, UPDATE_TEXT, updateState } from "../../shared/update-check.ts";
import { applyTheme, isTheme, parseTheme, readTheme, type Theme, type ThemeStorageArea, type ThemeTarget } from "../../shared/theme.ts";

export const GAME_URL = "https://www.kampungsebelah.com";

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

// --- Tema ---------------------------------------------------------------------

/**
 * Cermin tema di localStorage origin extension (bukan origin game) hanya untuk menerapkan tema
 * sebelum lukisan pertama popup; sumber kanonik tetap chrome.storage.local (THEME_STORAGE_KEY).
 */
export const THEME_MIRROR_KEY = "ks_ui_theme_mirror";

export interface ThemeSyncDeps {
  target: ThemeTarget;
  storage: ThemeStorageArea | null | undefined;
  mirror: Pick<Storage, "setItem"> | null;
}

/**
 * Pemilih tema ada di workspace Settings (pemilik `ks_ui_theme`); popup hanya membaca tema tersimpan,
 * menerapkannya, dan memperbarui cermin untuk pembukaan berikutnya.
 */
export function syncPopupTheme(deps: ThemeSyncDeps): Promise<Theme> {
  return readTheme(deps.storage).then((stored) => {
    applyTheme(deps.target, stored);
    try { deps.mirror?.setItem(THEME_MIRROR_KEY, stored); } catch { /* diblokir */ }
    return stored;
  });
}

/** Terapkan tema cermin secara sinkron (sebelum lukisan pertama) — nilai tak valid = Light. */
export function applyMirroredTheme(target: ThemeTarget, mirror: Pick<Storage, "getItem"> | null): Theme {
  let raw: string | null = null;
  try { raw = mirror?.getItem(THEME_MIRROR_KEY) ?? null; } catch { /* diblokir */ }
  const theme = isTheme(raw) ? raw : parseTheme(null);
  applyTheme(target, theme);
  return theme;
}

function syncThemeDom(): void {
  let mirror: Storage | null = null;
  try { mirror = localStorage; } catch { /* diblokir */ }
  void syncPopupTheme({ target: document.documentElement, storage: chrome.storage?.local, mirror });
}

// --- Versi ----------------------------------------------------------------------------------------

function bindVersion(): void {
  const version = chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : "";
  const versionEl = byId("popup-version");
  if (versionEl && version) versionEl.textContent = `v${version}`;
}

/**
 * Peringatan update dari cache cek versi (ditulis service worker saat workspace di tab game bertanya).
 * Popup tidak melakukan request sendiri.
 */
function bindUpdateNotice(): void {
  const version = chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : "";
  const box = byId("popup-update");
  if (!box || !version || !chrome.storage?.local) return;
  void chrome.storage.local.get(UPDATE_CACHE_KEY).then((res: Record<string, unknown>) => {
    const cache = parseUpdateCache(res[UPDATE_CACHE_KEY]);
    if (!cache || updateState(version, cache.latest) !== "outdated") return;
    const set = (id: string, text: string): void => { const el = byId(id); if (el) el.textContent = text; };
    set("popup-update-title", UPDATE_TEXT.noticeTitle);
    set("popup-update-body", UPDATE_TEXT.noticeBody(version, cache.latest));
    set("popup-update-link-label", UPDATE_TEXT.download);
    byId<HTMLAnchorElement>("popup-update-link")?.setAttribute("href", UPDATE_DOWNLOAD_URL);
    box.hidden = false;
  }, () => { /* storage tidak tersedia */ });
}

/** Peringatan sesi web kedaluwarsa dari state publik terakhir (aksi Sync ada di workspace tab game). */
function bindWebSessionNotice(): void {
  const box = byId("popup-web-session");
  if (!box || !chrome.storage?.local) return;
  void chrome.storage.local.get(WEB_STATE_KEY).then((res: Record<string, unknown>) => {
    const stale = accountsNeedingSync(parseWebState(res[WEB_STATE_KEY]));
    if (stale.length === 0) return;
    const set = (id: string, text: string): void => { const el = byId(id); if (el) el.textContent = text; };
    set("popup-web-session-title", WEB_TEXT.sessionTitle);
    set("popup-web-session-body", `${WEB_TEXT.sessionBody(stale.map(accountDisplayName).join(", "))} ${WEB_TEXT.popupSyncHint}`);
    box.hidden = false;
  }, () => { /* storage tidak tersedia */ });
}

// --- R7A.2: remote (popup minimal) -----------------------------------------------------------------

function startRemote(): void {
  const remote = byId("popup-remote");
  if (remote) remote.hidden = false;
  const conn = byId("remote-conn");
  const list = byId("remote-tabs");
  const primaryBtn = byId<HTMLButtonElement>("btn-open-workspace");
  const primaryLabel = byId("btn-open-workspace-label");
  const tabsSection = byId("remote-tabs-section");
  if (!chrome.tabs?.query) return;
  const api: RemoteApi = {
    query: (info) => chrome.tabs.query(info),
    sendMessage: (tabId, message) => chrome.tabs.sendMessage(tabId, message)
  };
  const nav: RemoteNavApi = {
    async focusTab(tabId, windowId) {
      await chrome.tabs.update(tabId, { active: true });
      if (windowId >= 0) await chrome.windows.update(windowId, { focused: true });
    },
    sendMessage: (tabId, message) => chrome.tabs.sendMessage(tabId, message),
    reload: (tabId) => chrome.tabs.reload(tabId),
    create: async (url) => { await chrome.tabs.create({ url }); },
    storeOpenRequest: (value) => chrome.storage.local.set({ [WORKSPACE_OPEN_REQUEST_KEY]: value }),
    close: () => window.close(),
    now: () => Date.now()
  };
  let report: RemoteReport = { tabs: [], currentTabId: null, auth: "unknown" };
  let collected = false;
  let view = describeRemote(report);
  const render = (): void => {
    if (!collected) return;
    view = describeRemote(report);
    if (conn) {
      conn.textContent = view.connection.text;
      conn.dataset.tone = view.connection.tone;
    }
    if (primaryLabel) primaryLabel.textContent = view.primaryLabel;
    primaryBtn?.removeAttribute("aria-busy");
    if (tabsSection) tabsSection.hidden = view.groups.length === 0;
    if (list) {
      renderRemoteGroups(list, view, (g) => {
        void nav.focusTab(g.tabId, g.windowId).then(() => nav.close());
      }, (g) => {
        void nav.reload(g.tabId);
        report = { ...report, tabs: report.tabs.map((t) => (t.id === g.tabId ? { ...t, loading: true, states: null } : t)) };
        render();
      });
      hydrateIcons(list);
    }
  };
  if (conn) conn.textContent = REMOTE_TEXT.checking;
  primaryBtn?.setAttribute("aria-busy", "true");
  if (primaryBtn) primaryBtn.onclick = () => { if (collected) void runPrimary(view, nav); };
  void collectRemote(api).then((r) => {
    report = { ...r, auth: report.auth };
    collected = true;
    render();
  });
  // Satu GET baca-saja untuk status sesi (dulu tujuh GET status harian setiap popup dibuka).
  void fetchKampungJson(DAILY_STATUS_PATHS.kebutuhanRes, undefined, [GAME_URL]).then((res) => {
    report = { ...report, auth: res.authError ? "signedOut" : res.ok ? "ok" : "unknown" };
    render();
  });
}

/** Pasang popup (dipanggil sekali saat popup.html dimuat). */
export function startPopup(): void {
  // Tema lebih dulu: cermin sinkron mencegah kilatan Light saat Dark dipilih.
  let mirror: Storage | null = null;
  try { mirror = localStorage; } catch { /* diblokir */ }
  applyMirroredTheme(document.documentElement, mirror);
  // Tema dibaca dari chrome.storage (pemiliknya workspace Settings) dan cermin diperbarui.
  syncThemeDom();
  bindVersion();
  bindUpdateNotice();
  bindWebSessionNotice();
  startRemote();
  hydrateIcons(document);
}

if (typeof document !== "undefined") startPopup();
