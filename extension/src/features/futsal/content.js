// KampungSebelah - Sepak Bola / Futsal Radar & Auto-Pilot
// Fitur: Radar Lapangan 2D Live, Auto-Dribble, Auto-Oper, Auto-Tembak (Anti-Melambung), & Auto-Rebut.
// Mesin keputusan murni ada di engine.ts; file ini hanya HUD, pembacaan state, dan loop input.
import {
  FIELD, clamp, computeCornerAimDir, computeFutsalDecision, createBallProtectionTracker, updateBallProtectionTracker,
  worldDirToJoystick
} from "./engine.ts";

const api = (function () {

  // Jalankan UI & loop hanya di browser content-script
  function startRuntime() {
  if (typeof window !== "undefined" && typeof document !== "undefined" && typeof chrome !== "undefined" && chrome.runtime) {
    (function initBrowserContent() {
      if (window.__KS_FUTSAL_CONTENT_INIT) return;
      window.__KS_FUTSAL_CONTENT_INIT = true;

      // futsal/page.js dimuat oleh manifest di dunia halaman.

      let hud = null;
      let radarCanvas = null;
      let statusEl = null;
      let scoreEl = null;
      let staminaBarEl = null;
      let btnToggle = null;
      let modeSelect = null;
      let debugBoxEl = null;
      let debugTextEl = null;
      let btnCopyDebug = null;
      let autoEnabled = false;
      let mode = localStorage.getItem("ks_futsal_mode") || "solo"; // "solo" | "team" | "radar"
      if (!["solo", "team", "radar"].includes(mode)) mode = "solo";
      let futsalSettings = { mode, perTim: 4, tingkat: "sulit", autoStart: true };
      let wasMatchActive = false;
      let lastState = null;

      function applySyncedSettings(s) {
        if (!s || typeof s !== "object") return;
        futsalSettings = { ...futsalSettings, ...s };
        if (["solo", "team", "radar"].includes(s.mode) && s.mode !== mode) {
          mode = s.mode;
          try {
            localStorage.setItem("ks_futsal_mode", mode);
          } catch (_) {}
          if (modeSelect) modeSelect.value = mode;
          if (mode === "radar" && autoEnabled) setAutoEnabled(false);
        }
      }

      if (chrome.storage?.local) {
        chrome.storage.local.get(["ks_futsal_settings"], (res) => {
          if (res?.ks_futsal_settings) applySyncedSettings(res.ks_futsal_settings);
        });
        chrome.storage.onChanged?.addListener((changes, area) => {
          if (area === "local" && changes.ks_futsal_settings?.newValue) {
            applySyncedSettings(changes.ks_futsal_settings.newValue);
          }
        });
      }

      let latihanTimer = null;
      function triggerOpenLatihanBot() {
        if (latihanTimer) {
          window.clearInterval(latihanTimer);
          latihanTimer = null;
        }
        let tries = 0;
        let launched = false;
        latihanTimer = window.setInterval(() => {
          tries++;
          if (tries > 30) {
            window.clearInterval(latihanTimer);
            latihanTimer = null;
            return;
          }
          const cara = document.querySelector('[data-testid="futsal-cara"]');
          if (cara) {
            if (futsalSettings.autoStart) {
              const startBtn = [...cara.querySelectorAll("button")].find((b) =>
                (b.textContent || "").toLowerCase().includes("mulai")
              );
              if (startBtn) startBtn.click();
            }
            window.clearInterval(latihanTimer);
            latihanTimer = null;
            return;
          }
          if (document.querySelector('[data-testid="futsal-layar"]')) {
            window.clearInterval(latihanTimer);
            latihanTimer = null;
            return;
          }
          const kartu = document.querySelector('[data-testid="futsal-latihan-kartu"]');
          if (kartu) {
            const sizeBtn = kartu.querySelector(`[data-testid="futsal-ukuran-${futsalSettings.perTim || 4}"]`);
            if (sizeBtn && sizeBtn.getAttribute("aria-checked") !== "true") {
              sizeBtn.click();
              return;
            }
            const diffBtn = kartu.querySelector(`[data-testid="futsal-tingkat-${futsalSettings.tingkat || "sulit"}"]`);
            if (diffBtn && diffBtn.getAttribute("aria-checked") !== "true") {
              diffBtn.click();
              return;
            }
            const mainBtn = kartu.querySelector('[data-testid="futsal-main"]');
            if (mainBtn && !mainBtn.disabled && !launched) {
              launched = true;
              mainBtn.click();
            }
            return;
          }
          const menuKlub = document.querySelector('[data-testid="menu-klub"]');
          if (menuKlub && !document.querySelector('[data-testid="klub-bola"]')) {
            menuKlub.click();
          }
        }, 350);
      }

      chrome.runtime.onMessage?.addListener((msg) => {
        if (msg?.type === "KS_OPEN_FUTSAL_LATIHAN") {
          if (msg.settings) applySyncedSettings(msg.settings);
          triggerOpenLatihanBot();
        }
      });

      if (new URLSearchParams(window.location.search).get("futsal_latihan") === "1") {
        triggerOpenLatihanBot();
      }

      const MAX_DEBUG_LOGS = 1200;
      const debugLogs = [];
      let lastLogRole = null;
      let lastLogAt = 0;

      function round1(v) {
        return Math.round((Number(v) || 0) * 10) / 10;
      }

      function round2(v) {
        return Math.round((Number(v) || 0) * 100) / 100;
      }

      function syncDebugToMainWorld() {
        window.dispatchEvent(
          new CustomEvent("ks_futsal_debug_sync", {
            detail: {
              mode,
              summary: formatDebugSummary(matchStats),
              recentLogs: debugLogs.slice(-60)
            }
          })
        );
      }

      function pushDebugLog(event, data = {}) {
        const entry = { t: Date.now(), event, ...data };
        debugLogs.push(entry);
        if (debugLogs.length > MAX_DEBUG_LOGS) debugLogs.shift();
        syncDebugToMainWorld();
      }

      function buildTelemetryPayload() {
        const snap = lastState
          ? {
              fase: lastState.fase,
              sisa: lastState.sisa != null ? round1(lastState.sisa) : null,
              skor: lastState.skor,
              myId: lastState.myId,
              bola: lastState.bola
                ? {
                    x: round2(lastState.bola.x),
                    z: round2(lastState.bola.z),
                    vx: round2(lastState.bola.vx),
                    vz: round2(lastState.bola.vz),
                    pemilik: lastState.bola.pemilik,
                    lindungT: round2(lastState.bola.lindungT)
                  }
                : null,
              pemain: (lastState.pemain || []).map((p) => ({
                id: p.id,
                tim: p.tim,
                kiper: Boolean(p.kiper),
                x: round2(p.x),
                z: round2(p.z),
                vx: round2(p.vx),
                vz: round2(p.vz),
                stamina: round2(p.stamina),
                huyungT: round2(p.huyungT)
              }))
            }
          : null;
        return {
          mode,
          summary: formatDebugSummary(matchStats),
          shotsDetail: matchStats.shotsDetail.slice(-60),
          teammateShotsDetail: matchStats.teammateShotsDetail.slice(-60),
          recentLogs: debugLogs.slice(-600),
          latestState: snap
        };
      }

      window.__KS_FUTSAL_LOGS = debugLogs;
      window.__KS_FUTSAL_DEBUG = {
        getSummary: () => formatDebugSummary(matchStats),
        getLogs: () => debugLogs.slice(),
        getTelemetry: () => buildTelemetryPayload()
      };

      function createMatchStats() {
        return {
          startedAt: Date.now(),
          myTeam: 0,
          skor: [0, 0],
          shots: 0,
          goals: 0,
          gkSaves: 0,
          passes: 0,
          shotDistSum: 0,
          shotMinDist: null,
          shotMaxDist: null,
          shotTypes: {},
          shotsDetail: [],
          teammateShots: 0,
          teammateGoals: 0,
          teammateGkSaves: 0,
          teammateShotsDetail: [],
          pendingShot: null,
          roleCounts: {},
          jitterFlips: 0,
          prevJoyX: null,
          prevJoyY: null,
          tackles: 0,
          tacklesWon: 0,
          stuns: 0,
          jukes: 0,
          possessionTicks: 0,
          totalTicks: 0,
          lastShotAt: 0,
          lastTackleAt: 0,
          prevHuyung: 0,
          prevSkor: [0, 0],
          prevGkHold: false,
          prevPemilik: -1,
          shownAfterMatch: false,
          prevTickAt: null,
          tickGapSumMs: 0,
          tickGapCount: 0,
          tickGapMaxMs: 0,
          tickGapSamples: [],
          lagSpikes: 0,
          severeLagSpikes: 0,
          staleTicks: 0,
          staleStreakMs: 0,
          maxStaleMs: 0,
          prevMeX: null,
          prevMeZ: null,
          prevBolaX: null,
          prevBolaZ: null,
          mainWallMs: 0,
          mainStartSisa: null,
          lastSisaDriftMs: 0,
          lastTickGapMs: 0,
          lastStaleMs: 0
        };
      }

      let matchStats = createMatchStats();

      function formatDebugSummary(s) {
        const avgDist = s.shots > 0 ? (s.shotDistSum / s.shots).toFixed(1) : "-";
        const possPct = s.totalTicks > 0 ? Math.round((s.possessionTicks / s.totalTicks) * 100) : 0;
        const convPct = s.shots > 0 ? Math.round((s.goals / s.shots) * 100) : 0;
        const tmConvPct = s.teammateShots > 0 ? Math.round((s.teammateGoals / s.teammateShots) * 100) : 0;
        const tacklePct = s.tackles > 0 ? Math.round((s.tacklesWon / s.tackles) * 100) : 0;
        const tickSamples = Array.isArray(s.tickGapSamples) ? s.tickGapSamples : [];
        let p95GapMs = 0;
        if (tickSamples.length > 0) {
          const sorted = tickSamples.slice().sort((a, b) => a - b);
          p95GapMs = Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]);
        }
        const avgGapMs = s.tickGapCount > 0 ? Math.round((s.tickGapSumMs / s.tickGapCount) * 10) / 10 : 0;
        return {
          skor: `${s.skor[0]}-${s.skor[1]}`,
          shots: s.shots,
          goals: s.goals,
          conversionPct: convPct,
          gkSaves: s.gkSaves,
          teammateShots: s.teammateShots,
          teammateGoals: s.teammateGoals,
          teammateConversionPct: tmConvPct,
          teammateGkSaves: s.teammateGkSaves,
          passes: s.passes,
          avgShotDistM: avgDist === "-" ? null : Number(avgDist),
          shotRangeM: s.shots > 0 ? `${s.shotMinDist}..${s.shotMaxDist}` : null,
          shotTypes: s.shotTypes,
          tackles: s.tackles,
          tacklesWon: s.tacklesWon,
          tackleWinPct: tacklePct,
          stuns: s.stuns,
          jukes: s.jukes,
          jitterFlips: s.jitterFlips,
          roleCounts: s.roleCounts,
          possessionPct: possPct,
          serverLag: {
            avgTickMs: avgGapMs,
            p95TickMs: p95GapMs,
            maxTickMs: Math.round(s.tickGapMaxMs),
            lagSpikes75ms: s.lagSpikes,
            severeSpikes150ms: s.severeLagSpikes,
            staleTicks: s.staleTicks,
            maxStaleMs: Math.round(s.maxStaleMs),
            clockDriftMs: Math.round(s.lastSisaDriftMs)
          }
        };
      }

      function renderDebugBox(show) {
        if (!debugBoxEl || !debugTextEl) return;
        if (!show) {
          debugBoxEl.style.display = "none";
          return;
        }
        const sum = formatDebugSummary(matchStats);
        debugTextEl.textContent = [
          `Skor: ${sum.skor} | Penguasaan: ${sum.possessionPct}%`,
          `Shoot: ${sum.shots} (Gol: ${sum.goals} / ${sum.conversionPct}%, Tepis: ${sum.gkSaves})`,
          `Jarak Shoot: rata2 ${sum.avgShotDistM ?? "-"}m (${sum.shotRangeM ?? "-"})`,
          `Tekel: ${sum.tacklesWon}/${sum.tackles} (${sum.tackleWinPct}%) | Stun: ${sum.stuns} | Gocek: ${sum.jukes}`,
          `Lag: avg ${sum.serverLag.avgTickMs}ms (p95 ${sum.serverLag.p95TickMs}ms, max ${sum.serverLag.maxTickMs}ms) | Spike: ${sum.serverLag.lagSpikes75ms} | Stale: ${sum.serverLag.staleTicks}`
        ].join("\n");
        debugBoxEl.style.display = "block";
      }

      let kickState = {
        active: false,
        role: null,
        kind: null,
        releaseAt: 0,
        cooldownUntil: 0,
        jx: 0,
        jy: 0
      };

      let smoothState = {
        role: null,
        moveX: 0,
        moveZ: 0,
        repositionActive: false,
        lastSideSign: 1,
        targetX: null,
        targetZ: null
      };
      const ballProtectionTracker = createBallProtectionTracker();

      function sendCmd(detail) {
        window.dispatchEvent(new CustomEvent("ks_futsal_cmd", { detail }));
      }

      function setAutoEnabled(next) {
        autoEnabled = Boolean(next);
        if (!autoEnabled) {
          kickState.active = false;
          smoothState.role = null;
          smoothState.moveX = 0;
          smoothState.moveZ = 0;
          smoothState.repositionActive = false;
          smoothState.targetX = null;
          smoothState.targetZ = null;
          sendCmd({ action: "release" });
        }
        if (btnToggle) {
          btnToggle.textContent = autoEnabled ? "⏹ Berhenti [F]" : "⚽ Mulai Main [F]";
          btnToggle.dataset.action = autoEnabled ? "stop" : "";
        }
      }

      function makeDraggable(panel, handle) {
        const saved = localStorage.getItem("ks_futsal_hud_pos");
        if (saved) {
          try {
            const p = JSON.parse(saved);
            if (typeof p.left === "number" && typeof p.top === "number") {
              panel.style.left = `${p.left}px`;
              panel.style.top = `${p.top}px`;
              panel.style.right = "auto";
            }
          } catch (_) {}
        }

        let dragging = false;
        let ox = 0;
        let oy = 0;
        handle.addEventListener("pointerdown", (e) => {
          if (e.target.closest("button, select")) return;
          dragging = true;
          const r = panel.getBoundingClientRect();
          ox = e.clientX - r.left;
          oy = e.clientY - r.top;
          handle.setPointerCapture?.(e.pointerId);
        });
        window.addEventListener("pointermove", (e) => {
          if (!dragging) return;
          const left = clamp(e.clientX - ox, 4, window.innerWidth - panel.offsetWidth - 4);
          const top = clamp(e.clientY - oy, 4, window.innerHeight - panel.offsetHeight - 4);
          panel.style.left = `${left}px`;
          panel.style.top = `${top}px`;
          panel.style.right = "auto";
        });
        window.addEventListener("pointerup", () => {
          if (!dragging) return;
          dragging = false;
          const r = panel.getBoundingClientRect();
          localStorage.setItem("ks_futsal_hud_pos", JSON.stringify({ left: Math.round(r.left), top: Math.round(r.top) }));
        });
      }

      function ensureHud() {
        if (hud) return hud;
        hud = document.createElement("div");
        hud.id = "ks-futsal-hud";
        hud.className = "ks-hud";
        hud.role = "region";
        hud.setAttribute("aria-labelledby", "ks-futsal-title");
        hud.style.cssText = "position:fixed;--hud-top:min(68px,18dvh);top:var(--hud-top);right:var(--hud-gutter,14px);width:280px;z-index:2147483640;display:none;";

        const header = document.createElement("header");
        header.className = "ks-hud__header";
        header.innerHTML = `
          <div class="ks-hud__heading">
            <h2 id="ks-futsal-title" class="ks-hud__title">Radar Futsal</h2>
          </div>
          <button type="button" class="ks-hud__icon" aria-label="Lipat atau buka panel" aria-controls="ks-futsal-body" aria-expanded="true"></button>
        `;
        const body = document.createElement("div");
        body.id = "ks-futsal-body";
        body.className = "ks-hud__body ks-hud__stack";
        const collapse = header.querySelector("button");
        collapse.onclick = () => {
          body.hidden = !body.hidden;
          collapse.ariaExpanded = String(!body.hidden);
        };
        hud.append(header, body);

        scoreEl = document.createElement("div");
        scoreEl.className = "ks-futsal-score";
        scoreEl.setAttribute("aria-live", "polite");
        scoreEl.textContent = "Skor 0 - 0 · 0:00";
        body.appendChild(scoreEl);

        radarCanvas = document.createElement("canvas");
        radarCanvas.width = 220;
        radarCanvas.height = 114;
        radarCanvas.style.cssText = "width:100%;height:auto;border-radius:8px;border:1px solid rgba(255,255,255,0.18);display:block;background:#14532d;";
        body.appendChild(radarCanvas);

        const stamWrap = document.createElement("div");
        stamWrap.className = "ks-hud__meter";
        stamWrap.dataset.level = "ok";
        stamWrap.innerHTML = `<span class="ks-hud__meter-label">⚡ Stamina</span><span class="ks-hud__meter-value"></span><div class="ks-hud__meter-track"><div class="ks-hud__meter-fill" style="width:100%"></div></div>`;
        staminaBarEl = stamWrap.querySelector(".ks-hud__meter-fill");
        body.appendChild(stamWrap);

        statusEl = document.createElement("div");
        statusEl.className = "ks-hud__status";
        statusEl.setAttribute("role", "status");
        statusEl.textContent = "Siap bermain";
        body.appendChild(statusEl);

        modeSelect = document.createElement("select");
        modeSelect.style.cssText = "width:100%;";
        modeSelect.ariaLabel = "Mode futsal";
        modeSelect.innerHTML = [
          `<option value="solo">⚡ Solo Gocek</option>`,
          `<option value="team">🤝 Tim (Oper & Tembak)</option>`,
          `<option value="radar">👁️ Radar Saja</option>`
        ].join("");
        modeSelect.value = mode;
        modeSelect.onchange = () => {
          mode = modeSelect.value;
          futsalSettings.mode = mode;
          try {
            localStorage.setItem("ks_futsal_mode", mode);
          } catch (_) {}
          if (chrome.storage?.local) {
            chrome.storage.local.set({ ks_futsal_settings: futsalSettings });
          }
          if (mode === "radar" && autoEnabled) setAutoEnabled(false);
        };
        body.appendChild(modeSelect);

        btnToggle = document.createElement("button");
        btnToggle.type = "button";
        btnToggle.className = "ks-hud__primary";
        btnToggle.style.width = "100%";
        btnToggle.textContent = "⚽ Mulai Main [F]";
        btnToggle.onclick = () => {
          if (mode === "radar") {
            mode = "solo";
            modeSelect.value = "solo";
            try {
              localStorage.setItem("ks_futsal_mode", mode);
            } catch (_) {}
          }
          setAutoEnabled(!autoEnabled);
        };
        body.appendChild(btnToggle);

        const downloadTelemetryJson = (btnEl, defaultLabel) => {
          const payload = JSON.stringify(buildTelemetryPayload(), null, 2);
          const blob = new Blob([payload], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
          const a = document.createElement("a");
          a.href = url;
          a.download = `futsal-telemetry-${ts}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          if (btnEl) {
            btnEl.textContent = "✅ File Terunduh!";
            setTimeout(() => {
              btnEl.textContent = defaultLabel;
            }, 1500);
          }
        };

        const btnCopyLiveLog = document.createElement("button");
        btnCopyLiveLog.type = "button";
        btnCopyLiveLog.style.cssText = "width:100%;min-height:28px;font-size:11px;color:var(--hud-muted);";
        btnCopyLiveLog.textContent = "Unduh log debug";
        btnCopyLiveLog.onclick = () => downloadTelemetryJson(btnCopyLiveLog, "Unduh log debug");
        body.appendChild(btnCopyLiveLog);

        debugBoxEl = document.createElement("div");
        debugBoxEl.style.cssText = "display:none;padding:7px;border-radius:8px;background:rgba(0,0,0,0.22);border:1px solid rgba(250,204,21,0.35);font-size:11px;line-height:1.45;color:#fef08a;";
        debugTextEl = document.createElement("pre");
        debugTextEl.style.cssText = "margin:0 0 6px;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;color:#e2e8f0;";
        btnCopyDebug = document.createElement("button");
        btnCopyDebug.type = "button";
        btnCopyDebug.style.width = "100%";
        btnCopyDebug.textContent = "Unduh telemetri JSON";
        btnCopyDebug.onclick = () => downloadTelemetryJson(btnCopyDebug, "Unduh telemetri JSON");
        debugBoxEl.appendChild(debugTextEl);
        debugBoxEl.appendChild(btnCopyDebug);
        body.appendChild(debugBoxEl);

        document.body.appendChild(hud);
        makeDraggable(hud, header);
        return hud;
      }

      function drawRadar(state) {
        if (!radarCanvas || !state) return;
        const ctx = radarCanvas.getContext("2d");
        const W = radarCanvas.width;
        const H = radarCanvas.height;
        const pad = 6;
        const pw = W - pad * 2;
        const ph = H - pad * 2;

        const toPx = (x, z) => ({
          px: pad + ((x + FIELD.halfLength) / FIELD.length) * pw,
          py: pad + ((z + FIELD.halfWidth) / FIELD.width) * ph
        });

        ctx.clearRect(0, 0, W, H);
        ctx.fillStyle = "#166534";
        ctx.fillRect(0, 0, W, H);

        // Garis lapangan
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = 1;
        ctx.strokeRect(pad, pad, pw, ph);
        ctx.beginPath();
        ctx.moveTo(W / 2, pad);
        ctx.lineTo(W / 2, H - pad);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, 16, 0, Math.PI * 2);
        ctx.stroke();

        // Gawang kiri & kanan
        const gTop = pad + ((FIELD.halfWidth - FIELD.goalHalfWidth) / FIELD.width) * ph;
        const gH = ((FIELD.goalHalfWidth * 2) / FIELD.width) * ph;
        ctx.fillStyle = "rgba(255,255,255,0.75)";
        ctx.fillRect(pad - 3, gTop, 3, gH);
        ctx.fillRect(W - pad, gTop, 3, gH);

        const me = (state.pemain || []).find((p) => p.id === state.myId) || state.pemain?.[state.myId];
        const myTeam = me ? me.tim : 0;

        for (const p of state.pemain || []) {
          const { px, py } = toPx(p.x, p.z);
          const isMe = p.id === (me ? me.id : state.myId);
          ctx.beginPath();
          ctx.arc(px, py, isMe ? 4.5 : 3.3, 0, Math.PI * 2);
          ctx.fillStyle = isMe ? "#facc15" : p.tim === myTeam ? "#38bdf8" : "#f87171";
          ctx.fill();
          if (isMe) {
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1.2;
            ctx.stroke();
          }
        }

        if (state.bola) {
          const { px, py } = toPx(state.bola.x, state.bola.z);
          ctx.beginPath();
          ctx.arc(px, py, 3, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.strokeStyle = "#0f172a";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      window.addEventListener("keydown", (e) => {
        if (e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]")) return;
        if (e.key.toLowerCase() === "f" && lastState?.active) {
          e.preventDefault();
          if (mode === "radar") {
            mode = "solo";
            if (modeSelect) modeSelect.value = "solo";
            try {
              localStorage.setItem("ks_futsal_mode", mode);
            } catch (_) {}
          }
          setAutoEnabled(!autoEnabled);
        }
      });

      window.addEventListener("ks_futsal_state", (e) => {
        const state = e.detail;
        lastState = state;
        const el = ensureHud();

        if (!state || !state.active) {
          wasMatchActive = false;
          el.style.display = "none";
          if (autoEnabled) setAutoEnabled(false);
          return;
        }

        if (!wasMatchActive) {
          wasMatchActive = true;
          if (futsalSettings.autoStart && mode !== "radar" && !autoEnabled) {
            setAutoEnabled(true);
          }
        }

        el.style.display = "block";
        const mins = Math.floor((state.sisa || 0) / 60);
        const secs = String(Math.floor((state.sisa || 0) % 60)).padStart(2, "0");
        scoreEl.textContent = `Skor ${state.skor?.[0] ?? 0} - ${state.skor?.[1] ?? 0} · ${mins}:${secs}`;

        const me = (state.pemain || []).find((p) => p.id === state.myId) || state.pemain?.[state.myId];
        if (me && staminaBarEl) {
          const pct = Math.round(clamp(me.stamina ?? 1, 0, 1) * 100);
          staminaBarEl.style.width = `${pct}%`;
          const stamMeter = staminaBarEl.parentElement?.parentElement;
          if (stamMeter) {
            stamMeter.dataset.level = pct < 30 ? "crit" : pct < 50 ? "warn" : "ok";
            const v = stamMeter.querySelector(".ks-hud__meter-value");
            if (v) v.textContent = `${Math.round(pct)}%`;
          }
        }

        // Reset statistik jika match baru dimulai ulang
        if (state.fase === "siap" && matchStats.shownAfterMatch) {
          matchStats = createMatchStats();
          renderDebugBox(false);
        }

        if (me && state.bola) {
          const nowMs = Date.now();
          matchStats.myTeam = me.tim;
          matchStats.skor = Array.isArray(state.skor) ? [...state.skor] : [0, 0];

          if (state.fase === "main") {
            matchStats.totalTicks++;
            if (state.bola.pemilik === me.id) matchStats.possessionTicks++;

            const tickPerfNow = performance.now();
            if (matchStats.prevTickAt !== null) {
              const dtMs = tickPerfNow - matchStats.prevTickAt;
              matchStats.lastTickGapMs = Math.round(dtMs);
              matchStats.tickGapSumMs += dtMs;
              matchStats.tickGapCount++;
              if (dtMs > matchStats.tickGapMaxMs) matchStats.tickGapMaxMs = dtMs;
              matchStats.tickGapSamples.push(dtMs);
              if (matchStats.tickGapSamples.length > 600) matchStats.tickGapSamples.shift();
              if (dtMs > 75) matchStats.lagSpikes++;
              if (dtMs > 150) matchStats.severeLagSpikes++;
              if (dtMs < 500) matchStats.mainWallMs += dtMs;

              const moving =
                Math.hypot(me.vx || 0, me.vz || 0) > 0.5 ||
                Math.hypot(state.bola.vx || 0, state.bola.vz || 0) > 0.5;
              const samePos =
                matchStats.prevMeX !== null &&
                Math.abs(me.x - matchStats.prevMeX) < 1e-4 &&
                Math.abs(me.z - matchStats.prevMeZ) < 1e-4 &&
                Math.abs(state.bola.x - matchStats.prevBolaX) < 1e-4 &&
                Math.abs(state.bola.z - matchStats.prevBolaZ) < 1e-4;
              if (moving && samePos) {
                matchStats.staleTicks++;
                matchStats.staleStreakMs += dtMs;
                if (matchStats.staleStreakMs > matchStats.maxStaleMs) {
                  matchStats.maxStaleMs = matchStats.staleStreakMs;
                }
                matchStats.lastStaleMs = Math.round(matchStats.staleStreakMs);
              } else {
                matchStats.staleStreakMs = 0;
                matchStats.lastStaleMs = 0;
              }
            }
            matchStats.prevTickAt = tickPerfNow;
            matchStats.prevMeX = me.x;
            matchStats.prevMeZ = me.z;
            matchStats.prevBolaX = state.bola.x;
            matchStats.prevBolaZ = state.bola.z;

            if (typeof state.sisa === "number") {
              if (matchStats.mainStartSisa === null) {
                matchStats.mainStartSisa = state.sisa;
              } else {
                const gameElapsedMs = (matchStats.mainStartSisa - state.sisa) * 1000;
                matchStats.lastSisaDriftMs = matchStats.mainWallMs - gameElapsedMs;
              }
            }
          } else {
            matchStats.prevTickAt = null;
            matchStats.staleStreakMs = 0;
          }

          if ((me.huyungT || 0) > 0 && matchStats.prevHuyung <= 0) {
            matchStats.stuns++;
            pushDebugLog("stun", { x: Math.round(me.x * 10) / 10, z: Math.round(me.z * 10) / 10, huyungT: me.huyungT });
          }
          matchStats.prevHuyung = me.huyungT || 0;

          if ((matchStats.skor[me.tim] || 0) > (matchStats.prevSkor[me.tim] || 0)) {
            if (nowMs - matchStats.lastShotAt < 4500) {
              matchStats.goals++;
            }
            if (matchStats.pendingShot) {
              const pEntry = matchStats[matchStats.pendingShot.list]?.[matchStats.pendingShot.index];
              if (pEntry) pEntry.outcome = "goal";
              if (matchStats.pendingShot.shooter === "teammate" && nowMs - matchStats.pendingShot.firedAtMs < 4500) {
                matchStats.teammateGoals++;
              }
              matchStats.pendingShot = null;
            }
          }
          matchStats.prevSkor = [...matchStats.skor];

          const owner = state.bola.pemilik >= 0 ? (state.pemain || []).find((p) => p.id === state.bola.pemilik) : null;
          const gkHold = Boolean(owner && owner.kiper && owner.tim !== me.tim);
          if (gkHold && !matchStats.prevGkHold) {
            if (nowMs - matchStats.lastShotAt < 3500) {
              matchStats.gkSaves++;
            }
            if (matchStats.pendingShot) {
              const pEntry = matchStats[matchStats.pendingShot.list]?.[matchStats.pendingShot.index];
              if (pEntry) pEntry.outcome = "gk_save";
              if (matchStats.pendingShot.shooter === "teammate" && nowMs - matchStats.pendingShot.firedAtMs < 3500) {
                matchStats.teammateGkSaves++;
              }
              matchStats.pendingShot = null;
            }
          }
          matchStats.prevGkHold = gkHold;

          const prevOwnerObj = matchStats.prevPemilik >= 0 ? (state.pemain || []).find((p) => p.id === matchStats.prevPemilik) : null;
          const wasOppOwner = Boolean(prevOwnerObj && prevOwnerObj.tim !== me.tim);
          if (wasOppOwner && (state.bola.pemilik === -1 || state.bola.pemilik === me.id) && nowMs - matchStats.lastTackleAt < 700) {
            matchStats.tacklesWon++;
          }

          // Deteksi tembakan rekan setim & resolve outcome shot yang sedang terbang
          if (
            state.fase === "main" &&
            prevOwnerObj &&
            prevOwnerObj.tim === me.tim &&
            prevOwnerObj.id !== me.id &&
            !prevOwnerObj.kiper &&
            state.bola.pemilik === -1
          ) {
            const oppGoalX = me.tim === 0 ? FIELD.halfLength : -FIELD.halfLength;
            const bVx = state.bola.vx || 0;
            const bVz = state.bola.vz || 0;
            const ballSpeed = Math.hypot(bVx, bVz);
            const towardsGoal = (oppGoalX - state.bola.x) * bVx > 0;
            const distGoalTm = Math.hypot(oppGoalX - prevOwnerObj.x, 0 - prevOwnerObj.z);
            const projZ = Math.abs(bVx) > 0.5 ? state.bola.z + ((oppGoalX - state.bola.x) / bVx) * bVz : 99;
            if (towardsGoal && ballSpeed >= 9.5 && distGoalTm <= 14.5 && Math.abs(projZ) <= 3.2) {
              const oppGkTm = (state.pemain || []).find((p) => p.tim !== me.tim && p.kiper);
              matchStats.teammateShots++;
              matchStats.teammateShotsDetail.push({
                sisa: state.sisa != null ? round1(state.sisa) : null,
                shooterId: prevOwnerObj.id,
                x: round2(prevOwnerObj.x),
                z: round2(prevOwnerObj.z),
                distToGoal: round1(distGoalTm),
                ballSpeed: round1(ballSpeed),
                projGoalZ: round2(projZ),
                oppGkZ: oppGkTm ? round2(oppGkTm.z) : null,
                oppGkVz: oppGkTm ? round2(oppGkTm.vz) : null,
                outcome: "pending",
                tickMs: matchStats.lastTickGapMs,
                staleMs: matchStats.lastStaleMs
              });
              if (matchStats.teammateShotsDetail.length > 60) matchStats.teammateShotsDetail.shift();
              matchStats.pendingShot = {
                list: "teammateShotsDetail",
                index: matchStats.teammateShotsDetail.length - 1,
                shooter: "teammate",
                firedAtMs: nowMs
              };
            }
          }

          if (matchStats.pendingShot) {
            const pEntry = matchStats[matchStats.pendingShot.list]?.[matchStats.pendingShot.index];
            const elapsedShot = nowMs - matchStats.pendingShot.firedAtMs;
            if (owner && owner.tim !== me.tim && !owner.kiper && elapsedShot > 180) {
              if (pEntry) pEntry.outcome = "blocked";
              matchStats.pendingShot = null;
            } else if (elapsedShot > 3200 || state.fase !== "main") {
              if (pEntry && pEntry.outcome === "pending") pEntry.outcome = "miss";
              matchStats.pendingShot = null;
            }
          }

          matchStats.prevPemilik = state.bola.pemilik;
        }

        const selesaiModal = document.querySelector('[data-testid="futsal-selesai"], [data-testid="futsal-live-selesai"]');
        if (state.fase === "selesai" || selesaiModal) {
          if (!matchStats.shownAfterMatch) {
            matchStats.shownAfterMatch = true;
            console.log("[FutsalDebug]", formatDebugSummary(matchStats));
          }
          renderDebugBox(true);
        } else if (state.fase === "main" && matchStats.shownAfterMatch) {
          matchStats = createMatchStats();
          renderDebugBox(false);
        }

        drawRadar(state);

        if (typeof state.myId === "number" && state.myId < 0) {
          statusEl.textContent = "👁️ Menonton / Cadangan";
          if (autoEnabled || kickState.active) {
            kickState.active = false;
            sendCmd({ action: "release" });
          }
          return;
        }

        const now = performance.now();
        const effectiveLindungT = updateBallProtectionTracker(ballProtectionTracker, state, Date.now());
        const tackleCooldownSec =
          kickState.role === "tackle" && now < kickState.cooldownUntil
            ? (kickState.cooldownUntil - now) / 1000
            : 0;
        const style = mode === "team" ? "team" : "solo";
        const decision = computeFutsalDecision(state, state.myId, {
          style,
          prevRole: smoothState.role,
          prevMoveX: smoothState.moveX,
          prevMoveZ: smoothState.moveZ,
          repositionActive: smoothState.repositionActive,
          lastSideSign: smoothState.lastSideSign,
          prevTargetX: smoothState.targetX,
          prevTargetZ: smoothState.targetZ,
          lagMs: matchStats.lastTickGapMs + matchStats.lastStaleMs,
          effectiveLindungT,
          tackleCooldownSec
        });
        if (!autoEnabled || mode === "radar") {
          statusEl.textContent = `Saran: ${decision.actionLabel}`;
          return;
        }

        statusEl.textContent = decision.actionLabel;
        if (state.fase === "main") {
          matchStats.roleCounts[decision.role] = (matchStats.roleCounts[decision.role] || 0) + 1;
        }

        if (decision.role === "idle") {
          if (kickState.active) kickState.active = false;
          smoothState.role = "idle";
          smoothState.moveX = 0;
          smoothState.moveZ = 0;
          smoothState.repositionActive = false;
          matchStats.prevJoyX = null;
          matchStats.prevJoyY = null;
          if (decision.role !== lastLogRole || now - lastLogAt > 500) {
            lastLogRole = decision.role;
            lastLogAt = now;
            pushDebugLog(decision.role, { sisa: state.sisa != null ? round1(state.sisa) : null });
          }
          sendCmd({ action: "release" });
          return;
        }

        const rawMoveLen = Math.hypot(decision.moveX, decision.moveZ);
        let smoothMoveX = decision.moveX;
        let smoothMoveZ = decision.moveZ;
        const canSmooth =
          !decision.kick &&
          rawMoveLen > 1e-4 &&
          Math.hypot(smoothState.moveX, smoothState.moveZ) > 1e-4 &&
          (smoothState.role === decision.role ||
            ((smoothState.role === "dribble" || smoothState.role === "juke") &&
              (decision.role === "dribble" || decision.role === "juke")));
        if (canSmooth) {
          const rUx = decision.moveX / rawMoveLen;
          const rUz = decision.moveZ / rawMoveLen;
          const pLen = Math.hypot(smoothState.moveX, smoothState.moveZ);
          const pUx = smoothState.moveX / pLen;
          const pUz = smoothState.moveZ / pLen;
          if (rUx * pUx + rUz * pUz > -0.25) {
            smoothMoveX = rUx * 0.7 + pUx * 0.3;
            smoothMoveZ = rUz * 0.7 + pUz * 0.3;
          }
        }
        smoothState.role = decision.role;
        smoothState.moveX = rawMoveLen > 1e-4 ? smoothMoveX : 0;
        smoothState.moveZ = rawMoveLen > 1e-4 ? smoothMoveZ : 0;
        smoothState.repositionActive = Boolean(decision.repositionActive);
        if (typeof decision.sideSign === "number") {
          smoothState.lastSideSign = decision.sideSign;
        }
        if (decision.role === "support") {
          smoothState.targetX = decision.targetX;
          smoothState.targetZ = decision.targetZ;
        } else {
          smoothState.targetX = null;
          smoothState.targetZ = null;
        }

        const joyMag = decision.kencang ? 1.0 : 0.91;
        const joy = worldDirToJoystick(smoothMoveX, smoothMoveZ, state.arahLayar, joyMag);

        if (state.fase === "main" && !kickState.active && !decision.kick && Math.hypot(joy.jx, joy.jy) > 0.2) {
          if (matchStats.prevJoyX !== null && matchStats.prevJoyY !== null) {
            const pMag = Math.hypot(matchStats.prevJoyX, matchStats.prevJoyY);
            const cMag = Math.hypot(joy.jx, joy.jy);
            if (pMag > 0.2 && cMag > 0.2) {
              const dot = (matchStats.prevJoyX * joy.jx + matchStats.prevJoyY * joy.jy) / (pMag * cMag);
              if (dot < -0.15) matchStats.jitterFlips++;
            }
          }
          matchStats.prevJoyX = joy.jx;
          matchStats.prevJoyY = joy.jy;
        }

        if (
          decision.role !== lastLogRole ||
          now - lastLogAt > 250 ||
          (decision.kick && !kickState.active && now >= kickState.cooldownUntil)
        ) {
          lastLogRole = decision.role;
          lastLogAt = now;
          pushDebugLog(decision.role, {
            sisa: state.sisa != null ? round1(state.sisa) : null,
            tickMs: matchStats.lastTickGapMs,
            staleMs: matchStats.lastStaleMs,
            kencang: Boolean(decision.kencang),
            kick: decision.kick,
            chargeMs: decision.chargeMs || 0,
            shotType: decision.shotType || null,
            distToGoal: decision.distToGoal ?? null,
            me: me
              ? {
                  x: round2(me.x),
                  z: round2(me.z),
                  vx: round2(me.vx),
                  vz: round2(me.vz),
                  speed: round2(Math.hypot(me.vx || 0, me.vz || 0)),
                  stam: Math.round((me.stamina ?? 1) * 100),
                  huyungT: round2(me.huyungT),
                  jedaRebut: round2(me.jedaRebut)
                }
              : null,
            bola: state.bola
              ? {
                  x: round2(state.bola.x),
                  z: round2(state.bola.z),
                  vx: round2(state.bola.vx),
                  vz: round2(state.bola.vz),
                  pemilik: state.bola.pemilik,
                  lindungT: round2(state.bola.lindungT)
                }
              : null,
            target: { x: round2(decision.targetX), z: round2(decision.targetZ) },
            joy: { jx: joy.jx, jy: joy.jy }
          });
        }

        // Kelola fase tahan & lepas tendangan/operan (kunci arah bidikan selama charge)
        if (kickState.active) {
          if (kickState.role === "shoot" && state.bola && typeof kickState.targetX === "number") {
            const liveAim = computeCornerAimDir(
              state.bola.x,
              state.bola.z,
              kickState.targetX,
              kickState.targetZ,
              kickState.aimOffsetDeg ?? 7
            );
            const liveJoy = worldDirToJoystick(liveAim.dx, liveAim.dz, state.arahLayar, 0.91);
            kickState.jx = liveJoy.jx;
            kickState.jy = liveJoy.jy;
          }
          if (now >= kickState.releaseAt) {
            const wasTackle = kickState.role === "tackle";
            const releaseKind = kickState.kind;
            kickState.active = false;
            kickState.cooldownUntil = now + (wasTackle ? 950 : 180);
            sendCmd({ action: "input", jx: kickState.jx, jy: kickState.jy, kencang: false, tendang: false, jenis: releaseKind });
          } else {
            sendCmd({ action: "input", jx: kickState.jx, jy: kickState.jy, kencang: false, tendang: true, jenis: kickState.kind });
          }
          return;
        }

        if (decision.kick && now >= kickState.cooldownUntil) {
          const nowMs = Date.now();
          if (decision.role === "shoot") {
            matchStats.shots++;
            matchStats.lastShotAt = nowMs;
            const d = decision.distToGoal || 0;
            matchStats.shotDistSum += d;
            matchStats.shotMinDist = matchStats.shotMinDist === null ? d : Math.min(matchStats.shotMinDist, d);
            matchStats.shotMaxDist = matchStats.shotMaxDist === null ? d : Math.max(matchStats.shotMaxDist, d);
            const st = decision.shotType || "Unknown";
            matchStats.shotTypes[st] = (matchStats.shotTypes[st] || 0) + 1;
            const oppGk = me ? (state.pemain || []).find((p) => p.tim !== me.tim && p.kiper) : null;
            matchStats.shotsDetail.push({
              sisa: state.sisa != null ? round1(state.sisa) : null,
              x: me ? round2(me.x) : null,
              z: me ? round2(me.z) : null,
              distToGoal: d,
              shotType: st,
              chargeMs: decision.chargeMs || 0,
              targetZ: round2(decision.targetZ),
              oppGkZ: oppGk ? round2(oppGk.z) : null,
              jx: joy.jx,
              jy: joy.jy,
              outcome: "pending",
              tickMs: matchStats.lastTickGapMs,
              staleMs: matchStats.lastStaleMs
            });
            if (matchStats.shotsDetail.length > 60) matchStats.shotsDetail.shift();
            matchStats.pendingShot = {
              list: "shotsDetail",
              index: matchStats.shotsDetail.length - 1,
              shooter: "me",
              firedAtMs: nowMs
            };
          } else if (decision.role === "pass") {
            matchStats.passes++;
          } else if (decision.role === "tackle") {
            matchStats.tackles++;
            matchStats.lastTackleAt = nowMs;
          }
          kickState.active = true;
          kickState.role = decision.role;
          kickState.kind = decision.kick;
          kickState.releaseAt = now + (decision.chargeMs || 140);
          kickState.targetX = decision.targetX;
          kickState.targetZ = decision.targetZ;
          kickState.aimOffsetDeg = decision.aimOffsetDeg ?? 22;
          kickState.jx = joy.jx;
          kickState.jy = joy.jy;
          sendCmd({ action: "input", jx: kickState.jx, jy: kickState.jy, kencang: false, tendang: true, jenis: decision.kick });
          return;
        }

        if (decision.role === "juke" && matchStats.totalTicks % 15 === 0) {
          matchStats.jukes++;
        }

        sendCmd({
          action: "input",
          jx: joy.jx,
          jy: joy.jy,
          kencang: Boolean(decision.kencang),
          tendang: false,
          jenis: null
        });
      });
    })();
  }
  }

  return { startRuntime };
})();


/** Jalankan runtime browser fitur ini (dipanggil entrypoint content script). */
export function start() {
  api.startRuntime();
}

export default api;
