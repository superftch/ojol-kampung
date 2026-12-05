"""Observed Ojol endpoints only. GETs may retry; writes are always one attempt."""

import asyncio
import contextlib
import hashlib
import json
import logging
import os
import random
import re
import time
from datetime import date
from pathlib import Path
from typing import Literal

import httpx

from app.core.exceptions import HttpCoreError
from app.core.formatting import display_coin as display
from app.core.formatting import parse_api_timestamp as timestamp
from app.core.models import (
    AUTO_SUBJECT,
    STUDY_LABELS,
    SUBJECTS,
    now,
)
from app.core.storage import write_private
from app.integrations.kampung.cookies import (
    DOMAIN,
    REJECTED_MARKER,
    cookie_digest,
    parse_cookie_input,
    session_expired,
)
from app.integrations.kampung.facility_workflows import FacilityWorkflows
from app.integrations.kampung.game_parsers import (
    CAR_SERVICE,
    CATEGORIES,
    EV_CHARGE,
    ITEMS,
    KAMAR_MANDI_ID,
    KINDS,
    ORIGIN,
    RESOURCES,
    VEHICLE_ICONS,
    WALLET_PRODUCT_CATEGORIES,
    HouseUnavailable,
    ShopClosed,
    coin,
    extract_effects,
    extract_need_effects,
    integer,
    is_closed_shop_response,
    is_unavailable_house_response,
    need_rows,
    ojol_vehicle,
    snapshot_from_api,
)
from app.integrations.kampung.game_wallet import WalletReport, read_daily_wallet, valid_cursor
from app.integrations.kampung.identity import save_profile, verified_profile
from app.integrations.kampung.relay import RELAY_SOCKET_ENV, RelayTransport
from app.integrations.kampung.shop_workflows import ShopWorkflows
from app.integrations.kampung.trip_orders import TripOrders
from app.modules.gameplay.study import (
    save_skills,
)
from app.modules.worker.jaga_settings import BUSINESS_ID, BUSINESS_ID_PATTERN
from app.modules.worker.settings import auto_flags

__all__ = [
    "AUTO_SUBJECT",
    "CAR_SERVICE",
    "CATEGORIES",
    "DOMAIN",
    "EV_CHARGE",
    "ITEMS",
    "KAMAR_MANDI_ID",
    "KINDS",
    "ORIGIN",
    "RESOURCES",
    "STUDY_LABELS",
    "SUBJECTS",
    "VEHICLE_ICONS",
    "WALLET_PRODUCT_CATEGORIES",
    "HouseUnavailable",
    "HttpCoreError",
    "OjolHttpApi",
    "ShopClosed",
    "coin",
    "display",
    "ensure_browser_identity",
    "extract_effects",
    "extract_need_effects",
    "integer",
    "is_closed_shop_response",
    "is_unavailable_house_response",
    "need_rows",
    "ojol_vehicle",
    "parse_cookie_input",
    "session_expired",
    "snapshot_from_api",
    "timestamp",
]

logger = logging.getLogger(__name__)

# Chrome rilis stabil tiap ~4 minggu; jangkar M144 = 13 Januari 2026. Profil dibangkitkan dari
# versi mayor agar tidak basi (pesan WAF game meminta "Chrome ... terbaru").
CHROME_ANCHOR_MAJOR = 144
CHROME_ANCHOR_DATE = date(2026, 1, 13)
CHROME_MIN_MAJOR = 131
CHROME_RECENT_SPAN = 3  # versi mayor terbaru yang dipakai (mis. 154, 155, 156)
_GREASE_CHARS = (" ", "(", ":", "-", ".", "/", ")", ";", "=", "?", "_")
_GREASE_VERSIONS = ("8", "99", "24")
_GREASE_ORDERS = ((0, 1, 2), (0, 2, 1), (1, 0, 2), (1, 2, 0), (2, 0, 1), (2, 1, 0))
_UA_PLATFORMS = {
    "Windows": "Windows NT 10.0; Win64; x64",
    "macOS": "Macintosh; Intel Mac OS X 10_15_7",
    "Linux": "X11; Linux x86_64",
}
# (platform, brand) — variasi yang umum di desktop.
_PROFILE_VARIANTS = (
    ("Windows", "Google Chrome"),
    ("macOS", "Google Chrome"),
    ("Windows", "Microsoft Edge"),
    ("Linux", "Google Chrome"),
)
_CHROME_UA = re.compile(
    r"^Mozilla/5\.0 \((?P<os>[^)]+)\) AppleWebKit/537\.36 \(KHTML, like Gecko\) "
    r"Chrome/(?P<major>[0-9]+)\.0\.0\.0 Safari/537\.36(?P<edge> Edg/[0-9]+\.0\.0\.0)?$"
)


def current_chrome_major(today: date | None = None) -> int:
    """Perkiraan versi mayor Chrome stabil pada tanggal tertentu."""
    today = today or date.today()
    major = CHROME_ANCHOR_MAJOR + (today - CHROME_ANCHOR_DATE).days // 28
    return max(CHROME_MIN_MAJOR, major)


def chrome_sec_ch_ua(major: int, brand: str = "Google Chrome") -> str:
    """Header `sec-ch-ua` persis algoritma GREASE Chromium untuk versi mayor ini."""
    grease = (
        f'"Not{_GREASE_CHARS[major % 11]}A{_GREASE_CHARS[(major + 1) % 11]}Brand";'
        f'v="{_GREASE_VERSIONS[major % 3]}"'
    )
    items = (grease, f'"Chromium";v="{major}"', f'"{brand}";v="{major}"')
    ordered = [""] * 3
    for item, position in zip(items, _GREASE_ORDERS[major % 6], strict=True):
        ordered[position] = item
    return ", ".join(ordered)


def chrome_profile(major: int, platform: str = "Windows", brand: str = "Google Chrome") -> dict:
    edge = brand == "Microsoft Edge"
    user_agent = (
        f"Mozilla/5.0 ({_UA_PLATFORMS[platform]}) AppleWebKit/537.36 (KHTML, like Gecko) "
        f"Chrome/{major}.0.0.0 Safari/537.36" + (f" Edg/{major}.0.0.0" if edge else "")
    )
    return {
        "user_agent": user_agent,
        "sec_ch_ua": chrome_sec_ch_ua(major, brand),
        "sec_ch_ua_mobile": "?0",
        "sec_ch_ua_platform": f'"{platform}"',
    }


def browser_profiles(today: date | None = None) -> list[dict]:
    """Semua variasi profil desktop untuk versi Chrome terbaru."""
    newest = current_chrome_major(today)
    majors = range(newest - CHROME_RECENT_SPAN + 1, newest + 1)
    return [
        chrome_profile(major, platform, brand)
        for platform, brand in _PROFILE_VARIANTS
        for major in majors
    ]


def _profile_shape(identity: dict) -> tuple[int, str, str] | None:
    """(major, platform, brand) bila identitas adalah profil Chrome/Edge bangkitan kita."""
    match = _CHROME_UA.match(str(identity.get("user_agent") or ""))
    if not match:
        return None
    platform = next((name for name, os in _UA_PLATFORMS.items() if os == match["os"]), None)
    if platform is None:
        return None
    brand = "Microsoft Edge" if match["edge"] else "Google Chrome"
    return int(match["major"]), platform, brand


BROWSER_PROFILES = browser_profiles()


# Klien game memanggil API lewat `fetch(path, {cache: "no-store"})` (helper `api()` di main
# chunk, snapshot `.local/all-chunks-20261203b/13w2ouetkqx1i.js`). Chrome lalu mengirim
# Accept `*/*`, `Cache-Control: no-cache` + `Pragma: no-cache`, `Priority: u=1, i`, dan Origin
# hanya untuk metode selain GET. Header dibuat stabil per akun seperti browser sungguhan.
ACCEPT_LANGUAGE_VARIANTS = [
    "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
    "id-ID,id;q=0.9,en;q=0.8",
    "id,en-US;q=0.9,en;q=0.8",
    "id-ID,id;q=0.8,en-US;q=0.6,en;q=0.4",
    "en-US,en;q=0.9,id;q=0.8",
]


def rejected_user_agents(identity: dict) -> set[str]:
    rejected = identity.get("rejected_user_agents")
    return {ua for ua in rejected if isinstance(ua, str)} if isinstance(rejected, list) else set()


def pick_browser_profile(directory: Path, rejected: set[str], today: date | None = None) -> dict:
    """Profil deterministik per akun yang belum pernah ditolak WAF."""
    profiles = [p for p in browser_profiles(today) if p["user_agent"] not in rejected]
    if not profiles:
        profiles = browser_profiles(today)
    index = int(hashlib.sha256(str(directory).encode()).hexdigest(), 16) % len(profiles)
    return dict(profiles[index])


def ensure_browser_identity(directory: Path, today: date | None = None) -> dict:
    identity_file = directory / "browser-identity.json"
    saved: dict = {}
    if identity_file.is_file():
        try:
            data = json.loads(identity_file.read_text())
            if isinstance(data, dict) and data.get("user_agent"):
                saved = data
        except (OSError, ValueError):
            pass
    rejected = rejected_user_agents(saved)
    if saved:
        shape = _profile_shape(saved)
        newest = current_chrome_major(today)
        if shape is None:
            return saved  # profil custom milik user: jangan diubah
        major, platform, brand = shape
        if saved["user_agent"] not in rejected and major > newest - CHROME_RECENT_SPAN:
            return saved
        # Basi atau ditolak WAF: naikkan versi seperti Chrome auto-update, platform tetap.
        identity = chrome_profile(newest, platform, brand)
        if identity["user_agent"] in rejected:
            identity = pick_browser_profile(directory, rejected, today)
    else:
        identity = pick_browser_profile(directory, rejected, today)
    if rejected:
        identity["rejected_user_agents"] = sorted(rejected)
    try:
        directory.mkdir(parents=True, exist_ok=True, mode=0o700)
        write_private(identity_file, identity)
    except OSError:
        pass
    return identity


class OjolHttpApi:
    minigame_wait_multiplier: float = 1.0

    def __init__(self, directory: Path, session_file=None, client=None):
        self.directory = Path(directory)
        self.session_file = session_file or self.directory / "http-session.json"
        self.client = client
        self.owns_client = client is None
        self.catalog = {}
        self.vehicle = None
        self.usage = None
        self.retries = 0
        self.expires_at = None
        self.cookie_hash = None
        self.browser_identity = ensure_browser_identity(self.directory)
        self.accept_language = (
            self.browser_identity.get("accept_language")
            or (
                ACCEPT_LANGUAGE_VARIANTS[
                    int(hashlib.sha256(str(self.directory).encode()).hexdigest(), 16)
                    % len(ACCEPT_LANGUAGE_VARIANTS)
                ]
            )
        )
        self._shops = ShopWorkflows(self)
        self._facilities = FacilityWorkflows(self)
        self._trips = TripOrders(self)

    def _session_client(self) -> httpx.AsyncClient:
        if self.client is None:
            raise HttpCoreError("Sesi game belum dibuka. Gunakan Import Cookie.", category="auth")
        return self.client

    @staticmethod
    def is_waf_script_rejection(response: httpx.Response) -> bool:
        """WAF anti-script game: `{"error": {"code": "SCRIPT", ...}}` (peramban tidak dikenali)."""
        if response.is_success:
            return False
        try:
            error = response.json().get("error")
        except (ValueError, AttributeError):
            return "tidak dikenali" in response.text
        return isinstance(error, dict) and error.get("code") == "SCRIPT"

    def reject_browser_identity(self) -> dict:
        """Catat UA yang ditolak WAF untuk akun ini lalu pindah ke profil lain yang belum ditolak."""
        old_agent = self.browser_identity.get("user_agent")
        rejected = rejected_user_agents(self.browser_identity)
        if isinstance(old_agent, str):
            rejected.add(old_agent)
        identity = pick_browser_profile(self.directory, rejected)
        identity["rejected_user_agents"] = sorted(rejected)
        with contextlib.suppress(OSError):
            self.directory.mkdir(parents=True, exist_ok=True, mode=0o700)
            write_private(self.directory / "browser-identity.json", identity)
        self.browser_identity = identity
        if self.client is not None:
            self.client.headers["User-Agent"] = identity["user_agent"]
        logger.warning("Profil peramban ditolak WAF game; ganti ke %s", identity["user_agent"])
        return identity

    def browser_headers(self, path: str, method: str = "GET") -> dict:
        """Header setara Chrome untuk navigasi `/kampung`, chunk JS, atau `fetch` API game."""
        is_html = path == "/kampung"
        is_script = path.endswith(".js")
        # Gambar angka cek dimuat game lewat <img src>, bukan fetch.
        is_image = path.startswith(("/api/cek-manusia?", "/api/ojol/cek?"))
        identity = self.browser_identity
        headers = {"User-Agent": identity["user_agent"]}
        for key, name in (
            ("sec_ch_ua", "sec-ch-ua"),
            ("sec_ch_ua_mobile", "sec-ch-ua-mobile"),
            ("sec_ch_ua_platform", "sec-ch-ua-platform"),
        ):
            if key in identity:
                headers[name] = identity[key]
        if is_html:
            headers |= {
                "Accept": (
                    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,"
                    "image/webp,image/apng,*/*;q=0.8"
                ),
                "Upgrade-Insecure-Requests": "1",
                "Sec-Fetch-Site": "same-origin",
                "Sec-Fetch-Mode": "navigate",
                "Sec-Fetch-Dest": "document",
                "Cache-Control": "max-age=0",
            }
        elif is_image:
            headers |= {
                "Accept": "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
                "Sec-Fetch-Site": "same-origin",
                "Sec-Fetch-Mode": "no-cors",
                "Sec-Fetch-Dest": "image",
            }
        elif is_script:
            headers |= {
                "Accept": "*/*",
                "Sec-Fetch-Site": "same-origin",
                "Sec-Fetch-Mode": "no-cors",
                "Sec-Fetch-Dest": "script",
            }
        else:
            headers |= {
                "Accept": "*/*",
                "Sec-Fetch-Site": "same-origin",
                "Sec-Fetch-Mode": "cors",
                "Sec-Fetch-Dest": "empty",
                "Cache-Control": "no-cache",
                "Pragma": "no-cache",
                "Priority": "u=1, i",
            }
            if method.upper() != "GET":
                headers["Origin"] = ORIGIN
        headers["Accept-Language"] = self.accept_language
        headers["Referer"] = f"{ORIGIN}/kampung"
        return headers

    def _mark_session_rejected(self) -> None:
        """Tandai sesi akun ditolak game (dibaca status web/extension). Probe/sesi sementara diabaikan."""
        if self.session_file != self.directory / "http-session.json":
            return
        # Hash cookie yang dipakai request ini: request lama yang gagal setelah cookie baru dipasang
        # tidak menandai cookie baru.
        with contextlib.suppress(OSError, ValueError, TypeError, KeyError):
            digest = cookie_digest(parse_cookie_input(self.session_file.read_text()))
            if self.cookie_hash in {None, digest}:
                write_private(self.directory / REJECTED_MARKER, {"cookie_hash": digest})

    async def __aenter__(self):
        logging.getLogger("httpx").setLevel(logging.WARNING)
        if self.client is None:
            try:
                payload = parse_cookie_input(self.session_file.read_text())
            except (OSError, ValueError, TypeError, KeyError):
                raise HttpCoreError(
                    "Sesi game belum ada. Tekan Import Cookie dulu.", category="auth"
                ) from None
            cookies = httpx.Cookies()
            if session_expired(payload):
                raise HttpCoreError("Cookie sesi game sudah kedaluwarsa.", category="auth")
            self.expires_at = payload["cookies"][0].get("expires")
            self.cookie_hash = cookie_digest(payload)
            for cookie in payload["cookies"]:
                cookies.set(cookie["name"], cookie["value"], domain=DOMAIN, path="/")
            self.client = httpx.AsyncClient(
                base_url=ORIGIN,
                cookies=cookies,
                trust_env=False,
                follow_redirects=False,
                timeout=10,
                headers={"User-Agent": self.browser_identity["user_agent"]},
                transport=self._relay_transport(),
            )
        return self

    def _relay_transport(self) -> httpx.AsyncBaseTransport | None:
        """Worker akun (bukan probe/sesi sementara) memakai relay extension bila tersedia."""
        socket_path = os.environ.get(RELAY_SOCKET_ENV)
        account_id = os.environ.get("OJOL_ACCOUNT_ID")
        if (
            not socket_path
            or not account_id
            or self.session_file != self.directory / "http-session.json"
        ):
            return None
        return RelayTransport(httpx.AsyncHTTPTransport(trust_env=False), socket_path, account_id)

    async def __aexit__(self, *args):
        if self.owns_client and self.client:
            await self.client.aclose()

    async def request(self, path, payload=None, text=False, *, after=None):
        # No caller-provided URLs, redirects, or generic HTTP tool.
        house_view = re.fullmatch(
            r"/api/rumah/interior/lihat\?plotId=[A-Z][0-9]{2}-[A-Z][0-9]{2}", path
        )
        minigame_view = bool(
            re.fullmatch(r"/api/minigame\?projectId=[a-f0-9-]{36}&game=[a-zA-Z0-9_-]+", path)
        )
        garden_action = bool(re.fullmatch(r"/api/daily/garden/[a-zA-Z0-9_-]+", path))
        ojol_cek_image = bool(
            re.fullmatch(r"/api/ojol/cek\?t=[A-Za-z0-9-]{1,64}&a=[0-9TZ:.+-]+&m=[0-9]{1,3}", path)
        )
        manusia_cek_image = bool(
            re.fullmatch(r"/api/cek-manusia\?k=[A-Za-z0-9_%.~:-]{1,160}&m=[0-9]{1,3}", path)
        )
        jaga_action = re.fullmatch(rf"/api/businesses/{BUSINESS_ID_PATTERN}/jaga", path)
        allowed = (
            jaga_action
            or re.fullmatch(rf"/api/businesses/{BUSINESS_ID_PATTERN}/report", path)
            or ojol_cek_image
            or manusia_cek_image
            or path
            in {
                "/api/ojol",
                "/api/kendaraan",
                "/api/game/me",
                "/api/me/koin",
                "/api/kebutuhan",
                "/api/kebutuhan?tempat=fisik",
                "/api/minigame",
                "/api/time",
                "/api/tujuan",
                "/kampung",
                "/api/bpjs",
                "/api/bpjs/bayar",
                "/api/listrik",
                "/api/daily/garden",
                "/api/daily/sell",
                "/api/pekarangan/ayam",
                "/api/pancing",
                "/api/realtime/token",
                "/api/rumah/kamar-mandi",
                "/api/rumah/interior",
                "/api/diving",
                "/api/diving/realtime",
                "/api/kantor",
                "/api/businesses/semua",
                "/api/kerja-malam",
                "/api/skills",
                "/api/chat?toa=0",
                "/api/jobs/lowongan-usaha",
                "/api/jobs/start",
                "/api/jobs/cuti",
                "/api/world/sisa-kavling",
                "/api/land",
                "/api/land/purchase",
                "/api/houses/land",
            }
            or re.fullmatch(
                r"/api/world/plots\?v=2&blocks=[A-Z][0-9]{2}(?:,[A-Z][0-9]{2}){0,23}", path
            )
            or re.fullmatch(r"/api/houses/land\?plotId=[A-Z0-9-]+", path)
            or re.fullmatch(r"/api/world/plots\?desa=[a-z0-9-]{1,40}", path)
            or re.fullmatch(r"/api/shops/[a-f0-9-]{36}(?:/buy)?", path)
            or re.fullmatch(r"/api/daily/house\?plotId=[A-Z][0-9]{2}-[A-Z][0-9]{2}", path)
            or house_view
            or minigame_view
            or re.fullmatch(r"/api/world/plots/[A-Z0-9-]+\?t=[0-9]{1,15}", path)
            or re.fullmatch(r"/api/facilities/[a-f0-9-]{36}(?:/(?:use|kuis|kegiatan))?", path)
            or re.fullmatch(r"/api/jobs/vacancy/[A-Za-z0-9-]+", path)
            or re.fullmatch(r"/api/spbu/[A-Z0-9-]+", path)
            or garden_action
            or re.fullmatch(r"/_next/static/[a-zA-Z0-9_./-]+\.js", path)
        )
        if (
            not allowed
            or (jaga_action and payload is not None and not self._valid_jaga_action(payload))
            or (after is not None and (path != "/api/me/koin" or not self.valid_cursor(after)))
            or ".." in path.split("/")
            or "//" in path
            or (
                payload is not None
                and path
                not in {
                    "/api/ojol",
                    "/api/rumah/kamar-mandi",
                    "/api/listrik",
                    "/api/diving",
                    "/api/kantor",
                    "/api/kerja-malam",
                    "/api/skills",
                    "/api/jobs/start",
                    "/api/jobs/cuti",
                    "/api/houses/land",
                    "/api/land/purchase",
                    "/api/daily/sell",
                    "/api/pekarangan/ayam",
                    "/api/pancing",
                }
                and not garden_action
                and not jaga_action
                and not re.fullmatch(r"/api/jobs/vacancy/[A-Za-z0-9-]+", path)
                and not re.fullmatch(r"/api/spbu/[A-Z0-9-]+", path)
                and not path.endswith(("/buy", "/use", "/kuis", "/bayar", "/kegiatan", "/minigame"))
            )
        ):
            raise HttpCoreError("Endpoint di luar izin Ojol", category="blocked")
        if self.expires_at is not None and self.expires_at <= time.time():
            raise HttpCoreError("Cookie sesi game sudah kedaluwarsa.", category="auth")
        for attempt in range(3 if payload is None else 1):
            headers = self.browser_headers(path, "GET" if payload is None else "POST")
            try:
                response = await self._session_client().request(
                    "GET" if payload is None else "POST",
                    path,
                    json=payload,
                    headers=headers,
                    params={"after": after} if after is not None else None,
                )
            except httpx.TransportError:
                if payload is not None:
                    raise HttpCoreError(
                        "Request transaksi terputus; hasil belum pasti, tidak diulang",
                        category="uncertain",
                    ) from None
                response = None
            if response is not None and self.is_waf_script_rejection(response):
                self.reject_browser_identity()
                if payload is None and attempt < 2:
                    continue
                raise HttpCoreError(
                    "Peramban ditolak WAF game; profil peramban diganti, coba lagi.",
                    category="rejected" if payload is not None else "transport",
                    recoverable=True,
                )
            if response is not None:
                if house_view and is_unavailable_house_response(response):
                    raise HouseUnavailable(
                        "Rumah belum menerima tamu untuk akun ini", category="blocked"
                    )
                if response.status_code in {401, 403} or 300 <= response.status_code < 400:
                    if response.status_code == 401 or path == "/api/game/me":
                        self._mark_session_rejected()
                    raise HttpCoreError(
                        "Sesi ditolak/kedaluwarsa. Gunakan Import Cookie.", category="auth"
                    )
                if response.is_success:
                    try:
                        return response.text if text else response.json()
                    except ValueError:
                        raise HttpCoreError(
                            "Respons API bukan JSON valid",
                            category="uncertain"
                            if jaga_action and payload is not None
                            else "schema",
                            recoverable=payload is None,
                        ) from None
                if payload is not None:
                    if jaga_action:
                        raise self._jaga_rejection(response, path)
                    if response.status_code == 428:
                        answered = await self._answer_manusia(response, path, payload)
                        if answered is not None:
                            return answered
                    if (
                        path
                        in {
                            "/api/houses/land",
                            "/api/land/purchase",
                            "/api/pekarangan/ayam",
                            "/api/skills",
                            "/api/jobs/cuti",
                        }
                        and 400 <= response.status_code < 500
                    ):
                        msg = self._extract_error_message(response)
                        raise HttpCoreError(
                            msg or f"Transaksi ditolak game (HTTP {response.status_code}).",
                            category="rejected",
                            path=path,
                        )
                    raise HttpCoreError(
                        f"Transaksi ditolak HTTP{response.status_code}; tidak diulang",
                        category="uncertain",
                    )
                if (
                    response.status_code == 409
                    and re.fullmatch(r"/api/shops/[a-f0-9-]{36}", path)
                    and is_closed_shop_response(response)
                ):
                    raise ShopClosed("Toko tutup menurut game", category="blocked")
                if response.status_code not in {408, 429, 500, 502, 503, 504}:
                    raise HttpCoreError(
                        f"Endpoint Ojol HTTP{response.status_code}", recoverable=True
                    )
            if attempt < 2:
                self.retries += 1
                await asyncio.sleep((attempt + 1) * 1.5)
        raise HttpCoreError(
            "Pembacaan HTTP gagal setelah 3 percobaan", category="transport", recoverable=True
        )

    valid_cursor = staticmethod(valid_cursor)

    async def _answer_manusia(self, response, path, payload):
        """428 CEK_MANUSIA: pecahkan gambar 2 angka lalu ulangi POST sekali dengan cekManusia.

        None berarti bukan CEK_MANUSIA atau tidak terpecahkan; pemanggil melaporkan status asli.
        """
        from app.modules.captcha import (
            learn_polyline,
            record_captcha_review,
            solve_polyline_captcha,
            solve_svg_captcha,
        )

        try:
            error = (response.json() or {}).get("error") or {}
        except ValueError:
            return None
        if error.get("code") != "CEK_MANUSIA":
            return None
        cek = error.get("cek") or {}
        kunci = cek.get("kunci") if isinstance(cek.get("kunci"), str) else ""
        if cek.get("siteKey") and not kunci:
            return None  # Turnstile: harus diselesaikan manusia di game
        last_svg, last_polyline = "", False
        for _ in range(3):
            # Angka per kunci tetap; gambar cuma digambar ulang. Baca 3 gambar lalu
            # kirim suara terbanyak supaya salah baca tidak dikirim 3x berturut-turut.
            votes: dict[str, tuple[int, str]] = {}
            for attempt in range(1, 4):
                image = await self.request(f"/api/cek-manusia?k={kunci}&m={attempt}", text=True)
                svg = image.strip() if isinstance(image, str) else ""
                if not svg.startswith("<"):
                    continue
                polyline = "<polyline" in svg
                last_svg, last_polyline = svg, polyline
                try:
                    kode = (
                        solve_polyline_captcha(svg, self.directory)
                        if polyline
                        else solve_svg_captcha(svg)
                    )
                except Exception as exc:  # gambar muat ulang
                    logger.debug("Gagal pecahkan gambar cek manusia: %s", exc)
                    continue
                if not (len(kode) == 2 and kode.isdigit()):
                    continue
                votes[kode] = ((votes[kode][0] + 1) if kode in votes else 1, svg)
            if not votes:
                continue
            kode = max(votes, key=lambda k: votes[k][0])
            svg, polyline = votes[kode][1], "<polyline" in votes[kode][1]
            retry = await self._session_client().request(
                "POST",
                path,
                json={**payload, "cekManusia": {"kode": kode}},
                headers=self.browser_headers(path, "POST"),
            )
            if retry.is_success:
                if polyline:
                    with contextlib.suppress(OSError, ValueError):
                        learn_polyline(self.directory, svg, kode)
                with contextlib.suppress(ValueError):
                    return retry.json()
                return None
            if retry.status_code != 428:
                return None
            # 428 lagi: kunci baru dari respons, ulangi dengan gambar lain
            with contextlib.suppress(ValueError):
                cek = ((retry.json() or {}).get("error") or {}).get("cek") or {}
                kunci = cek.get("kunci") if isinstance(cek.get("kunci"), str) else ""
        # Gagal total: antrekan gambar terakhir ke Bank Angka supaya bisa dikontribusi operator.
        if last_polyline:
            with contextlib.suppress(OSError, ValueError):
                (self.directory / "cek-samples").mkdir(parents=True, exist_ok=True)
                (self.directory / "cek-samples" / f"{kunci or 'cek'}.svg").write_text(last_svg)
            with contextlib.suppress(OSError, ValueError):
                record_captcha_review(self.directory, last_svg, trip_id=kunci)
        return None

    async def daily_wallet(self, day: date | str) -> WalletReport:
        return await read_daily_wallet(self.request, day, now())

    async def snapshot(self):
        flags = auto_flags(self.directory)
        has_kebutuhan = any(flags.get(k) for k in flags if k != "ojol")
        ojol = None
        ojol_error = None
        try:
            ojol = await self.request("/api/ojol")
        except HttpCoreError as exc:
            if has_kebutuhan:
                ojol_error = exc
                ojol = {"enabled": False, "mitra": False, "bars": {}, "pakai": {}}
            else:
                raise
        me, needs, clock = await asyncio.gather(
            *(self.request(path) for path in ("/api/game/me", "/api/kebutuhan", "/api/time"))
        )
        self.config_version = me["configVersion"]
        self.home = me["home"]
        self.me = me
        if (me.get("profile") or {}).get("nickname") is not None:
            save_profile(self.directory, verified_profile(me))
        if isinstance(me.get("skill"), dict) and isinstance(me["skill"].get("tracks"), list):
            save_skills(self.directory, me["skill"]["tracks"])
        places = need_rows(needs).get("fisik", {}).get("places")
        self.physical_places = (
            [place for place in places if isinstance(place, dict)]
            if isinstance(places, list)
            else []
        )
        # The server clock, not the machine's timezone/clock, gates completion.
        require_ojol = (flags["ojol"] or bool((ojol or {}).get("trip"))) and not (
            has_kebutuhan and ojol_error is not None
        )
        try:
            state = snapshot_from_api(
                ojol, me, needs, timestamp(clock["now"]), require_ojol=require_ojol
            )
        except HttpCoreError as exc:
            if has_kebutuhan and "mitra Ojol" in str(exc):
                self.ojol_failure_error = exc
                state = snapshot_from_api(
                    ojol, me, needs, timestamp(clock["now"]), require_ojol=False
                )
            else:
                raise
        if ojol_error is not None:
            self.ojol_failure_error = ojol_error
        self.vehicle = state.ojol_vehicle
        self.usage = ojol.get("pakai")
        self.last_ojol_data = ojol
        status_file = self.directory / "online-status.json"
        write_private(
            status_file,
            {
                "online": True,
                "nickname": (me.get("profile") or {}).get("nickname"),
                "server_time": clock.get("now"),
                "balance_milli": me.get("balanceMilli"),
                "resting": (me.get("profile") or {}).get("resting", False),
                "sleep": (me.get("profile") or {}).get("sleep"),
                "fetched_at": now().isoformat(),
            },
        )
        return state

    async def fetch_online_status(self):
        """Fetch online presence endpoints (/api/game/me, /api/time, /api/realtime/token, /api/chat?toa=0).

        Touches the session on KampungSebelah, keeping the player within the
        online window (120s) and writing online status to online-status.json.
        """
        me, clock = await asyncio.gather(
            self.request("/api/game/me"),
            self.request("/api/time"),
        )
        rt = None
        with contextlib.suppress(Exception):
            rt = await self.request("/api/realtime/token")
        with contextlib.suppress(Exception):
            await self.request("/api/chat?toa=0")

        self.config_version = me.get("configVersion")
        self.home = me.get("home")
        profile = me.get("profile") or {}
        if profile.get("nickname") is not None:
            save_profile(self.directory, verified_profile(me))

        status_info = {
            "online": True,
            "nickname": profile.get("nickname"),
            "server_time": clock.get("now"),
            "balance_milli": me.get("balanceMilli"),
            "resting": profile.get("resting", False),
            "sleep": profile.get("sleep"),
            "realtime_connected": bool(rt and isinstance(rt, dict) and rt.get("url")),
            "fetched_at": now().isoformat(),
        }
        status_file = self.directory / "online-status.json"
        write_private(status_file, status_info)
        return status_info

    async def resource_items(self, resource):
        return await self._shops.resource_items(resource)

    def ojol_shop_locations(self, resource):
        return self._shops.ojol_shop_locations(resource)

    async def effects(self, *, for_needs=False, required_items=()):
        return await self._shops.effects(for_needs=for_needs, required_items=required_items)

    async def products(self, shop_id, resource, effects, allowed_items=None):
        return await self._shops.products(shop_id, resource, effects, allowed_items)

    async def preview_shop(self, location, resource, effects, allowed_items):
        return await self._shops.preview_shop(location, resource, effects, allowed_items)

    async def need_suppliers(self, resource, effects, *, preferred_only=False):
        return await self._shops.need_suppliers(resource, effects, preferred_only=preferred_only)

    akademis_need_shops = need_suppliers

    async def complete_minigame(self, facility_id, game, request_id):
        return await self._facilities.complete_minigame(facility_id, game, request_id)

    async def gym_facility(self, identifier, effects=None):
        return await self._facilities.gym_facility(identifier, effects)

    async def gym_plays_left(self) -> int:
        return await self._facilities.gym_plays_left()

    async def physical_facility(self, place, effects=None):
        return await self._facilities.physical_facility(place, effects)

    async def study_status(self, mode):
        return await self._facilities.study_status(mode)

    async def study_start(
        self, mode, track, expected_price, expected_wallet, min_balance, request_id
    ):
        return await self._facilities.study_start(
            mode, track, expected_price, expected_wallet, min_balance, request_id
        )

    async def study_quiz(self, mode, visit_id, track):
        return await self._facilities.study_quiz(mode, visit_id, track)

    async def ensure_bpjs(self):
        return await self._facilities.ensure_bpjs()

    async def ensure_listrik(self):
        return await self._facilities.ensure_listrik()

    async def complete_facility_kegiatan(self, facility_id):
        return await self._facilities.complete_facility_kegiatan(facility_id)

    async def preview(self, resource):
        return await self._shops.preview(resource)

    async def purchase(self, product, expected_wallet, expected_resource, min_balance, request_id):
        return await self._shops.purchase(
            product, expected_wallet, expected_resource, min_balance, request_id
        )

    async def validate_purchase(
        self, shop, resource, product, expected_wallet, expected_resource, min_balance
    ):
        return await self._shops.validate_purchase(
            shop, resource, product, expected_wallet, expected_resource, min_balance
        )

    async def drive_to_destination(self, to_pos, *, max_seconds=420):
        """Mode kendara: lacak berkelanjutan ke tujuan sampai arrived (server bergerak
        laju_kali x laju_maks; lacak basi 45 detik menghentikan perjalanan)."""
        if "x" not in to_pos or "y" not in to_pos:
            return
        with contextlib.suppress(Exception):
            await self.request("/api/ojol", {"action": "lacak", "x": to_pos["x"], "y": to_pos["y"]})
        for _ in range(max_seconds // 2):
            trip = (await self.raw_trip()) or {}
            if not trip or trip.get("arrived"):
                # Klaim harus segera setelah arrived; jeda memasuki jendela turun (409).
                return
            with contextlib.suppress(Exception):
                await self.request(
                    "/api/ojol", {"action": "lacak", "x": to_pos["x"], "y": to_pos["y"]}
                )
            # Sesuaikan ritme lacak dengan client (lacak_detik: 5 dtk; lacak basi 45 dtk).
            await asyncio.sleep(random.uniform(4.2, 5.8))  # noqa: S311 - timing only

    async def raw_trip(self):
        return await self._trips.raw_trip()

    async def solve_cek_captcha(self, attempts=3):
        """Ambil gambar cek SVG dan pecahkan; kembalikan 2 digit untuk payload selesai."""
        from app.modules.captcha import (
            SvgCaptchaSolverError,
            solve_polyline_captcha,
            solve_svg_captcha,
        )

        trip = await self.raw_trip()
        trip_id, arrive_at = (trip or {}).get("id"), (trip or {}).get("arriveAt")
        if not trip_id or not arrive_at:
            raise HttpCoreError("Trip cek pengemudi tidak dapat dibaca", recoverable=True)
        for attempt in range(1, attempts + 1):
            path = f"/api/ojol/cek?t={trip_id}&a={arrive_at}&m={attempt}"
            image = await self.request(path, text=True)
            text = image.strip() if isinstance(image, str) else ""
            if not text.startswith("<"):
                continue
            try:
                (self.directory / "cek-samples").mkdir(parents=True, exist_ok=True)
                (self.directory / "cek-samples" / f"{trip_id}.svg").write_text(text)
            except OSError:
                pass
            try:
                if "<polyline" in text:
                    kode = solve_polyline_captcha(text, self.directory, trip_id=trip_id)
                else:
                    kode = solve_svg_captcha(text)
            except Exception as exc:
                raise SvgCaptchaSolverError(f"Gagal memecahkan gambar cek: {exc}") from exc
            if len(kode) == 2 and kode.isdigit():
                return kode
            raise SvgCaptchaSolverError(f"Hasil cek tidak berupa 2 angka: {kode!r}")
        raise HttpCoreError("Gambar cek pengemudi bukan SVG", recoverable=True)

    async def job_action(self, kind, *, mode="otomatis"):
        state = await self.snapshot()
        if state.phase == "sleeping":
            raise HttpCoreError("Karakter sedang tidur; aksi Ojol ditunda", category="sleeping")
        if kind == "search" and state.phase == "idle":
            return await self._trips.search(state, mode)
        if kind == "complete" and state.phase == "complete":
            trip_data = (getattr(self, "last_ojol_data", None) or {}).get("trip")
            if isinstance(trip_data, dict) and trip_data.get("mode") == "kendara":
                to_pos = trip_data.get("to") or {}
                await self.drive_to_destination(to_pos)
            payload = {"action": "selesai"}
            if state.order_code is not None:
                payload["kode"] = state.order_code
            elif state.order_verify:
                payload["kode"] = await self.solve_cek_captcha()
            try:
                return await self._selesai_with_retry(state, payload)
            except HttpCoreError:
                from app.modules.captcha import record_captcha_review

                # Kode cek ditolak/putus: antrekan gambarnya ke Bank Angka, jangan hilang.
                if self.directory and state.order_verify:
                    sample = self.directory / "cek-samples" / f"{state.trip_id}.svg"
                    with contextlib.suppress(OSError, ValueError):
                        record_captcha_review(
                            self.directory, sample.read_text(), trip_id=state.trip_id
                        )
                raise

        raise HttpCoreError("Aksi Ojol tidak sesuai state/waktu server", category="blocked")

    async def _selesai_with_retry(self, state, payload):
        """Kirim `selesai`; 409 penumpang turun diulang, kegagalan lain dilempar ke pemanggil."""
        from app.modules.captcha import learn_polyline

        for attempt in range(5):
            try:
                result = await self.request("/api/ojol", payload)
                if isinstance(result, dict) and result.get("ok") and payload.get("kode"):
                    from app.modules.captcha import learn_polyline

                    sample = self.directory / "cek-samples" / f"{state.trip_id}.svg"
                    with contextlib.suppress(OSError, ValueError):
                        learn_polyline(self.directory, sample.read_text(), payload["kode"])
                return result
            except HttpCoreError as exc:
                # 409 "Penumpang sedang turun" (turun_detik 8): ulang dengan jeda penuh;
                # tiap 409 bisa mereset jendela turun, dan bila kedatangan ikut ter-reset,
                # kendarai ulang sampai arrived sebelum mencoba lagi.
                if attempt == 4 or "409" not in str(exc):
                    raise
                await asyncio.sleep(10)
                trip = (await self.raw_trip()) or {}
                if trip and not trip.get("arrived") and isinstance(trip.get("to"), dict):
                    await self.drive_to_destination(trip["to"], max_seconds=240)
                    continue
                # 409 terakhir dengan jejak invalid: server minta batal; ikuti dan lanjut
                # ke order baru agar worker tidak mati.
                raw = await self._session_client().request(
                    "POST",
                    "/api/ojol",
                    json={"action": "selesai"},
                    headers=self.browser_headers("/api/ojol", "POST"),
                )
                if "REQUIREMENT_NOT_MET" in raw.text:
                    await self.request("/api/ojol", {"action": "batal"})
                    raise HttpCoreError(
                        "Order dibatalkan otomatis: jejak perjalanan tidak lewat jalan. "
                        "Mencari order baru.",
                        category="rejected",
                    ) from exc
                raise

    async def garden_status(self):
        return await self._facilities.garden_status()

    async def garden_action(self, garden_id: str, action: str):
        return await self._facilities.garden_action(garden_id, action)

    @staticmethod
    def _valid_jaga_action(payload) -> bool:
        return (
            isinstance(payload, dict)
            and payload.keys() == {"aksi"}
            and payload["aksi"] in ("mulai", "detak", "selesai")
        )

    @staticmethod
    def _extract_error_message(response: httpx.Response) -> str:
        try:
            body = response.json()
        except ValueError:
            return ""
        error = body.get("error") if isinstance(body, dict) else None
        if isinstance(error, dict):
            error = error.get("message") or error.get("code")
        elif error is None and isinstance(body, dict):
            error = body.get("message")
        return " ".join(error.split())[:240] if isinstance(error, str) else ""

    @staticmethod
    def _jaga_rejection(response: httpx.Response, path: str) -> HttpCoreError:
        status = response.status_code
        if status == 428:
            return HttpCoreError(
                "Verifikasi pengguna diperlukan di game.", category="verification", path=path
            )
        if status >= 500 or status in (408, 429):
            return HttpCoreError(
                f"Hasil aksi jaga belum pasti (HTTP {status}).", category="uncertain", path=path
            )
        message = OjolHttpApi._extract_error_message(response)
        return HttpCoreError(
            message or f"Aksi jaga ditolak (HTTP {status}).", category="rejected", path=path
        )

    @staticmethod
    def _jaga_path(business_id: str, suffix: str) -> str:
        if not BUSINESS_ID.fullmatch(business_id):
            raise HttpCoreError("ID usaha tidak valid.", category="blocked")
        return f"/api/{suffix.format(id=business_id)}"

    async def businesses_semua(self) -> dict:
        return await self.request("/api/businesses/semua")

    async def jaga_status(self, business_id: str) -> dict:
        return await self.request(self._jaga_path(business_id, "businesses/{id}/jaga"))

    async def jaga_action(
        self, business_id: str, aksi: Literal["mulai", "detak", "selesai"]
    ) -> dict:
        return await self.request(
            self._jaga_path(business_id, "businesses/{id}/jaga"), {"aksi": aksi}
        )

    async def business_report(self, business_id: str) -> dict:
        return await self.request(self._jaga_path(business_id, "businesses/{id}/report"))

    async def shop_info(self, business_id: str) -> dict:
        return await self.request(self._jaga_path(business_id, "shops/{id}"))

    async def kantor_action(self, action: str, **fields):
        """Send an action payload to /api/kantor."""
        return await self.request("/api/kantor", {"action": action, **fields})

    async def kerja_malam_status(self):
        """Fetch public/night job status from /api/kerja-malam."""
        return await self.request("/api/kerja-malam")

    async def kerja_malam_action(self, action: str, **fields):
        """Send an action payload to /api/kerja-malam."""
        return await self.request("/api/kerja-malam", {"action": action, **fields})

    async def game_skill_state(self) -> tuple[int, dict]:
        """Fetch current balanceMilli and skill state from /api/game/me."""
        me = await self.request("/api/game/me")
        if not isinstance(me, dict):
            return 0, {}
        return int(me.get("balanceMilli") or 0), me.get("skill") or {}

    async def take_skill_course(self, track: str):
        """Start a skill course on /api/skills for the given track."""
        from uuid import uuid4

        return await self.request("/api/skills", {"requestId": str(uuid4()), "track": track})

    async def rush_skill_course(self, track: str) -> dict:
        """Selesaikan kursus berjalan sekarang (bayar `pending.rushMilli`) via POST /api/skills.

        Payload sama dengan tombol "⚡ Selesaikan sekarang" di client:
        `{"action": "rush", "requestId": uuid, "track": track}`.
        """
        from uuid import uuid4

        res = await self.request(
            "/api/skills", {"action": "rush", "requestId": str(uuid4()), "track": track}
        )
        return res if isinstance(res, dict) else {}

    async def fetch_game_me(self) -> dict:
        """Fetch /api/game/me and persist verified profile and skills when present."""
        me = await self.request("/api/game/me")
        if isinstance(me, dict):
            if (me.get("profile") or {}).get("nickname") is not None:
                save_profile(self.directory, verified_profile(me))
            if isinstance(me.get("skill"), dict) and isinstance(me["skill"].get("tracks"), list):
                save_skills(self.directory, me["skill"]["tracks"])
            return me
        return {}

    async def fetch_biz_vacancies(self) -> list[dict]:
        """Fetch live business vacancies from /api/jobs/lowongan-usaha."""
        res = await self.request("/api/jobs/lowongan-usaha")
        if isinstance(res, dict) and isinstance(res.get("items"), list):
            return [item for item in res["items"] if isinstance(item, dict)]
        return []

    async def apply_facility_job(
        self, profession: str, facility_id: str, *, switch_job: bool = False
    ) -> dict:
        """Apply to a public/facility job via POST /api/jobs/start."""
        payload: dict[str, object] = {"profession": profession, "facilityId": facility_id}
        if switch_job:
            payload["switchJob"] = True
        res = await self.request("/api/jobs/start", payload)
        return res if isinstance(res, dict) else {}

    async def ajukan_cuti(self, untuk: str) -> dict:
        """Ajukan cuti untuk hari kerja berikutnya via POST /api/jobs/cuti.

        Payload sama dengan tombol "Ajukan cuti" di client: `{"untuk": me.job.cuti.untuk}`.
        Cuti tanpa gaji dan tidak bisa dibatalkan; pemanggil wajib konfirmasi user.
        """
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", untuk or ""):
            raise HttpCoreError("Tanggal cuti tidak valid.", category="blocked")
        res = await self.request("/api/jobs/cuti", {"untuk": untuk})
        return res if isinstance(res, dict) else {}

    async def apply_biz_vacancy(self, vacancy_id: str, *, switch_job: bool = False) -> dict:
        """Apply to a business vacancy via POST /api/jobs/vacancy/{vacancy_id}."""
        payload: dict[str, object] = {"switchJob": True} if switch_job else {}
        res = await self.request(f"/api/jobs/vacancy/{vacancy_id}", payload)
        return res if isinstance(res, dict) else {}

    async def fetch_sisa_kavling(self) -> dict:
        """Fetch residential plot availability summary from /api/world/sisa-kavling."""
        res = await self.request("/api/world/sisa-kavling")
        return res if isinstance(res, dict) else {}

    async def fetch_world_plots(self, blocks: list[str]) -> list[dict]:
        """Fetch world plots for up to 24 block codes via /api/world/plots?v=2&blocks=..."""
        cleaned = [b.strip().upper() for b in blocks if isinstance(b, str) and b.strip()]
        if not cleaned or len(cleaned) > 24:
            raise ValueError("Gunakan 1 sampai 24 kode blok seperti K39")
        res = await self.request("/api/world/plots?v=2&blocks=" + ",".join(cleaned))
        if isinstance(res, dict) and isinstance(res.get("plots"), list):
            return [p for p in res["plots"] if isinstance(p, dict)]
        return []

    async def fetch_house_land_options(self, plot_id: str) -> dict:
        """Fetch purchase options for a residential plot via GET /api/houses/land?plotId=..."""
        clean_id = plot_id.strip().upper()
        res = await self.request(f"/api/houses/land?plotId={clean_id}")
        return res if isinstance(res, dict) else {}

    async def buy_house_land(
        self, plot_ids: list[str], *, with_house: bool, request_id: str
    ) -> dict:
        """Purchase a residential plot (land only or land + house) via POST /api/houses/land."""
        res = await self.request(
            "/api/houses/land",
            {"plotIds": plot_ids, "withHouse": bool(with_house), "requestId": request_id},
        )
        return res if isinstance(res, dict) else {}

    async def fetch_land_expansion(self) -> dict:
        """Fetch residential land expansion options via GET /api/land."""
        res = await self.request("/api/land")
        return res if isinstance(res, dict) else {}

    async def purchase_land_expansion(
        self, plot_ids: list[str], *, idempotency_key: str, kind: str = "RESIDENTIAL"
    ) -> dict:
        """Purchase residential land expansion via POST /api/land/purchase."""
        res = await self.request(
            "/api/land/purchase",
            {"kind": kind, "plotIds": plot_ids, "idempotencyKey": idempotency_key},
        )
        return res if isinstance(res, dict) else {}

    async def ayam_status(self) -> dict:
        """Fetch chicken coop and egg status from GET /api/pekarangan/ayam."""
        res = await self.request("/api/pekarangan/ayam")
        return res if isinstance(res, dict) else {}

    async def ayam_action(self, aksi: str, **fields) -> dict:
        """Perform a chicken coop action via POST /api/pekarangan/ayam."""
        payload: dict = {"aksi": aksi, **fields}
        if aksi in {"beli", "jual"} and "requestId" not in payload:
            from uuid import uuid4

            payload["requestId"] = str(uuid4())
        res = await self.request("/api/pekarangan/ayam", payload)
        return res if isinstance(res, dict) else {}

    async def daily_sell(self, item: str, qty: int, request_id: str) -> dict:
        """Sell garden or pond produce from bag via POST /api/daily/sell."""
        res = await self.request(
            "/api/daily/sell", {"item": item, "qty": int(qty), "requestId": request_id}
        )
        return res if isinstance(res, dict) else {}

    async def pancing_status(self) -> dict:
        """Fetch ocean fishing bag status from GET /api/pancing."""
        res = await self.request("/api/pancing")
        return res if isinstance(res, dict) else {}

    async def pancing_sell_fish(self, lempar_id: str) -> dict:
        """Sell caught ocean fish to BUMDes via POST /api/pancing."""
        res = await self.request(
            "/api/pancing", {"aksi": "habiskan", "id": lempar_id, "pilihan": "jual"}
        )
        return res if isinstance(res, dict) else {}
