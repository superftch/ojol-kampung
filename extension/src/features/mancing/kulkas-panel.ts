// Tampilan tab "Ikan" HUD mancing: daftar Tas (pilih/jual/makan), Kulkas (ambil/buang), dan Tas
// Harian. Hanya presentasi & pengikatan tombol; state dan aksi milik createKulkasStore()
// (./kulkas.ts). Akar dokumen disuntikkan sehingga modul ini tanpa global DOM.
import { createArmedConfirm, ARMED_CONFIRM_WINDOW_MS } from "../../shared/armed-confirm.ts";
import { escapeHtml } from "../../shared/html.ts";
import { formatDayDateWib, formatMilliKoin, formatNumber } from "../../shared/format.ts";
import { setToneText, TONE_ICON, type Tone } from "../../shared/hud-shell.ts";
import { icon } from "../../shared/icons/icon.ts";
import { MESSAGE, UI_TEXT } from "../../shared/ui-text.ts";
import { getTasFishId, type KulkasState, type TasFish, type TasProfile, type TasSort } from "./kulkas.ts";

interface PanelElement {
  textContent: string | null;
  innerHTML: string;
  disabled?: boolean;
  scrollTop: number;
  style: { display?: string };
  dataset?: Record<string, string | undefined>;
  title?: string;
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
  /** Jam untuk perkiraan tanggal basi (bawaan Date.now). */
  now?(): number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Teks sisa awet satu lot: "Spoils tomorrow" / "10 days left". */
const daysLeftText = (sisaHari: number): string => (sisaHari <= 1 ? "Spoils tomorrow" : `${sisaHari} days left`);

/**
 * Perkiraan tanggal basi (WIB) dari `sisaHari`: server hanya mengirim sisa hari, bukan stempel waktu,
 * jadi tanggal = hari ini + sisaHari (game: sisaHari ≤ 1 = "basi besok").
 */
export function spoilDateText(sisaHari: number, nowMs: number): string {
  return formatDayDateWib(nowMs + Math.max(1, sisaHari) * DAY_MS);
}

const selectable = (items: TasFish[]) => items.filter((i) => getTasFishId(i) !== "");

const allSelected = (state: KulkasState, items: TasFish[]) =>
  items.length > 0 && items.every((i) => state.selectedTasIds.has(getTasFishId(i)));

/**
 * Satu pola untuk keadaan kosong/memuat/galat daftar: `.kp-empty`, opsional bertone (ikon + warna
 * lewat data-tone). `text` berupa teks polos dan di-escape di sini.
 */
const emptyHtml = (text: string, tone?: Tone): string =>
  `<div class="kp-empty"${tone ? ` data-tone-text data-tone="${tone}"` : ""}>` +
  `${tone ? icon(TONE_ICON[tone], { size: "sm" }) : ""}<span>${escapeHtml(text)}</span></div>`;

/** Badge/status bertone (setToneText); elemen tanpa dataset hanya diberi teks. */
function writeTone(node: PanelElement, text: string, tone?: Tone): void {
  if (node.dataset) setToneText(node as unknown as HTMLElement, text, tone);
  else node.textContent = text;
}

export function renderIkanPanel(root: PanelRoot, view: IkanPanelView): void {
  const { state, profile } = view;
  const tasListEl = el(root, "ks-tas-list");
  const kulkasListEl = el(root, "ks-kulkas-list");
  if (!tasListEl || !kulkasListEl) return;
  const summaryEl = el(root, "ks-ikan-summary");
  const statusEl = el(root, "ks-ikan-action-status");
  const tasTitleEl = el(root, "ks-tas-title");
  const tasSortEl = el(root, "ks-tas-sort") as (PanelElement & { value?: string }) | null;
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
    summaryEl.textContent = `Tas: ${profile.tasIkan}/${profile.tasMaks} · Sold: ${profile.jualHariIni}/${profile.jualMaks} · Kulkas: ${state.loaded ? `${kulkasIkanQty} fish` : "–"}`;
  }
  if (statusEl) {
    if (state.statusText) {
      statusEl.style.display = "block";
      writeTone(statusEl, state.statusText, state.statusTone ?? undefined);
    } else {
      statusEl.style.display = "none";
    }
  }

  if (tasTitleEl) tasTitleEl.textContent = `Tas (${tasIsi.length}/${profile.tasMaks})`;
  if (tasSortEl && tasSortEl.value !== state.tasSort) tasSortEl.value = state.tasSort;
  if (selAllBtn) {
    selAllBtn.textContent = allSelected(state, selectableItems) ? "Clear selection" : "Select all";
    selAllBtn.disabled = selectableItems.length === 0 || state.busy;
  }

  const prevTasScrollTop = tasListEl.scrollTop;
  if (tasIsi.length === 0) {
    tasListEl.innerHTML = emptyHtml("No fish in Tas yet.");
  } else {
    const rowsHtml = tasIsi.map((item) => {
      const fishId = getTasFishId(item);
      const checked = fishId && state.selectedTasIds.has(fishId) ? "checked" : "";
      const disabledAttr = state.busy || !fishId ? "disabled" : "";
      const koinStr = formatMilliKoin(Number(item.hargaMilli || 0));
      const gramStr = `${item.gram || 0}g`;
      return `<label class="ks-ikan-row">` +
        `<span class="ks-hud__inline">` +
          `<input type="checkbox" class="kp-check ks-tas-chk" data-lempar-id="${escapeHtml(fishId)}" ${checked} ${disabledAttr}>` +
          `<span class="ks-hud__ellipsis ks-hud__strong">${escapeHtml(item.nama)} <span class="ks-hud__tone-muted">(${escapeHtml(gramStr)})</span></span>` +
        `</span>` +
        `<b class="ks-hud__tone-ok" style="flex:none">${escapeHtml(koinStr)}</b>` +
      `</label>`;
    });
    if (selectableItems.length === 0 && state.dailyLoading) {
      rowsHtml.unshift(emptyHtml("Loading fish IDs…", "wait"));
    } else if (selectableItems.length === 0 && state.dailyError) {
      rowsHtml.unshift(emptyHtml(`${state.dailyError} Press Refresh.`, "fail"));
    } else if (selectableItems.length === 0 && state.dailyLoaded && !state.hasDailyIkanLaut) {
      rowsHtml.unshift(emptyHtml("A house (Harian menu) is needed to select or sell Tas fish.", "info"));
    }
    tasListEl.innerHTML = rowsHtml.join("");
    tasListEl.scrollTop = prevTasScrollTop;
  }

  const selCount = state.selectedTasIds.size;
  if (btnSellSel) {
    btnSellSel.disabled = state.busy || selCount === 0 || sisaJual <= 0;
    btnSellSel.textContent = selCount > 0 ? `Sell selected (${selCount})` : "Sell selected";
  }
  if (btnSellAll) btnSellAll.disabled = state.busy || selectableItems.length === 0 || sisaJual <= 0;
  if (btnEatSel) {
    btnEatSel.disabled = state.busy || selCount === 0;
    btnEatSel.textContent = selCount > 0 ? `Eat selected (${selCount})` : "Eat selected";
  }
  if (btnEatAll) btnEatAll.disabled = state.busy || selectableItems.length === 0;
  if (btnToKulkas) btnToKulkas.disabled = state.busy || tasIsi.length === 0 || (state.loaded && !state.kulkas);

  if (kulkasBadge) {
    const [text, tone]: [string, Tone | undefined] = state.loading ? [MESSAGE.loading, "wait"]
      : state.error ? ["Couldn't load", "fail"]
      : !state.loaded ? ["Not loaded", undefined]
      : !state.kulkas ? ["No Kulkas", "warn"]
      : [`Keeps ${state.awetHari} days`, undefined];
    writeTone(kulkasBadge, text, tone);
  }

  const groupedKulkas = groupFreshKulkas(state);
  if (state.error) {
    kulkasListEl.innerHTML = emptyHtml(state.error, "fail");
  } else if (!state.loaded) {
    kulkasListEl.innerHTML = emptyHtml("Kulkas not loaded yet. Press Refresh.");
  } else if (!state.kulkas) {
    kulkasListEl.innerHTML = emptyHtml("No Kulkas at home yet. Place one via Tata Rumah.", "warn");
  } else if (groupedKulkas.size === 0 && basiCount === 0) {
    kulkasListEl.innerHTML = emptyHtml("Kulkas is empty.");
  } else {
    const nowMs = (view.now ?? Date.now)();
    const rows = Array.from(groupedKulkas.values()).map((g) => {
      const checked = state.selectedKulkasBahans.has(g.bahan) ? "checked" : "";
      const label = g.bahan === "ikan" ? "Fish" : escapeHtml(g.bahan);
      // Satu baris per lot (sisa hari sama), paling cepat basi dulu, dengan perkiraan tanggal basi.
      const lots = Array.from(g.lots.entries()).sort((a, b) => a[0] - b[0]).map(([sisaHari, qty]) =>
        `<span class="ks-kulkas-lot">` +
          `<span>${formatNumber(qty)} × ${escapeHtml(daysLeftText(sisaHari))}</span>` +
          `<span class="${sisaHari <= 1 ? "ks-hud__tone-warn" : "ks-hud__tone-muted"}">Spoils ${escapeHtml(spoilDateText(sisaHari, nowMs))}</span>` +
        `</span>`).join("");
      return `<label class="ks-ikan-row ks-kulkas-row" title="Spoil dates are estimated from the days left reported by the game (WIB).">` +
        `<span class="ks-hud__inline">` +
          `<input type="checkbox" class="kp-check ks-kulkas-chk" data-bahan="${escapeHtml(g.bahan)}" ${checked} ${state.busy ? "disabled" : ""}>` +
          `<b class="ks-hud__strong">${label} × ${formatNumber(g.qty)}</b>` +
        `</span>` +
        `<span class="${g.sisaHari <= 1 ? "ks-hud__tone-warn" : "ks-hud__tone-muted"}">${escapeHtml(daysLeftText(g.sisaHari))} · ${escapeHtml(spoilDateText(g.sisaHari, nowMs))}</span>` +
        (g.lots.size > 1 ? `<span class="ks-kulkas-lots">${lots}</span>` : "") +
      `</label>`;
    });
    if (basiCount > 0) rows.push(emptyHtml(`${basiCount} spoiled ${basiCount === 1 ? "item" : "items"} in Kulkas`, "warn"));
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
      const perUnit = formatMilliKoin(Number(state.bagIkan.sellMilli || 0));
      bagLabel.textContent = `Tas Harian: ${formatNumber(state.bagIkan.qty)} fish (${perUnit} each)`;
      btnBagSell.disabled = state.busy;
    } else {
      bagRow.style.display = "none";
    }
  }
}

/** Bahan kulkas yang belum basi, dikelompokkan per bahan: sisa hari terpendek dan qty per lot (sisa hari). */
function groupFreshKulkas(state: KulkasState) {
  const grouped = new Map<string, { bahan: string; qty: number; sisaHari: number; lots: Map<number, number> }>();
  for (const item of state.isi) {
    if (!item || item.basi || !(item.qty > 0)) continue;
    const cur = grouped.get(item.bahan) || { bahan: item.bahan, qty: 0, sisaHari: 99, lots: new Map<number, number>() };
    const qty = Number(item.qty || 0);
    const sisaHari = Number(item.sisaHari ?? 99);
    cur.qty += qty;
    cur.sisaHari = Math.min(cur.sisaHari, sisaHari);
    cur.lots.set(sisaHari, (cur.lots.get(sisaHari) ?? 0) + qty);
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
  /** Jam untuk jendela konfirmasi (bawaan Date.now). */
  now?(): number;
  /** Penjadwal pengembalian label tombol yang kedaluwarsa (bawaan setTimeout). */
  schedule?(fn: () => void, ms: number): void;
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
    const sortSel = e.target as { id?: string; value?: string };
    if (sortSel?.id === "ks-tas-sort") {
      const next: TasSort = sortSel.value === "newest" ? "newest" : "price";
      if (state.tasSort !== next) {
        state.tasSort = next;
        a.render();
      }
      return;
    }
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
  // Jual/Makan Semua tidak dapat dibatalkan dan mencakup ikan termahal: armed confirm
  // (tekan dua kali dalam 4 dtk). Aksi "Dipilih" tidak dikonfirmasi karena pilihan = niat.
  const confirm = createArmedConfirm(a.now ?? Date.now);
  const schedule = a.schedule ?? ((fn: () => void, ms: number) => { setTimeout(fn, ms); });
  const bulkLabels = new Map<string, string | null>();
  const restoreBulk = (id: string): void => {
    const node = el(root, id);
    if (!node || !bulkLabels.has(id)) return;
    node.textContent = bulkLabels.get(id) ?? "";
    if (node.dataset) node.dataset.armed = "false";
    node.title = "";
  };
  const bindBulk = (id: string, pilihan: "jual" | "makan", label: (count: number) => string): void => {
    bindClick(id, () => {
      // Permintaan toko sedang berjalan: tekan apa pun diabaikan (tidak ada permintaan ganda).
      if (state.busy) return;
      const items = selectable(a.inventory());
      if (items.length === 0) { a.runTasBatchAction(pilihan, items); return; }
      // Kunci = aksi + id ikan: isi Tas berubah (ikan baru tertangkap/terjual) memaksa konfirmasi ulang.
      const key = `${pilihan}:${items.map(getTasFishId).sort().join(",")}`;
      const result = confirm.press(key);
      if (result === "ignored") return;
      for (const other of bulkLabels.keys()) restoreBulk(other);
      if (result === "confirmed") {
        a.runTasBatchAction(pilihan, items);
        return;
      }
      const node = el(root, id);
      if (!node) return;
      if (!bulkLabels.has(id)) bulkLabels.set(id, node.textContent);
      node.textContent = label(items.length);
      if (node.dataset) node.dataset.armed = "true";
      node.title = UI_TEXT.confirmHint;
      schedule(() => { if (confirm.armedKey() !== key) restoreBulk(id); }, ARMED_CONFIRM_WINDOW_MS + 50);
    });
  };
  bindBulk("ks-tas-sell-all", "jual", UI_TEXT.confirmSellAll);
  bindClick("ks-tas-eat-sel", () => { a.runTasBatchAction("makan", selectedItems()); });
  bindBulk("ks-tas-eat-all", "makan", UI_TEXT.confirmEatAll);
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
