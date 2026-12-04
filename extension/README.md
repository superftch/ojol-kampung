# Chrome Extension: Kampung Pocket Lite (dulu KampungSebelah Helper; Diving, Mancing, Ojol, TPU, Berburu, Futsal & Airsoft)

Ekstensi Chrome multi-fitur untuk minigame dan aktivitas di KampungSebelah:
1. **🎯 Berburu Radar & Sniper (`/berburu`)**: Radar satwa 3D + deteksi halangan pohon (LOS), auto-bidik balistik (kompensasi gravitasi + angin), auto-tembak aman, auto-ambil, proteksi seruduk babi, dan kalkulasi cuan.
2. **👻 TPU & Pusaka Mbah Rukmi Radar (Auto-Geledah)**: HUD Live Tracker Jam Angker (23.00 - 03.00 WIB), radar 12 koordinat perabot rumah & pekarangan, transparansi server RNG (1:200), serta auto-geledah rute optimal 12 perabot.
2. **🚗 Auto-Ojol Pro (Khusus Mode Kendarai)**: Otomatisasi ojol tanpa batas 12 jam harian, auto-pilih order tarif tertinggi (max omzet), solver SVG captcha cek 2-angka instan, proteksi retry 409 penumpang turun, dan loop otomatis.
3. **🤿 Diving Radar & Full Auto-Pilot**: HUD Live Compass 3D, filter potensi mutiara (300 koin & 100 koin), auto-pilot berenang navigasi 3D, auto-buka kerang, dan auto-chain loop ke kerang berikutnya di `/diving`.
4. **🎣 Auto-Mancing Pro**: Modul otomatisasi memancing lengkap di `/mancing`: auto celup kail (laut dalam), auto sentak instan (< 100ms), smart tension reel control (gulung pintar anti-putus & anti-kendur), dan auto simpan/jual tangkapan.
5. **🥽 Asisten Lapangan Airsoft (`/airsoft`)**: HUD informasi untuk laga PvP 5 lawan 5: sisa tiket, keadaan lapangan, ronde/skor/peluru/sinyal, pengingat tiket hampir habis & laga akan mulai, serta riwayat menang/kalah.


Versi rilis ada di `package.json` (manifest dibuat saat build). Untuk pengembang: arsitektur, batas konteks, dan kontrak pesan ada di [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Setup dan tes di [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md), distribusi di [docs/DISTRIBUTION.md](docs/DISTRIBUTION.md), keamanan di [docs/SECURITY.md](docs/SECURITY.md).

---

## 🟢 Tetap Online di Semua Fitur (`presence.js`)

Secara default extension memanggil `GET /api/chat?toa=0` tiap ~45–53 detik di semua halaman KampungSebelah, sehingga akun tetap tercatat **Online** (jendela online server 120 detik) saat Diving, Mancing, Ojol, Berburu, Futsal, Airsoft, dll. Ini juga mencegah penumpang mode Numpang terlihat Offline oleh kapten Pilot. Ping dibagi antar-tab (tidak dobel), jeda otomatis 5 menit bila belum login, dan bisa dimatikan lewat tombol **🟢 Tetap Online (toa)** di popup.

## 🥽 Fitur Baru: Asisten Lapangan Airsoft (`airsoft.js`, v2.9.0)

Lapangan Airsoft (`/airsoft`) adalah laga **PvP lawan warga lain**: tim Merah lawan Biru (maksimal 5 lawan 5), sudut pandang orang pertama, kena 1 peluru langsung OUT, menang 3 ronde duluan (ronde 120 detik, maksimal 7 ronde). Tiket 5 koin berlaku 60 menit dan uangnya masuk kas desa. **Tidak ada hadiah koin**, pemenang hanya masuk papan juara mingguan. Server realtime (WebSocket) yang menentukan tembakan kena atau tidak.

Karena lawannya pemain sungguhan dan tidak ada koin yang bisa di-farm, modul ini **sengaja hanya memberi informasi**. Tidak ada bidik otomatis, tembak otomatis, anti-diam (OUT setelah diam 45 detik), atau pembelian tiket otomatis. Modul juga tidak menyentuh WebSocket laga dan tidak memanggil endpoint pembayaran hiasan (QRIS).

Fitur HUD (bisa digeser, tampil otomatis di `/airsoft`, dan bisa disembunyikan lewat popup):
- **Tiket**: sisa waktu tiket aktif (mm:ss) atau harga tiket, dari `GET /api/airsoft`. Data diambil sekali saat HUD dibuka, lalu tiap 60 detik bila opsi *Pantau loket* aktif. Halaman game sendiri memanggil endpoint ini tiap 8 detik saat di loket.
- **Keadaan lapangan**: laga/ruang tunggu/kosong, jumlah pemain Merah/Biru/antre, serta peringkatmu di papan juara.
- **Laga**: tahap (`loket`/`laga`/`latihan`), hitung mundur mulai, skor Merah–Biru dan timmu, sisa waktu ronde, peluru (peringatan ≤5, tekan R untuk isi ulang), sinyal ms, dan skor latihan. Semua dibaca dari DOM (`data-testid="airsoft-*"`).
- **Pengingat**: bunyi beep dan judul tab berkedip saat tiket tinggal ≤N menit (bawaan 5 menit) dan saat laga akan mulai (≤10 detik) ketika tab sedang di latar belakang.
- **Riwayat**: hasil tiap laga (menang/kalah/seri, skor) disimpan di `localStorage` (`ks_airsoft_history_v1`, maksimal 30 laga) beserta win rate.

Setelan disimpan di `localStorage` `ks_airsoft_helper_v1`, dan posisi HUD di `ks_hud_pos_airsoft`. Bukti endpoint dan `data-testid` ada di `docs/http-endpoints.md` bagian *Bukti Lapangan Airsoft*.

---

## 👻 Fitur Baru: TPU & Pusaka Mbah Rukmi Radar (`tpu.js`)

### 🔍 Apakah Lokasi Pusaka Bisa Diketahui Persis Duluan?
- **Fakta Teknis Kode Server & Client**:
  - **Lokasi Geografis 12 Perabot**: Koordinatnya **pasti dan presisi 100%**:
    - **7 di dalam Rumah Mbah Rukmi**: Dipan kayu, Lemari tua, Peti kayu, Tungku dapur, Gentong air, Meja kecil, dan Bale bambu.
    - **5 di Pekarangan Luar**: Tong kayu, Tumpukan kayu bakar, Kandang ayam, Lesung batu, dan Sumur tua.
  - **Keberadaan Pusaka**: **TIDAK BISA diketahui duluan di awal**.
    - Di kode resmi KampungSebelah (`tpu-rules.ts` & `0ne-rhmeq5g4d.js`), pusaka **tidak ditempatkan di objek tertentu di dalam 3D scene / client memory**.
    - Penentuan pusaka terjadi saat pemain menekan tombol **"Geledah"**, di mana browser mengirim `POST /api/tpu` (`{ aksi: "cari", tempat: "<benda_id>" }`). Server melakukan **undian RNG live berpeluang 1 : 200 (0.5%)** dan dibatasi kuota desa maksimal **1 pusaka per malam**.
  - **Solusi Paling Efektif**: Karena semua 12 benda memiliki peluang yang sama diundi oleh server, strategi terbaik adalah **menggeledah seluruh 12 perabot secepat mungkin (rute terpendek)** begitu jam 23.00 WIB tiba sebelum kuota malam diambil warga lain!

### ⚡ Kemampuan Auto-Geledah TPU:
- **⏰ Live Jam Angker Tracker**: Menghitung mundur dan mendeteksi waktu aktif jam angker (23.00 - 03.00 WIB).
- **📍 Radar Jarak & Arah Real-Time**: Menghitung jarak presisi pemain ke masing-masing dari 12 kotak interaksi perabot.
- **🏃 Auto-Pilot Rute Optimal**: Karakter otomatis berjalan teratur menelusuri 12 perabot dari pekarangan luar hingga perabot dapur/kamar dalam rumah Mbah Rukmi.
- **🔍 Auto-Geledah & Auto-Close**: Otomatis menekan geledah saat tiba di jarak $\le 1.1$m, menunggu animasi 5 detik, membaca loot pusaka, dan otomatis menutup dialog untuk lanjut ke perabot berikutnya sampai selesai!
- **✋ Draggable Floating Panel**: HUD melayang dengan checklist 12 benda dan tombol Start/Stop yang bisa digeser bebas ke mana saja.

---

## 🚗 Fitur Baru: Auto-Ojol Pro (Khusus Mode Kendarai)

- **⚡ Keunggulan Mutlak Mode Kendarai**:
  - **Tanpa Batas 12 Jam Harian (`tanpa_batas: true`)**: Berbeda dengan mode otomatis biasa yang dibatasi kuota 12 jam (`narikMaksMenit: 720`) dan aturan istirahat wajib 30 menit, order mode kendara dapat dijalankan nonstop tanpa terkena limit harian server!
  - **🧭 Checkpoint-Following Autopilot (Taat Marka Jalan & Anti-Tabrak Rumah)**:
    - Mengaitkan diri secara langsung ke instance renderer 3D desa (`window.__KS_VILLAGE_INSTANCE`) via prototype hooks & React Fiber scanner.
    - **Jalan Terdekat**: Mengikuti array checkpoint jalur terpendek BFS resmi dari jaringan jalan desa (`inst.nav.route.pts`).
    - **Ikuti Per Checkpoint (Sekuensial Murni)**: Mengikuti setiap titik checkpoint secara berurutan ($P_0 \to P_1 \to P_2 \dots$). Checkpoint hanya berganti ke tikungan berikutnya setelah motor benar-benar tiba di persimpangan (radius $\le 0.45$ petak), dilarang memotong serong diagonal.
    - **Terkunci di Tengah Jalur Jalan (Anti-Tabrak Rumah)**:
      - Pada jalan vertikal ($X = \text{tetap}$): posisi $X$ dikunci di garis tengah aspal ($|X - X_{\text{jalan}}| \le 0.28$), motor melaju murni pada sumbu $Y$.
      - Pada jalan horizontal ($Y = \text{tetap}$): posisi $Y$ dikunci di garis tengah aspal ($|Y - Y_{\text{jalan}}| \le 0.28$), motor melaju murni pada sumbu $X$.
      - Tidak akan pernah keluar aspal atau menabrak dinding rumah/pekarangan warga di tepi jalan.
    - **Anti-Stuck Nudge Searah Jalan**: Jika tertahan $> 300$ms di tikungan, dorongan *nudge* hanya bergerak sejajar sumbu aspal jalan (tidak pernah mendorong ke samping menuju rumah warga).
    - **Radius Tiba Resmi Game**: Auto-stop dan transisi saat tiba di radius jemput/antar $\le 1.4$ petak (sesuai threshold resmi game `t2.Y`).
  - **Smart Bid & Max-Omzet Engine**: Selalu memprioritaskan dan memilih order dengan tarif koin (`fareMilli`) paling tinggi di antara 3 tawaran yang masuk, dengan prioritas tambahan untuk pesanan warga (*warga*).
  - **Auto-Isi Ulang Acak & Hemat (Ojol & Kebutuhan)**: Pembelian bensin memakai SPBU terdekat, sedangkan bengkel, konter pulsa, serta toko kebutuhan (saat fasilitas gratis cooldown/habis) menyampel secara acak toko buka di desa akun dari `/api/tujuan` (`shared/shop-selection.ts`), memeriksa harga menu terlebih dahulu, memilih biaya termurah (mengacak bila setara), dan hanya memberi peluang sangat kecil (~3% atau cadangan terakhir) ke `akademis.ai`.
  - **Auto-Solver SVG Captcha Cek (2 Digit Instan)**: Menganalisis dan memecahkan gambar cek verifikasi SVG pengemudi secara lokal dalam hitungan milidetik menggunakan template bank bentuk geometri polyline, dan otomatis mengisi input form tanpa intervensi manual.
  - **Proteksi 409 "Penumpang Sedang Turun"**: Menangani jendela waktu turun penumpang (`turun_detik: 8`) secara otomatis dengan timer jeda aman (9 detik) sebelum mengulang klaim pencairan ongkos, mencegah kegagalan order.
  - **🛡️ Proteksi Anti-Bot Cek Kilat (>2.5 Detik)**: Menahan jeda minimal $\ge 2.8$ detik setelah tiba di tujuan sebelum mengklik klaim ongkos, menghindari hukuman deteksi script server yang memicu verifikasi captcha di setiap order.
  - **🎛️ Floating Glassmorphism Controller (Draggable / Free Move)**: Panel kontrol melayang di layar desa dengan tombol Mulai/Stop, counter total order selesai, total omzet koin harian, dan log riwayat aktivitas real-time. Posisinya dapat digeser bebas dan tersimpan otomatis di `localStorage`.

---

## 🎣 Fitur Baru: Auto-Mancing Pro (Natural & Zero-Loss) (`/mancing`)

- **🌿 Mode Gerakan Natural Manusiawi (Anti-Bot / Human Rhythm)**:
  - **Refleks Sambaran Manusia**: Jeda sentak kail diacak alami antara `220ms - 380ms` (bukan instan 0ms robot), tetap jauh di bawah batas waktu 10 detik game.
  - **Koordinat Pointer Acak**: Event klik mouse dikirim dengan koordinat $(x, y)$ acak di dalam tombol, bukan titik $(0,0)$ robotik.
  - **Jeda Celup Kail Alami**: Cooldown antar celupan diacak `2.2s - 3.8s`, menyerupai jeda manusia saat menurunkan kail lurus ke laut dalam dan memasang umpan.
  - **Jeda Inspeksi Tangkapan**: Jeda `1.4s - 2.5s` sebelum menekan Simpan/Jual, mensimulasikan pemain membaca kartu nama & berat ikan.

- **🛡️ Zero-Loss Engine (Pasti Untung & Anti-Rugi)**:
  - **🧭 Autopilot Navigasi Presisi & Stop di 5/5 Bar Sonar**: Membaca koordinat spot gerombolan ikan (`titik`) dengan *spot-lock hysteresis*, kemudi analog proporsional (`setInput` tanpa bentrok keyboard + koreksi polaritas belok otomatis), pengereman cerdas mendekati spot, dan pembacaan bar sonar langsung. Kapal otomatis berhenti begitu mencapai **5/5 bar** pada rentang kedalaman target (atau di inti spot 5–8m bila spot terbaik di bawah 5 bar).
  - **⚡ Tindakan Cepat Alami (Tanpa Delay Kaku 1s, Tetap Human Jitter)**: Menghapus jeda kaku 1 detik antar aksi toko/alat dan menggantinya dengan refleks manusiawi dinamis `140ms - 280ms`.
  - **🔄 Long-Hold Hysteresis Reel Control (`29–45% ⇄ 70–85%`) & 🛡️ Zero-Loss Guard**: Mengganti spam klik 40ms dengan siklus tahan-panjang acak ala manusia: menarik secara kontinu dari ambang bawah acak `29%–45%` hingga ambang atas acak `70%–85%`, lalu melepas murni hingga ambang bawah berikutnya. Saat **Zero-Loss** aktif (default ON), proteksi anti-putus & anti-lepas melepas cepat di zona merah (`<0.6s` batas putus) dan menahan ulang otomatis bila gulungan terlepas di tengah tarikan.
  - **📋 Riwayat Harian Lengkap & Akuntansi Laba Akurat**: Menampilkan jumlah tangkapan hari ini secara bersih, daftar riwayat **seluruh tangkapan & kerugian hari ini** (scrollable, tersimpan harian) beserta badge aksi (`Jual`/`Simpan`/`Lepas`/`Buang`/`Makan`/`Umpan`), dan deteksi otomatis umpan hilang (`Dimakan`, `Putus`, `Lepas`, `Batal`) sesuai jenis umpan sebenarnya (Cacing `-0.20`, Udang `-0.30`, Cumi `-0.50`, Ikan `0.00`) yang langsung diperhitungkan di `Laba Hari Ini`.
  - **Smart Bag Fallback (Tas Penuh $\rightarrow$ Auto Jual)**: Jika tas ikan penuh sehingga tombol simpan tidak aktif, sistem otomatis beralih menjual tangkapan menjadi koin desa agar tidak ada ikan yang hangus atau terbuang.
  - **Anti-Sampah**: Otomatis membuang/menjual tangkapan sampah (seperti Sandal Jepit) untuk mengosongkan slot tas demi ikan bernilai tinggi.
  - **🎛️ Template Preset + Settings Terpisah & Persistensi HUD (`localStorage`)**:
    - **Template 1-Klik (`🎯 Template`)**: Pilih **`🚀 Just Go`** *(langsung jalan pakai umpan apa saja yang terpasang — Cacing / Udang / Cumi / Ikan, dan otomatis lanjut ke stok umpan milik sendiri lainnya bila habis)*, **`🦑 Cumi`**, atau **`🐟 Ternak`** untuk langsung mengisi seluruh rekomendasi `Settings` secara otomatis (dapat diubah manual kapan saja dengan indikator `Custom`).
    - **`🌊 Laut Lepas · Endgame`**: Wajib **Kapal nelayan** atau **Kapal besar** (termasuk Kapal besar sewaan; laut lepas ≥450 m) + **Joran samudra** terpasang — start ditolak bila syarat belum lengkap. Pakai umpan-ikan (2.3×) selama stok ada, lalu Cumi; autopilot berlayar ke laut lepas ≥50 m (zona marlin 50 m, layaran 44 m, tuna 40 m) dan Celup + Jual Semua (otomatis reset `rodCountMode` ke `auto` dan `sellMethod` ke `all`). Jaring otomatis menunggu kedalaman ≥20 m saat menuju laut dalam (peluang Cumi 45% vs 5% di dermaga); lampu kapal otomatis ON di malam hari saat sinyal < 5/5 dan OFF saat siang atau saat sudah 5/5 Ramai di Laut Lepas (mencegah bonus 1,5× ikan kecil/sedang mengencerkan Marlin/Layaran/Tuna). Memakai semua joran kapal saat umpan gratis (Kapal nelayan / Kapal besar = 3 joran, 3 umpan per lemparan; game otomatis mengurangi bila stok umpan kurang). Biaya umpan di Laba Hari Ini ikut dikali jumlah joran. Harga umpan dibaca live dari `GET /api/pancing` (`umpan[].hargaMilli`, per butir: cumi 0,5 koin; 3 joran = 1,5 koin/lemparan). Karena jumlah ikan per hari dibatasi, 3 joran hanya dipakai bila umpannya gratis (umpan-ikan); dengan Cumi/umpan berbayar tetap 1 joran agar laba per ikan maksimal. Profil lain tetap 1 joran.
    - **🧭 Mode Kapal: Pilot / Numpang** (kartu di atas Template, dikunci selama Auto-Mancing berjalan):
      - **Pilot**: kemudi sendiri dengan template Gas Aja / Cumi / Ternak / Laut Lepas. Panel kru menampilkan kursi kapal, penumpang (tombol *Turunkan*), ajakan terkirim (*Batal*), dan daftar teman (sedang mancing → online → offline) dengan tombol **Ajak** (`POST /api/pancing/kru {aksi:"ajak"}`). Tombol **📌 Pin** menandai kru tetap: bila kru itu turun/ter-kick/ajakannya habis, extension otomatis mengajaknya lagi (cek tiap ~10 dtk, hanya bila teman online/sedang mancing & kursi masih ada, jeda 60 dtk per teman). *Turunkan*/*Batal* manual otomatis melepas pin. Ajak ulang baru dikirim setelah kru terlihat absen ≥15 dtk (dicocokkan via ID & nama) agar tidak pernah mengirim ajakan ke penumpang yang masih duduk di kapal. Penumpang Naik bareng tidak lagi dihitung sebagai "perahu warga" oleh anti-dempet kapten: disaring lewat penanda `ikut`, nama kru dari `/api/pancing/kru`, dan deteksi perahu yang "ikut terbawa" (tetap <12 m saat kapal kita melaju ≥25 m). Catatan game: penumpang otomatis turun bila kapal kapten tak terlihat >12 dtk (mis. tab kapten/penumpang disembunyikan, karena koneksi realtime game berhenti saat tab tersembunyi). Client game mengenali kapal kapten lewat `teman.kode` (dari look realtime `a.a.kr`, hanya diisi saat entri dibuat); bila kode kosong padahal kapal kapten terlihat & namanya cocok dengan kapten di `/api/pancing/kru`, game-bridge mengisinya agar penumpang tidak terus "Kapal X sudah pergi". **🚏 Titik jemput** (bukti log kru 30 Nov 2026): realtime game hanya mengirim perahu di sekitar kita, jadi kapten yang jauh tidak pernah terlihat penumpang dan client penumpang auto "turun" 12 dtk setelah naik. Karena itu tombol **Ajak** hanya aktif bila perahu teman terlihat (≤120 m, label "dekat"/"jauh"), mode Numpang hanya menerima ajakan dari kapal yang terlihat, penumpang yang belum naik berlayar ke titik jemput (x 0, z −622: tepi utara teluk di batas pelampung, titik terjauh yang masih bisa dicapai perahu awal/jukung, dekat laut lepas sehingga kapten tidak perlu pulang ke dermaga) dan menunggu di sana, dan kapten (Pilot + autopilot) yang kehilangan kru 📌 kembali ke titik jemput, menunggu ≤2 menit sampai kru terlihat & naik, lalu lanjut mancing (coba lagi 5 menit kemudian bila tidak ada). Tombol **📋 Salin log kru** menyalin log diagnostik (aksi kru halaman game & extension, kapan kapten tak terlihat, isi peta teman).
      - **🤝 Teman sekapal (Pilot & Numpang)**: tiap ~30 dtk extension otomatis **menerima** permintaan teman dan **menambahkan** teman (lewat pencarian nama persis & unik) **hanya** untuk orang di kapal yang sama: saat Numpang = kapten + penumpang lain, saat Pilot = penumpang kapalmu. Permintaan dari orang lain diabaikan; extension tidak pernah menolak/menghapus teman. Coba ulang per nama paling cepat 10 menit.
      - **Numpang**: otomatis memakai profil Numpang dan **menerima ajakan otomatis** (klik *Naik* di kartu ajakan game) walau Auto-Mancing belum Start. Hanya Celup saat sudah di kapal teman **dan kapal kapten sudah diam ≥4 dtk** (pergeseran ≤1.5 m, tidak berbelok) — selama kapten masih berlayar statusnya "Menunggu Kapal Stabil", autopilot kemudi mati (kapten yang mengemudi), 1 joran, umpan-ikan lalu Cumi, Jual Semua. Ada tombol *Turun ke perahuku*. Selama menunggu ajakan, jaring di perahu sendiri tetap dipakai.
    - **Settings (`⚙️ Settings`, bisa dilipat)**:
      - **Dropdown `Hasil` (2 opsi jelas, tanpa buang ikan)**: **`⚖️ Hybrid (Jual Mahal, Simpan Murah)`** *(default — jual $\ge$ batas `1.00`/`1.20`/`1.40`, simpan di bawah batas)* atau **`💵 Jual Semua (> Modal Umpan)`** *(jual semua ikan yang nilainya lebih tinggi dari modal umpan, kecuali ikan kecil yang otomatis dijadikan `umpan-ikan`)*.
      - **Dropdown `Stop`**: `Jual + Tas Penuh (40/40)` *(default)*, `Jatah Jual Habis (20/20)`, atau `Umpan Habis`.
      - **Simpan Otomatis (`localStorage`)**: Template, dropdown, posisi lipat, dan semua checkbox tersimpan otomatis di `ks_mancing_settings_v1`.
  - **Aman Tanpa Belanja/Buang Tak Terduga (Opt-In OFF Default)**: Ganti antar umpan milik sendiri (termasuk batch 5 umpan-ikan pada mode *Ternak Umpan Ikan*) berjalan otomatis dan gratis, ditambah jendela tenggang 3 detik agar umpan terakhir selesai hingga tuntas. Opsi belanja otomatis (**Auto Beli Umpan** & **Auto Upgrade Joran & Pendingin**) disediakan sebagai checkbox opt-in yang **mati secara default**.

- **📊 Kalkulasi Matematis: Umpan & Upgrade Paling Worth It**:
  - **Tabel Umpan (Batas BUMDes: 20 Ekor / Hari)**:
    | Jenis Umpan | Harga Beli | Target Ikan | Omzet per 20 Ekor | Modal (20 Ekor) | **Net Profit Bersih** | **Peringkat ROI** |
    | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
    | **Umpan Cumi** | 0.5 koin | Besar & Raksasa (2kg - 32kg+) | 45.0 - 70.0+ koin | 10.0 koin | **+35.0 - 60.0+ koin** | 🥇 **Juara 1 (Paling Cuan)** |
    | **Umpan Udang**| 0.3 koin | Sedang & Besar (300g - 5kg) | 22.0 - 32.0 koin | 6.0 koin | **+16.0 - 26.0 koin** | 🥈 **Juara 2 (Hemat Modal)** |
    | **Umpan Cacing**| 0.2 koin | Kecil (100g - 300g) | 8.0 - 9.2 koin | 4.0 koin | **+4.0 - 5.2 koin** | ❌ **Rugi Kuota Harian** |

  - **Tabel Upgrade Joran (Permanen Milik Selamanya)**:
    | Nama Joran | Biaya Koin | Efek Spesial | Manfaat Profit & BEP |
    | :--- | :--- | :--- | :--- |
    | **Joran Bambu** | 0 koin (Gratis) | Normal | Joran standar awal. |
    | **Joran Tonda** | 60 koin | 1.8× sambaran ikan cepat + **Tarik Ringan (`mudah: 1`)** | **Sangat Direkomendasikan!** Menarik ikan jauh lebih cepat dan anti-lepas. Balik modal hanya dalam 1.5 hari mancing cumi. |
    | **Joran Samudra** | 120 koin | 2.0× sambaran ikan raksasa + **Tarik Ringan (`mudah: 1`)** | **Best Late-Game!** Khusus pemancing laut lepas pemburu kuwe, tuna, layaran, dan marlin. |
    | **Joran Karang** | 30 koin | 1.8× sambaran ikan karang | Pilihan awal jika koin belum cukup untuk Tonda. |

- **🎛️ Floating Glassmorphism Controller (Free Move / Draggable)**: Panel kontrol melayang di halaman `/mancing` dengan indikator status fase real-time, saklar proteksi, dan riwayat tangkapan. Dapat digeser bebas (drag & drop) ke posisi mana saja di layar, posisi tersimpan otomatis di localStorage, dan dapat di-reset dengan double-click pada header.

---

## 🤿 Fitur Diving Radar & Auto-Pilot (`/diving`)

1. **✨ Status Kerang Potensi Tersedia (Real-time Live Tracker)**:
   - Menampilkan jumlah sisa kerang berpotensi mutiara yang **masih tersedia (belum dibuka)** di laut saat ini (Breakdown: 💎 300 koin dan 🟡 100 koin).
2. **💎 Filter Khusus "300 Koin" (Mutiara Langka)**:
   - Menyaring dan hanya memandu ke kerang palung gelap ($\ge 40$ meter) berisi mutiara langka senilai 300 koin.
3. **Auto Berenang Langsung ke Sasaran**:
   - Arah hadap karakter dan sudut kamera langsung tertuju ke kerang target dengan dorongan renang maju dan penyesuaian kedalaman vertikal.
   - **🪨 Anti-Nyangkut (Hindari Batu)** (`src/features/diving/avoid.ts` + `src/features/game-bridge/page.js`):
     - Temuan statis dari bundle `1j_v3n6k6p7js.js` (24 November 2026): game hanya menabrakkan pemain dengan `dunia.batuBesar` (bola `{x,y,z,r}`, batu skala ≥ 2), dorongan keluar `r + 0.45`. Berenang lurus ke pusat batu membuat dorongan sama dengan laju maju, jadi karakter diam.
     - Tiap 50ms perencana mensimulasikan 14 m ke depan untuk 13 sudut belokan dan 3 pilihan naik/turun. Jalur lurus dipakai bila bebas; jika tidak, dipilih belokan atau naik/turun paling kecil yang bebas dari batu (jarak aman +1 m), dengan hysteresis agar tidak bolak-balik.
     - Pengaman: bila posisi bergerak < 0.35 m dalam 700 ms, auto-pilot mundur, bergeser ke samping, lalu naik, bergantian sisi dan makin lama (maks. level 5). Nyangkut tidak pernah menghentikan auto-pilot; penghitung kembali 0 begitu bergerak ≥ 0.35 m. Jeda antar tick > 500 ms dianggap tab di latar belakang (timer ditahan Chrome dan game berhenti menggerakkan karakter), sehingga pengukuran diulang dan tidak dihitung nyangkut.
     - Satu-satunya henti otomatis adalah `no_progress`: 3 × 12 detik tanpa mendekat ≥ 1 m ke kerang. Pintasan dengan Cmd/Ctrl/Alt (mis. Cmd+Opt+Panah pindah tab) tidak lagi membatalkan auto-pilot.
     - Kerang tersembunyi di dalam/di balik batu: navigator mencari titik berdiri di luar zona batu yang masih dalam jangkauan buka (≤ 2,8 m), lalu menuju titik itu, bukan ke pusat kerang. Ini mencegah berputar-putar di atas batu. Bila tidak ada titik layak, jarak aman dilonggarkan bertahap, dan setelah 3 kali 9 detik tanpa mendekat ≥ 1 m auto-pilot berhenti dengan alasan `no_progress`.
     - Judul pill HUD berubah menjadi "🪨 Menghindari batu" atau "🛟 Lepas dari batu".
     - Belum diukur live: rasio laju naik/turun terhadap laju horizontal (diasumsikan 0.45). Dasar laut tidak memblokir pemain, hanya mengangkatnya.
   - **Acak Target** mengubah pilihan kerang dalam rantai otomatis. Peluang memilih dari tiga kandidat utama terdekat tetap 60%, 25%, dan 15%, dengan selingan 1–2 kerang dangkal per sesi pada mode yang memakainya. Tombol **Arahkan Panah ke Kerang Terdekat** memakai rute terhitung.
   - **Mode Manusia** menambahkan goyangan arah, jeda sambil menoleh saat jalur tenang, dan variasi jeda sebelum serta antar pembukaan. Kedua pilihan tersimpan terpisah. Saat pertama diperbarui, Acak Target mengikuti nilai Mode Manusia yang tersimpan.
   - Belokan di jalur tenang dibatasi 3 rad/detik, termasuk saat Mode Manusia mati. Dorongan ke depan berkurang saat melakukan belokan lebar. Perputaran karakter saat berenang mengikuti animasi game. Navigator dapat langsung mengubah kemudi saat menghindari batu atau kabur dari hiu.
   - **🔓 Buka kerang yang benar** (`src/features/diving/open.ts`, v2.4.0): "tiba" diukur dengan rumus jarak game (`kerang.y + 0.3`, jangkauan 3,2 m), bukan jarak ekstensi. Klik tombol "Buka kerang" hanya bila tombol game ada. Kerang dianggap terbuka hanya bila game menandai `dibuka`. Klik yang diabaikan atau ditolak server dicoba ulang (maks. 3 kali, jeda bertambah). Bila tetap gagal, kerang dilewati dan rantai lanjut. Kontrol yang dikunci game (`kunci`, `tertangkap`) tidak dihitung nyangkut.
   - **🦈 Kabur dari hiu** (`src/features/diving/shark.ts`, v2.5.0): saat auto-pilot aktif, hiu dalam radius 70 m, hiu memburu, atau indikator merah di HUD game menyala, karakter langsung naik penuh sambil menjauh dari hiu (batu tetap dihindari). Di kedalaman < 4,5 m ia berhenti dan menjaga kedalaman 3-5 m sampai hiu pergi atau lebih jauh dari 100 m, lalu lanjut setelah jeda 1,5-4 detik. Pembukaan kerang yang sedang berjalan dibatalkan dan diulang setelah aman.
     - Dasar dari bundle game: hiu hanya memburu bila kedalaman > 6 m dan jarak < 45 m, tidak bisa naik di atas 6 m, lajunya 2,5 m/s (4,4 m/s saat menyergap), sedangkan laju renang pemain turun sampai 0,55x di kedalaman. Hiu tidak bisa dikalahkan secara horizontal; satu-satunya jalan aman adalah naik.
     - Penjaga hiu tetap menyala selama jeda antar kerang (maks. 15 detik). Setelah STOP manual atau tombol keyboard, kendali kembali penuh ke pemain.
     - Batas: nilai `tangkap_m` dan lama sergap tidak terbaca dari konfigurasi, jadi simulasi di `tests/test-diving-shark.test.mjs` memakai asumsi. Hiu yang sudah sangat dekat (< 20 m) di kedalaman besar tidak dijamin terlewati. Penjaga hanya aktif saat auto-pilot aktif atau jeda rantai.
   - **📋 Log diagnostik**: buffer 400 entri di game-bridge (`src/features/game-bridge/page.js`) (start, stop, nyangkut, tiba, klik, tiap 5 detik). Salin lewat tombol "Salin Log Diagnostik" di panel radar, atau `__KS_DIVING_DUMP()` di konsol.
   - **🔴 Tombol STOP**: tampilan dihitung dari status nyata dan disinkronkan tiap frame. Biru "Auto Jalan" = diam, merah berdenyut "STOP Auto Jalan" = berenang, kuning berdenyut "STOP (jeda)" = jeda menuju kerang berikutnya. Alasan berhenti tampil di judul HUD. Diuji di `tests/test-diving-hud-ui.test.mjs`.
4. **Auto Buka Kerang & Auto-Chain Loop**:
   - Otomatis membuka kerang saat tiba ($\le 2,8$ meter), menandai sudah dibuka, lalu berlanjut ke kerang berpotensi terdekat berikutnya.
5. **Emergency Stop (Override)**:
   - Tekan tombol `W`, `A`, `S`, `D`, `Space` pada keyboard kapan saja, atau klik tombol merah `⏹ STOP`.
6. **🎯 Free Move / Draggable HUD (Nav Compass & Radar)**:
   - Panel Radar dan Kompas Arah kini dapat digeser bebas (free move / drag & drop) ke mana pun di layar sesuai kenyamanan pandangan.
   - Posisi tersimpan otomatis di browser (`localStorage`), aman dari batas layar saat resize, dan dapat di-reset ke posisi default cukup dengan melakukan double-click pada header / handle drag (`⠿`).

---

### 📊 Knowledge Base & Logika Server Mutiara Diving

Berdasarkan bedah source code game engine resmi (`src/lib/diving-rules.ts`, `src/lib/diving.ts`, dan chunk `1j_v3n6k6p7js.js`):

#### 1. Kuota Terbatas & Kolam Bersama (*Shared Global Pool*)
- **Total Kerang di Laut**: Ada **48 kerang fisik** di dasar laut (posisi 3D deterministik berdasarkan seed tanggal harian).
- **Kuota Mutiara Server**: **Hanya ada 7 mutiara per hari** untuk seluruh pemain di 1 server:
  - **5 Mutiara Biasa (100 koin)**: Bernilai Rp100.000 / 100 koin, dibeli langsung oleh kas desa Pulau Seberang.
  - **2 Mutiara Langka (300 koin)**: Bernilai Rp300.000 / 300 koin, berada di palung gelap berisiko hiu.
- **Kategori Kedalaman Laut**:
  - **Cetek ($< 18$m)**: 10 kerang $\to$ **100% PASTI KOSONG**. Dilarang oleh server berisi mutiara. Radar otomatis mengabaikan kerang cetek ini.
  - **Lereng ($18\text{m} - 39\text{m}$)**: 29 kerang $\to$ **Kandidat Mutiara Biasa (100 koin)**.
  - **Palung ($\ge 40$m)**: 9 kerang $\to$ **Kandidat Mutiara Langka (300 koin)**.

#### 2. 🕒 Tabel Jadwal & Probabilitas Kemunculan Mutiara (`muncul_jam`)
Server sengaja tidak menaruh semua mutiara di awal hari (jam 00:00) agar tidak diborong oleh satu pemain. Mutiara baru "diisi" ke dalam kerang pada menit acak di rentang jadwal berikut:

| Kategori Mutiara | Nilai Jual | Kuota / Hari | Jendela Waktu Server (`muncul_jam`) | Peluang Sudah Muncul |
| :--- | :---: | :---: | :--- | :--- |
| **Mutiara Langka Sesi 1** | **300 koin** | 1 butir | `07:00 – 14:00 WIB` (Siang) | 50% pada `10:30`, pasti sudah muncul pada `14:00` |
| **Mutiara Langka Sesi 2** | **300 koin** | 1 butir | `15:00 – 22:00 WIB` (Malam) | 50% pada `18:30`, pasti sudah muncul pada `22:00` |
| **Mutiara Biasa #1** | 100 koin | 1 butir | `06:00 – 10:00 WIB` (Pagi) | 50% pada `08:00`, pasti sudah muncul pada `10:00` |
| **Mutiara Biasa #2** | 100 koin | 1 butir | `09:00 – 13:00 WIB` (Siang) | 50% pada `11:00`, pasti sudah muncul pada `13:00` |
| **Mutiara Biasa #3** | 100 koin | 1 butir | `12:00 – 16:00 WIB` (Sore) | 50% pada `14:00`, pasti sudah muncul pada `16:00` |
| **Mutiara Biasa #4** | 100 koin | 1 butir | `15:00 – 19:00 WIB` (Sore-Malam) | 50% pada `17:00`, pasti sudah muncul pada `19:00` |
| **Mutiara Biasa #5** | 100 koin | 1 butir | `18:00 – 22:00 WIB` (Malam) | 50% pada `20:00`, pasti sudah muncul pada `22:00` |

Rules game hanya menyebut jam acak di dalam rentang `muncul_jam`, tanpa jam favorit. Karena itu tidak ada "golden window": peluang muncul sama di setiap bagian jendela, dan peluang mutiara sudah ada naik lurus dari 0% di awal jendela sampai 100% di akhir. Radar memakai model ini untuk angka "Peluang: ~X%" di HUD (`computePearlProbabilities` di `src/features/diving/route.ts`). Angka itu lalu dikurangi mutiara yang sudah ditemukan (counter server dan tracker), lalu dibagi jumlah kerang kandidat yang belum dibuka. Makin malam, makin besar juga kemungkinan mutiara sudah diambil penyelam lain.

> [!NOTE]
> Jam dan menit pastinya diundi secara rahasia di sisi **SERVER**. Client browser tidak pernah dikirimi timestamp pasti untuk mencegah bot/script melakukan *sniping* pada detik tertentu.

#### 3. ❓ Mengapa Buka 9/9 Kerang Palung Bisa Tetap Kosong?
Banyak pemain bingung saat membuka semua 9 kerang palung ($\ge 40$m) tetapi muncul pesan *"Kerang ini kosong. Cari kerang lain."*:
1. **Radar Menandai "Kandidat Kedalaman", Bukan Kepastian Isi**: Di palung memang ada 9 kerang, tetapi kuota mutiara langka hanya 2 per hari. Minimal 7 kerang palung memang dijamin kosong.
2. **Jam Acak Sesi Belum Tercapai**: Jika Anda menyelam pukul 18:30 pada sesi malam (`15:00 - 22:00`), dan server mengundi jam spawn jatuh pada pukul 20:15, maka pada pukul 18:30 seluruh 9 kerang palung **memang belum diisi mutiara oleh server**.
3. **Sudah Diambil Penyelam Lain**: Karena sifatnya *shared pool*, jika ada penyelam lain yang membuka kerang tersebut 10 menit sebelum Anda, mutiara langka tersebut sudah diambil.

#### 4. 💡 Strategi Efisiensi Tiket (10 Koin) & Profit Maksimal
1. **Baca Counter Modal Sebelum Bayar Tiket**:
   - Selalu periksa baris dialog dermaga: *"Mutiara hari ini: X dari 7 belum ditemukan. Y di antaranya mutiara langka..."*
   - Jika tertulis **`0 mutiara langka`**: Jangan buang waktu dan oksigen berenang ke palung $\ge 40$m!
2. **Sapu Kerang Lereng (100 Koin) Saat Palung Kosong**:
   - Jika Anda sudah membuka kerang palung dan kosong, jangan sia-siakan sisa tabung oksigen (30 menit).
   - Segera klik filter **`🟡 100 & 300`** pada Radar: ada **29 kerang lereng (18m–39m)** yang jaraknya saling berdekatan. Peluang mendapatkan mutiara biasa (100 koin) jauh lebih besar (kuota 5 butir/hari).
3. **Waspada Hiu ($\ge 6$m)**:
   - Hiu berpatroli tiap 8 menit selama 70–100 detik di kedalaman $> 6$ meter. Jika sirene berbunyi atau sirip hiu mendekat, segera tekan tombol **Naik** ke kedalaman $< 6$m (zona aman hiu) agar tidak tertangkap dan dirawat 12 jam di rumah sakit.

#### 5. 🗺️ Panduan Akses Lokasi & Titik Koordinat
Diving hanya dapat dimulai jika akun Anda berada di **Pulau Seberang** (`diPulau: true`). Jika berada di daratan utama, tombol "Mulai menyelam" dikunci:
1. **Menyeberang ke Pulau Seberang**:
   - **Kapal Penyeberangan (2 koin)**: Datang ke Dermaga Pantai Sebelah (`X: 113, Y: -22`), naik kapal selama 30 detik ke Pelabuhan Pulau Seberang (`X: 1120, Y: 122`).
   - **Pesawat Desa (5 koin)**: Datang ke Bandara Kampung Sebelah (`X: 171, Y: 43`).
2. **Dermaga Diving Laut Seberang**:
   - Terletak di pantai utara Pulau Seberang.
   - Pintu masuk: `X: 1197, Y: 11`, Papan nama: `X: 1199, Y: 3`.
   - *Cara termudah*: Buka menu **"Mau ke mana"** pada peta, cari **`Diving`**, dan klik untuk panduan rute otomatis.

---

## 🚀 Cara Memasang & Memperbarui di Chrome

### Pasang dari ZIP (Load unpacked)

1. Unduh `.ZIP` dari dashboard (`/api/extension/download`), lalu ekstrak.
2. Buka `chrome://extensions`, aktifkan **Developer mode** di pojok kanan atas.
3. Pilih **Load unpacked** -> pilih folder `kampungsebelah-extension`.

Untuk memperbarui: ekstrak ZIP terbaru ke folder yang sama, lalu klik **🔄 Reload** pada kartu extension dan muat ulang tab game. Pengaturan tetap tersimpan karena ID extension tidak berubah selama folder yang sama dipakai.

> Mulai v3.0.0 distribusi `.crx`, `update.xml`, dan file policy enterprise dihapus. Pengguna CRX lama perlu menghapus extension lama (dan policy-nya bila pernah dipasang) lalu memasang ulang dari ZIP.

### Build dari source

Lihat [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): `npm ci && npm run build`, lalu **Load unpacked** folder `extension/dist/`.

Setelah terpasang, buka halaman game untuk memunculkan panel kontrol:
- Untuk Auto-Ojol: `https://www.kampungsebelah.com/?narik=1` (atau buka desa langsung)
- Untuk Diving: `https://www.kampungsebelah.com/diving`
- Untuk Mancing: `https://www.kampungsebelah.com/mancing`
- Untuk Berburu: `https://www.kampungsebelah.com/berburu`
- Untuk Airsoft: `https://www.kampungsebelah.com/airsoft`
