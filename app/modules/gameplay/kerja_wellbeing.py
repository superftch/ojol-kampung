"""Stres kerja dan cuti dari `me.job` (bundle 3 Des 2026).

Server mengirim `job.stres = {tingkat, label, perJam}`: selama jam kerja kontrak, Rekreasi turun
ekstra `perJam` poin tiap jam. Rekreasi < 10 memotong gaji 10% dan mempercepat turunnya Kesehatan.
`job.cuti = {hariIni, terjadwal, untuk, sisa, maks, perHari, healingKali}`: maks 3 hari per 30,
selalu untuk hari kerja berikutnya, tanpa gaji, tidak bisa dibatalkan. Saat cuti tidak ada stres
kerja, jadi Auto Kantor tidak perlu absen/detak.
"""

from __future__ import annotations

from datetime import date
from typing import Any

REKREASI_PENALTY_BELOW = 10
REKREASI_WARN_BELOW = 20
# Tambahan target Rekreasi per 1 poin stres/jam selama jam kerja (sedang 0.5 → +10, berat 1 → +20).
STRES_BOOST_PER_POINT = 20
STRES_BOOST_MAX = 30
STRES_THRESHOLD_CAP = 90


def _as_dict(value: Any) -> dict:
    return value if isinstance(value, dict) else {}


def _num(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def job_stres(job: Any) -> dict | None:
    """Normalisasi `job.stres`; None bila server tidak mengirimnya."""
    stres = _as_dict(_as_dict(job).get("stres"))
    if not stres:
        return None
    return {
        "tingkat": str(stres.get("tingkat") or ""),
        "label": str(stres.get("label") or ""),
        "per_jam": max(0.0, _num(stres.get("perJam"))),
    }


def job_cuti(job: Any) -> dict | None:
    """Normalisasi `job.cuti`; None bila server tidak mengirimnya."""
    job = _as_dict(job)
    cuti = _as_dict(job.get("cuti"))
    if not cuti:
        return None
    terjadwal = [str(d) for d in cuti.get("terjadwal") or [] if isinstance(d, str)]
    untuk = cuti.get("untuk")
    return {
        "hari_ini": bool(cuti.get("hariIni") or job.get("cutiHariIni")),
        "terjadwal": terjadwal,
        "untuk": untuk if isinstance(untuk, str) and untuk else None,
        "alasan": cuti.get("alasan") if isinstance(cuti.get("alasan"), str) else None,
        "sisa": int(_num(cuti.get("sisa"))),
        "maks": int(_num(cuti.get("maks"))),
        "per_hari": int(_num(cuti.get("perHari"))),
        "healing_kali": _num(cuti.get("healingKali")) or None,
    }


def is_cuti_today(job: Any, today: date | None = None) -> bool:
    """True bila hari ini hari cuti (flag server, atau tanggal hari ini ada di `terjadwal`)."""
    job = _as_dict(job)
    if job.get("cutiHariIni"):
        return True
    cuti = job_cuti(job)
    if cuti is None:
        return False
    if cuti["hari_ini"]:
        return True
    return today is not None and today.isoformat() in cuti["terjadwal"]


def stres_rekreasi_boost(job: Any, *, in_work_hours: bool | None, today: date | None = None) -> int:
    """Tambahan target Rekreasi selama jam kerja untuk pekerjaan yang menambah stres."""
    if in_work_hours is not True or is_cuti_today(job, today):
        return 0
    stres = job_stres(job)
    if stres is None or stres["per_jam"] <= 0:
        return 0
    return min(STRES_BOOST_MAX, round(stres["per_jam"] * STRES_BOOST_PER_POINT))


def stres_rekreasi_threshold(
    base: int, job: Any, *, in_work_hours: bool | None, today: date | None = None
) -> int:
    """Target Rekreasi efektif: dinaikkan di jam kerja agar tidak jatuh ke < 10 (potong gaji)."""
    boost = stres_rekreasi_boost(job, in_work_hours=in_work_hours, today=today)
    if boost <= 0:
        return base
    return max(base, min(STRES_THRESHOLD_CAP, base + boost))


def wellbeing_payload(
    job: Any,
    rekreasi: Any,
    *,
    base_threshold: int,
    in_work_hours: bool | None,
    today: date | None = None,
) -> dict | None:
    """Ringkasan stres/cuti untuk dashboard; None bila akun tidak punya pekerjaan."""
    if not _as_dict(job):
        return None
    level = int(_num(rekreasi)) if isinstance(rekreasi, (int, float)) else None
    threshold = stres_rekreasi_threshold(
        base_threshold, job, in_work_hours=in_work_hours, today=today
    )
    if level is None:
        warning = None
    elif level < REKREASI_PENALTY_BELOW:
        warning = "penalti"
    elif level < REKREASI_WARN_BELOW:
        warning = "rendah"
    else:
        warning = None
    return {
        "stres": job_stres(job),
        "cuti": job_cuti(job),
        "cuti_hari_ini": is_cuti_today(job, today),
        "rekreasi": level,
        "rekreasi_warning": warning,
        "rekreasi_threshold": threshold,
        "rekreasi_boost": threshold - base_threshold,
        "in_work_hours": in_work_hours,
    }
