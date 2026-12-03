"""Automated chicken coop & egg management (ambil, pakan, beli pakan, buang, jual & makan telur)."""

from __future__ import annotations

import math
import time
from datetime import UTC, datetime
from decimal import Decimal

from app.integrations.kampung.http_api import HttpCoreError, timestamp
from app.modules.worker.planner import is_sleeping
from app.modules.worker.settings import auto_flags

# Kuota jual ke pengepul per hari (config bundle `1guphnbxh_18x.js`).
DAILY_SELL_CAP = 12
# Tanpa Auto Jual Telur, telur dianggap "hampir busuk" bila busuk dalam 24 jam.
NEAR_ROT_SECONDS = 24 * 3600
# Telur yang busuk dalam 6 jam tetap dimakan walau sebagian efek Makan terbuang.
URGENT_ROT_SECONDS = 6 * 3600
DEFAULT_EGG_MAKAN = 15


def _busuk_at(raw) -> datetime | None:
    if isinstance(raw, (int, float)) and raw > 0:
        return datetime.fromtimestamp(raw / 1000 if raw > 1e11 else raw, UTC)
    if isinstance(raw, str) and raw:
        try:
            return timestamp(raw)
        except (TypeError, ValueError):
            return None
    return None


def eggs_at_risk(
    segar: list, *, sisa_jual: int, selling: bool, now: datetime
) -> tuple[int, float | None]:
    """Telur segar yang akan busuk sebelum sempat dijual: (jumlah, detik ke busuk terdekat).

    Batch diurutkan dari yang paling cepat busuk. Bila Auto Jual Telur aktif, tiap batch mendapat
    kuota jual sisa hari ini + 12/hari untuk hari penuh sebelum busuk; sisanya "telur sisa".
    Tanpa Auto Jual Telur hanya batch yang busuk dalam 24 jam yang dihitung.
    """
    lots = []
    for item in segar:
        if not isinstance(item, dict):
            continue
        qty = int(item.get("qty") or 0)
        rot = _busuk_at(item.get("busukAt"))
        if qty > 0 and rot is not None:
            lots.append(((rot - now).total_seconds(), qty))
    lots.sort()
    at_risk = 0
    soonest: float | None = None
    used = 0
    for seconds, qty in lots:
        if selling:
            days = max(0, math.floor(seconds / 86400))
            capacity = max(0, sisa_jual) + DAILY_SELL_CAP * days
            sellable = max(0, min(qty, capacity - used))
            used += sellable
            risky = qty - sellable
        else:
            risky = qty if seconds <= NEAR_ROT_SECONDS else 0
        if risky > 0:
            at_risk += risky
            soonest = seconds if soonest is None else min(soonest, seconds)
    return at_risk, soonest


def _now(c) -> datetime:
    raw = getattr(getattr(c, "state", None), "observed_at", None)
    if isinstance(raw, datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=UTC)
    if isinstance(raw, str) and raw:
        try:
            return timestamp(raw)
        except (TypeError, ValueError):
            pass
    return datetime.now(UTC)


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
    want_makan = bool(flags.get("makan_telur", False))
    if not want_ayam and not want_sell and not want_makan:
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

    if want_makan and await _eat_spare_egg(c, status, telur, harga, selling=want_sell):
        return True

    c.ayam_retry_at = time.monotonic() + 900
    return False


async def _eat_spare_egg(c, status: dict, telur: dict, harga: dict, *, selling: bool) -> bool:
    """Makan 1 telur sisa/hampir busuk (POST `{"aksi": "makan"}`), maks `sisaMakan` per hari."""
    if int(status.get("sisaMakan") or 0) <= 0 or is_sleeping(c.state):
        return False
    raw_segar = telur.get("segar")
    segar = raw_segar if isinstance(raw_segar, list) else []
    at_risk, soonest = eggs_at_risk(
        segar,
        sisa_jual=int(status.get("sisaJual") or 0),
        selling=selling,
        now=_now(c),
    )
    if at_risk <= 0:
        return False
    makan = (getattr(c.state, "needs", None) or {}).get("makan")
    if not isinstance(makan, (int, float)):
        return False
    gain = int(harga.get("makan") or DEFAULT_EGG_MAKAN)
    urgent = soonest is not None and soonest <= URGENT_ROT_SECONDS
    if makan > 100 - gain and not (urgent and makan < 100):
        return False
    return await _exec_ayam(c, "makan")
