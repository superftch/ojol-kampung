// Peta ikon semantik → nama ikon Lucide (docs/DESIGN-SYSTEM.md §4). Satu-satunya sumber nama ikon.
// Kode UI memakai ID semantik (mis. "refresh"), tidak pernah nama Lucide atau markup SVG langsung.
// Setelah mengubah peta ini jalankan `npm run icons -- <dir icons lucide-static>` untuk
// memperbarui icon-paths.generated.ts. Ikon aktivitas Lucide = ikon final (R4: tanpa
// artwork ilustrasi, docs/DESIGN-SYSTEM.md §4.5).

export const ICON_MAP = {
  // Navigasi & shell
  home: "house",
  back: "arrow-left",
  /** R7A.2: baris navigasi penuh (daftar Activities). */
  next: "chevron-right",
  hud: "layout-panel-top",
  settings: "settings",
  themeLight: "sun",
  themeDark: "moon",
  overview: "layout-dashboard",
  history: "history",
  diagnostics: "activity",
  today: "calendar",
  // Aksi
  start: "play",
  stop: "square",
  pause: "pause",
  resume: "play",
  refresh: "refresh-cw",
  copy: "copy",
  export: "download",
  delete: "trash-2",
  reset: "rotate-ccw",
  open: "external-link",
  close: "x",
  drag: "grip-vertical",
  collapse: "chevron-up",
  expand: "chevron-down",
  miniWindow: "picture-in-picture-2",
  pin: "pin",
  // Status
  success: "circle-check",
  waiting: "clock",
  warning: "triangle-alert",
  failure: "circle-x",
  info: "info",
  loading: "loader-circle",
  blocked: "ban",
  // Domain
  connection: "wifi",
  offline: "wifi-off",
  presence: "radio",
  auth: "log-in",
  currency: "coins",
  sell: "hand-coins",
  buy: "shopping-cart",
  inventory: "package",
  bag: "backpack",
  fridge: "refrigerator",
  navigation: "compass",
  location: "map-pin",
  route: "navigation",
  targeting: "crosshair",
  target: "target",
  radar: "radar",
  visible: "eye",
  hidden: "eye-off",
  crew: "users",
  lobby: "users",
  setup: "sliders-horizontal",
  pearl: "gem",
  food: "utensils",
  alert: "bell",
  list: "list",
  locked: "lock",
  // Aktivitas
  diving: "waves",
  mancing: "fish",
  fish: "fish",
  boat: "sailboat",
  ojol: "motorbike",
  tpu: "ghost",
  berburu: "rabbit",
  airsoft: "crosshair",
  futsal: "football",
  kerja: "briefcase",
  kebutuhan: "heart-pulse",
  minigame: "gamepad-2"
} as const satisfies Record<string, string>;

export type IconName = keyof typeof ICON_MAP;
export type LucideName = (typeof ICON_MAP)[IconName];
