import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import { createManifest } from "../src/manifest.ts";
import { readSource, runModule } from "./helpers/bundle.mjs";

const read = (file) => readSource(file);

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
  const source = read("features/mancing/content.js");
  const sleep = { dataset: { state: "idle" }, textContent: "Nonaktif" };
  const reload = { dataset: { state: "idle" }, textContent: "Nonaktif" };
  const indicators = { "ks-mancing-anti-sleep": sleep, "ks-mancing-anti-reload": reload };
  const replies = [];
  const sandbox = {
    document: { getElementById: (id) => indicators[id] },
    chrome: { runtime: { sendMessage: () => new Promise((resolve) => replies.push(resolve)) } }
  };
  vm.runInNewContext(source.slice(source.indexOf("const PROTECTION_LABELS"),
    source.indexOf('window.addEventListener("pagehide"')), sandbox);

  const labels = () => [sleep.textContent, reload.textContent];
  const started = sandbox.syncMancingProtection(true);
  assert.deepEqual(labels(), ["Memeriksa…", "Memeriksa…"]);
  replies.shift()({ antiSleep: false, antiReload: true });
  await started;
  assert.deepEqual(labels(), ["Gagal", "Aktif"]);

  const stopped = sandbox.syncMancingProtection(false);
  assert.deepEqual(labels(), ["Nonaktif", "Nonaktif"]);
  replies.shift()();
  await stopped;

  const pending = sandbox.syncMancingProtection(true);
  const stoppedEarly = sandbox.syncMancingProtection(false);
  replies.shift()({ antiSleep: true, antiReload: true });
  replies.shift()();
  await Promise.all([pending, stoppedEarly]);
  assert.deepEqual(labels(), ["Nonaktif", "Nonaktif"]);
});

test("Auto Mancing cancels a queued cast when the tab becomes hidden", () => {
  const source = read("features/mancing/content.js");
  const events = [];
  const button = {
    getAttribute: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 20, height: 20 }),
    dispatchEvent: (event) => events.push(event.type)
  };
  const timers = [];
  let now = 6000;
  const sandbox = {
    document: { hidden: false, querySelector: () => button },
    window: {},
    isMancingPage: () => true,
    mancingConfig: { autoMancing: true, autoCelup: true, modeNatural: false },
    castPending: null,
    lastCelupTime: 0,
    lastLootClosedTime: 0,
    liveShipData: {},
    performance: { now: () => now },
    setTimeout: (callback) => timers.push(callback),
    humanJitter: (min) => min,
    PointerEvent: class { constructor(type) { this.type = type; } },
    MouseEvent: class { constructor(type) { this.type = type; } }
  };
  vm.runInNewContext(source.slice(source.indexOf("function naturalClick"), source.indexOf("function holdGulung")) +
    source.slice(source.indexOf("function findCelupButton"), source.indexOf("function normalizeUmpanType")), sandbox);

  sandbox.scheduleNaturalCelup();
  sandbox.document.hidden = true;
  timers.shift()();
  sandbox.scheduleNaturalCelup();
  assert.deepEqual(timers, []);
  assert.deepEqual(events, []);

  now += 2000;
  sandbox.document.hidden = false;
  sandbox.scheduleNaturalCelup(true);
  timers.shift()();
  sandbox.document.hidden = true;
  timers.shift()();
  assert.equal(events.at(-1), "pointerup");
  assert.ok(!events.includes("click"));

  now += 2000;
  sandbox.document.hidden = false;
  sandbox.scheduleNaturalCelup();
  timers.shift()();
  timers.shift()();
  assert.equal(events.filter((event) => event === "click").length, 1);
});
