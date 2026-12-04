// Markup HUD Auto Mancing (header, status, tab Ringkasan/Lobby/Ikan/Riwayat/Pengaturan). Murni:
// hanya membangun string; pemasangan elemen, pengikatan tombol, dan pembaruan isi dilakukan
// content script. Satu-satunya nilai dinamis (URL server lobby) di-escape.
// Gaya ada di ./hud-styles.ts; inline style hanya tersisa untuk `display: none` awal pada elemen
// yang ditampilkan/disembunyikan JS lewat `style.display`.
import { escapeHtml } from "../../shared/html.ts";

/** id elemen akar HUD mancing. */

/** Urutan tab HUD (sama dengan VALID_TABS di ./settings.ts). */
export const MANCING_HUD_TABS = ["main", "lobby", "ikan", "history", "settings"] as const;

export function renderMancingHudMarkup(lobbyServerUrl: string): string {
  return `
    <header id="ks-mancing-header" class="ks-hud__header">
      <div class="ks-hud__heading">
        <h2 id="ks-mancing-title" class="ks-hud__title">Auto Mancing</h2>
        <span id="ks-mode-pill" class="ks-hud__badge">Natural</span>
      </div>
      <div class="ks-hud__tools">
        <button type="button" id="ks-mancing-mini-win" class="ks-hud__icon" aria-label="Buka jendela mini" title="Buka jendela mini">↗</button>
        <button type="button" id="ks-mancing-toggle" class="ks-hud__icon" aria-label="Lipat atau buka panel" aria-controls="ks-mancing-content" aria-expanded="true"></button>
      </div>
    </header>

    <div id="ks-mancing-content" class="ks-content">
      <!-- Pinned Hero: Compact Live Status + Inline Start/Stop -->
      <div class="ks-hero">
        <div id="ks-mancing-status-card" class="ks-status-card">
          <div class="ks-hero-row">
            <div class="ks-hero-info">
              <div class="ks-hrow">
                <div id="ks-mancing-status" class="ks-status-title">
                  Siap Memancing
                </div>
                <span id="ks-mancing-live-badge" class="ks-hud__badge ks-live-pill" data-live="false">IDLE</span>
              </div>
              <div id="ks-mancing-detail" class="ks-hud__meta ks-status-detail">
                Tekan Mulai untuk otomatisasi
              </div>
            </div>
            <div class="ks-hero-actions">
              <button type="button" id="ks-mancing-lastone-btn" class="ks-lastone-btn" data-armed="false" title="Selesaikan 1 tangkapan ini sampai Jual/Simpan beres, lalu berhenti otomatis.">
                Last One
              </button>
              <button type="button" id="ks-mancing-start-btn" class="ks-hud__primary ks-start-btn">
                Mulai
              </button>
            </div>
          </div>
          <div class="ks-protection-status" role="status">
            <span class="ks-hud__badge ks-live-pill" title="Meminta Chrome menjaga komputer dan layar tetap menyala.">Anti Sleep <b id="ks-mancing-anti-sleep" data-state="idle">Nonaktif</b></span>
            <span class="ks-hud__badge ks-live-pill" title="Mencegah Chrome membuang tab ini otomatis dari memori.">Anti Reload <b id="ks-mancing-anti-reload" data-state="idle">Nonaktif</b></span>
          </div>
          <div id="ks-mancing-reel-bars" class="ks-hud__divider" style="display: none;">
            <div class="ks-reel-grid">
              <div>
                <div class="ks-reel-head">
                  <span>Tali</span><b id="ks-reel-tension-val" class="ks-tone-ok">0%</b>
                </div>
                <div class="ks-bar-track"><div id="ks-reel-tension-bar" class="ks-bar-fill ks-bar-fill--ok"></div></div>
              </div>
              <div>
                <div class="ks-reel-head">
                  <span>Ikan</span><b id="ks-reel-progress-val" class="ks-tone-teal">0%</b>
                </div>
                <div class="ks-bar-track"><div id="ks-reel-progress-bar" class="ks-bar-fill ks-bar-fill--teal"></div></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 5-Tab Switcher: Ringkasan | Lobby | Ikan | Riwayat | Pengaturan -->
      <div class="ks-tabs-wrap">
        <div class="ks-tabs ks-tabs--5" role="tablist" aria-label="Bagian Auto Mancing">
          <button type="button" id="ks-tab-main" data-tab="main" aria-controls="ks-panel-main" aria-selected="true" data-active="true" role="tab" class="ks-tab-btn">Ringkasan</button>
          <button type="button" id="ks-tab-lobby" data-tab="lobby" aria-controls="ks-panel-lobby" aria-selected="false" tabindex="-1" data-active="false" role="tab" class="ks-tab-btn">Lobby</button>
          <button type="button" id="ks-tab-ikan" data-tab="ikan" aria-controls="ks-panel-ikan" aria-selected="false" tabindex="-1" data-active="false" role="tab" class="ks-tab-btn">Ikan</button>
          <button type="button" id="ks-tab-history" data-tab="history" aria-controls="ks-panel-history" aria-selected="false" tabindex="-1" data-active="false" role="tab" class="ks-tab-btn">Riwayat</button>
          <button type="button" id="ks-tab-settings" data-tab="settings" aria-controls="ks-panel-settings" aria-selected="false" tabindex="-1" data-active="false" role="tab" class="ks-tab-btn">Pengaturan</button>
        </div>
      </div>

      <!-- Tab Panels -->
      <div class="ks-body ks-scroll">
        <!-- PANEL 1: HOME (Clean Calm) -->
        <div id="ks-panel-main" data-panel="main" role="tabpanel" aria-labelledby="ks-tab-main">
          <!-- 1. Unified 4-Stat Strip: Tas | Jual | Avg | Laba -->
          <div class="ks-kpi-grid">
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Tas</span>
              <span id="ks-stat-tas" class="ks-kpi-val ks-tone-ok">—</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Jual</span>
              <span id="ks-stat-jual" class="ks-kpi-val ks-tone-warn">—</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Avg</span>
              <span id="ks-main-avg-time" class="ks-kpi-val ks-tone-warn-soft">-</span>
            </div>
            <button type="button" id="ks-main-profit-row" aria-label="Lihat riwayat laba" class="ks-kpi ks-kpi-clickable" title="Klik untuk buka tab Riwayat &amp; detail waktu mancing">
              <span class="ks-kpi-lbl">Laba</span>
              <span id="ks-mancing-profit" class="ks-kpi-val ks-tone-ok">+0.00</span>
            </button>
          </div>

          <!-- 2. Self-Explanatory Gear & Session Card -->
          <div class="ks-card">
            <div class="ks-info-grid">
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Saldo</span>
                <span id="ks-stat-saldo" class="ks-info-val">—</span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Celup</span>
                <span class="ks-info-val"><span id="ks-stat-hari-ini">—</span> <span class="ks-aux ks-aux--semibold">(<span id="ks-mancing-count">0 ekor</span>)</span></span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Joran</span>
                <span id="ks-stat-joran" class="ks-info-val ks-tone-soft">—</span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Umpan</span>
                <span id="ks-stat-umpan" class="ks-info-val">Memuat…</span>
              </div>
            </div>
            <div class="ks-kv ks-rule-sm">
              <span class="ks-info-lbl">Kapal</span>
              <b id="ks-stat-kapal" class="ks-kv-val">Memuat…</b>
            </div>
            <div id="ks-stat-fitur-row" class="ks-kv" style="display: none;">
              <span class="ks-info-lbl">Fitur</span>
              <b id="ks-stat-fitur-kapal" class="ks-kv-val ks-tone-soft">-</b>
            </div>
          </div>

          <!-- 3. Template (1-Click Presets + Umpan + Plan) -->
          <div class="ks-card">
            <div class="ks-head ks-head--spaced">
              <span class="ks-sec-title">Template</span>
              <span id="ks-tpl-badge" class="ks-aux ks-aux--bold">Pilih preset</span>
            </div>
            <div id="ks-tpl-grid" class="ks-tpl-grid">
              <button type="button" id="ks-tpl-just-go" data-template="just-go" class="ks-tpl-btn" title="Preset Gas Aja: pilih umpan &amp; gaya Celup/Lempar sendiri, full Jual Semua.">Gas Aja</button>
              <button type="button" id="ks-tpl-cumi" data-template="cumi" class="ks-tpl-btn" title="Preset Langsung Cumi: langsung ke laut dalam ≥25m (Celup), full Jual Semua.">Cumi</button>
              <button type="button" id="ks-tpl-ternak" data-template="ternak-ikan" class="ks-tpl-btn" title="Preset Ternak Umpan: Cacing di dangkal (2–10m) kumpul 5 umpan-ikan (2.3×), lalu Celup di ≥25m &amp; Jual Semua.">Ternak</button>
              <button type="button" id="ks-tpl-laut-lepas" data-template="laut-lepas" class="ks-tpl-btn ks-span-all" title="Preset Endgame Laut Lepas: Kapal nelayan atau Kapal besar (termasuk sewaan) + Joran samudra. Umpan-ikan (fallback Cumi), berlayar ke laut lepas ≥50m (marlin/layaran/tuna), Celup &amp; Jual Semua. Memakai semua joran kapal (Kapal nelayan / Kapal besar = 3 joran, 3 umpan per lemparan).">🌊 Laut Lepas · Endgame</button>
            </div>
            <!-- Inline Options untuk Gas Aja (hanya tampil saat Gas Aja aktif) -->
            <div id="ks-just-go-opts" class="ks-hud__divider ks-opts" style="display: none;">
              <select id="ks-justgo-umpan" class="ks-select ks-grow" title="Pilih umpan untuk mode Gas Aja (Auto Umpan juga membeli umpan ini).">
                <option value="umpan-cacing">Cacing</option>
                <option value="umpan-udang">Udang</option>
                <option value="umpan-cumi" selected>Cumi</option>
                <option value="umpan-ikan">Ikan</option>
              </select>
              <div class="ks-seg2">
                <button type="button" id="ks-justgo-mode-celup" data-cast-mode="celup" class="ks-tpl-btn ks-btn-seg" title="Mode Celup: turunkan kail lurus ke bawah (ikan besar di laut dalam).">Celup</button>
                <button type="button" id="ks-justgo-mode-lempar" data-cast-mode="lempar" class="ks-tpl-btn ks-btn-seg" title="Mode Lempar: lempar kail jauh (ikan kecil–sedang).">Lempar</button>
              </div>
            </div>
            <!-- Inline Options untuk Ternak (hanya tampil saat Ternak aktif) -->
            <div id="ks-ternak-opts" class="ks-hud__divider ks-opts ks-opts--wrap" style="display: none;">
              <div class="ks-field-inline">
                <span class="ks-aux ks-aux--bold">Target</span>
                <input type="number" id="ks-ternak-target" class="ks-select ks-num-sm" min="0" max="999" step="1" value="5" title="Target stok umpan-ikan. Normal: kumpul X lalu pindah ≥25m. Agresif: berhenti otomatis saat stok mencapai X (0 = tanpa batas).">
                <span class="ks-aux">ikan</span>
              </div>
              <div class="ks-seg2">
                <button type="button" id="ks-ternak-mode-normal" data-ternak-mode="normal" class="ks-tpl-btn ks-btn-seg" title="Mode Normal: kumpul sesuai target umpan-ikan lalu Celup di ≥25m &amp; jual ikan.">Normal</button>
                <button type="button" id="ks-ternak-mode-agresif" data-ternak-mode="agresif" class="ks-tpl-btn ks-btn-seg" title="Mode Agresif: terus ternak Cacing di dangkal sampai target tercapai; ikan non-umpan mengikuti pengaturan Metode Jual.">Agresif</button>
              </div>
            </div>
            <div id="ks-tpl-desc" class="ks-note ks-mt-5">
              Pilih template di atas untuk langsung mengisi Settings.
            </div>
            <div id="ks-mancing-plan" class="ks-note ks-plan-line">
              Plan: Menunggu status...
            </div>
            <div id="ks-plan-change-alert" class="ks-plan-alert" role="alert">
              <div id="ks-plan-alert-msg"></div>
              <div class="ks-plan-alert-actions">
                <button type="button" id="ks-plan-alert-cancel" class="ks-alert-btn">Batal</button>
                <button type="button" id="ks-plan-alert-confirm" class="ks-alert-btn ks-alert-btn-ok">Terapkan</button>
              </div>
            </div>
          </div>

          <!-- 4. Sonar -->
          <div class="ks-card">
            <div class="ks-head">
              <span class="ks-sec-title">Sonar</span>
              <b id="ks-mancing-sonar-info" class="ks-fs-12 ks-tone-ok">Membaca...</b>
            </div>
            <div id="ks-mancing-ramai-spots" class="ks-soft ks-mt-5">
              Ramai: Memuat peta...
            </div>
          </div>

          <!-- 5. Mode Kapal: Pilot (kemudi sendiri + ajak teman) / Numpang (ikut kapal teman) -->
        </div>

        <!-- PANEL 1B: LOBBY SERVER (Host & Join) -->
        <div id="ks-panel-lobby" data-panel="lobby" role="tabpanel" aria-labelledby="ks-tab-lobby" style="display: none;">
          <div class="ks-card ks-card--flush ks-fs-12" id="ks-crew-card">
            <div class="ks-head ks-head--spaced">
              <span class="ks-sec-title">🌐 Lobby</span>
              <span class="ks-hrow">
                <span id="ks-crew-badge" class="ks-mini-tag ks-tone-mint"></span>
                <span class="ks-stack-end">
                  <span id="ks-lobby-server-status" class="ks-mini-tag ks-tone-muted">⚪ Belum cek</span>
                  <span id="ks-lobby-conn-mode" class="ks-mini-tag ks-mini-tag--light ks-tone-muted" style="display: none;"></span>
                </span>
                <button type="button" id="ks-lobby-scan-btn" class="ks-tpl-btn ks-btn-xs" title="Ping server &amp; refresh semua lobby">🔄</button>
              </span>
            </div>
            <input type="hidden" id="ks-lobby-server-url" value="${escapeHtml(lobbyServerUrl)}">
            <div id="ks-lobby-invites" class="ks-mb-6" style="display: none;"></div>
            <div id="ks-crew-lobby-box" class="ks-hrow ks-mb-6">
              <div id="ks-lobby-host-controls" class="ks-shrink-0">
                <button type="button" id="ks-lobby-host-btn" class="ks-tpl-btn ks-btn-solid ks-btn-solid--host">🏠 Create Lobby</button>
              </div>
              <span id="ks-lobby-divider" class="ks-sep-bar">|</span>
              <div id="ks-lobby-guest-controls" class="ks-lobby-guest">
                <input type="text" id="ks-lobby-code-input" class="ks-code-input" placeholder="Kode Lobby">
                <button type="button" id="ks-lobby-join-btn" class="ks-tpl-btn ks-btn-solid ks-btn-solid--join">Join</button>
              </div>
            </div>
            <div id="ks-lobby-host-info" class="ks-mb-6 ks-hud__small ks-hud__tone-muted" style="display: none;"></div>
            <div id="ks-crew-pilot-panel" class="ks-mb-6 ks-hud__small ks-hud__tone-muted" style="display: none;">
              <div id="ks-crew-list"></div>
            </div>
            <div id="ks-crew-numpang-panel" class="ks-mb-6 ks-hud__small ks-hud__tone-muted" style="display: none;">
              <div id="ks-crew-numpang-status"></div>
            </div>
            <div id="ks-lobby-guest-info" class="ks-rule ks-hud__small ks-hud__tone-muted">Menunggu daftar lobby...</div>
            <button type="button" id="ks-crew-log-copy" class="ks-tpl-btn ks-btn-ghost-wide" title="Salin log diagnostik Naik bareng (siapa yang mengirim turun, kapan kapten tak terlihat) untuk dicek.">📋 Salin log kru</button>
          </div>
        </div>

        <!-- PANEL 2: IKAN (Inventory Tas & Kulkas) -->
        <div id="ks-panel-ikan" data-panel="ikan" role="tabpanel" aria-labelledby="ks-tab-ikan" style="display: none;">
          <div class="ks-card ks-head">
            <span id="ks-ikan-summary" class="ks-soft ks-aux--bold">Tas: 0/20 · Kulkas: -</span>
            <button type="button" id="ks-ikan-refresh" class="ks-ikan-btn ks-btn-compact">🔄 Refresh</button>
          </div>
          <div id="ks-ikan-action-status" class="ks-action-status" style="display: none;"></div>

          <!-- Inventory Tas -->
          <div class="ks-card">
            <div class="ks-head">
              <span id="ks-tas-title" class="ks-sec-title">🎒 Inventory Tas</span>
              <button type="button" id="ks-tas-select-all" class="ks-ikan-btn ks-btn-compact">Pilih Semua</button>
            </div>
            <div id="ks-tas-list" class="ks-ikan-list ks-scroll">
              <div class="ks-empty">Tas kosong</div>
            </div>
            <div class="ks-ikan-actions">
              <button type="button" id="ks-tas-sell-sel" class="ks-ikan-btn ks-tone-ok-soft">💰 Jual Dipilih</button>
              <button type="button" id="ks-tas-sell-all" class="ks-ikan-btn ks-tone-ok">💰 Jual Semua</button>
              <button type="button" id="ks-tas-eat-sel" class="ks-ikan-btn ks-tone-warn-soft">🔥 Makan Dipilih</button>
              <button type="button" id="ks-tas-eat-all" class="ks-ikan-btn ks-tone-warn">🔥 Makan Semua</button>
              <button type="button" id="ks-tas-to-kulkas" class="ks-ikan-btn ks-span-all ks-tone-ice">🧊 Pindah Semua ke Kulkas</button>
            </div>
          </div>

          <!-- Inventory Kulkas -->
          <div class="ks-card ks-card--flush">
            <div class="ks-head">
              <span class="ks-sec-title ks-tone-ice">🧊 Inventory Kulkas</span>
              <span id="ks-kulkas-badge" class="ks-aux ks-aux--bold">Belum dimuat</span>
            </div>
            <div id="ks-kulkas-list" class="ks-ikan-list ks-scroll">
              <div class="ks-empty">Klik Refresh atau buka tab ini</div>
            </div>
            <div class="ks-ikan-actions">
              <button type="button" id="ks-kulkas-take-sel" class="ks-ikan-btn ks-tone-sky-soft">🎒 Ambil Dipilih</button>
              <button type="button" id="ks-kulkas-take-all" class="ks-ikan-btn ks-tone-sky">🎒 Ambil Semua Ikan</button>
              <button type="button" id="ks-kulkas-trash" class="ks-ikan-btn ks-span-all ks-tone-danger" style="display: none;">🗑️ Buang Bahan Basi</button>
            </div>
            <div id="ks-bag-ikan-row" class="ks-hud__divider ks-head" style="display: none;">
              <span id="ks-bag-ikan-label" class="ks-soft"></span>
              <button type="button" id="ks-bag-sell-ikan" class="ks-ikan-btn ks-btn-compact ks-tone-ok">💰 Jual</button>
            </div>
          </div>
        </div>

        <!-- PANEL 2: RIWAYAT (Full Daily Log + Timing Stats) -->
        <div id="ks-panel-history" data-panel="history" role="tabpanel" aria-labelledby="ks-tab-history" class="ks-panel-fill" style="display: none;">
          <div class="ks-kpi-grid-2x2 ks-shrink-0">
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Dapat</span>
              <span id="ks-hist-catches" class="ks-kpi-val ks-tone-ok">0</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Gagal</span>
              <span id="ks-hist-losses" class="ks-kpi-val ks-tone-loss">0</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Laba</span>
              <span id="ks-hist-profit" class="ks-kpi-val ks-tone-ok">+0.00</span>
            </div>
            <div id="ks-hist-avg-card" class="ks-kpi" title="Rata-rata waktu mancing per lemparan (termasuk menunggu &amp; tarik)">
              <span class="ks-kpi-lbl">Rata-rata</span>
              <div><span id="ks-hist-avg-time" class="ks-kpi-val ks-tone-warn">-</span><span id="ks-hist-avg-wait" class="ks-kpi-sub"></span></div>
            </div>
          </div>
          <div id="ks-mancing-last" class="ks-card ks-card--flush ks-hist-card">
            <div class="ks-aux ks-aux--semibold">Riwayat Hari Ini: -</div>
          </div>
        </div>

        <!-- PANEL 3: SETTINGS (Grouped & Calm) -->
        <div id="ks-panel-settings" data-panel="settings" role="tabpanel" aria-labelledby="ks-tab-settings" style="display: none;">
          <div class="ks-card">
            <div class="ks-sec-hd"><span>Batas Berhenti</span></div>
            <div class="ks-field-row">
              <select id="ks-opt-stop-rule" class="ks-select ks-grow" title="Tentukan kapan Auto-Mancing berhenti otomatis.">
                <option value="all-full" selected>Jual + Tas Penuh (50/50)</option>
                <option value="sell-full">Jatah Jual Habis (30/30)</option>
                <option value="bait-empty">Umpan Habis</option>
              </select>
            </div>
            <div class="ks-sec-hd ks-mt-8"><span>Metode Jual</span></div>
            <div class="ks-field-row">
              <select id="ks-opt-sell-method" class="ks-select ks-grow" title="Pilih apakah semua ikan langsung dijual atau hanya ikan dengan harga jual >= batas minimum.">
                <option value="all" selected>Jual semua</option>
                <option value="above-min">Jual diatas X, sisanya simpan</option>
              </select>
              <div id="ks-sell-min-wrap" class="ks-field-inline ks-shrink-0" style="display: none;">
                <input type="number" id="ks-opt-sell-min-price" class="ks-select ks-num-md" min="0" max="100" step="0.05" value="1.00" title="Batas harga jual (koin). Contoh: isi 1.0 agar semua ikan > 0.99 (>= 1.00) dijual, sisanya disimpan.">
                <span class="ks-aux">koin</span>
              </div>
            </div>
            <div id="ks-rod-count-wrap" class="ks-mt-8" style="display: none;">
              <div class="ks-sec-hd"><span>Jumlah Joran (Kapal Support)</span></div>
              <select id="ks-opt-rod-count" class="ks-select ks-select-full" title="Pilih jumlah joran yang dipasang (hanya muncul jika kapal mendukung > 1 joran). 1 joran = hemat umpan; 2-3 joran = lebih cepat menyambar tapi konsumsi umpan 2-3× per lemparan.">
                <option value="auto" selected>Auto (1 joran, Laut Lepas maks jika umpan gratis)</option>
                <option value="1">1 Joran (Hemat Umpan)</option>
                <option value="2">2 Joran</option>
                <option value="3">3 Joran (Tercepat)</option>
              </select>
            </div>
            <div id="ks-settings-summary" class="ks-note">
              Jadikan umpan bila ada, selain itu Jual · stop 50/50 penuh.
            </div>
          </div>

          <!-- 7 Core Checkboxes (Zero-Loss selalu aktif & digabung ke deskripsi Auto Gulung) -->
          <div class="ks-card">
            <div class="ks-sec-hd"><span>Otomatisasi Inti</span></div>
            <div class="ks-chk-grid">
              <label class="ks-chk" title="Berlaku di semua aksi: Celup/Lempar (jeda 2.2–3.8s), Sentak (220–380ms), Gulung (acak 29–45% ⇄ 70–85%), Loot (1.4–2.5s), dan koordinat klik acak.">
                <input type="checkbox" id="ks-opt-natural" checked>
                <span>Natural</span>
              </label>
              <label class="ks-chk" title="Izinkan menyimpan ikan ke Tas saat tidak langsung dijual (mis. nilai ≤ modal umpan atau setelah kuota jual habis).">
                <input type="checkbox" id="ks-opt-simpan" checked>
                <span>Auto Simpan</span>
              </label>
              <label class="ks-chk" title="Otomatis menurunkan/melempar kail (Celup di laut dalam, atau Lempar sesuai pilihan Gas Aja / Ternak).">
                <input type="checkbox" id="ks-opt-celup" checked>
                <span>Auto Celup</span>
              </label>
              <label class="ks-chk" title="Otomatis mengemudikan kapal ke spot Ramai (target 5/5 bar) dengan kedalaman terbaik &amp; anti-batas area.">
                <input type="checkbox" id="ks-opt-auto-navigasi" checked>
                <span>Autopilot</span>
              </label>
              <label class="ks-chk" title="Otomatis menyentak kail begitu ikan menyambar (jauh di bawah batas waktu 10 detik server).">
                <input type="checkbox" id="ks-opt-sentak" checked>
                <span>Auto Sentak</span>
              </label>
              <label class="ks-chk" title="Otomatis buang sampah laut (Sandal jepit) dan jual ikan jika tas penuh saat kuota jual masih ada.">
                <input type="checkbox" id="ks-opt-jual-penuh" checked>
                <span>Jual/Sampah</span>
              </label>
              <label class="ks-chk ks-span-all" title="Otomatis menggulung (29–45% ⇄ 70–85% pada Mode Natural) + Zero-Loss aktif permanen: lepas segera di ≥82%/zona merah (anti-putus), anti-kendur ≤15%, dan pulih otomatis bila blur melepas gulungan.">
                <input type="checkbox" id="ks-opt-gulung" checked>
                <span>Auto Gulung <span class="ks-chk-hint">(Zero-Loss aktif)</span></span>
              </label>
            </div>
          </div>

          <!-- Opt-in Belanja & Fitur Kapal -->
          <div class="ks-card">
            <div class="ks-sec-hd"><span>Belanja &amp; Kapal (Opsional)</span></div>
            <div class="ks-chk-grid">
              <label id="ks-opt-auto-umpan-wrap" class="ks-chk" title="Opt-in (default mati): otomatis membeli umpan yang sedang dipilih saat stok habis (khusus mode Ternak selalu membeli Cacing Laut).">
                <input type="checkbox" id="ks-opt-auto-umpan">
                <span class="ks-tone-warn-soft">Auto Umpan</span>
              </label>
              <label class="ks-chk" title="Opt-in (default mati): otomatis membeli upgrade Joran terbaik (Samudra → Tonda → Karang) dan Kotak Pendingin (+slot tas) saat koin cukup.">
                <input type="checkbox" id="ks-opt-auto-upgrade">
                <span class="ks-tone-text">Auto Upgrade</span>
              </label>
              <label id="ks-opt-jaring-lampu-wrap" class="ks-chk ks-span-all" title="Otomatis tebar Jaring untuk umpan gratis harian &amp; nyalakan Lampu Kapal saat malam (18.30–04.30).">
                <input type="checkbox" id="ks-opt-jaring-lampu" checked>
                <span class="ks-tone-ok-soft">Auto Jaring &amp; Lampu Malam</span>
              </label>
              <label class="ks-chk ks-span-all" title="Opt-in (default mati): otomatis memindahkan ikan laut dari Tas ke Kulkas rumah saat ada ikan di Tas.">
                <input type="checkbox" id="ks-opt-auto-kulkas">
                <span class="ks-tone-ice">Auto Pindah Kulkas</span>
              </label>
              <label class="ks-chk ks-span-all" title="Sisakan minimal 1 slot Tas: pindahkan ke Kulkas jika punya &amp; muat, atau makan ikan termurah bila tidak ada/penuh (tidak memakai kuota jual).">
                <input type="checkbox" id="ks-opt-smart-tas">
                <span class="ks-tone-warn-soft">Smart Tas (Kulkas dulu, atau makan termurah)</span>
              </label>
            </div>
          </div>

          <div class="ks-footer-hint">
            Tekan <b>Esc</b> untuk berhenti · Seret tepi/sudut HUD untuk ubah ukuran
          </div>
        </div>
      </div>
    </div>
    <div class="ks-resize-edge ks-resize-w" data-ks-resize="w" title="Geser kiri/kanan untuk ubah lebar"></div>
    <div class="ks-resize-edge ks-resize-e" data-ks-resize="e" title="Geser kiri/kanan untuk ubah lebar"></div>
    <div class="ks-resize-edge ks-resize-s" data-ks-resize="s" title="Geser atas/bawah untuk ubah tinggi"></div>
    <div class="ks-resize-edge ks-resize-sw" data-ks-resize="sw" title="Seret sudut untuk ubah ukuran"></div>
    <div class="ks-resize-edge ks-resize-se" data-ks-resize="se" title="Seret sudut untuk ubah ukuran"></div>
  `;
}
