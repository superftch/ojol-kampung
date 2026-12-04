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

## Perubahan UI (popup & HUD)

Baca [UX-GUIDELINES](docs/UX-GUIDELINES.md), [DESIGN-SYSTEM](docs/DESIGN-SYSTEM.md), dan
[CONTENT-GUIDELINES](docs/CONTENT-GUIDELINES.md) sebelum mengubah teks, tata letak, gaya, atau
kontrol. Prioritas: correctness > alur efisien > IA konsisten > runtime ringan > bahasa/pola
konsisten > identitas visual. Gimik tidak boleh menambah klik, ruang terbuang, atau beban render.

- **Kerangka keputusan UI wajib** ([UX-GUIDELINES §7](docs/UX-GUIDELINES.md)) untuk setiap
  fitur/kontrol baru; tulis jawabannya di PR: penempatan kanonik, pemilik state, model state,
  komponen semantik, terminologi, token, aksesibilitas, friksi, kinerja, verifikasi.
- Pertahankan arsitektur HUD terpadu: `.ks-hud` (`public/hud.css`), `bindMinimize` &
  `createLogRenderer` (`shared/hud-shell.ts`), `makeDraggable` + `dock` (`shared/draggable.ts`).
  Jangan membuat header, lipat, log, tab, atau logika seret sendiri.
- Penempatan: Home = aksi sering, Tetap Online, peluncur, aksi sekunder sering, statistik harian;
  HUD (tab popup) = visibilitas panel, status eksekusi, posisi/reset; Settings = preferensi global,
  diagnostik lintas-fitur, About; HUD aktivitas = aksi primer, state, statistik, setelan
  kontekstual, Advanced & Diagnostics terlipat. Matriks di UX-GUIDELINES §3.3 kanonik.
- HUD baru wajib didaftarkan di `src/shared/hud-registry.ts` (persistent/contextual, kunci posisi =
  `storageKey` makeDraggable-nya) agar muncul di tab HUD popup dan bisa di-reset. Status eksekusi
  dilaporkan lewat `trackRunState(life, …)`, tidak pernah dikarang untuk panel kontekstual.
- Satu fitur = satu lokasi kanonik; satu setelan = satu kunci storage & satu pemilik. Kontrol
  duplikat wajib tersinkron. Jangan menggabungkan setelan hanya karena labelnya mirip.
- State terpisah: configuration (Enabled/Disabled), execution (Ready/Running/Waiting/Paused/
  Stopped/Completed/Failed), visibility (Visible/Hidden), connection, auth. Menyembunyikan atau
  melipat panel tidak boleh memulai/menghentikan otomasi; status eksekusi harus tetap terlihat.
- **Teks UI English-first** sesuai CONTENT-GUIDELINES; nama game (Mancing, Ojol, TPU, Tas,
  Kulkas, …) dan istilah teknis (HUD, ESP, Chams, Radar, Lobby, Autopilot) dipertahankan; satu
  label tidak mencampur bahasa; sentence case. Kosakata bersama di `src/shared/ui-text.ts`, teks
  fitur di `*_TEXT`/`*_STATUS` fiturnya. Angka/koin/waktu lewat `src/shared/format.ts` sesuai
  satuan sumber (milli vs koin, CONTENT-GUIDELINES §4.1). Teks pencocok DOM game tetap verbatim
  dengan `// ui-text-allow: <alasan>`; `npm run lint` menjalankan `scripts/check-ui-text.ts`.
- Jangan mengganti nama API, kunci storage (`ks_*`, `ks_hud_pos_*`, `*__min`), id DOM, `data-*`,
  tipe pesan, event, atau nilai enum demi teks UI.
- Gaya: token & komponen bersama. Dilarang literal warna atau `style="…"` warna/font/spasi baru di
  kode presentasi (kanvas fungsional dikecualikan), `backdrop-filter`/`filter`/bayangan animasi,
  teks < 11 px, kelas tombol/tab baru per fitur, dependensi rendering runtime baru (Three.js,
  PixiJS, Rive, React, …) tanpa kebutuhan konkret, font jarak jauh/terbundel, artwork ilustrasi
  atau shell raster (dibatalkan di R4, DESIGN-SYSTEM §4.5). UI fungsional tetap HTML semantik.
- Token: hanya `--kp-*` (alias `--hud-*`) dari `public/hud.css`; literal warna hanya di blok token
  di atas `/* @end-tokens */`. Kanvas/ESP fungsional boleh literal dengan `// design-allow: <alasan>`
  per baris.
- **Tema** (DESIGN-SYSTEM §2.3): Light (bawaan) & Dark memakai nama token yang sama; Dark hanya
  menimpa nilai di blok `:root[data-kp-theme="dark"] :is(.ks-hud, .kp-popup)`. Komponen tidak
  pernah bercabang per tema; dilarang `filter: invert`, stylesheet duplikat, atau selektor tema
  yang tidak dicakup ke `.ks-hud`/`.kp-popup`. Token warna baru wajib punya nilai Light & Dark
  dan lolos tes kontras (`tests/test-ui-r4-theme`). Pemilik preferensi: popup Settings ›
  Appearance; satu kunci `ks_ui_theme` di `chrome.storage.local` lewat `src/shared/theme.ts`
  (jangan `localStorage` origin game). HUD baru otomatis ikut tema (atribut di `<html>`);
  jangan membaca/menulis tema per fitur.
- **Gerak** (DESIGN-SYSTEM §6): hanya token `--kp-motion-*` + `--kp-ease-out`, properti
  `transform`/`opacity`/warna; keyframe hanya yang ada di `APPROVED_KEYFRAMES` (lint `motion`);
  `infinite` hanya spinner `aria-busy`; tanpa animasi dekoratif terus-menerus, animasi bayangan,
  atau `will-change` permanen; semuanya mati di `prefers-reduced-motion`.
- Ikon: tanpa emoji atau glyph dekoratif di teks UI, konstanta, formatter, log, atau kanvas (glyph
  sah: tanda baca, minus, matematika, teks game/server). Pakai `icon(id)`/`data-icon` dari
  `src/shared/icons/` dengan ID semantik di `ICON_MAP`; jangan menyisipkan SVG mentah, CDN, atau
  font ikon. Ikon baru: tambahkan ke `ICON_MAP` lalu `npm run icons -- <lucide-static>/`.
  Teks tetap polos; ikon & tone ditempel saat presentasi (`setToneText`, `logEntry`/`logRowHtml`),
  salin/ekspor log tetap teks polos, SVG tidak pernah disimpan.
- Aksesibilitas: tombol ikon-saja wajib `aria-label`; tab memakai helper bersama (ARIA penuh +
  panah); status tidak hanya warna; hormati `prefers-reduced-motion`.
- Konfirmasi hanya untuk aksi massal tak dapat dibatalkan berdampak besar (UX-GUIDELINES §4.3),
  memakai pola armed button; jangan menambah `confirm()`.
- Jangan menambah langkah pada alur yang ada (UX-GUIDELINES §3.6) tanpa justifikasi tertulis.
- Verifikasi: tes perilaku (gagal sebelum, lulus sesudah) untuk setiap perilaku yang berubah,
  tanpa asersi teks sumber; screenshot render nyata untuk perubahan visual signifikan; jangan
  mengklaim verifikasi runtime/visual yang tidak dilakukan.
- Lint terminologi/token hanya menyasar teks yang terlihat pengguna & kode presentasi, bukan
  identifier internal, kanvas fungsional, atau diagnostik teknis.
