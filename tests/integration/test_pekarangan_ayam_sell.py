from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from starlette.testclient import TestClient

from app.core.exceptions import HttpCoreError
from app.core.models import Snapshot
from app.integrations.kampung.http_api import OjolHttpApi
from app.main import create_app
from app.modules.gameplay.ayam import run_ayam
from app.modules.gameplay.garden import run_garden
from app.modules.worker.fleet import MultiAccountService
from app.modules.worker.settings import auto_flags, set_auto_flag


def _make_controller(settings, ui):
    return SimpleNamespace(
        settings=settings,
        ui=ui,
        state=Snapshot(wallet="100.00", fuel=80, condition=90, data=80, phase="idle"),
        spent=__import__("decimal").Decimal(0),
        garden_retry_at=0,
        ayam_retry_at=0,
        check_cancel=lambda: None,
        read_snapshot=AsyncMock(
            return_value=Snapshot(wallet="100.00", fuel=80, condition=90, data=80, phase="idle")
        ),
        report=lambda *args, **kwargs: None,
    )


def test_auto_flags_include_pekarangan_and_sell(tmp_path):
    flags = auto_flags(tmp_path)
    assert flags["kebun"] is True
    assert flags["ikan"] is True
    assert flags["jual_kebun"] is False
    assert flags["jual_ikan"] is False
    assert flags["ayam"] is False
    assert flags["jual_telur"] is True  # default jual: telur jadi koin dulu (ROI kandang)
    assert flags["makan_telur"] is False

    set_auto_flag(tmp_path, "ayam", True)
    set_auto_flag(tmp_path, "jual_telur", True)
    set_auto_flag(tmp_path, "ikan", False)
    updated = auto_flags(tmp_path)
    assert updated["ayam"] is True
    assert updated["jual_telur"] is True
    assert updated["ikan"] is False


@pytest.mark.asyncio
async def test_ayam_collects_feeds_buys_pakan_and_sells_eggs(settings):
    set_auto_flag(settings.runtime_dir, "ayam", True)
    set_auto_flag(settings.runtime_dir, "jual_telur", True)

    ui = SimpleNamespace(
        ayam_status=AsyncMock(
            side_effect=[
                # Cycle 1: kandang has 3 eggs
                {
                    "punya": True,
                    "lantaiAktif": 1,
                    "ayam": 6,
                    "lapar": 6,
                    "pakan": 0,
                    "sisaJual": 12,
                    "harga": {"pakan": 1, "porsi": 10},
                    "telur": {"kandang": 3, "busuk": 0, "segar": [{"qty": 2}]},
                },
                # Cycle 2: no eggs in kandang, 6 hungry, 0 pakan -> buy pakan
                {
                    "punya": True,
                    "lantaiAktif": 1,
                    "ayam": 6,
                    "lapar": 6,
                    "pakan": 0,
                    "sisaJual": 12,
                    "harga": {"pakan": 1, "porsi": 10},
                    "telur": {"kandang": 0, "busuk": 0, "segar": [{"qty": 5}]},
                },
                # Cycle 3: pakan available, hungry -> feed
                {
                    "punya": True,
                    "lantaiAktif": 1,
                    "ayam": 6,
                    "lapar": 6,
                    "pakan": 10,
                    "sisaJual": 12,
                    "harga": {"pakan": 1, "porsi": 10},
                    "telur": {"kandang": 0, "busuk": 0, "segar": [{"qty": 5}]},
                },
                # Cycle 4: all fed, sell 5 fresh eggs (sisaJual=12)
                {
                    "punya": True,
                    "lantaiAktif": 1,
                    "ayam": 6,
                    "lapar": 0,
                    "pakan": 4,
                    "sisaJual": 12,
                    "harga": {"pakan": 1, "porsi": 10},
                    "telur": {"kandang": 0, "busuk": 0, "segar": [{"qty": 5}]},
                },
            ]
        ),
        ayam_action=AsyncMock(return_value={"ok": True}),
    )
    c = _make_controller(settings, ui)

    assert await run_ayam(c) is True
    ui.ayam_action.assert_awaited_with("ambil")

    assert await run_ayam(c) is True
    ui.ayam_action.assert_awaited_with("beli", barang="pakan", qty=1)

    assert await run_ayam(c) is True
    ui.ayam_action.assert_awaited_with("pakan")

    assert await run_ayam(c) is True
    ui.ayam_action.assert_awaited_with("jual", qty=5)


@pytest.mark.asyncio
async def test_garden_and_fish_auto_sell_respects_flags(settings):
    set_auto_flag(settings.runtime_dir, "kebun", False)
    set_auto_flag(settings.runtime_dir, "ikan", False)
    set_auto_flag(settings.runtime_dir, "jual_kebun", True)
    set_auto_flag(settings.runtime_dir, "jual_ikan", True)

    ui = SimpleNamespace(
        garden_status=AsyncMock(
            return_value={
                "now": "2026-11-30T03:00:00Z",
                "gardens": [
                    {"id": "g1", "kind": "kebun", "item": "tomat", "state": "tumbuh"},
                    {"id": "k1", "kind": "kolam", "item": "lele", "state": "tumbuh"},
                ],
                "tas": [
                    {"item": "tomat", "qty": 4, "sellMilli": 250},
                    {"item": "lele", "qty": 2, "sellMilli": 500},
                ],
            }
        ),
        garden_action=AsyncMock(),
        daily_sell=AsyncMock(return_value={"ok": True}),
        pancing_status=AsyncMock(
            return_value={"ikan": [{"lemparId": "fish-1", "nama": "Kakap", "hargaMilli": 1500}]}
        ),
        pancing_sell_fish=AsyncMock(return_value={"ok": True}),
    )
    c = _make_controller(settings, ui)

    # First sell bag item (tomat)
    assert await run_garden(c) is True
    assert ui.daily_sell.await_args.args[:2] == ("tomat", 4)

    # If bag is empty, sell ocean fish
    ui.garden_status.return_value["tas"] = []
    assert await run_garden(c) is True
    ui.pancing_sell_fish.assert_awaited_once_with("fish-1")


@pytest.mark.asyncio
async def test_http_api_allows_ayam_sell_pancing(settings):
    seen = []
    bodies = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.raw_path.decode()))
        if request.method == "POST":
            import json

            bodies.append((request.url.raw_path.decode(), json.loads(request.content.decode())))
        return httpx.Response(200, json={"ok": True})

    async with (
        httpx.AsyncClient(
            base_url="https://www.kampungsebelah.com", transport=httpx.MockTransport(handler)
        ) as http_client,
        OjolHttpApi(settings.runtime_dir, client=http_client) as api,
    ):
        await api.ayam_status()
        await api.ayam_action("ambil")
        await api.ayam_action("beli", barang="kandang")
        await api.ayam_action("jual", qty=2)
        await api.daily_sell("tomat", 3, "req-1")
        await api.pancing_status()
        await api.pancing_sell_fish("fish-1")
        with pytest.raises(HttpCoreError):
            await api.request("/api/pekarangan/evil")

    assert seen == [
        ("GET", "/api/pekarangan/ayam"),
        ("POST", "/api/pekarangan/ayam"),
        ("POST", "/api/pekarangan/ayam"),
        ("POST", "/api/pekarangan/ayam"),
        ("POST", "/api/daily/sell"),
        ("GET", "/api/pancing"),
        ("POST", "/api/pancing"),
    ]
    assert bodies[0][1] == {"aksi": "ambil"}
    assert bodies[1][1]["aksi"] == "beli"
    assert bodies[1][1]["barang"] == "kandang"
    assert isinstance(bodies[1][1].get("requestId"), str) and bodies[1][1]["requestId"]
    assert bodies[2][1]["aksi"] == "jual"
    assert bodies[2][1]["qty"] == 2
    assert isinstance(bodies[2][1].get("requestId"), str) and bodies[2][1]["requestId"]


def test_ayam_setup_estimates_recommendations_and_one_click_buy(settings, monkeypatch):
    async def fake_aenter(self):
        return self

    async def fake_aexit(self, *args):
        return None

    monkeypatch.setattr(OjolHttpApi, "__aenter__", fake_aenter)
    monkeypatch.setattr(OjolHttpApi, "__aexit__", fake_aexit)
    monkeypatch.setattr(
        OjolHttpApi,
        "fetch_game_me",
        AsyncMock(return_value={"balanceMilli": 40000}),
    )
    monkeypatch.setattr(
        OjolHttpApi,
        "ayam_status",
        AsyncMock(
            return_value={
                "punya": False,
                "ayam": 0,
                "kamar": 0,
                "lantai": 0,
                "lantaiAktif": 0,
                "lantaiMaks": 4,
                "pakan": 0,
                "sisaJual": 12,
                "harga": {"kandang": 30, "ayam": 4, "pakan": 1, "porsi": 10, "jualMilli": 500},
            }
        ),
    )
    buy_mock = AsyncMock(
        return_value={
            "ayam": {
                "punya": True,
                "ayam": 1,
                "kamar": 6,
                "lantai": 1,
                "lantaiAktif": 1,
                "lantaiMaks": 4,
                "pakan": 0,
                "sisaJual": 12,
                "harga": {"kandang": 30, "ayam": 4, "pakan": 1, "porsi": 10, "jualMilli": 500},
            }
        }
    )
    monkeypatch.setattr(OjolHttpApi, "ayam_action", buy_mock)

    manager = MultiAccountService(settings)
    admin = manager.registry.web.register("web_admin", "admin-password")
    token = manager.registry.web.issue_session(admin["id"])
    owner = manager.registry.owner_for_user(admin)
    acc = manager.registry.create(owner, "Akun Test")
    manager.registry.select(owner, acc["id"])
    manager.start = AsyncMock()
    manager.close = AsyncMock()
    app = create_app(settings, service=manager)

    with TestClient(app) as client:
        client.cookies.set("ojol_web_session", token)

        setup = client.get("/api/ayam/setup")
        assert setup.status_code == 200
        data = setup.json()
        assert data["coop"]["punya"] is False
        assert data["estimates"]["pemula_6_ayam_koin"] == 55
        assert data["estimates"]["pemula_6_shortfall_koin"] == 15.0
        assert data["estimates"]["optimal_12_ayam_koin"] == 110
        assert data["recommendation"]["tiers"][1]["daily_net_koin"] == 4.8

        # Buying +1 chicken sends qty=1 strictly
        buy = client.post("/api/ayam/buy", json={"barang": "ayam"})
        assert buy.status_code == 200
        assert buy.json()["success"] is True
        buy_mock.assert_awaited_once_with("beli", barang="ayam", qty=1)
