"""Web API routes for manual one-by-one chicken coop setup, cost estimation, and recommendations."""

from __future__ import annotations

import asyncio
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from app.core.exceptions import HttpCoreError
from app.integrations.kampung.http_api import OjolHttpApi
from app.web.deps import WebContext, get_ctx, require_user, resolve_account_service
from app.web.payloads import read_json

router = APIRouter()


class AyamBuyRequest(BaseModel):
    """Payload to buy one chicken coop item per user click."""

    barang: Literal["kandang", "lantai", "ayam", "pakan"]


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
    if exc.category == "rejected":
        return 400
    return 502


def build_ayam_setup_payload(status: dict[str, Any], balance_milli: int) -> dict[str, Any]:
    """Compute coop setup state, required coin estimates, and optimal chicken recommendations."""
    raw_harga = status.get("harga")
    harga: dict[str, Any] = raw_harga if isinstance(raw_harga, dict) else {}
    kandang_koin = int(harga.get("kandang") or 30)
    ayam_koin = int(harga.get("ayam") or 4)
    pakan_koin = int(harga.get("pakan") or 1)
    porsi_per_karung = int(harga.get("porsi") or 10)
    jual_milli = int(harga.get("jualMilli") or 500)
    lantai_berikut = harga.get("lantaiBerikut")

    punya = bool(status.get("punya"))
    ayam_count = int(status.get("ayam") or 0)
    kamar = int(status.get("kamar") or 0)
    lantai = int(status.get("lantai") or 0)
    lantai_aktif = int(status.get("lantaiAktif") or 0)
    lantai_maks = int(status.get("lantaiMaks") or 4)
    pakan = int(status.get("pakan") or 0)
    sisa_jual = int(status.get("sisaJual") or 12)
    building = punya and lantai_aktif < lantai

    balance_koin = balance_milli / 1000.0
    free_rooms = max(0, kamar - ayam_count) if punya else 0

    # Net profit per egg: 0.5 koin sell - 0.1 koin feed = 0.4 koin/egg/day
    feed_cost_per_egg = pakan_koin / max(1, porsi_per_karung)
    net_per_egg_koin = (jual_milli / 1000.0) - feed_cost_per_egg

    # Estimate coins needed to reach 6-chicken (1 floor) and 12-chicken (2 floors, matches daily pengepul cap)
    # Standard floor prices: floor 1 (kandang) = 30, floor 2 = 30, floor 3 = 45, floor 4 = 60
    floor2_koin = (
        int(lantai_berikut) if (punya and lantai == 1 and lantai_berikut is not None) else 30
    )

    need_for_6 = 0
    if not punya:
        need_for_6 += kandang_koin + (6 * ayam_koin) + pakan_koin
    else:
        missing_6 = max(0, 6 - ayam_count)
        need_for_6 += missing_6 * ayam_koin + (pakan_koin if pakan < 6 else 0)

    need_for_12 = 0
    if not punya:
        need_for_12 += kandang_koin + floor2_koin + (12 * ayam_koin) + (2 * pakan_koin)
    else:
        if lantai < 2:
            need_for_12 += floor2_koin
        missing_12 = max(0, 12 - ayam_count)
        need_for_12 += missing_12 * ayam_koin + (pakan_koin if pakan < 12 else 0)

    shortfall_6 = max(0.0, need_for_6 - balance_koin)
    shortfall_12 = max(0.0, need_for_12 - balance_koin)

    # Optimal recommendation based on current state and balance
    if not punya:
        if balance_koin >= need_for_12:
            rec_summary = (
                f"Saldo cukup ({balance_koin:.1f} koin). Rekomendasi: langsung bangun Kandang + upgrade Lantai 2 "
                f"untuk target optimal 12 ayam (+{12 * net_per_egg_koin:.1f} koin bersih/hari, pas kuota pengepul 12/hari)."
            )
            rec_target_ayam = 12
        elif balance_koin >= need_for_6:
            rec_summary = (
                f"Saldo cukup untuk Paket Pemula ({need_for_6} koin). Rekomendasi: beli Kandang (30 koin) + "
                f"6 ayam (24 koin) + 1 pakan (1 koin) untuk +{6 * net_per_egg_koin:.1f} koin bersih/hari."
            )
            rec_target_ayam = 6
        else:
            affordable_chickens = max(
                0, int((balance_koin - kandang_koin - pakan_koin) // ayam_koin)
            )
            rec_summary = (
                f"Belum punya kandang. Butuh minimal {kandang_koin + ayam_koin + pakan_koin} koin "
                f"(Kandang {kandang_koin} + 1 ayam {ayam_koin} + 1 pakan {pakan_koin}), "
                f"atau {need_for_6} koin untuk 6 ayam penuh (kurang {shortfall_6:.1f} koin)."
            )
            rec_target_ayam = max(1, affordable_chickens) if balance_koin >= kandang_koin else 6
    else:
        affordable_now = min(free_rooms, max(0, int(balance_koin // ayam_koin)))
        if ayam_count < 12:
            rec_summary = (
                f"Target optimal: 12 ayam (saat ini {ayam_count}/{kamar} kamar). "
                f"Estimasi sisa biaya ke 12 ayam: {need_for_12} koin "
                f"({'saldo cukup' if shortfall_12 == 0 else f'kurang {shortfall_12:.1f} koin'}). "
                f"Dengan saldo sekarang bisa beli +{affordable_now} ayam di kamar kosong."
            )
            rec_target_ayam = 12
        else:
            rec_summary = (
                f"Sudah {ayam_count} ayam (memenuhi kuota pengepul 12/hari = +{12 * net_per_egg_koin:.1f} koin bersih/hari). "
                f"Jika ingin tambah hingga 24 ayam, sisanya dapat dijual ke usaha warga tanpa batas harian."
            )
            rec_target_ayam = 24 if ayam_count < 24 else ayam_count

    return {
        "balance_milli": balance_milli,
        "balance_koin": round(balance_koin, 2),
        "coop": {
            "punya": punya,
            "ayam": ayam_count,
            "kamar": kamar,
            "free_rooms": free_rooms,
            "lantai": lantai,
            "lantai_aktif": lantai_aktif,
            "lantai_maks": lantai_maks,
            "building": building,
            "pakan": pakan,
            "sisa_jual": sisa_jual,
        },
        "prices": {
            "kandang_koin": kandang_koin,
            "ayam_koin": ayam_koin,
            "pakan_koin": pakan_koin,
            "porsi_per_karung": porsi_per_karung,
            "lantai_berikut_koin": int(lantai_berikut) if lantai_berikut is not None else None,
            "jual_per_egg_koin": round(jual_milli / 1000.0, 2),
            "net_per_egg_koin": round(net_per_egg_koin, 2),
        },
        "estimates": {
            "pemula_6_ayam_koin": need_for_6,
            "pemula_6_shortfall_koin": round(shortfall_6, 2),
            "optimal_12_ayam_koin": need_for_12,
            "optimal_12_shortfall_koin": round(shortfall_12, 2),
        },
        "recommendation": {
            "target_ayam": rec_target_ayam,
            "summary": rec_summary,
            "tiers": [
                {
                    "name": "Pemula (1 Lantai · 6 Ayam)",
                    "ayam": 6,
                    "daily_net_koin": round(6 * net_per_egg_koin, 2),
                    "needed_koin": need_for_6,
                    "shortfall_koin": round(shortfall_6, 2),
                },
                {
                    "name": "Optimal Pengepul (2 Lantai · 12 Ayam)",
                    "ayam": 12,
                    "daily_net_koin": round(12 * net_per_egg_koin, 2),
                    "needed_koin": need_for_12,
                    "shortfall_koin": round(shortfall_12, 2),
                },
            ],
        },
    }


@router.get("/api/ayam/setup")
async def get_ayam_setup(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Fetch live coop state, coin estimates, and optimal chicken recommendations."""
    cur_service = _require_account_service(ctx, user, request)
    directory = cur_service.settings.runtime_dir
    try:
        async with asyncio.timeout(15):
            async with OjolHttpApi(directory) as client:
                me, ayam_st = await asyncio.gather(client.fetch_game_me(), client.ayam_status())
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(504, "Permintaan status kandang ke server game timeout.") from None

    balance_milli = int(me.get("balanceMilli") or 0) if isinstance(me, dict) else 0
    return build_ayam_setup_payload(ayam_st, balance_milli)


@router.post("/api/ayam/buy")
async def buy_ayam_item(
    request: Request,
    user: Annotated[dict, Depends(require_user)],
    ctx: Annotated[WebContext, Depends(get_ctx)],
):
    """Buy exactly one coop item (kandang, lantai, +1 ayam, or +1 pakan) per user click."""
    body = await read_json(request, AyamBuyRequest)
    cur_service = _require_account_service(ctx, user, request)
    directory = cur_service.settings.runtime_dir
    fields: dict[str, Any] = {"barang": body.barang}
    if body.barang in {"ayam", "pakan"}:
        fields["qty"] = 1

    try:
        async with asyncio.timeout(15):
            async with OjolHttpApi(directory) as client:
                res = await client.ayam_action("beli", **fields)
                me = await client.fetch_game_me()
                ayam_st = (
                    res.get("ayam")
                    if isinstance(res, dict) and isinstance(res.get("ayam"), dict)
                    else await client.ayam_status()
                )
    except HttpCoreError as exc:
        raise HTTPException(_http_status_for_error(exc), str(exc)) from None
    except TimeoutError:
        raise HTTPException(504, "Permintaan pembelian kandang ke server game timeout.") from None

    labels = {
        "kandang": "Kandang ayam berhasil dibeli!",
        "lantai": "Tambah lantai kandang berhasil dimulai!",
        "ayam": "+1 Ayam petelur berhasil dibeli!",
        "pakan": "+1 Karung pakan (10 porsi) berhasil dibeli!",
    }
    balance_milli = int(me.get("balanceMilli") or 0) if isinstance(me, dict) else 0
    return {
        "success": True,
        "message": labels[body.barang],
        **build_ayam_setup_payload(ayam_st, balance_milli),
    }
