// Klasifikasi pasif request/response /api/pancing, /api/pancing/kru, dan /api/kantor yang dikirim
// halaman game sendiri (diamati lewat pembungkus fetch di fetch-observer.ts). Modul murni: body
// request dan JSON respons tidak tepercaya dan diperiksa bentuknya di sini.
import { isObj, type Obj } from "./guards.ts";

export type FetchRoute = "pancing" | "pancing-kru" | "kantor" | null;

/** Rute yang diamati untuk POST; null bila bukan POST atau bukan endpoint yang diamati. */
export function classifyFetchRoute(method: string, url: string): FetchRoute {
  if (method !== "POST") return null;
  if (/\/api\/pancing\/kru(?:\?|$)/.test(url)) return "pancing-kru";
  if (/\/api\/kantor(?:\?|$)/.test(url)) return "kantor";
  if (/\/api\/pancing(?:\?|$)/.test(url)) return "pancing";
  return null;
}

/** URL dan metode dari argumen fetch (string, Request, atau objek mirip). */
export function describeFetchCall(input: unknown, init: unknown): { url: string; method: string } {
  const url = typeof input === "string" ? input : (isObj(input) && input.url ? String(input.url) : "");
  const initMethod = isObj(init) ? init.method : undefined;
  const inputMethod = isObj(input) ? input.method : undefined;
  const method = String(initMethod || inputMethod || "GET").toUpperCase();
  return { url, method };
}

/** Body JSON string dari init fetch; selain objek JSON dianggap {}. */
export function parseJsonBody(init: unknown): Obj {
  if (!isObj(init) || typeof init.body !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(init.body);
    return isObj(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Umpan terakhir per lemparan, agar respons cek/dimakan tanpa field umpan tetap tahu umpannya. */
export interface CastMemory { byId: Map<string, string>; last: string }
export const createCastMemory = (): CastMemory => ({ byId: new Map(), last: "" });

export interface CastStartedDetail { id: unknown; umpan: string; kail: number }
export interface BaitLostDetail {
  id: unknown;
  reason: string;
  source: string;
  message?: string;
  berhasil?: boolean | undefined;
  umpan: string;
}

export interface PancingOutcome { castStarted: CastStartedDetail | null; baitLost: BaitLostDetail | null }

const LOST_CEK_STATUS = new Set(["DIMAKAN", "LEPAS", "PUTUS", "GAGAL", "HABIS"]);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Event umpan dari satu respons POST /api/pancing yang sukses. `mem` diperbarui (umpan per id).
 * Bentuk detail sama dengan versi lama: konsumen di content script mancing bergantung padanya.
 */
export function classifyPancingResponse(reqBody: Obj, data: unknown, mem: CastMemory): PancingOutcome {
  const out: PancingOutcome = { castStarted: null, baitLost: null };
  if (!isObj(data)) return out;
  const lemparan = isObj(data.lemparan) ? data.lemparan : null;
  const aksi = String(reqBody.aksi || "").toLowerCase();
  const castId: unknown = lemparan?.id || reqBody.id || "";
  const rawUmpan = str(reqBody.umpan) || str(lemparan?.umpan);
  const idKey = castId ? String(castId) : "";
  if (rawUmpan) {
    mem.last = rawUmpan;
    if (idKey) mem.byId.set(idKey, rawUmpan);
  }
  const umpan = rawUmpan || (idKey && mem.byId.get(idKey)) || mem.last || "";
  const statusUpper = String(lemparan?.status || "").toUpperCase();

  if (aksi === "lempar" && umpan) {
    const kail = Math.max(1, Math.min(3, Math.round(Number(reqBody.kail)) || 1));
    out.castStarted = { id: castId, umpan, kail };
  }

  if (data.dimakan) {
    const d = data.dimakan;
    const message = typeof d === "string" ? d : (isObj(d) ? str(d.pesan) || str(d.nama) : "");
    out.baitLost = { id: castId, reason: "dimakan", source: aksi || "cek", message, umpan };
  } else if (aksi === "tarik" && data.hasil && data.hasil !== "dapat") {
    out.baitLost = {
      id: castId,
      reason: String(data.hasil).toLowerCase(),
      source: "tarik",
      berhasil: typeof reqBody.berhasil === "boolean" ? reqBody.berhasil : undefined,
      umpan
    };
  } else if (aksi === "cek" && statusUpper === "KOSONG") {
    out.baitLost = { id: castId, reason: "dimakan", source: "cek", umpan };
  } else if (aksi === "cek" && LOST_CEK_STATUS.has(statusUpper)) {
    out.baitLost = { id: castId, reason: statusUpper === "DIMAKAN" ? "dimakan" : "lepas_cek", source: "cek", umpan };
  } else if (aksi === "batal") {
    out.baitLost = { id: castId, reason: "batal", source: "batal", umpan };
  }
  return out;
}

/** Pesan galat/info dari respons /api/pancing/kru untuk log kru. */
export function kruResponseMessage(d: unknown): unknown {
  if (!isObj(d)) return null;
  const err = isObj(d.error) ? d.error : null;
  return err?.message || d.message || null;
}
