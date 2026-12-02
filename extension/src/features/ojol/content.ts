// KampungSebelah - Auto-Ojol Pro Content Script (v2.1.0)
// Khusus Mode Kendarai: Pemilihan Order Tarif Tertinggi (Max Omzet), Proteksi 409 Penumpang Turun,
// & Full Loop Otomatis. Kode cek pengemudi (verifikasi manusia) selalu diselesaikan pemain sendiri;
// loop menunggu selama kode cek tampil. Modul ini hanya orkestrasi runtime; logika murni ada di
// engine.ts, API toko di shops.ts, HUD di hud.ts.
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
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
  type KebutuhanResource,
  type NavTick,
  type OjolBars
} from "./engine.ts";
import { DEFAULT_SHOPS, buyShopItem } from "./shops.ts";
import { createOjolHud, type OjolHudController } from "./hud.ts";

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
  bars: OjolBars;
  narikMenit: number;
  narikMaksMenit: number;
  vehicle: string | null;
  hasTrip: boolean;
  spbuNeeded: boolean;
  logs: string[];
}

interface OrderCandidate {
  readonly button: HTMLButtonElement | null;
  readonly fareMilli: number;
  readonly distance: number;
  readonly warga: boolean;
}

const REFILL_LABELS: Record<KebutuhanResource, string> = {
  fuel: "⛽ Mengisi Bensin di SPBU...",
  condition: "🔧 Servis Mesin di Bengkel...",
  data: "📶 Membeli Kuota di Konter..."
};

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

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(): () => void {
  return startFeature((life) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (!isOjolEligiblePath(window.location.pathname)) return;
    console.log("[AutoOjol] Content script v2.1.0 loaded - Mode Kendarai Engine ready");
    runOjol(life);
  });
}

function runOjol(life: Lifecycle): void {
  const savedStats = parseOjolStats(readStoredJson(STATS_KEY));
  const ojolConfig = parseOjolConfig(readStoredJson(CONFIG_KEY));
  const ojolStats: OjolStats = {
    ordersCompleted: savedStats.ordersCompleted,
    totalEarnedKoin: savedStats.totalEarnedKoin,
    lastFare: 0,
    lastRoute: "-",
    phase: "IDLE",
    statusMessage: "Siap narik kendara (Tanpa Batas 14 Jam & Auto-Kebutuhan)",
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

  /** Jeda milik lifecycle: setelah stop() janji tidak pernah selesai, jadi langkah berhenti di sini. */
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
    if (!life.disposed) life.timeout(resolve, ms);
  });

  function readStoredJson(key: string): unknown {
    try { return parseJsonSafe(localStorage.getItem(key)); } catch { return null; }
  }

  function saveSettings(): void {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(ojolConfig));
      localStorage.setItem(STATS_KEY, JSON.stringify({
        ordersCompleted: ojolStats.ordersCompleted,
        totalEarnedKoin: ojolStats.totalEarnedKoin
      }));
    } catch { /* storage penuh/diblokir */ }
  }

  function updateHUDView(): void {
    hud?.update({
      autoOjol: ojolConfig.autoOjol,
      autoKebutuhan: ojolConfig.autoKebutuhan,
      statusMessage: ojolStats.statusMessage,
      ordersCompleted: ojolStats.ordersCompleted,
      totalEarnedKoin: ojolStats.totalEarnedKoin,
      lastRoute: ojolStats.lastRoute,
      bars: ojolStats.bars,
      minBensin: ojolConfig.minBensin,
      minKondisi: ojolConfig.minKondisi,
      minKuota: ojolConfig.minKuota
    });
  }

  function addLog(msg: string): void {
    const time = new Date().toLocaleTimeString("id-ID", { hour12: false });
    ojolStats.logs.unshift(`[${time}] ${msg}`);
    if (ojolStats.logs.length > 15) ojolStats.logs.pop();
    hud?.renderLogs(ojolStats.logs);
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
      const snap = parseOjolSnapshot(await res.json());
      if (!snap) return null;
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
    ojolStats.statusMessage = `🛒 Mengisi ${needed.name}...`;
    updateHUDView();

    const result = await buyShopItem(needed.resource, DEFAULT_SHOPS, ojolStats.vehicle || "motor");
    if (life.disposed) return false;
    if (result.success) {
      addLog(`✅ Berhasil isi ${needed.name} di ${result.shop}!`);
      ojolStats.spbuNeeded = false;
      await fetchOjolBars();
      updateHUDView();
      await sleep(humanJitter(600, 1000));
      return true;
    }
    addLog(`⚠️ Gagal isi ${needed.name}: ${result.error}`);
    if (needed.resource === "fuel") ojolStats.statusMessage = "Bawa kendaraan Ojol ke SPBU dan buka pompa.";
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
      ojolStats.statusMessage = "Pompa tidak cocok dengan kendaraan Ojol yang dipilih.";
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
    addLog("Pengisian SPBU diminta untuk " + vehicle.trim());
  }

  function toggleAutoOjol(): void {
    const next = !ojolConfig.autoOjol;
    ojolConfig.autoOjol = next;
    saveSettings();
    if (next) {
      addLog("▶ Auto-Ojol diaktifkan (Mode Otomatis)");
      ojolStats.statusMessage = "Mencari order / mengecek perjalanan...";
    } else {
      setAutopilot(false);
      addLog("⏹ Auto-Ojol dinonaktifkan");
      ojolStats.statusMessage = "Nonaktif";
    }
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
      ojolStats.statusMessage = `⏳ Penumpang sedang turun... coba lagi dalam ${Math.ceil((retry409Until - now) / 1000)}s`;
      updateHUDView();
      return;
    }
    if (now < cooldownUntil) {
      ojolStats.statusMessage = `⏳ Jeda istirahat alami... ${Math.ceil((cooldownUntil - now) / 1000)}s`;
      updateHUDView();
      return;
    }

    isProcessing = true;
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
      if (refilled || ojolStats.spbuNeeded || life.disposed) return;
    }

    // 1. Cek tombol HUD "Terima ongkos" saat tiba di tujuan
    const floatingTerimaBtn = document.querySelector<HTMLElement>('[data-testid="ojol-kendara-terima"]');
    if (isShown(floatingTerimaBtn)) {
      setAutopilot(false);
      if (!arrivedDetectedAt) arrivedDetectedAt = Date.now();
      ojolStats.phase = "ARRIVED";
      ojolStats.statusMessage = "📍 Sampai di tujuan! Membuka klaim ongkos...";
      addLog("📍 Tiba di tujuan. Membuka klaim ongkos...");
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
      ?? Array.from(document.querySelectorAll("div, p, span")).find((el) => hasText(el, "Penumpang sedang turun"));

    // 2a-0. Jika sedang menunggu timer resmi penumpang turun (durasi minimal server)
    if (ojolTungguBtn || ojolTungguTurunMsg) {
      setAutopilot(false);
      ojolStats.phase = "WAITING_TURUN";
      const remStr = (ojolTungguBtn?.textContent || "").match(/(\d+:\d+|\d+)/)?.[0] ?? "";
      ojolStats.statusMessage = remStr
        ? `⏳ Menunggu penumpang turun (${remStr})...`
        : "⏳ Menunggu durasi minimal perjalanan selesai...";
      return;
    }

    // 2a. Kode cek pengemudi = verifikasi manusia. Extension tidak membaca, mengisi, maupun
    // mengirimnya: selama kode cek tampil, Auto-Ojol berhenti bertindak dan menunggu pemain
    // menyelesaikannya sendiri; setelah kode cek hilang, siklus berlanjut dari state game.
    if (captchaImg || ojolCekInput) {
      setAutopilot(false);
      ojolStats.phase = "WAITING_VERIFICATION";
      ojolStats.statusMessage = "🔐 Kode cek muncul — isi & kirim sendiri di game. Auto-Ojol menunggu.";
      if (!verificationNoticeShown) {
        verificationNoticeShown = true;
        addLog("🔐 Kode cek pengemudi muncul. Auto-Ojol menunggu sampai kamu menyelesaikannya di game.");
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
      ojolStats.statusMessage = "💰 Mencairkan ongkos ojol...";
      addLog("💰 Mengklik Terima ongkos...");
      dispatchHumanClick(terimaOngkosBtn);

      // Amati apakah muncul penolakan 409 "Penumpang sedang turun"
      await sleep(900);
      const alerts = Array.from(document.querySelectorAll("[role='alert'], p, div"));
      if (alerts.some((el) => hasText(el, "turun", "409"))) {
        retry409Until = Date.now() + (ojolConfig.retry409Seconds * 1000);
        addLog(`⏳ Penumpang sedang turun (turun_detik 8). Menunggu ${ojolConfig.retry409Seconds}s...`);
        return;
      }

      // Sukses klaim ongkos
      arrivedDetectedAt = 0;
      ojolStats.ordersCompleted++;
      ojolStats.totalEarnedKoin += (ojolStats.lastFare || 3000);
      saveSettings();
      addLog(`🎉 Ongkos berhasil diterima! Total: ${ojolStats.ordersCompleted} order.`);
      // Cooldown sebelum mencari order berikutnya
      cooldownUntil = Date.now() + humanJitter(2200, 3800);
      return;
    }

    // 2c. Jika tombol "Lanjut menyetir" muncul, klik untuk lanjut
    if (ojolLanjutBtn && !ojolLanjutBtn.disabled && isShown(ojolLanjutBtn)) {
      ojolStats.phase = "DRIVING";
      ojolStats.statusMessage = "🚗 Melanjutkan menyetir di peta...";
      addLog("🚗 Melanjutkan menyetir ke tujuan...");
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
      ojolStats.statusMessage = "🚗 Sedang dalam perjalanan (Menjemput / Mengantar)...";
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
        addLog("🎯 Memilih mode 'Kendarai' (Narik Tanpa Batas 14 Jam)");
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
        ojolStats.statusMessage = `📋 Menilai ${items.length} tawaran order...`;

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
          const koin = (best.fareMilli / 1000).toFixed(1);
          ojolStats.lastFare = best.fareMilli;
          ojolStats.lastRoute = `${koin} koin (${best.distance} petak)${best.warga ? " · Warga" : ""}`;
          addLog(`💰 Memilih order ongkos tertinggi: ${koin} koin (${best.distance} petak)${best.warga ? " [Warga]" : ""}`);
          dispatchHumanClick(best.button);
          await sleep(humanJitter(600, 900));
          return;
        }
      }
    }

    // 3c. Jika siap cari order: Klik "📲 Cari order"
    if (cariBtn && !cariBtn.disabled && isShown(cariBtn) && hasText(cariBtn, "Cari order", "📲")) {
      ojolStats.phase = "SEARCHING";
      ojolStats.statusMessage = "🔍 Meminta tawaran order baru...";
      addLog("📲 Mencari order ojol (Mode Kendarai)...");
      dispatchHumanClick(cariBtn);
      await sleep(humanJitter(700, 1100));
    }
  }

  /** Langkah Mode Kendarai; true bila langkah ini menangani tick. */
  async function driveStep(allButtons: HTMLButtonElement[]): Promise<boolean> {
    const lowerHas = (b: HTMLButtonElement, word: string): boolean => (b.textContent || "").trim().toLowerCase().includes(word);
    const hasWalk3DCanvas = !!document.querySelector("canvas");
    const hasSelesaiJalanBtn = allButtons.some((b) => hasText(b, "Selesai jalan-jalan"));
    const walkNav = document.querySelector('[data-testid="walk-nav"]');
    const kemudiGo = document.querySelector<HTMLButtonElement>('[data-testid="kemudi-go"]') ?? allButtons.find((b) => hasText(b, "Ikut jalan", "Berhenti", "Jalan"));
    const kemudiPutar = document.querySelector<HTMLElement>('[data-testid="kemudi-putar"]') ?? allButtons.find((b) => lowerHas(b, "putar"));
    const kemudiKiri = document.querySelector<HTMLElement>('[data-testid="kemudi-kiri"]') ?? allButtons.find((b) => lowerHas(b, "kiri"));
    const kemudiKanan = document.querySelector<HTMLElement>('[data-testid="kemudi-kanan"]') ?? allButtons.find((b) => lowerHas(b, "kanan"));
    const gpsBanner = Array.from(document.querySelectorAll("div, p, span, button")).find((el) =>
      hasText(el, "Jemput:", "Antar:", "Putar balik", "Belok kiri", "Belok kanan") && hasText(el, "petak", "sisa"));
    const hasActiveRoute = !!liveNavData?.hasRoute || !!gpsBanner || !!walkNav || !!kemudiGo;
    const isSheetOpen = !!(document.querySelector('[data-testid="ojol-pilihan"]') || document.querySelector('[data-testid="ojol-cari"]') || document.querySelector('[data-testid="ojol-mode"]'));

    if (!(hasWalk3DCanvas && (hasSelesaiJalanBtn || hasActiveRoute) && !isSheetOpen)) return false;

    // Cek interaksi arah / persimpangan rute ("Pilih arah")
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
      return press(kemudiGo, "🛑 Berhenti sejenak untuk persiapan belok/putar...");
    }
    if (decision.action === "kiri" && kemudiKiri) {
      lastTurnTime = Date.now();
      return press(kemudiKiri, "↩️ Memilih arah belok kiri di persimpangan jalan");
    }
    if (decision.action === "kanan" && kemudiKanan) {
      lastTurnTime = Date.now();
      return press(kemudiKanan, "↪️ Memilih arah belok kanan di persimpangan jalan");
    }
    if (decision.action === "putar" && kemudiPutar) {
      lastPutarTime = Date.now();
      return press(kemudiPutar, "🔄 Memutar balik arah kendaraan");
    }
    if (decision.action === "jalan" && kemudiGo) {
      lastGoTime = Date.now();
      return press(kemudiGo, "▶️ Mengaktifkan kemudi jalan");
    }

    ojolStats.phase = "DRIVING";
    setAutopilot(true);
    const sisa = describeRemaining(liveNavData, gpsBanner ? (gpsBanner.textContent ?? "") : null);
    ojolStats.statusMessage = `🏍️ Mengemudi WASD ke tujuan ${sisa}...`;
    return true;
  }

  // ==========================================
  // EVENT DUNIA HALAMAN, HUD, & LOOP
  // ==========================================

  life.listen<CustomEvent<unknown>>(window, "ks_ojol_nav_tick", (e) => {
    liveNavData = parseNavTick(e.detail);
  });

  function applyHudVisibility(visible: boolean): void {
    hud?.setVisible(visible);
  }

  function mountHUD(): void {
    if (life.disposed || hud) return;
    hud = createOjolHud({
      onToggleRun: () => toggleAutoOjol(),
      onOpenSheet: () => openOjolSheet(),
      onToggleAutoKebutuhan(enabled) {
        ojolConfig.autoKebutuhan = enabled;
        saveSettings();
        addLog(`🛒 Auto-Kebutuhan ${enabled ? "diaktifkan (Auto SPBU, Bengkel, Kuota)" : "dinonaktifkan"}`);
        updateHUDView();
      },
      onClose() {
        applyHudVisibility(false);
        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          void chrome.storage.local.set({ [HUD_VISIBLE_KEY]: false });
        }
      }
    }, life);

    if (typeof chrome !== "undefined" && chrome.storage?.local) {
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

    void fetchOjolBars();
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
