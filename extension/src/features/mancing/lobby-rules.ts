// Aturan lobby mancing (Pilot <-> Numpang lewat server lobby) tanpa I/O: payload heartbeat, kursi
// tamu, sesi tersimpan, URL WebSocket, dan tafsiran balasan heartbeat. Protokol (bentuk payload,
// kode status) sama dengan sebelum dipisah dari content script; versinya di ./lobby-protocol.ts.

export const LOBBY_SERVER_KEY = "ks_mancing_lobby_server";
export const DEFAULT_LOBBY_SERVER = "https://ojol.jnck.pl";
export const LOBBY_SESSION_KEY = "ks_mancing_lobby_session";
/** Tamu menunggu Host yang terputus (refresh/server restart) selama ini sebelum menyerah. */
export const LOBBY_GUEST_GRACE_MS = 30000;
/** Interval tick heartbeat; lewat REST heartbeat dikirim tiap tick. */
export const LOBBY_HEARTBEAT_MS = 4000;
/**
 * Selama WebSocket tersambung, server sudah menghitung koneksi sebagai tanda hidup: heartbeat rutin
 * cukup tiap 15 dtk (perubahan status penting tetap dikirim instan).
 */
export const LOBBY_WS_HEARTBEAT_MS = 15000;
/** Daftar lobby disegarkan otomatis selama tab Lobby terbuka & belum bergabung. */
export const LOBBY_AUTO_SCAN_MS = 10000;

/** Heartbeat rutin perlu dikirim sekarang? (instan selalu; WebSocket tiap 15 dtk; REST tiap tick). */
export function heartbeatDue(socketOpen: boolean, lastSentAt: number, now: number): boolean {
  return !socketOpen || !lastSentAt || now - lastSentAt >= LOBBY_WS_HEARTBEAT_MS - 250;
}

export type LobbyRole = "host" | "guest";

export interface LobbyMember {
  name?: unknown;
  accepted?: unknown;
  aboard?: unknown;
}

export interface LobbySnapshot {
  code?: unknown;
  maxSeats?: unknown;
  members?: unknown;
  passengers?: unknown;
  lobbyId?: unknown;
  rev?: unknown;
  [key: string]: unknown;
}

/** Balasan REST/WebSocket yang sudah dinormalisasi. */
export interface LobbyResponse {
  ok: boolean;
  status: number;
  data?: { lobby?: LobbySnapshot; code?: string; hostToken?: string; memberToken?: string; detail?: string; [key: string]: unknown } | null;
  error?: string;
  contextInvalidated?: boolean;
}

/** Basis URL server tanpa garis miring di akhir. */
export const normalizeLobbyBaseUrl = (serverUrl: unknown): string =>
  String(serverUrl || DEFAULT_LOBBY_SERVER).trim().replace(/\/+$/, "");

/** URL WebSocket lobby. Protokol 2: token TIDAK di URL (tercatat di log proxy), tapi di pesan auth pertama. */
export function lobbyWsUrl(baseUrl: string, code: string, extensionVersion: string, protocol: number): string {
  const base = baseUrl.replace(/^http(s?):\/\//i, (_m, sec: string) => (sec ? "wss://" : "ws://"));
  // ui-text-allow: WebSocket URL (protocol, not UI text)
  return `${base}/api/mancing-lobby/ws/${encodeURIComponent(code)}?v=${encodeURIComponent(extensionVersion)}&p=${protocol}`;
}

export const lobbyWsAuthMessage = (token: string) => ({ type: "auth", token });

// ---- Urutan snapshot ----

export interface SnapshotVersion {
  lobbyId: string;
  rev: number;
}

export function snapshotVersion(lobby: LobbySnapshot | null | undefined): SnapshotVersion | null {
  const rev = Number(lobby?.rev);
  if (typeof lobby?.lobbyId !== "string" || !lobby.lobbyId || !Number.isFinite(rev)) return null;
  return { lobbyId: lobby.lobbyId, rev };
}

/**
 * Snapshot basi = lobby yang sama (lobbyId sama) dengan rev lebih kecil dari yang sudah dipakai.
 * lobbyId berbeda (lobby dibuat ulang / server restart) atau tanpa versi (server lama) selalu diterima.
 */
export function isStaleSnapshot(current: SnapshotVersion | null, next: LobbySnapshot | null | undefined): boolean {
  const v = snapshotVersion(next);
  if (!current || !v || v.lobbyId !== current.lobbyId) return false;
  return v.rev < current.rev;
}

// ---- Notifikasi perubahan penting ----

export type LobbyNotice =
  | { kind: "seat"; message: string }
  | { kind: "member-joined"; message: string }
  | { kind: "invited"; message: string };

interface NoticeMember {
  name?: unknown;
  accepted?: unknown;
  waiting?: unknown;
  invitedByHost?: unknown;
}

const memberMap = (lobby: LobbySnapshot | null | undefined) => {
  const out = new Map<string, NoticeMember>();
  for (const m of Array.isArray(lobby?.members) ? (lobby.members as Array<NoticeMember | null>) : []) {
    const key = String(m?.name || "").trim().toLowerCase();
    if (key && m) out.set(key, m);
  }
  return out;
};

/** Perubahan yang layak diberi bunyi/notifikasi (tab sering tersembunyi saat menunggu). */
export function lobbyNotices(prev: LobbySnapshot | null | undefined, next: LobbySnapshot | null | undefined, role: LobbyRole | null, myName: string): LobbyNotice[] {
  if (!next || !prev || String(prev.code || "") !== String(next.code || "")) return [];
  const before = memberMap(prev);
  const after = memberMap(next);
  const out: LobbyNotice[] = [];
  if (role === "host") {
    for (const [key, m] of after) {
      if (!before.has(key) && !m.invitedByHost) out.push({ kind: "member-joined", message: `${String(m.name)} wants to join the lobby.` });
    }
  } else if (role === "guest") {
    const me = myName.trim().toLowerCase();
    const was = before.get(me);
    const now = after.get(me);
    if (now?.accepted && !was?.accepted) out.push({ kind: "seat", message: "You have a seat. The Host will pick you up." });
  }
  return out;
}

/** Undangan baru di daftar lobby hasil scan (belum bergabung). */
export function newInviteCodes(prevCodes: ReadonlySet<string>, invites: Array<{ code: string }>): string[] {
  return invites.map((l) => l.code).filter((c) => c && !prevCodes.has(c));
}

/** Kursi tamu = maxSeats (termasuk kapten) - 1. Terpakai = di-ACC / di kapal / penumpang in-game. */
export function lobbyGuestSeats(lobby: LobbySnapshot | null | undefined) {
  const cap = Math.max(0, (Number(lobby?.maxSeats) || 1) - 1);
  const used = new Set<string>();
  for (const m of Array.isArray(lobby?.members) ? (lobby.members as Array<LobbyMember | null>) : []) {
    if (m?.accepted || m?.aboard) used.add(String(m.name || "").trim().toLowerCase());
  }
  for (const p of Array.isArray(lobby?.passengers) ? lobby.passengers : []) used.add(String(p || "").trim().toLowerCase());
  used.delete("");
  return { used: used.size, cap, full: used.size >= cap };
}

// ---- Sesi tersimpan (localStorage) ----

export interface LobbySession {
  role: LobbyRole;
  code: string;
  token: string;
}

/** Sesi tersimpan yang valid, atau null (data lama/rusak diabaikan). */
export function parseLobbySession(raw: string | null): LobbySession | null {
  if (!raw) return null;
  let saved: unknown;
  try { saved = JSON.parse(raw); } catch { return null; }
  if (!saved || typeof saved !== "object") return null;
  const s = saved as Record<string, unknown>;
  if (!s.active || !s.code || (s.role !== "host" && s.role !== "guest")) return null;
  return { role: s.role, code: String(s.code).trim().toUpperCase(), token: String(s.token || "") };
}

/** Isi yang disimpan; null berarti hapus sesi. Format sama dengan versi sebelumnya. */
export function serializeLobbySession(state: { active: boolean; role: LobbyRole | null; code: string; hostToken: string; memberToken: string }) {
  if (!state.active || !state.role || !state.code) return null;
  return { active: true, role: state.role, code: state.code, token: state.role === "host" ? state.hostToken : state.memberToken };
}

// ---- Payload heartbeat ----

export interface HeartbeatContext {
  myName: string;
  /** Data kru dari /api/pancing/kru. */
  kru: { penumpang?: Array<{ nama?: unknown } | null>; namaKapal?: unknown; kursi?: unknown; kapten?: unknown } | null | undefined;
  ship: { x?: unknown; z?: unknown };
  extensionVersion: string;
  protocol: number;
}

const roundedPos = (ship: HeartbeatContext["ship"]) =>
  typeof ship.x === "number" && typeof ship.z === "number" ? { x: Math.round(ship.x), z: Math.round(ship.z) } : null;

export function buildHostHeartbeatPayload(
  ctx: HeartbeatContext,
  session: { code: string; hostToken: string },
  status: string,
  meet: { x: number; z: number; name: string } | null = null
) {
  const penumpang = Array.isArray(ctx.kru?.penumpang) ? ctx.kru.penumpang.map((p) => p?.nama).filter(Boolean) : [];
  return {
    code: session.code || null,
    hostToken: session.hostToken || null,
    hostName: ctx.myName,
    shipName: ctx.kru?.namaKapal || null,
    maxSeats: Math.max(2, (Number(ctx.kru?.kursi) || 0) + 1),
    status,
    spot: roundedPos(ctx.ship),
    passengers: penumpang,
    meet: meet ? { x: Math.round(meet.x), z: Math.round(meet.z), name: meet.name } : null,
    clientVersion: ctx.extensionVersion,
    clientProtocol: ctx.protocol
  };
}

export function buildGuestHeartbeatPayload(ctx: HeartbeatContext, memberToken: string, aboard: boolean, speed: number | null = null) {
  return {
    name: ctx.myName,
    memberToken: memberToken || null,
    aboard,
    pos: roundedPos(ctx.ship),
    // Kecepatan jelajah (dibulatkan 0.5) untuk titik temu jemput; null bila belum pernah melaju
    speed: typeof speed === "number" && Number.isFinite(speed) && speed > 0 ? Math.round(speed * 2) / 2 : null,
    clientVersion: ctx.extensionVersion,
    clientProtocol: ctx.protocol
  };
}

// ---- Tafsiran balasan heartbeat ----

/** Pesan lobby untuk transport/jaringan gagal (detail teknis tidak ditampilkan di HUD). */
export const LOBBY_UNREACHABLE = "Couldn't reach the lobby server. Try again.";

/**
 * Pesan galat untuk HUD: `detail` dari server lobby (konten server, apa adanya), pesan konteks
 * extension tidak valid, atau pesan umum. Kode HTTP/galat transport hanya ke console.
 */
export const responseError = (res: LobbyResponse): string => {
  if (res.data?.detail) return res.data.detail;
  if (res.contextInvalidated && res.error) return res.error;
  if (res.error || res.status) console.warn("[AutoMancing] lobby request gagal:", res.status, res.error ?? "");
  return LOBBY_UNREACHABLE;
};

export type HostHeartbeatOutcome =
  | { kind: "ok"; code: string; hostToken: string | null; lobby: LobbySnapshot }
  | { kind: "version-rejected"; error: string }
  | { kind: "code-taken"; error: string }
  | { kind: "error"; error: string };

/** 426 = protokol ditolak (berhenti), 403 = kode dipakai Host lain (buat lobby baru). */
export function interpretHostHeartbeat(res: LobbyResponse): HostHeartbeatOutcome {
  if (res.ok && res.data?.lobby) {
    return { kind: "ok", code: String(res.data.code || res.data.lobby.code || ""), hostToken: res.data.hostToken || null, lobby: res.data.lobby };
  }
  const error = responseError(res);
  if (res.status === 426) return { kind: "version-rejected", error };
  if (res.status === 403) return { kind: "code-taken", error };
  return { kind: "error", error };
}

export type GuestHeartbeatOutcome =
  | { kind: "ok"; memberToken: string | null; lobby: LobbySnapshot }
  | { kind: "leave"; message: string; versionRejected: boolean }
  | { kind: "waiting-host"; reconnectSince: number; message: string }
  | { kind: "error"; error: string };

/**
 * 426/403 = keluar dari lobby; 404 = Host hilang sementara, tunggu sampai LOBBY_GUEST_GRACE_MS
 * sejak `reconnectSince`; lainnya (jaringan) = tetap di lobby dan coba lagi.
 */
export function interpretGuestHeartbeat(res: LobbyResponse, reconnectSince: number, now: number): GuestHeartbeatOutcome {
  if (res.ok && res.data?.lobby) return { kind: "ok", memberToken: res.data.memberToken || null, lobby: res.data.lobby };
  const detail = responseError(res);
  if (res.status === 426) return { kind: "leave", message: detail, versionRejected: true };
  if (res.status === 403) return { kind: "leave", message: detail, versionRejected: false };
  if (res.status === 404) {
    const since = reconnectSince || now;
    if (now - since > LOBBY_GUEST_GRACE_MS) return { kind: "leave", message: "Lobby not found or already closed.", versionRejected: false };
    const left = Math.ceil((LOBBY_GUEST_GRACE_MS - (now - since)) / 1000);
    return { kind: "waiting-host", reconnectSince: since, message: `Host disconnected · reconnecting (${left}s)…` };
  }
  return { kind: "error", error: detail };
}

/** Hasil scan daftar lobby: kompatibilitas ditentukan protokol lobby, bukan versi extension. */
export function interpretLobbyScan(res: LobbyResponse, protocol: number, extensionVersion: string) {
  const lobbies = res.data?.lobbies;
  if (!res.ok || !Array.isArray(lobbies)) {
    return { kind: "disconnected" as const, error: responseError(res) };
  }
  const minProto = Number(res.data?.minProtocol) || 0;
  if (res.data?.versionOk === false || (minProto && protocol < minProto)) {
    return {
      kind: "version-rejected" as const,
      error: `This extension version (v${extensionVersion}) uses an older lobby protocol (v${protocol}; server needs v${minProto || "?"} or later). Update and reload the extension.`
    };
  }
  return { kind: "ok" as const, lobbies: lobbies as LobbySnapshot[] };
}

/** Badan balasan lobby dari pesan WebSocket `result` (tidak tepercaya): field bertipe salah dibuang. */
export function parseLobbyResponseData(raw: unknown): LobbyResponse["data"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const out: NonNullable<LobbyResponse["data"]> = { ...src };
  delete out.lobby;
  delete out.code;
  delete out.hostToken;
  delete out.memberToken;
  delete out.detail;
  if (src.lobby && typeof src.lobby === "object" && !Array.isArray(src.lobby)) out.lobby = src.lobby as LobbySnapshot;
  for (const key of ["code", "hostToken", "memberToken", "detail"] as const) {
    const v = src[key];
    if (typeof v === "string") out[key] = v;
  }
  return out;
}
