// R6.0 status eksekusi (XC-01, AIR-X01): mesin yang sebelumnya tidak terlihat di popup melapor lewat
// registri run-state bersama, dari state mesinnya sendiri. Fitur dan responder dibundel bersama agar
// memakai registri yang sama seperti di content script sungguhan; popup ditiru dengan pesan
// KS_GET_RUN_STATES ke responder.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { buildSync } from "esbuild";
import { esbuildOptions } from "../scripts/build.ts";
import { extDir } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";

const bundles = new Map();
function runWithResponder(feature, sandbox) {
  if (!bundles.has(feature)) {
    const out = buildSync(esbuildOptions({
      stdin: {
        contents: `export { start } from "./src/features/${feature}/content.ts";\nexport { startRunStateResponder } from "./src/shared/run-state.ts";`,
        resolveDir: extDir, loader: "ts", sourcefile: `${feature}-with-responder.ts`
      },
      write: false, globalName: "__ksRunState", logLevel: "silent"
    }));
    bundles.set(feature, out.outputFiles[0].text);
  }
  const ctx = vm.createContext(sandbox);
  vm.runInContext(bundles.get(feature), ctx);
  const ns = ctx.__ksRunState;
  let listener = null;
  const runtime = { id: "ext", onMessage: { addListener: (fn) => { listener = fn; }, removeListener: () => { listener = null; } } };
  const stopResponder = ns.startRunStateResponder(runtime);
  const query = () => { let out; listener({ type: "KS_GET_RUN_STATES" }, { id: "ext" }, (r) => { out = r; }); return JSON.parse(JSON.stringify(out)); };
  return { stop: ns.start({ presentation: "legacy" }), query, stopResponder };
}

test("Berburu: Auto-hunt/Auto-aim = running di /berburu, waiting di luar rute; Auto-shoot saja dan Auto-take bawaan tidak dihitung", () => {
  const env = sandboxFor("/berburu");
  const r = runWithResponder("berburu", env.sandbox);
  assert.equal(r.query().berburu ?? "ready", "ready", "bawaan (Auto-take menyala): tidak ada lencana");
  env.dom.byId.get("ks-bb-autoshoot").click();
  assert.equal(r.query().berburu ?? "ready", "ready", "Auto-shoot tanpa Auto-aim tidak bertindak (BRB-X02)");
  env.dom.byId.get("ks-bb-autohunt").click();
  assert.equal(r.query().berburu, "running");
  env.go("/");
  assert.equal(r.query().berburu, "waiting", "di luar rute: menunggu, mesin tidak dimatikan (P-08)");
  env.go("/berburu");
  env.dom.byId.get("ks-bb-autohunt").click();
  assert.equal(r.query().berburu, "ready");
  env.dom.byId.get("ks-bb-autoaim").click();
  assert.equal(r.query().berburu, "running", "Auto-aim saja juga otomasi");
  r.stop();
  assert.deepEqual(r.query(), {}, "fitur dihentikan: status dibersihkan");
});

test("Airsoft (AIR-X01): Auto-aim tersimpan dilaporkan walau panel disembunyikan; running hanya di /airsoft, di luar rute ready", () => {
  const settings = JSON.stringify({ autoAim: true, autoShoot: true, autoReload: false });
  const env = sandboxFor("/", { stored: { ks_airsoft_hud_visible: false } });
  env.sandbox.localStorage.setItem("ks_airsoft_helper_v1", settings);
  const r = runWithResponder("airsoft", env.sandbox);
  assert.equal(r.query().airsoft ?? "ready", "ready", "di luar /airsoft Auto-aim tidak bertindak: bukan waiting rekaan");
  env.go("/airsoft");
  assert.equal(r.query().airsoft, "running", "di /airsoft: bertindak atas snapshot, panel tetap tersembunyi");
  env.go("/");
  assert.equal(r.query().airsoft ?? "ready", "ready", "keluar /airsoft: kembali ready");
  r.stop();
  assert.deepEqual(r.query(), {});
});

test("Airsoft: tanpa Auto-aim tidak ada status (Auto-shoot saja tidak bertindak; Auto-reload bawaan tidak dihitung)", () => {
  const env = sandboxFor("/airsoft");
  env.sandbox.localStorage.setItem("ks_airsoft_helper_v1", JSON.stringify({ autoAim: false, autoShoot: true, autoReload: true }));
  const r = runWithResponder("airsoft", env.sandbox);
  assert.equal(r.query().airsoft ?? "ready", "ready");
  r.stop();
});

test("Diving (DIV-X08): status auto-pilot dari dunia halaman = running; berhenti = tidak ada lencana", () => {
  const env = sandboxFor("/diving");
  const r = runWithResponder("diving", env.sandbox);
  const status = (detail) => env.win.dispatchEvent({ type: "ks_autopilot_status", detail });
  status({ active: true, target: { i: 1 }, autoChain: false });
  assert.equal(r.query().diving, "running");
  status({ active: false, reason: "manual_stop", target: null, autoChain: false });
  assert.equal(r.query().diving ?? "ready", "ready");
  r.stop();
  assert.deepEqual(r.query(), {});
});
