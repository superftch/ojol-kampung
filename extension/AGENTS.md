# Panduan extension Chrome

Berlaku untuk `extension/`, sebagai tambahan dari [AGENTS.md root](../AGENTS.md)
(header browser, SemVer, protokol lobby, OTA config).

- Baca [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) sebelum mengubah konteks, pesan, penyimpanan,
  atau build. Lihat juga [DEVELOPMENT](docs/DEVELOPMENT.md), [DISTRIBUTION](docs/DISTRIBUTION.md),
  dan [SECURITY](docs/SECURITY.md).
- Sumber di `src/`; `dist/`, `dist-dev/`, `release/` adalah output build. Versi hanya di
  `package.json`; manifest dari `src/manifest.ts`.
- Semua modul TypeScript strict (`LEGACY_JS` kosong). Jangan menambah file `.js` atau mengaktifkan
  `allowJs`.
- Pisahkan logika murni (tanpa DOM/`chrome`) ke modul `.ts` fitur dan uji lewat import.
  Jangan menambah tes yang memotong teks sumber.
- Modul fitur tidak boleh punya efek samping saat di-import; ekspor `start()` dan panggil dari
  entrypoint.
- Tanpa `chrome.*` di dunia halaman. Aksi istimewa dari content script lewat pesan di
  `core/messaging/contract.ts`, dengan validasi sender dan payload. Jangan membuat proxy URL bebas.
- Data dari event `ks_*`, server, atau `localStorage` tidak tepercaya: validasi sebelum dipakai,
  `escapeHtml` dari `shared/html.ts` sebelum `innerHTML`.
- Fitur tidak saling mengimpor kecuali tercatat di `ALLOWED_CROSS_FEATURE`.
- Loop per-frame, interval, dan observer berhenti atau idle di luar halaman fiturnya.
- Jalankan `npm run check` setelah perubahan. Tes memakai `.env.testing` extension.
