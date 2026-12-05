// Unified Workspace (R6.1): satu panel per tab game, bisa digeser & dilipat, dengan Overview, Activities, dan
// Settings. Workspace hanya PRESENTASI: tidak pernah memulai/menghentikan mesin. Setiap tampilan dipasang dengan
// `life.child()` dan dilepas saat berganti tampilan, jadi tampilan yang ditutup tidak menyisakan listener.
//
// Status yang ditampilkan berasal dari registri run-state TAB INI (bukti mesin lokal), bukan gabungan lintas tab.
import { isDevBuild } from "../build-info.ts";
import { resetHudPositions } from "../draggable.ts";
import { HUD_PANELS, positionEntries, type HudPanel } from "../hud-registry.ts";
import { refreshDock } from "../hud-dock.ts";
import { bindMinimize, minimizeStorageKey, switchRow } from "../hud-shell.ts";
import { escapeHtml } from "../html.ts";
import { icon, type IconName } from "../icons/icon.ts";
import { startFeature, type Lifecycle } from "../lifecycle.ts";
import { isKampungMapPath, watchGameContext, type GameContext } from "../game-context.ts";
import { localRunStates, RUN_FEATURES, type RunStates } from "../run-state.ts";
import { applyTabSelection, bindTabKeyboard } from "../tabs.ts";
import { DEFAULT_THEME, isTheme, saveTheme, THEME_ATTR, THEME_STORAGE_KEY, type Theme } from "../theme.ts";
import { EXECUTION_LABEL, UI_TEXT, type ExecutionState } from "../ui-text.ts";
import { parseUpdateCache, UPDATE_DOWNLOAD_URL, UPDATE_TEXT, updateState, type UpdateCache } from "../update-check.ts";
import { clampPanelWidth, mountWorkspaceDock, PANEL_WIDTH, type WorkspaceDock } from "./dock.ts";
import { WORKSPACE_DOCK_POS_KEY, WORKSPACE_POS_KEY } from "./flags.ts";
import { workspaceHost, type WorkspaceHost } from "./host.ts";
import {
  navOnContext, navOpenActivity, navSelect, parseFollow, parseNav, serializeNav, WORKSPACE_VIEWS,
  type NavState, type WorkspaceView
} from "./model.ts";
import { shouldYieldToNativePanel, type Rect } from "./placement.ts";
import { parseStoredOpenRequest, startOpenRequestResponder, WORKSPACE_OPEN_REQUEST_KEY, type OpenWorkspaceRequest } from "./open-request.ts";
import { WORKSPACE_TEXT as T } from "./text.ts";
import { webAboutHtml, webNoticeHtml, type WebUiStatus } from "./web-account-ui.ts";
import {
  accountsNeedingSync, parseGameNickname, parseWebState, WEB_STATE_KEY, WEB_TEXT, type WebAccountAction, type WebAccountState
} from "../web-account.ts";

export const WORKSPACE_ROOT_ID = "ks-workspace";
export const WORKSPACE_NAV_KEY = "ks_workspace_nav";
export const WORKSPACE_FOLLOW_KEY = "ks_workspace_follow";
/** Stay online (presence polling). Kunci & bawaan sama dengan fitur presence (`STORAGE_ENABLED`, aktif bila bukan false). */
export const STAY_ONLINE_KEY = "ks_presence_toa_enabled";

const VIEW_ICON: Readonly<Record<WorkspaceView, IconName>> = { overview: "overview", activities: "list", settings: "settings" };

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage diblokir */ }
}

/** Label konteks di header: area aktivitas workspace > rute aktivitas > beranda/halaman lain. */
export function contextLabel(ctx: GameContext, areaActivity: string | null, extraLabel?: (id: string) => string | undefined): string {
  const label = (id: string): string => HUD_PANELS.find((p) => p.id === id)?.label ?? extraLabel?.(id) ?? id;
  if (areaActivity) return T.contextArea(label(areaActivity));
  if (!ctx.known) return T.contextUnknown;
  if (ctx.activity) return label(ctx.activity);
  return isKampungMapPath(ctx.path) ? T.contextHome : T.contextOther;
}

function badgeHtml(state: ExecutionState | undefined): string {
  if (!state || state === "ready") return "";
  const attr = state === "running" ? ' data-live="true"' : state === "waiting" || state === "paused" ? ' data-state="waiting"' : "";
  return `<span class="ks-hud__badge"${attr}>${escapeHtml(EXECUTION_LABEL[state])}</span>`;
}

function shellMarkup(): string {
  const tabs = WORKSPACE_VIEWS.map((v) => `
      <button type="button" role="tab" class="ks-hud__tab kp-with-icon" id="ks-ws-tab-${v}" data-view="${v}" aria-selected="false" tabindex="-1">${icon(VIEW_ICON[v], { size: "sm" })}${T.tabs[v]}</button>`).join("");
  const panels = WORKSPACE_VIEWS.map((v) => `
      <section id="ks-ws-panel-${v}" role="tabpanel" aria-labelledby="ks-ws-tab-${v}" class="ks-hud__stack" hidden></section>`).join("");
  return `
    <header id="ks-ws-drag" class="ks-hud__header">
      <div class="ks-hud__heading">
        <h2 id="ks-ws-title" class="ks-hud__title"><span class="kp-wordmark" aria-hidden="true">pocket<span class="kp-wordmark__dot">.</span></span><span class="kp-sr-only">${T.title}</span></h2>
        <span id="ks-ws-context" class="ks-hud__badge" title="${T.contextLabel}"></span>
        <span id="ks-ws-running" class="ks-hud__badge" data-live="true" hidden></span>
      </div>
      <button id="ks-ws-min" class="ks-hud__icon" type="button" aria-controls="ks-ws-body"></button>
    </header>
    <div id="ks-ws-body" class="ks-hud__body ks-hud__stack">
      <div id="ks-ws-web" class="ks-hud__stack" hidden></div>
      <div id="ks-ws-update" class="kp-callout" data-tone="warn" role="status" hidden></div>
      <div class="ks-hud__tabs" role="tablist" aria-label="${T.tablistLabel}">${tabs}
      </div>${panels}
    </div>`;
}

export interface WorkspaceOptions {
  host?: WorkspaceHost;
  runStates?: Pick<typeof localRunStates, "snapshot" | "subscribe">;
  storage?: { get(keys: string[], cb: (items: Record<string, unknown>) => void): void; set(items: Record<string, unknown>, cb?: () => void): void } | null;
  /** Versi build terbaru di server (bawaan: pesan `ks_extension_latest` ke service worker). */
  latestVersion?: (() => Promise<unknown>) | null;
  /** Aksi akun web (bawaan: pesan `ks_web_account` ke service worker). */
  webAccount?: ((action: WebAccountAction) => Promise<unknown>) | null;
  onStorageChanged?: { addListener(fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void; removeListener(fn: (changes: Record<string, { newValue?: unknown }>, area: string) => void): void } | null;
}

/** Jalankan workspace di tab ini. Dipanggil sekali dari entrypoint content script. */
export function startWorkspace(options: WorkspaceOptions = {}): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  const host = options.host ?? workspaceHost;
  const runStates = options.runStates ?? localRunStates;
  const chromeStorage = typeof chrome !== "undefined" ? chrome.storage : undefined;
  const storage = options.storage !== undefined ? options.storage : chromeStorage?.local ?? null;
  const onStorageChanged = options.onStorageChanged !== undefined ? options.onStorageChanged : chromeStorage?.onChanged ?? null;
  const latestVersion = options.latestVersion !== undefined
    ? options.latestVersion
    : typeof chrome !== "undefined" && chrome.runtime?.sendMessage
      ? () => chrome.runtime.sendMessage({ type: "ks_extension_latest" })
      : null;
  const webAccount = options.webAccount !== undefined
    ? options.webAccount
    : typeof chrome !== "undefined" && chrome.runtime?.sendMessage
      ? (action: WebAccountAction) => chrome.runtime.sendMessage({ type: "ks_web_account", action })
      : null;
  const currentVersion = typeof chrome !== "undefined" && chrome.runtime?.getManifest ? chrome.runtime.getManifest().version : "";

  return startFeature((life) => {
    let nav: NavState = parseNav(readStorage(WORKSPACE_NAV_KEY));
    let follow = parseFollow(readStorage(WORKSPACE_FOLLOW_KEY));
    let ctx: GameContext = { path: "", activity: null, known: false };
    /** Aktivitas workspace yang areanya sedang terbuka (konteks untuk navigasi). */
    let areaActivity: string | null = null;
    let root: HTMLElement | null = null;
    let viewLife: Lifecycle | null = null;
    let mounted: string | null = null;
    /** Isi terakhir per panel tampilan (R6.2C); dikosongkan setiap kali tampilan diganti (renderNav). */
    const panelHtml = new Map<HTMLElement, string>();
    let dock: WorkspaceDock | null = null;
    /** R7A.2: fokus yang dipindahkan setelah tampilan berikutnya terpasang ("activity" atau "row:<id>"). */
    let pendingFocus: string | null = null;
    /** Hasil cek versi: undefined = belum selesai, null = gagal/tidak tersedia. */
    let update: UpdateCache | null | undefined;
    /** Akun web (null = belum dibaca dari service worker). */
    let web: WebAccountState | null = null;
    const webUi: WebUiStatus = { busy: null, message: null, failed: false };
    let stopPairPoll: (() => void) | null = null;
    /** Akun game yang login di browser ini (GET /api/game/me); null = belum diketahui. */
    let gameNick: string | null = null;
    /** Sudah dicek sejak tab terakhir terlihat (hasil null tidak dicek ulang tiap render). */
    let gameNickChecked = false;

    const q = <E extends HTMLElement = HTMLElement>(sel: string): E | null => root?.querySelector<E>(sel) ?? null;
    const currentArea = (): string | null =>
      host.list().find((a) => a.available && a.activity.followsContext !== false)?.activity.id ?? null;

    function setNav(next: NavState): void {
      nav = next;
      writeStorage(WORKSPACE_NAV_KEY, serializeNav(nav));
      renderNav();
    }

    /** Peringatan "Update available" di atas tab + baris Latest di About (bila Settings terpasang). */
    function renderUpdate(): void {
      const state = update ? updateState(currentVersion, update.latest) : "unknown";
      const notice = q("#ks-ws-update");
      if (notice) {
        const show = state === "outdated" && Boolean(update);
        notice.hidden = !show;
        notice.innerHTML = show && update
          ? `<span data-icon="warning">${icon("warning", { size: "sm" })}</span><div><b>${escapeHtml(UPDATE_TEXT.noticeTitle)}</b> ` +
            `${escapeHtml(UPDATE_TEXT.noticeBody(currentVersion, update.latest))}` +
            `<div class="kp-callout__actions"><a class="kp-btn kp-btn--sm kp-with-icon" href="${UPDATE_DOWNLOAD_URL}" target="_blank" rel="noopener noreferrer">${icon("export", { size: "sm" })}${escapeHtml(UPDATE_TEXT.download)}</a></div></div>`
          : "";
      }
      const latestEl = q("#ks-ws-about-latest");
      if (latestEl) {
        latestEl.textContent = update === undefined ? UPDATE_TEXT.checking
          : update === null ? UPDATE_TEXT.unavailable
          : `${update.latest} · ${state === "outdated" ? UPDATE_TEXT.outdated : UPDATE_TEXT.upToDate}`;
        latestEl.classList.toggle("ks-hud__tone-warn", state === "outdated");
      }
    }

    function renderWeb(): void {
      const box = q("#ks-ws-web");
      if (box) {
        const markup = webNoticeHtml(web, webUi, gameNick);
        box.hidden = !markup;
        if (box.innerHTML !== markup) {
          box.innerHTML = markup;
          fillPairCode(box);
        }
      }
      const about = q("#ks-ws-about-account");
      if (about) about.innerHTML = webAboutHtml(web, webUi);
      schedulePairPoll();
      if (!gameNickChecked && web && accountsNeedingSync(web).length > 0) loadGameNick();
    }

    /** Hanya dibaca saat ada sesi web kedaluwarsa: menentukan apakah Sync dari browser ini membantu. */
    function loadGameNick(): void {
      gameNickChecked = true;
      void fetch("/api/game/me", { credentials: "same-origin", headers: { accept: "application/json" } })
        .then((res) => (res.ok ? res.json() : null))
        .then(parseGameNickname, () => null)
        .then((nick) => {
          if (life.disposed || nick === gameNick) return;
          gameNick = nick;
          renderWeb();
        });
    }

    /** Kode pairing hanya di shadow root tertutup (tidak terbaca skrip halaman game). */
    function fillPairCode(box: HTMLElement): void {
      const slot = box.querySelector<HTMLElement>("[data-ws-pair-code]");
      const code = web?.mode === "pairing" ? web.pairing?.code : null;
      if (!slot || !code || typeof slot.attachShadow !== "function") return;
      try {
        slot.attachShadow({ mode: "closed" }).textContent = code;
      } catch { /* sudah terpasang */ }
    }

    function applyWebResult(res: unknown): void {
      const r = typeof res === "object" && res !== null ? res as Record<string, unknown> : null;
      if (r && "state" in r) web = parseWebState(r.state);
      const message = typeof r?.message === "string" ? r.message.slice(0, 300) : null;
      webUi.message = message;
      webUi.failed = Boolean(message) && r?.ok !== true;
    }

    function webAction(action: WebAccountAction, busy: WebUiStatus["busy"] = null): void {
      if (!webAccount) return;
      if (busy) { webUi.busy = busy; webUi.message = null; renderWeb(); }
      let pending: Promise<unknown>;
      try { pending = webAccount(action); } catch { pending = Promise.reject(new Error("context")); }
      void pending.then(applyWebResult, () => {
        if (busy) { webUi.message = WEB_TEXT.failed; webUi.failed = true; }
      }).then(() => {
        if (life.disposed) return;
        if (busy) webUi.busy = null;
        renderWeb();
      });
    }

    /** Selama pairing: tanya service worker tiap 3 dtk (hanya saat tab terlihat). */
    function schedulePairPoll(): void {
      const pairing = web?.mode === "pairing";
      if (!pairing) { stopPairPoll?.(); stopPairPoll = null; return; }
      if (stopPairPoll || document.visibilityState === "hidden") return;
      stopPairPoll = life.timeout(() => { stopPairPoll = null; webAction("pairPoll"); }, 3000);
    }

    /** Aksi akun web hanya dari klik pengguna sungguhan (bukan click() skrip halaman game). */
    function onWebAction(action: string, e: MouseEvent): boolean {
      if (!action.startsWith("web-")) return false;
      if (!e.isTrusted) return true;
      if (action === "web-connect") webAction("pairStart", "connect");
      else if (action === "web-guest") webAction("guest");
      else if (action === "web-open") webAction("pairOpen");
      else if (action === "web-cancel") webAction("pairCancel");
      else if (action === "web-sync") webAction("syncCookie", "sync");
      else if (action === "web-disconnect") webAction("unlink");
      else return false;
      return true;
    }

    function checkLatest(): void {
      if (!latestVersion) { update = null; renderUpdate(); return; }
      let pending: Promise<unknown>;
      try { pending = latestVersion(); } catch { pending = Promise.resolve(null); }
      void pending.then(parseUpdateCache, () => null).then((res) => {
        if (life.disposed) return;
        update = res;
        renderUpdate();
      });
    }

    function renderHeader(states: RunStates = runStates.snapshot()): void {
      const chip = q("#ks-ws-context");
      if (chip) chip.textContent = contextLabel(ctx, areaActivity, (id) => host.get(id)?.activity.label);
      const running = RUN_FEATURES.filter((f) => states[f] === "running").length;
      dock?.setRunning(running);
      const runEl = q("#ks-ws-running");
      if (runEl) {
        runEl.hidden = running === 0;
        runEl.textContent = running ? T.runningCount(running) : "";
      }
    }

    /** Pasang tampilan untuk state navigasi saat ini (hanya bila berubah). */
    function renderNav(): void {
      if (!root) return;
      applyTabSelection(WORKSPACE_VIEWS, nav.view, (id) => q(`#ks-ws-tab-${id}`));
      for (const v of WORKSPACE_VIEWS) {
        const panel = q(`#ks-ws-panel-${v}`);
        if (panel) panel.hidden = v !== nav.view;
      }
      const open = nav.view === "activities" && nav.activity && host.get(nav.activity) ? nav.activity : null;
      const key = nav.view === "activities" ? `activities:${open ?? ""}` : nav.view;
      if (key === mounted) { applyPendingFocus(); return; }
      if (!(nav.view === "activities" && open === "usaha")) host.setPanelWide(false);
      viewLife?.dispose();
      panelHtml.clear();
      for (const v of WORKSPACE_VIEWS) {
        const panel = q(`#ks-ws-panel-${v}`);
        if (panel) panel.innerHTML = "";
      }
      mounted = key;
      viewLife = life.child();
      const panel = q(`#ks-ws-panel-${nav.view}`);
      if (!panel) return;
      if (nav.view === "overview") mountOverview(panel, viewLife);
      else if (nav.view === "settings") mountSettings(panel, viewLife);
      else if (open) mountActivity(panel, open, viewLife);
      else mountActivityList(panel, viewLife);
      refreshDock();
      dock?.relayout();
      applyPendingFocus();
    }

    /**
     * R6.2C: tulis ulang daftar hanya bila isinya berubah. Pembaruan state yang tidak mengubah daftar (laporan
     * eksekusi berulang, ketersediaan yang sama) tidak membuat ulang tombol di bawah kursor.
     */
    function setPanelHtml(panel: HTMLElement, html: string): void {
      if (panelHtml.get(panel) === html) return;
      panelHtml.set(panel, html);
      panel.innerHTML = html;
    }


    /** Klik delegasi di dalam panel tampilan (dilepas bersama tampilan). */
    function onAction(panel: HTMLElement, vl: Lifecycle, fn: (action: string, el: HTMLElement, e: MouseEvent) => void): void {
      vl.listen<MouseEvent>(panel, "click", (e) => {
        const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-ws-action]");
        if (!el || !panel.contains(el)) return;
        e.preventDefault();
        e.stopPropagation();
        fn(el.dataset.wsAction ?? "", el, e);
      });
    }

    /**
     * R7A.2: satu baris navigasi penuh (tombol) dengan chevron, menggantikan tombol "Open" terpisah. Nama yang
     * dapat diakses = isi baris (nama aktivitas, petunjuk, status).
     */
    function navRow(p: HudPanel, state: ExecutionState | undefined, hint: string): string {
      return `<button type="button" class="ks-hud__nav-row" data-ws-action="open" data-id="${escapeHtml(p.id)}" data-activity="${escapeHtml(p.id)}">` +
        `<span class="kp-with-icon">${icon(p.icon, { size: "sm" })}<span class="ks-hud__strong">${escapeHtml(p.label)}</span></span>` +
        `<span class="ks-hud__inline">${hint ? `<span class="ks-hud__small ks-hud__tone-muted">${escapeHtml(hint)}</span>` : ""}${badgeHtml(state)}${icon("next", { size: "sm" })}</span></button>`;
    }

    function openFromList(id: string): void {
      pendingFocus = "activity";
      setNav(navOpenActivity(nav, id));
    }

    function mountOverview(panel: HTMLElement, vl: Lifecycle): void {
      // R7A.2/R7B: Overview = status tab ini + bagian milik fitur (status harian "Today"). Lokasi sudah ada di chip header.
      panel.innerHTML = `<div id="ks-ws-overview-status" class="ks-hud__stack"></div><div id="ks-ws-overview-sections" class="ks-hud__stack"></div>`;
      const statusEl = panel.querySelector<HTMLElement>("#ks-ws-overview-status")!;
      const sectionsEl = panel.querySelector<HTMLElement>("#ks-ws-overview-sections")!;
      const render = (states: RunStates): void => {
        const rows = RUN_FEATURES.filter((f) => states[f] && states[f] !== "ready").map((f) => {
          const p = HUD_PANELS.find((x) => x.runFeature === f);
          if (!p) return "";
          if (host.get(p.id)) return navRow(p, states[f], "");
          return `<div class="ks-hud__row"><span class="kp-with-icon">${icon(p.icon, { size: "sm" })}<span>${escapeHtml(p.label)}</span></span>${badgeHtml(states[f])}</div>`;
        }).filter(Boolean);
        setPanelHtml(statusEl, `
          <div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="ks-ws-running-title">
            <div class="ks-hud__label" id="ks-ws-running-title">${T.thisTabTitle}</div>
            <div class="ks-hud__list" id="ks-ws-running-list">${rows.length ? rows.join("") : `<span class="ks-hud__tone-muted">${T.nothingRunning}</span>`}</div>
          </div>`);
      };
      render(runStates.snapshot());
      vl.add(runStates.subscribe(render));
      // Bagian fitur dipasang sekali per Overview (dan ulang bila daftar bagian berubah), dengan lifecycle sendiri.
      let sectionLife: Lifecycle | null = null;
      let sectionKey = "";
      const mountSections = (): void => {
        const list = host.sections();
        const key = list.map((x) => x.id).join(",");
        if (key === sectionKey) return;
        sectionKey = key;
        sectionLife?.dispose();
        sectionLife = vl.child();
        sectionsEl.innerHTML = "";
        for (const section of list) {
          const box = document.createElement("div");
          box.dataset.wsSection = section.id;
          sectionsEl.appendChild(box);
          try { section.mount(box, sectionLife); } catch { /* bagian rusak tidak merusak Overview */ }
        }
      };
      mountSections();
      vl.add(host.subscribe(() => { render(runStates.snapshot()); mountSections(); }));
      onAction(statusEl, vl, (action, el) => {
        if (action === "open" && el.dataset.id) openFromList(el.dataset.id);
      });
    }

    function mountActivityList(panel: HTMLElement, vl: Lifecycle): void {
      // R7A.2: baris navigasi penuh, dikelompokkan menurut ketersediaan. Aktivitas yang tidak tersedia tetap
      // terlihat (dapat ditemukan) dengan tempatnya, bukan "Not on this page" berulang.
      const render = (states: RunStates): void => {
        const activities: HudPanel[] = [
          ...HUD_PANELS.filter((p) => p.kind !== "workspace"),
          ...host.list()
            .filter((entry) => !HUD_PANELS.some((p) => p.id === entry.activity.id))
            .map((entry): HudPanel => ({
              id: entry.activity.id,
              label: entry.activity.label,
              icon: entry.activity.icon,
              kind: "persistent",
              posKeys: [],
              area: entry.activity.area,
              inWorkspace: true
            }))
        ];
        const stateOf = (p: HudPanel): ExecutionState | undefined => (p.runFeature ? states[p.runFeature] : undefined);
        const active = (p: HudPanel): boolean => { const st = stateOf(p); return Boolean(st) && st !== "ready"; };
        const inside = activities.filter((p) => host.get(p.id));
        const here = inside.filter((p) => host.get(p.id)!.available || active(p)).map((p) => navRow(p, stateOf(p), ""));
        const elsewhere = inside.filter((p) => !host.get(p.id)!.available && !active(p)).map((p) => navRow(p, stateOf(p), p.area ?? ""));
        const others = activities.filter((p) => !host.get(p.id)).map((p) => {
          const where = p.where ? T.ownPanel(p.where) : T.ownPanelEverywhere;
          return `<div class="ks-hud__row"><span class="kp-with-icon">${icon(p.icon, { size: "sm" })}<span class="ks-hud__strong">${escapeHtml(p.label)}</span></span><span class="ks-hud__inline"><span class="ks-hud__small ks-hud__tone-muted">${escapeHtml(where)}</span>${badgeHtml(stateOf(p))}</span></div>`;
        });
        const group = (id: string, title: string, rows: string[]): string => rows.length
          ? `<div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="${id}"><div class="ks-hud__label" id="${id}">${title}</div><div class="ks-hud__list">${rows.join("")}</div></div>`
          : "";
        setPanelHtml(panel, `<div class="ks-hud__stack" id="ks-ws-activity-list">${group("ks-ws-group-here", T.groupHere, here)}${group("ks-ws-group-elsewhere", T.groupElsewhere, elsewhere)}${group("ks-ws-group-other", T.groupOtherPanels, others)}</div>`);
      };
      render(runStates.snapshot());
      vl.add(runStates.subscribe(render));
      vl.add(host.subscribe(() => render(runStates.snapshot())));
      onAction(panel, vl, (action, el) => {
        if (action === "open" && el.dataset.id) openFromList(el.dataset.id);
      });
    }

    function mountActivity(panel: HTMLElement, id: string, vl: Lifecycle): void {
      const entry = host.get(id);
      if (!entry) return;
      const runFeature = HUD_PANELS.find((p) => p.id === id)?.runFeature;
      const shellBadge = entry.activity.runBadge === "shell" && runFeature ? runFeature : null;
      panel.innerHTML = `
        <div class="ks-hud__row">
          <button type="button" data-ws-action="back" class="kp-btn kp-btn--sm kp-btn--back">${icon("back", { size: "sm" })}${T.backToActivities}</button>
          ${shellBadge ? `<span id="ks-ws-activity-badge"></span>` : ""}
        </div>
        <div id="ks-ws-activity-view" class="ks-hud__stack ks-hud__scroll" tabindex="-1" aria-label="${escapeHtml(entry.activity.label)}"></div>`;
      if (shellBadge) {
        const badgeEl = panel.querySelector<HTMLElement>("#ks-ws-activity-badge");
        const paint = (states: RunStates): void => { if (badgeEl) badgeEl.innerHTML = badgeHtml(states[shellBadge]); };
        paint(runStates.snapshot());
        vl.add(runStates.subscribe(paint));
      }
      onAction(panel, vl, (action) => {
        if (action === "back") {
          pendingFocus = `row:${id}`;
          setNav(navOpenActivity(nav, null));
        }
      });
      const container = panel.querySelector<HTMLElement>("#ks-ws-activity-view");
      if (container) {
        vl.add(() => { container.innerHTML = ""; });
        entry.activity.mount(container, vl);
      }
    }

    /** R7A.2: fokus setelah Open/Back (tidak tertinggal di <body>). Hanya setelah tindakan pengguna. */
    function applyPendingFocus(): void {
      const target = pendingFocus;
      pendingFocus = null;
      if (!target || !root) return;
      if (target === "activity") {
        const view = q("#ks-ws-activity-view");
        const heading = view?.querySelector<HTMLElement>("h3");
        if (heading) {
          heading.tabIndex = -1;
          heading.focus();
        } else view?.focus();
      } else if (target.startsWith("row:")) {
        const rowId = target.slice(4);
        const row = [...(root.querySelectorAll<HTMLElement>('#ks-ws-activity-list [data-ws-action="open"]'))].find((b) => b.dataset.id === rowId);
        (row ?? q("#ks-ws-tab-activities"))?.focus();
      }
    }

    function mountSettings(panel: HTMLElement, vl: Lifecycle): void {
      const theme = (): Theme => {
        const v = document.documentElement?.getAttribute?.(THEME_ATTR);
        return isTheme(v) ? v : DEFAULT_THEME;
      };
      const manifest = typeof chrome !== "undefined" && chrome.runtime?.getManifest ? chrome.runtime.getManifest() : null;
      const positions = positionEntries().map((e) => `
            <div class="ks-hud__row"><span class="kp-with-icon">${icon(e.icon, { size: "sm" })}<span class="ks-hud__inline"><span class="ks-hud__strong">${escapeHtml(e.label)}</span>${e.where ? `<span class="ks-hud__small ks-hud__tone-muted">${escapeHtml(e.where)}</span>` : ""}</span></span>` +
        `<button type="button" class="ks-hud__icon" data-ws-action="reset-position" data-id="${escapeHtml(e.id)}" aria-label="${escapeHtml(e.resetLabel)}" title="${escapeHtml(e.resetLabel)}">${icon("reset", { size: "sm" })}</button></div>`).join("");
      // R7A.2: satu lokasi utama untuk setiap preferensi global (popup minimal tidak lagi punya Settings).
      panel.innerHTML = `
        <div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="ks-ws-appearance-title">
          <div class="ks-hud__label" id="ks-ws-appearance-title">${T.appearanceTitle}</div>
          <div class="ks-hud__row"><span class="ks-hud__small" id="ks-ws-theme-label">${T.themeTitle}</span>
          <div class="kp-seg kp-seg--buttons" role="group" aria-labelledby="ks-ws-theme-label">
            <button type="button" class="kp-with-icon" data-ws-action="theme" data-theme="light" aria-pressed="false">${icon("themeLight", { size: "sm" })}${T.themeLight}</button>
            <button type="button" class="kp-with-icon" data-ws-action="theme" data-theme="dark" aria-pressed="false">${icon("themeDark", { size: "sm" })}${T.themeDark}</button>
          </div></div>
          <div id="ks-ws-theme-error" class="ks-hud__small ks-hud__tone-warn" role="alert" hidden>${T.themeSaveFailed}</div>
        </div>
        <div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="ks-ws-behaviour-title">
          <div class="ks-hud__label" id="ks-ws-behaviour-title">${T.behaviourTitle}</div>
          ${switchRow("ks-ws-follow", T.followTitle, follow, { desc: T.followHint })}
          ${switchRow("ks-ws-stay-online", T.stayOnlineTitle, true, { desc: T.stayOnlineHint })}
          <div id="ks-ws-stay-online-error" class="ks-hud__small ks-hud__tone-warn" role="alert" hidden>${T.saveFailed}</div>
        </div>
        <div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="ks-ws-positions-title">
          <div class="ks-hud__label" id="ks-ws-positions-title">${T.positionsTitle}</div>
          <div class="ks-hud__list">${positions}</div>
          <button type="button" class="kp-btn kp-btn--sm" data-ws-action="reset-all-positions">${icon("reset", { size: "sm" })}${T.resetAllPositions}</button>
          <div id="ks-ws-positions-status" class="ks-hud__small ks-hud__tone-muted" role="status"></div>
          <div class="ks-hud__small ks-hud__tone-muted">${T.positionsTip}</div>
        </div>
        <div class="ks-hud__section ks-hud__stack" role="group" aria-labelledby="ks-ws-about-title">
          <div class="ks-hud__label" id="ks-ws-about-title">${T.aboutTitle}</div>
          <div class="ks-hud__row"><span class="ks-hud__small ks-hud__tone-muted">${T.aboutVersion}</span><span class="ks-hud__small" id="ks-ws-about-version">${escapeHtml(manifest?.version ?? "–")}</span></div>
          <div id="ks-ws-about-account" class="ks-hud__stack"></div>
          <div class="ks-hud__row"><span class="ks-hud__small ks-hud__tone-muted">${UPDATE_TEXT.latest}</span><span class="ks-hud__small" id="ks-ws-about-latest" role="status"></span></div>
          <div class="ks-hud__row"><span class="ks-hud__small ks-hud__tone-muted">${T.aboutBuild}</span><span class="ks-hud__small">${isDevBuild() ? T.buildDev : T.buildRelease}</span></div>
        </div>`;
      const syncTheme = (current: Theme = theme()): void => {
        for (const b of panel.querySelectorAll<HTMLElement>('[data-ws-action="theme"]')) b.setAttribute("aria-pressed", String(b.dataset.theme === current));
      };
      syncTheme();
      renderUpdate();
      renderWeb();
      const stayOnline = panel.querySelector<HTMLInputElement>("#ks-ws-stay-online");
      const readStayOnline = (v: unknown): boolean => v !== false;
      storage?.get([STAY_ONLINE_KEY], (res) => {
        if (vl.disposed || !stayOnline) return;
        stayOnline.checked = readStayOnline(res?.[STAY_ONLINE_KEY]);
      });
      // Satu kunci per preferensi (ks_ui_theme lewat shared/theme, ks_presence_toa_enabled): kontrol ini menulis
      // kunci yang sama dan mengikuti perubahan dari tab lain.
      if (onStorageChanged) {
        const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
          if (area !== "local" || !changes) return;
          if (THEME_STORAGE_KEY in changes) {
            const v = changes[THEME_STORAGE_KEY]?.newValue;
            syncTheme(isTheme(v) ? v : DEFAULT_THEME);
          }
          if (STAY_ONLINE_KEY in changes && stayOnline) stayOnline.checked = readStayOnline(changes[STAY_ONLINE_KEY]?.newValue);
        };
        try {
          onStorageChanged.addListener(onChanged);
          vl.add(() => { try { onStorageChanged.removeListener(onChanged); } catch { /* konteks hilang */ } });
        } catch { /* konteks extension tidak valid */ }
      }
      const positionsStatus = panel.querySelector<HTMLElement>("#ks-ws-positions-status");
      const resetPositions = (keys: readonly string[]): void => {
        const moved = resetHudPositions(keys);
        if (positionsStatus) positionsStatus.textContent = moved > 0 ? UI_TEXT.resetDone : UI_TEXT.resetDeferred;
      };
      onAction(panel, vl, (action, el, e) => {
        if (onWebAction(action, e)) return;
        if (action === "theme" && isTheme(el.dataset.theme)) {
          const next = el.dataset.theme;
          void saveTheme(storage, next, () => (typeof chrome !== "undefined" ? chrome.runtime?.lastError : undefined)).then((ok) => {
            if (vl.disposed) return;
            const err = panel.querySelector<HTMLElement>("#ks-ws-theme-error");
            if (err) err.hidden = ok;
          });
        } else if (action === "reset-position") {
          const entry = positionEntries().find((e) => e.id === el.dataset.id);
          if (entry) resetPositions(entry.keys);
        } else if (action === "reset-all-positions") {
          resetPositions(HUD_PANELS.flatMap((p) => p.posKeys));
        }
      });
      const followBox = panel.querySelector<HTMLInputElement>("#ks-ws-follow");
      if (followBox) {
        vl.listen(followBox, "change", () => {
          follow = followBox.checked;
          writeStorage(WORKSPACE_FOLLOW_KEY, follow ? "1" : "0");
        });
      }
      if (stayOnline) {
        vl.listen(stayOnline, "change", () => {
          const next = stayOnline.checked;
          const err = panel.querySelector<HTMLElement>("#ks-ws-stay-online-error");
          if (!storage) { stayOnline.checked = !next; if (err) err.hidden = false; return; }
          storage.set({ [STAY_ONLINE_KEY]: next }, () => {
            const failed = Boolean(typeof chrome !== "undefined" && chrome.runtime?.lastError);
            if (vl.disposed) return;
            if (failed) stayOnline.checked = !next;
            if (err) err.hidden = !failed;
          });
        });
      }
    }

    function onContextChange(): void {
      const next = currentArea();
      const prev = areaActivity;
      areaActivity = next;
      renderHeader();
      dock?.rediscover();
      if (prev !== next) {
        const moved = navOnContext(nav, prev, next, follow);
        if (moved !== nav) return setNav(moved);
      }
      // Aktivitas yang dipulihkan dari storage mungkin baru terdaftar sekarang: pasang bila perlu (idempoten).
      renderNav();
    }

    function mount(): void {
      if (life.disposed || root || !document.body) return;
      // Satu workspace per tab: sisa content script lama (extension dimuat ulang) diganti, bukan digandakan.
      document.getElementById(WORKSPACE_ROOT_ID)?.remove();
      const el = document.createElement("div");
      el.id = WORKSPACE_ROOT_ID;
      el.className = "ks-hud ks-hud--workspace";
      el.setAttribute("role", "region");
      el.setAttribute("aria-label", T.regionLabel);
      // Posisi panel ditentukan dock (menempel pada dock, terbuka ke arah dalam layar).
      Object.assign(el.style, { position: "fixed", width: `${PANEL_WIDTH}px` });
      el.innerHTML = shellMarkup();
      root = el;
      document.body.appendChild(el);
      life.add(() => { el.remove(); root = null; });
      life.add(host.attachRoot(el));
      life.add(() => { viewLife?.dispose(); viewLife = null; mounted = null; });

      for (const v of WORKSPACE_VIEWS) {
        const tab = q(`#ks-ws-tab-${v}`);
        if (tab) tab.onclick = (e) => { e.preventDefault(); setNav(navSelect(nav, v)); };
      }
      life.add(bindTabKeyboard({
        ids: WORKSPACE_VIEWS,
        tab: (id) => q(`#ks-ws-tab-${id}`),
        panelId: (id) => `ks-ws-panel-${id}`,
        select: (id) => setNav(navSelect(nav, id))
      }));
      // R6.2A.1: dilipat = hanya Floating Dock yang terlihat (ikon + jumlah yang berjalan); panel disembunyikan
      // utuh. Kunci lipat & posisi tetap sama. Melipat tidak memulai/menghentikan otomasi apa pun.
      const minimize = bindMinimize({
        button: q("#ks-ws-min"), body: el, storageKey: minimizeStorageKey(WORKSPACE_POS_KEY), mode: "hidden",
        onChange: (minimized) => {
          dock?.syncExpanded();
          const active = document.activeElement;
          if (minimized && (!active || active === document.body || el.contains(active))) dock?.element.focus();
        }
      });
      const panelTargetWidth = (): number => clampPanelWidth(
        host.isPanelWide(),
        window.innerWidth || document.documentElement.clientWidth || 1024
      );
      dock = mountWorkspaceDock(life, {
        panel: el,
        storageKey: WORKSPACE_DOCK_POS_KEY,
        isExpanded: () => !minimize.isMinimized(),
        setExpanded: (expanded) => minimize.set(!expanded),
        panelWidth: panelTargetWidth
      });
      life.add(host.onPanelWideChange(() => {
        if (root) root.style.width = `${panelTargetWidth()}px`;
        dock?.syncExpanded();
      }));
      life.add(() => { dock = null; });
      bindNativePanelYield(life, el, minimize);
      // R7A.2: popup minimal → "Open workspace" (tab ini) atau permintaan tersimpan untuk tab game baru.
      const openFromPopup = (req: OpenWorkspaceRequest): boolean => {
        if (life.disposed) return false;
        minimize.set(false);
        if (req.activity && host.get(req.activity)) setNav(navOpenActivity(nav, req.activity));
        return true;
      };
      life.add(startOpenRequestResponder(openFromPopup));
      storage?.get([WORKSPACE_OPEN_REQUEST_KEY], (res) => {
        const req = parseStoredOpenRequest(res?.[WORKSPACE_OPEN_REQUEST_KEY], Date.now());
        if (!req || life.disposed) return;
        // Diambil sekali: tab game lain yang dimuat kemudian tidak ikut terbuka.
        storage.set({ [WORKSPACE_OPEN_REQUEST_KEY]: null });
        openFromPopup(req);
      });
      // Permintaan buka dari klik pengguna di luar workspace (R6.2C, mis. kompas Diving): bentangkan lalu buka.
      life.add(host.onOpenRequest((id) => {
        if (!host.get(id)) return;
        minimize.set(false);
        setNav(navOpenActivity(nav, id));
      }));

      areaActivity = currentArea();
      renderHeader();
      renderNav();
      checkLatest();
      const webBox = q("#ks-ws-web");
      if (webBox) onAction(webBox, life, (action, _el, e) => { onWebAction(action, e); });
      webAction("state");
      life.listen(document, "visibilitychange", () => {
        if (document.visibilityState !== "visible") return;
        gameNickChecked = false; // akun game bisa berganti saat tab tersembunyi
        webAction("state");
      });
      // Tab lain (pairing selesai, sync, disconnect) memperbarui state publik yang sama.
      if (onStorageChanged) {
        const onWebChanged = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
          if (area !== "local" || !changes || !(WEB_STATE_KEY in changes) || life.disposed) return;
          web = parseWebState(changes[WEB_STATE_KEY]?.newValue);
          renderWeb();
        };
        try {
          onStorageChanged.addListener(onWebChanged);
          life.add(() => { try { onStorageChanged.removeListener(onWebChanged); } catch { /* konteks hilang */ } });
        } catch { /* konteks extension tidak valid */ }
      }
    }

    ctx = watchGameContext(life, (next) => {
      ctx = next;
      onContextChange();
    });
    life.add(host.subscribe(onContextChange));
    life.add(runStates.subscribe((states) => renderHeader(states)));

    if (document.readyState === "loading") life.listen(document, "DOMContentLoaded", mount);
    else mount();
  });
}

/** Panel samping bawaan game yang terbuka (bukan versi kecil `data-min` saat jalan-jalan). */
const NATIVE_PANEL_SELECTOR = 'section[data-testid="panel"]:not([data-min])';
const YIELD_POLL_MS = 400;

/**
 * Workspace mengalah ke panel samping game: saat panel game terbuka dan menumpuk lembar workspace, lembar dilipat
 * ke dock; saat panel game ditutup/dikecilkan, lembar dibuka lagi. Bila pengguna membuka workspace sendiri selama
 * panel game masih terbuka, pilihan itu dihormati sampai panel game ditutup. Hanya mengubah visibilitas, tidak
 * pernah memulai/menghentikan otomasi.
 */
function bindNativePanelYield(life: Lifecycle, sheet: HTMLElement, minimize: { isMinimized(): boolean; set(v: boolean): void }): void {
  let lastSheet: Rect | null = null;
  let yielded = false;
  let userOverride = false;
  const rectOf = (el: Element): Rect => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  };
  life.interval(() => {
    const expanded = !minimize.isMinimized();
    if (expanded) {
      const r = rectOf(sheet);
      if (r.width > 0 && r.height > 0) lastSheet = r;
    }
    const nativeEl = document.querySelector(NATIVE_PANEL_SELECTOR);
    const native = nativeEl ? rectOf(nativeEl) : null;
    const blocking = shouldYieldToNativePanel(native, lastSheet);
    if (blocking) {
      if (yielded && expanded) { yielded = false; userOverride = true; } // dibuka lagi oleh pengguna
      if (!yielded && !userOverride && expanded) { yielded = true; minimize.set(true); }
      return;
    }
    userOverride = false;
    if (yielded) {
      yielded = false;
      if (minimize.isMinimized()) minimize.set(false);
    }
  }, YIELD_POLL_MS);
}
