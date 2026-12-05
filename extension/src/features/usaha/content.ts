// Fitur Workspace Usaha: manajemen 30+ usaha (tahap < 4, Go to location, Upgrade, Expand,
// dan Suppliers #359). Tanpa polling latar; data dimuat saat panel dibuka atau pengguna klik Refresh.
import type { Tone } from "../../shared/hud-shell.ts";
import { isKampungMapPath, watchGameContext } from "../../shared/game-context.ts";
import { startFeature } from "../../shared/lifecycle.ts";
import { formatMilliKoin } from "../../shared/format.ts";
import { workspaceHost, type WorkspaceHost } from "../../shared/workspace/host.ts";
import {
  collectAllBusinesses,
  extractErrorMessage,
  fetchSingleBusinessDetail,
  loadUsahaOverview,
  restockAllBusinesses,
  restockBusiness,
  scanBahanInBatches,
  selectSupplier,
  setProducerPrice,
  speedupBuilding,
  upgradeBusiness,
  withdrawBusiness,
  type ApiResult,
  type UsahaApiDeps
} from "./actions.ts";
import {
  buildManagedBusinesses,
  parseBahanBusiness,
  planBulkPriceUpdates,
  planOwnSupplierSwitches,
  resolveActiveConstruction,
  type BusinessFilterMode,
  type BusinessSortMode,
  type BuyerIngredientItem,
  type ManagedBusiness,
  type ProducerGudangItem,
  type SingleBusinessDetail
} from "./engine.ts";
import { mountUsahaWorkspaceView, type UsahaSubTab, type UsahaViewController, type UsahaViewModel } from "./hud.ts";
import { getBusinessMeta, type BusinessGroup } from "./catalog.ts";

export const USAHA_WIDE_STORAGE_KEY = "ks_usaha_wide";

export interface UsahaStartOptions {
  host?: WorkspaceHost;
  fetchFn?: typeof fetch;
  now?: () => number;
}

function readWidePref(): boolean {
  try { return localStorage.getItem(USAHA_WIDE_STORAGE_KEY) === "1"; } catch { return false; }
}

function writeWidePref(wide: boolean): void {
  try { localStorage.setItem(USAHA_WIDE_STORAGE_KEY, wide ? "1" : "0"); } catch { /* storage diblokir */ }
}

function makeRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function readJson(res: Response): Promise<unknown> {
  try { return (await res.json()) as unknown; } catch { return null; }
}

export function start(options: UsahaStartOptions = {}): () => void {
  if (typeof document === "undefined" || typeof location === "undefined") return () => {};
  const host = options.host ?? workspaceHost;
  const fetchFn = options.fetchFn ?? fetch;

  return startFeature((life) => {
    const model: UsahaViewModel = {
      loading: false,
      signedOut: false,
      error: null,
      busyKey: null,
      actionStatus: null,
      summary: null,
      businesses: [],
      houseCatalog: [],
      businessCatalog: [],
      skillTracks: [],
      wide: readWidePref(),
      subTab: "businesses",
      filter: "all",
      query: "",
      sort: "tahap_asc",
      showAllTypes: false,
      expandGroup: "all",
      expandedUpgradeId: null,
      collectReady: null,
      bahanScan: {
        scanning: false,
        done: 0,
        total: 0,
        loaded: false,
        error: null,
        producers: [],
        buyers: [],
        bulkTargetBps: 8000
      },
      expandedBuyerKey: null
    };

    const views = new Set<UsahaViewController>();
    const paint = (): void => {
      for (const v of views) {
        try { v.render(model); } catch { /* tampilan rusak tidak menghentikan fitur */ }
      }
    };

    const setStatus = (text: string, tone?: Tone): void => {
      model.actionStatus = text ? { text, tone } : null;
    };

    const deps: UsahaApiDeps = {
      async get(path): Promise<ApiResult> {
        const res = await fetchFn(path, { credentials: "same-origin", cache: "no-store" });
        return { ok: res.ok, status: res.status, data: await readJson(res) };
      },
      async post(path, body): Promise<ApiResult> {
        const res = await fetchFn(path, {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        });
        return { ok: res.ok, status: res.status, data: await readJson(res) };
      },
      makeRequestId,
      sleep: (ms) => new Promise((r) => life.timeout(r, ms)),
      isDisposed: () => life.disposed
    };

    const detailByBizId = new Map<string, SingleBusinessDetail>();
    const checkedThisLoad = new Set<string>();

    const applyDetailToModel = (id: string, detail: SingleBusinessDetail | null): void => {
      if (!detail) return;
      detailByBizId.set(id, detail);
      if (detail.speedup && model.summary) {
        model.summary = { ...model.summary, speedup: detail.speedup };
      }
      if (detail.id && detail.id !== id) return;
      model.businesses = model.businesses.map((row) =>
        row.id !== id
          ? row
          : {
              ...row,
              catalogId: detail.catalogId ?? row.catalogId,
              visual: detail.visual ?? row.visual,
              upgrading: detail.upgrading,
              buildingId: detail.buildingId ?? row.buildingId,
              openAt: detail.openAt ?? row.openAt
            }
      );
    };

    let inflightLoad: Promise<void> | null = null;
    const refreshOverview = async (): Promise<void> => {
      if (inflightLoad) return inflightLoad;
      model.loading = true;
      model.error = null;
      paint();
      inflightLoad = (async () => {
        const res = await loadUsahaOverview(deps);
        if (life.disposed) return;
        model.loading = false;
        if (res.signedOut) {
          model.signedOut = true;
          paint();
          return;
        }
        model.signedOut = false;
        if (!res.ok) {
          model.error = res.error ?? "Couldn't load Usaha. Try again.";
          paint();
          return;
        }
        const parsed = buildManagedBusinesses(res.semua, res.me);
        if (!parsed) {
          model.error = "Invalid Usaha payload.";
          paint();
          return;
        }
        checkedThisLoad.clear();
        const activeBizId =
          typeof (res.me as { business?: { id?: unknown } } | null)?.business?.id === "string"
            ? ((res.me as { business?: { id?: string } }).business?.id ?? null)
            : null;
        model.businesses = parsed.businesses.map((row) => {
          if (activeBizId === row.id && !row.upgrading) {
            detailByBizId.delete(row.id);
          }
          const cached = detailByBizId.get(row.id);
          if (row.upgrading || !cached) {
            if (row.upgrading) {
              detailByBizId.set(row.id, {
                id: row.id,
                catalogId: row.catalogId,
                visual: row.visual,
                upgrading: row.upgrading,
                buildingId: row.buildingId ?? null,
                openAt: row.openAt ?? null,
                withdrawableMilli: 0,
                speedup: parsed.summary.speedup ?? null
              });
            }
            return row;
          }
          // Jangan hapus cache upgrading lokal jika /api/game/me mengembalikan me.business lain.
          return {
            ...row,
            upgrading: cached.upgrading,
            buildingId: cached.buildingId ?? row.buildingId,
            openAt: cached.openAt ?? row.openAt
          };
        });
        model.summary = parsed.summary;
        model.houseCatalog = parsed.houseCatalog;
        model.businessCatalog = parsed.businessCatalog;
        model.skillTracks = parsed.skillTracks;
        paint();
      })().catch(() => {
        if (life.disposed) return;
        model.loading = false;
        model.error = "Couldn't reach KampungSebelah. Try again.";
        paint();
      }).finally(() => {
        inflightLoad = null;
      });
      return inflightLoad;
    };

    const runBahanScan = async (force: boolean): Promise<void> => {
      if (model.bahanScan.scanning) return;
      if (model.bahanScan.loaded && !force) return;
      if (model.businesses.length === 0) await refreshOverview();
      if (life.disposed || model.businesses.length === 0) {
        model.bahanScan.loaded = true;
        paint();
        return;
      }

      const ids = model.businesses.map((b) => b.id);
      const myIds = new Set(ids);
      const nameById = new Map(model.businesses.map((b) => [b.id, b.plang]));

      model.bahanScan.scanning = true;
      model.bahanScan.done = 0;
      model.bahanScan.total = ids.length;
      model.bahanScan.error = null;
      paint();

      try {
        const rawMap = await scanBahanInBatches(ids, deps, {
          concurrency: 3,
          pauseMs: 120,
          onProgress: (done, total) => {
            if (life.disposed) return;
            model.bahanScan.done = done;
            model.bahanScan.total = total;
            paint();
          }
        });
        if (life.disposed) return;

        const producers: ProducerGudangItem[] = [];
        const buyers: BuyerIngredientItem[] = [];
        let authFail = false;
        let failedCount = 0;

        for (const [id, res] of rawMap) {
          if (res.status === 401 || res.status === 403) {
            authFail = true;
            break;
          }
          if (!res.ok) {
            failedCount++;
            continue;
          }
          const parsed = parseBahanBusiness(id, nameById.get(id) ?? id, res.data, myIds);
          producers.push(...parsed.producers);
          buyers.push(...parsed.buyerIngredients);
        }

        if (authFail) {
          model.signedOut = true;
          model.bahanScan.scanning = false;
          paint();
          return;
        }
        model.bahanScan.producers = producers;
        model.bahanScan.buyers = buyers;
        model.bahanScan.loaded = true;
        model.bahanScan.error = failedCount > 0 ? `${failedCount} Usaha failed to load.` : null;
      } catch {
        model.bahanScan.error = "Couldn't scan Bahan baku. Try again.";
      } finally {
        model.bahanScan.scanning = false;
        if (!life.disposed) paint();
      }
    };

    const dispatchMapNav = (detail: Record<string, unknown>): void => {
      window.dispatchEvent(new CustomEvent("ks_usaha_nav_request", { detail }));
    };

    life.listen<CustomEvent<unknown>>(window, "ks_usaha_nav_result", (ev) => {
      const d = ev.detail as { ok?: unknown; plotId?: unknown; message?: unknown } | null;
      if (!d || typeof d !== "object") return;
      if (d.ok === true && typeof d.plotId === "string" && d.plotId) {
        setStatus(`Selected Kavling ${d.plotId} on the map.`, "ok");
        paint();
        return;
      }
      if (d.ok === false && typeof d.message === "string" && d.message) {
        setStatus(d.message, "warn");
        paint();
      }
    });

    const handle = host.register({
      id: "usaha",
      label: "Usaha",
      icon: "inventory",
      area: "Kampung pages",
      followsContext: false,
      mount(container, mountLife) {
        host.setPanelWide(model.wide);
        const view = mountUsahaWorkspaceView(container, mountLife, {
          now: options.now,
          onRefresh: () => {
            setStatus("");
            detailByBizId.clear();
            void refreshOverview().then(() => {
              if (model.subTab === "suppliers" && model.bahanScan.loaded) return runBahanScan(true);
            });
          },
          onToggleWide: () => {
            model.wide = !model.wide;
            writeWidePref(model.wide);
            host.setPanelWide(model.wide);
            paint();
          },
          onSelectSubTab: (tab: UsahaSubTab) => {
            model.subTab = tab;
            paint();
            if (tab === "suppliers" && !model.bahanScan.loaded && !model.bahanScan.scanning) {
              void runBahanScan(false);
            }
          },
          onFilterChange: (f: BusinessFilterMode) => {
            model.filter = f;
            paint();
          },
          onQueryChange: (q: string) => {
            model.query = q;
            paint();
          },
          onSortChange: (s: BusinessSortMode) => {
            model.sort = s;
            paint();
          },
          onGoToLocation: (b: ManagedBusiness) => {
            if (b.x === null || b.y === null) return;
            setStatus(`Moving map to ${b.plang}.`, "ok");
            paint();
            dispatchMapNav({ id: makeRequestId(), kind: "location", plotId: b.plotId, x: b.x, y: b.y });
          },
          onToggleUpgrade: (id: string) => {
            model.collectReady = null;
            if (model.expandedUpgradeId === id) {
              model.expandedUpgradeId = null;
              paint();
              return;
            }
            const current = model.businesses.find((x) => x.id === id);
            const nowMs = options.now ? options.now() : Date.now();
            if (!current || resolveActiveConstruction(current, nowMs) || checkedThisLoad.has(id)) {
              model.expandedUpgradeId = id;
              paint();
              return;
            }
            void (async () => {
              model.busyKey = `upgrade-check:${id}`;
              paint();
              const res = await fetchSingleBusinessDetail(id, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (res.signedOut) { model.signedOut = true; paint(); return; }
              if (res.ok && res.detail) {
                checkedThisLoad.add(id);
                applyDetailToModel(id, res.detail);
              }
              model.expandedUpgradeId = id;
              paint();
            })();
          },
          onConfirmUpgrade: (b: ManagedBusiness, nextCatalogId: string) => {
            void (async () => {
              model.busyKey = `upgrade:${b.id}`;
              paint();
              const res = await upgradeBusiness(b.id, nextCatalogId, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (res.signedOut) { model.signedOut = true; paint(); return; }
              if (!res.ok) { setStatus(res.error ?? "Upgrade failed.", "fail"); paint(); return; }
              const detailRes = await fetchSingleBusinessDetail(b.id, deps);
              if (life.disposed) return;
              if (detailRes.ok && detailRes.detail) applyDetailToModel(b.id, detailRes.detail);
              model.expandedUpgradeId = null;
              setStatus(`Started upgrade for ${b.plang}.`, "ok");
              await refreshOverview();
            })();
          },
          onConfirmSpeedUp: (b: ManagedBusiness, buildingId: string) => {
            void (async () => {
              model.busyKey = `speedup:${b.id}`;
              paint();
              const res = await speedupBuilding(buildingId, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (res.signedOut) { model.signedOut = true; paint(); return; }
              if (!res.ok) { setStatus(res.error ?? "Speed up failed.", "fail"); paint(); return; }
              detailByBizId.delete(b.id);
              const detailRes = await fetchSingleBusinessDetail(b.id, deps);
              if (life.disposed) return;
              if (detailRes.ok && detailRes.detail) applyDetailToModel(b.id, detailRes.detail);
              model.expandedUpgradeId = null;
              setStatus(`Percepat done for ${b.plang}.`, "ok");
              await refreshOverview();
            })();
          },
          onPrepareCollect: (id: string) => {
            void (async () => {
              model.expandedUpgradeId = null;
              model.busyKey = `collect:${id}`;
              paint();
              const res = await fetchSingleBusinessDetail(id, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (res.signedOut) { model.signedOut = true; paint(); return; }
              if (!res.ok) { setStatus(res.error ?? "Couldn't check cash.", "fail"); paint(); return; }
              applyDetailToModel(id, res.detail);
              const withdrawableMilli = res.detail?.withdrawableMilli ?? 0;
              if (withdrawableMilli <= 0) {
                model.collectReady = null;
                setStatus("Nothing withdrawable yet.", "warn");
                paint();
                return;
              }
              model.collectReady = { id, withdrawableMilli };
              paint();
            })();
          },
          onConfirmCollect: (id: string, amountMilli: number) => {
            void (async () => {
              model.busyKey = `collect:${id}`;
              paint();
              const res = await withdrawBusiness(id, amountMilli, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (res.signedOut) { model.signedOut = true; paint(); return; }
              if (!res.ok) { setStatus(res.error ?? "Collect failed.", "fail"); paint(); return; }
              model.collectReady = null;
              setStatus(`Collected ${formatMilliKoin(amountMilli, 1)}.`, "ok");
              await refreshOverview();
            })();
          },
          onCollectAll: () => {
            void (async () => {
              model.busyKey = "collect-all";
              paint();
              const res = await collectAllBusinesses(deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (res.signedOut) { model.signedOut = true; paint(); return; }
              if (!res.ok) { setStatus(res.error ?? "Collect all failed.", "fail"); paint(); return; }
              const d = res.data as { totalMilli?: number; jumlah?: number } | null;
              setStatus(
                typeof d?.totalMilli === "number"
                  ? `Collected ${formatMilliKoin(d.totalMilli, 1)} from ${d.jumlah ?? 0} Usaha.`
                  : "Collected all cash.",
                "ok"
              );
              await refreshOverview();
            })();
          },
          onRestockAll: () => {
            void (async () => {
              model.busyKey = "restock-all";
              paint();
              const res = await restockAllBusinesses(deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (res.signedOut) { model.signedOut = true; paint(); return; }
              if (!res.ok) { setStatus(res.error ?? "Restock all failed.", "fail"); paint(); return; }
              const d = res.data as { totalMilli?: number; jumlah?: number } | null;
              setStatus(
                typeof d?.jumlah === "number"
                  ? `Restocked ${d.jumlah} Usaha (${formatMilliKoin(d.totalMilli ?? 0, 1)}).`
                  : "Restock complete.",
                "ok"
              );
              await refreshOverview();
              if (model.bahanScan.loaded) await runBahanScan(true);
            })();
          },
          onToggleShowAllTypes: () => {
            model.showAllTypes = !model.showAllTypes;
            paint();
          },
          onExpandGroupChange: (g: "all" | BusinessGroup) => {
            model.expandGroup = g;
            paint();
          },
          onFindEmptyPlot: (catalogId: string) => {
            const meta = getBusinessMeta(catalogId);
            setStatus("Locating empty Kavling on the map...", "ok");
            paint();
            dispatchMapNav({
              id: makeRequestId(),
              kind: "pick_business",
              catalogId,
              footprint: meta?.footprint,
              zone: meta?.zone
            });
          },
          onScanSuppliers: (force: boolean) => {
            void runBahanScan(force);
          },
          onBulkTargetChange: (bps: number) => {
            model.bahanScan.bulkTargetBps = bps;
            paint();
          },
          onApplyBulkPrice: () => {
            void (async () => {
              const plan = planBulkPriceUpdates(model.bahanScan.producers, model.bahanScan.bulkTargetBps);
              if (plan.updates.length === 0) return;
              model.busyKey = "bulk-price";
              paint();
              let okCount = 0;
              let firstErr: string | null = null;
              for (const u of plan.updates) {
                if (life.disposed) return;
                const r = await setProducerPrice(u.businessId, u.bahan, u.targetBps, deps);
                if (r.signedOut) { model.signedOut = true; model.busyKey = null; paint(); return; }
                if (r.ok) okCount++;
                else if (!firstErr) firstErr = r.error ?? extractErrorMessage(null, "Failed.");
              }
              model.busyKey = null;
              setStatus(
                firstErr
                  ? `Updated ${okCount}/${plan.updates.length} prices. First error: ${firstErr}`
                  : `Updated ${okCount} producer prices to ${Math.round(model.bahanScan.bulkTargetBps / 100)}%.`,
                firstErr ? "warn" : "ok"
              );
              await runBahanScan(true);
            })();
          },
          onSaveProducerPrice: (businessId: string, bahan: string, bps: number) => {
            void (async () => {
              model.busyKey = `price:${businessId}:${bahan}`;
              paint();
              const r = await setProducerPrice(businessId, bahan, bps, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (r.signedOut) { model.signedOut = true; paint(); return; }
              if (!r.ok) { setStatus(r.error ?? "Couldn't save price.", "fail"); paint(); return; }
              setStatus(`Saved price ${Math.round(bps / 100)}%.`, "ok");
              await runBahanScan(true);
            })();
          },
          onApplyAllOwnSuppliers: () => {
            void (async () => {
              const switches = planOwnSupplierSwitches(model.bahanScan.buyers);
              if (switches.length === 0) return;
              model.busyKey = "use-own";
              paint();
              let okCount = 0;
              let firstErr: string | null = null;
              for (const sw of switches) {
                if (life.disposed) return;
                const r = await selectSupplier(sw.businessId, sw.bahan, sw.pemasokId, deps);
                if (r.signedOut) { model.signedOut = true; model.busyKey = null; paint(); return; }
                if (r.ok) okCount++;
                else if (!firstErr) firstErr = r.error ?? "Failed.";
              }
              model.busyKey = null;
              setStatus(
                firstErr
                  ? `Switched ${okCount}/${switches.length} slots. First error: ${firstErr}`
                  : `Switched ${okCount} Bahan baku slots to your own suppliers.`,
                firstErr ? "warn" : "ok"
              );
              await runBahanScan(true);
            })();
          },
          onToggleBuyerDetail: (key: string) => {
            model.expandedBuyerKey = model.expandedBuyerKey === key ? null : key;
            paint();
          },
          onSelectSupplier: (businessId: string, bahan: string, pemasokId: string | null) => {
            void (async () => {
              model.busyKey = `sup:${businessId}:${bahan}`;
              paint();
              const r = await selectSupplier(businessId, bahan, pemasokId, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (r.signedOut) { model.signedOut = true; paint(); return; }
              if (!r.ok) { setStatus(r.error ?? "Couldn't change supplier.", "fail"); paint(); return; }
              setStatus(pemasokId ? "Updated Pemasok subscription." : "Switched to Auto cheapest.", "ok");
              await runBahanScan(true);
            })();
          },
          onRestockBuyer: (businessId: string, hari: number) => {
            void (async () => {
              model.busyKey = `restock:${businessId}`;
              paint();
              const r = await restockBusiness(businessId, hari, deps);
              if (life.disposed) return;
              model.busyKey = null;
              if (r.signedOut) { model.signedOut = true; paint(); return; }
              if (!r.ok) { setStatus(r.error ?? "Restock failed.", "fail"); paint(); return; }
              setStatus(`Restocked Bahan baku for ${hari} days.`, "ok");
              await Promise.all([refreshOverview(), runBahanScan(true)]);
            })();
          }
        });
        views.add(view);
        mountLife.add(() => { views.delete(view); });
        view.render(model);
        if (!model.summary && !model.loading) void refreshOverview();
      }
    });

    const syncAvailability = (path: string): void => {
      handle.setAvailable(isKampungMapPath(path));
    };
    const ctx = watchGameContext(life, (next) => syncAvailability(next.path));
    syncAvailability(ctx.path);

    life.add(() => {
      handle.dispose();
      views.clear();
    });
  });
}
