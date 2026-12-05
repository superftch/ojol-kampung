"""Status web vs extension: web selalu menang; Start extension hanya menimpa web bila keep-running ON.

Start extension dengan keep-running OFF = sesi game: dihentikan (bukan dijeda) saat game ditutup.
"""

import time

from app.core.models import NEEDS
from app.integrations.kampung.relay import PRESENCE_GRACE_SECONDS, game_present
from app.modules.extension_link.relay_hub import RelayHub
from app.modules.ledger.repository import Journal
from app.modules.worker import controller as controller_module
from app.modules.worker.controller import Controller
from app.modules.worker.settings import (
    GAME_SESSION_FILE,
    KEEP_RUNNING_FILE,
    auto_flags,
    game_sessions,
    keep_running,
    set_auto_flag,
    set_game_session,
    set_keep_running,
)
from app.modules.worker.supervisor import get_relay_socket_path


def test_keep_running_defaults_on_and_is_separate_from_auto_flags(tmp_path):
    assert keep_running(tmp_path) == {"kebutuhan": True, "ojol": True}, "perilaku lama"
    set_keep_running(tmp_path, "ojol", False)
    assert keep_running(tmp_path) == {"kebutuhan": True, "ojol": False}
    assert not (tmp_path / "auto-settings.json").exists(), "bukan flag Auto"
    (tmp_path / KEEP_RUNNING_FILE).write_text("rusak")
    assert keep_running(tmp_path) == {"kebutuhan": True, "ojol": True}


def test_game_session_marker_roundtrip(tmp_path):
    assert game_sessions(tmp_path) == {}
    set_game_session(tmp_path, "ojol", 123.0)
    assert game_sessions(tmp_path) == {"ojol": 123.0}
    set_game_session(tmp_path, "ojol", None)
    assert game_sessions(tmp_path) == {}
    (tmp_path / GAME_SESSION_FILE).write_text('{"ojol": "x", "kerja": 1}')
    assert game_sessions(tmp_path) == {}, "nilai rusak/kunci asing diabaikan"


async def test_hub_reports_presence_with_grace_over_socket(tmp_path):
    hub = RelayHub(get_relay_socket_path(tmp_path))
    socket_path = str(hub.socket_path)
    assert await game_present(socket_path, "acc1") is None, "hub belum berjalan: tidak diketahui"
    await hub.ensure_server()
    try:
        assert await game_present(socket_path, "acc1") is True, "control app baru start: tenggang"
        hub.started_at = time.monotonic() - PRESENCE_GRACE_SECONDS - 1
        assert await game_present(socket_path, "acc1") is False
        hub.left_at["acc1"] = time.monotonic()
        assert await game_present(socket_path, "acc1") is True, "baru putus: masih tenggang"
        hub.left_at["acc1"] = time.monotonic() - PRESENCE_GRACE_SECONDS - 1
        assert await game_present(socket_path, "acc1") is False
    finally:
        await hub.close()


async def test_closed_game_ends_only_extension_session_runs(settings, monkeypatch):
    directory = settings.runtime_dir
    for key in NEEDS:
        set_auto_flag(directory, key, True)
    set_auto_flag(directory, "ojol", True)
    present: dict = {"value": False}

    async def fake_present(_socket, _account):
        return present["value"]

    monkeypatch.setattr(controller_module, "game_present", fake_present)
    journal = Journal(directory)
    try:
        controller = Controller(None, settings, journal, journal.start(settings))
        flags = await controller.end_closed_game_sessions(directory)
        assert flags["ojol"] is True and flags["makan"] is True, "run dari web: tidak terikat game"

        set_game_session(directory, "ojol", time.time())
        flags = await controller.end_closed_game_sessions(directory)
        assert flags["ojol"] is True, "sesi baru: tunggu extension menyambung dulu"

        set_game_session(directory, "ojol", time.time() - PRESENCE_GRACE_SECONDS - 1)
        present["value"] = True
        controller.presence_checked_at = float("-inf")
        assert (await controller.end_closed_game_sessions(directory))["ojol"] is True, "game dibuka"

        present["value"] = None
        controller.presence_checked_at = float("-inf")
        assert (await controller.end_closed_game_sessions(directory))["ojol"] is True, (
            "hub tak terjawab: pakai status terakhir"
        )

        present["value"] = False
        controller.presence_checked_at = float("-inf")
        flags = await controller.end_closed_game_sessions(directory)
        assert flags["ojol"] is False and auto_flags(directory)["ojol"] is False, (
            "dihentikan sungguhan: status web kembali OFF"
        )
        assert flags["makan"] is True, "Kebutuhan dari web tetap jalan"
        assert game_sessions(directory) == {}
        assert controller.stop_when_idle is False, "masih ada fitur lain"
    finally:
        journal.close()
