# Desain Manajemen Usaha — Kampung Pocket Lite (Extension)

Tanggal: 2026-12-05  
Status: Diimplementasikan (`feat/usaha-management`, terverifikasi)

## 1. Latar Belakang & Tujuan

Pemain dengan 30+ usaha di KampungSebelah menghadapi tiga hambatan utama di antarmuka bawaan game (termasuk setelah update #359, #388, dan #392):
1. **Memantau & menaikkan tahap usaha**: sulit menyaring usaha yang belum mencapai tahap maksimal (`tahap < 4`), melompat ke lokasinya di peta 3D, dan langsung melakukan upgrade dengan kejelasan biaya/durasi.
2. **Ekspansi jenis usaha**: sulit memetakan jenis usaha apa saja dari katalog game (`Toko & jasa` vs `Penghasil bahan`) yang belum dimiliki akun, beserta syarat keahlian, ukuran kavling, dan modal yang dibutuhkan.
3. **Manajemen bahan baku & pemasok (#359)**: dengan puluhan usaha, mengatur persentase harga jual produsen (80%–130%) satu per satu serta memastikan usaha pembeli (makanan/toko) berlangganan ke usaha penghasil bahan milik sendiri memakan terlalu banyak klik.

**Tujuan:** Menghadirkan modul **Usaha** di dalam Workspace extension **Kampung Pocket Lite** yang aman (*same-origin*, tanpa risiko WAF `SCRIPT`), jelas untuk skala 30+ usaha, hemat klik, dan patuh pada seluruh aturan arsitektur, desain, aksesibilitas, dan `antislop` (`during` mode).

### Non-Goals & Anti-Goals
- **Bukan otomasi latar 24 jam**: tidak ada polling periodik di background atau worker server. Semua pembacaan dan aksi dipicu secara eksplisit oleh pengguna saat tab `/kampung` terbuka.
- **Tidak memicu rate-limit/WAF**: tidak menembak 30+ request `GET /api/businesses/{id}/bahan` secara serentak tanpa batas; pemindaian detail bahan/pemasok memakai antrean terkendali (maksimal 3 paralel dengan jeda singkat) dan cache sesi.
- **Tidak melakukan pembelian/upgrade/perubahan harga tanpa niat jelas**: aksi yang memotong koin (`Upgrade`, `Restok`, `Set all prices`) membutuhkan konfirmasi aman (`armedConfirm`) atau klik eksplisit yang menampilkan nominal koin/persentase dengan jujur.

---

## 2. Keputusan Arsitektur & Pendekatan

### Mengapa Extension, bukan Website (`ojol.jnck.pl`)?
- **Keamanan**: Extension berjalan *same-origin* di dalam tab `kampungsebelah.com` menggunakan Chrome asli, cookie sesi asli, dan IP pengguna—menghindari penolakan WAF `SCRIPT` maupun ketergantungan Sync Cookie.
- **Kontrol peta langsung**: Website eksternal tidak bisa menggerakkan kamera kanvas 3D `/kampung`. Extension dapat mengakses instance peta via `game-bridge` (React fiber) untuk fitur **Go to location** dan **Find empty plot**.

### Permukaan UI di Extension (yang dipilih vs alternatif)
| Opsi | Kelebihan | Kekurangan | Keputusan |
|---|---|---|---|
| **A. Di dalam Workspace (`Activities → Usaha`) + toggle perlebar panel (`380px` ↔ `560px`)** | Menyatu dengan Pocket Lite; peta 3D tetap terlihat langsung saat klik *Go to location*; tidak butuh tab baru; ruang lega saat mode lebar aktif | Perlu mekanisme lebar panel opsional di Workspace shell & `dock.ts` | **Dipilih** |
| B. Tab penuh `usaha.html` (`chrome-extension://`) | Sangat luas untuk tabel multi-kolom | Harus pindah tab untuk lihat peta; `chrome.runtime.getURL` dilarang tes arsitektur saat ini | Ditolak |
| C. Murni `380px` tanpa opsi perlebar | Nol perubahan di `dock.ts` | Terlalu sempit untuk matriks 30+ produsen & pembeli bahan baku | Ditolak |

---

## 3. Kontrak API Game Terverifikasi

Sumber: inspeksi statis bundle client `41v1a--ekilbh.js` (5 Desember 2026, diunduh dengan `OjolHttpApi.browser_headers` ke `.local/usaha-chunks-20261205/`). **Inventaris `docs/http-endpoints.md` wajib diperbarui sebelum/bersamaan implementasi.**

1. **`GET /api/businesses/semua`**
   - `usaha[]`: `{id, plang, jenis, status, plotId, x, y, tahap, kasMilli, kas7: {masukMilli, keluarMilli}, bahan: {habis, cukupHari, isiMilli} | null}`
   - `total`: `{kasMilli, bisaDipungutMilli, perluBahan, isiBahanMilli, belumTahapMaks}`
   - `tahapMaks` (bawaan `4`), `bahanHari`, `sekaligus` (`boolean`, fitur Warga Plus), `rekap`
2. **`GET /api/game/me`** (dan **`GET /api/game/me?biz={id}`** untuk detail satu usaha)
   - `balanceMilli`, `speedup: {minMilli, milliPerHour}`, `home`, `skill.tracks[]` (`{id, name, level}`)
   - `businesses[]`: ringkasan usaha milik akun (`{id, name, catalogId, visual}`, tidak membawa `upgrading`)
   - `business`: objek detail usaha terpilih (`id`, `visual`, `upgrading: {id, catalogId, finishAt} | null`, `buildingId`, `openAt`, `withdrawableMilli`) — digabung ke daftar saat muat awal dan dicek ulang via `?biz={id}` saat membuka detail `Upgrade` atau `Collect`.
   - `catalog.business[]`: jenis usaha aktif `{id, price_milli, build_hours, employee_slots, ...}`
   - `catalog.house[]`: mencakup item tier upgrade (`{id, price_milli, ...}` seperti `<base>-t1`..`<base>-t4`)
3. **`POST /api/businesses/{id}/upgrade`** & **`POST /api/speedup`**
   - Upgrade: `{"catalogId": "<base>-t<nextLevel>", "requestId": "<uuid>"}`
   - Speed up (Percepat pembangunan/upgrade): `POST /api/speedup` `{"kind": "building", "id": upgrading.id | buildingId, "requestId": "<uuid>"}` dengan biaya `max(speedup.minMilli, ceil(remainingHours) * speedup.milliPerHour)`.
4. **`POST /api/businesses/semua/restok`** & **`POST /api/businesses/semua/pungut`** (khusus `sekaligus === true`)
   - Body: `{"requestId": "<uuid>"}`
5. **`POST /api/businesses/{id}/withdraw`** (pungut kas satu usaha bila tidak memakai `semua/pungut`)
   - Body: `{"amountMilli": int, "requestId": "<uuid>"}` (wajib menyertakan `amountMilli`, bukan `requestId` saja).
   - Nilai `withdrawableMilli` tidak tersedia di `/api/businesses/semua`; diambil dari `GET /api/game/me?biz={id}` (`business.withdrawableMilli`) saat pengguna mengklik `Collect` pada baris usaha sebelum konfirmasi `armedConfirm`.
   - **Fallback `< 2` usaha (`kelola_semua_usaha.min_usaha: 2`)**: apabila akun memiliki 0 atau 1 usaha atau `GET /api/businesses/semua` gagal/ditolak karena batas minimal tersebut, tab `Businesses` membaca daftar dari `GET /api/game/me` (`me.businesses[]`: `id`, `name`, `catalogId`, `visual`, `upgrading`) tanpa metrik kas/bahan 7 hari, alih-alih menampilkan error.
6. **`GET /api/businesses/{id}/bahan`**
   - `aktif`, `peran` (`"produsen" | "pembeli" | ...`), `maksHari`, `jangkauan`, `bagianBps`, `grosir: {harga_bps}`
   - `penawaran: {aktif, minBps, maksBps, gantiJam, ongkosJauhBps}`
   - `gudang[]` (untuk produsen / penghasil bahan): `{bahan, nama, stokMilli, maksMilli, produksiMilli, hargaBps, ubahHargaAt, pelanggan}`
   - `bahan[]` (untuk pembeli bahan): `{bahan, nama, icon, hari, bisaDipasok, jumlahPenawaran, terdekat, langganan: {id, plang, ada, hargaBps} | null, penawaran: [{id, plang, jarak, hargaBps, ongkosBps, efektifBps, stokMilli, stokHari}]}`
   - `pilihan[]`: `{hari, totalMilli, wargaMilli}`
7. **`POST /api/businesses/{id}/bahan`**
   - Atur harga jual produsen (`8000..13000` bps, langkah `500`, cooldown `gantiJam` = 24 jam): `{"bahan": str, "hargaBps": int}`
   - Pilih pemasok langganan pembeli: `{"bahan": str, "pemasokId": str | null}` (`null` = kembali otomatis termurah)
   - Isi stok bahan usaha: `{"hari": int, "requestId": str}`
8. **Katalog statis pendukung di bundle game** (`41v1a--ekilbh.js` / modul katalog item):
   - Jika data harga/durasi tier upgrade (`<base>-tN`) atau pengelompokan `Toko & jasa` vs `Penghasil bahan`, `footprint` kavling, syarat skill, dan estimasi hasil/hari tidak seluruhnya ada di `GET /api/game/me`, modul murni `features/usaha/catalog.ts` menyimpan tabel metadata statis tersebut (diverifikasi dari bundle client; biaya & ketersediaan tetap diprioritaskan dari `me.catalog.house` / `me.catalog.business` bila tersedia).

---

## 4. Rancangan UI & Alur Pengguna

Mengikuti **Kampung Pocket Lite Design System** (`DESIGN-SYSTEM.md`, `CONTENT-GUIDELINES.md`, `UX-GUIDELINES.md`) + **antislop (`during`)**:
- **Bahasa**: English-first + istilah game asli (*Usaha*, *Tahap*, *Bahan baku*, *Pemasok*, *Warga Plus*), sentence case, tanpa emoji dekoratif, seluruh ikon memakai `icon(id)` dari `ICON_MAP`.
- **Token & Tema**: hanya memakai `--kp-*` dari `public/hud.css` (otomatis mendukung tema Light & Dark), tanpa warna literal baru, tanpa style inline dekoratif, font ≥ 11 px, target sentuh nyaman.
- **Tiga State UI Wajib (`antislop` R-27) + Aksesibilitas (`antislop` R-32)**:
  - *Loading*: status memuat jelas (`aria-busy`, progres scan mis. `Scanning bahan baku 8/32…`).
  - *Empty*: pesan jujur + aksi berguna saat akun belum punya usaha, semua usaha sudah Tahap 4, semua jenis usaha sudah dimiliki, atau tidak ada produsen/pembeli bahan.
  - *Error / Signed out*: memetakan HTTP 401/403 ke pesan `MESSAGE.signedOut` dengan tombol `Refresh`; error API lain tampil di callout tanpa menghapus data lama yang masih berguna.
  - *Keyboard*: sub-tab memakai `bindTabKeyboard` (`shared/tabs.ts`), fokus ring jelas, tombol konfirmasi `armedConfirm` dapat dioperasikan via Enter/Space.

### Struktur Panel `Activities → Usaha`

1. **Header & Ringkasan Atas**
   - Judul `Usaha`, tombol toggle lebar (`Compact` 380px ↔ `Wide` 560px, di-clamp agar aman di layar sempit), dan tombol `Refresh`.
   - Ringkasan 3 angka ringkas (`.ks-hud__stats`, mono `tabular-nums`): total usaha, total kas usaha / siap pungut, jumlah usaha `Below Tahap 4`.
   - Bila `sekaligus === true` (Warga Plus) dan ada aksi tersedia: tombol `Collect all` (`pungut`) dan `Restock all` (`restok`) langsung dengan pratinjau nominal koin (keduanya memakai `armedConfirm` atau konfirmasi jelas bila bernilai besar).
   - **Tiga sub-tab** (`shared/tabs.ts`): **`Businesses`** | **`Expand`** | **`Suppliers`**.

2. **Sub-tab 1: `Businesses` (Kelola 30+ Usaha, Tahap < 4, Ke Lokasi, Upgrade)**
   - **Kontrol Pencarian & Filter**:
     - Input cari cepat (nama plang / jenis usaha / plotId).
     - Chip filter (`role="group"`): `All` | `Below Tahap 4` (menampilkan jumlah, mis. `Below Tahap 4 (12)`) | `Needs stock`.
     - Urutan (`sort`): `Lowest Tahap`, `Lowest stock`, `Highest cash`, `Name`.
   - **Baris Usaha** (desain padat & terstruktur, bukan kartu seragam berlebihan):
     - Baris utama: nama plang (`t.plang`), sub-info (`jenis · plotId · status · Tahap X/4`), metrik kas (`kas · 7d net`) & bahan (`cukupHari` dengan tone ok/warn/stop + teks, bukan warna saja).
     - Penanda jelas bila usaha sedang dibangun/upgrade: banner amber **`Upgrading -> Tahap N · finishes ... WIB`** (dari `me.business.upgrading` / hasil cek live `GET /api/game/me?biz={id}`) agar tidak tertukar dengan usaha yang belum di-upgrade.
     - Aksi per baris:
       - **`Go to location`**: mengirim perintah ke `game-bridge` untuk memindahkan kamera peta 3D ke `{x, y}` dan memilih `plotId` (termasuk pindah desa bila `onSelect` game tersedia).
       - **`Speed up`** (muncul menggantikan `Upgrade` bila sedang upgrade/dibangun): membuka panel **`Upgrade in progress · Tahap N · Finishes ... WIB`** dengan tombol `armedConfirm` **`Speed up · Percepat (N koin)`** → **`POST /api/speedup`**.
       - **`Upgrade`** (muncul bila `tahap < tahapMaks` dan belum diketahui sedang upgrade): klik pertama memverifikasi status live via `GET /api/game/me?biz={id}` (`Checking...`) agar tidak keliru menawarkan upgrade bila ternyata sedang dibangun di latar; jika memang siap, tampilkan **`Ready to upgrade · Tahap X+1`** + tombol `armedConfirm` **`Start upgrade to Tahap X+1 (N koin)`** → **`POST /api/businesses/{id}/upgrade`**.
       - **`Collect`** (opsional bila `kasMilli > 0`): klik pertama mengambil `withdrawableMilli` dari `GET /api/game/me?biz={id}` (bila `<= 0` tampilkan pesan jujur bahwa belum ada kas yang bisa dipungut), lalu mempersenjatai `armedConfirm` (`Confirm collect N koin`) untuk mengirim `POST /api/businesses/{id}/withdraw` dengan `{amountMilli, requestId}`.

3. **Sub-tab 2: `Expand` (Jenis Usaha yang Belum Dimiliki)**
   - Mencocokkan `me.businesses[].catalogId` terhadap `me.catalog.business[]`.
   - **Filter**:
     - `Not owned` (aktif bawaan) vs `All types` (menampilkan jumlah dimiliki `0x`, `1x`, `2x`).
     - Kelompok: `Shops & services` (`jasa`) vs `Producers` (`bahan`).
   - **Tiap baris jenis usaha**:
     - Nama jenis usaha (mis. `Toko pancing`, `Kebun sayur`), badge jumlah dimiliki (`0x` / `Nx`).
     - Detail penting: perkiraan total modal (bangunan + tanah), waktu bangun (`build_hours`), jumlah kavling (`1 kavling` / `2 kavling` / `Kavling besar`), syarat keahlian (`⭐N` beserta status apakah level user sudah memenuhi), catatan khusus lokasi (mis. *Pantai / Danau* untuk `toko-pancing` atau *Dermaga* untuk `kapal-nelayan`), dan untuk produsen: bahan hasil + nilai produksi/hari.
     - Tombol **`Find empty plot`**: memanggil `game-bridge` untuk memicu pemilihan kavling usaha kosong cocok terdekat (`onPickBusiness(catalogId)` bila tersedia di React fiber, atau mencari plot usaha kosong `k === "U" && s === "A"` dari `/api/world/plots` dan menggeser peta via `centerOn`).

4. **Sub-tab 3: `Suppliers` (Pemasok & Bahan Baku #359)**
   - Karena detail bahan berada di `GET /api/businesses/{id}/bahan` per usaha:
     - Saat tab `Suppliers` dibuka (atau saat user menekan `Scan suppliers`), modul memindai usaha secara bertahap (maks 3 concurrent + jeda 120 ms antar batch) dengan progress bar/teks (`Loaded 14/34 businesses…`) dan menyimpan cache sesi sementara (terhindar dari spam API tiap ganti sub-tab).
   - **Bagian A: `My producers` (Usaha Penghasil Bahan)**
     - Menampilkan setiap produsen yang memiliki `gudang[]`: nama usaha, bahan yang diproduksi, stok gudang (`stokMilli / maksMilli`), laju produksi/hari, jumlah pelanggan (`pelanggan`), dan harga saat ini (`80%–130%` atau status cooldown `Next change ... WIB`).
     - **Kontrol harga per item**: dropdown/select `80%`–`130%` (kelipatan 5%) + tombol `Save` (nonaktif bila sedang cooldown atau nilai sama).
     - **Aksi cepat massal**: pilih preset target (mis. `80%` .. `130%`) + tombol `armedConfirm` **`Apply to all ready producers (N)`** yang hanya mengirim `POST` untuk produsen yang tidak cooldown dan harganya berbeda, berjalan berurutan dengan laporan hasil (`Updated X, skipped Y on cooldown`).
   - **Bagian B: `My buyers` (Usaha Pembeli Bahan & Langganan Sendiri)**
     - Menampilkan daftar usaha yang membutuhkan bahan baku (`peran !== "produsen"` & `bahan.length > 0`).
     - Ringkasan atas: berapa slot bahan yang **bisa memakai pemasok milik sendiri tetapi belum dipilih** (`N slots can switch to own supplier`).
     - **Aksi cepat global & per usaha**: **`Use own suppliers`** (`armedConfirm` bila mengubah banyak slot sekaligus) — untuk tiap bahan yang di `penawaran[]`-nya terdapat `id` milik akun sendiri (`myBusinessIds`), memilih pemasok milik sendiri dengan prioritas: **(1) yang memiliki stok (`stokMilli > 0`) lebih dulu**, lalu **(2) `efektifBps` terendah**, **(3) `jarak` terdekat**, **(4) `stokMilli` terbanyak**; bila semua pemasok milik sendiri untuk bahan tersebut sedang `stokMilli === 0`, tetap memilih yang `efektifBps` terendah / `jarak` terdekat (sehingga status langganan siap untuk produksi `00.00 WIB` berikutnya dan tidak dihitung ulang sebagai masalah). Setelah terpilih, mengirim `POST /api/businesses/{id}/bahan` `{"bahan", "pemasokId"}` secara berurutan.
     - **Kontrol manual per bahan** (accordion/daftar per usaha):
       - Menampilkan bahan, sisa hari stok, langganan aktif saat ini (dengan penanda **`Own`** bila ID langganan termasuk usaha milik sendiri, atau **`Auto cheapest`**, atau **`City wholesale`**).
       - Daftar `penawaran[]` menampilkan seluruh kandidat dengan penanda **`Own`** di paling atas atau mudah terlihat (`efektifBps`, `jarak`, `harga + ongkos angkut`, `stokHari`), tombol **`Select`** per pemasok atau **`Auto cheapest`**, serta tombol **`Restock`** (`3 days` / `7 days` sesuai `pilihan[]` dengan nominal koin jelas).

---

## 5. Rancangan Modul & Integrasi Arsitektur (`extension/`)

Menjaga seluruh aturan AST di `tests/test-architecture.test.mjs`:

1. **Fitur baru `extension/src/features/usaha/`**:
   - `catalog.ts` *(PURE)*: metadata statis katalog usaha & tier upgrade yang diekstrak/diverifikasi dari bundle client (kategori `jasa`/`bahan`, footprint, hasil produsen, label nama) + helper resolusi next-tier.
   - `engine.ts` *(PURE)*: tipe data & parser defensif (`parseSemuaResponse`, `parseGameMeUsaha`, `parseBahanResponse`), filter/sort daftar 30+ usaha, perhitungan jenis belum dimiliki, ranking pemasok milik sendiri (`pickBestOwnSupplier`), dan rencana aksi massal produsen/pembeli.
   - `actions.ts` *(PURE, injected fetch)*: wrapper same-origin `GET`/`POST`, pembatas concurrency `scanBahanInBatches`, pembentuk `requestId` UUID.
   - `hud.ts` *(DOM UI)*: `mountUsahaWorkspaceView` (sub-tabs via `shared/tabs.ts`, `armedConfirm`, filter/sort, expand/collapse detail, status loading/empty/error).
   - `content.ts`: `start()` memakai `startFeature`, mendaftarkan activity `usaha` di `workspaceHost` (`followsContext: false`, muncul di *Available here* pada halaman `/kampung`), memantau konteks `/kampung`, menyimpan cache sesi in-memory, serta mengirim/mendengar event `ks_usaha_*` ke `game-bridge`.
2. **Jembatan Dunia Halaman `extension/src/features/game-bridge/`**:
   - `usaha.ts` *(atau di `game-bridge/usaha.ts` + hook di `page.ts`)*:
     - Menemukan callback `onSelect` dan `onPickBusiness` dari React fiber tree halaman `/kampung` (dengan guard ketat) serta fallback ke `getInstance("village")?.centerOn(x, y)`.
     - Mendengar `ks_usaha_nav_request` (`{kind: "location", plotId, x, y}` atau `{kind: "pick_business", catalogId}`) dan membalas `ks_usaha_nav_result` (`{ok, mode, message}`).
     - Catatan: karena `content.ts` dan `game-bridge` hanya berkomunikasi lewat `CustomEvent` `ks_*` dan divalidasi AST (`test-architecture.test.mjs` garis 158–178), pastikan pasangan pengirim dan pendengar `ks_usaha_*` simetris dan tidak memanggil `chrome.*`.
3. **Workspace Wide Mode (`extension/src/shared/workspace/`)**:
   - `shell.ts`, `dock.ts`, `overlay.ts`, `host.ts`:
     - Tambahkan dukungan lebar panel (`PANEL_WIDTH = 380`, `PANEL_WIDE_WIDTH = 560` atau `Math.min(560, viewportWidth - 88)`), dikendalikan oleh `host` atau properti tampilan aktif (`wide: boolean` tersimpan di `ks_usaha_wide` untuk Usaha, otomatis kembali ke `380` saat pindah ke aktivitas/tab lain agar aktivitas lain tetap kompak).
     - `dock.ts` dan `overlay.ts` memakai lebar aktif tersebut saat menghitung `anchorPanel` dan `obstacles`.
4. **Registrasi Sistem**:
   - `extension/src/entrypoints/content.ts`: tambahkan `["usaha", startUsaha]` di `startAll`.
   - Workspace host: didaftarkan langsung oleh `usaha/content.ts` melalui `host.register({ id: "usaha", label: "Usaha", icon: "inventory", area: "Kampung pages", followsContext: false, ... })` tanpa menyentuh `HUD_PANELS` di `shared/hud-registry.ts` (yang dikunci `test-ui-r1.test.mjs` untuk 11 panel inti).
   - `extension/scripts/check-ui-text.ts`: tambahkan istilah game baru yang sah (`Usaha`, `Tahap`, `Bahan baku`, `Pemasok`, `Percepat`, `Warga Plus`, `Kavling`, `Dermaga`, `Kapal nelayan`) ke `GAME_TERMS` sesuai `CONTENT-GUIDELINES.md §2.5`.
   - `extension/public/hud.css`: tambahkan komponen tata letak panel Usaha yang seluruhnya memakai `--kp-*` token (di bawah `/* @end-tokens */`), tanpa literal warna dan tanpa teks < 11 px.
5. **Test & Verifikasi**:
   - Tambah `usaha` ke `PURE_MODULES` di `tests/test-architecture.test.mjs`.
   - Unit test baru `tests/test-usaha.test.mjs` untuk parser, filter `Below Tahap 4`, deteksi jenis belum dimiliki, ranking pemasok milik sendiri (termasuk ongkos angkut jarak jauh & stok habis), rencana bulk harga dengan cooldown, batching concurrency, serta uji DOM simulasi untuk flow sub-tab, `armedConfirm`, dan wide toggle.
   - Jalankan `npm run check` (typecheck, lint UI text/CSS/motion, architecture test, manifest test, all unit/UI tests, dan build `dist/`).
   - Uji visual di browser (Light & Dark theme, lebar 380px & Wide mode, serta mobile viewport).
