import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const futsal = await import(path.resolve(__dirname, "../src/features/futsal/engine.ts"));

test("worldDirToJoystick maps world direction using camera basis", () => {
  // Default broadcast camera looking along -Z (atas = (0, -1), kanan = (1, 0))
  const cam = { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 };
  const right = futsal.worldDirToJoystick(1, 0, cam, 0.8);
  assert.equal(right.jx, 0.8);
  assert.equal(right.jy, 0);

  const forward = futsal.worldDirToJoystick(0, -1, cam, 0.8);
  assert.equal(forward.jx, 0);
  assert.equal(forward.jy, -0.8);

  // Rotated camera looking along +X (atas = (1, 0), kanan = (0, 1))
  const camSide = { kananX: 0, kananZ: 1, atasX: 1, atasZ: 0 };
  const attackPlusX = futsal.worldDirToJoystick(1, 0, camSide, 0.8);
  assert.equal(attackPlusX.jx, 0);
  assert.equal(attackPlusX.jy, -0.8);
});

test("computeFutsalDecision shoots at close range (<=7.5m) and dribbles closer from 9.5m when unpressed", () => {
  const farState = {
    fase: "main",
    bola: { x: 10.5, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 0, tim: 0, kiper: true, x: -19, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 1, tim: 0, kiper: false, x: 10.5, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 1, kiper: true, x: 19.2, z: 0.8, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decFar = futsal.computeFutsalDecision(farState, 1, {});
  assert.equal(decFar.role, "dribble", "keeps dribbling closer instead of shooting from 9.5m");

  const closeState = {
    fase: "main",
    bola: { x: 15.2, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 0, tim: 0, kiper: true, x: -19, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 1, tim: 0, kiper: false, x: 15.2, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 1, kiper: true, x: 19.2, z: 0.8, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec = futsal.computeFutsalDecision(closeState, 1, {});
  assert.equal(dec.role, "shoot");
  assert.equal(dec.kick, "tembak");
  assert.equal(dec.targetX, 20);
  assert.ok(dec.targetZ <= -0.75 && dec.targetZ >= -1.1, "targets open goal side away from GK at z=0.8");
  // Aim vector must be angled off center (-z side) to beat bantu_bidik
  assert.ok(dec.moveZ < -0.3, "shoot aim compensates toward open goal side");
  assert.ok(dec.chargeMs >= 165 && dec.chargeMs <= 710, "chargeMs stays safely below 850ms red ring");
});

test("computeFutsalDecision switches corner or dribbles if teammate/opponent blocks shot lane", () => {
  // Teammate blocks -Z lane -> switches to open +Z goal mouth
  const oneBlocked = {
    fase: "main",
    bola: { x: 15.2, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 15.2, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: 17.2, z: -0.6, vx: 0, vz: 0, stamina: 1 }, // teammate in -Z lane
      { id: 3, tim: 1, kiper: true, x: 19.2, z: 0.5, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decAlt = futsal.computeFutsalDecision(oneBlocked, 1, {});
  assert.equal(decAlt.role, "shoot");
  assert.ok(decAlt.targetZ >= 0.75, `expected open +Z goal target, got ${decAlt.targetZ}`);

  // Both lanes blocked (teammate on -Z, opponent on +Z) -> juke/dribble instead of shooting
  const bothBlocked = {
    fase: "main",
    bola: { x: 13, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 13, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: 16, z: -0.6, vx: 0, vz: 0, stamina: 1 },
      { id: 4, tim: 1, kiper: false, x: 15.5, z: 0.6, vx: 0, vz: 0, stamina: 1 },
      { id: 3, tim: 1, kiper: true, x: 19.2, z: 0.5, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decBlocked = futsal.computeFutsalDecision(bothBlocked, 1, {});
  assert.notEqual(decBlocked.role, "shoot");
  assert.equal(decBlocked.kick, null);
});

test("computeFutsalDecision jukes past opponent in solo mode and passes in team mode", () => {
  const state = {
    fase: "main",
    bola: { x: -5, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -5, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: 4, z: -4, vx: 0, vz: 0, stamina: 1 },
      { id: 3, tim: 1, kiper: false, x: -3.5, z: 0.4, vx: 0, vz: 0, stamina: 1 },
      { id: 4, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };

  // Default solo mode: refuses to pass, jukes laterally around opponent & sprints
  const decSolo = futsal.computeFutsalDecision(state, 1);
  assert.equal(decSolo.role, "juke");
  assert.equal(decSolo.kick, null);
  assert.equal(decSolo.kencang, true);
  assert.ok(Math.abs(decSolo.moveZ) > 0.5, "cuts laterally away from defender");

  // Explicit team mode: passes to open forward teammate
  const decTeam = futsal.computeFutsalDecision(state, 1, { style: "team" });
  assert.equal(decTeam.role, "pass");
  assert.equal(decTeam.kick, "oper");
  assert.equal(decTeam.targetX, 4);
  assert.equal(decTeam.targetZ, -4);
});

test("computeFutsalDecision tackles from front/side within 0.82m and flanks when behind", () => {
  const tackleState = {
    fase: "main",
    bola: { x: 2.5, y: 0.11, z: 1.0, vx: 0, vz: 0, pemilik: 3 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 3.1, z: 1.1, vx: 0, vz: 0, stamina: 0.9, rebutT: 0, huyungT: 0 },
      { id: 3, tim: 1, kiper: false, x: 2.5, z: 1.0, vx: 0, vz: 0, arah: 0, stamina: 0.9 }
    ]
  };

  const decTackle = futsal.computeFutsalDecision(tackleState, 1);
  assert.equal(decTackle.role, "tackle");
  assert.equal(decTackle.kick, "oper");

  // Directly behind opponent facing +X (arah=0) at 0.7m -> should flank ahead, not waste tackle from behind
  const behindState = {
    fase: "main",
    bola: { x: 2.5, y: 0.11, z: 1.0, vx: 0, vz: 0, pemilik: 3 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 1.8, z: 1.0, vx: 0, vz: 0, stamina: 0.9, rebutT: 0, huyungT: 0 },
      { id: 3, tim: 1, kiper: false, x: 2.5, z: 1.0, vx: 0, vz: 0, arah: 0, stamina: 0.9 }
    ]
  };

  const decBehind = futsal.computeFutsalDecision(behindState, 1);
  assert.equal(decBehind.role, "chase");
  assert.equal(decBehind.kick, null);
  assert.ok(decBehind.targetX > 2.5, "cuts ahead of opponent instead of chasing from behind");

  const chaseState = {
    fase: "main",
    bola: { x: 8, y: 0.11, z: 3, vx: 1, vz: 0, pemilik: -1 },
    pemain: [{ id: 1, tim: 0, kiper: false, x: 0, z: 0, vx: 0, vz: 0, stamina: 0.8 }]
  };

  const decChase = futsal.computeFutsalDecision(chaseState, 1);
  assert.equal(decChase.role, "chase");
  assert.equal(decChase.kick, null);
  assert.equal(decChase.kencang, true);
});

test("computeFutsalDecision makes support run when teammate holds ball", () => {
  const state = {
    fase: "main",
    bola: { x: 0, y: 0.11, z: 3, vx: 0, vz: 0, pemilik: 2 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -4, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: 0, z: 3, vx: 0, vz: 0, stamina: 1 }
    ]
  };

  const dec = futsal.computeFutsalDecision(state, 1);
  assert.equal(dec.role, "support");
  assert.equal(dec.targetX, 6.5);
  assert.equal(dec.targetZ, -4.5);
});

test("computeFutsalDecision walks to center during gol phase and stops near (0,0)", () => {
  const golFarState = {
    fase: "gol",
    bola: { x: 20.3, y: 0.2, z: 0.4, vx: 0, vz: 0, pemilik: -1 },
    pemain: [{ id: 1, tim: 0, kiper: false, x: 10, z: 3, vx: 0, vz: 0, stamina: 1 }]
  };

  const decFar = futsal.computeFutsalDecision(golFarState, 1);
  assert.equal(decFar.role, "reset");
  assert.equal(decFar.targetX, 0);
  assert.equal(decFar.targetZ, 0);
  assert.equal(decFar.moveX, -10);
  assert.equal(decFar.moveZ, -3);
  assert.equal(decFar.kencang, false);
  assert.equal(decFar.kick, null);

  const golNearState = {
    fase: "gol",
    bola: { x: 20.3, y: 0.2, z: 0.4, vx: 0, vz: 0, pemilik: -1 },
    pemain: [{ id: 1, tim: 0, kiper: false, x: 0.3, z: -0.2, vx: 0, vz: 0, stamina: 1 }]
  };

  const decNear = futsal.computeFutsalDecision(golNearState, 1);
  assert.equal(decNear.role, "idle");
  assert.equal(decNear.moveX, 0);
  assert.equal(decNear.moveZ, 0);
});

test("computeFutsalDecision does not tackle or rush when opponent keeper holds ball", () => {
  const gkHoldState = {
    fase: "main",
    bola: { x: 19.0, y: 0.8, z: 0.5, vx: 0, vz: 0, pemilik: 2 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 18.6, z: 0.5, vx: 0, vz: 0, stamina: 1, rebutT: 0, huyungT: 0 },
      { id: 2, tim: 1, kiper: true, x: 19.2, z: 0.5, vx: 0, vz: 0, stamina: 1 }
    ]
  };

  const dec = futsal.computeFutsalDecision(gkHoldState, 1);
  assert.equal(dec.role, "contain");
  assert.equal(dec.kick, null);
  assert.ok(dec.targetX < 18, "backs off from keeper box to intercept throw");
});

test("computeFutsalDecision sprints forward while carrying ball in open midfield and when chased from behind", () => {
  const midfieldOpen = {
    fase: "main",
    bola: { x: -10, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -10, z: 0, vx: 3, vz: 0, arah: 0, stamina: 0.85 },
      { id: 2, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decOpen = futsal.computeFutsalDecision(midfieldOpen, 1, { style: "smart" });
  assert.equal(decOpen.role, "dribble");
  assert.equal(decOpen.kencang, true, "sprints forward in open midfield instead of jogging");
  assert.ok(decOpen.moveX > 0.8, "drives toward opponent goal");

  const chasedBehind = {
    fase: "main",
    bola: { x: -4, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -4, z: 0, vx: 4, vz: 0, arah: 0, stamina: 0.45 },
      { id: 3, tim: 1, kiper: false, x: -6.2, z: 0.1, vx: 6, vz: 0, arah: 0, stamina: 0.9 },
      { id: 2, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decChaseEscape = futsal.computeFutsalDecision(chasedBehind, 1, { style: "team" });
  assert.equal(decChaseEscape.kencang, true, "keeps sprinting when defender chases from behind");
  assert.ok(decChaseEscape.moveX > 0.7);
});

test("repositions toward central pocket when angle near goal is acute or blocked, and fires if trapped", () => {
  // Acute angle near endline (x=18.8, z=4.2) with space -> MUST NOT force bad shot or run out over endline
  const acuteWingState = {
    fase: "main",
    bola: { x: 18.8, y: 0.11, z: 4.2, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 18.8, z: 4.2, vx: 1, vz: 0, arah: 0, stamina: 0.9 },
      { id: 3, tim: 1, kiper: false, x: 16.5, z: 1.5, vx: 0, vz: 0, stamina: 0.9 },
      { id: 5, tim: 1, kiper: true, x: 19.2, z: 0.9, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decReposition = futsal.computeFutsalDecision(acuteWingState, 1, { style: "solo" });
  assert.notEqual(decReposition.role, "shoot", "does not force bad shot from acute wing/endline");
  assert.equal(decReposition.kick, null);
  assert.ok(decReposition.moveX < -0.2, "pulls back from endline instead of dribbling out of bounds");
  assert.ok(decReposition.targetX < 16 && Math.abs(decReposition.targetZ) < 2, "targets central shooting pocket");

  // When defender is on the outside wing, cuts back inside (-Z) as well as pulling back (-X)
  const openCutbackState = structuredClone(acuteWingState);
  openCutbackState.pemain[1] = { id: 3, tim: 1, kiper: false, x: 18.4, z: 6.2, vx: 0, vz: 0, stamina: 0.9 };
  const decCutback = futsal.computeFutsalDecision(openCutbackState, 1, { style: "solo" });
  assert.ok(decCutback.moveX < -0.2 && decCutback.moveZ < -0.2, "cuts inside toward central shooting pocket");

  // Trapped tightly right in front of goal -> takes the shot immediately instead of wasting time
  const trappedBoxState = {
    fase: "main",
    bola: { x: 17.5, y: 0.11, z: 2.2, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 17.5, z: 2.2, vx: 0, vz: 0, arah: 0, stamina: 0.9 },
      { id: 3, tim: 1, kiper: false, x: 16.4, z: 1.8, vx: 0, vz: 0, stamina: 0.9 },
      { id: 4, tim: 1, kiper: false, x: 18.0, z: 1.1, vx: 0, vz: 0, stamina: 0.9 },
      { id: 5, tim: 1, kiper: true, x: 19.2, z: 0.6, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decMentok = futsal.computeFutsalDecision(trappedBoxState, 1, { style: "solo" });
  assert.equal(decMentok.role, "shoot", "fires quickly when trapped with no safe dribble/pass escape");
  assert.equal(decMentok.kick, "tembak");
});

test("evaluateDribbleHeading dodges multi-opponent trap and avoids opponent keeper grab radius", () => {
  const multiTrapState = {
    fase: "main",
    bola: { x: 2, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 2, z: 0, vx: 4, vz: 0, arah: 0, stamina: 0.9 },
      // Opp A blocks forward-right (+Z), Opp B blocks right flank (+Z further) -> must cut -Z!
      { id: 3, tim: 1, kiper: false, x: 4.0, z: 0.4, vx: -1, vz: 0, stamina: 0.9 },
      { id: 4, tim: 1, kiper: false, x: 3.5, z: 2.8, vx: 0, vz: -1, stamina: 0.9 },
      { id: 5, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec = futsal.computeFutsalDecision(multiTrapState, 1, { style: "solo" });
  assert.equal(dec.role, "juke");
  assert.ok(dec.moveZ < -0.35, "cuts toward -Z open lane away from both opponents");

  // Inside box near GK at z=0.4 -> should cut away from GK rather than dribbling into GK
  const nearGkState = {
    fase: "main",
    bola: { x: 17.3, y: 0.11, z: 0.5, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 17.3, z: 0.5, vx: 3, vz: 0, arah: 0, stamina: 0.9 },
      { id: 5, tim: 1, kiper: true, x: 18.8, z: 0.4, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dribbleGk = futsal.evaluateDribbleHeading(nearGkState, nearGkState.pemain[0], { x: 20, z: 1.2 }, 1);
  assert.ok(Math.abs(dribbleGk.angleDiffDeg) >= 20, "cuts around keeper grab radius");
});

test("team mode reads teammates and opponents: passes when pressed with clear lane, avoids blocked pass", () => {
  const clearPassState = {
    fase: "main",
    bola: { x: -2, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -2, z: 0, vx: 3, vz: 0, arah: 0, stamina: 0.9 },
      { id: 2, tim: 0, kiper: false, x: 5, z: -4.5, vx: 2, vz: 0, stamina: 0.9 },
      { id: 3, tim: 1, kiper: false, x: -0.4, z: 0.2, vx: -2, vz: 0, stamina: 0.9 },
      { id: 4, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decPass = futsal.computeFutsalDecision(clearPassState, 1, { style: "team" });
  assert.equal(decPass.role, "pass");
  assert.equal(decPass.kick, "oper");
  assert.ok(decPass.targetX > 4.5 && decPass.targetZ < -3.5);

  // Defender stands directly on pass line to teammate while another opp is > 2.2m away -> refuses bad pass and jukes instead
  const blockedPassState = {
    fase: "main",
    bola: { x: -2, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -2, z: 0, vx: 3, vz: 0, arah: 0, stamina: 0.9 },
      { id: 2, tim: 0, kiper: false, x: 4.5, z: -4.0, vx: 0, vz: 0, stamina: 0.9 },
      { id: 3, tim: 1, kiper: false, x: 0.3, z: 0.2, vx: -1, vz: 0, stamina: 0.9 },
      { id: 5, tim: 1, kiper: false, x: 1.5, z: -2.0, vx: 0, vz: 0, stamina: 0.9 },
      { id: 6, tim: 1, kiper: false, x: 4.2, z: -2.6, vx: 0, vz: 0, stamina: 0.9 },
      { id: 4, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decNoBadPass = futsal.computeFutsalDecision(blockedPassState, 1, { style: "team" });
  assert.notEqual(decNoBadPass.role, "pass", "does not pass into covered teammate with blocked lane");
});

test("support role picks open passing lane when primary support spot is guarded", () => {
  const guardedSupport = {
    fase: "main",
    bola: { x: 0, y: 0.11, z: 3, vx: 0, vz: 0, pemilik: 2 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -2, z: 2, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: 0, z: 3, vx: 0, vz: 0, stamina: 1 },
      // Defender guarding primary spot (6.5, -4.5)
      { id: 3, tim: 1, kiper: false, x: 6.2, z: -4.2, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec = futsal.computeFutsalDecision(guardedSupport, 1, { style: "team" });
  assert.equal(dec.role, "support");
  assert.ok(Math.hypot(dec.targetX - 6.2, dec.targetZ - -4.2) > 2.5, "moves to open lane away from marker");
});

test("tackle allows front and side (not behind) and needs fast closing from 1m+", () => {
  // Opponent facing +X (arah=0) at (2.5, 1.0)
  // 1) Pure side (me at (2.5, 1.7), cos = 0, 0.81m from ball): game gives no side penalty -> tackle
  const pureSide = {
    fase: "main",
    bola: { x: 2.9, y: 0.11, z: 1.0, vx: 0, vz: 0, pemilik: 3, lindungT: 0 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 2.5, z: 1.7, vx: 0, vz: 0, stamina: 0.9, rebutT: 0, jedaRebut: 0, huyungT: 0 },
      { id: 3, tim: 1, kiper: false, x: 2.5, z: 1.0, vx: 0, vz: 0, arah: 0, stamina: 0.9 }
    ]
  };
  const decSide = futsal.computeFutsalDecision(pureSide, 1);
  assert.equal(decSide.role, "tackle", "side tackle has full success chance in game");
  assert.equal(decSide.kick, "oper");

  // Rear-side (cos ~ -0.6) is still refused: game multiplies chance by 0.6 behind cos < -0.5
  const rearSide = structuredClone(pureSide);
  rearSide.pemain[0].x = 1.95;
  rearSide.pemain[0].z = 1.55;
  rearSide.bola.x = 2.7;
  assert.equal(futsal.computeFutsalDecision(rearSide, 1).role, "chase");

  // 2) Front-diagonal ~45 deg at ~1.05m from ball, rushing in head-on -> lunge tackle
  const frontDiagonal = {
    fase: "main",
    bola: { x: 3.0, y: 0.11, z: 1.0, vx: 0, vz: 0, pemilik: 3, lindungT: 0 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 3.6, z: 1.85, vx: -3.5, vz: -5, stamina: 0.9, rebutT: 0, jedaRebut: 0, huyungT: 0 },
      { id: 3, tim: 1, kiper: false, x: 2.5, z: 1.0, vx: 0, vz: 0, arah: 0, stamina: 0.9 }
    ]
  };
  assert.ok(futsal.tackleClosingSpeed(frontDiagonal.pemain[0], frontDiagonal.pemain[1], frontDiagonal.bola) >= 5);
  const decFrontDiag = futsal.computeFutsalDecision(frontDiagonal, 1);
  assert.equal(decFrontDiag.role, "tackle");
  assert.equal(decFrontDiag.kick, "oper");

  // Same spot but closing slowly: 0.26s lunge rarely reaches from 1m+ (telemetry: 6/8 stunned)
  const slowFar = structuredClone(frontDiagonal);
  slowFar.pemain[0].vx = -1;
  slowFar.pemain[0].vz = -1.4;
  assert.equal(futsal.computeFutsalDecision(slowFar, 1).role, "chase");

  // 3) Blocked when lindungT > 0 or jedaRebut > 0
  const protectedBall = structuredClone(frontDiagonal);
  protectedBall.bola.lindungT = 0.2;
  assert.equal(futsal.computeFutsalDecision(protectedBall, 1).role, "chase");

  const cooldownActive = structuredClone(frontDiagonal);
  cooldownActive.pemain[0].jedaRebut = 0.5;
  assert.equal(futsal.computeFutsalDecision(cooldownActive, 1).role, "chase");

  // 4) Stale server-synced lindungT=0.8 unblocks tackle after 650ms pickup protection window
  const tracker = futsal.createBallProtectionTracker();
  const staleProtected = structuredClone(frontDiagonal);
  staleProtected.bola.lindungT = 0.8;
  const effAtPickup = futsal.updateBallProtectionTracker(tracker, staleProtected, 1000);
  assert.ok(effAtPickup > 0, "protects ball immediately after opponent pickup");
  assert.equal(
    futsal.computeFutsalDecision(staleProtected, 1, { effectiveLindungT: effAtPickup }).role,
    "chase"
  );

  const effAfterWindow = futsal.updateBallProtectionTracker(tracker, staleProtected, 1700);
  assert.equal(effAfterWindow, 0, "stale lindungT expires client-side after 650ms");
  assert.equal(
    futsal.computeFutsalDecision(staleProtected, 1, { effectiveLindungT: effAfterWindow }).role,
    "tackle"
  );

  // 5) Client-side tackleCooldownSec blocks tackle during cooldown even if me.jedaRebut is 0
  assert.equal(
    futsal.computeFutsalDecision(frontDiagonal, 1, { tackleCooldownSec: 0.4 }).role,
    "chase"
  );
});

test("physics simulation vs Pro Bots: achieves sprint dribble speed, evades pressure, and never tackles from behind", () => {
  // Exact constants from 0i11f_doq9u4-.js & 0fly6ma-pfodh.js
  const DT = 1 / 60;
  const LARI = 4.4;
  const KENCANG = 6.3;
  const BAWA_BOLA = 0.93;
  const PERCEPATAN = 20;
  const PUTAR = 11;
  const PRO_SPEED = 0.98;
  const CAM = { kananX: 1, kananZ: 0, atasX: 0, atasZ: -1 };

  function stepPlayer(p, moveX, moveZ, kencang, hasBall) {
    const len = Math.hypot(moveX, moveZ);
    const l = Math.min(1, len);
    const ux = l > 0.05 ? moveX / len : 0;
    const uz = l > 0.05 ? moveZ / len : 0;
    const isSprint = l > 0.05 && (kencang || l >= 0.92) && p.stamina > 0.03;
    let speed = isSprint ? KENCANG : LARI * Math.min(1, l / 0.92);
    if (p.stamina < 0.3) speed *= 0.75 + (0.25 * p.stamina) / 0.3;
    if (hasBall) speed *= BAWA_BOLA;
    if (!p.manusia) speed *= PRO_SPEED;
    const tx = ux * speed;
    const tz = uz * speed;
    const dvx = tx - p.vx;
    const dvz = tz - p.vz;
    const dvn = Math.hypot(dvx, dvz);
    const maxDv = PERCEPATAN * DT;
    if (dvn > maxDv) {
      p.vx += (dvx / dvn) * maxDv;
      p.vz += (dvz / dvn) * maxDv;
    } else {
      p.vx = tx;
      p.vz = tz;
    }
    p.x = Math.max(-20, Math.min(20, p.x + p.vx * DT));
    p.z = Math.max(-10, Math.min(10, p.z + p.vz * DT));
    if (l > 0.15) {
      const targetArah = Math.atan2(uz, ux);
      let diff = (targetArah - p.arah) % (2 * Math.PI);
      if (diff > Math.PI) diff -= 2 * Math.PI;
      if (diff < -Math.PI) diff += 2 * Math.PI;
      const maxTurn = PUTAR * DT;
      p.arah += Math.abs(diff) < maxTurn ? diff : Math.sign(diff) * maxTurn;
    }
    p.stamina = Math.max(0, Math.min(1, p.stamina + (isSprint ? -0.085 : 0.12 * 0.45) * DT));
  }

  // Scenario A: Carrier starts at x=-12 with 2 Pro Bots chasing/blocking -> runs fast (>5.5 m/s), jukes past them without losing ball
  const stateA = {
    fase: "main",
    arahLayar: CAM,
    bola: { x: -11.4, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1, lindungT: 0 },
    pemain: [
      { id: 1, tim: 0, kiper: false, manusia: true, x: -12, z: 0, vx: 0, vz: 0, arah: 0, stamina: 1, rebutT: 0, jedaRebut: 0, huyungT: 0 },
      { id: 2, tim: 0, kiper: false, manusia: false, x: -15, z: -5, vx: 0, vz: 0, arah: 0, stamina: 1, rebutT: 0, jedaRebut: 0, huyungT: 0 },
      { id: 3, tim: 1, kiper: false, manusia: false, x: -3, z: 0.5, vx: 0, vz: 0, arah: Math.PI, stamina: 1, rebutT: 0, jedaRebut: 0, huyungT: 0 },
      { id: 4, tim: 1, kiper: false, manusia: false, x: -14.5, z: -0.3, vx: 0, vz: 0, arah: 0, stamina: 1, rebutT: 0, jedaRebut: 0, huyungT: 0 },
      { id: 5, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, arah: Math.PI, stamina: 1 }
    ]
  };

  let maxDribbleSpeed = 0;
  let reachedAttackHalf = false;
  let minOppBallDistAfterBreak = Infinity;
  let tacklesAttempted = 0;
  let tacklesWon = 0;
  for (let tick = 0; tick < 300; tick++) {
    const me = stateA.pemain[0];
    const dec = futsal.computeFutsalDecision(stateA, 1, { style: "team" });
    if (dec.kick === "tembak" || dec.kick === "oper") break;
    const joy = futsal.worldDirToJoystick(dec.moveX, dec.moveZ, CAM, dec.kencang ? 1.0 : 0.91);
    const wx = CAM.kananX * joy.jx - CAM.atasX * joy.jy;
    const wz = CAM.kananZ * joy.jx - CAM.atasZ * joy.jy;
    stepPlayer(me, wx, wz, dec.kencang, stateA.bola.pemilik === 1);
    for (const opp of [stateA.pemain[2], stateA.pemain[3]]) {
      if (opp.huyungT > 0) { opp.huyungT = Math.max(0, opp.huyungT - DT); continue; }
      if (opp.jedaRebut > 0) opp.jedaRebut = Math.max(0, opp.jedaRebut - DT);
      stepPlayer(opp, stateA.bola.x - opp.x, stateA.bola.z - opp.z, true, false);
      // Real 0.55m player separation from 0fly6ma-pfodh.js
      const sx = opp.x - me.x;
      const sz = opp.z - me.z;
      const sep = Math.hypot(sx, sz);
      if (sep < 0.55 && sep > 1e-6) {
        const push = (0.55 - sep) / 2;
        me.x -= (sx / sep) * push;
        me.z -= (sz / sep) * push;
        opp.x += (sx / sep) * push;
        opp.z += (sz / sep) * push;
      }
      const dBall = Math.hypot(opp.x - stateA.bola.x, opp.z - stateA.bola.z);
      if (tick > 20) minOppBallDistAfterBreak = Math.min(minOppBallDistAfterBreak, dBall);
      // Real Pro Bot tackle check (rebut.jarak = 0.85, jeda = 0.9, stun = 0.6)
      if (dBall < 1.1 && opp.jedaRebut <= 0 && opp.rebutT <= 0) {
        tacklesAttempted++;
        opp.jedaRebut = 0.9;
        if (dBall <= 0.85 && futsal.angleCosToFacing(me, opp) >= -0.5) {
          tacklesWon++;
        } else {
          opp.huyungT = 0.6;
        }
      }
    }
    stateA.bola.x = me.x + Math.cos(me.arah) * 0.65;
    stateA.bola.z = me.z + Math.sin(me.arah) * 0.65;
    maxDribbleSpeed = Math.max(maxDribbleSpeed, Math.hypot(me.vx, me.vz));
    if (me.x > 2) reachedAttackHalf = true;
  }
  assert.ok(maxDribbleSpeed >= 5.5, `expected sprint dribble >= 5.5 m/s, got ${maxDribbleSpeed.toFixed(2)}`);
  assert.equal(tacklesWon, 0, `expected 0 Pro Bot front tackles, got ${tacklesWon}/${tacklesAttempted}`);
  assert.equal(reachedAttackHalf, true, "progressed into attacking half");

  // Scenario B: Defender starts behind/side of carrier -> must steer ahead and NEVER trigger tackle with cos < 0.45
  const stateB = {
    fase: "main",
    bola: { x: -9.3, y: 0.11, z: 0, vx: 3.9, vz: 0, pemilik: 3, lindungT: 0 },
    pemain: [
      { id: 1, tim: 0, kiper: false, manusia: true, x: -11.5, z: 1.2, vx: 0, vz: 0, arah: 0, stamina: 1, rebutT: 0, jedaRebut: 0, huyungT: 0 },
      { id: 3, tim: 1, kiper: false, manusia: false, x: -10.0, z: 0, vx: 3.9, vz: 0, arah: 0, stamina: 1, rebutT: 0, jedaRebut: 0, huyungT: 0 }
    ]
  };
  let illegalTackle = false;
  let tackledFront = false;
  for (let tick = 0; tick < 300; tick++) {
    const me = stateB.pemain[0];
    const opp = stateB.pemain[1];
    const dec = futsal.computeFutsalDecision(stateB, 1, { style: "team" });
    if (dec.role === "tackle") {
      const cos = futsal.angleCosToFacing(opp, me);
      if (cos < futsal.TACKLE_GATE.minCos) illegalTackle = true;
      tackledFront = true;
      break;
    }
    const joy = futsal.worldDirToJoystick(dec.moveX, dec.moveZ, CAM, dec.kencang ? 1.0 : 0.91);
    const wx = CAM.kananX * joy.jx - CAM.atasX * joy.jy;
    const wz = CAM.kananZ * joy.jx - CAM.atasZ * joy.jy;
    stepPlayer(me, wx, wz, dec.kencang, false);
    stepPlayer(opp, 0.88, 0, false, true);
    stateB.bola.x = opp.x + Math.cos(opp.arah) * 0.5;
    stateB.bola.z = opp.z + Math.sin(opp.arah) * 0.5;
    stateB.bola.vx = opp.vx;
    stateB.bola.vz = opp.vz;
  }
  assert.equal(illegalTackle, false, "never triggers tackle from behind");
  assert.equal(tackledFront, true, "cuts ahead into front-diagonal cone and tackles legally");
});

test("evaluateDribbleHeading hysteresis prevents symmetric left-right oscillation", () => {
  const state = {
    fase: "main",
    bola: { x: 0, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 0, z: 0, vx: 0, vz: 0, arah: 0, stamina: 0.9 },
      { id: 3, tim: 1, kiper: false, x: 2.2, z: 0, vx: 0, vz: 0, arah: Math.PI, huyungT: 0 }
    ]
  };
  const goalTarget = { x: 20, z: 0 };
  const upBias = futsal.evaluateDribbleHeading(state, state.pemain[0], goalTarget, 1, {
    prevMoveX: 0.8,
    prevMoveZ: -0.6
  });
  const downBias = futsal.evaluateDribbleHeading(state, state.pemain[0], goalTarget, 1, {
    prevMoveX: 0.8,
    prevMoveZ: 0.6
  });
  assert.ok(upBias.moveZ < 0, "keeps negative-Z lane when previously moving negative-Z");
  assert.ok(downBias.moveZ > 0, "keeps positive-Z lane when previously moving positive-Z");
});

test("support role holds still at open support spot without jittering forward/back", () => {
  const state = {
    fase: "main",
    bola: { x: -2, y: 0.11, z: 2, vx: 0, vz: 0, pemilik: 2 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 4.5, z: -4.5, vx: 0, vz: 0, stamina: 0.9 },
      { id: 2, tim: 0, kiper: false, x: -2, z: 2, vx: 0, vz: 0, stamina: 0.9 }
    ]
  };
  const dec = futsal.computeFutsalDecision(state, 1, { style: "team" });
  assert.equal(dec.role, "support");
  assert.equal(dec.moveX, 0);
  assert.equal(dec.moveZ, 0);
  assert.equal(dec.kencang, false);
});

test("off-ball defense cuts passing lane instead of chasing ball when teammate is already chasing", () => {
  const state = {
    fase: "main",
    bola: { x: -4, y: 0.11, z: 3, vx: 0, vz: 0, pemilik: 3 },
    pemain: [
      // Me is farther away (at x=-8, z=-1)
      { id: 1, tim: 0, kiper: false, x: -8, z: -1, vx: 0, vz: 0, stamina: 0.9, huyungT: 0 },
      // Teammate is already actively sprinting/pressing toward the ball (at x=-3.2, z=2.5)
      { id: 2, tim: 0, kiper: false, x: -3.2, z: 2.5, vx: -2.0, vz: 1.2, stamina: 0.9, huyungT: 0 },
      // Opponent ball carrier
      { id: 3, tim: 1, kiper: false, x: -4, z: 3, vx: 0, vz: 0, arah: Math.PI, huyungT: 0 },
      // Dangerous open opponent receiver near our goal
      { id: 4, tim: 1, kiper: false, x: -12, z: -3, vx: 0, vz: 0, arah: Math.PI, huyungT: 0 }
    ]
  };
  const dec = futsal.computeFutsalDecision(state, 1, { style: "team" });
  assert.equal(dec.role, "intercept");
  assert.equal(dec.kick, null);
  // Target should lie between ball (-4, 3) and receiver (-12, -3)
  assert.ok(dec.targetX < -4 && dec.targetX > -12, `expected intercept X between -12 and -4, got ${dec.targetX}`);
  assert.ok(dec.targetZ < 3 && dec.targetZ > -3, `expected intercept Z between -3 and 3, got ${dec.targetZ}`);
});

test("off-ball defense chases ball directly when closer teammate is passive or moving away", () => {
  const idleTeammateState = {
    fase: "main",
    bola: { x: -4, y: 0.11, z: 3, vx: 0, vz: 0, pemilik: 3 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -8, z: -1, vx: 0, vz: 0, stamina: 0.9, huyungT: 0 },
      // Closer teammate standing still (not pressing)
      { id: 2, tim: 0, kiper: false, x: -3.2, z: 2.5, vx: 0, vz: 0, stamina: 0.9, huyungT: 0 },
      { id: 3, tim: 1, kiper: false, x: -4, z: 3, vx: 0, vz: 0, arah: Math.PI, huyungT: 0 },
      { id: 4, tim: 1, kiper: false, x: -12, z: -3, vx: 0, vz: 0, arah: Math.PI, huyungT: 0 }
    ]
  };
  assert.equal(futsal.computeFutsalDecision(idleTeammateState, 1, { style: "team" }).role, "chase");

  // Closer teammate moving away from ball
  const wanderingState = structuredClone(idleTeammateState);
  wanderingState.pemain[1].vx = 2.0;
  wanderingState.pemain[1].vz = -1.5;
  assert.equal(futsal.computeFutsalDecision(wanderingState, 1, { style: "team" }).role, "chase");
});

test("anti-gambling: never shoots through a defender blocking or stepping into the shot lane", () => {
  const blockedShotState = {
    fase: "main",
    bola: { x: 13.0, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 13.0, z: 0, vx: 0, vz: 0, arah: 0, stamina: 0.9 },
      // Single blocker standing 1.2m directly in front, covering both corners at close range
      { id: 3, tim: 1, kiper: false, x: 14.2, z: 0, vx: 0, vz: 0, arah: Math.PI, huyungT: 0 },
      { id: 5, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec = futsal.computeFutsalDecision(blockedShotState, 1, { style: "solo" });
  assert.notEqual(dec.role, "shoot", "refuses to gamble a shot straight into a close blocker");
  assert.equal(dec.kick, null);

  // Teammate standing in front or stepping into shot lane also blocks the shot
  const teammateBlockedState = {
    fase: "main",
    bola: { x: 13.0, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 13.0, z: 0, vx: 0, vz: 0, arah: 0, stamina: 0.9 },
      { id: 2, tim: 0, kiper: false, x: 14.1, z: 0, vx: 0, vz: 0, arah: 0, stamina: 0.9 },
      { id: 5, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const decTm = futsal.computeFutsalDecision(teammateBlockedState, 1, { style: "solo" });
  assert.notEqual(decTm.role, "shoot", "refuses to shoot through own teammate blocking the lane");
  assert.equal(decTm.kick, null);
});

test("4 players using same bot spread into distinct support positions without clumping", () => {
  const state = {
    fase: "main",
    bola: { x: -2, y: 0.11, z: 1, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -2, z: 1, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: -4, z: 0.2, vx: 0, vz: 0, stamina: 1 },
      { id: 3, tim: 0, kiper: false, x: -4.2, z: -0.2, vx: 0, vz: 0, stamina: 1 },
      { id: 4, tim: 0, kiper: false, x: -3.8, z: 0.0, vx: 0, vz: 0, stamina: 1 },
      { id: 10, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, stamina: 1 }
    ]
  };

  const dec2 = futsal.computeFutsalDecision(state, 2, { style: "team" });
  const dec3 = futsal.computeFutsalDecision(state, 3, { style: "team" });
  const dec4 = futsal.computeFutsalDecision(state, 4, { style: "team" });

  assert.equal(dec2.role, "support");
  assert.equal(dec3.role, "support");
  assert.equal(dec4.role, "support");

  const d23 = Math.hypot(dec2.targetX - dec3.targetX, dec2.targetZ - dec3.targetZ);
  const d24 = Math.hypot(dec2.targetX - dec4.targetX, dec2.targetZ - dec4.targetZ);
  const d34 = Math.hypot(dec3.targetX - dec4.targetX, dec3.targetZ - dec4.targetZ);
  assert.ok(d23 >= 3.0, `support targets for p2 & p3 too close: ${d23.toFixed(2)}m`);
  assert.ok(d24 >= 3.0, `support targets for p2 & p4 too close: ${d24.toFixed(2)}m`);
  assert.ok(d34 >= 3.0, `support targets for p3 & p4 too close: ${d34.toFixed(2)}m`);
});

test("4 players using same bot spread across contain zones and loose-ball defense", () => {
  const gkHoldState = {
    fase: "main",
    bola: { x: 19.0, y: 0.8, z: 0.4, vx: 0, vz: 0, pemilik: 10 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 10, z: 0, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: 10, z: 0.2, vx: 0, vz: 0, stamina: 1 },
      { id: 3, tim: 0, kiper: false, x: 10, z: -0.2, vx: 0, vz: 0, stamina: 1 },
      { id: 4, tim: 0, kiper: false, x: 10, z: 0.4, vx: 0, vz: 0, stamina: 1 },
      { id: 10, tim: 1, kiper: true, x: 19.2, z: 0.4, vx: 0, vz: 0, stamina: 1 }
    ]
  };

  const containDecs = [1, 2, 3, 4].map((id) => futsal.computeFutsalDecision(gkHoldState, id));
  for (let i = 0; i < containDecs.length; i++) {
    assert.equal(containDecs[i].role, "contain");
    for (let j = i + 1; j < containDecs.length; j++) {
      const dist = Math.hypot(
        containDecs[i].targetX - containDecs[j].targetX,
        containDecs[i].targetZ - containDecs[j].targetZ
      );
      assert.ok(dist >= 3.0, `contain zones for p${i + 1} & p${j + 1} overlapped: ${dist.toFixed(2)}m`);
    }
  }

  // Free ball: only primary chaser chases, teammates actively approaching behind switch to intercept
  const freeBallState = {
    fase: "main",
    bola: { x: 0, y: 0.11, z: 0, vx: 0, vz: 0, pemilik: -1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -3.0, z: 0.1, vx: 3.5, vz: 0, stamina: 1, huyungT: 0 },
      { id: 2, tim: 0, kiper: false, x: -4.2, z: -0.5, vx: 3.0, vz: 0.3, stamina: 1, huyungT: 0 },
      { id: 3, tim: 0, kiper: false, x: -5.5, z: 2.0, vx: 2.5, vz: -0.8, stamina: 1, huyungT: 0 },
      { id: 4, tim: 0, kiper: false, x: -6.0, z: -3.0, vx: 2.5, vz: 1.0, stamina: 1, huyungT: 0 },
      { id: 11, tim: 1, kiper: false, x: 5.0, z: 3.0, vx: 0, vz: 0, stamina: 1, huyungT: 0 },
      { id: 12, tim: 1, kiper: false, x: 4.0, z: -4.0, vx: 0, vz: 0, stamina: 1, huyungT: 0 }
    ]
  };
  const d1 = futsal.computeFutsalDecision(freeBallState, 1, { style: "team" });
  const d2 = futsal.computeFutsalDecision(freeBallState, 2, { style: "team" });
  const d3 = futsal.computeFutsalDecision(freeBallState, 3, { style: "team" });
  const d4 = futsal.computeFutsalDecision(freeBallState, 4, { style: "team" });
  assert.equal(d1.role, "chase");
  assert.equal(d2.role, "intercept");
  assert.equal(d3.role, "intercept");
  assert.equal(d4.role, "intercept");
});

test("teammate proximity separation pushes overlapping teammates apart even when idle at spot", () => {
  const clumpedState = {
    fase: "main",
    bola: { x: -2, y: 0.11, z: 2, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: -2, z: 2, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 0, kiper: false, x: 4.5, z: -4.5, vx: 0, vz: 0, stamina: 1 },
      { id: 3, tim: 0, kiper: false, x: 4.7, z: -4.6, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec2 = futsal.computeFutsalDecision(clumpedState, 2, { style: "team" });
  const dec3 = futsal.computeFutsalDecision(clumpedState, 3, { style: "team" });
  const speed2 = Math.hypot(dec2.moveX, dec2.moveZ);
  const speed3 = Math.hypot(dec3.moveX, dec3.moveZ);
  assert.ok(speed2 > 0.1, "p2 moves away instead of sticking to p3");
  assert.ok(speed3 > 0.1, "p3 moves away instead of sticking to p2");
  // They should push in opposite directions (negative dot product)
  const dot = dec2.moveX * dec3.moveX + dec2.moveZ * dec3.moveZ;
  assert.ok(dot < 0, `expected opposite separation vectors, got dot=${dot.toFixed(3)}`);
});

test("4-player multi-tick simulation maintains teammate spacing and avoids identical paths", () => {
  const players = [
    { id: 1, tim: 0, kiper: false, x: -6.0, z: 0.0, vx: 0, vz: 0, arah: 0, stamina: 1, huyungT: 0, rebutT: 0 },
    { id: 2, tim: 0, kiper: false, x: -6.1, z: 0.3, vx: 0, vz: 0, arah: 0, stamina: 1, huyungT: 0, rebutT: 0 },
    { id: 3, tim: 0, kiper: false, x: -6.2, z: -0.3, vx: 0, vz: 0, arah: 0, stamina: 1, huyungT: 0, rebutT: 0 },
    { id: 4, tim: 0, kiper: false, x: -5.9, z: 0.1, vx: 0, vz: 0, arah: 0, stamina: 1, huyungT: 0, rebutT: 0 },
    { id: 11, tim: 1, kiper: false, x: 2.0, z: 0.5, vx: 0, vz: 0, arah: Math.PI, stamina: 1, huyungT: 0, rebutT: 0 },
    { id: 12, tim: 1, kiper: false, x: 5.0, z: -3.5, vx: 0, vz: 0, arah: Math.PI, stamina: 1, huyungT: 0, rebutT: 0 },
    { id: 13, tim: 1, kiper: true, x: 19.2, z: 0, vx: 0, vz: 0, arah: Math.PI, stamina: 1, huyungT: 0, rebutT: 0 }
  ];
  const state = {
    fase: "main",
    bola: { x: 2.0, y: 0.11, z: 0.5, vx: 0, vz: 0, pemilik: 11, lindungT: 0 },
    pemain: players
  };

  const dt = 0.05;
  for (let tick = 0; tick < 50; tick++) {
    for (let idx = 0; idx < 4; idx++) {
      const p = players[idx];
      const dec = futsal.computeFutsalDecision(state, p.id, { style: "team" });
      const len = Math.hypot(dec.moveX, dec.moveZ);
      const speed = len > 0.05 ? (dec.kencang ? 5.6 : 4.2) : 0;
      p.vx = len > 0.05 ? (dec.moveX / len) * speed : 0;
      p.vz = len > 0.05 ? (dec.moveZ / len) * speed : 0;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
    }
  }

  let minPairDist = Infinity;
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const d = Math.hypot(players[i].x - players[j].x, players[i].z - players[j].z);
      if (d < minPairDist) minPairDist = d;
    }
  }
  assert.ok(minPairDist >= 1.5, `expected 4 teammates to spread out >= 1.5m, got minPairDist=${minPairDist.toFixed(2)}m`);
});

test("loose ball always sprints (kencang=true) instead of walking, even within 2m or moderate stamina", () => {
  const closeLooseBall = {
    fase: "main",
    bola: { x: 2.0, y: 0.11, z: 0.5, vx: 0, vz: 0, pemilik: -1 },
    pemain: [{ id: 1, tim: 0, kiper: false, x: 0.6, z: 0.5, vx: 0, vz: 0, stamina: 0.22 }]
  };
  const dec = futsal.computeFutsalDecision(closeLooseBall, 1);
  assert.equal(dec.role, "chase");
  assert.equal(dec.kencang, true, "sprints for loose ball within 2m and stamina 0.22");
});

test("dribbles in from 11m but shoots from ~5m once the plan beats keeper reach", () => {
  const at = (x) => ({
    fase: "main",
    bola: { x, y: 0.11, z: 0.2, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x, z: 0.2, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 1, kiper: true, x: 19.0, z: 0.3, vx: 0, vz: 0, stamina: 1 }
    ]
  });
  const far = futsal.computeFutsalDecision(at(9.0), 1, {});
  assert.notEqual(far.role, "shoot", "11m vs set keeper is not a sure goal: carry the ball closer");
  const dec = futsal.computeFutsalDecision(at(14.8), 1, {});
  assert.equal(dec.role, "shoot", `expected shot from 5.2m, got ${dec.actionLabel}`);
  assert.ok(dec.goalProb >= 0.9, `expected >=90% plan, got ${dec.goalProb}`);
  assert.ok(Math.abs(dec.targetZ) >= 0.8 && Math.abs(dec.targetZ) < 1.345, "aims for a corner, inside the posts");
  assert.ok(dec.chargeMs <= 780, "never holds into the overcharge zone");
});

// Rumus bantu_bidik game (`ak()`): joystick (dx,dz) → titik z di garis gawang.
function gameAssistZ(ballX, ballZ, goalX, dx, dz) {
  const g = goalX - ballX;
  const center = Math.atan2(-ballZ, g);
  let d = (Math.atan2(dz, dx) - center) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  const f = (28 * Math.PI) / 180;
  const sign = Math.sign(g) * Math.sign(d || 1);
  const t = Math.min(1, Math.abs(d) / f);
  const e = Math.max(0, Math.abs(d) - f) / ((30 * Math.PI) / 180);
  return sign * (t * 1.2 + 1.6 * e);
}

test("computeAssistAimDir inverts the game's 28° aim assist for both attack directions", () => {
  const cases = [
    [15.0, 0.0, 20, 1.0], [15.0, 0.0, 20, -1.1], [12.0, -2.7, 20, 0.95], [16.9, 2.2, 20, -1.25],
    [-16.78, -3.01, -20, 0.95], [-13.0, 2.0, -20, -1.0], [-15.0, 0.4, -20, 0.0]
  ];
  for (const [bx, bz, gx, tz] of cases) {
    const aim = futsal.computeAssistAimDir(bx, bz, gx, tz);
    const z = gameAssistZ(bx, bz, gx, aim.dx, aim.dz);
    assert.ok(Math.abs(z - tz) < 1e-6, `ball (${bx},${bz}) target ${tz} → game sends ball to ${z.toFixed(3)}`);
  }
});

test("planShot prefers fast corner shots near goal and refuses low-odds long shots", () => {
  const gk = (x, z) => ({ id: 5, tim: 1, kiper: true, x, z, vx: 0, vz: 0 });
  const close = { id: 1, tim: 0, x: 14.8, z: -0.1, stamina: 0.9 };
  const pClose = futsal.planShot({ pemain: [close, gk(18.9, 0.4)] }, close, { x: 15.2, z: -0.1 });
  assert.ok(pClose.guaranteed && pClose.goalProb >= 0.9, `close central shot should be ~sure, got ${pClose.goalProb}`);
  assert.ok(Math.abs(pClose.targetZ) >= 0.8, "aims for a corner, not the keeper");

  const far = { id: 1, tim: 0, x: 8.5, z: 0, stamina: 0.9 };
  const pFar = futsal.planShot({ pemain: [far, gk(18.4, 0)] }, far, { x: 9, z: 0 });
  assert.ok(!pFar.guaranteed && pFar.goalProb < 0.5, `11m shot vs set keeper is a gamble, got ${pFar.goalProb}`);

  const tired = { ...close, stamina: 0.3 };
  const pTired = futsal.planShot({ pemain: [tired, gk(18.9, 0.4)] }, tired, { x: 15.2, z: -0.1 });
  assert.ok(pTired.goalProb < pClose.goalProb, "low stamina spread lowers the odds");
});

test("telemetry 2 Des: wide 8.6m shots that keepers saved are no longer taken unpressed", () => {
  const state = {
    fase: "main",
    bola: { x: 12.3, y: 0.11, z: 3.7, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 11.88, z: 3.73, vx: 3, vz: 0, stamina: 0.9 },
      { id: 5, tim: 1, kiper: true, x: 18.6, z: 0.57, vx: 0, vz: 0 }
    ]
  };
  const dec = futsal.computeFutsalDecision(state, 1, {});
  assert.notEqual(dec.role, "shoot", `expected to dribble closer, got ${dec.actionLabel}`);
});
test("snaps instant shot (<=175ms) when close to keeper so keeper cannot steal during charge", () => {
  const closeToGkState = {
    fase: "main",
    bola: { x: 16.9, y: 0.11, z: 0.5, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 16.9, z: 0.5, vx: 0, vz: 0, stamina: 1 },
      { id: 2, tim: 1, kiper: true, x: 19.1, z: 0.3, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec = futsal.computeFutsalDecision(closeToGkState, 1, {});
  assert.equal(dec.role, "shoot");
  assert.ok(dec.chargeMs <= 175, `expected instant snap charge <=175ms near GK, got ${dec.chargeMs}ms`);
});

test("jukes to open high-potential side when shot lane is blocked by defenders/GK", () => {
  const blockedRightWing = {
    fase: "main",
    bola: { x: 15.5, y: 0.11, z: 2.2, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 15.5, z: 2.2, vx: 0, vz: 0, stamina: 1 },
      { id: 3, tim: 1, kiper: false, x: 17.5, z: 0.9, vx: 0, vz: 0, stamina: 1 },
      { id: 4, tim: 1, kiper: false, x: 17.2, z: 1.8, vx: 0, vz: 0, stamina: 1 },
      { id: 5, tim: 1, kiper: true, x: 19.2, z: 0.8, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec = futsal.computeFutsalDecision(blockedRightWing, 1, { style: "solo" });
  assert.equal(dec.role, "juke");
  assert.ok(dec.targetZ < 0, `expected juke toward open -Z side away from GK/defenders, got targetZ=${dec.targetZ}`);
  assert.ok(dec.moveZ < -0.2, `expected negative-Z juke movement, got moveZ=${dec.moveZ}`);
});

test("never shoots diagonally through an off-line keeper blocking the cross-goal lane", () => {
  const crossGkState = {
    fase: "main",
    bola: { x: 14.71, y: 0.11, z: 4.02, vx: 0, vz: 0, pemilik: 1 },
    pemain: [
      { id: 1, tim: 0, kiper: false, x: 14.71, z: 4.02, vx: 0, vz: 0, stamina: 1 },
      { id: 5, tim: 1, kiper: true, x: 18.3, z: 0.88, vx: 0, vz: 0, stamina: 1 }
    ]
  };
  const dec = futsal.computeFutsalDecision(crossGkState, 1, { style: "solo" });
  if (dec.role === "shoot") {
    assert.ok(dec.targetZ > 0, `must not shoot diagonally through GK at (18.3, 0.88) toward -0.95, got targetZ=${dec.targetZ}`);
  } else {
    assert.equal(dec.role, "juke", "jukes to create a clean angle when GK blocks cross-goal lane");
  }
});

test("planShot: nearby defender raises tackle risk and favours a short charge", () => {
  const me = { id: 1, tim: 0, x: 14.6, z: 0.2, stamina: 0.9 };
  const gk = { id: 5, tim: 1, kiper: true, x: 18.9, z: 0.1, vx: 0, vz: 0 };
  const open = futsal.planShot({ pemain: [me, gk] }, me, { x: 15, z: 0.2 });
  const chaser = { id: 7, tim: 1, x: 16.4, z: 2.4, vx: -2, vz: -2 };
  const pressed = futsal.planShot({ pemain: [me, gk, chaser] }, me, { x: 15, z: 0.2 });
  assert.equal(open.tackleRisk, 0);
  assert.ok(pressed.tackleRisk > 0, "defender 2.6m away can lunge into a long charge");
  assert.ok(pressed.holdSec <= open.holdSec, `pressure should not lengthen charge (${pressed.holdSec} vs ${open.holdSec})`);
  const longRisk = futsal.chargeTackleRisk([chaser], 15, 0.2, 17, 0.1, 0.78);
  const shortRisk = futsal.chargeTackleRisk([chaser], 15, 0.2, 15.6, 0.2, 0.17);
  assert.ok(longRisk > shortRisk, "longer exposure = higher steal risk");
  assert.equal(futsal.chargeTackleRisk([{ ...chaser, jedaRebut: 2 }], 15, 0.2, 15.6, 0.2, 0.17), 0, "tackle cooldown means no threat");
});

test("chargeTackleRisk: a defender already on the ball is a threat regardless of the learned chase odds", () => {
  const glued = { id: 7, tim: 1, x: 15.05, z: 0.25, vx: 0, vz: 0 };
  const risk = futsal.chargeTackleRisk([glued], 15, 0.2, 15.6, 0.2, 0.34, 0.15);
  assert.ok(risk >= futsal.TACKLE_MODEL.contactProb - 1e-9, `glued defender must use contact odds, got ${risk}`);
  const [term] = futsal.chargeTackleTerms([glued], 15, 0.2, 15.6, 0.2, 0.34);
  assert.equal(term.contact, 1);
  assert.deepEqual(futsal.chargeTackleTerms([{ ...glued, jedaRebut: 1 }], 15, 0.2, 15.6, 0.2, 0.34), [],
    "defender still in tackle cooldown for the whole charge is no threat");
  // Bek yang harus mengejar hanya memakai peluang kejar yang dikalibrasi.
  const chaser = { id: 8, tim: 1, x: 16.8, z: 1.4, vx: 0, vz: 0 };
  const [far] = futsal.chargeTackleTerms([chaser], 15, 0.2, 15.6, 0.2, 0.34);
  assert.equal(far.contact, 0);
  assert.ok(Math.abs(futsal.tackleRiskFromTerms([far], 0.1) - 0.1 * far.chase) < 1e-9);
});

test("reaimShot switches to the open corner when the keeper shifts mid-charge", () => {
  const me = { id: 1, tim: 0, x: 15.4, z: 0, stamina: 0.9 };
  const gkLeft = { id: 5, tim: 1, kiper: true, x: 19.0, z: -0.9, vx: 0, vz: 0 };
  const re = futsal.reaimShot({ pemain: [me, gkLeft] }, me, { x: 15.8, z: 0 }, 0.44, 0.05, -1.1);
  assert.ok(re.targetZ >= 0.5, `keeper on -Z side → aim +Z, got ${re.targetZ}`);
  const gkRight = { ...gkLeft, z: 0.9 };
  const stay = futsal.reaimShot({ pemain: [me, gkRight] }, me, { x: 15.8, z: 0 }, 0.44, 0.05, -1.1);
  assert.ok(stay.targetZ < -0.5, `keeper on +Z side → stay on -Z, got ${stay.targetZ}`);
  const gkMid = { ...gkLeft, z: 0 };
  const keep = futsal.reaimShot({ pemain: [me, gkMid] }, me, { x: 15.8, z: 0 }, 0.44, 0.05, -1.1);
  assert.ok(keep.targetZ < 0, `hysteresis: stays on the same side when corners are equally good, got ${keep.targetZ}`);
});

test("pocketGoalProb rates a central 4.6m pocket above a tight wing spot", () => {
  const me = { id: 1, tim: 0, x: 12, z: 3, stamina: 0.9 };
  const gk = { id: 5, tim: 1, kiper: true, x: 18.8, z: 0.3, vx: 0, vz: 0 };
  const state = { pemain: [me, gk] };
  const central = futsal.pocketGoalProb(state, me, 15.4, 0.6);
  const wing = futsal.pocketGoalProb(state, me, 17.5, 4.5);
  assert.ok(central > wing, `central ${central} should beat wing ${wing}`);
  assert.ok(central >= 0.85, `central pocket should be near-certain, got ${central}`);
});

test("keeper approach and carry models match the sim and telemetry", () => {
  // Kiper bot: zona mati 0.25 m, lurus 4 m/s di atas 1.5 m, lalu melambat eksponensial.
  assert.equal(futsal.gkRemainingDist(0.2, 1), 0.2, "inside dead zone the keeper does not move");
  assert.ok(Math.abs(futsal.gkRemainingDist(3.5, 0.5) - 1.5) < 1e-9, "linear 4 m/s until 1.5 m");
  const d = futsal.gkRemainingDist(0.9, 0.43);
  assert.ok(d > 0.25 && d < 0.4, `0.9 m gap closes slowly in 0.43 s, left ${d.toFixed(2)}`);
  // Bawa bola: dari diam ±1.05 m dalam 0.37 s; sudah 3.8 m/s → lurus.
  assert.ok(Math.abs(futsal.carryDistance(0, 0.37) - 1.0490) < 0.01);
  assert.ok(Math.abs(futsal.carryDistance(3.8, 0.5) - 1.9) < 1e-9);
  assert.ok(futsal.carryDistance(5.8, 0.4) > 1.52, "sprinting player decelerates but still travels further");
});
