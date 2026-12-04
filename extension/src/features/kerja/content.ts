// KampungSebelah - Auto-Kerja Kantor & Kerja Malam Content Script (v1.0.0)
// Otomatisasi mode kerja di browser Chrome (same-origin dengan header browser asli):
// - Kantor (/api/kantor): detak, urusan (sapa/proses/label/cocok/hitung/serah/oper),
//   kejadian kantor, kegiatan bersama, dan absen sesi kerja.
// - Kerja Malam (/api/kerja-malam): nyalakan lampu jalan mati & selesaikan bersih-bersih siap.
// - Proteksi 428 Verifikasi Manusia: loop dijeda; pemain menyelesaikan & mengirim verifikasi sendiri,
//   lalu melanjutkan lewat tombol HUD. Extension tidak pernah mengisi atau mengirim verifikasi.
// Logika murni di engine.ts, HUD di hud.ts; modul ini orkestrasi runtime & adapter DOM game.
import { refreshDock } from "../../shared/hud-dock.ts";
import { startFeature } from "../../shared/lifecycle.ts";
import { watchGameContext } from "../../shared/game-context.ts";
import { formatMilliKoinDelta } from "../../shared/format.ts";
import { logEntry, type LogEntry, type Tone } from "../../shared/hud-shell.ts";
import { trackRunState } from "../../shared/run-state.ts";
import { isAuthStatus, MESSAGE, type ExecutionState } from "../../shared/ui-text.ts";
import {
  bonusText,
  computeUiClickDelayMs,
  computeUrusanWaitMs,
  countLampuMati,
  decideKantorUiAction,
  extractCekManusiaKunci,
  formatDurationShort,
  isHumanVerificationError,
  isKerjaMalamActive,
  isKerjaPage,
  isRecord,
  parseKantorApiEvent,
  parseKantorStepIndex,
  parseKerjaConfig,
  planNextKantorAction,
  planNextKerjaMalamAction,
  readUrusanResult,
  sesiNeedsAbsen,
  solvePolylineCaptcha,
  solveUrusanAnswers,
  type BankTemplates,
  type KantorUiSnapshot,
  type UnknownRecord
} from "./engine.ts";
import {
  KERJA_TEXT, createKerjaHud, mountKerjaWorkspaceView,
  type JobMode, type KerjaHudController, type KerjaHudHandlers, type KerjaHudState, type KerjaViewModel, type SessionStats
} from "./hud.ts";
import { createViewStore } from "../../shared/view-store.ts";
import { workspaceHost, type WorkspaceActivityHandle, type WorkspaceHost } from "../../shared/workspace/host.ts";

const STORAGE_KEY_SETTINGS = "ks_auto_kerja_settings_v1";
const STORAGE_KEY_VISIBLE = "ks_kerja_hud_visible";
const KANTOR_ROOT = '[data-testid="kantor"]';

interface ApiJsonResult {
  ok: boolean;
  status: number;
  data: UnknownRecord | null;
  message: string;
}

interface KantorUiElements {
  btnTutorial: HTMLButtonElement | null;
  btnAbsen: HTMLButtonElement | null;
  btnTangani: HTMLButtonElement | null;
  btnKesana: HTMLButtonElement | null;
  btnAksi: HTMLButtonElement | null;
  pilihBtns: HTMLButtonElement[];
  btnBersama: HTMLButtonElement | null;
  btnKejadian: HTMLButtonElement | null;
  btnLayani: HTMLButtonElement | null;
}

type KantorUiRead = KantorUiSnapshot & { els?: KantorUiElements };

type RefreshResult = { mode: "kantor" | "malam" | "none" | "error" };

/** Teks status/log Kerja (CONTENT-GUIDELINES §3). Nama Kantor, judul urusan, dan pesan server = data game. */
export const KERJA_STATUS = {
  checking: "Checking Kantor status…",
  readyAt: (facility: string): string => `Ready to work at ${facility}. Press Start.`,
  // R6.3D: the Kantor's availability (closed + opening time) is its own line in the view (describeJob); these
  // status lines only say what Kerja itself is doing, or what Start will do, so the closure isn't repeated.
  closedFor: "Waiting for office hours. Kerja continues when the Kantor opens.",
  closedIdle: (autoWait: boolean): string => autoWait
    ? "Start waits for office hours, then works."
    : "Start stops right away while the Kantor is closed. Turn on Wait for office hours in Advanced to wait instead.",
  closedStopped: "Kerja stopped because the Kantor is closed.",
  doneToday: "Today's Kerja targets are met.",
  doneTodayLog: "Today's Kantor targets are met (packages, points and sessions).",
  doneTodayRecheck: (waitSec: number): string => `Done for today · checking again in ${formatDurationShort(waitSec)}`,
  malamOpen: (lampsOff: number): string => `Kerja Malam is open · ${lampsOff} ${lampsOff === 1 ? "lamp" : "lamps"} off`,
  malamNotOpen: "Kerja Malam isn't open yet.",
  noJob: "Nothing to do yet. Press Refresh to check again.",
  noJobLog: "No active Kantor or Kerja Malam job.",
  checkFailed: "Couldn't check Kerja status. Try Refresh.",
  checkFailedLog: "Couldn't check Kerja status. Try Refresh.",
  verifyStatus: (context: string): string =>
    `Human check required (${context}). Complete it in the game, then press Resume.`,
  verifyLog: (context: string): string =>
    `Human check required during ${context}. Kerja is paused until you finish it in the game.`,
  absenRecording: (ke: string): string => `Recording Absen for ${ke ? `session ${ke}` : "this session"}…`,
  absenFailed: (message: string): string => `Couldn't record session Absen: ${message}`,
  sesiDone: (ke: string): string => `Session ${ke} done!`,
  sesiDoneCount: (ke: string, count: string): string => `Session ${ke} done! (${count} sessions)`,
  absenRecorded: (ke: string): string => `Absen for session ${ke} recorded`,
  roomClosed: "Kantor room closed. Back to status checks.",
  paketPaid: (nomor: string, milli: number): string => `Task package ${nomor} paid out (${formatMilliKoinDelta(milli)})`,
  urusanDone: (title: string, points: number): string => `${title} (+${points} points)`,
  kejadianDone: (title: string, points: number): string => `${title} done (+${points} points)`,
  bersamaDone: (title: string, points: number): string => `Joined ${title} (+${points} points)`,
  waitNextSesi: (ke: string): string => `Session ${ke} done · waiting for the next session…`,
  stopAfterSesi: (ke: string): string => `Session ${ke} done. Stopped as set in Advanced.`,
  stoppedClosed: (reason: string): string => `${reason}. Kerja stopped.`,
  stopped: "Stopped. Press Start to work again.",
  stopping: "Stopping…",
  started: "Started.",
  refreshing: "Refreshing Kerja status…",
  openingRoomLog: "Asked the game to open the Kantor room.",
  openingRoom: "Opening the Kantor room…",
  syncing: "Syncing the Urusan answers…",
  waitingKantorUi: "Waiting for the Kantor screen…",
  processing: "Processing…",
  takingUrusan: "Taking a new Urusan…",
  urusanStartFailed: (message: string): string => `Couldn't start an Urusan: ${message}`,
  urusanInvalid: "Unexpected Urusan response. Retrying shortly.",
  urusanSubmitFailed: (message: string): string => `Couldn't submit the Urusan: ${message}`,
  urusanNotOk: (message: string): string => `Urusan wasn't accepted: ${message}`,
  naturalBreak: (ms: number): string => `Short break (${formatDurationShort(ms / 1000)})…`,
  bersamaFailed: (message: string): string => `Group activity failed: ${message}`,
  kejadianFailed: (message: string): string => `Kejadian failed: ${message}`,
  joining: (title: string, ms: number): string => `Joining ${title} (${formatDurationShort(ms / 1000)})…`,
  handling: (title: string, ms: number): string => `Handling ${title} (${formatDurationShort(ms / 1000)})…`,
  clickStep: (label: string, ms: number): string => `${label} (${(ms / 1000).toFixed(1)}s)…`,
  choosing: (choice: string, ms: number): string => `Choosing "${choice}" (${(ms / 1000).toFixed(1)}s)…`,
  urusanWorking: (title: string, ms: number): string => `${title} (${formatDurationShort(Math.ceil(ms / 1000))})…`,
  cleaning: "Finishing the house cleaning…",
  cleaningDone: (milli: number): string => `House cleaning done (${formatMilliKoinDelta(milli)})`,
  cleaningFailed: (message: string): string => `Couldn't finish the house cleaning: ${message}`,
  cleaningWait: (ms: number): string => `Waiting for the cleaning to finish (${formatDurationShort(ms / 1000)})…`,
  lighting: (remaining: number): string => `Turning on street lamps (${remaining} left)…`,
  lampOn: (milli: number): string => `Street lamp turned on (${formatMilliKoinDelta(milli)})`,
  lampFailed: (message: string): string => `Couldn't turn on the lamp: ${message}`,
  waiting: "Waiting…"
} as const;

/** Galat server tanpa pesan: teks ramah, kode HTTP ke console (lihat postJsonOnce). */
const NO_SERVER_MESSAGE = "the server didn't respond as expected";

function jitterMs(minMs = 2000, maxMs = 4000): number {
  const lo = Math.max(500, minMs);
  const hi = Math.max(lo, maxMs);
  return Math.round(lo + Math.random() * (hi - lo));
}

function makeUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

function messageOf(data: UnknownRecord | null): string {
  if (!data) return "";
  const m = data.message || data.error;
  return m ? String(m) : "";
}

async function fetchBankAngkaTemplates(): Promise<BankTemplates | null> {
  if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return null;
  try {
    const res: unknown = await chrome.runtime.sendMessage({ type: "ks_kerja_get_bank_angka" });
    if (!isRecord(res) || !isRecord(res.templates)) return null;
    return res.templates as BankTemplates;
  } catch {
    return null;
  }
}

async function solveCekManusiaKode(kunci: string): Promise<string | null> {
  const templates = await fetchBankAngkaTemplates();
  if (!templates) return null;
  const votes = new Map<string, number>();
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`/api/cek-manusia?k=${encodeURIComponent(kunci)}&m=${attempt}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store"
      });
      if (!res.ok) continue;
      const svg = (await res.text()).trim();
      if (!svg.startsWith("<") || !svg.includes("<polyline")) continue;
      const kode = solvePolylineCaptcha(svg, templates);
      if (kode) votes.set(kode, (votes.get(kode) ?? 0) + 1);
    } catch { /* abaikan kegagalan satu sampel */ }
  }
  let bestKode: string | null = null;
  let bestCount = 0;
  for (const [kode, count] of votes) {
    if (count > bestCount) {
      bestCount = count;
      bestKode = kode;
    }
  }
  return bestKode;
}

async function postJsonOnce(url: string, payload: Record<string, unknown> | null = null): Promise<ApiJsonResult> {
  const opts: RequestInit = {
    method: payload === null ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: payload === null ? {} : { "Content-Type": "application/json" }
  };
  if (payload !== null) opts.body = JSON.stringify(payload);
  const res = await fetch(url, opts);
  let data: UnknownRecord | null = null;
  try {
    const parsed: unknown = await res.json();
    if (isRecord(parsed)) data = parsed;
  } catch { /* respons bukan JSON */ }
  const serverMessage = messageOf(data);
  if (!res.ok && !serverMessage) console.warn(`[AutoKerja] ${url}: HTTP ${res.status}`);
  return { ok: res.ok, status: res.status, data, message: serverMessage || (res.ok ? "" : NO_SERVER_MESSAGE) };
}

async function apiJson(url: string, payload: Record<string, unknown> | null = null): Promise<ApiJsonResult> {
  let res = await postJsonOnce(url, payload);
  if (!res.ok && res.status === 428 && payload !== null && url === "/api/kantor") {
    let kunci = extractCekManusiaKunci(res.data);
    for (let round = 0; round < 2 && kunci; round++) {
      const kode = await solveCekManusiaKode(kunci);
      if (!kode) break;
      res = await postJsonOnce(url, { ...payload, cekManusia: { kode } });
      if (res.ok || res.status !== 428) return res;
      kunci = extractCekManusiaKunci(res.data);
    }
  }
  return res;
}

const text = (el: Element | null | undefined): string => (el?.textContent || "").trim();

/** Baca tombol ruang kantor 3D milik game ([data-testid="kantor"]). */
function readKantorUiDom(): KantorUiRead {
  const root = document.querySelector(KANTOR_ROOT);
  if (!root) return { kantorOpen: false };
  const btn = (testid: string): HTMLButtonElement | null => root.querySelector<HTMLButtonElement>(`[data-testid="${testid}"]`);
  const kartu = root.querySelector('[data-testid="kantor-kartu"]');
  const cardText = kartu ? kartu.textContent || "" : "";
  const btnTutorial = btn("kantor-tutorial-lewati");
  const btnAbsen = btn("kantor-absen");
  const btnTangani = btn("kantor-tangani");
  const btnKesana = btn("kantor-kesana");
  const btnAksi = btn("kantor-aksi");
  const pilihBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-testid="kantor-pilih"]'));
  const btnBersama = btn("kantor-bersama");
  const btnKejadian = btn("kantor-kejadian");
  const btnLayani = btn("kantor-layani");
  const progressEl = kartu ? kartu.querySelector('[role="progressbar"]') : null;

  return {
    kantorOpen: true,
    hasTutorial: Boolean(btnTutorial),
    hasProgressBar: Boolean(progressEl),
    progressText: progressEl ? text(kartu?.querySelector("p")) : "",
    isSaving: /Menyimpan/i.test(cardText),
    stepIdx: parseKantorStepIndex(cardText),
    hasAbsenBtn: Boolean(btnAbsen && !btnAbsen.disabled),
    hasTanganiBtn: Boolean(btnTangani),
    tanganiDisabled: Boolean(btnTangani?.disabled),
    tanganiLabel: text(btnTangani),
    hasKesanaBtn: Boolean(btnKesana && !btnKesana.disabled),
    kesanaLabel: text(btnKesana),
    hasAksiBtn: Boolean(btnAksi && !btnAksi.disabled),
    aksiLabel: text(btnAksi),
    pilihLabels: pilihBtns.map((b) => text(b)),
    hasBersamaBtn: Boolean(btnBersama && !btnBersama.disabled),
    bersamaLabel: text(btnBersama),
    hasKejadianBtn: Boolean(btnKejadian && !btnKejadian.disabled),
    kejadianLabel: text(btnKejadian),
    hasLayaniBtn: Boolean(btnLayani),
    layaniDisabled: Boolean(btnLayani?.disabled),
    layaniLabel: text(btnLayani),
    els: { btnTutorial, btnAbsen, btnTangani, btnKesana, btnAksi, pilihBtns, btnBersama, btnKejadian, btnLayani }
  };
}

export interface KerjaStartOptions {
  /** Presentasi: workspace (bawaan) atau panel lama (hanya dipakai tes perilaku mesin). Tidak pernah keduanya. */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

/** Penyegaran status saat tampilan workspace dipasang paling sering sekali per 15 detik (C-01, sama dengan TPU/Minigame). */
export const SHOW_REFRESH_MIN_MS = 15000;

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(options: KerjaStartOptions = {}): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => { };
  const presentation = options.presentation ?? "workspace";
  const host = options.host ?? workspaceHost;
  console.log("[AutoKerja] Content script v1.0.0 loaded");

  let stopRequested = false;
  const stopFeature = startFeature((life) => {
    const reportRun = trackRunState(life, "kerja");
    let savedRaw: unknown = null;
    try {
      savedRaw = JSON.parse(localStorage.getItem(STORAGE_KEY_SETTINGS) || "null");
    } catch { /* storage rusak: pakai default */ }
    const kerjaConfig = parseKerjaConfig(savedRaw);

    let isRunning = false;
    let pausedForVerify = false;
    let lastKantor: UnknownRecord | null = null;
    let liveUrusan: UnknownRecord | null = null;
    let lastMalam: UnknownRecord | null = null;
    let activeJobMode: JobMode = "kantor";
    let currentStatusText: string = MESSAGE.readyPressStart;
    let currentStatusTone: Tone | undefined;
    let currentRunState: ExecutionState = "ready";
    /** R7A.2: pemeriksaan status terakhir ditolak (401/403). Hanya presentasi; tidak mengubah eligibilitas Start. */
    let signedOut = false;
    const sessionStats: SessionStats = { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 };
    const logs: LogEntry[] = [];
    let hudAutoShown = false;
    let hud: KerjaHudController | null = null;
    /** Rute Kerja (KRJ-X04): ketersediaan kontrol workspace; panel lama memakai aturan yang sama di createHUD. */
    let routeEligible = isKerjaPage(window.location?.pathname);
    let lastRefreshAt = 0;

    const halted = (): boolean => stopRequested || life.disposed;
    const delay = (ms: number): Promise<void> => new Promise<void>((resolve) => { life.timeout(resolve, ms); });

    function saveSettings(): void {
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(kerjaConfig));
      } catch { /* storage penuh/diblokir */ }
    }

    let syncRouteVisibility: () => void = () => {};
    const available = (): boolean => routeEligible || isRunning;
    const hudState = (): KerjaHudState => ({
        config: kerjaConfig,
        isRunning,
        pausedForVerify,
        runState: currentRunState,
        signedOut,
        statusText: currentStatusText,
        statusTone: currentStatusTone,
        activeJobMode,
        lastKantor,
        lastMalam,
        stats: sessionStats
    });
    /** View model (R6.2B): hanya dibuat untuk presentasi workspace. */
    const viewStore = presentation === "workspace"
      ? createViewStore<KerjaViewModel>({ available: available(), state: hudState(), logs: [] })
      : null;
    let activity: WorkspaceActivityHandle | null = null;
    function updateHUDView(): void {
      reportRun(currentRunState);
      syncRouteVisibility();
      const state = hudState();
      hud?.update(state);
      if (viewStore && activity) {
        activity.setAvailable(available());
        viewStore.set({ available: available(), state, logs: [...logs] });
      }
    }

    function addLog(msg: string, tone?: Tone): void {
      logs.unshift(logEntry(msg, tone));
      if (logs.length > 35) logs.pop();
      hud?.renderLogs(logs);
      if (viewStore) viewStore.set({ ...viewStore.get(), logs: [...logs] });
    }

    function setStatus(text: string, tone?: Tone): void {
      currentStatusText = text;
      currentStatusTone = tone;
    }

    async function sleepInterruptible(ms: number): Promise<boolean> {
      const end = Date.now() + Math.max(0, ms);
      while (Date.now() < end) {
        if (halted()) return false;
        await delay(Math.min(250, Math.max(20, end - Date.now())));
      }
      return !halted();
    }

    function setKantor(kantor: UnknownRecord): void {
      lastKantor = kantor;
      activeJobMode = "kantor";
    }

    // Listen to passive /api/kantor events from game-bridge/page.ts so 3D UI mode stays 100% synced.
    // Detail bisa dipalsukan skrip halaman: divalidasi, dan hanya memengaruhi state/log lokal.
    life.listen<CustomEvent<unknown>>(window, "ks_kantor_api_event", (e) => {
      const ev = parseKantorApiEvent(e.detail);
      if (!ev) return;
      const { action, status, ok, data } = ev;

      if (!ok && isHumanVerificationError(status, messageOf(data), data)) {
        if (isRunning) {
          console.warn(`[AutoKerja] human verification on action "${action}"`);
          pauseForHumanVerification("Kantor work");
        }
        return;
      }
      if (!ok || !data) return;

      const walkRun = isRunning && kerjaConfig.walkInUi;
      if (action === "detak" && isRecord(data.kantor)) {
        setKantor(data.kantor);
        const urusan = data.kantor.urusan;
        if (isRecord(urusan) && urusan.id) liveUrusan = urusan;
        else if (!urusan) liveUrusan = null;
        updateHUDView();
      } else if (action === "urusan-mulai" && data.id) {
        liveUrusan = data;
      } else if (action === "urusan-selesai") {
        liveUrusan = null;
        if (walkRun && data.ok) {
          const r = readUrusanResult(data);
          sessionStats.urusan += 1;
          sessionStats.poin += r.poin;
          if (r.paketRewardMilli !== null) {
            sessionStats.paket += 1;
            sessionStats.koinMilli += r.paketRewardMilli;
            addLog(KERJA_STATUS.paketPaid(String(r.paketNomor ?? "?"), r.paketRewardMilli), "ok");
          } else {
            addLog(KERJA_STATUS.urusanDone("Urusan done", r.poin), "ok");
          }
          if (r.sesiBaru) addLog(`${KERJA_STATUS.sesiDone(String(r.sesiBaru.ke ?? "?"))}${bonusText(r.sesiBaru.bonusMilli)}`, "ok");
          updateHUDView();
        }
      } else if (action === "kejadian" && walkRun && data.ok) {
        const pts = Number(data.poin) || 0;
        sessionStats.poin += pts;
        // `pesan` dari server (teks game) apa adanya.
        addLog(typeof data.pesan === "string" && data.pesan ? `${data.pesan} (+${pts} points)` : KERJA_STATUS.kejadianDone("Kejadian", pts), "ok");
        updateHUDView();
      } else if (action === "bersama" && walkRun && data.ok) {
        const pts = Number(data.poin) || 0;
        sessionStats.poin += pts;
        addLog(KERJA_STATUS.bersamaDone("a group activity", pts), "ok");
        updateHUDView();
      } else if (action === "sesi-absen" && walkRun && data.sesi) {
        addLog(KERJA_STATUS.absenRecorded(String((isRecord(data.sesi) ? data.sesi.ke : undefined) ?? "?")), "ok");
        updateHUDView();
      }
    });

    async function refreshStatus(silent = false): Promise<RefreshResult> {
      lastRefreshAt = Date.now();
      try {
        const res = await apiJson("/api/kantor", { action: "detak" });
        if (life.disposed) return { mode: "error" };
        if (res.ok && isRecord(res.data?.kantor)) {
          signedOut = false;
          const kantor = res.data.kantor;
          setKantor(kantor);
          if (!isRunning && !pausedForVerify) {
            const plan = planNextKantorAction(kantor, kerjaConfig);
            if (plan.type === "closed") {
              currentRunState = "ready";
              setStatus(KERJA_STATUS.closedIdle(kerjaConfig.autoWaitSchedule), "info");
            } else if (plan.type === "done_today") {
              currentRunState = "completed";
              setStatus(KERJA_STATUS.doneToday, "ok");
            } else {
              currentRunState = "ready";
              setStatus(KERJA_STATUS.readyAt(typeof kantor.nama === "string" && kantor.nama ? kantor.nama : "Kantor"));
            }
          }
          updateHUDView();
          return { mode: "kantor" };
        }

        // Fallback check for Kerja Malam if not a kantor job
        const mRes = await apiJson("/api/kerja-malam");
        if (life.disposed) return { mode: "error" };
        if (mRes.ok && isKerjaMalamActive(mRes.data)) {
          signedOut = false;
          lastMalam = mRes.data;
          lastKantor = null;
          activeJobMode = "malam";
          if (!isRunning) {
            if (!pausedForVerify) currentRunState = "ready";
            setStatus(lastMalam.buka ? KERJA_STATUS.malamOpen(countLampuMati(lastMalam)) : KERJA_STATUS.malamNotOpen);
          }
          updateHUDView();
          return { mode: "malam" };
        }

        lastKantor = null;
        lastMalam = null;
        activeJobMode = "none";
        // R7A.2: sesi berakhir (401/403) → teks sign-in, bukan kode server mentah (mis. UNAUTHENTICATED).
        signedOut = isAuthStatus(res.status) || isAuthStatus(mRes.status);
        // Pesan server (mis. alasan tidak punya pekerjaan) apa adanya; tanpa pesan → teks bawaan.
        if (signedOut) setStatus(MESSAGE.signedOut, "warn");
        else if (!silent) setStatus((res.message && res.message !== NO_SERVER_MESSAGE && res.message) || KERJA_STATUS.noJob);
        updateHUDView();
        return { mode: "none" };
      } catch (err) {
        // Cooldown tampilan (C-01) hanya berlaku setelah pemeriksaan berhasil: yang gagal dicoba lagi saat dibuka.
        lastRefreshAt = 0;
        if (!silent) {
          console.warn("[AutoKerja] status check failed:", err);
          setStatus(KERJA_STATUS.checkFailed, "fail");
          addLog(KERJA_STATUS.checkFailedLog, "fail");
          if (!isRunning && !pausedForVerify) currentRunState = "failed";
        }
        updateHUDView();
        return { mode: "error" };
      }
    }

    // Verifikasi manusia (Turnstile atau bank angka gagal): extension menjeda loop dan menunggu pemain.
    function pauseForHumanVerification(contextLabel: string): void {
      pausedForVerify = true;
      stopRequested = true;
      currentRunState = "paused";
      setStatus(KERJA_STATUS.verifyStatus(contextLabel), "warn");
      console.warn(`[AutoKerja] human verification (428) during ${contextLabel}`);
      addLog(KERJA_STATUS.verifyLog(contextLabel), "warn");
      updateHUDView();
    }

    async function handleSesiAbsen(keHint: unknown): Promise<boolean> {
      setStatus(KERJA_STATUS.absenRecording(String(keHint ?? "")));
      updateHUDView();
      if (!(await sleepInterruptible(jitterMs(1200, 2400)))) return false;

      const res = await apiJson("/api/kantor", { action: "sesi-absen" });
      if (!res.ok) {
        if (isHumanVerificationError(res.status, res.message, res.data)) {
          pauseForHumanVerification("session Absen");
          return false;
        }
        addLog(KERJA_STATUS.absenFailed(res.message), "warn");
        return false;
      }

      const sesiOut = isRecord(res.data?.sesi) ? res.data.sesi : null;
      const ke = String(sesiOut?.ke ?? keHint ?? "?");
      if (sesiOut?.baru) {
        addLog(`${KERJA_STATUS.sesiDoneCount(ke, String(sesiOut.jumlahBeres ?? "?"))}${bonusText(Number(sesiOut.bonusMilli) || 0)}`, "ok");
      } else {
        addLog(KERJA_STATUS.absenRecorded(ke), "ok");
      }
      return true;
    }

    async function runKantor3dUiLoop(): Promise<"closed_ui" | "stop" | "done"> {
      let lastWalkKey = "";
      let lastWalkClickAt = 0;
      let lastSyncAt = 0;

      while (!halted() && kerjaConfig.walkInUi) {
        if (pausedForVerify) break;
        const ui = readKantorUiDom();
        if (!ui.kantorOpen) {
          addLog(KERJA_STATUS.roomClosed);
          return "closed_ui";
        }

        const dec = decideKantorUiAction(ui, liveUrusan, kerjaConfig, lastKantor);
        const now = Date.now();

        switch (dec.type) {
          case "dismiss_tutorial": {
            if (!(await sleepInterruptible(computeUiClickDelayMs("dismiss_tutorial")))) return "done";
            readKantorUiDom().els?.btnTutorial?.click();
            await sleepInterruptible(jitterMs(600, 1100));
            continue;
          }
          case "wait_busy": {
            currentRunState = "running";
            setStatus(dec.label || KERJA_STATUS.processing);
            updateHUDView();
            await sleepInterruptible(jitterMs(380, 620));
            continue;
          }
          case "done_today": {
            currentRunState = "completed";
            setStatus(KERJA_STATUS.doneToday, "ok");
            addLog(KERJA_STATUS.doneTodayLog, "ok");
            updateHUDView();
            if (!kerjaConfig.autoWaitSchedule) return "stop";
            const waitMs = Math.min(dec.waitSec * 1000, 10 * 60 * 1000);
            currentRunState = "waiting";
            setStatus(KERJA_STATUS.doneTodayRecheck(waitMs / 1000), "wait");
            updateHUDView();
            await sleepInterruptible(waitMs);
            await refreshStatus(true);
            continue;
          }
          case "wait_next_sesi": {
            currentRunState = "waiting";
            setStatus(KERJA_STATUS.waitNextSesi(String(dec.ke ?? "?")), "wait");
            updateHUDView();
            if (!kerjaConfig.autoWaitSchedule) {
              currentRunState = "stopped";
              setStatus(KERJA_STATUS.stopAfterSesi(String(dec.ke ?? "?")), "info");
              addLog(currentStatusText, currentStatusTone);
              return "stop";
            }
            await sleepInterruptible(jitterMs(45000, 75000));
            await refreshStatus(true);
            continue;
          }
          case "closed": {
            currentRunState = kerjaConfig.autoWaitSchedule ? "waiting" : "stopped";
            setStatus(kerjaConfig.autoWaitSchedule ? KERJA_STATUS.closedFor : KERJA_STATUS.closedStopped, kerjaConfig.autoWaitSchedule ? "wait" : "info");
            updateHUDView();
            if (!kerjaConfig.autoWaitSchedule) return "stop";
            await sleepInterruptible(Math.min(Math.max(30000, dec.waitSec * 1000), 5 * 60 * 1000));
            await refreshStatus(true);
            continue;
          }
          case "click_absen": {
            const delayMs = computeUiClickDelayMs("click_absen");
            currentRunState = "running";
            setStatus(KERJA_STATUS.clickStep("Session Absen", delayMs));
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.btnAbsen?.click();
            await sleepInterruptible(jitterMs(1600, 2600));
            continue;
          }
          case "click_tangani": {
            const delayMs = computeUiClickDelayMs("click_tangani");
            currentRunState = "running";
            setStatus(KERJA_STATUS.clickStep(dec.label, delayMs));
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.btnTangani?.click();
            await sleepInterruptible(jitterMs(1100, 1700));
            continue;
          }
          case "click_kesana":
          case "click_bersama":
          case "click_kejadian": {
            const cooldown = dec.type === "click_kesana" ? 3600 : 4800;
            if (dec.stepKey !== lastWalkKey || now - lastWalkClickAt >= cooldown) {
              const delayMs = computeUiClickDelayMs(dec.type);
              lastWalkKey = dec.stepKey;
              lastWalkClickAt = now + delayMs;
              currentRunState = "running";
              setStatus(KERJA_STATUS.clickStep(dec.label, delayMs));
              updateHUDView();
              if (!(await sleepInterruptible(delayMs))) return "done";
              const els = readKantorUiDom().els;
              const targetBtn =
                dec.type === "click_kesana" ? els?.btnKesana : dec.type === "click_bersama" ? els?.btnBersama : els?.btnKejadian;
              targetBtn?.click();
              lastWalkClickAt = Date.now();
            }
            await sleepInterruptible(jitterMs(450, 750));
            continue;
          }
          case "click_aksi": {
            const delayMs = computeUiClickDelayMs("click_aksi");
            lastWalkKey = "";
            currentRunState = "running";
            setStatus(KERJA_STATUS.clickStep(dec.label, delayMs));
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.btnAksi?.click();
            await sleepInterruptible(jitterMs(900, 1500));
            continue;
          }
          case "sync_urusan": {
            if (now - lastSyncAt >= 2500) {
              lastSyncAt = now;
              setStatus(KERJA_STATUS.syncing);
              updateHUDView();
              const res = await apiJson("/api/kantor", { action: "detak" });
              if (res.ok && isRecord(res.data?.kantor)) {
                lastKantor = res.data.kantor;
                const urusan = res.data.kantor.urusan;
                if (isRecord(urusan) && urusan.id) liveUrusan = urusan;
              }
            }
            await sleepInterruptible(jitterMs(450, 750));
            continue;
          }
          case "click_pilih": {
            const delayMs = computeUiClickDelayMs("click_pilih");
            lastWalkKey = "";
            currentRunState = "running";
            setStatus(KERJA_STATUS.choosing(dec.choiceLabel, delayMs));
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.pilihBtns[dec.choiceIdx]?.click();
            await sleepInterruptible(jitterMs(1000, 1700));
            continue;
          }
          case "click_layani": {
            const delayMs = computeUiClickDelayMs("click_layani");
            lastWalkKey = "";
            currentRunState = "running";
            setStatus(KERJA_STATUS.clickStep(dec.label, delayMs));
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.btnLayani?.click();
            await sleepInterruptible(jitterMs(1100, 1800));
            continue;
          }
          case "not_open":
          case "wait_idle": {
            setStatus(dec.type === "wait_idle" ? dec.label : KERJA_STATUS.waitingKantorUi);
            updateHUDView();
            await sleepInterruptible(jitterMs(550, 850));
            continue;
          }
        }
      }
      return "done";
    }

    async function openKantorRoomIfNeeded(): Promise<boolean> {
      if (!document.querySelector(KANTOR_ROOT)) {
        setStatus(KERJA_STATUS.openingRoom);
        updateHUDView();
        window.dispatchEvent(new Event("ks:kantor-buka"));
        for (let waitTries = 0; waitTries < 12 && !halted(); waitTries++) {
          if (document.querySelector(KANTOR_ROOT)) break;
          await sleepInterruptible(250);
        }
      }
      return Boolean(document.querySelector(KANTOR_ROOT));
    }

    /** Satu langkah mode API kantor. Mengembalikan "break" untuk menghentikan loop utama. */
    async function runKantorApiStep(kantor: UnknownRecord): Promise<"continue" | "break"> {
      const plan = planNextKantorAction(kantor, kerjaConfig);

      if (plan.type === "sesi_absen") {
        const ok = await handleSesiAbsen(plan.ke);
        if (pausedForVerify || halted()) return "break";
        await sleepInterruptible(ok ? jitterMs(2500, 4500) : jitterMs(15000, 25000));
        return "continue";
      }

      if (plan.type === "done_today") {
        currentRunState = "completed";
        setStatus(KERJA_STATUS.doneToday, "ok");
        addLog(KERJA_STATUS.doneTodayLog, "ok");
        if (!kerjaConfig.autoWaitSchedule) return "break";
        const waitMs = Math.min(plan.waitSec * 1000, 10 * 60 * 1000);
        currentRunState = "waiting";
        setStatus(KERJA_STATUS.doneTodayRecheck(waitMs / 1000), "wait");
        updateHUDView();
        await sleepInterruptible(waitMs);
        return "continue";
      }

      if (plan.type === "closed") {
        currentRunState = kerjaConfig.autoWaitSchedule ? "waiting" : "stopped";
        setStatus(kerjaConfig.autoWaitSchedule ? KERJA_STATUS.closedFor : KERJA_STATUS.closedStopped, kerjaConfig.autoWaitSchedule ? "wait" : "info");
        updateHUDView();
        if (!kerjaConfig.autoWaitSchedule) {
          addLog(KERJA_STATUS.stoppedClosed(plan.reason), "info");
          return "break";
        }
        await sleepInterruptible(Math.min(Math.max(30000, plan.waitSec * 1000), 5 * 60 * 1000));
        return "continue";
      }

      if (plan.type === "wait_next_sesi") {
        currentRunState = "waiting";
        setStatus(KERJA_STATUS.waitNextSesi(String(plan.ke ?? "?")), "wait");
        updateHUDView();
        if (!kerjaConfig.autoWaitSchedule) {
          currentRunState = "stopped";
          setStatus(KERJA_STATUS.stopAfterSesi(String(plan.ke ?? "?")), "info");
          addLog(currentStatusText, currentStatusTone);
          return "break";
        }
        await sleepInterruptible(jitterMs(60000, 90000));
        return "continue";
      }

      if (plan.type === "bersama" || plan.type === "kejadian") {
        const isBersama = plan.type === "bersama";
        const label = isBersama ? plan.nama : plan.judul;
        const totalWait = plan.waitMs + (isBersama ? jitterMs(2000, 3800) : jitterMs(2000, 3500));
        currentRunState = "running";
        setStatus(isBersama ? KERJA_STATUS.joining(label, totalWait) : KERJA_STATUS.handling(label, totalWait));
        updateHUDView();
        if (!(await sleepInterruptible(totalWait))) return "break";
        const out = isBersama
          ? await apiJson("/api/kantor", { action: "bersama", id: plan.id })
          : await apiJson("/api/kantor", { action: "kejadian", idx: plan.idx });
        if (out.ok && out.data?.ok) {
          const pts = Number(out.data.poin) || 0;
          sessionStats.poin += pts;
          addLog(isBersama ? KERJA_STATUS.bersamaDone(label, pts) : KERJA_STATUS.kejadianDone(label, pts), "ok");
        } else if (isHumanVerificationError(out.status, out.message, out.data)) {
          pauseForHumanVerification(isBersama ? "group activity" : "Kejadian");
          return "break";
        } else {
          addLog(
            isBersama
              ? KERJA_STATUS.bersamaFailed(out.message || "not available")
              : KERJA_STATUS.kejadianFailed(out.message || "already handled"),
            "warn"
          );
        }
        await sleepInterruptible(jitterMs(2500, 4500));
        return "continue";
      }

      if (plan.type === "urusan_start" || plan.type === "urusan_finish") {
        let urusan: UnknownRecord | null = plan.type === "urusan_finish" ? plan.urusan : null;
        if (!urusan) {
          currentRunState = "running";
          setStatus(KERJA_STATUS.takingUrusan);
          updateHUDView();
          const startRes = await apiJson("/api/kantor", { action: "urusan-mulai", requestId: makeUuid() });
          if (!startRes.ok) {
            if (isHumanVerificationError(startRes.status, startRes.message, startRes.data)) {
              pauseForHumanVerification("starting an Urusan");
              return "break";
            }
            addLog(KERJA_STATUS.urusanStartFailed(startRes.message), "warn");
            await sleepInterruptible(jitterMs(15000, 25000));
            return "continue";
          }
          urusan = startRes.data;
        }

        if (!urusan || !urusan.id) {
          addLog(KERJA_STATUS.urusanInvalid, "warn");
          await sleepInterruptible(jitterMs(12000, 20000));
          return "continue";
        }

        const judul = typeof urusan.judul === "string" && urusan.judul ? urusan.judul : "Urusan";
        const answers = solveUrusanAnswers(urusan);
        const totalWaitMs = Math.min(computeUrusanWaitMs(urusan, Date.now()) + jitterMs(1800, 3400), 24000);
        setStatus(KERJA_STATUS.urusanWorking(judul, totalWaitMs));
        updateHUDView();
        if (!(await sleepInterruptible(totalWaitMs))) return "break";

        const doneRes = await apiJson("/api/kantor", { action: "urusan-selesai", id: urusan.id, jawab: answers });
        if (!doneRes.ok) {
          if (isHumanVerificationError(doneRes.status, doneRes.message, doneRes.data)) {
            pauseForHumanVerification("submitting an Urusan");
            return "break";
          }
          addLog(KERJA_STATUS.urusanSubmitFailed(doneRes.message), "warn");
          await sleepInterruptible(jitterMs(8000, 14000));
          return "continue";
        }

        if (doneRes.data?.ok) {
          const r = readUrusanResult(doneRes.data);
          sessionStats.urusan += 1;
          sessionStats.poin += r.poin;
          if (r.paketRewardMilli !== null) {
            sessionStats.paket += 1;
            sessionStats.koinMilli += r.paketRewardMilli;
            addLog(KERJA_STATUS.paketPaid(String(r.paketNomor ?? "?"), r.paketRewardMilli), "ok");
          } else {
            addLog(KERJA_STATUS.urusanDone(judul, r.poin), "ok");
          }

          const doneSesi = doneRes.data.sesi;
          if (isRecord(doneSesi)) {
            const kantorSesi = lastKantor?.sesi;
            if (r.sesiBaru) {
              addLog(`${KERJA_STATUS.sesiDone(String(r.sesiBaru.ke ?? "?"))}${bonusText(r.sesiBaru.bonusMilli)}`, "ok");
            } else if (
              kerjaConfig.autoSesiAbsen &&
              isRecord(kantorSesi) &&
              doneSesi.ke === kantorSesi.ke &&
              sesiNeedsAbsen(kantorSesi, doneSesi)
            ) {
              await handleSesiAbsen(doneSesi.ke);
              if (pausedForVerify || halted()) return "break";
            }
          }
        } else {
          const pesan = doneRes.data?.pesan;
          addLog(KERJA_STATUS.urusanNotOk((typeof pesan === "string" && pesan) || doneRes.message || "no reason given"), "warn");
        }

        const jedaMs = (Number(lastKantor?.jedaUrusanDetik) || 3) * 1000 + jitterMs(2000, 4200);
        setStatus(KERJA_STATUS.naturalBreak(jedaMs), "wait");
        updateHUDView();
        await sleepInterruptible(jedaMs);
        return "continue";
      }

      setStatus(("reason" in plan && plan.reason) || KERJA_STATUS.waiting);
      updateHUDView();
      return "break";
    }

    async function runKerjaMalamStep(malam: UnknownRecord): Promise<"continue" | "break"> {
      const mPlan = planNextKerjaMalamAction(malam, Date.now());
      if (mPlan.type === "bersih_selesai") {
        setStatus(KERJA_STATUS.cleaning);
        updateHUDView();
        const res = await apiJson("/api/kerja-malam", { action: "bersih-selesai", tangkap: mPlan.tangkap });
        if (res.ok && !res.data?.gagal) {
          const upah = Number(res.data?.upahMilli) || 0;
          sessionStats.koinMilli += upah;
          addLog(KERJA_STATUS.cleaningDone(upah), "ok");
        } else {
          addLog(KERJA_STATUS.cleaningFailed(res.message || "the game rejected it"), "warn");
        }
        await sleepInterruptible(jitterMs(3000, 5000));
        return "continue";
      }
      if (mPlan.type === "wait_bersih") {
        setStatus(KERJA_STATUS.cleaningWait(mPlan.waitMs), "wait");
        updateHUDView();
        await sleepInterruptible(mPlan.waitMs);
        return "continue";
      }
      if (mPlan.type === "lampu") {
        setStatus(KERJA_STATUS.lighting(mPlan.remaining));
        updateHUDView();
        const res = await apiJson("/api/kerja-malam", { action: "lampu", key: mPlan.key });
        if (res.ok) {
          sessionStats.lampu += 1;
          const upah = Number(res.data?.upahMilli) || 0;
          sessionStats.koinMilli += upah;
          addLog(KERJA_STATUS.lampOn(upah), "ok");
        } else {
          addLog(KERJA_STATUS.lampFailed(res.message), "warn");
        }
        await sleepInterruptible(jitterMs(2500, 4500));
        return "continue";
      }
      currentRunState = kerjaConfig.autoWaitSchedule ? "waiting" : "stopped";
      setStatus(mPlan.reason);
      updateHUDView();
      if (!kerjaConfig.autoWaitSchedule) return "break";
      await sleepInterruptible(60000);
      return "continue";
    }

    async function runKerjaLoop(): Promise<void> {
      if (isRunning || life.disposed) return;
      isRunning = true;
      stopRequested = false;
      pausedForVerify = false;
      currentRunState = "running";
      setStatus(KERJA_STATUS.checking);
      updateHUDView();

      try {
        while (!halted()) {
          const check = await refreshStatus(true);
          if (halted()) break;

          const kantor = lastKantor;
          if (check.mode === "kantor" && kantor) {
            const urusan = kantor.urusan;
            if (isRecord(urusan) && urusan.id) liveUrusan = urusan;

            // Mode 3D Jalan (UI): buka ruang kantor & klik tombol game asli agar karakter berjalan 3D!
            if (kerjaConfig.walkInUi && planNextKantorAction(kantor, kerjaConfig).type !== "closed") {
              if (await openKantorRoomIfNeeded()) {
                const uiResult = await runKantor3dUiLoop();
                if (uiResult === "stop" || halted() || pausedForVerify) break;
                await sleepInterruptible(800);
                continue;
              }
            }

            if ((await runKantorApiStep(kantor)) === "break") break;
            continue;
          }

          const malam = lastMalam;
          if (check.mode === "malam" && malam) {
            if ((await runKerjaMalamStep(malam)) === "break") break;
            continue;
          }

          currentRunState = "stopped";
          setStatus(KERJA_STATUS.noJob, "warn");
          addLog(KERJA_STATUS.noJobLog, "warn");
          break;
        }
      } finally {
        isRunning = false;
        const endState = currentRunState as ExecutionState; // diubah di dalam await (TS tidak melihatnya)
        if (!pausedForVerify && (endState === "running" || endState === "waiting")) {
          currentRunState = "stopped";
          setStatus(KERJA_STATUS.stopped, "info");
        }
        updateHUDView();
      }
    }

    /** Kontrol bersama kedua presentasi; `onClose` hanya bermakna di panel lama. */
    function makeHandlers(onClose: () => void): KerjaHudHandlers {
      return {
          onToggle(key, enabled) {
            kerjaConfig[key] = enabled;
            saveSettings();
            updateHUDView();
          },
          onTargetPoin(value) {
            kerjaConfig.customTargetPoin = value;
            saveSettings();
            updateHUDView();
          },
          onStartStop() {
            if (isRunning) {
              stopRequested = true;
              addLog(KERJA_STATUS.stopping, "info");
              updateHUDView();
            } else {
              pausedForVerify = false;
              addLog(KERJA_STATUS.started, "info");
              void runKerjaLoop();
            }
          },
          onRefresh() {
            addLog(KERJA_STATUS.refreshing);
            void refreshStatus(false);
          },
          onOpenKantor() {
            window.dispatchEvent(new Event("ks:kantor-buka"));
            addLog(KERJA_STATUS.openingRoomLog);
          },
          onClose
      };
    }

    /**
     * Presentasi workspace (R6.2B): satu tampilan aktivitas, tanpa panel lama, tanpa MutationObserver "muncul otomatis"
     * (aktivitas persisten tidak pernah mengganti tampilan sendiri). Status diperiksa saat tampilan dipasang, sama dengan
     * panel lama yang menjadi tampil, dibatasi sekali per SHOW_REFRESH_MIN_MS.
     */
    function mountWorkspace(): void {
      if (life.disposed || !viewStore || activity) return;
      const store = viewStore;
      const handlers = makeHandlers(() => {});
      const registered = host.register({
        id: "kerja",
        label: KERJA_TEXT.title,
        icon: "kerja",
        followsContext: false,
        mount(container, viewLife) {
          mountKerjaWorkspaceView(container, handlers, store, viewLife);
          if (available() && Date.now() - lastRefreshAt >= SHOW_REFRESH_MIN_MS) void refreshStatus(false);
        }
      });
      activity = registered;
      life.add(() => { registered.dispose(); activity = null; });
      watchGameContext(life, (next) => {
        if (!next.known) return;
        routeEligible = isKerjaPage(next.path);
        updateHUDView();
      });
      updateHUDView();
    }

    function createHUD(): void {
      if (life.disposed) return;
      const created = createKerjaHud(
        kerjaConfig,
        makeHandlers(() => {
          explicitVisibility = false;
          applyVisibility(false);
          if (typeof chrome !== "undefined" && chrome.storage?.local) {
            chrome.storage.local.set({ [STORAGE_KEY_VISIBLE]: false });
          }
        }),
        life
      );
      if (!created) return;
      hud = created;
      const hudEl = created.element;

      let explicitVisibility: boolean | null = null; // null = unset, true/false = user set
      const reattach = (): void => {
        if (document.body && !document.body.contains(hudEl)) document.body.appendChild(hudEl);
      };
      function applyVisibility(visible: boolean): void {
        reattach();
        hudEl.style.display = visible ? "block" : "none";
        refreshDock();
        if (visible) void refreshStatus(false);
      }
      const onKerjaPage = (): boolean => isKerjaPage(window.location?.pathname);

      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get([STORAGE_KEY_VISIBLE], (res) => {
          if (life.disposed) return;
          const saved: unknown = res?.[STORAGE_KEY_VISIBLE];
          if (typeof saved === "boolean") {
            explicitVisibility = saved;
            applyVisibility(saved && onKerjaPage());
          } else if (onKerjaPage() && document.querySelector(KANTOR_ROOT)) {
            hudAutoShown = true;
            applyVisibility(true);
          }
        });
        if (chrome.storage.onChanged) {
          const onStorageChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
            const change = changes[STORAGE_KEY_VISIBLE];
            if (area === "local" && change) {
              explicitVisibility = Boolean(change.newValue);
              // Aturan rute yang sama dengan pemuatan penuh: tidak tampil di rute pengecualian (KRJ-X04),
              // kecuali Kerja sedang berjalan (status & Stop tetap terlihat).
              applyVisibility(explicitVisibility && (onKerjaPage() || isRunning));
            }
          };
          chrome.storage.onChanged.addListener(onStorageChanged);
          life.add(() => chrome.storage.onChanged.removeListener(onStorageChanged));
        }
      }

      // Auto-surface HUD when entering the Kantor view (including after SPA nav from /mancing)
      // Game mengubah DOM ratusan kali per detik; gabungkan pemeriksaan maksimal sekali per 200ms.
      let surfaceCheckPending = false;
      function surfaceHud(): void {
        reattach();
        if (explicitVisibility === true && onKerjaPage() && hudEl.style.display === "none") {
          applyVisibility(true);
          return;
        }
        if (explicitVisibility === false || hudAutoShown) return;
        if (onKerjaPage() && document.querySelector(KANTOR_ROOT)) {
          hudAutoShown = true;
          applyVisibility(true);
        }
      }
      const observer = new MutationObserver(() => {
        if (surfaceCheckPending) return;
        surfaceCheckPending = true;
        life.timeout(() => {
          surfaceCheckPending = false;
          surfaceHud();
        }, 200);
      });
      // Pengamat body hanya perlu di rute Kerja: di halaman aktivitas (mancing/diving/…) DOM game berubah ratusan
      // kali per detik dan panel tidak pernah muncul di sana (KRJ-X05).
      let observing = false;
      const setObserving = (on: boolean): void => {
        if (on === observing || (on && life.disposed)) return;
        observing = on;
        if (on) observer.observe(document.body, { childList: true, subtree: true });
        else observer.disconnect();
      };
      life.add(() => setObserving(false));
      setObserving(onKerjaPage());

      // Keluar dari rute Kerja: sembunyikan panel (sama dengan pemuatan penuh di rute itu) kecuali sedang berjalan.
      syncRouteVisibility = (): void => {
        if (onKerjaPage() || isRunning || hudEl.style.display === "none") return;
        applyVisibility(false);
      };
      watchGameContext(life, (next) => {
        if (!next.known) return;
        if (onKerjaPage()) {
          setObserving(true);
          surfaceHud();
        } else {
          setObserving(false);
          hudAutoShown = false; // kembali ke Kantor = muncul otomatis lagi, seperti pemuatan penuh
          syncRouteVisibility();
        }
      });

      updateHUDView();
    }

    const mount = viewStore ? mountWorkspace : createHUD;
    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", mount);
    } else {
      mount();
    }
  });

  return () => {
    stopRequested = true;
    stopFeature();
  };
}
