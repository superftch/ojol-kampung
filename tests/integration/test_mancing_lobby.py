"""Integration tests for Mancing Crew Host Lobby API endpoints."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.web import mancing_lobby


def _client() -> TestClient:
    mancing_lobby._LOBBIES.clear()
    app = FastAPI()
    app.include_router(mancing_lobby.router)
    return TestClient(app)


def test_host_join_list_and_leave_lobby():
    client = _client()

    # 1. Pilot creates a host lobby
    res_host = client.post(
        "/api/mancing-lobby/host",
        json={
            "hostName": "KaptenBudi",
            "shipName": "Kapal Nelayan",
            "maxSeats": 4,
            "status": "berlayar",
            "spot": {"x": 12, "z": -500},
            "passengers": [],
        },
    )
    assert res_host.status_code == 200
    body = res_host.json()
    assert body["ok"] is True
    code = body["code"]
    assert len(code) == 5
    assert body["lobby"]["hostName"] == "KaptenBudi"
    assert body["lobby"]["spot"] == {"x": 12, "z": -500}

    # 2. List active lobbies
    res_list = client.get("/api/mancing-lobby")
    assert res_list.status_code == 200
    assert len(res_list.json()["lobbies"]) == 1
    assert res_list.json()["lobbies"][0]["code"] == code

    # 3. Numpang guest connects to lobby
    res_join = client.post(
        f"/api/mancing-lobby/{code}/join",
        json={"name": "KruSiti", "aboard": False, "pos": {"x": 0, "z": -46}},
    )
    assert res_join.status_code == 200
    members = res_join.json()["lobby"]["members"]
    assert len(members) == 1
    assert members[0]["name"] == "KruSiti"

    # 4. Guest leaves lobby
    res_leave_guest = client.post(
        f"/api/mancing-lobby/{code}/leave",
        json={"role": "guest", "name": "KruSiti"},
    )
    assert res_leave_guest.status_code == 200
    assert res_leave_guest.json()["closed"] is False
    assert res_leave_guest.json()["lobby"]["members"] == []

    # 5. Host closes lobby
    res_leave_host = client.post(
        f"/api/mancing-lobby/{code}/leave",
        json={"role": "host"},
    )
    assert res_leave_host.status_code == 200
    assert res_leave_host.json()["closed"] is True
    assert client.get(f"/api/mancing-lobby/{code}").status_code == 404
