"""API extension Chrome: pairing akun web, status akun terverifikasi, dan sinkronisasi cookie sesi game.

Autentikasi extension memakai header ``Authorization: Bearer <token>`` (token dari pairing), bukan cookie web.
Persetujuan pairing memakai sesi web biasa dan hanya menerima JSON (form lintas situs tidak bisa mengirimnya).
"""

import json
from contextlib import nullcontext
from typing import Annotated
from urllib.parse import quote_plus

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field

from app.integrations.kampung import session_transfer
from app.integrations.kampung.cookies import COOKIE_NAME, DOMAIN, cookie_digest
from app.integrations.kampung.identity import cached_profile
from app.modules.extension_link.service import ExtensionLinks, device_label
from app.modules.worker.maintenance import held_window
from app.web.deps import (
    WebContext,
    client_ip,
    get_ctx,
    get_current_user,
    require_user,
    resolve_account_service,
)
from app.web.html import connect_extension_html
from app.web.payloads import is_json_request, read_json

router = APIRouter()


class PairPoll(BaseModel):
    device_code: str = Field(default="", max_length=128, repr=False)


class PairApprove(BaseModel):
    code: str = Field(default="", max_length=32)


class TokenRevoke(BaseModel):
    id: str = Field(default="", max_length=32)
    all: bool = False


class SyncCookie(BaseModel):
    """Cookie sesi game dari chrome.cookies (hanya field yang dibutuhkan; divalidasi session_cookie)."""

    name: str = Field(max_length=64)
    value: str = Field(max_length=8192, repr=False)
    domain: str = Field(max_length=64)
    path: str = Field(max_length=16)
    secure: bool
    httpOnly: bool
    sameSite: str | None = Field(default=None, max_length=16)
    expires: float | None = Field(default=None, allow_inf_nan=False, ge=0, le=4_102_444_800)


def get_links(request: Request, ctx: Annotated[WebContext, Depends(get_ctx)]) -> ExtensionLinks:
    if not ctx.registry:
        raise HTTPException(503, "Registry belum siap")
    links = getattr(request.app.state, "extension_links", None)
    if links is None:
        ctx.registry.web  # noqa: B018 - memastikan tabel web_users ada (FK token)
        links = request.app.state.extension_links = ExtensionLinks(ctx.registry)
    return links


def _bearer(request: Request) -> str:
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    return token.strip() if scheme.lower() == "bearer" else ""


def require_extension_user(
    request: Request, links: Annotated[ExtensionLinks, Depends(get_links)]
) -> dict:
    user = links.user_for_token(_bearer(request))
    if not user:
        raise HTTPException(401, "Extension belum terhubung atau token dicabut")
    return user


def _verified(user: dict) -> bool:
    return user.get("status") == "approved"


def _session_state(summary: dict) -> str:
    if not summary.get("has_cookie"):
        return "missing"
    return "ok" if summary.get("cookie_valid") else "expired"


def _account_rows(ctx: WebContext, user: dict) -> list[dict]:
    registry = ctx.registry
    owner = registry.owner_for_user(user)
    rows = []
    if not registry.allowed(owner):
        return rows
    for account in registry.list(owner):
        try:
            service = resolve_account_service(ctx, user, account_id=account["id"])
        except ValueError:
            continue
        summary = service.summary() if service else {}
        profile = cached_profile(registry.scoped_settings(account).runtime_dir)
        rows.append(
            {
                "id": account["id"],
                "name": account["name"],
                "nickname": profile["nickname"] if profile else None,
                "session": _session_state(summary),
                "running": bool(summary.get("active")),
            }
        )
    return rows


# --- Pairing ---------------------------------------------------------------------------------------


@router.post("/api/extension/pair/start")
async def pair_start(request: Request, links: Annotated[ExtensionLinks, Depends(get_links)]):
    try:
        pairing = links.start_pairing(client_ip(request))
    except RuntimeError as exc:
        raise HTTPException(429, str(exc)) from None
    return {**pairing, "verify_path": "/extension/connect"}


@router.post("/api/extension/pair/poll")
async def pair_poll(request: Request, links: Annotated[ExtensionLinks, Depends(get_links)]):
    body = await read_json(request, PairPoll)
    state, token = links.poll(body.device_code, device_label(request.headers.get("user-agent", "")))
    if state != "linked" or token is None:
        return {"state": state}
    user = links.user_for_token(token)
    return {"state": "linked", "token": token, "user": _public(user)}


@router.get("/extension/connect", response_class=HTMLResponse)
async def connect_page(user: Annotated[dict | None, Depends(get_current_user)]):
    if not user:
        return RedirectResponse("/login?next=/extension/connect", status_code=303)
    if not _verified(user):
        return RedirectResponse(
            "/login?error=" + quote_plus("Akun Anda sedang menunggu persetujuan admin."),
            status_code=303,
        )
    return connect_extension_html(user)


@router.get("/api/extension/tokens")
async def list_tokens(
    user: Annotated[dict, Depends(require_user)],
    links: Annotated[ExtensionLinks, Depends(get_links)],
):
    return {"extensions": links.list_tokens(user["id"])}


@router.post("/api/extension/tokens/revoke")
async def revoke_token(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    links: Annotated[ExtensionLinks, Depends(get_links)],
):
    if not is_json_request(request):
        raise HTTPException(415, "Gunakan halaman Extension")
    body = await read_json(request, TokenRevoke)
    if body.all:
        return {"success": True, "revoked": links.revoke_all(user["id"])}
    if not links.revoke_id(user["id"], body.id):
        raise HTTPException(404, "Extension tidak ditemukan")
    return {"success": True, "revoked": 1}


@router.post("/api/extension/pair/approve")
async def pair_approve(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    links: Annotated[ExtensionLinks, Depends(get_links)],
):
    if not is_json_request(request):
        raise HTTPException(415, "Gunakan halaman Connect extension")
    if user.get("impersonating"):
        raise HTTPException(403, "Pairing extension hanya untuk pemilik akun")
    body = await read_json(request, PairApprove)
    if not links.approve(body.code, user["id"]):
        raise HTTPException(
            400, "Kode tidak valid atau kedaluwarsa. Mulai ulang Connect di extension."
        )
    return {"success": True}


# --- Status & sinkronisasi -------------------------------------------------------------------------


def _public(user: dict | None) -> dict | None:
    if not user:
        return None
    return {
        "username": user.get("username"),
        "name": user.get("name"),
        "status": user.get("status"),
        "verified": _verified(user),
    }


@router.get("/api/extension/me")
async def extension_me(
    user: Annotated[dict, Depends(require_extension_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    accounts = _account_rows(ctx, user) if _verified(user) else []
    return {"user": _public(user), "accounts": accounts}


@router.post("/api/extension/unlink")
async def extension_unlink(
    request: Request,
    _user: Annotated[dict, Depends(require_extension_user)],
    links: Annotated[ExtensionLinks, Depends(get_links)],
):
    links.revoke(_bearer(request))
    return {"success": True}


def _match_account(registry, owner: int, digest: str, nickname: str) -> dict | None:
    """Rekonsiliasi: cookie_hash yang sama > nickname profil tersimpan > satu-satunya akun draf tanpa sesi."""
    accounts = registry.list(owner)
    with registry.db() as db:
        same = db.execute(
            "SELECT id FROM accounts WHERE cookie_hash=? AND owner=? AND archived=0",
            (digest, owner),
        ).fetchone()
    if same:
        match = next((a for a in accounts if a["id"] == same["id"]), None)
        return {**match, "cookie_match": True} if match else None
    wanted = nickname.casefold()
    by_name = []
    drafts = []
    for account in accounts:
        directory = registry.scoped_settings(account).runtime_dir
        profile = cached_profile(directory)
        if profile and profile["nickname"].casefold() == wanted:
            by_name.append(account)
        elif not profile and not (directory / "http-session.json").is_file():
            drafts.append(account)
    if len(by_name) == 1:
        return by_name[0]
    if not by_name and len(drafts) == 1:
        return drafts[0]
    return None


@router.post("/api/extension/cookie-sync")
async def cookie_sync(
    request: Request,
    user: Annotated[dict, Depends(require_extension_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    if not _verified(user):
        raise HTTPException(403, "Akun web belum disetujui admin")
    body = await read_json(request, SyncCookie)
    if body.name != COOKIE_NAME or body.domain not in {DOMAIN, "." + DOMAIN.removeprefix("www.")}:
        raise HTTPException(400, "Bukan cookie sesi KampungSebelah")
    cookie = {
        "name": COOKIE_NAME,
        "value": body.value,
        "domain": DOMAIN,
        "path": body.path,
        "secure": body.secure,
        "httpOnly": body.httpOnly,
    }
    if body.sameSite in {"Strict", "Lax", "None"}:
        cookie["sameSite"] = body.sameSite
    if body.expires is not None and body.expires > 0:
        cookie["expires"] = int(body.expires)
    try:
        payload = {"cookies": [session_transfer.session_cookie(cookie)]}
    except ValueError:
        raise HTTPException(400, "Cookie sesi game tidak valid") from None

    registry = ctx.registry
    owner = registry.owner_for_user(user)
    if not registry.allowed(owner):
        raise HTTPException(403, "Akses akun game belum aktif. Hubungi admin.")
    # Direktori probe (dan identitas browser) per pemilik, bukan satu untuk semua pengguna.
    probe_dir = ctx.settings.runtime_dir / "extension-probe" / str(owner)
    try:
        profile = await session_transfer.probe_profile(probe_dir, payload, env=ctx.settings.env)
    except Exception:
        raise HTTPException(
            400,
            "Sesi game di browser ini tidak valid. Login ulang di KampungSebelah lalu coba lagi.",
        ) from None

    digest = cookie_digest(payload)
    async with ctx.manager.lock if ctx.manager else nullcontext():
        account = _match_account(registry, owner, digest, profile["nickname"])
        if not account:
            raise HTTPException(
                404,
                f"Akun game '{profile['nickname']}' belum terdaftar di web. Tambahkan akun di dashboard web dulu.",
            )
        try:
            service = ctx.manager.service(account["id"]) if ctx.manager else ctx.service
        except ValueError:
            raise HTTPException(403, "Akun game tidak tersedia.") from None
        async with service.lock:
            if maintenance := held_window(service.maintenance_file):
                raise HTTPException(503, maintenance.message())
            try:
                registry.check_cookie(account["id"], payload)
            except ValueError:
                # Jangan membocorkan nama akun milik pengguna lain.
                raise HTTPException(409, "Cookie ini sudah terhubung ke akun game lain.") from None
            if account.get("cookie_match") and service.summary().get("cookie_valid"):
                # Cookie yang sama dan masih valid: tidak perlu menghentikan worker / memasang ulang.
                return {
                    "success": True,
                    "account_id": account["id"],
                    "nickname": profile["nickname"],
                    "message": f"Cookie '{profile['nickname']}' sudah tersinkron.",
                }
            try:
                await service.stop_worker()
                installed = await session_transfer.import_session(
                    service.settings, json.dumps(payload)
                )
                registry.bind_cookie(account["id"], digest)
                service.access.revoke()
            except Exception:
                raise HTTPException(400, "Verifikasi sesi gagal. Coba lagi.") from None
    return {
        "success": True,
        "account_id": account["id"],
        "nickname": installed["nickname"],
        "message": f"Cookie '{installed['nickname']}' tersinkron. Jalankan worker lagi dari dashboard.",
    }
