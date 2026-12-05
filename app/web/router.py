"""Dashboard summary, SSE live stream, and extension ZIP download routes."""

import asyncio
import json
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response, StreamingResponse

from app.modules.captcha import get_bank_templates
from app.web.dashboard_queries import build_dashboard_payload
from app.web.dashboard_stream import (
    STREAM_INTERVAL_SEC,
    STREAM_RESEND_SEC,
    DashboardStreamCache,
)
from app.web.deps import (
    WebContext,
    client_ip,
    get_all_fleet_directories,
    get_ctx,
    get_current_user,
    require_admin,
    require_user,
)
from app.web.diving_tracker import DivingTrackerStore
from app.web.extension_dist import (
    EXTENSION_DIST_DIR,
    InvalidExtensionBuild,
    build_extension_zip,
    is_built,
    read_dist_version,
)
from app.web.futsal_telemetry import (
    MAX_UPLOAD_BYTES,
    FutsalTelemetryStore,
    TelemetryRejected,
    UploadRateLimiter,
)

router = APIRouter()


@router.get("/api/extension/config/diving")
async def diving_extension_config() -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "shellCount": 72,
        "skipShells": [{"hari": "2026-12-02", "i": 36, "x": 207.2, "z": -451.1, "d": 46.6}],
    }


@router.get("/api/extension/config/berburu")
async def berburu_extension_config() -> dict[str, object]:
    """Override OTA angka berburu. Kosong = extension memakai nilai bawaan engine.

    Kunci yang dikenal ada di `extension/src/features/berburu/engine.ts`
    (`DEFAULT_BERBURU_TUNING`, `BERBURU_ECONOMY`, `SATWA_ECONOMY`); nilai di luar batas di-clamp.
    """
    return {"schemaVersion": 1, "tuning": {}, "economy": {}, "jual": {}}


@router.get("/api/extension/config/bank-angka")
async def bank_angka_extension_config(
    ctx: Annotated[WebContext, Depends(get_ctx)],
) -> dict[str, object]:
    """Bank angka OTA untuk extension Auto-Kerja (hanya array stroke glyph per digit)."""
    fleet_dirs, _ = get_all_fleet_directories(ctx)
    raw_templates = await asyncio.to_thread(get_bank_templates, fleet_dirs)
    templates: dict[str, list[object]] = {}
    for digit, variants in raw_templates.items():
        if not isinstance(digit, str) or len(digit) != 1 or not digit.isdigit():
            continue
        cleaned: list[object] = []
        for variant in variants:
            glyph = variant.get("glyph", []) if isinstance(variant, dict) else variant
            if isinstance(glyph, list) and glyph:
                cleaned.append(glyph)
        if cleaned:
            templates[digit] = cleaned
    return {"schemaVersion": 1, "templates": templates}


@router.get("/api/extension/diving/stats")
async def get_diving_tracker_stats(
    ctx: Annotated[WebContext, Depends(get_ctx)],
    hari: str | None = None,
) -> dict[str, object]:
    store = DivingTrackerStore(ctx.settings.runtime_dir)
    return await asyncio.to_thread(store.get_stats, hari)


@router.post("/api/extension/diving/shell-open")
async def record_diving_shell_open(
    request: Request,
    ctx: Annotated[WebContext, Depends(get_ctx)],
) -> dict[str, object]:
    try:
        payload = await request.json()
    except Exception as exc:
        raise HTTPException(400, "Payload JSON tidak valid") from exc
    if not isinstance(payload, dict):
        raise HTTPException(400, "Payload harus berupa objek JSON")
    store = DivingTrackerStore(ctx.settings.runtime_dir)
    try:
        stats = await asyncio.to_thread(store.record_shell_open, payload)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return {"ok": True, "stats": stats}


futsal_upload_limiter = UploadRateLimiter()


async def _read_body_limited(request: Request, limit: int) -> bytes:
    """Baca body dengan batas ukuran tanpa menampung body raksasa di memori."""
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > limit:
        raise HTTPException(413, "Log terlalu besar")
    chunks: list[bytes] = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > limit:
            raise HTTPException(413, "Log terlalu besar")
        chunks.append(chunk)
    return b"".join(chunks)


@router.post("/api/extension/futsal/telemetry")
async def upload_futsal_telemetry(
    request: Request,
    ctx: Annotated[WebContext, Depends(get_ctx)],
) -> dict[str, object]:
    """Log lengkap satu laga futsal dari extension (gzip JSON, schemaVersion 2)."""
    if not futsal_upload_limiter.allow(client_ip(request)):
        raise HTTPException(429, "Terlalu banyak upload log. Coba lagi nanti.")
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type not in {"application/gzip", "application/json"}:
        raise HTTPException(415, "Content-Type harus application/gzip atau application/json")
    body = await _read_body_limited(request, MAX_UPLOAD_BYTES)
    store = FutsalTelemetryStore(ctx.settings.runtime_dir)
    try:
        meta = await asyncio.to_thread(store.save, body, gzipped=content_type == "application/gzip")
    except TelemetryRejected as exc:
        raise HTTPException(exc.status, exc.detail) from exc
    return {"ok": True, "id": meta["id"]}


@router.get("/api/extension/futsal/telemetry")
async def list_futsal_telemetry(
    _admin: Annotated[dict, Depends(require_admin)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
) -> dict[str, object]:
    store = FutsalTelemetryStore(ctx.settings.runtime_dir)
    return {"logs": await asyncio.to_thread(store.list)}


@router.get("/api/extension/futsal/telemetry/{log_id}")
async def download_futsal_telemetry(
    log_id: str,
    _admin: Annotated[dict, Depends(require_admin)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
) -> Response:
    store = FutsalTelemetryStore(ctx.settings.runtime_dir)
    content = await asyncio.to_thread(store.read, log_id)
    if content is None:
        raise HTTPException(404, "Log tidak ditemukan")
    return Response(
        content=content,
        media_type="application/gzip",
        headers={"Content-Disposition": f'attachment; filename="futsal-{log_id}.json.gz"'},
    )


_NOT_BUILT = "Extension belum di-build. Jalankan `npm run build` di extension/."


@router.get("/api/extension/download")
@router.get("/download/extension.zip")
async def download_extension_zip():
    if not is_built(EXTENSION_DIST_DIR):
        raise HTTPException(503, _NOT_BUILT)
    try:
        content = await asyncio.to_thread(build_extension_zip, EXTENSION_DIST_DIR)
    except InvalidExtensionBuild as exc:
        raise HTTPException(503, f"{exc}. Jalankan `npm run build` (bukan `npm run dev`).") from exc
    version = await asyncio.to_thread(read_dist_version, EXTENSION_DIST_DIR)
    return Response(
        content=content,
        media_type="application/zip",
        headers={
            "Content-Disposition": f'attachment; filename="kampungsebelah-extension-{version}.zip"',
            "Cache-Control": "no-cache",
        },
    )


@router.get("/api/extension/info")
async def get_extension_info():
    if not is_built(EXTENSION_DIST_DIR):
        raise HTTPException(503, _NOT_BUILT)
    return {"version": await asyncio.to_thread(read_dist_version, EXTENSION_DIST_DIR)}


@router.get("/api/dashboard")
async def get_dashboard(
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    return await asyncio.to_thread(build_dashboard_payload, ctx, user)


def _dashboard_stream_cache(request: Request) -> DashboardStreamCache:
    cache = getattr(request.app.state, "dashboard_stream_cache", None)
    if cache is None:
        cache = DashboardStreamCache()
        request.app.state.dashboard_stream_cache = cache
    return cache


@router.get("/api/dashboard/stream")
async def get_dashboard_stream(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    cache = _dashboard_stream_cache(request)

    async def event_generator():
        last_body: str | None = None
        last_sent = 0.0
        while True:
            if await request.is_disconnected():
                break
            try:
                current = await asyncio.to_thread(get_current_user, request, ctx)
                if not current or current["status"] != "approved":
                    break
                key = (current["id"], current.get("role"), bool(current.get("impersonating")))
                body = await cache.get(
                    key,
                    lambda current=current: json.dumps(
                        build_dashboard_payload(ctx, current), default=str
                    ),
                )
            except Exception:
                break
            now = time.monotonic()
            if body != last_body or now - last_sent >= STREAM_RESEND_SEC:
                last_body, last_sent = body, now
                yield f"data: {body}\n\n"
            await asyncio.sleep(STREAM_INTERVAL_SEC)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
