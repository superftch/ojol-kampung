import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const P = await import(path.resolve(__dirname, "../src/features/diving/physics.ts"));

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("diving-physics: laju mengikuti config gerak game (laju 3.4, laju_dalam 0.55 @60 m)", () => {
  near(P.horizSpeed(0), 3.4);
  near(P.horizSpeed(60), 3.4 * 0.55);
  near(P.horizSpeed(120), 3.4 * 0.55);
  near(P.horizSpeed(30), 3.4 * (1 - 0.45 * 0.5));
  near(P.riseSpeed(0), 2.4);
  near(P.sinkSpeed(0), 2);
  near(P.riseSpeed(60), 2.4 * (0.55 + 0.45 * 0.55));
  near(P.sinkSpeed(60), 2 * 0.55);
  near(P.verticalRatio(20, 0), 0);
  near(P.verticalRatio(20, -1), 2 / 3.4);
});

test("diving-physics: daya apung pasif sama dengan gerakPemain", () => {
  near(P.buoyancy(2), 0.1);
  near(P.buoyancy(15), 0);
  near(P.buoyancy(45), -0.06);
  near(P.buoyancy(80), -0.12);
});

test("diving-physics: swimTime = max(horizontal, tegak) karena keduanya bersamaan", () => {
  // Horizontal saja
  near(P.swimTime(0, 0, 10, 30, 0, 10), 30 / P.horizSpeed(10));
  // Turun 30 m sambil maju 10 m: tegak yang menentukan
  const h = P.depthFactor(25);
  near(P.swimTime(0, 0, 10, 10, 0, 40), 30 / (2 * h));
  // Naik lebih cepat daripada turun
  assert.ok(P.swimTime(0, 0, 40, 0, 0, 10) < P.swimTime(0, 0, 10, 0, 0, 40));
});

test("diving-physics: semua batuBesar berada di hamparan pasir yang tercatat", () => {
  assert.equal(P.ROCK_FIELDS.length, 3);
  assert.ok(P.ROCK_TOP_MAX > 5 && P.ROCK_TOP_MAX < 6);
});
