from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest
from starlette.testclient import TestClient

from app.core.exceptions import HttpCoreError
from app.integrations.kampung.http_api import OjolHttpApi
from app.main import create_app
from app.modules.land.sniper import (
    load_land_sniper_config,
    load_land_sniper_state,
    run_land_sniper_once,
    save_land_sniper_config,
)
from app.modules.worker.fleet import MultiAccountService


def _setup_authenticated_client(settings):
    manager = MultiAccountService(settings)
    admin = manager.registry.web.register("web_admin", "admin-password")
    token = manager.registry.web.issue_session(admin["id"])
    owner = manager.registry.owner_for_user(admin)
    acc = manager.registry.create(owner, "Akun Test")
    manager.registry.select(owner, acc["id"])
    manager.start = AsyncMock()
    manager.close = AsyncMock()
    app = create_app(settings, service=manager)
    return app, token


@pytest.mark.asyncio
async def test_land_sniper_scan_blocks_buys_closest_available_plot(tmp_path):
    save_land_sniper_config(
        tmp_path,
        {
            "enabled": True,
            "mode": "scan_blocks",
            "blocks": ["K39", "K40"],
            "with_house": False,
            "preferred_size": 1,
            "max_price_milli": 50000,
            "min_balance_after_milli": 5000,
            "auto_stop_on_success": True,
        },
    )

    api = SimpleNamespace(
        fetch_game_me=AsyncMock(
            return_value={
                "balanceMilli": 60000,
                "home": {"plotId": "K39-R01", "block": "K39", "x": 10, "y": 10},
            }
        ),
        fetch_world_plots=AsyncMock(
            return_value=[
                {"id": "K39-R02", "k": "R", "s": "O", "x": 11, "y": 10},
                {"id": "K40-R09", "k": "R", "s": "A", "x": 30, "y": 30},
                {"id": "K39-R08", "k": "R", "s": "A", "x": 12, "y": 10},
                {"id": "K39-U01", "k": "U", "s": "A", "x": 10, "y": 11},
            ]
        ),
        fetch_house_land_options=AsyncMock(
            return_value={
                "requirements": [{"ok": True, "label": "Warga aktif"}],
                "options": [
                    {
                        "size": 1,
                        "plotIds": ["K39-R08"],
                        "landMilli": 25000,
                        "houseMilli": 20000,
                    }
                ],
            }
        ),
        buy_house_land=AsyncMock(return_value={"ok": True}),
    )

    res = await run_land_sniper_once(tmp_path, api=api)
    assert res["sniped"] is True
    api.fetch_house_land_options.assert_awaited_once_with("K39-R08")
    api.buy_house_land.assert_awaited_once()
    call_args = api.buy_house_land.await_args
    assert call_args.args[0] == ["K39-R08"]
    assert call_args.kwargs["with_house"] is False

    cfg = load_land_sniper_config(tmp_path)
    st = load_land_sniper_state(tmp_path)
    assert cfg["enabled"] is False
    assert st["snipes_count"] == 1
    assert st["last_sniped_land"]["plot_ids"] == ["K39-R08"]
    assert st["last_sniped_land"]["price_milli"] == 25000


@pytest.mark.asyncio
async def test_land_sniper_specific_plot_respects_balance_and_max_price(tmp_path):
    save_land_sniper_config(
        tmp_path,
        {
            "enabled": True,
            "mode": "specific_plot",
            "target_plot_id": "K39-R08",
            "with_house": True,
            "preferred_size": 1,
            "max_price_milli": 50000,
            "min_balance_after_milli": 10000,
        },
    )

    api = SimpleNamespace(
        fetch_game_me=AsyncMock(return_value={"balanceMilli": 50000, "home": {}}),
        fetch_house_land_options=AsyncMock(
            return_value={
                "requirements": [{"ok": True, "label": "Syarat"}],
                "options": [
                    {
                        "size": 1,
                        "plotIds": ["K39-R08"],
                        "landMilli": 25000,
                        "houseMilli": 20000,
                    }
                ],
            }
        ),
        buy_house_land=AsyncMock(),
    )

    # 50000 - 45000 = 5000 < min_balance_after_milli (10000) -> should NOT buy
    res = await run_land_sniper_once(tmp_path, api=api)
    assert res["sniped"] is False
    api.buy_house_land.assert_not_awaited()


@pytest.mark.asyncio
async def test_land_sniper_watches_occupied_plots_until_evicted(tmp_path):
    save_land_sniper_config(
        tmp_path,
        {
            "enabled": True,
            "mode": "specific_plot",
            "target_plot_id": "K39-R08, K39-R09",
            "with_house": False,
            "preferred_size": 1,
            "auto_stop_on_success": True,
        },
    )

    api = SimpleNamespace(
        fetch_game_me=AsyncMock(return_value={"balanceMilli": 80000, "home": {}}),
        fetch_house_land_options=AsyncMock(
            side_effect=[
                # Check 1: both plots are still occupied
                HttpCoreError("Kavling masih ditempati", category="rejected"),
                HttpCoreError("Kavling masih ditempati", category="rejected"),
                # Check 2: K39-R08 still occupied, K39-R09 evicted (gusur) -> available!
                HttpCoreError("Kavling masih ditempati", category="rejected"),
                {
                    "requirements": [{"ok": True, "label": "Syarat"}],
                    "options": [
                        {"size": 1, "plotIds": ["K39-R09"], "landMilli": 25000, "houseMilli": 20000}
                    ],
                },
            ]
        ),
        buy_house_land=AsyncMock(return_value={"ok": True}),
    )

    # First run: still occupied -> schedules retry, no error state
    res1 = await run_land_sniper_once(tmp_path, api=api)
    assert res1["sniped"] is False
    assert res1["state"]["last_error"] is None
    assert "tergusur" in res1["message"]

    # Second run: K39-R09 evicted -> buys immediately!
    res2 = await run_land_sniper_once(tmp_path, api=api)
    assert res2["sniped"] is True
    assert api.buy_house_land.await_args.args[0] == ["K39-R09"]


@pytest.mark.asyncio
async def test_land_sniper_expand_home_purchases_residential_zone(tmp_path):
    save_land_sniper_config(
        tmp_path,
        {
            "enabled": True,
            "mode": "expand_home",
            "preferred_size": 1,
            "auto_stop_on_success": True,
        },
    )

    api = SimpleNamespace(
        fetch_game_me=AsyncMock(
            return_value={"balanceMilli": 80000, "home": {"plotId": "K39-R01", "block": "K39"}}
        ),
        fetch_land_expansion=AsyncMock(
            return_value={
                "zones": [
                    {
                        "kind": "RESIDENTIAL",
                        "open": True,
                        "requirements": [{"ok": True, "label": "Rumah ada"}],
                        "options": [
                            {"size": 1, "shape": "1x1", "plotIds": ["K39-R02"], "priceMilli": 30000}
                        ],
                    }
                ]
            }
        ),
        purchase_land_expansion=AsyncMock(return_value={"ok": True}),
    )

    res = await run_land_sniper_once(tmp_path, api=api)
    assert res["sniped"] is True
    api.purchase_land_expansion.assert_awaited_once()
    assert api.purchase_land_expansion.await_args.args[0] == ["K39-R02"]


@pytest.mark.asyncio
async def test_http_api_allows_land_endpoints_and_blocks_unknown(settings):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.raw_path.decode()))
        return httpx.Response(200, json={"ok": True})

    async with (
        httpx.AsyncClient(
            base_url="https://www.kampungsebelah.com", transport=httpx.MockTransport(handler)
        ) as http_client,
        OjolHttpApi(settings.runtime_dir, client=http_client) as api,
    ):
        await api.request("/api/world/sisa-kavling")
        await api.request("/api/land")
        await api.request("/api/houses/land?plotId=K39-R08")
        await api.request(
            "/api/houses/land",
            {"plotIds": ["K39-R08"], "withHouse": False, "requestId": "req-1"},
        )
        await api.request(
            "/api/land/purchase",
            {"kind": "RESIDENTIAL", "plotIds": ["K39-R02"], "idempotencyKey": "req-2"},
        )
        with pytest.raises(HttpCoreError):
            await api.request("/api/houses/land/evil")

    assert seen == [
        ("GET", "/api/world/sisa-kavling"),
        ("GET", "/api/land"),
        ("GET", "/api/houses/land?plotId=K39-R08"),
        ("POST", "/api/houses/land"),
        ("POST", "/api/land/purchase"),
    ]


def test_land_sniper_web_routes_and_dashboard_tab(settings, monkeypatch):
    async def fake_aenter(self):
        return self

    async def fake_aexit(self, *args):
        return None

    monkeypatch.setattr(OjolHttpApi, "__aenter__", fake_aenter)
    monkeypatch.setattr(OjolHttpApi, "__aexit__", fake_aexit)
    monkeypatch.setattr(
        OjolHttpApi,
        "fetch_sisa_kavling",
        AsyncMock(
            return_value={
                "total": 1000,
                "free": 0,
                "full": True,
                "low": False,
                "regions": [
                    {"id": "utara", "name": "Desa Utara", "open": True, "free": 0, "total": 500}
                ],
            }
        ),
    )
    monkeypatch.setattr(
        OjolHttpApi,
        "fetch_game_me",
        AsyncMock(
            return_value={
                "balanceMilli": 50000,
                "home": {"plotId": "K39-R01", "block": "K39", "x": 10, "y": 10},
            }
        ),
    )
    monkeypatch.setattr(OjolHttpApi, "fetch_world_plots", AsyncMock(return_value=[]))

    app, token = _setup_authenticated_client(settings)
    with TestClient(app) as client:
        client.cookies.set("ojol_web_session", token)

        dash = client.get("/")
        assert dash.status_code == 200
        assert "tab-land" in dash.text
        assert "Sniper Beli Tanah" in dash.text

        sisa = client.get("/api/land-sniper/sisa-kavling")
        assert sisa.status_code == 200
        assert sisa.json()["sisa_kavling"]["full"] is True

        status = client.get("/api/land-sniper")
        assert status.status_code == 200
        assert status.json()["config"]["enabled"] is False

        upd = client.post(
            "/api/land-sniper",
            json={
                "enabled": True,
                "mode": "scan_blocks",
                "blocks": ["K39"],
                "with_house": False,
                "preferred_size": 1,
                "interval_seconds": 10,
            },
        )
        assert upd.status_code == 200
        body = upd.json()
        assert body["success"] is True
        assert body["config"]["enabled"] is True
        assert body["config"]["blocks"] == ["K39"]

        run_now = client.post("/api/land-sniper/run")
        assert run_now.status_code == 200
        assert run_now.json()["success"] is True


def test_land_sniper_auto_formats_address_inputs():
    from app.modules.land.sniper import normalize_land_sniper_config

    cfg_blocks = normalize_land_sniper_config(
        {
            "mode": "scan_blocks",
            "blocks": [
                "Gang P13-1 No. 10 · Blok P13 No. 10",
                "Gang L40-3 No. 5 · Blok L40 No. 5",
                "k39-r08",
            ],
        }
    )
    assert cfg_blocks["blocks"] == ["P13", "L40", "K39"]

    cfg_plots = normalize_land_sniper_config(
        {
            "mode": "specific_plot",
            "target_plot_id": (
                "Gang P13-1 No. 10 · Blok P13 No. 10, "
                "Gang L40-3 No. 5 · Blok L40 No. 5, "
                "K22-U07"
            ),
        }
    )
    assert cfg_plots["target_plot_id"] == "P13-R10, L40-R05, K22-U07"
