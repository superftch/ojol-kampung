// Bagian service worker untuk futsal: unggah log laga lengkap (gzip) ke backend.
import type { FutsalUploadResult } from "../../core/messaging/contract.ts";
import type { Handler } from "../../core/messaging/router.ts";
import { GAME_ORIGIN_RE, isOwnTopFrame, timeoutSignal } from "../../core/net.ts";
import { UPLOAD_ERROR_TOO_LARGE } from "./recorder.ts";

const UPLOAD_URL = "https://ojol.jnck.pl/api/extension/futsal/telemetry";
/** Sama dengan batas server (MAX_UPLOAD_BYTES); lebih besar tidak dikirim sama sekali. */
export const MAX_UPLOAD_GZIP_BYTES = 4 * 1024 * 1024;
const UPLOAD_TIMEOUT_MS = 20000;
const LOG_ID_RE = /^\d{8}T\d{6}Z-[0-9a-f]{12}$/;

export async function gzipJson(value: unknown): Promise<ArrayBuffer> {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

async function errorDetail(res: Response): Promise<string> {
  const body: unknown = await res.json().catch(() => null);
  const detail = typeof body === "object" && body !== null ? (body as { detail?: unknown }).detail : undefined;
  return typeof detail === "string" ? `HTTP ${res.status}: ${detail.slice(0, 120)}` : `HTTP ${res.status}`;
}

export const futsalUploadHandler: Handler<"ks_futsal_upload_log"> = {
  accepts: (_request, sender) => isOwnTopFrame(sender, GAME_ORIGIN_RE),
  async handle(request): Promise<FutsalUploadResult> {
    const body = await gzipJson(request.payload);
    if (body.byteLength > MAX_UPLOAD_GZIP_BYTES) return { ok: false, error: UPLOAD_ERROR_TOO_LARGE };
    try {
      const res = await fetch(UPLOAD_URL, {
        method: "POST",
        headers: { "content-type": "application/gzip" },
        body,
        cache: "no-store",
        credentials: "omit",
        redirect: "error",
        signal: timeoutSignal(UPLOAD_TIMEOUT_MS)
      });
      if (!res.ok) return { ok: false, error: await errorDetail(res) };
      const data: unknown = await res.json().catch(() => null);
      const id = typeof data === "object" && data !== null ? (data as { id?: unknown }).id : undefined;
      return typeof id === "string" && LOG_ID_RE.test(id) ? { ok: true, id } : { ok: false, error: "Unrecognised server response" };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message.slice(0, 120) : "Couldn't send" };
    }
  }
};
