"""Web API status stres/cuti pekerjaan dan tombol "Ajukan cuti" (per klik user, tidak diulang)."""

from __future__ import annotations

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from app.core.exceptions import HttpCoreError
from app.integrations.kampung.http_api import OjolHttpApi
from app.modules.gameplay.ayam_router import _http_status_for_error, _require_account_service
from app.modules.gameplay.kerja import work_hours_context
from app.modules.gameplay.kerja_wellbeing import job_cuti, wellbeing_payload
from app.modules.notifications.service import queue_notice
from app.web.deps import WebContext, get_ctx, require_user
from app.web.payloads import read_json

router = APIRouter()


class CutiRequest(BaseModel):
    """Tanggal yang dilihat user wajib sama dengan `job.cuti.untuk` dari server."""

    untuk: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")


def _payload(me: dict, base_threshold: int) -> dict:
    job = me.get("job") if isinstance(me.get("job"), dict) else None
    raw_needs = me.get("needs")
    needs: dict = raw_needs if isinstance(raw_needs, dict) else {}
    in_hours, today = work_hours_context(job)
    return {
        "wellbeing": wellbeing_payload(
            job,
            needs.get("rekreasi"),
            base_threshold=base_threshold,
            in_work_hours=in_hours,
            today=today,
        )
    }


@router.get("/api/kerja/cuti")
async def get_cuti_status(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Status stres kerja dan jatah cuti langsung dari server game."""
    cur_service = _require_account_service(ctx, user, request)
    settings = cur_service.settings
    try:
        async with asyncio.timeout(15):
            async with OjolHttpApi(settings.runtime_dir) as client:
                me = await client.fetch_game_me()
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(504, "Permintaan status cuti ke server game timeout.") from None
    return _payload(me if isinstance(me, dict) else {}, settings.threshold_for("rekreasi"))


@router.post("/api/kerja/cuti")
async def ajukan_cuti(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Ajukan cuti hari kerja berikutnya. Tanpa gaji, tidak bisa dibatalkan, tidak diulang."""
    body = await read_json(request, CutiRequest)
    cur_service = _require_account_service(ctx, user, request)
    settings = cur_service.settings
    try:
        async with asyncio.timeout(20):
            async with OjolHttpApi(settings.runtime_dir) as client:
                me = await client.fetch_game_me()
                job = me.get("job") if isinstance(me, dict) else None
                cuti = job_cuti(job)
                if not isinstance(job, dict) or cuti is None:
                    raise HTTPException(409, "Akun ini tidak punya pekerjaan yang bisa cuti.")
                if cuti["untuk"] != body.untuk:
                    raise HTTPException(
                        409, "Tanggal cuti berubah. Muat ulang status lalu coba lagi."
                    )
                if body.untuk in cuti["terjadwal"]:
                    raise HTTPException(409, "Cuti untuk tanggal ini sudah diajukan.")
                if cuti["sisa"] <= 0:
                    raise HTTPException(400, cuti["alasan"] or "Jatah cuti sudah habis.")
                await client.ajukan_cuti(body.untuk)
                me = await client.fetch_game_me()
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(
            504, "Permintaan cuti timeout; cek status sebelum mencoba lagi."
        ) from None
    message = f"🏖️ Cuti {body.untuk} dicatat (tanpa gaji). Auto Kantor libur di hari itu."
    queue_notice(settings, message, {"kind": "cuti"})
    return {
        "success": True,
        "message": message,
        **_payload(me if isinstance(me, dict) else {}, settings.threshold_for("rekreasi")),
    }
