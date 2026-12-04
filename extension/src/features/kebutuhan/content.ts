// KampungSebelah - Auto-Kebutuhan Pro Content Script (v1.0.0)
// Otomatisasi Kebutuhan Karakter (Makan, Kesehatan, Fisik, Rekreasi, Kebersihan, WC, Penampilan, Rumah)
// dan Kebutuhan Ojol (Bensin/SPBU, Kondisi Mesin/Bengkel, Kuota HP/Konter).
// Logika murni di engine.ts, eksekutor API di actions.ts, HUD di hud.ts; modul ini orkestrasi runtime.
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
import { formatDuration } from "../../shared/format.ts";
import { logEntry, type LogEntry, type Tone } from "../../shared/hud-shell.ts";
import { trackRunState } from "../../shared/run-state.ts";
import { MESSAGE, type ExecutionState } from "../../shared/ui-text.ts";
import { fulfillCharacterNeed, fulfillOjolNeed, type ApiResult, type KebutuhanDeps } from "./actions.ts";
import {
  clampCharThreshold,
  evaluateAllKebutuhan,
  isOjolNeed,
  parseKebutuhanConfig,
  parseKebutuhanResponse,
  parseOjolBarsResponse,
  type NeedValues,
  type OjolBars,
  type ParsedCharacter,
  type ParsedOjol
} from "./engine.ts";
import { createKebutuhanHud, type KebutuhanHudController } from "./hud.ts";

const CONFIG_STORAGE_KEY = "ks_kebutuhan_config";
const HUD_VISIBLE_KEY = "ks_kebutuhan_hud_visible";
const POLL_INTERVAL_MS = 15000;

/** Teks status/log Kebutuhan (CONTENT-GUIDELINES §3). `name` = label NEED_META (istilah game). */
export const KEBUTUHAN_STATUS = {
  asleep: "Character is asleep. Waiting until they wake up.",
  allGood: "All needs are above their thresholds.",
  refilling: (name: string, current: number): string => `Refilling ${name} (${current}%)…`,
  refillLog: (name: string, current: number, threshold: number): string =>
    `${name} is at ${current}% (threshold ${threshold}%). Refilling…`,
  refilled: (name: string): string => `${name} refilled`,
  refilledLog: (name: string, detail: string): string => `${name} refilled: ${detail}`,
  failed: (name: string, error: string): string => `${name}: ${error}`,
  cycleError: "Couldn't check needs. Try again.",
  started: `Started. Checking needs every ${formatDuration(POLL_INTERVAL_MS)}.`,
  stopped: "Stopped."
} as const;

/** Status eksekusi Kebutuhan: menunggu saat karakter tidur. */
export function kebutuhanRunState(enabled: boolean, asleep: boolean): ExecutionState {
  if (!enabled) return "ready";
  return asleep ? "waiting" : "running";
}

/** Halaman tempat Auto-Kebutuhan aktif (bukan halaman minigame berat). */
export function isKebutuhanPage(pathname: string): boolean {
  return !pathname.startsWith("/diving") && !pathname.startsWith("/mancing") && !pathname.startsWith("/berburu");
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

function makeRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function createDeps(life: Lifecycle): KebutuhanDeps {
  return {
    async get(url: string): Promise<ApiResult> {
      const res = await fetch(url, { credentials: "same-origin" });
      return { ok: res.ok, status: res.status, data: await readJson(res) };
    },
    async post(url: string, body: Record<string, unknown>): Promise<ApiResult> {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body)
      });
      return { ok: res.ok, status: res.status, data: await readJson(res) };
    },
    sleep: (ms) => new Promise<void>((resolve) => { life.timeout(resolve, ms); }),
    requestId: makeRequestId
  };
}

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  console.log("[AutoKebutuhan] Content script v1.0.0 loaded");
  if (!isKebutuhanPage(window.location.pathname)) return () => {};

  return startFeature((life) => {
    const reportRun = trackRunState(life, "kebutuhan");
    const deps = createDeps(life);

    let savedRaw: unknown = null;
    try {
      savedRaw = JSON.parse(localStorage.getItem(CONFIG_STORAGE_KEY) || "null");
    } catch { /* storage rusak: pakai default */ }
    const kebConfig = parseKebutuhanConfig(savedRaw);

    let needs: NeedValues = {};
    let ojolBars: OjolBars = { bensin: null, kendaraan: null, kuota: null };
    let vehicle = "motor";
    let statusMessage: string = MESSAGE.readyPressStart;
    let statusTone: Tone | undefined;
    let asleep = false;
    const logs: LogEntry[] = [];
    let isProcessing = false;
    let hud: KebutuhanHudController | null = null;

    function saveSettings(): void {
      try {
        localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(kebConfig));
      } catch { /* storage penuh/diblokir */ }
    }

    function updateHUDView(): void {
      const runState = kebutuhanRunState(kebConfig.enabled, asleep);
      reportRun(runState);
      hud?.update({ config: kebConfig, runState, statusMessage, statusTone, needs, ojolBars });
    }

    function addLog(msg: string, tone?: Tone): void {
      logs.unshift(logEntry(msg, tone));
      if (logs.length > 20) logs.pop();
      hud?.renderLogs(logs);
    }

    function setStatus(msg: string, tone?: Tone): void {
      statusMessage = msg;
      statusTone = tone;
    }

    async function refreshStatus(): Promise<{ charData: ParsedCharacter | null; ojolData: ParsedOjol | null }> {
      const [kebRes, ojolRes] = await Promise.all([deps.get("/api/kebutuhan"), deps.get("/api/ojol")]);
      const charData = kebRes.ok ? parseKebutuhanResponse(kebRes.data) : null;
      const ojolData = ojolRes.ok ? parseOjolBarsResponse(ojolRes.data) : null;
      if (life.disposed) return { charData, ojolData };
      if (charData) {
        needs = charData.needs;
        asleep = charData.asleep;
      }
      if (ojolData) {
        ojolBars = ojolData.bars;
        vehicle = ojolData.vehicle;
      }
      updateHUDView();
      return { charData, ojolData };
    }

    async function runNeedCycle(forceRun: boolean): Promise<void> {
      if (isProcessing || life.disposed) return;
      if (!forceRun && !kebConfig.enabled) return;

      isProcessing = true;
      try {
        const { charData, ojolData } = await refreshStatus();
        if (life.disposed) return;
        if (charData?.asleep) {
          setStatus(KEBUTUHAN_STATUS.asleep, "wait");
          return;
        }

        const target = evaluateAllKebutuhan(charData, ojolData, kebConfig)[0];
        if (!target) {
          setStatus(KEBUTUHAN_STATUS.allGood, "ok");
          return;
        }

        setStatus(KEBUTUHAN_STATUS.refilling(target.name, target.current));
        addLog(KEBUTUHAN_STATUS.refillLog(target.name, target.current, target.threshold));
        updateHUDView();

        const resource = target.resource;
        const result = isOjolNeed(resource)
          ? await fulfillOjolNeed(deps, resource, vehicle)
          : await fulfillCharacterNeed(deps, resource, target.current, charData, kebConfig);
        if (life.disposed) return;

        if (result.success) {
          addLog(KEBUTUHAN_STATUS.refilledLog(target.name, result.detail), "ok");
          setStatus(KEBUTUHAN_STATUS.refilled(target.name), "ok");
          await refreshStatus();
        } else {
          addLog(KEBUTUHAN_STATUS.failed(target.name, result.error), "warn");
          setStatus(KEBUTUHAN_STATUS.failed(target.name, result.error), "warn");
        }
      } catch (err) {
        console.warn("[AutoKebutuhan] need cycle failed:", err);
        addLog(KEBUTUHAN_STATUS.cycleError, "fail");
        setStatus(KEBUTUHAN_STATUS.cycleError, "fail");
      } finally {
        isProcessing = false;
        updateHUDView();
      }
    }

    function applyVisibility(visible: boolean): void {
      hud?.setVisible(visible);
      if (visible) void refreshStatus().catch(() => {});
    }

    function init(): void {
      if (life.disposed) return;
      hud = createKebutuhanHud(
        kebConfig,
        {
          onToggleNeed(key, enabled) {
            kebConfig.enabledNeeds[key] = enabled;
            saveSettings();
          },
          onThresholdInput(raw) {
            const v = clampCharThreshold(raw);
            kebConfig.defaultCharThreshold = v;
            saveSettings();
            updateHUDView();
            return v;
          },
          onStartStop() {
            kebConfig.enabled = !kebConfig.enabled;
            saveSettings();
            addLog(kebConfig.enabled ? KEBUTUHAN_STATUS.started : KEBUTUHAN_STATUS.stopped, "info");
            if (!kebConfig.enabled) setStatus(MESSAGE.readyPressStart);
            updateHUDView();
            if (kebConfig.enabled) void runNeedCycle(true);
          },
          onRunNow() {
            void runNeedCycle(true);
          },
          onClose() {
            applyVisibility(false);
            if (typeof chrome !== "undefined" && chrome.storage?.local) {
              chrome.storage.local.set({ [HUD_VISIBLE_KEY]: false });
            }
          }
        },
        life
      );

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
      updateHUDView();

      life.interval(() => {
        if (kebConfig.enabled) void runNeedCycle(false);
      }, POLL_INTERVAL_MS);
    }

    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", init);
    } else {
      init();
    }
  });
}
