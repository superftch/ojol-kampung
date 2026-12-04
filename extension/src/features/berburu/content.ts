// KampungSebelah - Berburu Radar & Sniper Pro (v2.4.0) - content script (dunia terisolasi).
// Fitur: Radar Satwa Live + Line-of-Sight Pohon, Auto-Bidik Balistik (Gravitasi + Angin),
// Auto-Tembak Aman, Auto-Ambil, Proteksi Seruduk, & Estimator Cuan.
//
// Orkestrasi runtime saja: logika murni di engine.ts, markup/render di hud.ts. Snapshot
// ks_berburu_state dari dunia halaman (berburu/page.ts) divalidasi parseBerburuSnapshot sebelum dipakai.
// Seperti sebelumnya, fitur hanya aktif bila halaman pertama kali dimuat di /berburu.
import { makeDraggable } from "../../shared/draggable.ts";
import { bindMinimize, minimizeStorageKey, setToneText, type Tone } from "../../shared/hud-shell.ts";
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
import { trackRunState } from "../../shared/run-state.ts";
import { gameContext, watchGameContext } from "../../shared/game-context.ts";
import { isValidBerburuConfig } from "../../core/messaging/contract.ts";
import { isExtensionUiKeyTarget } from "../../shared/key-target.ts";
import { registerDeferredActivity, type DeferredActivity } from "../../shared/workspace/deferred.ts";
import { workspaceHost, type WorkspaceHost } from "../../shared/workspace/host.ts";
import { bindOverlayControl, createGameOverlay, type GameOverlay } from "../../shared/workspace/overlay.ts";
import {
  applyBerburuConfig,
  berburuTuning,
  canAutoShoot,
  computeRelativeDirection,
  createCommandGate,
  createManualOverride,
  decideAutoHuntAction,
  decisionLocksTarget,
  confirmedQuota,
  countCarcasses,
  syncDailyQuota,
  type QuotaSync,
  customMax,
  PLAN_KEYS,
  emptyCounts,
  TARGET_KEYS,
  createTakeTracker,
  forestKeyOf,
  huntBudget,
  parseDailyQuota,
  parseHuntTally,
  recordTake,
  wibDayKey,
  isFilterMode,
  parseBerburuSnapshot,
  parseSavedPlan,
  planHunting,
  selectBestTarget,
  toPlanCount,
  type BerburuSnapshot,
  type DailyQuota,
  type FilterMode,
  type HuntBudget,
  type HuntProgress,
  type TargetCounts,
  type TargetKey,
  type HuntTally,
  type BerburuAnimal,
  type CommandChannel,
  type PlanDraft
} from "./engine.ts";
import { mountForestNotice } from "./notice.ts";
import { forestById, forestFromSearch, parseForestStatus, permitActive, type ForestId, type ForestStatus } from "./travel.ts";
import {
  BERBURU_HUD_ID,
  BERBURU_RADAR_OVERLAY_ID,
  BERBURU_RADAR_POS_KEY,
  BERBURU_RADAR_VISIBLE_KEY,
  BERBURU_TEXT,
  RADAR_RANGE_M,
  alertHtml,
  alertText,
  animalListHtml,
  displayAnimals,
  drawRadar,
  berburuViewMarkup,
  hudMarkup,
  modeLabel,
  planProgressHtml,
  planSummaryHtml,
  profitBadge,
  profitTone,
  statsHtml,
  autoHuntText
} from "./hud.ts";

export const HUD_POS_KEY = "ks_berburu_hud_pos";
const PLAN_STORAGE_KEY = "ks_berburu_plan";
/** Catatan buruan yang diambil hari ini & di hutan ini (game origin localStorage, JSON tak tepercaya). */
const TALLY_STORAGE_KEY = "ks_berburu_tally";

/** Perintah ke dunia halaman (ks_berburu_cmd); divalidasi lagi oleh parseBerburuCmd di page.ts. */
export type BerburuCmdOut =
  | { action: "setWallhack"; filter: FilterMode; esp2d?: boolean; chams3d?: boolean }
  | { action: "stopWalk" }
  | { action: "stopAim" }
  | { action: "aim"; satwaId: number; zona: "kepala"; scope: boolean; breath: boolean }
  | { action: "walk"; x?: number; z?: number; stopRadius: number; crouch: boolean; run?: boolean }
  | { action: "dodge"; dir: 1 | -1; durationMs: number; targetX?: number; targetZ?: number };

interface UiState {
  filter: FilterMode;
  autoHunt: boolean;
  autoAim: boolean;
  autoShoot: boolean;
  autoAmbil: boolean;
  antiSeruduk: boolean;
  esp2d: boolean;
  chams3d: boolean;
  minimized: boolean;
  planOpen: boolean;
  planDraft: PlanDraft;
  lockedId: number | null;
  lastShotAt: number;
  lastAmbilAt: number;
  ambilCooldownUntil: number;
  lastDodgeAt: number;
  autoStatus: string;
  /** Tone baris status otomatis; diset di tiap pemanggil (bukan dari isi teks). */
  autoTone: Tone | undefined;
  snapshot: BerburuSnapshot | null;
}

/**
 * State awal UI dari rencana tersimpan. Auto-Bidik/Tembak/Jalan dan ESP/Chams selalu mulai OFF. Filter satwa
 * (radar/daftar/ESP, dan pembatas tambahan Auto-hunt) terpisah dari planner dan mulai di All.
 */
export function createInitialUiState(planDraft: PlanDraft): UiState {
  return {
    filter: "all",
    autoHunt: false,
    autoAim: false,
    autoShoot: false,
    autoAmbil: true,
    antiSeruduk: true,
    esp2d: false,
    chams3d: false,
    minimized: false,
    planOpen: false,
    planDraft,
    lockedId: null,
    lastShotAt: 0,
    lastAmbilAt: 0,
    ambilCooldownUntil: 0,
    lastDodgeAt: 0,
    autoStatus: "",
    autoTone: undefined,
    snapshot: null
  };
}

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/**
 * Posisi HUD lama disimpan sebagai {x, y}; ubah sekali ke format {left, top} shared/draggable agar
 * posisi pengguna tetap terbaca.
 */
function migrateSavedHudPos(): void {
  try {
    const saved: unknown = JSON.parse(readStorage(HUD_POS_KEY) || "null");
    if (!saved || typeof saved !== "object") return;
    const { x, y } = saved as Record<string, unknown>;
    if (typeof x === "number" && typeof y === "number") {
      localStorage.setItem(HUD_POS_KEY, JSON.stringify({ left: x, top: y }));
    }
  } catch { /* JSON rusak / storage diblokir: pakai posisi bawaan */ }
}

function runRuntime(life: Lifecycle, ws: DeferredActivity | null): void {
  console.log("[BerburuRadar] Content script v2.4.0 active on /berburu");

  // berburu/page.ts dimuat oleh manifest di dunia halaman.
  const uiState = createInitialUiState(parseSavedPlan(readStorage(PLAN_STORAGE_KEY)));

  function sendCmd(detail: BerburuCmdOut): void {
    window.dispatchEvent(new CustomEvent("ks_berburu_cmd", { detail }));
  }

  // Planner: catatan buruan (hari ini & hutan ini) + jatah harian game menentukan sisa satwa yang boleh diburu.
  let tally: HuntTally = parseHuntTally(readStorage(TALLY_STORAGE_KEY), wibDayKey(Date.now()), "", Date.now());
  let quota: DailyQuota | null = null;
  /** Chip kuota game tampil tanpa "x/y" = mode latihan (jatah berizin tidak berlaku). */
  let practice = false;
  let lastTallySave = 0;
  const takeTracker = createTakeTracker();

  // Ambil yang belum tercermin di angka `hariIni` game (HUD/server tertinggal) tetap menahan slot.
  let quotaSync: QuotaSync = { day: wibDayKey(Date.now()), seen: null, pending: 0 };
  function noteQuota(newTakes = 0): void {
    quotaSync = syncDailyQuota(quotaSync, wibDayKey(Date.now()), rawQuota()?.hariIni ?? null, newTakes);
  }

  function readQuota(): void {
    const text = document.querySelector('[data-testid="berburu-buku"]')?.textContent;
    quota = parseDailyQuota(text);
    practice = quota === null && typeof text === "string" && /\d/.test(text);
    noteQuota();
  }

  // Status pondok dari server (GET /api/berburu?hutan=): jatah harian & sisa Celeng/Babi di hutan ini, juga
  // sebelum masuk hutan (chip HUD game belum ada). Ambil yang tercatat sesudah fetch dimulai dikurangkan sampai
  // fetch berikutnya, supaya angka server yang tertinggal tidak membuka slot lagi.
  let forestStatus: ForestStatus | null = null;
  /** Hutan pemilik `forestStatus`/`takesSinceFetch`; status hutan lain tidak pernah dipakai. */
  let statusForest: ForestId | null = null;
  let takesSinceFetch: TargetCounts = emptyCounts();
  let statusFetching = false;
  let statusFetchedAt = 0;

  function currentForestId(): ForestId | null {
    const fromSnap = forestById(uiState.snapshot?.hutan?.id);
    return fromSnap?.id ?? forestFromSearch(window.location?.search ?? "")?.id ?? null;
  }

  async function refreshForestStatus(): Promise<void> {
    syncStatusForest();
    const id = statusForest;
    if (!id || statusFetching || life.disposed) return;
    statusFetching = true;
    statusFetchedAt = Date.now();
    const startedTakes = { ...takesSinceFetch };
    try {
      const res = await fetch(`/api/berburu?hutan=${encodeURIComponent(id)}`, { credentials: "same-origin", cache: "no-store" });
      const status = res.ok ? parseForestStatus(await res.json().catch(() => null)) : null;
      // Respons untuk hutan yang sudah ditinggalkan diabaikan (SPA bisa berpindah hutan saat request berjalan).
      if (status && !life.disposed && id === statusForest) {
        forestStatus = status;
        noteQuota();
        // Ambil yang terjadi selama request mungkin belum tercakup: pertahankan selisihnya.
        for (const k of TARGET_KEYS) takesSinceFetch[k] = Math.max(0, takesSinceFetch[k] - startedTakes[k]);
        renderHud();
      }
    } catch { /* jaringan: pakai batas lokal */ } finally {
      statusFetching = false;
    }
  }

  /** Status server mengikuti hutan saat ini: ganti hutan = buang status & hitungan lama, ambil segera. */
  function syncStatusForest(): void {
    const id = currentForestId();
    if (id === statusForest) return;
    statusForest = id;
    forestStatus = null;
    takesSinceFetch = emptyCounts();
    statusFetchedAt = 0;
  }

  /** Jatah harian mentah: chip HUD game (di hutan) lebih dulu, lalu status server (di pondok). */
  function rawQuota(): DailyQuota | null {
    if (quota || practice) return quota;
    const s = forestStatus;
    return s && s.hariIni !== null && s.perHari ? { hariIni: s.hariIni, perHari: s.perHari } : null;
  }

  /** Jatah harian untuk planner: angka game + ambil yang belum dikonfirmasi game. */
  function effectiveQuota(): DailyQuota | null {
    return practice ? null : confirmedQuota(rawQuota(), quotaSync);
  }

  function serverForestLeft(): Partial<Record<TargetKey, number | null>> | undefined {
    const s = forestStatus;
    if (!s || practice) return undefined;
    const adj = (v: number | null, k: TargetKey): number | null => (v === null ? null : Math.max(0, v - takesSinceFetch[k]));
    return { celeng: adj(s.sisaCeleng, "celeng"), babi: adj(s.sisaBabi, "babi") };
  }

  function saveTally(): void {
    lastTallySave = Date.now();
    try { localStorage.setItem(TALLY_STORAGE_KEY, JSON.stringify(tally)); } catch { /* storage diblokir */ }
  }

  /** Perbarui catatan dari snapshot: hari/hutan baru mereset, bangkai yang hilang setelah prompt ambil dicatat. */
  function updateTally(snap: BerburuSnapshot | null): void {
    const now = Date.now();
    const day = wibDayKey(now);
    const forestKey = snap?.ready ? forestKeyOf(snap) : "";
    if (day !== tally.day || (forestKey !== "" && forestKey !== tally.forestKey)) {
      const next = parseHuntTally(JSON.stringify(tally), day, forestKey, now);
      if (next.forestKey !== tally.forestKey) takeTracker.reset();
      tally = next;
      saveTally();
    }
    syncStatusForest();
    if (onBerburuRoute() && now - statusFetchedAt > 30000) void refreshForestStatus();
    if (!snap?.ready) return;
    readQuota();
    // Masih di hutan: perpanjang kunjungan (disimpan paling sering tiap 30 detik).
    tally = { ...tally, seenAt: now };
    const taken = takeTracker.observe(snap, now);
    // Latihan hanya dihitung untuk hutan ini, tidak untuk jatah harian berizin.
    for (const key of taken) {
      tally = recordTake(tally, key, !practice);
      takesSinceFetch[key]++;
    }
    if (taken.length > 0 && !practice) noteQuota(taken.length);
    if (taken.length > 0) window.setTimeout(() => void refreshForestStatus(), 1500);
    if (taken.length > 0 || now - lastTallySave > 30000) saveTally();
  }

  function currentProgress(): HuntProgress {
    return {
      today: tally.today,
      forest: tally.forest,
      quota: effectiveQuota(),
      practice,
      forestLeft: serverForestLeft(),
      filterMode: uiState.filter,
      pending: countCarcasses(uiState.snapshot?.ready ? uiState.snapshot.animals : [])
    };
  }

  function currentBudget(): HuntBudget {
    return huntBudget(uiState.planDraft, currentProgress());
  }

  // Perintah dari loop otomatis (10Hz) disaring: perintah identik di saluran yang sama tidak dikirim
  // ulang sampai 1 detik. Perintah manual (tombol, WASD) memakai sendCmd dan mereset gerbang.
  const autoGate = createCommandGate(1000);
  const roundHalf = (v: number | undefined): string => (typeof v === "number" ? String(Math.round(v * 2) / 2) : "–");

  function autoCmdKey(cmd: BerburuCmdOut): [CommandChannel, string] | null {
    switch (cmd.action) {
      case "walk":
        return ["move", `walk:${roundHalf(cmd.x)}:${roundHalf(cmd.z)}:${cmd.stopRadius}:${cmd.crouch}:${Boolean(cmd.run)}`];
      case "stopWalk":
        return ["move", "stop"];
      case "aim":
        return ["aim", `aim:${cmd.satwaId}:${cmd.zona}:${cmd.scope}:${cmd.breath}`];
      case "stopAim":
        return ["aim", "stop"];
      default:
        return null;
    }
  }

  function sendAuto(cmd: BerburuCmdOut): void {
    const gateKey = autoCmdKey(cmd);
    if (gateKey && !autoGate.allow(gateKey[0], gateKey[1], Date.now())) return;
    if (cmd.action === "dodge") autoGate.reset("move");
    sendCmd(cmd);
  }

  /** Perintah manual: selalu dikirim, dan loop otomatis mengirim ulang keadaan berikutnya. */
  function sendManual(cmd: BerburuCmdOut): void {
    autoGate.reset();
    sendCmd(cmd);
  }

  const lastHtml = new WeakMap<HTMLElement, string>();
  function setHtmlIfChanged(el: HTMLElement | null, html: string): void {
    if (!el || lastHtml.get(el) === html) return;
    lastHtml.set(el, html);
    el.innerHTML = html;
  }

  /** Render kartu planner presentasi aktif (diisi bindHud). */
  let renderPlan: () => void = () => {};

  function syncHuntButton(): void {
    const btn = getHud()?.querySelector<HTMLElement>("#ks-bb-autohunt");
    if (!btn) return;
    btn.textContent = autoHuntText(uiState.autoHunt);
    btn.ariaPressed = String(uiState.autoHunt);
    btn.dataset.action = uiState.autoHunt ? "stop" : "";
  }

  function setStatus(text: string, tone?: Tone): void {
    uiState.autoStatus = text;
    uiState.autoTone = tone;
  }

  function setAutoHunt(on: boolean, status: string, tone?: Tone): void {
    uiState.autoHunt = on;
    syncHuntButton();
    if (!on) {
      sendManual({ action: "stopWalk" });
      sendManual({ action: "stopAim" });
    }
    setStatus(status, tone);
    syncRouteVisibility();
  }

  /**
   * Overlay radar (R6.3B, R-OV1–5): hanya pada presentasi workspace. Kanvasnya memakai id lama `ks-berburu-radar`,
   * jadi renderer dan data yang sama menggambar ke sana (panel lama tetap menggambar ke kanvasnya sendiri).
   */
  const overlay: GameOverlay | null = ws
    ? createGameOverlay(life, {
        id: BERBURU_RADAR_OVERLAY_ID,
        activity: "berburu",
        title: BERBURU_TEXT.radarTitle,
        icon: "berburu",
        label: BERBURU_TEXT.radarLabel,
        posKey: BERBURU_RADAR_POS_KEY,
        visibleKey: BERBURU_RADAR_VISIBLE_KEY,
        canvas: { id: "ks-berburu-radar", width: 132, height: 132, round: true, label: BERBURU_TEXT.radarCanvasLabel },
        corner: "bottom-left",
        readout: true
      })
    : null;
  // Ditampilkan lagi (Show / masuk rute): gambar ulang dari snapshot terakhir, tanpa menunggu snapshot berikutnya.
  if (overlay) life.add(overlay.subscribe(() => renderOverlay(uiState.snapshot)));

  // Panel mengikuti rute: di luar /berburu disembunyikan (sama dengan pemuatan penuh di rute lain), kecuali
  // Auto-hunt masih menyala sehingga status & Stop tetap terlihat (CTX-X01, BRB-X09). Mesin tidak diubah.
  const onBerburuRoute = (): boolean => Boolean(window.location?.pathname?.startsWith("/berburu"));
  // Status eksekusi untuk popup (R6.0, XC-01/BRB-X08). Otomasi yang dinyalakan pengguna dan bertindak atas
  // snapshot: Auto-hunt dan Auto-aim (Auto-shoot saja tidak bertindak tanpa Auto-aim, BRB-X02). Auto-take
  // menyala bawaan dan hanya bertindak saat ada bangkai; ia tidak dilaporkan sebagai run agar popup tidak
  // menampilkan Berburu aktif di setiap halaman (dicatat untuk keputusan pemilik). Snapshot hanya dikirim di
  // /berburu, jadi di luar rute statusnya waiting (mesin tidak dimatikan).
  const reportRun = trackRunState(life, "berburu");
  function reportBerburuRun(): void {
    const active = uiState.autoHunt || uiState.autoAim;
    reportRun(!active ? "ready" : onBerburuRoute() ? "running" : "waiting");
  }
  function syncRouteVisibility(): void {
    reportBerburuRun();
    const show = onBerburuRoute() || uiState.autoHunt;
    if (ws) {
      // Workspace (R6.2C): ketersediaan = konteks rute saja (Follow game); kontrol tetap tampil selama Auto-hunt menyala.
      ws.setAvailable(onBerburuRoute());
      // Overlay radar (R6.3B): hanya di rute Berburu (snapshot hanya dikirim di sana), tidak ikut workspace/Start.
      overlay?.setEligible(onBerburuRoute());
      const notice = hudRoot?.querySelector<HTMLElement>("#ks-berburu-unavailable");
      const body = hudRoot?.querySelector<HTMLElement>("#ks-berburu-body");
      if (notice && notice.hidden !== show) notice.hidden = show;
      if (body) body.style.display = show ? "flex" : "none";
      return;
    }
    const hud = getHud();
    if (!hud) return;
    hud.style.display = show ? "" : "none";
  }
  watchGameContext(life, (next) => {
    if (next.known) syncRouteVisibility();
  });

  // WASD/panah menjeda Auto-Buru selama ditekan, lalu lanjut sendiri 1,5 dtk setelah dilepas.
  const manual = createManualOverride(1500);

  // Config OTA (angka taktik & ekonomi) dari service worker; gagal = tetap pakai nilai bawaan.
  async function loadBerburuConfig(): Promise<void> {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;
    try {
      const config: unknown = await chrome.runtime.sendMessage({ type: "ks_berburu_get_config" });
      if (life.disposed || !isValidBerburuConfig(config)) return;
      applyBerburuConfig(config);
      renderHud();
    } catch { /* extension dimuat ulang / service worker tidak menjawab */ }
  }

  function clickTestId(testId: string): boolean {
    const btn = document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    if (btn && !btn.disabled) {
      btn.click();
      return true;
    }
    return false;
  }

  /** Akar presentasi kontrol yang sedang terpasang (panel lama atau tampilan workspace); null = tidak ada. */
  let hudRoot: HTMLElement | null = null;
  function getHud(): HTMLElement | null {
    return hudRoot;
  }

  function createHud(): void {
    if (getHud() || document.getElementById(BERBURU_HUD_ID)) return;

    const hud = document.createElement("div");
    hud.id = BERBURU_HUD_ID;
    // Di atas overlay game berburu (canvas & dialog bawaan memakai z-index tinggi).
    hud.className = "ks-hud ks-hud--top";
    hud.dataset.activity = "berburu";
    hud.setAttribute?.("aria-labelledby", "ks-berburu-hud-title");
    hud.setAttribute?.("role", "region");
    // Tata letak awal saja (posisi/lebar); warna & spasi di public/hud.css.
    hud.style.position = "fixed";
    hud.style.setProperty?.("--hud-top", "min(16px, 18dvh)");
    hud.style.top = "var(--hud-top)";
    hud.style.right = "16px";
    hud.style.width = "340px";

    hud.innerHTML = hudMarkup(uiState.planDraft, uiState);
    document.body.appendChild(hud);
    hudRoot = hud;
    life.add(() => { hud.remove(); if (hudRoot === hud) hudRoot = null; });

    const hdr = hud.querySelector<HTMLElement>("#ks-berburu-hdr");
    if (hdr) {
      migrateSavedHudPos();
      life.add(makeDraggable(hud, { handle: hdr, storageKey: HUD_POS_KEY, margin: 8 }));
    }

    const minimize = bindMinimize({
      button: hud.querySelector<HTMLElement>("#ks-berburu-min"),
      body: hud.querySelector<HTMLElement>("#ks-berburu-body"),
      storageKey: minimizeStorageKey(HUD_POS_KEY),
      shownDisplay: "flex",
      onChange: (minimized) => { uiState.minimized = minimized; }
    });
    uiState.minimized = minimize.isMinimized();
    bindHud(hud, life);
    syncRouteVisibility();
  }

  /** Tampilan workspace (R6.2C): kontrol yang sama, dipasang ulang dari uiState setiap kali dibuka. */
  function mountView(container: HTMLElement, viewLife: Lifecycle): void {
    container.innerHTML = berburuViewMarkup(uiState.planDraft, uiState);
    const root = container.querySelector<HTMLElement>("#ks-berburu-view");
    if (!root) return;
    hudRoot = root;
    uiState.minimized = false;
    viewLife.add(() => {
      if (hudRoot === root) hudRoot = null;
      container.innerHTML = "";
    });
    bindHud(root, viewLife);
    if (overlay) {
      bindOverlayControl(root, "ks-berburu", overlay, viewLife, (shown, preferred) =>
        shown ? BERBURU_TEXT.radarHintShown : preferred ? BERBURU_TEXT.radarHintContext : BERBURU_TEXT.radarHintHidden);
    }
    syncRouteVisibility();
    renderHud();
  }

  /** Ikat kontrol di dalam `hud` (panel lama atau tampilan workspace). Listener ikut elemen; `scope` = lifecycle presentasi. */
  function bindHud(hud: HTMLElement, scope: Lifecycle): void {
    const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null => hud.querySelector<T>(sel);

    function syncFilterButtons(): void {
      hud.querySelectorAll<HTMLElement>(".ks-bb-flt").forEach((b) => {
        const active = b.dataset.flt === uiState.filter;
        b.ariaPressed = String(active);
      });
    }

    /**
     * Baca input Custom. Satwa yang diubah (`edited`) dibatasi aturan buru: batas per hutan (server/config) dan
     * sisa jatah harian setelah satwa lain di rencana; nilai yang dibatasi ditulis balik ke input.
     */
    function readPlanInputs(edited?: TargetKey): void {
      const draft: PlanDraft = {
        ...uiState.planDraft,
        tupai: 0,
        tikus: 0,
        pakaiIzin: true,
        // Auto-hunt menembak titik vital: satu peluru per satwa.
        peluruPerSatwa: 1,
        beliSenapan: false
      };
      for (const k of PLAN_KEYS) draft[k] = toPlanCount(q<HTMLInputElement>(`#ks-bb-plan-${k}`)?.value);
      if (edited) {
        const max = customMax(draft, currentProgress(), edited);
        if (draft[edited] > max) {
          draft[edited] = max;
          const el = q<HTMLInputElement>(`#ks-bb-plan-${edited}`);
          if (el) el.value = String(max);
        }
      }
      uiState.planDraft = draft;
    }

    function renderPlanPanel(): void {
      const budget = currentBudget();
      // Estimasi profit untuk target hutan ini setelah batas & jatah (sama dengan angka progres).
      const progress = currentProgress();
      const permitPaid = permitActive(forestStatus, currentForestId(), Date.now());
      const plan = planHunting({ ...uiState.planDraft, ...budget.plan, pakaiIzin: !permitPaid });
      const badgeEl = q("#ks-bb-plan-badge");
      const summaryEl = q("#ks-bb-plan-summary");
      if (badgeEl) {
        badgeEl.textContent = profitBadge(plan.netProfit);
        badgeEl.className = profitTone(plan.netProfit);
      }
      setHtmlIfChanged(summaryEl, planSummaryHtml(plan, { notice: budget.doneReason, permitActive: permitPaid }));
      for (const k of PLAN_KEYS) {
        const max = customMax(uiState.planDraft, progress, k);
        const maxEl = q(`#ks-bb-plan-max-${k}`);
        if (maxEl) maxEl.textContent = BERBURU_TEXT.maxCount(max);
        const input = q<HTMLInputElement>(`#ks-bb-plan-${k}`);
        if (input) input.max = String(max);
      }
      setHtmlIfChanged(q("#ks-bb-progress"), planProgressHtml(progress.forest, tally.today, effectiveQuota(), budget));
      const mode = uiState.planDraft.mode;
      const modeLabelEl = q("#ks-bb-plan-mode-label");
      if (modeLabelEl) modeLabelEl.textContent = modeLabel(mode);
      hud.querySelectorAll<HTMLElement>(".ks-bb-mode").forEach((b) => { b.ariaPressed = String(b.dataset.mode === mode); });
      const custom = q("#ks-bb-plan-custom");
      if (custom) custom.hidden = mode !== "custom";
      const hint = q("#ks-bb-plan-best-hint");
      if (hint) hint.hidden = mode !== "best";
    }
    renderPlan = renderPlanPanel;
    scope.add(() => { if (renderPlan === renderPlanPanel) renderPlan = () => {}; });

    /** Planner berlaku langsung (tanpa tombol Apply) dan disimpan. */
    function commitPlan(): void {
      try {
        localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(uiState.planDraft));
      } catch { /* storage penuh/diblokir */ }
      renderPlanPanel();
    }

    q("#ks-bb-plan-toggle")?.addEventListener("click", () => {
      uiState.planOpen = !uiState.planOpen;
      const toggle = q("#ks-bb-plan-toggle");
      if (toggle) toggle.ariaExpanded = String(uiState.planOpen);
      const body = q("#ks-bb-plan-body");
      if (body) body.style.display = uiState.planOpen ? "flex" : "none";
    });

    hud.querySelectorAll<HTMLElement>(".ks-bb-mode").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.mode;
        if (mode !== "best" && mode !== "custom") return;
        uiState.planDraft = { ...uiState.planDraft, mode };
        commitPlan();
      });
    });

    for (const k of PLAN_KEYS) {
      const onEdit = (): void => {
        readPlanInputs(k);
        commitPlan();
      };
      q(`#ks-bb-plan-${k}`)?.addEventListener("input", onEdit);
      q(`#ks-bb-plan-${k}`)?.addEventListener("change", onEdit);
    }

    syncFilterButtons();
    renderPlanPanel();
    // Pemasangan ulang (workspace) memulihkan kartu rencana yang sedang terbuka.
    const planToggle = q("#ks-bb-plan-toggle");
    if (planToggle) planToggle.ariaExpanded = String(uiState.planOpen);
    const planBody = q("#ks-bb-plan-body");
    if (planBody) planBody.style.display = uiState.planOpen ? "flex" : "none";

    // Daftar satwa: satu listener terdelegasi per presentasi (dulu dipasang ulang di setiap snapshot).
    const listEl = q("#ks-berburu-list");
    if (listEl) {
      scope.listen<MouseEvent>(listEl, "click", (e) => {
        const btn = (e.target as Element | null)?.closest?.<HTMLElement>(".ks-bb-aim-one, .ks-bb-walk-one");
        if (!btn || !listEl.contains(btn)) return;
        if (btn.classList.contains("ks-bb-aim-one")) {
          const id = Number(btn.dataset.id);
          uiState.lockedId = id;
          sendManual({ action: "aim", satwaId: id, zona: "kepala", scope: true, breath: true });
          return;
        }
        const x = Number(btn.dataset.x);
        const z = Number(btn.dataset.z);
        const isDead = btn.dataset.dead === "true";
        sendManual({ action: "walk", x, z, stopRadius: isDead ? 1.8 : 22, crouch: !isDead });
      });
    }

    hud.querySelectorAll<HTMLElement>(".ks-bb-flt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const flt = btn.dataset.flt;
        if (!isFilterMode(flt)) return;
        uiState.filter = flt;
        syncFilterButtons();
        sendCmd({ action: "setWallhack", filter: uiState.filter });
        renderHud();
      });
    });

    const btnHunt = q("#ks-bb-autohunt");
    const btnAim = q("#ks-bb-autoaim");
    const btnShoot = q("#ks-bb-autoshoot");
    const btnAmbil = q("#ks-bb-autoambil");
    const btnEsp2d = q("#ks-bb-esp2d");
    const btnChams3d = q("#ks-bb-chams3d");

    btnHunt?.addEventListener("click", () => {
      if (uiState.autoHunt) {
        setAutoHunt(false, BERBURU_TEXT.statusStopped);
      } else {
        autoGate.reset();
        setAutoHunt(true, "");
      }
    });

    btnAim?.addEventListener("click", () => {
      uiState.autoAim = !uiState.autoAim;
      btnAim.ariaPressed = String(uiState.autoAim);
      if (!uiState.autoAim) {
        uiState.lockedId = null;
        sendManual({ action: "stopAim" });
      }
      reportBerburuRun();
    });

    btnShoot?.addEventListener("click", () => {
      uiState.autoShoot = !uiState.autoShoot;
      btnShoot.ariaPressed = String(uiState.autoShoot);
    });

    btnAmbil?.addEventListener("click", () => {
      uiState.autoAmbil = !uiState.autoAmbil;
      btnAmbil.ariaPressed = String(uiState.autoAmbil);
    });

    btnEsp2d?.addEventListener("click", () => {
      uiState.esp2d = !uiState.esp2d;
      btnEsp2d.ariaPressed = String(uiState.esp2d);
      sendCmd({ action: "setWallhack", esp2d: uiState.esp2d, chams3d: uiState.chams3d, filter: uiState.filter });
    });

    btnChams3d?.addEventListener("click", () => {
      uiState.chams3d = !uiState.chams3d;
      btnChams3d.ariaPressed = String(uiState.chams3d);
      sendCmd({ action: "setWallhack", esp2d: uiState.esp2d, chams3d: uiState.chams3d, filter: uiState.filter });
    });
  }

  function drawRadarCanvas(snap: BerburuSnapshot | null): void {
    const canvas = document.getElementById("ks-berburu-radar");
    if (typeof HTMLCanvasElement === "undefined" || !(canvas instanceof HTMLCanvasElement)) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawRadar(ctx, canvas.width, canvas.height, snap, uiState.filter, uiState.lockedId);
  }

  /** Radar (overlay atau kanvas panel lama): digambar hanya bila terlihat. */
  function renderOverlay(snap: BerburuSnapshot | null): void {
    if (overlay && !overlay.isShown()) return;
    drawRadarCanvas(snap);
    if (!overlay) return;
    if (!snap || !snap.ready || !snap.state) {
      overlay.setMeta("");
      overlay.setReadout(BERBURU_TEXT.waitingForest);
      return;
    }
    overlay.setMeta(`${RADAR_RANGE_M} m`);
    const animals = snap.animals || [];
    const charging = animals.find((a) => a.keadaan === "seruduk");
    if (charging) {
      overlay.setReadout(`${charging.nama || "Babi hutan"} ${BERBURU_TEXT.charging.toLowerCase()} · ${charging.dist ?? "?"} m`, computeRelativeDirection(charging.relAngle || 0), "fail");
      return;
    }
    const nearest = selectBestTarget(animals, uiState.filter);
    if (nearest) overlay.setReadout(BERBURU_TEXT.nearestShort(String(nearest.nama), nearest.dist), computeRelativeDirection(nearest.relAngle || 0));
    else overlay.setReadout(BERBURU_TEXT.compassNoTarget);
  }

  function renderHud(): void {
    const snap = uiState.snapshot;
    renderOverlay(snap);
    renderPlan();
    const hud = getHud();
    if (!hud) return;
    const statsEl = hud.querySelector<HTMLElement>("#ks-berburu-stats");
    const compassEl = hud.querySelector<HTMLElement>("#ks-berburu-compass");
    const autoStatusEl = hud.querySelector<HTMLElement>("#ks-berburu-autostatus");
    const alertEl = hud.querySelector<HTMLElement>("#ks-berburu-alert");
    const listEl = hud.querySelector<HTMLElement>("#ks-berburu-list");
    if (!statsEl || !alertEl || !listEl) return;

    if (!snap || !snap.ready || !snap.state) {
      // Di luar hutan cukup satu pesan (baris status eksekusi); statistik & kompas disembunyikan.
      statsEl.hidden = true;
      if (compassEl) compassEl.hidden = true;
      if (uiState.autoStatus) setToneText(autoStatusEl, uiState.autoStatus, uiState.autoTone);
      else setToneText(autoStatusEl, BERBURU_TEXT.statusWaiting, "wait");
      setHtmlIfChanged(listEl, "");
      alertEl.hidden = true;
      return;
    }

    const animals = snap.animals || [];
    statsEl.hidden = false;
    if (compassEl) compassEl.hidden = false;
    setHtmlIfChanged(statsEl, statsHtml(snap));

    const nearest = selectBestTarget(animals, uiState.filter);
    if (compassEl) {
      compassEl.textContent = nearest
        ? BERBURU_TEXT.nearest(String(nearest.nama), nearest.dist, computeRelativeDirection(nearest.relAngle || 0))
        : BERBURU_TEXT.compassNoTarget;
    }
    if (uiState.autoStatus) setToneText(autoStatusEl, uiState.autoStatus, uiState.autoTone);
    else if (uiState.autoHunt) setToneText(autoStatusEl, BERBURU_TEXT.statusRunning, "ok");
    else setToneText(autoStatusEl, BERBURU_TEXT.statusReady);

    // Peringatan: teks + ikon peringatan + role=alert (tanpa animasi berdenyut).
    const alert = alertText(snap);
    if (alert !== null) {
      if (alertEl.dataset.alertText !== alert) {
        alertEl.dataset.alertText = alert;
        alertEl.innerHTML = alertHtml(alert);
      }
      alertEl.hidden = false;
    } else {
      alertEl.hidden = true;
    }

    // Tulis daftar hanya bila isinya berubah (snapshot ~10 Hz): tombol tidak dibuat ulang di bawah kursor.
    setHtmlIfChanged(listEl, animalListHtml(displayAnimals(animals, uiState.filter)));
  }



  function isTooFastToastVisible(): boolean {
    const kabars = document.querySelectorAll('[data-testid="berburu-kabar"], [role="status"]');
    for (const el of kabars) {
      // ui-text-allow: game DOM text
      if (el.textContent && el.textContent.includes("Terlalu cepat")) return true;
    }
    return false;
  }

  function tryClickAmbil(now: number): boolean {
    if (now < uiState.ambilCooldownUntil) {
      const rem = Math.ceil((uiState.ambilCooldownUntil - now) / 1000);
      setStatus(BERBURU_TEXT.takeCooldown(rem), "wait");
      return false;
    }
    if (isTooFastToastVisible()) {
      uiState.ambilCooldownUntil = now + 8000;
      setStatus(BERBURU_TEXT.tooFast, "wait");
      return false;
    }
    if (now - uiState.lastAmbilAt < 5000) {
      return false;
    }
    if (clickTestId("berburu-ambil")) {
      uiState.lastAmbilAt = now;
      return true;
    }
    return false;
  }

  function runAssistTick(snap: BerburuSnapshot | null): void {
    if (!snap || !snap.ready || !snap.state) return;
    const now = Date.now();
    const animals = snap.animals || [];

    // 0. Always dismiss "Lanjut berburu" confirmation modal if autoAmbil or autoHunt is on
    if ((uiState.autoAmbil || uiState.autoHunt) && clickTestId("berburu-lanjut")) {
      uiState.ambilCooldownUntil = now + 46000;
      return;
    }

    // 0b. Full Auto-Hunt state machine
    if (uiState.autoHunt) {
      if (manual.isPaused(now)) {
        if (!manual.isHeld()) setStatus(BERBURU_TEXT.resumingSoon, "wait");
        return;
      }
      const decision = decideAutoHuntAction(snap, uiState.filter, uiState.lockedId, { quota: effectiveQuota(), budget: currentBudget() });
      setStatus(decision.reason, decision.tone);
      // Kunci target hanya berpindah ke target buruan; bangkai/satwa yang dihindari tidak mengganti kunci.
      if (decisionLocksTarget(decision) && decision.target?.i != null) {
        uiState.lockedId = decision.target.i;
      }
      if (decision.type === "stop") {
        setAutoHunt(false, decision.reason, decision.tone);
      } else if (decision.type === "dodge") {
        if (now - uiState.lastDodgeAt > 1500) {
          uiState.lastDodgeAt = now;
          sendAuto({ action: "stopWalk" });
          sendAuto({
            action: "dodge",
            dir: Math.random() < 0.5 ? 1 : -1,
            durationMs: 900,
            targetX: decision.target.x,
            targetZ: decision.target.z
          });
        }
      } else if (decision.type === "ambil") {
        sendAuto({ action: "stopWalk" });
        sendAuto({ action: "stopAim" });
        tryClickAmbil(now);
      } else if (decision.type === "walk") {
        sendAuto({ action: "stopAim" });
        sendAuto({ action: "walk", ...decision.walkOpts });
      } else if (decision.type === "aim_shoot") {
        sendAuto({ action: "stopWalk" });
        const satwaId = decision.target.i;
        if (satwaId !== undefined) sendAuto({ action: "aim", satwaId, zona: "kepala", scope: true, breath: true });
        if (canAutoShoot(snap, decision.target) && now - uiState.lastShotAt > 450) {
          if (clickTestId("berburu-tembak")) {
            uiState.lastShotAt = now;
          }
        }
      } else {
        sendAuto({ action: "stopWalk" });
        sendAuto({ action: "stopAim" });
      }
      return;
    }

    // 1. Anti-Seruduk sidestep
    if (uiState.antiSeruduk) {
      const boar = animals.find((a) => a.keadaan === "seruduk" && a.reachable !== false && (a.dist ?? NaN) < berburuTuning().dangerRetreatDist);
      if (boar && now - uiState.lastDodgeAt > 1600) {
        uiState.lastDodgeAt = now;
        sendCmd({ action: "dodge", dir: Math.random() < 0.5 ? 1 : -1, durationMs: 900, targetX: boar.x, targetZ: boar.z });
      }
    }

    // 2. Auto-Ambil when near dead animal
    if (uiState.autoAmbil && snap.state.ambil) {
      tryClickAmbil(now);
    }

    // 3. Auto-Aim & Auto-Shoot
    if (uiState.autoAim) {
      let target: BerburuAnimal | null = null;
      if (uiState.lockedId != null) {
        target = animals.find((a) => a.i === uiState.lockedId && a.hidup) ?? null;
      }
      if (!target || !target.los) {
        target = selectBestTarget(animals, uiState.filter);
      }
      if (target && target.i !== undefined) {
        uiState.lockedId = target.i;
        sendAuto({ action: "aim", satwaId: target.i, zona: "kepala", scope: true, breath: true });
        if (uiState.autoShoot && canAutoShoot(snap, target) && now - uiState.lastShotAt > 450) {
          if (clickTestId("berburu-tembak")) {
            uiState.lastShotAt = now;
          }
        }
      } else {
        uiState.lockedId = null;
        sendAuto({ action: "stopAim" });
      }
    }
  }

  life.listen<CustomEvent>(window, "ks_berburu_state", (e) => {
    const snap = parseBerburuSnapshot(e.detail);
    uiState.snapshot = snap;
    updateTally(snap);
    renderHud();
    runAssistTick(snap);
  });

  // stop(): hentikan jalan/bidik otomatis yang mungkin masih berjalan di dunia halaman.
  life.add(() => {
    if (uiState.autoHunt || uiState.autoAim) {
      sendCmd({ action: "stopWalk" });
      sendCmd({ action: "stopAim" });
    }
  });

  // Kendali manual: WASD/panah menjeda Auto-Buru (dan menghentikan jalan manual), Esc mematikannya.
  // Ketikan di kolom input (mis. form rencana) diabaikan.
  const isTypingTarget = (target: EventTarget | null): boolean =>
    typeof HTMLElement !== "undefined" && target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

  life.listen<KeyboardEvent>(window, "keydown", (e) => {
    if (typeof e.key !== "string" || isTypingTarget(e.target)) return;
    // Di luar /berburu tanpa Auto-hunt tidak ada yang dikendalikan: jangan kirim perintah ke dunia halaman.
    if (!onBerburuRoute() && !uiState.autoHunt) return;
    if (e.key === "Escape" && uiState.autoHunt) {
      manual.releaseAll(0);
      setAutoHunt(false, BERBURU_TEXT.stoppedEsc);
      return;
    }
    if (isExtensionUiKeyTarget(e.target)) return; // panah/Space di panel HUD bukan kemudi manual
    if (!manual.press(e.key)) return;
    sendManual({ action: "stopWalk" });
    if (uiState.autoHunt) {
      sendManual({ action: "stopAim" });
      setStatus(BERBURU_TEXT.manualHeld, "wait");
    }
  });
  life.listen<KeyboardEvent>(window, "keyup", (e) => {
    if (typeof e.key === "string") manual.release(e.key, Date.now());
  });
  life.listen(window, "blur", () => manual.releaseAll(Date.now()));

  void loadBerburuConfig();
  void refreshForestStatus();

  if (ws) {
    // Workspace (R6.2C): satu presentasi kontrol. Panel lama tidak dibuat; tampilan dipasang saat dibuka.
    life.add(ws.attach(mountView));
    syncRouteVisibility();
  } else if (document.readyState === "loading") {
    life.listen(document, "DOMContentLoaded", createHud);
  } else {
    createHud();
  }
}

/**
 * Jalankan runtime browser fitur ini (dipanggil entrypoint content script). Hanya aktif bila
 * halaman dimuat di /berburu; stop() melepas listener dan mencabut HUD.
 */
export interface BerburuStartOptions {
  /** "workspace" (bawaan) atau "legacy" (panel lama; hanya dipakai tes perilaku mesin). */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

export function start(options: BerburuStartOptions = {}): () => void {
  const presentation = options.presentation ?? "workspace";
  return startFeature((life) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    // Workspace: aktivitas terdaftar di semua rute (pemberitahuan sampai mesin boot di /berburu).
    const ws = presentation === "workspace"
      ? registerDeferredActivity(options.host ?? workspaceHost, life, {
          id: "berburu", label: "Berburu", icon: "berburu", followsContext: true, runBadge: "shell", notice: BERBURU_TEXT.unavailable,
          noticeMount: mountForestNotice
        })
      : null;
    let booted = false;
    const boot = (): void => {
      if (booted || life.disposed) return;
      booted = true;
      runRuntime(life, ws);
    };
    if (window.location?.pathname?.startsWith("/berburu")) {
      boot();
      return;
    }
    // Masuk /berburu lewat SPA atau Back/Forward: bangun seperti pemuatan penuh di /berburu (BRB-X09).
    // Auto-hunt tetap mati sampai pengguna menyalakannya (tidak dipersist).
    const release = life.add(gameContext().subscribe((next) => {
      if (next.activity !== "berburu") return;
      release();
      boot();
    }));
  });
}
