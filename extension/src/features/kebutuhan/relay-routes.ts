// Allowlist relay auto kebutuhan (logika murni). Worker server memutuskan; extension hanya menjalankan
// request game yang cocok di sini dari tab game milik pengguna. Wajib sama dengan RELAY_ROUTES di
// app/integrations/kampung/relay.py (ditegakkan tests/integration/test_kebutuhan_relay.py).
// Ini batas keamanan: jangan membuatnya menjadi proxy URL bebas.

export const RELAY_PROTOCOL_VERSION = 1;
/** Batas ukuran body balasan (karakter), sama dengan MAX_RELAY_BODY server. */
export const MAX_RELAY_BODY = 2_000_000;

export type RelayMethod = "GET" | "POST";

export const RELAY_ROUTES: readonly (readonly [RelayMethod, string])[] = [
  ["GET", String.raw`/api/game/me`],
  ["GET", String.raw`/api/time`],
  ["GET", String.raw`/api/ojol`],
  ["GET", String.raw`/api/kebutuhan`],
  ["GET", String.raw`/api/kebutuhan\?tempat=fisik`],
  ["GET", String.raw`/api/tujuan`],
  ["GET", String.raw`/api/bpjs`],
  ["GET", String.raw`/api/shops/[a-f0-9-]{36}`],
  ["GET", String.raw`/api/facilities/[a-f0-9-]{36}`],
  ["GET", String.raw`/api/minigame\?projectId=[a-f0-9-]{36}&game=[a-zA-Z0-9_-]+`],
  ["POST", String.raw`/api/shops/[a-f0-9-]{36}/buy`],
  ["POST", String.raw`/api/facilities/[a-f0-9-]{36}/(?:use|kuis|kegiatan)`],
  ["POST", String.raw`/api/minigame`],
  ["POST", String.raw`/api/rumah/kamar-mandi`],
  ["POST", String.raw`/api/bpjs/bayar`]
];

const COMPILED = RELAY_ROUTES.map(([method, pattern]) => [method, new RegExp(`^(?:${pattern})$`)] as const);

/** `target` = path + query mentah, relatif ke origin game. */
export function relayAllowed(method: unknown, target: unknown): target is string {
  if (method !== "GET" && method !== "POST") return false;
  if (typeof target !== "string" || target.length > 300 || target.includes("..") || target.includes("//")) return false;
  return COMPILED.some(([m, re]) => m === method && re.test(target));
}

export interface RelayRequest {
  id: string;
  method: RelayMethod;
  path: string;
  body?: string;
}

/** Pesan `req` dari server (tidak tepercaya). Null bila bentuk salah atau di luar allowlist. */
export function parseRelayRequest(message: unknown): RelayRequest | null {
  if (typeof message !== "object" || message === null) return null;
  const m = message as Record<string, unknown>;
  if (m.type !== "req" || typeof m.id !== "string" || !/^[a-f0-9]{32}$/.test(m.id)) return null;
  if (!relayAllowed(m.method, m.path)) return null;
  const method = m.method as RelayMethod;
  if (m.body !== undefined && (typeof m.body !== "string" || method !== "POST" || m.body.length > MAX_RELAY_BODY)) return null;
  const req: RelayRequest = { id: m.id, method, path: m.path as string };
  if (typeof m.body === "string") req.body = m.body;
  return req;
}

export interface RelayResult {
  code: number;
  contentType?: string;
  body: string;
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Jalankan satu request relay dari tab game: fetch same-origin dengan cookie dan header asli browser.
 * Allowlist diperiksa ulang di sini (pertahanan berlapis). Redirect tidak diikuti (status 0 = opaqueredirect).
 */
export async function executeRelayRequest(req: RelayRequest, fetchImpl: FetchLike): Promise<RelayResult | { error: string }> {
  if (!relayAllowed(req.method, req.path)) return { error: "rejected" };
  const init: RequestInit = { method: req.method, credentials: "same-origin", redirect: "manual", cache: "no-store" };
  if (req.method === "POST") {
    init.headers = { "Content-Type": "application/json" };
    if (req.body !== undefined) init.body = req.body;
  }
  let response: Response;
  try {
    response = await fetchImpl(req.path, init);
  } catch {
    return { error: "network" };
  }
  let body = "";
  try {
    body = await response.text();
  } catch {
    return { error: "read" };
  }
  if (body.length > MAX_RELAY_BODY) return { error: "too_large" };
  const result: RelayResult = { code: response.type === "opaqueredirect" ? 0 : response.status, body };
  const contentType = response.headers.get("content-type");
  if (contentType) result.contentType = contentType.slice(0, 200);
  return result;
}
