"""Automated chicken coop & egg management (ambil, pakan, beli pakan, buang, jual telur)."""

from __future__ import annotations

import time
from decimal import Decimal

from app.integrations.kampung.http_api import HttpCoreError
from app.modules.worker.settings import auto_flags


async def _exec_ayam(c, aksi: str, *, cost: Decimal = Decimal(0), **fields) -> bool:
    c.check_cancel()
    if cost > Decimal(0):
        c.spent += cost
    try:
        await c.ui.ayam_action(aksi, **fields)
        c.state = await c.read_snapshot()
    except HttpCoreError as exc:
        if cost > Decimal(0):
            c.spent -= cost
        if exc.category == "auth":
            raise
        c.ayam_retry_at = time.monotonic() + 300
        return False
    c.report("ayam_aksi_selesai", action=aksi, cost=str(cost), **fields)
    return True


async def run_ayam(c) -> bool:
    """Manage chicken coop (feed, collect eggs, discard rotten, auto-sell eggs)."""
    if not hasattr(c.ui, "ayam_status") or not hasattr(c.ui, "ayam_action"):
        return False
    flags = auto_flags(c.settings.runtime_dir)
    want_ayam = bool(flags.get("ayam", False))
    want_sell = bool(flags.get("jual_telur", False))
    if not want_ayam and not want_sell:
        return False
    if time.monotonic() < getattr(c, "ayam_retry_at", 0):
        return False

    try:
        status = await c.ui.ayam_status()
    except HttpCoreError as exc:
        if exc.category == "auth":
            raise
        c.ayam_retry_at = time.monotonic() + 300
        return False
    except Exception:
        c.ayam_retry_at = time.monotonic() + 300
        return False

    if (
        not isinstance(status, dict)
        or not status.get("punya")
        or int(status.get("lantaiAktif") or 0) <= 0
    ):
        c.ayam_retry_at = time.monotonic() + 1800
        return False

    telur = status.get("telur") if isinstance(status.get("telur"), dict) else {}
    harga = status.get("harga") if isinstance(status.get("harga"), dict) else {}

    if want_ayam:
        if int(telur.get("busuk") or 0) > 0:
            return await _exec_ayam(c, "buang")

        if int(telur.get("kandang") or 0) > 0:
            return await _exec_ayam(c, "ambil")

        ayam_count = int(status.get("ayam") or 0)
        lapar = int(status.get("lapar") or 0)
        pakan = int(status.get("pakan") or 0)
        if ayam_count > 0 and lapar > 0:
            if pakan <= 0:
                porsi = max(1, int(harga.get("porsi") or 10))
                karung_koin = Decimal(str(harga.get("pakan") or 1))
                need_karung = max(1, (lapar + porsi - 1) // porsi)
                cost = karung_koin * need_karung
                min_wallet = max(Decimal(20), c.settings.min_balance)
                if c.state.wallet - cost >= min_wallet and (
                    c.settings.max_spend is None or c.spent + cost <= c.settings.max_spend
                ):
                    return await _exec_ayam(c, "beli", cost=cost, barang="pakan", qty=need_karung)
                c.report(
                    "ayam_pakan_ditunda",
                    reason="saldo/batas belanja tidak cukup untuk beli pakan",
                    cost=str(cost),
                    lapar=lapar,
                )
            else:
                return await _exec_ayam(c, "pakan")

    if want_sell:
        raw_segar = telur.get("segar")
        segar = raw_segar if isinstance(raw_segar, list) else []
        segar_qty = sum(int(item.get("qty") or 0) for item in segar if isinstance(item, dict))
        sisa_jual = int(status.get("sisaJual") or 0)
        qty_to_sell = min(segar_qty, sisa_jual)
        if qty_to_sell > 0:
            return await _exec_ayam(c, "jual", qty=qty_to_sell)

    c.ayam_retry_at = time.monotonic() + 900
    return False
