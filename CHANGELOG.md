# Changelog

Semua perubahan penting pada proyek **Ojol KampungSebelah** (`ojol-automation` & extension **KampungSebelah Helper** di `tools/chrome-diving-radar/`) didokumentasikan di file ini berdasarkan riwayat commit Git dari awal (`2026-11-10`) hingga versi saat ini (`v2.29.4`, `2026-12-02`).

> **Catatan:** Versi `0.1.0` pada `pyproject.toml` digunakan untuk paket Python backend/worker, sedangkan versi rilis fitur mengikuti Semantic Versioning pada `tools/chrome-diving-radar/manifest.json` sejak platform web dan extension dirilis.

---

## [Unreleased]

## [5.4.0] — Extension v5.4.0 — 2026-12-05

Naik MINOR: fitur baru yang terlihat pengguna (tab Mutiara, switch Stay on Pulau Seberang) plus perbaikan,
tanpa perubahan breaking atau perubahan protokol lobby (`LOBBY_PROTOCOL_VERSION` tetap).

### Diving (extension)
- **Tab Mutiara baru**: potensi mutiara (300/100 koin) dipindah dari Overview ke tab sendiri, digabung dengan
  kuota hari ini (temuan server semua pemain), jadwal spawn per jendela WIB (Spawned / Open · % / Upcoming),
  hitung mundur reset 00:00 WIB, dan daftar penemu mutiara (dipindah dari History).
- **Peluang mutiara dihitung ulang**: tiap jendela spawn diperlakukan sebagai peluang Bernoulli (menit acak
  seragam), lalu dikondisikan pada jumlah temuan server `mutiara.ketemu` (kolam bersama). Mutiara yang tidak
  tercatat di tracker tetap dihitung; tracker hanya membagi kategori bila tidak melebihi jumlah server.
  Ditambah "Chance a Mutiara is waiting now".
- **Fix tracker**: dialog mutiara game yang masih terbuka tidak lagi membuat setiap kerang berikutnya tercatat
  berisi mutiara; catatan ganda per kerang digabung. Nama penemu kini nickname pemain (`/api/game/me`),
  bukan nama tempat "Diving Laut Seberang" (baris lama tampil Anonymous).
- **Fix Fish only**: mematikan "Fish only" saat autopilot sedang memburu target ikan-saja kini langsung
  melanjutkan ke kerang berikutnya di rute (atau berhenti bila tidak ada), bukan terus memburu ikan.

### Perjalanan pulau (extension)
- **Pilihan tetap di Pulau Seberang**: tawaran tiket kapal/pesawat ke Pulau Seberang (Diving, Hutan Buru Seberang)
  kini punya switch **Stay on Pulau Seberang** (tersimpan, bawaan mati). Bila aktif, saat tiba extension menandai
  pemain di Pelabuhan Pulau Seberang seperti tiket game sendiri, jadi tombol **Pulang** aktivitas kembali ke peta
  pulau, bukan langsung ke rumah. Bila mati, perilaku lama (Pulang = ke rumah). Bukti statis bundle 4 Des 2026.

## [5.3.1] — Extension v5.3.1 — 2026-12-05

Naik PATCH: perbaikan tata letak tanpa fitur baru, perubahan breaking, atau perubahan protokol lobby
(`LOBBY_PROTOCOL_VERSION` tetap, izin `manifest` tidak berubah).

### Diperbaiki
- **Workspace › pemberitahuan di atas tab** (sesi web kedaluwarsa, onboarding/pairing, update): kini sejajar
  dengan inset 12px tab dan konten, diberi jarak sebelum tab, dan judulnya di baris sendiri agar lebih mudah dibaca.
- **Kerja › kartu pekerjaan**: nama Kantor di baris sendiri, profesi · jam kerja satu baris meta di bawahnya;
  alasan tutup/libur dan "Opens in ~…" kini di baris terpisah (ikon kunci rata atas), statistik sesi diberi jarak.

## [5.3.0] — Extension v5.3.0 — 2026-12-05

Naik MINOR: fitur baru yang terlihat pengguna (tab **Otomatis** di aktivitas Ojol untuk Auto Ojol web) dan aturan
status web vs extension yang baru, tanpa perubahan breaking (API `/api/extension/kebutuhan/*` hanya menambah field
`session`, `LOBBY_PROTOCOL_VERSION` tetap, izin `manifest` tidak berubah).

### Diubah
- **Ojol › tab Kendarai / Otomatis**: Auto Ojol worker web pindah dari panel Kebutuhan ke aktivitas Ojol. Tab
  **Kendarai** = mesin di tab game (seperti sebelumnya); tab **Otomatis** = Auto Ojol server, sama dengan tombol
  Jalankan Ojol di web: Start/Stop di sini langsung menyalakan/mematikan di web (Connect + cookie tersinkron
  wajib), meter dari server, dan toggle "Keep running when the game is closed". Satu mode per akun: Start
  Kendarai terkunci selama Otomatis berjalan dan sebaliknya. Panel Kebutuhan kini hanya punya toggle keep-running
  untuk Kebutuhan sendiri.
- **Aturan status web vs extension (Auto Ojol & Auto Kebutuhan)**: Start/Stop dari web selalu menang dan tidak
  pernah terikat game; Stop dari extension selalu ikut menghentikan di web. Start dari extension hanya menimpa
  status web bila "Keep running when the game is closed" ON. Bila OFF, run itu menjadi sesi game (`game-session.json`):
  saat game ditutup (tenggang 90 dtk) worker benar-benar menghentikannya, status web kembali OFF, dan tidak menyala
  lagi sendiri saat game dibuka. Menggantikan perilaku v5.1.0 yang hanya menjeda dan juga ikut menjeda run dari web.

## [5.2.1] — Extension v5.2.1 — 2026-12-05

Naik PATCH: perbaikan bug tanpa fitur baru, perubahan breaking, atau perubahan protokol lobby
(`LOBBY_PROTOCOL_VERSION` tetap, izin `manifest` tidak berubah).

### Diperbaiki
- **Sambung ulang otomatis ke ojol.jnck.pl**: semua request extension ke server (Kebutuhan/Otomatis, akun web,
  config OTA, update check, statistik diving, upload futsal, lobby Mancing) kini mencoba ulang galat sementara
  (Cloudflare 52x, 502/504, jaringan putus) dengan exponential backoff + jitter, maksimal ~20 dtk per request.
  Request yang tidak aman diulang (POST lobby/telemetri) hanya diulang bila Cloudflare memastikan request belum
  sampai ke server. Pesan galat Cloudflare tidak lagi muncul di log; gantinya "Server unavailable. Try again
  shortly." WebSocket relay & lobby tetap memakai backoff sambung ulangnya sendiri.

## [5.2.0] — Extension v5.2.0 — 2026-12-05

Naik MINOR: fitur baru yang terlihat pengguna (`Activities -> Usaha` lengkap dengan filter `Below Tahap 4`,
`Go to location`, `Start upgrade` vs `Speed up · Percepat`, tab `Expand` beserta `Find empty plot` via
`world.plots`, tab `Suppliers` #359, dan Workspace `Wide` mode `560px`) tanpa perubahan breaking atau protokol
lobby (`LOBBY_PROTOCOL_VERSION` 2, `manifest` izin tidak berubah).

### Ditambahkan
- **Manajemen Usaha di Extension (`Activities -> Usaha`)**: dukungan pengelolaan 30+ usaha di Workspace
  Kampung Pocket Lite, dengan mode panel lebar opsional (`380px` ↔ `560px` ter-clamp viewport), filter
  `Below Tahap 4` / `Needs stock`, `Go to location` ke peta 3D via `game-bridge`, deteksi proses
  upgrade/bangun (`me.business` & cek live `GET /api/game/me?biz={id}`) yang membedakan tegas antara
  **Start upgrade** (`POST /api/businesses/{id}/upgrade`) vs **Speed up · Percepat** (`POST /api/speedup`,
  dengan biaya sesuai sisa waktu) melalui konfirmasi aman `armedConfirm`, `Collect` / `Collect all` /
  `Restock all` (Warga Plus), tab `Expand` (daftar jenis usaha yang belum dimiliki beserta biaya/skill/kavling
  + `Find empty plot` dengan fallback `world.plots` + `onSelect`), dan tab `Suppliers` (#359) untuk mengatur
  persentase harga produsen (`80%–130%`, individual & massal) serta memilih pemasok milik sendiri
  (`Use own suppliers` dengan prioritas stok > 0 lalu termurah/terdekat).

## [5.1.0] — Extension v5.1.0 — 2026-12-05

Naik MINOR: toggle baru yang terlihat pengguna (Keep running when the game is closed, Auto Ojol web di panel
Kebutuhan). Tidak ada izin extension baru; protokol lobby Mancing (`LOBBY_PROTOCOL_VERSION` 2) dan protokol relay
tidak berubah. Termasuk refactor internal `d67f70c` (hapus kode kemudi Ojol yang tidak terpakai).

### Ditambahkan
- **Kebutuhan › "Keep running when the game is closed"**: toggle per fitur web (Auto Kebutuhan dan Auto Ojol web).
  Default ON (perilaku lama). Saat OFF, worker server menjeda fitur itu selama tidak ada tab game yang tersambung
  lewat extension (tenggang 90 dtk untuk muat ulang), lalu melanjutkannya sendiri saat game dibuka lagi. Setelan
  Auto tidak diubah; trip Ojol yang sedang berjalan tetap diselesaikan. Disimpan di `keep-running.json` akun.
- **Kebutuhan › Auto Ojol (web)**: menyalakan/mematikan Auto Ojol worker server (mode Otomatis) dari extension,
  dengan syarat yang sama seperti Kebutuhan (akun web tertaut + cookie game tersinkron). Tidak bisa dinyalakan
  selama Ojol extension berjalan di tab itu, dan Ojol extension berhenti sendiri bila Auto Ojol web sudah aktif.

## [5.0.3] — Extension v5.0.3 — 2026-12-05

Naik PATCH: perbaikan perilaku Auto Ojol dan penempatan workspace tanpa fitur/toggle baru. Tidak ada izin extension
baru; protokol lobby Mancing tidak berubah (`LOBBY_PROTOCOL_VERSION` 2).

### Diubah
- **Auto Ojol mode Kendarai tidak lagi berkedip/spam klik**: content script tidak lagi mencocokkan tombol lewat
  teks longgar ("Jalan", "kiri", "putar") yang bisa mengklik tombol web lain; mode kendarai dikenali dari
  `data-testid` resmi game dan start/stop autopilot hanya dikirim saat berubah.
- **Auto-pilot Ojol memakai pathfinder jalan**: menyetir lewat kemudi bawaan game (tanpa teleport posisi atau
  menahan W), mencari jalan terdekat dengan BFS di graf jalan game, mengantre belok/putar balik sebelum
  persimpangan, dan mengerem agar berhenti di tujuan. Butuh pengaturan Kendali game = Tombol.
- **Workspace Pocket mengalah ke panel samping game**: saat panel game (mis. Kerja › Ojol desa) terbuka dan
  tertutup lembar Pocket, lembar dilipat ke dock dan dibuka lagi saat panel game ditutup.

## [5.0.2] — Extension v5.0.2 — 2026-12-05

Naik PATCH: perbaikan perilaku pemberitahuan sesi web tanpa fitur baru. Tidak ada izin extension baru; protokol lobby
Mancing tidak berubah (`LOBBY_PROTOCOL_VERSION` 2).

### Diubah
- **Pemberitahuan "Web session expired" di workspace**: tombol Sync cookie hanya muncul bila akun game yang login
  di browser ini (dari `/api/game/me`) termasuk akun yang sesinya kedaluwarsa. Bila yang kedaluwarsa akun lain,
  pemberitahuan menjadi informasi saja (tanpa tombol) dan menjelaskan akun yang sedang login serta cara
  memperbaruinya.

## [5.0.1] — Extension v5.0.1 — 2026-12-05

Naik PATCH: perbaikan perilaku auto-hunt Berburu tanpa fitur baru. Tidak ada izin extension baru; protokol lobby
Mancing tidak berubah (`LOBBY_PROTOCOL_VERSION` 2).

### Diubah
- **Auto-hunt Berburu melewati satwa di seberang sungai**: satwa yang terpisah sungai dari warga tidak lagi dipilih
  sebagai target, termasuk saat tepi terdekatnya masih dalam jarak tembak, karena bangkainya tidak bisa diambil.
  Auto-hunt tidak lagi menunggu di tepi; bila hanya tersisa satwa seberang, statusnya menjelaskan alasannya.

## [5.0.0] — Extension v5.0.0 — 2026-12-05

Naik MAJOR: cara pakai berubah. Auto kebutuhan di extension kini wajib extension tertaut ke akun web (mode guest
tidak bisa lagi memakainya), mesin auto kebutuhan lokal dihapus (ambang ikut server), dan *Refill between orders*
Auto Ojol extension tidak bisa dimatikan lagi. Selain itu ada fitur baru (link auto-connect, toggle kebutuhan
Ojol, Auto Listrik di extension) dan perbaikan performa dashboard. Tidak ada izin extension baru. Protokol lobby
Mancing tidak berubah (`LOBBY_PROTOCOL_VERSION` 2).

### Ditambahkan
- **Connect lewat link auto-connect (kode jadi cadangan)**: *Connect* di extension langsung membuka
  `/extension/connect?pair=…` di tab baru. Setelah login (bila perlu), pengguna cukup menekan *Hubungkan extension
  ini* sekali. Link sekali pakai, disimpan ter-hash, hanya berlaku dari jaringan yang sama dengan extension yang
  memulai pairing (IPv4 sama / IPv6 /64 sama), dan token link hanya ada di service worker. Bila link ditolak
  (jaringan lain/kedaluwarsa), halaman beralih ke input kode yang tetap ditampilkan di workspace.
- **Auto kebutuhan butuh extension tertaut**: saat belum tertaut, tombol panel Kebutuhan menjadi *Connect* dan
  memulai pairing; panel membaca ulang state segera setelah akun web berubah.
- **Kebutuhan Ojol (Bensin/Mesin/Kuota) punya toggle sendiri** di web (*Auto Bensin/Mesin/Kuota*) dan panel Kebutuhan
  extension (grup *Ojol needs*), kunci `bensin`/`kendaraan`/`kuota` di `auto-settings.json` (default mati). Tanpa
  Auto Ojol, worker mengisi resource yang togglenya ON saat di bawah ambang.
- **Auto Listrik** bisa diatur dari panel Kebutuhan extension (sama dengan toggle web).
- **Backup state runtime**: `scripts/backup-state.sh` (snapshot SQLite konsisten via online backup API +
  file runtime, retensi lokal, salin offsite opsional via rclone) beserta panduan cron dan restore.

### Diubah
- **Auto kebutuhan satu sumber kebenaran (worker server)**: logika auto kebutuhan hanya ada di worker Python.
  Selama extension tertaut dan tab game terbuka, request game alur kebutuhan dikirim **lewat browser pengguna**
  (relay: worker → `relay.sock` control app → WebSocket `/api/extension/relay` → tab game, `fetch` same-origin).
  Tanpa tab game, worker kembali request langsung dari server. Allowlist relay sama di
  `app/integrations/kampung/relay.py` dan `extension/src/features/kebutuhan/relay-routes.ts` (ditegakkan tes).
  POST yang terputus di tengah relay tidak diulang langsung; hasilnya diperlakukan belum pasti dan direkonsiliasi journal.
- **Panel Kebutuhan extension = setelan web**: Start/Stop dan toggle per kebutuhan menulis `auto-settings.json`
  akun yang sama dengan dashboard (`POST /api/extension/kebutuhan/state|control`, akun dicocokkan lewat hash
  cookie sesi game). Status menampilkan di mana auto kebutuhan berjalan (*this browser* / *server*).
- **Auto Ojol memaksa kebutuhan Ojol** (web & extension, mesin berbeda, perilaku sama): selama Auto Ojol menyala,
  Bensin/Mesin/Kuota selalu diisi. Opsi *Refill between orders* di Auto Ojol extension kini terkunci ON. Toggle
  kebutuhan Ojol di web/extension tampil terkunci ON selama Auto Ojol web menyala.
- Toggle Auto web dan panel extension memakai satu fungsi server (`apply_auto_flag`: syarat Auto Ojol, interaksi Jaga).
- **Live stream dashboard lebih hemat CPU**: `/api/dashboard/stream` membangun payload sekali per interval untuk
  semua tab milik pengguna yang sama, mengirim ulang hanya saat isinya berubah (atau tiap 15 detik), dan
  pencarian sesi tidak lagi memblokir event loop. Tab dashboard yang tersembunyi menutup stream-nya dan
  memuat ulang data saat terlihat lagi.
- **Siklus Job/Land Sniper**: akun yang jadwal cek berikutnya belum tiba dilewati sebelum membaca SQLite dan
  file konfigurasi, sehingga loop supervisor 2 detik tidak lagi membaca ulang semua akun.

### Dihapus
- Mesin auto kebutuhan lokal extension (`features/kebutuhan/actions.ts`, evaluator/solver di `engine.ts`) beserta
  input ambang lokal dan tombol *Check and refill now*. Ambang mengikuti server.

## [4.1.0] — Extension v4.1.0 — 2026-12-05

Naik MINOR: fitur baru yang terlihat pengguna (cek versi, akun web & Sync cookie) dan tetap kompatibel.
Extension menambah izin `cookies`, jadi Chrome meminta persetujuan izin baru saat update. Protokol lobby
Mancing tidak berubah (`LOBBY_PROTOCOL_VERSION` 2).

### Ditambahkan
- **Cek versi extension**: Settings › About menampilkan baris *Latest* (versi build terbaru dari
  `GET /api/extension/info`, status *Up to date* / *Update available*). Bila versi terpasang lebih lama,
  workspace dan popup menampilkan peringatan *Update available* dengan tautan *Download update*
  (`/download/extension.zip`). Service worker menyimpan hasil cek di `ks_extension_update` (cache 1 jam,
  fallback ke hasil terakhir saat offline); pesan runtime baru `ks_extension_latest`.
- **Akun web ojol.jnck.pl di extension**: onboarding di workspace (*Connect* atau *Use as guest*). Connect memakai
  pairing kode: extension menampilkan kode, pengguna yang login di web memasukkannya di `/extension/connect`,
  lalu extension menerima token sendiri (password tidak diketik di extension; *Disconnect* mencabut token).
  Settings › About menampilkan *Account* (*Verified · username*, *Pending approval*, *Guest*) beserta status
  sesi tiap akun game di web.
- **Sync cookie**: bila sesi akun game di web kedaluwarsa atau ditolak game, workspace (dan popup) menampilkan
  peringatan *Web session expired* dengan tombol *Sync cookie*. Extension membaca cookie sesi game di browser
  (izin baru `cookies`, Chrome meminta persetujuan saat update) dan server merekonsiliasi ke akun yang sudah
  ada (cookie sama → nickname profil → satu-satunya akun draf); akun game yang belum terdaftar di web ditolak.
- Server: endpoint `/api/extension/pair/{start,poll,approve}`, `/api/extension/me`, `/api/extension/unlink`,
  `/api/extension/cookie-sync`, halaman `/extension/connect`; worker menandai `http-session.rejected` saat game
  menolak cookie terpasang (401, atau 403/3xx pada `/api/game/me`; berisi hash cookie itu) sehingga status web
  menjadi *Sesi kedaluwarsa* sampai cookie lain dipasang.
- **Kelola extension terhubung (web)**: halaman `/extension/connect` kini juga menampilkan daftar extension yang
  terhubung (label browser · OS, waktu terhubung & terakhir dipakai) dengan tombol *Putuskan* per extension dan
  *Putuskan semua* (`GET /api/extension/tokens`, `POST /api/extension/tokens/revoke`, JSON saja). Dashboard
  menautkannya dari panel unduh extension. Login dari halaman ini kembali ke `/extension/connect` (`next`
  hanya dari daftar tetap, tanpa open redirect); pengguna yang menunggu persetujuan mendapat pesan yang jelas.
- Keamanan: aksi akun web di workspace hanya menerima klik pengguna asli (`isTrusted`); kode pairing ditampilkan
  di shadow root tertutup sehingga skrip halaman game tidak bisa membacanya; tombol Sync menyebut akun web tujuan.
  Server membatasi pairing per IP, menukar kode perangkat tepat sekali, mencabut token extension saat pemulihan
  password/penolakan user, tidak membocorkan nama akun pemilik lain pada konflik cookie, dan tidak menghentikan
  worker bila cookie yang dikirim sama dan masih valid.
- **Auto Listrik (token PLN)**: toggle baru di kartu *Kebutuhan karakter* dashboard (flag `listrik`, default ON).
  Mengikuti update game #367 (4 Des 2026), saat toggle aktif worker memeriksa `GET /api/listrik` paling sering 30 menit sekali dan membeli 1 masa token (`POST /api/listrik`) bila
  listrik padam atau tinggal ≤ 1 hari, supaya mandi di rumah tetap bisa dipakai. Inventaris API mencatat
  `/api/listrik` serta endpoint baru bundle 5 Desember (pendakian, Komplek Sultan, bongkar rumah, obrolan RW).

## [4.0.0] — Extension v4.0.0 (Kampung Pocket Lite) — 2026-12-05

Rilis besar: antarmuka extension dipindah ke **workspace** di tab game (Arsitektur B). Naik MAJOR karena
cara pakai berubah (popup tidak lagi berisi Home/HUD/Settings) dan Futsal Bot Practice dihapus. Protokol lobby
Mancing tidak berubah (`LOBBY_PROTOCOL_VERSION` 2); extension lama tetap bisa masuk lobby.

### Ringkasan untuk pengguna
- **Workspace di halaman game**: semua aktivitas (Ojol, Kerja, Kebutuhan, Minigame, Airsoft, Mancing, Diving,
  Berburu, TPU, Futsal) dikendalikan dari satu workspace: Overview (status tab ini + progres harian "Today"),
  Activities, dan Settings (tema, Follow game, Stay online, posisi, About).
- **Floating Dock**: workspace dilipat menjadi satu tombol di bawah toolbar kanan game; lembar workspace
  terbuka di samping toolbar dan tidak menutupi navigasi bawah game.
- **Popup minimal**: status koneksi/sesi, tab game dengan aktivitas yang berjalan, dan tombol "Open workspace".
- **Overlay terpisah**: kompas Diving dan radar Berburu/Futsal tampil di layar game, bisa disembunyikan dan
  posisinya bisa di-reset.
- **Tema Light & Dark** untuk popup dan workspace.
- **Kompatibilitas**: preferensi v3.7.0 (tema, Stay online, setelan aktivitas, posisi) tetap dibaca; kunci
  penyimpanan tidak berubah.

### Changed (R8)
- **Nama extension**: tampil sebagai **Kampung Pocket Lite** di `chrome://extensions` dan tooltip toolbar (dulu
  "KampungSebelah Helper"). ID extension, setelan tersimpan, nama berkas ZIP, dan lobby tidak terpengaruh.

### Removed (R8)
- **Popup lama Home / HUD (Monitor) / Settings** dan saklar build `WORKSPACE_ENABLED`: fungsinya sudah ada di
  workspace sejak R7A.2. Pemulihan ke versi sebelumnya: ZIP v3.7.0 atau tag lokal
  `backup/20261205-r8-pre-cleanup`. Kunci lama (`ks_popup_active_tab`, `ks_hud_pos_workspace`, kunci
  visibilitas panel) dibiarkan di storage dan tidak ditimpa.

### Added
- **Mancing — tab Fish**: urutan Tas "Most expensive" / "Newest"; Kulkas menampilkan sisa hari dan perkiraan
  tanggal basi (WIB) per lot. "Take all fish"/"Take selected" dan "Move all to Kulkas" kini mengirim per
  potongan `masukMaks` (bawaan 20) sehingga tidak lagi ditolak "Ambil 1 sampai 20 sekaligus."; gagal di tengah
  melaporkan jumlah yang sudah diproses.
- **Berburu — Hunt planner terpisah dari filter satwa**: "Best value" kini mode planner (bersama "Custom"),
  bukan tombol filter; filter satwa tinggal All/Celeng/Babi/Ayam. Best value mengisi sisa jatah harian dengan
  satwa termahal dalam batas per hutan; Custom memakai jumlah per satwa. Auto-hunt hanya menembak satwa yang
  masih punya sisa (jatah harian game, batas Celeng/Babi per hutan, buruan yang sudah diambil/bangkai), lalu
  berhenti saat rencana selesai. Buruan yang diambil dicatat per hari WIB & per hutan (`ks_berburu_tally`) dan
  progresnya tampil di kartu planner. Perubahan planner berlaku langsung (tombol Apply dihapus). Planner bawaan
  Best value; sisa Celeng/Babi per hutan dan jatah harian dibaca dari server (`GET /api/berburu?hutan=`), juga
  sebelum masuk hutan; estimasi profit menyebut jumlah per satwa yang direncanakan. Status buruan lintas
  perangkat memakai data server game: jatah harian akun (`hariIni/perHari`) dan sisa Celeng/Babi hutan hari ini.
  Sisa hutan dibagi semua warga (config `kuota_hutan`), jadi hanya membatasi buruan dan tidak dihitung sebagai
  tangkapan akun; tangkapan per satwa tetap dari catatan lokal (`ks_berburu_tally`).
  Ambil yang belum tercermin di angka game menahan slot sampai angka game menyusul; status hutan lama diabaikan
  setelah pindah hutan. Batas input Custom mengikuti filter satwa. Setelan "Ammo per animal" dihapus:
  estimasi selalu satu peluru per satwa (Auto-hunt menembak titik vital).
- **Berburu — pilih hutan & tiket ke Pulau Seberang**: pemberitahuan workspace di luar `/berburu` menawarkan
  Hutan Buru Curug dan Hutan Buru Seberang. Bila hutan ada di pulau lain, extension menawarkan tiket kapal
  (2 koin) atau pesawat (5 koin); setelah pengguna memilih, tiket dibeli lewat API game (`POST /api/kapal` /
  `/api/pesawat`), extension menunggu server menyatakan tiba, lalu membuka hutan. Paling banyak satu pembelian,
  juga saat tampilan dipasang ulang atau respons pembelian hilang; hanya klik pengguna asli yang diterima.
- **Diving — tiket ke Pulau Seberang**: "Go to Diving page" di pemberitahuan workspace kini memeriksa lokasi
  akun (`diPulau` dari `GET /api/diving`). Sudah di Pulau Seberang → langsung membuka `/diving` tanpa tiket;
  di daratan → tawaran kapal/pesawat yang sama dengan Berburu. Alur perjalanan dipindah ke
  `shared/island-travel.ts` dan dipakai bersama Berburu; tiket yang sudah dibeli ke Pulau Seberang berlaku untuk
  kedua aktivitas (tidak ada tiket kedua).
- **Workspace — tautan kontekstual (R7B)**: pemberitahuan Mancing, Diving, Berburu dan Airsoft di luar halamannya
  kini punya tautan "Go to <area> page" (navigasi biasa di tab yang sama). Aksi Mancing mini window tetap ada.
- **Extension — workspace sebagai antarmuka utama (R7A.2, Arsitektur B)**: Overview workspace kini memuat
  "Today" (progres harian yang dulu ada di popup) dengan state memuat/basi/kosong/galat dan tombol Refresh;
  Settings workspace memuat Appearance (tema), Behaviour (Follow game, Stay online), Positions (reset per
  panel & semua) dan About. Tampilan Futsal punya grup "Match settings" (Mode berlabel, switch Auto-play [F])
  yang juga tampil sebelum laga. Pemberitahuan Mancing di luar `/mancing` punya aksi "Open Mancing mini window".
- **Extension — radar overlay Berburu & Futsal (R6.3B)**: radar Berburu dan radar lapangan Futsal tampil
  sebagai overlay ringkas di layar game, terpisah dari workspace (renderer & data yang sama). Hanya tampil
  di konteksnya (rute Berburu / laga Futsal); tombol Hide di overlay tersinkron dengan sakelar "Show on game
  screen" di tampilan workspace. Posisi bisa diseret dan di-reset dari workspace atau tab HUD popup
  (`ks_hud_pos_berburu_radar`, `ks_hud_pos_futsal_radar`); preferensi `ks_berburu_radar_visible`,
  `ks_futsal_radar_visible` (bawaan Visible). Penempatan otomatis menghindari kontrol bawaan, dock, dan
  lembar workspace.

### Changed
- **Futsal — Auto-Rebut lebih selektif**: dari jarak ≥ 1 m tekel hanya dilakukan bila mendekat cepat
  (≥ 5 m/s, adu depan); tekel dari samping kini diizinkan, dari belakang tetap ditolak. Dasarnya 49 tekel di
  log server 3–4 Des: dari ≥ 1 m dengan laju lambat 6 dari 8 berujung terhuyung, dari samping hasilnya setara
  dari depan.
- **Popup & Overview lebih ringkas (R7B)**: header popup hanya wordmark `pocket.` dan versi (penanda KP–01 dan
  "Field utility" serta catatan penjelasan dihapus); popup mengikuti tinggi isinya. Overview tidak lagi
  mengulang lokasi (sudah di header) dan teks "Running in this tab" dipersingkat.
- **Kerja & Minigame saat signed out (R7B)**: tombol Start tetap bisa ditekan tetapi tidak tampil sebagai aksi
  utama selama sesi berakhir, dan dijelaskan oleh baris status; Kerja tidak lagi menyatakan "No active Kantor or
  Kerja Malam job" saat statusnya tidak bisa diperiksa.
- **Popup — remote minimal (R7A.2)**: satu halaman berisi status koneksi/sesi, daftar tab game (aktivitas
  Running/Waiting per tab, klik untuk memfokuskan tab, tab yang tidak menjawab bisa di-reload) dan satu tombol
  "Open workspace" yang memfokuskan tab game yang ada dan membentangkan workspace (tab baru hanya dibuat bila
  tidak ada). Tab Home/Monitor/Settings, peluncur aktivitas, Today, Futsal options, tema dan Stay online
  pindah ke workspace. Popup kini melakukan satu GET (cek sesi) alih-alih tujuh. Build rollback
  (`WORKSPACE_ENABLED = false`) tetap memakai popup lama.
- **Workspace — daftar Activities (R7A.2)**: setiap aktivitas adalah satu baris tombol dengan chevron,
  dikelompokkan "Available here" dan "Other areas" (area ditulis sekali per baris, tanpa "Not on this page"
  berulang). Fokus keyboard pindah ke judul aktivitas saat dibuka dan kembali ke barisnya saat Back.
  Berburu dan Airsoft menampilkan lencana eksekusi di baris judul; Refresh Airsoft menjadi tombol sekunder.
- **Futsal — pengumuman skor**: pembaca layar hanya mengumumkan perubahan skor ("Score 3 to 1"), bukan setiap
  detik jam laga.
- **Extension — sistem komponen R6.3A diterapkan (R6.3B)**: popup, workspace, sepuluh tampilan aktivitas,
  dock, kompas Diving, dan jendela mini Mancing memakai lapisan komponen bersama: judul seksi lebih jelas,
  segmen/tab terpilih lebih kontras di Light, ring fokus hanya untuk keyboard, tanpa kartu bersarang, dan
  bobot huruf lebih ringan. Baris "Press Start to begin." yang mengulang lencana Ready disembunyikan.
- **Diving — ringkasan rute**: jarak, ETA, dan kecepatan kini berlabel terpisah ("~9m 03s" tidak lagi
  terbaca sebagai meter).
- **Mancing — perlindungan tab**: "No tab discard · Inactive/Active" menjadi "Keep tab loaded · Off/On"
  (juga "Checking…"/"Failed"); makna tidak berubah. Tab dan nilai di form sempit tidak lagi terpotong.
- **Extension — konsistensi kontrol (R6.3C)**: preferensi biner (asisten Berburu, opsi Airsoft &
  peringatan, Ojol "refill between orders", opsi Minigame, Advanced Kerja, opsi Mancing, ESP/Chams Diving,
  garis TPU, Follow game di Settings) kini tampil sebagai switch ringkas; daftar pilihan ganda (game
  Minigame, kebutuhan Kebutuhan, Tas/Kulkas) memakai checkbox; filter hewan Berburu & tema memakai segmen.
  Id, event, `aria-pressed`, nilai bawaan, dan perilaku eksekusi tidak berubah. Label "· Enabled/Disabled"
  pada tombol dihapus (status dibaca dari switch).
- **Popup — tab HUD menjadi Monitor (R6.3C)**: baris "Inside the workspace" per aktivitas diganti Monitor
  ringkas: hanya tugas yang berjalan/menunggu, dibedakan "This tab" vs tab game lain, plus daftar posisi
  (Workspace, kompas Diving, radar Berburu & Futsal) dengan tombol reset per item dan "Reset all positions".
  Tanpa polling baru; data dari permintaan status yang sudah ada. Presentasi rollback tetap baris lama.
- **Isi & hierarki (R6.3C)**: Mancing tanpa template tidak lagi mengulang instruksi (satu status
  "Choose a template", tombol Start nonaktif); Kerja tanpa pekerjaan memakai satu pesan; Kebutuhan dibagi
  "Character needs" lalu "Vehicle needs"; angka Minigame tanpa satuan menempel ("0.50 / 3.00 koin",
  "+0.96 koin", "3 plays").
- **Kompas Diving (R6.3C)**: pada lebar 901–1439 px kompas ditempatkan di antara tombol kiri game dan lembar
  workspace sehingga tidak lagi menimpa sudut lembar (dulu 33–204 × 7 px). Posisi hasil seret tetap dipakai.
- **`hud.css` (R6.3C)**: aturan R6.3B yang menimpa aturan lama digabung ke aturan asalnya dan kelas lama yang
  tidak terpakai dihapus (98.672 → 97.571 B termasuk aturan switch baru, tanpa minifikasi); hasil visual identik (pixel diff).
- **Extension — polesan akhir (R6.3D)**: popup dan workspace memakai wordmark `pocket.` yang sama (nama aksesibel
  "Kampung Pocket"); tab popup "HUD" menjadi "Monitor" (rollback tetap "HUD"). "All activities" kini tombol
  navigasi sekunder dengan panah kiri, hover/tekan/fokus keyboard. Kerja memisahkan ketersediaan Kantor
  (baris "Kantor closed · opens in ~2h") dari status eksekusi, yang kini menjelaskan apa yang dilakukan Start
  saat Kantor tutup (menunggu bila "Wait for office hours" aktif, berhenti bila tidak). Log aktivitas rutin
  (Kerja, Ojol, TPU, Kebutuhan, Minigame) terlipat di "Activity log".
- **Mancing — Stop di luar /mancing (R6.3D)**: selama Auto-Mancing menyala (Waiting) tampilan workspace di
  rute lain menampilkan status dan "Stop Auto-Mancing", yang memanggil jalur Stop yang sama. Tidak ada
  perilaku eksekusi baru; setelah Stop kembali ke pemberitahuan biasa.

### Fixed
- **Futsal — statistik & telemetri tekel**: tekel dihitung menang hanya dengan bukti kontak dari server
  (bola lepas dengan `sentuh` = penekel tepat setelah lawan memegangnya, atau langsung pindah ke kaki kita)
  dalam 1.2 s dan sebelum terhuyung. Sebelumnya bola lepas karena lawan mengoper ikut dihitung (41/62
  tercatat menang; hasil sebenarnya sekitar 21/49). Frame log mencatat `rebutT` alih-alih `jedaRebut` yang
  tidak pernah dikirim server; event mencatat `sentuh` dan `lindungEff` (perlindungan bola perkiraan)
  alih-alih `lindungT` mentah yang macet di 0.8.
- **Airsoft — tidak lagi tampil aktif di luar `/airsoft`**: Auto-aim yang tersimpan menyala membuat Airsoft
  berstatus "Waiting" dan masuk grup "Available here" di setiap halaman, padahal Auto-aim hanya bertindak di arena.
  Di luar `/airsoft` status kini Ready (Airsoft tetap di "Other areas") dan tampilan workspace menampilkan
  pemberitahuan + tautan "Go to Airsoft page", bukan kontrol tempur.
- **Workspace di layar kecil (R7B)**: lembar workspace tidak lagi menutupi navigasi bawah game (mis. 900×700 dan
  768×600); isinya bergulir di dalam. Di bawah ~950 px lembar tidak lagi turun ke bawah header-nya sendiri
  (header workspace sempat terbaca sebagai bilah atas game), jadi dock kembali ke posisi bawaannya di bawah toolbar.
- **Sesi berakhir (R7A.2)**: Kerja, Minigame dan Today tidak lagi menampilkan "Ready" atau kode mentah
  `UNAUTHENTICATED` saat sesi KampungSebelah habis; lencana menjadi "Signed out" dengan pesan "Sign in, then
  press Refresh.", dan data yang sudah dimuat tetap tampil dengan tanda basi.
- **Diving — riwayat gagal dimuat (R7A, DIV-X07)**: bila riwayat hari ini tidak bisa dimuat, tab History kini
  menampilkan "Couldn't load today's history. Try Refresh." alih-alih tertahan di "Loading…" (panel lama) atau
  mengaku "No history for today yet" (workspace). Data terakhir yang sudah termuat tetap ditampilkan bila
  penyegaran berikutnya gagal.
- **Layar sempit ≤ 900 px (R6.3D)**: kompas Diving tidak lagi menutupi navigasi bawah game (duduk di atasnya, dan
  di samping lembar workspace bila terbuka); radar Berburu/Futsal ditempatkan ulang saat dock berpindah sisi,
  sehingga tidak menimpa lembar workspace. Posisi hasil seret tetap dihormati.
- **HUD — "Ready" ganda**: status awal semua HUD (termasuk Diving) kini "Press Start to begin.";
  lencana Ready menjadi satu-satunya penanda state siap.
- **Mancing Lobby — ikon status yatim**: lencana kru yang kosong tidak lagi menampilkan ikon tanpa
  teks di header Lobby.
- **HUD — checkbox & radio mengikuti tema**: kontrol native memakai warna aksen dan skema warna tema
  aktif, sehingga terbaca di Light maupun Dark.
- **Deploy — perubahan tidak lagi terlewat**: target deploy kini dihitung dari diff terhadap commit
  terakhir yang Deploy-nya sukses, bukan hanya `HEAD^1`. Sebelumnya, bila CI gagal di beberapa commit
  lalu commit perbaikannya hanya menyentuh `tests/`, target menjadi `none` dan perubahan extension/app
  dari commit sebelumnya tidak pernah dideploy (kasus 3.7.0 yang tertahan di 3.6.3). Bila tidak ada
  deploy sukses yang bisa dibandingkan, target jatuh ke `all`.
- **Extension — tab bisa dipakai dengan keyboard**: tab popup dan Diving Radar kini mendukung
  ←/→/Home/End dengan roving tabindex; sebelumnya tab popup yang tidak aktif tidak bisa dicapai
  dengan keyboard. Tombol panah pada tab Diving tidak lagi diteruskan ke game.
- **Mancing — konfirmasi Jual Semua / Makan Semua**: tekan pertama menampilkan jumlah ikan yang akan
  terkena, tekan kedua dalam 4 detik menjalankan. Aksi "Dipilih", Kulkas, dan buang bahan basi tetap
  satu klik.
- **Ojol — tautan Dashboard developer**: tautan `localhost:6080` hanya muncul di build dev
  (`npm run dev`), tidak lagi di build rilis.
- **Popup — status otomasi untuk panel tersembunyi**: tab HUD menampilkan lencana Running/Paused
  untuk Ojol, Kerja, Kebutuhan, dan Minigame walau panelnya disembunyikan; tombol × menjelaskan
  bahwa otomasi tetap berjalan. Menyembunyikan panel tetap tidak menghentikan otomasi. Status dibaca
  saat popup dibuka dan saat tab HUD dipilih (tanpa polling), dihapus saat fitur berhenti sehingga
  tidak pernah basi, dan tanpa tab game popup menulis "Run status is unavailable" alih-alih Stopped.
- **Diving & Berburu — panah/Space di panel HUD bukan kemudi manual**: menavigasi tab HUD Diving
  dengan panah atau menekan tombol HUD dengan Space tidak lagi menjeda autopilot/auto-buru. Esc
  tetap menghentikan; pintasan game tidak ditekan.
- **Mancing — konfirmasi lebih aman**: klik ganda cepat pada Jual/Makan Semua tidak langsung
  menjalankan, isi Tas yang berubah (ikan lain berjumlah sama) memaksa konfirmasi ulang, dan tekan
  saat penjualan masih berjalan diabaikan.

### Added
- **Kampung Pocket workspace (pilot TPU)**: satu panel per tab game yang bisa digeser dan dilipat,
  dengan Overview (status eksekusi tab ini), Activities, dan Settings (tema, Follow game). Masuk area
  TPU membuka tampilan TPU otomatis; pilihan manual tetap dihormati. TPU kini tampil di dalam workspace
  dengan kontrol dan perilaku yang sama; panel lain belum dipindahkan. Tab HUD popup menandai status
  gabungan bila lebih dari satu tab game menjawab.
- **Workspace — Kebutuhan dan Minigame** (R6.2A): kedua panel kini tampil di dalam workspace dengan
  kontrol, setelan, log, aturan rute, dan perilaku eksekusi yang sama; panel terpisahnya tidak lagi
  muncul. Activities dibagi menjadi "In the workspace" (dengan tombol Open) dan "Other panels".
  Di tab HUD popup keduanya tercatat "Inside the workspace" tanpa switch Visible/Hidden. Membuka
  tampilan menyegarkan data paling sering sekali per 15 detik.
- **Workspace — Ojol dan Kerja** (R6.2B): kedua panel kini tampil di dalam workspace dengan kontrol,
  setelan, meter, log, aturan rute, dan perilaku eksekusi yang sama (termasuk melanjutkan Ojol yang
  tersimpan berjalan); panel terpisahnya tidak lagi muncul dan tidak lagi menutupi toolbar kanan game.
  Keduanya tidak pernah membuka tampilannya sendiri: Kerja tidak lagi "muncul otomatis" saat masuk
  Kantor, dan pengamat DOM untuk itu tidak dipasang. Di luar rute masing-masing (dan saat tidak
  berjalan) tampilan menampilkan pemberitahuan. Membuka tampilan Kerja memeriksa status Kantor paling
  sering sekali per 15 detik (pemeriksaan gagal tidak memulai jeda). Di tab HUD popup keduanya tercatat
  "Inside the workspace" tanpa switch Visible/Hidden; kunci lama tetap untuk jalur rollback.
- **Workspace — Mancing** (R6.2D): kontrol Mancing (status, Start/Stop, Finish current catch, tab
  Overview/Lobby/Fish/History/Setup, konfirmasi ganti plan, log kru, dan tombol jendela mini) kini tampil
  di dalam workspace; panel terpisahnya tidak lagi muncul. Setelan dan tab aktif tetap memakai kunci yang
  sama. Kontrol terpasang hanya selama di `/mancing` (di luar itu pemberitahuan), seperti panel lama.
  Pemuatan status kru, sesi lobby, dan profil harian berjalan saat masuk `/mancing` walau tampilan lain
  sedang terbuka, dan tidak diulang setiap kali tampilan Mancing dibuka ulang. Tombol di dalam workspace
  tidak pernah dianggap tombol game. Rollback: `WORKSPACE_ENABLED = false`.
- **Workspace — Berburu, Airsoft, Diving dan Futsal** (R6.2C): kontrol keempatnya kini tampil di dalam
  workspace dengan kontrol, setelan, log, dan perilaku eksekusi yang sama; panel terpisahnya tidak lagi
  muncul. Kompas Diving tetap overlay di halaman Diving (posisinya bisa di-reset dari tab HUD popup),
  dan tombol info kompas membuka tampilan Diving. Radar mini Berburu dan radar lapangan Futsal ikut
  tampilan kontrolnya. Follow game membuka tampilan saat masuk rute/pertandingan dan kembali ke tampilan
  sebelumnya saat keluar; pembaruan state game kecil tidak memindahkan tampilan. Di luar konteksnya
  tampilan menampilkan pemberitahuan, kecuali Auto-hunt/Auto-aim masih berjalan. Setelan Diving
  (Auto-open, Auto-chain) tidak lagi dibaca dari checkbox, sehingga berpindah tampilan tidak
  mengubahnya; keluar dari Diving tetap mengembalikannya ke bawaan. Membuka tampilan Airsoft dan tab
  History Diving menyegarkan data paling sering sekali per 15 detik (gagal = boleh segera dicoba lagi).
  Daftar Overview/Activities dan daftar target tidak ditulis ulang bila isinya sama. Tab HUD popup tidak
  lagi punya switch per panel (Airsoft ikut workspace); kunci lama tetap untuk jalur rollback.
- **Popup — Home / HUD / Settings**: tab baru menggantikan "Main"/"Panel HUD" (tab terakhir tetap
  dipulihkan). Home: Stay online, 7 peluncur (Futsal masuk grid), aksi langsung "Mancing mini window"
  dan "Futsal bot practice" (setelan terakhir), "Futsal training options" terlipat, dan kartu Today
  yang menaikkan item yang masih bisa dikerjakan. HUD: semua 10 panel; panel persisten dengan switch
  Visible/Hidden + status eksekusi, panel kontekstual (Mancing, Diving, Berburu, TPU, Futsal) dengan
  tempat munculnya; tombol ↺ per panel dan "Reset all panel positions" (sama dengan dobel-klik header,
  bekerja di tab game yang terbuka). Settings: About (versi, build).
- **Extension — tema Light/Dark (R4)**: Settings › Appearance punya pilihan Theme (Light bawaan,
  Dark) yang langsung berlaku ke popup dan semua HUD di semua tab game yang terbuka, tanpa reload
  dan tanpa mengubah otomasi, posisi, tab, log, atau scroll. Pilihan disimpan otomatis di
  `chrome.storage.local` (`ks_ui_theme`); nilai rusak atau hilang = Light. Bila penyimpanan gagal,
  pilihan dikembalikan dan popup menulis "Couldn't save the theme. Try again." Popup tidak berkedip
  ke tema lain saat dibuka.

### Changed
- **Workspace — Floating Dock (R6.2A.1)**: workspace yang dilipat kini satu tombol ikon yang menyambung
  toolbar kanan bawaan game (tepat di bawah tombol chat, ukuran/sudut/jarak diukur dari tombol bawaan),
  dengan lencana jumlah yang berjalan di tab ini. Ikon dan tombol dock bergaya sama dengan tombol bawaan
  (solid, juga saat terbuka). Workspace yang dibuka berupa lembar seperti panel Profil game (380 px), di
  samping toolbar, tepi atas tetap dan tinggi mengikuti isi; posisinya tetap saat dock bergeser atau
  tampilan berganti. Dock bisa digeser dan menempel ke tepi terdekat; posisinya disimpan di kunci baru
  `ks_hud_pos_workspace_dock` hanya setelah diseret, dan "Reset panel positions" mengembalikan penempatan
  otomatis. Posisi panel lama `ks_hud_pos_workspace` tidak dibaca atau dihapus (jalur rollback). Dock
  menghindari bar atas, pengumuman, tombol kiri, minimap, navigasi bawah, dan toolbar; tata letak hanya
  dihitung ulang saat ada event (resize/zoom, toolbar berubah, rute, buka/lipat), tanpa polling. Enter
  membuka, Esc di dalam workspace melipat dan mengembalikan fokus ke dock.
- **Workspace — label lokasi**: halaman peta `/kampung` kini "Kampung map", bukan "Other page".
- **Workspace — tata letak (R6.2A.1, L-01)**: header dan tab Overview/Activities/Settings selalu terlihat;
  hanya isi tampilan yang di-scroll, termasuk di viewport pendek dan zoom browser.
- **Kebutuhan & Minigame — muat ulang gagal (C-01)**: bila penyegaran saat tampilan dibuka gagal, jeda 15
  detik dibatalkan sehingga membuka tampilan lagi langsung mencoba ulang.
- **Extension — tampilan Modern Industrial (R4)**: popup kini berbentuk perangkat utilitas
  ringkas (wordmark `pocket.`, tanda `KP–01`, versi dari manifest), navigasi Home/HUD/Settings
  berupa strip segmen dengan indikator geser, isi dalam satu "layar" dengan bagian datar, dan 7
  peluncur dalam matriks 4+3 berbasis ikon. HUD memakai bahasa visual yang sama (radius lebih
  kecil, garis aktivitas 2px, judul seksi sentence case, angka/log/kuota mono) tanpa mengubah tata
  letak. Rencana artwork ilustrasi dibatalkan; tidak ada font, gambar, atau dependensi baru.
- **Extension — sistem gerak (R4)**: transisi singkat dan bertoken (80–200 ms) untuk indikator tab,
  pergantian panel, switch, tekan tombol, disclosure, dan pergantian tema; ikon Refresh berputar
  hanya selama memuat. Semua animasi dan transisi mati bila sistem meminta reduced motion. Lint
  desain kini hanya mengizinkan keyframe yang disetujui.
- **Extension — fondasi UI bersama (R3)**: popup dan semua HUD memakai satu set token `--kp-*` di
  `public/hud.css` (tema Cream; struktur siap untuk tema Night yang belum dikirim). Popup kini
  menautkan `hud.css` alih-alih menyalin token sendiri. Gaya paralel Mancing (`hud-styles.ts`)
  dimigrasi ke token dan komponen bersama; tombol, badge, tab, baris status, log, empty state, dan
  armed confirm punya gaya tunggal dengan semua state (hover, pressed, focus-visible, disabled,
  busy). Tab yang tidak terpilih tampil datar. Kontras teks diukur ≥ 4.5:1.
- **Extension — ikon SVG menggantikan emoji**: emoji dan glyph dekoratif dihapus dari seluruh UI
  extension (label, status, log, toast, teks kanvas). Ikon memakai Lucide 1.87.0 yang di-bundle
  lokal (tanpa CDN, font, atau library runtime), dengan ID semantik, `currentColor`, dan
  `aria-hidden`; tombol ikon-saja punya `aria-label` dan tooltip. Lisensi ikut di paket sebagai
  `THIRD_PARTY_NOTICES.txt`. Baris log = waktu + ikon tone opsional + pesan; salin/ekspor tetap
  teks polos.
- **Popup — kartu Today dirapikan**: Ojol, Kebutuhan, dan Kerja Malam kini baris sendiri (tidak
  lagi satu baris gabungan), item yang butuh perhatian (mis. "Needs fuel") naik ke atas, tanpa kartu
  bersarang. Refresh berupa tombol ikon berlabel dengan state memuat (`aria-busy`).
- **Mancing — "Ready" tidak lagi ganda**: badge header satu-satunya status eksekusi; judul saat
  idle "Press Start to begin."
- **HUD — tanpa animasi denyut**: alert Berburu tidak lagi berdenyut dan tombol tidak lagi mengecil
  saat ditekan; transisi 80–140 ms dan dimatikan bila `prefers-reduced-motion`.
- **Extension — lint desain**: `npm run lint` juga menolak emoji/glyph, literal warna, `style="…"`
  warna/font/spasi, `filter`/`backdrop-filter`, ID ikon tak dikenal, tombol ikon-saja tanpa nama,
  dan teks < 11 px di `hud.css`. Pengecualian kanvas/ESP ditandai `design-allow:` per baris.
- **Diving & Airsoft — konfirmasi tanpa dialog browser**: "Reset Kerang" dan "Clear history" kini
  memakai armed confirm (tekan pertama menampilkan konsekuensinya, tekan kedua menjalankan) alih-alih
  `confirm()` yang memblokir halaman game.
- **Extension — teks UI berbahasa Inggris**: popup (kartu Today) dan seluruh 11 HUD kini memakai
  English yang konsisten; nama aktivitas, tempat, item, dan mekanik game (Mancing, Tas, Kulkas,
  Kerang, Jam Angker, kebutuhan Makan/Bensin/…) tetap. Judul HUD = nama aktivitas; tab per aktivitas
  Overview/Fish/Kerang/Lobby/History/Setup. Status memakai satu model: Ready/Running/Waiting/Paused/
  Stopped/Completed/Failed untuk otomasi (lencana HUD = status yang sama di tab HUD popup; Kerja kini
  menampilkan Paused/Waiting/Completed/Failed yang sebenarnya), Enabled/Disabled untuk setelan, dan
  label tetap + state untuk toggle (mis. "〰️ Lines · Enabled"). Istilah: Last One → "Finish current
  catch", Zero-Loss → "line protection", Smart Tas → "Keep 1 Tas slot free", Anti Sleep → "Keep
  awake", Anti Reload → "No tab discard"; refill Ojol "Refill between orders" terpisah dari "Vehicle
  needs" Kebutuhan. Galat menyebut apa yang gagal dan langkah berikutnya tanpa path API/kode HTTP
  (detail di console); teks dari server game tetap ditampilkan apa adanya. Nilai riwayat tersimpan
  tidak dimigrasi, hanya diterjemahkan saat tampil.
- **Extension — format angka & waktu seragam** (`shared/format.ts`): koin `1,234.56 koin` sesuai
  satuan sumber yang diverifikasi (milli-koin vs koin; estimasi Berburu "+44.5k" ternyata 44.5 koin,
  kini "44.5 koin"), delta `+12.50`/`−3.00 koin`, durasi `2m 05s`, jam server `14:05 WIB` (selalu
  Asia/Jakarta), stempel log `[HH:MM:SS]` di semua HUD, nilai tidak diketahui `–`. Countdown jeda TPU
  kini dibulatkan ke bawah per detik.
- **Extension — lint teks UI**: `npm run lint` menjalankan `scripts/check-ui-text.ts` (Indonesian
  tak sengaja, kata state terlarang, path API/kode HTTP bocor, format log/koin ad-hoc) pada literal
  yang bisa tampil ke pengguna dan markup popup.
- **HUD — tab tidak terpotong**: kolom tab mengikuti lebar label sehingga label English tidak patah
  di tengah kata (Diving 364 px); jarak label–state pil proteksi Mancing diperbaiki.
- **HUD — Advanced & Diagnostics terlipat**: Mancing › Pengaturan menampilkan Batas Berhenti, Metode
  Jual, dan Joran; otomatisasi inti serta belanja & kapal di "Advanced". Diving › Setelan: Visual
  (ESP/Chams) di "Advanced", salin log di "Diagnostics". Futsal: unduh log/telemetri dan kirim log laga
  di "Diagnostics". Salin log kru Mancing di "Diagnostics". "Opsi" Kerja menjadi "Advanced". Tombol
  Start/Stop tidak pernah dilipat.
- **Futsal — label mode sama di popup & HUD**: "Solo dribble", "Team (pass & shoot)", "Radar only".
- **HUD — dock bersama**: HUD yang belum pernah digeser (Ojol, Kerja, Kebutuhan, Minigame, Airsoft,
  Futsal di kanan; TPU di kiri) kini disusun bertumpuk otomatis di satu sisi layar dan pindah ke kolom
  baru bila layar penuh, sehingga tidak saling menimpa. Menggeser HUD mengeluarkannya dari dock (posisi
  tetap tersimpan); dobel-klik header mengembalikannya ke dock. HUD Ojol kini berada di dock kanan-atas,
  bukan pojok kanan-bawah.
- **HUD — status lipat tersimpan**: status lipat/buka setiap HUD (termasuk Mancing, Diving, Berburu)
  disimpan di `localStorage` (`<kunci posisi>__min`) dan dipulihkan setelah navigasi atau muat ulang.
  Tombol lipat kini berlabel "Collapse panel"/"Expand panel" sesuai keadaannya.
- **HUD — log bertahap**: log aktivitas hanya menambah baris baru di depan dan memangkas baris lama,
  jadi posisi scroll dan seleksi teks tidak lagi meloncat setiap pembaruan.
- **HUD — tampilan konsisten**: z-index semua HUD disatukan di `hud.css` (`.ks-hud--top` untuk halaman
  futsal/berburu); warna dan ukuran huruf di markup HUD memakai token tema, minimal 11px.
- Drag Kerja, Kebutuhan, dan Berburu memakai `shared/draggable.ts` (posisi Berburu `{x, y}` lama
  dimigrasi otomatis ke `{left, top}`).

### Fixed
- **HUD — reset posisi**: dobel-klik header HUD yang tidak memakai dock (Mancing, Diving, Berburu)
  mengembalikan posisi bawaan, tidak lagi membuat HUD kehilangan posisi atasnya.
- **Futsal — tembakan ganda**: bola baru tampak lepas 200–500 ms setelah tombol dilepas (log liga
  3 Des 2026), sementara bot sudah menekan tendang lagi setelah 180 ms. Tekanan kedua itu tidak menendang
  apa-apa di server. Tendangan baru kini ditahan sampai bola tampak lepas (paling lama 650 ms).
- **Futsal — telemetri tembakan**: bola yang lepas terlambat tetap dicatat milik tembakan yang
  menendangnya, jeda lepas diukur dari perintah lepas, dan tembakan yang tergantikan sebelum bola tampak
  lepas diberi outcome `superseded`. `superseded`/`no_release` tidak lagi dihitung saat menilai model.
  Jeda lepas awal model dinaikkan dari 0,17 s ke 0,24 s sesuai pengukuran.
- **Futsal — log laga**: laga panjang tidak lagi terpotong di 10 menit (frame dijarangkan saat penuh),
  batas event 18.000, log menyimpan sisa waktu/skor saat mulai rekam (masuk di tengah laga), dan upload
  dicoba ulang dua kali untuk gangguan jaringan/5xx/429. Daftar log admin menampilkan `myId`, `sisaAwal`,
  dan `skorAwal`.
- **Futsal — statistik**: satu tekel paling banyak satu kemenangan (persentase tidak lagi di atas 100%),
  dan drift jam dipatok ulang saat babak baru atau tab di latar.

### Removed
- **Futsal Bot Practice** (keputusan PO, R6.2A): tombol "Futsal bot practice" di Home, opsi
  Practice size dan Bot level, pesan `KS_OPEN_FUTSAL_LATIHAN`, parameter `?futsal_latihan=1`, dan
  pembuka otomatis menu latihan. Kolom `perTim`/`tingkat` dibersihkan dari `ks_futsal_settings`
  saat popup dibuka; log laga mengirim keduanya sebagai `null`. Radar, Auto-play, Mode, dan
  unggah log laga tidak berubah. Disclosure Home kini bernama "Futsal options".

## [Unreleased] — Extension v3.7.0

### Added
- **TPU — garis penanda**: toggle baru "〰️ Garis" di HUD Radar TPU (tersimpan di `localStorage`
  `ks_tpu_garis`). Menarik garis bercahaya dari pemain ke setiap benda yang masih bisa digeledah
  (kuning; target auto-geledah hijau), digambar menembus tembok/pohon di scene Three.js game dan
  mengikuti pemain tiap ~33 ms. Garis ke benda hilang begitu benda tercentang; semua garis dibongkar
  saat keluar TPU atau toggle dimatikan.
- **TPU — status cari & jeda di HUD**: baris status baru menampilkan keadaan cari persis seperti game:
  "⏳ Bisa cari lagi dalam N menit/detik" (jeda `jedaSampai`, format sama dengan teks game), di luar jam
  angker, pencarian pusaka nonaktif, kunjungan selesai (`hangus`), semua benda sudah digeledah, atau
  "✅ Siap cari · N benda tersisa". Jam server di HUD kini jam server game, bukan jam komputer.
- **TPU — checklist mengikuti state game**: daftar benda yang sudah digeledah dibaca dari state React
  `JelajahTpu({sesi, ...})` (state `$`, isi dari `pusaka.sudah` dan respons `/api/tpu`). Data per sesi
  dan tidak bisa dikosongkan; tombol Reset diganti **Refresh** yang langsung membaca ulang state game.

### Changed
- **TPU — tanpa logika menebak (bundle live 2026-12-03)**: bridge membaca 16 hook `JelajahTpu` sesuai
  urutan bundle (jam server `B`, benda terdekat `N`, jeda `L`, daftar `$`, hasil geledah `_`) dan memeriksa
  bentuk setiap hook. Bila satu saja berbeda, state dinyatakan "tidak terbaca" (HUD menampilkan "-",
  auto-geledah berhenti dengan alasan), tanpa nilai pengganti. Dihapus: tebakan dari teks DOM
  ("Sudah digeledah", "Masih N benda", teks modal hasil), checklist cadangan di localStorage, jam angker
  dari jam komputer, benda terdekat versi extension, dan pengamat fetch `/api/tpu`.
- Auto-geledah menolak mulai/berhenti saat jeda, di luar jam angker, pusaka nonaktif, atau kunjungan
  selesai, dan hanya mengklik Geledah bila benda yang dipilih game (`N.id`) adalah target. Hasil geledah
  (pusaka/kosong/galat) dicatat dari state `_`, bukan dari teks modal.

### Fixed
- **TPU — garis penanda tidak tampil**: atribut posisi dibuat dengan konstruktor yang dipinjam dari scene
  (`Float32BufferAttribute` menyalin array masukan), sehingga posisi garis yang ditulis tidak pernah
  sampai ke GPU. Garis kini ditulis ke `attribute.array` milik atribut itu sendiri.
- **TPU — sisi tembok**: auto-geledah tidak lagi menggeledah dari balik tembok: tiba hanya bila garis ke
  kotak benda tidak memotong tembok rumah, sekat dapur, atau tembok teras (game sendiri tidak mengecek
  tembok).

## [Unreleased] — Extension v3.6.3

### Fixed
- **TPU — peta & pathfinder sesuai bundle live (2026-12-03)**: port peta modul `437156` dicocokkan
  ulang dengan bundle live. Pohon kamboja kini ikut memakai dua angka acak (`s`, `rot`) seperti game,
  sehingga posisi seluruh makam tidak lagi bergeser; pos jaga masuk kisi tanpa susut (hanya cungkup
  yang menyusut 0,9 m); ukuran peta & gerbang diambil dari config `348361`.
- A* TPU memakai heuristik octile, biaya tambahan di sel mepet rintangan, dan cek garis pandang
  "gemuk" (±0,2 m) seperti jalur jalan kaki game, jadi rute lewat jalan setapak, bukan lorong sempit
  antar nisan. Navigator hanya menghitung ulang bila pemain > 2,5 m keluar dari ruas rute (sebelumnya
  A* diulang tiap tick pada ruas > 10 m).
- Auto-geledah baru dianggap tiba bila target adalah benda terdekat dalam `jarak_geledah` (sebelumnya
  1,15 m, di atas batas 1,1 m, dan bisa menggeledah benda tetangga); bila tombol Geledah tidak muncul
  dalam 2,5 detik, kembali mendekat alih-alih diam di fase SEARCHING.
- Mode JALAN tidak lagi menabrak tembok/nisan: waypoint hanya dilewati bila waypoint berikutnya
  terlihat lurus (koridor ±0,2 m) dari posisi pemain (sebelumnya lompat dalam radius 2,2 m sehingga
  memotong sudut tembok/pintu rumah); rute dihitung ulang bila waypoint aktif terhalang. Bridge
  menahan auto-follow kamera (`ikutAt`) selama stik autopilot aktif agar arah stik tidak melenceng.
  Anti-stuck mode jalan mundur 0,5 detik lalu cari rute baru, tidak lagi teleport menembus tembok.

## [Unreleased] — Extension v3.6.1

### Changed
- **Worker Python & Extension (`v3.6.1`) — Pemilihan Toko Acak & Hemat (Hapus Prioritas `akademis.ai`)**:
  - Menghapus prioritas dan daftar toko tetap `akademis.ai` pada pengisian ulang Ojol (`condition`, `data`) dan Auto-Kebutuhan (`makan`, `kesehatan`, `rekreasi`, `penampilan`, `rumah`) di Worker Python (`app/`) maupun Chrome Extension (`extension/`).
  - Kandidat toko berbayar kini diambil acak dari seluruh toko buka di desa akun melalui `GET /api/tujuan` (tanpa batas jarak 60 petak), membaca menu/harga toko terlebih dahulu, memilih rasio harga/manfaat termurah, dan mengacak jika harga setara.
  - Toko bernama `akademis.ai` hanya diberi peluang sangat kecil (`~3%`) untuk masuk sampel utama atau menjadi cadangan terakhir bila tidak ada toko non-Akademis.ai yang tersedia. Prioritas fasilitas publik gratis (SPPG, BPJS/Puskesmas, Taman/Alun-alun, Gym minigame, Kamar mandi) dan SPBU terdekat tetap dipertahankan.

## [Unreleased] — Extension v3.5.0

### Added
- **Futsal — log laga ke server**: setiap laga direkam penuh (semua event keputusan + posisi
  pemain & bola 10 Hz) dan diunggah otomatis (gzip) ke `POST /api/extension/futsal/telemetry`
  saat laga selesai. Toggle "Kirim log laga ke server" di HUD; tombol unduh memakai payload yang
  sama. Server menyimpan per laga di `runtime_dir/futsal_telemetry/` selama 30 hari (kuota 1 GB),
  admin dapat melihat daftar dan mengunduh lewat `GET /api/extension/futsal/telemetry[/{id}]`.

## Extension v3.0.0

### Changed
- **Extension — arsitektur TypeScript + esbuild**: seluruh sumber `extension/src` TypeScript strict
  (`allowJs` mati, `noUnusedLocals`/`noUnusedParameters`), fitur dipecah menjadi orkestrasi
  (`content.ts`/`page.ts`), HUD (`hud.ts`), dan modul murni teruji; setiap fitur boot lewat
  `startFeature` dan memiliki `stop()` yang melepas listener, timer, HUD, dan input yang ditahan.
- **Validasi data tak tepercaya** (event `ks_*`, `localStorage`, `chrome.storage`, respons server,
  objek game) di semua fitur; perbaikan kecil yang muncul dari validasi dicatat di
  `extension/docs/ARCHITECTURE.md`.
- **Futsal**: loop dunia halaman 16 ms hanya penuh saat pertandingan ada di layar.
- **Minigame**: auto-farm berhenti (tanpa coba ulang) saat server menolak/menahan permintaan
  (HTTP 401/403/428/429) atau hasil ditolak validasi; pemain memulai lagi secara manual.
- **Distribusi**: CRX, `update.xml`, dan policy enterprise dihapus; paket ZIP deterministik.

### Removed
- **Ojol — pemecah kode cek otomatis** dan opsi **Anti-Cek Kilat**: kode cek pengemudi kini selalu
  diisi dan dikirim pemain; Auto-Ojol menunggu selama kode cek tampil.
- **Kerja — klik otomatis tombol kirim verifikasi 428**: Auto-Kerja hanya menjeda; pemain mengirim
  verifikasi dan menekan "Lanjut Kerja".
- Kode mati: kanal `ks_ojol_autopilot_status`, `setCrewMode` mancing, dan beberapa ekspor tak terpakai.

## [v2.29.4] — 2026-12-02

### Added
- **Mancing — Anti-Loss Ternak Agresif & Smart Tas dengan Prioritas Kulkas** (`de09509`):
  - Mode *Ternak Agresif* anti-rugi agar tangkapan non-umpan tidak menyebabkan kerugian berlebih.
  - Pengelolaan *Smart Tas* dengan prioritas pemindahan ke kulkas.

## [v2.29.1] — 2026-12-02

### Changed
- **Mancing — Peningkatan Preset Laut Lepas Endgame** (`7b2867c`): Penyempurnaan preset *Laut Lepas* untuk fase endgame.

## [v2.28.0] — 2026-12-02

### Added
- **Diving Radar — Tab Tracker Khusus di HUD** (`dec6a00`, `21ff592`): Penambahan tab *Tracker* terpisah pada HUD Diving Radar beserta formatting dan unit test `diving_tracker`.

## [v2.27.2] — 2026-12-02

### Changed
- **Extension Branding & Ikon** (`0973de6`): Penambahan ikon extension (`16`, `48`, `128`) serta pembersihan nama menjadi **KampungSebelah Helper** dan deskripsi extension.

## [v2.27.1] — 2026-12-02

### Added
- **Diving — Tracker Kerang/Mutiara, Probabilitas Jadwal Spawn, & Anti-Circling Pathfinder** (`382233d`):
  - Pelacakan kerang/mutiara dan kalkulasi probabilitas jadwal spawn.
  - Pathfinder anti-berputar (*anti-circling*) agar pergerakan lebih efisien.

## [v2.26.1] — 2026-12-02

### Added
- **Diving — 2D ESP Kerang & Live Preset Switching** (`31a17ce`):
  - Visualisasi 2D ESP untuk kerang (*shell*).
  - Pergantian preset secara langsung (*live preset switching*) saat autopilot sedang berjalan.

## [v2.25.0] — 2026-12-02

### Added
- **Diving & Berburu — Pathfinding, Target Lock, ETA, & Mode Anti-Rugi** (`a69c3dd`, `75b21cc`, `45aa760` [v2.20.0]):
  - 2D ESP dan 3D Chams untuk ikan di mode diving (`75b21cc`).
  - Status harian *Berburu* dan *Mutiara* di popup extension (`45aa760`, `v2.20.0`).
  - Peningkatan pathfinding berburu & diving, *target lock*, estimasi ETA, dan mode anti-rugi (`a69c3dd`).

## [v2.19.1] — 2026-12-02

### Changed
- **Refinement HUD & Popup, Perbaikan Tes Mancing** (`d1aa004`, `6b0b9ed`, `e3675e3`):
  - Pembaruan *Radar Airsoft v2* dan `airsoft-inject.js`, migrasi gaya HUD ke `hud.css` berbasis `data-attribute` (`e3675e3`).
  - Sinkronisasi konfigurasi diving remote dan integrasi `airsoft-inject.js` ke manifest/CRX (`6b0b9ed`).
  - Penyempurnaan HUD & popup serta perbaikan test mancing yang usang (`d1aa004`).

## [v2.19.0] — 2026-12-02

### Added
- **Kompatibilitas Lobby via Versi Protokol & Config Diving OTA** (`ec28e1e`, `ddfb50c`, `7fe03e3`, `6a499c5`):
  - Endpoint konfigurasi extension diving di backend API termasuk opsi `skipShells` (`ec28e1e`, `ddfb50c`).
  - Pemisahan versi protokol lobby (`LOBBY_PROTOCOL_VERSION`) dari versi extension agar rilis extension tidak memblokir lobby, dilengkapi badge status + mode koneksi (`7fe03e3`, `6a499c5`).

## [v2.18.0] — 2026-12-02

### Added
- **Mancing Lobby — Realtime WebSocket + Fallback REST & Audit Keamanan** (`7eab672`, `200bde8`):
  - Komunikasi lobby realtime via WebSocket dengan fallback REST otomatis.
  - Perbaikan keamanan, ketahanan lobby, dan anotasi tipe dict agar lulus `ty check` di build Docker.

## [v2.16.0] — 2026-12-02

### Changed
- **Mancing Lobby — Join Langsung Dapat Kursi** (`7761a7e`): Guest yang bergabung langsung mendapatkan kursi tanpa perlu ACC Host, pembatasan jumlah kursi, dan penjemputan tanpa race condition.

## [v2.13.0] — 2026-12-02

### Fixed
- **Mancing Lobby — Auto Naik Ajakan Kapal** (`cd3d3bf`): Otomatis menerima (*Naik*) ajakan kapal untuk guest mode *Numpang*.

## [v2.12.0] — 2026-12-02

### Fixed
- **Extension Context Invalidated** (`547d651`): Penanganan error *extension context invalidated* agar alur lobby mancing tetap stabil.

## [v2.11.0] — 2026-12-02

### Added
- **Mancing Lobby — Server Host Lobby & Alur Invite/Join** (`e0a2b86`–`39ec211`):
  - Server Host Lobby (`ojol.jnck.pl`) dan tab *Lobby* dengan auto-ping (`e0a2b86`).
  - Alur invite/ACC extension-first, penyembunyian URL server, layout tab lobby ringkas (`7be78c2`, `ec3b870`).
  - Dukungan multi-seat `crewState.kru.kursi`, persistensi sesi saat refresh, terminasi orphan lobby dalam 10 detik, undang pemain laut, sinkronisasi teman otomatis, nickname host asli, dan tombol check/cross (`61af392`, `b705289`, `75280ab`).
  - Penegakan pengecekan versi, daftar guest, dan auto-pickup tanpa tombol Start (`39ec211`).

## [v2.10.0] — 2026-12-02

### Added & Fixed
- **Diving Fish-Hunting Autopilot & HUD Bertab** (`b6b5cae`, `147ee10`, `397362f`):
  - Autopilot berburu ikan di diving, garis rute 3D, daftar spawn, dan aturan OTA config (`b6b5cae`).
  - Pita rute 3D merah, *fast-swim*, teleport, *shark detour*, *paksa buru*, serta HUD & popup bertab (`397362f`).
  - Perbaikan deteksi modal sheet & phase recovery di engine mancing (`147ee10`) serta perbaikan *Auto Kerja* (`5a3b4ca`).

---

## [v2.9.0] — 2026-11-30 s.d. 2026-12-01

### Added
- **Minigame Auto-Farm, Airsoft HUD, & Peningkatan Mancing/Futsal/Jobs** (`8d215ff`, `dc12a56`, `7f7f1f4`, `2e8f059`, `2e1e418`, `40fbec8`, `7f7c238`, `d762179`, `b5b25ec`, `5d7d149`):
  - Panel *Auto-Farm Minigame* koin di extension (`8d215ff`).
  - Polling toa default, perbaikan jemput Pilot, dan HUD Airsoft (`dc12a56`).
  - Mode *Ternak Agresif* (buang tangkapan non-umpan), target umpan ternak, dan kunci auto-umpan (`7f7f1f4`, `2e8f059`).
  - Tab inventori *Ikan*, pemindahan otomatis ikan tas ke kulkas, resolusi `lemparId` dari `/api/daily`, dan perbaikan perhitungan laba mancing (`40fbec8`, `7f7c238`, `d762179`).
  - Tracker proteksi bola & cooldown tackle untuk Futsal, anti-clumping multi-pemain, sprint bola liar, refleks tembak lebih cepat, dan penghindaran kiper 2D (`2e1e418`, `5d7d149`).
  - Pemeringkatan *Gaji Tertinggi* pada lowongan kerja berdasarkan gaji skill maksimal (`b5b25ec`).

## [v2.8.1] — 2026-11-30

### Added
- **Sniper Beli Tanah, Auto Ayam/Telur, Auto Jual Kebun/Ikan, & Mancing Endgame** (`51de813`–`f5d7148`, `46664ae`, `d3afe1a`):
  - Sniper beli tanah (aktif terus tanpa jadwal), modul *Auto Ayam/Telur & Setup*, serta *Auto Jual Kebun/Ikan* (`51de813`, `27d5923`, `f5d7148`).
  - Dukungan satwa *Celeng* (13k) dan kuota babi terbaru di Berburu (`46664ae`).
  - Profil *Laut Lepas* endgame, mode *Pilot/Numpang*, dan perbaikan kru mancing (`d3afe1a`).

## [v2.6.1] – [v2.6.2] — 2026-11-30

### Added
- **Chrome Stay-Awake & Perlindungan Reload** (`05e31d6`, `8c7e587`):
  - Menjaga Chrome tetap aktif (`power` permission) selama auto mancing (`05e31d6`).
  - Menampilkan status proteksi tidur (*sleep*) dan reload di HUD (`8c7e587`).

## [v2.6.0] — 2026-11-27 s.d. 2026-11-30

### Added
- **Futsal, Auto Jaga Usaha, Auto-Kebutuhan Extension, & CI/CD Auto-Deploy** (`e156a65`–`ed4b5a8`):
  - Modul **Futsal** di extension (dukungan pertandingan live, *latihan launcher*, input 60Hz, telemetri lag, dan algoritma taktis passing/shooting) (`e156a65`, `7b8ad78`, `f370c4a`, `ed4b5a8`).
  - Modul **Auto Jaga Usaha** di backend/worker lengkap dengan pelacakan progres harian dan manajemen kapasitas/slot (`5e6fb47`, `ead708b`, `487ee81`, `f290543`).
  - Panel **Auto-Kebutuhan** di extension untuk kebutuhan karakter dan ojol (`3a4e7c8`).
  - Revamp UI & strategi mancing (anti-ikan-lepas, autopilot sadar rute, HUD bertab ringkas, daftar sonar ramai, jual maks 30) (`f506bb2`, `862f4c3`).
  - Toggle urutan kerang acak (*random shell order*) dan perbaikan bug autopilot 24m (`bdd25a0`, `7877da8`).
  - Workflow GitHub Actions auto-deploy dinamis untuk `app`, `worker`, atau `all` (`ac1421e`, `223e711`).
  - Metrik *Profit Gaji* di dashboard web dan peningkatan *Auto Kantor* dengan tampilan jam sesi (`f50bdee`, `d4b6349`).

## [v2.4.0] – [v2.5.0] — 2026-11-26 s.d. 2026-11-27

### Added
- **Radar Berburu, Smart Shell Opener, Shark Evasion, & Job Sniper** (`c05600b`–`ab3815c`):
  - Modul radar & auto-hunt `/berburu` di extension serta penyembunyian default HUD Ojol (`c05600b`, `v2.4.0`).
  - Pembuka kerang pintar (*smart shell opener*), penghindaran hiu (*shark evasion*), dan logging diagnostik diving radar (`ea1d808`, `v2.5.0`).
  - Strategi *Max Profit* mancing (umpan-ikan 2.3x, batching 5 umpan-ikan, *zeroLossGuard*, plan tracker HUD, tooltip fitur, ranking area ramai) (`450080f`, `1887fd9`, `792f815`).
  - Menu **Lowongan Pekerjaan** & **Job Sniper** terjadwal di web (multiplier gaji, lamaran langsung, mode hemat resource `wait_kosong`, cache lowongan per akun, validasi target & ETA) (`f37e963`–`dba0de9`).
  - Dukungan mengaktifkan *Auto Ojol* saat sedang bekerja (otomatis jalan setelah jam kerja selesai) (`e6aef9e`).

## [v2.3.0] — 2026-11-25 s.d. 2026-11-26

### Added & Changed
- **Modernisasi Arsitektur Web-Only & Fitur Auto Kantor/Kursus** (`7692790`–`0fd6ba6`):
  - Penyelesaian modernisasi *web-only* dan reorganisasi aplikasi berbasis fitur ke paket `app/` (`7692790`, `1076f46`, `0169396`).
  - **Auto Kerja / Auto Kantor** (dengan guard ojol, penjadwalan pause/resume sesuai jam kerja, auto *sesi-absen* & custom target poin) serta *Auto Kursus* (`0bfab88`, `aebf5d5`, `a093951`, `263d224`, `0e73666`, `f76598b`).
  - Dashboard operasional Admin, detail penggunaan worker aktif, batas user, dan fitur impersonasi (`dd897f9`, `b46a18a`, `69b4506`).
  - *Human-like behavior* dan penghindaran batu pada autopilot diving (`8a2ada2`, `cd06ffa`, `ff0c2b9`, `v2.3.0`).
  - *Human jitter* pada klaim & pemilihan order Ojol serta jeda istirahat offline acak 1j/30m (`065cca2`, `ee47486`, `718dd90`).
  - Distribusi extension via ZIP (default) dan opsi CRX3 Chrome Enterprise Policy (`ff204b8`, `f7490c8`).
  - Polling `/api/chat?toa=0` untuk menjaga status online dan integrasi antrean gambar `cek` gagal ke *Bank Angka* (`ec83765`, `0fd6ba6`, `f897772`).

## [v2.2.0] — 2026-11-23 s.d. 2026-11-25

### Added
- **Migrasi Penuh ke Platform Web & Rilis Extension Chrome** (`c083dbc`–`51717a4`):
  - Migrasi dari kontrol Telegram ke **Dedicated Web Dashboard** (`ojol.jnck.pl`), penonaktifan bot Telegram, dan penambahan extension `tools/chrome-diving-radar` (`v2.2.0`) ke image Docker (`c083dbc`, `9168536`).
  - Sistem autentikasi web mandiri (pendaftar pertama otomatis menjadi Admin terverifikasi), onboarding impor cookie langsung dengan deteksi nickname otomatis (`8fabf03`, `74a0fb9`, `8055a35`).
  - Panel Admin Web untuk semua pengaturan sistem berbasis SQLite (`40729f5`), ringkasan seluruh akun (*fleet summary*), dan kontrol segmen terpadu (`49973b0`, `977ee35`).
  - Isolasi layanan worker di container terpisah (`worker`) dari container `app` (`6325499`).
  - **Bank Angka** (*crowdsourced* captcha review queue & glyph trainer interaktif) dengan gambar captcha asli dan auto-retry order tertahan (`014fb66`, `175a7af`, `2931a4a`, `865c7a3`, `12087ce`).
  - Auto refill BBM di SPBU via API dengan verifikasi transaksi live dan penemuan toko isi ulang lokal secara dinamis (`5c794cd`, `cee9d52`, `51717a4`).
  - Metrik profit harian WIB, laba bersih, pengeluaran, persentase kenaikan, serta riwayat lengkap *Auto Belajar* (`7edc5a4`, `dd897f9`).
  - Pembaruan modul mancing ke *deep sea dipping* dengan strategi profit slot cerdas (`8fa8a6f`).

---

## Pra-Extension: Fase Fondasi & Telegram Bot — 2026-11-10 s.d. 2026-11-23

### 2026-11-19 s.d. 2026-11-23 — Ekspansi Otomasi Gameplay & Cloudflare Mesh
- **Mode Kendara & SVG Captcha Solver** (`ba54c65`): Penambahan mode *Kendara* dengan penawaran tarif (*fare bidding*), solver captcha SVG `cek`, dan pemisahan tombol *Auto Kebutuhan* (`ffff244`, `044c1c7`).
- **Cloudflare Mesh & Mimikri Browser** (`75d0e0f`, `d12f38e`, `5849416`): Routing Ojol melalui Cloudflare Mesh (`warp`), status online presence, mimikri header browser lengkap, maintenance ON/OFF manual, dan batas kerja Ojol 8 jam.
- **Otomasi Kebutuhan & Aktivitas Harian** (`65a1ee8`, `16882a5`, `7bd536a`): Penambahan *Auto Kebun & Kolam*, *Auto Belajar*, cek kesehatan BPJS, nutrisi SPPG, minigame rekreasi, latihan gym, ambang batas dinamis pintar, dan dashboard ringkasan multi-akun.

### 2026-11-12 s.d. 2026-11-17 — Rekonsiliasi, Kendaraan Mobil, & Penjadwalan
- **Dukungan Mobil & Servis** (`fe47e22`): Penambahan dukungan kendaraan mobil dan servis pada otomasi Ojol & maintenance.
- **Rekonsiliasi & Skip Aksi** (`af77433`, `7a15fdf`–`040f25a`): Rekonsiliasi aksi Ojol otomatis berdasarkan referensi dengan diagnostik detail dan opsi operator untuk melewati (*skip*) aksi tertahan.
- **Jeda Tidur & Fitur Rumah** (`332aa74`, `004beb6`, `5b3b274`): Jeda seluruh otomasi otomatis saat karakter tidur, serta pencarian rumah yang menerima tamu / belum dikunjungi hari ini.

### 2026-11-10 s.d. 2026-11-11 — Rilis Awal (Initial Foundation)
- **Fondasi Produksi & Docker** (`c06fbd1`–`7d61509`): Penyiapan otomasi Ojol produksi dengan CI terisolasi, deployment Docker + Cloudflare Tunnel, dan rekonsiliasi pencarian/trip.
- **Core HTTP Adapter (Tanpa Browser/MCP)** (`9f8cdfa`–`c2fed5c`): Pengenalan `OjolHttpApi` langsung via HTTP dengan fallback dan verifikasi live endpoint.
- **Multi-Akun & Manajemen Telegram** (`ead4e22`–`4a8461f`): Manajemen multi-akun berbasis whitelist, menu tombol interaktif Telegram, pengajuan akses dengan review admin, pemulihan worker otomatis setelah deploy tanpa replay transaksi, dan jadwal maintenance via Telegram.
