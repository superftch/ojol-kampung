import importlib.util

import pytest

from app.core.models import ROOT


def load_runner():
    spec = importlib.util.spec_from_file_location("test_runner", ROOT / "scripts/test.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_every_test_file_belongs_to_an_area():
    runner = load_runner()
    listed = {path for files in runner.AREAS.values() for path in files}
    actual = {str(path.relative_to(ROOT)) for path in (ROOT / "tests").rglob("test_*.py")}
    assert actual - listed == set(), "Tambahkan file test baru ke AREAS di scripts/test.py"
    assert listed - actual == set(), "AREAS menunjuk file test yang tidak ada"


def test_area_args_resolve_to_files():
    runner = load_runner()
    args, _ = runner.resolve_pytest_args(["-x", "--area", "worker,ledger", "--area=relay"])
    assert args[0] == "-x"
    assert "tests/integration/test_runtime.py" in args
    assert "tests/integration/test_reconcile.py" in args
    assert "tests/integration/test_kebutuhan_relay.py" in args
    assert len(args) == len(set(args))
    assert runner.resolve_pytest_args(["--web"])[0] == runner.AREAS["web"]
    assert runner.resolve_pytest_args(["--all"])[0] == ["tests"]
    with pytest.raises(SystemExit):
        runner.resolve_pytest_args(["--area", "nope"])
