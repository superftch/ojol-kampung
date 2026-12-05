"""API extension Chrome: pairing akun web, status akun terverifikasi, dan sinkronisasi cookie sesi game.

Autentikasi extension memakai header ``Authorization: Bearer <token>`` (token dari pairing), bukan cookie web.
Persetujuan pairing memakai sesi web biasa dan hanya menerima JSON (form lintas situs tidak bisa mengirimnya).
"""

import asyncio
import contextlib
import json
import re
import time
from contextlib import nullcontext
from typing import Annotated, Literal
from urllib.parse import quote, quote_plus

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, Field

from app.core.locks import running
from app.core.models import NEEDS
from app.integrations.kampung import session_transfer
from app.integrations.kampung.cookies import COOKIE_NAME, DOMAIN, cookie_digest
from app.integrations.kampung.identity import cached_profile
from app.integrations.kampung.relay import RELAY_PROTOCOL_VERSION
from app.modules.extension_link.relay_hub import RelayConnection, RelayHub
from app.modules.extension_link.service import ExtensionLinks, device_label
from app.modules.worker.capacity import WorkerCapacityError
from app.modules.worker.maintenance import held_window
from app.modules.worker.router import apply_auto_flag, run_auto_ojol
from app.modules.worker.settings import (
    KEEP_RUNNING_KEYS,
    VEHICLE_FLAGS,
    auto_flags,
    game_sessions,
    keep_running,
    set_auto_flag,
    set_game_session,
    set_keep_running,
)
from app.modules.worker.status import inspect_runtime_status
from app.modules.worker.supervisor import get_relay_socket_path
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
    link: str = Field(default="", max_length=64, repr=False)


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
        pairing = links.start_pairing(
            client_ip(request), device_label(request.headers.get("user-agent", ""))
        )
    except RuntimeError as exc:
        raise HTTPException(429, str(exc)) from None
    link_token = pairing.pop("link_token")
    # link_path: auto-connect satu klik di browser yang sama; verify_path + kode: cadangan.
    return {
        **pairing,
        "verify_path": "/extension/connect",
        "link_path": f"/extension/connect?pair={link_token}",
    }


@router.post("/api/extension/pair/poll")
async def pair_poll(request: Request, links: Annotated[ExtensionLinks, Depends(get_links)]):
    body = await read_json(request, PairPoll)
    state, token = links.poll(body.device_code, device_label(request.headers.get("user-agent", "")))
    if state != "linked" or token is None:
        return {"state": state}
    user = links.user_for_token(token)
    return {"state": "linked", "token": token, "user": _public(user)}


@router.get("/extension/connect", response_class=HTMLResponse)
async def connect_page(
    user: Annotated[dict | None, Depends(get_current_user)],
    links: Annotated[ExtensionLinks, Depends(get_links)],
    pair: str = "",
):
    pairing = links.link_pairing(pair) if pair else None
    target = f"/extension/connect?pair={pair}" if pairing else "/extension/connect"
    if not user:
        return RedirectResponse(f"/login?next={quote(target, safe='/')}", status_code=303)
    if not _verified(user):
        return RedirectResponse(
            "/login?error=" + quote_plus("Akun Anda sedang menunggu persetujuan admin."),
            status_code=303,
        )
    return connect_extension_html(
        user, pair_token=pair if pairing else "", pair_label=pairing["label"] if pairing else ""
    )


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
    if body.link:
        outcome = links.approve_link(body.link, user["id"], client_ip(request))
        if outcome == "other_network":
            raise HTTPException(
                409, "Link ini dibuka dari jaringan lain. Ketik kode yang tampil di extension Anda."
            )
        if outcome != "approved":
            raise HTTPException(
                400, "Link tidak valid atau kedaluwarsa. Ketik kode yang tampil di extension."
            )
        return {"success": True}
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


# --- Auto kebutuhan: relay extension + status/kontrol (logika tetap di worker server) --------------

RELAY_AUTH_TIMEOUT_SEC = 10
_HEX64 = re.compile(r"[a-f0-9]{64}")


def get_relay_hub(app) -> RelayHub:
    hub = getattr(app.state, "relay_hub", None)
    if hub is None:
        ctx: WebContext = app.state.web_ctx
        hub = app.state.relay_hub = RelayHub(get_relay_socket_path(ctx.settings.runtime_dir))
    return hub


def _account_for_cookie(ctx: WebContext, user: dict, cookie_hash: str) -> dict | None:
    """Akun game milik pengguna token yang sesinya sama dengan cookie game di browser ini."""
    registry = ctx.registry
    if not registry or not _verified(user) or not _HEX64.fullmatch(cookie_hash):
        return None
    owner = registry.owner_for_user(user)
    if not registry.allowed(owner):
        return None
    with registry.db() as db:
        row = db.execute(
            "SELECT id FROM accounts WHERE cookie_hash=? AND owner=? AND archived=0",
            (cookie_hash, owner),
        ).fetchone()
    if not row:
        return None
    return next((a for a in registry.list(owner) if a["id"] == row["id"]), None)


def _service_for(ctx: WebContext, account: dict):
    try:
        return ctx.manager.service(account["id"]) if ctx.manager else ctx.service
    except ValueError:
        return None


class KebutuhanQuery(BaseModel):
    cookie_hash: str = Field(default="", max_length=64, repr=False)


class KebutuhanControl(KebutuhanQuery):
    # start/stop/need = Auto Kebutuhan; ojol = Auto Ojol web (mode otomatis); keep = "tetap jalan saat game
    # ditutup" untuk ``target``.
    action: Literal["start", "stop", "need", "ojol", "keep"]
    need: str | None = Field(default=None, max_length=16)
    target: Literal["kebutuhan", "ojol"] | None = None
    enabled: bool | None = None


def _resolve(ctx: WebContext, user: dict, cookie_hash: str):
    account = _account_for_cookie(ctx, user, cookie_hash)
    service = _service_for(ctx, account) if account else None
    if not account or not service:
        raise HTTPException(
            404, "Akun game di browser ini belum tersinkron dengan web. Sinkronkan cookie dulu."
        )
    return account, service


# Toggle Auto yang boleh diubah panel Kebutuhan extension (sama dengan dashboard): kebutuhan karakter, Auto Listrik,
# dan kebutuhan Ojol (Bensin/Mesin/Kuota). Auto Ojol web hanya dibaca: saat menyala, kebutuhan Ojol dipaksa.
PANEL_TOGGLES = (*NEEDS, "listrik", *VEHICLE_FLAGS.values())


def kebutuhan_state(service, account: dict, relay_online: bool) -> dict:
    directory = service.settings.runtime_dir
    info = inspect_runtime_status(directory, service.worker, is_running=running)
    flags = auto_flags(directory)
    state = info.state if isinstance(info.state, dict) else {}
    needs_raw = state.get("needs")
    if not isinstance(needs_raw, dict):
        needs_raw = {}
    needs = {k: v for k in NEEDS if type(v := needs_raw.get(k)) is int}
    bars = {
        name: value if type(value := state.get(key)) is int else None
        for name, key in (("bensin", "fuel"), ("kendaraan", "condition"), ("kuota", "data"))
    }
    active = bool(info.active)
    sessions = game_sessions(directory)
    return {
        "account": {"id": account["id"], "name": account["name"]},
        "worker": "running" if active else "starting" if info.starting else "stopped",
        "executor": ("browser" if relay_online else "server") if active else "off",
        "relay": relay_online,
        "enabled": any(flags.get(k) for k in NEEDS),
        "flags": {k: flags.get(k) is True for k in (*PANEL_TOGGLES, "ojol")},
        "keep_running": keep_running(directory),
        # Fitur yang berjalan sebagai sesi game (berhenti saat game ditutup).
        "session": {key: key in sessions for key in KEEP_RUNNING_KEYS},
        "thresholds": {k: service.settings.threshold_for(k) for k in NEEDS},
        "needs": needs,
        "bars": bars,
        "asleep": state.get("phase") == "sleeping",
        "observed_at": info.observed.isoformat() if info.observed else None,
    }


def _mark_game_session(directory, key: str) -> None:
    """Start dari extension: hanya menimpa status web (jalan terus) bila keep-running ON; selain itu sesi game."""
    set_game_session(directory, key, None if keep_running(directory)[key] else time.time())


@router.post("/api/extension/kebutuhan/state")
async def extension_kebutuhan_state(
    request: Request,
    user: Annotated[dict, Depends(require_extension_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    body = await read_json(request, KebutuhanQuery)
    account, service = _resolve(ctx, user, body.cookie_hash)
    return kebutuhan_state(service, account, get_relay_hub(request.app).online(account["id"]))


@router.post("/api/extension/kebutuhan/control")
async def extension_kebutuhan_control(
    request: Request,
    user: Annotated[dict, Depends(require_extension_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Sama dengan kontrol web: menulis auto-settings.json akun yang juga dibaca dashboard & worker."""
    body = await read_json(request, KebutuhanControl)
    account, service = _resolve(ctx, user, body.cookie_hash)
    directory = service.settings.runtime_dir
    try:
        if body.action == "need":
            if body.need not in PANEL_TOGGLES or body.enabled is None:
                raise HTTPException(400, "Kebutuhan tidak valid")
            # Aturan sama dengan toggle web (syarat Auto Ojol, interaksi Auto Jaga).
            await apply_auto_flag(service, str(body.need), body.enabled)
        elif body.action == "keep":
            if body.target is None or body.enabled is None:
                raise HTTPException(400, "Pilihan tidak valid")
            set_keep_running(directory, body.target, body.enabled)
            if body.enabled:
                # Run sesi game yang sedang jalan kini boleh terus berjalan di server.
                set_game_session(directory, body.target, None)
        elif body.action == "ojol":
            if body.enabled is None:
                raise HTTPException(400, "Pilihan tidak valid")
            if body.enabled:
                if maintenance := held_window(service.maintenance_file):
                    raise HTTPException(503, maintenance.message())
                # Sama dengan tombol "Jalankan Ojol" di web, dengan mode Otomatis.
                await run_auto_ojol(service, "otomatis")
                _mark_game_session(directory, "ojol")
            else:
                await service.command("stop_ojol")
        elif body.action == "stop":
            await service.command("stop_kebutuhan")
        else:
            maintenance = held_window(service.maintenance_file)
            if maintenance and maintenance.target != "ojol":
                raise HTTPException(503, maintenance.message())
            for key in NEEDS:
                set_auto_flag(directory, key, True)
            if not service.summary().get("active"):
                # Worker mati: jalankan seperti tombol "Jalankan Kebutuhan" di web.
                await service.command("run_kebutuhan")
            _mark_game_session(directory, "kebutuhan")
    except WorkerCapacityError as exc:
        raise HTTPException(409, str(exc)) from None
    except (RuntimeError, ValueError, OSError) as exc:
        raise HTTPException(400, str(exc)) from None
    return kebutuhan_state(service, account, get_relay_hub(request.app).online(account["id"]))


@router.websocket("/api/extension/relay")
async def extension_relay(websocket: WebSocket):
    """Protokol relay v1: pesan pertama {"type":"auth","token","cookieHash","protocol":1}."""
    await websocket.accept()
    app = websocket.app
    ctx: WebContext = app.state.web_ctx
    try:
        first = await asyncio.wait_for(websocket.receive_json(), timeout=RELAY_AUTH_TIMEOUT_SEC)
    except (TimeoutError, WebSocketDisconnect, ValueError):
        with contextlib.suppress(Exception):
            await websocket.close(code=4400)
        return
    links = getattr(app.state, "extension_links", None)
    if links is None and ctx.registry:
        ctx.registry.web  # noqa: B018 - memastikan tabel web_users ada (FK token)
        links = app.state.extension_links = ExtensionLinks(ctx.registry)
    valid = (
        isinstance(first, dict)
        and first.get("type") == "auth"
        and first.get("protocol") == RELAY_PROTOCOL_VERSION
        and isinstance(first.get("token"), str)
        and isinstance(first.get("cookieHash"), str)
    )
    user = links.user_for_token(first["token"][:256]) if valid and links else None
    if not user:
        await websocket.send_json({"type": "error", "reason": "auth"})
        await websocket.close(code=4401)
        return
    account = _account_for_cookie(ctx, user, first["cookieHash"])
    if not account:
        await websocket.send_json({"type": "error", "reason": "account"})
        await websocket.close(code=4404)
        return
    hub = get_relay_hub(app)
    conn = RelayConnection(websocket, account["id"])
    await hub.attach(conn)
    try:
        await conn.send({"type": "ready", "accountId": account["id"], "name": account["name"]})
        while True:
            message = await websocket.receive_json()
            if not isinstance(message, dict):
                continue
            if message.get("type") == "res":
                conn.resolve(message)
            elif message.get("type") == "ping":
                # Token dicabut/diputus dari web: hentikan relay tanpa menunggu sambung ulang.
                if not links or not links.user_for_token(first["token"][:256]):
                    await websocket.close(code=4401)
                    break
                await conn.send({"type": "pong"})
    except (WebSocketDisconnect, ValueError, RuntimeError):
        pass
    finally:
        hub.detach(conn)
