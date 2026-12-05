"""Tests never inherit .env, Chrome endpoints, model keys, or development state.

Run `uv run python scripts/test.py --list-areas` for modular areas (`--area worker`, ...).
"""

import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from dotenv import dotenv_values  # noqa: E402

from app.core.models import Settings  # noqa: E402

# Area test modular: `scripts/test.py --area worker` (boleh diulang atau dipisah koma).
# Setiap file test wajib masuk minimal satu area (dijaga tests/unit/test_test_areas.py).
AREAS: dict[str, list[str]] = {
    # UI dashboard, API, autentikasi, kontrol, supervisor worker, bank angka (default tanpa argumen)
    "web": [
        "tests/integration/test_web.py",
        "tests/integration/test_control.py",
        "tests/integration/test_accounts.py",
        "tests/integration/test_worker_service.py",
        "tests/integration/test_autostart.py",
        "tests/unit/test_thresholds.py",
        "tests/integration/test_captcha.py",
        "tests/integration/test_study.py",
        "tests/integration/test_browser_headers.py",
        "tests/integration/test_http_ui_coverage.py",
        "tests/integration/test_kerja_wellbeing.py",
        "tests/unit/test_dashboard_stream.py",
        "tests/integration/test_tunnel.py",
    ],
    # Loop Controller/runner, planner, supervisor, keep-running, presence
    "worker": [
        "tests/integration/test_runtime.py",
        "tests/integration/test_worker_service.py",
        "tests/integration/test_autostart.py",
        "tests/integration/test_online_presence.py",
        "tests/unit/test_planner.py",
        "tests/unit/test_thresholds.py",
        "tests/unit/test_vehicle_flags.py",
        "tests/unit/test_ojol_jitter.py",
        "tests/unit/test_keep_running.py",
    ],
    # Klien HTTP game (OjolHttpApi), header browser, transfer sesi
    "http": [
        "tests/integration/test_http.py",
        "tests/integration/test_browser_headers.py",
        "tests/integration/test_http_ui_coverage.py",
    ],
    # Link extension, relay kebutuhan, lobby mancing, distribusi/telemetri extension
    "extension-link": [
        "tests/integration/test_extension_link.py",
        "tests/integration/test_kebutuhan_relay.py",
        "tests/integration/test_mancing_lobby.py",
        "tests/unit/test_keep_running.py",
        "tests/unit/test_extension_dist.py",
        "tests/unit/test_extension_lobby_protocol.py",
        "tests/unit/test_diving_tracker.py",
        "tests/unit/test_futsal_telemetry.py",
    ],
    # Penjaga daftar area ini sendiri
    "tooling": ["tests/unit/test_test_areas.py"],
    # Jurnal/ledger, rekonsiliasi aksi tidak pasti, keuangan, backup
    "ledger": [
        "tests/integration/test_reconcile.py",
        "tests/integration/test_reconcile_error.py",
        "tests/integration/test_reconciliation.py",
        "tests/integration/test_finance.py",
        "tests/integration/test_production.py",
        "tests/unit/test_backup_state.py",
        "tests/unit/test_core_utils.py",
    ],
    # Modul gameplay (kebutuhan, kerja, belajar, kebun, ternak, dll.) dan jobs
    "gameplay": [
        "tests/integration/test_ayam_makan_telur.py",
        "tests/integration/test_belajar_kursus.py",
        "tests/integration/test_diving.py",
        "tests/integration/test_garden.py",
        "tests/integration/test_gym.py",
        "tests/integration/test_house_visits.py",
        "tests/integration/test_land_sniper.py",
        "tests/integration/test_pekarangan_ayam_sell.py",
        "tests/integration/test_recreation.py",
        "tests/integration/test_sppg.py",
        "tests/integration/test_study.py",
        "tests/integration/test_kerja_wellbeing.py",
        "tests/integration/test_jobs_web.py",
        "tests/unit/test_jaga_usaha.py",
        "tests/unit/test_jobs.py",
        "tests/unit/test_kerja.py",
    ],
}
AREA_ALIASES = {"extension": "extension-link", "relay": "extension-link", "ext": "extension-link"}
WEB_TEST_FILES = AREAS["web"]

USAGE = """\
Pemakaian: uv run python scripts/test.py [opsi] [argumen pytest...]

  (tanpa argumen)      area web (cepat)
  --all | --full       seluruh suite di tests/
  --area NAMA[,NAMA]   satu atau beberapa area (boleh diulang): {areas}
                       alias: {aliases}
  --web                sama dengan --area web
  --list-areas         tampilkan area beserta file test-nya
  --prepare            buat .env.testing lokal (sekali)
  tests/...            target spesifik (file, ::test, -k, dll.)

Argumen lain diteruskan ke pytest (mis. -x, -k pola, --durations=20).
"""


def usage() -> str:
    return USAGE.format(
        areas=", ".join(AREAS),
        aliases=", ".join(f"{k}={v}" for k, v in AREA_ALIASES.items()),
    )


def area_files(names: list[str]) -> list[str]:
    files: list[str] = []
    for raw in names:
        for name in filter(None, (part.strip() for part in raw.split(","))):
            area = AREA_ALIASES.get(name, name)
            if area not in AREAS:
                raise SystemExit(f"Area tidak dikenal: {name}\n\n{usage()}")
            files += [f for f in AREAS[area] if f not in files]
    return files


def pop_areas(raw_args: list[str]) -> tuple[list[str], list[str]]:
    """Ambil `--area X`/`--area=X` dari argumen; sisanya untuk pytest."""
    names, rest = [], []
    args = iter(raw_args)
    for arg in args:
        if arg == "--area":
            value = next(args, None)
            if value is None:
                raise SystemExit(f"--area butuh nama area\n\n{usage()}")
            names.append(value)
        elif arg.startswith("--area="):
            names.append(arg.removeprefix("--area="))
        else:
            rest.append(arg)
    return names, rest


def resolve_pytest_args(raw_args: list[str]) -> tuple[list[str], str]:
    if "--all" in raw_args or "--full" in raw_args:
        filtered = [arg for arg in raw_args if arg not in {"--all", "--full"}]
        has_target = any(
            not arg.startswith("-") and (arg.startswith("tests") or Path(arg).exists())
            for arg in filtered
        )
        banner = (
            "Test: .env.testing eksplisit, seluruh rangkaian test (full suite), tanpa game live."
        )
        return (filtered if has_target else [*filtered, "tests"]), banner

    names, raw_args = pop_areas(raw_args)
    if "--web" in raw_args:
        raw_args = [arg for arg in raw_args if arg != "--web"]
        names.append("web")
    if names:
        banner = f"Test: .env.testing eksplisit, area {', '.join(names)}, tanpa game live."
        return [*raw_args, *area_files(names)], banner

    # Cek apakah ada file/target test eksplisit yang diberikan pemanggil
    has_target = any(
        not arg.startswith("-") and (arg.startswith("tests") or Path(arg).exists())
        for arg in raw_args
    )
    if has_target:
        banner = "Test: .env.testing eksplisit, target spesifik, tanpa game live."
        return raw_args, banner

    # Default optimasi cepat: hanya uji modul yang meng-cover fitur web dashboard
    banner = "Test: .env.testing eksplisit, cakupan fitur web cepat, tanpa game live."
    return [*raw_args, *WEB_TEST_FILES], banner


def main():
    file = ROOT / ".env.testing"
    if sys.argv[1:] in (["--help-areas"], ["--list-areas"]):
        print(usage())
        for name, files in AREAS.items():
            print(f"{name}:")
            print("".join(f"  {f}\n" for f in files))
        return 0
    if sys.argv[1:] == ["--prepare"]:
        if not file.exists():
            file.write_text(
                "OJOL_ENV=testing\nOJOL_OPERATOR_AUTHORIZED=false\nOJOL_RUNTIME_DIR=.local/testing/runtime\nOJOL_MAX_JOBS=2\nOJOL_MAX_MINUTES=1\n"
            )
            file.chmod(0o600)
        print(".env.testing lokal siap; .env tidak dibaca")
        return 0
    if not file.is_file():
        raise SystemExit("BLOCKED: jalankan scripts/test.py --prepare; tidak ada fallback .env")
    values = dotenv_values(file)
    if values.get("OJOL_ENV") != "testing" or any(not key.startswith("OJOL_") for key in values):
        raise SystemExit("BLOCKED: .env.testing wajib khusus testing, tanpa kredensial")
    effective = Settings.model_validate(
        {key.removeprefix("OJOL_").lower(): value for key, value in values.items()}
    )
    if effective.env != "testing":
        raise SystemExit("BLOCKED: test environment bukan testing")
    root = ROOT / ".local/testing"
    root.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=root) as temporary:
        env = {key: os.environ[key] for key in ("PATH", "SYSTEMROOT", "LANG") if key in os.environ}
        env.update({key: value for key, value in values.items() if value is not None})
        env.update(
            {
                "HOME": temporary,
                "TMPDIR": temporary,
                "XDG_CONFIG_HOME": temporary + "/config",
                "XDG_CACHE_HOME": temporary + "/cache",
                "PYTHONPATH": str(ROOT),
                "PYTHONNOUSERSITE": "1",
                "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1",
                "OTEL_SDK_DISABLED": "true",
                "OJOL_TEST_ISOLATED": "1",
                "OJOL_TEST_ENV_FILE": str(file),
                "UV_OFFLINE": "1",
            }
        )
        pytest_args, banner = resolve_pytest_args(sys.argv[1:])
        print(banner, flush=True)
        # Launch the local interpreter with isolated configuration and direct arguments.
        return subprocess.call(  # noqa: S603
            [sys.executable, "-m", "pytest", "-p", "pytest_asyncio.plugin", *pytest_args],
            cwd=ROOT,
            env=env,
        )


if __name__ == "__main__":
    raise SystemExit(main())
