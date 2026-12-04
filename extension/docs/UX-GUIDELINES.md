# UX Guidelines — Kampung Pocket Lite

Status: **fondasi, revisi 5** (2026-12-04, extension v3.7.0). R0–R4 diimplementasikan
(§5.1–5.6); R5 (verifikasi rilis akhir) belum.
Dokumen terkait: [DESIGN-SYSTEM](DESIGN-SYSTEM.md) (token, aset, komponen),
[CONTENT-GUIDELINES](CONTENT-GUIDELINES.md) (bahasa UI & glosarium).

Konvensi penanda:

- **[Terverifikasi]** — perilaku yang ada sekarang, dibuktikan dari sumber (path + baris).
- **[Keputusan]** — keputusan kanonik yang wajib diikuti perubahan berikutnya.
- **[Usulan]** — rekomendasi yang belum diimplementasikan.

Prosa dokumen ini berbahasa Indonesian (konvensi repo); **teks UI** mengikuti kebijakan
English-first di [CONTENT-GUIDELINES](CONTENT-GUIDELINES.md).

## 0. Prioritas produk [Keputusan]

Urutan menurun — bila dua tujuan bertabrakan, yang lebih atas menang:

1. **Correctness & reliability** — otomasi melakukan persis yang terlihat; status tidak menyesatkan.
2. **Alur intuitif & efisien** — aksi sering sedikit klik, tidak ada langkah tanpa nilai.
3. **Arsitektur informasi konsisten** — satu lokasi kanonik per fitur, satu pemilik per setelan.
4. **Runtime ringan** — tanpa dependensi rendering baru, tanpa loop dekoratif.
5. **Bahasa & pola interaksi konsisten.**
6. **Identitas visual & gimik gadget** — menyenangkan dilihat, tetapi tidak boleh menambah
   friksi navigasi, klik, ruang terbuang, atau beban render.

Arsitektur HUD terpadu (`shared/hud-shell.ts`, `shared/hud-dock.ts`, `shared/draggable.ts`,
`public/hud.css`) **wajib dipertahankan**.

---

## 1. Inventaris UI yang ada [Terverifikasi]

> Rekaman audit sebelum R0/R1 (dipertahankan sebagai baseline). Struktur popup terkini: §3.2;
> status temuan: §2.11.

### 1.1 Popup (`src/entrypoints/popup/`)

Lebar 340 px, tinggi maks 560 px ([index.html](../src/entrypoints/popup/index.html)). Dua tab
(`role="tablist"`), tab aktif disimpan di `localStorage["ks_popup_active_tab"]`
([popup.ts](../src/entrypoints/popup/popup.ts) `bindTabs`).

| Tab | Elemen | Perilaku | Penyimpanan |
|---|---|---|---|
| **Main** | Switch "🟢 Tetap Online" (Aktif/Mati) | Presence polling | `ks_presence_toa_enabled` (bawaan aktif) |
| Main | Grid 6 tombol aktivitas: Diving, Mancing, Ojol, TPU, Berburu, Airsoft | Buka tab baru; Ojol juga set `ks_ojol_hud_visible=true` | — |
| Main | "📌 Mancing jendela mini" | Fokus/buat jendela popup 460×680 | — |
| Main | Kartu "📊 Status Hari Ini" + ↻ | Berburu (jatah + 2 hutan), Mutiara Diving, Mancing (sisa jual, tas), TPU (Jam Angker), ringkasan Ojol·Kebutuhan·Kerja | cache `DAILY_STATUS_CACHE_KEY` |
| Main | Grup Futsal: "⚽ Futsal", "🤖 Latihan Bot", select Mode/Ukuran latihan/Bot, checkbox "Auto-main [F]" | Simpan ke storage tiap `change` | `ks_futsal_settings` |
| **Panel HUD** | 5 switch: Auto Kerja, Auto Minigame, Auto Kebutuhan, Auto Ojol (Tampil/Sembunyi), Asisten Airsoft | Visibilitas HUD | `ks_<fitur>_hud_visible` |

### 1.2 HUD dalam halaman game

Semua memakai kelas `.ks-hud` dari [public/hud.css](../public/hud.css), header dapat diseret
(`makeDraggable`), dobel-klik header = reset posisi ([draggable.ts](../src/shared/draggable.ts)
`dblclick` → hapus kunci posisi), status lipat disimpan `<posKey>__min`
([hud-shell.ts:10](../src/shared/hud-shell.ts)).

| HUD | File | Judul | Dock | Tombol header | Kontrol utama | Toggle visibilitas di popup |
|---|---|---|---|---|---|---|
| Ojol | [ojol/hud.ts](../src/features/ojol/hud.ts) | Auto Ojol | kanan, 10 | − / × | ▶ Mulai Narik, 🛵 Lembar Ojol, ⚙️ Dashboard, cek "Isi otomatis saat menipis" | Ya |
| Kerja | [kerja/hud.ts](../src/features/kerja/hud.ts) | Auto Kerja | kanan, 20 | − / × | ▶ Mulai Kerja, 🔄, 🏢, `<details>` Opsi (7 checkbox + Target poin) | Ya |
| Kebutuhan | [kebutuhan/hud.ts](../src/features/kebutuhan/hud.ts) | Auto Kebutuhan | kanan, 30 | − / × | Meter ojol + karakter dengan checkbox, ambang %, ▶ Mulai Pantau, 🔄 | Ya |
| Minigame | [minigame/hud.ts](../src/features/minigame/hud.ts) | Auto Minigame | kanan, 40 | − / × | Daftar game + kuota, 2 opsi, ▶ Mulai Farm, 🔄 | Ya |
| Futsal | [futsal/hud.ts](../src/features/futsal/hud.ts) | Radar Futsal | kanan, 5 | − | Skor, radar canvas, stamina, select Mode, Mulai Main [F], unduh log/telemetri, kirim log | Tidak |
| Airsoft | [airsoft/hud.ts](../src/features/airsoft/hud.ts) | Radar Airsoft | kanan, 5 | − / × | Checkbox ESP/Chams/Auto-Bidik/Tembak/Reload, Target, loket & pengingat, Hapus riwayat | Ya |
| TPU | [tpu/hud.ts](../src/features/tpu/hud.ts) | Radar TPU | kiri, 10 | − (tanpa ×) | ▶ Geledah 12 Benda, ⚡ Kilat, 🔄 Refresh, 〰️ Garis, checklist 12 benda | Tidak |
| Diving (kompas) | [diving/hud.ts](../src/features/diving/hud.ts) | — (kompas) | tidak di-dock | ⠿ | Auto Jalan | Tidak |
| Diving Radar | diving/hud.ts | Diving Radar | tidak di-dock | − | 5 tab: Utama, Ikan, Kerang, Tracker, Setelan | Tidak |
| Berburu | [berburu/hud.ts](../src/features/berburu/hud.ts) | Radar Berburu | tidak di-dock | − | Radar, Rencana & Estimasi Profit, filter, 6 toggle `aria-pressed` | Tidak |
| Mancing | [mancing/hud.ts](../src/features/mancing/hud.ts) + panel `lobby-`, `kulkas-`, `crew-panel.ts` | Auto Mancing | tidak di-dock, bisa di-resize | ↗ / − | Hero (Last One, Mulai, Anti Sleep/Reload), 5 tab: Ringkasan, Lobby, Ikan, Riwayat, Pengaturan | Tidak |

### 1.3 Mekanisme umpan balik yang ada

| Mekanisme | Lokasi |
|---|---|
> Tabel ini rekaman baseline audit. Sejak R3: alert tidak lagi berdenyut, `confirm()` diganti
> armed confirm, dan umpan balik salin tanpa emoji (§5.5).

| Badge status header (`data-live`, `data-state`) | `.ks-hud__badge` di semua HUD |
| Baris status `role="status"` | `.ks-hud__status` |
| Log aktivitas, terbaru di atas, `[HH:MM:SS] pesan` | `createLogRenderer` ([hud-shell.ts:115](../src/shared/hud-shell.ts)); stempel waktu dibuat terpisah per fitur |
| Alert merah berdenyut | `.ks-hud__alert` (Berburu) |
| Modal konfirmasi rencana (Batal/Terapkan) | Mancing `ks-plan-alert-*` |
| `confirm()` bawaan browser | [diving/content.ts:1190](../src/features/diving/content.ts), [airsoft/content.ts:231](../src/features/airsoft/content.ts) |
| Teks tombol sementara ("✅ … baris disalin") | Diving/Mancing salin log |
| Notifikasi sistem Chrome | **Tidak ada** |

---

## 2. Audit UX — temuan [Terverifikasi]

Prioritas: **P0** salah/berisiko, **P1** gesekan tinggi, **P2** konsistensi, **P3** kosmetik.

### 2.1 Penempatan fitur tidak konsisten

| # | P | Temuan | Bukti |
|---|---|---|---|
| A1 | P1 | Setelan khusus Futsal (Mode, Ukuran latihan, Bot, Auto-main) menempati ~¼ tab utama popup, padahal hanya relevan untuk satu aktivitas. | [index.html:345-375](../src/entrypoints/popup/index.html) |
| A2 | P1 | Futsal tidak ada di grid aktivitas; tombolnya terpisah di bawah kartu status, sehingga ada dua pola "buka aktivitas". | index.html:268-276 vs 345 |
| A3 | P2 | Mode Futsal bisa diubah di dua tempat (popup dan HUD) dengan label berbeda: "🤝 Tim (Oper)" vs "🤝 Tim (Oper & Tembak)". | index.html:352; [futsal/hud.ts:164](../src/features/futsal/hud.ts) |
| A4 | P2 | Pengisian kendaraan Ojol muncul di dua HUD dengan label mirip, tetapi **semantiknya berbeda** (diverifikasi): cek "Isi otomatis saat menipis" di HUD Ojol (`ojolConfig.autoKebutuhan`, `localStorage["ks_ojol_config"]`) hanya berlaku di sela order saat Auto Ojol berjalan; grup Bensin/Mesin/Kuota di HUD Kebutuhan (`ks_kebutuhan_config`, `enabledNeeds`, `autoOjolNeeds`) berlaku di siklus pemantau Kebutuhan, terlepas dari Auto Ojol. Masalahnya kejelasan label, bukan duplikasi. | [ojol/hud.ts:89-92](../src/features/ojol/hud.ts), [ojol/content.ts:239](../src/features/ojol/content.ts); [kebutuhan/engine.ts:398-418](../src/features/kebutuhan/engine.ts) |
| A5 | P2 | Panel HUD hanya memuat 5 dari 11 HUD. Mancing, Diving, Berburu, TPU, Futsal selalu tampil di halamannya dan tidak bisa disembunyikan dari popup. Tab "Panel HUD" terkesan lengkap padahal tidak. | [popup.ts:14-23](../src/entrypoints/popup/popup.ts) |
| A6 | P2 | Tombol Ojol di grid berperilaku berbeda dari 5 tombol lain: diam-diam mengubah visibilitas HUD. | popup.ts `bindLinks` |
| A7 | P1 | Tautan "⚙️ Dashboard" ke `http://localhost:6080` tampil untuk semua pengguna, padahal hanya ada di mesin developer. | [ojol/hud.ts:100](../src/features/ojol/hud.ts) |
| A8 | P2 | Alat diagnostik (Salin Log Diagnostik, Unduh log debug, Unduh telemetri JSON, Kirim log laga, salin log Naik bareng) bercampur dengan kontrol utama. | [futsal/hud.ts:182-212](../src/features/futsal/hud.ts), [diving/hud.ts:216](../src/features/diving/hud.ts), [mancing/hud.ts:239](../src/features/mancing/hud.ts) |
| A9 | P3 | Kartu status menggabungkan "🛵 Ojol · 🧼 Kebutuhan · 🏢 Kerja" dalam satu baris; status terpenting (mis. "Perlu isi/servis") tersembunyi di subteks. | index.html:334; [status.ts:220-258](../src/entrypoints/popup/status.ts) |

### 2.2 Hierarki navigasi

| # | P | Temuan | Bukti |
|---|---|---|---|
| N1 | P2 | Label tab "Main" ambigu (Inggris "main" vs Indonesia "main" = bermain). | index.html:255 |
| N2 | P2 | Nama tab pengaturan berbeda per HUD: "Setelan" (Diving), "Pengaturan" (Mancing), "Opsi" (Kerja `<details>`). | diving/hud.ts:81; mancing/hud.ts:81; kerja/hud.ts:97 |
| N3 | P2 | Dua implementasi tab: `.ks-hud__tab` (Diving) dan `.ks-tab-btn` (Mancing, gaya sendiri di `hud-styles.ts`). | diving/hud.ts:76-81; mancing/hud.ts:77-81 |
| N4 | P1 | Tab Diving tidak memiliki `aria-controls` dan tidak mendukung panah; tab popup memakai roving `tabIndex=-1` **tanpa** handler panah, sehingga tab tak aktif tidak bisa dicapai dengan keyboard. Hanya Mancing yang lengkap ([mancing/content.ts:2195-2217](../src/features/mancing/content.ts)). | popup.ts `bindTabs` |

### 2.3 Visibilitas vs eksekusi otomasi

| # | P | Temuan | Bukti |
|---|---|---|---|
| V1 | **P0** | Tombol × ("Sembunyikan panel") hanya menyembunyikan HUD; otomasi tetap berjalan tanpa indikator apa pun. Switch popup juga berlabel "Auto Ojol … Sembunyi", menyiratkan otomasinya mati. | [ojol/content.ts:603-607](../src/features/ojol/content.ts), [kerja/content.ts:893](../src/features/kerja/content.ts), [minigame/content.ts:406](../src/features/minigame/content.ts) |
| V2 | P1 | Label switch Panel HUD memakai nama otomasi ("Auto Kerja") padahal yang diatur visibilitas. | index.html:380-394 |
| V3 | P2 | TPU dan Futsal tidak punya tombol × sementara HUD lain punya. | [tpu/hud.ts:56](../src/features/tpu/hud.ts), futsal/hud.ts:125 |

### 2.4 Kontrol duplikat & langkah tidak perlu

| # | P | Temuan | Bukti |
|---|---|---|---|
| D1 | P2 | Tiga gaya toggle untuk konsep yang sama: checkbox (Airsoft, Kerja), tombol `aria-pressed` + teks "ON/OFF" (Berburu, Diving), tombol teks "Nyala/Mati" (TPU). | [berburu/hud.ts:34](../src/features/berburu/hud.ts); diving/hud.ts:203; tpu/hud.ts:84,177 |
| D2 | P2 | Membuka Mancing jendela mini tersedia di popup **dan** header HUD Mancing (↗) — boleh, tapi labelnya beda ("📌 Mancing jendela mini" vs "Buka jendela mini"). | index.html:276; mancing/hud.ts:21 |
| D3 | P1 | Memulai Latihan Bot Futsal butuh: buka popup → atur 3 select → klik Latihan Bot. Setelan tidak terlihat dari HUD Futsal. | index.html:345-375 |
| D4 | P2 | Diving punya 4 filter kerang bertumpang tindih ("Hanya 300", "Prioritas 300", "Semua Terdekat", "Semua"). | diving/hud.ts:88-91 |

### 2.5 Perilaku komponen tidak konsisten

| # | P | Temuan | Bukti |
|---|---|---|---|
| C1 | P1 | Aksi destruktif tanpa konfirmasi: "💰 Jual Semua", "🔥 Makan Semua", "🗑️ Buang Bahan Basi" langsung jalan, sementara "Hapus riwayat" Airsoft/"Reset Kerang" Diving memakai `confirm()` bawaan (gaya tidak konsisten, memblokir thread). | [kulkas-panel.ts:252-269](../src/features/mancing/kulkas-panel.ts) |
| C2 | P2 | Tombol refresh: ikon 🔄 (Kerja, Kebutuhan, Minigame, Lobby), "🔄 Refresh" (TPU, Ikan), "↻ Muat Ulang" (Tracker Diving), "↻" (popup), "🔄 Cek loket" (Airsoft, sebagai tombol primer). | kerja/hud.ts:92; tpu/hud.ts:83; diving/hud.ts:170 |
| C3 | P2 | Status awal Kerja meminta "klik Refresh atau Mulai", tetapi tombolnya hanya ikon 🔄 berlabel "Perbarui". | kerja/hud.ts:88,92 |
| C4 | P2 | `aria-label` statis "Lipat atau buka panel" di markup lalu ditimpa `bindMinimize` — harmless, tetapi markup dan runtime tidak sinkron. | hud-shell.ts:52 |
| C5 | P2 | Tombol primer stop/mulai: teks stop seragam "⏹ Berhenti", tetapi Mancing memakai "Mulai" saja dan Diving "Auto Jalan" / "🚀 Mulai Auto Berenang ke Sini". | mancing/hud.ts:46; diving/hud.ts:25,102 |

### 2.6 Terminologi campuran (detail di [CONTENT-GUIDELINES](CONTENT-GUIDELINES.md))

| # | P | Contoh | Bukti |
|---|---|---|---|
| T1 | P2 | Bahasa Inggris pada status: "IDLE", "OFF/ON", "Farming". | diving/hud.ts:73; mancing/hud.ts:36; berburu/hud.ts:34; minigame/hud.ts:160 |
| T2 | P2 | Bahasa Inggris pada aksi: "Create Lobby", "Join", "Refresh", "Last One", "Smart Tas", "Auto-Reload". | mancing/hud.ts:44,223,408; airsoft/hud.ts:103 |
| T3 | P2 | Satu konsep, banyak nama: badge berjalan = "Narik"/"Aktif"/"Farming"/"IDLE"/`state.badge`; mati = "Nonaktif"/"Mati"/"OFF"/"Sembunyi". | ojol/hud.ts:169; kebutuhan/hud.ts:151 |
| T4 | P1 | "Kebutuhan" dipakai untuk kebutuhan karakter **dan** kendaraan ojol; label kendaraan "🔧 Mesin" sementara kuncinya `kendaraan`; ringkasan popup memakai kosakata lain (Energi/Lapar/Haus) dari engine (Makan/Kesehatan/Fisik…). | [kebutuhan/engine.ts:31-41](../src/features/kebutuhan/engine.ts); [status.ts:116](../src/entrypoints/popup/status.ts) |
| T5 | P2 | Nama HUD campur peran: "Auto …" (otomasi), "Radar …" (asisten), "Asisten Airsoft" di popup vs "Radar Airsoft" di HUD. | index.html:392; airsoft/hud.ts:82 |

### 2.7 Umpan balik & pesan galat

| # | P | Temuan | Bukti |
|---|---|---|---|
| F1 | P2 | Format log berbeda: Kerja memakai `toTimeString().slice(0,8)`, yang lain `toLocaleTimeString("id-ID")` (pemisah `.` vs `:`). | [kerja/content.ts:252](../src/features/kerja/content.ts) vs ojol/content.ts:167 |
| F2 | P2 | Pesan log awal campur gaya: "[Sistem] Auto-Ojol siap.", "Belum ada aktivitas", kosong (Kerja). | ojol/hud.ts:104; tpu/hud.ts:97 |
| F3 | P2 | Galat mentah ditampilkan: "❌ Error: ${err.message}", "Gagal memuat /api/minigame (403)" — path API dan kode HTTP bocor ke pengguna. | kebutuhan/content.ts:155; minigame/content.ts:305 |
| F4 | P2 | Format koin berbeda-beda: "+0.0 🪙" (Ojol, dibagi 1000, 1 desimal), "+0.00 koin" (Kerja), "0.00 / 3.00" (Minigame), "+44.5k" (Berburu). | ojol/hud.ts:181; kerja/hud.ts:85; minigame/hud.ts:179; berburu/hud.ts:77 |

### 2.8 Visual

| # | P | Temuan | Bukti |
|---|---|---|---|
| S1 | P1 | Mancing punya sistem gaya paralel (`hud-styles.ts`, 567 baris, 27 literal warna) dengan kelas sendiri (`ks-tpl-btn`, `ks-ikan-btn`, `ks-tab-btn`, `ks-chk`). | [hud-styles.ts](../src/features/mancing/hud-styles.ts) |
| S2 | P1 | Style inline: lobby-panel 43, mancing/hud 18, kulkas-panel 15, crew-panel 11, diving/hud 9 — termasuk warna hex (`#059669`, `#0284c7`) dan ukuran font 9.6–11 px. | [lobby-panel.ts:191-326](../src/features/mancing/lobby-panel.ts), [crew-panel.ts:140](../src/features/mancing/crew-panel.ts) |
| S3 | P2 | Popup dan HUD mendefinisikan token paralel (`--surface` vs `--hud-surface`) dengan nilai yang sama tetapi tanpa sumber tunggal. | index.html:7-17; hud.css:3-15 |
| S4 | P2 | Lebar HUD bervariasi (280, 334 px, dll.) via `style.cssText`. | futsal/hud.ts:118; ojol/hud.ts:120 |

### 2.9 Aksesibilitas

| # | P | Temuan | Bukti |
|---|---|---|---|
| X1 | P1 | Tab popup tidak bisa dicapai keyboard (lihat N4). | popup.ts `bindTabs` |
| X2 | P1 | Ukuran teks 9.6–10 px dan target sentuh 2–6 px padding di daftar kru/lobby. | crew-panel.ts:140; lobby-panel.ts:236 |
| X3 | P2 | Tombol ikon-saja 🎯 🚶 di daftar hewan Berburu tanpa `aria-label`/`type`. | berburu/hud.ts:252-253 |
| X4 | P2 | Status hanya lewat warna di beberapa tempat (garis kiri kerang `border-left` warna, `.ks-mg-quota[data-left]`). | diving/hud.ts:302; hud.css (`.ks-mg-quota`) |
| X5 | P3 | Emoji dipakai sebagai satu-satunya label pada beberapa tombol; pembaca layar membacakan nama emoji. | kerja/hud.ts:92-93 (sudah punya aria-label — pola yang benar) |
| X6 | ✓ | Baik: `prefers-reduced-motion` dihormati di popup dan HUD; `:focus-visible` ada; `role="status"`/`aria-live` di status & log. | hud.css:159, 355 |

### 2.10 Beban kognitif

- **K1 (P1)**: Pengaturan Mancing memuat 14+ toggle dengan tooltip teknis panjang (persentase gulung, ms jeda) — lihat [mancing/hud.ts:355-406](../src/features/mancing/hud.ts). Tidak ada pengelompokan "Dasar / Lanjutan".
- **K2 (P2)**: Kartu status popup selalu memuat 5 blok meski pengguna hanya memainkan 1–2 aktivitas.
- **K3 (P2)**: Diving Radar punya 5 tab + kompas terpisah; ESP/Chams ditempatkan di Setelan → Visual, ditambah teks petunjuk "ESP & Chams ikan ada di Setelan → Visual." (petunjuk pengganti penempatan yang baik).

### 2.11 Status temuan setelah R0–R4 (2026-12-04)

Tabel di atas adalah rekaman audit (baseline) dan tidak diubah. Status terkini:

| Status | Temuan |
|---|---|
| **Selesai R0** | V1 (status eksekusi di popup + label ×), X1/N4 (tab popup & Diving dengan keyboard), C1 (armed confirm Sell all/Eat all; Buang basi tetap satu klik sesuai §4.3), A7 (Dashboard hanya build dev) |
| **Selesai R1** | A1 (opsi Futsal terlipat), A2 (Futsal di grid), A3 (label mode Futsal sama di popup & HUD), A5 (tab HUD memuat 10 panel: 5 persisten + 5 kontekstual dengan reset posisi), A8 (Diagnostics terlipat di Futsal, Diving, Mancing Lobby), N1 (tab "Home"), V2 (switch berlabel "<Panel> panel"), D3 (Bot practice 1 klik dengan setelan tersimpan), K1 (Mancing Basic/Advanced) |
| **Selesai R2** | T1–T5 (English kanonik, status lewat model state, satu nama per konsep, judul HUD = nama aktivitas), F1 (stempel log `formatLogTime`), F2 (log awal `No activity yet. Press Start to begin.`, tanpa "[Sistem]"), F3 (galat tanpa path API/kode HTTP; detail di console), F4 (koin lewat `shared/format.ts` per satuan terverifikasi), A4 (label "Refill between orders" vs "Vehicle needs"; kunci tetap terpisah), N2 (tab "Setup" untuk setelan per aktivitas; "Settings" hanya popup), K3 (petunjuk "Setup › Advanced"), D2 (tombol ↗ "Open mini window"), C3 (status awal Kerja "Ready. Press Start." sesuai tombol yang terlihat), C5 (Start/Stop seragam; tombol autopilot Diving "🚀 Start autopilot to this Kerang") |
| **Selesai R3** | S1 (`hud-styles.ts` Mancing seluruhnya token; tab memakai helper bersama), S2 (style inline warna/font/spasi dihapus; tersisa hanya `display:none`/flex tata letak), S3 (satu set token `--kp-*` untuk popup & HUD, `--hud-*` alias), S4 (lebar HUD lewat token `--kp-hud-w-*`), A9 (Today: baris terpisah Ojol/Kebutuhan/Kerja Malam, yang butuh perhatian di atas), C1 (Reset Kerang Diving & Clear history Airsoft: armed confirm, `confirm()` habis), C2 (Refresh = ikon `refresh` + nama aksesibel, `aria-busy` saat memuat), C4 (aria-label markup & runtime dari `UI_TEXT` yang sama), X2 (teks ≥ 11 px ditegakkan lint stylesheet; target kru/lobby memakai tombol bersama), X3 (tombol ikon-saja wajib nama — lint `icon-button-name`), X4 (status kerang & kuota punya teks/ikon tone, bukan hanya warna), X5 (emoji dihapus dari seluruh UI; ikon SVG `aria-hidden`) |
| **Selesai R4** | C3 lanjutan (status awal semua HUD = "Press Start to begin."; badge satu-satunya penanda Ready, termasuk Diving), tema Light/Dark (§5.6) |
| **Diputuskan R4** | D1: bentuk dipertahankan berbeda karena semantiknya berbeda — checkbox = setelan tersimpan, tombol `aria-pressed` = mode yang langsung berlaku. Keduanya memakai `accent-color`/token yang sama dan mengikuti tema. Menyatukan bentuk akan mengubah alur, jadi tidak dilakukan. |
| **Tetap terbuka** | A6 (tile Ojol menyetel panel Visible — perilaku lama dipertahankan agar alur "buka Ojol" tetap 2 klik), K2, V3, D4 (filter kerang Diving tumpang tindih — keputusan produk) |

---

## 3. Arsitektur informasi [Keputusan]

Nama permukaan di bawah memakai label UI kanonik (English) dari
[CONTENT-GUIDELINES §2](CONTENT-GUIDELINES.md): **Home**, **HUD**, **Settings** (tab popup),
dan **Overview / Advanced / Diagnostics / History** (bagian di dalam HUD aktivitas).
Label popup lama ("Main", "Panel HUD") diganti di R1.

### 3.1 Aturan penempatan

> **R7A.2 (2026-12-05, Arsitektur B, keputusan PO):** satu antarmuka utama (workspace di tab game),
> satu monitor lintas-tab minimal (popup), setelan kontekstual, status jujur, tanpa dasbor ganda.
> Tabel di bawah adalah aturan yang berlaku. **R8 (v4.0.0):** popup lama Home/HUD/Settings dan saklar
> `WORKSPACE_ENABLED` dihapus; baris bertanda "rollback" di bawah hanya catatan sejarah.

| Permukaan | Isi | Dilarang |
|---|---|---|
| **Popup (remote, R7A.2)** | Wordmark; status koneksi/auth (satu GET baca-saja); tab game yang ada, dikelompokkan per tab dengan aktivitas Running/Waiting; fokus ke tab; satu aksi utama "Open workspace" (fokus tab game yang ada + bentangkan workspace; reload bila tab tidak menjawab; buat tab hanya bila tidak ada). | Navigasi tab, statistik harian, setelan aktivitas, preferensi global, peluncur rute, Start/Stop. |
| **Workspace › Overview** | Status aktivitas tab ini (baris menuju aktivitas); Today (progres harian, dari popup lama) dengan state memuat/basi/kosong/galat. Lokasi hanya di chip header (R7B). | Kontrol aktivitas; status rekaan untuk tab lain; baris Location ganda. |
| **Workspace › Activities** | Sepuluh aktivitas sebagai baris penuh + chevron, dikelompokkan "Available here" / "Other areas" (petunjuk area per baris). Pemberitahuan di luar rute: tautan biasa "Go to <area> page" untuk rute terdaftar (R7B). | Tombol Open berulang; label "Not on this page" berulang; grid peluncur. |
| **Workspace › Settings** | Appearance (tema); Behaviour (Follow game, Stay online); Positions (reset per panel + semua); About (versi, build). | Setelan khusus satu aktivitas. |
| **Home** (popup tab 1, rollback) | Aksi sering; kontrol & state Tetap Online; peluncur aktivitas; aksi sekunder sering per aktivitas (Mancing mini window); statistik harian yang langsung berguna. | Konfigurasi khusus aktivitas yang terbuka bawaan. |
| **HUD** (popup tab 2, rollback; R6.3C: Monitor) | Visibilitas panel; status eksekusi aktivitas (terlihat **dan** tersembunyi); manajemen posisi/tata letak; restore & reset. | Memulai/menghentikan otomasi; mencampur visibilitas dengan eksekusi. |
| **Settings** (popup tab 3, rollback) | Preferensi global extension; diagnostik lintas-fitur; informasi extension (About: versi, tautan). | Setelan khusus satu aktivitas (bukan tempat sampah). |
| **HUD aktivitas** (tampilan aktivitas di workspace) | Aksi primer; state eksekusi; statistik aktivitas; setelan kontekstual (Basic); Advanced; diagnostik aktivitas. | Preferensi global; kontrol aktivitas lain. |

Aturan tambahan:

1. **Satu lokasi kanonik per fitur.** Akses sekunder (pintasan) boleh ada bila mempercepat alur,
   tetapi harus memakai label, state, dan aksi yang sama dengan lokasi kanonik.
2. **Satu pemilik per setelan.** Setiap setelan punya satu kunci storage dan satu pemilik
   (aktivitas atau global). Kontrol duplikat wajib membaca/menulis kunci yang sama dan tersinkron
   (`chrome.storage.onChanged` atau baca ulang saat dibuka).
3. **Jangan menggabungkan setelan hanya karena labelnya mirip.** Periksa semantik & storage dulu
   (lihat Ojol refill, §3.3).
4. **Visibilitas panel ditambahkan per HUD hanya setelah memeriksa lifecycle-nya** (§3.4), bukan
   demi keseragaman.

### 3.2 Struktur popup

**R7A.2/R7B (berlaku, flag aktif): popup = remote satu halaman.**

```
pocket.                                   v3.x.x   ← R7B: tanpa KP–01 / "Field utility"
┌ Connected to N game tabs. | You're signed out of KampungSebelah. Sign in on the game page. | …   ← role=status
│ [ Open workspace ]   ← satu aksi utama (label berubah: "Reload game tab" / "Open KampungSebelah" sesuai state)
├ Game tabs   (disembunyikan bila tidak ada tab)
│   ◎ Kampung map  [Nothing running or waiting]  ›     ← fokus ke tab itu
│        Futsal ............................ [Running]
│   ◎ Mancing  Not responding. Reload the tab.  [Reload]
```

Tanpa catatan penjelasan (R7B). Tinggi popup nyata mengikuti isi (terukur 340×124 pada state tanpa tab).
Tanpa timer; satu pesan `KS_GET_RUN_STATES` per tab dan satu GET auth. Tab yang tidak menjawab
ditandai basi dengan aksi Reload, bukan dihapus. Tema hanya dibaca (pemilik: workspace Settings).

**Sejarah (dihapus di R8, v4.0.0) — struktur popup R1–R6.3C di bawah tidak lagi ada di kode.**

Diimplementasikan di R1. Nilai tab tersimpan (`ks_popup_active_tab`) tetap `quick`/`panels`
agar pilihan pengguna lama pulih; `settings` ditambahkan.

```
pocket. [KP–01]            KS — FIELD UTILITY / 01
                                         v3.x.x   ← versi dari manifest
[ Home | HUD | Settings ]  ← tablist, satu indikator geser, ←/→/Home/End, tersimpan
Home  (quick)
  ├─ Stay online ................................ [Enabled/Disabled]
  ├─ Launchers: Diving · Mancing · Ojol · TPU · Berburu · Airsoft · Futsal
  ├─ Secondary: [📌 Mancing mini window]   ← 1 klik
  ├─ ▸ Futsal options (terlipat): Mode · Auto-play [F]   (Bot practice dihapus R6.2A, keputusan PO)
  └─ Today: item yang masih bisa dikerjakan hari ini (tone ok) naik ke atas
HUD  (panels)
  ├─ (catatan) "Run status is unavailable…" bila tidak ada tab game yang menjawab
  ├─ Panels: Ojol · Kerja · Kebutuhan · Minigame · Airsoft
  │     [Visible/Hidden switch] + lencana Running/Paused (bila fitur melapor) + [↺ posisi]
  ├─ Shown on their activity page: Mancing · Diving (radar + kompas) · Berburu · TPU · Futsal
  │     tempat muncul + [↺ posisi]   (tanpa toggle visibilitas, tanpa status eksekusi rekaan)
  └─ [↺ Reset all panel positions] + status + tip dobel-klik
Settings
  ├─ Appearance: Theme [☀ Light | ☾ Dark]  ← simpan otomatis ke ks_ui_theme; galat = kembali + pesan
  │     "Applies to the popup and all in-game panels."
  └─ About: Version, Build (Release/Development)
```

Settings memuat satu preferensi global (tema, R4) plus About. Stay online tetap kanonik di Home;
Diagnostics lintas-fitur tidak ditambahkan karena belum ada fungsi nyata. Tidak ada opsi
"System" (keputusan R4).

### 3.3 Matriks penempatan fitur

| Fitur | Sekarang [Terverifikasi] | Kanonik [Keputusan] | Catatan |
|---|---|---|---|
| Tetap Online | Popup › Home (`ks_presence_toa_enabled`) | **R7A.2: Workspace › Settings › Behaviour** (switch, simpan otomatis, galat terlihat); rollback: Home | Setelan, bukan state koneksi. Pemilik: global. Kunci sama. |
| Today (progres harian) | Popup › Home | **R7A.2: Workspace › Overview** (fitur `today`, GET same-origin saat Overview dibuka bila data > 60 s, cooldown 15 s, tombol Refresh; data lama dipertahankan & ditandai basi) | Kunci cache `ks_popup_daily_status` tetap |
| Status eksekusi lintas tab | Popup › Monitor | **R7A.2: popup remote**, per tab game, baris tab memfokuskan tab itu | Status per tab tetap lokal (`trackRunState`) |
| Peluncur 6 aktivitas | Popup › Home grid | **R7A.2: dihapus dari popup** (Arsitektur B). **R7B:** tautan kontekstual "Go to <area> page" (`<a href>` tab yang sama) di pemberitahuan Mancing/Diving/Berburu/Airsoft; rute dari `HudPanel.route`. TPU (area peta) & Futsal (laga) tanpa tautan | A2, F5, F8 |
| Mancing mini window | Tombol popup + ↗ HUD Mancing | **R7A.2: tampilan Mancing di workspace** — ↗ di `/mancing`, dan aksi "Open Mancing mini window" di pemberitahuan di luar `/mancing` | D2; jendela bernama sama |
| Futsal bot training (aksi) | Tombol "Latihan Bot" popup | **Dihapus (R6.2A, keputusan PO)** | — |
| Futsal options (Mode, Auto-play) | Popup › Home disclosure | **R7A.2: hanya tampilan Futsal di workspace**, grup "Match settings" (label Mode terlihat, switch Auto-play [F]) yang tampil **juga di luar laga**; kunci `ks_futsal_settings` (`mode`, `autoStart`) | Pengecualian Home lama tidak lagi perlu: tampilan Futsal dapat dibuka sebelum laga. |
| Futsal mode (Solo/Team/Radar) | Popup **dan** HUD Futsal | **Pemilik: tampilan Futsal.** Satu select di "Match settings" (R7A.2) | Tersinkron lewat `storage.onChanged`. |
| Visibilitas Kerja/Minigame/Kebutuhan/Ojol/Airsoft | Popup › Panel HUD | Rollback: **HUD** tab. Workspace: aktivitas tidak punya visibilitas terpisah (sheet dilipat ke dock) | V1, V2 |
| Mancing/Diving/Berburu/TPU/Futsal | Tidak ada di popup | **HUD** tab: status (bila ada) + reset posisi; **tanpa** toggle visibilitas sampai lifecycle diverifikasi | HUD ini kontekstual: tampil di rute/area aktivitasnya (`pathname.startsWith("/mancing")` di [mancing/content.ts:187](../src/features/mancing/content.ts), `/diving`, `/berburu`, TPU via selector area [tpu/content.ts:97](../src/features/tpu/content.ts), Futsal via `isFutsalMode`). Menyembunyikannya bisa menghilangkan satu-satunya kontrol Stop. |
| Reset posisi HUD | Dobel-klik header | **R7A.2: Workspace › Settings › Positions** (↺ per panel + Reset all); dobel-klik tetap | Dapat ditemukan |
| Ojol: isi kendaraan di sela order | HUD Ojol cek `autoKebutuhan` (`ks_ojol_config`) | **Pemilik: Ojol.** Tetap di HUD Ojol, Basic | Hanya berlaku saat Auto Ojol berjalan, di sela order. |
| Kebutuhan: monitor Bensin/Mesin/Kuota | HUD Kebutuhan, grup ojol (`ks_kebutuhan_config`) | **Pemilik: Kebutuhan.** Tetap | Berlaku di siklus monitor Kebutuhan, terlepas dari Ojol. **Tidak digabung**; label dibedakan di R2 ("Refill between orders" vs "Vehicle needs"). |
| Dashboard `localhost:6080` | HUD Ojol, semua build | **Diagnostics** aktivitas, **hanya build dev** | R0 |
| Salin/unduh log & telemetri aktivitas | Tercampur di Futsal, Diving, Mancing | **Diagnostics** (terlipat) di HUD aktivitasnya | A8, R1 |
| Diagnostik lintas-fitur | Tidak ada | **Settings › Diagnostics** | Hanya bila ada kebutuhan nyata |
| Tema tampilan (Light/Dark) | Popup Settings › Appearance (R4) | **R7A.2: Workspace › Settings › Appearance**; kunci `ks_ui_theme` (`chrome.storage.local`); popup hanya membaca | Preferensi global; berlaku ke popup dan semua HUD tanpa reload (DESIGN-SYSTEM §2.3). |
| Setelan Mancing (14+ toggle) | Tab Pengaturan Mancing | HUD Mancing: Basic terbuka, **Advanced** terlipat | K1, R1 |
| ESP/Chams Diving | Setelan › Visual | Tetap (Advanced) | Sudah kontekstual |
| Opsi Kerja | `<details>` "Opsi" | `<details>` Advanced | N2 |

### 3.4 Lifecycle HUD (dasar keputusan visibilitas)

| HUD | Muncul | Bisa disembunyikan sekarang | Keputusan |
|---|---|---|---|
| Ojol, Kerja, Kebutuhan, Minigame | Halaman game umum, dikendalikan kunci `ks_*_hud_visible` | Ya (× + popup) | Tetap; tambah status eksekusi saat tersembunyi (R0) |
| Airsoft | `/airsoft`, bawaan tampil | Ya | Tetap. Tidak punya "run" tunggal (beberapa toggle bantu); status eksekusi tidak dilaporkan di R0 |
| Mancing, Diving, Berburu | Rute aktivitasnya | Tidak (hanya lipat) | Tidak ditambah toggle; lipat sudah memadai |
| TPU | Saat area TPU terdeteksi | Tidak | Sama |
| Futsal | Saat laga futsal | Tidak | Sama |

### 3.5 Standar alur & progressive disclosure [Keputusan]

Urutan isi setiap HUD aktivitas, dari atas:

1. **State eksekusi saat ini** (badge header + baris status).
2. **Aksi primer** (Start/Stop) — selalu terlihat, tidak pernah di dalam lipatan.
3. **Informasi langsung relevan** (meter, statistik, target).
4. **Basic settings** — yang diubah ≥ 1× per sesi; terbuka.
5. **Advanced settings & Diagnostics** — terlipat bawaan.

Aturan:

- Aksi sering tetap langsung dapat diakses; tidak ada layar tambahan semata untuk gimik.
- Perubahan tidak boleh **menambah jumlah interaksi** alur yang ada tanpa justifikasi tertulis
  di PR dan di dokumen ini.
- Lipatan menyimpan statusnya bila pengguna membukanya (pola `bindMinimize`).

### 3.6 Jumlah langkah alur kunci (baseline — tidak boleh memburuk)

Dihitung dari ikon extension (klik pertama) sampai aksi terjadi. "R1" = hasil terukur setelah R1
(lihat §5.3 untuk cara verifikasi).

| Alur | Baseline [Terverifikasi] | Target | R1 |
|---|---|---|---|
| Buka aktivitas dari popup (6 tile selain Futsal) | 2 klik (ikon extension, tile) | 2 | 2 |
| Buka Futsal | 2 (tombol Futsal terpisah) | 2 | 2 (tile grid) |
| Mancing mini window | 2 | 2 | 2 |
| Mulai/hentikan otomasi di HUD terbuka | 1 | 1 | 1 (tombol primer tidak pernah dilipat) |
| Ubah Stop when / Selling Mancing (HUD terbuka) | 2 (tab Pengaturan, select) | 2 | 2 (tab Setup, select; Basic) |
| Ubah toggle inti/belanja Mancing (HUD terbuka) | 2 (tab, toggle) | ≤ 3 | 3 (tab, Advanced, toggle) — +1 diterima: setelan jarang diubah |
| Ubah ESP/Chams Diving (HUD terbuka) | 2 (tab Setelan, tombol) | ≤ 3 | 3 (tab Setup, Advanced, tombol) — +1 diterima |
| Tahu otomasi berjalan saat HUD tersembunyi | Tidak mungkin | 2 | 2 (popup → tab HUD; 1 bila tab HUD terakhir dipakai) |
| Tampilkan/sembunyikan panel persisten | 3 (popup, Panel HUD, switch) | 3 | 3 (1 bila tab HUD terakhir dipakai) |
| Reset posisi HUD | Dobel-klik (tidak terlihat) | Tetap + 3 klik lewat popup | Dobel-klik tetap + 3 (popup, HUD, ↺); semua panel: 3 |

**R7A.2 (Arsitektur B) — perubahan langkah, dengan justifikasi tertulis (§3.6 aturan):**

| Alur | Rollback/R6.3D | R7A.2 | Catatan |
|---|---|---|---|
| Tahu ada otomasi berjalan di tab lain | 2 (popup, Monitor) | **1** (popup) | Lebih baik |
| Ke tab yang menjalankan aktivitas | Manual (cari tab) | **2** (popup, baris tab) | F7 |
| Buka workspace dari popup | Tidak ada | **2** (popup, Open workspace); tab game ada → difokuskan, tidak menduplikasi | F8 |
| Buka aktivitas di halaman yang sama | 2 (popup tile → tab baru) | 3 dari tab game (dock, Activities, baris) | +1, diterima PO dengan Arsitektur B: peluncur popup menduplikasi tab (F8) |
| Pergi ke area aktivitas lain (Mancing/Diving/Berburu/Airsoft) | 2 (popup tile → tab baru) | 4 dari tab game tertutup (dock, Activities, baris, Go to); 2 bila workspace terbuka di Activities | R7B; navigasi di tab yang sama, tanpa duplikasi tab |
| Mancing mini window | 2 (popup) | 1 di `/mancing` (↗); 4 di luar (dock, Activities, Mancing, aksi pemberitahuan) | +2 di luar `/mancing`; jarang dipakai, satu lokasi kanonik |
| Ubah Mode/Auto-play Futsal sebelum laga | 3 (popup, disclosure, kontrol) | 4 (dock, Activities, Futsal, kontrol) | +1; setelan pindah ke pemiliknya (F2) |
| Stay online / tema | 2 (popup, kontrol) | 3 (dock, Settings, kontrol) | +1; preferensi global satu lokasi |
| Reset semua posisi | 3 (popup, HUD, ↺) | 3 (dock, Settings, Reset all) | Sama |

Lipatan Advanced/Diagnostics selalu terlipat saat HUD dibuat (status buka tidak disimpan) — lihat
§5.3 penyimpangan. R2 hanya mengubah teks: semua jumlah langkah di kolom R1 tetap berlaku (nama tab
kini "Setup"; armed confirm tetap 2 tekanan).

---

## 4. Pedoman interaksi [Keputusan]

### 4.1 Komponen (perilaku yang sudah ada ditandai ✓)

| Komponen | Aturan |
|---|---|
| **Tombol primer** | Maks 1 per HUD, aksi utama (Start/Stop). Saat berjalan `data-action="stop"` ✓ ([hud.css:188](../public/hud.css)). |
| **Tombol sekunder** | `.ks-hud__actions > button` ✓. Ikon-saja wajib `aria-label` (dan `title` yang sama). |
| **Toggle setelan** | Satu pola: checkbox berlabel, atau `role="switch"` + `aria-checked` dengan label tetap dan state Enabled/Disabled. **Dilarang** label yang berubah jadi "X: ON". |
| **Segmented** | `aria-pressed` untuk pilihan eksklusif ✓. |
| **Tab** | WAI-ARIA lengkap: `role=tablist/tab/tabpanel`, `aria-controls`, `aria-selected`, roving tabindex **dengan** ←/→/Home/End; aktivasi otomatis saat fokus pindah. Satu helper bersama (`shared/tabs.ts`, R0). |
| **Konfirmasi** | Hanya untuk aksi massal yang tidak dapat dibatalkan dan berdampak besar (§4.3). Pola: **armed button** (klik pertama mempersenjatai tombol dengan teks konsekuensi, klik kedua setelah ≥ 400 ms dan dalam 4 dtk menjalankan; klik ganda cepat tidak menjalankan; kedaluwarsa otomatis; isi berubah = konfirmasi ulang; tekan saat permintaan berjalan diabaikan). Diambil dari pola `data-armed` tombol Last One Mancing ([mancing/hud.ts:43](../src/features/mancing/hud.ts)). Tidak memakai `confirm()` untuk aksi baru. |
| **Tooltip** | `title` ≤ 1 kalimat. Detail teknis ke Advanced. |
| **Notifikasi** | Tidak ada toast baru. Umpan balik di tempat (`role="status"`, log, teks tombol sementara). |
| **Log** | `createLogRenderer` ✓, terbaru di atas ✓; baris = waktu + ikon tone opsional (SVG bersama) + pesan; **tanpa emoji** (R3, CONTENT-GUIDELINES §3.1). |
| **Progres** | Meter `data-level` ✓ + angka teks. |
| **Panel HUD** | Seret header ✓, dobel-klik reset ✓, lipat tersimpan ✓, dock ✓. Urutan alat header: [aksi khusus] [− lipat] [× sembunyikan]. |

### 4.2 Model state independen

Lihat [CONTENT-GUIDELINES §2.2](CONTENT-GUIDELINES.md). Ringkasnya: **configuration**
(Enabled/Disabled), **execution** (Ready/Running/Waiting/Paused/Stopped/Completed/Failed),
**visibility** (Visible/Hidden), **connection** (Online/Offline/Connecting), **auth**
(Signed in/Sign-in required) tidak boleh saling mewakili.

- Menyembunyikan, melipat, atau menyeret HUD **tidak** memulai/menghentikan otomasi ✓.
- Status eksekusi harus selalu dapat diketahui, termasuk saat panel tersembunyi:
  tab HUD popup menampilkan status eksekusi di samping Visible/Hidden (R0), dan tombol ×
  memberi tahu bahwa otomasi tetap berjalan (R0).
- Label switch visibilitas memakai nama panel ("Kerja panel"), bukan nama otomasi (R1).
- Status eksekusi yang tidak diketahui **bukan** Stopped: tanpa tab game yang menjawab, tab HUD
  menyatakan "Run status is unavailable"; fitur yang berhenti/dibongkar menghapus statusnya
  (`trackRunState`), sehingga tidak ada Running/Paused basi (R0 gate).
- Panel kontekstual (Mancing, Diving, Berburu, TPU, Futsal) tidak punya toggle visibilitas dan
  tidak menampilkan status eksekusi sampai fiturnya benar-benar melapor.

### 4.3 Kebijakan konfirmasi (hindari confirmation fatigue)

| Aksi | Frekuensi | Dampak | Dapat dibatalkan | Keputusan |
|---|---|---|---|---|
| Mancing › Sell all (Tas) | Sedang | Menjual semua ikan termasuk yang mahal; memakai jatah jual harian | Tidak | **Armed confirm** (R0; kunci = id ikan, jeda min 400 ms, diabaikan saat sibuk) |
| Mancing › Eat all (Tas) | Jarang | Menghabiskan semua ikan | Tidak | **Armed confirm** (R0) |
| Mancing › Sell/Eat selected | Sering | Hanya pilihan eksplisit | Tidak | Tanpa konfirmasi (pilihan = niat) |
| Mancing › Discard spoiled (Kulkas) | Jarang | Hanya bahan basi (tak bernilai) | Tidak | Tanpa konfirmasi |
| Mancing › Move all to Kulkas / Take all | Sedang | Memindah, tidak menghapus | Ya | Tanpa konfirmasi |
| Diving › Reset kerang, Airsoft › Clear history | Jarang | Hapus data lokal | Tidak | **Armed confirm** (R3; kunci = id kerang terbuka / identitas riwayat, gaya bersama `button[data-armed="true"]`) |
| HUD › Reset panel position(s) | Jarang | Mengembalikan posisi (bisa diseret lagi) | Ya | Tanpa konfirmasi |

**Penilaian confirmation fatigue (R0 gate; R3 menambah 2 aksi jarang yang sebelumnya `confirm()`):** hanya 2 aksi memakai armed confirm, keduanya massal
dan tak dapat dibatalkan; aksi sering (pilihan eksplisit, pindah Kulkas) tetap satu klik. Biaya
tambahan untuk pengguna: tepat satu klik pada dua aksi itu.

### 4.4 Perilaku yang wajib dipertahankan

Dock bertumpuk per sisi (`layoutDock`), keluar dock saat diseret, posisi tersimpan (`ks_hud_pos_*`),
lipat tersimpan (`__min`), dobel-klik header = reset posisi (jalur yang sama dipakai reset dari
popup: `resetHudPositions` di `shared/draggable.ts`), `keepVisible`, resize Mancing.
Semua redesign wajib lulus `tests/test-draggable-hud.test.mjs` dan `tests/test-hud-shell.test.mjs`.

---

## 5. Roadmap [Keputusan]

Setiap fase menjalankan `npm run check` (lint, typecheck, tes, build) dan menambah tes perilaku
untuk perilaku yang berubah.

| Fase | Isi | Temuan |
|---|---|---|
| **R0 — Perilaku & aksesibilitas** ✓ | Navigasi keyboard tab (popup, Diving); armed confirm Sell all/Eat all; tautan Dashboard hanya build dev; status eksekusi untuk panel tersembunyi | V1, X1, N4, C1, A7 |
| **R1 — IA, kepemilikan setelan, alur** ✓ | Tab Home/HUD/Settings; Futsal ke grid + training options terlipat; tab HUD lengkap + reset posisi; Basic/Advanced/Diagnostics di HUD (status §5.3) | A1–A3, A5, A8, D2, D3, K1, K3 (A6, K2 tetap terbuka) |
| **R2 — Konten & bahasa** ✓ | Migrasi ke English kanonik, modul string terpusat, formatter angka/waktu, lint terminologi | T1–T5, F1–F4, A4 (label) |
| **R3 — Fondasi UI & token** ✓ | Satu sumber token; migrasi `hud-styles.ts` Mancing; hapus style inline; komponen bersama | S1–S4, D1, C2–C5 |
| **R4 — Modern Industrial, tema & gerak** ✓ | Arah visual industrial, shell popup CSS, navigasi segmen, tema Light/Dark tersinkron, sistem gerak, perbaikan sisa R3 (status §5.6). Artwork ilustrasi dibatalkan. | C3, D1 (diputuskan), DESIGN-SYSTEM |
| **R5 — Verifikasi akhir** | Visual (screenshot), fungsional, aksesibilitas, usability (jumlah langkah §3.6), kinerja (anggaran DESIGN-SYSTEM §7) | — |

### 5.1 Status R0 (diimplementasikan 2026-12-04)

| Temuan | Perubahan | Bukti uji |
|---|---|---|
| X1/N4 | `shared/tabs.ts` (roving tabindex, `aria-controls`, ←/→/Home/End, event panah tidak diteruskan ke game); dipakai popup (`bindPopupTabs`) dan Diving Radar; panel Diving ber-`role="tabpanel"` | `tests/test-ui-r0.test.mjs`; browser (harness) |
| C1 | Armed confirm (`shared/armed-confirm.ts`) untuk Mancing **Jual Semua** & **Makan Semua**; jumlah item berubah = konfirmasi ulang; kedaluwarsa 4 dtk. Aksi lain tidak berubah (§4.3) | idem |
| A7 | Tautan Dashboard `localhost:6080` hanya dirender bila `isDevBuild()` (`__DEV_BUILD__` = true hanya `npm run dev`) | idem + bundle rilis `isDevBuild() { return false; }` |
| V1 | `shared/run-state.ts`: Ojol/Kerja/Kebutuhan/Minigame melapor status eksekusi (memori tab, tanpa storage baru); popup tab Panel HUD menampilkan lencana Running/Paused terpisah dari Tampil/Sembunyi; tombol × memberi tahu otomasi tetap berjalan | idem |

Penyimpangan yang disengaja:

- String UI baru R0 berbahasa English kanonik (`src/shared/ui-text.ts`) dan tampil di samping
  label lama berbahasa Indonesia sampai R2. Label tombol × (aria-label/title) di empat HUD ikut
  menjadi English karena kini dibentuk dari helper bersama.
- Airsoft tidak melapor status eksekusi (tidak punya satu "run"; §3.4).
- `confirm()` Diving/Airsoft dipertahankan (§4.3); Mancing tetap memakai implementasi tab sendiri
  (sudah lengkap) sampai R3.
- Helper tab memanggil metode DOM secara opsional (`?.`) mengikuti konvensi HUD lain, karena tes
  HUD Diving memakai DOM tiruan minimal.

### 5.2 Gerbang kualitas R0 (ditinjau ulang 2026-12-04, sebelum R1)

| Area | Temuan peninjauan | Perbaikan | Bukti |
|---|---|---|---|
| Status eksekusi lintas tab | Status tersimpan di memori tab dan tidak dihapus saat fitur dibongkar (SPA pindah rute / extension dimuat ulang) → bisa basi | `trackRunState(life, feature)`: status dihapus oleh lifecycle fitur | Tes "status dilepas saat lifecycle fitur berakhir" |
| Tab tidak tersedia ≠ Stopped | Popup tidak membedakan "tidak ada tab game" dari "tidak berjalan" | `collectRunStates` mengembalikan `reachable`; catatan eksplisit di tab HUD; tab yang galat/dimuat ulang tidak dihitung | Tes + extension nyata (catatan muncul tanpa tab game, hilang saat tab game terbuka, muncul lagi setelah tab ditutup) |
| Polling | Popup menyegarkan status tiap 5 dtk (`setInterval`) | Dihapus; segarkan saat popup dibuka dan saat tab HUD dipilih. Tanpa loop/storage baru | Kode + tes `onSelect` |
| Banyak tab | Digabung dengan prioritas running > waiting > paused > failed > stopped > completed > ready | — (sudah benar) | Tes penggabungan |
| Inisialisasi content script | Ojol/Minigame melapor saat mount, Kebutuhan di init, Kerja saat update pertama; fitur di luar rutenya tidak melapor (= tidak tersedia) | — | Peninjauan kode |
| Keyboard: fase capture | Kemudi manual Diving (`diving-autopilot`, listener **capture** di `window`) menerima panah sebelum handler tab HUD bisa menghentikannya → panah di tab Diving menjeda autopilot. Berburu (bubble) bereaksi pada Space di tombol HUD | `shared/key-target.ts` `isExtensionUiKeyTarget`: kemudi manual mengabaikan event dari `.ks-hud`/`#ks-mancing-hud` dan kolom ketik. Esc tetap menghentikan. Pintasan game **tidak** ditekan secara global | Tes key-target |
| Armed confirm | Kunci = jumlah item (isi berbeda berjumlah sama tidak memaksa konfirmasi ulang); klik ganda cepat mengonfirmasi; tekan saat permintaan toko berjalan | Kunci = id ikan terurut; `ARMED_CONFIRM_MIN_MS` 400 ms; tekan diabaikan saat `state.busy`. Aktivasi keyboard = klik tombol native; label dipulihkan setelah konfirmasi/kedaluwarsa | Tes "klik ganda cepat…", harness |
| Aksi satu klik aman | Dipilih, Kulkas, Buang basi | Tidak berubah | Tes |

Baseline tes: sebelum R0 603/603 · sesudah R0 621/621 · sesudah gerbang R0 624/624 (lint,
typecheck, build lulus).

Batas game sendiri: bila **game** memasang listener panah capture di `window`, event tetap
sampai ke game sebelum handler tab; extension tidak menekannya secara global (disengaja). Tidak
diverifikasi di scene Diving nyata (butuh login).

### 5.3 Status R1 (diimplementasikan 2026-12-04)

| Bagian | Perubahan | Bukti |
|---|---|---|
| Navigasi popup | Home / HUD / Settings, `shared/tabs.ts`, tersimpan, kompatibel dengan `quick`/`panels` | Tes; extension nyata (panah, simpan, buka ulang) |
| Home | Stay online; 7 launcher (Futsal di grid); Mancing mini window sebagai aksi sekunder langsung; Futsal options terlipat (kunci tetap `ks_futsal_settings`, label sama dengan HUD Futsal); Today mengurutkan item yang masih bisa dikerjakan | Tes; extension nyata (opsi tersimpan, terlipat saat dibuka ulang) |
| Tab HUD | Baris dari `shared/hud-registry.ts` (satu sumber kunci visibilitas & posisi); persisten: switch + status eksekusi + ↺; kontekstual: tempat muncul + ↺; Reset all | Tes kunci = konstanta fitur; extension nyata (posisi Ojol tersimpan 333,222 → reset → dock 930,76; kunci dihapus) |
| Reset posisi | Pesan `KS_RESET_HUD_POSITIONS` popup → tab game; hanya kunci posisi terdaftar, pengirim = extension ini; memakai jalur reset `makeDraggable` (dobel-klik). HUD yang belum tampil kembali ke bawaan saat muncul | Tes responder & draggable |
| Settings | About: versi, build. Tanpa setelan palsu/tema | Extension nyata |
| HUD aktivitas | Futsal: Diagnostics terlipat (unduh log, telemetri, kirim log laga). Diving › Setelan: Basic (Auto-Pilot, Gerak) terbuka, Advanced (Visual/ESP/Chams), Diagnostics (salin log). Mancing › Pengaturan: Basic (Batas Berhenti, Metode Jual, Joran) terbuka, Advanced (otomatisasi inti, belanja & kapal); Lobby › Diagnostics (salin log kru). Kerja: "Opsi" → "Advanced". Start/Stop tidak pernah dilipat | Tes markup; harness screenshot |
| Kepemilikan setelan | Ojol refill (`ks_ojol_config.autoKebutuhan`) dan kebutuhan kendaraan Kebutuhan (`ks_kebutuhan_config`) tetap terpisah; opsi Futsal satu kunci di popup & HUD | Peninjauan kode, tes |

Penyimpangan & batasan R1:

- Lipatan Advanced/Diagnostics **tidak** menyimpan status buka (aturan §3.5) agar tidak menambah
  kunci storage; selalu terlipat saat HUD dibuat.
- Tile Ojol tetap menyetel panel Visible (A6) agar alur buka Ojol tetap 2 klik.
- (Diselesaikan di R2, §5.4.) Saat R1, teks lama berbahasa Indonesia di dalam HUD dan kartu Today
  masih ada; hanya string yang dibuat/diubah di R1 yang English.
- Popup tidak mendengar `storage.onChanged` (di luar allowlist arsitektur popup); opsi Futsal
  dibaca setiap popup dibuka, sehingga perubahan dari HUD terlihat saat popup dibuka berikutnya.
- Posisi HUD disimpan per origin halaman game (`www.` vs tanpa `www.`); reset hanya mencapai
  origin yang sedang punya tab terbuka.
- Tidak diverifikasi di extension nyata (butuh sesi game yang login atau scene aktif): lencana
  Running/Paused saat otomasi berjalan, armed confirm dengan inventori nyata, lipatan HUD
  Mancing/Diving/Futsal di halaman game, dan filter keyboard Diving di scene nyata. Lipatan
  Mancing/Diving diverifikasi di harness dengan markup & stylesheet asli.

### 5.4 Status R2 (diimplementasikan 2026-12-04)

| Bagian | Perubahan | Bukti |
|---|---|---|
| Popup | Kartu Today English (`status.ts`): "Hunted today: 2/5", "3/4 available", "Sales left: 18/30", "Starts in 2h 45m", "Needs fuel or service"; auth = "Sign-in required" (+ "Open KampungSebelah and sign in."), galat = "Couldn't load"; placeholder `–`; switch memakai `CONFIG_LABEL`/`VISIBILITY_LABEL` | `tests/test-popup-status`, `tests/test-ui-r2-popup`; extension nyata (4 state via CDP `Fetch`) |
| Kosakata bersama | `shared/ui-text.ts`: `CONFIG_LABEL`, `VISIBILITY_LABEL`, `CONNECTION_LABEL`, `AUTH_LABEL`, `ACTION`, `MESSAGE`; teks fitur di `*_TEXT`/`*_STATUS` milik fitur | Tes per fitur |
| Formatter | `shared/format.ts` (kontrak di [CONTENT-GUIDELINES §4](CONTENT-GUIDELINES.md)) | `tests/test-format` |
| 11 HUD | Semua teks UI English: judul = nama aktivitas; tab Overview/Fish/Kerang/Lobby/History/Setup; status eksekusi dari `EXECUTION_LABEL` (badge = state yang sama yang dilaporkan ke popup); toggle = label tetap + Enabled/Disabled; log `[HH:MM:SS]`; galat tanpa path/kode HTTP | `tests/test-ui-r2-{persistent,contextual,diving,mancing}` + tes fitur yang diperbarui; harness (8 state) |
| State eksekusi | Kerja: Paused (cek manusia), Waiting (jam kantor), Completed (target), Stopped, Failed. Minigame: Completed/Failed/Stopped. Ojol & Kebutuhan: Waiting dari kondisi nyata (kode cek driver, penumpang turun, karakter tidur). Tidak ada state rekaan untuk panel kontekstual | Tes runtime DOM tiruan |
| Lint | `scripts/check-ui-text.ts` di `npm run lint` | `tests/test-format` (fixture lint) |
| Tata letak kecil | `.ks-hud__tabs` kolom `auto` + `white-space: nowrap` (label English tidak terpotong di tengah kata di HUD Diving 364 px); jarak label–state pada pil proteksi Mancing; tombol "Finish current catch" boleh membungkus | Harness screenshot |

Penyimpangan & batasan R2:

- Teks dari server game (alasan penolakan, pesan lobby, nama ikan/item, nama minigame) tetap apa
  adanya (kategori 3), termasuk bila berbahasa Indonesia. Kulkas menampilkan pesan server
  ("Belum punya rumah") alih-alih menggantinya dengan pesan generik; kode HTTP tidak pernah tampil.
- Nilai yang disimpan tidak dimigrasi: aksi riwayat Mancing (`Jual`, `Simpan`, …) dan nama
  kehilangan lama diterjemahkan saat tampil (`historyActionLabel`, `LEGACY_LOSS_NAMES`).
- Telemetri/log laga Futsal yang dikirim ke server tidak berubah; hanya ringkasan debug di HUD.
- `confirm()` Airsoft (hapus riwayat) & Diving (reset Kerang) tetap, teksnya English (§4.3).
- Countdown jeda TPU kini dibulatkan ke bawah (`formatDuration`), bukan port teks game ("6 menit").
- Tidak diverifikasi di halaman game nyata (butuh login/scene): teks runtime HUD selama otomasi
  sungguhan. Diverifikasi lewat tes DOM tiruan dan harness browser dengan modul HUD asli.

### 5.5 Status R3 (diimplementasikan 2026-12-04)

| Bagian | Perubahan | Bukti |
|---|---|---|
| Token | Satu set `--kp-*` di `public/hud.css` (cakupan `:is(.ks-hud, .kp-popup)`, literal hanya di atas `/* @end-tokens */`); popup menautkan `hud.css`; aksen aktivitas via `data-activity`; Night dicadangkan (`[data-kp-theme="night"]`), tidak dikirim | `tests/test-ui-r3-foundation` (cakupan selektor, kontras terukur ≥ 4.5) |
| Ikon | Lucide 1.87.0 di-vendor lokal (`src/shared/icons/`), ID semantik, `currentColor`, dekoratif `aria-hidden`; lisensi di `THIRD_PARTY_NOTICES.txt` paket | `tests/test-ui-r3-foundation`, `tests/test-manifest` |
| Emoji & glyph | Dihapus dari konstanta, formatter, log, dan teks kanvas; lint `checkGlyphs` | lint `ui-text` 121 berkas bersih; extension nyata + harness 0 temuan |
| Log & status | `logEntry`/`logRowHtml` (waktu + ikon tone + pesan, salin teks polos); `setToneText` untuk baris status | `tests/test-hud-shell`, `tests/test-ui-r3-persistent` |
| Komponen | Primary/secondary/danger/icon button, badge, tone line, tab, armed, empty state dengan semua state; tab tidak terpilih datar; armed punya gaya bersama | Screenshot lembar komponen |
| Mancing | Gaya paralel dimigrasi ke token; "Ready" ganda dihapus (badge satu-satunya state eksekusi) | `tests/test-ui-r2-mancing`, harness |
| Popup | Kartu Today baris datar, perhatian (warn) di atas; Refresh ikon + `aria-busy` | `tests/test-popup-status`, extension nyata (data/auth/fail/loading dingin) |

Penyimpangan & batasan R3:

- Tidak diverifikasi di halaman game nyata (butuh login): HUD dirender di harness dengan modul
  HUD asli; popup di extension nyata dengan respons API tiruan (CDP `Fetch`).
- ~~Diving masih menampilkan status "Ready. Press Start." di samping badge "Ready"~~ — selesai di
  R4 (§5.6).
- Kanvas/ESP (Berburu, Futsal, Airsoft, wallhack Diving) memakai literal warna dengan
  `design-allow:` per baris — warna fungsional di atas scene 3D, bukan UI.
- Tombol lipat dirender kosong sampai `bindMinimize` berjalan (sinkron saat mount).

### 5.6 Status R4 (diimplementasikan 2026-12-04)

| Bagian | Perubahan | Bukti |
|---|---|---|
| Arah visual | Modern Industrial: shell abu hangat, layar terang/grafit, satu aksen hijau lumut, radius 6/8/10, mono selektif; artwork ilustrasi & shell raster dibatalkan | DESIGN-SYSTEM §1, §4.5; lembar kontak R3 → R4 |
| Popup | Header perangkat (`pocket.`, `KP–01`, `KS — FIELD UTILITY / 01`, versi manifest); strip segmen dengan indikator geser; satu "layar" dengan bagian datar; peluncur matriks 4+3; Today urut perhatian; semua ID & fitur tetap | `tests/test-popup-status`, extension nyata (data/auth/fail/loading/sebagian, Light & Dark) |
| Tema | Light (bawaan) & Dark; `ks_ui_theme` di `chrome.storage.local`; satu atribut `data-kp-theme`; sinkron via `storage.onChanged`; popup tanpa kedip (mirror origin extension); gagal simpan = kembali + pesan jujur | `tests/test-ui-r4-theme` (14 tes); persistensi lintas tutup/buka popup, reload tab, restart profil, 2 tab game |
| Gerak | Token 80/120/160/180/200 ms + `--kp-ease-out`; indikator tab, fade panel, thumb switch, tekan tombol, disclosure, transisi tema; spinner hanya saat `aria-busy`; semua mati di reduced motion | lint `motion` (`APPROVED_KEYFRAMES`); sampling rAF + urutan frame di extension nyata |
| HUD | Bahasa visual sama tanpa mengubah tata letak; judul seksi sentence case; stat/log/kuota mono; radar tetap gelap di kedua tema; checkbox/radio ikut tema | Harness (semua state, panel kontekstual, Advanced/Diagnostics terbuka), extension nyata (Mancing 5 tab, Light & Dark) |
| Sisa R3 | "Ready" ganda Diving (status awal semua HUD kini "Press Start to begin."); ikon status yatim (teks kosong + tone) di header Lobby Mancing dihapus di `setToneText` | `tests/test-ui-r2-diving`, `tests/test-ui-r3-foundation` |

Penyimpangan & batasan R4:

- Tidak diverifikasi di halaman game nyata yang login: HUD diperiksa di harness (modul HUD asli)
  dan di extension nyata pada tab game yang dokumennya diganti stub lokal (CDP `Fetch`, API 503).
  Tidak ada gameplay terautentikasi.
- Pengukuran kinerja sintetis (DESIGN-SYSTEM §7.2); tidak ada klaim perubahan FPS.
- Mirror `ks_ui_theme_mirror` di `localStorage` origin extension hanya penghindar kedip; bila
  storage gagal tetapi mirror lama ada, popup sesaat memakai mirror lalu dikoreksi oleh baca kanonik.

## 6. Strategi pengujian regresi & aksesibilitas

### 6.1 Otomatis (`npm test`, Node test runner, `.env.testing` extension)

- **Pertahankan** tes perilaku murni yang ada: `layoutDock`, `planLogUpdate`, `parseMinimized`,
  `clampPosition`, `parseSavedPosition`.
- **Tes perilaku, bukan teks sumber.** Uji fungsi yang diekspor dengan DOM/`chrome` palsu yang
  disuntikkan (pola `bindIkanPanel` di `tests/test-mancing-engine.test.mjs`). Pencocokan pola
  pada *markup hasil render* fungsi yang diekspor boleh; membaca berkas `.ts` sebagai teks tidak.
- Setiap perubahan perilaku menambah tes yang **gagal sebelum** perubahan dan lulus sesudahnya.
- Tes kontrak storage: kunci `ks_*_hud_visible`, `ks_hud_pos_*`, `*__min`, `ks_futsal_settings`
  tidak berubah oleh redesign.
- **Lint terminologi & token** (R2/R3, skrip di `scripts/`): menargetkan teks yang terlihat
  pengguna dan kode presentasi saja — lihat [CONTENT-GUIDELINES §8](CONTENT-GUIDELINES.md) dan
  [DESIGN-SYSTEM §9](DESIGN-SYSTEM.md). Tidak menolak identifier internal, gambar kanvas
  fungsional, atau teks diagnostik teknis.

### 6.2 Manual / browser (setiap fase yang menyentuh UI)

1. Popup: Tab/Shift+Tab, ←/→/Home/End antar-tab, Enter/Spasi pada switch; zoom 200 %.
   Extension nyata dapat dimuat headless dengan Chrome for Testing (Playwright cache)
   `--load-extension=dist` dan dikendalikan via CDP; Chrome bermerek tidak lagi menerima
   `--load-extension`. Gunakan profil sementara; jangan memulai otomasi atau aksi massal.
2. Setiap HUD yang disentuh: seret, dobel-klik reset, lipat → muat ulang → posisi & lipat pulih.
3. Beberapa HUD bersamaan (Ojol + Kerja + Kebutuhan + Minigame): dock tidak bertumpuk.
4. Sembunyikan HUD saat otomasi berjalan → status eksekusi tetap terlihat di popup.
5. `prefers-reduced-motion: reduce` → tanpa animasi atau transisi (indikator tab, panel, tema, spinner).
6. Tema: ganti Light/Dark dari popup dengan beberapa tab game terbuka → semua HUD berganti tanpa reload; posisi, tab, log, scroll, dan otomasi tidak berubah.
7. VoiceOver: judul HUD dibacakan, status diumumkan sekali.
8. Kinerja: rekam 10 dtk di halaman WebGL (Diving/Berburu) — tidak ada long task baru dari HUD.
9. **Perubahan visual signifikan wajib screenshot render nyata** (sebelum/sesudah) di PR.

---

## 7. Kerangka keputusan UI (wajib untuk fitur/kontrol baru) [Keputusan]

Jawab berurutan sebelum menulis UI; cantumkan jawabannya di PR.

1. **Penempatan** — Global atau milik aktivitas? Sering (Home/HUD aktivitas Basic) atau jarang
   (Advanced/Settings)? Apakah sudah ada lokasi kanonik? (§3.1, §3.3)
2. **Kepemilikan state** — Kunci storage mana pemiliknya? Jika kontrol muncul di dua tempat,
   bagaimana sinkronisasinya? Jangan menambah kunci baru untuk setelan yang sudah ada.
3. **Model state** — Termasuk configuration, execution, visibility, connection, atau auth?
   Pakai label state kanonik kategori itu saja. (§4.2)
4. **Komponen semantik** — Pakai komponen bersama (§4.1, DESIGN-SYSTEM §3). Toggle ≠ tombol aksi;
   tab mengikuti pola ARIA penuh.
5. **Terminologi** — Label dari glosarium; string di modul terpusat. (CONTENT-GUIDELINES)
6. **Token** — Warna, spasi, radius, tipografi dari token; tanpa literal di kode presentasi.
7. **Aksesibilitas** — Nama aksesibel, fokus terlihat, bukan warna saja, target ≥ 28 px.
8. **Friksi** — Hitung klik alur terkait; tidak boleh naik tanpa justifikasi (§3.6). Konfirmasi
   hanya sesuai §4.3.
9. **Kinerja** — Tidak ada loop/observer/animasi baru di luar halaman fitur; tidak ada dependensi
   rendering; aset dalam anggaran (DESIGN-SYSTEM §7).
10. **Verifikasi** — Tes perilaku untuk perilaku yang berubah; screenshot nyata untuk perubahan
    visual signifikan; jangan mengklaim verifikasi yang tidak dilakukan.
