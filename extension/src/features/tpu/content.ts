// KampungSebelah - TPU & Pusaka Mbah Rukmi Radar
// Fitur: HUD 12 perabot Rumah Mbah Rukmi, jam angker & jeda cari, garis penanda, Auto-Geledah (Kilat / Jalan).
// Semua status game (checklist, jeda, jam server, benda terdekat, hasil geledah) dibaca dari state React
// JelajahTpu lewat game-bridge (ks_tpu_game_state), persis nilai yang dipakai game untuk merender tombol
// Geledah. Tidak ada tebakan: bila state tidak terbaca, HUD menampilkan "-" dan auto-geledah berhenti.
// Data, rute, dan pathfinder murni di engine.ts; HUD di hud.ts. File ini orkestrasi runtime.
import { startFeature } from "../../shared/lifecycle.ts";
import {
  arrivedAt, calculateStick, createWaypointNavigator, distanceToBox, evaluateStuck, findBenda, garisItems,
  jamAngkerDari, nextTargetId, parseTpuGame, parseTpuPosition, tpuStatus, type TpuGame, type TpuStatus
} from "./engine.ts";
import { createTpuHud, type TpuHud, type TpuMode } from "./hud.ts";

const MODE_KEY = "ks_tpu_mode";
const GARIS_KEY = "ks_tpu_garis";
const TPU_SELECTOR = '[data-testid="jelajah-tpu"]';
/** Bridge mengirim state tiap 250 ms; lebih lama dari ini dianggap tidak terbaca. */
const GAME_FRESH_MS = 1500;

type TpuPhase = "IDLE" | "NAVIGATING" | "SEARCHING" | "DONE";

interface TpuState {
  autoGeledah: boolean;
  /** "kilat" (teleport instant ke target) atau "jalan" (navigasi waypoint) */
  mode: TpuMode;
  playerX: number;
  playerY: number;
  playerYaw: number;
  currentTargetId: string | null;
  phase: TpuPhase;
  lastActionTime: number;
  stuckCheckTime: number;
  lastPos: { x: number; y: number };
  logs: string[];
}

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function readStoredMode(): TpuMode {
  try {
    return localStorage.getItem(MODE_KEY) === "jalan" ? "jalan" : "kilat";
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

const namaBenda = (ids: Iterable<string>): string => [...ids].map((id) => findBenda(id)?.nama ?? id).join(", ");

/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};

  return startFeature((life) => {
    const tpuState: TpuState = {
      autoGeledah: false,
      mode: readStoredMode(),
      playerX: 0,
      playerY: 0,
      playerYaw: 0,
      currentTargetId: null,
      phase: "IDLE",
      lastActionTime: 0,
      stuckCheckTime: 0,
      lastPos: { x: 0, y: 0 },
      logs: []
    };
    const waypoints = createWaypointNavigator();
    /** State game terakhir yang valid, waktu diterima, dan alasan bila tidak terbaca. */
    let game: TpuGame | null = null;
    let gameAt = 0;
    let gameAlasan: string | null = null;
    let lastStatusKey = "";
    let lastHasilKey = "";
    let garisOn = readFlag(GARIS_KEY);
    let garisSentKey = "";
    let garisSentAt = 0;
    const backoff = { until: 0, sx: 0, sy: 0 };
    let stuckReplanned = false;
    let hud: TpuHud | null = null;

    const inTpu = (): boolean => document.querySelector(TPU_SELECTOR) !== null;
    /** State game yang masih segar, atau null (tanpa nilai pengganti). */
    const liveGame = (now = Date.now()): TpuGame | null => (game && now - gameAt < GAME_FRESH_MS ? game : null);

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

    /** Hentikan auto-geledah dengan alasan yang terlihat di log. */
    function stopAuto(alasan: string): void {
      if (!tpuState.autoGeledah) return;
      tpuState.autoGeledah = false;
      tpuState.phase = "IDLE";
      tpuState.currentTargetId = null;
      stopNavigation();
      addLog(`⏸ Auto-geledah berhenti: ${alasan}`);
    }

    /** Status cari dari state game, atau null bila state tidak terbaca. */
    const currentStatus = (): TpuStatus | null => {
      const g = liveGame();
      return g ? tpuStatus(g) : null;
    };

    /** Kirim/hapus garis penanda di scene (dibatasi: berubah atau tiap 1 dtk untuk scene yang baru dibuat). */
    function syncGaris(now: number, show: boolean): void {
      const g = liveGame(now);
      const items = show && garisOn && g ? garisItems(g.sudah, tpuState.currentTargetId) : [];
      const key = JSON.stringify(items);
      if (key === garisSentKey && now - garisSentAt < 1000) return;
      if (key === "[]" && garisSentKey === "[]") return;
      garisSentKey = key;
      garisSentAt = now;
      window.dispatchEvent(new CustomEvent("ks_tpu_garis", { detail: { on: items.length > 0, items } }));
    }

    function updateTpuHud(): void {
      if (!hud) return;
      if (!inTpu()) {
        hud.setVisible(false);
        return;
      }
      hud.setVisible(true);
      const g = liveGame();
      const dekat = g?.dekat ? findBenda(g.dekat) : undefined;
      hud.render({
        jam: g ? jamAngkerDari(g.serverNow) : null,
        status: g ? tpuStatus(g) : null,
        alasan: g ? null : gameAlasan ?? "menunggu data dari game",
        sisaCount: g ? 12 - g.sudah.size : null,
        autoGeledah: tpuState.autoGeledah,
        mode: tpuState.mode,
        terdekat: g && dekat ? { benda: dekat, dist: distanceToBox(tpuState.playerX, tpuState.playerY, dekat.kotak), sudah: g.sudah.has(dekat.id) } : null,
        sudah: g?.sudah ?? new Set<string>(),
        currentTargetId: tpuState.currentTargetId,
        garis: garisOn
      });
    }

    function initTpuHud(): void {
      if (hud || life.disposed) return;
      hud = createTpuHud({
        onToggleAuto() {
          if (tpuState.autoGeledah) {
            stopAuto("dihentikan manual");
          } else {
            const status = currentStatus();
            if (!status) {
              addLog(`⚠️ Tidak bisa mulai: state game tidak terbaca${gameAlasan ? ` (${gameAlasan})` : ""}`);
            } else if (!status.bisaCari) {
              addLog(`⚠️ Tidak bisa mulai: ${status.teks}`);
            } else {
              tpuState.autoGeledah = true;
              tpuState.phase = "IDLE";
              tpuState.currentTargetId = null;
              tpuState.stuckCheckTime = Date.now();
              tpuState.lastPos = { x: tpuState.playerX, y: tpuState.playerY };
              addLog(`▶ Auto-geledah dimulai (Mode: ${tpuState.mode.toUpperCase()})`);
            }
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
        onRefresh() {
          // Baca ulang state game sekarang (bridge membalas ks_tpu_game_state dengan paksa: true).
          window.dispatchEvent(new CustomEvent("ks_tpu_refresh"));
          addLog("🔄 Refresh dari state game...");
          updateTpuHud();
        },
        onToggleGaris() {
          garisOn = !garisOn;
          try {
            localStorage.setItem(GARIS_KEY, garisOn ? "1" : "0");
          } catch { /* storage diblokir */ }
          addLog(garisOn ? "〰️ Garis penanda menyala" : "〰️ Garis penanda dimatikan");
          syncGaris(Date.now(), inTpu());
          updateTpuHud();
        }
      }, life);
      hud.renderLogs(tpuState.logs);
      updateTpuHud();
    }

    // Posisi live dari game-bridge/page.ts (dipakai pathfinder & jarak tampilan saja).
    life.listen<CustomEvent>(window, "ks_tpu_data_update", (e) => {
      const pos = parseTpuPosition(e.detail);
      if (!pos) return;
      tpuState.playerX = pos.x;
      tpuState.playerY = pos.y;
      tpuState.playerYaw = pos.yaw;
    });

    // Status pembuatan garis di scene (bridge). Log hanya saat statusnya berubah.
    let garisStatusKey = "";
    life.listen<CustomEvent>(window, "ks_tpu_garis_status", (e) => {
      const d = e.detail as { ok?: unknown; count?: unknown; alasan?: unknown; material?: unknown } | null;
      const ok = d?.ok === true;
      const count = typeof d?.count === "number" ? d.count : 0;
      const alasan = typeof d?.alasan === "string" ? d.alasan.slice(0, 80) : "";
      const key = ok ? `ok:${count}` : `x:${alasan}`;
      if (key === garisStatusKey) return;
      garisStatusKey = key;
      const mat = typeof d?.material === "string" ? d.material.replace(/[^A-Za-z]/g, "").slice(0, 30) : "";
      addLog(ok ? `〰️ ${count} garis dibuat ke benda yang belum digeledah${mat ? ` (${mat})` : ""}` : `⚠️ Garis gagal: ${alasan || "tidak diketahui"}`);
    });

    // State JelajahTpu dari bridge (tiap 250 ms; `paksa` = jawaban tombol Refresh).
    life.listen<CustomEvent>(window, "ks_tpu_game_state", (e) => {
      const paksa = (e.detail as { paksa?: unknown } | null)?.paksa === true;
      const res = parseTpuGame(e.detail);
      if ("alasan" in res) {
        if (res.alasan !== gameAlasan || paksa) addLog(`⚠️ State game tidak terbaca: ${res.alasan}`);
        gameAlasan = res.alasan;
        game = null;
        updateTpuHud();
        return;
      }
      const prev = game;
      game = res.game;
      gameAt = Date.now();
      gameAlasan = null;

      if (prev && prev.sesiId === game.sesiId) {
        const tambah = [...game.sudah].filter((id) => !prev.sudah.has(id));
        if (tambah.length) addLog(`✔ Tercatat game: ${namaBenda(tambah)} (${game.sudah.size}/12)`);
      } else {
        addLog(`🔗 Sesi game terbaca: ${game.sudah.size}/12 sudah digeledah`);
      }
      if (paksa) addLog(`✅ Refresh: ${game.sudah.size}/12 sudah digeledah (state game)`);

      const status = tpuStatus(game);
      // Status berganti kode (jeda mulai/selesai, jam angker berganti): catat sekali di log.
      if (status.kode !== lastStatusKey) {
        if (lastStatusKey) addLog(`${status.bisaCari ? "✅" : "⏳"} ${status.teks}`);
        lastStatusKey = status.kode;
      }

      const h = game.hasil;
      const hasilKey = h ? `${h.tahap}:${h.perabot ?? ""}` : "";
      if (h?.tahap === "hasil" && hasilKey !== lastHasilKey) {
        const nama = h.perabot ? namaBenda([h.perabot]) : "benda";
        addLog(h.galat ? `⚠️ ${nama}: ${h.galat}` : h.pusaka ? `🎉 ${nama}: menemukan ${h.pusaka}!` : `${nama}: kosong`);
      }
      lastHasilKey = hasilKey;
      updateTpuHud();
    });

    // Engine Auto-Geledah Loop
    life.interval(() => tick(Date.now()), 100);

    function tick(now: number): void {
      if (!inTpu()) {
        stopAuto("keluar dari pemakaman");
        syncGaris(now, false);
        updateTpuHud();
        return;
      }
      syncGaris(now, true);
      if (!tpuState.autoGeledah) {
        updateTpuHud();
        return;
      }

      const g = liveGame(now);
      if (!g) {
        stopAuto(`state game tidak terbaca${gameAlasan ? ` (${gameAlasan})` : ""}`);
        updateTpuHud();
        return;
      }

      // Hasil geledah (`_.tahap === "hasil"`): tutup kartunya, lalu lanjut ke target berikutnya.
      if (g.hasil?.tahap === "hasil") {
        const tutupBtn = document.querySelector<HTMLElement>('[data-testid="tpu-hasil-tutup"]');
        if (tutupBtn && now - tpuState.lastActionTime > 400) {
          tutupBtn.click();
          tpuState.phase = "IDLE";
          tpuState.currentTargetId = null;
          tpuState.lastActionTime = now;
          updateTpuHud();
        }
        return;
      }
      // Sedang menggeledah (`_.tahap === "geledah"`, 5 dtk): diam.
      if (g.hasil?.tahap === "geledah") {
        stopNavigation();
        tpuState.phase = "SEARCHING";
        tpuState.lastActionTime = now;
        return;
      }

      const status = tpuStatus(g);
      if (!status.bisaCari) {
        if (status.kode === "semua") addLog("🏆 SEMUA 12 BENDA SELESAI DIGELEDAH!");
        stopAuto(status.teks);
        tpuState.phase = status.kode === "semua" ? "DONE" : "IDLE";
        updateTpuHud();
        return;
      }

      // Tiba tapi tombol Geledah tak kunjung muncul (mis. terdorong saat berhenti): jalan lagi.
      if (tpuState.phase === "SEARCHING" && now - tpuState.lastActionTime > 2500) {
        tpuState.phase = "NAVIGATING";
        tpuState.stuckCheckTime = now;
        tpuState.lastPos = { x: tpuState.playerX, y: tpuState.playerY };
        addLog("↻ Tombol geledah belum muncul, mendekat lagi...");
      }

      if (now - tpuState.lastActionTime < 150) return;
      const px = tpuState.playerX;
      const py = tpuState.playerY;

      // 1. IDLE: target berikutnya dari benda yang BELUM ada di daftar game.
      if (tpuState.phase === "IDLE") {
        const targetBenda = findBenda(nextTargetId(g.sudah));
        if (!targetBenda) return; // status "semua" ditangani di atas
        tpuState.currentTargetId = targetBenda.id;
        addLog(`🎯 Target berikutnya: ${targetBenda.icon} ${targetBenda.nama}`);
        tpuState.phase = "NAVIGATING";
        tpuState.lastActionTime = now;
        tpuState.stuckCheckTime = now;
        tpuState.lastPos = { x: px, y: py };
        updateTpuHud();
        return;
      }

      const target = findBenda(tpuState.currentTargetId);
      if (!target || g.sudah.has(target.id)) {
        tpuState.phase = "IDLE";
        return;
      }

      // 2. SEARCHING / tiba: klik Geledah hanya bila game sendiri memilih target ini (`N.id`).
      const tiba = arrivedAt(px, py, target);
      if (tiba || tpuState.phase === "SEARCHING") {
        if (tpuState.phase !== "SEARCHING") {
          stopNavigation();
          tpuState.phase = "SEARCHING";
          tpuState.lastActionTime = now;
          addLog(`📍 Tiba di ${target.nama}`);
        }
        const btn = document.querySelector<HTMLButtonElement>('[data-testid="tpu-geledah-btn"]');
        if (tiba && g.dekat === target.id && btn && !btn.disabled) {
          addLog(`🔍 Menggeledah ${target.nama}...`);
          btn.click();
          tpuState.lastActionTime = now;
        }
        updateTpuHud();
        return;
      }

      if (tpuState.mode === "kilat") {
        // Mode Kilat (Instant Warp): langsung teleport ke titik berdiri benda.
        teleportTo(target.standX, target.standY);
        tpuState.lastActionTime = now;
        return;
      }

      // Mode Jalan (A* + stik). Tidak pernah teleport.
      if (now < backoff.until) {
        sendStick(backoff.sx, backoff.sy);
        return;
      }
      const nextWp = waypoints.next(px, py, target);
      const stick = calculateStick(nextWp.x, nextWp.y, px, py, tpuState.playerYaw);
      sendStick(stick.sx, stick.sy);

      // Anti-stuck: diam > 1.5 dtk -> rute A* baru (sekali), > 3.5 dtk -> mundur 0,5 dtk lalu rute baru.
      const movedDist = Math.hypot(px - tpuState.lastPos.x, py - tpuState.lastPos.y);
      const stuck = evaluateStuck(movedDist, now - tpuState.stuckCheckTime, waypoints.hasPath);
      if (stuck === "nudge") {
        addLog(`⚠️ Tersangkut menuju ${target.nama}, mundur & cari rute lain...`);
        waypoints.reset();
        backoff.until = now + 500;
        backoff.sx = -stick.sx;
        backoff.sy = -stick.sy;
        stuckReplanned = false;
        tpuState.stuckCheckTime = now;
      } else if (stuck === "replan" && !stuckReplanned) {
        stuckReplanned = true;
        waypoints.reset();
      } else if (stuck === "moved") {
        stuckReplanned = false;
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
      if (garisSentKey && garisSentKey !== "[]") window.dispatchEvent(new CustomEvent("ks_tpu_garis", { detail: { on: false, items: [] } }));
    });
  });
}
