// KampungSebelah - Diving Radar & Pearl Compass Content Script (v1.8.0)
// Menggunakan Objek Kerang 3D Asli dari Game & Auto-Pilot Berenang Langsung

(function () {
  console.log("[DivingCompass] Content script v1.8.0 loaded");

  function injectMainScript() {
    // diving-avoid.js, diving-human.js, dan diving-open.js dibaca saat tick auto-pilot,
    // jadi urutan muat tidak penting.
    for (const file of ["diving-avoid.js", "diving-human.js", "diving-hunt.js", "diving-open.js", "diving-route.js", "diving-shark.js", "inject.js"]) {
      try {
        const s = document.createElement("script");
        s.src = chrome.runtime.getURL(file);
        s.onload = function () {
          this.remove();
        };
        (document.head || document.documentElement).appendChild(s);
      } catch (e) {
        console.warn("[DivingCompass] Injection error:", file, e);
      }
    }
  }
  injectMainScript();

  const LAUT = {
    x0: -320, x1: 320, z0: -640, z1: -6, masuk: { x: 0, z: -26 }
  };
  const KERANG_CONFIG = {
    jumlah: 48, jarak_min: 18, dalam_min: 4, jangkau_m: 3.2, buka_detik: 3
  };
  const MUTIARA_RULES = {
    dalam_min_biasa: 18,
    dalam_min_langka: 40
  };

  function makeRng(a) {
    let e = (function(a) {
      let e = 0x811c9dc5;
      for (let i = 0; i < a.length; i++) {
        e ^= a.charCodeAt(i);
        e = Math.imul(e, 0x1000193);
      }
      return e >>> 0;
    })(a) || 1;
    return () => {
      let a = Math.imul((e = (e + 0x6d2b79f5) | 0) ^ (e >>> 15), 1 | e);
      return (((a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a) ^ (a >>> 14)) >>> 0) / 0x100000000;
    };
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }
  function smoothstep(e0, e1, x) {
    let t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  const uBumps = [
    { x: -150, z: -170, r: 46, t: 7 },
    { x: 120, z: -235, r: 52, t: 11 },
    { x: -40, z: -345, r: 40, t: 13 },
    { x: 225, z: -120, r: 38, t: 5 }
  ];
  function getDepth(x, z) {
    let t = clamp((-z - 4) / 620, 0, 1);
    let n = 1.2 + 5.5 * smoothstep(0, 0.2, t) + 28 * smoothstep(0.18, 0.74, t);
    n += Math.sin(0.031 * x + 1.7) * Math.cos(0.027 * z) * 1.5 * smoothstep(0.04, 0.3, t) +
         2.2 * Math.sin(0.011 * x - 0.013 * z) * t;
    for (let b of uBumps) {
      n -= b.t * Math.exp(-((x - b.x) ** 2 + (z - b.z) ** 2) / (b.r * b.r));
    }
    let i = smoothstep(-305, -235, x) * (1 - smoothstep(235, 305, x));
    let s = (z - (-505 + 44 * Math.sin(0.0105 * x + 0.6))) / (34 + 9 * Math.sin(0.021 * x + 2));
    return Math.max(0.9, n + 31 * Math.exp(-s * s) * i);
  }

  function getTodayWIB() {
    let d = new Date(Date.now() + 7 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }

  function generateKerangFallback(hari) {
    let rng = makeRng(`diving:kerang:${hari}`);
    let list = [];
    let attempts = 0;
    while (list.length < KERANG_CONFIG.jumlah && attempts++ < 6000) {
      let x = LAUT.x0 + 22 + rng() * (LAUT.x1 - LAUT.x0 - 44);
      let z = LAUT.z0 + 22 + rng() * (LAUT.z1 - LAUT.z0 - 60);
      let d = getDepth(x, z);
      let r = rng();
      if (d < KERANG_CONFIG.dalam_min) continue;
      if (r > 0.3 + 0.7 * Math.min(1, d / 36)) continue;
      if (Math.hypot(x - LAUT.masuk.x, z - LAUT.masuk.z) < 40) continue;
      if (list.some(k => Math.hypot(k.x - x, k.z - z) < KERANG_CONFIG.jarak_min)) continue;

      let idx = list.length;
      let dRounded = Math.round(10 * d) / 10;
      let putar = Math.round(628 * rng()) / 100;
      let besar = Math.round((0.85 + 0.5 * rng()) * 100) / 100;

      let kategori = "kosong";
      let labelKategori = "Cetek (<18m) - Pasti Kosong";
      let badgeColor = "#718096";

      if (dRounded >= MUTIARA_RULES.dalam_min_langka) {
        kategori = "langka";
        labelKategori = "Palung (≥40m) - Mutiara Langka 300 Koin!";
        badgeColor = "#b794f4";
      } else if (dRounded >= MUTIARA_RULES.dalam_min_biasa) {
        kategori = "biasa";
        labelKategori = "Dalam (≥18m) - Mutiara Biasa 100 Koin";
        badgeColor = "#ecc94b";
      }

      list.push({
        i: idx,
        x: Math.round(10 * x) / 10,
        z: Math.round(10 * z) / 10,
        d: dRounded,
        putar: putar,
        besar: besar,
        kategori: kategori,
        labelKategori: labelKategori,
        badgeColor: badgeColor
      });
    }
    return list;
  }

  // State
  let today = getTodayWIB();
  let allKerang = generateKerangFallback(today);
  let openedSet = new Set();
  const skippedSet = new Set(); // kerang tak terjangkau di sesi ini (tidak disimpan)
  let selectedKerang = null;
  let isAutopilotRunning = false;

  // Rantai otomatis: jeda alami antar kerang. Selama jeda ini HUD tetap berstatus aktif
  // (tombol STOP + hitung mundur) supaya tidak terlihat "berhenti sendiri".
  let chainTimer = null;
  let chainTick = null;
  let chainPending = false;
  let statusNote = null; // { text, color, until } menimpa judul HUD sementara

  function setNote(text, color, ms) {
    statusNote = { text, color: color || "#fbbf24", until: Date.now() + ms };
  }

  function cancelChain() {
    if (chainTimer) clearTimeout(chainTimer);
    if (chainTick) clearInterval(chainTick);
    chainTimer = null;
    chainTick = null;
    if (chainPending) {
      chainPending = false;
      statusNote = null;
      updateAutopilotUI({ active: isAutopilotRunning });
    }
  }

  function scheduleChain(delayMs, why) {
    cancelChain();
    chainPending = true;
    const due = Date.now() + delayMs;
    updateAutopilotUI({ active: true });
    const refresh = () => {
      const s = Math.max(0, Math.ceil((due - Date.now()) / 1000));
      setNote(`⏳ ${why} · lanjut ${s} dtk (klik STOP untuk batal)`, "#38bdf8", 2500);
    };
    refresh();
    chainTick = setInterval(refresh, 500);
    chainTimer = setTimeout(() => {
      clearInterval(chainTick);
      chainTick = null;
      chainTimer = null;
      chainPending = false;
      statusNote = null;
      if (isAutopilotRunning) {
        updateAutopilotUI({ active: true });
        return;
      }
      startNextChain();
    }, delayMs);
  }

  function startNextChain() {
    const next = getNextChainShell();
    console.log("[DivingChain] pilih berikutnya:", next ? "#" + next.i : "tidak ada",
      "| dibuka:", openedSet.size, "| dilewati:", Array.from(skippedSet).join(",") || "-", "| mode:", currentFilterMode);
    if (!next) {
      if (fishHuntEnabled && fishHuntMode === "all" &&
          liveTangkapan.hariIni < liveTangkapan.perHari &&
          liveTangkapan.tasCount < liveTangkapan.tasMaks) {
        sendAutopilotCommand("start", { i: -1, fishOnly: true }, false, false);
        setNote("🐟 Berburu sisa ikan terdekat...", "#38bdf8", 30000);
        return;
      }
      updateAutopilotUI({ active: false });
      setNote("🎉 Semua kerang pada mode ini selesai!", "#22c55e", 60000);
      return;
    }
    selectKerangTarget(next);
    const autoOpen = document.getElementById("ks-auto-open-check")?.checked ?? true;
    const autoChain = document.getElementById("ks-auto-chain-check")?.checked ?? true;
    sendAutopilotCommand("start", next, autoOpen, autoChain);
  }
  const ROUTE_MODE_STORAGE_KEY = "ks_diving_route_mode";
  const VALID_ROUTE_MODES = new Set(["langka", "prioritas_300", "potensial", "all"]);
  let currentFilterMode = "langka"; // "langka" | "prioritas_300" | "potensial" | "all"
  try {
    const savedMode = localStorage.getItem(ROUTE_MODE_STORAGE_KEY);
    if (savedMode && VALID_ROUTE_MODES.has(savedMode)) {
      currentFilterMode = savedMode;
    }
  } catch (e) {}

  let livePlayer = {
    x: LAUT.masuk.x,
    z: LAUT.masuk.z,
    kedalaman: 0.9,
    arah: 0,
    yaw: Math.PI,
    pitch: 0,
    valid: false,
    source: "init"
  };

  try {
    let saved = localStorage.getItem(`ks_opened_kerang_${today}`);
    if (saved) openedSet = new Set(JSON.parse(saved));
  } catch (e) {}

  function saveOpened() {
    try {
      localStorage.setItem(`ks_opened_kerang_${today}`, JSON.stringify(Array.from(openedSet)));
    } catch (e) {}
  }

  // Sinkronisasi koordinat kerang 3D fisik asli dari scene game!
  window.addEventListener("ks_real_kerang_loaded", (e) => {
    if (Array.isArray(e.detail) && e.detail.length > 0) {
      console.log("[DivingCompass] Replaced shell list with real 3D game meshes (", e.detail.length, ")");
      allKerang = e.detail;

      // Update status sudah dibuka langsung dari objek game
      allKerang.forEach(k => {
        if (k.dibuka) openedSet.add(k.i);
      });
      saveOpened();

      // Perbarui target aktif jika sedang memilih
      if (selectedKerang) {
        const updated = allKerang.find(k => k.i === selectedKerang.i);
        if (updated) selectedKerang = updated;
      }

      preloadOptimalRoute();
      renderList();
    }
  });

  window.addEventListener("ks_diving_tick", (e) => {
    if (e.detail && typeof e.detail.x === "number") {
      livePlayer.x = e.detail.x;
      livePlayer.z = e.detail.z;
      livePlayer.kedalaman = e.detail.kedalaman;
      livePlayer.arah = e.detail.arah;
      livePlayer.yaw = typeof e.detail.yaw === "number" ? e.detail.yaw : e.detail.arah;
      livePlayer.valid = true;
      livePlayer.source = e.detail.source || "injected";
    }
    if (e.detail && e.detail.tangkapan) {
      const tk = e.detail.tangkapan;
      liveTangkapan.hariIni = typeof tk.hariIni === "number" ? tk.hariIni : liveTangkapan.hariIni;
      liveTangkapan.perHari = typeof tk.perHari === "number" ? tk.perHari : liveTangkapan.perHari;
      liveTangkapan.tasCount = typeof tk.tasCount === "number" ? tk.tasCount : liveTangkapan.tasCount;
      liveTangkapan.tasMaks = typeof tk.tasMaks === "number" ? tk.tasMaks : liveTangkapan.tasMaks;
      const stEl = document.getElementById("ks-fish-hunt-status");
      if (stEl) {
        stEl.textContent = `Tangkapan: ${liveTangkapan.hariIni}/${liveTangkapan.perHari} · Tas: ${liveTangkapan.tasCount}/${liveTangkapan.tasMaks}`;
      }
      const listEl = document.getElementById("ks-fish-spawn-list");
      if (listEl && Array.isArray(tk.spawns) && tk.spawns.length > 0) {
        const totalSpawn = tk.spawns.reduce((acc, s) => acc + (s.total || 0), 0);
        const totalSisa = tk.spawns.reduce((acc, s) => acc + (s.sisa || 0), 0);
        const rows = tk.spawns.map((s) => {
          const koin = (s.jualMilli / 1000).toFixed(1).replace(/\.0$/, "");
          const icon = s.jenis === "udang" ? "🦐" : s.jenis === "kepiting" ? "🦀" : "🐟";
          return `<div style="display:flex;justify-content:space-between;gap:6px;"><span>${icon} ${s.nama} <span style="color:#fbbf24;">(${koin} koin)</span></span><span style="color:${s.sisa > 0 ? "#4ade80" : "#64748b"};">${s.sisa}/${s.total}</span></div>`;
        }).join("");
        listEl.innerHTML = `<div style="font-weight:bold;color:#bae6fd;margin-bottom:2px;">Total Spawn Laut: ${totalSisa}/${totalSpawn}</div>${rows}`;
      }
    }
  });

  window.addEventListener("ks_shell_opened_auto", (e) => {
    const k = e.detail.kerang;
    const shouldChain = !!e.detail.autoChain;
    const ok = e.detail.ok !== false;

    if (k && typeof k.i === "number" && ok) {
      openedSet.add(k.i);
      saveOpened();
      renderList();
    }
    console.log("[DivingChain] kerang #" + (k && k.i) + (ok ? " terbuka" : " TIDAK terbuka") +
      " | dibuka: " + openedSet.size + " | dilewati: " + skippedSet.size + " | rantai: " + shouldChain);

    if (shouldChain) {
      scheduleChain(chainGapMs(), `Kerang #${k.i} terbuka`);
    } else {
      setNote(`✅ Kerang #${k.i} terbuka`, "#22c55e", 6000);
    }
  });

  window.addEventListener("ks_autopilot_status", (e) => {
    const st = e.detail;
    isAutopilotRunning = !!st.active;
    if (!st.active) autopilotAvoidMode = "none";
    updateAutopilotUI({ active: isAutopilotRunning || chainPending });

    if (st.active) {
      // Auto-pilot mulai: pesan lama dan hitung mundur rantai tidak berlaku lagi.
      statusNote = null;
      return;
    }
    if (st.reason === "arrived") return; // tiba: rantai diurus ks_shell_opened_auto

    const why = {
      no_progress: "tidak bisa didekati",
      open_failed: "gagal dibuka (server menolak)",
      unreachable: "tombol buka tidak muncul",
      locked: "kontrol dikunci game",
      user_input: "dihentikan tombol keyboard",
      manual_stop: "dihentikan manual"
    }[st.reason] || String(st.reason);
    console.warn("[DivingChain] berhenti:", st.reason, "kerang", st.target && st.target.i);

    // Kerang yang tidak bisa didekati atau dibuka: lewati dan lanjut ke kerang berikutnya,
    // jangan biarkan rantai auto-pilot putus. Hanya berlaku di sesi ini.
    const skippable = st.reason === "no_progress" || st.reason === "open_failed" || st.reason === "unreachable";
    if (skippable && st.target && typeof st.target.i === "number") {
      skippedSet.add(st.target.i);
      const autoChain = document.getElementById("ks-auto-chain-check")?.checked ?? true;
      if (autoChain) {
        scheduleChain(1500, `⏭️ Kerang #${st.target.i} ${why}`);
      } else {
        setNote(`⏹ Berhenti: kerang #${st.target.i} ${why}`, "#fbbf24", 15000);
      }
    } else {
      cancelChain();
      setNote(`⏹ Berhenti: ${why}`, "#fbbf24", 15000);
    }
  });

  // Mode anti-nyangkut dari inject.js: none | avoid | blocked | recover
  let autopilotAvoidMode = "none";
  window.addEventListener("ks_autopilot_avoid", (e) => {
    autopilotAvoidMode = (e.detail && e.detail.mode) || "none";
  });

  // Status hiu dari inject.js: clear | flee | hide. Ditampilkan di judul HUD.
  let sharkMode = "clear";
  let sharkDist = null;
  let sharkDepth = null;
  window.addEventListener("ks_autopilot_shark", (e) => {
    const d = e.detail || {};
    sharkMode = d.mode || "clear";
    sharkDist = typeof d.dist === "number" ? d.dist : null;
    sharkDepth = typeof d.depth === "number" ? d.depth : null;
  });

  const HUMANIZE_STORAGE_KEY = "ks_diving_humanize";
  let humanizeEnabled = true;
  try {
    if (localStorage.getItem(HUMANIZE_STORAGE_KEY) === "0") {
      humanizeEnabled = false;
    }
  } catch (e) {}

  const FISH_HUNT_STORAGE_KEY = "ks_diving_fish_hunt";
  const FISH_MODE_STORAGE_KEY = "ks_diving_fish_mode";
  const ROUTE_3D_STORAGE_KEY = "ks_diving_route_3d";
  let fishHuntEnabled = false;
  let fishHuntMode = "near_route"; // "near_route" | "all"
  let route3DEnabled = true;
  let liveTangkapan = { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 };
  try {
    if (localStorage.getItem(FISH_HUNT_STORAGE_KEY) === "1") {
      fishHuntEnabled = true;
    }
    const savedFishMode = localStorage.getItem(FISH_MODE_STORAGE_KEY);
    if (savedFishMode === "all" || savedFishMode === "near_route") {
      fishHuntMode = savedFishMode;
    }
    if (localStorage.getItem(ROUTE_3D_STORAGE_KEY) === "0") {
      route3DEnabled = false;
    }
  } catch (e) {}

  function broadcastRouteLineConfig() {
    window.dispatchEvent(new CustomEvent("ks_route_line_config", {
      detail: {
        enabled: route3DEnabled,
        selectedShell: selectedKerang || null
      }
    }));
  }

  function setRoute3DEnabled(enabled) {
    route3DEnabled = !!enabled;
    try {
      localStorage.setItem(ROUTE_3D_STORAGE_KEY, route3DEnabled ? "1" : "0");
    } catch (e) {}
    const cb = document.getElementById("ks-route-3d-check");
    if (cb) cb.checked = route3DEnabled;
    broadcastRouteLineConfig();
  }

  function broadcastFishHuntConfig() {
    window.dispatchEvent(new CustomEvent("ks_fish_hunt_config", {
      detail: {
        enabled: fishHuntEnabled,
        mode: fishHuntMode,
        remainingShells: preloadedRoute ? preloadedRoute.order : []
      }
    }));
  }

  function setFishHuntEnabled(enabled) {
    fishHuntEnabled = !!enabled;
    try {
      localStorage.setItem(FISH_HUNT_STORAGE_KEY, fishHuntEnabled ? "1" : "0");
    } catch (e) {}
    const cb = document.getElementById("ks-fish-hunt-check");
    if (cb) cb.checked = fishHuntEnabled;
    const opts = document.getElementById("ks-fish-hunt-options");
    if (opts) opts.style.display = fishHuntEnabled ? "flex" : "none";
    broadcastFishHuntConfig();
  }

  function setFishHuntMode(mode) {
    fishHuntMode = mode === "all" ? "all" : "near_route";
    try {
      localStorage.setItem(FISH_MODE_STORAGE_KEY, fishHuntMode);
    } catch (e) {}
    const rNear = document.getElementById("ks-fish-mode-near");
    const rAll = document.getElementById("ks-fish-mode-all");
    if (rNear) rNear.checked = fishHuntMode === "near_route";
    if (rAll) rAll.checked = fishHuntMode === "all";
    broadcastFishHuntConfig();
  }

  function setHumanizeEnabled(enabled) {
    humanizeEnabled = !!enabled;
    try {
      localStorage.setItem(HUMANIZE_STORAGE_KEY, humanizeEnabled ? "1" : "0");
    } catch (e) {}
    const cb = document.getElementById("ks-humanize-check");
    if (cb) cb.checked = humanizeEnabled;
    window.dispatchEvent(new CustomEvent("ks_humanize_toggle", {
      detail: { enabled: humanizeEnabled }
    }));
  }

  function sendAutopilotCommand(action, target, autoOpen = true, autoChain = true) {
    window.dispatchEvent(new CustomEvent("ks_autopilot_command", {
      detail: {
        action,
        target,
        autoOpen,
        autoChain,
        humanize: humanizeEnabled,
        fishHunt: {
          enabled: fishHuntEnabled,
          mode: fishHuntMode,
          remainingShells: preloadedRoute ? preloadedRoute.order : []
        }
      }
    }));
  }

  const divingRoute = globalThis.__KS_DIVING_ROUTE || null;
  let preloadedRoute = { mode: currentFilterMode, order: [], rankById: new Map(), totalDist: 0 };

  function preloadOptimalRoute() {
    const remaining = allKerang.filter(k => !openedSet.has(k.i) && !skippedSet.has(k.i));
    if (!divingRoute) {
      preloadedRoute = { mode: currentFilterMode, order: [], rankById: new Map(), totalDist: 0 };
      return preloadedRoute;
    }
    const startPos = { x: livePlayer.x, z: livePlayer.z, d: livePlayer.kedalaman };
    const plan = divingRoute.planRoute({ mode: currentFilterMode, startPos, shells: remaining });
    const rankById = new Map();
    plan.order.forEach((k, idx) => rankById.set(k.i, idx + 1));
    preloadedRoute = {
      mode: currentFilterMode,
      order: plan.order,
      rankById,
      totalDist: plan.totalDist
    };
    broadcastFishHuntConfig();
    return preloadedRoute;
  }
  preloadOptimalRoute();

  function getNextNearestShell() {
    if (preloadedRoute.mode !== currentFilterMode || (preloadedRoute.order.length === 0 && divingRoute)) {
      preloadOptimalRoute();
    }
    for (const planned of preloadedRoute.order) {
      if (!openedSet.has(planned.i) && !skippedSet.has(planned.i)) {
        const live = allKerang.find(k => k.i === planned.i);
        if (live) return live;
      }
    }

    const px = livePlayer.x, pz = livePlayer.z, pd = livePlayer.kedalaman;
    let candidates = [];

    if (currentFilterMode === "langka") {
      candidates = allKerang.filter(k => !openedSet.has(k.i) && !skippedSet.has(k.i) && k.kategori === "langka");
    } else if (currentFilterMode === "prioritas_300") {
      const langka = allKerang.filter(k => !openedSet.has(k.i) && !skippedSet.has(k.i) && k.kategori === "langka");
      candidates = langka.length > 0
        ? langka
        : allKerang.filter(k => !openedSet.has(k.i) && !skippedSet.has(k.i) && k.kategori === "biasa");
    } else if (currentFilterMode === "potensial") {
      candidates = allKerang.filter(k => !openedSet.has(k.i) && !skippedSet.has(k.i) && (k.kategori === "biasa" || k.kategori === "langka"));
    } else {
      candidates = allKerang.filter(k => !openedSet.has(k.i) && !skippedSet.has(k.i));
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => Math.hypot(a.x - px, a.z - pz, a.d - pd) - Math.hypot(b.x - px, a.z - pz, b.d - pd));
    return candidates[0];
  }

  // Pilihan kerang untuk rantai otomatis: tidak selalu yang terdekat, dan 1-2 kerang
  // dangkal (pasti kosong) per sesi pada urutan acak. Mode "all" tetap memakai semua kerang.
  // Tombol "terdekat" di antarmuka tetap memakai getNextNearestShell yang deterministik.
  const human = globalThis.__KS_DIVING_HUMAN ? globalThis.__KS_DIVING_HUMAN.createHuman() : null;

  function getNextChainShell() {
    if (!humanizeEnabled || !human) return getNextNearestShell();
    const open = (k) => !openedSet.has(k.i) && !skippedSet.has(k.i);
    let primary, shallow = [];
    if (currentFilterMode === "langka") {
      primary = allKerang.filter(k => open(k) && k.kategori === "langka");
      shallow = allKerang.filter(k => open(k) && k.kategori === "kosong");
    } else if (currentFilterMode === "prioritas_300") {
      const langka = allKerang.filter(k => open(k) && k.kategori === "langka");
      primary = langka.length > 0 ? langka : allKerang.filter(k => open(k) && k.kategori === "biasa");
      shallow = allKerang.filter(k => open(k) && k.kategori === "kosong");
    } else if (currentFilterMode === "potensial") {
      primary = allKerang.filter(k => open(k) && (k.kategori === "biasa" || k.kategori === "langka"));
      shallow = allKerang.filter(k => open(k) && k.kategori === "kosong");
    } else {
      primary = allKerang.filter(open);
    }
    return human.pickNext({
      primary, shallow,
      player: { x: livePlayer.x, z: livePlayer.z, d: livePlayer.kedalaman }
    });
  }

  function chainGapMs() {
    return (humanizeEnabled && human) ? human.chainGapMs() : 4200;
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

  // 4. UI: Panah Penunjuk Arah (Nav Compass HUD)
  function createCompassHUD() {
    if (document.getElementById("ks-compass-hud")) return;

    const compass = document.createElement("div");
    compass.id = "ks-compass-hud";
    compass.style.cssText = `
      position: fixed;
      top: 18px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(10, 25, 41, 0.95);
      backdrop-filter: blur(14px);
      border: 2px solid #00e5ff;
      border-radius: 50px;
      padding: 6px 18px 6px 10px;
      display: flex;
      align-items: center;
      gap: 10px;
      z-index: 99998;
      box-shadow: 0 6px 28px rgba(0, 229, 255, 0.45);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #fff;
      user-select: none;
      cursor: grab;
      transition: all 0.2s ease;
    `;

    compass.innerHTML = `
      <div id="ks-compass-drag-handle" style="
        cursor: grab;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 0 2px 0 4px;
        opacity: 0.65;
        font-size: 13px;
        color: #00e5ff;
        user-select: none;
      " title="Geser HUD (Klik & Geser Bebas)">⠿</div>

      <div id="ks-arrow-box" style="
        width: 44px;
        height: 44px;
        background: radial-gradient(circle, rgba(0,229,255,0.28) 0%, rgba(0,0,0,0) 70%);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      ">
        <svg id="ks-arrow-svg" viewBox="0 0 24 24" width="34" height="34" style="
          fill: #00e5ff;
          filter: drop-shadow(0 0 6px #00e5ff);
          transform: rotate(0deg);
          transition: transform 0.04s linear;
        ">
          <!-- Panah Navigasi Segitiga Presisi -->
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
        </svg>
      </div>

      <div style="display: flex; flex-direction: column; cursor: pointer;" id="ks-compass-info">
        <div style="display: flex; align-items: center; gap: 6px;">
          <span id="ks-compass-title" style="font-weight: 800; font-size: 13px; color: #38bdf8;">
            Pilih Target Kerang di Radar
          </span>
          <span id="ks-compass-badge" style="
            font-size: 10px;
            padding: 1px 6px;
            border-radius: 10px;
            background: #0284c7;
            font-weight: bold;
            display: none;
          ">TARGET</span>
        </div>
        <div style="font-size: 11px; color: #cbd5e1; display: flex; gap: 12px; margin-top: 2px;">
          <span id="ks-compass-dist">📍 Jarak: -- m</span>
          <span id="ks-compass-depth">↕ Kedalaman: -- m</span>
        </div>
      </div>

      <button id="ks-hud-autopilot-btn" style="
        background: linear-gradient(135deg, #0284c7, #06b6d4);
        color: white;
        border: none;
        border-radius: 20px;
        padding: 6px 14px;
        font-size: 11px;
        font-weight: bold;
        cursor: pointer;
        display: flex;
        align-items: center;
        gap: 5px;
        box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        transition: all 0.15s ease;
      ">
        <span>🚀 Auto Jalan</span>
      </button>
    `;

    document.body.appendChild(compass);

    makeDraggable(compass, {
      handle: compass,
      storageKey: "ks_hud_pos_compass"
    });

    document.getElementById("ks-hud-autopilot-btn").onclick = (e) => {
      e.stopPropagation();
      toggleAutopilot();
    };

    document.getElementById("ks-compass-info").onclick = () => {
      const radar = document.getElementById("ks-diving-radar-hud");
      if (radar) {
        radar.style.transform = "scale(1.05)";
        setTimeout(() => radar.style.transform = "scale(1)", 180);
      }
    };
  }

  function toggleAutopilot() {
    // STOP juga membatalkan jeda rantai yang sedang berjalan.
    if (isAutopilotRunning || chainPending) {
      const wasChain = chainPending;
      cancelChain();
      if (isAutopilotRunning) {
        sendAutopilotCommand("stop");
      } else if (wasChain) {
        setNote("⏹ Rantai dihentikan", "#fbbf24", 8000);
        updateAutopilotUI({ active: false });
      }
    } else {
      // Target lama yang sudah dibuka tidak dipakai lagi: ambil kerang berikutnya.
      if (selectedKerang && openedSet.has(selectedKerang.i)) selectedKerang = null;
      statusNote = null;
      if (!selectedKerang) {
        const next = getNextNearestShell();
        if (next) selectKerangTarget(next);
      }
      if (selectedKerang) {
        const autoOpen = document.getElementById("ks-auto-open-check")?.checked ?? true;
        const autoChain = document.getElementById("ks-auto-chain-check")?.checked ?? true;
        sendAutopilotCommand("start", selectedKerang, autoOpen, autoChain);
      }
    }
  }

  // Tampilan tombol dihitung dari status nyata (isAutopilotRunning, chainPending), bukan
  // dari argumen event, lalu disinkronkan tiap frame. Jadi tombol tidak bisa tertinggal
  // walau satu event gagal diproses atau HUD dibuat ulang saat pindah halaman.
  //   idle = biru "Auto Jalan" | run = merah berdenyut "STOP" | wait = kuning berdenyut "STOP (jeda)"
  function autopilotMode() {
    return isAutopilotRunning ? "run" : chainPending ? "wait" : "idle";
  }

  function ensureApStyle() {
    if (document.getElementById("ks-ap-style")) return;
    const st = document.createElement("style");
    st.id = "ks-ap-style";
    st.textContent = `
      @keyframes ks-ap-pulse-run { 0%,100% { box-shadow: 0 0 0 0 rgba(239,68,68,0.75); } 50% { box-shadow: 0 0 0 9px rgba(239,68,68,0); } }
      @keyframes ks-ap-pulse-wait { 0%,100% { box-shadow: 0 0 0 0 rgba(245,158,11,0.75); } 50% { box-shadow: 0 0 0 9px rgba(245,158,11,0); } }
      .ks-ap-run { animation: ks-ap-pulse-run 1.1s ease-in-out infinite; }
      .ks-ap-wait { animation: ks-ap-pulse-wait 1.4s ease-in-out infinite; }
    `;
    (document.head || document.documentElement).appendChild(st);
  }

  const AP_LOOK = {
    idle: {
      hud: { bg: "linear-gradient(135deg, #0284c7, #06b6d4)", html: "<span>🚀 Auto Jalan</span>" },
      radar: { bg: "linear-gradient(90deg, #16a34a, #22c55e)", text: "🚀 Mulai Auto Berenang ke Sini" },
      glow: "0 6px 28px rgba(0, 229, 255, 0.45)"
    },
    run: {
      hud: { bg: "#dc2626", html: "<span>⏹ STOP Auto Jalan</span>" },
      radar: { bg: "#dc2626", text: "⏹ Batalkan Auto Berenang" },
      glow: "0 0 32px rgba(239, 68, 68, 0.85)"
    },
    wait: {
      hud: { bg: "#d97706", html: "<span>⏹ STOP (jeda)</span>" },
      radar: { bg: "#d97706", text: "⏹ Batalkan Lanjutan Otomatis" },
      glow: "0 0 32px rgba(245, 158, 11, 0.8)"
    }
  };

  function syncAutopilotUI() {
    const mode = autopilotMode();
    const look = AP_LOOK[mode];
    const apply = (el, bg, setContent) => {
      if (!el || el.dataset.apMode === mode) return;
      el.dataset.apMode = mode;
      el.style.background = bg;
      setContent(el);
      el.classList.remove("ks-ap-run", "ks-ap-wait");
      if (mode !== "idle") el.classList.add("ks-ap-" + mode);
    };
    ensureApStyle();
    apply(document.getElementById("ks-hud-autopilot-btn"), look.hud.bg, (el) => { el.innerHTML = look.hud.html; });
    apply(document.getElementById("ks-radar-autopilot-btn"), look.radar.bg, (el) => { el.textContent = look.radar.text; });
    const compassBox = document.getElementById("ks-compass-hud");
    if (compassBox && compassBox.dataset.apMode !== mode) {
      compassBox.dataset.apMode = mode;
      compassBox.style.boxShadow = look.glow;
    }
  }

  function updateAutopilotUI() {
    syncAutopilotUI();
  }

  // 5. Update Loop Panah Penunjuk Arah (60 FPS) dengan Rumus Game Asli
  function startCompassLoop() {
    createCompassHUD();

    const arrowSvg = document.getElementById("ks-arrow-svg");
    const titleEl = document.getElementById("ks-compass-title");
    const badgeEl = document.getElementById("ks-compass-badge");
    const distEl = document.getElementById("ks-compass-dist");
    const depthEl = document.getElementById("ks-compass-depth");
    const compassBox = document.getElementById("ks-compass-hud");

    let lastListUpdate = 0;

    function tick() {
      requestAnimationFrame(tick);
      syncAutopilotUI();

      const mode = autopilotMode();
      const note = statusNote && statusNote.until > Date.now() ? statusNote : null;
      const shk = sharkMode === "flee"
        ? { text: `🦈 HIU! Kabur naik${sharkDist !== null ? ` · hiu ${Math.round(sharkDist)} m` : ""}${sharkDepth !== null ? ` · kedalaman ${Math.round(sharkDepth)} m` : ""}`, color: "#ef4444" }
        : sharkMode === "hide"
          ? { text: `🦈 Zona aman: menunggu hiu pergi${sharkDist !== null ? ` · hiu ${Math.round(sharkDist)} m` : ""}`, color: "#f97316" }
          : null;

      if (!selectedKerang) {
        const stats = getPotensiStats();
        if (titleEl) {
          if (shk) {
            titleEl.textContent = shk.text;
            titleEl.style.color = shk.color;
          } else if (note) {
            titleEl.textContent = note.text;
            titleEl.style.color = note.color;
          } else {
            titleEl.textContent = stats.availablePotensi > 0 ? "Pilih Target Kerang di Radar" : "🎉 Semua Kerang Potensi Selesai!";
            titleEl.style.color = stats.availablePotensi > 0 ? "#38bdf8" : "#22c55e";
          }
        }
        if (badgeEl) {
          badgeEl.style.display = mode === "wait" ? "inline-block" : "none";
          badgeEl.textContent = "JEDA";
          badgeEl.style.background = "#d97706";
        }
        if (distEl) {
          distEl.innerHTML = `✨ Potensi Sisa: <b>${stats.availablePotensi}</b> kerang`;
        }
        if (depthEl) {
          depthEl.innerHTML = `💎 300k: <b>${stats.langkaAvailable}</b> | 🟡 100k: <b>${stats.biasaAvailable}</b>`;
        }
        if (arrowSvg) {
          arrowSvg.style.transform = "rotate(0deg)";
          arrowSvg.style.fill = "#94a3b8";
          arrowSvg.style.filter = "none";
        }
        if (compassBox) {
          compassBox.style.borderColor = shk ? "#ef4444" : mode === "wait" ? "#f59e0b" : "rgba(255,255,255,0.2)";
        }
        return;
      }

      const px = livePlayer.x;
      const pz = livePlayer.z;
      const pd = livePlayer.kedalaman;
      // Gunakan yaw kamera aktual
      const playerYaw = typeof livePlayer.yaw === "number" ? livePlayer.yaw : livePlayer.arah;

      const dx = selectedKerang.x - px;
      const dz = selectedKerang.z - pz;
      const dd = selectedKerang.d - pd;

      const distXZ = Math.hypot(dx, dz);
      const dist3D = Math.hypot(distXZ, dd);

      // FORMULA ASLI TEPAT GAME KAMPUNG SEBELAH:
      // af = (yaw, targetAngle) => diff normalisasi ke [-PI, PI]
      // rotasi = -diff (dalam radian)
      const targetAngle = Math.atan2(dx, dz);
      let diff = (targetAngle - playerYaw) % (2 * Math.PI);
      if (diff > Math.PI) diff -= 2 * Math.PI;
      if (diff < -Math.PI) diff += 2 * Math.PI;

      // Rotasi CSS persis dengan orientasi viewport: -diff
      const rotasiRad = -diff;
      const deg = (rotasiRad * 180) / Math.PI;

      if (arrowSvg) {
        arrowSvg.style.transform = `rotate(${deg}deg)`;

        if (dist3D <= 3.2) {
          arrowSvg.style.fill = "#22c55e";
          arrowSvg.style.filter = "drop-shadow(0 0 10px #22c55e)";
          if (compassBox) {
            compassBox.style.borderColor = "#22c55e";
          }
        } else {
          const color = isAutopilotRunning ? "#38bdf8" : (selectedKerang.badgeColor || "#00e5ff");
          arrowSvg.style.fill = color;
          arrowSvg.style.filter = `drop-shadow(0 0 8px ${color})`;
          if (compassBox) {
            compassBox.style.borderColor = shk ? "#ef4444" : isAutopilotRunning ? "#ef4444" : mode === "wait" ? "#f59e0b" : color;
          }
        }
      }

      if (titleEl) {
        if (shk) {
          titleEl.textContent = shk.text;
          titleEl.style.color = shk.color;
        } else if (note && !isAutopilotRunning) {
          titleEl.textContent = note.text;
          titleEl.style.color = note.color;
        } else if (isAutopilotRunning) {
          if (autopilotAvoidMode === "recover") {
            titleEl.textContent = `🛟 Lepas dari batu → Kerang #${selectedKerang.i}`;
            titleEl.style.color = "#fbbf24";
          } else if (autopilotAvoidMode === "avoid" || autopilotAvoidMode === "blocked") {
            titleEl.textContent = `🪨 Menghindari batu → Kerang #${selectedKerang.i}`;
            titleEl.style.color = "#fbbf24";
          } else {
            titleEl.textContent = `🚀 Auto Berenang ke Kerang #${selectedKerang.i}...`;
            titleEl.style.color = "#38bdf8";
          }
        } else if (dist3D <= 3.2) {
          titleEl.textContent = `🎯 SIAP BUKA! Kerang #${selectedKerang.i}`;
          titleEl.style.color = "#22c55e";
        } else {
          titleEl.textContent = `Kerang #${selectedKerang.i} (${selectedKerang.kategori === "langka" ? "💎 300 Koin" : "🟡 100 Koin"})`;
          titleEl.style.color = selectedKerang.badgeColor || "#38bdf8";
        }
      }

      if (badgeEl) {
        badgeEl.style.display = "inline-block";
        badgeEl.textContent = isAutopilotRunning ? "AUTO" : mode === "wait" ? "JEDA" : (selectedKerang.kategori === "langka" ? "LANGKA" : "POTENSIAL");
        badgeEl.style.background = isAutopilotRunning ? "#0284c7" : mode === "wait" ? "#d97706" : (selectedKerang.badgeColor || "#0284c7");
      }

      if (distEl) {
        distEl.innerHTML = `📍 Jarak: <b>${dist3D.toFixed(1)}m</b>`;
      }

      if (depthEl) {
        if (dd > 1.2) {
          depthEl.innerHTML = `⬇ Turun: <b>${dd.toFixed(1)}m</b> (Target ${selectedKerang.d}m)`;
          depthEl.style.color = "#38bdf8";
        } else if (dd < -1.2) {
          depthEl.innerHTML = `⬆ Naik: <b>${Math.abs(dd).toFixed(1)}m</b> (Target ${selectedKerang.d}m)`;
          depthEl.style.color = "#fbbf24";
        } else {
          depthEl.innerHTML = `🎯 Kedalaman Pas (<b>${selectedKerang.d}m</b>)`;
          depthEl.style.color = "#4ade80";
        }
      }

      const now = Date.now();
      if (now - lastListUpdate > 1000) {
        lastListUpdate = now;
        updateListDistances();
      }
    }

    requestAnimationFrame(tick);
  }

  // 6. Floating Radar HUD di Pojok Kanan
  function initRadarUI() {
    if (document.getElementById("ks-diving-radar-hud")) return;

    const hud = document.createElement("div");
    hud.id = "ks-diving-radar-hud";
    hud.style.cssText = `
      position: fixed;
      top: 16px;
      right: 16px;
      width: 330px;
      max-height: 85vh;
      background: rgba(10, 25, 41, 0.94);
      backdrop-filter: blur(10px);
      border: 1px solid rgba(0, 229, 255, 0.4);
      border-radius: 12px;
      color: #fff;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      z-index: 99999;
      box-shadow: 0 8px 32px rgba(0,0,0,0.6);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transition: all 0.2s ease;
    `;

    hud.innerHTML = `
      <div id="ks-radar-header" style="background: rgba(0, 229, 255, 0.15); padding: 10px 14px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(0, 229, 255, 0.2); cursor: grab; user-select: none;">
        <div style="font-weight: bold; color: #00e5ff; display: flex; align-items: center; gap: 6px;">
          <span style="opacity: 0.7; font-size: 13px;" title="Geser Posisi HUD (Klik & Geser Bebas)">⠿</span>
          <span>🧭 Radar & Auto-Pilot Diving</span>
        </div>
        <button id="ks-radar-toggle" style="background: none; border: none; color: #90caf9; cursor: pointer; font-size: 14px; font-weight: bold; padding: 2px 6px;">_</button>
      </div>

      <div id="ks-radar-content" style="padding: 10px; overflow-y: auto; flex: 1;">
        <!-- Status Hiu Realtime -->
        <div style="background: rgba(239, 68, 68, 0.15); border: 1px solid rgba(239, 68, 68, 0.3); padding: 8px; border-radius: 6px; margin-bottom: 8px; font-size: 11px;">
          <div style="font-weight: bold; color: #f87171; margin-bottom: 2px;">⚠️ Panduan Keamanan Hiu:</div>
          <div style="color: #fca5a5; line-height: 1.3;">
            Hiu <b>TIDAK AKAN</b> menyerang di kedalaman &lt; 6 meter. Tekan tombol kontrol keyboard kapan saja untuk membatalkan Auto-Pilot!
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-bottom: 6px;">
          <button id="ks-filter-rare" style="padding: 6px 4px; background: #7c3aed; color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 11px; font-weight: bold;">💎 Hanya 300</button>
          <button id="ks-filter-priority" style="padding: 6px 4px; background: rgba(255,255,255,0.1); color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 11px;">👑 Prioritas 300</button>
          <button id="ks-filter-potensial" style="padding: 6px 4px; background: rgba(255,255,255,0.1); color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 11px;">⚡ Semua Terdekat</button>
          <button id="ks-filter-all" style="padding: 6px 4px; background: rgba(255,255,255,0.1); color: white; border: none; border-radius: 4px; cursor: pointer; font-size: 11px;">🐚 Semua</button>
        </div>
        <div id="ks-route-summary" style="font-size: 10px; color: #38bdf8; background: rgba(56, 189, 248, 0.1); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 4px; padding: 4px 7px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
          <span>🗺️ Rute Optimal: --</span>
          <span id="ks-route-dist">-- m</span>
        </div>

        <!-- Status Kerang Potensi Tersedia -->
        <div style="background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(56, 189, 248, 0.3); border-radius: 6px; padding: 8px; margin-bottom: 8px;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <div style="font-weight: bold; font-size: 11px; color: #38bdf8; display: flex; align-items: center; gap: 4px;">
              <span>✨ Potensi Tersedia:</span>
              <span id="ks-potensi-available-num" style="color: #4ade80; font-size: 12px; font-weight: 800;">--</span>
            </div>
            <button id="ks-reset-opened-btn" style="background: none; border: none; color: #94a3b8; cursor: pointer; text-decoration: underline; font-size: 10px; padding: 0;">🔄 Reset Kerang</button>
          </div>
          
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 6px;">
            <div style="background: rgba(124, 58, 237, 0.2); border: 1px solid rgba(168, 85, 247, 0.35); border-radius: 4px; padding: 5px 6px;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="color: #c084fc; font-weight: bold; font-size: 10px;">💎 300 Koin</span>
                <span id="ks-stat-langka-count" style="font-size: 11px; font-weight: 800; color: #f3e8ff;">-- sisa</span>
              </div>
              <div style="font-size: 9px; color: #94a3b8; margin-top: 2px;">Palung (≥40m)</div>
            </div>
            <div style="background: rgba(234, 179, 8, 0.15); border: 1px solid rgba(234, 179, 8, 0.35); border-radius: 4px; padding: 5px 6px;">
              <div style="display: flex; justify-content: space-between; align-items: center;">
                <span style="color: #facc15; font-weight: bold; font-size: 10px;">🟡 100 Koin</span>
                <span id="ks-stat-biasa-count" style="font-size: 11px; font-weight: 800; color: #fef08a;">-- sisa</span>
              </div>
              <div style="font-size: 9px; color: #94a3b8; margin-top: 2px;">Dalam (≥18m)</div>
            </div>
          </div>
          
          <div style="display: flex; justify-content: space-between; font-size: 10px; color: #94a3b8; border-top: 1px solid rgba(255,255,255,0.08); padding-top: 4px;">
            <span id="ks-stat-total-opened">Sudah dibuka: 0 kerang</span>
            <span style="color: #64748b;">Cetek (&lt;18m): 100% kosong</span>
          </div>
        </div>

        <button id="ks-pick-nearest" style="width: 100%; padding: 7px; background: linear-gradient(90deg, #0284c7, #06b6d4); color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: bold; margin-bottom: 8px;">
          ⚡ Arahkan Panah ke Kerang Terdekat
        </button>

        <button id="ks-copy-log-btn" style="width: 100%; padding: 5px; background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.2); color: #cbd5e1; border-radius: 6px; cursor: pointer; font-size: 11px; margin-bottom: 8px;">
          📋 Salin Log Diagnostik
        </button>

        <div style="display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; margin-bottom: 8px;">
          <input type="checkbox" id="ks-humanize-check" ${humanizeEnabled ? "checked" : ""} style="cursor: pointer;">
          <label for="ks-humanize-check" style="font-size: 11px; color: #cbd5e1; cursor: pointer;">🧍 <b>Mode Manusia</b> (goyang arah, jeda, acak target)</label>
        </div>

        <div style="display: flex; align-items: center; gap: 6px; padding: 6px 8px; background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 6px; margin-bottom: 8px;">
          <input type="checkbox" id="ks-route-3d-check" ${route3DEnabled ? "checked" : ""} style="cursor: pointer;">
          <label for="ks-route-3d-check" style="font-size: 11px; color: #cbd5e1; cursor: pointer;">🗺️ <b>Garis Rute 3D</b> (tampilkan jalur di laut)</label>
        </div>

        <div style="padding: 6px 8px; background: rgba(14, 165, 233, 0.08); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: 6px; margin-bottom: 8px;">
          <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <input type="checkbox" id="ks-fish-hunt-check" ${fishHuntEnabled ? "checked" : ""} style="cursor: pointer;">
              <label for="ks-fish-hunt-check" style="font-size: 11px; color: #e0f2fe; cursor: pointer;">🐟 <b>Buru Ikan Sekalian</b> (Tombak &amp; Tangan)</label>
            </div>
          </div>
          <div id="ks-fish-hunt-options" style="display: ${fishHuntEnabled ? "flex" : "none"}; flex-direction: column; gap: 4px; margin-top: 6px; padding-left: 18px; border-top: 1px solid rgba(56, 189, 248, 0.15); padding-top: 5px;">
            <label style="display: flex; align-items: center; gap: 6px; font-size: 11px; color: #cbd5e1; cursor: pointer;">
              <input type="radio" name="ks-fish-mode" id="ks-fish-mode-near" value="near_route" ${fishHuntMode === "near_route" ? "checked" : ""} style="cursor: pointer;">
              <span>Hanya ikan terdekat dari rute kerang</span>
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size: 11px; color: #cbd5e1; cursor: pointer;">
              <input type="radio" name="ks-fish-mode" id="ks-fish-mode-all" value="all" ${fishHuntMode === "all" ? "checked" : ""} style="cursor: pointer;">
              <span>Semua ikan (prioritas paling mahal)</span>
            </label>
            <div id="ks-fish-hunt-status" style="font-size: 10px; color: #7dd3fc; margin-top: 2px;">Tangkapan: 0/12 · Tas: 0/12</div>
            <div id="ks-fish-spawn-list" style="font-size: 10px; color: #cbd5e1; margin-top: 4px; padding: 4px 6px; background: rgba(15, 23, 42, 0.55); border-radius: 4px; display: flex; flex-direction: column; gap: 2px;">Menunggu data spawn ikan...</div>
          </div>
        </div>

        <div id="ks-target-tracker" style="display: none; background: rgba(0, 229, 255, 0.12); border: 1px dashed #00e5ff; border-radius: 6px; padding: 10px; margin-bottom: 8px;">
          <div style="font-weight: bold; color: #38bdf8; font-size: 12px; margin-bottom: 4px;" id="ks-target-title">Target: Kerang #X</div>
          <div style="font-size: 11px; margin-bottom: 8px;" id="ks-target-coords">X: 0, Z: 0, Dalam: 0m</div>

          <div style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <input type="checkbox" id="ks-auto-open-check" checked style="cursor: pointer;">
              <label for="ks-auto-open-check" style="font-size: 11px; color: #cbd5e1; cursor: pointer;">✅ <b>Otomatis buka</b> saat tiba</label>
            </div>
            <div style="display: flex; align-items: center; gap: 6px;">
              <input type="checkbox" id="ks-auto-chain-check" checked style="cursor: pointer;">
              <label for="ks-auto-chain-check" style="font-size: 11px; color: #cbd5e1; cursor: pointer;">🔁 <b>Lanjut ke kerang berikutnya</b> (Loop)</label>
            </div>
          </div>

          <button id="ks-radar-autopilot-btn" style="width: 100%; padding: 7px; background: linear-gradient(90deg, #16a34a, #22c55e); border: none; color: white; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: bold; margin-bottom: 6px;">
            🚀 Mulai Auto Berenang ke Sini
          </button>

          <button id="ks-mark-opened" style="width: 100%; padding: 5px; background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: #cbd5e1; border-radius: 6px; cursor: pointer; font-size: 11px;">
            Tandai Sudah Dibuka Manual
          </button>
        </div>

        <div id="ks-kerang-list" style="display: flex; flex-direction: column; gap: 6px;"></div>
      </div>
    `;

    document.body.appendChild(hud);

    makeDraggable(hud, {
      handle: document.getElementById("ks-radar-header"),
      storageKey: "ks_hud_pos_diving_radar"
    });

    let minimized = false;
    document.getElementById("ks-radar-toggle").onclick = () => {
      minimized = !minimized;
      document.getElementById("ks-radar-content").style.display = minimized ? "none" : "block";
      document.getElementById("ks-radar-toggle").textContent = minimized ? "□" : "_";
    };

    function updateFilterButtons() {
      const btnRare = document.getElementById("ks-filter-rare");
      const btnPri = document.getElementById("ks-filter-priority");
      const btnPot = document.getElementById("ks-filter-potensial");
      const btnAll = document.getElementById("ks-filter-all");

      if (btnRare) btnRare.style.background = currentFilterMode === "langka" ? "#7c3aed" : "rgba(255,255,255,0.1)";
      if (btnPri) btnPri.style.background = currentFilterMode === "prioritas_300" ? "#d97706" : "rgba(255,255,255,0.1)";
      if (btnPot) btnPot.style.background = currentFilterMode === "potensial" ? "#0284c7" : "rgba(255,255,255,0.1)";
      if (btnAll) btnAll.style.background = currentFilterMode === "all" ? "#475569" : "rgba(255,255,255,0.1)";
    }

    function setFilterMode(mode) {
      currentFilterMode = mode;
      try {
        localStorage.setItem(ROUTE_MODE_STORAGE_KEY, mode);
      } catch (e) {}
      preloadOptimalRoute();
      updateFilterButtons();
      renderList();
    }

    document.getElementById("ks-filter-rare").onclick = () => setFilterMode("langka");
    const btnPriority = document.getElementById("ks-filter-priority");
    if (btnPriority) btnPriority.onclick = () => setFilterMode("prioritas_300");
    document.getElementById("ks-filter-potensial").onclick = () => setFilterMode("potensial");
    document.getElementById("ks-filter-all").onclick = () => setFilterMode("all");

    document.getElementById("ks-pick-nearest").onclick = () => {
      const next = getNextNearestShell();
      if (next) selectKerangTarget(next);
    };

    // Log diagnostik: inject.js (dunia halaman) menyimpan buffer 400 entri dan membalas
    // event ks_diving_dump. Salin berhasil bila diizinkan browser; kalau tidak, tampil kotak teks.
    const copyBtn = document.getElementById("ks-copy-log-btn");
    if (copyBtn) {
      copyBtn.onclick = () => {
        const flash = (t) => {
          copyBtn.textContent = t;
          setTimeout(() => { copyBtn.textContent = "📋 Salin Log Diagnostik"; }, 2500);
        };
        let answered = false;
        const onResult = (ev) => {
          answered = true;
          window.removeEventListener("ks_diving_dump_result", onResult);
          const text = (ev.detail && ev.detail.text) || "";
          const fallback = () => {
            const ta = document.createElement("textarea");
            ta.value = text;
            ta.style.cssText = "position:fixed;left:8px;bottom:8px;width:420px;height:160px;z-index:2147483647;font-size:10px;";
            document.body.appendChild(ta);
            ta.select();
            let ok = false;
            try { ok = document.execCommand("copy"); } catch (_) {}
            if (ok) ta.remove();
            flash(ok ? "✅ Log tersalin" : "⚠️ Salin manual dari kotak teks");
          };
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => flash("✅ Log tersalin"), fallback);
          } else {
            fallback();
          }
        };
        window.addEventListener("ks_diving_dump_result", onResult);
        window.dispatchEvent(new CustomEvent("ks_diving_dump"));
        setTimeout(() => {
          if (!answered) {
            window.removeEventListener("ks_diving_dump_result", onResult);
            flash("⚠️ Log belum siap (muat ulang tab)");
          }
        }, 1500);
      };
    }

    const resetBtn = document.getElementById("ks-reset-opened-btn");
    if (resetBtn) {
      resetBtn.onclick = () => {
        if (confirm("Reset semua tanda kerang yang sudah dibuka untuk sesi baru?")) {
          openedSet.clear();
          saveOpened();
          preloadOptimalRoute();
          renderList();
        }
      };
    }

    const humanizeCheck = document.getElementById("ks-humanize-check");
    if (humanizeCheck) {
      humanizeCheck.checked = humanizeEnabled;
      humanizeCheck.onchange = () => {
        setHumanizeEnabled(!!humanizeCheck.checked);
      };
    }

    const fishHuntCheck = document.getElementById("ks-fish-hunt-check");
    if (fishHuntCheck) {
      fishHuntCheck.checked = fishHuntEnabled;
      fishHuntCheck.onchange = () => {
        setFishHuntEnabled(!!fishHuntCheck.checked);
      };
    }
    const route3DCheck = document.getElementById("ks-route-3d-check");
    if (route3DCheck) {
      route3DCheck.checked = route3DEnabled;
      route3DCheck.onchange = () => {
        setRoute3DEnabled(!!route3DCheck.checked);
      };
    }
    broadcastRouteLineConfig();
    const fishModeNear = document.getElementById("ks-fish-mode-near");
    const fishModeAll = document.getElementById("ks-fish-mode-all");
    if (fishModeNear) {
      fishModeNear.onchange = () => { if (fishModeNear.checked) setFishHuntMode("near_route"); };
    }
    if (fishModeAll) {
      fishModeAll.onchange = () => { if (fishModeAll.checked) setFishHuntMode("all"); };
    }
    broadcastFishHuntConfig();

    document.getElementById("ks-radar-autopilot-btn").onclick = () => {
      toggleAutopilot();
    };

    document.getElementById("ks-mark-opened").onclick = () => {
      if (selectedKerang) {
        openedSet.add(selectedKerang.i);
        saveOpened();
        selectedKerang = null;
        document.getElementById("ks-target-tracker").style.display = "none";
        renderList();
      }
    };

    updateFilterButtons();
    renderList();
  }

  function selectKerangTarget(k) {
    selectedKerang = k;
    broadcastRouteLineConfig();
    const tracker = document.getElementById("ks-target-tracker");
    if (tracker) {
      tracker.style.display = "block";
      document.getElementById("ks-target-title").textContent = `Target: Kerang #${k.i} (${k.kategori === "langka" ? "💎 Langka 300 Koin" : k.kategori === "biasa" ? "🟡 Biasa 100 Koin" : "Cetek"})`;
      document.getElementById("ks-target-coords").innerHTML = `
        Koordinat: X: <b>${k.x}</b>, Z: <b>${k.z}</b> | Kedalaman: <b>${k.d}m</b>
      `;
    }
    renderList();
  }

  function getPotensiStats() {
    const langkaTotal = allKerang.filter(k => k.kategori === "langka").length;
    const langkaOpened = allKerang.filter(k => k.kategori === "langka" && openedSet.has(k.i)).length;
    const langkaAvailable = Math.max(0, langkaTotal - langkaOpened);

    const biasaTotal = allKerang.filter(k => k.kategori === "biasa").length;
    const biasaOpened = allKerang.filter(k => k.kategori === "biasa" && openedSet.has(k.i)).length;
    const biasaAvailable = Math.max(0, biasaTotal - biasaOpened);

    const totalPotensi = langkaTotal + biasaTotal;
    const openedPotensi = langkaOpened + biasaOpened;
    const availablePotensi = Math.max(0, totalPotensi - openedPotensi);
    const totalAvailable = Math.max(0, allKerang.length - openedSet.size);

    return {
      langkaTotal,
      langkaOpened,
      langkaAvailable,
      biasaTotal,
      biasaOpened,
      biasaAvailable,
      totalPotensi,
      openedPotensi,
      availablePotensi,
      totalAvailable
    };
  }

  function updatePotensiStatsUI() {
    const stats = getPotensiStats();

    const elAvail = document.getElementById("ks-potensi-available-num");
    if (elAvail) elAvail.textContent = `${stats.availablePotensi} / ${stats.totalPotensi} sisa`;

    const elLangka = document.getElementById("ks-stat-langka-count");
    if (elLangka) elLangka.textContent = `${stats.langkaAvailable} / ${stats.langkaTotal} sisa`;

    const elBiasa = document.getElementById("ks-stat-biasa-count");
    if (elBiasa) elBiasa.textContent = `${stats.biasaAvailable} / ${stats.biasaTotal} sisa`;

    const elOpened = document.getElementById("ks-stat-total-opened");
    if (elOpened) elOpened.textContent = `Sudah dibuka: ${openedSet.size} / ${allKerang.length} kerang`;

    const btnRare = document.getElementById("ks-filter-rare");
    if (btnRare) btnRare.innerHTML = `💎 Hanya 300 (<b>${stats.langkaAvailable}</b>)`;

    const btnPri = document.getElementById("ks-filter-priority");
    if (btnPri) btnPri.innerHTML = `👑 Prioritas 300 (<b>${stats.availablePotensi}</b>)`;

    const btnPot = document.getElementById("ks-filter-potensial");
    if (btnPot) btnPot.innerHTML = `⚡ Semua Terdekat (<b>${stats.availablePotensi}</b>)`;

    const btnAll = document.getElementById("ks-filter-all");
    if (btnAll) btnAll.innerHTML = `🐚 Semua (<b>${stats.totalAvailable}</b>)`;

    const routeSummary = document.getElementById("ks-route-summary");
    if (routeSummary) {
      const activeCount = preloadedRoute.order.filter(k => !openedSet.has(k.i) && !skippedSet.has(k.i)).length;
      const modeLabel = {
        langka: "Hanya 300",
        prioritas_300: "Prioritas 300",
        potensial: "Semua Terdekat",
        all: "Semua"
      }[currentFilterMode] || currentFilterMode;
      const distStr = Math.round(preloadedRoute.totalDist || 0);
      routeSummary.innerHTML = `<span>🗺️ Rute ${modeLabel}: <b>${activeCount}</b> kerang</span><span>~${distStr}m</span>`;
    }
  }

  function renderList() {
    updatePotensiStatsUI();

    const listContainer = document.getElementById("ks-kerang-list");
    if (!listContainer) return;
    listContainer.innerHTML = "";

    const px = livePlayer.x;
    const pz = livePlayer.z;
    const pd = livePlayer.kedalaman;

    let filtered = allKerang.filter(k => {
      if (currentFilterMode === "langka") return k.kategori === "langka";
      if (currentFilterMode === "prioritas_300" || currentFilterMode === "potensial") {
        return k.kategori === "biasa" || k.kategori === "langka";
      }
      return true;
    });

    filtered.sort((a, b) => {
      let openedA = openedSet.has(a.i) ? 1 : 0;
      let openedB = openedSet.has(b.i) ? 1 : 0;
      if (openedA !== openedB) return openedA - openedB;
      const rankA = preloadedRoute.rankById.get(a.i);
      const rankB = preloadedRoute.rankById.get(b.i);
      if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
      if (rankA !== undefined) return -1;
      if (rankB !== undefined) return 1;
      let distA = Math.hypot(a.x - px, a.z - pz, a.d - pd);
      let distB = Math.hypot(b.x - px, b.z - pz, b.d - pd);
      return distA - distB;
    });

    filtered.forEach(k => {
      const isOpened = openedSet.has(k.i);
      const isSelected = selectedKerang && selectedKerang.i === k.i;
      const dist = Math.hypot(k.x - px, k.z - pz, k.d - pd).toFixed(1);
      const rank = !isOpened ? preloadedRoute.rankById.get(k.i) : null;
      const rankBadge = rank ? `<span style="background: rgba(56,189,248,0.2); color: #38bdf8; padding: 1px 4px; border-radius: 3px; font-size: 10px; margin-right: 4px;">#${rank}</span>` : "";

      const item = document.createElement("div");
      item.id = `ks-item-${k.i}`;
      item.style.cssText = `
        padding: 8px;
        background: ${isSelected ? "rgba(0, 229, 255, 0.22)" : isOpened ? "rgba(255,255,255,0.02)" : "rgba(255,255,255,0.06)"};
        border-left: 4px solid ${isOpened ? "#475569" : k.badgeColor};
        border-radius: 4px;
        cursor: pointer;
        opacity: ${isOpened ? "0.45" : "1"};
        text-decoration: ${isOpened ? "line-through" : "none"};
      `;

      item.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
          <span style="font-weight: bold; color: ${isOpened ? "#94a3b8" : k.badgeColor};">${rankBadge}Kerang #${k.i}</span>
          <span class="ks-dist-val" style="font-size: 11px; color: #38bdf8; font-weight: bold;">📍 ${dist}m</span>
        </div>
        <div style="font-size: 11px; color: #cbd5e1;">${k.labelKategori}</div>
        <div style="font-size: 10px; color: #94a3b8;">X: ${k.x}, Z: ${k.z} (Kedalaman ${k.d}m)</div>
      `;

      item.onclick = () => selectKerangTarget(k);
      listContainer.appendChild(item);
    });
  }

  function updateListDistances() {
    const px = livePlayer.x;
    const pz = livePlayer.z;
    const pd = livePlayer.kedalaman;

    allKerang.forEach(k => {
      const el = document.getElementById(`ks-item-${k.i}`);
      if (el) {
        const distEl = el.querySelector(".ks-dist-val");
        if (distEl) {
          const dist = Math.hypot(k.x - px, k.z - pz, k.d - pd).toFixed(1);
          distEl.textContent = `📍 ${dist}m`;
        }
      }
    });
  }

  let divingInitialized = false;

  function initAll() {
    if (!window.location.pathname.startsWith("/diving")) {
      return;
    }
    if (divingInitialized && document.getElementById("ks-compass-hud")) {
      return;
    }
    divingInitialized = true;
    initRadarUI();
    startCompassLoop();
  }

  // Pantau perpindahan rute SPA (Next.js client-side navigation)
  let lastRoute = window.location.pathname;
  setInterval(() => {
    const cur = window.location.pathname;
    if (cur !== lastRoute) {
      lastRoute = cur;
      if (cur.startsWith("/diving")) {
        initAll();
      } else {
        const hud = document.getElementById("ks-diving-radar-hud");
        const cmp = document.getElementById("ks-compass-hud");
        if (hud) hud.remove();
        if (cmp) cmp.remove();
        divingInitialized = false;
      }
    }
  }, 500);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    setTimeout(initAll, 800);
  }
})();
