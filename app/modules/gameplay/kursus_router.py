"""Web API status kursus keahlian berjalan dan tombol cepatkan (bayar rush) per klik user."""

from __future__ import annotations

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.core.exceptions import HttpCoreError
from app.core.models import SUBJECTS
from app.integrations.kampung.http_api import OjolHttpApi
from app.modules.gameplay.ayam_router import _http_status_for_error, _require_account_service
from app.modules.gameplay.study import pending_kursus, track_kursus_progress
from app.web.deps import WebContext, get_ctx, require_user
from app.web.payloads import read_json

router = APIRouter()


class KursusRushRequest(BaseModel):
    """Cepatkan satu kursus; harga yang dilihat user wajib sama dengan harga server."""

    track: str = Field(min_length=1, max_length=40)
    expected_rush_milli: int = Field(ge=0)


def _kursus_payload(me: dict) -> dict:
    raw_skill = me.get("skill")
    skill: dict = raw_skill if isinstance(raw_skill, dict) else {}
    raw_course = skill.get("course")
    course: dict = raw_course if isinstance(raw_course, dict) else {}
    return {
        "balance_milli": int(me.get("balanceMilli") or 0),
        "pending": list(pending_kursus(skill.get("tracks")).values()),
        "course": {
            "price_milli": course.get("priceMilli"),
            "daily_max": course.get("dailyMax"),
            "used_today": course.get("usedToday"),
        },
    }


@router.get("/api/kursus/status")
async def get_kursus_status(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Kursus yang sedang berjalan: jam selesai (WIB) dan biaya cepatkan."""
    cur_service = _require_account_service(ctx, user, request)
    try:
        async with asyncio.timeout(15):
            async with OjolHttpApi(cur_service.settings.runtime_dir) as client:
                me = await client.fetch_game_me()
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(504, "Permintaan status kursus ke server game timeout.") from None
    return _kursus_payload(me if isinstance(me, dict) else {})


@router.post("/api/kursus/rush")
async def rush_kursus(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Bayar cepatkan satu kursus berjalan. Tidak pernah diulang otomatis."""
    body = await read_json(request, KursusRushRequest)
    if body.track not in SUBJECTS:
        raise HTTPException(400, "Bidang kursus tidak dikenal.")
    cur_service = _require_account_service(ctx, user, request)
    settings = cur_service.settings
    try:
        async with asyncio.timeout(20):
            async with OjolHttpApi(settings.runtime_dir) as client:
                me = await client.fetch_game_me()
                pending = pending_kursus((me.get("skill") or {}).get("tracks")).get(body.track)
                if pending is None:
                    raise HTTPException(409, "Kursus bidang ini sudah tidak berjalan.")
                if pending["rush_milli"] != body.expected_rush_milli:
                    raise HTTPException(
                        409, "Biaya cepatkan berubah. Muat ulang status lalu coba lagi."
                    )
                if int(me.get("balanceMilli") or 0) < pending["rush_milli"]:
                    raise HTTPException(400, "Koin tidak cukup untuk mempercepat kursus.")
                await client.rush_skill_course(body.track)
                me = await client.fetch_game_me()
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(
            504, "Permintaan cepatkan kursus timeout; cek status sebelum mencoba lagi."
        ) from None
    tracks = (me.get("skill") or {}).get("tracks")
    track_kursus_progress(settings, tracks)
    return {
        "success": True,
        "message": f"⚡ Kursus {SUBJECTS[body.track]} selesai dipercepat.",
        **_kursus_payload(me),
    }
