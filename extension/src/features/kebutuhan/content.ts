// KampungSebelah - Kebutuhan (content script)
// Auto kebutuhan punya satu otak: worker server. Modul ini (1) menampilkan state & setelan akun dari server
// (sama dengan dashboard web), dan (2) selama tab game terbuka, menjadi jalur request game worker: service
// worker meneruskan request yang lolos allowlist lewat Port, tab ini menjalankannya dengan fetch same-origin.
// Tab game ditutup -> Port putus -> server kembali request langsung. Tidak ada keputusan kebutuhan di sini.
import {
  KEBUTUHAN_RELAY_PORT, type KebutuhanLinkIssue, type KebutuhanRemoteResult, type RelayPortEvent
} from "../../core/messaging/contract.ts";
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
import { gameContext, watchGameContext } from "../../shared/game-context.ts";
import { formatDuration } from "../../shared/format.ts";
import { logEntry, type LogEntry, type Tone } from "../../shared/hud-shell.ts";
import { localRunStates, trackRunState } from "../../shared/run-state.ts";
import { WEB_STATE_KEY } from "../../shared/web-account.ts";
import { MESSAGE, type ExecutionState } from "../../shared/ui-text.ts";
import { NEED_META, parseRemoteState, type AutoToggle, type KebutuhanRemoteState, type KeepRunningTarget } from "./engine.ts";
import {
  KEBUTUHAN_TEXT, createKebutuhanHud, mountKebutuhanWorkspaceView,
  type KebutuhanHudController, type KebutuhanHudHandlers, type KebutuhanHudState, type KebutuhanViewModel
} from "./hud.ts";
import { executeRelayRequest, parseRelayRequest } from "./relay-routes.ts";
import { createViewStore, type ViewStore } from "../../shared/view-store.ts";
import { workspaceHost, type WorkspaceActivityHandle, type WorkspaceHost } from "../../shared/workspace/host.ts";

const HUD_VISIBLE_KEY = "ks_kebutuhan_hud_visible";
/** Status server dibaca ulang tiap 15 dtk saat tampilan terbuka, tiap menit bila tidak. */
const POLL_INTERVAL_MS = 15000;
const IDLE_POLL_INTERVAL_MS = 60000;
const PAIR_POLL_MS = 3000;

/** Mode akun web dari balasan ks_web_account (tidak tepercaya). */
function webMode(res: unknown): string | null {
  const state = typeof res === "object" && res !== null ? (res as Record<string, unknown>).state : null;
  const mode = typeof state === "object" && state !== null ? (state as Record<string, unknown>).mode : null;
  return typeof mode === "string" ? mode : null;
}
const PORT_RETRY_MS = 3000;

/** Teks status/log Kebutuhan (CONTENT-GUIDELINES §3). `name` = label NEED_META (istilah game). */
export const KEBUTUHAN_STATUS = {
  asleep: "Character is asleep. Waiting until they wake up.",
  inBrowser: "Running in this browser while the game is open.",
  onServer: "Running on the server.",
  starting: "Starting on the server…",
  stoppedOnServer: "Stopped. Press Start to run it on the server.",
  unlinked: "Kebutuhan needs your ojol.jnck.pl account. Press Connect.",
  connecting: "Approve the connection in the tab that opened.",
  unverified: "Your web account is waiting for admin approval.",
  account: "This game account isn't synced with the web. Sync the cookie in Settings › About.",
  offline: "Can't reach the server. Retrying…",
  handedToBrowser: "Now running in this browser.",
  handedToServer: "Now running on the server.",
  keepOn: (name: string): string => `${name} keeps running when the game is closed`,
  keepOff: (name: string): string => `${name} pauses while the game is closed`,
  webOjolOn: "Auto Ojol started on the server.",
  webOjolOff: "Auto Ojol stopped on the server.",
  needOn: (name: string): string => `${name} turned on`,
  needOff: (name: string): string => `${name} turned off`,
  started: `Started. The server checks needs every ${formatDuration(POLL_INTERVAL_MS)}.`,
  stopped: "Stopped.",
  failed: (error: string): string => `Couldn't update Kebutuhan: ${error}`,
  cycleError: "Couldn't update Kebutuhan. Try again."
} as const;

/** Status eksekusi Kebutuhan: menunggu saat karakter tidur atau worker baru dimulai. */
export function kebutuhanRunState(state: KebutuhanRemoteState | null): ExecutionState {
  if (!state || !state.enabled || state.executor === "off") return state?.worker === "starting" && state.enabled ? "waiting" : "ready";
  return state.asleep ? "waiting" : "running";
}

/** Teks status untuk state server + kondisi tautan tab ini. */
export function kebutuhanStatusMessage(
  state: KebutuhanRemoteState | null,
  issue: KebutuhanLinkIssue
): { text: string; tone?: Tone } {
  if (issue === "unlinked") return { text: KEBUTUHAN_STATUS.unlinked, tone: "warn" };
  if (issue === "unverified") return { text: KEBUTUHAN_STATUS.unverified, tone: "warn" };
  if (issue === "account") return { text: KEBUTUHAN_STATUS.account, tone: "warn" };
  if (!state) return issue === "offline" ? { text: KEBUTUHAN_STATUS.offline, tone: "warn" } : { text: MESSAGE.readyPressStart };
  if (!state.enabled) return { text: MESSAGE.readyPressStart };
  if (state.executor === "off") {
    return state.worker === "starting" ? { text: KEBUTUHAN_STATUS.starting, tone: "wait" } : { text: KEBUTUHAN_STATUS.stoppedOnServer };
  }
  if (state.asleep) return { text: KEBUTUHAN_STATUS.asleep, tone: "wait" };
  return state.executor === "browser" ? { text: KEBUTUHAN_STATUS.inBrowser, tone: "ok" } : { text: KEBUTUHAN_STATUS.onServer, tone: "ok" };
}

/** Halaman tempat Kebutuhan aktif (bukan halaman minigame berat). */
export function isKebutuhanPage(pathname: string): boolean {
  return !pathname.startsWith("/diving") && !pathname.startsWith("/mancing") && !pathname.startsWith("/berburu");
}

function initialHudState(): KebutuhanHudState {
  return {
    config: { enabled: false, enabledNeeds: {}, thresholds: {}, vehicleForced: false, keepRunning: { kebutuhan: true, ojol: true } },
    runState: "ready",
    statusMessage: MESSAGE.readyPressStart,
    needs: {},
    ojolBars: { bensin: null, kendaraan: null, kuota: null },
    canControl: false,
    needsConnect: false,
    webOjolBlocked: false
  };
}

export interface KebutuhanStartOptions {
  /** Presentasi: workspace (bawaan) atau panel lama (hanya dipakai tes perilaku mesin). Tidak pernah keduanya. */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

/** Penyegaran status (GET baca-saja) saat tampilan workspace dipasang paling sering sekali per interval poll. */
export const SHOW_REFRESH_MIN_MS = POLL_INTERVAL_MS;

/** Pengikat presentasi workspace: mesin mengisi `impl` saat boot; sebelum itu tampilan hanya menampilkan pemberitahuan. */
interface WorkspaceLink {
  store: ViewStore<KebutuhanViewModel>;
  activity: WorkspaceActivityHandle;
  impl: (KebutuhanHudHandlers & { onShown(): void }) | null;
  /** Tampilan workspace sedang terpasang. */
  shown: boolean;
}


/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(options: KebutuhanStartOptions = {}): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  console.log("[AutoKebutuhan] Content script v1.0.0 loaded");
  const presentation = options.presentation ?? "workspace";
  const host = options.host ?? workspaceHost;
  return startFeature((life) => {
    let link: WorkspaceLink | null = null;
    if (presentation === "workspace") {
      // Kebutuhan tinggal di workspace sebagai tampilan aktivitas; tidak ada panel terpisah. Terdaftar sejak awal
      // (juga di rute pengecualian) agar daftar Activities lengkap; kontrol tampil setelah mesin boot.
      const store = createViewStore<KebutuhanViewModel>({
        available: false,
        state: initialHudState(),
        logs: []
      });
      const proxy: KebutuhanHudHandlers = {
        onToggleNeed: (key, enabled) => link?.impl?.onToggleNeed(key, enabled),
        onStartStop: () => link?.impl?.onStartStop(),
        onToggleKeepRunning: (target, enabled) => link?.impl?.onToggleKeepRunning(target, enabled),
        onToggleWebOjol: (enabled) => link?.impl?.onToggleWebOjol(enabled),
        onClose: () => {}
      };
      const activity = host.register({
        id: "kebutuhan",
        label: KEBUTUHAN_TEXT.title,
        icon: "kebutuhan",
        followsContext: false,
        mount: (container, viewLife) => {
          mountKebutuhanWorkspaceView(container, proxy, store, viewLife);
          const current = link;
          if (!current) return;
          current.shown = true;
          viewLife.add(() => { current.shown = false; });
          current.impl?.onShown();
        }
      });
      life.add(() => activity.dispose());
      link = { store, activity, impl: null, shown: false };
    }
    let booted = false;
    const boot = (): void => {
      if (booted || life.disposed) return;
      booted = true;
      runKebutuhan(life, link);
    };
    if (isKebutuhanPage(window.location.pathname)) {
      boot();
      return;
    }
    // Dimuat di rute pengecualian: bangun saat konteks pertama kali menjadi rute Kebutuhan (CTX-X01).
    const release = life.add(gameContext().subscribe((next) => {
      if (!next.known || !isKebutuhanPage(next.path)) return;
      release();
      boot();
    }));
  });
}

function runKebutuhan(life: Lifecycle, link: WorkspaceLink | null): void {
  const reportRun = trackRunState(life, "kebutuhan");
  let remote: KebutuhanRemoteState | null = null;
  let issue: KebutuhanLinkIssue = null;
  let busy = false;
  let lastRefreshAt = 0;
  let lastExecutor: KebutuhanRemoteState["executor"] | null = null;
  const logs: LogEntry[] = [];
  let hud: KebutuhanHudController | null = null;
  let routeEligible = isKebutuhanPage(window.location.pathname);

  const running = (): boolean => Boolean(remote?.enabled && remote.worker !== "stopped");
  /** Ojol extension (mesin di tab ini) aktif: dua pengemudi pada akun yang sama tidak boleh berjalan bersamaan. */
  const localOjolActive = (): boolean => {
    const state = localRunStates.snapshot().ojol;
    return state === "running" || state === "waiting";
  };
  /** Ketersediaan kontrol = aturan lama panel: rute Kebutuhan, atau di mana pun selama berjalan. */
  const available = (): boolean => routeEligible || running();

  function hudState(): KebutuhanHudState {
    const status = kebutuhanStatusMessage(remote, issue);
    return {
      config: { enabled: running(), enabledNeeds: remote ? { ...remote.flags, ...remote.vehicleFlags, listrik: remote.listrik } : {},
        vehicleForced: remote?.ojolForced === true, thresholds: remote?.thresholds ?? {},
        keepRunning: remote?.keepRunning ?? { kebutuhan: true, ojol: true } },
      runState: kebutuhanRunState(remote),
      statusMessage: status.text,
      statusTone: status.tone,
      needs: remote?.needs ?? {},
      ojolBars: remote?.bars ?? { bensin: null, kendaraan: null, kuota: null },
      canControl: !busy && remote !== null && issue !== "unlinked" && issue !== "account" && issue !== "unverified",
      needsConnect: issue === "unlinked",
      webOjolBlocked: localOjolActive()
    };
  }

  function updateHUDView(): void {
    const state = hudState();
    reportRun(state.runState);
    hud?.update(state);
    if (link) {
      link.activity.setAvailable(available());
      link.store.set({ available: available(), state, logs: [...logs] });
    }
  }

  function addLog(msg: string, tone?: Tone): void {
    logs.unshift(logEntry(msg, tone));
    if (logs.length > 20) logs.pop();
    hud?.renderLogs(logs);
    if (link) link.store.set({ ...link.store.get(), logs: [...logs] });
  }

  function send(request: Record<string, unknown>): Promise<KebutuhanRemoteResult | null> {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ type: "ks_kebutuhan_remote", ...request }, (response: unknown) => {
          void chrome.runtime.lastError;
          resolve(typeof response === "object" && response !== null ? (response as KebutuhanRemoteResult) : null);
        });
      } catch {
        resolve(null);
      }
    });
  }

  function apply(result: KebutuhanRemoteResult | null): boolean {
    if (life.disposed) return false;
    if (!result) {
      issue = "offline";
      updateHUDView();
      return false;
    }
    issue = result.issue;
    const parsed = result.ok ? parseRemoteState(result.state) : null;
    if (parsed) {
      // Serah terima browser <-> server (bukan mulai/berhenti, yang sudah dicatat aksinya).
      if (lastExecutor && lastExecutor !== "off" && parsed.executor !== "off" && parsed.executor !== lastExecutor) {
        addLog(parsed.executor === "browser" ? KEBUTUHAN_STATUS.handedToBrowser : KEBUTUHAN_STATUS.handedToServer, "info");
      }
      lastExecutor = parsed.executor;
      remote = parsed;
    } else if (!result.ok && result.message) {
      addLog(KEBUTUHAN_STATUS.failed(result.message), "warn");
    }
    updateHUDView();
    return Boolean(parsed);
  }

  // Setelah Connect dari panel ini: tanya service worker tiap 3 dtk sampai persetujuan web masuk
  // (workspace mungkin tidak terbuka). Berhenti saat tertaut, dibatalkan, atau kedaluwarsa.
  let pairPollPending = false;
  function schedulePairPoll(): void {
    if (pairPollPending || life.disposed) return;
    pairPollPending = true;
    life.timeout(() => {
      pairPollPending = false;
      if (life.disposed || issue !== "unlinked") return;
      try {
        chrome.runtime.sendMessage({ type: "ks_web_account", action: "pairPoll" }, (res: unknown) => {
          void chrome.runtime.lastError;
          const mode = webMode(res);
          if (mode === "pairing") schedulePairPoll();
          else if (mode === "linked") void refresh();
        });
      } catch { /* konteks extension tidak valid */ }
    }, PAIR_POLL_MS);
  }

  async function refresh(): Promise<void> {
    lastRefreshAt = Date.now();
    if (!apply(await send({ action: "state" }))) lastRefreshAt = 0;
  }

  async function control(request: Record<string, unknown>, okLog: string): Promise<void> {
    if (busy) return;
    busy = true;
    updateHUDView();
    try {
      if (apply(await send(request))) addLog(okLog, "ok");
    } catch {
      addLog(KEBUTUHAN_STATUS.cycleError, "fail");
    } finally {
      busy = false;
      updateHUDView();
    }
  }

  // Relay: Port terbuka selama tab ini hidup. Service worker memilih tab terakhir sebagai pelaksana.
  function openRelayPort(): void {
    // Hanya frame utama: service worker menolak Port dari subframe (tanpa ini sambung ulang tiap 3 dtk).
    if (life.disposed || typeof chrome === "undefined" || !chrome.runtime?.connect || window.self !== window.top) return;
    let port: chrome.runtime.Port;
    try {
      port = chrome.runtime.connect({ name: KEBUTUHAN_RELAY_PORT });
    } catch {
      return; // Extension dimuat ulang: konteks content script ini sudah tidak valid.
    }
    const onMessage = (message: unknown): void => {
      const event = message as RelayPortEvent | null;
      if (!event || typeof event !== "object") return;
      if (event.type === "relay_status") {
        if (event.online) issue = null;
        else if (event.issue !== "offline") issue = event.issue;
        if (event.online && remote?.executor === "server") void refresh();
        updateHUDView();
        return;
      }
      if (event.type !== "relay_exec") return;
      const req = parseRelayRequest({ ...event, type: "req" });
      const id = typeof event.id === "string" ? event.id : "";
      if (!req) {
        try { port.postMessage({ type: "relay_result", id, error: "rejected" }); } catch { /* putus */ }
        return;
      }
      void executeRelayRequest(req, (input, init) => fetch(input, init)).then((result) => {
        try { port.postMessage({ type: "relay_result", id, ...result }); } catch { /* putus */ }
      });
    };
    port.onMessage.addListener(onMessage);
    let closed = false;
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError;
      if (closed || life.disposed) return;
      // Service worker berhenti/diperbarui: sambung ulang agar relay tetap aktif selama tab terbuka.
      life.timeout(openRelayPort, PORT_RETRY_MS);
    });
    life.add(() => {
      closed = true;
      try { port.disconnect(); } catch { /* sudah putus */ }
    });
  }

  // Visibilitas efektif = pilihan pengguna DAN aturan rute Kebutuhan; tetap tampil selama berjalan agar status
  // & Stop tidak hilang. Penyegaran status hanya saat panel benar-benar berubah menjadi tampil.
  let userVisible = false;
  let shown = false;
  function applyVisibility(visible: boolean = userVisible): void {
    if (link) {
      updateHUDView();
      return;
    }
    userVisible = visible;
    const next = userVisible && available();
    hud?.setVisible(next);
    if (next && !shown) void refresh();
    shown = next;
  }
  watchGameContext(life, (next) => {
    if (!next.known) return;
    routeEligible = isKebutuhanPage(next.path);
    applyVisibility();
  });

  const handlers: KebutuhanHudHandlers = {
    onToggleNeed(key: AutoToggle, enabled) {
      const name = key === "listrik" ? KEBUTUHAN_TEXT.listrik : NEED_META[key].label;
      void control({ action: "need", need: key, enabled }, enabled ? KEBUTUHAN_STATUS.needOn(name) : KEBUTUHAN_STATUS.needOff(name));
    },
    onToggleKeepRunning(target: KeepRunningTarget, enabled) {
      const name = target === "ojol" ? "Auto Ojol" : KEBUTUHAN_TEXT.title;
      void control({ action: "keep", target, enabled }, enabled ? KEBUTUHAN_STATUS.keepOn(name) : KEBUTUHAN_STATUS.keepOff(name));
    },
    onToggleWebOjol(enabled) {
      if (enabled && localOjolActive()) {
        addLog(KEBUTUHAN_TEXT.webOjolBlocked, "warn");
        updateHUDView();
        return;
      }
      void control({ action: "ojol", enabled }, enabled ? KEBUTUHAN_STATUS.webOjolOn : KEBUTUHAN_STATUS.webOjolOff);
    },
    onStartStop() {
      if (issue === "unlinked") {
        // Auto kebutuhan wajib tertaut: mulai pairing (service worker membuka link auto-connect).
        try {
          chrome.runtime.sendMessage({ type: "ks_web_account", action: "pairStart" }, (res: unknown) => {
            void chrome.runtime.lastError;
            if (webMode(res) === "pairing") schedulePairPoll();
          });
          addLog(KEBUTUHAN_STATUS.connecting, "info");
        } catch {
          addLog(KEBUTUHAN_STATUS.cycleError, "fail");
        }
        return;
      }
      const stop = running();
      void control({ action: stop ? "stop" : "start" }, stop ? KEBUTUHAN_STATUS.stopped : KEBUTUHAN_STATUS.started);
    },
    onClose() {
      applyVisibility(false);
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.set({ [HUD_VISIBLE_KEY]: false });
      }
    }
  };

  function init(): void {
    if (life.disposed) return;
    if (link) {
      const wsLink = link;
      wsLink.impl = {
        ...handlers,
        onShown() {
          if (Date.now() - lastRefreshAt >= SHOW_REFRESH_MIN_MS) void refresh();
        }
      };
      life.add(() => { wsLink.impl = null; });
      if (wsLink.shown) wsLink.impl.onShown();
    } else {
      hud = createKebutuhanHud(handlers, life);
    }

    if (hud && typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.get([HUD_VISIBLE_KEY], (res) => {
        if (life.disposed) return;
        applyVisibility(Boolean(res?.[HUD_VISIBLE_KEY]));
      });
      if (chrome.storage.onChanged) {
        const onStorageChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
          const change = changes[HUD_VISIBLE_KEY];
          if (area === "local" && change) applyVisibility(Boolean(change.newValue));
        };
        chrome.storage.onChanged.addListener(onStorageChanged);
        life.add(() => chrome.storage.onChanged.removeListener(onStorageChanged));
      }
    }
    // Connect/Disconnect/Sync cookie di tab mana pun: baca ulang state server segera.
    if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
      const onWebState = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
        if (area === "local" && changes[WEB_STATE_KEY]) void refresh();
      };
      chrome.storage.onChanged.addListener(onWebState);
      life.add(() => chrome.storage.onChanged.removeListener(onWebState));
    }
    life.add(localRunStates.subscribe(() => updateHUDView()));
    updateHUDView();
    openRelayPort();
    void refresh();

    life.interval(() => {
      const viewOpen = link ? link.shown : shown;
      if (Date.now() - lastRefreshAt >= (viewOpen ? POLL_INTERVAL_MS : IDLE_POLL_INTERVAL_MS) - 500) void refresh();
    }, POLL_INTERVAL_MS);
  }

  if (document.readyState === "loading") {
    life.listen(document, "DOMContentLoaded", init);
  } else {
    init();
  }
}
