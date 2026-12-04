// R1 (docs/UX-GUIDELINES.md §3, §5): arsitektur informasi popup & HUD. Diuji lewat fungsi yang
// diekspor dengan DOM/chrome palsu yang disuntikkan, tanpa membaca teks sumber.
import test from "node:test";
import assert from "node:assert/strict";

const popup = await import("../src/entrypoints/popup/popup.ts");
const registry = await import("../src/shared/hud-registry.ts");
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

function popupFixture(saved) {
  const els = new Map();
  const byId = (id) => {
    if (!els.has(id)) els.set(id, fakeEl(id));
    return els.get(id);
  };
  const store = new Map(saved === undefined ? [] : [[popup.POPUP_TAB_STORAGE_KEY, saved]]);
  const selected = [];
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  const switchTab = popup.bindPopupTabs({ byId, storage, onSelect: (t) => selected.push(t) });
  const visible = () => popup.POPUP_TABS.filter((t) => byId(`popup-panel-${t}`).hidden === false);
  return { byId, store, selected, switchTab, visible };
}

// --- 1. Navigasi popup: Home / HUD / Settings -------------------------------------------------------

test("popup: tiga tab Home/HUD/Settings; nilai tersimpan lama (quick, panels) tetap dipulihkan", () => {
  assert.deepEqual([...popup.POPUP_TABS], ["quick", "panels", "settings"]);
  assert.deepEqual(popupFixture("quick").visible(), ["quick"], "quick = Home");
  assert.deepEqual(popupFixture("panels").visible(), ["panels"], "panels = HUD");
  assert.deepEqual(popupFixture("settings").visible(), ["settings"]);
  assert.deepEqual(popupFixture("rusak").visible(), ["quick"], "nilai tidak dikenal jatuh ke Home");
  assert.deepEqual(popupFixture(undefined).visible(), ["quick"]);
});

test("popup: Settings dapat dicapai lewat keyboard, disimpan, dan memicu onSelect", () => {
  const f = popupFixture("panels");
  f.byId("popup-tab-panels").key("ArrowRight");
  assert.deepEqual(f.visible(), ["settings"]);
  assert.equal(f.store.get(popup.POPUP_TAB_STORAGE_KEY), "settings");
  assert.equal(f.byId("popup-tab-settings").tabIndex, 0);
  assert.equal(f.byId("popup-tab-panels").tabIndex, -1);
  f.byId("popup-tab-settings").key("ArrowRight");
  assert.deepEqual(f.visible(), ["quick"], "wrap ke Home");
  assert.deepEqual(f.selected, ["panels", "settings", "quick"], "tab HUD yang dipilih bisa menyegarkan status");
});

// --- 2. Registri panel HUD ---------------------------------------------------------------------------

test("registri HUD: kunci posisi sama dengan kunci makeDraggable fitur; persisten vs kontekstual", async () => {
  const keyOf = async (path, name) => (await import(path))[name];
  const expected = {
    ojol: [await keyOf("../src/features/ojol/hud.ts", "OJOL_HUD_POS_KEY")],
    kerja: [kerjaHud.HUD_POS_STORAGE_KEY],
    kebutuhan: [await keyOf("../src/features/kebutuhan/hud.ts", "HUD_POS_STORAGE_KEY")],
    minigame: [await keyOf("../src/features/minigame/hud.ts", "HUD_POS_STORAGE_KEY")],
    airsoft: [await keyOf("../src/features/airsoft/hud.ts", "HUD_POS_STORAGE_KEY")],
    mancing: [mancingHud.MANCING_HUD_POS_KEY],
    diving: [divingHud.DIVING_RADAR_POS_KEY, divingHud.DIVING_COMPASS_POS_KEY],
    berburu: [await keyOf("../src/features/berburu/content.ts", "HUD_POS_KEY")],
    tpu: [await keyOf("../src/features/tpu/hud.ts", "HUD_POS_STORAGE_KEY")],
    futsal: [await keyOf("../src/features/futsal/hud.ts", "HUD_POS_STORAGE_KEY")]
  };
  assert.deepEqual(Object.fromEntries(registry.HUD_PANELS.map((p) => [p.id, [...p.posKeys]])), expected);

  const persistent = registry.HUD_PANELS.filter((p) => p.kind === "persistent").map((p) => p.id);
  assert.deepEqual(persistent, ["ojol", "kerja", "kebutuhan", "minigame", "airsoft"]);
  for (const p of registry.HUD_PANELS) {
    if (p.kind === "contextual") {
      assert.equal(p.visibilityKey, undefined, `${p.id}: panel kontekstual tanpa toggle visibilitas`);
      assert.equal(p.runFeature, undefined, `${p.id}: tanpa status eksekusi rekaan`);
    } else {
      assert.ok(p.visibilityKey, `${p.id}: panel persisten punya kunci visibilitas`);
    }
  }
  assert.equal(registry.HUD_PANELS.find((p) => p.id === "airsoft").runFeature, undefined, "Airsoft tidak punya run otomasi");
});

test("popup: switch visibilitas memakai kunci storage lama; Airsoft tetap tampil bawaan", () => {
  const byId = Object.fromEntries(popup.POPUP_SWITCHES.map((s) => [s.id, s]));
  assert.deepEqual(byId["btn-toggle-presence"], { id: "btn-toggle-presence", key: "ks_presence_toa_enabled", defaultOn: true, on: "Enabled", off: "Disabled" });
  assert.equal(byId["btn-toggle-ojol-hud"].key, "ks_ojol_hud_visible");
  assert.equal(byId["btn-toggle-kerja-hud"].key, "ks_kerja_hud_visible");
  assert.equal(byId["btn-toggle-kebutuhan-hud"].key, "ks_kebutuhan_hud_visible");
  assert.equal(byId["btn-toggle-minigame-hud"].key, "ks_minigame_hud_visible");
  assert.deepEqual(byId["btn-toggle-airsoft-hud"], { id: "btn-toggle-airsoft-hud", key: "ks_airsoft_hud_visible", defaultOn: true });
  assert.equal(popup.POPUP_SWITCHES.length, 6);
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

test("tab HUD: baris persisten = switch + status eksekusi + reset; kontekstual = tanpa switch/status, tetap bisa reset", () => {
  const panel = (id) => registry.HUD_PANELS.find((p) => p.id === id);
  const kerja = walk(popup.buildHudPanelRow(fakeDoc(), panel("kerja")));
  const sw = kerja.find((n) => n.attrs.role === "switch");
  assert.equal(sw.id, "btn-toggle-kerja-hud");
  assert.equal(sw.attrs["aria-label"], "Kerja panel");
  assert.equal(sw.attrs["aria-describedby"], "run-state-kerja");
  const run = kerja.find((n) => n.id === "run-state-kerja");
  assert.equal(run.hidden, true, "status tidak diketahui sampai tab game menjawab");
  assert.equal(kerja.find((n) => n.className === "state").textContent, "Hidden");
  const reset = kerja.find((n) => n.attrs["data-reset-panel"]);
  assert.deepEqual([reset.attrs["data-reset-panel"], reset.attrs["aria-label"], reset.attrs.type], ["kerja", "Reset Kerja panel position", "button"]);

  const airsoft = walk(popup.buildHudPanelRow(fakeDoc(), panel("airsoft")));
  assert.equal(airsoft.find((n) => n.attrs.role === "switch").attrs["aria-checked"], "true");
  assert.equal(airsoft.find((n) => n.className === "run"), undefined, "Airsoft: tanpa status eksekusi");

  const diving = walk(popup.buildHudPanelRow(fakeDoc(), panel("diving")));
  assert.equal(diving.find((n) => n.attrs.role === "switch"), undefined, "Diving: tanpa toggle visibilitas");
  assert.equal(diving.find((n) => n.className === "run"), undefined);
  assert.equal(diving.find((n) => n.attrs["data-reset-panel"]).attrs["aria-label"], "Reset Diving panel position");
});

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

test("popup: reset dikirim ke semua tab game; tanpa tab game dinyatakan eksplisit", async () => {
  const sent = [];
  const report = await popup.resetPanelPositions({
    query: async (info) => { assert.deepEqual(info.url, popup.GAME_TAB_URLS); return [{ id: 1 }, { id: 2 }, { id: 3 }]; },
    sendMessage: async (id, msg) => {
      sent.push([id, msg]);
      if (id === 1) throw new Error("Receiving end does not exist");
      return id === 2 ? { moved: 2 } : { moved: 0 };
    }
  }, ["ks_hud_pos_diving_radar", "ks_hud_pos_compass"]);
  assert.deepEqual(report, { reached: 2, moved: 2 });
  assert.deepEqual(sent[0][1], { type: registry.RESET_HUD_POSITIONS, keys: ["ks_hud_pos_diving_radar", "ks_hud_pos_compass"] });
  assert.equal(popup.resetStatusText(report), "Position reset.");
  assert.equal(popup.resetStatusText({ reached: 1, moved: 0 }), "Position reset. It applies the next time the panel appears.");
  const none = await popup.resetPanelPositions({ query: async () => [], sendMessage: async () => ({}) }, ["ks_hud_pos_ojol"]);
  assert.deepEqual(none, { reached: 0, moved: 0 });
  assert.equal(popup.resetStatusText(none), "Open KampungSebelah to reset panel positions.");
});

// --- 4. Home: status harian yang bisa ditindaklanjuti -------------------------------------------------

test("home: yang perlu perhatian di atas, lalu yang masih bisa dikerjakan; urutan lain stabil", () => {
  assert.deepEqual(popup.orderStatusItems({}), ["berburu", "mutiara", "mancing", "tpu", "ojol", "kebutuhan", "kerja"]);
  assert.deepEqual(popup.orderStatusItems({ berburu: "empty", mutiara: "ok", mancing: "empty", tpu: "ok", ojol: "warn", kebutuhan: "ok", kerja: "empty" }),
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
