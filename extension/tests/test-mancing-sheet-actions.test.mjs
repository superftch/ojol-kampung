// Tes alur sheet async (toko umpan, kapal) dan klien API game lewat import, dengan DOM palsu.
import test from "node:test";
import assert from "node:assert/strict";
import { GAME_SEL } from "../src/features/mancing/game-dom.ts";
import {
  runBaitShop, runAutoUpgrade, switchRod, waitFor, equipBestOwnedRod
} from "../src/features/mancing/sheet-actions.ts";
import { createGameApi } from "../src/features/mancing/game-api.ts";

/** Elemen palsu: selector -> elemen dicari lewat peta (GAME_SEL menghasilkan string tetap). */
function el(name, { disabled = false, text = "", attrs = {}, children = {}, all = {} } = {}) {
  return {
    name, disabled, textContent: text,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    querySelector: (sel) => children[sel] ?? null,
    querySelectorAll: (sel) => all[sel] ?? []
  };
}

function makeDeps(root) {
  const clicks = [];
  const statuses = [];
  return {
    clicks, statuses,
    deps: {
      root,
      click: (e) => { if (e && !e.disabled) clicks.push(e.name); },
      pause: async () => {},
      sleep: async () => {},
      status: (title) => statuses.push(title)
    }
  };
}

const tutup = () => el("tutup");

test("toko umpan: pakai umpan milik sendiri bila stok ada, lalu tutup sheet", async () => {
  const sheet = el("toko", {
    children: {
      [GAME_SEL.pilihUmpan("umpan-cacing")]: el("pilih-cacing", { text: "Pakai · punya 4" }),
      [GAME_SEL.tutup]: tutup()
    }
  });
  const root = el("doc", { children: { [GAME_SEL.toko]: sheet } });
  const { deps, clicks } = makeDeps(root);
  const res = await runBaitShop(deps, {
    ownedOrder: ["umpan-cacing"], canBuy: true, buyTarget: "umpan-cacing", selectedBait: "umpan-cacing",
    isTernakMode: false, preferPack5: false, apiStock: () => 0
  });
  assert.deepEqual(res, { kind: "equipped", baitId: "umpan-cacing" });
  assert.deepEqual(clicks, ["pilih-cacing", "tutup"]);
});

test("toko umpan: stok habis & tidak boleh beli -> berhenti dengan notice, tidak membeli", async () => {
  const sheet = el("toko", { children: { [GAME_SEL.tutup]: tutup(), [GAME_SEL.beliUmpan("umpan-cacing")]: el("beli") } });
  const { deps, clicks } = makeDeps(el("doc", { children: { [GAME_SEL.toko]: sheet } }));
  const res = await runBaitShop(deps, {
    ownedOrder: ["umpan-cacing"], canBuy: false, buyTarget: "umpan-cacing", selectedBait: "umpan-cacing",
    isTernakMode: false, preferPack5: false, apiStock: () => 0
  });
  assert.equal(res.kind, "stopped");
  assert.match(res.notice.title, /Out of Umpan/);
  assert.equal(res.notice.state, "stopped");
  assert.deepEqual(clicks, ["tutup"]);
});

test("toko umpan: beli paket 5, pasang, tutup; buka toko lewat chip bila belum terbuka", async () => {
  const sheet = el("toko", {
    children: {
      [GAME_SEL.tutup]: tutup(),
      [GAME_SEL.beliUmpan("umpan-cumi")]: el("beli-cumi"),
      [GAME_SEL.pilihUmpan("umpan-cumi")]: el("pilih-cumi", { text: "Pakai" })
    },
    all: { [GAME_SEL.qtyRadio]: [el("q10", { text: "10" }), el("q5", { text: "5" })] }
  });
  const children = { [GAME_SEL.umpan]: el("chip") };
  const root = el("doc", { children });
  const { deps, clicks } = makeDeps(root);
  // Toko muncul setelah chip diklik.
  const origClick = deps.click;
  deps.click = (e) => { origClick(e); if (e?.name === "chip") children[GAME_SEL.toko] = sheet; };
  const res = await runBaitShop(deps, {
    ownedOrder: ["umpan-cumi"], canBuy: true, buyTarget: "umpan-cumi", selectedBait: "umpan-cumi",
    isTernakMode: false, preferPack5: true, apiStock: () => 0
  });
  assert.deepEqual(res, { kind: "bought", baitId: "umpan-cumi", qty: 5 });
  assert.deepEqual(clicks, ["chip", "q5", "beli-cumi", "pilih-cumi", "tutup"]);
});

test("toko umpan: umpan ikan tidak dibeli; toko tidak muncul -> no-shop", async () => {
  const sheet = el("toko", { children: { [GAME_SEL.tutup]: tutup() } });
  const { deps } = makeDeps(el("doc", { children: { [GAME_SEL.toko]: sheet } }));
  const res = await runBaitShop(deps, {
    ownedOrder: [], canBuy: true, buyTarget: "umpan-ikan", selectedBait: "umpan-ikan",
    isTernakMode: false, preferPack5: false, apiStock: () => 0
  });
  assert.equal(res.kind, "stopped");

  const { deps: deps2 } = makeDeps(el("doc", { children: { [GAME_SEL.umpan]: el("chip") } }));
  assert.deepEqual(await runBaitShop(deps2, {
    ownedOrder: [], canBuy: true, buyTarget: "umpan-cacing", selectedBait: "umpan-cacing",
    isTernakMode: false, preferPack5: false, apiStock: () => 0
  }), { kind: "no-shop" });
});

function kapalRoot(children) {
  const sheet = el("kapal", { children: { [GAME_SEL.tabJoran]: el("tab-joran"), [GAME_SEL.tutup]: tutup(), ...children } });
  return el("doc", { children: { [GAME_SEL.kapal]: sheet } });
}

test("ganti joran ternak: pilih kandidat pertama yang tersedia", async () => {
  const root = kapalRoot({ [GAME_SEL.joranPilih("joran-tonda")]: el("pilih-tonda") });
  const { deps, clicks } = makeDeps(root);
  const chosen = await switchRod(deps, [{ id: "joran-samudra", nama: "S" }, { id: "joran-tonda", nama: "T" }]);
  assert.deepEqual(chosen, { id: "joran-tonda", nama: "T" });
  assert.deepEqual(clicks, ["tab-joran", "pilih-tonda", "tutup"]);
});

test("auto-upgrade: beli joran tertinggi; gagal pilih -> tandai gagal dan pakai joran terbaik", async () => {
  const ok = kapalRoot({
    [GAME_SEL.joranBeli("joran-samudra")]: el("beli-samudra"),
    [GAME_SEL.joranPilih("joran-samudra")]: el("pilih-samudra")
  });
  const a = makeDeps(ok);
  const resOk = await runAutoUpgrade(a.deps, { isTernakMode: false, failed: {}, saldoKoin: 0 });
  assert.deepEqual(resOk.installed, ["Joran Samudra (2x Ikan Raksasa)"]);
  assert.equal(resOk.failedId, null);

  const fail = kapalRoot({
    [GAME_SEL.joranBeli("joran-samudra")]: el("beli-samudra"),
    [GAME_SEL.joranPilih("joran-tonda")]: el("pilih-tonda")
  });
  const b = makeDeps(fail);
  const resFail = await runAutoUpgrade(b.deps, { isTernakMode: false, failed: {}, saldoKoin: 0 });
  assert.equal(resFail.failedId, "joran-samudra");
  assert.deepEqual(b.clicks, ["tab-joran", "beli-samudra", "pilih-tonda", "tutup"]);

  // Yang pernah gagal tidak dicoba lagi; karang dilewati saat Ternak.
  const c = makeDeps(kapalRoot({ [GAME_SEL.joranBeli("joran-samudra")]: el("beli-samudra"), [GAME_SEL.joranBeli("joran-karang")]: el("beli-karang") }));
  const resSkip = await runAutoUpgrade(c.deps, { isTernakMode: true, failed: { "joran-samudra": true }, saldoKoin: 0 });
  assert.deepEqual(resSkip.installed, []);
  assert.ok(!c.clicks.includes("beli-samudra") && !c.clicks.includes("beli-karang"));
});

test("auto-upgrade: joran terbaik sudah aktif tidak diganti ke joran lebih rendah", () => {
  const sheet = el("kapal", {
    children: {
      [GAME_SEL.joranPilih("joran-samudra")]: el("pilih-samudra", { attrs: { "aria-pressed": "true" } }),
      [GAME_SEL.joranPilih("joran-tonda")]: el("pilih-tonda", { attrs: { "aria-pressed": "false" } })
    }
  });
  const clicks = [];
  equipBestOwnedRod({ click: (e) => clicks.push(e.name) }, sheet, false, true);
  assert.deepEqual(clicks, []);
});

test("auto-upgrade: beli pendingin bila joran bagus dimiliki & koin cukup", async () => {
  const root = kapalRoot({
    [GAME_SEL.joranPilih("joran-tonda")]: el("pilih-tonda", { attrs: { "aria-pressed": "true" } }),
    [GAME_SEL.tabTambahan]: el("tab-tambahan"),
    [GAME_SEL.beliPendingin]: el("beli-pendingin")
  });
  const { deps, clicks } = makeDeps(root);
  const res = await runAutoUpgrade(deps, { isTernakMode: false, failed: {}, saldoKoin: 12 });
  assert.deepEqual(res.installed, ["pendingin"]);
  assert.equal(res.refetch, true);
  assert.deepEqual(clicks, ["tab-joran", "tab-tambahan", "beli-pendingin", "tutup"]);
});

test("waitFor: menunggu elemen muncul, berhenti pada batas waktu", async () => {
  let n = 0;
  const sleeps = [];
  const deps = { pause: async () => {}, sleep: async (ms) => { sleeps.push(ms); } };
  assert.equal(await waitFor(deps, () => (++n >= 3 ? "ok" : null)), "ok");
  assert.equal(sleeps.length, 2);
  assert.equal(await waitFor(deps, () => null, 300), null);
});

test("gameApi: GET no-store, POST JSON, galat server jadi Error berpesan", async () => {
  const calls = [];
  const api = createGameApi(async (url, init) => {
    calls.push({ url, init });
    if (url === "/bad") return { ok: false, status: 409, json: async () => ({ error: { message: "Tas penuh" } }) };
    if (url === "/nojson") return { ok: false, status: 502, json: async () => { throw new SyntaxError("x"); } };
    return { ok: true, status: 200, json: async () => ({ ok: 1 }) };
  });
  assert.deepEqual(await api.get("/api/pancing"), { ok: 1 });
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.credentials, "same-origin");
  await api.post("/api/pancing", { aksi: "habiskan" });
  assert.equal(calls[1].init.method, "POST");
  assert.equal(calls[1].init.body, JSON.stringify({ aksi: "habiskan" }));
  await assert.rejects(api.post("/bad", {}), /Tas penuh/);
  await assert.rejects(api.get("/nojson"), /HTTP 502/);
});
