"""Auto Makan Telur Sisa: jual dulu (ROI), makan hanya telur yang tak sempat terjual sebelum busuk."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.core.models import Snapshot
from app.modules.gameplay.ayam import eggs_at_risk, run_ayam
from app.modules.worker.settings import set_auto_flag

NOW = datetime(2026, 12, 3, 3, 0, tzinfo=UTC)


def _iso(hours: float) -> str:
    return (NOW + timedelta(hours=hours)).isoformat().replace("+00:00", "Z")


def _state(makan=50):
    return Snapshot(
        wallet="100.00",
        fuel=80,
        condition=90,
        data=80,
        phase="idle",
        needs={"makan": makan},
        observed_at=NOW,
    )


def _controller(settings, status, makan=50):
    ui = SimpleNamespace(
        ayam_status=AsyncMock(return_value=status),
        ayam_action=AsyncMock(return_value={"ok": True}),
    )
    c = SimpleNamespace(
        settings=settings,
        ui=ui,
        state=_state(makan),
        spent=Decimal(0),
        ayam_retry_at=0,
        check_cancel=lambda: None,
        read_snapshot=AsyncMock(return_value=_state(makan)),
        report=lambda *args, **kwargs: None,
    )
    return c, ui


def _status(segar, *, sisa_jual=0, sisa_makan=3):
    return {
        "punya": True,
        "lantaiAktif": 1,
        "ayam": 6,
        "lapar": 0,
        "pakan": 5,
        "sisaJual": sisa_jual,
        "sisaMakan": sisa_makan,
        "harga": {"pakan": 1, "porsi": 10, "makan": 15},
        "telur": {"kandang": 0, "busuk": 0, "segar": segar},
    }


def test_eggs_at_risk_respects_daily_sell_quota():
    # 30 telur busuk 36 jam lagi: kuota 12 hari ini + 12 besok = 24, sisa 6 telur.
    lots = [{"qty": 30, "busukAt": _iso(36)}]
    assert eggs_at_risk(lots, sisa_jual=12, selling=True, now=NOW) == (6, 36 * 3600)
    # Semua masih bisa terjual sebelum busuk.
    assert (
        eggs_at_risk([{"qty": 10, "busukAt": _iso(60)}], sisa_jual=0, selling=True, now=NOW)[0] == 0
    )
    # Tanpa jual: hanya yang busuk dalam 24 jam.
    mixed = [{"qty": 2, "busukAt": _iso(5)}, {"qty": 4, "busukAt": _iso(48)}]
    assert eggs_at_risk(mixed, sisa_jual=0, selling=False, now=NOW)[0] == 2


async def test_sells_first_then_eats_only_unsellable_eggs(settings):
    set_auto_flag(settings.runtime_dir, "jual_telur", True)
    set_auto_flag(settings.runtime_dir, "makan_telur", True)
    # Kuota jual masih ada: jual dulu, jangan makan.
    c, ui = _controller(settings, _status([{"qty": 5, "busukAt": _iso(10)}], sisa_jual=12))
    assert await run_ayam(c) is True
    ui.ayam_action.assert_awaited_once_with("jual", qty=5)

    # Kuota jual habis, telur busuk 10 jam lagi: makan 1.
    c, ui = _controller(settings, _status([{"qty": 3, "busukAt": _iso(10)}], sisa_jual=0))
    assert await run_ayam(c) is True
    ui.ayam_action.assert_awaited_once_with("makan")


async def test_keeps_sellable_eggs_for_tomorrow(settings):
    set_auto_flag(settings.runtime_dir, "jual_telur", True)
    set_auto_flag(settings.runtime_dir, "makan_telur", True)
    c, ui = _controller(settings, _status([{"qty": 4, "busukAt": _iso(50)}], sisa_jual=0))
    assert await run_ayam(c) is False
    ui.ayam_action.assert_not_awaited()


async def test_skips_when_makan_full_unless_egg_about_to_rot(settings):
    set_auto_flag(settings.runtime_dir, "makan_telur", True)
    set_auto_flag(settings.runtime_dir, "jual_telur", False)
    c, ui = _controller(settings, _status([{"qty": 2, "busukAt": _iso(20)}]), makan=95)
    assert await run_ayam(c) is False
    ui.ayam_action.assert_not_awaited()

    c, ui = _controller(settings, _status([{"qty": 2, "busukAt": _iso(3)}]), makan=95)
    assert await run_ayam(c) is True
    ui.ayam_action.assert_awaited_once_with("makan")


async def test_respects_daily_eat_quota_and_flag_off(settings):
    set_auto_flag(settings.runtime_dir, "makan_telur", True)
    set_auto_flag(settings.runtime_dir, "jual_telur", False)
    c, ui = _controller(settings, _status([{"qty": 2, "busukAt": _iso(3)}], sisa_makan=0))
    assert await run_ayam(c) is False
    ui.ayam_action.assert_not_awaited()

    set_auto_flag(settings.runtime_dir, "makan_telur", False)
    c, ui = _controller(settings, _status([{"qty": 2, "busukAt": _iso(3)}]))
    assert await run_ayam(c) is False
    ui.ayam_action.assert_not_awaited()
