// R6.2C: aktivitas workspace yang mesinnya siap belakangan (boot malas per rute) atau hanya punya kontrol saat
// konteksnya terbuka (Berburu, Airsoft, Diving, Futsal). Aktivitas didaftarkan sekali saat start; tampilan
// menampilkan pemberitahuan sampai mesin memasang presentasinya (`attach`), lalu tampilan yang sedang terbuka
// dipasang ulang di tempat. Ketersediaan (`setAvailable`) hanya konteks rute/area: tidak pernah dari
// perubahan state game kecil, supaya Follow game tidak berpindah-pindah tampilan.
import { escapeHtml } from "../html.ts";
import { icon, type IconName } from "../icons/icon.ts";
import type { Disposer, Lifecycle } from "../lifecycle.ts";
import { HUD_PANELS } from "../hud-registry.ts";
import type { WorkspaceActivity, WorkspaceActivityHandle, WorkspaceHost } from "./host.ts";

/** Pasang presentasi kontrol ke wadah; semua sumber daya didaftarkan ke `life` (dilepas saat unmount). */
export type ViewMount = (container: HTMLElement, life: Lifecycle) => void;

export interface DeferredActivityOptions extends Omit<WorkspaceActivity, "mount"> {
  /** Teks pemberitahuan selama mesin belum memasang presentasinya. */
  notice: string;
  /**
   * R7A.2: satu aksi navigasi opsional di pemberitahuan (mis. Mancing mini window, dulu tombol popup). Bukan aksi
   * bermain; hanya dari klik pengguna.
   */
  noticeAction?: { label: string; icon: IconName; run(): void };
  /**
   * Isi pemberitahuan milik fitur (mis. pilihan hutan Berburu), dipasang di bawah teks pemberitahuan sebagai ganti
   * tautan "Go to <area>" bawaan. Hanya aksi dari klik pengguna.
   */
  noticeMount?: ViewMount;
}

export interface DeferredActivity {
  /** Mesin siap: tampilan memakai `mount`; tampilan yang sedang terbuka dipasang ulang. Pelepas = kembali ke pemberitahuan. */
  attach(mount: ViewMount): Disposer;
  setAvailable(available: boolean): void;
  /** Tampilan aktivitas ini sedang terpasang di workspace. */
  isMounted(): boolean;
  /** Buka tampilan aktivitas ini (hanya dari klik pengguna). */
  open(): void;
}

/** R7B: tautan kontekstual "Go to <area>" — navigasi biasa (`<a href>`) ke rute game yang terdaftar. */
export interface NoticeLink { label: string; href: string }

export const NOTICE_TEXT = { goTo: (area: string): string => `Go to ${area}` } as const;

/**
 * Tautan ke rute aktivitas bila rute itu terdaftar di `hud-registry` dan tab ini belum berada di sana. Murni:
 * `origin`/`pathname` disuntikkan (tes) — default `location`.
 */
export function noticeLinkFor(id: string, origin: string, pathname: string): NoticeLink | null {
  const panel = HUD_PANELS.find((p) => p.id === id);
  if (!origin || !panel?.route || !panel.area) return null;
  if (pathname === panel.route || pathname.startsWith(`${panel.route}/`)) return null;
  return { label: NOTICE_TEXT.goTo(panel.area), href: `${origin}${panel.route}` };
}

export const noticeLinkHtml = (id: string, link: NoticeLink): string =>
  `<a id="ks-ws-notice-link-${escapeHtml(id)}" class="kp-btn kp-btn--sm" href="${escapeHtml(link.href)}">${icon("location", { size: "sm" })}${escapeHtml(link.label)}</a>`;

export function noticeHtml(id: string, text: string, action?: { label: string; icon: IconName }, link?: NoticeLink | null): string {
  const status = `<div id="ks-ws-notice-${escapeHtml(id)}" class="ks-hud__status" role="status">${escapeHtml(text)}</div>`;
  const parts: string[] = [];
  if (link) parts.push(noticeLinkHtml(id, link));
  if (action) parts.push(`<button type="button" id="ks-ws-notice-action-${escapeHtml(id)}" class="kp-btn kp-btn--sm">${icon(action.icon, { size: "sm" })}${escapeHtml(action.label)}</button>`);
  return parts.length ? `${status}<div class="ks-hud__inline ks-ws-notice-actions">${parts.join("")}</div>` : status;
}

export function registerDeferredActivity(host: WorkspaceHost, life: Lifecycle, options: DeferredActivityOptions): DeferredActivity {
  const { notice, noticeAction, noticeMount, ...meta } = options;
  let impl: ViewMount | null = null;
  let current: { container: HTMLElement; life: Lifecycle; inner: Lifecycle } | null = null;

  function render(): void {
    if (!current) return;
    current.inner.dispose();
    current.inner = current.life.child();
    current.container.innerHTML = "";
    if (impl) impl(current.container, current.inner);
    else {
      const link = !noticeMount && typeof location !== "undefined" ? noticeLinkFor(meta.id, location.origin, location.pathname) : null;
      current.container.innerHTML = noticeHtml(meta.id, notice, noticeAction, link);
      if (noticeMount) {
        const slot = document.createElement("div");
        slot.className = "ks-hud__stack";
        current.container.appendChild(slot);
        noticeMount(slot, current.inner);
      }
      const btn = noticeAction ? current.container.querySelector<HTMLElement>(`#ks-ws-notice-action-${meta.id}`) : null;
      if (btn && noticeAction) current.inner.listen(btn, "click", () => noticeAction.run());
    }
  }

  const handle: WorkspaceActivityHandle = host.register({
    ...meta,
    mount(container, viewLife) {
      const entry = { container, life: viewLife, inner: viewLife.child() };
      current = entry;
      viewLife.add(() => { if (current === entry) current = null; });
      render();
    }
  });
  life.add(() => handle.dispose());

  return {
    attach(mount) {
      impl = mount;
      render();
      return () => {
        if (impl !== mount) return;
        impl = null;
        render();
      };
    },
    setAvailable: (available) => handle.setAvailable(available),
    isMounted: () => current !== null,
    open: () => host.requestOpen(meta.id)
  };
}
