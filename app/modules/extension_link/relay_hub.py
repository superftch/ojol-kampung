"""Hub relay auto kebutuhan di control app.

Satu koneksi WebSocket extension per akun game (koneksi terbaru menggantikan yang lama). Worker akun
bertanya lewat Unix socket ``relay.sock``; hub meneruskan request yang lolos ``relay_allowed`` ke extension
akun itu, atau membalas ``offline`` agar worker memakai HTTP langsung. Hub tidak memutuskan apa pun:
logika auto kebutuhan tetap di worker.
"""

import asyncio
import contextlib
import json
import logging
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from uuid import uuid4

from fastapi import WebSocket

from app.integrations.kampung.relay import MAX_RELAY_BODY, RELAY_TIMEOUT_SECONDS, relay_allowed

logger = logging.getLogger("ojol.relay")
MAX_SOCKET_LINE = MAX_RELAY_BODY * 2
# Galat extension yang pasti terjadi sebelum fetch ke game.
NOT_SENT_ERRORS = frozenset({"no_tab", "rejected", "account_changed"})
# Tab game dianggap masih terbuka sebentar setelah koneksi putus: muat ulang/pindah halaman memutus Port
# sesaat, dan fitur "jeda saat game ditutup" tidak boleh berkedip.
PRESENCE_GRACE_SECONDS = 90.0


@dataclass(eq=False)
class RelayConnection:
    websocket: WebSocket
    account_id: str
    pending: dict[str, asyncio.Future] = field(default_factory=dict)
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    connected_at: float = field(default_factory=time.time)

    async def send(self, message: dict[str, Any]) -> None:
        async with self.send_lock:
            await self.websocket.send_json(message)

    def resolve(self, message: dict[str, Any]) -> None:
        future = self.pending.get(str(message.get("id", "")))
        if future and not future.done():
            future.set_result(message)

    def fail_all(self) -> None:
        for future in self.pending.values():
            if not future.done():
                future.set_result({"error": "disconnected"})
        self.pending.clear()


def parse_relay_response(message: dict[str, Any]) -> dict[str, Any]:
    """Balasan extension (tidak tepercaya) -> balasan Unix socket untuk worker."""
    error = message.get("error")
    if error in NOT_SENT_ERRORS:
        # Extension menolak sebelum fetch (tidak ada tab, di luar allowlist, akun game berganti).
        return {"status": "offline"}
    if error is not None:
        return {"status": "error"}
    code, body, content_type = message.get("code"), message.get("body"), message.get("contentType")
    if type(code) is not int or not 0 <= code <= 599:
        return {"status": "error"}
    if not isinstance(body, str) or len(body) > MAX_RELAY_BODY:
        return {"status": "error"}
    reply: dict[str, Any] = {"status": "ok", "code": code, "body": body}
    if isinstance(content_type, str) and len(content_type) <= 200:
        reply["content_type"] = content_type
    return reply


class RelayHub:
    def __init__(self, socket_path: Path):
        self.socket_path = socket_path
        self.connections: dict[str, RelayConnection] = {}
        self.server: asyncio.Server | None = None
        self._start_lock = asyncio.Lock()
        # Waktu (monotonic) koneksi terakhir akun putus; dipakai masa tenggang ``present``.
        self.left_at: dict[str, float] = {}
        # Control app baru (re)start: extension butuh waktu menyambung ulang, jadi semua akun dianggap hadir.
        self.started_at = time.monotonic()

    def online(self, account_id: str) -> bool:
        return account_id in self.connections

    def present(self, account_id: str) -> bool:
        """Ada tab game terbuka (extension tersambung), atau baru putus dalam masa tenggang."""
        if account_id in self.connections:
            return True
        if time.monotonic() - self.started_at < PRESENCE_GRACE_SECONDS:
            return True
        left = self.left_at.get(account_id)
        return left is not None and time.monotonic() - left < PRESENCE_GRACE_SECONDS

    async def ensure_server(self) -> None:
        """Unix socket dibuat saat extension pertama tersambung; sebelum itu worker langsung HTTP."""
        async with self._start_lock:
            if self.server is not None:
                return
            self.socket_path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            self.socket_path.unlink(missing_ok=True)
            self.server = await asyncio.start_unix_server(
                self._handle_client, path=str(self.socket_path), limit=MAX_SOCKET_LINE
            )
            self.socket_path.chmod(0o600)

    async def close(self) -> None:
        for conn in list(self.connections.values()):
            conn.fail_all()
        self.connections.clear()
        if self.server is not None:
            self.server.close()
            await self.server.wait_closed()
            self.server = None
            self.socket_path.unlink(missing_ok=True)

    async def attach(self, conn: RelayConnection) -> None:
        await self.ensure_server()
        previous = self.connections.get(conn.account_id)
        self.connections[conn.account_id] = conn
        if previous is not None and previous is not conn:
            previous.fail_all()
            with contextlib.suppress(Exception):
                await previous.websocket.close(code=4409, reason="replaced")

    def detach(self, conn: RelayConnection) -> None:
        if self.connections.get(conn.account_id) is conn:
            del self.connections[conn.account_id]
            self.left_at[conn.account_id] = time.monotonic()
        conn.fail_all()

    async def forward(
        self, account_id: str, method: str, path: str, body: str | None
    ) -> dict[str, Any]:
        if not relay_allowed(method, path) or (body is not None and len(body) > MAX_RELAY_BODY):
            return {"status": "offline"}
        conn = self.connections.get(account_id)
        if conn is None:
            return {"status": "offline"}
        request_id = uuid4().hex
        future: asyncio.Future = asyncio.get_running_loop().create_future()
        conn.pending[request_id] = future
        message: dict[str, Any] = {"type": "req", "id": request_id, "method": method, "path": path}
        if body is not None:
            message["body"] = body
        try:
            await conn.send(message)
        except Exception:
            # Belum terkirim ke browser: aman memakai HTTP langsung.
            conn.pending.pop(request_id, None)
            self.detach(conn)
            return {"status": "offline"}
        try:
            result = await asyncio.wait_for(future, timeout=RELAY_TIMEOUT_SECONDS)
        except TimeoutError:
            return {"status": "error"}
        finally:
            conn.pending.pop(request_id, None)
        return parse_relay_response(result)

    async def _handle_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        try:
            line = await asyncio.wait_for(reader.readline(), timeout=5.0)
            data = json.loads(line.decode()) if line else None
            if (
                isinstance(data, dict)
                and data.get("type") == "presence"
                and isinstance(data.get("account_id"), str)
            ):
                reply = {"status": "ok", "present": self.present(data["account_id"])}
            elif (
                isinstance(data, dict)
                and isinstance(data.get("account_id"), str)
                and data.get("method") in {"GET", "POST"}
                and isinstance(data.get("path"), str)
                and (data.get("body") is None or isinstance(data.get("body"), str))
            ):
                reply = await self.forward(
                    data["account_id"], data["method"], data["path"], data.get("body")
                )
            else:
                reply = {"status": "offline"}
            writer.write(json.dumps(reply).encode() + b"\n")
            await writer.drain()
        except (TimeoutError, ValueError, OSError, asyncio.LimitOverrunError) as exc:
            logger.debug("Relay socket client error: %s", type(exc).__name__)
        finally:
            writer.close()
            with contextlib.suppress(OSError):
                await writer.wait_closed()
