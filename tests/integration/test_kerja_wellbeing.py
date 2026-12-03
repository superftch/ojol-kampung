"""Stres kerja (target Rekreasi di jam kerja), guard cuti Auto Kantor, dan tombol Ajukan cuti."""

import json
from contextlib import closing
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
from starlette.testclient import TestClient

from app.core.models import Snapshot
from app.integrations.kampung.http_api import OjolHttpApi
from app.main import create_app
from app.modules.gameplay.kerja import is_work_active_now, run_kerja
from app.modules.gameplay.kerja_wellbeing import (
    is_cuti_today,
    job_cuti,
    stres_rekreasi_threshold,
    wellbeing_payload,
)
from app.modules.ledger.repository import Journal
from app.modules.worker.controller import Controller
from app.modules.worker.fleet import MultiAccountService
from app.modules.worker.settings import set_auto_flag

# 10.00 WIB, di dalam jam kerja 08:00-16:00.
IN_HOURS = "2026-12-03T03:00:00Z"
AFTER_HOURS = "2026-12-03T12:00:00Z"


def _job(tingkat="sedang", per_jam=0.5, *, hari_ini=False, untuk="2026-12-04", **cuti):
    return {
        "id": "job-1",
        "profession": "Teller bank",
        "employerType": "PUBLIC",
        "kantor": {"status": "Masuk"},
        "jam": {"from": "08:00", "to": "16:00"},
        "stres": {"tingkat": tingkat, "label": f"Stres {tingkat}", "perJam": per_jam},
        "cutiHariIni": hari_ini,
        "cuti": {
            "hariIni": hari_ini,
            "terjadwal": [],
            "untuk": untuk,
            "alasan": None,
            "sisa": 3,
            "maks": 3,
            "perHari": 30,
            "healingKali": 2,
            **cuti,
        },
    }


def test_rekreasi_threshold_boost_only_during_work_hours():
    assert stres_rekreasi_threshold(50, _job(), in_work_hours=True) == 60
    assert stres_rekreasi_threshold(50, _job("berat", 1), in_work_hours=True) == 70
    assert stres_rekreasi_threshold(50, _job("ringan", 0), in_work_hours=True) == 50
    assert stres_rekreasi_threshold(50, _job(), in_work_hours=False) == 50
    assert stres_rekreasi_threshold(50, _job(), in_work_hours=None) == 50
    # Hari cuti: tidak ada stres kerja.
    assert stres_rekreasi_threshold(50, _job(hari_ini=True), in_work_hours=True) == 50
    assert stres_rekreasi_threshold(85, _job("berat", 1), in_work_hours=True) == 90


def test_cuti_parsing_and_today_detection():
    job = _job(terjadwal=["2026-12-04"])
    cuti = job_cuti(job)
    assert cuti is not None and cuti["untuk"] == "2026-12-04"
    assert is_cuti_today(job, date(2026, 12, 3)) is False
    assert is_cuti_today(job, date(2026, 12, 4)) is True
    assert is_cuti_today({"cutiHariIni": True}) is True
    assert is_cuti_today({}) is False


def test_wellbeing_payload_flags_wage_penalty():
    payload = wellbeing_payload(_job(), 8, base_threshold=50, in_work_hours=True)
    assert payload is not None and payload["stres"] is not None
    assert payload["rekreasi_warning"] == "penalti"
    assert payload["rekreasi_threshold"] == 60 and payload["rekreasi_boost"] == 10
    assert payload["stres"]["per_jam"] == 0.5
    low = wellbeing_payload(_job(), 15, base_threshold=50, in_work_hours=False)
    assert low is not None and low["rekreasi_warning"] == "rendah"
    assert wellbeing_payload(None, 50, base_threshold=50, in_work_hours=True) is None


def test_controller_raises_rekreasi_target_while_working(settings, state):
    working = state.model_copy(update={"job": _job(), "observed_at": IN_HOURS})
    with closing(Journal(settings.runtime_dir)) as journal:
        c = Controller(AsyncMock(), settings, journal, journal.start(settings))
        base = settings.threshold_for("rekreasi")
        assert c.need_threshold("rekreasi", working) == min(90, max(base, base + 10))
        assert c.need_threshold("makan", working) == settings.threshold_for("makan")
        off = working.model_copy(update={"observed_at": AFTER_HOURS})
        assert c.need_threshold("rekreasi", off) == base


async def test_run_kerja_pauses_on_cuti_day_without_kantor_calls(tmp_path):
    set_auto_flag(tmp_path, "ojol", False)
    set_auto_flag(tmp_path, "kerja", True)
    events = []

    class FakeUi:
        async def kantor_action(self, action, **fields):
            raise AssertionError("Tidak boleh absen/detak saat cuti")

    snap = Snapshot(
        wallet="10",
        fuel=100,
        condition=100,
        data=100,
        phase="idle",
        job=_job(hari_ini=True),
        observed_at=IN_HOURS,
    )
    c = SimpleNamespace(
        ui=FakeUi(),
        settings=SimpleNamespace(runtime_dir=tmp_path),
        observed_state=snap,
        record_event=lambda kind, msg: events.append(msg),
    )
    assert await run_kerja(c) is False
    assert c.kerja_retry_at > 0
    status = json.loads((tmp_path / "kerja-status.json").read_text())
    assert status["state"] == "Cuti" and status["cuti_date"] == "2026-12-03"
    assert len(events) == 1
    # Ojol tidak menunggu kantor di hari cuti.
    assert is_work_active_now(tmp_path, snap) is False


async def test_ajukan_cuti_posts_client_payload_with_browser_headers(settings):
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"ok": True})

    async with httpx.AsyncClient(
        base_url="https://www.kampungsebelah.com", transport=httpx.MockTransport(handler)
    ) as http_client:
        api = OjolHttpApi(settings.runtime_dir, client=http_client)
        await api.ajukan_cuti("2026-12-04")
    (request,) = seen
    assert request.method == "POST" and request.url.path == "/api/jobs/cuti"
    assert json.loads(request.content) == {"untuk": "2026-12-04"}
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
    cuti = AsyncMock(return_value={"ok": True})
    monkeypatch.setattr(OjolHttpApi, "ajukan_cuti", cuti)
    manager = MultiAccountService(settings)
    admin = manager.registry.web.register("web_admin", "admin-password")
    token = manager.registry.web.issue_session(admin["id"])
    owner = manager.registry.owner_for_user(admin)
    acc = manager.registry.create(owner, "Akun Test")
    manager.registry.select(owner, acc["id"])
    manager.start = AsyncMock()
    manager.close = AsyncMock()
    return create_app(settings, service=manager), token, cuti


def test_cuti_endpoint_requires_matching_date_then_posts_once(settings, monkeypatch):
    before = {"job": _job(), "needs": {"rekreasi": 40}}
    after = {"job": _job(terjadwal=["2026-12-04"], sisa=2), "needs": {"rekreasi": 40}}
    app, token, cuti = _web_client(settings, monkeypatch, [before, before, before, after])
    with TestClient(app) as client:
        client.cookies.set("ojol_web_session", token)
        status = client.get("/api/kerja/cuti").json()
        assert status["wellbeing"]["cuti"]["untuk"] == "2026-12-04"

        stale = client.post("/api/kerja/cuti", json={"untuk": "2026-12-05"})
        assert stale.status_code == 409
        cuti.assert_not_awaited()

        ok = client.post("/api/kerja/cuti", json={"untuk": "2026-12-04"})
        assert ok.status_code == 200, ok.text
        assert ok.json()["wellbeing"]["cuti"]["sisa"] == 2
        cuti.assert_awaited_once_with("2026-12-04")


def test_cuti_endpoint_refuses_when_quota_empty(settings, monkeypatch):
    me = {"job": _job(sisa=0, alasan="Jatah cuti habis."), "needs": {}}
    app, token, cuti = _web_client(settings, monkeypatch, [me])
    with TestClient(app) as client:
        client.cookies.set("ojol_web_session", token)
        res = client.post("/api/kerja/cuti", json={"untuk": "2026-12-04"})
        assert res.status_code == 400
        assert "habis" in res.json()["detail"]
        cuti.assert_not_awaited()
