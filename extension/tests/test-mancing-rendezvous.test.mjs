import test from "node:test";
import assert from "node:assert/strict";
import {
  MEET_DIRECT_M, MEET_MIN_GUESTS, createSpeedTracker, meetFraction, planRendezvous, stabilizeMeet
} from "../src/features/mancing/rendezvous.ts";

test("rendezvous: titik temu dibagi sesuai kecepatan Host & tamu", () => {
  assert.equal(meetFraction(6, 2), 0.75, "Host 3x lebih cepat menempuh 3/4 jarak");
  assert.equal(meetFraction(null, null), 0.5);
  assert.equal(meetFraction(4, null), 0.5, "kecepatan tamu tak diketahui = sama dengan Host");
  assert.equal(meetFraction(0, 3), 0.5, "0 dianggap tidak diketahui");

  const plan = planRendezvous({
    host: { x: 0, z: 0 }, hostSpeed: 6, seatedGuests: MEET_MIN_GUESTS,
    pending: [{ name: "Ani", pos: { x: 400, z: 0 }, speed: 2 }]
  });
  assert.deepEqual(plan, { x: 300, z: 0, name: "Ani", etaSec: 50, midway: true });
});

test("rendezvous: berlaku sejak tamu pertama dan memilih tamu yang paling cepat ditemui", () => {
  const base = { host: { x: 0, z: 0 }, hostSpeed: 5 };
  const pending = [
    { name: "Jauh-Lambat", pos: { x: 300, z: 0 }, speed: 1 },
    { name: "Jauh-Cepat", pos: { x: 0, z: 400 }, speed: 15 },
    { name: "Tanpa-Posisi", pos: null, speed: 10 }
  ];
  assert.equal(MEET_MIN_GUESTS, 1);
  assert.equal(planRendezvous({ ...base, pending, seatedGuests: 0 }), null, "belum ada tamu berkursi");
  const solo = planRendezvous({ ...base, seatedGuests: 1, pending: [pending[0]] });
  assert.deepEqual([solo.name, solo.x, solo.midway], ["Jauh-Lambat", 250, true], "satu tamu pun bertemu di tengah: 300*5/6");
  const plan = planRendezvous({ ...base, pending, seatedGuests: 3 });
  assert.equal(plan.name, "Jauh-Cepat", "400/(5+15)=20 dtk < 300/(5+1)=50 dtk");
  assert.deepEqual([plan.x, plan.z], [0, 100]);

  // Sudah dekat: Host langsung ke posisi tamu (tidak perlu bertemu di tengah)
  const near = planRendezvous({ ...base, seatedGuests: 3, pending: [{ name: "Dekat", pos: { x: MEET_DIRECT_M - 1, z: 0 }, speed: 5 }] });
  assert.equal(near.midway, false);
  assert.equal(near.x, MEET_DIRECT_M - 1);

  // Dijepit ke perairan aman Host
  const clamped = planRendezvous({ ...base, seatedGuests: 4, pending: [pending[0]], clamp: (p) => ({ x: Math.min(p.x, 100), z: p.z }) });
  assert.equal(clamped.x, 100);
  assert.equal(planRendezvous({ ...base, seatedGuests: 3, pending: [] }), null);
});

test("rendezvous: titik temu stabil (histeresis) & pelacak kecepatan jelajah", () => {
  const a = { x: 100, z: 0, name: "Ani" };
  assert.equal(stabilizeMeet(a, { x: 110, z: 5, name: "ani" }), a, "geser kecil: titik lama dipertahankan");
  assert.deepEqual(stabilizeMeet(a, { x: 160, z: 0, name: "Ani" }), { x: 160, z: 0, name: "Ani" });
  assert.deepEqual(stabilizeMeet(a, { x: 100, z: 0, name: "Budi" }).name, "Budi", "tamu berganti");
  assert.equal(stabilizeMeet(a, null), null);

  const t = createSpeedTracker();
  assert.equal(t.value(), null, "belum pernah melaju");
  t.sample(0, 0);
  t.sample(8, 1000);
  t.sample(-9, 2000); // mundur tetap dihitung kecepatan
  assert.equal(t.value(), 9);
  t.sample(0, 60000); // diam lama: kecepatan jelajah tetap diingat
  assert.equal(t.value(), 9);
  t.sample(4, 120000); // melaju pelan lama: puncak meluruh, tidak di bawah laju sekarang
  assert.ok(t.value() >= 4 && t.value() < 9);
  t.sample("x", 121000);
  assert.ok(t.value() >= 4);
});
