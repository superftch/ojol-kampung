# Arsitektur Extension KampungSebelah Helper

Sumber kanonik untuk struktur, batas konteks eksekusi, kontrak pesan, penyimpanan, dan aturan
dependensi. Aturan yang bisa dicek mesin ditegakkan oleh
[`tests/test-architecture.test.mjs`](../tests/test-architecture.test.mjs) (AST + graf import) dan
[`tests/test-manifest.test.mjs`](../tests/test-manifest.test.mjs) (manifest + isi paket).
Lihat juga [DEVELOPMENT.md](DEVELOPMENT.md), [DISTRIBUTION.md](DISTRIBUTION.md), dan
[SECURITY.md](SECURITY.md).

## Bentuk proyek

- Manifest V3. Seluruh sumber di `src/` adalah ES module TypeScript strict (`allowJs` mati sejak
  Phase 7B); `LEGACY_JS` kosong dan file `.js` baru ditolak tes arsitektur.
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
    shared/                 html.ts (escapeHtml), draggable.ts, lifecycle.ts, globals.d.ts,
                            hud-shell.ts (lipat, log, tone), armed-confirm.ts, tabs.ts,
                            icons/ (Lucide ter-vendor: icon-map.ts, icon-paths.generated.ts,
                            icon.ts, LICENSE-lucide.txt; perbarui lewat `npm run icons`)
    features/<fitur>/       content.ts | page.ts | background.ts | hud.ts | modul murni (.ts)
  tests/                    *.test.mjs, helpers/{bundle,analysis}.mjs, run-tests.mjs
```

## Konteks eksekusi

| Konteks | Entrypoint | Output | Boleh | Tidak boleh |
| --- | --- | --- | --- | --- |
| Service worker | `background.ts` | `background.js` | `chrome.runtime/storage/tabs/power`, `fetch`, `WebSocket` | DOM, `window`, `localStorage` |
| Content script (terisolasi) | `content.ts` | `content.js` + `hud.css` | DOM, `chrome.runtime.{sendMessage,connect,onMessage,…}`, `chrome.storage.local` | API khusus background |
| Dunia halaman (`world: "MAIN"`) | `main-world.ts` | `main-world.js` | objek game, DOM | `chrome.*`, modul `core/` |
| Popup | `popup/index.html` + `popup.ts` (+ `status.ts` murni) | `popup.html` (menautkan `hud.css` untuk token & komponen bersama), `popup.js` | `chrome.tabs/windows/storage` | - |

Kedua content script memakai `run_at: "document_start"`; dunia halaman dimuat Chrome langsung
(tanpa `<script src>` dan tanpa `web_accessible_resources`). `minimum_chrome_version` 120.

Setiap modul fitur `content.*`/`page.*` **bebas efek samping saat di-import** dan mengekspor
`start()`. Entrypoint menyerahkan daftar `[nama, start]` ke `startAll()` (`shared/lifecycle.ts`),
sehingga urutan boot terlihat di satu tempat, kegagalan `start()` satu fitur dicatat tanpa
menghentikan fitur berikutnya, dan tes bisa memuat engine fitur tanpa DOM. Tes arsitektur
memastikan setiap `features/*/content.*` diimpor langsung oleh `content.ts` dan setiap
`features/*/page.*` oleh `main-world.ts`.

### Fitur (`src/features/`)

| Fitur | Isolated world | Dunia halaman | Service worker | Modul murni |
| --- | --- | --- | --- | --- |
| diving | `content.ts` (orkestrasi) + `hud.ts` (markup) | `game-bridge/*` | `background.ts` (OTA, tracker) | `avoid/human/hunt/open/route/shark/seabed.ts`, `hud-model.ts` (parser event & logika tampilan) |
| mancing | `content.ts` (loop, orkestrasi) + `cast.ts`, `game-dom.ts`, `hud-styles.ts` | `game-bridge/*` | `background.ts` (proteksi tab, lobby) | lihat tabel modul mancing di bawah |
| ojol | `content.ts` + `hud.ts` | `game-bridge/ojol-autopilot.ts` | - | `engine.ts` (keputusan & parser), `captcha.ts`, `shops.ts` (klien API toko/SPBU) |
| kebutuhan | `content.ts` (state server, Port relay `ks_kebutuhan_relay`, eksekusi `fetch` same-origin) + `hud.ts` | - | `background.ts` (WebSocket relay `/api/extension/relay`, kontrol `ks_kebutuhan_remote`; token tetap di service worker) | `engine.ts` (metadata & parser state server), `relay-routes.ts` (allowlist relay = `RELAY_ROUTES` server, executor dengan `fetch` disuntikkan) |
| kerja | `content.ts` + `hud.ts` | `game-bridge/*` (`ks_kantor_api_event`) | - | `engine.ts` |
| tpu | `content.ts` + `hud.ts` | `game-bridge/tpu.ts` | - | `engine.ts` (data benda, A*, navigator waypoint) |
| minigame | `content.ts` (orkestrasi) + `hud.ts` (markup/render) | - | - | `engine.ts` |
| presence | `content.ts` (`createPresence` dengan dependensi disuntikkan) | - | - | - |
| futsal | `content.ts` + `hud.ts` (HUD & radar) | `page.ts` (pelacak Stadion, validasi perintah) | `background.ts` (unggah log laga gzip) | `engine.ts`, `snapshot.ts` (parser), `stats.ts`, `control.ts`, `recorder.ts` (event + frame 10 Hz satu laga) |
| berburu | `content.ts` + `hud.ts` | `page.ts` | `background.ts` (OTA angka taktik & ekonomi) | `engine.ts` (keputusan auto-buru, tuning OTA, gerbang perintah, jeda WASD), `ballistics.ts`, `nav.ts` |
| airsoft | `content.ts` (orkestrasi) + `hud.ts` (markup/render) | `page.ts` | - | `engine.ts` |
| today (R7A.2) | `content.ts` (bagian Overview "Today" lewat `host.registerSection`; GET baca-saja same-origin saat Overview dibuka bila data > 60 s, cooldown 15 s, Refresh manual; tanpa polling latar) | - | - | `status.ts` (dipindah dari popup: parser status harian, `mergeDailyStatus` menjaga data lama & menandai basi, `describeTodayLoad`). Boleh mengimpor `kebutuhan` (`ALLOWED_CROSS_FEATURE`) |
| game-bridge | - | `page.ts` (boot) + modul per game: `prototype-hooks.ts`, `fetch-observer.ts`, `kru-log.ts`, `diving-autopilot.ts`, `diving-wallhack.ts`, `ojol-autopilot.ts`, `tpu.ts`; `globals.ts` satu-satunya pemilik `window.__KS_*` bridge | - | `guards.ts`, `fiber.ts`, `pancing-fetch.ts`, `diving-scene.ts`, `mancing-engine.ts`, `mancing-boats.ts` |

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
| `game-dom.ts` | `GAME_SEL` (satu-satunya sumber selector `data-testid` game) + baca DOM game: panel penghalang, stok umpan, Sonar | - |
| `sheet-actions.ts` | alur async sheet game: toko umpan (pakai/beli), ganti joran, auto-upgrade joran & pendingin; `waitFor` sheet, selalu ditutup | - (flag pending dimiliki pemanggil, dilepas di `finally`) |
| `game-api.ts` | klien API game same-origin (`get` no-store, `post` JSON, galat server jadi `Error`) | - |
| `lobby-controller.ts` | sesi lobby Host/tamu: heartbeat REST/WebSocket, gabung/keluar/scan, undang & ACC anggota | `LobbyState`, heartbeat, socket (`chrome.*` disuntikkan dari `content.ts`) |
| `hud-styles.ts` | CSS HUD | - |
| `lobby-protocol.ts` | versi protokol lobby (dicek terhadap server) | - |
| `lobby-rules.ts` | payload heartbeat Host/tamu, kursi tamu, sesi tersimpan, URL WebSocket, tafsiran balasan (426/403/404 + masa tenggang) | - |
| `lobby-transport.ts` | klien REST lewat `ks_mancing_lobby_req`; WebSocket lewat Port dengan ping, backoff 1–30 dtk, penolakan protokol (4426/4403) | Port, status terbuka, timer ping & sambung ulang, backoff (`createLobbySocket`) |
| `kulkas.ts` | inventory Tas ikan & Kulkas: muat, jual/makan massal, pindah/ambil/buang, jual Tas Harian | state inventory, pilihan, status aksi, `noFridge` (`createKulkasStore`) |
| `kulkas-panel.ts` | render & pengikatan tombol tab Ikan | - (membaca state store) |
| `hud.ts` | markup HUD (`renderMancingHudMarkup`), daftar tab | - |
| `lobby-panel.ts` / `crew-panel.ts` | parser data lobby & kru dari server, view model + render panel Lobby/Kru | - |
| `autopilot.ts` | rencana langkah kemudi (proporsional, hindari dinding, balik polaritas) | state kemudi eksplisit (`createSteerState`) |
| `plan.ts` | baris "Plan" per Template | - |
| `api.ts` / `profile.ts` / `stats.ts` / `catch-rules.ts` | parser `/api/pancing`, `/api/pancing/kru`, `/api/teman`, `/api/game/me`, statistik harian tersimpan, klasifikasi umpan hilang & detail event lemparan | - |

Pengendali dengan state dibuat lewat pabrik (`createCastScheduler`, `createBoatToolsGuard`,
`createProtectionSync`, `createLobbySocket`, `createLobbyRestClient`, `createKulkasStore`) yang
menerima dependensinya (`chrome`, `fetch`, timer, render) secara eksplisit; `content.ts` hanya
menyambungkan konfigurasi & pembaca DOM ke sana. `content.ts` tinggal pengikatan HUD &
`updateMancingUI`, loop otomasi 40 ms, penerapan kemudi, state sesi lobby (`LobbyState`: peran,
kode, token, daftar tamu) dan orkestrasi heartbeat, dengan state bertipe (`CrewState`,
`LiveShip`, `PancingProfile`).

Konfigurasi persisten (`mancingConfig`, disimpan lewat `settings.ts`) terpisah dari state transien
(`kulkasStore.state`, `lobbyState`, state socket di `createLobbySocket`, state lemparan); hanya
sesi lobby (`ks_mancing_lobby_session`) dan posisi HUD yang ikut disimpan selain setelan.

HUD yang bisa digeser memakai `shared/draggable.ts` (diving, mancing, futsal, ojol, tpu) dengan
kunci posisi lama. kebutuhan, kerja, dan berburu sengaja memakai drag lokal karena aturan clamp
atau format simpanannya (`{x,y}` berburu) tidak bisa disamakan; listener drag-nya tetap
didaftarkan ke lifecycle atau hanya di elemen header, jadi tidak ada listener `window` yang bocor.

### Tema tampilan (R4)

`shared/theme.ts` murni (tanpa `chrome.*`; storage disuntikkan) dan dipakai dua konteks:

- **Content script:** `startTheme()` di `entrypoints/content.ts` adalah entri pertama `startAll`.
  `startThemeSync` membaca `ks_ui_theme`, menulis satu atribut `data-kp-theme` pada `<html>`
  halaman game, lalu mendengar `chrome.storage.onChanged` (area `local`, kunci tema saja). Semua
  HUD (yang sudah ada maupun yang dipasang nanti) mengikuti karena token di `hud.css` dicakup ke
  `.ks-hud`; tidak ada fitur yang membaca tema. Disposer melepas listener.
- **Popup:** `applyMirroredTheme` (mirror `localStorage` origin extension) sebelum paint, lalu
  `bindAppearance` membaca/menyimpan kanonik lewat `chrome.storage.local`. Popup tidak memakai
  `onChanged` (allow-list API popup tidak berubah): pemilik pilihan ada di popup itu sendiri.
- Pesan, service worker, dan dunia halaman tidak terlibat; sinkron lintas tab murni lewat event
  storage.
- **R7A.2 / R8:** pemilik pilihan tema adalah workspace **Settings › Appearance** (content script,
  kunci yang sama); popup remote hanya menerapkan mirror + membaca kanonik (`syncPopupTheme`).
  R8 (v4.0.0) menghapus saklar `WORKSPACE_ENABLED`, `bindAppearance`, dan tab popup lama; pemulihan
  versi sebelumnya lewat tag `backup/20261205-r8-pre-cleanup` atau ZIP v3.7.0.

### Popup remote & workspace (R7A.2)

- `entrypoints/popup/remote.ts` (murni, API disuntikkan): `collectRemote` (satu `KS_GET_RUN_STATES`
  per tab game; tab yang tidak menjawab → `states: null`), `describeRemote` (koneksi, grup per tab,
  aksi utama open/reload/create), `runPrimary`, `renderRemoteGroups` (DOM lewat `textContent`).
  Popup juga melakukan satu GET auth (`/api/kebutuhan`, satu origin). Tanpa timer.
- `shared/workspace/open-request.ts`: popup meminta tab game membentangkan workspace lewat
  `KS_OPEN_WORKSPACE { activity? }` (dijawab `{ opened }`, sender = extension ini), atau — untuk tab
  baru/di-reload — lewat `chrome.storage.local["ks_workspace_open_request"] = { at, activity? }`
  yang diambil sekali oleh workspace pertama dalam 60 s lalu dikosongkan. Murni presentasi: tidak
  memulai/menghentikan mesin.
- **R7B:** `HudPanel.route` (path rute halaman terbukti: `/mancing`, `/diving`, `/berburu`, `/airsoft`) →
  `noticeLinkFor(id, origin, pathname)` di `shared/workspace/deferred.ts` membuat tautan biasa "Go to <area>"
  di pemberitahuan di luar rute (deferred, dan pemberitahuan Airsoft sendiri). Tidak ada pesan atau `chrome.*`.
  `anchorPanel(..., obstacles)` membatasi tepi bawah lembar di atas kontrol bawaan di bagian bawah kolomnya
  (navigasi bawah), minimum `PANEL_MIN_HEIGHT`; `measureNativeLayout` tidak menghitung `<header>` di dalam
  `.ks-hud` sebagai bilah atas game.
- `WorkspaceHost.registerSection({ id, order, mount })`: fitur menyumbang bagian Overview tanpa
  shell mengimpor fitur (dipakai `today`). `WorkspaceActivity.runBadge: "shell"` meminta shell
  menampilkan lencana eksekusi di baris judul (Berburu, Airsoft).
- Settings workspace memiliki Appearance, Behaviour (Follow game, Stay online
  `ks_presence_toa_enabled`), Positions (`resetHudPositions` lokal dari `positionEntries()` di
  `shared/hud-registry.ts`) dan About.

### Siklus hidup runtime fitur

`shared/lifecycle.ts` (`createLifecycle`) memiliki sumber daya berumur panjang: listener
`window`/`document`, interval, timeout, dan penutup lain (Port/socket lobby, listener resize dari
`makeDraggable`). Setiap `start()` fitur mengembalikan `stop()` yang melepas semuanya, mencabut HUD
miliknya, dan melepas input yang sedang ditahan (joystick futsal, stick tpu, jalan/bidik berburu,
autopilot ojol/mancing). game-bridge juga memulihkan `window.fetch`, menjadikan hook prototipe
pass-through, dan membersihkan mesh/overlay. `startFeature(body)` membuat lifecycle fitur dan,
bila badan `start()` melempar di tengah boot, melepas sumber daya yang sudah terdaftar sebelum
galat diteruskan ke `startAll()` (ditegakkan tes arsitektur). `startAll()` menggabungkan semua disposer menjadi satu
`stop()` (urutan terbalik, aman dipanggil berulang); produksi tidak memanggilnya karena content
script dan dunia halaman hidup selama tab, jadi `stop()` dipakai tes dan diagnosis. Listener pada elemen HUD ikut hilang bersama
elemennya. Tes boot (`test-lifecycle`, `test-diving-hud-ui`) menjalankan `start()` asli lalu
memastikan `stop()` tidak menyisakan listener atau interval. Analisis kontrak event mengenali
`life.listen(target, "ks_…", fn)` sama seperti `addEventListener`.

### Migrasi TypeScript & uji diferensial

Modul murni diving (`avoid`, `human`, `hunt`, `open`, `route`, `shark`) dan `futsal/engine.ts`
dimigrasi di Phase 4 dan dibandingkan dengan versi JS lama lewat fuzz diferensial (±70 ribu kasus
diving, 24 ribu shark, 3.600 route, 240 ribu futsal). Keluaran identik **kecuali tiga perbaikan
yang disengaja**, semuanya hanya untuk data rusak/tidak lengkap:

- `hunt`: ikan berjenis `"__proto__"` dulu mendapat `Object.prototype` sebagai harga; kini 0.
- `futsal`: kecepatan lawan yang hilang di satu sumbu kini dianggap 0, bukan menghasilkan `NaN`.
- `avoid`: daftar batu yang hanya berisi entri sampah kini diperlakukan sebagai tanpa batu.

`diving/seabed.ts` (Phase 6) dibandingkan dengan kode lama di `content.js` untuk 4 tanggal dan
2.000 titik kedalaman: identik; nilai acuan disimpan di `tests/test-diving-seabed.test.mjs`.
Modul lain hasil pemisahan (lobby, kulkas, `mancing-boats`) dipindah tanpa mengubah logika dan
dijaga tes perilaku, bukan fuzz.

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
6. Service worker tanpa global DOM. Modul murni (daftar `PURE_MODULES` per fitur) tanpa `chrome`
   maupun DOM; file yang tercatat wajib ada.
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
13. Tanpa file `.js` di `src/` (`LEGACY_JS` kosong dan hanya boleh berkurang).
14. Setiap `features/*/(content|page).ts` boot lewat `startFeature` (kecuali presence, yang
    memiliki timer/listener lewat dependensi suntikan).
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
| `ks_berburu_get_config` | frame utama `/berburu` | - | config OTA tervalidasi (`isValidBerburuConfig`: tabel angka) atau `null` |
| `ks_mancing_lobby_req` | halaman game | URL lewat `isAllowedLobbyUrl` | `{ ok, status, data?, error? }`; `403`/`400` |
| `ks_mancing_protection` | frame utama tab game (aktif hanya dari `/mancing`) | `active` boolean | `{ antiSleep, antiReload }` atau `null` |

Port `ks_mancing_lobby_ws` (`LOBBY_WS_PORT`): frame utama halaman game saja; pesan lewat
`parseLobbyPortRequest`; path WebSocket dibatasi regex; Port putus → WebSocket ditutup, klien
kembali ke polling REST. Protokol lobby: `LOBBY_PROTOCOL_VERSION` di
[`features/mancing/lobby-protocol.ts`](../src/features/mancing/lobby-protocol.ts), wajib sama dengan
server (dicek `tests/unit/test_extension_lobby_protocol.py`).

Popup → semua tab game (dijawab content script, hanya bila `sender.id` = extension ini):
`KS_GET_RUN_STATES` → snapshot status eksekusi di memori tab (`shared/run-state.ts`), dan
`KS_RESET_HUD_POSITIONS { keys }` → reset posisi HUD lewat jalur `makeDraggable`; hanya kunci
posisi di `shared/hud-registry.ts` yang diterima (`shared/hud-reset.ts`).
R7A.2: `KS_OPEN_WORKSPACE { activity? }` → `{ opened }` (`shared/workspace/open-request.ts`,
`activity` divalidasi `^[a-z]{1,20}$`).

CustomEvent `ks_*` antar-dunia diperlakukan tak tepercaya (lihat SECURITY.md).

## Penyimpanan

| Lokasi | Isi | Catatan |
| --- | --- | --- |
| `chrome.storage.local` | visibilitas HUD, cache OTA `ks_diving_ota_config` dan `ks_berburu_ota_config` (TTL 5 menit), presence `ks_presence_toa_*`, setelan popup, tema `ks_ui_theme` (`"light"`/`"dark"`), cache Today `ks_popup_daily_status` (kunci lama, kini ditulis fitur `today`), permintaan buka `ks_workspace_open_request` (`{ at, activity? }`, sekali pakai, ≤ 60 s) | tidak terlihat halaman |
| `localStorage` origin extension (popup) | `ks_ui_theme_mirror`: salinan tema untuk diterapkan sebelum paint pertama | bukan sumber kebenaran; dikoreksi dari `ks_ui_theme` |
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
- Loop 16 ms `futsal/page.ts` hanya penuh selama elemen futsal ada di DOM; di halaman lain memindai
  tiap 30 tick (~480 ms).
- Tulis DOM HUD hanya bila nilai berubah; `MutationObserver` di-debounce.
- Pemindaian React fiber: 50 ms selama 6 detik setelah pindah rute, lalu 1 detik, berhenti saat tab tersembunyi.

## Verifikasi manusia

Tantangan verifikasi game (kode cek pengemudi ojol, respons 428 kantor) selalu diselesaikan pemain.
Extension hanya mendeteksi bahwa verifikasi tampil, menghentikan otomasi fitur itu, dan menampilkan
status di HUD; tidak ada modul yang membaca gambar/teks tantangan, mengisi jawaban, mengeklik tombol
kirim, atau mengatur jeda agar verifikasi tidak terpicu. Penolakan server juga dihormati: auto-farm
minigame berhenti pada HTTP 401/403/428/429 atau hasil yang ditolak validasi dan baru jalan lagi bila
pemain memulainya. Lihat [SECURITY.md](SECURITY.md).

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

- `mancing/content.ts` (4,1 ribu baris) masih satu closure `boot`: pengikatan HUD &
  `updateMancingUI` (~500 baris), loop 40 ms (hanya di `/mancing`) dengan mesin fase lemparan,
  loot, autopilot, dan kru. Alur toko/kapal sudah di `sheet-actions.ts` dan sesi lobby di
  `lobby-controller.ts`. Langkah berikutnya: view model `updateMancingUI`, controller kru, lalu
  mesin fase lemparan.
- 71 asersi regex di `test-mancing-engine` masih membaca teks `mancing/content.ts` (21 pembacaan)
  untuk wiring yang belum punya modul murni (alur Numpang, path API teman, guard reel, fallback fase
  lemparan, trim tas, ganti joran Ternak, tabel riwayat). Diganti saat logika itu keluar dari
  closure. Tes lain tidak lagi membaca teks sumber fitur (kecuali `airsoft` yang menggabungkan
  sumbernya untuk satu cek dan `popup/index.html`).
- File besar lain: `diving/content.ts` (1,6 ribu; radar & render statistik),
  `berburu/page.ts` (1,4 ribu), `game-bridge/diving-autopilot.ts` (1,2 ribu; fungsi tick berbagi
  state closure).
- `game-bridge` mengirim `ks_diving_tick` tiap 50 ms di semua halaman game (beban kecil; tidak
  diubah karena HUD diving bergantung pada ritme itu).
- Handler `onclick`/`onchange` pada elemen HUD mancing tidak didaftarkan ke lifecycle; ikut hilang
  bersama HUD saat `stop()`.
- Bug lama yang sengaja dipertahankan (memperbaikinya mengubah perilaku otomasi):
  `nearestFallbackShell` diving membandingkan `a.z` di kedua sisi; refill bengkel ojol tidak pernah
  terpicu karena runtime mengirim bar `kondisi` sedangkan engine membaca `kendaraan`.
- Global `window.__KS_*` di dunia halaman bisa dideteksi skrip game.
- `berburu` hanya boot bila halaman pertama kali dimuat di `/berburu` (navigasi SPA ke sana tidak
  menyalakannya); perilaku lama, belum diubah.
- Setelan fitur di `localStorage` origin game.
- Tidak ada tes E2E browser otomatis (keputusan proyek); perilaku di browser diperiksa manual
  lewat daftar smoke test di DEVELOPMENT.md.
