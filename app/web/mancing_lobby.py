"""In-memory Mancing Crew Host Lobby coordinator for Pilot & Numpang extension clients.

Keamanan & ketahanan (audit 2 Des 2026):
- Host menerima ``hostToken`` saat membuat lobby; tamu menerima ``memberToken`` saat mengambil kursi.
  Semua aksi Host (heartbeat, undang, ACC/kick, tutup) dan aksi tamu atas namanya wajib membawa token.
- Nama dibandingkan tanpa beda huruf besar/kecil; satu nama hanya bisa dipakai pemegang tokennya.
- Kick menahan nama tsb ``KICK_BAN_SEC`` detik sehingga heartbeat tamu tidak langsung mengambil kursi lagi.
- Lobby penuh: tamu masuk antrean (FIFO) dan otomatis naik saat kursi kosong.
- Lobby kedaluwarsa disimpan ``LOBBY_GRACE_SEC`` detik; Host yang kembali dengan token yang sama memulihkan tamunya.
- Koneksi WebSocket yang masih terbuka dihitung sebagai tanda hidup (tab tersembunyi tidak kehilangan kursi).
- Daftar publik tidak membagikan posisi; posisi hanya dikirim ke peserta lobby.

Audit 3 Des 2026:
- State hanya di memori proses ini. Server WAJIB dijalankan satu proses (``app/main.py`` memanggil
  ``uvicorn.run`` tanpa ``workers``); beberapa worker akan memecah lobby antarproses.
- Snapshot membawa ``lobbyId`` (acak per lobby) + ``rev`` (naik hanya bila isi berubah) agar klien bisa
  membuang snapshot basi; broadcast hanya dikirim bila ``rev`` berubah (heartbeat diam tidak menyiarkan).
- Satu penyapu (sweeper) global selama ada koneksi WebSocket, bukan satu per koneksi.
- Protokol 2: token WebSocket dikirim di pesan pertama ``{"type":"auth"}`` (tidak lagi di URL). Token di
  query tetap diterima untuk klien protokol 1.
- Batas laju per IP + batas jumlah lobby aktif.
- Host boleh mengirim ``meet`` (titik temu jemput) dan tamu ``speed`` (kecepatan jelajah kapal) untuk
  penjemputan "bertemu di tengah".
"""

from __future__ import annotations

import asyncio
import contextlib
import ipaddress
import json
import secrets
import time
from collections import deque
from typing import Any

from fastapi import APIRouter, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field, ValidationError
from starlette.requests import HTTPConnection

router = APIRouter(prefix="/api/mancing-lobby", tags=["mancing-lobby"])

LOBBY_TTL_SEC = 10.0
MEMBER_TTL_SEC = 45.0
LOBBY_GRACE_SEC = 90.0
KICK_BAN_SEC = 600.0
# Kompatibilitas lobby memakai versi PROTOKOL lobby, bukan versi extension: rilis extension (patch/minor/major)
# tidak pernah memblokir lobby. Naikkan LOBBY_PROTOCOL_VERSION + MIN_LOBBY_PROTOCOL hanya bila format pesan
# REST/WebSocket lobby berubah tidak kompatibel (dan di extension: extension/src/features/mancing/lobby-protocol.ts).
LOBBY_PROTOCOL_VERSION = 2
MIN_LOBBY_PROTOCOL = 1
# Extension lama yang belum mengirim versi protokol: dipetakan dari versi extension (>= 2.18.0 = protokol 1).
# Nilai ini dibekukan; jangan dinaikkan untuk rilis berikutnya.
MIN_EXTENSION_VERSION = "2.18.0"
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_TOKEN_MIN_LEN = 20
_LOBBIES: dict[str, dict[str, Any]] = {}
# Lobby yang Host-nya hilang sementara (refresh/putus): bisa dipulihkan Host dengan token yang sama.
_GRAVEYARD: dict[str, tuple[dict[str, Any], float]] = {}
# Realtime: koneksi WebSocket per kode lobby. REST tetap jadi jalur cadangan (fallback).
_SUBSCRIBERS: dict[str, set[WebSocket]] = {}
# Identitas tiap koneksi WebSocket: (kode, "host" | "guest", kunci nama)
_WS_IDENTITY: dict[WebSocket, tuple[str, str, str]] = {}
# Hitungan koneksi hidup per (kode, peran, kunci nama | None) agar cek "masih tersambung" O(1).
_WS_ALIVE: dict[tuple[str, str, str | None], int] = {}
WS_IDLE_SWEEP_SEC = 5.0
WS_MAX_SUBSCRIBERS_PER_LOBBY = 24
WS_AUTH_TIMEOUT_SEC = 5.0
_SWEEPER: asyncio.Task[None] | None = None

MAX_LOBBIES = 300
# Batas laju per IP: (jumlah, jendela detik). Heartbeat normal = 1 per 4 dtk per klien.
RATE_LIMITS: dict[str, tuple[int, float]] = {
    "create": (6, 60.0),
    "write": (240, 60.0),
    "read": (120, 60.0),
    "ws": (30, 60.0),
}
_RATE: dict[tuple[str, str], deque[float]] = {}
_RATE_MAX_KEYS = 20000

_NOT_FOUND = "Lobby tidak ditemukan atau sudah tutup."


def _parse_version(version: str | None) -> tuple[int, ...]:
    parts: list[int] = []
    for raw in str(version or "").strip().lstrip("vV").split("."):
        digits = "".join(ch for ch in raw if ch.isdigit())
        if not digits:
            break
        parts.append(int(digits))
    return tuple(parts) if parts else (0,)


def _client_protocol(version: str | None, protocol: int | str | None) -> int:
    """Versi protokol lobby klien; klien lama tanpa protokol dipetakan dari versi extension."""
    if protocol is not None and str(protocol).strip():
        try:
            return int(str(protocol).strip())
        except ValueError:
            return 0
    if not version or not str(version).strip():
        return 0
    return 1 if _parse_version(version) >= _parse_version(MIN_EXTENSION_VERSION) else 0


def _is_version_supported(version: str | None, protocol: int | str | None = None) -> bool:
    return _client_protocol(version, protocol) >= MIN_LOBBY_PROTOCOL


def _require_supported_version(version: str | None, protocol: int | None = None) -> None:
    if not _is_version_supported(version, protocol):
        detected = str(version or "tidak diketahui").strip() or "tidak diketahui"
        raise HTTPException(
            status_code=426,
            detail=(
                f"Extension ({detected}) memakai protokol lobby lama. "
                "Silakan update & reload extension."
            ),
        )


def _now() -> float:
    return time.monotonic()


def _key(name: str | None) -> str:
    return str(name or "").strip().lower()


def _new_token() -> str:
    return secrets.token_urlsafe(24)


def _valid_token(token: str | None) -> bool:
    return isinstance(token, str) and len(token) >= _TOKEN_MIN_LEN


def _same_token(expected: str | None, given: str | None) -> bool:
    return bool(expected) and isinstance(given, str) and secrets.compare_digest(expected, given)


def _forbidden(detail: str) -> HTTPException:
    return HTTPException(status_code=403, detail=detail)


def _client_ip(conn: HTTPConnection) -> str:
    """IP klien. Header X-Forwarded-For hanya dipercaya bila koneksi datang dari proxy lokal/privat."""
    host = conn.client.host if conn.client else "unknown"
    try:
        trusted_proxy = (
            ipaddress.ip_address(host).is_private or ipaddress.ip_address(host).is_loopback
        )
    except ValueError:
        trusted_proxy = False
    if trusted_proxy:
        forwarded = conn.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
    return host


def _rate_ok(ip: str, bucket: str, now: float) -> bool:
    limit, window = RATE_LIMITS[bucket]
    if len(_RATE) > _RATE_MAX_KEYS:
        for key, hits in list(_RATE.items()):
            if not hits or now - hits[-1] > window:
                _RATE.pop(key, None)
    hits = _RATE.setdefault((ip, bucket), deque())
    while hits and now - hits[0] > window:
        hits.popleft()
    if len(hits) >= limit:
        return False
    hits.append(now)
    return True


def _rate_limit(conn: HTTPConnection, bucket: str) -> None:
    if not _rate_ok(_client_ip(conn), bucket, _now()):
        raise HTTPException(
            status_code=429, detail="Terlalu banyak permintaan lobby. Coba lagi sebentar."
        )


def _ws_alive(code: str, role: str, key: str | None = None) -> bool:
    return _WS_ALIVE.get((code, role, key), 0) > 0


def _ws_register(ws: WebSocket, identity: tuple[str, str, str]) -> None:
    _WS_IDENTITY[ws] = identity
    code, role, key = identity
    for k in ((code, role, key), (code, role, None)):
        _WS_ALIVE[k] = _WS_ALIVE.get(k, 0) + 1


def _ws_unregister(ws: WebSocket) -> None:
    identity = _WS_IDENTITY.pop(ws, None)
    if identity is None:
        return
    code, role, key = identity
    for k in ((code, role, key), (code, role, None)):
        left = _WS_ALIVE.get(k, 0) - 1
        if left > 0:
            _WS_ALIVE[k] = left
        else:
            _WS_ALIVE.pop(k, None)


def _prune_expired(now: float) -> tuple[list[str], list[str]]:
    """Hapus lobby/tamu kedaluwarsa. Mengembalikan (kode lobby tutup, kode lobby yang anggotanya berubah)."""
    for code, (_lob, dead_at) in list(_GRAVEYARD.items()):
        if now - dead_at > LOBBY_GRACE_SEC:
            _GRAVEYARD.pop(code, None)

    expired_codes: list[str] = []
    for code, lob in list(_LOBBIES.items()):
        if _ws_alive(code, "host"):
            lob["updated_mono"] = now  # Host masih tersambung realtime walau tab tersembunyi
            continue
        if now - lob["updated_mono"] > LOBBY_TTL_SEC:
            expired_codes.append(code)
            _GRAVEYARD[code] = (_LOBBIES.pop(code), now)

    changed_codes: list[str] = []
    for code, lob in _LOBBIES.items():
        members = lob["members"]
        stale: list[str] = []
        for key, member in members.items():
            if _ws_alive(code, "guest", key):
                member["updated_mono"] = now
            elif now - member["updated_mono"] > MEMBER_TTL_SEC:
                stale.append(key)
        for key in stale:
            members.pop(key, None)
        for key, until in list(lob["kicked"].items()):
            if now > until:
                lob["kicked"].pop(key, None)
        if stale:
            _promote_waiting(lob)
            changed_codes.append(code)
    return expired_codes, changed_codes


def _generate_code() -> str:
    for _ in range(20):
        code = "".join(secrets.choice(_ALPHABET) for _ in range(5))
        if code not in _LOBBIES and code not in _GRAVEYARD:
            return code
    return secrets.token_hex(3).upper()


def _guest_capacity(lob: dict[str, Any]) -> int:
    """Kursi tamu = maxSeats (termasuk kursi kapten/host) dikurangi 1."""
    return max(0, int(lob.get("maxSeats") or 1) - 1)


def _occupied_guests(lob: dict[str, Any], exclude: str | None = None) -> set[str]:
    """Kunci nama tamu yang memakai kursi: dapat kursi, sudah di kapal, atau penumpang in-game."""
    names = {key for key, m in lob["members"].items() if m.get("accepted") or m.get("aboard")}
    names.update(_key(p) for p in lob.get("passengers") or [])
    names.discard("")
    names.discard(_key(exclude))
    return names


def _seat_available(lob: dict[str, Any], guest_key: str) -> bool:
    return len(_occupied_guests(lob, exclude=guest_key)) < _guest_capacity(lob)


def _ensure_seat_available(lob: dict[str, Any], guest_key: str) -> None:
    if not _seat_available(lob, guest_key):
        capacity = _guest_capacity(lob)
        raise HTTPException(
            status_code=409,
            detail=f"Kapal penuh ({capacity}/{capacity} kursi tamu). Turunkan/batalkan tamu lain dulu.",
        )


def _waiting_queue(lob: dict[str, Any]) -> list[dict[str, Any]]:
    return sorted(
        (m for m in lob["members"].values() if m.get("waiting")), key=lambda m: m["joinedSeq"]
    )


def _promote_waiting(lob: dict[str, Any]) -> None:
    """Antrean FIFO: tamu terdepan otomatis dapat kursi saat ada yang kosong."""
    for member in _waiting_queue(lob):
        if not _seat_available(lob, member["key"]):
            break
        member["waiting"] = False
        member["accepted"] = True


def _serialize_lobby(lob: dict[str, Any], now: float, *, private: bool) -> dict[str, Any]:
    queue = {m["key"]: idx + 1 for idx, m in enumerate(_waiting_queue(lob))}
    members = []
    for member in lob["members"].values():
        item: dict[str, Any] = {
            "name": member["name"],
            "aboard": member["aboard"],
            "accepted": bool(member.get("accepted")),
            "waiting": bool(member.get("waiting")),
            "queuePos": queue.get(member["key"]),
            "invitedByHost": bool(member.get("invitedByHost")),
            "ageSec": round(max(0.0, now - member["updated_mono"]), 1),
        }
        if private:
            item["pos"] = member.get("pos")
            item["speed"] = member.get("speed")
        members.append(item)
    data: dict[str, Any] = {
        "code": lob["code"],
        "hostName": lob["hostName"],
        "shipName": lob["shipName"],
        "maxSeats": lob["maxSeats"],
        "status": lob["status"],
        "passengers": lob["passengers"],
        "members": members,
        "ageSec": round(max(0.0, now - lob["updated_mono"]), 1),
        "lobbyId": lob.get("lobbyId"),
        "rev": int(lob.get("rev") or 0),
    }
    if private:
        data["spot"] = lob["spot"]
        data["meet"] = lob.get("meet")
    return data


def _content_sig(lob: dict[str, Any]) -> str:
    """Isi lobby yang berarti bagi peserta (tanpa umur/rev) untuk mendeteksi perubahan."""
    snap = _serialize_lobby(lob, 0.0, private=True)
    snap.pop("ageSec", None)
    snap.pop("rev", None)
    for member in snap["members"]:
        member.pop("ageSec", None)
    return json.dumps(snap, sort_keys=True, separators=(",", ":"), default=str)


def _commit(lob: dict[str, Any]) -> bool:
    """Naikkan ``rev`` bila isi lobby berubah sejak commit terakhir."""
    sig = _content_sig(lob)
    if sig == lob.get("sig"):
        return False
    lob["sig"] = sig
    lob["rev"] = int(lob.get("rev") or 0) + 1
    return True


async def _send_safe(ws: WebSocket, message: dict[str, Any]) -> bool:
    try:
        await ws.send_json(message)
        return True
    except Exception:  # koneksi putus/ditutup: buang subscriber
        return False


async def _broadcast(code: str, exclude: WebSocket | None = None) -> None:
    """Kirim snapshot lobby (hanya bila ``rev`` berubah) atau 'closed' ke peserta WebSocket."""
    lob = _LOBBIES.get(code)
    if lob is not None:
        _commit(lob)
        if lob.get("sent_rev") == lob["rev"]:
            return  # heartbeat tanpa perubahan: tidak perlu disiarkan
        lob["sent_rev"] = lob["rev"]
    subs = _SUBSCRIBERS.get(code)
    if not subs:
        return
    message: dict[str, Any] = (
        {"type": "lobby", "lobby": _serialize_lobby(lob, _now(), private=True)}
        if lob is not None
        else {"type": "closed", "code": code, "grace": code in _GRAVEYARD}
    )
    targets = [ws for ws in list(subs) if ws is not exclude]
    results = await asyncio.gather(*(_send_safe(ws, message) for ws in targets))
    for ws, ok in zip(targets, results, strict=True):
        if not ok:
            subs.discard(ws)


async def _kick_ws(code: str, key: str) -> None:
    """Beri tahu & putuskan koneksi realtime tamu yang dikeluarkan Host."""
    for ws, ident in list(_WS_IDENTITY.items()):
        if ident[0] == code and ident[1] == "guest" and ident[2] == key:
            await _send_safe(ws, {"type": "kicked", "code": code})
            _ws_unregister(ws)
            _SUBSCRIBERS.get(code, set()).discard(ws)
            with contextlib.suppress(Exception):
                await ws.close(code=4403)


async def _prune_and_notify(now: float) -> None:
    expired, changed = _prune_expired(now)
    for code in [*expired, *changed]:
        await _broadcast(code)


def _get_lobby(code: str) -> dict[str, Any]:
    lob = _LOBBIES.get(code)
    if lob is None:
        raise HTTPException(status_code=404, detail=_NOT_FOUND)
    return lob


def _require_host(lob: dict[str, Any], token: str | None) -> None:
    if not _same_token(lob.get("hostToken"), token):
        raise _forbidden("Token Host tidak valid untuk lobby ini.")


class SpotModel(BaseModel):
    x: float
    z: float


class MeetModel(BaseModel):
    x: float
    z: float
    name: str = Field(..., min_length=1, max_length=64)


class HostLobbyPayload(BaseModel):
    code: str | None = Field(default=None, max_length=16)
    hostToken: str | None = Field(default=None, max_length=128)
    hostName: str = Field(..., min_length=1, max_length=64)
    shipName: str | None = Field(default=None, max_length=64)
    maxSeats: int = Field(default=4, ge=1, le=10)
    status: str = Field(default="standby", max_length=64)
    spot: SpotModel | None = None
    passengers: list[str] = Field(default_factory=list, max_length=10)
    meet: MeetModel | None = None
    clientVersion: str | None = Field(default=None, max_length=32)
    clientProtocol: int | None = Field(default=None, ge=0, le=1000)


class JoinLobbyPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    memberToken: str | None = Field(default=None, max_length=128)
    aboard: bool = False
    pos: SpotModel | None = None
    speed: float | None = Field(default=None, ge=0, le=1000)
    clientVersion: str | None = Field(default=None, max_length=32)
    clientProtocol: int | None = Field(default=None, ge=0, le=1000)


class LeaveLobbyPayload(BaseModel):
    role: str = Field(default="guest", pattern="^(host|guest)$")
    name: str | None = Field(default=None, max_length=64)
    hostToken: str | None = Field(default=None, max_length=128)
    memberToken: str | None = Field(default=None, max_length=128)


class InviteLobbyPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    hostToken: str | None = Field(default=None, max_length=128)


class DecideLobbyPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    accept: bool = True
    hostToken: str | None = Field(default=None, max_length=128)


@router.get("")
async def list_lobbies(
    request: Request, v: str | None = None, p: str | None = None
) -> dict[str, Any]:
    """List active Mancing Pilot lobbies (tanpa posisi pemain)."""
    _rate_limit(request, "read")
    now = _now()
    await _prune_and_notify(now)
    items = [_serialize_lobby(lob, now, private=False) for lob in _LOBBIES.values()]
    items.sort(key=lambda item: item["ageSec"])
    return {
        "ok": True,
        "minVersion": MIN_EXTENSION_VERSION,
        "protocol": LOBBY_PROTOCOL_VERSION,
        "minProtocol": MIN_LOBBY_PROTOCOL,
        "versionOk": _is_version_supported(v, p) if (v is not None or p is not None) else True,
        "lobbies": items,
    }


def _op_host(
    payload: HostLobbyPayload, now: float, conn: HTTPConnection | None = None
) -> dict[str, Any]:
    _require_supported_version(payload.clientVersion, payload.clientProtocol)
    raw_code = (payload.code or "").strip().upper()
    lob: dict[str, Any] | None = _LOBBIES.get(raw_code) if raw_code else None
    if lob is not None:
        _require_host(lob, payload.hostToken)
        code = raw_code
    elif raw_code and raw_code in _GRAVEYARD:
        grave_lob, _dead_at = _GRAVEYARD[raw_code]
        _require_host(grave_lob, payload.hostToken)
        lob = _LOBBIES[raw_code] = _GRAVEYARD.pop(raw_code)[0]  # pulihkan beserta tamunya
        code = raw_code
    else:
        if len(_LOBBIES) >= MAX_LOBBIES:
            raise HTTPException(
                status_code=429, detail="Server lobby sedang penuh. Coba lagi nanti."
            )
        if conn is not None:
            _rate_limit(conn, "create")
        reuse = len(raw_code) == 5 and raw_code.isalnum() and _valid_token(payload.hostToken)
        code = raw_code if reuse else _generate_code()
        new_lob: dict[str, Any] = {
            "code": code,
            "hostToken": payload.hostToken if reuse else _new_token(),
            "lobbyId": secrets.token_hex(6),
            "rev": 0,
            "members": {},
            "kicked": {},
            "seq": 0,
        }
        lob = _LOBBIES[code] = new_lob

    lob["hostName"] = payload.hostName.strip()
    lob["shipName"] = (payload.shipName or "").strip() or None
    lob["maxSeats"] = payload.maxSeats
    lob["status"] = payload.status.strip() or "standby"
    lob["spot"] = payload.spot.model_dump() if payload.spot else None
    lob["passengers"] = [p.strip() for p in payload.passengers if p.strip()]
    lob["meet"] = (
        {"x": round(payload.meet.x), "z": round(payload.meet.z), "name": payload.meet.name.strip()}
        if payload.meet
        else None
    )
    lob["updated_mono"] = now
    _promote_waiting(lob)
    _commit(lob)

    return {
        "ok": True,
        "code": code,
        "hostToken": lob["hostToken"],
        "lobby": _serialize_lobby(lob, now, private=True),
    }


@router.post("/host")
async def upsert_host_lobby(payload: HostLobbyPayload, request: Request) -> dict[str, Any]:
    """Create or heartbeat a Pilot host lobby."""
    _rate_limit(request, "write")
    now = _now()
    await _prune_and_notify(now)
    result = _op_host(payload, now, request)
    await _broadcast(result["code"])
    return result


@router.get("/{code}")
async def get_lobby(code: str, request: Request) -> dict[str, Any]:
    """Fetch a single Mancing lobby by room code (tanpa posisi pemain)."""
    _rate_limit(request, "read")
    now = _now()
    await _prune_and_notify(now)
    return {
        "ok": True,
        "lobby": _serialize_lobby(_get_lobby(code.strip().upper()), now, private=False),
    }


def _op_join(code: str, payload: JoinLobbyPayload, now: float) -> dict[str, Any]:
    _require_supported_version(payload.clientVersion, payload.clientProtocol)
    lob = _get_lobby(code)
    guest_name = payload.name.strip()
    key = _key(guest_name)
    if key == _key(lob.get("hostName")):
        raise _forbidden("Nama tamu sama dengan Host lobby.")
    if key in lob["kicked"]:
        raise _forbidden("Kamu dikeluarkan Host dari lobby ini.")

    existing = lob["members"].get(key)
    if (
        existing is not None
        and existing.get("token")
        and not _same_token(existing["token"], payload.memberToken)
    ):
        raise _forbidden("Nama ini sudah dipakai tamu lain di lobby ini.")

    if existing is None:
        lob["seq"] += 1
        existing = {
            "name": guest_name,
            "key": key,
            "accepted": False,
            "waiting": False,
            "invitedByHost": False,
            "joinedSeq": lob["seq"],
        }
        lob["members"][key] = existing
    if not existing.get("token"):
        # Token dari sesi lama (server restart/lobby dipulihkan) dipakai ulang agar tamu tetap dikenali
        existing["token"] = (
            payload.memberToken if _valid_token(payload.memberToken) else _new_token()
        )

    passengers = {_key(p) for p in lob.get("passengers") or []}
    # "Di kapal" hanya dipercaya bila Host juga melaporkan nama ini sebagai penumpang in-game
    existing["aboard"] = bool(payload.aboard and key in passengers)
    existing["pos"] = payload.pos.model_dump() if payload.pos else None
    # Dibulatkan 0.5 agar fluktuasi kecil tidak memicu broadcast tiap heartbeat
    existing["speed"] = round(payload.speed * 2) / 2 if payload.speed else None
    existing["updated_mono"] = now

    if not (existing.get("accepted") or existing["aboard"]):
        queue_ahead = [m for m in _waiting_queue(lob) if m["joinedSeq"] < existing["joinedSeq"]]
        if not queue_ahead and _seat_available(lob, key):
            existing["accepted"] = True
            existing["waiting"] = False
        else:
            existing["waiting"] = True
    else:
        existing["accepted"] = True
        existing["waiting"] = False
    _commit(lob)

    return {
        "ok": True,
        "memberToken": existing["token"],
        "lobby": _serialize_lobby(lob, now, private=True),
    }


@router.post("/{code}/join")
async def join_lobby(code: str, payload: JoinLobbyPayload, request: Request) -> dict[str, Any]:
    """Register or heartbeat a Numpang guest; siapa cepat dia dapat kursi, sisanya antre."""
    _rate_limit(request, "write")
    now = _now()
    await _prune_and_notify(now)
    norm_code = code.strip().upper()
    result = _op_join(norm_code, payload, now)
    await _broadcast(norm_code)
    return result


@router.post("/{code}/invite")
async def invite_lobby(code: str, payload: InviteLobbyPayload, request: Request) -> dict[str, Any]:
    """Host mengundang pemain (tidak memakai kursi sampai tamu join)."""
    _rate_limit(request, "write")
    now = _now()
    await _prune_and_notify(now)
    norm_code = code.strip().upper()
    lob = _get_lobby(norm_code)
    _require_host(lob, payload.hostToken)

    guest_name = payload.name.strip()
    key = _key(guest_name)
    lob["kicked"].pop(key, None)  # undangan Host mencabut kick sebelumnya
    existing = lob["members"].get(key)
    if existing is None or not (existing.get("accepted") or existing.get("aboard")):
        _ensure_seat_available(lob, key)
    if existing is None:
        lob["seq"] += 1
        lob["members"][key] = {
            "name": guest_name,
            "key": key,
            "token": None,
            "aboard": False,
            "accepted": False,
            "waiting": False,
            "invitedByHost": True,
            "joinedSeq": lob["seq"],
            "pos": None,
            "updated_mono": now,
        }
    else:
        existing["invitedByHost"] = True
        existing["updated_mono"] = now
    _commit(lob)
    await _broadcast(norm_code)
    return {"ok": True, "lobby": _serialize_lobby(lob, now, private=True)}


@router.post("/{code}/decide")
async def decide_lobby(code: str, payload: DecideLobbyPayload, request: Request) -> dict[str, Any]:
    """Host: beri kursi (accept) atau keluarkan tamu (reject = kick sementara)."""
    _rate_limit(request, "write")
    now = _now()
    await _prune_and_notify(now)
    norm_code = code.strip().upper()
    lob = _get_lobby(norm_code)
    _require_host(lob, payload.hostToken)

    key = _key(payload.name)
    member = lob["members"].get(key)
    if not payload.accept:
        lob["members"].pop(key, None)
        lob["kicked"][key] = now + KICK_BAN_SEC
        _promote_waiting(lob)
        _commit(lob)
        await _kick_ws(norm_code, key)
        await _broadcast(norm_code)
        return {"ok": True, "lobby": _serialize_lobby(lob, now, private=True)}

    if member is None or not (member.get("accepted") or member.get("aboard")):
        _ensure_seat_available(lob, key)
    if member is None:
        lob["seq"] += 1
        member = lob["members"][key] = {
            "name": payload.name.strip(),
            "key": key,
            "token": None,
            "aboard": False,
            "invitedByHost": False,
            "joinedSeq": lob["seq"],
            "pos": None,
        }
    member["accepted"] = True
    member["waiting"] = False
    member["updated_mono"] = now
    _commit(lob)
    await _broadcast(norm_code)
    return {"ok": True, "lobby": _serialize_lobby(lob, now, private=True)}


@router.post("/{code}/leave")
async def leave_lobby(code: str, payload: LeaveLobbyPayload, request: Request) -> dict[str, Any]:
    """Close a lobby (host, wajib hostToken) or remove a guest (wajib memberToken bila sudah join)."""
    _rate_limit(request, "write")
    now = _now()
    await _prune_and_notify(now)
    norm_code = code.strip().upper()
    lob = _LOBBIES.get(norm_code)
    if lob is None:
        grave = _GRAVEYARD.get(norm_code)
        if (
            payload.role == "host"
            and grave
            and _same_token(grave[0].get("hostToken"), payload.hostToken)
        ):
            _GRAVEYARD.pop(norm_code, None)
        return {"ok": True, "closed": True}

    if payload.role == "host":
        _require_host(lob, payload.hostToken)
        _LOBBIES.pop(norm_code, None)
        _GRAVEYARD.pop(norm_code, None)
        await _broadcast(norm_code)
        return {"ok": True, "closed": True}

    key = _key(payload.name)
    member = lob["members"].get(key)
    if member is not None:
        if member.get("token") and not _same_token(member["token"], payload.memberToken):
            raise _forbidden("Token tamu tidak valid.")
        lob["members"].pop(key, None)
        _promote_waiting(lob)
    _commit(lob)
    await _broadcast(norm_code)
    return {"ok": True, "closed": False, "lobby": _serialize_lobby(lob, now, private=False)}


def _ws_result(op: str, req_id: Any, status: int, data: dict[str, Any]) -> dict[str, Any]:
    """Bentuk balasan sama dengan respons REST ({ok,status,data}) agar klien memakai handler yang sama."""
    return {
        "type": "result",
        "op": op,
        "reqId": req_id,
        "ok": 200 <= status < 300,
        "status": status,
        "data": data,
    }


def _ws_identify(code: str, token: str | None) -> tuple[str, str, str] | None:
    lob = _LOBBIES.get(code)
    if lob is None or not token:
        return None
    if _same_token(lob.get("hostToken"), token):
        return (code, "host", _key(lob.get("hostName")))
    for key, member in lob["members"].items():
        if member.get("token") and _same_token(member["token"], token):
            return (code, "guest", key)
    return None


async def _sweep_loop() -> None:
    """Satu penyapu global: sapu lobby kedaluwarsa selama masih ada koneksi WebSocket."""
    while _SUBSCRIBERS:
        await asyncio.sleep(WS_IDLE_SWEEP_SEC)
        await _prune_and_notify(_now())


def _ensure_sweeper() -> None:
    global _SWEEPER
    loop = asyncio.get_running_loop()
    if _SWEEPER is not None and not _SWEEPER.done() and _SWEEPER.get_loop() is loop:
        return
    _SWEEPER = loop.create_task(_sweep_loop())


async def _ws_auth_token(websocket: WebSocket, query_token: str | None) -> str | None:
    """Protokol 2: token di pesan pertama {"type":"auth","token":...}; protokol 1: token di query."""
    if query_token:
        return query_token
    try:
        first = await asyncio.wait_for(websocket.receive_json(), timeout=WS_AUTH_TIMEOUT_SEC)
    except (TimeoutError, WebSocketDisconnect, ValueError):
        return None
    if (
        isinstance(first, dict)
        and first.get("type") == "auth"
        and isinstance(first.get("token"), str)
    ):
        return first["token"]
    return None


@router.websocket("/ws/{code}")
async def lobby_websocket(
    websocket: WebSocket,
    code: str,
    v: str | None = None,
    token: str | None = None,
    p: str | None = None,
) -> None:
    """Kanal realtime lobby khusus peserta (wajib token Host/tamu).

    Pesan klien: {"type":"auth","token"} (pertama, protokol 2) | {"type":"ping"} |
    {"type":"host","payload":HostLobbyPayload} | {"type":"join","payload":JoinLobbyPayload}.
    Pesan server: lobby | closed | kicked | result | pong | error.
    """
    norm_code = code.strip().upper()
    await websocket.accept()
    if not _rate_ok(_client_ip(websocket), "ws", _now()):
        await _send_safe(
            websocket, {"type": "error", "status": 429, "detail": "Terlalu banyak koneksi lobby."}
        )
        await websocket.close(code=4429)
        return
    if not _is_version_supported(v, p):
        await _send_safe(
            websocket, {"type": "error", "status": 426, "detail": "Versi extension tidak didukung."}
        )
        await websocket.close(code=4426)
        return
    token = await _ws_auth_token(websocket, token)
    await _prune_and_notify(_now())
    identity = _ws_identify(norm_code, token)
    if identity is None:
        status = 404 if norm_code not in _LOBBIES else 403
        await _send_safe(
            websocket,
            {
                "type": "error",
                "status": status,
                "detail": "Token lobby tidak valid atau lobby tutup.",
            },
        )
        await websocket.close(code=4000 + status)
        return
    subs = _SUBSCRIBERS.setdefault(norm_code, set())
    if len(subs) >= WS_MAX_SUBSCRIBERS_PER_LOBBY:
        await _send_safe(
            websocket, {"type": "error", "status": 429, "detail": "Terlalu banyak koneksi lobby."}
        )
        await websocket.close(code=4429)
        return
    subs.add(websocket)
    _ws_register(websocket, identity)
    role = identity[1]
    try:
        now = _now()
        lob_now = _LOBBIES[norm_code]
        _commit(lob_now)
        await _send_safe(
            websocket,
            {"type": "lobby", "lobby": _serialize_lobby(lob_now, now, private=True)},
        )
        _ensure_sweeper()
        while True:
            message = await websocket.receive_json()
            if not isinstance(message, dict):
                continue
            kind = message.get("type")
            req_id = message.get("reqId")
            if kind == "ping":
                await _send_safe(websocket, {"type": "pong", "reqId": req_id})
                continue
            if kind == "auth":
                continue  # auth ganda (klien sambung ulang) diabaikan
            if not _rate_ok(_client_ip(websocket), "write", _now()):
                await _send_safe(
                    websocket,
                    _ws_result(
                        str(kind), req_id, 429, {"detail": "Terlalu banyak permintaan lobby."}
                    ),
                )
                continue
            if kind not in ("host", "join") or (kind == "host") != (role == "host"):
                await _send_safe(
                    websocket,
                    _ws_result(str(kind), req_id, 400, {"detail": "Tipe pesan tidak dikenal."}),
                )
                continue
            now = _now()
            await _prune_and_notify(now)
            try:
                raw_payload = (
                    message.get("payload") if isinstance(message.get("payload"), dict) else {}
                )
                if kind == "host":
                    host_payload = HostLobbyPayload.model_validate(
                        {**raw_payload, "code": norm_code}
                    )
                    result = _op_host(host_payload, now, websocket)
                else:
                    result = _op_join(norm_code, JoinLobbyPayload.model_validate(raw_payload), now)
            except HTTPException as exc:
                await _send_safe(
                    websocket, _ws_result(kind, req_id, exc.status_code, {"detail": exc.detail})
                )
                continue
            except ValidationError as exc:
                await _send_safe(
                    websocket,
                    _ws_result(
                        kind,
                        req_id,
                        422,
                        {"detail": exc.errors(include_url=False, include_context=False)},
                    ),
                )
                continue
            await _send_safe(websocket, _ws_result(kind, req_id, 200, result))
            await _broadcast(norm_code, exclude=websocket)
    except (WebSocketDisconnect, ValueError):
        pass  # ValueError: frame bukan JSON valid
    finally:
        _ws_unregister(websocket)
        subs.discard(websocket)
        if not subs:
            _SUBSCRIBERS.pop(norm_code, None)
        with contextlib.suppress(Exception):
            await websocket.close()
