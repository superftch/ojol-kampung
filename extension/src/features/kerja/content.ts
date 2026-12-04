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
import {
  bonusText,
  computeUiClickDelayMs,
  computeUrusanWaitMs,
  countLampuMati,
  decideKantorUiAction,
  extractCekManusiaKunci,
  formatDurationShort,
  formatKoin,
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
import { createKerjaHud, type JobMode, type KerjaHudController, type SessionStats } from "./hud.ts";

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
  return { ok: res.ok, status: res.status, data, message: messageOf(data) || (res.ok ? "" : `HTTP ${res.status}`) };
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

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => { };
  console.log("[AutoKerja] Content script v1.0.0 loaded");

  let stopRequested = false;
  const stopFeature = startFeature((life) => {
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
    let currentStatusText = "Siap — klik Refresh atau Mulai Auto-Kerja";
    let currentStateBadge = "OFF";
    const sessionStats: SessionStats = { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 };
    const logs: string[] = [];
    let hudAutoShown = false;
    let hud: KerjaHudController | null = null;

    const halted = (): boolean => stopRequested || life.disposed;
    const delay = (ms: number): Promise<void> => new Promise<void>((resolve) => { life.timeout(resolve, ms); });

    function saveSettings(): void {
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(kerjaConfig));
      } catch { /* storage penuh/diblokir */ }
    }

    function updateHUDView(): void {
      hud?.update({
        config: kerjaConfig,
        isRunning,
        pausedForVerify,
        badge: currentStateBadge,
        statusText: currentStatusText,
        activeJobMode,
        lastKantor,
        lastMalam,
        stats: sessionStats
      });
    }

    function addLog(msg: string): void {
      const ts = new Date().toTimeString().slice(0, 8);
      logs.unshift(`[${ts}] ${msg}`);
      if (logs.length > 35) logs.pop();
      hud?.renderLogs(logs);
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
        if (isRunning) pauseForHumanVerification(action || "Kantor");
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
            addLog(`💰 Paket tugas ke-${String(r.paketNomor ?? "?")} lunas! (+${formatKoin(r.paketRewardMilli)} koin)`);
          } else {
            addLog(`✅ Urusan beres (+${r.poin} poin)`);
          }
          if (r.sesiBaru) addLog(`🏅 Sesi ${String(r.sesiBaru.ke ?? "?")} beres!${bonusText(r.sesiBaru.bonusMilli)}`);
          updateHUDView();
        }
      } else if (action === "kejadian" && walkRun && data.ok) {
        const pts = Number(data.poin) || 0;
        sessionStats.poin += pts;
        addLog(`⚡ ${typeof data.pesan === "string" && data.pesan ? data.pesan : "Kejadian beres"} (+${pts} poin)`);
        updateHUDView();
      } else if (action === "bersama" && walkRun && data.ok) {
        const pts = Number(data.poin) || 0;
        sessionStats.poin += pts;
        addLog(`🤝 Kegiatan bersama selesai (+${pts} poin)`);
        updateHUDView();
      } else if (action === "sesi-absen" && walkRun && data.sesi) {
        addLog(`✅ Absen sesi ${String((isRecord(data.sesi) ? data.sesi.ke : undefined) ?? "?")} tercatat`);
        updateHUDView();
      }
    });

    async function refreshStatus(silent = false): Promise<RefreshResult> {
      try {
        const res = await apiJson("/api/kantor", { action: "detak" });
        if (life.disposed) return { mode: "error" };
        if (res.ok && isRecord(res.data?.kantor)) {
          const kantor = res.data.kantor;
          setKantor(kantor);
          if (!isRunning && !pausedForVerify) {
            const plan = planNextKantorAction(kantor, kerjaConfig);
            if (plan.type === "closed") {
              currentStateBadge = plan.libur ? "LIBUR" : "TUTUP";
              currentStatusText = `${plan.reason} (buka ~${formatDurationShort(plan.waitSec)})`;
            } else if (plan.type === "done_today") {
              currentStateBadge = "SELESAI";
              currentStatusText = "Target kerja kantor hari ini sudah tercapai";
            } else {
              currentStateBadge = "SIAP";
              currentStatusText = `Siap bekerja di ${typeof kantor.nama === "string" && kantor.nama ? kantor.nama : "Kantor"}`;
            }
          }
          updateHUDView();
          return { mode: "kantor" };
        }

        // Fallback check for Kerja Malam if not a kantor job
        const mRes = await apiJson("/api/kerja-malam");
        if (life.disposed) return { mode: "error" };
        if (mRes.ok && isKerjaMalamActive(mRes.data)) {
          lastMalam = mRes.data;
          lastKantor = null;
          activeJobMode = "malam";
          if (!isRunning) {
            currentStateBadge = "MALAM";
            currentStatusText = lastMalam.buka ? `Kerja Malam buka · ${countLampuMati(lastMalam)} lampu mati` : "Kerja Malam belum buka";
          }
          updateHUDView();
          return { mode: "malam" };
        }

        lastKantor = null;
        lastMalam = null;
        activeJobMode = "none";
        if (!silent) currentStatusText = res.message || "Belum ada pekerjaan kantor / malam aktif.";
        updateHUDView();
        return { mode: "none" };
      } catch (err) {
        if (!silent) {
          const msg = err instanceof Error ? err.message : String(err);
          currentStatusText = `Gagal cek status: ${msg || "Network error"}`;
          addLog(`⚠️ Gagal cek status kerja: ${msg}`);
        }
        updateHUDView();
        return { mode: "error" };
      }
    }

    // Verifikasi manusia (Turnstile atau bank angka gagal): extension menjeda loop dan menunggu pemain.
    function pauseForHumanVerification(contextLabel: string): void {
      pausedForVerify = true;
      stopRequested = true;
      currentStateBadge = "VERIFIKASI";
      currentStatusText = `⏸️ ${contextLabel}: selesaikan & kirim verifikasi manusia di game, lalu klik Lanjut Kerja.`;
      addLog(`⏸️ Perlu verifikasi manusia (428) saat ${contextLabel}. Auto-Kerja dijeda — selesaikan dan kirim sendiri di game.`);
      updateHUDView();
    }

    async function handleSesiAbsen(keHint: unknown): Promise<boolean> {
      currentStatusText = `✍️ Mencatat absen sesi ${String(keHint ?? "")}...`;
      updateHUDView();
      if (!(await sleepInterruptible(jitterMs(1200, 2400)))) return false;

      const res = await apiJson("/api/kantor", { action: "sesi-absen" });
      if (!res.ok) {
        if (isHumanVerificationError(res.status, res.message, res.data)) {
          pauseForHumanVerification("Absen Sesi");
          return false;
        }
        addLog(`⚠️ Absen sesi gagal: ${res.message}`);
        return false;
      }

      const sesiOut = isRecord(res.data?.sesi) ? res.data.sesi : null;
      const ke = String(sesiOut?.ke ?? keHint ?? "?");
      if (sesiOut?.baru) {
        addLog(`✅ Sesi ${ke} beres! (${String(sesiOut.jumlahBeres ?? "?")} sesi)${bonusText(Number(sesiOut.bonusMilli) || 0)}`);
      } else {
        addLog(`✅ Absen sesi ${ke} tercatat`);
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
          addLog("🏢 Ruang kantor tertutup — kembali ke pengecekan status.");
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
            currentStateBadge = "RUNNING";
            currentStatusText = `⏳ ${dec.label || "Sedang memproses..."}`;
            updateHUDView();
            await sleepInterruptible(jitterMs(380, 620));
            continue;
          }
          case "done_today": {
            currentStateBadge = "SELESAI";
            currentStatusText = "🎉 Target kerja hari ini tercapai!";
            addLog("🎉 Target kerja kantor hari ini tercapai (paket, poin & sesi beres).");
            updateHUDView();
            if (!kerjaConfig.autoWaitSchedule) return "stop";
            const waitMs = Math.min(dec.waitSec * 1000, 10 * 60 * 1000);
            currentStatusText = `🎉 Selesai hari ini · cek ulang dalam ${formatDurationShort(waitMs / 1000)}`;
            updateHUDView();
            await sleepInterruptible(waitMs);
            await refreshStatus(true);
            continue;
          }
          case "wait_next_sesi": {
            currentStateBadge = "TUNGGU SESI";
            currentStatusText = `⏳ Sesi ${String(dec.ke ?? "?")} beres · menunggu sesi berikutnya...`;
            updateHUDView();
            if (!kerjaConfig.autoWaitSchedule) {
              addLog(`⏹ Sesi ${String(dec.ke ?? "?")} beres. Berhenti sesuai pengaturan.`);
              return "stop";
            }
            await sleepInterruptible(jitterMs(45000, 75000));
            await refreshStatus(true);
            continue;
          }
          case "closed": {
            currentStateBadge = dec.libur ? "LIBUR" : "TUTUP";
            currentStatusText = `🕒 ${dec.reason} (buka ~${formatDurationShort(dec.waitSec)})`;
            updateHUDView();
            if (!kerjaConfig.autoWaitSchedule) return "stop";
            await sleepInterruptible(Math.min(Math.max(30000, dec.waitSec * 1000), 5 * 60 * 1000));
            await refreshStatus(true);
            continue;
          }
          case "click_absen": {
            const delayMs = computeUiClickDelayMs("click_absen");
            currentStateBadge = "RUNNING";
            currentStatusText = `✍️ Absen Sesi (${(delayMs / 1000).toFixed(1)} dtk)...`;
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.btnAbsen?.click();
            await sleepInterruptible(jitterMs(1600, 2600));
            continue;
          }
          case "click_tangani": {
            const delayMs = computeUiClickDelayMs("click_tangani");
            currentStateBadge = "RUNNING";
            currentStatusText = `⚡ ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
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
              currentStateBadge = "RUNNING";
              currentStatusText = `🚶 ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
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
            currentStateBadge = "RUNNING";
            currentStatusText = `🖐️ ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.btnAksi?.click();
            await sleepInterruptible(jitterMs(900, 1500));
            continue;
          }
          case "sync_urusan": {
            if (now - lastSyncAt >= 2500) {
              lastSyncAt = now;
              currentStatusText = "🔄 Menyinkronkan kunci jawaban urusan...";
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
            currentStateBadge = "RUNNING";
            currentStatusText = `🤔 Memilih "${dec.choiceLabel}" (${(delayMs / 1000).toFixed(1)} dtk)...`;
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.pilihBtns[dec.choiceIdx]?.click();
            await sleepInterruptible(jitterMs(1000, 1700));
            continue;
          }
          case "click_layani": {
            const delayMs = computeUiClickDelayMs("click_layani");
            lastWalkKey = "";
            currentStateBadge = "RUNNING";
            currentStatusText = `📋 ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) return "done";
            readKantorUiDom().els?.btnLayani?.click();
            await sleepInterruptible(jitterMs(1100, 1800));
            continue;
          }
          case "not_open":
          case "wait_idle": {
            currentStatusText = `⏳ ${dec.type === "wait_idle" ? dec.label : "Menunggu UI kantor..."}`;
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
        currentStatusText = "🏢 Membuka ruang Kantor 3D...";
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
        currentStateBadge = "SELESAI";
        currentStatusText = "🎉 Target kerja hari ini tercapai!";
        addLog("🎉 Target kerja kantor hari ini tercapai (paket, poin & sesi beres).");
        if (!kerjaConfig.autoWaitSchedule) return "break";
        const waitMs = Math.min(plan.waitSec * 1000, 10 * 60 * 1000);
        currentStatusText = `🎉 Selesai hari ini · cek ulang dalam ${formatDurationShort(waitMs / 1000)}`;
        updateHUDView();
        await sleepInterruptible(waitMs);
        return "continue";
      }

      if (plan.type === "closed") {
        currentStateBadge = plan.libur ? "LIBUR" : "TUTUP";
        currentStatusText = `🕒 ${plan.reason} (buka ~${formatDurationShort(plan.waitSec)})`;
        updateHUDView();
        if (!kerjaConfig.autoWaitSchedule) {
          addLog(`⏹ ${plan.reason}. Auto-Kerja berhenti.`);
          return "break";
        }
        await sleepInterruptible(Math.min(Math.max(30000, plan.waitSec * 1000), 5 * 60 * 1000));
        return "continue";
      }

      if (plan.type === "wait_next_sesi") {
        currentStateBadge = "TUNGGU SESI";
        currentStatusText = `⏳ Sesi ${String(plan.ke ?? "?")} beres · menunggu sesi berikutnya...`;
        updateHUDView();
        if (!kerjaConfig.autoWaitSchedule) {
          addLog(`⏹ Sesi ${String(plan.ke ?? "?")} beres. Berhenti sesuai pengaturan.`);
          return "break";
        }
        await sleepInterruptible(jitterMs(60000, 90000));
        return "continue";
      }

      if (plan.type === "bersama" || plan.type === "kejadian") {
        const isBersama = plan.type === "bersama";
        const label = isBersama ? plan.nama : plan.judul;
        const totalWait = plan.waitMs + (isBersama ? jitterMs(2000, 3800) : jitterMs(2000, 3500));
        currentStateBadge = "RUNNING";
        currentStatusText = isBersama
          ? `🤝 Mengikuti ${label} (${Math.round(totalWait / 1000)} dtk)...`
          : `⚡ Menangani ${label} (${Math.round(totalWait / 1000)} dtk)...`;
        updateHUDView();
        if (!(await sleepInterruptible(totalWait))) return "break";
        const out = isBersama
          ? await apiJson("/api/kantor", { action: "bersama", id: plan.id })
          : await apiJson("/api/kantor", { action: "kejadian", idx: plan.idx });
        if (out.ok && out.data?.ok) {
          const pts = Number(out.data.poin) || 0;
          sessionStats.poin += pts;
          addLog(isBersama ? `🤝 Ikut ${label} (+${pts} poin)` : `⚡ ${label} beres (+${pts} poin)`);
        } else if (isHumanVerificationError(out.status, out.message, out.data)) {
          pauseForHumanVerification(isBersama ? "Kegiatan Bersama" : "Kejadian Kantor");
          return "break";
        } else {
          addLog(
            isBersama
              ? `⚠️ Kegiatan bersama gagal: ${out.message || "tidak tersedia"}`
              : `⚠️ Kejadian gagal: ${out.message || "sudah ditangani"}`
          );
        }
        await sleepInterruptible(jitterMs(2500, 4500));
        return "continue";
      }

      if (plan.type === "urusan_start" || plan.type === "urusan_finish") {
        let urusan: UnknownRecord | null = plan.type === "urusan_finish" ? plan.urusan : null;
        if (!urusan) {
          currentStateBadge = "RUNNING";
          currentStatusText = "📋 Mengambil urusan kantor baru...";
          updateHUDView();
          const startRes = await apiJson("/api/kantor", { action: "urusan-mulai", requestId: makeUuid() });
          if (!startRes.ok) {
            if (isHumanVerificationError(startRes.status, startRes.message, startRes.data)) {
              pauseForHumanVerification("Mulai Urusan");
              return "break";
            }
            addLog(`⚠️ Gagal mulai urusan: ${startRes.message}`);
            await sleepInterruptible(jitterMs(15000, 25000));
            return "continue";
          }
          urusan = startRes.data;
        }

        if (!urusan || !urusan.id) {
          addLog("⚠️ Respons urusan tidak valid; coba ulang sebentar lagi.");
          await sleepInterruptible(jitterMs(12000, 20000));
          return "continue";
        }

        const judul = typeof urusan.judul === "string" && urusan.judul ? urusan.judul : "Urusan";
        const answers = solveUrusanAnswers(urusan);
        const totalWaitMs = Math.min(computeUrusanWaitMs(urusan, Date.now()) + jitterMs(1800, 3400), 24000);
        currentStatusText = `📝 ${judul} (${Math.ceil(totalWaitMs / 1000)} dtk)...`;
        updateHUDView();
        if (!(await sleepInterruptible(totalWaitMs))) return "break";

        const doneRes = await apiJson("/api/kantor", { action: "urusan-selesai", id: urusan.id, jawab: answers });
        if (!doneRes.ok) {
          if (isHumanVerificationError(doneRes.status, doneRes.message, doneRes.data)) {
            pauseForHumanVerification("Selesai Urusan");
            return "break";
          }
          addLog(`⚠️ Gagal kirim urusan: ${doneRes.message}`);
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
            addLog(`💰 Paket tugas ke-${String(r.paketNomor ?? "?")} lunas! (+${formatKoin(r.paketRewardMilli)} koin)`);
          } else {
            addLog(`✅ ${judul} (+${r.poin} poin)`);
          }

          const doneSesi = doneRes.data.sesi;
          if (isRecord(doneSesi)) {
            const kantorSesi = lastKantor?.sesi;
            if (r.sesiBaru) {
              addLog(`🏅 Sesi ${String(r.sesiBaru.ke ?? "?")} beres!${bonusText(r.sesiBaru.bonusMilli)}`);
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
          addLog(`⚠️ Urusan tidak tercatat ok: ${(typeof pesan === "string" && pesan) || doneRes.message || "?"}`);
        }

        const jedaMs = (Number(lastKantor?.jedaUrusanDetik) || 3) * 1000 + jitterMs(2000, 4200);
        currentStatusText = `⏱️ Jeda alami ${Math.round(jedaMs / 1000)} dtk...`;
        updateHUDView();
        await sleepInterruptible(jedaMs);
        return "continue";
      }

      currentStatusText = ("reason" in plan && plan.reason) || "Menunggu...";
      updateHUDView();
      return "break";
    }

    async function runKerjaMalamStep(malam: UnknownRecord): Promise<"continue" | "break"> {
      const mPlan = planNextKerjaMalamAction(malam, Date.now());
      if (mPlan.type === "bersih_selesai") {
        currentStatusText = "🧹 Menyelesaikan bersih-bersih rumah...";
        updateHUDView();
        const res = await apiJson("/api/kerja-malam", { action: "bersih-selesai", tangkap: mPlan.tangkap });
        if (res.ok && !res.data?.gagal) {
          const upah = Number(res.data?.upahMilli) || 0;
          sessionStats.koinMilli += upah;
          addLog(`🧹 Bersih rumah selesai (+${formatKoin(upah)} koin)`);
        } else {
          addLog(`⚠️ Bersih selesai gagal: ${res.message || "gagal"}`);
        }
        await sleepInterruptible(jitterMs(3000, 5000));
        return "continue";
      }
      if (mPlan.type === "wait_bersih") {
        currentStatusText = `🧹 Menunggu bersih selesai (${formatDurationShort(mPlan.waitMs / 1000)})...`;
        updateHUDView();
        await sleepInterruptible(mPlan.waitMs);
        return "continue";
      }
      if (mPlan.type === "lampu") {
        currentStatusText = `💡 Menyalakan lampu jalan (${mPlan.remaining} tersisa)...`;
        updateHUDView();
        const res = await apiJson("/api/kerja-malam", { action: "lampu", key: mPlan.key });
        if (res.ok) {
          sessionStats.lampu += 1;
          const upah = Number(res.data?.upahMilli) || 0;
          sessionStats.koinMilli += upah;
          addLog(`💡 Lampu jalan dinyalakan (+${formatKoin(upah)} koin)`);
        } else {
          addLog(`⚠️ Gagal nyalakan lampu: ${res.message}`);
        }
        await sleepInterruptible(jitterMs(2500, 4500));
        return "continue";
      }
      currentStateBadge = "MALAM";
      currentStatusText = mPlan.reason;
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
      currentStateBadge = "RUNNING";
      currentStatusText = "Memeriksa status kantor...";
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

          currentStateBadge = "OFF";
          currentStatusText = "Tidak ada pekerjaan kantor atau kerja malam yang aktif.";
          addLog("⚠️ Belum punya pekerjaan kantor / malam aktif.");
          break;
        }
      } finally {
        isRunning = false;
        if (!pausedForVerify && currentStateBadge === "RUNNING") {
          currentStateBadge = "OFF";
          currentStatusText = "Auto-Kerja dihentikan.";
        }
        updateHUDView();
      }
    }

    function createHUD(): void {
      if (life.disposed) return;
      const created = createKerjaHud(
        kerjaConfig,
        {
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
              addLog("⏹ Menghentikan Auto-Kerja...");
              updateHUDView();
            } else {
              pausedForVerify = false;
              addLog("▶ Memulai Auto-Kerja...");
              void runKerjaLoop();
            }
          },
          onRefresh() {
            addLog("🔄 Menyegarkan status kerja...");
            void refreshStatus(false);
          },
          onOpenKantor() {
            window.dispatchEvent(new Event("ks:kantor-buka"));
            addLog("🏢 Mengirim sinyal buka ruang kantor...");
          },
          onClose() {
            explicitVisibility = false;
            applyVisibility(false);
            if (typeof chrome !== "undefined" && chrome.storage?.local) {
              chrome.storage.local.set({ [STORAGE_KEY_VISIBLE]: false });
            }
          }
        },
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
              applyVisibility(explicitVisibility);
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
      observer.observe(document.body, { childList: true, subtree: true });
      life.add(() => observer.disconnect());

      updateHUDView();
    }

    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", createHUD);
    } else {
      createHUD();
    }
  });

  return () => {
    stopRequested = true;
    stopFeature();
  };
}
