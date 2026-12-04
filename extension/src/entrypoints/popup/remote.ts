// R7A.2 (Architecture B): popup minimal = remote lintas tab. Satu halaman: wordmark + status koneksi, tab game yang
// sudah terbuka dengan aktivitas yang berjalan/menunggu per tab, pindah ke tab, dan satu tombol utama "Open
// workspace". Semua aktivitas, setelan, dan progres harian ada di workspace di halaman game.
//
// Tanpa polling: dibaca sekali saat popup dibuka. Tanpa aksi eksekusi dan tanpa mengubah kepemilikan lintas tab;
// popup hanya memfokuskan tab yang ada (tidak membuka tab game duplikat bila sudah ada).
import { HUD_PANELS, type HudPanel } from "../../shared/hud-registry.ts";
import { parseRunStates, RUN_FEATURES, RUN_STATE_PRIORITY, RUN_STATE_REQUEST, type RunFeature, type RunStates } from "../../shared/run-state.ts";
import { EXECUTION_LABEL, type ExecutionState } from "../../shared/ui-text.ts";
import { OPEN_WORKSPACE_REQUEST, WORKSPACE_OPEN_REQUEST_KEY } from "../../shared/workspace/open-request.ts";

export const GAME_ORIGIN = "https://www.kampungsebelah.com";
/** Tab game yang ditanyai (semua halaman game, dengan dan tanpa www). */
export const REMOTE_TAB_URLS = [`${GAME_ORIGIN}/*`, "https://kampungsebelah.com/*"];

export const REMOTE_TEXT = {
  checking: "Checking game tabs…",
  noTab: "No KampungSebelah tab is open.",
  notResponding: "Game tabs aren't responding. Reload a game tab to reconnect.",
  connected: (n: number): string => (n === 1 ? "Connected to 1 game tab." : `Connected to ${n} game tabs.`),
  signedOut: "You're signed out of KampungSebelah. Sign in on the game page.",
  openWorkspace: "Open workspace",
  openGame: "Open KampungSebelah",
  reloadAndOpen: "Reload game tab",
  tabsTitle: "Game tabs",
  thisTab: "This tab",
  goToTab: (place: string, current: boolean): string => (current ? `${place}, this tab` : `Go to ${place} tab`),
  nothingRunning: "Nothing running or waiting",
  notRespondingRow: "Not responding. Reload the tab.",
  loadingRow: "Loading…",
  reload: "Reload",
  reloadTab: (place: string): string => `Reload ${place} tab`,
  placeHome: "Kampung map",
  placeOther: "Game page"
} as const;

/** Tempat tab dari URL-nya (tanpa judul halaman: judul ditulis halaman, bukan sumber tepercaya). */
export function tabPlaceLabel(url: string | undefined): string {
  let path = "";
  try { path = new URL(url ?? "").pathname.replace(/\/+$/, ""); } catch { return REMOTE_TEXT.placeOther; }
  const seg = path.split("/")[1] ?? "";
  if (seg === "" || seg === "kampung") return REMOTE_TEXT.placeHome;
  const panel = HUD_PANELS.find((p) => p.id === seg && p.kind !== "workspace");
  return panel ? panel.label : REMOTE_TEXT.placeOther;
}

export interface RemoteTab {
  id: number;
  windowId: number;
  url: string;
  /** Status dari content script; null = tidak menjawab (tab dimuat ulang, extension diperbarui, halaman macet). */
  states: RunStates | null;
  loading: boolean;
}

export interface RemoteReport {
  tabs: readonly RemoteTab[];
  currentTabId: number | null;
  /** Hasil cek sesi (satu GET baca-saja); "unknown" = belum/tidak bisa dicek. */
  auth: "ok" | "signedOut" | "unknown";
}

interface QueriedTab { id?: number; windowId?: number; url?: string; status?: string }

export interface RemoteApi {
  query(info: { url?: string[]; active?: boolean; currentWindow?: boolean }): Promise<QueriedTab[]>;
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
}

/** Tanya semua tab game (paralel); tab yang tidak menjawab tetap tercantum agar bisa dimuat ulang. */
export async function collectRemote(api: RemoteApi): Promise<Omit<RemoteReport, "auth">> {
  let list: QueriedTab[] = [];
  try { list = await api.query({ url: REMOTE_TAB_URLS }); } catch { return { tabs: [], currentTabId: null }; }
  let currentTabId: number | null = null;
  try { currentTabId = (await api.query({ active: true, currentWindow: true }))[0]?.id ?? null; } catch { /* tidak diketahui */ }
  const tabs = await Promise.all(list.filter((t) => t.id !== undefined).map(async (t): Promise<RemoteTab> => {
    let states: RunStates | null = null;
    try { states = parseRunStates(await api.sendMessage(t.id!, { type: RUN_STATE_REQUEST })); } catch { states = null; }
    return { id: t.id!, windowId: t.windowId ?? -1, url: t.url ?? "", states, loading: t.status === "loading" };
  }));
  return { tabs, currentTabId };
}

export interface RemoteActivity { feature: RunFeature; label: string; icon: HudPanel["icon"]; state: ExecutionState }
export interface RemoteGroup {
  tabId: number;
  windowId: number;
  place: string;
  current: boolean;
  status: "ok" | "stale" | "loading";
  activities: RemoteActivity[];
}
export type RemotePrimary = { kind: "open"; tabId: number } | { kind: "reload"; tabId: number } | { kind: "create" };

export interface RemoteView {
  connection: { text: string; tone: "" | "warn" };
  groups: RemoteGroup[];
  primary: RemotePrimary;
  primaryLabel: string;
}

const isActive = (s: ExecutionState | undefined): s is ExecutionState => Boolean(s) && s !== "ready";

/** Aktivitas yang melaporkan status non-Ready di satu tab (urut prioritas, lalu urutan registri). */
export function tabActivities(states: RunStates | null, panels: readonly HudPanel[] = HUD_PANELS): RemoteActivity[] {
  if (!states) return [];
  const out: RemoteActivity[] = [];
  for (const feature of RUN_FEATURES) {
    const state = states[feature];
    const panel = panels.find((p) => p.runFeature === feature);
    if (panel && isActive(state)) out.push({ feature, label: panel.label, icon: panel.icon, state });
  }
  return out.sort((a, b) => RUN_STATE_PRIORITY[b.state] - RUN_STATE_PRIORITY[a.state]);
}

/** Tampilan popup dari laporan tab (murni). */
export function describeRemote(report: RemoteReport): RemoteView {
  const groups: RemoteGroup[] = report.tabs.map((t) => ({
    tabId: t.id,
    windowId: t.windowId,
    place: tabPlaceLabel(t.url),
    current: t.id === report.currentTabId,
    status: t.states ? "ok" : t.loading ? "loading" : "stale",
    activities: tabActivities(t.states)
  }));
  // Tab ini dulu, lalu tab dengan aktivitas, lalu sisanya (urutan browser dipertahankan).
  const rank = (g: RemoteGroup): number => (g.current ? 0 : g.activities.length ? 1 : 2);
  groups.sort((a, b) => rank(a) - rank(b));

  const responding = groups.filter((g) => g.status === "ok");
  const target = responding.find((g) => g.current) ?? responding.find((g) => g.activities.length) ?? responding[0];
  const stale = groups.find((g) => g.status === "stale");
  const primary: RemotePrimary = target ? { kind: "open", tabId: target.tabId } : stale ? { kind: "reload", tabId: stale.tabId } : { kind: "create" };
  const primaryLabel = primary.kind === "open" ? REMOTE_TEXT.openWorkspace : primary.kind === "reload" ? REMOTE_TEXT.reloadAndOpen : REMOTE_TEXT.openGame;

  let connection: RemoteView["connection"];
  if (report.auth === "signedOut") connection = { text: REMOTE_TEXT.signedOut, tone: "warn" };
  else if (groups.length === 0) connection = { text: REMOTE_TEXT.noTab, tone: "" };
  else if (responding.length === 0) connection = groups.some((g) => g.status === "loading") ? { text: REMOTE_TEXT.checking, tone: "" } : { text: REMOTE_TEXT.notResponding, tone: "warn" };
  else connection = { text: REMOTE_TEXT.connected(responding.length), tone: "" };
  return { connection, groups, primary, primaryLabel };
}

/** Bagian chrome.* untuk navigasi (dipalsukan di tes). */
export interface RemoteNavApi {
  focusTab(tabId: number, windowId: number): Promise<void>;
  sendMessage(tabId: number, message: unknown): Promise<unknown>;
  reload(tabId: number): Promise<void>;
  create(url: string): Promise<void>;
  storeOpenRequest(value: { at: number }): Promise<void>;
  close(): void;
  now(): number;
}

/**
 * Tombol utama. Tab game yang menjawab: fokuskan lalu minta workspace dibentangkan. Tab yang tidak menjawab: simpan
 * permintaan lalu muat ulang tab itu. Tanpa tab game: simpan permintaan lalu buka satu tab game.
 */
export async function runPrimary(view: RemoteView, api: RemoteNavApi): Promise<void> {
  const primary = view.primary;
  if (primary.kind === "create") {
    await api.storeOpenRequest({ at: api.now() });
    await api.create(`${GAME_ORIGIN}/`);
    api.close();
    return;
  }
  const group = view.groups.find((g) => g.tabId === primary.tabId);
  if (!group) return;
  await api.focusTab(group.tabId, group.windowId);
  if (primary.kind === "open") {
    let opened = false;
    try { opened = Boolean((await api.sendMessage(group.tabId, { type: OPEN_WORKSPACE_REQUEST }) as { opened?: unknown } | null)?.opened); } catch { opened = false; }
    if (!opened) {
      // Content script hilang di antara pembacaan dan klik: muat ulang dan buka saat siap.
      await api.storeOpenRequest({ at: api.now() });
      await api.reload(group.tabId);
    }
  } else {
    await api.storeOpenRequest({ at: api.now() });
    await api.reload(group.tabId);
  }
  api.close();
}

// --- DOM ------------------------------------------------------------------------------------------

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

function iconMark(name: string): HTMLElement {
  const mark = el("span");
  mark.setAttribute("data-icon", name);
  mark.setAttribute("aria-hidden", "true");
  return mark;
}

function runBadgeEl(state: ExecutionState): HTMLElement {
  const badge = el("span", "run", EXECUTION_LABEL[state]);
  badge.dataset.tone = state === "running" || state === "completed" ? "ok" : state === "waiting" || state === "paused" ? "warn" : "";
  return badge;
}

export function renderRemoteGroups(list: HTMLElement, view: RemoteView, onGo: (g: RemoteGroup) => void, onReload: (g: RemoteGroup) => void): void {
  const items = view.groups.map((g) => {
    const li = el("li", "remote-tab");
    li.dataset.tabId = String(g.tabId);
    const head = el("div", "remote-tab__head");
    const name = el("span", "kp-with-icon remote-tab__place");
    name.append(iconMark("location"), el("span", "", g.place));
    if (g.current) name.append(el("span", "remote-tab__tag", REMOTE_TEXT.thisTab));
    if (g.status === "stale") {
      head.append(name, el("span", "note remote-tab__note", REMOTE_TEXT.notRespondingRow));
      const reload = el("button", "kp-btn kp-btn--sm");
      reload.type = "button";
      reload.append(iconMark("refresh"), document.createTextNode(REMOTE_TEXT.reload));
      reload.setAttribute("aria-label", REMOTE_TEXT.reloadTab(g.place));
      reload.addEventListener("click", () => onReload(g));
      head.append(reload);
      li.append(head);
      return li;
    }
    const go = el("button", "remote-tab__go");
    go.type = "button";
    go.setAttribute("aria-label", REMOTE_TEXT.goToTab(g.place, g.current));
    go.append(name, el("span", "note", g.status === "loading" ? REMOTE_TEXT.loadingRow : g.activities.length ? "" : REMOTE_TEXT.nothingRunning), iconMark("next"));
    go.addEventListener("click", () => onGo(g));
    head.append(go);
    li.append(head);
    if (g.activities.length) {
      const acts = el("ul", "remote-acts");
      acts.setAttribute("aria-label", g.place);
      for (const a of g.activities) {
        const row = el("li", "monitor-row");
        row.dataset.feature = a.feature;
        const label = el("span", "kp-with-icon monitor-name");
        label.append(iconMark(a.icon), el("span", "", a.label));
        row.append(label, runBadgeEl(a.state));
        acts.append(row);
      }
      li.append(acts);
    }
    return li;
  });
  list.replaceChildren(...items);
}

export { WORKSPACE_OPEN_REQUEST_KEY };
