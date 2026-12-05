"""Stream a consistent tar.gz snapshot of the runtime state directory to stdout.

Runs inside the app container (see scripts/backup-state.sh). SQLite databases are
copied with the online backup API, so live WAL writers never yield a torn copy;
other runtime files are archived as-is. Diagnostics go to stderr only.
"""

import io
import sqlite3
import sys
import tarfile
import tempfile
from pathlib import Path
from typing import BinaryIO

SQLITE_SUFFIXES = (".sqlite3", ".sqlite", ".db")
SKIP_SUFFIXES = ("-wal", "-shm", "-journal", ".tmp", ".partial")


def _snapshot_sqlite(source: Path, target: Path) -> None:
    src = sqlite3.connect(source, timeout=30)
    try:
        dst = sqlite3.connect(target)
        try:
            src.backup(dst)
            result = dst.execute("PRAGMA quick_check").fetchone()[0]
        finally:
            dst.close()
    finally:
        src.close()
    if result != "ok":
        raise sqlite3.DatabaseError(f"quick_check gagal untuk {source}: {result}")


def write_backup(root: Path, out: BinaryIO) -> int:
    """Archive ``root`` into ``out``; returns the number of SQLite databases captured."""
    databases = 0
    with (
        tempfile.TemporaryDirectory() as tmp,
        tarfile.open(fileobj=out, mode="w|gz") as tar,
    ):
        snapshot = Path(tmp) / "snapshot.sqlite3"
        for path in sorted(root.rglob("*")):
            if path.is_symlink() or not path.is_file() or path.name.endswith(SKIP_SUFFIXES):
                continue
            arcname = path.relative_to(root).as_posix()
            try:
                if path.name.endswith(SQLITE_SUFFIXES):
                    _snapshot_sqlite(path, snapshot)
                    tar.add(snapshot, arcname=arcname)
                    snapshot.unlink()
                    databases += 1
                else:
                    # Read fully first: a file shrinking mid-copy would corrupt the stream.
                    data = path.read_bytes()
                    info = tar.gettarinfo(path, arcname=arcname)
                    info.size = len(data)
                    tar.addfile(info, io.BytesIO(data))
            except FileNotFoundError:
                # Short-lived runtime files may disappear between listing and reading.
                continue
    return databases


def main() -> int:
    root = Path(sys.argv[1] if len(sys.argv) > 1 else "/data/runtime")
    if not root.is_dir():
        print(f"Direktori state tidak ditemukan: {root}", file=sys.stderr)
        return 1
    databases = write_backup(root, sys.stdout.buffer)
    print(f"{databases} database SQLite tersalin dari {root}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
