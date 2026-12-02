// Klien API game (same-origin, dari content script di halaman game) untuk fitur mancing.
// Satu tempat untuk opsi fetch: GET selalu `no-store`, POST selalu JSON, keduanya
// `credentials: same-origin`, dan respons non-2xx selalu menjadi Error berpesan dari server.
// Request berjalan dari halaman game sendiri, jadi header browser asli ikut terkirim.
import { apiErrorMessage, type JsonRecord } from "./api.ts";

type FetchLike = (url: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

export interface GameApi {
  /** GET JSON; melempar Error(pesan server / "HTTP <status>") bila gagal. */
  get(path: string): Promise<unknown>;
  /** POST JSON; melempar Error(pesan server / "HTTP <status>") bila gagal. */
  post(path: string, body: JsonRecord): Promise<unknown>;
}

export function createGameApi(fetchImpl: FetchLike = (url, init) => fetch(url, init)): GameApi {
  async function send(path: string, init: RequestInit): Promise<unknown> {
    const res = await fetchImpl(path, { credentials: "same-origin", ...init });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) throw new Error(apiErrorMessage(data, res.status));
    return data;
  }
  return {
    get: (path) => send(path, { cache: "no-store" }),
    post: (path, body) => send(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    })
  };
}
