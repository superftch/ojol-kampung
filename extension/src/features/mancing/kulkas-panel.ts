// Tampilan tab "Ikan" HUD mancing: daftar Tas (pilih/jual/makan), Kulkas (ambil/buang), dan Tas
// Harian. Hanya presentasi & pengikatan tombol; state dan aksi milik createKulkasStore()
// (./kulkas.ts). Akar dokumen disuntikkan sehingga modul ini tanpa global DOM.
import { escapeHtml } from "../../shared/html.ts";
import { getTasFishId, type KulkasState, type TasFish, type TasProfile } from "./kulkas.ts";

interface PanelElement {
  textContent: string | null;
  innerHTML: string;
  disabled?: boolean;
  scrollTop: number;
  style: { display?: string; color?: string };
  onclick: ((this: unknown, ev?: unknown) => unknown) | null;
  addEventListener(type: string, fn: (ev: { target: unknown }) => void): void;
}

export interface PanelRoot {
  getElementById(id: string): unknown;
}

const el = (root: PanelRoot, id: string) => root.getElementById(id) as PanelElement | null;

export interface IkanPanelView {
  state: KulkasState;
  profile: TasProfile;
  inventory(): TasFish[];
}

const selectable = (items: TasFish[]) => items.filter((i) => getTasFishId(i) !== "");

const allSelected = (state: KulkasState, items: TasFish[]) =>
  items.length > 0 && items.every((i) => state.selectedTasIds.has(getTasFishId(i)));

const NOTE = "font-size: 9.6px; text-align: center; padding: 2px 0 4px;";
const EMPTY = "font-size:10px;text-align:center;padding:8px 0;";

export function renderIkanPanel(root: PanelRoot, view: IkanPanelView): void {
  const { state, profile } = view;
  const tasListEl = el(root, "ks-tas-list");
  const kulkasListEl = el(root, "ks-kulkas-list");
  if (!tasListEl || !kulkasListEl) return;
  const summaryEl = el(root, "ks-ikan-summary");
  const statusEl = el(root, "ks-ikan-action-status");
  const tasTitleEl = el(root, "ks-tas-title");
  const selAllBtn = el(root, "ks-tas-select-all");
  const btnSellSel = el(root, "ks-tas-sell-sel");
  const btnSellAll = el(root, "ks-tas-sell-all");
  const btnEatSel = el(root, "ks-tas-eat-sel");
  const btnEatAll = el(root, "ks-tas-eat-all");
  const btnToKulkas = el(root, "ks-tas-to-kulkas");
  const kulkasBadge = el(root, "ks-kulkas-badge");
  const btnTakeSel = el(root, "ks-kulkas-take-sel");
  const btnTakeAll = el(root, "ks-kulkas-take-all");
  const btnTrash = el(root, "ks-kulkas-trash");
  const bagRow = el(root, "ks-bag-ikan-row");
  const bagLabel = el(root, "ks-bag-ikan-label");
  const btnBagSell = el(root, "ks-bag-sell-ikan");

  const tasIsi = view.inventory();
  const selectableItems = selectable(tasIsi);
  const validIds = new Set(selectableItems.map(getTasFishId));
  for (const id of Array.from(state.selectedTasIds)) {
    if (!validIds.has(id)) state.selectedTasIds.delete(id);
  }

  const freshItems = state.isi.filter((i) => i && !i.basi && i.qty > 0);
  const basiCount = state.isi.filter((i) => i && i.basi).reduce((s, i) => s + (i.qty || 0), 0);
  const kulkasIkanQty = freshItems.filter((i) => i.bahan === "ikan").reduce((s, i) => s + (i.qty || 0), 0);
  const sisaJual = Math.max(0, profile.jualMaks - profile.jualHariIni);

  if (summaryEl) {
    summaryEl.textContent = `Tas: ${profile.tasIkan}/${profile.tasMaks} · Jual: ${profile.jualHariIni}/${profile.jualMaks} · Kulkas: ${state.loaded ? `${kulkasIkanQty} ikan` : "-"}`;
  }
  if (statusEl) {
    if (state.statusText) {
      statusEl.style.display = "block";
      statusEl.textContent = state.statusText;
      statusEl.style.color = state.statusColor || "#d1d5db";
    } else {
      statusEl.style.display = "none";
    }
  }

  if (tasTitleEl) tasTitleEl.textContent = `🎒 Inventory Tas (${tasIsi.length}/${profile.tasMaks})`;
  if (selAllBtn) {
    selAllBtn.textContent = allSelected(state, selectableItems) ? "Batal Pilih" : "Pilih Semua";
    selAllBtn.disabled = selectableItems.length === 0 || state.busy;
  }

  const prevTasScrollTop = tasListEl.scrollTop;
  if (tasIsi.length === 0) {
    tasListEl.innerHTML = `<div style="color: #9ca3af; font-size: 10px; text-align: center; padding: 8px 0;">Tas ikan kosong</div>`;
  } else {
    const rowsHtml = tasIsi.map((item) => {
      const fishId = getTasFishId(item);
      const checked = fishId && state.selectedTasIds.has(fishId) ? "checked" : "";
      const disabledAttr = state.busy || !fishId ? "disabled" : "";
      const koinStr = (Number(item.hargaMilli || 0) / 1000).toFixed(2);
      const gramStr = `${item.gram || 0}g`;
      return `<label class="ks-ikan-row">` +
        `<span style="display:flex;align-items:center;gap:6px;min-width:0;">` +
          `<input type="checkbox" class="ks-tas-chk" data-lempar-id="${escapeHtml(fishId)}" ${checked} ${disabledAttr}>` +
          `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#f3f4f6;">${escapeHtml(item.nama)} <span style="color:#9ca3af;">(${escapeHtml(gramStr)})</span></span>` +
        `</span>` +
        `<b style="color:#4ade80;flex-shrink:0;">+${koinStr}</b>` +
      `</label>`;
    });
    if (selectableItems.length === 0 && state.dailyLoading) {
      rowsHtml.unshift(`<div style="color: #2dd4bf; ${NOTE}">Memuat ID ikan...</div>`);
    } else if (selectableItems.length === 0 && state.dailyError) {
      rowsHtml.unshift(`<div style="color: #f87171; ${NOTE}">⚠️ ${escapeHtml(state.dailyError)} · Klik Refresh</div>`);
    } else if (selectableItems.length === 0 && state.dailyLoaded && !state.hasDailyIkanLaut) {
      rowsHtml.unshift(`<div style="color: #f59e0b; ${NOTE}">ℹ️ Perlu rumah (menu Harian) untuk pilih/jual ikan tas</div>`);
    }
    tasListEl.innerHTML = rowsHtml.join("");
    tasListEl.scrollTop = prevTasScrollTop;
  }

  const selCount = state.selectedTasIds.size;
  if (btnSellSel) {
    btnSellSel.disabled = state.busy || selCount === 0 || sisaJual <= 0;
    btnSellSel.textContent = selCount > 0 ? `💰 Jual Dipilih (${selCount})` : "💰 Jual Dipilih";
  }
  if (btnSellAll) btnSellAll.disabled = state.busy || selectableItems.length === 0 || sisaJual <= 0;
  if (btnEatSel) {
    btnEatSel.disabled = state.busy || selCount === 0;
    btnEatSel.textContent = selCount > 0 ? `🔥 Makan Dipilih (${selCount})` : "🔥 Makan Dipilih";
  }
  if (btnEatAll) btnEatAll.disabled = state.busy || selectableItems.length === 0;
  if (btnToKulkas) btnToKulkas.disabled = state.busy || tasIsi.length === 0 || (state.loaded && !state.kulkas);

  if (kulkasBadge) {
    const [text, color] = state.loading ? ["Memuat...", "#2dd4bf"]
      : state.error ? ["Error", "#f87171"]
      : !state.loaded ? ["Belum dimuat", "#9ca3af"]
      : !state.kulkas ? ["Belum ada kulkas", "#f59e0b"]
      : [`Awet ${state.awetHari} hari`, "#67e8f9"];
    kulkasBadge.textContent = text;
    kulkasBadge.style.color = color;
  }

  const groupedKulkas = groupFreshKulkas(state);
  if (state.error) {
    kulkasListEl.innerHTML = `<div style="color:#f87171;${EMPTY}">${escapeHtml(state.error)}</div>`;
  } else if (!state.loaded) {
    kulkasListEl.innerHTML = `<div style="color:#9ca3af;${EMPTY}">Klik Refresh untuk memuat kulkas</div>`;
  } else if (!state.kulkas) {
    kulkasListEl.innerHTML = `<div style="color:#f59e0b;${EMPTY}">Kulkas belum terpasang di rumah. Pasang lewat Tata Rumah.</div>`;
  } else if (groupedKulkas.size === 0 && basiCount === 0) {
    kulkasListEl.innerHTML = `<div style="color:#9ca3af;${EMPTY}">Kulkas masih kosong</div>`;
  } else {
    const rows = Array.from(groupedKulkas.values()).map((g) => {
      const checked = state.selectedKulkasBahans.has(g.bahan) ? "checked" : "";
      const label = g.bahan === "ikan" ? "🐟 Ikan" : escapeHtml(g.bahan);
      const awetText = g.sisaHari <= 1 ? "Basi besok" : `${g.sisaHari}h lagi`;
      return `<label class="ks-ikan-row">` +
        `<span style="display:flex;align-items:center;gap:6px;">` +
          `<input type="checkbox" class="ks-kulkas-chk" data-bahan="${escapeHtml(g.bahan)}" ${checked} ${state.busy ? "disabled" : ""}>` +
          `<span style="color:#f3f4f6;font-weight:700;">${label} × ${g.qty}</span>` +
        `</span>` +
        `<span style="color:${g.sisaHari <= 1 ? "#fbbf24" : "#9ca3af"};">${awetText}</span>` +
      `</label>`;
    });
    if (basiCount > 0) rows.push(`<div style="color:#f87171;font-size:9.8px;padding:3px 6px;">⚠️ ${basiCount} bahan basi di kulkas</div>`);
    kulkasListEl.innerHTML = rows.join("");
  }

  const kulkasSelCount = Array.from(state.selectedKulkasBahans).filter((b) => groupedKulkas.has(b)).length;
  if (btnTakeSel) btnTakeSel.disabled = state.busy || kulkasSelCount === 0;
  if (btnTakeAll) btnTakeAll.disabled = state.busy || kulkasIkanQty <= 0;
  if (btnTrash) {
    btnTrash.style.display = basiCount > 0 ? "block" : "none";
    btnTrash.disabled = state.busy || basiCount === 0;
  }
  if (bagRow && bagLabel && btnBagSell) {
    if (state.bagIkan && state.bagIkan.qty > 0) {
      bagRow.style.display = "flex";
      const perUnit = (Number(state.bagIkan.sellMilli || 0) / 1000).toFixed(2);
      bagLabel.textContent = `🧺 Tas Harian: ${state.bagIkan.qty} ikan (+${perUnit}/ekor)`;
      btnBagSell.disabled = state.busy;
    } else {
      bagRow.style.display = "none";
    }
  }
}

/** Bahan kulkas yang belum basi, dikelompokkan per bahan dengan sisa hari terpendek. */
function groupFreshKulkas(state: KulkasState) {
  const grouped = new Map<string, { bahan: string; qty: number; sisaHari: number }>();
  for (const item of state.isi) {
    if (!item || item.basi || !(item.qty > 0)) continue;
    const cur = grouped.get(item.bahan) || { bahan: item.bahan, qty: 0, sisaHari: 99 };
    cur.qty += Number(item.qty || 0);
    cur.sisaHari = Math.min(cur.sisaHari, Number(item.sisaHari ?? 99));
    grouped.set(item.bahan, cur);
  }
  return grouped;
}

export interface IkanPanelActions extends IkanPanelView {
  render(): void;
  refresh(): void;
  runTasBatchAction(pilihan: "jual" | "makan", items: TasFish[]): unknown;
  moveTasToKulkas(): unknown;
  runKulkasAction(aksi: "buang" | "ambil", list?: Array<{ bahan: string; qty: number }>): unknown;
  sellDailyBagIkan(qty: number): unknown;
}

type Closest = { closest?(sel: string): { dataset: Record<string, string | undefined>; checked: boolean } | null };

/** Pasang handler tombol & checkbox tab Ikan (sekali, saat HUD dibuat). */
export function bindIkanPanel(root: PanelRoot, a: IkanPanelActions): void {
  const { state } = a;
  const bindClick = (id: string, fn: () => void): void => {
    const node = el(root, id);
    if (node) node.onclick = fn;
  };
  const selectedItems = () => a.inventory().filter((i) => {
    const id = getTasFishId(i);
    return id && state.selectedTasIds.has(id);
  });

  bindClick("ks-ikan-refresh", a.refresh);
  bindClick("ks-tas-select-all", () => {
    const items = selectable(a.inventory());
    const wasAll = allSelected(state, items);
    state.selectedTasIds.clear();
    if (!wasAll) items.forEach((i) => state.selectedTasIds.add(getTasFishId(i)));
    a.render();
  });
  el(root, "ks-panel-ikan")?.addEventListener("change", (e) => {
    const target = e.target as Closest;
    const tasChk = target.closest?.(".ks-tas-chk");
    if (tasChk) {
      const id = String(tasChk.dataset.lemparId || "").trim();
      if (id) {
        if (tasChk.checked) state.selectedTasIds.add(id);
        else state.selectedTasIds.delete(id);
        a.render();
      }
      return;
    }
    const kulkasChk = target.closest?.(".ks-kulkas-chk");
    const bahan = kulkasChk?.dataset.bahan;
    if (kulkasChk && bahan) {
      if (kulkasChk.checked) state.selectedKulkasBahans.add(bahan);
      else state.selectedKulkasBahans.delete(bahan);
      a.render();
    }
  });
  bindClick("ks-tas-sell-sel", () => { a.runTasBatchAction("jual", selectedItems()); });
  bindClick("ks-tas-sell-all", () => { a.runTasBatchAction("jual", selectable(a.inventory())); });
  bindClick("ks-tas-eat-sel", () => { a.runTasBatchAction("makan", selectedItems()); });
  bindClick("ks-tas-eat-all", () => { a.runTasBatchAction("makan", selectable(a.inventory())); });
  bindClick("ks-tas-to-kulkas", () => { a.moveTasToKulkas(); });
  bindClick("ks-kulkas-take-sel", () => {
    const grouped = new Map<string, number>();
    for (const item of state.isi) {
      if (!item || item.basi || item.qty <= 0) continue;
      if (state.selectedKulkasBahans.has(item.bahan)) grouped.set(item.bahan, (grouped.get(item.bahan) || 0) + item.qty);
    }
    const list = Array.from(grouped.entries(), ([bahan, qty]) => ({ bahan, qty }));
    if (list.length > 0) a.runKulkasAction("ambil", list);
  });
  bindClick("ks-kulkas-take-all", () => {
    const qty = state.isi.filter((i) => i && !i.basi && i.bahan === "ikan" && i.qty > 0).reduce((s, i) => s + i.qty, 0);
    if (qty > 0) a.runKulkasAction("ambil", [{ bahan: "ikan", qty }]);
  });
  bindClick("ks-kulkas-trash", () => { a.runKulkasAction("buang"); });
  bindClick("ks-bag-sell-ikan", () => {
    const qty = state.bagIkan?.qty ?? 0;
    if (qty > 0) a.sellDailyBagIkan(qty);
  });
}
