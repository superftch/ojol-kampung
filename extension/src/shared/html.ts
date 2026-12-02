// Escape teks tak tepercaya (server, pemain lain, event dunia halaman) sebelum masuk innerHTML,
// termasuk nilai atribut. Satu implementasi untuk semua fitur.
const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ENTITIES[ch] ?? ch);
}
