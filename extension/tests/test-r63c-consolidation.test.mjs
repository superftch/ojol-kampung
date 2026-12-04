// R6.3C: konsolidasi produk. Positions (reset posisi), semantik kontrol
// (switch / checkbox / tombol aksi) tanpa mengubah pengikat, dan teks yang tidak lagi berulang.
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";

const registry = await import("../src/shared/hud-registry.ts");
const shell = await import("../src/shared/hud-shell.ts");
const runState = await import("../src/shared/run-state.ts");
const kerjaHud = await import("../src/features/kerja/hud.ts");
const minigameHud = await import("../src/features/minigame/hud.ts");
const plan = await import("../src/features/mancing/plan.ts");

// --- Monitor popup --------------------------------------------------------------------------------


function fakeDoc() {
  const make = (tag) => ({
    tag, className: "", id: "", textContent: "", hidden: false, attrs: {}, children: [],
    setAttribute(n, v) { this.attrs[n] = String(v); },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = [...nodes]; }
  });
  return { createElement: make };
}
const walk = (node, out = []) => { out.push(node); for (const c of node.children) walk(c, out); return out; };

test("Positions (workspace Settings) = dock workspace + overlay di layar game; tanpa daftar 'Inside the workspace'", () => {
  const entries = registry.positionEntries();
  assert.deepEqual(entries.map((e) => [e.id, e.label, e.where]), [
    ["workspace", "Workspace", "Every game page"],
    ["diving", "Diving compass", "Diving page"],
    ["berburu", "Berburu radar", "Berburu page"],
    ["futsal", "Futsal radar", "During a match"]
  ]);
  for (const e of entries) assert.doesNotMatch(e.where, /Inside the workspace/);
  // Workspace Settings › Positions renders resetLabel verbatim as the reset button's aria-label/title (shell.ts).
  assert.deepEqual(entries.map((e) => e.resetLabel), [
    "Reset Workspace panel position", "Reset Diving compass position", "Reset Berburu radar position", "Reset Futsal radar position"
  ]);
  assert.deepEqual([...entries[1].keys], ["ks_hud_pos_compass"]);
  // Kunci reset tetap sama dengan registri (pesan reset hanya menerima kunci terdaftar).
  const diving = registry.HUD_PANELS.find((p) => p.id === "diving");
  assert.deepEqual([...diving.overlayPosKeys], ["ks_hud_pos_compass"]);
  assert.deepEqual(registry.parseResetHudPositions({ type: registry.RESET_HUD_POSITIONS, keys: [...diving.overlayPosKeys] }), ["ks_hud_pos_compass"]);
});

// --- Semantik kontrol -----------------------------------------------------------------------------

test("switchRow: checkbox native role=switch (id & checked sama), label + deskripsi ter-escape", () => {
  const html = shell.switchRow("ks-x", "A <b>", true, { desc: "d&d", title: "t\"t" });
  assert.match(html, /^<label class="kp-row" title="t&quot;t">/);
  assert.match(html, /<span class="kp-t-label">A &lt;b&gt;<\/span><span class="kp-t-desc">d&amp;d<\/span>/);
  assert.match(html, /<input type="checkbox" role="switch" class="kp-switch" id="ks-x" checked><\/label>$/);
  assert.doesNotMatch(shell.switchRow("ks-y", "B", false), /checked/);
});

test("switchButton: tombol aria-pressed tetap (pengikat onclick lama), label tetap, tanpa Enabled/Disabled", () => {
  const html = shell.switchButton("ks-z", "ESP 2D", true, "hint");
  assert.match(html, /^<button type="button" id="ks-z" class="kp-row kp-row--switch" aria-pressed="true" title="hint">/);
  assert.match(html, /<span class="kp-t-label">ESP 2D<\/span>/);
  assert.match(html, /<span class="kp-switch" aria-hidden="true"><\/span><\/button>$/);
  assert.doesNotMatch(html, /Enabled|Disabled/);
});

test("Berburu (vm): asisten switch tetap mengirim perintah yang sama; label tidak ditimpa; Auto-hunt = aksi Start/Stop", () => {
  const env = sandboxFor("/berburu");
  env.sandbox.HTMLCanvasElement = class {};
  const cmds = [];
  env.win.addEventListener("ks_berburu_cmd", (e) => cmds.push(e.detail));
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule("features/berburu/content.ts", env.sandbox).start({ presentation: "workspace", host });
  const container = env.dom.document.createElement("div");
  const life = createLifecycle();
  host.get("berburu").activity.mount(container, life);
  const el = (id) => env.dom.byId.get(id);

  const esp = el("ks-bb-esp2d");
  const before = esp.innerHTML;
  esp.click();
  assert.equal(esp.ariaPressed, "true");
  assert.equal(esp.innerHTML, before, "isi baris switch (label + track) tidak ditimpa");
  assert.deepEqual({ ...cmds.at(-1) }, { action: "setWallhack", esp2d: true, chams3d: false, filter: cmds.at(-1).filter });

  const hunt = el("ks-bb-autohunt");
  assert.equal(hunt.textContent || "", "", "markup awal dari innerHTML; label diperbarui saat klik");
  hunt.click();
  assert.equal(hunt.ariaPressed, "true");
  assert.equal(hunt.textContent, "Stop Auto-hunt");
  assert.equal(hunt.dataset.action, "stop");
  hunt.click();
  assert.equal(hunt.textContent, "Start Auto-hunt");
  life.dispose();
  stop();
});

test("Airsoft (vm): preferensi = switch dengan id lama; zona tetap select; change tetap menyimpan setelan yang sama", async () => {
  const env = sandboxFor("/airsoft", { fetch: async () => ({ ok: true, status: 200, json: async () => ({ aktif: true }), text: async () => "" }) });
  const host = runModule("shared/workspace/host.ts", env.sandbox).createWorkspaceHost();
  const { createLifecycle } = runModule("shared/lifecycle.ts", env.sandbox);
  const stop = runModule("features/airsoft/content.ts", env.sandbox).start({ presentation: "workspace", host });
  const container = env.dom.document.createElement("div");
  const life = createLifecycle();
  host.get("airsoft").activity.mount(container, life);
  const html = container.innerHTML;
  for (const id of ["ks-as-esp2d", "ks-as-chams3d", "ks-as-autoaim", "ks-as-autoshoot", "ks-as-autoreload", "ks-as-poll", "ks-as-start", "ks-as-beep"]) {
    assert.match(html, new RegExp(`role="switch" class="kp-switch" id="${id}"`), id);
  }
  assert.match(html, /<select id="ks-as-zona">/, "pilihan eksklusif tetap select");
  assert.match(html, />Alerts<\/h4>/);
  assert.doesNotMatch(html, /Alert when ticket has/);
  const shoot = env.dom.byId.get("ks-as-autoshoot");
  shoot.checked = true;
  shoot.onchange();
  assert.equal(JSON.parse(env.sandbox.localStorage.getItem("ks_airsoft_helper_v1")).autoShoot, true, "kunci setelan sama");
  life.dispose();
  stop();
});

// --- Konten tanpa pengulangan --------------------------------------------------------------------

test("Kerja: tanpa pekerjaan = satu pernyataan di kartu; langkah berikutnya hanya di baris status", () => {
  const none = kerjaHud.describeJob({ activeJobMode: "none", lastKantor: null, lastMalam: null, config: {}, stats: { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 } });
  assert.equal(none.jobText, "No active Kantor or Kerja Malam job");
  assert.equal(none.progressText, "");
});

test("Mancing: tanpa template, baris Plan kosong (pengingat hanya di status + lencana Required)", () => {
  assert.equal(plan.renderPlanPendingHtml(true, ""), "");
  assert.equal(plan.renderPlanPendingHtml(false, ""), "<b>Plan:</b> Loading…", "memuat tetap ditampilkan");
  assert.equal(plan.renderPlanPendingHtml(true, "cumi"), null);
});

test("Minigame: angka dan satuan terpisah; jumlah main di baris sendiri", () => {
  assert.equal(minigameHud.formatMinigameCap({ rewardTodayMilli: 2500, rewardCapMilli: 3000 }), "2.50 / 3.00");
  assert.equal(minigameHud.formatMinigameSession(-1500), "−1.50");
  assert.equal(minigameHud.formatMinigamePlays(0), "0 plays");
});
