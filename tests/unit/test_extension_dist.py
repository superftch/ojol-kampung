import io
import json
import zipfile

import pytest

from app.web.extension_dist import (
    InvalidExtensionBuild,
    build_extension_zip,
    is_built,
    read_dist_version,
)


def _fake_dist(root):
    (root / "icons").mkdir(parents=True)
    (root / "manifest.json").write_text(json.dumps({"manifest_version": 3, "version": "3.0.0"}))
    (root / "background.js").write_text("// sw")
    (root / "icons" / "icon16.png").write_bytes(b"png")
    return root


def test_zip_is_deterministic_and_prefixed(tmp_path):
    dist = _fake_dist(tmp_path / "dist")
    first = build_extension_zip(dist)
    assert first == build_extension_zip(dist)
    with zipfile.ZipFile(io.BytesIO(first)) as zf:
        assert zf.namelist() == [
            "kampungsebelah-extension/background.js",
            "kampungsebelah-extension/icons/icon16.png",
            "kampungsebelah-extension/manifest.json",
        ]
        assert all(info.date_time == (2026, 1, 1, 0, 0, 0) for info in zf.infolist())


def test_version_and_missing_build(tmp_path):
    dist = _fake_dist(tmp_path / "dist")
    assert is_built(dist)
    assert read_dist_version(dist) == "3.0.0"
    assert not is_built(tmp_path / "missing")
    with pytest.raises(FileNotFoundError):
        build_extension_zip(tmp_path / "missing")


@pytest.mark.parametrize(
    ("name", "content"),
    [
        ("background.js.map", b"{}"),
        ("extension-signing-key.pem", b"key"),
        (".env.testing", b"X=1"),
        ("content.js", b"x;\n//# sourceMappingURL=data:application/json;base64,e30="),
    ],
)
def test_refuses_dev_or_secret_artifacts(tmp_path, name, content):
    dist = _fake_dist(tmp_path / "dist")
    (dist / name).write_bytes(content)
    with pytest.raises(InvalidExtensionBuild):
        build_extension_zip(dist)
