# Distribusi Extension

## Jalur

```text
src/ --(npm run build: esbuild + verifyPackage)--> dist/ --(npm run package)--> release/*.zip
                                                     \--(server: extension_dist.py)--> /api/extension/download
```

- `npm run build` membersihkan `dist/`, membundel, menulis `manifest.json`, lalu menjalankan
  `verifyPackage`: setiap file yang dirujuk manifest harus ada, file lain ditolak, dan tidak boleh
  ada sourcemap, `.pem/.key/.crx/.env/.ts/.mjs`, file tersembunyi, atau berkas tes. Build gagal
  bila paket tidak valid.
- `npm run dev` menulis build dengan sourcemap inline ke `dist-dev/`, tidak pernah ke `dist/`.
- `npm run package` = build + `release/kampungsebelah-extension-<versi>.zip` deterministik
  (urutan file dan timestamp tetap; dua kali build menghasilkan byte identik).

Isi paket v4.0.0 (11 file): `background.js`, `content.js`, `main-world.js`, `popup.js`,
`popup.html`, `hud.css`, `manifest.json`, `icons/icon{16,48,128}.png`, dan
`THIRD_PARTY_NOTICES.txt` (lisensi ISC Lucide untuk ikon SVG yang di-bundle, disalin dari
`src/shared/icons/LICENSE-lucide.txt` oleh build; `verifyPackage` mewajibkannya).

## Server

- Docker: stage `extension` (`node:24-bookworm-slim`) menjalankan `npm ci`, `npm run typecheck`,
  `npm run build`; image runtime hanya menyalin `extension/dist/`.
- `app/web/extension_dist.py` membuat ZIP dari `extension/dist/` dengan prefix
  `kampungsebelah-extension/`. Pertahanan kedua: file terlarang atau sourcemap tertanam menghasilkan
  `InvalidExtensionBuild` dan endpoint menjawab 503.
- Endpoint: `/api/extension/download` dan `/download/extension.zip` (ZIP, nama berisi versi),
  `/api/extension/info` (`{"version"}`). Tanpa `dist/`: 503.
- Di luar Docker, jalankan `npm run build` di `extension/` sebelum server.

## Pemasangan pengguna

Unduh ZIP dari dashboard → ekstrak → `chrome://extensions` → Developer mode → **Load unpacked**.
Update: ekstrak ke folder yang sama lalu **Reload**. Pengaturan tetap karena kunci penyimpanan
tidak berubah dan ID extension mengikuti path folder.

## Yang sengaja dihapus (v3.0.0)

CRX bertanda tangan, `update.xml`, dan file policy enterprise (`/api/extension/policy/*`).
Tidak ada auto-update; tidak ada kunci tanda tangan yang perlu dijaga. File lama
`extension-signing-key.pem` di runtime dir server tidak dipakai lagi dan boleh dihapus manual.
Distribusi CRX **tidak** diuji dan tidak didukung.

## Status verifikasi

| Item | Bukti |
| --- | --- |
| Build produksi + verifikasi paket | `tests/test-manifest.test.mjs` (build ke direktori sementara) |
| Manifest valid & = `createManifest` | `tests/test-manifest.test.mjs` |
| ZIP deterministik (Node & Python) | `tests/test-manifest.test.mjs`, `tests/unit/test_extension_dist.py` |
| Server menyajikan ZIP, menolak build dev/rahasia | `tests/integration/test_web.py`, `tests/unit/test_extension_dist.py` |
| Dimuat di Chromium | belum diotomasi; lihat DEVELOPMENT.md |
