// Build extension ke dist/ (siap "Load unpacked") dan, dengan --zip, paket release/*.zip.
//   node scripts/build.ts            build produksi
//   node scripts/build.ts --watch    build dev ke dist-dev/ dan ulang saat file berubah (sourcemap inline)
//   node scripts/build.ts --zip      build produksi + ZIP deterministik
import { build, context, type BuildOptions } from "esbuild";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createManifest, OUTPUT } from "../src/manifest.ts";
import { writeZip } from "./zip.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
// Build dev (sourcemap inline) dipisah agar dist/ yang disajikan server selalu build produksi.
const devDist = path.join(root, "dist-dev");
const args = new Set(process.argv.slice(2));
const watch = args.has("--watch");

const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { version: string };

/** Satu bundle IIFE per konteks eksekusi; tidak ada code splitting lintas konteks. */
export const ENTRYPOINTS: Record<string, string> = {
  [OUTPUT.background]: "src/entrypoints/background.ts",
  [OUTPUT.content]: "src/entrypoints/content.ts",
  [OUTPUT.mainWorld]: "src/entrypoints/main-world.ts",
  [OUTPUT.popupJs]: "src/entrypoints/popup/popup.ts"
};

export function esbuildOptions(overrides: BuildOptions = {}): BuildOptions {
  return {
    absWorkingDir: root,
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "chrome120",
    charset: "utf8",
    legalComments: "none",
    // Tidak di-minify: kode bisa dibaca/diaudit apa adanya dan stack trace tetap berguna.
    minify: false,
    // __DEV_BUILD__: true hanya untuk build --watch (dist-dev/); build produksi/rilis selalu false.
    define: { __EXTENSION_VERSION__: JSON.stringify(pkg.version), __DEV_BUILD__: "false" },
    logLevel: "warning",
    ...overrides
  };
}

/** Pemberitahuan lisensi aset pihak ketiga di root paket. */
export const THIRD_PARTY_NOTICES = "THIRD_PARTY_NOTICES.txt";

function writeStaticFiles(outDir: string): void {
  cpSync(path.join(root, "public"), outDir, { recursive: true });
  cpSync(path.join(root, "src/entrypoints/popup/index.html"), path.join(outDir, OUTPUT.popupHtml));
  // Ikon Lucide di-vendor ke bundle: lisensinya (ISC + MIT Feather) wajib ikut paket.
  cpSync(path.join(root, "src/shared/icons/LICENSE-lucide.txt"), path.join(outDir, THIRD_PARTY_NOTICES));
  writeFileSync(path.join(outDir, "manifest.json"), `${JSON.stringify(createManifest(pkg.version), null, 2)}\n`);
}

function buildOptions(outDir: string, sourcemap: BuildOptions["sourcemap"], devBuild = false): BuildOptions {
  return esbuildOptions({
    entryPoints: Object.entries(ENTRYPOINTS).map(([out, input]) => ({ in: input, out: out.replace(/\.js$/, "") })),
    outdir: outDir,
    sourcemap,
    define: { __EXTENSION_VERSION__: JSON.stringify(pkg.version), __DEV_BUILD__: String(devBuild) }
  });
}

/** Build produksi bersih ke `outDir`, lalu verifikasi isinya. */
export async function buildExtension(outDir = dist): Promise<string[]> {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  writeStaticFiles(outDir);
  await build(buildOptions(outDir, false));
  return verifyPackage(outDir);
}

const listFiles = (dir: string, base = dir): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join("/")];
  });

/**
 * Paket hanya berisi artefak yang dirujuk manifest: tanpa sourcemap, tes, kunci, atau konfigurasi
 * pengembangan. Melempar galat bila ada yang hilang atau berlebih.
 */
export function verifyPackage(outDir: string): string[] {
  const files = listFiles(outDir).sort();
  const manifest = JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8")) as chrome.runtime.ManifestV3;
  const referenced = new Set<string>(["manifest.json"]);
  const add = (file: string | undefined) => { if (file) referenced.add(file); };
  add(manifest.background && "service_worker" in manifest.background ? manifest.background.service_worker : undefined);
  add(manifest.action?.default_popup);
  for (const icon of Object.values(manifest.icons ?? {})) add(icon);
  for (const icon of Object.values((manifest.action?.default_icon ?? {}) as Record<string, string>)) add(icon);
  for (const cs of manifest.content_scripts ?? []) [...(cs.js ?? []), ...(cs.css ?? [])].forEach(add);
  add(OUTPUT.popupJs); // dimuat oleh popup.html
  add(OUTPUT.contentCss); // juga di-link popup.html (token & komponen bersama)
  add(THIRD_PARTY_NOTICES); // lisensi aset pihak ketiga (Lucide)

  const problems: string[] = [];
  for (const file of referenced) if (!files.includes(file)) problems.push(`hilang: ${file}`);
  for (const file of files) {
    if (!referenced.has(file)) problems.push(`tidak dirujuk manifest: ${file}`);
    if (/\.(map|pem|key|crx|env|ts|mjs)$|(^|\/)\.|test/i.test(file)) problems.push(`terlarang di paket: ${file}`);
    if (file.endsWith(".js") && readFileSync(path.join(outDir, file), "utf8").includes("sourceMappingURL")) {
      problems.push(`sourcemap tertanam: ${file}`);
    }
  }
  if (problems.length) throw new Error(`Paket extension tidak valid:\n- ${problems.join("\n- ")}`);
  return files;
}

async function main(): Promise<void> {
  if (watch) {
    rmSync(devDist, { recursive: true, force: true });
    mkdirSync(devDist, { recursive: true });
    writeStaticFiles(devDist);
    const ctx = await context(buildOptions(devDist, "inline", true));
    await ctx.watch();
    console.log(`Memantau perubahan; "Load unpacked" dari ${path.relative(root, devDist)}/ (public/ & manifest disalin sekali).`);
    return;
  }

  const files = await buildExtension(dist);
  console.log(`Build ${pkg.version} selesai: ${path.relative(root, dist)}/ (${files.length} file terverifikasi)`);

  if (args.has("--zip")) {
    const out = path.join(root, "release", `kampungsebelah-extension-${pkg.version}.zip`);
    const size = writeZip(dist, out);
    console.log(`ZIP: ${path.relative(root, out)} (${Math.round(size / 1024)} KB)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
