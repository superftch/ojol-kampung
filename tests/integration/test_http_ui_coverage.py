"""Worker gameplay hanya boleh memanggil c.ui.<x> yang benar-benar ada di HttpUI.

Gameplay memakai guard `hasattr(c.ui, "...")`; bila wrapper HttpUI hilang, fitur mati
diam-diam di produksi meski toggle Auto nyala (kasus Auto Ayam/Jual Telur/Jual Kebun).
"""

import ast
import re

import httpx
import pytest

from app.core.models import ROOT
from app.integrations.kampung.http_api import OjolHttpApi
from app.modules.worker.ui import HttpUI

UI_CALL = re.compile(r"\b(?:c|self|controller)\.ui\.([a-zA-Z_]\w*)")
UI_HASATTR = re.compile(r"(?:hasattr|getattr)\(\s*(?:c|self|controller)\.ui\s*,\s*\"(\w+)\"")

# Atribut non-method atau fitur yang sengaja belum disambungkan ke HttpUI.
NOT_WRAPPED = {
    "ojol_failure_error",  # di-reset via hasattr; hanya ada di UI lain
}


def _used_ui_members() -> set[str]:
    used: set[str] = set()
    for path in (ROOT / "app/modules").rglob("*.py"):
        text = path.read_text()
        used |= set(UI_CALL.findall(text)) | set(UI_HASATTR.findall(text))
    return used


def _http_ui_methods() -> set[str]:
    tree = ast.parse((ROOT / "app/modules/worker/ui.py").read_text())
    for node in tree.body:
        if isinstance(node, ast.ClassDef) and node.name == "HttpUI":
            members = {
                item.name
                for item in node.body
                if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef))
            }
            # Atribut yang di-assign HttpUI (mis. self.last_navigation di preview_shops).
            for sub in ast.walk(node):
                if (
                    isinstance(sub, ast.Attribute)
                    and isinstance(sub.ctx, ast.Store)
                    and isinstance(sub.value, ast.Name)
                    and sub.value.id == "self"
                ):
                    members.add(sub.attr)
            return members
    raise AssertionError("HttpUI tidak ditemukan")


def test_http_ui_wraps_every_member_used_by_worker():
    missing = _used_ui_members() - _http_ui_methods() - NOT_WRAPPED
    assert not missing, f"HttpUI belum membungkus: {sorted(missing)}"


def test_http_ui_wrappers_delegate_to_existing_api_methods():
    """Wrapper `self.api.<x>(...)` wajib menunjuk method OjolHttpApi yang ada (anti typo)."""
    tree = ast.parse((ROOT / "app/modules/worker/ui.py").read_text())
    called: set[str] = set()
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Attribute)
            and isinstance(node.value, ast.Attribute)
            and node.value.attr == "api"
            and isinstance(node.value.value, ast.Name)
            and node.value.value.id == "self"
        ):
            called.add(node.attr)
    instance_attrs = {"client"}  # diisi di OjolHttpApi.__init__, bukan method
    missing = sorted(
        name for name in called if name not in instance_attrs and not hasattr(OjolHttpApi, name)
    )
    assert not missing, f"HttpUI memanggil method OjolHttpApi yang tidak ada: {missing}"


@pytest.mark.asyncio
async def test_http_ui_pekarangan_requests_use_browser_header_template(settings):
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"ok": True})

    async with httpx.AsyncClient(
        base_url="https://www.kampungsebelah.com", transport=httpx.MockTransport(handler)
    ) as http_client:
        api = OjolHttpApi(settings.runtime_dir, client=http_client)
        ui = HttpUI(settings, api=api)
        await ui.ayam_status()
        await ui.ayam_action("pakan")
        await ui.ayam_action("beli", barang="pakan", qty=1)
        await ui.daily_sell("sayur", 2, "req-1")
        await ui.pancing_status()
        await ui.pancing_sell_fish("lempar-1")

    identity = api.browser_identity
    assert [r.url.path for r in seen] == [
        "/api/pekarangan/ayam",
        "/api/pekarangan/ayam",
        "/api/pekarangan/ayam",
        "/api/daily/sell",
        "/api/pancing",
        "/api/pancing",
    ]
    for request in seen:
        h = request.headers
        assert h["user-agent"] == identity["user_agent"]
        assert h["sec-ch-ua"] == identity["sec_ch_ua"]
        assert h["sec-ch-ua-mobile"] == identity["sec_ch_ua_mobile"]
        assert h["sec-ch-ua-platform"] == identity["sec_ch_ua_platform"]
        assert h["sec-fetch-site"] == "same-origin"
        assert h["sec-fetch-mode"] == "cors"
        assert h["sec-fetch-dest"] == "empty"
        if request.method == "GET":
            assert "origin" not in h
        else:
            assert h["origin"] == "https://www.kampungsebelah.com"
            assert h["content-type"] == "application/json"
        assert h["referer"] == "https://www.kampungsebelah.com/kampung"
        assert h["accept"] == "*/*"
        assert h["cache-control"] == "no-cache"
        assert h["pragma"] == "no-cache"
        assert h["priority"] == "u=1, i"
        assert h["accept-language"] == api.accept_language
