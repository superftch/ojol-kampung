// Markup HUD Auto Mancing (header, status, tab Ringkasan/Lobby/Ikan/Riwayat/Pengaturan). Murni:
// hanya membangun string; pemasangan elemen, pengikatan tombol, dan pembaruan isi dilakukan
// content script. Satu-satunya nilai dinamis (URL server lobby) di-escape.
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

    <div id="ks-mancing-content" style="display: flex; flex-direction: column; overflow: hidden; flex: 1;">
      <!-- Pinned Hero: Compact Live Status + Inline Start/Stop -->
      <div class="ks-hero">
        <div id="ks-mancing-status-card" class="ks-status-card">
          <div class="ks-hero-row">
            <div class="ks-hero-info">
              <div style="display: flex; align-items: center; gap: 6px;">
                <div id="ks-mancing-status" style="font-size: 12px; font-weight: 800; color: #2dd4bf; overflow-wrap: anywhere;">
                  Siap Memancing
                </div>
                <span id="ks-mancing-live-badge" class="ks-hud__badge ks-live-pill" data-live="false">IDLE</span>
              </div>
              <div id="ks-mancing-detail" class="ks-hud__meta" style="font-size: 12px; color: #9ca3af; margin-top: 2px; line-height: 1.3; overflow-wrap: anywhere;">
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
          <div id="ks-mancing-reel-bars" style="display: none; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255, 255, 255, 0.08);">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
              <div>
                <div style="display: flex; justify-content: space-between; font-size: 12px; color: #9ca3af; margin-bottom: 3px;">
                  <span>Tali</span><b id="ks-reel-tension-val" style="color: #4ade80;">0%</b>
                </div>
                <div class="ks-bar-track"><div id="ks-reel-tension-bar" class="ks-bar-fill" style="background: #4ade80;"></div></div>
              </div>
              <div>
                <div style="display: flex; justify-content: space-between; font-size: 12px; color: #9ca3af; margin-bottom: 3px;">
                  <span>Ikan</span><b id="ks-reel-progress-val" style="color: #2dd4bf;">0%</b>
                </div>
                <div class="ks-bar-track"><div id="ks-reel-progress-bar" class="ks-bar-fill" style="background: #2dd4bf;"></div></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- 5-Tab Switcher: Ringkasan | Lobby | Ikan | Riwayat | Pengaturan -->
      <div class="ks-tabs-wrap">
        <div class="ks-tabs" role="tablist" aria-label="Bagian Auto Mancing" style="grid-template-columns: repeat(5, 1fr);">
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
              <span id="ks-stat-tas" class="ks-kpi-val" style="color: #4ade80;">—</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Jual</span>
              <span id="ks-stat-jual" class="ks-kpi-val" style="color: #fbbf24;">—</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Avg</span>
              <span id="ks-main-avg-time" class="ks-kpi-val" style="color: #fde68a;">-</span>
            </div>
            <button type="button" id="ks-main-profit-row" aria-label="Lihat riwayat laba" class="ks-kpi ks-kpi-clickable" title="Klik untuk buka tab Riwayat &amp; detail waktu mancing">
              <span class="ks-kpi-lbl">Laba</span>
              <span id="ks-mancing-profit" class="ks-kpi-val" style="color: var(--hud-success);">+0.00</span>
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
                <span class="ks-info-val"><span id="ks-stat-hari-ini">—</span> <span style="color: #9ca3af; font-weight: 600;">(<span id="ks-mancing-count">0 ekor</span>)</span></span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Joran</span>
                <span id="ks-stat-joran" class="ks-info-val" style="color: #d1d5db;">—</span>
              </div>
              <div class="ks-info-cell">
                <span class="ks-info-lbl">Umpan</span>
                <span id="ks-stat-umpan" class="ks-info-val">Memuat…</span>
              </div>
            </div>
            <div class="ks-kv" style="margin-top: 4px; padding-top: 4px; border-top: 1px solid rgba(255, 255, 255, 0.06);">
              <span class="ks-info-lbl">Kapal</span>
              <b id="ks-stat-kapal" style="color: #e5e7eb; font-size: 12px; text-align: right;">Memuat…</b>
            </div>
            <div id="ks-stat-fitur-row" class="ks-kv" style="display: none;">
              <span class="ks-info-lbl">Fitur</span>
              <b id="ks-stat-fitur-kapal" style="color: #d1d5db; font-size: 12px;">-</b>
            </div>
          </div>

          <!-- 3. Template (1-Click Presets + Umpan + Plan) -->
          <div class="ks-card">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <span style="font-weight: 800; color: #5eead4; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">Template</span>
              <span id="ks-tpl-badge" style="font-size: 12px; color: #9ca3af; font-weight: 700;">Pilih preset</span>
            </div>
            <div id="ks-tpl-grid" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px;">
              <button type="button" id="ks-tpl-just-go" data-template="just-go" class="ks-tpl-btn" title="Preset Gas Aja: pilih umpan &amp; gaya Celup/Lempar sendiri, full Jual Semua.">Gas Aja</button>
              <button type="button" id="ks-tpl-cumi" data-template="cumi" class="ks-tpl-btn" title="Preset Langsung Cumi: langsung ke laut dalam ≥25m (Celup), full Jual Semua.">Cumi</button>
              <button type="button" id="ks-tpl-ternak" data-template="ternak-ikan" class="ks-tpl-btn" title="Preset Ternak Umpan: Cacing di dangkal (2–10m) kumpul 5 umpan-ikan (2.3×), lalu Celup di ≥25m &amp; Jual Semua.">Ternak</button>
              <button type="button" id="ks-tpl-laut-lepas" data-template="laut-lepas" class="ks-tpl-btn" style="grid-column: 1 / -1;" title="Preset Endgame Laut Lepas: Kapal nelayan atau Kapal besar (termasuk sewaan) + Joran samudra. Umpan-ikan (fallback Cumi), berlayar ke laut lepas ≥50m (marlin/layaran/tuna), Celup &amp; Jual Semua. Memakai semua joran kapal (Kapal nelayan / Kapal besar = 3 joran, 3 umpan per lemparan).">🌊 Laut Lepas · Endgame</button>
            </div>
            <!-- Inline Options untuk Gas Aja (hanya tampil saat Gas Aja aktif) -->
            <div id="ks-just-go-opts" style="display: none; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255, 255, 255, 0.08); gap: 5px; align-items: center;">
              <select id="ks-justgo-umpan" class="ks-select" title="Pilih umpan untuk mode Gas Aja (Auto Umpan juga membeli umpan ini)." style="flex: 1; min-width: 0;">
                <option value="umpan-cacing">Cacing</option>
                <option value="umpan-udang">Udang</option>
                <option value="umpan-cumi" selected>Cumi</option>
                <option value="umpan-ikan">Ikan</option>
              </select>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; flex-shrink: 0;">
                <button type="button" id="ks-justgo-mode-celup" data-cast-mode="celup" class="ks-tpl-btn" title="Mode Celup: turunkan kail lurus ke bawah (ikan besar di laut dalam)." style="padding: 5px 8px; font-size: 12px;">Celup</button>
                <button type="button" id="ks-justgo-mode-lempar" data-cast-mode="lempar" class="ks-tpl-btn" title="Mode Lempar: lempar kail jauh (ikan kecil–sedang)." style="padding: 5px 8px; font-size: 12px;">Lempar</button>
              </div>
            </div>
            <!-- Inline Options untuk Ternak (hanya tampil saat Ternak aktif) -->
            <div id="ks-ternak-opts" style="display: none; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255, 255, 255, 0.08); gap: 6px; align-items: center; justify-content: space-between; flex-wrap: wrap;">
              <div style="display: flex; align-items: center; gap: 4px;">
                <span style="font-size: 12px; color: #9ca3af; font-weight: 700;">Target</span>
                <input type="number" id="ks-ternak-target" class="ks-select" min="0" max="999" step="1" value="5" title="Target stok umpan-ikan. Normal: kumpul X lalu pindah ≥25m. Agresif: berhenti otomatis saat stok mencapai X (0 = tanpa batas)." style="width: 52px; text-align: right; padding: 3px 5px; font-size: 12px;">
                <span style="font-size: 12px; color: #9ca3af;">ikan</span>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; flex-shrink: 0;">
                <button type="button" id="ks-ternak-mode-normal" data-ternak-mode="normal" class="ks-tpl-btn" title="Mode Normal: kumpul sesuai target umpan-ikan lalu Celup di ≥25m &amp; jual ikan." style="padding: 5px 8px; font-size: 12px;">Normal</button>
                <button type="button" id="ks-ternak-mode-agresif" data-ternak-mode="agresif" class="ks-tpl-btn" title="Mode Agresif: terus ternak Cacing di dangkal sampai target tercapai; ikan non-umpan dijual (&gt; modal) atau disimpan agar tidak rugi, dan dibuang bila kuota/tas penuh." style="padding: 5px 8px; font-size: 12px;">Agresif</button>
              </div>
            </div>
            <div id="ks-tpl-desc" style="font-size: 12px; color: #9ca3af; margin-top: 5px; line-height: 1.35;">
              Pilih template di atas untuk langsung mengisi Settings.
            </div>
            <div id="ks-mancing-plan" style="font-size: 12px; color: #9ca3af; margin-top: 5px; padding-top: 5px; border-top: 1px solid rgba(255, 255, 255, 0.07); line-height: 1.4;">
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
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="color: #5eead4; font-weight: 800; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">Sonar</span>
              <b id="ks-mancing-sonar-info" style="color: #4ade80; font-size: 12px;">Membaca...</b>
            </div>
            <div id="ks-mancing-ramai-spots" style="font-size: 12px; color: #d1d5db; margin-top: 5px;">
              Ramai: Memuat peta...
            </div>
          </div>

          <!-- 5. Mode Kapal: Pilot (kemudi sendiri + ajak teman) / Numpang (ikut kapal teman) -->
        </div>

        <!-- PANEL 1B: LOBBY SERVER (Host & Join) -->
        <div id="ks-panel-lobby" data-panel="lobby" role="tabpanel" aria-labelledby="ks-tab-lobby" style="display: none;">
          <div class="ks-card" id="ks-crew-card" style="margin-bottom: 0; font-size: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 6px;">
              <span style="font-weight: 800; color: #5eead4; font-size: 12px; text-transform: uppercase; letter-spacing: 0.4px;">🌐 Lobby</span>
              <span style="display: flex; align-items: center; gap: 6px;">
                <span id="ks-crew-badge" style="font-size: 11px; color: #5eead4; font-weight: 700;"></span>
                <span style="display: flex; flex-direction: column; align-items: flex-end; line-height: 1.15;">
                  <span id="ks-lobby-server-status" style="font-size: 11px; font-weight: 700; color: #9ca3af;">⚪ Belum cek</span>
                  <span id="ks-lobby-conn-mode" style="display: none; font-size: 9px; font-weight: 600; color: #9ca3af;"></span>
                </span>
                <button type="button" id="ks-lobby-scan-btn" class="ks-tpl-btn" title="Ping server &amp; refresh semua lobby" style="padding: 2px 6px; font-size: 11px;">🔄</button>
              </span>
            </div>
            <input type="hidden" id="ks-lobby-server-url" value="${escapeHtml(lobbyServerUrl)}">
            <div id="ks-lobby-invites" style="display: none; margin-bottom: 6px;"></div>
            <div id="ks-crew-lobby-box" style="display: flex; align-items: center; gap: 6px; margin-bottom: 6px;">
              <div id="ks-lobby-host-controls" style="flex-shrink: 0;">
                <button type="button" id="ks-lobby-host-btn" class="ks-tpl-btn" style="background: #0284c7; color: #fff; font-weight: 700; padding: 4px 8px; font-size: 11px;">🏠 Create Lobby</button>
              </div>
              <span id="ks-lobby-divider" style="color: #4b5563; font-size: 12px;">|</span>
              <div id="ks-lobby-guest-controls" style="flex: 1; min-width: 0; display: flex; gap: 4px;">
                <input type="text" id="ks-lobby-code-input" placeholder="Kode Lobby" style="flex: 1; min-width: 0; padding: 3px 6px; font-size: 11px; text-transform: uppercase;">
                <button type="button" id="ks-lobby-join-btn" class="ks-tpl-btn" style="background: #059669; color: #fff; font-weight: 700; padding: 4px 8px; font-size: 11px;">Join</button>
              </div>
            </div>
            <div id="ks-lobby-host-info" style="display: none; margin-bottom: 6px; color: #9ca3af; font-size: 11px;"></div>
            <div id="ks-crew-pilot-panel" style="display: none; margin-bottom: 6px; font-size: 11px; color: #9ca3af; line-height: 1.4;">
              <div id="ks-crew-list"></div>
            </div>
            <div id="ks-crew-numpang-panel" style="display: none; margin-bottom: 6px; font-size: 11px; color: #9ca3af; line-height: 1.4;">
              <div id="ks-crew-numpang-status"></div>
            </div>
            <div id="ks-lobby-guest-info" style="padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); color: #9ca3af; font-size: 11px;">Menunggu daftar lobby...</div>
            <button type="button" id="ks-crew-log-copy" class="ks-tpl-btn" title="Salin log diagnostik Naik bareng (siapa yang mengirim turun, kapan kapten tak terlihat) untuk dicek." style="margin-top: 6px; width: 100%; padding: 4px 6px; font-size: 11px; opacity: 0.75;">📋 Salin log kru</button>
          </div>
        </div>

        <!-- PANEL 2: IKAN (Inventory Tas & Kulkas) -->
        <div id="ks-panel-ikan" data-panel="ikan" role="tabpanel" aria-labelledby="ks-tab-ikan" style="display: none;">
          <div class="ks-card" style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
            <span id="ks-ikan-summary" style="font-size: 12px; color: #d1d5db; font-weight: 700;">Tas: 0/20 · Kulkas: -</span>
            <button type="button" id="ks-ikan-refresh" class="ks-ikan-btn" style="padding: 3px 8px; font-size: 12px;">🔄 Refresh</button>
          </div>
          <div id="ks-ikan-action-status" style="display: none; font-size: 12px; font-weight: 700; margin-bottom: 6px; padding: 5px 7px; border-radius: 7px; background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08);"></div>

          <!-- Inventory Tas -->
          <div class="ks-card">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span id="ks-tas-title" style="font-weight: 800; color: #5eead4; font-size: 12px; text-transform: uppercase;">🎒 Inventory Tas</span>
              <button type="button" id="ks-tas-select-all" class="ks-ikan-btn" style="padding: 2px 7px; font-size: 12px;">Pilih Semua</button>
            </div>
            <div id="ks-tas-list" class="ks-ikan-list ks-scroll">
              <div style="color: #9ca3af; font-size: 12px; text-align: center; padding: 8px 0;">Tas kosong</div>
            </div>
            <div class="ks-ikan-actions">
              <button type="button" id="ks-tas-sell-sel" class="ks-ikan-btn" style="color: #86efac;">💰 Jual Dipilih</button>
              <button type="button" id="ks-tas-sell-all" class="ks-ikan-btn" style="color: #4ade80;">💰 Jual Semua</button>
              <button type="button" id="ks-tas-eat-sel" class="ks-ikan-btn" style="color: #fde68a;">🔥 Makan Dipilih</button>
              <button type="button" id="ks-tas-eat-all" class="ks-ikan-btn" style="color: #fbbf24;">🔥 Makan Semua</button>
              <button type="button" id="ks-tas-to-kulkas" class="ks-ikan-btn" style="grid-column: 1 / -1; color: #67e8f9;">🧊 Pindah Semua ke Kulkas</button>
            </div>
          </div>

          <!-- Inventory Kulkas -->
          <div class="ks-card" style="margin-bottom: 0;">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span style="font-weight: 800; color: #67e8f9; font-size: 12px; text-transform: uppercase;">🧊 Inventory Kulkas</span>
              <span id="ks-kulkas-badge" style="font-size: 12px; color: #9ca3af; font-weight: 700;">Belum dimuat</span>
            </div>
            <div id="ks-kulkas-list" class="ks-ikan-list ks-scroll">
              <div style="color: #9ca3af; font-size: 12px; text-align: center; padding: 8px 0;">Klik Refresh atau buka tab ini</div>
            </div>
            <div class="ks-ikan-actions">
              <button type="button" id="ks-kulkas-take-sel" class="ks-ikan-btn" style="color: #93c5fd;">🎒 Ambil Dipilih</button>
              <button type="button" id="ks-kulkas-take-all" class="ks-ikan-btn" style="color: #60a5fa;">🎒 Ambil Semua Ikan</button>
              <button type="button" id="ks-kulkas-trash" class="ks-ikan-btn" style="grid-column: 1 / -1; display: none; color: #fca5a5;">🗑️ Buang Bahan Basi</button>
            </div>
            <div id="ks-bag-ikan-row" style="display: none; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08); align-items: center; justify-content: space-between; gap: 6px;">
              <span id="ks-bag-ikan-label" style="font-size: 12px; color: #d1d5db;"></span>
              <button type="button" id="ks-bag-sell-ikan" class="ks-ikan-btn" style="color: #4ade80; padding: 3px 8px;">💰 Jual</button>
            </div>
          </div>
        </div>

        <!-- PANEL 2: RIWAYAT (Full Daily Log + Timing Stats) -->
        <div id="ks-panel-history" data-panel="history" role="tabpanel" aria-labelledby="ks-tab-history" style="display: none; flex-direction: column; flex: 1; min-height: 0;">
          <div class="ks-kpi-grid-2x2" style="flex-shrink: 0;">
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Dapat</span>
              <span id="ks-hist-catches" class="ks-kpi-val" style="color: #4ade80;">0</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Gagal</span>
              <span id="ks-hist-losses" class="ks-kpi-val" style="color: #f87171;">0</span>
            </div>
            <div class="ks-kpi">
              <span class="ks-kpi-lbl">Laba</span>
              <span id="ks-hist-profit" class="ks-kpi-val" style="color: #4ade80;">+0.00</span>
            </div>
            <div id="ks-hist-avg-card" class="ks-kpi" title="Rata-rata waktu mancing per lemparan (termasuk menunggu &amp; tarik)">
              <span class="ks-kpi-lbl">Rata-rata</span>
              <div><span id="ks-hist-avg-time" class="ks-kpi-val" style="color: #fbbf24;">-</span><span id="ks-hist-avg-wait" class="ks-kpi-sub"></span></div>
            </div>
          </div>
          <div id="ks-mancing-last" class="ks-card" style="margin-bottom: 0; padding: 6px 7px; flex: 1; min-height: 0; display: flex; flex-direction: column;">
            <div style="color: #9ca3af; font-weight: 600; font-size: 12px;">Riwayat Hari Ini: -</div>
          </div>
        </div>

        <!-- PANEL 3: SETTINGS (Grouped & Calm) -->
        <div id="ks-panel-settings" data-panel="settings" role="tabpanel" aria-labelledby="ks-tab-settings" style="display: none;">
          <div class="ks-card">
            <div class="ks-sec-hd"><span>Batas Berhenti</span></div>
            <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 5px;">
              <select id="ks-opt-stop-rule" class="ks-select" title="Tentukan kapan Auto-Mancing berhenti otomatis." style="flex: 1;">
                <option value="all-full" selected>Jual + Tas Penuh (50/50)</option>
                <option value="sell-full">Jatah Jual Habis (30/30)</option>
                <option value="bait-empty">Umpan Habis</option>
              </select>
            </div>
            <div class="ks-sec-hd" style="margin-top: 8px;"><span>Metode Jual</span></div>
            <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 5px;">
              <select id="ks-opt-sell-method" class="ks-select" title="Pilih apakah semua ikan langsung dijual atau hanya ikan dengan harga jual >= batas minimum." style="flex: 1; min-width: 0;">
                <option value="all" selected>Jual semua</option>
                <option value="above-min">Jual diatas X, sisanya simpan</option>
              </select>
              <div id="ks-sell-min-wrap" style="display: none; align-items: center; gap: 4px; flex-shrink: 0;">
                <input type="number" id="ks-opt-sell-min-price" class="ks-select" min="0" max="100" step="0.05" value="1.00" title="Batas harga jual (koin). Contoh: isi 1.0 agar semua ikan > 0.99 (>= 1.00) dijual, sisanya disimpan." style="width: 68px; text-align: right;">
                <span style="font-size: 12px; color: #9ca3af;">koin</span>
              </div>
            </div>
            <div id="ks-rod-count-wrap" style="display: none; margin-top: 8px;">
              <div class="ks-sec-hd"><span>Jumlah Joran (Kapal Support)</span></div>
              <select id="ks-opt-rod-count" class="ks-select" title="Pilih jumlah joran yang dipasang (hanya muncul jika kapal mendukung > 1 joran). 1 joran = hemat umpan; 2-3 joran = lebih cepat menyambar tapi konsumsi umpan 2-3× per lemparan." style="width: 100%; margin-bottom: 4px;">
                <option value="auto" selected>Auto (1 joran, Laut Lepas maks jika umpan gratis)</option>
                <option value="1">1 Joran (Hemat Umpan)</option>
                <option value="2">2 Joran</option>
                <option value="3">3 Joran (Tercepat)</option>
              </select>
            </div>
            <div id="ks-settings-summary" style="font-size: 12px; color: #9ca3af; line-height: 1.35;">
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
              <label class="ks-chk" style="grid-column: 1 / -1;" title="Otomatis menggulung (29–45% ⇄ 70–85% pada Mode Natural) + Zero-Loss aktif permanen: lepas segera di ≥82%/zona merah (anti-putus), anti-kendur ≤15%, dan pulih otomatis bila blur melepas gulungan.">
                <input type="checkbox" id="ks-opt-gulung" checked>
                <span>Auto Gulung <span style="font-size: 12px; color: #5eead4; opacity: 0.9;">(Zero-Loss aktif)</span></span>
              </label>
            </div>
          </div>

          <!-- Opt-in Belanja & Fitur Kapal -->
          <div class="ks-card">
            <div class="ks-sec-hd"><span>Belanja &amp; Kapal (Opsional)</span></div>
            <div class="ks-chk-grid">
              <label id="ks-opt-auto-umpan-wrap" class="ks-chk" title="Opt-in (default mati): otomatis membeli umpan yang sedang dipilih saat stok habis (khusus mode Ternak selalu membeli Cacing Laut).">
                <input type="checkbox" id="ks-opt-auto-umpan">
                <span style="color: #fde68a;">Auto Umpan</span>
              </label>
              <label class="ks-chk" title="Opt-in (default mati): otomatis membeli upgrade Joran terbaik (Samudra → Tonda → Karang) dan Kotak Pendingin (+slot tas) saat koin cukup.">
                <input type="checkbox" id="ks-opt-auto-upgrade">
                <span style="color: #e5e7eb;">Auto Upgrade</span>
              </label>
              <label id="ks-opt-jaring-lampu-wrap" class="ks-chk" title="Otomatis tebar Jaring untuk umpan gratis harian &amp; nyalakan Lampu Kapal saat malam (18.30–04.30)." style="grid-column: 1 / -1;">
                <input type="checkbox" id="ks-opt-jaring-lampu" checked>
                <span style="color: #86efac;">Auto Jaring &amp; Lampu Malam</span>
              </label>
              <label class="ks-chk" title="Opt-in (default mati): otomatis memindahkan ikan laut dari Tas ke Kulkas rumah saat ada ikan di Tas." style="grid-column: 1 / -1;">
                <input type="checkbox" id="ks-opt-auto-kulkas">
                <span style="color: #67e8f9;">Auto Pindah Kulkas</span>
              </label>
              <label class="ks-chk" title="Sisakan minimal 1 slot Tas: pindahkan ke Kulkas jika punya &amp; muat, atau makan ikan termurah bila tidak ada/penuh (tidak memakai kuota jual)." style="grid-column: 1 / -1;">
                <input type="checkbox" id="ks-opt-smart-tas">
                <span style="color: #fde68a;">Smart Tas (Kulkas dulu, atau makan termurah)</span>
              </label>
            </div>
          </div>

          <div style="font-size: 12px; color: #6b7280; text-align: center; padding-top: 2px;">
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
