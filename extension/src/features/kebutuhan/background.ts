// Service worker: relay auto kebutuhan + kontrol Kebutuhan di server.
// Worker server satu-satunya yang memutuskan. Selama ada tab game yang membuka Port relay, service worker
// menjaga WebSocket ke server dan meneruskan request game yang lolos allowlist ke tab itu (fetch same-origin
// dengan cookie & header asli browser). Tanpa tab game, WebSocket ditutup dan worker server request langsung.
// Token extension tetap hanya di service worker; tab game tidak pernah menerimanya.
import type {
  KebutuhanLinkIssue, KebutuhanRemoteAction, KebutuhanRemoteResult, RelayPortEvent, RelayPortResult
} from "../../core/messaging/contract.ts";
import type { Handler } from "../../core/messaging/router.ts";
import { GAME_ORIGIN_RE, isOwnTopFrame, ServerUnavailableError, serverFetch } from "../../core/net.ts";
import { WEB_BASE_URL } from "../../shared/web-account.ts";
import { parseRelayRequest, RELAY_PROTOCOL_VERSION } from "./relay-routes.ts";

const LINK_KEY = "ks_web_link";
const GAME_COOKIE_URL = "https://www.kampungsebelah.com/";
const GAME_COOKIE_NAME = "__Secure-better-auth.session_token";
const RELAY_PATH = "/api/extension/relay";
const PING_MS = 20_000;
/** Sedikit di bawah batas hub (25 dtk) agar server menerima galat, bukan timeout. */
const EXEC_TIMEOUT_MS = 22_000;
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 60_000;
/** Akun belum tersinkron: tidak perlu mencoba ulang sering (pengguna menekan Sync cookie dulu). */
const RETRY_ACCOUNT_MS = 120_000;

async function readToken(): Promise<string | null> {
  try {
    const stored: Record<string, unknown> = await chrome.storage.local.get(LINK_KEY);
    const v = stored[LINK_KEY];
    const token = typeof v === "object" && v !== null ? (v as Record<string, unknown>).token : null;
    return typeof token === "string" && token.length > 0 && token.length <= 128 ? token : null;
  } catch {
    return null;
  }
}

/** SHA-256 hex nilai cookie sesi game browser ini (sama dengan accounts.cookie_hash server). */
async function cookieHash(): Promise<string | null> {
  try {
    const cookie = await chrome.cookies.get({ url: GAME_COOKIE_URL, name: GAME_COOKIE_NAME });
    if (!cookie?.value) return null;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cookie.value));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------
// Relay (WebSocket <-> Port tab game)
// ---------------------------------------------------------------------------------------------------

const ports: chrome.runtime.Port[] = [];
const waiting = new Map<string, { resolve(result: RelayPortResult): void; timer: ReturnType<typeof setTimeout> }>();
let ws: WebSocket | null = null;
let online = false;
let issue: KebutuhanLinkIssue = "offline";
let pingTimer: ReturnType<typeof setInterval> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryMs = RETRY_MIN_MS;
/** Hash cookie sesi saat auth: koneksi terikat ke akun game itu saja. */
let boundHash: string | null = null;

function broadcast(event: RelayPortEvent): void {
  for (const port of ports) {
    try { port.postMessage(event); } catch { /* Port sudah putus */ }
  }
}

function setStatus(nextOnline: boolean, nextIssue: KebutuhanLinkIssue): void {
  online = nextOnline;
  issue = nextIssue;
  broadcast({ type: "relay_status", online, issue });
}

function closeSocket(): void {
  if (pingTimer) clearInterval(pingTimer);
  pingTimer = null;
  const old = ws;
  ws = null;
  try { old?.close(); } catch { /* sudah tertutup */ }
  for (const [id, entry] of waiting) {
    clearTimeout(entry.timer);
    entry.resolve({ type: "relay_result", id, error: "closed" });
  }
  waiting.clear();
}

function scheduleRetry(delay: number): void {
  if (retryTimer || ports.length === 0) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void connect();
  }, delay);
}

/** Tab pelaksana: yang terakhir tersambung (umumnya tab yang baru dibuka/dimuat ulang pengguna). */
function execute(event: Extract<RelayPortEvent, { type: "relay_exec" }>): Promise<RelayPortResult> {
  const port = ports[ports.length - 1];
  if (!port) return Promise.resolve({ type: "relay_result", id: event.id, error: "no_tab" });
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(event.id);
      resolve({ type: "relay_result", id: event.id, error: "timeout" });
    }, EXEC_TIMEOUT_MS);
    waiting.set(event.id, { resolve, timer });
    try {
      port.postMessage(event);
    } catch {
      clearTimeout(timer);
      waiting.delete(event.id);
      resolve({ type: "relay_result", id: event.id, error: "no_tab" });
    }
  });
}

function send(sock: WebSocket, message: Record<string, unknown>): void {
  if (ws !== sock || sock.readyState !== WebSocket.OPEN) return;
  try { sock.send(JSON.stringify(message)); } catch { /* koneksi sedang ditutup */ }
}

async function connect(): Promise<void> {
  if (ws || ports.length === 0) return;
  const [token, hash] = await Promise.all([readToken(), cookieHash()]);
  if (ws || ports.length === 0) return;
  if (!token) return setStatus(false, "unlinked");
  if (!hash) return setStatus(false, "account");
  let sock: WebSocket;
  try {
    sock = new WebSocket(`${WEB_BASE_URL.replace(/^https:/, "wss:")}${RELAY_PATH}`);
  } catch {
    setStatus(false, "offline");
    scheduleRetry(retryMs);
    return;
  }
  ws = sock;
  boundHash = hash;
  sock.onopen = () => {
    send(sock, { type: "auth", token, cookieHash: hash, protocol: RELAY_PROTOCOL_VERSION });
    pingTimer = setInterval(() => send(sock, { type: "ping" }), PING_MS);
  };
  sock.onmessage = (ev) => {
    let message: unknown;
    try { message = JSON.parse(String(ev.data)); } catch { return; }
    if (typeof message !== "object" || message === null) return;
    const type = (message as Record<string, unknown>).type;
    if (type === "ready") {
      retryMs = RETRY_MIN_MS;
      setStatus(true, null);
      return;
    }
    if (type === "error") {
      const reason = (message as Record<string, unknown>).reason;
      setStatus(false, reason === "auth" ? "unlinked" : reason === "account" ? "account" : "offline");
      return;
    }
    if (type !== "req") return;
    const req = parseRelayRequest(message);
    const id = (message as Record<string, unknown>).id;
    if (!req) {
      if (typeof id === "string") send(sock, { type: "res", id, error: "rejected" });
      return;
    }
    // Akun game di browser bisa berganti (logout/login) saat koneksi terbuka: cek ulang sebelum fetch,
    // agar request akun A tidak pernah dijalankan dengan cookie akun B.
    void cookieHash().then(async (current) => {
      if (current !== boundHash) {
        send(sock, { type: "res", id: req.id, error: "account_changed" });
        reconnectKebutuhanRelay();
        return;
      }
      const { type: _type, ...rest } = await execute({ type: "relay_exec", ...req });
      send(sock, { type: "res", ...rest });
    });
  };
  sock.onclose = (ev) => {
    if (ws !== sock) return;
    closeSocket();
    const wasIssue = issue;
    if (ev.code === 4401) setStatus(false, "unlinked");
    else if (ev.code === 4404) setStatus(false, "account");
    else if (ev.code !== 4409) setStatus(false, wasIssue && wasIssue !== "offline" ? wasIssue : "offline");
    if (ev.code === 4409) return; // Diganti koneksi lain (browser/profil lain) untuk akun yang sama.
    const delay = ev.code === 4404 ? RETRY_ACCOUNT_MS : ev.code === 4401 ? RETRY_MAX_MS : retryMs;
    retryMs = Math.min(RETRY_MAX_MS, retryMs * 2);
    scheduleRetry(delay);
  };
}

/** Port dari content script tab game (frame utama). Port terbuka = pengguna sedang aktif di game. */
export function handleKebutuhanRelayPort(port: chrome.runtime.Port): void {
  if (port.sender?.id !== chrome.runtime.id || port.sender?.frameId !== 0 || !GAME_ORIGIN_RE.test(port.sender.url ?? "")) {
    port.disconnect();
    return;
  }
  ports.push(port);
  try { port.postMessage({ type: "relay_status", online, issue } satisfies RelayPortEvent); } catch { /* putus */ }
  port.onMessage.addListener((message: unknown) => {
    if (typeof message !== "object" || message === null) return;
    const m = message as Record<string, unknown>;
    if (m.type !== "relay_result" || typeof m.id !== "string") return;
    const entry = waiting.get(m.id);
    if (!entry) return;
    clearTimeout(entry.timer);
    waiting.delete(m.id);
    const result: RelayPortResult = { type: "relay_result", id: m.id };
    if (typeof m.error === "string") result.error = m.error.slice(0, 64);
    else {
      result.code = typeof m.code === "number" && Number.isInteger(m.code) ? m.code : -1;
      if (typeof m.contentType === "string") result.contentType = m.contentType.slice(0, 200);
      result.body = typeof m.body === "string" ? m.body : "";
    }
    entry.resolve(result);
  });
  port.onDisconnect.addListener(() => {
    const index = ports.indexOf(port);
    if (index >= 0) ports.splice(index, 1);
    if (ports.length > 0) return;
    // Tidak ada tab game lagi: serahkan auto kebutuhan ke server.
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    closeSocket();
    boundHash = null;
    online = false;
    issue = "offline";
  });
  void connect();
}

/** Cookie sesi game berubah (login/logout/ganti akun): ikat ulang relay ke akun yang sekarang. */
export function registerKebutuhanRelayListeners(): void {
  chrome.cookies?.onChanged?.addListener((change) => {
    if (change.cookie.name !== GAME_COOKIE_NAME || !/(^|\.)kampungsebelah\.com$/.test(change.cookie.domain)) return;
    if (boundHash !== null) reconnectKebutuhanRelay();
  });
}

/** Coba sambung ulang segera (cookie berganti, atau server sudah mengenali akun). */
export function reconnectKebutuhanRelay(): void {
  if (ports.length === 0) return;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retryMs = RETRY_MIN_MS;
  closeSocket();
  boundHash = null;
  void connect();
}

// ---------------------------------------------------------------------------------------------------
// Kontrol & status (REST, bearer token)
// ---------------------------------------------------------------------------------------------------

const detail = (data: unknown): string | undefined => {
  const d = typeof data === "object" && data !== null ? (data as Record<string, unknown>).detail : undefined;
  return typeof d === "string" ? d.slice(0, 300) : undefined;
};

async function remote(request: KebutuhanRemoteAction): Promise<KebutuhanRemoteResult> {
  const [token, hash] = await Promise.all([readToken(), cookieHash()]);
  if (!token) return { ok: false, issue: "unlinked" };
  if (!hash) return { ok: false, issue: "account" };
  const path = request.action === "state" ? "/api/extension/kebutuhan/state" : "/api/extension/kebutuhan/control";
  const body: Record<string, unknown> = { cookie_hash: hash };
  if (request.action !== "state") body.action = request.action;
  if (request.action === "need") {
    body.need = request.need;
    body.enabled = request.enabled;
  } else if (request.action === "ojol") {
    body.enabled = request.enabled;
  } else if (request.action === "keep") {
    body.target = request.target;
    body.enabled = request.enabled;
  }
  try {
    // Semua aksi menyetel state (bukan toggle), jadi aman diulang setelah galat sementara.
    const response = await serverFetch(`${WEB_BASE_URL}${path}`, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
      // start/stop/ojol dapat menunggu worker mulai/berhenti (≤30 dtk).
    }, { timeoutMs: request.action === "state" || request.action === "need" || request.action === "keep" ? 8000 : 45000, idempotent: true });
    const data: unknown = await response.json().catch(() => null);
    if (response.ok) {
      if (!online && issue !== "offline") reconnectKebutuhanRelay();
      return { ok: true, state: data, issue: online ? null : issue };
    }
    if (response.status === 401) return { ok: false, issue: "unlinked" };
    if (response.status === 403) return { ok: false, issue: "unverified", message: detail(data) };
    if (response.status === 404) return { ok: false, issue: "account" };
    return { ok: false, issue: online ? null : issue, message: detail(data) };
  } catch (error) {
    // Polling state cukup menampilkan status offline; aksi pengguna yang gagal dicatat di log.
    const message = request.action !== "state" && error instanceof ServerUnavailableError ? error.message : undefined;
    return { ok: false, issue: "offline", ...(message ? { message } : {}) };
  }
}

export const kebutuhanRemoteHandler: Handler<"ks_kebutuhan_remote"> = {
  accepts: (_request, sender) => isOwnTopFrame(sender, GAME_ORIGIN_RE),
  handle(request) {
    const { type: _type, ...action } = request;
    return remote(action);
  }
};
