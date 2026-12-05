import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

// Menjalankan diving/content.ts asli di vm dengan DOM tiruan dan jam palsu, lalu memicu event
// dari inject.js. Tujuannya: tombol Start/Stop autopilot benar-benar berubah, dan tidak ada
// ReferenceError di penanganan event (mis. variabel rantai yang belum didefinisikan).

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
import { runModule } from "./helpers/bundle.mjs";
const read = (f) => fs.readFileSync(path.join(dir, f), "utf-8");

/** Teks terlihat elemen tiruan: innerHTML (ikon/tone dipasang lewat markup) tanpa tag, atau textContent. */
const shown = (el) => (el.innerHTML ? el.innerHTML.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, "") : el.textContent);
const EMOJI = /\p{Extended_Pictographic}/u;

function makeEnv(initialStorage = {}, { initialClock = Date.UTC(2026, 10, 26, 3), getConfig, random = Math.random, workspace = false } = {}) {
  let clock = initialClock;
  let seq = 0;
  const timers = [];
  const rafs = [];
  const listeners = {};
  const ids = new Map();
  const appended = [];
  const logs = [];
  const storage = new Map(Object.entries(initialStorage));

  class FakeDate extends Date {
    static now() { return clock; }
  }

  class El {
    constructor(tag) {
      this.tag = tag;
      this.style = {};
      this.dataset = {};
      this._cls = new Set();
      this.classList = {
        add: (...c) => c.forEach((x) => this._cls.add(x)),
        remove: (...c) => c.forEach((x) => this._cls.delete(x)),
        contains: (c) => this._cls.has(c)
      };
      this._html = "";
      this._id = "";
      this.textContent = "";
      this.children = [];
    }
    set id(v) { this._id = v; if (v) ids.set(v, this); }
    get id() { return this._id; }
    set innerHTML(v) {
      for (const child of this.children) child.remove();
      this.children = [];
      this._html = String(v);
      for (const m of this._html.matchAll(/\sid="([^"]+)"/g)) {
        if (!ids.has(m[1])) { const c = new El("div"); c.id = m[1]; }
      }
    }
    get innerHTML() { return this._html; }
    addEventListener() {}
    removeEventListener() {}
    querySelector() { return null; }
    appendChild(c) { this.children.push(c); appended.push(c); return c; }
    remove() {
      for (const child of this.children) child.remove();
      if (this._id) ids.delete(this._id);
    }
    select() {}
    closest() { return null; }
    setPointerCapture() {}
    releasePointerCapture() {}
    getBoundingClientRect() { return { left: 0, top: 0, width: 100, height: 50 }; }
  }

  const win = {
    console: {
      log: (...a) => logs.push(["log", a.join(" ")]),
      warn: (...a) => logs.push(["warn", a.join(" ")]),
      error: (...a) => logs.push(["error", a.join(" ")])
    },
    Math: Object.assign(Object.create(Math), { random }),
    Date: FakeDate,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    chrome: { runtime: { getURL: (f) => "chrome-extension://x/" + f, sendMessage: getConfig } },
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k)
    },
    confirm: () => true,
    innerWidth: 1280,
    innerHeight: 800,
    location: { pathname: "/diving", href: "https://www.kampungsebelah.com/diving" },
    navigator: {},
    document: null,
    setTimeout: (fn, ms) => { const id = ++seq; timers.push({ id, at: clock + (ms || 0), fn }); return id; },
    clearTimeout: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setInterval: (fn, ms) => { const id = ++seq; timers.push({ id, at: clock + ms, fn, every: ms }); return id; },
    clearInterval: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    requestAnimationFrame: (fn) => { rafs.push(fn); return rafs.length; },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((f) => f !== fn); },
    dispatchEvent(ev) { dispatched.push(ev.type); for (const fn of (listeners[ev.type] || []).slice()) fn(ev); return true; }
  };
  const dispatched = [];
  win.window = win;
  win.globalThis = win;
  win.document = {
    readyState: "complete",
    body: new El("body"),
    head: new El("head"),
    documentElement: new El("html"),
    getElementById: (id) => ids.get(id) || null,
    createElement: (tag) => new El(tag),
    querySelector: () => null,
    addEventListener() {}
  };

  const ctx = vm.createContext(win);
  // R6.2C: `workspace` = presentasi workspace dengan host workspace asli; bawaan = panel radar lama (rollback).
  const host = workspace ? runModule("shared/workspace/host.ts", ctx).createWorkspaceHost() : null;
  const stop = runModule("features/diving/content.ts", ctx).start(workspace ? { presentation: "workspace", host } : { presentation: "legacy" });

  function advance(ms) {
    const end = clock + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      clock = t.at;
      if (t.every) t.at += t.every; else timers.shift();
      t.fn();
    }
    clock = end;
  }
  function frame() {
    const run = rafs.splice(0);
    for (const fn of run) fn();
  }
  const send = (type, detail) => win.dispatchEvent(new win.CustomEvent(type, { detail }));
  const commands = [];
  win.addEventListener("ks_autopilot_command", (e) => commands.push(e.detail));

  advance(900); // initAll dijadwalkan 800 ms setelah muat
  frame();

  /** Pasang tampilan workspace seperti shell (lifecycle per-mount asli). */
  const lifecycle = workspace ? runModule("shared/lifecycle.ts", ctx) : null;
  const container = new El("div");
  let viewLife = null;
  const mountView = () => {
    viewLife?.dispose();
    viewLife = lifecycle.createLifecycle();
    host.get("diving").activity.mount(container, viewLife);
  };
  const unmountView = () => { viewLife?.dispose(); viewLife = null; };
  const go = (pathname) => { win.location.pathname = pathname; win.dispatchEvent({ type: "popstate" }); };

  return { win, ids, appended, logs, storage, advance, frame, send, commands, stop, timers, listeners, rafs, get: (id) => ids.get(id), host, container, mountView, unmountView, go, dispatched };
}

test("HUD diving: kontrol berburu ikan, rute 3D, dan teleport ikut dirender", () => {
  const env = makeEnv();
  const ids = ["ks-fish-hunt-check", "ks-fish-mode-near", "ks-fish-mode-all", "ks-fish-force-check", "ks-fish-spawn-list",
    "ks-route-3d-check", "ks-teleport-check", "ks-diving-live-action"];
  for (const id of ids) assert.ok(env.get(id), `#${id} tidak ada di HUD`);
});

test("HUD diving: tombol Start / Stop autopilot", async (t) => {
  await t.test("HUD tidak menyuntik <script>; diving/open.ts dimuat lewat entrypoint dunia halaman", () => {
    const env = makeEnv();
    assert.equal(env.appended.filter((e) => e.tag === "script").length, 0);
    // Boot game-bridge oleh main-world dicek test-architecture; impor diving/open.ts lewat graf
    // esbuild di test-diving-hunt.
  });

  await t.test("awal: tombol biru 'Start', tanpa animasi", () => {
    const env = makeEnv();
    const btn = env.get("ks-hud-autopilot-btn");
    assert.ok(btn, "tombol HUD harus ada");
    assert.equal(btn.dataset.apMode, "idle");
    assert.equal(shown(btn), "Start");
    assert.match(btn.innerHTML, /^<svg class="kp-icon[^"]*"/, "ikon start dipasang di presentasi");
    // Teks awal pil/aksi live ada di markup (test-ui-r2-diving); DOM tiruan tidak mengurai teks innerHTML.
  });

  function startRun(env) {
    env.get("ks-filter-all").onclick();
    env.get("ks-pick-nearest").onclick();
    env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
    const cmd = env.commands.at(-1);
    assert.equal(cmd.action, "start");
    env.send("ks_autopilot_status", { active: true, target: cmd.target });
    env.frame();
    return cmd.target;
  }

  await t.test("jalan: tombol merah berdenyut 'Stop', beda jelas dari idle", () => {
    const env = makeEnv();
    startRun(env);
    const btn = env.get("ks-hud-autopilot-btn");
    assert.equal(btn.dataset.apMode, "run");
    assert.equal(shown(btn), "Stop");
    const radar = env.get("ks-radar-autopilot-btn");
    assert.equal(shown(radar), "Stop autopilot");
    env.send("ks_diving_tick", { liveAction: "🏊 Swimming to Kerang #1 (3.0 m)" });
    assert.equal(env.get("ks-diving-live-pill").textContent, "Running");
    assert.equal(env.get("ks-diving-live-pill").dataset.live, "true");
    assert.equal(env.get("ks-compass-badge").textContent, "Running");
    assert.equal(radar.dataset.apMode, "run");
  });

  await t.test("klik Stop: kirim stop, lalu tombol kembali ke 'Start' dan judul memberi tahu", () => {
    const env = makeEnv();
    const target = startRun(env);
    env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
    assert.equal(env.commands.at(-1).action, "stop");
    env.send("ks_autopilot_status", { active: false, reason: "manual_stop", target });
    env.frame();
    const btn = env.get("ks-hud-autopilot-btn");
    assert.equal(btn.dataset.apMode, "idle");
    assert.equal(shown(btn), "Start");
    const title = env.get("ks-compass-title");
    assert.equal(shown(title), "Stopped: stopped manually");
    assert.equal(title.dataset.tone, "warn", "status berhenti bertone warn (ikon dari tone, bukan emoji)");
  });

  await t.test("jeda rantai: tombol kuning 'Stop (waiting)', klik membatalkan rantai", () => {
    const env = makeEnv();
    const target = startRun(env);
    env.send("ks_autopilot_status", { active: false, reason: "arrived", target });
    env.send("ks_shell_opened_auto", { kerang: target, autoChain: true, ok: true });
    env.frame();
    const btn = env.get("ks-hud-autopilot-btn");
    assert.equal(btn.dataset.apMode, "wait");
    assert.equal(shown(btn), "Stop (waiting)");
    env.send("ks_diving_tick", { liveAction: "Press Start to begin." });
    assert.equal(env.get("ks-diving-live-pill").textContent, "Waiting");
    assert.equal(env.get("ks-diving-live-action").textContent, "Press Start to begin.");
    assert.match(shown(env.get("ks-compass-title")), /^Kerang #\d+ opened · next in \d+s \(press Stop to cancel\)$/);
    assert.equal(env.get("ks-compass-title").dataset.tone, "wait");
    assert.equal(env.get("ks-compass-hud").dataset.frame, "wait");

    const before = env.commands.length;
    btn.onclick({ stopPropagation() {} });
    env.frame();
    assert.equal(btn.dataset.apMode, "idle");
    env.advance(15000);
    assert.equal(env.commands.length, before, "setelah dibatalkan tidak boleh ada start otomatis");
  });

  await t.test("rantai lanjut sendiri ke kerang lain setelah jeda", () => {
    const env = makeEnv();
    const target = startRun(env);
    env.send("ks_autopilot_status", { active: false, reason: "arrived", target });
    env.send("ks_shell_opened_auto", { kerang: target, autoChain: true, ok: true });
    env.advance(9000);
    const cmd = env.commands.at(-1);
    assert.equal(cmd.action, "start");
    assert.notEqual(cmd.target.i, target.i);
  });

  await t.test("kerang tak terjangkau dilewati, rantai tidak putus", () => {
    const env = makeEnv();
    const target = startRun(env);
    env.send("ks_autopilot_status", { active: false, reason: "no_progress", target });
    env.frame();
    assert.equal(env.get("ks-hud-autopilot-btn").dataset.apMode, "wait");
    env.advance(2500);
    const cmd = env.commands.at(-1);
    assert.equal(cmd.action, "start");
    assert.notEqual(cmd.target.i, target.i, "kerang yang dilewati tidak dipilih lagi");
  });

  await t.test("tidak ada ReferenceError atau error lain di konsol", () => {
    const env = makeEnv();
    const target = startRun(env);
    env.send("ks_autopilot_status", { active: false, reason: "arrived", target });
    env.send("ks_shell_opened_auto", { kerang: target, autoChain: true, ok: true });
    env.advance(9000);
    assert.deepEqual(env.logs.filter(([lvl, msg]) => lvl === "error" || /ReferenceError|is not defined/.test(msg)), []);
  });

  await t.test("hiu: judul HUD merah saat kabur, oranye saat menunggu, normal lagi setelah aman", () => {
    const env = makeEnv();
    startRun(env);
    env.send("ks_autopilot_shark", { mode: "flee", dist: 42.3, depth: 31 });
    env.frame();
    const title = env.get("ks-compass-title");
    assert.match(shown(title), /^Shark! Swimming up/);
    assert.match(shown(title), /42 m/);
    assert.equal(title.dataset.tone, "fail");
    assert.equal(env.get("ks-compass-hud").dataset.frame, "shark");
    env.send("ks_autopilot_shark", { mode: "hide", dist: 60, depth: 4.4 });
    env.frame();
    assert.match(shown(title), /waiting for the shark to leave/);
    assert.equal(title.dataset.tone, "warn");
    env.send("ks_autopilot_shark", { mode: "clear" });
    env.frame();
    assert.doesNotMatch(shown(title), /shark/i);
    assert.doesNotMatch(shown(title), EMOJI);
  });

  // Kerang yang dipilih rantai otomatis setelah kerang pertama terbuka (filter "Semua").
  function chainPick(env) {
    const target = startRun(env);
    env.send("ks_autopilot_status", { active: false, reason: "arrived", target });
    env.send("ks_shell_opened_auto", { kerang: target, autoChain: true, ok: true });
    env.advance(9000);
    const cmd = env.commands.at(-1);
    assert.equal(cmd.action, "start");
    return cmd.target.i;
  }

  await t.test("Acak Target tetap memilih acak saat Mode Manusia mati", () => {
    const picks = new Set();
    for (const choice of [0.05, 0.95]) {
      const env = makeEnv({ ks_diving_humanize: "0", ks_diving_random_targets: "1" }, { random: () => choice });
      assert.equal(env.get("ks-random-targets-check").checked, true);
      picks.add(chainPick(env));
      assert.equal(env.commands.at(-1).humanize, false);
    }
    assert.ok(picks.size >= 2, "mode acak harus memberi lebih dari satu pilihan, dapat: " + [...picks].join(","));
  });

  await t.test("rute tetap terurut saat Acak Target mati dan Mode Manusia aktif", () => {
    const picks = new Set();
    for (const choice of [0.05, 0.95]) {
      const env = makeEnv({ ks_diving_humanize: "1", ks_diving_random_targets: "0" }, { random: () => choice });
      assert.equal(env.get("ks-random-targets-check").checked, false);
      picks.add(chainPick(env));
      assert.equal(env.commands.at(-1).humanize, true);
    }
    assert.equal(picks.size, 1, "terdekat berurutan harus deterministik, dapat: " + [...picks].join(","));
  });

  await t.test("upgrade menyalin Mode Manusia sekali, lalu setiap pilihan tersimpan terpisah", () => {
    const env = makeEnv({ ks_diving_humanize: "0" });
    const mode = env.get("ks-humanize-check");
    const random = env.get("ks-random-targets-check");
    assert.equal(random.checked, false);
    assert.equal(env.storage.get("ks_diving_random_targets"), "0");
    mode.checked = true;
    mode.onchange();
    const reload = makeEnv(Object.fromEntries(env.storage));
    assert.equal(reload.get("ks-humanize-check").checked, true);
    assert.equal(reload.get("ks-random-targets-check").checked, false);
    random.checked = true;
    random.onchange();
    assert.equal(env.storage.get("ks_diving_random_targets"), "1");
    assert.equal(env.storage.get("ks_diving_humanize"), "1");
  });

  await t.test("tombol Salin Log memanggil dump dan menyalin hasilnya", async () => {
    const env = makeEnv();
    let copied = null;
    env.win.navigator.clipboard = { writeText: (t) => { copied = t; return Promise.resolve(); } };
    env.win.addEventListener("ks_diving_dump", () => env.send("ks_diving_dump_result", { text: "LOG-ISI\nBARIS-2" }));
    env.get("ks-copy-log-btn").onclick();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(copied, "LOG-ISI\nBARIS-2");
    assert.equal(env.get("ks-copy-log-btn").textContent, "2 lines copied");
  });

  await t.test("toggle humanize: default aktif, bisa dinonaktifkan dan disimpan", () => {
    const env = makeEnv();
    const cb = env.get("ks-humanize-check");
    assert.ok(cb, "checkbox ks-humanize-check harus ada");
    assert.equal(cb.checked, true, "humanize defaultnya harus aktif");

    const toggles = [];
    env.win.addEventListener("ks_humanize_toggle", (e) => toggles.push(e.detail));

    const t1 = startRun(env);
    assert.equal(env.commands.at(-1).humanize, true);

    // Nonaktifkan humanize
    cb.checked = false;
    cb.onchange();
    assert.equal(env.storage.get("ks_diving_humanize"), "0");
    assert.equal(toggles.at(-1)?.enabled, false);

    // Hentikan lalu mulai lagi: perintah start membawa humanize: false
    env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
    env.send("ks_autopilot_status", { active: false, reason: "manual_stop", target: t1 });
    env.frame();
    startRun(env);
    assert.equal(env.commands.at(-1).humanize, false);

    // Muat ulang dengan localStorage ks_diving_humanize = "0": tetap nonaktif
    const env2 = makeEnv({ ks_diving_humanize: "0" });
    assert.equal(env2.get("ks-humanize-check").checked, false);
    startRun(env2);
    assert.equal(env2.commands.at(-1).humanize, false);
  });

  await t.test("pilihan rute optimal: hanya 300, prioritas 300, semua terdekat", () => {
    const env = makeEnv({ ks_diving_humanize: "0" });
    assert.ok(env.get("ks-filter-rare"), "tombol Hanya 300 harus ada");
    assert.ok(env.get("ks-filter-priority"), "tombol Prioritas 300 harus ada");
    assert.ok(env.get("ks-filter-potensial"), "tombol Semua Terdekat harus ada");
    assert.ok(env.get("ks-filter-all"), "tombol Semua harus ada");
    assert.ok(env.get("ks-route-summary"), "ringkasan rute optimal harus ada");

    // Pilih mode Prioritas 300
    env.get("ks-filter-priority").onclick();
    assert.equal(env.storage.get("ks_diving_route_mode"), "prioritas_300");
    assert.match(env.get("ks-route-summary").innerHTML, /300 first/);

    env.get("ks-pick-nearest").onclick();
    env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
    const firstCmd = env.commands.at(-1);
    assert.equal(firstCmd.action, "start");
    assert.equal(firstCmd.target.kategori, "langka", "Prioritas 300 harus memilih kerang langka (300) terlebih dahulu");

    // Pilih mode Semua Terdekat (potensial)
    env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
    env.send("ks_autopilot_status", { active: false, reason: "manual_stop", target: firstCmd.target });
    env.frame();
    env.get("ks-filter-potensial").onclick();
    assert.equal(env.storage.get("ks_diving_route_mode"), "potensial");
    assert.match(env.get("ks-route-summary").innerHTML, /Nearest 100\/300/);
  });
});

const REPORT_DAY = "2026-12-02";
const REPORT_CLOCK = Date.UTC(2026, 11, 2, 7, 39);
const BLOCKED_SHELL = { i: 36, x: 207.2, z: -451.1, d: 46.6 };
const REPORT_SHELL = { ...BLOCKED_SHELL, x: 205.2 };
const NEXT_SHELL = { i: 51, x: 251.8, z: -527.9, d: 56.1 };

function showShells(env, kerang, hari = REPORT_DAY) {
  env.send("ks_real_kerang_loaded", { hari, kerang });
}

test("HUD: #36 di lokasi yang dilaporkan langsung dilewati dan Auto Jalan memilih kerang lain", () => {
  const env = makeEnv({}, { initialClock: REPORT_CLOCK });
  showShells(env, [BLOCKED_SHELL, NEXT_SHELL]);
  assert.equal(env.get("ks-item-36").tag, "div");
  assert.match(env.get("ks-stat-skipped").textContent, /Skipped: 1 Kerang/);
  assert.match(env.get("ks-stat-total-opened").textContent, /0\/2/);
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  assert.equal(env.commands.at(-1).target.i, 51);

  const nextDay = makeEnv({}, { initialClock: REPORT_CLOCK + 86400000 });
  showShells(nextDay, [BLOCKED_SHELL], "2026-12-03");
  assert.equal(nextDay.get("ks-item-36").tag, "button");
});

test("HUD: daftar kosong dari OTA mengembalikan #36 walau jumlah kerang tetap", async () => {
  const env = makeEnv({}, {
    initialClock: REPORT_CLOCK, getConfig: async () => ({ schemaVersion: 1, shellCount: 72, skipShells: [] })
  });
  showShells(env, [BLOCKED_SHELL, NEXT_SHELL]);
  await new Promise(setImmediate);
  assert.equal(env.get("ks-item-36").tag, "button");
  assert.equal(env.get("ks-stat-skipped").hidden, true);
});

test("HUD: skip manual #36 bertahan saat reload dan bisa dibatalkan per kerang", () => {
  const env = makeEnv({}, { initialClock: REPORT_CLOCK });
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  env.get("ks-item-36").onclick();
  env.get("ks-skip-shell").onclick();
  assert.match(env.get("ks-stat-skipped").textContent, /Skipped: 1 Kerang/);
  assert.match(env.get("ks-stat-total-opened").textContent, /0\/2/);
  assert.match(env.get("ks-route-summary").innerHTML, /<b>1<\/b>/);
  assert.equal(env.commands.length, 0);

  const reload = makeEnv(Object.fromEntries(env.storage), { initialClock: REPORT_CLOCK });
  showShells(reload, [REPORT_SHELL, NEXT_SHELL]);
  assert.equal(reload.get("ks-retry-shell-36").textContent, "Retry");
  assert.equal(reload.get("ks-retry-shell-36").ariaLabel, "Retry Kerang #36");
  reload.get("ks-retry-shell-36").onclick();
  assert.equal(reload.get("ks-retry-shell-36"), undefined);
  assert.match(reload.get("ks-target-title").textContent, /#36/);
  assert.match(reload.get("ks-route-summary").innerHTML, /<b>2<\/b>/);
  assert.equal(reload.commands.length, 0);
});

test("HUD: skip otomatis berlaku untuk ID lain dan tidak memulai rantai yang dimatikan", () => {
  const env = makeEnv({}, { initialClock: REPORT_CLOCK });
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  env.get("ks-item-51").onclick();
  env.get("ks-auto-chain-check").checked = false;
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  const target = env.commands.at(-1).target;
  env.send("ks_autopilot_status", { active: true, target });
  env.send("ks_autopilot_status", { active: false, reason: "unreachable", target, autoChain: false });
  env.advance(3000);
  assert.equal(env.commands.length, 1);
  assert.ok(env.get("ks-retry-shell-51"));
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  assert.equal(env.commands.at(-1).target.i, 36);
});

test("HUD: skip target aktif meminta penghentian dan lanjut satu kali", () => {
  const env = makeEnv({}, { initialClock: REPORT_CLOCK });
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  env.get("ks-item-36").onclick();
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  const target = env.commands.at(-1).target;
  env.send("ks_autopilot_status", { active: true, target });
  env.get("ks-skip-shell").onclick();
  assert.equal(env.commands.at(-1).action, "skip");
  env.send("ks_autopilot_status", { active: false, reason: "manual_skip", target, autoChain: true });
  env.advance(3500);
  assert.equal(env.commands.length, 3);
  assert.equal(env.commands.at(-1).target.i, 51);
});

test("HUD: mematikan Fish only saat memburu ikan-saja langsung lanjut ke kerang", () => {
  const env = makeEnv({ ks_diving_fish_hunt: "1", ks_diving_fish_force: "1" }, { initialClock: REPORT_CLOCK });
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  env.get("ks-item-36").onclick();
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  const target = env.commands.at(-1).target;
  env.send("ks_autopilot_status", { active: false, reason: "manual_skip", target, autoChain: true });
  env.advance(3500);
  const fishCmd = env.commands.at(-1);
  assert.equal(fishCmd.action, "start");
  assert.equal(fishCmd.target.fishOnly, true, "Fish only memulai target ikan-saja");
  env.send("ks_autopilot_status", { active: true, target: fishCmd.target });

  const force = env.get("ks-fish-force-check");
  force.checked = false;
  force.onchange();
  const next = env.commands.at(-1);
  assert.equal(next.action, "start");
  assert.equal(next.target.fishOnly, undefined, "target berikutnya kerang, bukan ikan");
  assert.equal(next.target.i, 51);
  assert.equal(next.fishHunt.force, false);
});

test("HUD: mematikan Fish only tanpa kerang tersisa menghentikan buru ikan-saja", () => {
  const env = makeEnv({ ks_diving_fish_hunt: "1", ks_diving_fish_force: "1" }, { initialClock: REPORT_CLOCK });
  showShells(env, [REPORT_SHELL]);
  env.get("ks-item-36").onclick();
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  const target = env.commands.at(-1).target;
  env.send("ks_autopilot_status", { active: false, reason: "manual_skip", target, autoChain: true });
  env.advance(3500);
  assert.equal(env.commands.at(-1).target.fishOnly, true);
  env.send("ks_autopilot_status", { active: true, target: env.commands.at(-1).target });

  const force = env.get("ks-fish-force-check");
  force.checked = false;
  force.onchange();
  assert.equal(env.commands.at(-1).action, "stop");
});

test("HUD: gagal buka diteruskan di rantai aktif tanpa menyimpan skip harian", () => {
  const env = makeEnv({}, { initialClock: REPORT_CLOCK });
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  env.get("ks-item-36").onclick();
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  const target = env.commands.at(-1).target;
  env.send("ks_autopilot_status", { active: false, reason: "open_failed", target, autoChain: true });
  env.advance(2000);
  assert.equal(env.commands.at(-1).target.i, 51);
  assert.ok(!Array.from(env.storage.keys()).some(key => key.startsWith("ks_skipped_")));
});

test("HUD: layout WIB baru tidak mewarisi skip untuk ID #36 yang berganti lokasi", () => {
  const env = makeEnv({}, { initialClock: REPORT_CLOCK });
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  env.get("ks-item-36").onclick();
  env.get("ks-skip-shell").onclick();
  showShells(env, [{ i: 36, x: 20.9, z: -204, d: 12 }], "2026-12-03");
  env.get("ks-filter-all").onclick();
  assert.equal(env.get("ks-retry-shell-36"), undefined);
  assert.equal(env.get("ks-stat-skipped").hidden, true);
  env.get("ks-item-36").onclick();
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  assert.equal(env.commands.at(-1).target.hari, "2026-12-03");
  assert.equal(env.commands.at(-1).target.x, 20.9);
});

test("HUD: fallback 72 kerang dan status buka dihitung dari ID unik yang terlihat", () => {
  const history = [...Array.from({ length: 70 }, (_, i) => i + 1), 1, 99, "0", null];
  const env = makeEnv({ [`ks_opened_kerang_${REPORT_DAY}`]: JSON.stringify(history) }, { initialClock: REPORT_CLOCK });
  assert.match(env.get("ks-stat-total-opened").textContent, /70\/72/);
  showShells(env, [REPORT_SHELL, NEXT_SHELL, NEXT_SHELL, { i: 71, x: -49.5, z: -127.2, d: 7, dibuka: true }]);
  assert.match(env.get("ks-stat-total-opened").textContent, /3\/3/);
  assert.match(env.get("ks-route-summary").innerHTML, /<b>0<\/b>/);
});

test("HUD: config OTA mengubah daftar fallback dan scene mengambil alih jumlah", async () => {
  let resolve;
  const config = new Promise(done => { resolve = done; });
  const env = makeEnv({}, { getConfig: () => config });
  assert.match(env.get("ks-stat-total-opened").textContent, /0\/72/);
  resolve({ schemaVersion: 1, shellCount: 64 });
  await new Promise(setImmediate);
  assert.match(env.get("ks-stat-total-opened").textContent, /0\/64/);
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  assert.match(env.get("ks-stat-total-opened").textContent, /0\/2/);
});

test("HUD: respons OTA yang datang terlambat tidak menimpa scene game", async () => {
  const env = makeEnv({}, { getConfig: async () => ({ schemaVersion: 1, shellCount: 64 }) });
  showShells(env, [REPORT_SHELL, NEXT_SHELL]);
  await new Promise(setImmediate);
  assert.match(env.get("ks-stat-total-opened").textContent, /0\/2/);
});

test("HUD (R6.3C: baris switch, state di aria-pressed): tombol ESP dan Chams ikan default Disabled dan mengirim ks_fish_wallhack_config saat diklik", () => {
  const env = makeEnv({});
  const wallhackEvents = [];
  env.win.addEventListener("ks_fish_wallhack_config", (ev) => wallhackEvents.push(ev.detail));

  const btnEsp = env.get("ks-fish-esp2d");
  const btnChams = env.get("ks-fish-chams3d");
  assert.ok(btnEsp, "tombol ESP 2D harus ada di HUD");
  assert.ok(btnChams, "tombol Chams 3D harus ada di HUD");
  assert.equal(btnEsp.ariaPressed, "false");
  assert.equal(btnChams.ariaPressed, "false");

  btnEsp.onclick();
  assert.equal(btnEsp.ariaPressed, "true");
  assert.deepEqual({ ...wallhackEvents.at(-1) }, { esp2d: true, chams3d: false, filter: "all" });

  btnChams.onclick();
  assert.equal(btnChams.ariaPressed, "true");
  assert.deepEqual({ ...wallhackEvents.at(-1) }, { esp2d: true, chams3d: true, filter: "all" });

  const btnMahal = env.get("ks-fish-wh-flt-mahal");
  assert.ok(btnMahal, "tombol filter mahal harus ada");
  btnMahal.onclick();
  assert.equal(btnMahal.ariaPressed, "true");
  assert.equal(env.get("ks-fish-wh-flt-all").ariaPressed, "false");
  assert.deepEqual({ ...wallhackEvents.at(-1) }, { esp2d: true, chams3d: true, filter: "mahal" });
});

test("HUD: tombol ESP kerang default Disabled dan mengirim ks_shell_wallhack_config saat diklik", () => {
  const env = makeEnv({});
  const shellEvents = [];
  env.win.addEventListener("ks_shell_wallhack_config", (ev) => shellEvents.push(ev.detail));

  const btn = env.get("ks-shell-esp2d");
  assert.ok(btn, "tombol #ks-shell-esp2d harus ada di HUD");
  assert.equal(btn.ariaPressed, "false");
  btn.onclick();
  assert.equal(btn.ariaPressed, "true");
  assert.deepEqual({ ...shellEvents.at(-1) }, { esp2d: true });
});

test("HUD: ganti preset saat Auto Jalan aktif langsung mengganti target autopilot ke preset baru", () => {
  const env = makeEnv({});
  const cmds = [];
  env.win.addEventListener("ks_autopilot_command", (ev) => cmds.push(ev.detail));

  // Mulai auto jalan di mode default (langka)
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  assert.equal(cmds.at(-1).action, "start");
  assert.ok(cmds.at(-1).target.d >= 40, "Target awal harus kerang langka (>=40m)");
  env.send("ks_autopilot_status", { active: true, target: cmds.at(-1).target });

  // Ganti preset ke 'all' (Semua) saat autopilot masih aktif -> harus langsung kirim start baru
  const prevCount = cmds.length;
  env.get("ks-filter-all").onclick();
  assert.equal(env.get("ks-filter-all").ariaPressed, "true");
  assert.equal(env.get("ks-filter-rare").ariaPressed, "false");
  assert.ok(cmds.length > prevCount, "Harus mengirim ulang command start saat preset diganti");
  assert.equal(cmds.at(-1).action, "start");
});

test("HUD: tab Tracker ada di Diving Radar dan menampilkan panel penemu mutiara", () => {
  const env = makeEnv({});
  const tab = env.get("ks-diving-tab-tracker");
  const panel = env.get("ks-diving-panel-tracker");
  assert.ok(tab, "tombol tab Tracker harus ada");
  assert.ok(panel, "panel Tracker harus ada");
  tab.onclick();
  assert.equal(panel.style.display, "block");
  assert.ok(env.get("ks-tracker-summary"), "ringkasan tracker harus ada");
  assert.ok(env.get("ks-tracker-pearls-list"), "daftar penemu mutiara harus ada");
  assert.ok(env.get("ks-tracker-recent-list"), "daftar pembukaan terbaru harus ada");
});

test("HUD diving: stop() dari start() melepas listener, timer, dan HUD", () => {
  const env = makeEnv();
  const testOwned = new Set(["ks_autopilot_command"]); // listener milik tes ini, bukan runtime
  const runtimeListeners = () => Object.entries(env.listeners).filter(([t, fns]) => !testOwned.has(t) && fns.length).map(([t]) => t);
  assert.ok(runtimeListeners().includes("ks_diving_tick"));
  assert.ok(env.timers.some((t) => t.every === 500), "pemantau rute SPA berjalan");
  assert.ok(env.get("ks-compass-hud") || env.get("ks-diving-radar-hud"), "HUD terpasang");

  env.stop();
  assert.deepEqual(runtimeListeners(), [], "listener window runtime dilepas");
  assert.equal(env.timers.filter((t) => t.every).length, 0, "tidak ada interval tersisa");
  assert.equal(env.get("ks-compass-hud") ?? null, null);
  assert.equal(env.get("ks-diving-radar-hud") ?? null, null);
  env.stop();
});

test("HUD diving: stop() saat jeda rantai & salin log tertunda tidak meninggalkan timer/listener", () => {
  const env = makeEnv();
  env.get("ks-filter-all").onclick();
  env.get("ks-pick-nearest").onclick();
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  const target = env.commands.at(-1).target;
  env.send("ks_autopilot_status", { active: false, reason: "arrived", target });
  env.send("ks_shell_opened_auto", { kerang: target, autoChain: true, ok: true });
  env.get("ks-copy-log-btn").onclick(); // tidak ada game-bridge: menunggu ks_diving_dump_result
  assert.ok((env.listeners.ks_diving_dump_result ?? []).length > 0);
  const before = env.commands.length;

  env.stop();
  assert.equal(env.timers.length, 0, "timer rantai, hitung mundur, dan batas waktu log dilepas");
  assert.equal((env.listeners.ks_diving_dump_result ?? []).length, 0);
  env.advance(20000);
  assert.equal(env.commands.length, before, "rantai tidak berjalan setelah stop()");
});

test("HUD diving: Reset Kerang memakai armed confirm (tanpa confirm()), jeda minimum, kedaluwarsa, dan konfirmasi ulang bila isi berubah", () => {
  const env = makeEnv();
  env.win.confirm = () => { throw new Error("confirm() tidak boleh dipakai"); };
  const btn = env.get("ks-reset-opened-btn");
  const markNearest = () => {
    env.get("ks-pick-nearest").onclick();
    env.get("ks-mark-opened").onclick();
  };
  env.get("ks-filter-all").onclick();
  assert.equal(btn.disabled, true, "tidak ada kerang terbuka = tidak ada yang direset");
  markNearest();
  assert.equal(btn.disabled, false);
  assert.equal(btn.textContent, "Reset Kerang");
  assert.match(env.get("ks-stat-total-opened").textContent, /^Opened: 1\//);

  // Tekan pertama mempersenjatai dan menampilkan konsekuensi; tidak menghapus apa pun.
  btn.onclick();
  assert.equal(btn.textContent, "Confirm: clear 1 opened Kerang");
  assert.equal(btn.dataset.armed, "true");
  assert.equal(btn.title, "Press again to confirm");
  assert.match(env.get("ks-stat-total-opened").textContent, /^Opened: 1\//);
  // Klik ganda cepat (< 400 ms) diabaikan, tetap armed.
  env.advance(100);
  btn.onclick();
  assert.equal(btn.dataset.armed, "true");
  assert.match(env.get("ks-stat-total-opened").textContent, /^Opened: 1\//);
  // Kedaluwarsa: tombol kembali normal, tekan berikutnya hanya mempersenjatai lagi.
  env.advance(4100);
  assert.equal(btn.textContent, "Reset Kerang");
  assert.equal(btn.dataset.armed, "false");
  btn.onclick();
  assert.equal(btn.dataset.armed, "true");
  assert.match(env.get("ks-stat-total-opened").textContent, /^Opened: 1\//);
  // Isi berubah saat armed (kerang lain terbuka) = konfirmasi ulang dengan jumlah baru.
  env.advance(500);
  markNearest();
  assert.equal(btn.dataset.armed, "false", "isi berubah membatalkan armed");
  btn.onclick();
  assert.equal(btn.textContent, "Confirm: clear 2 opened Kerang");
  assert.match(env.get("ks-stat-total-opened").textContent, /^Opened: 2\//);
  // Tekan kedua dalam jendela setelah jeda minimum menjalankan reset.
  env.advance(500);
  btn.onclick();
  assert.match(env.get("ks-stat-total-opened").textContent, /^Opened: 0\//);
  assert.equal(btn.textContent, "Reset Kerang");
  assert.equal(btn.dataset.armed, "false");
  assert.equal(btn.disabled, true);
});

test("HUD diving: status, daftar kerang, dan riwayat tanpa emoji; warna lewat data-* bukan style inline", () => {
  const env = makeEnv();
  env.get("ks-filter-all").onclick();
  env.get("ks-pick-nearest").onclick();
  env.frame();
  const compass = env.get("ks-compass-hud");
  assert.ok(["langka", "biasa", "kosong", "near"].includes(compass.dataset.arrow));
  assert.equal(compass.style.borderColor, undefined);
  for (const id of ["ks-compass-title", "ks-compass-dist", "ks-compass-depth", "ks-hud-autopilot-btn", "ks-radar-autopilot-btn",
    "ks-route-summary", "ks-filter-all"]) {
    assert.doesNotMatch(shown(env.get(id)), EMOJI, id);
  }
  const item = env.appended.find((e) => /^ks-item-/.test(e.id));
  assert.ok(item, "baris kerang dirender");
  assert.ok(["selected", "open", "opened", "skipped"].includes(item.dataset.state));
  assert.equal(item.style.cssText, undefined, "tanpa style inline warna");
  assert.doesNotMatch(item.innerHTML, EMOJI);
  assert.doesNotMatch(item.innerHTML, /style=/);
});

// --- R6.2C: kontrol Diving di Unified Workspace; kompas tetap overlay di layar game ----------------------------

test("R6.2C diving workspace: satu presentasi kontrol, kompas tetap overlay, setelan dikirim mesin tanpa tampilan", () => {
  const env = makeEnv({}, { workspace: true });
  // Setelan sesi dikirim ke dunia halaman oleh mesin saat masuk /diving, walau tampilan belum pernah dibuka
  // (dulu hanya dikirim saat panel radar dibuat).
  for (const type of ["ks_route_line_config", "ks_swim_speed_config", "ks_teleport_config", "ks_fish_hunt_config", "ks_fish_wallhack_config"]) {
    assert.ok(env.dispatched.includes(type), `${type} dikirim tanpa tampilan`);
  }
  const sentBeforeMount = env.dispatched.filter((t) => t.endsWith("_config")).length;
  assert.equal(env.get("ks-diving-radar-hud"), undefined, "panel radar lama tidak dibuat");
  assert.ok(env.get("ks-compass-hud"), "kompas tetap overlay di layar game");
  const entry = env.host.get("diving");
  assert.equal(entry.activity.followsContext, true, "aktivitas area: Follow game boleh membuka tampilannya");
  assert.equal(entry.available, true, "di /diving");
  assert.equal(env.container.innerHTML, "", "tidak ada yang dipasang sebelum tampilan dibuka");

  // Kontrol dipasang saat tampilan dibuka; Start dari kompas maupun dari tampilan memakai mesin yang sama.
  env.mountView();
  env.unmountView();
  env.mountView();
  assert.equal(env.dispatched.filter((t) => t.endsWith("_config")).length, sentBeforeMount, "membuka/menutup tampilan tidak mengirim ulang setelan");
  assert.match(env.container.innerHTML, /id="ks-diving-view"/);
  assert.doesNotMatch(env.container.innerHTML, /ks-radar-toggle|ks-radar-header/, "tanpa header/lipat sendiri");
  assert.ok(env.get("ks-auto-open-check"));
  env.get("ks-filter-all").onclick();
  env.get("ks-pick-nearest").onclick();
  env.get("ks-radar-autopilot-btn").onclick();
  assert.equal(env.commands.at(-1).action, "start");
  env.stop();
  assert.equal(env.host.get("diving"), undefined, "stop() melepas pendaftaran");
});

test("R6.2C diving workspace: Auto-open/Auto-continue milik mesin; ganti tampilan tidak mereset, keluar /diving mereset", () => {
  const env = makeEnv({}, { workspace: true });
  env.mountView();
  const autoOpen = env.get("ks-auto-open-check");
  autoOpen.checked = false;
  autoOpen.onchange();
  const autoChain = env.get("ks-auto-chain-check");
  autoChain.checked = false;
  autoChain.onchange();
  env.unmountView();
  assert.equal(env.container.innerHTML, "", "tampilan dilepas");

  // Tanpa tampilan: Start dari kompas tetap memakai setelan sesi (dulu dibaca dari checkbox; tanpa panel = bawaan).
  env.get("ks-filter-all")?.onclick?.();
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });
  const cmd = env.commands.filter((c) => c.action === "start").at(-1);
  assert.ok(cmd, "autopilot dimulai dari kompas");
  assert.equal(cmd.autoOpen, false, "Auto-open dari state mesin, bukan dari checkbox yang tidak terpasang");
  assert.equal(cmd.autoChain, false);
  env.get("ks-hud-autopilot-btn").onclick({ stopPropagation() {} });

  // Pasang ulang: checkbox memulihkan state mesin (bukan nilai bawaan markup).
  env.mountView();
  assert.match(env.container.innerHTML, /id="ks-auto-open-check" >/, "Auto-open tetap mati setelah pasang ulang");
  assert.match(env.container.innerHTML, /id="ks-auto-chain-check" >/);

  // Keluar dari konteks game (/diving) = reset ke bawaan, sama seperti panel lama yang dibuat ulang saat masuk lagi.
  env.go("/");
  env.advance(1100);
  assert.equal(env.host.get("diving").available, false);
  assert.match(env.container.innerHTML, /id="ks-ws-notice-diving"/, "di luar /diving: pemberitahuan");
  env.go("/diving");
  env.advance(1100);
  assert.equal(env.host.get("diving").available, true);
  assert.match(env.container.innerHTML, /id="ks-auto-open-check" checked>/, "masuk lagi: Auto-open kembali ke bawaan");
  env.stop();
});

test("R6.2C diving workspace: klik info kompas membuka tampilan Diving lewat host (hanya dari klik pengguna)", () => {
  const env = makeEnv({}, { workspace: true });
  const opened = [];
  env.host.onOpenRequest((id) => opened.push(id));
  env.send("ks_diving_tick", { position: { x: 1, z: 2, kedalaman: 3 } });
  assert.deepEqual(opened, [], "state game tidak pernah meminta buka");
  env.get("ks-compass-info").onclick();
  assert.deepEqual(opened, ["diving"]);
  env.stop();
});

test("R7A diving History (DIV-X07): gagal memuat riwayat menampilkan galat, bukan 'Loading…' atau 'No history'", async () => {
  const flush = () => new Promise((r) => setImmediate(r));
  for (const workspace of [false, true]) {
    let fail = true;
    const stats = { totalOpened: 3, langkaFound: 1, biasaFound: 0, pearlsFound: [], recentOpenings: [] };
    const env = makeEnv({}, { workspace, getConfig: async (msg) => (msg?.type === "ks_diving_get_stats" ? (fail ? null : stats) : null) });
    if (workspace) env.mountView();
    env.get("ks-diving-tab-tracker").onclick();
    await flush(); await flush();
    const summary = () => env.get("ks-tracker-summary").textContent;
    assert.equal(summary(), "Couldn't load today's history. Try Refresh.", `${workspace ? "workspace" : "legacy"}: galat terlihat`);
    // Refresh yang berhasil menghapus galat.
    fail = false;
    env.get("ks-tracker-refresh-btn").onclick();
    await flush(); await flush();
    assert.match(summary(), /^Kerang opened: 3 /, "berhasil: ringkasan server");
    // Gagal lagi setelah data ada: data terakhir tetap ditampilkan.
    fail = true;
    env.get("ks-tracker-refresh-btn").onclick();
    await flush(); await flush();
    assert.match(summary(), /^Kerang opened: 3 /, "data terakhir dipertahankan");
    env.stop();
  }
});
