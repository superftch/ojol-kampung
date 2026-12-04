import test from "node:test";
import assert from "node:assert/strict";

// R3 Diving: tanpa emoji/glyph dekoratif di teks buatan extension (DIVING_TEXT, label tombol,
// status live autopilot, banner hiu, markup HUD). Ikon hanya dari sistem SVG di presentasi.
const { checkGlyphs } = await import("../scripts/check-ui-text.ts");
const hud = await import("../src/features/diving/hud.ts");
const model = await import("../src/features/diving/hud-model.ts");
const scene = await import("../src/features/game-bridge/diving-scene.ts");
const { describeShell } = await import("../src/features/diving/seabed.ts");

const clean = (label, text) => assert.deepEqual(checkGlyphs(String(text)), [], `${label}: ${text}`);
const visible = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, " ").replace(/<[^>]+>/g, " ");

test("DIVING_TEXT: semua string & formatter tanpa emoji/glyph", () => {
  const sample = [3, 5];
  for (const [key, value] of Object.entries(hud.DIVING_TEXT)) {
    if (typeof value === "string") clean(key, value);
    else if (key === "openedContents") { clean(key, value("mutiara", true)); clean(key, value("mutiara", false)); }
    else if (["shellReward", "pearlReward", "categoryBadge", "pearlRow", "finder"].includes(key)) {
      clean(key, value(true, "Ani", "1")); clean(key, value(false, "Ani", "1"));
    } else clean(key, value(...sample.map(String)));
  }
});

test("label tombol, toggle, dan banner hiu tanpa emoji", () => {
  for (const mode of ["idle", "run", "wait"]) {
    for (const v of ["compass", "radar"]) {
      clean(`${mode}.${v}`, hud.AP_LABELS[mode][v]);
      clean(`${mode}.${v} html`, visible(hud.autopilotButtonHtml(mode, v)));
    }
  }
  for (const label of Object.values(hud.DIVING_TOGGLE_LABELS)) clean("toggle", hud.toggleButtonText(label, true));
  for (const mode of ["flee", "hide"]) clean(mode, model.sharkBanner({ mode, dist: 10, depth: 5 }).text);
  assert.equal(model.sharkBanner({ mode: "flee", dist: null, depth: null }).tone, "fail");
  assert.equal(model.sharkBanner({ mode: "hide", dist: null, depth: null }).tone, "warn");
});

test("status live autopilot (diving-scene) tanpa emoji di semua cabang", () => {
  const base = { pos: { x: 0, y: -5, z: 0 }, tertangkap: false, kunci: false, sharkMode: "clear", active: true, phase: "swim",
    target: null, opener: null, now: 1000, fishTarget: null, antiRugiActive: false, teleport: false, swimSpeedMult: 1 };
  const target = scene.parseAutopilotTarget({ i: 3, x: 0, z: 10, d: 5 });
  const fish = { x: 0, y: -5, z: 3, cara: "tangan", nama: "Kepiting" };
  const cases = [
    { ...base, pos: null }, { ...base, tertangkap: true }, { ...base, kunci: true }, { ...base, sharkMode: "flee" },
    { ...base, sharkMode: "hide" }, { ...base, active: false }, { ...base, manual: { paused: true, held: true, resumeInMs: 0 } },
    { ...base, target, manual: { paused: true, held: false, resumeInMs: 900 } },
    { ...base, target, phase: "open", opener: { state: "settle", settleUntil: 4000 } }, { ...base, target, phase: "open" },
    { ...base, fishTarget: fish }, { ...base, fishTarget: fish, antiRugiActive: true }, { ...base, target },
    { ...base, target, teleport: true }, { ...base, target, swimSpeedMult: 2 }, base
  ];
  for (const c of cases) clean("liveAction", scene.computeLiveAction(c));
  assert.equal(scene.computeLiveAction({ ...base, target, swimSpeedMult: 2 }), "Swimming 2x to Kerang #3 (10.0 m)");
  assert.equal(scene.computeLiveAction({ ...base, fishTarget: fish, antiRugiActive: true }), "No-loss: Catching Kepiting (3.0 m)");
});

test("markup HUD Diving: teks terlihat tanpa emoji; header ber-ikon aktivitas", () => {
  const radar = hud.radarHudHtml({ fishHunt: true, fishMode: "all", fishForce: true, antiRugi: true, humanize: true,
    randomTargets: true, route3D: true, teleport: true });
  clean("radar", visible(radar));
  clean("compass", visible(hud.COMPASS_HUD_HTML));
  assert.match(radar, /class="ks-hud__title kp-with-icon"><svg class="kp-icon[^"]*"[^>]*aria-hidden="true"/);
  assert.match(hud.COMPASS_HUD_HTML, /id="ks-compass-drag-handle"[^>]*><svg class="kp-icon/, "pegangan seret memakai ikon drag, bukan glyph");
  const k = describeShell({ i: 4, x: 1, z: 2, d: 41 });
  const row = { k, opened: false, skipped: false, available: true, selected: true, rank: 1, dist: "3.0" };
  clean("kerang", visible(hud.kerangItemHtml(row)));
  assert.doesNotMatch(hud.kerangItemHtml(row), /style=/);
  assert.equal(hud.kerangItemState(row), "selected");
  assert.equal(hud.kerangItemState({ ...row, selected: false, opened: true }), "opened");
  assert.equal(hud.kerangItemState({ ...row, selected: false, skipped: true }), "skipped");
  assert.equal(hud.kerangItemState({ ...row, selected: false }), "open");
  const spawns = hud.fishSpawnListHtml([{ nama: "Udang", jenis: "udang", jualMilli: 1000, sisa: 1, total: 2 }]);
  clean("spawn", visible(spawns));
  clean("route", visible(hud.routeSummaryHtml({ mode: "all", activeCount: 1, totalDist: 5, eta: { text: "5s", effectiveSpeedMps: 1 }, teleport: false })));
});
