from fastapi.testclient import TestClient

from app.web.diving_tracker import DivingTrackerStore
from app.web.factory import create_app


def test_diving_tracker_store_records_who_and_when(tmp_path):
    store = DivingTrackerStore(tmp_path)
    s1 = store.record_shell_open(
        {
            "username": "baelz",
            "hari": "2026-12-02",
            "shellIndex": 19,
            "kategori": "langka",
            "isi": "mutiara",
            "langka": True,
        }
    )
    assert s1["totalOpened"] == 1
    assert s1["langkaFound"] == 1
    assert s1["biasaFound"] == 0
    assert s1["pearlsFound"][0]["username"] == "baelz"
    assert s1["pearlsFound"][0]["shellIndex"] == 19
    assert len(s1["pearlsFound"][0]["jamWib"]) == 8

    # Duplicate shellIndex pearl should not double-count
    s2 = store.record_shell_open(
        {
            "username": "baelz",
            "hari": "2026-12-02",
            "shellIndex": 19,
            "kategori": "langka",
            "isi": "mutiara",
            "langka": True,
        }
    )
    assert s2["langkaFound"] == 1

    s3 = store.record_shell_open(
        {
            "username": "adi",
            "hari": "2026-12-02",
            "shellIndex": 5,
            "kategori": "biasa",
            "isi": "mutiara",
            "langka": False,
        }
    )
    assert s3["totalOpened"] == 2
    assert s3["langkaFound"] == 1
    assert s3["biasaFound"] == 1
    assert [p["username"] for p in s3["pearlsFound"]] == ["baelz", "adi"]


def test_diving_tracker_api_endpoints(settings):
    app = create_app(settings=settings)
    client = TestClient(app)

    res_post = client.post(
        "/api/extension/diving/shell-open",
        json={
            "username": "sari",
            "hari": "2026-12-02",
            "shellIndex": 40,
            "kategori": "langka",
            "isi": "mutiara",
            "langka": True,
        },
    )
    assert res_post.status_code == 200
    body = res_post.json()
    assert body["ok"] is True
    assert body["stats"]["langkaFound"] == 1

    res_get = client.get("/api/extension/diving/stats?hari=2026-12-02")
    assert res_get.status_code == 200
    stats = res_get.json()
    assert stats["totalOpened"] == 1
    assert stats["pearlsFound"][0]["username"] == "sari"
