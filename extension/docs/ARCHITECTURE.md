# Arsitektur Extension KampungSebelah Helper

Sumber kanonik untuk struktur, batas konteks eksekusi, kontrak pesan, penyimpanan, dan aturan
dependensi. Aturan yang bisa dicek mesin ditegakkan oleh
[`tests/test-architecture.test.mjs`](../tests/test-architecture.test.mjs) (AST + graf import) dan
[`tests/test-manifest.test.mjs`](../tests/test-manifest.test.mjs) (manifest + isi paket).
Lihat juga [DEVELOPMENT.md](DEVELOPMENT.md), [DISTRIBUTION.md](DISTRIBUTION.md), dan
[SECURITY.md](SECURITY.md).

## Bentuk proyek

- Manifest V3. Sumber di `src/` sebagai ES module: TypeScript strict untuk semua modul baru,
  modul fitur lama masih JavaScript (dikunci daftar `LEGACY_JS`).
- **esbuild** membundel empat entrypoint menjadi IIFE di `dist/`. Tidak ada WXT/Vite.
- Manifest dibuat dari [`src/manifest.ts`](../src/manifest.ts); versi dari `package.json`.

```text
extension/
  package.json              versi (SemVer), skrip, devDependencies dipin
  scripts/build.ts          build + verifyPackage (dist/), mode dev (dist-dev/)
  scripts/zip.ts            ZIP deterministik tanpa dependensi
  public/                   hud.css, icons/ (disalin apa adanya)
  src/
    manifest.ts             createManifest(version), GAME_MATCHES, OUTPUT
    entrypoints/            background.ts, content.ts, main-world.ts, popup/
    core/                   messaging/contract.ts, messaging/router.ts, net.ts
    shared/                 html.ts (escapeHtml), globals.d.ts
    features/<fitur>/       content.js | page.js | background.ts | modul murni (.ts)
  tests/                    *.test.mjs, helpers/{bundle,analysis}.mjs, run-tests.mjs
```

## Konteks eksekusi

| Konteks | Entrypoint | Output | Boleh | Tidak boleh |
| --- | --- | --- | --- | --- |
| Service worker | `background.ts` | `background.js` | `chrome.runtime/storage/tabs/power`, `fetch`, `WebSocket` | DOM, `window`, `localStorage` |
| Content script (terisolasi) | `content.ts` | `content.js` + `hud.css` | DOM, `chrome.runtime.{sendMessage,connect,onMessage,…}`, `chrome.storage.local` | API khusus background |
| Dunia halaman (`world: "MAIN"`) | `main-world.ts` | `main-world.js` | objek game, DOM | `chrome.*`, modul `core/` |
| Popup | `popup/index.html` + `popup.js` | `popup.html`, `popup.js` | `chrome.tabs/windows/storage` | - |

Kedua content script memakai `run_at: "document_start"`; dunia halaman dimuat Chrome langsung
(tanpa `<script src>` dan tanpa `web_accessible_resources`). `minimum_chrome_version` 120.

Setiap modul fitur `content.js`/`page.js` **bebas efek samping saat di-import** dan mengekspor
`start()`. Entrypoint memanggil `start()` secara eksplisit, sehingga urutan boot terlihat di satu
tempat dan tes bisa memuat engine fitur tanpa DOM.

### Fitur (`src/features/`)

| Fitur | Isolated world | Dunia halaman | Service worker | Modul murni |
| --- | --- | --- | --- | --- |
| diving | `content.js` (HUD) | `game-bridge/page.js` | `background.ts` (OTA, tracker) | `avoid/human/hunt/open/route/shark.ts` |
| mancing | `content.js` (HUD, loop, lobby) + `cast.ts`, `game-dom.ts`, `hud-styles.ts` | `game-bridge/page.js` | `background.ts` (proteksi tab, lobby) | `crew.ts`, `sea.ts`, `spots.ts`, `gear.ts`, `loot.ts`, `report.ts`, `settings.ts`, `boat-tools.ts`, `protection.ts`, `lobby-protocol.ts` |
| ojol, kebutuhan, tpu | `content.js` | `game-bridge/page.js` | - | engine di dalam `content.js` |
| kerja, minigame, presence | `content.js` | - | - | engine di dalam `content.js` |
| futsal | `content.js` (HUD, loop input) | `page.js` | - | `engine.ts` (keputusan giring/oper/tembak/rebut) |
| berburu, airsoft | `content.js` | `page.js` | - | engine di dalam `content.js` |
| game-bridge | - | `page.js` (hook engine, React fiber) | - | - |

Modul mancing dipisah menurut tanggung jawab, bukan ukuran:

| Modul | Tanggung jawab | State yang dimiliki |
| --- | --- | --- |
| `settings.ts` | default konfigurasi, Template, validasi & serialisasi setelan tersimpan | - |
| `gear.ts` | umpan (jenis, harga per butir), jumlah joran, syarat Laut Lepas, target kedalaman, batch Ternak | - |
| `sea.ts` | batas laut, dermaga, kedalaman, kepadatan spot | - |
| `spots.ts` | peringkat area, titik acak di spot yang menjauhi pemain lain, saring kru dari "perahu lain" | - (kunci titik & jejak dioper) |
| `crew.ts` | kru, pin, pertemanan, stabilitas kapal, status Numpang dari DOM | - |
| `loot.ts` / `report.ts` | harga & keputusan jual/simpan, aturan stop / jam WIB, durasi, riwayat | - |
| `boat-tools.ts` | jaring, lampu malam, guard jumlah joran | cooldown jaring/lampu, penyesuaian joran |
| `cast.ts` | klik pointer natural, tombol Celup/Lempar, penjadwal lemparan | lemparan antre, waktu lemparan terakhir |
| `protection.ts` | indikator & sinkronisasi anti-sleep/anti-reload dengan service worker | permintaan aktif, id permintaan, hasil |
| `game-dom.ts` | baca DOM game: panel penghalang, stok umpan, Sonar | - |
| `hud-styles.ts` | CSS HUD | - |
| `lobby-protocol.ts` | versi protokol lobby (dicek terhadap server) | - |

Pengendali dengan state dibuat lewat pabrik (`createCastScheduler`, `createBoatToolsGuard`,
`createProtectionSync`) yang menerima dependensinya secara eksplisit; `content.js` hanya
menyambungkan konfigurasi & pembaca DOM ke sana. `content.js` tinggal HUD, loop otomasi,
autopilot, kulkas/tas, dan klien lobby.

HUD yang bisa digeser/diubah ukurannya memakai `shared/draggable.ts` (dulu salinan identik di
diving dan mancing).

Modul murni diving (`avoid`, `human`, `hunt`, `open`, `route`, `shark`) dan `futsal/engine.ts`
sudah TypeScript strict. Saat migrasi Phase 4 keluarannya dibandingkan dengan versi JS lama lewat
fuzz diferensial (±330 ribu kasus acak, hasil identik); tes unit biasa tetap menjaga perilakunya.

## Aturan (ditegakkan tes)

Graf import diambil dari resolver esbuild (`metafile`), pemakaian API dari AST acorn atas kode yang
sudah dibuang tipenya. String, komentar, dan nama properti tidak memicu temuan palsu.

1. Tanpa siklus import dan tanpa modul yatim (setiap file dijangkau entrypoint).
2. `core/` dan `shared/` tidak mengimpor fitur atau entrypoint.
3. Fitur tidak mengimpor entrypoint atau fitur lain, kecuali `ALLOWED_CROSS_FEATURE`
   (`game-bridge -> diving`).
4. Graf tiap konteks hanya berisi modulnya (service worker tanpa `content/page`, content tanpa
   `page/background`, dunia halaman tanpa `content/background/core`).
5. API `chrome.*` per konteks mengikuti allowlist `CHROME_API`; dunia halaman tanpa `chrome`.
6. Service worker tanpa global DOM. Modul murni tanpa `chrome` maupun DOM.
7. Tanpa kode dinamis/jarak jauh: `eval`, `Function`, `import()`, `importScripts`,
   `document.write`, `setTimeout("…")`, `createElement("script")`, `chrome.runtime.getURL`,
   `chrome.scripting.executeScript`.
8. Handler event halaman `ks_*` (sampai 3 tingkat pemanggilan) tidak memicu `chrome.*`, kecuali
   alur yang ditinjau di `REVIEWED_EVENT_FLOWS`.
9. Global `window.__KS_*` dimiliki satu modul; bukan jalur dependensi.
10. `escapeHtml` hanya dari `shared/html.ts`.
11. Import modul fitur tanpa efek samping; `start()` wajib ada.
12. Kontrak pesan: tipe yang dikirim literal dan ada di kontrak, tabel handler = `REQUEST_TYPES`,
    payload tak valid ditolak.
13. `.js` hanya yang ada di `LEGACY_JS` (hanya boleh berkurang).
14. Paket produksi hanya berisi file yang dirujuk manifest (lihat DISTRIBUTION.md).
15. Kontrak event `ks_*` antar-dunia: setiap event yang didengar punya pengirim
    (`new CustomEvent("ks_…")`) dan sebaliknya; nama event wajib literal.

## Kontrak pesan

[`core/messaging/contract.ts`](../src/core/messaging/contract.ts) mendefinisikan `RuntimeRequest`,
`RuntimeResponseMap`, `REQUEST_TYPES`, dan `parseRuntimeRequest` (validasi runtime; tipe TypeScript
tidak dipercaya untuk data yang melewati batas konteks).
[`core/messaging/router.ts`](../src/core/messaging/router.ts) membuat satu listener dari
`HandlerTable` (lengkap secara tipe). Tiap handler: `accepts(request, sender)`, opsional `rejected`,
`handle`. Tipe tak dikenal, payload tak valid, dan sender ditolak diabaikan; galat handler dijawab `null`.

| Tipe | Sender diterima | Validasi payload | Respons |
| --- | --- | --- | --- |
| `ks_diving_get_config` | frame utama `/diving` | - | config OTA tervalidasi atau `null` |
| `ks_diving_track_open` | frame utama `/diving` | `parseShellOpenPayload` (hari, indeks 0–255, enum) | JSON backend atau `null` |
| `ks_diving_get_stats` | frame utama `/diving` | `hari` format tanggal | JSON backend atau `null` |
| `ks_mancing_lobby_req` | halaman game | URL lewat `isAllowedLobbyUrl` | `{ ok, status, data?, error? }`; `403`/`400` |
| `ks_mancing_protection` | frame utama tab game (aktif hanya dari `/mancing`) | `active` boolean | `{ antiSleep, antiReload }` atau `null` |

Port `ks_mancing_lobby_ws` (`LOBBY_WS_PORT`): frame utama halaman game saja; pesan lewat
`parseLobbyPortRequest`; path WebSocket dibatasi regex; Port putus → WebSocket ditutup, klien
kembali ke polling REST. Protokol lobby: `LOBBY_PROTOCOL_VERSION` di
[`features/mancing/lobby-protocol.ts`](../src/features/mancing/lobby-protocol.ts), wajib sama dengan
server (dicek `tests/unit/test_extension_lobby_protocol.py`).

Popup → futsal: `chrome.tabs.sendMessage({ type: "KS_OPEN_FUTSAL_LATIHAN" })`.

CustomEvent `ks_*` antar-dunia diperlakukan tak tepercaya (lihat SECURITY.md).

## Penyimpanan

| Lokasi | Isi | Catatan |
| --- | --- | --- |
| `chrome.storage.local` | visibilitas HUD, cache OTA `ks_diving_ota_config` (TTL 5 menit), presence `ks_presence_toa_*`, setelan popup | tidak terlihat halaman |
| `chrome.storage.session` | `ks_mancing_protected_tabs` | dibaca ulang dengan validasi per entri |
| `localStorage` origin game | setelan fitur (`ks_*_v1`, `ks_ojol_config`, `ks_mancing_settings_v1`, …), posisi HUD, riwayat | terbaca halaman; jangan simpan rahasia |

Semua kunci sama dengan v2, sehingga setelan pengguna tetap terbaca setelah update. Ganti format
= sufiks versi baru dan baca format lama sebagai fallback.

## Siklus hidup service worker

- Listener dipasang sinkron di top level `background.ts`.
- State penting di `chrome.storage.session/local`; variabel modul hanya deduplikasi request.
- Proteksi tab diserialkan (`pendingUpdate`) agar satu tab tidak melepas wake lock tab lain.
- Keep-alive hanya selama WebSocket lobby terbuka (ping 20 detik).

## Performa

- Loop per-frame dan interval idle di luar halaman fiturnya.
- Tulis DOM HUD hanya bila nilai berubah; `MutationObserver` di-debounce.
- Pemindaian React fiber: 50 ms selama 6 detik setelah pindah rute, lalu 1 detik, berhenti saat tab tersembunyi.

## Keputusan arsitektur

**Build: TypeScript + esbuild**, bukan JS native atau WXT.

| Kriteria | JS native | TS + esbuild (dipilih) | TS + WXT |
| --- | --- | --- | --- |
| Batas modul | konvensi | import eksplisit + tes AST | konvensi folder WXT |
| Tipe | tidak ada | strict | strict |
| Kompleksitas build | nol | ±150 baris, 1 dependensi build | Vite + CLI WXT |
| Tes yang ada (`node:test` + `vm`) | tetap | tetap (bundel per modul) | perlu diadaptasi |
| Kendali manifest/paket | manual | penuh (`createManifest`, `verifyPackage`) | lewat konvensi WXT |
| Runtime | sama | sama | + runtime kecil WXT |

WXT ditolak karena manfaat utamanya (HMR, manifest dari konvensi, dukungan MAIN world) kecil di
sini: MAIN world sudah native di MV3 dan content script tetap butuh refresh tab, sementara biayanya
lock-in konvensi dan rantai Vite.

**Analisis statis: acorn + metafile esbuild**, bukan ESLint. TypeScript 7 tidak menyediakan API
compiler JS yang dibutuhkan `typescript-eslint` (peer `typescript <6.1`), dan aturan yang diperlukan
(batas konteks lintas graf, alur event→API istimewa, kontrak pesan) tidak tersedia sebagai aturan
ESLint biasa. Analisis berjalan di `npm test` tanpa konfigurasi tambahan.

**Breaking distribusi yang disengaja (v3.0.0):** CRX, `update.xml`, dan policy enterprise dihapus.

## Utang teknis

- `mancing/content.js` (6,5 ribu baris, dari 8,2 ribu) masih menggabungkan HUD (`createMancingHUD`
  ±1,3 ribu baris, `updateMancingUI`), loop otomasi, autopilot kemudi, kulkas/tas, dan klien
  lobby (WebSocket/REST) dalam satu closure. Langkah berikutnya: klien lobby dengan state
  eksplisit, lalu autopilot kemudi.
- `game-bridge/page.js` (2,8 ribu) dan `diving/content.js` (2,2 ribu) belum dipecah; futsal masih
  punya varian drag HUD sendiri.
- Tes mancing masih punya 2 eksekusi potongan sumber (`src.slice` + `vm`: kulkas/tas dan render
  plan) dan banyak asersi regex "wiring" pada `content.js`. Asersi itu
  memeriksa teks, bukan perilaku; diganti saat logikanya pindah ke modul.
- 16 file `.js` lama belum TypeScript (`LEGACY_JS`): HUD/loop tiap fitur dan `game-bridge/page.js`.
- Global `window.__KS_*` di dunia halaman bisa dideteksi skrip game.
- `berburu` hanya boot bila halaman pertama kali dimuat di `/berburu` (navigasi SPA ke sana tidak
  menyalakannya); perilaku lama, belum diubah.
- Setelan fitur di `localStorage` origin game.
- Tidak ada tes E2E browser otomatis (keputusan proyek); perilaku di browser diperiksa manual
  lewat daftar smoke test di DEVELOPMENT.md.
