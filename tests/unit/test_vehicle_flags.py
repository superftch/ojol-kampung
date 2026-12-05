"""Kebutuhan Ojol (Bensin/Mesin/Kuota): dipaksa Auto Ojol, selain itu toggle sendiri (web = extension)."""

from types import SimpleNamespace
from typing import Any, cast

import pytest

from app.modules.worker.controller import Controller
from app.modules.worker.settings import (
    VEHICLE_FLAGS,
    auto_flags,
    set_auto_flag,
    vehicle_refill_enabled,
)


def test_vehicle_flags_default_off_and_forced_by_auto_ojol(tmp_path):
    flags = auto_flags(tmp_path)
    assert {flags[key] for key in VEHICLE_FLAGS.values()} == {False}, "akun lama tidak berubah"
    set_auto_flag(tmp_path, "ojol", False)
    flags = auto_flags(tmp_path)
    assert not any(vehicle_refill_enabled(flags, r) for r in VEHICLE_FLAGS)

    set_auto_flag(tmp_path, "kuota", True)
    flags = auto_flags(tmp_path)
    assert vehicle_refill_enabled(flags, "data") is True
    assert vehicle_refill_enabled(flags, "fuel") is False

    set_auto_flag(tmp_path, "ojol", True)
    flags = auto_flags(tmp_path)
    assert all(vehicle_refill_enabled(flags, r) for r in VEHICLE_FLAGS), "Auto Ojol memaksa"
    set_auto_flag(tmp_path, "ojol", "maintenance")
    assert vehicle_refill_enabled(auto_flags(tmp_path), "fuel") is False


@pytest.mark.parametrize(
    ("flags", "ojol_maint", "expected"),
    [
        ({"ojol": False, "bensin": False}, False, False),
        ({"ojol": False, "bensin": True}, False, True),
        ({"ojol": True, "bensin": False}, False, True),
        ({"ojol": True, "bensin": False}, True, False),
        ({"ojol": True, "bensin": True}, True, True),
    ],
)
def test_controller_vehicle_allowed(tmp_path, flags, ojol_maint, expected):
    for key, value in flags.items():
        set_auto_flag(tmp_path, key, value)
    controller = SimpleNamespace(settings=SimpleNamespace(runtime_dir=tmp_path))
    assert Controller.vehicle_allowed(cast(Any, controller), "fuel", ojol_maint) is expected
