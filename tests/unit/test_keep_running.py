"""Setelan "tetap jalan saat game ditutup": worker menjeda fitur web selama tidak ada tab game."""

import time

from app.core.models import NEEDS
from app.integrations.kampung.relay import game_present
from app.modules.extension_link.relay_hub import PRESENCE_GRACE_SECONDS, RelayHub
from app.modules.ledger.repository import Journal
from app.modules.worker import controller as controller_module
from app.modules.worker.controller import Controller
from app.modules.worker.settings import (
    KEEP_RUNNING_FILE,
    auto_flags,
    keep_running,
    pause_when_game_closed,
    set_auto_flag,
    set_keep_running,
)
from app.modules.worker.supervisor import get_relay_socket_path


def test_keep_running_defaults_on_and_is_separate_from_auto_flags(tmp_path):
    assert keep_running(tmp_path) == {"kebutuhan": True, "ojol": True}, "perilaku lama"
    set_keep_running(tmp_path, "ojol", False)
    assert keep_running(tmp_path) == {"kebutuhan": True, "ojol": False}
    assert not (tmp_path / "auto-settings.json").exists(), "bukan flag Auto"
    assert set(auto_flags(tmp_path)) >= {"ojol"}, "auto-settings tetap valid"
    (tmp_path / KEEP_RUNNING_FILE).write_text("rusak")
    assert keep_running(tmp_path) == {"kebutuhan": True, "ojol": True}


def test_pause_masks_only_features_that_must_not_run_without_game():
    flags = {
        **dict.fromkeys(NEEDS, True),
        "listrik": True,
        "bensin": True,
        "ojol": True,
        "kebun": True,
    }
    masked = pause_when_game_closed(flags, {"kebutuhan": False, "ojol": True})
    assert not any(masked[k] for k in NEEDS) and masked["listrik"] is False
    assert masked["bensin"] is False and masked["ojol"] is True and masked["kebun"] is True
    assert flags["makan"] is True, "salinan, bukan mengubah setelan"
    masked = pause_when_game_closed({"ojol": "maintenance"}, {"kebutuhan": True, "ojol": False})
    assert masked["ojol"] == "maintenance"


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


async def test_controller_pauses_and_resumes_with_game(settings, monkeypatch):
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
        flags = await controller.effective_flags(directory)
        assert flags["ojol"] is True and flags["makan"] is True, "default: tetap jalan"

        set_keep_running(directory, "kebutuhan", False)
        flags = await controller.effective_flags(directory)
        assert flags["makan"] is False and flags["ojol"] is True
        assert controller.paused_by_game == {"kebutuhan"}
        assert auto_flags(directory)["makan"] is True, "jeda tidak mengubah setelan Auto"

        present["value"] = None
        controller.presence_checked_at = float("-inf")
        flags = await controller.effective_flags(directory)
        assert flags["makan"] is False, "hub tak terjawab: pakai status terakhir, tidak berkedip"

        present["value"] = True
        controller.presence_checked_at = float("-inf")
        flags = await controller.effective_flags(directory)
        assert flags["makan"] is True and controller.paused_by_game == frozenset()
    finally:
        journal.close()
