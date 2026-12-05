// Kebutuhan: auto kebutuhan dijalankan worker server; extension = tampilan setelan server + relay request game.
import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_NEEDS,
  CHARACTER_NEEDS,
  OJOL_NEEDS,
  meterLevel,
  parseRemoteState
} from "../src/features/kebutuhan/engine.ts";
import {
  executeRelayRequest,
  parseRelayRequest,
  relayAllowed
} from "../src/features/kebutuhan/relay-routes.ts";
import { kebutuhanRunState, kebutuhanStatusMessage, KEBUTUHAN_STATUS } from "../src/features/kebutuhan/content.ts";
import { runModule } from "./helpers/bundle.mjs";

/** Objek dari konteks vm punya prototipe lain; bandingkan sebagai JSON biasa. */
const plain = (v) => JSON.parse(JSON.stringify(v));
const UUID = "c30281d2-de01-4fdc-a7a2-20aa039112a0";
const ID = "0123456789abcdef0123456789abcdef";

const SERVER_STATE = {
  account: { id: "a1", name: "Tester" },
  worker: "running",
  executor: "browser",
  relay: true,
  enabled: true,
  flags: { makan: true, kesehatan: true, fisik: false, rekreasi: true, penampilan: true, rumah: true, kebersihan: true, wc: true, listrik: true, bensin: false, kendaraan: true, kuota: false, ojol: false },
  thresholds: { makan: 50, kesehatan: 50, fisik: 45, rekreasi: 50, penampilan: 50, rumah: 50, kebersihan: 50, wc: 50 },
  needs: { makan: 42, wc: 130, fisik: "x" },
  bars: { bensin: 70, kendaraan: null, kuota: 33 },
  asleep: false,
  observed_at: "2026-12-05T01:00:00+00:00"
};

test("Kebutuhan: daftar kebutuhan dan tingkat meter", () => {
  assert.equal(ALL_NEEDS.length, CHARACTER_NEEDS.length + OJOL_NEEDS.length);
  assert.equal(meterLevel(20, 30), "crit");
  assert.equal(meterLevel(40, 30), "warn");
  assert.equal(meterLevel(80, 30), "ok");
});

test("Kebutuhan: state server divalidasi (data tidak tepercaya)", () => {
  assert.equal(parseRemoteState(null), null);
  assert.equal(parseRemoteState({ account: {} }), null, "tanpa flags bukan state Kebutuhan");
  const state = parseRemoteState(SERVER_STATE);
  assert.equal(state.accountName, "Tester");
  assert.equal(state.executor, "browser");
  assert.equal(state.worker, "running");
  assert.equal(state.enabled, true);
  assert.equal(state.flags.fisik, false);
  assert.equal(state.listrik, true, "Auto Listrik ikut setelan web");
  assert.deepEqual(plain(state.vehicleFlags), { bensin: false, kendaraan: true, kuota: false });
  assert.equal(state.ojolForced, false);
  assert.equal(parseRemoteState({ ...SERVER_STATE, flags: { ...SERVER_STATE.flags, ojol: true } }).ojolForced, true);
  assert.equal(state.thresholds.fisik, 45);
  assert.deepEqual(state.needs, { makan: 42, wc: 100 }, "nilai dijepit 0..100, tipe salah dibuang");
  assert.deepEqual(state.bars, { bensin: 70, kendaraan: null, kuota: 33 });
  assert.equal(state.observedAt, Date.parse("2026-12-05T01:00:00+00:00"));
  const odd = parseRemoteState({ ...SERVER_STATE, executor: "evil", worker: 1, flags: { makan: "yes" } });
  assert.equal(odd.executor, "off");
  assert.equal(odd.worker, "stopped");
  assert.equal(odd.enabled, false, "hanya true literal yang menyalakan kebutuhan");
  assert.equal(odd.listrik, false);
  assert.deepEqual(plain(state.keepRunning), { kebutuhan: true, ojol: true }, "tanpa setelan: tetap jalan (perilaku lama)");
  const keep = parseRemoteState({ ...SERVER_STATE, keep_running: { kebutuhan: false, ojol: "no" } });
  assert.deepEqual(plain(keep.keepRunning), { kebutuhan: false, ojol: true }, "hanya false literal yang menjeda");
  assert.deepEqual(plain(state.session), { kebutuhan: false, ojol: false });
  assert.deepEqual(plain(parseRemoteState({ ...SERVER_STATE, session: { ojol: true, kebutuhan: 1 } }).session), { kebutuhan: false, ojol: true });
});

test("Kebutuhan: status eksekusi & teks mengikuti server dan tautan tab", () => {
  const state = parseRemoteState(SERVER_STATE);
  assert.equal(kebutuhanRunState(state), "running");
  assert.equal(kebutuhanRunState({ ...state, asleep: true }), "waiting");
  assert.equal(kebutuhanRunState({ ...state, executor: "off", worker: "starting" }), "waiting");
  assert.equal(kebutuhanRunState({ ...state, executor: "off", worker: "stopped" }), "ready");
  assert.equal(kebutuhanRunState(null), "ready");
  assert.equal(kebutuhanStatusMessage(state, null).text, KEBUTUHAN_STATUS.inBrowser);
  assert.equal(kebutuhanStatusMessage({ ...state, executor: "server" }, null).text, KEBUTUHAN_STATUS.onServer);
  assert.equal(kebutuhanStatusMessage({ ...state, asleep: true }, null).text, KEBUTUHAN_STATUS.asleep);
  assert.equal(kebutuhanStatusMessage(state, "unlinked").text, KEBUTUHAN_STATUS.unlinked);
  assert.equal(kebutuhanStatusMessage(state, "account").text, KEBUTUHAN_STATUS.account);
  assert.equal(kebutuhanStatusMessage(null, "offline").text, KEBUTUHAN_STATUS.offline);
  assert.equal(kebutuhanStatusMessage(state, "offline").text, KEBUTUHAN_STATUS.inBrowser, "WS putus tidak menutupi state server");
});

test("Kebutuhan relay: allowlist ketat, bukan proxy URL bebas", () => {
  assert.equal(relayAllowed("GET", "/api/kebutuhan"), true);
  assert.equal(relayAllowed("GET", "/api/kebutuhan?tempat=fisik"), true);
  assert.equal(relayAllowed("POST", `/api/shops/${UUID}/buy`), true);
  assert.equal(relayAllowed("POST", `/api/facilities/${UUID}/use`), true);
  assert.equal(relayAllowed("POST", "/api/kebutuhan"), false, "metode ikut diperiksa");
  assert.equal(relayAllowed("POST", "/api/ojol"), false);
  assert.equal(relayAllowed("GET", "https://evil.example/api/kebutuhan"), false);
  assert.equal(relayAllowed("GET", "/api/kebutuhan?tempat=fisik&x=1"), false);
  assert.equal(relayAllowed("GET", `/api/shops/${UUID}/../buy`), false);
  assert.equal(relayAllowed("DELETE", "/api/kebutuhan"), false);

  assert.deepEqual(parseRelayRequest({ type: "req", id: ID, method: "POST", path: "/api/minigame", body: "{}" }),
    { id: ID, method: "POST", path: "/api/minigame", body: "{}" });
  assert.equal(parseRelayRequest({ type: "req", id: ID, method: "GET", path: "/api/me/koin" }), null);
  assert.equal(parseRelayRequest({ type: "req", id: "x", method: "GET", path: "/api/kebutuhan" }), null);
  assert.equal(parseRelayRequest({ type: "req", id: ID, method: "GET", path: "/api/kebutuhan", body: "{}" }), null, "GET tanpa body");
});

const response = (status, body, { type = "basic", contentType = "application/json" } = {}) => ({
  status, type, text: async () => body, headers: { get: (k) => (k === "content-type" ? contentType : null) }
});

test("Kebutuhan relay: fetch same-origin dengan cookie, redirect tidak diikuti", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push([url, init]); return response(200, "{\"ok\":true}"); };
  assert.deepEqual(await executeRelayRequest({ id: ID, method: "GET", path: "/api/kebutuhan" }, fetchImpl),
    { code: 200, body: "{\"ok\":true}", contentType: "application/json" });
  assert.deepEqual(calls[0], ["/api/kebutuhan", { method: "GET", credentials: "same-origin", redirect: "manual", cache: "no-store" }]);

  await executeRelayRequest({ id: ID, method: "POST", path: "/api/bpjs/bayar", body: "{\"a\":1}" }, fetchImpl);
  assert.deepEqual(calls[1][1], {
    method: "POST", credentials: "same-origin", redirect: "manual", cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: "{\"a\":1}"
  });

  const redirect = await executeRelayRequest({ id: ID, method: "GET", path: "/api/game/me" }, async () => response(0, "", { type: "opaqueredirect", contentType: null }));
  assert.deepEqual(redirect, { code: 0, body: "" });
  assert.deepEqual(await executeRelayRequest({ id: ID, method: "GET", path: "/api/game/me" }, async () => { throw new Error("x"); }), { error: "network" });

  const before = calls.length;
  assert.deepEqual(await executeRelayRequest({ id: ID, method: "GET", path: "/api/me/koin" }, fetchImpl), { error: "rejected" });
  assert.equal(calls.length, before, "di luar allowlist tidak pernah di-fetch");
});

function fakeTarget() {
  const listeners = new Map();
  return {
    listeners,
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    count() { return [...listeners.values()].reduce((n, s) => n + s.size, 0); }
  };
}

function fakeElement(tag = "div") {
  const children = new Map();
  const el = {
    ...fakeTarget(),
    tagName: tag.toUpperCase(),
    style: {},
    dataset: {},
    attrs: {},
    innerHTML: "",
    textContent: "",
    removed: false,
    offsetWidth: 288,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    querySelector(sel) {
      if (!children.has(sel)) children.set(sel, fakeElement());
      return children.get(sel);
    },
    closest() { return null; },
    getBoundingClientRect: () => ({ left: 10, top: 20, width: 288, height: 300 }),
    remove() { this.removed = true; }
  };
  return el;
}

function fakePort() {
  const port = { posted: [], disconnected: false, msg: new Set(), disc: new Set() };
  port.onMessage = { addListener: (fn) => port.msg.add(fn) };
  port.onDisconnect = { addListener: (fn) => port.disc.add(fn) };
  port.postMessage = (m) => port.posted.push(m);
  port.disconnect = () => { port.disconnected = true; };
  port.emit = (m) => { for (const fn of port.msg) fn(m); };
  return port;
}

test("Kebutuhan runtime: HUD dari state server, Port relay menjalankan request, stop() melepas semuanya", async () => {
  let seq = 0;
  const live = new Map();
  const win = fakeTarget();
  const doc = fakeTarget();
  const appended = [];
  doc.readyState = "complete";
  doc.getElementById = () => null;
  doc.createElement = (tag) => fakeElement(tag);
  doc.body = { appendChild: (el) => appended.push(el) };
  win.location = { pathname: "/kampung" };
  win.innerWidth = 1200;
  win.innerHeight = 800;
  const store = new Map([["ks_hud_pos_kebutuhan", JSON.stringify({ left: 5000, top: 2 })]]);
  const storageListeners = new Set();
  const messages = [];
  const ports = [];
  const fetches = [];
  const sandbox = {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: win,
    navigation: fakeTarget(),
    document: doc,
    Element: class {},
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) },
    chrome: {
      storage: {
        local: { get: (_k, cb) => cb({ ks_kebutuhan_hud_visible: false }), set() {} },
        onChanged: { addListener: (fn) => storageListeners.add(fn), removeListener: (fn) => storageListeners.delete(fn) }
      },
      runtime: {
        lastError: undefined,
        sendMessage: (m, cb) => { messages.push(m); cb({ ok: true, state: SERVER_STATE, issue: null }); },
        connect: (info) => { const p = fakePort(); p.name = info.name; ports.push(p); return p; }
      }
    },
    setInterval: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
    clearInterval: (h) => live.delete(h),
    setTimeout: (fn, ms) => { live.set(++seq, { fn, ms }); return seq; },
    clearTimeout: (h) => live.delete(h),
    fetch: async (url, init) => { fetches.push([url, init.method]); return response(200, "{}"); }
  };
  const ns = runModule("features/kebutuhan/content.ts", sandbox);
  const stop = ns.start({ presentation: "legacy" });
  await new Promise((r) => setImmediate(r));

  assert.equal(appended.length, 1);
  const hud = appended[0];
  assert.equal(hud.id, "ks-kebutuhan-hud");
  assert.equal(hud.style.display, "none");
  assert.equal(hud.style.left, "904px");
  assert.doesNotMatch(hud.innerHTML, /ks-keb-thr|ks-keb-btn-now/, "ambang & cek manual milik server");
  assert.deepEqual(plain(messages[0]), { type: "ks_kebutuhan_remote", action: "state" }, "state awal dari server");
  assert.deepEqual([...live.values()].map((t) => t.ms), [15000]);
  assert.equal(ports.length, 1);
  assert.equal(ports[0].name, "ks_kebutuhan_relay");

  // Request relay yang sah dijalankan dengan fetch tab ini; di luar allowlist ditolak tanpa fetch.
  ports[0].emit({ type: "relay_exec", id: ID, method: "GET", path: "/api/kebutuhan" });
  ports[0].emit({ type: "relay_exec", id: ID.replace("0", "1"), method: "POST", path: "/api/ojol", body: "{}" });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(fetches, [["/api/kebutuhan", "GET"]]);
  assert.deepEqual(plain(ports[0].posted).map((m) => [m.id, m.code ?? m.error]), [[ID.replace("0", "1"), "rejected"], [ID, 200]]);

  // Start/Stop = kontrol server (setelan yang sama dengan web).
  hud.querySelector("#ks-keb-btn-start").onclick();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(plain(messages.at(-1)), { type: "ks_kebutuhan_remote", action: "stop" }, "berjalan di server -> tombol menghentikan");
  hud.querySelector("#ks-keb-chk-makan").checked = false;
  hud.querySelector("#ks-keb-chk-makan").onchange();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(plain(messages.at(-1)), { type: "ks_kebutuhan_remote", action: "need", need: "makan", enabled: false });
  const listrik = hud.querySelector("#ks-keb-chk-listrik");
  assert.ok(listrik, "toggle Auto Listrik ada di panel");
  listrik.checked = false;
  listrik.onchange();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(plain(messages.at(-1)), { type: "ks_kebutuhan_remote", action: "need", need: "listrik", enabled: false });
  const kuota = hud.querySelector("#ks-keb-chk-kuota");
  assert.ok(kuota, "kebutuhan Ojol punya toggle sendiri");
  kuota.checked = true;
  kuota.onchange();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(plain(messages.at(-1)), { type: "ks_kebutuhan_remote", action: "need", need: "kuota", enabled: true });

  stop();
  assert.equal(ports[0].disconnected, true, "Port relay ditutup: server kembali request langsung");
  assert.equal(win.count(), 0);
  assert.equal(live.size, 0);
  assert.equal(storageListeners.size, 0);
  assert.equal(hud.removed, true);
  stop();
});

test("Kebutuhan runtime: tidak aktif di halaman minigame berat", () => {
  const appended = [];
  const ns = runModule("features/kebutuhan/content.ts", {
    console: { log() {} },
    window: { location: { pathname: "/mancing" } },
    document: { body: { appendChild: (el) => appended.push(el) } }
  });
  const stop = ns.start({ presentation: "legacy" });
  assert.equal(typeof stop, "function");
  assert.equal(appended.length, 0);
});

test("Kebutuhan runtime: belum tertaut -> tombol Connect memulai pairing (link auto-connect)", async () => {
  const doc = fakeTarget();
  const appended = [];
  doc.readyState = "complete";
  doc.getElementById = () => null;
  doc.createElement = (tag) => fakeElement(tag);
  doc.body = { appendChild: (el) => appended.push(el) };
  const win = fakeTarget();
  win.location = { pathname: "/kampung" };
  win.innerWidth = 1200;
  win.innerHeight = 800;
  const messages = [];
  const timers = [];
  let linked = false;
  let polls = 0;
  const reply = (m) => {
    if (m.type === "ks_kebutuhan_remote") {
      return linked ? { ok: true, state: { account: "a", worker: "stopped", executor: "off", relay: false, enabled: false, flags: {}, thresholds: {}, needs: {}, bars: {}, asleep: false } } : { ok: false, issue: "unlinked" };
    }
    if (m.action === "pairStart") return { ok: true, state: { mode: "pairing" } };
    if (m.action === "pairPoll") { polls += 1; if (polls >= 2) linked = true; return { ok: true, state: { mode: linked ? "linked" : "pairing" } }; }
    return {};
  };
  const ns = runModule("features/kebutuhan/content.ts", {
    console: { log() {}, warn() {}, info() {}, debug() {}, error() {} },
    window: win,
    navigation: fakeTarget(),
    document: doc,
    Element: class {},
    localStorage: { getItem: () => null, setItem() {} },
    chrome: {
      storage: { local: { get: (_k, cb) => cb({}), set() {} }, onChanged: { addListener() {}, removeListener() {} } },
      runtime: {
        lastError: undefined,
        sendMessage: (m, cb) => { messages.push(m); cb(reply(m)); },
        connect: () => fakePort()
      }
    },
    setInterval: () => 1, clearInterval() {}, setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout() {},
    fetch: async () => response(200, "{}")
  });
  const stop = ns.start({ presentation: "legacy" });
  await new Promise((r) => setImmediate(r));
  const hud = appended[0];
  const button = hud.querySelector("#ks-keb-btn-start");
  assert.equal(button.textContent, "Connect");
  assert.equal(button.disabled, false, "Connect selalu bisa ditekan saat belum tertaut");
  assert.equal(button.dataset.action, "connect");
  button.onclick();
  assert.deepEqual(plain(messages.at(-1)), { type: "ks_web_account", action: "pairStart" });
  // Persetujuan web masuk walau workspace tertutup: panel sendiri menanyakan pairPoll tiap 3 dtk.
  const runPairTimer = () => { const i = timers.findIndex((t) => t.ms === 3000); assert.ok(i >= 0, "pairPoll terjadwal"); timers.splice(i, 1)[0].fn(); };
  runPairTimer();
  runPairTimer();
  await new Promise((r) => setImmediate(r));
  assert.equal(polls, 2);
  assert.notEqual(button.textContent, "Connect", "setelah tertaut tombol kembali ke Start");
  assert.equal(timers.filter((t) => t.ms === 3000).length, 0, "polling berhenti setelah tertaut");
  stop();
});

test("Kebutuhan: pesan Auto Ojol web & tetap jalan divalidasi service worker", async () => {
  const { parseRuntimeRequest } = await import("../src/core/messaging/contract.ts");
  assert.deepEqual(parseRuntimeRequest({ type: "ks_kebutuhan_remote", action: "ojol", enabled: true }), { type: "ks_kebutuhan_remote", action: "ojol", enabled: true });
  assert.equal(parseRuntimeRequest({ type: "ks_kebutuhan_remote", action: "ojol", enabled: "yes" }), null);
  assert.deepEqual(
    parseRuntimeRequest({ type: "ks_kebutuhan_remote", action: "keep", target: "kebutuhan", enabled: false }),
    { type: "ks_kebutuhan_remote", action: "keep", target: "kebutuhan", enabled: false }
  );
  assert.equal(parseRuntimeRequest({ type: "ks_kebutuhan_remote", action: "keep", target: "kerja", enabled: false }), null);
  assert.equal(parseRuntimeRequest({ type: "ks_kebutuhan_remote", action: "keep", target: "ojol" }), null);
});
