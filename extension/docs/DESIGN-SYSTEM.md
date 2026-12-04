# Design System — Kampung Pocket Lite

Status: **revision 3** (2026-12-04). **R3 implemented** the shared foundation: canonical tokens
(§2.2), the functional SVG icon system (§4), shared components (§3) and the governance lint
(§9). **R4** (device shell, illustrated artwork, final branding) has not started; items marked
[R4] are not implemented.
Product priorities and roadmap: [UX-GUIDELINES §0, §5](UX-GUIDELINES.md). UI language:
[CONTENT-GUIDELINES](CONTENT-GUIDELINES.md).

## 1. Art direction

**Kampung Pocket Lite** is a small, friendly pocket gadget from a cozy Indonesian village game:
stylized 2.5D, warm and readable, practical first.

| Aim for | Avoid |
|---|---|
| Warm cream, natural forest green, sage, earth tones | Generic dark blue-gray dashboards (the current palette) |
| Soft tactile shading: gentle top highlight, soft inner shade, short soft drop | Neobrutalist hard offset shadows, thick black outlines |
| Recognizable but restrained device silhouette (popup only) | Photorealistic hardware: glass glare, screws, chrome |
| Illustrated activity icons in one consistent style | Generic emoji as the final primary artwork |
| Compact, practical HUD panels | Excessive frames, nested cards, decoration that eats screen space |
| High contrast, excellent readability over the game canvas | Low-contrast pastel text, decorative fonts for body copy |

Primary art reference: the existing KampungSebelah game interface and any references supplied
with a task. References guide mood, palette, and shape language; they are **not** pixel-perfect
specifications.

**Gimmick rule:** the gadget identity must never add navigation steps, clicks, wasted space, or
rendering overhead. If a decorative element competes with data or controls, the decoration loses.

### 1.1 Where the identity lives

| Surface | Identity level |
|---|---|
| **Popup** | Strongest: compact device shell (bezel artwork framing the real HTML UI), illustrated activity tiles, warm screen. |
| **HUD panels** | Restrained: same palette, type, radius, soft shading and icon style; **no individual device casings**. A slim header band and the activity icon carry the identity. |
| **Logs / dense data** | Plain: readable text on a calm surface; time, optional tone icon (shared SVG), message. No emoji (§4.1). |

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

**Themes.** **Cream is the default and the only shipped theme.** The structure supports Night:
`[data-kp-theme="night"]` on an extension root overrides the same token names (values below).
There is no theme selector, switching, or persistence in R3 — Night is reserved for R4 or later,
and must be contrast-verified before it is exposed. Theme never changes behaviour.

**Surfaces**

| Token | Cream (default) | Night | Use |
|---|---|---|---|
| `--kp-shell` | `#e9dcc0` | `#2b3a2e` | Popup device body / HUD header band |
| `--kp-shell-hi` | `#f7eedb` | `#3a4c3d` | Top highlight of shell |
| `--kp-shell-lo` | `#c9b48d` | `#1d281f` | Lower shade of shell |
| `--kp-screen` | `#fbf6ea` | `#18211b` | Main content background |
| `--kp-surface` | `#f3ead6` | `#212c24` | Sections |
| `--kp-raised` | `#fffaf0` | `#2a372d` | Controls |
| `--kp-hover` | `#efe3c8` | `#33433a` | Hover |
| `--kp-pressed` | `#e4d5b4` | `#3b4d40` | Pressed / active |
| `--kp-line` | `rgba(74,58,34,.16)` | `rgba(233,220,192,.12)` | Dividers |
| `--kp-line-strong` | `rgba(74,58,34,.34)` | `rgba(233,220,192,.28)` | Control borders, switch track |
| `--kp-inset` | `rgba(74,58,34,.07)` | — | Meter tracks, log well |

**Text**

| Token | Cream | Night | Contrast target |
|---|---|---|---|
| `--kp-text` | `#2f2a1f` | `#f3ecdc` | ≥ 7:1 on `--kp-screen` |
| `--kp-text-muted` | `#6b5f49` | `#b7ad97` | ≥ 4.5:1 on `--kp-surface` |
| `--kp-text-on-primary` | `#fffaf0` | `#fffaf0` | ≥ 4.5:1 on `--kp-primary` |

**Brand & semantic**

| Token | Cream | Night | Meaning |
|---|---|---|---|
| `--kp-primary` | `#2f6b3f` (forest) | `#4f9a63` | Primary action, selection |
| `--kp-sage` | `#9db89a` | `#6f8f6c` | Secondary accents, tracks |
| `--kp-earth` | `#a0663a` | `#c98a57` | Highlights, coin context |
| `--kp-run` | `#2f8a4a` | `#5fc27a` | Execution: Running / success |
| `--kp-wait` | `#b7791f` | `#e0a94a` | Execution: Waiting / attention |
| `--kp-stop` | `#b23b2e` | `#ef7d6f` | Stopped / Failed / destructive |
| `--kp-info` | `#2b6f8f` | `#6bb7d6` | Focus ring, links |
| `--kp-idle` | `#7a7062` | `#9a917f` | Ready / Disabled |

**Tone text variants** (R3). The fills above (`--kp-run`, `--kp-wait`, …) are for dots, meters,
borders and badge outlines. Text in a tone uses a darker variant so it reaches 4.5:1 on every
cream surface: `--kp-run-text #256b39`, `--kp-wait-text #8a5a0f`, `--kp-stop-text #9e3226`,
`--kp-info-text #245e79`, `--kp-currency #87590d` (coin values). Tinted backgrounds:
`--kp-run-bg`, `--kp-wait-bg`, `--kp-stop-bg`, `--kp-info-bg`, `--kp-selected-bg`. Action states:
`--kp-primary-hover #28603a`, `--kp-primary-pressed #22522f`, `--kp-focus #245e79`.

**Measured contrast (cream, WCAG relative luminance; enforced by
`tests/test-ui-r3-foundation.test.mjs`)** — minimum over `screen/surface/raised/hover`:

| Foreground | Min ratio | Worst background |
|---|---|---|
| `--kp-text` | 11.20 | hover |
| `--kp-text-muted` | 4.91 | hover |
| `--kp-primary` | 5.00 | hover |
| `--kp-run-text` | 5.09 | hover |
| `--kp-wait-text` | 4.65 | hover |
| `--kp-stop-text` | 5.61 | hover |
| `--kp-info-text` / `--kp-focus` | 5.59 | hover |
| `--kp-currency` | 4.76 | hover |
| `--kp-text-on-primary` on `--kp-primary` | 6.12 | — |

The raw fills `--kp-run` (3.40–4.16) and `--kp-wait` (2.86–3.50) are below 4.5:1 and are **never
used for text**. Night values are structural only and have not been contrast-verified.

**Activity accents** (header stripe, header icon and launcher icon only, never body text):
Diving teal `#2b6f8f`, Mancing sea blue `#2f6f7a`, Ojol leaf green `#2f6b3f`, TPU dusk violet
`#5b4b8a`, Berburu amber `#a0663a`, Airsoft brick red `#a8432f`, Futsal pitch green `#2f8a4a`,
Kerja slate blue `#4a5d7a`, Kebutuhan rose `#a04a6a`, Minigame marigold `#b7791f`. Applied via
`data-activity="<id>"` on the HUD root or a popup launcher → `--kp-activity`.

**Typography** — system stack (no web fonts in R3; a single locally bundled display font for the
popup title may be evaluated in R4 within the asset budget).

| Token | Size / weight | Use |
|---|---|---|
| `--kp-fs-title` | 15px / 700 | HUD title |
| `--kp-fs-body` | 12.5px / 400 | Body |
| `--kp-fs-control` | 12px / 600 | Buttons, selects |
| `--kp-fs-meta` | 11px / 500 | Meta, stat labels — **minimum size** |
| `--kp-fs-stat` | 16px / 750, `tabular-nums` | Stat numbers |

Font stacks: `--kp-font` (system UI) and `--kp-font-mono` (logs). Weights `--kp-fw-regular 500`,
`--kp-fw-strong 600`, `--kp-fw-title 700`.

**Spacing** 2/4/6/8/12/16 (`--kp-space-1…6`). **Radius** `--kp-radius-control 10`,
`-section 12`, `-hud 16`, `-pill 999`. **Control height** `--kp-control-h 34px`,
`--kp-control-h-sm 28px`; `pointer: coarse` raises HUD controls to 44px.
**Icon sizes** `--kp-icon-xs 12`, `-sm 14`, `-md 16`, `-lg 20`, `-xl 24`, `-launcher 32` (§4.3).
**Motion** `--kp-motion-fast 80ms`, `--kp-motion 140ms`, `--kp-ease ease-out`.
**HUD widths** `--kp-hud-w-sm 280px`, `-md 334px`, `-lg 380px` (Mancing keeps its own 470px
resizable width).

**Soft tactile shading** (static, never animated). R3 ships restrained values; richer bevels
belong to the R4 device shell:

```css
--kp-bevel: inset 0 1px 0 rgba(255,255,255,.7);
--kp-lift:  0 1px 0 rgba(74,58,34,.12);
--kp-press: inset 0 1px 2px rgba(74,58,34,.18);
--kp-elevation-hud: 0 10px 28px rgba(47,42,31,.28), 0 0 0 1px rgba(74,58,34,.1);
```

Max two shadow layers per element. No hard zero-blur offset shadows.

## 3. Components

One implementation per interaction semantic; shared CSS lives in `public/hud.css`, small typed
helpers in `src/shared/`. Components whose interaction semantics differ are **not** merged
(e.g. the popup visibility switch vs. HUD checkbox options). ✓ = implemented, [R4] = not yet.

| Component | Class / helper | Contract |
|---|---|---|
| Popup shell | `.kp-popup` ✓ (body); `.kp-shell` bezel [R4] | Cream screen, shell-hi header band. R4 adds the device bezel around the real HTML UI. |
| HUD frame | `.ks-hud` ✓ + `data-activity` ✓ | `--kp-screen` body, `--kp-elevation-hud`, 3px `--kp-activity` top stripe; no casing. |
| Header | `.ks-hud__header` ✓ | Activity icon (`lg`) + title (`.kp-with-icon`), execution badge, tools (collapse chevron, close). Drag handle = header; icons have `pointer-events: none`, so targeting and dragging are unchanged. |
| Collapse | `bindMinimize` ✓ (`shared/hud-shell.ts`) | Renders `collapse`/`expand` chevron SVGs (no CSS glyph); `aria-expanded`, label "Collapse panel"/"Expand panel"; state persisted in `<pos>__min`. Rewrites the icon only when state changes. |
| Execution badge | `.ks-hud__badge` ✓ | Text always present; `data-live` / `data-state="waiting"` tint. |
| Primary button | `.ks-hud__primary` ✓ | `--kp-primary` fill, hover/pressed tokens, `--kp-lift`; Stop/Wait variants via `data-action` use `--kp-stop-bg` / `--kp-wait-bg` + tone text. One per HUD. |
| Secondary button | `.ks-hud button` ✓, popup `.btn` ✓ | `--kp-raised`, `--kp-line-strong` border; hover `--kp-hover`; pressed `--kp-pressed` + `--kp-press`. |
| Destructive button | `.kp-btn--danger` ✓ | `--kp-stop-text` on `--kp-stop-bg`; used with armed confirm. |
| Icon button | `.ks-hud__icon` ✓, `.kp-icon-btn` ✓, popup `.icon-btn` ✓ | ≥ 28×28 (34 HUD, 44 coarse); `aria-label` + `title` required (lint); visible focus ring. |
| Busy | `aria-busy="true"` ✓ | `cursor: progress`, icon dimmed; repeat presses ignored by the owner (e.g. popup Refresh). |
| Armed confirm | `[data-armed="true"]` ✓ + `shared/armed-confirm.ts` ✓ | First press arms (text shows the consequence, `--kp-wait` style); second press ≥ min interval and within the window confirms; expires; tied to item identity; ignored while busy. |
| Switch | popup `.switch-row` + `.switch` ✓ | `role="switch"`, fixed label + Enabled/Disabled or Visible/Hidden; `--kp-primary` when on. |
| Checkbox / radio | native inputs ✓ | `accent-color: var(--kp-info-text)`; label row ≥ 26px (44 coarse). |
| Segmented | `aria-pressed` buttons ✓ (`.ks-diving-seg`) | Pressed = `--kp-selected-bg` + `--kp-primary` border. |
| Select | native `select` ✓ | Raised background, strong line border. |
| Tabs | `.ks-hud__tabs/.ks-hud__tab` ✓, popup `.tab-btn` ✓ + `shared/tabs.ts` ✓ | Full ARIA + arrow/Home/End keys; selected = raised + lift. |
| Disclosure | `details.ks-hud__section` ✓, popup `details.disclosure` ✓ | Advanced, Diagnostics, options. Collapsed by default; never holds the primary action. |
| Status line | `setToneText(el, text, tone?)` / `toneHtml` ✓ | Tone icon + text; `data-tone` colours text with `--kp-*-text`. Never colour alone. Skips DOM writes when unchanged. |
| Meter / stat | `.ks-hud__meter`, `.ks-hud__stat` ✓ | `data-level="warn|crit"` fills `--kp-wait` / `--kp-stop`, value text uses tone text. |
| Log row | `createLogRenderer` + `.kp-log-row` ✓ | §3.2. |
| Empty / loading / error | `.kp-empty` ✓, tone lines ✓ | One pattern: short sentence (CONTENT-GUIDELINES §3), optional icon. |
| Alert | `.ks-hud__alert` ✓ | Static `--kp-stop` fill, `role="alert"`; the continuous pulse was removed in R3. |
| Panel row (popup HUD tab) | `.panel-row` ✓ | Visibility switch or `.panel-info` + reset-position icon button. |
| Today card (popup) | `.status-card` ✓ | One card, flat rows separated by dividers (no nested cards); one row per activity; "warn" rows first, then actionable "ok", then the rest. |
| Activity launcher (popup) | `.game[data-activity]` ✓ → `.kp-tile` artwork [R4] | Functional SVG placeholder (`xl`) + label. |

Every interactive component defines default, hover, `:focus-visible` (2px `--kp-focus` ring),
pressed/selected, disabled (`opacity .65`, `cursor: not-allowed`) and busy (`aria-busy`).

### 3.1 Mancing

Mancing keeps its own stylesheet ([hud-styles.ts](../src/features/mancing/hud-styles.ts),
installed once per document) for its 470px resizable layout, but in R3 every colour comes from
`--kp-*` tokens and shared components (tabs, badges, buttons, tone lines, logs) are reused where
the interaction semantics match. See the R3 changelog entry for the per-surface migration.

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
| Large launcher [R4] | `launcher` | 32 |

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
| Mini window | `miniWindow` → picture-in-picture-2 | | |

**Activity placeholders** (functional, replaced by illustrated artwork in R4 behind the same
IDs): `diving` → waves, `mancing`/`fish` → fish, `boat` → sailboat, `ojol` → motorbike,
`tpu` → ghost, `berburu` → rabbit, `airsoft` → crosshair, `futsal` → football, `kerja` →
briefcase, `kebutuhan` → heart-pulse, `minigame` → gamepad-2.

### 4.5 R4 artwork

Activity entry points (popup launchers, HUD headers) get custom illustrated icons in R4 — soft
2.5D, rounded, warm palette, darker-tone outline, light from top-left. R4 replaces the
**activity** IDs only (`icon-map.ts` / renderer), so call sites do not change. Utility and status
icons stay functional Lucide symbols.

## 5. Rendering & asset policy

- Keep the current stack: TypeScript, HTML, CSS, esbuild. **No** Three.js, PixiJS, Rive, React, or
  other runtime rendering/UI dependencies unless a concrete, documented requirement justifies one.
- "CSS-first rendering" ≠ "CSS-only artwork". Locally bundled, optimized **WebP** (PNG only when
  WebP is unsuitable) or SVG assets are allowed for: the popup device shell, illustrated activity
  icons, subtle decorative details, and button textures where justified.
- Assets live in `public/art/` (copied by the build), are referenced by extension-relative URL,
  and are listed in `web_accessible_resources` only if a content-script HUD needs them.
- Functional UI stays semantic HTML: never ship a mockup screenshot as a clickable interface,
  never put text that must be read into an image.
- Provide 1× and 2× (or a single 2× downscaled) raster variants; declare `width`/`height` to avoid
  layout shift; `decoding="async"`.
- Existing radar and functional canvases (Berburu, Futsal, Diving overlays) are preserved as-is.

## 6. Motion

- Durations ≈ 80–180 ms; `transform`, `opacity`, `background-color` only.
- No continuous or idle decorative animation loops. The Berburu alert pulse was removed in R3
  (static `--kp-stop` + `role="alert"`); everything is disabled under `reduce` ✓.
- Transitions use `--kp-motion` (140 ms) / `--kp-motion-fast` (80 ms) on `background`,
  `border-color`, `transform`; pressed states use colour + inset shadow, not scale.
- No animated shadows; no layout animation.

## 7. Performance budget (measured, not assumed)

| Budget | Target | How to measure |
|---|---|---|
| Runtime rendering dependencies added | 0 | `package.json` diff |
| Continuous decorative animation loops | 0 | Code review + Performance panel recording |
| Added bundled artwork | ≈ ≤ 500 KB total (exceed only with measurements) | `du` of `public/art/` in `dist/` |
| Shared CSS | < 40 KB uncompressed where practical (`hud.css` today ≈ 667 lines) | file size in `dist/` |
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

## 8. Accessibility

- Contrast: text ≥ 4.5:1, large text/icons ≥ 3:1 — verified against final artwork backgrounds.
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
| `effect` | `backdrop-filter`, `filter: blur/brightness/drop-shadow`, infinite animation, `@keyframes` | TS/HTML/CSS (comments ignored) |
| `text-size` | `font-size` / `font` below 11px | `hud.css` |
| `unknown-icon` | `data-icon="…"` not in `icon-map.ts` (typecheck covers `icon("…")`) | TS/HTML |
| `icon-button-name` | `<button>` whose only content is an icon, without `aria-label` | TS/HTML |

**Exceptions** are per line, never per file: `// design-allow: <specific reason>` on the line or
the line above — only for functional canvas/WebGL drawing (radar, ESP/chams, minimap colours),
game-DOM matching, or server-provided content. R2's `// ui-text-allow:` remains for terminology.
Not covered by the lint (reviewed manually): duplicated component classes, per-feature HUD widths
via `cssText` (caught by `inline-style`), and text produced at runtime from server data.
