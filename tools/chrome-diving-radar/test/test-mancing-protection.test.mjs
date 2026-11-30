import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("Auto Mancing holds the display awake until the last protected tab stops", async () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.ok(manifest.permissions.includes("power"));
  const worker = read(manifest.background.service_worker);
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
    runtime: { onMessage: event("message") },
    tabs: {
      get: async (id) => ({ autoDiscardable: discardable.get(id) }),
      update: async (id, options) => {
        assert.ok(discardable.has(id), "must not try to restore a closed tab");
        discardable.set(id, options.autoDiscardable);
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
  const loadWorker = () => vm.runInNewContext(worker, { chrome, console });
  const setActive = (id, active) => new Promise((resolve) => {
    assert.equal(listeners.message(
      { type: "ks_mancing_protection", active },
      { tab: { id }, frameId: 0, url: "https://www.kampungsebelah.com/mancing" },
      resolve
    ), true);
  });

  loadWorker();
  assert.deepEqual(await Promise.all([setActive(1, true), setActive(2, true)]), [true, true]);
  assert.equal(wakeLevel, "display");
  assert.equal(discardable.get(1), false);

  loadWorker();
  await listeners.updated(1, { status: "loading" });
  assert.equal(discardable.get(1), true);
  assert.equal(wakeLevel, "display");

  assert.equal(await setActive(2, false), true);
  assert.equal(discardable.get(2), false);
  assert.equal(wakeLevel, null);

  assert.equal(await setActive(1, true), true);
  discardable.delete(1);
  await listeners.removed(1);
  assert.equal(wakeLevel, null);
});

test("Auto Mancing cancels a queued cast when the tab becomes hidden", () => {
  const source = read("mancing.js");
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
