// KampungSebelah - Sepak Bola / Futsal Radar & Auto-Pilot
// Fitur: Radar Lapangan 2D Live, Auto-Dribble, Auto-Oper, Auto-Tembak (Anti-Melambung), & Auto-Rebut.
// Mesin keputusan murni ada di engine.ts; validasi data di snapshot.ts; statistik di stats.ts;
// penghalusan/tendangan di control.ts; HUD di hud.ts. File ini hanya orkestrasi runtime.
// futsal/page.ts (dunia halaman) mengirim ks_futsal_state dan menerima ks_futsal_cmd.
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
import {
  clamp, computeFutsalDecision, createBallProtectionTracker, evaluateShotAt, GK_REACTION_LEVELS, reaimShot, updateBallProtectionTracker,
  worldDirToJoystick
} from "./engine.ts";
import {
  abortKick, beginKick, createKickState, createSmoothState, idleSmoothState, kickRemainingSec, resetSmoothState, shotInFlight,
  smoothDecisionMove, stepActiveKick, tackleCooldownSec, type FutsalCommand
} from "./control.ts";
import { MESSAGE } from "../../shared/ui-text.ts";
import { FUTSAL_TEXT, createFutsalHud, type FutsalHud } from "./hud.ts";
import {
  buildMatchLogPayload, createMatchRecording, recordEvent, recordFrame, shouldUploadMatch, uploadRetryDelayMs, type MatchLogPayload,
  type MatchRecording
} from "./recorder.ts";
import {
  DEFAULT_SETTINGS, findMe, isFutsalMode, mergeSyncedSettings, parseFutsalMode, parseFutsalState, type FutsalEventState, type FutsalMode,
  type FutsalSettings
} from "./snapshot.ts";
import {
  buildTelemetryPayload, createMatchStats, debugSummaryLines, formatDebugSummary, noteChargeAbort, noteKickSkipped, noteShotReaim,
  noteShotReleaseSent, recordJoystick, recordKick, recordMatchTick, round1, round2, shotCalibration, type DebugLogEntry, type ShotModelContext
} from "./stats.ts";

const MODE_KEY = "ks_futsal_mode";
const SETTINGS_KEY = "ks_futsal_settings";
/** Unggah otomatis log laga ke backend (boolean; default aktif). Kunci terpisah agar popup tidak menimpanya. */
const UPLOAD_KEY = "ks_futsal_upload_log";
const MAX_DEBUG_LOGS = 1200;
const INIT_FLAG = "__KS_FUTSAL_CONTENT_INIT";

function readStoredMode(): FutsalMode {
  try {
    return parseFutsalMode(localStorage.getItem(MODE_KEY));
  } catch {
    return "solo";
  }
}

function storeMode(mode: FutsalMode): void {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch { /* storage diblokir */ }
}

/** Simpan setelan futsal (sumber yang sama dengan popup). */
function persistSettings(settings: FutsalSettings): void {
  if (chrome.storage?.local) void chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

/**
 * Global debug di dunia isolated (bukan Window milik page.ts, yang punya bentuk __KS_FUTSAL_DEBUG lain
 * di dunia halaman). Ditulis lewat Reflect agar deklarasi global page.ts tidak berlaku di sini.
 */
function exposeGlobal(life: Lifecycle, name: string, value: unknown): void {
  Reflect.set(window, name, value);
  life.add(() => { Reflect.deleteProperty(window, name); });
}

/**
 * Bot pembuka Latihan: buka menu klub, pilih ukuran tim & tingkat, tekan main; bila layar aturan
 * muncul dan autoStart aktif, tekan "mulai". Paling lama 30 percobaan tiap 350 ms.
 */
function createLatihanOpener(life: Lifecycle, getSettings: () => FutsalSettings) {
  let stopTimer: (() => void) | null = null;
  return function open(): void {
    stopTimer?.();
    let tries = 0;
    let launched = false;
    const done = (): void => {
      stopTimer?.();
      stopTimer = null;
    };
    stopTimer = life.interval(() => {
      tries++;
      if (tries > 30) {
        done();
        return;
      }
      const settings = getSettings();
      const cara = document.querySelector('[data-testid="futsal-cara"]');
      if (cara) {
        if (settings.autoStart) {
          // ui-text-allow: game DOM text
          const startBtn = [...cara.querySelectorAll("button")].find((b) => (b.textContent || "").toLowerCase().includes("mulai"));
          startBtn?.click();
        }
        done();
        return;
      }
      if (document.querySelector('[data-testid="futsal-layar"]')) {
        done();
        return;
      }
      const kartu = document.querySelector('[data-testid="futsal-latihan-kartu"]');
      if (kartu) {
        const sizeBtn = kartu.querySelector<HTMLElement>(`[data-testid="futsal-ukuran-${settings.perTim}"]`);
        if (sizeBtn && sizeBtn.getAttribute("aria-checked") !== "true") {
          sizeBtn.click();
          return;
        }
        const diffBtn = kartu.querySelector<HTMLElement>(`[data-testid="futsal-tingkat-${settings.tingkat}"]`);
        if (diffBtn && diffBtn.getAttribute("aria-checked") !== "true") {
          diffBtn.click();
          return;
        }
        const mainBtn = kartu.querySelector<HTMLButtonElement>('[data-testid="futsal-main"]');
        if (mainBtn && !mainBtn.disabled && !launched) {
          launched = true;
          mainBtn.click();
        }
        return;
      }
      const menuKlub = document.querySelector<HTMLElement>('[data-testid="menu-klub"]');
      if (menuKlub && !document.querySelector('[data-testid="klub-bola"]')) menuKlub.click();
    }, 350);
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";

const isOpenLatihanMessage = (msg: unknown): msg is { type: "KS_OPEN_FUTSAL_LATIHAN"; settings?: unknown } =>
  isObject(msg) && msg.type === "KS_OPEN_FUTSAL_LATIHAN";

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined" || typeof chrome === "undefined" || !chrome.runtime) {
    return () => {};
  }
  if (Reflect.get(window, INIT_FLAG) === true) return () => {};

  return startFeature((life) => {
    exposeGlobal(life, INIT_FLAG, true);

    let hud: FutsalHud | null = null;
    let autoEnabled = false;
    let mode: FutsalMode = readStoredMode();
    let futsalSettings: FutsalSettings = { ...DEFAULT_SETTINGS, mode };
    let wasMatchActive = false;
    let lastState: FutsalEventState | null = null;

    const debugLogs: DebugLogEntry[] = [];
    let lastLogRole: string | null = null;
    let lastLogAt = 0;
    let matchStats = createMatchStats(Date.now());
    let recording: MatchRecording = createMatchRecording(Date.now());
    let uploadEnabled = true;
    const kickState = createKickState();
    const smoothState = createSmoothState();
    const ballProtectionTracker = createBallProtectionTracker();

    const liveState = () => (lastState?.active ? lastState : null);
    const telemetry = () => buildTelemetryPayload(mode, matchStats, debugLogs, liveState());
    const matchLog = () => {
      const state = liveState();
      return buildMatchLogPayload(mode, matchStats, recording, state, {
        extensionVersion: chrome.runtime.getManifest?.().version ?? "unknown",
        tingkat: futsalSettings.tingkat,
        perTim: futsalSettings.perTim,
        myId: state ? state.myId : null
      }, Date.now());
    };

    /** Laga baru: statistik & rekaman mulai dari nol. */
    function resetMatch(): void {
      matchStats = createMatchStats(Date.now());
      recording = createMatchRecording(Date.now());
      hud?.renderDebug(null);
      hud?.setUploadStatus("");
    }

    function uploadMatchLog(): void {
      if (!uploadEnabled || !shouldUploadMatch(recording) || !chrome.runtime?.sendMessage) return;
      recording.uploaded = true;
      // Payload dibekukan sekarang: laga berikutnya boleh mulai saat percobaan ulang masih menunggu.
      sendMatchLog(matchLog(), 0);
    }

    function sendMatchLog(payload: MatchLogPayload, attempt: number): void {
      hud?.setUploadStatus(FUTSAL_TEXT.uploadSending(attempt), "wait");
      const onFail = (detail: string) => {
        if (life.disposed) return;
        const delay = uploadRetryDelayMs(detail, attempt);
        hud?.setUploadStatus(FUTSAL_TEXT.uploadFailed(detail, delay !== null), delay !== null ? "warn" : "fail");
        if (delay !== null) life.timeout(() => sendMatchLog(payload, attempt + 1), delay);
      };
      chrome.runtime.sendMessage({ type: "ks_futsal_upload_log", payload }).then((res: unknown) => {
        if (life.disposed) return;
        if (isObject(res) && res.ok === true) hud?.setUploadStatus(FUTSAL_TEXT.uploadSent, "ok");
        else onFail(isObject(res) && typeof res.error === "string" ? res.error : FUTSAL_TEXT.noResponse);
      }, () => onFail(FUTSAL_TEXT.noResponse));
    }

    exposeGlobal(life, "__KS_FUTSAL_LOGS", debugLogs);
    exposeGlobal(life, "__KS_FUTSAL_DEBUG", {
      getSummary: () => formatDebugSummary(matchStats),
      getLogs: () => debugLogs.slice(),
      getTelemetry: () => telemetry(),
      getMatchLog: () => matchLog()
    });

    function sendCmd(detail: FutsalCommand): void {
      window.dispatchEvent(new CustomEvent("ks_futsal_cmd", { detail }));
    }

    /** Kirim langkah tendangan aktif; catat waktu perintah lepas tembakan untuk telemetri. */
    function sendKickStep(cmd: FutsalCommand): void {
      if (cmd.action === "input" && !cmd.tendang && kickState.role === "shoot") noteShotReleaseSent(matchStats, Date.now());
      sendCmd(cmd);
    }

    function syncDebugToMainWorld(): void {
      window.dispatchEvent(new CustomEvent("ks_futsal_debug_sync", {
        detail: { mode, summary: formatDebugSummary(matchStats), recentLogs: debugLogs.slice(-60) }
      }));
    }

    function pushDebugLog(event: string, data: Record<string, unknown> = {}): void {
      const entry = { t: Date.now(), event, ...data };
      debugLogs.push(entry);
      if (debugLogs.length > MAX_DEBUG_LOGS) debugLogs.shift();
      recordEvent(recording, entry);
      syncDebugToMainWorld();
    }

    function setAutoEnabled(next: boolean): void {
      autoEnabled = next;
      if (!autoEnabled) {
        kickState.active = false;
        resetSmoothState(smoothState);
        sendCmd({ action: "release" });
      }
      hud?.setAutoEnabled(autoEnabled);
    }

    /** Mode radar tidak bisa auto: tombol/tombol F memindahkannya ke solo dulu. */
    function toggleAuto(): void {
      if (mode === "radar") {
        mode = "solo";
        hud?.setMode(mode);
        storeMode(mode);
      }
      setAutoEnabled(!autoEnabled);
    }

    function applySyncedSettings(raw: unknown): void {
      futsalSettings = mergeSyncedSettings(futsalSettings, raw);
      const next = isObject(raw) ? raw.mode : undefined;
      if (isFutsalMode(next) && next !== mode) {
        mode = next;
        storeMode(mode);
        hud?.setMode(mode);
        if (mode === "radar" && autoEnabled) setAutoEnabled(false);
      }
    }

    function downloadTelemetryJson(button: HTMLButtonElement, label: string): void {
      const payload = JSON.stringify(matchLog());
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      const a = document.createElement("a");
      a.href = url;
      a.download = `futsal-telemetry-${ts}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      life.timeout(() => URL.revokeObjectURL(url), 1000);
      button.textContent = MESSAGE.exported;
      life.timeout(() => { button.textContent = label; }, 1500);
    }

    function ensureHud(): FutsalHud {
      if (hud) return hud;
      hud = createFutsalHud(mode, {
        onModeChange(next) {
          mode = next;
          futsalSettings.mode = mode;
          storeMode(mode);
          persistSettings(futsalSettings);
          if (mode === "radar" && autoEnabled) setAutoEnabled(false);
        },
        onToggle: toggleAuto,
        onDownload: downloadTelemetryJson,
        onUploadToggle(enabled) {
          uploadEnabled = enabled;
          if (chrome.storage?.local) void chrome.storage.local.set({ [UPLOAD_KEY]: enabled });
        }
      }, life);
      hud.setAutoEnabled(autoEnabled);
      hud.setUploadEnabled(uploadEnabled);
      return hud;
    }

    // --- Setelan dari popup (chrome.storage & pesan) ---
    if (chrome.storage?.local) {
      chrome.storage.local.get([SETTINGS_KEY, UPLOAD_KEY], (res) => {
        if (life.disposed) return;
        if (res?.[SETTINGS_KEY]) applySyncedSettings(res[SETTINGS_KEY]);
        if (typeof res?.[UPLOAD_KEY] === "boolean") {
          uploadEnabled = res[UPLOAD_KEY];
          hud?.setUploadEnabled(uploadEnabled);
        }
      });
      if (chrome.storage.onChanged) {
        const onStorageChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
          const change = changes[SETTINGS_KEY];
          if (area === "local" && change?.newValue) applySyncedSettings(change.newValue);
        };
        chrome.storage.onChanged.addListener(onStorageChanged);
        life.add(() => chrome.storage.onChanged.removeListener(onStorageChanged));
      }
    }

    const openLatihan = createLatihanOpener(life, () => futsalSettings);
    if (chrome.runtime.onMessage) {
      const onMessage = (msg: unknown): void => {
        if (!isOpenLatihanMessage(msg)) return;
        if (msg.settings) applySyncedSettings(msg.settings);
        openLatihan();
      };
      chrome.runtime.onMessage.addListener(onMessage);
      life.add(() => chrome.runtime.onMessage.removeListener(onMessage));
    }
    if (new URLSearchParams(window.location.search).get("futsal_latihan") === "1") openLatihan();

    life.listen<KeyboardEvent>(window, "keydown", (e) => {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;
      if (e.key.toLowerCase() === "f" && lastState?.active) {
        e.preventDefault();
        toggleAuto();
      }
    });

    life.listen<CustomEvent>(window, "ks_futsal_state", (e) => onState(parseFutsalState(e.detail)));

    function onState(state: FutsalEventState): void {
      lastState = state;
      const view = ensureHud();

      if (!state.active) {
        wasMatchActive = false;
        view.setVisible(false);
        if (autoEnabled) setAutoEnabled(false);
        return;
      }

      if (!wasMatchActive) {
        wasMatchActive = true;
        if (futsalSettings.autoStart && mode !== "radar" && !autoEnabled) setAutoEnabled(true);
      }

      view.setVisible(true);
      view.renderState(state);
      const me = findMe(state);

      // Reset statistik jika match baru dimulai ulang
      if (state.fase === "siap" && matchStats.shownAfterMatch) resetMatch();
      recordFrame(recording, state, Date.now());

      if (me && state.bola) {
        const stunned = recordMatchTick(matchStats, state, me, { nowMs: Date.now(), perfNow: performance.now() });
        if (stunned) pushDebugLog("stun", { x: Math.round(me.x * 10) / 10, z: Math.round(me.z * 10) / 10, huyungT: me.huyungT });
      }

      const selesaiModal = document.querySelector('[data-testid="futsal-selesai"], [data-testid="futsal-live-selesai"]');
      if (state.fase === "selesai" || selesaiModal) {
        if (!matchStats.shownAfterMatch) {
          matchStats.shownAfterMatch = true;
          console.log("[FutsalDebug]", formatDebugSummary(matchStats));
          uploadMatchLog();
        }
        view.renderDebug(debugSummaryLines(formatDebugSummary(matchStats)));
      } else if (state.fase === "main" && matchStats.shownAfterMatch) {
        resetMatch();
        recordFrame(recording, state, Date.now());
      }

      view.drawRadar(state);

      if (state.myId < 0) {
        view.setStatus(FUTSAL_TEXT.spectating);
        if (autoEnabled || kickState.active) {
          kickState.active = false;
          sendCmd({ action: "release" });
        }
        return;
      }

      const now = performance.now();
      // Tembakan sudah dilepas tapi bola belum tampak pergi di snapshot: jangan mulai tendangan baru.
      const inFlight = shotInFlight(kickState, state.bola ? state.bola.pemilik : null, state.myId, now);
      const effectiveLindungT = updateBallProtectionTracker(ballProtectionTracker, state, Date.now());
      // Parameter model tembakan yang dikalibrasi dari hasil tembakan laga ini.
      const calib = shotCalibration(matchStats);
      const snapLagSec = clamp((matchStats.lastTickGapMs + matchStats.lastStaleMs - 16) / 1000, 0, 0.14) + 0.03;
      const decision = computeFutsalDecision(state, state.myId, {
        gkReactionSec: calib.gkReactionSec,
        releaseLatencySec: calib.releaseLatencySec,
        tackleSuccessProb: calib.tackleSuccessProb,
        style: mode === "team" ? "team" : "solo",
        prevRole: smoothState.role,
        prevMoveX: smoothState.moveX,
        prevMoveZ: smoothState.moveZ,
        repositionActive: smoothState.repositionActive,
        lastSideSign: smoothState.lastSideSign,
        prevTargetX: smoothState.targetX ?? undefined,
        prevTargetZ: smoothState.targetZ ?? undefined,
        lagMs: matchStats.lastTickGapMs + matchStats.lastStaleMs,
        effectiveLindungT,
        tackleCooldownSec: tackleCooldownSec(kickState, now)
      });
      if (!autoEnabled || mode === "radar") {
        view.setStatus(FUTSAL_TEXT.suggestion(decision.actionLabel));
        return;
      }

      view.setStatus(decision.actionLabel);
      if (state.fase === "main") {
        matchStats.roleCounts[decision.role] = (matchStats.roleCounts[decision.role] || 0) + 1;
      }

      if (decision.role === "idle") {
        if (kickState.active) kickState.active = false;
        idleSmoothState(smoothState);
        matchStats.prevJoyX = null;
        matchStats.prevJoyY = null;
        if (decision.role !== lastLogRole || now - lastLogAt > 500) {
          lastLogRole = decision.role;
          lastLogAt = now;
          pushDebugLog(decision.role, { sisa: state.sisa !== null ? round1(state.sisa) : null });
        }
        sendCmd({ action: "release" });
        return;
      }

      const move = smoothDecisionMove(smoothState, decision);
      const joyMag = decision.kencang ? 1.0 : 0.91;
      const joy = worldDirToJoystick(move.moveX, move.moveZ, state.arahLayar, joyMag);

      if (state.fase === "main" && !kickState.active && !decision.kick && Math.hypot(joy.jx, joy.jy) > 0.2) {
        recordJoystick(matchStats, joy.jx, joy.jy);
      }

      if (decision.role !== lastLogRole || now - lastLogAt > 250 || (decision.kick && !kickState.active && !inFlight && now >= kickState.cooldownUntil)) {
        lastLogRole = decision.role;
        lastLogAt = now;
        pushDebugLog(decision.role, {
          sisa: state.sisa !== null ? round1(state.sisa) : null,
          tickMs: matchStats.lastTickGapMs,
          staleMs: matchStats.lastStaleMs,
          kencang: Boolean(decision.kencang),
          charging: kickState.active ? kickState.role : null,
          kick: decision.kick,
          goalProb: decision.goalProb ?? null,
          chargeMs: decision.chargeMs || 0,
          shotType: decision.shotType || null,
          distToGoal: decision.distToGoal ?? null,
          me: me
            ? {
                x: round2(me.x),
                z: round2(me.z),
                vx: round2(me.vx),
                vz: round2(me.vz),
                speed: round2(Math.hypot(me.vx || 0, me.vz || 0)),
                stam: Math.round((me.stamina ?? 1) * 100),
                huyungT: round2(me.huyungT),
                jedaRebut: round2(me.jedaRebut)
              }
            : null,
          bola: state.bola
            ? {
                x: round2(state.bola.x),
                z: round2(state.bola.z),
                vx: round2(state.bola.vx),
                vz: round2(state.bola.vz),
                pemilik: state.bola.pemilik,
                lindungT: round2(state.bola.lindungT)
              }
            : null,
          target: { x: round2(decision.targetX), z: round2(decision.targetZ) },
          joy: { jx: joy.jx, jy: joy.jy }
        });
      }

      // Kelola fase tahan & lepas tendangan/operan (kunci arah bidikan selama charge)
      if (kickState.active) {
        const bola = state.bola;
        if (kickState.role === "shoot" && me && bola) {
          // Bola direbut di tengah charge: lepas tombol, jangan menendang angin.
          if (bola.pemilik >= 0 && bola.pemilik !== me.id) {
            noteChargeAbort(matchStats);
            pushDebugLog("charge_abort", { sisa: state.sisa !== null ? round1(state.sisa) : null, owner: bola.pemilik });
            sendCmd(abortKick(kickState, now));
            return;
          }
          // Bidik ulang dari posisi bola & kiper terbaru (power terkunci; arah dibaca game saat lepas).
          if (bola.pemilik === me.id && matchStats.lastStaleMs < 120) {
            const re = reaimShot(state, me, bola, kickState.holdSec, kickRemainingSec(kickState, now), kickState.targetZ ?? 0, {
              lagSec: snapLagSec,
              gkReactionSec: calib.gkReactionSec,
              releaseLatencySec: calib.releaseLatencySec,
              tackleSuccessProb: calib.tackleSuccessProb
            });
            if (re) {
              kickState.targetZ = re.targetZ;
              noteShotReaim(matchStats, re.targetZ, re.goalProb);
            }
          }
          // Joystick dibaca game saat bola lepas (sisa tahan + jeda kirim): bidik dari posisi bola saat itu.
          const lead = kickRemainingSec(kickState, now) + calib.releaseLatencySec;
          const aimBall = { x: bola.x + (me.vx || 0) * lead, z: bola.z + (me.vz || 0) * lead };
          sendKickStep(stepActiveKick(kickState, aimBall, state.arahLayar, now));
          return;
        }
        sendKickStep(stepActiveKick(kickState, bola, state.arahLayar, now));
        return;
      }

      const needsBall = decision.role === "shoot" || decision.role === "pass";
      if (decision.kick && now >= kickState.cooldownUntil && needsBall && inFlight) {
        noteKickSkipped(matchStats, "in_flight");
      } else if (decision.kick && now >= kickState.cooldownUntil && needsBall && state.bola?.pemilik !== state.myId) {
        noteKickSkipped(matchStats, "no_ball");
      } else if (decision.kick && now >= kickState.cooldownUntil && needsBall && matchStats.lastStaleMs >= 120) {
        // Snapshot macet: keputusan dari data basi, tunggu data segar.
        noteKickSkipped(matchStats, "stale");
      } else if (decision.kick && now >= kickState.cooldownUntil) {
        let model: ShotModelContext | undefined;
        const plan = decision.shotPlan;
        if (decision.role === "shoot" && plan && me && state.bola) {
          const ball = state.bola;
          const kpAt = (reactionSec: number): number => {
            const e = evaluateShotAt(state, me, ball, plan.holdSec, plan.targetZ, {
              lagSec: snapLagSec, gkReactionSec: reactionSec, releaseLatencySec: calib.releaseLatencySec,
              tackleSuccessProb: calib.tackleSuccessProb
            });
            return e ? e.keeperProb : plan.keeperProb;
          };
          model = {
            gkReactionSec: calib.gkReactionSec,
            tackleSuccessProb: calib.tackleSuccessProb,
            releaseLatencySec: calib.releaseLatencySec,
            kpByLevel: {
              sulit: kpAt(GK_REACTION_LEVELS.sulit),
              sedang: kpAt(GK_REACTION_LEVELS.sedang),
              mudah: kpAt(GK_REACTION_LEVELS.mudah)
            }
          };
        }
        recordKick(matchStats, state, me, {
          role: decision.role,
          distToGoal: decision.distToGoal,
          shotType: decision.shotType,
          chargeMs: decision.chargeMs,
          targetZ: decision.targetZ,
          goalProb: decision.goalProb,
          plan: decision.shotPlan,
          model,
          jx: joy.jx,
          jy: joy.jy
        }, Date.now());
        sendCmd(beginKick(kickState, decision, joy, now));
        return;
      }

      if (decision.role === "juke" && matchStats.totalTicks % 15 === 0) matchStats.jukes++;

      sendCmd({ action: "input", jx: joy.jx, jy: joy.jy, kencang: Boolean(decision.kencang), tendang: false, jenis: null });
    }

    // stop(): lepaskan joystick bila auto sedang memegangnya (HUD & listener dilepas lifecycle).
    life.add(() => {
      if (autoEnabled || kickState.active) sendCmd({ action: "release" });
    });
  });
}
