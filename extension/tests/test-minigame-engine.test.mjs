import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import {
  ALL_MINIGAMES,
  chooseBadmintonHit,
  choosePenaltiKick,
  computeWaitMs,
  parseMinigameConfig,
  parseMinigameOverview,
  selectNextMinigame,
  solveBasketShots,
  solveGymHolds,
  solveLariTaps,
  solveMancingTaps,
  solveRenangTaps
} from "../src/features/minigame/engine.ts";

function triangleWave(period, ms) {
  const i = (Math.max(0, ms) / period) % 1;
  return i < 0.5 ? 2 * i : 2 - 2 * i;
}

test("Auto-Farm Minigame Engine - Unit Tests", async (t) => {
  await t.test("ALL_MINIGAMES includes all 7 coin minigames", () => {
    assert.deepEqual(
      ALL_MINIGAMES,
      ["mancing", "penalti", "badminton", "lari", "renang", "gym", "basket"]
    );
  });

  await t.test("solveMancingTaps hits perfect_ratio (<= 0.4 * windowMs) for all fish", () => {
    const casts = [
      { fish: "wader", windowMs: 900, biteMs: 2000 },
      { fish: "nila", windowMs: 780, biteMs: 3100 },
      { fish: "lele", windowMs: 660, biteMs: 2800 },
      { fish: "gurame", windowMs: 540, biteMs: 4100 },
      { fish: "mas-emas", windowMs: 420, biteMs: 4900 }
    ];
    const taps = solveMancingTaps(casts);
    assert.equal(taps.length, casts.length);
    casts.forEach((c, idx) => {
      assert.ok(taps[idx] >= 0 && taps[idx] <= c.windowMs * 0.4, `Cast ${idx} tap ${taps[idx]} should be <= ${c.windowMs * 0.4}`);
    });
  });

  await t.test("solveLariTaps matches plan.beats within perfect_ms (70ms)", () => {
    const beats = [2000, 2650, 3300, 3950, 4600];
    const taps = solveLariTaps(beats);
    assert.equal(taps.length, beats.length);
    beats.forEach((b, idx) => {
      assert.ok(Math.abs(taps[idx] - b) <= 70);
    });
  });

  await t.test("solveRenangTaps matches plan.strokes {t, k} within perfect_ms (80ms)", () => {
    const strokes = [
      { t: 2000, k: "L" },
      { t: 2680, k: "R" },
      { t: 3360, k: "L" },
      { t: 4040, k: "N" }
    ];
    const taps = solveRenangTaps(strokes);
    assert.equal(taps.length, strokes.length);
    strokes.forEach((s, idx) => {
      assert.equal(taps[idx].k, s.k);
      assert.ok(Math.abs(taps[idx].t - s.t) <= 80);
    });
  });

  await t.test("solveGymHolds hits perfect_ratio zone for all reps", () => {
    const reps = [
      { fill: 1200, center: 0.65, half: 0.1 },
      { fill: 1500, center: 0.80, half: 0.08 }
    ];
    const holds = solveGymHolds(reps);
    assert.equal(holds.length, 2);
    reps.forEach((r, idx) => {
      const ratio = holds[idx] / r.fill;
      assert.ok(Math.abs(ratio - r.center) <= r.half * 0.35);
    });
  });

  await t.test("solveBasketShots achieves swish (aim ~0.5, power ~target)", () => {
    const throwsList = [
      { aimMs: 1000, powerMs: 900, target: 0.52 },
      { aimMs: 1240, powerMs: 1120, target: 0.78 },
      { aimMs: 920, powerMs: 840, target: 0.46 }
    ];
    const shots = solveBasketShots(throwsList);
    assert.equal(shots.length, throwsList.length);
    throwsList.forEach((th, idx) => {
      const aim = triangleWave(th.aimMs, shots[idx].a);
      const power = triangleWave(th.powerMs, shots[idx].p);
      assert.ok(Math.abs(aim - 0.5) <= 0.05, `Aim ${aim} should be within 0.05 of 0.5`);
      assert.ok(Math.abs(power - th.target) <= 0.04, `Power ${power} should be within 0.04 of ${th.target}`);
    });
  });

  await t.test("choosePenaltiKick produces valid corner coordinates and green-zone power", () => {
    for (let i = 0; i < 5; i++) {
      const k = choosePenaltiKick(i);
      assert.ok(k.x >= -1 && k.x <= 1 && Math.abs(k.x) >= 0.7);
      assert.ok(k.y >= 0 && k.y <= 1);
      assert.ok(k.power >= 0.75 && k.power <= 0.94);
    }
  });

  await t.test("chooseBadmintonHit aims opposite to lean with strong power", () => {
    const leans = ["L", "R", "L", "R"];
    const h0 = chooseBadmintonHit(leans, 0);
    const h1 = chooseBadmintonHit(leans, 1);
    assert.ok(h0.x > 0.5, "When opponent leans L, aim right (x > 0.5)");
    assert.ok(h1.x < -0.5, "When opponent leans R, aim left (x < -0.5)");
    assert.ok(h0.power >= 0.75 && h0.power <= 0.95);
  });

  await t.test("computeWaitMs returns realistic non-zero durations", () => {
    assert.ok(computeWaitMs("gym", {}, [800, 900]) >= 2000);
    assert.ok(computeWaitMs("lari", { beats: [2000, 18500] }, []) >= 18000);
    assert.ok(computeWaitMs("renang", { strokes: [{ t: 2000, k: "L" }, { t: 19000, k: "R" }] }, []) >= 19000);
    assert.ok(computeWaitMs("mancing", { casts: [{ biteMs: 3000 }, { biteMs: 4000 }] }, []) >= 7000);
    assert.ok(computeWaitMs("basket", { throws: [{ aimMs: 1000, powerMs: 900 }] }, []) >= 4000);
  });

  await t.test("selectNextMinigame claims unclaimed prize first, respects daily cap, and filters games", () => {
    const withPrize = {
      rewardTodayMilli: 0,
      rewardCapMilli: 3000,
      games: [
        { game: "gym", name: "Angkat beban", projectId: "p1", playsLeft: 3, maxRewardMilli: 1000, prize: { rank: 1, amountMilli: 5000, claimed: false } }
      ]
    };
    const pNext = selectNextMinigame(withPrize, { gym: true });
    assert.equal(pNext.type, "prize");
    assert.equal(pNext.game, "gym");

    const atCap = {
      rewardTodayMilli: 3000,
      rewardCapMilli: 3000,
      games: [
        { game: "basket", name: "Tembakan basket", projectId: "p2", playsLeft: 3, maxRewardMilli: 1000 }
      ]
    };
    assert.equal(selectNextMinigame(atCap, { basket: true }, { stopAtDailyCap: true }).type, "done");
    assert.equal(selectNextMinigame(atCap, { basket: true }, { stopAtDailyCap: false }).type, "play");

    const filtered = {
      rewardTodayMilli: 1000,
      rewardCapMilli: 3000,
      games: [
        { game: "gym", name: "Angkat beban", projectId: "p1", playsLeft: 2, maxRewardMilli: 1000 },
        { game: "lari", name: "Lari 400 m", projectId: "p2", playsLeft: 3, maxRewardMilli: 1000 }
      ]
    };
    const pick = selectNextMinigame(filtered, { gym: false, lari: true });
    assert.equal(pick.type, "play");
    assert.equal(pick.gameInfo.game, "lari");
  });

  await t.test("parseMinigameConfig & parseMinigameOverview memvalidasi data luar dan menolak entri rusak", () => {
    const cfg = parseMinigameConfig({
      enabled: true,
      stopAtDailyCap: false,
      enabledGames: { gym: false, unknownGame: false }
    });
    assert.equal(cfg.enabled, false, "selalu mulai dalam keadaan berhenti");
    assert.equal(cfg.stopAtDailyCap, false);
    assert.equal(cfg.enabledGames.gym, false);
    assert.equal(cfg.enabledGames.lari, true);

    assert.equal(parseMinigameOverview(null), null);
    const ov = parseMinigameOverview({
      rewardTodayMilli: "500",
      rewardCapMilli: 3000,
      games: [
        { game: "gym", name: "Angkat beban", projectId: "p1", playsLeft: 2, playsPerDay: 3, maxRewardMilli: 1000 },
        { game: "invalid_game", projectId: "p2", playsLeft: 1 }
      ]
    });
    assert.equal(ov.rewardTodayMilli, 500);
    assert.equal(ov.games.length, 1);
    assert.equal(ov.games[0].game, "gym");
  });

  await t.test("minigame/content.ts lifecycle: stop() melepas HUD, listener storage, dan listener DOM", () => {
    const storageListeners = new Set();
    const winListeners = new Map();
    const docListeners = new Map();
    const byId = new Map();
    let hudRemoved = false;
    const makeEl = (tag) => {
      const el = {
        tagName: tag.toUpperCase(),
        id: "",
        className: "",
        style: {},
        dataset: {},
        _innerHTML: "",
        children: [],
        set innerHTML(v) {
          this._innerHTML = v;
          for (const m of v.matchAll(/id="([^"]+)"/g)) {
            if (!byId.has(m[1])) byId.set(m[1], makeEl("div"));
          }
        },
        get innerHTML() { return this._innerHTML; },
        setAttribute() {},
        appendChild(child) {
          if (child.id) byId.set(child.id, child);
          this.children.push(child);
        },
        addEventListener() {},
        removeEventListener() {},
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }),
        remove() { hudRemoved = true; byId.delete(this.id); }
      };
      return el;
    };
    const body = makeEl("body");
    const sandbox = {
      console: { log() {}, warn() {} },
      window: {
        innerWidth: 1280,
        innerHeight: 720,
        addEventListener(type, fn) {
          if (!winListeners.has(type)) winListeners.set(type, new Set());
          winListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); }
      },
      document: {
        readyState: "complete",
        body,
        documentElement: { clientWidth: 1280, clientHeight: 720 },
        getElementById: (id) => byId.get(id) ?? null,
        createElement: makeEl,
        addEventListener(type, fn) {
          if (!docListeners.has(type)) docListeners.set(type, new Set());
          docListeners.get(type).add(fn);
        },
        removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); }
      },
      localStorage: { getItem: () => null, setItem() {} },
      chrome: {
        storage: {
          local: { get(_k, cb) { cb?.({ ks_minigame_hud_visible: false }); }, set() {} },
          onChanged: {
            addListener(fn) { storageListeners.add(fn); },
            removeListener(fn) { storageListeners.delete(fn); }
          }
        }
      },
      setTimeout,
      clearTimeout,
      fetch: async () => ({ ok: true, status: 200, json: async () => ({ games: [] }) })
    };
    sandbox.globalThis = sandbox;
    const ns = runModule("features/minigame/content.ts", sandbox);
    const stop = ns.start({ presentation: "legacy" });
    assert.ok(byId.has("ks-minigame-hud"), "HUD terpasang");
    assert.equal(storageListeners.size, 1, "listener storage terpasang");
    stop();
    assert.equal(hudRemoved, true, "stop() mencabut HUD");
    assert.equal(storageListeners.size, 0, "stop() melepas listener chrome.storage.onChanged");
    assert.equal(winListeners.get("resize")?.size ?? 0, 0, "stop() melepas listener resize draggable");
  });
});

// Penolakan/validasi platform menghentikan auto-farm; tidak ada percobaan ulang otomatis.
function minigameRuntime(respond) {
  let clock = 1_000_000;
  const byId = new Map();
  const posts = [];
  const makeEl = (tag) => {
    const el = {
      tagName: tag.toUpperCase(), id: "", style: {}, dataset: {}, textContent: "", _innerHTML: "",
      set innerHTML(v) {
        this._innerHTML = v;
        for (const m of v.matchAll(/id="([^"]+)"/g)) if (!byId.has(m[1])) byId.set(m[1], makeEl("div"));
      },
      get innerHTML() { return this._innerHTML; },
      setAttribute() {}, appendChild(child) { if (child.id) byId.set(child.id, child); },
      addEventListener() {}, removeEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 200 }),
      remove() { byId.delete(this.id); }
    };
    return el;
  };
  const overview = { rewardTodayMilli: 0, rewardCapMilli: 3000, games: [{ game: "lari", name: "Lari", projectId: "p1", playsLeft: 5, playsPerDay: 5 }] };
  const sandbox = {
    console: { log() {}, warn() {} },
    window: { innerWidth: 1280, innerHeight: 720, addEventListener() {}, removeEventListener() {} },
    document: {
      readyState: "complete", body: makeEl("body"), documentElement: { clientWidth: 1280, clientHeight: 720 },
      getElementById: (id) => byId.get(id) ?? null, createElement: makeEl, addEventListener() {}, removeEventListener() {}
    },
    localStorage: { getItem: () => null, setItem() {} },
    chrome: { storage: { local: { get(_k, cb) { cb?.({}); }, set() {} }, onChanged: { addListener() {}, removeListener() {} } } },
    // Jam palsu: setiap Date.now() maju 250 ms sehingga jeda permainan selesai seketika.
    Date: class extends Date { static now() { clock += 250; return clock; } },
    setTimeout: (fn) => { queueMicrotask(fn); return 1; },
    clearTimeout() {},
    fetch: async (_url, opts) => {
      if (!opts || opts.method !== "POST") return { ok: true, status: 200, json: async () => overview };
      const body = JSON.parse(opts.body);
      posts.push(body.action);
      const [status, data] = respond(body.action, posts.length);
      return { ok: status < 400, status, json: async () => data };
    }
  };
  sandbox.globalThis = sandbox;
  const stop = runModule("features/minigame/content.ts", sandbox).start({ presentation: "legacy" });
  return { byId, posts, stop };
}

const settle = async () => { for (let i = 0; i < 200; i++) await new Promise((r) => setImmediate(r)); };

test("minigame: HTTP 428/429/403 dari server menghentikan auto-farm tanpa mencoba ulang", async () => {
  for (const status of [428, 429, 403]) {
    const rt = minigameRuntime(() => [status, { message: "ditahan" }]);
    rt.byId.get("ks-mg-btn-start").onclick();
    await settle();
    assert.deepEqual(rt.posts, ["start"], `HTTP ${status}: hanya satu permintaan, tidak dicoba ulang`);
    assert.match(rt.byId.get("ks-mg-log-list")?.innerHTML ?? "", /Stopped: the server (refused|rejected)/);
    rt.stop();
  }
});

test("minigame: hasil yang ditolak validasi server (invalid) menghentikan auto-farm", async () => {
  const rt = minigameRuntime((action) => action === "start"
    ? [200, { playId: "x", plan: { beats: [1000] } }]
    : [200, { detail: { invalid: true } }]);
  rt.byId.get("ks-mg-btn-start").onclick();
  await settle();
  assert.deepEqual(rt.posts, ["start", "finish"], "tidak memulai permainan berikutnya setelah ditolak");
  rt.stop();
});

test("minigame: isPlatformHalt hanya untuk status penolakan/verifikasi/laju", async () => {
  const { isPlatformHalt } = await import("../src/features/minigame/engine.ts");
  for (const s of [401, 403, 428, 429]) assert.equal(isPlatformHalt(s), true, String(s));
  for (const s of [200, 400, 404, 500, 503]) assert.equal(isPlatformHalt(s), false, String(s));
});
