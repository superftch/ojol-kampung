import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  assert.ok(mancing.includes("m.accepted && !m.aboard"));
  assert.ok(mancing.includes("pendingLobbyGuests"));
  assert.ok(mancing.includes("kursiTeman < 1"));
  assert.ok(mancing.includes("restoreLobbySession"));
  assert.ok(mancing.includes("LOBBY_SESSION_KEY"));
  assert.ok(mancing.includes("getExtensionVersion"));
  assert.ok(mancing.includes("compareSemver"));
  assert.ok(mancing.includes("clientVersion"));
  assert.ok(!mancing.includes('id="ks-crew-pilot"'));
  assert.ok(!mancing.includes('id="ks-crew-numpang"'));
  assert.ok(!mancing.includes('data-crew-action="pin"'));
});
