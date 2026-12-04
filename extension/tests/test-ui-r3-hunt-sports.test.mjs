// R3 (docs/DESIGN-SYSTEM.md §4, UX-GUIDELINES §4.3): Berburu, Airsoft, Futsal tanpa emoji/glyph di
// teks UI, tone status dipilih pemanggil (bukan dari isi teks), dan "Delete history" Airsoft
// memakai armed confirm. Diuji lewat fungsi yang diekspor, tanpa membaca teks sumber.
import test from "node:test";
import assert from "node:assert/strict";

const lint = await import("../scripts/check-ui-text.ts");
const berburuHud = await import("../src/features/berburu/hud.ts");
const berburuEngine = await import("../src/features/berburu/engine.ts");
const airsoftHud = await import("../src/features/airsoft/hud.ts");
const airsoftEngine = await import("../src/features/airsoft/engine.ts");
const futsalHud = await import("../src/features/futsal/hud.ts");
const futsalEngine = await import("../src/features/futsal/engine.ts");
const { ARMED_CONFIRM_MIN_MS, ARMED_CONFIRM_WINDOW_MS } = await import("../src/shared/armed-confirm.ts");

const assertNoGlyphs = (text, label) =>
  assert.deepEqual(lint.checkGlyphs(String(text)), [], `${label}: ${text}`);

/** Semua nilai teks (string, atau hasil fungsi dengan argumen contoh) dalam tabel *_TEXT. */
function textValues(table, sampleArgs) {
  const out = [];
  for (const [key, value] of Object.entries(table)) {
    if (typeof value === "string") out.push([key, value]);
    else if (typeof value === "function") out.push([key, String(value(...sampleArgs))]);
  }
  return out;
}

test("Berburu, Airsoft, Futsal text tables contain no emoji or icon glyphs", () => {
  for (const [key, text] of textValues(berburuHud.BERBURU_TEXT, ["Celeng", 12, "Ahead"])) assertNoGlyphs(text, `BERBURU_TEXT.${key}`);
  for (const [key, text] of Object.entries(berburuHud.TOGGLE_LABELS)) assertNoGlyphs(text, `TOGGLE_LABELS.${key}`);
  for (const preset of Object.values(berburuEngine.HUNTING_PLAN_PRESETS)) assertNoGlyphs(preset.label, `preset ${preset.id}`);
  for (const [key, text] of textValues(airsoftHud.AIRSOFT_TEXT, [3, 2, 1, 60])) assertNoGlyphs(text, `AIRSOFT_TEXT.${key}`);
  for (const [key, text] of textValues(futsalHud.FUTSAL_TEXT, [2, true])) assertNoGlyphs(text, `FUTSAL_TEXT.${key}`);
  for (const rad of [0, Math.PI, Math.PI / 3, -Math.PI / 3]) {
    assertNoGlyphs(berburuEngine.computeRelativeDirection(rad), "berburu direction");
    assertNoGlyphs(airsoftEngine.computeRelativeDirection(rad), "airsoft direction");
  }
  assert.equal(berburuEngine.computeRelativeDirection(-Math.PI / 4), "Right 45°");
  assertNoGlyphs(futsalEngine.computeFutsalDecision(null, 1, {}).actionLabel, "futsal action");
  // Ekonomi satwa: tidak ada lagi field ikon emoji buatan extension.
  for (const s of Object.values(berburuEngine.SATWA_ECONOMY)) assert.equal("icon" in s, false, s.nama);
});

test("Berburu rendered markup: plain labels, shared icons only at presentation", () => {
  const html = berburuHud.hudMarkup(berburuEngine.parseSavedPlan(null), {
    autoHunt: false, autoAim: false, autoShoot: false, autoAmbil: true, esp2d: false, chams3d: false
  });
  assertNoGlyphs(html.replace(/<svg[\s\S]*?<\/svg>/g, ""), "hudMarkup");
  assert.match(html, /id="ks-berburu-alert" class="ks-hud__alert" role="alert" hidden>/);
  const snap = {
    ready: true,
    state: { peluru: 3, suara: 20, sikap: "berdiri", diSemak: true },
    wind: { laju: 2 },
    animals: [{ hidup: true, keadaan: "waspada" }, { hidup: true, keadaan: "seruduk" }]
  };
  const stats = berburuHud.statsHtml(snap);
  assertNoGlyphs(stats, "statsHtml");
  assert.match(stats, /in bushes/);
  assert.match(stats, /1 alert · 1 charging/);
  const rows = berburuHud.animalListHtml([
    { i: 1, jenis: "ayam-hutan", nama: "Ayam hutan", x: 0, z: 0, dist: 4, hidup: false, keadaan: "mati" },
    { i: 2, jenis: "celeng", nama: "Celeng", x: 1, z: 1, dist: 30, hidup: true, los: false, keadaan: "tenang" }
  ]);
  assertNoGlyphs(rows.replace(/<svg[\s\S]*?<\/svg>/g, ""), "animal rows");
  assert.match(rows, /Ready to take/);
  assert.match(rows, /No line of sight/);
  assert.match(rows, /aria-label="Walk to Celeng"[^>]*>\s*<svg[^>]*data-icon="navigation"/);
});

test("Berburu alert: warning icon + escaped text, no pulse needed to convey urgency", () => {
  const html = berburuHud.alertHtml("<b>Celeng</b> is charging (9m). Dodge sideways!");
  assert.match(html, /^<svg[^>]*data-icon="warning"[^>]*aria-hidden="true"/);
  assert.match(html, /<span>&lt;b&gt;Celeng&lt;\/b&gt; is charging \(9m\)\. Dodge sideways!<\/span>$/);
});

test("Berburu auto-hunt decisions carry an explicit tone (not parsed from text)", () => {
  const st = { jatuh: false, ambil: null, peluru: 5, kokang: null, teropong: false };
  const boar = (dist) => ({ i: 4, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: dist, dist, hidup: true, los: true, energiSampai: 0.9, energiKepala: 0.5, keadaan: "seruduk", seruduk: true });
  assert.equal(berburuEngine.decideAutoHuntAction({ ready: false }).tone, "wait");
  assert.equal(berburuEngine.decideAutoHuntAction({ ready: true, state: { ...st, jatuh: true }, animals: [] }).tone, "wait");
  const dodge = berburuEngine.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [boar(5)] });
  assert.equal(dodge.type, "dodge");
  assert.equal(dodge.tone, "warn");
  const babi = { i: 1, jenis: "babi-hutan", nama: "Babi hutan", x: 0, z: 60, dist: 60, hidup: true, los: false, energiSampai: 0.4, energiKepala: 0.5, keadaan: "tenang" };
  const empty = berburuEngine.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: { ...st, peluru: 0 }, animals: [babi] });
  assert.deepEqual([empty.type, empty.tone], ["stop", "warn"]);
  const full = berburuEngine.decideAutoHuntAction({ ready: true, state: st, animals: [babi] }, "high-roi", null, { quota: { hariIni: 5, perHari: 5 } });
  assert.deepEqual([full.type, full.tone], ["stop", "ok"]);
  const walk = berburuEngine.decideAutoHuntAction({ ready: true, me: { x: 0, z: 0 }, state: st, animals: [babi] });
  assert.equal(walk.type, "walk");
  assert.equal(walk.tone, undefined, "neutral progress has no tone");
  assertNoGlyphs(walk.reason, "walk reason");
});

// --- Airsoft "Delete history": armed confirm ------------------------------------------------------

function armedHarness(initialCount = 3) {
  let t = 1_000;
  const timers = [];
  const state = { count: initialCount, newest: 100, deleted: 0 };
  const button = { textContent: "", title: "", dataset: {}, onclick: null };
  airsoftHud.bindArmedDelete(button, {
    now: () => t,
    schedule: (fn, ms) => timers.push({ at: t + ms, fn }),
    current: () => ({ count: state.count, key: `${state.count}:${state.newest}` }),
    onConfirm: () => { state.deleted++; state.count = 0; }
  });
  const advance = (ms) => {
    t += ms;
    for (const timer of timers.splice(0)) {
      if (timer.at <= t) timer.fn();
      else timers.push(timer);
    }
  };
  return { button, state, advance, press: () => button.onclick() };
}

test("Airsoft delete history: first press arms and shows the consequence, second press deletes", () => {
  const h = armedHarness(3);
  assert.equal(h.button.textContent, "Delete history");
  assert.equal(h.button.dataset.armed, "false");
  h.press();
  assert.equal(h.state.deleted, 0, "a single press never deletes");
  assert.equal(h.button.textContent, "Confirm: delete 3 matches");
  assert.equal(h.button.dataset.armed, "true");
  assert.equal(h.button.title, "Press again to confirm");
  h.advance(ARMED_CONFIRM_MIN_MS + 100);
  h.press();
  assert.equal(h.state.deleted, 1);
  assert.equal(h.button.textContent, "Delete history", "label restored after deleting");
  assert.equal(h.button.dataset.armed, "false");
});

test("Airsoft delete history: double-click is ignored, arming expires, new matches force re-arm", () => {
  const fast = armedHarness(2);
  fast.press();
  fast.advance(50);
  fast.press();
  assert.equal(fast.state.deleted, 0, "second press inside the minimum interval is ignored");
  assert.equal(fast.button.dataset.armed, "true", "still armed after an ignored press");

  const slow = armedHarness(2);
  slow.press();
  slow.advance(ARMED_CONFIRM_WINDOW_MS + 100);
  assert.equal(slow.button.textContent, "Delete history", "label reverts when the window expires");
  slow.press();
  assert.equal(slow.state.deleted, 0, "press after expiry only re-arms");
  assert.equal(slow.button.dataset.armed, "true");

  const changed = armedHarness(2);
  changed.press();
  changed.state.count = 3;
  changed.state.newest = 200; // laga baru tercatat di antara dua tekan
  changed.advance(ARMED_CONFIRM_MIN_MS + 100);
  changed.press();
  assert.equal(changed.state.deleted, 0, "history changed: confirmation must be repeated");
  assert.equal(changed.button.textContent, "Confirm: delete 3 matches");

  const empty = armedHarness(0);
  empty.press();
  empty.advance(ARMED_CONFIRM_MIN_MS + 100);
  empty.press();
  assert.equal(empty.state.deleted, 0, "nothing to delete");
  assert.equal(empty.button.dataset.armed, "false");
});
