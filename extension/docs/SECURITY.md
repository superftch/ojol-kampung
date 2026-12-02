# Keamanan Extension

## Model kepercayaan

| Sumber | Dipercaya? | Penanganan |
| --- | --- | --- |
| Kode extension (bundle di paket) | ya | tidak ada kode jarak jauh |
| Pesan runtime dari content script | sebagian | sender divalidasi per handler, payload lewat `parseRuntimeRequest` |
| CustomEvent `ks_*` dan objek di dunia halaman | **tidak** | bisa dipalsukan skrip game; hanya data, di-escape sebelum `innerHTML` |
| Respons server game / backend / lobby | tidak | divalidasi bentuknya sebelum dipakai (mis. `isValidDivingConfig`, `crew.ts`) |
| `localStorage` origin game | tidak | dibaca dengan normalisasi (mis. `normalizePinnedCrew`); tanpa rahasia |

Tipe TypeScript bukan validasi: data yang melewati batas konteks bertipe `unknown` sampai diperiksa.

## Kontrol

- **Izin minimum**: `storage`, `power`; host hanya domain game, backend `ojol.jnck.pl`, dan
  `localhost`/`127.0.0.1` (server lobby lokal). Tanpa `web_accessible_resources`.
- **Validasi sender**: handler menerima hanya frame utama halaman game (dan path fitur yang relevan);
  `chrome.runtime.id` dicek untuk proxy lobby.
- **URL keluar dibatasi**: proxy lobby hanya ke `isAllowedLobbyUrl` (https `ojol.jnck.pl`, atau
  localhost) dengan path `/api/mancing-lobby`; WebSocket dengan regex path kode lobby. Fetch OTA
  memakai `credentials: "omit"`, `redirect: "error"`, dan timeout.
- **Payload dari halaman**: `ks_diving_track_open` dinormalisasi (`parseShellOpenPayload`) sebelum
  dikirim ke backend; backend juga memvalidasi.
- **Tanpa kode dinamis**: tidak ada `eval`, `Function`, `import()`, `importScripts`, injeksi
  `<script>`, atau `executeScript` (ditegakkan tes AST). Pembaruan konfigurasi hanya JSON OTA.
- **Escape HTML**: satu implementasi `shared/html.ts`, meng-escape `& < > " '`.
- **Paket**: hanya artefak yang dirujuk manifest; sourcemap, kunci, `.env`, dan tes ditolak oleh
  `verifyPackage` dan lagi oleh server (`InvalidExtensionBuild`).
- **Request ke API KampungSebelah** dari sisi server/worker Python wajib memakai header browser
  lengkap (AGENTS.md root). Extension sendiri tidak memanggil API game di luar halaman game.

## Temuan audit v3 (Desember 2026)

| Temuan | Status |
| --- | --- |
| Payload `ks_diving_track_open` (berasal dari data scene halaman) diteruskan apa adanya ke backend | diperbaiki: validasi di kontrak + tes |
| `escapeHtml` minigame tidak meng-escape tanda kutip; tujuh salinan berbeda | diperbaiki: `shared/html.ts` + tes larangan salinan |
| Server bisa menyajikan build dev bersourcemap bila `dist/` berisi output watch | diperbaiki: dev ke `dist-dev/`, `verifyPackage`, penolakan di server |
| `chrome.storage.session` dibaca tanpa validasi entri | diperbaiki: validasi per entri |
| Global `window.__KS_*` di dunia halaman bisa dideteksi halaman | terbuka (utang teknis) |
| Setelan fitur di `localStorage` origin game | terbuka (tanpa rahasia; utang teknis) |
