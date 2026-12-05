// KampungSebelah - Diving Radar & Pearl Compass Content Script (v1.8.0)
// Menggunakan Objek Kerang 3D Asli dari Game & Auto-Pilot Berenang Langsung.
// Runtime HUD (dunia terisolasi): orkestrasi state, event ks_*, dan DOM. Parser & keputusan murni
// ada di ./hud-model.ts, markup di ./hud.ts. Modul dunia halaman (game-bridge + diving-*) dimuat
// oleh entrypoint main-world.
import { isValidDivingConfig, type ShellOpenPayload, type SkipShell } from "../../core/messaging/contract.ts";
import { makeDraggable } from "../../shared/draggable.ts";
import { bindMinimize, markIdle, minimizeStorageKey, setToneText, type Tone } from "../../shared/hud-shell.ts";
import { createArmedConfirm, ARMED_CONFIRM_WINDOW_MS } from "../../shared/armed-confirm.ts";
import { UI_TEXT } from "../../shared/ui-text.ts";
import { applyTabSelection, bindTabKeyboard, type TabElement } from "../../shared/tabs.ts";
import { startFeature, type Disposer, type Lifecycle } from "../../shared/lifecycle.ts";
import { registerDeferredActivity } from "../../shared/workspace/deferred.ts";
import { mountTravelNotice } from "../../shared/island-travel.ts";
import { workspaceHost, type WorkspaceHost } from "../../shared/workspace/host.ts";
import { watchGameContext } from "../../shared/game-context.ts";
import { trackRunState } from "../../shared/run-state.ts";

import { DIVING_DESTINATION } from "./travel.ts";
import humanApiModule from "./human.ts";
import routeApiModule from "./route.ts";
import { KERANG_CONFIG, LAUT, generateKerangFallback, getTodayWIB } from "./seabed.ts";
import { formatDuration, formatRatio } from "../../shared/format.ts";
import {
  COMPASS_HUD_HTML,
  DIVING_TEXT,
  DIVING_TOGGLE_LABELS,
  autopilotButtonHtml,
  copiedLogText,
  liveBadge,
  liveBadgeText,
  DIVING_COMPASS_POS_KEY,
  DIVING_RADAR_POS_KEY,
  compassDepth,
  compassDistHtml,
  compassIdleDepthHtml,
  compassIdleDistHtml,
  filterButtonHtml,
  fishSpawnListHtml,
  kerangItemHtml,
  kerangItemState,
  divingViewHtml,
  radarHudHtml,
  type RadarHudInitial,
  routeSummaryHtml,
  targetCoordsHtml,
  targetTitleText
} from "./hud.ts";
import {
  DIVING_TABS,
  STORAGE_KEYS,
  chainCandidates,
  compareListOrder,
  compassReading,
  smoothAngleDeg,
  isDailySkipReason,
  isDivingTab,
  isSwimSpeed,
  matchesListFilter,
  nearestFallbackShell,
  nextSwimSpeed,
  parseAutopilotStatus,
  parseAvoidMode,
  parseDivingApi,
  parseGameMeNickname,
  uniquePearlFinds,
  parseDumpText,
  parseKerangLoaded,
  parseOpenedList,
  parseSharkState,
  parseShellOpened,
  parseTickDetail,
  parseTrackOpenResponse,
  parseTrackerStats,
  potensiStats,
  readDivingSettings,
  sharkBanner,
  stopReasonText,
  type AvoidMode,
  type DivingTab,
  type FishHuntMode,
  type FishWallhackFilter,
  type HudShell,
  type PotensiStats,
  type RouteMode,
  type SharkState,
  type ShellRef,
  type ShellStatus,
  type SwimSpeed,
  type TrackerStats
} from "./hud-model.ts";

type AutopilotAction = "start" | "stop" | "skip";
type AutopilotTarget = HudShell | { i: -1; fishOnly: true };
type StyleProp = "display" | "transform";
type ApMode = "idle" | "run" | "wait";

interface StatusNote {
  text: string;
  tone?: Tone;
  until: number;
}

interface PreloadedRoute {
  mode: RouteMode;
  order: HudShell[];
  rankById: Map<number, number>;
  totalDist: number;
  totalTime: number;
}

interface LivePlayer {
  x: number;
  z: number;
  kedalaman: number;
  arah: number;
  yaw: number;
  valid: boolean;
  source: string;
}

const SWIM_SPEED_BTN_IDS: ReadonlyArray<readonly [SwimSpeed, string]> = [
  [1, "ks-swim-speed-1"],
  [1.5, "ks-swim-speed-1_5"],
  [2, "ks-swim-speed-2"],
  [3, "ks-swim-speed-3"]
];

const FISH_WALLHACK_FLT_IDS: ReadonlyArray<readonly [FishWallhackFilter, string]> = [
  ["all", "ks-fish-wh-flt-all"],
  ["tombak", "ks-fish-wh-flt-tombak"],
  ["tangan", "ks-fish-wh-flt-tangan"],
  ["mahal", "ks-fish-wh-flt-mahal"]
];

const FILTER_BUTTONS: ReadonlyArray<readonly [string, RouteMode]> = [
  ["ks-filter-rare", "langka"],
  ["ks-filter-priority", "prioritas_300"],
  ["ks-filter-potensial", "potensial"],
  ["ks-filter-all", "all"]
];

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;

function storageGet(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

function storageSet(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* storage penuh/diblokir */ }
}

function storageRemove(key: string): void {
  try { localStorage.removeItem(key); } catch { /* storage diblokir */ }
}

const onDivingPage = (): boolean => window.location.pathname.startsWith("/diving");

/** C-01: penyegaran saat tampilan workspace dibuka paling cepat sekali per 15 dtk. */
export const SHOW_REFRESH_MIN_MS = 15000;

export interface DivingStartOptions {
  /** "workspace" (bawaan) atau "legacy" (panel radar lama; hanya dipakai tes perilaku mesin). */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

/** Jalankan HUD diving (dipanggil entrypoint content script). stop() melepas semua & membuang HUD. */
export function start(options: DivingStartOptions = {}): () => void {
  const presentation = options.presentation ?? "workspace";
  return startFeature((life) => {
    // Workspace (R6.2C): kontrol panel radar pindah ke workspace; kompas tetap overlay di layar game.
    // Ketersediaan = rute /diving (Follow game). Kontrol dipasang hanya saat mesin Diving aktif (initAll).
    const ws = presentation === "workspace"
      ? registerDeferredActivity(options.host ?? workspaceHost, life, {
          id: "diving", label: "Diving", icon: "diving", followsContext: true, notice: DIVING_TEXT.unavailable,
          // Di luar /diving: cek lokasi akun; di Pulau Seberang langsung buka /diving, di daratan tawarkan kapal/pesawat.
          noticeMount: (slot, viewLife) => {
            if (!onDivingPage()) mountTravelNotice(slot, viewLife, { destinations: [DIVING_DESTINATION], label: () => DIVING_TEXT.goToPage });
          }
        })
      : null;
    let detachView: Disposer | null = null;
    console.log("[DivingCompass] Content script", __EXTENSION_VERSION__, "loaded");

    // Listener global, pemantau rute, loop kompas, timer rantai, dan HUD dimiliki `life`.

    // Status eksekusi untuk popup (R6.0, XC-01/DIV-X08): dari status auto-pilot yang dilaporkan dunia
    // halaman (ks_autopilot_status) dan jeda rantai antar kerang; tidak dari visibilitas panel.
    const reportRun = trackRunState(life, "diving");
    const reportDivingRun = (): void => reportRun(isAutopilotRunning ? "running" : chainPending ? "waiting" : "ready");

    // State
    let today = getTodayWIB();
    let allKerang: HudShell[] = generateKerangFallback(today);
    let shellCount: number = KERANG_CONFIG.jumlah;
    let skipRules: SkipShell[] = [{ hari: "2026-12-02", i: 36, x: 207.2, z: -451.1, d: 46.6 }];
    let hasSceneLayout = false;
    let hasInitialShellLayout = false;
    let openedSet = new Set<number>();
    const dailySkipped = new Set<string>();
    const chainFailures = new Set<string>();
    let selectedKerang: HudShell | null = null;
    let activeShell: HudShell | null = null;
    let isAutopilotRunning = false;
    /** Autopilot sedang memburu target ikan-saja yang dimulai oleh "Fish only" (bukan sisa ikan di akhir rute). */
    let fishOnlyRunFromForce = false;

    // Rantai otomatis: jeda alami antar kerang. Selama jeda ini HUD tetap berstatus aktif
    // (tombol STOP + hitung mundur) supaya tidak terlihat "berhenti sendiri".
    let chainTimer: Disposer | null = null;
    let chainTick: Disposer | null = null;
    let chainPending = false;
    let statusNote: StatusNote | null = null; // menimpa judul HUD sementara

    const { settings, writes } = readDivingSettings(storageGet);
    for (const [key, value] of writes) storageSet(key, value);
    let currentFilterMode: RouteMode = settings.routeMode;
    let humanizeEnabled = settings.humanize;
    let randomTargetsEnabled = settings.randomTargets;
    let fishHuntEnabled = settings.fishHunt;
    let fishHuntMode: FishHuntMode = settings.fishMode;
    let fishForceEnabled = settings.fishForce;
    let antiRugiEnabled = settings.antiRugi;
    let route3DEnabled = settings.route3D;
    let swimSpeedMult: SwimSpeed = settings.swimSpeed;
    let teleportEnabled = settings.teleport;
    let fishEsp2dEnabled = false;
    let fishChams3dEnabled = false;
    let shellEsp2dEnabled = false;
    let fishWallhackFilter: FishWallhackFilter = "all";
    const liveTangkapan = { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 };

    const livePlayer: LivePlayer = {
      x: LAUT.masuk.x,
      z: LAUT.masuk.z,
      kedalaman: 0.9,
      arah: 0,
      yaw: Math.PI,
      valid: false,
      source: "init"
    };

    // Mode anti-nyangkut & status hiu dari game-bridge (dunia halaman); ditampilkan di judul HUD.
    let autopilotAvoidMode: AvoidMode = "none";
    let shark: SharkState = { mode: "clear", dist: null, depth: null };

    let liveMutiara: Record<string, unknown> | null = null;
    let playerUsername = "";
    /** Nama tempat dari `/api/diving` (mis. "Diving Laut Seberang"); baris tracker lama memakainya sebagai nama. */
    let divingVenueName = "";
    /** serverTime − jam lokal; jadwal spawn mengikuti jam server. */
    let serverClockOffsetMs = 0;
    let nicknameFetched = false;
    /** Dialog mutiara game tetap terbuka sampai ditutup; hanya kemunculan baru yang dihitung temuan. */
    let pearlDialogOpenAtLastReport = false;
    let liveTrackerStats: TrackerStats | null = null;
    let trackerLoadFailed = false;
    let lastPearlShellIndex: number | null = null;
    let lastMutiaraFetchAt = 0;
    let measuredSwimSpeedMps: number | null = null;
    let lastSpeedSample: { x: number; z: number; d: number; t: number } | null = null;
    let lastEtaUiUpdateAt = 0;

    let preloadedRoute: PreloadedRoute = { mode: currentFilterMode, order: [], rankById: new Map(), totalDist: 0, totalTime: 0 };
    const human = humanApiModule.createHuman();
    const targetPicker = humanApiModule.createTargetPicker();

    let compassRafId = 0;
    let divingInitialized = false;
    /** Penutup milik HUD yang sedang terpasang (drag); dilepas saat HUD dibuang. */
    let hudDisposers: Disposer[] = [];
    let lastTrackerShowAt = 0;

    function setNote(text: string, tone: Tone | undefined, ms: number): void {
      statusNote = { text, tone, until: Date.now() + ms };
    }

    function cancelChain(): void {
      chainTimer?.();
      chainTick?.();
      chainTimer = null;
      chainTick = null;
      if (chainPending) {
        chainPending = false;
        statusNote = null;
        updateAutopilotUI();
      }
    }

    function scheduleChain(delayMs: number, why: string): void {
      cancelChain();
      chainPending = true;
      const due = Date.now() + delayMs;
      updateAutopilotUI();
      const refresh = (): void => {
        const s = Math.max(0, Math.ceil((due - Date.now()) / 1000));
        setNote(DIVING_TEXT.chainCountdown(why, formatDuration(s * 1000)), "wait", 2500);
      };
      refresh();
      chainTick = life.interval(refresh, 500);
      chainTimer = life.timeout(() => {
        chainTick?.();
        chainTick = null;
        chainTimer = null;
        chainPending = false;
        reportDivingRun();
        statusNote = null;
        if (isAutopilotRunning) {
          updateAutopilotUI();
          return;
        }
        startNextChain();
      }, delayMs);
    }

    // Auto-open & Auto-continue (R6.2C): state sesi mesin, bukan dibaca dari checkbox presentasi. Nilai bawaan
    // menyala dan kembali ke bawaan saat keluar dari /diving (sama seperti panel lama yang dibuat ulang).
    let autoOpenEnabled = true;
    let autoChainEnabled = true;
    function autoOpenChecked(): boolean {
      return autoOpenEnabled;
    }

    function autoChainChecked(): boolean {
      return autoChainEnabled;
    }

    // Kuota tangkap harian (game: tangkapan.per_hari = 12) dan kapasitas tas (tas_maks = 12).
    function fishQuotaLeft(): boolean {
      return liveTangkapan.hariIni < liveTangkapan.perHari && liveTangkapan.tasCount < liveTangkapan.tasMaks;
    }

    function startNextChain(): void {
      if (fishHuntEnabled && fishForceEnabled && fishQuotaLeft()) {
        sendAutopilotCommand("start", { i: -1, fishOnly: true }, false, false);
        fishOnlyRunFromForce = true;
        setNote(DIVING_TEXT.forceFishHunt, "info", 30000);
        return;
      }
      if (fishHuntEnabled && fishForceEnabled) {
        setNote(DIVING_TEXT.fishQuotaFull(formatRatio(liveTangkapan.hariIni, liveTangkapan.perHari),
          formatRatio(liveTangkapan.tasCount, liveTangkapan.tasMaks)), "warn", 15000);
      }
      const next = getNextChainShell();
      console.log("[DivingChain] pilih berikutnya:", next ? "#" + next.i : "tidak ada",
        "| mode:", currentFilterMode);
      if (!next) {
        clearChainFailures();
        if (fishHuntEnabled && fishHuntMode === "all" && fishQuotaLeft()) {
          sendAutopilotCommand("start", { i: -1, fishOnly: true }, false, false);
          setNote(DIVING_TEXT.huntRemainingFish, "info", 30000);
          return;
        }
        updateAutopilotUI();
        setNote(DIVING_TEXT.routeEmpty, "ok", 60000);
        return;
      }
      selectKerangTarget(next);
      sendAutopilotCommand("start", next, autoOpenChecked(), autoChainChecked());
    }

    function loadOpened(): Set<number> {
      return parseOpenedList(storageGet(`ks_opened_kerang_${today}`));
    }

    function saveOpened(): void {
      storageSet(`ks_opened_kerang_${today}`, JSON.stringify(Array.from(openedSet)));
    }

    function shellKey(k: HudShell): string {
      return `ks_skipped_kerang_${today}_${k.i}:${k.x}:${k.z}:${k.d}`;
    }

    function findCurrentShell(target: ShellRef | null): HudShell | null {
      if (!target || (target.hari && target.hari !== today)) return null;
      return allKerang.find((k) => k.i === target.i && k.x === target.x && k.z === target.z && k.d === target.d) || null;
    }

    function isOpened(k: HudShell): boolean {
      return k.dibuka === true || openedSet.has(k.i);
    }

    function isSkipped(k: HudShell): boolean {
      return dailySkipped.has(shellKey(k)) || isRuleSkipped(k) || k.unreachable === true;
    }

    function isRuleSkipped(k: HudShell): boolean {
      return skipRules.some((rule) => rule.hari === today && rule.i === k.i &&
        rule.x === k.x && rule.z === k.z && rule.d === k.d);
    }

    function isAvailable(k: HudShell): boolean {
      return !isOpened(k) && !isSkipped(k) && !chainFailures.has(shellKey(k));
    }

    const shellStatus: ShellStatus<HudShell> = { isOpened, isSkipped, isAvailable };

    function loadDailySkipped(): void {
      for (const k of allKerang) {
        const key = shellKey(k);
        if (storageGet(key) === "1") dailySkipped.add(key);
      }
    }

    function setDailySkip(k: HudShell, skipped: boolean): void {
      const key = shellKey(k);
      if (skipped) dailySkipped.add(key);
      else dailySkipped.delete(key);
      if (skipped) storageSet(key, "1");
      else storageRemove(key);
    }

    openedSet = loadOpened();
    loadDailySkipped();

    function refreshShellRoute(): void {
      const current = findCurrentShell(selectedKerang);
      setSelectedKerang(current && isAvailable(current) ? current : null);
      preloadOptimalRoute();
      renderList();
    }

    function replaceShellLayout(hari: string, shells: HudShell[]): void {
      if (hari !== today) {
        cancelChain();
        if (isAutopilotRunning) sendAutopilotCommand("stop");
        setSelectedKerang(null);
        dailySkipped.clear();
        chainFailures.clear();
        today = hari;
        openedSet = loadOpened();
        hasInitialShellLayout = false;
      }
      const prevOpened = new Set(openedSet);
      allKerang = shells;
      let openedChanged = false;
      const newlyOpened: HudShell[] = [];
      for (const k of allKerang) {
        if (k.dibuka === true && !openedSet.has(k.i)) {
          openedSet.add(k.i);
          openedChanged = true;
          if (hasInitialShellLayout && !prevOpened.has(k.i)) {
            newlyOpened.push(k);
          }
        }
      }
      hasInitialShellLayout = true;
      if (openedChanged) {
        saveOpened();
        void refreshMutiaraStatus();
        for (const k of newlyOpened) {
          reportShellOpenedToTracker(k);
        }
      }
      loadDailySkipped();
      refreshShellRoute();
    }

    life.listen<StorageEvent>(window, "storage", (e) => {
      if (!e.key?.startsWith(`ks_skipped_kerang_${today}_`)) return;
      if (e.newValue === "1") dailySkipped.add(e.key);
      else dailySkipped.delete(e.key);
      if (isAutopilotRunning && activeShell && isSkipped(activeShell)) sendAutopilotCommand("skip");
      refreshShellRoute();
    });

    // Detail event berasal dari dunia halaman (bisa dipalsukan skrip halaman): divalidasi
    // hud-model.ts dan di-escape sebelum innerHTML.
    life.listen<CustomEvent<unknown>>(window, "ks_real_kerang_loaded", (e) => {
      if (!onDivingPage()) return;
      const layout = parseKerangLoaded(e.detail);
      if (!layout) return;
      hasSceneLayout = true;
      lastPearlShellIndex = layout.pearlShellIndex;
      replaceShellLayout(layout.hari ?? getTodayWIB(), layout.shells);
    });

    async function loadDivingConfig(): Promise<void> {
      try {
        const config: unknown = await chrome.runtime.sendMessage({ type: "ks_diving_get_config" });
        if (!isValidDivingConfig(config) || !onDivingPage()) return;
        const countChanged = config.shellCount !== shellCount;
        shellCount = config.shellCount;
        if (config.skipShells) {
          skipRules = config.skipShells;
          if (isAutopilotRunning && activeShell && isRuleSkipped(activeShell)) sendAutopilotCommand("skip");
        }
        if (!hasSceneLayout && countChanged) {
          const hari = getTodayWIB();
          replaceShellLayout(hari, generateKerangFallback(hari, shellCount));
        } else if (config.skipShells) {
          refreshShellRoute();
        }
      } catch { /* extension dimuat ulang / service worker tidak menjawab */ }
    }

    // Penulisan DOM HUD dari tick 20 Hz: tulis hanya bila isinya berubah.
    let lastSpawnListEl: HTMLElement | null = null;
    let lastSpawnListHtml = "";
    function setTextIfChanged(el: HTMLElement | null, text: string): void {
      if (el && el.textContent !== text) el.textContent = text;
    }

    life.listen<CustomEvent<unknown>>(window, "ks_diving_tick", (e) => {
      const tick = parseTickDetail(e.detail);
      const pos = tick.position;
      if (pos) {
        const nowSample = Date.now();
        const sample = { x: pos.x, z: pos.z, d: pos.kedalaman, t: nowSample };
        measuredSwimSpeedMps = nextSwimSpeed(lastSpeedSample, sample, measuredSwimSpeedMps);
        lastSpeedSample = sample;
        if (nowSample - lastEtaUiUpdateAt >= 1000) {
          lastEtaUiUpdateAt = nowSample;
          updatePotensiStatsUI();
        }
        livePlayer.x = pos.x;
        livePlayer.z = pos.z;
        livePlayer.kedalaman = pos.kedalaman;
        livePlayer.arah = pos.arah;
        livePlayer.yaw = pos.yaw;
        livePlayer.valid = true;
        livePlayer.source = pos.source;
      }
      const tk = tick.tangkapan;
      if (tk) {
        liveTangkapan.hariIni = tk.hariIni ?? liveTangkapan.hariIni;
        liveTangkapan.perHari = tk.perHari ?? liveTangkapan.perHari;
        liveTangkapan.tasCount = tk.tasCount ?? liveTangkapan.tasCount;
        liveTangkapan.tasMaks = tk.tasMaks ?? liveTangkapan.tasMaks;
        setTextIfChanged(byId("ks-fish-hunt-status"), DIVING_TEXT.catchStatus(
          formatRatio(liveTangkapan.hariIni, liveTangkapan.perHari), formatRatio(liveTangkapan.tasCount, liveTangkapan.tasMaks)));
        const listEl = byId("ks-fish-spawn-list");
        if (listEl && tk.spawns.length > 0) {
          // Tick datang 20x/detik: bangun ulang daftar hanya bila HTML-nya berubah (hindari reflow).
          const html = fishSpawnListHtml(tk.spawns);
          if (listEl !== lastSpawnListEl || html !== lastSpawnListHtml) {
            listEl.innerHTML = html;
            lastSpawnListEl = listEl;
            lastSpawnListHtml = html;
          }
        }
      }
      if (tick.liveAction !== null) {
        setTextIfChanged(byId("ks-diving-live-action"), tick.liveAction);
        markIdle(byId("ks-diving-live-action"), tick.liveAction);
        const livePill = byId("ks-diving-live-pill");
        if (livePill) {
          const state = liveBadge(isAutopilotRunning, chainPending);
          const live = state === "ready" ? "false" : "true";
          if (livePill.dataset.live !== live) livePill.dataset.live = live;
          setTextIfChanged(livePill, liveBadgeText(state));
        }
      }
    });

    life.listen<CustomEvent<unknown>>(window, "ks_shell_opened_auto", (e) => {
      const opened = parseShellOpened(e.detail);
      if (!opened) return;
      const k = findCurrentShell(opened.kerang);
      if (!k || !opened.ok) return;
      openedSet.add(k.i);
      saveOpened();
      refreshShellRoute();

      if (opened.autoChain) {
        scheduleChain(chainGapMs(), DIVING_TEXT.opened(k.i));
      } else {
        setNote(DIVING_TEXT.opened(k.i), "ok", 6000);
      }
    });

    life.listen<CustomEvent<unknown>>(window, "ks_autopilot_status", (e) => {
      const st = parseAutopilotStatus(e.detail);
      if (!st) return;
      isAutopilotRunning = st.active;
      if (!st.active) fishOnlyRunFromForce = false;
      activeShell = st.active ? findCurrentShell(st.target) : null;
      if (!st.active) autopilotAvoidMode = "none";
      updateAutopilotUI();

      if (st.active) {
        statusNote = null;
        if (activeShell && isAvailable(activeShell)) {
          setSelectedKerang(activeShell);
          renderList();
        }
        return;
      }
      if (st.reason === "arrived") {
        renderList();
        return; // Rantai dilanjutkan setelah konfirmasi buka.
      }
      if (st.reason === "fish_done") {
        renderList();
        setNote(DIVING_TEXT.fishHuntDone, "ok", 8000);
        return;
      }

      const why = stopReasonText(st.reason);
      console.warn("[DivingChain] berhenti:", st.reason, "kerang", st.target?.i);

      const dailySkip = isDailySkipReason(st.reason);
      const failedOpen = st.reason === "open_failed";
      const k = findCurrentShell(st.target);
      if ((dailySkip || failedOpen) && k && !isOpened(k)) {
        if (dailySkip && !isRuleSkipped(k)) setDailySkip(k, true);
        const autoChain = st.autoChain ?? autoChainChecked();
        if (failedOpen && autoChain) chainFailures.add(shellKey(k));
        setSelectedKerang(null);
        refreshShellRoute();
        if (autoChain) {
          scheduleChain(1500, `Kerang #${k.i} ${why}`);
        } else {
          setNote(`Kerang #${k.i} ${why}`, "warn", 15000);
        }
      } else {
        cancelChain();
        clearChainFailures();
        renderList();
        setNote(DIVING_TEXT.stopped(why), "warn", 15000);
      }
    });

    life.listen<CustomEvent<unknown>>(window, "ks_autopilot_avoid", (e) => {
      autopilotAvoidMode = parseAvoidMode(e.detail);
    });

    life.listen<CustomEvent<unknown>>(window, "ks_autopilot_shark", (e) => {
      shark = parseSharkState(e.detail);
    });

    function broadcastTeleportConfig(): void {
      window.dispatchEvent(new CustomEvent("ks_teleport_config", {
        detail: { enabled: teleportEnabled }
      }));
    }

    function setTeleportEnabled(enabled: boolean): void {
      teleportEnabled = enabled;
      storageSet(STORAGE_KEYS.teleport, teleportEnabled ? "1" : "0");
      const cb = byId<HTMLInputElement>("ks-teleport-check");
      if (cb) cb.checked = teleportEnabled;
      broadcastTeleportConfig();
    }

    function broadcastSwimSpeedConfig(): void {
      window.dispatchEvent(new CustomEvent("ks_swim_speed_config", {
        detail: { mult: swimSpeedMult }
      }));
    }

    function updateSwimSpeedButtons(): void {
      for (const [val, id] of SWIM_SPEED_BTN_IDS) {
        const btn = byId(id);
        if (!btn) continue;
        const active = val === swimSpeedMult;
        btn.ariaPressed = String(active);
      }
    }

    function setSwimSpeedMult(mult: number): void {
      if (!isSwimSpeed(mult)) return;
      swimSpeedMult = mult;
      measuredSwimSpeedMps = null;
      storageSet(STORAGE_KEYS.swimSpeed, String(mult));
      updateSwimSpeedButtons();
      broadcastSwimSpeedConfig();
      updatePotensiStatsUI();
      broadcastTeleportConfig();
    }

    function broadcastRouteLineConfig(): void {
      window.dispatchEvent(new CustomEvent("ks_route_line_config", {
        detail: {
          enabled: route3DEnabled,
          selectedShell: selectedKerang || null
        }
      }));
    }

    function setRoute3DEnabled(enabled: boolean): void {
      route3DEnabled = enabled;
      storageSet(STORAGE_KEYS.route3D, route3DEnabled ? "1" : "0");
      const cb = byId<HTMLInputElement>("ks-route-3d-check");
      if (cb) cb.checked = route3DEnabled;
      broadcastRouteLineConfig();
      updateSwimSpeedButtons();
      broadcastSwimSpeedConfig();
      broadcastTeleportConfig();
    }

    function broadcastFishHuntConfig(): void {
      window.dispatchEvent(new CustomEvent("ks_fish_hunt_config", {
        detail: {
          enabled: fishHuntEnabled,
          mode: fishHuntMode,
          force: fishForceEnabled,
          antiRugi: antiRugiEnabled,
          remainingShells: preloadedRoute.order
        }
      }));
    }

    function broadcastFishWallhackConfig(): void {
      window.dispatchEvent(new CustomEvent("ks_fish_wallhack_config", {
        detail: {
          esp2d: fishEsp2dEnabled,
          chams3d: fishChams3dEnabled,
          filter: fishWallhackFilter
        }
      }));
    }

    function broadcastShellWallhackConfig(): void {
      window.dispatchEvent(new CustomEvent("ks_shell_wallhack_config", {
        detail: {
          esp2d: shellEsp2dEnabled
        }
      }));
    }

    function setAntiRugiEnabled(enabled: boolean): void {
      antiRugiEnabled = enabled;
      storageSet(STORAGE_KEYS.antiRugi, antiRugiEnabled ? "1" : "0");
      const cb = byId<HTMLInputElement>("ks-anti-rugi-check");
      if (cb) cb.checked = antiRugiEnabled;
      broadcastFishHuntConfig();
    }

    function setFishForceEnabled(enabled: boolean): void {
      fishForceEnabled = enabled;
      storageSet(STORAGE_KEYS.fishForce, fishForceEnabled ? "1" : "0");
      const cb = byId<HTMLInputElement>("ks-fish-force-check");
      if (cb) cb.checked = fishForceEnabled;
      broadcastFishHuntConfig();
      // Target ikan-saja tidak punya kerang; tanpa ganti target autopilot terus memburu ikan setelah
      // "Fish only" dimatikan. Lanjutkan ke kerang berikutnya di rute.
      if (!enabled && isAutopilotRunning && fishOnlyRunFromForce) {
        startNextChain();
        // Tidak ada kerang/ikan untuk dilanjutkan: hentikan target ikan-saja.
        if (fishOnlyRunFromForce) sendAutopilotCommand("stop");
      }
    }

    function setFishHuntEnabled(enabled: boolean): void {
      fishHuntEnabled = enabled;
      storageSet(STORAGE_KEYS.fishHunt, fishHuntEnabled ? "1" : "0");
      const cb = byId<HTMLInputElement>("ks-fish-hunt-check");
      if (cb) cb.checked = fishHuntEnabled;
      const opts = byId("ks-fish-hunt-options");
      if (opts) opts.style.display = fishHuntEnabled ? "flex" : "none";
      broadcastFishHuntConfig();
    }

    function setFishHuntMode(mode: FishHuntMode): void {
      fishHuntMode = mode;
      storageSet(STORAGE_KEYS.fishMode, fishHuntMode);
      const rNear = byId<HTMLInputElement>("ks-fish-mode-near");
      const rAll = byId<HTMLInputElement>("ks-fish-mode-all");
      if (rNear) rNear.checked = fishHuntMode === "near_route";
      if (rAll) rAll.checked = fishHuntMode === "all";
      broadcastFishHuntConfig();
    }

    function setHumanizeEnabled(enabled: boolean): void {
      humanizeEnabled = enabled;
      storageSet(STORAGE_KEYS.humanize, humanizeEnabled ? "1" : "0");
      const cb = byId<HTMLInputElement>("ks-humanize-check");
      if (cb) cb.checked = humanizeEnabled;
      window.dispatchEvent(new CustomEvent("ks_humanize_toggle", {
        detail: { enabled: humanizeEnabled }
      }));
    }

    function sendAutopilotCommand(action: AutopilotAction, target?: AutopilotTarget | null, autoOpen = true, autoChain = true): void {
      fishOnlyRunFromForce = false;
      window.dispatchEvent(new CustomEvent("ks_autopilot_command", {
        detail: {
          action,
          target: target ? { ...target, hari: today } : undefined,
          autoOpen,
          autoChain,
          humanize: humanizeEnabled,
          swimSpeed: swimSpeedMult,
          teleport: teleportEnabled,
          fishHunt: {
            enabled: fishHuntEnabled,
            mode: fishHuntMode,
            force: fishForceEnabled,
            antiRugi: antiRugiEnabled,
            remainingShells: preloadedRoute.order
          }
        }
      }));
    }

    function preloadOptimalRoute(): PreloadedRoute {
      const remaining = allKerang.filter(isAvailable);
      const startPos = { x: livePlayer.x, z: livePlayer.z, d: livePlayer.kedalaman };
      const plan = routeApiModule.planRoute({ mode: currentFilterMode, startPos, shells: remaining });
      const rankById = new Map<number, number>();
      plan.order.forEach((k, idx) => rankById.set(k.i, idx + 1));
      preloadedRoute = {
        mode: currentFilterMode,
        order: plan.order,
        rankById,
        totalDist: plan.totalDist,
        totalTime: plan.totalTime
      };
      broadcastFishHuntConfig();
      return preloadedRoute;
    }
    preloadOptimalRoute();

    function playerPos(): { x: number; z: number; d: number } {
      return { x: livePlayer.x, z: livePlayer.z, d: livePlayer.kedalaman };
    }

    function getNextNearestShell(): HudShell | null {
      if (preloadedRoute.mode !== currentFilterMode || preloadedRoute.order.length === 0) {
        preloadOptimalRoute();
      }
      const planned = preloadedRoute.order.find(isAvailable);
      if (planned) return planned;
      return nearestFallbackShell(currentFilterMode, allKerang.filter(isAvailable), playerPos());
    }

    function getNextChainShell(): HudShell | null {
      if (!randomTargetsEnabled) return getNextNearestShell();
      const { primary, shallow } = chainCandidates(currentFilterMode, allKerang, isAvailable);
      return targetPicker.pickNext({ primary, shallow, player: playerPos() });
    }

    function chainGapMs(): number {
      return humanizeEnabled ? human.chainGapMs() : 4200;
    }

    // UI: Panah Penunjuk Arah (Nav Compass HUD)
    function createCompassHUD(): void {
      if (byId("ks-compass-hud")) return;

      const compass = document.createElement("div");
      compass.id = "ks-compass-hud";
      compass.className = "ks-hud ks-hud--compass";
      compass.role = "region";
      compass.ariaLabel = DIVING_TEXT.compassLabel;
      compass.setAttribute?.("data-activity", "diving");
      compass.innerHTML = COMPASS_HUD_HTML;
      document.body.appendChild(compass);

      hudDisposers.push(life.add(makeDraggable(compass, {
        handle: compass,
        storageKey: DIVING_COMPASS_POS_KEY
      })));

      const apBtn = byId("ks-hud-autopilot-btn");
      if (apBtn) {
        apBtn.onclick = (e) => {
          e.stopPropagation();
          toggleAutopilot();
        };
      }

      const info = byId("ks-compass-info");
      if (info) {
        info.onclick = () => {
          if (ws) {
            ws.open();
            return;
          }
          const toggle = byId("ks-radar-toggle");
          if (toggle?.ariaExpanded === "false") toggle.click();
          toggle?.focus();
        };
      }
    }

    function toggleAutopilot(): void {
      // STOP juga membatalkan jeda rantai yang sedang berjalan.
      if (isAutopilotRunning || chainPending) {
        const wasChain = chainPending;
        cancelChain();
        if (isAutopilotRunning) {
          sendAutopilotCommand("stop");
        } else if (wasChain) {
          clearChainFailures();
          setNote(DIVING_TEXT.chainCancelled, "info", 8000);
          updateAutopilotUI();
        }
      } else {
        clearChainFailures();
        if (selectedKerang && !isAvailable(selectedKerang)) setSelectedKerang(null);
        statusNote = null;
        if (!selectedKerang) {
          const next = getNextNearestShell();
          if (next) selectKerangTarget(next);
        }
        if (selectedKerang) {
          sendAutopilotCommand("start", selectedKerang, autoOpenChecked(), autoChainChecked());
        }
      }
    }

    function clearChainFailures(): void {
      if (!chainFailures.size) return;
      chainFailures.clear();
      refreshShellRoute();
    }

    // Tampilan tombol dihitung dari status nyata (isAutopilotRunning, chainPending), bukan
    // dari argumen event, lalu disinkronkan tiap frame. Jadi tombol tidak bisa tertinggal
    // walau satu event gagal diproses atau HUD dibuat ulang saat pindah halaman.
    //   idle = "Start" (ikon start) | run = "Stop" (ikon stop) | wait = "Stop (waiting)"
    function autopilotMode(): ApMode {
      return isAutopilotRunning ? "run" : chainPending ? "wait" : "idle";
    }

    function syncAutopilotUI(): void {
      const mode = autopilotMode();
      for (const [id, variant] of [
        ["ks-hud-autopilot-btn", "compass"],
        ["ks-radar-autopilot-btn", "radar"]
      ] as const) {
        const button = byId(id);
        if (button && button.dataset.apMode !== mode) {
          button.dataset.apMode = mode;
          button.innerHTML = autopilotButtonHtml(mode, variant);
        }
      }
    }

    function updateAutopilotUI(): void {
      reportDivingRun();
      syncAutopilotUI();
      const markOpened = byId<HTMLButtonElement>("ks-mark-opened");
      if (markOpened) markOpened.disabled = isAutopilotRunning;
    }

    // Tulis DOM hanya jika nilainya berubah agar loop per-frame tidak memicu
    // style recalc/layout setiap frame di atas kanvas game.
    const hudDomCache = new WeakMap<HTMLElement, Map<string, string>>();
    function hudSet(el: HTMLElement | null, key: string, value: string, apply: (el: HTMLElement, value: string) => void): void {
      if (!el) return;
      let cache = hudDomCache.get(el);
      if (!cache) {
        cache = new Map();
        hudDomCache.set(el, cache);
      }
      if (cache.get(key) === value) return;
      cache.set(key, value);
      apply(el, value);
    }
    const setText = (el: HTMLElement | null, v: string): void => hudSet(el, "text", v, (e, x) => { e.textContent = x; });
    const setHtml = (el: HTMLElement | null, v: string): void => hudSet(el, "html", v, (e, x) => { e.innerHTML = x; });
    const setStyle = (el: HTMLElement | null, prop: StyleProp, v: string): void =>
      hudSet(el, `style:${prop}`, v, (e, x) => { e.style[prop] = x; });
    /** State presentasi lewat data-* (warna di hud.css, bukan dari JS). */
    const setData = (el: HTMLElement | null, key: string, v: string): void =>
      hudSet(el, `data:${key}`, v, (e, x) => { e.dataset[key] = x; });

    // Update Loop Panah Penunjuk Arah (60 FPS) dengan Rumus Game Asli.
    // Hanya boleh ada satu loop; dihentikan saat keluar dari /diving atau HUD dilepas.
    function stopCompassLoop(): void {
      if (compassRafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(compassRafId);
      compassRafId = 0;
    }

    function startCompassLoop(): void {
      stopCompassLoop();
      createCompassHUD();

      const arrowSvg = byId("ks-arrow-svg");
      const titleEl = byId("ks-compass-title");
      const badgeEl = byId("ks-compass-badge");
      const distEl = byId("ks-compass-dist");
      const depthEl = byId("ks-compass-depth");
      const compassBox = byId("ks-compass-hud");

      let lastListUpdate = 0;
      let shownDeg: number | null = null;
      let lastFrameAt = 0;

      function tick(frameAt?: number): void {
        if (!compassBox || byId("ks-compass-hud") !== compassBox || !onDivingPage()) {
          compassRafId = 0;
          return;
        }
        compassRafId = requestAnimationFrame(tick);
        const frameNow = typeof frameAt === "number" ? frameAt : Date.now();
        const frameDt = lastFrameAt > 0 ? frameNow - lastFrameAt : 0;
        lastFrameAt = frameNow;
        syncAutopilotUI();

        const mode = autopilotMode();
        const note = statusNote && statusNote.until > Date.now() ? statusNote : null;
        const shk = sharkBanner(shark);

        if (!selectedKerang) {
          const stats = getPotensiStats();
          if (shk) setToneText(titleEl, shk.text, shk.tone);
          else if (note) setToneText(titleEl, note.text, note.tone);
          else if (stats.availablePotensi > 0) setToneText(titleEl, DIVING_TEXT.pickTarget);
          else setToneText(titleEl, DIVING_TEXT.allPearlKerangDone, "ok");
          if (badgeEl) {
            setStyle(badgeEl, "display", mode === "wait" ? "inline-block" : "none");
            setText(badgeEl, liveBadgeText("waiting"));
            setData(badgeEl, "state", "waiting");
          }
          setHtml(distEl, compassIdleDistHtml(stats));
          setHtml(depthEl, compassIdleDepthHtml(stats));
          if (depthEl) delete depthEl.dataset.tone;
          shownDeg = null;
          if (arrowSvg) setStyle(arrowSvg, "transform", "rotate(0deg)");
          setData(compassBox, "arrow", "idle");
          setData(compassBox, "frame", shk ? "shark" : mode === "wait" ? "wait" : "idle");
          return;
        }

        const target = selectedKerang;
        const { deg, dist3D, dd } = compassReading(livePlayer, target);

        // Data posisi 20 Hz, panah 60 fps: haluskan agar tidak melompat tiap tick.
        shownDeg = smoothAngleDeg(shownDeg, deg, frameDt);
        if (arrowSvg) {
          setStyle(arrowSvg, "transform", `rotate(${shownDeg.toFixed(1)}deg)`);
        }
        const near = dist3D <= 3.2;
        setData(compassBox, "arrow", near ? "near" : isAutopilotRunning ? "run" : target.kategori);
        setData(compassBox, "frame", near ? "near" : shk ? "shark" : isAutopilotRunning ? "run" : mode === "wait" ? "wait" : target.kategori);

        if (shk) {
          setToneText(titleEl, shk.text, shk.tone);
        } else if (note && !isAutopilotRunning) {
          setToneText(titleEl, note.text, note.tone);
        } else if (isAutopilotRunning) {
          if (autopilotAvoidMode === "manual") setToneText(titleEl, DIVING_TEXT.manualTo(target.i), "info");
          else if (autopilotAvoidMode === "recover") setToneText(titleEl, DIVING_TEXT.recoverTo(target.i), "warn");
          else if (autopilotAvoidMode === "avoid" || autopilotAvoidMode === "blocked") setToneText(titleEl, DIVING_TEXT.avoidTo(target.i), "warn");
          else setToneText(titleEl, DIVING_TEXT.swimmingTo(target.i), "info");
        } else if (near) {
          setToneText(titleEl, DIVING_TEXT.readyToOpen(target.i), "ok");
        } else {
          setToneText(titleEl, DIVING_TEXT.shellReward(target.i, target.kategori === "langka"));
        }

        if (badgeEl) {
          setStyle(badgeEl, "display", "inline-block");
          setText(badgeEl, isAutopilotRunning ? liveBadgeText("running") : mode === "wait" ? liveBadgeText("waiting")
            : DIVING_TEXT.categoryBadge(target.kategori === "langka"));
          setData(badgeEl, "state", isAutopilotRunning ? "running" : mode === "wait" ? "waiting" : target.kategori);
        }

        setHtml(distEl, compassDistHtml(dist3D));

        if (depthEl) {
          const depth = compassDepth(dd, target.d);
          setHtml(depthEl, depth.html);
          setData(depthEl, "tone", depth.tone);
        }

        const now = Date.now();
        if (now - lastListUpdate > 1000) {
          lastListUpdate = now;
          updateListDistances();
        }
      }

      compassRafId = requestAnimationFrame(tick);
    }

    function bindCheckbox(id: string, initial: boolean, onChange: (checked: boolean) => void): void {
      const cb = byId<HTMLInputElement>(id);
      if (!cb) return;
      cb.checked = initial;
      cb.onchange = () => onChange(Boolean(cb.checked));
    }

    function bindToggleButton(id: string, _label: string, get: () => boolean, set: (on: boolean) => void): void {
      const btn = byId(id);
      if (!btn) return;
      // R6.3C: label tetap (baris switch); status dibaca dari aria-pressed.
      const render = (): void => {
        btn.ariaPressed = String(get());
      };
      render();
      btn.onclick = () => {
        set(!get());
        render();
      };
    }

    // Log diagnostik: game-bridge (dunia halaman) menyimpan buffer 400 entri dan membalas
    // event ks_diving_dump. Salin berhasil bila diizinkan browser; kalau tidak, tampil kotak teks.
    function copyDiagnosticLog(copyBtn: HTMLElement): void {
      const flash = (t: string): void => {
        copyBtn.textContent = t;
        life.timeout(() => { copyBtn.textContent = DIVING_TEXT.copyLog; }, 2500);
      };
      let answered = false;
      const stopListening = life.listen<CustomEvent<unknown>>(window, "ks_diving_dump_result", (ev) => {
        answered = true;
        stopListening();
        const text = parseDumpText(ev.detail);
        const fallback = (): void => {
          const ta = document.createElement("textarea");
          ta.value = text;
          ta.className = "ks-diving-copy-fallback";
          document.body.appendChild(ta);
          ta.select();
          let ok = false;
          try { ok = document.execCommand("copy"); } catch { /* tidak didukung */ }
          if (ok) ta.remove();
          flash(ok ? copiedLogText(text) : DIVING_TEXT.copyManual);
        };
        const clipboard = navigator.clipboard as Clipboard | undefined;
        if (typeof clipboard?.writeText === "function") {
          clipboard.writeText(text).then(() => flash(copiedLogText(text)), fallback);
        } else {
          fallback();
        }
      });
      window.dispatchEvent(new CustomEvent("ks_diving_dump"));
      life.timeout(() => {
        if (!answered) {
          stopListening();
          flash(DIVING_TEXT.logNotReady);
        }
      }, 1500);
    }

    // Reset daftar kerang terbuka: aksi massal tak dapat dibatalkan → armed confirm
    // (UX-GUIDELINES §4.3), menggantikan confirm() yang memblokir loop kompas & halaman game.
    // Kunci = isi openedSet: kerang baru terbuka saat armed memaksa konfirmasi ulang.
    const resetConfirm = createArmedConfirm(() => Date.now());
    const resetKey = (): string => `reset:${[...openedSet].sort((a, b) => a - b).join(",")}`;

    function syncResetButton(): void {
      const btn = byId<HTMLButtonElement>("ks-reset-opened-btn");
      if (!btn) return;
      const armedKey = resetConfirm.armedKey();
      if (armedKey !== null && armedKey !== resetKey()) resetConfirm.disarm();
      const armed = resetConfirm.armedKey() !== null;
      const text = armed ? DIVING_TEXT.resetOpenedArmed(openedSet.size) : DIVING_TEXT.resetOpened;
      if (btn.textContent !== text) btn.textContent = text;
      btn.dataset.armed = armed ? "true" : "false";
      btn.title = armed ? UI_TEXT.confirmHint : "";
      btn.disabled = openedSet.size === 0;
    }

    function bindResetOpened(btn: HTMLElement): void {
      btn.onclick = () => {
        if (openedSet.size === 0) return;
        const result = resetConfirm.press(resetKey());
        if (result === "ignored") return;
        if (result === "confirmed") {
          openedSet.clear();
          saveOpened();
          refreshShellRoute();
        } else {
          life.timeout(syncResetButton, ARMED_CONFIRM_WINDOW_MS + 50);
        }
        syncResetButton();
      };
      syncResetButton();
    }

    function radarInitial(): RadarHudInitial {
      return {
        autoOpen: autoOpenEnabled,
        autoChain: autoChainEnabled,
        fishHunt: fishHuntEnabled,
        fishMode: fishHuntMode,
        fishForce: fishForceEnabled,
        antiRugi: antiRugiEnabled,
        humanize: humanizeEnabled,
        randomTargets: randomTargetsEnabled,
        route3D: route3DEnabled,
        teleport: teleportEnabled
      };
    }

    // Floating Radar HUD di Pojok Kanan
    function initRadarUI(): void {
      if (byId("ks-diving-radar-hud")) return;

      const hud = document.createElement("div");
      hud.id = "ks-diving-radar-hud";
      hud.className = "ks-hud";
      hud.setAttribute?.("data-activity", "diving");
      // Opsional: DOM tiruan di tes tidak mengimplementasikan setAttribute.
      hud.setAttribute?.("aria-labelledby", "ks-diving-radar-hud-title");
      hud.setAttribute?.("role", "region");
      hud.innerHTML = radarHudHtml(radarInitial());
      document.body.appendChild(hud);

      hudDisposers.push(life.add(makeDraggable(hud, {
        handle: byId("ks-radar-header") ?? undefined,
        storageKey: DIVING_RADAR_POS_KEY
      })));

      bindMinimize({
        button: byId("ks-radar-toggle"),
        body: byId("ks-radar-content"),
        storageKey: minimizeStorageKey(DIVING_RADAR_POS_KEY),
        shownDisplay: "block"
      });
      const scope = life.child();
      hudDisposers.push(() => scope.dispose());
      bindRadarControls(scope);
    }

    /** Tampilan workspace (R6.2C): kontrol panel radar, dipasang ulang dari state mesin setiap kali dibuka. */
    function mountView(container: HTMLElement, viewLife: Lifecycle): void {
      container.innerHTML = divingViewHtml(radarInitial());
      viewLife.add(() => { container.innerHTML = ""; });
      bindRadarControls(viewLife);
      renderTargetTracker(selectedKerang);
      updateAutopilotUI();
      renderTrackerPanel();
    }

    /**
     * Ikat kontrol panel radar (lama atau workspace). Tidak mengirim setelan ke dunia halaman: siaran setelan
     * milik mesin (initAll), jadi membuka/menutup tampilan tidak mengubah konfigurasi.
     */
    function bindRadarControls(scope: Lifecycle): void {
      const savedTab = storageGet(STORAGE_KEYS.activeTab);
      const initialTab: DivingTab = isDivingTab(savedTab) ? savedTab : "main";

      const divingTab = (id: DivingTab): TabElement | null => byId(`ks-diving-tab-${id}`);

      function switchDivingTab(tabId: DivingTab, onMount = false): void {
        storageSet(STORAGE_KEYS.activeTab, tabId);
        for (const id of DIVING_TABS) {
          const panel = byId(`ks-diving-panel-${id}`);
          if (panel) panel.style.display = id === tabId ? "block" : "none";
        }
        applyTabSelection(DIVING_TABS, tabId, divingTab);
        if (tabId === "pearls") {
          void refreshMutiaraStatus(true);
          void refreshTrackerStats();
        }
        if (tabId === "tracker") {
          // C-01: memasang ulang tampilan pada tab History menyegarkan paling cepat sekali per 15 dtk; klik tab tetap langsung.
          const now = Date.now();
          if (onMount && now - lastTrackerShowAt < SHOW_REFRESH_MIN_MS) return;
          lastTrackerShowAt = now;
          void refreshTrackerStats();
        }
      }

      for (const id of DIVING_TABS) {
        const tabBtn = byId(`ks-diving-tab-${id}`);
        if (tabBtn) tabBtn.onclick = () => switchDivingTab(id);
      }
      scope.add(bindTabKeyboard({ ids: DIVING_TABS, tab: divingTab, panelId: (id) => `ks-diving-panel-${id}`, select: switchDivingTab }));
      switchDivingTab(initialTab, true);

      function updateFilterButtons(): void {
        for (const [id, mode] of FILTER_BUTTONS) {
          const btn = byId(id);
          if (!btn) continue;
          const pressed = String(currentFilterMode === mode);
          btn.ariaPressed = pressed;
          btn.setAttribute?.("aria-pressed", pressed);
        }
      }

      function setFilterMode(mode: RouteMode): void {
        currentFilterMode = mode;
        storageSet(STORAGE_KEYS.routeMode, mode);
        preloadOptimalRoute();
        updateFilterButtons();
        if (isAutopilotRunning && activeShell?.fishOnly !== true) {
          const next = getNextNearestShell();
          if (next) {
            setSelectedKerang(next);
            sendAutopilotCommand("start", next, autoOpenChecked(), autoChainChecked());
          } else {
            sendAutopilotCommand("stop");
          }
        }
        renderList();
      }

      for (const [id, mode] of FILTER_BUTTONS) {
        const btn = byId(id);
        if (btn) btn.onclick = () => setFilterMode(mode);
      }

      const pickNearest = byId("ks-pick-nearest");
      if (pickNearest) {
        pickNearest.onclick = () => {
          const next = getNextNearestShell();
          if (next) selectKerangTarget(next);
        };
      }

      const copyBtn = byId("ks-copy-log-btn");
      if (copyBtn) copyBtn.onclick = () => copyDiagnosticLog(copyBtn);

      const resetBtn = byId("ks-reset-opened-btn");
      if (resetBtn) bindResetOpened(resetBtn);
      const pearlRefreshBtn = byId("ks-pearl-refresh-btn");
      if (pearlRefreshBtn) {
        pearlRefreshBtn.onclick = () => { void refreshMutiaraStatus(true); void refreshTrackerStats(); };
      }
      const trackerRefreshBtn = byId("ks-tracker-refresh-btn");
      if (trackerRefreshBtn) {
        trackerRefreshBtn.onclick = () => { void refreshTrackerStats(); };
      }

      bindCheckbox("ks-auto-open-check", autoOpenEnabled, (on) => { autoOpenEnabled = on; });
      bindCheckbox("ks-auto-chain-check", autoChainEnabled, (on) => { autoChainEnabled = on; });
      bindCheckbox("ks-humanize-check", humanizeEnabled, setHumanizeEnabled);
      bindCheckbox("ks-random-targets-check", randomTargetsEnabled, (on) => {
        randomTargetsEnabled = on;
        storageSet(STORAGE_KEYS.randomTargets, randomTargetsEnabled ? "1" : "0");
      });
      bindCheckbox("ks-fish-hunt-check", fishHuntEnabled, setFishHuntEnabled);
      bindCheckbox("ks-route-3d-check", route3DEnabled, setRoute3DEnabled);
      for (const [val, id] of SWIM_SPEED_BTN_IDS) {
        const btn = byId(id);
        if (btn) btn.onclick = () => setSwimSpeedMult(val);
      }
      updateSwimSpeedButtons();
      bindCheckbox("ks-teleport-check", teleportEnabled, setTeleportEnabled);
      const fishModeNear = byId<HTMLInputElement>("ks-fish-mode-near");
      const fishModeAll = byId<HTMLInputElement>("ks-fish-mode-all");
      if (fishModeNear) {
        fishModeNear.onchange = () => { if (fishModeNear.checked) setFishHuntMode("near_route"); };
      }
      if (fishModeAll) {
        fishModeAll.onchange = () => { if (fishModeAll.checked) setFishHuntMode("all"); };
      }
      bindCheckbox("ks-fish-force-check", fishForceEnabled, setFishForceEnabled);
      bindCheckbox("ks-anti-rugi-check", antiRugiEnabled, setAntiRugiEnabled);

      bindToggleButton("ks-fish-esp2d", DIVING_TOGGLE_LABELS.fishEsp, () => fishEsp2dEnabled, (on) => {
        fishEsp2dEnabled = on;
        broadcastFishWallhackConfig();
      });
      bindToggleButton("ks-shell-esp2d", DIVING_TOGGLE_LABELS.shellEsp, () => shellEsp2dEnabled, (on) => {
        shellEsp2dEnabled = on;
        broadcastShellWallhackConfig();
      });
      bindToggleButton("ks-fish-chams3d", DIVING_TOGGLE_LABELS.fishChams, () => fishChams3dEnabled, (on) => {
        fishChams3dEnabled = on;
        broadcastFishWallhackConfig();
      });
      const updateFishWallhackFilterButtons = (): void => {
        for (const [flt, id] of FISH_WALLHACK_FLT_IDS) {
          const btn = byId(id);
          if (!btn) continue;
          const active = flt === fishWallhackFilter;
          btn.ariaPressed = String(active);
        }
      };
      for (const [flt, id] of FISH_WALLHACK_FLT_IDS) {
        const btn = byId(id);
        if (!btn) continue;
        btn.onclick = () => {
          fishWallhackFilter = flt;
          updateFishWallhackFilterButtons();
          broadcastFishWallhackConfig();
        };
      }
      updateFishWallhackFilterButtons();

      const radarApBtn = byId("ks-radar-autopilot-btn");
      if (radarApBtn) radarApBtn.onclick = () => toggleAutopilot();

      const markOpened = byId("ks-mark-opened");
      if (markOpened) {
        markOpened.onclick = () => {
          if (!selectedKerang || isAutopilotRunning) return;
          openedSet.add(selectedKerang.i);
          saveOpened();
          refreshShellRoute();
        };
      }

      const skipBtn = byId("ks-skip-shell");
      if (skipBtn) {
        skipBtn.onclick = () => {
          const k = findCurrentShell(isAutopilotRunning ? activeShell : selectedKerang);
          if (!k || !isAvailable(k)) return;
          if (isAutopilotRunning) {
            sendAutopilotCommand("skip");
          } else {
            setDailySkip(k, true);
            refreshShellRoute();
            setNote(DIVING_TEXT.skippedShell(k.i), "info", 15000);
          }
          byId("ks-pick-nearest")?.focus?.();
        };
      }

      updateFilterButtons();
      renderList();
    }

    function selectKerangTarget(k: HudShell): void {
      if (isAutopilotRunning || !isAvailable(k)) return;
      setSelectedKerang(k);
      renderList();
    }

    function setSelectedKerang(k: HudShell | null): void {
      selectedKerang = k;
      broadcastRouteLineConfig();
      renderTargetTracker(k);
    }

    function renderTargetTracker(k: HudShell | null): void {
      const tracker = byId("ks-target-tracker");
      if (tracker) {
        tracker.style.display = k ? "" : "none";
        if (!k) return;
        const title = byId("ks-target-title");
        if (title) title.textContent = targetTitleText(k);
        const coords = byId("ks-target-coords");
        if (coords) coords.innerHTML = targetCoordsHtml(k);
      }
    }

    function getPotensiStats(): PotensiStats {
      return potensiStats(allKerang, shellStatus);
    }

    function trackerRow(text: string, toneClass: string, time: string, card: boolean): HTMLDivElement {
      const row = document.createElement("div");
      row.className = card ? "ks-diving-row ks-diving-row--card" : "ks-diving-row";
      const left = document.createElement("span");
      left.textContent = text;
      left.className = toneClass;
      const right = document.createElement("span");
      right.textContent = time.slice(0, 8);
      row.appendChild(left);
      row.appendChild(right);
      return row;
    }

    /** Nama penemu untuk tampilan; baris lama yang tercatat dengan nama tempat ditampilkan anonim. */
    function finderName(username: string): string {
      const name = username.trim();
      if (!name || (divingVenueName && name === divingVenueName)) return DIVING_TEXT.anonymous;
      return name;
    }

    function renderTrackerPanel(): void {
      const sumEl = byId("ks-tracker-summary");
      const pearlsEl = byId("ks-tracker-pearls-list");
      const recentEl = byId("ks-tracker-recent-list");
      if (!sumEl && !pearlsEl && !recentEl) return;

      const st = liveTrackerStats;
      if (!st) {
        // DIV-X07 (R7A): galat memuat tidak boleh tampil sebagai "Loading…" abadi atau riwayat kosong.
        if (sumEl) sumEl.textContent = trackerLoadFailed ? DIVING_TEXT.historyLoadFailed : DIVING_TEXT.noHistoryToday;
        return;
      }

      if (sumEl) {
        sumEl.textContent = DIVING_TEXT.historySummary(st.totalOpened || 0, st.langkaFound || 0, st.biasaFound || 0);
      }

      if (pearlsEl) {
        const finds = uniquePearlFinds(st.pearlsFound);
        if (finds.length === 0) {
          pearlsEl.textContent = DIVING_TEXT.noPearlsToday;
        } else {
          pearlsEl.innerHTML = "";
          for (const p of finds) {
            pearlsEl.appendChild(trackerRow(
              DIVING_TEXT.pearlLogRow(finderName(p.username), p.langka, String(p.shellIndex)),
              p.langka ? "ks-hud__tone-accent" : "ks-hud__tone-warn",
              p.jamWib,
              true
            ));
          }
        }
      }

      if (recentEl) {
        const recent = [...st.recentOpenings].reverse();
        if (recent.length === 0) {
          recentEl.textContent = DIVING_TEXT.noOpeningsToday;
        } else {
          recentEl.innerHTML = "";
          for (const r of recent) {
            recentEl.appendChild(trackerRow(
              DIVING_TEXT.openingRow(r.username || DIVING_TEXT.anonymous, r.shellIndex, DIVING_TEXT.openedContents(r.isi, r.langka)),
              r.isi === "mutiara" ? "ks-hud__tone-ok" : "ks-hud__tone-muted",
              r.jamWib,
              false
            ));
          }
        }
      }
    }

    async function refreshTrackerStats(): Promise<void> {
      try {
        if (!chrome?.runtime?.sendMessage) return;
        const response: unknown = await chrome.runtime.sendMessage({ type: "ks_diving_get_stats", hari: today });
        const stats = parseTrackerStats(response);
        if (stats) {
          trackerLoadFailed = false;
          liveTrackerStats = stats;
          renderTrackerPanel();
          updatePotensiStatsUI();
        } else {
          markTrackerLoadFailed();
        }
      } catch {
        markTrackerLoadFailed(); // service worker tidak menjawab
      }
    }

    /** Gagal memuat riwayat: tampilkan galat hanya bila belum ada data; data terakhir tetap dipertahankan. */
    function markTrackerLoadFailed(): void {
      if (liveTrackerStats) return;
      trackerLoadFailed = true;
      renderTrackerPanel();
    }

    function reportShellOpenedToTracker(k: HudShell): void {
      try {
        if (!chrome?.runtime?.sendMessage) return;
        const pearlEl = document.querySelector('[data-testid="diving-mutiara"]');
        const pearlText = pearlEl?.textContent || "";
        // Dialog mutiara game bertahan sampai pemain menekan "Simpan dulu"/jual; tanpa pembanding ini
        // setiap kerang berikutnya ikut tercatat berisi mutiara.
        const dialogIsNew = Boolean(pearlEl) && !pearlDialogOpenAtLastReport;
        pearlDialogOpenAtLastReport = Boolean(pearlEl);
        const hasPearl = lastPearlShellIndex === k.i || dialogIsNew;
        const isLangka = hasPearl && (pearlText.toLowerCase().includes("langka") || k.kategori === "langka");
        const payload: ShellOpenPayload = {
          username: playerUsername || "Anonim", // ui-text-allow: nilai payload server (tracker), bukan teks UI
          hari: today,
          shellIndex: k.i,
          kategori: k.kategori,
          isi: hasPearl ? "mutiara" : "kosong",
          langka: isLangka
        };
        chrome.runtime.sendMessage({ type: "ks_diving_track_open", payload }).then((res: unknown) => {
          const stats = parseTrackOpenResponse(res);
          if (stats) {
            liveTrackerStats = stats;
            renderTrackerPanel();
            updatePotensiStatsUI();
          }
        }).catch(() => {});
      } catch { /* extension dimuat ulang */ }
    }

    async function refreshMutiaraStatus(force = false): Promise<void> {
      const now = Date.now();
      if (!force && now - lastMutiaraFetchAt < 5000) return;
      lastMutiaraFetchAt = now;
      try {
        const res = await fetch("/api/diving", { credentials: "same-origin", cache: "no-store" });
        if (!res.ok) return;
        const data: unknown = await res.json().catch(() => null);
        const parsed = parseDivingApi(data);
        if (parsed.nama) divingVenueName = parsed.nama;
        if (parsed.serverTimeMs !== null) serverClockOffsetMs = parsed.serverTimeMs - Date.now();
        if (!nicknameFetched) void refreshPlayerNickname();
        if (parsed.mutiara) {
          liveMutiara = parsed.mutiara;
          updatePotensiStatsUI();
        }
      } catch { /* jaringan / bukan JSON */ }
    }

    /** Nickname pemain (`/api/game/me` → `profile.nickname`) untuk nama penemu di tracker. */
    async function refreshPlayerNickname(): Promise<void> {
      nicknameFetched = true;
      try {
        const res = await fetch("/api/game/me", { credentials: "same-origin", cache: "no-store" });
        if (!res.ok) { nicknameFetched = false; return; }
        const nick = parseGameMeNickname(await res.json().catch(() => null));
        if (nick) playerUsername = nick;
        else nicknameFetched = false;
      } catch { nicknameFetched = false; }
    }

    function setTextById(id: string, text: string): void {
      const el = byId(id);
      if (el) el.textContent = text;
    }

    function renderPearlSchedule(nowMs: number, spawnedLangka: number, spawnedBiasa: number): void {
      setTextById("ks-pearl-reset", DIVING_TEXT.resetIn(nowMs));
      setTextById("ks-pearl-expected", DIVING_TEXT.expectedSpawned(spawnedLangka, spawnedBiasa));
      const list = byId("ks-pearl-schedule");
      if (!list) return;
      list.innerHTML = "";
      for (const w of routeApiModule.pearlSpawnSchedule(nowMs)) {
        const row = document.createElement("div");
        row.className = "ks-diving-row";
        row.dataset.state = w.state;
        const left = document.createElement("span");
        left.textContent = DIVING_TEXT.windowRow(w.langka, w.startH, w.endH);
        left.className = w.langka ? "ks-hud__tone-accent" : "ks-hud__tone-warn";
        const right = document.createElement("span");
        right.textContent = DIVING_TEXT.windowState(w.state, Math.round(w.spawned * 100));
        right.className = w.state === "active" ? "ks-hud__tone-ok" : w.state === "done" ? "ks-hud__tone-muted" : "";
        row.appendChild(left);
        row.appendChild(right);
        list.appendChild(row);
      }
    }

    function updatePotensiStatsUI(): void {
      const stats = getPotensiStats();

      setTextById("ks-potensi-available-num", DIVING_TEXT.potentialLeft(stats.availablePotensi, stats.totalPotensi));
      setTextById("ks-stat-langka-count", DIVING_TEXT.potentialLeft(stats.langkaAvailable, stats.langkaTotal));
      setTextById("ks-stat-biasa-count", DIVING_TEXT.potentialLeft(stats.biasaAvailable, stats.biasaTotal));

      const nowMs = Date.now() + serverClockOffsetMs;
      const prob = routeApiModule.computePearlProbabilities({
        langkaAvailable: stats.langkaAvailable,
        biasaAvailable: stats.biasaAvailable,
        mutiara: liveMutiara,
        trackerStats: liveTrackerStats,
        nowMs
      });
      const setChance = (id: string, pct: number): void => {
        const el = byId(id);
        if (!el) return;
        el.textContent = DIVING_TEXT.chance(pct);
        el.dataset.tone = pct >= 1 ? "ok" : pct > 0 ? "warn" : "fail";
      };
      setChance("ks-stat-langka-prob", prob.prob300Pct);
      setChance("ks-stat-biasa-prob", prob.prob100Pct);
      setTextById("ks-stat-waiting", DIVING_TEXT.waitingNow(prob.waitingPct));

      const elServer = byId("ks-stat-mutiara-server");
      if (elServer) {
        if (prob.serverRemaining !== null) {
          elServer.textContent = DIVING_TEXT.mutiaraToday(prob.serverRemaining, prob.serverTotal);
          elServer.dataset.tone = prob.serverRemaining > 0 ? "ok" : "fail";
        } else {
          elServer.textContent = "–";
          delete elServer.dataset.tone;
        }
      }
      setTextById("ks-pearl-pool-found", prob.serverFound !== null
        ? DIVING_TEXT.poolFound(prob.serverFound, prob.serverTotal)
        : DIVING_TEXT.poolUnknown);
      const elNote = byId("ks-pearl-pool-note");
      if (elNote) {
        let note = "";
        if (prob.serverFound !== null && prob.trackerFound !== null) {
          if (!prob.trackerTrusted) note = DIVING_TEXT.trackerMismatch(prob.trackerFound, prob.serverFound);
          else if (prob.serverFound > prob.trackerFound) note = DIVING_TEXT.missingFromTracker(prob.serverFound - prob.trackerFound);
        } else if (prob.serverFound !== null && prob.serverFound > 0) {
          note = DIVING_TEXT.missingFromTracker(prob.serverFound);
        }
        elNote.hidden = !note;
        elNote.textContent = note;
      }
      renderPearlSchedule(nowMs, prob.spawnedLangka, prob.spawnedBiasa);

      setTextById("ks-stat-total-opened", DIVING_TEXT.openedCount(stats.totalOpened, allKerang.length));

      const elSkipped = byId("ks-stat-skipped");
      if (elSkipped) {
        elSkipped.hidden = stats.totalSkipped === 0;
        elSkipped.textContent = stats.totalSkipped ? DIVING_TEXT.skippedCount(stats.totalSkipped) : "";
      }

      for (const [id, html] of Object.entries(filterButtonHtml(stats))) {
        const btn = byId(id);
        if (btn) btn.innerHTML = html;
      }

      const routeSummary = byId("ks-route-summary");
      if (routeSummary) {
        const activeCount = preloadedRoute.order.length;
        const avgDepth = activeCount > 0
          ? preloadedRoute.order.reduce((acc, s) => acc + (Number(s.d) || 0), 0) / activeCount
          : 25;
        const eta = routeApiModule.estimateRouteEtaSeconds({
          totalDist: preloadedRoute.totalDist || 0,
          totalTime: preloadedRoute.totalTime || 0,
          shellCount: activeCount,
          swimSpeedMult,
          teleport: teleportEnabled,
          avgDepth,
          measuredSpeedMps: measuredSwimSpeedMps
        });
        routeSummary.innerHTML = routeSummaryHtml({
          mode: currentFilterMode,
          activeCount,
          totalDist: preloadedRoute.totalDist,
          eta,
          teleport: teleportEnabled
        });
      }
    }

    function shellDistance(k: HudShell): string {
      return Math.hypot(k.x - livePlayer.x, k.z - livePlayer.z, k.d - livePlayer.kedalaman).toFixed(1);
    }

    function renderList(): void {
      updatePotensiStatsUI();
      syncResetButton();

      const listContainer = byId("ks-kerang-list");
      if (!listContainer) return;
      const activeElement = document.activeElement;
      const focusedId = activeElement && listContainer.contains(activeElement) ? activeElement.id : null;
      listContainer.innerHTML = "";

      const player = playerPos();
      const filtered = allKerang
        .filter((k) => matchesListFilter(currentFilterMode, k.kategori))
        .sort((a, b) => compareListOrder(a, b, shellStatus, preloadedRoute.rankById, player));

      for (const k of filtered) {
        const opened = isOpened(k);
        const skipped = !opened && isSkipped(k);
        const available = isAvailable(k);
        const row = {
          k,
          opened,
          skipped,
          available,
          selected: selectedKerang !== null && selectedKerang.i === k.i,
          rank: available ? preloadedRoute.rankById.get(k.i) ?? null : null,
          dist: shellDistance(k)
        };

        let item: HTMLElement;
        if (available) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.disabled = isAutopilotRunning;
          btn.onclick = () => selectKerangTarget(k);
          item = btn;
        } else {
          item = document.createElement("div");
        }
        item.id = `ks-item-${k.i}`;
        item.className = "ks-diving-item";
        item.dataset.state = kerangItemState(row);
        item.dataset.kategori = k.kategori;
        item.innerHTML = kerangItemHtml(row);

        if (skipped) {
          const status = document.createElement("div");
          status.className = "ks-hud__tone-warn";
          const ruleSkipped = isRuleSkipped(k);
          status.textContent = ruleSkipped ? DIVING_TEXT.skippedRule : DIVING_TEXT.skipped;
          item.appendChild(status);
          if (!ruleSkipped) {
            const retry = document.createElement("button");
            retry.id = `ks-retry-shell-${k.i}`;
            retry.type = "button";
            retry.textContent = DIVING_TEXT.retry;
            retry.ariaLabel = DIVING_TEXT.retryLabel(k.i);
            retry.onclick = () => {
              setDailySkip(k, false);
              if (!isAutopilotRunning) setSelectedKerang(k);
              refreshShellRoute();
              byId(item.id)?.focus?.();
            };
            item.appendChild(retry);
          }
        }
        listContainer.appendChild(item);
      }
      if (focusedId) byId(focusedId)?.focus();
    }

    function updateListDistances(): void {
      for (const k of allKerang) {
        const distEl = byId(`ks-item-${k.i}`)?.querySelector<HTMLElement>(".ks-dist-val") ?? null;
        setTextIfChanged(distEl, DIVING_TEXT.shellDist(shellDistance(k)));
      }
    }

    function removeHud(): void {
      detachView?.();
      detachView = null;
      stopCompassLoop();
      for (const release of hudDisposers) release();
      hudDisposers = [];
      byId("ks-diving-radar-hud")?.remove();
      byId("ks-compass-hud")?.remove();
    }

    function initAll(): void {
      if (!onDivingPage()) return;
      if (divingInitialized && byId("ks-compass-hud")) return;
      divingInitialized = true;
      if (ws) {
        detachView?.();
        detachView = ws.attach(mountView);
      } else {
        initRadarUI();
      }
      // Setelan sesi dikirim ke dunia halaman oleh mesin, bukan oleh presentasi (R6.2C).
      broadcastRouteLineConfig();
      broadcastSwimSpeedConfig();
      broadcastTeleportConfig();
      broadcastFishHuntConfig();
      broadcastFishWallhackConfig();
      startCompassLoop();
      void loadDivingConfig();
      void refreshMutiaraStatus(true);
      void refreshTrackerStats();
    }

    // Pantau perpindahan rute SPA (Next.js client-side navigation) lewat konteks game bersama (R6.0;
    // dulu polling 500 ms di semua rute). Pemeriksaan pergantian hari tetap 500 ms, hanya di /diving.
    let lastRoute = window.location.pathname;
    let stopDayWatch: Disposer | null = null;
    function syncDayWatch(cur: string): void {
      const on = cur.startsWith("/diving");
      if (on && !stopDayWatch) {
        stopDayWatch = life.interval(() => {
          if (!hasSceneLayout && getTodayWIB() !== today) {
            const hari = getTodayWIB();
            replaceShellLayout(hari, generateKerangFallback(hari, shellCount));
          }
        }, 500);
      } else if (!on && stopDayWatch) {
        stopDayWatch();
        stopDayWatch = null;
      }
    }
    watchGameContext(life, (next) => {
      if (!next.known) return;
      const cur = next.path;
      if (cur !== lastRoute) {
        lastRoute = cur;
        if (cur.startsWith("/diving")) {
          initAll();
        } else {
          stopCompassLoop();
          cancelChain();
          if (isAutopilotRunning) sendAutopilotCommand("stop");
          clearChainFailures();
          removeHud();
          divingInitialized = false;
          // Konteks game ditinggalkan: setelan sesi kembali ke bawaan seperti panel lama yang dibuat ulang.
          autoOpenEnabled = true;
          autoChainEnabled = true;
        }
      }
      ws?.setAvailable(cur.startsWith("/diving"));
      syncDayWatch(cur);
    });
    syncDayWatch(lastRoute);
    ws?.setAvailable(onDivingPage());

    life.add(() => {
      cancelChain();
      if (isAutopilotRunning) sendAutopilotCommand("stop");
      removeHud();
    });

    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", initAll, { once: true });
    } else {
      life.timeout(initAll, 800);
    }
  });
}
