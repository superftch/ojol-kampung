import test from "node:test";
import assert from "node:assert/strict";

import { createManifest } from "../src/manifest.ts";
import { runModule } from "./helpers/bundle.mjs";
import { PROTECTION_LABELS, createProtectionSync, protectionIndicatorState } from "../src/features/mancing/protection.ts";
import { createCastScheduler, findCastButton, humanJitter, isCastButtonReady } from "../src/features/mancing/cast.ts";


test("Auto Mancing holds the display awake until the last protected tab stops", async () => {
  const manifest = createManifest("0.0.0");
  assert.ok(manifest.permissions.includes("power"));
  const listeners = {};
  const event = (name) => ({ addListener: (listener) => { listeners[name] = listener; } });
  const storage = {};
  const discardable = new Map([[1, true], [2, false]]);
  let wakeLevel = null;
  const chrome = {
    storage: { session: {
      get: async (key) => structuredClone({ [key]: storage[key] }),
      set: async (entries) => Object.assign(storage, structuredClone(entries))
    } },
    runtime: { onMessage: event("message"), onConnect: event("connect") },
    tabs: {
      get: async (id) => ({ autoDiscardable: discardable.get(id) }),
      update: async (id, options) => {
        assert.ok(discardable.has(id), "must not try to restore a closed tab");
        discardable.set(id, options.autoDiscardable);
        return { autoDiscardable: discardable.get(id) };
      },
      onRemoved: event("removed"),
      onReplaced: event("replaced"),
      onUpdated: event("updated")
    },
    power: {
      requestKeepAwake: (level) => { wakeLevel = level; },
      releaseKeepAwake: () => { wakeLevel = null; }
    }
  };
  const warnings = [];
  const loadWorker = () => runModule("entrypoints/background.ts", { chrome, console: { warn: (message) => warnings.push(message) } });
  const setActive = (id, active) => new Promise((resolve) => {
    assert.equal(listeners.message(
      { type: "ks_mancing_protection", active },
      { tab: { id }, frameId: 0, url: "https://www.kampungsebelah.com/mancing" },
      (status) => resolve(structuredClone(status))
    ), true);
  });

  loadWorker();
  const active = { antiSleep: true, antiReload: true };
  assert.deepEqual(await Promise.all([setActive(1, true), setActive(2, true)]), [active, active]);
  assert.equal(wakeLevel, "display");
  assert.equal(discardable.get(1), false);

  loadWorker();
  await listeners.updated(1, { status: "loading" });
  assert.equal(discardable.get(1), true);
  assert.equal(wakeLevel, "display");

  await setActive(2, false);
  assert.equal(discardable.get(2), false);
  assert.equal(wakeLevel, null);

  assert.deepEqual(await setActive(1, true), active);
  discardable.delete(1);
  await listeners.removed(1);
  assert.equal(wakeLevel, null);

  const updateTab = chrome.tabs.update;
  chrome.tabs.update = async () => { throw new Error("Tab update failed"); };
  assert.deepEqual(await setActive(2, true), { antiSleep: true, antiReload: false });
  assert.equal(wakeLevel, "display");
  chrome.tabs.update = updateTab;
  await setActive(2, false);

  chrome.power.requestKeepAwake = () => { throw new Error("Power API unavailable"); };
  discardable.set(2, true);
  assert.deepEqual(await setActive(2, true), { antiSleep: false, antiReload: true });
  assert.equal(discardable.get(2), false);
  await setActive(2, false);
  assert.equal(discardable.get(2), true);
  assert.equal(warnings.length, 2);
});

test("HUD displays separate outcomes and ignores a response from a stopped session", async () => {
  const sleep = { dataset: { state: "idle" }, textContent: "Nonaktif" };
  const reload = { dataset: { state: "idle" }, textContent: "Nonaktif" };
  const indicators = { "ks-mancing-anti-sleep": sleep, "ks-mancing-anti-reload": reload };
  const replies = [];
  const sent = [];
  const protection = createProtectionSync({
    getElement: (id) => indicators[id] ?? null,
    requestProtection: (active) => { sent.push(active); return new Promise((resolve) => replies.push(resolve)); }
  });

  const labels = () => [sleep.textContent, reload.textContent];
  const started = protection.sync(true);
  assert.deepEqual(labels(), ["Memeriksa…", "Memeriksa…"]);
  assert.equal(sent.at(-1), true);
  replies.shift()({ antiSleep: false, antiReload: true });
  await started;
  assert.deepEqual(labels(), ["Gagal", "Aktif"]);
  assert.equal(sleep.dataset.state, "failed");

  const stopped = protection.sync(false);
  assert.deepEqual(labels(), ["Nonaktif", "Nonaktif"]);
  replies.shift()();
  await stopped;

  const pending = protection.sync(true);
  const stoppedEarly = protection.sync(false);
  replies.shift()({ antiSleep: true, antiReload: true });
  replies.shift()();
  await Promise.all([pending, stoppedEarly]);
  assert.deepEqual(labels(), ["Nonaktif", "Nonaktif"]);

  // Permintaan yang sama berturut-turut tidak mengirim pesan ulang.
  const before = sent.length;
  await protection.sync(false);
  assert.equal(sent.length, before);
});

test("protection: extension tak terjangkau dianggap gagal, bukan crash", async () => {
  const el = { dataset: {}, textContent: "" };
  const warnings = [];
  const protection = createProtectionSync({
    getElement: () => el,
    requestProtection: () => Promise.reject(new Error("Extension context invalidated")),
    warn: (message) => warnings.push(message)
  });
  await protection.sync(true);
  assert.equal(el.textContent, PROTECTION_LABELS.failed);
  assert.equal(warnings.length, 1);
  assert.equal(protectionIndicatorState(true, undefined), "pending");
  assert.equal(protectionIndicatorState(false, undefined), "idle");
});

test("Auto Mancing cancels a queued cast when the tab becomes hidden", () => {
  const events = [];
  const button = {
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 20 }),
    dispatchEvent: (event) => events.push(event.type)
  };
  const timers = [];
  let now = 6000;
  let hidden = false;
  // naturalClick membuat PointerEvent/MouseEvent dengan view: window (DOM tidak ada di Node).
  const restore = stubGlobals({
    window: {},
    PointerEvent: class { constructor(type) { this.type = type; } },
    MouseEvent: class { constructor(type) { this.type = type; } }
  });
  try {
    const cast = createCastScheduler({
      canAutoCast: () => !hidden,
      modeNatural: () => false,
      findButton: () => button,
      inLootCooldown: () => false,
      now: () => now,
      jitter: (min) => min,
      schedule: (callback) => timers.push(callback)
    });

    cast.schedule();
    assert.equal(cast.isPending(), true);
    hidden = true;
    timers.shift()();
    assert.equal(cast.isPending(), false, "lemparan dibatalkan saat tab tersembunyi");
    cast.schedule();
    assert.deepEqual(timers, []);
    assert.deepEqual(events, []);

    now += 2000;
    hidden = false;
    cast.schedule(true);
    timers.shift()();
    hidden = true;
    timers.shift()();
    assert.equal(events.at(-1), "pointerup");
    assert.ok(!events.includes("click"));

    now += 2000;
    hidden = false;
    cast.schedule();
    timers.shift()();
    timers.shift()();
    assert.equal(events.filter((event) => event === "click").length, 1);
    assert.equal(cast.lastCastAt(), now);
    assert.equal(cast.isPending(), true, "masih antre sampai jeda 800 ms selesai");
    timers.shift()();
    assert.equal(cast.isPending(), false);

    // cancel() membuat klik yang sudah terjadwal tidak terkirim.
    now += 2000;
    cast.schedule();
    cast.cancel();
    timers.shift()();
    assert.deepEqual(timers, []);
    assert.equal(events.filter((event) => event === "click").length, 1);
  } finally {
    restore();
  }
});

test("cast: tombol Celup/Lempar dicari lewat testid lalu teks, tanpa tombol HUD sendiri", () => {
  const btn = (text, inHud = false) => ({ textContent: text, closest: (sel) => (inHud && sel === "#ks-mancing-hud" ? {} : null) });
  const hudCelup = btn("Celup", true);
  const gameCelup = btn(" Celup ");
  const lempar = btn("Lempar kail");
  const scope = { querySelectorAll: () => [hudCelup, gameCelup, lempar] };
  const root = { querySelector: (sel) => (sel === '[data-testid="pancing"]' ? scope : null) };
  assert.equal(findCastButton("celup", root), gameCelup);
  assert.equal(findCastButton("lempar", root), lempar);
  const official = { id: "resmi" };
  assert.equal(findCastButton("celup", { querySelector: (sel) => (sel === '[data-testid="pancing-celup"]' ? official : null) }), official);

  assert.equal(isCastButtonReady(null), false);
  assert.equal(isCastButtonReady({ disabled: true, getAttribute: () => null }), false);
  assert.equal(isCastButtonReady({ disabled: false, getAttribute: () => "true" }), false, "aria-busy");
  assert.equal(isCastButtonReady({ disabled: false, getAttribute: () => null }), true);
  assert.equal(humanJitter(10, 20, () => 0), 10);
  assert.equal(humanJitter(10, 20, () => 0.9999), 20);
});

function stubGlobals(values) {
  const previous = Object.fromEntries(Object.keys(values).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, v] of Object.entries(values)) Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  return () => {
    for (const [k, d] of Object.entries(previous)) {
      if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
    }
  };
}
