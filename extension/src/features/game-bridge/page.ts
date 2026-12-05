// Game-bridge dunia halaman (manifest world: "MAIN"): satu-satunya pintu ke engine game. Menangkap
// instance scene (diving, kapal mancing, TPU, peta desa) lewat hook Object.prototype dan cadangan
// React fiber, menyiarkan data live lewat CustomEvent ks_*, dan menjalankan perintah dari content
// script. Tanpa chrome.*. Instance game & detail event tidak tepercaya: dibaca lewat guard.
//
// Modul: prototype-hooks (penangkap instance), fiber (penelusuran ref), diving-autopilot (+ scene,
// wallhack), mancing-engine & kru-log (kapal mancing / Naik bareng), fetch-observer (respons API
// pancing/kantor), tpu, ojol-autopilot.
import { startFeature } from "../../shared/lifecycle.ts";
import { applyHookPose, applyScenePose, isDivingFiberInstance, scenePos } from "./diving-scene.ts";
import { installDivingRuntime, type DivingRuntime } from "./diving-autopilot.ts";
import { installFetchObserver } from "./fetch-observer.ts";
import { collectFiberRefs, FIBER_CANDIDATE_SELECTORS, fiberOf, isVillageFiberInstance } from "./fiber.ts";
import { clearInstances, getInstance, getMancingData, INSTANCE_KINDS, type InstanceKind, setInstance, setMancingData, setTpuData } from "./globals.ts";
import { callMethod, isNum, isObj, type Obj } from "./guards.ts";
import { createNumpangWatcher, installKruLog } from "./kru-log.ts";
import {
  applyMancingSteer, buildMancingData, isMancingFiberInstance, parseSteerDetail, patchMancingCastGuard,
  readMancingPose, recoverDeadlockedMancingCast
} from "./mancing-engine.ts";
import { installOjolAutopilot } from "./ojol-autopilot.ts";
import { installPrototypeHooks } from "./prototype-hooks.ts";
import { installTpuCommands, installTpuGaris, installTpuRefresh, isTpuFiberInstance, tpuDataFromInstance, tpuDataFromKeadaan, type TpuData } from "./tpu.ts";
import { installUsahaNavigation } from "./usaha.ts";

const FIBER_SCAN_FAST_MS = 50;
const FIBER_SCAN_SLOW_MS = 1000;
const FIBER_SCAN_FAST_WINDOW_MS = 6000;

/**
 * Jadwal pemindaian fiber: pemindaian mahal (puluhan querySelector + penelusuran fiber) dan biasanya
 * selalu ada instance yang belum ketemu karena pemain hanya membuka satu mode. Pindai cepat (50 ms)
 * beberapa detik setelah pindah rute, lalu melambat; tidak memindai saat tab tersembunyi.
 */
/** Rute halaman diving (scene diving, auto-pilot, dan siaran ks_diving_tick hanya relevan di sini). */
export function isDivingPath(path: string): boolean {
  return path.startsWith("/diving");
}

/** Pelacak rute SPA: true sekali tiap kali pathname berganti (panggilan pertama hanya mencatat). */
export function createRouteChangeWatch() {
  let last: string | null = null;
  return function changed(currentPath: string): boolean {
    if (last === null) {
      last = currentPath;
      return false;
    }
    if (currentPath === last) return false;
    last = currentPath;
    return true;
  };
}

/**
 * Apakah fiber scan (cadangan hook prototipe) masih perlu jalan. Di /diving hanya scene diving yang
 * bisa ada; menunggu instance mancing/TPU/desa di sana membuat scan berjalan tiap detik selamanya
 * (lonjakan kerja di thread utama game). Di rute lain tetap menunggu sampai semua tertangkap.
 */
export function fiberScanWanted(path: string, has: (kind: InstanceKind) => boolean): boolean {
  if (isDivingPath(path)) return !has("scene");
  return !INSTANCE_KINDS.every(has);
}

export function createFiberScanSchedule() {
  let lastAt = -Infinity;
  let fastUntil = 0;
  let path: string | null = null;
  return function due(now: number, currentPath: string, hidden: boolean): boolean {
    if (currentPath !== path) {
      path = currentPath;
      fastUntil = now + FIBER_SCAN_FAST_WINDOW_MS;
    }
    if (hidden) return false;
    const interval = now < fastUntil ? FIBER_SCAN_FAST_MS : FIBER_SCAN_SLOW_MS;
    if (now - lastAt < interval) return false;
    lastAt = now;
    return true;
  };
}

function emitMancingData(inst: Obj, pose: ReturnType<typeof readMancingPose>, fallbackTitik: unknown[] = []): ReturnType<typeof buildMancingData> | null {
  if (!pose) return null;
  const data = buildMancingData(inst, pose, fallbackTitik);
  setMancingData(data);
  window.dispatchEvent(new CustomEvent("ks_mancing_data_update", { detail: data }));
  return data;
}

function emitTpuData(data: TpuData | null): TpuData | null {
  if (!data) return null;
  setTpuData(data);
  window.dispatchEvent(new CustomEvent("ks_tpu_data_update", { detail: data }));
  return data;
}

export function start(): () => void {
  return startFeature((life) => {
    console.log("[DivingRadar] Injector v1.8.0 initializing in page context...");
    const castGuardActive = () => !life.disposed;

    const kru = installKruLog(life);
    // Pengamat pasif /api/pancing (umpan aktif per lemparan & umpan dimakan / lepas / putus)
    installFetchObserver(life, kru.log);
    const watchNumpang = createNumpangWatcher(kru, { hidden: () => document.hidden, hasFocus: () => document.hasFocus() });

    const diving: DivingRuntime = installDivingRuntime(life);

    const onMancingPose = (inst: Obj, res: unknown): void => {
      setInstance("mancing", inst);
      patchMancingCastGuard(inst, castGuardActive);
      emitMancingData(inst, readMancingPose(res));
    };

    // 1. Hook Object.prototype (keadaan, posisi, tandaiBuka, hasilKerang, keadaanUsil, peta desa)
    life.add(installPrototypeHooks({
      keadaan(self, res) {
        setInstance("scene", self);
        applyHookPose(diving.data, self, res, "keadaan");
      },
      posisi(self, res) {
        setInstance("scene", self);
        applyHookPose(diving.data, self, res, "posisi");
        if (isObj(res) && (isNum(res.h) || self.perahu)) onMancingPose(self, res);
        // Perubahan kerang dicek liveTick (20 Hz); jangan bangun signature kerang tiap panggilan
        // posisi()/keadaan() game yang bisa beberapa kali per frame.
      },
      shells(self) {
        if (self.kerang) diving.checkKerang(self);
      },
      tpu(self, res) {
        setInstance("tpu", self);
        emitTpuData(tpuDataFromKeadaan(self, res));
      },
      village(self) {
        setInstance("village", self);
      },
      warn: (message, error) => console.warn(message, error)
    }));

    // 2. React fiber scanner (cadangan)
    const hasInstance = (kind: InstanceKind): boolean => Boolean(getInstance(kind));
    const allHooked = () => INSTANCE_KINDS.every(hasInstance);

    function scanReactFiber(): void {
      if (allHooked()) return;
      try {
        for (const sel of FIBER_CANDIDATE_SELECTORS) {
          const el = document.querySelector(sel);
          if (!el) continue;
          for (const inst of collectFiberRefs(fiberOf(el))) {
            // 1. Diving scene instance
            const p = scenePos(inst);
            if (!getInstance("scene") && isDivingFiberInstance(inst)) {
              setInstance("scene", inst);
              if (p) applyScenePose(diving.data, inst, p, "fiber_ref");
              diving.broadcastKerang(inst);
            }
            // 2. Mancing ship engine (kelas H)
            if (!getInstance("mancing") && isMancingFiberInstance(inst)) {
              setInstance("mancing", inst);
              patchMancingCastGuard(inst, castGuardActive);
              const data = emitMancingData(inst, readMancingPose(callMethod(inst, "posisi")));
              console.log("[DivingRadar] Mancing Ship Engine hooked successfully via Fiber!", data);
            }
            // 3. TPU scene
            if (!getInstance("tpu") && isTpuFiberInstance(inst)) {
              setInstance("tpu", inst);
              const data = emitTpuData(tpuDataFromInstance(inst));
              console.log("[DivingRadar] TPU Scene Instance hooked successfully via Fiber!", data);
            }
            // 4. Village scene renderer (peta 3D desa & auto-ojol kendara)
            if (!getInstance("village") && isVillageFiberInstance(inst)) {
              setInstance("village", inst);
              console.log("[AutoOjol] Village 3D Scene Instance hooked via Fiber!", inst);
            }
          }
        }
      } catch { /* DOM/fiber game berubah di tengah pemindaian */ }
    }

    const fiberScanDue = createFiberScanSchedule();
    const routeChanged = createRouteChangeWatch();

    // 3. Loop sinkron data live (50 ms)
    function syncTick(): void {
      const path = location.pathname || "";
      // Pindah rute SPA: lepas instance lama (lihat clearInstances); yang masih hidup tertangkap lagi.
      if (routeChanged(path)) clearInstances();
      const onDiving = isDivingPath(path);

      // 3a. Diving scene (hook posisi() juga menangkap kapal mancing sebagai "scene": abaikan di luar /diving)
      const sc = onDiving ? getInstance("scene") : null;
      if (isObj(sc)) {
        try { diving.liveTick(sc); } catch { /* scene diving berubah bentuk */ }
      }

      // 3b. Kapal mancing
      const mInst = getInstance("mancing");
      if (isObj(mInst)) {
        try {
          watchNumpang(mInst, Date.now());
          patchMancingCastGuard(mInst, castGuardActive);
          recoverDeadlockedMancingCast(mInst, false);
          const prev = getMancingData();
          const prevTitik = isObj(prev) && Array.isArray(prev.titik) ? prev.titik : [];
          emitMancingData(mInst, readMancingPose(callMethod(mInst, "posisi")), prevTitik);
        } catch { /* instance mancing berubah bentuk */ }
      }

      // 3c. TPU
      const tInst = getInstance("tpu");
      if (isObj(tInst)) {
        try { emitTpuData(tpuDataFromInstance(tInst)); } catch { /* scene TPU berubah bentuk */ }
      }

      if (fiberScanWanted(path, hasInstance) && fiberScanDue(performance.now(), path, document.hidden)) scanReactFiber();

      // Hanya HUD diving yang mendengarkan; jangan kloning detail lintas dunia 20x/detik di mode lain.
      if (isObj(sc)) window.dispatchEvent(new CustomEvent("ks_diving_tick", { detail: diving.data }));
    }

    // Loop sinkron + navigasi auto-pilot diving (50 ms). R6.0: dulu dua interval 50 ms yang didaftarkan
    // berurutan (sinkron lalu auto-pilot); kini satu callback dengan urutan & periode yang sama, dan
    // auto-pilot tetap jalan walau sinkron melempar.
    life.interval(() => {
      try { syncTick(); } finally { diving.autopilotTick(); }
    }, 50);

    // 3c. Kemudi langsung kapal mancing (analog setInput atau tombol w/a/d), juga scene dengan setInput
    life.listen<CustomEvent<unknown>>(window, "ks_mancing_steer", (e) => {
      const { gas, belok } = parseSteerDetail(e.detail);
      const mInst = getInstance("mancing");
      if (isObj(mInst)) {
        try { applyMancingSteer(mInst, gas, belok); } catch { /* instance mancing berubah bentuk */ }
      }
      const sc = getInstance("scene");
      if (isObj(sc) && typeof sc.setInput === "function") {
        try { callMethod(sc, "setInput", { gas, belok }); } catch { /* scene berubah bentuk */ }
      }
    });

    // 3c-2. Pemulihan otomatis saat tombol Lempar/Celup terkunci karena animasi 3D macet / rAF dijeda
    life.listen(window, "ks_mancing_recover_cast", () => {
      const mInst = getInstance("mancing");
      if (mInst) recoverDeadlockedMancingCast(mInst, true);
    });

    // 3d. Stik & teleport TPU / Rumah Mbah Rukmi
    installTpuCommands(life);
    installTpuGaris(life);
    installTpuRefresh(life);

    // 5. Auto-pilot Ojol mode kendarai
    installOjolAutopilot(life);

    // 6. Navigasi peta Usaha (ke lokasi / cari kavling kosong)
    installUsahaNavigation(life);
  });
}
