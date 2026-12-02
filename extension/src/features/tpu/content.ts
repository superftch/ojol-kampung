// KampungSebelah - TPU & Pusaka Mbah Rukmi Radar (v1.1.0)
// Fitur: HUD Radar 12 Perabot Rumah Mbah Rukmi, Live Tracker Jam Angker (23.00-03.00 WIB),
// Transparansi Probabilitas Pusaka Server (1:200), Full Auto-Geledah Rute Optimal (Mode Kilat / Jalan)
// Data, rute, dan pathfinder murni di engine.ts; HUD di hud.ts. File ini orkestrasi runtime.
// Posisi live datang dari game-bridge/page.ts (ks_tpu_data_update); stick & teleport dikirim balik
// lewat ks_tpu_set_stick / ks_tpu_teleport.
import { startFeature } from "../../shared/lifecycle.ts";
import {
  BENDA_TPU, calculateStick, checkJamAngker, createWaypointNavigator, distanceToBox, evaluateStuck, findBenda, nearestBenda,
  nextTargetId, parseTpuPosition
} from "./engine.ts";
import { createTpuHud, type TpuHud, type TpuMode } from "./hud.ts";

const MODE_KEY = "ks_tpu_mode";
const TPU_SELECTOR = '[data-testid="jelajah-tpu"], [data-testid="tpu-panel"]';

type TpuPhase = "IDLE" | "NAVIGATING" | "SEARCHING" | "DONE";

interface TpuState {
  autoGeledah: boolean;
  /** "kilat" (teleport instant ke target) atau "jalan" (navigasi waypoint) */
  mode: TpuMode;
  playerX: number;
  playerY: number;
  playerYaw: number;
  sudahDigeledah: Set<string>;
  currentTargetId: string | null;
  phase: TpuPhase;
  lastActionTime: number;
  stuckCheckTime: number;
  lastPos: { x: number; y: number };
  logs: string[];
}

function readStoredMode(): TpuMode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === "jalan" ? "jalan" : "kilat";
  } catch {
    return "kilat";
  }
}

// Dispatch Stick Navigation ke 3D Controller
function sendStick(turn: number, forward: number): void {
  window.dispatchEvent(new CustomEvent("ks_tpu_set_stick", { detail: { turn, forward } }));
}

// Dispatch Teleport ke 3D Controller
function teleportTo(x: number, y: number, h: number | null = null): void {
  window.dispatchEvent(new CustomEvent("ks_tpu_teleport", { detail: { x, y, h } }));
}

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  console.log("[TpuRadar] Modul TPU & Pusaka Mbah Rukmi Radar v1.1.0 loaded");

  return startFeature((life) => {
    const tpuState: TpuState = {
      autoGeledah: false,
      mode: readStoredMode(),
      playerX: 0,
      playerY: 0,
      playerYaw: 0,
      sudahDigeledah: new Set(),
      currentTargetId: null,
      phase: "IDLE",
      lastActionTime: 0,
      stuckCheckTime: 0,
      lastPos: { x: 0, y: 0 },
      logs: []
    };
    const waypoints = createWaypointNavigator();
    let hud: TpuHud | null = null;

    const inTpu = (): boolean => document.querySelector(TPU_SELECTOR) !== null;

    function stopNavigation(): void {
      waypoints.reset();
      sendStick(0, 0);
    }

    function addLog(msg: string): void {
      const time = new Date().toLocaleTimeString("id-ID", { hour12: false });
      tpuState.logs.unshift(`[${time}] ${msg}`);
      if (tpuState.logs.length > 8) tpuState.logs.pop();
      hud?.renderLogs(tpuState.logs);
    }

    function updateTpuHud(): void {
      if (!hud) return;
      if (!inTpu()) {
        hud.setVisible(false);
        return;
      }
      hud.setVisible(true);
      hud.render({
        jam: checkJamAngker(),
        sisaCount: BENDA_TPU.length - tpuState.sudahDigeledah.size,
        autoGeledah: tpuState.autoGeledah,
        mode: tpuState.mode,
        terdekat: nearestBenda(tpuState.playerX, tpuState.playerY, tpuState.sudahDigeledah),
        sudah: tpuState.sudahDigeledah,
        currentTargetId: tpuState.currentTargetId
      });
    }

    function initTpuHud(): void {
      if (hud || life.disposed) return;
      hud = createTpuHud({
        onToggleAuto() {
          tpuState.autoGeledah = !tpuState.autoGeledah;
          if (tpuState.autoGeledah) {
            tpuState.phase = "IDLE";
            tpuState.currentTargetId = null;
            tpuState.stuckCheckTime = Date.now();
            tpuState.lastPos = { x: tpuState.playerX, y: tpuState.playerY };
            addLog(`▶ Auto-geledah dimulai (Mode: ${tpuState.mode.toUpperCase()})`);
          } else {
            stopNavigation();
            addLog("⏹ Auto-geledah dihentikan manual");
          }
          updateTpuHud();
        },
        onToggleMode() {
          tpuState.mode = tpuState.mode === "kilat" ? "jalan" : "kilat";
          try {
            localStorage.setItem(MODE_KEY, tpuState.mode);
          } catch { /* storage diblokir */ }
          addLog(`Switched mode ke: ${tpuState.mode === "kilat" ? "⚡ KILAT (Instant Warp)" : "🚶 JALAN (Navigasi Alami)"}`);
          updateTpuHud();
        },
        onReset() {
          tpuState.sudahDigeledah.clear();
          tpuState.currentTargetId = null;
          tpuState.phase = "IDLE";
          addLog("🔄 Status 12 benda di-reset");
          updateTpuHud();
        }
      }, life);
      hud.renderLogs(tpuState.logs);
      updateTpuHud();
    }

    // Listener data posisi live dari game-bridge/page.ts
    life.listen<CustomEvent>(window, "ks_tpu_data_update", (e) => {
      const pos = parseTpuPosition(e.detail);
      if (!pos) return;
      tpuState.playerX = pos.x;
      tpuState.playerY = pos.y;
      tpuState.playerYaw = pos.yaw;
      updateTpuHud();
    });

    // Engine Auto-Geledah Loop
    life.interval(() => tick(Date.now()), 100);

    function tick(now: number): void {
      // Sync apakah TPU sedang terbuka
      if (!inTpu()) {
        if (tpuState.autoGeledah) {
          tpuState.autoGeledah = false;
          stopNavigation();
        }
        updateTpuHud();
        return;
      }

      // Deteksi jika benda saat ini sudah digeledah menurut tanda game
      if (document.querySelector('[data-testid="tpu-sudah"]') && tpuState.currentTargetId) {
        tpuState.sudahDigeledah.add(tpuState.currentTargetId);
      }

      // Periksa jika hasil geledah sedang terbuka ([data-testid="tpu-hasil-cari"])
      const hasilModal = document.querySelector<HTMLElement>('[data-testid="tpu-hasil-cari"]');
      if (hasilModal) {
        const tutupBtn = document.querySelector<HTMLElement>('[data-testid="tpu-hasil-tutup"]');
        if (tutupBtn) {
          const temuanText = hasilModal.innerText || "";
          addLog(temuanText.includes("Kamu menemukan") ? "🎉 PUSAKA DITEMUKAN! Pusaka masuk tas!" : "Hasil geledah selesai: Kosong");
          if (tpuState.currentTargetId) tpuState.sudahDigeledah.add(tpuState.currentTargetId);
          tutupBtn.click();
          tpuState.phase = "IDLE";
          tpuState.currentTargetId = null;
          tpuState.lastActionTime = now;
          updateTpuHud();
          return;
        }
      }

      // Jika sedang dalam modal menggeledah (progress bar 5 detik)
      if (document.querySelector('[data-testid="tpu-menggeledah"]')) {
        stopNavigation();
        tpuState.phase = "SEARCHING";
        return;
      }

      if (!tpuState.autoGeledah) {
        updateTpuHud();
        return;
      }

      // State Machine Auto-Geledah
      if (now - tpuState.lastActionTime < 150) return;
      const px = tpuState.playerX;
      const py = tpuState.playerY;

      // 1. Fase IDLE: Pilih target perabot berikutnya
      if (tpuState.phase === "IDLE") {
        const nextId = nextTargetId(tpuState.sudahDigeledah);
        const targetBenda = findBenda(nextId);
        if (!targetBenda) {
          tpuState.autoGeledah = false;
          tpuState.phase = "DONE";
          stopNavigation();
          addLog("🏆 SEMUA 12 BENDA SELESAI DIGELEDAH!");
          updateTpuHud();
          return;
        }
        tpuState.currentTargetId = targetBenda.id;
        addLog(`🎯 Target berikutnya: ${targetBenda.icon} ${targetBenda.nama}`);
        tpuState.phase = "NAVIGATING";
        tpuState.lastActionTime = now;
        tpuState.stuckCheckTime = now;
        tpuState.lastPos = { x: px, y: py };
        updateTpuHud();
        return;
      }

      // 2. Fase NAVIGATING: Menuju target
      if (tpuState.phase !== "NAVIGATING") return;
      const target = findBenda(tpuState.currentTargetId);
      if (!target) {
        tpuState.phase = "IDLE";
        return;
      }

      const dist = distanceToBox(px, py, target.kotak);
      const btnGeledah = document.querySelector<HTMLButtonElement>('[data-testid="tpu-geledah-btn"]');
      const geledahReady = Boolean(btnGeledah && !btnGeledah.disabled);

      // Jika sudah di samping benda atau tombol Geledah sudah muncul
      if (dist <= 1.15 || geledahReady) {
        stopNavigation();
        tpuState.phase = "SEARCHING";
        if (btnGeledah && geledahReady) {
          addLog(`🔍 Tiba di ${target.nama}. Memulai geledah...`);
          btnGeledah.click();
        } else {
          addLog(`📍 Tiba di ${target.nama}. Menunggu tombol geledah...`);
        }
        tpuState.lastActionTime = now;
        updateTpuHud();
        return;
      }

      if (tpuState.mode === "kilat") {
        // Mode Kilat (Instant Warp): Langsung teleport ke koordinat interaksi benda
        teleportTo(target.standX, target.standY);
        tpuState.lastActionTime = now;
        return;
      }

      // Mode Jalan (Navigasi Alami A* Pathfinder)
      const nextWp = waypoints.next(px, py, target);
      const stick = calculateStick(nextWp.x, nextWp.y, px, py, tpuState.playerYaw);
      sendStick(stick.sx, stick.sy);

      // Proteksi Anti-Stuck: jika diam > 1.5s hitung ulang rute A*, > 3.5s auto-nudge
      const movedDist = Math.hypot(px - tpuState.lastPos.x, py - tpuState.lastPos.y);
      const stuck = evaluateStuck(movedDist, now - tpuState.stuckCheckTime, waypoints.hasPath);
      if (stuck === "nudge") {
        addLog(`⚠️ Terhalang rintangan, auto-nudge ke samping ${target.nama}...`);
        waypoints.reset();
        teleportTo(target.standX, target.standY);
        tpuState.stuckCheckTime = now;
      } else if (stuck === "replan") {
        waypoints.reset();
      } else if (stuck === "moved") {
        tpuState.lastPos = { x: px, y: py };
        tpuState.stuckCheckTime = now;
      }
    }

    // Inisialisasi saat DOM siap
    if (document.readyState === "loading") {
      life.listen(document, "DOMContentLoaded", initTpuHud);
    } else {
      initTpuHud();
    }

    // Watcher untuk mendeteksi kapan modal TPU dibuka
    // Game mengubah DOM ratusan kali per detik; gabungkan pembaruan HUD maksimal sekali per 100ms.
    let hudUpdatePending = false;
    const observer = new MutationObserver((mutations) => {
      if (hudUpdatePending) return;
      // Rendering the HUD also changes the DOM. Only react to changes outside the HUD.
      const root = hud?.root;
      if (!mutations.some(({ target }) => !root?.contains(target))) return;
      hudUpdatePending = true;
      life.timeout(() => {
        hudUpdatePending = false;
        updateTpuHud();
      }, 100);
    });
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
      life.add(() => observer.disconnect());
    }

    // stop(): lepaskan stick bila auto-geledah sedang berjalan (HUD & listener dilepas lifecycle).
    life.add(() => {
      if (tpuState.autoGeledah) sendStick(0, 0);
    });
  });
}
