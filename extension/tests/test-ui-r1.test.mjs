// R1 (docs/UX-GUIDELINES.md §3, §5): arsitektur informasi popup & HUD. Diuji lewat fungsi yang
// diekspor dengan DOM/chrome palsu yang disuntikkan, tanpa membaca teks sumber.
import test from "node:test";
import assert from "node:assert/strict";

const today = await import("../src/features/today/status.ts");
const registry = await import("../src/shared/hud-registry.ts");
const { RUN_FEATURES: runStateFeatures } = await import("../src/shared/run-state.ts");
const hudReset = await import("../src/shared/hud-reset.ts");
const draggable = await import("../src/shared/draggable.ts");
const divingHud = await import("../src/features/diving/hud.ts");
const mancingHud = await import("../src/features/mancing/hud.ts");
const kerjaHud = await import("../src/features/kerja/hud.ts");

// --- Elemen palsu -------------------------------------------------------------------------------

function fakeEl(id) {
  const listeners = {};
  return {
    id, tabIndex: 0, hidden: false, onclick: null, textContent: "", attrs: {},
    setAttribute(name, value) { this.attrs[name] = String(value); },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
    focus() {},
    key(key) {
      const ev = { key, preventDefault() {}, stopPropagation() {} };
      for (const fn of listeners.keydown ?? []) fn(ev);
    }
  };
}

// --- 1. Navigasi popup: Home / HUD / Settings -------------------------------------------------------

// --- 2. Registri panel HUD ---------------------------------------------------------------------------

test("registri HUD: kunci posisi sama dengan kunci makeDraggable fitur; persisten vs kontekstual", async () => {
  const keyOf = async (path, name) => (await import(path))[name];
  const expected = {
    // R6.1: Unified Workspace (TPU pilot) punya satu kunci posisi sendiri.
    workspace: [(await import("../src/shared/workspace/flags.ts")).WORKSPACE_DOCK_POS_KEY], // R6.2A.1: makeDraggable dock,
    ojol: [await keyOf("../src/features/ojol/hud.ts", "OJOL_HUD_POS_KEY")],
    kerja: [kerjaHud.HUD_POS_STORAGE_KEY],
    kebutuhan: [await keyOf("../src/features/kebutuhan/hud.ts", "HUD_POS_STORAGE_KEY")],
    minigame: [await keyOf("../src/features/minigame/hud.ts", "HUD_POS_STORAGE_KEY")],
    airsoft: [await keyOf("../src/features/airsoft/hud.ts", "HUD_POS_STORAGE_KEY")],
    mancing: [mancingHud.MANCING_HUD_POS_KEY],
    diving: [divingHud.DIVING_RADAR_POS_KEY, divingHud.DIVING_COMPASS_POS_KEY],
    // R6.3B: radar Berburu dan radar lapangan Futsal = overlay sendiri dengan kunci posisi sendiri.
    berburu: [await keyOf("../src/features/berburu/content.ts", "HUD_POS_KEY"), await keyOf("../src/features/berburu/hud.ts", "BERBURU_RADAR_POS_KEY")],
    tpu: [await keyOf("../src/features/tpu/hud.ts", "HUD_POS_STORAGE_KEY")],
    futsal: [await keyOf("../src/features/futsal/hud.ts", "HUD_POS_STORAGE_KEY"), await keyOf("../src/features/futsal/hud.ts", "FUTSAL_RADAR_POS_KEY")]
  };
  assert.deepEqual(Object.fromEntries(registry.HUD_PANELS.map((p) => [p.id, [...p.posKeys]])), expected);

  const persistent = registry.HUD_PANELS.filter((p) => p.kind === "persistent").map((p) => p.id);
  assert.deepEqual(persistent, ["ojol", "kerja", "kebutuhan", "minigame", "airsoft"]);
  for (const p of registry.HUD_PANELS) {
    if (p.inWorkspace) {
      // R6.1/R6.2A: aktivitas di dalam workspace punya tepat satu presentasi; tanpa toggle visibilitas sendiri.
      assert.equal(p.visibilityKey, undefined, `${p.id}: di workspace tanpa toggle visibilitas`);
      assert.equal(p.defaultVisible, undefined);
      assert.ok(p.where.startsWith("Inside the workspace"), p.id);
      assert.equal(p.runFeature, p.id, `${p.id}: status eksekusi dari mesinnya`);
      // R6.2C: hanya overlay fungsional di layar game (kompas Diving) yang tetap punya kunci posisi sendiri.
      for (const k of p.overlayPosKeys ?? []) assert.ok(p.posKeys.includes(k), `${p.id}: overlay ${k} terdaftar`);
    } else if (p.kind === "workspace") {
      // Workspace selalu ada (bisa dilipat): tanpa toggle visibilitas karena memuat Stop aktivitas yang dipindahkan.
      assert.equal(p.visibilityKey, undefined, "workspace tanpa toggle visibilitas");
      assert.equal(p.runFeature, undefined, "workspace bukan mesin; status datang dari aktivitasnya");
    } else if (p.kind === "contextual") {
      assert.equal(p.visibilityKey, undefined, `${p.id}: panel kontekstual tanpa toggle visibilitas`);
      // R6.0 (XC-01): status eksekusi dilaporkan mesin panel itu sendiri (shared/run-state), bukan rekaan.
      assert.equal(p.runFeature, p.id, `${p.id}: status eksekusi dari mesinnya`);
    } else {
      assert.ok(p.visibilityKey, `${p.id}: panel persisten punya kunci visibilitas`);
    }
  }
  // R6.0 (AIR-X01): otomasi tempur Airsoft melapor statusnya, juga saat panel disembunyikan.
  assert.equal(registry.HUD_PANELS.find((p) => p.id === "airsoft").runFeature, "airsoft");
  // R6.2A (P-16): Kebutuhan & Minigame pindah ke workspace bersama TPU; R6.2B: Ojol & Kerja; R6.2C: Airsoft, Diving,
  // Berburu & Futsal (kontrolnya; kompas Diving tetap overlay); R6.2D: Mancing.
  assert.deepEqual(registry.HUD_PANELS.filter((p) => p.inWorkspace).map((p) => p.id),
    ["ojol", "kerja", "kebutuhan", "minigame", "airsoft", "mancing", "diving", "berburu", "tpu", "futsal"]);
  assert.deepEqual(registry.HUD_PANELS.find((p) => p.id === "diving").overlayPosKeys, [divingHud.DIVING_COMPASS_POS_KEY]);
  assert.deepEqual(registry.HUD_PANELS.map((p) => p.runFeature).filter(Boolean).sort(), [...runStateFeatures].sort(), "setiap pelapor punya baris di tab HUD");
});

function fakeDoc() {
  const make = (tag) => ({
    tag, className: "", id: "", textContent: "", hidden: false, attrs: {}, children: [],
    setAttribute(n, v) { this.attrs[n] = String(v); },
    append(...nodes) { this.children.push(...nodes); }
  });
  return { createElement: make };
}
const walk = (node, out = []) => { out.push(node); for (const c of node.children) walk(c, out); return out; };

// --- 3. Reset posisi HUD ------------------------------------------------------------------------------

test("reset posisi: pesan hanya menerima kunci posisi terdaftar (tidak bisa menghapus kunci localStorage lain)", () => {
  const msg = (keys) => ({ type: registry.RESET_HUD_POSITIONS, keys });
  assert.deepEqual(registry.parseResetHudPositions(msg(["ks_hud_pos_ojol", "ks_ojol_config", "ks_hud_pos_ojol", 5])), ["ks_hud_pos_ojol"]);
  assert.deepEqual(registry.parseResetHudPositions(msg([])), []);
  assert.equal(registry.parseResetHudPositions({ type: "KS_GET_RUN_STATES", keys: [] }), null);
  assert.equal(registry.parseResetHudPositions(msg("ks_hud_pos_ojol")), null);
  assert.equal(registry.parseResetHudPositions(null), null);
});

test("reset posisi: responder hanya melayani extension ini dan menjawab jumlah HUD yang dipindah", () => {
  let listener = null;
  const runtime = { id: "ext-1", onMessage: { addListener: (fn) => { listener = fn; }, removeListener: () => { listener = null; } } };
  const calls = [];
  const stop = hudReset.startHudResetResponder(runtime, (keys) => { calls.push(keys); return keys.length; });
  const ask = (msg, sender) => { let res; listener(msg, sender, (r) => { res = r; }); return res; };
  assert.deepEqual(ask({ type: registry.RESET_HUD_POSITIONS, keys: ["ks_tpu_hud_pos", "evil"] }, { id: "ext-1" }), { moved: 1 });
  assert.equal(ask({ type: registry.RESET_HUD_POSITIONS, keys: ["ks_tpu_hud_pos"] }, { id: "other" }), undefined);
  assert.equal(ask({ type: "KS_GET_RUN_STATES" }, { id: "ext-1" }), undefined, "pesan lain dibiarkan untuk listener lain");
  assert.deepEqual(calls, [["ks_tpu_hud_pos"]]);
  stop();
  assert.equal(listener, null);
});

test("reset posisi: memakai jalur reset makeDraggable (sama dengan dobel-klik), juga untuk HUD yang belum tampil", () => {
  const saved = new Map();
  const prev = { window: globalThis.window, localStorage: globalThis.localStorage };
  globalThis.window = { innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {} };
  globalThis.localStorage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v), removeItem: (k) => saved.delete(k) };
  try {
    const handle = { style: {}, addEventListener() {}, removeEventListener() {} };
    const element = { style: { left: "", top: "", right: "16px", bottom: "", transform: "" }, dataset: {}, isConnected: true, offsetWidth: 200, offsetHeight: 100 };
    saved.set("ks_hud_pos_minigame", JSON.stringify({ left: 40, top: 50 }));
    const release = draggable.makeDraggable(element, { handle, storageKey: "ks_hud_pos_minigame" });
    assert.equal(element.style.left, "40px", "posisi tersimpan dipulihkan");

    assert.equal(draggable.resetHudPositions(["ks_hud_pos_minigame"]), 1);
    assert.deepEqual([element.style.left, element.style.right], ["", "16px"], "kembali ke posisi bawaan");
    assert.equal(saved.has("ks_hud_pos_minigame"), false);

    saved.set("ks_tpu_hud_pos", "{}");
    assert.equal(draggable.resetHudPositions(["ks_tpu_hud_pos"]), 0, "HUD belum terpasang: hanya kunci dihapus");
    assert.equal(saved.has("ks_tpu_hud_pos"), false);

    element.isConnected = false;
    assert.equal(draggable.resetHudPositions(["ks_hud_pos_minigame"]), 0, "elemen lama (SPA) tidak dihitung");
    release();
    element.isConnected = true;
    assert.equal(draggable.resetHudPositions(["ks_hud_pos_minigame"]), 0, "dilepas lifecycle → tidak terdaftar");
  } finally {
    globalThis.window = prev.window;
    globalThis.localStorage = prev.localStorage;
  }
});

// --- 4. Home: status harian yang bisa ditindaklanjuti -------------------------------------------------

test("home: yang perlu perhatian di atas, lalu yang masih bisa dikerjakan; urutan lain stabil", () => {
  assert.deepEqual(today.orderStatusItems({}), ["berburu", "mutiara", "mancing", "tpu", "ojol", "kebutuhan", "kerja"]);
  assert.deepEqual(today.orderStatusItems({ berburu: "empty", mutiara: "ok", mancing: "empty", tpu: "ok", ojol: "warn", kebutuhan: "ok", kerja: "empty" }),
    ["ojol", "mutiara", "tpu", "kebutuhan", "berburu", "mancing", "kerja"]);
});

// --- 5. Progressive disclosure di HUD ------------------------------------------------------------------

/** Isi <details> pertama yang summary-nya `label` (rendered HTML, bukan teks sumber). */
const disclosure = (html, label) => {
  const start = html.indexOf(`<summary>${label}</summary>`);
  assert.ok(start >= 0, `tidak ada lipatan ${label}`);
  const open = html.lastIndexOf("<details", start);
  return { open: html.slice(open, start), body: html.slice(start, html.indexOf("</details>", start)) };
};

test("diving: Visual (ESP/Chams) di Advanced, salin log di Diagnostics, keduanya terlipat; kontrol dasar tetap terlihat", () => {
  const html = divingHud.radarHudHtml({ fishHunt: false, fishMode: "all", fishForce: false, antiRugi: false, humanize: true, randomTargets: false, route3D: false, teleport: false });
  const adv = disclosure(html, "Advanced");
  const diag = disclosure(html, "Diagnostics");
  assert.doesNotMatch(adv.open, /\sopen[\s>]/);
  assert.doesNotMatch(diag.open, /\sopen[\s>]/);
  assert.match(adv.body, /id="ks-fish-chams3d"/);
  assert.match(adv.body, /id="ks-route-3d-check"/);
  assert.match(diag.body, /id="ks-copy-log-btn"/);
  assert.doesNotMatch(adv.body + diag.body, /id="ks-auto-open-check"|id="ks-swim-speed-1"|id="ks-radar-autopilot-btn"/);
});

test("mancing: setelan inti & belanja di Advanced (terlipat), batas berhenti & metode jual tetap Basic; log kru di Diagnostics", () => {
  const html = mancingHud.renderMancingHudMarkup("https://lobby.example");
  const adv = disclosure(html, "Advanced");
  assert.doesNotMatch(adv.open, /\sopen[\s>]/);
  for (const id of ["ks-opt-natural", "ks-opt-gulung", "ks-opt-auto-umpan", "ks-opt-auto-upgrade", "ks-opt-smart-tas"]) {
    assert.match(adv.body, new RegExp(`id="${id}"`), id);
  }
  for (const id of ["ks-opt-stop-rule", "ks-opt-sell-method"]) assert.doesNotMatch(adv.body, new RegExp(`id="${id}"`), id);
  assert.match(html, /id="ks-opt-stop-rule"/);
  assert.match(disclosure(html, "Diagnostics").body, /id="ks-crew-log-copy"/);
});

test("kerja: opsi otomasi di lipatan Advanced; Start tetap di luar lipatan", () => {
  const html = kerjaHud.renderKerjaHudHtml({ walkInUi: true, autoUrusan: true, autoKejadian: true, autoBersama: true, autoSesiAbsen: true, stopWhenDone: true, autoWaitSchedule: true, customTargetPoin: "" });
  const adv = disclosure(html, "Advanced");
  assert.match(adv.body, /id="ks-kerja-opt-walk"/);
  assert.doesNotMatch(adv.body, /id="ks-kerja-btn-start"/);
  assert.match(html, /id="ks-kerja-btn-start"/);
});
