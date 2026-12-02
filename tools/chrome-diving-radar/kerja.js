// KampungSebelah - Auto-Kerja Kantor & Kerja Malam Content Script (v1.0.0)
// Otomatisasi mode kerja di browser Chrome (same-origin dengan header browser asli):
// - Kantor (/api/kantor): detak, urusan (sapa/proses/label/cocok/hitung/serah/oper),
//   kejadian kantor, kegiatan bersama, dan absen sesi kerja.
// - Kerja Malam (/api/kerja-malam): nyalakan lampu jalan mati & selesaikan bersih-bersih siap.
// - Proteksi 428 Verifikasi Manusia: otomatis jeda & minta user selesaikan verifikasi di game.

(function (root, factory) {
  const exportsObj = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = exportsObj;
  }
  if (root) {
    root.__KS_KERJA_ENGINE__ = exportsObj;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function () {
  console.log("[AutoKerja] Content script v1.0.0 loaded");

  const MIN_STEP_MS = 1200;
  const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
  const EXCLUDED_PATHS = ["/mancing", "/diving", "/berburu", "/airsoft"];

  // ==========================================
  // 1. PURE ENGINE FUNCTIONS (TESTABLE)
  // ==========================================

  function isKerjaPage(pathname = "") {
    const p = String(pathname || "/").toLowerCase();
    return !EXCLUDED_PATHS.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
  }

  /**
   * Unsigned 32-bit FNV-1a hash matching KampungSebelah client module 860242.
   */
  function fnv1a32(text) {
    let value = 0x811c9dc5;
    const str = String(text ?? "");
    for (let i = 0; i < str.length; i++) {
      value ^= str.charCodeAt(i);
      value = Math.imul(value, 0x01000193);
    }
    return value >>> 0;
  }

  /**
   * Resolve deterministic choice indices for each step of a /api/kantor urusan.
   */
  function solveUrusanAnswers(urusan) {
    if (!urusan || typeof urusan !== "object") return [];
    const uid = String(urusan.id ?? "");
    const steps = Array.isArray(urusan.langkah) ? urusan.langkah : [];
    return steps.map((step, stepIdx) => {
      if (!step || typeof step !== "object") return null;
      const choices = step.pilihan;
      const target = step.kunci;
      if (Array.isArray(choices) && target !== null && target !== undefined) {
        const targetNum = Number(target) >>> 0;
        for (let idx = 0; idx < choices.length; idx++) {
          if (fnv1a32(`${uid}:${stepIdx}:${idx}`) === targetNum) {
            return idx;
          }
        }
        return 0;
      }
      return null;
    });
  }

  /**
   * Compute required wait duration in ms before submitting urusan-selesai.
   * Matches client module 860242 E(langkah) + 500ms safety buffer (server expects +400ms).
   */
  function computeUrusanWaitMs(urusan, nowMs = Date.now()) {
    if (!urusan || typeof urusan !== "object") return 0;
    const steps = Array.isArray(urusan.langkah) ? urusan.langkah : [];
    let totalMs = 0;
    for (const step of steps) {
      if (!step || typeof step !== "object") continue;
      if (step.aksi === "proses") {
        const detik = Number(step.detik);
        totalMs += (Number.isFinite(detik) && detik > 0 ? detik : 2) * 800;
      }
      totalMs += MIN_STEP_MS;
    }
    const requiredMs = totalMs + 500;
    if (typeof urusan.mulai === "string" && urusan.mulai) {
      const startedMs = Date.parse(urusan.mulai);
      if (Number.isFinite(startedMs)) {
        const elapsedMs = Math.max(0, nowMs - startedMs);
        return Math.max(0, Math.min(requiredMs - elapsedMs, 20000));
      }
    }
    return Math.max(0, Math.min(requiredMs, 20000));
  }

  function parseHhmm(raw) {
    if (typeof raw !== "string" || !raw.includes(":")) return null;
    const parts = raw.trim().split(":");
    if (parts.length < 2) return null;
    const h = Number.parseInt(parts[0], 10);
    const m = Number.parseInt(parts[1], 10);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return null;
    }
    return { hour: h, minute: m, totalMinutes: h * 60 + m };
  }

  function getWibParts(serverNowRaw, fallbackMs = Date.now()) {
    const parsed = typeof serverNowRaw === "string" ? Date.parse(serverNowRaw) : Number(serverNowRaw);
    const baseMs = Number.isFinite(parsed) ? parsed : fallbackMs;
    const d = new Date(baseMs + WIB_OFFSET_MS);
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    const second = d.getUTCSeconds();
    const pad = (n) => String(n).padStart(2, "0");
    return {
      baseMs,
      dateIso: `${year}-${pad(month)}-${pad(day)}`,
      hour,
      minute,
      second,
      totalMinutes: hour * 60 + minute,
      secondsOfDay: hour * 3600 + minute * 60 + second
    };
  }

  /**
   * Compute seconds until next office opening time in WIB based on `jam`.
   */
  function computeSecondsUntilNextOpen(jam, serverNowRaw, options = {}) {
    const forceTomorrow = Boolean(options.forceTomorrow);
    const libur = Boolean(options.libur);
    const wib = getWibParts(serverNowRaw, options.nowMs ?? Date.now());
    const openHm = parseHhmm(jam?.from);
    const closeHm = parseHhmm(jam?.to);

    if (!openHm) {
      if (forceTomorrow || libur) {
        const secsToMidnight = 86400 - wib.secondsOfDay + 5;
        return Math.max(60, secsToMidnight);
      }
      return null;
    }

    const openSec = openHm.totalMinutes * 60;
    const closeSec = closeHm ? closeHm.totalMinutes * 60 : null;
    const nowSec = wib.secondsOfDay;

    if (forceTomorrow || libur) {
      return Math.max(60, 86400 - nowSec + openSec);
    }

    if (closeSec !== null && openSec < closeSec) {
      if (nowSec < openSec) {
        return Math.max(10, openSec - nowSec);
      }
      const istFrom = parseHhmm(jam?.istirahat?.from);
      const istTo = parseHhmm(jam?.istirahat?.to);
      if (istFrom && istTo) {
        const istStart = istFrom.totalMinutes * 60;
        const istEnd = istTo.totalMinutes * 60;
        if (nowSec >= istStart && nowSec < istEnd) {
          return Math.max(10, istEnd - nowSec);
        }
      }
      if (nowSec >= closeSec) {
        return Math.max(60, 86400 - nowSec + openSec);
      }
      return null;
    }

    if (closeSec !== null && openSec > closeSec) {
      if (nowSec >= closeSec && nowSec < openSec) {
        return Math.max(10, openSec - nowSec);
      }
      return null;
    }

    return null;
  }

  function getCurrentSesiEntry(sesi) {
    if (!sesi || typeof sesi !== "object") return null;
    if (sesi.ke === null || sesi.ke === undefined) return null;
    const jadwal = Array.isArray(sesi.jadwal) ? sesi.jadwal : [];
    return jadwal.find((entry) => entry && entry.ke === sesi.ke) || null;
  }

  function summarizeSesi(sesi) {
    if (!sesi || typeof sesi !== "object") {
      return {
        enabled: false,
        ke: null,
        jumlah: 0,
        urusanReq: 0,
        absenEnabled: false,
        absenSetelah: null,
        absenDone: 0,
        beresCount: 0,
        current: null,
        allDone: true
      };
    }
    const jadwal = Array.isArray(sesi.jadwal) ? sesi.jadwal.filter((e) => e && typeof e === "object") : [];
    const jumlah = Math.max(1, Number(sesi.jumlah) || jadwal.length || 6);
    const absenDone = Math.min(jumlah, jadwal.filter((e) => Boolean(e.absen)).length);
    const rawBeres = sesi.beres !== null && sesi.beres !== undefined
      ? Number(sesi.beres)
      : jadwal.filter((e) => Boolean(e.beres)).length;
    const beresCount = Math.min(jumlah, Number.isFinite(rawBeres) ? rawBeres : 0);
    const absenEnabled = Boolean(sesi.absen);
    const allDone = beresCount >= jumlah && (!absenEnabled || absenDone >= jumlah);
    return {
      enabled: true,
      ke: sesi.ke ?? null,
      jumlah,
      urusanReq: Math.max(1, Number(sesi.urusan) || 3),
      absenEnabled,
      absenSetelah: sesi.absenSetelah ?? null,
      absenDone,
      beresCount,
      current: getCurrentSesiEntry(sesi),
      allDone
    };
  }

  function sesiNeedsAbsen(sesi, curSesi = null) {
    if (!sesi || typeof sesi !== "object" || !sesi.absen) return false;
    const entry = curSesi || getCurrentSesiEntry(sesi);
    if (!entry || typeof entry !== "object") return false;
    if (entry.baru || entry.absen || entry.beres) return false;
    const urusanReq = Math.max(1, Number(sesi.urusan) || 3);
    const absenSetelah = Math.min(Math.max(1, Number(sesi.absenSetelah) || 1), urusanReq);
    return (Number(entry.u) || 0) >= absenSetelah;
  }

  function isHumanVerificationError(status, message = "", body = null) {
    if (Number(status) === 428) return true;
    const code = String(body?.code || body?.error?.code || "").toLowerCase();
    if (code.includes("cek") || code.includes("captcha") || code.includes("turnstile")) return true;
    const msg = String(message || body?.message || body?.error || "").toLowerCase();
    return /\b(428|captcha|turnstile|verifikasi|cek manusia|pilih angka|ketuk angka)\b/i.test(msg);
  }

  /**
   * Summarize kantor status and plan the next automated action cleanly.
   */
  function planNextKantorAction(kantor, options = {}) {
    if (!kantor || typeof kantor !== "object") {
      return { type: "no_job", reason: "Kamu belum punya pekerjaan kantor." };
    }

    const jam = kantor.jam && typeof kantor.jam === "object" ? kantor.jam : null;
    const serverNow = kantor.sekarang;
    const nowMs = options.nowMs ?? Date.now();

    if (kantor.libur || !kantor.buka) {
      const isLibur = Boolean(kantor.libur);
      const waitSec = computeSecondsUntilNextOpen(jam, serverNow, { libur: isLibur, nowMs }) ?? 300;
      return {
        type: "closed",
        libur: isLibur,
        reason: kantor.alasan || (isLibur ? "Hari libur kantor" : "Kantor sedang tutup"),
        waitSec
      };
    }

    const kerja = kantor.kerja && typeof kantor.kerja === "object" ? kantor.kerja : {};
    const paket = kantor.paket && typeof kantor.paket === "object" ? kantor.paket : {};
    const sesiInfo = summarizeSesi(kantor.sesi);
    const perHari = Math.max(0, Number(paket.perHari) || 3);
    const perPaket = Math.max(1, Number(paket.perPaket) || 5);
    const rawLunas = Math.max(0, Number(paket.lunas) || 0);
    const serverTarget = Math.max(1, Number(kerja.target) || 30);
    const parsedCustom = Number.parseInt(options.customTargetPoin, 10);
    const customTarget = Number.isInteger(parsedCustom) && parsedCustom >= 1 ? parsedCustom : null;
    const targetPoin = customTarget !== null ? customTarget : serverTarget;
    const rawPoin = Math.max(0, Number(kerja.poin) || 0);

    const paketDone = !paket.berbayar || rawLunas >= perHari;
    const poinDone = customTarget !== null
      ? rawPoin >= customTarget
      : (kerja.status === "tercapai" || rawPoin >= serverTarget);
    const sesiDone = sesiInfo.allDone;
    const allDone = paketDone && poinDone && sesiDone;

    const summary = {
      facility: kantor.nama || "Kantor",
      profession: kantor.saya?.profesi || "",
      fase: kantor.fase || "",
      lunas: Math.min(rawLunas, perHari),
      perHari,
      menuju: paketDone ? 0 : Math.min(Math.max(0, Number(paket.menuju) || 0), perPaket),
      perPaket,
      poin: rawPoin,
      targetPoin,
      paketDone,
      poinDone,
      sesi: sesiInfo,
      allDone
    };

    const autoSesiAbsen = options.autoSesiAbsen !== false;
    const autoBersama = options.autoBersama !== false;
    const autoKejadian = options.autoKejadian !== false;
    const autoUrusan = options.autoUrusan !== false;
    const stopWhenDone = options.stopWhenDone !== false;

    // 1. Sesi absen priority
    if (autoSesiAbsen && sesiNeedsAbsen(kantor.sesi, sesiInfo.current)) {
      return {
        type: "sesi_absen",
        ke: sesiInfo.ke,
        summary
      };
    }

    // 2. All daily targets met
    if (allDone && stopWhenDone) {
      const waitSec = computeSecondsUntilNextOpen(jam, serverNow, { forceTomorrow: true, nowMs }) ?? 3600;
      return {
        type: "done_today",
        waitSec,
        summary
      };
    }

    // 3. Poin & paket done, current sesi done, waiting for next sesi slot
    if (
      stopWhenDone &&
      paketDone &&
      poinDone &&
      sesiInfo.enabled &&
      sesiInfo.current?.beres &&
      !sesiDone
    ) {
      return {
        type: "wait_next_sesi",
        ke: sesiInfo.ke,
        waitSec: 180,
        summary
      };
    }

    const nowMin = getWibParts(serverNow, nowMs).totalMinutes;

    // 4. Active group activity (bersama)
    if (autoBersama && Array.isArray(kantor.bersama)) {
      for (const item of kantor.bersama) {
        if (!item || typeof item !== "object" || item.ikut) continue;
        if (typeof item.dari === "number" && typeof item.sampai === "number" && nowMin >= item.dari && nowMin < item.sampai) {
          const baseDetik = Math.min(Math.max(1, Number(kantor.bersamaDetik) || 15), 16);
          return {
            type: "bersama",
            id: item.id,
            nama: item.nama || "Kegiatan bersama",
            waitMs: Math.round(baseDetik * 1000),
            summary
          };
        }
      }
    }

    // 5. Active office incident (kejadian)
    if (autoKejadian && Array.isArray(kantor.kejadian)) {
      for (const item of kantor.kejadian) {
        if (!item || typeof item !== "object" || item.oleh !== null && item.oleh !== undefined) continue;
        if (typeof item.dari === "number" && typeof item.sampai === "number" && nowMin >= item.dari && nowMin < item.sampai) {
          const baseDetik = Math.min(Math.max(1, Number(item.detik) || 3), 6);
          return {
            type: "kejadian",
            idx: item.idx,
            judul: item.judul || "Kejadian kantor",
            waitMs: Math.round(baseDetik * 1000),
            summary
          };
        }
      }
    }

    // 6. Active or new urusan
    if (autoUrusan) {
      if (kantor.urusan && typeof kantor.urusan === "object" && kantor.urusan.id) {
        return {
          type: "urusan_finish",
          urusan: kantor.urusan,
          answers: solveUrusanAnswers(kantor.urusan),
          waitMs: computeUrusanWaitMs(kantor.urusan, nowMs),
          summary
        };
      }
      return {
        type: "urusan_start",
        summary
      };
    }

    return {
      type: "idle",
      reason: "Semua aksi kerja dinonaktifkan.",
      summary
    };
  }

  /**
   * Plan next action for /api/kerja-malam (night shift lamps & ready cleaning chore).
   */
  function planNextKerjaMalamAction(status, nowMs = Date.now()) {
    if (!status || typeof status !== "object") {
      return { type: "none", reason: "Status kerja malam tidak tersedia." };
    }
    const bersihku = status.bersihku;
    if (bersihku && typeof bersihku === "object" && bersihku.selesaiAt) {
      const doneMs = Date.parse(bersihku.selesaiAt);
      if (Number.isFinite(doneMs)) {
        if (doneMs <= nowMs) {
          return { type: "bersih_selesai", plotId: bersihku.plotId || null, tangkap: 5 };
        }
        return {
          type: "wait_bersih",
          waitMs: Math.max(2000, Math.min(doneMs - nowMs, 60000))
        };
      }
    }
    if (status.enabled && status.buka && Array.isArray(status.lampuMati) && status.lampuMati.length > 0) {
      return { type: "lampu", key: status.lampuMati[0], remaining: status.lampuMati.length };
    }
    return { type: "none", reason: "Tidak ada tugas kerja malam aktif." };
  }

  function formatDurationShort(totalSeconds) {
    const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (sec < 60) return `${sec} dtk`;
    const mins = Math.floor(sec / 60);
    if (mins < 60) return `${mins} mnt`;
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hours}j ${remMins}m` : `${hours}j`;
  }

  /**
   * Parse 0-based step index from kantor card text like "Tinjau berkas · langkah 3/4".
   */
  function parseKantorStepIndex(cardText) {
    const match = String(cardText || "").match(/langkah\s+(\d+)\s*\/\s*(\d+)/i);
    if (!match) return null;
    const stepOneBased = Number.parseInt(match[1], 10);
    if (!Number.isInteger(stepOneBased) || stepOneBased < 1) return null;
    return stepOneBased - 1;
  }

  /**
   * Resolve exact 0-based choice index for [data-testid="kantor-pilih"] buttons using live urusan kunci.
   * Returns null if liveUrusan doesn't match (caller should sync via detak before clicking — never guess).
   */
  function resolveUiChoiceIndex(liveUrusan, stepIdxHint, buttonLabels = []) {
    if (!liveUrusan || typeof liveUrusan !== "object" || !Array.isArray(liveUrusan.langkah)) {
      return null;
    }
    const labels = Array.isArray(buttonLabels) ? buttonLabels.map((s) => String(s ?? "").trim()) : [];
    const answers = solveUrusanAnswers(liveUrusan);
    const langkah = liveUrusan.langkah;

    const matchesLabels = (step) => {
      if (!step || !Array.isArray(step.pilihan)) return false;
      if (labels.length === 0) return true;
      if (step.pilihan.length !== labels.length) return false;
      return step.pilihan.every((opt, i) => String(opt ?? "").trim() === labels[i]);
    };

    if (
      Number.isInteger(stepIdxHint) &&
      stepIdxHint >= 0 &&
      stepIdxHint < langkah.length &&
      matchesLabels(langkah[stepIdxHint]) &&
      typeof answers[stepIdxHint] === "number"
    ) {
      return answers[stepIdxHint];
    }

    if (labels.length > 0) {
      for (let i = 0; i < langkah.length; i++) {
        if (matchesLabels(langkah[i]) && typeof answers[i] === "number") {
          return answers[i];
        }
      }
    }

    return null;
  }

  /**
   * Compute human-like randomized delay (ms) before clicking a 3D Kantor UI button.
   * Uses a two-sample (triangular-ish) distribution + occasional natural thinking pause.
   */
  const UI_CLICK_DELAY_RANGES = {
    dismiss_tutorial: [900, 1600],
    click_kesana: [850, 1800],
    click_bersama: [1000, 2100],
    click_kejadian: [1000, 2100],
    click_aksi: [1100, 2300],
    click_tangani: [1100, 2200],
    click_pilih: [1600, 3200],
    click_absen: [1300, 2600],
    click_layani: [1500, 3400]
  };

  function computeUiClickDelayMs(actionType, rng = Math.random) {
    const [minMs, maxMs] = UI_CLICK_DELAY_RANGES[actionType] || [1000, 2000];
    // Average of two uniforms feels more organic (clustered toward middle with smooth tails)
    const u = ((Number(rng()) || 0) + (Number(rng()) || 0)) / 2;
    const clampedU = Math.max(0, Math.min(1, u));
    let delay = Math.round(minMs + clampedU * (maxMs - minMs));
    // Occasional (~15%) slightly longer human "reading/hesitation" pause
    const pauseRoll = Number(rng()) || 0;
    if (pauseRoll < 0.15) {
      delay += Math.round(600 + (Number(rng()) || 0) * 900);
    }
    return delay;
  }

  /**
   * Pure decision function for 3D Kantor UI mode ([data-testid="kantor"]).
   * Drives the game's real buttons so the 3D character visibly walks around the office.
   */
  function decideKantorUiAction(ui, liveUrusan = null, config = {}, lastKantor = null) {
    if (!ui || !ui.kantorOpen) {
      return { type: "not_open" };
    }
    if (ui.hasTutorial) {
      return { type: "dismiss_tutorial" };
    }
    if (ui.hasProgressBar || ui.isSaving) {
      return { type: "wait_busy", label: ui.progressText || "Memproses..." };
    }

    const autoSesiAbsen = config.autoSesiAbsen !== false;
    const autoKejadian = config.autoKejadian !== false;
    const autoBersama = config.autoBersama !== false;
    const autoUrusan = config.autoUrusan !== false;
    const stopWhenDone = config.stopWhenDone !== false;

    if (autoSesiAbsen && ui.hasAbsenBtn) {
      return { type: "click_absen" };
    }

    // Check daily completion only when not mid-urusan / mid-kejadian
    const inActiveTask = Boolean(ui.hasTanganiBtn || ui.hasKesanaBtn || ui.hasAksiBtn || (ui.pilihLabels && ui.pilihLabels.length > 0));
    if (!inActiveTask && lastKantor && stopWhenDone) {
      const apiPlan = planNextKantorAction(lastKantor, config);
      if (apiPlan.type === "done_today") {
        return { type: "done_today", waitSec: apiPlan.waitSec, summary: apiPlan.summary };
      }
      if (apiPlan.type === "wait_next_sesi") {
        return { type: "wait_next_sesi", ke: apiPlan.ke, waitSec: apiPlan.waitSec, summary: apiPlan.summary };
      }
      if (apiPlan.type === "closed") {
        return { type: "closed", libur: apiPlan.libur, reason: apiPlan.reason, waitSec: apiPlan.waitSec };
      }
    }

    if (autoKejadian && ui.hasTanganiBtn && !ui.tanganiDisabled) {
      return { type: "click_tangani", label: ui.tanganiLabel || "Tangani kejadian" };
    }

    if (autoUrusan) {
      if (ui.hasKesanaBtn) {
        return {
          type: "click_kesana",
          stepKey: `${ui.stepIdx ?? "?"}:${ui.kesanaLabel || ""}`,
          label: ui.kesanaLabel || "Berjalan ke tujuan"
        };
      }
      if (ui.hasAksiBtn) {
        return {
          type: "click_aksi",
          stepKey: `${ui.stepIdx ?? "?"}:${ui.aksiLabel || ""}`,
          label: ui.aksiLabel || "Lakukan aksi"
        };
      }
      if (Array.isArray(ui.pilihLabels) && ui.pilihLabels.length > 0) {
        const choiceIdx = resolveUiChoiceIndex(liveUrusan, ui.stepIdx, ui.pilihLabels);
        if (choiceIdx === null) {
          return { type: "sync_urusan" };
        }
        return {
          type: "click_pilih",
          choiceIdx,
          choiceLabel: ui.pilihLabels[choiceIdx] || `#${choiceIdx + 1}`,
          stepKey: `${ui.stepIdx ?? "?"}:pilih:${choiceIdx}`
        };
      }
    }

    if (autoBersama && ui.hasBersamaBtn) {
      return {
        type: "click_bersama",
        stepKey: `bersama:${ui.bersamaLabel || ""}`,
        label: ui.bersamaLabel || "Kegiatan bersama"
      };
    }

    if (autoKejadian && ui.hasKejadianBtn) {
      return {
        type: "click_kejadian",
        stepKey: `kejadian:${ui.kejadianLabel || ""}`,
        label: ui.kejadianLabel || "Kejadian kantor"
      };
    }

    if (autoUrusan && ui.hasLayaniBtn && !ui.layaniDisabled) {
      return { type: "click_layani", label: ui.layaniLabel || "Layani urusan" };
    }

    return { type: "wait_idle", label: ui.layaniDisabled ? (ui.layaniLabel || "Menunggu jeda...") : "Menunggu UI kantor..." };
  }

  // ==========================================
  // 2. BROWSER RUNTIME & DRAGGABLE HUD
  // ==========================================

  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const STORAGE_KEY_SETTINGS = "ks_auto_kerja_settings_v1";
    const STORAGE_KEY_POS = "ks_auto_kerja_hud_pos";
    const STORAGE_KEY_VISIBLE = "ks_kerja_hud_visible";

    const DEFAULT_CONFIG = {
      walkInUi: true,
      autoUrusan: true,
      autoKejadian: true,
      autoBersama: true,
      autoSesiAbsen: true,
      stopWhenDone: true,
      autoWaitSchedule: true,
      customTargetPoin: ""
    };

    const kerjaConfig = { ...DEFAULT_CONFIG };
    let isRunning = false;
    let stopRequested = false;
    let pausedForVerify = false;
    let lastKantor = null;
    let liveUrusan = null;
    let lastMalam = null;
    let activeJobMode = "kantor"; // "kantor" | "malam" | "none"
    let currentStatusText = "Siap — klik Refresh atau Mulai Auto-Kerja";
    let currentStateBadge = "OFF";
    let sessionStats = { urusan: 0, poin: 0, paket: 0, koinMilli: 0, lampu: 0 };
    const logs = [];
    let hudAutoShown = false;

    // Listen to passive /api/kantor events from inject.js so 3D UI mode stays 100% synced
    window.addEventListener("ks_kantor_api_event", (e) => {
      const detail = e?.detail;
      if (!detail || typeof detail !== "object") return;
      const { action, status, ok, data } = detail;

      if (!ok && isHumanVerificationError(status, data?.message || data?.error || "", data)) {
        if (isRunning) pauseForHumanVerification(action || "Kantor");
        return;
      }

      if (!ok || !data || typeof data !== "object") return;

      if (action === "detak" && data.kantor) {
        lastKantor = data.kantor;
        activeJobMode = "kantor";
        if (data.kantor.urusan && data.kantor.urusan.id) {
          liveUrusan = data.kantor.urusan;
        } else if (!data.kantor.urusan) {
          liveUrusan = null;
        }
        updateHUDView();
      } else if (action === "urusan-mulai" && data.id) {
        liveUrusan = data;
      } else if (action === "urusan-selesai") {
        liveUrusan = null;
        if (isRunning && kerjaConfig.walkInUi && data.ok) {
          sessionStats.urusan += 1;
          const pts = Number(data.poin) || 0;
          sessionStats.poin += pts;
          if (data.paket && typeof data.paket === "object") {
            sessionStats.paket += 1;
            const rwd = Number(data.paket.rewardMilli) || 0;
            sessionStats.koinMilli += rwd;
            addLog(`💰 Paket tugas ke-${data.paket.nomor ?? "?"} lunas! (+${(rwd / 1000).toFixed(2)} koin)`);
          } else {
            addLog(`✅ Urusan beres (+${pts} poin)`);
          }
          if (data.sesi?.baru) {
            const bonus = Number(data.sesi.bonusMilli) || 0;
            const bonusTxt = bonus > 0 ? ` (+${(bonus / 1000).toFixed(2)} koin ditabung)` : "";
            addLog(`🏅 Sesi ${data.sesi.ke ?? "?"} beres!${bonusTxt}`);
          }
          updateHUDView();
        }
      } else if (action === "kejadian" && isRunning && kerjaConfig.walkInUi && data.ok) {
        const pts = Number(data.poin) || 0;
        sessionStats.poin += pts;
        addLog(`⚡ ${data.pesan || "Kejadian beres"} (+${pts} poin)`);
        updateHUDView();
      } else if (action === "bersama" && isRunning && kerjaConfig.walkInUi && data.ok) {
        const pts = Number(data.poin) || 0;
        sessionStats.poin += pts;
        addLog(`🤝 Kegiatan bersama selesai (+${pts} poin)`);
        updateHUDView();
      } else if (action === "sesi-absen" && isRunning && kerjaConfig.walkInUi && data.sesi) {
        addLog(`✅ Absen sesi ${data.sesi.ke ?? "?"} tercatat`);
        updateHUDView();
      }
    });

    function loadSettings() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY_SETTINGS);
        if (!raw) return;
        const saved = JSON.parse(raw);
        if (saved && typeof saved === "object") {
          Object.assign(kerjaConfig, DEFAULT_CONFIG, saved);
        }
      } catch { }
    }

    function saveSettings() {
      try {
        localStorage.setItem(STORAGE_KEY_SETTINGS, JSON.stringify(kerjaConfig));
      } catch { }
    }

    loadSettings();

    function escapeHtml(str) {
      return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    function jitterMs(minMs = 2000, maxMs = 4000) {
      const lo = Math.max(500, minMs);
      const hi = Math.max(lo, maxMs);
      return Math.round(lo + Math.random() * (hi - lo));
    }

    function makeUuid() {
      if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
      }
      return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
    }

    function addLog(msg) {
      const now = new Date();
      const ts = now.toTimeString().slice(0, 8);
      logs.unshift(`[${ts}] ${msg}`);
      if (logs.length > 35) logs.pop();
      renderLogs();
    }

    function renderLogs() {
      const el = document.getElementById("ks-kerja-logs");
      if (!el) return;
      el.innerHTML = logs
        .map((line) => `<div style="margin-bottom:2px;color:#cbd5e1;font-size:10.5px;word-break:break-word;">${escapeHtml(line)}</div>`)
        .join("");
    }

    async function sleepInterruptible(ms) {
      const end = Date.now() + Math.max(0, ms);
      while (Date.now() < end) {
        if (stopRequested) return false;
        await new Promise((r) => setTimeout(r, Math.min(250, Math.max(20, end - Date.now()))));
      }
      return !stopRequested;
    }

    async function apiJson(url, payload = null) {
      const opts = {
        method: payload === null ? "GET" : "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: payload === null ? {} : { "Content-Type": "application/json" }
      };
      if (payload !== null) {
        opts.body = JSON.stringify(payload);
      }
      const res = await fetch(url, opts);
      let data = null;
      try {
        data = await res.json();
      } catch { }
      const msg = data?.message || data?.error || (res.ok ? "" : `HTTP ${res.status}`);
      return { ok: res.ok, status: res.status, data, message: msg };
    }

    async function refreshStatus(silent = false) {
      try {
        const res = await apiJson("/api/kantor", { action: "detak" });
        if (res.ok && res.data?.kantor) {
          lastKantor = res.data.kantor;
          activeJobMode = "kantor";
          if (!isRunning && !pausedForVerify) {
            const plan = planNextKantorAction(lastKantor, kerjaConfig);
            if (plan.type === "closed") {
              currentStateBadge = plan.libur ? "LIBUR" : "TUTUP";
              currentStatusText = `${plan.reason} (buka ~${formatDurationShort(plan.waitSec)})`;
            } else if (plan.type === "done_today") {
              currentStateBadge = "SELESAI";
              currentStatusText = "Target kerja kantor hari ini sudah tercapai";
            } else {
              currentStateBadge = "SIAP";
              currentStatusText = `Siap bekerja di ${lastKantor.nama || "Kantor"}`;
            }
          }
          updateHUDView();
          return { mode: "kantor", data: lastKantor };
        }

        // Fallback check for Kerja Malam if not a kantor job
        const mRes = await apiJson("/api/kerja-malam");
        if (mRes.ok && mRes.data && (mRes.data.enabled || mRes.data.siang?.enabled || mRes.data.bersihku)) {
          lastMalam = mRes.data;
          lastKantor = null;
          activeJobMode = "malam";
          if (!isRunning) {
            currentStateBadge = "MALAM";
            const lamps = Array.isArray(mRes.data.lampuMati) ? mRes.data.lampuMati.length : 0;
            currentStatusText = mRes.data.buka
              ? `Kerja Malam buka · ${lamps} lampu mati`
              : "Kerja Malam belum buka";
          }
          updateHUDView();
          return { mode: "malam", data: lastMalam };
        }

        lastKantor = null;
        lastMalam = null;
        activeJobMode = "none";
        if (!silent) {
          currentStatusText = res.message || "Belum ada pekerjaan kantor / malam aktif.";
        }
        updateHUDView();
        return { mode: "none", data: null };
      } catch (err) {
        if (!silent) {
          currentStatusText = `Gagal cek status: ${err?.message || "Network error"}`;
          addLog(`⚠️ Gagal cek status kerja: ${err?.message || err}`);
        }
        updateHUDView();
        return { mode: "error", data: null };
      }
    }

    let isAutoHandlingVerify = false;

    function pauseForHumanVerification(contextLabel) {
      pausedForVerify = true;
      stopRequested = true;
      currentStateBadge = "VERIFIKASI";
      currentStatusText = `⏸️ ${contextLabel}: selesaikan verifikasi manusia di game, lalu klik Mulai lagi.`;
      addLog(`⏸️ Perlu verifikasi manusia (428) saat ${contextLabel}. Auto-Kerja dijeda — silakan selesaikan di game.`);
      updateHUDView();

      // setTimeout(() => {
      //   document.querySelector('[data-testid="cek-manusia-kirim"]')?.click();
      // }, jitterMs(600, 1500));

      if (isAutoHandlingVerify) return;
      isAutoHandlingVerify = true;

      (async () => {
        try {
          // 1. Poll every 250ms (up to 10s) until the button shows up
          let btn = null;
          const deadline = Date.now() + 10000;
          while (Date.now() < deadline) {
            btn = document.querySelector('[data-testid="cek-manusia-kirim"]');
            if (btn && !btn.disabled) break;
            await new Promise((r) => setTimeout(r, 250));
          }

          if (!btn || btn.disabled) {
            currentStatusText = `⏸️ Tombol tidak muncul. Selesaikan manual lalu klik Mulai.`;
            updateHUDView();
            return;
          }

          // 2. Small delay, then click the button
          await new Promise((r) => setTimeout(r, jitterMs(500, 1000)));
          btn.click();
          addLog("✅ Tombol verifikasi diklik, melanjutkan Auto-Kerja...");

          // 3. Make sure the old runKerjaLoop() has finished exiting (isRunning === false)
          const exitDeadline = Date.now() + 5000;
          while (isRunning && Date.now() < exitDeadline) {
            await new Promise((r) => setTimeout(r, 150));
          }
          await new Promise((r) => setTimeout(r, jitterMs(1200, 2000)));

          // 4. Resume
          pausedForVerify = false;
          runKerjaLoop();
        } finally {
          isAutoHandlingVerify = false;
        }
      })();
    }

    async function handleSesiAbsen(keHint) {
      currentStatusText = `✍️ Mencatat absen sesi ${keHint ?? ""}...`;
      updateHUDView();
      if (!(await sleepInterruptible(jitterMs(1200, 2400)))) return false;

      const res = await apiJson("/api/kantor", { action: "sesi-absen" });
      if (!res.ok) {
        if (isHumanVerificationError(res.status, res.message, res.data)) {
          pauseForHumanVerification("Absen Sesi");
          return false;
        }
        addLog(`⚠️ Absen sesi gagal: ${res.message}`);
        return false;
      }

      const sesiOut = res.data?.sesi;
      if (sesiOut?.baru) {
        const bonus = Number(sesiOut.bonusMilli) || 0;
        const bonusTxt = bonus > 0 ? ` (+${(bonus / 1000).toFixed(2)} koin ditabung)` : "";
        addLog(`✅ Sesi ${sesiOut.ke ?? keHint ?? "?"} beres! (${sesiOut.jumlahBeres ?? "?"} sesi)${bonusTxt}`);
      } else {
        addLog(`✅ Absen sesi ${sesiOut?.ke ?? keHint ?? "?"} tercatat`);
      }
      return true;
    }

    function readKantorUiDom() {
      const root = document.querySelector('[data-testid="kantor"]');
      if (!root) return { kantorOpen: false };
      const kartu = root.querySelector('[data-testid="kantor-kartu"]');
      const cardText = kartu ? (kartu.textContent || "") : "";
      const btnTutorial = root.querySelector('[data-testid="kantor-tutorial-lewati"]');
      const btnAbsen = root.querySelector('[data-testid="kantor-absen"]');
      const btnTangani = root.querySelector('[data-testid="kantor-tangani"]');
      const btnKesana = root.querySelector('[data-testid="kantor-kesana"]');
      const btnAksi = root.querySelector('[data-testid="kantor-aksi"]');
      const pilihBtns = Array.from(root.querySelectorAll('[data-testid="kantor-pilih"]'));
      const btnBersama = root.querySelector('[data-testid="kantor-bersama"]');
      const btnKejadian = root.querySelector('[data-testid="kantor-kejadian"]');
      const btnLayani = root.querySelector('[data-testid="kantor-layani"]');
      const progressEl = kartu ? kartu.querySelector('[role="progressbar"]') : null;

      return {
        kantorOpen: true,
        hasTutorial: Boolean(btnTutorial),
        hasProgressBar: Boolean(progressEl),
        progressText: progressEl ? (kartu?.querySelector("p")?.textContent || "").trim() : "",
        isSaving: /Menyimpan/i.test(cardText),
        stepIdx: parseKantorStepIndex(cardText),
        hasAbsenBtn: Boolean(btnAbsen && !btnAbsen.disabled),
        hasTanganiBtn: Boolean(btnTangani),
        tanganiDisabled: Boolean(btnTangani?.disabled),
        tanganiLabel: (btnTangani?.textContent || "").trim(),
        hasKesanaBtn: Boolean(btnKesana && !btnKesana.disabled),
        kesanaLabel: (btnKesana?.textContent || "").trim(),
        hasAksiBtn: Boolean(btnAksi && !btnAksi.disabled),
        aksiLabel: (btnAksi?.textContent || "").trim(),
        pilihLabels: pilihBtns.map((b) => (b.textContent || "").trim()),
        hasBersamaBtn: Boolean(btnBersama && !btnBersama.disabled),
        bersamaLabel: (btnBersama?.textContent || "").trim(),
        hasKejadianBtn: Boolean(btnKejadian && !btnKejadian.disabled),
        kejadianLabel: (btnKejadian?.textContent || "").trim(),
        hasLayaniBtn: Boolean(btnLayani),
        layaniDisabled: Boolean(btnLayani?.disabled),
        layaniLabel: (btnLayani?.textContent || "").trim(),
        els: {
          btnTutorial,
          btnAbsen,
          btnTangani,
          btnKesana,
          btnAksi,
          pilihBtns,
          btnBersama,
          btnKejadian,
          btnLayani
        }
      };
    }

    async function runKantor3dUiLoop() {
      let lastWalkKey = "";
      let lastWalkClickAt = 0;
      let lastSyncAt = 0;

      while (!stopRequested && kerjaConfig.walkInUi) {
        if (pausedForVerify) break;
        const ui = readKantorUiDom();
        if (!ui.kantorOpen) {
          addLog("🏢 Ruang kantor tertutup — kembali ke pengecekan status.");
          return "closed_ui";
        }

        const dec = decideKantorUiAction(ui, liveUrusan, kerjaConfig, lastKantor);
        const now = Date.now();

        if (dec.type === "dismiss_tutorial") {
          const waitMs = computeUiClickDelayMs("dismiss_tutorial");
          if (!(await sleepInterruptible(waitMs))) break;
          readKantorUiDom().els?.btnTutorial?.click();
          await sleepInterruptible(jitterMs(600, 1100));
          continue;
        }

        if (dec.type === "wait_busy") {
          currentStateBadge = "RUNNING";
          currentStatusText = `⏳ ${dec.label || "Sedang memproses..."}`;
          updateHUDView();
          await sleepInterruptible(jitterMs(380, 620));
          continue;
        }

        if (dec.type === "done_today") {
          currentStateBadge = "SELESAI";
          currentStatusText = "🎉 Target kerja hari ini tercapai!";
          addLog("🎉 Target kerja kantor hari ini tercapai (paket, poin & sesi beres).");
          updateHUDView();
          if (!kerjaConfig.autoWaitSchedule) return "stop";
          const waitMs = Math.min(dec.waitSec * 1000, 10 * 60 * 1000);
          currentStatusText = `🎉 Selesai hari ini · cek ulang dalam ${formatDurationShort(waitMs / 1000)}`;
          updateHUDView();
          await sleepInterruptible(waitMs);
          await refreshStatus(true);
          continue;
        }

        if (dec.type === "wait_next_sesi") {
          currentStateBadge = "TUNGGU SESI";
          currentStatusText = `⏳ Sesi ${dec.ke ?? "?"} beres · menunggu sesi berikutnya...`;
          updateHUDView();
          if (!kerjaConfig.autoWaitSchedule) {
            addLog(`⏹ Sesi ${dec.ke ?? "?"} beres. Berhenti sesuai pengaturan.`);
            return "stop";
          }
          await sleepInterruptible(jitterMs(45000, 75000));
          await refreshStatus(true);
          continue;
        }

        if (dec.type === "closed") {
          currentStateBadge = dec.libur ? "LIBUR" : "TUTUP";
          currentStatusText = `🕒 ${dec.reason} (buka ~${formatDurationShort(dec.waitSec)})`;
          updateHUDView();
          if (!kerjaConfig.autoWaitSchedule) return "stop";
          await sleepInterruptible(Math.min(Math.max(30000, dec.waitSec * 1000), 5 * 60 * 1000));
          await refreshStatus(true);
          continue;
        }

        if (dec.type === "click_absen") {
          const delayMs = computeUiClickDelayMs("click_absen");
          currentStateBadge = "RUNNING";
          currentStatusText = `✍️ Absen Sesi (${(delayMs / 1000).toFixed(1)} dtk)...`;
          updateHUDView();
          if (!(await sleepInterruptible(delayMs))) break;
          readKantorUiDom().els?.btnAbsen?.click();
          await sleepInterruptible(jitterMs(1600, 2600));
          continue;
        }

        if (dec.type === "click_tangani") {
          const delayMs = computeUiClickDelayMs("click_tangani");
          currentStateBadge = "RUNNING";
          currentStatusText = `⚡ ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
          updateHUDView();
          if (!(await sleepInterruptible(delayMs))) break;
          readKantorUiDom().els?.btnTangani?.click();
          await sleepInterruptible(jitterMs(1100, 1700));
          continue;
        }

        if (dec.type === "click_kesana" || dec.type === "click_bersama" || dec.type === "click_kejadian") {
          const cooldown = dec.type === "click_kesana" ? 3600 : 4800;
          if (dec.stepKey !== lastWalkKey || now - lastWalkClickAt >= cooldown) {
            const delayMs = computeUiClickDelayMs(dec.type);
            lastWalkKey = dec.stepKey;
            lastWalkClickAt = now + delayMs;
            currentStateBadge = "RUNNING";
            currentStatusText = `🚶 ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
            updateHUDView();
            if (!(await sleepInterruptible(delayMs))) break;
            const freshUi = readKantorUiDom();
            const targetBtn = dec.type === "click_kesana"
              ? freshUi.els?.btnKesana
              : dec.type === "click_bersama"
                ? freshUi.els?.btnBersama
                : freshUi.els?.btnKejadian;
            targetBtn?.click();
            lastWalkClickAt = Date.now();
          }
          await sleepInterruptible(jitterMs(450, 750));
          continue;
        }

        if (dec.type === "click_aksi") {
          const delayMs = computeUiClickDelayMs("click_aksi");
          lastWalkKey = "";
          currentStateBadge = "RUNNING";
          currentStatusText = `🖐️ ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
          updateHUDView();
          if (!(await sleepInterruptible(delayMs))) break;
          readKantorUiDom().els?.btnAksi?.click();
          await sleepInterruptible(jitterMs(900, 1500));
          continue;
        }

        if (dec.type === "sync_urusan") {
          if (now - lastSyncAt >= 2500) {
            lastSyncAt = now;
            currentStatusText = "🔄 Menyinkronkan kunci jawaban urusan...";
            updateHUDView();
            const res = await apiJson("/api/kantor", { action: "detak" });
            if (res.ok && res.data?.kantor) {
              lastKantor = res.data.kantor;
              if (res.data.kantor.urusan?.id) liveUrusan = res.data.kantor.urusan;
            }
          }
          await sleepInterruptible(jitterMs(450, 750));
          continue;
        }

        if (dec.type === "click_pilih") {
          const delayMs = computeUiClickDelayMs("click_pilih");
          lastWalkKey = "";
          currentStateBadge = "RUNNING";
          currentStatusText = `🤔 Memilih "${dec.choiceLabel}" (${(delayMs / 1000).toFixed(1)} dtk)...`;
          updateHUDView();
          if (!(await sleepInterruptible(delayMs))) break;
          const fresh = readKantorUiDom();
          fresh.els?.pilihBtns?.[dec.choiceIdx]?.click();
          await sleepInterruptible(jitterMs(1000, 1700));
          continue;
        }

        if (dec.type === "click_layani") {
          const delayMs = computeUiClickDelayMs("click_layani");
          lastWalkKey = "";
          currentStateBadge = "RUNNING";
          currentStatusText = `📋 ${dec.label} (${(delayMs / 1000).toFixed(1)} dtk)...`;
          updateHUDView();
          if (!(await sleepInterruptible(delayMs))) break;
          readKantorUiDom().els?.btnLayani?.click();
          await sleepInterruptible(jitterMs(1100, 1800));
          continue;
        }

        currentStatusText = `⏳ ${dec.label}`;
        updateHUDView();
        await sleepInterruptible(jitterMs(550, 850));
      }
      return "done";
    }

    async function runKerjaLoop() {
      if (isRunning) return;
      isRunning = true;
      stopRequested = false;
      pausedForVerify = false;
      currentStateBadge = "RUNNING";
      currentStatusText = "Memeriksa status kantor...";
      updateHUDView();

      try {
        while (!stopRequested) {
          const check = await refreshStatus(true);
          if (stopRequested) break;

          if (check.mode === "kantor" && lastKantor) {
            if (lastKantor.urusan?.id) liveUrusan = lastKantor.urusan;

            // Mode 3D Jalan (UI): buka ruang kantor & klik tombol game asli agar karakter berjalan 3D!
            if (kerjaConfig.walkInUi) {
              const prePlan = planNextKantorAction(lastKantor, kerjaConfig);
              if (prePlan.type !== "closed") {
                if (!document.querySelector('[data-testid="kantor"]')) {
                  currentStatusText = "🏢 Membuka ruang Kantor 3D...";
                  updateHUDView();
                  window.dispatchEvent(new Event("ks:kantor-buka"));
                  for (let waitTries = 0; waitTries < 12 && !stopRequested; waitTries++) {
                    if (document.querySelector('[data-testid="kantor"]')) break;
                    await sleepInterruptible(250);
                  }
                }
                if (document.querySelector('[data-testid="kantor"]')) {
                  const uiResult = await runKantor3dUiLoop();
                  if (uiResult === "stop" || stopRequested || pausedForVerify) break;
                  await sleepInterruptible(800);
                  continue;
                }
              }
            }

            const plan = planNextKantorAction(lastKantor, kerjaConfig);

            if (plan.type === "sesi_absen") {
              const ok = await handleSesiAbsen(plan.ke);
              if (pausedForVerify || stopRequested) break;
              await sleepInterruptible(ok ? jitterMs(2500, 4500) : jitterMs(15000, 25000));
              continue;
            }

            if (plan.type === "done_today") {
              currentStateBadge = "SELESAI";
              currentStatusText = `🎉 Target kerja hari ini tercapai!`;
              addLog("🎉 Target kerja kantor hari ini tercapai (paket, poin & sesi beres).");
              if (!kerjaConfig.autoWaitSchedule) break;
              const waitMs = Math.min(plan.waitSec * 1000, 10 * 60 * 1000);
              currentStatusText = `🎉 Selesai hari ini · cek ulang dalam ${formatDurationShort(waitMs / 1000)}`;
              updateHUDView();
              await sleepInterruptible(waitMs);
              continue;
            }

            if (plan.type === "closed") {
              currentStateBadge = plan.libur ? "LIBUR" : "TUTUP";
              currentStatusText = `🕒 ${plan.reason} (buka ~${formatDurationShort(plan.waitSec)})`;
              updateHUDView();
              if (!kerjaConfig.autoWaitSchedule) {
                addLog(`⏹ ${plan.reason}. Auto-Kerja berhenti.`);
                break;
              }
              const waitMs = Math.min(Math.max(30000, plan.waitSec * 1000), 5 * 60 * 1000);
              await sleepInterruptible(waitMs);
              continue;
            }

            if (plan.type === "wait_next_sesi") {
              currentStateBadge = "TUNGGU SESI";
              currentStatusText = `⏳ Sesi ${plan.ke ?? "?"} beres · menunggu sesi berikutnya...`;
              updateHUDView();
              if (!kerjaConfig.autoWaitSchedule) {
                addLog(`⏹ Sesi ${plan.ke ?? "?"} beres. Berhenti sesuai pengaturan.`);
                break;
              }
              await sleepInterruptible(jitterMs(60000, 90000));
              continue;
            }

            if (plan.type === "bersama") {
              const totalWait = plan.waitMs + jitterMs(2000, 3800);
              currentStateBadge = "RUNNING";
              currentStatusText = `🤝 Mengikuti ${plan.nama} (${Math.round(totalWait / 1000)} dtk)...`;
              updateHUDView();
              if (!(await sleepInterruptible(totalWait))) break;
              const out = await apiJson("/api/kantor", { action: "bersama", id: plan.id });
              if (out.ok && out.data?.ok) {
                const pts = Number(out.data.poin) || 0;
                sessionStats.poin += pts;
                addLog(`🤝 Ikut ${plan.nama} (+${pts} poin)`);
              } else if (isHumanVerificationError(out.status, out.message, out.data)) {
                pauseForHumanVerification("Kegiatan Bersama");
                break;
              } else {
                addLog(`⚠️ Kegiatan bersama gagal: ${out.message || "tidak tersedia"}`);
              }
              await sleepInterruptible(jitterMs(2500, 4500));
              continue;
            }

            if (plan.type === "kejadian") {
              const totalWait = plan.waitMs + jitterMs(2000, 3500);
              currentStateBadge = "RUNNING";
              currentStatusText = `⚡ Menangani ${plan.judul} (${Math.round(totalWait / 1000)} dtk)...`;
              updateHUDView();
              if (!(await sleepInterruptible(totalWait))) break;
              const out = await apiJson("/api/kantor", { action: "kejadian", idx: plan.idx });
              if (out.ok && out.data?.ok) {
                const pts = Number(out.data.poin) || 0;
                sessionStats.poin += pts;
                addLog(`⚡ ${plan.judul} beres (+${pts} poin)`);
              } else if (isHumanVerificationError(out.status, out.message, out.data)) {
                pauseForHumanVerification("Kejadian Kantor");
                break;
              } else {
                addLog(`⚠️ Kejadian gagal: ${out.message || "sudah ditangani"}`);
              }
              await sleepInterruptible(jitterMs(2500, 4500));
              continue;
            }

            if (plan.type === "urusan_start" || plan.type === "urusan_finish") {
              let urusan = plan.type === "urusan_finish" ? plan.urusan : null;
              if (!urusan) {
                currentStateBadge = "RUNNING";
                currentStatusText = "📋 Mengambil urusan kantor baru...";
                updateHUDView();
                const startRes = await apiJson("/api/kantor", {
                  action: "urusan-mulai",
                  requestId: makeUuid()
                });
                if (!startRes.ok) {
                  if (isHumanVerificationError(startRes.status, startRes.message, startRes.data)) {
                    pauseForHumanVerification("Mulai Urusan");
                    break;
                  }
                  addLog(`⚠️ Gagal mulai urusan: ${startRes.message}`);
                  await sleepInterruptible(jitterMs(15000, 25000));
                  continue;
                }
                urusan = startRes.data;
              }

              if (!urusan || !urusan.id) {
                addLog("⚠️ Respons urusan tidak valid; coba ulang sebentar lagi.");
                await sleepInterruptible(jitterMs(12000, 20000));
                continue;
              }

              const answers = solveUrusanAnswers(urusan);
              const baseWaitMs = computeUrusanWaitMs(urusan, Date.now());
              const totalWaitMs = Math.min(baseWaitMs + jitterMs(1800, 3400), 24000);
              currentStatusText = `📝 ${urusan.judul || "Urusan"} (${Math.ceil(totalWaitMs / 1000)} dtk)...`;
              updateHUDView();
              if (!(await sleepInterruptible(totalWaitMs))) break;

              const doneRes = await apiJson("/api/kantor", {
                action: "urusan-selesai",
                id: urusan.id,
                jawab: answers
              });
              if (!doneRes.ok) {
                if (isHumanVerificationError(doneRes.status, doneRes.message, doneRes.data)) {
                  pauseForHumanVerification("Selesai Urusan");
                  break;
                }
                addLog(`⚠️ Gagal kirim urusan: ${doneRes.message}`);
                await sleepInterruptible(jitterMs(8000, 14000));
                continue;
              }

              if (doneRes.data?.ok) {
                sessionStats.urusan += 1;
                const pts = Number(doneRes.data.poin) || 0;
                sessionStats.poin += pts;
                const pkt = doneRes.data.paket;
                if (pkt && typeof pkt === "object") {
                  sessionStats.paket += 1;
                  const rwd = Number(pkt.rewardMilli) || 0;
                  sessionStats.koinMilli += rwd;
                  addLog(`💰 Paket tugas ke-${pkt.nomor ?? "?"} lunas! (+${(rwd / 1000).toFixed(2)} koin)`);
                } else {
                  addLog(`✅ ${urusan.judul || "Urusan"} (+${pts} poin)`);
                }

                const doneSesi = doneRes.data.sesi;
                if (doneSesi && typeof doneSesi === "object") {
                  if (doneSesi.baru) {
                    const bonus = Number(doneSesi.bonusMilli) || 0;
                    const bonusTxt = bonus > 0 ? ` (+${(bonus / 1000).toFixed(2)} koin ditabung)` : "";
                    addLog(`🏅 Sesi ${doneSesi.ke ?? "?"} beres!${bonusTxt}`);
                  } else if (
                    kerjaConfig.autoSesiAbsen &&
                    lastKantor?.sesi &&
                    doneSesi.ke === lastKantor.sesi.ke &&
                    sesiNeedsAbsen(lastKantor.sesi, doneSesi)
                  ) {
                    await handleSesiAbsen(doneSesi.ke);
                    if (pausedForVerify || stopRequested) break;
                  }
                }
              } else {
                addLog(`⚠️ Urusan tidak tercatat ok: ${doneRes.data?.pesan || doneRes.message || "?"}`);
              }

              const jedaMs = (Number(lastKantor.jedaUrusanDetik) || 3) * 1000 + jitterMs(2000, 4200);
              currentStatusText = `⏱️ Jeda alami ${Math.round(jedaMs / 1000)} dtk...`;
              updateHUDView();
              await sleepInterruptible(jedaMs);
              continue;
            }

            currentStatusText = plan.reason || "Menunggu...";
            updateHUDView();
            break;
          }

          if (check.mode === "malam" && lastMalam) {
            const mPlan = planNextKerjaMalamAction(lastMalam, Date.now());
            if (mPlan.type === "bersih_selesai") {
              currentStatusText = "🧹 Menyelesaikan bersih-bersih rumah...";
              updateHUDView();
              const res = await apiJson("/api/kerja-malam", { action: "bersih-selesai", tangkap: mPlan.tangkap });
              if (res.ok && !res.data?.gagal) {
                const upah = Number(res.data?.upahMilli) || 0;
                sessionStats.koinMilli += upah;
                addLog(`🧹 Bersih rumah selesai (+${(upah / 1000).toFixed(2)} koin)`);
              } else {
                addLog(`⚠️ Bersih selesai gagal: ${res.message || "gagal"}`);
              }
              await sleepInterruptible(jitterMs(3000, 5000));
              continue;
            }
            if (mPlan.type === "wait_bersih") {
              currentStatusText = `🧹 Menunggu bersih selesai (${formatDurationShort(mPlan.waitMs / 1000)})...`;
              updateHUDView();
              await sleepInterruptible(mPlan.waitMs);
              continue;
            }
            if (mPlan.type === "lampu") {
              currentStatusText = `💡 Menyalakan lampu jalan (${mPlan.remaining} tersisa)...`;
              updateHUDView();
              const res = await apiJson("/api/kerja-malam", { action: "lampu", key: mPlan.key });
              if (res.ok) {
                sessionStats.lampu += 1;
                const upah = Number(res.data?.upahMilli) || 0;
                sessionStats.koinMilli += upah;
                addLog(`💡 Lampu jalan dinyalakan (+${(upah / 1000).toFixed(2)} koin)`);
              } else {
                addLog(`⚠️ Gagal nyalakan lampu: ${res.message}`);
              }
              await sleepInterruptible(jitterMs(2500, 4500));
              continue;
            }
            currentStateBadge = "MALAM";
            currentStatusText = mPlan.reason;
            updateHUDView();
            if (!kerjaConfig.autoWaitSchedule) break;
            await sleepInterruptible(60000);
            continue;
          }

          currentStateBadge = "OFF";
          currentStatusText = "Tidak ada pekerjaan kantor atau kerja malam yang aktif.";
          addLog("⚠️ Belum punya pekerjaan kantor / malam aktif.");
          break;
        }
      } finally {
        isRunning = false;
        if (!pausedForVerify && currentStateBadge === "RUNNING") {
          currentStateBadge = "OFF";
          currentStatusText = "Auto-Kerja dihentikan.";
        }
        updateHUDView();
      }
    }

    function updateHUDView() {
      const badge = document.getElementById("ks-kerja-badge");
      if (badge) {
        badge.textContent = currentStateBadge;
        const colors = {
          RUNNING: ["#16a34a", "#fff"],
          VERIFIKASI: ["#d97706", "#fff"],
          SELESAI: ["#0284c7", "#fff"],
          "TUNGGU SESI": ["#7c3aed", "#fff"],
          TUTUP: ["#475569", "#e2e8f0"],
          LIBUR: ["#475569", "#e2e8f0"],
          MALAM: ["#4f46e5", "#fff"],
          SIAP: ["#0f766e", "#fff"],
          OFF: ["#334155", "#94a3b8"]
        };
        const [bg, fg] = colors[currentStateBadge] || colors.OFF;
        badge.style.background = bg;
        badge.style.color = fg;
      }

      const btnStart = document.getElementById("ks-kerja-btn-start");
      if (btnStart) {
        btnStart.textContent = isRunning
          ? "⏹ STOP AUTO-KERJA"
          : (pausedForVerify ? "▶ LANJUT AUTO-KERJA" : "▶ MULAI AUTO-KERJA");
        btnStart.style.background = isRunning
          ? "linear-gradient(135deg,#dc2626,#b91c1c)"
          : (pausedForVerify
            ? "linear-gradient(135deg,#d97706,#b45309)"
            : "linear-gradient(135deg,#16a34a,#15803d)");
      }

      const jobEl = document.getElementById("ks-kerja-job");
      const progressEl = document.getElementById("ks-kerja-progress");
      if (jobEl && progressEl) {
        if (activeJobMode === "kantor" && lastKantor) {
          const plan = planNextKantorAction(lastKantor, kerjaConfig);
          const s = plan.summary;
          const fac = lastKantor.nama || "Kantor";
          const prof = lastKantor.saya?.profesi || "";
          const jamTxt = lastKantor.jam?.from && lastKantor.jam?.to
            ? `${lastKantor.jam.from}–${lastKantor.jam.to} WIB`
            : "";
          jobEl.innerHTML = `<b style="color:#f8fafc;">${escapeHtml(fac)}</b>${prof ? ` · <span style="color:#94a3b8;">${escapeHtml(prof)}</span>` : ""}${jamTxt ? ` <span style="color:#38bdf8;font-size:10px;">(${escapeHtml(jamTxt)})</span>` : ""}`;
          if (s) {
            const sesiTxt = s.sesi.enabled
              ? ` · Sesi <b>${s.sesi.beresCount}/${s.sesi.jumlah}</b>${s.sesi.absenEnabled ? ` (Absen ${s.sesi.absenDone}/${s.sesi.jumlah})` : ""}`
              : "";
            progressEl.innerHTML =
              `📦 Paket: <b>${s.lunas}/${s.perHari}</b> (${s.menuju}/${s.perPaket}) · ` +
              `⭐ Poin: <b>${s.poin}/${s.targetPoin}</b>${sesiTxt}`;
          } else {
            progressEl.textContent = lastKantor.alasan || (lastKantor.libur ? "Hari libur" : "Kantor tutup");
          }
        } else if (activeJobMode === "malam" && lastMalam) {
          const lamps = Array.isArray(lastMalam.lampuMati) ? lastMalam.lampuMati.length : 0;
          jobEl.innerHTML = `<b style="color:#c4b5fd;">Kerja Malam / Pekerjaan Umum</b>`;
          progressEl.innerHTML = `💡 Lampu mati: <b>${lamps}</b> · Status: <b>${lastMalam.buka ? "Buka" : "Tutup"}</b>`;
        } else {
          jobEl.textContent = "Belum terdeteksi pekerjaan aktif";
          progressEl.textContent = "Klik Refresh untuk memeriksa /api/kantor";
        }
      }

      const sessEl = document.getElementById("ks-kerja-session");
      if (sessEl) {
        const koinStr = (sessionStats.koinMilli / 1000).toFixed(2);
        sessEl.textContent = activeJobMode === "malam"
          ? `Sesi ini: ${sessionStats.lampu} lampu · +${koinStr} koin`
          : `Sesi ini: ${sessionStats.urusan} urusan · +${sessionStats.poin} poin · +${koinStr} koin`;
      }

      const statusEl = document.getElementById("ks-kerja-status");
      if (statusEl) {
        statusEl.textContent = currentStatusText;
        statusEl.style.color = pausedForVerify ? "#fbbf24" : "#93c5fd";
      }
    }

    function setupDraggable(el, handle, storageKey) {
      let dragging = false;
      let startX = 0;
      let startY = 0;
      let origLeft = 0;
      let origTop = 0;

      try {
        const pos = JSON.parse(localStorage.getItem(storageKey) || "null");
        if (pos && typeof pos.left === "number" && typeof pos.top === "number") {
          el.style.left = `${Math.max(8, Math.min(window.innerWidth - 60, pos.left))}px`;
          el.style.top = `${Math.max(8, Math.min(window.innerHeight - 60, pos.top))}px`;
          el.style.right = "auto";
        }
      } catch { }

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
        } catch { }
      });
    }

    function createHUD() {
      if (document.getElementById("ks-kerja-hud")) return;

      const hud = document.createElement("div");
      hud.id = "ks-kerja-hud";
      hud.style.cssText = `
        position:fixed;top:120px;right:18px;width:325px;z-index:999997;
        background:rgba(15,23,42,0.94);backdrop-filter:blur(10px);
        border:1px solid rgba(34,197,94,0.38);border-radius:12px;
        box-shadow:0 10px 30px rgba(0,0,0,0.48);color:#f8fafc;
        font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
        font-size:12px;overflow:hidden;display:none;
      `;

      hud.innerHTML = `
        <div id="ks-kerja-header" style="
          display:flex;justify-content:space-between;align-items:center;
          padding:8px 10px;background:rgba(22,163,74,0.18);
          border-bottom:1px solid rgba(34,197,94,0.28);cursor:move;user-select:none;
        ">
          <div style="display:flex;align-items:center;gap:6px;font-weight:bold;color:#4ade80;">
            <span>🏢 Auto-Kerja Pro</span>
            <span id="ks-kerja-badge" style="font-size:10px;padding:1px 6px;border-radius:4px;background:#334155;color:#94a3b8;">OFF</span>
          </div>
          <div style="display:flex;gap:4px;">
            <button id="ks-kerja-min" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-weight:bold;">_</button>
            <button id="ks-kerja-close" style="background:none;border:none;color:#94a3b8;cursor:pointer;font-weight:bold;">×</button>
          </div>
        </div>
        <div id="ks-kerja-body" style="padding:10px;">
          <div style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);border-radius:8px;padding:7px 8px;margin-bottom:8px;">
            <div id="ks-kerja-job" style="font-size:11.5px;margin-bottom:3px;">Memuat pekerjaan...</div>
            <div id="ks-kerja-progress" style="font-size:10.8px;color:#cbd5e1;">-</div>
            <div id="ks-kerja-session" style="font-size:10.2px;color:#94a3b8;margin-top:3px;">Sesi ini: 0 urusan · +0 poin · +0.00 koin</div>
          </div>

          <div id="ks-kerja-status" style="
            font-size:11px;color:#93c5fd;margin-bottom:8px;padding:5px 7px;
            background:rgba(56,189,248,0.08);border-radius:6px;border:1px solid rgba(56,189,248,0.18);
          ">Siap — klik Refresh atau Mulai Auto-Kerja</div>

          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 8px;font-size:11px;margin-bottom:8px;">
            <label style="grid-column:1 / -1;display:flex;align-items:center;gap:5px;cursor:pointer;color:#4ade80;font-weight:600;" title="Jalankan tombol UI kantor asli agar karakter 3D berjalan ke tiap meja/pos.">
              <input type="checkbox" id="ks-kerja-opt-walk" ${kerjaConfig.walkInUi ? "checked" : ""} style="margin:0;">
              <span>🚶 Mode 3D Jalan (UI Kantor)</span>
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#e2e8f0;">
              <input type="checkbox" id="ks-kerja-opt-urusan" ${kerjaConfig.autoUrusan ? "checked" : ""} style="margin:0;">
              <span>Auto Urusan</span>
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#e2e8f0;">
              <input type="checkbox" id="ks-kerja-opt-kejadian" ${kerjaConfig.autoKejadian ? "checked" : ""} style="margin:0;">
              <span>Auto Kejadian</span>
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#e2e8f0;">
              <input type="checkbox" id="ks-kerja-opt-bersama" ${kerjaConfig.autoBersama ? "checked" : ""} style="margin:0;">
              <span>Auto Bersama</span>
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#e2e8f0;">
              <input type="checkbox" id="ks-kerja-opt-absen" ${kerjaConfig.autoSesiAbsen ? "checked" : ""} style="margin:0;">
              <span>Auto Absen Sesi</span>
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#e2e8f0;">
              <input type="checkbox" id="ks-kerja-opt-stop" ${kerjaConfig.stopWhenDone ? "checked" : ""} style="margin:0;">
              <span>Stop saat selesai</span>
            </label>
            <label style="display:flex;align-items:center;gap:5px;cursor:pointer;color:#e2e8f0;">
              <input type="checkbox" id="ks-kerja-opt-wait" ${kerjaConfig.autoWaitSchedule ? "checked" : ""} style="margin:0;">
              <span>Tunggu sesi/buka</span>
            </label>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;font-size:11px;color:#cbd5e1;">
            <label for="ks-kerja-target-poin" style="white-space:nowrap;">Target poin (opsional):</label>
            <input type="number" id="ks-kerja-target-poin" min="1" max="999" placeholder="Default kantor"
              value="${escapeHtml(kerjaConfig.customTargetPoin)}"
              style="width:110px;padding:3px 6px;border-radius:5px;background:#0f172a;color:#f8fafc;border:1px solid #334155;font-size:11px;">
          </div>

          <div style="display:flex;gap:6px;margin-bottom:8px;">
            <button id="ks-kerja-btn-start" style="
              flex:1;padding:7px 8px;border:none;border-radius:7px;color:#fff;font-weight:bold;
              font-size:11.5px;cursor:pointer;background:linear-gradient(135deg,#16a34a,#15803d);
            ">▶ MULAI AUTO-KERJA</button>
            <button id="ks-kerja-btn-refresh" title="Refresh status /api/kantor" style="
              padding:7px 9px;border:1px solid #334155;border-radius:7px;background:#1e293b;
              color:#e2e8f0;cursor:pointer;font-size:11.5px;
            ">🔄</button>
            <button id="ks-kerja-btn-open" title="Buka ruang Kantor di game" style="
              padding:7px 9px;border:1px solid #334155;border-radius:7px;background:#1e293b;
              color:#e2e8f0;cursor:pointer;font-size:11.5px;
            ">🏢</button>
          </div>

          <div id="ks-kerja-logs" style="
            max-height:110px;overflow-y:auto;padding:6px;border-radius:6px;
            background:rgba(2,6,23,0.65);border:1px solid rgba(255,255,255,0.06);
          "></div>
        </div>
      `;

      document.body.appendChild(hud);
      setupDraggable(hud, document.getElementById("ks-kerja-header"), STORAGE_KEY_POS);

      const bindChk = (id, key) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.onchange = (e) => {
          kerjaConfig[key] = Boolean(e.target.checked);
          saveSettings();
          updateHUDView();
        };
      };
      bindChk("ks-kerja-opt-walk", "walkInUi");
      bindChk("ks-kerja-opt-urusan", "autoUrusan");
      bindChk("ks-kerja-opt-kejadian", "autoKejadian");
      bindChk("ks-kerja-opt-bersama", "autoBersama");
      bindChk("ks-kerja-opt-absen", "autoSesiAbsen");
      bindChk("ks-kerja-opt-stop", "stopWhenDone");
      bindChk("ks-kerja-opt-wait", "autoWaitSchedule");

      const targetInput = document.getElementById("ks-kerja-target-poin");
      if (targetInput) {
        targetInput.onchange = (e) => {
          const v = String(e.target.value || "").trim();
          kerjaConfig.customTargetPoin = v;
          saveSettings();
          updateHUDView();
        };
      }

      document.getElementById("ks-kerja-btn-start").onclick = () => {
        if (isRunning) {
          stopRequested = true;
          addLog("⏹ Menghentikan Auto-Kerja...");
          updateHUDView();
        } else {
          pausedForVerify = false;
          addLog("▶ Memulai Auto-Kerja...");
          runKerjaLoop();
        }
      };

      document.getElementById("ks-kerja-btn-refresh").onclick = () => {
        addLog("🔄 Menyegarkan status kerja...");
        refreshStatus(false);
      };

      document.getElementById("ks-kerja-btn-open").onclick = () => {
        window.dispatchEvent(new Event("ks:kantor-buka"));
        addLog("🏢 Mengirim sinyal buka ruang kantor...");
      };

      let minimized = false;
      const minBtn = document.getElementById("ks-kerja-min");
      minBtn.onclick = () => {
        minimized = !minimized;
        document.getElementById("ks-kerja-body").style.display = minimized ? "none" : "block";
        minBtn.textContent = minimized ? "□" : "_";
      };

      let explicitVisibility = null; // null = unset, true/false = user set
      const applyVisibility = (visible) => {
        if (document.body && !document.body.contains(hud)) {
          document.body.appendChild(hud);
        }
        hud.style.display = visible ? "block" : "none";
        if (visible) refreshStatus(false);
      };

      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        chrome.storage.local.get([STORAGE_KEY_VISIBLE], (res) => {
          if (typeof res?.[STORAGE_KEY_VISIBLE] === "boolean") {
            explicitVisibility = res[STORAGE_KEY_VISIBLE];
            applyVisibility(explicitVisibility && isKerjaPage(window.location?.pathname));
          } else if (isKerjaPage(window.location?.pathname) && document.querySelector('[data-testid="kantor"]')) {
            hudAutoShown = true;
            applyVisibility(true);
          }
        });
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area === "local" && changes[STORAGE_KEY_VISIBLE]) {
            explicitVisibility = Boolean(changes[STORAGE_KEY_VISIBLE].newValue);
            applyVisibility(explicitVisibility);
          }
        });
      }

      document.getElementById("ks-kerja-close").onclick = () => {
        explicitVisibility = false;
        applyVisibility(false);
        if (typeof chrome !== "undefined" && chrome.storage?.local) {
          chrome.storage.local.set({ [STORAGE_KEY_VISIBLE]: false });
        }
      };

      // Auto-surface HUD when entering the Kantor view (including after SPA nav from /mancing)
      const observer = new MutationObserver(() => {
        if (document.body && !document.body.contains(hud)) {
          document.body.appendChild(hud);
        }
        if (explicitVisibility === true && isKerjaPage(window.location?.pathname) && hud.style.display === "none") {
          applyVisibility(true);
          return;
        }
        if (explicitVisibility === false || hudAutoShown) return;
        if (isKerjaPage(window.location?.pathname) && document.querySelector('[data-testid="kantor"]')) {
          hudAutoShown = true;
          applyVisibility(true);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });

      updateHUDView();
    }

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", createHUD);
    } else {
      createHUD();
    }
  }

  return {
    MIN_STEP_MS,
    isKerjaPage,
    fnv1a32,
    solveUrusanAnswers,
    computeUrusanWaitMs,
    parseHhmm,
    getWibParts,
    computeSecondsUntilNextOpen,
    getCurrentSesiEntry,
    summarizeSesi,
    sesiNeedsAbsen,
    isHumanVerificationError,
    planNextKantorAction,
    planNextKerjaMalamAction,
    formatDurationShort,
    parseKantorStepIndex,
    resolveUiChoiceIndex,
    decideKantorUiAction,
    UI_CLICK_DELAY_RANGES,
    computeUiClickDelayMs
  };
});
