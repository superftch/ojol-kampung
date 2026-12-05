// Akun web ojol.jnck.pl untuk extension: tipe, parser respons server (tidak tepercaya), dan teks UI.
// Modul murni: tanpa chrome.* atau DOM. Service worker (core/web-account.ts) memegang token & request;
// workspace dan popup hanya membaca state publik (tanpa token).

export const WEB_BASE_URL = "https://ojol.jnck.pl";
/** State publik terakhir (tanpa token) di chrome.storage.local; ditulis service worker, dibaca popup/workspace. */
export const WEB_STATE_KEY = "ks_web_state";

export type WebMode = "unset" | "guest" | "pairing" | "linked";
export type WebSession = "ok" | "expired" | "missing";

export interface WebUser {
  username: string;
  name: string | null;
  status: string;
  verified: boolean;
}

export interface WebGameAccount {
  id: string;
  name: string;
  nickname: string | null;
  session: WebSession;
  running: boolean;
}

export interface WebPairing {
  code: string;
  url: string;
  expiresAt: number;
}

export interface WebAccountState {
  mode: WebMode;
  user: WebUser | null;
  accounts: WebGameAccount[];
  pairing: WebPairing | null;
  checkedAt: number | null;
  /** Cek terakhir gagal karena jaringan/server; data akun adalah hasil cek sebelumnya. */
  offline: boolean;
}

export type WebAccountAction = "state" | "refresh" | "pairStart" | "pairPoll" | "pairCancel" | "pairOpen" | "guest" | "unlink" | "syncCookie";
export const WEB_ACCOUNT_ACTIONS: readonly WebAccountAction[] = [
  "state", "refresh", "pairStart", "pairPoll", "pairCancel", "pairOpen", "guest", "unlink", "syncCookie"
];

export interface WebAccountResult {
  ok: boolean;
  state: WebAccountState;
  /** Pesan hasil aksi (dari server atau teks extension), polos. */
  message?: string;
}

export const EMPTY_WEB_STATE: WebAccountState = {
  mode: "unset", user: null, accounts: [], pairing: null, checkedAt: null, offline: false
};

export const WEB_TEXT = {
  onboardTitle: "Connect your ojol.jnck.pl account",
  onboardBody: "Link this extension to your web account to see your verified status and keep game sessions in sync.",
  connect: "Connect",
  useGuest: "Use as guest",
  pairTitle: "Approve this extension",
  pairBody: "We opened ojol.jnck.pl in a new tab. Sign in if asked, then press the connect button there. Or enter this code:",
  pairOpen: "Open approval page",
  pairWaiting: "Waiting for approval…",
  pairExpired: "The code expired. Connect again.",
  cancel: "Cancel",
  sessionTitle: "Web session expired",
  sessionBody: (names: string): string => `${names} stopped on ojol.jnck.pl because the saved game session expired.`,
  sessionHint: (username: string): string => `Sends the game session signed in on this browser to ${username} on ojol.jnck.pl.`,
  sessionSyncHere: (name: string): string => `This browser is signed in as ${name}, so you can sync it now.`,
  sessionOthersAlso: (names: string): string => `Also expired: ${names}. Sign in as that account in this browser to sync it.`,
  sessionOtherAccount: (name: string): string =>
    `This browser is signed in as ${name}, a different game account, so it can't renew them here.`,
  sessionUnknownAccount: "Couldn't tell which game account this browser is signed in as.",
  sessionHowToFix: "To renew one, sign in to KampungSebelah as that account in this browser and sync from here, or update its cookie on the web dashboard.",
  popupSyncHint: "Sign in as that account in a game tab and open the workspace to sync.",
  syncCookie: "Sync cookie",
  syncing: "Syncing…",
  accountTitle: "Account",
  accountVerified: (username: string): string => `Verified · ${username}`,
  accountPending: (username: string): string => `Pending approval · ${username}`,
  accountGuest: "Guest",
  accountNone: "Not connected",
  accountOffline: "Couldn't reach ojol.jnck.pl",
  gameAccounts: "Game accounts",
  sessionOk: "Running",
  sessionStopped: "Stopped",
  sessionExpired: "Session expired",
  sessionMissing: "No session",
  disconnect: "Disconnect",
  failed: "Something went wrong. Try again.",
  revoked: "This extension was disconnected from the web. Connect again."
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const text = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.length > 0 && value.length <= max ? value : null;

export function parseWebUser(value: unknown): WebUser | null {
  if (!isRecord(value)) return null;
  const username = text(value.username, 64);
  const status = text(value.status, 32);
  if (!username || !status) return null;
  return { username, name: text(value.name, 80), status, verified: value.verified === true };
}

const SESSIONS: ReadonlySet<string> = new Set(["ok", "expired", "missing"]);

export function parseGameAccounts(value: unknown): WebGameAccount[] {
  if (!Array.isArray(value)) return [];
  const rows: WebGameAccount[] = [];
  for (const item of value.slice(0, 50)) {
    if (!isRecord(item)) continue;
    const id = text(item.id, 64);
    const name = text(item.name, 80);
    if (!id || !name || typeof item.session !== "string" || !SESSIONS.has(item.session)) continue;
    rows.push({ id, name, nickname: text(item.nickname, 40), session: item.session as WebSession, running: item.running === true });
  }
  return rows;
}

export interface PairStart {
  deviceCode: string;
  userCode: string;
  expiresIn: number;
  verifyPath: string;
  /** Link auto-connect satu klik (berisi token rahasia; hanya disimpan service worker). */
  linkPath: string | null;
}

export function parsePairStart(value: unknown): PairStart | null {
  if (!isRecord(value)) return null;
  const deviceCode = text(value.device_code, 128);
  const userCode = typeof value.user_code === "string" && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(value.user_code) ? value.user_code : null;
  const verifyPath = typeof value.verify_path === "string" && /^\/[A-Za-z0-9/_-]{1,64}$/.test(value.verify_path) ? value.verify_path : null;
  const expiresIn = typeof value.expires_in === "number" && value.expires_in > 0 && value.expires_in <= 3600 ? value.expires_in : null;
  const linkPath = typeof value.link_path === "string" && /^\/extension\/connect\?pair=[A-Za-z0-9_-]{32}$/.test(value.link_path) ? value.link_path : null;
  return deviceCode && userCode && verifyPath && expiresIn ? { deviceCode, userCode, expiresIn, verifyPath, linkPath } : null;
}

export type PairPoll = { state: "pending" } | { state: "expired" } | { state: "linked"; token: string; user: WebUser };

export function parsePairPoll(value: unknown): PairPoll | null {
  if (!isRecord(value)) return null;
  if (value.state === "pending" || value.state === "expired") return { state: value.state };
  if (value.state !== "linked") return null;
  const token = text(value.token, 128);
  const user = parseWebUser(value.user);
  return token && user ? { state: "linked", token, user } : null;
}

export function parseWebState(value: unknown): WebAccountState {
  if (!isRecord(value)) return { ...EMPTY_WEB_STATE };
  const mode: WebMode = value.mode === "guest" || value.mode === "pairing" || value.mode === "linked" ? value.mode : "unset";
  let pairing: WebPairing | null = null;
  if (isRecord(value.pairing)) {
    const code = text(value.pairing.code, 16);
    const url = typeof value.pairing.url === "string" && value.pairing.url.startsWith(`${WEB_BASE_URL}/`) ? value.pairing.url : null;
    const expiresAt = typeof value.pairing.expiresAt === "number" ? value.pairing.expiresAt : null;
    if (code && url && expiresAt) pairing = { code, url, expiresAt };
  }
  return {
    mode,
    user: parseWebUser(value.user),
    accounts: parseGameAccounts(value.accounts),
    pairing: mode === "pairing" ? pairing : null,
    checkedAt: typeof value.checkedAt === "number" ? value.checkedAt : null,
    offline: value.offline === true
  };
}

/** Akun game yang sesinya di web perlu disinkronkan (kedaluwarsa/ditolak). */
export function accountsNeedingSync(state: WebAccountState): WebGameAccount[] {
  if (state.mode !== "linked" || !state.user?.verified) return [];
  return state.accounts.filter((a) => a.session === "expired");
}

/** Nickname pemain dari GET /api/game/me (respons game tidak tepercaya); null bila tidak ada. */
export function parseGameNickname(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const profile = isRecord(body.profile) ? body.profile : null;
  const pick = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const nick = pick(profile?.nickname) || pick(body.nickname) || pick(profile?.nama) || pick(body.nama);
  return nick && nick.length <= 40 ? nick : null;
}

/** Akun web ini memakai akun game yang sedang login di browser (nickname profil atau nama akun). */
export function isBrowserAccount(account: WebGameAccount, browserNickname: string | null): boolean {
  if (!browserNickname) return false;
  const wanted = browserNickname.toLowerCase();
  return [account.nickname, account.name].some((n) => n !== null && n.toLowerCase() === wanted);
}

export type SessionNotice =
  /** Akun game di browser ini termasuk yang kedaluwarsa: Sync bisa memulihkannya. */
  | { kind: "sync"; account: WebGameAccount; others: WebGameAccount[] }
  /** Hanya akun lain yang kedaluwarsa: informasi saja, Sync dari browser ini tidak membantu. */
  | { kind: "info"; accounts: WebGameAccount[] };

export function sessionNotice(state: WebAccountState, browserNickname: string | null): SessionNotice | null {
  const stale = accountsNeedingSync(state);
  if (stale.length === 0) return null;
  const account = stale.find((a) => isBrowserAccount(a, browserNickname));
  if (!account) return { kind: "info", accounts: stale };
  return { kind: "sync", account, others: stale.filter((a) => a !== account) };
}

export function accountLabel(state: WebAccountState): string {
  if (state.mode === "guest") return WEB_TEXT.accountGuest;
  if (state.mode !== "linked" || !state.user) return WEB_TEXT.accountNone;
  return state.user.verified ? WEB_TEXT.accountVerified(state.user.username) : WEB_TEXT.accountPending(state.user.username);
}

export function sessionLabel(account: WebGameAccount): string {
  if (account.session === "expired") return WEB_TEXT.sessionExpired;
  if (account.session === "missing") return WEB_TEXT.sessionMissing;
  return account.running ? WEB_TEXT.sessionOk : WEB_TEXT.sessionStopped;
}

export function accountDisplayName(account: WebGameAccount): string {
  return account.nickname ?? account.name;
}

/** Nilai sameSite chrome.cookies → bentuk server ("Lax"/"Strict"/"None"); lainnya dihilangkan. */
export function serverSameSite(value: unknown): "Lax" | "Strict" | "None" | undefined {
  if (value === "lax") return "Lax";
  if (value === "strict") return "Strict";
  if (value === "no_restriction") return "None";
  return undefined;
}
