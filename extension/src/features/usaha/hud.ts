// Tampilan Workspace Usaha (R6.1): daftar 30+ usaha, filter Belum Tahap 4, Go to location,
// Upgrade dengan armedConfirm, tab Expand (jenis belum dimiliki), dan tab Suppliers (#359).
// Seluruh warna & spasi memakai token --kp-* di hud.css; teks English-first + istilah game.
import { createArmedConfirm, type ArmedConfirm } from "../../shared/armed-confirm.ts";
import { formatKoinCompact, formatMilliKoin, formatMilliKoinDelta } from "../../shared/format.ts";
import { escapeHtml } from "../../shared/html.ts";
import { setToneText, type Tone } from "../../shared/hud-shell.ts";
import { icon } from "../../shared/icons/icon.ts";
import type { Lifecycle } from "../../shared/lifecycle.ts";
import { applyTabSelection, bindTabKeyboard } from "../../shared/tabs.ts";
import { MESSAGE } from "../../shared/ui-text.ts";
import { computeSpeedupCostMilli, resolveNextUpgrade, type BusinessGroup, type CatalogItemLike } from "./catalog.ts";
import {
  computeUnownedBusinesses,
  filterAndSortBusinesses,
  planBulkPriceUpdates,
  planOwnSupplierSwitches,
  resolveActiveConstruction,
  type BusinessFilterMode,
  type BusinessOverviewSummary,
  type BusinessSortMode,
  type BuyerIngredientItem,
  type ManagedBusiness,
  type MeBusinessCatalogEntry,
  type MeSkillTrack,
  type ProducerGudangItem,
  type SupplierOffer
} from "./engine.ts";

export type UsahaSubTab = "businesses" | "expand" | "suppliers";
export const USAHA_SUB_TABS: readonly UsahaSubTab[] = ["businesses", "expand", "suppliers"];

export const USAHA_TEXT = {
  title: "Usaha",
  refresh: "Refresh Usaha",
  wide: "Wide",
  compact: "Compact",
  loading: "Loading Usaha...",
  emptyOwned: "You do not own any Usaha yet.",
  emptyFiltered: "No Usaha matches the current filter.",
  showAll: "Show all",
  openExpand: "Browse unowned types",
  tabs: { businesses: "Businesses", expand: "Expand", suppliers: "Suppliers" } as const,
  statsOwned: "Owned",
  statsBelowMax: "Below Tahap 4",
  statsCash: "Total cash",
  collectAll: "Collect all",
  restockAll: "Restock all",
  searchPlaceholder: "Search name, type, or plot",
  searchLabel: "Search Usaha",
  sortLabel: "Sort",
  filterAll: "All",
  filterBelowMax: (n: number): string => `Below Tahap 4 (${n})`,
  filterNeedsStock: (n: number): string => `Needs stock (${n})`,
  goLocation: "Go to location",
  upgrade: "Upgrade",
  speedUp: "Speed up",
  upgrading: "Upgrading",
  upgradeInProgressTitle: (level: number): string => `Upgrade in progress · Tahap ${level}`,
  buildInProgressTitle: "Construction in progress",
  inProgressUpgrade: (level: number, doneTime: string): string => `Upgrading -> Tahap ${level} · finishes ${doneTime}`,
  inProgressBuild: (doneTime: string): string => `Building -> finishes ${doneTime}`,
  readyToUpgrade: (name: string): string => `Ready to upgrade · ${name}`,
  startUpgradeBtn: (level: number, koin: string): string => `Start upgrade to Tahap ${level} (${koin})`,
  speedUpBtn: (koin: string): string => `Speed up · Percepat (${koin})`,
  confirmSpeedUp: (koin: string): string => `Confirm speed up · Percepat (${koin})`,
  needSpeedUpCoin: (koin: string): string => `Need ${koin} for Percepat.`,
  waitPreviousStage: "Wait for this stage to finish.",
  collect: "Collect",
  confirmCollect: (koin: string): string => `Confirm collect ${koin}`,
  confirmUpgrade: (level: number, koin: string): string => `Confirm start Tahap ${level} (${koin})`,
  confirmCollectAll: (koin: string): string => `Confirm collect all (${koin})`,
  confirmRestockAll: (koin: string): string => `Confirm restock all (${koin})`,
  expandNotOwned: "Not owned only",
  expandAllTypes: "All types",
  expandAllGroups: "All",
  expandJasa: "Shops & services",
  expandBahan: "Producers",
  expandEmpty: "You already own every active Usaha type.",
  expandShowAll: "Show all types",
  findEmptyPlot: "Find empty plot",
  scanSuppliers: "Scan Bahan baku & Pemasok",
  rescanSuppliers: "Refresh Pemasok",
  scanningProgress: (done: number, total: number): string => `Scanning ${done}/${total}...`,
  suppliersHint: "Scan each Usaha once to manage producer prices (80% to 130%) and switch buyers to your own suppliers.",
  myProducers: "My producers",
  myBuyers: "My buyers",
  noProducers: "No producer warehouses found on your account.",
  noBuyers: "No Usaha needing Bahan baku found on your account.",
  bulkTargetLabel: "Bulk price",
  applyReadyProducers: (n: number): string => `Apply to ready (${n})`,
  confirmBulkPrice: (n: number, pct: number): string => `Confirm ${pct}% on ${n}`,
  useOwnSuppliers: (n: number): string => `Use own suppliers (${n})`,
  confirmUseOwn: (n: number): string => `Confirm switch ${n} slots`,
  ownTag: "Own",
  autoCheapest: "Auto cheapest",
  chooseSupplier: "Pemasok",
  closeSupplier: "Close",
  select: "Select",
  selected: "Subscribed",
  save: "Save",
  cooldownActive: "24h cooldown active"
} as const;

export interface UsahaViewModel {
  loading: boolean;
  signedOut: boolean;
  error: string | null;
  busyKey: string | null;
  actionStatus: { text: string; tone?: Tone } | null;
  summary: BusinessOverviewSummary | null;
  businesses: readonly ManagedBusiness[];
  houseCatalog: readonly CatalogItemLike[];
  businessCatalog: readonly MeBusinessCatalogEntry[];
  skillTracks: readonly MeSkillTrack[];
  wide: boolean;
  subTab: UsahaSubTab;
  filter: BusinessFilterMode;
  query: string;
  sort: BusinessSortMode;
  showAllTypes: boolean;
  expandGroup: "all" | BusinessGroup;
  expandedUpgradeId: string | null;
  collectReady: { id: string; withdrawableMilli: number } | null;
  bahanScan: {
    scanning: boolean;
    done: number;
    total: number;
    loaded: boolean;
    error: string | null;
    producers: readonly ProducerGudangItem[];
    buyers: readonly BuyerIngredientItem[];
    bulkTargetBps: number;
  };
  expandedBuyerKey: string | null;
}

export interface UsahaHandlers {
  now?: () => number;
  onRefresh(): void;
  onToggleWide(): void;
  onSelectSubTab(tab: UsahaSubTab): void;
  onFilterChange(filter: BusinessFilterMode): void;
  onQueryChange(query: string): void;
  onSortChange(sort: BusinessSortMode): void;
  onGoToLocation(business: ManagedBusiness): void;
  onToggleUpgrade(id: string): void;
  onConfirmUpgrade(business: ManagedBusiness, nextCatalogId: string): void;
  onConfirmSpeedUp(business: ManagedBusiness, buildingId: string): void;
  onPrepareCollect(id: string): void;
  onConfirmCollect(id: string, amountMilli: number): void;
  onCollectAll(): void;
  onRestockAll(): void;
  onToggleShowAllTypes(): void;
  onExpandGroupChange(group: "all" | BusinessGroup): void;
  onFindEmptyPlot(catalogId: string): void;
  onScanSuppliers(force: boolean): void;
  onBulkTargetChange(bps: number): void;
  onApplyBulkPrice(): void;
  onSaveProducerPrice(businessId: string, bahan: string, bps: number): void;
  onApplyAllOwnSuppliers(): void;
  onToggleBuyerDetail(key: string): void;
  onSelectSupplier(businessId: string, bahan: string, pemasokId: string | null): void;
  onRestockBuyer(businessId: string, hari: number): void;
}

export interface UsahaViewController {
  render(model: UsahaViewModel): void;
}

const PRICE_BPS_OPTIONS: readonly number[] = [
  8000, 8500, 9000, 9500, 10000, 10500, 11000, 11500, 12000, 12500, 13000
];

function formatPct(bps: number): string {
  return `${Math.round(bps / 100)}%`;
}

function formatStockDays(days: number | null, habisCount: number): { text: string; tone?: Tone } {
  if (habisCount > 0) return { text: `${habisCount} out of stock`, tone: "fail" };
  if (days === null) return { text: "No stock data" };
  if (days >= 10) return { text: "10+ days", tone: "ok" };
  if (days < 0.1) return { text: "Empty", tone: "fail" };
  return { text: `${days.toFixed(1)} days`, tone: days < 1 ? "fail" : days < 3 ? "warn" : "ok" };
}

function formatWibTime(iso: string): string {
  try {
    return `${new Date(iso).toLocaleString("en-GB", {
      timeZone: "Asia/Jakarta",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    })} WIB`;
  } catch {
    return iso;
  }
}

function renderBusinessRow(
  b: ManagedBusiness,
  model: UsahaViewModel,
  armed: ArmedConfirm,
  nowMs: number
): string {
  const tahapLabel = b.upgradeable ? `Tahap ${b.tahap}/${b.tahapMaks}` : "Fixed tier";
  const activeBuild = resolveActiveConstruction(b, nowMs);
  const next = b.upgradeable && b.tahap < b.tahapMaks
    ? resolveNextUpgrade({
        visual: b.visual,
        catalogId: b.catalogId,
        catalogHouse: model.houseCatalog,
        upgrading: b.upgrading,
        balanceMilli: model.summary?.balanceMilli
      })
    : null;

  const stock = b.bahanCukupHari !== null || b.bahanHabisCount > 0
    ? formatStockDays(b.bahanCukupHari, b.bahanHabisCount)
    : null;
  const metaParts = [
    b.jenis !== b.plang ? b.jenis : null,
    b.plotId,
    b.kasMilli !== null ? `Cash ${formatKoinCompact(b.kasMilli / 1000)}` : null,
    b.kas7NetMilli !== null ? `7d ${formatMilliKoinDelta(b.kas7NetMilli, 1)}` : null
  ].filter(Boolean);

  const isUpgradeExpanded = model.expandedUpgradeId === b.id;
  const isCollectReady = model.collectReady?.id === b.id;
  const upgradeCheckBusy = model.busyKey === `upgrade-check:${b.id}`;
  const upgradeBusy = model.busyKey === `upgrade:${b.id}`;
  const speedupBusy = model.busyKey === `speedup:${b.id}`;
  const collectBusy = model.busyKey === `collect:${b.id}`;
  const upgradeArmKey = next ? `upgrade:${b.id}:${next.nextCatalogId}` : "";
  const isUpgradeArmed = Boolean(upgradeArmKey && armed.armedKey() === upgradeArmKey);
  const speedupArmKey = activeBuild?.buildingId ? `speedup:${b.id}:${activeBuild.buildingId}` : "";
  const isSpeedupArmed = Boolean(speedupArmKey && armed.armedKey() === speedupArmKey);
  const collectAmt = isCollectReady ? model.collectReady!.withdrawableMilli : 0;
  const collectArmKey = `collect:${b.id}:${collectAmt}`;
  const isCollectArmed = Boolean(isCollectReady && collectAmt > 0 && armed.armedKey() === collectArmKey);

  let upgradeBlock = "";
  if (isUpgradeExpanded && activeBuild) {
    const costMilli = computeSpeedupCostMilli(activeBuild.finishAt, model.summary?.speedup, nowMs);
    const costStr = costMilli !== null ? formatMilliKoin(costMilli, 0) : "";
    const lowBalance = Boolean(costMilli !== null && model.summary && model.summary.balanceMilli < costMilli);
    const title = activeBuild.kind === "upgrade"
      ? USAHA_TEXT.upgradeInProgressTitle(activeBuild.targetLevel)
      : USAHA_TEXT.buildInProgressTitle;
    let actionHtml = `<div class="ks-hud__small ks-hud__tone-muted">${USAHA_TEXT.waitPreviousStage}</div>`;
    if (activeBuild.buildingId && costMilli !== null) {
      if (lowBalance) {
        actionHtml = `<div class="ks-hud__small ks-hud__tone-danger">${icon("warning", { size: "xs" })} ${escapeHtml(USAHA_TEXT.needSpeedUpCoin(costStr))}</div>`;
      } else {
        const label = speedupBusy
          ? "Speeding up..."
          : isSpeedupArmed
            ? USAHA_TEXT.confirmSpeedUp(costStr)
            : USAHA_TEXT.speedUpBtn(costStr);
        actionHtml = `<button type="button" class="kp-btn kp-btn--sm kp-btn--block" data-usaha-action="confirm-speedup" data-id="${escapeHtml(b.id)}" data-building-id="${escapeHtml(activeBuild.buildingId)}" ${isSpeedupArmed ? 'data-armed="true"' : ""} ${speedupBusy ? 'aria-busy="true" disabled' : ""}>${escapeHtml(label)}</button>`;
      }
    }
    upgradeBlock = `
      <div class="ks-usaha-detail">
        <div class="ks-hud__row">
          <span class="ks-hud__strong ks-hud__tone-warn">${escapeHtml(title)}</span>
          <span class="ks-hud__small ks-hud__tone-muted">Finishes ${escapeHtml(formatWibTime(activeBuild.finishAt))}</span>
        </div>
        ${actionHtml}
      </div>`;
  } else if (isUpgradeExpanded && next) {
    const costText = formatMilliKoin(next.priceMilli, 0);
    const btnText = isUpgradeArmed
      ? USAHA_TEXT.confirmUpgrade(next.nextLevel, costText)
      : USAHA_TEXT.startUpgradeBtn(next.nextLevel, costText);
    upgradeBlock = `
      <div class="ks-usaha-detail">
        <div class="ks-hud__row">
          <span class="ks-hud__strong">${escapeHtml(USAHA_TEXT.readyToUpgrade(next.nextName))}</span>
          <span class="ks-hud__small ks-hud__tone-muted">${next.buildHours}h · +${next.revenuePct}% rev</span>
        </div>
        ${next.upgrading
          ? `<div class="ks-hud__small ks-hud__tone-warn">${icon("waiting", { size: "xs" })} ${USAHA_TEXT.upgrading} until ${escapeHtml(formatWibTime(next.upgrading.finishAt))}</div>`
          : next.blockedReason
            ? `<div class="ks-hud__small ks-hud__tone-danger">${icon("warning", { size: "xs" })} ${escapeHtml(next.blockedReason)}</div>`
            : `<button type="button" class="kp-btn kp-btn--sm kp-btn--primary kp-btn--block" data-usaha-action="confirm-upgrade" data-id="${escapeHtml(b.id)}" data-catalog-id="${escapeHtml(next.nextCatalogId)}" ${isUpgradeArmed ? 'data-armed="true"' : ""} ${upgradeBusy ? 'aria-busy="true" disabled' : ""}>${escapeHtml(upgradeBusy ? "Starting..." : btnText)}</button>`}
      </div>`;
  }

  let collectBlock = "";
  if (isCollectReady) {
    const koinStr = formatMilliKoin(collectAmt, 1);
    collectBlock = `
      <div class="ks-usaha-detail">
        <div class="ks-hud__row">
          <span class="ks-hud__small">Withdrawable: <strong>${escapeHtml(koinStr)}</strong></span>
          <button type="button" class="kp-btn kp-btn--sm kp-btn--primary" data-usaha-action="confirm-collect" data-id="${escapeHtml(b.id)}" data-amount="${collectAmt}" ${isCollectArmed ? 'data-armed="true"' : ""} ${collectBusy ? 'aria-busy="true" disabled' : ""}>${escapeHtml(collectBusy ? "Collecting..." : isCollectArmed ? USAHA_TEXT.confirmCollect(koinStr) : `${USAHA_TEXT.collect} ${koinStr}`)}</button>
        </div>
      </div>`;
  }

  const upgradeOrSpeedupBtn = activeBuild
    ? `<button type="button" class="kp-btn kp-btn--sm ${isUpgradeExpanded ? "kp-btn--primary" : ""}" data-usaha-action="toggle-upgrade" data-id="${escapeHtml(b.id)}" aria-expanded="${isUpgradeExpanded}">${icon("waiting", { size: "sm" })}${USAHA_TEXT.speedUp}</button>`
    : next
      ? `<button type="button" class="kp-btn kp-btn--sm ${isUpgradeExpanded ? "kp-btn--primary" : ""}" data-usaha-action="toggle-upgrade" data-id="${escapeHtml(b.id)}" aria-expanded="${isUpgradeExpanded}" ${upgradeCheckBusy ? 'aria-busy="true" disabled' : ""}>${upgradeCheckBusy ? "Checking..." : USAHA_TEXT.upgrade}</button>`
      : "";

  const buildBanner = activeBuild
    ? `<div class="ks-usaha-build-banner">${icon("waiting", { size: "xs" })}<span>${escapeHtml(activeBuild.kind === "upgrade" ? USAHA_TEXT.inProgressUpgrade(activeBuild.targetLevel, formatWibTime(activeBuild.finishAt)) : USAHA_TEXT.inProgressBuild(formatWibTime(activeBuild.finishAt)))}</span></div>`
    : "";

  return `
    <div class="ks-usaha-row" data-usaha-id="${escapeHtml(b.id)}">
      <div class="ks-hud__row">
        <span class="ks-hud__strong ks-hud__ellipsis">${escapeHtml(b.plang)}</span>
        <span class="ks-hud__inline">
          <span class="ks-usaha-tier">${escapeHtml(tahapLabel)}</span>
        </span>
      </div>
      <div class="ks-hud__small ks-hud__tone-muted">${escapeHtml(metaParts.join(" · "))}</div>
      ${buildBanner}
      ${stock ? `<div class="ks-hud__small ${stock.tone === "fail" ? "ks-hud__tone-danger" : stock.tone === "warn" ? "ks-hud__tone-warn" : "ks-hud__tone-ok"}">${icon(stock.tone === "ok" ? "success" : "warning", { size: "xs" })} Bahan baku: ${escapeHtml(stock.text)}</div>` : ""}
      <div class="ks-usaha-actions">
        <button type="button" class="kp-btn kp-btn--sm" data-usaha-action="go-location" data-id="${escapeHtml(b.id)}" ${b.x === null || b.y === null ? "disabled" : ""}>${icon("location", { size: "sm" })}${USAHA_TEXT.goLocation}</button>
        ${upgradeOrSpeedupBtn}
        ${(b.kasMilli ?? 0) > 0 || !b.fromSemua ? `<button type="button" class="kp-btn kp-btn--sm" data-usaha-action="prepare-collect" data-id="${escapeHtml(b.id)}" ${collectBusy ? 'aria-busy="true" disabled' : ""}>${USAHA_TEXT.collect}</button>` : ""}
      </div>
      ${upgradeBlock}
      ${collectBlock}
    </div>`;
}

function renderBusinessesListHtml(model: UsahaViewModel, armed: ArmedConfirm, nowMs: number): string {
  if (model.businesses.length === 0) {
    return `
      <div class="ks-hud__section ks-hud__stack">
        <div class="ks-hud__small ks-hud__tone-muted">${USAHA_TEXT.emptyOwned}</div>
        <button type="button" class="kp-btn kp-btn--sm kp-btn--primary" data-usaha-action="switch-expand">${USAHA_TEXT.openExpand}</button>
      </div>`;
  }
  const filtered = filterAndSortBusinesses(model.businesses, {
    filter: model.filter,
    query: model.query,
    sort: model.sort
  });
  if (filtered.length === 0) {
    return `
      <div class="ks-hud__section ks-hud__stack">
        <div class="ks-hud__small ks-hud__tone-muted">${USAHA_TEXT.emptyFiltered}</div>
        <button type="button" class="kp-btn kp-btn--sm" data-usaha-action="reset-filter">${USAHA_TEXT.showAll}</button>
      </div>`;
  }
  return filtered.map((b) => renderBusinessRow(b, model, armed, nowMs)).join("");
}

function renderExpandPanelHtml(model: UsahaViewModel): string {
  const items = computeUnownedBusinesses({
    owned: model.businesses,
    businessCatalog: model.businessCatalog,
    skillTracks: model.skillTracks,
    showAllTypes: model.showAllTypes,
    group: model.expandGroup
  });

  const groupChips = (["all", "jasa", "bahan"] as const).map((g) => {
    const label = g === "all" ? USAHA_TEXT.expandAllGroups : g === "jasa" ? USAHA_TEXT.expandJasa : USAHA_TEXT.expandBahan;
    return `<button type="button" data-usaha-action="expand-group" data-group="${g}" aria-pressed="${model.expandGroup === g}">${label}</button>`;
  }).join("");

  const body = items.length === 0
    ? `<div class="ks-hud__section ks-hud__stack">
        <div class="ks-hud__small ks-hud__tone-muted">${USAHA_TEXT.expandEmpty}</div>
        ${!model.showAllTypes ? `<button type="button" class="kp-btn kp-btn--sm" data-usaha-action="toggle-show-all-types">${USAHA_TEXT.expandShowAll}</button>` : ""}
      </div>`
    : `<div class="ks-usaha-list">${items.map((item) => {
        const zoneText = item.zone === "dermaga" ? "Dermaga Kavling" : item.zone === "tepi-air" ? "Waterfront Kavling" : `${item.footprint.w}x${item.footprint.h} Kavling`;
        const details = [
          `${formatMilliKoin(item.totalMilli, 0)} total`,
          `${item.buildHours}h build`,
          zoneText,
          item.employeeSlots > 0 ? `${item.employeeSlots} staff` : "Self-run"
        ];
        return `
          <div class="ks-usaha-row">
            <div class="ks-hud__row">
              <span class="ks-hud__strong">${escapeHtml(item.name)}</span>
              <span class="ks-usaha-tier">${item.ownedCount}x</span>
            </div>
            <div class="ks-hud__small ks-hud__tone-muted">${escapeHtml(details.join(" · "))}</div>
            ${item.producesText ? `<div class="ks-hud__small ks-hud__tone-ok">Produces: ${escapeHtml(item.producesText)}</div>` : ""}
            ${item.skillText ? `<div class="ks-hud__small ${item.skillOk ? "ks-hud__tone-muted" : "ks-hud__tone-danger"}">${escapeHtml(item.skillText)}</div>` : ""}
            <div class="ks-usaha-actions">
              <button type="button" class="kp-btn kp-btn--sm" data-usaha-action="find-plot" data-catalog-id="${escapeHtml(item.id)}">${icon("location", { size: "sm" })}${USAHA_TEXT.findEmptyPlot}</button>
            </div>
          </div>`;
      }).join("")}</div>`;

  return `
    <div class="ks-usaha-controls">
      <div class="ks-hud__row">
        <div class="kp-seg kp-seg--buttons" role="group" aria-label="Usaha group">${groupChips}</div>
        <button type="button" class="kp-btn kp-btn--sm" data-usaha-action="toggle-show-all-types" aria-pressed="${model.showAllTypes}">${model.showAllTypes ? USAHA_TEXT.expandAllTypes : USAHA_TEXT.expandNotOwned}</button>
      </div>
    </div>
    ${body}`;
}

function renderOfferRow(offer: SupplierOffer, currentId: string | null, businessId: string, bahan: string, busy: boolean): string {
  const isCurrent = currentId === offer.id;
  const freight = offer.ongkosBps > 0 ? ` (+${formatPct(offer.ongkosBps)} freight)` : "";
  const stockStr = offer.stokMilli <= 0 ? "Out of stock" : offer.stokHari !== null ? `${offer.stokHari.toFixed(1)}d stock` : `${formatMilliKoin(offer.stokMilli, 0)} stock`;
  return `
    <div class="ks-usaha-offer">
      <div class="ks-usaha-offer__main">
        <div class="ks-hud__row">
          <span class="ks-hud__strong ks-hud__ellipsis">${escapeHtml(offer.plang)}</span>
          ${offer.isOwn ? `<span class="ks-usaha-own">${USAHA_TEXT.ownTag}</span>` : ""}
        </div>
        <div class="ks-hud__small ks-hud__tone-muted">${formatPct(offer.efektifBps)}${escapeHtml(freight)} · ${offer.jarak} plots · ${escapeHtml(stockStr)}</div>
      </div>
      <button type="button" class="kp-btn kp-btn--sm ${isCurrent ? "kp-btn--primary" : ""}" data-usaha-action="select-supplier" data-id="${escapeHtml(businessId)}" data-bahan="${escapeHtml(bahan)}" data-pemasok-id="${escapeHtml(offer.id)}" ${isCurrent || busy ? "disabled" : ""}>${isCurrent ? USAHA_TEXT.selected : USAHA_TEXT.select}</button>
    </div>`;
}

function renderSuppliersPanelHtml(model: UsahaViewModel, armed: ArmedConfirm): string {
  const scan = model.bahanScan;
  const scanLabel = scan.scanning
    ? USAHA_TEXT.scanningProgress(scan.done, scan.total)
    : scan.loaded
      ? USAHA_TEXT.rescanSuppliers
      : USAHA_TEXT.scanSuppliers;

  const topBar = `
    <div class="ks-usaha-controls">
      <div class="ks-hud__row">
        <button type="button" id="ks-usaha-scan-btn" class="kp-btn kp-btn--sm kp-btn--primary" data-usaha-action="scan-suppliers" data-force="${scan.loaded ? "1" : "0"}" ${scan.scanning ? 'aria-busy="true" disabled' : ""}>${icon(scan.scanning ? "loading" : "refresh", { size: "sm" })}${escapeHtml(scanLabel)}</button>
        ${scan.loaded ? `<span class="ks-hud__small ks-hud__tone-muted">${scan.producers.length} prod · ${scan.buyers.length} buyer slots</span>` : ""}
      </div>
      ${!scan.loaded && !scan.scanning ? `<div class="ks-hud__small ks-hud__tone-muted">${USAHA_TEXT.suppliersHint}</div>` : ""}
      ${scan.error ? `<div class="kp-callout" data-tone="warn" role="alert">${icon("warning", { size: "sm" })}<span>${escapeHtml(scan.error)}</span></div>` : ""}
    </div>`;

  if (!scan.loaded && !scan.scanning) return topBar;
  if (scan.scanning && !scan.loaded) {
    return `${topBar}<div class="ks-hud__section"><div class="ks-hud__small ks-hud__tone-muted" role="status">${icon("loading", { size: "sm" })} ${escapeHtml(USAHA_TEXT.scanningProgress(scan.done, scan.total))}</div></div>`;
  }

  // Bagian A: My producers
  const bulkPlan = planBulkPriceUpdates(scan.producers, scan.bulkTargetBps);
  const bulkArmKey = `bulk-price:${scan.bulkTargetBps}:${bulkPlan.updates.length}`;
  const bulkArmed = armed.armedKey() === bulkArmKey;
  const bulkBusy = model.busyKey === "bulk-price";

  const producerHtml = scan.producers.length === 0
    ? `<div class="ks-hud__section"><div class="ks-hud__small ks-hud__tone-muted">${USAHA_TEXT.noProducers}</div></div>`
    : `<div class="ks-hud__section ks-hud__stack">
        <div class="ks-hud__row">
          <span class="ks-hud__label">${USAHA_TEXT.myProducers}</span>
          <span class="ks-hud__small ks-hud__tone-muted">${bulkPlan.skippedCooldown > 0 ? `${bulkPlan.skippedCooldown} on cooldown` : `${scan.producers.length} items`}</span>
        </div>
        <div class="ks-usaha-bulk-row">
          <select id="ks-usaha-bulk-bps" class="kp-select" aria-label="${USAHA_TEXT.bulkTargetLabel}" data-usaha-change="bulk-target">
            ${PRICE_BPS_OPTIONS.map((bps) => `<option value="${bps}" ${bps === scan.bulkTargetBps ? "selected" : ""}>${formatPct(bps)}</option>`).join("")}
          </select>
          <button type="button" class="kp-btn kp-btn--sm ${bulkPlan.updates.length > 0 ? "kp-btn--primary" : ""}" data-usaha-action="apply-bulk-price" ${bulkArmed ? 'data-armed="true"' : ""} ${bulkPlan.updates.length === 0 || bulkBusy ? "disabled" : ""} ${bulkBusy ? 'aria-busy="true"' : ""}>${escapeHtml(bulkBusy ? "Saving..." : bulkArmed ? USAHA_TEXT.confirmBulkPrice(bulkPlan.updates.length, Math.round(scan.bulkTargetBps / 100)) : USAHA_TEXT.applyReadyProducers(bulkPlan.updates.length))}</button>
        </div>
        <div class="ks-usaha-list">
          ${scan.producers.map((p) => {
            const pKey = `${p.businessId}:${p.bahan}`;
            const isBusy = model.busyKey === `price:${pKey}`;
            const onCd = Boolean(p.ubahHargaAt);
            return `
              <div class="ks-usaha-row">
                <div class="ks-hud__row">
                  <span class="ks-hud__strong ks-hud__ellipsis">${escapeHtml(p.businessName)} · ${escapeHtml(p.bahanName)}</span>
                  <span class="ks-usaha-tier">${formatPct(p.hargaBps)}</span>
                </div>
                <div class="ks-hud__small ks-hud__tone-muted">Stock ${formatMilliKoin(p.stokMilli, 0)}/${formatMilliKoin(p.maksMilli, 0)} · +${formatMilliKoin(p.produksiMilli, 1)}/d · ${p.pelanggan} subscribers</div>
                ${onCd
                  ? `<div class="ks-hud__small ks-hud__tone-warn">${icon("waiting", { size: "xs" })} ${USAHA_TEXT.cooldownActive} (${escapeHtml(formatWibTime(p.ubahHargaAt!))})</div>`
                  : `<div class="ks-usaha-price-row">
                      <select id="ks-usaha-price-${escapeHtml(p.businessId)}-${escapeHtml(p.bahan)}" class="kp-select" aria-label="Price for ${escapeHtml(p.businessName)} ${escapeHtml(p.bahanName)}">
                        ${PRICE_BPS_OPTIONS.map((bps) => `<option value="${bps}" ${bps === p.hargaBps ? "selected" : ""}>${formatPct(bps)}</option>`).join("")}
                      </select>
                      <button type="button" class="kp-btn kp-btn--sm" data-usaha-action="save-price" data-id="${escapeHtml(p.businessId)}" data-bahan="${escapeHtml(p.bahan)}" ${isBusy ? 'aria-busy="true" disabled' : ""}>${isBusy ? "Saving..." : USAHA_TEXT.save}</button>
                    </div>`}
              </div>`;
          }).join("")}
        </div>
      </div>`;

  // Bagian B: My buyers
  const ownSwitches = planOwnSupplierSwitches(scan.buyers);
  const ownArmKey = `use-own:${ownSwitches.length}`;
  const ownArmed = armed.armedKey() === ownArmKey;
  const ownBusy = model.busyKey === "use-own";

  const buyerHtml = scan.buyers.length === 0
    ? `<div class="ks-hud__section"><div class="ks-hud__small ks-hud__tone-muted">${USAHA_TEXT.noBuyers}</div></div>`
    : `<div class="ks-hud__section ks-hud__stack">
        <div class="ks-hud__row">
          <span class="ks-hud__label">${USAHA_TEXT.myBuyers}</span>
          <span class="ks-hud__small ks-hud__tone-muted">${ownSwitches.length} switchable</span>
        </div>
        ${ownSwitches.length > 0
          ? `<button type="button" class="kp-btn kp-btn--sm kp-btn--primary kp-btn--block" data-usaha-action="apply-own-suppliers" ${ownArmed ? 'data-armed="true"' : ""} ${ownBusy ? 'aria-busy="true" disabled' : ""}>${escapeHtml(ownBusy ? "Switching..." : ownArmed ? USAHA_TEXT.confirmUseOwn(ownSwitches.length) : USAHA_TEXT.useOwnSuppliers(ownSwitches.length))}</button>`
          : ""}
        <div class="ks-usaha-list">
          ${scan.buyers.map((item) => {
            const key = `${item.businessId}:${item.bahan}`;
            const expanded = model.expandedBuyerKey === key;
            const stock = formatStockDays(item.hari, item.hari !== null && item.hari < 0.1 ? 1 : 0);
            const curText = item.langganan
              ? `${item.langganan.plang}${item.langganan.isOwn ? ` (${USAHA_TEXT.ownTag})` : ""}${item.langganan.hargaBps ? ` · ${formatPct(item.langganan.hargaBps)}` : ""}`
              : USAHA_TEXT.autoCheapest;
            const supBusy = model.busyKey === `sup:${key}`;
            const restockBusy = model.busyKey === `restock:${item.businessId}`;
            return `
              <div class="ks-usaha-row">
                <div class="ks-hud__row">
                  <span class="ks-hud__strong ks-hud__ellipsis">${escapeHtml(item.businessName)} · ${escapeHtml(item.bahanName)}</span>
                  <span class="ks-hud__small ${stock.tone === "fail" ? "ks-hud__tone-danger" : stock.tone === "warn" ? "ks-hud__tone-warn" : "ks-hud__tone-ok"}">${escapeHtml(stock.text)}</span>
                </div>
                <div class="ks-hud__row">
                  <span class="ks-hud__small ks-hud__tone-muted ks-hud__ellipsis">${escapeHtml(curText)}</span>
                  <button type="button" class="kp-btn kp-btn--sm" data-usaha-action="toggle-buyer-detail" data-key="${escapeHtml(key)}" aria-expanded="${expanded}">${expanded ? USAHA_TEXT.closeSupplier : USAHA_TEXT.chooseSupplier}</button>
                </div>
                ${expanded ? `
                  <div class="ks-usaha-detail ks-hud__stack">
                    <div class="ks-usaha-actions">
                      <button type="button" class="kp-btn kp-btn--sm ${!item.langganan ? "kp-btn--primary" : ""}" data-usaha-action="select-supplier" data-id="${escapeHtml(item.businessId)}" data-bahan="${escapeHtml(item.bahan)}" data-pemasok-id="" ${!item.langganan || supBusy ? "disabled" : ""}>${USAHA_TEXT.autoCheapest}</button>
                      ${item.pilihanRestok.map((p) => {
                        const rArmKey = `restock:${item.businessId}:${p.hari}`;
                        const rArmed = armed.armedKey() === rArmKey;
                        const label = p.totalMilli <= 0
                          ? `${p.hari}d OK`
                          : rArmed
                            ? `Confirm ${p.hari}d (${formatMilliKoin(p.totalMilli, 0)})`
                            : `Restock ${p.hari}d (${formatMilliKoin(p.totalMilli, 0)})`;
                        return `<button type="button" class="kp-btn kp-btn--sm" data-usaha-action="restock-buyer" data-id="${escapeHtml(item.businessId)}" data-hari="${p.hari}" ${rArmed ? 'data-armed="true"' : ""} ${p.totalMilli <= 0 || restockBusy ? "disabled" : ""}>${escapeHtml(label)}</button>`;
                      }).join("")}
                    </div>
                    ${item.penawaran.length === 0
                      ? `<div class="ks-hud__small ks-hud__tone-muted">No local supplier offers right now.</div>`
                      : item.penawaran.map((offer) => renderOfferRow(offer, item.langganan?.id ?? null, item.businessId, item.bahan, supBusy)).join("")}
                  </div>` : ""}
              </div>`;
          }).join("")}
        </div>
      </div>`;

  return `${topBar}${producerHtml}${buyerHtml}`;
}

export function mountUsahaWorkspaceView(
  container: HTMLElement,
  life: Lifecycle,
  handlers: UsahaHandlers
): UsahaViewController {
  const armed = createArmedConfirm(handlers.now ?? (() => Date.now()));
  let latest: UsahaViewModel | null = null;
  let tabLife: Lifecycle | null = null;
  let mountedStructure = "";

  const headerAndTabsHtml = (m: UsahaViewModel): string => {
    const s = m.summary;
    const collectAllArmKey = `collect-all:${s?.bisaDipungutMilli ?? 0}`;
    const restockAllArmKey = `restock-all:${s?.isiBahanMilli ?? 0}`;
    const collectAllArmed = armed.armedKey() === collectAllArmKey;
    const restockAllArmed = armed.armedKey() === restockAllArmKey;
    const collectAllBusy = m.busyKey === "collect-all";
    const restockAllBusy = m.busyKey === "restock-all";

    const tabsHtml = USAHA_SUB_TABS.map((t) =>
      `<button type="button" role="tab" class="ks-hud__tab" id="ks-usaha-tab-${t}" data-usaha-action="select-tab" data-tab="${t}" aria-selected="${m.subTab === t}" tabindex="${m.subTab === t ? 0 : -1}">${USAHA_TEXT.tabs[t]}</button>`
    ).join("");

    return `
      <div class="ks-hud__stack" data-activity="usaha" id="ks-usaha-view">
        <div class="ks-hud__row">
          <h3 class="ks-hud__title ks-hud__inline">${icon("inventory", { size: "md" })}<span>${USAHA_TEXT.title}</span></h3>
          <div class="ks-hud__inline">
            <button type="button" id="ks-usaha-wide" class="kp-btn kp-btn--sm" data-usaha-action="toggle-wide" aria-pressed="${m.wide}">${m.wide ? USAHA_TEXT.compact : USAHA_TEXT.wide}</button>
            <button type="button" id="ks-usaha-refresh" class="kp-btn kp-btn--icon" data-usaha-action="refresh" aria-label="${USAHA_TEXT.refresh}" title="${USAHA_TEXT.refresh}" ${m.loading ? 'aria-busy="true" disabled' : ""}>${icon(m.loading ? "loading" : "refresh", { size: "sm" })}</button>
          </div>
        </div>
        ${s ? `
          <div class="ks-hud__stats">
            <div class="ks-hud__stat"><span class="ks-hud__stat-label">${USAHA_TEXT.statsOwned}</span><span class="ks-hud__stat-value">${s.totalCount}</span></div>
            <div class="ks-hud__stat"><span class="ks-hud__stat-label">${USAHA_TEXT.statsBelowMax}</span><span class="ks-hud__stat-value">${s.belowMaxCount}</span></div>
            <div class="ks-hud__stat"><span class="ks-hud__stat-label">${USAHA_TEXT.statsCash}</span><span class="ks-hud__stat-value" data-tone="coin">${escapeHtml(formatKoinCompact(s.kasMilli / 1000).replace(/ koin$/, ""))}</span></div>
          </div>` : ""}
        ${s?.sekaligus ? `
          <div class="ks-usaha-actions">
            <button type="button" id="ks-usaha-collect-all" class="kp-btn kp-btn--sm" data-usaha-action="collect-all" ${collectAllArmed ? 'data-armed="true"' : ""} ${s.bisaDipungutMilli <= 0 || collectAllBusy ? "disabled" : ""} ${collectAllBusy ? 'aria-busy="true"' : ""}>${escapeHtml(collectAllBusy ? "Collecting..." : collectAllArmed ? USAHA_TEXT.confirmCollectAll(formatMilliKoin(s.bisaDipungutMilli, 0)) : `${USAHA_TEXT.collectAll} · ${formatKoinCompact(s.bisaDipungutMilli / 1000)}`)}</button>
            <button type="button" id="ks-usaha-restock-all" class="kp-btn kp-btn--sm ${s.perluBahanCount > 0 ? "kp-btn--primary" : ""}" data-usaha-action="restock-all" ${restockAllArmed ? 'data-armed="true"' : ""} ${s.perluBahanCount <= 0 || restockAllBusy ? "disabled" : ""} ${restockAllBusy ? 'aria-busy="true"' : ""}>${escapeHtml(restockAllBusy ? "Restocking..." : restockAllArmed ? USAHA_TEXT.confirmRestockAll(formatMilliKoin(s.isiBahanMilli, 0)) : s.perluBahanCount <= 0 ? "Stock OK" : `${USAHA_TEXT.restockAll} · ${formatKoinCompact(s.isiBahanMilli / 1000)}`)}</button>
          </div>` : ""}
        <div id="ks-usaha-status" class="ks-hud__small" role="status" hidden></div>
        <div class="ks-hud__tabs" role="tablist" aria-label="Usaha sections">${tabsHtml}</div>
        <section id="ks-usaha-panel-businesses" role="tabpanel" aria-labelledby="ks-usaha-tab-businesses" class="ks-hud__stack" ${m.subTab !== "businesses" ? "hidden" : ""}>
          <div class="ks-usaha-controls">
            <div class="ks-usaha-search-row">
              <input id="ks-usaha-search" type="text" value="${escapeHtml(m.query)}" placeholder="${USAHA_TEXT.searchPlaceholder}" aria-label="${USAHA_TEXT.searchLabel}" />
              <select id="ks-usaha-sort" class="kp-select" aria-label="${USAHA_TEXT.sortLabel}">
                <option value="tahap_asc" ${m.sort === "tahap_asc" ? "selected" : ""}>Lowest Tahap</option>
                <option value="stock_asc" ${m.sort === "stock_asc" ? "selected" : ""}>Lowest stock</option>
                <option value="cash_desc" ${m.sort === "cash_desc" ? "selected" : ""}>Highest cash</option>
                <option value="name_asc" ${m.sort === "name_asc" ? "selected" : ""}>Name</option>
              </select>
            </div>
            <div id="ks-usaha-filters" class="kp-seg kp-seg--buttons" role="group" aria-label="Filter Usaha"></div>
          </div>
          <div id="ks-usaha-list" class="ks-usaha-list"></div>
        </section>
        <section id="ks-usaha-panel-expand" role="tabpanel" aria-labelledby="ks-usaha-tab-expand" class="ks-hud__stack" ${m.subTab !== "expand" ? "hidden" : ""}></section>
        <section id="ks-usaha-panel-suppliers" role="tabpanel" aria-labelledby="ks-usaha-tab-suppliers" class="ks-hud__stack" ${m.subTab !== "suppliers" ? "hidden" : ""}></section>
      </div>`;
  };

  const renderStateShell = (m: UsahaViewModel): boolean => {
    if (m.loading && !m.summary) {
      mountedStructure = "loading";
      container.innerHTML = `<div class="ks-hud__stack" data-activity="usaha"><div class="ks-hud__row"><h3 class="ks-hud__title ks-hud__inline">${icon("inventory", { size: "md" })}<span>${USAHA_TEXT.title}</span></h3></div><div class="ks-hud__section"><div class="ks-hud__small ks-hud__tone-muted" role="status">${icon("loading", { size: "sm" })} ${USAHA_TEXT.loading}</div></div></div>`;
      return true;
    }
    if (m.signedOut && !m.summary) {
      mountedStructure = "signedout";
      container.innerHTML = `<div class="ks-hud__stack" data-activity="usaha"><div class="ks-hud__row"><h3 class="ks-hud__title ks-hud__inline">${icon("inventory", { size: "md" })}<span>${USAHA_TEXT.title}</span></h3></div><div class="kp-callout" data-tone="warn" role="alert">${icon("warning", { size: "sm" })}<span>${escapeHtml(MESSAGE.signedOut)}</span></div><button type="button" class="kp-btn kp-btn--sm" data-usaha-action="refresh">${icon("refresh", { size: "sm" })}Refresh</button></div>`;
      return true;
    }
    if (m.error && !m.summary) {
      mountedStructure = "error";
      container.innerHTML = `<div class="ks-hud__stack" data-activity="usaha"><div class="ks-hud__row"><h3 class="ks-hud__title ks-hud__inline">${icon("inventory", { size: "md" })}<span>${USAHA_TEXT.title}</span></h3></div><div class="kp-callout" data-tone="warn" role="alert">${icon("warning", { size: "sm" })}<span>${escapeHtml(m.error)}</span></div><button type="button" class="kp-btn kp-btn--sm" data-usaha-action="refresh">${icon("refresh", { size: "sm" })}Refresh</button></div>`;
      return true;
    }
    return false;
  };

  const bindSubTabs = (): void => {
    tabLife?.dispose();
    tabLife = life.child();
    tabLife.add(
      bindTabKeyboard({
        ids: USAHA_SUB_TABS,
        tab: (id) => container.querySelector<HTMLElement>(`#ks-usaha-tab-${id}`) as never,
        panelId: (id) => `ks-usaha-panel-${id}`,
        select: (id) => handlers.onSelectSubTab(id)
      })
    );
  };

  const render = (m: UsahaViewModel): void => {
    latest = m;
    if (renderStateShell(m)) return;

    const structureKey = `ready:${m.summary?.sekaligus ? "plus" : "std"}`;
    const activeEl = typeof document !== "undefined" ? document.activeElement : null;
    const searchWasFocused = Boolean(activeEl && (activeEl as HTMLElement).id === "ks-usaha-search");

    if (mountedStructure !== structureKey || !container.querySelector("#ks-usaha-view")) {
      mountedStructure = structureKey;
      container.innerHTML = headerAndTabsHtml(m);
      bindSubTabs();
    } else {
      // Perbarui bagian header dinamis tanpa membangun ulang #ks-usaha-search
      const wideBtn = container.querySelector<HTMLElement>("#ks-usaha-wide");
      if (wideBtn) {
        wideBtn.setAttribute("aria-pressed", String(m.wide));
        wideBtn.textContent = m.wide ? USAHA_TEXT.compact : USAHA_TEXT.wide;
      }
      const refreshBtn = container.querySelector<HTMLElement>("#ks-usaha-refresh");
      if (refreshBtn) {
        if (m.loading) {
          refreshBtn.setAttribute("aria-busy", "true");
          refreshBtn.setAttribute("disabled", "true");
        } else {
          refreshBtn.removeAttribute("aria-busy");
          refreshBtn.removeAttribute("disabled");
        }
      }
      const s = m.summary;
      if (s) {
        const vals = container.querySelectorAll?.(".ks-hud__stat-value");
        if (vals && vals.length >= 3) {
          vals[0]!.textContent = String(s.totalCount);
          vals[1]!.textContent = String(s.belowMaxCount);
          vals[2]!.textContent = formatKoinCompact(s.kasMilli / 1000).replace(/ koin$/, "");
        }
      }
      applyTabSelection(USAHA_SUB_TABS, m.subTab, (id) => container.querySelector<HTMLElement>(`#ks-usaha-tab-${id}`) as never);
      for (const t of USAHA_SUB_TABS) {
        const panel = container.querySelector<HTMLElement>(`#ks-usaha-panel-${t}`);
        if (panel) panel.hidden = t !== m.subTab;
      }
      const searchEl = container.querySelector<HTMLInputElement>("#ks-usaha-search");
      if (searchEl && !searchWasFocused && searchEl.value !== m.query) searchEl.value = m.query;
      const sortEl = container.querySelector<HTMLSelectElement>("#ks-usaha-sort");
      if (sortEl && sortEl.value !== m.sort) sortEl.value = m.sort;
    }

    const statusEl = container.querySelector<HTMLElement>("#ks-usaha-status");
    if (statusEl) {
      if (m.actionStatus?.text) {
        statusEl.hidden = false;
        setToneText(statusEl, m.actionStatus.text, m.actionStatus.tone);
      } else if (m.error) {
        statusEl.hidden = false;
        setToneText(statusEl, m.error, "warn");
      } else {
        statusEl.hidden = true;
        setToneText(statusEl, "");
      }
    }

    if (m.subTab === "businesses") {
      const filtersEl = container.querySelector<HTMLElement>("#ks-usaha-filters");
      if (filtersEl) {
        const belowCount = m.summary?.belowMaxCount ?? 0;
        const stockCount = m.summary?.needsStockCount ?? 0;
        filtersEl.innerHTML = [
          ["all", USAHA_TEXT.filterAll],
          ["below_max", USAHA_TEXT.filterBelowMax(belowCount)],
          ["needs_stock", USAHA_TEXT.filterNeedsStock(stockCount)]
        ].map(([mode, label]) =>
          `<button type="button" data-usaha-action="filter" data-filter="${mode}" aria-pressed="${m.filter === mode}">${escapeHtml(label)}</button>`
        ).join("");
      }
      const listEl = container.querySelector<HTMLElement>("#ks-usaha-list");
      const nowMs = handlers.now ? handlers.now() : Date.now();
      if (listEl) listEl.innerHTML = renderBusinessesListHtml(m, armed, nowMs);
    } else if (m.subTab === "expand") {
      const expandEl = container.querySelector<HTMLElement>("#ks-usaha-panel-expand");
      if (expandEl) expandEl.innerHTML = renderExpandPanelHtml(m);
    } else {
      const supEl = container.querySelector<HTMLElement>("#ks-usaha-panel-suppliers");
      if (supEl) supEl.innerHTML = renderSuppliersPanelHtml(m, armed);
    }
  };

  const onClick = (e: Event): void => {
    const target = e.target as Element | null;
    const btn = target?.closest?.<HTMLElement>("[data-usaha-action]");
    if (!btn || !container.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    const action = btn.dataset.usahaAction ?? "";
    const m = latest;
    if (!m) return;

    if (action === "refresh") return handlers.onRefresh();
    if (action === "toggle-wide") return handlers.onToggleWide();
    if (action === "select-tab") {
      const tab = btn.dataset.tab as UsahaSubTab;
      if (USAHA_SUB_TABS.includes(tab)) handlers.onSelectSubTab(tab);
      return;
    }
    if (action === "switch-expand") return handlers.onSelectSubTab("expand");
    if (action === "reset-filter") {
      handlers.onQueryChange("");
      handlers.onFilterChange("all");
      return;
    }
    if (action === "filter") {
      const f = btn.dataset.filter as BusinessFilterMode;
      if (f === "all" || f === "below_max" || f === "needs_stock") handlers.onFilterChange(f);
      return;
    }
    if (action === "go-location") {
      const b = m.businesses.find((x) => x.id === btn.dataset.id);
      if (b) handlers.onGoToLocation(b);
      return;
    }
    if (action === "toggle-upgrade" && btn.dataset.id) {
      armed.disarm();
      handlers.onToggleUpgrade(btn.dataset.id);
      return;
    }
    if (action === "confirm-upgrade" && btn.dataset.id && btn.dataset.catalogId) {
      const b = m.businesses.find((x) => x.id === btn.dataset.id);
      if (!b) return;
      const res = armed.press(`upgrade:${b.id}:${btn.dataset.catalogId}`);
      if (res === "confirmed") handlers.onConfirmUpgrade(b, btn.dataset.catalogId);
      else if (res === "armed") render(m);
      return;
    }
    if (action === "confirm-speedup" && btn.dataset.id && btn.dataset.buildingId) {
      const b = m.businesses.find((x) => x.id === btn.dataset.id);
      if (!b) return;
      const res = armed.press(`speedup:${b.id}:${btn.dataset.buildingId}`);
      if (res === "confirmed") handlers.onConfirmSpeedUp(b, btn.dataset.buildingId);
      else if (res === "armed") render(m);
      return;
    }
    if (action === "prepare-collect" && btn.dataset.id) {
      armed.disarm();
      handlers.onPrepareCollect(btn.dataset.id);
      return;
    }
    if (action === "confirm-collect" && btn.dataset.id) {
      const amt = Number(btn.dataset.amount || "0");
      if (!(amt > 0)) return;
      const res = armed.press(`collect:${btn.dataset.id}:${amt}`);
      if (res === "confirmed") handlers.onConfirmCollect(btn.dataset.id, amt);
      else if (res === "armed") render(m);
      return;
    }
    if (action === "collect-all") {
      const amt = m.summary?.bisaDipungutMilli ?? 0;
      if (amt <= 0) return;
      const res = armed.press(`collect-all:${amt}`);
      if (res === "confirmed") handlers.onCollectAll();
      else if (res === "armed") render(m);
      return;
    }
    if (action === "restock-all") {
      const amt = m.summary?.isiBahanMilli ?? 0;
      const res = armed.press(`restock-all:${amt}`);
      if (res === "confirmed") handlers.onRestockAll();
      else if (res === "armed") render(m);
      return;
    }
    if (action === "toggle-show-all-types") return handlers.onToggleShowAllTypes();
    if (action === "expand-group") {
      const g = btn.dataset.group as "all" | BusinessGroup;
      if (g === "all" || g === "jasa" || g === "bahan") handlers.onExpandGroupChange(g);
      return;
    }
    if (action === "find-plot" && btn.dataset.catalogId) return handlers.onFindEmptyPlot(btn.dataset.catalogId);
    if (action === "scan-suppliers") return handlers.onScanSuppliers(btn.dataset.force === "1");
    if (action === "apply-bulk-price") {
      const plan = planBulkPriceUpdates(m.bahanScan.producers, m.bahanScan.bulkTargetBps);
      if (plan.updates.length === 0) return;
      const res = armed.press(`bulk-price:${m.bahanScan.bulkTargetBps}:${plan.updates.length}`);
      if (res === "confirmed") handlers.onApplyBulkPrice();
      else if (res === "armed") render(m);
      return;
    }
    if (action === "save-price" && btn.dataset.id && btn.dataset.bahan) {
      const sel = container.querySelector<HTMLSelectElement>(
        `#ks-usaha-price-${btn.dataset.id}-${btn.dataset.bahan}`
      );
      const bps = Number(sel?.value || "10000");
      handlers.onSaveProducerPrice(btn.dataset.id, btn.dataset.bahan, bps);
      return;
    }
    if (action === "apply-own-suppliers") {
      const switches = planOwnSupplierSwitches(m.bahanScan.buyers);
      if (switches.length === 0) return;
      const res = armed.press(`use-own:${switches.length}`);
      if (res === "confirmed") handlers.onApplyAllOwnSuppliers();
      else if (res === "armed") render(m);
      return;
    }
    if (action === "toggle-buyer-detail" && btn.dataset.key) {
      armed.disarm();
      handlers.onToggleBuyerDetail(btn.dataset.key);
      return;
    }
    if (action === "select-supplier" && btn.dataset.id && btn.dataset.bahan) {
      const pid = btn.dataset.pemasokId ? btn.dataset.pemasokId : null;
      handlers.onSelectSupplier(btn.dataset.id, btn.dataset.bahan, pid);
      return;
    }
    if (action === "restock-buyer" && btn.dataset.id) {
      const hari = Number(btn.dataset.hari || "3");
      const res = armed.press(`restock:${btn.dataset.id}:${hari}`);
      if (res === "confirmed") handlers.onRestockBuyer(btn.dataset.id, hari);
      else if (res === "armed") render(m);
    }
  };

  const onInput = (e: Event): void => {
    const target = e.target as HTMLInputElement | null;
    if (target?.id === "ks-usaha-search") handlers.onQueryChange(target.value);
  };

  const onChange = (e: Event): void => {
    const target = e.target as HTMLSelectElement | null;
    if (!target) return;
    if (target.id === "ks-usaha-sort") {
      const s = target.value as BusinessSortMode;
      if (s === "tahap_asc" || s === "stock_asc" || s === "cash_desc" || s === "name_asc") {
        handlers.onSortChange(s);
      }
      return;
    }
    if (target.id === "ks-usaha-bulk-bps") {
      armed.disarm();
      handlers.onBulkTargetChange(Number(target.value || "8000"));
    }
  };

  container.addEventListener("click", onClick);
  container.addEventListener("input", onInput);
  container.addEventListener("change", onChange);
  life.add(() => {
    tabLife?.dispose();
    container.removeEventListener("click", onClick);
    container.removeEventListener("input", onInput);
    container.removeEventListener("change", onChange);
  });

  return { render };
}
