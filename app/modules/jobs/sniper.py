"""Scheduled Job Sniper: automatically picks and applies to the highest-paying eligible job."""

from __future__ import annotations

import asyncio
import json
import logging
import time
from contextlib import suppress
from datetime import datetime
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from app.core.exceptions import HttpCoreError
from app.core.models import now
from app.core.storage import write_private
from app.integrations.kampung.http_api import OjolHttpApi
from app.modules.jobs.service import (
    build_job_vacancies_payload,
    invalidate_vacancies_cache,
    load_vacancies_cache,
    save_vacancies_cache,
)
from app.modules.notifications.service import queue_notice

logger = logging.getLogger(__name__)

WIB = ZoneInfo("Asia/Jakarta")
SNIPER_CONFIG_FILE = "job-sniper.json"
SNIPER_STATE_FILE = "job-sniper-state.json"

# Timing for catching a slot the moment it frees up (kosongAt).
KOSONG_LEAD_SECONDS = 3.0  # wake this long before kosongAt (absorb clock skew + supervisor tick)
KOSONG_BURST_WINDOW_SECONDS = 90.0  # keep polling this long after kosongAt
BURST_POLL_SECONDS = 0.75  # gap between polls during a burst
APPLY_RETRY_WINDOW_SECONDS = 20.0  # keep retrying after a lost race on an open slot
FALLBACK_RECHECK_SECONDS = 300.0  # max sleep while waiting, to catch unscheduled openings
STALE_KOSONG_RECHECK_SECONDS = 30.0  # kosongAt already passed but slot still held

DEFAULT_SNIPER_CONFIG: dict[str, Any] = {
    "enabled": False,
    "mode": "wait_kosong",
    "target_mode": "highest",
    "target_job_id": "",
    "interval_seconds": 30,
    "schedule_enabled": False,
    "start_time": "00:00",
    "end_time": "23:59",
    "source_filter": "all",
    "skill_track_id": "",
    "min_salary_milli": 0,
    "allow_switch_job": True,
    "allow_fee": False,
    "auto_stop_on_success": True,
}

DEFAULT_SNIPER_STATE: dict[str, Any] = {
    "last_check_at": None,
    "last_result": None,
    "last_error": None,
    "next_check_at": None,
    "next_kosong_at": None,
    "next_kosong_profession": None,
    "target_preview": None,
    "last_sniped_job": None,
    "checks_count": 0,
    "snipes_count": 0,
}


def _parse_hhmm(value: Any, default: str) -> str:
    text = str(value or "").strip()
    parts = text.split(":")
    if len(parts) != 2:
        return default
    try:
        hour = int(parts[0])
        minute = int(parts[1])
    except ValueError:
        return default
    if 0 <= hour <= 23 and 0 <= minute <= 59:
        return f"{hour:02d}:{minute:02d}"
    return default


def _hhmm_to_minutes(hhmm: str) -> int:
    hour, minute = hhmm.split(":")
    return int(hour) * 60 + int(minute)


def normalize_sniper_config(raw: dict[str, Any] | None) -> dict[str, Any]:
    """Normalize and clamp Job Sniper configuration values."""
    data = raw if isinstance(raw, dict) else {}
    try:
        interval = int(data.get("interval_seconds", DEFAULT_SNIPER_CONFIG["interval_seconds"]))
    except (TypeError, ValueError):
        interval = DEFAULT_SNIPER_CONFIG["interval_seconds"]
    interval = max(10, min(3600, interval))

    try:
        min_salary = int(data.get("min_salary_milli", 0) or 0)
    except (TypeError, ValueError):
        min_salary = 0
    min_salary = max(0, min_salary)

    source_filter = str(data.get("source_filter") or "all").strip().lower()
    if source_filter not in {"all", "facility", "business"}:
        source_filter = "all"

    mode = str(data.get("mode") or DEFAULT_SNIPER_CONFIG["mode"]).strip().lower()
    if mode not in {"wait_kosong", "interval"}:
        mode = "wait_kosong"

    target_mode = str(data.get("target_mode") or "highest").strip().lower()
    if target_mode not in {"highest", "specific"}:
        target_mode = "highest"

    return {
        "enabled": bool(data.get("enabled", False)),
        "mode": mode,
        "target_mode": target_mode,
        "target_job_id": str(data.get("target_job_id") or "").strip(),
        "interval_seconds": interval,
        "schedule_enabled": bool(data.get("schedule_enabled", False)),
        "start_time": _parse_hhmm(data.get("start_time"), "00:00"),
        "end_time": _parse_hhmm(data.get("end_time"), "23:59"),
        "source_filter": source_filter,
        "skill_track_id": str(data.get("skill_track_id") or "").strip(),
        "min_salary_milli": min_salary,
        "allow_switch_job": True,
        "allow_fee": False,
        "auto_stop_on_success": True,
    }


def load_sniper_config(directory: Path) -> dict[str, Any]:
    """Load Job Sniper config from account runtime directory."""
    path = directory / SNIPER_CONFIG_FILE
    try:
        saved = json.loads(path.read_text())
    except (FileNotFoundError, OSError, ValueError):
        saved = {}
    return normalize_sniper_config(saved)


def save_sniper_config(directory: Path, config: dict[str, Any]) -> dict[str, Any]:
    """Validate and persist Job Sniper config privately."""
    normalized = normalize_sniper_config(config)
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_private(directory / SNIPER_CONFIG_FILE, normalized)
    return normalized


def load_sniper_state(directory: Path) -> dict[str, Any]:
    """Load Job Sniper runtime state from account runtime directory."""
    path = directory / SNIPER_STATE_FILE
    try:
        saved = json.loads(path.read_text())
    except (FileNotFoundError, OSError, ValueError):
        saved = {}
    if not isinstance(saved, dict):
        saved = {}
    return {**DEFAULT_SNIPER_STATE, **saved}


def save_sniper_state(directory: Path, state: dict[str, Any]) -> dict[str, Any]:
    """Persist Job Sniper runtime state privately."""
    merged = {**DEFAULT_SNIPER_STATE, **state}
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_private(directory / SNIPER_STATE_FILE, merged)
    return merged


def is_within_schedule(config: dict[str, Any], current_dt: datetime | None = None) -> bool:
    """Return True if current WIB time falls inside the configured sniper schedule."""
    if not config.get("schedule_enabled"):
        return True
    dt = (current_dt or now()).astimezone(WIB)
    cur_min = dt.hour * 60 + dt.minute
    start_min = _hhmm_to_minutes(_parse_hhmm(config.get("start_time"), "00:00"))
    end_min = _hhmm_to_minutes(_parse_hhmm(config.get("end_time"), "23:59"))
    if start_min == end_min:
        return True
    if start_min < end_min:
        return start_min <= cur_min < end_min
    return cur_min >= start_min or cur_min < end_min


def _parse_iso_epoch(iso_str: str | None) -> float | None:
    if not iso_str:
        return None
    try:
        return datetime.fromisoformat(iso_str.replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return None


def _matches_sniper_filters(
    vacancy: dict[str, Any],
    config: dict[str, Any],
    current_net_milli: int | None,
) -> bool:
    if vacancy.get("is_current_job"):
        return False
    if not vacancy.get("skill_met"):
        return False
    source_filter = config.get("source_filter", "all")
    if source_filter in {"facility", "business"} and vacancy.get("kind") != source_filter:
        return False
    track_filter = config.get("skill_track_id") or ""
    if track_filter and vacancy.get("skill_track_id") != track_filter:
        return False
    net_milli = int((vacancy.get("salary") or {}).get("net_milli") or 0)
    if net_milli < int(config.get("min_salary_milli") or 0):
        return False
    if not config.get("allow_fee") and int(vacancy.get("fee_milli") or 0) > 0:
        return False
    if current_net_milli is not None:
        if not config.get("allow_switch_job", True):
            return False
        if net_milli <= current_net_milli:
            return False
    return True


def pick_best_sniper_candidate(
    payload: dict[str, Any],
    config: dict[str, Any],
    now_epoch: float | None = None,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """Return (highest_salary_eligible_vacancy, earliest_matching_kosong_vacancy).

    With ``now_epoch``, a kosongAt that passed long ago while the slot is still held is
    treated as stale and only chosen when no upcoming schedule exists, so it cannot hide
    a real upcoming opening.
    """
    raw_vacancies = payload.get("vacancies")
    vacancies = raw_vacancies if isinstance(raw_vacancies, list) else []
    target_mode = config.get("target_mode", "highest")
    target_job_id = str(config.get("target_job_id") or "").strip()

    if target_mode == "specific":
        if not target_job_id:
            return None, None
        target = next(
            (v for v in vacancies if isinstance(v, dict) and v.get("id") == target_job_id),
            None,
        )
        if not target:
            return None, None
        if target.get("can_apply") and not target.get("is_full"):
            return target, None
        if target.get("is_full") and target.get("kosong_at"):
            return None, target
        return None, None

    current_job = (
        payload.get("current_job") if isinstance(payload.get("current_job"), dict) else None
    )
    current_net_milli = int(current_job.get("net_milli") or 0) if current_job else None

    # Vacancies are already sorted descending by salary.net_milli; re-sort defensively.
    ordered = sorted(
        (v for v in vacancies if isinstance(v, dict)),
        key=lambda v: -int((v.get("salary") or {}).get("net_milli") or 0),
    )

    best_eligible: dict[str, Any] | None = None
    upcoming_full: list[tuple[float, int, dict[str, Any]]] = []

    for v in ordered:
        if not _matches_sniper_filters(v, config, current_net_milli):
            continue
        if v.get("can_apply") and not v.get("is_full"):
            if best_eligible is None:
                best_eligible = v
            continue
        if v.get("is_full") and v.get("kosong_at"):
            epoch = _parse_iso_epoch(v.get("kosong_at"))
            if epoch is not None:
                net_milli = int((v.get("salary") or {}).get("net_milli") or 0)
                upcoming_full.append((epoch, -net_milli, v))

    def _kosong_key(item: tuple[float, int, dict[str, Any]]) -> tuple[bool, float, int]:
        stale = now_epoch is not None and item[0] < now_epoch - KOSONG_BURST_WINDOW_SECONDS
        return (stale, item[0], item[1])

    next_kosong = min(upcoming_full, key=_kosong_key)[2] if upcoming_full else None
    return best_eligible, next_kosong


async def run_job_sniper_once(
    directory: Path,
    *,
    api: OjolHttpApi | None = None,
    settings: Any = None,
    force: bool = False,
    current_dt: datetime | None = None,
    burst: bool = True,
) -> dict[str, Any]:
    """Execute one Job Sniper evaluation and apply to the highest-paying eligible job.

    With ``burst`` (scheduled runs), polls quickly around ``kosongAt`` and retries a lost
    race so the slot is grabbed the moment it frees up. Interactive callers with a short
    request timeout pass ``burst=False``.
    """
    cfg = load_sniper_config(directory)
    state = load_sniper_state(directory)
    moment = (current_dt or now()).astimezone(WIB)

    if not force and not cfg["enabled"]:
        return {
            "checked": False,
            "sniped": False,
            "message": "Job Sniper tidak aktif.",
            "config": cfg,
            "state": state,
        }

    if not force and not is_within_schedule(cfg, moment):
        msg = f"Di luar jadwal aktif ({cfg['start_time']}-{cfg['end_time']} WIB)."
        state = save_sniper_state(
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

    start_mono = time.monotonic()

    def clock() -> float:
        """Current epoch anchored on `moment` so tests can inject time deterministically."""
        return moment.timestamp() + (time.monotonic() - start_mono)

    async def _fetch_payload(
        client: OjolHttpApi, *, include_biz: bool = True, cached_biz: list[dict] | None = None
    ) -> tuple[dict[str, Any], list[dict] | None]:
        me = await client.fetch_game_me()
        biz_items: list[dict] | None = cached_biz
        if include_biz:
            with suppress(HttpCoreError):
                biz_items = await client.fetch_biz_vacancies()
        return build_job_vacancies_payload(me, biz_items=biz_items), biz_items

    async def _apply(
        client: OjolHttpApi, job: dict[str, Any], payload: dict[str, Any]
    ) -> dict[str, Any]:
        has_current = bool(payload.get("current_job"))
        if job["kind"] == "facility":
            return await client.apply_facility_job(
                job["profession"],
                job["facility_id"],
                switch_job=has_current,
            )
        return await client.apply_biz_vacancy(job["vacancy_id"], switch_job=has_current)

    def _kosong_burst_end(candidate: dict[str, Any] | None) -> float | None:
        if not burst:
            return None
        epoch = _parse_iso_epoch(candidate.get("kosong_at")) if candidate else None
        if epoch is None:
            return None
        current = clock()
        if epoch - KOSONG_LEAD_SECONDS <= current <= epoch + KOSONG_BURST_WINDOW_SECONDS:
            return epoch + KOSONG_BURST_WINDOW_SECONDS
        return None

    async def _execute(client: OjolHttpApi) -> dict[str, Any]:
        payload, biz_cache = await _fetch_payload(client)
        best, next_kosong = pick_best_sniper_candidate(payload, cfg, clock())

        # Burst: around kosongAt (or after losing a race) poll fast and apply the
        # moment a matching slot opens instead of checking once and sleeping again.
        result: dict[str, Any] | None = None
        burst_end = _kosong_burst_end(next_kosong) if best is None else None
        apply_error: Exception | None = None
        attempts = 0
        while True:
            if best is not None:
                attempts += 1
                try:
                    result = await _apply(client, best, payload)
                    break
                except HttpCoreError as exc:
                    apply_error = exc
                    logger.info("Job Sniper apply %s gagal: %s", best.get("id"), exc)
                    if burst and burst_end is None and attempts == 1:
                        burst_end = clock() + APPLY_RETRY_WINDOW_SECONDS
            if burst_end is None or clock() + BURST_POLL_SECONDS > burst_end:
                break
            await asyncio.sleep(BURST_POLL_SECONDS)
            tracked = best or next_kosong
            need_biz = bool(tracked and tracked.get("kind") == "business")
            try:
                payload, biz_cache = await _fetch_payload(
                    client, include_biz=need_biz, cached_biz=biz_cache
                )
            except HttpCoreError as exc:
                logger.info("Job Sniper burst fetch gagal: %s", exc)
                continue
            best, next_kosong = pick_best_sniper_candidate(payload, cfg, clock())
            if best is None and burst_end is not None:
                # A newly revealed kosongAt inside the window extends the burst.
                extended = _kosong_burst_end(next_kosong)
                if extended is not None and extended > burst_end:
                    burst_end = extended

        if result is None and apply_error is not None and best is not None:
            raise apply_error

        next_kosong_at = next_kosong.get("kosong_at") if next_kosong else None
        next_kosong_prof = next_kosong.get("profession") if next_kosong else None
        next_kosong_epoch = _parse_iso_epoch(next_kosong_at)
        target_preview = (
            {
                "id": next_kosong.get("id"),
                "profession": next_kosong.get("profession"),
                "place_name": next_kosong.get("place_name"),
                "net_milli": int((next_kosong.get("salary") or {}).get("net_milli") or 0),
                "kosong_at": next_kosong_at,
            }
            if next_kosong
            else None
        )
        checks_count = int(state.get("checks_count") or 0) + 1
        current_epoch = clock()
        wake_epoch: float | None = None
        if next_kosong_epoch is not None:
            wake_epoch = next_kosong_epoch - KOSONG_LEAD_SECONDS
            if wake_epoch <= current_epoch:
                # kosongAt already passed and the slot is still held: recheck soon,
                # not every supervisor tick.
                wake_epoch = current_epoch + STALE_KOSONG_RECHECK_SECONDS

        if best is None or result is None:
            save_vacancies_cache(directory, payload)
            current_job = payload.get("current_job")
            if cfg.get("mode", "wait_kosong") == "wait_kosong":
                fallback_epoch = current_epoch + FALLBACK_RECHECK_SECONDS
                if next_kosong_at and wake_epoch is not None:
                    next_check_epoch = min(wake_epoch, fallback_epoch)
                    msg = (
                        f"Menunggu jadwal kosong {next_kosong_prof}; "
                        f"siaga {KOSONG_LEAD_SECONDS:g} detik sebelum slot kosong "
                        "dan cek ulang berkala."
                    )
                else:
                    next_check_epoch = fallback_epoch
                    if current_job and not cfg["allow_switch_job"]:
                        msg = (
                            f"Sudah bekerja sebagai {current_job.get('profession')}; "
                            "pindah kerja dinonaktifkan."
                        )
                    else:
                        msg = (
                            "Belum ada slot/jadwal kosong sesuai kriteria; "
                            f"cek ulang {FALLBACK_RECHECK_SECONDS / 60:g} menit lagi."
                        )
            else:
                interval_epoch = current_epoch + cfg["interval_seconds"]
                if wake_epoch is not None and wake_epoch < interval_epoch:
                    next_check_epoch = wake_epoch
                else:
                    next_check_epoch = interval_epoch
                if current_job and not cfg["allow_switch_job"]:
                    msg = f"Sudah bekerja sebagai {current_job.get('profession')}; pindah kerja dinonaktifkan."
                elif next_kosong:
                    msg = (
                        f"Belum ada slot kosong sesuai kriteria. "
                        f"Slot berikutnya: {next_kosong_prof}."
                    )
                else:
                    msg = "Belum ada lowongan sesuai skill & kriteria yang tersedia."
            next_check_at = datetime.fromtimestamp(next_check_epoch, tz=WIB).isoformat()
            updated_state = save_sniper_state(
                directory,
                {
                    **state,
                    "last_check_at": moment.isoformat(),
                    "last_result": msg,
                    "last_error": None,
                    "next_check_at": next_check_at,
                    "next_kosong_at": next_kosong_at,
                    "next_kosong_profession": next_kosong_prof,
                    "target_preview": target_preview,
                    "checks_count": checks_count,
                },
            )
            return {
                "checked": True,
                "sniped": False,
                "message": msg,
                "next_check_epoch": next_check_epoch,
                "next_kosong_epoch": next_kosong_epoch,
                "config": cfg,
                "state": updated_state,
            }

        with suppress(HttpCoreError):
            await client.fetch_game_me()
        invalidate_vacancies_cache(directory)

        net_milli = int((best.get("salary") or {}).get("net_milli") or 0)
        net_koin = f"{net_milli / 1000:g}"
        msg = (
            f"🎯 Job Sniper berhasil melamar {best['profession']} "
            f"di {best['place_name']} ({net_koin} koin/hari)."
        )
        tidur = result.get("tidur") if isinstance(result, dict) else None
        if tidur:
            msg += f" Jam tidur pindah ke {tidur}."

        updated_cfg = cfg
        if cfg["auto_stop_on_success"] and cfg["enabled"]:
            updated_cfg = save_sniper_config(directory, {**cfg, "enabled": False})

        updated_state = save_sniper_state(
            directory,
            {
                **state,
                "last_check_at": moment.isoformat(),
                "last_result": msg,
                "last_error": None,
                "next_check_at": None,
                "next_kosong_at": next_kosong_at,
                "next_kosong_profession": next_kosong_prof,
                "target_preview": None,
                "last_sniped_job": {
                    "id": best["id"],
                    "profession": best["profession"],
                    "place_name": best["place_name"],
                    "net_milli": net_milli,
                    "sniped_at": datetime.fromtimestamp(current_epoch, tz=WIB).isoformat(),
                },
                "checks_count": checks_count,
                "snipes_count": int(state.get("snipes_count") or 0) + 1,
            },
        )
        if settings is not None:
            with suppress(Exception):
                queue_notice(settings, msg)

        return {
            "checked": True,
            "sniped": True,
            "message": msg,
            "job": best,
            "result": result,
            "next_kosong_epoch": next_kosong_epoch,
            "config": updated_cfg,
            "state": updated_state,
        }

    try:
        if api is not None:
            return await _execute(api)
        async with OjolHttpApi(directory) as client:
            return await _execute(client)
    except Exception as exc:
        err_msg = str(exc) or type(exc).__name__
        retry_epoch = clock() + STALE_KOSONG_RECHECK_SECONDS
        updated_state = save_sniper_state(
            directory,
            {
                **state,
                "last_check_at": moment.isoformat(),
                "last_error": err_msg,
                "next_check_at": datetime.fromtimestamp(retry_epoch, tz=WIB).isoformat(),
                "checks_count": int(state.get("checks_count") or 0) + 1,
            },
        )
        return {
            "checked": True,
            "sniped": False,
            "message": f"Gagal memeriksa lowongan: {err_msg}",
            "error": err_msg,
            "next_check_epoch": retry_epoch,
            "config": cfg,
            "state": updated_state,
        }


def _rejection_reason_for_sniper(payload: dict[str, Any], cfg: dict[str, Any]) -> str:
    raw_vacancies = payload.get("vacancies")
    vacancies = raw_vacancies if isinstance(raw_vacancies, list) else []
    if cfg.get("target_mode") == "specific":
        target_id = str(cfg.get("target_job_id") or "").strip()
        if not target_id:
            return "Pilih lowongan target terlebih dahulu."
        target = next(
            (v for v in vacancies if isinstance(v, dict) and v.get("id") == target_id), None
        )
        if not target:
            return "Lowongan target tidak ditemukan."
        if target.get("is_current_job"):
            return "Kamu sudah bekerja di lowongan ini."
        if not target.get("skill_met"):
            return target.get("blocked_reason") or "Skill akun belum memenuhi syarat lowongan ini."
        if target.get("fee_milli", 0) > 0:
            return "Lowongan ini memerlukan sewa lapak berbayar."
        if target.get("is_full") and not target.get("kosong_at"):
            return "Lowongan ini sedang penuh dan belum memiliki jadwal kosong."
        return target.get("blocked_reason") or "Lowongan ini belum bisa di-sniper."

    min_milli = int(cfg.get("min_salary_milli") or 0)
    current_job = (
        payload.get("current_job") if isinstance(payload.get("current_job"), dict) else None
    )
    if min_milli > 0:
        return (
            f"Tidak ada lowongan sesuai skill dengan gaji minimal {min_milli / 1000:g} koin/hari "
            "yang tersedia atau memiliki jadwal kosong."
        )
    if current_job:
        return (
            "Tidak ada lowongan sesuai skill dengan gaji lebih tinggi dari pekerjaanmu saat ini "
            "yang tersedia atau memiliki jadwal kosong."
        )
    return "Belum ada lowongan sesuai skill yang tersedia atau memiliki jadwal kosong."


async def validate_and_configure_sniper(
    directory: Path,
    raw_config: dict[str, Any],
    *,
    api: OjolHttpApi | None = None,
    settings: Any = None,
    current_dt: datetime | None = None,
) -> dict[str, Any]:
    """Validate target against vacancies; apply immediately if open or schedule for kosong_at."""
    cfg = normalize_sniper_config(raw_config)
    state = load_sniper_state(directory)
    moment = (current_dt or now()).astimezone(WIB)

    if not cfg["enabled"]:
        saved_cfg = save_sniper_config(directory, cfg)
        updated_state = save_sniper_state(
            directory,
            {
                **state,
                "next_check_at": None,
                "target_preview": None,
                "last_result": "Job Sniper dimatikan.",
            },
        )
        return {
            "accepted": True,
            "sniped": False,
            "message": "Job Sniper dimatikan.",
            "config": saved_cfg,
            "state": updated_state,
        }

    payload = load_vacancies_cache(directory)
    if payload is None:
        if api is not None:
            me = await api.fetch_game_me()
            biz_items: list[dict] | None = None
            with suppress(HttpCoreError):
                biz_items = await api.fetch_biz_vacancies()
        else:
            async with OjolHttpApi(directory) as client:
                me = await client.fetch_game_me()
                biz_items = None
                with suppress(HttpCoreError):
                    biz_items = await client.fetch_biz_vacancies()
        payload = save_vacancies_cache(
            directory, build_job_vacancies_payload(me, biz_items=biz_items)
        )

    best, next_kosong = pick_best_sniper_candidate(payload, cfg, moment.timestamp())

    if best is not None:
        # Open slot available right now: save enabled momentarily and execute immediate snipe.
        save_sniper_config(directory, cfg)
        run_res = await run_job_sniper_once(
            directory, api=api, settings=settings, force=True, current_dt=moment, burst=False
        )
        if run_res.get("error"):
            # Lost the race (slot taken between listing and applying): stay armed so the
            # scheduled run retries instead of silently turning the sniper off.
            return {
                "accepted": True,
                "sniped": False,
                "message": (
                    f"Lamaran langsung gagal ({run_res['error']}); "
                    "Job Sniper tetap siaga dan mencoba lagi."
                ),
                "target_preview": None,
                "next_check_epoch": run_res.get("next_check_epoch"),
                "config": run_res["config"],
                "state": run_res["state"],
            }
        return {
            "accepted": True,
            "sniped": bool(run_res.get("sniped")),
            "message": run_res.get("message") or "",
            "target_preview": None,
            "next_check_epoch": run_res.get("next_check_epoch"),
            "config": run_res["config"],
            "state": run_res["state"],
        }

    if next_kosong is None:
        reason = _rejection_reason_for_sniper(payload, cfg)
        return {
            "accepted": False,
            "sniped": False,
            "error": reason,
            "config": load_sniper_config(directory),
            "state": state,
        }

    net_milli = int((next_kosong.get("salary") or {}).get("net_milli") or 0)
    kosong_at = next_kosong.get("kosong_at")
    target_preview = {
        "id": next_kosong.get("id"),
        "profession": next_kosong.get("profession"),
        "place_name": next_kosong.get("place_name"),
        "net_milli": net_milli,
        "kosong_at": kosong_at,
    }
    msg = (
        f"Target cocok: {next_kosong.get('profession')} di {next_kosong.get('place_name')} "
        f"({net_milli / 1000:g} koin/hari). Menunggu slot kosong."
    )
    kosong_epoch = _parse_iso_epoch(kosong_at)
    wake_epoch = moment.timestamp() + FALLBACK_RECHECK_SECONDS
    if kosong_epoch is not None:
        wake_epoch = min(wake_epoch, max(moment.timestamp(), kosong_epoch - KOSONG_LEAD_SECONDS))
    saved_cfg = save_sniper_config(directory, cfg)
    updated_state = save_sniper_state(
        directory,
        {
            **state,
            "last_check_at": moment.isoformat(),
            "last_result": msg,
            "last_error": None,
            "next_check_at": datetime.fromtimestamp(wake_epoch, tz=WIB).isoformat(),
            "next_kosong_at": kosong_at,
            "next_kosong_profession": next_kosong.get("profession"),
            "target_preview": target_preview,
        },
    )
    return {
        "accepted": True,
        "sniped": False,
        "message": msg,
        "target_preview": target_preview,
        "next_kosong_epoch": kosong_epoch,
        "next_check_epoch": wake_epoch,
        "config": saved_cfg,
        "state": updated_state,
    }
