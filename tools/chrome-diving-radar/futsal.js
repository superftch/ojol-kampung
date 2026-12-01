// KampungSebelah - Sepak Bola / Futsal Radar & Auto-Pilot
// Fitur: Radar Lapangan 2D Live, Auto-Dribble, Auto-Oper, Auto-Tembak (Anti-Melambung), & Auto-Rebut.

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof globalThis !== "undefined") {
    globalThis.__KS_FUTSAL_MODULE = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const FIELD = {
    length: 40,
    width: 20,
    halfLength: 20,
    halfWidth: 10,
    goalHalfWidth: 1.5,
    redRingSeconds: 0.85,
    maxSafeChargeSeconds: 0.58
  };

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  /**
   * Mengonversi vektor arah dunia (wx, wz) ke koordinat joystick relatif kamera (jx, jy).
   * Invers dari: x = kananX * jx - atasX * jy, z = kananZ * jx - atasZ * jy
   */
  function worldDirToJoystick(wx, wz, arahLayar, magnitude = 0.85) {
    const len = Math.hypot(wx, wz);
    if (len < 1e-6) return { jx: 0, jy: 0 };
    const nx = wx / len;
    const nz = wz / len;
    const cam = arahLayar || { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 };
    const rawJx = nx * cam.kananX + nz * cam.kananZ;
    const rawJy = -(nx * cam.atasX + nz * cam.atasZ);
    const jLen = Math.hypot(rawJx, rawJy) || 1;
    return {
      jx: Math.round(((rawJx / jLen) * magnitude) * 1000) / 1000 || 0,
      jy: Math.round(((rawJy / jLen) * magnitude) * 1000) / 1000 || 0
    };
  }

  function pointToSegmentDist(px, pz, ax, az, bx, bz) {
    const abx = bx - ax;
    const abz = bz - az;
    const abLenSq = abx * abx + abz * abz;
    if (abLenSq < 1e-6) return Math.hypot(px - ax, pz - az);
    const t = clamp(((px - ax) * abx + (pz - az) * abz) / abLenSq, 0, 1);
    return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
  }

  function pickBestGoalTarget(state, myTeam, me = null) {
    const targetGoalX = myTeam === 0 ? FIELD.halfLength : -FIELD.halfLength;
    const oppGk = (state.pemain || []).find((p) => p.tim !== myTeam && p.kiper);
    if (!oppGk) {
      return { x: targetGoalX, z: 0 };
    }
    // Evaluasi titik-titik di dalam mulut gawang (bukan kaku mepet tiang ±1.32m),
    // pilih ruang kosong paling terbuka dari jangkauan & arah gerak kiper (2D segmen) serta bebas halangan.
    const oppGkPredX = typeof oppGk.x === "number" ? oppGk.x + (oppGk.vx || 0) * 0.14 : targetGoalX - (myTeam === 0 ? 1.2 : -1.2);
    const oppGkEffZ = clamp(oppGk.z + (oppGk.vz || 0) * 0.18, -1.35, 1.35);
    const candidates = [-0.95, -0.65, -0.35, 0, 0.35, 0.65, 0.95];
    let bestZ = oppGkEffZ >= 0 ? -0.9 : 0.9;
    let bestScore = -Infinity;
    for (const cz of candidates) {
      const clear = !me || isShotLaneClear(state, me, targetGoalX, cz);
      const gkDist = me
        ? pointToSegmentDist(oppGkPredX, oppGkEffZ, me.x, me.z, targetGoalX, cz)
        : Math.abs(cz - oppGkEffZ);
      const postPenalty = Math.max(0, Math.abs(cz) - 0.95) * 0.45;
      const anglePenalty = me ? Math.abs(cz - me.z) * 0.04 : 0;
      const score = (clear ? 5.0 : -5.0) + gkDist * 1.4 - postPenalty - anglePenalty;
      if (score > bestScore) {
        bestScore = score;
        bestZ = cz;
      }
    }
    return { x: targetGoalX, z: bestZ };
  }

  /**
   * Mengecek apakah segmen (ax, az) -> (bx, bz) bebas dari halangan daftar pemain.
   */
  function isSegmentClear(obstacles, ax, az, bx, bz, blockRadius, predictSec = 0, closeRadius = blockRadius) {
    const sx = bx - ax;
    const sz = bz - az;
    const segLenSq = sx * sx + sz * sz;
    if (segLenSq < 1e-6) return true;

    for (const p of obstacles) {
      const ox = p.x + (p.vx || 0) * predictSec;
      const oz = p.z + (p.vz || 0) * predictSec;
      const px = ox - ax;
      const pz = oz - az;
      const t = (px * sx + pz * sz) / segLenSq;
      if (t <= 0.02 || t >= 1.02) continue;
      const projX = ax + t * sx;
      const projZ = az + t * sz;
      const radius = t < 0.22 ? closeRadius : blockRadius;
      if (Math.hypot(ox - projX, oz - projZ) < radius) {
        return false;
      }
    }
    return true;
  }

  /**
   * Mengecek apakah jalur tembakan dari pemain ke titik gawang (goalX, targetZ) bebas dari halangan
   * pemain lain (baik kawan maupun lawan, kecuali kiper).
   */
  function isShotLaneClear(state, me, goalX, targetZ, blockRadius = 0.85) {
    const obstacles = (state.pemain || []).filter((p) => p.id !== me.id && !p.kiper);
    return (
      isSegmentClear(obstacles, me.x, me.z, goalX, targetZ, blockRadius, 0, 0.95) &&
      isSegmentClear(obstacles, me.x, me.z, goalX, targetZ, blockRadius, 0.16, 0.95)
    );
  }

  function isPassLaneClear(state, me, targetX, targetZ, blockRadius = 0.78) {
    const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && (p.huyungT || 0) <= 0);
    return (
      isSegmentClear(opponents, me.x, me.z, targetX, targetZ, blockRadius, 0, 0.55) &&
      isSegmentClear(opponents, me.x, me.z, targetX, targetZ, blockRadius, 0.2, 0.55)
    );
  }

  /**
   * Menghitung vektor arah bidik yang mengompensasi bantu_bidik (28°) dari game.
   * Jika langsung mengarah ke sudut gawang (±1.2m), bantu_bidik menarik tembakan ke tengah gawang.
   * Dengan menggeser sudut bidik ~24-28° dari pusat gawang ke sisi sudut yang dipilih, tembakan benar-benar mengarah ke pojok gawang.
   */
  function computeCornerAimDir(ballX, ballZ, goalX, desiredZ, aimOffsetDeg = 7) {
    const gx = goalX - ballX;
    const gz = desiredZ - ballZ;
    const targetAngle = Math.atan2(gz, gx);
    const signZ = desiredZ >= 0 ? 1 : -1;
    const clampedOffsetDeg = clamp(aimOffsetDeg, 0, 9.0);
    const aimOffsetRad = (clampedOffsetDeg * Math.PI) / 180;
    const angle = targetAngle + signZ * Math.sign(gx || 1) * aimOffsetRad;
    let dx = Math.cos(angle);
    let dz = Math.sin(angle);
    if (Math.abs(dx) > 0.1 && Math.sign(dx) === Math.sign(gx || 1)) {
      const zAtGoal = ballZ + gx * (dz / dx);
      const maxGoalZ = Math.abs(ballZ) > 1.5 ? 1.35 : 1.58;
      if (Math.abs(zAtGoal) > maxGoalZ) {
        const clampedZ = clamp(zAtGoal, -maxGoalZ, maxGoalZ);
        const len = Math.hypot(gx, clampedZ - ballZ) || 1;
        dx = gx / len;
        dz = (clampedZ - ballZ) / len;
      }
    }
    return { dx, dz };
  }

  /**
   * Menghitung parameter balistik tembakan (tinggi terhadap mistar 2.0m & sebaran melenceng)
   * agar tembakan selalu on-target masuk gawang (±1.5m lebar, <1.80m tinggi) tanpa terbuang keluar.
   */
  function computeBallisticShotParams(distToGoal, stamina, rawChargeMs) {
    const stam = clamp(stamina ?? 1, 0, 1);
    const stamFactor = stam < 0.3 ? 0.78 + 0.22 * (stam / 0.3) : 1;
    let chargeMs = clamp(Math.round(rawChargeMs), 150, 680);

    for (let i = 0; i < 6; i++) {
      const s = clamp(chargeMs / (FIELD.redRingSeconds * 1000), 0.15, 1);
      const vHoriz = (12 + 13 * s) * stamFactor;
      const vy0 = 1.4 + 2.4 * s + 0.6 * (1 - stam) + 0.35; // +0.35 worst-case RNG
      const tFlight = distToGoal / Math.max(6, vHoriz * 0.96);
      const yAtGoal = 0.11 + vy0 * tFlight - 0.5 * 9.8 * tFlight * tFlight;
      if (yAtGoal <= 1.78 || chargeMs <= 180) break;
      chargeMs = Math.max(180, chargeMs - 55);
    }

    const sFinal = clamp(chargeMs / (FIELD.redRingSeconds * 1000), 0.15, 1);
    const melencengDeg = 1.2 + 2.4 * sFinal * sFinal + 4.5 * (1 - stam);
    const lateralSpread = distToGoal * Math.sin((melencengDeg * Math.PI) / 180);
    // Lebar bersih gawang = 1.5m - 0.11m (bola) - 0.045m (tiang) = 1.345m; kompensasi bantu_bidik ringan (4.5°–8.5°)
    const safeGoalZ = clamp(1.12 - lateralSpread * 0.68, 0.76, 1.08);
    const aimOffsetDeg = clamp((safeGoalZ / 1.12) * 8.5, 4.5, 8.5);
    return { chargeMs, aimOffsetDeg, safeGoalZ, melencengDeg };
  }

  /**
   * Memilih variasi tembakan berdasarkan jarak, posisi & gerak kiper lawan, serta stamina:
   * - Jarak dekat (<= 4.0m): Quick Tap (reflek cepat sebelum kiper/bek menutup)
   * - Jarak menengah (4.0 - 7.4m): Top Shelf cepat & terukur ke pojok aman
   * - Jarak > 7.4m: Top Corner / Placed dengan kompensasi sebaran & mistar
   */
  function selectShotVariation(state, me, distToGoal, goalTarget, options = {}) {
    const myTeam = me.tim;
    const oppGk = (state.pemain || []).find((p) => p.tim !== myTeam && p.kiper);
    const rng = typeof options.rng === "function" ? options.rng : Math.random;
    const jitterDeg = (rng() - 0.5) * 1.4;
    const jitterMs = Math.round((rng() - 0.5) * 24);

    let targetZ = goalTarget.z;
    // Wrong-foot hanya jika kiper masih di tengah (|z| < 0.35); tembak ke ruang bersih (-0.90 / +0.90) bukan mepet tiang
    if (oppGk && Math.abs(oppGk.z || 0) < 0.35 && Math.abs(oppGk.vz || 0) > 0.9) {
      targetZ = oppGk.vz > 0 ? -0.9 : 0.9;
    }

    let shotType = "Top Corner";
    let rawChargeMs = 330;

    if (distToGoal <= 4.0) {
      shotType = "Quick Tap";
      rawChargeMs = 170 + Math.round(distToGoal * 10) + jitterMs;
    } else if (distToGoal <= 7.4) {
      shotType = "Top Shelf";
      rawChargeMs = 230 + Math.round((distToGoal - 4.0) * 18) + jitterMs;
    } else if (distToGoal <= 10.5) {
      const isPower = (me.stamina ?? 1) > 0.42;
      shotType = isPower ? "Top Corner" : "Placed";
      rawChargeMs = (isPower ? 295 + Math.round((distToGoal - 7.4) * 18) : 275) + jitterMs;
    } else {
      shotType = "Power Rocket";
      rawChargeMs = Math.round(400 + distToGoal * 8) + jitterMs;
    }

    const ballistic = computeBallisticShotParams(distToGoal, me.stamina ?? 1, rawChargeMs);
    const desiredDeg = (Math.abs(targetZ) / 1.12) * 8.5;
    const baseDeg = Math.min(desiredDeg, ballistic.aimOffsetDeg);
    return {
      shotType,
      targetZ,
      aimOffsetDeg: baseDeg < 0.5 ? 0 : clamp(baseDeg + jitterDeg, 0, 8.5),
      chargeMs: ballistic.chargeMs
    };
  }

  function evaluateTeammates(state, me, attackDir, options = {}) {
    const players = state.pemain || [];
    const teammates = players.filter((p) => p.tim === me.tim && p.id !== me.id && !p.kiper);
    const opponents = players.filter((p) => p.tim !== me.tim && (p.huyungT || 0) <= 0);
    const minForward = options.allowBackPass ? -4.0 : -2.0;

    const ranked = [];
    for (const mate of teammates) {
      const forwardGain = (mate.x - me.x) * attackDir;
      if (forwardGain < minForward) continue;

      const distToMate = Math.hypot(mate.x - me.x, mate.z - me.z);
      if (distToMate < 2.0 || distToMate > 18.5) continue;

      const leadX = clamp(mate.x + (mate.vx || 0) * 0.22, -FIELD.halfLength + 1, FIELD.halfLength - 1);
      const leadZ = clamp(mate.z + (mate.vz || 0) * 0.22, -FIELD.halfWidth + 1, FIELD.halfWidth - 1);

      let minOppDist = Infinity;
      for (const opp of opponents) {
        const dNow = Math.hypot(opp.x - leadX, opp.z - leadZ);
        const dPred = Math.hypot(opp.x + (opp.vx || 0) * 0.22 - leadX, opp.z + (opp.vz || 0) * 0.22 - leadZ);
        const d = Math.min(dNow, dPred);
        if (d < minOppDist) minOppDist = d;
      }

      const laneClear = isPassLaneClear(state, me, leadX, leadZ, 0.78);
      const score =
        forwardGain * 1.35 +
        Math.min(minOppDist, 7.0) * 2.1 -
        distToMate * 0.22 +
        (laneClear ? 3.5 : -6.0);

      ranked.push({ mate, score, forwardGain, minOppDist, distToMate, laneClear, leadX, leadZ });
    }

    ranked.sort((a, b) => b.score - a.score);
    return ranked;
  }

  function findOpenTeammate(state, me, attackDir, options = {}) {
    return evaluateTeammates(state, me, attackDir, options)[0]?.mate || null;
  }

  function chooseHighPotentialShotPocket(state, me, goalTarget, attackDir, oppGk) {
    const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && !p.kiper && (p.huyungT || 0) <= 0);
    const oppGkPredZ = oppGk ? clamp(oppGk.z + (oppGk.vz || 0) * 0.2, -1.35, 1.35) : 0;
    const oppSideSign = me.z >= 0 ? -1 : 1;

    const pockets = [
      { x: goalTarget.x - attackDir * 5.2, z: clamp(me.z * 0.2, -1.2, 1.2), bonus: 1.2 },
      { x: goalTarget.x - attackDir * 5.0, z: oppSideSign * 1.5, bonus: 1.0 },
      { x: goalTarget.x - attackDir * 4.8, z: oppSideSign * 2.8, bonus: -0.2 },
      { x: goalTarget.x - attackDir * 5.4, z: -oppSideSign * 1.8, bonus: -0.6 }
    ];

    let best = pockets[0];
    let bestScore = -Infinity;

    for (const p of pockets) {
      const px = clamp(p.x, -FIELD.halfLength + 2.0, FIELD.halfLength - 2.0);
      const pz = clamp(p.z, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);

      let minOppDist = Infinity;
      for (const opp of opponents) {
        const ox = opp.x + (opp.vx || 0) * 0.18;
        const oz = opp.z + (opp.vz || 0) * 0.18;
        const d = Math.hypot(ox - px, oz - pz);
        if (d < minOppDist) minOppDist = d;
      }

      const pathClear = isSegmentClear(opponents, me.x, me.z, px, pz, 0.78, 0);
      const gkPredX = oppGk ? oppGk.x + (oppGk.vx || 0) * 0.14 : goalTarget.x;
      const hasOpenCorner = [-0.95, 0.95].some((cz) => {
        const gkFree =
          !oppGk ||
          (Math.abs(cz - oppGkPredZ) >= 0.48 &&
            pointToSegmentDist(gkPredX, oppGkPredZ, px, pz, goalTarget.x, cz) >= 0.65);
        const laneOpen = isSegmentClear(opponents, px, pz, goalTarget.x, cz, 0.75, 0);
        return gkFree && laneOpen;
      });
      const gkDist = oppGk ? Math.hypot(oppGk.x - px, oppGk.z - pz) : Infinity;
      const gkSafePenalty = gkDist < 2.4 ? (2.4 - gkDist) * 8.0 : 0;
      const awayFromGkBonus = oppGk && Math.sign(pz || 1) !== Math.sign(oppGkPredZ || 1) ? 1.1 : 0;
      const travelDist = Math.hypot(px - me.x, pz - me.z);

      const score =
        (hasOpenCorner ? 6.0 : -2.0) +
        (pathClear ? 3.2 : -3.5) +
        Math.min(minOppDist, 3.2) * 1.6 +
        awayFromGkBonus +
        p.bonus -
        travelDist * 0.35 -
        gkSafePenalty;

      if (score > bestScore) {
        bestScore = score;
        best = { x: px, z: pz };
      }
    }
    return best;
  }

  function evaluateDribbleHeading(state, me, goalTarget, attackDir, options = {}) {
    const isRepositioning = Boolean(options.isRepositioning);
    const hasPrevMove =
      typeof options.prevMoveX === "number" &&
      typeof options.prevMoveZ === "number" &&
      Math.hypot(options.prevMoveX, options.prevMoveZ) > 0.1;
    const prevLen = hasPrevMove ? Math.hypot(options.prevMoveX, options.prevMoveZ) : 1;
    const prevUx = hasPrevMove ? options.prevMoveX / prevLen : 0;
    const prevUz = hasPrevMove ? options.prevMoveZ / prevLen : 0;
    const dxGoal = goalTarget.x - me.x;
    const dzGoal = goalTarget.z - me.z;
    const distToGoal = Math.hypot(dxGoal, dzGoal) || 1;
    const goalDirX = dxGoal / distToGoal;
    const goalDirZ = dzGoal / distToGoal;
    const goalAngle = Math.atan2(goalDirZ, goalDirX);

    const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && (p.huyungT || 0) <= 0);
    const oppGk = opponents.find((p) => p.kiper);
    const fieldOpps = opponents.filter((p) => !p.kiper);
    const teammates = (state.pemain || []).filter((p) => p.tim === me.tim && p.id !== me.id && !p.kiper);
    const oppGoalX = me.tim === 0 ? FIELD.halfLength : -FIELD.halfLength;

    let nearestOppDist = Infinity;
    let hasFrontThreat = false;
    let frontThreatCount = 0;
    for (const opp of opponents) {
      const toOppX = opp.x - me.x;
      const toOppZ = opp.z - me.z;
      const d = Math.hypot(toOppX, toOppZ);
      if (d < nearestOppDist) nearestOppDist = d;
      if (d < 4.4 && ((toOppX / (d || 1)) * goalDirX + (toOppZ / (d || 1)) * goalDirZ) > -0.2) {
        hasFrontThreat = true;
        if (!opp.kiper) frontThreatCount++;
      }
    }

    const multiTrap = frontThreatCount >= 2;
    const candidateDegs =
      isRepositioning || multiTrap
        ? [0, 22, -22, 44, -44, 68, -68, 95, -95, 125, -125, 155, -155]
        : [0, 22, -22, 44, -44];
    let best = null;

    for (const deg of candidateDegs) {
      const ang = goalAngle + (deg * Math.PI) / 180;
      const ux = Math.cos(ang);
      const uz = Math.sin(ang);

      const p0x = clamp(me.x + ux * 0.78, -FIELD.halfLength, FIELD.halfLength);
      const p0z = clamp(me.z + uz * 0.78, -FIELD.halfWidth, FIELD.halfWidth);
      const p1x = clamp(me.x + ux * 1.48, -FIELD.halfLength, FIELD.halfLength);
      const p1z = clamp(me.z + uz * 1.48, -FIELD.halfWidth, FIELD.halfWidth);
      const p2x = clamp(me.x + ux * 2.95, -FIELD.halfLength, FIELD.halfLength);
      const p2z = clamp(me.z + uz * 2.95, -FIELD.halfWidth, FIELD.halfWidth);

      let score = isRepositioning
        ? (ux * goalDirX + uz * goalDirZ) * 3.4 - ux * attackDir * 0.6
        : ux * attackDir * 3.4 + (ux * goalDirX + uz * goalDirZ) * 3.0;

      if (distToGoal < 14) {
        score -= Math.abs(p2z) * 0.08;
      }

      if (Math.abs(me.z + uz * 2.95) > FIELD.halfWidth - 1.15) {
        score -= 10 * (Math.abs(me.z + uz * 2.95) - (FIELD.halfWidth - 1.15));
      }
      if (p2x * attackDir < -FIELD.halfLength + 1.4) {
        score -= 7.0;
      }
      // Cegah menggiring ke garis belakang gawang lawan (out bola kiper) terutama di posisi sayap/sudut sempit
      const rawP1x = me.x + ux * 1.48;
      const rawP2x = me.x + ux * 2.95;
      if (rawP1x * attackDir > FIELD.halfLength - 1.35 && (isRepositioning || Math.abs(p1z) > FIELD.goalHalfWidth + 0.3)) {
        score -= 14;
      }
      if (rawP2x * attackDir > FIELD.halfLength - 0.8 && (isRepositioning || Math.abs(p2z) > FIELD.goalHalfWidth + 0.45)) {
        score -= 10;
      }

      let minOppD0 = Infinity;
      const d0Lim = multiTrap ? 1.24 : 1.16;
      const d1Lim = multiTrap ? 1.28 : 1.18;
      for (const opp of fieldOpps) {
        // Prediksi ketat saat duel 1v1; tambah p2 hanya saat dikepung 2+ lawan
        const ox0 = opp.x + (opp.vx || 0) * 0.12;
        const oz0 = opp.z + (opp.vz || 0) * 0.12;
        const ox1 = opp.x + (opp.vx || 0) * 0.22;
        const oz1 = opp.z + (opp.vz || 0) * 0.22;
        const ox2 = opp.x + (opp.vx || 0) * 0.42;
        const oz2 = opp.z + (opp.vz || 0) * 0.42;
        const d0 = Math.hypot(p0x - ox0, p0z - oz0);
        const d1 = Math.hypot(p1x - ox1, p1z - oz1);
        const d2 = Math.hypot(p2x - ox2, p2z - oz2);
        if (d0 < minOppD0) minOppD0 = d0;

        // Jika lawan sedang cooldown rebut (jedaRebut > 0.25s), berani terobos duel
        const riskScale = (opp.jedaRebut || 0) > 0.25 ? 0.3 : 1.0;

        if (d0 < d0Lim) score -= 26 * riskScale * (d0Lim - d0);
        if (d1 < d1Lim) score -= 14 * riskScale * (d1Lim - d1);
        if (multiTrap && d2 < 1.45) score -= 5.0 * riskScale * (1.45 - d2);

        if ((opp.rebutT || 0) > 0) {
          const dLunge = Math.hypot(p0x - ox0, p0z - oz0);
          if (dLunge < 1.48) score -= 18 * (1.48 - dLunge);
        }
      }

      // Hindari menabrak kawan sendiri di jalur dribble agar tidak terhalang saat mau menembak
      for (const tm of teammates) {
        const tx0 = tm.x + (tm.vx || 0) * 0.14;
        const tz0 = tm.z + (tm.vz || 0) * 0.14;
        const dt0 = Math.hypot(p0x - tx0, p0z - tz0);
        if (dt0 < 1.05) score -= 10 * (1.05 - dt0);
      }

      if (!isRepositioning && nearestOppDist < 3.0 && Math.abs(deg) >= 22 && Math.abs(deg) <= 44 && minOppD0 >= 1.2) {
        score += 1.6;
      }
      if (!isRepositioning && !multiTrap && Math.abs(deg) >= 68) {
        score -= Math.abs(deg) >= 95 ? 8.5 : 4.2;
      }

      if (oppGk) {
        const inBox0 = Math.hypot(p0x - oppGoalX, p0z) < 6.4;
        const inBox1 = Math.hypot(p1x - oppGoalX, p1z) < 6.4;
        const inBox2 = Math.hypot(p2x - oppGoalX, p2z) < 6.4;
        const gkPredX = oppGk.x + (oppGk.vx || 0) * 0.16;
        const gkPredZ = oppGk.z + (oppGk.vz || 0) * 0.16;
        if (inBox0) {
          const dGk0 = Math.hypot(p0x - gkPredX, p0z - gkPredZ);
          if (dGk0 < 2.15) score -= 32 * (2.15 - dGk0);
        }
        if (inBox1) {
          const dGk1 = Math.hypot(p1x - gkPredX, p1z - gkPredZ);
          if (dGk1 < 2.25) score -= 24 * (2.25 - dGk1);
        }
        if (inBox2) {
          const dGk2 = Math.hypot(p2x - gkPredX, p2z - gkPredZ);
          if (dGk2 < 1.85) score -= 12 * (1.85 - dGk2);
        }
      }

      if (typeof me.arah === "number") {
        score += 0.6 * (Math.cos(me.arah) * ux + Math.sin(me.arah) * uz);
      }
      if (hasPrevMove) {
        score += 2.2 * (prevUx * ux + prevUz * uz);
      }

      // Hindari memutar arah mundur saat duel (kecuali sedang sengaja mundur/tarik ke tengah cari posisi tembak)
      if (!isRepositioning && Math.abs(deg) > 95 && nearestOppDist < 3.5) {
        score -= 6.0;
      }

      if (!best || score > best.score) {
        best = { moveX: ux, moveZ: uz, deg, score };
      }
    }

    const chosen = best || { moveX: goalDirX, moveZ: goalDirZ, deg: 0, score: 0 };
    const isJuking =
      (hasFrontThreat && nearestOppDist < 4.4) ||
      (nearestOppDist < 2.6 && Math.abs(chosen.deg) >= 20);

    return {
      moveX: chosen.moveX,
      moveZ: chosen.moveZ,
      angleDiffDeg: chosen.deg,
      nearestOppDist,
      isJuking
    };
  }

  function getTeammateSlotInfo(state, me, excludeIds = []) {
    const excludeSet = new Set(excludeIds);
    const active = (state.pemain || []).filter(
      (p) => p.tim === me.tim && !p.kiper && !excludeSet.has(p.id) && ((p.huyungT || 0) <= 0 || p.id === me.id)
    );
    active.sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
    const slotIdx = Math.max(0, active.findIndex((p) => p.id === me.id));
    const others = (state.pemain || []).filter(
      (p) => p.tim === me.tim && p.id !== me.id && !p.kiper && !excludeSet.has(p.id)
    );
    return {
      slotIdx,
      slotCount: Math.max(1, active.length),
      others
    };
  }

  function applyTeammateSeparation(state, me, decision) {
    if (!decision || !state || !me) return decision;
    const offballRoles = new Set(["support", "intercept", "chase", "contain", "reset"]);
    if (!offballRoles.has(decision.role)) return decision;

    const teammates = (state.pemain || []).filter(
      (p) => p.tim === me.tim && p.id !== me.id && !p.kiper && (p.huyungT || 0) <= 0
    );
    if (teammates.length === 0) return decision;

    const SEPARATION_RADIUS = 2.2;
    const HOLD_SEPARATION_RADIUS = 1.65;
    let repX = 0;
    let repZ = 0;
    let minTmDist = Infinity;
    let nearestTm = null;

    for (const tm of teammates) {
      const tx = tm.x + (tm.vx || 0) * 0.12;
      const tz = tm.z + (tm.vz || 0) * 0.12;
      const dxPred = me.x - tx;
      const dzPred = me.z - tz;
      const dPred = Math.hypot(dxPred, dzPred);
      const dxCur = me.x - tm.x;
      const dzCur = me.z - tm.z;
      const dCur = Math.hypot(dxCur, dzCur);
      const effDist = Math.min(dPred, dCur);

      if (effDist < minTmDist) {
        minTmDist = effDist;
        nearestTm = tm;
      }

      if (effDist < SEPARATION_RADIUS) {
        let ux;
        let uz;
        if (effDist < 0.05) {
          const ang = ((me.id > tm.id ? 1 : -1) * Math.PI) / 4 + ((me.id || 0) % 4) * (Math.PI / 2);
          ux = Math.cos(ang);
          uz = Math.sin(ang);
        } else if (dCur <= dPred) {
          ux = dxCur / dCur;
          uz = dzCur / dCur;
        } else {
          ux = dxPred / dPred;
          uz = dzPred / dPred;
        }
        const weight =
          Math.pow((SEPARATION_RADIUS - effDist) / SEPARATION_RADIUS, 1.35) * (effDist < 1.25 ? 2.6 : 1.4);
        repX += ux * weight;
        repZ += uz * weight;
      }
    }

    if (repX === 0 && repZ === 0) return decision;

    const desLen = Math.hypot(decision.moveX, decision.moveZ);
    if (desLen < 1e-4) {
      if (minTmDist < HOLD_SEPARATION_RADIUS) {
        return {
          ...decision,
          moveX: repX,
          moveZ: repZ
        };
      }
      return decision;
    }

    const desX = decision.moveX / desLen;
    const desZ = decision.moveZ / desLen;
    let outX = desX + repX * 1.15;
    let outZ = desZ + repZ * 1.15;

    if (nearestTm && minTmDist < 1.25) {
      const toTmX = nearestTm.x - me.x;
      const toTmZ = nearestTm.z - me.z;
      if (desX * toTmX + desZ * toTmZ > 0) {
        const sideSign = (me.id || 0) % 2 === 0 ? 1 : -1;
        outX += -desZ * sideSign * 0.9;
        outZ += desX * sideSign * 0.9;
      }
    }

    const outLen = Math.hypot(outX, outZ) || 1;
    const scale = Math.max(1, desLen);
    return {
      ...decision,
      moveX: (outX / outLen) * scale,
      moveZ: (outZ / outLen) * scale
    };
  }

  function chooseSupportPosition(state, me, owner, attackDir, options = {}) {
    const primaryX = clamp(owner.x + attackDir * 6.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5);
    const primaryZ = owner.z >= 0 ? -4.5 : 4.5;
    const candidates = [
      { x: primaryX, z: primaryZ, bonus: 0.4 },
      { x: clamp(owner.x + attackDir * 5.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? 5.2 : -5.2, bonus: 0 },
      { x: clamp(owner.x + attackDir * 10.0, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? -5.8 : 5.8, bonus: 0.1 },
      { x: clamp(owner.x + attackDir * 3.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: 0, bonus: -0.2 },
      { x: clamp(owner.x - attackDir * 3.2, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? -4.2 : 4.2, bonus: -0.8 },
      { x: clamp(owner.x + attackDir * 9.5, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5), z: owner.z >= 0 ? 4.8 : -4.8, bonus: -0.1 }
    ];

    const opponents = (state.pemain || []).filter((p) => p.tim !== me.tim && (p.huyungT || 0) <= 0);
    const slotInfo = getTeammateSlotInfo(state, me, [owner.id]);
    const otherTeammates = slotInfo.others;
    const hasMultiSupport = otherTeammates.length > 0;
    const preferredIdx = slotInfo.slotIdx % candidates.length;

    let bestSpot = candidates[0];
    let bestScore = -Infinity;
    const hasPrevTarget = typeof options.prevTargetX === "number" && typeof options.prevTargetZ === "number";

    for (let idx = 0; idx < candidates.length; idx++) {
      const c = candidates[idx];
      let minOpp = Infinity;
      for (const opp of opponents) {
        const d = Math.hypot(opp.x - c.x, opp.z - c.z);
        if (d < minOpp) minOpp = d;
      }
      const laneClear = isSegmentClear(opponents, owner.x, owner.z, c.x, c.z, 0.9, 0);
      if (!hasMultiSupport && idx === 0 && minOpp >= 2.8 && laneClear) {
        return c;
      }
      const distFromMe = Math.hypot(c.x - me.x, c.z - me.z);
      const prevBonus =
        hasPrevTarget && Math.hypot(c.x - options.prevTargetX, c.z - options.prevTargetZ) < 1.6 ? 1.2 : 0;

      let teammatePenalty = 0;
      if (hasMultiSupport) {
        let minTmDist = Infinity;
        let spotClaimed = false;
        for (const tm of otherTeammates) {
          const tx = tm.x + (tm.vx || 0) * 0.25;
          const tz = tm.z + (tm.vz || 0) * 0.25;
          const dCur = Math.hypot(tm.x - c.x, tm.z - c.z);
          const dPred = Math.hypot(tx - c.x, tz - c.z);
          const d = Math.min(dCur, dPred);
          if (d < minTmDist) minTmDist = d;

          const tmSpeed = Math.hypot(tm.vx || 0, tm.vz || 0);
          const tmApproachCos =
            tmSpeed > 0.4 && dCur > 0.1
              ? ((tm.vx || 0) / tmSpeed) * ((c.x - tm.x) / dCur) + ((tm.vz || 0) / tmSpeed) * ((c.z - tm.z) / dCur)
              : 0;
          const tmCloserOrPriority = dCur + 0.6 < distFromMe || (Math.abs(dCur - distFromMe) <= 0.6 && tm.id < me.id);
          if (tmCloserOrPriority && (dCur < 2.8 || tmApproachCos > 0.45)) {
            spotClaimed = true;
          }
        }
        if (minTmDist < 3.4) {
          teammatePenalty += (3.4 - minTmDist) * 5.5;
        }
        if (spotClaimed) {
          teammatePenalty += 7.5;
        }
      }

      const slotAffinity = hasMultiSupport
        ? idx === preferredIdx
          ? 2.4
          : idx === (preferredIdx + 1) % candidates.length
            ? 0.8
            : 0
        : 0;

      const score =
        Math.min(minOpp, 6.5) * 1.8 +
        (laneClear ? 3.0 : -4.0) -
        distFromMe * 0.15 +
        c.bonus +
        prevBonus +
        slotAffinity -
        teammatePenalty;
      if (score > bestScore) {
        bestScore = score;
        bestSpot = c;
      }
    }
    return bestSpot;
  }

  function choosePassCutPosition(state, me, owner, bola, attackDir) {
    const srcX = bola.x;
    const srcZ = bola.z;
    const ownGoalX = me.tim === 0 ? -FIELD.halfLength : FIELD.halfLength;
    const receivers = (state.pemain || []).filter(
      (p) =>
        p.tim !== me.tim &&
        !p.kiper &&
        (!owner || p.id !== owner.id) &&
        (p.huyungT || 0) <= 0
    );
    const slotInfo = getTeammateSlotInfo(state, me);
    const otherTeammates = slotInfo.others.filter((p) => (p.huyungT || 0) <= 0);

    let bestTarget = null;
    let bestScore = -Infinity;

    for (const r of receivers) {
      const distToOwnGoal = Math.hypot(r.x - ownGoalX, r.z);
      let nearestTmDist = Infinity;
      let receiverClaimed = false;
      const myDistToR = Math.hypot(me.x - r.x, me.z - r.z);
      for (const tm of otherTeammates) {
        const d = Math.hypot(tm.x - r.x, tm.z - r.z);
        if (d < nearestTmDist) nearestTmDist = d;
        if (d < 4.5 && (d + 0.8 < myDistToR || (Math.abs(d - myDistToR) <= 0.8 && tm.id < me.id))) {
          receiverClaimed = true;
        }
      }
      const laneOpen = isSegmentClear(otherTeammates, srcX, srcZ, r.x, r.z, 0.85, 0);
      const forwardThreat = Math.max(0, (ownGoalX - r.x) * -attackDir);
      const score =
        (laneOpen ? 4.5 : 0) -
        distToOwnGoal * 0.65 +
        Math.min(nearestTmDist, 6.0) * 0.7 +
        forwardThreat * 0.12 -
        (receiverClaimed ? 6.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestTarget = r;
      }
    }

    let cutX;
    let cutZ;
    let targetOppId = null;

    if (bestTarget) {
      const vx = bestTarget.x - srcX;
      const vz = bestTarget.z - srcZ;
      const segLenSq = vx * vx + vz * vz;
      let t = 0.44;
      if (segLenSq > 0.25) {
        const proj = ((me.x - srcX) * vx + (me.z - srcZ) * vz) / segLenSq;
        t = clamp(proj, 0.3, 0.65);
      }
      const goalNudgeX = ownGoalX > srcX ? 0.35 : -0.35;
      cutX = clamp(srcX + vx * t + goalNudgeX, -FIELD.halfLength + 1.8, FIELD.halfLength - 1.8);
      cutZ = clamp(srcZ + vz * t, -FIELD.halfWidth + 1.2, FIELD.halfWidth - 1.2);
      targetOppId = bestTarget.id;
    } else {
      // Fallback bila hanya ada 1 lawan lapangan: tutup koridor tengah menuju gawang sendiri
      cutX = clamp(srcX * 0.6 + ownGoalX * 0.4, -FIELD.halfLength + 2.5, FIELD.halfLength - 2.5);
      cutZ = clamp(srcZ * 0.55, -4.5, 4.5);
    }

    if (otherTeammates.length > 0) {
      // Tentukan peringkat interceptor di antara rekan yang tidak paling dekat dengan bola
      let nearestBallTm = me;
      let nearestBallDist = Math.hypot(bola.x - me.x, bola.z - me.z);
      for (const tm of otherTeammates) {
        const d = Math.hypot(bola.x - tm.x, bola.z - tm.z);
        if (d < nearestBallDist - 0.1 || (Math.abs(d - nearestBallDist) <= 0.1 && tm.id < nearestBallTm.id)) {
          nearestBallDist = d;
          nearestBallTm = tm;
        }
      }
      const interceptors = [me, ...otherTeammates]
        .filter((p) => p.id !== nearestBallTm.id)
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
      const interceptorRank = Math.max(0, interceptors.findIndex((p) => p.id === me.id));

      if (interceptorRank === 1) {
        // Cover tengah di depan kotak penalti sendiri
        cutX = clamp(srcX * 0.45 + ownGoalX * 0.55, -FIELD.halfLength + 2.8, FIELD.halfLength - 2.8);
        cutZ = clamp(srcZ >= 0 ? -2.2 : 2.2, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
      } else if (interceptorRank >= 2) {
        // Jaga sisi lemah / koridor sayap berlawanan agar 4 pemain tidak menumpuk
        const wingSign = interceptorRank % 2 === 0 ? (srcZ >= 0 ? -1 : 1) : (srcZ >= 0 ? 1 : -1);
        cutX = clamp(srcX * 0.65 + ownGoalX * 0.35 + (interceptorRank - 2) * attackDir * 2.0, -FIELD.halfLength + 2.8, FIELD.halfLength - 2.8);
        cutZ = clamp(wingSign * 5.2, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
      }
    }

    return {
      x: cutX,
      z: cutZ,
      targetOppId
    };
  }

  function angleCosToFacing(owner, me) {
    if (!owner || typeof owner.arah !== "number") return 1;
    const angleFromOwnerToMe = Math.atan2(me.z - owner.z, me.x - owner.x);
    let diff = (angleFromOwnerToMe - owner.arah) % (2 * Math.PI);
    if (diff > Math.PI) diff -= 2 * Math.PI;
    if (diff < -Math.PI) diff += 2 * Math.PI;
    return Math.cos(diff);
  }

  function createBallProtectionTracker() {
    return {
      prevPemilik: -1,
      lastRawLindungT: null,
      nativeLindungActive: false,
      protectionUntilMs: 0
    };
  }

  /**
   * Snapshot server di client live tidak selalu menyinkronkan/mendekrementasikan bola.lindungT
   * sehingga nilainya bisa macet di 0.8 (inisialisasi kickoff). Fungsi ini melacak perubahan
   * pemilik bola di sisi client dan otomatis beralih ke nilai native jika lindungT berubah.
   */
  function updateBallProtectionTracker(tracker, state, nowMs) {
    const rawLindung = typeof state?.bola?.lindungT === "number" ? state.bola.lindungT : 0;
    const pemilik = typeof state?.bola?.pemilik === "number" ? state.bola.pemilik : -1;
    const fase = state?.fase || "main";

    if (tracker.lastRawLindungT !== null && rawLindung !== tracker.lastRawLindungT) {
      tracker.nativeLindungActive = true;
    }
    tracker.lastRawLindungT = rawLindung;

    if (fase !== "main") {
      tracker.protectionUntilMs = nowMs + 800;
    } else if (pemilik !== tracker.prevPemilik) {
      tracker.protectionUntilMs = pemilik >= 0 ? nowMs + 650 : 0;
    }
    tracker.prevPemilik = pemilik;

    if (tracker.nativeLindungActive) {
      return Math.max(0, rawLindung);
    }
    if (rawLindung <= 0) {
      return 0;
    }
    return Math.max(0, (tracker.protectionUntilMs - nowMs) / 1000);
  }

  function computeFutsalDecision(state, myId, options = {}) {
    const idle = {
      role: "idle",
      actionLabel: "Menunggu bola",
      moveX: 0,
      moveZ: 0,
      kencang: false,
      kick: null,
      chargeMs: 0,
      targetX: 0,
      targetZ: 0
    };

    if (!state || !state.bola || !Array.isArray(state.pemain) || myId < 0) {
      return idle;
    }

    const me = state.pemain.find((p) => p.id === myId) || state.pemain[myId];
    if (!me) return idle;

    if (state.fase === "gol") {
      const slotInfo = getTeammateSlotInfo(state, me);
      let resetTargetX = 0;
      let resetTargetZ = 0;
      if (slotInfo.slotCount > 1) {
        const ang = (slotInfo.slotIdx / slotInfo.slotCount) * Math.PI * 2;
        resetTargetX = Math.round(Math.cos(ang) * 1.8 * 100) / 100;
        resetTargetZ = Math.round(Math.sin(ang) * 1.8 * 100) / 100;
      }
      const dxCenter = resetTargetX - me.x;
      const dzCenter = resetTargetZ - me.z;
      const distCenter = Math.hypot(dxCenter, dzCenter);
      if (distCenter > 0.8) {
        return applyTeammateSeparation(state, me, {
          role: "reset",
          actionLabel: "⚽ GOL! Kembali ke tengah",
          moveX: dxCenter,
          moveZ: dzCenter,
          kencang: false,
          kick: null,
          chargeMs: 0,
          targetX: resetTargetX,
          targetZ: resetTargetZ
        });
      }
      return { ...idle, actionLabel: "⚽ GOL! Siap kickoff" };
    }

    if (state.fase !== "main") {
      return { ...idle, actionLabel: `Fase: ${state.fase || "-"}` };
    }

    const myTeam = me.tim;
    const attackDir = myTeam === 0 ? 1 : -1;
    const bola = state.bola;
    const opponents = state.pemain.filter((p) => p.tim !== myTeam);

    let nearestOpp = null;
    let nearestOppDist = Infinity;
    for (const opp of opponents) {
      const d = Math.hypot(opp.x - me.x, opp.z - me.z);
      if (d < nearestOppDist) {
        nearestOppDist = d;
        nearestOpp = opp;
      }
    }

    const style = options.style ?? "solo"; // "solo" | "team"
    const lagCompSec = clamp(((options.lagMs ?? 16) - 16) / 1000, 0, 0.14);

    // 1. Saya sedang memegang bola
    if (bola.pemilik === me.id) {
      const goalTarget = pickBestGoalTarget(state, myTeam, me);
      const dxGoal = goalTarget.x - me.x;
      const dzGoal = goalTarget.z - me.z;
      const distToGoal = Math.hypot(dxGoal, dzGoal);
      const dxFromGoalLine = (goalTarget.x - me.x) * attackDir;
      const shotAngleRad = Math.atan2(Math.abs(me.z), Math.max(0.4, dxFromGoalLine));
      const maxAngleDeg = distToGoal > 4.2 ? 50 : 62;
      const goodShotAngle = dxFromGoalLine >= 1.4 && shotAngleRad <= (maxAngleDeg * Math.PI) / 180;

      const frontThreats = opponents.filter(
        (opp) => !opp.kiper && (opp.huyungT || 0) <= 0 && Math.hypot(opp.x - me.x, opp.z - me.z) < 2.6
      ).length;
      const isTrapped =
        (frontThreats >= 2 && nearestOppDist < 1.65) ||
        (dxFromGoalLine < 1.8 && nearestOppDist < 1.35);

      const oppGk = (state.pemain || []).find((p) => p.tim !== myTeam && p.kiper);
      const distToGk = oppGk ? Math.hypot(oppGk.x - me.x, oppGk.z - me.z) : Infinity;

      // Cek peluang tembak ke gawang: tembak dari zona optimal <=7.4m saat terbuka, atau <=8.6m saat ditekan/kiper maju
      const closeShootRange = options.shootRange ?? 7.4;
      const pressureShootRange = options.pressureShootRange ?? 8.6;
      const inShootDist =
        distToGoal <= closeShootRange ||
        (distToGoal <= pressureShootRange && (nearestOppDist < 2.2 || distToGk < 4.0));
      const shot = selectShotVariation(state, me, distToGoal, goalTarget, options);
      let chosenZ = shot.targetZ;
      let laneClear = isShotLaneClear(state, me, goalTarget.x, chosenZ);
      if (!laneClear) {
        const altZ = -chosenZ;
        if (isShotLaneClear(state, me, goalTarget.x, altZ)) {
          chosenZ = altZ;
          laneClear = true;
        }
      }

      const oppGkPredX = oppGk ? oppGk.x + (oppGk.vx || 0) * 0.14 : goalTarget.x;
      const oppGkPredZ = oppGk ? clamp(oppGk.z + (oppGk.vz || 0) * 0.2, -1.35, 1.35) : 0;
      const isGkCovering = (tz) => {
        if (!oppGk) return false;
        if (Math.abs(tz - oppGkPredZ) < (distToGoal > 3.2 ? 0.42 : 0.55)) return true;
        if (Math.abs(me.z) > 1.5) {
          return pointToSegmentDist(oppGkPredX, oppGkPredZ, me.x, me.z, goalTarget.x, tz) < 0.62;
        }
        return false;
      };
      let gkCoversTarget = isGkCovering(chosenZ);
      if (gkCoversTarget) {
        const altZ = -chosenZ;
        if (isShotLaneClear(state, me, goalTarget.x, altZ) && !isGkCovering(altZ)) {
          chosenZ = altZ;
          laneClear = true;
          gkCoversTarget = false;
        }
      }

      const canCleanShot = goodShotAngle && inShootDist && laneClear && !gkCoversTarget;
      const canMentokShot = isTrapped && dxFromGoalLine >= 0.5 && shotAngleRad <= (72 * Math.PI) / 180 && distToGoal <= 5.5;
      const canKeeperDangerShot =
        distToGk <= 2.35 && dxFromGoalLine >= 0.7 && shotAngleRad <= (72 * Math.PI) / 180 && laneClear;
      if (canCleanShot || canMentokShot || canKeeperDangerShot) {
        const finalChargeMs = distToGk <= 3.2 ? Math.min(shot.chargeMs, 175) : shot.chargeMs;
        const cornerAim = computeCornerAimDir(bola.x, bola.z, goalTarget.x, chosenZ, shot.aimOffsetDeg);
        return {
          role: "shoot",
          actionLabel: `🎯 ${shot.shotType} (${distToGoal.toFixed(1)}m)`,
          shotType: shot.shotType,
          distToGoal: Math.round(distToGoal * 10) / 10,
          moveX: cornerAim.dx,
          moveZ: cornerAim.dz,
          kencang: false,
          kick: "tembak",
          chargeMs: finalChargeMs,
          aimOffsetDeg: shot.aimOffsetDeg,
          targetX: goalTarget.x,
          targetZ: chosenZ
        };
      }

      // Mode tim: baca rekan & oper jika ditekan rapat, terkepung, atau rekan terbuka jauh di depan
      if (style === "team") {
        const rankedPasses = evaluateTeammates(state, me, attackDir, {
          allowBackPass: frontThreats >= 2 && nearestOppDist < 2.1
        });
        const bestPass = rankedPasses[0] || null;
        const shouldPass =
          Boolean(bestPass) &&
          ((nearestOppDist < 2.4 && (bestPass.laneClear || bestPass.minOppDist > 2.2)) ||
            (bestPass.laneClear && frontThreats >= 2 && bestPass.forwardGain > -1.0 && bestPass.minOppDist > 1.8) ||
            (bestPass.laneClear && bestPass.forwardGain > 4.2 && bestPass.minOppDist > 3.2 && distToGoal > 8.5));

        if (shouldPass) {
          return {
            role: "pass",
            actionLabel: "⚡ Oper ke kawan",
            moveX: bestPass.leadX - me.x,
            moveZ: bestPass.leadZ - me.z,
            kencang: false,
            kick: "oper",
            chargeMs: 120,
            targetX: bestPass.leadX,
            targetZ: bestPass.leadZ
          };
        }
      }

      // Jika sudut sempit, jalur tertutup, atau terhalang kiper -> gocek ke sisi lain / pocket berpotensi gol tinggi
      const blockedInRange = !goodShotAngle || !laneClear || gkCoversTarget;
      const rawReposition = dxFromGoalLine < 6.2 && blockedInRange;
      const keepReposition =
        Boolean(options.repositionActive) && dxFromGoalLine < 5.0 && blockedInRange;
      const needsReposition = rawReposition || keepReposition;
      const dribbleTarget = needsReposition
        ? !goodShotAngle && dxFromGoalLine < 2.5
          ? {
              x: goalTarget.x - attackDir * 5.2,
              z: clamp(me.z * 0.2, -1.2, 1.2)
            }
          : chooseHighPotentialShotPocket(state, me, goalTarget, attackDir, oppGk)
        : goalTarget;

      // Giring & gocek multi-lawan dengan sprint di ruang terbuka / saat menghindari tekanan
      const dribblePlan = evaluateDribbleHeading(state, me, dribbleTarget, attackDir, {
        isRepositioning: needsReposition,
        prevMoveX: options.prevMoveX,
        prevMoveZ: options.prevMoveZ
      });
      const isJuking =
        dribblePlan.isJuking || (needsReposition && Math.abs(dribbleTarget.z - me.z) > 0.8);
      const actionLabel = needsReposition
        ? isJuking
          ? `⚡ Gocek cari sudut (${dribblePlan.nearestOppDist.toFixed(1)}m)`
          : "🎯 Cari posisi tembak"
        : isJuking
          ? `⚡ Gocek lawan (${dribblePlan.nearestOppDist.toFixed(1)}m)`
          : "🏃 Giring cepat ke gawang";

      const oppClosing = dribblePlan.nearestOppDist < 4.5;
      const openRunway = dribblePlan.nearestOppDist > 2.8;
      const canSprintAttack =
        me.stamina > 0.18 &&
        (isJuking || oppClosing || (openRunway && me.stamina > 0.32));

      return {
        role: isJuking ? "juke" : "dribble",
        actionLabel,
        repositionActive: needsReposition,
        moveX: dribblePlan.moveX,
        moveZ: dribblePlan.moveZ,
        kencang: canSprintAttack,
        kick: null,
        chargeMs: 0,
        targetX: dribbleTarget.x,
        targetZ: dribbleTarget.z
      };
    }

    // 2. Kawan sedang memegang bola -> cari ruang kosong dengan jalur umpan terbuka
    const owner =
      bola.pemilik >= 0
        ? state.pemain.find((p) => p.id === bola.pemilik) || state.pemain[bola.pemilik]
        : null;

    if (owner && owner.tim === myTeam) {
      const supportSpot = chooseSupportPosition(state, me, owner, attackDir, {
        prevTargetX: options.prevTargetX,
        prevTargetZ: options.prevTargetZ
      });
      const dx = supportSpot.x - me.x;
      const dz = supportSpot.z - me.z;
      const dist = Math.hypot(dx, dz);
      return applyTeammateSeparation(state, me, {
        role: "support",
        actionLabel: dist > 0.65 ? "📍 Cari ruang kosong" : "📍 Siap terima operan",
        moveX: dist > 0.65 ? dx : 0,
        moveZ: dist > 0.65 ? dz : 0,
        kencang: dist > 4.5 && me.stamina > 0.4,
        kick: null,
        chargeMs: 0,
        targetX: supportSpot.x,
        targetZ: supportSpot.z
      });
    }

    // 3. Bola dipegang kiper lawan -> jangan rebut, jaga jarak & bersiap potong lemparan
    if (owner && owner.tim !== myTeam && owner.kiper) {
      const slotInfo = getTeammateSlotInfo(state, me);
      let waitX = clamp(owner.x - attackDir * 5.5, -FIELD.halfLength + 3, FIELD.halfLength - 3);
      let waitZ = owner.z >= 0 ? -2.0 : 2.0;
      if (slotInfo.slotCount > 1) {
        const containZones = [
          { x: owner.x - attackDir * 5.5, z: owner.z >= 0 ? -2.4 : 2.4 },
          { x: owner.x - attackDir * 6.0, z: owner.z >= 0 ? 3.2 : -3.2 },
          { x: owner.x - attackDir * 9.5, z: -3.8 },
          { x: owner.x - attackDir * 10.5, z: 3.8 }
        ];
        const zone = containZones[slotInfo.slotIdx % containZones.length];
        waitX = clamp(zone.x, -FIELD.halfLength + 3, FIELD.halfLength - 3);
        waitZ = clamp(zone.z, -FIELD.halfWidth + 1.5, FIELD.halfWidth - 1.5);
      }
      const dxWait = waitX - me.x;
      const dzWait = waitZ - me.z;
      const distWait = Math.hypot(dxWait, dzWait);
      return applyTeammateSeparation(state, me, {
        role: "contain",
        actionLabel: "🧤 Kiper pegang bola (siap potong)",
        moveX: distWait > 0.6 ? dxWait : 0,
        moveZ: distWait > 0.6 ? dzWait : 0,
        kencang: false,
        kick: null,
        chargeMs: 0,
        targetX: waitX,
        targetZ: waitZ
      });
    }

    // 4. Bola bebas atau dikuasai pemain lapangan lawan
    const distToBall = Math.hypot(bola.x - me.x, bola.z - me.z);
    const ownGoalX = myTeam === 0 ? -FIELD.halfLength : FIELD.halfLength;
    const inOwnBoxDanger = Math.abs(bola.x - ownGoalX) < 7.5 && distToBall < 4.5;
    const activeTeammates = state.pemain.filter(
      (p) => p.tim === myTeam && p.id !== me.id && !p.kiper && (p.huyungT || 0) <= 0
    );
    const wasIntercept = options.prevRole === "intercept";
    const oppHasBall = Boolean(owner && owner.tim !== myTeam);
    const teammateChasing =
      !inOwnBoxDanger &&
      activeTeammates.some((tm) => {
        if ((tm.stamina ?? 1) <= 0.15) return false;
        const tmDist = Math.hypot(bola.x - tm.x, bola.z - tm.z);
        if (tmDist > 12.0) return false;
        const tmSpeed = Math.hypot(tm.vx || 0, tm.vz || 0);
        if ((tm.rebutT || 0) > 0) return true;

        const toBallX = (bola.x - tm.x) / (tmDist || 1);
        const toBallZ = (bola.z - tm.z) / (tmDist || 1);
        const approachCos =
          tmSpeed > 0.1
            ? ((tm.vx || 0) / tmSpeed) * toBallX + ((tm.vz || 0) / tmSpeed) * toBallZ
            : 0;

        if (!oppHasBall) {
          // Bola bebas: cegah semua pemain mengejar bola bersamaan
          if (distToBall <= 1.6) return false;
          if (tmDist <= 1.2) return true;
          const closerOrPriority = tmDist < distToBall - 0.7 || (Math.abs(tmDist - distToBall) <= 0.7 && tm.id < me.id);
          return closerOrPriority && tmSpeed > 0.8 && approachCos > 0.4;
        }

        const distMargin = wasIntercept ? 0.2 : 0.25;
        if (tmDist < distToBall - distMargin) {
          if (tmDist <= 0.65) return true;
          const minSpeed = wasIntercept ? 0.75 : tmDist <= 1.25 ? 0.5 : 1.5;
          if (tmSpeed <= minSpeed) return false;
          return approachCos > (wasIntercept ? 0.3 : tmDist <= 1.25 ? 0.35 : 0.55);
        }
        // Jika jarak hampir sama dan rekan ber-ID lebih kecil sudah aktif menekan dari dekat/sedang, pilih jaga jalur
        if (distToBall > 1.8 && Math.abs(tmDist - distToBall) <= distMargin && tm.id < me.id) {
          return tmSpeed > 1.2 && approachCos > 0.5;
        }
        return false;
      });

    if (teammateChasing && distToBall > 1.35) {
      const cutSpot = choosePassCutPosition(state, me, owner, bola, attackDir);
      const dxCut = cutSpot.x - me.x;
      const dzCut = cutSpot.z - me.z;
      const distCut = Math.hypot(dxCut, dzCut);
      return applyTeammateSeparation(state, me, {
        role: "intercept",
        actionLabel: "✂️ Potong jalur operan",
        moveX: distCut > 0.55 ? dxCut : 0,
        moveZ: distCut > 0.55 ? dzCut : 0,
        kencang: distCut > 2.8 && me.stamina > 0.3,
        kick: null,
        chargeMs: 0,
        targetX: cutSpot.x,
        targetZ: cutSpot.z
      });
    }

    // Potong ke depan/serong depan, rebut hanya dari kerucut depan
    const chaseLeadSec = 0.22 + lagCompSec;
    let targetX = clamp(bola.x + (bola.vx || 0) * chaseLeadSec, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5);
    let targetZ = clamp(bola.z + (bola.vz || 0) * chaseLeadSec, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);

    const cosToOwner = owner && owner.tim !== myTeam ? angleCosToFacing(owner, me) : 1;
    // Wajib sedikit dari depan atau serong depan (cos >= 0.35, ~69.5°), tolak belakang (<0) & pure samping (~0)
    const isInFrontOrDiagonal = cosToOwner >= 0.35;
    const needsFrontIntercept = Boolean(owner && owner.tim !== myTeam && !isInFrontOrDiagonal);
    let usedSideSign = options.lastSideSign || ((me.id || 0) % 2 === 0 ? 1 : -1);

    if (needsFrontIntercept) {
      const ownerSpeed = Math.hypot(owner.vx || 0, owner.vz || 0);
      const ownerDirX = ownerSpeed > 0.8 ? owner.vx / ownerSpeed : Math.cos(owner.arah || 0);
      const ownerDirZ = ownerSpeed > 0.8 ? owner.vz / ownerSpeed : Math.sin(owner.arah || 0);
      const latOffset = (me.x - owner.x) * -ownerDirZ + (me.z - owner.z) * ownerDirX;
      usedSideSign =
        Math.abs(latOffset) < 0.65
          ? options.lastSideSign || ((me.id || 0) % 2 === 0 ? 1 : -1)
          : latOffset >= 0
            ? 1
            : -1;
      const perpX = -ownerDirZ * usedSideSign;
      const perpZ = ownerDirX * usedSideSign;
      const backFactor = clamp((0.35 - cosToOwner) / 0.55, 0, 1);
      const tightIntercept = distToBall < 2.2 && cosToOwner >= 0.0;
      const leadForward = (tightIntercept ? 0.45 + backFactor * 0.55 : 1.0 + backFactor * 1.4) + lagCompSec * 2.5;
      const sideOffset = tightIntercept ? backFactor * 0.45 : backFactor * 0.7;
      targetX = clamp(bola.x + ownerDirX * leadForward + perpX * sideOffset, -FIELD.halfLength + 0.5, FIELD.halfLength - 0.5);
      targetZ = clamp(bola.z + ownerDirZ * leadForward + perpZ * sideOffset, -FIELD.halfWidth + 0.5, FIELD.halfWidth - 0.5);
    }

    const dxBall = targetX - me.x;
    const dzBall = targetZ - me.z;

    const effectiveLindungT =
      typeof options.effectiveLindungT === "number" ? options.effectiveLindungT : bola.lindungT || 0;
    const effectiveJedaRebut = Math.max(me.jedaRebut || 0, options.tackleCooldownSec || 0);

    const canTackle =
      owner &&
      owner.tim !== myTeam &&
      !owner.kiper &&
      distToBall <= 1.15 &&
      isInFrontOrDiagonal &&
      effectiveLindungT <= 0 &&
      effectiveJedaRebut <= 0 &&
      (me.rebutT || 0) <= 0 &&
      (me.huyungT || 0) <= 0;

    if (canTackle) {
      const tackleLeadSec = 0.16 + lagCompSec;
      const leadBallX = bola.x + (owner.vx || 0) * tackleLeadSec;
      const leadBallZ = bola.z + (owner.vz || 0) * tackleLeadSec;
      return {
        role: "tackle",
        actionLabel: "🦶 Rebut bola!",
        moveX: leadBallX - me.x,
        moveZ: leadBallZ - me.z,
        kencang: true,
        kick: "oper",
        chargeMs: 120,
        targetX: leadBallX,
        targetZ: leadBallZ
      };
    }

    const dangerDefense = Math.abs(bola.x - ownGoalX) < 13.5;
    const inCloseTurn =
      needsFrontIntercept &&
      distToBall <= 0.75 &&
      cosToOwner < 0.25 &&
      effectiveLindungT <= 0;
    const canSprintChase =
      !inCloseTurn &&
      ((dangerDefense && me.stamina > 0.25) ||
        (needsFrontIntercept && me.stamina > 0.28) ||
        (!owner && me.stamina > 0.08));

    return applyTeammateSeparation(state, me, {
      role: "chase",
      actionLabel: owner ? (needsFrontIntercept ? "🏃 Potong ke depan lawan" : "🛡️ Tekan dari depan") : "⚽ Kejar bola",
      sideSign: usedSideSign,
      moveX: dxBall,
      moveZ: dzBall,
      kencang: canSprintChase,
      kick: null,
      chargeMs: 0,
      targetX,
      targetZ
    });
  }

  // Jalankan UI & loop hanya di browser content-script
  if (typeof window !== "undefined" && typeof document !== "undefined" && typeof chrome !== "undefined" && chrome.runtime) {
    (function initBrowserContent() {
      if (window.__KS_FUTSAL_CONTENT_INIT) return;
      window.__KS_FUTSAL_CONTENT_INIT = true;

      try {
        const s = document.createElement("script");
        s.src = chrome.runtime.getURL("futsal-inject.js");
        s.onload = function () {
          this.remove();
        };
        (document.head || document.documentElement).appendChild(s);
      } catch (e) {
        console.warn("[Futsal] Inject error:", e);
      }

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
          btnToggle.textContent = autoEnabled ? "⏹️ STOP Auto-Main [F]" : "⚽ MULAI Auto-Main [F]";
          btnToggle.style.background = autoEnabled ? "#dc2626" : "#16a34a";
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
        hud.style.cssText = [
          "position:fixed",
          "top:68px",
          "right:14px",
          "width:244px",
          "z-index:2147483640",
          "background:rgba(10,18,34,0.86)",
          "backdrop-filter:blur(10px)",
          "border:1px solid rgba(56,189,248,0.35)",
          "border-radius:12px",
          "padding:10px",
          "color:#e2e8f0",
          "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif",
          "font-size:12px",
          "box-shadow:0 10px 28px rgba(0,0,0,0.45)",
          "display:none",
          "user-select:none"
        ].join(";");

        const header = document.createElement("div");
        header.style.cssText = "display:flex;align-items:center;justify-content:space-between;cursor:move;margin-bottom:8px;";
        header.innerHTML = `<strong style="color:#4ade80;font-size:13px;">⚽ Sepak Bola Pro</strong><span style="font-size:10px;color:#94a3b8;">[F] Toggle</span>`;
        hud.appendChild(header);

        scoreEl = document.createElement("div");
        scoreEl.style.cssText = "display:flex;justify-content:space-between;font-weight:700;margin-bottom:6px;font-size:12px;color:#f8fafc;";
        scoreEl.textContent = "Skor 0 - 0 · 0:00";
        hud.appendChild(scoreEl);

        radarCanvas = document.createElement("canvas");
        radarCanvas.width = 220;
        radarCanvas.height = 114;
        radarCanvas.style.cssText = "width:100%;height:auto;border-radius:6px;border:1px solid rgba(255,255,255,0.18);display:block;margin-bottom:8px;background:#14532d;";
        hud.appendChild(radarCanvas);

        const stamWrap = document.createElement("div");
        stamWrap.style.cssText = "height:5px;background:rgba(255,255,255,0.14);border-radius:99px;overflow:hidden;margin-bottom:6px;";
        staminaBarEl = document.createElement("div");
        staminaBarEl.style.cssText = "height:100%;width:100%;background:#22c55e;transition:width 80ms linear;";
        stamWrap.appendChild(staminaBarEl);
        hud.appendChild(stamWrap);

        statusEl = document.createElement("div");
        statusEl.style.cssText = "font-size:11px;color:#cbd5e1;margin-bottom:8px;min-height:16px;";
        statusEl.textContent = "Siap bermain";
        hud.appendChild(statusEl);

        modeSelect = document.createElement("select");
        modeSelect.style.cssText = "width:100%;margin-bottom:7px;padding:5px 7px;border-radius:6px;background:#1e293b;color:#f8fafc;border:1px solid rgba(255,255,255,0.18);font-size:11px;";
        modeSelect.innerHTML = [
          `<option value="solo">⚡ Mode: Solo Gocek (Individualis)</option>`,
          `<option value="team">🤝 Mode: Tim (Oper & Tembak)</option>`,
          `<option value="radar">👁️ Mode: Radar Saja</option>`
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
        hud.appendChild(modeSelect);

        btnToggle = document.createElement("button");
        btnToggle.type = "button";
        btnToggle.style.cssText = "width:100%;padding:7px;border:none;border-radius:7px;font-weight:700;color:#fff;cursor:pointer;background:#16a34a;font-size:12px;";
        btnToggle.textContent = "⚽ MULAI Auto-Main [F]";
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
        hud.appendChild(btnToggle);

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
        btnCopyLiveLog.style.cssText = "width:100%;margin-top:6px;padding:4px 6px;border:1px solid rgba(148,163,184,0.3);border-radius:6px;background:rgba(30,41,59,0.85);color:#cbd5e1;cursor:pointer;font-size:10.5px;font-weight:600;";
        btnCopyLiveLog.textContent = "💾 Download Log Debug";
        btnCopyLiveLog.onclick = () => downloadTelemetryJson(btnCopyLiveLog, "💾 Download Log Debug");
        hud.appendChild(btnCopyLiveLog);

        debugBoxEl = document.createElement("div");
        debugBoxEl.style.cssText = "display:none;margin-top:8px;padding:7px;border-radius:7px;background:rgba(15,23,42,0.9);border:1px solid rgba(250,204,21,0.35);font-size:10.5px;line-height:1.45;color:#fef08a;";
        debugTextEl = document.createElement("pre");
        debugTextEl.style.cssText = "margin:0 0 6px;white-space:pre-wrap;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:10px;color:#e2e8f0;";
        btnCopyDebug = document.createElement("button");
        btnCopyDebug.type = "button";
        btnCopyDebug.style.cssText = "width:100%;padding:5px;border:none;border-radius:5px;background:#334155;color:#f8fafc;cursor:pointer;font-size:10.5px;font-weight:600;";
        btnCopyDebug.textContent = "💾 Download Telemetry JSON";
        btnCopyDebug.onclick = () => downloadTelemetryJson(btnCopyDebug, "💾 Download Telemetry JSON");
        debugBoxEl.appendChild(debugTextEl);
        debugBoxEl.appendChild(btnCopyDebug);
        hud.appendChild(debugBoxEl);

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
          staminaBarEl.style.background = pct < 30 ? "#ef4444" : "#22c55e";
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

  return {
    FIELD,
    worldDirToJoystick,
    pickBestGoalTarget,
    isShotLaneClear,
    isPassLaneClear,
    computeCornerAimDir,
    computeBallisticShotParams,
    selectShotVariation,
    evaluateTeammates,
    findOpenTeammate,
    evaluateDribbleHeading,
    choosePassCutPosition,
    angleCosToFacing,
    createBallProtectionTracker,
    updateBallProtectionTracker,
    computeFutsalDecision
  };
});
