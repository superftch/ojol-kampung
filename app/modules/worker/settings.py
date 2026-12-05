import json

from app.core.models import STUDY_LABELS, Resource
from app.core.storage import write_private

AUTO_LABELS = {
    "ojol": "Auto Ojol",
    "makan": "Makan",
    "kesehatan": "Kesehatan",
    "fisik": "Fisik",
    "rekreasi": "Rekreasi",
    "kebersihan": "Kebersihan",
    "wc": "Buang air",
    "penampilan": "Penampilan",
    "rumah": "Kondisi rumah",
    "listrik": "Token listrik",
    "bensin": "Bensin",
    "kendaraan": "Mesin (kondisi kendaraan)",
    "kuota": "Kuota HP",
    "kebun": "Kebun (Garden)",
    "ikan": "Kolam Ikan",
    "jual_kebun": "Jual Hasil Kebun",
    "jual_ikan": "Jual Ikan",
    "ayam": "Ayam & Telur",
    "jual_telur": "Jual Telur",
    "makan_telur": "Makan Telur Sisa",
    "kerja": "Auto Kerja",
    "jaga": "Auto Jaga Usaha",
    "kursus": "Auto Kursus",
    **STUDY_LABELS,
}
FILENAME = "auto-settings.json"
# Kebutuhan Ojol: resource kendaraan -> flag Auto terpisahnya. Auto Ojol (ojol=True) selalu memaksa ketiganya.
VEHICLE_FLAGS: dict[Resource, str] = {"fuel": "bensin", "condition": "kendaraan", "data": "kuota"}
# Default mati: akun lama tidak tiba-tiba membeli bensin/servis/kuota tanpa Auto Ojol.
DEFAULT_OFF = {
    "kerja",
    "kursus",
    "jaga",
    "jual_kebun",
    "jual_ikan",
    "ayam",
    "makan_telur",
    *VEHICLE_FLAGS.values(),
}


def valid_flag_value(key, enabled):
    if key == "ojol" and enabled == "maintenance":
        return True
    return type(enabled) is bool


def auto_flags(directory):
    try:
        saved = json.loads((directory / FILENAME).read_text())
    except FileNotFoundError:
        saved = {}
    if not isinstance(saved, dict) or any(
        key not in AUTO_LABELS or not valid_flag_value(key, enabled)
        for key, enabled in saved.items()
    ):
        raise ValueError("Pengaturan Auto akun tidak valid.")
    flags = {
        key: saved.get(
            key,
            key not in STUDY_LABELS and key not in DEFAULT_OFF,
        )
        for key in AUTO_LABELS
    }
    if "ikan" not in saved and "kebun" in saved:
        flags["ikan"] = bool(saved["kebun"])
    return flags


def set_auto_flag(directory, key, enabled):
    if key not in AUTO_LABELS or not valid_flag_value(key, enabled):
        raise ValueError("Pilihan Auto tidak valid.")
    flags = auto_flags(directory)
    flags[key] = enabled
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_private(directory / FILENAME, flags)


def vehicle_refill_enabled(flags: dict, resource: str) -> bool:
    """Isi ulang resource kendaraan: dipaksa oleh Auto Ojol, atau toggle kebutuhan Ojol sendiri."""
    return flags.get("ojol") is True or flags.get(VEHICLE_FLAGS.get(resource, "")) is True


def should_maintain_online_presence(flags: dict) -> bool:
    """Return True when continuous online presence should be maintained (Auto Ojol or Auto Kerja)."""
    return flags.get("ojol") is True or bool(flags.get("kerja"))


# "Tetap jalan saat game ditutup" per fitur web (setelan panel extension). Default True. Aturan status:
# - Start/Stop dari web selalu menang dan tidak pernah terikat game.
# - Start dari extension dengan keep-running ON = sama dengan Start di web.
# - Start dari extension dengan keep-running OFF = "sesi game": hanya berjalan selama game dibuka; saat game
#   ditutup worker benar-benar menghentikannya (flag Auto dimatikan) dan tidak menyala lagi sendiri.
# Disimpan terpisah dari auto-settings.json agar tidak terbaca sebagai flag Auto (any(flags.values()) dsb.).
KEEP_RUNNING_FILE = "keep-running.json"
KEEP_RUNNING_KEYS = ("kebutuhan", "ojol")
# Penanda run "sesi game" yang sedang aktif: {fitur: waktu mulai (epoch detik)}.
GAME_SESSION_FILE = "game-session.json"


def keep_running(directory) -> dict[str, bool]:
    try:
        saved = json.loads((directory / KEEP_RUNNING_FILE).read_text())
    except (FileNotFoundError, ValueError):
        saved = {}
    if not isinstance(saved, dict):
        saved = {}
    return {key: saved.get(key) is not False for key in KEEP_RUNNING_KEYS}


def set_keep_running(directory, key, enabled) -> None:
    if key not in KEEP_RUNNING_KEYS or type(enabled) is not bool:
        raise ValueError("Pilihan tidak valid.")
    values = keep_running(directory)
    values[key] = enabled
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_private(directory / KEEP_RUNNING_FILE, values)


def game_sessions(directory) -> dict[str, float]:
    """Fitur yang sedang berjalan sebagai sesi game (dimulai extension dengan keep-running OFF)."""
    try:
        saved = json.loads((directory / GAME_SESSION_FILE).read_text())
    except (FileNotFoundError, ValueError):
        return {}
    if not isinstance(saved, dict):
        return {}
    return {
        key: float(value)
        for key, value in saved.items()
        if key in KEEP_RUNNING_KEYS and type(value) in (int, float)
    }


def set_game_session(directory, key, started_at: float | None) -> None:
    """Tandai (``started_at``) atau lepas (``None``) run sesi game untuk ``key``."""
    if key not in KEEP_RUNNING_KEYS:
        raise ValueError("Pilihan tidak valid.")
    sessions = game_sessions(directory)
    if started_at is None:
        if key not in sessions:
            return
        sessions.pop(key)
    else:
        sessions[key] = started_at
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    write_private(directory / GAME_SESSION_FILE, sessions)
