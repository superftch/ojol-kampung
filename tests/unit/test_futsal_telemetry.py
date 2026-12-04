import gzip
import json
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app.web import futsal_telemetry as ft
from app.web import router as web_router
from app.web.deps import require_admin
from app.web.factory import create_app


def _payload(**over):
    base = {
        "schemaVersion": 2,
        "mode": "solo",
        "meta": {"extensionVersion": "3.5.0", "tingkat": "sulit", "perTim": 4},
        "summary": {"skor": "13-0", "shots": 23, "goals": 9},
        "shotsDetail": [],
        "teammateShotsDetail": [],
        "latestState": None,
        "events": [{"t": 1, "event": "chase"}],
        "frameFields": ["dt", "sisa"],
        "frames": [[0, 240.0], [100, 239.9]],
    }
    base.update(over)
    return base


def _gz(obj) -> bytes:
    return gzip.compress(json.dumps(obj).encode())


def test_store_saves_gzip_and_lists_metadata(tmp_path):
    store = ft.FutsalTelemetryStore(tmp_path)
    now = datetime(2026, 12, 3, 1, 2, 3, tzinfo=UTC)
    meta = store.save(_gz(_payload()), gzipped=True, now=now)
    assert ft.LOG_ID_RE.fullmatch(meta["id"])
    assert meta["id"].startswith("20261203T010203Z-")
    assert (meta["skor"], meta["shots"], meta["goals"], meta["frames"], meta["events"]) == (
        "13-0",
        23,
        9,
        2,
        1,
    )
    raw_gz = store.read(meta["id"])
    assert raw_gz is not None
    assert json.loads(gzip.decompress(raw_gz)) == _payload()
    assert [m["id"] for m in store.list()] == [meta["id"]]
    # JSON mentah juga diterima dan disimpan sebagai gzip.
    plain = store.save(json.dumps(_payload(mode="team")).encode(), gzipped=False, now=now)
    raw_plain = store.read(plain["id"])
    assert raw_plain is not None
    assert json.loads(gzip.decompress(raw_plain))["mode"] == "team"


def test_summary_includes_mid_match_join_metadata(tmp_path):
    store = ft.FutsalTelemetryStore(tmp_path)
    meta = store.save(
        _gz(
            _payload(
                meta={
                    "extensionVersion": "3.7.0",
                    "tingkat": "sulit",
                    "perTim": 4,
                    "myId": 2,
                    "sisaAwal": 252.2,
                    "skorAwal": [67, 6],
                }
            )
        ),
        gzipped=True,
    )
    assert (meta["myId"], meta["sisaAwal"], meta["skorAwal"]) == (2, 252.2, "67-6")
    # Log lama tanpa field ini, atau bentuk salah, tetap diterima dengan nilai kosong.
    old = store.save(_gz(_payload(meta={"skorAwal": ["a", 1], "sisaAwal": True})), gzipped=True)
    assert (old["myId"], old["sisaAwal"], old["skorAwal"]) == (None, None, None)


@pytest.mark.parametrize(
    ("payload", "status"),
    [
        ([], 400),
        (_payload(schemaVersion=1), 400),
        (_payload(mode="x"), 400),
        (_payload(frames={}), 400),
        (_payload(events=[{}] * (ft.MAX_EVENTS + 1)), 400),
        (_payload(frameFields=[1]), 400),
        (_payload(meta=None), 400),
    ],
)
def test_store_rejects_invalid_shapes(tmp_path, payload, status):
    with pytest.raises(ft.TelemetryRejected) as exc:
        ft.FutsalTelemetryStore(tmp_path).save(_gz(payload), gzipped=True)
    assert exc.value.status == status


def test_store_rejects_bad_gzip_and_decompression_bombs(tmp_path):
    store = ft.FutsalTelemetryStore(tmp_path)
    with pytest.raises(ft.TelemetryRejected) as bad:
        store.save(b"not gzip", gzipped=True)
    assert bad.value.status == 400
    bomb = gzip.compress(b"0" * (ft.MAX_DECOMPRESSED_BYTES + 10))
    with pytest.raises(ft.TelemetryRejected) as big:
        store.save(bomb, gzipped=True)
    assert big.value.status == 413
    with pytest.raises(ft.TelemetryRejected) as truncated:
        store.save(_gz(_payload())[:-8], gzipped=True)
    assert truncated.value.status == 400
    assert store.list() == []


def test_store_prunes_old_logs_and_enforces_quota(tmp_path, monkeypatch):
    store = ft.FutsalTelemetryStore(tmp_path)
    now = datetime(2026, 12, 3, tzinfo=UTC)
    old = store.save(_gz(_payload()), gzipped=True, now=now - timedelta(days=31))
    mid = store.save(_gz(_payload()), gzipped=True, now=now - timedelta(days=2))
    new = store.save(_gz(_payload()), gzipped=True, now=now)
    ids = {m["id"] for m in store.list()}
    assert old["id"] not in ids and {mid["id"], new["id"]} <= ids
    assert store.read(old["id"]) is None

    monkeypatch.setattr(ft, "MAX_FILES", 1)
    newest = store.save(_gz(_payload()), gzipped=True, now=now + timedelta(seconds=1))
    assert [m["id"] for m in store.list()] == [newest["id"]]


def test_store_read_rejects_path_traversal(tmp_path):
    store = ft.FutsalTelemetryStore(tmp_path)
    assert store.read("../../etc/passwd") is None
    assert store.read("20261203T010203Z-zzzzzzzzzzzz") is None


def test_rate_limiter_window():
    limiter = ft.UploadRateLimiter(limit=2, window=10.0)
    assert limiter.allow("1.2.3.4", now=0) and limiter.allow("1.2.3.4", now=1)
    assert not limiter.allow("1.2.3.4", now=2)
    assert limiter.allow("5.6.7.8", now=2)
    assert limiter.allow("1.2.3.4", now=11.5)


def test_api_upload_list_and_download(settings, monkeypatch):
    monkeypatch.setattr(
        web_router, "futsal_upload_limiter", ft.UploadRateLimiter(limit=2, window=60)
    )
    app = create_app(settings=settings)
    client = TestClient(app)
    url = "/api/extension/futsal/telemetry"

    res = client.post(url, content=_gz(_payload()), headers={"content-type": "application/gzip"})
    assert res.status_code == 200, res.text
    log_id = res.json()["id"]
    assert res.json()["ok"] is True

    assert (
        client.post(url, content=b"{}", headers={"content-type": "text/plain"}).status_code == 415
    )
    # Batas laju per IP (2 per menit di tes ini; upload yang ditolak tetap dihitung).
    third = client.post(url, content=_gz(_payload()), headers={"content-type": "application/gzip"})
    assert third.status_code == 429

    # Daftar & unduh hanya untuk admin.
    assert client.get(url).status_code in {401, 403}
    assert client.get(f"{url}/{log_id}").status_code in {401, 403}
    app.dependency_overrides[require_admin] = lambda: {"id": 1, "role": "admin"}
    logs = client.get(url).json()["logs"]
    assert [m["id"] for m in logs] == [log_id]
    dl = client.get(f"{url}/{log_id}")
    assert dl.status_code == 200
    assert dl.headers["content-type"] == "application/gzip"
    assert json.loads(gzip.decompress(dl.content))["summary"]["skor"] == "13-0"
    assert client.get(f"{url}/20261203T010203Z-000000000000").status_code == 404


def test_api_rejects_oversized_body(settings, monkeypatch):
    monkeypatch.setattr(web_router, "futsal_upload_limiter", ft.UploadRateLimiter())
    client = TestClient(create_app(settings=settings))
    res = client.post(
        "/api/extension/futsal/telemetry",
        content=b"\x1f\x8b" + b"0" * ft.MAX_UPLOAD_BYTES,
        headers={"content-type": "application/gzip"},
    )
    assert res.status_code == 413
