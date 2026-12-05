// Akun web ojol.jnck.pl: pairing device code, status terverifikasi, Sync cookie, dan markup workspace.
import assert from "node:assert/strict";
import test from "node:test";
import { runModule } from "./helpers/bundle.mjs";

const W = await import("../src/shared/web-account.ts");
const UI = await import("../src/shared/workspace/web-account-ui.ts");
const BASE = "https://ojol.jnck.pl";
const gameTab = { id: "extension", frameId: 0, url: "https://www.kampungsebelah.com/kampung" };
const plain = (v) => JSON.parse(JSON.stringify(v));

function background(routes, { cookie = null } = {}) {
  let listener;
  const storage = new Map();
  const calls = [];
  const tabsOpened = [];
  const cookieCalls = [];
  const event = { addListener() {} };
  runModule("entrypoints/background.ts", {
    AbortSignal,
    fetch: async (url, options) => {
      calls.push({ url, options, body: options.body ? JSON.parse(options.body) : undefined });
      const route = routes[`${options.method} ${url.replace(BASE, "")}`];
      if (!route) throw new Error(`unexpected ${options.method} ${url}`);
      const [status, data] = typeof route === "function" ? route(options) : route;
      return { ok: status < 400, status, json: async () => data };
    },
    chrome: {
      runtime: { id: "extension", onMessage: { addListener(fn) { listener = fn; } }, onConnect: event },
      storage: {
        local: {
          get: async (key) => ({ [key]: storage.get(key) }),
          set: async (entries) => Object.entries(entries).forEach(([k, v]) => storage.set(k, v)),
          remove: async (keys) => [].concat(keys).forEach((k) => storage.delete(k))
        }
      },
      cookies: { get: async (details) => { cookieCalls.push(details); return cookie; } },
      tabs: { onRemoved: event, onReplaced: event, onUpdated: event, create: async (props) => { tabsOpened.push(props); return {}; } }
    }
  });
  const send = (action, sender = gameTab) => new Promise((resolve) => {
    const handled = listener({ type: "ks_web_account", action }, sender, resolve);
    if (handled === undefined) resolve(undefined);
  });
  return { send, calls, cookieCalls, storage, tabsOpened };
}

const ME = [200, {
  user: { username: "kuki", name: "Kuki", status: "approved", verified: true },
  accounts: [
    { id: "a1", name: "Utama", nickname: "Kuki", session: "ok", running: true },
    { id: "a2", name: "Cadangan", nickname: "Kuki2", session: "expired", running: false },
    { id: "bad", name: "x", session: "weird" }
  ]
}];

const LINK = "L".repeat(32);

test("pairing: kode pengguna tampil, kode perangkat & token tidak pernah masuk state publik", async () => {
  let approved = false;
  const client = background({
    "POST /api/extension/pair/start": [200, { device_code: "DEVICE-SECRET", user_code: "ABCD-EFGH", expires_in: 600, verify_path: "/extension/connect", link_path: `/extension/connect?pair=${LINK}` }],
    "POST /api/extension/pair/poll": () => approved
      ? [200, { state: "linked", token: "TOKEN-SECRET", user: ME[1].user }]
      : [200, { state: "pending" }],
    "GET /api/extension/me": ME
  });
  assert.equal((await client.send("state")).state.mode, "unset");
  assert.equal(client.calls.length, 0, "belum ter-link: tanpa request");

  const started = await client.send("pairStart");
  assert.equal(started.state.mode, "pairing");
  assert.equal(started.state.pairing.code, "ABCD-EFGH");
  assert.equal(started.state.pairing.url, `${BASE}/extension/connect`, "URL publik tanpa token link");
  assert.deepEqual(plain(client.tabsOpened), [{ url: `${BASE}/extension/connect?pair=${LINK}`, active: true }], "link auto-connect dibuka otomatis");
  assert.doesNotMatch(JSON.stringify(client.storage.get(W.WEB_STATE_KEY)), new RegExp(LINK), "token link hanya di service worker");
  await client.send("pairOpen");
  assert.equal(client.tabsOpened.length, 2, "Open approval page membuka link lagi");
  assert.equal((await client.send("pairPoll")).state.mode, "pairing");
  assert.deepEqual(client.calls.at(-1).body, { device_code: "DEVICE-SECRET" });

  approved = true;
  const linked = await client.send("pairPoll");
  assert.equal(linked.state.mode, "linked");
  assert.equal(linked.state.user.verified, true);
  assert.deepEqual(plain(linked.state.accounts.map((a) => [a.id, a.session])), [["a1", "ok"], ["a2", "expired"]], "baris tidak valid dibuang");
  assert.equal(client.calls.at(-1).options.headers.Authorization, "Bearer TOKEN-SECRET");
  assert.equal(client.calls.at(-1).options.credentials, "omit");
  const publicState = JSON.stringify(client.storage.get(W.WEB_STATE_KEY));
  assert.doesNotMatch(publicState, /SECRET/, "state publik tanpa token/kode perangkat");
  assert.equal(client.storage.has("ks_web_pair"), false, "kode perangkat dihapus setelah ditukar");
});

test("Sync cookie: membaca cookie sesi game lewat chrome.cookies dan mengirim bentuk yang diterima server", async () => {
  const client = background({
    "GET /api/extension/me": ME,
    "POST /api/extension/cookie-sync": [200, { success: true, message: "Cookie 'Kuki2' tersinkron." }]
  }, {
    cookie: { name: "__Secure-better-auth.session_token", value: "SESSION", domain: "www.kampungsebelah.com", path: "/", secure: true, httpOnly: true, sameSite: "lax", expirationDate: 1900000000.5 }
  });
  client.storage.set("ks_web_link", { token: "T" });
  client.storage.set(W.WEB_STATE_KEY, { mode: "linked", user: ME[1].user, accounts: [], checkedAt: 0 });
  const res = await client.send("syncCookie");
  assert.equal(res.ok, true);
  assert.equal(res.message, "Cookie 'Kuki2' tersinkron.");
  assert.deepEqual(plain(client.cookieCalls), [{ url: "https://www.kampungsebelah.com/", name: "__Secure-better-auth.session_token" }]);
  const sync = client.calls.find((c) => c.url.endsWith("/cookie-sync"));
  assert.deepEqual(sync.body, { name: "__Secure-better-auth.session_token", value: "SESSION", domain: "www.kampungsebelah.com", path: "/", secure: true, httpOnly: true, sameSite: "Lax", expires: 1900000000.5 });
  assert.equal(sync.options.headers.Authorization, "Bearer T");
  assert.ok(client.calls.at(-1).url.endsWith("/api/extension/me"), "status diperbarui setelah sync");
});

test("Sync cookie: tanpa sesi game di browser tidak mengirim apa pun; error server diteruskan", async () => {
  const noCookie = background({ "GET /api/extension/me": ME });
  noCookie.storage.set("ks_web_link", { token: "T" });
  noCookie.storage.set(W.WEB_STATE_KEY, { mode: "linked", user: ME[1].user, accounts: [] });
  const res = await noCookie.send("syncCookie");
  assert.equal(res.ok, false);
  assert.match(res.message, /Sign in to KampungSebelah/);
  assert.equal(noCookie.calls.length, 0);

  const rejected = background({
    "GET /api/extension/me": ME,
    "POST /api/extension/cookie-sync": [404, { detail: "Akun game 'X' belum terdaftar di web." }]
  }, { cookie: { name: "n", value: "v", domain: "www.kampungsebelah.com", path: "/", secure: true, httpOnly: true } });
  rejected.storage.set("ks_web_link", { token: "T" });
  rejected.storage.set(W.WEB_STATE_KEY, { mode: "linked", user: ME[1].user, accounts: [] });
  const r = await rejected.send("syncCookie");
  assert.equal(r.ok, false);
  assert.equal(r.message, "Akun game 'X' belum terdaftar di web.");
});

test("token dicabut di web (401): kembali ke unset & token dihapus; guest dan sender asing", async () => {
  const client = background({ "GET /api/extension/me": [401, { detail: "x" }] });
  client.storage.set("ks_web_link", { token: "T" });
  client.storage.set(W.WEB_STATE_KEY, { mode: "linked", user: ME[1].user, accounts: [], checkedAt: 0 });
  const res = await client.send("refresh");
  assert.equal(res.state.mode, "unset");
  assert.equal(res.message, W.WEB_TEXT.revoked);
  assert.equal(client.storage.has("ks_web_link"), false);

  assert.equal((await client.send("guest")).state.mode, "guest");
  assert.equal(await client.send("state", { ...gameTab, url: "https://example.com/" }), undefined, "origin lain ditolak");
});

test("contract: aksi ks_web_account divalidasi", async () => {
  const { parseRuntimeRequest } = await import("../src/core/messaging/contract.ts");
  assert.deepEqual(parseRuntimeRequest({ type: "ks_web_account", action: "syncCookie" }), { type: "ks_web_account", action: "syncCookie" });
  assert.equal(parseRuntimeRequest({ type: "ks_web_account", action: "fetch" }), null);
  assert.equal(parseRuntimeRequest({ type: "ks_web_account" }), null);
});

test("UI: onboarding, pairing, sesi kedaluwarsa & About; data server di-escape", () => {
  const idle = { busy: null, message: null, failed: false };
  assert.match(UI.webNoticeHtml(W.parseWebState({ mode: "unset" }), idle), /data-ws-action="web-connect".*data-ws-action="web-guest"/s);
  assert.equal(UI.webNoticeHtml(W.parseWebState({ mode: "guest" }), idle), "");
  const pairing = W.parseWebState({ mode: "pairing", pairing: { code: "ABCD-EFGH", url: `${BASE}/extension/connect`, expiresAt: 1 } });
  assert.match(UI.webNoticeHtml(pairing, idle), /data-ws-action="web-open"[^>]*>.*Open approval page/s, "link dibuka service worker, bukan href di DOM halaman");
  assert.doesNotMatch(UI.webNoticeHtml(pairing, idle), /href=|pair=/);
  assert.doesNotMatch(UI.webNoticeHtml(pairing, idle), /ABCD-EFGH/, "kode pairing tidak pernah ada di DOM halaman (diisi di shadow root tertutup)");
  assert.match(UI.webNoticeHtml(pairing, idle), /data-ws-pair-code/);
  assert.equal(W.parseWebState({ mode: "pairing", pairing: { code: "A", url: "https://evil.example/", expiresAt: 1 } }).pairing, null, "URL pairing hanya ojol.jnck.pl");

  const linked = W.parseWebState({ mode: "linked", user: { username: "<b>kuki</b>", status: "approved", verified: true },
    accounts: [{ id: "a", name: "n", nickname: "<img src=x>", session: "expired", running: false }] });
  const notice = UI.webNoticeHtml(linked, { busy: "sync", message: null, failed: false }, "<IMG src=x>");
  assert.match(notice, /data-tone="warn"/);
  assert.match(notice, /data-ws-action="web-sync"/, "akun game di browser ini kedaluwarsa: Sync tersedia");
  assert.match(notice, /aria-busy="true"/);
  assert.doesNotMatch(notice, /<img/);
  assert.match(notice, /to &lt;b&gt;kuki&lt;\/b&gt; on ojol\.jnck\.pl/, "Sync menyebut akun web tujuan");
  const about = UI.webAboutHtml(linked, idle);
  assert.match(about, /Verified · &lt;b&gt;kuki&lt;\/b&gt;/);
  assert.match(about, /Session expired/);
  assert.match(about, /data-ws-action="web-disconnect"/);
  assert.match(UI.webAboutHtml(W.parseWebState({ mode: "guest" }), idle), /Guest.*data-ws-action="web-connect"/s);
  const pending = W.parseWebState({ mode: "linked", user: { username: "kuki", status: "pending", verified: false }, accounts: [{ id: "a", name: "n", session: "expired" }] });
  assert.equal(UI.webNoticeHtml(pending, idle, "n"), "", "belum diverifikasi: tanpa pemberitahuan");
  assert.match(UI.webAboutHtml(pending, idle), /Pending approval · kuki/);
  assert.equal(W.accountsNeedingSync(pending).length, 0, "belum diverifikasi: tanpa peringatan sync");
});

test("UI: sesi kedaluwarsa akun game lain hanya informasi, tanpa tombol Sync", () => {
  const idle = { busy: null, message: null, failed: false };
  const state = W.parseWebState({ mode: "linked", user: { username: "zeta", status: "approved", verified: true }, accounts: [
    { id: "a1", name: "Satu", nickname: "Eskobar", session: "expired", running: false },
    { id: "a2", name: "Dua", nickname: "Eskanor", session: "expired", running: false },
    { id: "a3", name: "Tiga", nickname: "baelz", session: "ok", running: true }
  ] });

  const other = UI.webNoticeHtml(state, idle, "baelz");
  assert.doesNotMatch(other, /web-sync/, "browser login sebagai akun lain: Sync tidak membantu");
  assert.doesNotMatch(other, /data-tone="warn"/);
  assert.doesNotMatch(other, /kp-callout__actions/);
  assert.match(other, /Eskobar, Eskanor stopped on ojol\.jnck\.pl/);
  assert.match(other, /signed in as baelz, a different game account/);

  const unknown = UI.webNoticeHtml(state, idle, null);
  assert.doesNotMatch(unknown, /web-sync/, "akun browser belum diketahui: tanpa Sync");
  assert.match(unknown, /Couldn&#39;t tell which game account/);

  const mine = UI.webNoticeHtml(state, idle, "eskanor");
  assert.match(mine, /data-ws-action="web-sync"/, "nickname dicocokkan tanpa beda huruf besar/kecil");
  assert.match(mine, /Eskanor stopped on ojol\.jnck\.pl.*signed in as Eskanor/s);
  assert.match(mine, /Also expired: Eskobar/);

  const byName = W.sessionNotice(W.parseWebState({ mode: "linked", user: { username: "zeta", status: "approved", verified: true },
    accounts: [{ id: "a", name: "Kuki", session: "expired", running: false }] }), "kuki");
  assert.equal(byName?.kind, "sync", "akun tanpa profil tersimpan dicocokkan lewat nama akun");
});

test("parseGameNickname: bentuk respons /api/game/me", () => {
  assert.equal(W.parseGameNickname({ profile: { nickname: " baelz " } }), "baelz");
  assert.equal(W.parseGameNickname({ nickname: "a" }), "a");
  assert.equal(W.parseGameNickname({ profile: { nama: "b" } }), "b");
  assert.equal(W.parseGameNickname({ profile: {} }), null);
  assert.equal(W.parseGameNickname("x"), null);
  assert.equal(W.parseGameNickname({ nickname: "x".repeat(41) }), null);
});
