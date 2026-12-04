// R2 (docs/CONTENT-GUIDELINES.md): teks kartu "Today" popup English-first, pola auth/galat
// konsisten, nama game dipertahankan. Diuji lewat fungsi murni status.ts.
import test from "node:test";
import assert from "node:assert/strict";

const s = await import("../src/entrypoints/popup/status.ts");
const lint = await import("../scripts/check-ui-text.ts");

const ok = (data) => ({ ok: true, status: 200, authError: false, data });
const auth = { ok: false, status: 401, authError: true, data: null };
const fail = { ok: false, status: 500, authError: false, data: null };
const NOW = Date.UTC(2026, 11, 2, 10, 0, 0);

test("auth failures say sign-in is required, other failures say couldn't load", () => {
  const authView = s.describeDailyStatus({ curugRes: auth, seberangRes: auth, divingRes: auth, mancingRes: auth, ojolRes: auth, kebutuhanRes: auth }, NOW, 0);
  for (const line of [authView.berburuJatah, authView.mutiara, authView.mancing, authView.ojol.line, authView.kebutuhan.line]) {
    assert.deepEqual(line, { text: "Sign-in required", tone: "empty" });
  }
  assert.equal(authView.ojol.sub, "Open KampungSebelah and sign in.");
  const failView = s.describeDailyStatus({ curugRes: fail, divingRes: fail, mancingRes: fail, ojolRes: fail, kebutuhanRes: fail }, NOW, 0);
  for (const line of [failView.berburuJatah, failView.mutiara, failView.mancing, failView.ojol.line, failView.kebutuhan.line]) {
    assert.deepEqual(line, { text: "Couldn't load", tone: "empty" });
  }
  assert.equal(failView.kebutuhan.sub, "Kebutuhan status unavailable. Try again.");
  assert.equal(failView.mancingSub, "Tas: –");
  assert.equal(failView.berburuCurug, "–");
});

test("Today: Ojol, Kebutuhan and Kerja Malam are separate rows with their own tone", () => {
  const asleep = s.describeKebutuhan({ kebutuhanRes: ok({ asleep: true, needs: [] }) });
  assert.deepEqual(asleep.line, { text: "Asleep", tone: "empty" });
  assert.deepEqual(s.describeOjol({ ojolRes: ok({ mitra: false }) }).line, { text: "Not a partner yet", tone: "empty" });
  const low = s.describeKebutuhan({ kebutuhanRes: ok({ needs: [{ id: "lapar", value: 12 }, { id: "haus", value: 80 }], kondisi: { bau: true } }) });
  assert.deepEqual(low, { line: { text: "Lapar 12%", tone: "warn" }, sub: "Smelly · Shower soon." });
  assert.deepEqual(s.describeOjol({ ojolRes: ok({ mitra: true, trip: true, bars: {} }) }).line, { text: "On a trip", tone: "ok" });
  assert.deepEqual(s.describeOjol({ ojolRes: ok({ mitra: true, bars: { bensin: 10, kendaraan: 20 } }) }).line, { text: "Needs fuel and service", tone: "warn" });
  assert.deepEqual(s.describeKerjaMalam({ kerjaMalamRes: ok({ enabled: true, buka: false }) }).line, { text: "Closed", tone: "empty" });
  assert.equal(s.describeKerjaMalam({ kerjaMalamRes: ok({ enabled: true, buka: true, lampuMati: [1, 2] }) }).sub, "2 lights out");
  assert.equal(s.describeKerjaMalam({}), null, "no response: row hidden");
  assert.equal(s.describeKerjaMalam({ kerjaMalamRes: ok({ enabled: false }) }), null, "feature off: row hidden");
});

test("countdowns use h/m units and WIB labels", () => {
  // 23:30 WIB → reset dalam 30m; Jam Angker aktif.
  const t = Date.UTC(2026, 11, 2, 16, 30, 0);
  assert.equal(s.formatWibResetCountdown(t).text, "Resets 00:00 WIB (30m)");
  assert.equal(s.formatTpuAngkerStatus(t).label, "Active · 3h 30m left");
  assert.equal(s.formatTpuAngkerStatus(t).sub, "Jam Angker in progress · 23:00–03:00 WIB");
  assert.equal(s.formatTpuAngkerStatus(Date.UTC(2026, 11, 2, 13, 15, 0)).label, "Starts in 2h 45m");
});

test("every Today card string passes the terminology lint", () => {
  const views = [
    s.describeDailyStatus({ curugRes: ok({ hariIni: 1, perHari: 5, kuota: { "babi-hutan": 2, celeng: 1 } }), divingRes: ok({ mutiara: { perHari: 4, ketemu: 1, dipegang: 2, langka: { perHari: 1 } } }), mancingRes: ok({ jual: { hariIni: 3, maks: 30 }, tas: { ikan: 2, maks: 20 } }), ojolRes: ok({ mitra: true, bars: { bensin: 10 } }) }, NOW, 0),
    s.describeDailyStatus({}, NOW, 0)
  ];
  for (const v of views) {
    for (const value of Object.values(v)) {
      const texts = typeof value === "string" ? [value] : [value?.text, value?.line?.text, value?.sub];
      for (const text of texts) {
        if (typeof text === "string") assert.deepEqual([...lint.checkText(text), ...lint.checkGlyphs(text)], [], text);
      }
    }
  }
});

test("healthy Kebutuhan shows the lowest need in plain words", () => {
  const v = s.describeKebutuhan({ kebutuhanRes: ok({ needs: [{ id: "lapar", value: 64 }, { id: "haus", value: 80 }] }) });
  assert.deepEqual(v, { line: { text: "Lowest 64%", tone: "ok" }, sub: "Lowest need: Lapar" });
});

test("Today uses the same need names as the Kebutuhan HUD (NEED_META), not raw ids", () => {
  const v = s.describeKebutuhan({ kebutuhanRes: ok({ needs: [{ id: "makan", value: 12 }, { id: "kendaraan", value: 90 }] }) });
  assert.deepEqual(v.line, { text: "Makan 12%", tone: "warn" });
  const legacy = s.parseKebutuhanStatus({ energi: 20, lapar: 80 });
  assert.equal(legacy.minLabel, "Energi");
});
