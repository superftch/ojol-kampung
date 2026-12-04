import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createManifest, GAME_MATCHES, OUTPUT } from "../src/manifest.ts";
import { extDir } from "./helpers/bundle.mjs";

const pkg = JSON.parse(fs.readFileSync(path.join(extDir, "package.json"), "utf8"));
const manifest = createManifest(pkg.version);

test("manifest MV3 valid dan versi SemVer dari package.json", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.ok(manifest.name.length > 0 && manifest.name.length <= 45);
  assert.ok(manifest.description && manifest.description.length <= 132);
  for (const icon of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(extDir, "public", icon)), `${icon} harus ada di public/`);
  }
});

test("izin minimum: storage, power & cookies (Sync cookie akun web), tanpa web_accessible_resources", () => {
  assert.deepEqual([...manifest.permissions].sort(), ["cookies", "power", "storage"]);
  assert.equal(manifest.web_accessible_resources, undefined, "dunia halaman dimuat via world: MAIN, bukan WAR");
  for (const host of GAME_MATCHES) assert.ok(manifest.host_permissions.includes(host));
});

test("dua content script: dunia terisolasi + dunia halaman, keduanya document_start", () => {
  const [isolated, main] = manifest.content_scripts;
  assert.deepEqual(isolated.js, [OUTPUT.content]);
  assert.deepEqual(isolated.css, [OUTPUT.contentCss]);
  assert.equal(isolated.world, undefined);
  assert.deepEqual(main.js, [OUTPUT.mainWorld]);
  assert.equal(main.world, "MAIN");
  for (const cs of manifest.content_scripts) {
    assert.equal(cs.run_at, "document_start");
    assert.deepEqual(cs.matches, GAME_MATCHES);
  }
  assert.ok(fs.existsSync(path.join(extDir, "public", OUTPUT.contentCss)));
});

test("build produksi: hanya artefak yang dirujuk manifest, tanpa sourcemap/kunci/tes", async () => {
  const os = await import("node:os");
  const { buildExtension, verifyPackage } = await import("../scripts/build.ts");
  const { writeZip } = await import("../scripts/zip.ts");
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "ks-ext-build-"));
  try {
    const files = await buildExtension(out);
    assert.deepEqual(files, [
      // Lisensi ikon Lucide yang di-vendor (ISC + MIT Feather) wajib ikut paket.
      "THIRD_PARTY_NOTICES.txt",
      "background.js", "content.js", "hud.css", "icons/icon128.png", "icons/icon16.png", "icons/icon48.png",
      "main-world.js", "manifest.json", "popup.html", "popup.js"
    ]);
    assert.match(fs.readFileSync(path.join(out, "THIRD_PARTY_NOTICES.txt"), "utf8"), /ISC License[\s\S]*Feather/);
    assert.match(fs.readFileSync(path.join(out, "popup.html"), "utf8"), /<link rel="stylesheet" href="hud.css">/, "popup memakai token bersama");
    const built = JSON.parse(fs.readFileSync(path.join(out, "manifest.json"), "utf8"));
    assert.deepEqual(built, JSON.parse(JSON.stringify(manifest)), "manifest di paket = createManifest(versi package.json)");
    assert.equal(built.minimum_chrome_version, "120");
    for (const file of ["background.js", "content.js", "main-world.js", "popup.js"]) {
      const code = fs.readFileSync(path.join(out, file), "utf8");
      assert.match(code, /^"use strict";\n\(\(\) => \{|^\(\(\) => \{/, `${file} harus bundle IIFE`);
      assert.doesNotMatch(code, /\bimport\s*\(|\bimport\s+[\w{*]|__EXTENSION_VERSION__/, `${file} tanpa import tersisa`);
    }
    assert.match(fs.readFileSync(path.join(out, "popup.html"), "utf8"), /<script src="popup\.js"/);

    // Berkas asing ditolak.
    fs.writeFileSync(path.join(out, "extension-signing-key.pem"), "x");
    assert.throws(() => verifyPackage(out), /terlarang di paket: extension-signing-key\.pem/);
    fs.rmSync(path.join(out, "extension-signing-key.pem"));

    // ZIP deterministik: dua kali tulis menghasilkan byte identik.
    const a = path.join(out, "..", `${path.basename(out)}-a.zip`);
    const b = path.join(out, "..", `${path.basename(out)}-b.zip`);
    writeZip(out, a);
    writeZip(out, b);
    assert.ok(fs.readFileSync(a).equals(fs.readFileSync(b)));
    fs.rmSync(a);
    fs.rmSync(b);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});
