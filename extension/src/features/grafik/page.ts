// Pengatur render (dunia halaman): menangkap renderer Three.js setiap adegan game lewat React
// fiber kanvasnya, lalu menerapkan mode grafik dari popup (lewat content script, event
// ks_grafik_config):
// - FPS adaptif di adegan santai (yang memakai gerbang frame `irama` game): 60 fps saat ada input,
//   kamera bergerak, atau game minta frame penuh; 30 fps saat diam; 20 fps saat AFK.
// - Resolusi dinamis di semua adegan: pixel ratio turun bertahap hanya bila frame tersendat.
// - Ringan: pixel ratio 1, bayangan mati, antialias mati untuk konteks WebGL baru, dan flag ringan
//   bawaan game `ks-pasar-ringan` (mancing, diving, berburu, airsoft). `ks-light` sengaja tidak
//   disentuh: peta desa memakainya untuk beralih ke peta 2D.
// - Peta desa: saat zoom out/geser game memuat wilayah & model bangunan baru, dan tiap kedatangan
//   memanggil `setWorld`/`flushLazy` yang membangun ulang seluruh desa (0,3–1 dtk). Selama peta
//   ditahan jari/tombol atau kamera bergerak, panggilan itu ditahan dan hanya data terakhir yang
//   diterapkan sekali setelah diam. Hiasan RT/RW (`updateRtrw`, ~0,75 dtk, dibangun ulang tiap
//   jumlah petak bertambah) menunggu kamera diam lebih lama, dan dilewati bila petak di sebelah
//   jalan berhias tidak berubah (lihat rtrw.ts). Setelah dibangun ulang, shader seluruh
//   peta dikompilasi di muka (`compileAsync`) agar menggeser ke wilayah lain tidak tersendat.
// Mode `asli` melepas semua tambalan. Objek game tidak tepercaya: dibaca lewat guard.
import { startFeature } from "../../shared/lifecycle.ts";
import { collectFiberRefs, fiberOf } from "../game-bridge/fiber.ts";
import { callMethod, isFiniteNum, isObj, numOr, type Obj } from "../game-bridge/guards.ts";
import { rtrwBuildWorld, rtrwLayoutKey, rtrwSignature } from "./rtrw.ts";
import {
  createFrameGate, createLoadMonitor, DEFAULT_GRAFIK_CONFIG, effectivePixelRatio, GAME_RINGAN_KEY,
  GAME_RINGAN_MARK_KEY, GRAFIK_TUNING, isActionPath, isGrafikMode, MODE_CACHE_KEY, nextLoadCap, parseGrafikConfig,
  deferredWorkDue, targetFps, webglAttributes, type GrafikConfig, type GrafikMode
} from "./engine.ts";

/** Jenis adegan: santai (gerbang frame `irama`), aksi (FPS tidak dibatasi), peta desa. */
type SceneKind = "santai" | "aksi" | "peta";

interface Tracked {
  inst: Obj;
  renderer: Obj;
  canvas: Element;
  kind: SceneKind;
  /** Pixel ratio yang diminta game (setPixelRatio terakhir dari game). */
  wanted: number;
  applied: number;
  origSet: Function;
  /** Pemulih tambalan; kosong = hanya diamati. */
  restore: Array<() => void>;
  /** `shadowMap.enabled` sebelum dimatikan mode ringan (null = tidak diubah). */
  shadowPrev: boolean | null;
}

/** Penahan layar yang tidak pernah dilepas dianggap basi setelah ini (ms). */
const POINTER_STALE_MS = 30_000;

const INPUT_EVENTS = ["pointerdown", "pointermove", "wheel", "keydown", "touchstart", "touchmove"];

/** Instance peta desa 3D (render sesuai kebutuhan: frame tidak boleh dilewati). */
function isVillageInstance(inst: Obj): boolean {
  return inst.kind === "three" || typeof inst.walkPose === "function" || typeof inst.setKemudi === "function";
}

function sceneKind(inst: Obj, canvas: Element): SceneKind {
  if (isActionPath(location.pathname) || canvas.closest('[data-testid^="futsal"]')) return "aksi";
  if (isVillageInstance(inst)) return "peta";
  const irama = inst.irama;
  return isObj(irama) && typeof irama.boleh === "function" ? "santai" : "aksi";
}

/** Instance adegan pemilik kanvas: ref React yang `renderer.domElement`-nya kanvas ini. */
function findOwner(canvas: Element): Obj | null {
  for (const el of [canvas.parentElement, canvas]) {
    if (!el) continue;
    const fiber = fiberOf(el);
    if (!fiber) continue;
    for (const ref of collectFiberRefs(fiber)) {
      const r = ref.renderer;
      if (isObj(r) && r.domElement === canvas && typeof r.setPixelRatio === "function" && typeof r.getPixelRatio === "function") {
        return ref;
      }
    }
  }
  return null;
}

/** Ganti properti sendiri `obj[key]`; pengembali memulihkan keadaan semula (hapus atau nilai lama). */
function override(obj: Obj, key: string, value: unknown): () => void {
  const had = Object.prototype.hasOwnProperty.call(obj, key);
  const prev = obj[key];
  obj[key] = value;
  return () => {
    if (had) obj[key] = prev;
    else delete obj[key];
  };
}

/** Tandai semua material adegan untuk dikompilasi ulang (setelah bayangan dinyalakan/dimatikan). */
function refreshMaterials(inst: Obj): void {
  const scene = inst.scene;
  if (!isObj(scene) || typeof scene.traverse !== "function") return;
  const seen = new Set<unknown>();
  Reflect.apply(scene.traverse as Function, scene, [(o: unknown) => {
    if (!isObj(o)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const mat of mats) {
      if (!isObj(mat) || seen.has(mat)) continue;
      seen.add(mat);
      mat.needsUpdate = true;
    }
  }]);
}

/**
 * Hook yang harus terpasang sebelum game membuat renderer: atribut antialias konteks WebGL.
 * Mengembalikan pelepas (hanya bila hook masih milik kita).
 */
function installEarlyHooks(isRingan: () => boolean): () => void {
  const undo: Array<() => void> = [];
  const canvasProto = typeof HTMLCanvasElement === "function" ? HTMLCanvasElement.prototype : null;
  if (canvasProto && typeof canvasProto.getContext === "function") {
    const orig = canvasProto.getContext;
    const hooked = function (this: HTMLCanvasElement, type: unknown, attrs?: unknown, ...rest: unknown[]): unknown {
      let a = attrs;
      try { a = webglAttributes(type, attrs, isRingan()); } catch { /* pakai atribut game */ }
      return Reflect.apply(orig, this, [type, a, ...rest]);
    };
    canvasProto.getContext = hooked as typeof canvasProto.getContext;
    undo.push(() => { if (canvasProto.getContext === (hooked as unknown)) canvasProto.getContext = orig; });
  }
  return () => { for (const u of undo) u(); };
}

function readModeCache(): GrafikMode {
  try {
    const v = localStorage.getItem(MODE_CACHE_KEY);
    return isGrafikMode(v) ? v : "asli";
  } catch {
    return "asli";
  }
}

export function start() {
  return startFeature((life) => {
    const t = GRAFIK_TUNING;
    // Sampai content script menjawab, mode terakhir dari cache dipakai untuk hook awal.
    let cfg: GrafikConfig = { ...DEFAULT_GRAFIK_CONFIG, mode: readModeCache() };
    let configured = false;
    const scenes = new Map<Element, Tracked>();
    const attempts = new WeakMap<Element, number>();
    const monitor = createLoadMonitor();
    let loadCap = Infinity;
    let lastInputAt = performance.now();
    let raf = 0;
    let lastFrameAt = 0;

    const managing = (): boolean => configured && cfg.mode !== "asli";
    life.add(installEarlyHooks(() => cfg.mode === "ringan"));

    const markInput = (): void => { lastInputAt = performance.now(); };
    for (const type of INPUT_EVENTS) life.listen(window, type, markInput, { passive: true, capture: true });

    // Jari/tombol yang sedang menahan layar (menggeser peta). pointerup yang hilang (lepas di luar
    // jendela) dibereskan oleh pointermove tanpa tombol, blur, atau batas umur.
    const pointers = new Map<number, number>();
    const releasePointer = (e: Event): void => { pointers.delete(numOr((e as PointerEvent).pointerId, -1)); };
    life.listen(window, "pointerdown", (e: Event) => { pointers.set(numOr((e as PointerEvent).pointerId, -1), performance.now()); }, { passive: true, capture: true });
    life.listen(window, "pointerup", releasePointer, { passive: true, capture: true });
    life.listen(window, "pointercancel", releasePointer, { passive: true, capture: true });
    life.listen(window, "pointermove", (e: Event) => { if ((e as PointerEvent).buttons === 0) releasePointer(e); }, { passive: true, capture: true });
    life.listen(window, "blur", () => pointers.clear());
    const pointersHeld = (): boolean => {
      const now = performance.now();
      for (const [id, at] of pointers) if (now - at > POINTER_STALE_MS) pointers.delete(id);
      return pointers.size > 0;
    };

    function applyPixelRatio(m: Tracked, fromGovernor: boolean): void {
      if (!m.restore.length) return;
      const eff = effectivePixelRatio(cfg, m.wanted, loadCap);
      if (eff === m.applied) return;
      try {
        Reflect.apply(m.origSet, m.renderer, [eff]);
        m.applied = eff;
        if (fromGovernor) {
          callMethod(m.inst, "resize");
          if (typeof m.inst.dirty === "boolean") m.inst.dirty = true;
        }
      } catch { /* renderer sudah dibuang */ }
    }

    function patchFrameGate(m: Tracked): void {
      const irama = m.inst.irama;
      if (m.kind !== "santai" || !isObj(irama) || typeof irama.boleh !== "function") return;
      const orig = irama.boleh as Function;
      const gate = createFrameGate();
      let camX = NaN;
      let camZ = NaN;
      let camAt = 0;
      let camSpeed = 0;
      m.restore.push(override(irama, "boleh", function (now: unknown, cam: unknown): unknown {
        const ok: unknown = Reflect.apply(orig, irama, [now, cam]);
        if (!ok || !managing() || !isFiniteNum(now)) return ok;
        const e = isObj(cam) && isObj(cam.matrixWorld) ? cam.matrixWorld.elements : null;
        if (Array.isArray(e) || ArrayBuffer.isView(e)) {
          const x = Number((e as ArrayLike<number>)[12]);
          const z = Number((e as ArrayLike<number>)[14]);
          const dt = now - camAt;
          if (dt >= 100 && Number.isFinite(x) && Number.isFinite(z)) {
            camSpeed = Number.isFinite(camX) ? Math.hypot(x - camX, z - camZ) / (dt / 1000) : 0;
            camX = x;
            camZ = z;
            camAt = now;
          }
        }
        const fps = targetFps(cfg, { now, lastInputAt, urgentUntil: numOr(irama.cepatSampai, -Infinity), camSpeed });
        return gate.allow(now, fps, monitor.vsync());
      }));
    }

    /** Bayangan mati di mode ringan; dipulihkan saat keluar. Galat = kembali ke keadaan game. */
    function syncShadows(m: Tracked): void {
      const sm = m.renderer.shadowMap;
      if (!isObj(sm)) return;
      const want = managing() && cfg.mode === "ringan" && m.restore.length > 0;
      try {
        if (want && sm.enabled === true) {
          m.shadowPrev = true;
          sm.enabled = false;
          refreshMaterials(m.inst);
          if (typeof m.inst.dirty === "boolean") m.inst.dirty = true;
        } else if (!want && m.shadowPrev !== null) {
          sm.enabled = m.shadowPrev;
          m.shadowPrev = null;
          sm.needsUpdate = true;
          refreshMaterials(m.inst);
          if (typeof m.inst.shadowDirty === "boolean") m.inst.shadowDirty = true;
          if (typeof m.inst.dirty === "boolean") m.inst.dirty = true;
        }
      } catch {
        if (m.shadowPrev !== null) {
          try { sm.enabled = m.shadowPrev; } catch { /* renderer sudah dibuang */ }
          m.shadowPrev = null;
        }
      }
    }

    /**
     * Peta desa: tahan `setWorld` (data wilayah baru), `flushLazy` (model bangunan selesai dimuat), dan
     * `updateRtrw` (hiasan RT/RW) selama peta digeser/zoom; terapkan argumen terakhir sekali setelah
     * diam. Gerak kamera dibaca dari `syncCamera`. Galat apa pun = fungsi game dipanggil langsung.
     */
    function patchWorldDeferral(m: Tracked): void {
      const inst = m.inst;
      if (m.kind !== "peta" || typeof inst.setWorld !== "function" || typeof inst.syncCamera !== "function") return;
      const origSync = inst.syncCamera as Function;
      let lastMoveAt = -Infinity;
      let timer = 0;

      interface Slot {
        key: string; orig: Function; settleMs: number; maxMs: number; args: unknown[] | null; since: number;
        after?: () => void;
        /** true = panggilan ini tidak mengubah apa pun (lewati tanpa memanggil game). */
        skip?: (args: unknown[]) => boolean;
      }
      const slots: Slot[] = [];
      const slot = (key: string, settleMs: number, maxMs: number, extra: Partial<Slot> = {}): void => {
        if (typeof inst[key] === "function") slots.push({ key, orig: inst[key] as Function, settleMs, maxMs, args: null, since: 0, ...extra });
      };

      // Hiasan RT/RW: dicatat bentuk hiasan yang benar-benar dibangun game; panggilan berikutnya yang
      // hanya beda jumlah petak di luar jalan berhias dilewati (tanda tangan game ikut dimajukan).
      const rawRtrw = inst.updateRtrw;
      let rtrwBuilt: { sig: string; key: string } | null = null;
      const rtrwBuild = function (...args: unknown[]): unknown {
        let out: unknown;
        let plan: ReturnType<typeof rtrwBuildWorld>;
        try { plan = rtrwBuildWorld(args[0]); } catch { plan = undefined; }
        if (plan && plan.sig === inst.rtrwSig) return undefined; // game sendiri tidak akan membangun
        rtrwBuilt = null;
        if (plan) {
          // Tanda tangan dunia lengkap bisa kebetulan sama dengan dunia kecil: paksa game membangun.
          inst.rtrwSig = "";
          out = Reflect.apply(rawRtrw as Function, inst, [plan.world, ...args.slice(1)]);
          let small: string | undefined;
          try { small = rtrwSignature(plan.world); } catch { small = undefined; }
          if (small !== undefined && inst.rtrwSig === small) {
            inst.rtrwSig = plan.sig; // seolah dibangun dengan dunia lengkap
          } else {
            // Rumus tanda tangan game berubah: bangun ulang dengan dunia asli.
            inst.rtrwSig = "";
            out = Reflect.apply(rawRtrw as Function, inst, args);
          }
        } else {
          out = Reflect.apply(rawRtrw as Function, inst, args);
        }
        try {
          const sig = rtrwSignature(args[0]);
          const key = rtrwLayoutKey(args[0]);
          // Rumus salinan harus cocok dengan tanda tangan yang baru disimpan game.
          if (sig !== undefined && key !== undefined && sig === inst.rtrwSig) rtrwBuilt = { sig, key };
        } catch { /* bentuk data berubah: selalu bangun */ }
        return out;
      };
      const rtrwSame = (args: unknown[]): boolean => {
        const built = rtrwBuilt;
        if (!built || inst.rtrwSig !== built.sig) return false;
        const sig = rtrwSignature(args[0]);
        if (sig === undefined || sig === built.sig) return false; // sama: game sendiri langsung selesai
        if (rtrwLayoutKey(args[0]) !== built.key) return false;
        inst.rtrwSig = sig;
        built.sig = sig;
        return true;
      };

      // Bayangan: tiap geser/zoom game meminta peta bayangan digambar ulang (satu pass render
      // tambahan berisi seluruh desa). Selama kamera bergerak permintaan ditahan; peta bayangan
      // lama tetap konsisten dengan matriksnya. Setelah diam digambar sekali.
      const sm = m.renderer.shadowMap;
      const smDesc = isObj(sm) ? Object.getOwnPropertyDescriptor(sm, "needsUpdate") : undefined;
      if (isObj(sm) && sm.autoUpdate === false && smDesc && "value" in smDesc && smDesc.writable && smDesc.configurable) {
        let value = smDesc.value as unknown;
        let held = false;
        let shadowTimer = 0;
        const settle = (): void => {
          shadowTimer = 0;
          if (!held) return;
          if (pointersHeld() || performance.now() - lastMoveAt < t.shadowSettleMs) {
            shadowTimer = window.setTimeout(settle, t.worldPollMs);
            return;
          }
          held = false;
          if (typeof inst.shadowDirty === "boolean") inst.shadowDirty = true;
          if (typeof inst.dirty === "boolean") inst.dirty = true;
        };
        Object.defineProperty(sm, "needsUpdate", {
          configurable: true,
          enumerable: smDesc.enumerable,
          get(): unknown {
            if (value === true && managing() && (pointersHeld() || performance.now() - lastMoveAt < t.shadowSettleMs)) {
              held = true;
              if (!shadowTimer) shadowTimer = window.setTimeout(settle, t.worldPollMs);
              return false;
            }
            return value;
          },
          set(v: unknown) { value = v; }
        });
        m.restore.push(() => {
          if (shadowTimer) window.clearTimeout(shadowTimer);
          Object.defineProperty(sm, "needsUpdate", { ...smDesc, value: value || held });
        });
      }

      // Urutan = urutan penerapan: dunia dulu, lalu model, lalu hiasan.
      slot("setWorld", t.worldSettleMs, t.worldMaxDeferMs);
      slot("flushLazy", t.worldSettleMs, t.worldMaxDeferMs);
      if (typeof rawRtrw === "function") {
        slot("updateRtrw", t.rtrwSettleMs, t.rtrwMaxDeferMs, {
          orig: rtrwBuild,
          skip: rtrwSame,
          after: () => {
            callMethod(inst, "placeLabels");
            if (typeof inst.dirty === "boolean") inst.dirty = true;
            if (typeof inst.shadowDirty === "boolean") inst.shadowDirty = true;
          }
        });
      }

      /** `skip`: metode game yang dijadikan no-op selama pemanggilan ini (bangun ulang ganda). */
      const run = (s: Slot, skip?: string): void => {
        const args = s.args;
        s.args = null;
        if (!args) return;
        const undo = skip && typeof inst[skip] === "function" ? override(inst, skip, () => undefined) : null;
        try {
          Reflect.apply(s.orig, inst, args);
          s.after?.();
        } catch (err) {
          console.warn(`[ks grafik] ${s.key}`, err);
        } finally {
          undo?.();
        }
      };
      const due = (s: Slot, now: number): boolean =>
        deferredWorkDue(now, lastMoveAt, s.since, pointersHeld(), s.settleMs, s.maxMs);
      const poll = (): void => {
        timer = 0;
        const now = performance.now();
        let worldRan = false;
        let ran = false;
        for (const s of slots) {
          if (!s.args || !(due(s, now) || !managing())) continue;
          // setWorld barusan membangun bangunan dengan semua model yang sudah dimuat: flushLazy
          // tidak perlu membangunnya ulang (sisa tugasnya tetap jalan).
          run(s, s.key === "flushLazy" && worldRan ? "buildBuildings" : undefined);
          if (s.key === "setWorld") worldRan = true;
          ran = true;
        }
        if (ran) scheduleWarm();
        if (slots.some((s) => s.args)) timer = window.setTimeout(poll, t.worldPollMs);
      };

      // Shader material baru dikompilasi saat pertama terlihat (frame tersendat ketika menggeser ke
      // wilayah lain). Setelah peta dibangun ulang dan kamera diam, kompilasi seluruh adegan di muka.
      let warmTimer = 0;
      let warming = false;
      const warm = (): void => {
        warmTimer = 0;
        if (!managing() || document.hidden || warming) return;
        if (pointersHeld() || performance.now() - lastMoveAt < t.worldSettleMs) {
          scheduleWarm();
          return;
        }
        const renderer = m.renderer;
        const cam = isObj(inst.kameraPeta) ? inst.kameraPeta : inst.camera3;
        if (typeof renderer.compileAsync !== "function" || !isObj(inst.scene) || !isObj(cam)) return;
        warming = true;
        try {
          Promise.resolve(Reflect.apply(renderer.compileAsync as Function, renderer, [inst.scene, cam]))
            .catch(() => undefined)
            .finally(() => { warming = false; });
        } catch {
          warming = false;
        }
      };
      const scheduleWarm = (): void => {
        if (warmTimer) window.clearTimeout(warmTimer);
        warmTimer = window.setTimeout(warm, t.warmDelayMs);
      };
      scheduleWarm();

      m.restore.push(override(inst, "syncCamera", function (...args: unknown[]): unknown {
        lastMoveAt = performance.now();
        return Reflect.apply(origSync, inst, args);
      }));
      for (const s of slots) {
        m.restore.push(override(inst, s.key, function (...args: unknown[]): unknown {
          try {
            if (inst.world && managing() && s.skip?.(args)) {
              s.args = null; // hasil akhirnya sama dengan yang sudah terpasang
              return undefined;
            }
          } catch { /* periksa gagal: lanjut seperti biasa */ }
          // Dunia pertama (belum ada peta), tab tersembunyi, atau sudah waktunya: langsung.
          const idle = !pointersHeld() && performance.now() - lastMoveAt >= s.settleMs;
          if (!inst.world || !managing() || document.hidden || (!s.args && idle)) {
            s.args = null;
            return Reflect.apply(s.orig, inst, args);
          }
          if (!s.args) s.since = performance.now();
          s.args = args;
          if (!timer) timer = window.setTimeout(poll, t.worldPollMs);
          return undefined;
        }));
      }
      // Dilepas: data yang masih ditahan langsung diterapkan dengan fungsi game.
      m.restore.push(() => {
        if (timer) window.clearTimeout(timer);
        if (warmTimer) window.clearTimeout(warmTimer);
        timer = 0;
        warmTimer = 0;
        for (const s of slots) run(s);
      });
    }

    /** Pasang tambalan resolusi & FPS (mode Optimal/Ringan). */
    function patch(m: Tracked): void {
      if (m.restore.length) return;
      const wanted = Number(callMethod(m.renderer, "getPixelRatio"));
      if (wanted > 0) m.wanted = wanted;
      m.applied = m.wanted;
      // Permintaan game (kualitas jalan-jalan, foto) dicatat sebagai `wanted`; getPixelRatio
      // mengembalikan `wanted` agar foto yang menyimpan & memulihkan rasio tidak ikut turun.
      m.restore.push(override(m.renderer, "setPixelRatio", function (v: unknown): void {
        if (isFiniteNum(v) && v > 0) m.wanted = v;
        m.applied = NaN;
        applyPixelRatio(m, false);
      }));
      m.restore.push(override(m.renderer, "getPixelRatio", () => m.wanted));
      patchFrameGate(m);
      try { patchWorldDeferral(m); } catch { /* instance peta tidak terduga: tanpa penundaan */ }
      applyPixelRatio(m, true);
      syncShadows(m);
    }

    /** Lepas tambalan. */
    function unpatch(m: Tracked): void {
      if (!m.restore.length) return;
      for (const undo of m.restore.reverse()) {
        try { undo(); } catch { /* objek game berubah */ }
      }
      m.restore = [];
      syncShadows(m);
      if (m.canvas.isConnected && m.applied !== m.wanted) {
        try {
          Reflect.apply(m.origSet, m.renderer, [m.wanted]);
          callMethod(m.inst, "resize");
          if (typeof m.inst.dirty === "boolean") m.inst.dirty = true;
        } catch { /* renderer sudah dibuang */ }
      }
      m.applied = m.wanted;
    }

    function track(canvas: Element, inst: Obj): void {
      const renderer = inst.renderer as Obj;
      const wanted = Number(Reflect.apply(renderer.getPixelRatio as Function, renderer, []));
      const m: Tracked = {
        inst, renderer, canvas, kind: sceneKind(inst, canvas),
        wanted: wanted > 0 ? wanted : 1, applied: wanted, origSet: renderer.setPixelRatio as Function, restore: [],
        shadowPrev: null
      };
      scenes.set(canvas, m);
      if (managing()) patch(m);
    }

    function forgetAll(): void {
      for (const m of scenes.values()) unpatch(m);
      scenes.clear();
      loadCap = Infinity;
      monitor.reset();
    }

    function scan(): void {
      // Adegan ditutup: renderer & instance milik game dibuang bersama kanvasnya.
      for (const [canvas, m] of scenes) {
        if (!canvas.isConnected) scenes.delete(canvas);
        else syncShadows(m); // game bisa menyalakan bayangan lagi (kualitas jalan-jalan)
      }
      for (const canvas of Array.from(document.querySelectorAll("canvas"))) {
        if (scenes.has(canvas)) continue;
        const n = attempts.get(canvas) ?? 0;
        if (n >= t.scanAttempts) continue;
        attempts.set(canvas, n + 1);
        try {
          const inst = findOwner(canvas);
          if (inst) track(canvas, inst);
        } catch { /* fiber/instance game tidak terduga */ }
      }
    }

    function frame(now: number): void {
      raf = 0;
      monitor.sample(now, lastFrameAt ? now - lastFrameAt : 0);
      lastFrameAt = now;
      const step = managing() ? monitor.decide(now) : 0;
      if (step !== 0 && scenes.size) {
        let current = 0;
        let maxWanted = 0;
        for (const m of scenes.values()) {
          if (Number.isFinite(m.applied)) current = Math.max(current, m.applied);
          maxWanted = Math.max(maxWanted, m.wanted);
        }
        const next = nextLoadCap(loadCap, step, current || maxWanted, maxWanted);
        if (next !== loadCap) {
          loadCap = next;
          for (const m of scenes.values()) applyPixelRatio(m, true);
        }
      }
      if (running()) raf = requestAnimationFrame(frame);
    }

    const running = (): boolean => managing() && scenes.size > 0 && !document.hidden;

    function syncLoop(): void {
      if (running() && !raf) {
        lastFrameAt = 0;
        monitor.reset();
        raf = requestAnimationFrame(frame);
      } else if (!running() && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    }

    function syncGameRingan(): void {
      try {
        if (cfg.mode === "ringan") {
          if (localStorage.getItem(GAME_RINGAN_KEY) !== "1") {
            localStorage.setItem(GAME_RINGAN_KEY, "1");
            localStorage.setItem(GAME_RINGAN_MARK_KEY, "1");
          }
        } else if (localStorage.getItem(GAME_RINGAN_MARK_KEY) === "1") {
          localStorage.removeItem(GAME_RINGAN_MARK_KEY);
          if (localStorage.getItem(GAME_RINGAN_KEY) === "1") localStorage.removeItem(GAME_RINGAN_KEY);
        }
      } catch { /* storage diblokir */ }
    }

    function applyConfig(next: GrafikConfig): void {
      cfg = next;
      configured = true;
      try { localStorage.setItem(MODE_CACHE_KEY, cfg.mode); } catch { /* storage diblokir */ }
      syncGameRingan();
      if (!managing()) forgetAll();
      else {
        for (const m of scenes.values()) {
          if (managing()) {
            patch(m);
            applyPixelRatio(m, true);
            syncShadows(m);
          } else unpatch(m);
        }
        if (!managing()) loadCap = Infinity;
        scan();
      }
      syncLoop();
    }

    life.listen<CustomEvent<unknown>>(window, "ks_grafik_config", (e) => {
      const next = parseGrafikConfig(e.detail);
      if (next) applyConfig(next);
    });
    // Adegan yang dimuat selagi tab tersembunyi ditambal begitu tab terlihat, tanpa menunggu pindai berikutnya.
    life.listen(document, "visibilitychange", () => {
      if (managing() && !document.hidden) scan();
      syncLoop();
    });
    life.interval(() => {
      if (!managing() || document.hidden) return;
      scan();
      syncLoop();
    }, t.scanMs);
    life.add(() => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      forgetAll();
    });

    window.dispatchEvent(new CustomEvent("ks_grafik_request"));
  });
}
