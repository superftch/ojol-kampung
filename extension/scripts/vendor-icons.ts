// Menyalin ikon Lucide yang dipakai (src/shared/icons/icon-map.ts) dari paket `lucide-static`
// yang diunduh manual ke folder sementara. Bukan dependensi runtime: hasilnya data statis di
// src/shared/icons/icon-paths.generated.ts + LICENSE-lucide.txt (wajib dipertahankan).
//   node scripts/vendor-icons.ts <dir paket lucide-static>   (berisi icons/ dan LICENSE)
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ICON_MAP } from "../src/shared/icons/icon-map.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "src/shared/icons");
const pkg = process.argv[2];
if (!pkg) {
  console.error("Pakai: node scripts/vendor-icons.ts <dir paket lucide-static>");
  process.exit(1);
}

const version = (JSON.parse(readFileSync(path.join(pkg, "package.json"), "utf8")) as { version: string }).version;
// Hanya elemen bentuk tanpa atribut aktif; apa pun di luar daftar ini menggagalkan vendor.
const ALLOWED = /^<(path|circle|rect|line|polyline|polygon|ellipse)( (d|cx|cy|r|rx|ry|x|y|x1|x2|y1|y2|width|height|points|fill)="[-0-9a-zA-Z .,]*")+ \/>$/;

const names = [...new Set(Object.values(ICON_MAP))].sort();
const entries = names.map((name) => {
  const svg = readFileSync(path.join(pkg, "icons", `${name}.svg`), "utf8");
  if (!/viewBox="0 0 24 24"/.test(svg) || !/stroke-width="2"/.test(svg)) throw new Error(`${name}: viewBox/stroke tidak standar`);
  const body = svg.slice(svg.indexOf(">", svg.indexOf("<svg")) + 1, svg.lastIndexOf("</svg>"));
  const shapes = body.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const s of shapes) if (!ALLOWED.test(s)) throw new Error(`${name}: elemen tidak diizinkan: ${s}`);
  return `  ${JSON.stringify(name)}: ${JSON.stringify(shapes.map((s) => s.replace(" />", "/>")).join(""))}`;
});

writeFileSync(
  path.join(outDir, "icon-paths.generated.ts"),
  `// DIBUAT OTOMATIS oleh scripts/vendor-icons.ts dari lucide-static ${version} (ISC; lihat\n` +
    `// LICENSE-lucide.txt). Jangan diedit manual: ubah icon-map.ts lalu jalankan ulang skripnya.\n` +
    `import type { LucideName } from "./icon-map.ts";\n\n` +
    `export const LUCIDE_VERSION = ${JSON.stringify(version)};\n\n` +
    `export const ICON_PATHS: Readonly<Record<LucideName, string>> = {\n${entries.join(",\n")}\n};\n`
);
writeFileSync(path.join(outDir, "LICENSE-lucide.txt"), `lucide-static ${version}\n\n${readFileSync(path.join(pkg, "LICENSE"), "utf8")}`);
console.log(`${names.length} ikon Lucide ${version} → src/shared/icons/`);
