// Modul tampilan & kemudi mancing yang dipisah dari content script: markup HUD, panel Lobby,
// panel kru, dan state kemudi autopilot. Diuji lewat import (tanpa memotong teks sumber).
import test from "node:test";
import assert from "node:assert/strict";

const hud = await import("../src/features/mancing/hud.ts");
const lobbyPanel = await import("../src/features/mancing/lobby-panel.ts");
const crewPanel = await import("../src/features/mancing/crew-panel.ts");
const autopilot = await import("../src/features/mancing/autopilot.ts");

const ids = (html) => [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);

test("hud: markup memuat id unik untuk setiap tab & panel, URL server lobby di-escape", () => {
  const html = hud.renderMancingHudMarkup('https://x.test/"><img src=x onerror=1>');
  const all = ids(html);
  assert.equal(new Set(all).size, all.length, "id HUD tidak boleh ganda");
  for (const tab of hud.MANCING_HUD_TABS) {
    assert.ok(all.includes(`ks-tab-${tab}`), `tab ${tab}`);
    assert.ok(all.includes(`ks-panel-${tab}`), `panel ${tab}`);
  }
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /id="ks-lobby-server-url" value="https:\/\/x\.test\/&quot;&gt;&lt;img src=x onerror=1&gt;"/);
});

const member = (name, extra = {}) => ({ name, accepted: false, aboard: false, waiting: false, invitedByHost: false, queuePos: 0, pos: null, speed: null, ...extra });

test("lobby-panel: parseLobbyView menormalkan snapshot server tak tepercaya", () => {
  assert.equal(lobbyPanel.parseLobbyView(null), null);
  assert.equal(lobbyPanel.parseLobbyView("x"), null);
  const view = lobbyPanel.parseLobbyView({
    code: "AB12", hostName: "Budi", maxSeats: "3", status: "mancing", spot: { x: 10, z: -300 },
    members: [null, { name: "Ani", accepted: 1, queuePos: "2", pos: { x: 5, z: -90 } }, { name: { evil: true }, pos: { x: "5", z: -90 } }], passengers: ["Ani", 5]
  });
  assert.deepEqual(view, {
    code: "AB12", hostName: "Budi", shipName: "", status: "mancing", maxSeats: 3, spot: { x: 10, z: -300 },
    members: [member("Ani", { accepted: true, queuePos: 2, pos: { x: 5, z: -90 } }), member("")], passengers: ["Ani", "5"],
    meet: null
  });
  // Titik temu & kecepatan dari server divalidasi
  const withMeet = lobbyPanel.parseLobbyView({ code: "M", meet: { x: 5, z: -9, name: "Ani" }, members: [{ name: "Ani", speed: 6.5 }, { name: "B", speed: "9" }] });
  assert.deepEqual(withMeet.meet, { x: 5, z: -9, name: "Ani" });
  assert.deepEqual(withMeet.members.map((m) => m.speed), [6.5, null]);
  assert.equal(lobbyPanel.parseLobbyView({ meet: { x: 1, z: 2, name: "" } }).meet, null, "titik temu tanpa nama ditolak");
  assert.deepEqual(lobbyPanel.meetFor(withMeet, " ani "), { x: 5, z: -9, name: "Ani" });
  assert.equal(lobbyPanel.meetFor(withMeet, "Budi"), null);
  assert.deepEqual(lobbyPanel.parseLobbyList([null, { code: "X" }]).map((l) => l.code), ["X"]);
  assert.deepEqual(lobbyPanel.parseCrewSeats([{ id: 7, nama: "Ani" }, "x", null]), [{ id: "7", nama: "Ani" }]);
});

const baseState = (over = {}) => ({
  active: false, role: null, code: "", serverStatus: "unknown", error: null, versionMismatch: null, lobby: null, scanned: [], ...over
});
const baseInput = (over = {}) => ({
  state: baseState(), socketOpen: false, myName: "Saya", seaNames: [], friendNames: [], penumpang: [], terkirim: [],
  busyId: null, autoMancing: false, ...over
});

test("lobby-panel: status server & mode koneksi", () => {
  assert.deepEqual(lobbyPanel.serverBadge(baseState(), false), { text: "Not checked" });
  assert.deepEqual(lobbyPanel.serverBadge(baseState({ serverStatus: "checking" }), false), { text: "Connecting", tone: "wait" });
  assert.deepEqual(lobbyPanel.serverBadge(baseState({ serverStatus: "disconnected" }), false), { text: "Offline", tone: "fail" });
  // Lobby aktif & socket terbuka tetap "Online" walau scan terakhir gagal
  assert.deepEqual(lobbyPanel.serverBadge(baseState({ serverStatus: "disconnected", active: true }), true), { text: "Online", tone: "ok" });
  assert.equal(lobbyPanel.connModeView(baseState({ active: true }), true).text, "Live");
  assert.equal(lobbyPanel.connModeView(baseState({ active: true }), true).tone, "ok");
  assert.equal(lobbyPanel.connModeView(baseState({ active: true }), false).text, "Polling");
  assert.equal(lobbyPanel.connModeView(baseState({ active: true }), false).tone, "warn");
  assert.equal(lobbyPanel.connModeView(baseState(), false).visible, false);
});

test("lobby-panel: panel Host menggabungkan status tamu dengan kru in-game & meng-escape nama", () => {
  const lobby = lobbyPanel.parseLobbyView({
    code: "K1", maxSeats: 3,
    members: [
      { name: "Ani", aboard: true },
      { name: "<b>Bob</b>" },
      { name: "Cici", waiting: true, queuePos: 1 },
      { name: "Dedi", invitedByHost: true }
    ]
  });
  const input = baseInput({
    state: baseState({ active: true, role: "host", code: "K1", lobby }),
    seaNames: ["Ani", "Eko", "eko", "Saya", ""],
    friendNames: ["Eko"],
    penumpang: [{ id: "p1", nama: "Ani" }],
    busyId: "turunkan:p1"
  });
  const html = lobbyPanel.renderHostInfoHtml(input, lobby);
  assert.match(html, /Code: <span[^>]*>K1<\/span> · Guests \(4\) · Seats 1\/2/);
  assert.match(html, /data-crew-action="turunkan" data-crew-id="p1"[^>]* aria-busy="true" disabled><svg[^>]*data-icon="loading"[^]*?<\/svg>Drop off<\/button>/, "tombol kru sedang sibuk: ikon memuat + label tetap");
  assert.match(html, /&lt;b&gt;Bob&lt;\/b&gt;<\/b> · wants to join/);
  assert.doesNotMatch(html, /<b><b>Bob/);
  assert.match(html, /queued #1/);
  assert.match(html, /data-lobby-name="Dedi"[^>]*title="Cancel lobby invite"/);
  // Kandidat undang: unik, bukan diri sendiri, belum anggota lobby
  assert.deepEqual(lobbyPanel.inviteCandidates(input.seaNames, "Saya", lobby.members), ["Eko"]);
  assert.match(html, /<option value="Eko">Eko \(at sea · friend\)<\/option>/);
});

test("lobby-panel: kapal penuh menonaktifkan ACC dan menyembunyikan undang", () => {
  const lobby = lobbyPanel.parseLobbyView({ code: "K2", maxSeats: 2, members: [{ name: "Ani", accepted: true }, { name: "Bob" }] });
  const html = lobbyPanel.renderHostInfoHtml(baseInput({ state: baseState({ active: true, role: "host", code: "K2", lobby }), seaNames: ["Eko"] }), lobby);
  assert.match(html, /data-tone="warn"><svg[^]*?<\/svg><span>Boat full \(1\/1 guest seats\)/);
  assert.match(html, /disabled aria-label="Boat full" title="Boat full"/);
  assert.doesNotMatch(html, /ks-lobby-invite-select/);
});

test("lobby-panel: tampilan tamu, undangan masuk, dan daftar lobby", () => {
  const scanned = lobbyPanel.parseLobbyList([
    { code: "A1", hostName: "Budi", maxSeats: 4, status: "jemput", members: [{ name: "saya", invitedByHost: true }] },
    { code: "B2", hostName: "<i>X</i>", maxSeats: 2, members: [{ name: "Z", accepted: true }] }
  ]);
  const invites = lobbyPanel.pendingInvites(baseState({ scanned }), " Saya ");
  assert.deepEqual(invites.map((l) => l.code), ["A1"]);
  assert.match(lobbyPanel.renderInvitesHtml(invites), /data-lobby-accept-invite="A1"/);
  assert.deepEqual(lobbyPanel.pendingInvites(baseState({ scanned, active: true }), "Saya"), [], "sudah di lobby: tanpa undangan");

  const list = lobbyPanel.guestInfoView(baseInput({ state: baseState({ scanned }) }));
  assert.ok("html" in list);
  assert.match(list.html, /Lobbies \(2\)/);
  assert.match(list.html, /&lt;i&gt;X&lt;\/i&gt;.*data-lobby-pick="B2"[^>]*title="Boat full/);

  const joined = lobbyPanel.parseLobbyView({ code: "A1", hostName: "Budi", status: "jemput", members: [{ name: "Saya", waiting: true, queuePos: 3 }] });
  const guest = lobbyPanel.guestInfoView(baseInput({ state: baseState({ active: true, role: "guest", lobby: joined }) }));
  assert.match(guest.html, /you're #3 in the queue/);
  assert.match(guest.html, /\(you\)/);
  assert.match(guest.html, /Choose a template/, "pengingat preset saat Auto-Mancing belum jalan");

  assert.deepEqual(lobbyPanel.guestInfoView(baseInput({ state: baseState({ serverStatus: "connected" }) })), { text: "No open lobbies yet. Create one or check back later." });
  assert.deepEqual(lobbyPanel.guestInfoView(baseInput()), { text: "Lobbies not loaded yet. Press Refresh." });
  assert.match(lobbyPanel.guestInfoView(baseInput({ state: baseState({ error: "<x>" }) })).html, /data-tone="fail">.*<span>&lt;x&gt;<\/span>/);
});

test("lobby-panel: renderLobbyPanel menerapkan tampilan ke elemen yang ada", () => {
  const els = new Map();
  const mk = () => {
    const classes = {};
    return { textContent: "", innerHTML: "", title: "", disabled: false, dataset: {}, classes, style: { display: "" },
      classList: { toggle: (token, force) => (classes[token] = Boolean(force)) } };
  };
  for (const id of ["ks-lobby-server-status", "ks-lobby-conn-mode", "ks-lobby-host-btn", "ks-lobby-host-info", "ks-lobby-join-btn", "ks-lobby-guest-info", "ks-lobby-invites"]) els.set(id, mk());
  const root = { getElementById: (id) => els.get(id) ?? null };
  const lobby = lobbyPanel.parseLobbyView({ code: "K9", maxSeats: 4, members: [] });
  lobbyPanel.renderLobbyPanel(root, baseInput({ state: baseState({ active: true, role: "host", code: "K9", lobby, serverStatus: "connected" }), socketOpen: true }));
  assert.equal(els.get("ks-lobby-host-btn").textContent, "Close lobby (K9)");
  assert.deepEqual(els.get("ks-lobby-host-btn").classes, { "kp-btn--danger": true, "ks-hud__primary": false }, "lobby terbuka: tombol destruktif");
  assert.equal(els.get("ks-lobby-conn-mode").dataset.tone, "ok");
  assert.match(els.get("ks-lobby-conn-mode").innerHTML, /<span>Live<\/span>$/);
  assert.equal(els.get("ks-lobby-server-status").dataset.tone, "ok");
  assert.match(els.get("ks-lobby-server-status").innerHTML, /<span>Online<\/span>$/);
  assert.equal(els.get("ks-lobby-guest-info").style.display, "none", "Host tidak melihat daftar lobby lain");
  assert.match(els.get("ks-lobby-host-info").innerHTML, /No guests yet/);
  assert.equal(els.get("ks-lobby-invites").style.display, "none");

  lobbyPanel.renderLobbyPanel(root, baseInput({ state: baseState({ versionMismatch: true }) }));
  assert.equal(els.get("ks-lobby-join-btn").disabled, true, "protokol lama: tidak bisa join");
  assert.equal(els.get("ks-lobby-host-btn").disabled, true);
  // Elemen yang hilang (HUD belum dibuat) tidak membuat render gagal
  lobbyPanel.renderLobbyPanel({ getElementById: () => null }, baseInput());
});

const numpang = (over = {}) => () => ({ aboard: false, kaptenNama: "", hasAjakan: false, pengajak: "", ...over });
const crewInput = (over = {}) => ({
  crewMode: "pilot", readNumpang: numpang(), kru: null, teman: [], busyId: null, error: null, friendNote: "", lobbyNames: new Set(), ...over
});

test("crew-panel: parseKruView menormalkan respons kru", () => {
  assert.equal(crewPanel.parseKruView(null), null);
  assert.deepEqual(crewPanel.parseKruView({
    kapten: { nama: "Budi", namaKapal: "Kapal Nelayan", kursi: 2, teman: ["Ani", 3, null] },
    penumpang: [{ id: 1, nama: "Ani" }, null], terkirim: "x", ajakan: [{ nama: "Cici" }], kursi: "3"
  }), {
    kapten: { nama: "Budi", namaKapal: "Kapal Nelayan", kursi: "2", teman: ["Ani", "3"] },
    penumpang: [{ id: "1", nama: "Ani" }], terkirim: [], ajakan: [{ nama: "Cici" }], kursi: 3, namaKapal: "", sayaNama: ""
  });
});

test("crew-panel: Pilot menampilkan penumpang & ajakan kecuali tamu lobby, dengan escape", () => {
  const kru = crewPanel.parseKruView({ kursi: 3, penumpang: [{ id: "p1", nama: "<Ani>" }, { id: "p2", nama: "Lobi" }], terkirim: [{ id: "t1", nama: "Bob" }] });
  const view = crewPanel.buildCrewPanel(crewInput({ kru, busyId: "batal:t1", lobbyNames: new Set(["lobi"]), friendNote: "🤝 ok" }));
  assert.equal(view.targetId, "ks-crew-list");
  assert.equal(view.badgeText, "Crew 3/3");
  assert.equal(view.showPilotPanel, true);
  assert.match(view.html, /data-tone="ok">[^]*?<b>&lt;Ani&gt;<\/b> <span class="ks-hud__tone-muted">aboard/);
  assert.doesNotMatch(view.html, /Lobi/, "tamu lobby tidak diulang");
  assert.match(view.html, /data-crew-action="batal" data-crew-id="t1"[^>]* aria-busy="true" disabled>/);
  assert.match(view.html, /data-crew-action="turunkan" data-crew-id="p1"[^>]* disabled>Drop off</, "tombol lain nonaktif selama ada aksi kru");
  assert.match(view.html, /<span>🤝 ok<\/span><\/div>$/, "catatan teman dari content script ditampilkan apa adanya");

  const numpangOnPilot = crewPanel.buildCrewPanel(crewInput({ kru: crewPanel.parseKruView({ kapten: { nama: "Budi" } }) }));
  assert.equal(numpangOnPilot.badgeText, "Riding along");
  assert.match(numpangOnPilot.html, /data-crew-action="turun-self"/);

  const empty = crewPanel.buildCrewPanel(crewInput({ kru: crewPanel.parseKruView({ kursi: 2 }), error: "<gagal>" }));
  assert.equal(empty.badgeText, "");
  assert.equal(empty.showPilotPanel, true, "galat tetap terlihat");
  assert.match(empty.html, /&lt;gagal&gt;/);
});

test("crew-panel: Numpang menampilkan kapal teman, ajakan masuk, atau kosong", () => {
  let reads = 0;
  const aboard = crewPanel.buildCrewPanel(crewInput({
    crewMode: "numpang",
    readNumpang: () => { reads++; return numpang({ aboard: true, kaptenNama: "Budi" })(); },
    kru: crewPanel.parseKruView({ kapten: { nama: "Budi", namaKapal: "Kapal NELAYAN", kursi: 2, teman: ["Ani"] } }),
    busyId: "turun-self"
  }));
  assert.equal(reads, 1);
  assert.equal(aboard.targetId, "ks-crew-numpang-status");
  assert.equal(aboard.badgeText, "On a friend's boat");
  assert.equal(aboard.badgeTone, "info");
  assert.match(aboard.html, /data-tone="ok">[^]*?<b>Aboard Budi's Kapal NELAYAN · seat 2<\/b>/);
  assert.match(aboard.html, /Also aboard: Ani/);
  assert.match(aboard.html, /data-crew-action="turun-self"[^>]* aria-busy="true"><svg[^]*?<\/svg>Back to my boat<\/button>/);

  const invited = crewPanel.buildCrewPanel(crewInput({ crewMode: "numpang", readNumpang: numpang({ hasAjakan: true, pengajak: "<Cici>" }) }));
  assert.equal(invited.badgeText, "Invite received");
  assert.match(invited.html, /In-game invite from &lt;Cici&gt;/);

  const idle = crewPanel.buildCrewPanel(crewInput({ crewMode: "numpang" }));
  assert.deepEqual([idle.html, idle.showNumpangPanel, idle.showPilotPanel], ["", false, false]);
  // Pilot tidak membaca DOM Numpang
  crewPanel.buildCrewPanel(crewInput({ readNumpang: () => assert.fail("tidak boleh dibaca di mode Pilot") }));
});

const steerInput = (over = {}) => ({ target: { x: 0, z: -300 }, shipX: 0, shipZ: -200, shipH: Math.PI, shipLaju: 2, lepasM: 0, synced: true, ...over });

test("autopilot: kemudi proporsional, deadband, dan rem dekat target", () => {
  const state = autopilot.createSteerState();
  // Haluan PI = menghadap -z (ke target): lurus, gas penuh, tanpa belok
  const straight = autopilot.planAutopilotStep(state, steerInput());
  assert.equal(straight.belok, 0);
  assert.equal(straight.gas, 1);
  assert.ok(Math.abs(straight.dist - 100) < 1e-9);
  // Dekat target: gas diperlambat sebanding jarak (min 0.25)
  assert.equal(autopilot.planAutopilotStep(autopilot.createSteerState(), steerInput({ shipZ: -290 })).gas, 0.4);
  // Belum sinkron: tidak belok walau haluan meleset
  const unsynced = autopilot.planAutopilotStep(autopilot.createSteerState(), steerInput({ shipH: Math.PI / 2, synced: false }));
  assert.equal(unsynced.belok, 0);
  // Haluan meleset > 1.05 rad: belok penuh & gas pelan
  const turning = autopilot.planAutopilotStep(autopilot.createSteerState(), steerInput({ shipH: Math.PI / 2, shipLaju: 0 }));
  assert.equal(Math.abs(turning.belok), 1);
  assert.equal(turning.gas, 0.15);
  assert.equal(autopilot.clampUnit(5), 1);
  assert.equal(autopilot.clampUnit(Number.NaN), 0);
  assert.equal(autopilot.turnPulseMs(0.5), 83);
  assert.equal(autopilot.turnPulseMs(-3), 120);
});

test("autopilot: menghadap dinding batas sambil menempel → mundur & belok menjauh", () => {
  // x = -318 menempel dinding barat, haluan -PI/2 (ke -x)
  const step = autopilot.planAutopilotStep(autopilot.createSteerState(), steerInput({ shipX: -318, shipZ: -300, shipH: -Math.PI / 2, shipLaju: 1, target: { x: 0, z: -300 } }));
  assert.equal(step.gas, -1);
  assert.equal(Math.abs(step.belok), 1);
  assert.equal(step.avoidingWall, true);
});

test("autopilot: polaritas belok dibalik setelah 8 kenaikan sudut berturut-turut; state eksplisit bisa direset", () => {
  const state = autopilot.createSteerState();
  autopilot.beginSteer(state, 0);
  let h = Math.PI / 2; // target di -z, haluan +x: absDiff = PI/2
  // Tick pertama hanya mencatat sudut awal; 8 tick berikutnya masing-masing menjauh.
  for (let i = 0; i < 9; i++) {
    assert.equal(state.navTurnSign, 1);
    state.lastCommandedBelok = 0.5; // seolah steerShip mengirim belok
    autopilot.planAutopilotStep(state, steerInput({ shipH: h, shipLaju: 0 }));
    h -= 0.02; // haluan makin menjauh dari target
  }
  assert.equal(state.navTurnSign, -1);
  assert.equal(state.wrongTurnStreak, 0);
  autopilot.endSteer(state);
  assert.deepEqual({ ...state, lastRecordedShipH: null }, { ...autopilot.createSteerState(), navTurnSign: -1 },
    "endSteer melepas riwayat tick, polaritas yang sudah terkoreksi dipertahankan");
});

const plan = await import("../src/features/mancing/plan.ts");
const planInput = (over = {}) => ({
  loaded: true, strategi: "cumi", ternakMode: "normal", justGoCastMode: "celup", sellMethod: "all", sellMinPrice: 0, autoUmpan: false,
  ternakTarget: 0, equipped: "umpan-cumi", stok: 5, sonar: { depth: 10, crowd: "Ramai" }, target: { minDepth: 25, maxDepth: null },
  umpanIkanStok: 4, batchTarget: 10, selectedBait: "umpan-cumi", selectedBaitStock: 5, desiredRods: 2, ternakNotice: "",
  numpang: () => ({ aboard: false, kaptenNama: "", hasAjakan: false, pengajak: "" }),
  readiness: () => ({ ready: true, isNumpang: false, joranOk: true, kapalOk: true, kapalNama: "Kapal nelayan" }),
  ...over
});
const STEP_MARK = { done: "✓", active: "›", todo: "·" };
const steps = (html) => [...html.matchAll(/data-step="(done|active|todo)">.*?<\/span> (\d)\./g)].map((m) => `${m[2]}${STEP_MARK[m[1]]}`);

test("plan: status memuat & template belum dipilih", () => {
  assert.equal(plan.renderPlanHtml(planInput({ loaded: false })), "<b>Plan:</b> Loading…");
  assert.equal(plan.renderPlanHtml(planInput({ strategi: "" })), "", "R6.3C: tanpa template baris Plan kosong (pengingat ada di status)");
});

test("plan: langkah aktif mengikuti stok umpan, kedalaman, dan keramaian sonar", () => {
  assert.deepEqual(steps(plan.renderPlanHtml(planInput())), ["1✓", "2›", "3·"], "Cumi ready, not yet ≥25m");
  assert.deepEqual(steps(plan.renderPlanHtml(planInput({ sonar: { depth: 30, crowd: "Ramai" } }))), ["1✓", "2✓", "3›"]);
  assert.deepEqual(steps(plan.renderPlanHtml(planInput({ stok: 0 }))), ["1›", "2·", "3·"]);
  assert.match(plan.renderPlanHtml(planInput({ sellMethod: "above-min", sellMinPrice: 1.234 })), /sell ≥1\.23 koin, keep the rest/);

  const ternak = plan.renderPlanHtml(planInput({ strategi: "ternak-ikan", equipped: "umpan-cacing", autoUmpan: true, ternakNotice: "<ok>" }));
  assert.match(ternak, /Plan: Bait farm</);
  assert.match(ternak, /1\. Use or buy Cacing/);
  assert.match(ternak, /Collect fish Umpan \(4\/10\)/);
  assert.match(ternak, /&lt;ok&gt;/);
  assert.match(plan.renderPlanHtml(planInput({ strategi: "ternak-ikan", ternakMode: "agresif", ternakTarget: 12 })), /make Umpan \(4\/12\)/);

  const justGo = plan.renderPlanHtml(planInput({ strategi: "just-go", justGoCastMode: "lempar", target: { minDepth: 2, maxDepth: 15 } }));
  assert.match(justGo, /Plan: Just go \(Cumi · Lempar\)/);
  assert.match(justGo, /2\. Go to 2–15m/);
});

test("plan: Numpang & Laut Lepas hanya membaca status yang relevan", () => {
  const html = plan.renderPlanHtml(planInput({
    strategi: "numpang", readiness: () => assert.fail("readiness tidak dibaca untuk Numpang"),
    numpang: () => ({ aboard: false, kaptenNama: "", hasAjakan: true, pengajak: "<Budi>" })
  }));
  assert.match(html, /Accept &lt;Budi&gt;'s invite/);
  assert.match(html, /captain steers/);

  const laut = plan.renderPlanHtml(planInput({ strategi: "laut-lepas", numpang: () => assert.fail("numpang tidak dibaca"), sonar: { depth: 60, crowd: "Lumayan" }, target: { minDepth: 50 } }));
  assert.match(laut, /Plan: Laut Lepas \(Endgame · 2 rods\)/);
  assert.match(laut, /1\. Kapal nelayan \+ Joran samudra/);
  assert.deepEqual(steps(laut), ["1✓", "2✓", "3✓", "4›"]);
  const notReady = plan.renderPlanHtml(planInput({ strategi: "laut-lepas", readiness: () => ({ ready: false, isNumpang: false, joranOk: false, kapalOk: false, kapalNama: "" }) }));
  assert.match(notReady, /Kapal nelayan \/ Kapal besar \+ Joran samudra/);
});

test("lobby-panel: render ulang tidak mereset pilihan Undang & titik temu tampil", () => {
  const els = new Map();
  const mk = () => ({ textContent: "", innerHTML: "", title: "", disabled: false, style: { display: "", color: "", background: "", opacity: "" } });
  for (const id of ["ks-lobby-host-info", "ks-lobby-guest-info", "ks-lobby-invites"]) els.set(id, mk());
  let writes = 0;
  const hostInfo = els.get("ks-lobby-host-info");
  let html = "";
  Object.defineProperty(hostInfo, "innerHTML", { get: () => html, set: (v) => { html = v; writes++; } });
  const select = { value: "", options: [{ value: "Ani" }, { value: "Budi" }] };
  const root = { getElementById: (id) => (id === "ks-lobby-invite-select" ? (html.includes("ks-lobby-invite-select") ? select : null) : els.get(id) ?? null) };
  const lobby = lobbyPanel.parseLobbyView({ code: "K9", maxSeats: 6, members: [] });
  const input = baseInput({ state: baseState({ active: true, role: "host", code: "K9", lobby }), seaNames: ["Ani", "Budi"] });
  lobbyPanel.renderLobbyPanel(root, input);
  assert.equal(writes, 1);
  select.value = "Budi"; // pengguna memilih Budi
  lobbyPanel.renderLobbyPanel(root, input); // snapshot sama datang lagi
  assert.equal(writes, 1, "HTML sama: tidak ditulis ulang");
  // Snapshot berubah (tamu baru): HTML ditulis ulang, browser mereset select -> pilihan dipulihkan
  const lobby2 = lobbyPanel.parseLobbyView({ code: "K9", maxSeats: 6, members: [{ name: "Cici" }], meet: { x: 3, z: -4, name: "Cici" } });
  Object.defineProperty(hostInfo, "innerHTML", { get: () => html, set: (v) => { html = v; writes++; select.value = "Ani"; } });
  lobbyPanel.renderLobbyPanel(root, { ...input, state: baseState({ active: true, role: "host", code: "K9", lobby: lobby2 }) });
  assert.equal(writes, 2);
  assert.equal(select.value, "Budi");
  assert.match(html, /Meeting point with <b>Cici<\/b> · \(3, -4\)/);

  const guest = lobbyPanel.renderJoinedGuestHtml(baseInput({ myName: "cici" }), lobbyPanel.parseLobbyView({
    code: "K9", hostName: "Kapten", maxSeats: 6, members: [{ name: "Cici", accepted: true }], meet: { x: 3, z: -4, name: "Cici" }
  }));
  assert.match(guest, /Meeting the Host halfway at \(3, -4\)/);
});
