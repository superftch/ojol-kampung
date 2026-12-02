// Hook Object.prototype untuk menangkap instance engine game saat kelasnya memasang metode
// (`obj.posisi = fn`, dst.). Setter membungkus fungsi game: fungsi asli selalu dipanggil dulu dan
// hasilnya dikembalikan apa adanya; sesudahnya `sink` (bila fitur aktif) menerima instance + hasil.
//
// Properti prototipe tidak bisa dicabut dengan aman (objek game yang sudah terpasang membaca
// metodenya lewat getter), jadi stop() hanya melepas sink: pembungkus menjadi pass-through.
import { isObj, type Obj } from "./guards.ts";

export interface HookSink {
  /** Scene diving: keadaan() dipanggil. */
  keadaan(self: Obj, res: unknown): void;
  /** Scene diving atau kapal mancing: posisi() dipanggil. */
  posisi(self: Obj, res: unknown): void;
  /** tandaiBuka()/hasilKerang(): status kerang mungkin berubah. */
  shells(self: Obj): void;
  /** Scene TPU / Rumah Mbah Rukmi: keadaanUsil() dipanggil. */
  tpu(self: Obj, res: unknown): void;
  /** Peta desa 3D: walkPose()/setWalkNav()/setKemudi() dipanggil. */
  village(self: Obj): void;
  warn(message: string, error: unknown): void;
}

type HookKind = "keadaan" | "posisi" | "shells" | "tpu" | "village";

/** Nama metode game -> [slot penyimpanan di instance, jenis hook]. Nama slot sama dengan versi lama. */
export const PROTOTYPE_HOOKS: ReadonlyArray<readonly [method: string, slot: string, kind: HookKind]> = [
  ["keadaan", "__ks_keadaan_fn", "keadaan"],
  ["posisi", "__ks_posisi_fn", "posisi"],
  ["tandaiBuka", "__ks_tandaibuka_fn", "shells"],
  ["hasilKerang", "__ks_hasilkerang_fn", "shells"],
  // 1c. TPU Scene (Rumah Mbah Rukmi & Cari Pusaka)
  ["keadaanUsil", "__ks_keadaan_usil_fn", "tpu"],
  // 1d. Village 3D Map (Peta Desa & Auto-Ojol Mode Kendarai)
  ["walkPose", "__ks_walkpose_fn", "village"],
  ["setWalkNav", "__ks_setwalknav_fn", "village"],
  ["setKemudi", "__ks_setkemudi_fn", "village"]
];

let sink: HookSink | null = null;
let installed = false;

function notify(kind: HookKind, self: Obj, res: unknown): void {
  const s = sink;
  if (!s) return;
  try {
    switch (kind) {
      case "keadaan": s.keadaan(self, res); break;
      case "posisi": s.posisi(self, res); break;
      case "shells": s.shells(self); break;
      case "tpu": s.tpu(self, res); break;
      case "village": s.village(self); break;
    }
  } catch { /* data game tidak terduga: jangan ganggu pemanggil game */ }
}

/** Bungkus fungsi game; notifikasi village terjadi sebelum fungsi asli (sama dengan versi lama). */
export function wrapGameMethod(fn: Function, kind: HookKind) {
  return function (this: unknown, ...args: unknown[]): unknown {
    if (kind === "village") {
      if (isObj(this)) notify(kind, this, undefined);
      return Reflect.apply(fn, this, args) as unknown;
    }
    const res: unknown = Reflect.apply(fn, this, args);
    if (isObj(this)) notify(kind, this, res);
    return res;
  };
}

/** Pasang hook (sekali per realm) dan arahkan notifikasi ke `next`. Mengembalikan pelepas sink. */
export function installPrototypeHooks(next: HookSink, proto: object = Object.prototype): () => void {
  sink = next;
  if (!installed) {
    installed = true;
    try {
      for (const [method, slot, kind] of PROTOTYPE_HOOKS) {
        Object.defineProperty(proto, method, {
          configurable: true,
          enumerable: false,
          get(this: Obj): unknown {
            return this[slot];
          },
          set(this: Obj, value: unknown) {
            // Nilai bukan fungsi disimpan apa adanya (versi lama membungkusnya jadi fungsi rusak).
            this[slot] = typeof value === "function" ? wrapGameMethod(value, kind) : value;
          }
        });
      }
    } catch (e) {
      next.warn("[DivingRadar] Prototype hook error:", e);
    }
  }
  return () => {
    if (sink === next) sink = null;
  };
}
