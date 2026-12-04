// Info build yang disuntikkan esbuild. Aman saat modul diimpor langsung tanpa bundler (tes):
// `typeof` pada global yang tidak dideklarasikan tidak melempar.

/** true hanya pada build dev (`npm run dev` → dist-dev/). Build produksi & rilis: false. */
export function isDevBuild(): boolean {
  return typeof __DEV_BUILD__ !== "undefined" && __DEV_BUILD__ === true;
}
