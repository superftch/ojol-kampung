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
  determineKemudiAction,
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
  OJOL_TEXT, createOjolHud, mountOjolWorkspaceView,
  type OjolHudController, type OjolHudHandlers, type OjolHudState, type OjolViewModel
} from "./hud.ts";
import { createViewStore, type ViewStore } from "../../shared/view-store.ts";
import { workspaceHost, type WorkspaceActivityHandle, type WorkspaceHost } from "../../shared/workspace/host.ts";

const CONFIG_KEY = "ks_ojol_config";
const STATS_KEY = "ks_ojol_stats";
const HUD_VISIBLE_KEY = "ks_ojol_hud_visible";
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
  stopForTurn: "Stopping briefly to prepare a turn…",
  turnLeft: "Turning left at the junction",
  turnRight: "Turning right at the junction",
  uTurn: "Making a U-turn",
  resumeDriving: "Driving on",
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
          minBensin: config.minBensin, minKondisi: config.minKondisi, minKuota: config.minKuota
        },
        logs: []
      });
      const proxy: OjolHudHandlers = {
        onToggleRun: () => link?.impl?.onToggleRun(),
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
  let lastPutarTime = 0;
  let lastTurnTime = 0;
  let lastGoTime = 0;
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

  function updateHUDView(): void {
    const runState: ExecutionState = !ojolConfig.autoOjol ? "ready" : waiting ? "waiting" : "running";
    reportRun(runState);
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
      minKuota: ojolConfig.minKuota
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

  function setAutopilot(active: boolean): void {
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
    } else {
      setAutopilot(false);
      waiting = false;
      addLog(OJOL_STATUS.stopped, "info");
      setStatus(MESSAGE.readyPressStart);
    }
    applyHudVisibility();
    updateHUDView();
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
    const ojolTungguBtn = document.querySelector('[data-testid="ojol-tunggu"]') ?? allButtons.find((b) => hasText(b, "Tunggu"));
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
    if (await driveStep(allButtons)) return;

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

  /** Langkah Mode Kendarai; true bila langkah ini menangani tick. */
  async function driveStep(allButtons: HTMLButtonElement[]): Promise<boolean> {
    const lowerHas = (b: HTMLButtonElement, word: string): boolean => (b.textContent || "").trim().toLowerCase().includes(word);
    const hasWalk3DCanvas = !!document.querySelector("canvas");
    // ui-text-allow: game DOM text
    const hasSelesaiJalanBtn = allButtons.some((b) => hasText(b, "Selesai jalan-jalan"));
    const walkNav = document.querySelector('[data-testid="walk-nav"]');
    // ui-text-allow: game DOM text
    const kemudiGo = document.querySelector<HTMLButtonElement>('[data-testid="kemudi-go"]') ?? allButtons.find((b) => hasText(b, "Ikut jalan", "Berhenti", "Jalan"));
    const kemudiPutar = document.querySelector<HTMLElement>('[data-testid="kemudi-putar"]') ?? allButtons.find((b) => lowerHas(b, "putar"));
    const kemudiKiri = document.querySelector<HTMLElement>('[data-testid="kemudi-kiri"]') ?? allButtons.find((b) => lowerHas(b, "kiri"));
    const kemudiKanan = document.querySelector<HTMLElement>('[data-testid="kemudi-kanan"]') ?? allButtons.find((b) => lowerHas(b, "kanan"));
    const gpsBanner = Array.from(document.querySelectorAll("div, p, span, button")).find((el) =>
      hasText(el, "Jemput:", "Antar:", "Putar balik", "Belok kiri", "Belok kanan") && hasText(el, "petak", "sisa"));
    const hasActiveRoute = !!liveNavData?.hasRoute || !!gpsBanner || !!walkNav || !!kemudiGo;
    const isSheetOpen = !!(document.querySelector('[data-testid="ojol-pilihan"]') || document.querySelector('[data-testid="ojol-cari"]') || document.querySelector('[data-testid="ojol-mode"]'));

    if (!(hasWalk3DCanvas && (hasSelesaiJalanBtn || hasActiveRoute) && !isSheetOpen)) return false;

    // Cek interaksi arah / persimpangan rute (teks game)
    // ui-text-allow: game DOM text
    const isTunggu = Array.from(document.querySelectorAll("div, span, p, button")).some((el) => hasText(el, "Pilih arah", "Ketuk ← atau →"));
    const bannerText = (gpsBanner?.textContent || "").trim();
    const kemudiGoOn = !!(kemudiGo && (hasText(kemudiGo, "Berhenti") || kemudiGo.getAttribute("data-active") === "true"));
    const kemudiGoDisabled = !!kemudiGo?.disabled;

    const decision = determineKemudiAction({
      walkNavTurn: walkNav?.getAttribute("data-turn") || null,
      gpsBannerText: bannerText,
      kemudiGoOn,
      kemudiGoDisabled,
      isTunggu,
      hasKemudiPutar: !!kemudiPutar,
      hasKemudiKiri: !!kemudiKiri,
      hasKemudiKanan: !!kemudiKanan,
      hasKemudiGo: !!kemudiGo,
      now: Date.now(),
      lastPutarTime,
      lastTurnTime,
      lastGoTime
    });

    const press = async (el: HTMLElement, log: string): Promise<true> => {
      dispatchHumanClick(el);
      addLog(log);
      await sleep(humanJitter(400, 600));
      return true;
    };
    if (decision.action === "stop_for_turn" && kemudiGo) {
      lastGoTime = Date.now();
      return press(kemudiGo, OJOL_STATUS.stopForTurn);
    }
    if (decision.action === "kiri" && kemudiKiri) {
      lastTurnTime = Date.now();
      return press(kemudiKiri, OJOL_STATUS.turnLeft);
    }
    if (decision.action === "kanan" && kemudiKanan) {
      lastTurnTime = Date.now();
      return press(kemudiKanan, OJOL_STATUS.turnRight);
    }
    if (decision.action === "putar" && kemudiPutar) {
      lastPutarTime = Date.now();
      return press(kemudiPutar, OJOL_STATUS.uTurn);
    }
    if (decision.action === "jalan" && kemudiGo) {
      lastGoTime = Date.now();
      return press(kemudiGo, OJOL_STATUS.resumeDriving);
    }

    ojolStats.phase = "DRIVING";
    setAutopilot(true);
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

  const handlers: OjolHudHandlers = {
    onToggleRun: () => toggleAutoOjol(),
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
    life.interval(() => { void tickAutoOjol(); }, TICK_MS);
  }

  if (document.readyState === "loading") {
    life.listen(document, "DOMContentLoaded", init);
  } else {
    init();
  }
}
