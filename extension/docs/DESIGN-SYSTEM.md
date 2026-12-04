# Design System — Kampung Pocket Lite

Status: **revision 4** (2026-12-04). **R3** implemented the shared foundation: canonical tokens,
the functional SVG icon system (§4), shared components (§3) and the governance lint (§9).
**R4** implemented the Modern Industrial direction (§1), the Light/Dark theme system (§2.3), the
motion system (§6) and the popup device shell. Illustrated artwork and raster shells were
**dropped** in R4 (§4.5, §5). R5 = final release verification.
Product priorities and roadmap: [UX-GUIDELINES §0, §5](UX-GUIDELINES.md). UI language:
[CONTENT-GUIDELINES](CONTENT-GUIDELINES.md).

## 1. Art direction

**Kampung Pocket Lite** is a **modern industrial gaming utility**: a small, precise field tool
that sits next to the game. Principles drawn from industrial product design and calm pro tools
(panel discipline, honest controls, one accent, quiet motion) — taken as principles, never as
copied layouts, marks or colours.

| Aim for | Avoid |
|---|---|
| Neutral warm-grey shell, near-white screen (Light) / graphite (Dark), one moss-green accent | Saturated gradients, glass, neon, generic blue-grey dashboards |
| Flat sections divided by hairlines; few, precise radii (6/8/10px) | Nested cards, pillowy radii, thick outlines |
| Static bevel + 1px lift on raised controls; pressed = inset + 1px translate | Animated shadows, glow, `backdrop-filter`, hard offset (neobrutalist) shadows |
| Small technical marks in mono (`KP–01`, `KS — FIELD UTILITY / 01`, version, timestamps, stats) | Fake hardware (screws, LEDs, glare), fake status lights, boot sequences |
| Functional Lucide icons, one consistent stroke | Illustrated/2.5D artwork, emoji, raster shells |
| Sentence case, system sans; mono only where data is technical | Tiny uppercase hierarchies, remote or bundled fonts |
| High contrast in both themes, measured (§2.4) | Low-contrast greys, colour-only status |

**Gimmick rule:** the device identity never adds navigation steps, clicks, wasted space or
rendering overhead. If a decorative element competes with data or controls, the decoration loses.
Marks are `aria-hidden`; the accessible name is "Kampung Pocket" (R6.3D). The `pocket.` wordmark (`.kp-wordmark`) is shared by the popup header and the workspace header.

### 1.1 Where the identity lives

| Surface | Identity level |
|---|---|
| **Popup** | Strongest: `.device` header (lowercase `pocket.` wordmark, `KP–01` model mark, `KS — FIELD UTILITY / 01`, manifest version), recessed segmented navigation, one inset "screen" (`.content`) holding flat sections. No online indicator beyond the real Stay online switch. |
| **HUD panels** | Restrained: same tokens, type, radii and icons; 2px `--kp-activity` top rule, activity icon + title; **no individual device casings**. |
| **Logs / dense data** | Plain: mono timestamp, optional tone icon (shared SVG), message. No emoji (§4.1). |

## 2. Tokens

### 2.1 Pre-R3 tokens [historical audit, replaced in R3]

| HUD (`public/hud.css`) | Popup (`popup/index.html`) | Value |
|---|---|---|
| `--hud-surface` | `--surface` | `#181c26` |
| `--hud-raised` | `--raised` | `#222836` |
| `--hud-hover` | `--hover` | `#2d3548` |
| `--hud-control` | `--control` | `rgba(148,163,184,.25)` |
| `--hud-text` | `--text` | `#f3f4f6` |
| `--hud-muted` | `--muted` | `#94a3b8` |
| `--hud-accent` | `--accent` | `#38bdf8` |
| `--hud-success` | `--success` | `#4ade80` |
| `--hud-warning` | — (`#fbbf24` inline) | `#fbbf24` |
| `--hud-danger` / `--hud-danger-bg` | — | `#fca5a5` / `rgba(220,38,38,.24)` |
| `--hud-height` | — | `34px` |

Problems (pre-R3): two parallel sets, blue-gray dashboard look, Mancing defined 27 more colour
literals in [hud-styles.ts](../src/features/mancing/hud-styles.ts). All resolved in R3 (§2.2).

### 2.2 Canonical tokens [implemented, R3]

**Architecture.** Defined **once** at the top of [public/hud.css](../public/hud.css), on
`:is(.ks-hud, .kp-popup)` — the HUD root class and the popup `<body class="kp-popup">`. Never
`:root`, `html`, `body` or bare element selectors: content-script CSS is injected into the game
page, so every rule is scoped to an extension root (asserted by
`tests/test-ui-r3-foundation.test.mjs`). The popup links the same file (`<link href="hud.css">`),
so there is a single source; popup layout rules stay in its own `<style>` and use only `--kp-*`.
Colour literals are allowed only above the `/* @end-tokens */` marker (lint, §9).

**Compatibility aliases.** The old `--hud-*` names are kept as aliases
(`--hud-surface: var(--kp-surface)`, `--hud-success: var(--kp-run-text)`, …). New code uses
`--kp-*`; aliases are removed only when no consumer remains.

**Themes.** Two themes, **Light (default)** and **Dark**, share every token *name*; only values
differ (§2.3). Light values live in the base block, Dark in
`:root[data-kp-theme="dark"] :is(.ks-hud, .kp-popup)`. No `filter: invert`, no duplicate
stylesheet, no per-component theme branches. Theme never changes behaviour.

**Surfaces**

| Token | Light | Dark | Use |
|---|---|---|---|
| `--kp-shell` | `#dfdfd5` | `#262925` | Popup device body, HUD header band |
| `--kp-shell-hi` / `--kp-shell-lo` | `#e9e9e0` / `#c6c8bb` | `#2c302b` / `#1b1d1a` | Shell highlight / recessed groove (tab strip, segmented) |
| `--kp-screen` | `#f8f8f2` | `#171a17` | Main content ("screen"), HUD body |
| `--kp-surface` | `#f0f1ea` | `#1d211d` | Sections |
| `--kp-raised` | `#e8ebdf` | `#30382e` | Buttons, raised controls |
| `--kp-field` | `#fcfcf8` | `#121512` | Inputs, selects (R4) |
| `--kp-hover` / `--kp-pressed` | `#dfe3d4` / `#d4d9c8` | `#384136` / `#424c3f` | Hover / pressed |
| `--kp-segment-on` | `#fbfbf7` | `#3b4438` | Selected segment (tab indicator, theme picker) (R4) |
| `--kp-line` / `--kp-line-strong` | `#d8dcd1` / `#b4b9ac` | `#363d35` / `#4f584c` | Hairlines / control borders |
| `--kp-radar-bg` | `#1c201c` | (same) | Functional radar canvas; dark in both themes |

**Text & action**

| Token | Light | Dark |
|---|---|---|
| `--kp-text` | `#262b26` | `#e7e9e1` |
| `--kp-text-muted` | `#5a6057` | `#aab4aa` |
| `--kp-text-on-primary` | `#f8f8f2` | `#171a17` |
| `--kp-primary` (hover / pressed) | `#365d3e` (`#2e5135` / `#27452d`) | `#b4d88c` (`#c3e2a1` / `#a3c97a`) |
| `--kp-focus` | `#2a5f86` | `#8cc8ea` |

**Execution & tone.** Fills (dots, meters, borders; never text) and text variants:

| Tone | Fill Light / Dark | Text Light / Dark |
|---|---|---|
| run | `#2f7d45` / `#7ccf8e` | `#25663a` / `#8fd9a0` |
| wait | `#a8650a` / `#e3ae4f` | `#7f4f08` / `#ecbd66` |
| stop | `#b5372b` / `#f08374` | `#9b2f25` / `#f5968a` |
| info | `#2a6584` / `#76bfe0` | `#245a78` / `#8dcbe6` |
| idle | `#7c8277` / `#8a948a` | — |
| currency | — | `#7a520c` / `#e8c46e` |

Tinted backgrounds `--kp-run-bg`, `--kp-wait-bg`, `--kp-stop-bg`, `--kp-info-bg`,
`--kp-selected-bg` are translucent tints of the fills.

**Activity accents** (header rule, header icon, launcher icon; never body text), Light / Dark:
Diving `#2b6f8f`/`#6bb7d6`, Mancing `#2f6f7a`/`#6cc0c8`, Ojol `#365d3e`/`#b4d88c`, TPU
`#5b4b8a`/`#b3a3e6`, Berburu `#9a5d33`/`#e0a173`, Airsoft `#a8432f`/`#f08a74`, Futsal
`#2f7d45`/`#7ccf8e`, Kerja `#4a5d7a`/`#9db3d6`, Kebutuhan `#a04a6a`/`#e58fb0`, Minigame
`#9a6512`/`#e3ae4f`. Applied via `data-activity="<id>"` → `--kp-activity`.

**Typography** — system stacks only (no remote or bundled fonts).

| Token | Size / weight | Use |
|---|---|---|
| `--kp-fs-title` | 15px / 700, `--kp-tracking-tight` | HUD title, section titles (sentence case) |
| `--kp-fs-body` | 12.5px / 500 | Body |
| `--kp-fs-control` | 12px / 600 | Buttons, selects, tabs |
| `--kp-fs-meta` | 11px / 500 | Meta, stat labels — **minimum size** |
| stats | 17px / 600 mono, `tabular-nums` | `.ks-hud__stat` values |

`--kp-font` (system sans) for everything readable; `--kp-font-mono` **selectively**: device marks,
version/build, timestamps, log rows, stats, scores, quotas, debug values. `--kp-tracking-mark`
(0.06em) only on the uppercase `ident` mark — no uppercase used as hierarchy elsewhere.

**Spacing** 2/4/6/8/12/16 (`--kp-space-1…6`). **Radius** `--kp-radius-control 6`,
`-section 8`, `-hud 10`, `-pill 999`. **Control height** `--kp-control-h 34px`,
`--kp-control-h-sm 28px`; `pointer: coarse` raises HUD controls to 44px.
**Icon sizes** `--kp-icon-xs 12`, `-sm 14`, `-md 16`, `-lg 20`, `-xl 24`, `-launcher 32` (§4.3).
**Motion** tokens: §6. **HUD widths** `--kp-hud-w-sm 280px`, `-md 334px`, `-lg 380px` (Mancing
keeps its own 470px resizable width).

**Static depth** (never animated), themed: `--kp-bevel` (1px inset top highlight), `--kp-lift`
(1px drop), `--kp-press` (inset), `--kp-screen-inset`, `--kp-elevation-hud`. Max two shadow
layers per element. No hard zero-blur offset shadows.

### 2.3 Theme system [implemented, R4]

| Aspect | Contract |
|---|---|
| Values | `"light"` \| `"dark"`; missing, invalid or unreadable = Light. No System option. |
| Canonical store | `chrome.storage.local["ks_ui_theme"]` — the only authority. Game-origin `localStorage` is never used for the preference. |
| Owner | **R7A.2:** workspace **Settings › Appearance** (segmented Light/Dark in the game tab). One control, one key. The minimal popup only applies the mirror and reads the store. The popup picker was removed in R8 (v4.0.0). |
| Module | [src/shared/theme.ts](../src/shared/theme.ts) (pure, storage injected): `parseTheme`, `applyTheme`, `readTheme`, `saveTheme`, `startThemeSync`. |
| Application | One attribute, `data-kp-theme`, on `<html>` (popup and game page). Every selector that reads it is scoped to `.ks-hud` / `.kp-popup`, so game styles are untouched. |
| Game tabs | `content.ts` `startTheme()` runs first in `startAll`: reads the store, applies without transition, then follows `chrome.storage.onChanged` (event-driven; no polling, reload or HUD rebuild). Background tabs apply instantly (no transition held until shown). |
| Popup | Applies a same-origin mirror (`localStorage["ks_ui_theme_mirror"]`, extension origin) synchronously before first paint → no flash; then reads the canonical store and corrects the mirror. |
| Save | Choosing applies immediately; `saveTheme` resolves true only when `chrome.storage` reports no error. On failure the choice reverts and `role="status"` says "Couldn't save the theme. Try again." Success is silent (no false "Saved"). Rapid toggles: last choice wins. |
| Switch transition | Only on user change: temporary `data-kp-theme-switching` (≈220ms) enables a 180ms colour transition on surfaces/controls. Never at startup; none under reduced motion. |
| Invariants | Switching touches only attributes: no HUD reconstruction, automation start/stop, position, tab, setting, log or scroll change, and armed confirmations stay armed (tests in `tests/test-ui-r4-theme.test.mjs`). |

### 2.4 Measured contrast (R4)

WCAG relative luminance; minimum over `shell, screen, surface, raised, hover, segment-on`
(worst background in brackets). Enforced by `tests/test-ui-r4-theme.test.mjs` (AA ≥ 4.5:1).

| Foreground | Light | Dark |
|---|---:|---:|
| `--kp-text` | 10.75 (shell) | 8.28 (segment-on) |
| `--kp-text-muted` | 4.82 (shell) | 4.74 (segment-on) |
| `--kp-primary` | 5.61 (shell) | 6.35 (segment-on) |
| `--kp-run-text` | 5.15 | 6.09 |
| `--kp-wait-text` | 5.18 | 5.82 |
| `--kp-stop-text` | 5.54 | 4.64 |
| `--kp-info-text` | 5.57 | 5.71 |
| `--kp-focus` | 5.08 | 5.59 |
| `--kp-currency` | 5.15 | 6.06 |
| `--kp-text-on-primary` on `--kp-primary` | 7.06 | 10.98 |

Fills (non-text, ≥ 3:1): run 3.78 / 5.40, wait 3.45 / 5.04, stop 4.41 / 3.96, info 4.75 / 4.98.

## 3. Components

One implementation per interaction semantic; shared CSS lives in `public/hud.css`, small typed
helpers in `src/shared/`. Components whose interaction semantics differ are **not** merged
(e.g. the popup visibility switch vs. HUD checkbox options). ✓ = implemented.

| Component | Class / helper | Contract |
|---|---|---|
| Popup shell | `.kp-popup` ✓ (body) + `.device` header ✓ (R7B: wordmark + version only) + `.content` screen ✓ | `--kp-shell` body; header with wordmark/marks/version (§1.1); one inset `--kp-screen` with flat `.sec` sections divided by hairlines. 340px wide, max-height 560px (R3 baseline). CSS only, no raster. |
| HUD frame | `.ks-hud` ✓ + `data-activity` ✓ | `--kp-screen` body, `--kp-elevation-hud`, 2px `--kp-activity` top rule; no casing. |
| Header | `.ks-hud__header` ✓ | Activity icon (`lg`) + title (`.kp-with-icon`), execution badge, tools (collapse chevron, close). Drag handle = header; icons have `pointer-events: none`, so targeting and dragging are unchanged. |
| Collapse | `bindMinimize` ✓ (`shared/hud-shell.ts`) | Renders `collapse`/`expand` chevron SVGs (no CSS glyph); `aria-expanded`, label "Collapse panel"/"Expand panel"; state persisted in `<pos>__min`. Rewrites the icon only when state changes. |
| Execution badge | `.ks-hud__badge` ✓ | Text always present; `data-live` / `data-state="waiting"` tint. |
| Primary button | `.ks-hud__primary` ✓ | `--kp-primary` fill, hover/pressed tokens, `--kp-lift`, pressed translates 1px; Stop/Wait variants via `data-action` use `--kp-stop-bg` / `--kp-wait-bg` + tone text. One per HUD. |
| Secondary button | `.ks-hud button` ✓, popup `.btn` ✓ | `--kp-raised`, `--kp-line-strong` border; hover `--kp-hover`; pressed `--kp-pressed` + `--kp-press`. |
| Destructive button | `.kp-btn--danger` ✓ | `--kp-stop-text` on `--kp-stop-bg`; used with armed confirm. |
| Icon button | `.ks-hud__icon` ✓, `.kp-icon-btn` ✓, popup `.icon-btn` ✓ | ≥ 28×28 (34 HUD, 44 coarse); `aria-label` + `title` required (lint); visible focus ring. |
| Busy | `aria-busy="true"` ✓ | `cursor: progress`; refresh/loading icon spins (`kp-spin`) only while `aria-busy` is set; repeat presses ignored by the owner (e.g. popup Refresh). |
| Armed confirm | `[data-armed="true"]` ✓ + `shared/armed-confirm.ts` ✓ | First press arms (text shows the consequence, `--kp-wait` style); second press ≥ min interval and within the window confirms; expires; tied to item identity; ignored while busy. |
| Switch | popup `.switch-row` + `.switch` ✓ | `role="switch"`, fixed label + Enabled/Disabled or Visible/Hidden; `--kp-primary` when on. |
| Checkbox / radio | native inputs ✓ | `accent-color: var(--kp-primary)` and `color-scheme` per theme, so native boxes follow Light/Dark; label row ≥ 26px (44 coarse). Checkboxes = settings that persist; `aria-pressed` buttons = immediate modes (kept distinct on purpose). |
| Segmented | `aria-pressed` buttons ✓ (`.ks-diving-seg`); popup `fieldset.segmented` radiogroup ✓ (theme) | Pressed/checked = `--kp-segment-on` (popup) or `--kp-selected-bg` + `--kp-primary` border (HUD). |
| Select / input | native ✓ | `--kp-field` background, strong line border. |
| Tabs | `.ks-hud__tabs/.ks-hud__tab` ✓, popup `.tab-btn` + `.tab-indicator` ✓ + `shared/tabs.ts` ✓ | Full ARIA + arrow/Home/End keys; selection is immediate. Popup: recessed strip with one sliding `--kp-segment-on` indicator driven by `data-active` (transform only, §6); panel fades in. |
| Disclosure | `details.ks-hud__section` ✓, popup `details.disclosure` ✓ | Advanced, Diagnostics, options. Collapsed by default; never holds the primary action. CSS chevron rotates; content reveals with `kp-reveal` (§6). |
| Status line | `setToneText(el, text, tone?)` / `toneHtml` ✓ | Tone icon + text; `data-tone` colours text with `--kp-*-text`. Never colour alone. Skips DOM writes when unchanged. |
| Meter / stat | `.ks-hud__meter`, `.ks-hud__stat` ✓ | `data-level="warn|crit"` fills `--kp-wait` / `--kp-stop`, value text uses tone text. |
| Log row | `createLogRenderer` + `.kp-log-row` ✓ | §3.2. |
| Empty / loading / error | `.kp-empty` ✓, tone lines ✓ | One pattern: short sentence (CONTENT-GUIDELINES §3), optional icon. |
| Alert | `.ks-hud__alert` ✓ | Static `--kp-stop` fill, `role="alert"`; the continuous pulse was removed in R3. |
| Panel row (popup HUD tab, removed in R8) | — | Visibility switch or `.panel-info` + reset-position icon button. |
| Appearance (popup, removed in R8; now workspace Settings) | — | Settings › Appearance: label "Theme", Light/Dark segmented radios (sun/moon icons), note, `role="status"` error line (§2.3). |
| Navigation row (workspace, R7A.2) | `button.ks-hud__nav-row` ✓ | The whole row is one button: activity icon (`--kp-activity`) + label, optional muted hint (area) and badge, trailing `next` chevron (muted). Min height `--kp-row-h`; hover `--kp-hover`; adjacent rows share a hairline. Used by Activities (grouped "Available here" / "Other areas") and Overview "Running in this tab". Selector carries `button.` to match the base control's (0,2,1) specificity. |
| Prerequisite unmet (R7B) | `.ks-hud__primary[data-prereq="unmet"]` ✓ + `markPrerequisite()` (`shared/hud-shell.ts`) | The primary action stays enabled (contract unchanged) but is drawn secondary (`--kp-raised`, strong line, bevel) and `aria-describedby` points at the status line that names the missing prerequisite (Kerja/Minigame while signed out). |
| Notice actions (R7B) | `.ks-ws-notice-actions` ✓, `a.kp-btn.kp-btn--sm` | Off-route notice: "Go to <area> page" link (`location` icon, ordinary `<a href>`) then optional action button (Mancing mini window). Wraps. |
| Remote (popup, R7A.2) | `.remote` / `.remote-tab` / `.remote-acts` ✓ | Connection line (`role="status"`), one block primary "Open workspace", game-tab rows (`map-pin` + place, `next` chevron, `aria-label` "Go to … tab") with nested Monitor-style activity rows; stale rows show a secondary Reload. |
| Today card (R7A.2: workspace Overview section `#ks-today`; popup card removed in R8) | `.status-card` ✓ | One card, flat rows separated by dividers (no nested cards); one row per activity; "warn" rows first, then actionable "ok", then the rest. |
| Activity launcher (popup, removed in R8) | — | Icon-led cells (Lucide `xl` in `--kp-activity`) + label in a 12-column hairline matrix: 4 cells on the first row, 3 wider cells on the second, so 7 launchers fill both rows. No per-activity card borders. |

Every interactive component defines default, hover, `:focus-visible` (2px `--kp-focus` ring),
pressed/selected, disabled (`opacity .65`, `cursor: not-allowed`) and busy (`aria-busy`).

### 3.1 Mancing

Mancing keeps its own stylesheet ([hud-styles.ts](../src/features/mancing/hud-styles.ts),
installed once per document) for its 470px resizable layout, but in R3 every colour comes from
`--kp-*` tokens and shared components (tabs, badges, buttons, tone lines, logs) are reused where
the interaction semantics match. See the R3 changelog entry for the per-surface migration.

### 3.1a Component layer and gameplay overlays [implemented, R6.3B]

- The R6.3A component layer (`.kp-btn`, `.kp-switch`, `.kp-seg`, `.kp-group`, `.kp-row`, `.kp-meter`,
  `.kp-t-*`, …; reference in `showcase/`) is part of `public/hud.css`. Legacy base control rules use
  `:where(...)`, so a component class always wins without `!important`.
- Focus: `:focus-visible` only (2 px `--kp-focus`); pointer focus leaves no ring.
- Inside workspace views: no nested cards, badges render as dot + word, in-view tabs are underline tabs,
  and a status line that only repeats the Ready badge is hidden (`markIdle` → `data-idle`).
- Gameplay overlays (`src/shared/workspace/overlay.ts`, `.ks-hud.kp-overlay`) are compact screen regions
  for a functional canvas: bar (grip, title, meta, Hide only), canvas, optional readout. Visibility is
  owned by the workspace view ("Show on game screen" switch); position by `makeDraggable` with a
  registered key. Placement is event-driven and avoids native controls, the dock and the sheet column.

### 3.2 Log rows

- Entry: `LogEntry = { time, text, tone? }` created by `logEntry(text, tone?)`; legacy strings
  (`"[HH:MM:SS] message"`) are still accepted (`LogItem = string | LogEntry`).
- Tone (`info | ok | warn | fail | wait`) is **explicit metadata from the call site**; the
  renderer never parses message text to guess it. `TONE_ICON` maps tone → icon.
- Row markup: `<div class="kp-log-row" data-tone><time>HH:MM:SS</time>[icon]<span>message</span>`;
  all text escaped. Warn/fail text uses tone text colours; the icon makes tone non-colour.
- `createLogRenderer` keeps R0's incremental update: new rows are prepended, trimmed rows removed,
  entries compared by identity, so scroll position and text selection are not disturbed.
- Ordering (newest first), retention counts, history and telemetry are unchanged. Copy/export
  and tests use `logText(entry)` → plain `"[HH:MM:SS] message"`. SVG is never persisted.

## 4. Iconography

### 4.1 Policy (R3, mandatory)

- **No emoji and no decorative Unicode glyphs** anywhere in extension-generated UI: navigation,
  launchers, headers, buttons, toggles, status, progress, confirmations, empty/loading/warning/
  error/success states, notifications, logs, and text the extension draws on canvases. This
  includes emoji inside string constants and formatters. This supersedes revision 2, which allowed
  emoji in log lines.
- Legitimate Unicode stays: punctuation (– — … · ’), minus −, math (× ÷ ≥ ≤ in expressions),
  arrows inside sentences or routes ("Balai Desa → Masjid"), keyboard notation, game terms,
  player names, and game- or server-provided content (rendered as received, escaped).
- **Text is primary.** Icons support recognition; they never replace a label except on
  conventional icon-only controls (collapse, close, refresh, reset position, copy) that carry an
  accessible name and a tooltip. Do not add an icon to every label.
- Decorative icons are `aria-hidden="true"`; meaningful standalone icons use `label`
  (`role="img"` + `aria-label`). Status is never conveyed by colour or icon alone.

### 4.2 Implementation

- **One system:** [src/shared/icons/](../src/shared/icons/). `icon-map.ts` maps semantic IDs →
  Lucide names (the only place Lucide names appear); `icon-paths.generated.ts` holds the vendored
  shapes; `icon.ts` exports `icon(name, { size, label, className })`, `hydrateIcons(root)`
  (fills `<span data-icon="…">` placeholders in static popup markup) and `isIconName`.
- Output: static inline `<svg class="kp-icon kp-icon--<size>" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="2" …>` — colour follows text, no script, no external
  reference. `.kp-icon` sets `pointer-events: none` and a fixed box (no layout shift).
- **Source & licence:** official `lucide-static` (version in `LUCIDE_VERSION`), downloaded
  manually and vendored by `npm run icons -- <lucide-static package dir>` (`scripts/
  vendor-icons.ts`). The script copies only the mapped icons, rejects any non-shape element or
  attribute, and writes `LICENSE-lucide.txt` (ISC + the MIT notice for Feather-derived icons).
  The build ships that licence as `THIRD_PARTY_NOTICES.txt`. No npm dependency, icon font, CDN or
  runtime library.
- **Text vs presentation:** text constants (`*_TEXT`, `*_STATUS`, `MESSAGE`) are plain text. Icon
  and tone are attached at the presentation boundary (`icon()`, `setToneText`, `logEntry` tone).
  SVG is never stored in constants, logs, `chrome.storage`, `localStorage`, telemetry or messages.
- **Ownership:** adding an icon = add a semantic ID in `icon-map.ts`, re-run `npm run icons`, use
  the ID. Unknown IDs render nothing and are flagged by the lint (`unknown-icon`) and typecheck.

### 4.3 Sizes

| Use | Token / `size` | px |
|---|---|---|
| Inline status, log rows | `xs` / `sm` | 12 / 14 |
| Utility (buttons, tools, rows) | `md` (default) | 16 |
| Navigation (popup tabs use `md`; header title icon) | `lg` | 20 |
| HUD header / popup launcher | `xl` | 24 |
| Reserved (unused) | `launcher` | 32 |

### 4.4 Semantic mapping (R3)

| Concept | ID → Lucide | Concept | ID → Lucide |
|---|---|---|---|
| Home | `home` → house | Success | `success` → circle-check |
| HUD | `hud` → layout-panel-top | Waiting | `waiting` → clock |
| Settings | `settings` → settings | Warning | `warning` → triangle-alert |
| Overview | `overview` → layout-dashboard | Failure | `failure` → circle-x |
| History | `history` → history | Info | `info` → info |
| Diagnostics | `diagnostics` → activity | Loading | `loading` → loader-circle (static) |
| Today | `today` → calendar | Connection / offline | `connection` → wifi / `offline` → wifi-off |
| Start / Resume | `start`, `resume` → play | Stay online | `presence` → radio |
| Stop | `stop` → square | Sign-in | `auth` → log-in |
| Pause | `pause` → pause | Currency | `currency` → coins; `sell` → hand-coins; `buy` → shopping-cart |
| Refresh | `refresh` → refresh-cw | Inventory | `inventory` → package; `bag` (Tas) → backpack; `fridge` (Kulkas) → refrigerator |
| Copy | `copy` → copy | Navigation | `navigation` → compass; `route` → navigation; `location` → map-pin |
| Export | `export` → download | Targeting | `targeting` → crosshair; `target` → target; `radar` → radar |
| Delete | `delete` → trash-2 | Visibility | `visible` → eye; `hidden` → eye-off |
| Reset | `reset` → rotate-ccw | People | `crew`, `lobby` → users; `bot` → bot |
| Open | `open` → external-link | Setup | `setup` → sliders-horizontal |
| Close | `close` → x | Pearl / food / alert / list / lock | `pearl` → gem, `food` → utensils, `alert` → bell, `list` → list, `locked` → lock |
| Drag | `drag` → grip-vertical | Blocked | `blocked` → ban |
| Collapse / Expand | `collapse` → chevron-up / `expand` → chevron-down | Pin | `pin` → pin |
| Mini window | `miniWindow` → picture-in-picture-2 | Next (row chevron, R7A.2) | `next` → chevron-right |

**Activity icons** (final since R4; no illustrated replacement): `diving` → waves, `mancing`/`fish` → fish, `boat` → sailboat, `ojol` → motorbike,
`tpu` → ghost, `berburu` → rabbit, `airsoft` → crosshair, `futsal` → football, `kerja` →
briefcase, `kebutuhan` → heart-pulse, `minigame` → gamepad-2.

### 4.5 Artwork decision (R4)

The revision-3 plan for illustrated 2.5D activity icons and a raster device bezel is **cancelled**.
Activity entry points keep Lucide icons tinted with `--kp-activity`; the device identity is CSS
and type only (§1). R4 added only `themeLight` → sun and `themeDark` → moon. Any future artwork
needs a new design decision and the §7 budget.

## 5. Rendering & asset policy

- Keep the current stack: TypeScript, HTML, CSS, esbuild. **No** Three.js, PixiJS, Rive, React, or
  other runtime rendering/UI dependencies unless a concrete, documented requirement justifies one.
- R4 ships **no** raster or illustrated artwork: the shell is CSS, icons are vendored Lucide SVG.
  Should artwork ever be justified, it must be locally bundled, optimized WebP/SVG within §7.
- Assets live in `public/art/` (copied by the build), are referenced by extension-relative URL,
  and are listed in `web_accessible_resources` only if a content-script HUD needs them.
- Functional UI stays semantic HTML: never ship a mockup screenshot as a clickable interface,
  never put text that must be read into an image.
- Provide 1× and 2× (or a single 2× downscaled) raster variants; declare `width`/`height` to avoid
  layout shift; `decoding="async"`.
- Existing radar and functional canvases (Berburu, Futsal, Diving overlays) are preserved as-is.

## 6. Motion [implemented, R4]

Motion confirms an action; it never decorates idle UI.

| Token | Value | Use |
|---|---|---|
| `--kp-motion-fast` | 80ms | Button press (transform 1px) |
| `--kp-motion-hover` | 120ms | Hover colour, tab label colour |
| `--kp-motion-normal` | 160ms | Panel fade, disclosure reveal + chevron, switch thumb |
| `--kp-motion-theme` | 180ms | Theme colour transition (= `THEME_TRANSITION_MS`) |
| `--kp-motion-slow` | 200ms | Tab indicator slide |
| `--kp-ease-out` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | All of the above |

Aliases `--kp-motion` (= normal) and `--kp-ease` remain for older rules.

| Pattern | Property | Rule |
|---|---|---|
| Tab indicator | `transform` | 200ms; transitions enabled only after first paint (`.kp-motion-ready`), so restore of a saved tab does not slide. |
| Panel change | `opacity` + `translateY(5px)` (`kp-panel-in`) | 160ms, once per selection. |
| Switch thumb | `transform` | 160ms. |
| Button press | `transform: translateY(1px)` + inset shadow | 80ms; never scale. |
| Hover | `background-color`, `color`, `border-color` | 120ms. |
| Theme change | `background-color`, `border-color`, `color` | 180ms, only under `data-kp-theme-switching`; never at startup; instant in background tabs. |
| Disclosure | chevron `transform`; content `kp-reveal` (opacity + 4px) | 160ms. |
| Busy | `kp-spin` (rotate) | Only while `aria-busy="true"`; the only `infinite` animation. |

**Forbidden:** continuous or idle decoration, boot/intro sequences, animated shadows, filters or
`backdrop-filter`, layout-property animation (width/height/top/left), permanent `will-change`.
Approved keyframes are allow-listed in the lint (`APPROVED_KEYFRAMES`, §9).

**Reduced motion:** under `prefers-reduced-motion: reduce`, every animation and transition inside
`.ks-hud` / `.kp-popup` (including pseudo-elements) is `none` — state changes are instant.

**Measured** (Chrome for Testing, real popup, rAF sampling): indicator settles ≈ 200ms after the
click, panel opacity 0 → 1 in ≈ 160ms, theme background interpolates over ≈ 175ms; with reduced
motion all three change in the next frame.

## 7. Performance budget (measured, not assumed)

| Budget | Target | How to measure |
|---|---|---|
| Runtime rendering dependencies added | 0 | `package.json` diff |
| Continuous decorative animation loops | 0 | Code review + Performance panel recording |
| Added bundled artwork | ≈ ≤ 500 KB total (exceed only with measurements) | `du` of `public/art/` in `dist/` |
| Shared CSS | < 40 KB uncompressed where practical (exceeded: 46.9 KB in R4, §7.2) | file size in `dist/` |
| `backdrop-filter`, `filter`, animated shadows | none | lint (R3) |
| Decoration-driven per-frame layout | none | Performance recording on Diving/Berburu |

Measure before/after each visual phase on a WebGL page (10 s recording, long tasks, FPS) and
record results in the PR.

### 7.1 R3 measurements (2026-12-04, `npm run package`, bytes)

| File | R2 baseline | R3 | Δ | R3 gzip -9 |
|---|---:|---:|---:|---:|
| `content.js` | 1,065,612 | 1,080,480 | +14,868 | 268,702 |
| `popup.js` | 36,827 | 53,148 | +16,321 | 15,854 |
| `hud.css` | 26,217 | 41,211 | +14,994 | 9,011 |
| `popup.html` | 18,113 | 20,958 | +2,845 | 4,232 |
| `main-world.js` | 308,470 | 308,402 | −68 | 77,467 |
| `background.js` | 26,866 | 26,866 | 0 | 6,495 |
| `THIRD_PARTY_NOTICES.txt` | — | 3,230 | new | — |
| Package zip | 378,861 | 392,319 | +13,458 | — |

- Icon path data ≈ 11.8 KB per bundle that imports it (content, popup); no runtime library, no font.
- `hud.css` is 41.2 KB, just over the 40 KB guideline: it now also carries the popup's shared
  components and the full token block (the popup's private token copy was removed). Accepted
  for R3; R4 artwork must not grow it further without trimming.
- Log renderer (2000 updates, 15 rows, forced layout, Chrome for Testing): ≈ 0.035 → 0.06 ms per
  update; DOM nodes per 15 rows 15 → 86 (time + icon + text). Incremental prepend is unchanged.
- Removed: the alert pulse animation and scale-on-press. No new animation loops; transitions use
  `--kp-motion-fast` / `--kp-motion` (80/140 ms) and are disabled under `prefers-reduced-motion`.
- Not measured: a WebGL-page Performance recording (needs an authenticated game scene).

### 7.2 R4 measurements (2026-12-04)

Bytes from `npm run package` (deterministic: two runs → identical zip SHA-256).

| File | R3 | R4 | Δ | R4 gzip -9 |
|---|---:|---:|---:|---:|
| `content.js` | 1,080,480 | 1,084,018 | +3,538 | 269,634 |
| `popup.js` | 53,148 | 58,259 | +5,111 | 17,205 |
| `hud.css` | 41,211 | 46,866 | +5,655 | 10,383 |
| `popup.html` | 20,958 | 26,333 | +5,375 | 5,680 |
| Package zip | 392,319 | 397,423 | +5,104 | — |

- `hud.css` growth is the Dark token block, Dark activity accents, motion rules and theme
  transition scoping. `popup.html` grew with the device header, tab indicator, matrix launcher
  and Appearance section. No new dependency, font, artwork, polling or observer.
- Runtime, Chrome for Testing, real unpacked R3 vs R4 builds, stubbed game page with 6 mounted
  HUDs (3 runs each; medians or ranges):

| Metric | R3 | R4 |
|---|---|---|
| Popup DOM elements | 453 | 482 |
| Popup tab switch (click + forced style/layout, median of 60) | 0.6–0.7 ms | 0.6–0.9 ms |
| Popup theme switch (attribute + forced style/layout, median of 40) | — | 0.4–0.6 ms |
| Game-page theme switch, 6 HUDs / 446 elements (median of 40) | — | 0.3–0.4 ms |
| Game-page idle main-thread task time | 5.6–7.9 ms/s | 5.6–14.3 ms/s (noisy; no style/layout work in either) |
| Long tasks on game-page load (content init) | 69–98 ms (1 per run) | 0–66 ms |

  These are synthetic page measurements; they do not show (or claim) any FPS change in the game.

## 8. Accessibility

- Contrast: text ≥ 4.5:1, large text/icons ≥ 3:1 — measured in both themes (§2.4) and enforced by tests.
- Minimum text 11px; target ≥ 28×28px (34px coarse).
- Status never by colour alone: text or symbol always present.
- Visible focus on every control; focus order follows visual order.
- HUD root `role="region"` + `aria-labelledby` ✓; `aria-live="polite"` only for status and logs,
  never per-frame values.

## 9. Prohibited in presentation code (enforced by lint since R3)

`npm run lint` runs [scripts/check-ui-text.ts](../scripts/check-ui-text.ts) over `src/` and
`public/hud.css`. Design rules (in addition to the R2 terminology rules):

| Rule | Flags | Scope |
|---|---|---|
| `emoji` | `Extended_Pictographic`, U+FE0F, keycap | Visible UI literals (TS strings/templates, popup markup, `title`/`aria-label`/`placeholder`) |
| `icon-glyph` | Geometric shapes, misc symbols, dingbats, media-control glyphs, ↺ ↻ ⟳ ☰ ⋮, a lone `×`/`✕` button, glyphs in CSS `content` | Same, plus `public/hud.css` |
| `color-literal` | `#hex`, `rgb()/rgba()`, `hsl()` | TS/HTML presentation lines; `hud.css` below `/* @end-tokens */` |
| `inline-style` | `style="…"` with colour/background/border/font/padding/margin/gap; `.style.color/background/…`, `cssText`, `setProperty("color"…)` | TS/HTML. Layout-only inline styles (display, size, position, transform) are allowed |
| `effect` | `backdrop-filter`, `filter: blur/brightness/drop-shadow` | TS/HTML/CSS (comments ignored) |
| `motion` | `@keyframes` not in `APPROVED_KEYFRAMES` (`kp-panel-in`, `kp-reveal`, `kp-spin`); approved keyframes animating shadow, filter or layout properties; `animation` naming no approved keyframe; `infinite` on anything but `kp-spin` | TS/HTML/CSS |
| `text-size` | `font-size` / `font` below 11px | `hud.css` |
| `unknown-icon` | `data-icon="…"` not in `icon-map.ts` (typecheck covers `icon("…")`) | TS/HTML |
| `icon-button-name` | `<button>` whose only content is an icon, without `aria-label` | TS/HTML |

**Exceptions** are per line, never per file: `// design-allow: <specific reason>` on the line or
the line above — only for functional canvas/WebGL drawing (radar, ESP/chams, minimap colours),
game-DOM matching, or server-provided content. R2's `// ui-text-allow:` remains for terminology.
Not covered by the lint (reviewed manually): duplicated component classes, per-feature HUD widths
via `cssText` (caught by `inline-style`), and text produced at runtime from server data.
