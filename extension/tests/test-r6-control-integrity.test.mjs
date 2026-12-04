// R6.0 integritas kontrol. OJL-X03: meter Ojol tidak menampilkan 100% rekaan; nilai yang belum/tidak
// dikirim server tampil "–". Keputusan isi ulang tetap memakai parseOjolSnapshot (cadangan 100 tidak diubah).
import test from "node:test";
import assert from "node:assert/strict";
import { runModule } from "./helpers/bundle.mjs";
import { sandboxFor } from "./helpers/feature-sandbox.mjs";
import { ojolDisplayBars, parseOjolSnapshot } from "../src/features/ojol/engine.ts";

const flush = () => new Promise((r) => setImmediate(r));

test("OJL-X03: ojolDisplayBars tidak mengarang nilai; parseOjolSnapshot (masukan keputusan) tidak berubah", () => {
  const data = { bars: { bensin: 12, kendaraan: "x" } };
  assert.deepEqual(ojolDisplayBars(data), { bensin: 12, kondisi: null, kuota: null });
  assert.deepEqual(parseOjolSnapshot(data).bars, { bensin: 12, kondisi: 100, kuota: 100 }, "cadangan keputusan tetap 100");
  assert.equal(ojolDisplayBars({}), null);
});

test("OJL-X03: HUD Ojol menampilkan – saat memuat, lalu nilai server walau Ojol berhenti; tanpa 100% rekaan", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const env = sandboxFor("/", {
    stored: { ks_ojol_hud_visible: true },
    fetch: async (url) => {
      if (String(url).includes("/api/ojol")) {
        await gate;
        return { ok: true, status: 200, json: async () => ({ bars: { bensin: 12, kuota: 40 } }) };
      }
      return { ok: false, status: 503, json: async () => null };
    }
  });
  const stop = runModule("features/ojol/content.ts", env.sandbox).start({ presentation: "legacy" });
  const val = (k) => env.dom.byId.get(`ks-ojol-val-${k}`).textContent;
  assert.deepEqual([val("bensin"), val("kondisi"), val("kuota")], ["–", "–", "–"], "memuat: tidak diketahui, bukan 100%");
  release();
  await flush(); await flush();
  assert.deepEqual([val("bensin"), val("kondisi"), val("kuota")], ["12%", "–", "40%"], "nilai server dirender walau Ojol tidak berjalan; Mesin tidak dikirim = –");
  stop();
});
