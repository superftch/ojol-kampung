// Penegakan arsitektur (lihat docs/ARCHITECTURE.md). Graf import diambil dari resolver esbuild
// (persis seperti build), pemakaian API dari AST; tidak ada pencocokan teks mentah atas sumber.
import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import * as walk from "acorn-walk";
import { runModule } from "./helpers/bundle.mjs";
import {
  calls, eventListeners, findCycles, globalReferences, importGraph, literalType, memberPath, parseModule, sourceFiles
} from "./helpers/analysis.mjs";
import { ENTRYPOINTS } from "../scripts/build.ts";
import { OUTPUT } from "../src/manifest.ts";
import { parseRuntimeRequest, REQUEST_TYPES } from "../src/core/messaging/contract.ts";

const files = sourceFiles();
const { graph, reach } = importGraph(ENTRYPOINTS);
const ctx = {
  background: reach[OUTPUT.background],
  content: reach[OUTPUT.content],
  mainWorld: reach[OUTPUT.mainWorld],
  popup: reach[OUTPUT.popupJs]
};
const featureOf = (file) => file.match(/^features\/([^/]+)\//)?.[1] ?? null;
const where = (file, line) => `${file}:${line}`;

// Modul lama yang masih JavaScript. Daftar ini hanya boleh berkurang: modul baru wajib TypeScript.
const LEGACY_JS = new Set([]);

// Dependensi lintas fitur yang disengaja. game-bridge adalah satu-satunya pintu ke engine game
// untuk diving, jadi ia memakai modul navigasi diving.
// R7A.2: today (status harian di workspace Overview) memakai label kebutuhan (NEED_META) untuk baris Kebutuhan.
const ALLOWED_CROSS_FEATURE = { "game-bridge": new Set(["diving"]), today: new Set(["kebutuhan"]),
  // Tab Otomatis Ojol membaca state worker web lewat parser murni Kebutuhan (kebutuhan/engine.ts).
  ojol: new Set(["kebutuhan"]) };

// API chrome.* yang boleh dipakai tiap konteks (prefiks rantai anggota).
const CHROME_API = {
  // chrome.cookies: hanya core/web-account.ts (Sync cookie ke akun web yang ter-link).
  background: ["chrome.runtime.", "chrome.storage.", "chrome.tabs.", "chrome.power.", "chrome.cookies."],
  content: ["chrome.runtime.sendMessage", "chrome.runtime.connect", "chrome.runtime.onMessage", "chrome.runtime.id",
    "chrome.runtime.lastError", "chrome.runtime.getManifest", "chrome.storage.local", "chrome.storage.onChanged"],
  popup: ["chrome.runtime.getManifest", "chrome.runtime.lastError", "chrome.storage.local", "chrome.tabs.", "chrome.windows."]
};
const DOM_GLOBALS = /^(document|window|localStorage|sessionStorage|XMLHttpRequest|DOMParser|requestAnimationFrame|alert|HTMLElement|Image)$/;

// Alur event halaman -> aksi istimewa yang sudah ditinjau. Kunci: "<file> <event> <callee>".
const REVIEWED_EVENT_FLOWS = new Map([
  // Data kerang scene diteruskan ke tracker; background memvalidasi lewat parseShellOpenPayload.
  ["features/diving/content.ts ks_real_kerang_loaded chrome.runtime.sendMessage", "divalidasi di contract.ts"],
  // Log laga futsal (rekaman state halaman) dikirim ke backend; bentuknya divalidasi parseFutsalMatchLog
  // dan server membatasi ukuran serta memvalidasi ulang.
  ["features/futsal/content.ts ks_futsal_state chrome.runtime.sendMessage", "divalidasi di contract.ts & server"]
]);

test("graf import: entrypoint memuat modulnya, tanpa siklus dan tanpa modul yatim", () => {
  for (const [name, set] of Object.entries(ctx)) assert.ok(set.size > 0, `${name} kosong`);
  assert.deepEqual(findCycles(graph), [], "siklus import");
  const reached = new Set(Object.values(ctx).flatMap((s) => [...s]));
  const orphans = files.filter((f) => !reached.has(f) && f !== "manifest.ts");
  assert.deepEqual(orphans, [], "modul tidak dipakai entrypoint mana pun");
});

test("setiap fitur di-boot langsung oleh entrypoint konteksnya", () => {
  const boots = { content: "entrypoints/content.ts", page: "entrypoints/main-world.ts" };
  for (const file of files) {
    const kind = file.match(/^features\/[^/]+\/(content|page)\.(js|ts)$/)?.[1];
    if (!kind) continue;
    assert.ok(graph.get(boots[kind])?.has(file), `${boots[kind]} tidak mengimpor ${file}`);
  }
});

test("runtime fitur boot lewat startFeature (boot parsial dilepas otomatis)", () => {
  // presence memiliki timer & listener sendiri lewat dependensi yang disuntikkan (createPresence).
  const OWN_LIFECYCLE = new Set(["features/presence/content.ts"]);
  for (const file of files) {
    if (!/^features\/[^/]+\/(content|page)\.ts$/.test(file) || OWN_LIFECYCLE.has(file)) continue;
    const startCalls = calls(file).filter((c) => c.callee === "startFeature");
    assert.ok(startCalls.length > 0, `${file}: start() wajib memakai startFeature`);
  }
});

test("core/ dan shared/ tidak bergantung pada fitur atau entrypoint", () => {
  for (const [file, deps] of graph) {
    if (!/^(core|shared)\//.test(file)) continue;
    for (const dep of deps) assert.match(dep, /^(core|shared)\//, `${file} -> ${dep}`);
  }
});

test("fitur tidak mengimpor entrypoint atau fitur lain kecuali yang diizinkan", () => {
  for (const [file, deps] of graph) {
    const own = featureOf(file);
    if (!own) continue;
    for (const dep of deps) {
      assert.doesNotMatch(dep, /^entrypoints\//, `${file} -> ${dep}`);
      const other = featureOf(dep);
      if (other && other !== own) {
        assert.ok(ALLOWED_CROSS_FEATURE[own]?.has(other), `${file} -> ${dep}: dependensi lintas fitur tidak diizinkan`);
      }
    }
  }
});

test("setiap konteks hanya memuat modul untuk konteksnya", () => {
  for (const f of ctx.background) assert.doesNotMatch(f, /\/(content|page)\.(js|ts)$/, `service worker memuat ${f}`);
  for (const f of ctx.content) assert.doesNotMatch(f, /\/(page|background)\.(js|ts)$/, `content script memuat ${f}`);
  for (const f of ctx.mainWorld) assert.doesNotMatch(f, /\/(content|background)\.(js|ts)$|^core\//, `dunia halaman memuat ${f}`);
});

test("API chrome.* per konteks (AST): dunia halaman tanpa chrome, lainnya sesuai allowlist", () => {
  for (const [name, set] of Object.entries(ctx)) {
    for (const file of set) {
      for (const ref of globalReferences(file)) {
        if (ref.name !== "chrome" && ref.name !== "browser") continue;
        if (name === "mainWorld") assert.fail(`${where(file, ref.line)}: ${ref.path} di dunia halaman`);
        // `chrome` / `chrome.runtime` saja (cek ketersediaan) tidak memanggil API.
        if (ref.path.split(".").length <= 2) continue;
        const ok = CHROME_API[name].some((p) => ref.path === p || ref.path.startsWith(p.endsWith(".") ? p : `${p}.`) || ref.path === p);
        assert.ok(ok, `${where(file, ref.line)}: ${ref.path} tidak diizinkan di ${name}`);
      }
    }
  }
});

test("service worker tidak memakai DOM (AST)", () => {
  for (const file of ctx.background) {
    for (const ref of globalReferences(file)) {
      assert.doesNotMatch(ref.name, DOM_GLOBALS, `${where(file, ref.line)}: ${ref.path} di service worker`);
    }
  }
});

// Modul murni per fitur: tanpa chrome.*, DOM, maupun efek samping import.
const PURE_MODULES = {
  diving: ["avoid", "human", "hunt", "open", "physics", "route", "shark", "seabed", "hud", "hud-model"],
  mancing: ["crew", "sea", "loot", "report", "settings", "lobby-protocol", "gear", "spots", "boat-tools", "protection",
    "lobby-rules", "lobby-transport", "kulkas", "kulkas-panel", "hud", "lobby-panel", "crew-panel", "autopilot", "plan",
    "api", "stats", "catch-rules", "profile"],
  "game-bridge": ["mancing-boats", "guards", "fiber", "pancing-fetch", "diving-scene", "mancing-engine"],
  futsal: ["engine", "snapshot", "stats", "control"],
  minigame: ["engine"],
  airsoft: ["engine"],
  kebutuhan: ["engine", "relay-routes"],
  kerja: ["engine"],
  tpu: ["engine"],
  ojol: ["engine", "shops"],
  berburu: ["engine", "ballistics", "nav", "hud"],
  usaha: ["catalog", "engine", "actions"]
};
const PURE_FILES = Object.entries(PURE_MODULES).flatMap(([feature, names]) => names.map((n) => `features/${feature}/${n}.ts`));

test("modul murni per fitur tanpa chrome.* maupun DOM", () => {
  for (const f of PURE_FILES) assert.ok(files.includes(f), `${f} tercatat di PURE_MODULES tetapi tidak ada`);
  const pure = PURE_FILES;
  for (const file of pure) {
    for (const ref of globalReferences(file)) {
      assert.ok(ref.name !== "chrome" && !DOM_GLOBALS.test(ref.name), `${where(file, ref.line)}: ${ref.path}`);
    }
  }
});

test("kontrak event ks_*: tiap event yang didengar punya pengirim, dan sebaliknya", () => {
  // Dunia isolated dan MAIN hanya bicara lewat CustomEvent ks_*; nama yang salah ketik atau
  // listener yatim tidak terdeteksi tipe, jadi dicek dari AST semua modul.
  const listened = new Map();
  const dispatched = new Map();
  for (const file of files) {
    for (const l of eventListeners(file)) {
      if (l.event.startsWith("ks_")) listened.set(l.event, `${file}:${l.line}`);
    }
    for (const c of calls(file)) {
      const name = c.node.arguments[0];
      if (c.callee === "CustomEvent" && name?.type === "Literal" && String(name.value).startsWith("ks_")) {
        dispatched.set(String(name.value), `${file}:${c.node.loc.start.line}`);
      }
      if (c.callee === "CustomEvent") assert.ok(name?.type === "Literal", `${where(file, c.node.loc.start.line)}: nama event harus literal`);
    }
  }
  for (const [event, at] of listened) assert.ok(dispatched.has(event), `${at}: ${event} didengar tetapi tidak pernah dikirim`);
  for (const [event, at] of dispatched) assert.ok(listened.has(event), `${at}: ${event} dikirim tetapi tidak ada yang mendengar`);
  assert.ok(listened.size >= 30, `hanya ${listened.size} event terbaca`);
});

test("tidak ada kode dinamis atau kode jarak jauh (AST)", () => {
  const FORBIDDEN = /^(eval|Function|importScripts|document\.write|document\.writeln|chrome\.runtime\.getURL|chrome\.scripting\.executeScript|chrome\.tabs\.executeScript)$/;
  for (const file of files) {
    for (const c of calls(file)) {
      assert.ok(!c.callee || !FORBIDDEN.test(c.callee), `${where(file, c.node.loc.start.line)}: ${c.callee}`);
      if (/^(setTimeout|setInterval)$/.test(c.callee ?? "")) {
        assert.notEqual(c.node.arguments[0]?.type, "Literal", `${where(file, c.node.loc.start.line)}: ${c.callee} dengan string`);
      }
      if (/\.createElement$/.test(c.callee ?? "") && c.node.arguments[0]?.type === "Literal") {
        assert.notEqual(String(c.node.arguments[0].value).toLowerCase(), "script", `${where(file, c.node.loc.start.line)}: <script>`);
      }
    }
    walk.full(parseModule(file), (node) => {
      if (node.type === "ImportExpression") assert.fail(`${where(file, node.loc.start.line)}: import() dinamis`);
    });
  }
});

test("event halaman (ks_*) tidak langsung memicu aksi istimewa tanpa tinjauan", () => {
  // Detail CustomEvent bisa dipalsukan skrip halaman. Telusuri handler dan fungsi yang dipanggilnya
  // (sampai 3 tingkat di file yang sama) untuk pemanggilan chrome.*.
  const found = new Set();
  for (const file of ctx.content) {
    const fns = new Map();
    walk.full(parseModule(file), (n) => { if (n.type === "FunctionDeclaration" && n.id) fns.set(n.id.name, n); });
    const privileged = (root, depth, seen, out) => {
      walk.full(root, (n) => {
        if (n.type !== "CallExpression") return;
        const p = n.callee.type === "MemberExpression" ? memberPath(n.callee) : n.callee.type === "Identifier" ? [n.callee.name] : null;
        if (!p) return;
        if (p[0] === "chrome") out.add(p.join("."));
        else if (p.length === 1 && depth > 0 && fns.has(p[0]) && !seen.has(p[0])) {
          seen.add(p[0]);
          privileged(fns.get(p[0]), depth - 1, seen, out);
        }
      });
      return out;
    };
    for (const l of eventListeners(file)) {
      if (!l.event.startsWith("ks_")) continue;
      const handler = l.handler?.type === "Identifier" ? fns.get(l.handler.name) : l.handler;
      if (!handler) continue;
      for (const callee of privileged(handler, 3, new Set(), new Set())) {
        const key = `${file} ${l.event} ${callee}`;
        found.add(key);
        assert.ok(REVIEWED_EVENT_FLOWS.has(key), `${where(file, l.line)}: event ${l.event} memicu ${callee}; validasi lalu catat di REVIEWED_EVENT_FLOWS`);
      }
    }
  }
  for (const key of REVIEWED_EVENT_FLOWS.keys()) assert.ok(found.has(key), `alur usang di REVIEWED_EVENT_FLOWS: ${key}`);
});

test("global window.__KS_* tidak dipakai sebagai jalur dependensi antar-modul", () => {
  // Komunikasi antar-modul lewat import; antar-dunia lewat CustomEvent ks_*. Global __KS_* hanya
  // boleh menjadi state/handle debug milik satu modul.
  const owners = new Map();
  for (const file of files) {
    walk.full(parseModule(file), (n) => {
      const name = n.type === "MemberExpression" && !n.computed ? n.property.name : null;
      if (!name?.startsWith("__KS_")) return;
      const set = owners.get(name) ?? new Set();
      set.add(file);
      owners.set(name, set);
    });
  }
  // Nama sama di dua dunia eksekusi = dua objek berbeda (tidak saling terlihat), jadi bukan kopling.
  const SEPARATE_WORLDS = new Set(["__KS_FUTSAL_DEBUG"]);
  for (const [name, set] of owners) {
    if (SEPARATE_WORLDS.has(name)) continue;
    assert.equal(set.size, 1, `${name} dipakai di ${[...set].join(", ")}`);
  }
});

test("modul fitur bebas efek samping saat di-import; runtime hanya lewat start()", () => {
  const trap = (name) => new Proxy(function () {}, {
    get: (_t, prop) => { throw new Error(`${name}.${String(prop)} disentuh saat import`); },
    apply: () => { throw new Error(`${name}() dipanggil saat import`); }
  });
  const runtimeFiles = files.filter((f) => /^features\/[^/]+\/(content|page)\.(js|ts)$/.test(f));
  assert.ok(runtimeFiles.length >= 15);
  for (const file of runtimeFiles) {
    const sandbox = { console: { log() {}, warn() {}, info() {}, debug() {}, error() {} } };
    for (const name of ["window", "document", "chrome", "localStorage", "location", "navigator", "fetch",
      "setTimeout", "setInterval", "requestAnimationFrame", "MutationObserver", "addEventListener"]) {
      sandbox[name] = trap(name);
    }
    const ns = runModule(file, sandbox);
    assert.equal(typeof ns.start, "function", `${file} wajib mengekspor start()`);
    // start() memanggil api.startRuntime(): fungsi itu harus benar-benar diekspos api, kalau
    // tidak start() melempar dan fitur berikutnya di entrypoint tidak pernah boot.
    if (/\bapi\.startRuntime\(\)/.test(ns.start.toString())) {
      assert.equal(typeof ns.default?.startRuntime, "function", `${file}: api tidak mengekspos startRuntime`);
    }
  }
});

test("escape HTML hanya dari shared/html.ts (tanpa salinan lokal)", () => {
  for (const file of files.filter((f) => f !== "shared/html.ts")) {
    walk.full(parseModule(file), (n) => {
      const name = n.type === "FunctionDeclaration" ? n.id?.name : n.type === "VariableDeclarator" ? n.id.name : null;
      if (name && /^escape\w*Html$/i.test(name)) assert.fail(`${where(file, n.loc.start.line)}: ${name}; impor dari shared/html.ts`);
    });
  }
});

test("file JavaScript lama hanya boleh berkurang; modul baru wajib TypeScript", () => {
  for (const f of files.filter((f) => f.endsWith(".js"))) assert.ok(LEGACY_JS.has(f), `${f}: tulis modul baru dalam TypeScript`);
  for (const f of LEGACY_JS) assert.ok(files.includes(f), `${f} sudah tidak ada; hapus dari LEGACY_JS`);
});

test("kontrak pesan: tipe yang dikirim, tabel handler, dan validasi payload", () => {
  const sent = new Set();
  for (const file of [...ctx.content, ...ctx.popup]) {
    for (const c of calls(file)) {
      if (c.callee !== "chrome.runtime.sendMessage") continue;
      const type = literalType(c.node);
      assert.ok(type, `${where(file, c.node.loc.start.line)}: tipe pesan harus literal`);
      sent.add(type);
    }
  }
  for (const type of sent) assert.ok(REQUEST_TYPES.has(type), `tipe pesan ${type} tidak ada di kontrak`);

  // Tabel handler background lengkap: satu entri per tipe kontrak (TypeScript juga menolak yang kurang).
  const table = [];
  for (const c of calls("entrypoints/background.ts")) {
    if (c.callee !== "createMessageListener") continue;
    for (const p of c.node.arguments[0].properties) table.push(p.key.name ?? p.key.value);
  }
  assert.deepEqual(table.sort(), [...REQUEST_TYPES].sort());
  for (const type of REQUEST_TYPES) assert.ok(sent.has(type), `tipe ${type} tidak pernah dikirim; hapus dari kontrak`);

  // Payload dari halaman divalidasi, bukan dipercaya karena bertipe.
  const open = (payload) => parseRuntimeRequest({ type: "ks_diving_track_open", payload });
  const valid = { username: " Ani ", hari: "2026-12-03", shellIndex: 4, kategori: "langka", isi: "mutiara", langka: true };
  assert.deepEqual(open(valid)?.payload, { ...valid, username: "Ani" });
  assert.equal(open({ ...valid, shellIndex: 999 }), null);
  assert.equal(open({ ...valid, shellIndex: "4" }), null);
  assert.equal(open({ ...valid, hari: "kemarin" }), null);
  assert.equal(open(null), null);
  assert.deepEqual(open({ ...valid, kategori: "<b>", isi: "emas", langka: true, extra: 1 })?.payload,
    { username: "Ani", hari: "2026-12-03", shellIndex: 4, kategori: "kosong", isi: "kosong", langka: false });
  assert.deepEqual(parseRuntimeRequest({ type: "ks_diving_get_stats", hari: "../x" }), { type: "ks_diving_get_stats" });
  assert.equal(parseRuntimeRequest({ type: "ks_mancing_protection", active: "yes" }), null);
  assert.equal(parseRuntimeRequest({ type: "constructor" }), null);
});

function loadWorker(overrides = {}) {
  const listeners = {};
  const event = (name) => ({ addListener: (fn) => { listeners[name] = fn; } });
  runModule("entrypoints/background.ts", {
    URL,
    console: { warn() {} },
    chrome: {
      runtime: { id: "ext", onMessage: event("message"), onConnect: event("connect") },
      tabs: { onRemoved: event("removed"), onReplaced: event("replaced"), onUpdated: event("updated") }
    },
    ...overrides
  });
  return listeners;
}

test("router pesan mengabaikan tipe tak dikenal dan menolak sender di luar halaman game", async () => {
  const fetchCalls = [];
  const listeners = loadWorker({
    fetch: async (url, init) => { fetchCalls.push({ url, init }); return { ok: true, status: 200, json: async () => ({}) }; },
    AbortSignal
  });
  const send = (message, sender) => new Promise((resolve) => {
    if (listeners.message(message, sender, resolve) === undefined) resolve(undefined);
  });
  const gameTab = { id: "ext", frameId: 0, url: "https://www.kampungsebelah.com/mancing", tab: { id: 7 } };

  assert.equal(await send({ type: "toString" }, gameTab), undefined, "properti prototipe bukan handler");
  assert.equal(await send({ type: "ks_unknown" }, gameTab), undefined);
  assert.equal(await send({ type: "ks_mancing_protection", active: "yes" }, gameTab), undefined, "payload tidak valid");

  const lobbyUrl = "https://ojol.jnck.pl/api/mancing-lobby/list";
  const foreign = await send({ type: "ks_mancing_lobby_req", url: lobbyUrl }, { ...gameTab, url: "https://evil.example/" });
  assert.deepEqual({ ok: foreign.ok, status: foreign.status }, { ok: false, status: 403 });

  const badUrl = await send({ type: "ks_mancing_lobby_req", url: "https://evil.example/api/mancing-lobby/x" }, gameTab);
  assert.equal(badUrl.status, 400);
  assert.equal(fetchCalls.length, 0, "URL di luar allowlist tidak boleh di-fetch");

  const ok = await send({ type: "ks_mancing_lobby_req", url: lobbyUrl }, gameTab);
  assert.equal(ok.ok, true);
  assert.deepEqual(fetchCalls.map((c) => c.url), [lobbyUrl]);

  // Laporan kerang: payload rusak diabaikan, payload valid dikirim dalam bentuk ternormalisasi.
  const divingTab = { ...gameTab, url: "https://www.kampungsebelah.com/diving" };
  assert.equal(await send({ type: "ks_diving_track_open", payload: { shellIndex: -1 } }, divingTab), undefined);
  assert.equal(fetchCalls.length, 1);
  await send({ type: "ks_diving_track_open", payload: { hari: "2026-12-03", shellIndex: 3, isi: "mutiara", x: "<script>" } }, divingTab);
  const posted = fetchCalls.at(-1);
  assert.match(posted.url, /\/diving\/shell-open$/);
  assert.deepEqual(JSON.parse(posted.init.body),
    { username: "Anonim", hari: "2026-12-03", shellIndex: 3, kategori: "kosong", isi: "mutiara", langka: false });
  assert.equal(await send({ type: "ks_diving_track_open", payload: { hari: "2026-12-03", shellIndex: 3 } }, gameTab), undefined,
    "laporan hanya dari /diving");
});

test("log laga futsal: payload divalidasi, dikirim gzip ke backend, sender di luar game ditolak", async () => {
  const fetchCalls = [];
  const listeners = loadWorker({
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      return { ok: true, status: 200, json: async () => ({ ok: true, id: "20261203T010203Z-0123456789ab" }) };
    },
    AbortSignal, Blob, Response, CompressionStream
  });
  const send = (message, sender) => new Promise((resolve) => {
    if (listeners.message(message, sender, resolve) === undefined) resolve(undefined);
  });
  const gameTab = { id: "ext", frameId: 0, url: "https://www.kampungsebelah.com/futsal", tab: { id: 7 } };
  const log = {
    schemaVersion: 2, mode: "solo", meta: { extensionVersion: "x" }, summary: { skor: "1-0" },
    events: [{ t: 1, event: "chase" }], frames: [[0, 240]], frameFields: ["dtMs", "sisa"], shotsDetail: []
  };

  assert.equal(await send({ type: "ks_futsal_upload_log", payload: { ...log, schemaVersion: 1 } }, gameTab), undefined);
  assert.equal(await send({ type: "ks_futsal_upload_log", payload: { ...log, mode: "x" } }, gameTab), undefined);
  assert.equal(await send({ type: "ks_futsal_upload_log", payload: { ...log, frameFields: [1] } }, gameTab), undefined);
  assert.equal(await send({ type: "ks_futsal_upload_log", payload: log }, { ...gameTab, url: "https://evil.example/" }), undefined);
  assert.equal(fetchCalls.length, 0);

  const res = await send({ type: "ks_futsal_upload_log", payload: log }, gameTab);
  assert.deepEqual({ ...res }, { ok: true, id: "20261203T010203Z-0123456789ab" });
  const [call] = fetchCalls;
  assert.equal(call.url, "https://ojol.jnck.pl/api/extension/futsal/telemetry");
  assert.equal(call.init.headers["content-type"], "application/gzip");
  assert.equal(call.init.credentials, "omit");
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(call.init.body)).toString()), log);
});

test("Port WebSocket lobby menolak koneksi dari luar halaman game", () => {
  const listeners = loadWorker();
  let disconnected = false;
  listeners.connect({
    name: "ks_mancing_lobby_ws",
    sender: { frameId: 0, url: "https://evil.example/" },
    disconnect: () => { disconnected = true; },
    onMessage: { addListener() { throw new Error("tidak boleh memasang listener"); } },
    onDisconnect: { addListener() {} }
  });
  assert.equal(disconnected, true);
});
