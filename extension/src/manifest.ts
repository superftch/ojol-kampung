// Sumber tunggal manifest. scripts/build.ts menulis hasilnya ke dist/manifest.json.
// Versi diambil dari package.json supaya hanya ada satu tempat untuk menaikkan versi (SemVer).

export const GAME_MATCHES = ["https://www.kampungsebelah.com/*", "https://kampungsebelah.com/*"];

/** Nama file output build yang dirujuk manifest. */
export const OUTPUT = {
  background: "background.js",
  content: "content.js",
  contentCss: "hud.css",
  mainWorld: "main-world.js",
  popupHtml: "popup.html",
  popupJs: "popup.js"
} as const;

const ICONS = { "16": "icons/icon16.png", "48": "icons/icon48.png", "128": "icons/icon128.png" };

export function createManifest(version: string): chrome.runtime.ManifestV3 {
  return {
    manifest_version: 3,
    // R8 (v4.0.0): nama publik. ID extension tidak bergantung pada nama (unpacked = path folder; tanpa `key`).
    name: "Kampung Pocket Lite",
    version,
    description: "Asisten lengkap Kampung Sebelah: Diving, Mancing, Ojol, Kerja, TPU, Berburu, Futsal & Airsoft.",
    icons: ICONS,
    // content_scripts world "MAIN" butuh Chrome 111+; bundle ditarget ke chrome120 (scripts/build.ts).
    minimum_chrome_version: "120",
    // storage: setelan & cache OTA; power: Anti Sleep saat Auto Mancing; cookies: baca cookie sesi game
    // (httpOnly) hanya untuk "Sync cookie" ke akun web ojol.jnck.pl yang ter-link, atas klik pengguna.
    permissions: ["storage", "power", "cookies"],
    background: { service_worker: OUTPUT.background },
    host_permissions: [
      ...GAME_MATCHES,
      // Backend extension (OTA config, statistik diving, server lobby mancing).
      "https://ojol.jnck.pl/*",
      // Server lobby mancing yang dijalankan sendiri di komputer pemain (bisa diatur di HUD lobby).
      "http://localhost:*/*",
      "http://127.0.0.1:*/*"
    ],
    action: { default_popup: OUTPUT.popupHtml, default_title: "Kampung Pocket Lite", default_icon: ICONS },
    content_scripts: [
      {
        // Dunia terisolasi: HUD, keputusan otomasi, chrome.storage/runtime.
        matches: GAME_MATCHES,
        js: [OUTPUT.content],
        css: [OUTPUT.contentCss],
        run_at: "document_start"
      },
      {
        // Dunia halaman: hook engine game. Harus berjalan sebelum bundle game memasang
        // prototipe (hook Object.prototype di game-bridge), jadi document_start dan world MAIN.
        matches: GAME_MATCHES,
        js: [OUTPUT.mainWorld],
        run_at: "document_start",
        world: "MAIN"
      }
    ]
  };
}
