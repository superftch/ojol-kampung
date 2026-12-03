"""Auto Belajar tanpa bidang tersimpan, fasilitas desa baru, dan notif/cepatkan kursus."""

import json
from contextlib import closing
from unittest.mock import AsyncMock

import httpx
from starlette.testclient import TestClient

from app.integrations.kampung.http_api import OjolHttpApi
from app.main import create_app
from app.modules.gameplay.study import (
    DEFAULT_STUDY_SUBJECT,
    effective_subjects,
    format_wib,
    pending_kursus,
    run_learning,
    subjects,
    track_kursus_progress,
)
from app.modules.ledger.repository import Journal
from app.modules.notifications.repository import list_notifications
from app.modules.worker.controller import Controller
from app.modules.worker.fleet import MultiAccountService
from app.modules.worker.settings import set_auto_flag
from tests.integration.test_study import study_ui


def test_effective_subject_matches_dashboard_default(settings):
    assert subjects(settings.runtime_dir) == {"perpus": None, "kuliah": None}
    assert effective_subjects(settings.runtime_dir) == {
        "perpus": DEFAULT_STUDY_SUBJECT,
        "kuliah": DEFAULT_STUDY_SUBJECT,
    }


async def test_learning_runs_when_toggle_on_but_subject_never_saved(settings, state):
    # Toggle "study" di web hanya menyalakan flag; bidang belum pernah disimpan.
    set_auto_flag(settings.runtime_dir, "perpus", True)
    ui, status, _ = study_ui(state, "perpus")
    status["tracks"] = [{"id": DEFAULT_STUDY_SUBJECT, "next": {"library": True}, "pending": None}]
    with closing(Journal(settings.runtime_dir)) as journal:
        c = Controller(ui, settings, journal, journal.start(settings))
        c.state = state
        assert await run_learning(c)
    assert ui.study_start.await_args.args[:2] == ("perpus", DEFAULT_STUDY_SUBJECT)


async def test_unmapped_village_uses_nearest_done_facility_and_caches(settings):
    seen = []
    world = {
        "projects": [
            {"id": "far-perpus", "item": "perpustakaan-desa-t6", "state": "DONE", "x": 10, "y": 10},
            {
                "id": "near-perpus",
                "item": "perpustakaan-desa-t4",
                "state": "DONE",
                "x": 1046,
                "y": 67,
            },
            {
                "id": "wip-perpus",
                "item": "perpustakaan-desa",
                "state": "BUILDING",
                "x": 1059,
                "y": 83,
            },
            {"id": "near-univ", "item": "universitas", "state": "DONE", "x": 1046, "y": 57},
        ]
    }

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(str(request.url.raw_path.decode()))
        return httpx.Response(200, json=world)

    me = {"home": {"desa": "desa-baru", "plotId": "G46-R02", "x": 1059, "y": 83}}
    async with httpx.AsyncClient(
        base_url="https://www.kampungsebelah.com", transport=httpx.MockTransport(handler)
    ) as http_client:
        api = OjolHttpApi(settings.runtime_dir, client=http_client)
        assert await api._facilities.study_facility_id(me, "perpus") == "near-perpus"
        assert await api._facilities.study_facility_id(me, "kuliah") == "near-univ"
    assert seen == ["/api/world/plots?desa=desa-baru"]  # sekali, sisanya dari cache
    cache = json.loads((settings.runtime_dir / "study-facilities.json").read_text())
    assert cache["desa-baru:G46-R02"] == {"perpus": "near-perpus", "kuliah": "near-univ"}


async def test_known_villages_use_static_ids_without_world_fetch(settings):
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("tidak boleh fetch world untuk desa yang sudah dipetakan")

    async with httpx.AsyncClient(
        base_url="https://www.kampungsebelah.com", transport=httpx.MockTransport(handler)
    ) as http_client:
        api = OjolHttpApi(settings.runtime_dir, client=http_client)
        me = {"home": {"desa": "pulau-seberang", "plotId": "G46-R02", "x": 1059, "y": 83}}
        assert (
            await api._facilities.study_facility_id(me, "perpus")
            == "759bf76a-3758-445d-9d92-7059ad96f9ca"
        )


def _tracks(pending=None, level=0):
    return [{"id": "dagang", "level": level, "next": {"level": level + 1}, "pending": pending}]


def test_kursus_notifies_start_with_finish_time_then_completion(settings):
    pending = {"level": 1, "readyAt": "2026-12-04T01:00:00.000Z", "rushMilli": 3000, "hours": 24}
    started = track_kursus_progress(settings, _tracks(pending))
    assert started == ["🎓 Kursus Dagang ⭐1 berjalan · selesai Jum 4 Des 08.00 WIB"]
    assert track_kursus_progress(settings, _tracks(pending)) == []  # tidak spam
    done = track_kursus_progress(settings, _tracks(None, level=1))
    assert done == ["✅ Kursus Dagang selesai · sekarang ⭐1"]
    texts = [n["text"] for n in list_notifications(settings, limit=10)]
    assert started[0] in texts and done[0] in texts


def test_pending_kursus_and_wib_format():
    rows = pending_kursus(
        _tracks({"level": 2, "readyAt": "2026-12-03T17:30:00Z", "rushMilli": 1500, "hours": 24})
    )
    assert rows["dagang"]["rush_milli"] == 1500
    assert rows["dagang"]["ready_label"] == "Jum 4 Des 00.30 WIB"
    assert format_wib("bukan-waktu") is None


async def test_rush_skill_course_posts_client_payload_with_browser_headers(settings):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"ok": True})

    async with httpx.AsyncClient(
        base_url="https://www.kampungsebelah.com", transport=httpx.MockTransport(handler)
    ) as http_client:
        api = OjolHttpApi(settings.runtime_dir, client=http_client)
        await api.rush_skill_course("dagang")
    (request,) = seen
    body = json.loads(request.content)
    assert request.method == "POST" and request.url.path == "/api/skills"
    assert body["action"] == "rush" and body["track"] == "dagang" and body["requestId"]
    assert request.headers["origin"] == "https://www.kampungsebelah.com"
    assert request.headers["sec-fetch-mode"] == "cors"


def _web_client(settings, monkeypatch, me_values):
    async def fake_aenter(self):
        return self

    async def fake_aexit(self, *args):
        return None

    monkeypatch.setattr(OjolHttpApi, "__aenter__", fake_aenter)
    monkeypatch.setattr(OjolHttpApi, "__aexit__", fake_aexit)
    monkeypatch.setattr(OjolHttpApi, "fetch_game_me", AsyncMock(side_effect=me_values))
    rush = AsyncMock(return_value={"ok": True})
    monkeypatch.setattr(OjolHttpApi, "rush_skill_course", rush)
    manager = MultiAccountService(settings)
    admin = manager.registry.web.register("web_admin", "admin-password")
    token = manager.registry.web.issue_session(admin["id"])
    owner = manager.registry.owner_for_user(admin)
    acc = manager.registry.create(owner, "Akun Test")
    manager.registry.select(owner, acc["id"])
    manager.start = AsyncMock()
    manager.close = AsyncMock()
    return create_app(settings, service=manager), token, rush


def _me(pending, balance=10000, level=0):
    return {
        "balanceMilli": balance,
        "skill": {
            "course": {"priceMilli": 5000, "dailyMax": 3, "usedToday": 1},
            "tracks": _tracks(pending, level),
        },
    }


def test_kursus_status_and_rush_require_matching_price(settings, monkeypatch):
    pending = {"level": 1, "readyAt": "2026-12-04T01:00:00.000Z", "rushMilli": 3000, "hours": 24}
    app, token, rush = _web_client(
        settings,
        monkeypatch,
        [_me(pending), _me(pending), _me(pending), _me(None, level=1)],
    )
    with TestClient(app) as client:
        client.cookies.set("ojol_web_session", token)
        status = client.get("/api/kursus/status").json()
        assert status["pending"][0]["ready_label"] == "Jum 4 Des 08.00 WIB"
        assert status["pending"][0]["rush_milli"] == 3000

        stale = client.post(
            "/api/kursus/rush", json={"track": "dagang", "expected_rush_milli": 2000}
        )
        assert stale.status_code == 409
        rush.assert_not_awaited()

        ok = client.post("/api/kursus/rush", json={"track": "dagang", "expected_rush_milli": 3000})
        assert ok.status_code == 200, ok.text
        assert ok.json()["pending"] == []
        rush.assert_awaited_once_with("dagang")


def test_kursus_rush_refuses_when_balance_too_low(settings, monkeypatch):
    pending = {"level": 1, "readyAt": "2026-12-04T01:00:00.000Z", "rushMilli": 3000, "hours": 24}
    app, token, rush = _web_client(settings, monkeypatch, [_me(pending, balance=1000)])
    with TestClient(app) as client:
        client.cookies.set("ojol_web_session", token)
        res = client.post("/api/kursus/rush", json={"track": "dagang", "expected_rush_milli": 3000})
        assert res.status_code == 400
        rush.assert_not_awaited()
