import json
from pathlib import Path

import httpx

from app.core.storage import write_private
from app.integrations.kampung.http_api import ORIGIN, OjolHttpApi, ensure_browser_identity


def test_browser_identity_creation_and_persistence(tmp_path):
    account_dir = tmp_path / "account_1"
    identity_file = account_dir / "browser-identity.json"

    assert not identity_file.exists()
    api1 = OjolHttpApi(account_dir)
    assert identity_file.is_file()

    saved_data = json.loads(identity_file.read_text())
    assert saved_data["user_agent"] == api1.browser_identity["user_agent"]
    assert "sec_ch_ua" in saved_data
    assert "sec_ch_ua_platform" in saved_data
    assert "sec_ch_ua_mobile" in saved_data

    # Re-instantiating must load the exact same identity
    api2 = OjolHttpApi(account_dir)
    assert api2.browser_identity == api1.browser_identity


def test_browser_identity_custom_profile_honored(tmp_path):
    account_dir = tmp_path / "account_custom"
    account_dir.mkdir(parents=True)
    custom_profile = {
        "user_agent": "Mozilla/5.0 (CustomBrowser/1.0)",
        "sec_ch_ua": '"CustomBrowser";v="1"',
        "sec_ch_ua_mobile": "?0",
        "sec_ch_ua_platform": '"CustomOS"',
    }
    write_private(account_dir / "browser-identity.json", custom_profile)

    api = OjolHttpApi(account_dir)
    assert api.browser_identity["user_agent"] == "Mozilla/5.0 (CustomBrowser/1.0)"
    assert api.browser_identity["sec_ch_ua_platform"] == '"CustomOS"'


def test_ensure_browser_identity_deterministic_fallback():
    # If a path cannot be written, deterministic fallback still returns consistent identity
    path = Path("/nonexistent/readonly/path/test_account")
    ident1 = ensure_browser_identity(path)
    ident2 = ensure_browser_identity(path)
    assert ident1 == ident2
    assert "user_agent" in ident1


def test_browser_headers_match_chrome_fetch_and_stay_stable(tmp_path):
    api = OjolHttpApi(tmp_path / "account_headers")
    identity = api.browser_identity

    first = api.browser_headers("/api/ojol")
    for _ in range(20):
        # Browser sungguhan tidak mengacak header di tengah sesi.
        assert api.browser_headers("/api/ojol") == first

    assert first["User-Agent"] == identity["user_agent"]
    assert first["sec-ch-ua"] == identity["sec_ch_ua"]
    assert first["sec-ch-ua-platform"] == identity["sec_ch_ua_platform"]
    # fetch(path, {cache: "no-store"}) dari helper api() game.
    assert first["Accept"] == "*/*"
    assert first["Cache-Control"] == "no-cache"
    assert first["Pragma"] == "no-cache"
    assert first["Priority"] == "u=1, i"
    assert first["Referer"] == f"{ORIGIN}/kampung"
    assert "Origin" not in first  # Chrome tidak mengirim Origin untuk GET same-origin

    post = api.browser_headers("/api/ojol", "POST")
    assert post["Origin"] == ORIGIN
    assert post["Accept-Language"] == first["Accept-Language"]

    # Accept-Language stabil per identitas, juga setelah objek dibuat ulang.
    assert OjolHttpApi(tmp_path / "account_headers").accept_language == api.accept_language


def test_browser_headers_endpoint_specific(tmp_path):
    api = OjolHttpApi(tmp_path / "account_endpoints")

    html_headers = api.browser_headers("/kampung")
    assert "text/html" in html_headers["Accept"]
    assert html_headers["Sec-Fetch-Dest"] == "document"
    assert html_headers["Sec-Fetch-Mode"] == "navigate"
    assert "Priority" not in html_headers

    script_headers = api.browser_headers("/_next/static/chunks/app.js")
    assert script_headers["Accept"] == "*/*"
    assert script_headers["Sec-Fetch-Dest"] == "script"
    assert script_headers["Sec-Fetch-Mode"] == "no-cors"
    assert "Priority" not in script_headers

    image_headers = api.browser_headers("/api/cek-manusia?k=abc&m=1")
    assert image_headers["Sec-Fetch-Dest"] == "image"
    assert image_headers["Sec-Fetch-Mode"] == "no-cors"
    assert image_headers["Accept"].startswith("image/")
    assert "Origin" not in image_headers

    api_headers = api.browser_headers("/api/game/me")
    assert api_headers["Sec-Fetch-Dest"] == "empty"
    assert api_headers["Sec-Fetch-Mode"] == "cors"
    assert "Priority" in api_headers


async def test_request_sends_browser_headers_and_keeps_static_ua(tmp_path):
    account_dir = tmp_path / "account_req"
    requests_captured = []

    def handle(request):
        requests_captured.append(request)
        return httpx.Response(200, json={"ok": True})

    client = httpx.AsyncClient(base_url=ORIGIN, transport=httpx.MockTransport(handle))
    api = OjolHttpApi(account_dir, client=client)

    # Perform multiple requests to allowed endpoints
    await api.request("/api/time")
    await api.request("/api/realtime/token")
    await api.request("/api/time")

    assert len(requests_captured) == 3

    static_ua = api.browser_identity["user_agent"]
    static_ch = api.browser_identity["sec_ch_ua"]

    for req in requests_captured:
        assert req.headers["User-Agent"] == static_ua
        assert req.headers["sec-ch-ua"] == static_ch
        assert req.headers["Sec-Fetch-Site"] == "same-origin"
        assert "Origin" not in req.headers  # GET; default client tidak menyisipkan Origin
        assert req.headers["Referer"] == f"{ORIGIN}/kampung"
        assert "Accept" in req.headers
        assert "Accept-Language" in req.headers
        assert "Priority" in req.headers


def test_generated_sec_ch_ua_matches_real_chrome_grease():
    from app.integrations.kampung.http_api import chrome_sec_ch_ua

    # Nilai nyata Chrome 129/130/131 (profil lama yang terbukti lolos).
    assert (
        chrome_sec_ch_ua(129) == '"Google Chrome";v="129", "Not=A?Brand";v="8", "Chromium";v="129"'
    )
    assert (
        chrome_sec_ch_ua(130) == '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"'
    )
    assert (
        chrome_sec_ch_ua(131, "Microsoft Edge")
        == '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"'
    )


def test_profiles_are_recent_and_varied():
    from datetime import date

    from app.integrations.kampung.http_api import browser_profiles, current_chrome_major

    today = date(2026, 12, 3)
    newest = current_chrome_major(today)
    profiles = browser_profiles(today)
    assert newest == 155
    assert len({p["user_agent"] for p in profiles}) == len(profiles) >= 12
    assert {p["sec_ch_ua_platform"] for p in profiles} == {'"Windows"', '"macOS"', '"Linux"'}
    assert any("Edg/" in p["user_agent"] for p in profiles)
    for profile in profiles:
        assert f"Chrome/{newest - 3}." not in profile["user_agent"]


def test_stale_saved_identity_upgrades_version_keeping_platform(tmp_path):
    from datetime import date

    from app.integrations.kampung.http_api import chrome_profile, ensure_browser_identity

    account = tmp_path / "stale"
    account.mkdir()
    write_private(account / "browser-identity.json", chrome_profile(130, "macOS"))
    upgraded = ensure_browser_identity(account, today=date(2026, 12, 3))
    assert "Chrome/155.0.0.0" in upgraded["user_agent"]
    assert upgraded["sec_ch_ua_platform"] == '"macOS"'
    assert json.loads((account / "browser-identity.json").read_text()) == upgraded


async def test_waf_script_rejection_rotates_identity_and_retries_get(tmp_path):
    account = tmp_path / "waf"
    seen = []

    def handle(request):
        seen.append(request.headers["user-agent"])
        if len(seen) == 1:
            return httpx.Response(
                403,
                json={"error": {"code": "SCRIPT", "message": "Peramban ini tidak dikenali."}},
            )
        return httpx.Response(200, json={"ok": True})

    client = httpx.AsyncClient(base_url=ORIGIN, transport=httpx.MockTransport(handle))
    api = OjolHttpApi(account, client=client)
    assert await api.request("/api/time") == {"ok": True}
    assert len(seen) == 2 and seen[0] != seen[1]
    saved = json.loads((account / "browser-identity.json").read_text())
    assert saved["user_agent"] == seen[1]
    assert seen[0] in saved["rejected_user_agents"]
    # Profil yang ditolak tidak dipakai lagi setelah restart.
    assert OjolHttpApi(account).browser_identity["user_agent"] == seen[1]


async def test_waf_script_rejection_never_replays_post(tmp_path):
    import pytest

    from app.core.exceptions import HttpCoreError

    calls = []

    def handle(request):
        calls.append(request.method)
        return httpx.Response(403, json={"error": {"code": "SCRIPT"}})

    client = httpx.AsyncClient(base_url=ORIGIN, transport=httpx.MockTransport(handle))
    api = OjolHttpApi(tmp_path / "waf-post", client=client)
    with pytest.raises(HttpCoreError) as rejected:
        await api.request("/api/pekarangan/ayam", {"aksi": "pakan"})
    assert rejected.value.category == "rejected"
    assert calls == ["POST"]
