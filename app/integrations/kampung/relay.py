"""Relay auto kebutuhan lewat extension Chrome.

Worker server tetap satu-satunya otak auto kebutuhan. Selama extension pengguna aktif (tab game terbuka dan
terhubung), request game milik alur kebutuhan dikirim lewat browser pengguna (cookie, IP, dan header asli
peramban) alih-alih langsung dari server. Saat extension offline, transport kembali ke HTTP langsung.

Jalur: worker -> ``RelayTransport`` -> Unix socket ``relay.sock`` (control app) -> WebSocket extension ->
content script tab game (``fetch`` same-origin) -> balik dengan urutan yang sama.

``RELAY_ROUTES`` adalah batas izin relay. Daftar yang sama ada di
``extension/src/features/kebutuhan/relay-routes.ts``; kesamaannya ditegakkan
``tests/unit/test_kebutuhan_relay.py``. Jangan menambah jalur di luar alur kebutuhan.
"""

import asyncio
import contextlib
import json
import re
from typing import Any

import httpx

RELAY_PROTOCOL_VERSION = 1
RELAY_SOCKET_ENV = "OJOL_RELAY_SOCKET"
RELAY_SOCKET_NAME = "relay.sock"
# Batas request API worker 30 dtk; relay menyisakan ruang untuk Unix socket.
RELAY_TIMEOUT_SECONDS = 25.0
MAX_RELAY_BODY = 2_000_000
# Tab game dianggap masih terbuka sebentar setelah koneksi extension putus (muat ulang/pindah halaman) dan setelah
# control app restart (extension perlu waktu menyambung ulang).
PRESENCE_GRACE_SECONDS = 90.0

_UUID = r"[a-f0-9-]{36}"
RELAY_ROUTES: tuple[tuple[str, str], ...] = (
    ("GET", r"/api/game/me"),
    ("GET", r"/api/time"),
    ("GET", r"/api/ojol"),
    ("GET", r"/api/kebutuhan"),
    ("GET", r"/api/kebutuhan\?tempat=fisik"),
    ("GET", r"/api/tujuan"),
    ("GET", r"/api/bpjs"),
    ("GET", rf"/api/shops/{_UUID}"),
    ("GET", rf"/api/facilities/{_UUID}"),
    ("GET", rf"/api/minigame\?projectId={_UUID}&game=[a-zA-Z0-9_-]+"),
    ("POST", rf"/api/shops/{_UUID}/buy"),
    ("POST", rf"/api/facilities/{_UUID}/(?:use|kuis|kegiatan)"),
    ("POST", r"/api/minigame"),
    ("POST", r"/api/rumah/kamar-mandi"),
    ("POST", r"/api/bpjs/bayar"),
)
_COMPILED = tuple((method, re.compile(pattern)) for method, pattern in RELAY_ROUTES)


def relay_allowed(method: str, target: str) -> bool:
    """``target`` = path + query mentah (mis. ``/api/kebutuhan?tempat=fisik``)."""
    if len(target) > 300 or ".." in target or "//" in target:
        return False
    return any(m == method and p.fullmatch(target) for m, p in _COMPILED)


def _target(request: httpx.Request) -> str:
    raw = request.url.raw_path.decode("ascii", "replace")
    return raw


class RelayNotSent(Exception):
    """Hub tidak bisa dihubungi: request belum terkirim ke extension (aman memakai HTTP langsung)."""


async def relay_call(socket_path: str, message: dict[str, Any], timeout: float) -> dict[str, Any]:
    """Satu permintaan JSON-baris ke hub relay.

    ``RelayNotSent`` hanya bila koneksi ke hub gagal (belum ada yang terkirim). Galat setelah baris
    terkirim (timeout, koneksi putus, balasan kosong) dinaikkan apa adanya: request mungkin sudah
    dijalankan browser.
    """
    try:
        reader, writer = await asyncio.wait_for(
            asyncio.open_unix_connection(socket_path), timeout=2.0
        )
    except (OSError, TimeoutError) as exc:
        raise RelayNotSent from exc
    try:
        writer.write(json.dumps(message).encode() + b"\n")
        await writer.drain()
        line = await asyncio.wait_for(reader.readline(), timeout=timeout)
    finally:
        writer.close()
        with contextlib.suppress(OSError):
            await writer.wait_closed()
    reply = json.loads(line.decode()) if line else None
    if not isinstance(reply, dict):
        raise ValueError("Balasan relay tidak valid")
    return reply


async def game_present(socket_path: str | None, account_id: str | None) -> bool | None:
    """Apakah pengguna sedang membuka game (extension tersambung ke hub, dengan masa tenggang)?

    ``None`` = tidak bisa ditanyakan (hub belum berjalan/restart, socket tidak ada, galat): pemanggil memakai
    nilai terakhir, agar deploy atau gangguan sesaat tidak menjeda fitur. Hanya jawaban eksplisit hub yang dipakai.
    """
    if not socket_path or not account_id:
        return None
    try:
        reply = await relay_call(
            socket_path, {"type": "presence", "account_id": account_id}, timeout=3.0
        )
    except (RelayNotSent, OSError, TimeoutError, ValueError):
        return None
    present = reply.get("present")
    return present if type(present) is bool else None


class RelayTransport(httpx.AsyncBaseTransport):
    """Kirim request kebutuhan lewat extension bila aktif; selain itu HTTP langsung.

    - Hub tidak bisa dihubungi / extension offline / extension menolak sebelum fetch -> HTTP langsung.
    - GET yang gagal setelah terkirim -> HTTP langsung (baca saja, aman diulang).
    - POST yang gagal setelah terkirim -> ``httpx.ReadError``: tidak pernah diulang langsung; dicatat
      sebagai hasil belum pasti dan direkonsiliasi journal (mencegah pembelian ganda).
    """

    def __init__(self, direct: httpx.AsyncBaseTransport, socket_path: str, account_id: str):
        self.direct = direct
        self.socket_path = socket_path
        self.account_id = account_id

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        target = _target(request)
        if not relay_allowed(request.method, target):
            return await self.direct.handle_async_request(request)
        body = None
        if request.method == "POST":
            content = await request.aread()
            body = content.decode() if content else None
        try:
            reply = await relay_call(
                self.socket_path,
                {
                    "account_id": self.account_id,
                    "method": request.method,
                    "path": target,
                    "body": body,
                },
                timeout=RELAY_TIMEOUT_SECONDS + 3,
            )
        except RelayNotSent:
            return await self.direct.handle_async_request(request)
        except (OSError, TimeoutError, ValueError):
            reply = {"status": "error"}
        status = reply.get("status")
        if status == "offline" or (status != "ok" and request.method == "GET"):
            return await self.direct.handle_async_request(request)
        if status != "ok":
            raise httpx.ReadError("Relay extension terputus", request=request)
        code = reply.get("code")
        text = reply.get("body")
        if type(code) is not int or not 0 <= code <= 599 or not isinstance(text, str):
            raise httpx.ReadError("Balasan relay extension tidak valid", request=request)
        content_type = reply.get("content_type")
        headers = {"content-type": content_type} if isinstance(content_type, str) else {}
        if code == 0:
            # fetch(redirect: "manual") -> opaqueredirect; worker menolak redirect sebagai sesi ditolak.
            code = 302
        return httpx.Response(code, headers=headers, content=text.encode(), request=request)

    async def aclose(self) -> None:
        await self.direct.aclose()
