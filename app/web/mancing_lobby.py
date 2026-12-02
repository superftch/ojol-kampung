"""In-memory Mancing Crew Host Lobby coordinator for Pilot & Numpang extension clients."""

from __future__ import annotations

import secrets
import time
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/mancing-lobby", tags=["mancing-lobby"])

LOBBY_TTL_SEC = 10.0
MEMBER_TTL_SEC = 45.0
MIN_EXTENSION_VERSION = "2.11.0"
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_LOBBIES: dict[str, dict[str, Any]] = {}


def _parse_version(version: str | None) -> tuple[int, ...]:
    parts: list[int] = []
    for raw in str(version or "").strip().lstrip("vV").split("."):
        digits = "".join(ch for ch in raw if ch.isdigit())
        if not digits:
            break
        parts.append(int(digits))
    return tuple(parts) if parts else (0,)


def _is_version_supported(version: str | None) -> bool:
    if not version or not str(version).strip():
        return False
    return _parse_version(version) >= _parse_version(MIN_EXTENSION_VERSION)


def _require_supported_version(version: str | None) -> None:
    if not _is_version_supported(version):
        detected = str(version or "tidak diketahui").strip() or "tidak diketahui"
        raise HTTPException(
            status_code=426,
            detail=(
                f"Versi extension tidak didukung ({detected}). "
                f"Wajib >= v{MIN_EXTENSION_VERSION}; silakan update & reload extension."
            ),
        )


def _now() -> float:
    return time.monotonic()


def _prune_expired(now: float) -> None:
    expired_codes = [
        code for code, lob in _LOBBIES.items() if now - lob["updated_mono"] > LOBBY_TTL_SEC
    ]
    for code in expired_codes:
        _LOBBIES.pop(code, None)

    for lob in _LOBBIES.values():
        members = lob["members"]
        stale = [name for name, m in members.items() if now - m["updated_mono"] > MEMBER_TTL_SEC]
        for name in stale:
            members.pop(name, None)


def _generate_code() -> str:
    for _ in range(20):
        code = "".join(secrets.choice(_ALPHABET) for _ in range(5))
        if code not in _LOBBIES:
            return code
    return secrets.token_hex(3).upper()


def _serialize_lobby(lob: dict[str, Any], now: float) -> dict[str, Any]:
    return {
        "code": lob["code"],
        "hostName": lob["hostName"],
        "shipName": lob["shipName"],
        "maxSeats": lob["maxSeats"],
        "status": lob["status"],
        "spot": lob["spot"],
        "passengers": lob["passengers"],
        "members": [
            {
                "name": m["name"],
                "aboard": m["aboard"],
                "accepted": bool(m.get("accepted", False)),
                "invitedByHost": bool(m.get("invitedByHost", False)),
                "pos": m["pos"],
                "ageSec": round(max(0.0, now - m["updated_mono"]), 1),
            }
            for m in lob["members"].values()
        ],
        "ageSec": round(max(0.0, now - lob["updated_mono"]), 1),
    }


def _guest_capacity(lob: dict[str, Any]) -> int:
    """Kursi tamu = maxSeats (termasuk kursi kapten/host) dikurangi 1."""
    return max(0, int(lob.get("maxSeats") or 1) - 1)


def _occupied_guests(lob: dict[str, Any], exclude: str | None = None) -> set[str]:
    """Nama tamu (lowercase) yang sudah memakai kursi: di-ACC, sudah di kapal, atau penumpang in-game."""
    skip = (exclude or "").strip().lower()
    names = {
        str(m.get("name", "")).strip().lower()
        for m in lob["members"].values()
        if m.get("accepted") or m.get("aboard")
    }
    names.update(str(p).strip().lower() for p in lob.get("passengers") or [])
    names.discard("")
    names.discard(skip)
    return names


def _ensure_seat_available(lob: dict[str, Any], guest_name: str) -> None:
    capacity = _guest_capacity(lob)
    if len(_occupied_guests(lob, exclude=guest_name)) >= capacity:
        raise HTTPException(
            status_code=409,
            detail=f"Kapal penuh ({capacity}/{capacity} kursi tamu). Turunkan/batalkan tamu lain dulu.",
        )


class SpotModel(BaseModel):
    x: float
    z: float


class HostLobbyPayload(BaseModel):
    code: str | None = Field(default=None, max_length=16)
    hostName: str = Field(..., min_length=1, max_length=64)
    shipName: str | None = Field(default=None, max_length=64)
    maxSeats: int = Field(default=4, ge=1, le=10)
    status: str = Field(default="standby", max_length=64)
    spot: SpotModel | None = None
    passengers: list[str] = Field(default_factory=list, max_length=10)
    clientVersion: str | None = Field(default=None, max_length=32)


class JoinLobbyPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    aboard: bool = False
    pos: SpotModel | None = None
    clientVersion: str | None = Field(default=None, max_length=32)


class LeaveLobbyPayload(BaseModel):
    role: str = Field(default="guest", pattern="^(host|guest)$")
    name: str | None = Field(default=None, max_length=64)


class InviteLobbyPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)


class DecideLobbyPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    accept: bool = True


@router.get("")
async def list_lobbies(v: str | None = None) -> dict[str, Any]:
    """List active Mancing Pilot lobbies."""
    now = _now()
    _prune_expired(now)
    items = [_serialize_lobby(lob, now) for lob in _LOBBIES.values()]
    items.sort(key=lambda item: item["ageSec"])
    return {
        "ok": True,
        "minVersion": MIN_EXTENSION_VERSION,
        "versionOk": _is_version_supported(v) if v is not None else True,
        "lobbies": items,
    }


@router.post("/host")
async def upsert_host_lobby(payload: HostLobbyPayload) -> dict[str, Any]:
    """Create or heartbeat a Pilot host lobby."""
    _require_supported_version(payload.clientVersion)
    now = _now()
    _prune_expired(now)

    raw_code = (payload.code or "").strip().upper()
    if raw_code and (raw_code in _LOBBIES or (len(raw_code) == 5 and raw_code.isalnum())):
        code = raw_code
    else:
        code = _generate_code()
    lob = _LOBBIES.setdefault(code, {"code": code, "members": {}})

    lob["hostName"] = payload.hostName.strip()
    lob["shipName"] = (payload.shipName or "").strip() or None
    lob["maxSeats"] = payload.maxSeats
    lob["status"] = payload.status.strip() or "standby"
    lob["spot"] = payload.spot.model_dump() if payload.spot else None
    lob["passengers"] = [p.strip() for p in payload.passengers if p.strip()]
    lob["updated_mono"] = now

    return {"ok": True, "code": code, "lobby": _serialize_lobby(lob, now)}


@router.get("/{code}")
async def get_lobby(code: str) -> dict[str, Any]:
    """Fetch a single Mancing lobby by room code."""
    now = _now()
    _prune_expired(now)
    lob = _LOBBIES.get(code.strip().upper())
    if lob is None:
        raise HTTPException(status_code=404, detail="Lobby tidak ditemukan atau sudah tutup.")
    return {"ok": True, "lobby": _serialize_lobby(lob, now)}


@router.post("/{code}/join")
async def join_lobby(code: str, payload: JoinLobbyPayload) -> dict[str, Any]:
    """Register or heartbeat a Numpang guest; joining claims a seat immediately (first come, first served)."""
    _require_supported_version(payload.clientVersion)
    now = _now()
    _prune_expired(now)
    lob = _LOBBIES.get(code.strip().upper())
    if lob is None:
        raise HTTPException(status_code=404, detail="Lobby tidak ditemukan atau sudah tutup.")

    guest_name = payload.name.strip()
    existing = lob["members"].get(guest_name, {})
    # Tanpa ACC Host: siapa cepat dia dapat kursi. Tamu yang sudah duduk tetap boleh heartbeat walau penuh.
    already_seated = bool(existing.get("accepted") or existing.get("aboard"))
    if not already_seated and not payload.aboard:
        _ensure_seat_available(lob, guest_name)
    lob["members"][guest_name] = {
        "name": guest_name,
        "aboard": payload.aboard,
        "accepted": True,
        "invitedByHost": bool(existing.get("invitedByHost", False)),
        "pos": payload.pos.model_dump() if payload.pos else None,
        "updated_mono": now,
    }
    return {"ok": True, "lobby": _serialize_lobby(lob, now)}


@router.post("/{code}/invite")
async def invite_lobby(code: str, payload: InviteLobbyPayload) -> dict[str, Any]:
    """Send an extension-level invite from Host to a friend after lobby is created."""
    now = _now()
    _prune_expired(now)
    lob = _LOBBIES.get(code.strip().upper())
    if lob is None:
        raise HTTPException(status_code=404, detail="Lobby tidak ditemukan atau sudah tutup.")

    guest_name = payload.name.strip()
    existing = lob["members"].get(guest_name, {})
    if not (existing.get("accepted") or existing.get("aboard")):
        _ensure_seat_available(lob, guest_name)
    lob["members"][guest_name] = {
        "name": guest_name,
        "aboard": bool(existing.get("aboard", False)),
        "accepted": bool(existing.get("accepted", False)),
        "invitedByHost": True,
        "pos": existing.get("pos"),
        "updated_mono": now,
    }
    return {"ok": True, "lobby": _serialize_lobby(lob, now)}


@router.post("/{code}/decide")
async def decide_lobby(code: str, payload: DecideLobbyPayload) -> dict[str, Any]:
    """Accept or reject an extension-level lobby invite/join request."""
    now = _now()
    _prune_expired(now)
    lob = _LOBBIES.get(code.strip().upper())
    if lob is None:
        raise HTTPException(status_code=404, detail="Lobby tidak ditemukan atau sudah tutup.")

    guest_name = payload.name.strip()
    member = lob["members"].get(guest_name)
    if not payload.accept:
        lob["members"].pop(guest_name, None)
        return {"ok": True, "lobby": _serialize_lobby(lob, now)}

    already_seated = member is not None and (member.get("accepted") or member.get("aboard"))
    if not already_seated:
        _ensure_seat_available(lob, guest_name)

    if member is None:
        member = {
            "name": guest_name,
            "aboard": False,
            "invitedByHost": False,
            "pos": None,
            "accepted": True,
            "updated_mono": now,
        }
        lob["members"][guest_name] = member
    else:
        member["accepted"] = True
        member["updated_mono"] = now
    return {"ok": True, "lobby": _serialize_lobby(lob, now)}


@router.post("/{code}/leave")
async def leave_lobby(code: str, payload: LeaveLobbyPayload) -> dict[str, Any]:
    """Close a lobby (host) or remove a guest from it."""
    now = _now()
    _prune_expired(now)
    norm_code = code.strip().upper()
    lob = _LOBBIES.get(norm_code)
    if lob is None:
        return {"ok": True, "closed": True}

    if payload.role == "host":
        _LOBBIES.pop(norm_code, None)
        return {"ok": True, "closed": True}

    if payload.name:
        lob["members"].pop(payload.name.strip(), None)
    return {"ok": True, "closed": False, "lobby": _serialize_lobby(lob, now)}
