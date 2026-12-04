// R6.1 Unified Workspace foundation & TPU pilot: perilaku murni (navigasi, notifikasi, registri) yang tidak butuh DOM.
// Shell DOM diverifikasi di browser (audit/r6.1/tools/r61-verify.mjs); paritas TPU di test-tpu-radar.
import test from "node:test";
import assert from "node:assert/strict";

const model = await import("../src/shared/workspace/model.ts");
const hostMod = await import("../src/shared/workspace/host.ts");
const runState = await import("../src/shared/run-state.ts");
const viewStore = await import("../src/shared/view-store.ts");
const registry = await import("../src/shared/hud-registry.ts");

test("navigasi: masuk area aktivitas membuka tampilannya; keluar mengembalikan tampilan sebelumnya", () => {
  let s = model.navSelect(model.DEFAULT_NAV, "settings");
  s = model.navOnContext(s, null, "tpu", true);
  assert.deepEqual([s.view, s.activity], ["activities", "tpu"]);
  s = model.navOnContext(s, "tpu", null, true);
  assert.deepEqual([s.view, s.activity, s.autoFrom], ["settings", null, null], "kembali ke Settings");
});

test("navigasi: pilihan manual dihormati sampai konteks berubah; Follow game mati = manual penuh", () => {
  let s = model.navOnContext(model.DEFAULT_NAV, null, "tpu", true);
  s = model.navSelect(s, "overview"); // pengguna pindah ke Overview di dalam area TPU
  assert.equal(model.navOnContext(s, "tpu", "tpu", true), s, "konteks sama: tidak ada lompatan");
  const left = model.navOnContext(s, "tpu", null, true);
  assert.equal(left.view, "overview", "keluar area: pilihan manual tidak ditimpa");
  const off = model.navOnContext(model.navSelect(model.DEFAULT_NAV, "settings"), null, "tpu", false);
  assert.equal(off.view, "settings", "Follow game mati: tidak berpindah otomatis");
  // Aktivitas sudah terbuka manual: masuk area tidak membuat state otomatis.
  const open = model.navOpenActivity(model.DEFAULT_NAV, "tpu");
  assert.equal(model.navOnContext(open, null, "tpu", true), open);
});

test("navigasi tersimpan: hanya view & activity yang valid; status otomatis tidak dipulihkan", () => {
  const raw = model.serializeNav({ view: "activities", activity: "tpu", autoFrom: { view: "overview", activity: null } });
  assert.deepEqual(model.parseNav(raw), { view: "activities", activity: "tpu", autoFrom: null });
  assert.deepEqual(model.parseNav("{bad"), model.DEFAULT_NAV);
  assert.deepEqual(model.parseNav(JSON.stringify({ view: "admin", activity: "<img>" })), model.DEFAULT_NAV);
  assert.equal(model.parseFollow(null), true, "Follow game menyala bawaan");
  assert.equal(model.parseFollow("0"), false);
});

test("run-state lokal: pelanggan diberi tahu hanya saat status berubah (lapor tiap tick tidak memicu render)", () => {
  const reg = runState.createRunStateRegistry();
  const seen = [];
  const off = reg.subscribe((s) => seen.push({ ...s }));
  reg.report("tpu", "ready");
  reg.report("tpu", "ready");
  reg.report("tpu", "running");
  reg.report("tpu", "running");
  reg.clear("tpu");
  reg.clear("tpu");
  assert.deepEqual(seen, [{ tpu: "ready" }, { tpu: "running" }, {}]);
  reg.subscribe(() => { throw new Error("rusak"); });
  off();
  assert.doesNotThrow(() => reg.report("ojol", "running"), "pendengar rusak tidak menghentikan pelapor");
  assert.equal(seen.length, 3, "pelepas berfungsi");
});

test("view store & host workspace: langganan dilepas bersih; ketersediaan hanya memberi tahu saat berubah", () => {
  const store = viewStore.createViewStore(1);
  const offs = Array.from({ length: 12 }, () => store.subscribe(() => {}));
  for (const off of offs) off();
  assert.equal(store.size, 0, "12 kali pasang/lepas tampilan: tanpa sisa pelanggan");

  const host = hostMod.createWorkspaceHost();
  let n = 0;
  host.subscribe(() => n++);
  const h = host.register({ id: "tpu", label: "TPU", icon: "tpu", mount() {} });
  h.setAvailable(true);
  h.setAvailable(true);
  h.setAvailable(false);
  assert.equal(n, 3, "register + dua perubahan");
  const second = host.register({ id: "tpu", label: "TPU", icon: "tpu", mount() {} });
  h.setAvailable(true);
  h.dispose();
  assert.ok(host.get("tpu"), "pegangan lama tidak bisa melepas pendaftaran baru (satu presentasi TPU)");
  second.dispose();
  assert.equal(host.get("tpu"), undefined);
});

test("registri: workspace terdaftar dengan kunci posisinya sendiri; TPU tercatat di dalam workspace", () => {
  const ws = registry.HUD_PANELS.find((p) => p.id === "workspace");
  assert.deepEqual([ws.kind, [...ws.posKeys], ws.visibilityKey], ["workspace", ["ks_hud_pos_workspace_dock"], undefined]);
  assert.equal(registry.parseResetHudPositions({ type: registry.RESET_HUD_POSITIONS, keys: ["ks_hud_pos_workspace_dock"] })[0], "ks_hud_pos_workspace_dock");
  assert.equal(registry.HUD_PANELS.find((p) => p.id === "tpu").where, "Inside the workspace");
});

test("pendengar yang dilepas di tengah notifikasi tidak dipanggil (tampilan lama tidak menimpa tampilan baru)", () => {
  const host = hostMod.createWorkspaceHost();
  const calls = [];
  let offB = () => {};
  host.subscribe(() => { calls.push("a"); offB(); });
  offB = host.subscribe(() => calls.push("b"));
  host.register({ id: "tpu", label: "TPU", icon: "tpu", mount() {} });
  assert.deepEqual(calls, ["a"]);

  const reg = runState.createRunStateRegistry();
  const seen = [];
  let offY = () => {};
  reg.subscribe(() => { seen.push("x"); offY(); });
  offY = reg.subscribe(() => seen.push("y"));
  reg.report("tpu", "running");
  assert.deepEqual(seen, ["x"]);

  const store = viewStore.createViewStore(0);
  const got = [];
  let offQ = () => {};
  store.subscribe(() => { got.push("p"); offQ(); });
  offQ = store.subscribe(() => got.push("q"));
  store.set(1);
  assert.deepEqual(got, ["p"]);
});
