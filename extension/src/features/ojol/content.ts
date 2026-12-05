// KampungSebelah - Auto-Ojol Pro Content Script (v2.1.0)
// Khusus Mode Kendarai: Pemilihan Order Tarif Tertinggi (Max Omzet), Proteksi 409 Penumpang Turun,
// & Full Loop Otomatis. Kode cek pengemudi (verifikasi manusia) selalu diselesaikan pemain sendiri;
// loop menunggu selama kode cek tampil. Modul ini hanya orkestrasi runtime; logika murni ada di
// engine.ts, API toko di shops.ts, HUD di hud.ts.
import { isDevBuild } from "../../shared/build-info.ts";
import { formatDuration, formatMilliKoin } from "../../shared/format.ts";
import { logEntry, type LogEntry, type Tone } from "../../shared/hud-shell.ts";
import { trackRunState } from "../../shared/run-state.ts";
import { MESSAGE, configLabel, type ExecutionState } from "../../shared/ui-text.ts";
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
import { gameContext, watchGameContext } from "../../shared/game-context.ts";
import {
  describeRemaining,
  evaluateKebutuhanRefill,
  evaluateOrders,
  humanJitter,
  parseJsonSafe,
  parseNavTick,
  parseOjolConfig,
  parseOjolSnapshot,
  parseOjolStats,
  parseOrderCardText,
  spbuRefillQuote,
  spbuVehicleMatches,
  type KebutuhanNeed,
  type KebutuhanResource,
  type NavTick,
  type OjolBars,
  ojolDisplayBars,
  UNKNOWN_OJOL_BARS,
  type OjolDisplayBars
} from "./engine.ts";
import { DEFAULT_SHOPS, buyShopItem } from "./shops.ts";
import {
  OJOL_TEXT, createOjolHud, initialOjolWebView, mountOjolWorkspaceView,
  type OjolHudController, type OjolHudHandlers, type OjolHudState, type OjolTab, type OjolViewModel, type OjolWebView
} from "./hud.ts";
import type { KebutuhanLinkIssue, KebutuhanRemoteResult } from "../../core/messaging/contract.ts";
import { WEB_STATE_KEY } from "../../shared/web-account.ts";
import { parseRemoteState, type KebutuhanRemoteState } from "../kebutuhan/engine.ts";
import { createViewStore, type ViewStore } from "../../shared/view-store.ts";
import { workspaceHost, type WorkspaceActivityHandle, type WorkspaceHost } from "../../shared/workspace/host.ts";

const CONFIG_KEY = "ks_ojol_config";
const STATS_KEY = "ks_ojol_stats";
const HUD_VISIBLE_KEY = "ks_ojol_hud_visible";
/** Tab mode terakhir (Kendarai/Otomatis). */
const TAB_KEY = "ks_ojol_tab";
/** State Auto Ojol server dibaca ulang tiap 15 dtk saat tab Otomatis aktif, tiap menit bila tidak. */
const WEB_POLL_MS = 15000;
const WEB_IDLE_POLL_MS = 60000;
const PAIR_POLL_MS = 3000;

/** Teks status tab Otomatis (Auto Ojol worker server). */
export const OJOL_WEB_STATUS = {
  unlinked: "Otomatis runs on the server and needs your ojol.jnck.pl account. Press Connect.",
  connecting: "Approve the connection in the tab that opened.",
  unverified: "Your web account is waiting for admin approval.",
  account: "This game account isn't synced with the web. Sync the cookie in Settings › About.",
  offline: "Can't reach the server. Retrying…",
  stopped: "Stopped. Press Start to run Ojol on the server.",
  starting: "Starting on the server…",
  running: "Running on the server in Otomatis mode.",
  gameSession: "Running while the game is open. Closing the game stops it.",
  asleep: "Character is asleep. Ojol waits until they wake up.",
  started: "Otomatis started on the server.",
  stoppedLog: "Otomatis stopped on the server.",
  keepOn: "Otomatis keeps running when the game is closed.",
  keepOff: "Otomatis pauses while the game is closed.",
  failed: (error: string): string => `Couldn't update Otomatis: ${error}`,
  cycleError: "Couldn't update Otomatis. Try again."
} as const;

const isOjolTab = (v: unknown): v is OjolTab => v === "kendarai" || v === "otomatis";

function readTab(): OjolTab {
  try {
    const v = localStorage.getItem(TAB_KEY);
    return isOjolTab(v) ? v : "kendarai";
  } catch {
    return "kendarai";
  }
}

/** View model tab Otomatis dari state server + kondisi tautan. */
export function ojolWebView(remote: KebutuhanRemoteState | null, issue: KebutuhanLinkIssue, busy: boolean): OjolWebView {
  const running = remote?.ojolForced === true;
  let status: { text: string; tone?: Tone };
  if (issue === "unlinked") status = { text: OJOL_WEB_STATUS.unlinked, tone: "warn" };
  else if (issue === "unverified") status = { text: OJOL_WEB_STATUS.unverified, tone: "warn" };
  else if (issue === "account") status = { text: OJOL_WEB_STATUS.account, tone: "warn" };
  else if (!remote) status = issue === "offline" ? { text: OJOL_WEB_STATUS.offline, tone: "warn" } : { text: MESSAGE.readyPressStart };
  else if (!running) status = { text: OJOL_WEB_STATUS.stopped };
  else if (remote.worker === "starting") status = { text: OJOL_WEB_STATUS.starting, tone: "wait" };
  else if (remote.asleep) status = { text: OJOL_WEB_STATUS.asleep, tone: "wait" };
  else if (remote.session.ojol) status = { text: OJOL_WEB_STATUS.gameSession, tone: "ok" };
  else status = { text: OJOL_WEB_STATUS.running, tone: "ok" };
  const runState: ExecutionState = !running ? "ready" : remote?.worker !== "running" || remote.asleep ? "waiting" : "running";
  return {
    running,
    runState,
    statusMessage: status.text,
    statusTone: status.tone,
    bars: { bensin: remote?.bars.bensin ?? null, kondisi: remote?.bars.kendaraan ?? null, kuota: remote?.bars.kuota ?? null },
    keepRunning: remote?.keepRunning.ojol ?? true,
    canControl: !busy && remote !== null && issue !== "unlinked" && issue !== "account" && issue !== "unverified",
    needsConnect: issue === "unlinked"
  };
}

/** Mode akun web dari balasan ks_web_account (tidak tepercaya). */
function webMode(res: unknown): string | null {
  const state = typeof res === "object" && res !== null ? (res as Record<string, unknown>).state : null;
  const mode = typeof state === "object" && state !== null ? (state as Record<string, unknown>).mode : null;
  return typeof mode === "string" ? mode : null;
}
const TICK_MS = 550;

type OjolPhase = "IDLE" | "SEARCHING" | "SELECTING" | "DRIVING" | "ARRIVED" | "CLAIMING" | "COOLDOWN" | "WAITING_TURUN" | "WAITING_VERIFICATION";

interface OjolStats {
  ordersCompleted: number;
  totalEarnedKoin: number;
  lastFare: number;
  lastRoute: string;
  phase: OjolPhase;
  statusMessage: string;
  statusTone: Tone | undefined;
  bars: OjolBars;
  narikMenit: number;
  narikMaksMenit: number;
  vehicle: string | null;
  hasTrip: boolean;
  spbuNeeded: boolean;
  logs: LogEntry[];
}

interface OrderCandidate {
  readonly button: HTMLButtonElement | null;
  readonly fareMilli: number;
  readonly distance: number;
  readonly warga: boolean;
}

const REFILL_LABELS: Record<KebutuhanResource, string> = {
  fuel: "Refueling at the SPBU…",
  condition: "Servicing the engine at the Bengkel…",
  data: "Buying Kuota at a phone shop…"
};

/** Nama kebutuhan kendaraan di HUD (meter Ojol): Bensin/Mesin/Kuota, istilah game. */
const NEED_LABEL: Record<KebutuhanNeed["name"], string> = { bensin: "Bensin", kondisi: "Mesin", kuota: "Kuota" };

/** Teks status/log Ojol (CONTENT-GUIDELINES §3). Teks tombol/pesan game tetap dicocokkan apa adanya di bawah. */
export const OJOL_STATUS = {
  started: "Started.",
  stopped: "Stopped.",
  // ui-text-allow: "Otomatis" = nama mode Ojol di game (istilah game, sama seperti Kendarai).
  webOjolRunning: "Otomatis is already running on the server. Stop it in the Otomatis tab first.",
  lookingForOrders: "Looking for orders or checking the current trip…",
  refilling: (label: string): string => `Refilling ${label}…`,
  refilled: (label: string, shop: string): string => `${label} refilled at ${shop}.`,
  refillFailed: (label: string, error: string): string => `Couldn't refill ${label}: ${error}`,
  takeToSpbu: "Take your Ojol vehicle to an SPBU and open the pump.",
  pumpMismatch: "This pump doesn't match your selected Ojol vehicle.",
  refuelRequested: (vehicle: string): string => `Refuel requested for ${vehicle}.`,
  passengerRetry: (ms: number): string => `Passenger is getting off. Retrying in ${formatDuration(ms)}…`,
  breakBeforeNext: (ms: number): string => `Short break before the next order (${formatDuration(ms)})…`,
  arrivedStatus: "Arrived. Opening the fare claim…",
  arrivedLog: "Arrived at the destination. Opening the fare claim…",
  waitingPassenger: (remaining: string): string => `Waiting for the passenger to get off (${remaining})…`,
  waitingMinTrip: "Waiting for the minimum trip time to finish…",
  verificationStatus: "Driver check code shown. Enter and submit it in the game. Ojol is waiting.",
  verificationLog: "Driver check code appeared. Ojol waits until you finish it in the game.",
  claimingStatus: "Collecting the fare…",
  claimingLog: "Collecting the fare…",
  passengerStillLeaving: (seconds: number): string => `Passenger is still getting off. Waiting ${formatDuration(seconds * 1000)}…`,
  fareReceived: (orders: number): string => `Fare received. Total: ${orders} ${orders === 1 ? "order" : "orders"}.`,
  continueStatus: "Continuing to drive on the map…",
  continueLog: "Continuing to the destination…",
  onTrip: "On a trip (pickup or drop-off)…",
  selectMode: "Switching to Kendarai mode",
  comparingOffers: (count: number): string => `Comparing ${count} order offers…`,
  lastOrder: (fareMilli: number, tiles: number, resident: boolean): string =>
    `${formatMilliKoin(fareMilli, 1)} · ${tiles} tiles${resident ? " · resident" : ""}`,
  pickedOrder: (fareMilli: number, tiles: number, resident: boolean): string =>
    `Picked the best fare: ${formatMilliKoin(fareMilli, 1)} (${tiles} tiles)${resident ? " · resident order" : ""}`,
  requestingOffers: "Requesting new order offers…",
  searchingLog: "Searching for orders…",
  needsButtonSteering: "Ojol can't steer with the joystick. In the game, set the driving control to buttons.",
  noRoadPath: "No road leads to the destination from here. Drive onto a connected road.",
  driving: (remaining: string): string => `Driving to the destination${remaining ? ` ${remaining}` : ""}…`,
  refillOption: (enabled: boolean): string => `Refill between orders: ${configLabel(enabled)}`
} as const;

// Pastikan hanya aktif di halaman game utama (bukan /diving, /mancing, atau /berburu)
export function isOjolEligiblePath(pathname: string): boolean {
  return !pathname.startsWith("/diving") && !pathname.startsWith("/mancing") && !pathname.startsWith("/berburu");
}

const isShown = (el: HTMLElement | null): el is HTMLElement => el !== null && el.offsetParent !== null;
const hasText = (el: Element, ...needles: string[]): boolean => {
  const t = el.textContent || "";
  return needles.some((n) => t.includes(n));
};

// Native human click event with real non-zero coordinates
function dispatchHumanClick(element: HTMLElement | null | undefined): void {
  if (!element || ("disabled" in element && element.disabled === true)) return;
  const rect = element.getBoundingClientRect();
  const x = rect.left + rect.width * (0.3 + Math.random() * 0.4);
  const y = rect.top + rect.height * (0.3 + Math.random() * 0.4);
  const opts: PointerEventInit = { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window };
  element.dispatchEvent(new PointerEvent("pointerdown", opts));
  element.dispatchEvent(new MouseEvent("mousedown", opts));
  element.dispatchEvent(new PointerEvent("pointerup", opts));
  element.dispatchEvent(new MouseEvent("mouseup", opts));
  element.dispatchEvent(new MouseEvent("click", opts));
}

export interface OjolStartOptions {
  /** Presentasi: workspace (bawaan) atau panel lama (hanya dipakai tes perilaku mesin). Tidak pernah keduanya. */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

/** Pengikat presentasi workspace: mesin mengisi `impl` saat boot; sebelum itu tampilan hanya menampilkan pemberitahuan. */
interface WorkspaceLink {
  store: ViewStore<OjolViewModel>;
  activity: WorkspaceActivityHandle;
  impl: OjolHudHandlers | null;
}

function readStoredJson(key: string): unknown {
  try { return parseJsonSafe(localStorage.getItem(key)); } catch { return null; }
}

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(options: OjolStartOptions = {}): () => void {
  const presentation = options.presentation ?? "workspace";
  const host = options.host ?? workspaceHost;
  return startFeature((life) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    let link: WorkspaceLink | null = null;
    if (presentation === "workspace") {
      // Ojol tinggal di workspace sebagai tampilan aktivitas; tidak ada panel terpisah. Terdaftar sejak awal (juga di
      // rute pengecualian) agar daftar Activities lengkap; kontrol tampil setelah mesin boot. Tidak mengikuti konteks:
      // Ojol tidak pernah membuka tampilannya sendiri.
      const stats = parseOjolStats(readStoredJson(STATS_KEY));
      const config = parseOjolConfig(readStoredJson(CONFIG_KEY));
      const store = createViewStore<OjolViewModel>({
        available: false,
        state: {
          autoOjol: false, runState: "ready", autoKebutuhan: config.autoKebutuhan, statusMessage: MESSAGE.readyPressStart,
          ordersCompleted: stats.ordersCompleted, totalEarnedKoin: stats.totalEarnedKoin, lastRoute: "–", bars: UNKNOWN_OJOL_BARS,
          minBensin: config.minBensin, minKondisi: config.minKondisi, minKuota: config.minKuota,
          tab: readTab(), web: initialOjolWebView(MESSAGE.readyPressStart)
        },
        logs: []
      });
      const proxy: OjolHudHandlers = {
        onToggleRun: () => link?.impl?.onToggleRun(),
        onSelectTab: (tab) => link?.impl?.onSelectTab(tab),
        onWebStartStop: () => link?.impl?.onWebStartStop(),
        onToggleKeepRunning: (enabled) => link?.impl?.onToggleKeepRunning(enabled),
        onOpenSheet: () => link?.impl?.onOpenSheet(),
        onToggleAutoKebutuhan: (enabled) => link?.impl?.onToggleAutoKebutuhan(enabled),
        onClose: () => {}
      };
      const devLinks = isDevBuild();
      const activity = host.register({
        id: "ojol",
        label: OJOL_TEXT.title,
        icon: "ojol",
        followsContext: false,
        mount: (container, viewLife) => mountOjolWorkspaceView(container, proxy, store, viewLife, { devLinks })
      });
      life.add(() => activity.dispose());
      link = { store, activity, impl: null };
    }
    let booted = false;
    const boot = (): void => {
      if (booted || life.disposed) return;
      booted = true;
      console.log("[AutoOjol] Content script v2.1.0 loaded - Mode Kendarai Engine ready");
      runOjol(life, link);
    };
    if (isOjolEligiblePath(window.location.pathname)) {
      boot();
      return;
    }
    // Dimuat di rute pengecualian: bangun saat konteks pertama kali menjadi rute Ojol (SPA, Back/Forward),
    // sama seperti pemuatan penuh di rute itu (CTX-X01).
    const release = life.add(gameContext().subscribe((next) => {
      if (!next.known || !isOjolEligiblePath(next.path)) return;
      release();
      boot();
    }));
  });
}

function runOjol(life: Lifecycle, link: WorkspaceLink | null): void {
  const reportRun = trackRunState(life, "ojol");
  const savedStats = parseOjolStats(readStoredJson(STATS_KEY));
  const ojolConfig = parseOjolConfig(readStoredJson(CONFIG_KEY));
  /** Meter untuk HUD saja: null sampai terbaca dari server (OJL-X03). ojolStats.bars tetap memberi makan keputusan. */
  let displayBars: OjolDisplayBars = UNKNOWN_OJOL_BARS;
  const ojolStats: OjolStats = {
    ordersCompleted: savedStats.ordersCompleted,
    totalEarnedKoin: savedStats.totalEarnedKoin,
    lastFare: 0,
    lastRoute: "–",
    phase: "IDLE",
    statusMessage: MESSAGE.readyPressStart,
    statusTone: undefined,
    bars: { bensin: 100, kondisi: 100, kuota: 100 },
    narikMenit: 0,
    narikMaksMenit: 840,
    vehicle: null,
    hasTrip: false,
    spbuNeeded: false,
    logs: []
  };

  let hud: OjolHudController | null = null;
  let lastKebutuhanCheckTime = 0;
  let isProcessing = false;
  let retry409Until = 0;
  let cooldownUntil = 0;
  let arrivedDetectedAt = 0;
  let verificationNoticeShown = false;
  let liveNavData: NavTick | null = null;
  /** Perintah terakhir ke auto-pilot dunia halaman; start/stop hanya dikirim saat berubah. */
  let autopilotOn = false;
  const submittedSpbu = new WeakSet<Element>();
  let lastSpbuCheck = 0;
  /** Run aktif tetapi tertahan kondisi (kode cek, penumpang turun, perlu ke SPBU) → Waiting. */
  let waiting = false;

  /** Jeda milik lifecycle: setelah stop() janji tidak pernah selesai, jadi langkah berhenti di sini. */
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
    if (!life.disposed) life.timeout(resolve, ms);
  });

  function saveSettings(): void {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(ojolConfig));
      localStorage.setItem(STATS_KEY, JSON.stringify({
        ordersCompleted: ojolStats.ordersCompleted,
        totalEarnedKoin: ojolStats.totalEarnedKoin
      }));
    } catch { /* storage penuh/diblokir */ }
  }

  // Aturan rute Ojol (panel lama: visibilitas; workspace: ketersediaan kontrol). Tetap tersedia selama berjalan agar
  // status & Stop tidak hilang di rute pengecualian.
  let routeEligible = isOjolEligiblePath(window.location.pathname);
  const available = (): boolean => routeEligible || ojolConfig.autoOjol;

  // --- Tab Otomatis: Auto Ojol worker server -------------------------------------------------------
  let tab: OjolTab = readTab();
  let webRemote: KebutuhanRemoteState | null = null;
  let webIssue: KebutuhanLinkIssue = null;
  let webBusy = false;
  let lastWebRefreshAt = 0;

  function updateHUDView(): void {
    const localState: ExecutionState = !ojolConfig.autoOjol ? "ready" : waiting ? "waiting" : "running";
    const web = ojolWebView(webRemote, webIssue, webBusy);
    // Popup: Ojol dianggap berjalan bila salah satu mode aktif.
    reportRun(localState !== "ready" ? localState : web.runState);
    const runState = localState;
    const state: OjolHudState = {
      autoOjol: ojolConfig.autoOjol,
      runState,
      autoKebutuhan: ojolConfig.autoKebutuhan,
      statusMessage: ojolStats.statusMessage,
      statusTone: ojolStats.statusTone,
      ordersCompleted: ojolStats.ordersCompleted,
      totalEarnedKoin: ojolStats.totalEarnedKoin,
      lastRoute: ojolStats.lastRoute,
      bars: displayBars,
      minBensin: ojolConfig.minBensin,
      minKondisi: ojolConfig.minKondisi,
      minKuota: ojolConfig.minKuota,
      tab,
      web
    };
    hud?.update(state);
    if (link) {
      link.activity.setAvailable(available());
      link.store.set({ available: available(), state, logs: [...ojolStats.logs] });
    }
  }

  function addLog(msg: string, tone?: Tone): void {
    ojolStats.logs.unshift(logEntry(msg, tone));
    if (ojolStats.logs.length > 15) ojolStats.logs.pop();
    hud?.renderLogs(ojolStats.logs);
    if (link) link.store.set({ ...link.store.get(), logs: [...ojolStats.logs] });
  }

  function setStatus(msg: string, tone?: Tone): void {
    ojolStats.statusMessage = msg;
    ojolStats.statusTone = tone;
  }

  /** `force`: tetap kirim walau sama (Stop dari pengguna mematikan autopilot yang mungkin tertinggal). */
  function setAutopilot(active: boolean, force = false): void {
    if (active === autopilotOn && !force) return;
    autopilotOn = active;
    if (!active) liveNavData = null;
    window.dispatchEvent(new CustomEvent("ks_ojol_autopilot_command", {
      detail: { action: active ? "start" : "stop" }
    }));
  }

  async function fetchOjolBars(): Promise<OjolBars | null> {
    try {
      const res = await fetch("/api/ojol", { credentials: "same-origin" });
      if (!res.ok) return null;
      const data: unknown = await res.json();
      const snap = parseOjolSnapshot(data);
      if (!snap) return null;
      displayBars = ojolDisplayBars(data) ?? displayBars;
      ojolStats.bars = snap.bars;
      ojolStats.vehicle = snap.vehicle;
      ojolStats.hasTrip = snap.hasTrip;
      if (snap.narikMenit !== null) ojolStats.narikMenit = snap.narikMenit;
      if (snap.narikMaksMenit !== null) ojolStats.narikMaksMenit = snap.narikMaksMenit;
      return ojolStats.bars;
    } catch {
      return null; // Abaikan fetch error
    }
  }

  async function checkAndRefillKebutuhan(forceCheck = false): Promise<boolean> {
    const now = Date.now();
    if (!forceCheck && (now - lastKebutuhanCheckTime < 20000)) return false;
    lastKebutuhanCheckTime = now;

    const bars = await fetchOjolBars();
    if (!bars || life.disposed) return false;
    updateHUDView();

    if (!ojolConfig.autoKebutuhan) return false;

    // Bentuk bar dipertahankan seperti sebelumnya (kunci `kondisi`, bukan `kendaraan`).
    const needed = evaluateKebutuhanRefill(bars, ojolConfig);
    ojolStats.spbuNeeded = !ojolStats.hasTrip && bars.bensin <= ojolConfig.minBensin;
    if (!needed || ojolStats.hasTrip) return false;

    addLog(REFILL_LABELS[needed.resource]);
    setStatus(OJOL_STATUS.refilling(NEED_LABEL[needed.name]));
    updateHUDView();

    const result = await buyShopItem(needed.resource, DEFAULT_SHOPS, ojolStats.vehicle || "motor");
    if (life.disposed) return false;
    if (result.success) {
      addLog(OJOL_STATUS.refilled(NEED_LABEL[needed.name], result.shop), "ok");
      ojolStats.spbuNeeded = false;
      await fetchOjolBars();
      updateHUDView();
      await sleep(humanJitter(600, 1000));
      return true;
    }
    addLog(OJOL_STATUS.refillFailed(NEED_LABEL[needed.name], result.error), "warn");
    if (needed.resource === "fuel") setStatus(OJOL_STATUS.takeToSpbu, "warn");
    return false;
  }

  async function refillAtSpbu(panel: Element): Promise<void> {
    const dialog = panel.closest('[role="dialog"]');
    const button = panel.querySelector<HTMLButtonElement>('[data-testid="isi-bensin"]');
    const full = panel.querySelector<HTMLButtonElement>('[data-testid="jumlah-penuh"]');
    if (!dialog || submittedSpbu.has(dialog) || !button || !full || full.disabled
        || Date.now() - lastSpbuCheck < 2000) return;
    lastSpbuCheck = Date.now();
    const bars = await fetchOjolBars();
    if (life.disposed || !bars || ojolStats.hasTrip || !panel.isConnected || !ojolConfig.autoOjol || !ojolConfig.autoKebutuhan) return;
    const vehicle = panel.querySelector("b")?.textContent || "";
    const meter = panel.querySelector("small")?.textContent || "";
    if (!spbuVehicleMatches(vehicle, meter, ojolStats.vehicle)) {
      setStatus(OJOL_STATUS.pumpMismatch, "warn");
      return;
    }
    if (full.getAttribute("aria-checked") !== "true") {
      full.click();
      return;
    }
    if (button.disabled || !spbuRefillQuote(meter, button.textContent || "", ojolConfig.minBensin)) return;
    // One request per visit; the game owns the quote, location, and transaction.
    submittedSpbu.add(dialog);
    button.click();
    lastKebutuhanCheckTime = 0;
    addLog(OJOL_STATUS.refuelRequested(vehicle.trim()));
  }

  function toggleAutoOjol(): void {
    const next = !ojolConfig.autoOjol;
    ojolConfig.autoOjol = next;
    saveSettings();
    if (next) {
      addLog(OJOL_STATUS.started, "info");
      setStatus(OJOL_STATUS.lookingForOrders);
      stopIfWebOjolRunning();
    } else {
      setAutopilot(false, true);
      waiting = false;
      addLog(OJOL_STATUS.stopped, "info");
      setStatus(MESSAGE.readyPressStart);
    }
    applyHudVisibility();
    updateHUDView();
  }

  // Auto Ojol worker web dan mesin di tab ini tidak boleh mengemudikan akun yang sama bersamaan. State server
  // dibaca lewat jalur Kebutuhan (butuh akun web tertaut); tanpa tautan/galat, Ojol tab ini tetap berjalan.
  function stopIfWebOjolRunning(): void {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;
    lastWebRefreshAt = Date.now();
    void sendRemote({ action: "state" }).then((result) => {
      applyWeb(result);
      if (life.disposed || !ojolConfig.autoOjol || webRemote?.ojolForced !== true) return;
      ojolConfig.autoOjol = false;
      saveSettings();
      setAutopilot(false, true);
      waiting = false;
      addLog(OJOL_STATUS.webOjolRunning, "warn");
      setStatus(OJOL_STATUS.webOjolRunning, "warn");
      applyHudVisibility();
      updateHUDView();
    });
  }

  // Buka sheet kerja atau ojol
  function openOjolSheet(): void {
    // Coba klik tombol "Terima ongkos" jika sudah sampai
    const terimaBtn = document.querySelector<HTMLElement>('[data-testid="ojol-kendara-terima"]');
    if (isShown(terimaBtn)) {
      dispatchHumanClick(terimaBtn);
      return;
    }
    // Coba klik ikon ojol di sheet kerja jika terbuka
    const ojolIkon = document.querySelector<HTMLElement>('[data-testid="ojol-ikon"]');
    if (isShown(ojolIkon)) {
      dispatchHumanClick(ojolIkon);
      return;
    }
    // Coba klik menu "Kerja" di navigasi bawah
    const menuBar = document.querySelector('[aria-label="Menu permainan"]');
    if (!menuBar) return;
    const buttons = Array.from(menuBar.querySelectorAll<HTMLElement>("button, [role='button'], a"));
    const kerjaBtn = buttons.find((b) => hasText(b, "Kerja"));
    if (!kerjaBtn) return;
    dispatchHumanClick(kerjaBtn);
    life.timeout(() => {
      dispatchHumanClick(document.querySelector<HTMLElement>('[data-testid="ojol-ikon"]'));
    }, 450);
  }

  // ==========================================
  // MAIN AUTOMATION TICK & LOGIC LOOP
  // ==========================================

  async function tickAutoOjol(): Promise<void> {
    if (!ojolConfig.autoOjol || isProcessing || life.disposed) return;

    const now = Date.now();
    if (now < retry409Until) {
      waiting = true;
      setStatus(OJOL_STATUS.passengerRetry(Math.ceil((retry409Until - now) / 1000) * 1000), "wait");
      updateHUDView();
      return;
    }
    if (now < cooldownUntil) {
      setStatus(OJOL_STATUS.breakBeforeNext(Math.ceil((cooldownUntil - now) / 1000) * 1000), "wait");
      updateHUDView();
      return;
    }

    isProcessing = true;
    waiting = false;
    try {
      const pump = document.querySelector('[data-testid="panel-isi"]');
      if (pump && ojolConfig.autoKebutuhan) {
        await refillAtSpbu(pump);
        return;
      }
      await executeOjolStep();
    } catch (err) {
      console.warn("[AutoOjol] Step error:", err);
    } finally {
      isProcessing = false;
      updateHUDView();
    }
  }

  async function executeOjolStep(): Promise<void> {
    // 0. Auto-Kebutuhan: Periksa dan isi bensin, bengkel, atau kuota secara otomatis
    if (ojolConfig.autoKebutuhan) {
      const refilled = await checkAndRefillKebutuhan();
      if (ojolStats.spbuNeeded) waiting = true;
      if (refilled || ojolStats.spbuNeeded || life.disposed) return;
    }

    // 1. Cek tombol HUD "Terima ongkos" saat tiba di tujuan
    const floatingTerimaBtn = document.querySelector<HTMLElement>('[data-testid="ojol-kendara-terima"]');
    if (isShown(floatingTerimaBtn)) {
      setAutopilot(false);
      if (!arrivedDetectedAt) arrivedDetectedAt = Date.now();
      ojolStats.phase = "ARRIVED";
      setStatus(OJOL_STATUS.arrivedStatus);
      addLog(OJOL_STATUS.arrivedLog);
      dispatchHumanClick(floatingTerimaBtn);
      await sleep(humanJitter(450, 750));
      return;
    }

    // 2. Cek apakah ada order aktif di panel Ojol
    const allButtons = Array.from(document.querySelectorAll("button"));
    const ojolCekInput = document.querySelector<HTMLInputElement>('[data-testid="ojol-cek"]');
    const captchaImg = document.querySelector<HTMLImageElement>('img[src*="/api/ojol/cek"]');
    const ojolLanjutBtn = document.querySelector<HTMLButtonElement>('[data-testid="ojol-lanjut"]');
    const ojolTungguBtn = document.querySelector('[data-testid="ojol-tunggu"]');
    const ojolTungguTurunMsg = document.querySelector('[data-testid="ojol-tunggu-turun"]')
      // ui-text-allow: game DOM text
      ?? Array.from(document.querySelectorAll("div, p, span")).find((el) => hasText(el, "Penumpang sedang turun"));

    // 2a-0. Jika sedang menunggu timer resmi penumpang turun (durasi minimal server)
    if (ojolTungguBtn || ojolTungguTurunMsg) {
      setAutopilot(false);
      ojolStats.phase = "WAITING_TURUN";
      waiting = true;
      const remStr = (ojolTungguBtn?.textContent || "").match(/(\d+:\d+|\d+)/)?.[0] ?? "";
      setStatus(remStr ? OJOL_STATUS.waitingPassenger(remStr) : OJOL_STATUS.waitingMinTrip, "wait");
      return;
    }

    // 2a. Kode cek pengemudi = verifikasi manusia. Extension tidak membaca, mengisi, maupun
    // mengirimnya: selama kode cek tampil, Auto-Ojol berhenti bertindak dan menunggu pemain
    // menyelesaikannya sendiri; setelah kode cek hilang, siklus berlanjut dari state game.
    if (captchaImg || ojolCekInput) {
      setAutopilot(false);
      ojolStats.phase = "WAITING_VERIFICATION";
      waiting = true;
      setStatus(OJOL_STATUS.verificationStatus, "warn");
      if (!verificationNoticeShown) {
        verificationNoticeShown = true;
        addLog(OJOL_STATUS.verificationLog, "warn");
      }
      return;
    }
    verificationNoticeShown = false;

    // 2b. Cek tombol "✅ Sampai! Terima ongkos"
    const terimaOngkosBtn = allButtons.find((b) => hasText(b, "Terima ongkos", "Sampai!"));
    if (terimaOngkosBtn && !terimaOngkosBtn.disabled && isShown(terimaOngkosBtn)) {
      setAutopilot(false);
      if (!arrivedDetectedAt) arrivedDetectedAt = Date.now();

      ojolStats.phase = "CLAIMING";
      setStatus(OJOL_STATUS.claimingStatus);
      addLog(OJOL_STATUS.claimingLog);
      dispatchHumanClick(terimaOngkosBtn);

      // Amati apakah muncul penolakan 409 "Penumpang sedang turun"
      await sleep(900);
      const alerts = Array.from(document.querySelectorAll("[role='alert'], p, div"));
      if (alerts.some((el) => hasText(el, "turun", "409"))) {
        retry409Until = Date.now() + (ojolConfig.retry409Seconds * 1000);
        addLog(OJOL_STATUS.passengerStillLeaving(ojolConfig.retry409Seconds), "wait");
        return;
      }

      // Sukses klaim ongkos
      arrivedDetectedAt = 0;
      ojolStats.ordersCompleted++;
      ojolStats.totalEarnedKoin += (ojolStats.lastFare || 3000);
      saveSettings();
      addLog(OJOL_STATUS.fareReceived(ojolStats.ordersCompleted), "ok");
      // Cooldown sebelum mencari order berikutnya
      cooldownUntil = Date.now() + humanJitter(2200, 3800);
      return;
    }

    // 2c. Jika tombol "Lanjut menyetir" muncul, klik untuk lanjut
    if (ojolLanjutBtn && !ojolLanjutBtn.disabled && isShown(ojolLanjutBtn)) {
      ojolStats.phase = "DRIVING";
      setStatus(OJOL_STATUS.continueStatus);
      addLog(OJOL_STATUS.continueLog);
      dispatchHumanClick(ojolLanjutBtn);
      setAutopilot(true);
      await sleep(600);
      return;
    }

    // 2d. Cek apakah sedang dalam Mode Kendarai di peta 3D desa
    if (driveStep()) return;

    // 2e. Jika ada perjalanan yang sedang berlangsung (Mode Otomatis progress bar)
    if (document.querySelectorAll('[role="progressbar"]').length > 0) {
      ojolStats.phase = "DRIVING";
      setStatus(OJOL_STATUS.onTrip);
      return;
    }

    // 3. Jika IDLE: Matikan kemudi autopilot jika masih aktif
    setAutopilot(false);

    // 3. Jika IDLE: Periksa apakah lembar Ojol terbuka
    const modeContainer = document.querySelector('[data-testid="ojol-mode"]');
    const cariBtn = document.querySelector<HTMLButtonElement>('[data-testid="ojol-cari"]');
    const pilihanContainer = document.querySelector('[data-testid="ojol-pilihan"]');

    if (!modeContainer && !cariBtn && !pilihanContainer) {
      // Sheet ojol belum terbuka, buka otomatis
      openOjolSheet();
      await sleep(650);
      return;
    }

    // 3a. Pastikan mode "Kendarai" dipilih
    if (modeContainer) {
      const targetBtn = Array.from(modeContainer.querySelectorAll("button")).find((b) => hasText(b, "Kendarai"));
      if (targetBtn && targetBtn.getAttribute("aria-pressed") !== "true") {
        addLog(OJOL_STATUS.selectMode);
        dispatchHumanClick(targetBtn);
        await sleep(humanJitter(300, 500));
        return;
      }
    }

    // 3b. Pilih order terbaik dari tawaran yang tersedia
    if (pilihanContainer) {
      const items = Array.from(pilihanContainer.querySelectorAll('[data-testid="ojol-pilihan-item"]'));
      if (items.length > 0) {
        ojolStats.phase = "SELECTING";
        setStatus(OJOL_STATUS.comparingOffers(items.length));

        const parsedOrders: OrderCandidate[] = items.map((item) => {
          const parsed = parseOrderCardText(item.textContent || "");
          return {
            button: item.querySelector("button"),
            fareMilli: parsed.fareMilli,
            distance: parsed.distance,
            warga: parsed.isWarga
          };
        });

        const best = evaluateOrders(parsedOrders, { strategy: ojolConfig.strategy, preferWarga: ojolConfig.preferWarga });
        if (best?.button && !best.button.disabled) {
          ojolStats.lastFare = best.fareMilli;
          ojolStats.lastRoute = OJOL_STATUS.lastOrder(best.fareMilli, best.distance, best.warga);
          addLog(OJOL_STATUS.pickedOrder(best.fareMilli, best.distance, best.warga), "ok");
          dispatchHumanClick(best.button);
          await sleep(humanJitter(600, 900));
          return;
        }
      }
    }

    // 3c. Jika siap cari order: klik tombol pencarian order di game.
    // ui-text-allow: game DOM text
    if (cariBtn && !cariBtn.disabled && isShown(cariBtn) && hasText(cariBtn, "Cari order", "📲")) {
      ojolStats.phase = "SEARCHING";
      setStatus(OJOL_STATUS.requestingOffers);
      addLog(OJOL_STATUS.searchingLog);
      dispatchHumanClick(cariBtn);
      await sleep(humanJitter(700, 1100));
    }
  }

  /**
   * Langkah Mode Kendarai; true bila langkah ini menangani tick. Kemudi (belok, putar balik, jalan,
   * berhenti di tujuan) sepenuhnya diputuskan auto-pilot dunia halaman lewat pathfinder jalan; di sini
   * hanya deteksi lewat data-testid resmi game, tanpa klik tombol kemudi.
   */
  function driveStep(): boolean {
    const inWalk = !!document.querySelector('[data-testid="walk-kemudi"], [data-testid="walk-nav"]');
    const gpsBanner = document.querySelector<HTMLElement>('[data-testid="walk-nav"]');
    const hasRoute = !!gpsBanner || !!liveNavData?.hasRoute;
    const isSheetOpen = !!document.querySelector('[data-testid="ojol-pilihan"], [data-testid="ojol-cari"], [data-testid="ojol-mode"]');
    if (!inWalk || !hasRoute || isSheetOpen) return false;

    ojolStats.phase = "DRIVING";
    setAutopilot(true);
    if (liveNavData?.needsTombol) {
      waiting = true;
      setStatus(OJOL_STATUS.needsButtonSteering, "warn");
      return true;
    }
    if (liveNavData && !liveNavData.connected) {
      waiting = true;
      setStatus(OJOL_STATUS.noRoadPath, "warn");
      return true;
    }
    const sisa = describeRemaining(liveNavData, gpsBanner ? (gpsBanner.textContent ?? "") : null);
    setStatus(OJOL_STATUS.driving(sisa));
    return true;
  }

  // ==========================================
  // EVENT DUNIA HALAMAN, HUD, & LOOP
  // ==========================================

  life.listen<CustomEvent<unknown>>(window, "ks_ojol_nav_tick", (e) => {
    liveNavData = parseNavTick(e.detail);
  });

  // Visibilitas efektif = pilihan pengguna (ks_ojol_hud_visible) DAN aturan rute Ojol. Di rute pengecualian
  // panel tetap tampil selama Ojol berjalan, agar status & Stop tidak hilang (pemuatan penuh di rute itu tidak
  // pernah punya Ojol yang berjalan, jadi saat diam hasilnya sama dengan pemuatan penuh).
  let userVisible = false;
  function applyHudVisibility(visible: boolean = userVisible): void {
    if (link) {
      // Workspace: tidak ada panel untuk ditampilkan; perbarui ketersediaan kontrol.
      updateHUDView();
      return;
    }
    userVisible = visible;
    hud?.setVisible(userVisible && (routeEligible || ojolConfig.autoOjol));
  }
  watchGameContext(life, (next) => {
    if (!next.known) return;
    routeEligible = isOjolEligiblePath(next.path);
    applyHudVisibility();
  });

  function sendRemote(request: Record<string, unknown>): Promise<KebutuhanRemoteResult | null> {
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

  function applyWeb(result: KebutuhanRemoteResult | null): boolean {
    if (life.disposed) return false;
    if (!result) {
      webIssue = "offline";
      updateHUDView();
      return false;
    }
    webIssue = result.issue;
    const parsed = result.ok ? parseRemoteState(result.state) : null;
    if (parsed) webRemote = parsed;
    else if (!result.ok && result.message) addLog(OJOL_WEB_STATUS.failed(result.message), "warn");
    updateHUDView();
    return Boolean(parsed);
  }

  async function refreshWeb(): Promise<void> {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;
    // Waktu percobaan (bukan keberhasilan): galat dicoba lagi pada interval poll berikutnya.
    lastWebRefreshAt = Date.now();
    applyWeb(await sendRemote({ action: "state" }));
  }

  async function controlWeb(request: Record<string, unknown>, okLog: string): Promise<void> {
    if (webBusy) return;
    webBusy = true;
    updateHUDView();
    try {
      if (applyWeb(await sendRemote(request))) addLog(okLog, "ok");
    } catch {
      addLog(OJOL_WEB_STATUS.cycleError, "fail");
    } finally {
      webBusy = false;
      updateHUDView();
    }
  }

  let pairPollPending = false;
  function schedulePairPoll(): void {
    if (pairPollPending || life.disposed) return;
    pairPollPending = true;
    life.timeout(() => {
      pairPollPending = false;
      if (life.disposed || webIssue !== "unlinked") return;
      try {
        chrome.runtime.sendMessage({ type: "ks_web_account", action: "pairPoll" }, (res: unknown) => {
          void chrome.runtime.lastError;
          const mode = webMode(res);
          if (mode === "pairing") schedulePairPoll();
          else if (mode === "linked") void refreshWeb();
        });
      } catch { /* konteks extension tidak valid */ }
    }, PAIR_POLL_MS);
  }

  const handlers: OjolHudHandlers = {
    onToggleRun: () => toggleAutoOjol(),
    onSelectTab(next) {
      if (next === tab) return;
      tab = next;
      try { localStorage.setItem(TAB_KEY, next); } catch { /* storage diblokir */ }
      updateHUDView();
      if (next === "otomatis" && Date.now() - lastWebRefreshAt >= 3000) void refreshWeb();
    },
    onWebStartStop() {
      if (webIssue === "unlinked") {
        try {
          chrome.runtime.sendMessage({ type: "ks_web_account", action: "pairStart" }, (res: unknown) => {
            void chrome.runtime.lastError;
            if (webMode(res) === "pairing") schedulePairPoll();
          });
          addLog(OJOL_WEB_STATUS.connecting, "info");
        } catch {
          addLog(OJOL_WEB_STATUS.cycleError, "fail");
        }
        return;
      }
      const running = webRemote?.ojolForced === true;
      if (!running && ojolConfig.autoOjol) {
        addLog(OJOL_TEXT.stopOtherFirst, "warn");
        return;
      }
      void controlWeb({ action: "ojol", enabled: !running }, running ? OJOL_WEB_STATUS.stoppedLog : OJOL_WEB_STATUS.started);
    },
    onToggleKeepRunning(enabled) {
      void controlWeb({ action: "keep", target: "ojol", enabled }, enabled ? OJOL_WEB_STATUS.keepOn : OJOL_WEB_STATUS.keepOff);
    },
    onOpenSheet: () => openOjolSheet(),
    onToggleAutoKebutuhan() {
      // Dipaksa selama Auto Ojol jalan (sama dengan web); toggle hanya menampilkan status.
      const enabled = true;
      ojolConfig.autoKebutuhan = enabled;
      saveSettings();
      addLog(OJOL_STATUS.refillOption(enabled), "info");
      updateHUDView();
    },
    onClose() {
      applyHudVisibility(false);
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        void chrome.storage.local.set({ [HUD_VISIBLE_KEY]: false });
      }
    }
  };

  function mountHUD(): void {
    if (life.disposed || hud) return;
    if (link) {
      const wsLink = link;
      wsLink.impl = handlers;
      life.add(() => { wsLink.impl = null; });
    } else {
      hud = createOjolHud(handlers, life, { devLinks: isDevBuild() });
    }

    if (hud && typeof chrome !== "undefined" && chrome.storage?.local) {
      chrome.storage.local.get([HUD_VISIBLE_KEY], (res) => {
        if (life.disposed) return;
        applyHudVisibility(Boolean(res?.[HUD_VISIBLE_KEY]));
      });
      if (chrome.storage.onChanged) {
        const onStorageChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
          const change = changes[HUD_VISIBLE_KEY];
          if (area === "local" && change) applyHudVisibility(Boolean(change.newValue));
        };
        chrome.storage.onChanged.addListener(onStorageChanged);
        life.add(() => chrome.storage.onChanged.removeListener(onStorageChanged));
      }
    }

    // Meter tampil "–" sampai terbaca dari server, lalu dirender ulang walau Ojol berhenti (OJL-X03).
    void fetchOjolBars().then(() => { if (!life.disposed) updateHUDView(); });
    updateHUDView();
  }

  // Inisialisasi saat DOM siap
  function init(): void {
    if (life.disposed) return;
    mountHUD();
    // Satu loop mesin: polling state server tab Otomatis ikut tick (tanpa interval kedua).
    const webEnabled = typeof chrome !== "undefined" && typeof chrome.runtime?.sendMessage === "function";
    life.interval(() => {
      void tickAutoOjol();
      if (webEnabled && lastWebRefreshAt > 0 && Date.now() - lastWebRefreshAt >= (tab === "otomatis" ? WEB_POLL_MS : WEB_IDLE_POLL_MS)) void refreshWeb();
    }, TICK_MS);
    // Tab Otomatis: state server + baca ulang saat Connect/Disconnect/Sync cookie di tab mana pun.
    if (webEnabled) {
      // Ojol tersimpan menyala dari sesi lalu: jangan ikut jalan bila Auto Ojol web sudah aktif.
      if (ojolConfig.autoOjol) stopIfWebOjolRunning();
      else void refreshWeb();
      if (chrome.storage?.onChanged) {
        const onWebState = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
          if (area === "local" && changes[WEB_STATE_KEY]) void refreshWeb();
        };
        chrome.storage.onChanged.addListener(onWebState);
        life.add(() => chrome.storage.onChanged.removeListener(onWebState));
      }
    }
  }

  if (document.readyState === "loading") {
    life.listen(document, "DOMContentLoaded", init);
  } else {
    init();
  }
}
