"""Penyimpanan log pertandingan futsal dari extension (event keputusan + frame posisi 10 Hz).

Endpoint upload publik (extension terdistribusi, jadi tidak ada rahasia yang bisa dipakai sebagai
token). Perlindungannya: batas ukuran body & hasil dekompresi, validasi bentuk, batas laju per IP,
serta retensi 30 hari dan kuota disk total. Isi log hanya disimpan, tidak pernah dieksekusi atau
dirender sebagai HTML. IP pengirim tidak disimpan.
"""

from __future__ import annotations

import builtins
import gzip
import json
import re
import secrets
import threading
import time
import zlib
from collections import deque
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

SCHEMA_VERSION = 2
MAX_UPLOAD_BYTES = 4 * 1024 * 1024
MAX_DECOMPRESSED_BYTES = 48 * 1024 * 1024
MAX_EVENTS = 20000
MAX_FRAMES = 9000
MAX_SHOTS = 200
RETENTION_DAYS = 30
MAX_TOTAL_BYTES = 1024 * 1024 * 1024
MAX_FILES = 5000
LIST_LIMIT = 200
# Satu laga ±4 menit; 12 upload / 10 menit per IP sudah jauh di atas pemakaian normal.
RATE_LIMIT = (12, 600.0)
_RATE_MAX_KEYS = 20000

VALID_MODES = {"solo", "team", "radar"}
LOG_ID_RE = re.compile(r"^\d{8}T\d{6}Z-[0-9a-f]{12}$")
_DIR_NAME = "futsal_telemetry"


class TelemetryRejected(ValueError):
    """Upload ditolak; ``status`` = kode HTTP yang dikirim ke klien."""

    def __init__(self, status: int, detail: str) -> None:
        super().__init__(detail)
        self.status = status
        self.detail = detail


class UploadRateLimiter:
    """Jendela geser per IP (memori proses; server dijalankan satu proses)."""

    def __init__(self, limit: int = RATE_LIMIT[0], window: float = RATE_LIMIT[1]) -> None:
        self.limit = limit
        self.window = window
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, ip: str, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        with self._lock:
            if len(self._hits) > _RATE_MAX_KEYS:
                for key, hits in list(self._hits.items()):
                    if not hits or now - hits[-1] > self.window:
                        self._hits.pop(key, None)
            hits = self._hits.setdefault(ip, deque())
            while hits and now - hits[0] > self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return False
            hits.append(now)
            return True


def decompress_limited(body: bytes, limit: int = MAX_DECOMPRESSED_BYTES) -> bytes:
    """Gunzip dengan batas ukuran hasil (menolak bom dekompresi)."""
    decomp = zlib.decompressobj(wbits=16 + zlib.MAX_WBITS)
    try:
        out = decomp.decompress(body, limit + 1)
    except zlib.error as exc:
        raise TelemetryRejected(400, "Body bukan gzip yang valid") from exc
    if len(out) > limit or decomp.unconsumed_tail:
        raise TelemetryRejected(413, "Log terlalu besar setelah dekompresi")
    if not decomp.eof:
        raise TelemetryRejected(400, "Gzip terpotong")
    return out


def _is_list(value: Any, max_len: int) -> bool:
    return isinstance(value, list) and len(value) <= max_len


def validate_payload(payload: Any) -> dict[str, Any]:
    """Validasi bentuk log; isi detail tidak ditafsirkan (hanya disimpan)."""
    if not isinstance(payload, dict):
        raise TelemetryRejected(400, "Payload harus objek JSON")
    if payload.get("schemaVersion") != SCHEMA_VERSION:
        raise TelemetryRejected(400, f"schemaVersion harus {SCHEMA_VERSION}")
    if payload.get("mode") not in VALID_MODES:
        raise TelemetryRejected(400, "mode tidak dikenal")
    if not isinstance(payload.get("meta"), dict) or not isinstance(payload.get("summary"), dict):
        raise TelemetryRejected(400, "meta dan summary wajib objek")
    checks = (
        ("events", MAX_EVENTS),
        ("frames", MAX_FRAMES),
        ("shotsDetail", MAX_SHOTS),
        ("teammateShotsDetail", MAX_SHOTS),
        ("frameFields", 64),
    )
    for key, max_len in checks:
        if not _is_list(payload.get(key), max_len):
            raise TelemetryRejected(400, f"{key} wajib list (maks {max_len})")
    if not all(isinstance(f, str) for f in payload["frameFields"]):
        raise TelemetryRejected(400, "frameFields wajib list string")
    return payload


def _text(value: Any, max_len: int = 32) -> str | None:
    return str(value)[:max_len] if isinstance(value, str | int | float) else None


def _int(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return round(float(value), 1) if value == value and abs(value) < 1e6 else None


def _skor(value: Any) -> str | None:
    if isinstance(value, list) and len(value) == 2 and all(_int(v) is not None for v in value):
        return f"{value[0]}-{value[1]}"
    return None


def summarize(
    payload: dict[str, Any], log_id: str, size: int, received_at: datetime
) -> dict[str, Any]:
    """Metadata kecil untuk daftar log (tanpa membuka file gzip)."""
    meta = payload["meta"]
    summary = payload["summary"]
    return {
        "id": log_id,
        "receivedAt": received_at.isoformat(timespec="seconds"),
        "bytes": size,
        "mode": payload["mode"],
        "skor": _text(summary.get("skor")),
        "shots": _int(summary.get("shots")),
        "goals": _int(summary.get("goals")),
        "events": len(payload["events"]),
        "frames": len(payload["frames"]),
        "extensionVersion": _text(meta.get("extensionVersion")),
        "tingkat": _text(meta.get("tingkat")),
        "perTim": _int(meta.get("perTim")),
        "myId": _int(meta.get("myId")),
        # Rekaman bisa mulai di tengah laga (pemain masuk belakangan): skor di atas adalah skor akhir laga.
        "sisaAwal": _number(meta.get("sisaAwal")),
        "skorAwal": _skor(meta.get("skorAwal")),
    }


class FutsalTelemetryStore:
    """File gzip per laga + sidecar metadata di ``runtime_dir/futsal_telemetry``."""

    def __init__(self, runtime_dir: Path) -> None:
        self.dir = Path(runtime_dir) / _DIR_NAME
        self._lock = threading.Lock()

    def _paths(self, log_id: str) -> tuple[Path, Path]:
        return self.dir / f"{log_id}.json.gz", self.dir / f"{log_id}.meta.json"

    def save(self, body: bytes, *, gzipped: bool, now: datetime | None = None) -> dict[str, Any]:
        if len(body) > MAX_UPLOAD_BYTES:
            raise TelemetryRejected(413, "Log terlalu besar")
        raw = decompress_limited(body) if gzipped else body
        try:
            payload = json.loads(raw)
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise TelemetryRejected(400, "JSON tidak valid") from exc
        validate_payload(payload)

        received_at = now or datetime.now(UTC)
        log_id = f"{received_at.strftime('%Y%m%dT%H%M%SZ')}-{secrets.token_hex(6)}"
        stored = body if gzipped else gzip.compress(raw)
        meta = summarize(payload, log_id, len(stored), received_at)
        data_path, meta_path = self._paths(log_id)
        with self._lock:
            self.dir.mkdir(parents=True, exist_ok=True)
            tmp = data_path.with_suffix(".tmp")
            tmp.write_bytes(stored)
            tmp.replace(data_path)
            meta_path.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
            self._prune(received_at)
        return meta

    def _prune(self, now: datetime) -> None:
        cutoff = now - timedelta(days=RETENTION_DAYS)
        files = sorted(self.dir.glob("*.json.gz"))  # nama diawali waktu UTC → urut kronologis
        kept: list[tuple[Path, int]] = []
        for path in files:
            log_id = path.name.removesuffix(".json.gz")
            try:
                ts = datetime.strptime(log_id[:16], "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
            except ValueError:
                continue
            if ts < cutoff:
                self._delete(log_id)
            else:
                kept.append((path, path.stat().st_size))
        total = sum(size for _, size in kept)
        while kept and (total > MAX_TOTAL_BYTES or len(kept) > MAX_FILES):
            path, size = kept.pop(0)
            self._delete(path.name.removesuffix(".json.gz"))
            total -= size

    def _delete(self, log_id: str) -> None:
        for path in self._paths(log_id):
            path.unlink(missing_ok=True)

    def list(self, limit: int = LIST_LIMIT) -> builtins.list[dict[str, Any]]:
        if not self.dir.is_dir():
            return []
        out: builtins.list[dict[str, Any]] = []
        for meta_path in sorted(self.dir.glob("*.meta.json"), reverse=True)[:limit]:
            try:
                out.append(json.loads(meta_path.read_text(encoding="utf-8")))
            except (OSError, json.JSONDecodeError):
                continue
        return out

    def read(self, log_id: str) -> bytes | None:
        if not LOG_ID_RE.fullmatch(log_id):
            return None
        data_path, _ = self._paths(log_id)
        return data_path.read_bytes() if data_path.is_file() else None
