"""Automated garden and pond maintenance (panen, rawat, tanam) and cooldown tracking."""

import time
from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

from app.core.models import now
from app.integrations.kampung.http_api import HttpCoreError, timestamp
from app.modules.ledger.reconciliation import wait_until_resolved
from app.modules.worker.settings import auto_flags

FISH_ITEM_IDS = frozenset({"lele", "ikan", "nila", "gurame", "patin", "mas", "udang", "bandeng"})


def parse_garden_now(now_value):
    if isinstance(now_value, str):
        try:
            return timestamp(now_value)
        except ValueError:
            return datetime.now(UTC)
    return datetime.now(UTC)


def garden_effective_state(garden, server_now):
    raw_state = garden.get("state")
    ready_at_str = garden.get("readyAt")
    ready_at = timestamp(ready_at_str) if ready_at_str else None

    if raw_state == "siap" or (ready_at and ready_at <= server_now):
        return "siap"
    if raw_state == "kosong" or ready_at is None:
        return "kosong"
    return "tumbuh"


def _is_fish_bag_item(item_id: str, kolam_items: set[str]) -> bool:
    norm = item_id.strip().lower()
    return norm in kolam_items or norm in FISH_ITEM_IDS or norm.startswith("ikan-")


async def _sell_bag_items(c, status: dict, gardens: list, flags: dict) -> bool:
    """Sell eligible garden or pond fish items from bag via POST /api/daily/sell."""
    if not hasattr(c.ui, "daily_sell"):
        return False
    sell_kebun = bool(flags.get("jual_kebun", False))
    sell_ikan = bool(flags.get("jual_ikan", False))
    if not sell_kebun and not sell_ikan:
        return False

    bag = status.get("tas") if isinstance(status.get("tas"), list) else status.get("bag")
    if not isinstance(bag, list) or not bag:
        return False

    kolam_items = {
        str(g.get("item") or "").strip().lower()
        for g in gardens
        if isinstance(g, dict) and str(g.get("kind") or "").startswith("kolam") and g.get("item")
    }

    for entry in bag:
        if not isinstance(entry, dict):
            continue
        item_id = str(entry.get("item") or "").strip()
        qty = int(entry.get("qty") or 0)
        sell_milli = int(entry.get("sellMilli") or 0)
        if not item_id or qty <= 0 or sell_milli <= 0:
            continue
        is_fish = _is_fish_bag_item(item_id, kolam_items)
        if (is_fish and not sell_ikan) or (not is_fish and not sell_kebun):
            continue
        c.check_cancel()
        try:
            await c.ui.daily_sell(item_id, qty, str(uuid4()))
            c.state = await c.read_snapshot()
        except HttpCoreError as exc:
            if exc.category == "auth":
                raise
            return False
        c.report(
            "jual_tas_selesai",
            item=item_id,
            qty=qty,
            jenis="ikan" if is_fish else "kebun",
            hasil_milli=sell_milli * qty,
        )
        return True
    return False


async def _sell_ocean_fish(c, flags: dict) -> bool:
    """Sell caught ocean fish from GET /api/pancing via POST /api/pancing."""
    if not flags.get("jual_ikan", False):
        return False
    if not hasattr(c.ui, "pancing_status") or not hasattr(c.ui, "pancing_sell_fish"):
        return False
    try:
        pancing = await c.ui.pancing_status()
    except HttpCoreError as exc:
        if exc.category == "auth":
            raise
        return False
    except Exception:
        return False

    fish_list = pancing.get("ikan") if isinstance(pancing, dict) else None
    if not isinstance(fish_list, list):
        return False
    for fish in fish_list:
        if not isinstance(fish, dict):
            continue
        lempar_id = fish.get("lemparId")
        if not lempar_id:
            continue
        c.check_cancel()
        try:
            await c.ui.pancing_sell_fish(str(lempar_id))
            c.state = await c.read_snapshot()
        except HttpCoreError as exc:
            if exc.category == "auth":
                raise
            return False
        c.report(
            "jual_ikan_laut_selesai",
            nama=fish.get("nama", "Ikan"),
            hasil_milli=int(fish.get("hargaMilli") or 0),
        )
        return True
    return False


async def run_garden(c):
    if not hasattr(c.ui, "garden_status") or not hasattr(c.ui, "garden_action"):
        return False
    flags = auto_flags(c.settings.runtime_dir)
    want_kebun = bool(flags.get("kebun", True))
    want_ikan = bool(flags.get("ikan", True))
    want_sell_kebun = bool(flags.get("jual_kebun", False))
    want_sell_ikan = bool(flags.get("jual_ikan", False))
    if not any((want_kebun, want_ikan, want_sell_kebun, want_sell_ikan)):
        return False
    if time.monotonic() < getattr(c, "garden_retry_at", 0):
        return False

    try:
        status = await c.ui.garden_status()
    except HttpCoreError as exc:
        if exc.category == "auth":
            raise
        c.garden_retry_at = time.monotonic() + 300
        return False
    except Exception:
        c.garden_retry_at = time.monotonic() + 300
        return False

    if not isinstance(status, dict):
        c.garden_retry_at = time.monotonic() + 300
        return False

    all_gardens = status.get("gardens")
    if not isinstance(all_gardens, list):
        all_gardens = []
    gardens = [
        g
        for g in all_gardens
        if isinstance(g, dict)
        and (
            (str(g.get("kind") or "").startswith("kolam") and want_ikan)
            or (not str(g.get("kind") or "").startswith("kolam") and want_kebun)
        )
    ]

    if not gardens:
        if await _sell_bag_items(c, status, all_gardens, flags):
            return True
        if await _sell_ocean_fish(c, flags):
            return True
        c.garden_retry_at = time.monotonic() + (
            300 if (want_sell_kebun or want_sell_ikan) else 1800
        )
        return False

    server_now = parse_garden_now(status.get("now"))

    # Priority 1: Harvest ("panen")
    target_garden = None
    target_action = None
    target_cost = Decimal(0)

    for g in gardens:
        eff = garden_effective_state(g, server_now)
        if eff == "siap":
            target_garden = g
            target_action = "panen"
            target_cost = Decimal(0)
            break

    # Priority 2: Care / Water ("rawat")
    if target_garden is None:
        for g in gardens:
            eff = garden_effective_state(g, server_now)
            if eff == "tumbuh" and not g.get("cared"):
                target_garden = g
                target_action = "rawat"
                target_cost = Decimal(0)
                break

    # Priority 3: Plant ("tanam")
    if target_garden is None:
        for g in gardens:
            eff = garden_effective_state(g, server_now)
            if eff == "kosong":
                seed_cost = Decimal(g.get("seedMilli", 0)) / Decimal(1000)
                min_wallet = max(Decimal(20), c.settings.min_balance)
                if c.state.wallet - seed_cost >= min_wallet and (
                    c.settings.max_spend is None or c.spent + seed_cost <= c.settings.max_spend
                ):
                    target_garden = g
                    target_action = "tanam"
                    target_cost = seed_cost
                    break

    # If no immediate garden/pond action needed, try auto-sell first, then compute cooldown
    if target_garden is None:
        if await _sell_bag_items(c, status, all_gardens, flags):
            return True
        if await _sell_ocean_fish(c, flags):
            return True
        grow_waits = []
        for g in gardens:
            ready_str = g.get("readyAt")
            if ready_str:
                try:
                    t_ready = timestamp(ready_str)
                    if t_ready > server_now:
                        grow_waits.append((t_ready - server_now).total_seconds())
                except (TypeError, ValueError, AttributeError):
                    continue
        if grow_waits:
            min_wait = max(0, min(grow_waits))
            c.garden_retry_at = time.monotonic() + min_wait + 5
        else:
            c.garden_retry_at = time.monotonic() + 300
        return False

    # Execute action
    c.check_cancel()
    kind = "garden"
    garden_id = target_garden["id"]
    payload = {
        "action": target_action,
        "garden_id": garden_id,
        "kind": target_garden.get("kind"),
        "label": target_garden.get("label", garden_id),
        "cost": str(target_cost),
        "resource": "kebun",
    }
    action_id = c.journal.begin(c.run_id, kind, c.state, payload)
    c.last_action = {
        "action_id": action_id,
        "kind": kind,
        "action": target_action,
        "garden_id": garden_id,
        "label": target_garden.get("label", garden_id),
    }
    c.stage = f"garden.{target_action}.{garden_id}"
    if target_cost > Decimal(0):
        c.spent += target_cost

    try:
        await c.ui.garden_action(garden_id, target_action)
        after = await c.read_snapshot()
    except (HttpCoreError, Exception) as exc:
        if isinstance(exc, HttpCoreError) and exc.category in {
            "rejected",
            "auto_disabled",
            "sleeping",
        }:
            c.journal.reject(action_id)
            if target_cost > Decimal(0):
                c.spent -= target_cost
            c.garden_retry_at = time.monotonic() + 300
            return False
        c.journal.settle(action_id, False)
        if isinstance(exc, HttpCoreError) and exc.category in {"uncertain", "transport"}:
            c.state = await wait_until_resolved(c.ui, c.journal, c.settings)
            c.snapshot_received_at = now().isoformat()
            c.snapshot_read_at = time.monotonic()
            c.report("rekonsiliasi_selesai", action=kind, garden_id=garden_id)
            return True
        raise

    c.journal.settle(action_id, True, after)
    c.report(
        "kebun_aksi_selesai",
        action=target_action,
        garden=target_garden.get("label", garden_id),
        kind=target_garden.get("kind"),
        cost=str(target_cost),
    )
    return True
