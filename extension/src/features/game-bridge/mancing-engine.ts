// Penjaga & pembaca engine kapal mancing milik game (dunia halaman). Tanpa DOM dan chrome: hanya
// membaca/menambal instance game yang tidak tepercaya, jadi semua akses diperiksa bentuknya.
import { extractOtherMancingBoats, type OtherBoat } from "./mancing-boats.ts";
import { callMethod, clamp, isKeySet, isNum, isObj, numOr, type Obj } from "./guards.ts";

export interface MancingData {
  x: number;
  z: number;
  h: number;
  laju: number;
  titik: unknown[];
  others: OtherBoat[];
  hasSetInput: boolean;
  hasIkanAnim: boolean;
}

export interface MancingPose { x: number; z: number; h?: unknown; laju?: unknown }

/** Hasil posisi() kapal; null bila bukan objek dengan x/z angka. */
export function readMancingPose(res: unknown): MancingPose | null {
  if (!isObj(res) || !isNum(res.x) || !isNum(res.z)) return null;
  return { x: res.x, z: res.z, h: res.h, laju: res.laju };
}

/** Data live kapal untuk ks_mancing_data_update. `fallbackTitik` dipakai bila instance tanpa titik. */
export function buildMancingData(inst: Obj, pose: MancingPose, fallbackTitik: unknown[] = []): MancingData {
  return {
    x: pose.x,
    z: pose.z,
    h: numOr(pose.h, 0),
    laju: numOr(pose.laju, 0),
    titik: Array.isArray(inst.titik) ? inst.titik : fallbackTitik,
    others: extractOtherMancingBoats(boatSources(inst)),
    hasSetInput: typeof inst.setInput === "function",
    hasIkanAnim: Boolean(inst.ikan)
  };
}

type BoatSource = Parameters<typeof extractOtherMancingBoats>[0];

function boatSources(inst: Obj): BoatSource {
  const pick = (v: unknown): unknown[] | Obj | null => (Array.isArray(v) ? v : isObj(v) ? v : null);
  return { teman: pick(inst.teman), warga: pick(inst.warga), lain: pick(inst.lain), pemain: pick(inst.pemain) };
}

/** Instance kapal mancing dari ref React fiber (kelas H game). */
export function isMancingFiberInstance(inst: Obj): boolean {
  return typeof inst.posisi === "function" && Boolean(inst.perahu || typeof inst.laju === "number" || typeof inst.h === "number");
}

/** Detail ks_mancing_steer: gas/belok angka (selain angka = 0). */
export function parseSteerDetail(detail: unknown): { gas: number; belok: number } {
  const d = isObj(detail) ? detail : {};
  return { gas: isNum(d.gas) ? d.gas : 0, belok: isNum(d.belok) ? d.belok : 0 };
}

/** Kemudi analog setInput bila ada; selain itu tombol w/a/d pada instance.keys. */
export function applyMancingSteer(inst: Obj, gas: number, belok: number): void {
  const g = clamp(gas, -1, 1);
  const b = clamp(belok, -1, 1);
  const keys = inst.keys;
  if (typeof inst.setInput === "function") {
    callMethod(inst, "setInput", { gas: g, belok: b });
    // Bersihkan keys agar tidak bertabrakan dengan analog setInput
    if (isKeySet(keys)) {
      keys.delete("w");
      keys.delete("a");
      keys.delete("d");
    }
  } else if (isKeySet(keys)) {
    if (g > 0.05) keys.add("w");
    else keys.delete("w");

    if (b > 0.05) {
      keys.add("a");
      keys.delete("d");
    } else if (b < -0.05) {
      keys.add("d");
      keys.delete("a");
    } else {
      keys.delete("a");
      keys.delete("d");
    }
  }
}

export interface CastLogger { warn(message: string, data: unknown): void }

/**
 * Proteksi anti-macet "⏳ Lempar/Celup": race condition buangIkan() & rAF diperlambat saat tab
 * tidak fokus membuat promise lempar tidak pernah selesai. Menyelesaikannya tanpa F5.
 */
export function recoverDeadlockedMancingCast(inst: unknown, force: boolean, log: CastLogger = console): boolean {
  if (!isObj(inst)) return false;
  const kail = isObj(inst.kail) ? inst.kail : null;
  if (!kail || typeof kail.resolve !== "function") return false;
  const tali = isObj(inst.tali) ? inst.tali : null;
  const isClobbered = Boolean(kail.terbang && ((tali && !tali.visible) || inst.fase === "jalan"));
  if (!force && !isClobbered) return false;

  try {
    const resolveFn = kail.resolve;
    kail.resolve = null;
    kail.terbang = false;
    if (typeof kail.lama === "number" && kail.lama > 0) kail.t = kail.lama;
    if (tali) tali.visible = true;
    const pelampung = isObj(inst.pelampung) ? inst.pelampung : null;
    if (pelampung) {
      const pos = isObj(pelampung.position) ? pelampung.position : null;
      if (pos && typeof kail.x === "number" && typeof kail.z === "number") {
        pos.x = kail.x;
        pos.z = kail.z;
      }
      pelampung.visible = true;
    }
    inst.fase = "tunggu";
    Reflect.apply(resolveFn, undefined, [{ x: kail.x, z: kail.z }]);
    log.warn("[AutoMancing] Memulihkan promise lempar/celup macet tanpa F5", { clobbered: isClobbered, forced: force, mode: kail.mode });
    return true;
  } catch (err) {
    log.warn("[AutoMancing] Gagal memulihkan lempar macet:", err);
    return false;
  }
}

function disposeFishMesh(scene: unknown, ikan: Obj): void {
  try {
    if (ikan.g && hasRemove(scene)) callMethod(scene, "remove", ikan.g);
    const g = ikan.g;
    if (isObj(g) && typeof g.traverse === "function") {
      callMethod(g, "traverse", (node: unknown) => {
        if (!isObj(node)) return;
        try {
          callMethod(node.geometry, "dispose");
          const mat = node.material;
          if (Array.isArray(mat)) {
            for (const m of mat) callMethod(m, "dispose");
          } else {
            callMethod(mat, "dispose");
          }
        } catch { /* geometri game sudah dibuang */ }
      });
    }
  } catch { /* scene game sedang dibongkar */ }
}

const hasRemove = (v: unknown): boolean => isObj(v) && typeof v.remove === "function";

const fallbackTimers = new WeakMap<object, ReturnType<typeof setTimeout>>();

export interface CastGuardTimers {
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(handle: ReturnType<typeof setTimeout>): void;
}

const defaultTimers: CastGuardTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h)
};

/**
 * Tambal buangIkan()/lempar() instance sekali (penanda __ks_cast_guard_patched). Saat `isActive()`
 * false (fitur dihentikan) pembungkus meneruskan langsung ke fungsi asli game.
 */
export function patchMancingCastGuard(inst: unknown, isActive: () => boolean, timers: CastGuardTimers = defaultTimers): void {
  if (!isObj(inst) || inst.__ks_cast_guard_patched) return;
  const origBuangIkan = typeof inst.buangIkan === "function" ? inst.buangIkan : null;
  const origLempar = typeof inst.lempar === "function" ? inst.lempar : null;
  if (!origBuangIkan && !origLempar) return;
  inst.__ks_cast_guard_patched = true;

  if (origBuangIkan) {
    inst.buangIkan = function (this: unknown, ...args: unknown[]): unknown {
      if (isActive() && isObj(this)) {
        // Cegah bug game: saat selesaiIkan() selesai di tengah lemparan baru, buangIkan() tidak boleh
        // menyembunyikan tali & memanggil selesaiGulung() yang menggantung await l.lempar() selamanya.
        const kail = isObj(this.kail) ? this.kail : null;
        const castInFlight = Boolean(kail && (kail.terbang || typeof kail.resolve === "function"));
        if (castInFlight) {
          if (isObj(this.ikan)) {
            disposeFishMesh(this.scene, this.ikan);
            this.ikan = null;
          } else if (this.ikan) {
            this.ikan = null;
          }
          return undefined;
        }
      }
      return Reflect.apply(origBuangIkan, this, args) as unknown;
    };
  }

  if (origLempar) {
    inst.lempar = function (this: unknown, ...args: unknown[]): unknown {
      if (!isActive() || !isObj(this)) return Reflect.apply(origLempar, this, args) as unknown;
      // Selesaikan pembersihan objek ikan sebelumnya sebelum lemparan baru dimulai
      // agar tidak bentrok terutama saat Chrome tidak fokus (rAF diperlambat).
      if (this.ikan && origBuangIkan) {
        try { Reflect.apply(origBuangIkan, this, []); } catch { /* biarkan lemparan tetap jalan */ }
      }
      const promise: unknown = Reflect.apply(origLempar, this, args);
      try {
        const self = this;
        const kail = isObj(self.kail) ? self.kail : null;
        const expectedResolve = kail && typeof kail.resolve === "function" ? kail.resolve : null;
        const lamaMs = kail && typeof kail.lama === "number" && kail.lama > 0 ? kail.lama * 1000 : 1450;
        if (expectedResolve) {
          const prev = fallbackTimers.get(self);
          if (prev !== undefined) timers.clearTimeout(prev);
          const fallbackDelayMs = Math.max(3200, Math.round(lamaMs + 1800));
          fallbackTimers.set(self, timers.setTimeout(() => {
            fallbackTimers.delete(self);
            const k = isObj(self.kail) ? self.kail : null;
            if (isActive() && k && k.resolve === expectedResolve) recoverDeadlockedMancingCast(self, true);
          }, fallbackDelayMs));
        }
      } catch { /* instance game berubah bentuk */ }
      return promise;
    };
  }
}
