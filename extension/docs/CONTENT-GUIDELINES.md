# Content Guidelines — Kampung Pocket Lite

Status: **canonical, revision 5** (2026-12-04; R3 removed emoji and decorative glyphs from all
UI text — §3, §3.1, §8; R4 added the device marks and Appearance text — §2.7). The R2 migration is implemented
([UX-GUIDELINES §5.4](UX-GUIDELINES.md)): popup and all 11 HUD surfaces use English-first UI text.
Remaining Indonesian on screen is game terminology (§2.5) or game-provided content (§1.7).
Supporting audit findings: UX-GUIDELINES §2.6–2.7.

## 1. Language policy

**English is the primary and canonical user-facing language.**

1. Use natural, concise, consistent English in every user-facing surface: popup, HUD labels,
   buttons, states, tooltips, confirmations, empty states, errors, and log messages.
2. **Preserve KampungSebelah identity.** Activity, item, location, NPC, and game-mechanic names
   stay as the game names them (see §2.5). Do not translate *Mancing*, *Ojol*, *TPU*, *Berburu*,
   *Kerja*, *Kebutuhan*, *Diving*, *Futsal*, *Airsoft*, *Tas*, *Kulkas*, *Jam Angker*, etc.
3. **Preserve established technical terms**: HUD, ESP, Chams, Radar, Lobby, Autopilot, Bot.
4. **Never mix languages inside one ordinary label or message**, except for game names from §2.5
   used as proper nouns ("Sell all fish in Tas" is fine; "Jual all fish" is not).
5. **Sentence case** everywhere ("Refresh quota", not "Refresh Quota"). Proper nouns and game names
   keep their capitalization.
6. Avoid jargon in ordinary messages. Technical detail (HTTP codes, API paths, timings) belongs
   in Diagnostics only.
7. **Game-provided content is data, not UI text.** Fish names, server messages, player names,
   and item names from the server are shown as received (escaped), never translated or rewritten.

## 2. Canonical vocabulary

### 2.1 Navigation

| Label | Where | Replaces |
|---|---|---|
| **Open workspace** | The minimal popup's one primary action (R7A.2); "Reload game tab" / "Open KampungSebelah" when no game tab answers or none is open | — |
| **Game tabs** | Popup list of open game tabs (R7A.2) | Monitor |
| **Overview / Activities / Settings** | Workspace views (R7A.2: Settings = Appearance, Behaviour, Positions, About) | popup Home/HUD/Settings |
| **Available here / Other areas** | Activities list groups (R7A.2); each row in "Other areas" shows its area ("Mancing page", "During a match") once | repeated "Not on this page" |
| **Go to <area>** | Contextual same-tab link in an off-route notice (R7B): "Go to Mancing page" | popup launcher tiles |
| **Home** | Popup tab 1 (removed in R8, v4.0.0) | "Main" |
| **HUD** | Popup tab 2 | "Panel HUD" |
| **Settings** | Popup tab 3; never per-activity | "Setelan", "Pengaturan", "Opsi" as a global surface |
| **Overview** | First tab of a tabbed HUD | "Ringkasan", "Utama" |
| **History** | Past activity/statistics | "Riwayat", "Tracker" |
| **Setup** | Per-activity settings tab inside a HUD (Mancing, Diving) | "Pengaturan", "Setelan" |
| **Advanced** | Collapsed per-activity settings | "Opsi", "Setelan", "Pengaturan" inside a HUD |
| **Diagnostics** | Logs, telemetry, debug export | scattered "Salin Log", "Unduh log debug" |
| **Appearance** | Settings section holding the theme choice (R4) | — |
| **About** | Version and extension info | — |

Activity-specific HUD tabs keep domain names when they are game concepts ("Lobby", "Kerang");
otherwise translate ("Ikan" → "Fish"). HUD titles are the activity name only.

### 2.2 State models (semantically independent)

| Category | Allowed values | Used for | Never used for |
|---|---|---|---|
| **Configuration** | Enabled / Disabled | Persistent feature settings (Tetap Online, Auto Sentak, ESP) | Execution, visibility |
| **Execution** | Ready / Running / Waiting / Paused / Stopped / Completed / Failed | Automation runs (badges, status lines) | Settings, visibility |
| **Visibility** | Visible / Hidden | HUD panels | Execution |
| **Connection** | Online / Offline / Connecting | Lobby server, presence connection | Enabled settings |
| **Authentication** | Signed in / Signed out (R7A.2 badge) / Sign-in required | Game session; the "Signed out" badge replaces a misleading "Ready" when the session is gone (`AUTH_LABEL.signedOut`) | Execution |

Execution value meanings:

- **Ready** — not running, can start. (replaces "IDLE", "Nonaktif" badge, "Siap")
- **Running** — actively executing. (replaces "Narik", "Aktif", "Farming", "LIVE")
- **Waiting** — running but blocked on a condition; add context: "Waiting for office hours".
- **Paused** — halted by the extension, resumable (e.g. Kerja human-verification pause).
- **Stopped** — halted by the user or by a limit/error that needs attention.
- **Completed** — target reached.
- **Failed** — the last action failed; show what to do.

Badges use the bare value; status lines may add detail ("Running · order 3").

> "Stay online" is a **configuration** (Enabled/Disabled), not a connection state.

Internal enums stay as they are (`OFF`, `RUNNING`, `jeda`, `ramai`, lobby `jemput`, …) and are
mapped to these labels at presentation time. A panel that does not report a run state shows none;
the popup says "Run status is unavailable" instead of guessing.

### 2.3 Action verbs

Verify the real semantics of each control before renaming it.

| Verb | Meaning | Examples (current → canonical) |
|---|---|---|
| **Start** | Begin an automation run | "▶ Mulai Narik" → "Start", "Mulai Pantau" → "Start" |
| **Stop** | End a run | "⏹ Berhenti" → "Stop" |
| **Pause / Resume** | Suspend / continue a run without losing progress | "▶ Lanjut Kerja" → "Resume" |
| **Refresh** | Re-read data from the game/server; no side effects | "🔄", "Perbarui", "Muat Ulang", "Cek loket" → "Refresh" |
| **Save** | Persist edited values explicitly | — |
| **Apply** | Commit a proposed change (preset, plan) | "Terapkan" → "Apply" |
| **Cancel** | Abandon a pending change/confirmation | "Batal" → "Cancel" |
| **Reset** | Restore defaults or positions (data kept elsewhere) | "↺ posisi" → "Reset position" |
| **Remove** | Take an item out of a list; recoverable or local | — |
| **Delete** | Permanently erase stored data | "Hapus riwayat" → "Delete history" |
| **Copy** | Copy to clipboard | "Salin Log Diagnostik" → "Copy diagnostic log" |
| **Export** | Download a file | "Unduh telemetri JSON" → "Export telemetry (JSON)" |

Game actions keep game verbs translated plainly: "Jual" → "Sell", "Makan" → "Eat",
"Buang" → "Discard", "Ambil" → "Take", "Pindah" → "Move", "Geledah" → "Search",
"Celup/Lempar" stay as mode names (§2.5).

### 2.4 Panel and HUD vocabulary

- "Panel" in sentences ("Hide panel"); "HUD" only as the popup tab name and in docs.
- Visibility switches are named after the **panel**: "Ojol panel" — Visible/Hidden.
- The × button: "Hide panel". When automation is running: "Hide panel — automation keeps running".

### 2.5 Preserved game terminology (allow-list)

Activities: Diving, Mancing, Ojol, TPU, Berburu, Airsoft, Futsal, Kerja, Kebutuhan, Minigame.
Places & systems: Jam Angker, Laut Lepas, Hutan Curug, Pulau Seberang, Kantor, Kerja Malam, SPBU,
Bengkel, Kulkas, Tas, Tas Harian, Loket.
Mechanics & items: Celup, Lempar, Sentak, Gulung, Umpan, Jaring, Joran, Kerang, Mutiara, Celeng,
Urusan, Kejadian, Absen, Koin.
Kebutuhan needs keep their game labels (Makan, Kesehatan, Fisik, Rekreasi, Kebersihan, WC,
Penampilan, Rumah, Bensin, Mesin, Kuota) — the source of truth is `NEED_META`
([kebutuhan/engine.ts:31](../src/features/kebutuhan/engine.ts)).

Adding to this list requires showing the term is used by the game UI itself.

### 2.6 Translations for current English/Indonesian mixes

| Current | Canonical |
|---|---|
| IDLE | Ready |
| ON / OFF (toggle text) | Enabled / Disabled, shown as state, not appended to the label |
| Farming | Running |
| Last One | Finish current catch |
| Smart Tas | Smart Tas (game noun kept) → "Keep 1 Tas slot free" |
| Create Lobby / Join | Create lobby / Join |
| Zero-Loss | Line protection |
| Dashboard (dev) | Dev dashboard (dev builds only) |
| Anti Sleep | Keep awake (`chrome.power.requestKeepAwake("display")`) |
| Anti Reload | Keep tab loaded (`autoDiscardable: false`) |
| Anti Rugi (Diving) | No-loss mode |
| Gas Aja / Ternak / Numpang (extension plan names) | Just go / Bait farm / Ride along. *Cumi*, *Laut Lepas* stay (game names) |
| Pengaturan / Setelan (per-activity tab) | **Setup** — "Settings" is reserved for the popup tab |
| Ringkasan / Utama, Riwayat / Tracker, Ikan | Overview, History, Fish |
| Hanya 300 / Prioritas 300 / Semua Terdekat / Semua (Diving route filters) | 300 only / 300 first / Nearest 100/300 / All Kerang |
| Isi otomatis saat menipis (Ojol) | Refill between orders |
| Bensin/Mesin/Kuota group (Kebutuhan) | Vehicle needs (separate key and owner; never merged with Ojol) |
| Lanjut Kerja | Resume (clears the human-check pause and continues) |
| Cek loket (Airsoft) | Refresh (GET + re-render only) |
| Asisten Airsoft / Radar Airsoft / Auto … titles | HUD title = activity name ("Airsoft", "Ojol"); Diving compass = "Diving compass" |
| Ramai / Lumayan / Sepi (sonar) | Busy / Fair / Quiet (display only; game values kept internally) |

Rejected: expanding §2.5 to avoid translation. "Merah/Biru" → Red/Blue, "pusaka" → heirloom,
"Izin Hutan" → Forest permit, "Warga" → resident, "Konter" → phone shop, "Paket" → packages.

### 2.7 Product name, device marks and theme text (R4)

| Text | Where | Rule |
|---|---|---|
| **Kampung Pocket Lite** | Popup `<title>` | Full product name. |
| **Kampung Pocket** | Accessible name of the popup header (`<h1>`, sr-only) and the workspace header (`#ks-ws-title`, `.kp-sr-only`) (R6.3D) | The name screen readers hear. |
| `pocket.` | Wordmark in the popup header and the workspace header (`.kp-wordmark`, R6.3D) | Lowercase, with the dot; `aria-hidden`. Never used in sentences. |
| **Monitor** | Popup tab (removed in R8, v4.0.0) | Section heading inside it: "Running or waiting". |
| `KP–01` | Model mark beside the wordmark | En dash; mono; `aria-hidden`. Decorative. |
| `KS — FIELD UTILITY / 01` | Header ident | Written as "KS — Field utility / 01" in markup, uppercased only by CSS; mono, `aria-hidden`. The only uppercase-tracked text in the UI. |
| `v3.x.x` | Header version | From `chrome.runtime.getManifest().version`; never hard-coded. |
| **Theme**, **Light**, **Dark** | Settings › Appearance | Light listed first (default). No "System" option. |
| "Applies to the popup and all in-game panels." | Under the theme picker | Explains scope once. |
| "Couldn't save the theme. Try again." | Theme status line, only on failure | Success is silent: never claim "Saved" (the choice is visible). |

Marks must not imply things that are not true: no "online", "connected", battery, signal or
serial-number text unless it reflects real state.

## 3. Message patterns

| Type | Pattern | Example |
|---|---|---|
| Error | `<What failed>. <What to do>.` No API paths; HTTP codes only in Diagnostics. | "Couldn't load Minigame quota. Try Refresh." (not "Gagal memuat /api/minigame (403)") |
| Auth | "You're signed out of KampungSebelah. Sign in, then press Refresh." (R7A.2, `MESSAGE.signedOut`; popup: "… Sign in on the game page.") Never the raw server code (`UNAUTHENTICATED`). Don't state facts the app couldn't check while signed out: "Job status is unavailable while signed out", not "No active … job" (R7B). Data already loaded stays visible and is marked stale: "Showing data from HH:MM." | |
| Confirmation (armed button) | Button text becomes the consequence; second click confirms. | "Confirm: sell 12 fish" |
| Transient success | `<result>` for ~2.5 s, then restore label | "240 lines copied" |
| Tooltip | One sentence, ≤ 90 chars, no internal numbers | "Casts automatically using the selected mode." |
| Empty state | `No <thing> yet. <How to get some>.` | "No activity yet. Press Start to begin." |
| Initial status | The next step with the control that is actually visible; the header badge alone carries the execution state (no second "Ready") | "Press Start to begin." |
| Log line | `logEntry(<short sentence>, <tone>)` → rendered `HH:MM:SS [tone icon] <sentence>` | `logEntry("Urusan done (+3 points)", "ok")` |

No "[Sistem]" prefixes.

### 3.1 No emoji or decorative glyphs (R3)

UI text is plain text. **No emoji and no decorative Unicode glyphs** in any extension-generated
string: constants (`*_TEXT`, `*_STATUS`, `MESSAGE`), formatters, status, notifications, logs,
button labels, tooltips, options, and text the extension draws on canvases. This supersedes
revision 3, which allowed emoji in log lines.

- Meaning that an emoji used to carry moves to words or to **presentation metadata**: a log/status
  **tone** (`info`, `ok`, `warn`, `fail`, `wait`) passed explicitly by the call site, rendered as a
  shared SVG icon (DESIGN-SYSTEM §4). Never prefix text with "✅", "⚠️", "▶", "●", "↻", etc.
- Copy/export/clipboard text stays plain (`logText` → `"[HH:MM:SS] message"`).
- Allowed Unicode: punctuation (– — … · ’ “ ”), minus −, × ÷ ≥ ≤ in expressions, arrows inside a
  sentence or route ("Balai Desa → Masjid"), keyboard notation ("[F]"), and game- or
  server-provided content (item names/icons from the game API, player names), shown as received.
- Text used to **match the game's DOM** stays verbatim even if it contains emoji, with
  `// ui-text-allow: <reason>` (or `// design-allow:`) — it is not UI text.

## 4. Number, currency and time formatting

Locale for formatting: `en-US` digits and separators; time zone **Asia/Jakarta**, labelled **WIB**.

| Data | Format | Notes |
|---|---|---|
| Game currency | `1,234.56 koin` | Unit name "koin" is a game term and is kept. 2 decimals by default. **Check the source unit** (table below); never re-scale to "k" without the unit. |
| Currency delta | `+12.50 koin` / `−3.00 koin` | |
| Compact currency (tight stats) | `12.5K koin` | Only where space requires; unit kept. |
| Percent | `42%` | Unknown: `–` |
| Ratio / quota | `3/12` | |
| Clock (server) | `14:05 WIB` | 24-hour; always `Asia/Jakarta`; label WIB. |
| Log timestamp | `HH:MM:SS` (24-hour) | One shared helper, not `toTimeString()` / ad-hoc locales. |
| Duration | `45s`, `2m 05s`, `1h 20m` | |
| Countdown | `Resets 00:00 WIB (3h 12m)`, `Starts in 2h 45m` | Popup rounds up to the minute (never shows 0m before the reset) |
| Time range | `23:00–03:00 WIB` | en dash |

Unknown or invalid values show an en dash `–` (never `-`, `--%` or `-/-`).

### 4.1 Formatter contracts (`src/shared/format.ts`, tested in `tests/test-format.test.mjs`)

| Function | Input | Output | Invalid input |
|---|---|---|---|
| `formatKoin(koin, d=2)` | koin | `1,234.56 koin`; `-0` → `0.00` | `– koin` |
| `formatMilliKoin(milli, d=2)` | milli-koin | ÷1000 exactly, then `formatKoin` | `– koin` |
| `formatKoinDelta` / `formatMilliKoinDelta` | koin / milli | `+12.50 koin`, `−3.00 koin` (U+2212); negatives rounding to zero show `+0.00` | `– koin` |
| `formatKoinCompact(koin)` | koin | `950 koin`, `12.5K koin`, `3.2M koin` | `– koin` |
| `formatNumber`, `formatPercent`, `formatRatio` | number | `1,234`, `42%` (rounded), `3/12` | `–` |
| `formatDuration(ms)` | ms | floors to the second: `45s`, `2m 05s`, `1h 20m`; negative → `0s` | `–` |
| `formatClockWib(ms, {seconds})` | epoch ms | always `Asia/Jakarta`, `h23` (midnight = `00:00`), suffix ` WIB` | `–` |
| `formatLogTime(ms)` | epoch ms | `HH:MM:SS`, device time zone (when the user saw it), `h23` | `--:--:--` |
| `formatTimeRangeWib(a, b)` | `"HH:MM"` | `23:00–03:00 WIB` | — |

Formatter output is display-only and must never feed calculations or storage.

Verified source units (corrects the earlier assumption that every value is milli-koin):

| Source | Unit | Helper |
|---|---|---|
| Ojol `fareMilli`, `totalEarnedKoin` (sum of `fareMilli` despite the name) | milli | `formatMilliKoin(…, 1)` / `formatMilliKoinDelta(…, 1)` |
| Kerja `koinMilli`, `rewardMilli`, `upahMilli`, `bonusMilli` | milli | `formatMilliKoin` / `…Delta` |
| Minigame `rewardTodayMilli`, `rewardCapMilli`, `rewardMilli`, prize `amountMilli` | milli | `formatMilliKoin` / `…Delta` |
| Mancing `saldoKoin`, `sellPrice`, `baitCost`, `profit`, `sellMinPrice` | koin | `formatKoin` / `formatKoinDelta` |
| Mancing Tas `hargaMilli`, Tas Harian `sellMilli` | milli | `formatMilliKoin` |
| Diving `FishSpawn.jualMilli` | milli | `formatMilliKoin` |
| Berburu `SATWA_ECONOMY` / plan estimates (game config `jual_milli` already ÷1000) | koin | `formatKoinCompact` (old "+44.5k" meant 44.5 koin) |
| Airsoft `tiketMilli` | milli | `formatMilliKoin` |

## 5. Buttons and controls

- Primary button: optional icon (shared SVG, §3.1) + verb (+ object if not obvious): "Start", "Stop".
- Settings toggles: fixed label, state shown separately (Enabled/Disabled). Never "Lines: OFF".
- Selects: label above; options in sentence case.
- Keyboard shortcuts in brackets at the end: "Start [F]".
- Icon-only buttons: `aria-label` and `title` with the same canonical verb phrase.

## 6. Strings vs. code identifiers

- Reusable UI strings live in `src/shared/ui-text.ts` (created in R0 for new strings; existing
  strings move there in R2). Feature terminology stays in feature `*_LABELS` constants
  (existing pattern: `TOGGLE_LABELS` in [berburu/hud.ts:23](../src/features/berburu/hud.ts),
  `NEED_META`).
- The structure is localization-ready (plain keyed objects, no string concatenation of
  translatable fragments) **without** an i18n runtime or a language selector at this stage.
- **Do not rename** internal APIs, storage keys (`ks_*`), DOM ids, `data-*` values, event names,
  message types (`KS_*`), or enum values (`"solo"`, `"jual"`, `"buang"`) to standardize UI text.
- Text sent to servers (match logs, telemetry) and debug-only console output are not UI text.

## 7. Rules after R2

- New strings are canonical English. Shared vocabulary goes in `src/shared/ui-text.ts`; feature
  text stays in the feature (`*_TEXT`, `*_STATUS`, `*_LABELS`).
- Strings matched against the game DOM (button text, toasts, GPS banners) are **not** UI text;
  keep them verbatim and annotate `// ui-text-allow: game DOM text`.
- Persisted values (history actions, legacy loss names) are translated at display time, never
  rewritten in storage.

## 8. Automated terminology and design check (R2, extended in R3)

`scripts/check-ui-text.ts`, run by `npm run lint` (`lint:ui-text`), parses every `src/**/*.ts`
(types stripped with esbuild, AST walked with acorn) plus static markup in `src/**/*.html`.
`src/core/`, `src/manifest.ts` and `globals.d.ts` are skipped. Only string and template literals
in positions that can reach the screen are checked.

| Rule | Detects |
|---|---|
| `indonesian` | ≥ 2 listed Indonesian UI words, or 1 in a label of ≤ 3 words, after removing §2.5 terms |
| `state-word` | `IDLE`, `ON`, `OFF`, `LIVE`, `Farming` |
| `leaked-internal` | `/api/` or `HTTP ddd` in UI text |
| `log-time` | `toTimeString()` or `toLocaleTimeString("id-ID")` |
| `koin-format` | `.toFixed(` inside a template that contains "koin" |
| `emoji`, `icon-glyph` (R3) | Emoji and decorative glyphs in UI text (§3.1); design rules in DESIGN-SYSTEM §9 |

Skipped contexts: imports, object keys, comparisons, `case` labels, member names, tagged
templates, arguments to console/storage/`chrome`/fetch/DOM-query/DOM-match helpers
(`hasText`, `lowerHas`, …), `setAttribute` other than `aria-label`/`title`/`placeholder`/`alt`,
and assignments to functional properties (`id`, `className`, `style.*`, `dataset.*`, …).
Annotation: `// ui-text-allow: <reason>` on the same line or the line above.

Limits (by design): it is a regression net, not proof of migration and not a behavioural test.
It does not see text built from fragments in other files, text from the server, canvas strings
built at runtime, or Indonesian words missing from its list; Title Case is not checked. R2 runtime
text was therefore also verified by rendering (tests and browser harness; UX-GUIDELINES §5.4).
