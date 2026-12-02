// Membundel modul sumber (ESM/TS) menjadi skrip IIFE agar bisa dijalankan di vm dengan
// global tiruan (window, document, chrome) seperti di browser.
import { buildSync } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { esbuildOptions } from "../../scripts/build.ts";

export const extDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const src = (rel) => path.join(extDir, "src", rel);
export const readSource = (rel) => fs.readFileSync(src(rel), "utf8");

const GLOBAL_NAME = "__ksTestModule";
const cache = new Map();

/** Kode IIFE untuk modul `src/<rel>` beserta semua importnya. */
export function bundleSource(rel) {
  if (!cache.has(rel)) {
    const result = buildSync(esbuildOptions({
      entryPoints: [src(rel)],
      write: false,
      globalName: GLOBAL_NAME,
      logLevel: "silent"
    }));
    cache.set(rel, result.outputFiles[0].text);
  }
  return cache.get(rel);
}

/**
 * Jalankan modul di konteks vm. Mengembalikan namespace ekspor ({ default, start, ... }).
 * `start: true` memanggil start() seperti entrypoint extension.
 */
export function runModule(rel, context, { start = false } = {}) {
  const ctx = vm.isContext(context) ? context : vm.createContext(context);
  vm.runInContext(bundleSource(rel), ctx, { filename: rel });
  const ns = ctx[GLOBAL_NAME];
  delete ctx[GLOBAL_NAME];
  if (start) ns.start();
  return ns;
}
