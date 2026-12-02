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
            "clientVersion": mancing_lobby.MIN_EXTENSION_VERSION,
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

    # 3. Numpang guest connects to lobby -> langsung dapat kursi (tanpa ACC Host)
    res_join = client.post(
        f"/api/mancing-lobby/{code}/join",
        json={
            "name": "KruSiti",
            "aboard": False,
            "pos": {"x": 0, "z": -46},
            "clientVersion": mancing_lobby.MIN_EXTENSION_VERSION,
        },
    )
    assert res_join.status_code == 200
    members = res_join.json()["lobby"]["members"]
    assert len(members) == 1
    assert members[0]["name"] == "KruSiti"
    assert members[0]["accepted"] is True

    # 3b. Host invites another friend from extension after lobby opens
    res_invite = client.post(
        f"/api/mancing-lobby/{code}/invite",
        json={"name": "KruBudi"},
    )
    assert res_invite.status_code == 200
    inv_members = {m["name"]: m for m in res_invite.json()["lobby"]["members"]}
    assert inv_members["KruBudi"]["invitedByHost"] is True
    assert inv_members["KruBudi"]["accepted"] is False

    # 3c. Extension ACC sets accepted=True and heartbeats preserve it
    res_acc = client.post(
        f"/api/mancing-lobby/{code}/decide",
        json={"name": "KruSiti", "accept": True},
    )
    assert res_acc.status_code == 200
    acc_members = {m["name"]: m for m in res_acc.json()["lobby"]["members"]}
    assert acc_members["KruSiti"]["accepted"] is True

    res_hb = client.post(
        f"/api/mancing-lobby/{code}/join",
        json={
            "name": "KruSiti",
            "aboard": False,
            "pos": {"x": 0, "z": -46},
            "clientVersion": mancing_lobby.MIN_EXTENSION_VERSION,
        },
    )
    assert res_hb.status_code == 200
    hb_members = {m["name"]: m for m in res_hb.json()["lobby"]["members"]}
    assert hb_members["KruSiti"]["accepted"] is True

    # 3d. Rejecting removes member
    res_rej = client.post(
        f"/api/mancing-lobby/{code}/decide",
        json={"name": "KruBudi", "accept": False},
    )
    assert res_rej.status_code == 200
    assert [m["name"] for m in res_rej.json()["lobby"]["members"]] == ["KruSiti"]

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


def test_lobby_without_host_heartbeat_expires_in_10_seconds():
    assert mancing_lobby.LOBBY_TTL_SEC == 10.0
    client = _client()
    res_host = client.post(
        "/api/mancing-lobby/host",
        json={
            "hostName": "KaptenOrphan",
            "maxSeats": 4,
            "clientVersion": mancing_lobby.MIN_EXTENSION_VERSION,
        },
    )
    code = res_host.json()["code"]
    # Simulate > 10s elapsed without host heartbeat
    mancing_lobby._LOBBIES[code]["updated_mono"] -= 10.5
    assert client.get(f"/api/mancing-lobby/{code}").status_code == 404
    assert client.get("/api/mancing-lobby").json()["lobbies"] == []


def test_lobby_rejects_outdated_extension_version():
    client = _client()
    res_old_host = client.post(
        "/api/mancing-lobby/host",
        json={"hostName": "KaptenLama", "maxSeats": 4, "clientVersion": "2.9.0"},
    )
    assert res_old_host.status_code == 426

    res_missing_ver = client.post(
        "/api/mancing-lobby/host",
        json={"hostName": "KaptenTanpaVersi", "maxSeats": 4},
    )
    assert res_missing_ver.status_code == 426

    res_list_old = client.get("/api/mancing-lobby?v=2.9.0")
    assert res_list_old.status_code == 200
    assert res_list_old.json()["minVersion"] == mancing_lobby.MIN_EXTENSION_VERSION
    assert res_list_old.json()["versionOk"] is False


def test_accept_blocked_when_guest_seats_full():
    client = _client()
    code = client.post(
        "/api/mancing-lobby/host",
        json={
            "hostName": "KaptenPenuh",
            "maxSeats": 3,  # 2 kursi tamu
            "clientVersion": mancing_lobby.MIN_EXTENSION_VERSION,
        },
    ).json()["code"]

    for name in ("Tamu1", "Tamu2"):
        assert client.post(f"/api/mancing-lobby/{code}/decide", json={"name": name, "accept": True}).status_code == 200

    res_full = client.post(f"/api/mancing-lobby/{code}/decide", json={"name": "Tamu3", "accept": True})
    assert res_full.status_code == 409
    assert client.post(f"/api/mancing-lobby/{code}/invite", json={"name": "Tamu3"}).status_code == 409

    # Re-ACC tamu yang sudah duduk tetap boleh, dan setelah satu tamu keluar kursi kembali tersedia
    assert client.post(f"/api/mancing-lobby/{code}/decide", json={"name": "Tamu1", "accept": True}).status_code == 200
    client.post(f"/api/mancing-lobby/{code}/decide", json={"name": "Tamu2", "accept": False})
    assert client.post(f"/api/mancing-lobby/{code}/decide", json={"name": "Tamu3", "accept": True}).status_code == 200


def test_join_first_come_first_served_until_full():
    client = _client()
    code = client.post(
        "/api/mancing-lobby/host",
        json={"hostName": "KaptenCepat", "maxSeats": 3, "clientVersion": mancing_lobby.MIN_EXTENSION_VERSION},
    ).json()["code"]

    def join(name: str, aboard: bool = False):
        return client.post(
            f"/api/mancing-lobby/{code}/join",
            json={"name": name, "aboard": aboard, "clientVersion": mancing_lobby.MIN_EXTENSION_VERSION},
        )

    assert join("Cepat1").status_code == 200
    assert join("Cepat2").status_code == 200
    assert join("Telat").status_code == 409
    # Heartbeat tamu yang sudah dapat kursi tetap diterima walau lobby penuh
    assert join("Cepat1").status_code == 200
    members = {m["name"]: m for m in client.get(f"/api/mancing-lobby/{code}").json()["lobby"]["members"]}
    assert set(members) == {"Cepat1", "Cepat2"}
    assert all(m["accepted"] for m in members.values())

    client.post(f"/api/mancing-lobby/{code}/leave", json={"role": "guest", "name": "Cepat2"})
    assert join("Telat").status_code == 200
