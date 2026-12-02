# Pengembangan Extension

Arsitektur, batas konteks, dan alasan pemilihan build ada di [ARCHITECTURE.md](ARCHITECTURE.md).

## Persiapan

Butuh Node.js ≥ 22.18 (menjalankan `.ts` langsung untuk skrip build dan tes).

```bash
cd extension
```

```bash
npm ci
```

## Perintah

| Perintah | Fungsi |
| --- | --- |
| `npm run build` | build produksi ke `dist/` + verifikasi isi paket (`verifyPackage`) |
| `npm run dev` | build dev ke `dist-dev/` (sourcemap inline), ulang saat file berubah |
| `npm run package` | build + `release/kampungsebelah-extension-<versi>.zip` (deterministik) |
| `npm run typecheck` | `tsc` untuk `src/` dan `scripts/` (strict) |
| `npm run lint` | cek sintaks tes + typecheck |
| `npm test` | semua `tests/*.test.mjs`, termasuk tes arsitektur dan manifest |
| `npm run check` | lint + test + build |

## Menjalankan di Chrome

1. `npm run dev` (atau `npm run build` untuk menguji build produksi).
2. Buka `chrome://extensions`, aktifkan **Developer mode**, **Load unpacked** → pilih
   `extension/dist-dev/` (dev) atau `extension/dist/` (produksi).
3. Setelah build ulang: klik **Reload** pada kartu extension, lalu refresh tab KampungSebelah.
   Content script lama tetap berjalan sampai tab di-refresh.

## Tes

Tes membutuhkan `extension/.env.testing` (salin dari `.env.testing.example`; di-gitignore dan
hanya berisi nilai dummy). `tests/run-tests.mjs` gagal kalau file itu tidak ada, dan tes tidak
mengakses jaringan: `fetch`, `chrome`, dan DOM selalu tiruan.

- Modul murni diimpor langsung (`await import("../src/features/…")`). Untuk logika baru, tulis
  modul murni `.ts` dan uji lewat import, bukan dengan memotong teks sumber.
- `tests/helpers/analysis.mjs` menyediakan graf import (metafile esbuild) dan helper AST (acorn)
  untuk tes arsitektur.
- Modul yang butuh browser dijalankan lewat `runModule(rel, context)` dari
  `tests/helpers/bundle.mjs`: esbuild membundel modul itu lalu menjalankannya di `vm` dengan
  konteks tiruan.

Sisi server (ZIP dari `dist/`) dites dari root repo lewat runner terisolasi:

```bash
uv run python scripts/test.py tests/unit/test_extension_dist.py tests/integration/test_web.py
```

## Menambah kode

- Modul baru ditulis dalam TypeScript (`.ts`). File `.js` baru akan ditolak tes arsitektur.
- Letakkan di `src/features/<fitur>/` sesuai konteks: `content.ts` (dunia terisolasi),
  `page.ts` (dunia halaman), `background.ts` (service worker), atau modul murni tanpa `chrome`/DOM.
- Hubungkan lewat import di entrypoint yang sesuai (`src/entrypoints/*.ts`). Tidak ada daftar file
  manual: manifest hanya memuat empat bundle.
- Pesan runtime baru: tambahkan tipe di `core/messaging/contract.ts` (union, response map,
  `parseRuntimeRequest`), handler di `background.ts` fitur, dan daftarkan di tabel
  `entrypoints/background.ts`. TypeScript menolak tabel yang tidak lengkap.
- Perubahan yang hanya angka, aturan, atau daftar dikirim lewat OTA config JSON, bukan rilis kode
  (lihat AGENTS.md root).

## Tes di Chromium (belum diotomasi)

Tes saat ini berjalan di Node (`vm` + DOM/`chrome` tiruan). Belum ada tes yang memuat paket ke
Chromium sungguhan. Rencana: Playwright `chromium.launchPersistentContext` dengan
`--load-extension=dist`, halaman tiruan di `localhost` yang dipetakan ke origin game lewat
`page.route`, lalu cek: service worker aktif, HUD terpasang, pesan `ks_mancing_protection`
dijawab, navigasi SPA mematikan loop fitur, dan setelan `localStorage`/`chrome.storage` lama
terbaca. Butuh unduhan Chromium Playwright.

## Versi dan rilis

- Naikkan `version` di `package.json` mengikuti SemVer (aturan di AGENTS.md root). Manifest dan
  konstanta `__EXTENSION_VERSION__` mengikuti otomatis.
- `npm run package` menghasilkan ZIP. Jalur build, server, dan pemasangan ada di
  [DISTRIBUTION.md](DISTRIBUTION.md).

## Debug

- Log diagnostik diving: game-bridge menyimpan buffer 400 entri, diminta lewat event
  `ks_diving_dump` atau `__KS_DIVING_DUMP()` di konsol halaman.
- Service worker: `chrome://extensions` → **Inspect views: service worker**.
- Performa: Chrome Task Manager (Shift+Esc) dan DevTools Performance.
