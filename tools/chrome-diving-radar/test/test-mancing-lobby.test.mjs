import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("mancing-lobby: manifest, background.js proxy, dan mancing.js UI terpasang", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
  assert.ok(manifest.host_permissions.includes("https://ojol.jnck.pl/*"));
  assert.ok(manifest.host_permissions.includes("http://localhost:*/*"));
  assert.ok(manifest.host_permissions.includes("http://127.0.0.1:*/*"));

  const bg = fs.readFileSync(path.join(rootDir, "background.js"), "utf8");
  assert.ok(bg.includes("ks_mancing_lobby_req"));
  assert.ok(bg.includes("mancing-lobby"));

  const mancing = fs.readFileSync(path.join(rootDir, "mancing.js"), "utf8");
  assert.ok(mancing.includes("https://ojol.jnck.pl"));
  assert.ok(mancing.includes("ks-lobby-server-url"));
  assert.ok(mancing.includes("ks-lobby-host-btn"));
  assert.ok(mancing.includes("ks-lobby-join-btn"));
  assert.ok(mancing.includes("ks-lobby-scan-btn"));
  assert.ok(mancing.includes("ks-tab-lobby"));
  assert.ok(mancing.includes("ks-panel-lobby"));
  assert.ok(mancing.includes("ks-lobby-server-status"));
  assert.ok(mancing.includes("autoInviteLobbyGuests"));
  assert.ok(mancing.includes("inviteFriendToLobby"));
  assert.ok(mancing.includes("decideLobbyMember"));
  assert.ok(mancing.includes("data-lobby-decide"));
  assert.ok(mancing.includes("data-lobby-accept-invite"));
  assert.ok(mancing.includes("if (!m.accepted || m.aboard) return false;"));
  // Realtime: WebSocket lewat Port background, fallback REST
  assert.ok(bg.includes("ks_mancing_lobby_ws"));
  assert.ok(bg.includes("new WebSocket(url)"));
  assert.ok(mancing.includes('LOBBY_WS_PORT_NAME = "ks_mancing_lobby_ws"'));
  assert.ok(mancing.includes("/api/mancing-lobby/ws/"));
  assert.ok(mancing.includes("lobbyWsSend({ type: role === \"host\" ? \"host\" : \"join\""));
  assert.ok(mancing.includes("// Fallback REST"));
  assert.ok(mancing.includes("pendingLobbyGuests"));
  assert.ok(mancing.includes("kursiTeman < 1"));
  assert.ok(mancing.includes("restoreLobbySession"));
  assert.ok(mancing.includes("LOBBY_SESSION_KEY"));
  assert.ok(mancing.includes("getExtensionVersion"));
  assert.ok(mancing.includes("LOBBY_PROTOCOL_VERSION"));
  assert.ok(mancing.includes("clientProtocol: LOBBY_PROTOCOL_VERSION"));
  assert.ok(!mancing.includes("compareSemver"));
  assert.ok(mancing.includes("clientVersion"));
  assert.ok(!mancing.includes('id="ks-crew-pilot"'));
  assert.ok(!mancing.includes('id="ks-crew-numpang"'));
  assert.ok(!mancing.includes('data-crew-action="pin"'));
});

test("mancing-lobby: token, antrean, kick, allowlist server & jemput ke posisi tamu terpasang", () => {
  const bg = fs.readFileSync(path.join(rootDir, "background.js"), "utf8");
  assert.ok(bg.includes("function isAllowedLobbyUrl"));
  assert.ok(bg.includes('u.hostname === "ojol.jnck.pl"'));
  assert.ok(bg.includes("LOBBY_WS_KEEPALIVE_MS"));

  const mancing = fs.readFileSync(path.join(rootDir, "mancing.js"), "utf8");
  assert.ok(mancing.includes("hostToken: lobbyState.hostToken"));
  assert.ok(mancing.includes("memberToken: lobbyState.memberToken"));
  assert.ok(mancing.includes("LOBBY_GUEST_GRACE_MS"));
  assert.ok(mancing.includes('data.type === "kicked"'));
  assert.ok(mancing.includes("function hasRealCrewName"));
  assert.ok(mancing.includes("function getHostPickupTarget"));
  assert.ok(mancing.includes("function guestShouldWaitForHost"));
  assert.ok(mancing.includes('crewAction("turun-self", { aksi: "turun" });'));
});

test("mancing-lobby: verifikasi tamu (nama + posisi) & tambah teman hanya untuk yang boleh", () => {
  const src = fs.readFileSync(path.join(rootDir, "mancing.js"), "utf8");
  const vis = src.indexOf("const CREW_VISIBLE_M");
  const a = src.indexOf("const LOBBY_POS_MATCH_M");
  const b = src.indexOf("const MAX_PINNED_CREW", a);
  const fa = src.indexOf("const FRIEND_RETRY_MS");
  const fb = src.indexOf("// Ringkasan kru untuk panel Pilot", fa);
  assert.ok(vis > 0 && a > vis && b > a && fa > 0 && fb > fa);
  const ctx = vm.createContext({ Math, Number, String, Set, Array, Date, liveShipData: { others: [], x: 0, z: 0 } });
  const visLine = src.slice(vis, src.indexOf("\n", vis));
  vm.runInContext(`${visLine}\n${src.slice(a, b)}\n${src.slice(fa, fb)}\nthis.api = { isLobbyMemberVerified, planBoatFriendAction };`, ctx);
  const { isLobbyMemberVerified, planBoatFriendAction } = ctx.api;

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
