// KampungSebelah - Asisten & Radar Sniper Airsoft Content Script (v2.0.0)
// HUD informasi & radar/sniper 3D untuk /airsoft:
// sisa waktu tiket, keadaan lapangan, ronde/skor/peluru, pengingat, riwayat,
// serta Radar Lawan/Sasaran, cek LOS rintangan, ESP 2D, Chams 3D, Auto-Bidik, & Auto-Tembak.
//
// Modul ini tidak melakukan pembelian tiket, pembuatan token WS, atau pembayaran QRIS.
import { watchGameContext } from "../../shared/game-context.ts";
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
import { registerDeferredActivity } from "../../shared/workspace/deferred.ts";
import { workspaceHost, type WorkspaceHost } from "../../shared/workspace/host.ts";
import { trackRunState } from "../../shared/run-state.ts";
import {
  decideAirsoftCombat,
  isAirsoftPath,
  matchOutcome,
  parseAirsoftConfig,
  parseAirsoftHistory,
  parseAirsoftSnapshot3d,
  readSnapshot,
  recordMatch,
  serverClockOffset,
  summarizeLoket,
  ticketAlertDue,
  type AirsoftDomSnapshot,
  type AirsoftMatchEntry,
  type AirsoftSnapshot3d,
  type DocumentLike
} from "./engine.ts";
import { MESSAGE } from "../../shared/ui-text.ts";
import { AIRSOFT_TEXT, createAirsoftHud, mountAirsoftWorkspaceView, type AirsoftHudController, type AirsoftHudHandlers } from "./hud.ts";

const SETTINGS_KEY = "ks_airsoft_helper_v1";
const HISTORY_KEY = "ks_airsoft_history_v1";
const VISIBLE_KEY = "ks_airsoft_hud_visible";
const LOKET_POLL_MS = 60000;
/** C-01: penyegaran loket saat tampilan workspace dibuka paling cepat sekali per 15 dtk (gagal = boleh langsung lagi). */
export const SHOW_REFRESH_MIN_MS = 15000;

export interface AirsoftStartOptions {
  /** "workspace" (bawaan) atau "legacy" (panel lama + kunci visibilitas; hanya dipakai tes perilaku mesin). */
  presentation?: "workspace" | "legacy";
  host?: WorkspaceHost;
}

/** Presentasi yang dipakai mesin: panel lama atau tampilan workspace yang sedang terpasang. */
type AirsoftPresenter = Pick<AirsoftHudController, "render" | "renderRadar" | "setDisplay">;

const isObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === "object";

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
/** Adapter DOM bertipe untuk pembaca snapshot murni di engine.ts. */
const pageDocument: DocumentLike = { querySelector: (sel) => document.querySelector(sel) };

export function start(options: AirsoftStartOptions = {}): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }
  const presentation = options.presentation ?? "workspace";

  return startFeature((life) => {
    // Workspace (R6.2C): Airsoft terdaftar di semua rute; ketersediaan = rute /airsoft (Follow game).
    const ws = presentation === "workspace"
      ? registerDeferredActivity(options.host ?? workspaceHost, life, {
          id: "airsoft", label: "Airsoft", icon: "airsoft", followsContext: true, runBadge: "shell", notice: AIRSOFT_TEXT.unavailable
        })
      : null;

    let savedCfgRaw: unknown = null;
    try {
      savedCfgRaw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    } catch { /* storage rusak */ }
    const cfg = parseAirsoftConfig(savedCfgRaw);

    // Status eksekusi untuk popup (R6.0, AIR-X01/XC-01), terlepas dari visibilitas panel: Auto-aim menyala di
    // /airsoft = keputusan tempur dievaluasi per snapshot (running; tidak berarti sedang membidik target). Di luar
    // /airsoft tidak ada snapshot dan Auto-aim tidak bisa bertindak (tidak membawa pemain ke arena), jadi statusnya
    // ready, bukan waiting rekaan: Airsoft tidak tampil aktif di halaman lain. Auto-shoot hanya bertindak bersama
    // Auto-aim (engine.ts); Auto-reload menyala bawaan dan tidak dilaporkan sebagai run.
    const reportRun = trackRunState(life, "airsoft");
    function reportAirsoftRun(): void {
      reportRun(cfg.autoAim && isAirsoftPath(location.pathname) ? "running" : "ready");
    }
    reportAirsoftRun();

    let savedHistRaw: unknown = null;
    try {
      savedHistRaw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    } catch { /* storage rusak */ }
    let history: AirsoftMatchEntry[] = parseAirsoftHistory(savedHistRaw);

    let hud: AirsoftPresenter | null = null;
    let visible = false;
    let loket: Record<string, unknown> | null = null;
    let loketErr: string | null = null;
    let clockOffset = 0;
    let lastPoll = 0;
    let warnedTicketId: unknown = null;
    let lastTicketId: unknown = null;
    let lastMyTeam: 0 | 1 | null = null;
    let lastAkhirKey: string | null = null;
    let lastMulai: number | null = null;
    let baseTitle: string | null = null;
    let stopTitleTimer: (() => void) | null = null;
    let injectorLoaded = false;
    let snap3d: AirsoftSnapshot3d | null = null;
    let lastAimSent: number | null = null;
    let lastShootSent = false;

    function sendCmd(detail: Record<string, unknown>): void {
      window.dispatchEvent(new CustomEvent("ks_airsoft_cmd", { detail }));
    }

    // airsoft/page.ts sudah dimuat manifest di dunia halaman sejak document_start; cukup kirim
    // setelan visual sekali saat pertama kali masuk /airsoft.
    function ensureInjected(): void {
      if (injectorLoaded || !isAirsoftPath(location.pathname)) return;
      injectorLoaded = true;
      sendCmd({ action: "setVisual", esp2d: cfg.esp2d, chams3d: cfg.chams3d });
    }

    function saveCfg(): void {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch { /* storage penuh */ }
    }

    function saveHistory(): void {
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch { /* storage penuh */ }
    }

    function beep(): void {
      if (!cfg.beep) return;
      try {
        // minimum_chrome_version 120: AudioContext tanpa prefiks selalu ada.
        if (typeof AudioContext !== "function") return;
        const ctx = new AudioContext();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.value = 0.08;
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
        osc.onended = () => ctx.close().catch(() => {});
      } catch { /* AudioContext diblokir */ }
    }

    function clearTitleAlert(): void {
      if (stopTitleTimer) {
        stopTitleTimer();
        stopTitleTimer = null;
      }
      if (baseTitle != null) {
        document.title = baseTitle;
        baseTitle = null;
      }
    }

    function alertUser(msg: string): void {
      beep();
      if (document.visibilityState !== "hidden" || life.disposed) return;
      if (baseTitle == null) baseTitle = document.title;
      if (stopTitleTimer) stopTitleTimer();
      let on = false;
      stopTitleTimer = life.interval(() => {
        on = !on;
        document.title = on ? msg : (baseTitle ?? "");
      }, 1000);
    }

    life.listen(document, "visibilitychange", () => {
      if (document.visibilityState === "visible") {
        clearTitleAlert();
      }
    });
    life.add(clearTitleAlert);

    async function pollLoket(force = false): Promise<void> {
      if (life.disposed) return;
      if (!force && (!cfg.pollLoket || Date.now() - lastPoll < LOKET_POLL_MS)) return;
      lastPoll = Date.now();
      try {
        const res = await fetch("/api/airsoft", { credentials: "same-origin", cache: "no-store" });
        const data: unknown = await res.json().catch(() => null);
        if (life.disposed) return;
        if (!res.ok) {
          // Pesan error dari server = konten game (ditampilkan apa adanya); kode HTTP hanya ke console.
          const serverMsg = isObject(data) && isObject(data.error) && typeof data.error.message === "string"
            ? data.error.message
            : null;
          console.warn(`[Airsoft] Loket fetch failed: HTTP ${res.status}`, serverMsg ?? "");
          loketErr = res.status === 401
            ? MESSAGE.signInRequired
            : serverMsg ? AIRSOFT_TEXT.loketServerError(serverMsg) : AIRSOFT_TEXT.loketLoadFailed;
          return;
        }
        if (isObject(data)) {
          loket = data;
          clockOffset = serverClockOffset(data.serverTime, Date.now());
        }
        loketErr = null;
      } catch (e) {
        if (!life.disposed) {
          console.warn("[Airsoft] Loket fetch failed:", e);
          loketErr = AIRSOFT_TEXT.loketLoadFailed;
        }
      }
    }

    function renderHud(snap?: AirsoftDomSnapshot | null): void {
      if (!hud) return;
      const currentSnap = snap ?? readSnapshot(pageDocument);
      hud.render(loket, loketErr, clockOffset, currentSnap, history, snap3d, cfg);
    }

    const handlers: AirsoftHudHandlers = {
      onVisualChange(esp2d, chams3d) {
        cfg.esp2d = esp2d;
        cfg.chams3d = chams3d;
        saveCfg();
        sendCmd({ action: "setVisual", esp2d, chams3d });
      },
      onAutoAimChange(enabled) {
        cfg.autoAim = enabled;
        saveCfg();
        reportAirsoftRun();
        if (!cfg.autoAim) {
          lastAimSent = null;
          lastShootSent = false;
          sendCmd({ action: "stopAim" });
        }
      },
      onAutoShootChange(enabled) {
        cfg.autoShoot = enabled;
        saveCfg();
        if (!cfg.autoShoot && lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
      },
      onAutoReloadChange(enabled) {
        cfg.autoReload = enabled;
        saveCfg();
      },
      onZonaChange(zona) {
        cfg.aimZona = zona;
        saveCfg();
      },
      onPollChange(enabled) {
        cfg.pollLoket = enabled;
        saveCfg();
      },
      onNotifyStartChange(enabled) {
        cfg.notifyStart = enabled;
        saveCfg();
      },
      onBeepChange(enabled) {
        cfg.beep = enabled;
        saveCfg();
      },
      onWarnMinutesChange(minutes) {
        cfg.warnMinutes = minutes;
        saveCfg();
      },
      onRefresh() {
        void pollLoket(true).then(() => renderHud());
      },
      historyIdentity() {
        return { count: history.length, key: `${history.length}:${history[0]?.t ?? 0}` };
      },
      onResetHistory() {
        // Dipanggil hanya setelah armed confirm di HUD (tekan kedua dalam jendela waktu).
        history = [];
        saveHistory();
        renderHud();
      },
      onClose() {
        setVisible(false);
        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.set({ [VISIBLE_KEY]: false });
        }
      }
    };

    function mountHud(): void {
      if (hud || life.disposed || ws) return;
      hud = createAirsoftHud(cfg, handlers, life);
    }

    /** Kontrol hanya tampil di /airsoft; di luar rute Auto-aim tidak bertindak, jadi cukup pemberitahuan. */
    const controlsShown = (): boolean => isAirsoftPath(location.pathname);
    let lastShowRefreshAt = 0;

    /** Tampilan workspace (R6.2C): satu presentasi; membuka tampilan = panel lama "terlihat". */
    function mountView(container: HTMLElement, viewLife: Lifecycle): void {
      const view = mountAirsoftWorkspaceView(container, cfg, handlers, viewLife);
      const presenter: AirsoftPresenter = {
        render: view.render,
        renderRadar: view.renderRadar,
        setDisplay: () => view.setControls(controlsShown())
      };
      hud = presenter;
      visible = true;
      viewLife.add(() => {
        if (hud !== presenter) return;
        hud = null;
        visible = false;
      });
      view.setControls(controlsShown());
      renderHud();
      if (!controlsShown()) return;
      const now = Date.now();
      if (now - lastShowRefreshAt < SHOW_REFRESH_MIN_MS) return;
      lastShowRefreshAt = now;
      void pollLoket(true).then(() => {
        if (loketErr) lastShowRefreshAt = 0;
        renderHud();
      });
    }

    function handle3dSnapshot(rawDetail: unknown): void {
      snap3d = parseAirsoftSnapshot3d(rawDetail);
      if (!isAirsoftPath(location.pathname)) return;
      const decision = decideAirsoftCombat(snap3d, cfg);

      if (decision.action === "reload") {
        if (lastAimSent !== null) {
          lastAimSent = null;
          sendCmd({ action: "stopAim" });
        }
        if (lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
        sendCmd({ action: "reload" });
      } else if (decision.action === "aim_shoot") {
        lastAimSent = decision.target.id;
        sendCmd({ action: "aim", targetId: decision.target.id, zona: decision.zona });
        if (!lastShootSent) {
          lastShootSent = true;
          sendCmd({ action: "shoot", value: true });
        }
      } else if (decision.action === "aim") {
        lastAimSent = decision.target.id;
        sendCmd({ action: "aim", targetId: decision.target.id, zona: decision.zona });
        if (lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
      } else {
        if (lastAimSent !== null) {
          lastAimSent = null;
          sendCmd({ action: "stopAim" });
        }
        if (lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
      }
      hud?.renderRadar(snap3d, cfg);
    }

    function tick(): void {
      if (life.disposed) return;
      const onPage = isAirsoftPath(location.pathname);
      if (!onPage) return;
      ensureInjected();
      const snap = readSnapshot(pageDocument);
      if (snap) {
        if (snap.myTeam != null) lastMyTeam = snap.myTeam;
        if (
          cfg.notifyStart &&
          snap.mulaiDetik != null &&
          snap.mulaiDetik > 0 &&
          snap.mulaiDetik <= 10 &&
          (lastMulai == null || lastMulai > 10)
        ) {
          alertUser(AIRSOFT_TEXT.matchStartingAlert);
        }
        lastMulai = snap.mulaiDetik;
        if (snap.akhir) {
          const key = `${snap.akhir.mng}|${snap.akhir.sk ? snap.akhir.sk.join(":") : ""}`;
          if (key !== lastAkhirKey) {
            lastAkhirKey = key;
            const next = recordMatch(history, {
              t: Date.now(),
              mng: snap.akhir.mng,
              sk: snap.akhir.sk,
              tim: lastMyTeam,
              hasil: matchOutcome(snap.akhir.mng, lastMyTeam)
            });
            if (next[0] !== history[0]) {
              history = next;
              saveHistory();
            }
          }
        } else {
          lastAkhirKey = null;
        }
      }
      if (visible || cfg.warnMinutes > 0) void pollLoket(false);
      const sum = summarizeLoket(loket, Date.now(), clockOffset);
      const tiket = loket && isObject(loket.tiket) ? loket.tiket : null;
      const ticketId = tiket?.id ?? null;
      if (ticketId !== lastTicketId) {
        lastTicketId = ticketId;
        warnedTicketId = null;
      }
      if (sum && ticketId && ticketAlertDue(sum.tiketSisaMs, cfg.warnMinutes, warnedTicketId === ticketId)) {
        warnedTicketId = ticketId;
        alertUser(AIRSOFT_TEXT.ticketExpiringAlert(sum.tiketSisaMenit));
      }
      renderHud(snap);
    }

    function setVisible(v: boolean): void {
      visible = Boolean(v);
      if (!hud) mountHud();
      if (!hud) return;
      hud.setDisplay(visible && isAirsoftPath(location.pathname));
      if (visible) void pollLoket(true).then(() => renderHud());
    }

    function boot(): void {
      if (life.disposed) return;
      mountHud();
      ensureInjected();
      life.listen<CustomEvent>(window, "ks_airsoft_state", (e) => handle3dSnapshot(e.detail));

      if (ws) {
        // Workspace (R6.2C): tanpa panel lama dan tanpa kunci visibilitas; tampilan dipasang saat dibuka.
        life.add(ws.attach(mountView));
      } else if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get([VISIBLE_KEY], (res) => {
          if (life.disposed) return;
          setVisible(res?.[VISIBLE_KEY] !== false);
        });
        if (chrome.storage?.onChanged) {
          const onStorageChanged = (
            changes: Record<string, chrome.storage.StorageChange>,
            area: string
          ): void => {
            if (area === "local" && changes[VISIBLE_KEY]) {
              setVisible(changes[VISIBLE_KEY].newValue !== false);
            }
          };
          chrome.storage.onChanged.addListener(onStorageChanged);
          life.add(() => chrome.storage.onChanged.removeListener(onStorageChanged));
        }
      } else {
        setVisible(true);
      }

      // SPA Next.js: rute bisa berubah tanpa reload, jadi tampil/sembunyi mengikuti path. R6.0: event
      // konteks game menampilkan/menyembunyikan seketika; tick 1 dtk hanya hidup di /airsoft (dulu di
      // semua rute, langsung kembali di luar /airsoft).
      let stopTick: (() => void) | null = null;
      const syncAirsoftRoute = (): void => {
        const on = isAirsoftPath(location.pathname);
        reportAirsoftRun();
        ws?.setAvailable(on);
        hud?.setDisplay(visible && on);
        if (on && !stopTick) {
          stopTick = life.interval(() => {
            hud?.setDisplay(visible && isAirsoftPath(location.pathname));
            tick();
          }, 1000);
        } else if (!on && stopTick) {
          stopTick();
          stopTick = null;
        }
      };
      watchGameContext(life, syncAirsoftRoute);
      syncAirsoftRoute();
    }

    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", boot);
    } else {
      boot();
    }

    life.add(() => {
      if (lastAimSent !== null) {
        lastAimSent = null;
        sendCmd({ action: "stopAim" });
      }
      if (lastShootSent) {
        lastShootSent = false;
        sendCmd({ action: "shoot", value: false });
      }
      hud = null;
    });
  });
}
