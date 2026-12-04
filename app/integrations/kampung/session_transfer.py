"""Verify game authentication and atomically install an account session."""

import asyncio
import json
import sys

from app.core.config import load_settings
from app.core.exceptions import HttpCoreError
from app.core.locks import exclusive_lock
from app.core.storage import write_private
from app.integrations.kampung.cookies import (
    COOKIE_NAME,
    DOMAIN,
    REJECTED_MARKER,
    parse_cookie_input,
    session_cookie,
    session_expired,
)
from app.integrations.kampung.identity import save_profile, verified_profile
from app.modules.notifications.service import queue_notice

STAGE = "session.start"

__all__ = [
    "COOKIE_NAME",
    "DOMAIN",
    "STAGE",
    "import_session",
    "main",
    "parse_cookie_input",
    "probe_profile",
    "session_cookie",
    "session_expired",
]


async def import_session(settings, payload):
    global STAGE
    STAGE = "session.import.validate"
    if settings.env == "testing":
        raise ValueError("Import sesi live diblokir dalam testing")
    data = json.loads(payload)
    if set(data) != {"cookies"} or len(data["cookies"]) != 1:
        raise ValueError("Hanya satu cookie sesi game diizinkan")
    cookies = [session_cookie(item) for item in data["cookies"]]
    from app.integrations.kampung.http_api import OjolHttpApi, coin, display

    if session_expired({"cookies": cookies}):
        raise HttpCoreError("Cookie sesi game sudah kedaluwarsa.", category="auth")

    candidate = settings.runtime_dir / "http-session.pending.json"
    with exclusive_lock(settings.runtime_dir):
        write_private(candidate, {"cookies": cookies})
        try:
            STAGE = "session.import.http_verify"
            async with OjolHttpApi(settings.runtime_dir, session_file=candidate) as api:
                account = await api.request("/api/game/me")
                if not isinstance(account, dict) or type(account.get("balanceMilli")) is not int:
                    raise HttpCoreError("Profil game tidak dapat diverifikasi.", category="schema")
                try:
                    profile = verified_profile(account)
                except (ValueError, AttributeError, TypeError) as exc:
                    raise HttpCoreError(
                        "Nickname profil game tidak dapat diverifikasi.", category="schema"
                    ) from exc
            candidate.replace(settings.runtime_dir / "http-session.json")
            (settings.runtime_dir / REJECTED_MARKER).unlink(missing_ok=True)
            save_profile(settings.runtime_dir, profile)
        finally:
            candidate.unlink(missing_ok=True)
    settings = settings.model_copy(update={"account_name": profile["nickname"]})
    queue_notice(
        settings,
        "✅ Akun game sudah terhubung\n\n"
        f"Nickname • {profile['nickname']}\nSaldo profil • {display(coin(profile['balanceMilli']))} koin\n\n"
        "Kembali ke dashboard web dan tekan Jalankan Ojol untuk mulai.",
    )
    return profile


async def probe_profile(directory, payload, *, env="production"):
    """Verifikasi cookie lewat /api/game/me tanpa memasang sesi ke akun mana pun (rekonsiliasi extension).

    ``directory`` adalah direktori kerja khusus probe (identitas browser sendiri); file sesi sementara
    selalu dihapus.
    """
    from uuid import uuid4

    from app.integrations.kampung.http_api import OjolHttpApi

    if env == "testing":
        raise ValueError("Probe sesi live diblokir dalam testing")
    cookies = [session_cookie(item) for item in payload["cookies"]]
    if len(cookies) != 1:
        raise ValueError("Hanya satu cookie sesi game diizinkan")
    if session_expired({"cookies": cookies}):
        raise HttpCoreError("Cookie sesi game sudah kedaluwarsa.", category="auth")
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    candidate = directory / f"probe-{uuid4().hex}.json"
    try:
        write_private(candidate, {"cookies": cookies})
        async with OjolHttpApi(directory, session_file=candidate) as api:
            account = await api.request("/api/game/me")
        if not isinstance(account, dict):
            raise HttpCoreError("Profil game tidak dapat diverifikasi.", category="schema")
        try:
            return verified_profile(account)
        except (ValueError, AttributeError, TypeError) as exc:
            raise HttpCoreError(
                "Nickname profil game tidak dapat diverifikasi.", category="schema"
            ) from exc
    finally:
        candidate.unlink(missing_ok=True)


def main():
    try:
        settings = load_settings()
        if settings.env == "testing":
            raise ValueError("Transfer sesi live dilarang dalam testing")
        if sys.argv[1:] == ["import"]:
            payload = sys.stdin.buffer.read(16385)
            if len(payload) > 16384:
                raise ValueError("Payload terlalu besar")
            asyncio.run(import_session(settings, payload))
        else:
            raise ValueError("Gunakan import; cookie diterima melalui stdin lokal")
    except Exception as exc:
        print(f"Session transfer stage={STAGE} category={type(exc).__name__}", file=sys.stderr)
        print(
            "Transfer sesi gagal; payload/credential tidak dicetak. Periksa sesi HTTP dan worker yang masih aktif.",
            file=sys.stderr,
        )
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
