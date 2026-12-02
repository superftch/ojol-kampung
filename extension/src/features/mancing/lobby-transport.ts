// Transport lobby mancing dari content script: REST lewat pesan ke service worker
// (ks_mancing_lobby_req) dan WebSocket realtime lewat Port (ks_mancing_lobby_ws) dengan
// sambung-ulang backoff. Service worker yang membuka koneksi jaringan dan memvalidasi URL.
//
// createLobbySocket() memiliki seluruh sumber daya koneksi: Port, status terbuka, timer ping,
// timer sambung ulang, backoff, dan penanda "dinonaktifkan" (protokol ditolak). dispose()
// melepas semuanya. `chrome` tidak disentuh langsung: pemanggil menyuntikkan connect/request.
import type { LobbyResponse } from "./lobby-rules.ts";

export const LOBBY_WS_PING_MS = 15000;
export const LOBBY_WS_MAX_BACKOFF_MS = 30000;
const LOBBY_WS_MIN_BACKOFF_MS = 1000;
/** Kode tutup WebSocket dari server: protokol/versi ditolak. Jangan sambung ulang. */
const WS_REJECTED_CODES = new Set([4426, 4403]);

const isContextInvalidated = (message: unknown): boolean => /context invalidated/i.test(String(message || ""));

export type LobbyRequestSender = (
  request: { url: string; method: string; body: unknown },
  callback: (response: unknown, lastErrorMessage: string | undefined) => void
) => void;

/**
 * Klien REST lobby. Setelah extension di-reload, script lama kehilangan konteks dan pengiriman
 * melempar "Extension context invalidated": onInvalidated dipanggil dan balasan berisi
 * contextInvalidated agar lobby berhenti dan pengguna diminta refresh.
 */
export function createLobbyRestClient(deps: {
  baseUrl(): string;
  send: LobbyRequestSender;
  onInvalidated(): string;
}) {
  return function request(path: string, method = "GET", body: unknown = undefined): Promise<LobbyResponse> {
    const url = `${deps.baseUrl()}${path}`;
    return new Promise((resolve) => {
      const invalidated = (): void => {
        resolve({ ok: false, status: 0, error: deps.onInvalidated(), contextInvalidated: true });
      };
      try {
        deps.send({ url, method, body }, (res, lastErrorMessage) => {
          if (lastErrorMessage && isContextInvalidated(lastErrorMessage)) return invalidated();
          resolve((res as LobbyResponse | undefined) || { ok: false, status: 0, error: lastErrorMessage || "Background tidak merespons" });
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (isContextInvalidated(message)) return invalidated();
        resolve({ ok: false, status: 0, error: message || "Gagal menghubungi extension" });
      }
    });
  };
}

/** Bagian chrome.runtime.Port yang dipakai. */
export interface LobbyPort {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: { addListener(fn: (message: { type?: string; data?: unknown; code?: number } | null) => void): void };
  onDisconnect: { addListener(fn: () => void): void };
}

export interface LobbyTarget {
  /** Lobby aktif dan kode + token tersedia. */
  active: boolean;
  code: string;
  token: string;
}

export interface LobbySocketDeps {
  /** Lobby yang seharusnya tersambung saat ini. */
  target(): LobbyTarget;
  url(code: string): string;
  /** Buka Port ke service worker; null bila konteks extension sudah tidak valid. */
  connect(): LobbyPort | null;
  onOpen(): void;
  onServerMessage(data: unknown): void;
  /** Status koneksi berubah (tersambung/putus) dan panel perlu digambar ulang. */
  onStatusChange(): void;
  timers?: {
    setTimeout(fn: () => void, ms: number): unknown;
    clearTimeout(handle: unknown): void;
    setInterval(fn: () => void, ms: number): unknown;
    clearInterval(handle: unknown): void;
  };
}

const defaultTimers = {
  setTimeout: (fn: () => void, ms: number): unknown => setTimeout(fn, ms),
  clearTimeout: (h: unknown): void => clearTimeout(h as ReturnType<typeof setTimeout>),
  setInterval: (fn: () => void, ms: number): unknown => setInterval(fn, ms),
  clearInterval: (h: unknown): void => clearInterval(h as ReturnType<typeof setInterval>)
};

export function createLobbySocket(deps: LobbySocketDeps) {
  const timers = deps.timers ?? defaultTimers;
  let port: LobbyPort | null = null;
  let open = false;
  let code = "";
  let backoffMs = LOBBY_WS_MIN_BACKOFF_MS;
  let reconnectTimer: unknown = null;
  let pingTimer: unknown = null;
  let disabled = false;
  let reqSeq = 0;

  function clearTimers(): void {
    if (reconnectTimer !== null) { timers.clearTimeout(reconnectTimer); reconnectTimer = null; }
    if (pingTimer !== null) { timers.clearInterval(pingTimer); pingTimer = null; }
  }

  function canSend(): boolean {
    return Boolean(port && open && code && code === deps.target().code);
  }

  function send(data: unknown): boolean {
    if (!canSend()) return false;
    try {
      port!.postMessage({ type: "send", data });
      return true;
    } catch {
      disconnect(true);
      return false;
    }
  }

  /** Putus. reconnect=true: putus tak sengaja, jadwalkan sambung ulang selama lobby aktif. */
  function disconnect(reconnect = false): void {
    clearTimers();
    const current = port;
    port = null;
    open = false;
    if (current) {
      try { current.postMessage({ type: "close" }); } catch { /* Port sudah putus */ }
      try { current.disconnect(); } catch { /* Port sudah putus */ }
    }
    if (reconnect) scheduleReconnect();
    else code = "";
  }

  function scheduleReconnect(): void {
    const target = deps.target();
    if (reconnectTimer !== null || disabled || !target.active || !target.code) return;
    const delay = backoffMs;
    backoffMs = Math.min(LOBBY_WS_MAX_BACKOFF_MS, backoffMs * 2);
    reconnectTimer = timers.setTimeout(() => {
      reconnectTimer = null;
      ensure();
    }, delay);
  }

  /** Sambungkan ke lobby target bila belum; putus bila lobby sudah tidak aktif. */
  function ensure(): void {
    const target = deps.target();
    if (!target.active || !target.code || !target.token) {
      if (port || reconnectTimer !== null) disconnect(false);
      return;
    }
    if (disabled) return;
    if (port && code === target.code) return;
    if (port) disconnect(false); // kode lobby berganti
    const next = deps.connect();
    if (!next) return; // konteks tidak valid: REST yang menampilkan pesan refresh
    port = next;
    code = target.code;
    open = false;

    next.onMessage.addListener((msg) => {
      if (port !== next) return;
      if (msg?.type === "ws_open") {
        open = true;
        backoffMs = LOBBY_WS_MIN_BACKOFF_MS;
        if (pingTimer !== null) timers.clearInterval(pingTimer);
        pingTimer = timers.setInterval(() => send({ type: "ping" }), LOBBY_WS_PING_MS);
        deps.onStatusChange();
        deps.onOpen();
      } else if (msg?.type === "ws_message") {
        deps.onServerMessage(msg.data);
      } else if (msg?.type === "ws_close") {
        const wasOpen = open;
        open = false;
        if (typeof msg.code === "number" && WS_REJECTED_CODES.has(msg.code)) {
          disabled = true; // versi ditolak: REST yang menampilkan pesan update
          disconnect(false);
        } else {
          disconnect(true);
        }
        if (wasOpen) deps.onStatusChange();
      }
    });
    next.onDisconnect.addListener(() => {
      if (port !== next) return;
      port = null;
      open = false;
      clearTimers();
      scheduleReconnect();
      deps.onStatusChange();
    });
    try {
      next.postMessage({ type: "open", url: deps.url(target.code) });
    } catch {
      disconnect(true);
    }
  }

  return {
    ensure,
    disconnect,
    send,
    canSend,
    isOpen: (): boolean => open,
    /** Server menolak protokol: berhenti mencoba WebSocket (REST tetap jalan). */
    disable(): void { disabled = true; },
    nextRequestId: (): number => ++reqSeq,
    /** Lepas semua sumber daya (Port & timer) tanpa menjadwalkan sambung ulang. */
    dispose(): void { disconnect(false); }
  };
}
