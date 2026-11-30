"""Scheduled Land Sniper: watches residential plots or land expansion and buys automatically."""

from __future__ import annotations

import json
import logging
import re
from contextlib import suppress
from datetime import datetime, timedelta
from math import hypot, isfinite
from pathlib import Path
from typing import Any
from uuid import uuid4
from zoneinfo import ZoneInfo

from app.core.exceptions import HttpCoreError
from app.core.models import now
from app.core.storage import write_private
from app.integrations.kampung.http_api import OjolHttpApi
from app.modules.jobs.sniper import _parse_hhmm, is_within_schedule
from app.modules.notifications.service import queue_notice

logger = logging.getLogger(__name__)

WIB = ZoneInfo("Asia/Jakarta")
LAND_SNIPER_CONFIG_FILE = "land-sniper.json"
LAND_SNIPER_STATE_FILE = "land-sniper-state.json"

BLOCK_RE = re.compile(r"^[A-Z][0-9]{2}$")
PLOT_ID_RE = re.compile(r"^[A-Z][0-9]{2}-[A-Z0-9-]+$")
_BLOK_NO_RE = re.compile(r"\bBLOK\s+([A-Z][0-9]{2})\s*(?:NO\.?\s*([0-9]{1,3}))\b")
_GANG_NO_RE = re.compile(r"\b([A-Z][0-9]{2})(?:-[0-9]+)?\s+NO\.?\s*([0-9]{1,3})\b")
_BLOK_ONLY_RE = re.compile(r"\bBLOK\s+([A-Z][0-9]{2})\b")
_ANY_BLOCK_RE = re.compile(r"\b([A-Z][0-9]{2})(?:-[A-Z0-9-]+)?\b")

DEFAULT_LAND_SNIPER_CONFIG: dict[str, Any] = {
    "enabled": False,
    "mode": "scan_blocks",
    "target_plot_id": "",
    "blocks": [],
    "with_house": False,
    "preferred_size": 1,
    "max_price_milli": 0,
    "min_balance_after_milli": 0,
    "interval_seconds": 15,
    "schedule_enabled": False,
    "start_time": "00:00",
    "end_time": "23:59",
    "auto_stop_on_success": True,
}

DEFAULT_LAND_SNIPER_STATE: dict[str, Any] = {
    "last_check_at": None,
    "last_result": None,
    "last_error": None,
    "next_check_at": None,
    "last_sniped_land": None,
    "checks_count": 0,
    "snipes_count": 0,
}


def _extract_block_token(raw: str) -> str:
    token = raw.strip().upper()
    if not token:
        return ""
    if BLOCK_RE.fullmatch(token):
        return token
    m = _BLOK_ONLY_RE.search(token) or _ANY_BLOCK_RE.search(token)
    return m.group(1) if m else ""


def _extract_plot_token(raw: str) -> str:
    token = raw.strip().upper()
    if not token:
        return ""
    if PLOT_ID_RE.fullmatch(token):
        return token
    m = _BLOK_NO_RE.search(token) or _GANG_NO_RE.search(token)
    if not m:
        return ""
    block, num = m.group(1), m.group(2)
    return f"{block}-R{num.zfill(2)}"


def _normalize_blocks(raw_blocks: Any) -> list[str]:
    if isinstance(raw_blocks, str):
        tokens = [
            _extract_block_token(part)
            for part in re.split(r"[,;\n]+", raw_blocks)
        ]
    elif isinstance(raw_blocks, list):
        tokens = [_extract_block_token(str(part or "")) for part in raw_blocks]
    else:
        tokens = []
    seen: list[str] = []
    for token in tokens:
        if BLOCK_RE.fullmatch(token) and token not in seen:
            seen.append(token)
        if len(seen) >= 24:
            break
    return seen


def _normalize_target_plots(raw: Any) -> list[str]:
    tokens = [
        _extract_plot_token(part)
        for part in re.split(r"[,;\n]+", str(raw or ""))
    ]
    seen: list[str] = []
    for token in tokens:
        if PLOT_ID_RE.fullmatch(token) and token not in seen:
            seen.append(token)
        if len(seen) >= 20:
            break
    return seen


def normalize_land_sniper_config(raw: dict[str, Any] | None) -> dict[str, Any]:
    """Normalize and clamp Land Sniper configuration values."""
    data = raw if isinstance(raw, dict) else {}
    mode = str(data.get("mode") or DEFAULT_LAND_SNIPER_CONFIG["mode"]).strip().lower()
    if mode not in {"specific_plot", "scan_blocks", "expand_home"}:
        mode = "scan_blocks"

    target_plots = _normalize_target_plots(data.get("target_plot_id"))
    target_plot_id = (
        ", ".join(target_plots)
        if target_plots
        else str(data.get("target_plot_id") or "").strip().upper()
    )

    try:
        preferred_size = int(data.get("preferred_size", 1))
    except (TypeError, ValueError):
        preferred_size = 1
    if preferred_size not in {0, 1, 2, 4}:
        preferred_size = 1

    try:
        max_price_milli = max(0, int(data.get("max_price_milli", 0) or 0))
    except (TypeError, ValueError):
        max_price_milli = 0

    try:
        min_balance_after_milli = max(0, int(data.get("min_balance_after_milli", 0) or 0))
    except (TypeError, ValueError):
        min_balance_after_milli = 0

    try:
        interval = int(data.get("interval_seconds", DEFAULT_LAND_SNIPER_CONFIG["interval_seconds"]))
    except (TypeError, ValueError):
        interval = DEFAULT_LAND_SNIPER_CONFIG["interval_seconds"]
    interval = max(5, min(3600, interval))

    return {
        "enabled": bool(data.get("enabled", False)),
        "mode": mode,
        "target_plot_id": target_plot_id,
        "blocks": _normalize_blocks(data.get("blocks")),
        "with_house": bool(data.get("with_house", False)),
        "preferred_size": preferred_size,
        "max_price_milli": max_price_milli,
        "min_balance_after_milli": min_balance_after_milli,
        "interval_seconds": interval,
        "schedule_enabled": bool(data.get("schedule_enabled", False)),
        "start_time": _parse_hhmm(data.get("start_time"), "00:00"),
        "end_time": _parse_hhmm(data.get("end_time"), "23:59"),
        "auto_stop_on_success": bool(data.get("auto_stop_on_success", True)),
    }


def load_land_sniper_config(directory: Path) -> dict[str, Any]:
    """Load Land Sniper config from account runtime directory."""
    path = directory / LAND_SNIPER_CONFIG_FILE
    try:
        saved = json.loads(path.read_text())
    except (FileNotFoundError, OSError, ValueError):
        saved = {}
    return normalize_land_sniper_config(saved)


def save_land_sniper_config(directory: Path, config: dict[str, Any]) -> dict[str, Any]:
    """Validate and persist Land Sniper config privately."""
    normalized = normalize_land_sniper_config(config)
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_private(directory / LAND_SNIPER_CONFIG_FILE, normalized)
    return normalized


def load_land_sniper_state(directory: Path) -> dict[str, Any]:
    """Load Land Sniper runtime state from account runtime directory."""
    path = directory / LAND_SNIPER_STATE_FILE
    try:
        saved = json.loads(path.read_text())
    except (FileNotFoundError, OSError, ValueError):
        saved = {}
    if not isinstance(saved, dict):
        saved = {}
    return {**DEFAULT_LAND_SNIPER_STATE, **saved}


def save_land_sniper_state(directory: Path, state: dict[str, Any]) -> dict[str, Any]:
    """Persist Land Sniper runtime state privately."""
    merged = {**DEFAULT_LAND_SNIPER_STATE, **state}
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_private(directory / LAND_SNIPER_STATE_FILE, merged)
    return merged


def _neighbor_blocks(center_block: str) -> list[str]:
    if not BLOCK_RE.fullmatch(center_block):
        return []
    row, col = ord(center_block[0]), int(center_block[1:])
    blocks = [center_block]
    for r in range(max(ord("A"), row - 1), min(ord("Z"), row + 1) + 1):
        for c in range(max(0, col - 1), min(99, col + 1) + 1):
            code = f"{chr(r)}{c:02d}"
            if code != center_block:
                blocks.append(code)
    return blocks


def _pick_house_land_option(
    data: dict[str, Any],
    *,
    preferred_size: int,
    with_house: bool,
    balance_milli: int,
    max_price_milli: int,
    min_balance_after_milli: int,
) -> tuple[dict[str, Any] | None, int, str | None]:
    """Select an eligible option from GET /api/houses/land response."""
    raw_reqs = data.get("requirements")
    reqs = raw_reqs if isinstance(raw_reqs, list) else []
    unmet = [
        str(r.get("label") or "Syarat belum terpenuhi")
        for r in reqs
        if isinstance(r, dict) and not r.get("ok")
    ]
    if unmet:
        return None, 0, "; ".join(unmet)

    raw_options = data.get("options")
    options = [
        opt
        for opt in (raw_options if isinstance(raw_options, list) else [])
        if isinstance(opt, dict) and isinstance(opt.get("plotIds"), list)
    ]
    if not options:
        return None, 0, "Kavling tidak tersedia untuk dibeli."

    if preferred_size > 0:
        sized = [opt for opt in options if int(opt.get("size") or 0) == preferred_size]
        if not sized:
            return None, 0, f"Ukuran {preferred_size} kavling tidak tersedia di plot ini."
        candidates = sized
    else:
        candidates = sorted(options, key=lambda o: int(o.get("size") or 99))

    last_reason = "Saldo tidak mencukupi."
    for opt in candidates:
        price = int(opt.get("landMilli") or 0) + (
            int(opt.get("houseMilli") or 0) if with_house else 0
        )
        if price <= 0:
            continue
        if max_price_milli > 0 and price > max_price_milli:
            last_reason = f"Harga {price / 1000:.3g} koin melebihi batas maksimal."
            continue
        if balance_milli < price or (balance_milli - price) < min_balance_after_milli:
            last_reason = f"Saldo ({balance_milli / 1000:.2f} koin) tidak cukup untuk harga {price / 1000:.2f} koin."
            continue
        return opt, price, None

    return None, 0, last_reason


def _pick_expand_option(
    data: dict[str, Any],
    *,
    preferred_size: int,
    balance_milli: int,
    max_price_milli: int,
    min_balance_after_milli: int,
) -> tuple[dict[str, Any] | None, int, str | None]:
    """Select an eligible RESIDENTIAL expansion option from GET /api/land response."""
    raw_zones = data.get("zones")
    zones = raw_zones if isinstance(raw_zones, list) else []
    zone = next((z for z in zones if isinstance(z, dict) and z.get("kind") == "RESIDENTIAL"), None)
    if not zone:
        return None, 0, "Zona perluasan tanah rumah tidak ditemukan."
    if not zone.get("open"):
        return None, 0, str(zone.get("reason") or "Perluasan tanah belum dibuka.")
    raw_reqs = zone.get("requirements")
    reqs = raw_reqs if isinstance(raw_reqs, list) else []
    unmet = [
        str(r.get("label") or "Syarat belum terpenuhi")
        for r in reqs
        if isinstance(r, dict) and not r.get("ok")
    ]
    if unmet:
        return None, 0, "; ".join(unmet)

    raw_options = zone.get("options")
    options = [
        opt
        for opt in (raw_options if isinstance(raw_options, list) else [])
        if isinstance(opt, dict) and isinstance(opt.get("plotIds"), list)
    ]
    if not options:
        return None, 0, "Belum ada petak kosong di sebelah rumah yang bisa disambung."

    if preferred_size > 0:
        sized = [opt for opt in options if int(opt.get("size") or 0) == preferred_size]
        candidates = sized if sized else options
    else:
        candidates = sorted(options, key=lambda o: int(o.get("size") or 99))

    last_reason = "Saldo tidak mencukupi."
    for opt in candidates:
        price = int(opt.get("priceMilli") or 0)
        if price <= 0:
            continue
        if max_price_milli > 0 and price > max_price_milli:
            last_reason = f"Harga perluasan {price / 1000:.2f} koin melebihi batas."
            continue
        if balance_milli < price or (balance_milli - price) < min_balance_after_milli:
            last_reason = f"Saldo ({balance_milli / 1000:.2f} koin) belum cukup untuk perluasan {price / 1000:.2f} koin."
            continue
        return opt, price, None

    return None, 0, last_reason


async def _record_purchase_success(
    directory: Path,
    cfg: dict[str, Any],
    state: dict[str, Any],
    moment: datetime,
    *,
    plot_ids: list[str],
    price_milli: int,
    mode: str,
    with_house: bool,
    settings: Any = None,
) -> tuple[dict[str, Any], dict[str, Any], str]:
    label = ", ".join(plot_ids)
    if mode == "expand_home":
        msg = f"Sniper Tanah berhasil memperluas lahan ({label}) seharga {price_milli / 1000:.2f} koin."
    else:
        kind_label = "Tanah + rumah" if with_house else "Tanah saja"
        msg = f"Sniper Tanah berhasil membeli {label} ({kind_label}) seharga {price_milli / 1000:.2f} koin."

    if cfg.get("auto_stop_on_success", True):
        cfg = save_land_sniper_config(directory, {**cfg, "enabled": False})

    state = save_land_sniper_state(
        directory,
        {
            **state,
            "last_check_at": moment.isoformat(),
            "last_result": msg,
            "last_error": None,
            "next_check_at": None,
            "last_sniped_land": {
                "plot_ids": plot_ids,
                "mode": mode,
                "with_house": with_house,
                "price_milli": price_milli,
                "sniped_at": moment.isoformat(),
            },
            "checks_count": int(state.get("checks_count") or 0) + 1,
            "snipes_count": int(state.get("snipes_count") or 0) + 1,
        },
    )
    if settings is not None:
        with suppress(Exception):
            queue_notice(settings, msg, context="land_sniper")
    return cfg, state, msg


async def run_land_sniper_once(
    directory: Path,
    *,
    api: Any = None,
    settings: Any = None,
    force: bool = False,
    current_dt: datetime | None = None,
) -> dict[str, Any]:
    """Execute one Land Sniper check and purchase if an eligible plot is available."""
    cfg = load_land_sniper_config(directory)
    state = load_land_sniper_state(directory)
    moment = (current_dt or now()).astimezone(WIB)

    if not force and not cfg["enabled"]:
        return {
            "checked": False,
            "sniped": False,
            "message": "Sniper Tanah tidak aktif.",
            "config": cfg,
            "state": state,
        }

    if not force and not is_within_schedule(cfg, moment):
        msg = f"Di luar jadwal aktif ({cfg['start_time']}-{cfg['end_time']} WIB)."
        state = save_land_sniper_state(
            directory,
            {
                **state,
                "last_check_at": moment.isoformat(),
                "last_result": msg,
                "last_error": None,
            },
        )
        return {
            "checked": False,
            "sniped": False,
            "message": msg,
            "config": cfg,
            "state": state,
        }

    async def _execute(client: OjolHttpApi) -> dict[str, Any]:
        nonlocal cfg, state
        me = await client.fetch_game_me()
        balance_milli = int(me.get("balanceMilli") or 0)
        raw_home = me.get("home")
        home: dict[str, Any] = raw_home if isinstance(raw_home, dict) else {}
        mode = cfg["mode"]
        checks_count = int(state.get("checks_count") or 0) + 1

        if mode == "expand_home":
            if not home:
                reason = "Akun belum memiliki rumah untuk perluasan tanah."
                return _schedule_retry(directory, cfg, state, moment, checks_count, reason)
            land_data = await client.fetch_land_expansion()
            opt, price, reason = _pick_expand_option(
                land_data,
                preferred_size=cfg["preferred_size"],
                balance_milli=balance_milli,
                max_price_milli=cfg["max_price_milli"],
                min_balance_after_milli=cfg["min_balance_after_milli"],
            )
            if opt is None:
                return _schedule_retry(
                    directory,
                    cfg,
                    state,
                    moment,
                    checks_count,
                    reason or "Belum ada opsi perluasan.",
                )
            plot_ids = [str(p) for p in opt["plotIds"]]
            await client.purchase_land_expansion(plot_ids, idempotency_key=str(uuid4()))
            cfg, state, msg = await _record_purchase_success(
                directory,
                cfg,
                state,
                moment,
                plot_ids=plot_ids,
                price_milli=price,
                mode=mode,
                with_house=False,
                settings=settings,
            )
            return {"checked": True, "sniped": True, "message": msg, "config": cfg, "state": state}

        if mode == "specific_plot":
            target_plots = _normalize_target_plots(cfg["target_plot_id"])
            if not target_plots:
                reason = (
                    "Format ID kavling target tidak valid (contoh: K39-R08 atau K39-R08, K39-R09)."
                )
                return _schedule_retry(directory, cfg, state, moment, checks_count, reason)
            last_reason = f"Kavling {', '.join(target_plots)} masih ditempati / belum tersedia; menunggu tergusur."
            for target_plot in target_plots:
                try:
                    land_info = await client.fetch_house_land_options(target_plot)
                except HttpCoreError as exc:
                    if exc.category in {"auth", "uncertain"}:
                        raise
                    continue
                opt, price, reason = _pick_house_land_option(
                    land_info,
                    preferred_size=cfg["preferred_size"],
                    with_house=cfg["with_house"],
                    balance_milli=balance_milli,
                    max_price_milli=cfg["max_price_milli"],
                    min_balance_after_milli=cfg["min_balance_after_milli"],
                )
                if opt is None:
                    last_reason = reason or last_reason
                    continue
                plot_ids = [target_plot, *[str(p) for p in opt["plotIds"] if str(p) != target_plot]]
                await client.buy_house_land(
                    plot_ids, with_house=cfg["with_house"], request_id=str(uuid4())
                )
                cfg, state, msg = await _record_purchase_success(
                    directory,
                    cfg,
                    state,
                    moment,
                    plot_ids=plot_ids,
                    price_milli=price,
                    mode=mode,
                    with_house=cfg["with_house"],
                )
                return {
                    "checked": True,
                    "sniped": True,
                    "message": msg,
                    "config": cfg,
                    "state": state,
                }
            return _schedule_retry(directory, cfg, state, moment, checks_count, last_reason)

        # mode == "scan_blocks"
        blocks = list(cfg["blocks"])
        if not blocks and isinstance(home.get("block"), str):
            blocks = _neighbor_blocks(home["block"].strip().upper())
        if not blocks:
            reason = "Daftar blok scan kosong dan blok rumah akun tidak ditemukan."
            return _schedule_retry(directory, cfg, state, moment, checks_count, reason)

        plots = await client.fetch_world_plots(blocks[:24])
        available = [
            p
            for p in plots
            if p.get("k") == "R"
            and p.get("s") == "A"
            and not p.get("e")
            and isinstance(p.get("id"), str)
            and PLOT_ID_RE.fullmatch(p["id"])
        ]
        occupied_count = sum(
            1 for p in plots if p.get("k") == "R" and p.get("s") == "O" and not p.get("e")
        )
        if not available:
            block_preview = ", ".join(blocks[:6]) + ("..." if len(blocks) > 6 else "")
            return _schedule_retry(
                directory,
                cfg,
                state,
                moment,
                checks_count,
                f"Memantau {occupied_count} kavling terisi di blok {block_preview}; belum ada yang kosong/tergusur.",
            )

        hx = home.get("x")
        hy = home.get("y")
        has_home_xy = (
            isinstance(hx, (int, float))
            and not isinstance(hx, bool)
            and isinstance(hy, (int, float))
            and not isinstance(hy, bool)
            and isfinite(hx)
            and isfinite(hy)
        )

        def _sort_key(p: dict[str, Any]) -> tuple[float, str]:
            px = p.get("x")
            py = p.get("y")
            if (
                has_home_xy
                and isinstance(hx, (int, float))
                and isinstance(hy, (int, float))
                and isinstance(px, (int, float))
                and not isinstance(px, bool)
                and isinstance(py, (int, float))
                and not isinstance(py, bool)
            ):
                return (hypot(px - hx, py - hy), str(p["id"]))
            return (0.0, str(p["id"]))

        available.sort(key=_sort_key)
        last_reason = "Kavling kosong ditemukan, namun belum memenuhi syarat/harga."
        for candidate in available[:5]:
            plot_id = str(candidate["id"])
            try:
                land_info = await client.fetch_house_land_options(plot_id)
            except HttpCoreError as exc:
                last_reason = str(exc)
                continue
            opt, price, reason = _pick_house_land_option(
                land_info,
                preferred_size=cfg["preferred_size"],
                with_house=cfg["with_house"],
                balance_milli=balance_milli,
                max_price_milli=cfg["max_price_milli"],
                min_balance_after_milli=cfg["min_balance_after_milli"],
            )
            if opt is None:
                last_reason = reason or last_reason
                continue
            plot_ids = [plot_id, *[str(p) for p in opt["plotIds"] if str(p) != plot_id]]
            await client.buy_house_land(
                plot_ids, with_house=cfg["with_house"], request_id=str(uuid4())
            )
            cfg, state, msg = await _record_purchase_success(
                directory,
                cfg,
                state,
                moment,
                plot_ids=plot_ids,
                price_milli=price,
                mode=mode,
                with_house=cfg["with_house"],
                settings=settings,
            )
            return {"checked": True, "sniped": True, "message": msg, "config": cfg, "state": state}

        return _schedule_retry(directory, cfg, state, moment, checks_count, last_reason)

    try:
        if api is not None:
            return await _execute(api)
        async with OjolHttpApi(directory) as client:
            return await _execute(client)
    except HttpCoreError as exc:
        next_dt = moment + timedelta(seconds=max(5, int(cfg.get("interval_seconds") or 15)))
        err_msg = str(exc)
        state = save_land_sniper_state(
            directory,
            {
                **state,
                "last_check_at": moment.isoformat(),
                "last_error": err_msg,
                "next_check_at": next_dt.isoformat() if cfg.get("enabled") else None,
                "checks_count": int(state.get("checks_count") or 0) + 1,
            },
        )
        return {
            "checked": True,
            "sniped": False,
            "error": err_msg,
            "next_check_epoch": next_dt.timestamp() if cfg.get("enabled") else None,
            "config": cfg,
            "state": state,
        }


def _schedule_retry(
    directory: Path,
    cfg: dict[str, Any],
    state: dict[str, Any],
    moment: datetime,
    checks_count: int,
    reason: str,
) -> dict[str, Any]:
    interval = max(5, int(cfg.get("interval_seconds") or 15))
    next_dt = moment + timedelta(seconds=interval)
    next_at = next_dt.isoformat() if cfg.get("enabled") else None
    next_epoch = next_dt.timestamp() if cfg.get("enabled") else None
    state = save_land_sniper_state(
        directory,
        {
            **state,
            "last_check_at": moment.isoformat(),
            "last_result": reason,
            "last_error": None,
            "next_check_at": next_at,
            "checks_count": checks_count,
        },
    )
    return {
        "checked": True,
        "sniped": False,
        "message": reason,
        "next_check_epoch": next_epoch,
        "config": cfg,
        "state": state,
    }


async def validate_and_configure_land_sniper(
    directory: Path,
    raw_config: dict[str, Any],
    *,
    api: Any = None,
    settings: Any = None,
) -> dict[str, Any]:
    """Validate Land Sniper configuration, persist it, and run an immediate check when enabled."""
    cfg = normalize_land_sniper_config(raw_config)
    if not cfg["enabled"]:
        saved_cfg = save_land_sniper_config(directory, cfg)
        state = save_land_sniper_state(
            directory, {**load_land_sniper_state(directory), "next_check_at": None}
        )
        return {
            "accepted": True,
            "sniped": False,
            "message": "Sniper Tanah dimatikan.",
            "config": saved_cfg,
            "state": state,
        }

    if cfg["mode"] == "specific_plot" and not _normalize_target_plots(cfg["target_plot_id"]):
        return {
            "accepted": False,
            "error": "Masukkan minimal satu ID kavling target yang valid (contoh: K39-R08 atau K39-R08, K39-R09).",
        }

    saved_cfg = save_land_sniper_config(directory, cfg)
    res = await run_land_sniper_once(
        directory,
        api=api,
        settings=settings,
        force=False,
    )
    return {
        "accepted": True,
        "sniped": bool(res.get("sniped")),
        "message": res.get("message") or res.get("error") or "Sniper Tanah diaktifkan.",
        "next_check_epoch": res.get("next_check_epoch"),
        "config": res.get("config") or saved_cfg,
        "state": res.get("state") or load_land_sniper_state(directory),
    }
