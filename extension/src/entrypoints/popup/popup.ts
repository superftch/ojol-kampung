// Popup extension (docs/UX-GUIDELINES.md §3.2): Home (Stay online, peluncur, aksi sekunder,
// opsi latihan Futsal terlipat, status harian), HUD (visibilitas + status eksekusi + reset posisi
// per panel), Settings (Appearance, About).
// Logika status (parser, teks) ada di ./status.ts; file ini hanya menyambungkan DOM & chrome.*.
import {
  DAILY_STATUS_CACHE_KEY, DAILY_STATUS_PATHS, describeDailyStatus, fetchKampungJson, formatTpuAngkerStatus,
  formatWibResetCountdown, isDailyStatusPayload, shouldCacheDailyStatus,
  type DailyStatusPayload, type StatusLine, type StatusRow
} from "./status.ts";
import { hydrateIcons, icon } from "../../shared/icons/icon.ts";
import { isDevBuild } from "../../shared/build-info.ts";
import { HUD_PANELS, RESET_HUD_POSITIONS, type HudPanel } from "../../shared/hud-registry.ts";
import { mergeRunStates, parseRunStates, RUN_FEATURES, RUN_STATE_REQUEST, type RunStates } from "../../shared/run-state.ts";
import { applyTabSelection, bindTabKeyboard, type TabElement } from "../../shared/tabs.ts";
import { applyTheme, isTheme, parseTheme, readTheme, saveTheme, type Theme, type ThemeStorageArea, type ThemeTarget, type ThemeTimers } from "../../shared/theme.ts";
import { CONFIG_LABEL, EXECUTION_LABEL, UI_TEXT, VISIBILITY_LABEL, type ExecutionState } from "../../shared/ui-text.ts";

export const GAME_URL = "https://www.kampungsebelah.com";

export interface SwitchSpec { id: string; key: string; defaultOn?: boolean; on?: string; off?: string }

/** Switch popup ↔ kunci chrome.storage.local yang dibaca content script fitur. */
export const POPUP_SWITCHES: readonly SwitchSpec[] = [
  // Stay online: presence polling GET /api/chat?toa=0 di semua fitur (default aktif). Setelan, bukan state koneksi.
  { id: "btn-toggle-presence", key: "ks_presence_toa_enabled", defaultOn: true, on: CONFIG_LABEL.enabled, off: CONFIG_LABEL.disabled },
  // Visibilitas panel persisten (tab HUD); id DOM lama `btn-toggle-<id>-hud` dipertahankan.
  ...HUD_PANELS.filter((p) => p.visibilityKey).map((p): SwitchSpec => ({
    id: `btn-toggle-${p.id}-hud`, key: p.visibilityKey!, ...(p.defaultVisible ? { defaultOn: true } : {})
  }))
];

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

/**
 * Nilai tab = nilai tersimpan `ks_popup_active_tab` (kompatibel dengan versi sebelumnya):
 * quick = Home, panels = HUD, settings = Settings.
 */
export const POPUP_TABS = ["quick", "panels", "settings"] as const;
export const POPUP_TAB_STORAGE_KEY = "ks_popup_active_tab";
export type PopupTab = (typeof POPUP_TABS)[number];
const isPopupTab = (v: unknown): v is PopupTab => typeof v === "string" && (POPUP_TABS as readonly string[]).includes(v);

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

function bindSwitch({ id, key, defaultOn = false, on = VISIBILITY_LABEL.visible, off = VISIBILITY_LABEL.hidden }: SwitchSpec): void {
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

export interface PopupTabDeps {
  /** Elemen tab (`popup-tab-*`) dan panel (`popup-panel-*`) menurut id DOM. */
  byId(id: string): (TabElement & { onclick: (() => void) | null; hidden?: boolean }) | null;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  /** Tablist: `data-active` menggerakkan indikator geser (CSS); semantik tetap di aria-selected. */
  tablist?: { setAttribute(name: string, value: string): void } | null;
  /** Dipanggil setiap tab dipilih (mis. menyegarkan status saat tab HUD dibuka). */
  onSelect?(tabId: PopupTab): void;
}

/** Tab popup: klik, panah/Home/End (roving tabindex), dan tab terakhir disimpan. */
export function bindPopupTabs(deps: PopupTabDeps): (tabId: PopupTab) => void {
  const tab = (id: PopupTab) => deps.byId(`popup-tab-${id}`);
  const switchTab = (tabId: PopupTab): void => {
    try { deps.storage?.setItem(POPUP_TAB_STORAGE_KEY, tabId); } catch { /* storage diblokir */ }
    applyTabSelection(POPUP_TABS, tabId, tab);
    deps.tablist?.setAttribute("data-active", tabId);
    for (const id of POPUP_TABS) {
      const panel = deps.byId(`popup-panel-${id}`);
      if (panel) panel.hidden = id !== tabId;
    }
    deps.onSelect?.(tabId);
  };
  for (const id of POPUP_TABS) {
    const btn = tab(id);
    if (btn) btn.onclick = () => switchTab(id);
  }
  bindTabKeyboard({ ids: POPUP_TABS, tab, panelId: (id) => `popup-panel-${id}`, select: switchTab });
  let saved: string | null = null;
  try { saved = deps.storage?.getItem(POPUP_TAB_STORAGE_KEY) ?? null; } catch { /* storage diblokir */ }
  switchTab(isPopupTab(saved) ? saved : "quick");
  return switchTab;
}

function bindTabs(onSelect: (tabId: PopupTab) => void): void {
  let storage: Storage | null = null;
  try { storage = localStorage; } catch { /* storage diblokir */ }
  const screen = document.querySelector<HTMLElement>(".content");
  bindPopupTabs({
    byId: (id) => byId(id) as unknown as ReturnType<PopupTabDeps["byId"]>,
    storage,
    tablist: byId("popup-tabs"),
    onSelect: (tabId) => {
      // Satu layar bergulir untuk tiga tab: tab baru selalu mulai dari atas.
      if (screen) screen.scrollTop = 0;
      onSelect(tabId);
    }
  });
}

/** Nilai kartu Today. Tone "warn" juga diberi ikon peringatan (tidak hanya warna). */
function setStatusVal(el: HTMLElement | null, line: StatusLine): void {
  if (!el) return;
  el.className = line.tone ? `status-val ${line.tone}` : "status-val";
  el.innerHTML = line.tone === "warn" ? icon("warning", { size: "sm" }) : "";
  el.append(line.text);
}

function setSubText(el: HTMLElement | null, text: string): void {
  if (!el) return;
  el.innerHTML = "";
  const span = document.createElement("span");
  span.textContent = text;
  el.appendChild(span);
}

export const STATUS_ITEMS = ["berburu", "mutiara", "mancing", "tpu", "ojol", "kebutuhan", "kerja"] as const;
export type StatusItem = (typeof STATUS_ITEMS)[number];

/**
 * Urutan kartu "Today": yang perlu perhatian dulu (tone "warn": bensin/kebutuhan rendah), lalu
 * yang masih bisa dikerjakan hari ini (tone "ok": jatah tersisa, Jam Angker aktif), lalu sisanya
 * dalam urutan bawaan. Stabil.
 */
export function orderStatusItems(tones: Partial<Record<StatusItem, StatusLine["tone"]>>): StatusItem[] {
  const rank = (id: StatusItem): number => (tones[id] === "warn" ? 0 : tones[id] === "ok" ? 1 : 2);
  return [...STATUS_ITEMS].sort((a, b) => rank(a) - rank(b));
}

function applyStatusOrder(tones: Partial<Record<StatusItem, StatusLine["tone"]>>): void {
  const list = byId("status-list");
  if (!list) return;
  for (const id of orderStatusItems(tones)) {
    const item = list.querySelector(`[data-status-item="${id}"]`);
    if (item) list.append(item);
  }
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
    ojol: byId("status-ojol"),
    ojolSub: byId("status-ojol-sub"),
    kebutuhan: byId("status-kebutuhan"),
    kebutuhanSub: byId("status-kebutuhan-sub"),
    kerja: byId("status-kerja"),
    kerjaSub: byId("status-kerja-sub")
  };
  const refreshBtn = byId<HTMLButtonElement>("btn-refresh-daily-status");
  let clockOffsetMs = 0;
  const tones: Partial<Record<StatusItem, StatusLine["tone"]>> = {};

  const updateTimeBasedLabels = (): void => {
    const now = Date.now() + clockOffsetMs;
    resetEl.textContent = formatWibResetCountdown(now).text;
    const tpu = formatTpuAngkerStatus(now);
    setStatusVal(el.tpu, { text: tpu.label, tone: tpu.active ? "ok" : "empty" });
    setSubText(el.tpuSub, tpu.sub);
    if (tones.tpu !== (tpu.active ? "ok" : "empty")) {
      tones.tpu = tpu.active ? "ok" : "empty";
      applyStatusOrder(tones);
    }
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
    const row = (val: HTMLElement | null, sub: HTMLElement | null, r: StatusRow): void => {
      setStatusVal(val, r.line);
      setSubText(sub, r.sub);
      if (sub) sub.hidden = !r.sub;
    };
    row(el.ojol, el.ojolSub, view.ojol);
    row(el.kebutuhan, el.kebutuhanSub, view.kebutuhan);
    const kerjaItem = el.kerja?.closest<HTMLElement>("[data-status-item]");
    if (kerjaItem) kerjaItem.hidden = !view.kerja;
    if (view.kerja) row(el.kerja, el.kerjaSub, view.kerja);
    Object.assign(tones, {
      berburu: view.berburuJatah.tone, mutiara: view.mutiara.tone, mancing: view.mancing.tone,
      ojol: view.ojol.line.tone, kebutuhan: view.kebutuhan.line.tone, kerja: view.kerja?.line.tone
    });
    applyStatusOrder(tones);
  };

  const refresh = async (): Promise<void> => {
    // Busy: tombol tetap fokusabel (aria-disabled), klik ganda diabaikan.
    if (refreshBtn?.getAttribute("aria-busy") === "true") return;
    refreshBtn?.setAttribute("aria-busy", "true");
    refreshBtn?.setAttribute("aria-disabled", "true");
    try {
      const entries = await Promise.all(
        Object.entries(DAILY_STATUS_PATHS).map(async ([key, path]) => [key, await fetchKampungJson(path)] as const)
      );
      const payload: DailyStatusPayload = { ...Object.fromEntries(entries), fetchedAt: Date.now() };
      render(payload);
      if (chrome.storage?.local && shouldCacheDailyStatus(payload)) void chrome.storage.local.set({ [DAILY_STATUS_CACHE_KEY]: payload });
    } finally {
      refreshBtn?.removeAttribute("aria-busy");
      refreshBtn?.removeAttribute("aria-disabled");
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

/** Tab game yang ditanyai status eksekusinya (sama dengan pola URL tombol Latihan Bot). */
export const GAME_TAB_URLS = [`${GAME_URL}/*`, "https://kampungsebelah.com/*"];

export interface RunBadge { text: string; tone: "ok" | "warn" | "" }

/**
 * Lencana status eksekusi di baris visibilitas panel. Ready/tidak diketahui tidak ditampilkan
 * (tidak menambah kebisingan); status lain selalu tampil, terlepas dari panel Visible/Hidden.
 */
export function runBadge(state: ExecutionState | undefined): RunBadge | null {
  if (!state || state === "ready") return null;
  const tone = state === "running" || state === "completed" ? "ok" : state === "waiting" || state === "paused" ? "warn" : "";
  return { text: EXECUTION_LABEL[state], tone };
}

interface RunTabsApi {
  query(info: { url: string[] }): Promise<Array<{ id?: number }>>;
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
}

export interface RunStateReport {
  states: RunStates;
  /** Jumlah tab game yang menjawab. 0 = status tidak tersedia (bukan berarti Stopped). */
  reachable: number;
}

/** Tanya semua tab game; tab tanpa content script (atau galat) tidak dihitung. */
export async function collectRunStates(tabs: RunTabsApi): Promise<RunStateReport> {
  let list: Array<{ id?: number }> = [];
  try { list = await tabs.query({ url: GAME_TAB_URLS }); } catch { return { states: {}, reachable: 0 }; }
  const replies = await Promise.all(list.map(async (tab): Promise<RunStates | null> => {
    if (tab.id === undefined) return null;
    try { return parseRunStates(await tabs.sendMessage(tab.id, { type: RUN_STATE_REQUEST })); } catch { return null; }
  }));
  const answered = replies.filter((r): r is RunStates => r !== null);
  return { states: mergeRunStates(answered), reachable: answered.length };
}

interface RunBadgeElement { hidden: boolean | string; textContent: string | null; dataset: Record<string, string | undefined> }

export function renderRunStates(report: RunStateReport, byIdFn: (id: string) => RunBadgeElement | null): void {
  for (const feature of RUN_FEATURES) {
    const el = byIdFn(`run-state-${feature}`);
    if (!el) continue;
    const badge = runBadge(report.states[feature]);
    el.hidden = !badge;
    el.textContent = badge?.text ?? "";
    el.dataset.tone = badge?.tone ?? "";
  }
  // Tanpa tab game yang menjawab, status eksekusi tidak diketahui: katakan itu secara eksplisit.
  const note = byIdFn("run-state-note");
  if (note) note.hidden = report.reachable > 0;
}

/**
 * Status eksekusi dibaca saat popup dibuka dan saat tab HUD dipilih (tanpa polling latar). Popup
 * berumur pendek; membuka ulang popup atau berpindah tab menyegarkan status.
 */
function bindRunStates(tabs: RunTabsApi | null): () => void {
  if (!tabs) return () => {};
  const refresh = (): void => {
    void collectRunStates(tabs).then((report) => renderRunStates(report, (id) => byId(id)));
  };
  refresh();
  return refresh;
}

// --- Tab HUD: baris panel dari registri ---------------------------------------------------------

/** Bagian DOM yang dipakai pembuat baris (dipalsukan di tes). */
export interface RowElement {
  className: string;
  id: string;
  textContent: string | null;
  hidden: boolean;
  setAttribute(name: string, value: string): void;
  append(...nodes: RowElement[]): void;
}
export interface RowDocument { createElement(tag: string): RowElement }

/**
 * Satu baris panel. Persisten: switch Visible/Hidden + lencana status eksekusi (bila fitur
 * melaporkannya) + reset posisi. Kontekstual: nama + tempat muncul + reset posisi; tanpa toggle
 * visibilitas dan tanpa status eksekusi rekaan (§3.4).
 */
export function buildHudPanelRow(doc: RowDocument, panel: HudPanel): RowElement {
  const make = (tag: string, className: string, text?: string): RowElement => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const row = make("div", "panel-row");
  /** Nama panel: ikon dekoratif (diisi hydrateIcons) + label teks. */
  const nameEl = (): RowElement => {
    const wrap = make("span", "kp-with-icon");
    const mark = make("span", "");
    mark.setAttribute("data-icon", panel.icon);
    mark.setAttribute("aria-hidden", "true");
    wrap.append(mark, make("span", "", panel.label));
    return wrap;
  };
  if (panel.kind === "persistent") {
    const sw = make("button", "switch-row");
    sw.id = `btn-toggle-${panel.id}-hud`;
    sw.setAttribute("type", "button");
    sw.setAttribute("role", "switch");
    sw.setAttribute("aria-checked", String(Boolean(panel.defaultVisible)));
    sw.setAttribute("aria-label", UI_TEXT.panelSwitch(panel.label));
    const label = nameEl();
    label.setAttribute("aria-hidden", "true");
    sw.append(label);
    if (panel.runFeature) {
      const run = make("span", "run");
      run.id = `run-state-${panel.runFeature}`;
      run.hidden = true;
      sw.setAttribute("aria-describedby", run.id);
      sw.append(run);
    }
    const knob = make("span", "switch");
    knob.setAttribute("aria-hidden", "true");
    sw.append(make("span", "state", panel.defaultVisible ? VISIBILITY_LABEL.visible : VISIBILITY_LABEL.hidden), knob);
    row.append(sw);
  } else {
    const info = make("div", "panel-info");
    info.append(nameEl(), make("span", "where", panel.where ?? ""));
    row.append(info);
  }
  const reset = make("button", "icon-btn");
  const resetMark = make("span", "");
  resetMark.setAttribute("data-icon", "reset");
  reset.append(resetMark);
  const resetLabel = UI_TEXT.resetPanelPosition(panel.label);
  reset.setAttribute("type", "button");
  reset.setAttribute("data-reset-panel", panel.id);
  reset.setAttribute("aria-label", resetLabel);
  reset.setAttribute("title", resetLabel);
  row.append(reset);
  return row;
}

export interface ResetReport { reached: number; moved: number }

/** Kirim reset posisi ke semua tab game (posisi disimpan di localStorage halaman game). */
export async function resetPanelPositions(tabs: RunTabsApi, keys: readonly string[]): Promise<ResetReport> {
  let list: Array<{ id?: number }> = [];
  try { list = await tabs.query({ url: GAME_TAB_URLS }); } catch { return { reached: 0, moved: 0 }; }
  const replies = await Promise.all(list.map(async (tab) => {
    if (tab.id === undefined) return null;
    try { return await tabs.sendMessage(tab.id, { type: RESET_HUD_POSITIONS, keys: [...keys] }); } catch { return null; }
  }));
  let reached = 0;
  let moved = 0;
  for (const reply of replies) {
    const n = (reply as { moved?: unknown } | null)?.moved;
    if (typeof n !== "number") continue;
    reached++;
    moved += n;
  }
  return { reached, moved };
}

export function resetStatusText(report: ResetReport): string {
  if (report.reached === 0) return UI_TEXT.resetNoGameTab;
  return report.moved > 0 ? UI_TEXT.resetDone : UI_TEXT.resetDeferred;
}

function bindHudTab(tabs: RunTabsApi | null): void {
  const persistent = byId("hud-persistent-list");
  const contextual = byId("hud-contextual-list");
  for (const panel of HUD_PANELS) {
    const row = buildHudPanelRow(document as unknown as RowDocument, panel) as unknown as HTMLElement;
    (panel.kind === "persistent" ? persistent : contextual)?.append(row);
  }
  const statusEl = byId("hud-reset-status");
  const run = async (keys: readonly string[]): Promise<void> => {
    if (!tabs) return;
    const report = await resetPanelPositions(tabs, keys);
    if (statusEl) statusEl.textContent = resetStatusText(report);
  };
  for (const list of [persistent, contextual]) {
    list?.addEventListener("click", (e) => {
      const btn = (e.target as Element | null)?.closest?.("[data-reset-panel]");
      const panel = HUD_PANELS.find((p) => p.id === btn?.getAttribute("data-reset-panel"));
      if (panel) void run(panel.posKeys);
    });
  }
  const all = byId("btn-reset-all-positions");
  if (all) all.onclick = () => void run(HUD_PANELS.flatMap((p) => p.posKeys));
}

// --- Settings: Appearance ---------------------------------------------------------------------

/**
 * Cermin tema di localStorage origin extension (bukan origin game) hanya untuk menerapkan tema
 * sebelum lukisan pertama popup; sumber kanonik tetap chrome.storage.local (THEME_STORAGE_KEY).
 */
export const THEME_MIRROR_KEY = "ks_ui_theme_mirror";

export interface AppearanceDeps {
  target: ThemeTarget;
  storage: ThemeStorageArea | null | undefined;
  mirror: Pick<Storage, "getItem" | "setItem"> | null;
  lastError(): unknown;
  timers?: ThemeTimers;
  /** Radio Light/Dark (null = tidak ada di DOM). */
  radio(theme: Theme): { checked: boolean; addEventListener(type: "change", fn: () => void): void } | null;
  status: { textContent: string | null; setAttribute(name: string, value: string): void } | null;
}

/**
 * Pemilih tema: menerapkan tema seketika (transisi warna singkat), menyimpan otomatis tanpa tombol
 * Save, dan mengembalikan pilihan bila penyimpanan gagal — UI tidak pernah mengklaim tersimpan
 * bila tidak. Mengembalikan janji yang selesai setelah tema tersimpan dibaca.
 */
export function bindAppearance(deps: AppearanceDeps): Promise<void> {
  const writeMirror = (theme: Theme): void => { try { deps.mirror?.setItem(THEME_MIRROR_KEY, theme); } catch { /* diblokir */ } };
  const show = (theme: Theme): void => {
    for (const t of ["light", "dark"] as const) {
      const r = deps.radio(t);
      if (r) r.checked = t === theme;
    }
  };
  const setStatus = (text: string, tone = ""): void => {
    if (!deps.status) return;
    deps.status.textContent = text;
    deps.status.setAttribute("data-tone", tone);
  };
  let current: Theme = parseTheme(deps.target.getAttribute("data-kp-theme"));
  let pending = 0;
  for (const t of ["light", "dark"] as const) {
    deps.radio(t)?.addEventListener("change", () => {
      const r = deps.radio(t);
      if (!r?.checked || t === current) return;
      const previous = current;
      current = t;
      const seq = ++pending;
      applyTheme(deps.target, t, { animate: true, timers: deps.timers });
      setStatus("");
      void saveTheme(deps.storage, t, deps.lastError).then((ok) => {
        if (seq !== pending) return; // pilihan yang lebih baru menang
        if (ok) { writeMirror(t); return; }
        current = previous;
        applyTheme(deps.target, previous, { animate: true, timers: deps.timers });
        show(previous);
        setStatus(UI_TEXT.themeSaveFailed, "fail");
      });
    });
  }
  show(current);
  return readTheme(deps.storage).then((stored) => {
    if (pending) return; // pengguna sudah memilih sebelum pembacaan selesai
    current = stored;
    applyTheme(deps.target, stored);
    show(stored);
    writeMirror(stored);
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

function bindAppearanceDom(): void {
  let mirror: Storage | null = null;
  try { mirror = localStorage; } catch { /* diblokir */ }
  void bindAppearance({
    target: document.documentElement,
    storage: chrome.storage?.local,
    mirror,
    lastError: () => chrome.runtime?.lastError,
    timers: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) },
    radio: (t) => byId<HTMLInputElement>(`theme-${t}`),
    status: byId("theme-status")
  });
}

// --- Settings: About ------------------------------------------------------------------------------

function bindAbout(): void {
  const version = chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : "";
  const versionEl = byId("popup-version");
  if (versionEl && version) versionEl.textContent = `v${version}`;
  const aboutVersion = byId("about-version");
  if (aboutVersion && version) aboutVersion.textContent = version;
  const build = byId("about-build");
  if (build) build.textContent = isDevBuild() ? "Development" : "Release";
}

/** Pasang semua kontrol popup (dipanggil sekali saat popup.html dimuat). */
export function startPopup(): void {
  // Tema lebih dulu: cermin sinkron mencegah kilatan Light saat Dark dipilih.
  let mirror: Storage | null = null;
  try { mirror = localStorage; } catch { /* diblokir */ }
  applyMirroredTheme(document.documentElement, mirror);
  const tabs: RunTabsApi | null = chrome.tabs?.query ? {
    query: (info) => chrome.tabs.query(info),
    sendMessage: (tabId, message) => chrome.tabs.sendMessage(tabId, message)
  } : null;
  bindHudTab(tabs);
  for (const spec of POPUP_SWITCHES) bindSwitch(spec);
  bindAbout();
  bindLinks();
  bindFutsal();
  const refreshRunStates = bindRunStates(tabs);
  bindTabs((tabId) => { if (tabId === "panels") refreshRunStates(); });
  bindDailyStatus();
  bindAppearanceDom();
  hydrateIcons(document);
  // Gerak antar-tab hanya setelah render awal (tab tersimpan tidak "meluncur" saat popup dibuka).
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add("kp-motion-ready")));
}

if (typeof document !== "undefined") startPopup();
