"""Persistent daily tracker for diving shell openings and pearl discoveries."""

from __future__ import annotations

import json
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

WIB = timezone(timedelta(hours=7))
MAX_DAYS_RETAINED = 7
MAX_RECENT_OPENINGS = 50


def today_wib() -> str:
    return datetime.now(WIB).strftime("%Y-%m-%d")


def _clean_username(raw: Any) -> str:
    text = str(raw or "").strip()
    if not text:
        return "Anonim"
    return text[:64]


def _valid_hari(raw: Any) -> str:
    text = str(raw or "").strip()
    if len(text) == 10 and text[4] == "-" and text[7] == "-":
        try:
            datetime.strptime(text, "%Y-%m-%d")
            return text
        except ValueError:
            pass
    return today_wib()


class DivingTrackerStore:
    """Thread-safe JSON-backed daily tracker for diving shell openings."""

    def __init__(self, runtime_dir: Path) -> None:
        self._path = Path(runtime_dir) / "diving_shell_tracker.json"
        self._lock = threading.Lock()

    def _load(self) -> dict[str, Any]:
        if not self._path.is_file():
            return {"days": {}}
        try:
            data = json.loads(self._path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("days"), dict):
                return data
        except (OSError, json.JSONDecodeError):
            pass
        return {"days": {}}

    def _save(self, data: dict[str, Any]) -> None:
        days = data.get("days", {})
        if len(days) > MAX_DAYS_RETAINED:
            for old_key in sorted(days.keys())[:-MAX_DAYS_RETAINED]:
                del days[old_key]
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self._path)

    @staticmethod
    def _empty_day() -> dict[str, Any]:
        return {
            "openedIndices": [],
            "pearlsFound": [],
            "recentOpenings": [],
        }

    @staticmethod
    def _format_stats(hari: str, day: dict[str, Any]) -> dict[str, Any]:
        opened = sorted({int(i) for i in day.get("openedIndices", []) if isinstance(i, int)})
        pearls = list(day.get("pearlsFound", []))
        langka_found = sum(1 for p in pearls if p.get("langka"))
        biasa_found = len(pearls) - langka_found
        return {
            "hari": hari,
            "totalOpened": len(opened),
            "openedIndices": opened,
            "pearlsFound": pearls,
            "langkaFound": langka_found,
            "biasaFound": biasa_found,
            "recentOpenings": list(day.get("recentOpenings", []))[-20:],
        }

    def record_shell_open(self, payload: dict[str, Any]) -> dict[str, Any]:
        hari = _valid_hari(payload.get("hari"))
        shell_index = payload.get("shellIndex")
        if (
            not isinstance(shell_index, int)
            or isinstance(shell_index, bool)
            or not (0 <= shell_index <= 255)
        ):
            raise ValueError("shellIndex tidak valid")

        username = _clean_username(payload.get("username"))
        kategori = str(payload.get("kategori") or "kosong")
        if kategori not in {"langka", "biasa", "kosong"}:
            kategori = "kosong"
        isi = "mutiara" if payload.get("isi") == "mutiara" else "kosong"
        langka = bool(payload.get("langka")) and isi == "mutiara"

        now_wib = datetime.now(WIB)
        jam_wib = now_wib.strftime("%H:%M:%S")
        opened_at = now_wib.isoformat(timespec="seconds")

        with self._lock:
            data = self._load()
            days = data.setdefault("days", {})
            day = days.setdefault(hari, self._empty_day())

            opened_set = {int(i) for i in day.get("openedIndices", []) if isinstance(i, int)}
            opened_set.add(shell_index)
            day["openedIndices"] = sorted(opened_set)

            if isi == "mutiara":
                pearls = day.setdefault("pearlsFound", [])
                if not any(p.get("shellIndex") == shell_index for p in pearls):
                    pearls.append(
                        {
                            "username": username,
                            "shellIndex": shell_index,
                            "langka": langka,
                            "jamWib": jam_wib,
                            "openedAt": opened_at,
                        }
                    )

            recent = day.setdefault("recentOpenings", [])
            recent.append(
                {
                    "username": username,
                    "shellIndex": shell_index,
                    "kategori": kategori,
                    "isi": isi,
                    "langka": langka,
                    "jamWib": jam_wib,
                }
            )
            if len(recent) > MAX_RECENT_OPENINGS:
                del recent[:-MAX_RECENT_OPENINGS]

            self._save(data)
            return self._format_stats(hari, day)

    def get_stats(self, hari: str | None = None) -> dict[str, Any]:
        target_hari = _valid_hari(hari)
        with self._lock:
            data = self._load()
            day = data.get("days", {}).get(target_hari, self._empty_day())
            return self._format_stats(target_hari, day)
