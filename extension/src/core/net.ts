// Utilitas jaringan untuk service worker (tidak dipakai di dunia halaman).

export const GAME_ORIGIN_RE = /^https:\/\/(?:www\.)?kampungsebelah\.com\//;

/** AbortSignal.timeout bila tersedia; tanpa itu fetch tetap berjalan tanpa batas waktu. */
export function timeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(ms)
    : undefined;
}

// ---------------------------------------------------------------------------------------------------
// Request ke server ojol.jnck.pl: coba ulang galat sementara dengan exponential backoff + jitter.
// ---------------------------------------------------------------------------------------------------

/** Galat gateway/edge (proxy, Cloudflare 52x): server sedang restart atau tunnel putus sesaat. */
const TRANSIENT_STATUS: ReadonlySet<number> = new Set([502, 504, 520, 521, 522, 523, 524, 530]);
/** Cloudflare memastikan request belum sampai ke origin: aman diulang walau request tidak idempoten. */
const NOT_DELIVERED_STATUS: ReadonlySet<number> = new Set([521, 522, 523, 530]);

export const SERVER_UNAVAILABLE_TEXT = "Server unavailable. Try again shortly.";

/** Server tetap tidak terjangkau setelah semua percobaan; `status` 0 = galat jaringan/timeout. */
export class ServerUnavailableError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(SERVER_UNAVAILABLE_TEXT);
    this.name = "ServerUnavailableError";
    this.status = status;
  }
}

export const isTransientStatus = (status: number): boolean => TRANSIENT_STATUS.has(status);

export interface ServerFetchOptions {
  /** Batas waktu tiap percobaan. */
  timeoutMs: number;
  /**
   * Request aman diulang walau server mungkin sudah memprosesnya (set state, GET). Default: true untuk
   * GET/HEAD. Request tidak idempoten hanya diulang bila Cloudflare memastikan request belum terkirim.
   */
  idempotent?: boolean;
  /** Jangan mulai percobaan baru bila total waktu (ms sejak mulai) akan melewati batas ini. */
  budgetMs?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Disuntikkan tes. */
  fetchImpl?: (input: string, init: RequestInit) => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  random?: () => number;
}

const SERVER_RETRY_BUDGET_MS = 20_000;
const SERVER_RETRY_BASE_MS = 1_000;
const SERVER_RETRY_MAX_MS = 8_000;

/** Jeda percobaan ke-`attempt` (0 = jeda pertama): eksponensial dengan "equal jitter". */
export function backoffDelay(attempt: number, baseMs: number, maxMs: number, random: () => number): number {
  const cap = Math.min(maxMs, baseMs * 2 ** attempt);
  return Math.round(cap / 2 + random() * (cap / 2));
}

/**
 * fetch ke server extension dengan sambung ulang otomatis. Mengembalikan Response terakhir (termasuk
 * galat 4xx/5xx aplikasi) atau melempar `ServerUnavailableError` bila server tetap tidak terjangkau,
 * sehingga halaman galat Cloudflare tidak pernah diteruskan ke UI.
 */
export async function serverFetch(url: string, init: Omit<RequestInit, "signal">, options: ServerFetchOptions): Promise<Response> {
  const method = (init.method ?? "GET").toUpperCase();
  const idempotent = options.idempotent ?? (method === "GET" || method === "HEAD");
  const budget = options.budgetMs ?? SERVER_RETRY_BUDGET_MS;
  const doFetch = options.fetchImpl ?? ((input: string, req: RequestInit) => fetch(input, req));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const start = now();
  for (let attempt = 0; ; attempt++) {
    let status = 0;
    let retryable: boolean;
    try {
      const response = await doFetch(url, { ...init, signal: timeoutSignal(options.timeoutMs) });
      if (!TRANSIENT_STATUS.has(response.status)) return response;
      status = response.status;
      retryable = idempotent || NOT_DELIVERED_STATUS.has(status);
    } catch {
      retryable = idempotent; // jaringan/timeout: server mungkin sudah menerima request
    }
    const delay = backoffDelay(attempt, options.baseDelayMs ?? SERVER_RETRY_BASE_MS, options.maxDelayMs ?? SERVER_RETRY_MAX_MS, random);
    if (!retryable || now() - start + delay > budget) throw new ServerUnavailableError(status);
    await sleep(delay);
  }
}

/** Sender adalah frame utama content script extension ini di URL yang cocok. */
export function isOwnTopFrame(sender: chrome.runtime.MessageSender, urlRe: RegExp): boolean {
  return sender.id === chrome.runtime.id && sender.frameId === 0 && urlRe.test(sender.url ?? "");
}
