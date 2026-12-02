"""Integration tests for Mancing Crew Host Lobby API endpoints."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.web import mancing_lobby

VER = mancing_lobby.MIN_EXTENSION_VERSION


def _client() -> TestClient:
    mancing_lobby._LOBBIES.clear()
    mancing_lobby._GRAVEYARD.clear()
    mancing_lobby._SUBSCRIBERS.clear()
    mancing_lobby._WS_IDENTITY.clear()
    mancing_lobby._WS_ALIVE.clear()
    mancing_lobby._RATE.clear()
    app = FastAPI()
    app.include_router(mancing_lobby.router)
    return TestClient(app)


def _host(client: TestClient, name: str = "Kapten", max_seats: int = 4, **extra):
    res = client.post(
        "/api/mancing-lobby/host",
        json={"hostName": name, "maxSeats": max_seats, "clientVersion": VER, **extra},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    return body["code"], body["hostToken"]


def _join(client: TestClient, code: str, name: str, token: str | None = None, **extra):
    payload = {"name": name, "clientVersion": VER, **extra}
    if token:
        payload["memberToken"] = token
    return client.post(f"/api/mancing-lobby/{code}/join", json=payload)


def _members_of(body: dict) -> dict[str, dict]:
    return {m["name"]: m for m in body["lobby"]["members"]}


def _members_now(code: str) -> dict[str, dict]:
    lob = mancing_lobby._LOBBIES[code]
    snap = mancing_lobby._serialize_lobby(lob, mancing_lobby._now(), private=True)
    return {m["name"]: m for m in snap["members"]}


def test_host_join_list_and_leave_lobby():
    client = _client()
    code, host_token = _host(
        client, "KaptenBudi", shipName="Kapal Nelayan", status="berlayar", spot={"x": 12, "z": -500}
    )
    assert len(code) == 5
    assert len(host_token) >= 20

    # Daftar publik tidak membagikan posisi Host/tamu
    listed = client.get("/api/mancing-lobby").json()["lobbies"]
    assert [lob["code"] for lob in listed] == [code]
    assert "spot" not in listed[0]

    res_join = _join(client, code, "KruSiti", pos={"x": 0, "z": -46})
    assert res_join.status_code == 200
    body = res_join.json()
    siti_token = body["memberToken"]
    assert body["lobby"]["spot"] == {"x": 12, "z": -500}  # peserta melihat posisi
    assert _members_of(body)["KruSiti"]["accepted"] is True
    assert "pos" not in client.get("/api/mancing-lobby").json()["lobbies"][0]["members"][0]

    # Nama dipakai tanpa/dengan token yang salah ditolak (tanpa beda huruf besar/kecil)
    assert _join(client, code, "krusiti").status_code == 403
    assert _join(client, code, "KruSiti", "x" * 30).status_code == 403
    assert _join(client, code, "KruSiti", siti_token).status_code == 200

    # Host mengundang (wajib hostToken)
    assert (
        client.post(f"/api/mancing-lobby/{code}/invite", json={"name": "KruBudi"}).status_code
        == 403
    )
    res_invite = client.post(
        f"/api/mancing-lobby/{code}/invite", json={"name": "KruBudi", "hostToken": host_token}
    )
    assert res_invite.status_code == 200
    budi = _members_of(res_invite.json())["KruBudi"]
    assert budi["invitedByHost"] is True
    assert budi["accepted"] is False

    # Tamu keluar sendiri wajib memberToken
    res_no_token = client.post(
        f"/api/mancing-lobby/{code}/leave", json={"role": "guest", "name": "KruSiti"}
    )
    assert res_no_token.status_code == 403
    res_leave_guest = client.post(
        f"/api/mancing-lobby/{code}/leave",
        json={"role": "guest", "name": "KruSiti", "memberToken": siti_token},
    )
    assert res_leave_guest.status_code == 200
    assert list(_members_now(code)) == ["KruBudi"]

    # Hanya Host pemegang token yang bisa menutup lobby
    assert client.post(f"/api/mancing-lobby/{code}/leave", json={"role": "host"}).status_code == 403
    res_close = client.post(
        f"/api/mancing-lobby/{code}/leave", json={"role": "host", "hostToken": host_token}
    )
    assert res_close.json()["closed"] is True
    assert client.get(f"/api/mancing-lobby/{code}").status_code == 404


def test_host_code_cannot_be_hijacked():
    client = _client()
    code, host_token = _host(client, "KaptenAsli")
    res = client.post(
        "/api/mancing-lobby/host",
        json={"code": code, "hostName": "Pembajak", "clientVersion": VER},
    )
    assert res.status_code == 403
    assert client.get(f"/api/mancing-lobby/{code}").json()["lobby"]["hostName"] == "KaptenAsli"
    res_ok = client.post(
        "/api/mancing-lobby/host",
        json={
            "code": code,
            "hostToken": host_token,
            "hostName": "KaptenAsli",
            "clientVersion": VER,
        },
    )
    assert res_ok.status_code == 200


def test_expired_lobby_is_restored_with_guests_within_grace():
    assert mancing_lobby.LOBBY_TTL_SEC == 10.0
    client = _client()
    code, host_token = _host(client, "KaptenOrphan")
    guest_token = _join(client, code, "TamuSetia").json()["memberToken"]

    mancing_lobby._LOBBIES[code]["updated_mono"] -= 10.5
    assert client.get(f"/api/mancing-lobby/{code}").status_code == 404
    assert client.get("/api/mancing-lobby").json()["lobbies"] == []
    assert code in mancing_lobby._GRAVEYARD

    # Host refresh: kembali dengan token yang sama -> tamu masih ada
    res = client.post(
        "/api/mancing-lobby/host",
        json={
            "code": code,
            "hostToken": host_token,
            "hostName": "KaptenOrphan",
            "clientVersion": VER,
        },
    )
    assert res.status_code == 200
    assert _members_of(res.json())["TamuSetia"]["accepted"] is True
    assert _join(client, code, "TamuSetia", guest_token).status_code == 200


def test_lobby_recreated_after_server_restart_keeps_tokens():
    client = _client()
    code, host_token = _host(client, "KaptenRestart")
    guest_token = _join(client, code, "TamuRestart").json()["memberToken"]

    mancing_lobby._LOBBIES.clear()  # simulasi server restart
    mancing_lobby._GRAVEYARD.clear()
    res = client.post(
        "/api/mancing-lobby/host",
        json={
            "code": code,
            "hostToken": host_token,
            "hostName": "KaptenRestart",
            "clientVersion": VER,
        },
    )
    assert res.json()["code"] == code
    rejoin = _join(client, code, "TamuRestart", guest_token)
    assert rejoin.status_code == 200
    assert rejoin.json()["memberToken"] == guest_token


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
    assert res_list_old.json()["minVersion"] == VER
    assert res_list_old.json()["versionOk"] is False


def test_lobby_compat_uses_protocol_not_extension_version():
    client = _client()
    # Rilis extension apa pun (patch/minor/major) dengan protokol yang sama tetap boleh memakai lobby
    for ver in ("2.18.1", "2.19.0", "3.0.0"):
        res = client.post(
            "/api/mancing-lobby/host",
            json={
                "hostName": f"Kapten{ver}",
                "maxSeats": 2,
                "clientVersion": ver,
                "clientProtocol": mancing_lobby.LOBBY_PROTOCOL_VERSION,
            },
        )
        assert res.status_code == 200, ver
    # Protokol menentukan, bukan angka versi extension
    res_old_proto = client.post(
        "/api/mancing-lobby/host",
        json={
            "hostName": "KaptenProtoLama",
            "maxSeats": 2,
            "clientVersion": "9.9.9",
            "clientProtocol": 0,
        },
    )
    assert res_old_proto.status_code == 426
    listing = client.get(
        f"/api/mancing-lobby?v=2.18.5&p={mancing_lobby.LOBBY_PROTOCOL_VERSION}"
    ).json()
    assert listing["versionOk"] is True
    assert listing["minProtocol"] == mancing_lobby.MIN_LOBBY_PROTOCOL
    with client.websocket_connect("/api/mancing-lobby/ws/ABCDE?v=9.0.0&p=0") as ws:
        assert ws.receive_json()["status"] == 426


def test_join_queue_is_first_come_first_served():
    client = _client()
    code, host_token = _host(client, "KaptenCepat", max_seats=3)  # 2 kursi tamu

    t1 = _join(client, code, "Cepat1").json()["memberToken"]
    _join(client, code, "Cepat2")
    telat = _join(client, code, "Telat")
    assert telat.status_code == 200
    telat_token = telat.json()["memberToken"]
    m = _members_of(telat.json())
    assert m["Telat"]["waiting"] is True
    assert m["Telat"]["accepted"] is False
    assert m["Telat"]["queuePos"] == 1
    _join(client, code, "Telat2")
    assert _members_now(code)["Telat2"]["queuePos"] == 2

    # Heartbeat tamu yang sudah duduk tetap diterima walau penuh
    assert _join(client, code, "Cepat1", t1).status_code == 200

    # Satu tamu keluar -> antrean terdepan otomatis dapat kursi
    client.post(
        f"/api/mancing-lobby/{code}/leave",
        json={"role": "guest", "name": "Cepat1", "memberToken": t1},
    )
    members = _members_now(code)
    assert members["Telat"]["accepted"] is True
    assert members["Telat"]["waiting"] is False
    assert members["Telat2"]["waiting"] is True
    assert members["Telat2"]["queuePos"] == 1
    assert _join(client, code, "Telat", telat_token).status_code == 200

    # Undang Host saat penuh tetap ditolak
    res_invite = client.post(
        f"/api/mancing-lobby/{code}/invite", json={"name": "Baru", "hostToken": host_token}
    )
    assert res_invite.status_code == 409


def test_kick_is_sticky_until_host_invites_again():
    client = _client()
    code, host_token = _host(client, "KaptenTegas")
    token = _join(client, code, "Nakal").json()["memberToken"]

    res_kick = client.post(
        f"/api/mancing-lobby/{code}/decide",
        json={"name": "nakal", "accept": False, "hostToken": host_token},
    )
    assert res_kick.status_code == 200
    assert _members_of(res_kick.json()) == {}
    # Heartbeat berikutnya tidak mengambil kursi lagi
    assert _join(client, code, "Nakal", token).status_code == 403
    assert _join(client, code, "Nakal").status_code == 403

    # Tanpa hostToken tidak bisa mengeluarkan orang
    res_fake = client.post(f"/api/mancing-lobby/{code}/decide", json={"name": "x", "accept": False})
    assert res_fake.status_code == 403

    client.post(
        f"/api/mancing-lobby/{code}/invite", json={"name": "Nakal", "hostToken": host_token}
    )
    assert _join(client, code, "Nakal").status_code == 200


def test_aboard_claim_requires_host_passenger_list():
    client = _client()
    code, _host_token = _host(client, "KaptenJeli", max_seats=2)  # 1 kursi tamu
    _join(client, code, "Duduk")
    sneaky = _join(client, code, "Penyusup", aboard=True)
    assert sneaky.status_code == 200
    m = _members_of(sneaky.json())
    assert m["Penyusup"]["aboard"] is False
    assert m["Penyusup"]["waiting"] is True


def _ws_url(code: str, token: str, ver: str = VER) -> str:
    return f"/api/mancing-lobby/ws/{code}?v={ver}&token={token}"


def test_websocket_pushes_lobby_updates_and_handles_heartbeats():
    client = _client()
    code, host_token = _host(client, "KaptenWs", max_seats=3)
    guest_token = _join(client, code, "TamuWs").json()["memberToken"]

    with client.websocket_connect(_ws_url(code, host_token)) as host_ws:
        first = host_ws.receive_json()
        assert first["type"] == "lobby"
        assert first["lobby"]["code"] == code

        with client.websocket_connect(_ws_url(code, guest_token)) as guest_ws:
            assert guest_ws.receive_json()["type"] == "lobby"

            # Join REST dari pemain lain -> semua peserta menerima push
            _join(client, code, "Lain1")
            pushed = host_ws.receive_json()
            assert [m["name"] for m in pushed["lobby"]["members"]] == ["TamuWs", "Lain1"]
            guest_ws.receive_json()

            # Heartbeat tamu lewat WebSocket
            guest_ws.send_json(
                {
                    "type": "join",
                    "reqId": 1,
                    "payload": {"name": "TamuWs", "memberToken": guest_token, "clientVersion": VER},
                }
            )
            result = guest_ws.receive_json()
            assert result["type"] == "result"
            assert result["ok"] is True
            assert result["reqId"] == 1
            # Heartbeat tanpa perubahan tidak disiarkan ke Host (pesan berikutnya Host = hasil miliknya)

            # Tamu tidak boleh mengirim heartbeat Host
            guest_ws.send_json({"type": "host", "reqId": 2, "payload": {"hostName": "x"}})
            assert guest_ws.receive_json()["status"] == 400

            # Heartbeat Host lewat WebSocket
            host_ws.send_json(
                {
                    "type": "host",
                    "reqId": 3,
                    "payload": {
                        "hostName": "KaptenWs",
                        "hostToken": host_token,
                        "status": "mancing",
                        "maxSeats": 3,
                        "clientVersion": VER,
                    },
                }
            )
            host_result = host_ws.receive_json()
            assert host_result["ok"] is True
            assert host_result["data"]["code"] == code
            assert guest_ws.receive_json()["lobby"]["status"] == "mancing"

            guest_ws.send_json({"type": "ping", "reqId": 5})
            assert guest_ws.receive_json() == {"type": "pong", "reqId": 5}

            # Host menutup lobby -> tamu menerima 'closed'
            client.post(
                f"/api/mancing-lobby/{code}/leave", json={"role": "host", "hostToken": host_token}
            )
            closed = guest_ws.receive_json()
            assert closed["type"] == "closed"
            assert closed["code"] == code


def test_websocket_requires_participant_token_and_notifies_kick():
    client = _client()
    code, host_token = _host(client, "KaptenAman")
    guest_token = _join(client, code, "TamuDitendang").json()["memberToken"]

    with client.websocket_connect(_ws_url(code, "salah" * 6)) as ws:
        assert ws.receive_json()["status"] == 403

    with client.websocket_connect(_ws_url(code, guest_token)) as guest_ws:
        guest_ws.receive_json()
        client.post(
            f"/api/mancing-lobby/{code}/decide",
            json={"name": "TamuDitendang", "accept": False, "hostToken": host_token},
        )
        assert guest_ws.receive_json() == {"type": "kicked", "code": code}


def test_websocket_connection_keeps_hidden_host_alive():
    client = _client()
    code, host_token = _host(client, "KaptenTabTersembunyi")
    with client.websocket_connect(_ws_url(code, host_token)) as host_ws:
        host_ws.receive_json()
        mancing_lobby._LOBBIES[code]["updated_mono"] -= 30
        assert client.get(f"/api/mancing-lobby/{code}").status_code == 200


def test_websocket_rejects_outdated_version():
    client = _client()
    with client.websocket_connect("/api/mancing-lobby/ws/ABCDE?v=1.0.0") as ws:
        msg = ws.receive_json()
        assert msg["type"] == "error"
        assert msg["status"] == 426


def test_snapshot_rev_only_changes_when_content_changes():
    client = _client()
    code, host_token = _host(client, "KaptenRev")
    base = {"hostName": "KaptenRev", "maxSeats": 4, "clientVersion": VER}
    first = client.post(
        "/api/mancing-lobby/host", json={**base, "code": code, "hostToken": host_token}
    )
    lobby_id, rev = first.json()["lobby"]["lobbyId"], first.json()["lobby"]["rev"]
    assert lobby_id and rev >= 1
    same = client.post(
        "/api/mancing-lobby/host", json={**base, "code": code, "hostToken": host_token}
    )
    assert same.json()["lobby"]["rev"] == rev, "heartbeat identik tidak menaikkan rev"
    changed = client.post(
        "/api/mancing-lobby/host",
        json={**base, "code": code, "hostToken": host_token, "status": "jemput"},
    )
    assert changed.json()["lobby"]["rev"] == rev + 1
    assert changed.json()["lobby"]["lobbyId"] == lobby_id


def test_meet_point_and_speed_are_private():
    client = _client()
    code, host_token = _host(client, "KaptenTemu")
    _join(client, code, "TamuCepat", speed=7.3, pos={"x": 10, "z": -300})
    res = client.post(
        "/api/mancing-lobby/host",
        json={
            "code": code,
            "hostToken": host_token,
            "hostName": "KaptenTemu",
            "clientVersion": VER,
            "meet": {"x": 12.4, "z": -350.6, "name": "TamuCepat"},
        },
    )
    private = res.json()["lobby"]
    assert private["meet"] == {"x": 12, "z": -351, "name": "TamuCepat"}
    assert _members_of(res.json())["TamuCepat"]["speed"] == 7.5
    public = client.get(f"/api/mancing-lobby/{code}").json()["lobby"]
    assert "meet" not in public
    assert "speed" not in public["members"][0]


def test_websocket_protocol2_authenticates_with_first_message():
    client = _client()
    code, host_token = _host(client, "KaptenAuth")
    url = f"/api/mancing-lobby/ws/{code}?v={VER}&p=2"
    with client.websocket_connect(url) as ws:
        ws.send_json({"type": "auth", "token": host_token})
        assert ws.receive_json()["type"] == "lobby"
    with client.websocket_connect(url) as ws:
        ws.send_json({"type": "auth", "token": "salah" * 6})
        assert ws.receive_json()["status"] == 403


def test_rate_limit_blocks_lobby_spam(monkeypatch):
    client = _client()
    monkeypatch.setitem(mancing_lobby.RATE_LIMITS, "create", (2, 60.0))
    _host(client, "Spam1")
    _host(client, "Spam2")
    res = client.post("/api/mancing-lobby/host", json={"hostName": "Spam3", "clientVersion": VER})
    assert res.status_code == 429


def test_max_lobbies_cap(monkeypatch):
    client = _client()
    monkeypatch.setattr(mancing_lobby, "MAX_LOBBIES", 1)
    _host(client, "Satu")
    res = client.post("/api/mancing-lobby/host", json={"hostName": "Dua", "clientVersion": VER})
    assert res.status_code == 429


def test_ws_alive_index_tracks_connections():
    client = _client()
    code, host_token = _host(client, "KaptenIndex")
    with client.websocket_connect(_ws_url(code, host_token)) as ws:
        ws.receive_json()
        assert mancing_lobby._ws_alive(code, "host")
    assert not mancing_lobby._ws_alive(code, "host")
    assert mancing_lobby._WS_ALIVE == {}
