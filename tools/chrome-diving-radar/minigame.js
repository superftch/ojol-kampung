// KampungSebelah - Auto-Farm Minigame Koin Content Script (v1.0.0)
// Otomatisasi semua minigame berhadiah koin di /api/minigame:
// mancing, penalti, badminton, lari, renang, gym, basket (+ auto-klaim hadiah mingguan).

(function (root, factory) {
  const exportsObj = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = exportsObj;
  }
  if (root) {
    root.__KS_MINIGAME_ENGINE__ = exportsObj;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  console.log("[AutoMinigame] Content script v1.0.0 loaded");

  const MINIGAME_META = {
    mancing: { name: "Lomba mancing", icon: "🎣", mode: "finish_taps" },
    penalti: { name: "Adu penalti", icon: "⚽", mode: "step_kick" },
    badminton: { name: "Smash badminton", icon: "🏸", mode: "step_hit" },
    lari: { name: "Lari 400 m", icon: "🏃", mode: "finish_taps" },
    renang: { name: "Renang 50 m", icon: "🏊", mode: "finish_taps" },
    gym: { name: "Angkat beban", icon: "🏋️", mode: "finish_holds" },
    basket: { name: "Tembakan basket", icon: "🏀", mode: "finish_shots" }
  };

  const ALL_MINIGAMES = Object.keys(MINIGAME_META);

  // ==========================================
  // 1. PURE MINIGAME SOLVERS (TESTABLE)
  // ==========================================

  /**
   * Lomba Mancing: tap reaction ms within [0, windowMs * 0.4] for "sempurna".
   */
  function solveMancingTaps(casts) {
    if (!Array.isArray(casts)) return [];
    return casts.map((c, idx) => {
      const windowMs = Math.max(200, Number(c?.windowMs) || 600);
      // Target ~20-28% of windowMs (always <= 0.4 * windowMs)
      const ratio = 0.2 + (idx % 3) * 0.04;
      return Math.max(25, Math.round(windowMs * ratio));
    });
  }

  /**
   * Lari 400m: tap timestamps matching plan.beats within perfect_ms (70ms).
   */
  function solveLariTaps(beats) {
    if (!Array.isArray(beats)) return [];
    return beats.map((b) => Math.round(Number(b) || 0));
  }

  /**
   * Renang 50m: stroke objects { t, k } matching plan.strokes within perfect_ms (80ms).
   */
  function solveRenangTaps(strokes) {
    if (!Array.isArray(strokes)) return [];
    return strokes.map((s) => ({
      t: Math.round(Number(s?.t) || 0),
      k: s?.k === "L" || s?.k === "R" || s?.k === "N" ? s.k : "L"
    }));
  }

  /**
   * Angkat Beban (Gym): hold ms = round(fill * center) for "sempurna".
   */
  function solveGymHolds(reps) {
    if (!Array.isArray(reps)) return [];
    return reps.map((r) => {
      const fill = Number(r?.fill) || 1400;
      const center = Number(r?.center) || 0.7;
      return Math.round(fill * center);
    });
  }

  /**
   * Tembakan Basket: triangle wave f(period, ms) = 0.5 at 0.25 * aimMs,
   * and f(powerMs, p) = target at (target / 2) * powerMs for "swish" (3 pts).
   */
  function solveBasketShots(throwsList) {
    if (!Array.isArray(throwsList)) return [];
    return throwsList.map((t) => {
      const aimMs = Number(t?.aimMs) || 1100;
      const powerMs = Number(t?.powerMs) || 1000;
      const target = Math.max(0.1, Math.min(0.95, Number(t?.target) || 0.65));
      return {
        a: Math.round(aimMs * 0.25),
        p: Math.round(powerMs * (target / 2))
      };
    });
  }

  /**
   * Adu Penalti: aim at top corners with power inside green zone [0.75, 0.94].
   */
  function choosePenaltiKick(index) {
    const corners = [
      { x: -0.82, y: 0.80, power: 0.86 },
      { x: 0.82, y: 0.80, power: 0.84 },
      { x: -0.78, y: 0.22, power: 0.88 },
      { x: 0.78, y: 0.22, power: 0.85 },
      { x: 0.84, y: 0.82, power: 0.83 }
    ];
    return corners[Math.abs(Number(index) || 0) % corners.length];
  }

  /**
   * Smash Badminton: aim opposite to Pak Putra's lean ("L" -> right, "R" -> left).
   */
  function chooseBadmintonHit(leans, index) {
    const lean = Array.isArray(leans) ? leans[index] : "L";
    const x = lean === "L" ? 0.82 : -0.82;
    const y = index % 2 === 0 ? 0.86 : 0.82;
    const power = 0.85 + (index % 3) * 0.02;
    return { x, y, power };
  }

  /**
   * Compute realistic server-safe wait duration in ms so backend does not reject as "terlalu cepat".
   */
  function computeWaitMs(game, plan, solved) {
    if (game === "gym") {
      const holds = Array.isArray(solved) ? solved : [];
      return holds.reduce((a, b) => a + b, 0) + Math.max(0, holds.length - 1) * 1100;
    }
    if (game === "lari") {
      const beats = Array.isArray(plan?.beats) ? plan.beats : [];
      const maxBeat = beats.length ? Math.max(...beats.map((b) => Number(b) || 0)) : 20000;
      return Math.min(Math.max(4000, maxBeat + 600), 28000);
    }
    if (game === "renang") {
      const strokes = Array.isArray(plan?.strokes) ? plan.strokes : [];
      const maxT = strokes.length ? Math.max(...strokes.map((s) => Number(s?.t) || 0)) : 20000;
      return Math.min(Math.max(4000, maxT + 600), 28000);
    }
    if (game === "mancing") {
      const casts = Array.isArray(plan?.casts) ? plan.casts : [];
      const totalBite = casts.reduce((acc, c) => acc + (Number(c?.biteMs) || 2500) + 600, 0);
      return Math.min(Math.max(5000, totalBite), 25000);
    }
    if (game === "basket") {
      const throwsList = Array.isArray(plan?.throws) ? plan.throws : [];
      const totalShot = throwsList.reduce(
        (acc, t) => acc + Math.round((Number(t?.aimMs) || 1000) * 0.25 + (Number(t?.powerMs) || 1000) * 0.35 + 450),
        0
      );
      return Math.min(Math.max(4000, totalShot), 18000);
    }
    return 1200;
  }

  /**
   * Select next action from GET /api/minigame overview response.
   * Returns { type: "prize", game } | { type: "play", gameInfo } | { type: "done", reason }.
   */
  function selectNextMinigame(overview, enabledGames = {}, options = {}) {
    if (!overview || !Array.isArray(overview.games)) {
      return { type: "done", reason: "Data minigame tidak tersedia" };
    }

    const autoClaimPrize = options.autoClaimPrize !== false;
    const stopAtDailyCap = options.stopAtDailyCap !== false;
    const rewardToday = Number(overview.rewardTodayMilli) || 0;
    const rewardCap = Number(overview.rewardCapMilli) || 3000;

    if (autoClaimPrize) {
      const prizeGame = overview.games.find(
        (g) => g && g.prize && !g.prize.claimed && enabledGames[g.game] !== false
      );
      if (prizeGame) {
        return { type: "prize", game: prizeGame.game, amountMilli: prizeGame.prize.amountMilli || 0, name: prizeGame.name };
      }
    }

    if (stopAtDailyCap && rewardCap > 0 && rewardToday >= rewardCap) {
      return { type: "done", reason: `Cap harian tercapai (${(rewardToday / 1000).toFixed(2)}/${(rewardCap / 1000).toFixed(2)} koin)` };
    }

    const playable = overview.games.filter(
      (g) => g && g.game && g.projectId && (Number(g.playsLeft) || 0) > 0 && enabledGames[g.game] !== false
    );

    if (playable.length === 0) {
      return { type: "done", reason: "Semua jatah minigame aktif hari ini sudah habis" };
    }

    // Prioritize higher maxRewardMilli, then more playsLeft
    playable.sort((a, b) => {
      const rDiff = (Number(b.maxRewardMilli) || 0) - (Number(a.maxRewardMilli) || 0);
      if (rDiff !== 0) return rDiff;
      return (Number(b.playsLeft) || 0) - (Number(a.playsLeft) || 0);
    });

    return { type: "play", gameInfo: playable[0] };
  }

  // ==========================================
  // 2. BROWSER RUNTIME & AUTO-FARM LOOP
  // ==========================================

  if (typeof window !== "undefined" && typeof document !== "undefined" && !globalThis.__KS_TEST_MODE__) {
    const STORAGE_KEY = "ks_minigame_autofarm_v1";

    let mgConfig = {
      enabled: false,
      stopAtDailyCap: true,
      autoClaimPrize: true,
      enabledGames: {
        mancing: true,
        penalti: true,
        badminton: true,
        lari: true,
        renang: true,
        gym: true,
        basket: true
      }
    };

    let isRunning = false;
    let stopRequested = false;
    let sessionCoinsMilli = 0;
    let sessionPlays = 0;
    let lastOverview = null;
    let currentActionText = "Siap auto-farm minigame";
    const logs = [];

    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && typeof saved === "object") {
        mgConfig = {
          ...mgConfig,
          ...saved,
          enabledGames: { ...mgConfig.enabledGames, ...(saved.enabledGames || {}) }
        };
        mgConfig.enabled = false; // Always start stopped on page reload
      }
    } catch {}

    function saveSettings() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          stopAtDailyCap: mgConfig.stopAtDailyCap,
          autoClaimPrize: mgConfig.autoClaimPrize,
          enabledGames: mgConfig.enabledGames
        }));
      } catch {}
    }

    function addLog(msg) {
      const t = new Date().toLocaleTimeString("id-ID", { hour12: false });
      logs.unshift(`[${t}] ${msg}`);
      if (logs.length > 30) logs.pop();
      const list = document.getElementById("ks-mg-log-list");
      if (list) {
        list.innerHTML = logs.map((l) => `<div>${escapeHtml(l)}</div>`).join("");
      }
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    }

    function makeRequestId() {
      return `mg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }

    async function apiGet(path) {
      const resp = await fetch(path, { credentials: "same-origin" });
      let data = null;
      try { data = await resp.json(); } catch {}
      return { ok: resp.ok, status: resp.status, data };
    }

    async function apiPost(path, body) {
      const resp = await fetch(path, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      let data = null;
      try { data = await resp.json(); } catch {}
      return { ok: resp.ok, status: resp.status, data };
    }

    async function sleepInterruptible(ms) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (stopRequested) return false;
        await new Promise((r) => setTimeout(r, Math.min(250, end - Date.now())));
      }
      return !stopRequested;
    }

    async function playSingleMinigame(gameInfo) {
      const { game, projectId, name } = gameInfo;
      currentActionText = `Memulai ${name}...`;
      updateHUDView();

      const startRes = await apiPost("/api/minigame", {
        action: "start",
        projectId,
        requestId: makeRequestId(),
        game
      });

      if (!startRes.ok || !startRes.data?.playId) {
        const errMsg = startRes.data?.error?.message || startRes.data?.error || `HTTP ${startRes.status}`;
        return { ok: false, error: String(errMsg) };
      }

      const playId = startRes.data.playId;
      const plan = startRes.data.plan || {};

      // Step-by-step minigames: penalti & badminton
      if (game === "penalti") {
        const shots = Number(plan.shots) || 5;
        let finalResult = null;
        for (let i = 0; i < shots; i++) {
          if (stopRequested) return { ok: false, error: "Dihentikan" };
          currentActionText = `⚽ ${name} (${i + 1}/${shots})...`;
          updateHUDView();
          const okWait = await sleepInterruptible(950);
          if (!okWait) return { ok: false, error: "Dihentikan" };

          const kick = choosePenaltiKick(i);
          const kRes = await apiPost("/api/minigame", {
            action: "kick",
            playId,
            index: i,
            x: kick.x,
            y: kick.y,
            power: kick.power
          });
          if (!kRes.ok) {
            return { ok: false, error: kRes.data?.error?.message || `Kick gagal (${kRes.status})` };
          }
          if (kRes.data?.result) finalResult = kRes.data.result;
        }
        return {
          ok: true,
          score: finalResult?.score ?? 0,
          rewardMilli: Number(finalResult?.rewardMilli) || 0
        };
      }

      if (game === "badminton") {
        const rallies = Number(plan.rallies) || 7;
        const leans = Array.isArray(plan.leans) ? plan.leans : [];
        let finalResult = null;
        for (let i = 0; i < rallies; i++) {
          if (stopRequested) return { ok: false, error: "Dihentikan" };
          currentActionText = `🏸 ${name} (${i + 1}/${rallies})...`;
          updateHUDView();
          const okWait = await sleepInterruptible(950);
          if (!okWait) return { ok: false, error: "Dihentikan" };

          const hit = chooseBadmintonHit(leans, i);
          const hRes = await apiPost("/api/minigame", {
            action: "hit",
            playId,
            index: i,
            x: hit.x,
            y: hit.y,
            power: hit.power
          });
          if (!hRes.ok) {
            return { ok: false, error: hRes.data?.error?.message || `Hit gagal (${hRes.status})` };
          }
          if (hRes.data?.result) finalResult = hRes.data.result;
        }
        return {
          ok: true,
          score: finalResult?.score ?? 0,
          rewardMilli: Number(finalResult?.rewardMilli) || 0
        };
      }

      // Single-finish minigames: mancing, lari, renang, gym, basket
      let finishBody = { action: "finish", playId };
      let solvedData = null;

      if (game === "mancing") {
        solvedData = solveMancingTaps(plan.casts || []);
        finishBody.taps = solvedData;
      } else if (game === "lari") {
        solvedData = solveLariTaps(plan.beats || []);
        finishBody.taps = solvedData;
      } else if (game === "renang") {
        solvedData = solveRenangTaps(plan.strokes || []);
        finishBody.taps = solvedData;
      } else if (game === "gym") {
        solvedData = solveGymHolds(plan.reps || plan || []);
        finishBody.holds = solvedData;
      } else if (game === "basket") {
        solvedData = solveBasketShots(plan.throws || []);
        finishBody.shots = solvedData;
      } else {
        return { ok: false, error: `Game tidak dikenal: ${game}` };
      }

      const waitMs = computeWaitMs(game, plan, solvedData);
      const waitSec = Math.ceil(waitMs / 1000);
      currentActionText = `${MINIGAME_META[game]?.icon || "🎮"} Main ${name} (~${waitSec}d)...`;
      updateHUDView();

      const okWait = await sleepInterruptible(waitMs);
      if (!okWait) return { ok: false, error: "Dihentikan" };

      const finRes = await apiPost("/api/minigame", finishBody);
      if (!finRes.ok) {
        const errMsg = finRes.data?.error?.message || finRes.data?.error || `Finish gagal (${finRes.status})`;
        return { ok: false, error: String(errMsg) };
      }
      if (finRes.data?.detail?.invalid) {
        return { ok: false, error: "Ditolak server (terlalu cepat)" };
      }
      if (finRes.data?.detail?.expired) {
        return { ok: false, error: "Sesi permainan kedaluwarsa" };
      }

      return {
        ok: true,
        score: finRes.data?.score ?? 0,
        rewardMilli: Number(finRes.data?.rewardMilli) || 0
      };
    }

    async function refreshOverview() {
      const res = await apiGet("/api/minigame");
      if (res.ok && res.data) {
        lastOverview = res.data;
        updateHUDView();
      }
      return res;
    }

    async function runAutoFarmLoop() {
      if (isRunning) return;
      isRunning = true;
      stopRequested = false;
      updateHUDView();

      try {
        while (!stopRequested && mgConfig.enabled) {
          currentActionText = "Memeriksa daftar minigame...";
          updateHUDView();

          const ovRes = await refreshOverview();
          if (!ovRes.ok || !ovRes.data) {
            addLog(`⚠️ Gagal memuat /api/minigame (${ovRes.status})`);
            currentActionText = "Gagal memuat data minigame";
            break;
          }

          const next = selectNextMinigame(ovRes.data, mgConfig.enabledGames, {
            stopAtDailyCap: mgConfig.stopAtDailyCap,
            autoClaimPrize: mgConfig.autoClaimPrize
          });

          if (next.type === "done") {
            addLog(`✅ Selesai: ${next.reason}`);
            currentActionText = next.reason;
            mgConfig.enabled = false;
            break;
          }

          if (next.type === "prize") {
            currentActionText = `🏆 Klaim hadiah juara ${next.name}...`;
            updateHUDView();
            const pRes = await apiPost("/api/minigame", { action: "prize", game: next.game });
            if (pRes.ok) {
              const amt = Number(next.amountMilli) || 0;
              sessionCoinsMilli += amt;
              addLog(`🏆 Klaim hadiah ${next.name}: +${(amt / 1000).toFixed(2)} koin`);
            } else {
              addLog(`⚠️ Gagal klaim hadiah ${next.name}`);
            }
            await sleepInterruptible(800);
            continue;
          }

          if (next.type === "play") {
            const g = next.gameInfo;
            const res = await playSingleMinigame(g);
            if (res.ok) {
              sessionPlays += 1;
              sessionCoinsMilli += res.rewardMilli;
              addLog(`${g.icon || "🎮"} ${g.name}: skor ${res.score}, +${(res.rewardMilli / 1000).toFixed(2)} koin`);
            } else {
              addLog(`❌ ${g.name}: ${res.error}`);
              if (stopRequested) break;
              // Disable temporarily for this run or wait briefly
              await sleepInterruptible(1500);
            }
            await sleepInterruptible(900);
          }
        }
      } finally {
        isRunning = false;
        mgConfig.enabled = false;
        await refreshOverview().catch(() => {});
        updateHUDView();
      }
    }

    function updateHUDView() {
      const badge = document.getElementById("ks-mg-badge");
      if (badge) {
        badge.textContent = isRunning ? "RUNNING" : "OFF";
        badge.style.background = isRunning ? "#0284c7" : "#334155";
        badge.style.color = isRunning ? "#fff" : "#94a3b8";
      }

      const btnStart = document.getElementById("ks-mg-btn-start");
      if (btnStart) {
        btnStart.textContent = isRunning ? "⏹ STOP AUTO-FARM" : "▶ MULAI AUTO-FARM";
        btnStart.style.background = isRunning
          ? "linear-gradient(135deg,#dc2626,#b91c1c)"
          : "linear-gradient(135deg,#0284c7,#0369a1)";
      }

      const capEl = document.getElementById("ks-mg-cap");
      if (capEl && lastOverview) {
        const today = (Number(lastOverview.rewardTodayMilli) || 0) / 1000;
        const cap = (Number(lastOverview.rewardCapMilli) || 3000) / 1000;
        capEl.textContent = `🪙 ${today.toFixed(2)} / ${cap.toFixed(2)} koin`;
      }

      const sessEl = document.getElementById("ks-mg-session");
      if (sessEl) {
        sessEl.textContent = `Sesi: ${sessionPlays}x (+${(sessionCoinsMilli / 1000).toFixed(2)} koin)`;
      }

      const statusEl = document.getElementById("ks-mg-status");
      if (statusEl) {
        statusEl.textContent = currentActionText;
      }

      const gamesMap = {};
      if (Array.isArray(lastOverview?.games)) {
        for (const g of lastOverview.games) gamesMap[g.game] = g;
      }

      for (const key of ALL_MINIGAMES) {
        const quotaEl = document.getElementById(`ks-mg-quota-${key}`);
        if (quotaEl) {
          const info = gamesMap[key];
          if (info) {
            quotaEl.textContent = `${info.playsLeft}/${info.playsPerDay}`;
            quotaEl.style.color = info.playsLeft > 0 ? "#4ade80" : "#64748b";
          } else {
            quotaEl.textContent = "-/-";
            quotaEl.style.color = "#64748b";
          }
        }
      }
    }

    function setupDraggable(el, handle, storageKey) {
      let dragging = false;
      let startX = 0, startY = 0, origLeft = 0, origTop = 0;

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
        const rect = el.getBoundingClientRect();
        startX = e.clientX;
        startY = e.clientY;
        origLeft = rect.left;
        origTop = rect.top;
        el.style.right = "auto";
        e.preventDefault();
      });

      window.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        const nextLeft = Math.max(8, Math.min(window.innerWidth - 60, origLeft + (e.clientX - startX)));
        const nextTop = Math.max(8, Math.min(window.innerHeight - 40, origTop + (e.clientY - startY)));
        el.style.left = `${nextLeft}px`;
        el.style.top = `${nextTop}px`;
      });

      window.addEventListener("mouseup", () => {
        if (!dragging) return;
        dragging = false;
        const rect = el.getBoundingClientRect();
        try {
          localStorage.setItem(storageKey, JSON.stringify({ left: rect.left, top: rect.top }));
        } catch {}
      });
    }

    function createHUD() {
      if (document.getElementById("ks-minigame-hud")) return;

      const hud = document.createElement("div");
      hud.id = "ks-minigame-hud";
      hud.style.cssText = `
        position:fixed;top:90px;right:18px;width:305px;z-index:999998;
        background:rgba(15,23,42,0.92);backdrop-filter:blur(10px);
        border:1px solid rgba(56,189,248,0.35);border-radius:12px;
        box-shadow:0 10px 30px rgba(0,0,0,0.45);color:#f8fafc;
        font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
        font-size:12px;overflow:hidden;display:none;
      `;

      const rowsHtml = ALL_MINIGAMES.map((key) => {
        const m = MINIGAME_META[key];
        const checked = mgConfig.enabledGames[key] !== false ? "checked" : "";
        return `
          <div style="display:flex;align-items:center;justify-content:space-between;padding:3px 0;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;color:#e2e8f0;">
              <input type="checkbox" id="ks-mg-chk-${key}" ${checked} style="margin:0;" />
              <span>${m.icon} ${m.name}</span>
            </label>
            <span id="ks-mg-quota-${key}" style="font-family:monospace;font-size:11px;color:#64748b;">-/-</span>
          </div>
        `;
      }).join("");

      hud.innerHTML = `
        <div id="ks-mg-header" style="
          display:flex;justify-content:space-between;align-items:center;
          padding:8px 10px;background:rgba(14,165,233,0.18);
          border-bottom:1px solid rgba(56,189,248,0.25);cursor:move;user-select:none;
        ">
          <div style="display:flex;align-items:center;gap:6px;font-weight:bold;color:#38bdf8;">
            <span>🎮 Auto-Farm Minigame</span>
            <span id="ks-mg-badge" style="font-size:10px;padding:1px 6px;border-radius:4px;background:#334155;color:#94a3b8;">OFF</span>
          </div>
          <div style="display:flex;gap:4px;">
            <button id="ks-mg-min" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-weight:bold;">_</button>
            <button id="ks-mg-close" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-weight:bold;">×</button>
          </div>
        </div>
        <div id="ks-mg-body" style="padding:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:11px;">
            <span id="ks-mg-cap" style="font-weight:bold;color:#facc15;">🪙 0.00 / 3.00 koin</span>
            <span id="ks-mg-session" style="color:#94a3b8;">Sesi: 0x (+0.00 koin)</span>
          </div>
          <div style="background:rgba(255,255,255,0.04);border-radius:6px;padding:6px 8px;margin-bottom:8px;">
            ${rowsHtml}
          </div>
          <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:8px;font-size:11px;color:#cbd5e1;">
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="ks-mg-stop-cap" ${mgConfig.stopAtDailyCap ? "checked" : ""} style="margin:0;" />
              <span>Stop otomatis saat cap 3 koin/hari penuh</span>
            </label>
            <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
              <input type="checkbox" id="ks-mg-claim-prize" ${mgConfig.autoClaimPrize ? "checked" : ""} style="margin:0;" />
              <span>Auto-klaim hadiah juara mingguan</span>
            </label>
          </div>
          <div id="ks-mg-status" style="font-size:11px;background:rgba(0,0,0,0.3);padding:5px 7px;border-radius:5px;margin-bottom:8px;color:#e2e8f0;">
            Siap auto-farm minigame
          </div>
          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <button id="ks-mg-btn-start" style="flex:1;padding:8px;border:none;border-radius:6px;font-weight:bold;font-size:11px;color:#fff;cursor:pointer;background:linear-gradient(135deg,#0284c7,#0369a1);">
              ▶ MULAI AUTO-FARM
            </button>
            <button id="ks-mg-btn-refresh" title="Refresh Kuota" style="padding:8px 10px;border:1px solid rgba(255,255,255,0.15);border-radius:6px;background:rgba(255,255,255,0.06);color:#f8fafc;font-size:11px;cursor:pointer;">
              🔄
            </button>
          </div>
          <div id="ks-mg-log-list" style="height:64px;overflow-y:auto;background:rgba(0,0,0,0.35);border-radius:4px;padding:4px 6px;font-family:monospace;font-size:10px;color:#94a3b8;line-height:1.35;">
            <div>[Sistem] Auto-Farm Minigame siap.</div>
          </div>
        </div>
      `;

      document.body.appendChild(hud);
      setupDraggable(hud, document.getElementById("ks-mg-header"), "ks_hud_pos_minigame");

      for (const key of ALL_MINIGAMES) {
        const chk = document.getElementById(`ks-mg-chk-${key}`);
        if (chk) {
          chk.onchange = (e) => {
            mgConfig.enabledGames[key] = !!e.target.checked;
            saveSettings();
          };
        }
      }

      const stopCapChk = document.getElementById("ks-mg-stop-cap");
      if (stopCapChk) {
        stopCapChk.onchange = (e) => {
          mgConfig.stopAtDailyCap = !!e.target.checked;
          saveSettings();
        };
      }

      const claimPrizeChk = document.getElementById("ks-mg-claim-prize");
      if (claimPrizeChk) {
        claimPrizeChk.onchange = (e) => {
          mgConfig.autoClaimPrize = !!e.target.checked;
          saveSettings();
        };
      }

      document.getElementById("ks-mg-btn-start").onclick = () => {
        if (isRunning) {
          stopRequested = true;
          mgConfig.enabled = false;
          addLog("⏹ Menghentikan Auto-Farm...");
          updateHUDView();
        } else {
          mgConfig.enabled = true;
          addLog("▶ Memulai Auto-Farm semua minigame...");
          runAutoFarmLoop();
        }
      };

      document.getElementById("ks-mg-btn-refresh").onclick = () => {
        refreshOverview();
      };

      let minimized = false;
      const minBtn = document.getElementById("ks-mg-min");
      minBtn.onclick = () => {
        minimized = !minimized;
        document.getElementById("ks-mg-body").style.display = minimized ? "none" : "block";
        minBtn.textContent = minimized ? "□" : "_";
      };

      const applyVisibility = (visible) => {
        hud.style.display = visible ? "block" : "none";
        if (visible) refreshOverview();
      };

      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get(["ks_minigame_hud_visible"], (res) => {
          applyVisibility(Boolean(res?.ks_minigame_hud_visible));
        });
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area === "local" && changes.ks_minigame_hud_visible) {
            applyVisibility(Boolean(changes.ks_minigame_hud_visible.newValue));
          }
        });
      }

      document.getElementById("ks-mg-close").onclick = () => {
        applyVisibility(false);
        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.set({ ks_minigame_hud_visible: false });
        }
      };

      updateHUDView();
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", createHUD);
    } else {
      createHUD();
    }
  }

  return {
    MINIGAME_META,
    ALL_MINIGAMES,
    solveMancingTaps,
    solveLariTaps,
    solveRenangTaps,
    solveGymHolds,
    solveBasketShots,
    choosePenaltiKick,
    chooseBadmintonHit,
    computeWaitMs,
    selectNextMinigame
  };
});
