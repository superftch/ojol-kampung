"""Pairing extension Chrome dengan akun web (alur device code) dan token extension.

Alur: extension meminta pairing (kode perangkat rahasia + kode pengguna pendek), pengguna yang sudah login
di web menyetujui kode pengguna, lalu extension menukar kode perangkat dengan token extension satu kali.
Hanya hash token/kode perangkat yang disimpan.
"""

import contextlib
import hashlib
import ipaddress
import re
import secrets
import sqlite3
import time

PAIR_TTL_SECONDS = 600
TOKEN_TTL_SECONDS = 180 * 24 * 3600
MAX_PENDING_PAIRINGS = 500
MAX_PENDING_PER_CLIENT = 3
# Tanpa karakter yang mudah tertukar (0/O, 1/I/L).
USER_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
USER_CODE_LENGTH = 8
TOKEN_ID_LENGTH = 16


def device_label(user_agent: str) -> str:
    """Label singkat untuk daftar extension terhubung (browser · OS), tanpa menyimpan User-Agent utuh."""
    ua = user_agent or ""
    browser = next(
        (
            name
            for key, name in (("Edg/", "Edge"), ("OPR/", "Opera"), ("Chrome/", "Chrome"))
            if key in ua
        ),
        "Browser",
    )
    system = next(
        (
            name
            for key, name in (
                ("Windows", "Windows"),
                ("Mac OS X", "macOS"),
                ("CrOS", "ChromeOS"),
                ("Android", "Android"),
                ("Linux", "Linux"),
            )
            if key in ua
        ),
        "",
    )
    return f"{browser} · {system}" if system else browser


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def normalize_user_code(value: str) -> str | None:
    code = "".join(ch for ch in str(value or "").upper() if ch.isalnum())
    if len(code) != USER_CODE_LENGTH or any(ch not in USER_CODE_ALPHABET for ch in code):
        return None
    return code


def format_user_code(code: str) -> str:
    return f"{code[:4]}-{code[4:]}"


LINK_TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{32}")


def _network(client: str) -> str:
    """Jaringan klien untuk link auto-connect: IPv4 per alamat, IPv6 per /64 (alamat privasi berganti)."""
    try:
        address = ipaddress.ip_address(client)
    except ValueError:
        return client
    if address.version == 6:
        return str(ipaddress.ip_network(f"{address}/64", strict=False))
    return str(address)


class ExtensionLinks:
    """Penyimpanan pairing & token extension di database akun (accounts.sqlite3)."""

    def __init__(self, accounts):
        self.accounts = accounts
        with accounts.db() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS extension_pairings (
                    device_hash TEXT PRIMARY KEY,
                    user_code TEXT UNIQUE NOT NULL,
                    user_id INTEGER REFERENCES web_users(id) ON DELETE CASCADE,
                    client TEXT NOT NULL DEFAULT '',
                    expires_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS extension_tokens (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES web_users(id) ON DELETE CASCADE,
                    created_at REAL NOT NULL,
                    last_used_at REAL NOT NULL,
                    expires_at REAL NOT NULL,
                    label TEXT NOT NULL DEFAULT ''
                );
            """)
            with contextlib.suppress(sqlite3.OperationalError):
                db.execute("ALTER TABLE extension_tokens ADD COLUMN label TEXT NOT NULL DEFAULT ''")
            # Link auto-connect: token sekali pakai (hash) + label perangkat yang memulai pairing.
            for column in ("link_hash TEXT", "label TEXT NOT NULL DEFAULT ''"):
                with contextlib.suppress(sqlite3.OperationalError):
                    db.execute(f"ALTER TABLE extension_pairings ADD COLUMN {column}")

    def _purge(self, db, current: float) -> None:
        db.execute("DELETE FROM extension_pairings WHERE expires_at <= ?", (current,))
        db.execute("DELETE FROM extension_tokens WHERE expires_at <= ?", (current,))

    def start_pairing(self, client: str = "", label: str = "") -> dict:
        current = time.time()
        device_code = secrets.token_urlsafe(32)
        link_token = secrets.token_urlsafe(24)
        client = client[:64]
        with self.accounts.db() as db:
            self._purge(db, current)
            pending = db.execute("SELECT COUNT(*) FROM extension_pairings").fetchone()[0]
            mine = db.execute(
                "SELECT COUNT(*) FROM extension_pairings WHERE client=?", (client,)
            ).fetchone()[0]
            if pending >= MAX_PENDING_PAIRINGS or mine >= MAX_PENDING_PER_CLIENT:
                raise RuntimeError("Terlalu banyak permintaan pairing. Coba lagi beberapa menit.")
            for _ in range(5):
                user_code = "".join(
                    secrets.choice(USER_CODE_ALPHABET) for _ in range(USER_CODE_LENGTH)
                )
                exists = db.execute(
                    "SELECT 1 FROM extension_pairings WHERE user_code=?", (user_code,)
                ).fetchone()
                if not exists:
                    break
            else:
                raise RuntimeError("Kode pairing tidak dapat dibuat. Coba lagi.")
            db.execute(
                "INSERT INTO extension_pairings"
                "(device_hash, user_code, user_id, client, expires_at, link_hash, label) "
                "VALUES(?,?,NULL,?,?,?,?)",
                (
                    _digest(device_code),
                    user_code,
                    client,
                    current + PAIR_TTL_SECONDS,
                    _digest(link_token),
                    label[:64],
                ),
            )
        return {
            "device_code": device_code,
            "user_code": format_user_code(user_code),
            "link_token": link_token,
            "expires_in": PAIR_TTL_SECONDS,
        }

    def link_pairing(self, link_token: str) -> dict | None:
        """Pairing aktif untuk link auto-connect (belum disetujui)."""
        if not LINK_TOKEN_RE.fullmatch(link_token or ""):
            return None
        with self.accounts.db() as db:
            row = db.execute(
                "SELECT client, label FROM extension_pairings "
                "WHERE link_hash=? AND user_id IS NULL AND expires_at > ?",
                (_digest(link_token), time.time()),
            ).fetchone()
        return {"client": row["client"], "label": row["label"] or "Extension"} if row else None

    def approve_link(self, link_token: str, user_id: int, client: str) -> str:
        """ "approved" | "invalid" | "other_network". Link hanya berlaku dari jaringan (IP) yang sama
        dengan extension yang memulai pairing; selain itu pengguna diminta mengetik kode."""
        pairing = self.link_pairing(link_token)
        if not pairing:
            return "invalid"
        if not client or _network(pairing["client"]) != _network(client[:64]):
            return "other_network"
        with self.accounts.db() as db:
            updated = db.execute(
                "UPDATE extension_pairings SET user_id=?, link_hash=NULL "
                "WHERE link_hash=? AND user_id IS NULL AND expires_at > ?",
                (user_id, _digest(link_token), time.time()),
            )
        return "approved" if updated.rowcount == 1 else "invalid"

    def approve(self, user_code: str, user_id: int) -> bool:
        code = normalize_user_code(user_code)
        if not code:
            return False
        with self.accounts.db() as db:
            updated = db.execute(
                "UPDATE extension_pairings SET user_id=?, link_hash=NULL "
                "WHERE user_code=? AND user_id IS NULL AND expires_at > ?",
                (user_id, code, time.time()),
            )
            return updated.rowcount == 1

    def poll(self, device_code: str, label: str = "") -> tuple[str, str | None]:
        """("pending"|"expired"|"linked", token)."""
        if not device_code or len(device_code) > 128:
            return "expired", None
        current = time.time()
        device_hash = _digest(device_code)
        with self.accounts.db() as db:
            row = db.execute(
                "SELECT user_id, expires_at FROM extension_pairings WHERE device_hash=?",
                (device_hash,),
            ).fetchone()
            if not row or row["expires_at"] <= current:
                db.execute("DELETE FROM extension_pairings WHERE device_hash=?", (device_hash,))
                return "expired", None
            if row["user_id"] is None:
                return "pending", None
            # Ditukar satu kali: hanya pemanggil yang benar-benar menghapus baris yang mendapat token.
            taken = db.execute(
                "DELETE FROM extension_pairings WHERE device_hash=? AND user_id IS NOT NULL",
                (device_hash,),
            )
            if taken.rowcount != 1:
                return "expired", None
            token = secrets.token_urlsafe(32)
            db.execute(
                "INSERT INTO extension_tokens"
                "(token_hash, user_id, created_at, last_used_at, expires_at, label) "
                "VALUES(?,?,?,?,?,?)",
                (
                    _digest(token),
                    row["user_id"],
                    current,
                    current,
                    current + TOKEN_TTL_SECONDS,
                    label[:64],
                ),
            )
            return "linked", token

    def user_for_token(self, token: str) -> dict | None:
        if not token or len(token) > 128:
            return None
        current = time.time()
        with self.accounts.db() as db:
            row = db.execute(
                "SELECT u.* FROM extension_tokens t JOIN web_users u ON u.id = t.user_id "
                "WHERE t.token_hash=? AND t.expires_at > ?",
                (_digest(token), current),
            ).fetchone()
            if not row:
                return None
            db.execute(
                "UPDATE extension_tokens SET last_used_at=? WHERE token_hash=?",
                (current, _digest(token)),
            )
        user = dict(row)
        user.pop("password_hash", None)
        user.pop("salt", None)
        return user

    def list_tokens(self, user_id: int) -> list[dict]:
        """Extension terhubung milik pengguna (tanpa token; id = awalan hash untuk mencabut)."""
        with self.accounts.db() as db:
            self._purge(db, time.time())
            rows = db.execute(
                "SELECT token_hash, label, created_at, last_used_at FROM extension_tokens "
                "WHERE user_id=? ORDER BY last_used_at DESC",
                (user_id,),
            ).fetchall()
        return [
            {
                "id": row["token_hash"][:TOKEN_ID_LENGTH],
                "label": row["label"] or "Extension",
                "created_at": row["created_at"],
                "last_used_at": row["last_used_at"],
            }
            for row in rows
        ]

    def revoke_id(self, user_id: int, token_id: str) -> bool:
        if not re.fullmatch(rf"[0-9a-f]{{{TOKEN_ID_LENGTH}}}", token_id or ""):
            return False
        with self.accounts.db() as db:
            deleted = db.execute(
                "DELETE FROM extension_tokens WHERE user_id=? AND substr(token_hash, 1, ?)=?",
                (user_id, TOKEN_ID_LENGTH, token_id),
            )
            return deleted.rowcount > 0

    def revoke_all(self, user_id: int) -> int:
        with self.accounts.db() as db:
            return db.execute("DELETE FROM extension_tokens WHERE user_id=?", (user_id,)).rowcount

    def revoke(self, token: str) -> None:
        with self.accounts.db() as db:
            db.execute("DELETE FROM extension_tokens WHERE token_hash=?", (_digest(token),))
