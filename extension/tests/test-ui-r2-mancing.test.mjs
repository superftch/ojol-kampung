import test from "node:test";
import assert from "node:assert/strict";

// R2 Mancing: teks UI English-first (CONTENT-GUIDELINES). Menguji markup/fungsi render/format/pesan
// yang diekspor (bukan teks sumber): tab, label state, istilah, satuan koin, galat, dan aksesibilitas.
const hud = await import("../src/features/mancing/hud.ts");
const protection = await import("../src/features/mancing/protection.ts");
const report = await import("../src/features/mancing/report.ts");
const loot = await import("../src/features/mancing/loot.ts");
const plan = await import("../src/features/mancing/plan.ts");
const settings = await import("../src/features/mancing/settings.ts");
const lobbyPanel = await import("../src/features/mancing/lobby-panel.ts");
const lobbyRules = await import("../src/features/mancing/lobby-rules.ts");
const crewPanel = await import("../src/features/mancing/crew-panel.ts");
const crew = await import("../src/features/mancing/crew.ts");
const gameDom = await import("../src/features/mancing/game-dom.ts");
const catchRules = await import("../src/features/mancing/catch-rules.ts");
const kulkas = await import("../src/features/mancing/kulkas.ts");
const kulkasPanel = await import("../src/features/mancing/kulkas-panel.ts");
const lint = await import("../scripts/check-ui-text.ts");

const markup = hud.renderMancingHudMarkup("https://lobby.test");
const textOf = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ");
const tabLabel = (id) => markup.match(new RegExp(`id="ks-tab-${id}"[^>]*>([^<]*)<`))?.[1];
const BANNED = [/\bON\b/, /\bOFF\b/, /\bIDLE\b/, /\bLIVE\b/, /\b(Mulai|Berhenti|Pengaturan|Ringkasan|Riwayat|Simpan|Jual Semua|Makan Semua|Belum|Gagal|Menunggu|Pilih|ekor|Laba)\b/];

test("HUD Mancing: tab, ARIA tablist, disclosure, dan tombol mini window", () => {
  assert.deepEqual(["main", "lobby", "ikan", "history", "settings"].map(tabLabel), ["Overview", "Lobby", "Fish", "History", "Setup"]);
  assert.deepEqual([...hud.MANCING_HUD_TABS], ["main", "lobby", "ikan", "history", "settings"], "id tab tidak berubah");
  assert.match(markup, /role="tablist" aria-label="Mancing sections"/);
  assert.match(markup, /id="ks-tab-main"[^>]*aria-controls="ks-panel-main"[^>]*aria-selected="true"/);
  assert.match(markup, /id="ks-tab-ikan"[^>]*aria-selected="false"[^>]*tabindex="-1"[^>]*role="tab"/);
  assert.match(markup, /<details class="[^"]*" id="ks-settings-advanced">\s*<summary>Advanced<\/summary>/);
  assert.match(markup, /<details class="[^"]*" id="ks-lobby-diagnostics">\s*<summary>Diagnostics<\/summary>/);
  assert.match(markup, /id="ks-mancing-mini-win"[^>]*aria-label="Open mini window"/);
});

test("HUD Mancing: status awal Ready, istilah baru, dan tanpa ON/OFF/IDLE/LIVE atau label Indonesia", () => {
  assert.match(markup, /id="ks-mancing-live-badge"[^>]*>Ready<\/span>/);
  assert.match(markup, /id="ks-mancing-lastone-btn"[^>]*aria-pressed="false"[^>]*>\s*Finish current catch\s*</);
  const text = textOf(markup);
  for (const phrase of ["Press Start to begin.", "Start", "Keep awake", "No tab discard", "Auto Gulung (with line protection)",
    "Keep 1 Tas slot free", "Stop when", "Selling", "Sell quota used and Tas full (50/50)", "Sell quota used (30/30)", "Out of Umpan",
    "Sell all", "Eat all", "Move all to Kulkas", "Copy crew log", "Just go", "Bait farm", "Laut Lepas"]) {
    assert.ok(text.includes(phrase), phrase);
  }
  // Nama item game di dropdown Just go tetap.
  for (const bait of ["Cacing Laut", "Udang Hidup", "Potongan Cumi", "Ikan Kecil Hidup"]) assert.ok(text.includes(bait), bait);
  for (const banned of BANNED) assert.doesNotMatch(text, banned);
  assert.deepEqual(lint.checkText(text.replace(/Cacing Laut|Udang Hidup|Potongan Cumi|Ikan Kecil Hidup/g, "")), []);
});

test("perlindungan tab: label state sentence case (Keep awake / No tab discard)", () => {
  assert.deepEqual({ ...protection.PROTECTION_LABELS }, { idle: "Inactive", pending: "Checking…", active: "Active", failed: "Failed" });
});

test("label turunan: template, aksi riwayat, status lobby, sonar, dan aturan berhenti", () => {
  assert.equal(hud.templateLabel("just-go", "normal"), "Just go");
  assert.equal(hud.templateLabel("ternak-ikan", "normal"), "Bait farm");
  assert.equal(hud.templateLabel("ternak-ikan", "agresif"), "Bait farm · Aggressive");
  assert.equal(hud.templateLabel("numpang", "normal"), "Ride along");
  assert.equal(hud.templateLabel("laut-lepas", "normal"), "Laut Lepas", "nama tempat game dipertahankan");
  // Kunci riwayat tersimpan (Indonesia) diterjemahkan hanya saat tampil.
  assert.deepEqual(["Jual", "Simpan", "Lepas", "Buang", "Makan", "Umpan", "Dimakan", "Putus", "Batal"].map(hud.historyActionLabel),
    ["Sold", "Kept", "Released", "Discarded", "Eaten", "Made Umpan", "Umpan eaten", "Line snapped", "Pulled in"]);
  assert.equal(hud.historyActionLabel(""), "–");
  assert.equal(hud.lobbyStatusLabel("menuju-spot"), "Heading to spot");
  assert.equal(hud.crowdLabel("Ramai"), "Busy");
  assert.equal(gameDom.formatSonarText({ depth: 32, crowd: "Sepi", bars: 2 }), "32m (Quiet · 2/5)");
  assert.equal(hud.stopRuleOptionLabel("sell-full", 30, 20), "Sell quota used (30/30)");
  assert.equal(hud.stopRuleOptionLabel("all-full", 30, 20), "Sell quota used and Tas full (50/50)");
  assert.equal(hud.stopRuleOptionLabel("bait-empty", 30, 20), "Out of Umpan");
});

test("riwayat: entri lama tetap kompatibel, satuan koin & durasi English", () => {
  const row = report.formatHistoryRowData({ name: "Ikan Lepas (Kendur)", bait: "Cumi", sellPrice: 0, profit: -0.2, action: "Lepas", isLoss: true, caughtAt: 0, waitMs: 90000 });
  assert.equal(row.nameText, "Fish escaped (slack line)", "nama kehilangan lama diterjemahkan saat tampil");
  assert.equal(row.actionText, "Released");
  assert.equal(row.profitText, "−0.20");
  assert.equal(report.getHistoryActionKind("Simpan", false), report.getHistoryActionKind("simpan", false), "gaya tetap memakai kunci tersimpan");
  assert.equal(report.formatWaitMinutes(90000), "1.5 min");
  assert.equal(report.formatDurationCompact(3_725_000), "1h 2m");
  assert.equal(report.formatSignedKoinNumber(1.5), "+1.50");
  assert.equal(report.formatSignedKoinNumber(-0.004), "0.00", "tidak ada −0.00");
  assert.equal(catchRules.classifyBaitLoss({ reason: "putus", noticeHint: "", source: "", hiddenHint: false, message: "" }).name, "Line snapped");
});

test("berhenti otomatis: pesan English & state Completed untuk target tercapai", () => {
  const sell = loot.evaluateStopRule("sell-full", { loaded: true, jualMaks: 30, jualHariIni: 30, tasMaks: 20, tasIkan: 4 });
  assert.equal(sell.title, "Sell quota used (30/30)");
  assert.equal(sell.tone, "ok");
  assert.equal(sell.state, "completed");
  const all = loot.evaluateStopRule("all-full", { loaded: true, jualMaks: 30, jualHariIni: 30, tasMaks: 20, tasIkan: 20 });
  assert.equal(all.title, "Target reached (50/50)");
  assert.equal(all.state, "completed");
});

test("plan & konfirmasi ganti plan: English, koin berformat, nama item game dipertahankan", () => {
  assert.equal(plan.renderPlanPendingHtml(false, ""), "<b>Plan:</b> Loading…");
  assert.match(plan.renderPlanPendingHtml(true, ""), /Choose a template first \(Just go, Cumi, Bait farm or Laut Lepas\)\./);
  const html = plan.renderPlanHtml({
    loaded: true, strategi: "cumi", ternakMode: "normal", justGoCastMode: "celup", sellMethod: "above-min", sellMinPrice: 1.5, autoUmpan: false,
    ternakTarget: 0, equipped: "umpan-cumi", stok: 5, sonar: { depth: 10, crowd: "Ramai" }, target: { minDepth: 25, maxDepth: null },
    umpanIkanStok: 0, batchTarget: 10, selectedBait: "umpan-cumi", selectedBaitStock: 5, desiredRods: 1, ternakNotice: "",
    numpang: () => ({ aboard: false, kaptenNama: "", hasAjakan: false, pengajak: "" }),
    readiness: () => ({ ready: true, isNumpang: false, joranOk: true, kapalOk: true, kapalNama: "" })
  });
  assert.match(html, /sell ≥1\.50 koin, keep the rest/);
  const change = settings.describePlanChange({ type: "template", value: "ternak-ikan" }, { strategiUmpan: "cumi", justGoUmpan: "umpan-cumi", autoUmpan: false }, 0);
  assert.match(change.detail, /^Mancing is running and you have 0 Cacing Laut\. Switching to the Bait farm template may stop the run\.$/);
});

test("lobby & kru: state koneksi kanonik, galat tanpa kode HTTP, nama server di-escape", () => {
  const state = { active: false, role: null, code: "", serverStatus: "unknown", error: null, versionMismatch: null, lobby: null, scanned: [] };
  assert.equal(lobbyPanel.serverBadge(state, false).text, "Not checked");
  assert.equal(lobbyPanel.serverBadge({ ...state, serverStatus: "connected" }, false).text, "Online");
  assert.equal(lobbyPanel.serverBadge({ ...state, serverStatus: "disconnected" }, false).text, "Offline");
  const warn = console.warn;
  console.warn = () => {};
  try {
    assert.equal(lobbyRules.responseError({ ok: false, status: 502, error: "HTTP 502" }), "Couldn't reach the lobby server. Try again.");
    assert.equal(lobbyRules.responseError({ ok: false, status: 0, error: "Failed to fetch" }), lobbyRules.LOBBY_UNREACHABLE);
  } finally {
    console.warn = warn;
  }
  assert.equal(lobbyRules.responseError({ ok: false, status: 403, data: { detail: "Kamu dikeluarkan" } }), "Kamu dikeluarkan", "detail server ditampilkan apa adanya");
  const friends = crew.summarizeCrew({ kursi: 3 }, [{ id: "a", nama: "Ani", diLaut: true }, { id: "b", nama: "Budi", online: true }, { id: "c", nama: "Cici" }]).friends;
  assert.deepEqual(friends.map((f) => f.statusLabel), ["Fishing", "Online", "Offline"]);
  const view = crewPanel.buildCrewPanel({
    crewMode: "numpang", readNumpang: () => ({ aboard: false, kaptenNama: "", hasAjakan: true, pengajak: "<Cici>" }),
    kru: null, teman: [], busyId: null, error: null, friendNote: "", lobbyNames: new Set()
  });
  assert.equal(view.badgeText, "Invite received");
  assert.match(view.html, /In-game invite from &lt;Cici&gt;/);
});

test("panel Ikan: harga Tas dalam milli-koin diformat koin, badge & keadaan kosong English", () => {
  const mk = (id) => ({ id, textContent: "", innerHTML: "", disabled: false, title: "", style: {}, dataset: {}, setAttribute() {}, addEventListener() {} });
  const ids = ["ks-ikan-summary", "ks-ikan-action-status", "ks-tas-title", "ks-tas-list", "ks-tas-select-all", "ks-tas-sell-sel", "ks-tas-sell-all",
    "ks-tas-eat-sel", "ks-tas-eat-all", "ks-tas-to-kulkas", "ks-kulkas-badge", "ks-kulkas-list", "ks-kulkas-take-sel", "ks-kulkas-take-all",
    "ks-kulkas-trash", "ks-bag-ikan-row", "ks-bag-ikan-label", "ks-bag-sell-ikan", "ks-ikan-refresh", "ks-panel-ikan"];
  const els = Object.fromEntries(ids.map((id) => [id, mk(id)]));
  const root = { getElementById: (id) => els[id] ?? null };
  const state = {
    ...kulkas.createKulkasStore({ fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }), profile: () => null, now: () => 0, render() {}, fetchPancingData: async () => {}, sleep: async () => {}, requestId: () => "r" }).state,
    loaded: true, dailyLoaded: true, hasDailyIkanLaut: true, awetHari: 3, kulkas: { id: "k" },
    ikanLaut: [{ lemparId: "a", nama: "Marlin", gram: 9000, hargaMilli: 4800 }], isi: [], bagIkan: { qty: 2, sellMilli: 1250 }
  };
  kulkasPanel.renderIkanPanel(root, { state, profile: { tasIkan: 1, tasMaks: 20, jualHariIni: 0, jualMaks: 30, loaded: true }, inventory: () => state.ikanLaut });
  assert.match(els["ks-tas-list"].innerHTML, /4\.80 koin/, "4800 milli-koin = 4.80 koin");
  assert.equal(els["ks-bag-ikan-label"].textContent, "Tas Harian: 2 fish (1.25 koin each)");
  assert.equal(els["ks-kulkas-badge"].innerHTML, "<span>Keeps 3 days</span>");
  assert.match(els["ks-kulkas-list"].innerHTML, /<div class="kp-empty"><span>Kulkas is empty\.<\/span><\/div>/);
  assert.equal(els["ks-tas-select-all"].textContent, "Select all");
});

test("Kulkas: galat memuat memakai pola '<What failed>. <What to do>.'; teks server ditampilkan apa adanya, kode HTTP tidak", async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    const make = (body) => kulkas.createKulkasStore({
      fetch: async () => ({ ok: false, status: 500, json: async () => body }),
      profile: () => ({ tasIkan: 0, tasMaks: 20, jualHariIni: 0, jualMaks: 30, tasIsi: [] }),
      now: () => 0, render() {}, fetchPancingData: async () => {}, sleep: async () => {}, requestId: () => "r"
    });
    const bare = make(null);
    await bare.fetchKulkasData(true, true);
    assert.equal(bare.state.error, "Couldn't load Kulkas. Press Refresh to try again.");
    assert.doesNotMatch(`${bare.state.error} ${bare.state.dailyError}`, /HTTP|\/api\//);
    const server = make({ message: "Belum punya rumah" });
    await server.fetchKulkasData(true, true);
    assert.equal(server.state.error, "Belum punya rumah");
  } finally {
    console.warn = warn;
  }
});

// R3: panel Lobby/Kru/Ikan tanpa emoji/glyph ikon; status memakai tone (ikon SVG + data-tone), bukan warna hex.
const glyphFree = (html, what) => {
  const text = textOf(html);
  assert.deepEqual(lint.checkGlyphs(text), [], `${what}: ${text}`);
  assert.doesNotMatch(html, /style="[^"]*(color|background|border|font|padding|margin|gap)\s*:/, `${what}: tanpa style presentasi inline`);
  assert.doesNotMatch(html, /#[0-9a-f]{3,8}\b|rgba?\(/i, `${what}: tanpa literal warna`);
};

test("R3 lobby: semua keadaan panel tanpa emoji/glyph & warna literal; tombol ikon punya nama", () => {
  const member = (name, extra = {}) => ({ name, ...extra });
  const lobby = lobbyPanel.parseLobbyView({
    code: "K1", hostName: "Budi", shipName: "Kapal", status: "jemput", maxSeats: 6, spot: { x: 1, z: 2 },
    members: [member("Ani", { aboard: true }), member("Bob"), member("Cici", { waiting: true, queuePos: 2 }), member("Dedi", { invitedByHost: true }),
      member("Eko", { accepted: true }), member("Fani")],
    meet: { x: 3, z: 4, name: "Eko" }
  });
  const base = { active: true, role: "host", code: "K1", serverStatus: "connected", error: null, versionMismatch: null, lobby, scanned: [] };
  const input = { state: base, socketOpen: true, myName: "Saya", seaNames: ["Gina"], friendNames: [], penumpang: [{ id: "p1", nama: "Ani" }],
    terkirim: [{ id: "t1", nama: "Fani" }], busyId: "turunkan:p1", autoMancing: false };
  const host = lobbyPanel.renderHostInfoHtml(input, lobby);
  glyphFree(host, "host");
  for (const m of host.matchAll(/<button[^>]*>(?:<svg[^]*?<\/svg>)<\/button>/g)) assert.match(m[0], /aria-label="[^"]+"/, "tombol ikon saja wajib aria-label");
  assert.match(host, /data-lobby-decide="accept" data-lobby-name="Bob"[^>]*aria-label="Accept"[^>]*>(<svg[^]*?data-icon="success")/);
  assert.match(host, /data-tone="wait">[^]*?<b>Cici<\/b> · queued #2/);
  for (const who of ["Saya", "Ani", "Cici", "Eko", "Dedi"]) {
    const scanned = lobbyPanel.parseLobbyList([{ code: "A1", hostName: "Budi", maxSeats: 2, members: [member(who, { invitedByHost: who === "Saya" })] }]);
    glyphFree(lobbyPanel.renderJoinedGuestHtml({ ...input, myName: who }, lobby), `guest ${who}`);
    glyphFree(lobbyPanel.renderInvitesHtml(lobbyPanel.pendingInvites({ ...base, active: false, scanned }, "Saya")), "invites");
    glyphFree(lobbyPanel.renderLobbyListHtml(scanned), "list");
  }
  const err = lobbyPanel.guestInfoView({ ...input, state: { ...base, role: "guest", error: "Lobby penuh" } });
  assert.match(err.html, /data-tone="fail"><svg[^]*?data-icon="failure"[^]*?<span>Lobby penuh<\/span>/);
  for (const status of ["unknown", "checking", "connected", "disconnected"]) {
    assert.deepEqual(lint.checkGlyphs(lobbyPanel.serverBadge({ ...base, active: false, serverStatus: status }, false).text), []);
  }
});

test("R3 kru: status bertone tanpa glyph; tombol sibuk tetap berlabel dan aksi lain nonaktif", () => {
  const kru = crewPanel.parseKruView({ kursi: 3, penumpang: [{ id: "p1", nama: "Ani" }], terkirim: [{ id: "t1", nama: "Bob" }] });
  const pilot = crewPanel.buildCrewPanel({ crewMode: "pilot", readNumpang: () => ({}), kru, teman: [], busyId: "turunkan:p1", error: "Gagal", friendNote: "", lobbyNames: new Set() });
  glyphFree(pilot.html, "pilot");
  assert.match(pilot.html, /data-crew-action="turunkan" data-crew-id="p1"[^>]* aria-busy="true" disabled>[^]*Drop off<\/button>/);
  assert.match(pilot.html, /data-crew-action="batal" data-crew-id="t1"[^>]* disabled>Cancel invite<\/button>/, "satu aksi berjalan: tidak ada permintaan ganda");
  assert.match(pilot.html, /data-tone="fail">[^]*<span>Gagal<\/span>/);
  assert.equal(pilot.badgeTone, "ok");
  const aboard = crewPanel.buildCrewPanel({ crewMode: "numpang", readNumpang: () => ({ aboard: true, kaptenNama: "Budi", hasAjakan: false, pengajak: "" }),
    kru: null, teman: [], busyId: null, error: null, friendNote: "", lobbyNames: new Set() });
  glyphFree(aboard.html, "numpang");
  assert.match(aboard.html, /data-tone="warn">[^]*<span>Keep this tab open\.<\/span>/);
  assert.match(aboard.html, /<button type="button" class="ks-tpl-btn" data-crew-action="turun-self"[^>]*>Back to my boat<\/button>/);
});

test("R3 Ikan: pesan aksi Kulkas polos + tone; keadaan kosong/memuat/galat satu pola .kp-empty", async () => {
  const replies = { "/api/pancing": { ok: false, status: 400, body: { message: "Jatah habis." } } };
  const profile = { tasIkan: 1, tasMaks: 20, jualHariIni: 0, jualMaks: 30 };
  const store = kulkas.createKulkasStore({
    fetch: async (url) => { const r = replies[url] ?? { ok: true, status: 200, body: {} }; return { ok: r.ok, status: r.status, json: async () => r.body }; },
    profile: () => profile, now: () => 0, render() {}, fetchPancingData: async () => {}, sleep: async () => {}, requestId: () => "r"
  });
  const warn = console.warn;
  console.warn = () => {};
  try {
    await store.runTasBatchAction("jual", [{ lemparId: "a", nama: "Tuna", hargaMilli: 1000 }]);
  } finally {
    console.warn = warn;
  }
  assert.equal(store.state.statusText, "Jatah habis.");
  assert.equal(store.state.statusTone, "warn");
  await store.runTasBatchAction("jual", [{ nama: "Tuna" }]);
  assert.equal(store.state.statusText, "Fish IDs aren't loaded yet. Press Refresh, then try again.");
  assert.equal(store.state.statusTone, "warn");
  assert.deepEqual(lint.checkGlyphs(store.state.statusText), []);

  const mk = (id) => ({ id, textContent: "", innerHTML: "", disabled: false, title: "", style: {}, dataset: {}, addEventListener() {} });
  const ids = ["ks-ikan-action-status", "ks-tas-title", "ks-tas-list", "ks-kulkas-badge", "ks-kulkas-list"];
  const els = Object.fromEntries(ids.map((id) => [id, mk(id)]));
  const root = { getElementById: (id) => els[id] ?? null };
  const state = { ...store.state, error: "Server sibuk", dailyError: "Couldn't load Tas fish IDs.", ikanLaut: [], statusText: "Sold 1 fish", statusTone: "ok" };
  const tas = [{ nama: "Tuna", gram: 100, hargaMilli: 500 }];
  kulkasPanel.renderIkanPanel(root, { state, profile, inventory: () => tas });
  assert.equal(els["ks-ikan-action-status"].dataset.tone, "ok");
  assert.match(els["ks-ikan-action-status"].innerHTML, /data-icon="success"[^]*<span>Sold 1 fish<\/span>$/);
  assert.equal(els["ks-tas-title"].textContent, "Tas (1/20)");
  assert.match(els["ks-tas-list"].innerHTML, /<div class="kp-empty" data-tone-text data-tone="fail">[^]*<span>Couldn&#39;t load Tas fish IDs\. Press Refresh\.<\/span>/);
  assert.match(els["ks-kulkas-list"].innerHTML, /^<div class="kp-empty" data-tone-text data-tone="fail">[^]*<span>Server sibuk<\/span><\/div>$/);
  assert.equal(els["ks-kulkas-badge"].dataset.tone, "fail");
  for (const id of ids) glyphFree(els[id].innerHTML + els[id].textContent, id);
});

// --- R3: tanpa emoji/glyph, satu indikator eksekusi, tab & ikon bersama -----------------------------

const glyphsIn = (value) => typeof value === "string"
  ? lint.checkGlyphs(value)
  : Object.values(value).flatMap(glyphsIn);

test("R3 Mancing: MANCING_TEXT, pesan berhenti, dan status autopilot tanpa emoji/glyph", () => {
  assert.deepEqual(glyphsIn(hud.MANCING_TEXT), []);
  const stops = [
    loot.evaluateStopRule("sell-full", { loaded: true, jualMaks: 30, jualHariIni: 30, tasMaks: 20, tasIkan: 4 }),
    loot.evaluateStopRule("all-full", { loaded: true, jualMaks: 30, jualHariIni: 30, tasMaks: 20, tasIkan: 20 })
  ];
  for (const s of stops) {
    assert.deepEqual(lint.checkGlyphs(s.title), []);
    assert.equal(s.tone, "ok", "tone dari pemanggil, bukan warna hex");
    assert.equal("color" in s, false);
  }
  for (const opts of [{}, { detouringPier: true }, { avoidingWall: true }]) {
    assert.deepEqual(lint.checkGlyphs(report.formatAutopilotLiveStatus({ depth: 30, isRamai: true, bars: 5 }, 100, 3, opts).title), []);
  }
  assert.deepEqual(lint.checkGlyphs(textOf(markup)), [], "markup HUD: teks terlihat tanpa emoji/glyph");
});

test("R3 Mancing: satu indikator Ready (badge); judul status memberi langkah berikutnya", () => {
  const text = textOf(markup);
  assert.equal(text.match(/\bReady\b/g)?.length, 1, "Ready hanya di badge eksekusi");
  assert.match(markup, /id="ks-mancing-status"[^>]*>Press Start to begin\.</);
  assert.match(markup, /id="ks-mancing-detail"[^>]*><\/div>/, "detail kosong saat idle");
  // Indikator lain tetap: mode (konfigurasi) dan proteksi tab.
  assert.match(markup, /id="ks-mode-pill"/);
  assert.match(markup, /id="ks-mancing-anti-sleep"/);
});

test("R3 Mancing: header beraktivitas, tab bersama, tombol ikon bernama, history kind per aksi", () => {
  assert.match(markup, /<h2 id="ks-mancing-title" class="ks-hud__title kp-with-icon"><svg[^>]*data-icon="mancing"/);
  assert.match(markup, /class="ks-hud__tabs" role="tablist"/);
  assert.equal((markup.match(/role="tab" class="ks-hud__tab"/g) || []).length, 5);
  assert.match(markup, /id="ks-mancing-mini-win"[^>]*aria-label="Open mini window"[^>]*>\s*<svg[^>]*data-icon="miniWindow"/);
  assert.match(markup, /id="ks-lobby-scan-btn"[^>]*aria-label="Refresh lobbies"[^>]*>\s*<svg[^>]*data-icon="refresh"/);
  assert.match(markup, /id="ks-mancing-start-btn"[^>]*><svg[^>]*data-icon="start"[^>]*>.*?<\/svg><span>Start<\/span><\/button>/);
  assert.deepEqual(["Jual", "Simpan", "Umpan", "Makan", "Putus", "aneh"].map((a) => report.getHistoryActionKind(a, false)),
    ["sold", "kept", "bait", "eaten", "loss", "neutral"]);
  assert.equal(hud.actionButtonHtml("<x>"), "<span>&lt;x&gt;</span>", "label di-escape; tanpa ikon bila tidak diminta");
});
