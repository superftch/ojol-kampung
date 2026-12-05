"""Pairing extension Chrome dengan akun web, status terverifikasi, dan sinkronisasi cookie (tanpa game live)."""

import json
import time
from unittest.mock import AsyncMock

import pytest
from starlette.testclient import TestClient

from app.integrations.kampung.cookies import (
    COOKIE_NAME,
    REJECTED_MARKER,
    cookie_digest,
    parse_cookie_input,
)
from app.integrations.kampung.identity import save_profile
from app.main import create_app


@pytest.fixture
def web(settings, monkeypatch):
    async def install_fixture(scoped, payload):
        directory = scoped.runtime_dir
        directory.mkdir(parents=True, exist_ok=True)
        (directory / "http-session.json").write_text(payload)
        (directory / REJECTED_MARKER).unlink(missing_ok=True)
        cookie = json.loads(payload)["cookies"][0]["value"] if payload.startswith("{") else payload
        profile = {
            "nickname": "Akun pertama" if "first" in cookie else "Akun lain",
            "balanceMilli": 1,
        }
        save_profile(directory, profile)
        return profile

    install = AsyncMock(side_effect=install_fixture)
    monkeypatch.setattr("app.integrations.kampung.session_transfer.import_session", install)
    app = create_app(settings)
    with TestClient(app) as client:
        credentials = {"username": "web_admin", "password": "fixture-password"}
        assert client.post("/api/auth/register", json=credentials).status_code == 200
        assert client.post("/api/auth/login", json=credentials).status_code == 200
        yield client, app.state.manager, install


def _pair(client) -> str:
    start = client.post("/api/extension/pair/start").json()
    assert start["verify_path"] == "/extension/connect"
    assert len(start["user_code"]) == 9 and start["user_code"][4] == "-"
    assert client.post(
        "/api/extension/pair/poll", json={"device_code": start["device_code"]}
    ).json() == {"state": "pending"}
    approved = client.post("/api/extension/pair/approve", json={"code": start["user_code"].lower()})
    assert approved.status_code == 200
    linked = client.post("/api/extension/pair/poll", json={"device_code": start["device_code"]})
    body = linked.json()
    assert body["state"] == "linked"
    assert body["user"] == {
        "username": "web_admin",
        "name": "web_admin",
        "status": "approved",
        "verified": True,
    }
    again = client.post("/api/extension/pair/poll", json={"device_code": start["device_code"]})
    assert again.json() == {"state": "expired"}, "token hanya ditukar satu kali"
    return body["token"]


def test_pairing_issues_token_once_and_me_reports_verified(web):
    client, _manager, _install = web
    assert client.get("/extension/connect").status_code == 200
    token = _pair(client)
    auth = {"Authorization": f"Bearer {token}"}
    me = client.get("/api/extension/me", headers=auth).json()
    assert me["user"]["verified"] is True
    assert me["accounts"] == []
    assert client.get("/api/extension/me").status_code == 401
    assert client.get("/api/extension/me", headers={"Authorization": "Bearer x"}).status_code == 401
    assert client.post("/api/extension/unlink", headers=auth).status_code == 200
    assert client.get("/api/extension/me", headers=auth).status_code == 401, "token dicabut"


def test_pair_approve_requires_json_session_and_valid_code(web, settings):
    client, _manager, _install = web
    start = client.post("/api/extension/pair/start").json()
    form = client.post(
        "/api/extension/pair/approve",
        content=f"code={start['user_code']}",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert form.status_code == 415, "form lintas situs tidak bisa menyetujui pairing"
    assert client.post("/api/extension/pair/approve", json={"code": "AAAA-AAAA"}).status_code == 400
    anon = TestClient(client.app)
    assert (
        anon.post("/api/extension/pair/approve", json={"code": start["user_code"]}).status_code
        == 401
    )
    assert anon.get("/extension/connect", follow_redirects=False).status_code == 303


def test_cookie_sync_reconciles_existing_account_and_clears_rejected_session(web, monkeypatch):
    client, manager, install = web
    imported = client.post("/api/control/import-cookie", json={"cookie": "first-session"})
    assert imported.status_code == 200
    account = client.get("/api/dashboard").json()["account"]
    directory = manager.registry.scoped_settings(manager.registry.get(account["id"])).runtime_dir

    token = _pair(client)
    auth = {"Authorization": f"Bearer {token}"}
    rows = client.get("/api/extension/me", headers=auth).json()["accounts"]
    assert [(r["id"], r["nickname"], r["session"]) for r in rows] == [
        (account["id"], "Akun pertama", "ok")
    ]

    # Game menolak cookie terpasang -> penanda berisi hash cookie itu -> status expired.
    installed = parse_cookie_input((directory / "http-session.json").read_text())
    (directory / REJECTED_MARKER).write_text(json.dumps({"cookie_hash": cookie_digest(installed)}))
    assert (
        client.get("/api/extension/me", headers=auth).json()["accounts"][0]["session"] == "expired"
    )

    probe = AsyncMock(return_value={"nickname": "akun PERTAMA", "balanceMilli": 1})
    monkeypatch.setattr("app.integrations.kampung.session_transfer.probe_profile", probe)
    cookie = {
        "name": COOKIE_NAME,
        "value": "first-refreshed",
        "domain": "www.kampungsebelah.com",
        "path": "/",
        "secure": True,
        "httpOnly": True,
        "sameSite": "Lax",
        "expires": time.time() + 3600,
    }
    synced = client.post("/api/extension/cookie-sync", headers=auth, json=cookie)
    assert synced.status_code == 200, synced.text
    assert synced.json()["account_id"] == account["id"], (
        "nickname dicocokkan tanpa membedakan huruf"
    )
    assert install.await_count == 2
    assert client.get("/api/extension/me", headers=auth).json()["accounts"][0]["session"] == "ok"
    assert len(client.get("/api/accounts").json()["accounts"]) == 1, "tidak membuat akun baru"

    # Cookie sama dikirim ulang: cocok lewat cookie_hash (tanpa melihat nickname).
    probe.return_value = {"nickname": "Nama berubah", "balanceMilli": 1}
    again = client.post("/api/extension/cookie-sync", headers=auth, json=cookie)
    assert again.status_code == 200 and again.json()["account_id"] == account["id"]
    assert install.await_count == 2, (
        "cookie sama & valid: worker tidak dihentikan, sesi tidak dipasang ulang"
    )
    assert "sudah tersinkron" in again.json()["message"]
    infinite = json.dumps(cookie).replace(str(cookie["expires"]), "1e999")
    rejected = client.post(
        "/api/extension/cookie-sync",
        headers={**auth, "Content-Type": "application/json"},
        content=infinite,
    )
    assert rejected.status_code == 400, "expires tak hingga ditolak validasi, bukan 500"


def test_cookie_sync_rejects_unregistered_game_account_and_foreign_cookie(web, monkeypatch):
    client, _manager, install = web
    assert (
        client.post("/api/control/import-cookie", json={"cookie": "first-session"}).status_code
        == 200
    )
    token = _pair(client)
    auth = {"Authorization": f"Bearer {token}"}
    probe = AsyncMock(return_value={"nickname": "Orang lain", "balanceMilli": 1})
    monkeypatch.setattr("app.integrations.kampung.session_transfer.probe_profile", probe)
    cookie = {
        "name": COOKIE_NAME,
        "value": "other-session",
        "domain": "www.kampungsebelah.com",
        "path": "/",
        "secure": True,
        "httpOnly": True,
    }
    missing = client.post("/api/extension/cookie-sync", headers=auth, json=cookie)
    assert missing.status_code == 404
    assert "belum terdaftar" in missing.json()["detail"]
    assert install.await_count == 1, "tidak ada akun yang diubah"
    assert len(client.get("/api/accounts").json()["accounts"]) == 1

    wrong = client.post(
        "/api/extension/cookie-sync", headers=auth, json={**cookie, "name": "other"}
    )
    assert wrong.status_code == 400
    assert client.post("/api/extension/cookie-sync", json=cookie).status_code == 401


def test_pairing_is_capped_per_client_and_tokens_die_with_password_recovery(web):
    client, manager, _install = web
    token = _pair(client)
    auth = {"Authorization": f"Bearer {token}"}
    for _ in range(3):
        assert client.post("/api/extension/pair/start").status_code == 200
    assert client.post("/api/extension/pair/start").status_code == 429, "batas per klien"
    assert client.get("/api/extension/me", headers=auth).status_code == 200
    manager.registry.web.recover_password("web_admin", "fixture-password-2")
    assert client.get("/api/extension/me", headers=auth).status_code == 401, (
        "pemulihan password mencabut token extension"
    )


def test_cookie_sync_conflict_does_not_leak_other_owner_account_name(web, monkeypatch):
    client, manager, _install = web
    assert (
        client.post("/api/control/import-cookie", json={"cookie": "first-session"}).status_code
        == 200
    )
    token = _pair(client)
    auth = {"Authorization": f"Bearer {token}"}
    # Cookie yang sama sudah terikat ke akun pemilik lain.
    manager.registry.set_owner_access(999, enabled=True)
    other = manager.registry.create(999, "Rahasia orang lain")
    manager.registry.bind_cookie(other["id"], cookie_digest({"cookies": [{"value": "stolen"}]}))
    probe = AsyncMock(return_value={"nickname": "Akun pertama", "balanceMilli": 1})
    monkeypatch.setattr("app.integrations.kampung.session_transfer.probe_profile", probe)
    cookie = {
        "name": COOKIE_NAME,
        "value": "stolen",
        "domain": "www.kampungsebelah.com",
        "path": "/",
        "secure": True,
        "httpOnly": True,
    }
    res = client.post("/api/extension/cookie-sync", headers=auth, json=cookie)
    assert res.status_code == 409
    assert "Rahasia" not in res.text


def test_connected_extensions_listed_with_label_and_revocable(web):
    client, _manager, _install = web
    start = client.post("/api/extension/pair/start").json()
    client.post("/api/extension/pair/approve", json={"code": start["user_code"]})
    chrome_mac = (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    )
    linked = client.post(
        "/api/extension/pair/poll",
        json={"device_code": start["device_code"]},
        headers={"User-Agent": chrome_mac},
    ).json()
    second = _pair(client)
    rows = client.get("/api/extension/tokens").json()["extensions"]
    assert len(rows) == 2
    assert {r["label"] for r in rows} >= {"Chrome · macOS"}
    assert all(set(r) == {"id", "label", "created_at", "last_used_at"} for r in rows), "tanpa token"
    mac = next(r for r in rows if r["label"] == "Chrome · macOS")

    form = client.post(
        "/api/extension/tokens/revoke",
        content=f"id={mac['id']}",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    assert form.status_code == 415
    assert client.post("/api/extension/tokens/revoke", json={"id": "0" * 16}).status_code == 404
    assert client.post("/api/extension/tokens/revoke", json={"id": mac["id"]}).status_code == 200
    first_auth = {"Authorization": f"Bearer {linked['token']}"}
    second_auth = {"Authorization": f"Bearer {second}"}
    assert client.get("/api/extension/me", headers=first_auth).status_code == 401
    assert client.get("/api/extension/me", headers=second_auth).status_code == 200

    revoked = client.post("/api/extension/tokens/revoke", json={"all": True})
    assert revoked.json()["revoked"] == 1
    assert client.get("/api/extension/me", headers=second_auth).status_code == 401
    assert client.get("/api/extension/tokens").json()["extensions"] == []


def test_login_returns_to_connect_page_only_for_whitelisted_next(web):
    client, _manager, _install = web
    anon = TestClient(client.app)
    redirect = anon.get("/extension/connect", follow_redirects=False)
    assert redirect.headers["location"] == "/login?next=/extension/connect"
    page = anon.get("/login?next=/extension/connect").text
    assert 'name="next" value="/extension/connect"' in page
    assert 'name="next"' not in anon.get("/login?next=https://evil.example/").text

    form = {"username": "web_admin", "password": "fixture-password"}
    ok = anon.post(
        "/api/auth/login", data={**form, "next": "/extension/connect"}, follow_redirects=False
    )
    assert ok.headers["location"] == "/extension/connect"
    evil = TestClient(client.app).post(
        "/api/auth/login", data={**form, "next": "//evil.example/"}, follow_redirects=False
    )
    assert evil.headers["location"] == "/", "bukan open redirect"
    wrong = TestClient(client.app).post(
        "/api/auth/login",
        data={**form, "password": "salah-password", "next": "/extension/connect"},
        follow_redirects=False,
    )
    assert wrong.headers["location"].endswith("&next=%2Fextension%2Fconnect")


def test_auto_connect_link_requires_same_network_and_falls_back_to_code(web):
    client, manager, _install = web
    start = client.post("/api/extension/pair/start").json()
    link = start["link_path"]
    assert link.startswith("/extension/connect?pair=") and "device_code" not in link

    anon = TestClient(client.app)
    redirected = anon.get(link, follow_redirects=False)
    assert redirected.status_code == 303
    assert redirected.headers["location"].startswith("/login?next=/extension/connect%3Fpair%3D"), (
        "login membawa link kembali"
    )
    page = client.get(link)
    assert page.status_code == 200 and 'data-pair="' + link.split("=", 1)[1] + '"' in page.text
    assert 'data-pair=""' in client.get("/extension/connect?pair=" + "x" * 32).text, (
        "link asing diabaikan"
    )

    token = link.split("=", 1)[1]
    links = client.app.state.extension_links
    with manager.registry.db() as db:
        db.execute("UPDATE extension_pairings SET client='203.0.113.9'")
    other = client.post("/api/extension/pair/approve", json={"link": token})
    assert other.status_code == 409, "jaringan berbeda: wajib ketik kode"
    with manager.registry.db() as db:
        db.execute("UPDATE extension_pairings SET client='testclient'")
    assert client.post("/api/extension/pair/approve", json={"link": token}).status_code == 200
    assert client.post("/api/extension/pair/approve", json={"link": token}).status_code == 400, (
        "sekali pakai"
    )
    linked = client.post(
        "/api/extension/pair/poll", json={"device_code": start["device_code"]}
    ).json()
    assert linked["state"] == "linked"
    assert links.link_pairing(token) is None

    # Kode tetap berfungsi dan mematikan link pairing yang sama.
    again = client.post("/api/extension/pair/start").json()
    assert (
        client.post("/api/extension/pair/approve", json={"code": again["user_code"]}).status_code
        == 200
    )
    assert (
        client.post(
            "/api/extension/pair/approve", json={"link": again["link_path"].split("=", 1)[1]}
        ).status_code
        == 400
    )


def test_login_next_allows_only_connect_link_shape():
    from app.modules.auth.router import safe_next

    assert safe_next("/extension/connect") == "/extension/connect"
    assert safe_next("/extension/connect?pair=" + "a" * 32) == "/extension/connect?pair=" + "a" * 32
    assert safe_next("/extension/connect?pair=" + "a" * 32 + "&x=//evil") == ""
    assert safe_next("https://evil.example/extension/connect") == ""
