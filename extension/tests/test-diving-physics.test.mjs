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

test("diving-physics: swimTime memakai profil tercepat (tegak bersamaan dengan maju)", () => {
  // Jarak pendek di kedalaman sama: tidak lebih lambat dari meluncur lurus.
  assert.ok(P.swimTime(0, 0, 10, 30, 0, 10) <= 30 / P.horizSpeed(10) + 1e-9);
  // Turun 30 m sambil maju 10 m: waktu = waktu turun (antara laju turun di 10 m dan di 40 m).
  const t = P.swimTime(0, 0, 10, 10, 0, 40);
  assert.ok(t > 30 / P.sinkSpeed(10) && t < 30 / P.sinkSpeed(40));
  // Naik lebih cepat daripada turun
  assert.ok(P.swimTime(0, 0, 40, 0, 0, 10) < P.swimTime(0, 0, 10, 0, 0, 40));
});

test("diving-physics: antar kerang dalam yang jauh lebih cepat lewat kedalaman jelajah dangkal", () => {
  const direct = 150 / P.horizSpeed(45);
  const p = P.diveProfile(150, 45, 45);
  assert.ok(p.time < direct * 0.85, `profil ${p.time} vs lurus ${direct}`);
  assert.equal(p.cruise, P.CRUISE_MIN_DEPTH);
  // Leg pendek: tidak perlu naik jauh.
  assert.ok(P.diveProfile(10, 45, 45).cruise > 40);
});

test("diving-physics: cruiseTegak naik dulu, meluncur, lalu menyerahkan fase turun", () => {
  assert.equal(P.cruiseTegak(150, 45, 45), 1);
  assert.equal(P.cruiseTegak(150, 1, 45), 0);
  assert.equal(P.cruiseTegak(20, 1, 45), null);
  assert.equal(P.cruiseTegak(5, 45, 45), null);
});

test("diving-physics: semua batuBesar berada di hamparan pasir yang tercatat", () => {
  assert.equal(P.ROCK_FIELDS.length, 3);
  assert.ok(P.ROCK_TOP_MAX > 5 && P.ROCK_TOP_MAX < 6);
});
