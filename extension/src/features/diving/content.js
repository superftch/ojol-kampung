// KampungSebelah - Diving Radar & Pearl Compass Content Script (v1.8.0)
// Menggunakan Objek Kerang 3D Asli dari Game & Auto-Pilot Berenang Langsung
import { escapeHtml as escapeHudHtml } from "../../shared/html.ts";

import humanApiModule from "./human.ts";
import routeApiModule from "./route.ts";

export function start() {
  console.log("[DivingCompass] Content script v1.8.0 loaded");

  // Modul dunia halaman (game-bridge + diving-*) dimuat oleh manifest (content script world: "MAIN").

  const LAUT = {
    x0: -320, x1: 320, z0: -640, z1: -6, masuk: { x: 0, z: -26 }
  };
  const KERANG_CONFIG = {
    jumlah: 72, jarak_min: 18, dalam_min: 4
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

  function describeShell(k) {
    if (k.d >= MUTIARA_RULES.dalam_min_langka) {
      return { ...k, kategori: "langka", labelKategori: "Palung (≥40m) - Mutiara Langka 300 Koin!", badgeColor: "#b794f4" };
    }
    if (k.d >= MUTIARA_RULES.dalam_min_biasa) {
      return { ...k, kategori: "biasa", labelKategori: "Dalam (≥18m) - Mutiara Biasa 100 Koin", badgeColor: "#ecc94b" };
    }
    return { ...k, kategori: "kosong", labelKategori: "Cetek (<18m) - Pasti Kosong", badgeColor: "#718096" };
  }

  function generateKerangFallback(hari, jumlah = KERANG_CONFIG.jumlah) {
    let rng = makeRng(`diving:kerang:${hari}`);
    let list = [];
    let attempts = 0;
    while (list.length < jumlah && attempts++ < 6000) {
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

      list.push(describeShell({
        i: idx,
        x: Math.round(10 * x) / 10,
        z: Math.round(10 * z) / 10,
        d: dRounded,
        putar: putar,
        besar: besar
      }));
    }
    return list;
  }

  // State
  let today = getTodayWIB();
  let allKerang = generateKerangFallback(today);
  let shellCount = KERANG_CONFIG.jumlah;
  let skipRules = [{ hari: "2026-12-02", i: 36, x: 207.2, z: -451.1, d: 46.6 }];
  let hasSceneLayout = false;
  let openedSet = new Set();
  const dailySkipped = new Set();
  const chainFailures = new Set();
  let selectedKerang = null;
  let activeShell = null;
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
    if (fishHuntEnabled && fishForceEnabled) {
      sendAutopilotCommand("start", { i: -1, fishOnly: true }, false, false);
      setNote("⚡🐟 Paksa Buru: mengabaikan kerang...", "#38bdf8", 30000);
      return;
    }
    const next = getNextChainShell();
    console.log("[DivingChain] pilih berikutnya:", next ? "#" + next.i : "tidak ada",
      "| mode:", currentFilterMode);
    if (!next) {
      clearChainFailures();
      if (fishHuntEnabled && fishHuntMode === "all" &&
          liveTangkapan.hariIni < liveTangkapan.perHari &&
          liveTangkapan.tasCount < liveTangkapan.tasMaks) {
        sendAutopilotCommand("start", { i: -1, fishOnly: true }, false, false);
        setNote("🐟 Berburu sisa ikan terdekat...", "#38bdf8", 30000);
        return;
      }
      updateAutopilotUI({ active: false });
      setNote("Tidak ada kerang lagi di rute ini", "#22c55e", 60000);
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

  function loadOpened() {
    try {
      const saved = JSON.parse(localStorage.getItem(`ks_opened_kerang_${today}`));
      if (Array.isArray(saved)) return new Set(saved.filter(i => Number.isInteger(i) && i >= 0));
    } catch (_) {}
    return new Set();
  }

  function saveOpened() {
    try {
      localStorage.setItem(`ks_opened_kerang_${today}`, JSON.stringify(Array.from(openedSet)));
    } catch (e) {}
  }

  function shellKey(k) {
    return `ks_skipped_kerang_${today}_${k.i}:${k.x}:${k.z}:${k.d}`;
  }

  function findCurrentShell(target) {
    if (!target || (target.hari && target.hari !== today)) return null;
    return allKerang.find(k => k.i === target.i && k.x === target.x && k.z === target.z && k.d === target.d) || null;
  }

  function isOpened(k) {
    return k.dibuka || openedSet.has(k.i);
  }

  function isSkipped(k) {
    return dailySkipped.has(shellKey(k)) || isRuleSkipped(k) || Boolean(k?.unreachable);
  }

  function isRuleSkipped(k) {
    return skipRules.some(rule => rule.hari === today && rule.i === k.i &&
      rule.x === k.x && rule.z === k.z && rule.d === k.d);
  }

  function isAvailable(k) {
    return !isOpened(k) && !isSkipped(k) && !chainFailures.has(shellKey(k));
  }

  function loadDailySkipped() {
    for (const k of allKerang) {
      const key = shellKey(k);
      try {
        if (localStorage.getItem(key) === "1") dailySkipped.add(key);
      } catch (_) {}
    }
  }

  function setDailySkip(k, skipped) {
    const key = shellKey(k);
    if (skipped) dailySkipped.add(key);
    else dailySkipped.delete(key);
    try {
      if (skipped) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch (_) {}
  }

  openedSet = loadOpened();
  loadDailySkipped();

  function refreshShellRoute() {
    const current = findCurrentShell(selectedKerang);
    setSelectedKerang(current && isAvailable(current) ? current : null);
    preloadOptimalRoute();
    renderList();
  }

  function replaceShellLayout(hari, shells) {
    if (hari !== today) {
      cancelChain();
      if (isAutopilotRunning) sendAutopilotCommand("stop");
      setSelectedKerang(null);
      dailySkipped.clear();
      chainFailures.clear();
      today = hari;
      openedSet = loadOpened();
      hasInitialShellLayout = false;
    }
    const prevOpened = new Set(openedSet);
    allKerang = shells;
    let openedChanged = false;
    const newlyOpened = [];
    for (const k of allKerang) {
      if (k.dibuka && !openedSet.has(k.i)) {
        openedSet.add(k.i);
        openedChanged = true;
        if (hasInitialShellLayout && !prevOpened.has(k.i)) {
          newlyOpened.push(k);
        }
      }
    }
    hasInitialShellLayout = true;
    if (openedChanged) {
      saveOpened();
      refreshMutiaraStatus();
      for (const k of newlyOpened) {
        reportShellOpenedToTracker(k);
      }
    }
    loadDailySkipped();
    refreshShellRoute();
  }

  window.addEventListener("storage", (e) => {
    if (!e.key?.startsWith(`ks_skipped_kerang_${today}_`)) return;
    if (e.newValue === "1") dailySkipped.add(e.key);
    else dailySkipped.delete(e.key);
    if (isAutopilotRunning && activeShell && isSkipped(activeShell)) sendAutopilotCommand("skip");
    refreshShellRoute();
  });

  window.addEventListener("ks_real_kerang_loaded", (e) => {
    if (!window.location.pathname.startsWith("/diving")) return;
    const { hari, kerang } = e.detail || {};
    if (!Array.isArray(kerang) || !kerang.length) return;
    const shells = new Map();
    for (const k of kerang) {
      if (k && Number.isInteger(k.i) && k.i >= 0 && [k.x, k.z, k.d].every(Number.isFinite)
          && !shells.has(k.i)) {
        shells.set(k.i, describeShell({ i: k.i, x: k.x, z: k.z, d: k.d, dibuka: k.dibuka === true, unreachable: k.unreachable === true }));
      }
    }
    if (!shells.size) return;
    hasSceneLayout = true;
    lastPearlShellIndex = typeof e.detail?.pearlShellIndex === "number" ? e.detail.pearlShellIndex : null;
    replaceShellLayout(/^\d{4}-\d{2}-\d{2}$/.test(hari) ? hari : getTodayWIB(), [...shells.values()]);
  });

  async function loadDivingConfig() {
    try {
      const config = await chrome.runtime.sendMessage({ type: "ks_diving_get_config" });
      if (config?.schemaVersion !== 1 || !Number.isInteger(config.shellCount) ||
          config.shellCount < 1 || config.shellCount > 256 ||
          !window.location.pathname.startsWith("/diving")) return;
      const countChanged = config.shellCount !== shellCount;
      shellCount = config.shellCount;
      if (Array.isArray(config.skipShells)) {
        skipRules = config.skipShells;
        if (isAutopilotRunning && activeShell && isRuleSkipped(activeShell)) sendAutopilotCommand("skip");
      }
      if (!hasSceneLayout && countChanged) {
        const hari = getTodayWIB();
        replaceShellLayout(hari, generateKerangFallback(hari, shellCount));
      } else if (Array.isArray(config.skipShells)) {
        refreshShellRoute();
      }
    } catch (_) {}
  }

  // Detail event berasal dari dunia halaman (bisa dipalsukan skrip halaman): escape sebelum innerHTML.

  window.addEventListener("ks_diving_tick", (e) => {
    if (e.detail && typeof e.detail.x === "number") {
      const nowSample = Date.now();
      if (lastSpeedSample && nowSample - lastSpeedSample.t >= 250 && nowSample - lastSpeedSample.t <= 2000) {
        const dt = (nowSample - lastSpeedSample.t) / 1000;
        const moved = Math.hypot(
          e.detail.x - lastSpeedSample.x,
          e.detail.z - lastSpeedSample.z,
          (e.detail.kedalaman || 0) - lastSpeedSample.d
        );
        const instSpeed = moved / dt;
        if (instSpeed > 0.4 && instSpeed < 18) {
          measuredSwimSpeedMps = measuredSwimSpeedMps == null
            ? instSpeed
            : measuredSwimSpeedMps * 0.75 + instSpeed * 0.25;
        }
      }
      lastSpeedSample = { x: e.detail.x, z: e.detail.z, d: e.detail.kedalaman || 0, t: nowSample };
      if (nowSample - lastEtaUiUpdateAt >= 1000) {
        lastEtaUiUpdateAt = nowSample;
        updatePotensiStatsUI();
      }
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
          const koin = (Number(s.jualMilli) / 1000).toFixed(1).replace(/\.0$/, "");
          const icon = s.jenis === "udang" ? "🦐" : s.jenis === "kepiting" ? "🦀" : "🐟";
          return `<div style="display:flex;justify-content:space-between;gap:6px;"><span>${icon} ${escapeHudHtml(s.nama)} <span style="color:#fbbf24;">(${koin} koin)</span></span><span style="color:${s.sisa > 0 ? "#4ade80" : "#64748b"};">${s.sisa}/${s.total}</span></div>`;
        }).join("");
        listEl.innerHTML = `<div style="font-weight:bold;color:#bae6fd;margin-bottom:2px;">Total Spawn Laut: ${totalSisa}/${totalSpawn}</div>${rows}`;
      }
    }
    if (e.detail && typeof e.detail.liveAction === "string") {
      const actEl = document.getElementById("ks-diving-live-action");
      if (actEl) actEl.textContent = e.detail.liveAction;
      const livePill = document.getElementById("ks-diving-live-pill");
      if (livePill) {
        const isLive = isAutopilotRunning || chainPending;
        livePill.setAttribute("data-live", isLive ? "true" : "false");
        livePill.textContent = isLive ? "LIVE" : "IDLE";
      }
    }
  });

  window.addEventListener("ks_shell_opened_auto", (e) => {
    const k = findCurrentShell(e.detail.kerang);
    if (!k) return;
    const shouldChain = !!e.detail.autoChain;
    const ok = e.detail.ok !== false;
    if (!ok) return;
    openedSet.add(k.i);
    saveOpened();
    refreshShellRoute();

    if (shouldChain) {
      scheduleChain(chainGapMs(), `Kerang #${k.i} terbuka`);
    } else {
      setNote(`✅ Kerang #${k.i} terbuka`, "#22c55e", 6000);
    }
  });

  window.addEventListener("ks_autopilot_status", (e) => {
    const st = e.detail;
    isAutopilotRunning = !!st.active;
    activeShell = st.active ? findCurrentShell(st.target) : null;
    if (!st.active) autopilotAvoidMode = "none";
    updateAutopilotUI({ active: isAutopilotRunning || chainPending });

    if (st.active) {
      statusNote = null;
      if (activeShell && isAvailable(activeShell)) {
        setSelectedKerang(activeShell);
        renderList();
      }
      return;
    }
    if (st.reason === "arrived") {
      renderList();
      return; // Rantai dilanjutkan setelah konfirmasi buka.
    }

    const why = {
      no_progress: "tidak bisa didekati",
      open_failed: "gagal dibuka",
      unreachable: "tombol buka tidak muncul",
      manual_skip: "dilewati",
      layout_changed: "peta kerang berubah",
      locked: "kontrol dikunci game",
      user_input: "dihentikan tombol keyboard",
      manual_stop: "dihentikan manual"
    }[st.reason] || String(st.reason);
    console.warn("[DivingChain] berhenti:", st.reason, "kerang", st.target && st.target.i);

    const dailySkip = ["no_progress", "unreachable", "manual_skip"].includes(st.reason);
    const failedOpen = st.reason === "open_failed";
    const k = findCurrentShell(st.target);
    if ((dailySkip || failedOpen) && k && !isOpened(k)) {
      if (dailySkip && !isRuleSkipped(k)) setDailySkip(k, true);
      const autoChain = st.autoChain ?? (document.getElementById("ks-auto-chain-check")?.checked ?? true);
      if (failedOpen && autoChain) chainFailures.add(shellKey(k));
      setSelectedKerang(null);
      refreshShellRoute();
      if (autoChain) {
        scheduleChain(1500, `Kerang #${k.i} ${why}`);
      } else {
        setNote(`Kerang #${k.i} ${why}`, "#fbbf24", 15000);
      }
    } else {
      cancelChain();
      clearChainFailures();
      renderList();
      setNote(`⏹ Berhenti: ${why}`, "#fbbf24", 15000);
    }
  });

  // Mode anti-nyangkut dari game-bridge/page.js: none | avoid | blocked | recover
  let autopilotAvoidMode = "none";
  window.addEventListener("ks_autopilot_avoid", (e) => {
    autopilotAvoidMode = (e.detail && e.detail.mode) || "none";
  });

  // Status hiu dari game-bridge/page.js: clear | flee | hide. Ditampilkan di judul HUD.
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
  const RANDOM_TARGETS_STORAGE_KEY = "ks_diving_random_targets";
  let humanizeEnabled = true;
  let randomTargetsEnabled = true;
  try {
    humanizeEnabled = localStorage.getItem(HUMANIZE_STORAGE_KEY) !== "0";
    const saved = localStorage.getItem(RANDOM_TARGETS_STORAGE_KEY);
    if (saved === "0" || saved === "1") {
      randomTargetsEnabled = saved === "1";
    } else {
      randomTargetsEnabled = humanizeEnabled;
      localStorage.setItem(RANDOM_TARGETS_STORAGE_KEY, randomTargetsEnabled ? "1" : "0");
    }
  } catch (e) {}

  const FISH_HUNT_STORAGE_KEY = "ks_diving_fish_hunt";
  const FISH_MODE_STORAGE_KEY = "ks_diving_fish_mode";
  const FISH_FORCE_STORAGE_KEY = "ks_diving_fish_force";
  const ROUTE_3D_STORAGE_KEY = "ks_diving_route_3d";
  const SWIM_SPEED_STORAGE_KEY = "ks_diving_swim_speed";
  const TELEPORT_STORAGE_KEY = "ks_diving_teleport";
  const ANTI_RUGI_STORAGE_KEY = "ks_diving_anti_rugi";
  const VALID_SWIM_SPEEDS = new Set([1, 1.5, 2, 3]);
  let fishHuntEnabled = false;
  let fishHuntMode = "near_route"; // "near_route" | "all"
  let fishForceEnabled = false;
  let antiRugiEnabled = false;
  let fishEsp2dEnabled = false;
  let fishChams3dEnabled = false;
  let shellEsp2dEnabled = false;
  let fishWallhackFilter = "all"; // "all" | "tombak" | "tangan" | "mahal"
  let route3DEnabled = true;
  let swimSpeedMult = 1;
  let teleportEnabled = false;
  let liveTangkapan = { hariIni: 0, perHari: 12, tasCount: 0, tasMaks: 12 };
  try {
    if (localStorage.getItem(FISH_HUNT_STORAGE_KEY) === "1") {
      fishHuntEnabled = true;
    }
    if (localStorage.getItem(ANTI_RUGI_STORAGE_KEY) === "1") {
      antiRugiEnabled = true;
    }
    const savedFishMode = localStorage.getItem(FISH_MODE_STORAGE_KEY);
    if (savedFishMode === "all" || savedFishMode === "near_route") {
      fishHuntMode = savedFishMode;
    }
    if (localStorage.getItem(FISH_FORCE_STORAGE_KEY) === "1") {
      fishForceEnabled = true;
    }
    if (localStorage.getItem(ROUTE_3D_STORAGE_KEY) === "0") {
      route3DEnabled = false;
    }
    const savedSpeed = Number(localStorage.getItem(SWIM_SPEED_STORAGE_KEY));
    if (VALID_SWIM_SPEEDS.has(savedSpeed)) {
      swimSpeedMult = savedSpeed;
    }
    if (localStorage.getItem(TELEPORT_STORAGE_KEY) === "1") {
      teleportEnabled = true;
    }
  } catch (e) {}

  function broadcastTeleportConfig() {
    window.dispatchEvent(new CustomEvent("ks_teleport_config", {
      detail: { enabled: teleportEnabled }
    }));
  }

  function setTeleportEnabled(enabled) {
    teleportEnabled = !!enabled;
    try {
      localStorage.setItem(TELEPORT_STORAGE_KEY, teleportEnabled ? "1" : "0");
    } catch (e) {}
    const cb = document.getElementById("ks-teleport-check");
    if (cb) cb.checked = teleportEnabled;
    broadcastTeleportConfig();
  }

  function broadcastSwimSpeedConfig() {
    window.dispatchEvent(new CustomEvent("ks_swim_speed_config", {
      detail: { mult: swimSpeedMult }
    }));
  }

  const SWIM_SPEED_BTN_IDS = [
    [1, "ks-swim-speed-1"],
    [1.5, "ks-swim-speed-1_5"],
    [2, "ks-swim-speed-2"],
    [3, "ks-swim-speed-3"]
  ];

  function updateSwimSpeedButtons() {
    for (const [val, id] of SWIM_SPEED_BTN_IDS) {
      const btn = document.getElementById(id);
      if (!btn) continue;
      const active = val === swimSpeedMult;
      btn.ariaPressed = String(active);
      btn.style.fontWeight = active ? "bold" : "normal";
    }
  }

  function setSwimSpeedMult(mult) {
    const val = Number(mult);
    if (!VALID_SWIM_SPEEDS.has(val)) return;
    swimSpeedMult = val;
    measuredSwimSpeedMps = null;
    try {
      localStorage.setItem(SWIM_SPEED_STORAGE_KEY, String(val));
    } catch (e) {}
    updateSwimSpeedButtons();
    broadcastSwimSpeedConfig();
    updatePotensiStatsUI();
    const teleportCheck = document.getElementById("ks-teleport-check");
    if (teleportCheck) {
      teleportCheck.checked = teleportEnabled;
      teleportCheck.onchange = () => {
        setTeleportEnabled(!!teleportCheck.checked);
      };
    }
    broadcastTeleportConfig();
  }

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
    for (const [val, id] of SWIM_SPEED_BTN_IDS) {
      const btn = document.getElementById(id);
      if (btn) btn.onclick = () => setSwimSpeedMult(val);
    }
    updateSwimSpeedButtons();
    broadcastSwimSpeedConfig();
    const teleportCheck = document.getElementById("ks-teleport-check");
    if (teleportCheck) {
      teleportCheck.checked = teleportEnabled;
      teleportCheck.onchange = () => {
        setTeleportEnabled(!!teleportCheck.checked);
      };
    }
    broadcastTeleportConfig();
  }

  function broadcastFishHuntConfig() {
    window.dispatchEvent(new CustomEvent("ks_fish_hunt_config", {
      detail: {
        enabled: fishHuntEnabled,
        mode: fishHuntMode,
        force: fishForceEnabled,
        antiRugi: antiRugiEnabled,
        remainingShells: preloadedRoute ? preloadedRoute.order : []
      }
    }));
  }

  function broadcastFishWallhackConfig() {
    window.dispatchEvent(new CustomEvent("ks_fish_wallhack_config", {
      detail: {
        esp2d: fishEsp2dEnabled,
        chams3d: fishChams3dEnabled,
        filter: fishWallhackFilter
      }
    }));
  }

  function broadcastShellWallhackConfig() {
    window.dispatchEvent(new CustomEvent("ks_shell_wallhack_config", {
      detail: {
        esp2d: shellEsp2dEnabled
      }
    }));
  }

  function setAntiRugiEnabled(enabled) {
    antiRugiEnabled = !!enabled;
    try {
      localStorage.setItem(ANTI_RUGI_STORAGE_KEY, antiRugiEnabled ? "1" : "0");
    } catch (e) {}
    const cb = document.getElementById("ks-anti-rugi-check");
    if (cb) cb.checked = antiRugiEnabled;
    broadcastFishHuntConfig();
  }

  function setFishForceEnabled(enabled) {
    fishForceEnabled = !!enabled;
    try {
      localStorage.setItem(FISH_FORCE_STORAGE_KEY, fishForceEnabled ? "1" : "0");
    } catch (e) {}
    const cb = document.getElementById("ks-fish-force-check");
    if (cb) cb.checked = fishForceEnabled;
    broadcastFishHuntConfig();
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
        target: target ? { ...target, hari: today } : undefined,
        autoOpen,
        autoChain,
        humanize: humanizeEnabled,
        swimSpeed: swimSpeedMult,
        teleport: teleportEnabled,
        fishHunt: {
          enabled: fishHuntEnabled,
          mode: fishHuntMode,
          force: fishForceEnabled,
          antiRugi: antiRugiEnabled,
          remainingShells: preloadedRoute ? preloadedRoute.order : []
        }
      }
    }));
  }

  const divingRoute = routeApiModule;
  let preloadedRoute = { mode: currentFilterMode, order: [], rankById: new Map(), totalDist: 0 };

  function preloadOptimalRoute() {
    const remaining = allKerang.filter(isAvailable);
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
    const planned = preloadedRoute.order.find(isAvailable);
    if (planned) return planned;

    const px = livePlayer.x, pz = livePlayer.z, pd = livePlayer.kedalaman;
    const remaining = allKerang.filter(isAvailable);
    let candidates = remaining;

    if (currentFilterMode === "langka") {
      candidates = remaining.filter(k => k.kategori === "langka");
    } else if (currentFilterMode === "prioritas_300") {
      const langka = remaining.filter(k => k.kategori === "langka");
      candidates = langka.length > 0
        ? langka
        : remaining.filter(k => k.kategori === "biasa");
    } else if (currentFilterMode === "potensial") {
      candidates = remaining.filter(k => k.kategori === "biasa" || k.kategori === "langka");
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => Math.hypot(a.x - px, a.z - pz, a.d - pd) - Math.hypot(b.x - px, a.z - pz, b.d - pd));
    return candidates[0];
  }

  const divingHuman = humanApiModule;
  const human = divingHuman?.createHuman();
  const targetPicker = divingHuman?.createTargetPicker();

  function getNextChainShell() {
    if (!randomTargetsEnabled || !targetPicker) return getNextNearestShell();
    const open = isAvailable;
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
    return targetPicker.pickNext({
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
    compass.className = "ks-hud ks-hud--compass";
    compass.role = "region";
    compass.ariaLabel = "Kompas Diving";
    compass.style.cssText = "position:fixed;z-index:99998;";

    compass.innerHTML = `
      <div id="ks-compass-drag-handle" aria-hidden="true" style="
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
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      ">
        <svg id="ks-arrow-svg" aria-hidden="true" viewBox="0 0 24 24" width="34" height="34" style="
          fill: #00e5ff;
          transform: rotate(0deg);
          transition: transform 0.04s linear;
        ">
          <!-- Panah Navigasi Segitiga Presisi -->
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
        </svg>
      </div>

      <button type="button" id="ks-compass-info" class="ks-hud__compass-info" aria-label="Buka Diving Radar">
        <span id="ks-compass-title">Pilih Target Kerang di Radar</span>
        <span id="ks-compass-badge" class="ks-hud__badge" style="display:none;">Target</span>
        <span class="ks-hud__meta">
          <span id="ks-compass-dist">Jarak: —</span>
          <span id="ks-compass-depth">Kedalaman: —</span>
        </span>
      </button>
      <button type="button" id="ks-hud-autopilot-btn" class="ks-hud__primary">Auto Jalan</button>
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
      const toggle = document.getElementById("ks-radar-toggle");
      if (toggle?.ariaExpanded === "false") toggle.click();
      toggle?.focus();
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
        clearChainFailures();
        setNote("⏹ Rantai dihentikan", "#fbbf24", 8000);
        updateAutopilotUI({ active: false });
      }
    } else {
      clearChainFailures();
      if (selectedKerang && !isAvailable(selectedKerang)) setSelectedKerang(null);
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

  function clearChainFailures() {
    if (!chainFailures.size) return;
    chainFailures.clear();
    refreshShellRoute();
  }

  // Tampilan tombol dihitung dari status nyata (isAutopilotRunning, chainPending), bukan
  // dari argumen event, lalu disinkronkan tiap frame. Jadi tombol tidak bisa tertinggal
  // walau satu event gagal diproses atau HUD dibuat ulang saat pindah halaman.
  //   idle = biru "Auto Jalan" | run = merah berdenyut "STOP" | wait = kuning berdenyut "STOP (jeda)"
  function autopilotMode() {
    return isAutopilotRunning ? "run" : chainPending ? "wait" : "idle";
  }

  const AP_LABELS = {
    idle: { compass: "Auto Jalan", radar: "Mulai Auto Berenang ke sini" },
    run: { compass: "STOP Auto Jalan", radar: "Batalkan Auto Berenang" },
    wait: { compass: "STOP (jeda)", radar: "Batalkan Lanjutan Otomatis" }
  };

  function syncAutopilotUI() {
    const mode = autopilotMode();
    const labels = AP_LABELS[mode];
    for (const [id, label] of [
      ["ks-hud-autopilot-btn", labels.compass],
      ["ks-radar-autopilot-btn", labels.radar]
    ]) {
      const button = document.getElementById(id);
      if (button && button.dataset.apMode !== mode) {
        button.dataset.apMode = mode;
        button.textContent = label;
      }
    }
  }

  function updateAutopilotUI() {
    syncAutopilotUI();
    const markOpened = document.getElementById("ks-mark-opened");
    if (markOpened) markOpened.disabled = isAutopilotRunning;
  }

  // Tulis DOM hanya jika nilainya berubah agar loop per-frame tidak memicu
  // style recalc/layout setiap frame di atas kanvas game.
  const hudDomCache = new WeakMap();
  function hudSet(el, key, value, apply) {
    if (!el) return;
    let cache = hudDomCache.get(el);
    if (!cache) {
      cache = {};
      hudDomCache.set(el, cache);
    }
    if (cache[key] === value) return;
    cache[key] = value;
    apply(el, value);
  }
  const setText = (el, v) => hudSet(el, "text", v, (e, x) => { e.textContent = x; });
  const setHtml = (el, v) => hudSet(el, "html", v, (e, x) => { e.innerHTML = x; });
  const setStyle = (el, prop, v) => hudSet(el, `style:${prop}`, v, (e, x) => { e.style[prop] = x; });

  // 5. Update Loop Panah Penunjuk Arah (60 FPS) dengan Rumus Game Asli
  // Hanya boleh ada satu loop; dihentikan saat keluar dari /diving atau HUD dilepas.
  let compassRafId = 0;
  function stopCompassLoop() {
    if (compassRafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(compassRafId);
    compassRafId = 0;
  }

  function startCompassLoop() {
    stopCompassLoop();
    createCompassHUD();

    const arrowSvg = document.getElementById("ks-arrow-svg");
    const titleEl = document.getElementById("ks-compass-title");
    const badgeEl = document.getElementById("ks-compass-badge");
    const distEl = document.getElementById("ks-compass-dist");
    const depthEl = document.getElementById("ks-compass-depth");
    const compassBox = document.getElementById("ks-compass-hud");

    let lastListUpdate = 0;

    function tick() {
      if (!compassBox || document.getElementById("ks-compass-hud") !== compassBox || !window.location.pathname.startsWith("/diving")) {
        compassRafId = 0;
        return;
      }
      compassRafId = requestAnimationFrame(tick);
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
            setText(titleEl, shk.text);
            setStyle(titleEl, "color", shk.color);
          } else if (note) {
            setText(titleEl, note.text);
            setStyle(titleEl, "color", note.color);
          } else {
            setText(titleEl, stats.availablePotensi > 0 ? "Pilih Target Kerang di Radar" : "🎉 Semua Kerang Potensi Selesai!");
            setStyle(titleEl, "color", stats.availablePotensi > 0 ? "#38bdf8" : "#22c55e");
          }
        }
        if (badgeEl) {
          setStyle(badgeEl, "display", mode === "wait" ? "inline-block" : "none");
          setText(badgeEl, "JEDA");
          setStyle(badgeEl, "background", "#d97706");
        }
        if (distEl) {
          setHtml(distEl, `✨ Potensi Sisa: <b>${stats.availablePotensi}</b> kerang`);
        }
        if (depthEl) {
          setHtml(depthEl, `💎 300k: <b>${stats.langkaAvailable}</b> | 🟡 100k: <b>${stats.biasaAvailable}</b>`);
        }
        if (arrowSvg) {
          setStyle(arrowSvg, "transform", "rotate(0deg)");
          setStyle(arrowSvg, "fill", "#94a3b8");
          setStyle(arrowSvg, "filter", "none");
        }
        if (compassBox) {
          setStyle(compassBox, "borderColor", shk ? "#ef4444" : mode === "wait" ? "#f59e0b" : "rgba(255,255,255,0.2)");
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
        setStyle(arrowSvg, "transform", `rotate(${deg}deg)`);

        if (dist3D <= 3.2) {
          setStyle(arrowSvg, "fill", "#22c55e");
          setStyle(arrowSvg, "filter", "drop-shadow(0 0 10px #22c55e)");
          if (compassBox) {
            setStyle(compassBox, "borderColor", "#22c55e");
          }
        } else {
          const color = isAutopilotRunning ? "#38bdf8" : (selectedKerang.badgeColor || "#00e5ff");
          setStyle(arrowSvg, "fill", color);
          setStyle(arrowSvg, "filter", `drop-shadow(0 0 8px ${color})`);
          if (compassBox) {
            setStyle(compassBox, "borderColor", shk ? "#ef4444" : isAutopilotRunning ? "#ef4444" : mode === "wait" ? "#f59e0b" : color);
          }
        }
      }

      if (titleEl) {
        if (shk) {
          setText(titleEl, shk.text);
          setStyle(titleEl, "color", shk.color);
        } else if (note && !isAutopilotRunning) {
          setText(titleEl, note.text);
          setStyle(titleEl, "color", note.color);
        } else if (isAutopilotRunning) {
          if (autopilotAvoidMode === "recover") {
            setText(titleEl, `🛟 Lepas dari batu → Kerang #${selectedKerang.i}`);
            setStyle(titleEl, "color", "#fbbf24");
          } else if (autopilotAvoidMode === "avoid" || autopilotAvoidMode === "blocked") {
            setText(titleEl, `🪨 Menghindari batu → Kerang #${selectedKerang.i}`);
            setStyle(titleEl, "color", "#fbbf24");
          } else {
            setText(titleEl, `🚀 Auto Berenang ke Kerang #${selectedKerang.i}...`);
            setStyle(titleEl, "color", "#38bdf8");
          }
        } else if (dist3D <= 3.2) {
          setText(titleEl, `🎯 SIAP BUKA! Kerang #${selectedKerang.i}`);
          setStyle(titleEl, "color", "#22c55e");
        } else {
          setText(titleEl, `Kerang #${selectedKerang.i} (${selectedKerang.kategori === "langka" ? "💎 300 Koin" : "🟡 100 Koin"})`);
          setStyle(titleEl, "color", selectedKerang.badgeColor || "#38bdf8");
        }
      }

      if (badgeEl) {
        setStyle(badgeEl, "display", "inline-block");
        setText(badgeEl, isAutopilotRunning ? "AUTO" : mode === "wait" ? "JEDA" : (selectedKerang.kategori === "langka" ? "LANGKA" : "POTENSIAL"));
        setStyle(badgeEl, "background", isAutopilotRunning ? "#0284c7" : mode === "wait" ? "#d97706" : (selectedKerang.badgeColor || "#0284c7"));
      }

      if (distEl) {
        setHtml(distEl, `📍 Jarak: <b>${dist3D.toFixed(1)}m</b>`);
      }

      if (depthEl) {
        if (dd > 1.2) {
          setHtml(depthEl, `⬇ Turun: <b>${dd.toFixed(1)}m</b> (Target ${selectedKerang.d}m)`);
          setStyle(depthEl, "color", "#38bdf8");
        } else if (dd < -1.2) {
          setHtml(depthEl, `⬆ Naik: <b>${Math.abs(dd).toFixed(1)}m</b> (Target ${selectedKerang.d}m)`);
          setStyle(depthEl, "color", "#fbbf24");
        } else {
          setHtml(depthEl, `🎯 Kedalaman Pas (<b>${selectedKerang.d}m</b>)`);
          setStyle(depthEl, "color", "#4ade80");
        }
      }

      const now = Date.now();
      if (now - lastListUpdate > 1000) {
        lastListUpdate = now;
        updateListDistances();
      }
    }

    compassRafId = requestAnimationFrame(tick);
  }

  // 6. Floating Radar HUD di Pojok Kanan
  function initRadarUI() {
    if (document.getElementById("ks-diving-radar-hud")) return;

    const hud = document.createElement("div");
    hud.id = "ks-diving-radar-hud";
    hud.className = "ks-hud";
    hud.className = "ks-hud";
    hud.setAttribute?.("aria-labelledby", "ks-diving-radar-hud-title");
    hud.setAttribute?.("role", "region");
    hud.style.cssText = "position:fixed;--hud-top:min(12px, 18dvh);top:var(--hud-top);right:12px;width:364px;z-index:99999;display:flex;flex-direction:column;overflow:hidden;";

    hud.innerHTML = `
      <header id="ks-radar-header" class="ks-hud__header">
        <div class="ks-hud__heading">
          <h2 id="ks-diving-radar-hud-title" class="ks-hud__title">Diving Radar</h2>
        </div>
        <div class="ks-hud__tools">
          <button id="ks-radar-toggle" class="ks-hud__icon" type="button" aria-label="Lipat atau buka panel" aria-controls="ks-radar-content" aria-expanded="true"></button>
        </div>
      </header>
      <div id="ks-radar-content" class="ks-hud__body" style="overflow-y: auto; flex: 1;">
        <!-- Hero Status Aktivitas Live -->
        <div class="ks-hud__status" style="display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px;">
          <div id="ks-diving-live-action" style="font-size:12px; font-weight: 700; color:var(--hud-text); min-width: 0; flex: 1; line-height: 1.35;" role="status">
            ⏸️ Idle (Auto-Pilot tidak aktif)
          </div>
          <span id="ks-diving-live-pill" class="ks-hud__badge" data-live="false">IDLE</span>
        </div>

        <!-- 4-Tab Switcher gaya Mancing -->
        <div class="ks-hud__tabs" role="tablist" aria-label="Bagian Diving Radar">
          <button type="button" id="ks-diving-tab-main" class="ks-hud__tab" role="tab" aria-selected="true">Utama</button>
          <button type="button" id="ks-diving-tab-fish" class="ks-hud__tab" role="tab" aria-selected="false">Ikan</button>
          <button type="button" id="ks-diving-tab-shells" class="ks-hud__tab" role="tab" aria-selected="false">Kerang</button>
          <button type="button" id="ks-diving-tab-tracker" class="ks-hud__tab" role="tab" aria-selected="false">Tracker</button>
          <button type="button" id="ks-diving-tab-settings" class="ks-hud__tab" role="tab" aria-selected="false">Setelan</button>
        </div>

        <!-- TAB 1: UTAMA -->
        <div id="ks-diving-panel-main" style="display: block;">
          <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 4px; margin-bottom: 6px;">
            <button type="button" id="ks-filter-rare" style="cursor: pointer; font-weight: bold;">💎 Hanya 300</button>
            <button type="button" id="ks-filter-priority" style="cursor: pointer;">👑 Prioritas 300</button>
            <button type="button" id="ks-filter-potensial" style="cursor: pointer;">⚡ Semua Terdekat</button>
            <button type="button" id="ks-filter-all" style="cursor: pointer;">🐚 Semua</button>
          </div>
          <div id="ks-route-summary" class="ks-hud__section" style="font-size:12px; color:var(--hud-accent); padding: 5px 8px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center;">
            <span>🗺️ Rute Optimal: --</span>
            <span id="ks-route-dist">-- m</span>
          </div>

          <button type="button" id="ks-pick-nearest" style="width: 100%; cursor: pointer; font-weight: bold; margin-bottom: 8px;">
            ⚡ Arahkan Panah ke Kerang Terdekat
          </button>

          <div id="ks-target-tracker" class="ks-hud__section" style="display: none; margin-bottom: 8px;">
            <div style="font-weight: bold; color:var(--hud-accent); font-size:12px; margin-bottom: 4px;" id="ks-target-title">Target: Kerang #X</div>
            <div style="font-size:12px; margin-bottom: 8px;" id="ks-target-coords">X: 0, Z: 0, Dalam: 0m</div>

            <div style="display: flex; flex-direction: column; gap: 4px; margin-bottom: 8px;">
              <div style="display: flex; align-items: center; gap: 6px;">
                <input type="checkbox" id="ks-auto-open-check" checked style="cursor: pointer;">
                <label for="ks-auto-open-check" style="font-size:12px; color:var(--hud-muted); cursor: pointer;">✅ <b>Otomatis buka</b> saat tiba</label>
              </div>
              <div style="display: flex; align-items: center; gap: 6px;">
                <input type="checkbox" id="ks-auto-chain-check" checked style="cursor: pointer;">
                <label for="ks-auto-chain-check" style="font-size:12px; color:var(--hud-muted); cursor: pointer;">🔁 <b>Lanjut ke kerang berikutnya</b> (Loop)</label>
              </div>
            </div>

            <button type="button" id="ks-radar-autopilot-btn" style="width: 100%; cursor: pointer; font-weight: bold; margin-bottom: 6px;" class="ks-hud__primary">
              🚀 Mulai Auto Berenang ke Sini
            </button>

            <button type="button" id="ks-mark-opened" style="width: 100%; cursor: pointer;">
              Tandai Sudah Dibuka Manual
            </button>
            <button type="button" id="ks-skip-shell" style="width: 100%; margin-top: 6px;">Lewati</button>
          </div>

          <!-- Status Kerang Potensi Tersedia -->
          <div class="ks-hud__section">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
              <div style="font-weight: bold; font-size:12px; color:var(--hud-accent); display: flex; align-items: center; gap: 4px;">
                <span>✨ Potensi:</span>
                <span id="ks-potensi-available-num" style="color:var(--hud-success); font-size:12px; font-weight: 800;">--</span>
              </div>
              <span id="ks-stat-total-opened" style="font-size:11px; color:var(--hud-muted);">0 kerang</span>
            </div>
            <div id="ks-stat-skipped" role="status" style="font-size:11px; color:#fbbf24; margin-bottom:6px;" hidden></div>
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              <div style="background:var(--hud-raised); border-radius: 6px; padding: 5px 7px; display: flex; flex-direction: column; gap: 2px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <span style="color:var(--hud-accent); font-weight: bold; font-size:11px;">💎 300</span>
                  <span id="ks-stat-langka-count" style="font-size:11px; font-weight: 800;">-- sisa</span>
                </div>
                <div id="ks-stat-langka-prob" style="font-size:10px; color:var(--hud-muted); text-align:right;">Peluang: --%</div>
              </div>
              <div style="background:var(--hud-raised); border-radius: 6px; padding: 5px 7px; display: flex; flex-direction: column; gap: 2px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                  <span style="color:#facc15; font-weight: bold; font-size:11px;">🟡 100</span>
                  <span id="ks-stat-biasa-count" style="font-size:11px; font-weight: 800;">-- sisa</span>
                </div>
                <div id="ks-stat-biasa-prob" style="font-size:10px; color:var(--hud-muted); text-align:right;">Peluang: --%</div>
              </div>
            </div>
            <div id="ks-stat-mutiara-server" style="font-size:10.5px; color:var(--hud-muted); margin-top:5px;" hidden></div>
          </div>
        </div>

        <!-- TAB 2: IKAN -->
        <div id="ks-diving-panel-fish" style="display: none;">
          <div class="ks-hud__section" style="margin-bottom: 8px;">
            <div style="display: flex; align-items: center; gap: 6px;">
              <input type="checkbox" id="ks-fish-hunt-check" ${fishHuntEnabled ? "checked" : ""} style="cursor: pointer;">
              <label for="ks-fish-hunt-check" style="font-size:12px; color:#e0f2fe; cursor: pointer;">🐟 <b>Buru Ikan Sekalian</b> (Tombak &amp; Tangan)</label>
            </div>
            <div id="ks-fish-hunt-options" style="display: ${fishHuntEnabled ? "flex" : "none"}; flex-direction: column; gap: 4px; margin-top: 8px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08);">
              <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-near" value="near_route" ${fishHuntMode === "near_route" ? "checked" : ""} style="cursor: pointer;">
                <span>Hanya ikan terdekat dari rute kerang</span>
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
                <input type="radio" name="ks-fish-mode" id="ks-fish-mode-all" value="all" ${fishHuntMode === "all" ? "checked" : ""} style="cursor: pointer;">
                <span>Semua ikan (prioritas paling mahal)</span>
              </label>
              <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:#fed7aa; cursor: pointer; margin-top: 2px;">
                <input type="checkbox" id="ks-fish-force-check" ${fishForceEnabled ? "checked" : ""} style="cursor: pointer;">
                <span>⚡ <b>Paksa Buru</b> (abaikan kerang, langsung buru ikan)</span>
              </label>
              <div id="ks-fish-hunt-status" style="font-size:12px; color:var(--hud-accent); margin-top: 4px; font-weight: 600;">Tangkapan: 0/12 · Tas: 0/12</div>
            </div>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:#86efac; cursor: pointer; margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.08);">
              <input type="checkbox" id="ks-anti-rugi-check" ${antiRugiEnabled ? "checked" : ""} style="cursor: pointer;">
              <span>🛡️ <b>Mode Anti Rugi</b> (Paksa buru ikan mahal jika belum dapat mutiara &amp; waktu menipis)</span>
            </label>
          </div>
          <div class="ks-hud__section" style="margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px;">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
              <button type="button" id="ks-fish-esp2d" aria-pressed="false" style="cursor: pointer;">👁️ ESP 2D: OFF</button>
              <button type="button" id="ks-fish-chams3d" aria-pressed="false" style="cursor: pointer;">🩻 Chams 3D: OFF</button>
            </div>
            <div style="display: flex; gap: 4px; flex-wrap: wrap;">
              <button type="button" id="ks-fish-wh-flt-all" data-fish-flt="all" aria-pressed="true" style="cursor: pointer; font-weight: 600;">Semua</button>
              <button type="button" id="ks-fish-wh-flt-tombak" data-fish-flt="tombak" aria-pressed="false" style="cursor: pointer;">🔱 Tombak</button>
              <button type="button" id="ks-fish-wh-flt-tangan" data-fish-flt="tangan" aria-pressed="false" style="cursor: pointer;">✋ Tangan</button>
              <button type="button" id="ks-fish-wh-flt-mahal" data-fish-flt="mahal" aria-pressed="false" style="cursor: pointer;">💎 Mahal</button>
            </div>
          </div>
          <div id="ks-fish-spawn-list" class="ks-hud__section" style="font-size:12px; color:var(--hud-muted); display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; align-content: start; max-height: 240px; overflow-y: auto;">Menunggu data spawn ikan...</div>
        </div>

        <!-- TAB 3: KERANG -->
        <div id="ks-diving-panel-shells" style="display: none;">
          <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px; margin-bottom: 6px;">
            <span style="font-size:11.5px; color:var(--hud-muted);">Cetek (&lt;18m): 100% kosong</span>
            <div style="display: flex; gap: 4px; align-items: center;">
              <button type="button" id="ks-shell-esp2d" aria-pressed="false" style="cursor: pointer;">👁️ ESP: OFF</button>
              <button type="button" id="ks-reset-opened-btn" style="cursor: pointer;">🔄 Reset Kerang</button>
            </div>
          </div>
          <div id="ks-kerang-list" style="display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; align-content: start; max-height: 300px; overflow-y: auto;"></div>
        </div>

        <!-- TAB 4: TRACKER -->
        <div id="ks-diving-panel-tracker" style="display: none;">
          <div class="ks-hud__section" style="margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px;">
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 6px;">
              <span style="font-weight: bold; font-size: 12px; color: var(--hud-accent);">📊 Tracker Hari Ini</span>
              <button type="button" id="ks-tracker-refresh-btn" style="cursor: pointer;">↻ Muat Ulang</button>
            </div>
            <div id="ks-tracker-summary" style="font-size: 11.5px; color: var(--hud-muted);">Memuat data tracker...</div>
          </div>
          <div class="ks-hud__section" style="margin-bottom: 8px;">
            <div style="font-weight: bold; font-size: 11.5px; color: #e0f2fe; margin-bottom: 4px;">💎 Penemu Mutiara</div>
            <div id="ks-tracker-pearls-list" style="display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; max-height: 140px; overflow-y: auto; font-size: 11.5px; color: var(--hud-muted);">Belum ada data</div>
          </div>
          <div class="ks-hud__section">
            <div style="font-weight: bold; font-size: 11.5px; color: #e0f2fe; margin-bottom: 4px;">🕒 Pembukaan Terbaru</div>
            <div id="ks-tracker-recent-list" style="display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; max-height: 140px; overflow-y: auto; font-size: 11px; color: var(--hud-muted);">Belum ada aktivitas</div>
          </div>
        </div>

        <!-- TAB 5: SETELAN -->
        <div id="ks-diving-panel-settings" style="display: none;">
          <div class="ks-hud__section" style="margin-bottom: 8px; display: flex; flex-direction: column; gap: 6px;">
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
              <input type="checkbox" id="ks-humanize-check" ${humanizeEnabled ? "checked" : ""} style="cursor: pointer;">
              <span>🧍 <b>Mode Manusia</b> (goyang arah dan jeda)</span>
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
              <input type="checkbox" id="ks-random-targets-check" ${randomTargetsEnabled ? "checked" : ""}>
              <span><b>Acak Target</b> (urutan kerang saat lanjut otomatis)</span>
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:var(--hud-muted); cursor: pointer;">
              <input type="checkbox" id="ks-route-3d-check" ${route3DEnabled ? "checked" : ""} style="cursor: pointer;">
              <span>🗺️ <b>Garis Rute 3D</b> (jalur merah di laut)</span>
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size:12px; color:#fed7aa; cursor: pointer;">
              <input type="checkbox" id="ks-teleport-check" ${teleportEnabled ? "checked" : ""} style="cursor: pointer;">
              <span>✨ <b>Teleport Instan</b> (langsung ke target)</span>
            </label>
          </div>

          <div class="ks-hud__section" style="margin-bottom: 8px;">
            <div style="font-size:12px; color:var(--hud-muted); margin-bottom: 5px;">⚡ <b>Kecepatan Renang:</b></div>
            <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px;">
              <button type="button" id="ks-swim-speed-1" data-ks-swim-speed="1" style="cursor: pointer;">1x Normal</button>
              <button type="button" id="ks-swim-speed-1_5" data-ks-swim-speed="1.5" style="cursor: pointer;">1.5x Aman</button>
              <button type="button" id="ks-swim-speed-2" data-ks-swim-speed="2" style="cursor: pointer;">2x Cepat</button>
              <button type="button" id="ks-swim-speed-3" data-ks-swim-speed="3" style="cursor: pointer;">3x Turbo</button>
            </div>
          </div>

          <div class="ks-hud__section" style="margin-bottom: 8px; font-size:11.5px;">
            <span style="font-weight: 700; color:var(--hud-danger);">⚠️ Hiu:</span>
            <span style="color:var(--hud-muted);">Aman di &lt; 6 m · Otomatis pindah ke kerang aman lain saat hiu muncul.</span>
          </div>

          <button type="button" id="ks-copy-log-btn" style="width: 100%; cursor: pointer;">
            📋 Salin Log Diagnostik
          </button>
        </div>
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
      document.getElementById("ks-radar-toggle").ariaExpanded = String(!minimized);
    };

    const DIVING_TABS = ["main", "fish", "shells", "tracker", "settings"];
    let activeDivingTab = "main";
    try {
      const savedTab = localStorage.getItem("ks_diving_active_tab");
      if (savedTab && DIVING_TABS.includes(savedTab)) activeDivingTab = savedTab;
    } catch (e) {}

    function switchDivingTab(tabId) {
      if (!DIVING_TABS.includes(tabId)) return;
      activeDivingTab = tabId;
      try { localStorage.setItem("ks_diving_active_tab", tabId); } catch (e) {}
      for (const id of DIVING_TABS) {
        const tabBtn = document.getElementById(`ks-diving-tab-${id}`);
        const panel = document.getElementById(`ks-diving-panel-${id}`);
        const active = id === tabId;
        if (tabBtn) tabBtn.ariaSelected = String(active);
        if (panel) panel.style.display = active ? "block" : "none";
      }
      if (tabId === "tracker") {
        refreshTrackerStats();
      }
    }

    for (const id of DIVING_TABS) {
      const tabBtn = document.getElementById(`ks-diving-tab-${id}`);
      if (tabBtn) tabBtn.onclick = () => switchDivingTab(id);
    }
    switchDivingTab(activeDivingTab);

    function updateFilterButtons() {
      const btns = [
        [document.getElementById("ks-filter-rare"), "langka"],
        [document.getElementById("ks-filter-priority"), "prioritas_300"],
        [document.getElementById("ks-filter-potensial"), "potensial"],
        [document.getElementById("ks-filter-all"), "all"]
      ];
      for (const [btn, mode] of btns) {
        if (!btn) continue;
        const pressed = String(currentFilterMode === mode);
        btn.ariaPressed = pressed;
        btn.setAttribute?.("aria-pressed", pressed);
      }
    }

    function setFilterMode(mode) {
      currentFilterMode = mode;
      try {
        localStorage.setItem(ROUTE_MODE_STORAGE_KEY, mode);
      } catch (e) {}
      preloadOptimalRoute();
      updateFilterButtons();
      if (isAutopilotRunning && !activeShell?.fishOnly) {
        const next = getNextNearestShell();
        if (next) {
          setSelectedKerang(next);
          const autoOpen = document.getElementById("ks-auto-open-check")?.checked ?? true;
          const autoChain = document.getElementById("ks-auto-chain-check")?.checked ?? true;
          sendAutopilotCommand("start", next, autoOpen, autoChain);
        } else {
          sendAutopilotCommand("stop");
        }
      }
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

    // Log diagnostik: game-bridge/page.js (dunia halaman) menyimpan buffer 400 entri dan membalas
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
        if (confirm("Hapus riwayat buka yang disimpan radar?")) {
          openedSet.clear();
          saveOpened();
          refreshShellRoute();
        }
      };
    }
    const trackerRefreshBtn = document.getElementById("ks-tracker-refresh-btn");
    if (trackerRefreshBtn) {
      trackerRefreshBtn.onclick = () => refreshTrackerStats();
    }

    const humanizeCheck = document.getElementById("ks-humanize-check");
    if (humanizeCheck) {
      humanizeCheck.checked = humanizeEnabled;
      humanizeCheck.onchange = () => {
        setHumanizeEnabled(!!humanizeCheck.checked);
      };
    }
    const randomTargetsCheck = document.getElementById("ks-random-targets-check");
    if (randomTargetsCheck) {
      randomTargetsCheck.checked = randomTargetsEnabled;
      randomTargetsCheck.onchange = () => {
        randomTargetsEnabled = randomTargetsCheck.checked;
        try {
          localStorage.setItem(RANDOM_TARGETS_STORAGE_KEY, randomTargetsEnabled ? "1" : "0");
        } catch (_) {}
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
    for (const [val, id] of SWIM_SPEED_BTN_IDS) {
      const btn = document.getElementById(id);
      if (btn) btn.onclick = () => setSwimSpeedMult(val);
    }
    updateSwimSpeedButtons();
    broadcastSwimSpeedConfig();
    const teleportCheck = document.getElementById("ks-teleport-check");
    if (teleportCheck) {
      teleportCheck.checked = teleportEnabled;
      teleportCheck.onchange = () => {
        setTeleportEnabled(!!teleportCheck.checked);
      };
    }
    broadcastTeleportConfig();
    const fishModeNear = document.getElementById("ks-fish-mode-near");
    const fishModeAll = document.getElementById("ks-fish-mode-all");
    if (fishModeNear) {
      fishModeNear.onchange = () => { if (fishModeNear.checked) setFishHuntMode("near_route"); };
    }
    if (fishModeAll) {
      fishModeAll.onchange = () => { if (fishModeAll.checked) setFishHuntMode("all"); };
    }
    const fishForceCheck = document.getElementById("ks-fish-force-check");
    if (fishForceCheck) {
      fishForceCheck.checked = fishForceEnabled;
      fishForceCheck.onchange = () => {
        setFishForceEnabled(!!fishForceCheck.checked);
      };
    }
    const antiRugiCheck = document.getElementById("ks-anti-rugi-check");
    if (antiRugiCheck) {
      antiRugiCheck.checked = antiRugiEnabled;
      antiRugiCheck.onchange = () => {
        setAntiRugiEnabled(!!antiRugiCheck.checked);
      };
    }
    broadcastFishHuntConfig();

    const fishEsp2dBtn = document.getElementById("ks-fish-esp2d");
    if (fishEsp2dBtn) {
      fishEsp2dBtn.textContent = `👁️ ESP 2D: ${fishEsp2dEnabled ? "ON" : "OFF"}`;
      fishEsp2dBtn.ariaPressed = String(fishEsp2dEnabled);
      fishEsp2dBtn.onclick = () => {
        fishEsp2dEnabled = !fishEsp2dEnabled;
        fishEsp2dBtn.textContent = `👁️ ESP 2D: ${fishEsp2dEnabled ? "ON" : "OFF"}`;
        fishEsp2dBtn.ariaPressed = String(fishEsp2dEnabled);
        broadcastFishWallhackConfig();
      };
    }
    const shellEsp2dBtn = document.getElementById("ks-shell-esp2d");
    if (shellEsp2dBtn) {
      shellEsp2dBtn.textContent = `👁️ ESP: ${shellEsp2dEnabled ? "ON" : "OFF"}`;
      shellEsp2dBtn.ariaPressed = String(shellEsp2dEnabled);
      shellEsp2dBtn.onclick = () => {
        shellEsp2dEnabled = !shellEsp2dEnabled;
        shellEsp2dBtn.textContent = `👁️ ESP: ${shellEsp2dEnabled ? "ON" : "OFF"}`;
        shellEsp2dBtn.ariaPressed = String(shellEsp2dEnabled);
        broadcastShellWallhackConfig();
      };
    }
    const fishChams3dBtn = document.getElementById("ks-fish-chams3d");
    if (fishChams3dBtn) {
      fishChams3dBtn.textContent = `🩻 Chams 3D: ${fishChams3dEnabled ? "ON" : "OFF"}`;
      fishChams3dBtn.ariaPressed = String(fishChams3dEnabled);
      fishChams3dBtn.onclick = () => {
        fishChams3dEnabled = !fishChams3dEnabled;
        fishChams3dBtn.textContent = `🩻 Chams 3D: ${fishChams3dEnabled ? "ON" : "OFF"}`;
        fishChams3dBtn.ariaPressed = String(fishChams3dEnabled);
        broadcastFishWallhackConfig();
      };
    }
    const FISH_WALLHACK_FLT_IDS = [
      ["all", "ks-fish-wh-flt-all"],
      ["tombak", "ks-fish-wh-flt-tombak"],
      ["tangan", "ks-fish-wh-flt-tangan"],
      ["mahal", "ks-fish-wh-flt-mahal"]
    ];
    const updateFishWallhackFilterButtons = () => {
      for (const [flt, id] of FISH_WALLHACK_FLT_IDS) {
        const btn = document.getElementById(id);
        if (!btn) continue;
        const active = flt === fishWallhackFilter;
        btn.ariaPressed = String(active);
        btn.style.fontWeight = active ? "700" : "";
      }
    };
    for (const [flt, id] of FISH_WALLHACK_FLT_IDS) {
      const btn = document.getElementById(id);
      if (!btn) continue;
      btn.onclick = () => {
        fishWallhackFilter = flt;
        updateFishWallhackFilterButtons();
        broadcastFishWallhackConfig();
      };
    }
    updateFishWallhackFilterButtons();
    broadcastFishWallhackConfig();

    document.getElementById("ks-radar-autopilot-btn").onclick = () => {
      toggleAutopilot();
    };

    document.getElementById("ks-mark-opened").onclick = () => {
      if (!selectedKerang || isAutopilotRunning) return;
      openedSet.add(selectedKerang.i);
      saveOpened();
      refreshShellRoute();
    };

    document.getElementById("ks-skip-shell").onclick = () => {
      const k = findCurrentShell(isAutopilotRunning ? activeShell : selectedKerang);
      if (!k || !isAvailable(k)) return;
      if (isAutopilotRunning) {
        sendAutopilotCommand("skip");
      } else {
        setDailySkip(k, true);
        refreshShellRoute();
        setNote(`Kerang #${k.i} dilewati`, "#fbbf24", 15000);
      }
      document.getElementById("ks-pick-nearest")?.focus?.();
    };

    updateFilterButtons();
    renderList();
  }

  function selectKerangTarget(k) {
    if (isAutopilotRunning || !isAvailable(k)) return;
    setSelectedKerang(k);
    renderList();
  }

  function setSelectedKerang(k) {
    selectedKerang = k;
    broadcastRouteLineConfig();
    const tracker = document.getElementById("ks-target-tracker");
    if (tracker) {
      tracker.style.display = k ? "block" : "none";
      if (!k) return;
      document.getElementById("ks-target-title").textContent = `Target: Kerang #${k.i} (${k.kategori === "langka" ? "💎 Langka 300 Koin" : k.kategori === "biasa" ? "🟡 Biasa 100 Koin" : "Cetek"})`;
      document.getElementById("ks-target-coords").innerHTML = `
        Koordinat: X: <b>${k.x}</b>, Z: <b>${k.z}</b> | Kedalaman: <b>${k.d}m</b>
      `;
    }
  }

  function getPotensiStats() {
    let langkaTotal = 0, biasaTotal = 0, langkaAvailable = 0, biasaAvailable = 0;
    let totalOpened = 0, totalSkipped = 0, totalAvailable = 0;
    for (const k of allKerang) {
      const available = isAvailable(k);
      if (k.kategori === "langka") {
        langkaTotal++;
        if (available) langkaAvailable++;
      } else if (k.kategori === "biasa") {
        biasaTotal++;
        if (available) biasaAvailable++;
      }
      if (isOpened(k)) totalOpened++;
      else if (isSkipped(k)) totalSkipped++;
      if (available) totalAvailable++;
    }
    return { langkaTotal, biasaTotal, langkaAvailable, biasaAvailable, totalOpened, totalSkipped, totalAvailable,
      totalPotensi: langkaTotal + biasaTotal, availablePotensi: langkaAvailable + biasaAvailable };
  }

  let liveMutiara = null;
  let playerUsername = "";
  let liveTrackerStats = null;
  let hasInitialShellLayout = false;
  let lastPearlShellIndex = null;
  let lastMutiaraFetchAt = 0;
  let measuredSwimSpeedMps = null;
  let lastSpeedSample = null;
  let lastEtaUiUpdateAt = 0;

  function renderTrackerPanel() {
    const sumEl = document.getElementById("ks-tracker-summary");
    const pearlsEl = document.getElementById("ks-tracker-pearls-list");
    const recentEl = document.getElementById("ks-tracker-recent-list");
    if (!sumEl && !pearlsEl && !recentEl) return;

    const st = liveTrackerStats;
    if (!st) {
      if (sumEl) sumEl.textContent = "Belum ada data tracker hari ini.";
      return;
    }

    if (sumEl) {
      sumEl.textContent = `Kerang dibuka: ${st.totalOpened || 0} · 💎 300: ${st.langkaFound || 0}/2 · 🟡 100: ${st.biasaFound || 0}/5`;
    }

    if (pearlsEl) {
      const pearls = Array.isArray(st.pearlsFound) ? st.pearlsFound : [];
      if (pearls.length === 0) {
        pearlsEl.textContent = "Belum ada mutiara tercatat hari ini.";
      } else {
        pearlsEl.innerHTML = "";
        for (const p of pearls) {
          const row = document.createElement("div");
          row.style.cssText = "display:flex;justify-content:space-between;gap:6px;background:rgba(255,255,255,0.04);padding:4px 6px;border-radius:4px;";
          const left = document.createElement("span");
          left.textContent = `${p.langka ? "💎 300" : "🟡 100"} · ${p.username || "Anonim"} (#${p.shellIndex})`;
          left.style.color = p.langka ? "#c084fc" : "#facc15";
          const right = document.createElement("span");
          right.textContent = String(p.jamWib || "").slice(0, 8);
          row.appendChild(left);
          row.appendChild(right);
          pearlsEl.appendChild(row);
        }
      }
    }

    if (recentEl) {
      const recent = Array.isArray(st.recentOpenings) ? [...st.recentOpenings].reverse() : [];
      if (recent.length === 0) {
        recentEl.textContent = "Belum ada pembukaan kerang tercatat.";
      } else {
        recentEl.innerHTML = "";
        for (const r of recent) {
          const row = document.createElement("div");
          row.style.cssText = "display:flex;justify-content:space-between;gap:6px;";
          const left = document.createElement("span");
          const icon = r.isi === "mutiara" ? (r.langka ? "💎" : "🟡") : "🐚";
          left.textContent = `${icon} ${r.username || "Anonim"} buka #${r.shellIndex} (${r.isi})`;
          left.style.color = r.isi === "mutiara" ? "#4ade80" : "var(--hud-muted)";
          const right = document.createElement("span");
          right.textContent = String(r.jamWib || "").slice(0, 8);
          row.appendChild(left);
          row.appendChild(right);
          recentEl.appendChild(row);
        }
      }
    }
  }

  async function refreshTrackerStats() {
    try {
      if (!chrome?.runtime?.sendMessage) return;
      const stats = await chrome.runtime.sendMessage({ type: "ks_diving_get_stats", hari: today });
      if (stats && typeof stats === "object") {
        liveTrackerStats = stats;
        renderTrackerPanel();
        updatePotensiStatsUI();
      }
    } catch (_) {}
  }

  function reportShellOpenedToTracker(k) {
    try {
      if (!chrome?.runtime?.sendMessage || !k) return;
      const pearlEl = document.querySelector('[data-testid="diving-mutiara"]');
      const pearlText = pearlEl?.textContent || "";
      const hasPearl = lastPearlShellIndex === k.i || Boolean(pearlEl);
      const isLangka = hasPearl && (pearlText.toLowerCase().includes("langka") || k.kategori === "langka");
      chrome.runtime.sendMessage({
        type: "ks_diving_track_open",
        payload: {
          username: playerUsername || "Anonim",
          hari: today,
          shellIndex: k.i,
          kategori: k.kategori || "kosong",
          isi: hasPearl ? "mutiara" : "kosong",
          langka: isLangka
        }
      }).then((res) => {
        if (res && res.stats) {
          liveTrackerStats = res.stats;
          renderTrackerPanel();
          updatePotensiStatsUI();
        }
      }).catch(() => {});
    } catch (_) {}
  }

  async function refreshMutiaraStatus(force = false) {
    const now = Date.now();
    if (!force && now - lastMutiaraFetchAt < 5000) return;
    lastMutiaraFetchAt = now;
    try {
      const res = await fetch("/api/diving", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (data && typeof data.nama === "string" && data.nama.trim()) {
        playerUsername = data.nama.trim();
      }
      if (data && data.mutiara) {
        liveMutiara = data.mutiara;
        updatePotensiStatsUI();
      }
    } catch (_) {}
  }

  function updatePotensiStatsUI() {
    const stats = getPotensiStats();

    const elAvail = document.getElementById("ks-potensi-available-num");
    if (elAvail) elAvail.textContent = `${stats.availablePotensi} / ${stats.totalPotensi} sisa`;

    const elLangka = document.getElementById("ks-stat-langka-count");
    if (elLangka) elLangka.textContent = `${stats.langkaAvailable} / ${stats.langkaTotal} sisa`;

    const elBiasa = document.getElementById("ks-stat-biasa-count");
    if (elBiasa) elBiasa.textContent = `${stats.biasaAvailable} / ${stats.biasaTotal} sisa`;

    const routeApi = routeApiModule;
    const prob = routeApi && typeof routeApi.computePearlProbabilities === "function"
      ? routeApi.computePearlProbabilities({
          langkaAvailable: stats.langkaAvailable,
          biasaAvailable: stats.biasaAvailable,
          mutiara: liveMutiara,
          trackerStats: liveTrackerStats
        })
      : null;
    if (prob) {
      const elLangkaProb = document.getElementById("ks-stat-langka-prob");
      if (elLangkaProb) {
        elLangkaProb.textContent = `Peluang: ~${prob.prob300Pct}%`;
        elLangkaProb.style.color = prob.prob300Pct > 0 ? "var(--hud-accent)" : "#ef4444";
      }
      const elBiasaProb = document.getElementById("ks-stat-biasa-prob");
      if (elBiasaProb) {
        elBiasaProb.textContent = `Peluang: ~${prob.prob100Pct}%`;
        elBiasaProb.style.color = prob.prob100Pct > 0 ? "#facc15" : "#ef4444";
      }
      const elServer = document.getElementById("ks-stat-mutiara-server");
      if (elServer) {
        const pearlsList = Array.isArray(liveTrackerStats?.pearlsFound) ? liveTrackerStats.pearlsFound : [];
        const trackerSummary = pearlsList.length > 0
          ? ` · Tracker: ${pearlsList.map((p) => `${p.langka ? "💎" : "🟡"}${p.username} (${String(p.jamWib || "").slice(0, 5)})`).join(", ")}`
          : (liveTrackerStats?.totalOpened > 0 ? ` · Tracker: ${liveTrackerStats.totalOpened} kerang dibuka` : "");
        if (prob.serverRemaining !== null) {
          elServer.hidden = false;
          elServer.textContent = `💎 Mutiara hari ini: ${prob.serverRemaining} / ${prob.serverTotal} tersisa${trackerSummary}`;
          elServer.style.color = prob.serverRemaining > 0 ? "#4ade80" : "#ef4444";
        } else if (trackerSummary) {
          elServer.hidden = false;
          elServer.textContent = `📊 ${trackerSummary.replace(/^ · /, "")}`;
          elServer.style.color = "var(--hud-muted)";
        } else {
          elServer.hidden = true;
        }
      }
    }

    const elOpened = document.getElementById("ks-stat-total-opened");
    if (elOpened) elOpened.textContent = `Sudah dibuka: ${stats.totalOpened} / ${allKerang.length} kerang`;

    const elSkipped = document.getElementById("ks-stat-skipped");
    if (elSkipped) {
      elSkipped.hidden = stats.totalSkipped === 0;
      elSkipped.textContent = stats.totalSkipped ? `Dilewati: ${stats.totalSkipped} kerang` : "";
    }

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
      const activeCount = preloadedRoute.order.length;
      const modeLabel = {
        langka: "Hanya 300",
        prioritas_300: "Prioritas 300",
        potensial: "Semua Terdekat",
        all: "Semua"
      }[currentFilterMode] || currentFilterMode;
      const distStr = Math.round(preloadedRoute.totalDist || 0);
      const avgDepth = activeCount > 0
        ? preloadedRoute.order.reduce((acc, s) => acc + (Number(s.d) || 0), 0) / activeCount
        : 25;
      const eta = routeApi && typeof routeApi.estimateRouteEtaSeconds === "function"
        ? routeApi.estimateRouteEtaSeconds({
            totalDist: preloadedRoute.totalDist || 0,
            shellCount: activeCount,
            swimSpeedMult,
            teleport: teleportEnabled,
            avgDepth,
            measuredSpeedMps: measuredSwimSpeedMps
          })
        : null;
      const etaHtml = eta && activeCount > 0
        ? `<span style="color:#4ade80; font-weight:700;">⏱️ ~${eta.text}${teleportEnabled ? "" : ` (${eta.effectiveSpeedMps}m/s)`}</span>`
        : `<span>~${distStr}m</span>`;
      routeSummary.innerHTML = `<span>🗺️ Rute ${modeLabel}: <b>${activeCount}</b> kerang (~${distStr}m)</span>${etaHtml}`;
    }
  }

  function renderList() {
    updatePotensiStatsUI();

    const listContainer = document.getElementById("ks-kerang-list");
    if (!listContainer) return;
    const activeElement = document.activeElement;
    const focusedId = activeElement && listContainer.contains(activeElement) ? activeElement.id : null;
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
      const stateA = isOpened(a) ? 2 : (isAvailable(a) ? 0 : 1);
      const stateB = isOpened(b) ? 2 : (isAvailable(b) ? 0 : 1);
      if (stateA !== stateB) return stateA - stateB;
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
      const opened = isOpened(k);
      const skipped = !opened && isSkipped(k);
      const available = isAvailable(k);
      const isSelected = selectedKerang && selectedKerang.i === k.i;
      const dist = Math.hypot(k.x - px, k.z - pz, k.d - pd).toFixed(1);
      const rank = available ? preloadedRoute.rankById.get(k.i) : null;
      const rankBadge = rank ? `<span style="background: rgba(56,189,248,0.2); color: #38bdf8; padding: 1px 4px; border-radius: 3px; font-size: 10px; margin-right: 4px;">#${rank}</span>` : "";

      const item = document.createElement(available ? "button" : "div");
      item.id = `ks-item-${k.i}`;
      item.style.cssText = `
        width: 100%;
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 8px;
        text-align: left;
        background: ${isSelected ? "rgba(0, 229, 255, 0.22)" : opened ? "rgba(255,255,255,0.02)" : "rgba(255,255,255,0.06)"};
        border-left: 4px solid ${opened ? "#475569" : skipped ? "#fbbf24" : k.badgeColor};
        border-radius: 4px;
        cursor: ${available ? "pointer" : "default"};
        opacity: ${opened ? "0.45" : "1"};
        text-decoration: ${opened ? "line-through" : "none"};
      `;

      item.innerHTML = `
        <span style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 2px;">
          <span style="font-weight: bold; color: ${opened ? "#94a3b8" : k.badgeColor};">${rankBadge}Kerang #${k.i}</span>
          <span class="ks-dist-val" style="font-size: 11px; color: #38bdf8; font-weight: bold;">📍 ${dist}m</span>
        </span>
        <span style="display:block; font-size: 11px; color: #cbd5e1;">${k.labelKategori}</span>
        <span style="display:block; font-size: 10px; color: #94a3b8;">X: ${k.x}, Z: ${k.z} (Kedalaman ${k.d}m)</span>
      `;

      if (available) {
        item.type = "button";
        item.disabled = isAutopilotRunning;
        item.onclick = () => selectKerangTarget(k);
      }
      if (skipped) {
        const status = document.createElement("div");
        status.style.color = "#fbbf24";
        const ruleSkipped = isRuleSkipped(k);
        status.textContent = ruleSkipped ? "Dilewati · lokasi bermasalah" : "Dilewati";
        item.appendChild(status);
        if (!ruleSkipped) {
          const retry = document.createElement("button");
          retry.id = `ks-retry-shell-${k.i}`;
          retry.type = "button";
          retry.textContent = "Coba Lagi";
          retry.ariaLabel = `Coba lagi kerang #${k.i}`;
          retry.onclick = () => {
            setDailySkip(k, false);
            if (!isAutopilotRunning) setSelectedKerang(k);
            refreshShellRoute();
            document.getElementById(item.id)?.focus?.();
          };
          item.appendChild(retry);
        }
      }
      listContainer.appendChild(item);
    });
    if (focusedId) document.getElementById(focusedId)?.focus();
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
    loadDivingConfig();
    refreshMutiaraStatus(true);
    refreshTrackerStats();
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
        stopCompassLoop();
        cancelChain();
        if (isAutopilotRunning) sendAutopilotCommand("stop");
        clearChainFailures();
        const hud = document.getElementById("ks-diving-radar-hud");
        const cmp = document.getElementById("ks-compass-hud");
        if (hud) hud.remove();
        if (cmp) cmp.remove();
        divingInitialized = false;
      }
    }
    if (cur.startsWith("/diving") && !hasSceneLayout && getTodayWIB() !== today) {
      const hari = getTodayWIB();
      replaceShellLayout(hari, generateKerangFallback(hari, shellCount));
    }
  }, 500);

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  } else {
    setTimeout(initAll, 800);
  }
}
