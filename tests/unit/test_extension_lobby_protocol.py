"""Versi protokol lobby di extension wajib sama dengan server (lihat AGENTS.md)."""

import re
from pathlib import Path

from app.web import mancing_lobby

PROTOCOL_FILE = (
    Path(__file__).resolve().parents[2] / "extension/src/features/mancing/lobby-protocol.ts"
)


def test_extension_lobby_protocol_matches_server() -> None:
    match = re.search(
        r"export const LOBBY_PROTOCOL_VERSION = (\d+);", PROTOCOL_FILE.read_text(encoding="utf-8")
    )
    assert match, "LOBBY_PROTOCOL_VERSION tidak ditemukan di extension"
    assert int(match.group(1)) == mancing_lobby.LOBBY_PROTOCOL_VERSION
    assert mancing_lobby.MIN_LOBBY_PROTOCOL <= mancing_lobby.LOBBY_PROTOCOL_VERSION
