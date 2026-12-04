// KampungSebelah - Diving: tujuan perjalanan ke dermaga diving di Pulau Seberang. Logika murni (tanpa DOM/chrome).
//
// Bukti (live 2 Des 2026, lihat docs/http-endpoints.md): GET /api/diving melaporkan `diPulau` (true = akun sedang
// di Pulau Seberang). Di daratan utama game mengunci masuk: "Diving ada di Pulau Seberang. Naik kapal atau
// pesawat ke sana dulu". Halaman diving: `/diving`.
import { boolField, type TravelDestination } from "../../shared/island-travel.ts";

export const DIVING_DESTINATION: TravelDestination = {
  id: "diving",
  nama: "Diving",
  desa: "pulau-seberang",
  path: "/diving",
  statusPath: "/api/diving",
  isHere: (data) => boolField(data, "diPulau")
};
