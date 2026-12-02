// Versi protokol REST/WebSocket lobby mancing. Wajib sama dengan LOBBY_PROTOCOL_VERSION di
// app/web/mancing_lobby.py (ditegakkan tests/unit/test_extension_lobby_protocol.py). Naikkan hanya bila
// format pesan lobby berubah tidak kompatibel; lihat AGENTS.md root.
// v2: token WebSocket dikirim lewat pesan pertama {type:"auth"} (bukan query URL).
export const LOBBY_PROTOCOL_VERSION = 2;
