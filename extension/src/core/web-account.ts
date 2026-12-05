// Service worker: akun web ojol.jnck.pl (pairing device code, status terverifikasi, sinkronisasi cookie sesi game).
// Token extension dan kode perangkat hanya dipakai di sini (kunci ks_web_link/ks_web_pair); content script dan
// popup hanya memakai state publik. Halaman game tidak bisa membaca chrome.storage.
import {
  EMPTY_WEB_STATE, parseGameAccounts, parsePairPoll, parsePairStart, parseWebState, parseWebUser, serverSameSite,
  WEB_BASE_URL, WEB_STATE_KEY, WEB_TEXT, type WebAccountAction, type WebAccountResult, type WebAccountState
} from "../shared/web-account.ts";
import type { Handler } from "./messaging/router.ts";
import { GAME_ORIGIN_RE, isOwnTopFrame, serverFetch } from "./net.ts";

/** Rahasia: hanya service worker. */
const LINK_KEY = "ks_web_link";
const PAIR_KEY = "ks_web_pair";
const GAME_COOKIE_URL = "https://www.kampungsebelah.com/";
const GAME_COOKIE_NAME = "__Secure-better-auth.session_token";
const STATE_TTL_MS = 2 * 60 * 1000;
const TIMEOUT_MS = 8000;
/** Server memverifikasi cookie ke game, menghentikan worker (≤30 dtk), lalu memasang sesi. */
const SYNC_TIMEOUT_MS = 60000;

interface PairSecret { deviceCode: string; linkPath: string | null }

type ApiResult = { ok: true; status: number; data: unknown } | { ok: false; status: number; data: unknown };

async function api(path: string, init: { method?: "GET" | "POST"; token?: string; body?: unknown; timeoutMs?: number } = {}): Promise<ApiResult> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  try {
    // Semua endpoint akun aman diulang (pair/start hanya membuat kode baru).
    const response = await serverFetch(`${WEB_BASE_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      credentials: "omit",
      redirect: "error"
    }, { timeoutMs: init.timeoutMs ?? TIMEOUT_MS, idempotent: true });
    const data: unknown = await response.json().catch(() => null);
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

const detail = (data: unknown): string | undefined => {
  const d = typeof data === "object" && data !== null ? (data as Record<string, unknown>).detail : undefined;
  return typeof d === "string" && d.length <= 300 ? d : undefined;
};

async function read<T>(key: string, pick: (v: unknown) => T | null): Promise<T | null> {
  try {
    const stored: Record<string, unknown> = await chrome.storage.local.get(key);
    return pick(stored[key]);
  } catch {
    return null;
  }
}

const readToken = (): Promise<string | null> => read(LINK_KEY, (v) => {
  const token = typeof v === "object" && v !== null ? (v as Record<string, unknown>).token : null;
  return typeof token === "string" && token.length > 0 && token.length <= 128 ? token : null;
});
const readPair = (): Promise<PairSecret | null> => read(PAIR_KEY, (v) => {
  const rec = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
  const code = rec.deviceCode;
  const link = typeof rec.linkPath === "string" && /^\/extension\/connect\?pair=[A-Za-z0-9_-]{32}$/.test(rec.linkPath) ? rec.linkPath : null;
  return typeof code === "string" && code.length > 0 && code.length <= 128 ? { deviceCode: code, linkPath: link } : null;
});

/** Buka halaman persetujuan (link auto-connect bila ada, selain itu halaman kode) di tab baru. */
async function openApproval(pair: PairSecret | null, fallbackUrl: string | null): Promise<void> {
  const url = pair?.linkPath ? `${WEB_BASE_URL}${pair.linkPath}` : fallbackUrl;
  if (!url) return;
  try {
    await chrome.tabs.create({ url, active: true });
  } catch { /* tab tidak bisa dibuka: kode tetap tampil di workspace */ }
}
const readState = (): Promise<WebAccountState> => read(WEB_STATE_KEY, parseWebState).then((s) => s ?? { ...EMPTY_WEB_STATE });

async function saveState(state: WebAccountState): Promise<WebAccountState> {
  await chrome.storage.local.set({ [WEB_STATE_KEY]: state }).catch(() => {});
  return state;
}

async function forget(mode: "unset" | "guest"): Promise<WebAccountState> {
  await chrome.storage.local.remove([LINK_KEY, PAIR_KEY]).catch(() => {});
  return saveState({ ...EMPTY_WEB_STATE, mode });
}

/** Ambil status akun dari server. 401 = token dicabut → kembali ke "unset". */
async function refresh(state: WebAccountState): Promise<WebAccountResult> {
  const token = await readToken();
  if (!token) return { ok: false, state: state.mode === "linked" ? await forget("unset") : state };
  const res = await api("/api/extension/me", { token });
  if (res.status === 401) return { ok: false, state: await forget("unset"), message: WEB_TEXT.revoked };
  const user = res.ok && typeof res.data === "object" && res.data !== null ? parseWebUser((res.data as Record<string, unknown>).user) : null;
  if (!user) return { ok: false, state: await saveState({ ...state, mode: "linked", offline: true }) };
  const accounts = parseGameAccounts((res.data as Record<string, unknown>).accounts);
  return { ok: true, state: await saveState({ mode: "linked", user, accounts, pairing: null, checkedAt: Date.now(), offline: false }) };
}

async function pairStart(): Promise<WebAccountResult> {
  const res = await api("/api/extension/pair/start", { method: "POST" });
  const start = res.ok ? parsePairStart(res.data) : null;
  const current = await readState();
  if (!start) return { ok: false, state: current, message: detail(res.data) ?? WEB_TEXT.failed };
  const secret: PairSecret = { deviceCode: start.deviceCode, linkPath: start.linkPath };
  await chrome.storage.local.set({ [PAIR_KEY]: secret }).catch(() => {});
  const state = await saveState({
    ...EMPTY_WEB_STATE,
    mode: "pairing",
    pairing: { code: start.userCode, url: `${WEB_BASE_URL}${start.verifyPath}`, expiresAt: Date.now() + start.expiresIn * 1000 }
  });
  // Default: langsung buka link auto-connect (satu klik di web). Kode di workspace = cadangan.
  await openApproval(secret, null);
  return { ok: true, state };
}

async function pairPoll(state: WebAccountState): Promise<WebAccountResult> {
  const pair = await readPair();
  if (state.mode !== "pairing" || !pair) return { ok: false, state };
  if (state.pairing && state.pairing.expiresAt <= Date.now()) {
    return { ok: false, state: await forget("unset"), message: WEB_TEXT.pairExpired };
  }
  const res = await api("/api/extension/pair/poll", { method: "POST", body: { device_code: pair.deviceCode } });
  const poll = res.ok ? parsePairPoll(res.data) : null;
  if (!poll || poll.state === "pending") return { ok: true, state };
  if (poll.state === "expired") return { ok: false, state: await forget("unset"), message: WEB_TEXT.pairExpired };
  await chrome.storage.local.set({ [LINK_KEY]: { token: poll.token } }).catch(() => {});
  await chrome.storage.local.remove(PAIR_KEY).catch(() => {});
  return refresh({ ...EMPTY_WEB_STATE, mode: "linked", user: poll.user });
}

async function unlink(): Promise<WebAccountResult> {
  const token = await readToken();
  if (token) await api("/api/extension/unlink", { method: "POST", token });
  return { ok: true, state: await forget("unset") };
}

async function syncCookie(state: WebAccountState): Promise<WebAccountResult> {
  const token = await readToken();
  if (state.mode !== "linked" || !token) return { ok: false, state, message: WEB_TEXT.failed };
  let cookie: chrome.cookies.Cookie | null = null;
  try {
    cookie = (await chrome.cookies.get({ url: GAME_COOKIE_URL, name: GAME_COOKIE_NAME })) ?? null;
  } catch {
    cookie = null;
  }
  if (!cookie?.value) return { ok: false, state, message: "Sign in to KampungSebelah in this browser first." };
  const res = await api("/api/extension/cookie-sync", {
    method: "POST",
    token,
    timeoutMs: SYNC_TIMEOUT_MS,
    body: {
      name: cookie.name,
      value: cookie.value,
      domain: cookie.domain,
      path: cookie.path,
      secure: cookie.secure,
      httpOnly: cookie.httpOnly,
      sameSite: serverSameSite(cookie.sameSite),
      expires: typeof cookie.expirationDate === "number" ? cookie.expirationDate : undefined
    }
  });
  if (res.status === 401) return { ok: false, state: await forget("unset"), message: WEB_TEXT.revoked };
  const message = res.ok
    ? (typeof (res.data as Record<string, unknown> | null)?.message === "string" ? String((res.data as Record<string, unknown>).message).slice(0, 300) : undefined)
    : detail(res.data) ?? WEB_TEXT.failed;
  const next = await refresh(state);
  return { ok: res.ok, state: next.state, message };
}

async function run(action: WebAccountAction): Promise<WebAccountResult> {
  const state = await readState();
  switch (action) {
    case "state":
      if (state.mode === "linked" && (!state.checkedAt || Date.now() - state.checkedAt >= STATE_TTL_MS)) return refresh(state);
      return { ok: true, state };
    case "refresh":
      return state.mode === "linked" ? refresh(state) : { ok: true, state };
    case "pairStart":
      return state.mode === "linked" ? { ok: true, state } : pairStart();
    case "pairPoll":
      return pairPoll(state);
    case "pairOpen":
      if (state.mode === "pairing") await openApproval(await readPair(), state.pairing?.url ?? null);
      return { ok: true, state };
    case "pairCancel":
      return state.mode === "pairing" ? { ok: true, state: await forget("unset") } : { ok: true, state };
    case "guest":
      return state.mode === "linked" ? { ok: true, state } : { ok: true, state: await forget("guest") };
    case "unlink":
      return unlink();
    case "syncCookie":
      return syncCookie(state);
  }
}

// Satu aksi pada satu waktu: mencegah dua pairing/sync paralel dari beberapa tab.
let queue: Promise<unknown> = Promise.resolve();

export const webAccountHandler: Handler<"ks_web_account"> = {
  accepts: (_request, sender) => isOwnTopFrame(sender, GAME_ORIGIN_RE),
  handle(request) {
    const next = queue.then(() => run(request.action), () => run(request.action));
    queue = next.catch(() => {});
    return next;
  }
};
