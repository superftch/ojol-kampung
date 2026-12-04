// R6.0 lifecycle: lingkup per-pasang (Lifecycle.child) dan siklus pasang/lepas HUD Mancing lewat navigasi SPA
// (MAN-X04). Content script Mancing dijalankan sungguhan di vm dengan DOM tiruan; yang diukur adalah sumber
// daya yang masih terpasang (listener window, interval, registri posisi) setelah kunjungan berulang.
import test from "node:test";
import assert from "node:assert/strict";
import { createLifecycle } from "../src/shared/lifecycle.ts";
import { runModule } from "./helpers/bundle.mjs";
import { fakeTimers, mancingSandbox } from "./helpers/mancing-sandbox.mjs";

test("lifecycle.child: dispose idempoten, induk tidak menumpuk penutup, timer anak dibatalkan", () => {
  const timers = fakeTimers();
  const parent = createLifecycle(timers);
  const base = parent.size;
  let ran = 0;
  for (let i = 0; i < 20; i++) {
    const view = parent.child();
    view.interval(() => {}, 1000);
    view.timeout(() => { ran++; }, 500);
    view.add(() => {});
    assert.equal(parent.size, base + 1, "satu anak hidup = satu penutup di induk");
    view.dispose();
    view.dispose();
    assert.equal(view.disposed, true);
    assert.equal(parent.size, base, "anak yang dilepas keluar dari induk");
  }
  assert.equal(timers.live.size, 0, "tidak ada interval/timeout yatim");
  assert.equal(ran, 0, "callback basi dari tampilan lama tidak pernah jalan");
});

test("lifecycle.child: induk di-dispose melepas anak; anak dari induk mati langsung mati", () => {
  const timers = fakeTimers();
  const parent = createLifecycle(timers);
  const view = parent.child();
  const closed = [];
  view.add(() => closed.push("view"));
  view.interval(() => {}, 10);
  parent.dispose();
  assert.equal(view.disposed, true);
  assert.deepEqual(closed, ["view"]);
  assert.equal(timers.live.size, 0);
  const late = parent.child();
  assert.equal(late.disposed, true);
  let added = 0;
  late.add(() => { added++; });
  assert.equal(added, 1, "pendaftaran ke lingkup mati langsung dilepas");
});

// --- Mancing di vm -----------------------------------------------------------------------------

const count = (map) => [...map.values()].reduce((n, s) => n + s.size, 0);
const intervals = (timers) => [...timers.live.values()].filter((t) => t.kind === "interval");

function navigate(env, pathname) {
  env.location.pathname = pathname;
  env.sandbox.window.dispatchEvent({ type: "popstate" });
  // Satu tick loop cepat (40 ms) memasang HUD bila berada di /mancing.
  for (const [h, t] of [...env.timers.live]) if (t.kind === "interval" && t.ms === 40) env.timers.fire(h);
}

test("Mancing (MAN-X04): kunjungan SPA berulang tidak menumpuk listener, interval, atau HUD", () => {
  const env = mancingSandbox();
  const stop = runModule("features/mancing/content.ts", env.sandbox).start({ presentation: "legacy" });
  navigate(env, "/mancing");
  assert.ok(env.dom.byId.get("ks-mancing-hud"), "HUD terpasang di /mancing");
  navigate(env, "/");
  assert.equal(env.dom.byId.get("ks-mancing-hud"), undefined, "HUD dilepas di luar /mancing");
  const base = { win: count(env.winListeners), intervals: intervals(env.timers).length, timers: env.timers.live.size };

  for (let i = 0; i < 12; i++) {
    navigate(env, "/mancing");
    assert.ok(env.dom.byId.get("ks-mancing-hud"));
    navigate(env, "/mancing"); // pasang ulang saat masih di rute: idempoten
    navigate(env, "/");
  }
  assert.equal(count(env.winListeners), base.win, "listener window (resize, dsb.) tidak bertambah per kunjungan");
  assert.equal(intervals(env.timers).length, base.intervals, "auto-scan lobby & interval tampilan tidak menumpuk");
  assert.equal(env.timers.live.size, base.timers, "timer tampilan lama tidak tersisa");
  stop?.();
});

test("Mancing: HUD yang dicabut pihak lain dipasang ulang tanpa sumber daya ganda", () => {
  const env = mancingSandbox();
  const stop = runModule("features/mancing/content.ts", env.sandbox).start({ presentation: "legacy" });
  navigate(env, "/mancing");
  const winAfterFirst = count(env.winListeners);
  const intervalsAfterFirst = intervals(env.timers).length;
  env.dom.byId.get("ks-mancing-hud").remove();
  navigate(env, "/mancing");
  assert.ok(env.dom.byId.get("ks-mancing-hud"), "dipasang ulang");
  assert.equal(count(env.winListeners), winAfterFirst);
  assert.equal(intervals(env.timers).length, intervalsAfterFirst);
  stop?.();
});
