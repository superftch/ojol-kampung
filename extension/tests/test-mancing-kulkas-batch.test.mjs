// Kulkas ambil/pindah per potongan masukMaks (bawaan 20), urutan Tas (termahal/terbaru), dan
// rincian lot Kulkas dengan perkiraan tanggal basi.
import test from "node:test";
import assert from "node:assert/strict";

const { createKulkasStore, orderTasIkan, chunkQty, getTasFishId } = await import("../src/features/mancing/kulkas.ts");
const { renderIkanPanel, bindIkanPanel, spoilDateText } = await import("../src/features/mancing/kulkas-panel.ts");

function makeStore({ kulkasBody, onPost }) {
  const calls = [];
  const fetch = async (url, opts = {}) => {
    const body = opts.body ? JSON.parse(opts.body) : undefined;
    calls.push({ url, method: opts.method || "GET", body });
    const reply = (status, b) => ({ ok: status < 400, status, json: async () => b });
    if (url === "/api/rumah/kulkas" && !opts.method) return reply(200, kulkasBody());
    if (url === "/api/rumah/kulkas") return onPost(body, reply);
    if (url === "/api/daily") return reply(200, { bag: [], ikanLaut: [] });
    return reply(200, {});
  };
  const store = createKulkasStore({
    fetch,
    profile: () => ({ tasIkan: 0, tasMaks: 35, jualHariIni: 0, jualMaks: 30, tasIsi: [] }),
    now: () => 1_000,
    render: () => {},
    fetchPancingData: async () => {},
    sleep: async () => {},
    requestId: () => "r"
  });
  return { store, calls };
}

const posts = (calls) => calls.filter((c) => c.method === "POST").map((c) => c.body);

test("chunkQty: pecah per batas, sisa di potongan terakhir", () => {
  assert.deepEqual(chunkQty(59, 20), [20, 20, 19]);
  assert.deepEqual(chunkQty(20, 20), [20]);
  assert.deepEqual(chunkQty(0, 20), []);
  assert.deepEqual(chunkQty(5, 0), [5], "batas tidak valid → bawaan 20");
  assert.deepEqual(chunkQty(Infinity, 20), [], "qty tidak hingga tidak membuat loop tanpa akhir");
});

test("ambil semua ikan dari Kulkas: 59 → 20 + 20 + 19, bukan satu POST yang ditolak", async () => {
  const { store, calls } = makeStore({
    kulkasBody: () => ({ kulkas: { id: "k" }, awetHari: 14, isi: [], sumber: { laut: 0 } }),
    onPost: (body, reply) => (body.qty > 20
      ? reply(400, { error: { message: "Ambil 1 sampai 20 sekaligus." } })
      : reply(200, { qty: body.qty, kulkas: { kulkas: { id: "k" }, awetHari: 14, isi: [], sumber: { laut: 0 } } }))
  });
  await store.runKulkasAction("ambil", [{ bahan: "ikan", qty: 59 }]);
  assert.deepEqual(posts(calls).map((b) => b.qty), [20, 20, 19]);
  assert.ok(posts(calls).every((b) => b.aksi === "ambil" && b.bahan === "ikan"));
  assert.equal(store.state.statusText, "Took 59 items to Tas Harian.");
  assert.equal(store.state.statusTone, "ok");
  assert.equal(store.state.busy, false);
});

test("ambil: masukMaks dari server dipakai; gagal di tengah melaporkan jumlah yang sudah terambil", async () => {
  let n = 0;
  const { store, calls } = makeStore({
    kulkasBody: () => ({ kulkas: { id: "k" }, awetHari: 14, masukMaks: 10, isi: [], sumber: { laut: 0 } }),
    onPost: (body, reply) => (++n === 3
      ? reply(400, { error: { message: "Tas Harian penuh." } })
      : reply(200, { qty: body.qty }))
  });
  await store.fetchKulkasData(true, false);
  assert.equal(store.state.masukMaks, 10);
  await store.runKulkasAction("ambil", [{ bahan: "ikan", qty: 25 }]);
  assert.deepEqual(posts(calls).map((b) => b.qty), [10, 10, 5]);
  assert.equal(store.state.statusText, "Took 20 of 25 items to Tas Harian. Tas Harian penuh.");
  assert.equal(store.state.statusTone, "warn");
});

test("ambil: server mengembalikan qty 0 → berhenti (tanpa loop tanpa akhir)", async () => {
  const { store, calls } = makeStore({
    kulkasBody: () => ({ kulkas: { id: "k" }, awetHari: 14, isi: [], sumber: { laut: 0 } }),
    onPost: (_body, reply) => reply(200, { qty: 0 })
  });
  store.state.selectedKulkasBahans.add("ikan");
  await store.runKulkasAction("ambil", [{ bahan: "ikan", qty: 59 }]);
  assert.equal(posts(calls).length, 1);
  assert.equal(store.state.statusText, "Took 0 of 59 items to Tas Harian.");
  assert.equal(store.state.statusTone, "warn");
  assert.ok(store.state.selectedKulkasBahans.has("ikan"), "pilihan dipertahankan bila tidak terambil semua");
});

test("ambil: server memberi lebih sedikit dari diminta → berhenti dan hitung qty aktual", async () => {
  const { store, calls } = makeStore({
    kulkasBody: () => ({ kulkas: { id: "k" }, awetHari: 14, isi: [], sumber: { laut: 0 } }),
    onPost: (_body, reply) => reply(200, { qty: 7 })
  });
  await store.runKulkasAction("ambil", [{ bahan: "ikan", qty: 25 }]);
  assert.deepEqual(posts(calls).map((b) => b.qty), [20]);
  assert.equal(store.state.statusText, "Took 7 of 25 items to Tas Harian.");
});

test("pindah: gagal di potongan kedua tetap ok dengan jumlah yang sudah pindah (Smart Tas tidak makan ikan)", async () => {
  let n = 0;
  const { store } = makeStore({
    kulkasBody: () => ({ kulkas: { id: "k" }, awetHari: 14, isi: [], sumber: { laut: 35 } }),
    onPost: (_body, reply) => (++n === 2 ? reply(400, { error: { message: "Kulkas penuh." } }) : reply(200, {}))
  });
  const res = await store.moveTasToKulkas();
  assert.deepEqual(res, { ok: true, moved: 20, error: "Kulkas penuh." });
  assert.equal(store.state.statusText, "Moved 20 of 35 sea fish to Kulkas. Kulkas penuh.");
  assert.equal(store.state.statusTone, "warn");
});

test("pindah semua ke Kulkas: 35 ikan laut → 20 + 15", async () => {
  const { store, calls } = makeStore({
    kulkasBody: () => ({ kulkas: { id: "k" }, awetHari: 14, isi: [], sumber: { laut: 35 } }),
    onPost: (body, reply) => (body.qty > 20 ? reply(400, { error: { message: "Masukkan 1 sampai 20 sekaligus." } }) : reply(200, {}))
  });
  const res = await store.moveTasToKulkas();
  assert.deepEqual(res, { ok: true, moved: 35 });
  assert.deepEqual(posts(calls).map((b) => b.qty), [20, 15]);
  assert.ok(posts(calls).every((b) => b.aksi === "masuk" && b.sumber === "laut"));
});

test("orderTasIkan: termahal (bawaan) atau terbaru = urutan server dibalik; input tidak berubah", () => {
  const items = [
    { lemparId: "a", hargaMilli: 500 },
    { lemparId: "b", hargaMilli: 2000 },
    { lemparId: "c", hargaMilli: 900 }
  ];
  assert.deepEqual(orderTasIkan(items, "price").map(getTasFishId), ["b", "c", "a"]);
  assert.deepEqual(orderTasIkan(items, "newest").map(getTasFishId), ["c", "b", "a"]);
  assert.deepEqual(items.map(getTasFishId), ["a", "b", "c"]);
});

function makePanel() {
  const makeEl = (id) => ({
    id, textContent: "", innerHTML: "", disabled: false, scrollTop: 0, style: {}, dataset: {}, onclick: null, listeners: {}, value: "",
    addEventListener(type, fn) { this.listeners[type] = fn; }
  });
  const ids = ["ks-tas-title", "ks-tas-sort", "ks-tas-list", "ks-tas-select-all", "ks-kulkas-badge", "ks-kulkas-list", "ks-panel-ikan"];
  const elems = Object.fromEntries(ids.map((id) => [id, makeEl(id)]));
  return { elems, root: { getElementById: (id) => elems[id] || null } };
}

test("panel: pilihan urutan Tas mengubah urutan baris", async () => {
  const { store } = makeStore({ kulkasBody: () => ({}), onPost: (_b, r) => r(200, {}) });
  const { state } = store;
  state.hasDailyIkanLaut = true;
  state.ikanLaut = [
    { lemparId: "old", nama: "Kembung", gram: 400, hargaMilli: 600 },
    { lemparId: "mid", nama: "Marlin", gram: 9000, hargaMilli: 4800 },
    { lemparId: "new", nama: "Tuna", gram: 5000, hargaMilli: 2500 }
  ];
  const { elems, root } = makePanel();
  const view = { state, profile: { tasIkan: 3, tasMaks: 35, jualHariIni: 0, jualMaks: 30 }, inventory: store.getInventoryTasIkan };
  const render = () => renderIkanPanel(root, view);
  bindIkanPanel(root, { ...view, render, refresh() {}, runTasBatchAction() {}, moveTasToKulkas() {}, runKulkasAction() {}, sellDailyBagIkan() {} });
  const order = () => Array.from(elems["ks-tas-list"].innerHTML.matchAll(/data-lempar-id="([^"]+)"/g), (m) => m[1]);

  render();
  assert.deepEqual(order(), ["mid", "new", "old"]);
  assert.equal(elems["ks-tas-sort"].value, "price");

  elems["ks-panel-ikan"].listeners.change({ target: { id: "ks-tas-sort", value: "newest" } });
  assert.equal(state.tasSort, "newest");
  assert.deepEqual(order(), ["new", "mid", "old"]);
});

test("panel: Kulkas menampilkan lot per sisa hari dengan perkiraan tanggal basi (WIB)", () => {
  const { store } = makeStore({ kulkasBody: () => ({}), onPost: (_b, r) => r(200, {}) });
  const { state } = store;
  const now = Date.UTC(2026, 11, 5, 3, 0); // Sat, Dec 5 2026 10:00 WIB
  Object.assign(state, { loaded: true, kulkas: { id: "k" }, awetHari: 14 });
  state.isi = [
    { bahan: "ikan", qty: 20, sisaHari: 10 },
    { bahan: "ikan", qty: 39, sisaHari: 12 }
  ];
  const { elems, root } = makePanel();
  renderIkanPanel(root, { state, profile: { tasIkan: 0, tasMaks: 35, jualHariIni: 0, jualMaks: 30 }, inventory: () => [], now: () => now });
  const html = elems["ks-kulkas-list"].innerHTML;
  assert.match(html, /Fish × 59/);
  assert.match(html, /10 days left · Tue, Dec 15/, "baris utama: lot paling cepat basi + tanggal");
  assert.match(html, /20 × 10 days left<\/span><span[^>]*>Spoils Tue, Dec 15/);
  assert.match(html, /39 × 12 days left<\/span><span[^>]*>Spoils Thu, Dec 17/);
  assert.equal(spoilDateText(1, now), "Sun, Dec 6", "sisaHari 1 = basi besok");

  // Satu lot saja: tidak ada daftar lot tambahan.
  state.isi = [{ bahan: "ikan", qty: 59, sisaHari: 10 }];
  renderIkanPanel(root, { state, profile: { tasIkan: 0, tasMaks: 35, jualHariIni: 0, jualMaks: 30 }, inventory: () => [], now: () => now });
  assert.doesNotMatch(elems["ks-kulkas-list"].innerHTML, /ks-kulkas-lots/);
});
