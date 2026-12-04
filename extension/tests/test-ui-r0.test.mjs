// R0 (docs/UX-GUIDELINES.md §5): perilaku & aksesibilitas. Diuji lewat fungsi yang diekspor dengan
// DOM/chrome palsu yang disuntikkan, tanpa membaca teks sumber.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { buildSync } from "esbuild";
import { esbuildOptions } from "../scripts/build.ts";
import { runModule, src } from "./helpers/bundle.mjs";

const tabs = await import("../src/shared/tabs.ts");
const divingHud = await import("../src/features/diving/hud.ts");
const armed = await import("../src/shared/armed-confirm.ts");
const kulkasPanel = await import("../src/features/mancing/kulkas-panel.ts");
const ojolHud = await import("../src/features/ojol/hud.ts");
const buildInfo = await import("../src/shared/build-info.ts");
const runState = await import("../src/shared/run-state.ts");
const hudShell = await import("../src/shared/hud-shell.ts");

// --- Elemen palsu -------------------------------------------------------------------------------

function fakeEl(id) {
  const listeners = {};
  return {
    id, tabIndex: 0, hidden: false, onclick: null, textContent: "", title: "", dataset: {}, attrs: {}, focused: 0,
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) { return this.attrs[name] ?? null; },
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn); },
    focus() { this.focused++; },
    listenerCount(type) { return (listeners[type] ?? []).length; },
    key(key) {
      const ev = { key, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; } };
      for (const fn of listeners.keydown ?? []) fn(ev);
      return ev;
    }
  };
}

// --- 1. Navigasi keyboard tab -------------------------------------------------------------------

test("tabs: tabIndexForKey memetakan ←/→/Home/End dengan wrap, tombol lain null", () => {
  assert.equal(tabs.tabIndexForKey("ArrowRight", 0, 3), 1);
  assert.equal(tabs.tabIndexForKey("ArrowRight", 2, 3), 0);
  assert.equal(tabs.tabIndexForKey("ArrowLeft", 0, 3), 2);
  assert.equal(tabs.tabIndexForKey("Home", 2, 3), 0);
  assert.equal(tabs.tabIndexForKey("End", 0, 3), 2);
  assert.equal(tabs.tabIndexForKey("Enter", 0, 3), null);
  assert.equal(tabs.tabIndexForKey("ArrowRight", 0, 0), null);
});

test("tabs: bindTabKeyboard memilih & memfokus tab tujuan, menahan event dari game, dan bisa dilepas", () => {
  const ids = ["a", "b", "c"];
  const els = Object.fromEntries(ids.map((id) => [id, fakeEl(id)]));
  const selected = [];
  const release = tabs.bindTabKeyboard({ ids, tab: (id) => els[id], panelId: (id) => `panel-${id}`, select: (id) => selected.push(id) });
  assert.equal(els.b.attrs["aria-controls"], "panel-b");

  const ev = els.a.key("ArrowLeft");
  assert.deepEqual(selected, ["c"]);
  assert.equal(els.c.focused, 1);
  assert.ok(ev.prevented && ev.stopped, "panah tidak diteruskan ke game (diving memakai panah untuk berenang)");

  const other = els.a.key("a");
  assert.equal(other.prevented, false);
  assert.deepEqual(selected, ["c"]);

  release();
  assert.equal(els.a.listenerCount("keydown"), 0);
});

test("tabs: applyTabSelection = roving tabindex + aria-selected", () => {
  const els = { a: fakeEl("a"), b: fakeEl("b") };
  tabs.applyTabSelection(["a", "b"], "b", (id) => els[id]);
  assert.deepEqual([els.a.tabIndex, els.a.attrs["aria-selected"]], [-1, "false"]);
  assert.deepEqual([els.b.tabIndex, els.b.attrs["aria-selected"]], [0, "true"]);
});

test("diving: setiap tab menunjuk panelnya (aria-controls) dan panel ber-role tabpanel", () => {
  const html = divingHud.radarHudHtml({ fishHunt: true, fishMode: "all", fishForce: false, antiRugi: false, humanize: true, randomTargets: false, route3D: false, teleport: false });
  const tabTags = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
  assert.equal(tabTags.length, 5);
  for (const tag of tabTags) {
    const panel = tag.match(/aria-controls="([^"]+)"/)?.[1];
    const tabId = tag.match(/id="([^"]+)"/)?.[1];
    assert.ok(panel, tag);
    const panelTag = html.match(new RegExp(`<div id="${panel}"[^>]*>`))?.[0] ?? "";
    assert.match(panelTag, /role="tabpanel"/);
    assert.match(panelTag, new RegExp(`aria-labelledby="${tabId}"`));
  }
});

// --- 2. Konfirmasi aksi massal ------------------------------------------------------------------

test("armed-confirm: tekan kedua dalam jendela mengonfirmasi; kedaluwarsa & kunci berbeda mempersenjatai ulang", () => {
  let now = 0;
  const c = armed.createArmedConfirm(() => now, 4000);
  assert.equal(c.press("jual:3"), "armed");
  now = 100;
  assert.equal(c.press("jual:3"), "ignored", "klik ganda cepat tidak langsung mengonfirmasi");
  assert.equal(c.armedKey(), "jual:3", "tetap armed setelah tekan yang diabaikan");
  now = 3999;
  assert.equal(c.press("jual:3"), "confirmed");
  assert.equal(c.armedKey(), null);

  assert.equal(c.press("jual:3"), "armed");
  now += 4001;
  assert.equal(c.armedKey(), null, "kedaluwarsa");
  assert.equal(c.press("jual:3"), "armed", "setelah kedaluwarsa harus dipersenjatai lagi");
  assert.equal(c.press("jual:4"), "armed", "isi berubah = konfirmasi ulang");
  now += armed.ARMED_CONFIRM_MIN_MS;
  assert.equal(c.press("jual:4"), "confirmed");
});

function ikanFixture(inventory) {
  const ids = ["ks-ikan-summary", "ks-ikan-action-status", "ks-tas-title", "ks-tas-list", "ks-tas-select-all", "ks-tas-sell-sel",
    "ks-tas-sell-all", "ks-tas-eat-sel", "ks-tas-eat-all", "ks-tas-to-kulkas", "ks-kulkas-badge", "ks-kulkas-list",
    "ks-kulkas-take-sel", "ks-kulkas-take-all", "ks-kulkas-trash", "ks-bag-ikan-row", "ks-bag-ikan-label",
    "ks-bag-sell-ikan", "ks-ikan-refresh", "ks-panel-ikan"];
  const els = Object.fromEntries(ids.map((id) => [id, { ...fakeEl(id), innerHTML: "", disabled: false, scrollTop: 0, style: {} }]));
  els["ks-tas-sell-all"].textContent = "💰 Sell all";
  els["ks-tas-eat-all"].textContent = "🔥 Eat all";
  let now = 1000;
  const timers = [];
  const calls = [];
  const state = { selectedTasIds: new Set(), selectedKulkasBahans: new Set(), isi: [], busy: false };
  kulkasPanel.bindIkanPanel({ getElementById: (id) => els[id] ?? null }, {
    state, profile: {}, inventory: () => inventory,
    render() {}, refresh() {},
    runTasBatchAction: (pilihan, items) => calls.push([pilihan, items.length]),
    moveTasToKulkas: () => calls.push(["kulkas"]),
    runKulkasAction: (aksi) => calls.push([aksi]),
    sellDailyBagIkan() {},
    now: () => now,
    schedule: (fn, ms) => timers.push({ fn, at: now + ms })
  });
  const advance = (ms) => {
    now += ms;
    for (const t of timers.splice(0)) (t.at <= now ? t.fn() : timers.push(t));
  };
  return { els, calls, advance, state };
}

const fish = (n) => Array.from({ length: n }, (_, i) => ({ lemparId: `f${i}`, nama: "Tuna", hargaMilli: 1000 }));

test("mancing ikan: Sell all butuh dua tekanan; tekan pertama menampilkan konsekuensi tanpa menjual", () => {
  const { els, calls, advance } = ikanFixture(fish(3));
  const btn = els["ks-tas-sell-all"];
  btn.onclick();
  assert.deepEqual(calls, [], "tekan pertama tidak menjual");
  assert.equal(btn.dataset.armed, "true");
  assert.equal(btn.textContent, "Confirm: sell 3 fish");
  advance(armed.ARMED_CONFIRM_MIN_MS);
  btn.onclick();
  assert.deepEqual(calls, [["jual", 3]]);
  assert.equal(btn.dataset.armed, "false");
  assert.equal(btn.textContent, "💰 Sell all", "label dipulihkan setelah konfirmasi");
});

test("mancing ikan: konfirmasi kedaluwarsa memulihkan label dan tidak menjual", () => {
  const { els, calls, advance } = ikanFixture(fish(2));
  const btn = els["ks-tas-sell-all"];
  btn.onclick();
  advance(armed.ARMED_CONFIRM_WINDOW_MS + 100);
  assert.equal(btn.textContent, "💰 Sell all");
  assert.equal(btn.dataset.armed, "false");
  btn.onclick();
  assert.deepEqual(calls, [], "tekan setelah kedaluwarsa hanya mempersenjatai ulang");
});

test("mancing ikan: Eat all dikonfirmasi terpisah; mempersenjatai satu tombol melepas yang lain", () => {
  const { els, calls, advance } = ikanFixture(fish(4));
  els["ks-tas-sell-all"].onclick();
  advance(armed.ARMED_CONFIRM_MIN_MS);
  els["ks-tas-eat-all"].onclick();
  assert.equal(els["ks-tas-sell-all"].dataset.armed, "false");
  assert.equal(els["ks-tas-sell-all"].textContent, "💰 Sell all");
  assert.equal(els["ks-tas-eat-all"].textContent, "Confirm: eat 4 fish");
  advance(armed.ARMED_CONFIRM_MIN_MS);
  els["ks-tas-sell-all"].onclick();
  assert.deepEqual(calls, [], "Sell all dipersenjatai ulang, bukan dikonfirmasi oleh tekanan Makan");
  els["ks-tas-eat-all"].onclick();
  advance(armed.ARMED_CONFIRM_MIN_MS);
  els["ks-tas-eat-all"].onclick();
  assert.deepEqual(calls, [["makan", 4]]);
});

test("mancing ikan: aksi tanpa konfirmasi tetap satu klik (Dipilih, Kulkas, Buang basi); Tas kosong tetap no-op", () => {
  const { els, calls, state } = ikanFixture(fish(2));
  state.selectedTasIds.add("f0");
  els["ks-tas-sell-sel"].onclick();
  els["ks-tas-to-kulkas"].onclick();
  els["ks-kulkas-trash"].onclick();
  assert.deepEqual(calls, [["jual", 1], ["kulkas"], ["buang"]]);

  const empty = ikanFixture([]);
  empty.els["ks-tas-sell-all"].onclick();
  assert.deepEqual(empty.calls, [["jual", 0]], "perilaku lama dipertahankan (store menolak daftar kosong)");
  assert.equal(empty.els["ks-tas-sell-all"].dataset.armed, undefined);
});

test("mancing ikan: klik ganda cepat tidak menjual; tekan saat toko sibuk diabaikan; isi Tas berubah memaksa konfirmasi ulang", () => {
  const inv = fish(3);
  const { els, calls, advance, state } = ikanFixture(inv);
  const btn = els["ks-tas-sell-all"];
  btn.onclick();
  btn.onclick(); // dblclick < ARMED_CONFIRM_MIN_MS
  assert.deepEqual(calls, [], "klik ganda tidak mengonfirmasi");
  assert.equal(btn.dataset.armed, "true", "tetap armed");

  // Ikan baru tertangkap (jumlah berbeda) atau diganti ikan lain (jumlah sama): konfirmasi ulang.
  inv[0] = { lemparId: "baru", nama: "Kakap", hargaMilli: 1 };
  advance(armed.ARMED_CONFIRM_MIN_MS);
  btn.onclick();
  assert.deepEqual(calls, [], "isi berbeda dengan jumlah sama tetap dipersenjatai ulang");
  assert.equal(btn.textContent, "Confirm: sell 3 fish");

  state.busy = true;
  advance(armed.ARMED_CONFIRM_MIN_MS);
  btn.onclick();
  assert.deepEqual(calls, [], "permintaan toko sedang berjalan: tidak ada permintaan ganda");
  state.busy = false;
  btn.onclick();
  assert.deepEqual(calls, [["jual", 3]]);
  btn.onclick();
  assert.deepEqual(calls, [["jual", 3]], "tekan setelah konfirmasi hanya mempersenjatai ulang");
  assert.equal(btn.dataset.armed, "true");
});

test("key-target: tombol dari panel HUD atau kolom ketik bukan kemudi manual; dari game tetap kemudi", async () => {
  const keyTarget = await import("../src/shared/key-target.ts");
  const node = (matches) => ({ closest: (sel) => (sel.split(",").some((s) => matches.includes(s.trim())) ? {} : null) });
  assert.equal(keyTarget.isExtensionUiKeyTarget(node([".ks-hud"])), true, "tab/tombol di HUD");
  assert.equal(keyTarget.isExtensionUiKeyTarget(node(["#ks-mancing-hud"])), true);
  assert.equal(keyTarget.isExtensionUiKeyTarget(node(["input"])), true, "kolom ketik");
  assert.equal(keyTarget.isExtensionUiKeyTarget(node([])), false, "kanvas/body game");
  assert.equal(keyTarget.isExtensionUiKeyTarget(null), false);
  assert.equal(keyTarget.isExtensionUiKeyTarget(globalThis), false, "window tanpa closest");
});

// --- 3. Tautan Dashboard hanya build dev ---------------------------------------------------------

test("ojol hud: tautan Dashboard localhost tidak dirender kecuali devLinks", () => {
  const release = ojolHud.ojolHudHtml();
  assert.doesNotMatch(release, /ks-ojol-btn-web-dashboard|localhost/);
  assert.match(release, /id="ks-ojol-btn-open-panel" class="ks-hud__wide"/, "tombol Lembar Ojol mengisi baris");
  const dev = ojolHud.ojolHudHtml({ devLinks: true });
  assert.match(dev, /id="ks-ojol-btn-web-dashboard"[^>]*>/);
  assert.match(dev, new RegExp(`href="${ojolHud.OJOL_DEV_DASHBOARD_URL}"`));
});

const evalBuildInfo = (define) => {
  const { outputFiles } = buildSync(esbuildOptions({ entryPoints: [src("shared/build-info.ts")], write: false, globalName: "__bi", logLevel: "silent", ...(define ? { define } : {}) }));
  const ctx = vm.createContext({});
  vm.runInContext(outputFiles[0].text, ctx);
  return ctx.__bi.isDevBuild();
};

test("build-info: build produksi/rilis = bukan dev; hanya define dev yang mengaktifkan; tanpa bundler aman", () => {
  assert.equal(evalBuildInfo(null), false, "opsi esbuild bawaan (dipakai build & --zip)");
  assert.equal(evalBuildInfo({ __EXTENSION_VERSION__: '"x"', __DEV_BUILD__: "true" }), true);
  assert.equal(buildInfo.isDevBuild(), false, "impor langsung (tanpa define) tidak melempar");
  assert.equal(runModule("shared/build-info.ts", {}).isDevBuild(), false);
});

// --- 4. Status eksekusi untuk panel tersembunyi --------------------------------------------------

test("run-state: registri, validasi jawaban tak tepercaya, dan penggabungan antar-tab", () => {
  const reg = runState.createRunStateRegistry();
  reg.report("ojol", "running");
  reg.report("kerja", "paused");
  reg.report("kerja", "ready");
  assert.deepEqual(reg.snapshot(), { ojol: "running", kerja: "ready" });
  reg.clear("kerja");
  assert.deepEqual(reg.snapshot(), { ojol: "running" }, "fitur dihentikan tidak meninggalkan status");

  // R6.0 (XC-01): mesin panel kontekstual juga melapor; fitur & nilai tak dikenal tetap dibuang.
  assert.deepEqual(runState.parseRunStates({ ojol: "running", kerja: "<b>", mancing: "running", tetap: "running", diving: "enabled", __proto__: { x: 1 } }), { ojol: "running", mancing: "running" });
  assert.deepEqual(runState.parseRunStates(null), {});
  assert.deepEqual(runState.parseRunStates("running"), {});

  assert.deepEqual(runState.mergeRunStates([{ ojol: "ready", kerja: "paused" }, { ojol: "running" }, { kerja: "ready" }]),
    { ojol: "running", kerja: "paused" });
});

test("run-state: status dilepas saat lifecycle fitur berakhir (SPA pindah rute / extension dimuat ulang)", () => {
  const reg = runState.createRunStateRegistry();
  const disposers = [];
  const life = { add: (fn) => { disposers.push(fn); return fn; } };
  const report = runState.trackRunState(life, "ojol", reg);
  report("running");
  assert.deepEqual(reg.snapshot(), { ojol: "running" });
  for (const fn of disposers) fn();
  assert.deepEqual(reg.snapshot(), {}, "tidak ada Running basi setelah fitur berhenti");
});

test("run-state: responder hanya menjawab permintaan dari extension ini, dan bisa dilepas", () => {
  let listener = null;
  const runtime = {
    id: "ext-1",
    onMessage: { addListener: (fn) => { listener = fn; }, removeListener: (fn) => { if (listener === fn) listener = null; } }
  };
  const reg = runState.createRunStateRegistry();
  reg.report("minigame", "running");
  const stop = runState.startRunStateResponder(runtime, reg);
  const ask = (msg, sender) => { let res; listener(msg, sender, (r) => { res = r; }); return res; };
  assert.deepEqual(ask({ type: runState.RUN_STATE_REQUEST }, { id: "ext-1" }), { minigame: "running" });
  assert.equal(ask({ type: runState.RUN_STATE_REQUEST }, { id: "other" }), undefined);
  assert.equal(ask({ type: "KS_RESET_HUD_POSITIONS" }, { id: "ext-1" }), undefined, "pesan lain dibiarkan untuk listener lain");
  stop();
  assert.equal(listener, null);
  assert.doesNotThrow(() => runState.startRunStateResponder(undefined)());
});

test("hud-shell: tombol × memberi tahu bahwa otomasi tetap berjalan saat panel disembunyikan", () => {
  const btn = fakeEl("x");
  hudShell.syncHideButton(btn, true);
  assert.equal(btn.attrs["aria-label"], "Hide panel — automation keeps running");
  assert.equal(btn.title, btn.attrs["aria-label"]);
  hudShell.syncHideButton(btn, false);
  assert.equal(btn.attrs["aria-label"], "Hide panel");
  assert.doesNotThrow(() => hudShell.syncHideButton(null, true));
});
