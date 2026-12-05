# Panduan repo

Untuk perubahan yang memakai API KampungSebelah, mulai dari [inventaris API client](docs/http-endpoints.md). Periksa tanggal dan sumber bukti sebelum mengandalkan metode, path, payload, atau bentuk respons. Jika detail yang diperlukan belum terbukti, telusuri bundle client atau bukti yang diberikan, lalu perbarui inventaris sebelum memakainya di worker. Tandai temuan statis dan observasi historis sesuai sumbernya. Simpan artefak mentah di direktori lokal yang diabaikan Git.

## Wajib Header Browser pada Semua API Request

Semua request ke API atau endpoint web KampungSebelah **WAJIB** menyertakan set header peramban/browser lengkap yang sudah disediakan (`OjolHttpApi.browser_headers(...)` atau identitas browser di `.local/browser-identity.json`).

- **Dilarang keras** melakukan request HTTP mentah (seperti plain `curl`, `httpx`, `fetch`, atau `requests` tanpa header browser lengkap).
- Request tanpa header browser lengkap akan otomatis ditolak oleh proteksi WAF/anti-script server dengan kode error `SCRIPT`:
  `"Peramban ini tidak dikenali. Perbarui aplikasi Kampung Sebelah atau pakai Chrome, Safari, atau Firefox terbaru."`
- Setiap pembuatan modul worker, skrip penelusuran, atau pengujian live wajib memanfaatkan `OjolHttpApi` atau memanggil generator header resmi `browser_headers(path=...)`.

## Versioning

Gunakan standar [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`) untuk semua versi, termasuk `version` di [extension/package.json](extension/package.json) (sumber versi manifest extension Chrome).

- **MAJOR**: perubahan yang tidak kompatibel dengan versi sebelumnya (mis. protokol/API lobby berubah sehingga extension lama harus update).
- **MINOR**: fitur baru yang tetap kompatibel dengan versi sebelumnya.
- **PATCH**: perbaikan bug atau penyesuaian kecil (termasuk perubahan tampilan) tanpa fitur baru.
- Saat MINOR naik, PATCH kembali ke `0`; saat MAJOR naik, MINOR dan PATCH kembali ke `0`.

### Kapan versi dinaikkan

**`main` = deploy.** Semua yang masuk `main` langsung ter-deploy, jadi `main` tidak boleh menumpuk perubahan
produk yang belum dirilis. Versi naik **sekali per push ke `main`** yang membawa perubahan produk (bukan per commit
lokal atau per fitur).

- Di branch fitur atau selama bekerja, **jangan** mengubah `version` di [extension/package.json](extension/package.json). Catat perubahan di bagian `## [Unreleased]` pada [CHANGELOG.md](CHANGELOG.md) tanpa nomor versi.
- Saat user meminta commit/push ke `main` (atau merge ke `main`), agent **wajib memberi rekomendasi bump** dan menyertakan commit rilis (`chore(release): vX.Y.Z`: `version` di `extension/package.json` + `package-lock.json`, `[Unreleased]` dipindah ke `## [X.Y.Z]` bertanggal) dalam push yang sama.
- **Cek tumpukan yang belum dirilis.** Sebelum push ke `main`, periksa commit sejak commit `chore(release)` terakhir (`git log <rilis-terakhir>..origin/main` dan lokal) serta isi `[Unreleased]`. Commit produk yang sudah ada di `main` tetapi belum dirilis ikut dihitung dalam bump ini; laporkan ke user bila ada.
- Perubahan yang hanya dokumentasi, tes, tooling, atau konfigurasi agent tidak perlu bump; boleh di-push tanpa rilis.
- **Validasi tingkat bump.** Tinjau seluruh perubahan sejak rilis terakhir (`git log`/`git diff` dari commit rilis sebelumnya dan isi `[Unreleased]`), lalu tentukan satu tingkat bump berdasarkan perubahan paling berat:
  - Ada perubahan yang membuat extension lama tidak kompatibel atau pengguna harus mengubah cara pakai → **MAJOR**.
  - Tidak ada itu, tetapi ada fitur/opsi/toggle baru yang terlihat pengguna → **MINOR**.
  - Hanya perbaikan bug, penyesuaian tampilan/teks, atau tuning nilai → **PATCH**.
  - Refactor internal, migrasi tooling/build, tes, dan dokumentasi **tidak** menaikkan MAJOR atau MINOR; jika hanya itu yang berubah, cukup PATCH atau tidak perlu rilis.
- Sebutkan hasil validasi (tingkat bump beserta alasannya, dengan menunjuk perubahan yang menentukannya) kepada user. Permintaan user untuk push ke `main` dengan bump versi sudah menjadi persetujuan; bila tingkatnya meragukan (mis. MAJOR vs MINOR) atau user belum meminta bump, tanyakan dulu sebelum mengubah `version`.
- Versi baru harus selalu lebih besar dari versi rilis sebelumnya. Chrome tidak memperbarui extension ke versi yang lebih kecil.

### Kompatibilitas lobby mancing

Kompatibilitas lobby ditentukan oleh **versi protokol lobby**, bukan versi extension. Rilis extension (patch, minor, maupun major) tidak boleh memblokir lobby.

- Protokol didefinisikan di `LOBBY_PROTOCOL_VERSION` pada [app/web/mancing_lobby.py](app/web/mancing_lobby.py) dan [extension/src/features/mancing/lobby-protocol.ts](extension/src/features/mancing/lobby-protocol.ts); nilainya harus sama (ditegakkan `tests/unit/test_extension_lobby_protocol.py`). Server menolak klien dengan protokol `< MIN_LOBBY_PROTOCOL` (HTTP/WS 426).
- Naikkan `LOBBY_PROTOCOL_VERSION` (dan `MIN_LOBBY_PROTOCOL` bila klien lama harus ditolak) **hanya** jika format payload/pesan REST atau WebSocket lobby berubah tidak kompatibel. Perubahan seperti ini juga menaikkan versi MAJOR atau MINOR extension.
- `MIN_EXTENSION_VERSION` (`2.18.0`) dibekukan: hanya dipakai untuk memetakan extension lama yang belum mengirim `clientProtocol`. Jangan dinaikkan untuk rilis berikutnya.

## Config/Data OTA untuk Extension Chrome (MV3)

Jika pembaruan pada extension Chrome ([extension/](extension/)) hanya berupa **angka, aturan, daftar, atau konfigurasi** (data JSON, bukan kode JS baru):

- Jangan mengubah atau me-release ulang kode extension hanya untuk mengganti nilai konfigurasi statis; gunakan **data OTA** dengan mengambil JSON config dari API melalui service worker (`extension/src/entrypoints/background.ts`) (dengan cache lokal di `chrome.storage.local` dan fallback default di kode).
- **Dilarang** mengeksekusi kode JS jarak jauh (*remotely hosted code*, `eval`, `new Function`, atau `<script src>` eksternal) karena melanggar kebijakan Chrome Manifest V3 dan CSP halaman game.

