# Inventaris API client KampungSebelah

Inventaris request gameplay lengkap ada di [katalog API client](http-gameplay-catalog.md). Panduan development tersedia di [development lokal](local-development.md).

Inspeksi 11 November 2026 WIB: bundle client dibaca sebagai teks, lalu GET dan POST terpilih diverifikasi melalui sesi pemilik akun. Source/capture awal berada di `.local/http-discovery`, diabaikan Git dan direktori mode0700. Salinan cookie inspeksi dihapus setelah verifikasi. Analisis REA bersifat statis dan graph semantik parsial; bukan bukti eksekusi seluruh route.

Bundle awal `0wwcgg-bq-sxa.js` SHA256: `29798a21c5b7a06ea883e76e804e9629f30f07bca625ded74d8356e13352d74e`. Runtime tidak mem-pin nama bundle; halaman dan configVersion aktif menentukan konfigurasi yang dibaca.

## Request KampungSebelah

Tabel ini mencakup seluruh request yang dipanggil adapter Ojol ke `https://www.kampungsebelah.com`. Kolom bukti membedakan hasil probe live sebelumnya dari pemeriksaan kode adapter saat ini.

### Mimikri Header Browser (Browser Header Mimicry)
Setiap request ke `https://www.kampungsebelah.com` kini menyertakan header browser lengkap untuk menghindari deteksi otomasi dan WAF:
1. **Identitas Browser Statis Per-Akun (`browser-identity.json`)**:
   - Setiap akun wajib memiliki 1 identitas browser (`User-Agent`, `sec-ch-ua`, `sec-ch-ua-platform`, `sec-ch-ua-mobile`) yang disimpan secara persisten di `<runtime_dir>/browser-identity.json`.
   - Header identitas ini bersifat statis permanen untuk akun tersebut dan tidak pernah berubah antar request, meniru satu instalasi browser desktop yang konsisten.
   - Pilihan profil diambil secara deterministik dari kumpulan browser desktop modern (Chrome/Edge pada Windows dan macOS) atau profil kustom yang telah ditentukan pengguna.
2. **Variasi Header Acak Per-Request**:
   - Header request yang dinamis di-generate secara acak realistis pada setiap pemanggilan API:
     - `Accept`: variasi realistis (`application/json, text/plain, */*`, `*/*`, dsb., serta `text/html` untuk halaman `/kampung` dan script untuk file `_next/static`).
     - `Accept-Language`: variasi bobot bahasa pengguna Indonesia (`id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7`, dsb.).
     - `Priority`: `u=1, i`, `u=1`.
     - `Cache-Control`: `no-cache`, `max-age=0`, dsb.
     - `Sec-Fetch-*`: `Sec-Fetch-Site: same-origin`, `Sec-Fetch-Mode`, dan `Sec-Fetch-Dest` sesuai jenis resource.
     - `Origin` dan `Referer`: `https://www.kampungsebelah.com`.

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/ojol` | `vehicle` default, `vehicles` tersedia, `bars` dan `pakai` bersama, mitra, trip, tarif, payout/history, sisa jam narik harian (maksimal 14 jam per hari) | HTTP200 13 November 2026 dengan `vehicle: "mobil"`, `vehicles: ["motor", "mobil"]`. Update #15 tanggal 19 November 2026: batas narik maksimal 8 jam/hari. Update #16 tanggal 20 November 2026: batas narik maksimal 12 jam/hari (`narikMaksMenit: 720`). Update #17 tanggal 21-22 November 2026 (bundle `14kftr3gt-5o6.js`): batas narik harian naik menjadi 14 jam/hari (`narik_harian_menit: 840`), istirahat wajib dipersingkat 15 -> 10 menit (`istirahat_menit: 10`), batas jalan terus-menerus 3 jam (`narik_maks_menit: 180`). Konsumsi bensin dasar `bensin: 6` (rumus jarak: `2 + jarak/10`, maks 6), `kendaraan: 2`, `kuota: 4`. Aturan anti-bot `cek_kilat` (terima ongkos < 2.5 detik memicu verifikasi di setiap order). Mode kendara kini `ikut_batas_harian: true` (terhitung ke kuota 14 jam, tapi tetap bebas jeda istirahat wajib). |
| GET `/api/kendaraan` | `items[]`, termasuk `family`, `listrik`, dan `name` | Bundle `3tkrjjmq3rsag.js` dan HTTP200 13 November 2026 dengan Motor bebek dan Mobil listrik |
| GET `/api/game/me` | `balanceMilli`, `configVersion`, rumah/desa, `profile.nickname`, `profile.resting`, `profile.sleep` | HTTP200 historis; nickname dan saldo teramati lagi saat validasi Browser Harness 19 November 2026; field tidur dicocokkan dengan bundle client tersimpan pada 12 November 2026 |
| GET `/api/kebutuhan` | `asleep`, status kebutuhan aktif (`makan`, `kesehatan`, `fisik`, `rekreasi`, `kebersihan`, `wc`, `penampilan`, `bensin`, `kendaraan`, `kuota`, `rumah`), status `kondisi` (`bau`, `kebelet`, `upahPotongBps`), kuota harian `bersih` (`mandi`, `sikat`, `mandiMaks`, `sikatMaks`), dan kandidat tempat | HTTP 200 untuk status kebutuhan. Live verifikasi 23 November 2026 membuktikan `kebersihan` dan `wc`: kondisi `bau: true` dan `kebelet: true` memotong upah ojol 10% (`upahPotongBps: 1000`). Kuota mandi maks 2x dan sikat gigi maks 3x per hari. |
| GET `/api/rumah/interior` | Data interior rumah akun: `plotId`, `mandi` (level fasilitas kamar mandi), `rak` (persediaan sabun, pasta, dll.) | Bundle client `14kftr3gt-5o6.js` dan GET live terotorisasi 23 November 2026. |
| POST `/api/rumah/kamar-mandi` | Aksi kamar mandi rumah: `{"aksi": "wc"}` (buang air, mengisi wc ke 100, gratis, menghilangkan status kebelet); `{"aksi": "mandi"}` (mandi, kebersihan +65 pakai sabun / +20 tanpa sabun, maks 2x/hari, menghilangkan bau); `{"aksi": "sikat"}` (sikat gigi, kebersihan +35 pakai pasta / +10 tanpa pasta, maks 3x/hari); `{"aksi": "cuci"}` (cuci tangan, kebersihan +5); `{"beli": "sabun"|"pasta", "requestId"}` (beli persediaan rak: sabun 1 koin/10x, pasta 1 koin/15x) | Bundle client `14kftr3gt-5o6.js` dan POST live terotorisasi 23 November 2026. |
| GET `/api/listrik` | Status token listrik rumah tinggal: `aktif`, `walletMilli`, `listrik` (`padam`, `sampai` ISO UTC, `sisaHari`, `gratis`, `petak`, `hargaMilli` per masa, `masaHari`, `bisaBeli`, `maksMasa`, `serumah`). `listrik: null` jika belum punya rumah tinggal; `aktif: false` jika desa belum memberlakukan token | Bundle client `41v1a--ekilbh.js` (snapshot `.local/all-chunks-20261204`) dan GET live terotorisasi 5 Desember 2026 WIB: `padam:false`, `gratis:true`, `sisaHari:16`, `hargaMilli:1000`, `masaHari:7`, `bisaBeli:1`, `maksMasa:4`. Update game #367 (4 Des 2026): 1 koin per 7 hari (2 petak 2 koin, 4 petak 3 koin), gratis sampai 21 Desember; saat padam lampu, TV, **mandi**, gim, dan speaker rumah mati. |
| POST `/api/listrik` | Beli token listrik: `{"masa": n, "requestId"}` (n = 1..`bisaBeli`, biaya `hargaMilli × n`). Respons memuat `listrik` terbaru. Worker membeli 1 masa saat `padam` atau `sisaHari <= 1` bila toggle Auto Listrik (`listrik` di `auto-settings.json`) aktif | Statis dari bundle client `41v1a--ekilbh.js` 5 Desember 2026; belum ada POST live. |
| GET `/api/time` | waktu server untuk arrival/countdown | HTTP200 |
| GET `/api/daily/house?plotId={plotId}` | Baca status kunjungan akun ke rumah kandidat; harus `visitedToday: false` | Bundle client dan HTTP200 pada 12 November 2026 |
| GET `/api/rumah/interior/lihat?plotId={plotId}` | Pastikan server mengizinkan akses rumah sekarang sebelum menawarkan kandidat mampir | Bundle client terbaru dan GET terotorisasi pada 12 November 2026: HTTP403 `FORBIDDEN` ketika tutup; HTTP200 dengan `bentuk` string dan `layout` array pada akses yang diizinkan |
| GET `/api/shops/{businessId}` | menu, item ID, priceMilli, open, mine | HTTP200 untuk SPBU/bengkel/konter |
| GET `/api/tujuan` | `usaha[]` berisi plot, koordinat, kategori, dan nama usaha yang ditampilkan di peta | GET HTTP200 dan bundle client 24 November 2026. Direktori menjadi daftar kandidat; tidak membuktikan stok atau desa. |
| GET `/api/world/plots/{plotId}?t={timestamp}` | Cocokkan ID usaha, kategori, dan desa sebelum membeli dari kandidat direktori | Bundle client dan GET HTTP200 24 November 2026. |
| GET `/kampung` | baca HTML halaman untuk menemukan bundle yang dirujuk | kode `OjolHttpApi.effects` |
| GET `/_next/static/{path}.js` | baca efek item dari bundle yang dirujuk halaman | kode `OjolHttpApi.effects` |
| POST `/api/shops/{businessId}/buy` | `{item, requestId}` | Historis: Pertalite, Tambal ban, Isi pulsa. Update #170 memindahkan pengisian tangki ke layanan SPBU; lihat catatan di bawah. |
| POST `/api/ojol` | `{action:"tawar", vehicle:"motor"|"mobil", mode:"otomatis"|"kendara"}` | Meminta hingga 3 tawaran order (`pilihan[]`) dengan `id`, `fareMilli`, `from`, `to`, `distance`, `warga`. Bundle client `3emxdqymd4rla.js` (24 November 2026) memanggil `tawar` untuk kedua mode (`otomatis` dan `kendara`). |
| POST `/api/ojol` | `{action:"ambil", vehicle:"motor"|"mobil", mode?:"kendara", pilih?:string}` | Mengambil order pilihan dari `tawar` (`pilih: chosen_id`; ditambah `mode:"kendara"` khusus mode kendara; fallback `{action:"ambil", vehicle}` bila `pilihan` kosong). Bot memprioritaskan tarif (`fareMilli`) paling tinggi tanpa batas jarak. Bundle client `3emxdqymd4rla.js` 24 November 2026. |
| POST `/api/ojol` | `{action:"lacak", x: float, y: float}` | Mode kendara: memperbarui posisi koordinat GPS mitra menuju titik jemput atau titik tujuan (maks laju 1.8 petak/detik). Live terverifikasi 20 November 2026. |
| POST `/api/ojol` | `{action:"jemput"}` | Mode kendara: menjemput penumpang setelah tiba dalam radius `dekat_petak` (3.5 petak) dari titik jemput (`jemput: true`). Live terverifikasi 20 November 2026. |
| POST `/api/ojol` | `{action:"selesai", kode?}` | Menyelesaikan order dan mencairkan ongkos setelah sampai di tujuan. Mode kendara mengirim `lacak` koordinat tujuan akhir sebelum `selesai`. Field `cek` trip adalah boolean (live 20 November 2026: `false` pada order biasa; `true` berarti verifikasi aktif); bila string, nilainya dipakai langsung sebagai `kode`. Bila `cek` aktif, client menampilkan gambar dari endpoint GET di bawah dan mengirim 2 angka sebagai `kode`. `selesai` tanpa verifikasi live terverifikasi 20 November 2026. |
| GET `/api/ojol/cek?t={trip.id}&a={trip.arriveAt}&m={n}` | Gambar cek pengemudi (SVG) saat `cek` trip aktif; `m` adalah nomor muat ulang gambar dari bundle client live. Dipecahkan otomatis oleh `app/modules/captcha/__init__.py` (port MIT dari [AmireNoori/SVG-Captcha-Solver](https://github.com/AmireNoori/SVG-Captcha-Solver)); hasil bukan 2 angka atau pola tidak dikenal gagal aman tanpa mengirim `kode` salah. Bentuk respons gambar belum diamati live karena order sampel tidak memicu `cek`. |
| GET `/api/cek-manusia?k={kunci}&m={n}` | Gambar verifikasi manusia bertipe angka (SVG 2 digit, polyline + garis/cluster pengganggu) berukuran 120x56. `kunci` berasal dari `error.cek.kunci` respons HTTP428 `CEK_MANUSIA`; `m` hanya cache buster. Dipecahkan otomatis oleh bank captcha yang sama (`solve_polyline_captcha`) lalu POST diulang sekali dengan `cekManusia: {kode}`. Bila `error.cek.siteKey` ada, server juga mengirim siteKey Turnstile; jawaban `kode` tetap diterima. Captcha ini juga memakai digit `4` (seed 25 November 2026), bukan hanya digit cek pengemudi. | Bundle client `14kftr3gt-5o6.js` (25 November 2026) dan uji live 25 November 2026: 428 hilang setelah kode bank dikirim, `kunci` stabil per jam (`tugas-kerja:YYYY-MM-DD:HH`). |
| GET `/api/facilities/{id}` | Status, layanan, tarif, cooldown, serta bidang belajar | Browser Harness dan GET terotorisasi 19 November 2026; lihat validasi kebutuhan/belajar di bawah |
| POST `/api/facilities/{id}/use` | `{requestId}` untuk fisik; `{requestId, track}` untuk perpus/kuliah | POST live terotorisasi 19 November 2026: gym, perpus, universitas |
| GET `/api/facilities/{id}/kuis` | `available`, `visitId`, `track`, `bacaan`, `soal[].{q,options}`, `need`; selesai: `reason: selesai`, `track`, `bonus` | Browser Harness dan GET live 19 November 2026 |
| POST `/api/facilities/{id}/kuis` | `{visitId, answers: [index, ...]}` | POST live 19 November 2026: perpus 3/3 dan kuliah 5/5 benar; indeks mengikuti urutan opsi dari GET, bukan urutan bank soal |
| GET `/api/bpjs` | `rules`, `kartu` (`noKartu`, `aktif`, `sisaHari`), `gratisSisa`, `walletMilli` | GET live terotorisasi 19 November 2026 |
| POST `/api/bpjs/bayar` | `{projectId, requestId}` dengan header `Origin: https://www.kampungsebelah.com` | POST live terotorisasi 19 November 2026: kartu diterbitkan 30 hari, gratisSisa 1 |
| GET `/api/facilities/{id}/kegiatan` | `available`, `visitId`, `kind` (`tensi` \| `detak`), `plan` | GET live dan bundle client tersimpan 19 November 2026 |
| POST `/api/facilities/{id}/kegiatan` | `{visitId, stops: [...]}` untuk tensi; `{visitId, taps: [...]}` untuk detak | Bundle client modul kegiatan fasum 19 November 2026 |
| GET `/api/minigame?projectId={id}&game=gym` | `game`, `name`, `icon`, `playsLeft`, `playsPerDay`, `maxRewardMilli`, `kebutuhan: {fisik: 15}`, papan juara | Bundle client `05bjqrf9rphsk.js` (modul 751355) dan tangkapan layar antarmuka pengguna 19 November 2026 |
| POST `/api/minigame` | `{"action": "start", "projectId", "requestId", "game": "gym"}` mengembalikan `playId` dan `plan`; `{"action": "finish", "playId", "holds": [...]}` menyelesaikan latihan gym dengan efek `fisik: 15` dan hadiah kas desa. Bot menjalankan minigame ini langsung 3x sehari saat idle. | Bundle client `05bjqrf9rphsk.js`, modul kalkulasi skor `910615`, aturan kebutuhan `899117`, dan uji live 19 November 2026 |
| GET `/api/daily/garden` | Status kebun dan kolam: `now`, `gardens[]` (`id`, `kind`, `state`, `readyAt`, `cared`, `seedMilli`, dll.), `perlengkapan`, `letak`, `ukuran`, `tas` | Bundle client `0wwcgg-bq-sxa.js`, `3g13rrtpxw-ld.js`, dan GET live terotorisasi 19 November 2026 |
| POST `/api/daily/garden/{id}` | Aksi kebun/kolam: `{"action": "panen" \| "rawat" \| "tanam"}` | Bundle client `0wwcgg-bq-sxa.js` (komponen `#ks-kebun`, fungsi `a6`) dan bundle `3g13rrtpxw-ld.js` (modul 649755) |
| GET `/api/realtime/token` | Token koneksi realtime / presence client | Bundle client `0wwcgg-bq-sxa.js`, `087o49eachamv.js`, dan katalog API. Mengembalikan `{url}` token realtime; dipanggil bersama `/api/game/me` dan `/api/time` untuk menjaga status akun tetap online |
| GET `/api/diving` | Status diving Pulau Seberang: `nama`, `aktif`, `tiketMilli` (10.000 m-koin), `tabungMenit` (30 menit oksigen), `rekreasi: 30`, `kapasitas`, `diLaut`, `hari` (tanggal layout WIB), `serverTime`, `rawatJam`, `mutiara` (`perHari`, `ketemu`, `dipegang`, `hargaMilli`, `langka`), `tangkapan` (`perHari`, `hariIni`, `sudah[]`, `tas[]`), `diPulau`, `bisaBeli`, `sesi` (`id`, `mulai`, `hangus`, `buka[]`) | GET live lewat Chrome pada 2 Desember 2026 tanpa sesi selam aktif. Struktur sesi dan penggunaan `hari` dibaca dari `3ij3dydvbaopj.js`. |
| POST `/api/diving` | Aksi diving: `{"aksi": "masuk"}` (beli tiket 10 koin / lanjut tabung); `{"aksi": "kerang", "id", "kerang": int}` (buka kerang, ID layout aktif 0–71 menurut bundle); `{"aksi": "tangkap", "id", "nomor": int}` (tangkap ikan/udang/kepiting); `{"aksi": "jual-tangkapan", "id"}` / `{"aksi": "bawa-tangkapan", "id"}` (jual/bawa pulang hasil tangkapan tas selam); `{"aksi": "jual"}` (jual mutiara ke desa, 100 koin biasa / 300 koin langka); `{"aksi": "selesai", "id"}` (selesai menyelam, +30 rekreasi); `{"aksi": "hiu", "id"}` (terkena hiu) | Statis 2 Desember 2026 dari `3ij3dydvbaopj.js` dan `3pwd8lt3k17oq.js`. POST terakhir diuji live 23 November pada layout 48 kerang. |
| GET `/api/diving/realtime` | Endpoint URL realtime websocket posisi penyelam lain di perairan | Chunk `1j_v3n6k6p7js.js` |

Capture historis `/api/ojol` dalam `.local/http-discovery/ojol.json` memuat `todayCount` dan receipt `history[]` dengan `id`, `doneAt`, `kind`, `from.label`, `to.label`, serta `netMilli`. Trip aktif memuat `id` dan `arriveAt`. Adapter memakai ID receipt dan waktu server untuk rekonsiliasi, serta `netMilli` untuk ongkos diterima. Snapshot menyimpan penghitung dan riwayat yang tersedia pada respons, bukan seluruh riwayat akun. Tidak ada endpoint baru atau asumsi idempotensi POST untuk fitur ini.

Sebelum update #170, panel Ojol memakai `vehicle` sebagai default UI dan pembacaan dua katalog SPBU Utara pada 13 November 2026 menemukan `isi-daya` seharga 800 mili-koin. Temuan ini historis. Bundle lama `0xxms-_bv3y9s.js` mendefinisikan `servis-mobil` dengan efek `kendaraan: 60` dan `isi-daya` dengan efek `bensin: 70`.

### Update SPBU #170, 24 November 2026

- **GET live, tanpa transaksi:** `/api/shops/{businessId}` di SPBU Kampung Sebelah, Utara 1, Utara 2, dan Pulau Seberang 2 memberikan `spbu.plotId`; menu berisi isi angin dan minuman dingin. Pertalite, Pertamax, dan isi daya tidak muncul pada katalog tersebut.
- **GET live** `/api/spbu/{plotId}` memberi `title`, `hadir`, `tutup`, `harga`, `namaBbm`, dan `nominal`. Contoh `K36-U04` (SPBU Dusun Barat Atas) dan `Q07-U04` (SPBU Timur 2) memberi `hadir: false`, `tutup: null`, `harga: {bensin: 20, listrik: 20}` dalam mili-koin per poin, serta nominal 500, 1.000, dan 1.500 mili-koin. `GET /api/tujuan` memberi plot dan koordinat SPBU; untuk lokasi rumah akun yang diperiksa, Timur 2 paling dekat menurut jarak lurus.
- **Bukti client**, bundle `3emxdqymd4rla.js` dan `3cph-w4-q3-3f.js`: client mengambil posisi berkendara saat masuk SPBU dan memanggil layanan kedatangan sebelum isi. Konfigurasi client menyebut jarak maksimum empat petak dari tapak SPBU. Harga dihitung dari poin yang benar-benar terisi. Bensin motor dan mobil terpisah. Kode kendaraan `mobil-listrik` memakai SPKLU; kendaraan lain memakai bensin. Akun pemeriksaan memiliki Motor matic dengan `listrik: false`.
- **Bukti transaksi live (terverifikasi 24 November 2026):**
  Endpoint `POST /api/spbu/{plotId}` melayani 3 aksi:
  1. `{"aksi": "datang", "kode": string, "dorong": bool, "x": float, "y": float}`: Kedatangan di SPBU. Mengembalikan status SPBU, meter tangki saat ini, dan `hadir: true`.
  2. `{"aksi": "isi", "jumlah": "penuh" | int, "x": float, "y": float, "requestId": string}`: Eksekusi pengisian bensin. Live terverifikasi pada akun Kuki di SPBU Desa Timur 2 (`P29-U01`), mengisi 96 poin bensin dari 4% ke 100% dengan biaya 1.920 mili-koin (1,92 koin). Respons: `{"replayed":false,"item":"isi-bensin-motor","nama":"Isi bensin motor","family":"motor","bbm":"bensin","poin":96,"priceMilli":1920,"sebelum":4,"sesudah":100,"mulai":"...","selesai":"..."}`.
  3. `{"aksi": "pamit"}`: Meninggalkan SPBU (HTTP 200).
- Worker dan ekstensi dapat mengeksekusi pengisian resmi ini secara otomatis tanpa memerlukan interaksi UI manual jika koordinat SPBU terdekat valid dan kendaraan Ojol aktif teridentifikasi.
- Ekstensi juga tetap mempertahankan tombol resmi **Penuh** dan **Isi** (`panel-isi`, `jumlah-penuh`, `isi-bensin`) ketika dialog dibuka manual oleh pengguna.

Pada tanggal yang sama, katalog Bengkel motor Gotei menawarkan **Servis motor** 1.500 mili-koin dan **Servis mobil** 2.500 mili-koin. Efek client keduanya `kendaraan: 60`, sesuai bar Kondisi mesin bersama pada respons Ojol. **Konfirmasi pengguna pada 19 November 2026: Servis motor dapat dipakai untuk mobil.** Adapter tetap memasukkan item perawatan motor saat mobil aktif; planner membandingkan biaya per poin dan total biaya, lalu memverifikasi kenaikan bar setelah pembelian. Dengan efek sama +60 dan harga 1,5 vs 2,5 koin, Servis motor dipilih. Tes HTTP terisolasi `test_car_condition_prefers_lower_cost_for_same_recovery` mencakup pemilihan dan satu POST `servis-motor` saat kendaraan mobil. Konfirmasi pengguna dan tes simulasi ini dibedakan dari observasi POST live oleh agen, yang belum dilakukan untuk kasus tersebut. Batas anggaran, saldo minimum, kapasitas resource, dan pemeriksaan perubahan kendaraan tetap berlaku.

## Bukti dan Alur Mode Berkendara / Kendarai Sendiri (Update 20-22 November 2026)

Inspeksi client bundle `3txiswhto39cq.js` dan bundle terbaru `14kftr3gt-5o6.js` (audit Eka 21-22 November 2026) membuktikan perkembangan aturan **Kendarai Sendiri** (`mode: "kendara"`):
1. **Konfigurasi Server/Client (`config.kendara`)**:
   - `enabled: true`
   - `laju_maks: 1.8` (kecepatan perpindahan koordinat maksimal 1.8 petak per detik)
   - `dekat_petak: 3.5` (radius maksimal penjemputan dan penurunan dari target)
   - `naik_detik: 8`, `turun_detik: 8`
   - `lacak_detik: 5`, `lacak_basi_detik: 45`
   - `tanpa_batas: true`: **Penting** — order mode kendara **bebas dari aturan istirahat wajib 10 menit** (`istirahat_menit: 10`).
   - `ikut_batas_harian: true` (Update 21-22 Nov 2026): Order mode kendara kini ikut dihitung ke batas kuota narik harian **14 jam per hari** (`narik_harian_menit: 840`, reset 00.00 WIB); durasi order yang dihitung adalah dari ambil sampai selesai (maksimal `hitung_maks_menit: 15` per order).
   - `jemput_asal_menit: 30`: Penumpang paling cepat naik setelah jarak lurus dari posisi awal (lokasi order sebelumnya bila selesai < 30 menit lalu, selain itu rumah) dibagi `laju_maks`.
   - `pesanan_maks_menit: 10`: Pesanan warga wajib diselesaikan dalam 10 menit sejak diambil agar tidak dialihkan ke Mitra Ojek Desa.
   - `gerak_petak: 0.5`, `luar_jalan_maks: 0.2`: Server mengecek jejak jalan koordinat (minimal gerak 0.5 petak per laporan dan di luar jalan maksimal 20%).
2. **Aturan Anti-Bot `cek_kilat` (Update 21-22 Nov 2026)**:
   - `cek_kilat_detik: 2.5`, `cek_kilat_dari: 6`, `cek_kilat_min: 5`.
   - Bila pengemudi menerima ongkos kurang dari 2.5 detik setelah sampai pada $\ge 5$ dari 6 order terakhir, server menandai akun dan memicu cek verifikasi (Turnstile / SVG 2 angka) pada **SETIAP ORDER**.
   - Mitigasi: Bot/ekstensi wajib menerapkan human jitter dan menunda klaim ongkos minimal $\ge 2.8$ detik setelah tiba (`arrived`).
3. **Siklus Pemanggilan API**:
   - `POST /api/ojol {"action": "tawar", "vehicle": "mobil", "mode": "kendara"}`: Server merespons `pilihan[]` berisi 3 order dengan rincian `id`, `fareMilli`, `warga`, `from`, `to`, dan `distance`. Bot memprioritaskan order dengan `fareMilli` tertinggi.
   - `POST /api/ojol {"action": "ambil", "mode": "kendara", "pilih": "<chosen_order_id>", "vehicle": "mobil"}`: Server merespons status `trip` dengan `mode: "kendara"` dan `jemput: false`.
   - `POST /api/ojol {"action": "lacak", "x": from.x, "y": from.y}`: Memperbarui posisi koordinat mitra ke titik penjemputan.
   - `POST /api/ojol {"action": "jemput"}`: Menjemput penumpang; server merespons `jemput: true` dan menghitung waktu kedatangan `arriveAt`.
   - `POST /api/ojol {"action": "lacak", "x": to.x, "y": to.y}`: Memperbarui posisi koordinat mitra ke titik tujuan.
   - `POST /api/ojol {"action": "selesai"}`: Dipanggil setelah server `arriveAt` tercapai (ditambah jeda aman $> 2.5$ detik anti cek kilat) untuk mencairkan ongkos (`netMilli`) ke dompet koin dan menambah `todayCount`. Bila `cek` trip aktif, `selesai` mengirim `kode` 2 angka hasil pemecahan otomatis gambar SVG cek.
4. **Konfigurasi Akun & Default**:
   - `Settings.ojol_mode`: pilihan `"kendara"` (default) atau `"otomatis"`.
   - Jika `ojol_mode == "kendara"`, otomatisasi melakukan siklus penawaran (memilih tarif tertinggi) dan penjemputan/pengantaran.
   - Jika mode kendara menghasilkan daftar penawaran kosong atau fallback diperlukan, sistem beralih ke mode otomatis reguler.

## Bukti jadwal tidur

Pemeriksaan statis 12 November 2026 pada bundle tersimpan `1xhiowffvsf0w.js` (SHA256 `68d239f92244dcce98cafdb2adc431866082dbab780005a55f0d7370cd266f3e`) menemukan form `ks-sleep-from` / `ks-sleep-to` dan label **Jam tidur (WIB)** / **Jam bangun (WIB)**. Client membaca `me.profile.sleep.{auto,from,to,inSchedule}`; `from` dan `to` adalah menit sejak tengah malam. Nilai awal form 1320 / 300 setara 22.00 / 05.00 dan bukan bukti jadwal aktif setiap akun. Client memakai `me.profile.resting` untuk status tidur aktual dan menawarkan tombol Bangun/Tidur kapan saja. `inSchedule` dapat tetap true saat karakter sudah dibangunkan manual.

Capture historis `.local/http-discovery/me.json` memuat bentuk yang sama: `resting: false` dan `sleep: {auto: false, from: 1320, to: 300, inSchedule: false}`. Capture ini tidak membuktikan konfigurasi akun saat ini.

Verifikasi live read-only 12 November 2026 pukul 02.51–02.53 WIB memakai sesi yang diberikan pengguna. Tiga pembacaan terpisah mengonfirmasi `sleep: {auto: true, from: 120, to: 300, inSchedule: true}`, yaitu **02.00–05.00 WIB** untuk akun yang diperiksa. `profile.resting` dan `kebutuhan.asleep` sama-sama true; parser worker menghasilkan `phase: sleeping` dan batas berikutnya 05.00 WIB. Satu siklus controller dengan dua snapshot live, terpisah sekitar 10 detik, tetap di `stage: sleeping` / `event: tidur` dan tidak membuat aksi ledger. Seluruh verifikasi berisi 20 GET dan nol POST. Cookie sementara dihapus; laporan tanpa cookie disimpan privat di `.local/sleep-inspection/live-verification.json`, diabaikan Git. Pergantian status pada 05.00 belum diamati langsung; batas waktu dan kelanjutan setelah bangun diuji dengan simulasi terisolasi.

Worker membaca jadwal akun pada setiap snapshot dan menghitung batas berikutnya dengan `GET /api/time.now` dalam `Asia/Jakarta`, termasuk lintas tengah malam. Waktu sejak snapshot diterima dihitung dengan jam monotonic agar waktu tunggu tidak melewati batas jadwal yang sudah diketahui. Di batas itu worker membaca ulang status, dan selama tidur memeriksa berkala sesuai `idle_poll_seconds`. Status tidur dari salah satu `kebutuhan.asleep` atau `profile.resting` menahan semua transaksi; jam jadwal sendiri tidak menimpa status bangun manual. Perubahan tepat di antara GET terakhir dan POST tetap tunduk pada keputusan server, dan hasil transaksi belum pasti tetap memerlukan bukti sebelum dilanjutkan.

Tombol mata memanggil onLook → centerOn + pembukaan panel. Panel membaca detail plot lalu katalog. Tombol Pergi memakai POST `/api/tujuan`; core HTTP tidak mengirim endpoint tersebut. Adapter menyampel secara acak konter atau bengkel buka di desa akun dari `GET /api/tujuan` (serta toko tetap non-Akademis seperti SPBU), dengan peluang sangat kecil (~3% atau cadangan terakhir) ke toko bernama `akademis.ai`. Detail plot memastikan identitas usaha dan desa akun. Worker membaca ulang plot dan katalog sebelum mengirim pembelian. Pembelian service sendiri dapat mempunyai efek tampil di toko yang ditentukan server, sama seperti Beli dari preview browser.

Auto Kebutuhan memeriksa sampel acak toko buka di desa akun dari `GET /api/tujuan` (tanpa batas radius 60 petak dan tanpa mendahulukan `akademis.ai`; peluang ke `akademis.ai` ~3% atau cadangan terakhir). Dari kandidat yang tersedia dan memenuhi anggaran, planner memilih harga/manfaat termurah dan mengacak jika setara. Adapter memeriksa ulang plot, identitas toko, dan produk sebelum POST.

Efek resource Ojol dibaca dari konfigurasi JSON dalam bundle, misalnya `pulsa` untuk kuota. Untuk kebutuhan, adapter memakai `menu[].rasa.isi` bila tersedia dan konfigurasi `barang` sebagai fallback; efek tambahan fasilitas dibaca dari `fasum`. Pembelian kebutuhan menyaring layanan atau barang yang langsung dipakai menurut client dari katalog toko yang terpilih. Cache diikat ke configVersion dan versi skema parser kebutuhan. Sebelum validasi 19 November di bawah, pembelian kebutuhan dan pemakaian fasilitas baru diverifikasi di simulasi HTTP; GET live saat itu mengembalikan HTTP 503.

Client helper memakai JSON body, sesi cookie same-origin dan tidak menambahkan token CSRF khusus pada request game yang teramati. Form import aplikasi tetap memakai CSRF sendiri. HTTP adapter mengirim Origin/Referer game, memvalidasi sesi lewat GET, menolak redirect serta error auth; tidak mencoba melewati login atau challenge.

Keterbatasan: endpoint internal bisa berubah, tidak membuktikan kontrak API publik. Tidak menyimpulkan idempotensi endpoint Ojol dari adanya requestId pada pembelian; semua POST tetap satu kali. Perubahan harga/efek/resource dan error auth tetap menahan transaksi; hasil belum pasti direkonsiliasi tanpa mengulang POST. Runtime kini hanya adapter HTTP; kegagalan terminal menghentikan akun tanpa fallback browser.

## Validasi kebutuhan dan belajar 19 November 2026

Pemeriksaan nilai kebutuhan read-only **19 November 2026, 10.20 WIB** memakai GET katalog, detail fasilitas, detail plot dan konfigurasi client aktif; **nol POST**. Capture privat: `.local/needs-value-audit-20261119/`. Katalog makanan menyediakan `menu[].rasa.isi`, yaitu efek sesuai selera akun/dapur; gunakan nilai ini bila tersedia, dengan validasi integer 0–100 untuk kebutuhan yang dikenal, dan konfigurasi `barang` sebagai fallback saat field tidak tersedia. Contoh akun pemeriksaan: Mi instan Sembako 400 mili memberi makan +24, sedangkan Mi instan Warung Jajan 400 mili memberi makan +36 dan rekreasi +5. Efek ini bisa berbeda antar akun dan waktu.

GET plot dan katalog mengonfirmasi dua pemasok makan tambahan Desa Utara (juga diperiksa untuk rekreasi bersama Restaurant, karena efek makanan mencakup rekreasi): **Akademis.ai Warung Jajan**, `K22-U10`, `kios`, ID `e42f8d13-2911-4d21-b499-e608f43dedaf`; **Akademis.ai Pecel Lele & Ayam**, `O39-U01`, `lamongan`, ID `88b0c25a-1297-4c41-88b1-4c7df5e887e0`. Keduanya buka dan bukan milik akun pemeriksaan. Kepemilikan, nama, buka, stok, harga dan efek tetap dibaca ulang sebelum pembelian.

Konfigurasi `fasum` di bundle aktif `3jnzibg21c0eb.js` memuat Gym desa: fisik +55/kesehatan +15; Kolam renang: fisik +50/rekreasi +15. GET detail keduanya menawarkan tarif 2.000 mili. Kandidat fisik tetap menentukan efek primer; efek sekunder hanya dipakai jika item fasilitas dan kenaikan primer cocok dengan konfigurasi. Gym sedang cooldown pada pemeriksaan ini. Ranking membandingkan biaya per jumlah kenaikan yang benar-benar muat sampai 100 pada seluruh kebutuhan terbaca, setelah penyaringan Akademis.ai dan anggaran. Efek durasi, bonus upah, dan optimasi rangkaian belanja tidak diberi nilai koin.

Pengguna mengizinkan Browser Harness dengan cookie sementara, kemudian secara eksplisit mengizinkan pembelian live. Cookie dipisahkan dalam konteks browser sementara; sesi bot tersimpan tidak diganti. Capture privat di `.local/needs-learning-inspection/`, diabaikan Git.

Pembelian **Pipa paralon** di Akademis.ai Bangunan (`K40-U01`) seharga 800 mili-koin berhasil: rumah 40 → 60, saldo turun tepat 800. Respons POST memuat `eaten: true` dan `kebutuhan.gains.rumah: 20`, walaupun katalog memberi `service: false`. Efek bahan juga terbukti pada bundle `3jnzibg21c0eb.js`: paku-semen +25, cat-tembok +40, pasir +15, bata +20, pipa +20. Pemeriksaan preview source lokal berhasil membaca kelima produk tersebut; kegagalan rumah pada deployment sebelumnya belum direproduksi.

**Gym desa 2** (`296dc278-b765-4caf-9349-469385d6fc03`) berharga 2.000 mili-koin, bukan gratis. Satu POST menaikkan fisik 31 → 86 dan kesehatan 67 → 82; receipt menyertakan `id`, `projectId`, `requestId`, `priceMilli`, `startedAt`, `visitUntil`, `ledgerTxId`, dan `kebutuhan.gains`. GET menawarkan `nextAt` untuk cooldown 12 jam. Fasilitas dipilih dari kandidat `places` kebutuhan fisik dan tarif harus cocok lagi sebelum transaksi.

**Perpustakaan desa** (`90ae44da-6d71-495d-83f7-5b0b69400504`, varian `perpustakaan-desa-t6`) gratis; **Universitas** (`0fb7ae51-34da-434e-a04f-050b0dd82f9b`) berharga 4.000 mili-koin. Keduanya memakai `track: administrasi` dalam validasi live. Perpus menghasilkan kunjungan dan kuis 3/3 benar, universitas 5/5 benar. Administrasi naik 2 → 3 → 4. `studySessions` positif menandai layanan belajar; `studyTracks` dapat membatasi bidang. Bidang harus mempunyai `next`, tanpa `pending`, dan `next.library` bukan false, sesuai guard UI. Keduanya dapat dipakai sekali sehari secara terpisah. GET setelah kunjungan mengembalikan `nextAt: 2026-11-20T00:00:00.000Z`; gunakan waktu server tersebut, jangan mengasumsikan reset tengah malam WIB dari teks UI.

Bundle aktif `087o49eachamv.js` memuat bank bacaan/soal/opsi benar di konfigurasi JSON `facilities` dan `tracks`. Komponen lazy `26kxp4sri85ut.js` (SHA256 `9cbdb73b09dffbd1fbbcfcb0277059d71ecfdce408ab1c611fae52f213537155`) membaca endpoint kuis, menampilkan bacaan selama enam detik, lalu mengirim satu array indeks jawaban bersama `visitId`. GET kuis tersedia mengikat soal ke kunjungan tersebut; setelah submit, GET memberi `available: false`, `reason: selesai`, bidang dan bonus. Kuis diperlakukan sebagai satu kesempatan per kunjungan; POST tidak diputar ulang setelah timeout. Harga, sesi, dan kuis yang diamati adalah bukti akun/waktu tersebut, bukan kontrak tetap untuk seluruh fasilitas.

Probe transaksi lokal dilakukan setelah pengguna menghentikan worker production, melalui worker → adapter HTTP tanpa Chromium. Lima aksi (klaim, tiga pembelian, ambil) tercatat verified pada ledger lokal, tanpa pending/uncertain. Sesuai instruksi pengguna, probe sementara melewati planner threshold dan mengizinkan efek pembelian terpotong di100%, dengan anggaran maksimal2koin dan saldo minimum20. Pengecualian hanya pada proses probe sementara; guard source production tidak diubah. Script bypass dan salinan cookie dihapus setelah proses berhenti. Bukti finansial/account tetap privat di `.local/live-verification/report.json` dan ledger lokal, tidak dikomit.

## Bukti BPJS dan pemeriksaan kesehatan gratis (Puskesmas / Rumah Sakit)

Verifikasi live terotorisasi 19 November 2026:
- **Pengecekan dan Pembelian BPJS**: `GET /api/bpjs` mengembalikan konfigurasi iuran (`iuranMilli: 5000` / 5 koin), masa aktif (`masaHari: 30`), kuota gratis periksa (`gratisPerHari: 1`), sisa gratis hari ini (`gratisSisa`), dan kartu aktif (`kartu`). Jika kartu belum ada atau tidak aktif, pembelian dilakukan via `POST /api/bpjs/bayar` dengan `{projectId, requestId}` ke Kantor BPJS terdekat di desa akun (misal `5149bd70-4b0b-4b4e-be2e-839b7099f8dc` untuk Desa Utara). Header `Origin: https://www.kampungsebelah.com` wajib disertakan untuk lolos proteksi CSRF. Verifikasi live menghasilkan kartu `0001197727537` dengan `aktif: true`, `sisaHari: 30`, dan `gratisSisa: 1`.
- **Prioritas Pemeriksaan Kesehatan Gratis**: Jika BPJS aktif dan `gratisSisa > 0`, bot memprioritaskan pemeriksaan 1x gratis di fasilitas kesehatan (Puskesmas atau Rumah Sakit) yang telah berstatus `DONE` dan tidak sedang cooldown (`nextAt` kosong). Pemanggilan `POST /api/facilities/{id}/use` mengonsumsi kuota gratis (`priceMilli: 0`).
- **Minigame Fasilitas Kesehatan**: Setelah `/use`, endpoint `GET /api/facilities/{id}/kegiatan` mengembalikan minigame interaktif. Modul client `13458` (`0wwcgg-bq-sxa.js` modul `895979`) mengonfirmasi format payload:
  - **Puskesmas (`kind: "tensi"`)**: Mengirim array `{visitId, stops: [...]}` di mana setiap elemen bernilai `round(lead_ms + period * 0.25)` untuk menghasilkan rasio ideal 0.5 (tekanan darah normal 120/80 pada zona hijau tensimeter).
  - **Rumah Sakit (`kind: "detak"`)**: Mengirim array `{visitId, taps: [...]}` dengan timestamps ketukan yang mencocokkan timestamps target `beats` dari GET `/kegiatan`.
  - Penyelesaian minigame memberikan bonus peningkatan kesehatan (`bonusGains.kesehatan`).
- **Fallback Toko Obat**: Jika kuota periksa gratis harian sudah habis (`gratisSisa: 0`) atau fasilitas sedang cooldown, tetapi nilai kesehatan masih di bawah ambang batas (`threshold`), bot otomatis melanjutkan pembelian obat ke sampel acak toko obat/makanan termurah di desa (dengan peluang sangat kecil ke `akademis.ai`).

## Bukti minigame fasilitas angkat beban (Gym desa / Gym mini desa)

Verifikasi statis bundle client dan tangkapan layar antarmuka pengguna 19 November 2026:
- **Ketersediaan dan Kuota**: `GET /api/minigame?projectId={id}&game=gym` mengembalikan status minigame angkat beban (`game: "gym"`, `name: "Angkat beban"`, `playsLeft: 0..3`, `playsPerDay: 3`, `maxRewardMilli: 1000`, `kebutuhan: {fisik: 15}`).
- **Bypass Cooldown Layanan**: Minigame angkat beban tetap aktif (`Main sekarang (sisa 3x)`) dan dapat dimainkan meskipun layanan utama gym sedang mengalami cooldown (`nextAt` aktif).
- **Gratis dan Efek Kebutuhan**: Minigame tidak memungut biaya koin (`priceMilli: 0`) dan memberikan pemenuhan fisik +15 serta potensi hadiah koin dari kas desa.
- **Mekanisme Permainan dan Observasi Live 19 November 2026**:
  - `POST /api/minigame` dengan `{"action": "start", "projectId", "requestId", "game": "gym"}` mengembalikan `playId` dan objek `plan: {"reps": [...]}` (8 repetisi dengan properti `fill`, `center`, `half`).
  - Berdasarkan modul scoring `910615`, waktu tahan ideal tiap repetisi adalah `hold = round(fill * center)` untuk menghasilkan hasil angkatan `sempurna` (2 poin/rep, total 16 poin max score).
  - Jeda simulasi waktu fisik per repetisi dijalankan sebelum mengirimkan hasil untuk menghindari penolakan backend `Permainan tidak sah (terlalu cepat)`.
  - `POST /api/minigame` dengan `{"action": "finish", "playId", "holds": [...]}` diverifikasi live berhasil 100% sempurna (skor 16, reward 960 milli-koin, pemenuhan fisik +15).
  - Fasilitas gym terdaftar permanen dalam `GYM_FACILITIES_BY_VILLAGE` agar selalu dievaluasi pada kebutuhan fisik tanpa bergantung batas radius 3 tempat terdekat dari `/api/kebutuhan`.
  - Prioritas auto kebutuhan fisik: Minigame "Angkat beban" > Fasilitas Gym berbayar > Fasum olahraga lainnya.
  - Prioritas auto kebutuhan kesehatan: Pemeriksaan BPJS Puskesmas/Rumah Sakit (minigame tensi/detak) > Toko Obat.
  - Prioritas auto kebutuhan makan: SPPG Makan Bergizi Gratis (minigame nampan) > Warung / Restoran berbayar.
  - Prioritas auto kebutuhan rekreasi: Fasum Rekreasi Gratis (Alun-alun & Taman Desa minigame foto) > iCafe / Kafe berbayar.

## Bukti SPPG (Dapur Makan Bergizi Gratis) & Minigame Nampan

Verifikasi bundle client `0wwcgg-bq-sxa.js` (modul `895979`), `087o49eachamv.js`, dan katalog fasilitas 19 November 2026:
- **Karakteristik Layanan**:
  - Fasilitas SPPG terdaftar per desa dalam `SPPG_FACILITIES_BY_VILLAGE` (Desa Utara: `04f36c8b-f2a6-4d24-945c-a0b62540cb56`, `a8d496e4-9d2d-46b8-860a-a54ea73d253d`; Kampung Sebelah: `c30281d2-de01-4fdc-a7a2-20aa039112a0`, `e21259ea-3a4e-4d16-8287-dbb1d989e6bf`, `f4b29614-e075-4af6-9962-f37853e71958`; Pulau Seberang: `a2c2d43b-d560-4a0d-a393-aa6ae71877b9`).
  - Biaya: **Gratis (`price_milli: 0`)**.
  - Jam Operasional: `06:00-14:00`.
  - Cooldown: **24 jam (1x sehari)** via field `nextAt` dan `myVisitUntil`.
  - Efek Layanan: `{"makan": 60, "kesehatan": 5}` dan bonus upah kerja +3% (`wage_bonus_bps: 300`) selama 24 jam.
- **Alur Penggunaan**:
  - `POST /api/facilities/{id}/use` dengan `{"requestId": request_id}` untuk memulai kunjungan makan bergizi.
  - `GET /api/facilities/{id}/kegiatan` mengembalikan minigame `kind: "nampan"` dengan daftar makanan `plan.items`.
  - `POST /api/facilities/{id}/kegiatan` mengirimkan payload `{"visitId": visit_id, "picks": [...]}` berisi 5 makanan bergizi seimbang dari 5 kelompok (pokok, lauk, sayur, buah, susu) tanpa junk food (mi instan, gorengan, es sirup, permen).
  - Skor sempurna memberikan tambahan bonus kebutuhan: `{"makan": 10, "kesehatan": 5}`.

## Bukti Fasum Rekreasi (Alun-alun, Taman Desa) & Minigame Foto

Verifikasi bundle client `0wwcgg-bq-sxa.js` (modul `895979`), `kegiatan_fasum.js` (modul `13458`), dan `world-full.json` 19 November 2026:
- **Karakteristik Layanan Rekreasi Gratis**:
  - Fasilitas terdaftar per desa dalam `RECREATION_FACILITIES_BY_VILLAGE`:
    - **Alun-alun**: `price_milli: 0` (gratis), efek `{"rekreasi": 30, "fisik": 10}`, bonus upah kerja +3% selama 24 jam, cooldown 24 jam (1x sehari), jam buka 05:00–23:00.
    - **Taman Desa**: `price_milli: 0` (gratis), efek `{"rekreasi": 20}` (tier 0) s/d `{"rekreasi": 20}` + bonus upah tier 1–6, cooldown hanya 1 jam (`cooldown_hours: 1`).
- **Alur & Solver Minigame Foto (`kind: "foto"`)**:
  - Setelah `POST /api/facilities/{id}/use`, endpoint `GET /api/facilities/{id}/kegiatan` mengembalikan minigame `kind: "foto"` dengan `plan.periods: [...]` (array 3 periode dalam ms) dan `plan.scene`.
  - Objek bergerak bolak-balik melintasi bingkai kamera dengan formula posisi gelombang segitiga:
    $$\text{posisi } p = 2i \quad (\text{bila } i < 0.5) \quad \text{atau} \quad 2 - 2i \quad (\text{bila } i \ge 0.5)$$
    di mana $t = (\text{shot} - \text{lead\_ms}) / \text{period}$ dan $i = t - \lfloor t \rfloor$.
  - Objek tepat di tengah ($p = 0.50$, deviasi 0.0) saat waktu jepretan:
    $$\text{shot} = \text{lead\_ms} + \text{round}(0.25 \times \text{period})$$
    dengan `lead_ms = 600`.
  - `POST /api/facilities/{id}/kegiatan` dengan payload `{"visitId": visit_id, "shots": [...]}` menghasilkan skor sempurna 6/6 dan bonus kartu foto kenangan serta tambahan **$+10$ rekreasi**.

## Bukti status dan presence online

Verifikasi client bundle `0gw8r7_0xl80t.js`, `2suhvd2g415c_.js` (modul `309513`), dan `087o49eachamv.js` (modul `129929`):
- **Parameter Presence Client**:
  - `presenceWriteSec: 45`
  - `onlineWindowSec: 120`
- **Mekanisme Penentuan Online**:
  - Client menentukan status "Online" bila selisih waktu sekarang dengan aktivitas terakhir (`lastOnlineAt`) tidak melebihi `onlineWindowSec` (120 detik). Jika lebih, status turun menjadi "Aktif X mnt lalu" atau "Lama tidak online".
  - Status online warga di peta direpresentasikan oleh flag boolean `t.w.o` (online) pada plot kavling (`/api/world/plots`).
- **Strategi Pemeliharaan Presence Online**:
  - Verifikasi live 26 November 2026 membuktikan bahwa `GET /api/chat?toa=0` adalah endpoint yang memperbarui timestamp aktivitas online akun di server sehingga akun tercatat online di `/api/teman/online` dan menu Teman, sedangkan `GET /api/game/me`, `GET /api/time`, dan `GET /api/realtime/token` saja tidak memperbarui status online tersebut.
  - Adapter `OjolHttpApi.fetch_online_status()` memanggil `GET /api/chat?toa=0` bersama `GET /api/game/me`, `GET /api/time`, dan `GET /api/realtime/token` secara berkala ($\le 35$ detik) saat Auto Ojol atau Auto Kerja aktif (dan saat Auto Kebutuhan membeli kebutuhan), sehingga status presence tetap online tanpa terputus.
  - Extension Chrome (`extension/src/features/presence/content.js`, dijalankan pertama oleh content script di semua halaman KampungSebelah) secara default memanggil `GET /api/chat?toa=0` tiap ~45–53 detik dari halaman game (same-origin, header browser asli) untuk semua fitur. Ping dibagi antar-tab lewat `chrome.storage.local` (`ks_presence_toa_last`, tab lain skip bila ping < 35 dtk lalu), jeda 5 menit bila 401/403, dan bisa dimatikan dari popup (`ks_presence_toa_enabled=false`). Ini juga menjaga flag `online` di `/api/pancing/kru?teman=1` (mode Numpang) agar kapten Pilot tidak melihat penumpang Offline. Di sisi Pilot, kru di-pin tetap dianggap bisa dijemput/diajak bila perahunya terlihat di realtime atau terakhir online ≤ 5 menit (flag `online` bisa berkedip false).




## Bukti laporan harian

Pada 11 November 2026 WIB, pembacaan lokal terotorisasi untuk dua halaman `GET /api/me/koin` berhasil. Respons berisi `items` dan cursor `next`. Query `after` menerima cursor dari halaman sebelumnya. Baris memiliki `id`, `at` dengan zona waktu, `amountMilli` bertanda, `type`, `label`, dan `detail`. Dua halaman yang diperiksa berurutan dari terbaru ke terlama.

Payout Ojol memiliki `type: OJOL_ONGKOS`. Pembelian yang terlihat memakai `SHOP_PURCHASE` dan tidak memberi penanda yang cukup untuk mengaitkan biaya manual ke Ojol. Bot menghitung pendapatan dari penanda payout dan mengestimasi laba dengan mengurangi belanja yang nama produknya cocok persis dengan daftar produk worker setelah normalisasi kapital dan spasi. Estimasi menganggap semua pembelian produk yang cocok sebagai biaya Ojol. Jurnal tetap menyediakan biaya worker terverifikasi. Lihat [rujukan client riwayat koin](http-gameplay-catalog.md#profil-perbankan-dan-pembayaran).

## Inventaris Akademis.ai

Pemeriksaan ulang read-only **19 November 2026, 09.58 WIB** melalui `GET /api/tujuan` (HTTP200) menemukan **26 usaha bernama Akademis.ai dari 1.146 usaha** yang terlihat oleh sesi, mencakup **22 jenis usaha**. Pencocokan memakai substring `akademis.ai` tanpa membedakan kapital. Nama, plot, jenis, dan pemilik pada tabel berasal dari direktori saat pemeriksaan; stok/harga tidak diperiksa ulang dalam inventaris ini.

Katalog pembanding adalah **39 jenis usaha aktif** (`category: usaha`, `mechanic: business`, `status: active`) dari bundle client `0q9be105b3nja.js`, diambil ulang pada pemeriksaan ini. GET `/api/game/me` mengembalikan `configVersion: file-1.0` dan 38 jenis pada `catalog.business` untuk akun pemeriksaan. Capture direktori, katalog, SHA256 sumber, dan hasil perbandingan tersimpan privat di `.local/akademis-inventory-20261119/`, diabaikan Git. Cookie tidak disimpan pada artefak.

Catatan 11 November memuat 19 kecocokan dari 782 usaha. Ada **tujuh lokasi tambahan** terhadap catatan tersebut: Venture, Marine, Pecel Lele & Ayam, Rumah Makan, Warung Jajan, Hutan Pohon Kayu B, dan Motor di `F35-U01`. Ini tambahan pada hasil inventaris; waktu pembangunannya tidak disimpulkan dari perbandingan. Nama di `C75-B4-1` sekarang **Akademis.ai Sawah**, sebelumnya tercatat Akademis.ai Sabe.

| Nama di direktori | Plot | Kategori | Pemilik di direktori |
|---|---|---|---|
| Akademis.ai - Kebun Ziraf | `Q42-B2-1` | `kebun-kopi` | Ziraf |
| Akademis.ai - Motor | `F35-U01` | `bengkel-motor` | Williamw1293 |
| Akademis.ai - Ziraf Kopisop | `H35-U03` | `kedai-kopi` | Ziraf |
| Akademis.ai Bangunan | `K40-U01` | `toko-bangunan` | Williamw1293 |
| Akademis.ai Barbershop | `K40-U07` | `barbershop` | Yumika |
| Akademis.ai Coffee | `K40-U09` | `coffee-shop` | yakis |
| Akademis.ai Coffee Farm | `C75-B3-1` | `kebun-kopi` | Williamw1293 |
| Akademis.ai Farm | `C80-B4-1` | `sapi-perah` | Pokonyang |
| Akademis.ai Farma | `K40-U06` | `toko-obat` | Yumika |
| Akademis.ai GamingHouse | `B37-U07` | `warnet` | jeta |
| Akademis.ai Hutan Pohon Kayu B | `B73-B4-1` | `hutan-produksi` | Yumika |
| Akademis.ai iCafe | `K39-U04` | `warnet` | jeta |
| Akademis.ai Konter | `O38-U06` | `konter-pulsa` | Yumika |
| Akademis.ai Marine | `P17-D17` | `kapal-nelayan` | Williamw1293 |
| Akademis.ai Motor | `K40-U03` | `bengkel-motor` | Williamw1293 |
| Akademis.ai MyAnabul | `C08-U07` | `pet-shop` | jeta |
| Akademis.ai Pecel Lele & Ayam | `O39-U01` | `lamongan` | Yumika |
| Akademis.ai Restaurant | `K40-U04` | `restoran` | Williamw1293 |
| Akademis.ai Sawah | `C75-B4-1` | `sawah` | anunyakamu |
| Akademis.ai Sembako | `K40-U08` | `cek ` | anunyakamu |
| Akademis.ai Tahu Tempe | `O37-U09` | `pabrik-tahu` | Yumika |
| Akademis.ai Venture | `P17-D04` | `kapal-nelayan` | Yumika |
| Akademis.ai Warung Jajan | `K22-U10` | `kios` | Yumika |
| Bidan Akademis.ai | `Q36-U09` | `praktik-bidan` | Pokonyang |
| PT Akademis.ai Sawit | `H77-B4-1` | `kebun-kelapa` | yakis |
| Rumah Makan - Akademis.ai | `G05-U07` | `rumah-makan` | Williamw1293 |

### Jenis usaha yang ditawarkan untuk dibeli dan belum terdeteksi dimiliki Akademis.ai

Dengan filter hanya jenis yang **ditawarkan pada `catalog.business` akun pemeriksaan**, ada **16 dari 38 jenis** yang belum tercakup pada usaha bernama Akademis.ai. Pemeriksaan tambahan terhadap seluruh usaha milik tujuh nickname pemilik pada tabel (jeta, Yumika, Ziraf, yakis, anunyakamu, Williamw1293, Pokonyang) juga tidak menemukan jenis yang kosong ini dengan nama usaha lain. Cakupan kepemilikan mengikuti pemilik yang terlihat pada direktori; akun tim lainnya dan usaha yang belum muncul di direktori belum terverifikasi. Katalog membuktikan jenis yang ditawarkan; kelayakan lahan, kuota, saldo, dan persyaratan pembelian tiap akun tidak diuji dengan transaksi.

| Jenis usaha | ID katalog | Jumlah terlihat di direktori |
|---|---|---:|
| Kebun rempah | `kebun-rempah` | 5 |
| Kebun tebu | `kebun-tebu` | 3 |
| Kebun sayur | `ladang-sayur` | 4 |
| Minimarket | `minimarket` | 23 |
| Pabrik batako | `pabrik-batako` | 6 |
| Pabrik es | `pabrik-es` | 8 |
| Pabrik pakan ternak | `pabrik-pakan` | 17 |
| Pabrik tepung & mi | `pabrik-tepung` | 31 |
| Percetakan | `percetakan` | 11 |
| Peternakan ayam | `peternakan-ayam` | 21 |
| Peternakan lele | `peternakan-lele` | 9 |
| Spa | `spa` | 11 |
| Tambang pasir & batu | `tambang-pasir` | 4 |
| Toko pakaian | `toko-pakaian` | 19 |
| Toko perabot | `toko-perabot` | 30 |
| Warung | `warung` | 19 |

SPBU Pertamina dikeluarkan dari daftar pembelian di atas karena tidak muncul pada `catalog.business` akun pemeriksaan. Jenis ini tetap ada pada bundle client dan 14 entri direktori, seluruhnya tanpa kecocokan nama/pemilik Akademis.ai pada pemeriksaan ini; syarat untuk membukanya belum diverifikasi. Semua jenis pada tabel di atas ada di `catalog.business` saat pemeriksaan. Jumlah direktori mencatat usaha yang terlihat, bukan bukti stok, profitabilitas, atau izin mendirikan usaha baru.

## Aksi adapter Ojol

Worker memanggil [`app/integrations/kampung/http_api.py`](../app/integrations/kampung/http_api.py) langsung melalui adapter [`app/modules/worker/ui.py`](../app/modules/worker/ui.py); tidak ada lagi stdio MCP di antara worker dan API. Nama pada tabel berikut merupakan label aksi adapter.

| Tool | Parameter | Hasil atau aksi |
|---|---|---|
| `ojol_snapshot` | Tanpa parameter | Baca saldo, resource, trip, dan riwayat |
| `ojol_preview_shop` | `resource` (`fuel`, `condition`, `data`, `makan`, `kesehatan`, `fisik`, `rekreasi`, `penampilan`, atau `rumah`) | Baca katalog sampel acak toko desa untuk resource akun (SPBU terdekat untuk bensin, peluang sangat kecil ke `akademis.ai`), atau fasilitas gratis untuk fisik |
| `ojol_purchase` | `product`, `expected_wallet`, `expected_resource`, `min_balance`, `request_id` | Validasi katalog dan snapshot terbaru, lalu beli satu item |
| `ojol_job_action` | `kind` (`search` atau `complete`) | Ambil order atau klaim trip yang sudah tiba |
| `ojol_study_status` | `mode` (`perpus` atau `kuliah`) | Baca fasilitas terdaftar untuk desa akun, bidang, cooldown dan kuis kunjungan |
| `ojol_study_start` | `mode`, `track`, `expected_price`, `expected_wallet`, `min_balance`, `request_id` | Satu kunjungan setelah opt-in dan validasi ulang bidang/harga/saldo; mengembalikan receipt server |
| `ojol_study_quiz` | `mode`, `visit_id`, `track` | Baca ulang kuis kunjungan, cocokkan soal/opsi dengan bank bacaan client, submit satu kali |

## HTTP service aplikasi

Route berikut terdaftar melalui [`app/web/factory.py`](../app/web/factory.py) dan berjalan di host aplikasi Ojol.

| Route | Pemakaian |
|---|---|
| GET `/health` | Baca status service, core, dan proses tunnel |
| GET `/access/{ticket}` atau `/a/{account_id}/access/{ticket}` | Tukarkan tiket sekali pakai dengan sesi import dan redirect ke formulir |
| GET `/import-cookie` atau `/a/{account_id}/import-cookie` | Tampilkan formulir untuk sesi import aktif |
| POST `/import-cookie` atau `/a/{account_id}/import-cookie` | Terima formulir import dengan sesi aktif dan validasi CSRF |

## Bantu bersih

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/world/plots?v={v}&blocks={blocks}` | Baca plot untuk blok yang diminta tab. JSON berisi `plots[]`, dengan `id`, koordinat `x`/`y`, penanda kotor `kt`, dan data warga `w` pada kandidat rumah kotor. | HTTP 200 dari satu GET dengan URL yang dipakai tab aktif. Respons berisi 260 plot, termasuk 39 kandidat sebelum pengecualian UI. |

Bundle aktif `1ko4eop1xo-dv.js` membuat marker **Bantu bersih** dari data plot. Filter dasarnya `k == "R"`, `s == "O"`, `e` tidak aktif, dan `kt` bernilai truthy. UI juga mengecualikan rumah sendiri dan plot yang sudah tersaring di state UI. Jumlah kandidat di satu respons mengikuti cakupan `blocks` dan bisa berbeda dari jumlah marker di HUD.

Verifikasi tab dan bundle memakai REA lewat CDP WebSocket di `127.0.0.1:9222`. Discovery HTTP pada port tersebut masih merespons 404. Alur penyelesaian pekerjaan lewat API belum diverifikasi.

### Workflow API untuk target 10 rumah

1. Ambil `GET /api/game/me` untuk mengenali plot rumah sendiri dan koordinat awal. Ambil `GET /api/world/plots` dengan `v` dan `blocks` dari request peta yang teramati.
2. Terapkan filter kandidat di atas, keluarkan rumah sendiri, dan deduplikasi berdasarkan `id`. Urutkan berdasarkan blok saat tersedia dan jarak dari rumah sendiri. Pilih maksimal 10 kandidat pertama dan simpan sisanya sebagai cadangan.
3. Sebelum memulai tiap kandidat, baca ulang plotnya. Jika status kotor hilang, ambil cadangan. Jalankan pekerjaan hanya setelah API yang mendukung alur normal dan konfirmasi keberhasilannya terverifikasi. Catat progres berdasarkan konfirmasi server untuk akun, karena `kt` bisa berubah setelah rumah dibersihkan pemain lain.
4. Akhiri sesi saat progres terverifikasi mencapai 10 atau saat kandidat habis. Jika hasil transaksi belum pasti, baca statusnya sebelum mempertimbangkan pengulangan.

Bagian pemetaan sudah diuji lewat GET. Workflow berhenti setelah menghasilkan daftar kandidat sampai kontrak API untuk mengerjakan dan mengonfirmasi pekerjaan tersedia.

Command lokal `cleanup-scan` memakai sesi HTTP akun yang sudah diimpor. Default-nya membaca blok rumah sendiri dan mengeluarkan satu kandidat terdekat sebagai JSON. Gunakan `--blocks` untuk memilih area dan `--limit` untuk mengatur jumlah kandidat.

```sh
python main.py cleanup-scan --blocks K39 L39 --limit 1
```

## Cari rumah untuk mampir

Inspeksi statis 12 November 2026 memakai capture bundle `0wwcgg-bq-sxa.js` dari 11 November dan REA Evidence `ev_023e4ab77fb30c59c2aae651f186a1310584965590f54b8e31adc3bd2a6ca0eb`. Analisis semantik REA parsial; pembacaan langsung fungsi `V` pada bundle memperlihatkan GET `/api/daily/house?plotId=...` dan properti `visitedToday`. Tombol Mampir memakai POST `/api/daily/visit` hanya bila belum dikunjungi; bila sudah, client menampilkan Sudah mampir atau Masuk lagi. Bukti ini menetapkan arti status pada client, bukan keberhasilan request live.

Fitur Telegram **Cari Rumah Mampir** memakai GET saja. Filter peta memakai `k == "R"`, `s == "O"`, `e` tidak aktif, dan data warga `w`; rumah sendiri dikeluarkan berdasarkan ID dan koordinat. Penanda kotor `kt` tidak diperlukan. Status kunjungan dibaca dengan sesi akun terpilih dan harus boolean eksplisit. Field hilang atau respons gagal tidak dianggap belum dikunjungi. Kandidat dengan `visitedToday: false` harus juga berhasil dibaca lewat GET `/api/rumah/interior/lihat?plotId=...`, dengan respons interior valid. Fitur tidak memanggil POST kunjungan dan tidak mencatat kunjungan hanya karena rumah ditampilkan.

Debug HTTP terotorisasi 12 November 2026 membuktikan rumah `K39-R08` memiliki `visitedToday: false`, tetapi GET lihat interior mengembalikan HTTP403 `FORBIDDEN` dengan pesan rumah hanya menerima tamu 06.00–21.00 WIB. Jadi `visitedToday` tidak membuktikan rumah sedang buka. Bundle terbaru `1xhiowffvsf0w.js` memanggil route lihat interior untuk akses tamu; bundle `3culysozx9orn.js` mencantumkan beberapa pilihan jam tamu termasuk 24 jam. Adapter mengikuti penolakan server, tanpa hardcode jam global. Hanya HTTP403 dengan kode `FORBIDDEN` pada route lihat rumah ini yang menjadi `HouseUnavailable` dan dilewati; HTTP401 `UNAUTHENTICATED` serta error auth pada route lain tetap meminta login ulang. Respons sukses harus memuat `bentuk` string dan `layout` array. Status masih dapat berubah setelah pemeriksaan.

Pemindaian read-only pada sesi debug memeriksa 38 kandidat di area rumah dan blok tetangga. Tiga sudah dikunjungi; 35 lainnya ditolak akses interior sehingga tidak ada kandidat yang ditawarkan. Ini hasil sesaat untuk area tersebut, bukan bukti seluruh desa tutup. Capture debug berada di `.local/visit-hours-inspection`, diabaikan Git; cookie hanya dipakai dalam memori proses dan tidak mengganti sesi bot tersimpan.

## Kebun & kolam

Inspeksi statis bundle `0wwcgg-bq-sxa.js` (komponen UI `#ks-kebun`, fungsi `a6`) dan `3g13rrtpxw-ld.js` (modul 649755) serta GET live 19 November 2026:
- `GET /api/daily/garden` menghasilkan objek `{now, gardens: [...], perlengkapan, letak, ukuran, tas}`.
- Elemen dalam `gardens` mencakup `id`, `kind` (`"kebun-sayur"` | `"kolam-ikan"`), `label`, `icon`, `state`, `seedMilli`, `growHours`, `readyAt`, `cared`, `careLabel`, `plantLabel`, `item`, `yield`, dan `caredYield`.
- Siklus state kebun:
  1. `"siap"`: Hasil kebun/kolam sudah matang dan siap dipanen. Request `POST /api/daily/garden/{id}` dengan body `{"action": "panen"}` memanen item ke tas. Jumlah hasil panen adalah `cared ? caredYield : yield`.
  2. `"tumbuh"`: Tanaman/ikan sedang bertumbuh sampai timestamp `readyAt`. Bila `cared: false`, dapat dirawat/disiram satu kali lewat `POST /api/daily/garden/{id}` dengan body `{"action": "rawat"}` untuk meningkatkan hasil panen. Bila sudah dirawat (`cared: true`), kebun menunggu hingga waktu `readyAt` tiba (beralih ke state `"siap"`).

## Kebutuhan Kebersihan, Buang Air (WC), dan Penampilan (23 November 2026)

Inspeksi bundle aktif `14kftr3gt-5o6.js`, `026npiqik_trk.js`, dan uji live terotorisasi 23 November 2026:
1. **Status Kebutuhan dan Dampak Upah**:
   - `/api/kebutuhan` memuat kebutuhan `kebersihan` dan `wc`.
   - `kondisi` memuat `bau: true` saat kebersihan 0 dan `kebelet: true` saat wc 0.
   - Status bau atau kebelet menyebabkan penalti upah Ojol sebesar 10% (`upahPotongBps: 1000`).
2. **Kamar Mandi Rumah (`POST /api/rumah/kamar-mandi`)**:
   - `{"aksi": "wc"}`: Buang air di kloset kamar mandi rumah sendiri. Mengembalikan `{"isi": 100, "wc": 100, "cuciSampai": ..., "detik": 5}`. Mengisi penuh kebutuhan buang air (100) dan menghapus status kebelet. Gratis.
   - `{"aksi": "mandi"}`: Mandi di kamar mandi. Menghapus status bau. Efek +65 (dengan sabun) atau +20 (tanpa sabun). Kuota maks 2x sehari (`bersih.mandi < bersih.mandiMaks`).
   - `{"aksi": "sikat"}`: Sikat gigi di wastafel kamar mandi. Efek +35 (dengan pasta) atau +10 (tanpa pasta). Kuota maks 3x sehari (`bersih.sikat < bersih.sikatMaks`).
   - `{"aksi": "cuci"}`: Cuci tangan. Efek +5.
   - `{"beli": "sabun"|"pasta", "requestId"}`: Beli persediaan sabun batang (1 koin / 10x) atau pasta gigi (1 koin / 15x) ke rak kamar mandi.
3. **Penampilan (Barbershop)**:
   - Di desa `kampung-sebelah`, barbershop fallback tersedia di plot `S09-U09` ("Cukur Sisi Jalan", id usaha `57458327-df64-483f-8904-0ec40bfc28fe`).
   - Layanan: `potong-rambut` (+60 penampilan, 1 koin), `cukur-jenggot` (+30, 0.5 koin), `keramas` (+25, 0.5 koin), `semir-rambut` (+40, 1.5 koin).
   - Pembelian melalui `POST /api/shops/{businessId}/buy` dengan body `{"item": "potong-rambut", "requestId": ...}` terbukti live menaikkan penampilan dari 0 ke 60.

  3. `"kosong"`: Lahan belum ditanami. Request `POST /api/daily/garden/{id}` dengan body `{"action": "tanam"}` menanam bibit baru dengan biaya `seedMilli` jika saldo koin mencukupi.
- Manajemen cooldown: Saat ada kebun/kolam dalam kondisi `"tumbuh"` dan sudah dirawat (`cared: true`), cooldown worker dijadwalkan berdasarkan nilai terkecil dari `readyAt` yang akan datang sehingga worker tidak melakukan polling berulang sebelum panen siap.

## Bukti Diving Laut Seberang & Mekanisme Mutiara (23 November 2026)

Inspeksi chunk `1j_v3n6k6p7js.js`, rules game `2p8n67a_wffd0.js` (modul `239710`), `3j_72f3o9xl4h.js`, dan pengujian live 23 November 2026:
1. **Akses & Syarat Masuk (`GET /api/diving`)**:
   - Akun harus memiliki rumah dan sedang berada di Pulau Seberang (`diPulau: true`). Jika akun berada di daratan utama (Kampung Sebelah / Desa Utara), tombol masuk dikunci dengan pesan `"Diving ada di Pulau Seberang. Naik kapal atau pesawat ke sana dulu, lalu datangi dermaga diving di pantai utara."`.
   - Titik akses Dermaga Diving: Pantai Utara Pulau Seberang (`pintu: {x: 1197, y: 11}`, `papan: {x: 1199, y: 3}`).
   - Tiket masuk: 10.000 milli-koin (10 koin), durasi tabung oksigen 30 menit. Menyelesaikan diving menghasilkan `rekreasi: +30` jika menyelam $\ge 3$ menit.
2. **Kuota Global Mutiara & Kedalaman Kerang**:
   - Pada pemeriksaan ini ada **48 kerang fisik**. Koordinat 3D dan jumlah kerang per zona mengikuti layout hari WIB.
   - Kuota mutiara seluruh laut: **Maksimal 7 butir per hari** untuk seluruh pemain dalam satu server (kolam bersama / *shared pool*).
   - Zona Kedalaman:
     - Cetek ($< 18$m, 10 kerang): **100% PASTI KOSONG**.
     - Lereng ($18\text{m} - 39\text{m}$, 29 kerang): Kandidat **Mutiara Biasa (100 koin)**, kuota 5 butir/hari.
     - Palung ($\ge 40$m, 9 kerang): Kandidat **Mutiara Langka (300 koin)**, kuota hanya 2 butir/hari.
3. **Mekanisme Jam Muncul Acak Server (`muncul_jam`)**:
   - Mutiara tidak langsung dispawn pada jam 00:00 tengah malam. Server mengundi menit acak pada rentang jendela berikut:
     - Mutiara Biasa (5 butir): `[06:00, 10:00]`, `[09:00, 13:00]`, `[12:00, 16:00]`, `[15:00, 19:00]`, `[18:00, 22:00]` WIB.
     - Mutiara Langka (2 butir): `[07:00, 14:00]` (Siang) dan `[15:00, 22:00]` (Malam) WIB.
   - Jika 9/9 kerang palung dibuka dan kosong (`POST /api/diving {"aksi": "kerang"}` mengembalikan `isi: "kosong"`), hal tersebut membuktikan jam acak spawn server pada jendela tersebut belum tercapai atau mutiara sudah diambil warga lain sebelumnya.
4. **Patroli Hiu & Zona Aman**:
   - Hiu berpatroli tiap 8 menit selama 70–100 detik di kedalaman $> 6$ meter (`laju: 2.5` m/s, `sergap: 4.4` m/s).
   - Kedalaman $< 6$ meter (`aman_m: 6.0`) adalah zona aman mutlak di mana hiu tidak mengejar. Tertangkap hiu memicu rawat rumah sakit 12 jam.
5. **Berburu Ikan, Udang & Kepiting (`tangkapan`, statis 2 Desember 2026)**:
   - Sumber: `3ij3dydvbaopj.js` dan `3pwd8lt3k17oq.js`.
   - Spawn harian deterministik (`diving:tangkapan:${hari}`) dengan batas `per_hari: 12`, `tas_maks: 12`, `jeda_detik: 5`.
   - Dua cara tangkap:
     - **Tombak** (`cara: "tombak"`, `tempat: "air"`, `jangkau_m: 7`, `isi_ulang_detik: 2.5`): `selar` (400 m-koin), `baronang` (800), `kakap` (800), `kerapu` (1.400), `barakuda` (2.500). Tombol UI: `[data-testid="diving-tombak"]` (bidik) dan `[data-testid="diving-tembak"]` (tembak saat `siap >= 1` & `bidikan != null`).
     - **Tangan** (`cara: "tangan"`, `tangan_m: 2.2`, `tangkap_detik: 1.2`): `udang` di batu (1.400 m-koin), `kepiting` di pasir (800 m-koin). Tombol UI: `[data-testid="diving-tangkap-tangan"]`.
   - Jika penyelam mendekat lebih cepat dari `1.6` m/dtk dalam jarak `kabur_m: 5` (air) atau `2.6` (batu/pasir), target akan kabur sementara.

### Pembaruan layout dan radar (2 Desember 2026 WIB)

Salinan bundle yang diperiksa tersimpan di `.local/diving-inspection-2026-12-02/`.

- Bundle rules `3pwd8lt3k17oq.js` (SHA256 `2da971a7cc718da6439eb569bf7dee36ce1c2168f8bbfce35fee15c04ae138c5`, modul `239710` dan `421939`) menetapkan `kerang.jumlah: 72`, `kilap_m: 90` dan `tanda_m: 70`. Pemilihan kandidat tetap memakai kedalaman ≥18 m dan ≥40 m. Pada layout 2 Desember hasil perhitungan adalah 37 kandidat 100 koin, 20 kandidat 300 koin, dan 15 kerang cetek. GET live menunjukkan kuota gabungan 7 mutiara dan kuota 12 tangkapan.
- Bundle scene `3ij3dydvbaopj.js` (SHA256 `8bbbab27c8dfec8019e90590d53bdc0f4e9c973f51aa1dec76c4523531c99a35`) membangun posisi dari `hari`, memeriksa jarak 3D ke `y + 0.3` dengan batas ketat <3,2 m dan membuka lewat UI setelah animasi 3 detik. Simulasi geometri #36 di koordinat X 207,2 dan Z −451,1 pada 2 Desember memperkirakan jarak minimum 3,32–3,35 m dengan benturan batu dan batas dasar laut. Pada layout 3 Desember ID yang sama berpindah ke X 20,9 dan Z −204. Pembukaan #36 belum diuji live.
- Backend ekstensi menyediakan `GET /api/extension/config/diving` dengan `schemaVersion: 1` dan `shellCount: 72` untuk daftar cadangan. Scene game mengambil alih daftar, hari, dan status buka saat tersedia. Daftar opsional `skipShells` memuat objek `{hari, i, x, z, d}` yang cocok persis dengan layout. Aturan awal melewati #36 pada koordinat yang dilaporkan tanggal 2 Desember. Kirim `skipShells: []` untuk mengosongkan daftar lewat OTA.

## Bukti Pekerjaan Kantor & Pekerjaan Umum (25 November 2026)

Inspeksi bundle client 25 November 2026 (`29ahj9dqnlzgc.js`, `3eqd4os9qi5gk.js` modul `860242`, `45bq3-5un6s2w.js` modul `947981`) dan verifikasi live terotorisasi pada akun `baelz` (`Kepala wilayah bank`, Bank desa):
1. **Pekerjaan Kantor / Fasum / Usaha (`POST /api/kantor`)**:
   - `{"action": "detak"}` (HTTP 200 live): mengembalikan status `kantor` berisi `jam`, `fase`, `buka`, `libur`, `kerja` (`status`, `poin`, `target: 30`, `bonusBps`, `tabunganMilli`), `paket` (`berbayar`, `perPaket: 5`, `perHari: 3`, `lunas`, `menuju`, `hadiahMilli`), `kejadian[]`, `bersama[]`, `urusan`, `jedaUrusanDetik` (`3`), dan `bersamaDetik` (`15`).
   - `{"action": "urusan-mulai", "requestId": uuid}` (HTTP 200 live): memulai satu urusan berisi `id`, `mulai`, dan `langkah[]`.
   - `{"action": "urusan-selesai", "id": urusanId, "jawab": [...]}` (HTTP 200 live): mengirim jawaban setelah jeda `E(langkah)` = $\sum (0{,}8 \cdot \text{detik jika aksi=proses} + 1{,}2)$ detik + 0,4 detik. Untuk langkah yang memiliki `pilihan[]` dan `kunci`, indeks jawaban benar memenuhi hash FNV-1a 32-bit `fnv1a("{urusanId}:{stepIndex}:{choiceIndex}") == kunci`. Setiap urusan memberi poin kinerja; tiap 5 urusan melunasi 1 paket tugas (+2 koin, maks 3x/hari).
   - `{"action": "kejadian", "idx": int}`: menangani insiden kantor aktif (`oleh: null`) setelah jeda `detik` (memberi poin kinerja, misal +3 poin).
4. **`{"action": "bersama", "id": str}`**: mengikuti kegiatan bersama aktif (`ikut: false`) setelah `bersamaDetik` (memberi +2 poin).
5. **Pembaruan Kerja per Sesi (26 November 2026, inspeksi bundle `22ai5c8c88qza.js` & `24pb4f98gf3ex.js`; diverifikasi ulang statis 1 Desember 2026 pada bundle lazy `0z3e3_gyqs25h.js` modul `947981`, `16gg0-1pbokda.js` modul `860242`, & `3dc5js99upyxp.js` di `.local/kantor-chunks-20261201/`)**:
   - `detak` & `urusan-selesai` menyertakan objek `sesi` (`ke`, `jumlah`: `6`, `urusan`: `3`, `absen`: `bool`, `absenSetelah`: `int | null`, `jadwal[]` berisi `{ke, u, absen, beres}`).
   - `{"action": "sesi-absen"}` (dapat memicu cek manusia 2 angka `428`): mencatat absen sesi aktif bila `!ev.absen && !ev.beres && ev.u >= min(absenSetelah ?? 1, urusan)`, mengembalikan `{sesi: {ke, u, absen, beres, baru, semua, bonusMilli, jumlahBeres}}`.
   - Event DOM `window.dispatchEvent(new Event("ks:kantor-buka"))` pada `/kampung` membuka dialog Kantor (`[data-testid="kantor"]`) dari script client; `POST /api/kantor` `{"action": "izin-kembali"}` kembali dari izin keluar.
2. **Pekerjaan Umum / Kerja Malam (`GET/POST /api/kerja-malam`)**:
   - Verifikasi statis bundle `29ahj9dqnlzgc.js`: `GET /api/kerja-malam` mengembalikan status `enabled`, `buka`, `siang` (`enabled`, `buka`, `rumah`, `maks`), `lampuMati[]`, `patroli`, dan `bersihku`.
   - `POST /api/kerja-malam` mendukung `{"action": "mulai"}`, `{"action": "lampu", "key": str}`, `{"action": "bersih", "plotId": str}`, `{"action": "bersih-selesai", "tangkap": int}`, `{"action": "patroli"}`, dan `{"action": "titik", "putaran": int, "titik": int}`.

## Bukti Lowongan Pekerjaan & Lamaran (27 November 2026)

Verifikasi statis bundle client `29ahj9dqnlzgc.js` (25 November 2026) dan inspeksi respons `me.json` historis (`.local/work-audit-20261125/me.json`):
1. **Daftar Lowongan (`GET /api/game/me` & `GET /api/jobs/lowongan-usaha`)**:
   - `GET /api/game/me` memuat `catalog.vacancies[]` (lowongan fasum/pemerintah/BUMDes dengan `facilityId`, `facility`, `item`, `profession`, `slots`, `filled`, `kosongAt`, `wageMilliDay`, `minSkillLevel`, `feeMilli`, `desa`, `desaName`, `bumdes`, opsional `gender`, `minAge`), `catalog.bizVacancies[]` (lowongan usaha warga), `catalog.transport` (`jenis`, `nilai`), `ekonomi` (`bonusBps`, `remBps`), `skill` (`level`, `bonusBps`, `tracks[]`), `home` (`desa`), dan `job` (kontrak aktif).
   - `GET /api/jobs/lowongan-usaha` (HTTP GET) mengembalikan `{items: [...]}` berisi lowongan usaha warga terbaru (`id`, `businessId`, `catalogId`, `name`, `plotId`, `ownerNick`, `profession`, `slots`, `hired`, `rate`, `days`, `desa`, `desaName`, `block`, opsional `mine`).
2. **Perhitungan Gaji & Multiplier (statis `29ahj9dqnlzgc.js`)**:
   - Lowongan fasum/pemerintah: `skillAfter = floor(wageMilliDay * (10000 + max(skill.bonusBps, track.bonusBps)) / 10000)`, lalu dipotong transport lintas desa jika `home.desa != vacancy.desa`, lalu jika `feeMilli == 0` ditambah bonus ekonomi `floor(afterTransport * ekonomi.bonusBps / 10000)`.
   - Lowongan usaha warga: `rate` dipotong transport lintas desa bila berbeda desa, lalu ditambah `floor(net * ekonomi.bonusBps / 10000) + floor(net * ekonomi.remBps / 10000)`.
3. **Melamar Pekerjaan (`POST /api/jobs/start` & `POST /api/jobs/vacancy/{id}`)**:
   - Lowongan fasum/pemerintah: `POST /api/jobs/start` dengan payload `{"profession": str, "facilityId": str}` (tambahkan `"switchJob": true` jika akun sedang memiliki kontrak kerja lain).
   - Lowongan usaha warga: `POST /api/jobs/vacancy/{vacancyId}` dengan payload `{}` atau `{"switchJob": true}` jika pindah pekerjaan.

## Bukti Jaga Usaha (28 November 2026, update #249)

**Status bukti: temuan statis dari bundle client, belum ada probe live.** Chunk `18uuo-evq2c2i.js` (SHA256 `4c30da914f461910cf2b5263f391b07892575490c04cf34ccc96d773d8fa3071`) diambil 28 November 2026 11.45 WIB lewat `GET /kampung` dan `GET /_next/static/...` dengan header browser resmi tanpa cookie akun. Salinan mentah ada di `.local/jaga-usaha-2026-11-28/` (diabaikan Git). Bentuk respons di bawah disimpulkan dari kode komponen `l_`; nama field belum dicocokkan dengan respons server.

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/businesses/{businessId}/jaga` | Status jaga milik pemilik: `jaga` (bool), `menit` (total hari ini), `maksMenit`, `minMenitBonus`, `isiPersen`, `detakDetik`, `open`, `jam` | Statis, komponen `l_`. Tombol tampil bila `GET /api/shops/{id}` memberi `mine` dan bukan `village`, dan akun punya `me.home`. |
| POST `/api/businesses/{businessId}/jaga` `{"aksi":"mulai"}` | Mulai jaga; respons dipakai langsung sebagai status baru | Statis. Galat tampil sebagai teks di bawah tombol; contoh dari tangkapan layar pengguna: "Kamu sedang narik ojol (mungkin di tab lain). Selesaikan dulu, baru menjaga usaha." |
| POST `.../jaga` `{"aksi":"detak"}` | Detak tiap `detakDetik` detik selama panel terbuka; respons memuat `jaga`, `menit`, opsional `alasan` | Statis. Bila `jaga` false, client menampilkan `alasan` lalu membaca ulang GET. |
| POST `.../jaga` `{"aksi":"selesai"}` | Selesai jaga; client juga mengirimnya dengan `keepalive` saat panel ditutup | Statis. |
| GET `/api/shops/{businessId}` | Sudah ada di adapter. Field relevan: `mine`, `village`, `open`, `dijaga` (pembeli melihat "Pemiliknya sedang jaga"), `customersYesterday` | Statis, komponen `rW`. |
| GET `/api/businesses/semua` | Daftar usaha milik akun ("Semua usahaku"): `usaha[]` (`id`, `plang`, `jenis`, `status`, `plotId`, `x`, `y`, `kasMilli`, `kas7`, `bahan{habis,cukupHari,isiMilli}`), `total`, `rekap` | Statis, komponen `tG`. Config `kelola_semua_usaha.min_usaha: 2`. |
| GET `/api/businesses/{businessId}/report` | Laba usaha: `today{customers,rivals,shopCount,netMilli}`, `week{netMilli}`, `days[]`, `openHours` | Statis, fungsi `nG` dan `nL`. |

Konfigurasi server `jaga` (bundle yang sama, "angka usulan", disetujui 28 November 2026): `aktif: true`, `detak_detik: 60`, `maks_per_detak_menit: 2`, `hidup_menit: 3`, `maks_menit_per_hari: 240` (per usaha per hari WIB), `min_menit_bonus: 60`, `pilihan_bps: 12000` (bobot pembeli sekitar x1,2 keesokan hari bila jaga minimal 60 menit; hanya menggeser pembeli dari usaha sejenis), `isi_bps: 12500` (pembeli yang dilayani langsung mendapat isi kebutuhan +25%). Jaga adalah satu kegiatan berhadiah: tidak bisa bersamaan dengan ojol, mancing, atau diving. Akun dengan kontrak kerja hanya boleh jaga di luar jam kerja atau saat istirahat. Belum terbukti live: apakah dua usaha bisa dijaga bersamaan, apakah `menit` dihitung dari waktu nyata atau per detak, dan apakah `mulai` dapat memicu `428 CEK_MANUSIA`.

### Observasi manual pengguna (28 November 2026 ±11.56 WIB)

**Status bukti: observasi historis dari DevTools browser milik pengguna (akun Adisti Kirana, usaha "Akademis.ai Venture", kapal nelayan, 251 pelanggan kemarin). Bukan probe worker. Tangkapan layar dan teks disalin pengguna; belum ada artefak mentah di `.local/`.**

| Langkah | Request | Hasil |
|---|---|---|
| 1 | POST `/api/businesses/{id}/jaga` `{"aksi":"mulai"}` | 200. `{"jaga":true,"menit":1,"maksMenit":240,"minMenitBonus":60,"isiPersen":25,"pilihanPersen":20,"detakDetik":60,"open":true,"jam":"24 jam"}` |
| 2 | POST `/api/businesses/{id}/jaga` `{"aksi":"detak"}` | 200. `{"jaga":true,"menit":2}` |

- Field baru yang tidak ada di dugaan statis: `pilihanPersen: 20` (cocok dengan `pilihan_bps: 12000` = bobot x1,2; ini inferensi, belum dikonfirmasi server).
- Satu detak setelah `mulai` menaikkan `menit` dari 1 ke 2 (+1, bukan +2). Satu sampel; belum diketahui apakah +1 per detak atau per waktu nyata.
- Panel client menampilkan "4 menit hari ini" dan "56 menit lagi supaya pembeli sekitar lebih memilih usahamu", jadi `menit` sama dengan hitungan menit harian dan target bonus 60.
- Pengguna melaporkan (tanpa artefak): memulai jaga di usaha ke-2 langsung menonaktifkan jaga usaha ke-1. Jadi hanya satu usaha aktif sekaligus; `mulai` di usaha lain berarti pindah.
- Tidak ada tantangan `428 CEK_MANUSIA` pada `mulai` dalam observasi ini (satu sampel).

### Penajaman bukti statis untuk planner Auto Jaga

Pemeriksaan ulang atas chunk dan hash yang sama pada 28 November 2026 WIB. Komponen daftar menampilkan `kas7.masukMilli` dan `kas7.keluarMilli` sebagai uang masuk dan keluar tujuh hari. Komponen laporan memisahkan `week.netMilli` sebagai laba bersih tujuh hari, dan menyebut `today.rivals` sebagai pesaing sejenis. Keduanya berbeda dari `customersYesterday` pada detail toko.

Komponen daftar memperlakukan `bahan` yang kosong sebagai tidak ada ringkasan bahan dan `bahan.habis > 0` sebagai jumlah bahan yang habis. Konfigurasi bundle juga menuliskan `kelola_semua_usaha.min_usaha: 2`. Jika daftar tidak tersedia untuk akun, worker menampilkan kendala dan menunggu. Bentuk lengkap respons daftar, toko, laporan, dan konfirmasi `selesai` belum direkam langsung. Sampel pengujian otomatis untuk bentuk ini bersifat sintetis.

## Bukti Beli Tanah & Perluasan Lahan (30 November 2026)

**Status bukti: temuan statis dari bundle client (`1guphnbxh_18x.js` dan `14kftr3gt-5o6.js`), belum ada probe POST live.**

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/world/sisa-kavling` | Ringkasan sisa kavling hunian kosong (`total`, `free`, `full`, `low`, `regions[]`, `upcoming[]`) | Statis, bundle `2p8n67a_wffd0.js` / `1guphnbxh_18x.js`. |
| GET `/api/world/plots?v=2&blocks=...` | Daftar plot pada blok peta (maks 24 blok): `plots[]` dengan `id`, `k` (`"R"` hunian / `"U"` usaha), `s` (`"A"` tersedia / `"O"` dimiliki), `x`, `y`, `e` (gabungan/extension) | Statis + sudah dipakai di `cleanup.py`. |
| GET `/api/houses/land?plotId={plotId}` | Opsi pembelian kavling hunian (`options[]`: `size`, `plotIds`, `cells`, `landMilli`, `houseMilli`, `perluas`, `alamat`) dan `requirements[]` (`ok`, `label`) | Statis, komponen `T` di bundle `1guphnbxh_18x.js` & `14kftr3gt-5o6.js`. |
| POST `/api/houses/land` | Beli kavling hunian baru: `{"plotIds": [plotId, ...], "withHouse": bool, "requestId": uuid}`. `withHouse: false` = tanah saja, `true` = tanah + rumah | Statis, komponen `T` di bundle `1guphnbxh_18x.js` & `14kftr3gt-5o6.js`. |
| GET `/api/land` | Status perluasan tanah rumah (`zones[]` dengan `kind: "RESIDENTIAL"`, `open`, `requirements[]`, `estate.plotCount`, `options[]`, `prices`, `feeMilli`, `quotaLeft`) | Statis, komponen `t8`/`t7` di bundle `1guphnbxh_18x.js` & `14kftr3gt-5o6.js`. |
| POST `/api/land/purchase` | Eksekusi perluasan tanah rumah: `{"kind": "RESIDENTIAL", "plotIds": [...], "idempotencyKey": uuid}` | Statis, komponen `t7` di bundle `1guphnbxh_18x.js` & `14kftr3gt-5o6.js`. |

## Bukti Pekarangan Ayam, Telur & Penjualan Hasil Kebun/Ikan (30 November 2026)

**Status bukti: temuan statis dari bundle client (`1guphnbxh_18x.js`), belum ada probe POST live.**

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/pekarangan/ayam` | Status kandang ayam: `punya`, `ayam`, `kamar`, `lantai`, `lantaiAktif`, `pakan`, `lapar`, `kotor`, `telur` (`kandang`, `besok`, `segar[]`, `busuk`), `sisaJual`, `harga` (`ayam`, `pakan`, `porsi`, `jualMilli`) | Statis, komponen kandang ayam di bundle `1guphnbxh_18x.js`. |
| POST `/api/pekarangan/ayam` | Aksi kandang ayam: `{"aksi": "ambil"}`, `{"aksi": "pakan"}`, `{"aksi": "beli", "barang": "pakan"\|"ayam"\|"kandang"\|"lantai", "qty"?, "requestId": uuid}`, `{"aksi": "jual", "qty", "requestId": uuid}`, `{"aksi": "buang"}`, `{"aksi": "lepas"}`, `{"aksi": "giring"}`, `{"aksi": "bersih"}` | Statis, bundle `1guphnbxh_18x.js` & `14kftr3gt-5o6.js`. |
| GET `/api/daily` | Data harian warga (termasuk `bag[]` dan `ikanLaut[]` dengan `lemparId`, `nama`, `gram`, `makan`, `hargaMilli` untuk aksi jual/makan ikan laut di tas) | Statis, komponen Harian/Tas di bundle `3dc5js99upyxp.js` (snapshot `.local/pancing-chunks-20261201`, 1 Des 2026). |
| POST `/api/daily/sell` | Jual hasil kebun & kolam ikan di tas: `{"item": str, "qty": int, "requestId": uuid}` | Statis, komponen tas di bundle `1guphnbxh_18x.js` & `3dc5js99upyxp.js`. |
| GET `/api/pancing` | Status mancing & daftar baca tas (`tas: {ikan, maks, isi[{nama, gram, hargaMilli}]}` tanpa `lemparId` di UI `/mancing`; aksi `habiskan` memakai `lemparId` dari `GET /api/daily` `ikanLaut[]`) | Statis, bundle `3xxbatl8y7bv0.js` (1 Des 2026) & `1guphnbxh_18x.js`. |
| POST `/api/pancing` | Jual atau makan ikan laut dari tas: `{"aksi": "habiskan", "id": lemparId, "pilihan": "jual"\|"makan"}` | Statis, bundle `1guphnbxh_18x.js` & `3dc5js99upyxp.js`. |
| GET `/api/rumah/kulkas` | Isi kulkas rumah: `kulkas` (jenis/null), `awetHari`, `masukMaks` (opsional), `isi[{bahan, qty, basi, sisaHari}]` (satu entri per lot; **tanpa stempel waktu basi**, hanya `sisaHari`; klien game: `sisaHari ≤ 1` = "basi besok"), `sumber {laut, tas {sayur, ikan}, toko}`, `lewat`, `telur`, `pasangan`. | Statis, lembar kulkas `data-testid="kulkas-lembar"` di bundle `.local/all-chunks-20261203b/13w2ouetkqx1i.js` (3 Des 2026). |
| POST `/api/rumah/kulkas` | `{"aksi": "masuk", "sumber", "bahan", "qty"}`, `{"aksi": "ambil", "bahan", "qty", "dari"?: "pasangan"}` → `{kulkas, qty}`, `{"aksi": "buang"}` → `{kulkas, dibuang}`. Klien game membatasi `qty` masuk/ambil ke `1..(masukMaks ?? 20)`; server menolak lebih dari itu ("Ambil 1 sampai 20 sekaligus.", observasi pengguna 5 Des 2026), jadi extension mengirim per potongan. | Statis, bundle `13w2ouetkqx1i.js` (3 Des 2026); pesan tolak dari screenshot pengguna. |
| Urutan `ikanLaut[]` / `tas.isi[]` | Klien game menampilkan daftar Tas apa adanya tanpa mengurutkan. **Belum terbukti** bahwa tangkapan baru ada di akhir daftar; opsi "Newest" extension mengasumsikan itu (urutan server dibalik). | Statis, daftar Tas di bundle `new-chunks/14kftr3gt-5o6.js`; belum ada observasi live urutan. |
| GET `/api/pancing/kru` | Status Naik bareng: `{kru: {kode, kursi, namaKapal, kapten?, penumpang[{id,nama}], terkirim[{id,nama}], ajakan[{id,nama,sampai}], sewa?}}`. `kapten` (saat menumpang): `nama`, `namaKapal`, `kursi`, `teman[]`, `kode`, `jenjang`, `lepasM`, `cat`. Client game polling tiap 5 detik. | Statis, bundle `2vnqmyf49gqoa.js` (snapshot `.local/new-chunks-20261130`, 30 Nov 2026). |
| GET `/api/teman` | Status pertemanan: `{allowed, friends[{id, nickname, online, canChat, reason?, threadId?}], incoming[{id, nickname}], outgoing[{id, nickname}], friendsOnly, chatEnabled}`. `allowed=false` bila belum punya rumah. | Statis, komponen Teman di bundle `14kftr3gt-5o6.js` (snapshot `.local/new-chunks`, 23 Nov 2026); metode di `docs/http-gameplay-catalog.md`. |
| GET `/api/teman/cari?q=<nama>` | Cari warga (min. 2 karakter): `{results[{plotId, nickname, state, id?}]}`; `state` = `none` \| `sent` \| `received` \| `friends`. | Statis, bundle `14kftr3gt-5o6.js` (23 Nov 2026). |
| POST `/api/teman` | Kirim permintaan teman: `{"plotId": plotId}` → `{state, id}` (`friends` bila langsung jadi teman). | Statis, bundle `14kftr3gt-5o6.js` (23 Nov 2026); belum ada probe POST live. |
| POST `/api/teman/{id}` | `{"action": "terima" \| "tolak" \| "hapus"}` (`hapus` juga membatalkan permintaan keluar). | Statis, bundle `14kftr3gt-5o6.js` (23 Nov 2026); belum ada probe POST live. |
| GET `/api/pancing/kru?teman=1` | Daftar teman yang bisa diajak: `{teman: [{id, nama, online, diLaut}]}` | Statis, bundle `2vnqmyf49gqoa.js` (30 Nov 2026). |
| POST `/api/pancing/kru` | Aksi Naik bareng: `{"aksi": "ajak", "teman": id}` (kapten mengajak), `{"aksi": "jawab", "id": ajakanId, "terima": bool}` (penumpang), `{"aksi": "turun"}` (penumpang turun) / `{"aksi": "turun", "id": id}` (kapten menurunkan penumpang atau membatalkan ajakan), `{"aksi": "bubar"}` (beacon saat pulang), `{"aksi": "sewa", "requestId": uuid}`. Body JSON, header `content-type: application/json`. Penumpang selalu 1 joran; kapten hilang >12 detik → client otomatis `turun` (kapten dicari di peta `teman` dari realtime `/api/pancing/realtime`; realtime di-`stop()` saat `document.hidden`). Daftar `?teman=1` hanya berisi teman, jadi kapten & penumpang yang diajak selalu sudah berteman. | Statis, bundle `2vnqmyf49gqoa.js` (30 Nov 2026); belum ada probe POST live. |

Catatan ekonomi ayam/telur dari konfigurasi bundle `1guphnbxh_18x.js`:
- Harga ayam: `4` koin/ekor; pakan: `1` koin per `10` porsi (`0.1` koin/ekor/hari); bertelur tiap pagi `06.00` WIB jika diberi pakan.
- Harga jual telur: `500` mili-koin (`0.5` koin/butir) ke pengepul (batas `12` butir/hari) atau ke usaha warga (`jual-usaha`, tanpa batas harian). Laba bersih: `+0.4` koin/butir/hari.
- Telur membusuk dalam `3` hari di luar kulkas atau `7` hari di kulkas. Melepas ayam (`lepas`) memicu kotoran tiap jam setelah `1` jam aman dan memotong fisik `1.5` saat dibersihkan.

### Pembaruan 3 Desember 2026: pupuk kandang (statis + GET live)

Sumber: snapshot sore `.local/all-chunks-20261203b/` (main chunk `13w2ouetkqx1i.js`, menggantikan `1jgdastojg5hq.js` di snapshot pagi `.local/all-chunks-20261203/`). **GET live** `/api/pekarangan/ayam` (HTTP 200, artefak `.local/all-chunks-20261203b/ayam-status.json`). Belum ada probe POST.

- Aksi `POST /api/pekarangan/ayam` **tidak berubah**: aksinya tetap `ambil`, `pakan`, `beli`, `jual`, `jual-usaha`, `buang`, `makan`, `lepas`, `giring`, dan `bersih`. Client tetap mengirim `pasangan: true` bila kandangnya milik pasangan; status pasangan dibaca dari GET `?pasangan=1`.
- Respons GET live memuat field yang belum ada di tabel di atas: `lantaiMaks`, `jadiAt`, `kulkas {kapasitas, isi}`, `sisaMakan`, `lepasAt`, `kotorSimpan`, `kotorBerikut`, `fisikPerKotoran`, dan `harga.{kandang, lantaiBerikut, jamLantaiBerikut, makan}`. Field yang **baru di bundle sore ini**: `pupuk {simpan, kotoranPer, maks, persen}`. Contoh live: `kotoranPer 4`, `maks 3`, `persen 25`.
- `bersih` kini mengubah tiap `kotoranPer` kotoran menjadi 1 pupuk kandang, disimpan maksimal `maks`. Respons `bersih` bisa memuat `pupuk` (jumlah yang didapat).
- Aksi kebun baru: `POST /api/daily/garden/{gardenId}` dengan `{"action": "pupuk"}` (tambah `pasangan: true` untuk kebun pasangan). Client hanya menampilkannya saat kebun `tumbuh`, sudah `rawat` (`cared`), `pupuk.simpan >= 1`, dan `pupuk.sudah` false. Pemupukan dilakukan sekali tiap tanam dan mempercepat panen `pupuk.menit` menit. Tombol ini disembunyikan di kebun pasangan. Field `pupuk {simpan, sudah, menit}` ada per kebun di `GET /api/daily/garden`.
- Helper `api()` client (fungsi `tD` di `13w2ouetkqx1i.js`) memanggil `fetch(path, {method, headers, body, cache: "no-store"})`. Header eksplisit hanya `Content-Type: application/json` untuk request ber-body, plus `X-Kades-Desa` khusus kades. Header lain diisi Chrome. `OjolHttpApi.browser_headers` kini meniru perilaku ini: `Accept */*`, `Cache-Control: no-cache` + `Pragma: no-cache`, `Origin` hanya untuk non-GET, dan nilai stabil per akun (tidak diacak). Gambar angka cek (`/api/cek-manusia?…`, `/api/ojol/cek?…`) dimuat lewat `<img src>`, jadi memakai header gambar (`Sec-Fetch-Dest: image`, `no-cors`).
- Identitas peramban per akun (`browser-identity.json`): profil Chrome/Edge desktop dibangkitkan dari versi mayor perkiraan jadwal rilis 4 mingguan (jangkar M144 = 13 Jan 2026, tiga versi terbaru, variasi Windows/macOS/Linux). `sec-ch-ua` memakai algoritma GREASE Chromium, dan sudah dicocokkan dengan nilai nyata Chrome 129/130/131. Identitas yang versinya basi dinaikkan versinya dengan platform/brand tetap; profil custom tidak diubah. Bila server membalas `error.code = "SCRIPT"` (WAF "Peramban ini tidak dikenali"), UA itu dicatat di `rejected_user_agents` akun dan worker pindah ke profil lain. GET diulang, POST tidak. Versi mayor masih **perkiraan**, belum diverifikasi terhadap WAF.
- Endpoint lain yang baru di snapshot ini: `POST /api/jobs/cuti` `{"untuk": "YYYY-MM-DD"}`. Isinya cuti tanpa gaji, maksimal `cuti.maks` hari per `cuti.perHari` hari (teks UI: 3 per 30), tidak bisa dibatalkan. Ada juga level stres kerja: Rekreasi turun lebih cepat di jam kerja (`stres.perJam`).

### Pembaruan 3 Desember 2026: makan telur (statis + GET live)

Sumber: bundle `.local/all-chunks-20261203b/13w2ouetkqx1i.js` (lembar kandang `data-testid="ayam-lembar"`) dan GET live `ayam-status.json` (`sisaMakan 3`, `harga.makan 15`, `kulkas {kapasitas 60, isi 0}`). Belum ada POST live.

- Tombol "Makan · +{harga.makan}" memanggil `w("makan")` tanpa field tambahan dan tanpa `requestId`, jadi body-nya `POST /api/pekarangan/ayam` `{"aksi": "makan"}`. Tombol nonaktif bila tidak ada telur segar atau `sisaMakan` 0. Teks klien: "Bisa makan {sisaMakan} telur lagi hari ini". Satu klik = 1 telur, +`harga.makan` Makan.
- `telur.segar[]` berisi batch `{qty, kulkas, busukAt}`. Klien menghitung total segar = Σ`qty`, isi kulkas = Σ`qty` dengan `kulkas` true, dan "Busuk {tanggal}" = `busukAt` terkecil.
- Worker (flag `makan_telur`, default OFF): jual tetap didahulukan (`jual_telur` kini default ON). Yang dimakan hanya telur yang tidak akan terjual sebelum busuk, dihitung per batch dengan kuota `sisaJual` hari ini + 12/hari. Bila Auto Jual Telur mati, hanya batch yang busuk dalam 24 jam. Telur dimakan bila Makan ≤ 100 − `harga.makan`, atau bila telur busuk dalam 6 jam dan Makan < 100.

## Bukti Belajar Pulau Seberang & Cepatkan Kursus (3 Desember 2026, statis + GET live)

Sumber: GET live dengan cookie akun desa `pulau-seberang` (rumah `G46-R02`, x 1059, y 83), artefak di `.local/belajar-20261203/`. Snapshot bundle `.local/all-chunks-20261203b/`. Belum ada POST live untuk aksi di bawah.

- `STUDY_FACILITIES_BY_VILLAGE` belum punya `pulau-seberang`, sehingga `study_status` selalu gagal dengan "Fasilitas belajar desa akun belum terverifikasi" dan Auto Belajar tidak pernah berjalan di desa itu.
- GET `/api/world/plots` (opsional `?desa={slug}`, sekitar 1,3 MB) mengembalikan `projects[]` **semua desa** dengan field `id`, `title`, `x`, `y`, `state`, `item`. Klien memilih perpustakaan `state DONE` dengan item tanpa sufiks `-tN` yang cocok, lalu mengambil yang **terdekat ke `me.home.x/y`** (bundle `13w2ouetkqx1i.js`). Worker kini memakai aturan yang sama sebagai fallback untuk desa yang belum dipetakan, disimpan di cache `study-facilities.json` per `desa:plotId`.
- Fasilitas terdekat yang terverifikasi (GET `/api/facilities/{id}` lolos validasi `study_status`): Perpustakaan desa 2 `759bf76a-3758-445d-9d92-7059ad96f9ca` (`perpustakaan-desa-t4`, `priceMilli 0`, `studySessions 2`, `studyTracks null`) dan Universitas bangsa `56ab20a0-5df6-4e2d-a5fb-c23dd9844ecc` (`priceMilli 4000`, `studySessions 2`). Kandidat lain di pulau: Perpustakaan desa `330379bb-…` (t5) dan Universitas Jaka Tarub `1081ba91-…`. `service.open` dan `nextAt` mengikuti jam buka; kuis menjawab `{"available": false, "reason": "belum"}` sebelum kunjungan.
- Kursus berjalan dibaca dari `me.skill.tracks[].pending` dengan field `level`, `readyAt`, `hours`, dan `rushMilli`. Cepatkan: POST `/api/skills` `{"action": "rush", "requestId": uuid, "track": id}`, tombol "⚡ Selesaikan ⭐N sekarang" dinonaktifkan klien bila `balanceMilli < rushMilli`. Statis, bundle `13w2ouetkqx1i.js`; belum ada POST live.

## Bukti Stres Kerja & Cuti (3 Desember 2026, statis + GET live)

Sumber: GET live `/api/game/me` akun #2 (artefak di `.local/belajar-20261203/`) dan bundle `.local/all-chunks-20261203b/13w2ouetkqx1i.js` (panel pekerjaan, `data-testid` `kerja-stres`, `cuti-sisa`, `cuti-ajukan`, `cuti-catatan`). Belum ada POST live.

- `me.job.stres` = `{"tingkat": "sedang", "label": "Stres sedang", "perJam": 0.5}` (live). Teks klien: "di jam kerja Rekreasi turun {perJam} lebih cepat tiap jam"; `perJam 0` = pekerjaan tidak menambah stres. Config statis: ringan 0 / sedang 0.5 / berat 1. Rekreasi < 10 memotong gaji 10% dan membuat Kesehatan turun 1,25×.
- `me.job.cuti` = `{"hariIni": false, "terjadwal": [], "untuk": "2026-12-04", "alasan": null, "sisa": 3, "maks": 3, "perHari": 30, "healingKali": 2}`, ditambah `me.job.cutiHariIni` (live). Tombol klien hanya muncul bila `untuk` terisi. Klien meminta klik dua kali dengan catatan "tanpa gaji dan tidak bisa dibatalkan", lalu mengirim POST `/api/jobs/cuti` `{"untuk": cuti.untuk}` tanpa `requestId` (statis).
- Worker: target Auto Rekreasi naik `round(perJam × 20)` poin (maks +30, batas 90%) hanya selama jam kerja kontrak (`job.jam`) dan bukan di hari cuti. Auto Kantor tidak absen, detak, atau mengikuti sesi bila `cutiHariIni`/`cuti.hariIni` aktif atau tanggal WIB hari ini ada di `terjadwal`; status disimpan `state: "Cuti"`. Endpoint web `POST /api/kerja/cuti` membaca ulang `/api/game/me` dan hanya mengirim satu kali bila tanggal sama dengan `cuti.untuk`, belum ada di `terjadwal`, dan `sisa > 0`. Penolakan 4xx dari game diteruskan dengan kategori `rejected`, tanpa retry.

## Bukti Lapangan Airsoft (30 November 2026, statis + GET live)

Sumber: temuan **statis** saja. `GET /airsoft` tanpa cookie/login (header dari `OjolHttpApi.browser_headers`) dijawab HTTP 307 ke `/`, tetapi badan respons memuat payload RSC segmen `airsoft` beserta daftar chunk `/_next/static/chunks/*`. Chunk publik itu diunduh tanpa autentikasi ke `.local/airsoft-chunks-20261130/`. Pengambilan statis ini tidak memanggil endpoint `/api`.

**Observasi live 30 November 2026** (sesi lain, mode baca saja dari tab `/airsoft` milik user lewat browser; tanpa klik, beli, atau main; GET saja; artefak di `.local/airsoft-20261130/`): halaman memuat `GET /api/time`, `GET /api/airsoft`, dan `GET /api/airsoft/hiasan`, semuanya HTTP 200. Chunk `41vz3nrt05-e7.js` dan `0-o_ktygygnmk.js` di tab live identik byte-per-byte dengan unduhan statis.

- Halaman `41vz3nrt05-e7.js` SHA256 `65bc4db905aaca955349ffb7793b93a4f6089e18cdb4305702325973e5e9f39f` (modul `328728`, ekspor `Airsoft`).
- Aturan `0-o_ktygygnmk.js` SHA256 `799f244d48318e1bdfe30804aa625d98283e0e0c79a0d689d89d8db3506cbdec` (modul `898886`, `id: "airsoft"`, `ruang: "lapangan-1"`).

Mekanik menurut config: laga tim Merah lawan Biru, maksimal 5 lawan 5, dari sudut pandang orang pertama. Kena satu peluru BB langsung OUT sampai ronde berikutnya. Ronde berlangsung `120` detik; tim yang lebih dulu menang `3` ronde menang laga (maksimal `7` ronde). Magasin berisi `30` peluru, jeda tembak `150` ms, isi ulang `2000` ms, dan jangkauan `60` m. Pemain yang diam `45` detik dinyatakan OUT. Tiket `5000` mili-koin berlaku `60` menit dan uangnya masuk kas desa. Pemenang **tidak mendapat koin**, hanya masuk papan juara mingguan. Server realtime menentukan apakah tembakan kena. Mode `latihan` gratis dan berjalan di client saja (8 papan sasaran, tanpa request). Hanya warga yang punya rumah (`bisaBeli`) yang boleh membeli tiket.

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/airsoft` | Data loket: `aktif`, `nama`, `di`, `bisaBeli`, `perTim`, `harga: {tiketMilli, menit}`, `tiket: {id, hangus} \| null`, `ruang: {st, ronde, skor[2], merah, biru, tunggu, mulaiMs, saya} \| null`, `papan[]: {n, mg, lg, kn, saya?}` (`mg` = jumlah menang, `lg` = jumlah laga, `kn` = jumlah kena), `hiasan: {senapan, rompi, kacamata}`, `serverTime`. Halaman memanggilnya setiap 8 detik selama tahap `loket`. | Statis `41vz3nrt05-e7.js`; GET live HTTP 200 pada 30 Nov 2026 (`tiket: null`, `harga.tiketMilli: 5000`, `menit: 60`, `perTim: 5`). Field `nama`, `di`, `perTim`, `mulaiMs`, `ruang.saya`, `lg`, dan `serverTime` hanya terlihat di respons live. |
| POST `/api/airsoft` `{"aksi": "tiket"}` | Membeli tiket (memotong koin) jika belum ada tiket aktif. Respons: `{id, hangus, lanjut}` (`lanjut` = tiket lama masih dipakai). | Statis; **tidak dipakai extension** |
| POST `/api/airsoft` `{"aksi": "token"}` | Mengembalikan `{url}` WebSocket laga realtime. Galat membawa `error.code` dan `error.habis` (tiket habis). Kode tutup WS: `4000` = dibuka di tab/HP lain, `4001` = lapangan ditutup. | Statis; **tidak dipakai extension** |
| GET `/api/airsoft/hiasan` | Daftar hiasan: `siap`, `qris`, `barang[]: {id, slot, nama, hargaRp, punya}` (7 barang), `pakai: {senapan, rompi, kacamata}`, `minor`, `sisaBulanIniRp`, `diApp`, `play` | Statis; GET live HTTP 200 pada 30 Nov 2026; tidak dipakai extension |
| POST `/api/airsoft/hiasan` `{slot, item}` | Memasang hiasan yang sudah dimiliki; respons `{pakai}` | Statis; tidak dipakai extension |
| POST `/api/airsoft/hiasan/bayar` `{item}` | Membuat tagihan QRIS dalam rupiah (pembayaran uang asli) | Statis; **dilarang dipakai otomasi** |

Pesan WebSocket keluar yang terlihat di client: `{t:"pi", c, r?}` (ping tiap 2 detik), `{t:"p", x, z, h, dg, jk}` (pose tiap `50` ms), `{t:"y", k}` (isyarat), dan `{t:"pindah"}` (pindah tim). Extension **tidak** membuka atau mengirim apa pun lewat WebSocket ini.

`data-testid` UI: `airsoft` (root, atribut `data-tahap` loket/laga/latihan, `data-st`, `data-fase`), `airsoft-tiket`, `airsoft-keadaan`, `airsoft-masuk`, `airsoft-latihan`, `airsoft-papan`, `airsoft-tunggu`, `airsoft-hitung`, `airsoft-menunggu`, `airsoft-skor` / `airsoft-skor-{0,1}` (div tim memakai `data-tim` dan `data-saya`), `airsoft-waktu`, `airsoft-peluru` (`data-tipis` jika peluru ≤5, `data-isi` saat mengisi ulang), `airsoft-sinyal`, `airsoft-akhir`, `airsoft-menonton`, `airsoft-latihan-skor`, `airsoft-latihan-selesai`, `airsoft-kabar`, `airsoft-ke-loket`, dan `airsoft-rak*` (rak hiasan).

## Bukti Berburu Dua Hutan & Transportasi Pulau (5 Desember 2026, statis)

**Status bukti: temuan statis dari snapshot `.local/all-chunks-20261203b/`. Belum ada POST live; dipakai extension (Berburu, pemberitahuan workspace) hanya setelah pengguna mengklik tiket.**

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/berburu?hutan={buru-curug\|buru-seberang}` | Selain `tas`/`hariIni`: `perHari`, `kuota` = sisa per satwa **di hutan ini hari ini, bersama untuk semua warga** (`babi-hutan`, `celeng`; teks game "Babi hutan di hutan ini sisa N"; config `kuota_hutan`: babi 5, celeng 2 per hari per hutan untuk semua warga — bukan tangkapan akun ini), `diTempat` (false = hutan di pulau lain, "Naik kapal atau pesawat ke sana dulu"), `sesi`, `senapan`, `bisaBeli`, `harga.jual`. Halaman: `/berburu?hutan={id}`. | Statis, `3wjg3bemos-la.js` (pondok), `0mt6lw3ontny7.js` (config hutan: `buru-curug` desa kampung-sebelah, `buru-seberang` desa pulau-seberang). |
| GET `/api/kapal`, GET `/api/pesawat` | Jadwal/tarif: `tarif` (koin), `kades` (tiket 0 untuk Kades). | Statis, `13w2ouetkqx1i.js` (`aG`). |
| POST `/api/kapal`, POST `/api/pesawat` | Beli tiket & berangkat: `{"from": stopId, "to": stopId, "rid": uuid}` → `{until, …}`. Stop kapal: `pantai` (Dermaga Pantai Sebelah) ↔ `pulau-seberang`; stop pesawat: `sebelah` (Bandara Kampung Sebelah) ↔ `pulau-seberang`. Tarif config 2 / 5 koin, `durasi_detik` 30. Client mensyaratkan punya rumah. | Statis, `13w2ouetkqx1i.js` (`cd`), `2vgzsn_f0d-qc.js` (definisi jalur & stop). |

**Pulang & penanda lokasi peta (statis, snapshot `.local/all-chunks-20261204/` `41v1a--ekilbh.js`, 5 Des 2026; belum diuji live):** tombol "Pulang" aktivitas (mis. `diving-pulang`) hanya tautan ke `/kampung`. Peta memulihkan tempat pemain dari `localStorage["ks-here"]` = `{plot, t, until, kend?}`; dipakai hanya bila `plot === me.home.plotId` (GET `/api/game/me`), `t.door` ada, dan `until` angka (ms). Bila `until` masih lewat dari sekarang, desa peta dan posisi diambil dari `t.door`. Tanpa penanda itu peta memakai rumah, lalu `POST /api/posisi {rumah: true}` (atau `{x, y}` bila di luar rumah), jadi pemain efektif langsung pulang. Setelah tiket game tiba, client menulis `t` = target halte (`place: "pelabuhan:pulau-seberang"` / `bandara:…`, `group: "jalan"`, `door` = `stop`, `open: {kind: "jalan", id: place}`) dengan `until` dari respons POST tiket. Pelabuhan kapal Pulau Seberang: `{x: 1120, y: 122}` (config peta-terpisah); bandara pulau dihitung runtime. Extension (opsi **Stay on Pulau Seberang**) menulis penanda pelabuhan yang sama saat tiba, `until` = sekarang + 6 jam.

## Bukti Endpoint Snapshot 30 November 2026 (Berburu, Mancing, Chat/Teman, Selfie & App/Billing)

**Status bukti: temuan statis dari chunk snapshot 30 November 2026 (`.local/berburu-chunks-20261130/`, `.local/new-chunks-20261130/`, `.local/airsoft-chunks-20261130/`), belum ada probe live khusus untuk daftar di bawah.**

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/berburu?hutan={id}` | Status pondok berburu: `tas`, `hariIni`, dll. | Statis, `3wjg3bemos-la.js` (`.local/berburu-chunks-20261130/`). |
| POST `/api/berburu` | Aksi berburu: `{"aksi": "izin", "hutan"}` (mulai/lanjut izin, mengembalikan `{id, hangus, tembakan, lanjut}`), `{"aksi": "lapor", "id", "tembakan", "keluar"}` (sinkron peluru/keluar, juga via `keepalive` saat `pagehide`), `{"aksi": "ambil", "id", "satwa", "jenis", "zona", "jarak", "tembakan", "hari"}` (ambil buruan), `{"aksi": "seruduk", "id"}` (terkena seruduk satwa, mengembalikan `{luka, lukaMaks, rawat}`). | Statis, `3wjg3bemos-la.js` (`.local/berburu-chunks-20261130/`). |
| GET `/api/pancing/obrolan?tempat={tempat}` | Ambil pesan obrolan di area mancing (`tempat` default `"laut"`), polling tiap 3–6 detik saat aktif. | Statis, `2vnqmyf49gqoa.js` (`.local/new-chunks-20261130/`). |
| POST `/api/pancing/obrolan` | Kirim pesan obrolan mancing: `{"isi", "replyTo", "tempat"}` atau pamer tangkapan `{"pamer": true}`. | Statis, `2vnqmyf49gqoa.js` (`.local/new-chunks-20261130/`). |
| GET `/api/pancing/suara` | Ambil `{url, bisu[]}` untuk obrolan suara WebSocket di mancing. | Statis, `2vnqmyf49gqoa.js` (`.local/new-chunks-20261130/`). |
| POST `/api/pancing/suara` | Kontrol obrolan suara: `{"aksi": "bisu", "h", "bisu": bool}` atau `{"aksi": "lapor", "h", "alasan", "bukti": base64}`. | Statis, `2vnqmyf49gqoa.js` (`.local/new-chunks-20261130/`). |
| POST `/api/pancing/kapal/bayar` | Pembayaran kapal/peralatan pancing (pembayaran uang asli; **dilarang dipakai otomasi**). | Statis, `2vnqmyf49gqoa.js` (`.local/new-chunks-20261130/`). |
| POST `/api/rooms/report/{id}` | Laporkan pesan warga di ruang obrolan: `{"reason"}`. | Statis, `2vnqmyf49gqoa.js` (`.local/new-chunks-20261130/`). |
| GET `/api/selfie?spot={spot}` | Cek kuota & dimensi selfie (`{today, perDay, image: {w, h}}`). | Statis, `2vnqmyf49gqoa.js` (`.local/new-chunks-20261130/`). |
| POST `/api/selfie` | Simpan foto selfie: `{"spot", "ids", "image", "phase", "rain", "golden"}` → `{members, skipped}`. | Statis, `1-gun585orrgo.js` (`.local/new-chunks-20261130/`). |
| GET `/api/teman/pesan?pesan={id}` | Cek status pertemanan pengirim pesan (`{teman: {canAdd, state}}`). | Statis, `23lca_yiq7lwd.js` (`.local/new-chunks-20261130/`). |
| POST `/api/teman/pesan` | Tambah teman dari pesan obrolan: `{"pesan": id}` → `{state}`. | Statis, `23lca_yiq7lwd.js` (`.local/new-chunks-20261130/`). |
| POST `/api/chat/ubah` | Ubah/hapus pesan chat: `{"jenis", "pesan", "aksi", "teks"}`. | Statis, `23lca_yiq7lwd.js` (`.local/new-chunks-20261130/`). |
| GET/POST `/api/chat/suara/pengaturan` | Baca atau ubah pengaturan pesan suara chat. | Statis, `23lca_yiq7lwd.js` (`.local/new-chunks-20261130/`). |
| GET `/api/chat/suara/{id}` | Streaming audio pesan suara (dipakai sebagai `src` elemen `Audio`). | Statis, `23lca_yiq7lwd.js` (`.local/new-chunks-20261130/`). |
| POST `/api/intent` | Catat intent login/aplikasi (`{"intent": ...}`) sebelum alur login Apple/Google di aplikasi. | Statis, `0etk3v2jhspi8.js` (`.local/new-chunks-20261130/`). |
| POST `/api/client-error` | Pelaporan error client otomatis (`sendBeacon` / `fetch` `keepalive`). | Statis, `0bazlo-d78dsy.js`, `23lca_yiq7lwd.js`, `0-o_ktygygnmk.js`. |
| POST `/api/topups/play`, `/api/warga-plus/play`, `/api/play/barang`, `/api/cari-bayu/play` | Alur pembelian in-app / langganan Play Store & App Store (`{"aksi": "mulai" \| "klaim", ...}`; **dilarang dipakai otomasi**). | Statis, `23lca_yiq7lwd.js` & `0-o_ktygygnmk.js`. |

## Bukti TPU & Pusaka Mbah Rukmi (3 Desember 2026, statis)

Sumber: bundle live diambil 3 Desember 2026 dengan header browser `OjolHttpApi` ke `.local/tpu-live-20261203/` (diabaikan Git). Semua temuan di bawah **statis** (dibaca dari kode client), belum diverifikasi lewat request live.

| Endpoint | Pemakaian | Bukti |
|---|---|---|
| GET `/api/tpu` | Info pemakaman; `sesi.realtime.url` dipakai scene untuk presence warga lain. | Statis `3vnvj5vtantkf.js`, `13w2ouetkqx1i.js` |
| POST `/api/tpu` `{"aksi":"masuk"}` | Membuka sesi; scene memulai daftar benda yang sudah digeledah dari `pusaka.sudah` (array id) dan jeda dari `pusaka.jedaSampai`. | Statis `3vnvj5vtantkf.js` (`useState(() => t.pusaka?.sudah ?? [])`) |
| POST `/api/tpu` `{"aksi":"cari","tempat":"<id benda>"}` | Geledah satu benda. Respons: `sudah` (daftar resmi terbaru, juga dibaca dari respons error), `jedaSampai`, `dapat`, `pusaka`, `temuan`. | Statis `3vnvj5vtantkf.js` |
| POST `/api/tpu` `{"aksi":"keluar","id":"<sesi>"}` | Keluar pemakaman. | Statis `3vnvj5vtantkf.js` |
| POST `/api/tpu` `{"aksi":"jual","id":"<pusaka>"}` | Jual pusaka ke kas desa. | Statis `13w2ouetkqx1i.js` |

Aturan client terkait (statis): tombol Geledah / tulisan "Sudah digeledah. Masih N benda lain." berlaku untuk benda **terdekat** dengan jarak ke kotak <= `pusaka.jarak_geledah` (1.1 m), tanpa cek tembok (`13w2ouetkqx1i.js` modul `265409` fungsi `w`); N = 12 − panjang `sudah`. Peta dan tabrakan scene dibangun modul `437156` (`2vgzsn_f0d-qc.js`) dari config `348361`. Extension tidak mengirim maupun mengamati request `/api/tpu`: semua status (daftar `sudah`, `jedaSampai`, jam server, benda terdekat, hasil geledah) dibaca dari state React `JelajahTpu`, yang sudah memuat hasil respons ini (`K(a.sudah)`, `G(jedaSampai)`).

## Endpoint baru yang belum dipakai worker (bundle 5 Desember 2026)

Ditemukan statis di bundle `41v1a--ekilbh.js` (snapshot `.local/all-chunks-20261204`, dibandingkan dengan `.local/all-chunks-20261203b`). GET bertanda "live" diverifikasi dengan sesi pemilik akun pada 5 Desember 2026 WIB; POST belum pernah dipanggil.

| Endpoint | Isi | Bukti |
|---|---|---|
| GET `/api/pendakian` | Basecamp Gunung Sebelah: `tiketMilli` (5000), `rombonganMaks` (5), `jalur[]` (`teh`/`pinus`/`punggungan`, `menit`, `panjangM`), `sewa[]`, `milik`, aturan `menginap`, `sesi`, `rombongan` | Statis + GET live |
| POST `/api/pendakian` | `{"aksi":"masuk","jalur","rombongan":"sendiri"|kode,"menginap","tenda":"sewa"|...|null,"sewa":[id...]}` | Statis |
| GET/POST `/api/pendakian/barang` | Toko basecamp; POST `{"item"}` membeli barang berharga koin (`hargaMilli`), barang `hargaRp` lewat QRIS `/api/pendakian/barang/bayar` | Statis + GET live |
| GET `/api/komplek`, POST `/api/komplek/bayar`, POST `/api/komplek/pilih` | Komplek Sultan: kavling 2x2 dibayar rupiah (`hargaRp` 100000, QRIS), lalu `{"unit"}` dipilih | Statis + GET live (`/api/komplek`) |
| POST `/api/houses/bongkar` | `{"plotId","requestId"}` memisah rumah lebar menjadi rumah 1 kavling + tanah kosong (25 koin) | Statis |
| GET `/api/chat/rw` | Obrolan RW (ketua, anggota, pesan) | Statis |

## Bukti Manajemen Usaha, Pemasok & Bahan Baku (#359, #388, #392 — 5 Desember 2026, statis)

Sumber: bundle client `41v1a--ekilbh.js` dan `3hk6r8c0vunqp.js` (diunduh ke `.local/usaha-chunks-20261205/` dengan `OjolHttpApi.browser_headers`, tanpa cookie). Seluruh temuan di bawah **statis** dari kode client.

| Endpoint | Pemakaian & Bentuk Data | Bukti |
|---|---|---|
| GET `/api/businesses/semua` | Daftar usaha milik akun (`min_usaha: 2`): `usaha[]` (`id`, `plang`, `jenis`, `status`, `plotId`, `x`, `y`, `tahap`, `kasMilli`, `kas7 {masukMilli, keluarMilli}`, `bahan {habis, cukupHari, isiMilli}`), `total` (`kasMilli`, `bisaDipungutMilli`, `perluBahan`, `isiBahanMilli`, `belumTahapMaks`), `tahapMaks` (4), `bahanHari`, `sekaligus` (Warga Plus), `rekap`. | Statis `41v1a--ekilbh.js` |
| POST `/api/businesses/semua/restok` | Restok sekaligus (Warga Plus): `{"requestId": uuid}` → `{jumlah, totalMilli, ...}`. | Statis `41v1a--ekilbh.js` |
| POST `/api/businesses/semua/pungut` | Pungut kas sekaligus (Warga Plus): `{"requestId": uuid}` → `{jumlah, totalMilli, ...}`. | Statis `41v1a--ekilbh.js` |
| GET `/api/game/me?biz={businessId}` | Memuat `me.businesses[]` (`id`, `name`, `catalogId`, `visual`), `me.catalog.business[]`, `me.catalog.house[]`, `me.speedup` (`{minMilli, milliPerHour}`), dan `me.business` (`withdrawableMilli`, `visual`, `upgrading {id, catalogId, finishAt}`, `buildingId`, `openAt`) untuk usaha terpilih (`me.businesses[]` sendiri tidak membawa `upgrading`). | Statis `41v1a--ekilbh.js` |
| POST `/api/businesses/{id}/upgrade` | Naik tahap usaha: `{"catalogId": "<base>-t<1..4>", "requestId": uuid}`. Usaha `toko-pancing` dan `spbu-pertamina` tidak punya tier upgrade. | Statis `41v1a--ekilbh.js`, `3hk6r8c0vunqp.js` |
| POST `/api/speedup` | Mempercepat pembangunan atau upgrade usaha: `{"kind": "building", "id": upgrading.id \| buildingId, "requestId": uuid}`. Biaya `max(speedup.minMilli, ceil(remainingHours) * speedup.milliPerHour)`. | Statis `41v1a--ekilbh.js` |
| POST `/api/businesses/{id}/withdraw` | Pungut kas usaha: `{"amountMilli": int, "requestId": uuid}` (`amountMilli` diambil dari `withdrawableMilli`). | Statis `41v1a--ekilbh.js` |
| GET `/api/businesses/{id}/bahan` | Produsen & pembeli bahan baku: `aktif`, `peran` (`"produsen" \| "pembeli"`), `maksHari`, `jangkauan`, `bagianBps`, `grosir {harga_bps}`, `penawaran {aktif, minBps, maksBps, gantiJam, ongkosJauhBps}`, `gudang[]` (`bahan`, `nama`, `stokMilli`, `maksMilli`, `produksiMilli`, `hargaBps`, `ubahHargaAt`, `pelanggan`), `bahan[]` (`bahan`, `nama`, `hari`, `bisaDipasok`, `jumlahPenawaran`, `terdekat`, `langganan {id, plang, ada, hargaBps}`, `penawaran[] {id, plang, jarak, hargaBps, ongkosBps, efektifBps, stokMilli, stokHari}`), `terimaTelur`, `pilihan[] {hari, totalMilli, wargaMilli}`. | Statis `41v1a--ekilbh.js` |
| POST `/api/businesses/{id}/bahan` | Aksi bahan baku: atur harga produsen `{"bahan", "hargaBps"}` (`8000..13000` kelipatan `500`, cooldown `gantiJam` = 24 jam); pilih pemasok langganan `{"bahan", "pemasokId": id \| null}` (`null` = otomatis termurah); isi stok `{"hari", "requestId"}`; toggle telur `{"terimaTelur": bool}`. | Statis `41v1a--ekilbh.js` |
| GET `/api/shops/{id}` (`toko-pancing`) | Jenis usaha baru #392 (`toko-pancing`, kavling `tepi-air`): mengembalikan `pancing {tempat, bagianBps}`. | Statis `41v1a--ekilbh.js`, `3hk6r8c0vunqp.js` |
