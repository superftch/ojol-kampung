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
- **Izin `cookies` & akun web**: hanya `core/web-account.ts` (service worker) membaca cookie sesi game
  `__Secure-better-auth.session_token`, dan hanya saat pengguna menekan *Sync cookie* dengan extension
  ter-link ke akun web. Cookie dikirim hanya ke `https://ojol.jnck.pl/api/extension/cookie-sync`.
  Token extension (dari pairing device code, disetujui di `/extension/connect`) dan kode perangkat
  disimpan di `ks_web_link`/`ks_web_pair` dan tidak pernah dikirim ke content script/popup; yang
  dibagikan hanya state publik `ks_web_state`. Token bisa dicabut lewat *Disconnect*.
- **Validasi sender**: handler menerima hanya frame utama halaman game (dan path fitur yang relevan);
  `chrome.runtime.id` dicek untuk proxy lobby.
- **URL keluar dibatasi**: proxy lobby hanya ke `isAllowedLobbyUrl` (https `ojol.jnck.pl`, atau
  localhost) dengan path `/api/mancing-lobby`; WebSocket dengan regex path kode lobby. Sejak
  protokol lobby 2, token Host/tamu tidak dikirim di URL WebSocket (bisa tercatat di log proxy)
  tetapi di pesan pertama `{type:"auth"}`. Fetch OTA
  memakai `credentials: "omit"`, `redirect: "error"`, dan timeout.
- **Payload dari halaman**: `ks_diving_track_open` dinormalisasi (`parseShellOpenPayload`) sebelum
  dikirim ke backend; backend juga memvalidasi.
- **Log laga futsal**: setelah laga selesai, content script mengirim `ks_futsal_upload_log` (event
  keputusan + posisi pemain/bola 10 Hz, tanpa nama atau kredensial). Bentuknya dicek
  `parseFutsalMatchLog`; service worker mengirim gzip ke `ojol.jnck.pl/api/extension/futsal/telemetry`
  (`credentials: "omit"`, maks 4 MB). Server membatasi ukuran body & hasil dekompresi, memvalidasi
  ulang, membatasi laju per IP, tidak menyimpan IP, dan menghapus log setelah 30 hari. Pemain bisa
  mematikannya lewat toggle di HUD futsal; daftar & unduhan log hanya untuk admin.
- **Tanpa kode dinamis**: tidak ada `eval`, `Function`, `import()`, `importScripts`, injeksi
  `<script>`, atau `executeScript` (ditegakkan tes AST). Pembaruan konfigurasi hanya JSON OTA.
- **Escape HTML**: satu implementasi `shared/html.ts`, meng-escape `& < > " '`.
- **Verifikasi manusia di tangan pemain**: extension tidak membaca, memecahkan, mengisi, maupun
  mengirim tantangan verifikasi game (kode cek pengemudi ojol, verifikasi 428 kantor). Saat
  verifikasi muncul, otomasi berhenti dan HUD meminta pemain menyelesaikannya sendiri; Auto-Kerja
  baru berlanjut setelah pemain menekan "Lanjut Kerja". Ditegakkan tes runtime
  (`test-ojol-engine`, `test-kerja-engine`).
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

## Temuan audit rilis (Phase 8, Desember 2026)

| Temuan | Status |
| --- | --- |
| Ojol memecahkan kode cek pengemudi otomatis (`solvePolylineCaptcha` atas SVG `/api/ojol/cek`) dan mengisinya; setelan `autoSolveCaptcha` bahkan tidak diperiksa | diperbaiki: solver & `captcha.ts` dihapus; loop menunggu pemain selama kode cek tampil |
| Ojol menunda klaim ongkos ≥ 2,8 dtk (`antiCekKilat`) khusus agar verifikasi tidak terpicu | diperbaiki: opsi dihapus (menghindari pemicu safeguard) |
| Auto-Kerja mengeklik tombol kirim verifikasi 428 (`cek-manusia-kirim`) lalu melanjutkan loop sendiri | diperbaiki: hanya menjeda; pemain mengirim verifikasi & melanjutkan manual |
| Empat `as unknown as` di airsoft (DOM adapter, fiber, `webkitAudioContext`) | diperbaiki: adapter bertipe, `Reflect.get` + guard, `AudioContext` saja (Chrome ≥ 120) |
| airsoft & minigame memakai `createLifecycle` langsung: boot parsial tidak dilepas | diperbaiki: `startFeature`, ditegakkan tes arsitektur |
| Minigame mengirim hasil terhitung ke `/api/minigame` dengan jeda yang dihitung agar server tidak menolak "terlalu cepat" | sebagian diperbaiki: auto-farm berhenti dan tidak mencoba ulang bila server menolak/menahan (HTTP 401/403/428/429) atau hasil ditolak validasi; jeda hasil lama tetap ada (perilaku domain lama, didokumentasikan) |
| Jeda acak "natural" (`humanJitter`, `modeNatural` mancing) di beberapa fitur | terbuka, didokumentasikan: perilaku lama, tidak diperluas atau disetel ulang |
| Global diagnostik `window.__KS_*` tulis-saja (`__KS_DIVING_DATA`, `__KS_TPU_DATA`, `__KS_SHELL_REACHABLE`, …) | terbuka (sama dengan temuan v3) |
