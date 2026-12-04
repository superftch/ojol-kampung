import test from "node:test";
import assert from "node:assert/strict";
import { createManifest } from "../src/manifest.ts";
import { isAllowedLobbyUrl } from "../src/features/mancing/background.ts";
import * as rules from "../src/features/mancing/lobby-rules.ts";
import { LOBBY_PROTOCOL_VERSION } from "../src/features/mancing/lobby-protocol.ts";
import { LOBBY_WS_PING_MS, createLobbyRestClient, createLobbySocket } from "../src/features/mancing/lobby-transport.ts";

test("mancing-lobby: manifest mengizinkan server lobby & server lokal", () => {
  const manifest = createManifest("0.0.0");
  assert.ok(manifest.host_permissions.includes("https://ojol.jnck.pl/*"));
  assert.ok(manifest.host_permissions.includes("http://localhost:*/*"));
  assert.ok(manifest.host_permissions.includes("http://127.0.0.1:*/*"));
});

test("mancing-lobby: proxy background hanya ke server lobby yang diizinkan", () => {
  const rest = ["https:", "http:"];
  const ws = ["wss:", "ws:"];
  assert.equal(isAllowedLobbyUrl("https://ojol.jnck.pl/api/mancing-lobby/host", rest), true);
  assert.equal(isAllowedLobbyUrl("http://ojol.jnck.pl/api/mancing-lobby/host", rest), false, "server produksi wajib https");
  assert.equal(isAllowedLobbyUrl("https://ojol.jnck.pl/api/lain", rest), false, "di luar /api/mancing-lobby");
  assert.equal(isAllowedLobbyUrl("https://evil.example/api/mancing-lobby/host", rest), false);
  assert.equal(isAllowedLobbyUrl("http://localhost:8000/api/mancing-lobby", rest), true);
  assert.equal(isAllowedLobbyUrl("wss://ojol.jnck.pl/api/mancing-lobby/ws/ABC", ws), true);
  assert.equal(isAllowedLobbyUrl("https://ojol.jnck.pl/api/mancing-lobby/ws/ABC", ws), false, "protokol REST di jalur WS");
  assert.equal(isAllowedLobbyUrl("bukan url", rest), false);
});

test("mancing-lobby: aturan murni (kursi, sesi, URL WebSocket, payload heartbeat)", () => {
  // Kursi tamu = maxSeats - 1 (kapten); ACC, di kapal, dan penumpang in-game dihitung sekali.
  const lobby = {
    maxSeats: 3,
    members: [{ name: "Ani", accepted: true }, { name: "ani ", aboard: true }, { name: "Budi" }, null],
    passengers: ["Cici", ""]
  };
  assert.deepEqual(rules.lobbyGuestSeats(lobby), { used: 2, cap: 2, full: true });
  assert.deepEqual(rules.lobbyGuestSeats(null), { used: 0, cap: 0, full: true });

  // Sesi tersimpan: format lama tetap terbaca; data rusak/tanpa peran diabaikan.
  const saved = JSON.stringify({ active: true, role: "guest", code: " ab12 ", token: "t1" });
  assert.deepEqual(rules.parseLobbySession(saved), { role: "guest", code: "AB12", token: "t1" });
  assert.equal(rules.parseLobbySession(JSON.stringify({ active: true, role: "admin", code: "X" })), null);
  assert.equal(rules.parseLobbySession(JSON.stringify({ active: false, role: "host", code: "X" })), null);
  assert.equal(rules.parseLobbySession("{rusak"), null);
  const state = { active: true, role: "host", code: "AB12", hostToken: "h", memberToken: "m" };
  assert.deepEqual(rules.serializeLobbySession(state), { active: true, role: "host", code: "AB12", token: "h" });
  assert.equal(rules.serializeLobbySession({ ...state, active: false }), null);
  assert.equal(rules.parseLobbySession(JSON.stringify(rules.serializeLobbySession(state))).token, "h", "bolak-balik");

  assert.equal(rules.normalizeLobbyBaseUrl(" https://ojol.jnck.pl// "), "https://ojol.jnck.pl");
  assert.equal(rules.normalizeLobbyBaseUrl(""), rules.DEFAULT_LOBBY_SERVER);
  // Protokol 2: token tidak lagi di URL (tercatat di log proxy), tapi di pesan auth pertama
  assert.equal(rules.lobbyWsUrl("https://ojol.jnck.pl", "AB 1", "3.0.0", LOBBY_PROTOCOL_VERSION),
    `wss://ojol.jnck.pl/api/mancing-lobby/ws/AB%201?v=3.0.0&p=${LOBBY_PROTOCOL_VERSION}`);
  assert.match(rules.lobbyWsUrl("http://localhost:8000", "X", "1", 1), /^ws:\/\/localhost:8000\//);
  assert.deepEqual(rules.lobbyWsAuthMessage("t/k"), { type: "auth", token: "t/k" });

  const ctx = {
    myName: "Kapten",
    kru: { penumpang: [{ nama: "Ani" }, null, { nama: "" }], namaKapal: "Jukung", kursi: 2 },
    ship: { x: 10.6, z: -20.2 },
    extensionVersion: "3.0.0",
    protocol: LOBBY_PROTOCOL_VERSION
  };
  assert.deepEqual(rules.buildHostHeartbeatPayload(ctx, { code: "AB12", hostToken: "h" }, "mancing"), {
    code: "AB12", hostToken: "h", hostName: "Kapten", shipName: "Jukung", maxSeats: 3, status: "mancing",
    spot: { x: 11, z: -20 }, passengers: ["Ani"], meet: null, clientVersion: "3.0.0", clientProtocol: LOBBY_PROTOCOL_VERSION
  });
  assert.deepEqual(
    rules.buildHostHeartbeatPayload(ctx, { code: "AB12", hostToken: "h" }, "jemput", { x: 10.6, z: -20.2, name: "Ani" }).meet,
    { x: 11, z: -20, name: "Ani" }
  );
  assert.deepEqual(rules.buildHostHeartbeatPayload({ ...ctx, kru: null, ship: {} }, { code: "", hostToken: "" }, "jalan"), {
    code: null, hostToken: null, hostName: "Kapten", shipName: null, maxSeats: 2, status: "jalan",
    spot: null, passengers: [], meet: null, clientVersion: "3.0.0", clientProtocol: LOBBY_PROTOCOL_VERSION
  });
  assert.deepEqual(rules.buildGuestHeartbeatPayload(ctx, "m", true), {
    name: "Kapten", memberToken: "m", aboard: true, pos: { x: 11, z: -20 }, speed: null, clientVersion: "3.0.0", clientProtocol: LOBBY_PROTOCOL_VERSION
  });
  assert.equal(rules.buildGuestHeartbeatPayload(ctx, "m", false, 7.3).speed, 7.5, "kecepatan dibulatkan 0.5");
  assert.equal(rules.buildGuestHeartbeatPayload(ctx, "m", false, Number.NaN).speed, null);
});

test("mancing-lobby: balasan heartbeat Host/tamu & scan ditafsirkan sesuai kode status", () => {
  const lobby = { code: "AB12", members: [] };
  assert.deepEqual(rules.interpretHostHeartbeat({ ok: true, status: 200, data: { lobby, hostToken: "h" } }),
    { kind: "ok", code: "AB12", hostToken: "h", lobby });
  assert.equal(rules.interpretHostHeartbeat({ ok: false, status: 426, data: { detail: "update" } }).kind, "version-rejected");
  assert.deepEqual(rules.interpretHostHeartbeat({ ok: false, status: 403, data: null }), { kind: "code-taken", error: rules.LOBBY_UNREACHABLE }, "kode HTTP tidak tampil di HUD");
  assert.deepEqual(rules.interpretHostHeartbeat({ ok: false, status: 0, error: "offline" }), { kind: "error", error: rules.LOBBY_UNREACHABLE }, "galat transport tidak tampil di HUD");

  const now = 100000;
  assert.equal(rules.interpretGuestHeartbeat({ ok: true, status: 200, data: { lobby, memberToken: "m" } }, 5, now).memberToken, "m");
  assert.deepEqual(rules.interpretGuestHeartbeat({ ok: false, status: 426, data: { detail: "lama" } }, 0, now),
    { kind: "leave", message: "lama", versionRejected: true });
  assert.deepEqual(rules.interpretGuestHeartbeat({ ok: false, status: 403, data: { detail: "dikeluarkan" } }, 0, now),
    { kind: "leave", message: "dikeluarkan", versionRejected: false });
  // 404: Host terputus. Tunggu sampai masa tenggang habis, lalu keluar.
  const waiting = rules.interpretGuestHeartbeat({ ok: false, status: 404 }, 0, now);
  assert.equal(waiting.kind, "waiting-host");
  assert.equal(waiting.reconnectSince, now);
  assert.match(waiting.message, /\(30s\)/);
  assert.match(rules.interpretGuestHeartbeat({ ok: false, status: 404 }, now, now + 12500).message, /\(18s\)/);
  assert.equal(rules.interpretGuestHeartbeat({ ok: false, status: 404 }, now, now + rules.LOBBY_GUEST_GRACE_MS + 1).kind, "leave");
  assert.deepEqual(rules.interpretGuestHeartbeat({ ok: false, status: 502, data: { detail: "gateway" } }, 0, now), { kind: "error", error: "gateway" });

  const p = LOBBY_PROTOCOL_VERSION;
  assert.deepEqual(rules.interpretLobbyScan({ ok: true, status: 200, data: { lobbies: [lobby], minProtocol: p } }, p, "3.0.0"),
    { kind: "ok", lobbies: [lobby] });
  assert.equal(rules.interpretLobbyScan({ ok: true, status: 200, data: { lobbies: [], minProtocol: p + 1 } }, p, "3.0.0").kind, "version-rejected");
  assert.equal(rules.interpretLobbyScan({ ok: true, status: 200, data: { lobbies: [], versionOk: false } }, p, "3.0.0").kind, "version-rejected");
  assert.deepEqual(rules.interpretLobbyScan({ ok: false, status: 0, error: "x" }, p, "3.0.0"), { kind: "disconnected", error: rules.LOBBY_UNREACHABLE });
});

test("mancing-lobby: klien REST meneruskan ke background dan berhenti saat konteks extension hilang", async () => {
  const sent = [];
  let invalidations = 0;
  const reply = { ok: true, status: 200, data: { lobbies: [] } };
  const request = createLobbyRestClient({
    baseUrl: () => "https://ojol.jnck.pl",
    send: (req, cb) => { sent.push(req); cb(reply, undefined); },
    onInvalidated: () => { invalidations++; return "refresh"; }
  });
  assert.equal(await request("/api/mancing-lobby/host", "POST", { a: 1 }), reply);
  assert.deepEqual(sent, [{ url: "https://ojol.jnck.pl/api/mancing-lobby/host", method: "POST", body: { a: 1 } }]);

  const silent = createLobbyRestClient({ baseUrl: () => "", send: (_r, cb) => cb(undefined, "port closed"), onInvalidated: () => "" });
  assert.deepEqual(await silent("/x"), { ok: false, status: 0, error: "port closed" });

  const viaCallback = createLobbyRestClient({
    baseUrl: () => "", send: (_r, cb) => cb(undefined, "Extension context invalidated."), onInvalidated: () => { invalidations++; return "refresh"; }
  });
  assert.deepEqual(await viaCallback("/x"), { ok: false, status: 0, error: "refresh", contextInvalidated: true });
  const viaThrow = createLobbyRestClient({
    baseUrl: () => "", send: () => { throw new Error("Extension context invalidated."); }, onInvalidated: () => { invalidations++; return "refresh"; }
  });
  assert.equal((await viaThrow("/x")).contextInvalidated, true);
  assert.equal(invalidations, 2);
});

function fakeTimers() {
  let seq = 0;
  const pending = new Map();
  return {
    pending,
    setTimeout: (fn, ms) => { pending.set(++seq, { fn, ms, kind: "timeout" }); return seq; },
    clearTimeout: (h) => pending.delete(h),
    setInterval: (fn, ms) => { pending.set(++seq, { fn, ms, kind: "interval" }); return seq; },
    clearInterval: (h) => pending.delete(h),
    fire(kind) {
      const entry = [...pending].find(([, t]) => t.kind === kind);
      assert.ok(entry, `timer ${kind} terjadwal`);
      if (kind === "timeout") pending.delete(entry[0]);
      entry[1].fn();
      return entry[1].ms;
    }
  };
}

function fakePort() {
  const port = { posted: [], disconnected: false, message: null, disconnect: null };
  port.postMessage = (m) => port.posted.push(m);
  port.disconnect = () => { port.disconnected = true; };
  port.onMessage = { addListener: (fn) => { port.message = fn; } };
  port.onDisconnect = { addListener: (fn) => { port.dropped = fn; } };
  return port;
}

test("mancing-lobby: WebSocket lewat Port memiliki ping, backoff sambung ulang, dan pembersihan", () => {
  const timers = fakeTimers();
  const ports = [];
  const target = { active: true, code: "AB12", token: "t" };
  const events = [];
  const socket = createLobbySocket({
    target: () => target,
    url: (code) => `wss://ojol.jnck.pl/api/mancing-lobby/ws/${code}`,
    connect: () => { const p = fakePort(); ports.push(p); return p; },
    onOpen: () => events.push("open"),
    onServerMessage: (data) => events.push(data),
    onStatusChange: () => events.push("status"),
    timers
  });

  socket.ensure();
  assert.equal(ports.length, 1);
  assert.deepEqual(ports[0].posted, [{ type: "open", url: "wss://ojol.jnck.pl/api/mancing-lobby/ws/AB12" }]);
  socket.ensure();
  assert.equal(ports.length, 1, "tidak membuka Port kedua untuk kode yang sama");
  assert.equal(socket.send({ type: "ping" }), false, "belum terbuka: pakai REST");

  ports[0].message({ type: "ws_open" });
  assert.equal(socket.isOpen(), true);
  assert.deepEqual(events, ["status", "open"]);
  assert.equal(socket.send({ type: "host" }), true);
  assert.equal(timers.fire("interval"), LOBBY_WS_PING_MS);
  assert.deepEqual(ports[0].posted.slice(-1), [{ type: "send", data: { type: "ping" } }]);
  ports[0].message({ type: "ws_message", data: { type: "lobby" } });
  assert.deepEqual(events.at(-1), { type: "lobby" });
  assert.equal(socket.nextRequestId(), 1);
  assert.equal(socket.nextRequestId(), 2);

  // Putus tak sengaja: Port & timer ping dilepas, sambung ulang dengan backoff 1s, 2s, 4s ...
  ports[0].message({ type: "ws_close", code: 1006 });
  assert.equal(ports[0].disconnected, true);
  assert.ok(![...timers.pending.values()].some((t) => t.kind === "interval"), "ping dihentikan");
  assert.equal(timers.fire("timeout"), 1000);
  assert.equal(ports.length, 2);
  ports[1].dropped();
  assert.equal(timers.fire("timeout"), 2000);
  ports[2].dropped();
  assert.equal(timers.fire("timeout"), 4000);
  ports[3].message({ type: "ws_open" });
  ports[3].message({ type: "ws_close", code: 1001 });
  assert.equal(timers.fire("timeout"), 1000, "backoff kembali ke 1s setelah tersambung");

  // Kode berganti: Port lama ditutup, Port baru untuk kode baru.
  target.code = "CD34";
  socket.ensure();
  assert.equal(ports.at(-2).disconnected, true);
  assert.match(ports.at(-1).posted[0].url, /CD34$/);

  // Protokol ditolak server (4426): berhenti mencoba, REST yang menampilkan pesan update.
  ports.at(-1).message({ type: "ws_close", code: 4426 });
  assert.equal(timers.pending.size, 0, "tidak ada sambung ulang");
  const count = ports.length;
  socket.ensure();
  assert.equal(ports.length, count);
});

test("mancing-lobby: WebSocket putus saat lobby berhenti dan dispose melepas semua sumber daya", () => {
  const timers = fakeTimers();
  const ports = [];
  const target = { active: true, code: "AB12", token: "t" };
  const socket = createLobbySocket({
    target: () => target, url: () => "wss://x/api/mancing-lobby/ws/AB12",
    connect: () => { const p = fakePort(); ports.push(p); return p; },
    onOpen() {}, onServerMessage() {}, onStatusChange() {}, timers
  });
  socket.ensure();
  ports[0].message({ type: "ws_open" });
  socket.dispose();
  assert.equal(ports[0].disconnected, true);
  assert.deepEqual(ports[0].posted.at(-1), { type: "close" });
  assert.equal(timers.pending.size, 0, "ping & sambung ulang dilepas");
  // Pesan dari Port lama setelah dispose diabaikan.
  ports[0].message({ type: "ws_open" });
  assert.equal(socket.isOpen(), false);

  socket.ensure();
  ports[1].dropped();
  assert.equal(timers.pending.size, 1, "sambung ulang terjadwal");
  target.active = false;
  socket.ensure();
  assert.equal(timers.pending.size, 0, "lobby berhenti: sambung ulang dibatalkan");

  // Konteks extension hilang: connect() null, tidak ada Port dan tidak melempar.
  const dead = createLobbySocket({
    target: () => ({ active: true, code: "X", token: "t" }), url: () => "", connect: () => null,
    onOpen() {}, onServerMessage() {}, onStatusChange() {}, timers: fakeTimers()
  });
  dead.ensure();
  assert.equal(dead.canSend(), false);
});

test("mancing-lobby: verifikasi tamu (nama + posisi) & tambah teman hanya untuk yang boleh", async () => {
  const { isLobbyMemberVerified, planBoatFriendAction } = await import("../src/features/mancing/crew.ts");

  const others = [{ nama: "Asli", x: 50, z: 0 }];
  assert.equal(isLobbyMemberVerified({ name: "asli", pos: { x: 60, z: 10 } }, others, 0, 0), true, "nama & posisi cocok");
  assert.equal(isLobbyMemberVerified({ name: "Asli", pos: { x: 400, z: 0 } }, others, 0, 0), false, "posisi palsu");
  assert.equal(isLobbyMemberVerified({ name: "Asli", pos: null }, others, 0, 0), false, "tanpa posisi");
  assert.equal(isLobbyMemberVerified({ name: "Asli", pos: { x: 50, z: 0 } }, others, 500, 0), false, "perahu tidak terlihat");

  const data = { friends: [], outgoing: [], incoming: [] };
  assert.equal(planBoatFriendAction(["Palsu"], data, {}, 1000, new Set()), null, "tamu belum terverifikasi tidak ditambah");
  assert.equal(planBoatFriendAction(["Palsu"], data, {}, 1000, new Set(["palsu"])).type, "search");
  const incoming = { ...data, incoming: [{ id: "r1", nickname: "Palsu" }] };
  assert.equal(planBoatFriendAction(["Palsu"], incoming, {}, 1000, new Set()).type, "accept", "permintaan masuk tetap diterima");
});

test("mancing-lobby: WebSocket mengirim auth pertama; kick (4403) tidak mematikan WebSocket lobby berikutnya", () => {
  const timers = fakeTimers();
  const ports = [];
  const target = { active: true, code: "AB12", token: "tok-1" };
  const socket = createLobbySocket({
    target: () => target,
    url: (code) => `wss://x/api/mancing-lobby/ws/${code}`,
    authMessage: (token) => ({ type: "auth", token }),
    connect: () => { const p = fakePort(); ports.push(p); return p; },
    onOpen() {}, onServerMessage() {}, onStatusChange() {}, timers
  });
  socket.ensure();
  ports[0].message({ type: "ws_open" });
  assert.deepEqual(ports[0].posted[1], { type: "send", data: { type: "auth", token: "tok-1" } }, "auth sebelum pesan lain");

  // Dikeluarkan Host: tidak sambung ulang ke kode+token yang sama ...
  ports[0].message({ type: "ws_close", code: 4403 });
  assert.equal(timers.pending.size, 0);
  socket.ensure();
  assert.equal(ports.length, 1);
  assert.equal(socket.isDisabled(), false, "4403 bukan penolakan protokol");
  // ... tapi lobby lain (kode/token baru) tetap memakai realtime
  target.code = "CD34";
  target.token = "tok-2";
  socket.ensure();
  assert.equal(ports.length, 2);

  // 4426: protokol ditolak sampai reset() (mis. lobby baru / server diganti)
  ports[1].message({ type: "ws_close", code: 4426 });
  assert.equal(socket.isDisabled(), true);
  socket.ensure();
  assert.equal(ports.length, 2);
  socket.reset();
  socket.ensure();
  assert.equal(ports.length, 3);
});

test("mancing-lobby: urutan snapshot, jadwal heartbeat, dan notifikasi", () => {
  // Snapshot basi (rev lebih kecil, lobby sama) dibuang; lobby baru / server lama selalu diterima
  const cur = { lobbyId: "L1", rev: 5 };
  assert.equal(rules.isStaleSnapshot(cur, { lobbyId: "L1", rev: 4 }), true);
  assert.equal(rules.isStaleSnapshot(cur, { lobbyId: "L1", rev: 5 }), false, "rev sama = idempoten");
  assert.equal(rules.isStaleSnapshot(cur, { lobbyId: "L2", rev: 1 }), false, "lobby dibuat ulang");
  assert.equal(rules.isStaleSnapshot(cur, { code: "X" }), false, "server lama tanpa rev");
  assert.equal(rules.isStaleSnapshot(null, { lobbyId: "L1", rev: 0 }), false);

  // WebSocket terbuka: heartbeat rutin tiap 15 dtk; REST: tiap tick
  assert.equal(rules.heartbeatDue(false, 1000, 2000), true);
  assert.equal(rules.heartbeatDue(true, 1000, 5000), false);
  assert.equal(rules.heartbeatDue(true, 1000, 1000 + rules.LOBBY_WS_HEARTBEAT_MS), true);
  assert.equal(rules.heartbeatDue(true, 0, 5), true, "belum pernah kirim");

  const prev = { code: "K", members: [{ name: "Ani", waiting: true }] };
  const next = { code: "K", members: [{ name: "Ani", accepted: true }, { name: "Budi" }, { name: "Cici", invitedByHost: true }] };
  assert.deepEqual(rules.lobbyNotices(prev, next, "guest", "ani").map((n) => n.kind), ["seat"]);
  assert.deepEqual(rules.lobbyNotices(prev, next, "host", "Kapten").map((n) => n.message), ["Budi wants to join the lobby."]);
  assert.deepEqual(rules.lobbyNotices(null, next, "guest", "Ani"), [], "snapshot pertama tidak berbunyi");
  assert.deepEqual(rules.lobbyNotices({ ...prev, code: "Z" }, next, "guest", "Ani"), [], "lobby berganti");
  assert.deepEqual(rules.newInviteCodes(new Set(["A"]), [{ code: "A" }, { code: "B" }]), ["B"]);
});
