// KampungSebelah - Asisten & Radar Sniper Airsoft (v2.0.0)
// HUD informasi & radar/sniper 3D untuk /airsoft (mirip Berburu):
// sisa waktu tiket, keadaan lapangan, ronde/skor/peluru, pengingat, riwayat,
// serta Radar Lawan/Sasaran, cek LOS rintangan, ESP 2D, Chams 3D, Auto-Bidik, & Auto-Tembak.
//
// Modul ini tidak melakukan pembelian tiket, pembuatan token WS, atau pembayaran QRIS.
// Bukti endpoint & data-testid: docs/http-endpoints.md bagian "Bukti Lapangan Airsoft".

(function (root, factory) {
  const exportsObj = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = exportsObj;
  }
  if (root) {
    root.__KS_AIRSOFT_ENGINE__ = exportsObj;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  // Angka dari config bundle 0-o_ktygygnmk.js modul 898886 (30 Nov 2026).
  const AIRSOFT_RULES = Object.freeze({
    tiketMilli: 5000,
    tiketMenit: 60,
    perTim: 5,
    rondeMenang: 3,
    rondeMaks: 7,
    rondeDetik: 120,
    magasin: 30,
    isiUlangMs: 2000,
    diamOutDetik: 45,
    jarakMaks: 60
  });

  const TEAM_NAMES = ["Merah", "Biru"];
  const HISTORY_MAX = 30;

  function isAirsoftPath(pathname) {
    return /^\/airsoft\/?$/.test(String(pathname || ""));
  }

  function toNum(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  /**
   * Ringkas respons GET /api/airsoft untuk HUD.
   */
  function summarizeLoket(data, nowMs, clockOffsetMs = 0) {
    if (!data || typeof data !== "object") return null;
    const harga = data.harga || {};
    const hangusMs = data.tiket && data.tiket.hangus ? Date.parse(data.tiket.hangus) : NaN;
    // clockOffsetMs = serverTime - jam lokal saat respons diterima (lihat serverClockOffset).
    const serverNow = toNum(nowMs) + toNum(clockOffsetMs);
    const sisaMs = Number.isFinite(hangusMs) ? Math.max(0, hangusMs - serverNow) : 0;
    const ruang = data.ruang || null;
    let ruangText = "Lapangan belum terhubung";
    if (ruang) {
      const skor = Array.isArray(ruang.skor) ? ruang.skor : [0, 0];
      if (ruang.st === "main") {
        ruangText = `Laga ronde ${toNum(ruang.ronde)}: Merah ${toNum(skor[0])} - Biru ${toNum(skor[1])}`;
      } else if (toNum(ruang.merah) + toNum(ruang.biru) === 0) {
        ruangText = "Lapangan kosong";
      } else {
        ruangText = `Ruang tunggu: ${toNum(ruang.merah)} Merah, ${toNum(ruang.biru)} Biru`;
        if (toNum(ruang.tunggu) > 0) ruangText += `, ${toNum(ruang.tunggu)} antre`;
      }
    }
    const papan = Array.isArray(data.papan) ? data.papan : [];
    const saya = papan.findIndex((p) => p && p.saya);
    return {
      aktif: data.aktif !== false,
      bisaBeli: data.bisaBeli !== false,
      hargaKoin: toNum(harga.tiketMilli, AIRSOFT_RULES.tiketMilli) / 1000,
      menit: toNum(harga.menit, AIRSOFT_RULES.tiketMenit),
      tiketAktif: sisaMs > 0,
      tiketSisaMs: sisaMs,
      tiketSisaMenit: Math.ceil(sisaMs / 60000),
      ruangText,
      papanSaya: saya >= 0
        ? { rank: saya + 1, menang: toNum(papan[saya].mg), laga: toNum(papan[saya].lg), kena: toNum(papan[saya].kn) }
        : null
    };
  }

  /**
   * Selisih jam server vs lokal dari field `serverTime` GET /api/airsoft (terlihat live 30 Nov 2026).
   * Selisih kecil (< 1 dtk) atau data tidak valid dianggap 0.
   */
  function serverClockOffset(serverTime, localNowMs) {
    const s = typeof serverTime === "number" ? serverTime : Date.parse(String(serverTime || ""));
    if (!Number.isFinite(s)) return 0;
    const off = s - toNum(localNowMs);
    return Math.abs(off) < 1000 ? 0 : off;
  }

  /**
   * True bila tiket masih aktif tetapi sisa waktunya <= warnMinutes dan belum diingatkan.
   */
  function ticketAlertDue(sisaMs, warnMinutes, alreadyWarned) {
    if (alreadyWarned) return false;
    const warnMs = Math.max(0, toNum(warnMinutes)) * 60000;
    return warnMs > 0 && sisaMs > 0 && sisaMs <= warnMs;
  }

  function formatSisa(ms) {
    const total = Math.max(0, Math.floor(toNum(ms) / 1000));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  /**
   * Teks chip peluru: "12 / 30" atau "Mengisi…".
   */
  function parsePeluruText(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (/mengisi/i.test(t)) return { peluru: null, magasin: AIRSOFT_RULES.magasin, mengisi: true };
    const m = t.match(/(\d+)\s*\/\s*(\d+)/);
    if (!m) return null;
    return { peluru: Number(m[1]), magasin: Number(m[2]), mengisi: false };
  }

  /**
   * Layar akhir laga: judul "Tim Merah menang!" / "Laga seri", skor "3 : 1".
   */
  function parseAkhir(titleText, skorText) {
    const title = String(titleText || "");
    let mng = null;
    if (/seri/i.test(title)) mng = -1;
    else if (/merah/i.test(title)) mng = 0;
    else if (/biru/i.test(title)) mng = 1;
    const m = String(skorText || "").match(/(\d+)\s*:\s*(\d+)/);
    const sk = m ? [Number(m[1]), Number(m[2])] : null;
    if (mng === null && !sk) return null;
    return { mng, sk };
  }

  function matchOutcome(mng, myTeam) {
    if (mng === -1) return "seri";
    if ((mng === 0 || mng === 1) && (myTeam === 0 || myTeam === 1)) {
      return mng === myTeam ? "menang" : "kalah";
    }
    return "?";
  }

  /**
   * Tambah laga ke riwayat (terbaru di depan). Abaikan duplikat layar akhir yang sama
   * (skor & pemenang sama dalam 90 detik).
   */
  function recordMatch(history, entry, max = HISTORY_MAX) {
    const list = Array.isArray(history) ? history.slice() : [];
    if (!entry || typeof entry !== "object") return list;
    const last = list[0];
    if (
      last &&
      last.mng === entry.mng &&
      JSON.stringify(last.sk) === JSON.stringify(entry.sk) &&
      Math.abs(toNum(entry.t) - toNum(last.t)) < 90000
    ) {
      return list;
    }
    list.unshift(entry);
    return list.slice(0, Math.max(1, max));
  }

  function summarizeHistory(history) {
    const out = { menang: 0, kalah: 0, seri: 0, lain: 0, total: 0, winRate: 0 };
    for (const h of Array.isArray(history) ? history : []) {
      out.total++;
      if (h && h.hasil === "menang") out.menang++;
      else if (h && h.hasil === "kalah") out.kalah++;
      else if (h && h.hasil === "seri") out.seri++;
      else out.lain++;
    }
    const decided = out.menang + out.kalah;
    out.winRate = decided > 0 ? Math.round((out.menang / decided) * 100) : 0;
    return out;
  }

  /**
   * Arah relatif terhadap hadap pemain saat ini (airsoft: h = atan2(dz, dx), +Z = kanan).
   */
  function computeRelativeDirection(relAngle) {
    const a = toNum(relAngle, 0);
    if (Math.abs(a) < Math.PI / 4) return "⬆ Depan";
    if (Math.abs(a) > (3 * Math.PI) / 4) return "⬇ Belakang";
    return a > 0 ? "➡ Kanan" : "⬅ Kiri";
  }

  /**
   * Pilih target terbaik: utamakan yang punya Line-of-Sight (LOS) dan dalam jarak tembak, lalu terdekat.
   */
  function selectBestTarget(targets, maxRange = AIRSOFT_RULES.jarakMaks) {
    if (!Array.isArray(targets) || targets.length === 0) return null;
    const valid = targets.filter((t) => t && t.hidup !== false && toNum(t.dist, Infinity) <= maxRange);
    if (valid.length === 0) return null;
    const sorted = valid.slice().sort((a, b) => {
      if (!!a.los !== !!b.los) return a.los ? -1 : 1;
      return toNum(a.dist, Infinity) - toNum(b.dist, Infinity);
    });
    return sorted[0];
  }

  /**
   * Putuskan aksi tempur otomatis dari snapshot 3D + konfigurasi.
   */
  function decideAirsoftCombat(snap3d, cfg = {}) {
    if (!snap3d || !snap3d.ready || snap3d.st !== "main" || !snap3d.hidup || snap3d.fase === "siap") {
      return { action: "idle", target: null, reason: "siaga" };
    }
    if (cfg.autoReload && !snap3d.reloading && toNum(snap3d.peluru, 0) <= 0) {
      return { action: "reload", target: null, reason: "peluru_habis" };
    }
    const target = selectBestTarget(snap3d.targets, AIRSOFT_RULES.jarakMaks);
    if (!target) {
      return { action: "idle", target: null, reason: "tidak_ada_target" };
    }
    const zona = cfg.aimZona === "kepala" ? "kepala" : "dada";
    if (cfg.autoAim && target.los) {
      if (cfg.autoShoot && !snap3d.reloading && toNum(snap3d.peluru, 0) > 0) {
        return { action: "aim_shoot", target, zona, reason: "tembak_los" };
      }
      return { action: "aim", target, zona, reason: "bidik_los" };
    }
    return { action: "idle", target, reason: target.los ? "manual" : "terhalang" };
  }

  /**
   * Baca keadaan halaman airsoft dari DOM (data-testid dari bundle 41vz3nrt05-e7.js).
   * `doc` cukup punya querySelector (memudahkan tes dengan objek palsu).
   */
  function readSnapshot(doc) {
    if (!doc || typeof doc.querySelector !== "function") return null;
    const rootEl = doc.querySelector('[data-testid="airsoft"]');
    if (!rootEl) return null;
    const attr = (el, name) => (el && typeof el.getAttribute === "function" ? el.getAttribute(name) : null);
    const text = (sel) => {
      const el = doc.querySelector(sel);
      return el ? String(el.textContent || "").trim() : null;
    };
    const skor0 = text('[data-testid="airsoft-skor-0"]');
    const skor1 = text('[data-testid="airsoft-skor-1"]');
    const mine = doc.querySelector('[data-testid="airsoft-skor"] [data-saya]');
    const myTeamAttr = attr(mine, "data-tim");
    const akhirEl = doc.querySelector('[data-testid="airsoft-akhir"]');
    let akhir = null;
    if (akhirEl && typeof akhirEl.querySelector === "function") {
      const h2 = akhirEl.querySelector("h2");
      const b = akhirEl.querySelector("b");
      akhir = parseAkhir(h2 ? h2.textContent : "", b ? b.textContent : "");
    }
    const hitung = text('[data-testid="airsoft-hitung"] b');
    const sinyal = text('[data-testid="airsoft-sinyal"]');
    return {
      tahap: attr(rootEl, "data-tahap") || "loket",
      st: attr(rootEl, "data-st"),
      fase: attr(rootEl, "data-fase"),
      skor: skor0 != null && skor1 != null ? [toNum(skor0), toNum(skor1)] : null,
      myTeam: myTeamAttr === "0" ? 0 : myTeamAttr === "1" ? 1 : null,
      waktu: text('[data-testid="airsoft-waktu"]'),
      peluru: parsePeluruText(text('[data-testid="airsoft-peluru"]')),
      sinyalMs: sinyal ? toNum((sinyal.match(/(\d+)/) || [])[1], null) : null,
      mulaiDetik: hitung != null ? toNum(hitung, null) : null,
      menonton: text('[data-testid="airsoft-menonton"]'),
      latihan: text('[data-testid="airsoft-latihan-skor"] strong'),
      akhir
    };
  }

  // ==========================================
  // RUNTIME BROWSER (HUD)
  // ==========================================

  if (typeof window !== "undefined" && typeof document !== "undefined" && !globalThis.__KS_TEST_MODE__) {
    const SETTINGS_KEY = "ks_airsoft_helper_v1";
    const HISTORY_KEY = "ks_airsoft_history_v1";
    const VISIBLE_KEY = "ks_airsoft_hud_visible";
    const LOKET_POLL_MS = 60000;

    let cfg = {
      pollLoket: true,
      warnMinutes: 5,
      beep: true,
      notifyStart: true,
      esp2d: false,
      chams3d: false,
      autoAim: false,
      autoShoot: false,
      autoReload: true,
      aimZona: "dada"
    };
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      if (saved && typeof saved === "object") cfg = { ...cfg, ...saved };
    } catch {}
    let history = [];
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      if (Array.isArray(saved)) history = saved;
    } catch {}

    let hud = null;
    let visible = false;
    let loket = null;
    let loketErr = null;
    let clockOffset = 0;
    let lastPoll = 0;
    let warnedTicketId = null;
    let lastTicketId = null;
    let lastMyTeam = null;
    let lastAkhirKey = null;
    let lastMulai = null;
    let baseTitle = null;
    let titleTimer = 0;
    let injectorLoaded = false;
    let snap3d = null;
    let lastAimSent = null;
    let lastShootSent = false;

    function sendCmd(detail) {
      window.dispatchEvent(new CustomEvent("ks_airsoft_cmd", { detail }));
    }

    function ensureInjected() {
      if (injectorLoaded || !isAirsoftPath(location.pathname)) return;
      if (typeof chrome === "undefined" || !chrome.runtime?.getURL) return;
      injectorLoaded = true;
      try {
        const s = document.createElement("script");
        s.src = chrome.runtime.getURL("airsoft-inject.js");
        s.onload = function () {
          this.remove();
          sendCmd({ action: "setVisual", esp2d: !!cfg.esp2d, chams3d: !!cfg.chams3d });
        };
        (document.head || document.documentElement).appendChild(s);
      } catch (e) {
        injectorLoaded = false;
        console.warn("[AirsoftRadar] Failed to inject airsoft-inject.js:", e);
      }
    }

    function saveCfg() {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg)); } catch {}
    }
    function saveHistory() {
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); } catch {}
    }
    function esc(s) {
      return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    function beep() {
      if (!cfg.beep) return;
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = 880;
        gain.gain.value = 0.08;
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
        osc.onended = () => ctx.close().catch(() => {});
      } catch {}
    }

    function alertUser(msg) {
      beep();
      if (document.visibilityState !== "hidden") return;
      if (baseTitle == null) baseTitle = document.title;
      clearInterval(titleTimer);
      let on = false;
      titleTimer = setInterval(() => {
        on = !on;
        document.title = on ? `🔔 ${msg}` : baseTitle;
      }, 1000);
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && baseTitle != null) {
        clearInterval(titleTimer);
        document.title = baseTitle;
        baseTitle = null;
      }
    });

    async function pollLoket(force = false) {
      if (!force && (!cfg.pollLoket || Date.now() - lastPoll < LOKET_POLL_MS)) return;
      lastPoll = Date.now();
      try {
        const res = await fetch("/api/airsoft", { credentials: "same-origin", cache: "no-store" });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          loketErr = data?.error?.message || `HTTP ${res.status}`;
          return;
        }
        loket = data;
        clockOffset = serverClockOffset(data && data.serverTime, Date.now());
        loketErr = null;
      } catch (e) {
        loketErr = String(e?.message || e);
      }
    }

    function setupDraggable(el, handle, storageKey) {
      let dragging = false;
      let sx = 0, sy = 0, ox = 0, oy = 0;
      try {
        const pos = JSON.parse(localStorage.getItem(storageKey) || "null");
        if (pos && typeof pos.left === "number" && typeof pos.top === "number") {
          el.style.left = `${Math.max(8, Math.min(window.innerWidth - 60, pos.left))}px`;
          el.style.top = `${Math.max(8, Math.min(window.innerHeight - 60, pos.top))}px`;
          el.style.right = "auto";
        }
      } catch {}
      handle.addEventListener("mousedown", (e) => {
        if (e.target.tagName === "BUTTON") return;
        dragging = true;
        const r = el.getBoundingClientRect();
        sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
        el.style.right = "auto";
        e.preventDefault();
        e.stopPropagation();
      });
      window.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        el.style.left = `${Math.max(8, Math.min(window.innerWidth - 60, ox + (e.clientX - sx)))}px`;
        el.style.top = `${Math.max(8, Math.min(window.innerHeight - 40, oy + (e.clientY - sy)))}px`;
      });
      window.addEventListener("mouseup", () => {
        if (!dragging) return;
        dragging = false;
        const r = el.getBoundingClientRect();
        try { localStorage.setItem(storageKey, JSON.stringify({ left: r.left, top: r.top })); } catch {}
      });
    }

    function createHUD() {
      if (hud || !document.body) return;
      hud = document.createElement("div");
      hud.id = "ks-airsoft-hud";
      hud.className = "ks-hud";
      hud.setAttribute?.("aria-labelledby", "ks-airsoft-hud-title");
      hud.setAttribute?.("role", "region");
      hud.style.cssText = "position:fixed;--hud-top:min(90px, 18dvh);top:var(--hud-top);right:var(--hud-gutter, 18px);width:300px;z-index:999998;display:none;";
      // Klik di HUD tidak boleh ikut menembak / mengunci pointer di kanvas game.
      ["pointerdown", "mousedown", "click", "touchstart"].forEach((ev) =>
        hud.addEventListener(ev, (e) => e.stopPropagation())
      );
      hud.innerHTML = `
        <header id="ks-as-header" class="ks-hud__header">
          <div class="ks-hud__heading">
            <h2 id="ks-airsoft-hud-title" class="ks-hud__title">Radar Airsoft</h2>
          </div>
          <div class="ks-hud__tools">
            <button id="ks-as-min" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-as-body" aria-expanded="true"></button>
            <button id="ks-as-close" class="ks-hud__icon" type="button" aria-label="Sembunyikan panel">×</button>
          </div>
        </header>
        <div id="ks-as-body" class="ks-hud__body">
          <div id="ks-as-tiket" style="font-weight:bold;color:#facc15;margin-bottom:4px;">🎟 Tiket: -</div>
          <div id="ks-as-ruang" style="color:var(--hud-muted);margin-bottom:6px;">-</div>
          <div id="ks-as-laga" style="font-size:12px;background:var(--hud-surface);padding:5px 7px;border-radius:5px;margin-bottom:6px;line-height:1.45;" role="status">-</div>
          <div style="border-top:1px solid var(--hud-control);padding-top:6px;margin-bottom:6px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <span style="font-weight:bold;color:#4ade80;font-size:12px;">🎯 Radar & Sniper 3D</span>
              <span id="ks-as-3d-status" style="font-size:12px;color:var(--hud-muted);">Menunggu arena...</span>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:3px 6px;font-size:12px;color:var(--hud-muted);margin-bottom:5px;">
              <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-esp2d" style="margin:0;"> ESP 2D</label>
              <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-chams3d" style="margin:0;"> Chams 3D</label>
              <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-autoaim" style="margin:0;"> Auto-Bidik</label>
              <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-autoshoot" style="margin:0;"> Auto-Tembak</label>
              <label style="display:flex;gap:5px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-autoreload" style="margin:0;"> Auto-Reload</label>
              <label style="display:flex;gap:4px;align-items:center;">Target:
                <select id="ks-as-zona">
                  <option value="dada">Dada</option>
                  <option value="kepala">Kepala</option>
                </select>
              </label>
            </div>
            <div id="ks-as-radar-list" style="max-height:115px;overflow-y:auto;background:var(--hud-surface);border-radius:5px;padding:4px 6px;font-size:12px;line-height:1.45;color:var(--hud-muted);">
              Belum ada target terdeteksi.
            </div>
          </div>
          <div id="ks-as-rekap" style="color:var(--hud-muted);font-size:12px;margin-bottom:6px;">-</div>
          <div style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--hud-muted);margin-bottom:6px;">
            <label style="display:flex;gap:6px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-poll" style="margin:0;"> Pantau loket (GET tiap 60 dtk)</label>
            <label style="display:flex;gap:6px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-start" style="margin:0;"> Ingatkan saat laga akan mulai</label>
            <label style="display:flex;gap:6px;align-items:center;cursor:pointer;"><input type="checkbox" id="ks-as-beep" style="margin:0;"> Bunyi pengingat</label>
            <label style="display:flex;gap:6px;align-items:center;">Ingatkan tiket sisa
              <input type="number" id="ks-as-warn" min="0" max="60" style="width:42px;background:var(--hud-surface);color:var(--hud-text);border:1px solid var(--hud-control);border-radius:4px;padding:1px 3px;"> menit</label>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="ks-as-refresh" style="flex:1;cursor:pointer;" class="ks-hud__primary">🔄 Cek loket</button>
            <button type="button" id="ks-as-reset" style="cursor:pointer;">Hapus riwayat</button>
          </div>
        </div>
      `;
      document.body.appendChild(hud);
      setupDraggable(hud, hud.querySelector("#ks-as-header"), "ks_hud_pos_airsoft");

      const $ = (id) => hud.querySelector(`#${id}`);
      $("ks-as-poll").checked = !!cfg.pollLoket;
      $("ks-as-start").checked = !!cfg.notifyStart;
      $("ks-as-beep").checked = !!cfg.beep;
      $("ks-as-warn").value = String(cfg.warnMinutes);
      $("ks-as-esp2d").checked = !!cfg.esp2d;
      $("ks-as-chams3d").checked = !!cfg.chams3d;
      $("ks-as-autoaim").checked = !!cfg.autoAim;
      $("ks-as-autoshoot").checked = !!cfg.autoShoot;
      $("ks-as-autoreload").checked = !!cfg.autoReload;
      $("ks-as-zona").value = cfg.aimZona === "kepala" ? "kepala" : "dada";

      $("ks-as-esp2d").onchange = (e) => {
        cfg.esp2d = !!e.target.checked;
        saveCfg();
        sendCmd({ action: "setVisual", esp2d: cfg.esp2d, chams3d: !!cfg.chams3d });
      };
      $("ks-as-chams3d").onchange = (e) => {
        cfg.chams3d = !!e.target.checked;
        saveCfg();
        sendCmd({ action: "setVisual", esp2d: !!cfg.esp2d, chams3d: cfg.chams3d });
      };
      $("ks-as-autoaim").onchange = (e) => {
        cfg.autoAim = !!e.target.checked;
        saveCfg();
        if (!cfg.autoAim) {
          lastAimSent = null;
          lastShootSent = false;
          sendCmd({ action: "stopAim" });
        }
      };
      $("ks-as-autoshoot").onchange = (e) => {
        cfg.autoShoot = !!e.target.checked;
        saveCfg();
        if (!cfg.autoShoot && lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
      };
      $("ks-as-autoreload").onchange = (e) => {
        cfg.autoReload = !!e.target.checked;
        saveCfg();
      };
      $("ks-as-zona").onchange = (e) => {
        cfg.aimZona = e.target.value === "kepala" ? "kepala" : "dada";
        saveCfg();
      };
      $("ks-as-poll").onchange = (e) => { cfg.pollLoket = !!e.target.checked; saveCfg(); };
      $("ks-as-start").onchange = (e) => { cfg.notifyStart = !!e.target.checked; saveCfg(); };
      $("ks-as-beep").onchange = (e) => { cfg.beep = !!e.target.checked; saveCfg(); };
      $("ks-as-warn").onchange = (e) => {
        cfg.warnMinutes = Math.max(0, Math.min(60, Math.round(toNum(e.target.value, 5))));
        e.target.value = String(cfg.warnMinutes);
        saveCfg();
      };
      $("ks-as-refresh").onclick = () => { pollLoket(true).then(render); };
      $("ks-as-reset").onclick = () => {
        if (!window.confirm("Hapus riwayat laga airsoft di browser ini?")) return;
        history = [];
        saveHistory();
        render();
      };
      let minimized = false;
      $("ks-as-min").onclick = () => {
        minimized = !minimized;
        $("ks-as-body").style.display = minimized ? "none" : "block";
        $("ks-as-min").ariaExpanded = String(!minimized);
      };
      $("ks-as-close").onclick = () => {
        setVisible(false);
        if (typeof chrome !== "undefined" && chrome.storage?.local) chrome.storage.local.set({ [VISIBLE_KEY]: false });
      };
    }

    function render(snap) {
      if (!hud || hud.style.display === "none") return;
      const $ = (id) => hud.querySelector(`#${id}`);
      const sum = summarizeLoket(loket, Date.now(), clockOffset);
      if (sum) {
        $("ks-as-tiket").textContent = !sum.aktif
          ? "🎟 Lapangan sedang ditutup"
          : sum.tiketAktif
            ? `🎟 Tiket aktif, sisa ${formatSisa(sum.tiketSisaMs)}`
            : `🎟 Tidak ada tiket (${sum.hargaKoin} koin / ${sum.menit} menit)`;
        $("ks-as-ruang").textContent = sum.ruangText + (sum.papanSaya ? ` · Papan #${sum.papanSaya.rank} (${sum.papanSaya.menang}/${sum.papanSaya.laga} menang)` : "");
      } else {
        $("ks-as-tiket").textContent = loketErr ? `🎟 Loket: ${loketErr}` : "🎟 Tiket: belum dicek";
        $("ks-as-ruang").textContent = "-";
      }
      const s = snap || readSnapshot(document);
      const lines = [];
      if (s) {
        lines.push(`Tahap: ${s.tahap}${s.st ? ` · ${s.st}` : ""}${s.fase ? `/${s.fase}` : ""}`);
        if (s.mulaiDetik != null) lines.push(`Laga mulai ${s.mulaiDetik} dtk lagi`);
        if (s.skor) {
          const tim = s.myTeam != null ? TEAM_NAMES[s.myTeam] : "?";
          lines.push(`Skor Merah ${s.skor[0]} - ${s.skor[1]} Biru · Tim: ${tim}`);
        }
        if (s.waktu) lines.push(`Waktu: ${s.waktu}`);
        if (s.peluru) lines.push(s.peluru.mengisi ? "Peluru: mengisi…" : `Peluru: ${s.peluru.peluru}/${s.peluru.magasin}${s.peluru.peluru <= 5 ? " ⚠ isi ulang (R)" : ""}`);
        if (s.sinyalMs != null) lines.push(`Sinyal: ${s.sinyalMs} ms${s.sinyalMs > 250 ? " (buruk)" : ""}`);
        if (s.latihan) lines.push(`Latihan: ${s.latihan}`);
        if (s.menonton) lines.push(s.menonton);
      } else {
        lines.push("Buka /airsoft untuk melihat keadaan laga.");
      }
      $("ks-as-laga").innerHTML = lines.map(esc).join("<br>");
      const r = summarizeHistory(history);
      const last = history[0];
      $("ks-as-rekap").textContent = r.total
        ? `Riwayat: ${r.menang}M ${r.kalah}K ${r.seri}S (win ${r.winRate}%)` + (last ? ` · terakhir ${last.hasil} ${last.sk ? last.sk.join(":") : ""}` : "")
        : "Riwayat: belum ada laga tercatat";
      renderRadar();
    }

    function renderRadar() {
      if (!hud || hud.style.display === "none") return;
      const $ = (id) => hud.querySelector(`#${id}`);
      const statusEl = $("ks-as-3d-status");
      const listEl = $("ks-as-radar-list");
      if (!statusEl || !listEl) return;

      if (!snap3d || !snap3d.ready) {
        statusEl.textContent = "Menunggu arena...";
        statusEl.style.color = "#94a3b8";
        listEl.textContent = "Masuk laga atau latihan untuk melihat radar 3D.";
        return;
      }

      statusEl.textContent = snap3d.mode === "latihan"
        ? `Latihan (${snap3d.targets.length} sasaran)`
        : `Laga · ${snap3d.st} (${snap3d.targets.length} lawan)`;
      statusEl.style.color = snap3d.st === "main" ? "#4ade80" : "#facc15";

      if (!snap3d.targets || snap3d.targets.length === 0) {
        listEl.textContent = snap3d.mode === "latihan" ? "Semua sasaran jatuh." : "Belum ada lawan aktif.";
        return;
      }

      const best = selectBestTarget(snap3d.targets, AIRSOFT_RULES.jarakMaks);
      listEl.innerHTML = snap3d.targets.slice(0, 6).map((t) => {
        const dir = computeRelativeDirection(t.relAngle);
        const dist = Math.round(t.dist);
        const losBadge = t.los
          ? '<span style="color:#4ade80;">[LOS]</span>'
          : '<span style="color:#f59e0b;">[HALANG]</span>';
        const jkBadge = t.jongkok ? " [JK]" : "";
        const lockBadge = best && best.id === t.id && cfg.autoAim ? ' <span style="color:#f87171;">🎯</span>' : "";
        return `<div>${esc(t.nama)} · ${dist}m ${esc(dir)} ${losBadge}${jkBadge}${lockBadge}</div>`;
      }).join("");
    }

    function handle3dSnapshot(nextSnap) {
      snap3d = nextSnap;
      if (!isAirsoftPath(location.pathname)) return;
      const decision = decideAirsoftCombat(snap3d, cfg);

      if (decision.action === "reload") {
        if (lastAimSent !== null) {
          lastAimSent = null;
          sendCmd({ action: "stopAim" });
        }
        if (lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
        sendCmd({ action: "reload" });
      } else if (decision.action === "aim_shoot") {
        lastAimSent = decision.target.id;
        sendCmd({ action: "aim", targetId: decision.target.id, zona: decision.zona });
        if (!lastShootSent) {
          lastShootSent = true;
          sendCmd({ action: "shoot", value: true });
        }
      } else if (decision.action === "aim") {
        lastAimSent = decision.target.id;
        sendCmd({ action: "aim", targetId: decision.target.id, zona: decision.zona });
        if (lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
      } else {
        if (lastAimSent !== null) {
          lastAimSent = null;
          sendCmd({ action: "stopAim" });
        }
        if (lastShootSent) {
          lastShootSent = false;
          sendCmd({ action: "shoot", value: false });
        }
      }
      renderRadar();
    }

    function tick() {
      const onPage = isAirsoftPath(location.pathname);
      if (!onPage) return;
      ensureInjected();
      const snap = readSnapshot(document);
      if (snap) {
        if (snap.myTeam != null) lastMyTeam = snap.myTeam;
        if (cfg.notifyStart && snap.mulaiDetik != null && snap.mulaiDetik > 0 && snap.mulaiDetik <= 10 && (lastMulai == null || lastMulai > 10)) {
          alertUser("Laga airsoft segera mulai");
        }
        lastMulai = snap.mulaiDetik;
        if (snap.akhir) {
          const key = `${snap.akhir.mng}|${snap.akhir.sk ? snap.akhir.sk.join(":") : ""}`;
          if (key !== lastAkhirKey) {
            lastAkhirKey = key;
            const next = recordMatch(history, {
              t: Date.now(),
              mng: snap.akhir.mng,
              sk: snap.akhir.sk,
              tim: lastMyTeam,
              hasil: matchOutcome(snap.akhir.mng, lastMyTeam)
            });
            if (next[0] !== history[0]) {
              history = next;
              saveHistory();
            }
          }
        } else {
          lastAkhirKey = null;
        }
      }
      if (visible || cfg.warnMinutes > 0) pollLoket(false);
      const sum = summarizeLoket(loket, Date.now(), clockOffset);
      const ticketId = loket?.tiket?.id ?? null;
      if (ticketId !== lastTicketId) {
        lastTicketId = ticketId;
        warnedTicketId = null;
      }
      if (sum && ticketId && ticketAlertDue(sum.tiketSisaMs, cfg.warnMinutes, warnedTicketId === ticketId)) {
        warnedTicketId = ticketId;
        alertUser(`Tiket airsoft sisa ${sum.tiketSisaMenit} menit`);
      }
      render(snap);
    }

    function setVisible(v) {
      visible = !!v;
      if (!hud) createHUD();
      if (!hud) return;
      hud.style.display = visible && isAirsoftPath(location.pathname) ? "block" : "none";
      if (visible) pollLoket(true).then(() => render());
    }

    function boot() {
      createHUD();
      ensureInjected();
      window.addEventListener("ks_airsoft_state", (e) => handle3dSnapshot(e.detail));
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get([VISIBLE_KEY], (res) => setVisible(res?.[VISIBLE_KEY] !== false));
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area === "local" && changes[VISIBLE_KEY]) setVisible(changes[VISIBLE_KEY].newValue !== false);
        });
      } else {
        setVisible(true);
      }
      // SPA Next.js: rute bisa berubah tanpa reload, jadi tampil/sembunyi mengikuti path.
      setInterval(() => {
        if (hud) hud.style.display = visible && isAirsoftPath(location.pathname) ? "block" : "none";
        tick();
      }, 1000);
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", boot);
    } else {
      boot();
    }
  }

  return {
    AIRSOFT_RULES,
    TEAM_NAMES,
    HISTORY_MAX,
    isAirsoftPath,
    summarizeLoket,
    serverClockOffset,
    ticketAlertDue,
    formatSisa,
    parsePeluruText,
    parseAkhir,
    matchOutcome,
    recordMatch,
    summarizeHistory,
    readSnapshot,
    computeRelativeDirection,
    selectBestTarget,
    decideAirsoftCombat
  };
});
