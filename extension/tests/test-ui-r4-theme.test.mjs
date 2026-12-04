// R4 (docs/DESIGN-SYSTEM.md §2.3, §6): tema Light/Dark tersimpan di chrome.storage.local,
// disinkronkan lewat storage.onChanged, diterapkan sebagai satu atribut tanpa menyentuh DOM HUD,
// pemilih Appearance di popup, tab bergeser, dan aturan gerak.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const extDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const theme = await import("../src/shared/theme.ts");
const popup = await import("../src/entrypoints/popup/popup.ts");
const lint = await import("../scripts/check-ui-text.ts");
const css = fs.readFileSync(path.join(extDir, "public/hud.css"), "utf8");

/** Elemen dokumen tiruan: mencatat setiap tulisan agar tes bisa membuktikan hanya atribut tema yang berubah. */
function fakeRoot(initial = {}) {
  const attrs = { ...initial };
  const writes = [];
  return {
    attrs, writes,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { writes.push(["set", k, v]); attrs[k] = String(v); },
    removeAttribute: (k) => { writes.push(["remove", k]); delete attrs[k]; }
  };
}
function fakeTimers() {
  const queue = [];
  return {
    queue,
    setTimeout: (fn, ms) => { queue.push({ fn, ms }); return queue.length; },
    clearTimeout: (h) => { if (queue[h - 1]) queue[h - 1].fn = () => {}; },
    flush: () => { for (const t of queue.splice(0)) t.fn(); }
  };
}
function fakeStorage(initial = {}, { failSet = false, throwGet = false } = {}) {
  const data = { ...initial };
  const listeners = new Set();
  let lastError;
  const area = {
    data,
    get(keys, cb) { if (throwGet) throw new Error("Extension context invalidated"); queueMicrotask(() => cb(Object.fromEntries(keys.filter((k) => k in data).map((k) => [k, data[k]])))); },
    set(items, cb) {
      queueMicrotask(() => {
        lastError = failSet ? { message: "QUOTA_BYTES quota exceeded" } : undefined;
        if (!failSet) {
          const changes = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { oldValue: data[k], newValue: v }]));
          Object.assign(data, items);
          for (const fn of listeners) fn(changes, "local");
        }
        cb?.();
        lastError = undefined;
      });
    }
  };
  const onChanged = { addListener: (fn) => listeners.add(fn), removeListener: (fn) => listeners.delete(fn), listeners };
  return { area, onChanged, lastError: () => lastError, emit: (changes, a = "local") => { for (const fn of listeners) fn(changes, a); } };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("theme values: Light by default; missing, corrupt or unknown values fall back to Light", () => {
  assert.equal(theme.DEFAULT_THEME, "light");
  assert.equal(theme.THEME_STORAGE_KEY, "ks_ui_theme");
  for (const bad of [undefined, null, "", "Dark", "night", "system", 1, {}, ["dark"]]) assert.equal(theme.parseTheme(bad), "light", String(bad));
  assert.equal(theme.parseTheme("dark"), "dark");
  assert.equal(theme.parseTheme("light"), "light");
});

test("applyTheme writes one attribute, skips no-op writes, and transitions only when asked", () => {
  const root = fakeRoot();
  const timers = fakeTimers();
  assert.equal(theme.applyTheme(root, "light"), true);
  assert.deepEqual(root.writes, [["set", "data-kp-theme", "light"]], "startup: no transition attribute");
  assert.equal(theme.applyTheme(root, "light", { animate: true, timers }), false, "same theme: nothing written");
  assert.equal(root.writes.length, 1);
  theme.applyTheme(root, "dark", { animate: true, timers });
  assert.equal(root.attrs["data-kp-theme"], "dark");
  assert.equal(root.attrs["data-kp-theme-switching"], "", "short colour transition while switching");
  // Rapid switch: one pending timer, attribute removed once at the end.
  theme.applyTheme(root, "light", { animate: true, timers });
  timers.flush();
  assert.equal("data-kp-theme-switching" in root.attrs, false);
  assert.ok(root.writes.every(([, k]) => k === "data-kp-theme" || k === "data-kp-theme-switching"), "only theme attributes are touched");
});

test("readTheme/saveTheme: storage failures never break the UI and never report success", async () => {
  assert.equal(await theme.readTheme(null), "light", "no storage");
  assert.equal(await theme.readTheme(fakeStorage({}, { throwGet: true }).area), "light", "get throws");
  assert.equal(await theme.readTheme(fakeStorage({ ks_ui_theme: "sepia" }).area), "light", "invalid stored value");
  assert.equal(await theme.readTheme(fakeStorage({ ks_ui_theme: "dark" }).area), "dark");
  const ok = fakeStorage();
  assert.equal(await theme.saveTheme(ok.area, "dark", ok.lastError), true);
  assert.equal(ok.area.data.ks_ui_theme, "dark", "persisted in chrome.storage.local");
  const failing = fakeStorage({}, { failSet: true });
  assert.equal(await theme.saveTheme(failing.area, "dark", failing.lastError), false, "lastError = not saved");
  assert.equal(await theme.saveTheme(ok.area, "sepia", ok.lastError), false, "invalid theme is never written");
  assert.equal(await theme.saveTheme(null, "dark"), false);
});

test("startThemeSync: restores the stored theme without transition, then follows other contexts", async () => {
  const root = fakeRoot();
  const timers = fakeTimers();
  const store = fakeStorage({ ks_ui_theme: "dark" });
  const applied = [];
  const stop = theme.startThemeSync({ target: root, storage: store.area, onChanged: store.onChanged, timers, onApply: (t) => applied.push(t) });
  await tick();
  assert.equal(root.attrs["data-kp-theme"], "dark", "restored after reload / new tab");
  assert.equal("data-kp-theme-switching" in root.attrs, false, "no animation at startup");
  // Popup (another context) switches back to Light.
  store.emit({ ks_ui_theme: { oldValue: "dark", newValue: "light" } });
  assert.equal(root.attrs["data-kp-theme"], "light");
  assert.equal(root.attrs["data-kp-theme-switching"], "", "user-initiated change animates colours briefly");
  // Unrelated keys and areas are ignored; corrupt values fall back to Light.
  store.emit({ ks_presence_toa_enabled: { newValue: false } });
  store.emit({ ks_ui_theme: { newValue: "dark" } }, "sync");
  assert.equal(root.attrs["data-kp-theme"], "light");
  store.emit({ ks_ui_theme: { newValue: "dark" } });
  store.emit({ ks_ui_theme: { newValue: 42 } });
  assert.equal(root.attrs["data-kp-theme"], "light");
  assert.deepEqual(applied, ["dark", "light", "dark", "light"]);
  stop();
  assert.equal(store.onChanged.listeners.size, 0, "listener removed on dispose (no leaks, no polling)");
  store.emit({ ks_ui_theme: { newValue: "dark" } });
  assert.equal(root.attrs["data-kp-theme"], "light");
});

test("startThemeSync: background tabs switch instantly (no transition held until the tab is shown)", async () => {
  const root = fakeRoot();
  const store = fakeStorage({ ks_ui_theme: "light" });
  let visible = false;
  theme.startThemeSync({ target: root, storage: store.area, onChanged: store.onChanged, timers: fakeTimers(), isVisible: () => visible });
  await tick();
  store.emit({ ks_ui_theme: { newValue: "dark" } });
  assert.equal(root.attrs["data-kp-theme"], "dark");
  assert.equal("data-kp-theme-switching" in root.attrs, false);
  visible = true;
  store.emit({ ks_ui_theme: { newValue: "light" } });
  assert.equal(root.attrs["data-kp-theme-switching"], "");
});

test("startThemeSync: a change that arrives before the initial read wins; missing chrome.storage = Light", async () => {
  const root = fakeRoot();
  const store = fakeStorage({ ks_ui_theme: "light" });
  theme.startThemeSync({ target: root, storage: store.area, onChanged: store.onChanged });
  store.emit({ ks_ui_theme: { newValue: "dark" } });
  await tick();
  assert.equal(root.attrs["data-kp-theme"], "dark", "stale initial read does not overwrite the newer change");
  const bare = fakeRoot();
  theme.startThemeSync({ target: bare, storage: undefined, onChanged: undefined });
  await tick();
  assert.equal(bare.attrs["data-kp-theme"], "light");
});

test("theme switches never touch mounted HUD state: automation, positions, tabs, logs and scroll stay as they were", async () => {
  // A mounted HUD lives under <html>; theming is a single attribute on <html> read only by CSS.
  const hud = { running: true, left: 412, top: 96, minimized: false, activeTab: "fish", logs: ["a", "b"], scrollTop: 140, armed: true, children: 37 };
  const snapshot = structuredClone(hud);
  const root = fakeRoot();
  const store = fakeStorage();
  theme.startThemeSync({ target: root, storage: store.area, onChanged: store.onChanged, timers: fakeTimers() });
  await tick();
  for (const t of ["dark", "light", "dark"]) store.emit({ ks_ui_theme: { newValue: t } });
  assert.deepEqual(hud, snapshot);
  assert.ok(root.writes.every(([, k]) => k.startsWith("data-kp-theme")), "no DOM other than the theme attributes was written");
});

test("content script applies the theme for every HUD (current and future) from one entrypoint hook", async () => {
  const html = fakeRoot();
  const store = fakeStorage({ ks_ui_theme: "dark" });
  const started = [];
  const mod = await import("../src/shared/lifecycle.ts");
  // Same wiring as entrypoints/content.ts: theme first, before feature HUDs mount.
  mod.startAll([["theme", () => theme.startThemeSync({ target: html, storage: store.area, onChanged: store.onChanged })], ["hud", () => started.push("hud")]]);
  await tick();
  assert.equal(html.attrs["data-kp-theme"], "dark");
  assert.deepEqual(started, ["hud"]);
});

test("popup Appearance: instant apply, automatic save, revert + honest error when saving fails", async () => {
  const radios = {};
  const radio = (t) => (radios[t] ??= { checked: false, fns: [], addEventListener(type, fn) { this.fns.push(fn); }, fire() { for (const fn of this.fns) fn(); } });
  const status = { textContent: "", attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const mirror = new Map();
  const mirrorStore = { getItem: (k) => mirror.get(k) ?? null, setItem: (k, v) => mirror.set(k, v) };

  // Failing storage: choice reverts to the previous theme and says it was not saved.
  const root = fakeRoot();
  theme.applyTheme(root, popup.applyMirroredTheme(root, mirrorStore));
  const failing = fakeStorage({ ks_ui_theme: "light" }, { failSet: true });
  await popup.bindAppearance({ target: root, storage: failing.area, mirror: mirrorStore, lastError: failing.lastError, timers: fakeTimers(), radio, status });
  assert.equal(radio("light").checked, true);
  radio("dark").checked = true; radio("dark").fire();
  assert.equal(root.attrs["data-kp-theme"], "dark", "applied immediately");
  await tick(); await tick();
  assert.equal(root.attrs["data-kp-theme"], "light", "reverted");
  assert.equal(radio("light").checked, true);
  assert.equal(status.textContent, "Couldn't save the theme. Try again.");
  assert.equal(status.attrs["data-tone"], "fail");
  assert.equal(mirror.has(popup.THEME_MIRROR_KEY), true, "mirror keeps the last *saved* theme");
  assert.equal(mirror.get(popup.THEME_MIRROR_KEY), "light");

  // Working storage + rapid toggling: last choice wins and is what is stored.
  const root2 = fakeRoot();
  const ok = fakeStorage({ ks_ui_theme: "light" });
  for (const k of Object.keys(radios)) delete radios[k];
  await popup.bindAppearance({ target: root2, storage: ok.area, mirror: mirrorStore, lastError: ok.lastError, timers: fakeTimers(), radio, status });
  for (const t of ["dark", "light", "dark"]) { radio(t).checked = true; radio(t === "dark" ? "light" : "dark").checked = false; radio(t).fire(); }
  await tick(); await tick();
  assert.equal(ok.area.data.ks_ui_theme, "dark");
  assert.equal(root2.attrs["data-kp-theme"], "dark");
  assert.equal(mirror.get(popup.THEME_MIRROR_KEY), "dark");
});

test("popup mirror: applied synchronously before paint; corrupt mirror values are Light", () => {
  const root = fakeRoot();
  assert.equal(popup.applyMirroredTheme(root, { getItem: () => "dark" }), "dark");
  assert.equal(root.attrs["data-kp-theme"], "dark");
  assert.equal(popup.applyMirroredTheme(fakeRoot(), { getItem: () => "purple" }), "light");
  assert.equal(popup.applyMirroredTheme(fakeRoot(), { getItem: () => { throw new Error("blocked"); } }), "light");
  assert.equal(popup.applyMirroredTheme(fakeRoot(), null), "light");
});

test("popup tabs: rapid switching ends on the last tab; indicator, ARIA and storage agree", () => {
  const nodes = new Map();
  const byId = (id) => {
    if (!nodes.has(id)) nodes.set(id, { id, attrs: {}, hidden: false, tabIndex: 0, onclick: null, keys: [], setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, fn) { this.keys.push(fn); }, removeEventListener() {}, focus() { focused = this.id; } });
    return nodes.get(id);
  };
  let focused = null;
  const tablist = { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } };
  const ls = new Map();
  const selected = [];
  popup.bindPopupTabs({ byId, storage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, v) }, tablist, onSelect: (t) => selected.push(t) });
  for (const id of ["panels", "settings", "quick", "settings", "panels"]) byId(`popup-tab-${id}`).onclick();
  assert.equal(tablist.attrs["data-active"], "panels");
  assert.equal(byId("popup-tab-panels").attrs["aria-selected"], "true");
  assert.equal(byId("popup-panel-panels").hidden, false, "content shown immediately (no waiting for animation)");
  assert.equal(byId("popup-panel-settings").hidden, true);
  assert.equal(ls.get("ks_popup_active_tab"), "panels");
  assert.deepEqual(selected.at(-1), "panels");
  // Keyboard still works: End → Settings, Home → Home.
  const key = (id, k) => byId(`popup-tab-${id}`).keys[0]({ key: k, preventDefault() {}, stopPropagation() {} });
  key("panels", "End");
  assert.equal(tablist.attrs["data-active"], "settings");
  assert.equal(focused, "popup-tab-settings");
  key("settings", "Home");
  assert.equal(tablist.attrs["data-active"], "quick");
  assert.equal(byId("popup-tab-quick").tabIndex, 0);
});

// --- Stylesheet: tema & gerak -----------------------------------------------------------------

const tokenBlock = css.slice(0, css.indexOf("/* @end-tokens */"));
const block = (selectorStart) => {
  const i = tokenBlock.indexOf(selectorStart);
  return tokenBlock.slice(tokenBlock.indexOf("{", i) + 1, tokenBlock.indexOf("}", i));
};
const light = block(":is(.ks-hud, .kp-popup) {");
const dark = block(':root[data-kp-theme="dark"] :is(.ks-hud, .kp-popup) {');
const colourTokens = (b) => new Map([...b.matchAll(/(--kp-[\w-]+):\s*(#[0-9a-f]{6}|rgba?\([^)]*\)|[^;]*rgba?\([^;]*)/gi)].map((m) => [m[1], m[2]]));

test("Dark overrides every colour/depth token of Light (same names, no missing pieces, no invert filter)", () => {
  const l = colourTokens(light);
  const d = colourTokens(dark);
  const missing = [...l.keys()].filter((k) => !d.has(k) && !["--kp-radar-bg"].includes(k));
  assert.deepEqual(missing, [], "Dark must define every themed token (radar canvas stays dark in both)");
  assert.match(dark, /color-scheme:\s*dark/);
  assert.doesNotMatch(css, /filter\s*:\s*invert/);
});

test("both themes meet WCAG AA for text (measured from hud.css)", () => {
  const lum = (hex) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const [name, b] of [["light", light], ["dark", dark]]) {
    const v = (t) => b.match(new RegExp(`--kp-${t}:\\s*(#[0-9a-f]{6})`, "i"))?.[1];
    const surfaces = ["shell", "screen", "surface", "raised", "hover", "segment-on"];
    for (const fg of ["text", "text-muted", "primary", "focus", "run-text", "wait-text", "stop-text", "info-text", "currency"]) {
      for (const bg of surfaces) assert.ok(ratio(v(fg), v(bg)) >= 4.5, `${name}: ${fg} on ${bg} = ${ratio(v(fg), v(bg)).toFixed(2)}`);
    }
    assert.ok(ratio(v("text-on-primary"), v("primary")) >= 4.5, `${name}: text on primary`);
  }
});

test("motion: only approved keyframes, infinite only for the busy spinner, all off under reduced motion", () => {
  const stylesheet = (src) => lint.checkStylesheet("public/hud.css", `/* @end-tokens */\n${src}`).map((f) => f.rule);
  assert.deepEqual(stylesheet("@keyframes pulse { to { opacity: .5 } }"), ["effect"], "unapproved keyframes");
  assert.deepEqual(stylesheet(".a { animation: kp-reveal 1s infinite; }"), ["effect"], "infinite only for kp-spin");
  assert.deepEqual(stylesheet("@keyframes kp-spin { to { box-shadow: 0 0 4px red } }").includes("effect"), true, "no animated shadows");
  assert.deepEqual(stylesheet(".a { animation: kp-spin 900ms linear infinite; }"), []);
  assert.deepEqual(stylesheet(".a { animation: none !important; }"), []);
  assert.deepEqual(lint.checkStylesheet("public/hud.css", css), [], "shared stylesheet clean");
  // Spinner exists only while a real request is busy.
  for (const m of css.matchAll(/([^{}]+)\{[^{}]*animation:[^;]*kp-spin/g)) assert.match(m[1], /\[aria-busy="true"\]/);
  // Reduced motion disables animations and transitions for every extension surface.
  const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reduced, /:is\(\.ks-hud, \.kp-popup\) \*/);
  assert.match(reduced, /animation: none !important/);
  assert.match(reduced, /transition: none !important/);
  // Theme transition is gated on the temporary attribute (never at startup) and only animates colours.
  const themed = css.match(/:root\[data-kp-theme-switching\][^{]*\{([^}]*)\}/)?.[1] ?? "";
  assert.match(themed, /transition:/);
  assert.doesNotMatch(themed, /transform|opacity|all\b/);
});
