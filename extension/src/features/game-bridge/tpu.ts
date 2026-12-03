// Jembatan scene TPU & Rumah Mbah Rukmi: data posisi live (ks_tpu_data_update) dan perintah stik /
// teleport dari content script TPU. Builder & parser murni; install memasang listener perintah.
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { getInstance } from "./globals.ts";
import { callMethod, isNum, isObj, type Obj } from "./guards.ts";

export interface TpuData {
  x: number;
  y: number;
  yaw: number;
  diDalam?: boolean;
  sibuk?: boolean;
  jam?: unknown;
  terang?: unknown;
  geledahId: unknown;
  bukaK: unknown;
}

/** Data dari hasil keadaanUsil(); null bila hasil tanpa x/y angka. */
export function tpuDataFromKeadaan(self: Obj, res: unknown): TpuData | null {
  if (!isObj(res) || !isNum(res.x) || !isNum(res.y)) return null;
  return {
    x: res.x,
    y: res.y,
    yaw: isNum(res.yaw) ? res.yaw : 0,
    diDalam: Boolean(res.diDalam),
    sibuk: Boolean(res.sibuk),
    jam: res.jam,
    terang: res.terang,
    geledahId: self.geledahId || null,
    bukaK: self.bukaK || 0
  };
}

/** Data dari instance (inst.me = posisi pemain); null bila me tanpa x/y angka. */
export function tpuDataFromInstance(inst: Obj): TpuData | null {
  const me = isObj(inst.me) ? inst.me : null;
  if (!me || !isNum(me.x) || !isNum(me.y)) return null;
  return {
    x: me.x,
    y: me.y,
    yaw: isNum(inst.yaw) ? inst.yaw : 0,
    geledahId: inst.geledahId || null,
    bukaK: inst.bukaK || 0
  };
}

/** Instance scene TPU dari ref React fiber. */
export const isTpuFiberInstance = (inst: Obj): boolean => isObj(inst.me) && typeof inst.me.x === "number";

/** Detail ks_tpu_set_stick: turn/forward angka hingga (selain itu 0). */
export function parseTpuStick(v: unknown): { turn: number; forward: number } {
  const d = isObj(v) ? v : {};
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  return { turn: n(d.turn), forward: n(d.forward) };
}

/** Detail ks_tpu_teleport: x/y angka wajib, h opsional (selain angka = null). */
export function parseTpuTeleport(v: unknown): { x: number; y: number; h: number | null } | null {
  if (!isObj(v) || !isNum(v.x) || !isNum(v.y)) return null;
  return { x: v.x, y: v.y, h: isNum(v.h) ? v.h : null };
}

export function installTpuCommands(life: Lifecycle): void {
  life.listen<CustomEvent<unknown>>(window, "ks_tpu_set_stick", (e) => {
    const inst = getInstance("tpu");
    if (!isObj(inst) || typeof inst.setStick !== "function") return;
    const { turn, forward } = parseTpuStick(e.detail);
    try {
      callMethod(inst, "setStick", turn, forward);
      // Stik game relatif terhadap yaw kamera, dan kamera ikut berputar ke arah jalan (step(): ikutAt).
      // Tahan auto-follow selama autopilot menyetir agar arah stik = arah rute (seperti saat kamera ditarik).
      if ((turn !== 0 || forward !== 0) && isNum(inst.ikutAt)) inst.ikutAt = performance.now() + 400;
    } catch { /* scene TPU sedang dibongkar */ }
  });

  life.listen<CustomEvent<unknown>>(window, "ks_tpu_teleport", (e) => {
    const inst = getInstance("tpu");
    const t = parseTpuTeleport(e.detail);
    if (!isObj(inst) || typeof inst.teleport !== "function" || !t) return;
    try { callMethod(inst, "teleport", t.x, t.y, t.h); } catch { /* scene TPU sedang dibongkar */ }
  });
}
