"""Web API routes for Land Sniper and residential plot availability."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request

from app.core.exceptions import HttpCoreError
from app.integrations.kampung.http_api import OjolHttpApi
from app.modules.land.schemas import LandSniperConfigRequest
from app.modules.land.sniper import (
    load_land_sniper_config,
    load_land_sniper_state,
    run_land_sniper_once,
    validate_and_configure_land_sniper,
)
from app.web.deps import WebContext, get_ctx, require_user, resolve_account_service
from app.web.payloads import read_json

router = APIRouter()


def _require_account_service(ctx: WebContext, user: dict, request: Request):
    explicit_id = request.query_params.get("account_id")
    cur_service = resolve_account_service(ctx, user, explicit_id=explicit_id)
    if not cur_service:
        raise HTTPException(400, "Belum ada akun game yang terhubung atau dipilih.")
    return cur_service


def _http_status_for_error(exc: HttpCoreError) -> int:
    if exc.category == "auth":
        return 401
    if exc.category == "blocked":
        return 403
    return 502


@router.get("/api/land-sniper")
async def get_land_sniper(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Return Land Sniper configuration and runtime state for the selected account."""
    cur_service = _require_account_service(ctx, user, request)
    directory = cur_service.settings.runtime_dir
    return {
        "config": load_land_sniper_config(directory),
        "state": load_land_sniper_state(directory),
    }


@router.post("/api/land-sniper")
async def update_land_sniper(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Validate and activate or disable Land Sniper for the selected account."""
    body = await read_json(request, LandSniperConfigRequest)
    cur_service = _require_account_service(ctx, user, request)
    directory = cur_service.settings.runtime_dir
    try:
        async with asyncio.timeout(20):
            res = await validate_and_configure_land_sniper(
                directory,
                body.model_dump(),
                settings=cur_service.settings,
            )
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(504, "Permintaan Sniper Tanah ke server game timeout.") from None

    if not res.get("accepted"):
        raise HTTPException(
            400, res.get("error") or "Pengaturan Sniper Tanah tidak valid."
        )

    supervisor = getattr(getattr(ctx, "manager", None), "supervisor", None)
    if supervisor is not None and hasattr(supervisor, "_land_sniper_next_check_ts"):
        if res.get("next_check_epoch") is not None:
            supervisor._land_sniper_next_check_ts[cur_service.account_id] = float(
                res["next_check_epoch"]
            )
        else:
            supervisor._land_sniper_next_check_ts.pop(cur_service.account_id, None)

    return {
        "success": True,
        "sniped": bool(res.get("sniped")),
        "message": res.get("message") or "Pengaturan Sniper Tanah disimpan.",
        "config": res["config"],
        "state": res["state"],
    }


@router.post("/api/land-sniper/run")
async def run_land_sniper_now(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Run one immediate Land Sniper check and purchase if an eligible plot is found."""
    cur_service = _require_account_service(ctx, user, request)
    directory = cur_service.settings.runtime_dir
    try:
        async with asyncio.timeout(20):
            res = await run_land_sniper_once(
                directory,
                settings=cur_service.settings,
                force=True,
            )
    except TimeoutError:
        raise HTTPException(504, "Permintaan Sniper Tanah ke server game timeout.") from None

    if res.get("error"):
        raise HTTPException(502, res["error"])
    return {
        "success": True,
        "sniped": bool(res.get("sniped")),
        "message": res.get("message") or "",
        "config": res.get("config"),
        "state": res.get("state"),
    }


@router.get("/api/land-sniper/sisa-kavling")
async def get_sisa_kavling(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Fetch live residential plot availability summary for the selected account."""
    cur_service = _require_account_service(ctx, user, request)
    directory = cur_service.settings.runtime_dir
    try:
        async with asyncio.timeout(15):
            async with OjolHttpApi(directory) as client:
                data = await client.fetch_sisa_kavling()
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(504, "Permintaan sisa kavling ke server game timeout.") from None
    return {"sisa_kavling": data}
