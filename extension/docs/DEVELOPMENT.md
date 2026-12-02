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
- Pengendali dengan timer/Port (mis. `createLobbySocket`) menerima timer tiruan lewat dependensi;
  tes menembakkan timer secara manual alih-alih menunggu waktu nyata.
- Runtime fitur yang memakai `shared/lifecycle.ts` diuji dengan `start()` asli di `vm`, lalu
  `stop()` harus melepas semua listener dan interval (lihat `tests/test-lifecycle.test.mjs`).

Sisi server (ZIP dari `dist/`) dites dari root repo lewat runner terisolasi:

```bash
uv run python scripts/test.py tests/unit/test_extension_dist.py tests/integration/test_web.py
```

## Menambah kode

- Modul baru ditulis dalam TypeScript (`.ts`). File `.js` baru akan ditolak tes arsitektur.
- Letakkan di `src/features/<fitur>/` sesuai konteks: `content.ts` (dunia terisolasi),
  `page.ts` (dunia halaman), `background.ts` (service worker), atau modul murni tanpa `chrome`/DOM.
  Daftarkan modul murni baru di `PURE_MODULES` (`tests/test-architecture.test.mjs`).
- Hubungkan lewat import di entrypoint yang sesuai (`src/entrypoints/*.ts`) dan tambahkan
  `["nama", start]` ke daftar `startAll([...])` di sana. `start()` fitur baru memakai
  `startFeature((life) => { ... })` (lifecycle dilepas otomatis bila boot gagal di tengah). Tidak ada daftar file manual:
  manifest hanya memuat empat bundle.
- `tsconfig` memakai `noUnusedLocals`/`noUnusedParameters`: kode/impor mati gagal typecheck.
- Pisahkan markup/render HUD (mis. `minigame/hud.ts`, `mancing/kulkas-panel.ts`) dari orkestrasi
  runtime di `content.ts`.
- Pesan runtime baru: tambahkan tipe di `core/messaging/contract.ts` (union, response map,
  `parseRuntimeRequest`), handler di `background.ts` fitur, dan daftarkan di tabel
  `entrypoints/background.ts`. TypeScript menolak tabel yang tidak lengkap.
- Perubahan yang hanya angka, aturan, atau daftar dikirim lewat OTA config JSON, bukan rilis kode
  (lihat AGENTS.md root).

## Smoke test manual di browser

Tes otomatis berjalan di Node (`vm` + DOM/`chrome` tiruan); proyek ini sengaja tidak memakai tes
E2E browser. Setelah perubahan yang menyentuh HUD, pesan, atau penyimpanan, muat `dist/` lewat
`chrome://extensions` (Load unpacked) dan periksa:

- [ ] Service worker aktif, tanpa error di halaman extension.
- [ ] Popup terbuka dan menampilkan versi `package.json`.
- [ ] `/mancing`: HUD muncul sekali; geser (posisi tersimpan setelah reload), ubah ukuran, dobel-klik
      header mengembalikan posisi default.
- [ ] Mulai/berhenti Auto-Mancing: indikator anti-sleep/anti-reload berubah Memeriksa… → Aktif/Gagal
      → Nonaktif.
- [ ] Ganti Template saat berjalan: konfirmasi ganti plan muncul dengan teks yang benar.
- [ ] `/diving`: radar & kompas muncul; navigasi SPA `/diving` ↔ `/mancing` tidak menggandakan HUD.
- [ ] `/mancing` tab Ikan: daftar Tas urut harga, Pilih Semua/Batal Pilih, jual/makan dipilih,
      pindah ke Kulkas, ambil/buang Kulkas, jual Tas Harian.
- [ ] Lobby: buat lobby (Host), gabung dari akun lain (tamu), label "⚡ realtime" setelah WebSocket
      tersambung; matikan server sebentar → tamu menunggu ±30 dtk lalu keluar; sesi dipulihkan
      setelah refresh.
- [ ] `/futsal`: HUD bisa digeser, tidak keluar layar (jarak 4 px), posisi tersimpan setelah reload;
      dobel-klik header mengembalikan posisi default.
- [ ] Setelan lama (`ks_mancing_settings_v1`) tetap terbaca setelah update.
- [ ] Ojol: saat kode cek pengemudi muncul, Auto-Ojol berhenti, status HUD "Kode cek muncul", input
      kode tetap kosong sampai diisi pemain; setelah pemain mengirim, siklus berlanjut.
- [ ] Kerja: saat verifikasi 428 muncul, badge VERIFIKASI, tombol kirim verifikasi tidak diklik
      extension, loop baru lanjut setelah "Lanjut Kerja".
- [ ] `/futsal`: pertandingan baru terdeteksi < 1 dtk setelah masuk; di halaman lain tidak ada lonjakan CPU.
- [ ] Minigame: bila server menolak (mis. "terlalu cepat"/429), auto-farm berhenti dengan log
      "Auto-farm dihentikan" dan tidak mengirim ulang sampai dimulai manual.
- [ ] Console halaman bebas error dari extension.

Tulis hasilnya di catatan rilis; jangan menyebut perilaku browser terverifikasi tanpa menjalankan
daftar ini.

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
