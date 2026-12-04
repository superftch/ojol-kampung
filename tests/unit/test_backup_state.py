import importlib.util
import io
import sqlite3
import tarfile
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "backup_state.py"
spec = importlib.util.spec_from_file_location("backup_state", SCRIPT)
assert spec is not None
assert spec.loader is not None
backup_state = importlib.util.module_from_spec(spec)
spec.loader.exec_module(backup_state)


def test_backup_captures_live_wal_database_and_runtime_files(tmp_path):
    root = tmp_path / "runtime"
    account = root / "accounts" / "a1"
    account.mkdir(parents=True)
    (account / "status.json").write_text('{"ok": true}')

    live = sqlite3.connect(account / "history.sqlite3")
    live.execute("PRAGMA journal_mode=WAL")
    live.execute("CREATE TABLE cashflows(amount TEXT)")
    live.execute("INSERT INTO cashflows VALUES ('42')")
    live.commit()  # Row lives in the -wal file while this connection stays open.

    try:
        out = io.BytesIO()
        assert backup_state.write_backup(root, out) == 1
    finally:
        live.close()

    out.seek(0)
    restore = tmp_path / "restore"
    with tarfile.open(fileobj=out, mode="r:gz") as tar:
        names = set(tar.getnames())
        tar.extractall(restore, filter="data")

    assert names == {"accounts/a1/status.json", "accounts/a1/history.sqlite3"}
    with sqlite3.connect(restore / "accounts/a1/history.sqlite3") as db:
        assert db.execute("SELECT amount FROM cashflows").fetchall() == [("42",)]
