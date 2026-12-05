"""Relay auto kebutuhan: worker server = satu-satunya logika; extension aktif = jalur request (tanpa game live)."""

import asyncio
import hashlib
import json
import re
import socket
from pathlib import Path
from typing import Any, cast

import httpx
import pytest

from app.core.models import ROOT
from app.integrations.kampung.relay import RELAY_ROUTES, RelayTransport, relay_allowed
from app.modules.extension_link import router as extension_router
from app.modules.extension_link.relay_hub import RelayConnection, RelayHub
from app.modules.worker.settings import auto_flags, game_sessions, keep_running, set_auto_flag
from app.modules.worker.supervisor import get_relay_socket_path
from tests.integration.test_extension_link import _pair, web  # noqa: F401 - fixture

UUID = "c30281d2-de01-4fdc-a7a2-20aa039112a0"


def test_relay_allowlist_only_covers_kebutuhan_routes():
    assert relay_allowed("GET", "/api/kebutuhan")
    assert relay_allowed("GET", "/api/kebutuhan?tempat=fisik")
    assert relay_allowed("POST", f"/api/shops/{UUID}/buy")
    assert relay_allowed("POST", f"/api/facilities/{UUID}/kegiatan")
    assert relay_allowed("GET", f"/api/minigame?projectId={UUID}&game=gym")
    assert not relay_allowed("POST", "/api/kebutuhan"), "metode ikut diperiksa"
    assert not relay_allowed("POST", "/api/ojol"), "aksi Ojol tidak lewat relay"
    assert not relay_allowed("GET", "/api/me/koin")
    assert not relay_allowed("GET", "/api/kebutuhan?tempat=fisik&x=1")
    assert not relay_allowed("POST", f"/api/shops/{UUID}/../buy")
    assert not relay_allowed("GET", "https://evil.example/api/kebutuhan")


def test_relay_routes_match_extension_allowlist():
    source = (ROOT / "extension/src/features/kebutuhan/relay-routes.ts").read_text()
    block = source.split("RELAY_ROUTES", 1)[1].split("];", 1)[0]
    ts_routes = re.findall(r'\["(GET|POST)",\s*String\.raw`([^`]*)`\]', block)
    assert ts_routes == list(RELAY_ROUTES)


class FakeSocket:
    """WebSocket extension palsu: membalas setiap ``req`` lewat ``responder``."""

    def __init__(self, responder):
        self.sent = []
        self.responder = responder
        self.conn: RelayConnection | None = None
        self.closed = None

    async def send_json(self, message):
        self.sent.append(message)
        if message.get("type") == "req":
            reply = self.responder(message)
            if reply is not None:
                assert self.conn is not None
                asyncio.get_running_loop().call_soon(
                    self.conn.resolve, {"id": message["id"], **reply}
                )

    async def close(self, code=1000, reason=""):
        self.closed = code


async def _hub(tmp_path, responder=None, account="acc1"):
    hub = RelayHub(get_relay_socket_path(tmp_path))
    fake = None
    if responder is not None:
        fake = FakeSocket(responder)
        fake.conn = RelayConnection(cast(Any, fake), account)
        await hub.attach(fake.conn)
    else:
        await hub.ensure_server()
    return hub, fake


def _client(hub, direct_calls):
    def direct(request):
        direct_calls.append((request.method, request.url.raw_path.decode()))
        return httpx.Response(200, json={"via": "direct"})

    transport = RelayTransport(httpx.MockTransport(direct), str(hub.socket_path), "acc1")
    return httpx.AsyncClient(base_url="https://www.kampungsebelah.com", transport=transport)


async def test_transport_uses_extension_when_online_and_direct_otherwise(tmp_path):
    seen = []

    def responder(message):
        seen.append((message["method"], message["path"], message.get("body")))
        return {
            "code": 200,
            "contentType": "application/json",
            "body": json.dumps({"via": "browser"}),
        }

    hub, _fake = await _hub(tmp_path, responder)
    direct = []
    try:
        async with _client(hub, direct) as client:
            got = await client.get("/api/kebutuhan?tempat=fisik")
            assert got.json() == {"via": "browser"}
            bought = await client.post(f"/api/shops/{UUID}/buy", json={"item": "nasi"})
            assert bought.json() == {"via": "browser"}
            ojol = await client.post("/api/ojol", json={"aksi": "cari"})
            assert ojol.json() == {"via": "direct"}, "di luar allowlist: tetap langsung"
        assert seen == [
            ("GET", "/api/kebutuhan?tempat=fisik", None),
            ("POST", f"/api/shops/{UUID}/buy", '{"item":"nasi"}'),
        ]
        assert direct == [("POST", "/api/ojol")]
    finally:
        await hub.close()


async def test_transport_falls_back_to_direct_when_extension_offline_or_hub_missing(tmp_path):
    hub, _ = await _hub(tmp_path)  # hub hidup, tidak ada extension untuk acc1
    direct = []
    try:
        async with _client(hub, direct) as client:
            assert (await client.get("/api/kebutuhan")).json() == {"via": "direct"}
    finally:
        await hub.close()
    async with _client(hub, direct) as client:  # socket sudah dihapus
        assert (await client.post(f"/api/shops/{UUID}/buy", json={})).json() == {"via": "direct"}
    assert len(direct) == 2


async def test_post_is_never_replayed_directly_when_extension_drops_mid_request(tmp_path):
    hub, fake = await _hub(tmp_path, lambda _m: None)  # extension menerima, tidak membalas
    direct = []
    try:
        async with _client(hub, direct) as client:
            task = asyncio.create_task(client.post(f"/api/shops/{UUID}/buy", json={"x": 1}))
            for _ in range(100):
                if fake.sent:
                    break
                await asyncio.sleep(0.01)
            hub.detach(fake.conn)  # tab game ditutup saat request berjalan
            with pytest.raises(httpx.ReadError):
                await task
        assert direct == [], "hasil POST belum pasti: tidak diulang lewat HTTP langsung"
    finally:
        await hub.close()


async def test_newer_extension_connection_replaces_older(tmp_path):
    hub, first = await _hub(tmp_path, lambda _m: {"code": 200, "body": "{}"})
    second = FakeSocket(lambda _m: {"code": 201, "body": "{}"})
    second.conn = RelayConnection(cast(Any, second), "acc1")
    try:
        await hub.attach(second.conn)
        assert first.closed == 4409
        reply = await hub.forward("acc1", "GET", "/api/kebutuhan", None)
        assert reply == {"status": "ok", "code": 201, "body": "{}"}
        bad = await hub.forward("acc1", "GET", "/api/me/koin", None)
        assert bad == {"status": "offline"}, "hub juga menegakkan allowlist"
    finally:
        await hub.close()


def _install_cookie(client, manager, value="first-session"):
    assert client.post("/api/control/import-cookie", json={"cookie": value}).status_code == 200
    account = client.get("/api/dashboard").json()["account"]
    directory = manager.registry.scoped_settings(manager.registry.get(account["id"])).runtime_dir
    return account["id"], directory, hashlib.sha256(value.encode()).hexdigest()


def test_extension_kebutuhan_state_and_control_share_web_settings(web):  # noqa: F811
    client, manager, _install = web
    account_id, directory, cookie_hash = _install_cookie(client, manager)
    auth = {"Authorization": f"Bearer {_pair(client)}"}

    unknown = client.post(
        "/api/extension/kebutuhan/state", headers=auth, json={"cookie_hash": "0" * 64}
    )
    assert unknown.status_code == 404
    assert (
        client.post("/api/extension/kebutuhan/state", json={"cookie_hash": cookie_hash}).status_code
        == 401
    )

    state = client.post(
        "/api/extension/kebutuhan/state", headers=auth, json={"cookie_hash": cookie_hash}
    ).json()
    assert state["account"]["id"] == account_id
    assert state["executor"] == "off" and state["relay"] is False
    assert set(state["flags"]) == {
        "makan",
        "kesehatan",
        "fisik",
        "rekreasi",
        "penampilan",
        "rumah",
        "kebersihan",
        "wc",
        "listrik",
        "bensin",
        "kendaraan",
        "kuota",
        "ojol",
    }

    off = client.post(
        "/api/extension/kebutuhan/control",
        headers=auth,
        json={"cookie_hash": cookie_hash, "action": "need", "need": "makan", "enabled": False},
    )
    assert off.status_code == 200 and off.json()["flags"]["makan"] is False
    assert auto_flags(directory)["makan"] is False, (
        "satu file setting yang juga dipakai web & worker"
    )
    listrik = client.post(
        "/api/extension/kebutuhan/control",
        headers=auth,
        json={"cookie_hash": cookie_hash, "action": "need", "need": "listrik", "enabled": True},
    )
    assert listrik.status_code == 200 and listrik.json()["flags"]["listrik"] is True
    assert auto_flags(directory)["listrik"] is True, "Auto Listrik dari extension = toggle web"
    ojol = client.post(
        "/api/extension/kebutuhan/control",
        headers=auth,
        json={"cookie_hash": cookie_hash, "action": "need", "need": "kuota", "enabled": True},
    )
    assert ojol.status_code == 200 and ojol.json()["flags"]["kuota"] is True
    assert auto_flags(directory)["kuota"] is True, "kebutuhan Ojol dari extension = toggle web"
    assert auto_flags(directory)["bensin"] is False, "kebutuhan Ojol default mati"
    readonly = client.post(
        "/api/extension/kebutuhan/control",
        headers=auth,
        json={"cookie_hash": cookie_hash, "action": "need", "need": "ojol", "enabled": True},
    )
    assert readonly.status_code == 400, "Auto Ojol web tidak diubah dari panel Kebutuhan"
    bad = client.post(
        "/api/extension/kebutuhan/control",
        headers=auth,
        json={"cookie_hash": cookie_hash, "action": "need", "need": "kerja", "enabled": True},
    )
    assert bad.status_code == 400

    stopped = client.post(
        "/api/extension/kebutuhan/control",
        headers=auth,
        json={"cookie_hash": cookie_hash, "action": "stop"},
    )
    assert stopped.status_code == 200 and stopped.json()["enabled"] is False


def test_extension_controls_keep_running_and_web_auto_ojol(web, monkeypatch):  # noqa: F811
    client, manager, _install = web
    _account_id, directory, cookie_hash = _install_cookie(client, manager)
    auth = {"Authorization": f"Bearer {_pair(client)}"}

    def control(**body):
        return client.post(
            "/api/extension/kebutuhan/control",
            headers=auth,
            json={"cookie_hash": cookie_hash, **body},
        )

    state = client.post(
        "/api/extension/kebutuhan/state", headers=auth, json={"cookie_hash": cookie_hash}
    ).json()
    assert state["keep_running"] == {"kebutuhan": True, "ojol": True}

    keep = control(action="keep", target="ojol", enabled=False)
    assert keep.status_code == 200
    assert keep.json()["keep_running"] == {"kebutuhan": True, "ojol": False}
    assert keep_running(directory)["ojol"] is False
    assert control(action="keep", target="kerja", enabled=False).status_code == 400
    assert control(action="keep", target="ojol").status_code == 400

    started = []

    async def fake_run(service, mode=None):
        started.append(mode)
        set_auto_flag(service.settings.runtime_dir, "ojol", True)
        return "ok"

    monkeypatch.setattr(extension_router, "run_auto_ojol", fake_run)
    on = control(action="ojol", enabled=True)
    assert on.status_code == 200 and on.json()["flags"]["ojol"] is True
    assert started == ["otomatis"], "Auto Ojol web dari extension = mode Otomatis"
    assert on.json()["session"] == {"kebutuhan": False, "ojol": True}, (
        "keep-running OFF: Start extension = sesi game, tidak menimpa status web"
    )
    assert "ojol" in game_sessions(directory)

    keep_on = control(action="keep", target="ojol", enabled=True)
    assert keep_on.json()["session"]["ojol"] is False, "keep-running ON: kini jalan terus di server"

    control(action="keep", target="ojol", enabled=False)
    control(action="ojol", enabled=True)
    assert "ojol" in game_sessions(directory)
    web_stop = client.post("/api/control/stop")
    assert web_stop.status_code == 200 and game_sessions(directory) == {}, (
        "Stop dari web menang atas sesi extension"
    )
    control(action="ojol", enabled=True)
    assert "ojol" in game_sessions(directory)
    off = control(action="ojol", enabled=False)
    assert off.status_code == 200 and off.json()["flags"]["ojol"] is False, "Stop selalu menang"
    assert auto_flags(directory)["ojol"] is False
    assert game_sessions(directory) == {}


def test_relay_websocket_binds_to_matching_account_and_forwards(web, settings):  # noqa: F811
    client, manager, _install = web
    account_id, _directory, cookie_hash = _install_cookie(client, manager)
    token = _pair(client)
    auth = {"Authorization": f"Bearer {token}"}

    with client.websocket_connect("/api/extension/relay") as ws:
        ws.send_json({"type": "auth", "token": token, "cookieHash": "f" * 64, "protocol": 1})
        assert ws.receive_json() == {"type": "error", "reason": "account"}

    with client.websocket_connect("/api/extension/relay") as ws:
        ws.send_json({"type": "auth", "token": "nope", "cookieHash": cookie_hash, "protocol": 1})
        assert ws.receive_json() == {"type": "error", "reason": "auth"}

    with client.websocket_connect("/api/extension/relay") as ws:
        ws.send_json({"type": "auth", "token": token, "cookieHash": cookie_hash, "protocol": 1})
        ready = ws.receive_json()
        assert ready["type"] == "ready" and ready["accountId"] == account_id
        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}

        state = client.post(
            "/api/extension/kebutuhan/state", headers=auth, json={"cookie_hash": cookie_hash}
        ).json()
        assert state["relay"] is True

        sock_path = get_relay_socket_path(Path(settings.runtime_dir))
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
            sock.connect(str(sock_path))
            request = {
                "account_id": account_id,
                "method": "GET",
                "path": "/api/kebutuhan",
                "body": None,
            }
            sock.sendall(json.dumps(request).encode() + b"\n")
            req = ws.receive_json()
            assert (
                req["type"] == "req" and req["path"] == "/api/kebutuhan" and req["method"] == "GET"
            )
            ws.send_json(
                {
                    "type": "res",
                    "id": req["id"],
                    "code": 200,
                    "contentType": "application/json",
                    "body": "{}",
                }
            )
            reply = json.loads(sock.makefile().readline())
        assert reply == {
            "status": "ok",
            "code": 200,
            "body": "{}",
            "content_type": "application/json",
        }


async def _dead_hub(tmp_path):
    """Hub yang menerima baris lalu menutup koneksi tanpa balasan (control app restart di tengah request)."""
    path = get_relay_socket_path(tmp_path)
    path.unlink(missing_ok=True)
    received = []

    async def handle(reader, writer):
        received.append(await reader.readline())
        writer.close()

    server = await asyncio.start_unix_server(handle, path=str(path))
    return server, path, received


async def test_post_sent_to_hub_is_not_replayed_when_hub_dies(tmp_path):
    server, path, received = await _dead_hub(tmp_path)
    direct = []

    def handler(request):
        direct.append(request.method)
        return httpx.Response(200, json={"via": "direct"})

    transport = RelayTransport(httpx.MockTransport(handler), str(path), "acc1")
    try:
        async with httpx.AsyncClient(
            base_url="https://www.kampungsebelah.com", transport=transport
        ) as client:
            with pytest.raises(httpx.ReadError):
                await client.post(f"/api/shops/{UUID}/buy", json={"x": 1})
            assert direct == [], "POST yang sudah terkirim ke hub tidak diulang langsung"
            got = await client.get("/api/kebutuhan")
            assert got.json() == {"via": "direct"}, (
                "GET gagal setelah terkirim: aman jatuh ke langsung"
            )
        assert len(received) == 2
    finally:
        server.close()
        await server.wait_closed()


async def test_extension_refusals_before_fetch_mean_offline(tmp_path):
    hub, _fake = await _hub(tmp_path, lambda _m: {"error": "account_changed"})
    try:
        assert await hub.forward("acc1", "POST", "/api/minigame", "{}") == {"status": "offline"}
    finally:
        await hub.close()
    hub, _fake = await _hub(tmp_path, lambda _m: {"error": "network"})
    try:
        assert await hub.forward("acc1", "POST", "/api/minigame", "{}") == {"status": "error"}
    finally:
        await hub.close()
