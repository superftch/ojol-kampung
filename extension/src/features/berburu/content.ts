// KampungSebelah - Berburu Radar & Sniper Pro (v2.4.0) - content script (dunia terisolasi).
// Fitur: Radar Satwa Live + Line-of-Sight Pohon, Auto-Bidik Balistik (Gravitasi + Angin),
// Auto-Tembak Aman, Auto-Ambil, Proteksi Seruduk, & Estimator Cuan.
//
// Orkestrasi runtime saja: logika murni di engine.ts, markup/render di hud.ts. Snapshot
// ks_berburu_state dari dunia halaman (berburu/page.ts) divalidasi parseBerburuSnapshot sebelum dipakai.
// Seperti sebelumnya, fitur hanya aktif bila halaman pertama kali dimuat di /berburu.
import { makeDraggable } from "../../shared/draggable.ts";
import { bindMinimize, minimizeStorageKey, setToneText, type Tone } from "../../shared/hud-shell.ts";
import { startFeature, type Lifecycle } from "../../shared/lifecycle.ts";
import { isValidBerburuConfig } from "../../core/messaging/contract.ts";
import { isExtensionUiKeyTarget } from "../../shared/key-target.ts";
import {
  applyBerburuConfig,
  berburuTuning,
  canAutoShoot,
  computeRelativeDirection,
  createCommandGate,
  createManualOverride,
  decideAutoHuntAction,
  decisionLocksTarget,
  parseDailyQuota,
  isFilterMode,
  parseBerburuSnapshot,
  parseSavedPlan,
  planHunting,
  planPreset,
  selectBestTarget,
  toNonNegInt,
  type BerburuSnapshot,
  type FilterMode,
  type HuntingPlan,
  type BerburuAnimal,
  type CommandChannel,
  type PlanDraft
} from "./engine.ts";
import {
  BERBURU_HUD_ID,
  BERBURU_TEXT,
  WAITING_STATS_HTML,
  alertHtml,
  alertText,
  animalListHtml,
  displayAnimals,
  drawRadar,
  hudMarkup,
  planSummaryHtml,
  profitBadge,
  profitTone,
  statsHtml,
  toggleText
} from "./hud.ts";

export const HUD_POS_KEY = "ks_berburu_hud_pos";
const PLAN_STORAGE_KEY = "ks_berburu_plan";

/** Perintah ke dunia halaman (ks_berburu_cmd); divalidasi lagi oleh parseBerburuCmd di page.ts. */
export type BerburuCmdOut =
  | { action: "setWallhack"; filter: FilterMode; esp2d?: boolean; chams3d?: boolean }
  | { action: "stopWalk" }
  | { action: "stopAim" }
  | { action: "aim"; satwaId: number; zona: "kepala"; scope: boolean; breath: boolean }
  | { action: "walk"; x?: number; z?: number; stopRadius: number; crouch: boolean; run?: boolean }
  | { action: "dodge"; dir: 1 | -1; durationMs: number; targetX?: number; targetZ?: number };

interface UiState {
  filter: FilterMode;
  autoHunt: boolean;
  autoAim: boolean;
  autoShoot: boolean;
  autoAmbil: boolean;
  antiSeruduk: boolean;
  esp2d: boolean;
  chams3d: boolean;
  minimized: boolean;
  planOpen: boolean;
  planDraft: PlanDraft;
  appliedPlan: HuntingPlan;
  lockedId: number | null;
  lastShotAt: number;
  lastAmbilAt: number;
  ambilCooldownUntil: number;
  lastDodgeAt: number;
  autoStatus: string;
  /** Tone baris status otomatis; diset di tiap pemanggil (bukan dari isi teks). */
  autoTone: Tone | undefined;
  snapshot: BerburuSnapshot | null;
}

/** State awal UI dari rencana tersimpan. Auto-Bidik/Tembak/Jalan dan ESP/Chams selalu mulai OFF. */
export function createInitialUiState(planDraft: PlanDraft): UiState {
  const plan = planHunting(planDraft);
  return {
    filter: plan.recommendedFilter || "babi",
    autoHunt: false,
    autoAim: false,
    autoShoot: false,
    autoAmbil: true,
    antiSeruduk: true,
    esp2d: false,
    chams3d: false,
    minimized: false,
    planOpen: false,
    planDraft,
    appliedPlan: plan,
    lockedId: null,
    lastShotAt: 0,
    lastAmbilAt: 0,
    ambilCooldownUntil: 0,
    lastDodgeAt: 0,
    autoStatus: "",
    autoTone: undefined,
    snapshot: null
  };
}

function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

/**
 * Posisi HUD lama disimpan sebagai {x, y}; ubah sekali ke format {left, top} shared/draggable agar
 * posisi pengguna tetap terbaca.
 */
function migrateSavedHudPos(): void {
  try {
    const saved: unknown = JSON.parse(readStorage(HUD_POS_KEY) || "null");
    if (!saved || typeof saved !== "object") return;
    const { x, y } = saved as Record<string, unknown>;
    if (typeof x === "number" && typeof y === "number") {
      localStorage.setItem(HUD_POS_KEY, JSON.stringify({ left: x, top: y }));
    }
  } catch { /* JSON rusak / storage diblokir: pakai posisi bawaan */ }
}

function runRuntime(life: Lifecycle): void {
  console.log("[BerburuRadar] Content script v2.4.0 active on /berburu");

  // berburu/page.ts dimuat oleh manifest di dunia halaman.
  const uiState = createInitialUiState(parseSavedPlan(readStorage(PLAN_STORAGE_KEY)));

  function sendCmd(detail: BerburuCmdOut): void {
    window.dispatchEvent(new CustomEvent("ks_berburu_cmd", { detail }));
  }

  // Perintah dari loop otomatis (10Hz) disaring: perintah identik di saluran yang sama tidak dikirim
  // ulang sampai 1 detik. Perintah manual (tombol, WASD) memakai sendCmd dan mereset gerbang.
  const autoGate = createCommandGate(1000);
  const roundHalf = (v: number | undefined): string => (typeof v === "number" ? String(Math.round(v * 2) / 2) : "–");

  function autoCmdKey(cmd: BerburuCmdOut): [CommandChannel, string] | null {
    switch (cmd.action) {
      case "walk":
        return ["move", `walk:${roundHalf(cmd.x)}:${roundHalf(cmd.z)}:${cmd.stopRadius}:${cmd.crouch}:${Boolean(cmd.run)}`];
      case "stopWalk":
        return ["move", "stop"];
      case "aim":
        return ["aim", `aim:${cmd.satwaId}:${cmd.zona}:${cmd.scope}:${cmd.breath}`];
      case "stopAim":
        return ["aim", "stop"];
      default:
        return null;
    }
  }

  function sendAuto(cmd: BerburuCmdOut): void {
    const gateKey = autoCmdKey(cmd);
    if (gateKey && !autoGate.allow(gateKey[0], gateKey[1], Date.now())) return;
    if (cmd.action === "dodge") autoGate.reset("move");
    sendCmd(cmd);
  }

  /** Perintah manual: selalu dikirim, dan loop otomatis mengirim ulang keadaan berikutnya. */
  function sendManual(cmd: BerburuCmdOut): void {
    autoGate.reset();
    sendCmd(cmd);
  }

  function syncHuntButton(): void {
    const btn = getHud()?.querySelector<HTMLElement>("#ks-bb-autohunt");
    if (!btn) return;
    btn.textContent = toggleText("autoHunt", uiState.autoHunt);
    btn.ariaPressed = String(uiState.autoHunt);
    btn.dataset.action = uiState.autoHunt ? "stop" : "";
  }

  function setStatus(text: string, tone?: Tone): void {
    uiState.autoStatus = text;
    uiState.autoTone = tone;
  }

  function setAutoHunt(on: boolean, status: string, tone?: Tone): void {
    uiState.autoHunt = on;
    syncHuntButton();
    if (!on) {
      sendManual({ action: "stopWalk" });
      sendManual({ action: "stopAim" });
    }
    setStatus(status, tone);
  }

  // WASD/panah menjeda Auto-Buru selama ditekan, lalu lanjut sendiri 1,5 dtk setelah dilepas.
  const manual = createManualOverride(1500);

  // Config OTA (angka taktik & ekonomi) dari service worker; gagal = tetap pakai nilai bawaan.
  async function loadBerburuConfig(): Promise<void> {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) return;
    try {
      const config: unknown = await chrome.runtime.sendMessage({ type: "ks_berburu_get_config" });
      if (life.disposed || !isValidBerburuConfig(config)) return;
      applyBerburuConfig(config);
      renderHud();
    } catch { /* extension dimuat ulang / service worker tidak menjawab */ }
  }

  function clickTestId(testId: string): boolean {
    const btn = document.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`);
    if (btn && !btn.disabled) {
      btn.click();
      return true;
    }
    return false;
  }

  function getHud(): HTMLElement | null {
    return document.getElementById(BERBURU_HUD_ID);
  }

  function createHud(): void {
    if (getHud()) return;

    const hud = document.createElement("div");
    hud.id = BERBURU_HUD_ID;
    // Di atas overlay game berburu (canvas & dialog bawaan memakai z-index tinggi).
    hud.className = "ks-hud ks-hud--top";
    hud.dataset.activity = "berburu";
    hud.setAttribute?.("aria-labelledby", "ks-berburu-hud-title");
    hud.setAttribute?.("role", "region");
    // Tata letak awal saja (posisi/lebar); warna & spasi di public/hud.css.
    hud.style.position = "fixed";
    hud.style.setProperty?.("--hud-top", "min(16px, 18dvh)");
    hud.style.top = "var(--hud-top)";
    hud.style.right = "16px";
    hud.style.width = "340px";

    hud.innerHTML = hudMarkup(uiState.planDraft, uiState);
    document.body.appendChild(hud);
    life.add(() => hud.remove());

    const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null => hud.querySelector<T>(sel);
    const hdr = q("#ks-berburu-hdr");
    if (hdr) {
      migrateSavedHudPos();
      life.add(makeDraggable(hud, { handle: hdr, storageKey: HUD_POS_KEY, margin: 8 }));
    }

    // Controls
    const minimize = bindMinimize({
      button: q("#ks-berburu-min"),
      body: q("#ks-berburu-body"),
      storageKey: minimizeStorageKey(HUD_POS_KEY),
      shownDisplay: "flex",
      onChange: (minimized) => { uiState.minimized = minimized; }
    });
    uiState.minimized = minimize.isMinimized();

    function syncFilterButtons(): void {
      hud.querySelectorAll<HTMLElement>(".ks-bb-flt").forEach((b) => {
        const active = b.dataset.flt === uiState.filter;
        b.ariaPressed = String(active);
      });
    }

    function readPlanInputs(): void {
      uiState.planDraft = {
        celeng: toNonNegInt(q<HTMLInputElement>("#ks-bb-plan-celeng")?.value),
        babi: toNonNegInt(q<HTMLInputElement>("#ks-bb-plan-babi")?.value),
        ayam: toNonNegInt(q<HTMLInputElement>("#ks-bb-plan-ayam")?.value),
        tupai: toNonNegInt(q<HTMLInputElement>("#ks-bb-plan-tupai")?.value),
        tikus: toNonNegInt(q<HTMLInputElement>("#ks-bb-plan-tikus")?.value),
        pakaiIzin: Boolean(q<HTMLInputElement>("#ks-bb-plan-izin")?.checked),
        peluruPerSatwa: Number(q<HTMLSelectElement>("#ks-bb-plan-peluru")?.value) || 1,
        beliSenapan: false
      };
    }

    function renderPlanPanel(): void {
      const plan = planHunting(uiState.planDraft);
      const badgeEl = q("#ks-bb-plan-badge");
      const summaryEl = q("#ks-bb-plan-summary");
      if (badgeEl) {
        badgeEl.textContent = profitBadge(plan.netProfit);
        badgeEl.className = profitTone(plan.netProfit);
      }
      if (summaryEl) summaryEl.innerHTML = planSummaryHtml(plan);
    }

    function writePlanInputs(draft: PlanDraft): void {
      const setVal = (sel: string, val: number): void => {
        const el = q<HTMLInputElement | HTMLSelectElement>(sel);
        if (el) el.value = String(val);
      };
      setVal("#ks-bb-plan-celeng", draft.celeng ?? 0);
      setVal("#ks-bb-plan-babi", draft.babi);
      setVal("#ks-bb-plan-ayam", draft.ayam);
      setVal("#ks-bb-plan-tupai", draft.tupai);
      setVal("#ks-bb-plan-tikus", draft.tikus);
      const izinEl = q<HTMLInputElement>("#ks-bb-plan-izin");
      if (izinEl) izinEl.checked = Boolean(draft.pakaiIzin);
      setVal("#ks-bb-plan-peluru", draft.peluruPerSatwa);
    }

    q("#ks-bb-plan-toggle")?.addEventListener("click", () => {
      uiState.planOpen = !uiState.planOpen;
      const toggle = q("#ks-bb-plan-toggle");
      if (toggle) toggle.ariaExpanded = String(uiState.planOpen);
      const body = q("#ks-bb-plan-body");
      if (body) body.style.display = uiState.planOpen ? "flex" : "none";
    });

    hud.querySelectorAll<HTMLElement>(".ks-bb-preset").forEach((btn) => {
      btn.addEventListener("click", () => {
        const preset = planPreset(btn.dataset.preset);
        if (!preset) return;
        const { id: _id, label: _label, ...draft } = preset;
        uiState.planDraft = draft;
        writePlanInputs(uiState.planDraft);
        renderPlanPanel();
      });
    });

    ["#ks-bb-plan-celeng", "#ks-bb-plan-babi", "#ks-bb-plan-ayam", "#ks-bb-plan-tupai", "#ks-bb-plan-tikus", "#ks-bb-plan-izin", "#ks-bb-plan-peluru"].forEach((sel) => {
      q(sel)?.addEventListener("input", () => {
        readPlanInputs();
        renderPlanPanel();
      });
      q(sel)?.addEventListener("change", () => {
        readPlanInputs();
        renderPlanPanel();
      });
    });

    q("#ks-bb-plan-apply")?.addEventListener("click", () => {
      readPlanInputs();
      const plan = planHunting(uiState.planDraft);
      uiState.appliedPlan = plan;
      uiState.filter = plan.recommendedFilter;
      try {
        localStorage.setItem(PLAN_STORAGE_KEY, JSON.stringify(uiState.planDraft));
      } catch { /* storage penuh/diblokir */ }
      syncFilterButtons();
      sendCmd({ action: "setWallhack", filter: uiState.filter });
      setStatus(BERBURU_TEXT.planApplied(plan.totalTarget, plan.netProfit), "ok");
      renderPlanPanel();
      renderHud();
    });

    syncFilterButtons();
    renderPlanPanel();

    hud.querySelectorAll<HTMLElement>(".ks-bb-flt").forEach((btn) => {
      btn.addEventListener("click", () => {
        const flt = btn.dataset.flt;
        if (!isFilterMode(flt)) return;
        uiState.filter = flt;
        syncFilterButtons();
        sendCmd({ action: "setWallhack", filter: uiState.filter });
        renderHud();
      });
    });

    const btnHunt = q("#ks-bb-autohunt");
    const btnAim = q("#ks-bb-autoaim");
    const btnShoot = q("#ks-bb-autoshoot");
    const btnAmbil = q("#ks-bb-autoambil");
    const btnEsp2d = q("#ks-bb-esp2d");
    const btnChams3d = q("#ks-bb-chams3d");

    btnHunt?.addEventListener("click", () => {
      if (uiState.autoHunt) {
        setAutoHunt(false, BERBURU_TEXT.statusStopped);
      } else {
        autoGate.reset();
        setAutoHunt(true, "");
      }
    });

    btnAim?.addEventListener("click", () => {
      uiState.autoAim = !uiState.autoAim;
      btnAim.textContent = toggleText("autoAim", uiState.autoAim);
      btnAim.ariaPressed = String(uiState.autoAim);
      if (!uiState.autoAim) {
        uiState.lockedId = null;
        sendManual({ action: "stopAim" });
      }
    });

    btnShoot?.addEventListener("click", () => {
      uiState.autoShoot = !uiState.autoShoot;
      btnShoot.textContent = toggleText("autoShoot", uiState.autoShoot);
      btnShoot.ariaPressed = String(uiState.autoShoot);
    });

    btnAmbil?.addEventListener("click", () => {
      uiState.autoAmbil = !uiState.autoAmbil;
      btnAmbil.textContent = toggleText("autoAmbil", uiState.autoAmbil);
      btnAmbil.ariaPressed = String(uiState.autoAmbil);
    });

    btnEsp2d?.addEventListener("click", () => {
      uiState.esp2d = !uiState.esp2d;
      btnEsp2d.textContent = toggleText("esp2d", uiState.esp2d);
      btnEsp2d.ariaPressed = String(uiState.esp2d);
      sendCmd({ action: "setWallhack", esp2d: uiState.esp2d, chams3d: uiState.chams3d, filter: uiState.filter });
    });

    btnChams3d?.addEventListener("click", () => {
      uiState.chams3d = !uiState.chams3d;
      btnChams3d.textContent = toggleText("chams3d", uiState.chams3d);
      btnChams3d.ariaPressed = String(uiState.chams3d);
      sendCmd({ action: "setWallhack", esp2d: uiState.esp2d, chams3d: uiState.chams3d, filter: uiState.filter });
    });
  }

  function drawRadarCanvas(snap: BerburuSnapshot | null): void {
    const canvas = document.getElementById("ks-berburu-radar");
    if (!(canvas instanceof HTMLCanvasElement)) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawRadar(ctx, canvas.width, canvas.height, snap, uiState.filter, uiState.lockedId);
  }

  function renderHud(): void {
    const hud = getHud();
    if (!hud) return;
    const snap = uiState.snapshot;
    const statsEl = hud.querySelector<HTMLElement>("#ks-berburu-stats");
    const compassEl = hud.querySelector<HTMLElement>("#ks-berburu-compass");
    const autoStatusEl = hud.querySelector<HTMLElement>("#ks-berburu-autostatus");
    const alertEl = hud.querySelector<HTMLElement>("#ks-berburu-alert");
    const listEl = hud.querySelector<HTMLElement>("#ks-berburu-list");
    if (!statsEl || !alertEl || !listEl) return;

    drawRadarCanvas(snap);

    if (!snap || !snap.ready || !snap.state) {
      statsEl.innerHTML = WAITING_STATS_HTML;
      if (compassEl) compassEl.textContent = BERBURU_TEXT.compassWaiting;
      if (uiState.autoStatus) setToneText(autoStatusEl, uiState.autoStatus, uiState.autoTone);
      else setToneText(autoStatusEl, BERBURU_TEXT.statusWaiting, "wait");
      listEl.innerHTML = "";
      alertEl.hidden = true;
      return;
    }

    const animals = snap.animals || [];
    statsEl.innerHTML = statsHtml(snap);

    const nearest = selectBestTarget(animals, uiState.filter);
    if (compassEl) {
      compassEl.textContent = nearest
        ? BERBURU_TEXT.nearest(String(nearest.nama), nearest.dist, computeRelativeDirection(nearest.relAngle || 0))
        : BERBURU_TEXT.compassNoTarget;
    }
    if (uiState.autoStatus) setToneText(autoStatusEl, uiState.autoStatus, uiState.autoTone);
    else if (uiState.autoHunt) setToneText(autoStatusEl, BERBURU_TEXT.statusRunning, "ok");
    else setToneText(autoStatusEl, BERBURU_TEXT.statusReady);

    // Peringatan: teks + ikon peringatan + role=alert (tanpa animasi berdenyut).
    const alert = alertText(snap);
    if (alert !== null) {
      if (alertEl.dataset.alertText !== alert) {
        alertEl.dataset.alertText = alert;
        alertEl.innerHTML = alertHtml(alert);
      }
      alertEl.hidden = false;
    } else {
      alertEl.hidden = true;
    }

    const displayList = displayAnimals(animals, uiState.filter);
    listEl.innerHTML = animalListHtml(displayList);
    if (displayList.length === 0) return;

    listEl.querySelectorAll<HTMLElement>(".ks-bb-aim-one").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = Number(btn.dataset.id);
        uiState.lockedId = id;
        sendManual({ action: "aim", satwaId: id, zona: "kepala", scope: true, breath: true });
      });
    });

    listEl.querySelectorAll<HTMLElement>(".ks-bb-walk-one").forEach((btn) => {
      btn.addEventListener("click", () => {
        const x = Number(btn.dataset.x);
        const z = Number(btn.dataset.z);
        const isDead = btn.dataset.dead === "true";
        sendManual({ action: "walk", x, z, stopRadius: isDead ? 1.8 : 22, crouch: !isDead });
      });
    });
  }

  function isTooFastToastVisible(): boolean {
    const kabars = document.querySelectorAll('[data-testid="berburu-kabar"], [role="status"]');
    for (const el of kabars) {
      // ui-text-allow: game DOM text
      if (el.textContent && el.textContent.includes("Terlalu cepat")) return true;
    }
    return false;
  }

  function tryClickAmbil(now: number): boolean {
    if (now < uiState.ambilCooldownUntil) {
      const rem = Math.ceil((uiState.ambilCooldownUntil - now) / 1000);
      setStatus(BERBURU_TEXT.takeCooldown(rem), "wait");
      return false;
    }
    if (isTooFastToastVisible()) {
      uiState.ambilCooldownUntil = now + 8000;
      setStatus(BERBURU_TEXT.tooFast, "wait");
      return false;
    }
    if (now - uiState.lastAmbilAt < 5000) {
      return false;
    }
    if (clickTestId("berburu-ambil")) {
      uiState.lastAmbilAt = now;
      return true;
    }
    return false;
  }

  function runAssistTick(snap: BerburuSnapshot | null): void {
    if (!snap || !snap.ready || !snap.state) return;
    const now = Date.now();
    const animals = snap.animals || [];

    // 0. Always dismiss "Lanjut berburu" confirmation modal if autoAmbil or autoHunt is on
    if ((uiState.autoAmbil || uiState.autoHunt) && clickTestId("berburu-lanjut")) {
      uiState.ambilCooldownUntil = now + 46000;
      return;
    }

    // 0b. Full Auto-Hunt state machine
    if (uiState.autoHunt) {
      if (manual.isPaused(now)) {
        if (!manual.isHeld()) setStatus(BERBURU_TEXT.resumingSoon, "wait");
        return;
      }
      const quota = parseDailyQuota(document.querySelector('[data-testid="berburu-buku"]')?.textContent);
      const decision = decideAutoHuntAction(snap, uiState.filter, uiState.lockedId, { quota });
      setStatus(decision.reason, decision.tone);
      // Kunci target hanya berpindah ke target buruan; bangkai/satwa yang dihindari tidak mengganti kunci.
      if (decisionLocksTarget(decision) && decision.target?.i != null) {
        uiState.lockedId = decision.target.i;
      }
      if (decision.type === "stop") {
        setAutoHunt(false, decision.reason, decision.tone);
      } else if (decision.type === "dodge") {
        if (now - uiState.lastDodgeAt > 1500) {
          uiState.lastDodgeAt = now;
          sendAuto({ action: "stopWalk" });
          sendAuto({
            action: "dodge",
            dir: Math.random() < 0.5 ? 1 : -1,
            durationMs: 900,
            targetX: decision.target.x,
            targetZ: decision.target.z
          });
        }
      } else if (decision.type === "ambil") {
        sendAuto({ action: "stopWalk" });
        sendAuto({ action: "stopAim" });
        tryClickAmbil(now);
      } else if (decision.type === "walk") {
        sendAuto({ action: "stopAim" });
        sendAuto({ action: "walk", ...decision.walkOpts });
      } else if (decision.type === "aim_shoot") {
        sendAuto({ action: "stopWalk" });
        const satwaId = decision.target.i;
        if (satwaId !== undefined) sendAuto({ action: "aim", satwaId, zona: "kepala", scope: true, breath: true });
        if (canAutoShoot(snap, decision.target) && now - uiState.lastShotAt > 450) {
          if (clickTestId("berburu-tembak")) {
            uiState.lastShotAt = now;
          }
        }
      } else {
        sendAuto({ action: "stopWalk" });
        sendAuto({ action: "stopAim" });
      }
      return;
    }

    // 1. Anti-Seruduk sidestep
    if (uiState.antiSeruduk) {
      const boar = animals.find((a) => a.keadaan === "seruduk" && a.reachable !== false && (a.dist ?? NaN) < berburuTuning().dangerRetreatDist);
      if (boar && now - uiState.lastDodgeAt > 1600) {
        uiState.lastDodgeAt = now;
        sendCmd({ action: "dodge", dir: Math.random() < 0.5 ? 1 : -1, durationMs: 900, targetX: boar.x, targetZ: boar.z });
      }
    }

    // 2. Auto-Ambil when near dead animal
    if (uiState.autoAmbil && snap.state.ambil) {
      tryClickAmbil(now);
    }

    // 3. Auto-Aim & Auto-Shoot
    if (uiState.autoAim) {
      let target: BerburuAnimal | null = null;
      if (uiState.lockedId != null) {
        target = animals.find((a) => a.i === uiState.lockedId && a.hidup) ?? null;
      }
      if (!target || !target.los) {
        target = selectBestTarget(animals, uiState.filter);
      }
      if (target && target.i !== undefined) {
        uiState.lockedId = target.i;
        sendAuto({ action: "aim", satwaId: target.i, zona: "kepala", scope: true, breath: true });
        if (uiState.autoShoot && canAutoShoot(snap, target) && now - uiState.lastShotAt > 450) {
          if (clickTestId("berburu-tembak")) {
            uiState.lastShotAt = now;
          }
        }
      } else {
        uiState.lockedId = null;
        sendAuto({ action: "stopAim" });
      }
    }
  }

  life.listen<CustomEvent>(window, "ks_berburu_state", (e) => {
    const snap = parseBerburuSnapshot(e.detail);
    uiState.snapshot = snap;
    renderHud();
    runAssistTick(snap);
  });

  // stop(): hentikan jalan/bidik otomatis yang mungkin masih berjalan di dunia halaman.
  life.add(() => {
    if (uiState.autoHunt || uiState.autoAim) {
      sendCmd({ action: "stopWalk" });
      sendCmd({ action: "stopAim" });
    }
  });

  // Kendali manual: WASD/panah menjeda Auto-Buru (dan menghentikan jalan manual), Esc mematikannya.
  // Ketikan di kolom input (mis. form rencana) diabaikan.
  const isTypingTarget = (target: EventTarget | null): boolean =>
    typeof HTMLElement !== "undefined" && target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

  life.listen<KeyboardEvent>(window, "keydown", (e) => {
    if (typeof e.key !== "string" || isTypingTarget(e.target)) return;
    if (e.key === "Escape" && uiState.autoHunt) {
      manual.releaseAll(0);
      setAutoHunt(false, BERBURU_TEXT.stoppedEsc);
      return;
    }
    if (isExtensionUiKeyTarget(e.target)) return; // panah/Space di panel HUD bukan kemudi manual
    if (!manual.press(e.key)) return;
    sendManual({ action: "stopWalk" });
    if (uiState.autoHunt) {
      sendManual({ action: "stopAim" });
      setStatus(BERBURU_TEXT.manualHeld, "wait");
    }
  });
  life.listen<KeyboardEvent>(window, "keyup", (e) => {
    if (typeof e.key === "string") manual.release(e.key, Date.now());
  });
  life.listen(window, "blur", () => manual.releaseAll(Date.now()));

  void loadBerburuConfig();

  if (document.readyState === "loading") {
    life.listen(document, "DOMContentLoaded", createHud);
  } else {
    createHud();
  }
}

/**
 * Jalankan runtime browser fitur ini (dipanggil entrypoint content script). Hanya aktif bila
 * halaman dimuat di /berburu; stop() melepas listener dan mencabut HUD.
 */
export function start(): () => void {
  return startFeature((life) => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    if (!window.location?.pathname?.startsWith("/berburu")) return;
    runRuntime(life);
  });
}
