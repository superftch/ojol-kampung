// Log diagnostik Naik bareng (mancing): ring buffer 400 entri yang disalin dari HUD mancing lewat
// event ks_kru_log_dump, plus pengamat kapal kapten saat menumpang (Numpang).
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { exposeKruLogPush, kruLogBuffer } from "./globals.ts";
import { isMapLike, isObj, type Obj } from "./guards.ts";
import { repairNumpangCaptainCode } from "./mancing-boats.ts";

export const KRU_LOG_MAX = 400;

export type KruLog = (type: string, data?: Record<string, unknown>) => void;

/** Tambahkan entri ke buffer dan pangkas ke `max` entri terakhir. */
export function pushKruLog(buf: unknown[], type: string, data: Record<string, unknown>, at: Date, max = KRU_LOG_MAX): void {
  buf.push({ t: at.toISOString(), type, ...data });
  if (buf.length > max) buf.splice(0, buf.length - max);
}

/** Nama kapten dari detail ks_kru_kapten (selain string/angka dianggap kosong). */
export function parseKaptenNama(detail: unknown): string {
  const nama = isObj(detail) ? detail.nama : undefined;
  return typeof nama === "string" || typeof nama === "number" ? String(nama || "") : "";
}

export interface KruRuntime {
  log: KruLog;
  /** Nama kapten terakhir dari /api/pancing/kru. */
  kaptenNama(): string;
}

export function installKruLog(life: Lifecycle): KruRuntime {
  const buf = kruLogBuffer();
  const log: KruLog = (type, data = {}) => pushKruLog(buf, type, data, new Date());
  exposeKruLogPush(log);
  life.add(() => exposeKruLogPush(undefined));

  // Realtime mancing game di-stop() saat document.hidden (tab lain, jendela di-minimize, atau di macOS
  // jendela tertutup penuh jendela lain). Catat perubahannya agar terlihat kapan kapten/penumpang
  // "hilang" dari realtime.
  life.listen(document, "visibilitychange", () => {
    if (!/\/mancing/.test(location.pathname)) return;
    log("visibility", { state: document.visibilityState, focus: document.hasFocus() });
  });
  life.listen(window, "ks_kru_log_dump", () => {
    window.dispatchEvent(new CustomEvent("ks_kru_log_dump_result", { detail: { entries: buf.slice() } }));
  });
  // Nama kapten dari /api/pancing/kru (dikirim content script mancing) untuk memperbaiki entri kapten tanpa kode
  let kaptenNama = "";
  life.listen<CustomEvent<unknown>>(window, "ks_kru_kapten", (e) => {
    const next = parseKaptenNama(e.detail);
    if (next !== kaptenNama) log("kapten-api", { nama: next || null });
    kaptenNama = next;
  });
  return { log, kaptenNama: () => kaptenNama };
}

interface Peer { nama?: unknown; kode?: unknown; ikut?: unknown; x?: unknown; z?: unknown }

function peersOf(inst: Obj): Peer[] {
  return isMapLike(inst.teman) ? Array.from(inst.teman.values()).filter(isObj) : [];
}

const ikutOf = (t: Peer): Obj | null => (isObj(t.ikut) ? t.ikut : null);

/** Pengamat Numpang: status berkala, mulai/selesai menumpang, perbaikan kode kapten, kapten hilang. */
export function createNumpangWatcher(kru: KruRuntime, page: { hidden(): boolean; hasFocus(): boolean }) {
  let lastKode: unknown = null;
  let lastKaptenSnapAt = 0;
  let lastStatusAt = 0;

  return function watch(inst: unknown, now: number): void {
    if (!isObj(inst)) return;
    const numpang = isObj(inst.numpang) ? inst.numpang : null;
    const kode: unknown = numpang?.kode || null;
    if (now - lastStatusAt > 15000) {
      lastStatusAt = now;
      const peers = peersOf(inst);
      kru.log("status", {
        hidden: page.hidden(),
        focus: page.hasFocus(),
        menumpang: Boolean(kode),
        perahuRealtime: peers.filter((t) => !t.ikut).length,
        penumpangDiKapalku: peers.filter((t) => ikutOf(t)?.kode === inst.kodeSaya && Boolean(t.ikut)).map((t) => t.nama),
        kodeSaya: inst.kodeSaya || null
      });
    }
    if (kode !== lastKode) {
      kru.log(kode ? "numpang-mulai" : "numpang-selesai", { kode, kaptenNama: kru.kaptenNama() || null, hidden: page.hidden() });
      lastKode = kode;
    }
    if (!kode) return;
    const fixed = repairNumpangCaptainCode(inst, kru.kaptenNama());
    if (fixed) kru.log("repair-kode-kapten", { nama: fixed.nama, kode });
    const hilang = typeof inst.kaptenHilangDetik === "number" ? inst.kaptenHilangDetik : 0;
    if (!inst.kaptenTerlihat && hilang > 2 && now - lastKaptenSnapAt > 2000) {
      lastKaptenSnapAt = now;
      const pos: unknown = typeof inst.posisi === "function" ? Reflect.apply(inst.posisi, inst, []) : null;
      const me = isObj(pos) && typeof pos.x === "number" && typeof pos.z === "number" ? { x: pos.x, z: pos.z } : { x: 0, z: 0 };
      kru.log("kapten-tak-terlihat", {
        kode,
        hilangDetik: Math.round(hilang * 10) / 10,
        kaptenNama: kru.kaptenNama() || null,
        hidden: page.hidden(),
        teman: isMapLike(inst.teman)
          ? peersOf(inst).slice(0, 12).map((t) => {
              const ikut = ikutOf(t);
              return {
                nama: t.nama,
                kode: t.kode || null,
                ikut: ikut ? `${String(ikut.kode)}-${String(ikut.kursi)}` : null,
                jarak: typeof t.x === "number" && typeof t.z === "number" ? Math.round(Math.hypot(t.x - me.x, t.z - me.z)) : null
              };
            })
          : null
      });
    }
  };
}
