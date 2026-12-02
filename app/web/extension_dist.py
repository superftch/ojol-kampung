"""ZIP extension Chrome dari hasil build `extension/dist` (`npm run build`).

Distribusi CRX bertanda tangan + update.xml/enterprise policy sudah dihapus; pengguna memasang
lewat "Load unpacked" dari ZIP ini.
"""

from __future__ import annotations

import io
import json
import re
import zipfile
from pathlib import Path

from app.core.models import ROOT

EXTENSION_DIST_DIR = ROOT / "extension" / "dist"
ZIP_ROOT = "kampungsebelah-extension/"
_FIXED_DATE = (2026, 1, 1, 0, 0, 0)
# Pertahanan kedua setelah verifyPackage (extension/scripts/build.ts): jangan pernah menyajikan
# sourcemap, kunci, konfigurasi env, file tersembunyi, atau sumber TypeScript.
_FORBIDDEN_FILE = re.compile(r"(^|/)\.|\.(map|pem|key|crx|env|ts|mjs)$", re.IGNORECASE)
_SOURCEMAP_MARKER = b"sourceMappingURL"


class InvalidExtensionBuild(ValueError):
    """dist/ berisi artefak yang tidak boleh didistribusikan (mis. build dev dengan sourcemap)."""


def is_built(dist_dir: Path = EXTENSION_DIST_DIR) -> bool:
    return (dist_dir / "manifest.json").is_file()


def read_dist_version(dist_dir: Path = EXTENSION_DIST_DIR) -> str:
    manifest = json.loads((dist_dir / "manifest.json").read_text(encoding="utf-8"))
    version = manifest.get("version")
    if not isinstance(version, str) or not version:
        raise ValueError("manifest.json hasil build tidak memiliki versi")
    return version


def build_extension_zip(
    dist_dir: Path = EXTENSION_DIST_DIR, *, root_prefix: str = ZIP_ROOT
) -> bytes:
    """ZIP deterministik (urutan & timestamp tetap) dari seluruh file di dist_dir."""
    if not is_built(dist_dir):
        raise FileNotFoundError(f"Extension belum di-build: {dist_dir}")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for path in sorted(p for p in dist_dir.rglob("*") if p.is_file() and not p.is_symlink()):
            rel = path.relative_to(dist_dir).as_posix()
            data = path.read_bytes()
            if _FORBIDDEN_FILE.search(rel) or (rel.endswith(".js") and _SOURCEMAP_MARKER in data):
                raise InvalidExtensionBuild(f"Artefak terlarang di build extension: {rel}")
            info = zipfile.ZipInfo(filename=root_prefix + rel, date_time=_FIXED_DATE)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            zf.writestr(info, data)
    return buf.getvalue()
