// Penguraian respons API game untuk fitur mancing (/api/game/me, /api/pancing/kru, /api/teman).
// Murni: tanpa fetch/DOM. Semua respons tidak tepercaya; setiap field diperiksa tipenya sebelum
// dipakai content script.
import type { FriendSearchResult, Teman, TemanData } from "./crew.ts";

export type JsonRecord = Record<string, unknown>;

export const rec = (value: unknown): JsonRecord | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;

/** Teks dari string/angka; selain itu "". */
export const str = (value: unknown): string => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/** Angka berhingga, atau `fallback`. */
export const num = (value: unknown, fallback = 0): number => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n : fallback;
};

export const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Pesan galat dari badan respons API game (`error.message` / `message`), atau `HTTP <status>`. */
export function apiErrorMessage(body: unknown, status: number): string {
  const b = rec(body);
  return str(rec(b?.error)?.message) || str(b?.message) || `HTTP ${status}`;
}

/** Pesan dari nilai `catch` yang tidak diketahui tipenya. */
export const errorMessage = (err: unknown, fallback: string): string =>
  (err instanceof Error && err.message) || str(rec(err)?.message) || fallback;

/** Nickname pemain dari /api/game/me (beberapa bentuk respons pernah terlihat). */
export function parseMeNickname(body: unknown): string {
  const b = rec(body);
  const profile = rec(b?.profile);
  return (str(profile?.nickname) || str(b?.nickname) || str(profile?.nama) || str(b?.nama)).trim();
}

/** Daftar teman untuk ajakan kru (GET /api/pancing/kru?teman=1 → `teman`). */
export function parseTemanList(body: unknown): Teman[] {
  const out: Teman[] = [];
  for (const item of arr(rec(body)?.teman)) {
    const t = rec(item);
    const id = str(t?.id);
    if (!t || !id) continue;
    out.push({ id, nama: str(t.nama), online: Boolean(t.online), diLaut: Boolean(t.diLaut) });
  }
  return out;
}

const nickList = (value: unknown) => arr(value).map((v) => rec(v)).filter((v): v is JsonRecord => v !== null);

/** GET /api/teman: permintaan masuk/keluar & daftar teman. */
export function parseTemanData(body: unknown): TemanData {
  const b = rec(body);
  const data: TemanData = {
    incoming: nickList(b?.incoming).map((r) => ({ id: str(r.id), nickname: str(r.nickname) })),
    outgoing: nickList(b?.outgoing).map((r) => ({ nickname: str(r.nickname) })),
    friends: nickList(b?.friends).map((r) => ({ nickname: str(r.nickname) }))
  };
  if (b?.allowed === false) data.allowed = false;
  return data;
}

/** GET /api/teman/cari → `results`. */
export function parseFriendSearch(body: unknown): FriendSearchResult[] {
  return nickList(rec(body)?.results).map((r) => ({ id: str(r.id), nickname: str(r.nickname), state: str(r.state), plotId: r.plotId }));
}

/** Detail event `ks_kru_log_dump_result` dari game-bridge: daftar entri log (objek). */
export function parseKruLogEntries(detail: unknown): JsonRecord[] {
  return nickList(rec(detail)?.entries);
}
