// KampungSebelah - Auto-Mancing Pro Content Script (v2.0.0)
// Fitur: Gerakan Natural Manusiawi (Human-like Jitter & Rhythm), Zero-Loss Reel Guard (Anti-Putus & Anti-Lepas), Auto-Loot Profit Optimizer

(function () {
  console.log("[AutoMancing] Content script v2.0.0 loaded - Natural Human Mode & Zero-Loss Engine ready");

  function isMancingPage() {
    return window.location.pathname.startsWith("/mancing");
  }

  const PROTECTION_LABELS = { idle: "Nonaktif", pending: "Memeriksa…", active: "Aktif", failed: "Gagal" };
  let protectionRequested = false;
  let protectionRequestId = 0;
  let protectionStatus = {};

  function renderMancingProtection() {
    const indicators = [
      ["ks-mancing-anti-sleep", protectionStatus.antiSleep],
      ["ks-mancing-anti-reload", protectionStatus.antiReload]
    ];
    for (const [id, applied] of indicators) {
      const indicator = document.getElementById(id);
      if (!indicator) continue;

      let state = protectionRequested ? "pending" : "idle";
      if (applied === true) state = "active";
      if (applied === false) state = "failed";
      if (indicator.dataset.state === state) continue;

      indicator.dataset.state = state;
      indicator.textContent = PROTECTION_LABELS[state];
    }
  }

  async function syncMancingProtection(active) {
    if (active === protectionRequested) return;
    protectionRequested = active;
    const requestId = ++protectionRequestId;
    protectionStatus = {};
    renderMancingProtection();

    let status;
    try {
      status = await chrome.runtime.sendMessage({ type: "ks_mancing_protection", active });
    } catch (error) {
      console.warn("[AutoMancing] Gagal menghubungi extension:", error);
    }
    if (!active || requestId !== protectionRequestId) return;

    protectionStatus = { antiSleep: status?.antiSleep === true, antiReload: status?.antiReload === true };
    renderMancingProtection();
  }

  window.addEventListener("pagehide", () => syncMancingProtection(false));

  // Konfigurasi & State
  const mancingConfig = {
    autoMancing: false,
    modeNatural: true,       // Gerakan natural manusiawi: refleks acak, micro-jitter, jeda observasi
    zeroLossGuard: true,     // Proteksi anti-putus & anti-lepas tali 100%
    autoCelup: true,         // Mode Celup: kail lurus ke bawah untuk ikan besar di laut dalam
    autoSentak: true,
    autoGulung: true,
    autoSimpan: true,
    autoJual: false,
    smartProfit: true,           // Dipertahankan untuk kompatibilitas internal
    lootMode: "jual-semua",      // Jadikan umpan bila tersedia, selain itu mengikuti Metode Jual
    sellMethod: "all",           // "all" (Jual semua) | "above-min" (Jual >= sellMinPrice, sisanya simpan)
    sellMinPrice: 1.0,           // Batas minimal harga jual (koin) saat sellMethod === "above-min" (mis. 1.0 -> > 0.99 dijual)
    stopRule: "all-full",        // "all-full" (50/50) | "sell-full" (30/30) | "bait-empty" (sampai umpan habis)
    rodCountMode: "1",           // "1" (paksa 1 joran di semua preset) | "auto" | "2" | "3"
    selectiveRelease: false,     // Selalu OFF (tidak buang/lepas ikan ke laut)
    templateCustom: false,       // True bila pengguna mengubah Settings setelah memilih Template
    settingsCollapsed: false,    // Dipertahankan untuk kompatibilitas backward
    activeTab: "main",           // Tab HUD aktif: "main" | "history" | "settings"
    justGoUmpan: "umpan-cumi",   // Pilihan umpan untuk template Just Go: cacing | udang | cumi | ikan
    justGoCastMode: "celup",     // Pilihan gaya lempar untuk template Just Go: "celup" | "lempar"
    ternakMode: "normal",        // Mode Ternak: "normal" (kumpul target -> >=25m jual) | "agresif" (fokus umpan-ikan terus, selain itu buang)
    ternakTarget: 5,             // Target jumlah umpan-ikan (Normal: batch ke >=25m; Agresif: stop otomatis saat tercapai, 0 = tanpa batas)
    autoJaring: true,            // Otomatis tebar jaring untuk dapat umpan gratis harian
    autoLampu: true,             // Otomatis nyalakan lampu kapal saat malam (18.30 - 04.30) agar ikan lebih ramai
    singleRodProfit: true,       // Selalu ON: jaga jumlah joran sesuai profil (1 joran; Laut Lepas = joran maks kapal, hingga 3)
    autoJualTasPenuh: true,      // Jika tas ikan penuh, otomatis jual agar tangkapan tidak sia-sia
    autoJualSampah: true,        // Otomatis buang/jual sampah laut (Sandal jepit, dll)
    autoUmpan: false,            // Opt-in (OFF default): otomatis beli umpan terpilih saat stok 0 (kecuali Ternak selalu Cacing)
    autoUmpanIkan: true,         // Selalu jadikan umpan-ikan (2.3x) bila tombol tersedia, selain itu jual
    autoUpgrade: false,          // Opt-in (OFF default): otomatis beli upgrade joran & pendingin bernilai tinggi
    autoPindahKulkas: false,     // Opt-in (OFF default): otomatis pindah ikan laut dari Tas ke Kulkas rumah
    smartTas: false,             // Sisakan 1 slot Tas & makan ikan termurah bila penuh agar isi Tas selalu ikan termahal
    autoNavigasi: true,          // Otomatis arahkan & kemudikan kapal ke kedalaman paling worth it sesuai umpan & joran
    preferredUmpan: "umpan-cumi", // "umpan-cumi" / "umpan-udang" / "umpan-cacing" / "umpan-ikan"
    strategiUmpan: "",           // Template aktif: "just-go" | "cumi" | "ternak-ikan" | "laut-lepas" | "numpang"
    crewMode: "pilot",           // Mode kapal: "pilot" (kemudi sendiri + ajak teman) | "numpang" (ikut kapal teman, auto terima ajakan)
    pilotTemplate: "",           // Template Pilot terakhir, dipulihkan saat kembali dari mode Numpang
    pinnedCrew: [],              // Kru di-pin (mode Pilot): [{id, nama}] -> otomatis diajak ulang bila turun/ter-kick
    baseMaxTension: 80,          // % batas atas default saat mode Natural mati (saat Natural ON acak 70-85%)
    baseMinTension: 35,          // % batas bawah default saat mode Natural mati (saat Natural ON acak 29-45%)
    reelMinRange: [29, 45],      // Rentang acak mulai gulung (mode Natural)
    reelMaxRange: [70, 85]       // Rentang acak lepas gulung (mode Natural, tetap dilindungi anti-putus)
  };

  const DAILY_STATS_KEY = "ks_mancing_daily_stats";
  const SETTINGS_KEY = "ks_mancing_settings_v1";
  const VALID_STRATEGIES = new Set(["", "just-go", "cumi", "ternak-ikan", "laut-lepas", "numpang"]);
  const VALID_JUSTGO_UMPAN = new Set(["umpan-cacing", "umpan-udang", "umpan-cumi", "umpan-ikan"]);
  const VALID_CAST_MODES = new Set(["celup", "lempar"]);
  const VALID_TERNAK_MODES = new Set(["normal", "agresif"]);
  const VALID_STOP_RULES = new Set(["all-full", "sell-full", "bait-empty"]);
  const VALID_ROD_MODES = new Set(["auto", "1", "2", "3"]);
  const VALID_SELL_METHODS = new Set(["all", "above-min"]);
  const VALID_TABS = new Set(["main", "lobby", "ikan", "history", "settings"]);
  const VALID_CREW_MODES = new Set(["pilot", "numpang"]);

  const MANCING_TEMPLATES = {
    "just-go": {
      strategiUmpan: "just-go",
      lootMode: "jual-semua",
      sellMethod: "all",
      rodCountMode: "1",
      autoUmpanIkan: true,
      stopRule: "all-full",
      modeNatural: true,
      zeroLossGuard: true,
      autoCelup: true,
      autoSentak: true,
      autoGulung: true,
      autoSimpan: true,
      autoNavigasi: true,
      autoJaring: true,
      autoLampu: true,
      autoJualTasPenuh: true,
      autoJualSampah: true,
      autoUmpan: false,
      autoUpgrade: false
    },
    cumi: {
      strategiUmpan: "cumi",
      preferredUmpan: "umpan-cumi",
      lootMode: "jual-semua",
      sellMethod: "all",
      rodCountMode: "1",
      autoUmpanIkan: true,
      stopRule: "all-full",
      modeNatural: true,
      zeroLossGuard: true,
      autoCelup: true,
      autoSentak: true,
      autoGulung: true,
      autoSimpan: true,
      autoNavigasi: true,
      autoJaring: true,
      autoLampu: true,
      autoJualTasPenuh: true,
      autoJualSampah: true,
      autoUmpan: false,
      autoUpgrade: false
    },
    "ternak-ikan": {
      strategiUmpan: "ternak-ikan",
      preferredUmpan: "umpan-cacing",
      lootMode: "jual-semua",
      sellMethod: "all",
      rodCountMode: "1",
      autoUmpanIkan: true,
      stopRule: "all-full",
      modeNatural: true,
      zeroLossGuard: true,
      autoCelup: true,
      autoSentak: true,
      autoGulung: true,
      autoSimpan: true,
      autoNavigasi: true,
      autoJaring: true,
      autoLampu: true,
      autoJualTasPenuh: true,
      autoJualSampah: true,
      smartTas: true,
      autoUmpan: false,
      autoUpgrade: false
    },
    // Endgame: Kapal nelayan (lepas_m 450) atau Kapal besar (lepas_m 600), keduanya 3 joran + jaring besar + lampu; + Joran samudra (2x kuwe/tuna/layaran/marlin)
    "laut-lepas": {
      strategiUmpan: "laut-lepas",
      preferredUmpan: "umpan-ikan",
      lootMode: "jual-semua",
      sellMethod: "all",
      rodCountMode: "1",
      autoUmpanIkan: true,
      stopRule: "all-full",
      modeNatural: true,
      zeroLossGuard: true,
      autoCelup: true,
      autoSentak: true,
      autoGulung: true,
      autoSimpan: true,
      autoNavigasi: true,
      autoJaring: true,
      autoLampu: true,
      autoJualTasPenuh: true,
      autoJualSampah: true,
      autoUmpan: false,
      autoUpgrade: false
    },
    // Numpang: ikut kapal teman (fitur Naik bareng). Kapten yang mengemudi, penumpang 1 joran & umpan sendiri.
    numpang: {
      strategiUmpan: "numpang",
      preferredUmpan: "umpan-ikan",
      lootMode: "jual-semua",
      sellMethod: "all",
      rodCountMode: "1",
      autoUmpanIkan: true,
      stopRule: "all-full",
      modeNatural: true,
      zeroLossGuard: true,
      autoCelup: true,
      autoSentak: true,
      autoGulung: true,
      autoSimpan: true,
      autoNavigasi: false,
      autoJaring: true,
      autoLampu: true,
      autoJualTasPenuh: true,
      autoJualSampah: true,
      autoUmpan: false,
      autoUpgrade: false
    }
  };

  // Profil yang memakai urutan umpan umpan-ikan -> Cumi
  function usesIkanCumiBait(strategi = mancingConfig.strategiUmpan) {
    return strategi === "laut-lepas" || strategi === "numpang";
  }

  function isTernakAgresifMode(cfg = mancingConfig) {
    return cfg?.strategiUmpan === "ternak-ikan" && cfg?.ternakMode === "agresif";
  }

  // Status Numpang dari DOM game (bundle 2vnqmyf49gqoa.js, 30 Nov 2026):
  // chip "pancing-ikut" ("Ikut kapal <nama>") tampil saat menumpang di fase jalan;
  // kartu "pancing-ajakan" berisi tombol "pancing-ajakan-naik" / "pancing-ajakan-tolak".
  function readNumpangState(root = document) {
    const chip = root.querySelector('[data-testid="pancing-ikut"]');
    const ajakan = root.querySelector('[data-testid="pancing-ajakan"]');
    const kaptenNama = chip ? String(chip.textContent || "").replace(/^\s*Ikut kapal\s*/i, "").trim() : "";
    const pengajak = ajakan
      ? String(ajakan.querySelector("p")?.textContent || "").replace(/\s*mengajakmu naik kapalnya.*$/i, "").trim()
      : "";
    return {
      aboard: Boolean(chip),
      kaptenNama,
      hasAjakan: Boolean(ajakan),
      pengajak,
      btnNaik: ajakan ? ajakan.querySelector('[data-testid="pancing-ajakan-naik"]') : null
    };
  }

  // Realtime game hanya mengirim perahu di dekat kita (bukti log kru 30 Nov 2026: kapten ratusan meter jauhnya
  // tidak pernah muncul di peta teman penumpang -> client penumpang auto "turun" setelah 12 dtk). Maka ajak/terima
  // hanya bila kapal pihak lain TERLIHAT, dan bila jauh kedua pihak berkumpul dulu di titik jemput (tepi utara teluk).
  const CREW_VISIBLE_M = 120;
  // Titik jemput = titik terjauh yang masih bisa dicapai perahu awal (jukung, lepas_m 0): tepi utara teluk di batas
  // pelampung (LAUT_BOUNDS.z0 -640 + margin 18 = -622). Dekat laut lepas, jadi kapten tidak perlu pulang ke dermaga.
  const PICKUP_POINT = { x: 0, z: -622 };
  const PICKUP_ARRIVE_M = 15;
  const PICKUP_WAIT_MS = 120000;
  const PICKUP_RETRY_MS = 5 * 60 * 1000;

  // Nama perahu (non-penumpang) yang terlihat dalam radius CREW_VISIBLE_M dari posisi kita.
  function getVisibleBoatNames(others, shipX, shipZ, maxDist = CREW_VISIBLE_M) {
    const out = new Set();
    for (const o of Array.isArray(others) ? others : []) {
      if (!o || !o.nama || typeof o.x !== "number" || typeof o.z !== "number") continue;
      if (Math.hypot(o.x - shipX, o.z - shipZ) <= maxDist) out.add(String(o.nama).trim().toLowerCase());
    }
    return out;
  }

  // Tamu lobby terverifikasi: perahu bernama sama terlihat di realtime game DAN posisi yang dilaporkan tamu ke lobby
  // cocok (<= LOBBY_POS_MATCH_M). Mencegah orang lain join memakai nickname pemain lain lalu Host mengajak pemain asli.
  const LOBBY_POS_MATCH_M = 100;
  function isLobbyMemberVerified(member, others = liveShipData.others, shipX = liveShipData.x, shipZ = liveShipData.z) {
    const key = String(member?.name || "").trim().toLowerCase();
    const pos = member?.pos;
    if (!key || !pos || typeof pos.x !== "number" || typeof pos.z !== "number") return false;
    for (const o of Array.isArray(others) ? others : []) {
      if (!o || String(o.nama || "").trim().toLowerCase() !== key || typeof o.x !== "number" || typeof o.z !== "number") continue;
      if (Math.hypot(o.x - shipX, o.z - shipZ) > CREW_VISIBLE_M) continue;
      if (Math.hypot(o.x - pos.x, o.z - pos.z) <= LOBBY_POS_MATCH_M) return true;
    }
    return false;
  }

  const MAX_PINNED_CREW = 10;
  function normalizePinnedCrew(list) {
    const out = [];
    const seen = new Set();
    for (const p of Array.isArray(list) ? list : []) {
      const id = typeof p?.id === "string" ? p.id.trim() : "";
      const nama = typeof p?.nama === "string" ? p.nama.trim().slice(0, 60) : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, nama });
      if (out.length >= MAX_PINNED_CREW) break;
    }
    return out;
  }

  // Kru di-pin yang perlu diajak ulang: tidak di kapal & tidak sedang diajak, online/sedang mancing,
  // kursi masih ada, dan lewat cooldown per teman (hindari spam ajakan; ajakan game berlaku 5 menit).
  const PIN_REINVITE_COOLDOWN_MS = 60000;
  // Kru harus benar-benar absen >= 15 dtk (>= 2x polling kru) sebelum diajak ulang. Mengirim "ajak" ke teman
  // yang sebenarnya masih duduk di kapal (data kru/teman sesaat tidak sinkron) bisa mengeluarkannya dari kursi.
  const PIN_ABSENT_GRACE_MS = 15000;
  // Flag `online` dari /api/pancing/kru?teman=1 mengikuti lastOnlineAt (jendela 120 dtk) yang hanya diperbarui
  // oleh aktivitas tertentu (mis. GET /api/chat?toa=0), jadi penumpang yang sedang di game bisa sesaat "Offline".
  // Kru di-pin tetap dianggap bisa dijemput bila perahunya terlihat di realtime, atau terakhir online <= 5 menit.
  const PIN_ONLINE_GRACE_MS = 5 * 60 * 1000;

  // Catat kapan tiap kru di-pin terakhir terlihat aktif (online/diLaut menurut server, atau perahunya terlihat).
  function notePinnedPresence(teman, pinned, lastSeen, visibleNames = null, now = Date.now()) {
    const byId = new Map((Array.isArray(teman) ? teman : []).filter(t => t && t.id).map(t => [t.id, t]));
    for (const pin of Array.isArray(pinned) ? pinned : []) {
      const t = byId.get(pin.id);
      if (!t) continue;
      const seen = visibleNames && visibleNames.has(String(t.nama || "").trim().toLowerCase());
      if (t.online || t.diLaut || seen) lastSeen[pin.id] = now;
    }
    return lastSeen;
  }

  function isPinnedReachable(t, visibleNames = null, lastSeen = null, now = Date.now()) {
    if (!t) return false;
    if (t.online || t.diLaut) return true;
    if (visibleNames && visibleNames.has(String(t.nama || "").trim().toLowerCase())) return true;
    return !!(lastSeen && lastSeen[t.id] && now - lastSeen[t.id] <= PIN_ONLINE_GRACE_MS);
  }

  function isPinnedAboard(pin, kru, friend) {
    const crew = [
      ...(Array.isArray(kru?.penumpang) ? kru.penumpang : []),
      ...(Array.isArray(kru?.terkirim) ? kru.terkirim : [])
    ];
    const names = new Set([pin?.nama, friend?.nama].filter(Boolean).map(n => String(n).trim().toLowerCase()));
    const ids = new Set([pin?.id, friend?.id].filter(Boolean));
    return crew.some(p => p && (ids.has(p.id) || ids.has(p.teman) || ids.has(p.userId) || names.has(String(p.nama || "").trim().toLowerCase())));
  }

  // Catat sejak kapan tiap kru di-pin terlihat absen; hapus catatan begitu terlihat di kapal lagi.
  function updatePinnedAbsence(kru, teman, pinned, absentSince, now = Date.now()) {
    const byId = new Map((Array.isArray(teman) ? teman : []).filter(t => t && t.id).map(t => [t.id, t]));
    for (const pin of Array.isArray(pinned) ? pinned : []) {
      if (!kru || kru.kapten || isPinnedAboard(pin, kru, byId.get(pin.id))) delete absentSince[pin.id];
      else if (!absentSince[pin.id]) absentSince[pin.id] = now;
    }
    return absentSince;
  }

  function pickPinnedReinvite(kru, teman, pinned, lastInviteAt = {}, now = Date.now(), absentSince = null, visibleNames = null, lastSeen = null) {
    if (!kru || kru.kapten || !Array.isArray(pinned) || pinned.length === 0) return null;
    const sum = summarizeCrew(kru, teman);
    if (sum.full) return null;
    const byId = new Map((Array.isArray(teman) ? teman : []).filter(t => t && t.id).map(t => [t.id, t]));
    for (const pin of pinned) {
      const t = byId.get(pin.id);
      if (!t || isPinnedAboard(pin, kru, t)) continue;
      if (!isPinnedReachable(t, visibleNames, lastSeen, now)) continue;
      if (visibleNames && !visibleNames.has(String(t.nama || "").trim().toLowerCase())) continue;
      if (!absentSince || !absentSince[pin.id] || now - absentSince[pin.id] < PIN_ABSENT_GRACE_MS) continue;
      if (now - (lastInviteAt[pin.id] || 0) < PIN_REINVITE_COOLDOWN_MS) continue;
      return t;
    }
    return null;
  }

  // Kru di-pin yang online tapi tidak di kapal & tidak sedang diajak (kandidat dijemput)
  function getMissingPinnedCrew(kru, teman, pinned, visibleNames = null, lastSeen = null, now = Date.now()) {
    if (!kru || kru.kapten || !Array.isArray(pinned) || pinned.length === 0) return [];
    const sum = summarizeCrew(kru, teman);
    if (sum.full) return [];
    const byId = new Map((Array.isArray(teman) ? teman : []).filter(t => t && t.id).map(t => [t.id, t]));
    return pinned
      .map(pin => ({ pin, t: byId.get(pin.id) }))
      .filter(({ pin, t }) => t && isPinnedReachable(t, visibleNames, lastSeen, now) && !isPinnedAboard(pin, kru, t))
      .map(({ t }) => t);
  }

  // Numpang: kapal kapten dianggap stabil bila posisi kita (ikut kapal kapten) tidak bergeser
  // > maxDrift meter & arah tidak berubah selama windowMs terakhir. laju selalu 0 saat menumpang, jadi pakai posisi.
  const NUMPANG_STABLE_WINDOW_MS = 4000;
  const NUMPANG_STABLE_MAX_DRIFT_M = 1.5;
  function evaluateBoatStability(samples, now, { windowMs = NUMPANG_STABLE_WINDOW_MS, maxDrift = NUMPANG_STABLE_MAX_DRIFT_M, maxTurn = 0.15 } = {}) {
    const list = Array.isArray(samples) ? samples : [];
    const last = list[list.length - 1];
    if (!last || now - last.t > 1500) return { stable: false, drift: Infinity, stillMs: 0, reason: "no-data" };
    let stillMs = 0;
    let drift = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const s0 = list[i];
      const d = Math.hypot(s0.x - last.x, s0.z - last.z);
      let dh = Math.abs((s0.h || 0) - (last.h || 0)) % (Math.PI * 2);
      if (dh > Math.PI) dh = Math.PI * 2 - dh;
      if (d > maxDrift || dh > maxTurn) break;
      drift = Math.max(drift, d);
      stillMs = last.t - s0.t;
    }
    return { stable: stillMs >= windowMs, drift, stillMs, reason: stillMs >= windowMs ? "stable" : "moving" };
  }

  // ---- Teman sekapal: auto tambah & terima pertemanan HANYA dengan orang di kapal yang sama ----
  // Numpang: kapten + penumpang lain (kru.kapten.nama & kru.kapten.teman[]). Pilot: penumpang kapalmu.
  const FRIEND_RETRY_MS = 10 * 60 * 1000;
  const normName = (n) => String(n || "").trim().toLowerCase();

  function getBoatmateNames(kru) {
    if (!kru) return [];
    const names = kru.kapten
      ? [kru.kapten.nama, ...(Array.isArray(kru.kapten.teman) ? kru.kapten.teman : [])]
      : (Array.isArray(kru.penumpang) ? kru.penumpang.map(p => p?.nama) : []);
    const seen = new Set();
    return names
      .map(n => (typeof n === "string" ? n : n?.nama || ""))
      .map(n => n.trim())
      .filter(n => n && !seen.has(normName(n)) && seen.add(normName(n)));
  }

  // Satu aksi per siklus: terima permintaan masuk dari teman sekapal dulu, lalu cari & tambah yang belum berteman.
  // addable (opsional): Set nama (normName) yang boleh DITAMBAH duluan; nama lain hanya diterima bila mereka yang
  // mengirim permintaan (permintaan masuk berasal dari akun asli, jadi aman dari tamu lobby yang memalsukan nama).
  function planBoatFriendAction(boatmates, temanData, attempts = {}, now = Date.now(), addable = null) {
    if (!temanData || temanData.allowed === false || !Array.isArray(boatmates) || boatmates.length === 0) return null;
    const mates = new Set(boatmates.map(normName));
    const incoming = Array.isArray(temanData.incoming) ? temanData.incoming : [];
    const accept = incoming.find(r => r && r.id && mates.has(normName(r.nickname)));
    if (accept) return { type: "accept", id: accept.id, nickname: accept.nickname };
    const known = new Set([
      ...(Array.isArray(temanData.friends) ? temanData.friends : []),
      ...(Array.isArray(temanData.outgoing) ? temanData.outgoing : []),
      ...incoming
    ].map(f => normName(f?.nickname)));
    for (const name of boatmates) {
      if (known.has(normName(name))) continue;
      if (addable && !addable.has(normName(name))) continue;
      const lastTry = attempts[normName(name)];
      if (lastTry && now - lastTry < FRIEND_RETRY_MS) continue;
      return { type: "search", nickname: name };
    }
    return null;
  }

  // Dari hasil /api/teman/cari: hanya nama yang persis sama (abaikan kapital/spasi) agar tidak salah orang.
  function pickFriendSearchAction(results, nickname) {
    const matches = (Array.isArray(results) ? results : []).filter(r => r && normName(r.nickname) === normName(nickname));
    if (matches.length !== 1) return null;
    const m = matches[0];
    if (m.state === "none" && m.plotId != null) return { type: "add", plotId: m.plotId, nickname: m.nickname };
    if (m.state === "received" && m.id) return { type: "accept", id: m.id, nickname: m.nickname };
    return null;
  }

  // Ringkasan kru untuk panel Pilot (GET /api/pancing/kru & /api/pancing/kru?teman=1, bundle 2vnqmyf49gqoa.js)
  function summarizeCrew(kru, teman) {
    const penumpang = Array.isArray(kru?.penumpang) ? kru.penumpang : [];
    const terkirim = Array.isArray(kru?.terkirim) ? kru.terkirim : [];
    const kursi = Math.max(0, Number(kru?.kursi) || 0);
    const used = penumpang.length + terkirim.length;
    const taken = new Set([...penumpang, ...terkirim].map(p => p?.nama));
    const friends = (Array.isArray(teman) ? teman : [])
      .filter(t => t && t.id && !taken.has(t.nama))
      .map(t => ({ ...t, statusLabel: t.diLaut ? "Sedang mancing" : t.online ? "Online" : "Offline" }))
      .sort((a, b) => (Number(!!b.diLaut) - Number(!!a.diLaut)) || (Number(!!b.online) - Number(!!a.online)) || String(a.nama).localeCompare(String(b.nama)));
    return {
      namaKapal: kru?.namaKapal || "Kapalmu",
      kursi,
      used,
      full: kursi === 0 || used >= kursi,
      penumpang,
      terkirim,
      friends,
      kapten: kru?.kapten || null
    };
  }

  // Log aksi kru dari extension (digabung dengan log halaman game di inject.js saat disalin)
  const extKruLog = [];
  function extKruLogPush(type, data = {}) {
    extKruLog.push({ t: new Date().toISOString(), src: "ext", type, ...data });
    if (extKruLog.length > 200) extKruLog.splice(0, extKruLog.length - 200);
  }

  const crewState = { kru: null, teman: null, loading: false, lastFetch: 0, busyId: null, error: null, sig: "", friendNote: "" };

  async function fetchCrewState(force = false) {
    const nowCrew = performance.now();
    if (crewState.loading || (!force && nowCrew - crewState.lastFetch < 10000)) return;
    crewState.loading = true;
    crewState.lastFetch = nowCrew;
    try {
      if (!pancingProfile.nama) {
        const meRes = await fetch("/api/game/me", { credentials: "same-origin", cache: "no-store" }).catch(() => null);
        const meData = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
        if (meData?.profile?.nickname) pancingProfile.nama = meData.profile.nickname;
      }
      const res = await fetch("/api/pancing/kru", { credentials: "same-origin", cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || data?.message || `HTTP ${res.status}`);
      const prevKapten = crewState.kru?.kapten?.nama || null;
      const prevPenumpang = (crewState.kru?.penumpang || []).map(p => p?.nama).join(",");
      crewState.kru = data?.kru || null;
      const nextKapten = crewState.kru?.kapten?.nama || null;
      const nextPenumpang = (crewState.kru?.penumpang || []).map(p => p?.nama).join(",");
      if (prevKapten !== nextKapten) extKruLogPush("kru-kapten", { dari: prevKapten, ke: nextKapten, hidden: document.hidden });
      if (prevPenumpang !== nextPenumpang) extKruLogPush("kru-penumpang", { dari: prevPenumpang, ke: nextPenumpang, hidden: document.hidden });
      window.dispatchEvent(new CustomEvent("ks_kru_kapten", { detail: { nama: nextKapten || "" } }));
      if (mancingConfig.crewMode === "pilot" && crewState.kru && !crewState.kru.kapten) {
        const tRes = await fetch("/api/pancing/kru?teman=1", { credentials: "same-origin", cache: "no-store" });
        const tData = await tRes.json().catch(() => null);
        crewState.teman = tRes.ok && Array.isArray(tData?.teman) ? tData.teman : [];
      }
      crewState.error = null;
    } catch (err) {
      crewState.error = err?.message || "Gagal memuat kru";
    } finally {
      crewState.loading = false;
      renderCrewPanel();
    }
    maybeReinvitePinnedCrew();
    syncBoatFriends();
  }

  const boatFriendAttempts = {};
  let boatFriendBusy = false;
  let lastBoatFriendSync = 0;
  async function friendApi(url, body) {
    const res = await fetch(url, body
      ? { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) }
      : { credentials: "same-origin", cache: "no-store" });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message || data?.message || `HTTP ${res.status}`);
    return data;
  }

  function getLobbyFriendTargets() {
    const names = [];
    const myLower = normName(getMyCrewName());
    if (lobbyState.active && lobbyState.lobby) {
      if (lobbyState.lobby.hostName) names.push(lobbyState.lobby.hostName);
      for (const m of (lobbyState.lobby.members || [])) {
        if (m?.name) names.push(m.name);
      }
    } else if (Array.isArray(lobbyState.scanned)) {
      for (const l of lobbyState.scanned) {
        if ((l.members || []).some(m => normName(m?.name) === myLower && m?.invitedByHost)) {
          if (l.hostName) names.push(l.hostName);
        }
      }
    }
    return names.filter(n => n && normName(n) !== myLower);
  }

  async function syncBoatFriends(force = false) {
    const nowF = Date.now();
    if (boatFriendBusy || (!force && nowF - lastBoatFriendSync < 30000)) return;
    const seen = new Set();
    const boatmates = getBoatmateNames(crewState.kru);
    const mates = [...boatmates, ...getLobbyFriendTargets()]
      .map(n => String(n || "").trim())
      .filter(n => n && !seen.has(normName(n)) && seen.add(normName(n)));
    if (mates.length === 0) return;
    // Host: tamu lobby hanya ditambah duluan bila terverifikasi; selain itu tunggu & terima permintaan dari tamu
    const addable = new Set(boatmates.map(normName));
    for (const n of getLobbyFriendTargets()) {
      if (!(lobbyState.active && lobbyState.role === "host")) { addable.add(normName(n)); continue; }
      const mem = (lobbyState.lobby?.members || []).find(m => normName(m?.name) === normName(n));
      if (mem && isLobbyMemberVerified(mem)) addable.add(normName(n));
    }
    boatFriendBusy = true;
    lastBoatFriendSync = nowF;
    try {
      const temanData = await friendApi("/api/teman");
      let action = planBoatFriendAction(mates, temanData, boatFriendAttempts, nowF, addable);
      if (action?.type === "search") {
        boatFriendAttempts[normName(action.nickname)] = nowF;
        if ([...action.nickname].length < 2) return;
        const found = await friendApi(`/api/teman/cari?q=${encodeURIComponent(action.nickname)}`);
        action = pickFriendSearchAction(found?.results, action.nickname);
      }
      if (action?.type === "accept") {
        await friendApi(`/api/teman/${encodeURIComponent(action.id)}`, { action: "terima" });
        crewState.friendNote = `🤝 ${action.nickname} sekarang temanmu.`;
        fetchCrewState(true);
      } else if (action?.type === "add") {
        const r = await friendApi("/api/teman", { plotId: action.plotId });
        crewState.friendNote = r?.state === "friends"
          ? `🤝 ${action.nickname} sekarang temanmu.`
          : `🤝 Permintaan teman terkirim ke ${action.nickname}.`;
        if (r?.state === "friends") fetchCrewState(true);
      }
    } catch (err) {
      crewState.friendNote = `🤝 Gagal sinkron teman: ${err?.message || "error"}`;
    } finally {
      boatFriendBusy = false;
      crewState.sig = "";
      renderCrewPanel();
    }
  }

  const pinnedInviteAt = {};
  const pinnedAbsentSince = {};
  const pinnedLastSeen = {};
  function maybeReinvitePinnedCrew() {
    if (mancingConfig.crewMode !== "pilot" || crewState.busyId || crewState.error || crewState.teman == null) return;
    const nowPin = Date.now();
    updatePinnedAbsence(crewState.kru, crewState.teman, mancingConfig.pinnedCrew, pinnedAbsentSince, nowPin);
    const visible = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
    notePinnedPresence(crewState.teman, mancingConfig.pinnedCrew, pinnedLastSeen, visible, nowPin);
    const t = pickPinnedReinvite(crewState.kru, crewState.teman, mancingConfig.pinnedCrew, pinnedInviteAt, nowPin, pinnedAbsentSince, visible, pinnedLastSeen);
    if (!t) return;
    pinnedInviteAt[t.id] = Date.now();
    updateStatusMsg("📌 Ajak Ulang Kru", `${t.nama} tidak di kapal · mengirim ajakan lagi...`, "#5eead4");
    crewAction(`ajak:${t.id}`, { aksi: "ajak", teman: t.id });
  }

  function isCrewPinned(id) {
    return mancingConfig.pinnedCrew.some(p => p.id === id);
  }

  function togglePinCrew(id, nama) {
    if (!id) return;
    if (isCrewPinned(id)) {
      mancingConfig.pinnedCrew = mancingConfig.pinnedCrew.filter(p => p.id !== id);
    } else {
      mancingConfig.pinnedCrew = normalizePinnedCrew([...mancingConfig.pinnedCrew, { id, nama }]);
    }
    saveMancingSettings();
    crewState.sig = "";
    renderCrewPanel();
    maybeReinvitePinnedCrew();
  }

  function unpinCrewByName(nama) {
    const before = mancingConfig.pinnedCrew.length;
    mancingConfig.pinnedCrew = mancingConfig.pinnedCrew.filter(p => p.nama !== nama);
    if (mancingConfig.pinnedCrew.length !== before) saveMancingSettings();
  }

  async function crewAction(busyId, body) {
    if (crewState.busyId) return;
    extKruLogPush("ext-post", { aksi: body?.aksi || null, id: body?.id || body?.teman || null, busyId });
    crewState.busyId = busyId;
    renderCrewPanel();
    try {
      const res = await fetch("/api/pancing/kru", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error?.message || data?.message || `HTTP ${res.status}`);
      crewState.error = null;
    } catch (err) {
      crewState.error = err?.message || "Aksi kru gagal";
    } finally {
      crewState.busyId = null;
      await fetchCrewState(true);
    }
  }

  // Mode Numpang: terima ajakan otomatis lewat tombol "Naik" di kartu ajakan game (tampil di fase jalan)
  let lastAjakanNaikTime = 0;
  function autoAcceptAjakan() {
    if (mancingConfig.crewMode !== "numpang") return false;
    if (!lobbyState.active || lobbyState.role !== "guest" || !lobbyState.lobby) return false;
    const myName = String(getMyCrewName() || "").trim().toLowerCase();
    const myMember = (lobbyState.lobby.members || []).find(m => String(m.name || "").trim().toLowerCase() === myName);
    if (!myMember || !myMember.accepted) return false;
    const st = readNumpangState();
    if (st.aboard || !st.btnNaik || st.btnNaik.disabled || st.btnNaik.getAttribute("aria-busy")) return false;
    // Terima hanya bila kapal pengajak terlihat; bila jauh, client game akan auto "turun" 12 dtk setelah naik.
    const visible = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
    if (!visible.has(String(st.pengajak || "").trim().toLowerCase())) return false;
    stopAutopilot(); // berhenti dulu sebelum naik (jangan biarkan perahu sendiri tetap melaju)
    const nowAjak = performance.now();
    if (nowAjak - lastAjakanNaikTime <= 4000) return true;
    lastAjakanNaikTime = nowAjak;
    extKruLogPush("ext-terima-ajakan", { dari: st.pengajak || null });
    updateStatusMsg("🚣 Naik Kapal Teman!", `Menerima ajakan ${st.pengajak || "teman"}...`, "#22c55e");
    naturalClick(st.btnNaik);
    setTimeout(() => fetchCrewState(true), 1500);
    return true;
  }

  function renderCrewPanel() {
    const isNumpang = mancingConfig.crewMode === "numpang";
    const pilotPanel = document.getElementById("ks-crew-pilot-panel");
    const numpangPanel = document.getElementById("ks-crew-numpang-panel");
    const hostLobbyCtrl = document.getElementById("ks-lobby-host-controls");
    const guestLobbyCtrl = document.getElementById("ks-lobby-guest-controls");
    const lobbyDivider = document.getElementById("ks-lobby-divider");
    const tplGrid = document.getElementById("ks-tpl-grid");
    const hosting = lobbyState.active && lobbyState.role === "host";
    const joinedGuest = lobbyState.active && lobbyState.role === "guest";
    if (hostLobbyCtrl) hostLobbyCtrl.style.display = (isNumpang || joinedGuest) ? "none" : "block";
    if (guestLobbyCtrl) guestLobbyCtrl.style.display = hosting ? "none" : "flex";
    if (lobbyDivider) lobbyDivider.style.display = (hosting || joinedGuest || isNumpang) ? "none" : "inline";
    // User yang join tetap bisa memilih preset & pengaturan mancingnya sendiri
    if (tplGrid) tplGrid.style.display = "grid";
    const badge = document.getElementById("ks-crew-badge");

    const kru = crewState.kru;
    const errHtml = crewState.error ? `<div style="color:#fca5a5;">${escapeHtml(crewState.error)}</div>` : "";
    let html = "";
    let badgeText = "";
    let showPilotPanel = false;
    let showNumpangPanel = false;
    if (isNumpang) {
      const st = readNumpangState();
      const kapten = kru?.kapten || null;
      if (kapten || st.aboard) {
        const namaKapten = kapten?.nama || st.kaptenNama || "teman";
        const kapal = kapten?.namaKapal ? `${String(kapten.namaKapal).toLowerCase()} milik ` : "kapal ";
        const kursi = kapten?.kursi ? ` · kursi ${kapten.kursi}` : "";
        const lain = Array.isArray(kapten?.teman) && kapten.teman.length ? `<div>Juga di kapal: ${escapeHtml(kapten.teman.join(", "))}</div>` : "";
        html = `<div style="color:#4ade80;font-weight:700;">✓ Ikut ${escapeHtml(kapal)}${escapeHtml(namaKapten)}${escapeHtml(kursi)}</div>${lain}` +
          `<div style="color:#fbbf24;">⚠️ Jaga tab ini tetap terbuka.</div>` +
          `<button type="button" class="ks-tpl-btn" data-crew-action="turun-self" style="margin-top:4px;width:100%;">${crewState.busyId === "turun-self" ? "⏳" : "⬇️"} Turun ke perahuku</button>`;
        badgeText = "Di kapal teman";
        showNumpangPanel = true;
      } else if (st.hasAjakan || (Array.isArray(kru?.ajakan) && kru.ajakan.length)) {
        const dari = st.pengajak || kru?.ajakan?.[0]?.nama || "teman";
        html = `<div style="color:#fbbf24;font-weight:700;">📨 Ajakan in-game dari ${escapeHtml(dari)}...</div>`;
        badgeText = "Ada ajakan";
        showNumpangPanel = true;
      }
    } else if (kru?.kapten) {
      html = `<div style="color:#fbbf24;">Kamu sedang ikut kapal ${escapeHtml(kru.kapten.nama || "teman")}.</div>` +
        `<button type="button" class="ks-tpl-btn" data-crew-action="turun-self" style="margin-top:4px;width:100%;">⬇️ Turun ke perahuku</button>`;
      badgeText = "Sedang numpang";
      showPilotPanel = true;
    } else if (kru) {
      const sum = summarizeCrew(kru, crewState.teman);
      badgeText = sum.used > 0 ? `Kru ${sum.used}/${sum.kursi}` : "";
      const row = (label, sub, action, id, btnLabel, disabled, nama = "") =>
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:3px 0;border-top:1px solid rgba(255,255,255,0.05);">` +
        `<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><b style="color:#e5e7eb;">${escapeHtml(label)}</b> <span style="color:#6b7280;">${escapeHtml(sub)}</span></span>` +
        `<button type="button" class="ks-tpl-btn" data-crew-action="${action}" data-crew-id="${escapeHtml(String(id))}" data-crew-nama="${escapeHtml(String(nama || ""))}" style="padding:3px 8px;font-size:9.6px;"${disabled ? " disabled" : ""}>${crewState.busyId === `${action}:${id}` ? "⏳" : escapeHtml(btnLabel)}</button></div>`;
      // Tamu lobby sudah tampil (digabung) di daftar lobby: jangan diulang di sini
      const lobbyNames = new Set(lobbyState.active && lobbyState.role === "host" ? (lobbyState.lobby?.members || []).map(m => normName(m?.name)) : []);
      const penLain = sum.penumpang.filter(p => !lobbyNames.has(normName(p?.nama)));
      const sentLain = sum.terkirim.filter(p => !lobbyNames.has(normName(p?.nama)));
      html += penLain.map(p => row(`🪑 ${p.nama}`, "di kapal", "turunkan", p.id, "Turunkan", !!crewState.busyId, p.nama)).join("");
      html += sentLain.map(p => row(`⏳ ${p.nama}`, "menunggu ACC in-game", "batal", p.id, "Batal", !!crewState.busyId, p.nama)).join("");
      showPilotPanel = Boolean(penLain.length || sentLain.length || crewState.error || crewState.friendNote);
    }
    if (pilotPanel) pilotPanel.style.display = showPilotPanel ? "block" : "none";
    if (numpangPanel) numpangPanel.style.display = showNumpangPanel ? "block" : "none";
    if (badge) {
      badge.textContent = badgeText;
      badge.style.color = isNumpang ? "#38bdf8" : "#5eead4";
    }
    const target = document.getElementById(isNumpang ? "ks-crew-numpang-status" : "ks-crew-list");
    const friendHtml = crewState.friendNote ? `<div style="color:#86efac;">${escapeHtml(crewState.friendNote)}</div>` : "";
    const finalHtml = html + friendHtml + errHtml;
    if (target && crewState.sig !== `${mancingConfig.crewMode}|${finalHtml}`) {
      crewState.sig = `${mancingConfig.crewMode}|${finalHtml}`;
      target.innerHTML = finalHtml;
    }
  }

  // ---- Host Lobby Server (Pilot <-> Numpang lewat Control Server) ----
  const LOBBY_SERVER_KEY = "ks_mancing_lobby_server";
  const DEFAULT_LOBBY_SERVER = "https://ojol.jnck.pl";
  const lobbyState = {
    serverUrl: (() => {
      try { return localStorage.getItem(LOBBY_SERVER_KEY) || DEFAULT_LOBBY_SERVER; }
      catch (_) { return DEFAULT_LOBBY_SERVER; }
    })(),
    serverStatus: "unknown", // "unknown" | "checking" | "connected" | "disconnected"
    active: false,
    role: null,
    code: "",
    lobby: null,
    scanned: [],
    error: null,
    versionMismatch: null,
    timer: null,
    hostToken: "",    // rahasia Host dari server (wajib untuk heartbeat/undang/kick/tutup)
    memberToken: "",  // rahasia tamu dari server (mengikat nama ke klien ini)
    reconnectSince: 0 // tamu: lobby hilang sementara (Host refresh/server restart) -> coba ulang dulu
  };
  const LOBBY_GUEST_GRACE_MS = 30000;
  const LOBBY_SESSION_KEY = "ks_mancing_lobby_session";

  function getExtensionVersion() {
    try {
      return (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.getManifest === "function")
        ? (chrome.runtime.getManifest()?.version || "0.0.0")
        : "0.0.0";
    } catch (_) {
      return "0.0.0";
    }
  }

  // Versi protokol lobby (REST/WebSocket), terpisah dari versi extension: rilis patch/minor/major extension
  // tidak memblokir lobby. Naikkan hanya bila format pesan lobby berubah tidak kompatibel (samakan dengan
  // LOBBY_PROTOCOL_VERSION di app/web/mancing_lobby.py).
  const LOBBY_PROTOCOL_VERSION = 1;

  function saveLobbySession() {
    try {
      if (lobbyState.active && lobbyState.role && lobbyState.code) {
        localStorage.setItem(LOBBY_SESSION_KEY, JSON.stringify({
          active: true,
          role: lobbyState.role,
          code: lobbyState.code,
          token: lobbyState.role === "host" ? lobbyState.hostToken : lobbyState.memberToken
        }));
      } else {
        localStorage.removeItem(LOBBY_SESSION_KEY);
      }
    } catch (_) {}
  }

  async function restoreLobbySession() {
    let saved = null;
    try {
      const raw = localStorage.getItem(LOBBY_SESSION_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch (_) {}
    if (!saved || !saved.active || !saved.code || (saved.role !== "host" && saved.role !== "guest")) return;
    if (!crewState.kru) await fetchCrewState(true);
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = "Nama profil game belum terbaca · refresh halaman untuk melanjutkan lobby.";
      renderLobbyPanel();
      return;
    }
    lobbyState.active = true;
    lobbyState.role = saved.role;
    lobbyState.code = String(saved.code).trim().toUpperCase();
    lobbyState.hostToken = saved.role === "host" ? String(saved.token || "") : "";
    lobbyState.memberToken = saved.role === "guest" ? String(saved.token || "") : "";
    lobbyState.reconnectSince = 0;
    lobbyState.error = null;
    if (lobbyState.timer) clearInterval(lobbyState.timer);
    await heartbeatLobby();
    if (lobbyState.active) {
      lobbyState.timer = setInterval(heartbeatLobby, 4000);
      if (lobbyState.role === "guest" && !mancingConfig.autoMancing) {
        updateStatusMsg("✓ Gabung Lobby!", "Kursi didapat! Pilih preset & setting mancing lalu klik Mulai (Host menjemput otomatis).", "#4ade80");
      }
    }
    renderCrewPanel();
    renderLobbyPanel();
  }

  function getLobbyBaseUrl() {
    return String(lobbyState.serverUrl || DEFAULT_LOBBY_SERVER).trim().replace(/\/+$/, "");
  }

  function lobbyApiRequest(path, method = "GET", body = undefined) {
    const url = `${getLobbyBaseUrl()}${path}`;
    if (typeof chrome !== "undefined" && chrome.runtime && typeof chrome.runtime.sendMessage === "function") {
      return new Promise((resolve) => {
        // Setelah extension di-reload/update, script lama kehilangan konteks (chrome.runtime.id hilang)
        // dan sendMessage melempar "Extension context invalidated". Hentikan lobby & minta refresh.
        const invalidated = () => {
          if (lobbyState.timer) { clearInterval(lobbyState.timer); lobbyState.timer = null; }
          lobbyState.error = "Extension diperbarui. Refresh halaman untuk lanjut.";
          resolve({ ok: false, status: 0, error: lobbyState.error, contextInvalidated: true });
        };
        try {
          chrome.runtime.sendMessage({ type: "ks_mancing_lobby_req", url, method, body }, (res) => {
            const lastErr = chrome.runtime.lastError;
            if (lastErr && /context invalidated/i.test(lastErr.message || "")) return invalidated();
            resolve(res || { ok: false, status: 0, error: lastErr?.message || "Background tidak merespons" });
          });
        } catch (e) {
          if (/context invalidated/i.test(e?.message || "")) return invalidated();
          resolve({ ok: false, status: 0, error: e?.message || "Gagal menghubungi extension" });
        }
      });
    }
    const init = { method, headers: { "content-type": "application/json" } };
    if (method === "POST" && body !== undefined) init.body = JSON.stringify(body);
    return fetch(url, init)
      .then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => null) }))
      .catch((e) => ({ ok: false, status: 0, error: e?.message || "Gagal terhubung" }));
  }

  function getMyCrewName() {
    return pancingProfile.nama || crewState.kru?.saya?.nama || crewState.kru?.nama || "Warga";
  }

  // Nama asli dari profil game (bukan fallback "Warga"): wajib sebelum ikut lobby agar tidak bertabrakan.
  function hasRealCrewName() {
    return Boolean(String(pancingProfile.nama || crewState.kru?.saya?.nama || crewState.kru?.nama || "").trim());
  }

  async function ensureMyCrewName() {
    if (pancingProfile.nama) return pancingProfile.nama;
    try {
      const meRes = await fetch("/api/game/me", { credentials: "same-origin", cache: "no-store" });
      const meData = meRes.ok ? await meRes.json().catch(() => null) : null;
      const nick = meData?.profile?.nickname || meData?.nickname || meData?.profile?.nama || meData?.nama || "";
      if (nick) pancingProfile.nama = String(nick).trim();
    } catch (_) {}
    return getMyCrewName();
  }

  // Kursi tamu lobby = maxSeats (termasuk kapten) - 1. Terpakai = di-ACC / di kapal / penumpang in-game.
  function lobbyGuestSeats(lobby) {
    const cap = Math.max(0, (Number(lobby?.maxSeats) || 1) - 1);
    const used = new Set();
    for (const m of Array.isArray(lobby?.members) ? lobby.members : []) {
      if (m?.accepted || m?.aboard) used.add(String(m.name || "").trim().toLowerCase());
    }
    for (const p of Array.isArray(lobby?.passengers) ? lobby.passengers : []) used.add(String(p || "").trim().toLowerCase());
    used.delete("");
    return { used: used.size, cap, full: used.size >= cap };
  }

  function autoInviteLobbyGuests(lobby) {
    if (!lobby || !Array.isArray(lobby.members) || !Array.isArray(crewState.teman)) return;
    if (mancingConfig.crewMode !== "pilot" || crewState.busyId) return;
    // Jangan kirim ajakan in-game melebihi kursi teman kapal (penumpang + ajakan terkirim)
    const kursiKapal = Number(crewState.kru?.kursi) || 0;
    const terpakaiKapal = (crewState.kru?.penumpang || []).length + (crewState.kru?.terkirim || []).length;
    if (kursiKapal > 0 && terpakaiKapal >= kursiKapal) return;
    const visible = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
    const temanByName = new Map(crewState.teman.map(t => [String(t.nama || "").toLowerCase(), t]));
    const terkirim = new Set((crewState.kru?.terkirim || []).map(p => String(p?.nama || "").toLowerCase()));
    const penumpang = new Set((crewState.kru?.penumpang || []).map(p => String(p?.nama || "").toLowerCase()));
    const nowMs = Date.now();
    for (const m of lobby.members) {
      if (!m.accepted || m.aboard) continue;
      const key = String(m.name || "").trim().toLowerCase();
      if (!key || terkirim.has(key) || penumpang.has(key)) continue;
      if (!visible.has(key) || !isLobbyMemberVerified(m)) continue;
      const t = temanByName.get(key);
      if (!t || (pinnedInviteAt[t.id] && nowMs - pinnedInviteAt[t.id] < 10000)) continue;
      pinnedInviteAt[t.id] = nowMs;
      updateStatusMsg("📨 Ajakan In-Game", `${t.nama} sudah ACC di lobby & terlihat dekat · mengirim ajakan naik...`, "#5eead4");
      crewAction(`ajak:${t.id}`, { aksi: "ajak", teman: t.id });
      break;
    }
  }

  async function inviteFriendToLobby(name) {
    if (!lobbyState.active || lobbyState.role !== "host" || !lobbyState.code || !name) return;
    const res = await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(lobbyState.code)}/invite`, "POST", { name, hostToken: lobbyState.hostToken });
    if (res.ok && res.data?.lobby) {
      lobbyState.lobby = res.data.lobby;
      lobbyState.error = null;
      syncBoatFriends(true);
    } else {
      lobbyState.error = res.data?.detail || res.error || `HTTP ${res.status}`;
    }
    renderLobbyPanel();
  }

  // Host saja: accept = beri kursi, reject = keluarkan (server menahan nama tsb 10 menit).
  async function decideLobbyMember(code, name, accept) {
    if (!code || !name || lobbyState.role !== "host" || !lobbyState.hostToken) return;
    const res = await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(code)}/decide`, "POST", { name, accept, hostToken: lobbyState.hostToken });
    if (res.ok && res.data?.lobby) {
      if (lobbyState.active && lobbyState.code === code) lobbyState.lobby = res.data.lobby;
      lobbyState.error = null;
      if (accept) syncBoatFriends(true);
    } else {
      lobbyState.error = res.data?.detail || res.error || `HTTP ${res.status}`;
    }
    if (lobbyState.active && lobbyState.role === "host") {
      autoInviteLobbyGuests(lobbyState.lobby);
    }
    renderLobbyPanel();
  }

  // ---- Realtime lobby (WebSocket via background) dengan fallback REST ----
  // Mutasi & heartbeat lewat WebSocket bila tersambung; bila putus otomatis kembali ke REST (polling 4 dtk)
  // dan menyambung ulang dengan backoff. Server mem-push snapshot lobby di setiap perubahan.
  const LOBBY_WS_PORT_NAME = "ks_mancing_lobby_ws";
  const LOBBY_WS_PING_MS = 15000;
  const LOBBY_WS_MAX_BACKOFF_MS = 30000;
  const lobbyWs = { port: null, open: false, code: "", backoffMs: 1000, reconnectTimer: null, pingTimer: null, disabled: false, reqSeq: 0 };
  let lobbyHbBusy = false;
  let lobbyInstantSig = "";
  let lobbyInstantAt = 0;
  let lobbyMemberSig = "";

  function lobbyWsUrl(code) {
    const base = getLobbyBaseUrl().replace(/^http(s?):\/\//i, (_m, sec) => (sec ? "wss://" : "ws://"));
    const token = lobbyState.role === "host" ? lobbyState.hostToken : lobbyState.memberToken;
    return `${base}/api/mancing-lobby/ws/${encodeURIComponent(code)}?v=${encodeURIComponent(getExtensionVersion())}&p=${LOBBY_PROTOCOL_VERSION}&token=${encodeURIComponent(token || "")}`;
  }

  function lobbyWsCanSend() {
    return Boolean(lobbyWs.port && lobbyWs.open && lobbyWs.code && lobbyWs.code === lobbyState.code);
  }

  function lobbyWsSend(data) {
    if (!lobbyWsCanSend()) return false;
    try {
      lobbyWs.port.postMessage({ type: "send", data });
      return true;
    } catch (_) {
      lobbyWsDisconnect(true);
      return false;
    }
  }

  function lobbyWsClearTimers() {
    if (lobbyWs.reconnectTimer) { clearTimeout(lobbyWs.reconnectTimer); lobbyWs.reconnectTimer = null; }
    if (lobbyWs.pingTimer) { clearInterval(lobbyWs.pingTimer); lobbyWs.pingTimer = null; }
  }

  // reconnect=true: putus tak sengaja -> jadwalkan sambung ulang (selama lobby masih aktif)
  function lobbyWsDisconnect(reconnect = false) {
    lobbyWsClearTimers();
    const port = lobbyWs.port;
    lobbyWs.port = null;
    lobbyWs.open = false;
    if (port) {
      try { port.postMessage({ type: "close" }); } catch (_) {}
      try { port.disconnect(); } catch (_) {}
    }
    if (reconnect) lobbyWsScheduleReconnect();
    else lobbyWs.code = "";
  }

  function lobbyWsScheduleReconnect() {
    if (lobbyWs.reconnectTimer || lobbyWs.disabled || !lobbyState.active || !lobbyState.code) return;
    const delay = lobbyWs.backoffMs;
    lobbyWs.backoffMs = Math.min(LOBBY_WS_MAX_BACKOFF_MS, lobbyWs.backoffMs * 2);
    lobbyWs.reconnectTimer = setTimeout(() => {
      lobbyWs.reconnectTimer = null;
      ensureLobbyWs();
    }, delay);
  }

  function ensureLobbyWs() {
    const token = lobbyState.role === "host" ? lobbyState.hostToken : lobbyState.memberToken;
    if (!lobbyState.active || !lobbyState.code || !token) {
      if (lobbyWs.port || lobbyWs.reconnectTimer) lobbyWsDisconnect(false);
      return;
    }
    if (lobbyWs.disabled) return;
    if (lobbyWs.port && lobbyWs.code === lobbyState.code) return;
    if (lobbyWs.port) lobbyWsDisconnect(false); // kode lobby berganti
    if (typeof chrome === "undefined" || !chrome.runtime || typeof chrome.runtime.connect !== "function") return;
    let port;
    try {
      port = chrome.runtime.connect({ name: LOBBY_WS_PORT_NAME });
    } catch (_) {
      return; // context invalidated: REST yang menangani & menampilkan pesan refresh
    }
    lobbyWs.port = port;
    lobbyWs.code = lobbyState.code;
    lobbyWs.open = false;
    port.onMessage.addListener((msg) => {
      if (lobbyWs.port !== port) return;
      if (msg?.type === "ws_open") {
        lobbyWs.open = true;
        lobbyWs.backoffMs = 1000;
        if (lobbyWs.pingTimer) clearInterval(lobbyWs.pingTimer);
        lobbyWs.pingTimer = setInterval(() => lobbyWsSend({ type: "ping" }), LOBBY_WS_PING_MS);
        renderLobbyPanel();
        heartbeatLobby(); // segarkan status kita lewat kanal realtime
      } else if (msg?.type === "ws_message") {
        handleLobbyWsMessage(msg.data);
      } else if (msg?.type === "ws_close") {
        const wasOpen = lobbyWs.open;
        lobbyWs.open = false;
        if (msg.code === 4426 || msg.code === 4403) {
          lobbyWs.disabled = true; // versi ditolak: biarkan REST menampilkan pesan update
          lobbyWsDisconnect(false);
        } else {
          lobbyWsDisconnect(true);
        }
        if (wasOpen) renderLobbyPanel();
      }
    });
    port.onDisconnect.addListener(() => {
      if (lobbyWs.port !== port) return;
      void chrome.runtime.lastError;
      lobbyWs.port = null;
      lobbyWs.open = false;
      lobbyWsClearTimers();
      lobbyWsScheduleReconnect();
      renderLobbyPanel();
    });
    try {
      port.postMessage({ type: "open", url: lobbyWsUrl(lobbyState.code) });
    } catch (_) {
      lobbyWsDisconnect(true);
    }
  }

  function applyLobbySnapshot(lobby) {
    if (!lobby || !lobbyState.active || String(lobby.code || "").toUpperCase() !== lobbyState.code) return;
    lobbyState.lobby = lobby;
    const sig = (lobby.members || []).map(m => normName(m?.name)).sort().join(",");
    const isNewMember = sig !== lobbyMemberSig && sig.split(",").some(n => n && !lobbyMemberSig.split(",").includes(n));
    lobbyMemberSig = sig;
    // Anggota baru: langsung sinkron pertemanan (syarat ajakan in-game) tanpa menunggu jeda 30 dtk
    syncBoatFriends(isNewMember);
    if (lobbyState.role === "host") autoInviteLobbyGuests(lobby);
  }

  function handleLobbyWsMessage(data) {
    if (!data || !lobbyState.active) return;
    if (data.type === "lobby") {
      applyLobbySnapshot(data.lobby);
      renderLobbyPanel();
    } else if (data.type === "closed") {
      if (String(data.code || "").toUpperCase() !== lobbyState.code) return;
      if (lobbyState.role === "host") {
        heartbeatLobby(); // lobby kedaluwarsa di server: daftarkan ulang (tamu ikut dipulihkan)
      } else if (data.grace) {
        applyGuestHeartbeatResult({ ok: false, status: 404, data: { detail: "Host terputus sementara." } });
        renderLobbyPanel();
      } else {
        leaveGuestLobbyLocally("Host menutup lobby.");
        renderLobbyPanel();
      }
    } else if (data.type === "kicked") {
      if (String(data.code || "").toUpperCase() !== lobbyState.code || lobbyState.role !== "guest") return;
      leaveGuestLobbyLocally("Kamu dikeluarkan Host dari lobby ini.");
      renderLobbyPanel();
    } else if (data.type === "result") {
      const res = { ok: Boolean(data.ok), status: Number(data.status) || 0, data: data.data || null };
      if (data.op === "host" && lobbyState.role === "host") applyHostHeartbeatResult(res);
      else if (data.op === "join" && lobbyState.role === "guest") applyGuestHeartbeatResult(res);
      renderLobbyPanel();
    } else if (data.type === "error" && Number(data.status) === 426) {
      lobbyWs.disabled = true;
    }
  }

  function buildHostHeartbeatPayload(myName) {
    const penumpang = Array.isArray(crewState.kru?.penumpang) ? crewState.kru.penumpang.map(p => p?.nama).filter(Boolean) : [];
    return {
      code: lobbyState.code || null,
      hostToken: lobbyState.hostToken || null,
      hostName: myName,
      shipName: crewState.kru?.namaKapal || null,
      maxSeats: Math.max(2, (Number(crewState.kru?.kursi) || 0) + 1),
      status: getHostLobbyStatus(),
      spot: typeof liveShipData.x === "number" && typeof liveShipData.z === "number"
        ? { x: Math.round(liveShipData.x), z: Math.round(liveShipData.z) }
        : null,
      passengers: penumpang,
      clientVersion: getExtensionVersion(),
      clientProtocol: LOBBY_PROTOCOL_VERSION
    };
  }

  function buildGuestHeartbeatPayload(myName) {
    const st = readNumpangState();
    return {
      name: myName,
      memberToken: lobbyState.memberToken || null,
      aboard: Boolean(st.aboard || crewState.kru?.kapten),
      pos: typeof liveShipData.x === "number" && typeof liveShipData.z === "number"
        ? { x: Math.round(liveShipData.x), z: Math.round(liveShipData.z) }
        : null,
      clientVersion: getExtensionVersion(),
      clientProtocol: LOBBY_PROTOCOL_VERSION
    };
  }

  function applyHostHeartbeatResult(res) {
    if (res.ok && res.data?.lobby) {
      lobbyState.code = res.data.code || res.data.lobby.code;
      if (res.data.hostToken) lobbyState.hostToken = res.data.hostToken;
      lobbyState.error = null;
      lobbyState.versionMismatch = null;
      saveLobbySession();
      applyLobbySnapshot(res.data.lobby);
    } else {
      lobbyState.error = res.data?.detail || res.error || `HTTP ${res.status}`;
      if (res.status === 426) {
        lobbyState.versionMismatch = true;
        lobbyState.active = false;
        clearInterval(lobbyState.timer);
        lobbyState.timer = null;
        lobbyWsDisconnect(false);
      } else if (res.status === 403) {
        // Kode sudah dipakai Host lain (token beda): buat lobby baru dengan kode baru
        lobbyWsDisconnect(false);
        lobbyState.code = "";
        lobbyState.hostToken = "";
        saveLobbySession();
        setTimeout(() => heartbeatLobby(), 0);
      }
    }
  }

  function leaveGuestLobbyLocally(message) {
    lobbyState.error = message || null;
    lobbyState.active = false;
    lobbyState.role = null;
    lobbyState.code = "";
    lobbyState.lobby = null;
    lobbyState.memberToken = "";
    lobbyState.reconnectSince = 0;
    saveLobbySession();
    clearInterval(lobbyState.timer);
    lobbyState.timer = null;
    lobbyWsDisconnect(false);
    mancingConfig.crewMode = "pilot";
    saveMancingSettings();
    renderCrewPanel();
  }

  function applyGuestHeartbeatResult(res) {
    if (res.ok && res.data?.lobby) {
      if (res.data.memberToken) lobbyState.memberToken = res.data.memberToken;
      lobbyState.error = null;
      lobbyState.versionMismatch = null;
      lobbyState.reconnectSince = 0;
      saveLobbySession();
      applyLobbySnapshot(res.data.lobby);
      ensureLobbyWs();
      return;
    }
    const detail = res.data?.detail || res.error || `HTTP ${res.status}`;
    if (res.status === 426) {
      lobbyState.versionMismatch = true;
      leaveGuestLobbyLocally(detail);
    } else if (res.status === 403) {
      leaveGuestLobbyLocally(detail); // dikeluarkan Host / nama dipakai tamu lain
    } else if (res.status === 404) {
      // Host refresh / server restart: tunggu sampai LOBBY_GUEST_GRACE_MS sebelum menyerah
      const nowG = Date.now();
      if (!lobbyState.reconnectSince) lobbyState.reconnectSince = nowG;
      if (nowG - lobbyState.reconnectSince > LOBBY_GUEST_GRACE_MS) {
        leaveGuestLobbyLocally("Lobby tidak ditemukan atau sudah tutup.");
      } else {
        const left = Math.ceil((LOBBY_GUEST_GRACE_MS - (nowG - lobbyState.reconnectSince)) / 1000);
        lobbyState.error = `Host terputus · mencoba menyambung ulang (${left} dtk)...`;
      }
    } else {
      lobbyState.error = detail; // error jaringan sementara: tetap di lobby, coba lagi heartbeat berikutnya
    }
  }

  async function heartbeatLobby() {
    if (!lobbyState.active) {
      lobbyWsDisconnect(false);
      return;
    }
    const myName = await ensureMyCrewName();
    if (!lobbyState.active) return;
    const role = lobbyState.role;
    const payload = role === "host" ? buildHostHeartbeatPayload(myName) : buildGuestHeartbeatPayload(myName);
    // Realtime: kirim lewat WebSocket (balasan 'result' diproses handleLobbyWsMessage)
    if (lobbyState.code && lobbyWsSend({ type: role === "host" ? "host" : "join", reqId: ++lobbyWs.reqSeq, payload })) return;
    // Fallback REST
    if (lobbyHbBusy) return;
    lobbyHbBusy = true;
    try {
      if (role === "host") {
        applyHostHeartbeatResult(await lobbyApiRequest("/api/mancing-lobby/host", "POST", payload));
      } else if (role === "guest" && lobbyState.code) {
        applyGuestHeartbeatResult(await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(lobbyState.code)}/join`, "POST", payload));
      }
    } finally {
      lobbyHbBusy = false;
    }
    ensureLobbyWs();
    renderLobbyPanel();
  }

  // Heartbeat instan saat status penting berubah (fase Host / tamu naik-turun / penumpang) — tidak menunggu 4 dtk
  function maybeLobbyInstantHeartbeat() {
    if (!lobbyState.active || !lobbyState.code) return;
    let sig;
    if (lobbyState.role === "host") {
      const pen = (crewState.kru?.penumpang || []).map(p => p?.nama).filter(Boolean).sort().join(",");
      sig = `h|${getHostLobbyStatus()}|${pen}|${Number(crewState.kru?.kursi) || 0}`;
    } else {
      sig = `g|${Boolean(readNumpangState().aboard || crewState.kru?.kapten)}`;
    }
    if (sig === lobbyInstantSig) return;
    const nowI = performance.now();
    if (nowI - lobbyInstantAt < 300) return;
    lobbyInstantSig = sig;
    lobbyInstantAt = nowI;
    heartbeatLobby();
  }

  async function startHostLobby() {
    if (!crewState.kru || !pancingProfile.nama) await fetchCrewState(true);
    const kursiTeman = Math.max(0, Number(crewState.kru?.kursi) || 0);
    if (kursiTeman < 1) {
      lobbyState.error = `Butuh kapal dengan kursi teman (> 1 slot) untuk buka Host Lobby (kapalmu 0 kursi teman).`;
      renderLobbyPanel();
      return;
    }
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = "Nama profil game belum terbaca · refresh halaman lalu coba lagi.";
      renderLobbyPanel();
      return;
    }
    if (lobbyState.timer) clearInterval(lobbyState.timer);
    mancingConfig.crewMode = "pilot";
    saveMancingSettings();
    lobbyState.active = true;
    lobbyState.role = "host";
    lobbyState.code = "";
    lobbyState.hostToken = "";
    lobbyState.error = null;
    await heartbeatLobby();
    if (lobbyState.active) lobbyState.timer = setInterval(heartbeatLobby, 4000);
    renderCrewPanel();
  }

  async function joinServerLobby(code) {
    const clean = String(code || "").trim().toUpperCase();
    if (!clean) {
      lobbyState.error = "Masukkan kode lobby dulu.";
      renderLobbyPanel();
      return;
    }
    if (lobbyState.timer) clearInterval(lobbyState.timer);
    if (!crewState.kru || !pancingProfile.nama) await fetchCrewState(true);
    await ensureMyCrewName();
    if (!hasRealCrewName()) {
      lobbyState.error = "Nama profil game belum terbaca · refresh halaman lalu coba lagi.";
      renderLobbyPanel();
      return;
    }
    mancingConfig.crewMode = "numpang";
    saveMancingSettings();
    lobbyState.active = true;
    lobbyState.role = "guest";
    if (lobbyState.code !== clean) lobbyState.memberToken = "";
    lobbyState.code = clean;
    lobbyState.reconnectSince = 0;
    lobbyState.error = null;
    await heartbeatLobby();
    if (lobbyState.active) {
      lobbyState.timer = setInterval(heartbeatLobby, 4000);
      if (!mancingConfig.autoMancing) {
        updateStatusMsg("✓ Gabung Lobby!", "Kursi didapat! Pilih preset & setting mancing lalu klik Mulai (Host menjemput otomatis).", "#4ade80");
      }
    }
    renderCrewPanel();
  }

  async function stopServerLobby() {
    if (lobbyState.timer) clearInterval(lobbyState.timer);
    lobbyState.timer = null;
    lobbyWsDisconnect(false);
    const prevCode = lobbyState.code;
    const prevRole = lobbyState.role;
    lobbyState.active = false;
    lobbyState.role = null;
    lobbyState.lobby = null;
    lobbyState.error = null;
    if (prevRole === "guest") {
      mancingConfig.crewMode = "pilot";
      saveMancingSettings();
    }
    const prevHostToken = lobbyState.hostToken;
    const prevMemberToken = lobbyState.memberToken;
    lobbyState.hostToken = "";
    lobbyState.memberToken = "";
    lobbyState.reconnectSince = 0;
    if (prevRole === "guest" && (readNumpangState().aboard || crewState.kru?.kapten)) {
      // Putus lobby saat masih di kapal Host: turun juga in-game agar tidak tertinggal di kapal
      crewAction("turun-self", { aksi: "turun" });
    }
    if (prevCode) {
      await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(prevCode)}/leave`, "POST", {
        role: prevRole === "host" ? "host" : "guest",
        name: getMyCrewName(),
        hostToken: prevRole === "host" ? prevHostToken : undefined,
        memberToken: prevRole === "guest" ? prevMemberToken : undefined
      });
    }
    if (prevRole === "host") lobbyState.code = "";
    saveLobbySession();
    renderLobbyPanel();
    renderCrewPanel();
  }

  async function scanServerLobbies() {
    lobbyState.serverStatus = "checking";
    renderLobbyPanel();
    await ensureMyCrewName();
    const myVer = getExtensionVersion();
    const res = await lobbyApiRequest(`/api/mancing-lobby?v=${encodeURIComponent(myVer)}&p=${LOBBY_PROTOCOL_VERSION}`, "GET");
    if (res.ok && Array.isArray(res.data?.lobbies)) {
      lobbyState.serverStatus = "connected";
      // Kompatibilitas ditentukan protokol lobby, bukan versi extension
      const minProto = Number(res.data.minProtocol) || 0;
      if (res.data.versionOk === false || (minProto && LOBBY_PROTOCOL_VERSION < minProto)) {
        lobbyState.versionMismatch = true;
        lobbyState.scanned = [];
        lobbyState.error = `Extension v${myVer} memakai protokol lobby lama (v${LOBBY_PROTOCOL_VERSION}, server wajib >= v${minProto || "?"}). Silakan update & reload extension.`;
      } else {
        lobbyState.versionMismatch = null;
        lobbyState.scanned = res.data.lobbies;
        lobbyState.error = null;
        syncBoatFriends(false);
      }
    } else {
      lobbyState.serverStatus = "disconnected";
      lobbyState.scanned = [];
      lobbyState.error = res.data?.detail || res.error || `HTTP ${res.status}`;
    }
    renderLobbyPanel();
  }

  function renderLobbyPanel() {
    const statusBadge = document.getElementById("ks-lobby-server-status");
    // Badge = status server; mode koneksi lobby (Realtime/REST) tampil sebagai teks kecil di bawahnya
    const lobbyOnline = lobbyState.active && (lobbyWs.open || lobbyState.serverStatus !== "disconnected");
    if (statusBadge) {
      statusBadge.title = "";
      if (lobbyOnline || lobbyState.serverStatus === "connected") {
        statusBadge.textContent = "🟢 Connected";
        statusBadge.style.color = "#4ade80";
      } else if (lobbyState.serverStatus === "disconnected") {
        statusBadge.textContent = "🔴 Disconnected";
        statusBadge.style.color = "#fca5a5";
      } else if (lobbyState.serverStatus === "checking") {
        statusBadge.textContent = "⏳ Checking...";
        statusBadge.style.color = "#fbbf24";
      } else {
        statusBadge.textContent = "⚪ Belum cek";
        statusBadge.style.color = "#9ca3af";
      }
    }
    const connMode = document.getElementById("ks-lobby-conn-mode");
    if (connMode) {
      if (lobbyOnline && lobbyWs.open) {
        connMode.style.display = "";
        connMode.textContent = "⚡ realtime";
        connMode.style.color = "#4ade80";
        connMode.title = "Tersambung WebSocket: perubahan lobby langsung terkirim.";
      } else if (lobbyOnline) {
        connMode.style.display = "";
        connMode.textContent = "🔁 rest";
        connMode.style.color = "#fbbf24";
        connMode.title = "Realtime belum tersambung: memakai polling REST tiap 4 dtk (sambung ulang otomatis).";
      } else {
        connMode.style.display = "none";
        connMode.textContent = "";
        connMode.title = "";
      }
    }
    const hostBtn = document.getElementById("ks-lobby-host-btn");
    const hostInfo = document.getElementById("ks-lobby-host-info");
    const joinBtn = document.getElementById("ks-lobby-join-btn");
    const guestInfo = document.getElementById("ks-lobby-guest-info");
    const invitesEl = document.getElementById("ks-lobby-invites");
    const myNameLower = String(getMyCrewName() || "").trim().toLowerCase();

    if (invitesEl) {
      const invites = !lobbyState.active
        ? lobbyState.scanned.filter(l => (l.members || []).some(m => String(m.name || "").trim().toLowerCase() === myNameLower && m.invitedByHost && !m.accepted))
        : [];
      if (invites.length > 0) {
        invitesEl.style.display = "block";
        invitesEl.innerHTML = invites.map(l => {
          const full = lobbyGuestSeats(l).full;
          return `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-bottom:4px;padding:4px 6px;background:rgba(56,189,248,0.16);border:1px solid rgba(56,189,248,0.4);border-radius:5px;">` +
          `<span style="color:#e0f2fe;">📨 Undangan dari <b>${escapeHtml(l.hostName)}</b> (${escapeHtml(l.code)})${full ? ` · <span style="color:#fbbf24;">penuh, kamu akan antre</span>` : ""}</span>` +
          `<span style="display:flex;gap:3px;">` +
          `<button type="button" data-lobby-accept-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="${full ? "Gabung antrean" : "Terima"}" style="padding:2px 7px;font-size:11px;background:#059669;color:#fff;">${full ? "Antre" : "✓"}</button>` +
          `<button type="button" data-lobby-reject-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Tolak" style="padding:2px 7px;font-size:11px;">✕</button></span></div>`;
        }).join("");
      } else {
        invitesEl.style.display = "none";
        invitesEl.innerHTML = "";
      }
    }

    if (hostBtn) {
      const hosting = lobbyState.active && lobbyState.role === "host";
      hostBtn.textContent = hosting ? `🔴 Tutup Lobby (${lobbyState.code})` : "🏠 Create Lobby";
      hostBtn.style.background = hosting ? "#dc2626" : "#0284c7";
      hostBtn.disabled = Boolean(lobbyState.versionMismatch && !hosting);
      hostBtn.style.opacity = hostBtn.disabled ? "0.5" : "1";
    }
    if (hostInfo) {
      if (lobbyState.error && lobbyState.role === "host") {
        hostInfo.style.display = "block";
        hostInfo.innerHTML = `<span style="color:#fca5a5;">⚠️ ${escapeHtml(lobbyState.error)}</span>`;
      } else if (lobbyState.active && lobbyState.role === "host" && lobbyState.lobby) {
        hostInfo.style.display = "block";
        const mems = lobbyState.lobby.members || [];
        const memNames = new Set(mems.map(m => String(m.name || "").trim().toLowerCase()));
        const friendSet = new Set((crewState.teman || []).map(t => String(t?.nama || "").trim().toLowerCase()).filter(Boolean));
        const seenSea = new Set();
        const inviteCandidates = (Array.isArray(liveShipData.others) ? liveShipData.others : [])
          .map(o => String(o?.nama || o?.name || "").trim())
          .filter(nm => {
            const key = nm.toLowerCase();
            if (!nm || key === myNameLower || memNames.has(key) || seenSea.has(key)) return false;
            seenSea.add(key);
            return true;
          });
        const seats = lobbyGuestSeats(lobbyState.lobby);
        const inviteHtml = seats.full
          ? `<div style="color:#fbbf24;margin-top:4px;">🚫 Kapal penuh (${seats.used}/${seats.cap} kursi tamu) · turunkan/batalkan tamu dulu untuk ACC lagi.</div>`
          : inviteCandidates.length
          ? `<div style="display:flex;gap:4px;margin-top:5px;">` +
            `<select id="ks-lobby-invite-select" style="flex:1;min-width:0;padding:3px 5px;font-size:11px;">` +
            inviteCandidates.map(nm => {
              const isFriend = friendSet.has(nm.toLowerCase());
              return `<option value="${escapeHtml(nm)}">${escapeHtml(nm)} (${isFriend ? "di laut · teman" : "di laut · auto add"})</option>`;
            }).join("") +
            `</select>` +
            `<button type="button" id="ks-lobby-invite-btn" class="ks-tpl-btn" style="padding:3px 8px;font-size:11px;background:#0284c7;color:#fff;">📨 Undang</button></div>`
          : `<div style="color:#6b7280;margin-top:4px;">Belum ada warga lain terlihat di laut.</div>`;
        // Satu baris per tamu: status lobby digabung dengan status kru in-game (penumpang / ajakan terkirim)
        const penumpangByName = new Map((crewState.kru?.penumpang || []).map(p => [normName(p?.nama), p]));
        const terkirimByName = new Map((crewState.kru?.terkirim || []).map(p => [normName(p?.nama), p]));
        const rowWrap = (bg, inner, btns) =>
          `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-top:4px;padding:3px 5px;background:${bg};border-radius:5px;">${inner}<span style="display:flex;gap:3px;">${btns}</span></div>`;
        const kickBtn = (nm, label = "✕", title = "Keluarkan dari lobby") =>
          `<button type="button" data-lobby-decide="reject" data-lobby-name="${nm}" class="ks-tpl-btn" title="${title}" style="padding:2px 6px;font-size:10px;">${label}</button>`;
        const crewBtn = (action, p, label) =>
          `<button type="button" class="ks-tpl-btn" data-crew-action="${action}" data-crew-id="${escapeHtml(String(p.id))}" data-crew-nama="${escapeHtml(String(p.nama || ""))}" style="padding:2px 6px;font-size:10px;"${crewState.busyId ? " disabled" : ""}>${crewState.busyId === `${action}:${p.id}` ? "⏳" : label}</button>`;
        const memHtml = mems.length
          ? mems.map(m => {
              const nm = escapeHtml(m.name);
              const key = normName(m.name);
              const pen = penumpangByName.get(key);
              const sent = terkirimByName.get(key);
              if (pen || m.aboard) {
                return rowWrap("rgba(34,197,94,0.12)", `<span style="color:#4ade80;">🪑 <b>${nm}</b> · di kapal</span>`,
                  (pen ? crewBtn("turunkan", pen, "Turunkan") : "") + kickBtn(nm));
              }
              if (sent) {
                return rowWrap("rgba(56,189,248,0.12)", `<span style="color:#7dd3fc;">📨 <b>${nm}</b> · ajakan in-game terkirim</span>`,
                  crewBtn("batal", sent, "Batal") + kickBtn(nm));
              }
              if (m.accepted) {
                return rowWrap("rgba(56,189,248,0.12)", `<span style="color:#7dd3fc;">🚗 <b>${nm}</b> · dapat kursi (dijemput)</span>`, kickBtn(nm));
              }
              if (m.waiting) {
                return rowWrap("rgba(250,204,21,0.10)", `<span style="color:#fde047;">⏳ <b>${nm}</b> · antre #${Number(m.queuePos) || "?"}</span>`, kickBtn(nm));
              }
              if (m.invitedByHost) {
                return rowWrap("rgba(255,255,255,0.04)", `<span style="color:#fbbf24;">📨 <b>${nm}</b> · diundang (belum join)</span>`, kickBtn(nm, "Batal", "Batalkan undangan"));
              }
              return rowWrap("rgba(250,204,21,0.12)", `<span style="color:#fde047;">⏳ <b>${nm}</b> · minta gabung</span>`,
                (seats.full
                  ? `<button type="button" class="ks-tpl-btn" disabled title="Kapal penuh" style="padding:2px 6px;font-size:10px;opacity:0.4;">✓</button>`
                  : `<button type="button" data-lobby-decide="accept" data-lobby-name="${nm}" class="ks-tpl-btn" title="Terima" style="padding:2px 6px;font-size:10px;background:#059669;color:#fff;">✓</button>`) +
                kickBtn(nm));
            }).join("")
          : `<div style="color:#9ca3af;margin-top:4px;">Belum ada tamu. Undang teman atau bagikan kode di atas.</div>`;
        hostInfo.innerHTML = `<div style="color:#4ade80;font-weight:700;">Kode: <span style="letter-spacing:1px;color:#facc15;">${escapeHtml(lobbyState.code)}</span> · Tamu (${mems.length}) · Kursi ${seats.used}/${seats.cap}</div>${inviteHtml}${memHtml}`;
      } else {
        hostInfo.style.display = "none";
        hostInfo.innerHTML = "";
      }
    }
    if (joinBtn) {
      const joined = lobbyState.active && lobbyState.role === "guest";
      joinBtn.textContent = joined ? "Putus" : "Join";
      joinBtn.style.background = joined ? "#dc2626" : "#059669";
      joinBtn.disabled = Boolean(lobbyState.versionMismatch && !joined);
      joinBtn.style.opacity = joinBtn.disabled ? "0.5" : "1";
    }
    // Host sedang membuka lobby: daftar lobby lain tidak relevan (tidak bisa Join), sembunyikan
    const hostingLobby = lobbyState.active && lobbyState.role === "host";
    if (guestInfo) guestInfo.style.display = hostingLobby ? "none" : "";
    if (guestInfo && !hostingLobby) {
      if (lobbyState.error && lobbyState.role !== "host") {
        guestInfo.innerHTML = `<span style="color:#fca5a5;">⚠️ ${escapeHtml(lobbyState.error)}</span>`;
      } else if (lobbyState.active && lobbyState.role === "guest" && lobbyState.lobby) {
        const l = lobbyState.lobby;
        const spot = l.spot ? ` · (${l.spot.x}, ${l.spot.z})` : "";
        const usedSlots = 1 + lobbyGuestSeats(l).used;
        const maxSeats = l.maxSeats || 4;
        const shipTxt = l.shipName ? `${escapeHtml(l.shipName)} · ` : "";
        const myMem = (l.members || []).find(m => String(m.name || "").trim().toLowerCase() === myNameLower);
        let stateMsg = `<div style="color:#fbbf24;">⏳ Mengambil kursi di lobby...</div>`;
        if (myMem?.aboard) {
          stateMsg = `<div style="color:#4ade80;">✓ Sudah naik kapal Host!</div>`;
        } else if (myMem?.accepted) {
          stateMsg = `<div style="color:#7dd3fc;">✓ Dapat kursi! Host menjemput (setelah selesai lemparan) · menunggu ajakan in-game...</div>`;
        } else if (myMem?.waiting) {
          stateMsg = `<div style="color:#fbbf24;">⏳ Kapal penuh · kamu antre #${Number(myMem.queuePos) || "?"} (otomatis dapat kursi saat ada yang turun)</div>`;
        } else if (myMem?.invitedByHost) {
          stateMsg = `<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:3px;"><span style="color:#fde047;">📨 Undangan dari Host!</span><span style="display:flex;gap:3px;"><button type="button" data-lobby-accept-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Terima" style="padding:2px 7px;font-size:11px;background:#059669;color:#fff;">✓</button><button type="button" data-lobby-reject-invite="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Tolak" style="padding:2px 7px;font-size:11px;">✕</button></span></div>`;
        }
        const mems = Array.isArray(l.members) ? l.members : [];
        const guestListHtml = mems.length
          ? `<div style="margin-top:5px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.06);">` +
            `<div style="color:#9ca3af;font-weight:700;margin-bottom:2px;">Tamu (${mems.length}):</div>` +
            mems.map(m => {
              const isMe = String(m.name || "").trim().toLowerCase() === myNameLower;
              const badge = m.aboard ? "✓ di kapal" : m.accepted ? "🚗 dapat kursi" : m.waiting ? `⏳ antre #${Number(m.queuePos) || "?"}` : m.invitedByHost ? "📨 diundang" : "⏳ menunggu";
              const col = m.aboard ? "#4ade80" : m.accepted ? "#7dd3fc" : "#fbbf24";
              return `<div style="display:flex;justify-content:space-between;gap:4px;padding:2px 4px;margin-top:2px;background:rgba(255,255,255,0.04);border-radius:4px;">` +
                `<span style="color:#e5e7eb;"><b>${escapeHtml(m.name)}</b>${isMe ? " <span style=\"color:#9ca3af;\">(kamu)</span>" : ""}</span>` +
                `<span style="color:${col};">${badge}</span></div>`;
            }).join("") + `</div>`
          : "";
        const presetReminderHtml = !mancingConfig.autoMancing
          ? `<div style="margin-top:4px;padding:4px 6px;background:rgba(250,204,21,0.12);border:1px solid rgba(250,204,21,0.35);border-radius:5px;color:#fde047;">💡 Pilih preset &amp; setting mancing, lalu klik <b>Mulai</b> (penjemputan jalan otomatis tanpa tunggu Mulai).</div>`
          : "";
        guestInfo.innerHTML = `<div style="color:#4ade80;font-weight:700;">✓ Lobby ${escapeHtml(l.hostName)} [${escapeHtml(l.code)}]</div><div>${shipTxt}${usedSlots}/${maxSeats} slot · ${escapeHtml(l.status)}${spot}</div>${stateMsg}${presetReminderHtml}${guestListHtml}`;
      } else if (lobbyState.scanned.length > 0) {
        guestInfo.innerHTML = `<div style="color:#7dd3fc;font-weight:700;margin-bottom:3px;">Daftar Lobby (${lobbyState.scanned.length}):</div>` +
          lobbyState.scanned.map(l => {
            const seatInfo = lobbyGuestSeats(l);
            const usedSlots = 1 + seatInfo.used;
            const maxSeats = l.maxSeats || 4;
            const shipTxt = l.shipName ? `${escapeHtml(l.shipName)} · ` : "";
            return `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;margin-top:3px;padding:3px 5px;background:rgba(255,255,255,0.04);border-radius:5px;">` +
              `<span>🧭 <b>${escapeHtml(l.hostName)}</b> (${escapeHtml(l.code)}) · ${shipTxt}${usedSlots}/${maxSeats} slot · ${escapeHtml(l.status)}</span>` +
              (seatInfo.full
                ? `<button type="button" data-lobby-pick="${escapeHtml(l.code)}" class="ks-tpl-btn" title="Kapal penuh · gabung antrean (otomatis dapat kursi saat ada yang turun)" style="padding:2px 6px;font-size:11px;">Antre</button></div>`
                : `<button type="button" data-lobby-pick="${escapeHtml(l.code)}" class="ks-tpl-btn" style="padding:2px 6px;font-size:11px;">Join</button></div>`);
          }).join("");
      } else if (lobbyState.serverStatus === "connected") {
        guestInfo.textContent = "Daftar Lobby: belum ada lobby aktif saat ini.";
      } else {
        guestInfo.textContent = "Daftar Lobby: klik 🔄 untuk cek server.";
      }
    }
  }

  // Syarat profil Laut Lepas (config pancing 3a5rfgc5wb229.js, 30 Nov 2026):
  // kapal-nelayan lepas_m 450 (kapal-besar 600 juga lolos), joran-samudra suka kuwe/tuna/layaran/marlin.
  // Ikan laut lepas: tuna dalam 40m, layaran 44m, marlin 50m — hanya ada di utara batas pelampung (z < -640).
  const LAUT_LEPAS_MIN_LEPAS_M = 450;
  const LAUT_LEPAS_TARGET_DEPTH = 50;
  // Kapal endgame yang diterima (bukan hanya Kapal besar): termasuk Kapal besar sewaan
  const LAUT_LEPAS_KAPAL_IDS = new Set(["kapal-nelayan", "kapal-besar"]);
  const LAUT_LEPAS_KAPAL_LABEL = "Kapal nelayan / Kapal besar";

  function getLautLepasReadiness(profile = pancingProfile, isNumpangOverride = null) {
    const isNumpang = isNumpangOverride !== null
      ? Boolean(isNumpangOverride)
      : (typeof mancingConfig !== "undefined" && mancingConfig?.crewMode === "numpang");
    const lepasM = profile?.lepasM || 0;
    const kapalId = String(profile?.kapalId || "").toLowerCase();
    const joranId = String(profile?.joranId || "").toLowerCase();
    const kapalOk = isNumpang || LAUT_LEPAS_KAPAL_IDS.has(kapalId) || lepasM >= LAUT_LEPAS_MIN_LEPAS_M;
    const joranOk = joranId.includes("samudra");
    return { kapalOk, joranOk, ready: kapalOk && (isNumpang || joranOk), isNumpang, lepasM, kapalNama: profile?.kapalNama || "" };
  }

  // Prioritas joran terbaik selain Joran Karang untuk Mode Ternak
  const NON_KARANG_ROD_PRIORITY = [
    { id: "joran-samudra", nama: "Joran Samudra" },
    { id: "joran-tonda", nama: "Joran Tonda" },
    { id: "joran-bambu", nama: "Joran Bambu" }
  ];

  function pickBestNonKarangRod(joranList = []) {
    const owned = new Set(
      (Array.isArray(joranList) ? joranList : [])
        .filter(j => j && (j.punya || j.dipakai || j.id === "joran-bambu"))
        .map(j => String(j.id || "").toLowerCase())
    );
    owned.add("joran-bambu"); // Joran awal selalu dimiliki
    for (const cand of NON_KARANG_ROD_PRIORITY) {
      if (owned.has(cand.id)) return cand;
    }
    return NON_KARANG_ROD_PRIORITY[NON_KARANG_ROD_PRIORITY.length - 1];
  }

  // Laut Lepas: pakai umpan-ikan (2.3x besar/raksasa) selama stok ada, selain itu Cumi
  function getLautLepasBait() {
    return getOwnedBaitStock("umpan-ikan") > 0 ? "umpan-ikan" : "umpan-cumi";
  }

  // Jumlah joran yang dipasang. Tiap joran memakai 1 umpan per lemparan tapi tetap 1 ikan per lemparan.
  // Karena jatah harian dibatasi oleh jumlah ikan (jual 30 + tas), 1 joran selalu paling hemat umpan & paling cuan per ikan
  // di semua profil (termasuk Laut Lepas saat memakai umpan-ikan). User tetap bisa memilih 2/3 secara manual di Settings.
  function getDesiredRodCount(
    strategi = mancingConfig.strategiUmpan,
    joranMaks = pancingProfile.joranMaks,
    baitCostPerUnit = getUmpanCostByType(getEquippedUmpanType()),
    rodMode = typeof mancingConfig !== "undefined" ? mancingConfig.rodCountMode : "auto"
  ) {
    const maxCap = Math.max(1, Math.min(3, Math.round(Number(joranMaks)) || 1));
    if (strategi === "numpang") return 1;
    if (rodMode === "1" || rodMode === "2" || rodMode === "3") {
      return Math.min(Number(rodMode), maxCap);
    }
    return 1;
  }

  function getCastRodCount(castState) {
    const n = Math.round(Number(castState?.kail));
    return Number.isFinite(n) && n >= 1 ? Math.min(3, n) : 1;
  }

  function readActiveRodCount(btnKail) {
    if (!btnKail) return null;
    const aria = typeof btnKail.getAttribute === "function" ? (btnKail.getAttribute("aria-label") || "") : "";
    const ariaMatch = aria.match(/(\d+)\s+dari\s+(\d+)/i);
    if (ariaMatch) {
      const n = Number(ariaMatch[1]);
      if (Number.isFinite(n) && n >= 1) return Math.min(3, Math.round(n));
    }
    const bEl = typeof btnKail.querySelector === "function" ? btnKail.querySelector("b") : null;
    const raw = String(bEl?.textContent || btnKail.textContent || "").trim();
    const numMatch = raw.match(/(\d+)/);
    if (numMatch) {
      const n = Number(numMatch[1]);
      if (Number.isFinite(n) && n >= 1) return Math.min(3, Math.round(n));
    }
    return null;
  }

  function readBoatMaxRodCount(btnKail, fallback = pancingProfile.joranMaks) {
    const aria = typeof btnKail?.getAttribute === "function" ? (btnKail.getAttribute("aria-label") || "") : "";
    const ariaMax = aria.match(/dari\s+(\d+)/i);
    if (ariaMax) {
      const n = Number(ariaMax[1]);
      if (Number.isFinite(n) && n >= 1) return Math.min(3, Math.round(n));
    }
    const fb = Math.round(Number(fallback));
    return Number.isFinite(fb) && fb >= 1 ? Math.min(3, fb) : 1;
  }

  function getActiveSelectedBait() {
    if (mancingConfig.strategiUmpan === "ternak-ikan") return "umpan-cacing";
    if (mancingConfig.strategiUmpan === "cumi") return "umpan-cumi";
    if (usesIkanCumiBait()) return getLautLepasBait();
    if (mancingConfig.strategiUmpan === "just-go") {
      return VALID_JUSTGO_UMPAN.has(mancingConfig.justGoUmpan)
        ? mancingConfig.justGoUmpan
        : "umpan-cumi";
    }
    return mancingConfig.preferredUmpan || "umpan-cumi";
  }

  function loadMancingSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return;

      if (typeof saved.justGoUmpan === "string" && VALID_JUSTGO_UMPAN.has(saved.justGoUmpan)) {
        mancingConfig.justGoUmpan = saved.justGoUmpan;
      }
      if (typeof saved.justGoCastMode === "string" && VALID_CAST_MODES.has(saved.justGoCastMode)) {
        mancingConfig.justGoCastMode = saved.justGoCastMode;
      }
      if (typeof saved.ternakMode === "string" && VALID_TERNAK_MODES.has(saved.ternakMode)) {
        mancingConfig.ternakMode = saved.ternakMode;
      }
      if (typeof saved.ternakTarget === "number" && Number.isFinite(saved.ternakTarget) && saved.ternakTarget >= 0) {
        mancingConfig.ternakTarget = Math.min(999, Math.round(saved.ternakTarget));
      }
      if (typeof saved.strategiUmpan === "string" && VALID_STRATEGIES.has(saved.strategiUmpan)) {
        mancingConfig.strategiUmpan = saved.strategiUmpan;
        if (saved.strategiUmpan === "ternak-ikan") {
          mancingConfig.preferredUmpan = "umpan-cacing";
        } else if (saved.strategiUmpan === "cumi") {
          mancingConfig.preferredUmpan = "umpan-cumi";
        } else if (usesIkanCumiBait(saved.strategiUmpan)) {
          mancingConfig.preferredUmpan = "umpan-ikan";
        } else if (saved.strategiUmpan === "just-go") {
          mancingConfig.preferredUmpan = mancingConfig.justGoUmpan;
        }
      }
      // Selalu prioritaskan jadikan umpan bila opsi tersedia, selain itu Jual Semua + Zero-Loss aktif permanen
      mancingConfig.autoUmpanIkan = true;
      mancingConfig.lootMode = "jual-semua";
      mancingConfig.zeroLossGuard = true;
      mancingConfig.selectiveRelease = false;
      if (typeof saved.stopRule === "string" && VALID_STOP_RULES.has(saved.stopRule)) {
        mancingConfig.stopRule = saved.stopRule;
      }
      if (typeof saved.rodCountMode === "string" && VALID_ROD_MODES.has(saved.rodCountMode)) {
        mancingConfig.rodCountMode = saved.rodCountMode;
      }
      if (typeof saved.sellMethod === "string" && VALID_SELL_METHODS.has(saved.sellMethod)) {
        mancingConfig.sellMethod = saved.sellMethod;
      }
      if (typeof saved.sellMinPrice === "number" && Number.isFinite(saved.sellMinPrice) && saved.sellMinPrice >= 0) {
        mancingConfig.sellMinPrice = roundCoin(saved.sellMinPrice);
      }
      if (typeof saved.activeTab === "string" && VALID_TABS.has(saved.activeTab)) {
        mancingConfig.activeTab = saved.activeTab;
      }
      // Mode kapal selalu default ke "pilot" saat halaman dibuka agar Template selalu tampil;
      // user tetap bisa klik tombol "Numpang" secara manual kapan saja untuk sesi tersebut.
      mancingConfig.crewMode = "pilot";
      if (Array.isArray(saved.pinnedCrew)) {
        mancingConfig.pinnedCrew = normalizePinnedCrew(saved.pinnedCrew);
      }
      if (typeof saved.pilotTemplate === "string" && VALID_STRATEGIES.has(saved.pilotTemplate) && saved.pilotTemplate !== "numpang") {
        mancingConfig.pilotTemplate = saved.pilotTemplate;
      }
      // Mode kapal menentukan profil: Numpang selalu profil numpang, Pilot tidak boleh memakai profil numpang
      if (mancingConfig.crewMode === "numpang") {
        mancingConfig.strategiUmpan = "numpang";
        mancingConfig.preferredUmpan = "umpan-ikan";
        mancingConfig.autoNavigasi = false;
      } else if (mancingConfig.strategiUmpan === "numpang") {
        mancingConfig.strategiUmpan = mancingConfig.pilotTemplate || "";
      }

      const boolKeys = [
        "modeNatural", "autoCelup", "autoSentak", "autoGulung",
        "autoSimpan", "autoJualTasPenuh", "autoJualSampah",
        "autoJaring", "autoLampu", "autoNavigasi", "autoUmpan", "autoUpgrade", "autoPindahKulkas", "smartTas",
        "templateCustom", "settingsCollapsed"
      ];
      for (const key of boolKeys) {
        if (typeof saved[key] === "boolean") mancingConfig[key] = saved[key];
      }
      if (isTernakAgresifMode()) {
        mancingConfig.autoUmpan = true;
      }
    } catch (_) {}
  }

  function saveMancingSettings() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({
        strategiUmpan: mancingConfig.strategiUmpan,
        crewMode: mancingConfig.crewMode,
        pilotTemplate: mancingConfig.pilotTemplate,
        pinnedCrew: mancingConfig.pinnedCrew,
        justGoUmpan: mancingConfig.justGoUmpan,
        justGoCastMode: mancingConfig.justGoCastMode,
        ternakMode: mancingConfig.ternakMode,
        ternakTarget: Math.max(0, Math.min(999, Math.round(Number(mancingConfig.ternakTarget) || 0))),
        lootMode: "jual-semua",
        sellMethod: mancingConfig.sellMethod,
        sellMinPrice: roundCoin(mancingConfig.sellMinPrice),
        stopRule: mancingConfig.stopRule,
        rodCountMode: mancingConfig.rodCountMode,
        templateCustom: mancingConfig.templateCustom,
        settingsCollapsed: mancingConfig.settingsCollapsed,
        activeTab: mancingConfig.activeTab,
        modeNatural: mancingConfig.modeNatural,
        zeroLossGuard: true,
        autoCelup: mancingConfig.autoCelup,
        autoSentak: mancingConfig.autoSentak,
        autoGulung: mancingConfig.autoGulung,
        autoSimpan: mancingConfig.autoSimpan,
        autoJualTasPenuh: mancingConfig.autoJualTasPenuh,
        autoJualSampah: mancingConfig.autoJualSampah,
        autoJaring: mancingConfig.autoJaring,
        autoLampu: mancingConfig.autoLampu,
        autoNavigasi: mancingConfig.autoNavigasi,
        autoUmpan: mancingConfig.autoUmpan,
        autoUpgrade: mancingConfig.autoUpgrade,
        autoPindahKulkas: mancingConfig.autoPindahKulkas,
        smartTas: mancingConfig.smartTas
      }));
    } catch (_) {}
  }

  loadMancingSettings();

  function getTodayWibKey() {
    const wib = new Date(Date.now() + 7 * 3600 * 1000);
    return wib.toISOString().slice(0, 10);
  }

  const mancingStats = {
    catches: 0,
    released: 0,
    losses: 0,
    totalLoss: 0,
    jaringUsed: 0,
    totalProfit: 0,
    lastFish: null,
    history: [],
    umpanDibeli: 0,
    upgradeTerpasang: []
  };

  function roundCoin(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatCatchClock(tsMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs) || tsMs <= 0) return "";
    const wib = new Date(tsMs + 7 * 3600 * 1000);
    const hh = String(wib.getUTCHours()).padStart(2, "0");
    const mm = String(wib.getUTCMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function formatCatchClockFull(tsMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs) || tsMs <= 0) return "";
    const wib = new Date(tsMs + 7 * 3600 * 1000);
    const hh = String(wib.getUTCHours()).padStart(2, "0");
    const mm = String(wib.getUTCMinutes()).padStart(2, "0");
    const ss = String(wib.getUTCSeconds()).padStart(2, "0");
    return `${hh}:${mm}:${ss} WIB`;
  }

  function formatWaitMinutes(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "";
    const mins = ms / 60000;
    return `${(mins < 0.05 ? 0 : mins).toFixed(1)} mnt`;
  }

  function formatWaitMmSs(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "--:--";
    const totalSec = Math.round(ms / 1000);
    const mins = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return `${String(mins).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  }

  function formatHistoryRowData(entry) {
    const timeText = formatCatchClock(entry?.caughtAt) || "--:--";
    const waitText = formatWaitMmSs(entry?.waitMs);
    const baitText =
      (entry?.bait && String(entry.bait).trim()) ||
      (entry?.isLoss && entry?.weight ? String(entry.weight).trim() : "-");
    const nameText = String(entry?.name || "Ikan");
    const rawWeight = entry?.weight ? String(entry.weight).trim() : "";
    const weightText =
      rawWeight && !(entry?.isLoss && rawWeight === baitText) ? rawWeight : "-";
    const sellVal = typeof entry?.sellPrice === "number" ? entry.sellPrice : 0;
    const profitVal = typeof entry?.profit === "number" ? entry.profit : 0;
    const sellText = sellVal.toFixed(2);
    const profitText = `${profitVal > 0 ? "+" : ""}${profitVal.toFixed(2)}`;
    const actionText = entry?.action ? String(entry.action) : "-";
    const lineText = `${timeText} | ${waitText} | ${baitText} | ${nameText} | ${weightText} | ${sellText} | ${profitText} | ${actionText}`;
    return {
      timeText,
      waitText,
      baitText,
      nameText,
      weightText,
      subjectText: weightText !== "-" ? `${nameText} (${weightText})` : nameText,
      sellText,
      profitVal,
      profitText,
      actionText,
      lineText
    };
  }

  function getHistoryActionColor(action, isLoss = false) {
    const key = String(action || "").toLowerCase().trim();
    if (key === "jual") return "#4ade80";
    if (key === "simpan") return "#60a5fa";
    if (key === "umpan") return "#c084fc";
    if (key === "makan") return "#fbbf24";
    if (key === "dimakan" || key === "putus" || key === "lepas" || key === "batal" || key === "buang" || isLoss) {
      return "#f87171";
    }
    return "#9ca3af";
  }

  function describePendingPlanChange(pending, currentConfig = mancingConfig, ownedStock = null) {
    if (!pending) return null;
    const tplNames = { "just-go": "Gas Aja", cumi: "Cumi", "ternak-ikan": "Ternak", "laut-lepas": "Laut Lepas", numpang: "Numpang" };
    const baitNames = {
      "umpan-ikan": "Ikan",
      "umpan-cumi": "Cumi",
      "umpan-udang": "Udang",
      "umpan-cacing": "Cacing"
    };
    let label = "";
    let targetBait = "";
    if (pending.type === "template") {
      label = `Template ${tplNames[pending.value] || pending.value}`;
      targetBait =
        pending.value === "ternak-ikan"
          ? "umpan-cacing"
          : pending.value === "cumi" || usesIkanCumiBait(pending.value)
          ? "umpan-cumi"
          : currentConfig.justGoUmpan || "umpan-cumi";
    } else if (pending.type === "bait") {
      label = `Umpan ${baitNames[pending.value] || pending.value}`;
      targetBait = pending.value;
    } else if (pending.type === "castMode") {
      label = `Mode ${pending.value === "lempar" ? "Lempar" : "Celup"}`;
      targetBait = currentConfig.justGoUmpan || "umpan-cumi";
    } else if (pending.type === "ternakMode") {
      label = `Mode Ternak ${pending.value === "agresif" ? "Agresif" : "Normal"}`;
      targetBait = "umpan-cacing";
    }
    const willBecomeTernakAgresif =
      (pending.type === "ternakMode" && pending.value === "agresif") ||
      (pending.type === "template" && pending.value === "ternak-ikan" && currentConfig.ternakMode === "agresif");
    const willResetAutoUmpan = pending.type === "template" && Boolean(currentConfig.autoUmpan) && !willBecomeTernakAgresif;
    const stockNum = typeof ownedStock === "number" ? ownedStock : null;
    const baitEmptyRisk = !willBecomeTernakAgresif && stockNum !== null && stockNum <= 0 && (!currentConfig.autoUmpan || willResetAutoUmpan);
    const baitLabel = baitNames[targetBait] || targetBait;
    const detail = baitEmptyRisk
      ? `Sedang mancing & stok ${baitLabel} 0 — mengganti ke ${label} bisa menghentikan otomatis.`
      : `Auto-Mancing sedang berjalan. Yakin ganti plan ke ${label}?`;
    return { label, targetBait, baitEmptyRisk, detail };
  }

  function formatDurationCompact(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "-";
    const totalSec = Math.round(ms / 1000);
    if (totalSec < 60) return `${totalSec}d`;
    const totalMin = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    if (totalMin < 60) {
      return sec > 0 ? `${totalMin}m ${sec}d` : `${totalMin}m`;
    }
    const hrs = Math.floor(totalMin / 60);
    const remMin = totalMin % 60;
    return remMin > 0 ? `${hrs}j ${remMin}m` : `${hrs}j`;
  }

  function extractCastTiming(castState = activeCastState, nowWall = Date.now()) {
    const caughtAt =
      castState && typeof castState.finishedAt === "number" && Number.isFinite(castState.finishedAt)
        ? castState.finishedAt
        : nowWall;
    const startedAt =
      castState && typeof castState.startedAt === "number" && Number.isFinite(castState.startedAt)
        ? castState.startedAt
        : null;
    if (startedAt === null) {
      return { caughtAt, waitMs: null, durationMs: null };
    }
    const waitEnd =
      typeof castState.biteAt === "number" && Number.isFinite(castState.biteAt)
        ? castState.biteAt
        : caughtAt;
    const waitMs = Math.max(0, waitEnd - startedAt);
    const durationMs = Math.max(waitMs, caughtAt - startedAt);
    return { caughtAt, waitMs, durationMs };
  }

  function computeMancingTimeStats(historyList = mancingStats.history) {
    if (!Array.isArray(historyList) || historyList.length === 0) {
      return {
        sampleCount: 0,
        waitSampleCount: 0,
        avgDurationMs: null,
        avgWaitMs: null,
        totalDurationMs: 0
      };
    }
    let durationSum = 0;
    let durationCount = 0;
    let waitSum = 0;
    let waitCount = 0;
    for (const entry of historyList) {
      if (!entry || typeof entry !== "object") continue;
      const dur =
        typeof entry.durationMs === "number" && Number.isFinite(entry.durationMs) && entry.durationMs >= 0
          ? entry.durationMs
          : typeof entry.waitMs === "number" && Number.isFinite(entry.waitMs) && entry.waitMs >= 0
          ? entry.waitMs
          : null;
      if (dur !== null) {
        durationSum += dur;
        durationCount++;
      }
      if (typeof entry.waitMs === "number" && Number.isFinite(entry.waitMs) && entry.waitMs >= 0) {
        waitSum += entry.waitMs;
        waitCount++;
      }
    }
    return {
      sampleCount: durationCount,
      waitSampleCount: waitCount,
      avgDurationMs: durationCount > 0 ? durationSum / durationCount : null,
      avgWaitMs: waitCount > 0 ? waitSum / waitCount : null,
      totalDurationMs: durationSum
    };
  }

  function formatAutopilotLiveStatus(spot, dist, degOff = 0, { detouringPier = false, avoidingWall = false } = {}) {
    const depthM = Math.round(spot?.depth || 0);
    const distM = Math.max(0, Math.round(dist || 0));
    const bars =
      typeof spot?.bars === "number"
        ? spot.bars
        : spot?.isFiveBar
        ? 5
        : Math.max(1, Math.min(5, Math.round((spot?.rame ?? spot?.kaya ?? 0) * 5)));
    const crowdLabel = spot?.isRamai ? "Ramai" : (spot?.rame || 0) >= 0.4 ? "Lumayan" : "Sepi";
    const targetSummary = spot?.isSyntheticDepthPoint
      ? `${depthM}m Air Terbuka`
      : `${depthM}m ${crowdLabel} ${bars}/5`;
    const title = detouringPier
      ? `⚓ Hindari Dermaga · Go to ${targetSummary}`
      : avoidingWall
      ? `↩️ Hindari Batas · Go to ${targetSummary}`
      : `🧭 Go to ${targetSummary}`;
    const detail = detouringPier
      ? `${distM}m to go · Memutar utara dermaga · Arah ${degOff}°`
      : spot?.isSyntheticDepthPoint
      ? `${distM}m to go · Arah ${degOff}° (aman batas)`
      : `${distM}m to go · Arah ${degOff}°`;
    return { title, detail, targetSummary, distM, depthM, bars, crowdLabel };
  }

  function loadDailyMancingStats() {
    try {
      const raw = localStorage.getItem(DAILY_STATS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.date === getTodayWibKey()) {
        if (typeof parsed.catches === "number") mancingStats.catches = parsed.catches;
        if (typeof parsed.losses === "number") mancingStats.losses = parsed.losses;
        if (typeof parsed.totalLoss === "number") mancingStats.totalLoss = roundCoin(parsed.totalLoss);
        if (typeof parsed.totalProfit === "number") mancingStats.totalProfit = roundCoin(parsed.totalProfit);
        if (typeof parsed.lastFish === "string") mancingStats.lastFish = parsed.lastFish;
        if (Array.isArray(parsed.history)) {
          mancingStats.history = parsed.history;
          let adjustedSimpan = false;
          for (const entry of mancingStats.history) {
            if (
              entry &&
              typeof entry === "object" &&
              entry.action === "Simpan" &&
              typeof entry.profit === "number" &&
              entry.profit !== 0
            ) {
              mancingStats.totalProfit = roundCoin(mancingStats.totalProfit - entry.profit);
              entry.profit = 0;
              entry.isLoss = false;
              adjustedSimpan = true;
            }
          }
          if (adjustedSimpan) saveDailyMancingStats();
        } else if (typeof parsed.lastFish === "string" && parsed.lastFish) {
          mancingStats.history = [{ text: parsed.lastFish }];
        }
      }
    } catch (_) {}
  }

  function saveDailyMancingStats() {
    try {
      localStorage.setItem(DAILY_STATS_KEY, JSON.stringify({
        date: getTodayWibKey(),
        catches: mancingStats.catches,
        losses: mancingStats.losses,
        totalLoss: roundCoin(mancingStats.totalLoss),
        totalProfit: roundCoin(mancingStats.totalProfit),
        lastFish: mancingStats.lastFish,
        history: mancingStats.history
      }));
    } catch (_) {}
  }

  loadDailyMancingStats();

  let isGulungActive = false;
  let reelCoolingDown = false;
  let reelTargetMax = mancingConfig.baseMaxTension;
  let reelTargetMin = mancingConfig.baseMinTension;
  let redDangerSince = 0;
  let isNavigating = false;
  // Fase Host untuk lobby (dibaca penumpang agar tidak melempar sebelum kapal sampai spot):
  // "jemput" saat menjemput/menunggu kru, "menuju-spot" saat berlayar, "mancing" setelah kail Host benar-benar turun.
  let hostPickupActive = false;
  let hostLastCastPhaseAt = 0;
  const HOST_CAST_FRESH_MS = 90000;
  function getHostLobbyStatus() {
    if (!mancingConfig.autoMancing) return "standby";
    if (hostPickupActive) return "jemput";
    if (isNavigating) return "menuju-spot";
    if (hostLastCastPhaseAt && performance.now() - hostLastCastPhaseAt < HOST_CAST_FRESH_MS) return "mancing";
    return "menuju-spot";
  }
  let navStartTime = 0;
  let lastCelupTime = 0;
  let lastLootClosedTime = 0;
  let postLootCooldownMs = 0;
  let castButtonDisabledSince = 0;
  let lastCastRecoveryAttempt = 0;
  let pendingBlockedSince = 0;
  let lemparPhaseSince = 0;
  let lastCatchId = null;
  let strikePending = false;
  let castPending = null;
  let lootPending = false;
  let autoUmpanPending = false;
  let autoUpgradePending = false;
  let ternakRodSwitchPending = false;
  let lastTernakRodSwitchTime = 0;
  let ternakRodSwitchNotice = "";
  let smartTasPending = false;
  let lastSmartTasAttempt = 0;
  let stopAfterCatch = false;
  let stopAfterCatchSawCast = false;
  let pendingPlanChange = null;
  let lastUpgradeCheckTime = 0;
  let lastJaringTime = 0;
  let lastLampuCheckTime = 0;
  let lastKailCheckTime = 0;
  let kailAdjustStartedAt = 0;
  const upgradeFailedMap = {};

  // Helper: Bilangan acak natural dalam rentang [min, max]
  function humanJitter(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
  }

  // Helper: Jeda aksi per langkah dengan human jitter alami (tanpa delay kaku 1 detik, refleks manusia 140ms - 280ms)
  function getActionDelay(baseMs = 0) {
    if (mancingConfig.modeNatural) {
      return baseMs + humanJitter(140, 280);
    }
    return baseMs || 30;
  }

  // Helper: Klik natural manusia dengan koordinat pointer acak di dalam tombol
  function naturalClick(element, callback, canClick) {
    if (!element || element.disabled) {
      if (typeof callback === "function") callback(false);
      return;
    }

    const rect = element.getBoundingClientRect();
    const padX = Math.max(3, rect.width * 0.15);
    const padY = Math.max(3, rect.height * 0.15);
    const clientX = rect.left + padX + Math.random() * (rect.width - 2 * padX);
    const clientY = rect.top + padY + Math.random() * (rect.height - 2 * padY);

    const eventInit = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: Math.round(clientX),
      clientY: Math.round(clientY),
      pointerType: "mouse"
    };

    element.dispatchEvent(new PointerEvent("pointerover", eventInit));
    element.dispatchEvent(new PointerEvent("pointerenter", eventInit));
    element.dispatchEvent(new PointerEvent("pointerdown", { ...eventInit, buttons: 1, pressure: 0.5 }));

    // Jeda tekan tombol manusiawi (65ms - 135ms)
    setTimeout(() => {
      element.dispatchEvent(new PointerEvent("pointerup", { ...eventInit, buttons: 0, pressure: 0 }));
      const clicked = !canClick || canClick();
      if (clicked) element.dispatchEvent(new MouseEvent("click", eventInit));
      if (typeof callback === "function") callback(clicked);
    }, humanJitter(65, 135));
  }

  function holdGulung() {
    const btn = document.querySelector('[data-testid="pancing-gulung"]');
    const isHolding = !!(btn && btn.hasAttribute("data-tahan"));
    if (isHolding && isGulungActive) return;
    isGulungActive = true;
    // Gunakan keyboard Space langsung di window (native handler game: "Space" === t.code && "tarik" === R.current).
    // Hindari synthetic PointerEvent pada pancing-gulung karena onPointerDown memanggil setPointerCapture()
    // di MAIN world yang melempar NotFoundError sebelum a5.current = true.
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space", key: " ", bubbles: true }));
  }

  function releaseGulung() {
    const btn = document.querySelector('[data-testid="pancing-gulung"]');
    const isHoldingDom = !!(btn && btn.hasAttribute("data-tahan"));
    if (!isGulungActive && !isHoldingDom) return;
    isGulungActive = false;
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space", key: " ", bubbles: true }));
  }

  function rollReelMax() {
    if (!mancingConfig.modeNatural) return mancingConfig.baseMaxTension;
    const [lo, hi] = mancingConfig.reelMaxRange || [70, 85];
    return humanJitter(lo, hi);
  }

  function rollReelMin() {
    if (!mancingConfig.modeNatural) return mancingConfig.baseMinTension;
    const [lo, hi] = mancingConfig.reelMinRange || [29, 45];
    return humanJitter(lo, hi);
  }

  function resetReelCycle() {
    reelCoolingDown = false;
    redDangerSince = 0;
    reelTargetMax = rollReelMax();
    reelTargetMin = rollReelMin();
  }

  function getSentakRemainingSec(btnSentak) {
    if (!btnSentak) return null;
    const m = (btnSentak.textContent || "").match(/([\d.,]+)\s*dtk/i);
    if (!m) return null;
    const val = parseFloat(m[1].replace(",", "."));
    return Number.isFinite(val) ? val : null;
  }

  // Sentak Sambaran Alami: refleks manusia 220ms - 380ms (segera tanpa delay bila sisa waktu <= 3 detik).
  // JANGAN kirim keyup Space setelah sentak karena fase langsung pindah ke "tarik" dan keyup Space
  // akan membatalkan gulungan (a5.current = false). Gunakan klik tombol atau fallback Enter.
  function scheduleNaturalSentak() {
    if (strikePending) return;
    strikePending = true;

    const initialBtn = document.querySelector('[data-testid="pancing-sentak"]');
    const remSec = getSentakRemainingSec(initialBtn);
    const urgent = remSec !== null && remSec <= 3.0;
    const delay = urgent ? 0 : (mancingConfig.modeNatural ? humanJitter(220, 380) : 40);

    const doStrike = () => {
      const btnSentak = document.querySelector('[data-testid="pancing-sentak"]');
      if (btnSentak && !btnSentak.disabled) {
        naturalClick(btnSentak, () => {
          strikePending = false;
        });
      } else {
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "Enter", key: "Enter", bubbles: true }));
        setTimeout(() => {
          window.dispatchEvent(new KeyboardEvent("keyup", { code: "Enter", key: "Enter", bubbles: true }));
          strikePending = false;
        }, mancingConfig.modeNatural ? humanJitter(50, 90) : 30);
      }
    };

    if (delay <= 0) {
      doStrike();
    } else {
      setTimeout(doStrike, delay);
    }
  }

  // Cari tombol Celup (prioritas testid resmi, fallback pencocokan teks tombol di area pancing)
  function findCelupButton() {
    const byTestId = document.querySelector('[data-testid="pancing-celup"]');
    if (byTestId) return byTestId;

    const scope = document.querySelector('[data-testid="pancing"]') || document;
    const buttons = Array.from(scope.querySelectorAll("button"));
    return buttons.find((b) => {
      if (b.closest("#ks-mancing-hud")) return false;
      const txt = (b.textContent || "").trim();
      return /\bcelup\b/i.test(txt);
    }) || null;
  }

  function findLemparButton() {
    const byTestId = document.querySelector('[data-testid="pancing-lempar"]');
    if (byTestId) return byTestId;

    const scope = document.querySelector('[data-testid="pancing"]') || document;
    const buttons = Array.from(scope.querySelectorAll("button"));
    return buttons.find((b) => {
      if (b.closest("#ks-mancing-hud")) return false;
      const txt = (b.textContent || "").trim();
      return /\blempar\b/i.test(txt);
    }) || null;
  }

  function isCelupButtonReady(btn) {
    return !!(btn && !btn.disabled && !btn.getAttribute("aria-busy"));
  }

  function canAutoCast() {
    return mancingConfig.autoMancing && mancingConfig.autoCelup && isMancingPage() && !document.hidden;
  }

  // Celup / Lempar Kail Alami (jeda 2.2s - 3.8s + jeda aman pasca-tutup kartu ikan)
  function scheduleNaturalCelup(useLempar = false) {
    if (castPending || !canAutoCast()) return;
    const now = performance.now();
    const cooldown = mancingConfig.modeNatural ? humanJitter(2200, 3800) : 1200;
    if (now - lastCelupTime < cooldown) return;
    if (lastLootClosedTime > 0 && now - lastLootClosedTime < postLootCooldownMs) return;
    if (liveShipData.hasIkanAnim && lastLootClosedTime > 0 && now - lastLootClosedTime < 3000) return;

    const btnCast = useLempar ? findLemparButton() : findCelupButton();
    if (!isCelupButtonReady(btnCast)) return;

    const cast = Symbol();
    castPending = cast;
    lastCelupTime = now;

    const finish = () => {
      if (castPending === cast) castPending = null;
    };

    setTimeout(() => {
      const btn = useLempar ? findLemparButton() : findCelupButton();
      const canClick = () => castPending === cast && canAutoCast() && isCelupButtonReady(btn);
      if (!canClick()) {
        finish();
        return;
      }
      naturalClick(btn, (clicked) => {
        if (clicked) {
          lastCelupTime = performance.now();
          setTimeout(finish, 800);
        } else {
          finish();
        }
      }, canClick);
    }, mancingConfig.modeNatural ? humanJitter(160, 360) : 30);
  }

  function normalizeUmpanType(raw) {
    const s = String(raw || "").toLowerCase().trim();
    if (!s) return "";
    if (s.includes("ikan")) return "umpan-ikan";
    if (s.includes("cacing")) return "umpan-cacing";
    if (s.includes("udang")) return "umpan-udang";
    if (s.includes("cumi")) return "umpan-cumi";
    return "";
  }

  function getEquippedUmpanType() {
    const btnUmpan = document.querySelector('[data-testid="pancing-umpan"]');
    const label = [
      btnUmpan?.textContent || "",
      btnUmpan?.getAttribute("aria-label") || "",
      btnUmpan?.getAttribute("title") || ""
    ].join(" ");
    const normalized = normalizeUmpanType(label);
    if (normalized) return normalized;
    return mancingConfig.preferredUmpan;
  }

  // Harga umpan PER BUTIR (koin). Sumber utama: GET /api/pancing umpan[].hargaMilli (harga live, sama dengan
  // toko game "X koin · punya N"); fallback ke config 30 Nov 2026: cacing 200, udang 300, cumi 500, ikan 0 mili-koin.
  function getUmpanCostByType(active) {
    const norm = normalizeUmpanType(active);
    let live = null;
    try {
      live = Array.isArray(pancingProfile?.umpanList)
        ? pancingProfile.umpanList.find(u => u && u.id === norm && typeof u.hargaMilli === "number" && Number.isFinite(u.hargaMilli))
        : null;
    } catch (_) {}
    if (live) return Math.max(0, live.hargaMilli) / 1000;
    if (norm === "umpan-ikan") return 0.00;
    if (norm === "umpan-cumi") return 0.50;
    if (norm === "umpan-udang") return 0.30;
    if (norm === "umpan-cacing") return 0.20;
    return 0.50;
  }

  function getUmpanShortName(active) {
    const norm = normalizeUmpanType(active);
    if (norm === "umpan-ikan") return "Ikan";
    if (norm === "umpan-cumi") return "Cumi";
    if (norm === "umpan-udang") return "Udang";
    if (norm === "umpan-cacing") return "Cacing";
    return "Umpan";
  }

  function formatBaitWithRods(active, rods = 1) {
    const base = getUmpanShortName(active);
    const n = Math.round(Number(rods));
    return Number.isFinite(n) && n > 1 ? `${base} ×${Math.min(3, n)}` : base;
  }

  function getActiveUmpanCost() {
    return getUmpanCostByType(getEquippedUmpanType());
  }

  function getOwnedBaitStock(baitId) {
    if (getEquippedUmpanType() === baitId) {
      const domStok = getUmpanStok();
      if (domStok >= 0) return domStok;
    }
    return pancingProfile.umpanList?.find(u => u.id === baitId)?.stok ?? 0;
  }

  function getTernakBatchTarget() {
    const rawTarget = Math.round(Number(mancingConfig.ternakTarget));
    const configuredTarget = Number.isFinite(rawTarget) && rawTarget > 0 ? Math.min(999, rawTarget) : 5;
    if (!pancingProfile.loaded) return configuredTarget;
    const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
    const sisaTas = Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan);
    const sisaTarget = mancingConfig.stopRule === "sell-full"
      ? Math.max(1, sisaJual)
      : Math.max(1, sisaJual + sisaTas);
    return Math.min(configuredTarget, sisaTarget);
  }

  let activeCastState = null;
  let lastApiCastBait = null;
  let lastRecordedLossKey = null;
  let lastRecordedLossTime = 0;
  let wasHiddenDuringCast = false;

  document.addEventListener("visibilitychange", () => {
    if (document.hidden && activeCastState && !activeCastState.closed) {
      wasHiddenDuringCast = true;
    }
  });

  function readGameNoticeText() {
    const scope = document.querySelector('[data-testid="pancing"]');
    if (!scope) return "";
    const text = (scope.textContent || "").toLowerCase();
    if (text.includes("talinya putus")) return "putus";
    if (text.includes("terlalu kendur")) return "kendur";
    if (text.includes("terlambat menyentak")) return "telat_sentak";
    if (text.includes("ikannya sudah lepas")) return "lepas_cek";
    if (text.includes("lepas di saat terakhir")) return "lepas_server";
    if (text.includes("umpan habis dimakan")) return "dimakan";
    return "";
  }

  function recordBaitLoss({ id = "", reason = "dimakan", message = "", umpan = "", source = "", berhasil = undefined, castState = null } = {}) {
    const now = performance.now();
    const dedupKey = id ? `${id}:${reason}` : `${reason}:${Math.floor(now / 2500)}`;
    if (dedupKey === lastRecordedLossKey || (now - lastRecordedLossTime < 2200)) {
      return;
    }
    lastRecordedLossKey = dedupKey;
    lastRecordedLossTime = now;

    const timingCast = castState || activeCastState;
    if (activeCastState) {
      activeCastState.lossRecorded = true;
    }
    if (timingCast) {
      timingCast.lossRecorded = true;
      if (!timingCast.finishedAt) timingCast.finishedAt = Date.now();
    }

    const castSource = castState || activeCastState;
    const baitType = normalizeUmpanType(umpan) || castSource?.baitType || getEquippedUmpanType();
    const castRods = getCastRodCount(castSource);
    const baitCost = roundCoin(getUmpanCostByType(baitType) * castRods);
    const baitLabel = formatBaitWithRods(baitType, castRods);
    if (lastApiCastBait) lastApiCastBait.consumed = true;
    const noticeHint = readGameNoticeText();
    const reasonKey = String(reason || "dimakan").toLowerCase();
    const hiddenHint = wasHiddenDuringCast || document.hidden;

    let name = "Umpan Dimakan";
    let action = "Dimakan";
    if (reasonKey.includes("putus") || noticeHint === "putus") {
      name = "Tali Putus";
      action = "Putus";
    } else if (noticeHint === "kendur" || reasonKey.includes("kendur")) {
      name = "Ikan Lepas (Kendur)";
      action = "Lepas";
    } else if (noticeHint === "telat_sentak" || reasonKey.includes("telat")) {
      name = hiddenHint ? "Ikan Lepas (Tab Tidur)" : "Ikan Lepas (Telat Sentak)";
      action = "Lepas";
    } else if (noticeHint === "lepas_cek" || reasonKey === "lepas_cek" || (source === "cek" && reasonKey !== "dimakan" && reasonKey !== "kosong")) {
      name = hiddenHint ? "Ikan Lepas (Tab Tidur)" : "Ikan Lepas (Cek Telat)";
      action = "Lepas";
    } else if (noticeHint === "lepas_server" || (source === "tarik" && berhasil === true)) {
      name = "Ikan Lepas (Server)";
      action = "Lepas";
    } else if (reasonKey.includes("lepas") || reasonKey.includes("gagal")) {
      name = hiddenHint ? "Ikan Lepas (Tab Tidur)" : "Ikan Lepas";
      action = "Lepas";
    } else if (reasonKey.includes("batal")) {
      name = "Tarik Kail";
      action = "Batal";
    } else if (message && typeof message === "string" && message.length <= 28) {
      name = message;
    }

    wasHiddenDuringCast = false;

    const lossProfit = -baitCost;
    const timing = extractCastTiming(timingCast);
    mancingStats.losses++;
    mancingStats.totalLoss = roundCoin(mancingStats.totalLoss + baitCost);
    mancingStats.totalProfit = roundCoin(mancingStats.totalProfit + lossProfit);
    mancingStats.lastFish = `${name} (${baitLabel}) ➔ Profit: ${lossProfit.toFixed(2)} koin`;
    mancingStats.history.unshift({
      name,
      bait: baitLabel,
      weight: baitLabel,
      sellPrice: 0,
      profit: lossProfit,
      action,
      isLoss: true,
      caughtAt: timing.caughtAt,
      waitMs: timing.waitMs,
      durationMs: timing.durationMs
    });
    saveDailyMancingStats();
    updateMancingUI();
  }

  window.addEventListener("ks_mancing_cast_started", (e) => {
    if (!isMancingPage()) return;
    const norm = normalizeUmpanType(e.detail?.umpan);
    if (!norm) return;
    // Simpan jenis umpan lemparan terbaru tanpa membuka activeCastState sebelum DOM masuk fase tunggu/sambar/tarik
    // (mencegah false positive "Umpan Dimakan" bila tick 40ms berjalan sebelum React mengubah data-fase)
    const nowWall = Date.now();
    const kail = getCastRodCount(e.detail);
    const consumed = Boolean(activeCastState && !activeCastState.closed);
    lastApiCastBait = { baitType: norm, kail, at: performance.now(), wallAt: nowWall, consumed };
    if (consumed) {
      activeCastState.baitType = norm;
      activeCastState.kail = kail;
    }
  });

  window.addEventListener("ks_mancing_bait_lost", (e) => {
    if (!isMancingPage()) return;
    recordBaitLoss(e.detail || {});
  });

  function calcFishPrice(hasilCard, fishName, fishClass, fishWeight) {
    if (hasilCard) {
      const text = hasilCard.textContent || "";
      const m = text.match(/Dijual:\s*([\d,\.]+)\s*koin/i);
      if (m) {
        const p = parseFloat(m[1].replace(",", "."));
        if (!isNaN(p) && p > 0) return p;
      }
      const btnJual = hasilCard.querySelector('[data-testid="pancing-jual"]');
      if (btnJual) {
        const jm = (btnJual.textContent || "").match(/\+\s*([\d,\.]+)/);
        if (jm) {
          const p = parseFloat(jm[1].replace(",", "."));
          if (!isNaN(p) && p > 0) return p;
        }
      }
    }

    let gram = 0;
    if (fishWeight) {
      const gMatch = fishWeight.match(/([\d,\.]+)\s*g/i);
      const kgMatch = fishWeight.match(/([\d,\.]+)\s*kg/i);
      if (gMatch) gram = parseFloat(gMatch[1].replace(",", "."));
      else if (kgMatch) gram = parseFloat(kgMatch[1].replace(",", ".")) * 1000;
    }

    const nameLower = (fishName || "").toLowerCase();
    const classLower = (fishClass || "").toLowerCase();

    if (nameLower.includes("sandal") || classLower.includes("sampah")) return 0;

    // Ikan laut lepas spesifik
    if (nameLower.includes("tuna")) {
      const t = Math.min(1, Math.max(0, (gram - 15000) / 45000));
      return (2400 + t * 1600) / 1000;
    }
    if (nameLower.includes("layaran")) {
      const t = Math.min(1, Math.max(0, (gram - 20000) / 35000));
      return (2700 + t * 1800) / 1000;
    }
    if (nameLower.includes("marlin")) {
      const t = Math.min(1, Math.max(0, (gram - 40000) / 80000));
      return (3400 + t * 2200) / 1000;
    }

    // Standar per kelas (+15% max scaling menurut berat di kelasnya)
    let baseMilli = 400; // kecil
    let minGram = 100, maxGram = 300;

    if (classLower.includes("raksasa") || nameLower.includes("barakuda") || nameLower.includes("kuwe")) {
      baseMilli = 2500;
      minGram = 5000;
      maxGram = 32000;
    } else if (classLower.includes("besar") || nameLower.includes("kerapu") || nameLower.includes("tongkol") || nameLower.includes("tenggiri") || nameLower.includes("cakalang") || nameLower.includes("lemadang")) {
      baseMilli = 1400;
      minGram = 1200;
      maxGram = 9000;
    } else if (classLower.includes("sedang") || nameLower.includes("kakap") || nameLower.includes("baronang") || nameLower.includes("bawal")) {
      baseMilli = 800;
      minGram = 300;
      maxGram = 2200;
    }

    let bonusRatio = 0;
    if (gram > minGram && maxGram > minGram) {
      const progress = Math.min(1, Math.max(0, (gram - minGram) / (maxGram - minGram)));
      bonusRatio = progress * 0.15;
    }
    return Math.round(baseMilli * (1 + bonusRatio)) / 1000;
  }

  function findCatchButton(hasilCard, testIds, textRegex) {
    const roots = hasilCard ? [hasilCard, document] : [document];
    for (const root of roots) {
      for (const sel of testIds) {
        const el = root.querySelector(sel);
        if (el && !el.closest("#ks-mancing-hud")) return el;
      }
    }
    for (const root of roots) {
      const buttons = Array.from(root.querySelectorAll("button"));
      const match = buttons.find((b) => {
        if (b.closest("#ks-mancing-hud")) return false;
        return textRegex.test((b.textContent || "").trim());
      });
      if (match) return match;
    }
    return null;
  }

  function isTrashCatch(hasilCard, fishName, fishClass) {
    const nameLower = (fishName || "").toLowerCase();
    const classLower = (fishClass || "").toLowerCase();
    const cardText = (hasilCard?.textContent || "").toLowerCase();
    const hasBuangInCard = !!(
      hasilCard &&
      (hasilCard.querySelector('[data-testid="pancing-buang"], [data-testid="pancing-buang-sampah"]') ||
        Array.from(hasilCard.querySelectorAll("button")).some(b => /\bbuang\b/i.test((b.textContent || "").trim())))
    );
    return (
      nameLower.includes("sandal") ||
      classLower.includes("sampah") ||
      cardText.includes("sampah laut") ||
      hasBuangInCard
    );
  }

  function decideSmartLootAction({
    isTrash,
    isSmallFish,
    isBigClass,
    sellPrice,
    baitCost,
    sisaJual,
    sisaTas,
    minTasFishPrice = null,
    config,
    availableButtons
  }) {
    const canKeepBySmartTas = !(
      config.smartTas &&
      sisaTas === 1 &&
      minTasFishPrice !== null &&
      roundCoin(sellPrice) <= roundCoin(minTasFishPrice)
    );
    const resolveSaveOrSkip = (isAgresif) => {
      if (canKeepBySmartTas) return "SIMPAN";
      if (!isAgresif && sisaJual > 0 && availableButtons.jual) return "JUAL";
      if (availableButtons.makan) return "MAKAN";
      if (availableButtons.lepas) return "LEPAS";
      if (availableButtons.buang) return "BUANG";
      return "SIMPAN";
    };

    if (isTrash && config.autoJualSampah) {
      if (availableButtons.buang) return "BUANG";
      if (availableButtons.jual) return "JUAL_SAMPAH";
    }

    // Prioritaskan jadikan umpan-ikan (2.3x) bila opsi tersedia di kartu hasil; jika tidak tersedia, ikuti Metode Jual
    if (config.autoUmpanIkan !== false && !isTrash && availableButtons.umpanIkan) {
      return "JADIKAN_UMPAN";
    }

    // Mode Ternak Agresif: selain ikan umpan, jual jika > modal umpan (atau simpan di tas) agar tidak rugi;
    // jika kuota jual & tas sudah penuh (atau Smart Tas menolak ikan murah), makan/buang agar progres terus jalan.
    if (config.strategiUmpan === "ternak-ikan" && config.ternakMode === "agresif") {
      if (roundCoin(sellPrice) > roundCoin(baitCost) && sisaJual > 0 && availableButtons.jual) {
        return "JUAL";
      }
      if (config.autoSimpan && sisaTas > 0 && availableButtons.simpan) {
        return resolveSaveOrSkip(true);
      }
      if (availableButtons.makan) return "MAKAN";
      if (availableButtons.buang) return "BUANG";
      if (availableButtons.lepas) return "LEPAS";
      return "NONE";
    }

    const isAboveMinMode = config.sellMethod === "above-min";
    const minPrice =
      typeof config.sellMinPrice === "number" && Number.isFinite(config.sellMinPrice) && config.sellMinPrice >= 0
        ? config.sellMinPrice
        : 1.0;

    if (isAboveMinMode && roundCoin(sellPrice) < roundCoin(minPrice)) {
      if (config.autoSimpan && sisaTas > 0 && availableButtons.simpan) {
        return resolveSaveOrSkip(false);
      }
      if (config.autoJualTasPenuh && sisaJual > 0 && availableButtons.jual) {
        return "JUAL_TAS_PENUH";
      }
    }

    if (sisaJual > 0 && availableButtons.jual) {
      return "JUAL";
    }
    if (config.autoSimpan && sisaTas > 0 && availableButtons.simpan) {
      return resolveSaveOrSkip(false);
    }
    if (config.autoJualTasPenuh && sisaJual > 0 && availableButtons.jual) {
      return "JUAL_TAS_PENUH";
    }

    if (availableButtons.makan) return "MAKAN";
    if (availableButtons.lepas) return "LEPAS";
    return "NONE";
  }

  function evaluateStopRule(stopRule, profile) {
    if (!profile || !profile.loaded) return null;
    const sisaJual = Math.max(0, profile.jualMaks - profile.jualHariIni);
    const sisaTas = Math.max(0, profile.tasMaks - profile.tasIkan);
    const totalSlot = profile.jualMaks + profile.tasMaks;

    if (stopRule === "sell-full" && sisaJual === 0) {
      return {
        title: `💰 Kuota Jual ${profile.jualMaks}/${profile.jualMaks} Penuh!`,
        detail: `Target jual harian tercapai (Tas: ${profile.tasIkan}/${profile.tasMaks}). Ubah Aturan Stop jika ingin lanjut isi tas.`,
        color: "#22c55e"
      };
    }
    if (stopRule === "all-full" && sisaJual === 0 && sisaTas === 0) {
      return {
        title: `🏆 Target ${totalSlot}/${totalSlot} Tercapai!`,
        detail: `${profile.jualMaks}/${profile.jualMaks} terjual & ${profile.tasMaks}/${profile.tasMaks} tas penuh. Berhenti otomatis agar hemat umpan.`,
        color: "#22c55e"
      };
    }
    return null;
  }

  // Penanganan Hasil Tangkapan (Zero-Loss & Max Cuan Selective 40+ Slot)
  function handleCatch(hasilCard) {
    if (lootPending || !hasilCard || hasilCard.dataset?.ksHandled === "1") return;

    // Tunggu kartu hasil siap (data-siap) agar tidak mengklik tombol yang masih disabled
    const btnBuangInit = findCatchButton(hasilCard, ['[data-testid="pancing-buang"]', '[data-testid="pancing-buang-sampah"]'], /\bbuang\b/i);
    const btnSimpanInit = findCatchButton(hasilCard, ['[data-testid="pancing-simpan"]'], /\bsimpan\b/i);
    const btnJualInit = findCatchButton(hasilCard, ['[data-testid="pancing-jual"]'], /\bjual\b/i);
    const btnLepasInit = findCatchButton(hasilCard, ['[data-testid="pancing-lepas"]'], /\blepas\b/i);
    const anyReadyBtn = [btnBuangInit, btnSimpanInit, btnJualInit, btnLepasInit].some(b => b && !b.disabled);
    if (!hasilCard.hasAttribute("data-siap") && !anyReadyBtn) {
      return;
    }

    const fishNameEl = hasilCard.querySelector('[class*="judulBesar"], .O26Avq_judulBesar');
    const fishWeightEl = hasilCard.querySelector('[class*="berat"], .O26Avq_berat');
    const fishClassEl = hasilCard.querySelector('[class*="kelas"], .O26Avq_kelas');
    const fishName = fishNameEl ? fishNameEl.textContent.trim() : "Ikan";
    const fishWeight = fishWeightEl ? fishWeightEl.textContent.trim() : "";
    const fishClass = fishClassEl ? fishClassEl.textContent.trim().toLowerCase() : "";
    const key = `${fishName}-${fishWeight}`;

    const isTrash = isTrashCatch(hasilCard, fishName, fishClass);
    const sellPrice = isTrash ? 0 : calcFishPrice(hasilCard, fishName, fishClass, fishWeight);
    const unconsumedApiCast =
      lastApiCastBait && !lastApiCastBait.consumed && performance.now() - lastApiCastBait.at < 180000
        ? lastApiCastBait
        : null;
    const activeBaitType =
      activeCastState?.baitType ||
      unconsumedApiCast?.baitType ||
      getEquippedUmpanType();
    const castRods = getCastRodCount(activeCastState || unconsumedApiCast);
    if (unconsumedApiCast) unconsumedApiCast.consumed = true;
    const baitCost = roundCoin(getUmpanCostByType(activeBaitType) * castRods);
    const profit = roundCoin(sellPrice - baitCost);
    const profitSign = profit >= 0 ? "+" : "";
    const profitText = `${profitSign}${profit.toFixed(2)} koin`;

    // Pasang badge profit langsung di sebelah/dalam kartu ikan
    let profitBadge = hasilCard.querySelector('#ks-hasil-profit-badge');
    if (!profitBadge) {
      profitBadge = document.createElement('div');
      profitBadge.id = 'ks-hasil-profit-badge';
      profitBadge.style.cssText = `
        margin-top: 6px;
        margin-bottom: 6px;
        padding: 6px 10px;
        border-radius: 8px;
        font-size: 11px;
        font-weight: bold;
        text-align: center;
        background: ${profit >= 0 ? 'rgba(34, 197, 94, 0.22)' : 'rgba(239, 68, 68, 0.22)'};
        border: 1px solid ${profit >= 0 ? '#22c55e' : '#ef4444'};
        color: ${profit >= 0 ? '#4ade80' : '#f87171'};
      `;
      const anchor = hasilCard.querySelector('[class*="kecil"]') || hasilCard.firstChild;
      if (anchor && anchor.parentNode) {
        anchor.parentNode.insertBefore(profitBadge, anchor.nextSibling);
      } else {
        hasilCard.appendChild(profitBadge);
      }
    }
    const baitRodSuffix = castRods > 1 ? ` (${castRods}×)` : "";
    profitBadge.innerHTML = `💰 Jual: <b>${sellPrice.toFixed(2)} koin</b> | Umpan: <b>${baitCost.toFixed(2)}</b>${baitRodSuffix} ➔ Laba: <b style="color: ${profit >= 0 ? '#86efac' : '#fca5a5'};">${profitText}</b>`;

    // Tandai kartu DOM ini agar tidak pernah tercatat 2x saat POST /api/pancing { aksi: "habiskan" } sedang in-flight
    if (hasilCard.dataset) hasilCard.dataset.ksHandled = "1";

    if (hasilCard.dataset?.ksRecorded !== "1" && lastCatchId !== key) {
      if (hasilCard.dataset) hasilCard.dataset.ksRecorded = "1";
      lastCatchId = key;
      if (activeCastState) {
        activeCastState.caught = true;
        if (!activeCastState.finishedAt) activeCastState.finishedAt = Date.now();
      }
      const timing = extractCastTiming(activeCastState);
      if (!isTrash) {
        mancingStats.catches++;
      } else {
        mancingStats.losses++;
        mancingStats.totalLoss = roundCoin(mancingStats.totalLoss + baitCost);
      }
      mancingStats.totalProfit = roundCoin(mancingStats.totalProfit + profit);
      mancingStats.lastFish = `${fishName} (${fishWeight}) ➔ Profit: ${profitText} (Jual: ${sellPrice.toFixed(2)} koin)`;
      mancingStats.history.unshift({
        name: fishName,
        bait: formatBaitWithRods(activeBaitType, castRods),
        weight: fishWeight,
        sellPrice,
        profit,
        action: "",
        isLoss: isTrash || profit < 0,
        caughtAt: timing.caughtAt,
        waitMs: timing.waitMs,
        durationMs: timing.durationMs
      });
      saveDailyMancingStats();
      updateMancingUI();
    }

    lootPending = true;
    // Jeda observasi manusiawi membaca kartu ikan: 1.4s - 2.5s
    const readDelay = mancingConfig.modeNatural ? humanJitter(1400, 2500) : 500;

    function releaseLootLockWhenCardCloses(cardEl, clickedOk) {
      if (!clickedOk) {
        if (cardEl.dataset) delete cardEl.dataset.ksHandled;
        lootPending = false;
        return;
      }
      const startedWait = performance.now();
      const pollDismiss = () => {
        const curCard = document.querySelector('[data-testid="pancing-hasil"]');
        const cardGone = !cardEl.isConnected || curCard !== cardEl;
        if (cardGone || performance.now() - startedWait >= 1800) {
          lastCatchId = null;
          lastLootClosedTime = performance.now();
          postLootCooldownMs = mancingConfig.modeNatural ? humanJitter(1600, 2600) : 1100;
          lootPending = false;
          if (stopAfterCatch && mancingConfig.autoMancing) {
            toggleAutoMancing(false, {
              title: "Selesai (Last One)",
              detail: "Tangkapan terakhir selesai diproses. Auto-Mancing berhenti otomatis.",
              color: "#2dd4bf"
            });
          }
          return;
        }
        setTimeout(pollDismiss, 100);
      };
      setTimeout(pollDismiss, 120);
    }

    function executeLootClick(btn, actionType, statusTitle, statusDetail, color, actionBadge = "") {
      if (statusTitle) updateStatusMsg(statusTitle, statusDetail, color || "#38bdf8");
      naturalClick(btn, (clicked) => {
        if (clicked) {
          const latest = mancingStats.history[0];
          const labelMap = {
            jual: "Jual",
            simpan: "Simpan",
            lepas: "Lepas",
            buang: "Buang",
            makan: "Makan",
            umpan: "Umpan"
          };
          const resolvedBadge = actionBadge || labelMap[actionType] || "";
          if (actionType === "jual") {
            pancingProfile.jualHariIni = Math.min(pancingProfile.jualMaks, pancingProfile.jualHariIni + 1);
          } else if (actionType === "simpan") {
            pancingProfile.tasIkan = Math.min(pancingProfile.tasMaks, pancingProfile.tasIkan + 1);
            lastAutoKulkasAttempt = 0;
            // Ikan disimpan ke tas (belum dijual): tidak dihitung ke laba (+), jadikan 0
            const prevProfit =
              latest && typeof latest === "object" && typeof latest.profit === "number"
                ? latest.profit
                : profit;
            mancingStats.totalProfit = roundCoin(mancingStats.totalProfit - prevProfit);
            if (latest && typeof latest === "object") {
              latest.profit = 0;
              latest.isLoss = false;
            }
          } else if (actionType === "lepas" || actionType === "makan") {
            if (actionType === "lepas") mancingStats.released++;
            // Karena tidak dijual/disimpan (dilepas, dimakan, atau jadi umpan), koreksi laba menjadi -baitCost saja
            mancingStats.totalProfit = roundCoin(mancingStats.totalProfit - sellPrice);
            if (resolvedBadge !== "Umpan" && baitCost > 0) {
              mancingStats.losses++;
              mancingStats.totalLoss = roundCoin(mancingStats.totalLoss + baitCost);
            }
            if (latest && typeof latest === "object") {
              latest.profit = -baitCost;
              if (resolvedBadge !== "Umpan") latest.isLoss = true;
            }
            if (resolvedBadge === "Umpan" && Array.isArray(pancingProfile.umpanList)) {
              const entryIkan = pancingProfile.umpanList.find(u => u.id === "umpan-ikan");
              if (entryIkan) entryIkan.stok = (entryIkan.stok || 0) + 1;
            }
          }
          if (latest && typeof latest === "object" && resolvedBadge) {
            latest.action = resolvedBadge;
          }
          saveDailyMancingStats();
          updateMancingUI();
        }
        releaseLootLockWhenCardCloses(hasilCard, clicked);
        setTimeout(() => fetchPancingData(true), 1200);
      });
    }

    setTimeout(() => {
      const btnBuang = findCatchButton(hasilCard, ['[data-testid="pancing-buang"]', '[data-testid="pancing-buang-sampah"]'], /\bbuang\b/i);
      const btnSimpan = findCatchButton(hasilCard, ['[data-testid="pancing-simpan"]'], /\bsimpan\b/i);
      const btnJual = findCatchButton(hasilCard, ['[data-testid="pancing-jual"]'], /\bjual\b/i);
      const btnMakan = findCatchButton(hasilCard, ['[data-testid="pancing-makan"]'], /\bmakan\b/i);
      const btnLepas = findCatchButton(hasilCard, ['[data-testid="pancing-lepas"]'], /\blepas\b/i);
      const btnUmpanIkan = findCatchButton(
        hasilCard,
        ['[data-testid="pancing-umpan-ikan"]', '[data-testid="pancing-jadikan-umpan"]'],
        /jadikan\s*umpan|buat\s*umpan|umpan\s*hidup/i
      );

      const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
      const sisaTas = Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan);
      const stokUmpan = getUmpanStok();
      const nameLower = fishName.toLowerCase();
      const isBigClass =
        fishClass.includes("besar") ||
        fishClass.includes("raksasa") ||
        ["kerapu", "tongkol", "tenggiri", "cakalang", "lemadang", "barakuda", "kuwe", "tuna", "layaran", "marlin"].some(k => nameLower.includes(k));
      const isSmallFish = !isTrash && !isBigClass && (fishClass.includes("kecil") || sellPrice < 0.70);

      const minTasFishPrice = mancingConfig.smartTas ? getCheapestTasPriceCoin(getInventoryTasIkan()) : null;

      const decision = decideSmartLootAction({
        isTrash,
        isSmallFish,
        isBigClass,
        sellPrice,
        baitCost,
        baitType: activeBaitType,
        sisaJual,
        sisaTas,
        minTasFishPrice,
        saldoKoin: pancingProfile.saldoKoin,
        stokUmpan,
        config: mancingConfig,
        availableButtons: {
          buang: !!(btnBuang && !btnBuang.disabled),
          jual: !!(btnJual && !btnJual.disabled),
          simpan: !!(btnSimpan && !btnSimpan.disabled),
          makan: !!(btnMakan && !btnMakan.disabled),
          lepas: !!(btnLepas && !btnLepas.disabled),
          umpanIkan: !!(btnUmpanIkan && !btnUmpanIkan.disabled)
        }
      });

      if (decision === "JADIKAN_UMPAN") {
        executeLootClick(
          btnUmpanIkan,
          "lepas",
          "🐟 Jadi Umpan Hidup!",
          `${fishName} dijadikan umpan-ikan (2.3× ikan besar)`,
          "#22c55e",
          "Umpan"
        );
        return;
      }

      if (decision === "BUANG") {
        executeLootClick(btnBuang, "buang", "🗑️ Sampah Laut", `Membuang ${fishName} ke tempat sampah`, "#94a3b8");
        return;
      }
      if (decision === "JUAL_SAMPAH") {
        executeLootClick(btnJual, "buang", "🗑️ Sampah Laut", `Menjual ${fishName} otomatis`, "#94a3b8");
        return;
      }
      if (decision === "LEPAS") {
        const isAgresif = mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.ternakMode === "agresif";
        executeLootClick(
          btnLepas,
          "lepas",
          isAgresif ? "🗑️ Ternak Agresif" : "💎 Selektif Max Cuan",
          isAgresif
            ? `Buang ${fishName} (bukan ikan umpan)`
            : `Lepas ${fishName} (${sellPrice.toFixed(2)} koin) agar slot diisi ikan mahal`,
          isAgresif ? "#94a3b8" : "#c084fc",
          isAgresif ? "Buang" : ""
        );
        return;
      }
      if (decision === "JUAL") {
        executeLootClick(
          btnJual,
          "jual",
          "💰 Jual Ikan Mahal",
          `${fishName} (${sellPrice.toFixed(2)} koin) · Sisa jual ${Math.max(0, sisaJual - 1)}/${pancingProfile.jualMaks}`,
          "#22c55e"
        );
        return;
      }
      if (decision === "SIMPAN") {
        const reason = sisaJual === 0 ? "Jatah jual habis, simpan untuk besok" : "Hemat kuota jual untuk ikan besar";
        executeLootClick(btnSimpan, "simpan", "🎒 Simpan ke Tas", `${fishName} · ${reason}`, "#38bdf8");
        return;
      }
      if (decision === "JUAL_TAS_PENUH") {
        executeLootClick(btnJual, "jual", "🎒 Tas Penuh!", `Menjual ${fishName} (Zero-Loss)`, "#eab308");
        return;
      }
      if (decision === "MAKAN") {
        executeLootClick(btnMakan, "makan", "🍽️ Makan Ikan", `Memakan ${fishName} (+Makan)`, "#38bdf8");
        return;
      }

      // Jika semua tombol aksi nonaktif/tidak ditemukan -> tunggu dengan jeda aman agar tidak spam klik
      updateStatusMsg("⚠️ Aksi Tangkapan Tertahan", "Tombol buang/simpan/jual tidak tersedia", "#ef4444");
      setTimeout(() => {
        lootPending = false;
      }, 3000);
    }, readDelay);
  }

  // Keyboard cancel
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && mancingConfig.autoMancing) {
      toggleAutoMancing(false);
    }
  });

  // Helper: Cek apakah ada jendela modal/sheet game yang benar-benar terbuka dan terlihat
  function isVisibleModalElement(el) {
    if (!el) return false;
    if (typeof el.closest === "function" && el.closest("#ks-mancing-hud")) return false;
    if (typeof el.getAttribute === "function" && el.getAttribute("aria-hidden") === "true") return false;
    if (typeof getComputedStyle === "function") {
      try {
        const st = getComputedStyle(el);
        if (st && (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity) === 0)) {
          return false;
        }
      } catch (_) {}
    }
    if (typeof el.getBoundingClientRect === "function") {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
      } catch (_) {}
    }
    return true;
  }

  function getOpenSheetElement() {
    const knownSelectors = [
      '[data-testid="pancing-toko"]',
      '[data-testid="pancing-kapal"]',
      '[data-testid="pancing-tas"]',
      '[data-testid="pancing-kru"]',
      '[data-testid="pancing-cara"]'
    ];
    for (const sel of knownSelectors) {
      const el = document.querySelector(sel);
      if (isVisibleModalElement(el)) return el;
    }
    const pancingRoot = document.querySelector('[data-testid="pancing"]');
    if (pancingRoot && typeof pancingRoot.querySelectorAll === "function") {
      const dialogs = pancingRoot.querySelectorAll('[role="dialog"]');
      for (const dlg of dialogs) {
        const testId = typeof dlg.getAttribute === "function" ? dlg.getAttribute("data-testid") : "";
        if (testId === "pancing-hasil") continue;
        // Kartu ajakan naik kapal bukan panel penghalang: ditangani autoAcceptAjakan (mode Numpang).
        // Bila dianggap sheet, loop berhenti di "Menunggu Panel Game" dan tombol Naik tak pernah diklik.
        if (testId === "pancing-ajakan" || dlg.closest?.('[data-testid="pancing-ajakan"]') || dlg.querySelector?.('[data-testid="pancing-ajakan-naik"]')) continue;
        if (isVisibleModalElement(dlg)) return dlg;
      }
    }
    return null;
  }

  function isSheetOpen() {
    return !!getOpenSheetElement();
  }

  // Helper: Baca jumlah sisa stok umpan dari tombol chip HUD
  function getUmpanStok() {
    const btnUmpan = document.querySelector('[data-testid="pancing-umpan"]');
    if (!btnUmpan) return -1;
    const bEl = btnUmpan.querySelector("b");
    if (bEl) {
      const val = parseInt(bEl.textContent.trim(), 10);
      return isNaN(val) ? 0 : val;
    }
    const text = btnUmpan.textContent.trim();
    const match = text.match(/(\d+)\s*$/);
    return match ? parseInt(match[1], 10) : 0;
  }

  function countLitSonarBars(sonarEl) {
    if (!sonarEl) return null;

    const aria = sonarEl.getAttribute("aria-label") || "";
    const ariaBarMatch = aria.match(/(\d)\s*\/\s*5/);
    if (ariaBarMatch) return parseInt(ariaBarMatch[1], 10);

    let barNodes = null;
    const svgRects = sonarEl.querySelectorAll("svg rect");
    if (svgRects.length === 5) {
      barNodes = Array.from(svgRects);
    } else {
      const containers = [sonarEl, ...Array.from(sonarEl.querySelectorAll("*"))];
      for (const el of containers) {
        if (el.children.length === 5) {
          const kids = Array.from(el.children);
          if (kids.every(k => (k.textContent || "").trim() === "")) {
            barNodes = kids;
            break;
          }
        }
      }
    }

    if (!barNodes || barNodes.length !== 5) return null;

    // 1. Cek atribut/class aktif eksplisit (misal data-nyala / data-aktif)
    const explicitAttrCount = barNodes.filter(b =>
      b.hasAttribute("data-nyala") ||
      b.hasAttribute("data-aktif") ||
      b.hasAttribute("data-on") ||
      b.getAttribute("aria-current") === "true"
    ).length;
    if (explicitAttrCount > 0) return explicitAttrCount;

    // 2. Fallback: ukur kecerahan warna & opacity tiap bar (bar menyala jauh lebih terang)
    let litCount = 0;
    for (const bar of barNodes) {
      try {
        const cs = window.getComputedStyle(bar);
        const opacity = parseFloat(cs.opacity);
        const op = Number.isFinite(opacity) ? opacity : 1;
        const colorStr = bar.tagName.toLowerCase() === "rect"
          ? (cs.fill || cs.backgroundColor || "")
          : (cs.backgroundColor || cs.fill || "");
        const m = colorStr.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
        if (!m) continue;
        const r = parseFloat(m[1]);
        const g = parseFloat(m[2]);
        const b = parseFloat(m[3]);
        const a = m[4] !== undefined ? parseFloat(m[4]) : 1;
        const brightness = (0.299 * r + 0.587 * g + 0.114 * b) * a * op;
        if (brightness >= 115) litCount++;
      } catch (_) {}
    }
    return litCount;
  }

  // Helper: Ambil data Sonar dari HUD game (kedalaman meter, keramaian, & jumlah bar 0-5)
  function getSonarData() {
    const sonarEl = document.querySelector('[data-testid="pancing-sonar"]');
    if (!sonarEl) return { depth: 0, crowd: "unknown", bars: null, raw: "" };

    const aria = sonarEl.getAttribute("aria-label") || "";
    const text = sonarEl.textContent || "";

    let depth = 0;
    const matchAria = aria.match(/Kedalaman\s*(\d+)/i);
    if (matchAria) {
      depth = parseInt(matchAria[1], 10);
    } else {
      const matchText = text.match(/(\d+)\s*m/i);
      if (matchText) depth = parseInt(matchText[1], 10);
    }

    let crowd = "Sepi";
    if (aria.toLowerCase().includes("ramai") || text.includes("Ramai")) crowd = "Ramai";
    else if (aria.toLowerCase().includes("lumayan") || text.includes("Lumayan")) crowd = "Lumayan";

    const bars = countLitSonarBars(sonarEl);
    return { depth, crowd, bars, raw: aria || text };
  }

  function formatSonarText(sonar) {
    if (!sonar || sonar.depth <= 0) return "-";
    const barSuffix = typeof sonar.bars === "number" ? ` · ${sonar.bars}/5` : "";
    return `${sonar.depth}m (${sonar.crowd}${barSuffix})`;
  }

  // Helper: Tentukan target kedalaman & ikan paling bernilai sesuai joran aktif, kapal (lepasM), dan umpan
  function getTargetDepth() {
    const activeUmpan = getEquippedUmpanType();
    const isIkanHidup = activeUmpan === "umpan-ikan";
    const isCumi = activeUmpan === "umpan-cumi";
    const isUdang = activeUmpan === "umpan-udang";
    const joranKey = (pancingProfile.joranId || "").toLowerCase();
    const hasOffshoreAccess = (pancingProfile.lepasM || 0) > 0;

    const hasSamudra = joranKey.includes("samudra") || mancingStats.upgradeTerpasang.some(j => j.toLowerCase().includes("samudra"));
    const hasTonda = joranKey.includes("tonda") || mancingStats.upgradeTerpasang.some(j => j.toLowerCase().includes("tonda"));
    const hasKarang = joranKey.includes("karang") || mancingStats.upgradeTerpasang.some(j => j.toLowerCase().includes("karang"));

    // 0. Mode Ternak Umpan Ikan dengan Cacing: tetap di dangkal agar ikan kecil cepat didapat
    if (mancingConfig.strategiUmpan === "ternak-ikan" && activeUmpan === "umpan-cacing") {
      return {
        minDepth: 2,
        maxDepth: 10,
        optimalDepth: 5,
        allowCrowdStopAt: 2,
        targetFish: "Ikan Kecil (Jadi Umpan 2.3×)",
        reason: "Ternak Umpan Ikan (Cacing di Dangkal)"
      };
    }

    // 0b. Mode Just Go + Lempar + Cacing: cukup di perairan dangkal/menengah
    if (mancingConfig.strategiUmpan === "just-go" && mancingConfig.justGoCastMode === "lempar" && activeUmpan === "umpan-cacing") {
      return {
        minDepth: 2,
        maxDepth: 15,
        optimalDepth: 8,
        allowCrowdStopAt: 2,
        targetFish: "Ikan Kecil–Sedang (Lempar)",
        reason: "Just Go · Cacing Lempar"
      };
    }

    // 0c. Profil Laut Lepas (endgame): masuk laut lepas ke zona marlin (≥50m), tuna/layaran ikut tersambar
    if (mancingConfig.strategiUmpan === "laut-lepas" && hasOffshoreAccess) {
      const b = getBoatSafeBounds(pancingProfile.lepasM || 0);
      const maxReach = calcDepth(0, b.safeZ0);
      const minDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH, Math.max(41, Math.floor(maxReach - 3)));
      const optimalDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH + 5, Math.max(minDepth + 1, Math.floor(maxReach - 2)));
      return {
        minDepth,
        optimalDepth,
        allowCrowdStopAt: minDepth,
        targetFish: minDepth >= LAUT_LEPAS_TARGET_DEPTH
          ? "Marlin, Layaran, Tuna & Kuwe GT (Laut Lepas)"
          : "Tuna & Layaran (Laut Lepas)",
        reason: hasSamudra ? "Laut Lepas · Joran Samudra (2x Raksasa)" : "Laut Lepas"
      };
    }

    // 0d. Mode Ternak Normal saat membakar umpan-ikan: bila kapal bisa ke laut lepas, sesuaikan kedalaman dengan batas kapal
    if (mancingConfig.strategiUmpan === "ternak-ikan" && isIkanHidup && hasOffshoreAccess) {
      const b = getBoatSafeBounds(pancingProfile.lepasM || 0);
      const maxReach = calcDepth(0, b.safeZ0);
      const minDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH, Math.max(25, Math.floor(maxReach - 5)));
      const optimalDepth = Math.min(LAUT_LEPAS_TARGET_DEPTH + 5, Math.max(minDepth + 1, Math.floor(maxReach - 2)));
      return {
        minDepth,
        optimalDepth,
        allowCrowdStopAt: minDepth,
        targetFish: minDepth >= LAUT_LEPAS_TARGET_DEPTH
          ? "Marlin, Layaran, Tuna & Kuwe GT (2.3×)"
          : minDepth >= 40
          ? "Tuna, Layaran & Kuwe GT (2.3×)"
          : "Kuwe GT & Barakuda (2.3×)",
        reason: "Ternak · Umpan Ikan Hidup (2.3x Laut Lepas)"
      };
    }

    // 1. Umpan Ikan Hidup (2.3x), Umpan Cumi (1.7x), atau Joran Samudra: Target Ikan Raksasa
    if (hasSamudra || isIkanHidup || isCumi) {
      const targetFish = hasOffshoreAccess
        ? "Kuwe GT, Barakuda, Tuna/Marlin (Laut Lepas)"
        : "Barakuda (≥24m) & Kuwe GT (≥30m)";
      return {
        minDepth: 25,
        optimalDepth: hasOffshoreAccess ? 35 : 28,
        allowCrowdStopAt: 25,
        targetFish,
        reason: isIkanHidup
          ? "Umpan Ikan Hidup (2.3x Ikan Besar)"
          : hasSamudra
          ? "Joran Samudra (2x Ikan Raksasa)"
          : "Umpan Cumi (Target Termahal Teluk)"
      };
    }

    // 2. Joran Tonda: Target Ikan Cepat (Tenggiri 20m, Cakalang 18m)
    if (hasTonda) {
      return {
        minDepth: 20,
        optimalDepth: 24,
        allowCrowdStopAt: 19,
        targetFish: "Tenggiri & Cakalang",
        reason: "Joran Tonda (1.8x Ikan Cepat)"
      };
    }

    // 3. Joran Karang / Umpan Udang: Target Ikan Sedang/Besar (Tongkol 15m, Kerapu 12m)
    if (hasKarang || isUdang) {
      return {
        minDepth: 15,
        optimalDepth: 18,
        allowCrowdStopAt: 14,
        targetFish: "Tongkol & Kerapu",
        reason: hasKarang ? "Joran Karang (1.8x Ikan Karang)" : "Umpan Udang"
      };
    }

    // 4. Joran Bambu + Umpan Cacing: Target Pemula (Kakap 8m, Bawal 6m)
    return {
      minDepth: 8,
      optimalDepth: 12,
      allowCrowdStopAt: 7,
      targetFish: "Kakap & Bawal",
      reason: "Joran Bambu & Cacing (Target Pemula)"
    };
  }

  let liveShipData = {
    x: 0,
    z: -46,
    h: Math.PI,
    laju: 0,
    titik: [],
    others: [],
    synced: false,
    hasSetInput: false,
    hasIkanAnim: false,
    lastUpdate: 0
  };
  window.addEventListener("ks_mancing_data_update", (e) => {
    if (e.detail) {
      const hasCoords =
        typeof e.detail.x === "number" && Number.isFinite(e.detail.x) &&
        typeof e.detail.z === "number" && Number.isFinite(e.detail.z) &&
        typeof e.detail.h === "number" && Number.isFinite(e.detail.h);
      liveShipData = {
        ...liveShipData,
        ...e.detail,
        synced: liveShipData.synced || hasCoords,
        lastUpdate: performance.now()
      };
      if (Array.isArray(e.detail.titik) && e.detail.titik.length > 0) {
        cachedTitik = e.detail.titik;
        renderSonarRamaiSpots();
      }
      if (hasCoords) {
        const nowMotion = performance.now();
        shipMotionSamples.push({ t: nowMotion, x: e.detail.x, z: e.detail.z, h: e.detail.h });
        updateCompanionTrack(e.detail.others, e.detail.x, e.detail.z, nowMotion);
        while (shipMotionSamples.length && nowMotion - shipMotionSamples[0].t > 10000) shipMotionSamples.shift();
      }
    }
  });
  const shipMotionSamples = [];

  let cachedTitik = [];
  let lastTitikFetchTime = 0;
  let currentTargetSpot = null;

  // Profil Statistik Harian Mancing (Lemparan, Ikan di Tas, Jatah Jual BUMDes, Koin)
  const pancingProfile = {
    lempar: 0,
    dapat: 0,
    tasIkan: 0,
    tasMaks: 20,
    tasIsi: [],
    jualHariIni: 0,
    jualMaks: 30,
    saldoKoin: 0,
    kapalNama: "Perahu jukung",
    kapalId: "jukung",
    lepasM: 0,
    joranMaks: 1,
    hasJaring: false,
    jaringSisa: 0,
    jaringHarian: 0,
    hasLampu: false,
    joranId: "joran-bambu",
    joranNama: "Joran Bambu",
    joranList: [],
    umpanList: [],
    lastSync: 0,
    loaded: false,
    loading: false,
    loadError: null
  };

  async function fetchPancingData(force = false) {
    if (!force && pancingProfile.loaded && (performance.now() - pancingProfile.lastSync < 20000)) {
      return pancingProfile;
    }
    pancingProfile.loading = true;
    pancingProfile.loadError = null;
    updateMancingUI();
    try {
      const res = await fetch("/api/pancing");
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      if (data) {
        if (data.hariIni) {
          pancingProfile.lempar = data.hariIni.lempar ?? 0;
          pancingProfile.dapat = data.hariIni.dapat ?? 0;
        }
        if (data.jual) {
          pancingProfile.jualHariIni = data.jual.hariIni ?? 0;
          pancingProfile.jualMaks = data.jual.maks ?? 30;
        }
        if (data.tas) {
          pancingProfile.tasIkan = data.tas.ikan ?? 0;
          pancingProfile.tasMaks = data.tas.maks ?? 20;
          pancingProfile.tasIsi = Array.isArray(data.tas.isi) ? data.tas.isi : [];
        }
        if (typeof data.saldoMilli === "number") {
          pancingProfile.saldoKoin = data.saldoMilli / 1000;
        }
        if (data.kapal) {
          const aktifKapal = Array.isArray(data.kapal.daftar)
            ? data.kapal.daftar.find(k => k.dipakai)
            : null;
          pancingProfile.kapalNama = aktifKapal?.nama || pancingProfile.kapalNama;
          pancingProfile.kapalId = aktifKapal?.id || pancingProfile.kapalId;
          pancingProfile.lepasM = typeof data.kapal.lepasM === "number"
            ? data.kapal.lepasM
            : (aktifKapal?.lepasM ?? 0);
          pancingProfile.hasLampu = !!(data.kapal.lampu ?? aktifKapal?.lampu);
          const joranMaks = Number(data.kapal.joran ?? aktifKapal?.joran ?? 1);
          pancingProfile.joranMaks = Number.isFinite(joranMaks) && joranMaks >= 1 ? Math.min(3, Math.round(joranMaks)) : 1;
        }
        pancingProfile.hasJaring = !!data.jaring;
        pancingProfile.jaringSisa = data.jaring?.sisa ?? 0;
        pancingProfile.jaringHarian = data.jaring?.harian ?? 0;
        if (Array.isArray(data.umpan)) {
          pancingProfile.umpanList = data.umpan;
        }

        let savedJoran = null;
        try {
          savedJoran = localStorage.getItem("ks-pancing-joran");
        } catch (_) {}

        let resolvedJoran = null;
        if (Array.isArray(data.joran)) {
          pancingProfile.joranList = data.joran;
          resolvedJoran =
            data.joran.find(j => j.dipakai) ||
            (savedJoran ? data.joran.find(j => j.id === savedJoran && j.punya) : null) ||
            data.joran.find(j => j.punya) ||
            data.joran[0] ||
            null;
        }
        if (typeof data.joranDipakai === "string" && data.joranDipakai) {
          pancingProfile.joranId = data.joranDipakai;
          pancingProfile.joranNama = resolvedJoran?.nama || data.joranDipakai;
        } else if (resolvedJoran) {
          pancingProfile.joranId = resolvedJoran.id || "joran-bambu";
          pancingProfile.joranNama = resolvedJoran.nama || resolvedJoran.id || "Joran Bambu";
        }
        if (pancingProfile.joranId && !mancingStats.upgradeTerpasang.includes(pancingProfile.joranId)) {
          mancingStats.upgradeTerpasang.push(pancingProfile.joranId);
        }
        if (Array.isArray(data.titik) && data.titik.length > 0) {
          cachedTitik = data.titik;
          lastTitikFetchTime = performance.now();
        }
        pancingProfile.lastSync = performance.now();
        pancingProfile.loaded = true;
        pancingProfile.loading = false;
        pancingProfile.loadError = null;
        updateMancingUI();
        if (
          mancingConfig.activeTab === "ikan" &&
          !kulkasState.busy &&
          !kulkasState.dailyLoading &&
          (!kulkasState.dailyLoaded || (kulkasState.hasDailyIkanLaut && kulkasState.ikanLaut.length !== pancingProfile.tasIkan))
        ) {
          fetchKulkasData(false, true);
        }
      }
    } catch (e) {
      pancingProfile.loading = false;
      pancingProfile.loadError = e?.message || "Gagal mengambil status mancing";
      console.warn("[AutoMancing] Gagal sinkronisasi data profil pancing:", e);
      updateMancingUI();
    }
    return pancingProfile;
  }

  // Inventory Kulkas & Aksi Tas/Kulkas (GET/POST /api/rumah/kulkas, POST /api/pancing, GET /api/daily)
  const kulkasState = {
    loaded: false,
    loading: false,
    error: null,
    dailyLoaded: false,
    dailyLoading: false,
    dailyError: null,
    hasDailyIkanLaut: false,
    ikanLaut: [],
    lastDailySync: 0,
    kulkas: null,
    awetHari: 7,
    isi: [],
    sumberLaut: 0,
    sumberTasIkan: 0,
    bagIkan: null,
    lastSync: 0,
    busy: false,
    statusText: "",
    statusColor: "#9ca3af",
    selectedTasIds: new Set(),
    selectedKulkasBahans: new Set()
  };
  let autoKulkasPending = false;
  let lastAutoKulkasAttempt = 0;
  let kulkasNoFridge = false;
  let renderIkanPanel = null;

  function extractApiError(body, status) {
    return body?.error?.message || body?.message || `HTTP ${status}`;
  }

  function getTasFishId(item) {
    if (!item || typeof item !== "object") return "";
    const raw = item.lemparId;
    if (raw === null || raw === undefined) return "";
    return String(raw).trim();
  }

  function sortTasIkanByPriceDesc(items) {
    if (!Array.isArray(items) || items.length === 0) return [];
    return [...items].sort((a, b) => {
      const priceDiff = (Number(b?.hargaMilli) || 0) - (Number(a?.hargaMilli) || 0);
      if (priceDiff !== 0) return priceDiff;
      const gramDiff = (Number(b?.gram) || 0) - (Number(a?.gram) || 0);
      if (gramDiff !== 0) return gramDiff;
      const nameDiff = String(a?.nama || "").localeCompare(String(b?.nama || ""), "id");
      if (nameDiff !== 0) return nameDiff;
      return getTasFishId(a).localeCompare(getTasFishId(b));
    });
  }

  function getInventoryTasIkan() {
    const pancingList = Array.isArray(pancingProfile.tasIsi) ? pancingProfile.tasIsi : [];
    const dailyList = Array.isArray(kulkasState.ikanLaut) ? kulkasState.ikanLaut : [];
    // GET /api/daily (ikanLaut[]) membawa lemparId unik untuk aksi habiskan; GET /api/pancing (tas.isi[]) hanya daftar baca.
    const source = kulkasState.hasDailyIkanLaut ? dailyList : pancingList;
    return sortTasIkanByPriceDesc(source);
  }

  function getCheapestTasFish(items) {
    const sorted = sortTasIkanByPriceDesc(items);
    return sorted.length > 0 ? sorted[sorted.length - 1] : null;
  }

  function getCheapestTasPriceCoin(items) {
    const cheapest = getCheapestTasFish(items);
    if (!cheapest) return null;
    return roundCoin((Number(cheapest.hargaMilli) || 0) / 1000);
  }

  function applyKulkasPayload(data) {
    if (!data || typeof data !== "object") return;
    kulkasState.kulkas = data.kulkas || null;
    kulkasState.awetHari = typeof data.awetHari === "number" ? data.awetHari : 7;
    kulkasState.isi = Array.isArray(data.isi) ? data.isi : [];
    kulkasState.sumberLaut = Number(data.sumber?.laut ?? 0) || 0;
    kulkasState.sumberTasIkan = Number(data.sumber?.tas?.ikan ?? 0) || 0;
    kulkasState.loaded = true;
    kulkasState.error = null;
    kulkasState.lastSync = performance.now();
    if (kulkasState.kulkas) kulkasNoFridge = false;
  }

  async function fetchKulkasData(force = false, includeDaily = false) {
    const now = performance.now();
    const needKulkas = force || !kulkasState.loaded || (now - kulkasState.lastSync >= 15000);
    const needDaily = includeDaily && (
      force ||
      !kulkasState.dailyLoaded ||
      (now - kulkasState.lastDailySync >= 15000) ||
      (kulkasState.hasDailyIkanLaut && kulkasState.ikanLaut.length !== pancingProfile.tasIkan)
    );
    if (!needKulkas && !needDaily) {
      return kulkasState;
    }
    if (needKulkas) {
      kulkasState.loading = true;
      kulkasState.error = null;
    }
    if (needDaily) {
      kulkasState.dailyLoading = true;
      kulkasState.dailyError = null;
    }
    if (typeof renderIkanPanel === "function") renderIkanPanel();
    try {
      const kulkasPromise = needKulkas
        ? fetch("/api/rumah/kulkas", { credentials: "same-origin", cache: "no-store" })
            .then(async (kRes) => {
              if (!kRes.ok) {
                const errBody = await kRes.json().catch(() => null);
                throw new Error(extractApiError(errBody, kRes.status));
              }
              const kData = await kRes.json();
              applyKulkasPayload(kData);
            })
            .catch((e) => {
              kulkasState.error = e?.message || "Gagal memuat kulkas";
            })
        : Promise.resolve();

      const dailyPromise = needDaily
        ? fetch("/api/daily", { credentials: "same-origin", cache: "no-store" })
            .then(async (dRes) => {
              if (!dRes.ok) {
                const errBody = await dRes.json().catch(() => null);
                throw new Error(extractApiError(errBody, dRes.status));
              }
              const dData = await dRes.json().catch(() => null);
              const bagList = Array.isArray(dData?.bag) ? dData.bag : [];
              kulkasState.bagIkan = bagList.find(b => b && b.item === "ikan" && b.qty > 0) || null;
              if (Array.isArray(dData?.ikanLaut)) {
                kulkasState.ikanLaut = dData.ikanLaut;
                kulkasState.hasDailyIkanLaut = true;
              } else {
                kulkasState.ikanLaut = [];
                kulkasState.hasDailyIkanLaut = false;
              }
              kulkasState.dailyLoaded = true;
              kulkasState.dailyError = null;
              kulkasState.lastDailySync = performance.now();
            })
            .catch((e) => {
              kulkasState.dailyError = e?.message || "Gagal memuat daftar ikan harian";
            })
        : Promise.resolve();

      await Promise.all([kulkasPromise, dailyPromise]);
    } finally {
      if (needKulkas) kulkasState.loading = false;
      if (needDaily) kulkasState.dailyLoading = false;
      if (typeof renderIkanPanel === "function") renderIkanPanel();
    }
    return kulkasState;
  }

  async function moveTasToKulkas(qtyOverride = null) {
    if (kulkasState.busy) return { ok: false, error: "Sedang memproses aksi lain" };
    kulkasState.busy = true;
    kulkasState.statusText = "Memindahkan ikan ke Kulkas...";
    kulkasState.statusColor = "#67e8f9";
    if (typeof renderIkanPanel === "function") renderIkanPanel();
    try {
      const kData = await fetchKulkasData(true, false);
      if (!kData.kulkas) {
        kulkasNoFridge = true;
        throw new Error("Kulkas belum terpasang di rumah.");
      }
      const availableLaut = kData.sumberLaut;
      if (availableLaut <= 0) {
        kulkasState.statusText = "Tidak ada ikan laut di Tas untuk dipindah.";
        kulkasState.statusColor = "#9ca3af";
        return { ok: true, moved: 0 };
      }
      const moveQty = qtyOverride != null ? Math.min(availableLaut, Math.max(1, qtyOverride)) : availableLaut;
      const res = await fetch("/api/rumah/kulkas", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ aksi: "masuk", sumber: "laut", bahan: "ikan", qty: moveQty })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(extractApiError(body, res.status));
      }
      if (body?.kulkas) applyKulkasPayload(body.kulkas);
      kulkasState.selectedTasIds.clear();
      kulkasState.statusText = `✅ ${moveQty} ikan laut dipindah ke Kulkas (awet ${kulkasState.awetHari} hari).`;
      kulkasState.statusColor = "#4ade80";
      await Promise.all([
        fetchPancingData(true),
        fetchKulkasData(true, true)
      ]);
      return { ok: true, moved: moveQty };
    } catch (e) {
      kulkasState.statusText = `⚠️ ${e?.message || "Gagal pindah ke kulkas"}`;
      kulkasState.statusColor = "#f87171";
      return { ok: false, error: e?.message };
    } finally {
      kulkasState.busy = false;
      if (typeof renderIkanPanel === "function") renderIkanPanel();
    }
  }

  function maybeAutoMoveTasToKulkas() {
    if (
      !mancingConfig.autoPindahKulkas ||
      autoKulkasPending ||
      kulkasState.busy ||
      kulkasNoFridge ||
      pancingProfile.tasIkan <= 0
    ) {
      return false;
    }
    const now = performance.now();
    if (now - lastAutoKulkasAttempt < 12000) return false;
    lastAutoKulkasAttempt = now;
    autoKulkasPending = true;
    (async () => {
      try {
        const r = await moveTasToKulkas();
        if (r.ok && r.moved > 0) {
          updateStatusMsg(
            "🧊 Pindah ke Kulkas",
            `${r.moved} ikan laut dipindah otomatis ke Kulkas (Tas kosong kembali).`,
            "#67e8f9"
          );
        } else if (!r.ok && kulkasNoFridge) {
          updateStatusMsg("⚠️ Kulkas Belum Ada", "Pasang kulkas di rumah agar Auto Pindah Kulkas bekerja.", "#f59e0b");
        }
      } finally {
        autoKulkasPending = false;
      }
    })();
    return true;
  }

  // Smart Tas: jika punya Kulkas yang masih muat, pindahkan isi Tas ke Kulkas dulu.
  // Jika belum punya Kulkas atau Kulkas penuh, makan (BUKAN menjual) ikan termurah agar 1 slot Tas selalu tersisa untuk ikan termahal.
  function maybeSmartTasTrim() {
    if (
      !mancingConfig.smartTas ||
      smartTasPending ||
      kulkasState.busy ||
      pancingProfile.tasMaks <= 1 ||
      pancingProfile.tasIkan < pancingProfile.tasMaks
    ) {
      return false;
    }
    const now = performance.now();
    if (now - lastSmartTasAttempt < 12000) return false;
    lastSmartTasAttempt = now;
    smartTasPending = true;
    (async () => {
      try {
        if (!kulkasNoFridge) {
          const kRes = await moveTasToKulkas();
          if (kRes?.ok && kRes.moved > 0) {
            lastSmartTasAttempt = 0;
            updateStatusMsg(
              "🧊 Smart Tas → Kulkas",
              `${kRes.moved} ikan dipindah ke Kulkas (Tas lega kembali).`,
              "#67e8f9"
            );
            return;
          }
        }
        if (!kulkasState.hasDailyIkanLaut || kulkasState.ikanLaut.length !== pancingProfile.tasIkan) {
          await fetchKulkasData(true, true);
        }
        const cheapest = getCheapestTasFish(kulkasState.ikanLaut);
        const fishId = getTasFishId(cheapest);
        if (!cheapest || !fishId) return;
        const res = await fetch("/api/pancing", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ aksi: "habiskan", id: cheapest.lemparId, pilihan: "makan" })
        });
        if (res.ok) {
          lastSmartTasAttempt = 0;
          kulkasState.ikanLaut = (kulkasState.ikanLaut || []).filter(f => getTasFishId(f) !== fishId);
          pancingProfile.tasIkan = Math.max(0, pancingProfile.tasIkan - 1);
          const koinStr = (Number(cheapest.hargaMilli || 0) / 1000).toFixed(2);
          updateStatusMsg(
            "🔥 Smart Tas",
            `Makan ${cheapest.nama} (${koinStr} koin) — sisakan 1 slot tas untuk ikan lebih mahal.`,
            "#fbbf24"
          );
          await fetchPancingData(true);
        }
      } finally {
        smartTasPending = false;
      }
    })();
    return true;
  }

  async function runTasBatchAction(pilihan, items) {
    if (kulkasState.busy || !Array.isArray(items) || items.length === 0) return;
    const actionable = sortTasIkanByPriceDesc(items).filter(item => getTasFishId(item) !== "");
    if (actionable.length === 0) {
      kulkasState.statusText = "⚠️ ID ikan belum termuat. Klik Refresh lalu coba lagi.";
      kulkasState.statusColor = "#f59e0b";
      if (typeof renderIkanPanel === "function") renderIkanPanel();
      return;
    }
    kulkasState.busy = true;
    const isSell = pilihan === "jual";
    let doneCount = 0;
    let totalKoin = 0;
    let totalMakan = 0;
    let stoppedReason = "";
    try {
      for (let i = 0; i < actionable.length; i++) {
        const item = actionable[i];
        const fishId = getTasFishId(item);
        if (!fishId) continue;
        if (isSell && pancingProfile.jualHariIni >= pancingProfile.jualMaks) {
          stoppedReason = `Jatah jual harian penuh (${pancingProfile.jualMaks}/${pancingProfile.jualMaks})`;
          break;
        }
        kulkasState.statusText = `${isSell ? "Menjual" : "Memakan"} ${i + 1}/${actionable.length}: ${item.nama}...`;
        kulkasState.statusColor = "#38bdf8";
        if (typeof renderIkanPanel === "function") renderIkanPanel();

        const res = await fetch("/api/pancing", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ aksi: "habiskan", id: item.lemparId, pilihan })
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) {
          stoppedReason = extractApiError(body, res.status);
          break;
        }
        doneCount++;
        kulkasState.selectedTasIds.delete(fishId);
        if (Array.isArray(kulkasState.ikanLaut)) {
          kulkasState.ikanLaut = kulkasState.ikanLaut.filter(f => getTasFishId(f) !== fishId);
        }
        if (isSell) {
          pancingProfile.jualHariIni = Math.min(pancingProfile.jualMaks, pancingProfile.jualHariIni + 1);
          totalKoin += Number(body?.hargaMilli ?? item.hargaMilli ?? 0) / 1000;
        } else {
          totalMakan += Number(body?.makan ?? 0) || 0;
        }
        if (i + 1 < actionable.length) {
          await new Promise(r => setTimeout(r, 260));
        }
      }
      await Promise.all([
        fetchPancingData(true),
        fetchKulkasData(true, true)
      ]);
      if (doneCount > 0) {
        const detail = isSell
          ? `+${totalKoin.toFixed(2)} koin`
          : (totalMakan > 0 ? `Makan +${totalMakan}` : "selesai");
        kulkasState.statusText = `✅ ${doneCount} ikan ${isSell ? "terjual" : "dimakan"} (${detail})${stoppedReason ? ` · ${stoppedReason}` : ""}`;
        kulkasState.statusColor = "#4ade80";
      } else if (stoppedReason) {
        kulkasState.statusText = `⚠️ ${stoppedReason}`;
        kulkasState.statusColor = "#f59e0b";
      }
    } catch (e) {
      kulkasState.statusText = `⚠️ ${e?.message || "Gagal memproses ikan"}`;
      kulkasState.statusColor = "#f87171";
    } finally {
      kulkasState.busy = false;
      if (typeof renderIkanPanel === "function") renderIkanPanel();
    }
  }

  async function runKulkasAction(aksi, bahanList = []) {
    if (kulkasState.busy) return;
    kulkasState.busy = true;
    kulkasState.statusText = aksi === "buang" ? "Membuang bahan basi..." : "Mengambil dari Kulkas ke Tas Harian...";
    kulkasState.statusColor = "#38bdf8";
    if (typeof renderIkanPanel === "function") renderIkanPanel();
    try {
      if (aksi === "buang") {
        const res = await fetch("/api/rumah/kulkas", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ aksi: "buang" })
        });
        const body = await res.json().catch(() => null);
        if (!res.ok) throw new Error(extractApiError(body, res.status));
        if (body?.kulkas) applyKulkasPayload(body.kulkas);
        kulkasState.statusText = `✅ ${body?.dibuang || 0} bahan basi dibuang.`;
        kulkasState.statusColor = "#4ade80";
      } else if (aksi === "ambil") {
        let totalTaken = 0;
        for (const entry of bahanList) {
          if (!entry?.bahan || entry.qty <= 0) continue;
          const res = await fetch("/api/rumah/kulkas", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ aksi: "ambil", bahan: entry.bahan, qty: entry.qty })
          });
          const body = await res.json().catch(() => null);
          if (!res.ok) throw new Error(extractApiError(body, res.status));
          if (body?.kulkas) applyKulkasPayload(body.kulkas);
          totalTaken += Number(body?.qty ?? entry.qty) || 0;
          kulkasState.selectedKulkasBahans.delete(entry.bahan);
        }
        await fetchKulkasData(true, true);
        kulkasState.statusText = `✅ ${totalTaken} item diambil ke Tas Harian.`;
        kulkasState.statusColor = "#4ade80";
      }
    } catch (e) {
      kulkasState.statusText = `⚠️ ${e?.message || "Aksi kulkas gagal"}`;
      kulkasState.statusColor = "#f87171";
    } finally {
      kulkasState.busy = false;
      if (typeof renderIkanPanel === "function") renderIkanPanel();
    }
  }

  async function sellDailyBagIkan(qty) {
    if (kulkasState.busy || !qty || qty <= 0) return;
    kulkasState.busy = true;
    kulkasState.statusText = `Menjual ${qty} ikan dari Tas Harian...`;
    kulkasState.statusColor = "#38bdf8";
    if (typeof renderIkanPanel === "function") renderIkanPanel();
    try {
      const reqId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch("/api/daily/sell", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ item: "ikan", qty, requestId: reqId })
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(extractApiError(body, res.status));
      await fetchKulkasData(true, true);
      await fetchPancingData(true);
      kulkasState.statusText = `✅ ${qty} ikan di Tas Harian terjual.`;
      kulkasState.statusColor = "#4ade80";
    } catch (e) {
      kulkasState.statusText = `⚠️ ${e?.message || "Gagal jual ikan harian"}`;
      kulkasState.statusColor = "#f87171";
    } finally {
      kulkasState.busy = false;
      if (typeof renderIkanPanel === "function") renderIkanPanel();
    }
  }

  async function fetchSpots(forceRefresh = false) {
    const age = performance.now() - lastTitikFetchTime;
    const ttl = forceRefresh ? 15000 : 180000;
    if (cachedTitik.length > 0 && age < ttl) {
      return cachedTitik;
    }
    await fetchPancingData(true);
    return cachedTitik;
  }

  // Batas resmi area laut & dermaga game (1218nyygvbivb.js module 40572 & 1pdmk46o3mrj6.js module 122624)
  const LAUT_BOUNDS = {
    x0: -320,
    x1: 320,
    z0: -640,
    z1: -14,
    margin: 18
  };

  // Kolisi dermaga asli game: |x| < 4.4 && z > -50 (diberi buffer aman 11m / -58m untuk radius belok kapal)
  const PIER_OBSTACLE = {
    xMin: -11,
    xMax: 11,
    zMin: -58,
    zMax: -14,
    clearZ: -64
  };

  function getBoatSafeBounds(lepasM = pancingProfile.lepasM || 0) {
    const northWall = LAUT_BOUNDS.z0 - Math.max(0, lepasM || 0);
    const m = LAUT_BOUNDS.margin;
    return {
      x0: LAUT_BOUNDS.x0,
      x1: LAUT_BOUNDS.x1,
      z0: northWall,
      z1: LAUT_BOUNDS.z1,
      safeX0: LAUT_BOUNDS.x0 + m,
      safeX1: LAUT_BOUNDS.x1 - m,
      safeZ0: northWall + m,
      safeZ1: LAUT_BOUNDS.z1 - m
    };
  }

  function clampPointToSafeBounds(x, z, lepasM = pancingProfile.lepasM || 0) {
    const b = getBoatSafeBounds(lepasM);
    return {
      x: Math.max(b.safeX0, Math.min(b.safeX1, x)),
      z: Math.max(b.safeZ0, Math.min(b.safeZ1, z))
    };
  }

  // Uji apakah segmen garis (x1,z1)->(x2,z2) memotong kotak rintangan (algoritma Slab 2D)
  function segmentIntersectsBox(x1, z1, x2, z2, box) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    let tMin = 0;
    let tMax = 1;

    if (Math.abs(dx) < 1e-6) {
      if (x1 < box.xMin || x1 > box.xMax) return false;
    } else {
      let tx1 = (box.xMin - x1) / dx;
      let tx2 = (box.xMax - x1) / dx;
      if (tx1 > tx2) [tx1, tx2] = [tx2, tx1];
      tMin = Math.max(tMin, tx1);
      tMax = Math.min(tMax, tx2);
      if (tMin > tMax) return false;
    }

    if (Math.abs(dz) < 1e-6) {
      if (z1 < box.zMin || z1 > box.zMax) return false;
    } else {
      let tz1 = (box.zMin - z1) / dz;
      let tz2 = (box.zMax - z1) / dz;
      if (tz1 > tz2) [tz1, tz2] = [tz2, tz1];
      tMin = Math.max(tMin, tz1);
      tMax = Math.min(tMax, tz2);
      if (tMin > tMax) return false;
    }

    return tMax >= 0 && tMin <= 1;
  }

  // Hindari dermaga (|x| < 4.4 && z > -50) dengan waypoint belok aman di utara dermaga bila jalur lurus memotongnya
  function planPierSafeWaypoint(shipX, shipZ, targetX, targetZ, bounds) {
    const inPierZone = shipX > PIER_OBSTACLE.xMin && shipX < PIER_OBSTACLE.xMax && shipZ > PIER_OBSTACLE.zMin;
    const crossesPier = segmentIntersectsBox(shipX, shipZ, targetX, targetZ, PIER_OBSTACLE);
    if (!inPierZone && !crossesPier) {
      return { x: targetX, z: targetZ, detouringPier: false };
    }
    const sideX = shipX < 0 ? PIER_OBSTACLE.xMin - 4 : PIER_OBSTACLE.xMax + 4;
    const safeClearZ = Math.max(bounds.safeZ0, PIER_OBSTACLE.clearZ);
    // Jika masih di sisi kiri/kanan dermaga (z > zMin), keluar dulu ke utara dermaga di sisi yang sama
    if (shipZ > PIER_OBSTACLE.zMin + 2) {
      return {
        x: Math.max(bounds.safeX0, Math.min(bounds.safeX1, sideX)),
        z: safeClearZ,
        detouringPier: true
      };
    }
    return {
      x: Math.max(bounds.safeX0, Math.min(bounds.safeX1, targetX < 0 ? PIER_OBSTACLE.xMin - 4 : PIER_OBSTACLE.xMax + 4)),
      z: safeClearZ,
      detouringPier: true
    };
  }

  // Prediksi jalur ke depan berdasarkan kecepatan aktual (laju) & haluan (h) untuk mendeteksi lintasan keluar batas lebih awal
  function predictPathOutOfBounds(shipX, shipZ, shipH, shipLaju, bounds) {
    const speed = Math.max(0, Number(shipLaju) || 0);
    const lookaheadSec = Math.max(1.2, Math.min(3.0, 1.0 + speed * 0.22));
    const projSpeed = Math.max(speed, 1.4);
    const vx = Math.sin(shipH) * projSpeed;
    const vz = Math.cos(shipH) * projSpeed;

    let willExit = false;
    let exitWall = "";
    let timeToExit = Infinity;
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      const t = (lookaheadSec * s) / steps;
      const px = shipX + vx * t;
      const pz = shipZ + vz * t;
      if (px < bounds.safeX0) { willExit = true; exitWall = "west"; timeToExit = t; break; }
      if (px > bounds.safeX1) { willExit = true; exitWall = "east"; timeToExit = t; break; }
      if (pz < bounds.safeZ0) { willExit = true; exitWall = "north"; timeToExit = t; break; }
      if (pz > bounds.safeZ1) { willExit = true; exitWall = "south"; timeToExit = t; break; }
    }
    return { willExit, exitWall, timeToExit, lookaheadSec };
  }

  function calcDepth(x, z) {
    const n = Math.min(1, Math.max(0, (-z - 10) / 630));
    return Math.max(
      1.5,
      2 + n * n * 18 + 20 * n +
        Math.sin(0.021 * x + 1.3) * Math.cos(0.017 * z) * 3 * n +
        Math.max(0, -640 - z) * 0.05
    );
  }

  function findSafeWaypointForDepth(target, shipX, lepasM = pancingProfile.lepasM || 0) {
    const b = getBoatSafeBounds(lepasM);
    const desiredDepth = target.optimalDepth || target.minDepth || 12;
    const safeX = Math.max(b.safeX0 + 12, Math.min(b.safeX1 - 12, Number.isFinite(shipX) ? shipX : 0));
    let bestZ = b.safeZ0;
    let bestErr = Infinity;
    for (let z = b.safeZ1; z >= b.safeZ0; z -= 5) {
      const d = calcDepth(safeX, z);
      const inRange =
        d >= (target.minDepth || 0) &&
        (target.maxDepth == null || d <= target.maxDepth);
      const err = Math.abs(d - desiredDepth) + (inRange ? 0 : 100);
      if (err < bestErr) {
        bestErr = err;
        bestZ = z;
      }
    }
    const depth = calcDepth(safeX, bestZ);
    return {
      id: "synthetic-depth-waypoint",
      x: safeX,
      z: bestZ,
      r: 20,
      kaya: 0.45,
      depth,
      isRamai: false,
      isFiveBar: false,
      meetsDepth: depth >= (target.minDepth || 0) && (target.maxDepth == null || depth <= target.maxDepth),
      isSyntheticDepthPoint: true
    };
  }

  // Hitung daftar seluruh spot Ramai yang bisa dijangkau kapal saat ini, urut dari terdalam ke terdangkal
  function getReachableRamaiSpots(spots, lepasM = pancingProfile.lepasM || 0) {
    if (!Array.isArray(spots) || spots.length === 0) return [];
    const bounds = getBoatSafeBounds(lepasM);
    const reachable = spots.filter(
      (s) =>
        s &&
        typeof s.x === "number" &&
        typeof s.z === "number" &&
        s.z >= bounds.z0 &&
        s.z <= bounds.z1 &&
        s.x >= bounds.x0 &&
        s.x <= bounds.x1
    );

    const list = reachable
      .map((s) => {
        const depth = calcDepth(s.x, s.z);
        let rame = 0.35 * (0.7 + 0.6 * Math.min(1, depth / 30));
        for (const o of spots) {
          if (!o || typeof o.x !== "number" || typeof o.z !== "number") continue;
          const r = o.r || 30;
          const d = Math.hypot(o.x - s.x, o.z - s.z) / r;
          if (d >= 1) continue;
          rame += (o.kaya || 0) * (1 - d * d);
        }
        rame = Math.min(1, rame);
        const kaya = s.kaya || 0;
        const isRamai = kaya >= RAMAI_MIN_KAYA || rame >= 0.65;
        const isFiveBar = kaya >= FIVE_BAR_MIN_KAYA || rame >= 0.85;
        const bars = isFiveBar ? 5 : Math.max(1, Math.min(5, Math.round(rame * 5)));
        return {
          ...s,
          depth,
          depthM: Math.round(depth),
          kaya,
          rame,
          bars,
          isRamai,
          isFiveBar
        };
      })
      .filter((s) => s.isRamai);

    list.sort((a, b) => (b.depth - a.depth) || (b.rame - a.rame));
    return list;
  }

  let lastRamaiSpotsSig = "";

  function renderSonarRamaiSpots() {
    const el = document.getElementById("ks-mancing-ramai-spots");
    if (!el) return;

    const spots = cachedTitik.length > 0 ? cachedTitik : liveShipData.titik;
    if (!pancingProfile.loaded && (!spots || spots.length === 0)) {
      el.innerHTML = `<span style="color: #9ca3af;">Ramai: Memuat peta...</span>`;
      lastRamaiSpotsSig = "";
      return;
    }

    const ramaiSpots = getReachableRamaiSpots(spots, pancingProfile.lepasM || 0);
    // Tampilkan hanya spot dalam ≥25m (maks 4 teratas) agar rapi 1 baris; bila rotasi ini tidak punya ≥25m, tampilkan maks 3 terdalam
    const deepSpots = ramaiSpots.filter((s) => s.depthM >= 25);
    const displaySpots = (deepSpots.length > 0 ? deepSpots : ramaiSpots).slice(0, deepSpots.length > 0 ? 4 : 3);
    const sig = displaySpots.map((s) => `${s.depthM}:${s.bars}:${Math.round(s.kaya * 100)}`).join("|") + `@${pancingProfile.lepasM || 0}`;
    if (sig === lastRamaiSpotsSig && el.dataset?.ksRendered === "1") return;
    lastRamaiSpotsSig = sig;
    if (el.dataset) el.dataset.ksRendered = "1";

    if (displaySpots.length === 0) {
      el.innerHTML = `<span style="color: #9ca3af;">Ramai: <b style="color: #fbbf24;">Tidak ada di jangkauan kapal</b></span>`;
      return;
    }

    const chipsHtml = displaySpots.map((s) => {
      const isDeep30 = s.depthM >= 30;
      const isDeep25 = s.depthM >= 25;
      const distTxt = liveShipData.synced
        ? ` · jarak ${Math.round(Math.hypot(s.x - liveShipData.x, s.z - liveShipData.z))}m`
        : "";
      const tierTxt = isDeep30 ? "≥30m (Kuwe GT)" : isDeep25 ? "25–29m (Barakuda)" : "<25m";
      const tip = `${s.depthM}m · ${s.bars}/5 bar · ${tierTxt} (${Math.round(s.kaya * 100)}% kaya)${distTxt}`;
      const bg = isDeep30
        ? "rgba(74, 222, 128, 0.16)"
        : isDeep25
        ? "rgba(45, 212, 191, 0.15)"
        : "rgba(255, 255, 255, 0.06)";
      const border = isDeep30
        ? "rgba(74, 222, 128, 0.42)"
        : isDeep25
        ? "rgba(45, 212, 191, 0.38)"
        : "rgba(255, 255, 255, 0.14)";
      const color = isDeep30
        ? "#86efac"
        : isDeep25
        ? "#5eead4"
        : "#d1d5db";
      return `<span title="${escapeHtml(tip)}" style="display:inline-flex;align-items:center;padding:1px 6px;border-radius:5px;background:${bg};border:1px solid ${border};color:${color};font-size:9.5px;font-weight:700;line-height:1.35;white-space:nowrap;">${s.depthM}m · ${s.bars}/5</span>`;
    }).join("");

    el.innerHTML =
      `<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;" title="Hijau: ≥30m (Kuwe GT) · Teal: 25–29m (Barakuda) · Abu: <25m">` +
        `<span style="color:#9ca3af;font-size:9.5px;font-weight:700;flex-shrink:0;">Ramai</span>` +
        `<div style="display:flex;flex-wrap:wrap;gap:4px;flex:1;min-width:0;">${chipsHtml}</div>` +
      `</div>`;
  }

  // Hitung kepadatan (rame) & kedalaman persis seperti rumus game (1218nyygvbivb.js module 816407)
  function calcSpotRameAt(px, pz, spots) {
    const depth = calcDepth(px, pz);
    let rame = 0.35 * (0.7 + 0.6 * Math.min(1, depth / 30));
    if (Array.isArray(spots)) {
      for (const o of spots) {
        if (!o || typeof o.x !== "number" || typeof o.z !== "number") continue;
        const r = o.r || 30;
        const ratio = Math.hypot(o.x - px, o.z - pz) / r;
        if (ratio >= 1) continue;
        rame += (o.kaya || 0) * (1 - ratio * ratio);
      }
    }
    return { depth, rame: Math.min(1, rame) };
  }

  // ---- Saring kru sendiri dari daftar "perahu lain" (anti-dempet) ----
  // 1) nama cocok dengan kru sekapal (/api/pancing/kru), 2) perahu yang "ikut terbawa": tetap < COMPANION_NEAR_M
  // dari kita sementara kapal kita sudah melaju >= COMPANION_TRAVEL_M (penumpang yang tampil sebagai perahu biasa).
  const COMPANION_NEAR_M = 12;
  const COMPANION_TRAVEL_M = 25;
  const COMPANION_HOLD_MS = 60000;
  const companionTrack = new Map(); // id -> { startX, startZ, startAt, companionUntil }

  function updateCompanionTrack(others, shipX, shipZ, now, track = companionTrack) {
    const seen = new Set();
    for (const o of Array.isArray(others) ? others : []) {
      if (!o || !o.id) continue;
      seen.add(o.id);
      const near = Math.hypot(o.x - shipX, o.z - shipZ) < COMPANION_NEAR_M;
      let rec = track.get(o.id);
      if (!near) {
        if (rec) { rec.startAt = 0; }
        continue;
      }
      if (!rec) { rec = { startX: shipX, startZ: shipZ, startAt: now, companionUntil: 0 }; track.set(o.id, rec); }
      if (!rec.startAt) { rec.startX = shipX; rec.startZ = shipZ; rec.startAt = now; }
      if (Math.hypot(shipX - rec.startX, shipZ - rec.startZ) >= COMPANION_TRAVEL_M) {
        rec.companionUntil = now + COMPANION_HOLD_MS;
        rec.startX = shipX; rec.startZ = shipZ; rec.startAt = now;
      }
    }
    for (const id of [...track.keys()]) if (!seen.has(id)) track.delete(id);
    return track;
  }

  function filterCrewFromOthers(others, crewNames = [], track = companionTrack, now = performance.now()) {
    const names = new Set((crewNames || []).map(n => String(n || "").trim().toLowerCase()).filter(Boolean));
    return (Array.isArray(others) ? others : []).filter(o => {
      if (!o) return false;
      if (o.nama && names.has(String(o.nama).trim().toLowerCase())) return false;
      const rec = o.id ? track.get(o.id) : null;
      if (rec && rec.companionUntil > now) return false;
      return true;
    });
  }

  function getForeignOtherBoats() {
    return filterCrewFromOthers(liveShipData.others || [], getBoatmateNames(crewState.kru), companionTrack, performance.now());
  }

  function getNearestOtherBoatDist(px, pz, others = liveShipData.others) {
    if (!Array.isArray(others) || others.length === 0) return Infinity;
    let best = Infinity;
    for (const o of others) {
      if (!o || typeof o.x !== "number" || typeof o.z !== "number") continue;
      const d = Math.hypot(o.x - px, o.z - pz);
      if (d < best) best = d;
    }
    return best;
  }

  let spotOffsetLock = null; // { key, x, z, pickedAt }
  let lastPlayerNudgeAt = 0;
  const PLAYER_CROWD_DIST = 9;     // Jarak < 9m dianggap terlalu dempet dengan pemain lain
  const PLAYER_SAFE_DIST = 15;     // Target jarak aman dari pemain lain saat geser posisi
  const PLAYER_NUDGE_COOLDOWN_MS = 15000;

  function getSpotLockKey(spot) {
    if (!spot) return "";
    return spot.id !== undefined ? String(spot.id) : `${Math.round(spot.x)}:${Math.round(spot.z)}`;
  }

  // Pilih titik posisi agak acak di dalam zona spot yang tetap mempertahankan tier kedalaman & kepadatan (5/5 Ramai),
  // sekaligus menjauh sedikit dari posisi perahu pemain lain bila ada yang berdekatan.
  function pickOffsetPointInSpot(spot, spots, otherBoats, target, bounds, { forceRepick = false, rng = Math.random } = {}) {
    if (!spot) return null;
    const key = getSpotLockKey(spot);
    const others = Array.isArray(otherBoats) ? otherBoats : [];

    if (!forceRepick && spotOffsetLock && spotOffsetLock.key === key) {
      const lockedDist = getNearestOtherBoatDist(spotOffsetLock.x, spotOffsetLock.z, others);
      if (lockedDist >= PLAYER_CROWD_DIST) {
        return { x: spotOffsetLock.x, z: spotOffsetLock.z, movedForPlayer: false };
      }
    }

    const basePt = clampPointToSafeBounds(spot.x, spot.z, pancingProfile.lepasM || 0);
    if (spot.isSyntheticDepthPoint) {
      const jitterX = (rng() - 0.5) * 40;
      const jitterZ = (rng() - 0.5) * 16;
      const pt = clampPointToSafeBounds(basePt.x + jitterX, basePt.z + jitterZ, pancingProfile.lepasM || 0);
      spotOffsetLock = { key, x: pt.x, z: pt.z, pickedAt: performance.now() };
      return { x: pt.x, z: pt.z, movedForPlayer: false };
    }

    const centerEval = calcSpotRameAt(basePt.x, basePt.z, spots);
    const radius = Math.max(12, spot.r || 30);
    const wantsDeep30 = target && target.maxDepth == null && centerEval.depth >= 30;
    const reqMinDepth = wantsDeep30 ? Math.max(30, target?.minDepth || 0) : (target?.minDepth || 0);
    const effectiveMinDepth = wantsDeep30
      ? Math.max(reqMinDepth, centerEval.depth - 1.5)
      : reqMinDepth;
    const reqMaxDepth = target?.maxDepth ?? null;
    // Pertahankan 5/5 Ramai bila pusat spot 5/5, atau tetap Ramai
    const minRame = centerEval.rame >= 0.85
      ? Math.min(0.85, centerEval.rame - 0.03)
      : Math.max(0.65, centerEval.rame - 0.05);

    const candidates = [{ x: basePt.x, z: basePt.z, rame: centerEval.rame, depth: centerEval.depth }];
    const sampleCount = 20;
    for (let i = 0; i < sampleCount; i++) {
      const angle = (i / sampleCount) * Math.PI * 2 + rng() * 0.35;
      const frac = 0.16 + rng() * 0.46; // 16%–62% dari radius spot
      const rawX = spot.x + Math.cos(angle) * radius * frac;
      const rawZ = spot.z + Math.sin(angle) * radius * frac;
      const pt = clampPointToSafeBounds(rawX, rawZ, pancingProfile.lepasM || 0);
      if (pt.x < bounds.safeX0 || pt.x > bounds.safeX1 || pt.z < bounds.safeZ0 || pt.z > bounds.safeZ1) continue;
      const ev = calcSpotRameAt(pt.x, pt.z, spots);
      if (ev.depth < effectiveMinDepth) continue;
      if (reqMaxDepth != null && ev.depth > reqMaxDepth) continue;
      if (ev.rame < minRame) continue;
      candidates.push({ x: pt.x, z: pt.z, rame: ev.rame, depth: ev.depth });
    }

    let best = candidates[0];
    let bestScore = -Infinity;
    for (const c of candidates) {
      const playerDist = getNearestOtherBoatDist(c.x, c.z, others);
      const crowdPenalty = playerDist < PLAYER_CROWD_DIST ? -500 : (playerDist < PLAYER_SAFE_DIST ? -120 : 0);
      const spacingBonus = Math.min(28, Number.isFinite(playerDist) ? playerDist : 28) * 6;
      const rameBonus = c.rame * 120;
      const randomJitter = rng() * 34; // Variasi posisi natural di dalam tier yang sama
      const score = crowdPenalty + spacingBonus + rameBonus + randomJitter;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }

    const movedForPlayer = forceRepick && others.length > 0;
    spotOffsetLock = { key, x: best.x, z: best.z, pickedAt: performance.now() };
    return { x: best.x, z: best.z, movedForPlayer };
  }

  // Batas resmi game untuk status "Ramai": rame >= 0.45 (5 bar penuh sekitar >= 0.78)
  const RAMAI_MIN_KAYA = 0.45;
  const FIVE_BAR_MIN_KAYA = 0.78;

  function rankFishingAreas(spots, shipX, shipZ, target = null) {
    if (!spots || spots.length === 0) return [];

    const activeTarget = target || getTargetDepth();
    const minDepth = activeTarget.minDepth || 0;
    const maxDepth = activeTarget.maxDepth ?? null;
    const bounds = getBoatSafeBounds(pancingProfile.lepasM || 0);
    const reachableSpots = spots.filter(
      s => s.z >= bounds.z0 && s.z <= bounds.z1 && s.x >= bounds.x0 && s.x <= bounds.x1
    );
    const pool = reachableSpots.length > 0 ? reachableSpots : [];
    if (pool.length === 0) return [];

    const ranked = pool.map(s => {
      const ev = calcSpotRameAt(s.x, s.z, spots);
      const d = ev.depth;
      const rame = ev.rame;
      const kaya = s.kaya || 0;
      const dist = Math.hypot(s.x - shipX, s.z - shipZ);
      const meetsDepth = d >= minDepth && (maxDepth === null || d <= maxDepth);
      // Pakai rumus rame resmi game (konsisten dengan Sonar & daftar 🗺️ Ramai):
      // di 30m+, kepadatan dasar sudah 0.455 sehingga kaya 0.40 pun mencapai rame 0.855 (5/5 Ramai)!
      const isRamai = kaya >= RAMAI_MIN_KAYA || rame >= 0.65;
      const isFiveBar = kaya >= FIVE_BAR_MIN_KAYA || rame >= 0.85;
      const bars = isFiveBar ? 5 : Math.max(1, Math.min(5, Math.round(rame * 5)));
      // Untuk target laut dalam (tanpa maxDepth), SELALU prioritaskan spot dalam Ramai (≥30m, atau ≥minDepth profil
      // bila lebih dalam, mis. Laut Lepas ≥50m) agar spot 5/5 di 35–45m tidak mengalahkan spot 5/5 di zona marlin.
      const isDeep30 = maxDepth === null && d >= Math.max(30, minDepth);
      const tier = (isDeep30 && isFiveBar)
        ? 6
        : (isDeep30 && isRamai)
        ? 5
        : (meetsDepth && isFiveBar)
        ? 4
        : (meetsDepth && isRamai)
        ? 3
        : meetsDepth
        ? 2
        : isRamai
        ? 1
        : 0;
      // Untuk target laut dalam (maxDepth === null), di dalam tier yang sama selalu pilih spot 5/5 terdalam/terjauh
      // (mis. 39m · 5/5 selalu mengalahkan 30m · 5/5 meski 30m lebih dekat), bukan berhenti di spot ≥30m pertama.
      const depthBonus = maxDepth !== null
        ? Math.max(0, 60 - Math.abs(d - (activeTarget.optimalDepth || 5)) * 8)
        : (d * 100);
      const score = maxDepth !== null
        ? (tier * 100000) + (rame * 450) + (kaya * 200) + depthBonus - (dist * 0.08)
        : (tier * 100000) + depthBonus + (rame * 45) + (kaya * 20) + (Math.max(0, -s.z) * 0.01);
      return { ...s, depth: d, rame, bars, dist, tier, isRamai, isFiveBar, isDeep30, meetsDepth, score };
    });

    ranked.sort((a, b) => b.score - a.score);
    return ranked;
  }

  function findBestCrowdedSpot(spots, shipX, shipZ, target = null) {
    const ranked = rankFishingAreas(spots, shipX, shipZ, target);
    if (ranked.length === 0) return null;

    // Spot Lock (Hysteresis): pertahankan spot target yang sedang dituju agar kapal tidak zig-zag
    if (isNavigating && currentTargetSpot) {
      const locked = ranked.find(s =>
        (currentTargetSpot.id !== undefined && s.id === currentTargetSpot.id) ||
        Math.hypot(s.x - currentTargetSpot.x, s.z - currentTargetSpot.z) < 6
      );
      const best = ranked[0];
      if (locked && locked.tier >= best.tier && (best.score - locked.score) < 120) {
        return locked;
      }
    }
    return ranked[0];
  }

  let activeTurnPulseTimer = null;
  let lastRecordedShipH = null;
  let shipHStuckCount = 0;
  let lastCommandedBelok = 0;
  let lastAbsHeadingDiff = null;
  let wrongTurnStreak = 0;
  let navTurnSign = 1;
  let kbGasDown = false;
  let navBestDist = Infinity;
  let navLastProgressTime = 0;

  function releaseKeyboardSteer() {
    if (activeTurnPulseTimer) {
      clearTimeout(activeTurnPulseTimer);
      activeTurnPulseTimer = null;
    }
    if (kbGasDown) {
      kbGasDown = false;
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW", key: "w", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp", key: "ArrowUp", bubbles: true }));
    }
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyA", key: "a", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowLeft", key: "ArrowLeft", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight", key: "ArrowRight", bubbles: true }));
  }

  function steerShip(gas, belok) {
    const g = Math.max(-1, Math.min(1, gas || 0));
    const b = Math.max(-1, Math.min(1, belok || 0));
    lastCommandedBelok = b;

    // 1. Direct analog engine steering via inject.js (halus & presisi tanpa konflik keyboard)
    window.dispatchEvent(new CustomEvent("ks_mancing_steer", {
      detail: { gas: g, belok: b }
    }));

    if (liveShipData.hasSetInput) {
      if (kbGasDown || activeTurnPulseTimer) {
        releaseKeyboardSteer();
      }
      return;
    }

    // 2. Fallback keyboard jika setInput belum tersedia
    if (g > 0.1) {
      if (!kbGasDown) {
        kbGasDown = true;
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW", key: "w", bubbles: true }));
        window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp", key: "ArrowUp", bubbles: true }));
      }
    } else if (kbGasDown) {
      kbGasDown = false;
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyW", key: "w", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowUp", key: "ArrowUp", bubbles: true }));
    }

    if (activeTurnPulseTimer) {
      clearTimeout(activeTurnPulseTimer);
      activeTurnPulseTimer = null;
    }

    if (Math.abs(b) < 0.05) {
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyA", key: "a", bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyD", key: "d", bubbles: true }));
    } else {
      const pulseMs = Math.round(45 + Math.min(1, Math.abs(b)) * 75);
      const activeKey = b > 0 ? { code: "KeyA", key: "a" } : { code: "KeyD", key: "d" };
      const otherKey = b > 0 ? { code: "KeyD", key: "d" } : { code: "KeyA", key: "a" };
      window.dispatchEvent(new KeyboardEvent("keyup", { ...otherKey, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent("keydown", { ...activeKey, bubbles: true }));
      activeTurnPulseTimer = setTimeout(() => {
        window.dispatchEvent(new KeyboardEvent("keyup", { ...activeKey, bubbles: true }));
        window.dispatchEvent(new CustomEvent("ks_mancing_steer", {
          detail: { gas: g, belok: 0 }
        }));
        activeTurnPulseTimer = null;
      }, pulseMs);
    }
  }

  function readBoundaryToastState() {
    const scope = document.querySelector('[data-testid="pancing"]');
    if (!scope) return "";
    const text = (scope.textContent || "").toLowerCase();
    if (text.includes("batas kapalmu")) return "north_ship_limit";
    if (text.includes("batas area mancing") || text.includes("putar balik")) return "area_limit";
    return "";
  }

  function startAutopilotToSpot(spot, shipX, shipZ, shipH, shipLaju = liveShipData.laju || 0) {
    if (!isNavigating) {
      isNavigating = true;
      navStartTime = performance.now();
      navBestDist = Infinity;
      navLastProgressTime = navStartTime;
      lastRecordedShipH = shipH;
      shipHStuckCount = 0;
      lastCommandedBelok = 0;
      lastAbsHeadingDiff = null;
      wrongTurnStreak = 0;
    }
    currentTargetSpot = spot._origSpot || spot;

    const bounds = getBoatSafeBounds(pancingProfile.lepasM || 0);
    const clampedTarget = clampPointToSafeBounds(spot.x, spot.z, pancingProfile.lepasM || 0);
    const pierRoute = planPierSafeWaypoint(shipX, shipZ, clampedTarget.x, clampedTarget.z, bounds);
    const pathPred = predictPathOutOfBounds(shipX, shipZ, shipH, shipLaju, bounds);

    // Active Boundary Guard: cegah perahu menabrak batas x = ±320, z = -14, atau z = -640 - lepasM
    const nearWest = shipX <= bounds.x0 + 18 || pathPred.exitWall === "west";
    const nearEast = shipX >= bounds.x1 - 18 || pathPred.exitWall === "east";
    const nearNorth = shipZ <= bounds.z0 + 18 || pathPred.exitWall === "north";
    const nearSouth = shipZ >= bounds.z1 - 18 || pathPred.exitWall === "south";
    const nearAnyWall = nearWest || nearEast || nearNorth || nearSouth;

    let steerTargetX = pierRoute.x;
    let steerTargetZ = pierRoute.z;
    if (nearWest && steerTargetX < bounds.x0 + 38) steerTargetX = bounds.x0 + 38;
    if (nearEast && steerTargetX > bounds.x1 - 38) steerTargetX = bounds.x1 - 38;
    if (nearNorth && steerTargetZ < bounds.z0 + 38) steerTargetZ = bounds.z0 + 38;
    if (nearSouth && steerTargetZ > bounds.z1 - 38) steerTargetZ = bounds.z1 - 38;

    const dx = steerTargetX - shipX;
    const dz = steerTargetZ - shipZ;
    const dist = Math.hypot(clampedTarget.x - shipX, clampedTarget.z - shipZ);

    const targetHeading = Math.atan2(dx, dz);
    let diff = (targetHeading - shipH + Math.PI) % (2 * Math.PI);
    if (diff < 0) diff += 2 * Math.PI;
    diff -= Math.PI;
    const absDiff = Math.abs(diff);

    // Cek apakah haluan perahu sedang mengarah keluar ke dinding batas terdekat
    const vx = Math.sin(shipH);
    const vz = Math.cos(shipH);
    const headingOutward =
      (nearWest && vx < -0.12) ||
      (nearEast && vx > 0.12) ||
      (nearNorth && vz < -0.12) ||
      (nearSouth && vz > 0.12);
    const touchingWall =
      shipX <= bounds.x0 + 6 ||
      shipX >= bounds.x1 - 6 ||
      shipZ <= bounds.z0 + 6 ||
      shipZ >= bounds.z1 - 6;

    // Di fisika gerakPerahu() game: saat laju < -0.1, arah belok terbalik (* -1).
    // Jangan jalankan auto-flip polaritas saat mundur agar navTurnSign tidak korup.
    const isReversing = shipLaju < -0.1;
    const reverseSteerSign = isReversing ? -1 : 1;

    // Deteksi heading macet HANYA saat kita aktif memerintahkan belok maju/diam (bukan saat melaju lurus atau mundur)
    if (!isReversing && absDiff > 0.04 && (Math.abs(lastCommandedBelok) > 0.15 || shipHStuckCount > 25)) {
      if (lastRecordedShipH !== null && Math.abs(shipH - lastRecordedShipH) < 0.0008) {
        shipHStuckCount++;
      } else {
        shipHStuckCount = 0;
        lastRecordedShipH = shipH;
      }
      // Auto-koreksi arah belok jika sudut malah menjauh secara konsisten (polaritas terbalik)
      if (Math.abs(lastCommandedBelok) > 0.15 && lastAbsHeadingDiff !== null && absDiff > 0.35 && absDiff < 2.6) {
        if (absDiff > lastAbsHeadingDiff + 0.005) {
          wrongTurnStreak++;
          if (wrongTurnStreak >= 8) {
            navTurnSign *= -1;
            wrongTurnStreak = 0;
          }
        } else if (absDiff < lastAbsHeadingDiff - 0.003) {
          wrongTurnStreak = 0;
        }
      }
    } else {
      shipHStuckCount = 0;
      wrongTurnStreak = 0;
      lastRecordedShipH = shipH;
    }
    lastAbsHeadingDiff = absDiff;

    let belok = 0;
    if (liveShipData.synced && shipHStuckCount <= 25) {
      // Kemudi proporsional dengan deadband ketat 0.04 rad (~2.3 derajat) + kompensasi arah saat mundur
      if (absDiff > 0.04) {
        const rawTurn = Math.max(-1, Math.min(1, diff / 0.45));
        belok = rawTurn * navTurnSign * reverseSteerSign;
      }
    }

    // Kontrol kecepatan + pengereman aktif berbasis fisika gerakPerahu():
    // - Rem aktif (gas < 0 saat laju > 0.35) jauh lebih cepat menghentikan laju kapal kencang (-3.2*lajuKali)
    // - Kapal bisa berputar di tempat saat gas = 0 (turn rate 0.21 rad/s) tanpa terbawa arus ke dinding batas
    let gas = 1.0;
    if (headingOutward && touchingWall) {
      gas = shipLaju > 0.25 ? -1.0 : -0.45;
      belok = (diff >= 0 ? 1 : -1) * navTurnSign * reverseSteerSign;
    } else if ((pathPred.willExit && absDiff > 0.35) || (headingOutward && absDiff > 0.55)) {
      gas = shipLaju > 0.4 ? -0.85 : 0;
      belok = (diff >= 0 ? 1 : -1) * navTurnSign * reverseSteerSign;
    } else if (nearAnyWall && absDiff > 1.05) {
      gas = shipLaju > 0.8 ? -0.5 : 0;
    } else if (absDiff > 1.05) {
      gas = shipLaju > 2.2 ? -0.35 : 0.15;
    } else if (absDiff > 0.45) {
      gas = 0.55;
    } else if (dist < 25) {
      gas = Math.max(0.25, Math.min(1, dist / 25));
    }

    steerShip(gas, belok);

    const degOff = Math.round((absDiff * 180) / Math.PI);
    const apLive = formatAutopilotLiveStatus(spot, dist, degOff, {
      detouringPier: pierRoute.detouringPier,
      avoidingWall: pathPred.willExit || (nearAnyWall && headingOutward)
    });
    updateStatusMsg(apLive.title, apLive.detail, "#2dd4bf");
  }

  // ---- Titik jemput Naik bareng (kapten & penumpang berkumpul agar saling terlihat di realtime) ----
  let pickupArrived = false;
  // Host yang sedang menjemput & sudah dekat: tamu cukup diam di tempat (Host yang datang ke posisinya)
  const GUEST_WAIT_FOR_HOST_M = 400;
  function guestShouldWaitForHost() {
    const lob = lobbyState.active && lobbyState.role === "guest" ? lobbyState.lobby : null;
    if (!lob || lob.status !== "jemput" || !lob.spot || !liveShipData.synced) return false;
    return Math.hypot(lob.spot.x - liveShipData.x, lob.spot.z - liveShipData.z) <= GUEST_WAIT_FOR_HOST_M;
  }

  // Target jemput Host: posisi tamu terdekat yang dilaporkan ke lobby (dijepit ke perairan aman, menjauhi dermaga);
  // tanpa posisi tamu -> titik jemput tetap.
  function getHostPickupTarget(guests) {
    let best = null;
    for (const m of guests) {
      const pos = m?.pos;
      if (!pos || typeof pos.x !== "number" || typeof pos.z !== "number") continue;
      const d = Math.hypot(pos.x - liveShipData.x, pos.z - liveShipData.z);
      if (!best || d < best.d) best = { d, x: pos.x, z: pos.z, name: m.name };
    }
    if (!best) return { ...PICKUP_POINT, name: null };
    const b = getBoatSafeBounds(pancingProfile.lepasM || 0);
    let x = Math.max(b.safeX0, Math.min(b.safeX1, best.x));
    let z = Math.max(b.safeZ0, Math.min(b.safeZ1, best.z));
    if (x > PIER_OBSTACLE.xMin && x < PIER_OBSTACLE.xMax && z > PIER_OBSTACLE.zMin) z = PIER_OBSTACLE.clearZ;
    return { x, z, name: best.name };
  }

  function sailToPickup(detail, target = PICKUP_POINT) {
    if (!liveShipData.synced) return "nodata";
    const d = Math.hypot(target.x - liveShipData.x, target.z - liveShipData.z);
    if (d <= PICKUP_ARRIVE_M || (pickupArrived && d <= PICKUP_ARRIVE_M * 2)) {
      pickupArrived = true;
      stopAutopilot();
      return "arrived";
    }
    pickupArrived = false;
    startAutopilotToSpot(
      { id: "titik-jemput", x: target.x, z: target.z, r: PICKUP_ARRIVE_M, kaya: 0, isRamai: false, depth: 0 },
      liveShipData.x, liveShipData.z, liveShipData.h, liveShipData.laju || 0
    );
    updateStatusMsg(`🚏 Menuju Titik Jemput · ${Math.round(d)}m`, detail, "#38bdf8");
    return "sailing";
  }

  const pilotPickup = { arrivedAt: 0, cooldownUntil: 0, logged: false, timedOutNames: new Set() };
  function pilotPickupStep() {
    const active = pilotPickupStepInner();
    hostPickupActive = active;
    return active;
  }
  function pilotPickupStepInner() {
    if (mancingConfig.crewMode !== "pilot" || !mancingConfig.autoNavigasi) return false;
    // Cek tamu dari Host Lobby yang sudah di-ACC di extension tapi belum naik ke kapal: kembali ke titik penjemputan!
    const lowerName = v => String(v || "").trim().toLowerCase();
    const penumpangKapal = new Set((crewState.kru?.penumpang || []).map(p => lowerName(p?.nama)));
    const terkirimKapal = new Set((crewState.kru?.terkirim || []).map(p => lowerName(p?.nama)));
    const kursiKapal = Number(crewState.kru?.kursi) || 0;
    const kapalPenuhInGame = kursiKapal > 0 && penumpangKapal.size >= kursiKapal;
    const pendingLobbyGuests = (lobbyState.active && lobbyState.role === "host" && Array.isArray(lobbyState.lobby?.members))
      ? lobbyState.lobby.members.filter(m => {
          if (!m.accepted || m.aboard) return false;
          const key = lowerName(m.name);
          if (penumpangKapal.has(key)) return false; // sudah naik in-game, status lobby belum sinkron
          // Kursi in-game sudah habis: tamu tanpa ajakan terkirim tidak mungkin naik, jangan ditunggu
          if (kapalPenuhInGame && !terkirimKapal.has(key)) return false;
          return true;
        })
      : [];
    if (pendingLobbyGuests.length === 0) {
      pilotPickup.arrivedAt = 0;
      pilotPickup.logged = false;
      pilotPickup.cooldownUntil = 0;
      pilotPickup.timedOutNames.clear();
      pickupArrived = false;
      return false;
    }
    const nowP = performance.now();
    const pendingKeys = pendingLobbyGuests.map(m => lowerName(m.name));
    // Ajakan in-game sudah terkirim ke tamu lobby & belum dijawab: tahan posisi (jangan berangkat ke spot ramai)
    const awaitingInGame = pendingLobbyGuests.filter(m => terkirimKapal.has(lowerName(m.name)));
    if (awaitingInGame.length) {
      stopAutopilot();
      pilotPickup.arrivedAt = 0;
      updateStatusMsg(
        `📨 Menunggu ACC In-Game · ${awaitingInGame.map(m => m.name).join(", ")}`,
        "Ajakan naik sudah terkirim · tahan posisi sampai tamu naik atau ajakan kedaluwarsa",
        "#38bdf8"
      );
      return true;
    }
    // Tamu baru di-ACC setelah jemputan sebelumnya timeout: cooldown lama tidak berlaku untuknya
    if (pilotPickup.cooldownUntil && pendingKeys.some(k => !pilotPickup.timedOutNames.has(k))) {
      pilotPickup.cooldownUntil = 0;
      pilotPickup.timedOutNames.clear();
      pilotPickup.arrivedAt = 0;
      pilotPickup.logged = false;
    }
    if (nowP < pilotPickup.cooldownUntil) return false;
    const visibleNow = getVisibleBoatNames(liveShipData.others, liveShipData.x, liveShipData.z);
    const names = pendingLobbyGuests.map(m => m.name).join(", ");
    if (!pilotPickup.logged) {
      pilotPickup.logged = true;
      extKruLogPush("jemput-mulai", { kru: names });
    }
    const nearLobbyGuests = pendingLobbyGuests.filter(m => visibleNow.has(String(m.name || "").trim().toLowerCase()));
    let res = "arrived";
    if (nearLobbyGuests.length) {
      // Kru terlihat di dekat: diam di sini & kirim ajakan in-game (tidak perlu ke titik jemput)
      stopAutopilot();
      autoInviteLobbyGuests(lobbyState.lobby);
    } else {
      const target = getHostPickupTarget(pendingLobbyGuests);
      res = sailToPickup(
        target.name
          ? `Menuju posisi ${target.name} (kapal harus saling terlihat agar bisa diajak in-game)`
          : `Menjemput kru lobby ${names} di titik jemput (posisi tamu belum diketahui)`,
        target
      );
    }
    if (res === "arrived") {
      if (!pilotPickup.arrivedAt) pilotPickup.arrivedAt = nowP;
      const left = Math.max(0, Math.ceil((PICKUP_WAIT_MS - (nowP - pilotPickup.arrivedAt)) / 1000));
      if (nowP - pilotPickup.arrivedAt > PICKUP_WAIT_MS) {
        extKruLogPush("jemput-timeout", { kru: names });
        pilotPickup.cooldownUntil = nowP + PICKUP_RETRY_MS;
        pilotPickup.timedOutNames = new Set(pendingKeys);
        pilotPickup.arrivedAt = 0;
        pilotPickup.logged = false;
        pickupArrived = false;
        return false;
      }
      updateStatusMsg(
        nearLobbyGuests.length ? `📨 Mengajak Kru · ${nearLobbyGuests.map(m => m.name).join(", ")}` : "🚏 Menunggu Kru di Titik Jemput",
        nearLobbyGuests.length ? `Kru terlihat dekat · menunggu naik in-game (${left}s)` : `${names} belum terlihat · tunggu ${left}s lalu lanjut mancing`,
        "#38bdf8"
      );
    }
    return true;
  }

  function stopAutopilot(reasonMsg) {
    if (isNavigating) {
      isNavigating = false;
      currentTargetSpot = null;
      shipHStuckCount = 0;
      lastCommandedBelok = 0;
      lastAbsHeadingDiff = null;
      wrongTurnStreak = 0;
      releaseKeyboardSteer();
      steerShip(0, 0);
      if (reasonMsg) {
        updateStatusMsg("🎯 Tiba di Spot Ramai!", reasonMsg, "#22c55e");
      }
    }
  }

  // 1. Ganti Umpan Milik Sendiri & (Opt-in) Auto Beli Umpan saat habis
  function scheduleBaitShopAction({ preferredBaitId = null, allowBuy = false } = {}) {
    if (autoUmpanPending) return;
    autoUmpanPending = true;

    updateStatusMsg(
      allowBuy ? "🛒 Cek / Beli Umpan..." : "🪱 Ganti Umpan...",
      allowBuy ? "Membuka toko umpan..." : "Membuka daftar umpan milikmu...",
      "#38bdf8"
    );

    function proceedInShop(sheetToko) {
      function readShopBaitStok(id) {
        const shortId = id.replace("umpan-", "");
        const btnPilih = sheetToko.querySelector(`[data-testid="pancing-pilih-${id}"], [data-testid="pancing-pilih-${shortId}"]`);
        const txt = (btnPilih?.textContent || "").toLowerCase();
        const m = txt.match(/punya\s*(\d+)/i);
        const apiStok = pancingProfile.umpanList?.find(u => u.id === id)?.stok ?? 0;
        const stok = m ? parseInt(m[1], 10) : apiStok;
        return { btnPilih, stok, shortId };
      }

      function equipExistingBait(btnPilih, label) {
        updateStatusMsg("🪱 Pakai Umpan Tersedia!", `Memasang ${label} tanpa beli baru...`, "#22c55e");
        naturalClick(btnPilih);
        setTimeout(() => {
          const btnTutup = sheetToko.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          setTimeout(() => {
            autoUmpanPending = false;
            fetchPancingData(true);
            updateMancingUI();
          }, getActionDelay(0));
        }, getActionDelay(0));
      }

      const isTernakMode = mancingConfig.strategiUmpan === "ternak-ikan";
      const isJustGoMode = mancingConfig.strategiUmpan === "just-go";
      const isLautLepasMode = usesIkanCumiBait();
      const labelMap = {
        "umpan-ikan": "Ikan Kecil Hidup",
        "umpan-cacing": "Cacing Laut",
        "umpan-cumi": "Potongan Cumi",
        "umpan-udang": "Udang Hidup"
      };

      // Prioritaskan umpan terpilih yang sudah dimiliki sebelum membeli baru
      const selectedBait = preferredBaitId || getActiveSelectedBait();
      const defaultOwnedOrder = isJustGoMode
        ? [selectedBait]
        : isLautLepasMode
        ? ["umpan-ikan", "umpan-cumi"]
        : isTernakMode
        ? (allowBuy || mancingConfig.ternakMode === "agresif" ? ["umpan-cacing"] : ["umpan-ikan", "umpan-cacing"])
        : [selectedBait];
      const checkOrder = [
        ...(preferredBaitId ? [preferredBaitId] : []),
        ...defaultOwnedOrder
      ].filter((v, idx, arr) => v && arr.indexOf(v) === idx);

      for (const baitId of checkOrder) {
        const info = readShopBaitStok(baitId);
        if (info.btnPilih && !info.btnPilih.disabled && info.stok > 0) {
          equipExistingBait(info.btnPilih, `${labelMap[baitId] || baitId} (${info.stok})`);
          return;
        }
      }

      // Jika auto-beli dimatikan -> tutup toko & berhenti aman (TIDAK pernah membeli)
      if (!allowBuy || !mancingConfig.autoUmpan) {
        setTimeout(() => {
          const btnTutup = sheetToko.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          setTimeout(() => {
            autoUmpanPending = false;
            toggleAutoMancing(false, {
              title: "⚠️ Umpan Habis!",
              detail: `Stok ${labelMap[selectedBait] || "umpan"} habis & Auto Umpan mati. Aktifkan Auto Umpan atau beli manual di toko.`,
              color: "#f59e0b"
            });
          }, getActionDelay(0));
        }, getActionDelay(0));
        return;
      }

      // Umpan ikan tidak tersedia dibeli di toko (hanya dari hasil ternak)
      const targetPref = isTernakMode ? "umpan-cacing" : isLautLepasMode ? "umpan-cumi" : selectedBait;
      if (targetPref === "umpan-ikan") {
        setTimeout(() => {
          const btnTutup = sheetToko.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          setTimeout(() => {
            autoUmpanPending = false;
            toggleAutoMancing(false, {
              title: "⚠️ Stok Umpan Ikan Habis!",
              detail: "Ikan Kecil Hidup tidak bisa dibeli di toko. Pilih Cacing/Udang/Cumi di Gas Aja atau gunakan template Ternak.",
              color: "#f59e0b"
            });
          }, getActionDelay(0));
        }, getActionDelay(0));
        return;
      }

      // Step 2 (Opt-in Auto Beli Umpan): Pilih paket jumlah (5 jika sisa slot <= 5 atau saldo < 5, selain itu 10)
      setTimeout(() => {
        const qtyButtons = Array.from(sheetToko.querySelectorAll('button[role="radio"]'));
        const btn10 = qtyButtons.find(b => b.textContent.trim() === "10");
        const btn5 = qtyButtons.find(b => b.textContent.trim() === "5");
        const sisaJual = pancingProfile.loaded ? Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni) : 30;
        const sisaSlot = pancingProfile.loaded
          ? sisaJual + Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan)
          : 50;
        const remainingTargetSlots = mancingConfig.stopRule === "sell-full" ? sisaJual : sisaSlot;
        const lowCoinPack5 = pancingProfile.loaded && pancingProfile.saldoKoin < 5.0;
        const preferPack5 = (mancingConfig.stopRule !== "bait-empty" && remainingTargetSlots > 0 && remainingTargetSlots <= 5) || lowCoinPack5;
        if (preferPack5 && btn5) naturalClick(btn5);
        else if (btn10) naturalClick(btn10);
        else if (btn5) naturalClick(btn5);

        // Step 3: Klik tombol beli umpan yang dipilih (kecuali Ternak selalu beli Cacing Laut)
        setTimeout(() => {
          const btnBeliCumi = sheetToko.querySelector('[data-testid="pancing-beli-cumi"], [data-testid="pancing-beli-umpan-cumi"]');
          const btnBeliUdang = sheetToko.querySelector('[data-testid="pancing-beli-udang"], [data-testid="pancing-beli-umpan-udang"]');
          const btnBeliCacing = sheetToko.querySelector('[data-testid="pancing-beli-cacing"], [data-testid="pancing-beli-umpan-cacing"]');

          let targetBeli = null;
          let namaUmpan = labelMap[targetPref] || "Umpan";
          let targetPilihId = targetPref.replace("umpan-", "");

          if (targetPref === "umpan-cacing" && btnBeliCacing && !btnBeliCacing.disabled) {
            targetBeli = btnBeliCacing;
            namaUmpan = isTernakMode ? "Cacing Laut (Ternak Umpan Ikan)" : "Cacing Laut";
            targetPilihId = "cacing";
          } else if (targetPref === "umpan-udang" && btnBeliUdang && !btnBeliUdang.disabled) {
            targetBeli = btnBeliUdang;
            namaUmpan = "Udang Hidup";
            targetPilihId = "udang";
          } else if (targetPref === "umpan-cumi" && btnBeliCumi && !btnBeliCumi.disabled) {
            targetBeli = btnBeliCumi;
            namaUmpan = "Potongan Cumi";
            targetPilihId = "cumi";
          }

          if (targetBeli) {
            updateStatusMsg("🛒 Beli Umpan...", `Membeli ${namaUmpan}...`, "#22c55e");
            naturalClick(targetBeli);
            mancingStats.umpanDibeli += preferPack5 ? 5 : 10;

            // Step 4: Klik tombol pakai/pilih umpan tersebut
            setTimeout(() => {
              const btnPilih = sheetToko.querySelector(`[data-testid="pancing-pilih-${targetPilihId}"], [data-testid="pancing-pilih-umpan-${targetPilihId}"]`);
              if (btnPilih) naturalClick(btnPilih);
              updateStatusMsg("✅ Umpan Terpasang!", `${namaUmpan} siap digunakan`, "#22c55e");

              // Step 5: Tutup sheet toko umpan
              setTimeout(() => {
                const btnTutup = sheetToko.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
                if (btnTutup) naturalClick(btnTutup);

                // Step 6: Jeda alami setelah sheet tertutup sebelum lempar kail
                setTimeout(() => {
                  autoUmpanPending = false;
                  fetchPancingData(true);
                  updateMancingUI();
                }, getActionDelay(0));
              }, getActionDelay(0));
            }, getActionDelay(0));
          } else {
            // Saldo koin tidak cukup untuk beli umpan
            setTimeout(() => {
              const btnTutup = sheetToko.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
              if (btnTutup) naturalClick(btnTutup);
              setTimeout(() => {
                autoUmpanPending = false;
                toggleAutoMancing(false, {
                  title: "⚠️ Saldo Koin Kurang!",
                  detail: "Tidak cukup koin untuk beli umpan otomatis.",
                  color: "#ef4444"
                });
              }, getActionDelay(0));
            }, getActionDelay(0));
          }
        }, getActionDelay(0));
      }, getActionDelay(0));
    }

    // Step 1: Jika toko sudah terbuka, langsung proses. Jika belum, klik tombol buka toko.
    const existingSheet = document.querySelector('[data-testid="pancing-toko"]');
    if (existingSheet) {
      proceedInShop(existingSheet);
      return;
    }

    const btnBukaToko = document.querySelector('[data-testid="pancing-umpan"]');
    if (!btnBukaToko) {
      autoUmpanPending = false;
      return;
    }

    naturalClick(btnBukaToko);
    setTimeout(() => {
      const sheetToko = document.querySelector('[data-testid="pancing-toko"]');
      if (sheetToko) {
        proceedInShop(sheetToko);
      } else {
        autoUmpanPending = false;
      }
    }, getActionDelay(0));
  }

  function scheduleSwitchOwnedBait(preferredBaitId = null) {
    scheduleBaitShopAction({ preferredBaitId, allowBuy: false });
  }

  function scheduleAutoBuyUmpan(preferredBaitId = null) {
    scheduleBaitShopAction({ preferredBaitId, allowBuy: true });
  }

  // 1b. Auto-ganti Joran Karang ke joran terbaik non-karang saat Mode Ternak (dengan notif)
  function scheduleSwitchTernakRod() {
    if (
      ternakRodSwitchPending ||
      autoUmpanPending ||
      autoUpgradePending ||
      isSheetOpen() ||
      mancingConfig.strategiUmpan !== "ternak-ikan"
    ) {
      return false;
    }
    const curJoran = String(pancingProfile.joranId || "").toLowerCase();
    if (!curJoran.includes("karang")) return false;
    const now = performance.now();
    if (now - lastTernakRodSwitchTime < 15000) return false;
    lastTernakRodSwitchTime = now;

    const btnBukaKapal = document.querySelector('[data-testid="pancing-buka-kapal"]');
    if (!btnBukaKapal) return false;

    ternakRodSwitchPending = true;
    updateStatusMsg("🎣 Ganti Joran Ternak...", "Mengganti Joran karang ke joran terbaik non-karang...", "#22c55e");
    naturalClick(btnBukaKapal);

    setTimeout(() => {
      const sheetKapal = document.querySelector('[data-testid="pancing-kapal"]');
      if (!sheetKapal) {
        ternakRodSwitchPending = false;
        return;
      }
      const tabJoran = sheetKapal.querySelector('[data-testid="pancing-tab-joran"]');
      if (!tabJoran) {
        const btnTutup = sheetKapal.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
        if (btnTutup) naturalClick(btnTutup);
        setTimeout(() => { ternakRodSwitchPending = false; }, getActionDelay(0));
        return;
      }
      naturalClick(tabJoran);

      setTimeout(() => {
        let chosen = null;
        for (const cand of NON_KARANG_ROD_PRIORITY) {
          const btn = sheetKapal.querySelector(`[data-testid="pancing-joran-pilih-${cand.id}"]`);
          if (btn && !btn.disabled) {
            chosen = { ...cand, btn };
            break;
          }
        }
        if (chosen) {
          naturalClick(chosen.btn);
          pancingProfile.joranId = chosen.id;
          pancingProfile.joranNama = chosen.nama;
          try {
            localStorage.setItem("ks-pancing-joran", chosen.id);
          } catch (_) {}
          ternakRodSwitchNotice = `✓ Joran karang diganti ke ${chosen.nama} (terbaik non-karang).`;
          updateStatusMsg("🎣 Joran Ternak Diganti", `Joran karang diganti ke ${chosen.nama} (terbaik non-karang).`, "#22c55e");
        }
        setTimeout(() => {
          const btnTutup = sheetKapal.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
          if (btnTutup) naturalClick(btnTutup);
          setTimeout(() => {
            ternakRodSwitchPending = false;
            updateMancingUI();
          }, getActionDelay(0));
        }, getActionDelay(0));
      }, getActionDelay(0));
    }, getActionDelay(0));
    return true;
  }

  // 2. Auto Upgrade Peralatan Paling Worth It (Joran & Pendingin) dengan Natural Human Jitter
  function scheduleAutoUpgrade() {
    if (autoUpgradePending || isSheetOpen()) return;
    const now = performance.now();
    // Cek upgrade berkala tiap 60 detik agar tidak mengganggu lemparan
    if (now - lastUpgradeCheckTime < 60000) return;
    lastUpgradeCheckTime = now;
    autoUpgradePending = true;

    const btnBukaKapal = document.querySelector('[data-testid="pancing-buka-kapal"]');
    if (!btnBukaKapal) {
      autoUpgradePending = false;
      return;
    }

    updateStatusMsg("⚓ Cek Upgrade...", "Membuka katalog joran...", "#a855f7");
    naturalClick(btnBukaKapal);

    // Step 1: Tunggu natural jitter hingga sheet kapal terbuka
    setTimeout(() => {
      const sheetKapal = document.querySelector('[data-testid="pancing-kapal"]');
      if (!sheetKapal) {
        autoUpgradePending = false;
        return;
      }

      // Step 2: Buka Tab Joran
      const tabJoran = sheetKapal.querySelector('[data-testid="pancing-tab-joran"]');
      if (!tabJoran) {
        const btnTutup = sheetKapal.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
        if (btnTutup) naturalClick(btnTutup);
        setTimeout(() => { autoUpgradePending = false; }, getActionDelay(0));
        return;
      }

      naturalClick(tabJoran);

      setTimeout(() => {
        // Step 3: Cari joran bernilai tinggi: Samudra (120k) -> Tonda (60k) -> Karang (30k)
        const btnBeliSamudra = sheetKapal.querySelector('[data-testid="pancing-joran-beli-joran-samudra"]');
        const btnBeliTonda = sheetKapal.querySelector('[data-testid="pancing-joran-beli-joran-tonda"]');
        const btnBeliKarang = sheetKapal.querySelector('[data-testid="pancing-joran-beli-joran-karang"]');

        let targetJoran = null;
        let namaJoran = "";
        let idJoran = "";

        const isTernakMode = mancingConfig.strategiUmpan === "ternak-ikan";
        if (btnBeliSamudra && !btnBeliSamudra.disabled && !upgradeFailedMap["joran-samudra"]) {
          targetJoran = btnBeliSamudra;
          namaJoran = "Joran Samudra (2x Ikan Raksasa)";
          idJoran = "joran-samudra";
        } else if (btnBeliTonda && !btnBeliTonda.disabled && !upgradeFailedMap["joran-tonda"]) {
          targetJoran = btnBeliTonda;
          namaJoran = "Joran Tonda (1.8x Ikan Cepat)";
          idJoran = "joran-tonda";
        } else if (!isTernakMode && btnBeliKarang && !btnBeliKarang.disabled && !upgradeFailedMap["joran-karang"]) {
          targetJoran = btnBeliKarang;
          namaJoran = "Joran Karang (1.8x Ikan Karang)";
          idJoran = "joran-karang";
        }

        if (targetJoran) {
          updateStatusMsg("✨ Auto-Upgrade!", `Membeli ${namaJoran}...`, "#a855f7");
          naturalClick(targetJoran);

          // Step 4: Pilih joran yang baru dibeli
          setTimeout(() => {
            const btnPilih = sheetKapal.querySelector(`[data-testid="pancing-joran-pilih-${idJoran}"]`);
            if (btnPilih && !btnPilih.disabled) {
              naturalClick(btnPilih);
              mancingStats.upgradeTerpasang.push(namaJoran);
            } else {
              // Pembelian gagal (misal koin belum cukup) -> tandai agar tidak spam coba lagi dan pakai joran terbaik
              upgradeFailedMap[idJoran] = true;
              const pilihSamudra = sheetKapal.querySelector('[data-testid="pancing-joran-pilih-joran-samudra"]');
              const pilihTonda = sheetKapal.querySelector('[data-testid="pancing-joran-pilih-joran-tonda"]');
              const pilihKarang = sheetKapal.querySelector('[data-testid="pancing-joran-pilih-joran-karang"]');

              if (pilihSamudra && !pilihSamudra.disabled) naturalClick(pilihSamudra);
              else if (pilihTonda && !pilihTonda.disabled) naturalClick(pilihTonda);
              else if (pilihKarang && !pilihKarang.disabled) naturalClick(pilihKarang);
            }

            // Step 5: Tutup sheet kapal
            setTimeout(() => {
              const btnTutup = sheetKapal.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
              if (btnTutup) naturalClick(btnTutup);
              setTimeout(() => {
                autoUpgradePending = false;
                updateMancingUI();
              }, getActionDelay(0));
            }, getActionDelay(0));
          }, getActionDelay(0));
        } else {
          // Jika joran sudah dibeli, pastikan joran terbaik yang dimiliki aktif dipakai
          const pilihSamudra = sheetKapal.querySelector('[data-testid="pancing-joran-pilih-joran-samudra"]');
          const pilihTonda = sheetKapal.querySelector('[data-testid="pancing-joran-pilih-joran-tonda"]');
          const pilihKarang = sheetKapal.querySelector('[data-testid="pancing-joran-pilih-joran-karang"]');

          if (pilihSamudra && !pilihSamudra.disabled && !pilihSamudra.getAttribute("aria-pressed")) {
            naturalClick(pilihSamudra);
          } else if (pilihTonda && !pilihTonda.disabled && !pilihTonda.getAttribute("aria-pressed")) {
            naturalClick(pilihTonda);
          } else if (!isTernakMode && pilihKarang && !pilihKarang.disabled && !pilihKarang.getAttribute("aria-pressed")) {
            naturalClick(pilihKarang);
          }

          // Cek Tab Tambahan (Pendingin: tambah kapasitas tas ikan untuk Max Cuan, sisakan minimal 10 koin untuk Umpan Cumi)
          const tabTambahan = sheetKapal.querySelector('[data-testid="pancing-tab-tambahan"]');
          const hasGoodRod = !!(
            (pilihSamudra && !pilihSamudra.disabled) ||
            (pilihTonda && !pilihTonda.disabled)
          );
          if (tabTambahan && hasGoodRod && pancingProfile.saldoKoin >= 10 && !upgradeFailedMap["pendingin"]) {
            setTimeout(() => {
              naturalClick(tabTambahan);
              setTimeout(() => {
                const btnPendingin = sheetKapal.querySelector('[data-testid="pancing-tambahan-beli-pendingin"]');
                if (btnPendingin && !btnPendingin.disabled) {
                  updateStatusMsg("❄️ Upgrade Pendingin!", "Menambah kapasitas tas ikan...", "#a855f7");
                  naturalClick(btnPendingin);
                  mancingStats.upgradeTerpasang.push("pendingin");
                }
                setTimeout(() => {
                  const btnTutup = sheetKapal.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
                  if (btnTutup) naturalClick(btnTutup);
                  setTimeout(() => {
                    autoUpgradePending = false;
                    fetchPancingData(true);
                  }, getActionDelay(0));
                }, getActionDelay(0));
              }, getActionDelay(0));
            }, getActionDelay(0));
          } else {
            // Tutup sheet kapal
            setTimeout(() => {
              const btnTutup = sheetKapal.querySelector('button[aria-label="Tutup"], button[class*="tutup"]');
              if (btnTutup) naturalClick(btnTutup);
              setTimeout(() => {
                autoUpgradePending = false;
              }, getActionDelay(0));
            }, getActionDelay(0));
          }
        }
      }, getActionDelay(0));
    }, getActionDelay(0));
  }

  let stopStatusOverride = null;

  async function toggleAutoMancing(forceState, customStopStatus = null) {
    const nextState = typeof forceState === "boolean" ? forceState : !mancingConfig.autoMancing;
    stopAfterCatch = false;
    stopAfterCatchSawCast = false;
    pendingPlanChange = null;
    kailAdjustStartedAt = 0;
    if (nextState) {
      stopStatusOverride = null;
      strikePending = false;
      castPending = null;
      lootPending = false;
      autoUmpanPending = false;
      autoUpgradePending = false;
      autoKulkasPending = false;
      pendingBlockedSince = 0;
      lemparPhaseSince = 0;
      updateStatusMsg("🔄 Sinkronisasi Data...", "Mengambil data mancing hari ini...", "#38bdf8");
      await fetchPancingData(true);

      if (!pancingProfile.loaded) {
        mancingConfig.autoMancing = false;
        stopStatusOverride = {
          title: "⚠️ Status Mancing Belum Siap",
          detail: pancingProfile.loadError || "Gagal mengambil data /api/pancing. Muat ulang sebelum menyalakan fitur.",
          color: "#f59e0b"
        };
        updateMancingUI();
        return;
      }

      if (!mancingConfig.strategiUmpan) {
        mancingConfig.autoMancing = false;
        stopStatusOverride = {
          title: "⚠️ Pilih Strategi Dulu",
          detail: "Pilih strategi umpan di dropdown sebelum mulai memancing.",
          color: "#f59e0b"
        };
        updateMancingUI();
        return;
      }

      if (mancingConfig.strategiUmpan === "laut-lepas") {
        const readiness = getLautLepasReadiness();
        if (!readiness.ready) {
          mancingConfig.autoMancing = false;
          const missing = [
            !readiness.kapalOk ? `${LAUT_LEPAS_KAPAL_LABEL} (laut lepas ≥${LAUT_LEPAS_MIN_LEPAS_M}m, sekarang ${readiness.kapalNama || "kapal"} ${readiness.lepasM}m)` : "",
            !readiness.joranOk ? "Joran samudra terpasang" : ""
          ].filter(Boolean).join(" & ");
          stopStatusOverride = {
            title: "⚠️ Syarat Laut Lepas Belum Lengkap",
            detail: `Butuh ${missing}. Pakai kapal & joran itu di game lalu muat ulang status.`,
            color: "#f59e0b"
          };
          updateMancingUI();
          return;
        }
      }

      const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
      const sisaTas = Math.max(0, pancingProfile.tasMaks - pancingProfile.tasIkan);
      const isTernakAgresif =
        mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.ternakMode === "agresif";
      if (isTernakAgresif) {
        const targetVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
        const umpanIkanStokNow = getOwnedBaitStock("umpan-ikan");
        if (targetVal > 0 && umpanIkanStokNow >= targetVal) {
          toggleAutoMancing(false, {
            title: `🏆 Target ${umpanIkanStokNow}/${targetVal} Umpan Ikan Tercapai!`,
            detail: `Stok Ikan Kecil Hidup sudah mencapai target (${umpanIkanStokNow}). Auto-Mancing berhenti otomatis.`,
            color: "#22c55e"
          });
          return;
        }
      }
      const stopReason = isTernakAgresif ? null : evaluateStopRule(mancingConfig.stopRule, pancingProfile);

      if (stopReason) {
        stopStatusOverride = { ...stopReason, color: "#f59e0b" };
        mancingConfig.autoMancing = false;
        updateMancingUI();
        return;
      }

      if (sisaJual === 0) {
        updateStatusMsg(`ℹ️ Jatah Jual Habis (${pancingProfile.jualMaks}/${pancingProfile.jualMaks})`, `Tas: ${pancingProfile.tasIkan}/${pancingProfile.tasMaks}. Sisa ikan disimpan di tas untuk besok.`, "#f59e0b");
      } else if (sisaTas === 0) {
        updateStatusMsg(`⚠️ Tas Penuh (${pancingProfile.tasMaks}/${pancingProfile.tasMaks})!`, `Sisa kuota jual BUMDes: ${sisaJual} ekor. Ikan akan langsung dijual.`, "#eab308");
      } else {
        updateStatusMsg("✅ Siap Memancing!", `Hari ini: ${pancingProfile.lempar} celup. Sisa jual: ${sisaJual}, sisa tas: ${sisaTas}.`, "#22c55e");
      }
    } else {
      stopStatusOverride = customStopStatus;
      stopAutopilot();
      releaseGulung();
      resetReelCycle();
      strikePending = false;
      castPending = null;
      lootPending = false;
      autoUmpanPending = false;
      autoUpgradePending = false;
    }
    mancingConfig.autoMancing = nextState;
    syncMancingProtection(nextState && isMancingPage());
    updateMancingUI();
  }

  // Helper: Membuat HUD dapat digeser secara bebas (Free Move / Draggable) dan posisinya disimpan
  function makeDraggable(element, options = {}) {
    const {
      handle = element,
      storageKey = null
    } = options;

    if (!element || !handle) return;

    // 1. Pulihkan posisi tersimpan dari localStorage
    if (storageKey) {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) {
          const pos = JSON.parse(raw);
          if (typeof pos.left === "number" && typeof pos.top === "number") {
            const winW = window.innerWidth || document.documentElement.clientWidth || 1024;
            const winH = window.innerHeight || document.documentElement.clientHeight || 768;
            const w = element.offsetWidth || 280;
            const h = element.offsetHeight || 50;
            const clampX = Math.max(0, Math.min(pos.left, Math.max(0, winW - w)));
            const clampY = Math.max(0, Math.min(pos.top, Math.max(0, winH - h)));
            element.style.left = `${clampX}px`;
            element.style.top = `${clampY}px`;
            element.style.right = "auto";
            element.style.bottom = "auto";
            element.style.transform = "none";
          }
        }
      } catch (_) {}
    }

    // 2. Jaga posisi agar tidak keluar layar saat ukuran jendela browser berubah
    window.addEventListener("resize", () => {
      if (element.style.left && element.style.left !== "") {
        const rect = element.getBoundingClientRect();
        const winW = window.innerWidth || document.documentElement.clientWidth || 1024;
        const winH = window.innerHeight || document.documentElement.clientHeight || 768;
        const maxLeft = Math.max(0, winW - rect.width);
        const maxTop = Math.max(0, winH - rect.height);
        const currentLeft = parseInt(element.style.left, 10);
        const currentTop = parseInt(element.style.top, 10);
        if (!isNaN(currentLeft) && !isNaN(currentTop)) {
          const clampedX = Math.max(0, Math.min(currentLeft, maxLeft));
          const clampedY = Math.max(0, Math.min(currentTop, maxTop));
          if (clampedX !== currentLeft) element.style.left = `${clampedX}px`;
          if (clampedY !== currentTop) element.style.top = `${clampedY}px`;
        }
      }
    });

    let isDragging = false;
    let startX = 0;
    let startY = 0;
    let initialElemX = 0;
    let initialElemY = 0;
    let hasMoved = false;

    handle.style.cursor = "grab";
    handle.style.touchAction = "none";

    // Double-click pada handle untuk reset posisi ke default
    handle.addEventListener("dblclick", (e) => {
      if (e.target.closest("button, input, select, textarea, a, [data-no-drag]")) return;
      if (storageKey) {
        try {
          localStorage.removeItem(storageKey);
        } catch (_) {}
      }
      element.style.left = "";
      element.style.top = "";
      element.style.right = "";
      element.style.bottom = "";
      element.style.transform = "";
    });

    handle.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, input, select, textarea, a, [data-no-drag]")) {
        return;
      }
      if (e.button !== 0) return;

      isDragging = true;
      hasMoved = false;
      startX = e.clientX;
      startY = e.clientY;

      const rect = element.getBoundingClientRect();
      initialElemX = rect.left;
      initialElemY = rect.top;

      try {
        handle.setPointerCapture(e.pointerId);
      } catch (_) {}

      element.dataset.prevTransition = element.style.transition || "";
      element.style.transition = "none";
      handle.style.cursor = "grabbing";
      document.body.style.userSelect = "none";
    });

    handle.addEventListener("pointermove", (e) => {
      if (!isDragging) return;

      const deltaX = e.clientX - startX;
      const deltaY = e.clientY - startY;

      if (!hasMoved && Math.hypot(deltaX, deltaY) > 3) {
        hasMoved = true;
      }

      if (!hasMoved) return;

      const rect = element.getBoundingClientRect();
      const newX = initialElemX + deltaX;
      const newY = initialElemY + deltaY;

      const winW = window.innerWidth || document.documentElement.clientWidth || 1024;
      const winH = window.innerHeight || document.documentElement.clientHeight || 768;
      const maxLeft = Math.max(0, winW - rect.width);
      const maxTop = Math.max(0, winH - rect.height);

      const clampX = Math.max(0, Math.min(newX, maxLeft));
      const clampY = Math.max(0, Math.min(newY, maxTop));

      element.style.left = `${clampX}px`;
      element.style.top = `${clampY}px`;
      element.style.right = "auto";
      element.style.bottom = "auto";
      element.style.transform = "none";
    });

    function endDrag(e) {
      if (!isDragging) return;
      isDragging = false;

      try {
        handle.releasePointerCapture(e.pointerId);
      } catch (_) {}

      element.style.transition = element.dataset.prevTransition || "";
      delete element.dataset.prevTransition;
      handle.style.cursor = "grab";
      document.body.style.userSelect = "";

      if (hasMoved) {
        const rect = element.getBoundingClientRect();
        if (storageKey) {
          try {
            localStorage.setItem(storageKey, JSON.stringify({
              left: Math.round(rect.left),
              top: Math.round(rect.top)
            }));
          } catch (_) {}
        }
        const suppressClick = (ev) => {
          ev.stopPropagation();
          ev.preventDefault();
          window.removeEventListener("click", suppressClick, true);
        };
        window.addEventListener("click", suppressClick, true);
        setTimeout(() => window.removeEventListener("click", suppressClick, true), 80);
      }
    }

    handle.addEventListener("pointerup", endDrag);
    handle.addEventListener("pointercancel", endDrag);
  }

  function makeResizable(element, { storageKey = "ks_hud_size_mancing", posStorageKey = "ks_hud_pos_mancing", minWidth = 320, minHeight = 280 } = {}) {
    if (!element) return;

    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && typeof saved.width === "number") {
        const maxW = Math.max(minWidth, window.innerWidth - 16);
        element.style.width = `${Math.max(minWidth, Math.min(maxW, Math.round(saved.width)))}px`;
      }
      if (saved && typeof saved.height === "number") {
        const maxH = Math.max(minHeight, window.innerHeight - 16);
        element.style.height = `${Math.max(minHeight, Math.min(maxH, Math.round(saved.height)))}px`;
        element.dataset.ksSavedHeight = element.style.height;
      }
    } catch (_) {}

    const handles = element.querySelectorAll("[data-ks-resize]");
    handles.forEach((h) => {
      const dir = h.getAttribute("data-ks-resize") || "se";
      let active = false;
      let startX = 0;
      let startY = 0;
      let startW = 0;
      let startH = 0;
      let startLeft = 0;
      let startTop = 0;

      h.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const rect = element.getBoundingClientRect();
        active = true;
        startX = e.clientX;
        startY = e.clientY;
        startW = rect.width;
        startH = rect.height;
        startLeft = rect.left;
        startTop = rect.top;
        element.style.left = `${Math.round(startLeft)}px`;
        element.style.top = `${Math.round(startTop)}px`;
        element.style.right = "auto";
        element.style.bottom = "auto";
        document.body.style.userSelect = "none";
        try { h.setPointerCapture(e.pointerId); } catch (_) {}
      });

      h.addEventListener("pointermove", (e) => {
        if (!active) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const maxW = Math.max(minWidth, window.innerWidth - 16);
        const maxH = Math.max(minHeight, window.innerHeight - 16);

        if (dir.includes("e")) {
          const nextW = Math.max(minWidth, Math.min(maxW, Math.round(startW + dx)));
          element.style.width = `${nextW}px`;
        }
        if (dir.includes("w")) {
          const rawW = startW - dx;
          const nextW = Math.max(minWidth, Math.min(maxW, Math.round(rawW)));
          const appliedDx = startW - nextW;
          const nextLeft = Math.max(8, Math.round(startLeft + appliedDx));
          element.style.width = `${nextW}px`;
          element.style.left = `${nextLeft}px`;
        }
        if (dir.includes("s")) {
          const nextH = Math.max(minHeight, Math.min(maxH, Math.round(startH + dy)));
          element.style.height = `${nextH}px`;
          element.dataset.ksSavedHeight = `${nextH}px`;
        }
      });

      function stopResize(e) {
        if (!active) return;
        active = false;
        document.body.style.userSelect = "";
        try { h.releasePointerCapture(e.pointerId); } catch (_) {}
        const rect = element.getBoundingClientRect();
        try {
          const payload = { width: Math.round(rect.width) };
          if (element.style.height && element.style.height !== "auto") {
            payload.height = Math.round(rect.height);
          }
          localStorage.setItem(storageKey, JSON.stringify(payload));
          if (dir.includes("w") && posStorageKey) {
            localStorage.setItem(posStorageKey, JSON.stringify({
              left: Math.round(rect.left),
              top: Math.round(rect.top)
            }));
          }
        } catch (_) {}
      }

      h.addEventListener("pointerup", stopResize);
      h.addEventListener("pointercancel", stopResize);
    });
  }

  // UI HUD Auto-Mancing Pro (Slate Carbon + Seafoam Mint)
  function ensureMancingHudStyles() {
    if (document.getElementById("ks-mancing-hud-style")) return;
    const style = document.createElement("style");
    style.id = "ks-mancing-hud-style";
    style.textContent = `
      #ks-mancing-hud {
        position: fixed;
        top: 12px;
        right: 12px;
        width: 470px;
        display: flex;
        flex-direction: column;
        z-index: 999999;
        overflow: hidden;
      }
      #ks-mancing-hud .ks-hero {
        padding: 8px 12px;
        background: rgba(255, 255, 255, 0.015);
        border-bottom: 1px solid rgba(255, 255, 255, 0.07);
        flex-shrink: 0;
      }
      #ks-mancing-hud .ks-status-card {
        background: var(--hud-surface);
        border: 1px solid transparent;
        border-radius: 10px;
        padding: 7px 9px;
      }
      #ks-mancing-hud .ks-hero-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      #ks-mancing-hud .ks-hero-info {
        flex: 1;
        min-width: 0;
      }
      #ks-mancing-hud .ks-protection-status {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-top: 6px;
      }
      #ks-mancing-hud .ks-protection-status [data-state="active"] { color: #4ade80; }
      #ks-mancing-hud .ks-protection-status [data-state="failed"] { color: #fca5a5; }
      #ks-mancing-hud .ks-protection-status [data-state="pending"] { color: #fde68a; }
      #ks-mancing-hud .ks-hero-actions {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-shrink: 0;
      }
      #ks-mancing-hud .ks-lastone-btn {
        display: none;
        padding: 7px 10px;
        border: 1px solid rgba(251, 191, 36, 0.45);
        background: rgba(251, 191, 36, 0.12);
        color: #fde68a;
        border-radius: 8px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 800;
        white-space: nowrap;
        flex-shrink: 0;

      }
      #ks-mancing-hud .ks-lastone-btn:hover {
        background: rgba(251, 191, 36, 0.22);
        border-color: #fbbf24;
      }
      #ks-mancing-hud .ks-lastone-btn[data-armed="true"] {
        background: var(--hud-warning-bg);
        border-color: var(--hud-warning);
        color: var(--hud-warning);

      }
      #ks-mancing-hud .ks-plan-alert {
        display: none;
        margin-top: 6px;
        padding: 6px 8px;
        border-radius: 8px;
        background: rgba(251, 191, 36, 0.12);
        border: 1px solid rgba(251, 191, 36, 0.4);
        color: #fde68a;
        font-size: 12px;
        line-height: 1.35;
      }
      #ks-mancing-hud .ks-plan-alert-actions {
        display: flex;
        justify-content: flex-end;
        gap: 5px;
        margin-top: 5px;
      }
      #ks-mancing-hud .ks-bar-track {
        height: 6px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.1);
        overflow: hidden;
      }
      #ks-mancing-hud .ks-bar-fill {
        height: 100%;
        width: 0%;
        border-radius: 999px;

      }
      #ks-mancing-hud .ks-tabs-wrap {
        padding: 7px 11px;
        background: var(--hud-ground);
        border-bottom: 1px solid rgba(255, 255, 255, 0.07);
        flex-shrink: 0;
      }
      #ks-mancing-hud .ks-tabs {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 3px;
        padding: 3px;
        border-radius: 10px;
        background: var(--hud-surface);
        border: 1px solid transparent;
      }
      #ks-mancing-hud .ks-ikan-list {
        max-height: 145px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 3px;
        margin: 6px 0;
      }
      #ks-mancing-hud .ks-ikan-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 4px 6px;
        border-radius: 6px;
        background: var(--hud-surface);
        border: 1px solid rgba(255, 255, 255, 0.06);
        font-size: 12px;
        cursor: pointer;
      }
      #ks-mancing-hud .ks-ikan-row:hover {
        border-color: var(--hud-control);
      }
      #ks-mancing-hud .ks-ikan-actions {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4px;
      }
      #ks-mancing-hud .ks-body {
        padding: 8px 12px;
        overflow-y: auto;
        flex: 1;
        min-height: 0;
        display: flex;
        flex-direction: column;
      }
      #ks-mancing-hud .ks-card {
        background: var(--hud-surface);
        border: 1px solid transparent;
        border-radius: 10px;
        padding: 6px 8px;
        margin-bottom: 6px;
      }
      #ks-mancing-hud .ks-sec-hd {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 12px;
        font-weight: 800;
        color: var(--hud-muted);


        margin-bottom: 5px;
      }
      #ks-mancing-hud .ks-kpi-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 5px;
        margin-bottom: 6px;
      }
      #ks-mancing-hud .ks-kpi-grid-2x2 {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 5px;
        margin-bottom: 6px;
      }
      #ks-mancing-hud .ks-kpi {
        background: var(--hud-surface);
        border: 1px solid transparent;
        border-radius: 8px;
        padding: 5px 6px;
        text-align: center;
      }
      #ks-mancing-hud .ks-kpi-clickable {
        cursor: pointer;

      }
      #ks-mancing-hud .ks-kpi-clickable:hover {
        border-color: var(--hud-control);
        background: var(--hud-hover);
      }
      #ks-mancing-hud .ks-kpi-lbl {
        font-size: 12px;
        color: var(--hud-muted);
        display: block;
        margin-bottom: 1px;
        font-weight: 600;
      }
      #ks-mancing-hud .ks-kpi-val {
        font-size: 14px;
        font-weight: 650;
        display: inline;
        line-height: 1.2;
      }
      #ks-mancing-hud .ks-kpi-sub {
        font-size: 12px;
        color: var(--hud-muted);
        font-weight: 600;
        margin-left: 3px;
      }
      #ks-mancing-hud .ks-kv {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        line-height: 1.45;
      }
      #ks-mancing-hud .ks-kv + .ks-kv {
        margin-top: 3px;
      }
      #ks-mancing-hud .ks-info-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 3px 12px;
      }
      #ks-mancing-hud .ks-info-cell {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        line-height: 1.45;
        min-width: 0;
      }
      #ks-mancing-hud .ks-info-lbl {
        color: var(--hud-muted);
        flex-shrink: 0;
      }
      #ks-mancing-hud .ks-info-val {
        color: #f3f4f6;
        font-weight: 700;
        text-align: right;
        overflow-wrap: anywhere;
      }
      #ks-mancing-hud .ks-today-strip {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 6px;
        margin-top: 7px;
        padding: 6px 8px;
        border-radius: 8px;
        background: var(--hud-surface);
        border: 1px solid transparent;
        cursor: pointer;

      }
      #ks-mancing-hud .ks-today-strip:hover {
        border-color: var(--hud-control);
        background: var(--hud-hover);
      }
      #ks-mancing-hud .ks-chk-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px 8px;
        font-size: 12px;
        color: #e5e7eb;
      }
      #ks-mancing-hud .ks-chk {
        display: flex;
        align-items: center;
        gap: 6px;
        cursor: pointer;
        padding: 4px 6px;
        border-radius: 6px;
        background: var(--hud-surface);
        border: 1px solid rgba(255, 255, 255, 0.07);

      }
      #ks-mancing-hud .ks-chk:hover {
        background: var(--hud-hover);
        border-color: var(--hud-control);
      }
      #ks-mancing-hud .ks-chk input {
        margin: 0;
        accent-color: #e4e4e4;
        cursor: pointer;
      }
      #ks-mancing-hud .ks-hist-scroll {
        flex: 1;
        min-height: 150px;
        overflow: auto;
      }
      #ks-mancing-hud .ks-hist-table {
        width: max-content;
        border-collapse: separate;
        border-spacing: 0 2px;
        font-size: 12px;
        line-height: 1.3;
        white-space: nowrap;
        color: #f3f4f6;
      }
      #ks-mancing-hud .ks-hist-head th {
        position: sticky;
        top: 0;
        z-index: 2;
        padding: 3px 6px 4px;
        background: var(--hud-surface);
        border-bottom: 1px solid rgba(255, 255, 255, 0.08);
        font-size: 12px;
        font-weight: 700;


        color: var(--hud-muted);
        user-select: none;
        text-align: left;
      }
      #ks-mancing-hud .ks-hist-head th:not(:last-child),
      #ks-mancing-hud .ks-hist-item td:not(:last-child) {
        border-right: 1px solid rgba(255, 255, 255, 0.1);
      }
      #ks-mancing-hud .ks-hist-item td {
        padding: 3px 6px;
        background: var(--hud-surface);
        border-top: 1px solid rgba(255, 255, 255, 0.06);
        border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      }
      #ks-mancing-hud .ks-hist-item td:first-child {
        border-left: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 6px 0 0 6px;
      }
      #ks-mancing-hud .ks-hist-item td:last-child {
        border-right: 1px solid rgba(255, 255, 255, 0.06);
        border-radius: 0 6px 6px 0;
      }
      #ks-mancing-hud .ks-hist-item[data-loss="true"] td {
        background: rgba(248, 113, 113, 0.08);
        border-top-color: rgba(248, 113, 113, 0.2);
        border-bottom-color: rgba(248, 113, 113, 0.2);
      }
      #ks-mancing-hud .ks-hist-item[data-loss="true"] td:first-child {
        border-left-color: rgba(248, 113, 113, 0.2);
      }
      #ks-mancing-hud .ks-hist-item[data-loss="true"] td:last-child {
        border-right-color: rgba(248, 113, 113, 0.2);
      }
      #ks-mancing-hud .ks-h-time {
        color: #99f6e4;
        font-weight: 600;
        text-align: center;
      }
      #ks-mancing-hud .ks-h-wait {
        color: #fde68a;
        font-weight: 600;
        text-align: center;
      }
      #ks-mancing-hud .ks-h-bait {
        color: #d1d5db;
      }
      #ks-mancing-hud .ks-h-name {
        font-weight: 700;
      }
      #ks-mancing-hud .ks-h-weight {
        color: var(--hud-muted);
        text-align: right;
      }
      #ks-mancing-hud .ks-h-sell {
        color: #fbbf24;
        text-align: right;
      }
      #ks-mancing-hud .ks-h-profit {
        font-weight: 700;
        text-align: right;
      }
      #ks-mancing-hud .ks-h-act {
        font-weight: 700;
        text-align: right;
      }
      #ks-mancing-hud .ks-hist-head th.ks-h-time,
      #ks-mancing-hud .ks-hist-head th.ks-h-wait {
        text-align: center;
      }
      #ks-mancing-hud .ks-hist-head th.ks-h-weight,
      #ks-mancing-hud .ks-hist-head th.ks-h-sell,
      #ks-mancing-hud .ks-hist-head th.ks-h-profit,
      #ks-mancing-hud .ks-hist-head th.ks-h-act {
        text-align: right;
      }
      #ks-mancing-hud .ks-resize-edge {
        position: absolute;
        z-index: 10;
      }
      #ks-mancing-hud .ks-resize-w {
        top: 12px; bottom: 12px; left: 0; width: 6px; cursor: ew-resize;
      }
      #ks-mancing-hud .ks-resize-e {
        top: 12px; bottom: 12px; right: 0; width: 6px; cursor: ew-resize;
      }
      #ks-mancing-hud .ks-resize-s {
        left: 12px; right: 12px; bottom: 0; height: 6px; cursor: ns-resize;
      }
      #ks-mancing-hud .ks-resize-sw {
        left: 0; bottom: 0; width: 12px; height: 12px; cursor: nesw-resize;
      }
      #ks-mancing-hud .ks-resize-se {
        right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize;
      }
      #ks-mancing-hud .ks-resize-se::after {
        content: "";
        position: absolute;
        right: 3px;
        bottom: 3px;
        width: 7px;
        height: 7px;
        border-right: 2px solid rgba(156, 163, 175, 0.45);
        border-bottom: 2px solid rgba(156, 163, 175, 0.45);
        border-radius: 0 0 2px 0;
      }
      #ks-mancing-hud .ks-resize-se:hover::after {
        border-color: #2dd4bf;
      }
      #ks-mancing-hud .ks-scroll::-webkit-scrollbar { width: 5px; height: 5px; }
      #ks-mancing-hud .ks-scroll::-webkit-scrollbar-track { background: rgba(255, 255, 255, 0.03); }
      #ks-mancing-hud .ks-scroll::-webkit-scrollbar-thumb { background: rgba(45, 212, 191, 0.28); border-radius: 999px; }
      #ks-mancing-hud .ks-scroll::-webkit-scrollbar-corner { background: transparent; }
      #ks-mancing-hud .ks-live-pill[data-last-one="true"] { color: var(--hud-warning); }
      #ks-mancing-hud .ks-tab-btn {
        background: transparent;
        border-color: transparent;
        color: var(--hud-muted);
        padding-inline: 4px;
      }
      #ks-mancing-hud .ks-tab-btn:hover { background: var(--hud-hover); }
      #ks-mancing-hud .ks-tab-btn[aria-selected="true"] {
        background: var(--hud-raised);
        color: var(--hud-text);
      }
      #ks-mancing-hud .ks-hero-row { flex-wrap: wrap; }
      #ks-mancing-hud .ks-hero-info { flex-basis: 172px; }
      #ks-mancing-hud .ks-scroll { overscroll-behavior: contain; }
    `;
    document.head.appendChild(style);
  }

  function createMancingHUD() {
    if (document.getElementById("ks-mancing-hud")) return;
    ensureMancingHudStyles();

    const hud = document.createElement("div");
    hud.id = "ks-mancing-hud";
    hud.className = "ks-hud";
    hud.role = "region";
    hud.setAttribute("aria-labelledby", "ks-mancing-title");

    hud.innerHTML = `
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
              <input type="hidden" id="ks-lobby-server-url" value="${escapeHtml(lobbyState.serverUrl)}">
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

    document.body.appendChild(hud);
    renderMancingProtection();

    makeDraggable(hud, {
      handle: document.getElementById("ks-mancing-header"),
      storageKey: "ks_hud_pos_mancing"
    });
    makeResizable(hud, {
      storageKey: "ks_hud_size_mancing",
      posStorageKey: "ks_hud_pos_mancing",
      minWidth: 320,
      minHeight: 280
    });

    const hudTabs = ["main", "lobby", "ikan", "history", "settings"];

    function setActiveHudTab(tabKey, persist = true) {
      const nextTab = VALID_TABS.has(tabKey) ? tabKey : "main";
      mancingConfig.activeTab = nextTab;
      hudTabs.forEach((key) => {
        const tabBtn = document.getElementById(`ks-tab-${key}`);
        const panel = document.getElementById(`ks-panel-${key}`);
        const isActive = key === nextTab;
        if (tabBtn) {
          tabBtn.ariaSelected = String(isActive);
          tabBtn.tabIndex = isActive ? 0 : -1;
        }
        if (panel) panel.style.display = isActive ? (key === "history" ? "flex" : "block") : "none";
      });
      if (nextTab === "lobby") {
        scanServerLobbies();
      } else if (nextTab === "ikan") {
        if (typeof renderIkanPanel === "function") renderIkanPanel();
        fetchKulkasData(false, true);
      }
      if (persist) saveMancingSettings();
    }

    hudTabs.forEach((key) => {
      const tabBtn = document.getElementById(`ks-tab-${key}`);
      if (!tabBtn) return;
      tabBtn.onclick = () => setActiveHudTab(key);
      tabBtn.onkeydown = (event) => {
        const index = hudTabs.indexOf(key);
        const last = hudTabs.length - 1;
        const nextIndex = {
          ArrowLeft: (index + last) % hudTabs.length,
          ArrowRight: (index + 1) % hudTabs.length,
          Home: 0,
          End: last
        }[event.key];
        if (nextIndex === undefined) return;
        event.preventDefault();
        setActiveHudTab(hudTabs[nextIndex]);
        document.getElementById(`ks-tab-${hudTabs[nextIndex]}`).focus();
      };
    });

    const mainProfitRow = document.getElementById("ks-main-profit-row");
    if (mainProfitRow) {
      mainProfitRow.onclick = () => {
        setActiveHudTab("history");
        document.getElementById("ks-tab-history")?.focus();
      };
    }

    let minimized = false;
    document.getElementById("ks-mancing-toggle").onclick = () => {
      minimized = !minimized;
      document.getElementById("ks-mancing-content").style.display = minimized ? "none" : "flex";
      document.getElementById("ks-mancing-toggle").ariaExpanded = String(!minimized);
      if (minimized) {
        hud.style.height = "auto";
      } else if (hud.dataset.ksSavedHeight) {
        hud.style.height = hud.dataset.ksSavedHeight;
      }
    };

    const btnMiniWin = document.getElementById("ks-mancing-mini-win");
    if (btnMiniWin) {
      btnMiniWin.onclick = () => {
        const popupWin = window.open(
          window.location.href,
          "ks-mancing-mini",
          "popup=yes,width=460,height=680,left=40,top=40"
        );
        if (!popupWin) {
          updateStatusMsg("⚠️ Popup Diblokir", "Izinkan pop-up atau klik 'Mancing Mini Window' di icon ekstensi.", "#f59e0b");
        }
      };
    }

    document.getElementById("ks-mancing-start-btn").onclick = () => {
      if (!pancingProfile.loaded) {
        if (!pancingProfile.loading) {
          fetchPancingData(true);
        }
        return;
      }
      toggleAutoMancing();
    };

    const btnLastOne = document.getElementById("ks-mancing-lastone-btn");
    if (btnLastOne) {
      btnLastOne.onclick = () => {
        if (!mancingConfig.autoMancing) return;
        stopAfterCatch = !stopAfterCatch;
        if (stopAfterCatch) {
          const curFase = document.querySelector('[data-testid="pancing"]')?.getAttribute("data-fase") || "";
          const hasHasil = Boolean(document.querySelector('[data-testid="pancing-hasil"]'));
          stopAfterCatchSawCast = Boolean(
            curFase === "tunggu" ||
            curFase === "sambar" ||
            curFase === "tarik" ||
            curFase === "dapat" ||
            hasHasil ||
            lootPending ||
            castPending ||
            (activeCastState && !activeCastState.closed)
          );
          updateStatusMsg(
            "Last One Aktif",
            stopAfterCatchSawCast
              ? "Menyelesaikan tangkapan ini lalu berhenti otomatis..."
              : "Menyelesaikan 1 tangkapan lagi lalu berhenti otomatis...",
            "#fbbf24"
          );
        } else {
          stopAfterCatchSawCast = false;
        }
        updateMancingUI();
      };
    }

    function syncHudControlsFromConfig() {
      const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.value = String(val); };
      const setChk = (id, val) => { const el = document.getElementById(id); if (el) el.checked = Boolean(val); };

      setVal("ks-opt-stop-rule", mancingConfig.stopRule);
      setVal("ks-opt-rod-count", mancingConfig.rodCountMode);
      setVal("ks-opt-sell-method", mancingConfig.sellMethod);
      setVal("ks-opt-sell-min-price", roundCoin(mancingConfig.sellMinPrice).toFixed(2));
      setVal("ks-justgo-umpan", mancingConfig.justGoUmpan);
      setVal("ks-ternak-target", Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0)));

      setChk("ks-opt-natural", mancingConfig.modeNatural);
      setChk("ks-opt-auto-umpan", mancingConfig.autoUmpan);
      setChk("ks-opt-auto-upgrade", mancingConfig.autoUpgrade);
      setChk("ks-opt-jaring-lampu", mancingConfig.autoJaring || mancingConfig.autoLampu);
      setChk("ks-opt-auto-kulkas", mancingConfig.autoPindahKulkas);
      setChk("ks-opt-smart-tas", mancingConfig.smartTas);
      setChk("ks-opt-auto-navigasi", mancingConfig.autoNavigasi);
      setChk("ks-opt-celup", mancingConfig.autoCelup);
      setChk("ks-opt-sentak", mancingConfig.autoSentak);
      setChk("ks-opt-gulung", mancingConfig.autoGulung);
      setChk("ks-opt-simpan", mancingConfig.autoSimpan);
      setChk("ks-opt-jual-penuh", mancingConfig.autoJualTasPenuh || mancingConfig.autoJualSampah);

      const modePill = document.getElementById("ks-mode-pill");
      if (modePill) modePill.textContent = mancingConfig.modeNatural ? "Natural" : "Cepat";
      setActiveHudTab(mancingConfig.activeTab, false);
    }

    function applyTemplatePreset(templateKey) {
      const preset = MANCING_TEMPLATES[templateKey];
      if (!preset) return;
      Object.assign(mancingConfig, preset);
      if (templateKey === "just-go") {
        if (!VALID_JUSTGO_UMPAN.has(mancingConfig.justGoUmpan)) {
          mancingConfig.justGoUmpan = getEquippedUmpanType() || "umpan-cumi";
        }
        mancingConfig.preferredUmpan = mancingConfig.justGoUmpan;
      }
      mancingConfig.lootMode = "jual-semua";
      mancingConfig.zeroLossGuard = true;
      mancingConfig.selectiveRelease = false;
      mancingConfig.templateCustom = false;
      if (mancingConfig.crewMode === "numpang") {
        mancingConfig.autoNavigasi = false;
      }
      if (isTernakAgresifMode()) {
        mancingConfig.autoUmpan = true;
      }
      stopStatusOverride = null;
      syncHudControlsFromConfig();
      saveMancingSettings();
      updateMancingUI();
    }

    function markSettingsCustomized() {
      if (mancingConfig.strategiUmpan) {
        mancingConfig.templateCustom = true;
      }
      mancingConfig.zeroLossGuard = true;
      mancingConfig.lootMode = "jual-semua";
      const modePill = document.getElementById("ks-mode-pill");
      if (modePill) modePill.textContent = mancingConfig.modeNatural ? "Natural" : "Cepat";
      saveMancingSettings();
      updateMancingUI();
    }

    function requestPlanChange(pending) {
      if (!pending) return;
      const isNoop =
        (pending.type === "template" && mancingConfig.strategiUmpan === pending.value && !mancingConfig.templateCustom) ||
        (pending.type === "bait" && mancingConfig.justGoUmpan === pending.value) ||
        (pending.type === "castMode" && mancingConfig.justGoCastMode === pending.value) ||
        (pending.type === "ternakMode" && mancingConfig.ternakMode === pending.value);
      if (isNoop) return;

      if (mancingConfig.autoMancing) {
        pendingPlanChange = pending;
        // Kembalikan dropdown umpan ke nilai aktif sampai dikonfirmasi agar tidak memutus sesi berjalan
        const sel = document.getElementById("ks-justgo-umpan");
        if (sel) sel.value = mancingConfig.justGoUmpan;
        updateMancingUI();
        return;
      }
      commitPlanChange(pending);
    }

    function commitPlanChange(pending) {
      if (!pending) return;
      pendingPlanChange = null;
      if (pending.type === "template") {
        applyTemplatePreset(pending.value);
      } else if (pending.type === "bait" && VALID_JUSTGO_UMPAN.has(pending.value)) {
        mancingConfig.justGoUmpan = pending.value;
        mancingConfig.preferredUmpan = pending.value;
        stopStatusOverride = null;
        syncHudControlsFromConfig();
        saveMancingSettings();
        updateMancingUI();
      } else if (pending.type === "castMode" && VALID_CAST_MODES.has(pending.value)) {
        mancingConfig.justGoCastMode = pending.value;
        saveMancingSettings();
        updateMancingUI();
      } else if (pending.type === "ternakMode" && VALID_TERNAK_MODES.has(pending.value)) {
        mancingConfig.ternakMode = pending.value;
        mancingConfig.autoUmpan = pending.value === "agresif";
        stopStatusOverride = null;
        syncHudControlsFromConfig();
        saveMancingSettings();
        updateMancingUI();
      }
    }

    syncHudControlsFromConfig();

    document.getElementById("ks-tpl-just-go").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "just-go" });
    };
    document.getElementById("ks-tpl-cumi").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "cumi" });
    };
    document.getElementById("ks-tpl-ternak").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "ternak-ikan" });
    };
    document.getElementById("ks-tpl-laut-lepas").onclick = () => {
      if (!pancingProfile.loaded) return;
      requestPlanChange({ type: "template", value: "laut-lepas" });
    };
    function setCrewMode(mode) {
      if (!VALID_CREW_MODES.has(mode) || mode === mancingConfig.crewMode || mancingConfig.autoMancing) return;
      if (mode === "numpang") {
        if (mancingConfig.strategiUmpan && mancingConfig.strategiUmpan !== "numpang") {
          mancingConfig.pilotTemplate = mancingConfig.strategiUmpan;
        }
        mancingConfig.crewMode = "numpang";
        applyTemplatePreset("numpang");
      } else {
        mancingConfig.crewMode = "pilot";
        if (mancingConfig.pilotTemplate && MANCING_TEMPLATES[mancingConfig.pilotTemplate]) {
          applyTemplatePreset(mancingConfig.pilotTemplate);
        } else {
          mancingConfig.strategiUmpan = "";
          mancingConfig.autoNavigasi = true;
          syncHudControlsFromConfig();
          saveMancingSettings();
          updateMancingUI();
        }
      }
      crewState.teman = null;
    crewState.sig = "";
    fetchCrewState(true);
    renderCrewPanel();
    }

    document.getElementById("ks-crew-log-copy").onclick = () => {
      const btnLog = document.getElementById("ks-crew-log-copy");
      const finish = (pageEntries) => {
        const all = [...(pageEntries || []).map(e => ({ src: "game", ...e })), ...extKruLog]
          .sort((a, b) => String(a.t).localeCompare(String(b.t)));
        const text = `KS Kru log | ${new Date().toISOString()} | mode ${mancingConfig.crewMode}\n` + all.map(e => JSON.stringify(e)).join("\n");
        const done = (ok) => { if (btnLog) { btnLog.textContent = ok ? `✅ ${all.length} baris disalin` : "⚠️ Gagal menyalin"; setTimeout(() => { btnLog.textContent = "📋 Salin log kru"; }, 2500); } };
        try {
          navigator.clipboard.writeText(text).then(() => done(true), () => { console.log(text); done(false); });
        } catch (_) { console.log(text); done(false); }
      };
      let answered = false;
      const onResult = (e) => { answered = true; window.removeEventListener("ks_kru_log_dump_result", onResult); finish(e.detail?.entries); };
      window.addEventListener("ks_kru_log_dump_result", onResult);
      window.dispatchEvent(new CustomEvent("ks_kru_log_dump"));
      setTimeout(() => { if (!answered) { window.removeEventListener("ks_kru_log_dump_result", onResult); finish([]); } }, 800);
    };
    document.getElementById("ks-crew-card").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-crew-action]");
      if (!btn || btn.disabled) return;
      const action = btn.dataset.crewAction;
      const id = btn.dataset.crewId;
      if (action === "pin" && id) togglePinCrew(id, btn.dataset.crewNama || "");
      else if (action === "ajak" && id) crewAction(`ajak:${id}`, { aksi: "ajak", teman: id });
      else if ((action === "turunkan" || action === "batal") && id) {
        // Turunkan/Batal manual = sengaja, jadi lepas pin agar tidak langsung diajak ulang
        unpinCrewByName(btn.dataset.crewNama || "");
        crewAction(`${action}:${id}`, { aksi: "turun", id });
      }
      else if (action === "turun-self") crewAction("turun-self", { aksi: "turun" });
    });
    fetchCrewState(true);

    const lobbyUrlInput = document.getElementById("ks-lobby-server-url");
    if (lobbyUrlInput) {
      lobbyUrlInput.onchange = () => {
        lobbyState.serverUrl = lobbyUrlInput.value.trim() || DEFAULT_LOBBY_SERVER;
        try { localStorage.setItem(LOBBY_SERVER_KEY, lobbyState.serverUrl); } catch (_) {}
      };
    }
    const lobbyHostBtn = document.getElementById("ks-lobby-host-btn");
    if (lobbyHostBtn) {
      lobbyHostBtn.onclick = () => {
        if (lobbyState.active && lobbyState.role === "host") stopServerLobby();
        else startHostLobby();
      };
    }
    const lobbyJoinBtn = document.getElementById("ks-lobby-join-btn");
    const lobbyCodeInput = document.getElementById("ks-lobby-code-input");
    if (lobbyJoinBtn) {
      lobbyJoinBtn.onclick = () => {
        if (lobbyState.active && lobbyState.role === "guest") stopServerLobby();
        else joinServerLobby(lobbyCodeInput ? lobbyCodeInput.value : "");
      };
    }
    const lobbyScanBtn = document.getElementById("ks-lobby-scan-btn");
    if (lobbyScanBtn) {
      lobbyScanBtn.onclick = () => scanServerLobbies();
    }
    const lobbyHostInfo = document.getElementById("ks-lobby-host-info");
    if (lobbyHostInfo) {
      lobbyHostInfo.addEventListener("click", (e) => {
        const invBtn = e.target.closest("#ks-lobby-invite-btn");
        if (invBtn) {
          const sel = document.getElementById("ks-lobby-invite-select");
          if (sel && sel.value) inviteFriendToLobby(sel.value);
          return;
        }
        const decideBtn = e.target.closest("[data-lobby-decide]");
        if (decideBtn && lobbyState.code) {
          const name = decideBtn.dataset.lobbyName;
          const accept = decideBtn.dataset.lobbyDecide === "accept";
          if (name) decideLobbyMember(lobbyState.code, name, accept);
        }
      });
    }
    const handleGuestLobbyClick = async (e) => {
      const acceptInv = e.target.closest("[data-lobby-accept-invite]");
      if (acceptInv) {
        const code = acceptInv.dataset.lobbyAcceptInvite;
        if (!code) return;
        if (lobbyCodeInput) lobbyCodeInput.value = code;
        if (!lobbyState.active) joinServerLobby(code); // terima undangan = join (dapat kursi / antre)
        return;
      }
      const rejectInv = e.target.closest("[data-lobby-reject-invite]");
      if (rejectInv) {
        const code = rejectInv.dataset.lobbyRejectInvite;
        if (code) {
          await lobbyApiRequest(`/api/mancing-lobby/${encodeURIComponent(code)}/leave`, "POST", { role: "guest", name: getMyCrewName() });
          scanServerLobbies();
        }
        return;
      }
      const pick = e.target.closest("[data-lobby-pick]");
      if (!pick) return;
      const code = pick.dataset.lobbyPick;
      if (lobbyCodeInput) lobbyCodeInput.value = code;
      joinServerLobby(code);
    };
    const lobbyInvitesEl = document.getElementById("ks-lobby-invites");
    if (lobbyInvitesEl) lobbyInvitesEl.addEventListener("click", handleGuestLobbyClick);
    const lobbyGuestInfo = document.getElementById("ks-lobby-guest-info");
    if (lobbyGuestInfo) lobbyGuestInfo.addEventListener("click", handleGuestLobbyClick);
    renderLobbyPanel();
    restoreLobbySession();

    const justGoUmpanSel = document.getElementById("ks-justgo-umpan");
    if (justGoUmpanSel) {
      justGoUmpanSel.onchange = (e) => {
        if (VALID_JUSTGO_UMPAN.has(e.target.value)) {
          requestPlanChange({ type: "bait", value: e.target.value });
        }
      };
    }
    const btnJustGoCelup = document.getElementById("ks-justgo-mode-celup");
    if (btnJustGoCelup) {
      btnJustGoCelup.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "castMode", value: "celup" });
      };
    }
    const btnJustGoLempar = document.getElementById("ks-justgo-mode-lempar");
    if (btnJustGoLempar) {
      btnJustGoLempar.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "castMode", value: "lempar" });
      };
    }
    const btnTernakNormal = document.getElementById("ks-ternak-mode-normal");
    if (btnTernakNormal) {
      btnTernakNormal.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "ternakMode", value: "normal" });
      };
    }
    const btnTernakAgresif = document.getElementById("ks-ternak-mode-agresif");
    if (btnTernakAgresif) {
      btnTernakAgresif.onclick = () => {
        if (!pancingProfile.loaded) return;
        requestPlanChange({ type: "ternakMode", value: "agresif" });
      };
    }
    const ternakTargetInput = document.getElementById("ks-ternak-target");
    if (ternakTargetInput) {
      const commitTernakTarget = () => {
        const parsed = Math.round(Number(ternakTargetInput.value));
        const nextVal = Number.isFinite(parsed) && parsed >= 0 ? Math.min(999, parsed) : 5;
        mancingConfig.ternakTarget = nextVal;
        ternakTargetInput.value = String(nextVal);
        saveMancingSettings();
        updateMancingUI();
      };
      ternakTargetInput.onchange = commitTernakTarget;
      ternakTargetInput.onblur = commitTernakTarget;
    }

    const btnPlanCancel = document.getElementById("ks-plan-alert-cancel");
    if (btnPlanCancel) {
      btnPlanCancel.onclick = () => {
        pendingPlanChange = null;
        syncHudControlsFromConfig();
        updateMancingUI();
      };
    }
    const btnPlanConfirm = document.getElementById("ks-plan-alert-confirm");
    if (btnPlanConfirm) {
      btnPlanConfirm.onclick = () => {
        const next = pendingPlanChange;
        pendingPlanChange = null;
        if (next) commitPlanChange(next);
        else updateMancingUI();
      };
    }

    document.getElementById("ks-opt-natural").onchange = (e) => {
      mancingConfig.modeNatural = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-stop-rule").onchange = (e) => {
      if (VALID_STOP_RULES.has(e.target.value)) {
        mancingConfig.stopRule = e.target.value;
        stopStatusOverride = null;
        markSettingsCustomized();
      }
    };
    const rodCountSel = document.getElementById("ks-opt-rod-count");
    if (rodCountSel) {
      rodCountSel.onchange = (e) => {
        if (VALID_ROD_MODES.has(e.target.value)) {
          mancingConfig.rodCountMode = e.target.value;
          markSettingsCustomized();
        }
      };
    }
    const sellMethodSel = document.getElementById("ks-opt-sell-method");
    if (sellMethodSel) {
      sellMethodSel.onchange = (e) => {
        if (VALID_SELL_METHODS.has(e.target.value)) {
          mancingConfig.sellMethod = e.target.value;
          markSettingsCustomized();
        }
      };
    }
    const sellMinInput = document.getElementById("ks-opt-sell-min-price");
    if (sellMinInput) {
      const applyMinPrice = (raw) => {
        const parsed = parseFloat(String(raw ?? "").replace(",", "."));
        if (Number.isFinite(parsed) && parsed >= 0) {
          mancingConfig.sellMinPrice = roundCoin(Math.min(100, parsed));
          markSettingsCustomized();
        }
      };
      sellMinInput.onchange = (e) => applyMinPrice(e.target.value);
      sellMinInput.oninput = (e) => applyMinPrice(e.target.value);
    }
    document.getElementById("ks-opt-auto-umpan").onchange = (e) => {
      if (isTernakAgresifMode()) {
        e.target.checked = true;
        mancingConfig.autoUmpan = true;
        return;
      }
      mancingConfig.autoUmpan = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-auto-upgrade").onchange = (e) => {
      mancingConfig.autoUpgrade = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-jaring-lampu").onchange = (e) => {
      mancingConfig.autoJaring = e.target.checked;
      mancingConfig.autoLampu = e.target.checked;
      markSettingsCustomized();
    };
    const autoKulkasChk = document.getElementById("ks-opt-auto-kulkas");
    if (autoKulkasChk) {
      autoKulkasChk.onchange = (e) => {
        mancingConfig.autoPindahKulkas = e.target.checked;
        if (mancingConfig.autoPindahKulkas) {
          kulkasNoFridge = false;
          lastAutoKulkasAttempt = 0;
          if (pancingProfile.tasIkan > 0) maybeAutoMoveTasToKulkas();
        }
        saveMancingSettings();
        updateMancingUI();
      };
    }
    const smartTasChk = document.getElementById("ks-opt-smart-tas");
    if (smartTasChk) {
      smartTasChk.onchange = (e) => {
        mancingConfig.smartTas = e.target.checked;
        if (mancingConfig.smartTas) {
          lastSmartTasAttempt = 0;
          if (pancingProfile.tasIkan >= pancingProfile.tasMaks) maybeSmartTasTrim();
        }
        saveMancingSettings();
        updateMancingUI();
      };
    }

    renderIkanPanel = function () {
      const summaryEl = document.getElementById("ks-ikan-summary");
      const statusEl = document.getElementById("ks-ikan-action-status");
      const tasTitleEl = document.getElementById("ks-tas-title");
      const tasListEl = document.getElementById("ks-tas-list");
      const selAllBtn = document.getElementById("ks-tas-select-all");
      const btnSellSel = document.getElementById("ks-tas-sell-sel");
      const btnSellAll = document.getElementById("ks-tas-sell-all");
      const btnEatSel = document.getElementById("ks-tas-eat-sel");
      const btnEatAll = document.getElementById("ks-tas-eat-all");
      const btnToKulkas = document.getElementById("ks-tas-to-kulkas");
      const kulkasBadge = document.getElementById("ks-kulkas-badge");
      const kulkasListEl = document.getElementById("ks-kulkas-list");
      const btnTakeSel = document.getElementById("ks-kulkas-take-sel");
      const btnTakeAll = document.getElementById("ks-kulkas-take-all");
      const btnTrash = document.getElementById("ks-kulkas-trash");
      const bagRow = document.getElementById("ks-bag-ikan-row");
      const bagLabel = document.getElementById("ks-bag-ikan-label");
      const btnBagSell = document.getElementById("ks-bag-sell-ikan");
      if (!tasListEl || !kulkasListEl) return;

      const tasIsi = getInventoryTasIkan();
      const selectableItems = tasIsi.filter(i => getTasFishId(i) !== "");
      const validIds = new Set(selectableItems.map(getTasFishId));
      for (const id of Array.from(kulkasState.selectedTasIds)) {
        if (!validIds.has(id)) kulkasState.selectedTasIds.delete(id);
      }

      const freshItems = kulkasState.isi.filter(i => i && !i.basi && i.qty > 0);
      const basiCount = kulkasState.isi.filter(i => i && i.basi).reduce((s, i) => s + (i.qty || 0), 0);
      const kulkasIkanQty = freshItems.filter(i => i.bahan === "ikan").reduce((s, i) => s + (i.qty || 0), 0);
      const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);

      if (summaryEl) {
        summaryEl.textContent = `Tas: ${pancingProfile.tasIkan}/${pancingProfile.tasMaks} · Jual: ${pancingProfile.jualHariIni}/${pancingProfile.jualMaks} · Kulkas: ${kulkasState.loaded ? `${kulkasIkanQty} ikan` : "-"}`;
      }
      if (statusEl) {
        if (kulkasState.statusText) {
          statusEl.style.display = "block";
          statusEl.textContent = kulkasState.statusText;
          statusEl.style.color = kulkasState.statusColor || "#d1d5db";
        } else {
          statusEl.style.display = "none";
        }
      }

      if (tasTitleEl) tasTitleEl.textContent = `🎒 Inventory Tas (${tasIsi.length}/${pancingProfile.tasMaks})`;
      if (selAllBtn) {
        const allSelected = selectableItems.length > 0 && selectableItems.every(i => kulkasState.selectedTasIds.has(getTasFishId(i)));
        selAllBtn.textContent = allSelected ? "Batal Pilih" : "Pilih Semua";
        selAllBtn.disabled = selectableItems.length === 0 || kulkasState.busy;
      }

      const prevTasScrollTop = tasListEl.scrollTop;
      if (tasIsi.length === 0) {
        tasListEl.innerHTML = `<div style="color: #9ca3af; font-size: 10px; text-align: center; padding: 8px 0;">Tas ikan kosong</div>`;
      } else {
        const rowsHtml = tasIsi.map((item) => {
          const fishId = getTasFishId(item);
          const checked = fishId && kulkasState.selectedTasIds.has(fishId) ? "checked" : "";
          const disabledAttr = kulkasState.busy || !fishId ? "disabled" : "";
          const koinStr = (Number(item.hargaMilli || 0) / 1000).toFixed(2);
          const gramStr = typeof formatGram === "function" ? formatGram(item.gram) : `${item.gram || 0}g`;
          return `<label class="ks-ikan-row">` +
            `<span style="display:flex;align-items:center;gap:6px;min-width:0;">` +
              `<input type="checkbox" class="ks-tas-chk" data-lempar-id="${escapeHtml(fishId)}" ${checked} ${disabledAttr}>` +
              `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#f3f4f6;">${escapeHtml(item.nama)} <span style="color:#9ca3af;">(${escapeHtml(gramStr)})</span></span>` +
            `</span>` +
            `<b style="color:#4ade80;flex-shrink:0;">+${koinStr}</b>` +
          `</label>`;
        });
        if (selectableItems.length === 0 && kulkasState.dailyLoading) {
          rowsHtml.unshift(`<div style="color: #2dd4bf; font-size: 9.6px; text-align: center; padding: 2px 0 4px;">Memuat ID ikan...</div>`);
        } else if (selectableItems.length === 0 && kulkasState.dailyError) {
          rowsHtml.unshift(`<div style="color: #f87171; font-size: 9.6px; text-align: center; padding: 2px 0 4px;">⚠️ ${escapeHtml(kulkasState.dailyError)} · Klik Refresh</div>`);
        } else if (selectableItems.length === 0 && kulkasState.dailyLoaded && !kulkasState.hasDailyIkanLaut) {
          rowsHtml.unshift(`<div style="color: #f59e0b; font-size: 9.6px; text-align: center; padding: 2px 0 4px;">ℹ️ Perlu rumah (menu Harian) untuk pilih/jual ikan tas</div>`);
        }
        tasListEl.innerHTML = rowsHtml.join("");
        tasListEl.scrollTop = prevTasScrollTop;
      }

      const selCount = kulkasState.selectedTasIds.size;
      if (btnSellSel) {
        btnSellSel.disabled = kulkasState.busy || selCount === 0 || sisaJual <= 0;
        btnSellSel.textContent = selCount > 0 ? `💰 Jual Dipilih (${selCount})` : "💰 Jual Dipilih";
      }
      if (btnSellAll) btnSellAll.disabled = kulkasState.busy || selectableItems.length === 0 || sisaJual <= 0;
      if (btnEatSel) {
        btnEatSel.disabled = kulkasState.busy || selCount === 0;
        btnEatSel.textContent = selCount > 0 ? `🔥 Makan Dipilih (${selCount})` : "🔥 Makan Dipilih";
      }
      if (btnEatAll) btnEatAll.disabled = kulkasState.busy || selectableItems.length === 0;
      if (btnToKulkas) btnToKulkas.disabled = kulkasState.busy || tasIsi.length === 0 || (kulkasState.loaded && !kulkasState.kulkas);

      if (kulkasBadge) {
        if (kulkasState.loading) {
          kulkasBadge.textContent = "Memuat...";
          kulkasBadge.style.color = "#2dd4bf";
        } else if (kulkasState.error) {
          kulkasBadge.textContent = "Error";
          kulkasBadge.style.color = "#f87171";
        } else if (!kulkasState.loaded) {
          kulkasBadge.textContent = "Belum dimuat";
          kulkasBadge.style.color = "#9ca3af";
        } else if (!kulkasState.kulkas) {
          kulkasBadge.textContent = "Belum ada kulkas";
          kulkasBadge.style.color = "#f59e0b";
        } else {
          kulkasBadge.textContent = `Awet ${kulkasState.awetHari} hari`;
          kulkasBadge.style.color = "#67e8f9";
        }
      }

      const groupedKulkas = new Map();
      for (const item of freshItems) {
        const cur = groupedKulkas.get(item.bahan) || { bahan: item.bahan, qty: 0, sisaHari: 99 };
        cur.qty += Number(item.qty || 0);
        cur.sisaHari = Math.min(cur.sisaHari, Number(item.sisaHari ?? 99));
        groupedKulkas.set(item.bahan, cur);
      }

      if (kulkasState.error) {
        kulkasListEl.innerHTML = `<div style="color:#f87171;font-size:10px;text-align:center;padding:8px 0;">${escapeHtml(kulkasState.error)}</div>`;
      } else if (!kulkasState.loaded) {
        kulkasListEl.innerHTML = `<div style="color:#9ca3af;font-size:10px;text-align:center;padding:8px 0;">Klik Refresh untuk memuat kulkas</div>`;
      } else if (!kulkasState.kulkas) {
        kulkasListEl.innerHTML = `<div style="color:#f59e0b;font-size:10px;text-align:center;padding:8px 0;">Kulkas belum terpasang di rumah. Pasang lewat Tata Rumah.</div>`;
      } else if (groupedKulkas.size === 0 && basiCount === 0) {
        kulkasListEl.innerHTML = `<div style="color:#9ca3af;font-size:10px;text-align:center;padding:8px 0;">Kulkas masih kosong</div>`;
      } else {
        const rows = Array.from(groupedKulkas.values()).map((g) => {
          const checked = kulkasState.selectedKulkasBahans.has(g.bahan) ? "checked" : "";
          const label = g.bahan === "ikan" ? "🐟 Ikan" : escapeHtml(g.bahan);
          const awetText = g.sisaHari <= 1 ? "Basi besok" : `${g.sisaHari}h lagi`;
          return `<label class="ks-ikan-row">` +
            `<span style="display:flex;align-items:center;gap:6px;">` +
              `<input type="checkbox" class="ks-kulkas-chk" data-bahan="${escapeHtml(g.bahan)}" ${checked} ${kulkasState.busy ? "disabled" : ""}>` +
              `<span style="color:#f3f4f6;font-weight:700;">${label} × ${g.qty}</span>` +
            `</span>` +
            `<span style="color:${g.sisaHari <= 1 ? "#fbbf24" : "#9ca3af"};">${awetText}</span>` +
          `</label>`;
        });
        if (basiCount > 0) {
          rows.push(`<div style="color:#f87171;font-size:9.8px;padding:3px 6px;">⚠️ ${basiCount} bahan basi di kulkas</div>`);
        }
        kulkasListEl.innerHTML = rows.join("");
      }

      const kulkasSelCount = Array.from(kulkasState.selectedKulkasBahans).filter(b => groupedKulkas.has(b)).length;
      if (btnTakeSel) btnTakeSel.disabled = kulkasState.busy || kulkasSelCount === 0;
      if (btnTakeAll) btnTakeAll.disabled = kulkasState.busy || kulkasIkanQty <= 0;
      if (btnTrash) {
        btnTrash.style.display = basiCount > 0 ? "block" : "none";
        btnTrash.disabled = kulkasState.busy || basiCount === 0;
      }
      if (bagRow && bagLabel && btnBagSell) {
        if (kulkasState.bagIkan && kulkasState.bagIkan.qty > 0) {
          bagRow.style.display = "flex";
          const perUnit = (Number(kulkasState.bagIkan.sellMilli || 0) / 1000).toFixed(2);
          bagLabel.textContent = `🧺 Tas Harian: ${kulkasState.bagIkan.qty} ikan (+${perUnit}/ekor)`;
          btnBagSell.disabled = kulkasState.busy;
        } else {
          bagRow.style.display = "none";
        }
      }
    }
    window.__KS_RENDER_IKAN_PANEL = renderIkanPanel;

    const btnIkanRefresh = document.getElementById("ks-ikan-refresh");
    if (btnIkanRefresh) {
      btnIkanRefresh.onclick = () => {
        fetchPancingData(true);
        fetchKulkasData(true, true);
      };
    }
    const btnTasSelectAll = document.getElementById("ks-tas-select-all");
    if (btnTasSelectAll) {
      btnTasSelectAll.onclick = () => {
        const selectableItems = getInventoryTasIkan().filter(i => getTasFishId(i) !== "");
        const allSelected = selectableItems.length > 0 && selectableItems.every(i => kulkasState.selectedTasIds.has(getTasFishId(i)));
        kulkasState.selectedTasIds.clear();
        if (!allSelected) {
          selectableItems.forEach(i => kulkasState.selectedTasIds.add(getTasFishId(i)));
        }
        renderIkanPanel();
      };
    }
    const panelIkan = document.getElementById("ks-panel-ikan");
    if (panelIkan) {
      panelIkan.addEventListener("change", (e) => {
        const tasChk = e.target.closest(".ks-tas-chk");
        if (tasChk) {
          const id = String(tasChk.dataset.lemparId || "").trim();
          if (id) {
            if (tasChk.checked) kulkasState.selectedTasIds.add(id);
            else kulkasState.selectedTasIds.delete(id);
            renderIkanPanel();
          }
          return;
        }
        const kulkasChk = e.target.closest(".ks-kulkas-chk");
        if (kulkasChk) {
          const bahan = kulkasChk.dataset.bahan;
          if (bahan) {
            if (kulkasChk.checked) kulkasState.selectedKulkasBahans.add(bahan);
            else kulkasState.selectedKulkasBahans.delete(bahan);
            renderIkanPanel();
          }
        }
      });
    }
    const bindClick = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    bindClick("ks-tas-sell-sel", () => {
      const items = getInventoryTasIkan().filter(i => {
        const id = getTasFishId(i);
        return id && kulkasState.selectedTasIds.has(id);
      });
      runTasBatchAction("jual", items);
    });
    bindClick("ks-tas-sell-all", () => {
      const items = getInventoryTasIkan().filter(i => getTasFishId(i) !== "");
      runTasBatchAction("jual", items);
    });
    bindClick("ks-tas-eat-sel", () => {
      const items = getInventoryTasIkan().filter(i => {
        const id = getTasFishId(i);
        return id && kulkasState.selectedTasIds.has(id);
      });
      runTasBatchAction("makan", items);
    });
    bindClick("ks-tas-eat-all", () => {
      const items = getInventoryTasIkan().filter(i => getTasFishId(i) !== "");
      runTasBatchAction("makan", items);
    });
    bindClick("ks-tas-to-kulkas", () => {
      moveTasToKulkas();
    });
    bindClick("ks-kulkas-take-sel", () => {
      const grouped = new Map();
      for (const item of kulkasState.isi) {
        if (!item || item.basi || item.qty <= 0) continue;
        if (kulkasState.selectedKulkasBahans.has(item.bahan)) {
          grouped.set(item.bahan, (grouped.get(item.bahan) || 0) + item.qty);
        }
      }
      const list = Array.from(grouped.entries()).map(([bahan, qty]) => ({ bahan, qty }));
      if (list.length > 0) runKulkasAction("ambil", list);
    });
    bindClick("ks-kulkas-take-all", () => {
      const qty = kulkasState.isi
        .filter(i => i && !i.basi && i.bahan === "ikan" && i.qty > 0)
        .reduce((s, i) => s + i.qty, 0);
      if (qty > 0) runKulkasAction("ambil", [{ bahan: "ikan", qty }]);
    });
    bindClick("ks-kulkas-trash", () => runKulkasAction("buang"));
    bindClick("ks-bag-sell-ikan", () => {
      if (kulkasState.bagIkan?.qty > 0) sellDailyBagIkan(kulkasState.bagIkan.qty);
    });
    document.getElementById("ks-opt-auto-navigasi").onchange = (e) => {
      mancingConfig.autoNavigasi = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-celup").onchange = (e) => {
      mancingConfig.autoCelup = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-sentak").onchange = (e) => {
      mancingConfig.autoSentak = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-gulung").onchange = (e) => {
      mancingConfig.autoGulung = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-simpan").onchange = (e) => {
      mancingConfig.autoSimpan = e.target.checked;
      markSettingsCustomized();
    };
    document.getElementById("ks-opt-jual-penuh").onchange = (e) => {
      mancingConfig.autoJualTasPenuh = e.target.checked;
      mancingConfig.autoJualSampah = e.target.checked;
      markSettingsCustomized();
    };

    // Ambil data profil harian awal begitu HUD terpasang
    fetchPancingData(false);
  }

  function updateMancingUI() {
    const btn = document.getElementById("ks-mancing-start-btn");
    const countEl = document.getElementById("ks-mancing-count");
    const lastEl = document.getElementById("ks-mancing-last");
    const statusEl = document.getElementById("ks-mancing-status");
    const sonarInfoEl = document.getElementById("ks-mancing-sonar-info");

    const statHariIniEl = document.getElementById("ks-stat-hari-ini");
    const statTasEl = document.getElementById("ks-stat-tas");
    const statJualEl = document.getElementById("ks-stat-jual");
    const statSaldoEl = document.getElementById("ks-stat-saldo");
    const statKapalEl = document.getElementById("ks-stat-kapal");
    const statFiturKapalEl = document.getElementById("ks-stat-fitur-kapal");
    const statJoranEl = document.getElementById("ks-stat-joran");
    const statUmpanEl = document.getElementById("ks-stat-umpan");

    if (pancingProfile.loaded) {
      if (statHariIniEl) {
        statHariIniEl.textContent = `${pancingProfile.lempar}`;
      }
      if (statTasEl) {
        statTasEl.textContent = `${pancingProfile.tasIkan}/${pancingProfile.tasMaks}`;
        statTasEl.style.color = pancingProfile.tasIkan >= pancingProfile.tasMaks ? "#ef4444" : "#4ade80";
      }
      if (statJualEl) {
        const sisaJual = Math.max(0, pancingProfile.jualMaks - pancingProfile.jualHariIni);
        statJualEl.textContent = `${pancingProfile.jualHariIni}/${pancingProfile.jualMaks}`;
        statJualEl.style.color = sisaJual === 0 ? "#f59e0b" : "#fbbf24";
      }
      if (statSaldoEl) {
        statSaldoEl.textContent = `${pancingProfile.saldoKoin.toFixed(2)} koin`;
      }
      if (statKapalEl) {
        const jarakText = pancingProfile.lepasM > 0 ? `+${pancingProfile.lepasM}m lepas` : "Teluk (0m lepas)";
        statKapalEl.textContent = `${pancingProfile.kapalNama} · ${jarakText}`;
      }
      if (statFiturKapalEl) {
        const fiturRow = document.getElementById("ks-stat-fitur-row");
        const hasAnyFeature = Boolean(pancingProfile.hasJaring || pancingProfile.hasLampu);
        if (fiturRow) fiturRow.style.display = hasAnyFeature ? "flex" : "none";
        const jaringText = pancingProfile.hasJaring
          ? `Jaring ${pancingProfile.jaringSisa}/${pancingProfile.jaringHarian}`
          : "";
        const lampuText = pancingProfile.hasLampu ? "Lampu Ada" : "";
        statFiturKapalEl.textContent = [jaringText, lampuText].filter(Boolean).join(" · ") || "Tanpa Fitur";
        statFiturKapalEl.style.color = hasAnyFeature ? "#4ade80" : "#94a3b8";
      }
      if (statJoranEl) {
        statJoranEl.textContent = pancingProfile.joranNama || pancingProfile.joranId;
      }
      if (statUmpanEl) {
        const activeType = getEquippedUmpanType();
        const labelMap = {
          "umpan-ikan": "Ikan Kecil Hidup",
          "umpan-cumi": "Potongan Cumi",
          "umpan-udang": "Udang Hidup",
          "umpan-cacing": "Cacing Laut"
        };
        const apiEntry = Array.isArray(pancingProfile.umpanList)
          ? pancingProfile.umpanList.find(u => u.id === activeType)
          : null;
        const domStok = getUmpanStok();
        const stok = domStok >= 0 ? domStok : (apiEntry?.stok ?? 0);
        const nama = apiEntry?.nama || labelMap[activeType] || activeType;
        statUmpanEl.textContent = `${nama} (${stok})`;
        statUmpanEl.style.color = stok <= 0 ? "#f87171" : "#f3f4f6";
      }
    }

    if (sonarInfoEl) {
      const sonar = getSonarData();
      sonarInfoEl.textContent = formatSonarText(sonar);
    }
    renderSonarRamaiSpots();

    renderMancingPlan();
    renderCrewPanel();

    const hud = document.getElementById("ks-mancing-hud");
    if (hud) {
      const jaringWrap = document.getElementById("ks-opt-jaring-lampu-wrap");
      const noBoatExtras = pancingProfile.loaded && !pancingProfile.hasJaring && !pancingProfile.hasLampu;
      if (jaringWrap) {
        jaringWrap.style.display = noBoatExtras ? "none" : "flex";
      }

      const featureInputs = hud.querySelectorAll('input[type="checkbox"], input[type="number"], select');
      featureInputs.forEach((input) => {
        const noBoatSupport = input.id === "ks-opt-jaring-lampu" && noBoatExtras;
        const lockAutoUmpan = input.id === "ks-opt-auto-umpan" && isTernakAgresifMode();
        const locked = !pancingProfile.loaded || noBoatSupport || lockAutoUmpan;
        input.disabled = locked;
        if (noBoatSupport) input.checked = false;
        if (lockAutoUmpan) {
          mancingConfig.autoUmpan = true;
          input.checked = true;
        }
        if (input.parentElement) {
          if (input.tagName === "SELECT" || input.type === "number") {
            input.style.opacity = locked ? "0.55" : "1";
            input.style.cursor = locked ? "not-allowed" : (input.type === "number" ? "text" : "pointer");
          } else {
            input.parentElement.style.opacity = locked ? "0.55" : "1";
            input.parentElement.style.cursor = locked ? "not-allowed" : "pointer";
          }
        }
      });

      const sellMinWrap = document.getElementById("ks-sell-min-wrap");
      if (sellMinWrap) {
        sellMinWrap.style.display = mancingConfig.sellMethod === "above-min" ? "flex" : "none";
      }

      const rodWrap = document.getElementById("ks-rod-count-wrap");
      const rodSel = document.getElementById("ks-opt-rod-count");
      if (rodWrap) {
        const boatMax = Math.max(1, Math.min(3, Math.round(Number(pancingProfile.joranMaks)) || 1));
        const showRodSetting = pancingProfile.loaded && boatMax > 1 && mancingConfig.strategiUmpan !== "numpang";
        rodWrap.style.display = showRodSetting ? "block" : "none";
        if (rodSel) {
          const opt2 = rodSel.querySelector('option[value="2"]');
          const opt3 = rodSel.querySelector('option[value="3"]');
          if (opt2) opt2.disabled = boatMax < 2;
          if (opt3) {
            opt3.disabled = boatMax < 3;
            opt3.style.display = boatMax >= 3 ? "" : "none";
          }
          if (mancingConfig.rodCountMode === "3" && boatMax < 3) {
            rodSel.value = "2";
          }
        }
      }

      const justGoOpts = document.getElementById("ks-just-go-opts");
      if (justGoOpts) {
        justGoOpts.style.display = mancingConfig.strategiUmpan === "just-go" ? "flex" : "none";
      }
      const justGoCastButtons = [
        { el: document.getElementById("ks-justgo-mode-celup"), key: "celup" },
        { el: document.getElementById("ks-justgo-mode-lempar"), key: "lempar" }
      ];
      justGoCastButtons.forEach(({ el, key }) => {
        if (!el) return;
        const active = mancingConfig.justGoCastMode === key;
        el.disabled = !pancingProfile.loaded;
        el.style.opacity = !pancingProfile.loaded ? "0.55" : "1";
        el.style.cursor = !pancingProfile.loaded ? "not-allowed" : "pointer";
        el.ariaPressed = String(active);
      });

      const ternakOpts = document.getElementById("ks-ternak-opts");
      if (ternakOpts) {
        ternakOpts.style.display = mancingConfig.strategiUmpan === "ternak-ikan" ? "flex" : "none";
      }
      const ternakModeButtons = [
        { el: document.getElementById("ks-ternak-mode-normal"), key: "normal" },
        { el: document.getElementById("ks-ternak-mode-agresif"), key: "agresif" }
      ];
      ternakModeButtons.forEach(({ el, key }) => {
        if (!el) return;
        const active = mancingConfig.ternakMode === key;
        el.disabled = !pancingProfile.loaded;
        el.style.opacity = !pancingProfile.loaded ? "0.55" : "1";
        el.style.cursor = !pancingProfile.loaded ? "not-allowed" : "pointer";
        el.ariaPressed = String(active);
      });

      const tplButtons = [
        { el: document.getElementById("ks-tpl-just-go"), key: "just-go" },
        { el: document.getElementById("ks-tpl-cumi"), key: "cumi" },
        { el: document.getElementById("ks-tpl-ternak"), key: "ternak-ikan" },
        { el: document.getElementById("ks-tpl-laut-lepas"), key: "laut-lepas" }
      ];
      tplButtons.forEach(({ el, key }) => {
        if (!el) return;
        const active = mancingConfig.strategiUmpan === key;
        el.disabled = !pancingProfile.loaded;
        el.style.opacity = !pancingProfile.loaded ? "0.55" : "1";
        el.style.cursor = !pancingProfile.loaded ? "not-allowed" : "pointer";
        el.ariaPressed = String(active);
      });

      const tplBadge = document.getElementById("ks-tpl-badge");
      const tplDesc = document.getElementById("ks-tpl-desc");
      if (tplBadge) {
        if (!mancingConfig.strategiUmpan) {
          tplBadge.textContent = "Wajib pilih";
          tplBadge.style.color = "#f59e0b";
        } else {
          const baseName = mancingConfig.strategiUmpan === "just-go"
            ? "Gas Aja"
            : mancingConfig.strategiUmpan === "cumi"
            ? "Cumi"
            : mancingConfig.strategiUmpan === "laut-lepas"
            ? "Laut Lepas"
            : mancingConfig.strategiUmpan === "numpang"
            ? "Numpang"
            : mancingConfig.ternakMode === "agresif"
            ? "Ternak Agresif"
            : "Ternak Umpan";
          tplBadge.textContent = mancingConfig.templateCustom ? `${baseName} · Custom` : `${baseName} ✓`;
          tplBadge.style.color = mancingConfig.templateCustom ? "#fbbf24" : "#4ade80";
        }
      }
      if (tplDesc) {
        if (mancingConfig.strategiUmpan === "just-go") {
          const baitLabel = getUmpanShortName(mancingConfig.justGoUmpan);
          const castLabel = mancingConfig.justGoCastMode === "lempar" ? "Lempar" : "Celup";
          tplDesc.textContent = `↳ ${baitLabel} · ${castLabel} · Jual Semua (> modal umpan).`;
        } else if (mancingConfig.strategiUmpan === "cumi") {
          tplDesc.textContent = "↳ Langsung pakai Cumi ke ≥25m (Celup · Jual Semua).";
        } else if (mancingConfig.strategiUmpan === "ternak-ikan") {
          const tVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
          tplDesc.textContent = mancingConfig.ternakMode === "agresif"
            ? (tVal > 0
              ? `↳ Cacing dangkal (2–10m) ➔ kumpul ${tVal} umpan-ikan lalu stop; non-umpan jual (> modal)/simpan agar tak rugi.`
              : "↳ Cacing dangkal (2–10m) ➔ terus kumpul umpan-ikan; non-umpan jual (> modal)/simpan agar tak rugi.")
            : `↳ Cacing dangkal (2–10m) ➔ kumpul ${getTernakBatchTarget()} umpan-ikan ➔ ≥25m (2.3×).`;
        } else if (mancingConfig.strategiUmpan === "numpang") {
          const st = readNumpangState();
          tplDesc.textContent = st.aboard
            ? `↳ Ikut kapal ${st.kaptenNama || "teman"} · Umpan-ikan/Cumi · Celup · kemudi oleh kapten.`
            : "↳ Tunggu ajakan teman ➔ auto Naik ➔ Celup di kapalnya (tidak melempar dari perahu sendiri).";
        } else if (mancingConfig.strategiUmpan === "laut-lepas") {
          const ready = getLautLepasReadiness();
          const syarat = ready.isNumpang
            ? "Numpang kapal kapten"
            : ready.ready
            ? `${ready.kapalNama || "Kapal"} & Joran Samudra siap`
            : `Kurang: ${[!ready.kapalOk ? LAUT_LEPAS_KAPAL_LABEL : "", !ready.joranOk ? "Joran samudra" : ""].filter(Boolean).join(" + ")}`;
          tplDesc.textContent = `↳ Umpan-ikan ➔ fallback Cumi · laut lepas ≥${LAUT_LEPAS_TARGET_DEPTH}m (marlin/layaran/tuna) · ${syarat}.`;
        } else {
          tplDesc.textContent = "Pilih template di atas untuk langsung mengisi Settings.";
        }
      }

      const stopRuleSel = document.getElementById("ks-opt-stop-rule");
      const maxSell = pancingProfile.jualMaks || 30;
      const maxTotal = maxSell + (pancingProfile.tasMaks || 20);
      if (stopRuleSel) {
        const optAll = stopRuleSel.querySelector('option[value="all-full"]');
        const optSell = stopRuleSel.querySelector('option[value="sell-full"]');
        if (optAll) optAll.textContent = `Jual + Tas Penuh (${maxTotal}/${maxTotal})`;
        if (optSell) optSell.textContent = `Jatah Jual Habis (${maxSell}/${maxSell})`;
      }

      const summaryEl = document.getElementById("ks-settings-summary");
      if (summaryEl) {
        const minStr = roundCoin(mancingConfig.sellMinPrice).toFixed(2);
        const lootText = mancingConfig.sellMethod === "above-min"
          ? `Jual ikan >= ${minStr} koin, sisanya Simpan`
          : "Jadikan umpan bila ada, selain itu Jual semua";
        const stopText = mancingConfig.stopRule === "sell-full"
          ? `stop ${maxSell}/${maxSell} jual`
          : mancingConfig.stopRule === "bait-empty"
          ? "lanjut sampai umpan habis"
          : `stop ${maxTotal}/${maxTotal} penuh`;
        summaryEl.textContent = `${lootText} · ${stopText}.`;
      }

      const autoUmpanWrap = document.getElementById("ks-opt-auto-umpan-wrap");
      if (autoUmpanWrap) {
        const buyBaitName = mancingConfig.strategiUmpan === "ternak-ikan"
          ? "Cacing Laut"
          : getUmpanShortName(getActiveSelectedBait());
        autoUmpanWrap.title = isTernakAgresifMode()
          ? "Terkunci Aktif: mode Ternak Agresif selalu mengaktifkan Auto Umpan untuk membeli Cacing Laut saat stok habis."
          : mancingConfig.strategiUmpan === "ternak-ikan"
          ? "Opt-in (default mati): khusus mode Ternak selalu membeli Cacing Laut saat stok habis."
          : `Opt-in (default mati): otomatis membeli umpan terpilih (${buyBaitName}) saat stok habis.`;
      }
    }

    if (btn) {
      btn.dataset.action = mancingConfig.autoMancing ? "stop" : "";
      if (!pancingProfile.loaded) {
        if (pancingProfile.loading) {
          btn.disabled = true;
          btn.textContent = "Memuat...";



          updateStatusMsg("Mengambil Status...", "Membaca data /api/pancing sebelum fitur aktif...", "#2dd4bf");
        } else if (pancingProfile.loadError) {
          btn.disabled = false;
          btn.textContent = "Muat Ulang";



          updateStatusMsg("Gagal Memuat Status", pancingProfile.loadError, "#fbbf24");
        } else {
          btn.disabled = true;
          btn.textContent = "Menunggu...";



        }
      } else if (!mancingConfig.strategiUmpan && !mancingConfig.autoMancing) {
        btn.disabled = true;
        btn.textContent = "Pilih Preset";



        updateStatusMsg("Pilih Template Mancing", "Klik template Gas Aja, Cumi, atau Ternak sebelum mulai.", "#fbbf24");
      } else if (mancingConfig.autoMancing) {
        btn.disabled = false;

        btn.textContent = "Stop";



      } else {
        btn.disabled = false;

        btn.textContent = "Mulai";



        if (stopStatusOverride) {
          updateStatusMsg(stopStatusOverride.title, stopStatusOverride.detail, stopStatusOverride.color);
        } else if (statusEl) {
          updateStatusMsg("Siap Memancing", "Status terhubung. Tekan Mulai untuk otomatisasi.", "#2dd4bf");
        }
      }
    }

    const lastOneBtn = document.getElementById("ks-mancing-lastone-btn");
    if (lastOneBtn) {
      lastOneBtn.style.display = mancingConfig.autoMancing ? "inline-flex" : "none";
      lastOneBtn.setAttribute("data-armed", stopAfterCatch ? "true" : "false");
      lastOneBtn.textContent = stopAfterCatch ? "Last One ✓" : "Last One";
    }

    const planAlertEl = document.getElementById("ks-plan-change-alert");
    const planAlertMsgEl = document.getElementById("ks-plan-alert-msg");
    if (planAlertEl && planAlertMsgEl) {
      if (pendingPlanChange && mancingConfig.autoMancing) {
        const preview = describePendingPlanChange(
          pendingPlanChange,
          mancingConfig,
          pendingPlanChange.type === "bait"
            ? getOwnedBaitStock(pendingPlanChange.value)
            : pendingPlanChange.type === "template"
            ? getOwnedBaitStock(
                pendingPlanChange.value === "ternak-ikan"
                  ? "umpan-cacing"
                  : pendingPlanChange.value === "cumi" || usesIkanCumiBait(pendingPlanChange.value)
                  ? "umpan-cumi"
                  : mancingConfig.justGoUmpan
              )
            : getOwnedBaitStock(mancingConfig.justGoUmpan)
        );
        planAlertMsgEl.textContent = preview ? preview.detail : "";
        planAlertEl.style.display = preview ? "block" : "none";
      } else {
        planAlertEl.style.display = "none";
      }
    }

    const liveBadge = document.getElementById("ks-mancing-live-badge");
    if (liveBadge) {
      const isLastOne = Boolean(mancingConfig.autoMancing && stopAfterCatch);
      liveBadge.textContent = isLastOne ? "● LAST ONE" : mancingConfig.autoMancing ? "● LIVE" : "IDLE";
      liveBadge.setAttribute("data-live", mancingConfig.autoMancing && !isLastOne ? "true" : "false");
      liveBadge.setAttribute("data-last-one", isLastOne ? "true" : "false");
    }

    const modePill = document.getElementById("ks-mode-pill");
    if (modePill) {
      modePill.textContent = mancingConfig.modeNatural ? "Natural" : "Cepat";
    }

    const tabHistBtn = document.getElementById("ks-tab-history");
    if (tabHistBtn) {
      tabHistBtn.textContent = mancingStats.history.length > 0
        ? `Riwayat (${mancingStats.history.length})`
        : "Riwayat";
    }
    const tabIkanBtn = document.getElementById("ks-tab-ikan");
    if (tabIkanBtn) {
      tabIkanBtn.textContent = pancingProfile.tasIkan > 0
        ? `Ikan (${pancingProfile.tasIkan})`
        : "Ikan";
    }
    if (mancingConfig.activeTab === "ikan" && typeof renderIkanPanel === "function") {
      renderIkanPanel();
    }
    const tabSetBtn = document.getElementById("ks-tab-settings");
    if (tabSetBtn) {
      tabSetBtn.textContent = mancingConfig.templateCustom ? "Pengaturan •" : "Pengaturan";
    }

    const todayCatches = pancingProfile.loaded
      ? Math.max(pancingProfile.dapat || 0, mancingStats.catches)
      : mancingStats.catches;
    if (countEl) {
      countEl.textContent = `${todayCatches} ekor`;
    }
    const histCatchesEl = document.getElementById("ks-hist-catches");
    if (histCatchesEl) histCatchesEl.textContent = `${todayCatches}`;
    const histLossesEl = document.getElementById("ks-hist-losses");
    if (histLossesEl) histLossesEl.textContent = `${mancingStats.losses}`;

    const timeStats = computeMancingTimeStats(mancingStats.history);
    const primaryAvgMs = timeStats.avgWaitMs !== null ? timeStats.avgWaitMs : timeStats.avgDurationMs;
    const avgWaitMmSs = primaryAvgMs !== null ? formatWaitMmSs(primaryAvgMs) : "-";
    const avgTotalMmSs = timeStats.avgDurationMs !== null ? formatWaitMmSs(timeStats.avgDurationMs) : "-";
    const totalTimeLabel = timeStats.totalDurationMs > 0 ? formatDurationCompact(timeStats.totalDurationMs) : "";
    const avgTooltip = timeStats.sampleCount > 0
      ? `Rata-rata durasi tunggu: ${avgWaitMmSs} · Rata-rata total (+ adu tarik): ${avgTotalMmSs} · Total aktif hari ini: ${totalTimeLabel} (${timeStats.sampleCount} sampel)`
      : "Rata-rata durasi mancing akan muncul setelah tangkapan tercatat.";

    const mainAvgEl = document.getElementById("ks-main-avg-time");
    if (mainAvgEl) {
      mainAvgEl.textContent = avgWaitMmSs;
      mainAvgEl.title = avgTooltip;
    }
    const histAvgEl = document.getElementById("ks-hist-avg-time");
    if (histAvgEl) histAvgEl.textContent = avgWaitMmSs;
    const histAvgWaitEl = document.getElementById("ks-hist-avg-wait");
    if (histAvgWaitEl) {
      histAvgWaitEl.textContent = "";
    }
    const histAvgCard = document.getElementById("ks-hist-avg-card");
    if (histAvgCard) histAvgCard.title = avgTooltip;

    if (lastEl) {
      if (mancingStats.history.length > 0) {
        const itemsHtml = mancingStats.history.map((entry) => {
          if (typeof entry === "string") {
            return `<tr class="ks-hist-item"><td colspan="8" style="color:#e5e7eb;">${escapeHtml(entry)}</td></tr>`;
          }
          if (entry && entry.text) {
            return `<tr class="ks-hist-item"><td colspan="8" style="color:#e5e7eb;">${escapeHtml(entry.text)}</td></tr>`;
          }
          const row = formatHistoryRowData(entry);
          const isNeutralZero = row.profitVal === 0 && (entry.action === "Simpan" || !entry.isLoss);
          const profitColor = isNeutralZero ? "#9ca3af" : row.profitVal > 0 ? "#4ade80" : "#f87171";
          const actionColor = getHistoryActionColor(row.actionText, entry.isLoss);

          const catchClockFull = formatCatchClockFull(entry.caughtAt);
          const waitMinText = formatWaitMinutes(entry.waitMs);
          const durCompact = typeof entry.durationMs === "number" ? formatDurationCompact(entry.durationMs) : "";
          const tipParts = [row.lineText];
          if (catchClockFull) tipParts.push(`Waktu: ${catchClockFull}`);
          if (waitMinText) tipParts.push(`Durasi: ${waitMinText}`);
          if (durCompact) tipParts.push(`Total: ${durCompact}`);
          const rowTip = tipParts.join(" · ");

          return `<tr class="ks-hist-item" data-loss="${entry.isLoss ? "true" : "false"}" title="${escapeHtml(rowTip)}">` +
            `<td class="ks-h-time">${escapeHtml(row.timeText)}</td>` +
            `<td class="ks-h-wait">${escapeHtml(row.waitText)}</td>` +
            `<td class="ks-h-bait">${escapeHtml(row.baitText)}</td>` +
            `<td class="ks-h-name">${escapeHtml(row.nameText)}</td>` +
            `<td class="ks-h-weight">${escapeHtml(row.weightText)}</td>` +
            `<td class="ks-h-sell">${row.sellText}</td>` +
            `<td class="ks-h-profit" style="color:${profitColor};">${row.profitText}</td>` +
            `<td class="ks-h-act" style="color:${actionColor};">${escapeHtml(row.actionText)}</td>` +
          `</tr>`;
        }).join("");
        const totalBadge = totalTimeLabel
          ? `<span title="Total waktu aktif mancing hari ini (menunggu + adu tarik)" style="color:#fde68a;font-size:9.5px;font-weight:700;">Total aktif ${escapeHtml(totalTimeLabel)}</span>`
          : "";
        const histHeadHtml =
          `<thead class="ks-hist-head"><tr>` +
            `<th class="ks-h-time">Jam</th>` +
            `<th class="ks-h-wait">Durasi</th>` +
            `<th class="ks-h-bait">Umpan</th>` +
            `<th class="ks-h-name">Hasil</th>` +
            `<th class="ks-h-weight">Berat</th>` +
            `<th class="ks-h-sell">Jual</th>` +
            `<th class="ks-h-profit">Laba</th>` +
            `<th class="ks-h-act">Aksi</th>` +
          `</tr></thead>`;
        lastEl.innerHTML =
          `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px;flex-shrink:0;">` +
            `<span style="color: #9ca3af; font-weight: 800; font-size: 10px;">Riwayat Hari Ini (${mancingStats.history.length})</span>` +
            totalBadge +
          `</div>` +
          `<div class="ks-hist-scroll ks-scroll">` +
            `<table class="ks-hist-table">${histHeadHtml}<tbody>${itemsHtml}</tbody></table>` +
          `</div>`;
      } else {
        lastEl.innerHTML = `<div style="color: #9ca3af; font-weight: 600; font-size: 10.5px; text-align: center; padding: 14px 0;">Belum ada riwayat tangkapan hari ini</div>`;
      }
    }

    const profitEl = document.getElementById("ks-mancing-profit");
    const histProfitEl = document.getElementById("ks-hist-profit");
    const p = mancingStats.totalProfit;
    const sign = p >= 0 ? "+" : "";
    const pColor = p >= 0 ? "#4ade80" : "#f87171";
    if (profitEl) {
      profitEl.textContent = `${sign}${p.toFixed(2)}`;
      profitEl.style.color = pColor;
    }
    if (histProfitEl) {
      histProfitEl.textContent = `${sign}${p.toFixed(2)}`;
      histProfitEl.style.color = pColor;
    }
  }

  function renderMancingPlan() {
    const planEl = document.getElementById("ks-mancing-plan");
    if (!planEl) return;

    if (!pancingProfile.loaded) {
      planEl.innerHTML = "<b>Plan:</b> Memuat status `/api/pancing`...";
      return;
    }

    if (!mancingConfig.strategiUmpan) {
      planEl.innerHTML = "<b>Plan:</b> Pilih template (Gas Aja / Cumi / Ternak / Laut Lepas / Numpang) dulu.";
      return;
    }

    const equipped = getEquippedUmpanType();
    const stok = getUmpanStok();
    const sonar = getSonarData();
    const target = getTargetDepth();
    const umpanIkanStok = getOwnedBaitStock("umpan-ikan");
    const batchTarget = getTernakBatchTarget();

    const lootStepLabel = mancingConfig.sellMethod === "above-min"
      ? `Jual >=${roundCoin(mancingConfig.sellMinPrice).toFixed(2)} / Simpan`
      : "Jual Semua";

    if (mancingConfig.strategiUmpan === "just-go") {
      const selectedBait = getActiveSelectedBait();
      const activeName = getUmpanShortName(selectedBait);
      const castLabel = mancingConfig.justGoCastMode === "lempar" ? "Lempar" : "Celup";
      const g1Done = equipped === selectedBait && stok > 0;
      const g2Done = g1Done && (target.maxDepth == null ? sonar.depth > 30 : (sonar.depth >= target.minDepth && sonar.depth <= target.maxDepth)) && sonar.crowd !== "Sepi";
      const activeJustGo = !g1Done ? 1 : !g2Done ? 2 : 3;
      const markG = (n, done) =>
        done
          ? '<span style="color:#4ade80;font-weight:700;">✓</span>'
          : activeJustGo === n
          ? '<span style="color:#2dd4bf;font-weight:800;">›</span>'
          : '<span style="color:#6b7280;">·</span>';

      const step2Label = target.maxDepth == null
        ? "2. Ke &gt;30m (5/5)"
        : `2. Area ${target.minDepth}–${target.maxDepth}m`;

      planEl.innerHTML =
        `<div style="color:#d1d5db;"><b>Plan Gas Aja (${escapeHtml(activeName)} · ${castLabel})</b></div>` +
        `<div>${markG(1, g1Done)} 1. ${escapeHtml(activeName)} (${Math.max(0, getOwnedBaitStock(selectedBait))}) · ${markG(2, g2Done)} ${step2Label} · ${markG(3, false)} 3. ${castLabel} &amp; ${lootStepLabel}</div>`;
      return;
    }

    if (mancingConfig.strategiUmpan === "ternak-ikan") {
      if (mancingConfig.ternakMode === "agresif") {
        const s1Done = equipped === "umpan-cacing" && stok > 0;
        const s2Done = s1Done && sonar.depth >= target.minDepth && (target.maxDepth == null || sonar.depth <= target.maxDepth) && sonar.crowd !== "Sepi";
        const activeStep = !s1Done ? 1 : !s2Done ? 2 : 3;
        const mark = (n, done) =>
          done
            ? '<span style="color:#4ade80;font-weight:700;">✓</span>'
            : activeStep === n
            ? '<span style="color:#2dd4bf;font-weight:800;">›</span>'
            : '<span style="color:#6b7280;">·</span>';
        const step1Label = mancingConfig.autoUmpan ? "1. Pakai/Beli Cacing" : "1. Pakai Cacing";
        const targetVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
        const targetProgress = targetVal > 0 ? `${umpanIkanStok}/${targetVal}` : `${umpanIkanStok}`;

        const ternakNoteHtml = ternakRodSwitchNotice ? `<div style="color:#4ade80;">${escapeHtml(ternakRodSwitchNotice)}</div>` : "";
        planEl.innerHTML =
          `<div style="color:#fbbf24;"><b>Plan Ternak Agresif</b></div>` +
          `<div>${mark(1, s1Done)} ${step1Label} · ${mark(2, s2Done)} 2. Dangkal 2–10m</div>` +
          `<div>${mark(3, false)} 3. Lempar · Jadi Umpan (${targetProgress}) / Jual-Simpan non-umpan</div>` +
          ternakNoteHtml;
        return;
      }
      const s1Done = (equipped === "umpan-cacing" && stok > 0) || (equipped === "umpan-ikan" && stok > 0);
      const s2Done = (equipped === "umpan-ikan" && stok > 0) || umpanIkanStok >= batchTarget;
      const s3Done = equipped === "umpan-ikan" && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
      const activeStep = !s1Done ? 1 : !s2Done ? 2 : !s3Done ? 3 : 4;
      const mark = (n, done) =>
        done
          ? '<span style="color:#4ade80;font-weight:700;">✓</span>'
          : activeStep === n
          ? '<span style="color:#2dd4bf;font-weight:800;">›</span>'
          : '<span style="color:#6b7280;">·</span>';
      const step1Label = mancingConfig.autoUmpan ? "1. Pakai/Beli Cacing" : "1. Pakai Cacing";
      const ternakNoteHtml = ternakRodSwitchNotice ? `<div style="color:#4ade80;">${escapeHtml(ternakRodSwitchNotice)}</div>` : "";

      planEl.innerHTML =
        `<div style="color:#d1d5db;"><b>Plan Ternak Umpan</b></div>` +
        `<div>${mark(1, s1Done)} ${step1Label} · ${mark(2, s2Done)} 2. Kumpul Ikan (${umpanIkanStok}/${batchTarget})</div>` +
        `<div>${mark(3, s3Done)} 3. Ke ≥25m (5/5) · ${mark(4, false)} 4. Celup 2.3× &amp; ${lootStepLabel}</div>` +
        ternakNoteHtml;
      return;
    }

    if (mancingConfig.strategiUmpan === "numpang") {
      const st = readNumpangState();
      const baitName = getUmpanShortName(getActiveSelectedBait());
      const n1Done = st.aboard;
      const n2Done = n1Done && stok > 0;
      const activeN = !n1Done ? 1 : !n2Done ? 2 : 3;
      const markN = (n, done) =>
        done
          ? '<span style="color:#4ade80;font-weight:700;">✓</span>'
          : activeN === n
          ? '<span style="color:#2dd4bf;font-weight:800;">›</span>'
          : '<span style="color:#6b7280;">·</span>';
      const step1 = st.aboard
        ? `Ikut kapal ${escapeHtml(st.kaptenNama || "teman")}`
        : st.hasAjakan
        ? `Naik ajakan ${escapeHtml(st.pengajak || "teman")}`
        : "Tunggu ajakan teman";
      planEl.innerHTML =
        `<div style="color:#d1d5db;"><b>Plan Numpang (Naik Bareng)</b></div>` +
        `<div>${markN(1, n1Done)} 1. ${step1} · ${markN(2, n2Done)} 2. ${escapeHtml(baitName)} (ikan ${umpanIkanStok})</div>` +
        `<div>${markN(3, false)} 3. Celup &amp; ${lootStepLabel} (kemudi oleh kapten)</div>`;
      return;
    }

    if (mancingConfig.strategiUmpan === "laut-lepas") {
      const ready = getLautLepasReadiness();
      const baitName = getUmpanShortName(getActiveSelectedBait());
      const l1Done = ready.ready;
      const l2Done = l1Done && Math.max(stok, getOwnedBaitStock(getActiveSelectedBait())) > 0;
      const l3Done = l2Done && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
      const activeL = !l1Done ? 1 : !l2Done ? 2 : !l3Done ? 3 : 4;
      const markL = (n, done) =>
        done
          ? '<span style="color:#4ade80;font-weight:700;">✓</span>'
          : activeL === n
          ? '<span style="color:#2dd4bf;font-weight:800;">›</span>'
          : '<span style="color:#6b7280;">·</span>';
      const l1Label = ready.isNumpang
        ? `Numpang kapal kapten${ready.joranOk ? " + Joran samudra" : ""}`
        : `${ready.kapalOk ? (ready.kapalNama || "Kapal") : LAUT_LEPAS_KAPAL_LABEL} + Joran samudra`;
      const l3Label = ready.isNumpang
        ? `Kapten ke laut lepas`
        : `Ke laut lepas ≥${target.minDepth}m`;
      planEl.innerHTML =
        `<div style="color:#d1d5db;"><b>Plan Laut Lepas (Endgame · ${getDesiredRodCount()} joran)</b></div>` +
        `<div>${markL(1, l1Done)} 1. ${escapeHtml(l1Label)} · ${markL(2, l2Done)} 2. ${escapeHtml(baitName)} (ikan ${umpanIkanStok})</div>` +
        `<div>${markL(3, l3Done)} 3. ${escapeHtml(l3Label)} · ${markL(4, false)} 4. Celup &amp; ${lootStepLabel}</div>`;
      return;
    }

    const c1Done = stok > 0;
    const c2Done = c1Done && sonar.depth >= target.minDepth && sonar.crowd !== "Sepi";
    const activeCumi = !c1Done ? 1 : !c2Done ? 2 : 3;
    const markC = (n, done) =>
      done
        ? '<span style="color:#4ade80;font-weight:700;">✓</span>'
        : activeCumi === n
        ? '<span style="color:#2dd4bf;font-weight:800;">›</span>'
        : '<span style="color:#6b7280;">·</span>';

    planEl.innerHTML =
      `<div style="color:#d1d5db;"><b>Plan Langsung Cumi</b></div>` +
      `<div>${markC(1, c1Done)} 1. Siap Cumi · ${markC(2, c2Done)} 2. Ke ≥25m (5/5) · ${markC(3, false)} 3. Celup &amp; ${lootStepLabel}</div>`;
  }

  function updateReelMiniBars(reelState = null) {
    const wrap = document.getElementById("ks-mancing-reel-bars");
    if (!wrap) return;
    if (!reelState) {
      if (wrap.style.display !== "none") wrap.style.display = "none";
      return;
    }
    if (wrap.style.display !== "block") wrap.style.display = "block";
    const tVal = Math.max(0, Math.min(100, Number(reelState.tension) || 0));
    const pVal = Math.max(0, Math.min(100, Number(reelState.progress) || 0));
    const tColor = reelState.color || "#22c55e";
    const tBar = document.getElementById("ks-reel-tension-bar");
    const tTxt = document.getElementById("ks-reel-tension-val");
    const pBar = document.getElementById("ks-reel-progress-bar");
    const pTxt = document.getElementById("ks-reel-progress-val");
    if (tBar) { tBar.style.width = `${tVal.toFixed(0)}%`; tBar.style.backgroundColor = tColor; }
    if (tTxt) { tTxt.textContent = `${tVal.toFixed(0)}%`; tTxt.style.color = tColor; }
    if (pBar) { pBar.style.width = `${pVal.toFixed(0)}%`; }
    if (pTxt) { pTxt.textContent = `${pVal.toFixed(0)}%`; }
  }

  function updateStatusMsg(title, detail, color = "#2dd4bf", reelState = null) {
    const statusEl = document.getElementById("ks-mancing-status");
    const detailEl = document.getElementById("ks-mancing-detail");
    if (statusEl) {
      statusEl.textContent = title;
      statusEl.style.color = color;
    }
    if (detailEl && detail) {
      detailEl.textContent = detail;
    }
    updateReelMiniBars(reelState);
    renderMancingPlan();
  }

  function isNightHourFromChip() {
    const jamEl = document.querySelector('[data-testid="pancing-jam"]');
    if (!jamEl) return false;
    const text = (jamEl.textContent || "").toLowerCase();
    if (text.includes("malam")) return true;
    const m = text.match(/(\d{1,2})\.(\d{2})/);
    if (!m) return false;
    const mins = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    // Lampu kapal efektif pukul 18.30 (1110) sampai 04.30 (270)
    return mins >= 1110 || mins < 270;
  }

  // Jaring menghasilkan 45% Cumi di kedalaman >= 20m (vs 5% di < 8m). Saat menuju laut dalam, tunggu >= 20m sebelum tebar.
  function shouldDeployJaringNow({ autoNavigasi, targetMinDepth, currentDepth }) {
    if (autoNavigasi && Number(targetMinDepth) >= 20 && Number(currentDepth) > 0 && Number(currentDepth) < 20) {
      return false;
    }
    return true;
  }

  // Lampu menambah rame +0.25 tapi juga memicu 1.5x kembung/selar/layang/tongkol/cakalang.
  // Di Ternak (fase cacing dangkal): tetap nyala malam (1.5x kembung/selar/layang).
  // Di Laut Lepas atau Ternak (fase bakar umpan-ikan) saat sudah 5/5 Ramai: matikan lampu agar tidak mengencerkan ikan raksasa.
  function decideLampuAction({ isNight, isPressed, strategi, sonarBars, activeUmpan }) {
    if (!isNight) return isPressed ? "off" : null;
    const isBurningBigBait = strategi === "laut-lepas" || (strategi === "ternak-ikan" && activeUmpan === "umpan-ikan");
    if (isBurningBigBait && typeof sonarBars === "number" && sonarBars >= 5) {
      return isPressed ? "off" : null;
    }
    return !isPressed ? "on" : null;
  }

  function checkBoatProfitTools() {
    const now = performance.now();
    const sonarNow = (mancingConfig.autoJaring || mancingConfig.autoLampu) ? getSonarData() : null;

    // 1. Auto-Jaring: tangkap umpan gratis bila kapal punya jaring & tidak cooldown
    if (mancingConfig.autoJaring && pancingProfile.hasJaring && now - lastJaringTime > 4000) {
      const btnJaring = document.querySelector('[data-testid="pancing-jaring"]');
      const targetMin = mancingConfig.autoNavigasi ? (getTargetDepth()?.minDepth || 0) : 0;
      if (
        btnJaring &&
        !btnJaring.disabled &&
        !btnJaring.getAttribute("aria-busy") &&
        shouldDeployJaringNow({
          autoNavigasi: mancingConfig.autoNavigasi,
          targetMinDepth: targetMin,
          currentDepth: sonarNow?.depth || 0
        })
      ) {
        lastJaringTime = now;
        mancingStats.jaringUsed++;
        updateStatusMsg("🕸️ Tebar Jaring!", "Menangkap umpan gratis harian...", "#22c55e");
        naturalClick(btnJaring);
        return true;
      }
    }

    // 2. Auto-Lampu Malam: nyalakan lampu kapal saat malam jika butuh rame, matikan saat siang / saat 5/5 di Laut Lepas
    if (mancingConfig.autoLampu && pancingProfile.hasLampu && now - lastLampuCheckTime > 5000) {
      lastLampuCheckTime = now;
      const btnLampu = document.querySelector('[data-testid="pancing-lampu"]');
      if (btnLampu) {
        const action = decideLampuAction({
          isNight: isNightHourFromChip(),
          isPressed: btnLampu.getAttribute("aria-pressed") === "true",
          strategi: mancingConfig.strategiUmpan,
          sonarBars: sonarNow?.bars,
          activeUmpan: getEquippedUmpanType()
        });
        if (action === "on" || action === "off") {
          naturalClick(btnLampu);
          return true;
        }
      }
    }

    // 3. Guard Jumlah Joran: profil biasa 1 joran (hemat umpan), Laut Lepas pakai joran maks kapal (hingga 3).
    // Tombol game berputar 1 -> 2 -> 3 -> 1; aria-label: "Joran dipasang: X dari Y".
    if (mancingConfig.singleRodProfit) {
      const btnKail = document.querySelector('[data-testid="pancing-kail"]');
      if (btnKail) {
        const activeRods = readActiveRodCount(btnKail);
        const boatMax = readBoatMaxRodCount(btnKail, pancingProfile.joranMaks);
        const desiredRods = Math.min(getDesiredRodCount(), boatMax);
        if (activeRods !== null && activeRods !== desiredRods) {
          if (!btnKail.disabled && !btnKail.getAttribute("aria-busy")) {
            if (kailAdjustStartedAt === 0) kailAdjustStartedAt = now;
            // Hindari deadlock selamanya bila tombol joran tidak berubah > 6 detik
            if (now - kailAdjustStartedAt <= 6000) {
              if (now - lastKailCheckTime > 450) {
                lastKailCheckTime = now;
                updateStatusMsg(
                  "🎣 Atur Joran...",
                  `Mengubah joran ${activeRods} ➔ ${desiredRods} sebelum lempar...`,
                  "#38bdf8"
                );
                naturalClick(btnKail);
              }
              // Tetap blokir lemparan selama jumlah joran belum sesuai target (termasuk transisi 2 -> 3 -> 1)
              return true;
            }
          }
        } else {
          kailAdjustStartedAt = 0;
        }
      } else {
        kailAdjustStartedAt = 0;
      }
    }

    return false;
  }

  // Loop Eksekusi Auto-Mancing (40ms)
  setInterval(() => {
    const onMancingPage = isMancingPage();
    syncMancingProtection(onMancingPage && mancingConfig.autoMancing);
    if (!onMancingPage) {
      const hud = document.getElementById("ks-mancing-hud");
      if (hud) hud.remove();
      return;
    }

    createMancingHUD();

    const layar = document.querySelector('[data-testid="pancing"]');
    if (!layar) return;

    const fase = layar.getAttribute("data-fase") || "jalan";
    if (mancingConfig.autoMancing && (fase === "lempar" || fase === "tunggu" || fase === "sambar" || fase === "tarik" || fase === "dapat")) {
      hostLastCastPhaseAt = performance.now();
    }

    // Mode Kapal: segarkan status kru (10 dtk) & mode Numpang terima ajakan otomatis walau Auto-Mancing belum Start
    if (!document.hidden) fetchCrewState(false);
    maybeLobbyInstantHeartbeat();
    if (mancingConfig.crewMode === "numpang" && !mancingConfig.autoMancing && (fase === "jalan" || fase === "diam")) {
      const numpang = readNumpangState();
      if (!numpang.aboard) {
        const acceptedGuest = lobbyState.active && lobbyState.role === "guest" && lobbyState.lobby && (() => {
          const myName = String(getMyCrewName() || "").trim().toLowerCase();
          const mem = (lobbyState.lobby.members || []).find(m => String(m.name || "").trim().toLowerCase() === myName);
          return Boolean(mem?.accepted);
        })();
        const naikOtomatis = autoAcceptAjakan();
        if (!naikOtomatis && acceptedGuest && mancingConfig.autoNavigasi && guestShouldWaitForHost()) {
          stopAutopilot();
          updateStatusMsg("🛟 Host Menuju Posisimu", "Host sedang menjemput & sudah dekat · diam di tempat sampai ajakan in-game muncul...", "#38bdf8");
        } else if (!naikOtomatis && acceptedGuest && mancingConfig.autoNavigasi) {
          const res = sailToPickup("Dapat kursi: menuju titik jemput (tepi utara teluk) supaya kapal Host terlihat.");
          if (res === "arrived") {
            updateStatusMsg("🚏 Menunggu Host di Titik Jemput", "Sudah di titik jemput · menunggu kapal Host & ajakan in-game...", "#38bdf8");
          }
        }
      }
    }
    if (mancingConfig.crewMode === "pilot" && !mancingConfig.autoMancing && lobbyState.active && lobbyState.role === "host" && (fase === "jalan" || fase === "diam")) {
      pilotPickupStep();
    }
    const hasilCard = document.querySelector('[data-testid="pancing-hasil"]');

    // Passive tracker fase lemparan (fallback bila umpan dimakan / ikan lepas tanpa memunculkan kartu hasil)
    if (fase === "tunggu" || fase === "sambar" || fase === "tarik") {
      if (stopAfterCatch) stopAfterCatchSawCast = true;
      if (!activeCastState || activeCastState.closed) {
        const nowPerf = performance.now();
        const nowWall = Date.now();
        const recentApiCast = lastApiCastBait && !lastApiCastBait.consumed && nowPerf - lastApiCastBait.at < 30000;
        const resolvedCastBait = (recentApiCast ? lastApiCastBait.baitType : "") || getEquippedUmpanType();
        const domRods = readActiveRodCount(document.querySelector('[data-testid="pancing-kail"]'));
        const resolvedCastRods = recentApiCast ? getCastRodCount(lastApiCastBait) : (domRods || 1);
        const startedAt =
          recentApiCast && typeof lastApiCastBait.wallAt === "number"
            ? Math.min(nowWall, lastApiCastBait.wallAt)
            : nowWall;
        if (recentApiCast) lastApiCastBait.consumed = true;
        kailAdjustStartedAt = 0;
        wasHiddenDuringCast = Boolean(document.hidden);
        activeCastState = {
          baitType: resolvedCastBait,
          kail: resolvedCastRods,
          startedAt,
          biteAt: fase === "sambar" || fase === "tarik" ? nowWall : null,
          finishedAt: null,
          lastPhase: fase,
          seenInWater: true,
          caught: false,
          lossRecorded: false,
          closed: false
        };
      } else {
        if ((fase === "sambar" || fase === "tarik") && !activeCastState.biteAt) {
          activeCastState.biteAt = Date.now();
        }
        activeCastState.lastPhase = fase;
        activeCastState.seenInWater = true;
        if (document.hidden) wasHiddenDuringCast = true;
      }
    } else if (hasilCard || fase === "dapat") {
      if (activeCastState) {
        if (!activeCastState.finishedAt) activeCastState.finishedAt = Date.now();
        if (!activeCastState.biteAt) activeCastState.biteAt = activeCastState.finishedAt;
        activeCastState.caught = true;
        activeCastState.closed = true;
      }
      wasHiddenDuringCast = false;
    } else if ((fase === "jalan" || fase === "diam") && activeCastState && !activeCastState.closed) {
      const endedCast = activeCastState;
      if (!endedCast.finishedAt) endedCast.finishedAt = Date.now();
      endedCast.closed = true;
      if (endedCast.seenInWater && !endedCast.caught && !endedCast.lossRecorded) {
        setTimeout(() => {
          if (endedCast.caught || endedCast.lossRecorded) return;
          if (document.querySelector('[data-testid="pancing-hasil"]')) return;
          const curFase = document.querySelector('[data-testid="pancing"]')?.getAttribute("data-fase") || "";
          if (curFase === "tunggu" || curFase === "sambar" || curFase === "tarik" || curFase === "dapat") return;
          const reason =
            endedCast.lastPhase === "tarik"
              ? "lepas"
              : endedCast.lastPhase === "sambar"
              ? "telat_sentak"
              : "dimakan";
          recordBaitLoss({ reason, umpan: endedCast.baitType, castState: endedCast });
        }, 450);
      }
    }

    if (!mancingConfig.autoMancing) return;

    // 1. Fase Tangkapan Selesai (Hasil Ikan)
    if (hasilCard || fase === "dapat") {
      strikePending = false;
      releaseGulung();
      resetReelCycle();
      stopAutopilot();
      updateStatusMsg("🎉 Ikan Tertangkap!", "Menyimpan ke tas atau menjual...", "#22c55e");
      if (hasilCard) {
        handleCatch(hasilCard);
      }
      return;
    }

    // 2. Fase Sambar (Ikan Menyambar Umpan!)
    if (fase === "sambar") {
      releaseGulung();
      resetReelCycle();
      stopAutopilot();
      updateStatusMsg("⚡ DISAMBAR!", "Menyentak kail alami...", "#f59e0b");
      if (mancingConfig.autoSentak) {
        scheduleNaturalSentak();
      }
      return;
    }

    // 3. Fase Tarik (Adu Tarik / Reel Battle)
    if (fase === "tarik") {
      strikePending = false;
      stopAutopilot();
      // Lepas fokus dari checkbox/select HUD agar focusin tidak memicu a5.current = false di game
      const activeEl = document.activeElement;
      if (activeEl && activeEl.closest && activeEl.closest("#ks-mancing-hud") && typeof activeEl.blur === "function") {
        activeEl.blur();
      }
      if (mancingConfig.autoGulung) {
        const barTali = document.querySelector('[data-testid="pancing-bar-tali"]');
        const barIkan = document.querySelector('[data-testid="pancing-bar-ikan"]');
        const btnGulung = document.querySelector('[data-testid="pancing-gulung"]');
        const isRed = barTali ? barTali.hasAttribute("data-merah") : false;
        const isYellow = barTali ? barTali.hasAttribute("data-kuning") : false;
        const isHolding = !!(btnGulung && btnGulung.hasAttribute("data-tahan"));
        const tension = barTali ? parseFloat(barTali.style.width) || 0 : 0;
        const progress = barIkan ? parseFloat(barIkan.style.width) || 0 : 0;

        // Hysteresis Long-Hold + Proteksi Anti-Putus (segera lepas di >=82% / zona merah tanpa tunggu 160ms,
        // karena surge 1.9x pada ikan sulit 5 naik 85%->100% dalam 135ms) + Proteksi Anti-Kendur (<=15% paksa gulung
        // jauh di atas batas lepas 4% selama 3.2s) + Auto-Recovery bila window.blur melepas a5.current.
        const nowReel = performance.now();
        if (isRed) {
          if (!redDangerSince) redDangerSince = nowReel;
        } else {
          redDangerSince = 0;
        }
        const effectiveMax = mancingConfig.zeroLossGuard ? Math.min(reelTargetMax, 82) : reelTargetMax;
        const redGuardTriggered = mancingConfig.zeroLossGuard && (isRed || tension >= 82);
        const slackGuardTriggered = !isRed && tension <= 15;
        const hitCeiling = tension >= effectiveMax || redGuardTriggered;

        if (hitCeiling) {
          if (!reelCoolingDown) {
            reelCoolingDown = true;
            reelTargetMin = rollReelMin();
          }
          releaseGulung();
        } else if (slackGuardTriggered) {
          // Anti-Kendur: paksa gulung ulang segera agar tidak pernah mendekati zona lepas (<4%)
          if (reelCoolingDown) {
            reelCoolingDown = false;
            reelTargetMax = rollReelMax();
          }
          if (!isGulungActive || !isHolding) {
            isGulungActive = false;
            holdGulung();
          }
        } else if (reelCoolingDown) {
          const safeToHold = !(mancingConfig.zeroLossGuard && isRed);
          if (safeToHold && tension <= reelTargetMin) {
            reelCoolingDown = false;
            reelTargetMax = rollReelMax();
            holdGulung();
          } else {
            releaseGulung();
          }
        } else {
          // Sedang dalam fase tahan panjang (menuju effectiveMax): pulihkan segera bila blur/focusin melepas data-tahan
          if (!isGulungActive || !isHolding) {
            isGulungActive = false;
            holdGulung();
          }
        }

        const color = isRed ? "#ef4444" : isYellow ? "#eab308" : "#22c55e";
        const stateText = isRed
          ? "(BAHAYA: Melepas)"
          : slackGuardTriggered
          ? "(ANTI-KENDUR: Gulung!)"
          : reelCoolingDown
          ? `(Melepas ➔ ${reelTargetMin}%)`
          : `(Tahan Panjang ➔ ${effectiveMax}%)`;
        updateStatusMsg(
          `🔄 Adu Tarik: Ikan ${progress.toFixed(0)}%`,
          `Tegangan: ${tension.toFixed(0)}% ${stateText}`,
          color,
          { tension, progress, color }
        );
      }
      return;
    }

    // 4. Fase Jalan / Diam (Siap Menurunkan Kail / Celup)
    const isUnknownIdlePhase =
      fase !== "jalan" &&
      fase !== "diam" &&
      fase !== "lempar" &&
      fase !== "tunggu" &&
      fase !== "sambar" &&
      fase !== "tarik" &&
      fase !== "dapat" &&
      (isCelupButtonReady(findCelupButton()) || isCelupButtonReady(findLemparButton()));

    if (fase === "jalan" || fase === "diam" || isUnknownIdlePhase) {
      lemparPhaseSince = 0;
      strikePending = false;
      releaseGulung();
      resetReelCycle();

      // 4a. Jika ada jendela modal/sheet game (toko / kapal / tas / kru) yang benar-benar terbuka, JANGAN CELUP KAIL!
      const openSheetEl = getOpenSheetElement();
      if (openSheetEl) {
        stopAutopilot();
        const sheetToko = document.querySelector('[data-testid="pancing-toko"]');
        if (sheetToko && isVisibleModalElement(sheetToko) && !autoUmpanPending && mancingConfig.autoUmpan && getUmpanStok() <= 0) {
          scheduleAutoBuyUmpan();
        } else if (!autoUmpanPending && !autoUpgradePending && !autoKulkasPending && !ternakRodSwitchPending) {
          const sheetName =
            openSheetEl.getAttribute?.("aria-label") ||
            openSheetEl.getAttribute?.("data-testid") ||
            "panel game";
          updateStatusMsg("⏸ Menunggu Panel Game...", `Tutup ${sheetName} untuk lanjut memancing otomatis.`, "#f59e0b");
        }
        return;
      }

      // 4b. Cek jika proses loot hasil, lempar kail, auto umpan, upgrade, atau pindah kulkas sedang berlangsung
      if (lootPending || castPending || autoUmpanPending || autoUpgradePending || autoKulkasPending || smartTasPending || ternakRodSwitchPending) {
        stopAutopilot();
        const nowPending = performance.now();
        if (!pendingBlockedSince) pendingBlockedSince = nowPending;
        const blockedMs = nowPending - pendingBlockedSince;
        if (blockedMs > 15000 && castPending && !lootPending && !autoUmpanPending && !autoUpgradePending && !autoKulkasPending && !smartTasPending && !ternakRodSwitchPending) {
          castPending = null;
          pendingBlockedSince = 0;
        } else if (blockedMs > 20000) {
          lootPending = false;
          castPending = null;
          autoUmpanPending = false;
          autoUpgradePending = false;
          autoKulkasPending = false;
          smartTasPending = false;
          ternakRodSwitchPending = false;
          pendingBlockedSince = 0;
        } else if (blockedMs > 3000) {
          const activeOp = lootPending
            ? "proses hasil ikan"
            : castPending
            ? "melempar kail"
            : autoUmpanPending
            ? "mengatur umpan"
            : autoUpgradePending
            ? "cek upgrade"
            : ternakRodSwitchPending
            ? "mengganti joran ternak"
            : smartTasPending
            ? "merapikan Smart Tas"
            : "pindah ke kulkas";
          updateStatusMsg("⏳ Menunggu Aksi...", `Menyelesaikan ${activeOp}...`, "#38bdf8");
        }
        return;
      }
      pendingBlockedSince = 0;

      if (mancingConfig.autoPindahKulkas && pancingProfile.tasIkan > 0 && !kulkasNoFridge) {
        if (maybeAutoMoveTasToKulkas()) {
          stopAutopilot();
          return;
        }
      }

      if (maybeSmartTasTrim()) {
        stopAutopilot();
        return;
      }

      // 4b-1. Last One Guard: selesai 1 tangkapan/lemparan terakhir -> berhenti otomatis sebelum celup lagi
      if (stopAfterCatch && stopAfterCatchSawCast) {
        toggleAutoMancing(false, {
          title: "Selesai (Last One)",
          detail: "Tangkapan terakhir selesai. Auto-Mancing berhenti otomatis.",
          color: "#2dd4bf"
        });
        return;
      }

      // 4b-2. Stop Rule Guard: berhenti otomatis sesuai aturan pilihan (40/40, 20/20 Jual, atau lanjut sampai umpan habis)
      const isTernakAgresif =
        mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.ternakMode === "agresif";
      if (isTernakAgresif) {
        const targetVal = Math.max(0, Math.round(Number(mancingConfig.ternakTarget) || 0));
        const umpanIkanStokNow = getOwnedBaitStock("umpan-ikan");
        if (targetVal > 0 && umpanIkanStokNow >= targetVal) {
          toggleAutoMancing(false, {
            title: `🏆 Target ${umpanIkanStokNow}/${targetVal} Umpan Ikan Tercapai!`,
            detail: `Stok Ikan Kecil Hidup sudah mencapai target (${umpanIkanStokNow}). Auto-Mancing berhenti otomatis.`,
            color: "#22c55e"
          });
          return;
        }
      }
      const stopReason = isTernakAgresif ? null : evaluateStopRule(mancingConfig.stopRule, pancingProfile);
      if (stopReason) {
        toggleAutoMancing(false, stopReason);
        return;
      }

      if (document.hidden) {
        stopAutopilot();
        updateStatusMsg("⏸ Menunggu Tab Mancing", "Buka kembali tab untuk melanjutkan lemparan otomatis.", "#f59e0b");
        return;
      }

      // 4b-2b. Mode Ternak: otomatis ganti Joran Karang ke joran terbaik non-karang (dengan notif)
      if (mancingConfig.strategiUmpan === "ternak-ikan" && scheduleSwitchTernakRod()) {
        stopAutopilot();
        return;
      }

      // 4b-3. Alat Profit Kapal (Jaring Umpan Gratis, Lampu Malam, 1-Joran Hemat)
      if (checkBoatProfitTools()) {
        stopAutopilot();
        return;
      }

      // 4b-4. Profil Numpang: hanya mancing saat sudah ikut kapal teman; terima ajakan otomatis
      if (mancingConfig.crewMode === "numpang" || mancingConfig.strategiUmpan === "numpang") {
        const numpang = readNumpangState();
        if (numpang.aboard) {
          stopAutopilot(); // kapten yang mengemudi
          pickupArrived = false;
          // Tunggu Host lobby sampai di spot & mulai mancing (kapal bisa diam saat Host masih menjemput kru lain)
          const lob = lobbyState.active && lobbyState.role === "guest" ? lobbyState.lobby : null;
          const kaptenKey = String(numpang.kaptenNama || "").trim().toLowerCase();
          const hostKey = String(lob?.hostName || "").trim().toLowerCase();
          // Host lama (status "berlayar") / Host manual ("standby"): pakai cek kapal stabil saja di bawah.
          const hostPhaseAware = lob && (lob.status === "jemput" || lob.status === "menuju-spot" || lob.status === "mancing");
          if (hostPhaseAware && (!kaptenKey || kaptenKey === hostKey) && lob.status !== "mancing") {
            const why = lob.status === "jemput"
              ? `Kapten ${lob.hostName} masih menjemput kru lain`
              : `Kapten ${lob.hostName} masih menuju spot`;
            updateStatusMsg("⛵ Ikut Kapal · Belum Sampai", `${why} · lempar setelah kapten mulai mancing.`, "#38bdf8");
            return;
          }
          const stab = evaluateBoatStability(shipMotionSamples, performance.now());
          if (!stab.stable) {
            const waitSec = Math.max(0, Math.ceil((NUMPANG_STABLE_WINDOW_MS - stab.stillMs) / 1000));
            updateStatusMsg(
              "⏳ Menunggu Kapal Stabil...",
              stab.reason === "no-data"
                ? `Ikut kapal ${numpang.kaptenNama || "teman"} · menunggu data posisi kapal...`
                : stab.stillMs < 500
                ? `Kapten ${numpang.kaptenNama || ""} masih berlayar · lempar setelah kapal diam ${NUMPANG_STABLE_WINDOW_MS / 1000} dtk.`
                : `Kapal mulai diam · lempar dalam ${waitSec} dtk...`,
              "#38bdf8"
            );
            return;
          }
        }
        if (!numpang.aboard) {
          if (lobbyState.active && lobbyState.role === "guest" && lobbyState.lobby && !numpang.hasAjakan) {
            const myName = String(getMyCrewName() || "").trim().toLowerCase();
            const myMem = (lobbyState.lobby.members || []).find(m => String(m.name || "").trim().toLowerCase() === myName);
            if (!myMem?.accepted) {
              stopAutopilot();
              if (myMem?.waiting) {
                updateStatusMsg(`⏳ Antre Kursi #${Number(myMem.queuePos) || "?"}`, "Kapal Host penuh · otomatis dapat kursi saat ada tamu yang turun.", "#fbbf24");
              } else {
                updateStatusMsg("⏳ Mengambil Kursi Lobby", "Menunggu konfirmasi kursi dari server lobby...", "#fbbf24");
              }
              return;
            }
          }
          if (autoAcceptAjakan()) return;
          if (guestShouldWaitForHost()) {
            stopAutopilot();
            updateStatusMsg("🛟 Host Menuju Posisimu", "Host sedang menjemput & sudah dekat · diam di tempat sampai ajakan in-game muncul...", "#38bdf8");
            return;
          }
          const pengajakJauh = numpang.hasAjakan
            ? `Ajakan ${numpang.pengajak || "kapten"} ada, tapi kapalnya belum terlihat · `
            : "";
          const res = sailToPickup(`${pengajakJauh}Numpang: kumpul di titik jemput (tepi utara teluk) supaya kapal kapten terlihat.`);
          if (res === "sailing") return;
          if (res === "arrived") {
            updateStatusMsg(
              numpang.hasAjakan ? "🚏 Menunggu Kapal Kapten Mendekat" : "🚏 Menunggu Ajakan di Titik Jemput",
              numpang.hasAjakan
                ? `${numpang.pengajak || "Kapten"} belum terlihat · ajakan diterima otomatis begitu kapalnya dekat.`
                : "Profil Numpang: menunggu kapten menjemput & mengajak. Tidak melempar dari perahu sendiri.",
              "#38bdf8"
            );
            return;
          }
          updateStatusMsg(
            "🚣 Menunggu Ajakan Kapal...",
            "Profil Numpang: minta teman mengajakmu naik kapalnya. Tidak melempar dari perahu sendiri.",
            "#38bdf8"
          );
          return;
        }
      }

      // 4c. Cek stok umpan aktif sebelum berlayar: kalau sudah ada umpan (> 0), jangan beli lagi!
      const stokUmpan = getUmpanStok();
      const bodyText = document.body ? document.body.innerText : "";
      const isUmpanHabis = stokUmpan === 0 || (stokUmpan < 0 && bodyText.includes("habis. Beli dulu"));

      if (isUmpanHabis) {
        // Jika umpan terakhir baru saja dilempar (<3 detik), tunggu fase berpindah ke 'tunggu' dulu
        // supaya ikan terakhir tetap diselesaikan sampai selesai (sentak -> gulung -> jual/simpan) baru berhenti.
        if (lastCelupTime > 0 && performance.now() - lastCelupTime < 3000) {
          stopAutopilot();
          updateStatusMsg("🎣 Umpan Terakhir...", "Menunggu lemparan terakhir masuk ke air...", "#38bdf8");
          return;
        }
        stopAutopilot();

        // Prioritaskan ganti gratis ke umpan terpilih yang masih dimiliki:
        const umpanIkanStok = getOwnedBaitStock("umpan-ikan");
        const cacingStok = getOwnedBaitStock("umpan-cacing");
        const selectedBait = getActiveSelectedBait();
        if (mancingConfig.strategiUmpan === "just-go") {
          if (getOwnedBaitStock(selectedBait) > 0) {
            scheduleSwitchOwnedBait(selectedBait);
            return;
          }
          if (selectedBait === "umpan-ikan") {
            toggleAutoMancing(false, {
              title: "⚠️ Stok Umpan Ikan Habis!",
              detail: "Ikan Kecil Hidup tidak bisa dibeli di toko. Pilih Cacing/Udang/Cumi di Gas Aja atau pakai template Ternak.",
              color: "#f59e0b"
            });
            return;
          }
        } else if (mancingConfig.strategiUmpan === "ternak-ikan") {
          if (mancingConfig.ternakMode === "agresif") {
            if (cacingStok > 0) {
              scheduleSwitchOwnedBait("umpan-cacing");
              return;
            }
          } else {
            if (umpanIkanStok > 0) {
              scheduleSwitchOwnedBait("umpan-ikan");
              return;
            }
            if (cacingStok > 0) {
              scheduleSwitchOwnedBait("umpan-cacing");
              return;
            }
          }
        } else if (usesIkanCumiBait()) {
          if (umpanIkanStok > 0) {
            scheduleSwitchOwnedBait("umpan-ikan");
            return;
          }
          if (getOwnedBaitStock("umpan-cumi") > 0) {
            scheduleSwitchOwnedBait("umpan-cumi");
            return;
          }
        } else if (getOwnedBaitStock(selectedBait) > 0) {
          scheduleSwitchOwnedBait(selectedBait);
          return;
        }

        if (mancingConfig.autoUmpan) {
          scheduleAutoBuyUmpan(selectedBait);
          return;
        }

        toggleAutoMancing(false, {
          title: "⚠️ Umpan Habis!",
          detail: `Umpan terakhir selesai & stok ${getUmpanShortName(selectedBait)} 0. Aktifkan Auto Umpan atau beli manual di toko.`,
          color: "#f59e0b"
        });
        return;
      }

      // 4c-1. Sinkronisasi Umpan untuk Just Go & Cumi: pastikan umpan yang dipasang sesuai pilihan pengguna
      if (mancingConfig.strategiUmpan === "just-go" || mancingConfig.strategiUmpan === "cumi" || usesIkanCumiBait()) {
        const desiredBait = getActiveSelectedBait();
        const equippedNow = getEquippedUmpanType();
        if (desiredBait && equippedNow !== desiredBait) {
          stopAutopilot();
          const desiredStok = getOwnedBaitStock(desiredBait);
          if (desiredStok > 0) {
            updateStatusMsg("🪱 Ganti Umpan Terpilih...", `Memasang ${getUmpanShortName(desiredBait)} (${desiredStok})...`, "#22c55e");
            scheduleSwitchOwnedBait(desiredBait);
          } else if (mancingConfig.autoUmpan && desiredBait !== "umpan-ikan") {
            updateStatusMsg("🛒 Beli Umpan Terpilih...", `Membeli ${getUmpanShortName(desiredBait)}...`, "#22c55e");
            scheduleAutoBuyUmpan(desiredBait);
          } else {
            toggleAutoMancing(false, {
              title: `⚠️ Stok ${getUmpanShortName(desiredBait)} Kosong!`,
              detail: desiredBait === "umpan-ikan"
                ? "Ikan Kecil Hidup kosong & tidak dijual di toko. Pilih umpan lain atau pakai template Ternak."
                : `Aktifkan Auto Umpan atau beli ${getUmpanShortName(desiredBait)} manual di toko.`,
              color: "#f59e0b"
            });
          }
          return;
        }
      }

      // 4c-2. Sinkronisasi Umpan Mode Ternak Ikan (ganti antar stok milik sendiri; beli cacing hanya jika Auto Beli Umpan aktif):
      // - Jika sedang pakai cumi/udang pada mode ternak-ikan, pindah ke umpan-ikan (jika >= batch / cacing 0) atau cacing
      // - Jika sedang pakai cacing di dangkal dan umpan-ikan sudah terkumpul >= batchTarget (5 / sisaSlot), pindah ke umpan-ikan & berlayar ke >=30m
      if (mancingConfig.strategiUmpan === "ternak-ikan" && mancingConfig.autoUmpanIkan) {
        const equippedNow = getEquippedUmpanType();
        const umpanIkanStok = getOwnedBaitStock("umpan-ikan");
        const cacingStok = getOwnedBaitStock("umpan-cacing");
        const batchTarget = getTernakBatchTarget();

        if (mancingConfig.ternakMode === "agresif") {
          if (equippedNow !== "umpan-cacing") {
            stopAutopilot();
            if (cacingStok > 0) {
              updateStatusMsg("🪱 Mode Ternak Agresif...", `Memasang Cacing Laut (${cacingStok}) untuk ternak umpan-ikan...`, "#22c55e");
              scheduleSwitchOwnedBait("umpan-cacing");
            } else if (mancingConfig.autoUmpan) {
              updateStatusMsg("🛒 Mode Ternak Agresif...", "Membeli Cacing Laut untuk ternak umpan-ikan...", "#22c55e");
              scheduleAutoBuyUmpan("umpan-cacing");
            } else {
              toggleAutoMancing(false, {
                title: "⚠️ Stok Cacing Kosong!",
                detail: "Mode Ternak Agresif memakai Cacing Laut. Aktifkan Auto Umpan atau beli Cacing manual di toko.",
                color: "#f59e0b"
              });
            }
            return;
          }
        } else {
          if (equippedNow !== "umpan-ikan" && equippedNow !== "umpan-cacing") {
            stopAutopilot();
            if (umpanIkanStok >= batchTarget || (cacingStok <= 0 && umpanIkanStok > 0)) {
              updateStatusMsg("🐟 Mode Ternak Umpan...", `Memasang ${umpanIkanStok} umpan-ikan milikmu...`, "#22c55e");
              scheduleSwitchOwnedBait("umpan-ikan");
            } else if (cacingStok > 0) {
              updateStatusMsg("🪱 Mode Ternak Umpan...", `Memasang Cacing Laut (${cacingStok}) untuk ternak umpan-ikan...`, "#22c55e");
              scheduleSwitchOwnedBait("umpan-cacing");
            } else if (mancingConfig.autoUmpan) {
              updateStatusMsg("🛒 Mode Ternak Umpan...", "Membeli Cacing Laut untuk ternak umpan-ikan...", "#22c55e");
              scheduleAutoBuyUmpan();
            } else {
              toggleAutoMancing(false, {
                title: "⚠️ Stok Cacing & Umpan Ikan Kosong!",
                detail: "Aktifkan Auto Beli Umpan atau beli Cacing Laut manual di toko untuk menjalankan mode Ternak Umpan Ikan.",
                color: "#f59e0b"
              });
            }
            return;
          }
          if (equippedNow === "umpan-cacing" && umpanIkanStok >= batchTarget) {
            stopAutopilot();
            updateStatusMsg("🐟 Batch Umpan Siap!", `${umpanIkanStok} umpan-ikan terkumpul — ganti umpan & berlayar ke ≥25m...`, "#22c55e");
            scheduleSwitchOwnedBait("umpan-ikan");
            return;
          }
        }
      }

      // 4d. Cek Auto-Upgrade peralatan (Joran / Pendingin) saat idle/santai (opt-in OFF default)
      if (mancingConfig.autoUpgrade && (performance.now() - lastUpgradeCheckTime > 60000)) {
        stopAutopilot();
        scheduleAutoUpgrade();
        return;
      }

      // 4d-2. Pilot: jemput kru 📌 yang hilang di titik jemput (bila jauh tidak saling terlihat di realtime)
      if (pilotPickupStep()) return;

      // 4e. Autopilot Navigasi Kapal ke Spot Laut Dalam Paling Ramai (hanya jika bukan penumpang Numpang)
      if (mancingConfig.autoNavigasi && mancingConfig.crewMode !== "numpang" && mancingConfig.strategiUmpan !== "numpang") {
        const sonar = getSonarData();
        const target = getTargetDepth();

        // Segarkan tampilan sonar HUD secara live selama fase navigasi/idle
        const sonarInfoEl = document.getElementById("ks-mancing-sonar-info");
        if (sonarInfoEl) {
          sonarInfoEl.textContent = formatSonarText(sonar);
        }

        const spots = cachedTitik.length > 0 ? cachedTitik : liveShipData.titik;
        if (spots.length === 0 || (!isNavigating && sonar.crowd === "Sepi")) {
          fetchSpots(sonar.crowd === "Sepi");
        }

        const inDepthRange =
          sonar.depth >= target.minDepth &&
          (target.maxDepth == null || sonar.depth <= target.maxDepth);

        const bestSpot = findBestCrowdedSpot(spots, liveShipData.x, liveShipData.z, target);
        // Bila rotasi titik ikan saat ini tidak punya spot yang memenuhi target kedalaman (mis. tidak ada spot ≥30m di Teluk),
        // arahkan ke titik air terbuka yang aman di kedalaman target daripada berputar-putar di spot dangkal atau menabrak batas!
        const navTarget = (bestSpot && bestSpot.meetsDepth)
          ? bestSpot
          : liveShipData.synced
          ? findSafeWaypointForDepth(target, liveShipData.x, pancingProfile.lepasM || 0)
          : bestSpot;

        if (navTarget && liveShipData.synced) {
          const bounds = getBoatSafeBounds(pancingProfile.lepasM || 0);
          // Perahu lain TANPA kru sendiri (penumpang Naik bareng tidak boleh memicu "Geser Sedikit")
          const foreignBoats = getForeignOtherBoats();
          const offsetPt = pickOffsetPointInSpot(navTarget, spots, foreignBoats, target, bounds);
          const safeSpotCoords = offsetPt
            ? clampPointToSafeBounds(offsetPt.x, offsetPt.z, pancingProfile.lepasM || 0)
            : clampPointToSafeBounds(navTarget.x, navTarget.z, pancingProfile.lepasM || 0);
          const dx = safeSpotCoords.x - liveShipData.x;
          const dz = safeSpotCoords.z - liveShipData.z;
          const dist = Math.hypot(dx, dz);

          // Bila target terbaik adalah spot 30m+ Ramai, jangan berhenti prematur di spot 25–29m di tengah jalan
          const deepArrivalDepth = Math.max(30, target.minDepth || 0);
          const wantsDeep30Target = Boolean(
            !navTarget.isSyntheticDepthPoint &&
            target.maxDepth == null &&
            navTarget.depth >= deepArrivalDepth &&
            navTarget.isRamai
          );
          const arrivalDepthOk = wantsDeep30Target ? sonar.depth >= deepArrivalDepth : inDepthRange;

          // Anti-dempet pemain lain: bila sedang idle & ada perahu pemain lain terlalu dekat (<9m),
          // geser sedikit ke titik acak lain yang masih 5/5 Ramai di dalam spot (dengan jeda 15 detik agar tidak bolak-balik).
          const nearestPlayerDist = getNearestOtherBoatDist(liveShipData.x, liveShipData.z, foreignBoats);
          const targetPlayerDist = getNearestOtherBoatDist(safeSpotCoords.x, safeSpotCoords.z, foreignBoats);
          const hasBetterClearSpot = targetPlayerDist > nearestPlayerDist + 2 && dist > 4;
          const tooCloseToPlayer = nearestPlayerDist < PLAYER_CROWD_DIST && hasBetterClearSpot;
          const nowNudge = performance.now();
          let nudgingForPlayer = false;
          if (nearestPlayerDist < PLAYER_CROWD_DIST && !isNavigating && nowNudge - lastPlayerNudgeAt >= PLAYER_NUDGE_COOLDOWN_MS) {
            const altPt = pickOffsetPointInSpot(navTarget, spots, foreignBoats, target, bounds, { forceRepick: true });
            if (altPt && Math.hypot(altPt.x - liveShipData.x, altPt.z - liveShipData.z) >= 5 && getNearestOtherBoatDist(altPt.x, altPt.z, foreignBoats) > nearestPlayerDist + 2) {
              lastPlayerNudgeAt = nowNudge;
              nudgingForPlayer = true;
            }
          }

          const navSteerSpot = { ...navTarget, x: safeSpotCoords.x, z: safeSpotCoords.z, _origSpot: navTarget };

          // Prioritas utama: langsung berhenti begitu Sonar mencapai 5/5 bar di kedalaman target (dan tidak terlalu dempet pemain lain).
          // Jika spot terbaik tidak bisa 5 bar (mis. kaya < 0.78), tetap melaju menuju titik acak di inti spot (~5-8m)
          // agar dapat sinyal tertinggi tanpa berhenti prematur di pinggiran Ramai (3-4 bar).
          // Jika tidak ada spot di kedalaman target (synthetic waypoint), langsung berhenti begitu inDepthRange tercapai.
          const coreRadius = Math.min(8, Math.max(5, (navTarget.r || 30) * 0.25));
          const reachedFiveBars = !tooCloseToPlayer && typeof sonar.bars === "number" && sonar.bars >= 5 && arrivalDepthOk && dist <= Math.max(coreRadius + 6, 12);
          const reachedSpotCore = !tooCloseToPlayer && dist <= coreRadius && arrivalDepthOk;
          const reachedSyntheticDepth =
            !tooCloseToPlayer &&
            Boolean(navTarget.isSyntheticDepthPoint) &&
            inDepthRange &&
            sonar.crowd !== "Sepi";
          const reachedLumayanFallback = !tooCloseToPlayer && !navTarget.isRamai && sonar.crowd === "Lumayan" && inDepthRange;
          const reachedOptimalDepth =
            !tooCloseToPlayer &&
            !navTarget.isRamai &&
            sonar.depth >= target.optimalDepth &&
            (target.maxDepth == null || sonar.depth <= target.maxDepth) &&
            sonar.crowd !== "Sepi";

          if (nudgingForPlayer || (!reachedFiveBars && !reachedSpotCore && !reachedSyntheticDepth && !reachedLumayanFallback && !reachedOptimalDepth)) {
            startAutopilotToSpot(navSteerSpot, liveShipData.x, liveShipData.z, liveShipData.h, liveShipData.laju || 0);
            const nowNav = performance.now();
            if (dist < navBestDist - 3) {
              navBestDist = dist;
              navLastProgressTime = nowNav;
            }
            if (tooCloseToPlayer) {
              const apLive = formatAutopilotLiveStatus(navSteerSpot, dist, 0);
              updateStatusMsg(
                `↔️ Geser Sedikit (Ada Pemain) · ${apLive.targetSummary}`,
                `${apLive.distM}m to go · Menjauh dari perahu (${Math.round(nearestPlayerDist)}m)`,
                "#2dd4bf"
              );
            }
            // Watchdog berbasis progres: jangan potong pelayaran jauh jukung (550m @ 5.57 m/s ≈ 100 dtk) di 60 dtk!
            // Hentikan hanya bila tidak maju >=3m selama 25 detik (benar-benar macet) atau melewati batas keras 180 detik.
            const stuckNoProgress = navLastProgressTime > 0 && (nowNav - navLastProgressTime > 25000);
            const hitHardCap = (nowNav - navStartTime > 180000);
            if (stuckNoProgress || hitHardCap) {
              stopAutopilot(`Spot dicapai: ${formatSonarText(sonar)}`);
            }
            return;
          }

          if (isNavigating) {
            stopAutopilot(
              reachedFiveBars
                ? `Sinyal 5/5 Penuh: ${formatSonarText(sonar)}!`
                : reachedSyntheticDepth
                ? `Kedalaman Target Tercapai: ${formatSonarText(sonar)}!`
                : `Inti Spot Dicapai: ${formatSonarText(sonar)}!`
            );
            return;
          }
        } else {
          // Fallback navigasi jika telemetri/titik belum sinkron: hormati toast batas agar tidak menabrak terus
          const boundaryToast = readBoundaryToastState();
          if (boundaryToast === "north_ship_limit") {
            stopAutopilot(`Batas laut lepas kapal tercapai (${formatSonarText(sonar)})`);
          } else if (boundaryToast === "area_limit") {
            if (!isNavigating) {
              isNavigating = true;
              navStartTime = performance.now();
            }
            steerShip(-0.25, 0.9 * navTurnSign);
            updateStatusMsg("↩️ Putar Balik dari Batas...", "Menjauh dari batas area mancing...", "#f59e0b");
            return;
          } else if (!inDepthRange && sonar.depth < target.minDepth) {
            if (!isNavigating) {
              isNavigating = true;
              navStartTime = performance.now();
            }
            steerShip(0.65, 0);
            updateStatusMsg("🧭 Menuju Laut Dalam...", `Kedalaman ${sonar.depth}m ➔ target ≥${target.minDepth}m`, "#00e5ff");
            return;
          } else if (isNavigating) {
            stopAutopilot(`Kedalaman ${sonar.depth}m (${sonar.crowd}) tercapai`);
            return;
          }
        }
      } else if (isNavigating) {
        stopAutopilot();
      }

      const useLemparForTernak =
        mancingConfig.strategiUmpan === "ternak-ikan" &&
        getEquippedUmpanType() === "umpan-cacing";
      const useLemparForJustGo =
        mancingConfig.strategiUmpan === "just-go" &&
        mancingConfig.justGoCastMode === "lempar";
      const useLempar = useLemparForTernak || useLemparForJustGo;
      const targetCastBtn = useLempar ? findLemparButton() : findCelupButton();
      if (targetCastBtn && !isCelupButtonReady(targetCastBtn)) {
        const nowDisabled = performance.now();
        if (!castButtonDisabledSince) castButtonDisabledSince = nowDisabled;
        const disabledMs = nowDisabled - castButtonDisabledSince;
        const btnName = useLempar ? "Lempar" : "Celup";
        if (disabledMs >= 5000 && nowDisabled - lastCastRecoveryAttempt >= 4000) {
          lastCastRecoveryAttempt = nowDisabled;
          window.dispatchEvent(new CustomEvent("ks_mancing_recover_cast"));
          updateStatusMsg(
            `🔧 Memulihkan ${btnName}...`,
            "Melepas animasi lempar macet otomatis tanpa refresh (F5)...",
            "#38bdf8"
          );
          return;
        }
        if (disabledMs >= 15000) {
          updateStatusMsg(
            `⚠️ Tombol ${btnName} Macet (⏳)`,
            `Tombol ${btnName} game terkunci >15 detik. Refresh halaman (F5) untuk pulihkan.`,
            "#f59e0b"
          );
          return;
        }
      } else {
        castButtonDisabledSince = 0;
      }

      updateStatusMsg(
        useLemparForTernak
          ? "🎣 Lempar Cacing (Cari Ikan Kecil)..."
          : useLemparForJustGo
          ? `🎣 Melempar Kail (${getUmpanShortName(getActiveSelectedBait())})...`
          : "⬇️ Menurunkan Kail (Celup)...",
        useLemparForTernak
          ? "Mencari ikan kecil untuk umpan-ikan 2.3×..."
          : useLemparForJustGo
          ? "Mode Gas Aja · Lempar kail alami..."
          : "Jeda alami mencelupkan kail ke laut dalam...",
        "#2dd4bf"
      );
      if (mancingConfig.autoCelup) {
        scheduleNaturalCelup(useLempar);
      }
      return;
    }

    // 5. Fase Tunggu (Pelampung Mengapung di Air)
    if (fase === "tunggu") {
      lemparPhaseSince = 0;
      castButtonDisabledSince = 0;
      releaseGulung();
      resetReelCycle();
      stopAutopilot();
      const elapsedWaitMs =
        activeCastState && typeof activeCastState.startedAt === "number"
          ? Math.max(0, Date.now() - activeCastState.startedAt)
          : 0;
      const waitDetail =
        elapsedWaitMs >= 1000
          ? `Pelampung di air · Menunggu ${formatWaitMmSs(elapsedWaitMs)}`
          : "Pelampung di air, siap menyentak!";
      updateStatusMsg("⏳ Menunggu Sambaran...", waitDetail, "#2dd4bf");
      return;
    }

    // 6. Fase Lempar (Animasi kail terbang ke air) & fallback fase tak dikenal
    if (fase === "lempar") {
      const nowLempar = performance.now();
      if (!lemparPhaseSince) lemparPhaseSince = nowLempar;
      if (nowLempar - lemparPhaseSince >= 5000 && nowLempar - lastCastRecoveryAttempt >= 4000) {
        lastCastRecoveryAttempt = nowLempar;
        window.dispatchEvent(new CustomEvent("ks_mancing_recover_cast"));
        updateStatusMsg("🔧 Memulihkan Lemparan...", "Animasi lempar tertahan >5 dtk, melepas otomatis...", "#38bdf8");
      } else {
        updateStatusMsg("🎣 Melempar Kail...", "Menunggu pelampung masuk ke air...", "#2dd4bf");
      }
      return;
    }

    updateStatusMsg(`⏸ Menunggu Fase (${fase})...`, "Belum berada di fase siap mancing.", "#f59e0b");
  }, 40);
})();
