# Manajemen Usaha (Kampung Pocket Lite) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun modul manajemen 30+ usaha (`usaha`) di dalam Workspace extension **Kampung Pocket Lite** yang mencakup filter & upgrade usaha (`tahap < 4`), navigasi peta (`Go to location`), deteksi jenis usaha belum dimiliki (`Expand`), serta manajemen harga produsen dan pemasok milik sendiri (`Suppliers`, #359).

**Architecture:** Fitur `extension/src/features/usaha/` memisahkan logika murni (`catalog.ts`, `engine.ts`, `actions.ts`) dari UI Workspace (`hud.ts`) dan orkestrasi runtime (`content.ts`). Navigasi peta (`/kampung`) dijalankan aman dari dunia `MAIN` via `extension/src/features/game-bridge/usaha.ts` dengan pesan simetris `ks_usaha_nav_request` / `ks_usaha_nav_result`. Workspace mendukung mode lebar opsional (`380px` ↔ `560px` ter-clamp viewport) yang dihitung ulang oleh `dock.ts` dan `overlay.ts`.

**Tech Stack:** TypeScript strict (ES modules), esbuild, Chrome Extension MV3, CSS `--kp-*` tokens (`public/hud.css`), Node `node --test` + `vm` harness.

**Spec:** [2026-12-05-usaha-management-design.md](file:///Users/zain/Documents/ChatGPT/ojol-kampung/docs/superpowers/specs/2026-12-05-usaha-management-design.md)

## Global Constraints
- Patuhi `extension/AGENTS.md` dan `tests/test-architecture.test.mjs`: TypeScript strict only, tidak ada `chrome.*` atau DOM di `PURE_MODULES`, tidak ada `eval`/`Function`/`chrome.runtime.getURL`, `escapeHtml` hanya dari `shared/html.ts`, event `ks_*` wajib punya pengirim & pendengar simetris.
- Patuhi `DESIGN-SYSTEM.md` dan `antislop` (`during` mode): hanya token `--kp-*` di bawah `/* @end-tokens */`, dukungan penuh Light & Dark theme, kontras WCAG AA, tanpa emoji/glyph dekoratif, teks ≥ 11 px, keyboard navigable, serta 3 state UI wajib (Loading, Empty, Error/Signed-out).
- Bahasa UI mengikuti `CONTENT-GUIDELINES.md` (English-first + istilah game di `GAME_TERMS`: `Usaha`, `Tahap`, `Bahan baku`, `Pemasok`, `Warga Plus`, `Kavling`), lolos `npm run lint:ui-text`.
- Tidak ada polling latar otomatis; pemindaian `/api/businesses/{id}/bahan` memakai batch maksimal 3 paralel + jeda 120 ms dan cache sesi in-memory.
- Aksi berisiko (`Upgrade`, `Collect`, `Collect all`, `Restok all`, `Apply to ready`, `Use own suppliers`) memakai `armedConfirm` (`shared/armed-confirm.ts`).

## Review Focus
- **Akun dengan 0 atau 1 usaha (`kelola_semua_usaha.min_usaha: 2`)**: `GET /api/businesses/semua` gagal/kosong; tab `Businesses` harus otomatis fallback ke `GET /api/game/me` (`me.businesses[]`) dan tetap menampilkan data tahap/upgrading atau empty state yang jelas.
- **Usaha tanpa jenjang upgrade (`toko-pancing`, `spbu-pertamina`)**: tidak memiliki tier `t1..t4`, sehingga tidak boleh muncul sebagai kandidat upgrade atau memicu `POST /upgrade` yang tidak valid.
- **Kandidat pemasok milik sendiri yang sedang habis stok (`stokMilli === 0`)**: `pickBestOwnSupplier` wajib mendahulukan milik sendiri yang `stokMilli > 0` (lalu `efektifBps` terendah → `jarak` terdekat → `stokMilli` terbanyak), dan hanya memilih yang `stokMilli === 0` jika semua pemasok milik sendiri untuk bahan tersebut sedang kosong.
- **Pengambilan `Collect` per baris**: `POST /api/businesses/{id}/withdraw` wajib mengirim `{amountMilli, requestId}`; klik pertama mengambil `withdrawableMilli` dari `GET /api/game/me?biz={id}` sebelum mempersenjatai `armedConfirm`.
- **Mode lebar (`560px`) pada layar sempit & pindah ke aktivitas lain**: lebar panel di-clamp terhadap lebar viewport agar tidak keluar layar/menimpa toolbar kanan, dan otomatis kembali ke `380px` saat berpindah ke aktivitas lain atau tab `Overview`/`Settings`.

---

### Task 1: Inventaris API (`docs/http-endpoints.md`) & Katalog Statis (`extension/src/features/usaha/catalog.ts`)

**Files:**
- Modify: `docs/http-endpoints.md` (tambah bagian bukti endpoint usaha, bahan baku/pemasok #359, tahap #388, toko pancing #392)
- Create: `extension/src/features/usaha/catalog.ts`
- Test: `extension/tests/test-usaha-catalog.test.mjs`

**Interfaces:**
- Produces in `extension/src/features/usaha/catalog.ts`:
  - `export type BusinessGroup = "jasa" | "bahan"`
  - `export type SpecialPlotZone = "dermaga" | "tepi-air"`
  - `export interface BusinessCatalogMeta { id: string; name: string; group: BusinessGroup; footprint: { w: number; h: number }; upgradeable: boolean; basePriceMilli: number; buildHours: number; zone?: SpecialPlotZone; skillReq?: { bidang: string; level: number }; produces?: Readonly<Record<string, number>> }`
  - `export interface NextUpgradeInfo { currentLevel: number; maxLevel: number; nextLevel: number; nextCatalogId: string; nextName: string; priceMilli: number; buildHours: number; revenuePct: number; upgrading: { id: string; catalogId: string; finishAt: string } | null; blockedReason: string | null }`
  - `export function parseVisualTier(visual: string | null | undefined, catalogId?: string | null): { base: string; level: number }`
  - `export function resolveNextUpgrade(params: { visual: string | null | undefined; catalogId?: string | null; catalogHouse?: readonly CatalogItemLike[]; upgrading?: { id?: unknown; catalogId?: unknown; finishAt?: unknown } | null; balanceMilli?: number }): NextUpgradeInfo | null`
  - `export function getBusinessMeta(catalogId: string): BusinessCatalogMeta | null`
  - `export function formatIngredientLabel(bahanId: string): string`

- [ ] **Step 1: Write the failing test in `extension/tests/test-usaha-catalog.test.mjs`**
  - Uji `parseVisualTier("warung-t2")` → `{ base: "warung", level: 2 }`, `parseVisualTier("warung")` → `{ base: "warung", level: 0 }`, `parseVisualTier(null, "toko-pancing")` → `{ base: "toko-pancing", level: 0 }`.
  - Uji `resolveNextUpgrade` untuk `warung-t1` (memakai harga dari `catalogHouse` bila ada, fallback ke `catalog.ts`, `nextCatalogId: "warung-t2"`, `revenuePct: 20`, `blockedReason` bila saldo kurang atau `upgrading` aktif).
  - Uji `resolveNextUpgrade` mengembalikan `null` untuk `warung-t4` (sudah maksimal) dan `toko-pancing` / `spbu-pertamina` (`upgradeable: false`).
  - Uji `getBusinessMeta("kebun-rempah")` (`group: "bahan"`, `footprint: {w:3,h:2}`, `produces: {bumbu: 2500}`) dan `getBusinessMeta("toko-pancing")` (`group: "jasa"`, `zone: "tepi-air"`, `upgradeable: false`).
- [ ] **Step 2: Run test to verify it fails**
  - Run: `cd extension && node --test tests/test-usaha-catalog.test.mjs`
  - Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `catalog.ts`).
- [ ] **Step 3: Implement `extension/src/features/usaha/catalog.ts` & update `docs/http-endpoints.md`**
  - Isi 44 jenis usaha aktif dari bundle `3hk6r8c0vunqp.js` & `41v1a--ekilbh.js` dengan `group`, `footprint`, `upgradeable`, `basePriceMilli`, `buildHours`, `zone`, `skillReq`, `produces`, serta label bahan baku bersih tanpa emoji (`INGREDIENT_LABEL`).
  - Perbarui `docs/http-endpoints.md` dengan dokumentasi statis `GET /api/businesses/semua`, `POST /api/businesses/semua/{restok,pungut}`, `GET/POST /api/businesses/{id}/bahan`, `POST /api/businesses/{id}/upgrade`, `POST /api/businesses/{id}/withdraw`, dan `toko-pancing`.
- [ ] **Step 4: Run test to verify it passes**
  - Run: `cd extension && node --test tests/test-usaha-catalog.test.mjs`
  - Expected: PASS.

---

### Task 2: Pure Engine (`extension/src/features/usaha/engine.ts`) & API Actions (`extension/src/features/usaha/actions.ts`)

**Files:**
- Create: `extension/src/features/usaha/engine.ts`
- Create: `extension/src/features/usaha/actions.ts`
- Test: `extension/tests/test-usaha.test.mjs`

**Interfaces:**
- Consumes: `BusinessCatalogMeta`, `NextUpgradeInfo`, `getBusinessMeta`, `parseVisualTier`, `resolveNextUpgrade`, `formatIngredientLabel` from `./catalog.ts`.
- Produces in `extension/src/features/usaha/engine.ts`:
  - `export interface ManagedBusiness { id: string; plang: string; jenis: string; catalogId: string | null; visual: string | null; status: string; plotId: string | null; x: number | null; y: number | null; tahap: number; tahapMaks: number; upgradeable: boolean; upgrading: { id: string; catalogId: string; finishAt: string } | null; kasMilli: number | null; kas7NetMilli: number | null; bahanCukupHari: number | null; bahanHabisCount: number; bahanIsiMilli: number; fromSemua: boolean }`
  - `export interface BusinessOverviewSummary { totalCount: number; belowMaxCount: number; needsStockCount: number; kasMilli: number; bisaDipungutMilli: number; perluBahanCount: number; isiBahanMilli: number; sekaligus: boolean; bahanHari: number; balanceMilli: number; fallbackFromMe: boolean }`
  - `export interface UnownedBusinessItem { id: string; name: string; group: BusinessGroup; ownedCount: number; buildingMilli: number; landMilli: number; totalMilli: number; buildHours: number; footprint: { w: number; h: number }; employeeSlots: number; zone?: SpecialPlotZone; skillOk: boolean; skillText: string | null; producesText: string | null }`
  - `export interface ProducerGudangItem { businessId: string; businessName: string; bahan: string; bahanName: string; stokMilli: number; maksMilli: number; produksiMilli: number; hargaBps: number; ubahHargaAt: string | null; pelanggan: number }`
  - `export interface SupplierOffer { id: string; plang: string; jarak: number; hargaBps: number; ongkosBps: number; efektifBps: number; stokMilli: number; stokHari: number | null; isOwn: boolean }`
  - `export interface BuyerIngredientItem { businessId: string; businessName: string; bahan: string; bahanName: string; hari: number | null; bisaDipasok: boolean; langganan: { id: string; plang: string; ada: boolean; hargaBps: number | null; isOwn: boolean } | null; penawaran: SupplierOffer[]; bestOwn: SupplierOffer | null; canSwitchToOwn: boolean; pilihanRestok: { hari: number; totalMilli: number; wargaMilli: number }[] }`
  - `export function buildManagedBusinesses(semuaPayload: unknown, mePayload: unknown): { businesses: ManagedBusiness[]; summary: BusinessOverviewSummary; houseCatalog: CatalogItemLike[]; businessCatalog: MeBusinessCatalogEntry[]; skillTracks: MeSkillTrack[] } | null`
  - `export function filterAndSortBusinesses(items: readonly ManagedBusiness[], opts: { filter: "all" | "below_max" | "needs_stock"; query: string; sort: "tahap_asc" | "stock_asc" | "cash_desc" | "name_asc" }): ManagedBusiness[]`
  - `export function computeUnownedBusinesses(params: { owned: readonly ManagedBusiness[]; businessCatalog: readonly MeBusinessCatalogEntry[]; skillTracks: readonly MeSkillTrack[]; showAllTypes: boolean; group: "all" | "jasa" | "bahan"; landPriceMilli?: number }): UnownedBusinessItem[]`
  - `export function parseBahanBusiness(businessId: string, businessName: string, payload: unknown, myBusinessIds: ReadonlySet<string>): { producers: ProducerGudangItem[]; buyerIngredients: BuyerIngredientItem[]; peran: string }`
  - `export function pickBestOwnSupplier(offers: readonly SupplierOffer[]): SupplierOffer | null`
  - `export function planOwnSupplierSwitches(items: readonly BuyerIngredientItem[]): { businessId: string; businessName: string; bahan: string; bahanName: string; pemasokId: string; pemasokName: string; stocked: boolean }[]`
  - `export function planBulkPriceUpdates(items: readonly ProducerGudangItem[], targetBps: number): { updates: { businessId: string; businessName: string; bahan: string; bahanName: string; currentBps: number; targetBps: number }[]; skippedCooldown: number }`
- Produces in `extension/src/features/usaha/actions.ts`:
  - `export interface UsahaApiDeps { get(path: string): Promise<ApiResult>; post(path: string, body: Record<string, unknown>): Promise<ApiResult>; makeRequestId(): string; sleep(ms: number): Promise<void>; isDisposed?: () => boolean }`
  - `loadUsahaOverview`, `scanBahanInBatches`, `fetchSingleBusinessMe`, `upgradeBusiness`, `collectSingleBusiness`, `collectAllBusinesses`, `restockAllBusinesses`, `setProducerPrice`, `selectSupplier`, `restockBusiness`.

- [ ] **Step 1: Write the failing tests in `extension/tests/test-usaha.test.mjs`**
  - Uji `buildManagedBusinesses`: menggabungkan `semua` + `me.businesses`, fallback `< 2` usaha saat `semua` gagal/4xx memakai `me.businesses[]`, serta menandai `toko-pancing` (`upgradeable: false`) agar tidak masuk hitungan `belowMaxCount`.
  - Uji `filterAndSortBusinesses`: filter `below_max` menyaring `upgradeable && tahap < tahapMaks`, filter `needs_stock` menyaring `bahanHabisCount > 0 || (bahanCukupHari !== null && bahanCukupHari < 3)`, pencarian case-insensitive pada `plang`/`jenis`/`plotId`, dan 4 mode sort.
  - Uji `computeUnownedBusinesses`: mengecualikan jenis yang sudah ada di `owned` saat `showAllTypes: false`, tetap menampilkan dengan `ownedCount` saat `showAllTypes: true`, menghitung syarat skill `klinik-dokter` (`kesehatan >= 2`) dan biaya tanah dermaga vs biasa.
  - Uji `pickBestOwnSupplier` & `planOwnSupplierSwitches`:
    - Memilih own supplier `stokMilli > 0` dengan `efektifBps` terendah (tie-break `jarak`, lalu `stokMilli`), walau ada own supplier lain yang lebih murah tapi `stokMilli === 0`.
    - Jika semua own supplier `stokMilli === 0`, tetap memilih own supplier `efektifBps` terendah / `jarak` terdekat.
    - Tidak memasukkan bahan yang sudah berlangganan ke own supplier terbaik tersebut.
  - Uji `planBulkPriceUpdates`: melewatkan item yang `ubahHargaAt !== null` (cooldown) dan yang sudah sama dengan `targetBps`.
  - Uji `scanBahanInBatches`: batas concurrency <= 3, memanggil progress callback, berhenti bersih saat `isDisposed()` bernilai true.
  - Uji `collectSingleBusiness`: melakukan `GET /api/game/me?biz={id}` lalu `POST /api/businesses/{id}/withdraw` dengan `{amountMilli, requestId}`, dan menolak bersih bila `withdrawableMilli <= 0`.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `cd extension && node --test tests/test-usaha.test.mjs`
  - Expected: FAIL (`ERR_MODULE_NOT_FOUND` for `engine.ts` / `actions.ts`).
- [ ] **Step 3: Implement `engine.ts` and `actions.ts`**
  - Pastikan tidak ada impor `chrome.*` atau global DOM.
- [ ] **Step 4: Run test to verify it passes**
  - Run: `cd extension && node --test tests/test-usaha.test.mjs`
  - Expected: PASS.

---

### Task 3: Game-Bridge Map Navigation (`extension/src/features/game-bridge/usaha.ts` & `page.ts`)

**Files:**
- Create: `extension/src/features/game-bridge/usaha.ts`
- Modify: `extension/src/features/game-bridge/page.ts`
- Test: `extension/tests/test-usaha-bridge.test.mjs`

**Interfaces:**
- Produces in `extension/src/features/game-bridge/usaha.ts`:
  - `export type UsahaNavRequest = { kind: "location"; plotId: string | null; x: number; y: number } | { kind: "pick_business"; catalogId: string }`
  - `export function installUsahaNavigation(life: Lifecycle): void`
  - `export function findFiberPropCallback<T extends (...args: unknown[]) => unknown>(el: object | null, propName: string): T | null`

- [ ] **Step 1: Write the failing test in `extension/tests/test-usaha-bridge.test.mjs`**
  - Gunakan `runModule("features/game-bridge/usaha.ts", ...)` dengan mock `window`, `document`, `CustomEvent`:
    - `ks_usaha_nav_request` (`kind: "location"`, `plotId`, `x`, `y`) memanggil `onSelect(plotId, {x, y})` bila ditemukan di React fiber tree, atau fallback memanggil `village.centerOn(x, y)` dari `globals.ts`, dan mengirim `ks_usaha_nav_result` `{ok: true, mode}`.
    - `ks_usaha_nav_request` (`kind: "pick_business"`, `catalogId`) memanggil `onPickBusiness(catalogId)` bila ditemukan, atau mengembalikan `{ok: false, message}` yang jujur jika halaman bukan `/kampung` atau belum siap.
    - `life.dispose()` melepas listener `ks_usaha_nav_request` cleanly.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `cd extension && node --test tests/test-usaha-bridge.test.mjs`
  - Expected: FAIL.
- [ ] **Step 3: Implement `extension/src/features/game-bridge/usaha.ts` dan panggil `installUsahaNavigation(life)` di `extension/src/features/game-bridge/page.ts`**
  - Pastikan `findFiberPropCallback` berjalan defensive via `fiberOf` + walk `fiber.return` (`memoizedProps` / `pendingProps`, batas kedalaman 60) dan menangkap error dengan aman.
- [ ] **Step 4: Run test to verify it passes**
  - Run: `cd extension && node --test tests/test-usaha-bridge.test.mjs`
  - Expected: PASS.

---

### Task 4: Workspace Wide Mode (`extension/src/shared/workspace/{host.ts,dock.ts,overlay.ts,shell.ts}`)

**Files:**
- Modify: `extension/src/shared/workspace/host.ts`
- Modify: `extension/src/shared/workspace/dock.ts`
- Modify: `extension/src/shared/workspace/overlay.ts`
- Modify: `extension/src/shared/workspace/shell.ts`
- Test: `extension/tests/test-workspace-wide.test.mjs`

**Interfaces:**
- Produces in `WorkspaceHost` / `shell.ts`:
  - `PANEL_WIDTH = 380`, `PANEL_WIDE_WIDTH = 560` (di-clamp `Math.max(PANEL_WIDTH, Math.min(PANEL_WIDE_WIDTH, viewportWidth - 88))` saat layar lebih sempit).
  - `host.setPanelWide(wide: boolean): void`, `host.isPanelWide(): boolean`, `host.onPanelWideChange(fn): Disposer` (atau opsi `panelWidth()` pada `DockOptions` + reset otomatis ke `false` saat berpindah aktivitas/tab bukan `usaha`).

- [ ] **Step 1: Write the failing test in `extension/tests/test-workspace-wide.test.mjs`**
  - Uji bahwa `clampPanelWidth(wide, viewportWidth)` mengembalikan `380` saat `wide: false`, `560` saat `wide: true` pada viewport `1280`, dan ter-clamp aman pada viewport `600` (`512px`) maupun `390` (`380px`).
  - Uji `WorkspaceHost` `setPanelWide(true)` memberi tahu subscriber dan `anchorPanel` di `dock.ts` + `overlay.ts` memakai lebar yang diperbarui.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `cd extension && node --test tests/test-workspace-wide.test.mjs`
  - Expected: FAIL.
- [ ] **Step 3: Update `host.ts`, `dock.ts`, `overlay.ts`, and `shell.ts`**
  - Pastikan seluruh aktivitas lama tetap 380px dan berpindah dari `Usaha` ke tab/aktivitas lain mengembalikan lebar ke 380px.
- [ ] **Step 4: Run test to verify it passes**
  - Run: `cd extension && node --test tests/test-workspace-wide.test.mjs`
  - Expected: PASS.

---

### Task 5: Usaha Workspace UI (`hud.ts`, `content.ts`), Icons, CSS Tokens, & System Registration

**Files:**
- Create: `extension/src/features/usaha/hud.ts`
- Create: `extension/src/features/usaha/content.ts`
- Modify: `extension/src/entrypoints/content.ts`
- Modify: `extension/src/shared/hud-registry.ts`
- Modify: `extension/src/shared/icons/icon-map.ts` (dan `icon-paths.generated.ts` bila menambah ikon atau memakai ikon terdaftar)
- Modify: `extension/public/hud.css` (kelas `.ks-usaha-*` memakai `--kp-*` di bawah `/* @end-tokens */`)
- Modify: `extension/scripts/check-ui-text.ts` (`GAME_TERMS`)
- Modify: `extension/tests/test-architecture.test.mjs` (`PURE_MODULES`)
- Test: `extension/tests/test-usaha-ui.test.mjs`

- [ ] **Step 1: Write the failing UI & lifecycle tests in `extension/tests/test-usaha-ui.test.mjs`**
  - Uji `mountUsahaWorkspaceView`:
    - Merender 3 state (Loading, Empty, Error/Signed-out).
    - Berpindah antar 3 sub-tab (`Businesses`, `Expand`, `Suppliers`) menggunakan `bindTabKeyboard` (ArrowRight/ArrowLeft + `aria-selected`).
    - Filter `Below Tahap 4` menampilkan usaha `tahap < 4` saja dan menyembunyikan yang sudah `4/4` atau non-upgradeable.
    - Tombol `Go to location` menembak callback navigasi peta dengan `plotId`, `x`, `y`.
    - Tombol `Upgrade` memakai `armedConfirm` (klik pertama mempersenjatai dengan nominal koin, klik kedua mengeksekusi, jeda double-click diabaikan).
    - Tombol `Wide` memanggil `setPanelWide` dan menyinkronkan label/`aria-pressed`.
    - Tab `Suppliers`: menampilkan produsen (ubah harga 80–130%, cooldown disabled) dan pembeli (badge `Own`, `Use own suppliers` `armedConfirm`).
  - Uji `start()` dari `features/usaha/content.ts`: mendaftarkan `usaha` di `workspaceHost` (`followsContext: false`), `available: true` di `/kampung`, `stop()` melepas semua listener bersih.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `cd extension && node --test tests/test-usaha-ui.test.mjs`
  - Expected: FAIL.
- [ ] **Step 3: Implement `hud.ts`, `content.ts`, CSS `.ks-usaha-*`, & registrasi di entrypoint/registry/lint/tests**
  - Pastikan `hud.ts` bebas warna literal, bebas emoji, memakai `escapeHtml` untuk seluruh data server (`plang`, `jenis`, `name`), memakai `icon(...)`, dan seluruh button/input memenuhi kontras + aksesibilitas keyboard (`:focus-visible`).
- [ ] **Step 4: Run tests to verify they pass**
  - Run: `cd extension && node --test tests/test-usaha-ui.test.mjs`
  - Expected: PASS.

---

### Task 6: Full Extension Verification, Governance Checks, & Browser Visual Audit

**Files:**
- Verify all modified/created files in `extension/` and `docs/`

- [ ] **Step 1: Run full extension check (`lint`, `typecheck`, `lint:ui-text`, `npm test`, `npm run build`)**
  - Run: `cd extension && npm run check`
  - Expected: 0 lint errors, 0 type errors, 100% test pass (including `test-architecture`, `test-manifest`, `test-ui-r3-foundation`, `test-ui-r4-theme`, and all `usaha` tests), `dist/` built cleanly.
- [ ] **Step 2: Run Python extension ZIP packaging tests**
  - Run: `uv run python scripts/test.py tests/unit/test_extension_dist.py`
  - Expected: PASS (verifying the built extension packages cleanly if applicable).
- [ ] **Step 3: Visual & interactive browser audit (Light & Dark theme, 380px & 560px wide, 390px mobile)**
  - Render `hud.css` + Usaha Workspace markup in headless Chromium/Playwright or local browser harness test, inspect Light/Dark contrast and click through every tab, filter, expand toggle, `armedConfirm`, and state (loading/empty/error) with zero console errors.
- [ ] **Step 4: Commit work cleanly (without bumping `extension/package.json` version per `AGENTS.md`, record in `CHANGELOG.md` under `## [Unreleased]`)**
  - Update `CHANGELOG.md` under `## [Unreleased]`.
  - Verify `git status` and `git diff` clean.
